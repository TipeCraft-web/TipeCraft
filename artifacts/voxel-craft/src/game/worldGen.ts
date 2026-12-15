import { createNoise2D, createNoise3D } from 'simplex-noise';
import {
  BlockType,
  getWaterLevel,
  isLavaBlock,
  getLavaLevel,
  lavaTypeFromLevel,
  isSolid,
  isWaterBlock,
  waterTypeFromLevel,
} from './blocks';
import { Biome, BIOME_DEFS } from './biomes';
import { STRUCTURE_GENERATORS, StructureKey, BP } from './structures';

export const CHUNK_SIZE = 16;
export const WORLD_MIN_Y = -64;
export const WORLD_MAX_Y = 512;
export const WORLD_HEIGHT = WORLD_MAX_Y - WORLD_MIN_Y + 1;
export const WORLD_BORDER_LIMIT = 1_048_576;
export const DEFAULT_CHUNK_RENDER_MIN_Y = 24;
export const SEA_LEVEL = 62;
export const FAR_LANDS_START = 2_000_000;

export type WorldType = 'normal' | 'superflat';
export type ChunkData = Uint8Array;

export function getChunkKey(cx: number, cz: number): string {
  return `${cx},${cz}`;
}

/** Höchste Höhe in einem Chunk, an der irgendein Block (nicht Luft) steht. */
function findHighestNonAirY(chunk: ChunkData): number {
  const layerStride = CHUNK_SIZE;
  const columnStride = CHUNK_SIZE * WORLD_HEIGHT;
  for (let y = WORLD_MAX_Y; y >= WORLD_MIN_Y; y--) {
    const layerBase = (y - WORLD_MIN_Y) * layerStride;
    for (let lz = 0; lz < CHUNK_SIZE; lz++) {
      const rowBase = layerBase + lz * columnStride;
      for (let lx = 0; lx < CHUNK_SIZE; lx++) {
        if (chunk[rowBase + lx] !== BlockType.AIR) return y;
      }
    }
  }
  return WORLD_MIN_Y;
}

export function blockIndex(lx: number, y: number, lz: number): number {
  return lx + (y - WORLD_MIN_Y) * CHUNK_SIZE + lz * CHUNK_SIZE * WORLD_HEIGHT;
}

let contNoise = createNoise2D();
let erosionNoise = createNoise2D();
let tempNoise = createNoise2D();
let humidityNoise = createNoise2D();
let weirdnessNoise = createNoise2D();
let detailNoise = createNoise2D();
let jaggedNoise = createNoise2D();
let densityNoise3D = createNoise3D();
let caveNoiseA3D = createNoise3D();
let caveNoiseB3D = createNoise3D();
let stoneVarNoise3D = createNoise3D();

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
  contNoise = createNoise2D(random);
  erosionNoise = createNoise2D(random);
  tempNoise = createNoise2D(random);
  humidityNoise = createNoise2D(random);
  weirdnessNoise = createNoise2D(random);
  detailNoise = createNoise2D(random);
  jaggedNoise = createNoise2D(random);
  densityNoise3D = createNoise3D(random);
  caveNoiseA3D = createNoise3D(random);
  caveNoiseB3D = createNoise3D(random);
  stoneVarNoise3D = createNoise3D(random);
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

interface ColumnSample {
  biome: Biome;
  baseSurfaceY: number;
  overhangAmp: number;
  isRiver: boolean;
  isMountain: boolean;
}

// Multi-Noise Klima & Terrain-Höhenberechnung ohne harte Biom-Stufen
function sampleColumn(wx: number, wz: number): ColumnSample {
  const farDist = Math.max(Math.abs(wx), Math.abs(wz));
  if (farDist >= FAR_LANDS_START) {
    const scale = 1 + (farDist - FAR_LANDS_START) * 0.8;
    const n1 = contNoise(wx * 0.002 * scale, wz * 0.002 * scale);
    const n2 = weirdnessNoise(wx * 0.005 * scale, wz * 0.005 * scale);
    const height = Math.max(20, Math.min(220, Math.floor(95 + n1 * 70 + n2 * 45)));
    return {
      biome: height > 135 ? Biome.MOUNTAINS : Biome.PLAINS,
      baseSurfaceY: height,
      overhangAmp: 38,
      isRiver: false,
      isMountain: height > 135,
    };
  }

  // 1. Kontinentalität: Ozean vs. Inland (sehr weiche Übergänge)
  const cont =
    contNoise(wx * 0.0009, wz * 0.0009) * 0.72 +
    contNoise(wx * 0.0024 + 41.2, wz * 0.0024 - 19.8) * 0.28;

  // 2. Erosion & Peaks/Valleys
  const eros = erosionNoise(wx * 0.0014 - 13.5, wz * 0.0014 + 67.1);
  const weird =
    weirdnessNoise(wx * 0.0016 + 91.4, wz * 0.0016 - 33.7) * 0.8 +
    detailNoise(wx * 0.0045, wz * 0.0045) * 0.2;
  const pv = 1 - Math.abs(3 * Math.abs(weird) - 2);

  // 3. Temperatur & Feuchtigkeit (großräumige Klimazonen ohne abrupte Kanten)
  const temp = tempNoise(wx * 0.00075 + 120.3, wz * 0.00075 - 88.4);
  const humid = humidityNoise(wx * 0.00085 - 54.1, wz * 0.00085 + 142.9);

  // 4. Regionale Zerklüftung (ca. 25 % der Welt)
  const jagRaw = jaggedNoise(wx * 0.0019 + 305.1, wz * 0.0019 - 211.7);
  const jagFactor = smoothStep((jagRaw - 0.18) * 2.2);

  // Ozean-Faktor (weich von cont = -0.18 bis -0.45)
  const oceanFactor = smoothStep((-0.16 - cont) * 3.5);

  // Seltene Mega-Berge (bis Y = 200)
  const mountainScore =
    smoothStep((cont - 0.22) * 2.4) *
    smoothStep((-0.05 - eros) * 2.2) *
    smoothStep((pv + 0.15) * 1.4);

  // Hügeligeres, kontinuierliches Gelände (ohne Biom-Abhängigkeit -> keine harten Biom-Kanten!)
  const rollingHills =
    detailNoise(wx * 0.0048 + 17.3, wz * 0.0048 - 29.1) * 11.5 +
    detailNoise(wx * 0.0115, wz * 0.0115) * 5.8 +
    detailNoise(wx * 0.028, wz * 0.028) * 2.1;

  const mediumHills =
    smoothStep((0.18 - eros) * 2.0) *
    smoothStep((pv + 0.35) * 1.2) *
    16;

  const plainsHeight =
    70 +
    cont * 12 +
    (1 - eros) * 10 +
    pv * 8 +
    rollingHills +
    mediumHills;

  const oceanDepth = 42 + (cont + 0.5) * 22 + detailNoise(wx * 0.015, wz * 0.015) * 3;
  let height = plainsHeight * (1 - oceanFactor) + oceanDepth * oceanFactor;

  // Gebirgszüge aufsetzen
  if (mountainScore > 0.01) {
    const ridge = 1 - Math.abs(weirdnessNoise(wx * 0.0026 - 50, wz * 0.0026 + 80));
    const peakBoost = Math.pow(mountainScore, 1.35) * (58 + ridge * 68);
    height += peakBoost;
  }

  // Sanfte, breite Flüsse entlang |weird| ≈ 0 (nur an Land, nicht im tiefen Ozean)
  const absW = Math.abs(weird);
  let isRiver = false;
  if (oceanFactor < 0.35 && absW < 0.095 && mountainScore < 0.35) {
    const riverBlend = 1 - smoothStep(absW / 0.095);
    const riverBedY = SEA_LEVEL - 4 - riverBlend * 3;
    height = height * (1 - riverBlend * 0.92) + riverBedY * (riverBlend * 0.92);
    if (riverBlend > 0.45) isRiver = true;
  }

  const finalY = Math.max(WORLD_MIN_Y + 8, Math.min(WORLD_MAX_Y - 24, Math.round(height)));

  // Biom aus Klima + tatsächlicher Höhe bestimmen (passt immer zur Geländehöhe!)
  let biome: Biome;
  if (finalY < SEA_LEVEL - 4 && !isRiver) {
    biome = Biome.OCEAN;
  } else if (mountainScore > 0.48 || finalY >= 128) {
    biome = Biome.MOUNTAINS;
  } else if (temp < -0.28) {
    biome = Biome.TAIGA;
  } else if (temp > 0.42) {
    if (humid < -0.15) {
      biome = eros < -0.1 ? Biome.MESA : Biome.DESERT;
    } else if (humid < 0.25) {
      biome = Biome.SAVANNA;
    } else {
      biome = Biome.JUNGLE;
    }
  } else {
    if (humid > 0.38 && finalY <= SEA_LEVEL + 3) {
      biome = Biome.SWAMP;
    } else if (humid > 0.12) {
      biome = Biome.FOREST;
    } else {
      biome = Biome.PLAINS;
    }
  }

  // 3D-Überhang-Amplitude: 0 an Küsten & unter Wasser, moderat bei Bergen/Zerklüftung
  const nearWater = finalY <= SEA_LEVEL + 3 || isRiver;
  const overhangAmp = nearWater
    ? 0
    : mountainScore * 9.5 + jagFactor * 6.5;

  return {
    biome,
    baseSurfaceY: finalY,
    overhangAmp,
    isRiver,
    isMountain: biome === Biome.MOUNTAINS || mountainScore > 0.45,
  };
}

