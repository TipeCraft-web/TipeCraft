/**
 * Regeln und Aktionen aller Fenster (Inventar, Werkbank, Ofen, Truhe).
 * Reine Funktionen ohne React/DOM: der Server rechnet damit, der Client sagt damit voraus.
 */
import { BlockType } from '../blocks';
import {
  INV_ALL, INV_HOTBAR, INV_MAIN, clickSlot, distribute, gatherToCursor, insertStack, swapWithHotbar,
  type ContainerState, type GroupDef, type Groups, type MoveTarget, type Rules,
} from '../containerEngine';
import { RECIPES, findRecipe, planGrid, type Recipe } from '../craftingRecipes';
import { FUEL_SECONDS, SMELT_RECIPES } from '../furnaceModel';
import {
  countInventory, getArmorSlot, getMaxStackSize, isValidItemType, type InventorySlot,
} from '../inventoryModel';
import type { ContainerAction, GameMode, WindowKind } from './protocol';

export const CHEST_SLOT_COUNT = 27;

/** Gruppen-Regeln für ein Crafting-Gitter ('craft') mit Ergebnis-Slot ('craftOut'). */
export function craftingParts(): {
  defs: Record<string, GroupDef>;
  recompute: (g: Groups) => Groups;
  onTake: (g: Groups, group: string) => Groups;
} {
  return {
    defs: { craft: {}, craftOut: { takeOnly: true } },
    recompute: g => {
      const grid = (g.craft ?? []).map(s => s?.type ?? BlockType.AIR);
      const recipe = findRecipe(grid);
      return { ...g, craftOut: [recipe ? { type: recipe.result, count: recipe.count } : null] };
    },
    onTake: (g, group) => {
      if (group !== 'craftOut') return g;
      const craft = (g.craft ?? []).map<InventorySlot>(s =>
        s ? (s.count > 1 ? { ...s, count: s.count - 1 } : null) : null);
      return { ...g, craft };
    },
  };
}

/** Rezeptbuch-Klick: Gitter leeren und mit Zutaten aus dem Inventar füllen. */
export function fillRecipe(
  state: ContainerState, rules: Rules, recipe: Recipe, gridSize: number,
): ContainerState {
  let groups: Groups = { ...state.groups, craft: [...state.groups.craft], inv: [...state.groups.inv] };
  for (let i = 0; i < groups.craft.length; i++) {
    const stack = groups.craft[i];
    if (!stack) continue;
    const inserted = insertStack(groups, rules, INV_ALL, stack);
    if (inserted.rest) return state; // Inventar voll
    groups = { ...inserted.groups, craft: [...inserted.groups.craft] };
    groups.craft[i] = null;
  }
  const grid = planGrid(recipe, countInventory(groups.inv), gridSize);
  if (!grid) return { ...state, groups: rules.recompute ? rules.recompute(groups) : groups };
  const inv = [...groups.inv];
  const craft = Array<InventorySlot>(gridSize * gridSize).fill(null);
  grid.forEach((type, i) => {
    if (type === BlockType.AIR) return;
    const idx = inv.findIndex(s => s && s.type === type);
    if (idx < 0) return;
    const s = inv[idx]!;
    inv[idx] = s.count > 1 ? { ...s, count: s.count - 1 } : null;
    craft[i] = { type, count: 1 };
  });
  groups = { ...groups, inv, craft };
  return { ...state, groups: rules.recompute ? rules.recompute(groups) : groups };
}

// ── Regeln je Fenster ───────────────────────────────────────────────────────
const armorTarget = (stack: NonNullable<InventorySlot>, groups: Groups): MoveTarget[] | null => {
  const slot = getArmorSlot(stack.type);
  if (slot === null || groups.armor[slot]) return null;
  return [{ group: 'armor', from: slot, to: slot + 1 }];
};

function inventoryRules(): Rules {
  const craft = craftingParts();
  return {
    defs: {
      ...craft.defs,
      armor: { maxStack: 1, accepts: (t, i) => getArmorSlot(t) === i },
      offhand: {},
    },
    recompute: craft.recompute,
    onTake: craft.onTake,
    quickMove: (group, index, stack, groups) => {
      if (group === 'inv') {
        const armor = armorTarget(stack, groups);
        if (armor) return armor;
        return index < 9 ? [INV_MAIN] : [INV_HOTBAR];
      }
      return INV_ALL;
    },
  };
}

function craftingTableRules(): Rules {
  const craft = craftingParts();
  return {
    defs: craft.defs,
    recompute: craft.recompute,
    onTake: craft.onTake,
    quickMove: (group, index) => (group === 'inv' ? [index < 9 ? INV_MAIN : INV_HOTBAR] : INV_ALL),
  };
}

