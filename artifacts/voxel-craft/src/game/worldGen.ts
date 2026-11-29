import { createNoise2D, createNoise3D } from 'simplex-noise';
import { BlockType, isSolid } from './blocks';
import { Biome, BIOME_DEFS } from './biomes';
import { STRUCTURE_GENERATORS, StructureKey, BP } from './structures';

export const CHUNK_SIZE = 16;
export const WORLD_MIN_Y = -64;
export const WORLD_MAX_Y = 256;
export const WORLD_HEIGHT = WORLD_MAX_Y - WORLD_MIN_Y + 1;
export const WORLD_BORDER_LIMIT = 1_048_576;
export const DEFAULT_CHUNK_RENDER_MIN_Y = 30;
export const SEA_LEVEL = 62;

const LAZY_UNDERGROUND_MIN_Y = DEFAULT_CHUNK_RENDER_MIN_Y - 12;

export type WorldType = 'normal' | 'superflat';
export type ChunkData = Uint8Array;

export function getChunkKey(cx: number, cz: number): string {
  return `${cx},${cz}`;
}

export function blockIndex(lx: number, y: number, lz: number): number {
  return lx + (y - WORLD_MIN_Y) * CHUNK_SIZE + lz * CHUNK_SIZE * WORLD_HEIGHT;
}

let continentalNoise = createNoise2D();
let erosionNoise     = createNoise2D();
let temperatureNoise = createNoise2D();
let humidityNoise    = createNoise2D();
let weirdnessNoise   = createNoise2D();
let detailNoise      = createNoise2D();
let jaggedNoise      = createNoise2D();
let densityNoise3D   = createNoise3D();
let caveNoiseA3D     = createNoise3D();
let caveNoiseB3D     = createNoise3D();
let oreNoise         = createNoise2D();

function createWorldSeed(): number {
  return Math.floor(Math.random() * 0x1_0000_0000) >>> 0;
}

function seededRandom(seed: number): () => number {
  let state = seed >>> 0;
  return () => {
    let value = (state += 0x6d2b79f5);
    value = Math.imul(value ^ (value >>> 15), value | 1);
    value ^= value + Math.imul(value ^ (value >>> 7), value | 61);
    return ((value ^ (value >>> 14)) >>> 0) / 0x1_0000_0000;
  };
}

function seedWorldNoise(seed: number): void {
  const random = seededRandom(seed);
  continentalNoise = createNoise2D(random);
  erosionNoise     = createNoise2D(random);
  temperatureNoise = createNoise2D(random);
  humidityNoise    = createNoise2D(random);
  weirdnessNoise   = createNoise2D(random);
  detailNoise      = createNoise2D(random);
  jaggedNoise      = createNoise2D(random);
  densityNoise3D   = createNoise3D(random);
  caveNoiseA3D     = createNoise3D(random);
  caveNoiseB3D     = createNoise3D(random);
  oreNoise         = createNoise2D(random);
}

export interface WorldChunkSnapshot {
  key: string;
  data: Uint8Array;
  renderMinY: number;
}

export interface WorldSnapshot {
  worldType: WorldType;
  seed: number;
  chunks: WorldChunkSnapshot[];
}

function pseudoRand(seed: number): number {
  const s = Math.sin(seed * 7919.131 + 2147.483) * 43758.5453;
  return s - Math.floor(s);
}

function smoothStep(value: number): number {
  const t = value < 0 ? 0 : value > 1 ? 1 : value;
  return t * t * (3 - 2 * t);
}

function applyFarLandsDistortion(wx: number, wz: number): [number, number] {
  const dist = Math.max(Math.abs(wx), Math.abs(wz));
  if (dist < 250_000) return [wx, wz];
  const factor = 1 + ((dist - 250_000) / 1000) * 140;
  return [wx * factor, wz * factor];
}

interface ColumnSample {
  biome: Biome;
  targetHeight: number;
  riverFactor: number;
  overhangAmp: number;
}

