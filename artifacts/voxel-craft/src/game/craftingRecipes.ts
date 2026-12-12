import { BlockType } from './blocks';

export interface CraftOutput {
  type: BlockType;
  count: number;
  consume: { type: BlockType; count: number }[];
}

const LOG_TO_PLANKS: Partial<Record<BlockType, BlockType>> = {
  [BlockType.WOOD]: BlockType.PLANKS,
  [BlockType.OAK_LOG]: BlockType.PLANKS,
  [BlockType.BIRCH_LOG]: BlockType.BIRCH_PLANKS,
  [BlockType.SPRUCE_LOG]: BlockType.SPRUCE_PLANKS,
  [BlockType.DARK_OAK_LOG]: BlockType.DARK_OAK_PLANKS,
  [BlockType.JUNGLE_LOG]: BlockType.JUNGLE_PLANKS,
  [BlockType.ACACIA_LOG]: BlockType.ACACIA_PLANKS,
  [BlockType.BAMBOO_BLOCK]: BlockType.BAMBOO_PLANKS,
  [BlockType.WARPED_STEM]: BlockType.WARPED_PLANKS,
  [BlockType.CRIMSON_STEM]: BlockType.CRIMSON_PLANKS,
};

const PLANK_TYPES = new Set<BlockType>([
  BlockType.PLANKS, BlockType.BIRCH_PLANKS, BlockType.SPRUCE_PLANKS,
  BlockType.DARK_OAK_PLANKS, BlockType.JUNGLE_PLANKS, BlockType.ACACIA_PLANKS,
  BlockType.BAMBOO_PLANKS, BlockType.WARPED_PLANKS, BlockType.CRIMSON_PLANKS,
]);

const STONE_TOOL_MATERIALS = new Set<BlockType>([
  BlockType.COBBLESTONE,
  BlockType.COBBLED_DEEPSLATE,
  BlockType.BLACKSTONE,
  BlockType.STONE,
]);
const ARMOR_MATERIALS: Partial<Record<BlockType, IngredientMatcher>> = {
  [BlockType.LEATHER]: t => t === BlockType.LEATHER,
  [BlockType.IRON_INGOT]: t => t === BlockType.IRON_INGOT,
  [BlockType.DIAMOND]: t => t === BlockType.DIAMOND,
};

type IngredientMatcher = (type: BlockType) => boolean;

interface ShapedRecipe {
  pattern: string[];
  keys: Record<string, IngredientMatcher>;
  result: BlockType;
  count: number;
}

const isPlank: IngredientMatcher = t => PLANK_TYPES.has(t);
const isStick: IngredientMatcher = t => t === BlockType.STICK;
const isStoneMat: IngredientMatcher = t => STONE_TOOL_MATERIALS.has(t);
const isIron: IngredientMatcher = t => t === BlockType.IRON_INGOT;
const isDiamond: IngredientMatcher = t => t === BlockType.DIAMOND;
const isCobbleOrStone: IngredientMatcher = t =>
  t === BlockType.COBBLESTONE || t === BlockType.STONE || t === BlockType.COBBLED_DEEPSLATE;

