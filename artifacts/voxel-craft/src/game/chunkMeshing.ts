import {
  BlockType,
  getBlockLightEmission,
  isSolid,
  isTransparent,
  isWaterBlock,
  getWaterLevel,
  isLavaBlock,
  getLavaLevel,
} from './blocks';
import {
  CHUNK_SIZE,
  DEFAULT_CHUNK_RENDER_MIN_Y,
  SEA_LEVEL,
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

export interface MeshBuildInput {
  cx: number;
  cz: number;
  /** 3x3 Grid: Index = (dz + 1) * 3 + (dx + 1), Center = 4 */
  neighbors: (ChunkData | null)[];
  renderMinY?: number;
}

const FACE_DIRS = new Int8Array([
  0,  1,  0, // 0: Top
  0, -1,  0, // 1: Bottom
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
const WATER_LUT = new Uint8Array(MAX_BLOCK_TYPES);
const WATER_HEIGHT_LUT = new Float32Array(MAX_BLOCK_TYPES);
const EMISSION_LUT = new Uint8Array(MAX_BLOCK_TYPES);
const UV_LUT = new Float32Array(MAX_BLOCK_TYPES * 6 * 8);
let lutsInitialized = false;

function initLookupTables() {
  if (lutsInitialized) return;
  for (let b = 0; b < MAX_BLOCK_TYPES; b++) {
    const block = b as BlockType;
    SOLID_LUT[b] = isSolid(block) ? 1 : 0;
    TRANSPARENT_LUT[b] = isTransparent(block) ? 1 : 0;
    EMISSION_LUT[b] = getBlockLightEmission(block);
    const isWater = isWaterBlock(block);
    const isLava = isLavaBlock(block);
    WATER_LUT[b] = isWater || isLava ? 1 : 0;
    if (isWater) {
      const lvl = getWaterLevel(block);
      WATER_HEIGHT_LUT[b] = lvl === 8 ? 0.88 : Math.max(0.14, (lvl / 8) * 0.86);
    } else if (isLava) {
      const lvl = getLavaLevel(block);
      WATER_HEIGHT_LUT[b] = lvl >= 4 ? 0.88 : Math.max(0.2, (lvl / 4) * 0.8);
    } else {
      WATER_HEIGHT_LUT[b] = 1.0;
    }

    const texBlock = isWater ? BlockType.WATER : isLava ? BlockType.LAVA : b;

    for (let faceIndex = 0; faceIndex < 6; faceIndex++) {
      const variant = faceIndex === 0 ? 0 : faceIndex === 1 ? 2 : 1;
      const col = (texBlock % 16) * 3 + variant;
      const row = Math.floor(texBlock / 16);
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

const PAD = 12;
const GRID_XZ = CHUNK_SIZE + PAD * 2; // 40
const MAX_GRID_CELLS = GRID_XZ * WORLD_HEIGHT * GRID_XZ;
const lightBlockBuf = new Uint8Array(MAX_GRID_CELLS);
const skyLightBuf = new Uint8Array(MAX_GRID_CELLS);
const blockLightBuf = new Uint8Array(MAX_GRID_CELLS);
const bfsQueue = new Int32Array(MAX_GRID_CELLS);

const SKY_BRIGHTNESS = new Float32Array([
  0.06, 0.08, 0.11, 0.15, 0.20, 0.25, 0.31, 0.38,
  0.45, 0.53, 0.61, 0.70, 0.79, 0.87, 0.94, 1.00,
]);

const BLOCK_BRIGHTNESS = new Float32Array([
  0.00, 0.14, 0.22, 0.31, 0.40, 0.50, 0.60, 0.70,
  0.80, 0.90, 1.00, 1.12, 1.24, 1.38, 1.52, 1.68,
]);

export function buildChunkGeometryData({
  cx,
  cz,
  neighbors,
  renderMinY = DEFAULT_CHUNK_RENDER_MIN_Y,
}: MeshBuildInput): ChunkGeometryData {
  initLookupTables();
  opaquePool.reset();
  transparentPool.reset();

  const data = neighbors[4]!;
  const chunkNorth = neighbors[1]; // dz = -1
  const chunkWest  = neighbors[3]; // dx = -1
  const chunkEast  = neighbors[5]; // dx = +1
  const chunkSouth = neighbors[7]; // dz = +1

  const originX = cx * CHUNK_SIZE;
  const originZ = cz * CHUNK_SIZE;
  const maxLocal = CHUNK_SIZE - 1;
  const strideY = CHUNK_SIZE;
  const strideZ = CHUNK_SIZE * WORLD_HEIGHT;

  // 1. Exakte oberste nicht-leere Y-Hoehe im Chunk ermitteln
  let highestNonAirY = renderMinY;
  for (let lz = 0; lz < CHUNK_SIZE; lz++) {
    const zBase = lz * strideZ;
    for (let lx = 0; lx < CHUNK_SIZE; lx++) {
      for (let y = WORLD_MAX_Y; y > highestNonAirY; y--) {
        if (data[zBase + (y - WORLD_MIN_Y) * strideY + lx] !== BlockType.AIR) {
          highestNonAirY = y;
          break;
        }
      }
    }
  }

  const lightMinY = Math.max(WORLD_MIN_Y, renderMinY - 6);
  const lightMaxY = Math.min(WORLD_MAX_Y, highestNonAirY + 8);
  const lightHeight = lightMaxY - lightMinY + 1;
  const lStrideY = GRID_XZ;
  const lStrideZ = GRID_XZ * lightHeight;
  const totalCells = GRID_XZ * lightHeight * GRID_XZ;

  skyLightBuf.fill(0, 0, totalCells);
  blockLightBuf.fill(0, 0, totalCells);

  // 2. Kompaktes 40xHx40 Licht-Gitter aus dem 3x3 Chunk-Grid befuellen (inkl. Diagonalen!)
  let qHead = 0;
  let qTail = 0;

  for (let gz = 0; gz < GRID_XZ; gz++) {
    const lz = gz - PAD;
    const gzBase = gz * lStrideZ;
    const dzIdx = lz < 0 ? 0 : lz >= CHUNK_SIZE ? 2 : 1;
    const srcLz = lz < 0 ? lz + CHUNK_SIZE : lz >= CHUNK_SIZE ? lz - CHUNK_SIZE : lz;

    for (let gx = 0; gx < GRID_XZ; gx++) {
      const lx = gx - PAD;
      const dxIdx = lx < 0 ? 0 : lx >= CHUNK_SIZE ? 2 : 1;
      const srcLx = lx < 0 ? lx + CHUNK_SIZE : lx >= CHUNK_SIZE ? lx - CHUNK_SIZE : lx;

      const srcChunk = neighbors[dzIdx * 3 + dxIdx];

      if (srcChunk) {
        const srcColBase = srcLz * strideZ + srcLx;
        let sky = 15;
        for (let y = lightMaxY; y >= lightMinY; y--) {
          const ly = y - lightMinY;
          const lIdx = gzBase + ly * lStrideY + gx;
          const b = srcChunk[srcColBase + (y - WORLD_MIN_Y) * strideY];
          lightBlockBuf[lIdx] = b;

          const emit = EMISSION_LUT[b];
          if (emit > 0) {
            blockLightBuf[lIdx] = emit;
            bfsQueue[qTail++] = lIdx;
          }

          if (b === BlockType.AIR) {
            skyLightBuf[lIdx] = sky;
            if (sky === 15 && y < lightMaxY) {
              bfsQueue[qTail++] = lIdx | 0x40000000;
            }
          } else if (TRANSPARENT_LUT[b] === 1) {
            sky = sky > 1 ? sky - 1 : 0;
            skyLightBuf[lIdx] = sky;
            if (sky > 1) bfsQueue[qTail++] = lIdx | 0x40000000;
          } else {
            sky = 0;
          }
        }
      } else {
        for (let y = lightMaxY; y >= lightMinY; y--) {
          const ly = y - lightMinY;
          const lIdx = gzBase + ly * lStrideY + gx;
          if (y > SEA_LEVEL + 4) {
            lightBlockBuf[lIdx] = BlockType.AIR;
            skyLightBuf[lIdx] = 15;
          } else {
            lightBlockBuf[lIdx] = BlockType.STONE;
          }
        }
      }
    }
  }

  // 3. Kombinierter BFS-Durchlauf fuer Blocklicht & Himmelslicht-Streuung
  const maxGx = GRID_XZ - 1;
  const maxGz = GRID_XZ - 1;
  const maxLy = lightHeight - 1;

  while (qHead < qTail) {
    const raw = bfsQueue[qHead++];
    const isSkyEntry = (raw & 0x40000000) !== 0;
    const idx = raw & 0x3fffffff;

    const rem = idx % lStrideZ;
    const gz = (idx - rem) / lStrideZ;
    const gx = rem % lStrideY;
    const ly = (rem - gx) / lStrideY;

    if (isSkyEntry) {
      const curSky = skyLightBuf[idx];
      if (curSky <= 1) continue;
      const nextSky = curSky - 1;

      if (gx > 0) {
        const nIdx = idx - 1;
        if (TRANSPARENT_LUT[lightBlockBuf[nIdx]] === 1 && skyLightBuf[nIdx] < nextSky) {
          skyLightBuf[nIdx] = nextSky;
          if (nextSky > 1) bfsQueue[qTail++] = nIdx | 0x40000000;
        }
      }
      if (gx < maxGx) {
        const nIdx = idx + 1;
        if (TRANSPARENT_LUT[lightBlockBuf[nIdx]] === 1 && skyLightBuf[nIdx] < nextSky) {
          skyLightBuf[nIdx] = nextSky;
          if (nextSky > 1) bfsQueue[qTail++] = nIdx | 0x40000000;
        }
      }
      if (gz > 0) {
        const nIdx = idx - lStrideZ;
        if (TRANSPARENT_LUT[lightBlockBuf[nIdx]] === 1 && skyLightBuf[nIdx] < nextSky) {
          skyLightBuf[nIdx] = nextSky;
          if (nextSky > 1) bfsQueue[qTail++] = nIdx | 0x40000000;
        }
      }
      if (gz < maxGz) {
        const nIdx = idx + lStrideZ;
        if (TRANSPARENT_LUT[lightBlockBuf[nIdx]] === 1 && skyLightBuf[nIdx] < nextSky) {
          skyLightBuf[nIdx] = nextSky;
          if (nextSky > 1) bfsQueue[qTail++] = nIdx | 0x40000000;
        }
      }
      if (ly > 0) {
        const nIdx = idx - lStrideY;
        if (TRANSPARENT_LUT[lightBlockBuf[nIdx]] === 1 && skyLightBuf[nIdx] < nextSky) {
          skyLightBuf[nIdx] = nextSky;
          if (nextSky > 1) bfsQueue[qTail++] = nIdx | 0x40000000;
        }
      }
      if (ly < maxLy) {
        const nIdx = idx + lStrideY;
        if (TRANSPARENT_LUT[lightBlockBuf[nIdx]] === 1 && skyLightBuf[nIdx] < nextSky) {
          skyLightBuf[nIdx] = nextSky;
          if (nextSky > 1) bfsQueue[qTail++] = nIdx | 0x40000000;
        }
      }
    } else {
      const curBlk = blockLightBuf[idx];
      if (curBlk <= 1) continue;
      const nextBlk = curBlk - 1;

      if (gx > 0) {
        const nIdx = idx - 1;
        if (TRANSPARENT_LUT[lightBlockBuf[nIdx]] === 1 && blockLightBuf[nIdx] < nextBlk) {
          blockLightBuf[nIdx] = nextBlk;
          if (nextBlk > 1) bfsQueue[qTail++] = nIdx;
        }
      }
      if (gx < maxGx) {
        const nIdx = idx + 1;
        if (TRANSPARENT_LUT[lightBlockBuf[nIdx]] === 1 && blockLightBuf[nIdx] < nextBlk) {
          blockLightBuf[nIdx] = nextBlk;
          if (nextBlk > 1) bfsQueue[qTail++] = nIdx;
        }
      }
      if (gz > 0) {
        const nIdx = idx - lStrideZ;
        if (TRANSPARENT_LUT[lightBlockBuf[nIdx]] === 1 && blockLightBuf[nIdx] < nextBlk) {
          blockLightBuf[nIdx] = nextBlk;
          if (nextBlk > 1) bfsQueue[qTail++] = nIdx;
        }
      }
      if (gz < maxGz) {
        const nIdx = idx + lStrideZ;
        if (TRANSPARENT_LUT[lightBlockBuf[nIdx]] === 1 && blockLightBuf[nIdx] < nextBlk) {
          blockLightBuf[nIdx] = nextBlk;
          if (nextBlk > 1) bfsQueue[qTail++] = nIdx;
        }
      }
      if (ly > 0) {
        const nIdx = idx - lStrideY;
        if (TRANSPARENT_LUT[lightBlockBuf[nIdx]] === 1 && blockLightBuf[nIdx] < nextBlk) {
          blockLightBuf[nIdx] = nextBlk;
          if (nextBlk > 1) bfsQueue[qTail++] = nIdx;
        }
      }
      if (ly < maxLy) {
        const nIdx = idx + lStrideY;
        if (TRANSPARENT_LUT[lightBlockBuf[nIdx]] === 1 && blockLightBuf[nIdx] < nextBlk) {
          blockLightBuf[nIdx] = nextBlk;
          if (nextBlk > 1) bfsQueue[qTail++] = nIdx;
        }
      }
    }
  }

  // Allokationsfreier Zugriff auf Nachbarbloecke (inkl. Diagonalen)
  const getBlockAt = (lx: number, y: number, lz: number): number => {
    if (y < WORLD_MIN_Y) return BlockType.BEDROCK;
    if (y > WORLD_MAX_Y) return BlockType.AIR;
    const dxIdx = lx < 0 ? 0 : lx >= CHUNK_SIZE ? 2 : 1;
    const dzIdx = lz < 0 ? 0 : lz >= CHUNK_SIZE ? 2 : 1;
    const chunk = neighbors[dzIdx * 3 + dxIdx];
    if (!chunk) return BlockType.AIR;
    const sLx = lx < 0 ? lx + CHUNK_SIZE : lx >= CHUNK_SIZE ? lx - CHUNK_SIZE : lx;
    const sLz = lz < 0 ? lz + CHUNK_SIZE : lz >= CHUNK_SIZE ? lz - CHUNK_SIZE : lz;
    return chunk[sLz * strideZ + (y - WORLD_MIN_Y) * strideY + sLx];
  };

  for (let lz = 0; lz < CHUNK_SIZE; lz++) {
    const wz = originZ + lz;
    const zBase = lz * strideZ;
    const gz = lz + PAD;
    const isNorthEdge = lz === 0;
    const isSouthEdge = lz === maxLocal;

    for (let y = renderMinY; y <= highestNonAirY; y++) {
      const yOffset = (y - WORLD_MIN_Y) * strideY;
      const ly = Math.max(0, Math.min(maxLy, y - lightMinY));
      let scanIdx = zBase + yOffset;

      for (let lx = 0; lx < CHUNK_SIZE; lx++, scanIdx++) {
        const block = data[scanIdx];
        if (block === BlockType.AIR) continue;

        const wx = originX + lx;
        const gx = lx + PAD;
        const isWater = WATER_LUT[block] === 1;
        const isTrans = TRANSPARENT_LUT[block] === 1;
        const selfEmit = EMISSION_LUT[block];
        const pool = isTrans ? transparentPool : opaquePool;

        let h00 = 1.0, h01 = 1.0, h11 = 1.0, h10 = 1.0;
        if (isWater) {
          const above = y < WORLD_MAX_Y ? data[scanIdx + strideY] : BlockType.AIR;
          if (WATER_LUT[above] === 1) {
            h00 = h01 = h11 = h10 = 1.0;
          } else {
            const baseHeight = WATER_HEIGHT_LUT[block];
            const cornerWaterHeight = (dx: number, dz: number): number => {
              if (
                WATER_LUT[getBlockAt(lx + dx, y + 1, lz)] === 1 ||
                WATER_LUT[getBlockAt(lx, y + 1, lz + dz)] === 1 ||
                WATER_LUT[getBlockAt(lx + dx, y + 1, lz + dz)] === 1
              ) {
                return 1.0;
              }
              let sum = baseHeight;
              let count = 1;
              const nb1 = getBlockAt(lx + dx, y, lz);
              if (WATER_LUT[nb1] === 1) { sum += WATER_HEIGHT_LUT[nb1]; count++; }
              const nb2 = getBlockAt(lx, y, lz + dz);
              if (WATER_LUT[nb2] === 1) { sum += WATER_HEIGHT_LUT[nb2]; count++; }
              const nb3 = getBlockAt(lx + dx, y, lz + dz);
              if (WATER_LUT[nb3] === 1) { sum += WATER_HEIGHT_LUT[nb3]; count++; }
              return sum / count;
            };
            h00 = cornerWaterHeight(-1, -1);
            h01 = cornerWaterHeight(-1,  1);
            h11 = cornerWaterHeight( 1,  1);
            h10 = cornerWaterHeight( 1, -1);
          }
        }

        for (let faceIndex = 0; faceIndex < 6; faceIndex++) {
          let neighbor: number;

          switch (faceIndex) {
            case 0:
              neighbor = y === WORLD_MAX_Y ? BlockType.AIR : data[scanIdx + strideY];
              break;
            case 1:
              neighbor = y === WORLD_MIN_Y ? BlockType.BEDROCK : data[scanIdx - strideY];
              break;
            case 2:
              neighbor = lx === maxLocal
                ? (chunkEast ? chunkEast[zBase + yOffset] : BlockType.AIR)
                : data[scanIdx + 1];
              break;
            case 3:
              neighbor = lx === 0
                ? (chunkWest ? chunkWest[zBase + yOffset + maxLocal] : BlockType.AIR)
                : data[scanIdx - 1];
              break;
            case 4:
              neighbor = isSouthEdge
                ? (chunkSouth ? chunkSouth[yOffset + lx] : BlockType.AIR)
                : data[scanIdx + strideZ];
              break;
            default:
              neighbor = isNorthEdge
                ? (chunkNorth ? chunkNorth[maxLocal * strideZ + yOffset + lx] : BlockType.AIR)
                : data[scanIdx - strideZ];
              break;
          }

          let showFace: boolean;
          if (isWater) {
            if (WATER_LUT[neighbor] === 1) {
              showFace = false;
            } else {
              showFace = neighbor === BlockType.AIR || SOLID_LUT[neighbor] === 1 || TRANSPARENT_LUT[neighbor] === 1;
              if (faceIndex !== 0 && SOLID_LUT[neighbor] === 1 && TRANSPARENT_LUT[neighbor] === 0) {
                showFace = false;
              }
            }
          } else if (isTrans) {
            showFace = neighbor === BlockType.AIR || (SOLID_LUT[neighbor] === 1 && neighbor !== block);
          } else {
            showFace = TRANSPARENT_LUT[neighbor] === 1;
          }

          if (!showFace) continue;

          const vStart = pool.vertexCount;
          if (vStart + 4 >= MAX_VERTICES) continue;

          const dirOffset = faceIndex * 3;
          const dx = FACE_DIRS[dirOffset];
          const dy = FACE_DIRS[dirOffset + 1];
          const dz = FACE_DIRS[dirOffset + 2];
          const baseShade = FACE_LIGHTS[faceIndex];
          const cornerOffset = faceIndex * 12;
          const uvOffset = (block * 6 + faceIndex) * 8;

          const nGx = gx + dx;
          const nLy = Math.max(0, Math.min(maxLy, ly + dy));
          const nGz = gz + dz;
          const nLIdx = nGz * lStrideZ + nLy * lStrideY + nGx;

          const skyLvl = y + dy > lightMaxY ? 15 : skyLightBuf[nLIdx];
          const blkLvl = Math.max(selfEmit, blockLightBuf[nLIdx]);

          let r: number;
          let g: number;
          let bCol: number;

          if (selfEmit >= 14) {
            r = 1.55;
            g = 1.48;
            bCol = 1.32;
          } else if (blkLvl > 0 && blkLvl >= skyLvl) {
            const br = BLOCK_BRIGHTNESS[blkLvl];
            r = br * (0.94 + baseShade * 0.14);
            g = br * (0.85 + baseShade * 0.14);
            bCol = br * (0.68 + baseShade * 0.14);
          } else {
            const skyBr = SKY_BRIGHTNESS[skyLvl] * baseShade;
            const blkBr = BLOCK_BRIGHTNESS[blkLvl];
            r = Math.max(skyBr, blkBr * 1.05);
            g = Math.max(skyBr, blkBr * 0.94);
            bCol = Math.max(skyBr, blkBr * 0.76);
          }

          const pos = pool.positions;
          const norm = pool.normals;
          const col = pool.colors;
          const uvs = pool.uvs;
          const outIndices = pool.indices;

          for (let c = 0; c < 4; c++) {
            const vIdx = (vStart + c) * 3;
            const cIdx = cornerOffset + c * 3;
            const cxLocal = FACE_CORNERS[cIdx];
            let cyLocal = FACE_CORNERS[cIdx + 1];
            const czLocal = FACE_CORNERS[cIdx + 2];

            if (isWater && cyLocal === 1) {
              if (cxLocal === 0 && czLocal === 0) cyLocal = h00;
              else if (cxLocal === 0 && czLocal === 1) cyLocal = h01;
              else if (cxLocal === 1 && czLocal === 1) cyLocal = h11;
              else cyLocal = h10;
            }

            pos[vIdx]     = wx + cxLocal;
            pos[vIdx + 1] = y  + cyLocal;
            pos[vIdx + 2] = wz + czLocal;

            norm[vIdx]     = dx;
            norm[vIdx + 1] = dy;
            norm[vIdx + 2] = dz;

            col[vIdx]     = r;
            col[vIdx + 1] = g;
            col[vIdx + 2] = bCol;
          }

          const uvStart = vStart * 2;
          for (let u = 0; u < 8; u++) {
            uvs[uvStart + u] = UV_LUT[uvOffset + u];
          }

          const iStart = (vStart / 4) * 6;
          outIndices[iStart]     = vStart;
          outIndices[iStart + 1] = vStart + 1;
          outIndices[iStart + 2] = vStart + 2;
          outIndices[iStart + 3] = vStart;
          outIndices[iStart + 4] = vStart + 2;
          outIndices[iStart + 5] = vStart + 3;

          pool.vertexCount += 4;
        }
      }
    }
  }

  return {
    opaque: opaquePool.toBuffers(),
    transparent: transparentPool.toBuffers(),
  };
}