function sampleColumn(rawWx: number, rawWz: number): ColumnSample {
  const [wx, wz] = applyFarLandsDistortion(rawWx, rawWz);

  // Grossräumige Kontinente & Gebirgsgürtel
  const cont = continentalNoise(wx * 0.00075, wz * 0.00075);
  const eros = erosionNoise(wx * 0.0011 + 41.2, wz * 0.0011 - 19.8);
  const temp = temperatureNoise(wx * 0.0013 - 88.4, wz * 0.0013 + 53.1);
  const hum  = humidityNoise(wx * 0.0013 + 17.9, wz * 0.0013 - 92.6);

  // Weite Flüsse & Bergrücken
  const w1 = weirdnessNoise(wx * 0.0011 + 11.3, wz * 0.0011 - 27.4);
  const w2 = detailNoise(wx * 0.0032, wz * 0.0032) * 0.14;
  const weird = w1 + w2;
  const absW = Math.abs(weird);
  const pv = 1 - absW;

  // Regionale Zerklüftung (Canyons & zerklüftete Klippen in ca. 20% der Welt)
  const jagRaw = jaggedNoise(wx * 0.0018 + 64.1, wz * 0.0018 - 38.5);
  const jaggedness = smoothStep((jagRaw - 0.30) * 2.4);

  // 1. Multi-Noise Biom-Auswahl
  let biome: Biome;
  if (cont < -0.25) {
    biome = Biome.OCEAN;
  } else if (cont > 0.62 && eros < -0.35 && pv > 0.45) {
    // Riesen-Gebirge deutlich seltener (nur wo Kontinentalität hoch, Erosion niedrig & Peak stark)
    biome = Biome.MOUNTAINS;
  } else if (eros > 0.45 && hum > 0.15 && cont < 0.18) {
    biome = Biome.SWAMP;
  } else if (temp < -0.22) {
    biome = eros < -0.45 && cont > 0.50 ? Biome.MOUNTAINS : Biome.TAIGA;
  } else if (temp > 0.28) {
    if (hum < -0.18) {
      biome = eros < -0.15 ? Biome.MESA : Biome.DESERT;
    } else if (hum > 0.25) {
      biome = Biome.JUNGLE;
    } else {
      biome = Biome.SAVANNA;
    }
  } else {
    biome = hum > 0.05 ? Biome.FOREST : Biome.PLAINS;
  }

  // 2. Kontinuierliches Terrain-Shaping (Durchschnittshöhe ~70, Berge bis Y=200)
  let baseHeight: number;
  if (cont < -0.25) {
    const oceanT = smoothStep((cont + 0.85) / 0.60);
    baseHeight = 40 + oceanT * 20;
  } else {
    const landT = smoothStep((cont + 0.25) / 0.90);
    const flatness = smoothStep((eros + 1) * 0.5);

    // Grundhöhe rund um Y = 68 - 78
    baseHeight = 65 + landT * 16 + (1 - flatness) * 14;

    // Seltene, aber gewaltige Gebirgszüge bis Y = 200
    const mountainTrigger =
      smoothStep((cont - 0.46) / 0.28) *
      smoothStep((-eros - 0.20) / 0.45);
    const ridge = Math.max(0, 1 - Math.abs(erosionNoise(wx * 0.0019 - 12.4, wz * 0.0019 + 44.8) * 1.4));
    const macroPeak = Math.pow(Math.max(0, pv), 1.35) * (0.45 + ridge * 0.75);
    baseHeight += mountainTrigger * macroPeak * 112;

    // Regionale zerklüftete Klippen & Felsplateaus
    const jagRidge = 1 - Math.abs(detailNoise(wx * 0.0075, wz * 0.0075) * 1.5);
    baseHeight += jaggedness * Math.max(0, jagRidge) * 26;
  }

  const microHills =
    detailNoise(wx * 0.007, wz * 0.007) * 4.5 +
    detailNoise(wx * 0.020, wz * 0.020) * 1.6;
  baseHeight += microHills;

  // 3. Flüsse (nur auf dem Festland, schneiden nicht durch die höchsten Gebirgsgipfel)
  let riverFactor = 0;
  if (cont >= -0.20 && baseHeight < 118) {
    const riverWidth = 0.085;
    if (absW < riverWidth) {
      riverFactor = 1 - smoothStep(absW / riverWidth);
      const riverBed = SEA_LEVEL - 4.5;
      baseHeight = baseHeight * (1 - riverFactor) + riverBed * riverFactor;
    }
  }

  // 3D-Überhänge nur bei hohen Bergen oder in den zerklüfteten Regionen
  const mountainHeightFactor = smoothStep((baseHeight - 98) / 38);
  const overhangAmp = Math.max(mountainHeightFactor * 5.0, jaggedness * 6.5) * (1 - riverFactor);

  return {
    biome,
    targetHeight: Math.max(WORLD_MIN_Y + 6, Math.min(WORLD_MAX_Y - 25, baseHeight)),
    riverFactor,
    overhangAmp,
  };
}

function getBlendedHeight(wx: number, wz: number): number {
  return Math.round(sampleColumn(wx, wz).targetHeight);
}

