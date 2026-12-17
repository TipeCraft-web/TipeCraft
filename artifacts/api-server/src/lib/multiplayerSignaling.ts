import { randomInt, randomUUID } from "node:crypto";
import type { IncomingMessage, Server } from "node:http";
import type { Duplex } from "node:stream";
import { WebSocket, WebSocketServer } from "ws";
import { logger } from "./logger";
import {
  getDatabase,
  markAccountOnline,
  recordAccountDisconnect,
  verifySessionToken,
  registerServerSession,
  releaseServerSession,
  closeServerSession,
  setVip,
  getServerBan,
  addServerBan,
  removeServerBan,
  type Account,
} from "./accountStore";
import { handleModerationCommand, isInsideBorder } from "./moderation";
import { handleChestMessage, onChestBlockChange, releaseChests, type ChestWorld } from "./chests";
import type { Slots } from "./loot";
import { igniteTnt, type TntWorld } from "./tntServer";
import { worldManager } from "#worldgen";

type PeerRole = "host" | "guest";

interface PeerState {
  x: number;
  y: number;
  z: number;
  yaw: number;
  mode: "CREATIVE" | "SURVIVAL";
}

interface RoomPeer {
  id: string;
  role: PeerRole;
  socket: WebSocket | null;
  accountId: string;
  username: string;
  isAdmin: boolean;
  isVip: boolean;
  connectedAt: number;
  /** Letzte bekannte Position/Modus (nur im 24/7-Raum, für PvP-Prüfung) */
  state?: PeerState;
  lastAttackAt?: number;
}

interface BlockChange {
  type: "block-change";
  x: number;
  y: number;
  z: number;
  blockType: number;
}

interface ChatItem {
  type: "chat";
  text: string;
  sender?: string;
  isAdmin?: boolean;
  isVip?: boolean;
  playerId?: string;
  timestamp: number;
}

interface Room {
  code: string;
  host: RoomPeer;
  peers: Map<string, RoomPeer>;
  expiresAt: number;
  isDedicated?: boolean;
  worldInit?: unknown;
  blockMap?: Map<string, BlockChange>;
  spawnProtectedMap?: Map<string, number>;
  spawnProtectionEnabled?: boolean;
  chatHistory?: ChatItem[];
  dayTime?: number;
  lastTimeUpdate?: number;
  weather?: "clear" | "rain";
  weatherTimer?: number;
  worldBans?: Map<string, string>;
  chestWorld?: ChestWorld;
  tntWorld?: TntWorld;
  /** Letzte Position pro Account-ID */
  positions?: Map<string, { x: number; y: number; z: number }>;
}

const DEDICATED_CODE = "999999";
const DEDICATED_SEED = 374673456;
const MAX_BLOCK_HISTORY = 100_000;
const MAX_CHAT_HISTORY = 100;
const BLOCK_BATCH_SIZE = 250;

// Spawn-Schutz: 16x16 Spawn-Chunk (x: 0..15, z: 0..15)
const SPAWN_PROTECT_MIN_X = -16;
const SPAWN_PROTECT_MAX_X = 31;
const SPAWN_PROTECT_MIN_Z = -16;
const SPAWN_PROTECT_MAX_Z = 31;

function isSpawnProtectedCoord(x: number, z: number): boolean {
  return (
    x >= SPAWN_PROTECT_MIN_X &&
    x <= SPAWN_PROTECT_MAX_X &&
    z >= SPAWN_PROTECT_MIN_Z &&
    z <= SPAWN_PROTECT_MAX_Z
  );
}

const rooms = new Map<string, Room>();
const ROOM_TTL_MS = 60 * 60 * 1000;
const MAX_GUESTS = 500;
const MAX_ACTIVE_ROOMS = 256;
const MAX_SIGNAL_BYTES = 1_048_576;

let saveTimer: NodeJS.Timeout | null = null;
let isSavingToDb = false;

async function executeTurso(
  sql: string,
  args: Array<{ type: "text"; value: string } | { type: "integer"; value: string }> = [],
): Promise<Array<Array<string | null>>> {
  const result = await getDatabase().execute({ sql, args: args.map((arg) => arg.value) });
  return result.rows.map((row) => result.columns.map((_, index) => {
    const value = row[index];
    return value == null ? null : String(value);
  }));
}

async function initAndLoadDedicatedWorld(room: Room): Promise<void> {
  try {
    await executeTurso(
      "CREATE TABLE IF NOT EXISTS dedicated_worlds (code TEXT PRIMARY KEY, state_json TEXT NOT NULL, updated_at INTEGER NOT NULL)",
    );
    const rows = await executeTurso(
      "SELECT state_json FROM dedicated_worlds WHERE code = ?",
      [{ type: "text", value: room.code }],
    );
    const rawJson = rows?.[0]?.[0];
    if (typeof rawJson === "string" && rawJson.length > 0) {
      const parsed = JSON.parse(rawJson) as {
        blocks?: BlockChange[];
        dayTime?: number;
        weather?: "clear" | "rain";
        spawnProtectionEnabled?: boolean;
        chests?: Array<[string, Slots]>;
        positions?: Array<[string, { x: number; y: number; z: number }]>;
      };
      for (const [key, slots] of parsed.chests ?? []) room.chestWorld?.chests.set(key, slots);
      for (const [id, pos] of parsed.positions ?? []) room.positions?.set(id, pos);
      if (typeof parsed.spawnProtectionEnabled === "boolean") {
        room.spawnProtectionEnabled = parsed.spawnProtectionEnabled;
      }
      if (Array.isArray(parsed.blocks) && room.blockMap) {
        room.blockMap.clear();
        room.spawnProtectedMap?.clear();
        for (const b of parsed.blocks) {
          if (
            b &&
            Number.isInteger(b.x) &&
            Number.isInteger(b.y) &&
            Number.isInteger(b.z) &&
            Number.isInteger(b.blockType)
          ) {
            const key = `${b.x},${b.y},${b.z}`;
            room.blockMap.set(key, {
              type: "block-change",
              x: b.x,
              y: b.y,
              z: b.z,
              blockType: b.blockType,
            });
            if (isSpawnProtectedCoord(b.x, b.z)) {
              room.spawnProtectedMap?.set(key, b.blockType);
            }
          }
        }
      }
      if (typeof parsed.dayTime === "number" && Number.isFinite(parsed.dayTime)) {
        room.dayTime = parsed.dayTime % 1;
        room.lastTimeUpdate = Date.now();
      }
      if (parsed.weather === "clear" || parsed.weather === "rain") {
        room.weather = parsed.weather;
      }
      logger.info(
        {
          code: room.code,
          loadedBlocks: room.blockMap?.size ?? 0,
          protectedSpawnBlocks: room.spawnProtectedMap?.size ?? 0,
          spawnProtectionEnabled: room.spawnProtectionEnabled,
        },
        "24/7 Welt aus Turso-Datenbank geladen",
      );
    } else {
      logger.info({ code: room.code }, "Keine gespeicherte Welt in Turso gefunden - starte frisch");
    }
  } catch (err) {
    logger.error({ err }, "Fehler beim Laden der Welt aus Turso");
  }
}

