import { randomInt, randomUUID } from "node:crypto";
import type { IncomingMessage, Server } from "node:http";
import type { Duplex } from "node:stream";
import { WebSocket, WebSocketServer } from "ws";
import { banUserByUsername, getUserByToken, type PublicUser } from "./authStore";
import { logger } from "./logger";

type PeerRole = "host" | "guest";

interface RoomPeer {
  id: string;
  role: PeerRole;
  socket: WebSocket | null;
  user?: PublicUser;
  lastBlockTime?: number;
  blockCountWindow?: number;
  lastChatTime?: number;
}

interface ChatEntry {
  type: "chat";
  text: string;
  sender: string;
  playerId: string;
  timestamp: number;
  isAdmin?: boolean;
}

interface Room {
  code: string;
  host: RoomPeer;
  peers: Map<string, RoomPeer>;
  expiresAt: number;
  isDedicated?: boolean;
  spawnProtected?: boolean;
  spawnProtectedMap?: Map<string, Record<string, unknown>>;
  worldInit?: Record<string, unknown>;
  blockMap?: Map<string, Record<string, unknown>>;
  chatHistory?: ChatEntry[];
  worldTime?: number;
  worldTimeUpdatedAt?: number;
  weather?: "clear" | "rain";
  weatherRemaining?: number;
}

const DEDICATED_CODE = "999999";
const MAX_BLOCK_HISTORY = 25_000;
const BLOCK_BATCH_SIZE = 250;
const MAX_CHAT_HISTORY = 100;

const SPAWN_PROTECT_MIN_X = -16;
const SPAWN_PROTECT_MAX_X = 31;
const SPAWN_PROTECT_MIN_Z = -16;
const SPAWN_PROTECT_MAX_Z = 31;

const BLOCKED_WORDS = ["hurensohn", "arschloch", "wichser", "fotze", "nigger", "hitler"];

const rooms = new Map<string, Room>();
const ROOM_TTL_MS = 60 * 60 * 1000;
const MAX_GUESTS = 8;
const MAX_DEDICATED_GUESTS = 25;
const MAX_ACTIVE_ROOMS = 256;
const MAX_SIGNAL_BYTES = 1_048_576;

function isInsideSpawnProtect(x: number, z: number): boolean {
  return (
    x >= SPAWN_PROTECT_MIN_X &&
    x <= SPAWN_PROTECT_MAX_X &&
    z >= SPAWN_PROTECT_MIN_Z &&
    z <= SPAWN_PROTECT_MAX_Z
  );
}

