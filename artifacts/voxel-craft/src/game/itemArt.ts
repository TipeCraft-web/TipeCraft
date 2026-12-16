import { BlockType as B } from './blocks';
import { blockTextureUrl } from './textures';

/**
 * Prozedurale 16×16-Pixel-Art für alle Items (Werkzeuge, Rüstung, Essen, …) mit automatischem
 * Licht/Schatten + farbiger Kontur, dazu isometrische Würfel-Icons für Blöcke im Inventar.
 * Wenn eigene PNGs gewünscht sind: PREFER_GENERATED_ITEM_ART = false (dann gewinnt /textures/items).
 */
export const PREFER_GENERATED_ITEM_ART = true;

const N = 16;
type Grid = (string | null)[][];
type Palette = Record<string, string>;

const blank = (): Grid => Array.from({ length: N }, () => Array<string | null>(N).fill(null));
const put = (g: Grid, x: number, y: number, k: string) => {
  if (x >= 0 && y >= 0 && x < N && y < N) g[y][x] = k;
};

function line(g: Grid, x0: number, y0: number, x1: number, y1: number, k: string, thick = false) {
  const dx = Math.abs(x1 - x0), dy = -Math.abs(y1 - y0);
  const sx = x0 < x1 ? 1 : -1, sy = y0 < y1 ? 1 : -1;
  let err = dx + dy, x = x0, y = y0;
  for (let guard = 0; guard < 64; guard++) {
    put(g, x, y, k);
    if (thick) put(g, x + 1, y, k);
    if (x === x1 && y === y1) break;
    const e2 = 2 * err;
    if (e2 >= dy) { err += dy; x += sx; }
    if (e2 <= dx) { err += dx; y += sy; }
  }
}

function stamp(g: Grid, rows: string[], ox: number, oy: number, map?: Record<string, string>) {
  rows.forEach((row, y) => [...row].forEach((ch, x) => {
    if (ch === '.' || ch === ' ') return;
    put(g, ox + x, oy + y, map?.[ch] ?? ch);
  }));
}

// ── Farben ──
const toRgb = (hex: string): [number, number, number] => [
  parseInt(hex.slice(1, 3), 16), parseInt(hex.slice(3, 5), 16), parseInt(hex.slice(5, 7), 16),
];
const mix = (a: string, b: string, t: number): string => {
  const [r1, g1, b1] = toRgb(a), [r2, g2, b2] = toRgb(b);
  const f = (x: number, y: number) => Math.round(x + (y - x) * t);
  return `rgb(${f(r1, r2)},${f(g1, g2)},${f(b1, b2)})`;
};
const hex = (rgb: string): string => {
  const m = /rgb\((\d+),(\d+),(\d+)\)/.exec(rgb);
  if (!m) return rgb;
  return '#' + [m[1], m[2], m[3]].map(v => Number(v).toString(16).padStart(2, '0')).join('');
};
const lighten = (c: string, t: number) => hex(mix(c, '#ffffff', t));
const darken = (c: string, t: number) => hex(mix(c, '#000000', t));

function hash(x: number, y: number, seed: number): number {
  let h = (x * 374761393 + y * 668265263 + seed * 2147483647) | 0;
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  return ((h ^ (h >>> 16)) >>> 0) / 4294967295;
}

function render(g: Grid, pal: Palette, seed = 1, noise = 0.05): string {
  const canvas = document.createElement('canvas');
  canvas.width = N; canvas.height = N;
  const ctx = canvas.getContext('2d')!;
  const filled = (x: number, y: number) => x >= 0 && y >= 0 && x < N && y < N && g[y][x] !== null;
  for (let y = 0; y < N; y++) {
    for (let x = 0; x < N; x++) {
      const k = g[y][x];
      if (!k) continue;
      const base = pal[k] ?? '#ff00ff';
      let c = base;
      if (!filled(x, y - 1) || !filled(x - 1, y)) c = lighten(base, 0.3);
      else if (!filled(x, y + 1) || !filled(x + 1, y)) c = darken(base, 0.26);
      const n = (hash(x, y, seed) - 0.5) * 2 * noise;
      c = n > 0 ? lighten(c, n) : darken(c, -n);
      ctx.fillStyle = c;
      ctx.fillRect(x, y, 1, 1);
    }
  }
  // farbige Kontur um die Silhouette
  for (let y = 0; y < N; y++) {
    for (let x = 0; x < N; x++) {
      if (g[y][x]) continue;
      for (const [dx, dy] of [[0, -1], [-1, 0], [1, 0], [0, 1]] as const) {
        const k = g[y + dy]?.[x + dx];
        if (k) { ctx.fillStyle = darken(pal[k] ?? '#444444', 0.62); ctx.fillRect(x, y, 1, 1); break; }
      }
    }
  }
  return canvas.toDataURL('image/png');
}