const BIOME_STRUCTURES: Record<Biome, StructureKey[]> = {
  [Biome.PLAINS]:    ['OAK_HOUSE', 'VILLAGE_WELL', 'STONE_CIRCLE', 'GRAVEYARD', 'OUTPOST_TOWER'],
  [Biome.FOREST]:    ['OAK_HOUSE', 'ANCIENT_LIBRARY', 'MUSHROOM_HOLLOW', 'RUINED_TOWER'],
  [Biome.DESERT]:    ['DESERT_PYRAMID', 'DESERT_WELL', 'MESA_RUIN'],
  [Biome.OCEAN]:     ['UNDERWATER_RUIN', 'OCEAN_MONUMENT'],
  [Biome.TAIGA]:     ['TAIGA_CABIN', 'IGLOO', 'OUTPOST_TOWER', 'STONE_CIRCLE'],
  [Biome.JUNGLE]:    ['JUNGLE_TEMPLE', 'MUSHROOM_HOLLOW', 'ANCIENT_LIBRARY'],
  [Biome.SAVANNA]:   ['OAK_HOUSE', 'OUTPOST_TOWER', 'GRAVEYARD', 'STONE_CIRCLE'],
  [Biome.SWAMP]:     ['SWAMP_HUT', 'GRAVEYARD', 'MUSHROOM_HOLLOW'],
  [Biome.MOUNTAINS]: ['STONE_TOWER', 'RUINED_TOWER', 'MONOLITH', 'BEACON_SHRINE'],
  [Biome.MESA]:      ['MESA_RUIN', 'STONE_CIRCLE', 'BLACKSTONE_FORT', 'NETHER_SHRINE'],
};

function getMesaTerracotta(y: number): BlockType {
  const band = ((y % 12) + 12) % 12;
  if (band === 0 || band === 1 || band === 7) return BlockType.ORANGE_TERRACOTTA;
  if (band === 4 || band === 9) return BlockType.RED_SAND;
  return BlockType.TERRACOTTA;
}

function fillUndergroundStoneAndOres(
  data: Uint8Array,
  wx: number,
  wz: number,
  startIdx: number,
  yStart: number,
  yEnd: number,
  biome: Biome,
): void {
  const strideY = CHUNK_SIZE;
  const wx025 = wx * 0.25;
  const wz025 = wz * 0.25;
  const wx019 = wx * 0.19 + 17;
  const wz019 = wz * 0.19 + 31;
  const wx027 = wx * 0.27 + 83;
  const wz027 = wz * 0.27 + 107;

  let idx = startIdx;
  for (let y = yStart; y < yEnd; y++, idx += strideY) {
    if (y <= -32 && oreNoise(wx * 0.33 + y * 0.83 + 211, wz * 0.33 + 257) > 0.93) {
      data[idx] = BlockType.DIAMOND_ORE;
    } else if (y <= 56 && oreNoise(wx027 + y * 0.59, wz027) > 0.62) {
      data[idx] = BlockType.IRON_ORE;
    } else if (y <= 110 && oreNoise(wx019 + y * 0.41, wz019) > 0.30) {
      data[idx] = BlockType.COAL_ORE;
    } else if (y < 48) {
      const rareOre = oreNoise(wx025 + y * 0.7, wz025);
      if (y < 28 && rareOre > 0.82) data[idx] = BlockType.GOLD_ORE;
      else if (rareOre > 0.84) data[idx] = BlockType.COPPER_ORE;
      else if (y < 32 && rareOre > 0.88) data[idx] = BlockType.EMERALD_ORE;
      else if (y < 24 && rareOre > 0.90) data[idx] = BlockType.LAPIS_ORE;
      else if (y < 24 && rareOre > 0.92) data[idx] = BlockType.REDSTONE_ORE;
      else if (y < 8) data[idx] = BlockType.DEEPSLATE;
      else data[idx] = biome === Biome.MESA ? getMesaTerracotta(y) : BlockType.STONE;
    } else {
      data[idx] = biome === Biome.MESA ? getMesaTerracotta(y) : BlockType.STONE;
    }
  }
}

