
import { createNoise2D } from 'simplex-noise';
import { BlockType, isSolid } from './blocks';
import { Biome, BIOME_DEFS } from './biomes';
import { STRUCTURE_GENERATORS, StructureKey, BP } from './structures';

export const CHUNK_SIZE = 16;
export const WORLD_MIN_Y = -200;
export const WORLD_MAX_Y = 512;
export const WORLD_HEIGHT = WORLD_MAX_Y - WORLD_MIN_Y + 1;
export const WORLD_BORDER_LIMIT = 1_048_576;
export const DEFAULT_CHUNK_RENDER_MIN_Y = -5;
export const SEA_LEVEL = 15;

// Bis zu dieser Tiefe wird beim initialen Chunk-Laden voller Erz-Noise berechnet.
// Alles darunter wird erst bei Bedarf (lazy) generiert, sobald tief gegraben wird!
const INITIAL_ORE_MIN_Y = DEFAULT_CHUNK_RENDER_MIN_Y - 12;

export type WorldType = 'normal' | 'superflat';

export type ChunkData = Uint8Array;

export function getChunkKey(cx: number, cz: number): string { return `${cx},${cz}`; }
export function blockIndex(lx: number, y: number, lz: number): number {
  return lx + (y - WORLD_MIN_Y) * CHUNK_SIZE + lz * CHUNK_SIZE * WORLD_HEIGHT;
}

let terrainNoise = createNoise2D();
let terrainNoise2 = createNoise2D();
let terrainNoise3 = createNoise2D();
let terrainNoise4 = createNoise2D();
let biomeNoise    = createNoise2D();
let oreNoise      = createNoise2D();

function createWorldSeed(): number {
  return Math.floor(Math.random() * 0x1_0000_0000) >>> 0;
}

function seededRandom(seed: number): () => number {
  let state = seed >>> 0;
  return () => {
    let value = state += 0x6D2B79F5;
    value = Math.imul(value ^ (value >>> 15), value | 1);
    value ^= value + Math.imul(value ^ (value >>> 7), value | 61);
    return ((value ^ (value >>> 14)) >>> 0) / 0x1_0000_0000;
  };
}

