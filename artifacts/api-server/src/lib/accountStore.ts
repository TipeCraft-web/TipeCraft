import { createClient, type Client } from "@libsql/client";
import { randomUUID, createHmac, timingSafeEqual } from "node:crypto";
import bcrypt from "bcryptjs";
import type { WebSocket } from "ws";

export interface Account {
  id: string;
  username: string;
  isAdmin: boolean;
  isVip: boolean;
  isBanned: boolean;
  banReason: string | null;
  createdAt: string;
  lastOnline: string | null;
  totalPlaytimeSeconds: number;
}

export interface SupportTicket {
  id: number;
  username: string;
  category: string;
  message: string;
  adminReply: string | null;
  status: "open" | "closed";
  createdAt: string;
}

export interface ServerInventory {
  slots: unknown[];
  armor: unknown[];
  offhand: unknown;
  health: number;
  hunger: number;
}

let client: Client | null = null;
const activeServerSessions = new Map<string, WebSocket>();

export function registerServerSession(accountId: string, socket: WebSocket): boolean {
  if (activeServerSessions.has(accountId)) return false;
  activeServerSessions.set(accountId, socket);
  return true;
}

export function releaseServerSession(accountId: string, socket: WebSocket): void {
  if (activeServerSessions.get(accountId) === socket) activeServerSessions.delete(accountId);
}