// ── Materialien ──
const HANDLE = '#8a5d33';
const MATS = {
  wood: '#b98a4e', stone: '#8f9091', iron: '#dcdfe0', diamond: '#3fe6d0',
} as const;
type Mat = keyof typeof MATS;

const toolPal = (m: Mat): Palette => ({ H: MATS[m], h: HANDLE, g: '#5e4126' });

function pickaxe(m: Mat): string {
  const g = blank();
  line(g, 2, 13, 9, 6, 'h', true);
  for (let t = -4; t <= 4; t++) {
    const off = Math.round(t * t / 6);
    const px = 10 + t - off, py = 5 + t + off;
    put(g, px, py, 'H'); put(g, px + 1, py - 1, 'H');
  }
  return render(g, toolPal(m), 3 + m.length, 0.05);
}
function axe(m: Mat): string {
  const g = blank();
  line(g, 2, 13, 9, 6, 'h', true);
  stamp(g, ['..HHH.', '.HHHHH', 'HHHHHH', 'HHHHH.', '.HHH..'], 8, 1);
  return render(g, toolPal(m), 5 + m.length, 0.05);
}
function shovel(m: Mat): string {
  const g = blank();
  line(g, 2, 13, 9, 6, 'h', true);
  stamp(g, ['.HHH.', 'HHHHH', 'HHHHH', 'HHHHH', '.HHH.'], 9, 1);
  return render(g, toolPal(m), 7 + m.length, 0.05);
}
function sword(m: Mat): string {
  const g = blank();
  line(g, 7, 8, 13, 2, 'H', true);
  put(g, 14, 1, 'H'); put(g, 13, 1, 'H');
  line(g, 3, 8, 7, 12, 'g');
  line(g, 4, 11, 2, 13, 'h', false);
  put(g, 1, 14, 'g');
  return render(g, toolPal(m), 9 + m.length, 0.04);
}

function armor(kind: 'helmet' | 'chest' | 'legs' | 'boots', main: string, trim: string, seed: number): string {
  const g = blank();
  const rows: Record<string, { rows: string[]; ox: number; oy: number }> = {
    helmet: { ox: 2, oy: 4, rows: ['..XXXXXXXX..', '.XXXXXXXXXX.', 'XXXXXXXXXXXX', 'XXTTTTTTTTXX', 'XXXXXXXXXXXX', 'XXX......XXX', 'XXX......XXX', 'XXX......XXX'] },
    chest: { ox: 1, oy: 2, rows: ['XXXX......XXXX', 'XXXXX....XXXXX', 'XXXXXXXXXXXXXX', 'XXTXXXXXXXXTXX', 'XXXXXXXXXXXXXX', '.XXXXXXXXXXXX.', '.XXXXXXXXXXXX.', '..XXXXXXXXXX..', '..XXXXXXXXXX..', '..XXTTTTTTXX..', '..XXXXXXXXXX..'] },
    legs: { ox: 2, oy: 2, rows: ['XXXXXXXXXXXX', 'XTTTTTTTTTTX', 'XXXXXXXXXXXX', 'XXXXXXXXXXXX', 'XXXXX..XXXXX', 'XXXXX..XXXXX', 'XXXXX..XXXXX', 'XXXXX..XXXXX', 'XXXXX..XXXXX', 'XXXXX..XXXXX', 'XXXXX..XXXXX'] },
    boots: { ox: 2, oy: 4, rows: ['XXXX....XXXX', 'XXXX....XXXX', 'XXXX....XXXX', 'XXXX....XXXX', 'XXXXX..XXXXX', 'XTTTT..TTTTX', 'XXXXX..XXXXX'] },
  };
  const spec = rows[kind];
  stamp(g, spec.rows, spec.ox, spec.oy);
  return render(g, { X: main, T: trim }, seed, 0.06);
}