async function saveDedicatedWorldNow(room: Room): Promise<void> {
  if (isSavingToDb) return;
  isSavingToDb = true;
  try {
    const payload = JSON.stringify({
      blocks: room.blockMap ? [...room.blockMap.values()] : [],
      dayTime: getCurrentDedicatedDayTime(room),
      weather: room.weather ?? "clear",
      spawnProtectionEnabled: room.spawnProtectionEnabled ?? true,
      chests: [...(room.chestWorld?.chests ?? [])],
      positions: [...(room.positions ?? [])],
    });
    await executeTurso(
      "INSERT INTO dedicated_worlds (code, state_json, updated_at) VALUES (?, ?, ?) ON CONFLICT(code) DO UPDATE SET state_json = excluded.state_json, updated_at = excluded.updated_at",
      [
        { type: "text", value: room.code },
        { type: "text", value: payload },
        { type: "integer", value: String(Date.now()) },
      ],
    );
    logger.debug({ savedBlocks: room.blockMap?.size ?? 0 }, "24/7 Welt in Turso gespeichert");

    // Nur an verbundene Admins senden
    const adminChatMsg = {
      type: "chat",
      text: "World saved (Debug feature -> Man muss aktuell damit leben)",
      sender: "Server",
      timestamp: Date.now(),
      systemMessage: true,
    };

    for (const peer of room.peers.values()) {
      if (peer.isAdmin && peer.socket?.readyState === WebSocket.OPEN) {
        sendJson(peer.socket, {
          type: "game-data",
          fromId: room.host.id,
          data: adminChatMsg,
        });
      }
    }
  } catch (err) {
    logger.error({ err }, "Fehler beim Speichern der Welt in Turso");
    for (const peer of room.peers.values()) {
      if (peer.isAdmin && peer.socket?.readyState === WebSocket.OPEN) {
        sendJson(peer.socket, {
          type: "game-data",
          fromId: room.host.id,
          data: {
            type: "chat",
            text: "Fehler beim Speichern der Welt in Turso",
            sender: "Server",
            timestamp: Date.now(),
            systemMessage: true,
          },
        });
      }
    }
  } finally {
    isSavingToDb = false;
  }
}

function scheduleSaveDedicatedWorld(room: Room): void {
  if (saveTimer) clearTimeout(saveTimer);
  saveTimer = setTimeout(() => {
    saveTimer = null;
    void saveDedicatedWorldNow(room);
  }, 5000);
}

function sendJson(socket: WebSocket | null, value: unknown): void {
  if (socket && socket.readyState === WebSocket.OPEN) {
    socket.send(JSON.stringify(value));
  }
}

function parseBanArgs(args: string[]): { until: number | null; reason: string } {
  const first = args[0]?.trim() ?? "";
  const match = first.match(/^(\d+)([smhdw])$/i);
  if (!match) {
    return { until: null, reason: args.join(" ").trim() };
  }
  const amount = Number(match[1]);
  const unit = match[2].toLowerCase();
  const multipliers: Record<string, number> = {
    s: 1_000,
    m: 60_000,
    h: 3_600_000,
    d: 86_400_000,
    w: 604_800_000,
  };
  const until = amount > 0 ? Date.now() + amount * multipliers[unit] : null;
  return { until, reason: args.slice(1).join(" ").trim() };
}

function sendBanned(
  socket: WebSocket | null,
  fromId: string,
  reason: string | null | undefined,
  until: number | null = null,
  bannedBy?: string,
): void {
  sendJson(socket, {
    type: "game-data",
    fromId,
    data: {
      type: "banned",
      reason: reason?.trim() ?? "",
      until,
      bannedBy,
    },
  });
}


function savedSpawn(room: Room, accountId: string): unknown {
  const pos = room.positions?.get(accountId);
  if (!pos || !room.worldInit) return room.worldInit;
  return { ...(room.worldInit as object), spawn: { x: pos.x - 3, y: pos.y, z: pos.z - 3 } };
}

function rejectUpgrade(socket: Duplex, status: number, text: string): void {
  socket.write(`HTTP/1.1 ${status} ${text}\r\nConnection: close\r\n\r\n`);
  socket.destroy();
}

function getCurrentDedicatedDayTime(room: Room): number {
  const base = room.dayTime ?? 0.28;
  const last = room.lastTimeUpdate ?? Date.now();
  const elapsedSec = Math.max(0, (Date.now() - last) / 1000);
  return (base + elapsedSec / 1200) % 1;
}

function ensureDedicatedRoom(): Room {
  const existing = rooms.get(DEDICATED_CODE);
  if (existing) return existing;

  const serverHost: RoomPeer = {
    id: "server-host",
    role: "host",
    socket: null,
    accountId: "",
    username: "Server",
    isAdmin: true,
    isVip: false,
    connectedAt: Date.now(),
  };
  const dedicatedRoom: Room = {
    code: DEDICATED_CODE,
    host: serverHost,
    peers: new Map([[serverHost.id, serverHost]]),
    expiresAt: Number.MAX_SAFE_INTEGER,
    isDedicated: true,
    worldInit: {
      type: "world-init",
      seed: DEDICATED_SEED,
      worldType: "normal",
      mode: "CREATIVE",
      modeLocked: false,
      worldBorderEnabled: true,
      viewDistance: 8,
      fogEnabled: true,
      spawn: { x: 0, y: 120, z: 0 },
    },
    blockMap: new Map(),
    spawnProtectedMap: new Map(),
    spawnProtectionEnabled: true,
    chatHistory: [],
    dayTime: 0.28,
    lastTimeUpdate: Date.now(),
    weather: "clear",
    weatherTimer: 300,
  };

  worldManager.resetWorld("normal", DEDICATED_SEED);
  dedicatedRoom.positions = new Map();
  dedicatedRoom.chestWorld = {
    chests: new Map(),
    locks: new Map(),
    blockTypeAt: (key) => dedicatedRoom.blockMap?.get(key)?.blockType,
  };
  dedicatedRoom.tntWorld = {
    active: 0,
    blockOverride: (x, y, z) => dedicatedRoom.blockMap?.get(`${x},${y},${z}`)?.blockType,
    setBlock: (x, y, z, blockType) => {
      const key = `${x},${y},${z}`;
      if (dedicatedRoom.chestWorld) onChestBlockChange(dedicatedRoom.chestWorld, key, blockType);
      dedicatedRoom.blockMap?.set(key, { type: "block-change", x, y, z, blockType });
      scheduleSaveDedicatedWorld(dedicatedRoom);
    },
    broadcast: (data) => {
      for (const other of dedicatedRoom.peers.values()) {
        sendJson(other.socket, { type: "game-data", fromId: dedicatedRoom.host.id, data });
      }
    },
  };
  rooms.set(DEDICATED_CODE, dedicatedRoom);
  logger.info({ code: DEDICATED_CODE }, "24/7 Dedicated Multiplayer Room ready");
  void initAndLoadDedicatedWorld(dedicatedRoom);
  return dedicatedRoom;
}