function getTursoConfig(): { url: string; token: string } | null {
  const rawUrl = process.env.TURSO_DATABASE_URL?.trim();
  const token = process.env.TURSO_AUTH_TOKEN?.trim();
  if (!rawUrl || !token) return null;
  const url = rawUrl.replace(/^libsql:\/\//i, "https://").replace(/\/+$/, "");
  return { url, token };
}

async function tursoExecute(sql: string, args: unknown[] = []): Promise<unknown[][] | null> {
  const cfg = getTursoConfig();
  if (!cfg) return null;

  const formattedArgs = args.map((val) => {
    if (val === null || val === undefined) return { type: "null", value: null };
    if (typeof val === "number") return { type: "float", value: val };
    return { type: "text", value: String(val) };
  });

  const response = await fetch(`${cfg.url}/v2/pipeline`, {
    method: "POST",
    headers: {
      Authorization: `Bearer ${cfg.token}`,
      "Content-Type": "application/json",
    },
    body: JSON.stringify({
      requests: [
        { type: "execute", stmt: { sql, args: formattedArgs } },
        { type: "close" },
      ],
    }),
  });

  if (!response.ok) {
    throw new Error(`Turso HTTP ${response.status}`);
  }
  const json = (await response.json()) as {
    results?: Array<{
      type?: string;
      response?: { result?: { rows?: Array<Array<{ value?: unknown }>> } };
    }>;
  };
  const rows = json.results?.[0]?.response?.result?.rows ?? [];
  return rows.map((row) => row.map((cell) => cell?.value ?? null));
}

let saveTimer: ReturnType<typeof setTimeout> | null = null;
let saveInProgress = false;

async function persistDedicatedRoomNow(room: Room): Promise<void> {
  if (!getTursoConfig() || !room.isDedicated || saveInProgress) return;
  saveInProgress = true;
  try {
    const now = Date.now();
    const currentTime = getCurrentDedicatedTime(room, now);
    const blocksArray = room.blockMap ? [...room.blockMap.values()] : [];
    const payload = JSON.stringify({
      worldTime: currentTime,
      weather: room.weather ?? "clear",
      weatherRemaining: room.weatherRemaining ?? 300,
      spawnProtected: room.spawnProtected ?? true,
      blocks: blocksArray,
    });
        await tursoExecute(
      `INSERT INTO dedicated_worlds (code, state_json, updated_at)
       VALUES (?, ?, ?)
       ON CONFLICT(code) DO UPDATE SET state_json = excluded.state_json, updated_at = excluded.updated_at`,
      [room.code, payload, now],
    );

  } catch (err) {
    logger.error({ err }, "Fehler beim Speichern der 24/7 Welt in Turso");
  } finally {
    saveInProgress = false;
  }
}

function scheduleSaveDedicatedRoom(room: Room): void {
  if (!getTursoConfig() || !room.isDedicated) return;
  if (saveTimer) clearTimeout(saveTimer);
  saveTimer = setTimeout(() => {
    saveTimer = null;
    void persistDedicatedRoomNow(room);
  }, 5_000);
}

async function initAndLoadDedicatedWorld(room: Room): Promise<void> {
  const cfg = getTursoConfig();
  if (!cfg) {
    logger.warn("TURSO_DATABASE_URL oder TURSO_AUTH_TOKEN fehlt - Welt läuft nur im RAM.");
    return;
  }
  try {
    await tursoExecute(`
      CREATE TABLE IF NOT EXISTS dedicated_worlds (
        code TEXT PRIMARY KEY,
        state_json TEXT NOT NULL,
        updated_at INTEGER NOT NULL
      )
    `);
    const rows = await tursoExecute(
      `SELECT state_json FROM dedicated_worlds WHERE code = ? LIMIT 1`,
      [room.code],
    );
    const rawData = rows?.[0]?.[0];
    if (typeof rawData === "string" && rawData.length > 0) {
      const parsed = JSON.parse(rawData) as {
        worldTime?: number;
        weather?: "clear" | "rain";
        weatherRemaining?: number;
        spawnProtected?: boolean;
        blocks?: Array<Record<string, unknown>>;
      };
      if (typeof parsed.worldTime === "number") {
        room.worldTime = parsed.worldTime;
        room.worldTimeUpdatedAt = Date.now();
      }
      if (parsed.weather === "clear" || parsed.weather === "rain") {
        room.weather = parsed.weather;
      }
      if (typeof parsed.weatherRemaining === "number") {
        room.weatherRemaining = parsed.weatherRemaining;
      }
      if (typeof parsed.spawnProtected === "boolean") {
        room.spawnProtected = parsed.spawnProtected;
      }
      if (Array.isArray(parsed.blocks) && room.blockMap && room.spawnProtectedMap) {
        room.blockMap.clear();
        room.spawnProtectedMap.clear();
        for (const blk of parsed.blocks) {
          if (typeof blk.x === "number" && typeof blk.y === "number" && typeof blk.z === "number") {
            const key = `${blk.x},${blk.y},${blk.z}`;
            room.blockMap.set(key, blk);
            if (isInsideSpawnProtect(blk.x, blk.z)) {
              room.spawnProtectedMap.set(key, { ...blk });
            }
          }
        }
      }
      logger.info(
        { code: room.code, blocks: room.blockMap?.size ?? 0 },
        "24/7 Welt aus Turso-Datenbank geladen",
      );
    } else {
      logger.info({ code: room.code }, "Keine gespeicherte Welt in Turso gefunden - starte frisch");
      await persistDedicatedRoomNow(room);
    }
  } catch (err) {
    logger.error({ err }, "Konnte 24/7 Welt nicht aus Turso laden");
  }
}

function sendJson(socket: WebSocket | null, value: unknown): void {
  if (socket && socket.readyState === WebSocket.OPEN) {
    socket.send(JSON.stringify(value));
  }
}

function rejectUpgrade(socket: Duplex, status: number, text: string): void {
  socket.write(`HTTP/1.1 ${status} ${text}\r\nConnection: close\r\n\r\n`);
  socket.destroy();
}

function getCurrentDedicatedTime(room: Room, now = Date.now()): number {
  const base = room.worldTime ?? 0.28;
  const updated = room.worldTimeUpdatedAt ?? now;
  const elapsedSeconds = Math.max(0, (now - updated) / 1000);
  return (base + elapsedSeconds / 1200) % 1;
}

function ensureDedicatedRoom(): Room {
  const existing = rooms.get(DEDICATED_CODE);
  if (existing) return existing;

  const serverHost: RoomPeer = { id: "server-host", role: "host", socket: null };
  const dedicatedRoom: Room = {
    code: DEDICATED_CODE,
    host: serverHost,
    peers: new Map([[serverHost.id, serverHost]]),
    expiresAt: Number.MAX_SAFE_INTEGER,
    isDedicated: true,
    spawnProtected: true,
    spawnProtectedMap: new Map(),
    worldInit: {
      type: "world-init",
      seed: 37632756,
      worldType: "normal",
      mode: "CREATIVE",
      modeLocked: false,
      worldBorderEnabled: true,
      viewDistance: 8,
      fogEnabled: true,
      spawn: { x: 0, y: 80, z: 0 },
    },
    blockMap: new Map(),
    chatHistory: [],
    worldTime: 0.28,
    worldTimeUpdatedAt: Date.now(),
    weather: "clear",
    weatherRemaining: 300,
  };

  rooms.set(DEDICATED_CODE, dedicatedRoom);
  void initAndLoadDedicatedWorld(dedicatedRoom);
  return dedicatedRoom;
}
function createRoom(hostSocket: WebSocket, user: PublicUser): Room {
  let code = "";
  do {
    code = String(randomInt(100_000, 1_000_000));
  } while (rooms.has(code) || code === DEDICATED_CODE);

  const host: RoomPeer = { id: randomUUID(), role: "host", socket: hostSocket, user };
  const room: Room = {
    code,
    host,
    peers: new Map([[host.id, host]]),
    expiresAt: Date.now() + ROOM_TTL_MS,
  };
  rooms.set(code, room);
  sendJson(hostSocket, { type: "room-created", code, peerId: host.id });
  logger.info({ activeRooms: rooms.size, host: user.username }, "Multiplayer room created");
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
  includeSender = false,
): void {
  for (const peer of room.peers.values()) {
    if ((!includeSender && peer.id === senderId) || !peer.socket) continue;
    sendJson(peer.socket, { type: "game-data", fromId: senderId, data: gameMessage });
  }
}

function sendServerNotice(socket: WebSocket | null, text: string): void {
  sendJson(socket, {
    type: "game-data",
    fromId: "server-host",
    data: {
      type: "chat",
      text,
      sender: "Server",
      playerId: "server-host",
      timestamp: Date.now(),
    },
  });
}

function filterProfanity(text: string): string {
  let cleaned = text;
  for (const word of BLOCKED_WORDS) {
    const regex = new RegExp(word, "gi");
    cleaned = cleaned.replace(regex, "*".repeat(word.length));
  }
  return cleaned;
}

function attachPeer(socket: WebSocket, room: Room, peer: RoomPeer): void {
  room.peers.set(peer.id, peer);

  socket.on("message", (data, isBinary) => {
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
      room.isDedicated &&
      packet.type === "game-data" &&
      packet.data &&
      typeof packet.data === "object"
    ) {
      const gameMsg = packet.data as Record<string, unknown>;
      const now = Date.now();
      const isAdmin = Boolean(peer.user?.isAdmin);
      const displayName = peer.user?.username ?? "Spieler";

      if (gameMsg.type === "player-state") {
        const normalized = {
          ...gameMsg,
          playerId: peer.id,
          username: displayName,
          isAdmin,
        };
        broadcastDedicated(room, peer.id, normalized);
      } else if (gameMsg.type === "block-change") {
        if (!isAdmin) {
          if (!peer.lastBlockTime || now - peer.lastBlockTime > 1000) {
            peer.lastBlockTime = now;
            peer.blockCountWindow = 1;
          } else {
            peer.blockCountWindow = (peer.blockCountWindow ?? 0) + 1;
            if (peer.blockCountWindow > 25) {
              sendServerNotice(socket, "Bitte baue etwas langsamer (Anti-Spam).");
              return;
            }
          }
        }

        const bx = gameMsg.x;
        const by = gameMsg.y;
        const bz = gameMsg.z;
        if (typeof bx === "number" && typeof by === "number" && typeof bz === "number") {
          const key = `${bx},${by},${bz}`;

          if (room.spawnProtected && !isAdmin && isInsideSpawnProtect(bx, bz)) {
            const original = room.spawnProtectedMap?.get(key) ?? {
              type: "block-change",
              x: bx,
              y: by,
              z: bz,
              blockType: 0,
            };
            sendJson(socket, {
              type: "game-data",
              fromId: "server-host",
              data: original,
            });
            sendServerNotice(socket, "Der Spawn-Bereich ist geschützt!");
            return;
          }

          if (room.blockMap) {
            if (room.blockMap.has(key)) {
              room.blockMap.delete(key);
            } else if (room.blockMap.size >= MAX_BLOCK_HISTORY) {
              const oldestKey = room.blockMap.keys().next().value;
              if (oldestKey !== undefined) room.blockMap.delete(oldestKey);
            }
            room.blockMap.set(key, gameMsg);
            if (!room.spawnProtected && isInsideSpawnProtect(bx, bz)) {
              room.spawnProtectedMap?.set(key, { ...gameMsg });
            }
            scheduleSaveDedicatedRoom(room);
          }
        }
        broadcastDedicated(room, peer.id, gameMsg);
      } else if (gameMsg.type === "chat" && typeof gameMsg.text === "string") {
        const rawText = gameMsg.text.trim();
        if (!rawText) return;

        if (rawText.startsWith("/spawnprotection")) {
          if (!isAdmin) {
            sendServerNotice(socket, "Keine Berechtigung.");
            return;
          }
          const parts = rawText.split(/\s+/);
          const mode = parts[1]?.toLowerCase();
          if (mode === "off") {
            room.spawnProtected = false;
            scheduleSaveDedicatedRoom(room);
            sendServerNotice(socket, "Spawn-Schutz DEAKTIVIERT. Du kannst jetzt bauen.");
          } else if (mode === "on") {
            if (room.blockMap && room.spawnProtectedMap) {
              room.spawnProtectedMap.clear();
              for (const [k, blk] of room.blockMap.entries()) {
                if (typeof blk.x === "number" && typeof blk.z === "number" && isInsideSpawnProtect(blk.x, blk.z)) {
                  room.spawnProtectedMap.set(k, { ...blk });
                }
              }
            }
            room.spawnProtected = true;
            scheduleSaveDedicatedRoom(room);
            sendServerNotice(socket, "Spawn-Schutz AKTIVIERT & neuer Stand eingefroren!");
          } else {
            sendServerNotice(socket, "Verwendung: /spawnprotection on|off");
          }
          return;
        }
        if (rawText.startsWith("/list")) {
          if (!isAdmin) return;
          const names: string[] = [];
          for (const p of room.peers.values()) {
            if (p.role !== "host") names.push(p.user?.username ?? p.id.slice(0, 8));
          }
          sendServerNotice(socket, `Online (${names.length}): ${names.join(", ") || "niemand"}`);
          return;
        }

        if (rawText.startsWith("/kick ")) {
          if (!isAdmin) return;
          const targetName = rawText.split(/\s+/)[1]?.toLowerCase();
          let kicked = false;
          for (const [pid, p] of room.peers.entries()) {
            if (p.role !== "host" && (p.user?.username.toLowerCase() === targetName || pid.startsWith(targetName ?? ""))) {
              sendJson(p.socket, { type: "room-closed", reason: "Du wurdest vom Admin gekickt." });
              p.socket?.close(1008, "Kicked by admin");
              kicked = true;
            }
          }
          sendServerNotice(socket, kicked ? `Spieler ${targetName} wurde gekickt.` : "Spieler nicht gefunden.");
          return;
        }

        if (rawText.startsWith("/ban ")) {
          if (!isAdmin) return;
          const targetName = rawText.split(/\s+/)[1];
          if (!targetName) return;
          void banUserByUsername(targetName, true).then((ok) => {
            if (!ok) {
              sendServerNotice(socket, `Account „${targetName}“ nicht gefunden oder geschützt.`);
              return;
            }
            for (const p of room.peers.values()) {
              if (p.role !== "host" && p.user?.username.toLowerCase() === targetName.toLowerCase()) {
                sendJson(p.socket, { type: "room-closed", reason: "Dein Account wurde vom Admin gebannt." });
                p.socket?.close(1008, "Banned");
              }
            }
            sendServerNotice(socket, `Account „${targetName}“ wurde gebannt.`);
          });
          return;
        }

        if (!isAdmin && peer.lastChatTime && now - peer.lastChatTime < 1200) {
          sendServerNotice(socket, "Bitte warte kurz zwischen zwei Chat-Nachrichten.");
          return;
        }
        peer.lastChatTime = now;

        const cleanText = filterProfanity(rawText.slice(0, 200));
        const chatEntry: ChatEntry = {
          type: "chat",
          text: cleanText,
          sender: displayName,
          playerId: peer.id,
          timestamp: now,
          isAdmin,
        };
        if (room.chatHistory) {
          room.chatHistory.push(chatEntry);
          if (room.chatHistory.length > MAX_CHAT_HISTORY) {
            room.chatHistory.shift();
          }
        }
        broadcastDedicated(room, peer.id, chatEntry as unknown as Record<string, unknown>);
      } else if (gameMsg.type === "time-sync" && typeof gameMsg.dayTime === "number") {
        room.worldTime = gameMsg.dayTime;
        room.worldTimeUpdatedAt = Date.now();
        if (gameMsg.weather === "clear" || gameMsg.weather === "rain") {
          room.weather = gameMsg.weather;
        }
        if (typeof gameMsg.weatherRemaining === "number") {
          room.weatherRemaining = gameMsg.weatherRemaining;
        }
        scheduleSaveDedicatedRoom(room);
        broadcastDedicated(room, peer.id, {
          type: "time-sync",
          dayTime: room.worldTime,
          weather: room.weather,
          weatherRemaining: room.weatherRemaining,
        });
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
    if (peer.role === "host") {
      closeRoom(room, "Host left");
      return;
    }

    room.peers.delete(peer.id);
    if (room.isDedicated) {
      const leaveName = peer.user?.username ?? "Ein Spieler";
      for (const other of room.peers.values()) {
        if (other.socket) {
          sendJson(other.socket, { type: "peer-left", peerId: peer.id });
          sendServerNotice(other.socket, `${leaveName} hat den Server verlassen.`);
        }
      }
    } else {
      room.expiresAt = Date.now() + ROOM_TTL_MS;
      sendJson(room.host.socket, { type: "peer-left", peerId: peer.id });
    }
  });

  socket.on("error", (error) => {
    logger.debug({ err: error, role: peer.role }, "Multiplayer signaling socket error");
  });
}

export function attachMultiplayerSignaling(server: Server): WebSocketServer {
  ensureDedicatedRoom();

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
    const token = url.searchParams.get("token") ?? "";
    if (role !== "host" && role !== "guest") {
      rejectUpgrade(socket, 400, "Bad Request");
      return;
    }
    if (role === "guest" && !/^\d{6}$/.test(code)) {
      rejectUpgrade(socket, 400, "Invalid Room Code");
      return;
    }

    webSocketServer.handleUpgrade(request, socket, head, (webSocket) => {
      void getUserByToken(token).then((user) => {
        if (!user) {
          sendJson(webSocket, {
            type: "error",
            message: "Bitte melde dich zuerst mit deinem Account an.",
          });
          webSocket.close(1008, "Account erforderlich");
          return;
        }

        if (role === "host") {
          if (rooms.size >= MAX_ACTIVE_ROOMS) {
            sendJson(webSocket, {
              type: "error",
              message: "Derzeit sind zu viele Web-Welten aktiv. Bitte später erneut versuchen.",
            });
            webSocket.close(1013, "Too many rooms");
            return;
          }
          const room = createRoom(webSocket, user);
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
          webSocket.close(1008, "Room not found");
          return;
        }
        const maxAllowed = room.isDedicated ? MAX_DEDICATED_GUESTS : MAX_GUESTS;
        if (room.peers.size - 1 >= maxAllowed) {
          sendJson(webSocket, {
            type: "error",
            message: "Diese Web-Welt ist bereits voll.",
          });
          webSocket.close(1008, "Room full");
          return;
        }

        const guest: RoomPeer = { id: randomUUID(), role: "guest", socket: webSocket, user };
        if (!room.isDedicated) room.expiresAt = Date.now() + ROOM_TTL_MS;
        attachPeer(webSocket, room, guest);

        sendJson(webSocket, {
          type: "joined",
          peerId: guest.id,
          hostId: room.host.id,
          dedicated: Boolean(room.isDedicated),
        });

        if (room.isDedicated) {
          sendJson(webSocket, {
            type: "game-data",
            fromId: room.host.id,
            data: room.worldInit,
          });
          sendJson(webSocket, {
            type: "game-data",
            fromId: room.host.id,
            data: {
              type: "time-sync",
              dayTime: getCurrentDedicatedTime(room),
              weather: room.weather ?? "clear",
              weatherRemaining: room.weatherRemaining ?? 300,
            },
          });
          if (room.blockMap && room.blockMap.size > 0) {
            const allBlocks = [...room.blockMap.values()];
            for (let i = 0; i < allBlocks.length; i += BLOCK_BATCH_SIZE) {
              sendJson(webSocket, {
                type: "game-data",
                fromId: room.host.id,
                data: {
                  type: "block-history",
                  changes: allBlocks.slice(i, i + BLOCK_BATCH_SIZE),
                },
              });
            }
          }
          if (room.chatHistory && room.chatHistory.length > 0) {
            for (const entry of room.chatHistory) {
              sendJson(webSocket, {
                type: "game-data",
                fromId: room.host.id,
                data: entry,
              });
            }
          }
          const prefix = user.isAdmin ? "[ADMIN] " : "";
          sendServerNotice(webSocket, `Willkommen auf dem 24/7-Server, ${prefix}${user.username}!`);
          for (const other of room.peers.values()) {
            if (other.id !== guest.id && other.socket) {
              sendJson(other.socket, { type: "peer-joined", peerId: guest.id });
              sendServerNotice(other.socket, `${prefix}${user.username} ist dem Server beigetreten.`);
            }
          }
        } else {
          sendJson(room.host.socket, { type: "peer-joined", peerId: guest.id });
        }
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

  const periodicSaveTimer = setInterval(() => {
    const dedicated = rooms.get(DEDICATED_CODE);
    if (dedicated) void persistDedicatedRoomNow(dedicated);
  }, 5 * 60_000);
  periodicSaveTimer.unref();

  webSocketServer.on("close", () => {
    clearInterval(cleanupTimer);
    clearInterval(periodicSaveTimer);
  });
  return webSocketServer;
}