function seedWorldNoise(seed: number): void {
  const random = seededRandom(seed);
  terrainNoise = createNoise2D(random);
  terrainNoise2 = createNoise2D(random);
  terrainNoise3 = createNoise2D(random);
  terrainNoise4 = createNoise2D(random);
  biomeNoise = createNoise2D(random);
  oreNoise = createNoise2D(random);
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

function getBiome(wx: number, wz: number): Biome {
  const n = biomeNoise(wx * 0.003, wz * 0.003);
  return Math.min(9, Math.floor((n + 1) * 0.5 * 10)) as Biome;
}

function smoothStep(value: number): number {
  const t = value < 0 ? 0 : value > 1 ? 1 : value;
  return t * t * (3 - 2 * t);
}

function getBiomeAndHeight(wx: number, wz: number): { biome: Biome; height: number } {
  const biomeValue = biomeNoise(wx * 0.003, wz * 0.003);
  const biomePosition = Math.max(0, Math.min(10, (biomeValue + 1) * 5));
  const lowerIndex = Math.min(9, Math.floor(biomePosition));
  const upperIndex = Math.min(9, lowerIndex + 1);
  const blend = lowerIndex === upperIndex ? 0 : smoothStep(biomePosition - lowerIndex);

  const lower = BIOME_DEFS[lowerIndex as Biome];
  const upper = BIOME_DEFS[upperIndex as Biome];
  const baseHeight = lower.baseHeight + (upper.baseHeight - lower.baseHeight) * blend;
  const heightVariation = lower.heightVariation + (upper.heightVariation - lower.heightVariation) * blend;

  const regionalNoise = terrainNoise4(wx * 0.0017 + 29.7, wz * 0.0017 - 71.3);
  const hilliness = 0.72 + smoothStep((regionalNoise + 0.18) * 0.75) * 0.9;

  const elevation = terrainNoise(wx * 0.008, wz * 0.008) * 0.68
    + terrainNoise2(wx * 0.024, wz * 0.024) * 0.22
    + terrainNoise3(wx * 0.065, wz * 0.065) * 0.10;

  const height = Math.max(1, Math.floor(baseHeight + elevation * (heightVariation * hilliness)));
  return { biome: lowerIndex as Biome, height };
}

function getBlendedHeight(wx: number, wz: number): number {
  return getBiomeAndHeight(wx, wz).height;
}

const BIOME_STRUCTURES: Record<Biome, StructureKey[]> = {
  [Biome.PLAINS]:    ['OAK_HOUSE','VILLAGE_WELL','STONE_CIRCLE','GRAVEYARD','OUTPOST_TOWER'],
  [Biome.FOREST]:    ['OAK_HOUSE','ANCIENT_LIBRARY','MUSHROOM_HOLLOW','RUINED_TOWER'],
  [Biome.DESERT]:    ['DESERT_PYRAMID','DESERT_WELL','MESA_RUIN'],
  [Biome.OCEAN]:     ['UNDERWATER_RUIN','OCEAN_MONUMENT'],
  [Biome.TAIGA]:     ['TAIGA_CABIN','IGLOO','OUTPOST_TOWER','STONE_CIRCLE'],
  [Biome.JUNGLE]:    ['JUNGLE_TEMPLE','MUSHROOM_HOLLOW','ANCIENT_LIBRARY'],
  [Biome.SAVANNA]:   ['OAK_HOUSE','OUTPOST_TOWER','GRAVEYARD','STONE_CIRCLE'],
  [Biome.SWAMP]:     ['SWAMP_HUT','GRAVEYARD','MUSHROOM_HOLLOW'],
  [Biome.MOUNTAINS]: ['STONE_TOWER','RUINED_TOWER','MONOLITH','BEACON_SHRINE'],
  [Biome.MESA]:      ['MESA_RUIN','STONE_CIRCLE','BLACKSTONE_FORT','NETHER_SHRINE'],
};

function computeUndergroundBlock(wx: number, y: number, wz: number, biome: Biome): BlockType {
  if (y <= -50 && oreNoise(wx * 0.33 + y * 0.83 + 211, wz * 0.33 + 257) > 0.94) {
    return BlockType.DIAMOND_ORE;
  }
  if (y <= 28 && oreNoise(wx * 0.27 + y * 0.59 + 83, wz * 0.27 + 107) > 0.60) {
    return BlockType.IRON_ORE;
  }
  if (y <= 64 && oreNoise(wx * 0.19 + y * 0.41 + 17, wz * 0.19 + 31) > 0.28) {
    return BlockType.COAL_ORE;
  }
  if (y < 32) {
    const rareOre = oreNoise(wx * 0.25 + y * 0.7, wz * 0.25);
    if (y < 20 && rareOre > 0.82) return BlockType.GOLD_ORE;
    if (rareOre > 0.84) return BlockType.COPPER_ORE;
    if (y < 24 && rareOre > 0.88) return BlockType.EMERALD_ORE;
    if (y < 16 && rareOre > 0.90) return BlockType.LAPIS_ORE;
    if (y < 16 && rareOre > 0.92) return BlockType.REDSTONE_ORE;
    if (y < 8) return biome === Biome.MOUNTAINS ? BlockType.DEEPSLATE : BlockType.STONE;
  }
  return BlockType.STONE;
}

// Füllt den tiefen Untergrund eines Chunks nachträglich mit Erzen auf,
// sobald der Spieler in diese Tiefe vordringt (Lazy Underground Generation).
function hydrateDeepUnderground(cx: number, cz: number, data: ChunkData): void {
  const originX = cx * CHUNK_SIZE;
  const originZ = cz * CHUNK_SIZE;
  const strideY = CHUNK_SIZE;
  const strideZ = CHUNK_SIZE * WORLD_HEIGHT;

  for (let lz = 0; lz < CHUNK_SIZE; lz++) {
    const wz = originZ + lz;
    const zBase = lz * strideZ;
    for (let lx = 0; lx < CHUNK_SIZE; lx++) {
      const wx = originX + lx;
      const biome = getBiome(wx, wz);
      let idx = zBase + strideY + lx; // Start bei WORLD_MIN_Y + 1

      for (let y = WORLD_MIN_Y + 1; y < INITIAL_ORE_MIN_Y; y++, idx += strideY) {
        const current = data[idx];
        if (current === BlockType.STONE || current === BlockType.DEEPSLATE) {
          data[idx] = computeUndergroundBlock(wx, y, wz, biome);
        }
      }
    }
  }
}

function generateChunk(cx: number, cz: number, worldType: WorldType, fullUnderground = false): ChunkData {
  const data = new Uint8Array(CHUNK_SIZE * WORLD_HEIGHT * CHUNK_SIZE);
  const strideY = CHUNK_SIZE;
  const strideZ = CHUNK_SIZE * WORLD_HEIGHT;

  if (worldType === 'superflat') {
    for (let lz = 0; lz < CHUNK_SIZE; lz++) {
      const zBase = lz * strideZ;
      for (let y = WORLD_MIN_Y; y <= 0; y++) {
        const rowStart = zBase + (y - WORLD_MIN_Y) * strideY;
        data.fill(BlockType.GRASS, rowStart, rowStart + CHUNK_SIZE);
      }
    }
    return data;
  }

  const chunkCenterX = cx * CHUNK_SIZE + CHUNK_SIZE / 2;
  const chunkCenterZ = cz * CHUNK_SIZE + CHUNK_SIZE / 2;
  const chunkBiome = getBiome(chunkCenterX, chunkCenterZ);

  const originX = cx * CHUNK_SIZE;
  const originZ = cz * CHUNK_SIZE;
  const oreStartY = fullUnderground ? WORLD_MIN_Y + 1 : INITIAL_ORE_MIN_Y;

  for (let lz = 0; lz < CHUNK_SIZE; lz++) {
    const wz = originZ + lz;
    const zBase = lz * strideZ;

    for (let lx = 0; lx < CHUNK_SIZE; lx++) {
      const wx = originX + lx;
      const { biome, height } = getBiomeAndHeight(wx, wz);
      const bd = BIOME_DEFS[biome];
      const maxFillY = Math.max(height, SEA_LEVEL);

      let idx = zBase + lx; // Start bei y = WORLD_MIN_Y

      // 1. Bedrock ganz unten
      data[idx] = BlockType.BEDROCK;
      idx += strideY;

      const stoneEnd = height - 4;

      // 2a. Tiefer Untergrund (unterhalb INITIAL_ORE_MIN_Y):
      // Sofort ohne teuren 3D-Simplex-Noise füllen! Erze werden bei Bedarf lazy ergänzt.
      const lazyEnd = Math.min(stoneEnd, oreStartY);
      if (lazyEnd > WORLD_MIN_Y + 1) {
        const deepFill = biome === Biome.MOUNTAINS ? BlockType.DEEPSLATE : BlockType.STONE;
        for (let y = WORLD_MIN_Y + 1; y < lazyEnd; y++, idx += strideY) {
          data[idx] = deepFill;
        }
      }

      // 2b. Sichtbarer/oberer Untergrund & Erze
      const wx025 = wx * 0.25;
      const wz025 = wz * 0.25;
      const wx019 = wx * 0.19 + 17;
      const wz019 = wz * 0.19 + 31;
      const wx027 = wx * 0.27 + 83;
      const wz027 = wz * 0.27 + 107;

      for (let y = Math.max(WORLD_MIN_Y + 1, lazyEnd); y < stoneEnd; y++, idx += strideY) {
        if (y <= -50 && oreNoise(wx * 0.33 + y * 0.83 + 211, wz * 0.33 + 257) > 0.94) {
          data[idx] = BlockType.DIAMOND_ORE;
        } else if (y <= 28 && oreNoise(wx027 + y * 0.59, wz027) > 0.60) {
          data[idx] = BlockType.IRON_ORE;
        } else if (y <= 64 && oreNoise(wx019 + y * 0.41, wz019) > 0.28) {
          data[idx] = BlockType.COAL_ORE;
        } else if (y < 32) {
          const rareOre = oreNoise(wx025 + y * 0.7, wz025);
          if (y < 20 && rareOre > 0.82) data[idx] = BlockType.GOLD_ORE;
          else if (rareOre > 0.84) data[idx] = BlockType.COPPER_ORE;
          else if (y < 24 && rareOre > 0.88) data[idx] = BlockType.EMERALD_ORE;
          else if (y < 16 && rareOre > 0.90) data[idx] = BlockType.LAPIS_ORE;
          else if (y < 16 && rareOre > 0.92) data[idx] = BlockType.REDSTONE_ORE;
          else if (y < 8) data[idx] = biome === Biome.MOUNTAINS ? BlockType.DEEPSLATE : BlockType.STONE;
          else data[idx] = BlockType.STONE;
        } else {
          data[idx] = BlockType.STONE;
        }
      }

      // 3. Sub-Surface (Erde / Sand)
      for (let y = Math.max(WORLD_MIN_Y + 1, stoneEnd); y < height; y++, idx += strideY) {
        data[idx] = bd.subSurfaceBlock;
      }

      // 4. Oberfläche
      if (height >= WORLD_MIN_Y && height <= WORLD_MAX_Y) {
        if ((biome === Biome.MOUNTAINS && height > 28) || (biome === Biome.TAIGA && height > 22)) {
          data[idx] = BlockType.SNOW_BLOCK;
        } else {
          data[idx] = bd.surfaceBlock;
        }
        idx += strideY;
      }

      // 5. Wasser / Meeresspiegel
      const seaFill = biome === Biome.OCEAN ? BlockType.WATER : bd.seaFillBlock;
      for (let y = height + 1; y <= maxFillY; y++, idx += strideY) {
        data[idx] = seaFill;
      }

      // 6. Bäume
      if (bd.treeDensity > 0 && height > SEA_LEVEL && lx >= 2 && lx <= CHUNK_SIZE - 3 && lz >= 2 && lz <= CHUNK_SIZE - 3) {
        const treeRoll = pseudoRand(wx * 1234.567 + wz * 89.123);
        if (treeRoll < bd.treeDensity) {
          if (biome === Biome.DESERT) {
            const cactusH = 2 + Math.floor(pseudoRand(wx + wz * 3) * 3);
            for (let ty = 1; ty <= cactusH; ty++) {
              const y = height + ty;
              if (y <= WORLD_MAX_Y) data[blockIndex(lx, y, lz)] = BlockType.CACTUS;
            }
          } else {
            const trunkH = bd.treeTrunkMin + Math.floor(pseudoRand(wx * 3 + wz) * (bd.treeTrunkMax - bd.treeTrunkMin + 1));
            for (let ty = 1; ty <= trunkH; ty++) {
              const y = height + ty;
              if (y <= WORLD_MAX_Y) data[blockIndex(lx, y, lz)] = bd.treeLog;
            }
            if (bd.treeLeafRadius > 0) {
              for (let ly = trunkH - 1; ly <= trunkH + 1; ly++) {
                const radius = ly <= trunkH ? bd.treeLeafRadius : Math.max(1, bd.treeLeafRadius - 1);
                for (let dx = -radius; dx <= radius; dx++) {
                  for (let dz2 = -radius; dz2 <= radius; dz2++) {
                    if (Math.abs(dx) === radius && Math.abs(dz2) === radius) continue;
                    const nlx = lx + dx;
                    const nlz = lz + dz2;
                    const ny = height + ly;
                    if (nlx >= 0 && nlx < CHUNK_SIZE && nlz >= 0 && nlz < CHUNK_SIZE && ny <= WORLD_MAX_Y) {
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
    }
  }

  // Strukturen
  const structureRoll = pseudoRand(cx * 7919 + cz * 3571);
  if (structureRoll > 0.90) {
    const options = BIOME_STRUCTURES[chunkBiome];
    const sIdx = Math.floor(pseudoRand(cx * 13 + cz * 17) * options.length);
    const structureKey = options[sIdx];
    const generator = STRUCTURE_GENERATORS[structureKey];

    const sCx = cx * CHUNK_SIZE + 4;
    const sCz = cz * CHUNK_SIZE + 4;
    const sH = getBlendedHeight(sCx, sCz);

    const baseY = structureKey === 'DUNGEON'
      ? Math.max(5, sH - 8)
      : structureKey === 'UNDERWATER_RUIN' || structureKey === 'OCEAN_MONUMENT'
        ? Math.max(1, sH - 2)
        : sH;

    const placements: BP[] = generator(sCx, baseY, sCz);
    for (let i = 0; i < placements.length; i++) {
      const [wx, wy, wz, type] = placements[i];
      const lx = wx - originX;
      const lz = wz - originZ;
      if (lx < 0 || lx >= CHUNK_SIZE || lz < 0 || lz >= CHUNK_SIZE) continue;
      if (wy < WORLD_MIN_Y || wy > WORLD_MAX_Y) continue;
      data[blockIndex(lx, wy, lz)] = type;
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

  snapshot(): WorldSnapshot {
    // Beim Speichern/Exportieren sicherstellen, dass alle Chunks komplett hydratisiert sind
    for (const [key, data] of this.chunks.entries()) {
      if (this.worldType === 'normal' && !this.hydratedChunks.has(key)) {
        const [cxStr, czStr] = key.split(',');
        hydrateDeepUnderground(Number(cxStr), Number(czStr), data);
        this.hydratedChunks.add(key);
      }
    }
    return {
      worldType: this.worldType,
      seed: this.seed,
      chunks: Array.from(this.chunks, ([key, data]) => ({
        key,
        data: data.slice(),
        renderMinY: this.chunkRenderMinY.get(key) ?? DEFAULT_CHUNK_RENDER_MIN_Y,
      })),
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
    for (const [dx, dz] of [[0, 0], [-1, 0], [1, 0], [0, -1], [0, 1]]) {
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

  private ensureChunkHydratedForY(cx: number, cz: number, y: number, data: ChunkData): void {
    if (this.worldType !== 'normal' || y >= INITIAL_ORE_MIN_Y) return;
    const key = getChunkKey(cx, cz);
    if (this.hydratedChunks.has(key)) return;
    hydrateDeepUnderground(cx, cz, data);
    this.hydratedChunks.add(key);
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
      chunk = generateChunk(cx, cz, this.worldType, false);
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
    if (y < INITIAL_ORE_MIN_Y) {
      this.ensureChunkHydratedForY(cx, cz, y, chunk);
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
    if (y < INITIAL_ORE_MIN_Y + 2) {
      this.ensureChunkHydratedForY(cx, cz, y, chunk);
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

