import { BlockType as B } from './blocks';

export interface CraftOutput {
  type: B;
  count: number;
  consume: { type: B; count: number }[];
}

/** Eine Zutat = Liste akzeptierter Items (z. B. alle Bretter). */
export type Ingredient = readonly B[];

export type RecipeCategory = 'building' | 'tools' | 'combat' | 'food' | 'misc';

export const RECIPE_CATEGORIES: { key: RecipeCategory; label: string }[] = [
  { key: 'building', label: 'Bauen' },
  { key: 'tools', label: 'Werkzeuge' },
  { key: 'combat', label: 'Kampf' },
  { key: 'food', label: 'Essen' },
  { key: 'misc', label: 'Sonstiges' },
];

export interface Recipe {
  id: string;
  result: B;
  count: number;
  category: RecipeCategory;
  shaped?: { pattern: string[]; keys: Record<string, Ingredient> };
  shapeless?: Ingredient[];
  /** braucht die 3×3-Werkbank? */
  needsTable: boolean;
}

// ───────────── Zutaten-Gruppen ─────────────
const LOGS: Ingredient = [
  B.WOOD, B.OAK_LOG, B.BIRCH_LOG, B.SPRUCE_LOG, B.DARK_OAK_LOG, B.JUNGLE_LOG,
  B.ACACIA_LOG, B.STRIPPED_OAK_LOG, B.BAMBOO_BLOCK, B.WARPED_STEM, B.CRIMSON_STEM,
];
const PLANKS: Ingredient = [
  B.PLANKS, B.BIRCH_PLANKS, B.SPRUCE_PLANKS, B.DARK_OAK_PLANKS, B.JUNGLE_PLANKS,
  B.ACACIA_PLANKS, B.BAMBOO_PLANKS, B.WARPED_PLANKS, B.CRIMSON_PLANKS,
];
const STICK: Ingredient = [B.STICK];
const STONE_MAT: Ingredient = [B.COBBLESTONE, B.COBBLED_DEEPSLATE, B.BLACKSTONE, B.STONE];
const COBBLE: Ingredient = [B.COBBLESTONE, B.STONE, B.COBBLED_DEEPSLATE];
const IRON: Ingredient = [B.IRON_INGOT];
const DIAMOND: Ingredient = [B.DIAMOND];
const one = (t: B): Ingredient => [t];

const LOG_PLANKS: [B, B][] = [
  [B.WOOD, B.PLANKS], [B.OAK_LOG, B.PLANKS], [B.STRIPPED_OAK_LOG, B.PLANKS],
  [B.BIRCH_LOG, B.BIRCH_PLANKS], [B.SPRUCE_LOG, B.SPRUCE_PLANKS],
  [B.DARK_OAK_LOG, B.DARK_OAK_PLANKS], [B.JUNGLE_LOG, B.JUNGLE_PLANKS],
  [B.ACACIA_LOG, B.ACACIA_PLANKS], [B.BAMBOO_BLOCK, B.BAMBOO_PLANKS],
  [B.WARPED_STEM, B.WARPED_PLANKS], [B.CRIMSON_STEM, B.CRIMSON_PLANKS],
];

export const RECIPES: Recipe[] = [];

function shaped(
  id: string, result: B, count: number, category: RecipeCategory,
  pattern: string[], keys: Record<string, Ingredient>,
): void {
  const w = Math.max(...pattern.map(row => row.length));
  RECIPES.push({
    id, result, count, category,
    shaped: { pattern: pattern.map(row => row.padEnd(w, ' ')), keys },
    needsTable: pattern.length > 2 || w > 2,
  });
}
function shapeless(
  id: string, result: B, count: number, category: RecipeCategory, ingredients: Ingredient[],
): void {
  RECIPES.push({ id, result, count, category, shapeless: ingredients, needsTable: ingredients.length > 4 });
}

// ───────────── Holz & Grundlagen ─────────────
for (const [log, planks] of LOG_PLANKS) shapeless(`planks_${log}`, planks, 4, 'building', [one(log)]);
shaped('sticks', B.STICK, 4, 'misc', ['P', 'P'], { P: PLANKS });
shaped('bamboo_sticks', B.STICK, 1, 'misc', ['A', 'A'], { A: one(B.BAMBOO_BLOCK) });
shaped('crafting_table', B.CRAFTING_TABLE, 1, 'building', ['PP', 'PP'], { P: PLANKS });
shaped('chest', B.CHEST, 1, 'building', ['PPP', 'P P', 'PPP'], { P: PLANKS });
shaped('furnace', B.FURNACE, 1, 'building', ['CCC', 'C C', 'CCC'], { C: COBBLE });
shaped('anvil', B.ANVIL, 1, 'building', ['BBB', ' I ', 'III'], { B: one(B.IRON_BLOCK), I: IRON });
shaped('torch', B.TORCH, 4, 'building', ['C', 'S'], { C: one(B.COAL), S: one(B.STICK) });
shaped('stone_slab', B.STONE_SLAB, 6, 'building', ['SSS'], { S: one(B.STONE) });
shaped('lantern', B.LANTERN, 1, 'building', ['III', 'ICI', 'III'], { I: IRON, C: one(B.COAL) });