export function getBiomeAt(wx: number, wz: number): Biome {
  return sampleColumn(Math.floor(wx), Math.floor(wz)).biome;
}

const BIOME_STRUCTURES: Record<Biome, StructureKey[]> = {
  [Biome.PLAINS]: ['OAK_HOUSE', 'VILLAGE_WELL', 'STONE_CIRCLE', 'GRAVEYARD', 'OUTPOST_TOWER'],
  [Biome.FOREST]: ['OAK_HOUSE', 'ANCIENT_LIBRARY', 'MUSHROOM_HOLLOW', 'RUINED_TOWER'],
  [Biome.DESERT]: ['DESERT_PYRAMID', 'DESERT_WELL', 'MESA_RUIN'],
  [Biome.OCEAN]: ['UNDERWATER_RUIN', 'OCEAN_MONUMENT'],
  [Biome.TAIGA]: ['TAIGA_CABIN', 'IGLOO', 'OUTPOST_TOWER', 'STONE_CIRCLE'],
  [Biome.JUNGLE]: ['JUNGLE_TEMPLE', 'MUSHROOM_HOLLOW', 'ANCIENT_LIBRARY'],
  [Biome.SAVANNA]: ['OAK_HOUSE', 'OUTPOST_TOWER', 'GRAVEYARD', 'STONE_CIRCLE'],
  [Biome.SWAMP]: ['SWAMP_HUT', 'GRAVEYARD', 'MUSHROOM_HOLLOW'],
  [Biome.MOUNTAINS]: ['STONE_TOWER', 'RUINED_TOWER', 'MONOLITH', 'BEACON_SHRINE'],
  [Biome.MESA]: ['MESA_RUIN', 'STONE_CIRCLE', 'BLACKSTONE_FORT', 'NETHER_SHRINE'],
};

function getMesaTerracotta(y: number): BlockType {
  const band = ((y % 12) + 12) % 12;
  if (band === 0 || band === 6) return BlockType.WHITE_TERRACOTTA;
  if (band === 1 || band === 2 || band === 9) return BlockType.ORANGE_TERRACOTTA;
  if (band === 3 || band === 10) return BlockType.YELLOW_TERRACOTTA;
  if (band === 4 || band === 7) return BlockType.RED_TERRACOTTA;
  if (band === 5) return BlockType.BROWN_TERRACOTTA;
  return BlockType.TERRACOTTA;
}

function getUndergroundStone(wx: number, y: number, wz: number, biome: Biome): BlockType {
  if (y <= 0) {
    if (y === 0 && pseudoRand(wx * 31 + wz * 17) > 0.5) return BlockType.STONE;
    const v = stoneVarNoise3D(wx * 0.045, y * 0.06, wz * 0.045);
    if (v > 0.62) return BlockType.TUFF;
    return BlockType.DEEPSLATE;
  }
  if (y <= 7 && pseudoRand(wx * 19 + y * 7 + wz * 23) > y / 8) {
    return BlockType.DEEPSLATE;
  }
  if (biome === Biome.MESA && y >= SEA_LEVEL - 4) {
    return getMesaTerracotta(y);
  }
  const pocket = stoneVarNoise3D(wx * 0.038, y * 0.05, wz * 0.038);
  if (pocket > 0.68) return BlockType.GRANITE;
  if (pocket < -0.68) return BlockType.DIORITE;
  if (pocket > 0.46 && pocket <= 0.56) return BlockType.ANDESITE;
  return BlockType.STONE;
}

