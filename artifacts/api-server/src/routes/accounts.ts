import { Router, type IRouter, type RequestHandler } from "express";
import {
  createAccount,
  createSessionToken,
  findAccountByUsername,
  listAccounts,
  markAccountOnline,
  verifyPassword,
  verifySessionToken,
  findAccountById,
  setGlobalBan,
  deleteAccount,
  closeServerSession,
  createSupportTicket,
  listSupportTicketsForAccount,
  listSupportTickets,
  countOpenSupportTickets,
  updateSupportTicket,
  deleteSupportTicket,
  loadServerInventory,
  saveServerInventory,
  type ServerInventory,
  type Account,
} from "../lib/accountStore";
import { logger } from "../lib/logger";

const router: IRouter = Router();

function publicAccount(account: Account) {
  return { id: account.id, username: account.username, isAdmin: account.isAdmin, isBanned: account.isBanned };
}

const requireAccount: RequestHandler = async (req, res, next) => {
  const authorization = req.header("authorization") ?? "";
  const token = authorization.startsWith("Bearer ") ? authorization.slice(7) : "";
  if (!token) {
    res.status(401).json({ error: "Bitte anmelden." });
    return;
  }
  try {
    const account = await verifySessionToken(token);
    if (!account) {
      res.status(401).json({ error: "Die Sitzung ist ungültig oder abgelaufen." });
      return;
    }
    res.locals.account = account;
    next();
  } catch (error) {
    next(error);
  }
};

const optionalAccount: RequestHandler = async (req, res, next) => {
  const authorization = req.header("authorization") ?? "";
  const token = authorization.startsWith("Bearer ") ? authorization.slice(7) : "";
  if (!token) {
    next();
    return;
  }
  try {
    const account = await verifySessionToken(token);
    if (!account) {
      res.status(401).json({ error: "Die Sitzung ist ungültig oder abgelaufen." });
      return;
    }
    res.locals.account = account;
    next();
  } catch (error) {
    next(error);
  }
};

const requireAdmin: RequestHandler = (req, res, next) => {
  const account = res.locals.account as Account | undefined;
  if (!account?.isAdmin) {
    res.status(403).json({ error: "Dir fehlt die Berechtigung für diese Aktion." });
    return;
  }
  next();
};

const supportCategories = new Set(["Account löschen", "Bug melden", "Spieler melden", "Sonstiges"]);
const ticketRequestsByIp = new Map<string, number[]>();
const TICKET_RATE_LIMIT = 3;
const TICKET_RATE_WINDOW_MS = 10 * 60 * 1000;

function isRateLimited(ip: string): boolean {
  const now = Date.now();
  const recent = (ticketRequestsByIp.get(ip) ?? []).filter((timestamp) => now - timestamp < TICKET_RATE_WINDOW_MS);
  if (recent.length >= TICKET_RATE_LIMIT) {
    ticketRequestsByIp.set(ip, recent);
    return true;
  }

  recent.push(now);
  ticketRequestsByIp.set(ip, recent);
  if (ticketRequestsByIp.size > 10_000) {
    for (const [key, timestamps] of ticketRequestsByIp) {
      if (timestamps.every((timestamp) => now - timestamp >= TICKET_RATE_WINDOW_MS)) ticketRequestsByIp.delete(key);
    }
  }
  return false;
}

function isValidInventoryStack(value: unknown): boolean {
  if (value === null) return true;
  if (typeof value !== "object" || value === null || Array.isArray(value)) return false;
  const stack = value as Record<string, unknown>;
  return Number.isInteger(stack.type) && Number(stack.type) > 0 && Number(stack.type) <= 277 &&
    Number.isInteger(stack.count) && Number(stack.count) > 0 && Number(stack.count) <= 64;
}

function isValidServerInventory(value: unknown): value is ServerInventory {
  if (typeof value !== "object" || value === null || Array.isArray(value)) return false;
  const inventory = value as Record<string, unknown>;
  return Array.isArray(inventory.slots) && inventory.slots.length === 36 &&
    inventory.slots.every(isValidInventoryStack) &&
    Array.isArray(inventory.armor) && inventory.armor.length === 4 &&
    inventory.armor.every(stack => stack === null || (isValidInventoryStack(stack) &&
      typeof stack === "object" && stack !== null && (stack as Record<string, unknown>).count === 1)) &&
    isValidInventoryStack(inventory.offhand) &&
    Number.isInteger(inventory.health) && Number(inventory.health) >= 0 && Number(inventory.health) <= 20 &&
    Number.isInteger(inventory.hunger) && Number(inventory.hunger) >= 0 && Number(inventory.hunger) <= 20;
}