function createRoom(hostSocket: WebSocket, account: Account): Room {
  let code = "";
  do {
    code = String(randomInt(100_000, 1_000_000));
  } while (rooms.has(code) || code === DEDICATED_CODE);

  const host: RoomPeer = {
    id: randomUUID(),
    role: "host",
    socket: hostSocket,
    accountId: account.id,
    username: account.username,
    isAdmin: account.isAdmin,
    isVip: account.isVip,
    connectedAt: Date.now(),
  };
  const room: Room = {
    code,
    host,
    peers: new Map([[host.id, host]]),
    expiresAt: Date.now() + ROOM_TTL_MS,
    worldBans: new Map(),
  };
  rooms.set(code, room);
  sendJson(hostSocket, { type: "room-created", code, peerId: host.id });
  logger.info({ activeRooms: rooms.size }, "Multiplayer room created");
  return room;
}

function closeRoom(room: Room, reason: string): void {
  if (room.isDedicated) return;
  if (rooms.get(room.code) !== room) return;
  rooms.delete(room.code);
  for (const peer of room.peers.values()) {
    if (peer.role !== "host") sendJson(peer.socket, { type: "room-closed", reason });
    if (peer.socket && peer.socket.readyState === WebSocket.OPEN) {
      peer.socket.close(1000, reason);
    }
  }
  logger.info({ activeRooms: rooms.size }, "Multiplayer room closed");
}

function broadcastDedicated(
  room: Room,
  senderId: string,
  gameMessage: Record<string, unknown>,
): void {
  for (const peer of room.peers.values()) {
    if (peer.id === senderId || !peer.socket) continue;
    sendJson(peer.socket, { type: "game-data", fromId: senderId, data: gameMessage });
  }
}

/**
 * PvP im 24/7-Raum: Der Server prüft Reichweite, Blickrichtung und Schlagfrequenz
 * anhand der zuletzt gemeldeten Positionen und verteilt den Schaden an alle.
 * Das Ziel muss im Survival-Modus sein.
 */
function handleDedicatedPlayerAttack(
  room: Room,
  attacker: RoomPeer,
  msg: Record<string, unknown>,
): void {
  if (typeof msg.targetPlayerId !== "string") return;
  const target = room.peers.get(msg.targetPlayerId);
  if (!target || target.id === attacker.id || !target.socket) return;
  const a = attacker.state;
  const t = target.state;
  if (!a || !t || t.mode !== "SURVIVAL") return;

  const ranged = msg.ranged === true;
  const now = Date.now();
  if (now - (attacker.lastAttackAt ?? 0) < (ranged ? 250 : 380)) return;
  attacker.lastAttackAt = now;

  const rawDamage =
    typeof msg.damage === "number" && Number.isFinite(msg.damage) ? msg.damage : 4;
  const damage = Math.min(8, Math.max(1, rawDamage));

  const dx = t.x - a.x;
  const dy = t.y - a.y;
  const dz = t.z - a.z;
  if (Math.hypot(dx, dy, dz) > (ranged ? 36 : 4) || Math.abs(dy) > (ranged ? 24 : 2.2)) return;
  if (!ranged) {
    const facing = -Math.sin(a.yaw) * dx - Math.cos(a.yaw) * dz;
    if (facing / Math.max(0.001, Math.hypot(dx, dz)) < 0.45) return;
  }

  const horizontal = Math.hypot(dx, dz) || 1;
  const strength = ranged ? 3.5 : 2.2;
  const damageMessage = {
    type: "player-damage",
    targetPlayerId: target.id,
    damage,
    cause: ranged ? "Pfeil" : "Kampf",
    knockback: [
      (dx / horizontal) * strength,
      ranged ? 0.65 : 0.35,
      (dz / horizontal) * strength,
    ],
  };
  // An alle: das Ziel bekommt den Schaden, alle anderen sehen den Treffer-Blitz
  for (const peer of room.peers.values()) {
    if (peer.socket) {
      sendJson(peer.socket, { type: "game-data", fromId: room.host.id, data: damageMessage });
    }
  }
}

function getOnlinePlayers(room: Room): Array<{
  peerId: string;
  username: string;
  isAdmin: boolean;
  isVip: boolean;
  isHost: boolean;
}> {
  return [...room.peers.values()]
    .filter((peer) => peer.accountId && peer.socket?.readyState === WebSocket.OPEN)
    .map((peer) => ({
      peerId: peer.id,
      username: peer.username,
      isAdmin: peer.isAdmin,
      isVip: peer.isVip,
      isHost: !room.isDedicated && peer.id === room.host.id,
    }));
}

function sendPlayersList(room: Room, socket?: WebSocket): void {
  const packet = { type: "players-list", players: getOnlinePlayers(room) };
  if (socket) {
    sendJson(socket, packet);
    return;
  }
  for (const peer of room.peers.values()) {
    if (peer.socket?.readyState === WebSocket.OPEN) sendJson(peer.socket, packet);
  }
}

function broadcastRoomSystemMessage(room: Room, text: string, excludePeerId?: string): void {
  const gameMessage = {
    type: "chat",
    text,
    sender: "Server",
    timestamp: Date.now(),
    systemMessage: true,
  };
  for (const peer of room.peers.values()) {
    if (peer.id === excludePeerId) continue;
    sendJson(peer.socket, {
      type: "game-data",
      fromId: room.host.id,
      data: gameMessage,
    });
  }
}