function generateChunk(cx: number, cz: number, worldType: WorldType): ChunkData {
  const data = new Uint8Array(CHUNK_SIZE * WORLD_HEIGHT * CHUNK_SIZE);
  const strideY = CHUNK_SIZE;
  const strideZ = CHUNK_SIZE * WORLD_HEIGHT;

  if (worldType === 'superflat') {
    for (let lz = 0; lz < CHUNK_SIZE; lz++) {
      const zBase = lz * strideZ;
      for (let y = WORLD_MIN_Y; y <= 60; y++) {
        const rowStart = zBase + (y - WORLD_MIN_Y) * strideY;
        data.fill(y === 60 ? BlockType.GRASS : BlockType.DIRT, rowStart, rowStart + CHUNK_SIZE);
      }
    }
    return data;
  }

  const originX = cx * CHUNK_SIZE;
  const originZ = cz * CHUNK_SIZE;

  // 18x18 gepaddetes Spalten-Gitter für exakte Nachbar-Steilheitsprüfung ohne Streifen-Artefakte
  const padSize = CHUNK_SIZE + 2;
  const cols: ColumnSample[] = new Array(padSize * padSize);
  let maxEstHeight = SEA_LEVEL + 6;
  let maxOverhang = 0;

  for (let pz = 0; pz < padSize; pz++) {
    const wz = originZ + pz - 1;
    for (let px = 0; px < padSize; px++) {
      const wx = originX + px - 1;
      const col = sampleColumn(wx, wz);
      cols[pz * padSize + px] = col;
      const topEst = Math.ceil(col.targetHeight + col.overhangAmp + 4);
      if (topEst > maxEstHeight) maxEstHeight = topEst;
      if (col.overhangAmp > maxOverhang) maxOverhang = col.overhangAmp;
    }
  }

  const scanMaxY = Math.min(WORLD_MAX_Y - 18, maxEstHeight);

  // 3D-Dichte-Gitter nur dort berechnen, wo wirklich Berge oder zerklüftete Klippen sind
  const STEP_XZ = 2;
  const STEP_Y = 4;
  const GRID_XZ = CHUNK_SIZE / STEP_XZ + 1; // 9
  const yGridMin = Math.max(WORLD_MIN_Y + 4, SEA_LEVEL - 10);
  const yGridSpan = Math.max(STEP_Y, scanMaxY - yGridMin + STEP_Y);
  const GRID_Y = Math.ceil(yGridSpan / STEP_Y) + 1;
  const use3DOverhangs = maxOverhang > 0.25;
  const densityGrid = use3DOverhangs ? new Float32Array(GRID_XZ * GRID_Y * GRID_XZ) : null;

  if (densityGrid) {
    for (let gz = 0; gz < GRID_XZ; gz++) {
      const wz = originZ + gz * STEP_XZ;
      for (let gx = 0; gx < GRID_XZ; gx++) {
        const wx = originX + gx * STEP_XZ;
        for (let gy = 0; gy < GRID_Y; gy++) {
          const wy = yGridMin + gy * STEP_Y;
          const n3d = densityNoise3D(wx * 0.032, wy * 0.048, wz * 0.032);
          densityGrid[(gz * GRID_XZ + gx) * GRID_Y + gy] = n3d;
        }
      }
    }
  }

  // Basis-Höhenkarte für alle 18x18 Spalten berechnen
  const surfaceHeights = new Int16Array(padSize * padSize);

  for (let pz = 0; pz < padSize; pz++) {
    const lz = pz - 1;
    const wz = originZ + lz;
    const gx0 = Math.max(0, Math.min(GRID_XZ - 2, Math.floor(Math.max(0, lz) / STEP_XZ)));
    const tz = Math.max(0, Math.min(1, (lz - gx0 * STEP_XZ) / STEP_XZ));

    for (let px = 0; px < padSize; px++) {
      const lx = px - 1;
      const wx = originX + lx;
      const col = cols[pz * padSize + px];
      const baseH = Math.round(col.targetHeight);

      if (!densityGrid || col.overhangAmp <= 0.25 || lx < 0 || lx >= CHUNK_SIZE || lz < 0 || lz >= CHUNK_SIZE) {
        surfaceHeights[pz * padSize + px] = baseH;
        continue;
      }

      const gx = Math.floor(lx / STEP_XZ);
      const tx = (lx - gx * STEP_XZ) / STEP_XZ;
      const c00 = (gz0 => (gz0 * GRID_XZ + gx) * GRID_Y)(gx0);
      const c10 = (gz0 => (gz0 * GRID_XZ + gx + 1) * GRID_Y)(gx0);
      const c01 = ((gx0 + 1) * GRID_XZ + gx) * GRID_Y;
      const c11 = ((gx0 + 1) * GRID_XZ + gx + 1) * GRID_Y;

      let topSolidY = baseH;
      const searchBottom = Math.max(WORLD_MIN_Y + 4, Math.floor(col.targetHeight - col.overhangAmp - 2));
      const searchTop = Math.min(scanMaxY, Math.ceil(col.targetHeight + col.overhangAmp + 2));

      for (let y = searchTop; y >= searchBottom; y--) {
        const gyFloat = Math.max(0, (y - yGridMin) / STEP_Y);
        const gy = Math.min(GRID_Y - 2, Math.floor(gyFloat));
        const ty = gyFloat - gy;

        const d000 = densityGrid[c00 + gy];
        const d100 = densityGrid[c10 + gy];
        const d010 = densityGrid[c01 + gy];
        const d110 = densityGrid[c11 + gy];
        const d001 = densityGrid[c00 + gy + 1];
        const d101 = densityGrid[c10 + gy + 1];
        const d011 = densityGrid[c01 + gy + 1];
        const d111 = densityGrid[c11 + gy + 1];

        const d00 = d000 + (d100 - d000) * tx;
        const d10 = d010 + (d110 - d010) * tx;
        const d01 = d001 + (d101 - d001) * tx;
        const d11 = d011 + (d111 - d011) * tx;

        const d0 = d00 + (d10 - d00) * tz;
        const d1 = d01 + (d11 - d01) * tz;
        const noise3d = d0 + (d1 - d0) * ty;

        const density = (col.targetHeight - y) + noise3d * col.overhangAmp;
        if (density > 0) {
          topSolidY = y;
          break;
        }
      }
      surfaceHeights[pz * padSize + px] = topSolidY;
    }
  }

  // Hauptschleife für die 16x16 Chunks mit sauberer Oberflächen-Zuweisung
  for (let lz = 0; lz < CHUNK_SIZE; lz++) {
    const pz = lz + 1;
    const wz = originZ + lz;
    const zBase = lz * strideZ;

    for (let lx = 0; lx < CHUNK_SIZE; lx++) {
      const px = lx + 1;
      const wx = originX + lx;
      const pIdx = pz * padSize + px;
      const col = cols[pIdx];
      const bd = BIOME_DEFS[col.biome];
      const topSolidY = surfaceHeights[pIdx];

      // Echte 4-Nachbarn-Steilheit (verhindert jegliche Streifen-Artefakte)
      const hN = surfaceHeights[pIdx - padSize];
      const hS = surfaceHeights[pIdx + padSize];
      const hW = surfaceHeights[pIdx - 1];
      const hE = surfaceHeights[pIdx + 1];
      const maxSlope = Math.max(
        Math.abs(topSolidY - hN),
        Math.abs(topSolidY - hS),
        Math.abs(topSolidY - hW),
        Math.abs(topSolidY - hE),
      );

      let idx = zBase + lx;
      data[idx] = BlockType.BEDROCK;

      // Unterirdisches Gestein & Erze
      const lazyEnd = Math.min(LAZY_UNDERGROUND_MIN_Y, topSolidY - 4);
      if (lazyEnd > WORLD_MIN_Y + 1) {
        const fillStart = zBase + (WORLD_MIN_Y + 1 - WORLD_MIN_Y) * strideY + lx;
        let fIdx = fillStart;
        const fillBlock = col.biome === Biome.MESA ? BlockType.TERRACOTTA : BlockType.STONE;
        for (let y = WORLD_MIN_Y + 1; y < lazyEnd; y++, fIdx += strideY) {
          data[fIdx] = fillBlock;
        }
      }

      const stoneStart = Math.max(WORLD_MIN_Y + 1, lazyEnd);
      const stoneEnd = Math.max(stoneStart, topSolidY - 3);
      if (stoneEnd > stoneStart) {
        fillUndergroundStoneAndOres(
          data,
          wx,
          wz,
          zBase + (stoneStart - WORLD_MIN_Y) * strideY + lx,
          stoneStart,
          stoneEnd,
          col.biome,
        );
      }

      // Oberflächenschichten (3 Blöcke Sub-Surface + 1 Block Oberfläche)
      const isSteepCliff = maxSlope >= 3;
      const isHighSnow =
        topSolidY >= 152 ||
        ((col.biome === Biome.MOUNTAINS || col.biome === Biome.TAIGA) && topSolidY >= 126);
      const isHighRock = topSolidY >= 134 || isSteepCliff;
      const isBeach =
        !isHighRock &&
        col.biome !== Biome.SWAMP &&
        col.biome !== Biome.MESA &&
        topSolidY >= SEA_LEVEL - 2 &&
        topSolidY <= SEA_LEVEL + 2;

      const subStart = Math.max(WORLD_MIN_Y + 1, topSolidY - 3);
      for (let y = subStart; y < topSolidY; y++) {
        const bIdx = zBase + (y - WORLD_MIN_Y) * strideY + lx;
        if (col.biome === Biome.MESA) {
          data[bIdx] = getMesaTerracotta(y);
        } else if (isHighRock) {
          data[bIdx] = BlockType.STONE;
        } else if (isBeach || topSolidY < SEA_LEVEL - 2) {
          data[bIdx] = col.biome === Biome.OCEAN ? BlockType.GRAVEL : BlockType.SAND;
        } else {
          data[bIdx] = bd.subSurfaceBlock;
        }
      }

      if (topSolidY >= WORLD_MIN_Y && topSolidY <= WORLD_MAX_Y) {
        const surfIdx = zBase + (topSolidY - WORLD_MIN_Y) * strideY + lx;
        if (isHighSnow) {
          data[surfIdx] = BlockType.SNOW_BLOCK;
        } else if (isHighRock) {
          data[surfIdx] = BlockType.STONE;
        } else if (col.biome === Biome.MESA) {
          data[surfIdx] = topSolidY > 82 ? getMesaTerracotta(topSolidY) : BlockType.RED_SAND;
        } else if (isBeach) {
          data[surfIdx] = BlockType.SAND;
        } else if (topSolidY < SEA_LEVEL - 2) {
          data[surfIdx] = col.biome === Biome.OCEAN ? BlockType.GRAVEL : BlockType.SAND;
        } else {
          data[surfIdx] = bd.surfaceBlock;
        }
      }

      // 3D-Höhlen (Spaghetti- & Cheese-Caves unterhalb der Oberfläche)
      const caveTop = Math.min(topSolidY - 4, SEA_LEVEL + 25);
      for (let y = WORLD_MIN_Y + 6; y <= caveTop; y++) {
        const c1 = caveNoiseA3D(wx * 0.036, y * 0.052, wz * 0.036);
        const c2 = caveNoiseB3D(wx * 0.036 + 73.1, y * 0.052 - 19.4, wz * 0.036 + 41.7);
        const spaghetti = c1 * c1 + c2 * c2 < 0.016;
        const cheese = y < 48 && c1 > 0.66;
        if (spaghetti || cheese) {
          data[zBase + (y - WORLD_MIN_Y) * strideY + lx] = BlockType.AIR;
        }
      }

      // Wasser bis zum Meeresspiegel auffüllen
      if (topSolidY < SEA_LEVEL) {
        for (let y = topSolidY + 1; y <= SEA_LEVEL; y++) {
          const wIdx = zBase + (y - WORLD_MIN_Y) * strideY + lx;
          if (data[wIdx] === BlockType.AIR) {
            data[wIdx] = BlockType.WATER;
          }
        }
      }
    }
  }

  // Bäume (nur auf gültigem Naturboden, ohne Blätter durch Erde zu ersetzen!)
  for (let lz = 3; lz < CHUNK_SIZE - 3; lz++) {
    const wz = originZ + lz;
    const pz = lz + 1;
    for (let lx = 3; lx < CHUNK_SIZE - 3; lx++) {
      const wx = originX + lx;
      const px = lx + 1;
      const pIdx = pz * padSize + px;
      const col = cols[pIdx];
      const bd = BIOME_DEFS[col.biome];
      if (bd.treeDensity <= 0) continue;

      const surfaceY = surfaceHeights[pIdx];
      if (surfaceY <= SEA_LEVEL + 1 || surfaceY >= 124) continue;

      const groundBlock = data[blockIndex(lx, surfaceY, lz)];
      const canGrowTree =
        groundBlock === BlockType.GRASS ||
        groundBlock === BlockType.PODZOL ||
        groundBlock === BlockType.DIRT ||
        groundBlock === BlockType.COARSE_DIRT ||
        groundBlock === BlockType.MUD ||
        (col.biome === Biome.DESERT && groundBlock === BlockType.SAND);

      if (!canGrowTree) continue;

      const treeRoll = pseudoRand(wx * 1234.567 + wz * 89.123);
      if (treeRoll >= bd.treeDensity) continue;

      if (col.biome === Biome.DESERT) {
        const cactusH = 2 + Math.floor(pseudoRand(wx + wz * 3) * 3);
        for (let ty = 1; ty <= cactusH; ty++) {
          const y = surfaceY + ty;
          if (y <= WORLD_MAX_Y) data[blockIndex(lx, y, lz)] = BlockType.CACTUS;
        }
      } else {
        const trunkH =
          bd.treeTrunkMin +
          Math.floor(pseudoRand(wx * 3 + wz) * (bd.treeTrunkMax - bd.treeTrunkMin + 1));

        for (let ty = 1; ty <= trunkH; ty++) {
          const y = surfaceY + ty;
          if (y <= WORLD_MAX_Y) data[blockIndex(lx, y, lz)] = bd.treeLog;
        }

        if (bd.treeLeafRadius > 0) {
          const safeRadius = Math.min(bd.treeLeafRadius, 2);
          for (let ly = trunkH - 1; ly <= trunkH + 1; ly++) {
            const radius = ly <= trunkH ? safeRadius : Math.max(1, safeRadius - 1);
            for (let dx = -radius; dx <= radius; dx++) {
              for (let dz2 = -radius; dz2 <= radius; dz2++) {
                if (Math.abs(dx) === radius && Math.abs(dz2) === radius) continue;
                const nlx = lx + dx;
                const nlz = lz + dz2;
                const ny = surfaceY + ly;
                if (
                  nlx >= 0 && nlx < CHUNK_SIZE &&
                  nlz >= 0 && nlz < CHUNK_SIZE &&
                  ny <= WORLD_MAX_Y
                ) {
                  const leafIdx = blockIndex(nlx, ny, nlz);
                  if (data[leafIdx] === BlockType.AIR) {
                    data[leafIdx] = bd.treeLeaf;
                  }
                }
              }
            }
          }
        }
      }
    }
  }

  // Strukturen mit Fundament
  const structureRoll = pseudoRand(cx * 7919 + cz * 3571);
  if (structureRoll > 0.92) {
    const centerCol = cols[9 * padSize + 9];
    const options = BIOME_STRUCTURES[centerCol.biome];
    const sIdx = Math.floor(pseudoRand(cx * 13 + cz * 17) * options.length);
    const structureKey = options[sIdx];
    const generator = STRUCTURE_GENERATORS[structureKey];

    const sCx = cx * CHUNK_SIZE + 6;
    const sCz = cz * CHUNK_SIZE + 6;
    const sH = getBlendedHeight(sCx, sCz);

    if (sH < 125) {
      const baseY =
        structureKey === 'DUNGEON'
          ? Math.max(WORLD_MIN_Y + 8, sH - 12)
          : structureKey === 'UNDERWATER_RUIN' || structureKey === 'OCEAN_MONUMENT'
            ? Math.max(WORLD_MIN_Y + 8, sH - 2)
            : sH;

      const placements: BP[] = generator(sCx, baseY, sCz);
      for (let i = 0; i < placements.length; i++) {
        const [wx, wy, wz, type] = placements[i];
        const lx = wx - originX;
        const lz = wz - originZ;
        if (lx < 0 || lx >= CHUNK_SIZE || lz < 0 || lz >= CHUNK_SIZE) continue;
        if (wy < WORLD_MIN_Y || wy > WORLD_MAX_Y) continue;
        data[blockIndex(lx, wy, lz)] = type;

        if (wy === baseY && type !== BlockType.AIR && structureKey !== 'DUNGEON') {
          for (let fy = baseY - 1; fy >= Math.max(WORLD_MIN_Y + 1, baseY - 6); fy--) {
            const fIdx = blockIndex(lx, fy, lz);
            if (data[fIdx] === BlockType.AIR || data[fIdx] === BlockType.WATER) {
              data[fIdx] = BlockType.COBBLESTONE;
            } else {
              break;
            }
          }
        }
      }
    }
  }

  return data;
}

