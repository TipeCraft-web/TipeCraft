import { BlockType } from './blocks';
import { getMaxStackSize, type InventorySlot, type ItemStack } from './inventoryModel';

/**
 * Minecraft-artige Container-Logik: Gruppen von Slots (Inventar, Rüstung, Kiste, Ofen,
 * Crafting-Gitter, …) + Cursor-Stack. Alle Funktionen sind rein (geben neuen Zustand zurück).
 */
export type Groups = Record<string, InventorySlot[]>;

export interface GroupDef {
  /** nur entnehmbar (Crafting-/Ofen-Ergebnis) */
  takeOnly?: boolean;
  /** darf dieses Item in diesen Slot? */
  accepts?: (type: BlockType, index: number) => boolean;
  /** maximale Stapelgröße in diesem Slot (z. B. 1 bei Rüstung) */
  maxStack?: number;
}

export interface MoveTarget { group: string; from?: number; to?: number; }

export interface Rules {
  defs: Record<string, GroupDef>;
  /** berechnet abgeleitete Slots neu (z. B. Crafting-Ergebnis) */
  recompute?: (groups: Groups) => Groups;
  /** nach Entnahme aus einer takeOnly-Gruppe (z. B. Zutaten verbrauchen) */
  onTake?: (groups: Groups, group: string, index: number, taken: ItemStack) => Groups;
  /** Ziele für Shift-Klick */
  quickMove: (group: string, index: number, stack: ItemStack, groups: Groups) => MoveTarget[];
}

export interface ContainerState { groups: Groups; cursor: InventorySlot; }

const cloneGroups = (g: Groups): Groups => {
  const out: Groups = {};
  for (const key of Object.keys(g)) out[key] = [...g[key]];
  return out;
};

export function slotMax(def: GroupDef | undefined, type: BlockType): number {
  return Math.min(def?.maxStack ?? 64, getMaxStackSize(type));
}

function canAccept(def: GroupDef | undefined, type: BlockType, index: number): boolean {
  if (def?.takeOnly) return false;
  return def?.accepts ? def.accepts(type, index) : true;
}

function finalize(rules: Rules, state: ContainerState): ContainerState {
  return rules.recompute ? { ...state, groups: rules.recompute(state.groups) } : state;
}

/** Fügt einen Stack in die Zielbereiche ein. Rückgabe: Rest. */
export function insertStack(
  groups: Groups, rules: Rules, targets: MoveTarget[], stack: ItemStack,
): { groups: Groups; rest: InventorySlot } {
  let remaining = stack.count;
  const next = cloneGroups(groups);
  for (const pass of [0, 1] as const) {
    for (const target of targets) {
      const slots = next[target.group];
      const def = rules.defs[target.group];
      if (!slots) continue;
      const from = target.from ?? 0;
      const to = target.to ?? slots.length;
      for (let i = from; i < to && remaining > 0; i++) {
        if (!canAccept(def, stack.type, i)) continue;
        const slot = slots[i];
        const max = slotMax(def, stack.type);
        if (pass === 0 && slot && slot.type === stack.type && slot.count < max) {
          const moved = Math.min(remaining, max - slot.count);
          slots[i] = { ...slot, count: slot.count + moved };
          remaining -= moved;
        } else if (pass === 1 && !slot) {
          const moved = Math.min(remaining, max);
          slots[i] = { type: stack.type, count: moved };
          remaining -= moved;
        }
      }
    }
  }
  return { groups: next, rest: remaining > 0 ? { type: stack.type, count: remaining } : null };
}

