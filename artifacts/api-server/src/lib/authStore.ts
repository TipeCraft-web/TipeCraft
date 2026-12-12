import { randomBytes, randomUUID, scryptSync, timingSafeEqual } from "node:crypto";
import type { IncomingMessage, ServerResponse } from "node:http";
import { logger } from "./logger";

export interface PublicUser {
  id: string;
  username: string;
  isAdmin: boolean;
  isBanned: boolean;
  isUnder16: boolean;
  createdAt: number;
  lastPlayedAt: number;
}

interface StoredUserRow extends PublicUser {
  passwordHash: string;
  sessionToken: string;
}

const ADMIN_USERNAME = "TipeCraft";
const ADMIN_DEFAULT_PASSWORD = process.env.ADMIN_ACCOUNT_PASSWORD || "Ollebafar";

const memoryUsers = new Map<string, StoredUserRow>();
let tableInitialized = false;

function getTursoConfig(): { url: string; token: string } | null {
  const rawUrl = process.env.TURSO_DATABASE_URL?.trim();
  const token = process.env.TURSO_AUTH_TOKEN?.trim();
  if (!rawUrl || !token) return null;
  const url = rawUrl.replace(/^libsql:\/\//i, "https://").replace(/\/+$/, "");
  return { url, token };
}

async function tursoQuery(sql: string, args: unknown[] = []): Promise<unknown[][]> {
  const cfg = getTursoConfig();
  if (!cfg) return [];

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
    throw new Error(`Turso Auth HTTP ${response.status}`);
  }
  const json = (await response.json()) as {
    results?: Array<{
      response?: { result?: { rows?: Array<Array<{ value?: unknown }>> } };
    }>;
  };
  const rows = json.results?.[0]?.response?.result?.rows ?? [];
  return rows.map((row) => row.map((cell) => cell?.value ?? null));
}

function hashPassword(password: string): string {
  const salt = randomBytes(16).toString("hex");
  const derived = scryptSync(password, salt, 64).toString("hex");
  return `${salt}:${derived}`;
}

function verifyPassword(password: string, stored: string): boolean {
  const [salt, keyHex] = stored.split(":");
  if (!salt || !keyHex) return false;
  const derived = scryptSync(password, salt, 64);
  const keyBuf = Buffer.from(keyHex, "hex");
  if (derived.length !== keyBuf.length) return false;
  return timingSafeEqual(derived, keyBuf);
}

function toPublicUser(row: StoredUserRow): PublicUser {
  return {
    id: row.id,
    username: row.username,
    isAdmin: row.isAdmin,
    isBanned: row.isBanned,
    isUnder16: row.isUnder16,
    createdAt: row.createdAt,
    lastPlayedAt: row.lastPlayedAt,
  };
}

function rowToStored(r: unknown[]): StoredUserRow {
  return {
    id: String(r[0] ?? ""),
    username: String(r[1] ?? ""),
    passwordHash: String(r[2] ?? ""),
    sessionToken: String(r[3] ?? ""),
    isAdmin: Number(r[4] ?? 0) === 1,
    isBanned: Number(r[5] ?? 0) === 1,
    isUnder16: Number(r[6] ?? 0) === 1,
    createdAt: Number(r[7] ?? 0),
    lastPlayedAt: Number(r[8] ?? 0),
  };
}

export async function ensureAuthStoreReady(): Promise<void> {
  if (tableInitialized) return;
  tableInitialized = true;

  const cfg = getTursoConfig();
  if (cfg) {
    await tursoQuery(`
      CREATE TABLE IF NOT EXISTS users (
        id TEXT PRIMARY KEY,
        username TEXT UNIQUE NOT NULL,
        password_hash TEXT NOT NULL,
        session_token TEXT NOT NULL,
        is_admin INTEGER NOT NULL DEFAULT 0,
        is_banned INTEGER NOT NULL DEFAULT 0,
        is_under_16 INTEGER NOT NULL DEFAULT 0,
        created_at INTEGER NOT NULL,
        last_played_at INTEGER NOT NULL
      )
    `);
  }

  const existingAdmin = await findUserByUsername(ADMIN_USERNAME);
  if (!existingAdmin) {
    const now = Date.now();
    const adminRow: StoredUserRow = {
      id: "admin-tipecraft",
      username: ADMIN_USERNAME,
      passwordHash: hashPassword(ADMIN_DEFAULT_PASSWORD),
      sessionToken: randomBytes(24).toString("hex"),
      isAdmin: true,
      isBanned: false,
      isUnder16: false,
      createdAt: now,
      lastPlayedAt: now,
    };
    await saveUserRow(adminRow);
    logger.info("Admin-Account TipeCraft wurde automatisch angelegt.");
  }
}