class WorldManager {
  chunks = new Map<string, ChunkData>();
  dirtyChunks = new Set<string>();
  worldType: WorldType = 'normal';
  private seed = createWorldSeed();
  private chunkRenderMinY = new Map<string, number>();
  private hydratedChunks = new Set<string>();

  constructor() {
    seedWorldNoise(this.seed);
  }

  resetWorld(worldType: WorldType, seed = createWorldSeed()): void {
    this.worldType = worldType;
    this.seed = seed >>> 0;
    seedWorldNoise(this.seed);
    this.chunks.clear();
    this.dirtyChunks.clear();
    this.chunkRenderMinY.clear();
    this.hydratedChunks.clear();
  }

  hydrateDeepUnderground(cx: number, cz: number, data: ChunkData): void {
    if (this.worldType === 'superflat') return;
    const key = getChunkKey(cx, cz);
    if (this.hydratedChunks.has(key)) return;
    this.hydratedChunks.add(key);

    const originX = cx * CHUNK_SIZE;
    const originZ = cz * CHUNK_SIZE;
    const strideY = CHUNK_SIZE;
    const strideZ = CHUNK_SIZE * WORLD_HEIGHT;

    for (let lz = 0; lz < CHUNK_SIZE; lz++) {
      const wz = originZ + lz;
      const zBase = lz * strideZ;
      for (let lx = 0; lx < CHUNK_SIZE; lx++) {
        const wx = originX + lx;
        const { biome } = sampleColumn(wx, wz);
        fillUndergroundStoneAndOres(
          data,
          wx,
          wz,
          zBase + strideY + lx,
          WORLD_MIN_Y + 1,
          LAZY_UNDERGROUND_MIN_Y,
          biome,
        );
      }
    }
  }

