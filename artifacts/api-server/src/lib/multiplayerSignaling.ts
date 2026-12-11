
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

interface Room {
  code: string;
  host: RoomPeer;
  peers: Map<string, RoomPeer>;
  expiresAt: number;
  isDedicated?: boolean;
  worldInit?: unknown;
  blockHistory?: unknown[];
  chatHistory?: unknown[];
  timeEpochMs?: number;
  timeOffset?: number;
  weather?: "clear" | "rain";
}

const DEDICATED_CODE = "999999";
const MAX_BLOCK_HISTORY = 10_000;
const MAX_CHAT_HISTORY = 100;
const DAY_CYCLE_SECONDS = 1200;

const rooms = new Map<string, Room>();
const ROOM_TTL_MS = 60 * 60 * 1000;
const MAX_GUESTS = 8;
const MAX_ACTIVE_ROOMS = 256;
const MAX_SIGNAL_BYTES = 256 * 1024;

function getDedicatedDayTime(room: Room): number {
  const epoch = room.timeEpochMs ?? Date.now();
  const offset = room.timeOffset ?? 0.28;
  const elapsedSec = (Date.now() - epoch) / 1000;
  return (((offset + elapsedSec / DAY_CYCLE_SECONDS) % 1) + 1) % 1;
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
      seed: 123456,
      worldType: "normal",
      mode: "CREATIVE",
      modeLocked: false,
      worldBorderEnabled: false,
      viewDistance: 8,
      fogEnabled: true,
      spawn: { x: 0, y: 80, z: 0 },
    },
    blockHistory: [],
    chatHistory: [],
    timeEpochMs: Date.now(),
    timeOffset: 0.28,
    weather: "clear",
  };

  rooms.set(DEDICATED_CODE, dedicatedRoom);
  logger.info({ code: DEDICATED_CODE }, "24/7 Dedicated Multiplayer Room ready");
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
        if (room.blockHistory) {
          room.blockHistory.push(gameMsg);
          if (room.blockHistory.length > MAX_BLOCK_HISTORY) {
            room.blockHistory.shift();
          }
        }
        broadcastDedicated(room, peer.id, gameMsg);
      } else if (gameMsg.type === "chat" && typeof gameMsg.text === "string") {
        const text = gameMsg.text.trim().slice(0, 500);
        if (!text) return;
        const normalizedChat = {
          type: "chat",
          playerId: peer.id,
          sender: typeof gameMsg.sender === "string" ? gameMsg.sender.slice(0, 32) : undefined,
          text,
          timestamp: Date.now(),
        };
        if (room.chatHistory) {
          room.chatHistory.push(normalizedChat);
          if (room.chatHistory.length > MAX_CHAT_HISTORY) {
            room.chatHistory.shift();
          }
        }
        broadcastDedicated(room, peer.id, normalizedChat);
      } else if (gameMsg.type === "time-sync") {
        const dayTime = typeof gameMsg.dayTime === "number" && Number.isFinite(gameMsg.dayTime)
          ? (((gameMsg.dayTime % 1) + 1) % 1)
          : getDedicatedDayTime(room);
        const weather = gameMsg.weather === "rain" || gameMsg.weather === "clear"
          ? gameMsg.weather
          : (room.weather ?? "clear");
        room.timeEpochMs = Date.now();
        room.timeOffset = dayTime;
        room.weather = weather;
        broadcastDedicated(room, peer.id, { type: "time-sync", dayTime, weather });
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
        sendJson(webSocket, {
          type: "game-data",
          fromId: room.host.id,
          data: { type: "block-history", changes: room.blockHistory ?? [] },
        });
        sendJson(webSocket, {
          type: "game-data",
          fromId: room.host.id,
          data: {
            type: "time-sync",
            dayTime: getDedicatedDayTime(room),
            weather: room.weather ?? "clear",
          },
        });
        for (const chatMsg of room.chatHistory ?? []) {
          sendJson(webSocket, {
            type: "game-data",
            fromId: room.host.id,
            data: chatMsg,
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

  webSocketServer.on("close", () => clearInterval(cleanupTimer));
  return webSocketServer;
}
