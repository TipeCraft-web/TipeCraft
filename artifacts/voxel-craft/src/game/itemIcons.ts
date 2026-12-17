import type { CSSProperties } from 'react';
import { BlockType, isItemOnly, isShapedBlock } from './blocks';
import { SHAPE_ART_TYPES, shapeIconSvg } from './blockShapes';
import { blockTextureUrl } from './textures';
import { getItemArt, getBlockCubeIcon, PREFER_GENERATED_ITEM_ART, subscribeIcons, getIconVersion, bumpIcons } from './itemArt';
import { useSyncExternalStore } from 'react';

/** Hook: rendert neu, sobald neue Würfel-Icons fertig geladen sind. */
export function useIconVersion(): number {
  return useSyncExternalStore(subscribeIcons, getIconVersion, getIconVersion);
}

/** true, sobald für diesen Block ein Würfel-Icon bereitsteht */
export function itemIconIsCube(type: BlockType): boolean {
  return !isItemOnly(type) && !isShapedBlock(type) && getBlockCubeIcon(type) !== null;
}

/** Generiertes Pixel-Art-Icon als CSS-url() (oder null) */
export function generatedItemArtUrl(type: BlockType): string | null {
  return PREFER_GENERATED_ITEM_ART ? getItemArt(type) : null;
}

type ToolPalette = {
  outline: string;
  head: string;
  highlight: string;
  shade: string;
  handle: string;
  handleLight: string;
};

const TOOL_PALETTES: Partial<Record<BlockType, ToolPalette>> = {
  [BlockType.WOODEN_PICKAXE]: {
    outline: '#382516', head: '#a96e38', highlight: '#e2bd76',
    shade: '#704324', handle: '#75441f', handleLight: '#bd8750',
  },
  [BlockType.STONE_PICKAXE]: {
    outline: '#33383b', head: '#858b8d', highlight: '#d3d7d7',
    shade: '#5a6062', handle: '#75441f', handleLight: '#bd8750',
  },
  [BlockType.IRON_PICKAXE]: {
    outline: '#41494c', head: '#b9c4c6', highlight: '#f4ffff',
    shade: '#78868a', handle: '#75441f', handleLight: '#bd8750',
  },
  [BlockType.DIAMOND_PICKAXE]: {
    outline: '#164b4b', head: '#37bbaa', highlight: '#a8fff0',
    shade: '#218478', handle: '#75441f', handleLight: '#bd8750',
  },
  [BlockType.WOODEN_SWORD]: {
    outline: '#382516', head: '#a96e38', highlight: '#e2bd76',
    shade: '#704324', handle: '#75441f', handleLight: '#bd8750',
  },
  [BlockType.STONE_SWORD]: {
    outline: '#33383b', head: '#858b8d', highlight: '#d3d7d7',
    shade: '#5a6062', handle: '#75441f', handleLight: '#bd8750',
  },
  [BlockType.IRON_SWORD]: {
    outline: '#41494c', head: '#b9c4c6', highlight: '#f4ffff',
    shade: '#78868a', handle: '#75441f', handleLight: '#bd8750',
  },
  [BlockType.DIAMOND_SWORD]: {
    outline: '#164b4b', head: '#37bbaa', highlight: '#a8fff0',
    shade: '#218478', handle: '#75441f', handleLight: '#bd8750',
  },
};