const SHAPED_RECIPES: ShapedRecipe[] = [
  // Stöcke (2 Bretter senkrecht übereinander -> 4 Stöcke)
  {
    pattern: ['P', 'P'],
    keys: { P: isPlank },
    result: BlockType.STICK,
    count: 4,
  },
  // Werkbank (2x2 Bretter -> 1 Werkbank)
  {
    pattern: ['PP', 'PP'],
    keys: { P: isPlank },
    result: BlockType.CRAFTING_TABLE,
    count: 1,
  },
  // Truhe (3x3 Ring aus Brettern, Mitte frei)
  {
    pattern: ['PPP', 'P P', 'PPP'],
    keys: { P: isPlank },
    result: BlockType.CHEST,
    count: 1,
  },
  // Ofen (3x3 Ring aus Bruchstein/Stein, Mitte frei)
  {
    pattern: ['CCC', 'C C', 'CCC'],
    keys: { C: isCobbleOrStone },
    result: BlockType.FURNACE,
    count: 1,
  },
  // Spitzhacken (3 oben waagerecht + 2 Stöcke senkrecht in der Mitte)
  {
    pattern: ['PPP', ' S ', ' S '],
    keys: { P: isPlank, S: isStick },
    result: BlockType.WOODEN_PICKAXE,
    count: 1,
  },
  {
    pattern: ['CCC', ' S ', ' S '],
    keys: { C: isStoneMat, S: isStick },
    result: BlockType.STONE_PICKAXE,
    count: 1,
  },
  {
    pattern: ['III', ' S ', ' S '],
    keys: { I: isIron, S: isStick },
    result: BlockType.IRON_PICKAXE,
    count: 1,
  },
  {
    pattern: ['DDD', ' S ', ' S '],
    keys: { D: isDiamond, S: isStick },
    result: BlockType.DIAMOND_PICKAXE,
    count: 1,
  },
  {
    pattern: ['PP ', 'PS ', ' S '],
    keys: { P: isPlank },
    result: BlockType.WOODEN_AXE,
    count: 1,
  },
  {
    pattern: ['CC ', 'CS ', ' S '],
    keys: { C: isStoneMat, S: isStick },
    result: BlockType.STONE_AXE,
    count: 1,
  },
  {
    pattern: ['II ', 'IS ', ' S '],
    keys: { I: isIron, S: isStick },
    result: BlockType.IRON_AXE,
    count: 1,
  },
  {
    pattern: ['DD ', 'DS ', ' S '],
    keys: { D: isDiamond, S: isStick },
    result: BlockType.DIAMOND_AXE,
    count: 1,
  },
  {
    pattern: ['P', 'S'],
    keys: { P: isPlank, S: isStick },
    result: BlockType.WOODEN_SHOVEL,
    count: 1,
  },
  {
    pattern: ['C', 'S'],
    keys: { C: isStoneMat, S: isStick },
    result: BlockType.STONE_SHOVEL,
    count: 1,
  },
  {
    pattern: ['I', 'S'],
    keys: { I: isIron, S: isStick },
    result: BlockType.IRON_SHOVEL,
    count: 1,
  },
  {
    pattern: ['D', 'S'],
    keys: { D: isDiamond, S: isStick },
    result: BlockType.DIAMOND_SHOVEL,
    count: 1,
  },
  // Schwerter (2 Klingen senkrecht + 1 Stock darunter)
  {
    pattern: ['P', 'P', 'S'],
    keys: { P: isPlank, S: isStick },
    result: BlockType.WOODEN_SWORD,
    count: 1,
  },
  {
    pattern: ['C', 'C', 'S'],
    keys: { C: isStoneMat, S: isStick },
    result: BlockType.STONE_SWORD,
    count: 1,
  },
  {
    pattern: ['I', 'I', 'S'],
    keys: { I: isIron, S: isStick },
    result: BlockType.IRON_SWORD,
    count: 1,
  },
  {
    pattern: ['D', 'D', 'S'],
    keys: { D: isDiamond, S: isStick },
    result: BlockType.DIAMOND_SWORD,
    count: 1,
  },
  // Laterne (Eisenbarren-Ring + Kohle in der Mitte)
  {
    pattern: ['III', 'ICI', 'III'],
    keys: { I: isIron, C: t => t === BlockType.COAL },
    result: BlockType.LANTERN,
    count: 1,
  },
  // Bücherregal (3 Bretter oben & unten, 3 Bücher in der Mitte – falls vorhanden)
  // Kompakt-Blöcke (3x3 Eisen / Diamant / Kohle)
  {
    pattern: ['III', 'III', 'III'],
    keys: { I: isIron },
    result: BlockType.IRON_BLOCK,
    count: 1,
  },
  {
    pattern: ['DDD', 'DDD', 'DDD'],
    keys: { D: isDiamond },
    result: BlockType.DIAMOND_BLOCK,
    count: 1,
  },
  {
    pattern: [' WS', 'W S', ' WS'],
    keys: { W: t => t === BlockType.STRING, S: isStick },
    result: BlockType.BOW,
    count: 1,
  },
  {
    pattern: ['  B', ' S ', 'W  '],
    keys: {
      B: t => t === BlockType.BONE,
      S: isStick,
      W: t => t === BlockType.STRING,
    },
    result: BlockType.ARROW,
    count: 4,
  },
  {
    pattern: ['PIP', 'PPP', ' P '],
    keys: { P: isPlank, I: isIron },
    result: BlockType.SHIELD,
    count: 1,
  },
  {
    pattern: ['CCC', 'CCC', 'CCC'],
    keys: { C: t => t === BlockType.COAL },
    result: BlockType.COAL_BLOCK,
    count: 1,
  },
  // Sandstein & Glatter Stein / Ziegel
  {
    pattern: ['SS', 'SS'],
    keys: { S: t => t === BlockType.SAND },
    result: BlockType.SANDSTONE,
    count: 1,
  },
  {
    pattern: ['WWW'],
    keys: { W: t => t === BlockType.WHEAT },
    result: BlockType.BREAD,
    count: 1,
  },
  {
    pattern: ['SS', 'SS'],
    keys: { S: t => t === BlockType.RED_SAND },
    result: BlockType.RED_SANDSTONE,
    count: 1,
  },
  {
    pattern: ['SS', 'SS'],
    keys: { S: t => t === BlockType.STONE },
    result: BlockType.STONE_BRICKS,
    count: 4,
  },
  {
    pattern: ['SS', 'SS'],
    keys: { S: t => t === BlockType.DEEPSLATE || t === BlockType.COBBLED_DEEPSLATE },
    result: BlockType.DEEPSLATE_BRICKS,
    count: 4,
  },
  {
    pattern: ['SS', 'SS'],
    keys: { S: t => t === BlockType.SNOW_BLOCK },
    result: BlockType.ICE,
    count: 1,
  },
];