export function closeServerSession(accountId: string, reason: string): void {
  const socket = activeServerSessions.get(accountId);
  if (socket && socket.readyState === 1) socket.close(1008, reason);
  activeServerSessions.delete(accountId);
}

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
    isVip: Number(row.is_vip) === 1,
    isBanned: Number(row.is_banned) === 1,
    banReason: row.ban_reason == null ? null : String(row.ban_reason),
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

  const table = await db.execute("PRAGMA table_info(users)");
  const columns = new Set(table.rows.map((row) => String(row.name)));
  if (!columns.has("is_banned")) {
    await db.execute("ALTER TABLE users ADD COLUMN is_banned INTEGER NOT NULL DEFAULT 0");
  }
  if (!columns.has("is_vip")) {
    await db.execute("ALTER TABLE users ADD COLUMN is_vip INTEGER NOT NULL DEFAULT 0");
  }
  if (!columns.has("ban_reason")) {
    await db.execute("ALTER TABLE users ADD COLUMN ban_reason TEXT");
  }

    await db.execute(`
    CREATE TABLE IF NOT EXISTS server_bans (
      server_code TEXT NOT NULL,
      username TEXT NOT NULL COLLATE NOCASE,
      reason TEXT,
      banned_at TEXT NOT NULL,
      until_ms INTEGER,
      banned_by TEXT,
      PRIMARY KEY (server_code, username)
    )
  `);
  const banCols = await db.execute("PRAGMA table_info(server_bans)");
  const banColNames = new Set(banCols.rows.map((r) => String(r.name)));
  if (!banColNames.has("until_ms")) {
    await db.execute("ALTER TABLE server_bans ADD COLUMN until_ms INTEGER");
  }
  if (!banColNames.has("banned_by")) {
    await db.execute("ALTER TABLE server_bans ADD COLUMN banned_by TEXT");
  }



  await db.execute(`
    CREATE TABLE IF NOT EXISTS support_tickets (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      account_id TEXT,
      username TEXT NOT NULL,
      category TEXT NOT NULL,
      message TEXT NOT NULL,
      admin_reply TEXT,
      status TEXT NOT NULL DEFAULT 'open' CHECK (status IN ('open', 'closed')),
      created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
    )
  `);
  const supportTicketColumns = await db.execute("PRAGMA table_info(support_tickets)");
  if (!supportTicketColumns.rows.some((row) => String(row.name) === "account_id")) {
    await db.execute("ALTER TABLE support_tickets ADD COLUMN account_id TEXT");
  }
  await db.execute("CREATE INDEX IF NOT EXISTS support_tickets_account_created ON support_tickets (account_id, created_at DESC)");
  await db.execute("CREATE INDEX IF NOT EXISTS support_tickets_status_created ON support_tickets (status, created_at DESC)");
  await db.execute(`
    CREATE TABLE IF NOT EXISTS player_inventories (
      server_id TEXT NOT NULL,
      user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      inventory_json TEXT NOT NULL,
      armor_json TEXT NOT NULL,
      offhand_json TEXT,
      health INTEGER NOT NULL DEFAULT 20,
      hunger INTEGER NOT NULL DEFAULT 20,
      updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
      PRIMARY KEY (server_id, user_id)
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

export async function loadServerInventory(serverId: string, userId: string): Promise<ServerInventory | null> {
  const result = await getDatabase().execute({
    sql: `SELECT inventory_json, armor_json, offhand_json, health, hunger
          FROM player_inventories WHERE server_id = ? AND user_id = ?`,
    args: [serverId, userId],
  });
  const row = result.rows[0];
  if (!row) return null;
  return {
    slots: JSON.parse(String(row.inventory_json)) as unknown[],
    armor: JSON.parse(String(row.armor_json)) as unknown[],
    offhand: row.offhand_json == null ? null : JSON.parse(String(row.offhand_json)) as unknown,
    health: Number(row.health),
    hunger: Number(row.hunger),
  };
}

export async function saveServerInventory(
  serverId: string,
  userId: string,
  inventory: ServerInventory,
): Promise<void> {
  await getDatabase().execute({
    sql: `INSERT INTO player_inventories
            (server_id, user_id, inventory_json, armor_json, offhand_json, health, hunger, updated_at)
          VALUES (?, ?, ?, ?, ?, ?, ?, CURRENT_TIMESTAMP)
          ON CONFLICT(server_id, user_id) DO UPDATE SET
            inventory_json = excluded.inventory_json,
            armor_json = excluded.armor_json,
            offhand_json = excluded.offhand_json,
            health = excluded.health,
            hunger = excluded.hunger,
            updated_at = CURRENT_TIMESTAMP`,
    args: [
      serverId, userId, JSON.stringify(inventory.slots), JSON.stringify(inventory.armor),
      inventory.offhand == null ? null : JSON.stringify(inventory.offhand),
      inventory.health, inventory.hunger,
    ],
  });
}

function mapSupportTicket(row: Record<string, unknown>): SupportTicket {
  return {
    id: Number(row.id),
    username: String(row.username),
    category: String(row.category),
    message: String(row.message),
    adminReply: row.admin_reply == null ? null : String(row.admin_reply),
    status: row.status === "closed" ? "closed" : "open",
    createdAt: String(row.created_at),
  };
}

export async function createSupportTicket(input: {
  accountId: string | null;
  username: string;
  category: string;
  message: string;
}): Promise<SupportTicket> {
  const result = await getDatabase().execute({
    sql: `INSERT INTO support_tickets (account_id, username, category, message)
          VALUES (?, ?, ?, ?) RETURNING id, username, category, message, admin_reply, status, created_at`,
    args: [input.accountId, input.username, input.category, input.message],
  });
  const row = result.rows[0];
  if (!row) throw new Error("Support-Anfrage konnte nach dem Speichern nicht geladen werden.");
  return mapSupportTicket(row as unknown as Record<string, unknown>);
}

export async function listSupportTicketsForAccount(accountId: string): Promise<SupportTicket[]> {
  const result = await getDatabase().execute({
    sql: `SELECT id, username, category, message, admin_reply, status, created_at
          FROM support_tickets WHERE account_id = ? ORDER BY created_at DESC, id DESC`,
    args: [accountId],
  });
  return result.rows.map((row) => mapSupportTicket(row as unknown as Record<string, unknown>));
}

export async function listSupportTickets(): Promise<SupportTicket[]> {
  const result = await getDatabase().execute(
    `SELECT id, username, category, message, admin_reply, status, created_at
     FROM support_tickets ORDER BY created_at DESC, id DESC`,
  );
  return result.rows.map((row) => mapSupportTicket(row as unknown as Record<string, unknown>));
}

export async function countOpenSupportTickets(): Promise<number> {
  const result = await getDatabase().execute(
    "SELECT COUNT(*) AS count FROM support_tickets WHERE status = 'open'",
  );
  return Number(result.rows[0]?.count) || 0;
}

export async function updateSupportTicket(
  id: number,
  updates: { adminReply?: string; status?: "open" | "closed" },
): Promise<boolean> {
  const sets: string[] = [];
  const args: Array<string | number | null> = [];
  if (updates.adminReply !== undefined) {
    sets.push("admin_reply = ?");
    args.push(updates.adminReply || null);
  }
  if (updates.status !== undefined) {
    sets.push("status = ?");
    args.push(updates.status);
  }
  if (sets.length === 0) return false;
  args.push(id);
  const result = await getDatabase().execute({
    sql: `UPDATE support_tickets SET ${sets.join(", ")} WHERE id = ?`,
    args,
  });
  return Number(result.rowsAffected) > 0;
}

export async function deleteSupportTicket(id: number): Promise<boolean> {
  const result = await getDatabase().execute({
    sql: "DELETE FROM support_tickets WHERE id = ?",
    args: [id],
  });
  return Number(result.rowsAffected) > 0;
}

export async function findAccountByUsername(username: string): Promise<Account & { passwordHash: string } | null> {
  const result = await getDatabase().execute({
    sql: `SELECT id, username, password_hash, is_admin, is_vip, is_banned, ban_reason, created_at, last_online, total_playtime_seconds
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
    sql: `SELECT id, username, is_admin, is_vip, is_banned, ban_reason, created_at, last_online, total_playtime_seconds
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

export async function setGlobalBan(id: string, reason: string, banned: boolean): Promise<Account | null> {
  const account = await findAccountById(id);
  if (!account || account.isAdmin) return null;
  await getDatabase().execute({
    sql: "UPDATE users SET is_banned = ?, ban_reason = ? WHERE id = ?",
    args: [banned ? 1 : 0, banned ? reason : null, id],
  });
  return findAccountById(id);
}

export async function deleteAccount(id: string): Promise<boolean> {
  const account = await findAccountById(id);
  if (!account || account.isAdmin) return false;
  await getDatabase().execute({ sql: "DELETE FROM users WHERE id = ?", args: [id] });
  return true;
}

export async function addServerBan(username: string, reason: string): Promise<void> {
  await getDatabase().execute({
    sql: `INSERT INTO server_bans (server_code, username, reason, banned_at)
          VALUES ('999999', ?, ?, ?)
          ON CONFLICT(server_code, username) DO UPDATE SET reason = excluded.reason, banned_at = excluded.banned_at`,
    args: [username, reason, new Date().toISOString()],
  });
}

export async function addServerBan(
  username: string,
  reason: string,
  until: number | null = null,
  bannedBy?: string,
): Promise<void> {
  await getDatabase().execute({
    sql: `INSERT INTO server_bans (server_code, username, reason, banned_at, until_ms, banned_by)
          VALUES ('999999', ?, ?, ?, ?, ?)
          ON CONFLICT(server_code, username) DO UPDATE SET
            reason = excluded.reason,
            banned_at = excluded.banned_at,
            until_ms = excluded.until_ms,
            banned_by = excluded.banned_by`,
    args: [username, reason, new Date().toISOString(), until, bannedBy ?? null],
  });
}

export async function removeServerBan(username: string): Promise<void> {
  await getDatabase().execute({
    sql: "DELETE FROM server_bans WHERE server_code = '999999' AND username = ? COLLATE NOCASE",
    args: [username],
  });
}

export async function getServerBan(
  username: string,
): Promise<{ reason: string | null; until: number | null; bannedBy?: string } | null> {
  const result = await getDatabase().execute({
    sql: "SELECT reason, until_ms, banned_by FROM server_bans WHERE server_code = '999999' AND username = ? COLLATE NOCASE",
    args: [username],
  });
  const row = result.rows[0];
  if (!row) return null;

  const until = row.until_ms == null ? null : Number(row.until_ms);
  if (until !== null && Date.now() >= until) {
    await removeServerBan(username);
    return null;
  }

  return {
    reason: row.reason == null ? null : String(row.reason),
    until,
    bannedBy: row.banned_by == null ? undefined : String(row.banned_by),
  };
}



export async function listAccounts(): Promise<Array<Pick<Account, "id" | "username" | "isAdmin" | "isBanned" | "banReason" | "lastOnline" | "totalPlaytimeSeconds">>> {
  const result = await getDatabase().execute(`
    SELECT id, username, is_admin, is_banned, ban_reason, last_online, total_playtime_seconds
    FROM users ORDER BY username COLLATE NOCASE
  `);
  return result.rows.map((row) => {
    const data = row as unknown as Record<string, unknown>;
    return {
      id: String(data.id),
      username: String(data.username),
      isAdmin: Number(data.is_admin) === 1,
      isBanned: Number(data.is_banned) === 1,
      banReason: data.ban_reason == null ? null : String(data.ban_reason),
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

export async function setVip(username: string, vip: boolean): Promise<boolean> {
  const result = await getDatabase().execute({
    sql: "UPDATE users SET is_vip = ? WHERE username = ? COLLATE NOCASE",
    args: [vip ? 1 : 0, username],
  });
  return Number(result.rowsAffected) > 0;
}
