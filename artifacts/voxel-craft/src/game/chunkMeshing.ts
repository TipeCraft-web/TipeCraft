import { BlockType, isSolid, isTransparent } from './blocks';
import {
  CHUNK_SIZE,
  DEFAULT_CHUNK_RENDER_MIN_Y,
  SEA_LEVEL,
  worldManager,
  WORLD_HEIGHT,
  WORLD_MAX_Y,
  WORLD_MIN_Y,
  type ChunkData,
} from './worldGen';

export interface ChunkGeometryBuffers {
  positions: Float32Array;
  normals: Float32Array;
  colors: Float32Array;
  uvs: Float32Array;
  indices: Uint32Array;
}

export interface ChunkGeometryData {
  opaque: ChunkGeometryBuffers | null;
  transparent: ChunkGeometryBuffers | null;
}

const FACE_DIRS = new Int8Array([
  0,  1,  0, // 0: Top (+Y)
  0, -1,  0, // 1: Bottom (-Y)
  1,  0,  0, // 2: East (+X)
 -1,  0,  0, // 3: West (-X)
  0,  0,  1, // 4: South (+Z)
  0,  0, -1, // 5: North (-Z)
]);

const FACE_LIGHTS = new Float32Array([1.0, 0.78, 0.90, 0.90, 0.84, 0.84]);

const FACE_CORNERS = new Uint8Array([
  0,1,0, 0,1,1, 1,1,1, 1,1,0, // Top
  0,0,0, 1,0,0, 1,0,1, 0,0,1, // Bottom
  1,0,0, 1,1,0, 1,1,1, 1,0,1, // East
  0,0,1, 0,1,1, 0,1,0, 0,0,0, // West
  0,0,1, 1,0,1, 1,1,1, 0,1,1, // South
  1,0,0, 0,0,0, 0,1,0, 1,1,0, // North
]);

// Pre-allocated Buffer-Pool (verhindert Garbage Collection Ruckler)
const MAX_VERTICES = 131072;

class GeometryBuilderPool {
  positions = new Float32Array(MAX_VERTICES * 3);
  normals = new Float32Array(MAX_VERTICES * 3);
  colors = new Float32Array(MAX_VERTICES * 3);
  uvs = new Float32Array(MAX_VERTICES * 2);
  indices = new Uint32Array((MAX_VERTICES / 4) * 6);
  vertexCount = 0;

  reset() {
    this.vertexCount = 0;
  }

  toBuffers(): ChunkGeometryBuffers | null {
    if (this.vertexCount === 0) return null;
    const vCount = this.vertexCount;
    const iCount = (vCount / 4) * 6;
    return {
      positions: this.positions.slice(0, vCount * 3),
      normals: this.normals.slice(0, vCount * 3),
      colors: this.colors.slice(0, vCount * 3),
      uvs: this.uvs.slice(0, vCount * 2),
      indices: this.indices.slice(0, iCount),
    };
  }
}

const opaquePool = new GeometryBuilderPool();
const transparentPool = new GeometryBuilderPool();

const MAX_BLOCK_TYPES = 256;
const SOLID_LUT = new Uint8Array(MAX_BLOCK_TYPES);
const TRANSPARENT_LUT = new Uint8Array(MAX_BLOCK_TYPES);
const UV_LUT = new Float32Array(MAX_BLOCK_TYPES * 6 * 8);
let lutsInitialized = false;

function initLookupTables() {
  if (lutsInitialized) return;
  for (let b = 0; b < MAX_BLOCK_TYPES; b++) {
    const block = b as BlockType;
    SOLID_LUT[b] = isSolid(block) ? 1 : 0;
    TRANSPARENT_LUT[b] = isTransparent(block) ? 1 : 0;

    for (let faceIndex = 0; faceIndex < 6; faceIndex++) {
      const variant = faceIndex === 0 ? 0 : faceIndex === 1 ? 2 : 1;
      const col = (b % 16) * 3 + variant;
      const row = Math.floor(b / 16);
      const u = col / 48;
      const v = 1 - (row + 1) / 16;
      const w = 1 / 48;
      const h = 1 / 16;

      const base = (b * 6 + faceIndex) * 8;
      if (faceIndex === 4 || faceIndex === 5) {
        UV_LUT[base]     = u;     UV_LUT[base + 1] = v;
        UV_LUT[base + 2] = u + w; UV_LUT[base + 3] = v;
        UV_LUT[base + 4] = u + w; UV_LUT[base + 5] = v + h;
        UV_LUT[base + 6] = u;     UV_LUT[base + 7] = v + h;
      } else {
        UV_LUT[base]     = u;     UV_LUT[base + 1] = v;
        UV_LUT[base + 2] = u;     UV_LUT[base + 3] = v + h;
        UV_LUT[base + 4] = u + w; UV_LUT[base + 5] = v + h;
        UV_LUT[base + 6] = u + w; UV_LUT[base + 7] = v;
      }
    }
  }
  lutsInitialized = true;
}