for (const [material, matches] of Object.entries(ARMOR_MATERIALS)) {
  const type = Number(material) as BlockType;
  const set = type === BlockType.LEATHER
    ? [BlockType.LEATHER_HELMET, BlockType.LEATHER_CHESTPLATE, BlockType.LEATHER_LEGGINGS, BlockType.LEATHER_BOOTS]
    : type === BlockType.IRON_INGOT
      ? [BlockType.IRON_HELMET, BlockType.IRON_CHESTPLATE, BlockType.IRON_LEGGINGS, BlockType.IRON_BOOTS]
      : [BlockType.DIAMOND_HELMET, BlockType.DIAMOND_CHESTPLATE, BlockType.DIAMOND_LEGGINGS, BlockType.DIAMOND_BOOTS];
  const patterns = [['MMM', 'M M'], ['M M', 'MMM', 'MMM'], ['MMM', 'M M', 'M M'], ['M M', 'M M']];
  set.forEach((result, index) => {
    SHAPED_RECIPES.push({
      pattern: patterns[index],
      keys: { M: matches! },
      result,
      count: 1,
    });
  });
}

function buildConsumeList(types: BlockType[]): { type: BlockType; count: number }[] {
  const map = new Map<BlockType, number>();
  for (const t of types) {
    if (t === BlockType.AIR) continue;
    map.set(t, (map.get(t) ?? 0) + 1);
  }
  return [...map.entries()].map(([type, count]) => ({ type, count }));
}

function matchShapedRecipe(
  grid: BlockType[],
  gridSize: number,
  recipe: ShapedRecipe,
): { type: BlockType; count: number }[] | null {
  const patH = recipe.pattern.length;
  const patW = recipe.pattern[0]?.length ?? 0;
  if (patH === 0 || patW === 0 || patH > gridSize || patW > gridSize) return null;

  for (let offsetY = 0; offsetY <= gridSize - patH; offsetY++) {
    for (let offsetX = 0; offsetX <= gridSize - patW; offsetX++) {
      let ok = true;
      const used: BlockType[] = [];

      for (let gy = 0; gy < gridSize && ok; gy++) {
        for (let gx = 0; gx < gridSize && ok; gx++) {
          const cell = grid[gy * gridSize + gx];
          const inPat =
            gy >= offsetY &&
            gy < offsetY + patH &&
            gx >= offsetX &&
            gx < offsetX + patW;

          if (!inPat) {
            if (cell !== BlockType.AIR) ok = false;
            continue;
          }

          const ch = recipe.pattern[gy - offsetY][gx - offsetX];
          if (ch === ' ') {
            if (cell !== BlockType.AIR) ok = false;
          } else {
            const matcher = recipe.keys[ch];
            if (!matcher || cell === BlockType.AIR || !matcher(cell)) {
              ok = false;
            } else {
              used.push(cell);
            }
          }
        }
      }

      if (ok) {
        return buildConsumeList(used);
      }
    }
  }

  return null;
}

/**
 * Supports the small 2×2 inventory grid and the full 3×3 crafting table
 * using genuine Minecraft shaped recipes (with free positioning inside the grid).
 */
export function getCraftOutput(grid: BlockType[]): CraftOutput | null {
  const gridSize = grid.length >= 9 ? 3 : 2;
  const filled = grid.filter(type => type !== BlockType.AIR);
  if (filled.length === 0) return null;

  // --- Formlose Einzel-Rezepte (1 Item irgendwo im Gitter) ---
  if (filled.length === 1) {
    const single = filled[0];
    const planks = LOG_TO_PLANKS[single];
    if (planks !== undefined) {
      return { type: planks, count: 4, consume: [{ type: single, count: 1 }] };
    }
    if (single === BlockType.IRON_BLOCK) {
      return { type: BlockType.IRON_INGOT, count: 9, consume: [{ type: single, count: 1 }] };
    }
    if (single === BlockType.DIAMOND_BLOCK) {
      return { type: BlockType.DIAMOND, count: 9, consume: [{ type: single, count: 1 }] };
    }
    if (single === BlockType.COAL_BLOCK) {
      return { type: BlockType.COAL, count: 9, consume: [{ type: single, count: 1 }] };
    }
  }

  // --- Geformte Rezepte (2x2 und 3x3) ---
  for (const recipe of SHAPED_RECIPES) {
    const consume = matchShapedRecipe(grid, gridSize, recipe);
    if (consume) {
      return {
        type: recipe.result,
        count: recipe.count,
        consume,
      };
    }
  }

  return null;
}