function isValidServerId(value: string): boolean {
  return /^[A-Za-z0-9_-]{1,32}$/.test(value);
}

function publicSupportTicket(ticket: Awaited<ReturnType<typeof listSupportTickets>>[number]) {
  return {
    id: ticket.id,
    username: ticket.username,
    category: ticket.category,
    message: ticket.message,
    admin_reply: ticket.adminReply,
    status: ticket.status,
    created_at: ticket.createdAt,
  };
}

router.post("/support-tickets", optionalAccount, async (req, res) => {
  const ip = req.ip || "unknown";
  if (isRateLimited(ip)) {
    res.status(429).json({ error: "Zu viele Anfragen. Bitte warte einige Minuten und versuche es erneut." });
    return;
  }
  const account = res.locals.account as Account | undefined;
  const username = account?.username ?? (typeof req.body?.username === "string" ? req.body.username.trim() : "");
  const category = typeof req.body?.category === "string" ? req.body.category : "";
  const message = typeof req.body?.message === "string" ? req.body.message.trim() : "";
  if (!username || username.length > 32) {
    res.status(400).json({ error: "Bitte gib einen Benutzernamen mit höchstens 32 Zeichen an." });
    return;
  }
  if (!supportCategories.has(category)) {
    res.status(400).json({ error: "Bitte wähle eine gültige Kategorie." });
    return;
  }
  if (!message || message.length > 1000) {
    res.status(400).json({ error: "Die Nachricht muss zwischen 1 und 1000 Zeichen lang sein." });
    return;
  }
  try {
    const ticket = await createSupportTicket({
      accountId: account?.id ?? null,
      username,
      category,
      message,
    });
    res.status(201).json({ ticket: publicSupportTicket(ticket) });
  } catch (error) {
    logger.error({ err: error }, "Support ticket creation failed");
    res.status(500).json({ error: "Die Anfrage konnte gerade nicht gespeichert werden." });
  }
});

router.get("/support-tickets/mine", requireAccount, async (_req, res) => {
  const account = res.locals.account as Account;
  try {
    const tickets = await listSupportTicketsForAccount(account.id);
    res.json({ tickets: tickets.map(publicSupportTicket) });
  } catch (error) {
    logger.error({ err: error }, "Account support tickets load failed");
    res.status(500).json({ error: "Deine Support-Anfragen konnten nicht geladen werden." });
  }
});

router.get("/support-tickets/admin/count", requireAccount, requireAdmin, async (_req, res) => {
  try {
    res.json({ openCount: await countOpenSupportTickets() });
  } catch (error) {
    logger.error({ err: error }, "Open support ticket count failed");
    res.status(500).json({ error: "Die Anzahl offener Anfragen konnte nicht geladen werden." });
  }
});

router.get("/support-tickets/admin", requireAccount, requireAdmin, async (_req, res) => {
  try {
    const tickets = await listSupportTickets();
    res.json({ tickets: tickets.map(publicSupportTicket) });
  } catch (error) {
    logger.error({ err: error }, "Admin support ticket list failed");
    res.status(500).json({ error: "Die Support-Anfragen konnten nicht geladen werden." });
  }
});