/** Normaler Klick (links = ganzer Stack, rechts = halber / einzelner Stack). */
export function clickSlot(
  state: ContainerState, rules: Rules, group: string, index: number, button: 0 | 2, shift: boolean,
): ContainerState {
  const def = rules.defs[group];
  const slots = state.groups[group];
  if (!slots || index < 0 || index >= slots.length) return state;
  const slot = slots[index];
  const cursor = state.cursor;

  // ── Ergebnis-Slots ──
  if (def?.takeOnly) {
    if (!slot) return state;
    if (shift) {
      let current = state;
      for (let guard = 0; guard < 64; guard++) {
        const out = current.groups[group][index];
        if (!out) break;
        const targets = rules.quickMove(group, index, out, current.groups);
        const inserted = insertStack(current.groups, rules, targets, out);
        if (inserted.rest) break; // passt nicht komplett → nicht herstellen
        let groups = inserted.groups;
        groups[group] = [...groups[group]]; groups[group][index] = null;
        if (rules.onTake) groups = rules.onTake(groups, group, index, out);
        current = finalize(rules, { groups, cursor: current.cursor });
      }
      return current;
    }
    const max = getMaxStackSize(slot.type);
    if (cursor && (cursor.type !== slot.type || cursor.count + slot.count > max)) return state;
    let groups = cloneGroups(state.groups);
    groups[group][index] = null;
    if (rules.onTake) groups = rules.onTake(groups, group, index, slot);
    const nextCursor = cursor ? { ...cursor, count: cursor.count + slot.count } : { ...slot };
    return finalize(rules, { groups, cursor: nextCursor });
  }

  // ── Shift-Klick ──
  if (shift && slot) {
    const targets = rules.quickMove(group, index, slot, state.groups);
    const without = cloneGroups(state.groups);
    without[group][index] = null;
    const inserted = insertStack(without, rules, targets, slot);
    inserted.groups[group][index] = inserted.rest;
    return finalize(rules, { groups: inserted.groups, cursor });
  }

  const groups = cloneGroups(state.groups);
  const target = groups[group];
  let nextCursor: InventorySlot = cursor;

  if (button === 0) {
    if (!cursor) {
      if (!slot) return state;
      nextCursor = { ...slot }; target[index] = null;
    } else if (canAccept(def, cursor.type, index)) {
      const max = slotMax(def, cursor.type);
      if (!slot) {
        const put = Math.min(max, cursor.count);
        target[index] = { type: cursor.type, count: put };
        nextCursor = cursor.count - put > 0 ? { ...cursor, count: cursor.count - put } : null;
      } else if (slot.type === cursor.type) {
        const moved = Math.min(max - slot.count, cursor.count);
        if (moved <= 0) return state;
        target[index] = { ...slot, count: slot.count + moved };
        nextCursor = cursor.count - moved > 0 ? { ...cursor, count: cursor.count - moved } : null;
      } else if (cursor.count <= max) {
        target[index] = { ...cursor }; nextCursor = { ...slot };
      } else return state;
    } else return state;
  } else {
    if (!cursor) {
      if (!slot) return state;
      const take = Math.ceil(slot.count / 2);
      nextCursor = { type: slot.type, count: take };
      target[index] = slot.count - take > 0 ? { ...slot, count: slot.count - take } : null;
    } else if (canAccept(def, cursor.type, index)) {
      const max = slotMax(def, cursor.type);
      if (!slot) {
        target[index] = { type: cursor.type, count: 1 };
        nextCursor = cursor.count > 1 ? { ...cursor, count: cursor.count - 1 } : null;
      } else if (slot.type === cursor.type && slot.count < max) {
        target[index] = { ...slot, count: slot.count + 1 };
        nextCursor = cursor.count > 1 ? { ...cursor, count: cursor.count - 1 } : null;
      } else if (slot.type !== cursor.type && cursor.count <= max) {
        target[index] = { ...cursor }; nextCursor = { ...slot };
      } else return state;
    } else return state;
  }
  return finalize(rules, { groups, cursor: nextCursor });
}