function pickaxeSvg(palette: ToolPalette): string {
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 16 16" shape-rendering="crispEdges">
    <path fill="${palette.outline}" d="M1 2h6v1h4v2h3v2h2v3h-3V9h-4V8H6v2H4V8H2V6H1z"/>
    <path fill="${palette.highlight}" d="M2 3h5v1h4v2h2v1H9V6H6V5H3v1H2z"/>
    <path fill="${palette.head}" d="M1 5h2v2h3V6h4v2h4v1h-5V8H6v2H4V8H2V6H1z"/>
    <path fill="${palette.shade}" d="M8 8h4v1h3v1h-5V9H8z"/>
    <path stroke="${palette.outline}" stroke-width="4" stroke-linecap="square" d="M4 13 10 7"/>
    <path stroke="${palette.handle}" stroke-width="2.2" stroke-linecap="square" d="M4 13 10 7"/>
    <path stroke="${palette.handleLight}" stroke-width="1" stroke-linecap="square" d="M4 13 10 7"/>
  </svg>`;
}

function swordSvg(palette: ToolPalette): string {
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 16 16" shape-rendering="crispEdges">
    <path fill="${palette.outline}" d="M11 1h4v4h-1v1h-1v1h-1v1h-1v1h-1v1H9v1H8v1H6v-1H5v1H4v1H3v1H1v-2h1v-1h1v-1h1V9H3V8h1V7h1v1h1V7h1V6h1V5h1V4h1V3h1V2h1z"/>
    <path fill="${palette.highlight}" d="M12 2h2v1h-1v1h-1v1h-1v1h-1v1H9v1H8V7h1V6h1V5h1V4h1V3h1z"/>
    <path fill="${palette.head}" d="M13 3h1v2h-1v1h-1v1h-1v1h-1v1H9V8h1V7h1V6h1V5h1V4h1z"/>
    <path fill="${palette.shade}" d="M4 8h2v1h1v1h1v2H7v-1H6v-1H5V9H4z"/>
    <path fill="${palette.handle}" d="M4 10h2v2H4zM2 12h2v2H2z"/>
    <path fill="${palette.handleLight}" d="M4 10h1v1H4zM2 12h1v1H2z"/>
  </svg>`;
}

const STICK_SVG = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 16 16" shape-rendering="crispEdges">
  <path fill="#382516" d="M11 2h3v3h-1v1h-1v1h-1v1h-1v1H9v1H8v1H7v1H6v1H5v1H2v-3h1v-1h1V9h1V8h1V7h1V6h1V5h1V4h1V3h1z"/>
  <path fill="#bd8750" d="M12 3h1v1h-1v1h-1v1h-1v1H9v1H8v1H7v1H6v1H5v1H4v1H3v-1h1v-1h1v-1h1V9h1V8h1V7h1V6h1V5h1V4h1z"/>
  <path fill="#75441f" d="M12 4h1v1h-1v1h-1v1h-1v1H9v1H8v1H7v1H6v1H5v1H3v-1h1v-1h1v-1h1v-1h1V9h1V8h1V7h1V6h1V5h1z"/>
</svg>`;

const COAL_SVG = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 16 16" shape-rendering="crispEdges">
  <path fill="#101014" d="M5 2h5v1h2v2h1v5h-1v2h-2v1H5v-1H3v-2H2V6h1V4h2z"/>
  <path fill="#282830" d="M5 3h5v1h2v5h-1v2H5v-1H3V6h1V4h1z"/>
  <path fill="#454552" d="M5 4h3v2H6v2H4V5h1z"/>
  <path fill="#191920" d="M8 7h3v3H7V8h1z"/>
</svg>`;

const IRON_INGOT_SVG = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 16 16" shape-rendering="crispEdges">
  <path fill="#3e4245" d="M5 3h6v1h2v2h1v4h-1v2h-2v1H5v-1H3v-2H2V6h1V4h2z"/>
  <path fill="#ffffff" d="M5 4h6v1h1v1H4V5h1z"/>
  <path fill="#d8dadb" d="M4 6h8v3H4z"/>
  <path fill="#9ea3a6" d="M3 9h10v2H3z"/>
</svg>`;

const DIAMOND_SVG = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 16 16" shape-rendering="crispEdges">
  <path fill="#144d4d" d="M5 2h6v1h2v2h1v4h-1v3h-2v1H5v-1H3V9H2V5h1V3h2z"/>
  <path fill="#a8fff5" d="M5 3h5v1h2v2H4V4h1z"/>
  <path fill="#4aeddb" d="M3 6h10v3h-1v2H4V9H3z"/>
  <path fill="#22a89c" d="M5 9h6v2H9v1H7v-1H5z"/>
  <path fill="#ffffff" d="M5 4h2v2H5z"/>
</svg>`;

