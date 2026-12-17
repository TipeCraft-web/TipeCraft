import { isShapedBlock } from './blocks';

import { BlockType, BLOCK_COLORS } from './blocks';
import { CHUNK_SIZE, WORLD_HEIGHT, WORLD_MAX_Y, WORLD_MIN_Y, type ChunkData } from './worldGen';
import {
  FACE_CORNERS,
  FACE_DIRS,
  FACE_LIGHTS,
  UV_LUT,
  TRANSPARENT_LUT,
  WATER_LUT,
  GeometryBuilderPool,
  initLookupTables,
  type ChunkGeometryData,
} from './chunkMeshing';

/** Zellgröße in Blöcken pro LOD-Stufe (Index = lod, 0 = volle Qualität). */
export const LOD_STEPS = [0, 1, 2, 4, 8] as const;

const opaquePool = new GeometryBuilderPool(32768);
const waterPool = new GeometryBuilderPool(4096);
const EDGE_DROP = 14;     // Schließt Seitenwände an Klippen & LOD-Übergängen
const WATER_TOP = 0.88;
const NONE = -32768;
const COLS = CHUNK_SIZE * CHUNK_SIZE;

// Laub und Stämme erkennen
const LEAF_LUT = new Uint8Array(1024);
const LOG_LUT = new Uint8Array(1024);
for (const t of [
  BlockType.LEAF, BlockType.BIRCH_LEAF, BlockType.SPRUCE_LEAF, BlockType.DARK_OAK_LEAF,
  BlockType.JUNGLE_LEAF, BlockType.ACACIA_LEAF, BlockType.AZALEA_LEAF,
]) LEAF_LUT[t] = 1;
for (const t of [
  BlockType.WOOD, BlockType.OAK_LOG, BlockType.BIRCH_LOG, BlockType.SPRUCE_LOG,
  BlockType.DARK_OAK_LOG, BlockType.JUNGLE_LOG, BlockType.ACACIA_LOG,
]) LOG_LUT[t] = 1;

// Laub wird als einfarbiger Block (weißes Beton-Tile x Vertexfarbe) gezeichnet:
// So gibt es keine Alpha-Löcher im opaken Mesh.
const LEAF_TINT = new Float32Array(1024 * 3);
const tintReady = new Uint8Array(1024);
function leafTint(block: number) {
  if (tintReady[block]) return;
  const c = BLOCK_COLORS[block] ?? BLOCK_COLORS[BlockType.LEAF];
  LEAF_TINT[block * 3]     = Math.pow(c[0], 2.2) * 1.6;
  LEAF_TINT[block * 3 + 1] = Math.pow(c[1], 2.2) * 1.6;
  LEAF_TINT[block * 3 + 2] = Math.pow(c[2], 2.2) * 1.6;
  tintReady[block] = 1;
}

// Spalten-Daten (pro Aufruf überschrieben, Zero-Allocation)
const cG = new Int16Array(COLS);    // Bodenhöhe
const cGB = new Uint16Array(COLS);   // Bodenblock (0 = keiner)
const cWT = new Int16Array(COLS);   // Wasseroberkante
const cWB = new Uint16Array(COLS);   // Wasserblock
const cLT = new Int16Array(COLS);   // oberstes Laub
const cLB = new Int16Array(COLS);   // unterstes Laub
const cLBlk = new Uint16Array(COLS); // Laubtyp
const cTT = new Int16Array(COLS);   // Stammoberkante
const cTB = new Uint16Array(COLS);   // Stammtyp

// Zellen-Arrays (einmalig allokiert, max. 16x16 = 256 Zellen)
const H = new Int16Array(COLS);
const B = new Uint16Array(COLS);
const WT = new Int16Array(COLS);
const WB = new Uint16Array(COLS);
const CT = new Int16Array(COLS);
const CB = new Int16Array(COLS);
const CBlk = new Uint16Array(COLS);
const TT = new Int16Array(COLS);
const TB = new Uint16Array(COLS);

// Seiten: Fläche, dgx, dgz
const SIDE_FACE = new Uint8Array([2, 3, 4, 5]);
const SIDE_DX = new Int8Array([1, -1, 0, 0]);
const SIDE_DZ = new Int8Array([0, 0, 1, -1]);