function foodBlob(main: string, fat: string, seed: number, bone = false): string {
  const g = blank();
  stamp(g, [
    '....XXXXXXX.....', '..XXXXXXXXXXX...', '.XXXXXXXXXXXXX..', '.XXXXFXXXXXXXX..',
    'XXXXXXXXXFXXXXX.', 'XXXXXXXXXXXXXXX.', '.XXXXXFXXXXXXX..', '.XXXXXXXXXXXXX..',
    '..XXXXXXXXXXX...', '...XXXXXXXXX....',
  ], 0, 3);
  if (bone) stamp(g, ['BB', 'BB'], 2, 9);
  return render(g, { X: main, F: fat, B: '#efe9d6' }, seed, 0.07);
}

function simple(rows: string[], pal: Palette, ox: number, oy: number, seed: number, noise = 0.06): string {
  const g = blank();
  stamp(g, rows, ox, oy);
  return render(g, pal, seed, noise);
}

function bowIcon(): string {
  const g = blank();
  const A: [number, number] = [13, 2], Bp: [number, number] = [2, 13], C: [number, number] = [-1, -1];
  for (let i = 0; i <= 24; i++) {
    const t = i / 24;
    const x = (1 - t) * (1 - t) * A[0] + 2 * (1 - t) * t * C[0] + t * t * Bp[0];
    const y = (1 - t) * (1 - t) * A[1] + 2 * (1 - t) * t * C[1] + t * t * Bp[1];
    put(g, Math.round(x), Math.round(y), 'W');
    put(g, Math.round(x) + 1, Math.round(y), 'W');
  }
  line(g, 13, 3, 3, 13, 's');
  return render(g, { W: '#9a6a36', s: '#f1ede0' }, 11, 0.05);
}

function arrowIcon(): string {
  const g = blank();
  line(g, 3, 12, 12, 3, 'S');
  stamp(g, ['..HH', '.HHH', 'HHH.', 'HH..'].map(r => r), 11, 0); // Spitze
  put(g, 13, 2, 'H'); put(g, 12, 2, 'H'); put(g, 13, 3, 'H');
  stamp(g, ['FF.', 'FF.', '.FF'], 1, 12); // Federn
  line(g, 3, 13, 1, 11, 'F'); line(g, 4, 14, 2, 12, 'F');
  return render(g, { S: '#9b7448', H: '#b8bcc0', F: '#f2f2f2' }, 13, 0.04);
}

function stickIcon(): string {
  const g = blank();
  line(g, 3, 13, 12, 4, 'h', true);
  return render(g, { h: '#9a6a38' }, 15, 0.06);
}

function boneIcon(): string {
  const g = blank();
  line(g, 4, 11, 11, 4, 'b', true);
  stamp(g, ['bb', 'bb'], 10, 2); stamp(g, ['bb', 'bb'], 12, 4);
  stamp(g, ['bb', 'bb'], 2, 11); stamp(g, ['bb', 'bb'], 4, 13);
  return render(g, { b: '#ece7d3' }, 17, 0.04);
}

function stringIcon(): string {
  const g = blank();
  const pts: [number, number][] = [[2, 13], [3, 12], [4, 12], [5, 11], [6, 10], [7, 10], [8, 9], [9, 8], [10, 8], [11, 7], [12, 6], [13, 5], [13, 4]];
  pts.forEach(([x, y]) => put(g, x, y, 's'));
  return render(g, { s: '#ececec' }, 19, 0.03);
}