const BOW_SVG = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 16 16" shape-rendering="crispEdges">
  <path fill="none" stroke="#382516" stroke-width="2" d="M4 1Q14 8 4 15"/>
  <path fill="none" stroke="#bd8750" stroke-width="1" d="M4 2Q12 8 4 14"/>
  <path fill="none" stroke="#eee5d2" stroke-width="1" d="M4 1V15"/>
  <path fill="#75441f" d="M5 5h2v2H5zM5 9h2v2H5z"/>
</svg>`;

const ARROW_SVG = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 16 16" shape-rendering="crispEdges">
  <path fill="#75441f" d="M2 7h10v2H2z"/>
  <path fill="#d8dadb" d="M9 6h3v1h2v2h-2v1H9z"/>
  <path fill="#e8e4d8" d="M1 5h2v2h2v2H3v2H1V9h1V7H1z"/>
</svg>`;

function foodSvg(main: string, light: string, shade: string): string {
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 16 16" shape-rendering="crispEdges">
    <path fill="#292019" d="M4 1h8v2h2v3h1v5h-2v3h-3v1H5v-2H3v-3H1V6h2V3h1z"/>
    <path fill="${main}" d="M5 2h6v2h2v3h1v3h-2v3H6v-2H4v-3H3V6h2z"/>
    <path fill="${light}" d="M5 3h4v1h2v2H6V5H5z"/>
    <path fill="${shade}" d="M9 10h4v2h-2v1H7v-2h2z"/>
  </svg>`;
}

function equipmentSvg(main: string, light: string, silhouette: string): string {
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 16 16" shape-rendering="crispEdges">
    <path fill="#25252a" d="${silhouette}"/>
    <path fill="${main}" d="${silhouette}" transform="translate(1 1)"/>
    <path fill="${light}" d="M4 3h4v2H6v2H4z"/>
  </svg>`;
}

function svgDataUrl(svg: string): string {
  return `url("data:image/svg+xml,${encodeURIComponent(svg)}")`;
}

