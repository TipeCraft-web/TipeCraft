import { BlockType } from './blocks';
import { getMaxStackSize, type InventorySlot, type ItemStack } from './inventoryModel';

/** Ofen-Zustand. Die alten Felder (ironOre …) bleiben für alte Spielstände erhalten. */
export interface FurnaceContents {
  ironOre: number;
  coal: number;
  ironIngots: number;
  foodInput?: Record<number, number>;
  cookedFoods?: Record<number, number>;
  // Minecraft-artige Slots
  input?: InventorySlot;
  fuel?: InventorySlot;
  output?: InventorySlot;
  /** Restliche Brenndauer in Sekunden / Gesamtdauer des aktuellen Brennstoffs */
  burnLeft?: number;
  burnTotal?: number;
  /** Schmelzfortschritt in Sekunden */
  cook?: number;
  lastTick?: number;
}

export const COOK_SECONDS = 10;
const MAX_CATCH_UP_SECONDS = 600;

export const SMELT_RECIPES = new Map<BlockType, BlockType>([
  [BlockType.IRON_ORE, BlockType.IRON_INGOT],
  [BlockType.COAL_ORE, BlockType.COAL],
  [BlockType.SAND, BlockType.GLASS],
  [BlockType.COBBLESTONE, BlockType.STONE],
  [BlockType.RAW_BEEF, BlockType.COOKED_BEEF],
  [BlockType.RAW_PORKCHOP, BlockType.COOKED_PORKCHOP],
  [BlockType.RAW_MUTTON, BlockType.COOKED_MUTTON],
  [BlockType.STONE, BlockType.SMOOTH_STONE],
  [BlockType.SANDSTONE, BlockType.SANDSTONE_SMOOTH],
  [BlockType.RED_SANDSTONE, BlockType.RED_SANDSTONE_SMOOTH],
  [BlockType.STONE_BRICKS, BlockType.CRACKED_STONE_BRICKS],
  [BlockType.CLAY, BlockType.TERRACOTTA],
  [BlockType.QUARTZ_BLOCK, BlockType.SMOOTH_QUARTZ],
  [BlockType.COBBLED_DEEPSLATE, BlockType.DEEPSLATE],
  [BlockType.SPONGE_WET, BlockType.SPONGE],
  // Holzkohle
  [BlockType.OAK_LOG, BlockType.COAL],
  [BlockType.BIRCH_LOG, BlockType.COAL],
  [BlockType.SPRUCE_LOG, BlockType.COAL],
  [BlockType.WOOD, BlockType.COAL],
]);

/** Brenndauer pro Item in Sekunden (Kohle = 8 Items, Holz = 1,5 Items wie in Minecraft). */
export const FUEL_SECONDS = new Map<BlockType, number>([
  [BlockType.COAL, 80],
  [BlockType.COAL_BLOCK, 800],
  [BlockType.STICK, 5],
  [BlockType.WOOD, 15], [BlockType.PLANKS, 15],
  [BlockType.OAK_LOG, 15], [BlockType.BIRCH_LOG, 15], [BlockType.SPRUCE_LOG, 15],
  [BlockType.DARK_OAK_LOG, 15], [BlockType.JUNGLE_LOG, 15], [BlockType.ACACIA_LOG, 15],
  [BlockType.BIRCH_PLANKS, 15], [BlockType.SPRUCE_PLANKS, 15], [BlockType.DARK_OAK_PLANKS, 15],
  [BlockType.JUNGLE_PLANKS, 15], [BlockType.ACACIA_PLANKS, 15], [BlockType.BAMBOO_PLANKS, 15],
]);

export function createFurnace(): FurnaceContents {
  return { ironOre: 0, coal: 0, ironIngots: 0, input: null, fuel: null, output: null, burnLeft: 0, burnTotal: 0, cook: 0, lastTick: Date.now() };
}

function stackOf(type: BlockType, count: number): ItemStack | null {
  return count > 0 ? { type, count: Math.min(count, getMaxStackSize(type)) } : null;
}

/** Wandelt alte Zähler-Daten in Slots um. Überschüssiges kommt als Liste zurück (→ ins Inventar). */
export function migrateFurnace(old: FurnaceContents): { contents: FurnaceContents; leftovers: ItemStack[] } {
  if (old.input !== undefined || old.fuel !== undefined || old.output !== undefined) {
    return { contents: { ...createFurnace(), ...old }, leftovers: [] };
  }
  const entries: ItemStack[] = [];
  if (old.ironOre > 0) entries.push({ type: BlockType.IRON_ORE, count: old.ironOre });
  for (const [t, c] of Object.entries(old.foodInput ?? {})) if (c > 0) entries.push({ type: Number(t), count: c });
  const outputs: ItemStack[] = [];
  if (old.ironIngots > 0) outputs.push({ type: BlockType.IRON_INGOT, count: old.ironIngots });
  for (const [t, c] of Object.entries(old.cookedFoods ?? {})) if (c > 0) outputs.push({ type: Number(t), count: c });

  const leftovers: ItemStack[] = [];
  const place = (list: ItemStack[]): ItemStack | null => {
    const [first, ...rest] = list;
    if (!first) return null;
    const keep = Math.min(first.count, getMaxStackSize(first.type));
    if (first.count > keep) leftovers.push({ type: first.type, count: first.count - keep });
    leftovers.push(...rest);
    return { type: first.type, count: keep };
  };
  const input = place(entries);
  const output = place(outputs);
  const fuel = place(old.coal > 0 ? [{ type: BlockType.COAL, count: old.coal }] : []);
  return {
    contents: { ...createFurnace(), input, fuel, output },
    leftovers,
  };
}