function wheatIcon(): string {
  const g = blank();
  [[3, 14, 5, 3], [7, 14, 8, 2], [11, 14, 11, 3]].forEach(([x0, y0, x1, y1]) => {
    line(g, x0, y0, x1, y1, 'S');
    for (let i = 0; i < 5; i++) {
      const y = y1 + i * 1.5 | 0;
      put(g, x1 - 1, y, 'G'); put(g, x1 + 1, y + 1, 'G');
    }
    put(g, x1, y1 - 1, 'G');
  });
  return render(g, { S: '#9db04a', G: '#e6c24a' }, 21, 0.05);
}

function diamondIcon(): string {
  const g = blank();
  const rows = ['....XXXXXXXX....', '...XXXXXXXXXX...', '..XXXXXXXXXXXX..', '.XXXXXXXXXXXXXX.', '..XXXXXXXXXXXX..', '...XXXXXXXXXX...', '....XXXXXXXX....', '.....XXXXXX.....', '......XXXX......'];
  rows.forEach((row, y) => [...row].forEach((ch, x) => {
    if (ch === 'X') g[y + 3][x] = y < 3 ? 'L' : y < 5 ? 'X' : 'D';
  }));
  put(g, 5, 7, 'W'); put(g, 6, 6, 'W');
  return render(g, { L: '#8ff7e8', X: '#35d9c3', D: '#1c9d97', W: '#ffffff' }, 23, 0.02);
}

function ingotIcon(): string {
  const g = blank();
  const rows = ['....LLLLLLLLLL..', '...LLLLLLLLLLL..', '..LLLLLLLLLLL...', '.LLLLLLLLLLL....', '.XXXXXXXXXXX....', '.XXXXXXXXXXX....', '.XXXXXXXXXXX....'];
  stamp(g, rows, 0, 5);
  return render(g, { L: '#f2f3f3', X: '#c4c8c9' }, 25, 0.04);
}

function shieldIcon(): string {
  return simple([
    '..WWWWWWWWWW..', '.WIWWWWWWWWIW.', '.WWWWWWWWWWWW.', '.WWWWWIIWWWWW.', '.WWWWIIIIWWWW.',
    '.WWWWWIIWWWWW.', '.WWWWWWWWWWWW.', '..WWWWWWWWWW..', '...WWWWWWWW...', '....WWWWWW....', '.....WWWW.....',
  ], { W: '#a2713c', I: '#cfd3d4' }, 1, 2, 27);
}

const MEAT: Record<number, string> = {};