// Lazy Underground: Füllt tiefe Erze & Deepslate unter Y = 22 erst bei Bedarf
const hydratedChunks = new Set<string>();

export function hydrateDeepUnderground(cx: number, cz: number, data: ChunkData): void {
  const key = getChunkKey(cx, cz);
  if (hydratedChunks.has(key)) return;
  hydratedChunks.add(key);

  const originX = cx * CHUNK_SIZE;
  const originZ = cz * CHUNK_SIZE;
  const strideY = CHUNK_SIZE;
  const strideZ = CHUNK_SIZE * WORLD_HEIGHT;

  for (let lz = 0; lz < CHUNK_SIZE; lz++) {
    const wz = originZ + lz;
    const zBase = lz * strideZ;
    for (let lx = 0; lx < CHUNK_SIZE; lx++) {
      const wx = originX + lx;
      let idx = zBase + lx + strideY; // Y = WORLD_MIN_Y + 1

      for (let y = WORLD_MIN_Y + 1; y <= 22; y++, idx += strideY) {
        const cur = data[idx];
        if (cur !== BlockType.STONE && cur !== BlockType.DEEPSLATE) continue;

        const isDeep = y <= 4 && (y <= 0 || pseudoRand(wx * 13 + y * 5 + wz * 29) > y / 5);
        const n1 = caveNoiseA3D(wx * 0.14, y * 0.18, wz * 0.14);
        const n2 = caveNoiseB3D(wx * 0.11 + 31, y * 0.15, wz * 0.11 - 17);

        if (y <= -16 && n1 > 0.84) {
          data[idx] = isDeep ? BlockType.DIAMOND_DEEPSLATE : BlockType.DIAMOND_ORE;
        } else if (y <= 16 && n2 > 0.80) {
          data[idx] = isDeep ? BlockType.GOLD_DEEPSLATE : BlockType.GOLD_ORE;
        } else if (y <= 12 && n1 < -0.82) {
          data[idx] = BlockType.REDSTONE_ORE;
        } else if (y <= 18 && n2 < -0.83) {
          data[idx] = BlockType.LAPIS_ORE;
        } else if (n1 > 0.62 && n2 > 0.35) {
          data[idx] = BlockType.IRON_ORE;
        } else if (isDeep) {
          data[idx] = stoneVarNoise3D(wx * 0.05, y * 0.06, wz * 0.05) > 0.62
            ? BlockType.TUFF
            : BlockType.DEEPSLATE;
        }
      }
    }
  }
}

// ───────── Strukturplanung (chunk-übergreifend) ─────────
// Strukturen sind teils grösser als ein Chunk (Pyramide 21, Ozean-Monument 33 Blöcke).
// Die Planung hängt deshalb NUR von (cx, cz) + Weltseed ab (nicht von Chunk-Daten): so kann jeder
// Chunk selbst ausrechnen, welche Strukturen aus Nachbar-Chunks in ihn hineinragen, und deren Teile schreiben.
const STRUCTURE_REACH_CHUNKS = 3; // so weit (in Chunks) werden Nachbar-Strukturen berücksichtigt
const STRUCTURE_SPACING_CHUNKS = 2; // Mindestabstand zwischen grossen Strukturen und anderen
const OCEAN_MONUMENT_HEIGHT = 26; // Oberkante des Monuments soll ungefähr auf Meeresspiegel enden
const BIG_STRUCTURES = new Set<StructureKey>([
  'DESERT_PYRAMID', 'OCEAN_MONUMENT', 'JUNGLE_TEMPLE', 'STONE_CIRCLE', 'ANCIENT_LIBRARY',
]);

export interface StructurePlan {
  key: StructureKey;
  x: number;
  y: number;
  z: number;
  roll: number;
}

const structureCandidates = new Map<string, StructurePlan | null>();
const structureBlockCache = new Map<string, BP[]>();

function clearStructureCaches(): void {
  structureCandidates.clear();
  structureBlockCache.clear();
}

function getStructureCandidate(cx: number, cz: number): StructurePlan | null {
  const cacheKey = `${cx},${cz}`;
  const cached = structureCandidates.get(cacheKey);
  if (cached !== undefined) return cached;

  let plan: StructurePlan | null = null;
  const roll = pseudoRand(cx * 7919 + cz * 3571);
  if (roll > 0.91) {
    const originX = cx * CHUNK_SIZE;
    const originZ = cz * CHUNK_SIZE;
    const options = BIOME_STRUCTURES[sampleColumn(originX + 8, originZ + 8).biome];
    let key = options[Math.floor(pseudoRand(cx * 13 + cz * 17) * options.length)];
    const sH = sampleColumn(originX + 5, originZ + 5).baseSurfaceY;

    // Monument nur in tiefem Wasser (sonst ragt es zu weit aus dem Meer) -> sonst kleine Ruine
    if (key === 'OCEAN_MONUMENT' && sH > SEA_LEVEL - OCEAN_MONUMENT_HEIGHT + 6) key = 'UNDERWATER_RUIN';

    if (sH > 10 && sH < WORLD_MAX_Y - 25) {
      const y =
        key === 'OCEAN_MONUMENT'
          ? Math.min(sH, SEA_LEVEL - OCEAN_MONUMENT_HEIGHT)
          : key === 'UNDERWATER_RUIN'
            ? Math.min(SEA_LEVEL - 4, sH)
            : sH;
      plan = { key, x: originX + 5, y, z: originZ + 5, roll };
    }
  }

  if (structureCandidates.size > 8192) structureCandidates.clear();
  structureCandidates.set(cacheKey, plan);
  return plan;
}

// Kandidat gilt nur, wenn in der Nähe keine "stärkere" Struktur steht (verhindert Überlappung grosser Bauten)
export function getStructurePlan(cx: number, cz: number): StructurePlan | null {
  const plan = getStructureCandidate(cx, cz);
  if (!plan) return null;
  const big = BIG_STRUCTURES.has(plan.key);
  for (let dz = -STRUCTURE_SPACING_CHUNKS; dz <= STRUCTURE_SPACING_CHUNKS; dz++) {
    for (let dx = -STRUCTURE_SPACING_CHUNKS; dx <= STRUCTURE_SPACING_CHUNKS; dx++) {
      if (dx === 0 && dz === 0) continue;
      const other = getStructureCandidate(cx + dx, cz + dz);
      if (!other) continue;
      if (!big && !BIG_STRUCTURES.has(other.key)) continue;
      if (other.roll > plan.roll || (other.roll === plan.roll && (dx < 0 || (dx === 0 && dz < 0)))) return null;
    }
  }
  return plan;
}

