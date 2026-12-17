/** Formen, Hitboxen, Pixel-Art und Platzierungsregeln für Nicht-Würfel-Blöcke. */
import { BlockType, isPlant, isShapedBlock, isSolid, isTorch } from './blocks';

/** [x0, y0, z0, x1, y1, z1] in Blockkoordinaten 0..1 */
export type Box = readonly [number, number, number, number, number, number];

const PX = 1 / 16;
const TORCH_BOX: Box = [7 * PX, 0, 7 * PX, 9 * PX, 10 * PX, 9 * PX];
const SLAB_BOX: Box = [0, 0, 0, 1, 0.5, 1];

/** Richtung von der Wandfackel zur tragenden Wand */
export const TORCH_WALL: Partial<Record<BlockType, readonly [number, number]>> = {
  [BlockType.TORCH_N]: [0, -1], [BlockType.TORCH_E]: [1, 0],
  [BlockType.TORCH_S]: [0, 1], [BlockType.TORCH_W]: [-1, 0],
};

/** Wandfackel: Fuß an der Wand, Spitze in den Raum geneigt */
export const torchLean = (type: BlockType, localY: number): [number, number, number] => {
  const wall = TORCH_WALL[type];
  if (!wall) return [0, 0, 0];
  const shift = (7 - localY * 8) * PX;
  return [wall[0] * shift, 3 * PX, wall[1] * shift];
};

/** Auswahl-/Ray-Hitbox */
export function hitBox(type: BlockType): Box | null {
  if (!isShapedBlock(type)) return null;
  if (isPlant(type)) return [0.15, 0, 0.15, 0.85, type === BlockType.TALL_GRASS ? 0.85 : 0.7, 0.85];
  if (isTorch(type)) {
    const wall = TORCH_WALL[type];
    if (!wall) return [6 * PX, 0, 6 * PX, 10 * PX, 11 * PX, 10 * PX];
    const x = 0.5 + wall[0] * 0.3, z = 0.5 + wall[1] * 0.3;
    return [x - 0.2, 0.18, z - 0.2, x + 0.2, 0.82, z + 0.2];
  }
  return SLAB_BOX;
}

export const modelBox = (type: BlockType): Box => (isTorch(type) ? TORCH_BOX : SLAB_BOX);

/** Strahl gegen Box eines Blocks: Eintrittsdistanz + Flächennormale */
export function rayBox(
  o: { x: number; y: number; z: number }, d: { x: number; y: number; z: number },
  bx: number, by: number, bz: number, box: Box,
): { t: number; normal: [number, number, number] } | null {
  const origin = [o.x - bx, o.y - by, o.z - bz], dir = [d.x, d.y, d.z];
  let near = -Infinity, far = Infinity, axis = 0;
  for (let i = 0; i < 3; i++) {
    if (dir[i] === 0) {
      if (origin[i] < box[i] || origin[i] > box[i + 3]) return null;
      continue;
    }
    let a = (box[i] - origin[i]) / dir[i], b = (box[i + 3] - origin[i]) / dir[i];
    if (a > b) [a, b] = [b, a];
    if (a > near) { near = a; axis = i; }
    far = Math.min(far, b);
  }
  if (near > far || far < 0) return null;
  const normal: [number, number, number] = [0, 0, 0];
  normal[axis] = dir[axis] > 0 ? -1 : 1;
  return { t: Math.max(0, near), normal };
}

/** Welcher Blocktyp entsteht beim Platzieren? null = nicht erlaubt. */
export function resolvePlacement(
  type: BlockType, x: number, y: number, z: number, normal: { x: number; y: number; z: number },
  getBlock: (x: number, y: number, z: number) => BlockType,
): BlockType | null {
  const full = (b: BlockType) => isSolid(b) && !isShapedBlock(b);
  if (isPlant(type)) {
    const below = getBlock(x, y - 1, z);
    return below === BlockType.GRASS || below === BlockType.DIRT ? type : null;
  }
  if (type !== BlockType.TORCH) return type;
  if (normal.y < 0 || !full(getBlock(x - normal.x, y - normal.y, z - normal.z))) return null;
  if (normal.y > 0) return BlockType.TORCH;
  return normal.z > 0 ? BlockType.TORCH_N : normal.z < 0 ? BlockType.TORCH_S
    : normal.x > 0 ? BlockType.TORCH_W : BlockType.TORCH_E;
}