export const FALLBACK_ITEM_ICONS = new Map<BlockType, string>([
  [BlockType.WOODEN_PICKAXE,  svgDataUrl(pickaxeSvg(TOOL_PALETTES[BlockType.WOODEN_PICKAXE]!))],
  [BlockType.STONE_PICKAXE,   svgDataUrl(pickaxeSvg(TOOL_PALETTES[BlockType.STONE_PICKAXE]!))],
  [BlockType.IRON_PICKAXE,    svgDataUrl(pickaxeSvg(TOOL_PALETTES[BlockType.IRON_PICKAXE]!))],
  [BlockType.DIAMOND_PICKAXE, svgDataUrl(pickaxeSvg(TOOL_PALETTES[BlockType.DIAMOND_PICKAXE]!))],
  [BlockType.WOODEN_SWORD,    svgDataUrl(swordSvg(TOOL_PALETTES[BlockType.WOODEN_SWORD]!))],
  [BlockType.STONE_SWORD,     svgDataUrl(swordSvg(TOOL_PALETTES[BlockType.STONE_SWORD]!))],
  [BlockType.IRON_SWORD,      svgDataUrl(swordSvg(TOOL_PALETTES[BlockType.IRON_SWORD]!))],
  [BlockType.DIAMOND_SWORD,   svgDataUrl(swordSvg(TOOL_PALETTES[BlockType.DIAMOND_SWORD]!))],
  [BlockType.STICK,           svgDataUrl(STICK_SVG)],
  [BlockType.COAL,            svgDataUrl(COAL_SVG)],
  [BlockType.IRON_INGOT,      svgDataUrl(IRON_INGOT_SVG)],
  [BlockType.DIAMOND,         svgDataUrl(DIAMOND_SVG)],
  [BlockType.BOW,             svgDataUrl(BOW_SVG)],
  [BlockType.ARROW,           svgDataUrl(ARROW_SVG)],
  [BlockType.BONE,            svgDataUrl(STICK_SVG)],
  [BlockType.STRING,          svgDataUrl(STICK_SVG)],
  [BlockType.ROTTEN_FLESH,    svgDataUrl(foodSvg('#655b3b', '#a28b52', '#3b3625'))],
  [BlockType.RAW_BEEF,        svgDataUrl(foodSvg('#a83f35', '#ed7563', '#69271f'))],
  [BlockType.COOKED_BEEF,     svgDataUrl(foodSvg('#78362a', '#b86b43', '#462018'))],
  [BlockType.RAW_PORKCHOP,    svgDataUrl(foodSvg('#e38f96', '#ffc4bc', '#a44f59'))],
  [BlockType.COOKED_PORKCHOP, svgDataUrl(foodSvg('#9b4e43', '#d58a60', '#572a27'))],
  [BlockType.RAW_MUTTON,      svgDataUrl(foodSvg('#a74e43', '#e88a72', '#602b2a'))],
  [BlockType.COOKED_MUTTON,   svgDataUrl(foodSvg('#74372f', '#bd7451', '#431f1e'))],
  [BlockType.APPLE,           svgDataUrl(foodSvg('#ce3028', '#ff7350', '#6e1d1b'))],
  [BlockType.BREAD,           svgDataUrl(foodSvg('#b98036', '#f0ce72', '#704522'))],
  [BlockType.CARROT,          svgDataUrl(foodSvg('#df7624', '#ffc34c', '#83401c'))],
  [BlockType.BAKED_POTATO,    svgDataUrl(foodSvg('#9e7447', '#d0ae74', '#59412d'))],
  [BlockType.LEATHER, svgDataUrl(foodSvg('#87552f', '#c18a51', '#4b2d1b'))],
  [BlockType.WHEAT, svgDataUrl(foodSvg('#b48e34', '#eed879', '#6b4b1d'))],
  [BlockType.LEATHER_HELMET, svgDataUrl(equipmentSvg('#9e6038', '#d18b52', 'M2 7V4h2V2h8v2h2v3h-2v2H4V7z'))],
  [BlockType.LEATHER_CHESTPLATE, svgDataUrl(equipmentSvg('#9e6038', '#d18b52', 'M4 2h3v2h2V2h3l3 3-2 3v6H3V8L1 5z'))],
  [BlockType.LEATHER_LEGGINGS, svgDataUrl(equipmentSvg('#8e5736', '#c17a4a', 'M3 2h10v5l-2 2-1 5H8L7 9 5 7z'))],
  [BlockType.LEATHER_BOOTS, svgDataUrl(equipmentSvg('#75452d', '#b77b4c', 'M3 2h4v7l2 2h4v3H2v-3l1-2z'))],
  [BlockType.IRON_HELMET, svgDataUrl(equipmentSvg('#aeb9bd', '#f4ffff', 'M2 7V4h2V2h8v2h2v3h-2v2H4V7z'))],
  [BlockType.IRON_CHESTPLATE, svgDataUrl(equipmentSvg('#aeb9bd', '#f4ffff', 'M4 2h3v2h2V2h3l3 3-2 3v6H3V8L1 5z'))],
  [BlockType.IRON_LEGGINGS, svgDataUrl(equipmentSvg('#aeb9bd', '#f4ffff', 'M3 2h10v5l-2 2-1 5H8L7 9 5 7z'))],
  [BlockType.IRON_BOOTS, svgDataUrl(equipmentSvg('#aeb9bd', '#f4ffff', 'M3 2h4v7l2 2h4v3H2v-3l1-2z'))],
  [BlockType.DIAMOND_HELMET, svgDataUrl(equipmentSvg('#32b9b5', '#a8fff0', 'M2 7V4h2V2h8v2h2v3h-2v2H4V7z'))],
  [BlockType.DIAMOND_CHESTPLATE, svgDataUrl(equipmentSvg('#32b9b5', '#a8fff0', 'M4 2h3v2h2V2h3l3 3-2 3v6H3V8L1 5z'))],
  [BlockType.DIAMOND_LEGGINGS, svgDataUrl(equipmentSvg('#32b9b5', '#a8fff0', 'M3 2h10v5l-2 2-1 5H8L7 9 5 7z'))],
  [BlockType.DIAMOND_BOOTS, svgDataUrl(equipmentSvg('#32b9b5', '#a8fff0', 'M3 2h4v7l2 2h4v3H2v-3l1-2z'))],
  [BlockType.SHIELD, svgDataUrl(equipmentSvg('#8b5a2b', '#d6a35c', 'M2 2h12v8l-6 5-6-5z'))],
  [BlockType.WOODEN_AXE, svgDataUrl(pickaxeSvg(TOOL_PALETTES[BlockType.WOODEN_PICKAXE]!))],
  [BlockType.STONE_AXE, svgDataUrl(pickaxeSvg(TOOL_PALETTES[BlockType.STONE_PICKAXE]!))],
  [BlockType.IRON_AXE, svgDataUrl(pickaxeSvg(TOOL_PALETTES[BlockType.IRON_PICKAXE]!))],
  [BlockType.DIAMOND_AXE, svgDataUrl(pickaxeSvg(TOOL_PALETTES[BlockType.DIAMOND_PICKAXE]!))],
  [BlockType.WOODEN_SHOVEL, svgDataUrl(pickaxeSvg(TOOL_PALETTES[BlockType.WOODEN_PICKAXE]!))],
  [BlockType.STONE_SHOVEL, svgDataUrl(pickaxeSvg(TOOL_PALETTES[BlockType.STONE_PICKAXE]!))],
  [BlockType.IRON_SHOVEL, svgDataUrl(pickaxeSvg(TOOL_PALETTES[BlockType.IRON_PICKAXE]!))],
  [BlockType.DIAMOND_SHOVEL, svgDataUrl(pickaxeSvg(TOOL_PALETTES[BlockType.DIAMOND_PICKAXE]!))],
]);