function handleChatUtilityCommand(room: Room, peer: RoomPeer, text: string): boolean {
  if (/^\/players(?:\s|$)/i.test(text)) {
    sendPlayersList(room, peer.socket ?? undefined);
    return true;
  }
  if (!/^\/(?:msg|tell|w)(?:\s|$)/i.test(text)) return false;

  const match = text.match(/^\/(?:msg|tell|w)\s+(\S+)\s+(.+)$/i);
  const peerSocket = peer.socket;
  if (!peerSocket) return true;
  if (!match) {
    sendJson(peerSocket, {
      type: "game-data",
      fromId: room.host.id,
      data: {
        type: "chat",
        text: "Nutzung: /msg <Spieler> <Nachricht>",
        sender: "Server",
        timestamp: Date.now(),
      },
    });
    return true;
  }

  const targetName = match[1];
  const target = [...room.peers.values()].find((candidate) =>
    candidate.accountId &&
    candidate.socket?.readyState === WebSocket.OPEN &&
    candidate.username.toLocaleLowerCase("de") === targetName.toLocaleLowerCase("de")
  );
  if (!target) {
    sendJson(peerSocket, {
      type: "game-data",
      fromId: room.host.id,
      data: {
        type: "chat",
        text: `Spieler '${targetName}' ist nicht online.`,
        sender: "Server",
        timestamp: Date.now(),
      },
    });
    return true;
  }

  const timestamp = Date.now();
  const content = match[2].trim();
  const targetSocket = target.socket;
  if (!targetSocket) {
    sendJson(peerSocket, {
      type: "game-data",
      fromId: room.host.id,
      data: {
        type: "chat",
        text: `Spieler '${targetName}' ist nicht online.`,
        sender: "Server",
        timestamp,
      },
    });
    return true;
  }
  sendJson(peerSocket, {
    type: "game-data",
    fromId: room.host.id,
    data: {
      type: "chat",
      text: content,
      sender: peer.username,
      playerId: peer.id,
      timestamp,
      isAdmin: peer.isAdmin,
      isVip: peer.isVip,
      privateMessage: "sent",
      recipient: target.username,
    },
  });
  sendJson(targetSocket, {
    type: "game-data",
    fromId: room.host.id,
    data: {
      type: "chat",
      text: content,
      sender: peer.username,
      playerId: peer.id,
      timestamp,
      isAdmin: peer.isAdmin,
      isVip: peer.isVip,
      privateMessage: "received",
      recipient: target.username,
    },
  });
  return true;
}