function getStructureBlocks(cx: number, cz: number, plan: StructurePlan): BP[] {
  const cacheKey = `${cx},${cz}`;
  let blocks = structureBlockCache.get(cacheKey);
  if (!blocks) {
    blocks = STRUCTURE_GENERATORS[plan.key](plan.x, plan.y, plan.z);
    if (structureBlockCache.size >= 24) {
      const oldest = structureBlockCache.keys().next().value;
      if (oldest !== undefined) structureBlockCache.delete(oldest);
    }
    structureBlockCache.set(cacheKey, blocks);
  }
  return blocks;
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
        const block = y === WORLD_MIN_Y ? BlockType.BEDROCK : y === 60 ? BlockType.GRASS : y >= 57 ? BlockType.DIRT : BlockType.STONE;
        data.fill(block, rowStart, rowStart + CHUNK_SIZE);
      }
    }
    hydratedChunks.add(getChunkKey(cx, cz));
    return data;
  }

  const originX = cx * CHUNK_SIZE;
  const originZ = cz * CHUNK_SIZE;

  // 18x18 Spalten-Cache (16x16 Chunk + 1 Block Nachbar-Rand für echte Steigungs- & Uferprüfung)
  const padSize = CHUNK_SIZE + 2;
  const columns: ColumnSample[] = new Array(padSize * padSize);
  let maxChunkSurfaceY = SEA_LEVEL + 4;

  for (let pz = 0; pz < padSize; pz++) {
    const wz = originZ + pz - 1;
    for (let px = 0; px < padSize; px++) {
      const wx = originX + px - 1;
      const col = sampleColumn(wx, wz);
      columns[pz * padSize + px] = col;
      if (col.baseSurfaceY + Math.ceil(col.overhangAmp) > maxChunkSurfaceY) {
        maxChunkSurfaceY = col.baseSurfaceY + Math.ceil(col.overhangAmp);
      }
    }
  }

  const topScanY = Math.min(WORLD_MAX_Y - 1, maxChunkSurfaceY + 4);
  const surfaceHeights = new Int16Array(CHUNK_SIZE * CHUNK_SIZE);

  // 3D-Dichte-Gitter (2x4x2 Trilinear-Interpolation nur für Überhänge in Bergen/Zerklüftung)
  const gridX = 9; // 0..16 in 2er-Schritten
  const gridZ = 9;
  const minGridY = 20;
  const maxGridY = Math.min(WORLD_MAX_Y, Math.ceil(topScanY / 4) * 4 + 4);
  const gridYCount = Math.floor((maxGridY - minGridY) / 4) + 1;
  const densityGrid = new Float32Array(gridX * gridYCount * gridZ);

  for (let gz = 0; gz < gridZ; gz++) {
    const wz = originZ + gz * 2;
    for (let gx = 0; gx < gridX; gx++) {
      const wx = originX + gx * 2;
      const farDist = Math.max(Math.abs(wx), Math.abs(wz));
      const fScale = farDist >= FAR_LANDS_START ? 1 + (farDist - FAR_LANDS_START) * 0.8 : 1;

      for (let gy = 0; gy < gridYCount; gy++) {
        const wy = minGridY + gy * 4;
        const d = densityNoise3D(wx * 0.032 * fScale, wy * 0.045, wz * 0.032 * fScale);
        densityGrid[(gz * gridX + gx) * gridYCount + gy] = d;
      }
    }
  }

  for (let lz = 0; lz < CHUNK_SIZE; lz++) {
    const wz = originZ + lz;
    const zBase = lz * strideZ;
    const pz = lz + 1;

    const gz0 = lz >> 1;
    const gz1 = gz0 + 1;
    const tz = (lz & 1) * 0.5;

    for (let lx = 0; lx < CHUNK_SIZE; lx++) {
      const wx = originX + lx;
      const px = lx + 1;
      const col = columns[pz * padSize + px];
      const bd = BIOME_DEFS[col.biome];

      // Nachbarhöhen für Steigungs- & Ufererkennung (verhindert Gras unter Wasser & Streifen)
      const hN = columns[(pz - 1) * padSize + px].baseSurfaceY;
      const hS = columns[(pz + 1) * padSize + px].baseSurfaceY;
      const hW = columns[pz * padSize + (px - 1)].baseSurfaceY;
      const hE = columns[pz * padSize + (px + 1)].baseSurfaceY;
      const maxNeighborDiff = Math.max(
        Math.abs(col.baseSurfaceY - hN),
        Math.abs(col.baseSurfaceY - hS),
        Math.abs(col.baseSurfaceY - hW),
        Math.abs(col.baseSurfaceY - hE),
      );
      const minNeighborY = Math.min(col.baseSurfaceY, hN, hS, hW, hE);

      const gx0 = lx >> 1;
      const gx1 = gx0 + 1;
      const tx = (lx & 1) * 0.5;

      // 1. Bedrock
      data[zBase + lx] = BlockType.BEDROCK;

      // 2. Schnelle Stein-Füllung von WORLD_MIN_Y + 1 bis minGridY - 1
      let idx = zBase + lx + strideY;
      for (let y = WORLD_MIN_Y + 1; y < minGridY; y++, idx += strideY) {
        data[idx] = y <= 0 ? BlockType.DEEPSLATE : BlockType.STONE;
      }

      // 3. Gelände + 3D-Überhänge + Höhlen ab minGridY
      let solidDepth = 10;
      let highestSolidY = -1;

      for (let y = topScanY; y >= minGridY; y--) {
        const yOff = y - minGridY;
        const gy0 = yOff >> 2;
        const gy1 = Math.min(gridYCount - 1, gy0 + 1);
        const ty = (yOff & 3) * 0.25;

        let overhang = 0;
        if (col.overhangAmp > 0.01) {
          const c000 = densityGrid[(gz0 * gridX + gx0) * gridYCount + gy0];
          const c100 = densityGrid[(gz0 * gridX + gx1) * gridYCount + gy0];
          const c010 = densityGrid[(gz1 * gridX + gx0) * gridYCount + gy0];
          const c110 = densityGrid[(gz1 * gridX + gx1) * gridYCount + gy0];
          const c001 = densityGrid[(gz0 * gridX + gx0) * gridYCount + gy1];
          const c101 = densityGrid[(gz0 * gridX + gx1) * gridYCount + gy1];
          const c011 = densityGrid[(gz1 * gridX + gx0) * gridYCount + gy1];
          const c111 = densityGrid[(gz1 * gridX + gx1) * gridYCount + gy1];

          const c00 = c000 + (c100 - c000) * tx;
          const c10 = c010 + (c110 - c010) * tx;
          const c01 = c001 + (c101 - c001) * tx;
          const c11 = c011 + (c111 - c011) * tx;
          const c0 = c00 + (c10 - c00) * tz;
          const c1 = c01 + (c11 - c01) * tz;
          overhang = (c0 + (c1 - c0) * ty) * col.overhangAmp;
        }

        const effectiveSurface = col.baseSurfaceY + overhang;
        let isTerrainSolid = y <= effectiveSurface;

        // Spaghetti- & Cheese-Caves (nicht direkt unter Wasser, damit Meere nicht auslaufen)
        if (isTerrainSolid && y < col.baseSurfaceY - 3 && y < SEA_LEVEL - 2) {
          const ca = caveNoiseA3D(wx * 0.028, y * 0.042, wz * 0.028);
          const cb = caveNoiseB3D(wx * 0.028 + 73, y * 0.042, wz * 0.028 - 41);
          if (ca * ca + cb * cb < 0.0085) {
            isTerrainSolid = false;
          }
        }

        const writeIdx = zBase + (y - WORLD_MIN_Y) * strideY + lx;

        if (!isTerrainSolid) {
          solidDepth = 0;
          if (y <= SEA_LEVEL) {
            data[writeIdx] = BlockType.WATER;
          }
          continue;
        }

        // Terrain ist solid: Blocktyp nach Tiefe, Wasserlinie und Steilheit wählen
        const isUnderwater = y < SEA_LEVEL || (y === SEA_LEVEL && minNeighborY < SEA_LEVEL);
        const isBeachZone = !isUnderwater && y <= SEA_LEVEL + 1 && minNeighborY <= SEA_LEVEL;
        const isSteepCliff = maxNeighborDiff >= 3 || (col.isMountain && y >= 112);

        let block: BlockType;
        if (solidDepth === 0) {
          // Oberster Block einer Fläche
          if (isUnderwater) {
            // Unter Wasser NIEMALS Gras oder Podzol!
            if (col.biome === Biome.SWAMP) block = BlockType.MUD;
            else if (col.biome === Biome.OCEAN) block = y < SEA_LEVEL - 10 ? BlockType.GRAVEL : BlockType.SAND;
            else block = BlockType.SAND;
          } else if (isBeachZone && col.biome !== Biome.SWAMP && col.biome !== Biome.MESA && !isSteepCliff) {
            block = BlockType.SAND;
          } else if (col.biome === Biome.MESA) {
            block = y <= SEA_LEVEL + 6 ? BlockType.RED_SAND : getMesaTerracotta(y);
          } else if ((col.biome === Biome.MOUNTAINS && y >= 134) || (col.biome === Biome.TAIGA && y >= 118)) {
            block = BlockType.SNOW_BLOCK;
          } else if (isSteepCliff) {
            block = BlockType.STONE;
          } else {
            block = bd.surfaceBlock;
          }
        } else if (solidDepth <= 3) {
          // 1..3 Blöcke unter der Oberfläche
          if (isUnderwater) {
            block = col.biome === Biome.SWAMP ? BlockType.CLAY : BlockType.SAND;
          } else if (isBeachZone && col.biome !== Biome.SWAMP && col.biome !== Biome.MESA && !isSteepCliff) {
            block = BlockType.SANDSTONE;
          } else if (col.biome === Biome.MESA) {
            block = getMesaTerracotta(y);
          } else if (isSteepCliff) {
            block = BlockType.STONE;
          } else {
            block = bd.subSurfaceBlock;
          }
        } else {
          // Tieferer Stein + Kohle-/Kupfererze in Bergen
          if (y >= 24 && y <= 140) {
            const oreVal = caveNoiseA3D(wx * 0.16, y * 0.2, wz * 0.16);
            if (oreVal > 0.78) block = BlockType.COAL_ORE;
            else if (oreVal < -0.80 && y <= 96) block = BlockType.COPPER_ORE;
            else block = getUndergroundStone(wx, y, wz, col.biome);
          } else {
            block = getUndergroundStone(wx, y, wz, col.biome);
          }
        }

        data[writeIdx] = block;
        if (highestSolidY === -1) highestSolidY = y;
        solidDepth++;
      }

      surfaceHeights[lz * CHUNK_SIZE + lx] = highestSolidY;
    }
  }

  // Bäume (nur auf echtem Landboden: Gras, Podzol, Grobe Erde, Schlamm, Sand für Kakteen)
  for (let lz = 3; lz <= CHUNK_SIZE - 4; lz++) {
    const wz = originZ + lz;
    for (let lx = 3; lx <= CHUNK_SIZE - 4; lx++) {
      const wx = originX + lx;
      const surfaceY = surfaceHeights[lz * CHUNK_SIZE + lx];
      if (surfaceY <= SEA_LEVEL + 1 || surfaceY >= WORLD_MAX_Y - 16) continue;

      const groundIdx = blockIndex(lx, surfaceY, lz);
      const groundBlock = data[groundIdx];
      const col = columns[(lz + 1) * padSize + (lx + 1)];
      const bd = BIOME_DEFS[col.biome];

      if (bd.treeDensity <= 0) continue;
      const roll = pseudoRand(wx * 1234.567 + wz * 89.123);
      if (roll >= bd.treeDensity) continue;

      if (col.biome === Biome.DESERT) {
        if (groundBlock !== BlockType.SAND && groundBlock !== BlockType.RED_SAND) continue;
        const cactusH = 2 + Math.floor(pseudoRand(wx + wz * 3) * 3);
        for (let ty = 1; ty <= cactusH; ty++) {
          data[blockIndex(lx, surfaceY + ty, lz)] = BlockType.CACTUS;
        }
        continue;
      }

      // Bäume spawnen NUR auf natürlichen Erdböden (niemals auf Stein, Wasser oder Sandstrand)
      if (
        groundBlock !== BlockType.GRASS &&
        groundBlock !== BlockType.PODZOL &&
        groundBlock !== BlockType.COARSE_DIRT &&
        groundBlock !== BlockType.MUD &&
        groundBlock !== BlockType.DIRT
      ) {
        continue;
      }

      const rawMaxH = col.biome === Biome.SWAMP ? 6 : bd.treeTrunkMax;
      const rawMinH = col.biome === Biome.SWAMP ? 4 : Math.max(3, bd.treeTrunkMin);
      const trunkH = rawMinH + Math.floor(pseudoRand(wx * 3 + wz) * (rawMaxH - rawMinH + 1));

      for (let ty = 1; ty <= trunkH; ty++) {
        data[blockIndex(lx, surfaceY + ty, lz)] = bd.treeLog;
      }

      const leafRadius = Math.min(3, Math.max(2, bd.treeLeafRadius));
      for (let ly = trunkH - 1; ly <= trunkH + 1; ly++) {
        const radius = ly <= trunkH ? leafRadius : Math.max(1, leafRadius - 1);
        for (let dx = -radius; dx <= radius; dx++) {
          for (let dz = -radius; dz <= radius; dz++) {
            if (Math.abs(dx) === radius && Math.abs(dz) === radius) continue;
            const nlx = lx + dx;
            const nlz = lz + dz;
            const ny = surfaceY + ly;
            if (nlx < 0 || nlx >= CHUNK_SIZE || nlz < 0 || nlz >= CHUNK_SIZE || ny > WORLD_MAX_Y) continue;
            const leafIdx = blockIndex(nlx, ny, nlz);
            if (data[leafIdx] === BlockType.AIR) {
              data[leafIdx] = bd.treeLeaf;
            }
          }
        }
      }
    }
  }

  // Strukturen: auch die Teile von Strukturen aus Nachbar-Chunks schreiben, die in diesen Chunk hineinragen
  for (let dz = -STRUCTURE_REACH_CHUNKS; dz <= STRUCTURE_REACH_CHUNKS; dz++) {
    for (let dx = -STRUCTURE_REACH_CHUNKS; dx <= STRUCTURE_REACH_CHUNKS; dx++) {
      const plan = getStructurePlan(cx + dx, cz + dz);
      if (!plan) continue;
      const placements = getStructureBlocks(cx + dx, cz + dz, plan);
      for (let i = 0; i < placements.length; i++) {
        const [wx, wy, wz, type] = placements[i];
        const lx = wx - originX;
        const lz = wz - originZ;
        if (lx < 0 || lx >= CHUNK_SIZE || lz < 0 || lz >= CHUNK_SIZE) continue;
        if (wy < WORLD_MIN_Y + 1 || wy > WORLD_MAX_Y) continue;
        data[blockIndex(lx, wy, lz)] = type;
      }
    }
  }

  return data;
}