/**
 * Far-LOD als Heightmap: Boden (opak), Wasser (transparent), Baumkronen als Blöcke,
 * Stämme bei der feinsten Stufe. Kein Licht-BFS, keine Höhlen.
 */
export function buildChunkGeometryFar(
  cx: number,
  cz: number,
  data: ChunkData,
  step: number = 2,
): ChunkGeometryData {
  initLookupTables();
  opaquePool.reset();
  waterPool.reset();

  const strideY = CHUNK_SIZE;
  const strideZ = CHUNK_SIZE * WORLD_HEIGHT;

  // 1. Jede Spalte von oben nach unten scannen
  for (let lz = 0; lz < CHUNK_SIZE; lz++) {
    for (let lx = 0; lx < CHUNK_SIZE; lx++) {
      const c = lz * CHUNK_SIZE + lx;
      const colBase = lz * strideZ + lx;
      let wt = NONE, wb = 0, ground = 0;
      let lt = NONE, lbv = NONE, lblk = 0;
      let tt = NONE, tb = 0;
      let y = WORLD_MAX_Y;
      for (; y >= WORLD_MIN_Y; y--) {
        const blk = data[colBase + (y - WORLD_MIN_Y) * strideY];
        if (blk === BlockType.AIR || isShapedBlock(blk)) continue;
        if (LEAF_LUT[blk] === 1) {
          if (lt === NONE) { lt = y; lblk = blk; }
          lbv = y;
          continue;
        }
        if (LOG_LUT[blk] === 1) {
          if (tt === NONE) { tt = y; tb = blk; }
          continue;
        }
        if (TRANSPARENT_LUT[blk] === 1) {
          if (WATER_LUT[blk] === 1 && wt === NONE) { wt = y; wb = blk; }
          continue;
        }
        ground = blk;
        break;
      }
      cG[c] = y; cGB[c] = ground; cWT[c] = wt; cWB[c] = wb;
      cLT[c] = lt; cLB[c] = lbv; cLBlk[c] = lblk; cTT[c] = tt; cTB[c] = tb;
    }
  }

  // 2. Zellen bilden (Boden/Wasser aus der Mittelspalte, Laub aus allen Spalten der Zelle)
  const n = CHUNK_SIZE / step;
  const half = step >> 1;
  const cellCols = step * step;

  for (let gz = 0; gz < n; gz++) {
    for (let gx = 0; gx < n; gx++) {
      const i = gz * n + gx;
      const center = (gz * step + half) * CHUNK_SIZE + (gx * step + half);
      H[i] = cG[center]; B[i] = cGB[center];
      WT[i] = cWT[center]; WB[i] = cWB[center];
      TT[i] = cTT[center]; TB[i] = cTB[center];

      let ct = NONE, cb = 32767, lblk = 0, cnt = 0;
      for (let dz = 0; dz < step; dz++) {
        for (let dx = 0; dx < step; dx++) {
          const c = (gz * step + dz) * CHUNK_SIZE + gx * step + dx;
          if (cLT[c] === NONE) continue;
          cnt++;
          if (cLT[c] > ct) { ct = cLT[c]; lblk = cLBlk[c]; }
          if (cLB[c] < cb) cb = cLB[c];
        }
      }
      if (cnt * 3 < cellCols) ct = NONE; // zu wenig Laub: keine Krone
      CT[i] = ct; CB[i] = cb; CBlk[i] = lblk;
    }
  }

  const emit = (
    pool: GeometryBuilderPool,
    face: number,
    bx: number, by: number, bz: number,
    sx: number, sy: number, sz: number,
    block: number,
    r: number, g: number, b: number,
  ) => {
    const v = pool.vertexCount;
    if (v + 4 >= pool.maxVertices) return;
    const shade = FACE_LIGHTS[face];
    const nx = FACE_DIRS[face * 3];
    const ny = FACE_DIRS[face * 3 + 1];
    const nz = FACE_DIRS[face * 3 + 2];
    const pos = pool.positions, norm = pool.normals, col = pool.colors;
    for (let c = 0; c < 4; c++) {
      const ci = face * 12 + c * 3;
      const vi = (v + c) * 3;
      pos[vi]     = bx + FACE_CORNERS[ci] * sx;
      pos[vi + 1] = by + FACE_CORNERS[ci + 1] * sy;
      pos[vi + 2] = bz + FACE_CORNERS[ci + 2] * sz;
      norm[vi] = nx; norm[vi + 1] = ny; norm[vi + 2] = nz;
      col[vi] = r * shade; col[vi + 1] = g * shade; col[vi + 2] = b * shade;
    }
    const uo = (block * 6 + face) * 8;
    const us = v * 2;
    for (let u = 0; u < 8; u++) pool.uvs[us + u] = UV_LUT[uo + u];
    const i = (v / 4) * 6;
    const idx = pool.indices;
    idx[i] = v; idx[i + 1] = v + 1; idx[i + 2] = v + 2;
    idx[i + 3] = v; idx[i + 4] = v + 2; idx[i + 5] = v + 3;
    pool.vertexCount += 4;
  };

  const ox = cx * CHUNK_SIZE;
  const oz = cz * CHUNK_SIZE;

  for (let gz = 0; gz < n; gz++) {
    for (let gx = 0; gx < n; gx++) {
      const i = gz * n + gx;
      const b = B[i];
      if (b === 0) continue;
      const h = H[i];
      const x = ox + gx * step;
      const z = oz + gz * step;
      const waterTop = WT[i];

      // Unter Wasser: Boden abdunkeln
      const light = waterTop === NONE ? 1 : Math.max(0.45, 1 - 0.07 * (waterTop - h + 1));

      // Boden
      emit(opaquePool, 0, x, h, z, step, 1, step, b, light, light, light);
      const hE = gx + 1 < n ? (B[i + 1] ? H[i + 1] : h) : h - EDGE_DROP;
      const hW = gx > 0 ? (B[i - 1] ? H[i - 1] : h) : h - EDGE_DROP;
      const hS = gz + 1 < n ? (B[i + n] ? H[i + n] : h) : h - EDGE_DROP;
      const hN = gz > 0 ? (B[i - n] ? H[i - n] : h) : h - EDGE_DROP;
      if (h > hE) emit(opaquePool, 2, x, hE + 1, z, step, h - hE, step, b, light, light, light);
      if (h > hW) emit(opaquePool, 3, x, hW + 1, z, step, h - hW, step, b, light, light, light);
      if (h > hS) emit(opaquePool, 4, x, hS + 1, z, step, h - hS, step, b, light, light, light);
      if (h > hN) emit(opaquePool, 5, x, hN + 1, z, step, h - hN, step, b, light, light, light);

      // Wasser
      if (waterTop !== NONE) {
        emit(waterPool, 0, x, waterTop, z, step, WATER_TOP, step, WB[i], 1, 1, 1);
      }

      // Stamm (nur bei 1x1-Zellen)
      const tt = TT[i];
      if (step === 1 && tt !== NONE && tt > h) {
        const tb = TB[i];
        const sy = tt - h;
        for (let s = 0; s < 4; s++) emit(opaquePool, SIDE_FACE[s], x, h + 1, z, 1, sy, 1, tb, 1, 1, 1);
        emit(opaquePool, 0, x, tt, z, 1, 1, 1, tb, 1, 1, 1);
      }

      // Baumkrone
      const ct = CT[i];
      if (ct !== NONE) {
        const cb = CB[i];
        const lblk = CBlk[i];
        leafTint(lblk);
        const tr = LEAF_TINT[lblk * 3], tg = LEAF_TINT[lblk * 3 + 1], tbl = LEAF_TINT[lblk * 3 + 2];
        const W = BlockType.WHITE_CONCRETE;
        emit(opaquePool, 0, x, ct, z, step, 1, step, W, tr, tg, tbl);
        if (cb > h + 1) emit(opaquePool, 1, x, cb, z, step, 1, step, W, tr, tg, tbl);
        for (let s = 0; s < 4; s++) {
          const ngx = gx + SIDE_DX[s];
          const ngz = gz + SIDE_DZ[s];
          let low = cb;
          if (ngx >= 0 && ngx < n && ngz >= 0 && ngz < n) {
            const j = ngz * n + ngx;
            if (CT[j] !== NONE) low = Math.max(low, CT[j] + 1);
            else if (B[j] !== 0) low = Math.max(low, H[j] + 1);
          }
          if (low <= ct) emit(opaquePool, SIDE_FACE[s], x, low, z, step, ct - low + 1, step, W, tr, tg, tbl);
        }
      }
    }
  }

  return { opaque: opaquePool.toBuffers(), transparent: waterPool.toBuffers() };
}