function attachPeer(socket: WebSocket, room: Room, peer: RoomPeer): void {
  room.peers.set(peer.id, peer);
  sendPlayersList(room);
  broadcastRoomSystemMessage(room, `${peer.username} joined the game`);

  socket.on("message", async (data, isBinary) => {
    const payload = Array.isArray(data)
      ? Buffer.concat(data)
      : Buffer.isBuffer(data)
        ? data
        : Buffer.from(data);
    if (isBinary || payload.byteLength > MAX_SIGNAL_BYTES) {
      socket.close(1009, "Signaling message too large");
      return;
    }

    let message: unknown;
    try {
      message = JSON.parse(payload.toString());
    } catch {
      socket.close(1003, "Invalid signaling message");
      return;
    }
    if (!message || typeof message !== "object") return;

    const packet = message as Record<string, unknown>;
    if (!room.isDedicated) {
      room.expiresAt = Date.now() + ROOM_TTL_MS;
    }

    if (packet.type === "heartbeat") {
      sendJson(socket, { type: "heartbeat" });
      return;
    }

    if (
      packet.type === "game-data" &&
      packet.data &&
      typeof packet.data === "object" &&
      (packet.data as Record<string, unknown>).type === "chat" &&
      typeof (packet.data as Record<string, unknown>).text === "string"
    ) {
      const cleanText = ((packet.data as Record<string, unknown>).text as string).trim().slice(0, 300);
      if (handleChatUtilityCommand(room, peer, cleanText)) return;
      const handled = await handleModerationCommand(cleanText, {
        actor: peer,
        peers: room.peers.values(),
        actorIsHost: !room.isDedicated && peer.id === room.host.id,
        send: (to, data) => sendJson(to.socket, { type: "game-data", fromId: room.host.id, data }),
        setVip,
        onRankChanged: () => sendPlayersList(room),
      });
      if (handled) return;
    }

    if (!room.isDedicated && packet.type === "game-data" && packet.data && typeof packet.data === "object") {
      const gameMsg = packet.data as Record<string, unknown>;
      if (gameMsg.type === "chat" && typeof gameMsg.text === "string") {
        const cleanText = gameMsg.text.trim().slice(0, 300);

        if (/^\/ban(?:\s|$)/i.test(cleanText)) {
          if (peer.id !== room.host.id && !peer.isAdmin) {
            sendJson(socket, {
              type: "game-data",
              fromId: room.host.id,
              data: { type: "chat", text: "Dir fehlt die Berechtigung für diesen Befehl.", sender: "Server", timestamp: Date.now() },
            });
            return;
          }
          const parts = cleanText.split(/\s+/);
          const targetName = parts[1]?.trim() ?? "";
          const reason = parts.slice(2).join(" ").trim();
          if (!targetName) {
            sendJson(socket, {
              type: "game-data",
              fromId: room.host.id,
              data: { type: "chat", text: "Nutzung: /ban <Spielername> [Begründung]", sender: "Server", timestamp: Date.now() },
            });
            return;
          }
          if (targetName.toLocaleLowerCase("de") === "tipecraft") {
            sendJson(socket, {
              type: "game-data",
              fromId: room.host.id,
              data: { type: "chat", text: "Der Administrator-Account TipeCraft kann nicht gebannt werden.", sender: "Server", timestamp: Date.now() },
            });
            return;
          }
          const target = [...room.peers.values()].find((candidate) =>
            candidate.username.toLocaleLowerCase("de") === targetName.toLocaleLowerCase("de")
          );
          if (!target) {
            sendJson(socket, {
              type: "game-data",
              fromId: room.host.id,
              data: { type: "chat", text: `Spieler „${targetName}“ wurde nicht gefunden.`, sender: "Server", timestamp: Date.now() },
            });
            return;
          }
          room.worldBans?.set(target.username.toLocaleLowerCase("de"), reason);
          sendBanned(target.socket, room.host.id, reason);
          sendJson(target.socket, {
            type: "game-data",
            fromId: room.host.id,
            data: {
              type: "chat",
              text: reason ? `Du wurdest aus dieser Web-Welt gebannt: ${reason}` : "Du wurdest aus dieser Web-Welt gebannt.",
              sender: "Server",
              timestamp: Date.now(),
            },
          });
          target.socket?.close(1008, reason || "Aus der Web-Welt gebannt");
          sendJson(socket, {
            type: "game-data",
            fromId: room.host.id,
            data: { type: "chat", text: `✓ ${target.username} wurde aus dieser Web-Welt gebannt.`, sender: "Server", timestamp: Date.now() },
          });
        } else if (/^\/unban(?:\s|$)/i.test(cleanText)) {
          if (peer.id !== room.host.id && !peer.isAdmin) {
            sendJson(socket, {
              type: "game-data",
              fromId: room.host.id,
              data: { type: "chat", text: "Dir fehlt die Berechtigung für diesen Befehl.", sender: "Server", timestamp: Date.now() },
            });
            return;
          }
          const targetName = cleanText.split(/\s+/).slice(1).join(" ").trim();
          if (!targetName) {
            sendJson(socket, {
              type: "game-data",
              fromId: room.host.id,
              data: { type: "chat", text: "Nutzung: /unban <Spielername>", sender: "Server", timestamp: Date.now() },
            });
            return;
          }
          room.worldBans?.delete(targetName.toLocaleLowerCase("de"));
          sendJson(socket, {
            type: "game-data",
            fromId: room.host.id,
            data: { type: "chat", text: `✓ Der Bann für ${targetName} wurde in dieser Web-Welt aufgehoben.`, sender: "Server", timestamp: Date.now() },
          });
        } else if (!cleanText.startsWith("/")) {
          for (const other of room.peers.values()) {
            if (other.id !== peer.id && other.socket) {
              sendJson(other.socket, {
                type: "game-data",
                fromId: peer.id,
                data: { type: "chat", text: cleanText, sender: peer.username, isAdmin: peer.isAdmin, isVip: peer.isVip, playerId: peer.id, timestamp: Date.now() },
              });
            }
          }
        }
        return;
      }
    }

    if (
      room.isDedicated &&
      packet.type === "game-data" &&
      packet.data &&
      typeof packet.data === "object"
    ) {
      const gameMsg = packet.data as Record<string, unknown>;
      if (gameMsg.type === "player-state") {
        // Position/Modus für die serverseitige PvP-Prüfung merken
        if (
          typeof gameMsg.x === "number" && Number.isFinite(gameMsg.x) &&
          typeof gameMsg.y === "number" && Number.isFinite(gameMsg.y) &&
          typeof gameMsg.z === "number" && Number.isFinite(gameMsg.z) &&
          typeof gameMsg.yaw === "number" && Number.isFinite(gameMsg.yaw)
        ) {
          if (!isInsideBorder(gameMsg.x, gameMsg.z)) {
            const last = peer.state ?? { x: 0, y: 120, z: 0 };
            sendJson(socket, {
              type: "game-data",
              fromId: room.host.id,
              data: { type: "position-correct", x: last.x, y: last.y, z: last.z },
            });
            return;
          }
          peer.state = {
            x: gameMsg.x,
            y: gameMsg.y,
            z: gameMsg.z,
            yaw: gameMsg.yaw,
            mode: gameMsg.mode === "SURVIVAL" ? "SURVIVAL" : "CREATIVE",
          };
        }
        const normalized = {
          ...gameMsg,
          playerId: peer.id,
          username: peer.username,
          isAdmin: peer.isAdmin,
          isVip: peer.isVip,
        };
        broadcastDedicated(room, peer.id, normalized);
      } else if (gameMsg.type === "player-attack") {
        handleDedicatedPlayerAttack(room, peer, gameMsg);
      } else if (
        room.chestWorld &&
        (gameMsg.type === "chest-open" || gameMsg.type === "chest-update" || gameMsg.type === "chest-close")
      ) {
        const { reply, changed } = handleChestMessage(room.chestWorld, peer, gameMsg);
        if (reply) sendJson(socket, { type: "game-data", fromId: room.host.id, data: reply });
        if (changed) scheduleSaveDedicatedWorld(room);
      } else if (gameMsg.type === "tnt-primed" || gameMsg.type === "explosion") {
        return; // darf nur der Server erzeugen
      } else if (gameMsg.type === "tnt-ignite") {
        const { x, y, z } = gameMsg as { x: number; y: number; z: number };
        const p = peer.state;
        if (
          room.tntWorld && p && [x, y, z].every(Number.isInteger) &&
          Math.hypot(p.x - x - 0.5, p.y - y, p.z - z - 0.5) <= 8
        ) igniteTnt(room.tntWorld, x, y, z);
      } else if (gameMsg.type === "block-change") {
        if (
          room.blockMap &&
          Number.isInteger(gameMsg.x) &&
          Number.isInteger(gameMsg.y) &&
          Number.isInteger(gameMsg.z) &&
          Number.isInteger(gameMsg.blockType) &&
          isInsideBorder(gameMsg.x as number, gameMsg.z as number) &&
          (gameMsg.blockType as number) >= 0 &&
          (gameMsg.blockType as number) <= 0xffff
        ) {
          const x = gameMsg.x as number;
          const y = gameMsg.y as number;
          const z = gameMsg.z as number;
          const blockType = gameMsg.blockType as number;
          const key = `${x},${y},${z}`;

          if (isSpawnProtectedCoord(x, z)) {
            if (room.spawnProtectionEnabled !== false) {
              // Schutz ist AN: Änderung blockieren und gespeicherten Block wiederherstellen
              const protectedBlockType = room.spawnProtectedMap?.get(key);
              if (protectedBlockType !== undefined) {
                sendJson(socket, {
                  type: "game-data",
                  fromId: room.host.id,
                  data: { type: "block-change", x, y, z, blockType: protectedBlockType },
                });
              }
              sendJson(socket, {
                type: "game-data",
                fromId: room.host.id,
                data: {
                  type: "chat",
                  text: "Der Spawn-Chunk ist geschützt!",
                  sender: "Server",
                  timestamp: Date.now(),
                },
              });
              return;
            } else {
              // Schutz ist AUS: Bauwerke im Spawn-Chunk werden mit aktualisiert und gespeichert!
              room.spawnProtectedMap?.set(key, blockType);
            }
          }

          if (room.chestWorld) onChestBlockChange(room.chestWorld, key, blockType);
          room.blockMap.set(key, { type: "block-change", x, y, z, blockType });
          if (room.blockMap.size > MAX_BLOCK_HISTORY) {
            const oldestKey = room.blockMap.keys().next().value;
            if (oldestKey) room.blockMap.delete(oldestKey);
          }
          scheduleSaveDedicatedWorld(room);
          broadcastDedicated(room, peer.id, gameMsg);
        }
      } else if (gameMsg.type === "chat" && typeof gameMsg.text === "string") {
        const cleanText = gameMsg.text.trim().slice(0, 300);

        if (/^\/unban(?:\s|$)/i.test(cleanText)) {
          const targetName = cleanText.split(/\s+/).slice(1).join(" ").trim();
          if (!peer.isAdmin) {
            sendJson(socket, {
              type: "game-data",
              fromId: room.host.id,
              data: { type: "chat", text: "Dir fehlt die Berechtigung für diesen Befehl.", sender: "Server", timestamp: Date.now() },
            });
            return;
          }
          if (!targetName) {
            sendJson(socket, {
              type: "game-data",
              fromId: room.host.id,
              data: { type: "chat", text: "Nutzung: /unban <Spielername>", sender: "Server", timestamp: Date.now() },
            });
            return;
          }
          await removeServerBan(targetName);
          sendJson(socket, {
            type: "game-data",
            fromId: room.host.id,
            data: { type: "chat", text: `✓ Der 24/7-Server-Bann für ${targetName} wurde aufgehoben.`, sender: "Server", timestamp: Date.now() },
          });
          return;
        }
                if (/^\/ban(?:\s|$)/i.test(cleanText)) {
          if (!peer.isAdmin) {
            sendJson(socket, {
              type: "game-data",
              fromId: room.host.id,
              data: { type: "chat", text: "Dir fehlt die Berechtigung für diesen Befehl.", sender: "Server", timestamp: Date.now() },
            });
            return;
          }
          const parts = cleanText.split(/\s+/);
          const targetName = parts[1]?.trim() ?? "";
          const { until, reason } = parseBanArgs(parts.slice(2));
          if (!targetName) {
            sendJson(socket, {
              type: "game-data",
              fromId: room.host.id,
              data: { type: "chat", text: "Nutzung: /ban <Spielername> [Dauer z.B. 10m, 2h, 1d] [Begründung]", sender: "Server", timestamp: Date.now() },
            });
            return;
          }
          if (targetName.toLocaleLowerCase("de") === "tipecraft") {
            sendJson(socket, {
              type: "game-data",
              fromId: room.host.id,
              data: { type: "chat", text: "Der Administrator-Account TipeCraft kann nicht gebannt werden.", sender: "Server", timestamp: Date.now() },
            });
            return;
          }
                    await addServerBan(targetName, reason, until, peer.username);

          const target = [...room.peers.values()].find((candidate) => candidate.username.toLocaleLowerCase("de") === targetName.toLocaleLowerCase("de"));
          if (target?.socket) {
            sendBanned(target.socket, room.host.id, reason, until, peer.username);
            sendJson(target.socket, {
              type: "game-data",
              fromId: room.host.id,
              data: {
                type: "chat",
                text: reason ? `Du wurdest vom 24/7-Server gebannt: ${reason}` : "Du wurdest vom 24/7-Server gebannt.",
                sender: "Server",
                timestamp: Date.now(),
              },
            });
            target.socket.close(1008, reason || "Vom 24/7-Server gebannt");
          }
          const durationLabel = until ? `für ${parts[2]}` : "dauerhaft";
          sendJson(socket, {
            type: "game-data",
            fromId: room.host.id,
            data: { type: "chat", text: `✓ ${targetName} wurde ${durationLabel} vom 24/7-Server gebannt.`, sender: "Server", timestamp: Date.now() },
          });
          return;
        }


        
          if (targetName.toLocaleLowerCase("de") === "tipecraft") {
            sendJson(socket, {
              type: "game-data",
              fromId: room.host.id,
              data: { type: "chat", text: "Der Administrator-Account TipeCraft kann nicht gebannt werden.", sender: "Server", timestamp: Date.now() },
            });
            return;
          }
          await addServerBan(targetName, reason);
          const target = [...room.peers.values()].find((candidate) => candidate.username.toLocaleLowerCase("de") === targetName.toLocaleLowerCase("de"));
          if (target?.socket) {
            sendBanned(target.socket, room.host.id, reason);
            sendJson(target.socket, {
              type: "game-data",
              fromId: room.host.id,
              data: {
                type: "chat",
                text: reason ? `Du wurdest vom 24/7-Server gebannt: ${reason}` : "Du wurdest vom 24/7-Server gebannt.",
                sender: "Server",
                timestamp: Date.now(),
              },
            });
            target.socket.close(1008, reason || "Vom 24/7-Server gebannt");
          }
          sendJson(socket, {
            type: "game-data",
            fromId: room.host.id,
            data: { type: "chat", text: `✓ ${targetName} wurde dauerhaft vom 24/7-Server gebannt.`, sender: "Server", timestamp: Date.now() },
          });
          return;
        }

        if (/^\/spawnprotection(?:\s|$)/i.test(cleanText)) {
          if (!peer.isAdmin) {
            sendJson(socket, {
              type: "game-data",
              fromId: room.host.id,
              data: {
                type: "chat",
                text: "Dir fehlt die Berechtigung für diesen Admin-Befehl.",
                sender: "Server",
                timestamp: Date.now(),
              },
            });
            return;
          }

          const parts = cleanText.split(/\s+/);
          const modeArg = parts[1]?.toLowerCase();

          if (modeArg === "on") {
            room.spawnProtectionEnabled = true;
            // Aktuellen Stand im Spawn-Chunk als neuen geschützten Stand einfrieren
            room.spawnProtectedMap?.clear();
            for (const [k, b] of room.blockMap?.entries() ?? []) {
              if (isSpawnProtectedCoord(b.x, b.z)) {
                room.spawnProtectedMap?.set(k, b.blockType);
              }
            }
            scheduleSaveDedicatedWorld(room);
            sendJson(socket, {
              type: "game-data",
              fromId: room.host.id,
              data: {
                type: "chat",
                text: "✓ Spawn-Schutz AKTIVIERT (aktueller Stand gespeichert).",
                sender: "Server",
                timestamp: Date.now(),
              },
            });
          } else if (modeArg === "off") {
            room.spawnProtectionEnabled = false;
            scheduleSaveDedicatedWorld(room);
            sendJson(socket, {
              type: "game-data",
              fromId: room.host.id,
              data: {
                type: "chat",
                text: "✓ Spawn-Schutz DEAKTIVIERT (du kannst jetzt am Spawn bauen).",
                sender: "Server",
                timestamp: Date.now(),
              },
            });
          } else {
            sendJson(socket, {
              type: "game-data",
              fromId: room.host.id,
              data: {
                type: "chat",
                text: "Nutzung: /spawnprotection on|off",
                sender: "Server",
                timestamp: Date.now(),
              },
            });
          }
          // Befehl wird NICHT im öffentlichen Chat-Verlauf gespeichert und NICHT an andere gesendet!
          return;
        }

        if (cleanText.length > 0 && !cleanText.startsWith("/")) {
          const chatItem: ChatItem = {
            type: "chat",
            text: cleanText,
            sender: peer.username,
            isAdmin: peer.isAdmin,
            isVip: peer.isVip,
            playerId: peer.id,
            timestamp: Date.now(),
          };
          if (room.chatHistory) {
            room.chatHistory.push(chatItem);
            if (room.chatHistory.length > MAX_CHAT_HISTORY) {
              room.chatHistory.shift();
            }
          }
          broadcastDedicated(room, peer.id, chatItem as unknown as Record<string, unknown>);
        }
      } else if (gameMsg.type === "time-sync" && typeof gameMsg.dayTime === "number") {
        room.dayTime = gameMsg.dayTime % 1;
        room.lastTimeUpdate = Date.now();
        if (gameMsg.weather === "clear" || gameMsg.weather === "rain") {
          room.weather = gameMsg.weather;
        }
        if (typeof gameMsg.weatherTimer === "number") {
          room.weatherTimer = gameMsg.weatherTimer;
        }
        scheduleSaveDedicatedWorld(room);
        broadcastDedicated(room, peer.id, gameMsg);
      }
      return;
    }

    if (
      packet.type !== "signal" ||
      typeof packet.targetId !== "string" ||
      !packet.signal ||
      typeof packet.signal !== "object"
    ) {
      return;
    }

    const target = room.peers.get(packet.targetId);
    if (
      !target ||
      target.role === peer.role ||
      !target.socket ||
      target.socket.readyState !== WebSocket.OPEN
    ) {
      return;
    }
    sendJson(target.socket, {
      type: "signal",
      fromId: peer.id,
      signal: packet.signal,
    });
  });

  socket.on("close", () => {
    if (peer.accountId) releaseServerSession(peer.accountId, socket);
    if (peer.accountId) {
      void recordAccountDisconnect(peer.accountId, peer.connectedAt).catch((error: unknown) => {
        logger.error({ err: error, username: peer.username }, "Failed to record multiplayer playtime");
      });
    }
    if (!room.isDedicated && rooms.get(room.code) !== room) return;
    if (peer.role === "host") {
      broadcastRoomSystemMessage(room, `${peer.username} left the game`, peer.id);
      closeRoom(room, "Host left");
      return;
    }

    room.peers.delete(peer.id);
    if (room.chestWorld) releaseChests(room.chestWorld, peer.id);
    if (peer.state && room.positions) {
      room.positions.set(peer.accountId, { x: peer.state.x, y: peer.state.y, z: peer.state.z });
      scheduleSaveDedicatedWorld(room);
    }
    if (room.isDedicated) {
      for (const other of room.peers.values()) {
        if (other.socket) sendJson(other.socket, { type: "peer-left", peerId: peer.id });
      }
    } else {
      room.expiresAt = Date.now() + ROOM_TTL_MS;
      sendJson(room.host.socket, { type: "peer-left", peerId: peer.id });
    }
    sendPlayersList(room);
    broadcastRoomSystemMessage(room, `${peer.username} left the game`);
  });

  socket.on("error", (error) => {
    logger.debug({ err: error, role: peer.role }, "Multiplayer signaling socket error");
  });
}