// ── Katalog ──
const BUILDERS = new Map<B, () => string>();
const tools: [Mat, B, B, B, B][] = [
  ['wood', B.WOODEN_PICKAXE, B.WOODEN_AXE, B.WOODEN_SHOVEL, B.WOODEN_SWORD],
  ['stone', B.STONE_PICKAXE, B.STONE_AXE, B.STONE_SHOVEL, B.STONE_SWORD],
  ['iron', B.IRON_PICKAXE, B.IRON_AXE, B.IRON_SHOVEL, B.IRON_SWORD],
  ['diamond', B.DIAMOND_PICKAXE, B.DIAMOND_AXE, B.DIAMOND_SHOVEL, B.DIAMOND_SWORD],
];
for (const [m, p, a, s, w] of tools) {
  BUILDERS.set(p, () => pickaxe(m)); BUILDERS.set(a, () => axe(m));
  BUILDERS.set(s, () => shovel(m)); BUILDERS.set(w, () => sword(m));
}
const armorSets: [string, string, B, B, B, B][] = [
  ['#a8683c', '#d69a62', B.LEATHER_HELMET, B.LEATHER_CHESTPLATE, B.LEATHER_LEGGINGS, B.LEATHER_BOOTS],
  ['#cfd3d5', '#f6fbfc', B.IRON_HELMET, B.IRON_CHESTPLATE, B.IRON_LEGGINGS, B.IRON_BOOTS],
  ['#2fd2bd', '#a3fff1', B.DIAMOND_HELMET, B.DIAMOND_CHESTPLATE, B.DIAMOND_LEGGINGS, B.DIAMOND_BOOTS],
];
armorSets.forEach(([main, trim, h, c, l, b], i) => {
  BUILDERS.set(h, () => armor('helmet', main, trim, 30 + i));
  BUILDERS.set(c, () => armor('chest', main, trim, 40 + i));
  BUILDERS.set(l, () => armor('legs', main, trim, 50 + i));
  BUILDERS.set(b, () => armor('boots', main, trim, 60 + i));
});
BUILDERS.set(B.SHIELD, shieldIcon);
BUILDERS.set(B.BOW, bowIcon);
BUILDERS.set(B.ARROW, arrowIcon);
BUILDERS.set(B.STICK, stickIcon);
BUILDERS.set(B.BONE, boneIcon);
BUILDERS.set(B.STRING, stringIcon);
BUILDERS.set(B.WHEAT, wheatIcon);
BUILDERS.set(B.DIAMOND, diamondIcon);
BUILDERS.set(B.IRON_INGOT, ingotIcon);
BUILDERS.set(B.COAL, () => simple([
  '....XXXXX.......', '..XXXXXXXXX.....', '.XXXXXXXXXXXX...', '.XXXXXXXXXXXXX..', 'XXXXXXXXXXXXXX..',
  'XXXXXXXXXXXXXX..', '.XXXXXXXXXXXXX..', '..XXXXXXXXXXX...', '...XXXXXXXXX....',
], { X: '#34343a' }, 0, 3, 71, 0.16));
BUILDERS.set(B.RAW_BEEF, () => foodBlob('#c4453b', '#f2a89c', 81));
BUILDERS.set(B.COOKED_BEEF, () => foodBlob('#7c3b27', '#4a2116', 82));
BUILDERS.set(B.RAW_PORKCHOP, () => foodBlob('#ec9aa1', '#ffd9d4', 83, true));
BUILDERS.set(B.COOKED_PORKCHOP, () => foodBlob('#b0663f', '#6d3a22', 84, true));
BUILDERS.set(B.RAW_MUTTON, () => foodBlob('#b85246', '#e8a090', 85, true));
BUILDERS.set(B.COOKED_MUTTON, () => foodBlob('#80402c', '#4d2619', 86, true));
BUILDERS.set(B.ROTTEN_FLESH, () => simple([
  '...XXXX.........', '..XXXXXXX.XX....', '.XXXXXXXXXXXX...', '.XXXXXXXXXXXXX..', 'XXXXXXXXXXXXXX..',
  '.XXXXXXXXXXXX...', '..XXXXXXXXXXX...', '...XXXXXXXX.....',
], { X: '#7b6a3c' }, 0, 4, 87, 0.14));
BUILDERS.set(B.LEATHER, () => simple([
  '..XXXXXXXXXX....', '.XXXXXXXXXXXX...', 'XXXXXXXXXXXXXX..', 'XXXXXXXXXXXXXX..', '.XXXXXXXXXXXX...',
  'XXXXXXXXXXXXX...', '.XXXXXXXXXXX....', '..XXX..XXX......',
], { X: '#a06a3c' }, 0, 4, 88, 0.09));
BUILDERS.set(B.APPLE, () => simple([
  '.......S........', '......SS..LL....', '...RRRSRRLLR....', '..RRRRRRRRRRR...', '.RRHRRRRRRRRRR..',
  '.RHHRRRRRRRRRR..', '.RRRRRRRRRRRRR..', '.RRRRRRRRRRRRR..', '..RRRRRRRRRRR...', '..RRRRRRRRRRR...',
  '...RRRRRRRRR....', '....RRR.RRR.....',
], { R: '#d3302a', H: '#ff8a7a', S: '#6b4423', L: '#4fa83a' }, 0, 2, 89, 0.04));
BUILDERS.set(B.BREAD, () => simple([
  '...CCCCCCCCC....', '.CCCCCCCCCCCCC..', 'CCCCCCCCCCCCCCC.', 'CCDCCCDCCCDCCCC.', 'CCCCCCCCCCCCCCC.',
  '.CCCCCCCCCCCCC..', '..BBBBBBBBBBB...',
], { C: '#d9a043', D: '#a8702a', B: '#b67a35' }, 0, 4, 90, 0.07));
BUILDERS.set(B.CARROT, () => simple([
  '..........GG....', '.........GGGG...', '........OOGGG...', '.......OOOOO....', '......OOOOOO....',
  '.....OOOOOO.....', '....OOOOOO......', '...OOOOO........', '..OOOO..........', '..OOO...........', '.OO.............',
], { O: '#ee7d22', G: '#4fae3b' }, 0, 2, 91, 0.06));
BUILDERS.set(B.BAKED_POTATO, () => simple([
  '....PPPPPPP.....', '..PPPPPPPPPPP...', '.PPPPPPPPPPPPP..', 'PPPPPPPYYYPPPPP.', 'PPPPPPYYYYYPPPP.',
  'PPPPPPPYYYPPPPP.', '.PPPPPPPPPPPPP..', '..PPPPPPPPPPP...', '....PPPPPPP.....',
], { P: '#b3854e', Y: '#f4dc8a' }, 0, 3, 92, 0.08));
void MEAT;

