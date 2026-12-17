/** Server-autoritative Kisten: Inhalt, Loot und exklusive Sperre pro Kiste. */
import { BlockType } from "#blocks";
import { getStructureChestAt } from "#worldgen";
import { CHEST_SLOTS, emptyChest, rollLoot, type Slots } from "./loot";

const REACH = 8;

export interface ChestWorld {
  chests: Map<string, Slots>;
  /** Kiste -> Spieler, der sie gerade offen hat */
  locks: Map<string, string>;
  blockTypeAt: (key: string) => number | undefined;
}

export interface ChestActor { id: string; state?: { x: number; y: number; z: number } }

function isValidSlots(value: unknown): value is Slots {
  return Array.isArray(value) && value.length === CHEST_SLOTS && value.every((s) =>
    s === null || (typeof s === "object" && s !== null &&
      Number.isInteger(s.type) && s.type > 0 && s.type <= 0xffff &&
      Number.isInteger(s.count) && s.count > 0 && s.count <= 64));
}

export function releaseChests(world: ChestWorld, playerId: string): void {
  for (const [key, owner] of world.locks) if (owner === playerId) world.locks.delete(key);
}

/** Hält Kisten passend zu Blockänderungen. */
export function onChestBlockChange(world: ChestWorld, key: string, blockType: number): void {
  if (blockType === BlockType.CHEST) {
    if (world.blockTypeAt(key) !== BlockType.CHEST) world.chests.set(key, emptyChest());
  } else {
    world.chests.delete(key);
    world.locks.delete(key);
  }
}

/** Verarbeitet chest-open/-update/-close. Rückgabe: Antwort an den Spieler (oder null). */
export function handleChestMessage(
  world: ChestWorld, actor: ChestActor, msg: Record<string, unknown>,
): { reply: Record<string, unknown> | null; changed: boolean } {
  const none = { reply: null, changed: false };
  const { x, y, z } = msg as { x: number; y: number; z: number };
  if (![x, y, z].every(Number.isInteger)) return none;
  const key = `${x},${y},${z}`;

  if (msg.type === "chest-close") {
    if (world.locks.get(key) === actor.id) world.locks.delete(key);
    return none;
  }

  if (msg.type === "chest-update") {
    if (world.locks.get(key) !== actor.id || !isValidSlots(msg.slots)) return none;
    world.chests.set(key, msg.slots);
    return { reply: null, changed: true };
  }

  const deny = (reason: string) => ({ reply: { type: "chest-denied", reason }, changed: false });
  const p = actor.state;
  if (!p || Math.hypot(p.x - x - 0.5, p.y - y, p.z - z - 0.5) > REACH) return deny("Die Truhe ist zu weit weg.");
  const owner = world.locks.get(key);
  if (owner && owner !== actor.id) return deny("Die Truhe wird gerade benutzt.");

  const placed = world.blockTypeAt(key);
  if (placed !== undefined && placed !== BlockType.CHEST) return deny("Hier steht keine Truhe.");
  let slots = world.chests.get(key);
  let changed = false;
  if (!slots) {
    // Unveränderter Block: nur echte Struktur-Kisten bekommen Loot
    const structure = placed === undefined ? getStructureChestAt(x, y, z) : null;
    if (placed === undefined && !structure) return deny("Hier steht keine Truhe.");
    slots = structure ? rollLoot(structure) : emptyChest();
    world.chests.set(key, slots);
    changed = true;
  }
  world.locks.set(key, actor.id);
  return { reply: { type: "chest-state", x, y, z, slots }, changed };
}