router.patch("/support-tickets/:id", requireAccount, requireAdmin, async (req, res) => {
  const id = Number(req.params.id);
  const updates: { adminReply?: string; status?: "open" | "closed" } = {};
  if (Object.hasOwn(req.body ?? {}, "adminReply")) {
    if (typeof req.body.adminReply !== "string" || req.body.adminReply.length > 1000) {
      res.status(400).json({ error: "Eine Antwort darf höchstens 1000 Zeichen lang sein." });
      return;
    }
    updates.adminReply = req.body.adminReply.trim();
  }
  if (Object.hasOwn(req.body ?? {}, "status")) {
    if (req.body.status !== "open" && req.body.status !== "closed") {
      res.status(400).json({ error: "Der Ticketstatus ist ungültig." });
      return;
    }
    updates.status = req.body.status;
  }
  if (!Number.isSafeInteger(id) || id < 1 || Object.keys(updates).length === 0) {
    res.status(400).json({ error: "Die Ticket-ID oder Änderung ist ungültig." });
    return;
  }
  try {
    if (!(await updateSupportTicket(id, updates))) {
      res.status(404).json({ error: "Die Support-Anfrage wurde nicht gefunden." });
      return;
    }
    res.json({ updated: true });
  } catch (error) {
    logger.error({ err: error, ticketId: id }, "Admin support ticket update failed");
    res.status(500).json({ error: "Die Support-Anfrage konnte nicht aktualisiert werden." });
  }
});

router.delete("/support-tickets/:id", requireAccount, requireAdmin, async (req, res) => {
  const id = Number(req.params.id);
  if (!Number.isSafeInteger(id) || id < 1) {
    res.status(400).json({ error: "Die Ticket-ID ist ungültig." });
    return;
  }
  try {
    if (!(await deleteSupportTicket(id))) {
      res.status(404).json({ error: "Die Support-Anfrage wurde nicht gefunden." });
      return;
    }
    res.json({ deleted: true });
  } catch (error) {
    logger.error({ err: error, ticketId: id }, "Admin support ticket deletion failed");
    res.status(500).json({ error: "Die Support-Anfrage konnte nicht gelöscht werden." });
  }
});

router.post("/auth/register", async (req, res) => {
  const username = typeof req.body?.username === "string" ? req.body.username.trim() : "";
  const password = typeof req.body?.password === "string" ? req.body.password : "";
  if (req.body?.ageConfirmed !== true) {
    res.status(400).json({ error: "Bitte bestätige, dass du mindestens 13 Jahre alt bist oder die Erlaubnis deiner Eltern hast." });
    return;
  }
  if (!/^[A-Za-z0-9_]{3,16}$/.test(username)) {
    res.status(400).json({ error: "Der Benutzername muss 3–16 Zeichen lang sein und darf nur Buchstaben, Zahlen und _ enthalten." });
    return;
  }
  if (username.toLowerCase() === "tipecraft") {
    res.status(400).json({ error: "Dieser Benutzername ist reserviert." });
    return;
  }
  if (Buffer.byteLength(password) < 8 || Buffer.byteLength(password) > 72) {
    res.status(400).json({ error: "Das Passwort muss 8–72 Bytes lang sein." });
    return;
  }

  try {
    if (await findAccountByUsername(username)) {
      res.status(409).json({ error: "Dieser Benutzername ist bereits vergeben." });
      return;
    }
    const account = await createAccount(username, password);
    await markAccountOnline(account.id);
    res.status(201).json({ token: createSessionToken(account), account: publicAccount(account) });
  } catch (error) {
    logger.error({ err: error }, "Account registration failed");
    res.status(500).json({ error: "Die Registrierung ist gerade fehlgeschlagen." });
  }
});

router.post("/auth/login", async (req, res) => {
  const username = typeof req.body?.username === "string" ? req.body.username.trim() : "";
  const password = typeof req.body?.password === "string" ? req.body.password : "";
  try {
    const account = await findAccountByUsername(username);
    if (!account || !(await verifyPassword(password, account.passwordHash))) {
      res.status(401).json({ error: "Benutzername oder Passwort ist falsch." });
      return;
    }
    if (account.isBanned) {
      res.status(403).json({
        error: account.banReason?.trim()
          ? `Dieser Account wurde gebannt: ${account.banReason}`
          : "Dieser Account wurde global gebannt.",
      });
      return;
    }
    await markAccountOnline(account.id);
    res.json({ token: createSessionToken(account), account: publicAccount(account) });
  } catch (error) {
    logger.error({ err: error }, "Account login failed");
    res.status(500).json({ error: "Die Anmeldung ist gerade fehlgeschlagen." });
  }
});