/** Simuliert den Ofen für `seconds` Sekunden (in kleinen Schritten, begrenzt). */
export function tickFurnace(source: FurnaceContents, seconds: number): FurnaceContents {
  let c: FurnaceContents = { ...source };
  let input = c.input ? { ...c.input } : null;
  let fuel = c.fuel ? { ...c.fuel } : null;
  let output = c.output ? { ...c.output } : null;
  let burnLeft = c.burnLeft ?? 0;
  let burnTotal = c.burnTotal ?? 0;
  let cook = c.cook ?? 0;
  let remaining = Math.min(Math.max(0, seconds), MAX_CATCH_UP_SECONDS);
  const step = remaining > 5 ? 0.25 : 0.05;

  while (remaining > 0) {
    const dt = Math.min(step, remaining);
    remaining -= dt;
    const result = input ? SMELT_RECIPES.get(input.type) : undefined;
    const roomForResult = result !== undefined && (output === null ||
      (output.type === result && output.count < getMaxStackSize(result)));
    const canCook = result !== undefined && roomForResult;

    if (burnLeft <= 0 && canCook && fuel) {
      const duration = FUEL_SECONDS.get(fuel.type);
      if (duration) {
        burnLeft = burnTotal = duration;
        fuel = fuel.count > 1 ? { ...fuel, count: fuel.count - 1 } : null;
      }
    }
    if (burnLeft > 0) {
      burnLeft = Math.max(0, burnLeft - dt);
      if (canCook) {
        cook += dt;
        if (cook >= COOK_SECONDS) {
          cook -= COOK_SECONDS;
          output = output ? { ...output, count: output.count + 1 } : { type: result!, count: 1 };
          input = input!.count > 1 ? { ...input!, count: input!.count - 1 } : null;
        }
      } else {
        cook = Math.max(0, cook - dt * 2);
      }
    } else {
      cook = Math.max(0, cook - dt * 2);
    }
  }
  if (burnLeft <= 0) burnTotal = 0;
  return { ...c, input, fuel, output, burnLeft, burnTotal, cook, lastTick: Date.now() };
}

/** Catch-up für die Zeit, in der der Ofen nicht offen war. */
export function catchUpFurnace(c: FurnaceContents, now = Date.now()): FurnaceContents {
  const elapsed = c.lastTick ? (now - c.lastTick) / 1000 : 0;
  return elapsed > 0.2 ? tickFurnace(c, elapsed) : { ...c, lastTick: now };
}

export type SlotKind = 'inventory' | 'input' | 'fuel' | 'output';

export function canPlaceIn(kind: SlotKind, type: BlockType): boolean {
  if (kind === 'output') return false;
  if (kind === 'fuel') return FUEL_SECONDS.has(type);
  return true;
}

/** Minecraft-Klicklogik für einen Slot und den Cursor-Stack. */
export function clickStack(
  slot: InventorySlot,
  cursor: InventorySlot,
  button: 0 | 2,
  kind: SlotKind,
): { slot: InventorySlot; cursor: InventorySlot } {
  if (kind === 'output') {
    if (!slot) return { slot, cursor };
    if (!cursor) return { slot: null, cursor: { ...slot } };
    if (cursor.type !== slot.type) return { slot, cursor };
    const room = getMaxStackSize(cursor.type) - cursor.count;
    const moved = Math.min(room, slot.count);
    if (moved <= 0) return { slot, cursor };
    return {
      slot: slot.count - moved > 0 ? { ...slot, count: slot.count - moved } : null,
      cursor: { ...cursor, count: cursor.count + moved },
    };
  }
  const max = (type: BlockType) => getMaxStackSize(type);
  if (button === 0) {
    if (!cursor) return slot ? { slot: null, cursor: { ...slot } } : { slot, cursor };
    if (!canPlaceIn(kind, cursor.type)) return { slot, cursor };
    if (!slot) return { slot: { ...cursor }, cursor: null };
    if (slot.type === cursor.type) {
      const moved = Math.min(max(slot.type) - slot.count, cursor.count);
      return {
        slot: { ...slot, count: slot.count + moved },
        cursor: cursor.count - moved > 0 ? { ...cursor, count: cursor.count - moved } : null,
      };
    }
    return { slot: { ...cursor }, cursor: { ...slot } };
  }
  // Rechtsklick
  if (!cursor) {
    if (!slot) return { slot, cursor };
    const take = Math.ceil(slot.count / 2);
    return {
      slot: slot.count - take > 0 ? { ...slot, count: slot.count - take } : null,
      cursor: { type: slot.type, count: take },
    };
  }
  if (!canPlaceIn(kind, cursor.type)) return { slot, cursor };
  if (!slot) {
    return {
      slot: { type: cursor.type, count: 1 },
      cursor: cursor.count > 1 ? { ...cursor, count: cursor.count - 1 } : null,
    };
  }
  if (slot.type === cursor.type && slot.count < max(slot.type)) {
    return {
      slot: { ...slot, count: slot.count + 1 },
      cursor: cursor.count > 1 ? { ...cursor, count: cursor.count - 1 } : null,
    };
  }
  if (slot.type !== cursor.type) return { slot: { ...cursor }, cursor: { ...slot } };
  return { slot, cursor };
}
