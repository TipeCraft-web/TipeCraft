import * as THREE from 'three';
import type { MobType } from './mobSystem';
import { boxFaces } from './mobTextures';

export type Vec3 = [number, number, number];

export interface Part {
  size: Vec3;
  uv: [number, number];
  /** Size used for the UV unwrap if it differs from the geometry size. */
  uvSize?: Vec3;
  /** Joint position in model pixels (y = 0 is the ground, front is -z). */
  pivot: Vec3;
  /** Box centre relative to the pivot. */
  off?: Vec3;
  rot?: Vec3;
  kind?: 'head' | 'leg' | 'arm' | 'bow' | 'spider';
  sign?: 1 | -1;
  idx?: number;
  glass?: boolean;
}

export interface MobModelDef {
  scale: number;
  parts: Part[];
}

/** Maps every face of a BoxGeometry to its Minecraft-style rect in the 64x64 texture. */
export function mapBoxUV(geometry: THREE.BufferGeometry, uv: [number, number], size: Vec3): void {
  const attr = geometry.getAttribute('uv');
  if (!attr) return;
  const f = boxFaces(uv[0], uv[1], size[0], size[1], size[2]);
  // three.js BoxGeometry face order: +x, -x, +y, -y, +z, -z
  const order = [f.right, f.left, f.top, f.bottom, f.back, f.front];
  for (let i = 0; i < attr.count; i++) {
    const [x, y, w, h] = order[Math.floor(i / 4)];
    const corner = i % 4;
    const u = (corner % 2 === 0 ? x : x + w) / 64;
    const v = 1 - (corner < 2 ? y : y + h) / 64;
    attr.setXY(i, u, v);
  }
  attr.needsUpdate = true;
}

function humanoid(limb: number, armX: number): Part[] {
  return [
    { size: [8, 8, 8], uv: [0, 0], pivot: [0, 24, 0], off: [0, 4, 0], kind: 'head' },
    { size: [8, 12, 4], uv: [16, 16], pivot: [0, 18, 0] },
    { size: [limb, 12, limb], uv: [0, 16], pivot: [-2, 12, 0], off: [0, -6, 0], kind: 'leg', sign: 1 },
    { size: [limb, 12, limb], uv: [0, 16], pivot: [2, 12, 0], off: [0, -6, 0], kind: 'leg', sign: -1 },
    { size: [limb, 12, limb], uv: [40, 16], pivot: [-armX, 22, 0], off: [0, -4, 0], kind: 'arm', sign: -1 },
    { size: [limb, 12, limb], uv: [40, 16], pivot: [armX, 22, 0], off: [0, -4, 0], kind: 'arm', sign: 1 },
  ];
}

const spiderLegs: Part[] = [];
for (const s of [1, -1] as const) {
  [-3, -1, 1, 3].forEach((z, i) => {
    const fan = [0.65, 0.25, -0.25, -0.65][i];
    spiderLegs.push({
      size: [16, 2, 2], uv: [24, 0], pivot: [s * 4, 9, z], off: [s * 8, 0, 0],
      rot: [0, s * fan, -s * 0.55], kind: 'spider', sign: s, idx: i,
    });
  });
}