class WorldManager {
  chunks = new Map<string, ChunkData>();
  dirtyChunks = new Set<string>();
  // Chunks, die seit dem letzten Speichern neu erzeugt oder verändert wurden (für das Autospeichern)
  private unsavedChunks = new Set<string>();
  // Höchste belegte Höhe pro Chunk (obere Schranke): macht die Höhensuche von ~500 auf wenige Schritte schneller
  private chunkTopY = new Map<string, number>();
  worldType: WorldType = 'normal';
  private seed = createWorldSeed();
  private chunkRenderMinY = new Map<string, number>();

  // Minecraft-Wasserphysik Queue
  private fluidQueue = new Set<string>();
  private fluidTickTimer = 0;
  private lavaQueue = new Set<string>();
  private lavaTickTimer = 0;

  constructor() {
    seedWorldNoise(this.seed);
  }

  getSeed(): number {
    return this.seed;
  }

  resetWorld(worldType: WorldType, seed = createWorldSeed()): void {
    this.worldType = worldType;
    this.seed = seed >>> 0;
    seedWorldNoise(this.seed);
    clearStructureCaches();
    this.chunks.clear();
    this.dirtyChunks.clear();
    this.unsavedChunks.clear();
    this.chunkTopY.clear();
    this.chunkRenderMinY.clear();
    this.fluidQueue.clear();
    this.fluidTickTimer = 0;
    this.lavaQueue.clear();
    this.lavaTickTimer = 0;
    hydratedChunks.clear();
  }

