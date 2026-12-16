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

const farPool = new GeometryBuilderPool(16384);
const EDGE_DROP = 6; // Seitenwand am Chunk-Rand (Nachbarhöhe unbekannt)

/**
 * Billiges Far-LOD: nur Oberfläche als Heightmap (step x step Blöcke pro Zelle),
 * kein Licht-BFS, keine Höhlen, keine Bäume/Pflanzen, kein transparentes Mesh.
 */
export function buildChunkGeometryFar(
  cx: number,
  cz: number,
  data: ChunkData,
  step = 2,
): ChunkGeometryData {
  initLookupTables();
  farPool.reset();

  const n = CHUNK_SIZE / step;
  const strideY = CHUNK_SIZE;
  const strideZ = CHUNK_SIZE * WORLD_HEIGHT;
  const H = new Int16Array(n * n);
  const B = new Uint8Array(n * n);
  const half = step >> 1;

  for (let gz = 0; gz < n; gz++) {
    for (let gx = 0; gx < n; gx++) {
      const colBase = (gz * step + half) * strideZ + (gx * step + half);
      let y = WORLD_MAX_Y;
      let b = 0;
      for (; y >= WORLD_MIN_Y; y--) {
        b = data[colBase + (y - WORLD_MIN_Y) * strideY];
        if (b !== BlockType.AIR && (TRANSPARENT_LUT[b] === 0 || WATER_LUT[b] === 1)) break;
        b = 0;
      }
      H[gz * n + gx] = y;
      B[gz * n + gx] = b;
    }
  }

  const pos = farPool.positions;
  const norm = farPool.normals;
  const col = farPool.colors;
  const uvs = farPool.uvs;
  const idxOut = farPool.indices;

  const emit = (
    face: number,
    bx: number, by: number, bz: number,
    sx: number, sy: number, sz: number,
    block: number,
  ) => {
    const v = farPool.vertexCount;
    if (v + 4 >= farPool.maxVertices) return;
    const shade = FACE_LIGHTS[face];
    const nx = FACE_DIRS[face * 3];
    const ny = FACE_DIRS[face * 3 + 1];
    const nz = FACE_DIRS[face * 3 + 2];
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
    for (let u = 0; u < 8; u++) uvs[us + u] = UV_LUT[uo + u];
    const i = (v / 4) * 6;
    idxOut[i] = v; idxOut[i + 1] = v + 1; idxOut[i + 2] = v + 2;
    idxOut[i + 3] = v; idxOut[i + 4] = v + 2; idxOut[i + 5] = v + 3;
    farPool.vertexCount += 4;
  };

  const ox = cx * CHUNK_SIZE;
  const oz = cz * CHUNK_SIZE;

  for (let gz = 0; gz < n; gz++) {
    for (let gx = 0; gx < n; gx++) {
      const i = gz * n + gx;
      const b = B[i];
      if (b === BlockType.AIR) continue;
      const h = H[i];
      const x = ox + gx * step;
      const z = oz + gz * step;

      emit(0, x, h, z, step, 1, step, b); // Oberseite

      const hE = gx + 1 < n ? H[i + 1] : h - EDGE_DROP;
      const hW = gx > 0 ? H[i - 1] : h - EDGE_DROP;
      const hS = gz + 1 < n ? H[i + n] : h - EDGE_DROP;
      const hN = gz > 0 ? H[i - n] : h - EDGE_DROP;
      if (h > hE) emit(2, x, hE + 1, z, step, h - hE, step, b);
      if (h > hW) emit(3, x, hW + 1, z, step, h - hW, step, b);
      if (h > hS) emit(4, x, hS + 1, z, step, h - hS, step, b);
      if (h > hN) emit(5, x, hN + 1, z, step, h - hN, step, b);
    }
  }

  return { opaque: farPool.toBuffers(), transparent: null };
}
