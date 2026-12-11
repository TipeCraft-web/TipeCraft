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

const SPAWN_PROTECT_MIN_X = 0;
const SPAWN_PROTECT_MAX_X = 15;
const SPAWN_PROTECT_MIN_Z = 0;
const SPAWN_PROTECT_MAX_Z = 15;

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
      `INSERT INTO dedicated_worlds (code, data, updated_at)
       VALUES (?, ?, ?)
       ON CONFLICT(code) DO UPDATE SET data = excluded.data, updated_at = excluded.updated_at`,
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
        data TEXT NOT NULL,
        updated_at INTEGER NOT NULL
      )
    `);
    const rows = await tursoExecute(
      `SELECT data FROM dedicated_worlds WHERE code = ? LIMIT 1`,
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
      seed: 123456,
      worldType: "normal",
      mode: "CREATIVE",
      modeLocked: false,
      worldBorderEnabled: false,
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
