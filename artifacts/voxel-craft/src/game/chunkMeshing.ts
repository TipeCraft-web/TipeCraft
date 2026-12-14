
import {
  BlockType,
  getBlockLightEmission,
  isSolid,
  isTransparent,
  isWaterBlock,
  getWaterLevel,
} from './blocks';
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
const MAX_QUADS = MAX_VERTICES >> 2;

// Einmalig vorberechneter globaler Index-Buffer (Zero-Allocation & Zero-Loop pro Quad)
const SHARED_INDICES = new Uint32Array(MAX_QUADS * 6);
for (let q = 0; q < MAX_QUADS; q++) {
  const v = q << 2;
  const i = q * 6;
  SHARED_INDICES[i]     = v;
  SHARED_INDICES[i + 1] = v + 1;
  SHARED_INDICES[i + 2] = v + 2;
  SHARED_INDICES[i + 3] = v;
  SHARED_INDICES[i + 4] = v + 2;
  SHARED_INDICES[i + 5] = v + 3;
}

class GeometryBuilderPool {
  positions = new Float32Array(MAX_VERTICES * 3);
  normals = new Float32Array(MAX_VERTICES * 3);
  colors = new Float32Array(MAX_VERTICES * 3);
  uvs = new Float32Array(MAX_VERTICES * 2);
  vertexCount = 0;

  reset() {
    this.vertexCount = 0;
  }