/** Blöcke, die ihren Halt verlieren, wenn (x,y,z) entfernt wird. */
export function dependentsOf(
  x: number, y: number, z: number, getBlock: (x: number, y: number, z: number) => BlockType,
): Array<[number, number, number, BlockType]> {
  const out: Array<[number, number, number, BlockType]> = [];
  const above = getBlock(x, y + 1, z);
  if (isPlant(above) || above === BlockType.TORCH) out.push([x, y + 1, z, above]);
  for (const [type, wall] of Object.entries(TORCH_WALL)) {
    const tx = x - wall![0], tz = z - wall![1];
    if (getBlock(tx, y, tz) === Number(type)) out.push([tx, y, tz, Number(type) as BlockType]);
  }
  return out;
}

// ── Pixel-Art (16x16), für Atlas und Inventar ─────────────────────────────
type Art = { colors: Record<string, string>; rects: Array<[string, number, number, number, number]> };

const flower = (petal: string): Art => ({
  colors: { s: '#3f8f2c', p: petal, c: '#3a2a12' },
  rects: [['s', 7, 8, 2, 8], ['s', 5, 11, 2, 1], ['s', 9, 12, 2, 1], ['p', 5, 4, 6, 4], ['p', 6, 3, 4, 6], ['c', 7, 5, 2, 2]],
});
const TORCH_ART: Art = {
  colors: { w: '#8a5a2b', f: '#ffb020', h: '#fff2a0' },
  rects: [['w', 7, 8, 2, 8], ['f', 7, 6, 2, 2], ['h', 7, 7, 1, 1]],
};
const ART: Partial<Record<BlockType, Art>> = {
  [BlockType.TALL_GRASS]: {
    colors: { a: '#4f9a33', b: '#6fbd45' },
    rects: [['a', 2, 7, 1, 9], ['b', 4, 4, 1, 12], ['a', 6, 9, 1, 7], ['b', 8, 2, 1, 14], ['a', 10, 6, 1, 10], ['b', 12, 5, 1, 11], ['a', 14, 10, 1, 6]],
  },
  [BlockType.POPPY]: flower('#d4261f'),
  [BlockType.DANDELION]: flower('#f5d128'),
  [BlockType.TORCH]: TORCH_ART,
  [BlockType.STONE_SLAB]: {
    colors: { a: '#8c8c8c', b: '#747474' },
    rects: [['a', 0, 0, 16, 16], ['b', 0, 7, 16, 1], ['b', 0, 15, 16, 1], ['b', 7, 0, 1, 7], ['b', 3, 8, 1, 7], ['b', 11, 8, 1, 7]],
  },
};

export const SHAPE_ART_TYPES = Object.keys(ART).map(Number) as BlockType[];

export function paintShapeArt(ctx: CanvasRenderingContext2D, type: BlockType, ox: number, oy: number): void {
  const art = ART[type];
  if (!art) return;
  for (const [c, x, y, w, h] of art.rects) {
    ctx.fillStyle = art.colors[c];
    ctx.fillRect(ox + x, oy + y, w, h);
  }
}

export function shapeIconSvg(type: BlockType): string {
  const art = ART[type]!;
  const slab = type === BlockType.STONE_SLAB;
  const body = art.rects
    .map(([c, x, y, w, h]) => `<rect x="${x}" y="${y}" width="${w}" height="${h}" fill="${art.colors[c]}"/>`)
    .join('');
  return `<svg xmlns="http://www.w3.org/2000/svg" width="64" height="64" viewBox="0 0 16 16" shape-rendering="crispEdges">${slab ? `<g transform="translate(0 8) scale(1 .5)">${body}</g>` : body}</svg>`;
}