router.get("/auth/me", requireAccount, (req, res) => {
  const account = res.locals.account as Account;
  if (account.isBanned) {
    res.status(403).json({
      error: account.banReason?.trim()
        ? `Dieser Account wurde gebannt: ${account.banReason}`
        : "Dieser Account wurde global gebannt.",
    });
    return;
  }
  res.json({ account: publicAccount(account) });
});

router.get("/accounts/inventory/:serverId", requireAccount, async (req, res, next) => {
  try {
    const serverId = String(req.params.serverId);
    if (!isValidServerId(serverId)) {
      res.status(400).json({ error: "Ungültige Server-ID." });
      return;
    }
    const account = res.locals.account as Account;
    res.json({ inventory: await loadServerInventory(serverId, account.id) });
  } catch (error) {
    next(error);
  }
});

router.put("/accounts/inventory/:serverId", requireAccount, async (req, res, next) => {
  try {
    const serverId = String(req.params.serverId);
    if (!isValidServerId(serverId) || !isValidServerInventory(req.body)) {
      res.status(400).json({ error: "Ungültiges Inventar oder ungültige Server-ID." });
      return;
    }
    const account = res.locals.account as Account;
    await saveServerInventory(serverId, account.id, req.body);
    res.json({ ok: true });
  } catch (error) {
    next(error);
  }
});

router.get("/accounts", requireAccount, requireAdmin, async (req, res) => {
  try {
    const accounts = await listAccounts();
    res.json({ accounts: accounts.map((account) => ({
      id: account.id,
      username: account.username,
      is_admin: account.isAdmin,
      is_banned: account.isBanned,
      ban_reason: account.banReason,
      last_online: account.lastOnline,
      total_playtime_seconds: account.totalPlaytimeSeconds,
    })) });
  } catch (error) {
    logger.error({ err: error }, "Admin account list failed");
    res.status(500).json({ error: "Die Account-Liste konnte nicht geladen werden." });
  }
});

router.post("/accounts/:id/ban", requireAccount, requireAdmin, async (req, res) => {
  const id = typeof req.params.id === "string" ? req.params.id : "";
  const reason = typeof req.body?.reason === "string" ? req.body.reason.trim().slice(0, 500) : "";
  try {
    const account = await setGlobalBan(id, reason, true);
    if (!account) {
      res.status(404).json({ error: "Der Account wurde nicht gefunden oder darf nicht gebannt werden." });
      return;
    }
    closeServerSession(account.id, account.banReason?.trim()
      ? `Dieser Account wurde gebannt: ${account.banReason}`
      : "Dieser Account wurde global gebannt.");
    res.json({ account: publicAccount(account), ban_reason: account.banReason });
  } catch (error) {
    logger.error({ err: error }, "Admin global ban failed");
    res.status(500).json({ error: "Der Account konnte nicht gebannt werden." });
  }
});

router.post("/accounts/:id/unban", requireAccount, requireAdmin, async (req, res) => {
  const id = typeof req.params.id === "string" ? req.params.id : "";
  try {
    const account = await setGlobalBan(id, "", false);
    if (!account) {
      res.status(404).json({ error: "Der Account wurde nicht gefunden oder darf nicht entbannt werden." });
      return;
    }
    res.json({ account: publicAccount(account) });
  } catch (error) {
    logger.error({ err: error }, "Admin global unban failed");
    res.status(500).json({ error: "Der Account konnte nicht entbannt werden." });
  }
});

router.delete("/accounts/:id", requireAccount, requireAdmin, async (req, res) => {
  const id = typeof req.params.id === "string" ? req.params.id : "";
  try {
    const account = await findAccountById(id);
    if (!account) {
      res.status(404).json({ error: "Der Account wurde nicht gefunden." });
      return;
    }
    if (account.isAdmin) {
      res.status(400).json({ error: "Dieser Account darf nicht gelöscht werden." });
      return;
    }
    closeServerSession(id, "Dieser Account wurde vom Administrator gelöscht.");
    if (!(await deleteAccount(id))) {
      res.status(400).json({ error: "Dieser Account darf nicht gelöscht werden." });
      return;
    }
    res.status(200).json({ deleted: true });
  } catch (error) {
    logger.error({ err: error }, "Admin account deletion failed");
    res.status(500).json({ error: "Der Account konnte nicht gelöscht werden." });
  }
});

export default router;