  snapshot(): WorldSnapshot {
    return {
      worldType: this.worldType,
      seed: this.seed,
      chunks: Array.from(this.chunks, ([key, data]) => {
        const [cxStr, czStr] = key.split(',');
        this.hydrateDeepUnderground(Number(cxStr), Number(czStr), data);
        return {
          key,
          data: data.slice(),
          renderMinY: this.chunkRenderMinY.get(key) ?? DEFAULT_CHUNK_RENDER_MIN_Y,
        };
      }),
    };
  }

  restore(snapshot: WorldSnapshot): void {
    this.resetWorld(snapshot.worldType, snapshot.seed);
    for (const chunk of snapshot.chunks) {
      this.chunks.set(chunk.key, chunk.data.slice());
      this.hydratedChunks.add(chunk.key);
      if (chunk.renderMinY < DEFAULT_CHUNK_RENDER_MIN_Y) {
        this.chunkRenderMinY.set(chunk.key, chunk.renderMinY);
      }
    }
  }

  getWorldSeed(): number {
    return this.seed;
  }

  snapshotChunkNeighborhood(cx: number, cz: number): WorldChunkSnapshot[] {
    const snapshots: WorldChunkSnapshot[] = [];
    for (const [dx, dz] of [[0, 0], [1, 0], [-1, 0], [0, 1], [0, -1]]) {
      const key = getChunkKey(cx + dx, cz + dz);
      const data = this.chunks.get(key);
      if (!data) continue;
      snapshots.push({
        key,
        data: data.slice(),
        renderMinY: this.chunkRenderMinY.get(key) ?? DEFAULT_CHUNK_RENDER_MIN_Y,
      });
    }
    return snapshots;
  }

