import * as THREE from 'three';
import type { MobType } from './mobSystem';

type Rect = [number, number, number, number];
export type Faces = Record<'right' | 'front' | 'left' | 'back' | 'top' | 'bottom', Rect>;

const TEX = 64;
const SIDES = ['right', 'front', 'left', 'back'] as const;
const ALL_FACES = ['right', 'front', 'left', 'back', 'top', 'bottom'] as const;
const FACE_LIGHT = { top: 1.12, bottom: 0.7, right: 0.9, left: 0.9, front: 1, back: 0.86 } as const;

/** Minecraft-style box unwrap: rects of the six faces in a 64x64 texture. */
export function boxFaces(u: number, v: number, w: number, h: number, d: number): Faces {
  return {
    right: [u, v + d, d, h],
    front: [u + d, v + d, w, h],
    left: [u + d + w, v + d, d, h],
    back: [u + 2 * d + w, v + d, w, h],
    top: [u + d, v, w, d],
    bottom: [u + d + w, v, w, d],
  };
}

function mulberry32(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function toCss(c: number, f: number, a: number): string {
  const ch = (shift: number) => Math.max(0, Math.min(255, Math.round(((c >> shift) & 255) * f)));
  return `rgba(${ch(16)},${ch(8)},${ch(0)},${a})`;
}

function sub(r: Rect, ox: number, oy: number, w: number, h: number): Rect {
  return [r[0] + ox, r[1] + oy, w, h];
}

class Painter {
  private ctx: CanvasRenderingContext2D;
  private rand: () => number;

  constructor(ctx: CanvasRenderingContext2D, seed: number) {
    this.ctx = ctx;
    this.rand = mulberry32(seed);
  }

  rnd(): number { return this.rand(); }

  px(x: number, y: number, c: number, f = 1, a = 1): void {
    this.ctx.fillStyle = toCss(c, f, a);
    this.ctx.fillRect(x, y, 1, 1);
  }

  fill(r: Rect, c: number, f = 1, a = 1): void {
    this.ctx.fillStyle = toCss(c, f, a);
    this.ctx.fillRect(r[0], r[1], r[2], r[3]);
  }

  noise(r: Rect, c: number, variance: number, f = 1, a = 1): void {
    for (let y = r[1]; y < r[1] + r[3]; y++) {
      for (let x = r[0]; x < r[0] + r[2]; x++) {
        this.px(x, y, c, f * (1 + (this.rand() - 0.5) * 2 * variance), a);
      }
    }
  }

  box(u: number, v: number, w: number, h: number, d: number, c: number, variance = 0.1, a = 1): Faces {
    const faces = boxFaces(u, v, w, h, d);
    for (const k of ALL_FACES) this.noise(faces[k], c, variance, FACE_LIGHT[k], a);
    return faces;
  }

  /** Fill a rect relative to a face rect. */
  at(r: Rect, ox: number, oy: number, w: number, h: number, c: number, f = 1, a = 1): void {
    this.fill(sub(r, ox, oy, w, h), c, f, a);
  }

  speckle(r: Rect, c: number, count: number, f = 1): void {
    for (let i = 0; i < count; i++) {
      this.px(r[0] + Math.floor(this.rand() * r[2]), r[1] + Math.floor(this.rand() * r[3]), c, f);
    }
  }

  blotch(r: Rect, c: number, count: number): void {
    for (let i = 0; i < count; i++) {
      const x = r[0] + Math.floor(this.rand() * Math.max(1, r[2] - 1));
      const y = r[1] + Math.floor(this.rand() * Math.max(1, r[3] - 1));
      this.fill([x, y, 2, 2], c, 0.62 + this.rand() * 0.22);
    }
  }
}

const PAINTERS: Record<MobType, (p: Painter) => void> = {
  zombie: p => {
    const SKIN = 0x6f9a55;
    const SHIRT = 0x1fa3a8;
    const PANTS = 0x35307a;
    const h = p.box(0, 0, 8, 8, 8, SKIN, 0.1);
    p.noise(h.top, SKIN, 0.1, 0.7);
    p.at(h.front, 1, 2, 2, 1, SKIN, 0.6);
    p.at(h.front, 5, 2, 2, 1, SKIN, 0.6);
    p.at(h.front, 1, 3, 2, 1, 0x241a4a);
    p.at(h.front, 5, 3, 2, 1, 0x241a4a);
    p.at(h.front, 3, 4, 2, 1, SKIN, 0.75);
    p.at(h.front, 2, 6, 4, 1, 0x2f3f26);
    p.speckle(h.front, 0x3d5c30, 5);
    const b = p.box(16, 16, 8, 12, 4, SHIRT, 0.1);
    p.speckle(b.front, SKIN, 5);
    p.speckle(b.front, 0x0e5a60, 9);
    const a = p.box(40, 16, 4, 12, 4, SKIN, 0.1);
    for (const k of SIDES) p.noise(sub(a[k], 0, 0, a[k][2], 4), SHIRT, 0.1);
    const l = p.box(0, 16, 4, 12, 4, PANTS, 0.1);
    for (const k of SIDES) p.noise(sub(l[k], 0, 10, l[k][2], 2), 0x1d1a40, 0.1);
  },

  skeleton: p => {
    const BONE = 0xd9d7c8;
    const h = p.box(0, 0, 8, 8, 8, BONE, 0.07);
    p.at(h.front, 1, 3, 2, 2, 0x161616);
    p.at(h.front, 5, 3, 2, 2, 0x161616);
    p.at(h.front, 3, 5, 2, 1, 0x6a6a60);
    p.at(h.front, 1, 6, 6, 1, 0x3a3a3a);
    for (const x of [2, 4, 6]) p.at(h.front, x, 6, 1, 1, BONE);
    const b = p.box(16, 16, 8, 12, 4, BONE, 0.07);
    p.at(b.front, 3, 0, 2, 12, BONE, 0.72);
    p.at(b.back, 3, 0, 2, 12, BONE, 0.72);
    for (const y of [1, 3, 5, 7]) {
      p.at(b.front, 0, y, 3, 1, 0x4a4a44);
      p.at(b.front, 5, y, 3, 1, 0x4a4a44);
    }
    const legs = p.box(0, 16, 2, 12, 2, BONE, 0.07);
    const arms = p.box(40, 16, 2, 12, 2, BONE, 0.07);
    for (const f of [legs, arms]) for (const k of SIDES) p.at(f[k], 0, 5, f[k][2], 1, 0x77776e);
    p.box(56, 16, 1, 1, 1, 0x6b4a2a, 0.12);
    p.box(56, 20, 1, 1, 1, 0xe6e6e6, 0.03);
  },

  creeper: p => {
    const G = 0x4fae45;
    const paint = (f: Faces, patches: number) => {
      for (const k of ALL_FACES) p.blotch(f[k], G, patches);
    };
    const h = p.box(0, 0, 8, 8, 8, G, 0.2);
    paint(h, 3);
    p.at(h.front, 1, 3, 2, 2, 0x0c0c0c);
    p.at(h.front, 5, 3, 2, 2, 0x0c0c0c);
    p.at(h.front, 3, 5, 2, 1, 0x0c0c0c);
    p.at(h.front, 2, 6, 4, 1, 0x0c0c0c);
    p.at(h.front, 2, 7, 1, 1, 0x0c0c0c);
    p.at(h.front, 5, 7, 1, 1, 0x0c0c0c);
    paint(p.box(16, 16, 8, 12, 4, G, 0.2), 4);
    paint(p.box(0, 16, 4, 6, 4, G, 0.2), 2);
  },

  spider: p => {
    const BASE = 0x2b2522;
    const h = p.box(0, 32, 8, 8, 8, BASE, 0.08);
    p.at(h.front, 1, 3, 2, 2, 0xc41a1a);
    p.at(h.front, 5, 3, 2, 2, 0xc41a1a);
    p.at(h.front, 1, 3, 1, 1, 0xff6a6a);
    p.at(h.front, 5, 3, 1, 1, 0xff6a6a);
    for (const x of [3, 4]) {
      p.at(h.front, x, 2, 1, 1, 0xa01010);
      p.at(h.front, x, 5, 1, 1, 0xa01010);
    }
    p.at(h.front, 2, 6, 1, 2, 0xd9d2b4);
    p.at(h.front, 5, 6, 1, 2, 0xd9d2b4);
    p.box(0, 0, 6, 6, 6, 0x3a302c, 0.08);
    const b = p.box(0, 12, 10, 8, 12, BASE, 0.1);
    p.at(b.top, 3, 3, 4, 2, 0x7a1818);
    p.at(b.top, 4, 5, 2, 5, 0x7a1818);
    const legs = p.box(24, 0, 16, 2, 2, 0x1c1816, 0.08);
    for (const k of ['front', 'back', 'top', 'bottom'] as const) {
      p.at(legs[k], 5, 0, 1, legs[k][3], 0x4a403a);
      p.at(legs[k], 11, 0, 1, legs[k][3], 0x4a403a);
    }
  },

  slime: p => {
    const outer = p.box(0, 0, 8, 8, 8, 0x7ddb55, 0.08, 0.55);
    for (const k of ALL_FACES) {
      const r = outer[k];
      p.fill([r[0], r[1], r[2], 1], 0x4f9e35, 1, 0.85);
      p.fill([r[0], r[1] + r[3] - 1, r[2], 1], 0x4f9e35, 1, 0.85);
      p.fill([r[0], r[1], 1, r[3]], 0x4f9e35, 1, 0.85);
      p.fill([r[0] + r[2] - 1, r[1], 1, r[3]], 0x4f9e35, 1, 0.85);
    }
    p.box(0, 16, 6, 6, 6, 0x55b13c, 0.14);
    p.box(32, 0, 2, 2, 2, 0x16240f, 0.02);
    p.box(32, 4, 2, 2, 2, 0x16240f, 0.02);
    p.box(32, 8, 1, 1, 1, 0x16240f, 0.02);
  },

  pig: p => {
    const PINK = 0xf0a3ab;
    const h = p.box(0, 0, 8, 8, 8, PINK, 0.06);
    p.at(h.front, 1, 3, 2, 2, 0x2a1b24);
    p.at(h.front, 5, 3, 2, 2, 0x2a1b24);
    p.at(h.front, 1, 3, 1, 1, 0xffffff);
    p.at(h.front, 6, 3, 1, 1, 0xffffff);
    const snout = p.box(32, 0, 4, 3, 1, 0xd9808c, 0.05);
    p.at(snout.front, 0, 1, 1, 1, 0x7a3340);
    p.at(snout.front, 3, 1, 1, 1, 0x7a3340);
    p.box(0, 16, 10, 8, 16, PINK, 0.06);
    const legs = p.box(0, 40, 4, 6, 4, PINK, 0.06);
    for (const k of SIDES) p.at(legs[k], 0, 5, legs[k][2], 1, 0x7a5560);
  },

  cow: p => {
    const BROWN = 0x5a3a28;
    const body = p.box(0, 16, 12, 10, 18, BROWN, 0.08);
    const patchFaces = ['top', 'right', 'left', 'front', 'back'] as const;
    for (let i = 0; i < 9; i++) {
      const f = body[patchFaces[Math.floor(p.rnd() * patchFaces.length)]];
      const w = 2 + Math.floor(p.rnd() * 4);
      const hh = 2 + Math.floor(p.rnd() * 4);
      const x = f[0] + Math.floor(p.rnd() * Math.max(1, f[2] - w + 1));
      const y = f[1] + Math.floor(p.rnd() * Math.max(1, f[3] - hh + 1));
      p.noise([x, y, Math.min(w, f[2]), Math.min(hh, f[3])], 0xf0eee6, 0.04);
    }
    const h = p.box(0, 0, 8, 8, 6, BROWN, 0.08);
    p.at(h.front, 3, 0, 2, 6, 0xf0eee6, 1);
    p.at(h.front, 1, 3, 1, 1, 0x161010);
    p.at(h.front, 6, 3, 1, 1, 0x161010);
    const muzzle = p.box(40, 0, 4, 3, 1, 0xc9a58a, 0.05);
    p.at(muzzle.front, 0, 1, 1, 1, 0x5a3a2c);
    p.at(muzzle.front, 3, 1, 1, 1, 0x5a3a2c);
    p.box(32, 0, 1, 3, 1, 0xe8e0c8, 0.04);
    const legs = p.box(0, 46, 4, 12, 4, BROWN, 0.08);
    for (const k of SIDES) p.at(legs[k], 0, 10, legs[k][2], 2, 0x2a2220);
  },

  sheep: p => {
    const WOOL = 0xe8e4dc;
    const SKIN = 0xb59a82;
    const wool = p.box(0, 16, 10, 9, 14, WOOL, 0.07);
    for (const k of ALL_FACES) p.speckle(wool[k], 0xb9b4aa, 6);
    const h = p.box(0, 0, 6, 6, 8, 0x9c8570, 0.06);
    p.at(h.front, 1, 2, 1, 1, 0x161616);
    p.at(h.front, 4, 2, 1, 1, 0x161616);
    p.at(h.front, 2, 4, 2, 1, 0x6b4a40);
    const legs = p.box(0, 40, 4, 10, 4, SKIN, 0.06);
    for (const k of SIDES) p.at(legs[k], 0, 8, legs[k][2], 2, 0x4a3a30);
  },
};

const cache = new Map<MobType, THREE.Texture>();

export function getMobTexture(type: MobType): THREE.Texture {
  const cached = cache.get(type);
  if (cached) return cached;
  const canvas = document.createElement('canvas');
  canvas.width = TEX;
  canvas.height = TEX;
  const ctx = canvas.getContext('2d');
  if (ctx) {
    let seed = 7919;
    for (let i = 0; i < type.length; i++) seed = (seed * 31 + type.charCodeAt(i)) >>> 0;
    PAINTERS[type](new Painter(ctx, seed));
  }
  const texture = new THREE.CanvasTexture(canvas);
  texture.magFilter = THREE.NearestFilter;
  texture.minFilter = THREE.NearestFilter;
  texture.generateMipmaps = false;
  const srgb = (THREE as unknown as { SRGBColorSpace?: string }).SRGBColorSpace;
  if (srgb) (texture as unknown as { colorSpace: string }).colorSpace = srgb;
  texture.needsUpdate = true;
  cache.set(type, texture);
  return texture;
}