  snapshot(): WorldSnapshot {
    return {
      worldType: this.worldType,
      seed: this.seed,
      chunks: Array.from(this.chunks, ([key, data]) => {
        const [cxStr, czStr] = key.split(',');
        hydrateDeepUnderground(Number(cxStr), Number(czStr), data);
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
      hydratedChunks.add(chunk.key);
      if (chunk.renderMinY < DEFAULT_CHUNK_RENDER_MIN_Y) {
        this.chunkRenderMinY.set(chunk.key, chunk.renderMinY);
      }
    }
  }

  getWorldSeed(): number {
    return this.seed;
  }

  /** Gibt es Chunks, die noch nicht gespeichert wurden? */
  hasUnsavedChunks(): boolean {
    return this.unsavedChunks.size > 0;
  }

  /**
   * Entnimmt bis zu `limit` ungespeicherte Chunks (Kopien) und markiert sie als gespeichert.
   * Schlägt das Speichern fehl, müssen die Schlüssel mit requeueUnsavedChunks zurückgegeben werden.
   */
  takeUnsavedChunks(limit = Infinity): WorldChunkSnapshot[] {
    const out: WorldChunkSnapshot[] = [];
    for (const key of this.unsavedChunks) {
      if (out.length >= limit) break;
      this.unsavedChunks.delete(key);
      const data = this.chunks.get(key);
      if (!data) continue;
      const [cxStr, czStr] = key.split(',');
      hydrateDeepUnderground(Number(cxStr), Number(czStr), data);
      out.push({
        key,
        data: data.slice(),
        renderMinY: this.chunkRenderMinY.get(key) ?? DEFAULT_CHUNK_RENDER_MIN_Y,
      });
    }
    return out;
  }

  requeueUnsavedChunks(keys: string[]): void {
    for (const key of keys) {
      if (this.chunks.has(key)) this.unsavedChunks.add(key);
    }
  }

  /** Markiert alle geladenen Chunks als ungespeichert (z. B. beim ersten Speichern einer Welt). */
  markAllChunksUnsaved(): void {
    for (const key of this.chunks.keys()) this.unsavedChunks.add(key);
  }

  snapshotChunkNeighborhood(cx: number, cz: number): WorldChunkSnapshot[] {
    const snapshots: WorldChunkSnapshot[] = [];
    const offsets: [number, number][] = [
      [0, 0],
      [1, 0],
      [-1, 0],
      [0, 1],
      [0, -1],
    ];
    for (let i = 0; i < offsets.length; i++) {
      const [dx, dz] = offsets[i];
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
      this.unsavedChunks.add(chunk.key);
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
    const nextMin = Math.max(WORLD_MIN_Y, y - 2);
    const previous = this.chunkRenderMinY.get(key) ?? DEFAULT_CHUNK_RENDER_MIN_Y;
    if (nextMin < previous) this.chunkRenderMinY.set(key, nextMin);
  }

  /**
   * Alle Blöcke eines geladenen Chunks, die von der frisch generierten Welt abweichen
   * (= Änderungen des Spielers, auch aus gespeicherten Welten).
   */
  getEditedBlocksOfChunk(key: string): { x: number; y: number; z: number; blockType: number }[] {
    const data = this.chunks.get(key);
    if (!data) return [];
    const [cxStr, czStr] = key.split(',');
    const cx = Number(cxStr), cz = Number(czStr);
    const base = generateChunk(cx, cz, this.worldType);
    // beide Seiten gleich behandeln (tiefe Schichten werden sonst nur einseitig gefüllt)
    hydrateDeepUnderground(cx, cz, data);
    hydratedChunks.delete(key);
    hydrateDeepUnderground(cx, cz, base);
    const out: { x: number; y: number; z: number; blockType: number }[] = [];
    const strideZ = CHUNK_SIZE * WORLD_HEIGHT;
    for (let i = 0; i < data.length; i++) {
      if (data[i] === base[i]) continue;
      const lx = i % CHUNK_SIZE;
      const y = Math.floor(i / CHUNK_SIZE) % WORLD_HEIGHT + WORLD_MIN_Y;
      const lz = Math.floor(i / strideZ);
      out.push({ x: cx * CHUNK_SIZE + lx, y, z: cz * CHUNK_SIZE + lz, blockType: data[i] });
    }
    return out;
  }

  getLoadedChunkKeys(): string[] {
    return [...this.chunks.keys()];
  }

  getOrGenerateChunk(cx: number, cz: number): ChunkData {
    const key = getChunkKey(cx, cz);
    let chunk = this.chunks.get(key);
    if (!chunk) {
      chunk = generateChunk(cx, cz, this.worldType);
      this.chunks.set(key, chunk);
      this.unsavedChunks.add(key);
    }
    return chunk;
  }

  getBlock(x: number, y: number, z: number): BlockType {
    if (y < WORLD_MIN_Y) return BlockType.BEDROCK;
    if (y > WORLD_MAX_Y) return BlockType.AIR;
    const cx = Math.floor(x / CHUNK_SIZE);
    const cz = Math.floor(z / CHUNK_SIZE);
    const chunk = this.getOrGenerateChunk(cx, cz);
    if (y <= 24) hydrateDeepUnderground(cx, cz, chunk);
    const lx = ((x % CHUNK_SIZE) + CHUNK_SIZE) % CHUNK_SIZE;
    const lz = ((z % CHUNK_SIZE) + CHUNK_SIZE) % CHUNK_SIZE;
    return chunk[blockIndex(lx, y, lz)];
  }

  private enqueueFluidNeighbors(x: number, y: number, z: number): void {
    for (const key of [
      `${x},${y},${z}`, `${x + 1},${y},${z}`, `${x - 1},${y},${z}`, `${x},${y},${z + 1}`, `${x},${y},${z - 1}`,
      `${x},${y + 1},${z}`, `${x},${y - 1},${z}`,
    ]) this.lavaQueue.add(key);
    this.fluidQueue.add(`${x},${y},${z}`);
    this.fluidQueue.add(`${x + 1},${y},${z}`);
    this.fluidQueue.add(`${x - 1},${y},${z}`);
    this.fluidQueue.add(`${x},${y},${z + 1}`);
    this.fluidQueue.add(`${x},${y},${z - 1}`);
    if (y + 1 <= WORLD_MAX_Y) this.fluidQueue.add(`${x},${y + 1},${z}`);
    if (y - 1 >= WORLD_MIN_Y) this.fluidQueue.add(`${x},${y - 1},${z}`);
  }

  setBlock(x: number, y: number, z: number, type: BlockType, triggerFluid = true): void {
    if (y < WORLD_MIN_Y || y > WORLD_MAX_Y) return;
    const cx = Math.floor(x / CHUNK_SIZE);
    const cz = Math.floor(z / CHUNK_SIZE);
    const chunk = this.getOrGenerateChunk(cx, cz);
    if (y <= 26) hydrateDeepUnderground(cx, cz, chunk);

    const lx = ((x % CHUNK_SIZE) + CHUNK_SIZE) % CHUNK_SIZE;
    const lz = ((z % CHUNK_SIZE) + CHUNK_SIZE) % CHUNK_SIZE;
    const idx = blockIndex(lx, y, lz);
    const prev = chunk[idx];
    if (prev === type) return;

    chunk[idx] = type;
    this.dirtyChunks.add(getChunkKey(cx, cz));
    this.unsavedChunks.add(getChunkKey(cx, cz));
    const knownTop = this.chunkTopY.get(getChunkKey(cx, cz));
    if (knownTop !== undefined && type !== BlockType.AIR && y > knownTop) this.chunkTopY.set(getChunkKey(cx, cz), y);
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

    if (triggerFluid && (isWaterBlock(type) || isWaterBlock(prev) || isLavaBlock(type) || isLavaBlock(prev) || type === BlockType.AIR)) {
      this.enqueueFluidNeighbors(x, y, z);
    }
  }

  // Minecraft-Wasserphysik Tick (wird im Render-Loop aufgerufen)
  /**
   * Lava: fließt langsamer und kürzer als Wasser (Quelle = 4, Fluss 3…1).
   * Trifft sie auf Wasser, wird die Quelle zu Obsidian, fließende Lava zu Bruchstein.
   */
  private tickLava(dt: number): void {
    if (this.lavaQueue.size === 0) return;
    this.lavaTickTimer += dt;
    if (this.lavaTickTimer < 1.2) return;
    this.lavaTickTimer = 0;

    const batch: string[] = [];
    for (const key of this.lavaQueue) {
      batch.push(key);
      this.lavaQueue.delete(key);
      if (batch.length >= 48) break;
    }
    const dirs: [number, number][] = [[1, 0], [-1, 0], [0, 1], [0, -1]];

    for (const key of batch) {
      const [xs, ys, zs] = key.split(',');
      const x = Number(xs), y = Number(ys), z = Number(zs);
      if (y <= WORLD_MIN_Y || y > WORLD_MAX_Y) continue;
      const current = this.getBlock(x, y, z);
      const above = this.getBlock(x, y + 1, z);
      const below = this.getBlock(x, y - 1, z);

      // Wasser-Kontakt: Obsidian / Bruchstein
      if (isLavaBlock(current)) {
        const wet = isWaterBlock(above) ||
          dirs.some(([dx, dz]) => isWaterBlock(this.getBlock(x + dx, y, z + dz)));
        if (wet) {
          this.setBlock(x, y, z, current === BlockType.LAVA ? BlockType.OBSIDIAN : BlockType.COBBLESTONE, true);
          continue;
        }
      }

      // Fließende Lava neu berechnen
      if (current !== BlockType.LAVA && (current === BlockType.AIR || isLavaBlock(current))) {
        let target = 0;
        if (isLavaBlock(above)) target = 3;
        else {
          for (const [dx, dz] of dirs) {
            const lvl = getLavaLevel(this.getBlock(x + dx, y, z + dz));
            if (lvl - 1 > target) target = lvl - 1;
          }
        }
        const next = lavaTypeFromLevel(target);
        if (next !== current) {
          if (next !== BlockType.AIR && (isWaterBlock(above) || dirs.some(([dx, dz]) => isWaterBlock(this.getBlock(x + dx, y, z + dz))))) {
            this.setBlock(x, y, z, BlockType.COBBLESTONE, true);
            continue;
          }
          this.setBlock(x, y, z, next, true);
        }
      }

      // Ausbreiten
      const updated = this.getBlock(x, y, z);
      const level = getLavaLevel(updated);
      if (level <= 0) continue;
      if (below === BlockType.AIR) {
        this.setBlock(x, y - 1, z, BlockType.LAVA_FLOW_3, true);
      } else if (isWaterBlock(below)) {
        this.setBlock(x, y - 1, z, BlockType.STONE, true);
      } else if (!isLavaBlock(below) && level > 1) {
        const spread = lavaTypeFromLevel(level - 1);
        for (const [dx, dz] of dirs) {
          const nx = x + dx, nz = z + dz;
          const nb = this.getBlock(nx, y, nz);
          if (nb === BlockType.AIR || (isLavaBlock(nb) && nb !== BlockType.LAVA && getLavaLevel(nb) < level - 1)) {
            this.setBlock(nx, y, nz, spread, true);
          }
        }
      }
    }
  }

  tickFluids(dt: number): void {
    this.tickLava(dt);
    if (this.fluidQueue.size === 0) return;
    this.fluidTickTimer += dt;
    if (this.fluidTickTimer < 0.2) return; // 5 Wasser-Ticks pro Sekunde
    this.fluidTickTimer = 0;

    const batch: string[] = [];
    for (const key of this.fluidQueue) {
      batch.push(key);
      this.fluidQueue.delete(key);
      if (batch.length >= 64) break;
    }

    const dirs: [number, number][] = [
      [1, 0],
      [-1, 0],
      [0, 1],
      [0, -1],
    ];

    for (let i = 0; i < batch.length; i++) {
      const [xStr, yStr, zStr] = batch[i].split(',');
      const x = Number(xStr);
      const y = Number(yStr);
      const z = Number(zStr);
      if (y <= WORLD_MIN_Y || y > WORLD_MAX_Y) continue;

      const current = this.getBlock(x, y, z);
      const curLevel = getWaterLevel(current);
      const above = this.getBlock(x, y + 1, z);
      const aboveIsWater = isWaterBlock(above);
      const below = this.getBlock(x, y - 1, z);
      const belowCanAccept = below === BlockType.AIR || isWaterBlock(below);

      // 1. Aktuellen Block neu berechnen (falls er nicht ein fester Quellblock ist)
      if (current !== BlockType.WATER) {
        let targetLevel = 0;
        let sourceNeighbors = 0;

        if (aboveIsWater) {
          targetLevel = 7;
        } else {
          for (let d = 0; d < 4; d++) {
            const nb = this.getBlock(x + dirs[d][0], y, z + dirs[d][1]);
            if (nb === BlockType.WATER) sourceNeighbors++;
            const nbLvl = getWaterLevel(nb);
            if (nbLvl - 1 > targetLevel) {
              targetLevel = nbLvl - 1;
            }
          }
        }

        // Unendliche 2x2-Wasserquelle
        if (sourceNeighbors >= 2 && !belowCanAccept && (current === BlockType.AIR || isWaterBlock(current))) {
          this.setBlock(x, y, z, BlockType.WATER, true);
          continue;
        }

        if (current === BlockType.AIR || isWaterBlock(current)) {
          const nextBlock = waterTypeFromLevel(targetLevel);
          if (nextBlock !== current) {
            this.setBlock(x, y, z, nextBlock, true);
          }
        }
      }

      // 2. Wasser ausbreiten, falls an (x,y,z) jetzt Wasser ist
      const updated = this.getBlock(x, y, z);
      const updatedLevel = getWaterLevel(updated);
      if (updatedLevel <= 0) continue;

      // Nach unten fließen hat immer Vorrang (Wasserfall)
      if (below === BlockType.AIR) {
        this.setBlock(x, y - 1, z, BlockType.WATER_FLOW_7, true);
      } else if (!belowCanAccept && updatedLevel > 1) {
        // Horizontal auf solidem Boden ausbreiten
        const spreadLevel = updatedLevel - 1;
        const spreadBlock = waterTypeFromLevel(spreadLevel);
        for (let d = 0; d < 4; d++) {
          const nx = x + dirs[d][0];
          const nz = z + dirs[d][1];
          const nb = this.getBlock(nx, y, nz);
          if (nb === BlockType.AIR || (isWaterBlock(nb) && nb !== BlockType.WATER && getWaterLevel(nb) < spreadLevel)) {
            this.setBlock(nx, y, nz, spreadBlock, true);
          }
        }
      }
    }
  }

  getTerrainHeight(x: number, z: number): number {
    const bx = Math.floor(x);
    const bz = Math.floor(z);
    const cx = Math.floor(bx / CHUNK_SIZE);
    const cz = Math.floor(bz / CHUNK_SIZE);
    const key = getChunkKey(cx, cz);
    const chunk = this.getOrGenerateChunk(cx, cz);

    let top = this.chunkTopY.get(key);
    if (top === undefined) {
      top = findHighestNonAirY(chunk);
      this.chunkTopY.set(key, top);
    }

    const lx = ((bx % CHUNK_SIZE) + CHUNK_SIZE) % CHUNK_SIZE;
    const lz = ((bz % CHUNK_SIZE) + CHUNK_SIZE) % CHUNK_SIZE;
    for (let y = top; y >= WORLD_MIN_Y; y--) {
      if (y === 24) hydrateDeepUnderground(cx, cz, chunk); // wie getBlock: tiefe Schichten erst bei Bedarf erzeugen
      if (isSolid(chunk[blockIndex(lx, y, lz)])) return y;
    }
    return SEA_LEVEL;
  }
}

export const worldManager = new WorldManager();