  installGeneratedChunks(generatedChunks: WorldChunkSnapshot[]): void {
    for (const chunk of generatedChunks) {
      if (this.chunks.has(chunk.key)) continue;
      this.chunks.set(chunk.key, chunk.data);
      if (chunk.renderMinY < DEFAULT_CHUNK_RENDER_MIN_Y) {
        this.chunkRenderMinY.set(chunk.key, chunk.renderMinY);
      }
    }
  }

  getChunkRenderMinY(cx: number, cz: number): number {
    return this.chunkRenderMinY.get(getChunkKey(cx, cz)) ?? DEFAULT_CHUNK_RENDER_MIN_Y;
  }

  private markChunkRenderDepth(cx: number, cz: number, y: number): void {
    const key = getChunkKey(cx, cz);
    const nextMin = Math.max(WORLD_MIN_Y, y - 1);
    const previous = this.chunkRenderMinY.get(key) ?? DEFAULT_CHUNK_RENDER_MIN_Y;
    if (nextMin < previous) this.chunkRenderMinY.set(key, nextMin);
  }

  getOrGenerateChunk(cx: number, cz: number): ChunkData {
    const key = getChunkKey(cx, cz);
    let chunk = this.chunks.get(key);
    if (!chunk) {
      chunk = generateChunk(cx, cz, this.worldType);
      this.chunks.set(key, chunk);
    }
    return chunk;
  }

