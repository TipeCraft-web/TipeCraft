import { BlockType } from './blocks';

export interface ItemStack {
  type: BlockType;
  count: number;
}

export type InventorySlot = ItemStack | null;
export type ArmorSlots = [InventorySlot, InventorySlot, InventorySlot, InventorySlot];
export const INVENTORY_SLOT_COUNT = 36;

const UNSTACKABLE_ITEMS = new Set<BlockType>([
  BlockType.WOODEN_PICKAXE, BlockType.STONE_PICKAXE, BlockType.IRON_PICKAXE, BlockType.DIAMOND_PICKAXE,
  BlockType.WOODEN_SWORD, BlockType.STONE_SWORD, BlockType.IRON_SWORD, BlockType.DIAMOND_SWORD,
  BlockType.WOODEN_AXE, BlockType.STONE_AXE, BlockType.IRON_AXE, BlockType.DIAMOND_AXE,
  BlockType.WOODEN_SHOVEL, BlockType.STONE_SHOVEL, BlockType.IRON_SHOVEL, BlockType.DIAMOND_SHOVEL,
  BlockType.SHIELD, BlockType.BOW,
  BlockType.LEATHER_HELMET, BlockType.LEATHER_CHESTPLATE, BlockType.LEATHER_LEGGINGS, BlockType.LEATHER_BOOTS,
  BlockType.IRON_HELMET, BlockType.IRON_CHESTPLATE, BlockType.IRON_LEGGINGS, BlockType.IRON_BOOTS,
  BlockType.DIAMOND_HELMET, BlockType.DIAMOND_CHESTPLATE, BlockType.DIAMOND_LEGGINGS, BlockType.DIAMOND_BOOTS,
]);

export function getMaxStackSize(type: BlockType): number {
  return UNSTACKABLE_ITEMS.has(type) ? 1 : 64;
}

export function createEmptyInventory(): InventorySlot[] {
  return Array(INVENTORY_SLOT_COUNT).fill(null);
}

export function createEmptyArmor(): ArmorSlots {
  return [null, null, null, null];
}

export function isValidItemType(type: number): type is BlockType {
  return Number.isInteger(type) && type > BlockType.AIR && typeof BlockType[type] === 'string';
}

export function getArmorSlot(type: BlockType): number | null {
  if ([BlockType.LEATHER_HELMET, BlockType.IRON_HELMET, BlockType.DIAMOND_HELMET].includes(type)) return 0;
  if ([BlockType.LEATHER_CHESTPLATE, BlockType.IRON_CHESTPLATE, BlockType.DIAMOND_CHESTPLATE].includes(type)) return 1;
  if ([BlockType.LEATHER_LEGGINGS, BlockType.IRON_LEGGINGS, BlockType.DIAMOND_LEGGINGS].includes(type)) return 2;
  if ([BlockType.LEATHER_BOOTS, BlockType.IRON_BOOTS, BlockType.DIAMOND_BOOTS].includes(type)) return 3;
  return null;
}

export function isArmorAllowed(slot: number, stack: InventorySlot): boolean {
  return stack === null || (stack.count === 1 && getArmorSlot(stack.type) === slot);
}

export function countInventory(slots: readonly InventorySlot[]): Record<number, number> {
  const counts: Record<number, number> = {};
  for (const stack of slots) {
    if (stack) counts[stack.type] = (counts[stack.type] ?? 0) + stack.count;
  }
  return counts;
}

export function createInventoryFromLegacy(
  hotbar: readonly number[],
  counts: Record<number, number>,
  mode: 'CREATIVE' | 'SURVIVAL',
): InventorySlot[] {
  const slots = createEmptyInventory();
  const remaining = { ...counts };
  for (let index = 0; index < 9; index++) {
    const type = hotbar[index] ?? BlockType.AIR;
    if (!isValidItemType(type)) continue;
    const count = mode === 'CREATIVE'
      ? getMaxStackSize(type)
      : Math.min(getMaxStackSize(type), remaining[type] ?? 0);
    if (count < 1) continue;
    slots[index] = { type, count };
    if (mode === 'SURVIVAL') remaining[type] = Math.max(0, (remaining[type] ?? 0) - count);
  }

  for (const [rawType, rawCount] of Object.entries(remaining)) {
    const type = Number(rawType);
    let count = Math.max(0, Math.floor(rawCount));
    if (!isValidItemType(type) || count === 0) continue;
    while (count > 0) {
      const emptyIndex = slots.findIndex((slot, index) => index >= 9 && slot === null);
      if (emptyIndex < 0) break;
      const amount = Math.min(getMaxStackSize(type), count);
      slots[emptyIndex] = { type, count: amount };
      count -= amount;
    }
  }
  return slots;
}