export function attachMultiplayerSignaling(server: Server): WebSocketServer {
  const dedicatedRoom = ensureDedicatedRoom();

  const webSocketServer = new WebSocketServer({
    noServer: true,
    maxPayload: MAX_SIGNAL_BYTES,
    perMessageDeflate: false,
  });

  server.on("upgrade", (request: IncomingMessage, socket, head) => {
    const url = new URL(request.url ?? "/", "http://localhost");
    if (url.pathname !== "/api/multiplayer") {
      rejectUpgrade(socket, 404, "Not Found");
      return;
    }

    const role = url.searchParams.get("role");
    const code = url.searchParams.get("code") ?? "";
    if (role !== "host" && role !== "guest") {
      rejectUpgrade(socket, 400, "Bad Request");
      return;
    }
    if (role === "guest" && !/^\d{6}$/.test(code)) {
      rejectUpgrade(socket, 400, "Invalid Room Code");
      return;
    }

    webSocketServer.handleUpgrade(request, socket, head, (webSocket) => {
      let authenticated = false;
      let authenticatedAccountId: string | null = null;
      const authTimeout = setTimeout(() => {
        if (!authenticated) webSocket.close(1008, "Authentication required");
      }, 10_000);
      webSocket.once("close", () => clearTimeout(authTimeout));

      webSocket.once("message", (data, isBinary) => {
        clearTimeout(authTimeout);
        void (async () => {
          if (isBinary || Buffer.byteLength(data.toString()) > MAX_SIGNAL_BYTES) {
            webSocket.close(1009, "Invalid authentication message");
            return;
          }
          let message: unknown;
          try {
            message = JSON.parse(data.toString());
          } catch {
            webSocket.close(1003, "Invalid authentication message");
            return;
          }
          if (!message || typeof message !== "object") {
            webSocket.close(1008, "Authentication required");
            return;
          }
          const authMessage = message as Record<string, unknown>;
          if (authMessage.type !== "authenticate" || typeof authMessage.token !== "string") {
            sendJson(webSocket, { type: "error", message: "Bitte melde dich an, bevor du Multiplayer beitrittst." });
            webSocket.close(1008, "Authentication required");
            return;
          }

          const account = await verifySessionToken(authMessage.token);
          if (!account) {
            sendJson(webSocket, { type: "error", message: "Deine Sitzung ist ungültig oder abgelaufen. Bitte melde dich erneut an." });
            webSocket.close(1008, "Invalid session");
            return;
          }
          if (account.isBanned) {
            sendBanned(webSocket, "server-host", account.banReason);
            sendJson(webSocket, {
              type: "error",
              message: account.banReason?.trim()
                ? `Dieser Account wurde gebannt: ${account.banReason}`
                : "Dieser Account wurde global gebannt.",
            });
            webSocket.close(1008, "Globally banned");
            return;
          }
          if (!registerServerSession(account.id, webSocket)) {
            sendJson(webSocket, {
              type: "error",
              message: "Dieser Account ist bereits auf einem Server online.",
            });
            webSocket.close(1008, "Already connected");
            return;
          }
          authenticatedAccountId = account.id;
          await markAccountOnline(account.id);
          if (webSocket.readyState !== WebSocket.OPEN) return;
          authenticated = true;

          if (role === "host") {
            if (rooms.size >= MAX_ACTIVE_ROOMS) {
              releaseServerSession(account.id, webSocket);
              sendJson(webSocket, {
                type: "error",
                message: "Derzeit sind zu viele Web-Welten aktiv. Bitte später erneut versuchen.",
              });
              webSocket.close(1013, "Too many rooms");
              return;
            }
            const room = createRoom(webSocket, account);
            attachPeer(webSocket, room, room.host);
            return;
          }

          const room = rooms.get(code);
          const isHostAlive =
            room?.isDedicated || room?.host.socket?.readyState === WebSocket.OPEN;
          if (!room || room.expiresAt <= Date.now() || !isHostAlive) {
            sendJson(webSocket, {
              type: "error",
              message: "Diese Web-Welt wurde nicht gefunden oder ist nicht mehr verfügbar.",
            });
            releaseServerSession(account.id, webSocket);
            webSocket.close(1008, "Room not found");
            return;
          }
                    if (code === DEDICATED_CODE) {
            const serverBan = await getServerBan(account.username);
            if (serverBan) {
              sendBanned(webSocket, room.host.id, serverBan.reason, serverBan.until, serverBan.bannedBy);


              sendJson(webSocket, {
                type: "error",
                message: serverBan.reason?.trim()
                  ? `Du wurdest vom 24/7-Server gebannt: ${serverBan.reason}`
                  : "Du wurdest vom 24/7-Server gebannt.",
              });
              releaseServerSession(account.id, webSocket);
              webSocket.close(1008, "Server banned");
              return;
            }
          }
          const worldBanReason = room.worldBans?.get(account.username.toLocaleLowerCase("de"));
          if (worldBanReason !== undefined) {
            sendBanned(webSocket, room.host.id, worldBanReason);
            sendJson(webSocket, {
              type: "error",
              message: worldBanReason.trim()
                ? `Du wurdest aus dieser Web-Welt gebannt: ${worldBanReason}`
                : "Du wurdest aus dieser Web-Welt gebannt.",
            });
            releaseServerSession(account.id, webSocket);
            webSocket.close(1008, "World banned");
            return;
          }
          if (room.peers.size - 1 >= MAX_GUESTS) {
            sendJson(webSocket, {
              type: "error",
              message: "Diese Web-Welt ist bereits voll.",
            });
            releaseServerSession(account.id, webSocket);
            webSocket.close(1008, "Room full");
            return;
          }

          const guest: RoomPeer = {
            id: randomUUID(),
            role: "guest",
            socket: webSocket,
            accountId: account.id,
            username: account.username,
            isAdmin: account.isAdmin,
            isVip: account.isVip,
            connectedAt: Date.now(),
          };
          if (!room.isDedicated) room.expiresAt = Date.now() + ROOM_TTL_MS;
          attachPeer(webSocket, room, guest);

          sendJson(webSocket, {
            type: "joined",
            peerId: guest.id,
            hostId: room.host.id,
            dedicated: Boolean(room.isDedicated),
            username: guest.username,
            hostUsername: room.isDedicated ? undefined : room.host.username,
          });

          if (room.isDedicated) {
            sendJson(webSocket, {
              type: "game-data",
              fromId: room.host.id,
              // gespeicherte Position (Client addiert +3 auf x/z)
              data: savedSpawn(room, account.id),
            });

            const allBlocks = room.blockMap ? [...room.blockMap.values()] : [];
            for (let i = 0; i < allBlocks.length; i += BLOCK_BATCH_SIZE) {
              sendJson(webSocket, {
                type: "game-data",
                fromId: room.host.id,
                data: { type: "block-history", changes: allBlocks.slice(i, i + BLOCK_BATCH_SIZE) },
              });
            }

            sendJson(webSocket, {
              type: "game-data",
              fromId: room.host.id,
              data: {
                type: "time-sync",
                dayTime: getCurrentDedicatedDayTime(room),
                weather: room.weather ?? "clear",
                weatherTimer: room.weatherTimer ?? 300,
              },
            });

            for (const msg of room.chatHistory ?? []) {
              sendJson(webSocket, {
                type: "game-data",
                fromId: room.host.id,
                data: msg,
              });
            }

            for (const other of room.peers.values()) {
              if (other.id !== guest.id && other.socket) {
                sendJson(other.socket, { type: "peer-joined", peerId: guest.id, username: guest.username });
                sendJson(webSocket, { type: "peer-joined", peerId: other.id, username: other.username });
              }
            }
          } else {
            sendJson(room.host.socket, { type: "peer-joined", peerId: guest.id, username: guest.username });
          }
        })().catch((error: unknown) => {
          logger.error({ err: error }, "Multiplayer authentication failed");
          if (authenticatedAccountId) releaseServerSession(authenticatedAccountId, webSocket);
          sendJson(webSocket, { type: "error", message: "Die Multiplayer-Anmeldung ist fehlgeschlagen." });
          webSocket.close(1011, "Authentication failed");
        });
      });
    });
  });

  const cleanupTimer = setInterval(() => {
    const now = Date.now();
    for (const room of rooms.values()) {
      if (!room.isDedicated && room.expiresAt <= now) closeRoom(room, "Room expired");
    }
  }, 60_000);
  cleanupTimer.unref();

  const periodicDbSave = setInterval(() => {
    void saveDedicatedWorldNow(dedicatedRoom);
  }, 5 * 60_000);
  periodicDbSave.unref();

  webSocketServer.on("close", () => {
    clearInterval(cleanupTimer);
    clearInterval(periodicDbSave);
  });
  return webSocketServer;
}
