import { createClient, type Client } from "@libsql/client";
import { randomUUID, createHmac, timingSafeEqual } from "node:crypto";
import bcrypt from "bcryptjs";

export interface Account {
  id: string;
  username: string;
  isAdmin: boolean;
  createdAt: string;
  lastOnline: string | null;
  totalPlaytimeSeconds: number;
}

let client: Client | null = null;

export function getDatabase(): Client {
  if (client) return client;
  const url = process.env.TURSO_DATABASE_URL?.trim();
  const authToken = process.env.TURSO_AUTH_TOKEN?.trim();
  if (!url || !authToken) {
    throw new Error("TURSO_DATABASE_URL und TURSO_AUTH_TOKEN müssen gesetzt sein.");
  }
  client = createClient({ url, authToken });
  return client;
}

function getJwtSecret(): string {
  const secret = process.env.JWT_SECRET;
  if (!secret || Buffer.byteLength(secret) < 32) {
    throw new Error("JWT_SECRET muss gesetzt sein und mindestens 32 Bytes enthalten.");
  }
  return secret;
}

function mapAccount(row: Record<string, unknown>): Account {
  return {
    id: String(row.id),
    username: String(row.username),
    isAdmin: Number(row.is_admin) === 1,
    createdAt: String(row.created_at),
    lastOnline: row.last_online == null ? null : String(row.last_online),
    totalPlaytimeSeconds: Number(row.total_playtime_seconds) || 0,
  };
}

export async function initializeAccountStore(): Promise<void> {
  const adminPassword = process.env.ADMIN_ACCOUNT_PASSWORD;
  if (!adminPassword || Buffer.byteLength(adminPassword) < 12 || Buffer.byteLength(adminPassword) > 72) {
    throw new Error("ADMIN_ACCOUNT_PASSWORD muss gesetzt sein (12 bis 72 Bytes).");
  }
  getJwtSecret();

  const db = getDatabase();
  await db.execute(`
    CREATE TABLE IF NOT EXISTS users (
      id TEXT PRIMARY KEY,
      username TEXT NOT NULL COLLATE NOCASE UNIQUE,
      password_hash TEXT NOT NULL,
      is_admin INTEGER NOT NULL DEFAULT 0,
      created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
      last_online TEXT,
      total_playtime_seconds INTEGER NOT NULL DEFAULT 0
    )
  `);

  const passwordHash = await bcrypt.hash(adminPassword, 12);
  await db.execute({
    sql: `INSERT INTO users (id, username, password_hash, is_admin)
          VALUES (?, 'TipeCraft', ?, 1)
          ON CONFLICT(username) DO UPDATE SET
            username = 'TipeCraft',
            password_hash = excluded.password_hash,
            is_admin = 1`,
    args: [randomUUID(), passwordHash],
  });
}

export async function findAccountByUsername(username: string): Promise<Account & { passwordHash: string } | null> {
  const result = await getDatabase().execute({
    sql: `SELECT id, username, password_hash, is_admin, created_at, last_online, total_playtime_seconds
          FROM users WHERE username = ? COLLATE NOCASE`,
    args: [username],
  });
  const row = result.rows[0];
  if (!row) return null;
  return {
    ...mapAccount(row as unknown as Record<string, unknown>),
    passwordHash: String(row.password_hash),
  };
}

export async function findAccountById(id: string): Promise<Account | null> {
  const result = await getDatabase().execute({
    sql: `SELECT id, username, is_admin, created_at, last_online, total_playtime_seconds
          FROM users WHERE id = ?`,
    args: [id],
  });
  const row = result.rows[0];
  return row ? mapAccount(row as unknown as Record<string, unknown>) : null;
}

export async function createAccount(username: string, password: string): Promise<Account> {
  const passwordHash = await bcrypt.hash(password, 12);
  const id = randomUUID();
  await getDatabase().execute({
    sql: "INSERT INTO users (id, username, password_hash) VALUES (?, ?, ?)",
    args: [id, username, passwordHash],
  });
  const account = await findAccountById(id);
  if (!account) throw new Error("Account konnte nach der Registrierung nicht geladen werden.");
  return account;
}

export async function verifyPassword(password: string, passwordHash: string): Promise<boolean> {
  return bcrypt.compare(password, passwordHash);
}

export async function markAccountOnline(id: string): Promise<void> {
  await getDatabase().execute({
    sql: "UPDATE users SET last_online = ? WHERE id = ?",
    args: [new Date().toISOString(), id],
  });
}

export async function recordAccountDisconnect(id: string, connectedAt: number): Promise<void> {
  const disconnectedAt = Date.now();
  const seconds = Math.max(0, Math.floor((disconnectedAt - connectedAt) / 1000));
  await getDatabase().execute({
    sql: `UPDATE users
          SET last_online = ?, total_playtime_seconds = total_playtime_seconds + ?
          WHERE id = ?`,
    args: [new Date(disconnectedAt).toISOString(), seconds, id],
  });
}

export async function listAccounts(): Promise<Array<Pick<Account, "username" | "lastOnline" | "totalPlaytimeSeconds">>> {
  const result = await getDatabase().execute(`
    SELECT username, last_online, total_playtime_seconds
    FROM users ORDER BY username COLLATE NOCASE
  `);
  return result.rows.map((row) => {
    const data = row as unknown as Record<string, unknown>;
    return {
      username: String(data.username),
      lastOnline: data.last_online == null ? null : String(data.last_online),
      totalPlaytimeSeconds: Number(data.total_playtime_seconds) || 0,
    };
  });
}

export function createSessionToken(account: Account): string {
  const issuedAt = Math.floor(Date.now() / 1000);
  const header = Buffer.from(JSON.stringify({ alg: "HS256", typ: "JWT" })).toString("base64url");
  const payload = Buffer.from(JSON.stringify({
    sub: account.id,
    username: account.username,
    iat: issuedAt,
    exp: issuedAt + 60 * 60 * 24 * 7,
  })).toString("base64url");
  const unsigned = `${header}.${payload}`;
  const signature = createHmac("sha256", getJwtSecret()).update(unsigned).digest("base64url");
  return `${unsigned}.${signature}`;
}

export async function verifySessionToken(token: string): Promise<Account | null> {
  const parts = token.split(".");
  if (parts.length !== 3) return null;
  const [headerPart, payloadPart, signaturePart] = parts;
  if (!headerPart || !payloadPart || !signaturePart) return null;

  try {
    const header = JSON.parse(Buffer.from(headerPart, "base64url").toString("utf8")) as { alg?: unknown };
    if (header.alg !== "HS256") return null;
    const unsigned = `${headerPart}.${payloadPart}`;
    const expected = createHmac("sha256", getJwtSecret()).update(unsigned).digest();
    const received = Buffer.from(signaturePart, "base64url");
    if (expected.length !== received.length || !timingSafeEqual(expected, received)) return null;

    const payload = JSON.parse(Buffer.from(payloadPart, "base64url").toString("utf8")) as {
      sub?: unknown;
      exp?: unknown;
    };
    if (typeof payload.sub !== "string" || typeof payload.exp !== "number" || payload.exp <= Date.now() / 1000) {
      return null;
    }
    return findAccountById(payload.sub);
  } catch {
    return null;
  }
}