// ───────────── Werkzeuge (Holz / Stein / Eisen / Diamant) ─────────────
const TOOL_MATERIALS: [string, Ingredient, B, B, B, B][] = [
  ['wood', PLANKS, B.WOODEN_PICKAXE, B.WOODEN_AXE, B.WOODEN_SHOVEL, B.WOODEN_SWORD],
  ['stone', STONE_MAT, B.STONE_PICKAXE, B.STONE_AXE, B.STONE_SHOVEL, B.STONE_SWORD],
  ['iron', IRON, B.IRON_PICKAXE, B.IRON_AXE, B.IRON_SHOVEL, B.IRON_SWORD],
  ['diamond', DIAMOND, B.DIAMOND_PICKAXE, B.DIAMOND_AXE, B.DIAMOND_SHOVEL, B.DIAMOND_SWORD],
];
for (const [name, mat, pick, axe, shovel, sword] of TOOL_MATERIALS) {
  shaped(`${name}_pickaxe`, pick, 1, 'tools', ['MMM', ' S ', ' S '], { M: mat, S: STICK });
  shaped(`${name}_axe`, axe, 1, 'tools', ['MM', 'MS', ' S'], { M: mat, S: STICK });
  shaped(`${name}_shovel`, shovel, 1, 'tools', ['M', 'S', 'S'], { M: mat, S: STICK });
  shaped(`${name}_sword`, sword, 1, 'combat', ['M', 'M', 'S'], { M: mat, S: STICK });
}

// ───────────── Kampf & Rüstung ─────────────
shaped('bow', B.BOW, 1, 'combat', [' MS', 'M S', ' MS'], { M: STICK, S: one(B.STRING) });
shaped('arrow', B.ARROW, 4, 'combat', ['B', 'S', 'W'], { B: one(B.BONE), S: STICK, W: one(B.STRING) });
shaped('shield', B.SHIELD, 1, 'combat', ['PIP', 'PPP', ' P '], { P: PLANKS, I: IRON });
const ARMOR_SETS: [string, Ingredient, B[]][] = [
  ['leather', one(B.LEATHER), [B.LEATHER_HELMET, B.LEATHER_CHESTPLATE, B.LEATHER_LEGGINGS, B.LEATHER_BOOTS]],
  ['iron', IRON, [B.IRON_HELMET, B.IRON_CHESTPLATE, B.IRON_LEGGINGS, B.IRON_BOOTS]],
  ['diamond', DIAMOND, [B.DIAMOND_HELMET, B.DIAMOND_CHESTPLATE, B.DIAMOND_LEGGINGS, B.DIAMOND_BOOTS]],
];
const ARMOR_PATTERNS = [['MMM', 'M M'], ['M M', 'MMM', 'MMM'], ['MMM', 'M M', 'M M'], ['M M', 'M M']];
for (const [name, mat, pieces] of ARMOR_SETS) {
  pieces.forEach((piece, i) => shaped(`${name}_armor_${i}`, piece, 1, 'combat', ARMOR_PATTERNS[i], { M: mat }));
}

// ───────────── Kompaktblöcke ─────────────
const COMPACT: [string, B, B, 'misc'][] = [
  ['iron', B.IRON_INGOT, B.IRON_BLOCK, 'misc'],
  ['diamond', B.DIAMOND, B.DIAMOND_BLOCK, 'misc'],
  ['coal', B.COAL, B.COAL_BLOCK, 'misc'],
];
for (const [name, item, block] of COMPACT) {
  shaped(`${name}_block`, block, 1, 'building', ['MMM', 'MMM', 'MMM'], { M: one(item) });
  shapeless(`${name}_from_block`, item, 9, 'misc', [one(block)]);
}
shaped('hay_bale', B.HAY_BALE, 1, 'building', ['WWW', 'WWW', 'WWW'], { W: one(B.WHEAT) });
shapeless('wheat_from_hay', B.WHEAT, 9, 'food', [one(B.HAY_BALE)]);
shaped('packed_ice', B.PACKED_ICE, 1, 'building', ['III', 'III', 'III'], { I: one(B.ICE) });
shaped('blue_ice', B.BLUE_ICE, 1, 'building', ['III', 'III', 'III'], { I: one(B.PACKED_ICE) });
shaped('ice', B.ICE, 1, 'building', ['SS', 'SS'], { S: one(B.SNOW_BLOCK) });