export const MOB_MODELS: Record<MobType, MobModelDef> = {
  zombie: { scale: 1.9 / 32, parts: humanoid(4, 6) },

  skeleton: {
    scale: 1.9 / 32,
    parts: [
      ...humanoid(2, 5),
      // Bow: only visible while aiming; long axis is local z so it stands upright when the arm is raised.
      { size: [1, 1, 12], uv: [56, 16], uvSize: [1, 1, 1], pivot: [5, 22, 0], off: [0, -11, 0], kind: 'bow' },
      { size: [0.5, 0.5, 12], uv: [56, 20], uvSize: [1, 1, 1], pivot: [5, 22, 0], off: [0, -8.5, 0], kind: 'bow' },
    ],
  },

  creeper: {
    scale: 1.7 / 26,
    parts: [
      { size: [8, 8, 8], uv: [0, 0], pivot: [0, 18, 0], off: [0, 4, 0], kind: 'head' },
      { size: [8, 12, 4], uv: [16, 16], pivot: [0, 12, 0] },
      { size: [4, 6, 4], uv: [0, 16], pivot: [-2, 6, -4], off: [0, -3, 0], kind: 'leg', sign: 1 },
      { size: [4, 6, 4], uv: [0, 16], pivot: [2, 6, -4], off: [0, -3, 0], kind: 'leg', sign: -1 },
      { size: [4, 6, 4], uv: [0, 16], pivot: [-2, 6, 4], off: [0, -3, 0], kind: 'leg', sign: -1 },
      { size: [4, 6, 4], uv: [0, 16], pivot: [2, 6, 4], off: [0, -3, 0], kind: 'leg', sign: 1 },
    ],
  },

  spider: {
    scale: 0.054,
    parts: [
      { size: [8, 8, 8], uv: [0, 32], pivot: [0, 9, -7], kind: 'head' },
      { size: [6, 6, 6], uv: [0, 0], pivot: [0, 9, 0] },
      { size: [10, 8, 12], uv: [0, 12], pivot: [0, 9, 9] },
      ...spiderLegs,
    ],
  },

  slime: {
    scale: 0.125,
    parts: [
      { size: [6, 6, 6], uv: [0, 16], pivot: [0, 4, 0] },
      { size: [2, 2, 2], uv: [32, 0], pivot: [-1.8, 5, -2.4] },
      { size: [2, 2, 2], uv: [32, 4], pivot: [1.8, 5, -2.4] },
      { size: [1, 1, 1], uv: [32, 8], pivot: [0, 2.6, -3.1] },
      { size: [8, 8, 8], uv: [0, 0], pivot: [0, 4, 0], glass: true },
    ],
  },

  pig: {
    scale: 0.062,
    parts: [
      { size: [10, 8, 16], uv: [0, 16], pivot: [0, 10, 0] },
      { size: [8, 8, 8], uv: [0, 0], pivot: [0, 11, -8], off: [0, 0, -3], kind: 'head' },
      { size: [4, 3, 1], uv: [32, 0], pivot: [0, 11, -8], off: [0, -1.5, -7.5], kind: 'head' },
      { size: [4, 6, 4], uv: [0, 40], pivot: [-3, 6, -5], off: [0, -3, 0], kind: 'leg', sign: 1 },
      { size: [4, 6, 4], uv: [0, 40], pivot: [3, 6, -5], off: [0, -3, 0], kind: 'leg', sign: -1 },
      { size: [4, 6, 4], uv: [0, 40], pivot: [-3, 6, 5], off: [0, -3, 0], kind: 'leg', sign: -1 },
      { size: [4, 6, 4], uv: [0, 40], pivot: [3, 6, 5], off: [0, -3, 0], kind: 'leg', sign: 1 },
    ],
  },

  cow: {
    scale: 0.0605,
    parts: [
      { size: [12, 10, 18], uv: [0, 16], pivot: [0, 17, 0] },
      { size: [8, 8, 6], uv: [0, 0], pivot: [0, 19, -9], off: [0, 0, -2], kind: 'head' },
      { size: [4, 3, 1], uv: [40, 0], pivot: [0, 19, -9], off: [0, -2, -5.5], kind: 'head' },
      { size: [1, 3, 1], uv: [32, 0], pivot: [0, 19, -9], off: [-4.5, 5.5, -2], kind: 'head' },
      { size: [1, 3, 1], uv: [32, 0], pivot: [0, 19, -9], off: [4.5, 5.5, -2], kind: 'head' },
      { size: [4, 12, 4], uv: [0, 46], pivot: [-4, 12, -6.5], off: [0, -6, 0], kind: 'leg', sign: 1 },
      { size: [4, 12, 4], uv: [0, 46], pivot: [4, 12, -6.5], off: [0, -6, 0], kind: 'leg', sign: -1 },
      { size: [4, 12, 4], uv: [0, 46], pivot: [-4, 12, 6.5], off: [0, -6, 0], kind: 'leg', sign: -1 },
      { size: [4, 12, 4], uv: [0, 46], pivot: [4, 12, 6.5], off: [0, -6, 0], kind: 'leg', sign: 1 },
    ],
  },

  sheep: {
    scale: 0.058,
    parts: [
      { size: [10, 9, 14], uv: [0, 16], pivot: [0, 14.5, 0] },
      { size: [6, 6, 8], uv: [0, 0], pivot: [0, 16, -7], off: [0, 0, -3.5], kind: 'head' },
      { size: [6, 2, 6], uv: [0, 16], pivot: [0, 16, -7], off: [0, 4, -2], kind: 'head' },
      { size: [4, 10, 4], uv: [0, 40], pivot: [-3, 10, -4.5], off: [0, -5, 0], kind: 'leg', sign: 1 },
      { size: [4, 10, 4], uv: [0, 40], pivot: [3, 10, -4.5], off: [0, -5, 0], kind: 'leg', sign: -1 },
      { size: [4, 10, 4], uv: [0, 40], pivot: [-3, 10, 4.5], off: [0, -5, 0], kind: 'leg', sign: -1 },
      { size: [4, 10, 4], uv: [0, 40], pivot: [3, 10, 4.5], off: [0, -5, 0], kind: 'leg', sign: 1 },
    ],
  },
};
