import { ROWS } from './textures';
import { emitShape } from './shapedMeshing';

import {
  BlockType,
  getBlockLightEmission,
  isSolid,
  isTransparent,
  isWaterBlock,
  getWaterLevel,
  isLavaBlock,
  getLavaLevel,
  isShapedBlock,
  isTorch,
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

export const FACE_DIRS = new Int8Array([
  0,  1,  0, // 0: Top
  0, -1,  0, // 1: Bottom
  1,  0,  0, // 2: East (+X)
 -1,  0,  0, // 3: West (-X)
  0,  0,  1, // 4: South (+Z)
  0,  0, -1, // 5: North (-Z)
]);

export const FACE_LIGHTS = new Float32Array([1.0, 0.78, 0.90, 0.90, 0.84, 0.84]);

export const FACE_CORNERS = new Uint8Array([
  0,1,0, 0,1,1, 1,1,1, 1,1,0, // Top
  0,0,0, 1,0,0, 1,0,1, 0,0,1, // Bottom
  1,0,0, 1,1,0, 1,1,1, 1,0,1, // East
  0,0,1, 0,1,1, 0,1,0, 0,0,0, // West
  0,0,1, 1,0,1, 1,1,1, 0,1,1, // South
  1,0,0, 0,0,0, 0,1,0, 1,1,0, // North
]);

export const MAX_VERTICES = 131072;

export class GeometryBuilderPool {
  readonly maxVertices: number;
  positions: Float32Array;
  normals: Float32Array;
  colors: Float32Array;
  uvs: Float32Array;
  indices: Uint32Array;
  vertexCount = 0;

  constructor(maxVertices = MAX_VERTICES) {
    this.maxVertices = maxVertices;
    this.positions = new Float32Array(maxVertices * 3);
    this.normals = new Float32Array(maxVertices * 3);
    this.colors = new Float32Array(maxVertices * 3);
    this.uvs = new Float32Array(maxVertices * 2);
    this.indices = new Uint32Array((maxVertices / 4) * 6);
  }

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

const MAX_BLOCK_TYPES = 1024; // Größe der Lookup-Tabellen, bei Bedarf erhöhen
export const SOLID_LUT = new Uint8Array(MAX_BLOCK_TYPES);
export const TRANSPARENT_LUT = new Uint8Array(MAX_BLOCK_TYPES);
export const WATER_LUT = new Uint8Array(MAX_BLOCK_TYPES);
const WATER_HEIGHT_LUT = new Float32Array(MAX_BLOCK_TYPES);
const EMISSION_LUT = new Uint8Array(MAX_BLOCK_TYPES);
const SHAPED_LUT = new Uint8Array(MAX_BLOCK_TYPES);
export const UV_LUT = new Float32Array(MAX_BLOCK_TYPES * 6 * 8);
let lutsInitialized = false;

export function initLookupTables() {
  if (lutsInitialized) return;
  for (let b = 0; b < MAX_BLOCK_TYPES; b++) {
    const block = b as BlockType;
    SOLID_LUT[b] = isSolid(block) ? 1 : 0;
    TRANSPARENT_LUT[b] = isTransparent(block) ? 1 : 0;
    EMISSION_LUT[b] = getBlockLightEmission(block);
    SHAPED_LUT[b] = isShapedBlock(block) ? 1 : 0;
    const isWater = isWaterBlock(block);
    const isLava = isLavaBlock(block);
    WATER_LUT[b] = isWater || isLava ? 1 : 0; // "Flüssigkeit": Höhenstufen + Flächen-Culling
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
      const v = 1 - (row + 1) / ROWS;
      const w = 1 / 48;
      const h = 1 / ROWS;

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
// Pro Spalte: unterste Y-Höhe der offenen Himmelsluft (alles darüber hat Himmelslicht 15)
const skyBottom = new Int16Array(GRID_XZ * GRID_XZ);

const SKY_BRIGHTNESS = new Float32Array([
  0.06, 0.08, 0.11, 0.15, 0.20, 0.25, 0.31, 0.38,
  0.45, 0.53, 0.61, 0.70, 0.79, 0.87, 0.94, 1.00,
]);

const BLOCK_BRIGHTNESS = new Float32Array([
  0.00, 0.14, 0.22, 0.31, 0.40, 0.50, 0.60, 0.70,
  0.80, 0.90, 1.00, 1.12, 1.24, 1.38, 1.52, 1.68,
]);

export function buildChunkGeometryData(
  cx: number,
  cz: number,
  data: ChunkData,
  renderMinY = worldManager.getChunkRenderMinY(cx, cz) ?? DEFAULT_CHUNK_RENDER_MIN_Y,
): ChunkGeometryData {
  initLookupTables();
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

  // 2. Kompaktes 40xHx40 Licht-Gitter befüllen
  let qHead = 0;
  let qTail = 0;
  const nullBottom = Math.min(lightMaxY + 1, Math.max(lightMinY, SEA_LEVEL + 5));

  for (let gz = 0; gz < GRID_XZ; gz++) {
    const lz = gz - PAD;
    const gzBase = gz * lStrideZ;

    let zChunk: ChunkData | null = null;
    let srcLz = lz;
    if (lz >= 0 && lz < CHUNK_SIZE) {
      zChunk = data;
    } else if (lz < 0) {
      zChunk = chunkNorth;
      srcLz = lz + CHUNK_SIZE;
    } else {
      zChunk = chunkSouth;
      srcLz = lz - CHUNK_SIZE;
    }

    for (let gx = 0; gx < GRID_XZ; gx++) {
      const lx = gx - PAD;
      let srcChunk: ChunkData | null = zChunk;
      let srcLx = lx;

      if (lx < 0) {
        srcChunk = lz >= 0 && lz < CHUNK_SIZE ? chunkWest : null;
        srcLx = lx + CHUNK_SIZE;
      } else if (lx >= CHUNK_SIZE) {
        srcChunk = lz >= 0 && lz < CHUNK_SIZE ? chunkEast : null;
        srcLx = lx - CHUNK_SIZE;
      }

      if (srcChunk) {
        const srcColBase = srcLz * strideZ + srcLx;
        let sky = 15;
        let open = true;
        let bottom = lightMinY;
        for (let y = lightMaxY; y >= lightMinY; y--) {
          const ly = y - lightMinY;
          const lIdx = gzBase + ly * lStrideY + gx;
          const b = srcChunk[srcColBase + (y - WORLD_MIN_Y) * strideY];
          lightBlockBuf[lIdx] = b;
          if (open && b !== BlockType.AIR) {
            open = false;
            bottom = y + 1;
          }

          const emit = EMISSION_LUT[b];
          if (emit > 0) {
            blockLightBuf[lIdx] = emit;
            bfsQueue[qTail++] = lIdx;
          }

          if (b === BlockType.AIR) {
            skyLightBuf[lIdx] = sky; // Sky-15-Zellen werden unten gezielt eingereiht
          } else if (TRANSPARENT_LUT[b] === 1) {
            sky = sky > 1 ? sky - 1 : 0;
            skyLightBuf[lIdx] = sky;
            if (sky > 1) bfsQueue[qTail++] = lIdx | 0x40000000;
          } else {
            sky = 0;
          }
        }
        skyBottom[gz * GRID_XZ + gx] = bottom;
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
        skyBottom[gz * GRID_XZ + gx] = nullBottom;
      }
    }
  }

  // Nur Sky-15-Zellen einreihen, die an eine Spalte mit höherer Oberfläche grenzen
  for (let gz = 0; gz < GRID_XZ; gz++) {
    for (let gx = 0; gx < GRID_XZ; gx++) {
      const ci = gz * GRID_XZ + gx;
      const b = skyBottom[ci];
      let m = b;
      if (gx > 0)           m = Math.max(m, skyBottom[ci - 1]);
      if (gx < GRID_XZ - 1) m = Math.max(m, skyBottom[ci + 1]);
      if (gz > 0)           m = Math.max(m, skyBottom[ci - GRID_XZ]);
      if (gz < GRID_XZ - 1) m = Math.max(m, skyBottom[ci + GRID_XZ]);
      const yTo = Math.min(m - 1, lightMaxY - 1);
      const base = gz * lStrideZ + gx;
      for (let y = b; y <= yTo; y++) {
        const idx = base + (y - lightMinY) * lStrideY;
        if (skyLightBuf[idx] === 15) bfsQueue[qTail++] = idx | 0x40000000;
      }
    }
  }

  // 3. Kombinierter BFS für Blocklicht & Himmelslicht
  const maxGx = GRID_XZ - 1;
  const maxGz = GRID_XZ - 1;
  const maxLy = lightHeight - 1;

  while (qHead < qTail) {
    const raw = bfsQueue[qHead++];
    const isSky = (raw & 0x40000000) !== 0;
    const idx = raw & 0x3fffffff;
    const buf = isSky ? skyLightBuf : blockLightBuf;
    const flag = isSky ? 0x40000000 : 0;
    const cur = buf[idx];
    if (cur <= 1) continue;
    const next = cur - 1;

    const rem = idx % lStrideZ;
    const gz = (idx - rem) / lStrideZ;
    const gx = rem % lStrideY;
    const ly = (rem - gx) / lStrideY;

    let n = 0;
    if (gx > 0) {
      n = idx - 1;
      if (TRANSPARENT_LUT[lightBlockBuf[n]] === 1 && buf[n] < next) {
        buf[n] = next;
        if (next > 1) bfsQueue[qTail++] = n | flag;
      }
    }
    if (gx < maxGx) {
      n = idx + 1;
      if (TRANSPARENT_LUT[lightBlockBuf[n]] === 1 && buf[n] < next) {
        buf[n] = next;
        if (next > 1) bfsQueue[qTail++] = n | flag;
      }
    }
    if (gz > 0) {
      n = idx - lStrideZ;
      if (TRANSPARENT_LUT[lightBlockBuf[n]] === 1 && buf[n] < next) {
        buf[n] = next;
        if (next > 1) bfsQueue[qTail++] = n | flag;
      }
    }
    if (gz < maxGz) {
      n = idx + lStrideZ;
      if (TRANSPARENT_LUT[lightBlockBuf[n]] === 1 && buf[n] < next) {
        buf[n] = next;
        if (next > 1) bfsQueue[qTail++] = n | flag;
      }
    }
    if (ly > 0) {
      n = idx - lStrideY;
      if (TRANSPARENT_LUT[lightBlockBuf[n]] === 1 && buf[n] < next) {
        buf[n] = next;
        if (next > 1) bfsQueue[qTail++] = n | flag;
      }
    }
    if (ly < maxLy) {
      n = idx + lStrideY;
      if (TRANSPARENT_LUT[lightBlockBuf[n]] === 1 && buf[n] < next) {
        buf[n] = next;
        if (next > 1) bfsQueue[qTail++] = n | flag;
      }
    }
  }

  const getBlockAt = (lx: number, y: number, lz: number): number => {
    if (y < WORLD_MIN_Y) return BlockType.BEDROCK;
    if (y > WORLD_MAX_Y) return BlockType.AIR;
    const yOff = (y - WORLD_MIN_Y) * strideY;
    if (lx >= 0 && lx < CHUNK_SIZE && lz >= 0 && lz < CHUNK_SIZE) {
      return data[lz * strideZ + yOff + lx];
    }
    if (lx >= CHUNK_SIZE && lz >= 0 && lz < CHUNK_SIZE) {
      return chunkEast[lz * strideZ + yOff + (lx - CHUNK_SIZE)];
    }
    if (lx < 0 && lz >= 0 && lz < CHUNK_SIZE) {
      return chunkWest[lz * strideZ + yOff + (lx + CHUNK_SIZE)];
    }
    if (lz >= CHUNK_SIZE && lx >= 0 && lx < CHUNK_SIZE) {
      return chunkSouth[(lz - CHUNK_SIZE) * strideZ + yOff + lx];
    }
    if (lz < 0 && lx >= 0 && lx < CHUNK_SIZE) {
      return chunkNorth[(lz + CHUNK_SIZE) * strideZ + yOff + lx];
    }
    return BlockType.AIR;
  };

  // Wasser-Eckhöhe ohne Allokationen
  const waterCorner = (lx: number, y: number, lz: number, selfH: number, dx: number, dz: number): number => {
    let sum = selfH;
    let count = 1;
    for (let k = 0; k < 3; k++) {
      const ox = lx + (k === 1 ? 0 : dx);
      const oz = lz + (k === 0 ? 0 : dz);
      if (WATER_LUT[getBlockAt(ox, y + 1, oz)] === 1) return 1.0;
      const nb = getBlockAt(ox, y, oz);
      if (WATER_LUT[nb] === 1) {
        sum += WATER_HEIGHT_LUT[nb];
        count++;
      }
    }
    return sum / count;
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
        if (SHAPED_LUT[block] === 1) {
          // Eigene Form: Licht der eigenen Zelle, immer im opaken Mesh (alphaTest)
          const cell = (gz * lStrideZ) + ly * lStrideY + gx;
          const light = selfEmit > 0 ? 1.4
            : Math.max(SKY_BRIGHTNESS[y > lightMaxY ? 15 : skyLightBuf[cell]], BLOCK_BRIGHTNESS[blockLightBuf[cell]]);
          const tile = isTorch(block as BlockType) ? BlockType.TORCH : block;
          const tileU = ((tile % 16) * 3 + 1) / 48;
          const tileV = 1 - (Math.floor(tile / 16) + 1) / ROWS;
          emitShape(block as BlockType, (corners, uv, normal) => {
            const start = opaquePool.vertexCount;
            if (start + 4 >= opaquePool.maxVertices) return;
            for (let c = 0; c < 4; c++) {
              const i = (start + c) * 3;
              opaquePool.positions.set([wx + corners[c][0], y + corners[c][1], wz + corners[c][2]], i);
              opaquePool.normals.set(normal, i);
              opaquePool.colors.set([light, light, light], i);
              opaquePool.uvs.set([tileU + uv[c][0] / 48, tileV + uv[c][1] / ROWS], (start + c) * 2);
            }
            opaquePool.indices.set([start, start + 1, start + 2, start, start + 2, start + 3], (start / 4) * 6);
            opaquePool.vertexCount += 4;
          });
          continue;
        }
        const pool = isTrans ? transparentPool : opaquePool;
        const pos = pool.positions;
        const norm = pool.normals;
        const col = pool.colors;
        const uvs = pool.uvs;
        const outIndices = pool.indices;

        let h00 = 1.0, h01 = 1.0, h11 = 1.0, h10 = 1.0;
        if (isWater) {
          const above = y < WORLD_MAX_Y ? data[scanIdx + strideY] : BlockType.AIR;
          if (WATER_LUT[above] !== 1) {
            const sh = WATER_HEIGHT_LUT[block];
            h00 = waterCorner(lx, y, lz, sh, -1, -1);
            h01 = waterCorner(lx, y, lz, sh, -1,  1);
            h11 = waterCorner(lx, y, lz, sh,  1,  1);
            h10 = waterCorner(lx, y, lz, sh,  1, -1);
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
                ? chunkEast[zBase + yOffset]
                : data[scanIdx + 1];
              break;
            case 3:
              neighbor = lx === 0
                ? chunkWest[zBase + yOffset + maxLocal]
                : data[scanIdx - 1];
              break;
            case 4:
              neighbor = isSouthEdge
                ? chunkSouth[yOffset + lx]
                : data[scanIdx + strideZ];
              break;
            default:
              neighbor = isNorthEdge
                ? chunkNorth[maxLocal * strideZ + yOffset + lx]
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
            showFace = neighbor === BlockType.AIR || ((SOLID_LUT[neighbor] === 1 || SHAPED_LUT[neighbor] === 1) && neighbor !== block);
          } else {
            showFace = TRANSPARENT_LUT[neighbor] === 1;
          }

          if (!showFace) continue;

          const vStart = pool.vertexCount;
          if (vStart + 4 >= pool.maxVertices) continue;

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

/**
 * Fügt mehrere ChunkGeometryBuffers (z. B. ein 8x8-Raster aus Far-LOD-Chunks)
 * zu einem einzigen Buffer zusammen, um Draw-Calls massiv zu reduzieren.
 */
export function mergeChunkBuffers(
  buffers: readonly (ChunkGeometryBuffers | null | undefined)[],
): ChunkGeometryBuffers | null {
  let totalVertices = 0;
  let totalIndices = 0;

  for (let i = 0; i < buffers.length; i++) {
    const b = buffers[i];
    if (!b) continue;
    totalVertices += b.positions.length / 3;
    totalIndices += b.indices.length;
  }

  if (totalVertices === 0) return null;

  const positions = new Float32Array(totalVertices * 3);
  const normals = new Float32Array(totalVertices * 3);
  const colors = new Float32Array(totalVertices * 3);
  const uvs = new Float32Array(totalVertices * 2);
  const indices = new Uint32Array(totalIndices);

  let vOffset = 0;
  let iOffset = 0;

  for (let i = 0; i < buffers.length; i++) {
    const b = buffers[i];
    if (!b) continue;

    const vCount = b.positions.length / 3;
    positions.set(b.positions, vOffset * 3);
    normals.set(b.normals, vOffset * 3);
    colors.set(b.colors, vOffset * 3);
    uvs.set(b.uvs, vOffset * 2);

    const srcIndices = b.indices;
    for (let j = 0; j < srcIndices.length; j++) {
      indices[iOffset + j] = srcIndices[j] + vOffset;
    }

    vOffset += vCount;
    iOffset += srcIndices.length;
  }

  return { positions, normals, colors, uvs, indices };
}