  toBuffers(): ChunkGeometryBuffers | null {
    const vCount = this.vertexCount;
    if (vCount === 0) return null;
    const iCount = (vCount >> 2) * 6;
    return {
      positions: this.positions.slice(0, vCount * 3),
      normals: this.normals.slice(0, vCount * 3),
      colors: this.colors.slice(0, vCount * 3),
      uvs: this.uvs.slice(0, vCount * 2),
      indices: SHARED_INDICES.slice(0, iCount),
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
// Vorberechnete Sichtbarkeits-Matrix: [block * 256 + neighbor] -> 1 oder 0 (für Nicht-Wasser)
const FACE_VISIBILITY_LUT = new Uint8Array(MAX_BLOCK_TYPES * MAX_BLOCK_TYPES);
let lutsInitialized = false;

function initLookupTables() {
  if (lutsInitialized) return;
  for (let b = 0; b < MAX_BLOCK_TYPES; b++) {
    const block = b as BlockType;
    SOLID_LUT[b] = isSolid(block) ? 1 : 0;
    TRANSPARENT_LUT[b] = isTransparent(block) ? 1 : 0;
    EMISSION_LUT[b] = getBlockLightEmission(block);
    const isWater = isWaterBlock(block);
    WATER_LUT[b] = isWater ? 1 : 0;
    if (isWater) {
      const lvl = getWaterLevel(block);
      WATER_HEIGHT_LUT[b] = lvl === 8 ? 0.88 : Math.max(0.14, (lvl / 8) * 0.86);
    } else {
      WATER_HEIGHT_LUT[b] = 1.0;
    }

    const texBlock = isWater ? BlockType.WATER : b;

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

  for (let b = 0; b < MAX_BLOCK_TYPES; b++) {
    const isTrans = TRANSPARENT_LUT[b] === 1;
    const rowOff = b << 8;
    for (let n = 0; n < MAX_BLOCK_TYPES; n++) {
      if (isTrans) {
        FACE_VISIBILITY_LUT[rowOff + n] =
          n === BlockType.AIR || (SOLID_LUT[n] === 1 && n !== b) ? 1 : 0;
      } else {
        FACE_VISIBILITY_LUT[rowOff + n] = TRANSPARENT_LUT[n];
      }
    }
  }

  lutsInitialized = true;
}

// GRID_XZ auf Zweierpotenz (32) ausgelegt -> Bit-Shifts statt Division/Modulo im BFS
// Bei CHUNK_SIZE = 16 ergibt PAD = 8 (ausreichend für max. Lichtradius 15 im Nachbar-Overlap)
const GRID_SHIFT = 5; // 2^5 = 32
const GRID_XZ = 1 << GRID_SHIFT; // 32
const GRID_MASK = GRID_XZ - 1; // 31
const PAD = (GRID_XZ - CHUNK_SIZE) >> 1; // 8 (bei CHUNK_SIZE=16)

// Fallback falls CHUNK_SIZE > 16 ist:
const EFFECTIVE_PAD = CHUNK_SIZE === 16 ? 8 : 12;
const EFFECTIVE_GRID_XZ = CHUNK_SIZE + EFFECTIVE_PAD * 2;
const USE_BIT_SHIFTS = EFFECTIVE_GRID_XZ === 32;

const MAX_GRID_CELLS = EFFECTIVE_GRID_XZ * WORLD_HEIGHT * EFFECTIVE_GRID_XZ;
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

// Vorberechnete Farb-LUTs für den Hot-Loop: [skyLvl * 16 * 6 + blkLvl * 6 + faceIndex]
const COLOR_R_LUT = new Float32Array(16 * 16 * 6);
const COLOR_G_LUT = new Float32Array(16 * 16 * 6);
const COLOR_B_LUT = new Float32Array(16 * 16 * 6);
let colorLutInitialized = false;

function initColorLut() {
  if (colorLutInitialized) return;
  for (let skyLvl = 0; skyLvl < 16; skyLvl++) {
    for (let blkLvl = 0; blkLvl < 16; blkLvl++) {
      for (let faceIndex = 0; faceIndex < 6; faceIndex++) {
        const baseShade = FACE_LIGHTS[faceIndex];
        const idx = ((skyLvl << 4) | blkLvl) * 6 + faceIndex;
        if (blkLvl > 0 && blkLvl >= skyLvl) {
          const br = BLOCK_BRIGHTNESS[blkLvl];
          COLOR_R_LUT[idx] = br * (0.94 + baseShade * 0.14);
          COLOR_G_LUT[idx] = br * (0.85 + baseShade * 0.14);
          COLOR_B_LUT[idx] = br * (0.68 + baseShade * 0.14);
        } else {
          const skyBr = SKY_BRIGHTNESS[skyLvl] * baseShade;
          const blkBr = BLOCK_BRIGHTNESS[blkLvl];
          COLOR_R_LUT[idx] = Math.max(skyBr, blkBr * 1.05);
          COLOR_G_LUT[idx] = Math.max(skyBr, blkBr * 0.94);
          COLOR_B_LUT[idx] = Math.max(skyBr, blkBr * 0.76);
        }
      }
    }
  }
  colorLutInitialized = true;
}

export function buildChunkGeometryData(
  cx: number,
  cz: number,
  data: ChunkData,
  renderMinY = worldManager.getChunkRenderMinY(cx, cz) ?? DEFAULT_CHUNK_RENDER_MIN_Y,
): ChunkGeometryData {
  initLookupTables();
  initColorLut();
  opaquePool.reset();
  transparentPool.reset();

  const chunkEast  = worldManager.getOrGenerateChunk(cx + 1, cz);
  const chunkWest  = worldManager.getOrGenerateChunk(cx - 1, cz);
  const chunkSouth = worldManager.getOrGenerateChunk(cx, cz + 1);
  const chunkNorth = worldManager.getOrGenerateChunk(cx, cz - 1);

  const originX = cx * CHUNK_SIZE;
  const originZ = cz * CHUNK_SIZE;
  const maxLocal = CHUNK_SIZE - 1;
  const strideY = CHUNK_SIZE;
  const strideZ = CHUNK_SIZE * WORLD_HEIGHT;

  // 1. Exakte oberste nicht-leere Y-Höhe im Chunk ermitteln
  let highestNonAirY = renderMinY;
  for (let lz = 0; lz < CHUNK_SIZE; lz++) {
    const zBase = lz * strideZ;
    for (let lx = 0; lx < CHUNK_SIZE; lx++) {
      const colBase = zBase + lx;
      for (let y = WORLD_MAX_Y; y > highestNonAirY; y--) {
        if (data[colBase + (y - WORLD_MIN_Y) * strideY] !== BlockType.AIR) {
          highestNonAirY = y;
          break;
        }
      }
    }
  }

  const lightMinY = Math.max(WORLD_MIN_Y, renderMinY - 6);
  const lightMaxY = Math.min(WORLD_MAX_Y, highestNonAirY + 8);
  const lightHeight = lightMaxY - lightMinY + 1;
  const lStrideY = EFFECTIVE_GRID_XZ;
  const lStrideZ = EFFECTIVE_GRID_XZ * lightHeight;
  const totalCells = EFFECTIVE_GRID_XZ * lightHeight * EFFECTIVE_GRID_XZ;

  skyLightBuf.fill(0, 0, totalCells);
  blockLightBuf.fill(0, 0, totalCells);

  // 2. Kompaktes Licht-Gitter befüllen
  let qHead = 0;
  let qTail = 0;

  for (let gz = 0; gz < EFFECTIVE_GRID_XZ; gz++) {
    const lz = gz - EFFECTIVE_PAD;
    const gzBase = gz * lStrideZ;

    let zChunk: ChunkData | null = null;
    let srcLz = lz;
    const inZ = lz >= 0 && lz < CHUNK_SIZE;
    if (inZ) {
      zChunk = data;
    } else if (lz < 0) {
      zChunk = chunkNorth;
      srcLz = lz + CHUNK_SIZE;
    } else {
      zChunk = chunkSouth;
      srcLz = lz - CHUNK_SIZE;
    }

    for (let gx = 0; gx < EFFECTIVE_GRID_XZ; gx++) {
      const lx = gx - EFFECTIVE_PAD;
      let srcChunk: ChunkData | null = zChunk;
      let srcLx = lx;

      if (lx < 0) {
        srcChunk = inZ ? chunkWest : null;
        srcLx = lx + CHUNK_SIZE;
      } else if (lx >= CHUNK_SIZE) {
        srcChunk = inZ ? chunkEast : null;
        srcLx = lx - CHUNK_SIZE;
      }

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

  // 3. Hochoptimierter BFS-Durchlauf (Bit-Shifts wenn GRID_XZ === 32)
  const maxGx = EFFECTIVE_GRID_XZ - 1;
  const maxGz = EFFECTIVE_GRID_XZ - 1;
  const maxLy = lightHeight - 1;

  while (qHead < qTail) {
    const raw = bfsQueue[qHead++];
    const isSkyEntry = (raw & 0x40000000) !== 0;
    const idx = raw & 0x3fffffff;

    let gx: number;
    let ly: number;
    let gz: number;

    if (USE_BIT_SHIFTS) {
      gx = idx & GRID_MASK;
      const yz = idx >> GRID_SHIFT;
      ly = yz % lightHeight;
      gz = (yz - ly) / lightHeight;
    } else {
      const rem = idx % lStrideZ;
      gz = (idx - rem) / lStrideZ;
      gx = rem % lStrideY;
      ly = (rem - gx) / lStrideY;
    }

    if (isSkyEntry) {
      const curSky = skyLightBuf[idx];
      if (curSky <= 1) continue;
      const nextSky = curSky - 1;
      const pushFlag = nextSky > 1;

      if (gx > 0) {
        const nIdx = idx - 1;
        if (TRANSPARENT_LUT[lightBlockBuf[nIdx]] === 1 && skyLightBuf[nIdx] < nextSky) {
          skyLightBuf[nIdx] = nextSky;
          if (pushFlag) bfsQueue[qTail++] = nIdx | 0x40000000;
        }
      }
      if (gx < maxGx) {
        const nIdx = idx + 1;
        if (TRANSPARENT_LUT[lightBlockBuf[nIdx]] === 1 && skyLightBuf[nIdx] < nextSky) {
          skyLightBuf[nIdx] = nextSky;
          if (pushFlag) bfsQueue[qTail++] = nIdx | 0x40000000;
        }
      }
      if (gz > 0) {
        const nIdx = idx - lStrideZ;
        if (TRANSPARENT_LUT[lightBlockBuf[nIdx]] === 1 && skyLightBuf[nIdx] < nextSky) {
          skyLightBuf[nIdx] = nextSky;
          if (pushFlag) bfsQueue[qTail++] = nIdx | 0x40000000;
        }
      }
      if (gz < maxGz) {
        const nIdx = idx + lStrideZ;
        if (TRANSPARENT_LUT[lightBlockBuf[nIdx]] === 1 && skyLightBuf[nIdx] < nextSky) {
          skyLightBuf[nIdx] = nextSky;
          if (pushFlag) bfsQueue[qTail++] = nIdx | 0x40000000;
        }
      }
      if (ly > 0) {
        const nIdx = idx - lStrideY;
        if (TRANSPARENT_LUT[lightBlockBuf[nIdx]] === 1 && skyLightBuf[nIdx] < nextSky) {
          skyLightBuf[nIdx] = nextSky;
          if (pushFlag) bfsQueue[qTail++] = nIdx | 0x40000000;
        }
      }
      if (ly < maxLy) {
        const nIdx = idx + lStrideY;
        if (TRANSPARENT_LUT[lightBlockBuf[nIdx]] === 1 && skyLightBuf[nIdx] < nextSky) {
          skyLightBuf[nIdx] = nextSky;
          if (pushFlag) bfsQueue[qTail++] = nIdx | 0x40000000;
        }
      }
    } else {
      const curBlk = blockLightBuf[idx];
      if (curBlk <= 1) continue;
      const nextBlk = curBlk - 1;
      const pushFlag = nextBlk > 1;

      if (gx > 0) {
        const nIdx = idx - 1;
        if (TRANSPARENT_LUT[lightBlockBuf[nIdx]] === 1 && blockLightBuf[nIdx] < nextBlk) {
          blockLightBuf[nIdx] = nextBlk;
          if (pushFlag) bfsQueue[qTail++] = nIdx;
        }
      }
      if (gx < maxGx) {
        const nIdx = idx + 1;
        if (TRANSPARENT_LUT[lightBlockBuf[nIdx]] === 1 && blockLightBuf[nIdx] < nextBlk) {
          blockLightBuf[nIdx] = nextBlk;
          if (pushFlag) bfsQueue[qTail++] = nIdx;
        }
      }
      if (gz > 0) {
        const nIdx = idx - lStrideZ;
        if (TRANSPARENT_LUT[lightBlockBuf[nIdx]] === 1 && blockLightBuf[nIdx] < nextBlk) {
          blockLightBuf[nIdx] = nextBlk;
          if (pushFlag) bfsQueue[qTail++] = nIdx;
        }
      }
      if (gz < maxGz) {
        const nIdx = idx + lStrideZ;
        if (TRANSPARENT_LUT[lightBlockBuf[nIdx]] === 1 && blockLightBuf[nIdx] < nextBlk) {
          blockLightBuf[nIdx] = nextBlk;
          if (pushFlag) bfsQueue[qTail++] = nIdx;
        }
      }
      if (ly > 0) {
        const nIdx = idx - lStrideY;
        if (TRANSPARENT_LUT[lightBlockBuf[nIdx]] === 1 && blockLightBuf[nIdx] < nextBlk) {
          blockLightBuf[nIdx] = nextBlk;
          if (pushFlag) bfsQueue[qTail++] = nIdx;
        }
      }
      if (ly < maxLy) {
        const nIdx = idx + lStrideY;
        if (TRANSPARENT_LUT[lightBlockBuf[nIdx]] === 1 && blockLightBuf[nIdx] < nextBlk) {
          blockLightBuf[nIdx] = nextBlk;
          if (pushFlag) bfsQueue[qTail++] = nIdx;
        }
      }
    }
  }

  // Inline-Hilfsfunktion ohne Closure-Allokationen für Wasser-Ecken
  const getBlockFast = (lx: number, y: number, lz: number): number => {
    if (y < WORLD_MIN_Y) return BlockType.BEDROCK;
    if (y > WORLD_MAX_Y) return BlockType.AIR;
    const yOff = (y - WORLD_MIN_Y) * strideY;
    if (lx >= 0 && lx < CHUNK_SIZE) {
      if (lz >= 0 && lz < CHUNK_SIZE) return data[lz * strideZ + yOff + lx];
      if (lz >= CHUNK_SIZE) return chunkSouth[(lz - CHUNK_SIZE) * strideZ + yOff + lx];
      return chunkNorth[(lz + CHUNK_SIZE) * strideZ + yOff + lx];
    }
    if (lz >= 0 && lz < CHUNK_SIZE) {
      if (lx >= CHUNK_SIZE) return chunkEast[lz * strideZ + yOff + (lx - CHUNK_SIZE)];
      return chunkWest[lz * strideZ + yOff + (lx + CHUNK_SIZE)];
    }
    return BlockType.AIR;
  };

  // GC-freie Wasser-Eckenhöhenberechnung (keine temporären Arrays)
  const calcCornerWaterHeight = (
    lx: number,
    y: number,
    lz: number,
    baseHeight: number,
    dx: number,
    dz: number,
  ): number => {
    const nb1Above = getBlockFast(lx + dx, y + 1, lz);
    if (WATER_LUT[nb1Above] === 1) return 1.0;
    const nb2Above = getBlockFast(lx, y + 1, lz + dz);
    if (WATER_LUT[nb2Above] === 1) return 1.0;
    const nb3Above = getBlockFast(lx + dx, y + 1, lz + dz);
    if (WATER_LUT[nb3Above] === 1) return 1.0;

    let sum = baseHeight;
    let count = 1;

    const nb1 = getBlockFast(lx + dx, y, lz);
    if (WATER_LUT[nb1] === 1) {
      sum += WATER_HEIGHT_LUT[nb1];
      count++;
    }
    const nb2 = getBlockFast(lx, y, lz + dz);
    if (WATER_LUT[nb2] === 1) {
      sum += WATER_HEIGHT_LUT[nb2];
      count++;
    }
    const nb3 = getBlockFast(lx + dx, y, lz + dz);
    if (WATER_LUT[nb3] === 1) {
      sum += WATER_HEIGHT_LUT[nb3];
      count++;
    }
    return sum / count;
  };

  // 4. Mesh-Aufbau
  for (let lz = 0; lz < CHUNK_SIZE; lz++) {
    const wz = originZ + lz;
    const zBase = lz * strideZ;
    const gz = lz + EFFECTIVE_PAD;
    const gzOff = gz * lStrideZ;
    const isNorthEdge = lz === 0;
    const isSouthEdge = lz === maxLocal;

    for (let y = renderMinY; y <= highestNonAirY; y++) {
      const yOffset = (y - WORLD_MIN_Y) * strideY;
      const ly = y < lightMinY ? 0 : y > lightMaxY ? maxLy : y - lightMinY;
      const yzOff = gzOff + ly * lStrideY;
      let scanIdx = zBase + yOffset;

      for (let lx = 0; lx < CHUNK_SIZE; lx++, scanIdx++) {
        const block = data[scanIdx];
        if (block === BlockType.AIR) continue;

        const wx = originX + lx;
        const gx = lx + EFFECTIVE_PAD;
        const centerLIdx = yzOff + gx;

        const isWater = WATER_LUT[block] === 1;
        const isTrans = TRANSPARENT_LUT[block] === 1;
        const selfEmit = EMISSION_LUT[block];
        const pool = isTrans ? transparentPool : opaquePool;
        const visRow = block << 8;
        const blockUvBase = block * 48; // 6 faces * 8 floats

        let h00 = 1.0, h01 = 1.0, h11 = 1.0, h10 = 1.0;
        if (isWater) {
          const above = y < WORLD_MAX_Y ? data[scanIdx + strideY] : BlockType.AIR;
          if (WATER_LUT[above] === 0) {
            const baseH = WATER_HEIGHT_LUT[block];
            h00 = calcCornerWaterHeight(lx, y, lz, baseH, -1, -1);
            h01 = calcCornerWaterHeight(lx, y, lz, baseH, -1,  1);
            h11 = calcCornerWaterHeight(lx, y, lz, baseH,  1,  1);
            h10 = calcCornerWaterHeight(lx, y, lz, baseH,  1, -1);
          }
        }

        const pos = pool.positions;
        const norm = pool.normals;
        const col = pool.colors;
        const uvs = pool.uvs;

        for (let faceIndex = 0; faceIndex < 6; faceIndex++) {
          let neighbor: number;
          let nLIdx: number;

          switch (faceIndex) {
            case 0: // Top (+Y)
              neighbor = y === WORLD_MAX_Y ? BlockType.AIR : data[scanIdx + strideY];
              nLIdx = ly < maxLy ? centerLIdx + lStrideY : centerLIdx;
              break;
            case 1: // Bottom (-Y)
              neighbor = y === WORLD_MIN_Y ? BlockType.BEDROCK : data[scanIdx - strideY];
              nLIdx = ly > 0 ? centerLIdx - lStrideY : centerLIdx;
              break;
            case 2: // East (+X)
              neighbor = lx === maxLocal
                ? chunkEast[zBase + yOffset]
                : data[scanIdx + 1];
              nLIdx = centerLIdx + 1;
              break;
            case 3: // West (-X)
              neighbor = lx === 0
                ? chunkWest[zBase + yOffset + maxLocal]
                : data[scanIdx - 1];
              nLIdx = centerLIdx - 1;
              break;
            case 4: // South (+Z)
              neighbor = isSouthEdge
                ? chunkSouth[yOffset + lx]
                : data[scanIdx + strideZ];
              nLIdx = centerLIdx + lStrideZ;
              break;
            default: // North (-Z)
              neighbor = isNorthEdge
                ? chunkNorth[maxLocal * strideZ + yOffset + lx]
                : data[scanIdx - strideZ];
              nLIdx = centerLIdx - lStrideZ;
              break;
          }

          if (isWater) {
            if (WATER_LUT[neighbor] === 1) continue;
            if (faceIndex !== 0 && SOLID_LUT[neighbor] === 1 && TRANSPARENT_LUT[neighbor] === 0) {
              continue;
            }
          } else {
            if (FACE_VISIBILITY_LUT[visRow + neighbor] === 0) continue;
          }

          const vStart = pool.vertexCount;
          if (vStart + 4 >= MAX_VERTICES) break;

          const dirOffset = faceIndex * 3;
          const dx = FACE_DIRS[dirOffset];
          const dy = FACE_DIRS[dirOffset + 1];
          const dz = FACE_DIRS[dirOffset + 2];

          const skyLvl = y + dy > lightMaxY ? 15 : skyLightBuf[nLIdx];
          const nBlk = blockLightBuf[nLIdx];
          const blkLvl = selfEmit > nBlk ? selfEmit : nBlk;

          let r: number;
          let g: number;
          let bCol: number;

          if (selfEmit >= 14) {
            r = 1.55;
            g = 1.48;
            bCol = 1.32;
          } else {
            const cIdx = ((skyLvl << 4) | blkLvl) * 6 + faceIndex;
            r = COLOR_R_LUT[cIdx];
            g = COLOR_G_LUT[cIdx];
            bCol = COLOR_B_LUT[cIdx];
          }

          const cornerOffset = faceIndex * 12;
          let vIdx = vStart * 3;

          // Unrolled Vertex-Schleife (4 Vertices pro Quad ohne Loop-Overhead)
          // Vertex 0
          let c0x = FACE_CORNERS[cornerOffset];
          let c0y = FACE_CORNERS[cornerOffset + 1];
          let c0z = FACE_CORNERS[cornerOffset + 2];
          if (isWater && c0y === 1) {
            c0y = c0x === 0 ? (c0z === 0 ? h00 : h01) : (c0z === 1 ? h11 : h10);
          }
          pos[vIdx] = wx + c0x; pos[vIdx + 1] = y + c0y; pos[vIdx + 2] = wz + c0z;
          norm[vIdx] = dx; norm[vIdx + 1] = dy; norm[vIdx + 2] = dz;
          col[vIdx] = r; col[vIdx + 1] = g; col[vIdx + 2] = bCol;

          // Vertex 1
          let c1x = FACE_CORNERS[cornerOffset + 3];
          let c1y = FACE_CORNERS[cornerOffset + 4];
          let c1z = FACE_CORNERS[cornerOffset + 5];
          if (isWater && c1y === 1) {
            c1y = c1x === 0 ? (c1z === 0 ? h00 : h01) : (c1z === 1 ? h11 : h10);
          }
          pos[vIdx + 3] = wx + c1x; pos[vIdx + 4] = y + c1y; pos[vIdx + 5] = wz + c1z;
          norm[vIdx + 3] = dx; norm[vIdx + 4] = dy; norm[vIdx + 5] = dz;
          col[vIdx + 3] = r; col[vIdx + 4] = g; col[vIdx + 5] = bCol;

          // Vertex 2
          let c2x = FACE_CORNERS[cornerOffset + 6];
          let c2y = FACE_CORNERS[cornerOffset + 7];
          let c2z = FACE_CORNERS[cornerOffset + 8];
          if (isWater && c2y === 1) {
            c2y = c2x === 0 ? (c2z === 0 ? h00 : h01) : (c2z === 1 ? h11 : h10);
          }
          pos[vIdx + 6] = wx + c2x; pos[vIdx + 7] = y + c2y; pos[vIdx + 8] = wz + c2z;
          norm[vIdx + 6] = dx; norm[vIdx + 7] = dy; norm[vIdx + 8] = dz;
          col[vIdx + 6] = r; col[vIdx + 7] = g; col[vIdx + 8] = bCol;

          // Vertex 3
          let c3x = FACE_CORNERS[cornerOffset + 9];
          let c3y = FACE_CORNERS[cornerOffset + 10];
          let c3z = FACE_CORNERS[cornerOffset + 11];
          if (isWater && c3y === 1) {
            c3y = c3x === 0 ? (c3z === 0 ? h00 : h01) : (c3z === 1 ? h11 : h10);
          }
          pos[vIdx + 9] = wx + c3x; pos[vIdx + 10] = y + c3y; pos[vIdx + 11] = wz + c3z;
          norm[vIdx + 9] = dx; norm[vIdx + 10] = dy; norm[vIdx + 11] = dz;
          col[vIdx + 9] = r; col[vIdx + 10] = g; col[vIdx + 11] = bCol;

          // Unrolled UV-Kopie (8 Floats)
          const uvOffset = blockUvBase + (faceIndex << 3);
          const uvStart = vStart << 1;
          uvs[uvStart]     = UV_LUT[uvOffset];
          uvs[uvStart + 1] = UV_LUT[uvOffset + 1];
          uvs[uvStart + 2] = UV_LUT[uvOffset + 2];
          uvs[uvStart + 3] = UV_LUT[uvOffset + 3];
          uvs[uvStart + 4] = UV_LUT[uvOffset + 4];
          uvs[uvStart + 5] = UV_LUT[uvOffset + 5];
          uvs[uvStart + 6] = UV_LUT[uvOffset + 6];
          uvs[uvStart + 7] = UV_LUT[uvOffset + 7];

          pool.vertexCount = vStart + 4;
        }
      }
    }
  }

  return {
    opaque: opaquePool.toBuffers(),
    transparent: transparentPool.toBuffers(),
  };
}