for (const type of SHAPE_ART_TYPES) FALLBACK_ITEM_ICONS.set(type, svgDataUrl(shapeIconSvg(type)));

/**
 * Liefert den Dateinamen im Ordner /textures/items/<name>.png für jeden Block/Item-Typ.
 * Beispiel: BlockType.DIAMOND_SWORD -> "diamond_sword"
 *           BlockType.OAK_LOG       -> "oak_log"
 */
export function getItemTextureFileName(type: BlockType): string | null {
  const enumName = BlockType[type];
  if (!enumName || type === BlockType.AIR) return null;
  return enumName.toLowerCase();
}

/** Eigene PNGs aus /textures/items/, die nachweislich existieren. */
const customIcons = new Map<BlockType, string>();
const probed = new Set<BlockType>();

export function itemTextureUrl(type: BlockType): string | null {
  const fileName = getItemTextureFileName(type);
  return fileName ? `${import.meta.env.BASE_URL}textures/items/${fileName}.png` : null;
}

/** Prüft einmalig, ob ein eigenes PNG existiert, und rendert dann neu. */
function customIcon(type: BlockType): string | null {
  if (!probed.has(type)) {
    probed.add(type);
    const url = itemTextureUrl(type);
    if (url && typeof Image !== 'undefined') {
      const img = new Image();
      img.onload = () => { customIcons.set(type, url); bumpIcons(); };
      img.src = url;
    }
  }
  return customIcons.get(type) ?? null;
}

/**
 * Genau EINE Bildebene pro Item (gestapelte Ebenen wurden durch Transparenz doppelt sichtbar).
 * Reihenfolge: eigenes PNG > Pixel-Art/SVG (Items) bzw. Würfel/Seitentextur (Blöcke).
 */
export function getToolIconStyle(type: BlockType): CSSProperties {
  if (type === BlockType.AIR) return {};
  const custom = customIcon(type);
  let image = custom ? `url("${custom}")` : null;
  if (!image) {
    if (isItemOnly(type) || isShapedBlock(type)) {
      const art = generatedItemArtUrl(type);
      image = art ? `url("${art}")` : FALLBACK_ITEM_ICONS.get(type) ?? null;
    } else {
      image = `url("${getBlockCubeIcon(type) ?? blockTextureUrl(type)}")`;
    }
  }
  return {
    backgroundColor: 'transparent',
    backgroundImage: image ?? 'none',
    backgroundRepeat: 'no-repeat',
    backgroundPosition: 'center',
    backgroundSize: 'contain',
    imageRendering: 'pixelated',
  };
}