export function buildChunkGeometryData(
  cx: number,
  cz: number,
  data: ChunkData,
  renderMinY = worldManager.getChunkRenderMinY(cx, cz) ?? DEFAULT_CHUNK_RENDER_MIN_Y,
): ChunkGeometryData {
  initLookupTables();
  opaquePool.reset();
  transparentPool.reset();

  // Nachbar-Chunks einmalig holen (spart tausende Map-Lookups & Modulo-Rechnungen)
  const chunkEast  = worldManager.getOrGenerateChunk(cx + 1, cz);
  const chunkWest  = worldManager.getOrGenerateChunk(cx - 1, cz);
  const chunkSouth = worldManager.getOrGenerateChunk(cx, cz + 1);
  const chunkNorth = worldManager.getOrGenerateChunk(cx, cz - 1);

  const originX = cx * CHUNK_SIZE;
  const originZ = cz * CHUNK_SIZE;
  const maxLocal = CHUNK_SIZE - 1;
  const strideY = CHUNK_SIZE;
  const strideZ = CHUNK_SIZE * WORLD_HEIGHT;

  // Schleifenreihenfolge exakt an blockIndex(lx, y, lz) angepasst: lz -> y -> lx
  for (let lz = 0; lz < CHUNK_SIZE; lz++) {
    const wz = originZ + lz;
    const zBase = lz * strideZ;
    const isNorthEdge = lz === 0;
    const isSouthEdge = lz === maxLocal;

    let emptyRowsAbove = 0;

    for (let y = renderMinY; y <= WORLD_MAX_Y; y++) {
      const yOffset = (y - WORLD_MIN_Y) * strideY;
      let idx = zBase + yOffset;
      let rowHasBlocks = false;

      for (let lx = 0; lx < CHUNK_SIZE; lx++, idx++) {
        const block = data[idx];
        if (block === BlockType.AIR) continue;

        rowHasBlocks = true;
        const wx = originX + lx;
        const isTrans = TRANSPARENT_LUT[block] === 1;
        const pool = isTrans ? transparentPool : opaquePool;

        for (let faceIndex = 0; faceIndex < 6; faceIndex++) {
          let neighbor: number;

          switch (faceIndex) {
            case 0: // Top (+Y)
              neighbor = y === WORLD_MAX_Y ? BlockType.AIR : data[idx + strideY];
              break;
            case 1: // Bottom (-Y)
              neighbor = y === WORLD_MIN_Y ? BlockType.BEDROCK : data[idx - strideY];
              break;
            case 2: // East (+X)
              neighbor = lx === maxLocal
                ? chunkEast[zBase + yOffset]
                : data[idx + 1];
              break;
            case 3: // West (-X)
              neighbor = lx === 0
                ? chunkWest[zBase + yOffset + maxLocal]
                : data[idx - 1];
              break;
            case 4: // South (+Z)
              neighbor = isSouthEdge
                ? chunkSouth[yOffset + lx]
                : data[idx + strideZ];
              break;
            default: // North (-Z)
              neighbor = isNorthEdge
                ? chunkNorth[maxLocal * strideZ + yOffset + lx]
                : data[idx - strideZ];
              break;
          }

          const showFace = isTrans
            ? neighbor === BlockType.AIR || (SOLID_LUT[neighbor] === 1 && neighbor !== block)
            : TRANSPARENT_LUT[neighbor] === 1;

          if (!showFace) continue;

          const vStart = pool.vertexCount;
          if (vStart + 4 >= MAX_VERTICES) continue;

          const dirOffset = faceIndex * 3;
          const dx = FACE_DIRS[dirOffset];
          const dy = FACE_DIRS[dirOffset + 1];
          const dz = FACE_DIRS[dirOffset + 2];
          const light = FACE_LIGHTS[faceIndex];
          const cornerOffset = faceIndex * 12;
          const uvOffset = (block * 6 + faceIndex) * 8;

          const pos = pool.positions;
          const norm = pool.normals;
          const col = pool.colors;
          const uvs = pool.uvs;
          const idxBuf = pool.indices;

          for (let c = 0; c < 4; c++) {
            const vIdx = (vStart + c) * 3;
            const cIdx = cornerOffset + c * 3;

            pos[vIdx]     = wx + FACE_CORNERS[cIdx];
            pos[vIdx + 1] = y  + FACE_CORNERS[cIdx + 1];
            pos[vIdx + 2] = wz + FACE_CORNERS[cIdx + 2];

            norm[vIdx]     = dx;
            norm[vIdx + 1] = dy;
            norm[vIdx + 2] = dz;

            col[vIdx]     = light;
            col[vIdx + 1] = light;
            col[vIdx + 2] = light;
          }

          const uvStart = vStart * 2;
          for (let u = 0; u < 8; u++) {
            uvs[uvStart + u] = UV_LUT[uvOffset + u];
          }

          const iStart = (vStart / 4) * 6;
          idxBuf[iStart]     = vStart;
          idxBuf[iStart + 1] = vStart + 1;
          idxBuf[iStart + 2] = vStart + 2;
          idxBuf[iStart + 3] = vStart;
          idxBuf[iStart + 4] = vStart + 2;
          idxBuf[iStart + 5] = vStart + 3;

          pool.vertexCount += 4;
        }
      }

      // Early-Exit nach oben: Wenn über dem Meeresspiegel 32 Schichten komplett leer sind,
      // kommt in dieser Spalte nichts mehr (spart ~400 leere Y-Durchläufe bis Y=512).
      if (y > SEA_LEVEL) {
        if (!rowHasBlocks) {
          emptyRowsAbove++;
          if (emptyRowsAbove > 32) break;
        } else {
          emptyRowsAbove = 0;
        }
      }
    }
  }

  return {
    opaque: opaquePool.toBuffers(),
    transparent: transparentPool.toBuffers(),
  };
}