async function saveUserRow(row: StoredUserRow): Promise<void> {
  memoryUsers.set(row.username.toLowerCase(), row);
  if (!getTursoConfig()) return;
  await tursoQuery(
    `INSERT INTO users (id, username, password_hash, session_token, is_admin, is_banned, is_under_16, created_at, last_played_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
     ON CONFLICT(id) DO UPDATE SET
       password_hash = excluded.password_hash,
       session_token = excluded.session_token,
       is_admin = excluded.is_admin,
       is_banned = excluded.is_banned,
       last_played_at = excluded.last_played_at`,
    [
      row.id,
      row.username,
      row.passwordHash,
      row.sessionToken,
      row.isAdmin ? 1 : 0,
      row.isBanned ? 1 : 0,
      row.isUnder16 ? 1 : 0,
      row.createdAt,
      row.lastPlayedAt,
    ],
  );
}

async function findUserByUsername(username: string): Promise<StoredUserRow | null> {
  const lower = username.trim().toLowerCase();
  if (!getTursoConfig()) {
    return memoryUsers.get(lower) ?? null;
  }
  const rows = await tursoQuery(
    `SELECT id, username, password_hash, session_token, is_admin, is_banned, is_under_16, created_at, last_played_at
     FROM users WHERE LOWER(username) = ? LIMIT 1`,
    [lower],
  );
  if (rows.length === 0) return null;
  const user = rowToStored(rows[0]);
  memoryUsers.set(lower, user);
  return user;
}

export async function getUserByToken(token: string): Promise<PublicUser | null> {
  const clean = token.trim();
  if (!clean) return null;
  await ensureAuthStoreReady();

  if (!getTursoConfig()) {
    for (const u of memoryUsers.values()) {
      if (u.sessionToken === clean) return u.isBanned ? null : toPublicUser(u);
    }
    return null;
  }

  const rows = await tursoQuery(
    `SELECT id, username, password_hash, session_token, is_admin, is_banned, is_under_16, created_at, last_played_at
     FROM users WHERE session_token = ? LIMIT 1`,
    [clean],
  );
  if (rows.length === 0) return null;
  const user = rowToStored(rows[0]);
  if (user.isBanned) return null;
  return toPublicUser(user);
}

export async function listAllUsers(): Promise<PublicUser[]> {
  await ensureAuthStoreReady();
  if (!getTursoConfig()) {
    return [...memoryUsers.values()]
      .map(toPublicUser)
      .sort((a, b) => b.lastPlayedAt - a.lastPlayedAt);
  }
  const rows = await tursoQuery(
    `SELECT id, username, password_hash, session_token, is_admin, is_banned, is_under_16, created_at, last_played_at
     FROM users ORDER BY last_played_at DESC LIMIT 500`,
  );
  return rows.map((r) => toPublicUser(rowToStored(r)));
}

export async function setUserBanStatus(userId: string, banned: boolean): Promise<boolean> {
  await ensureAuthStoreReady();
  if (userId === "admin-tipecraft") return false;
  if (!getTursoConfig()) {
    for (const u of memoryUsers.values()) {
      if (u.id === userId && !u.isAdmin) {
        u.isBanned = banned;
        return true;
      }
    }
    return false;
  }
  await tursoQuery(
    `UPDATE users SET is_banned = ? WHERE id = ? AND is_admin = 0`,
    [banned ? 1 : 0, userId],
  );
  return true;
}

export async function banUserByUsername(username: string, banned: boolean): Promise<boolean> {
  const user = await findUserByUsername(username);
  if (!user || user.isAdmin) return false;
  return setUserBanStatus(user.id, banned);
}

function calculateAge(birthDateStr: string): number | null {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(birthDateStr)) return null;
  const [y, m, d] = birthDateStr.split("-").map(Number);
  const now = new Date();
  let age = now.getFullYear() - y;
  const monthDiff = now.getMonth() + 1 - m;
  if (monthDiff < 0 || (monthDiff === 0 && now.getDate() < d)) {
    age--;
  }
  return age;
}

function sendJsonRes(res: ServerResponse, status: number, body: unknown): void {
  res.writeHead(status, { "Content-Type": "application/json; charset=utf-8" });
  res.end(JSON.stringify(body));
}

function readJsonBody(req: IncomingMessage): Promise<Record<string, unknown>> {
  return new Promise((resolve, reject) => {
    const chunks: Buffer[] = [];
    let total = 0;
    req.on("data", (chunk: Buffer) => {
      total += chunk.length;
      if (total > 32_768) {
        reject(new Error("Payload too large"));
        return;
      }
      chunks.push(chunk);
    });
    req.on("end", () => {
      try {
        const text = Buffer.concat(chunks).toString("utf8");
        resolve(text ? (JSON.parse(text) as Record<string, unknown>) : {});
      } catch {
        reject(new Error("Invalid JSON"));
      }
    });
    req.on("error", reject);
  });
}