// ───────────── Essen ─────────────
shaped('bread', B.BREAD, 1, 'food', ['WWW'], { W: one(B.WHEAT) });

// ───────────── Stein & Bauelemente ─────────────
shaped('stone_bricks', B.STONE_BRICKS, 4, 'building', ['SS', 'SS'], { S: one(B.STONE) });
shaped('chiseled_stone', B.CHISELED_STONE_BRICKS, 1, 'building', ['B', 'B'], { B: one(B.STONE_BRICKS) });
shapeless('mossy_bricks', B.MOSSY_STONE_BRICKS, 1, 'building', [one(B.STONE_BRICKS), one(B.MOSS_BLOCK)]);
shapeless('mossy_cobble', B.MOSSY_COBBLESTONE, 1, 'building', [one(B.COBBLESTONE), one(B.MOSS_BLOCK)]);
shaped('polished_granite', B.POLISHED_GRANITE, 4, 'building', ['GG', 'GG'], { G: one(B.GRANITE) });
shaped('polished_diorite', B.POLISHED_DIORITE, 4, 'building', ['GG', 'GG'], { G: one(B.DIORITE) });
shaped('polished_andesite', B.POLISHED_ANDESITE, 4, 'building', ['GG', 'GG'], { G: one(B.ANDESITE) });
shapeless('andesite', B.ANDESITE, 2, 'building', [one(B.DIORITE), one(B.COBBLESTONE)]);
shaped('sandstone', B.SANDSTONE, 1, 'building', ['SS', 'SS'], { S: one(B.SAND) });
shaped('red_sandstone', B.RED_SANDSTONE, 1, 'building', ['SS', 'SS'], { S: one(B.RED_SAND) });
shaped('chiseled_sandstone', B.SANDSTONE_CHISELED, 1, 'building', ['S', 'S'], { S: one(B.SANDSTONE) });
shaped('deepslate_bricks', B.DEEPSLATE_BRICKS, 4, 'building', ['SS', 'SS'], { S: [B.DEEPSLATE, B.COBBLED_DEEPSLATE] });
shaped('deepslate_tiles', B.DEEPSLATE_TILES, 4, 'building', ['SS', 'SS'], { S: one(B.DEEPSLATE_BRICKS) });
shaped('chiseled_deepslate', B.CHISELED_DEEPSLATE, 1, 'building', ['S', 'S'], { S: one(B.COBBLED_DEEPSLATE) });
shaped('polished_tuff', B.POLISHED_TUFF, 4, 'building', ['TT', 'TT'], { T: one(B.TUFF) });
shaped('tuff_bricks', B.TUFF_BRICKS, 4, 'building', ['TT', 'TT'], { T: one(B.POLISHED_TUFF) });
shaped('cobble_wall', B.COBBLE_WALL, 6, 'building', ['CCC', 'CCC'], { C: one(B.COBBLESTONE) });
shaped('fence', B.OAK_FENCE_BLOCK, 3, 'building', ['PSP', 'PSP'], { P: PLANKS, S: STICK });
shaped('iron_bars', B.IRON_BARS, 16, 'building', ['III', 'III'], { I: IRON });
shaped('quartz_block', B.QUARTZ_BLOCK, 1, 'building', ['QQ', 'QQ'], { Q: one(B.SMOOTH_QUARTZ) });
shaped('chiseled_quartz', B.CHISELED_QUARTZ, 1, 'building', ['Q', 'Q'], { Q: one(B.QUARTZ_BLOCK) });
shaped('end_stone_bricks', B.END_STONE_BRICKS, 4, 'building', ['EE', 'EE'], { E: one(B.END_STONE) });
shaped('wool', B.WHITE_WOOL, 1, 'building', ['SS', 'SS'], { S: one(B.STRING) });
shaped('jack_lantern', B.JACK_O_LANTERN, 1, 'building', ['P', 'C'], { P: one(B.PUMPKIN), C: one(B.COAL) });

// ───────────── Abgleich ─────────────
const gridSizeOf = (grid: readonly B[]) => (grid.length >= 9 ? 3 : 2);

function matchShapedAt(
  grid: readonly B[], size: number, recipe: Recipe, mirror: boolean,
): boolean {
  const pattern = recipe.shaped!.pattern;
  const patH = pattern.length, patW = pattern[0].length;
  if (patH > size || patW > size) return false;
  for (let oy = 0; oy <= size - patH; oy++) {
    for (let ox = 0; ox <= size - patW; ox++) {
      let ok = true;
      for (let gy = 0; gy < size && ok; gy++) {
        for (let gx = 0; gx < size && ok; gx++) {
          const cell = grid[gy * size + gx] ?? B.AIR;
          const inside = gy >= oy && gy < oy + patH && gx >= ox && gx < ox + patW;
          if (!inside) { if (cell !== B.AIR) ok = false; continue; }
          const px = mirror ? patW - 1 - (gx - ox) : gx - ox;
          const ch = pattern[gy - oy][px];
          if (ch === ' ') { if (cell !== B.AIR) ok = false; }
          else {
            const options = recipe.shaped!.keys[ch];
            if (!options || cell === B.AIR || !options.includes(cell)) ok = false;
          }
        }
      }
      if (ok) return true;
    }
  }
  return false;
}

