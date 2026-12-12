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

const requireAdmin: RequestHandler = (req, res, next) => {
  const account = res.locals.account as Account | undefined;
  if (!account?.isAdmin) {
    res.status(403).json({ error: "Dir fehlt die Berechtigung für diese Aktion." });
    return;
  }
  next();
};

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