/** Drag-Verteilung: links = gleichmäßig aufteilen, rechts = je 1 Item. */
export function distribute(
  state: ContainerState, rules: Rules, keys: { group: string; index: number }[], button: 0 | 2,
): ContainerState {
  const cursor = state.cursor;
  if (!cursor || keys.length === 0) return state;
  const groups = cloneGroups(state.groups);
  let remaining = cursor.count;
  const per = button === 2 ? 1 : Math.max(1, Math.floor(cursor.count / keys.length));
  for (const { group, index } of keys) {
    if (remaining <= 0) break;
    const def = rules.defs[group];
    const slot = groups[group][index];
    if (!canAccept(def, cursor.type, index)) continue;
    if (slot && slot.type !== cursor.type) continue;
    const max = slotMax(def, cursor.type);
    const room = max - (slot?.count ?? 0);
    const moved = Math.min(room, per, remaining);
    if (moved <= 0) continue;
    groups[group][index] = { type: cursor.type, count: (slot?.count ?? 0) + moved };
    remaining -= moved;
  }
  return finalize(rules, {
    groups, cursor: remaining > 0 ? { ...cursor, count: remaining } : null,
  });
}

/** Doppelklick: alle gleichen Items auf den Cursor sammeln. */
export function gatherToCursor(state: ContainerState, rules: Rules): ContainerState {
  const cursor = state.cursor;
  if (!cursor) return state;
  const max = getMaxStackSize(cursor.type);
  const groups = cloneGroups(state.groups);
  let count = cursor.count;
  for (const pass of [0, 1]) {
    for (const key of Object.keys(groups)) {
      if (rules.defs[key]?.takeOnly) continue;
      const slots = groups[key];
      for (let i = 0; i < slots.length && count < max; i++) {
        const slot = slots[i];
        if (!slot || slot.type !== cursor.type) continue;
        if (pass === 0 && slot.count >= getMaxStackSize(slot.type)) continue; // erst unvollständige Stapel
        const moved = Math.min(slot.count, max - count);
        count += moved;
        slots[i] = slot.count - moved > 0 ? { ...slot, count: slot.count - moved } : null;
      }
    }
  }
  return finalize(rules, { groups, cursor: { ...cursor, count } });
}

/** Zahlentaste über einem Slot: tauscht mit dem Hotbar-Slot. */
export function swapWithHotbar(
  state: ContainerState, rules: Rules, group: string, index: number, hotbarIndex: number,
): ContainerState {
  const inv = state.groups.inv;
  if (!inv || state.cursor) return state;
  if (group === 'inv' && index === hotbarIndex) return state;
  const def = rules.defs[group];
  if (def?.takeOnly) {
    if (!state.groups[group][index] || inv[hotbarIndex]) return state;
    const taken = clickSlot({ ...state, cursor: null }, rules, group, index, 0, false);
    const groups = cloneGroups(taken.groups);
    groups.inv[hotbarIndex] = taken.cursor;
    return finalize(rules, { groups, cursor: null });
  }
  const groups = cloneGroups(state.groups);
  const a = groups[group][index];
  const b = groups.inv[hotbarIndex];
  if (a && !canAccept(def, a.type, index) && !b) return state;
  if (b && !canAccept(def, b.type, index)) return state;
  if (b && def?.maxStack && b.count > def.maxStack) return state;
  groups[group][index] = b;
  groups.inv[hotbarIndex] = a;
  return finalize(rules, { groups, cursor: null });
}

/** Cursor-Stack zurück ins Inventar (z. B. beim Schließen). */
export function returnCursor(state: ContainerState, rules: Rules, targets: MoveTarget[]): ContainerState {
  if (!state.cursor) return state;
  const inserted = insertStack(state.groups, rules, targets, state.cursor);
  return { groups: inserted.groups, cursor: inserted.rest };
}

export const INV_MAIN: MoveTarget = { group: 'inv', from: 9, to: 36 };
export const INV_HOTBAR: MoveTarget = { group: 'inv', from: 0, to: 9 };
export const INV_ALL: MoveTarget[] = [INV_MAIN, INV_HOTBAR];
