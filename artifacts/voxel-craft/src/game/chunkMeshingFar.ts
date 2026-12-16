import { BlockType } from './blocks';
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
export const LOD_STEPS = [0, 1, 2, 4] as const;

const opaquePool = new GeometryBuilderPool(16384);
const waterPool = new GeometryBuilderPool(4096);
const EDGE_DROP = 8; // Seitenwand am Chunk-Rand (Nachbarhöhe unbekannt)
const WATER_TOP = 0.88;
const NONE = -32768;

/**
 * Far-LOD als Heightmap: Boden im opaken Mesh, Wasseroberfläche im transparenten Mesh
 * (wie bei echten Chunks), Tiefe färbt den Boden unter Wasser dunkler.
 * Kein Licht-BFS, keine Höhlen, kein Laub.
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

  const n = CHUNK_SIZE / step;
  const strideY = CHUNK_SIZE;
  const strideZ = CHUNK_SIZE * WORLD_HEIGHT;
  const H = new Int16Array(n * n);   // Bodenhöhe
  const B = new Uint8Array(n * n);   // Bodenblock (0 = keine Zelle)
  const WT = new Int16Array(n * n);  // Wasseroberkante oder NONE
  const WB = new Uint8Array(n * n);  // Wasserblock
  const half = step >> 1;

  for (let gz = 0; gz < n; gz++) {
    for (let gx = 0; gx < n; gx++) {
      const i = gz * n + gx;
      const colBase = (gz * step + half) * strideZ + (gx * step + half);
      let waterTop = NONE;
      let waterBlock = 0;
      let ground = 0;
      let y = WORLD_MAX_Y;
      for (; y >= WORLD_MIN_Y; y--) {
        const blk = data[colBase + (y - WORLD_MIN_Y) * strideY];
        if (blk === BlockType.AIR) continue;
        if (TRANSPARENT_LUT[blk] === 1) {
          // Wasser merken, Laub/Gras/Glas überspringen
          if (WATER_LUT[blk] === 1 && waterTop === NONE) {
            waterTop = y;
            waterBlock = blk;
          }
          continue;
        }
        ground = blk;
        break;
      }
      H[i] = y;
      B[i] = ground;
      WT[i] = waterTop;
      WB[i] = waterBlock;
    }
  }

  const emit = (
    pool: GeometryBuilderPool,
    face: number,
    bx: number, by: number, bz: number,
    sx: number, sy: number, sz: number,
    block: number,
    light: number,
  ) => {
    const v = pool.vertexCount;
    if (v + 4 >= pool.maxVertices) return;
    const shade = FACE_LIGHTS[face] * light;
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
      col[vi] = shade; col[vi + 1] = shade; col[vi + 2] = shade;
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

      // Unter Wasser: Boden abdunkeln (wie das Himmelslicht-Dämpfen im echten Mesh)
      const light = waterTop === NONE ? 1 : Math.max(0.45, 1 - 0.07 * (waterTop - h + 1));

      emit(opaquePool, 0, x, h, z, step, 1, step, b, light);

      const hE = gx + 1 < n ? (B[i + 1] ? H[i + 1] : h) : h - EDGE_DROP;
      const hW = gx > 0 ? (B[i - 1] ? H[i - 1] : h) : h - EDGE_DROP;
      const hS = gz + 1 < n ? (B[i + n] ? H[i + n] : h) : h - EDGE_DROP;
      const hN = gz > 0 ? (B[i - n] ? H[i - n] : h) : h - EDGE_DROP;
      if (h > hE) emit(opaquePool, 2, x, hE + 1, z, step, h - hE, step, b, light);
      if (h > hW) emit(opaquePool, 3, x, hW + 1, z, step, h - hW, step, b, light);
      if (h > hS) emit(opaquePool, 4, x, hS + 1, z, step, h - hS, step, b, light);
      if (h > hN) emit(opaquePool, 5, x, hN + 1, z, step, h - hN, step, b, light);

      if (waterTop !== NONE) {
        emit(waterPool, 0, x, waterTop, z, step, WATER_TOP, step, WB[i], 1);
      }
    }
  }

  return { opaque: opaquePool.toBuffers(), transparent: waterPool.toBuffers() };
}