function furnaceRules(): Rules {
  return {
    defs: {
      input: {},
      fuel: { accepts: t => FUEL_SECONDS.has(t) },
      output: { takeOnly: true },
    },
    quickMove: (group, index, stack) => {
      if (group !== 'inv') return INV_ALL;
      if (SMELT_RECIPES.has(stack.type)) return [{ group: 'input' }];
      if (FUEL_SECONDS.has(stack.type)) return [{ group: 'fuel' }];
      return index < 9 ? [INV_MAIN] : [INV_HOTBAR];
    },
  };
}

function chestRules(): Rules {
  return {
    defs: { chest: {} },
    quickMove: group => (group === 'inv' ? [{ group: 'chest' }] : [INV_MAIN, INV_HOTBAR]),
  };
}

const RULES: Record<WindowKind, Rules> = {
  inventory: inventoryRules(),
  crafting: craftingTableRules(),
  furnace: furnaceRules(),
  chest: chestRules(),
};

export const rulesFor = (kind: WindowKind): Rules => RULES[kind];
export const gridSizeFor = (kind: WindowKind): number => (kind === 'crafting' ? 3 : 2);

/** Gruppen, die ein Fenster dieser Art haben muss (zur Prüfung eingehender Aktionen). */
export const GROUPS_OF: Record<WindowKind, readonly string[]> = {
  inventory: ['inv', 'armor', 'offhand', 'craft', 'craftOut'],
  crafting: ['inv', 'craft', 'craftOut'],
  furnace: ['inv', 'input', 'fuel', 'output'],
  chest: ['inv', 'chest'],
};

/** Gleiche Items zusammenfassen und nach Typ sortieren (Truhe). */
export function sortSlots(slots: InventorySlot[]): InventorySlot[] {
  const totals = new Map<number, number>();
  for (const s of slots) if (s) totals.set(s.type, (totals.get(s.type) ?? 0) + s.count);
  const out: InventorySlot[] = [];
  for (const type of [...totals.keys()].sort((a, b) => a - b)) {
    let left = totals.get(type)!;
    const max = getMaxStackSize(type);
    while (left > 0) { const n = Math.min(max, left); out.push({ type, count: n }); left -= n; }
  }
  while (out.length < slots.length) out.push(null);
  return out;
}

/** Prüft eine (nicht vertrauenswürdige) Aktion gegen die Gruppen des Fensters. */
export function isValidAction(action: ContainerAction, kind: WindowKind, groups: Groups): boolean {
  const allowed = GROUPS_OF[kind];
  const slotOk = (group: unknown, index: unknown): boolean =>
    typeof group === 'string' && allowed.includes(group) && Array.isArray(groups[group]) &&
    Number.isInteger(index) && (index as number) >= 0 && (index as number) < groups[group].length;
  const buttonOk = (b: unknown) => b === 0 || b === 2;
  switch (action.k) {
    case 'click': return slotOk(action.group, action.index) && buttonOk(action.button) && typeof action.shift === 'boolean';
    case 'distribute':
      return buttonOk(action.button) && Array.isArray(action.keys) && action.keys.length <= 64 &&
        action.keys.every(key => slotOk(key?.group, key?.index));
    case 'gather': return true;
    case 'swap':
      return slotOk(action.group, action.index) && Number.isInteger(action.hotbar) && action.hotbar >= 0 && action.hotbar < 9;
    case 'fill': return typeof action.recipeId === 'string' && action.recipeId.length < 64;
    case 'sort': return kind === 'chest';
    case 'creative':
      return buttonOk(action.button) && typeof action.shift === 'boolean' && isValidItemType(action.type);
    default: return false;
  }
}

/** Wendet eine Aktion an – identisch auf Client (Vorhersage) und Server (maßgeblich). */
export function applyAction(
  state: ContainerState, rules: Rules, action: ContainerAction, ctx: { mode: GameMode; gridSize: number },
): ContainerState {
  switch (action.k) {
    case 'click': return clickSlot(state, rules, action.group, action.index, action.button, action.shift);
    case 'distribute': return distribute(state, rules, action.keys, action.button);
    case 'gather': return gatherToCursor(state, rules);
    case 'swap': return swapWithHotbar(state, rules, action.group, action.index, action.hotbar);
    case 'fill': {
      const recipe = RECIPES.find(r => r.id === action.recipeId);
      if (!recipe || (recipe.needsTable && ctx.gridSize < 3) || !state.groups.craft) return state;
      return fillRecipe(state, rules, recipe, ctx.gridSize);
    }
    case 'sort':
      return state.groups.chest
        ? { ...state, groups: { ...state.groups, chest: sortSlots(state.groups.chest) } }
        : state;
    case 'creative': {
      if (ctx.mode !== 'CREATIVE') return state;
      if (state.cursor) return { ...state, cursor: null }; // Item auf die Palette = löschen
      const full = { type: action.type as BlockType, count: getMaxStackSize(action.type as BlockType) };
      if (action.shift) {
        const inserted = insertStack(state.groups, rules, INV_ALL, full);
        return { ...state, groups: inserted.groups };
      }
      return { ...state, cursor: action.button === 2 ? { type: action.type as BlockType, count: 1 } : full };
    }
    default: return state;
  }
}