const artCache = new Map<B, string>();

/** Pixel-Art-Icon (PNG-Data-URL) für ein Item – nur für reine Items vorhanden. */
export function getItemArt(type: B): string | null {
  if (typeof document === 'undefined') return null;
  const hit = artCache.get(type);
  if (hit) return hit;
  const build = BUILDERS.get(type);
  if (!build) return null;
  const url = build();
  artCache.set(type, url);
  return url;
}

// ── Isometrische Würfel-Icons für Blöcke ──
const cubeCache = new Map<B, string>();
const cubePending = new Set<B>();
let iconVersion = 0;
const iconListeners = new Set<() => void>();
export const subscribeIcons = (fn: () => void) => { iconListeners.add(fn); return () => { iconListeners.delete(fn); }; };
export const getIconVersion = () => iconVersion;
export const bumpIcons = () => { iconVersion++; iconListeners.forEach(fn => fn()); };

function loadImage(url: string): Promise<HTMLImageElement | null> {
  return new Promise(resolve => {
    const img = new Image();
    img.onload = () => resolve(img);
    img.onerror = () => resolve(null);
    img.src = url;
  });
}

export function getBlockCubeIcon(type: B): string | null {
  if (typeof document === 'undefined') return null;
  const hit = cubeCache.get(type);
  if (hit) return hit;
  if (cubePending.has(type)) return null;
  cubePending.add(type);
  void (async () => {
    const [side, top] = await Promise.all([
      loadImage(blockTextureUrl(type, 'side')), loadImage(blockTextureUrl(type, 'top')),
    ]);
    const sideImg = side ?? top, topImg = top ?? side;
    if (!sideImg || !topImg) return;
    const S = 32;
    const canvas = document.createElement('canvas');
    canvas.width = S; canvas.height = S;
    const ctx = canvas.getContext('2d')!;
    ctx.imageSmoothingEnabled = false;
    const draw = (img: HTMLImageElement, m: [number, number, number, number, number, number], shade: number) => {
      ctx.save();
      ctx.setTransform(...m);
      ctx.drawImage(img, 0, 0, 16, 16);
      ctx.restore();
      if (shade > 0) {
        ctx.save();
        ctx.setTransform(...m);
        ctx.fillStyle = `rgba(0,0,0,${shade})`;
        ctx.fillRect(0, 0, 16, 16);
        ctx.restore();
      }
    };
    const k = 14 / 16;
    draw(sideImg, [k, 7 / 16, 0, k, 2, 9], 0.22);            // linke Seite
    draw(sideImg, [k, -7 / 16, 0, k, 16, 16], 0.42);         // rechte Seite
    draw(topImg, [k, 7 / 16, -k, 7 / 16, 16, 2], 0);          // Oberseite
    cubeCache.set(type, canvas.toDataURL('image/png'));
    iconVersion++;
    iconListeners.forEach(fn => fn());
  })();
  return null;
}