export function addItems(
  slots: readonly InventorySlot[],
  type: BlockType,
  amount: number,
): { slots: InventorySlot[]; remainder: number } {
  const next = [...slots];
  const maxStack = getMaxStackSize(type);
  let remainder = Math.max(0, Math.floor(amount));
  for (let index = 0; index < next.length && remainder > 0; index++) {
    const stack = next[index];
    if (!stack || stack.type !== type || stack.count >= maxStack) continue;
    const moved = Math.min(remainder, maxStack - stack.count);
    next[index] = { ...stack, count: stack.count + moved };
    remainder -= moved;
  }
  for (let index = 0; index < next.length && remainder > 0; index++) {
    if (next[index] !== null) continue;
    const moved = Math.min(remainder, maxStack);
    next[index] = { type, count: moved };
    remainder -= moved;
  }
  return { slots: next, remainder };
}

export function removeItems(
  slots: readonly InventorySlot[],
  type: BlockType,
  amount: number,
  preferredSlot?: number,
): InventorySlot[] | null {
  const next = [...slots];
  let remaining = Math.max(0, Math.floor(amount));
  const order = preferredSlot === undefined
    ? next.map((_, index) => index)
    : [preferredSlot, ...next.map((_, index) => index).filter(index => index !== preferredSlot)];
  for (const index of order) {
    const stack = next[index];
    if (!stack || stack.type !== type) continue;
    const moved = Math.min(remaining, stack.count);
    remaining -= moved;
    next[index] = stack.count === moved ? null : { ...stack, count: stack.count - moved };
    if (remaining === 0) return next;
  }
  return null;
}

export function reconcileInventoryCounts(
  slots: readonly InventorySlot[],
  counts: Record<number, number>,
): InventorySlot[] {
  const next = createEmptyInventory();
  const remaining = { ...counts };
  for (let index = 0; index < slots.length && index < INVENTORY_SLOT_COUNT; index++) {
    const stack = slots[index];
    if (!stack) continue;
    const count = Math.min(stack.count, remaining[stack.type] ?? 0, getMaxStackSize(stack.type));
    if (count > 0) {
      next[index] = { type: stack.type, count };
      remaining[stack.type] = (remaining[stack.type] ?? 0) - count;
    }
  }
  for (const [rawType, rawCount] of Object.entries(remaining)) {
    const type = Number(rawType);
    if (!isValidItemType(type) || rawCount <= 0) continue;
    const added = addItems(next, type, rawCount);
    for (let index = 0; index < INVENTORY_SLOT_COUNT; index++) next[index] = added.slots[index] ?? null;
  }
  return next;
}

export function getArmorPoints(armor: readonly InventorySlot[]): number {
  const points: Record<number, number> = {
    [BlockType.LEATHER_HELMET]: 1,
    [BlockType.LEATHER_CHESTPLATE]: 3,
    [BlockType.LEATHER_LEGGINGS]: 2,
    [BlockType.LEATHER_BOOTS]: 1,
    [BlockType.IRON_HELMET]: 2,
    [BlockType.IRON_CHESTPLATE]: 6,
    [BlockType.IRON_LEGGINGS]: 5,
    [BlockType.IRON_BOOTS]: 2,
    [BlockType.DIAMOND_HELMET]: 3,
    [BlockType.DIAMOND_CHESTPLATE]: 8,
    [BlockType.DIAMOND_LEGGINGS]: 6,
    [BlockType.DIAMOND_BOOTS]: 3,
  };
  return armor.reduce((total, stack) => total + (stack ? points[stack.type] ?? 0 : 0), 0);
}

export function reduceDamageByArmor(damage: number, armorPoints: number): number {
  return Math.max(1, Math.ceil(damage * (1 - Math.min(0.8, armorPoints * 0.04))));
}

