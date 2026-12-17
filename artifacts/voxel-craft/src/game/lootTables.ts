/** Loot-Tabellen für generierte Kisten (Server und Einzelspieler). */
import { BlockType } from './blocks';

export interface Stack { type: number; count: number }
export type Slots = Array<Stack | null>;
export const CHEST_SLOTS = 27;

const randomInt = (min: number, max?: number): number =>
  max === undefined ? Math.floor(Math.random() * min) : min + Math.floor(Math.random() * (max - min));

/** [Item, Gewicht, min, max] */
type Entry = [number, number, number, number];

const COMMON: Entry[] = [
  [BlockType.BREAD, 20, 1, 4], [BlockType.APPLE, 15, 1, 3], [BlockType.STICK, 12, 2, 8],
  [BlockType.COAL, 15, 2, 8], [BlockType.ARROW, 10, 2, 10], [BlockType.STRING, 8, 1, 4],
  [BlockType.IRON_INGOT, 8, 1, 4],
];
const RARE: Entry[] = [
  [BlockType.IRON_INGOT, 14, 2, 6], [BlockType.DIAMOND, 4, 1, 3], [BlockType.BOW, 4, 1, 1],
  [BlockType.IRON_SWORD, 4, 1, 1], [BlockType.IRON_PICKAXE, 4, 1, 1], [BlockType.IRON_CHESTPLATE, 2, 1, 1],
  [BlockType.SHIELD, 2, 1, 1],
];
const RARE_STRUCTURES = new Set([
  "DESERT_PYRAMID", "JUNGLE_TEMPLE", "OCEAN_MONUMENT", "BLACKSTONE_FORT",
  "ANCIENT_LIBRARY", "BEACON_SHRINE", "MINE_ENTRANCE", "DUNGEON",
]);

export const emptyChest = (): Slots => Array<Stack | null>(CHEST_SLOTS).fill(null);

export function rollLoot(structure: string): Slots {
  const table = RARE_STRUCTURES.has(structure) ? [...COMMON, ...RARE] : COMMON;
  const total = table.reduce((sum, e) => sum + e[1], 0);
  const slots = emptyChest();
  for (let roll = randomInt(3, 8); roll > 0; roll--) {
    let pick = randomInt(total);
    const [type, , min, max] = table.find((e) => (pick -= e[1]) < 0)!;
    slots[randomInt(CHEST_SLOTS)] = { type, count: randomInt(min, max + 1) };
  }
  return slots;
}