  getBlock(x: number, y: number, z: number): BlockType {
    if (y < WORLD_MIN_Y) return BlockType.BEDROCK;
    if (y > WORLD_MAX_Y) return BlockType.AIR;
    const cx = Math.floor(x / CHUNK_SIZE);
    const cz = Math.floor(z / CHUNK_SIZE);
    const chunk = this.getOrGenerateChunk(cx, cz);
    if (y < LAZY_UNDERGROUND_MIN_Y + 4) {
      this.hydrateDeepUnderground(cx, cz, chunk);
    }
    const lx = ((x % CHUNK_SIZE) + CHUNK_SIZE) % CHUNK_SIZE;
    const lz = ((z % CHUNK_SIZE) + CHUNK_SIZE) % CHUNK_SIZE;
    return chunk[blockIndex(lx, y, lz)];
  }

  setBlock(x: number, y: number, z: number, type: BlockType): void {
    if (y < WORLD_MIN_Y || y > WORLD_MAX_Y) return;
    const cx = Math.floor(x / CHUNK_SIZE);
    const cz = Math.floor(z / CHUNK_SIZE);
    const chunk = this.getOrGenerateChunk(cx, cz);
    if (y < LAZY_UNDERGROUND_MIN_Y + 4) {
      this.hydrateDeepUnderground(cx, cz, chunk);
    }
    const lx = ((x % CHUNK_SIZE) + CHUNK_SIZE) % CHUNK_SIZE;
    const lz = ((z % CHUNK_SIZE) + CHUNK_SIZE) % CHUNK_SIZE;
    chunk[blockIndex(lx, y, lz)] = type;
    this.dirtyChunks.add(getChunkKey(cx, cz));
    this.markChunkRenderDepth(cx, cz, y);
    if (lx === 0) {
      this.dirtyChunks.add(getChunkKey(cx - 1, cz));
      this.markChunkRenderDepth(cx - 1, cz, y);
    }
    if (lx === CHUNK_SIZE - 1) {
      this.dirtyChunks.add(getChunkKey(cx + 1, cz));
      this.markChunkRenderDepth(cx + 1, cz, y);
    }
    if (lz === 0) {
      this.dirtyChunks.add(getChunkKey(cx, cz - 1));
      this.markChunkRenderDepth(cx, cz - 1, y);
    }
    if (lz === CHUNK_SIZE - 1) {
      this.dirtyChunks.add(getChunkKey(cx, cz + 1));
      this.markChunkRenderDepth(cx, cz + 1, y);
    }
  }

  getTerrainHeight(x: number, z: number): number {
    for (let y = WORLD_MAX_Y; y >= WORLD_MIN_Y; y--) {
      if (isSolid(this.getBlock(x, y, z))) return y;
    }
    return 0;
  }
}

export const worldManager = new WorldManager();