export async function handleAuthAndAdminHttp(
  req: IncomingMessage,
  res: ServerResponse,
): Promise<boolean> {
  const url = new URL(req.url ?? "/", "http://localhost");
  const path = url.pathname;
  if (!path.startsWith("/api/auth/") && !path.startsWith("/api/admin/")) {
    return false;
  }

  try {
    await ensureAuthStoreReady();

    if (path === "/api/auth/me" && req.method === "GET") {
      const authHeader = req.headers.authorization ?? "";
      const token = authHeader.replace(/^Bearer\s+/i, "");
      const user = await getUserByToken(token);
      if (!user) {
        sendJsonRes(res, 401, { error: "Nicht angemeldet." });
        return true;
      }
      sendJsonRes(res, 200, { user });
      return true;
    }

    if (path === "/api/auth/register" && req.method === "POST") {
      const body = await readJsonBody(req);
      const username = typeof body.username === "string" ? body.username.trim() : "";
      const password = typeof body.password === "string" ? body.password : "";
      const birthDate = typeof body.birthDate === "string" ? body.birthDate.trim() : "";
      const acceptedRules = body.acceptedRules === true;
      const parentConsent = body.parentConsent === true;

      if (!/^[a-zA-Z0-9_]{3,16}$/.test(username)) {
        sendJsonRes(res, 400, {
          error: "Name muss 3–16 Zeichen lang sein (nur Buchstaben, Zahlen und _).",
        });
        return true;
      }
      if (password.length < 4 || password.length > 64) {
        sendJsonRes(res, 400, { error: "Passwort muss 4–64 Zeichen lang sein." });
        return true;
      }
      const age = calculateAge(birthDate);
      if (age === null || age < 10 || age > 120) {
        sendJsonRes(res, 400, { error: "Du musst mindestens 10 Jahre alt sein." });
        return true;
      }
      if (!acceptedRules) {
        sendJsonRes(res, 400, { error: "Bitte akzeptiere zuerst die Server-Richtlinien." });
        return true;
      }
      if (age < 16 && !parentConsent) {
        sendJsonRes(res, 400, {
          error: "Unter 16 Jahren wird die Erlaubnis deiner Eltern benötigt.",
        });
        return true;
      }

      const existing = await findUserByUsername(username);
      if (existing) {
        sendJsonRes(res, 409, { error: "Dieser Name ist bereits vergeben." });
        return true;
      }

      const now = Date.now();
      const token = randomBytes(24).toString("hex");
      const newUser: StoredUserRow = {
        id: randomUUID(),
        username,
        passwordHash: hashPassword(password),
        sessionToken: token,
        isAdmin: false,
        isBanned: false,
        isUnder16: age < 16,
        createdAt: now,
        lastPlayedAt: now,
      };
      await saveUserRow(newUser);
      sendJsonRes(res, 201, { token, user: toPublicUser(newUser) });
      return true;
    }

    if (path === "/api/auth/login" && req.method === "POST") {
      const body = await readJsonBody(req);
      const username = typeof body.username === "string" ? body.username.trim() : "";
      const password = typeof body.password === "string" ? body.password : "";

      const user = await findUserByUsername(username);
      if (!user || !verifyPassword(password, user.passwordHash)) {
        sendJsonRes(res, 401, { error: "Falscher Name oder falsches Passwort." });
        return true;
      }
      if (user.isBanned) {
        sendJsonRes(res, 403, { error: "Dieser Account wurde vom Admin gebannt." });
        return true;
      }

      user.lastPlayedAt = Date.now();
      if (!user.sessionToken) {
        user.sessionToken = randomBytes(24).toString("hex");
      }
      await saveUserRow(user);
      sendJsonRes(res, 200, { token: user.sessionToken, user: toPublicUser(user) });
      return true;
    }

    if (path === "/api/admin/users" && req.method === "GET") {
      const authHeader = req.headers.authorization ?? "";
      const token = authHeader.replace(/^Bearer\s+/i, "");
      const requester = await getUserByToken(token);
      if (!requester?.isAdmin) {
        sendJsonRes(res, 403, { error: "Nur für Admins." });
        return true;
      }
      const users = await listAllUsers();
      sendJsonRes(res, 200, { users });
      return true;
    }

    if (path === "/api/admin/ban" && req.method === "POST") {
      const authHeader = req.headers.authorization ?? "";
      const token = authHeader.replace(/^Bearer\s+/i, "");
      const requester = await getUserByToken(token);
      if (!requester?.isAdmin) {
        sendJsonRes(res, 403, { error: "Nur für Admins." });
        return true;
      }
      const body = await readJsonBody(req);
      const userId = typeof body.userId === "string" ? body.userId : "";
      const banned = Boolean(body.banned);
      const ok = await setUserBanStatus(userId, banned);
      if (!ok) {
        sendJsonRes(res, 400, { error: "Account konnte nicht geändert werden." });
        return true;
      }
      sendJsonRes(res, 200, { ok: true });
      return true;
    }

    sendJsonRes(res, 404, { error: "Not Found" });
    return true;
  } catch (err) {
    logger.error({ err }, "Auth/Admin HTTP Fehler");
    sendJsonRes(res, 500, { error: "Interner Serverfehler." });
    return true;
  }
}