function matchShapeless(grid: readonly B[], recipe: Recipe): boolean {
  const filled = grid.filter(t => t !== B.AIR);
  const wanted = recipe.shapeless!;
  if (filled.length !== wanted.length) return false;
  const used = new Array(wanted.length).fill(false);
  const assign = (i: number): boolean => {
    if (i === filled.length) return true;
    for (let j = 0; j < wanted.length; j++) {
      if (used[j] || !wanted[j].includes(filled[i])) continue;
      used[j] = true;
      if (assign(i + 1)) return true;
      used[j] = false;
    }
    return false;
  };
  return assign(0);
}

/** Findet das passende Rezept zu einem 2×2- oder 3×3-Gitter (nur Item-Typen). */
export function findRecipe(grid: readonly B[]): Recipe | null {
  const size = gridSizeOf(grid);
  if (!grid.some(t => t !== B.AIR)) return null;
  for (const recipe of RECIPES) {
    if (recipe.needsTable && size < 3) continue;
    if (recipe.shapeless ? matchShapeless(grid, recipe)
      : matchShapedAt(grid, size, recipe, false) || matchShapedAt(grid, size, recipe, true)) {
      return recipe;
    }
  }
  return null;
}

/** Kompatible Schnittstelle zum alten Code. */
export function getCraftOutput(grid: B[]): CraftOutput | null {
  const recipe = findRecipe(grid);
  if (!recipe) return null;
  const map = new Map<B, number>();
  for (const t of grid) if (t !== B.AIR) map.set(t, (map.get(t) ?? 0) + 1);
  return { type: recipe.result, count: recipe.count, consume: [...map].map(([type, count]) => ({ type, count })) };
}

// ───────────── Rezeptbuch-Hilfen ─────────────
export interface IngredientNeed { options: Ingredient; count: number; }

/** Zutaten eines Rezepts, zusammengefasst (gleiche Zutatengruppe = ein Eintrag). */
export function recipeNeeds(recipe: Recipe): IngredientNeed[] {
  const out: IngredientNeed[] = [];
  const add = (options: Ingredient) => {
    const hit = out.find(n => n.options === options || (n.options.length === options.length && n.options.every((t, i) => t === options[i])));
    if (hit) hit.count++; else out.push({ options, count: 1 });
  };
  if (recipe.shaped) {
    for (const row of recipe.shaped.pattern) for (const ch of row) if (ch !== ' ') add(recipe.shaped.keys[ch]);
  } else recipe.shapeless!.forEach(add);
  return out;
}

/** Wählt für jede Zutat ein konkretes Item aus den Vorräten (bevorzugt den größten Vorrat). */
function pickTypes(needs: IngredientNeed[], counts: Record<number, number>): B[] | null {
  const remaining = { ...counts };
  const picks: B[] = [];
  for (const need of needs) {
    const best = [...need.options]
      .filter(t => (remaining[t] ?? 0) >= need.count)
      .sort((a, b) => (remaining[b] ?? 0) - (remaining[a] ?? 0))[0];
    if (best === undefined) return null;
    remaining[best] -= need.count;
    picks.push(best);
  }
  return picks;
}

export function canCraftRecipe(recipe: Recipe, counts: Record<number, number>, gridSize: number): boolean {
  if (recipe.needsTable && gridSize < 3) return false;
  return pickTypes(recipeNeeds(recipe), counts) !== null;
}

/** Baut ein Gitter (Item-Typen) für das Rezept aus den vorhandenen Vorräten. */
export function planGrid(recipe: Recipe, counts: Record<number, number>, gridSize: number): B[] | null {
  if (recipe.needsTable && gridSize < 3) return null;
  const needs = recipeNeeds(recipe);
  const picks = pickTypes(needs, counts);
  if (!picks) return null;
  const grid: B[] = Array(gridSize * gridSize).fill(B.AIR);
  const typeFor = (options: Ingredient) => {
    const idx = needs.findIndex(n => n.options === options || (n.options.length === options.length && n.options.every((t, i) => t === options[i])));
    return picks[idx];
  };
  if (recipe.shaped) {
    recipe.shaped.pattern.forEach((row, y) => {
      [...row].forEach((ch, x) => {
        if (ch !== ' ') grid[y * gridSize + x] = typeFor(recipe.shaped!.keys[ch]);
      });
    });
  } else {
    recipe.shapeless!.forEach((options, i) => { grid[i] = typeFor(options); });
  }
  return grid;
}
