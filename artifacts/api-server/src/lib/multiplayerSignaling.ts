
import { randomInt, randomUUID } from "node:crypto";
import type { IncomingMessage, Server } from "node:http";
import type { Duplex } from "node:stream";
import { WebSocket, WebSocketServer } from "ws";
import { logger } from "./logger";

type PeerRole = "host" | "guest";

interface RoomPeer {
  id: string;
  role: PeerRole;
  socket: WebSocket | null;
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
}

const DEDICATED_CODE = "999999";
const ADMIN_PASSWORD = process.env.SPAWN_ADMIN_PASSWORD || "ollebafar";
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

function getTursoConfig(): { url: string; token: string } | null {
  const rawUrl = process.env.TURSO_DATABASE_URL?.trim();
  const token = process.env.TURSO_AUTH_TOKEN?.trim();
  if (!rawUrl || !token) return null;
  const httpUrl = rawUrl.replace(/^libsql:\/\//i, "https://").replace(/\/+$/, "");
  return { url: `${httpUrl}/v2/pipeline`, token };
}

async function executeTurso(
  sql: string,
  args: Array<{ type: "text"; value: string } | { type: "integer"; value: string }> = [],
): Promise<unknown[][] | null> {
  const cfg = getTursoConfig();
  if (!cfg) return null;

  const response = await fetch(cfg.url, {
    method: "POST",
    headers: {
      Authorization: `Bearer ${cfg.token}`,
      "Content-Type": "application/json",
    },
    body: JSON.stringify({
      requests: [
        { type: "execute", stmt: { sql, args } },
        { type: "close" },
      ],
    }),
  });

  if (!response.ok) {
    throw new Error(`Turso HTTP ${response.status}`);
  }
  const data = (await response.json()) as {
    results?: Array<{
      type?: string;
      response?: { result?: { rows?: Array<Array<{ value?: string }>> } };
      error?: { message?: string };
    }>;
  };
  const first = data.results?.[0];
  if (first?.type === "error") {
    throw new Error(first.error?.message || "Turso SQL error");
  }
  const rows = first?.response?.result?.rows ?? [];
  return rows.map((row) => row.map((cell) => cell.value ?? null));
}

async function initAndLoadDedicatedWorld(room: Room): Promise<void> {
  if (!getTursoConfig()) {
    logger.warn("TURSO_DATABASE_URL oder TURSO_AUTH_TOKEN fehlt - Welt läuft nur im RAM.");
    return;
  }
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
      };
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
  if (!getTursoConfig() || isSavingToDb) return;
  isSavingToDb = true;
  try {
    const payload = JSON.stringify({
      blocks: room.blockMap ? [...room.blockMap.values()] : [],
      dayTime: getCurrentDedicatedDayTime(room),
      weather: room.weather ?? "clear",
      spawnProtectionEnabled: room.spawnProtectionEnabled ?? true,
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
  } catch (err) {
    logger.error({ err }, "Fehler beim Speichern der Welt in Turso");
  } finally {
    isSavingToDb = false;
  }
}

function scheduleSaveDedicatedWorld(room: Room): void {
  if (!getTursoConfig()) return;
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

  const serverHost: RoomPeer = { id: "server-host", role: "host", socket: null };
  const dedicatedRoom: Room = {
    code: DEDICATED_CODE,
    host: serverHost,
    peers: new Map([[serverHost.id, serverHost]]),
    expiresAt: Number.MAX_SAFE_INTEGER,
    isDedicated: true,
    worldInit: {
      type: "world-init",
      seed: 374673456,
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

  rooms.set(DEDICATED_CODE, dedicatedRoom);
  logger.info({ code: DEDICATED_CODE }, "24/7 Dedicated Multiplayer Room ready");
  void initAndLoadDedicatedWorld(dedicatedRoom);
  return dedicatedRoom;
}

function createRoom(hostSocket: WebSocket): Room {
  let code = "";
  do {
    code = String(randomInt(100_000, 1_000_000));
  } while (rooms.has(code) || code === DEDICATED_CODE);

  const host: RoomPeer = { id: randomUUID(), role: "host", socket: hostSocket };
  const room: Room = {
    code,
    host,
    peers: new Map([[host.id, host]]),
    expiresAt: Date.now() + ROOM_TTL_MS,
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
      if (gameMsg.type === "player-state") {
        const normalized = { ...gameMsg, playerId: peer.id };
        broadcastDedicated(room, peer.id, normalized);
      } else if (gameMsg.type === "block-change") {
        if (
          room.blockMap &&
          Number.isInteger(gameMsg.x) &&
          Number.isInteger(gameMsg.y) &&
          Number.isInteger(gameMsg.z) &&
          Number.isInteger(gameMsg.blockType)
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

          room.blockMap.set(key, { type: "block-change", x, y, z, blockType });
          if (room.blockMap.size > MAX_BLOCK_HISTORY) {
            const oldestKey = room.blockMap.keys().next().value;
            if (oldestKey) room.blockMap.delete(oldestKey);
          }
          scheduleSaveDedicatedWorld(room);
        }
        broadcastDedicated(room, peer.id, gameMsg);
      } else if (gameMsg.type === "chat" && typeof gameMsg.text === "string") {
        const cleanText = gameMsg.text.trim().slice(0, 300);

        // Geheimer Admin-Befehl: /spawnprotection on|off <passwort>
        if (cleanText.toLowerCase().startsWith("/spawnprotection")) {
          const parts = cleanText.split(/\s+/);
          const modeArg = parts[1]?.toLowerCase();
          const passArg = parts[2];

          if (passArg !== ADMIN_PASSWORD) {
            sendJson(socket, {
              type: "game-data",
              fromId: room.host.id,
              data: {
                type: "chat",
                text: "Falsches Passwort!",
                sender: "Server",
                timestamp: Date.now(),
              },
            });
            return;
          }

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
                text: "Nutzung: /spawnprotection on|off <passwort>",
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
            sender: typeof gameMsg.sender === "string" ? gameMsg.sender.trim().slice(0, 32) : undefined,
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
    if (peer.role === "host") {
      closeRoom(room, "Host left");
      return;
    }

    room.peers.delete(peer.id);
    if (room.isDedicated) {
      for (const other of room.peers.values()) {
        if (other.socket) sendJson(other.socket, { type: "peer-left", peerId: peer.id });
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
      if (role === "host") {
        if (rooms.size >= MAX_ACTIVE_ROOMS) {
          sendJson(webSocket, {
            type: "error",
            message: "Derzeit sind zu viele Web-Welten aktiv. Bitte später erneut versuchen.",
          });
          webSocket.close(1013, "Too many rooms");
          return;
        }
        const room = createRoom(webSocket);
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
      if (room.peers.size - 1 >= MAX_GUESTS) {
        sendJson(webSocket, {
          type: "error",
          message: "Diese Web-Welt ist bereits voll.",
        });
        webSocket.close(1008, "Room full");
        return;
      }

      const guest: RoomPeer = { id: randomUUID(), role: "guest", socket: webSocket };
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
            sendJson(other.socket, { type: "peer-joined", peerId: guest.id });
          }
        }
      } else {
        sendJson(room.host.socket, { type: "peer-joined", peerId: guest.id });
      }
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
