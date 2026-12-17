/** Server-autoritative Regeln: Worldborder, Ban-Paket und Moderationsbefehle. */
import type { WebSocket } from "ws";

export const WORLD_BORDER_LIMIT = 1_048_576;
/** Halbe Spielerbreite als Toleranz */
export const isInsideBorder = (x: number, z: number): boolean =>
  Math.abs(x) <= WORLD_BORDER_LIMIT && Math.abs(z) <= WORLD_BORDER_LIMIT;

export interface ModPeer {
  id: string;
  username: string;
  isAdmin: boolean;
  isVip: boolean;
  socket: WebSocket | null;
}

export interface ModContext<P extends ModPeer> {
  actor: P;
  peers: Iterable<P>;
  /** Host einer Web-Welt darf kicken/killen */
  actorIsHost: boolean;
  send: (to: P, data: Record<string, unknown>) => void;
  setVip: (username: string, vip: boolean) => Promise<boolean>;
  onRankChanged: () => void;
}

const same = (a: string, b: string) => a.toLocaleLowerCase("de") === b.toLocaleLowerCase("de");

/** true = Befehl wurde verarbeitet */
export async function handleModerationCommand<P extends ModPeer>(text: string, ctx: ModContext<P>): Promise<boolean> {
  const [command = "", name = "", ...rest] = text.split(/\s+/);
  const cmd = command.toLowerCase();
  if (cmd !== "/kill" && cmd !== "/kick" && cmd !== "/vip") return false;

  const { actor } = ctx;
  const reply = (message: string) =>
    ctx.send(actor, { type: "chat", text: message, sender: "Server", timestamp: Date.now() });
  const peers = [...ctx.peers].filter((p) => p.socket);
  const target = name ? peers.find((p) => same(p.username, name)) : actor;
  const mayModerate = actor.isAdmin || ctx.actorIsHost;
  const selfKill = cmd === "/kill" && target?.id === actor.id;

  if (!selfKill && (cmd === "/vip" ? !actor.isAdmin : !mayModerate)) {
    reply("Dir fehlt die Berechtigung für diesen Befehl.");
    return true;
  }

  if (cmd === "/vip") {
    const mode = rest[0]?.toLowerCase() ?? "on";
    if (!name || (mode !== "on" && mode !== "off")) {
      reply("Nutzung: /vip <Spieler> [on|off]");
    } else if (!(await ctx.setVip(name, mode === "on"))) {
      reply(`Account '${name}' wurde nicht gefunden.`);
    } else {
      const online = peers.find((p) => same(p.username, name));
      if (online) online.isVip = mode === "on";
      ctx.onRankChanged();
      reply(`✓ VIP für ${name}: ${mode === "on" ? "aktiviert" : "entfernt"}`);
    }
    return true;
  }

  if (!target) {
    reply(`Spieler '${name}' ist nicht online.`);
  } else if (cmd === "/kill") {
    ctx.send(target, { type: "player-kill", targetPlayerId: target.id });
    if (!selfKill) reply(`☠ ${target.username} wurde getötet.`);
  } else if (!name) {
    reply("Nutzung: /kick <Spieler> [Grund]");
  } else if (target.isAdmin) {
    reply("Administratoren können nicht gekickt werden.");
  } else {
    const reason = rest.join(" ").trim();
    // Close-Gründe sind auf 123 Bytes begrenzt
    const closeReason = Buffer.from(reason ? `Gekickt: ${reason}` : "Du wurdest gekickt.").subarray(0, 120).toString();
    target.socket?.close(4001, closeReason.replace(/\uFFFD/g, ""));
    reply(`✓ ${target.username} wurde gekickt.`);
  }
  return true;
}
