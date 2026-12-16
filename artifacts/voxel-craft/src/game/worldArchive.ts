import { strFromU8, strToU8, unzipSync, zip as zipAsync, zipSync } from 'fflate';
import { BlockType } from './blocks';
import {
  createEmptyArmor, createInventoryFromLegacy, getArmorSlot, getMaxStackSize,
  isValidItemType, type ArmorSlots, type InventorySlot,
} from './inventoryModel';
import {
  CHUNK_SIZE,
  SEA_LEVEL,
  WORLD_HEIGHT,
  WORLD_MIN_Y,
  type WorldSnapshot,
  type WorldType,
} from './worldGen';

/** Kisten-Slot: alt = Item-ID (1 Stück), neu = Stack, leer = null/0 */
export type ChestSlotData = number | { type: number; count: number } | null;

export interface WorldArchiveFurnace {
  ironOre: number;
  coal: number;
  ironIngots: number;
  foodInput?: Record<number, number>;
  cookedFoods?: Record<number, number>;
}

export interface WorldArchiveGameState {
  mode: 'CREATIVE' | 'SURVIVAL';
  modeLocked?: boolean;
  health: number;
  hunger: number;
  saturation?: number;
  hotbar: number[];
  selectedSlot: number;
  counts: Record<number, number>;
  inventorySlots?: InventorySlot[];
  armorSlots?: ArmorSlots;
  offhandSlot?: InventorySlot;
  position: { x: number; y: number; z: number };
  viewDistance: number;
  fogEnabled: boolean;
  worldBorderEnabled: boolean;
  chests: [string, ChestSlotData[]][];
  furnaces: [string, WorldArchiveFurnace][];
}

export interface WorldArchive {
  snapshot: WorldSnapshot;
  game: WorldArchiveGameState;
}

interface WorldArchiveManifest {
  version: number;
  worldType: WorldType;
  seed: number;
  chunks: { key: string; renderMinY?: number }[];
  game: Partial<WorldArchiveGameState>;
}

const CHUNK_AREA = CHUNK_SIZE * CHUNK_SIZE;
const CHUNK_BYTES = CHUNK_AREA * WORLD_HEIGHT;
const MAX_ARCHIVE_BYTES = 256 * 1024 * 1024;
const MAX_CHUNKS = 25_000;

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function toFiniteNumber(value: unknown, fallback: number): number {
  return typeof value === 'number' && Number.isFinite(value) ? value : fallback;
}

function sanitizeGameState(raw: unknown): WorldArchiveGameState {
  const src = isRecord(raw) ? raw : {};
  const posRaw = isRecord(src.position) ? src.position : {};

  const hotbar = Array.from({ length: 9 }, (_, i) => {
    const val = Array.isArray(src.hotbar) ? src.hotbar[i] : 0;
    return typeof val === 'number' && Number.isInteger(val) && (val === BlockType.AIR || isValidItemType(val)) ? val : 0;
  });

  const counts: Record<number, number> = {};
  if (isRecord(src.counts)) {
    for (const [k, v] of Object.entries(src.counts)) {
      const id = Number(k);
      if ((id === BlockType.AIR || isValidItemType(id)) && typeof v === 'number' && Number.isFinite(v) && v >= 0) {
        counts[id] = Math.floor(v);
      }
    }
  }

  const chests: [string, ChestSlotData[]][] = [];
  if (Array.isArray(src.chests)) {
    for (const entry of src.chests) {
      if (Array.isArray(entry) && typeof entry[0] === 'string' && Array.isArray(entry[1])) {
        const slots = Array.from({ length: 27 }, (_, i): ChestSlotData => {
          const item = entry[1][i];
          if (typeof item === 'number') return Number.isInteger(item) && item > 0 ? item : null; // alt: 1 Item
          if (item && typeof item === 'object' && Number.isInteger(item.type) && Number.isInteger(item.count) &&
              item.type > 0 && item.count > 0) {
            return { type: item.type, count: Math.min(item.count, 999) };
          }
          return null;
        });
        chests.push([entry[0], slots]);
      }
    }
  }

  const furnaces: [string, WorldArchiveFurnace][] = [];
  if (Array.isArray(src.furnaces)) {
    for (const entry of src.furnaces) {
      if (Array.isArray(entry) && typeof entry[0] === 'string' && isRecord(entry[1])) {
        furnaces.push([
          entry[0],
          {
            ironOre: Math.max(0, Math.floor(toFiniteNumber(entry[1].ironOre, 0))),
            coal: Math.max(0, Math.floor(toFiniteNumber(entry[1].coal, 0))),
            ironIngots: Math.max(0, Math.floor(toFiniteNumber(entry[1].ironIngots, 0))),
            foodInput: sanitizeFoodCounts(entry[1].foodInput),
            cookedFoods: sanitizeFoodCounts(entry[1].cookedFoods),
          },
        ]);
      }
    }
  }

  const rawViewDist = Math.floor(toFiniteNumber(src.viewDistance, 10));
  const selectedSlot = Math.floor(toFiniteNumber(src.selectedSlot, 0));
  const mode = src.mode === 'SURVIVAL' ? 'SURVIVAL' : 'CREATIVE';
  const rawInventorySlots = Array.isArray(src.inventorySlots) ? src.inventorySlots as unknown[] : null;
  const inventorySlots = rawInventorySlots
    ? Array.from({ length: 36 }, (_, index): InventorySlot => {
      const raw = rawInventorySlots[index];
      if (typeof raw !== 'object' || raw === null || Array.isArray(raw)) return null;
      const stack = raw as Record<string, unknown>;
      const type = Number(stack.type);
      const count = Number(stack.count);
      return isValidItemType(type) && Number.isInteger(count) && count > 0 && count <= getMaxStackSize(type)
        ? { type, count }
        : null;
    })
    : createInventoryFromLegacy(hotbar, counts, mode);
  const rawArmorSlots = Array.isArray(src.armorSlots) ? src.armorSlots as unknown[] : null;
  const armorSlots = rawArmorSlots
    ? Array.from({ length: 4 }, (_, index): InventorySlot => {
      const raw = rawArmorSlots[index];
      if (typeof raw !== 'object' || raw === null || Array.isArray(raw)) return null;
      const stack = raw as Record<string, unknown>;
      const type = Number(stack.type);
      return isValidItemType(type) && getArmorSlot(type) === index && stack.count === 1
        ? { type, count: 1 }
        : null;
    }) as ArmorSlots
    : createEmptyArmor();
  const rawOffhand = src.offhandSlot;
  const offhandSlot = typeof rawOffhand === 'object' && rawOffhand !== null && !Array.isArray(rawOffhand)
    ? (() => {
      const stack = rawOffhand as Record<string, unknown>;
      const type = Number(stack.type);
      const count = Number(stack.count);
      return isValidItemType(type) && Number.isInteger(count) && count > 0 && count <= getMaxStackSize(type)
        ? { type, count }
        : null;
    })()
    : null;

  return {
    mode,
    modeLocked: typeof src.modeLocked === 'boolean' ? src.modeLocked : undefined,
    health: Math.max(1, Math.min(20, toFiniteNumber(src.health, 20))),
    hunger: Math.max(0, Math.min(20, toFiniteNumber(src.hunger, 20))),
    saturation: Math.max(0, Math.min(20, toFiniteNumber(src.saturation, 5))),
    hotbar,
    selectedSlot: selectedSlot >= 0 && selectedSlot <= 8 ? selectedSlot : 0,
    counts,
    inventorySlots,
    armorSlots,
    offhandSlot,
    position: {
      x: toFiniteNumber(posRaw.x, 0),
      y: toFiniteNumber(posRaw.y, SEA_LEVEL + 18),
      z: toFiniteNumber(posRaw.z, 0),
    },
    viewDistance: Math.max(4, Math.min(32, rawViewDist)),
    fogEnabled: typeof src.fogEnabled === 'boolean' ? src.fogEnabled : true,
    worldBorderEnabled: typeof src.worldBorderEnabled === 'boolean' ? src.worldBorderEnabled : true,
    chests,
    furnaces,
  };
}

function sanitizeFoodCounts(raw: unknown): Record<number, number> {
  const result: Record<number, number> = {};
  if (!isRecord(raw)) return result;
  for (const [key, value] of Object.entries(raw)) {
    const type = Number(key);
    if ([BlockType.RAW_BEEF, BlockType.RAW_PORKCHOP, BlockType.RAW_MUTTON,
      BlockType.COOKED_BEEF, BlockType.COOKED_PORKCHOP, BlockType.COOKED_MUTTON].includes(type as BlockType) &&
      typeof value === 'number' && Number.isFinite(value) && value > 0) {
      result[type] = Math.min(64, Math.floor(value));
    }
  }
  return result;
}

function migrateLegacyChunkData(raw: Uint8Array): Uint8Array | null {
  if (raw.byteLength === CHUNK_BYTES) return raw;
  if (raw.byteLength === 0 || raw.byteLength % CHUNK_AREA !== 0) return null;

  const oldHeight = raw.byteLength / CHUNK_AREA;
  if (oldHeight < 16 || oldHeight > 1024) return null;

  // Ältere Versionen hatten Y = 0..(oldHeight - 1) ohne negativen Tiefenbereich (-64..-1)
  const migrated = new Uint8Array(CHUNK_BYTES);
  const oldStrideZ = CHUNK_SIZE * oldHeight;
  const newStrideZ = CHUNK_SIZE * WORLD_HEIGHT;
  const zeroOffsetY = Math.max(0, -WORLD_MIN_Y);
  const copyHeight = Math.min(oldHeight, WORLD_HEIGHT - zeroOffsetY);

  for (let lz = 0; lz < CHUNK_SIZE; lz++) {
    const oldZBase = lz * oldStrideZ;
    const newZBase = lz * newStrideZ;

    // Untergrund unter Y = 0 sauber auffüllen
    migrated[newZBase] = BlockType.BEDROCK;
    for (let y = WORLD_MIN_Y + 1; y < 0; y++) {
      const rowStart = newZBase + (y - WORLD_MIN_Y) * CHUNK_SIZE;
      migrated.fill(BlockType.DEEPSLATE, rowStart, rowStart + CHUNK_SIZE);
    }

    // Alte Blockdaten ab Y = 0 übertragen
    for (let oldY = 0; oldY < copyHeight; oldY++) {
      const oldRow = oldZBase + oldY * CHUNK_SIZE;
      const newRow = newZBase + (oldY + zeroOffsetY) * CHUNK_SIZE;
      migrated.set(raw.subarray(oldRow, oldRow + CHUNK_SIZE), newRow);
    }
  }

  return migrated;
}

export function createWorldArchive(snapshot: WorldSnapshot, game: WorldArchiveGameState): Uint8Array {
  const files: Record<string, Uint8Array> = {};
  const chunkMeta: { key: string; renderMinY: number }[] = [];

  for (const { key, renderMinY, data } of snapshot.chunks) {
    if (data.length !== CHUNK_BYTES) continue;
    files[`chunks/${key}.bin`] = new Uint8Array(data.buffer, data.byteOffset, data.byteLength);
    chunkMeta.push({ key, renderMinY });
  }

  const manifest: WorldArchiveManifest = {
    version: 2,
    worldType: snapshot.worldType,
    seed: snapshot.seed,
    chunks: chunkMeta,
    game,
  };
  files['world.json'] = strToU8(JSON.stringify(manifest));

  // Level 0 verhindert lange Komprimierungs-Pausen beim Speichern auf dem iPad
  return zipSync(files, { level: 0 });
}

/**
 * Wie createWorldArchive, aber komprimiert im Hintergrund (Web Worker), ohne die Seite einzufrieren.
 * Die Datei bleibt voll kompatibel: readWorldArchive liest beide Varianten.
 */
export function createWorldArchiveAsync(snapshot: WorldSnapshot, game: WorldArchiveGameState): Promise<Uint8Array> {
  const files: Record<string, [Uint8Array, { level: 0 | 1 | 6 }]> = {};
  const chunkMeta: { key: string; renderMinY: number }[] = [];

  for (const { key, renderMinY, data } of snapshot.chunks) {
    if (data.length !== CHUNK_BYTES) continue;
    files[`chunks/${key}.bin`] = [new Uint8Array(data.buffer, data.byteOffset, data.byteLength), { level: 1 }];
    chunkMeta.push({ key, renderMinY });
  }

  const manifest: WorldArchiveManifest = {
    version: 2,
    worldType: snapshot.worldType,
    seed: snapshot.seed,
    chunks: chunkMeta,
    game,
  };
  files['world.json'] = [strToU8(JSON.stringify(manifest)), { level: 6 }];

  return new Promise<Uint8Array>((resolve, reject) => {
    try {
      zipAsync(files, (error, out) => {
        if (error || !out) {
          try {
            resolve(createWorldArchive(snapshot, game));
          } catch (fallbackError) {
            reject(fallbackError);
          }
          return;
        }
        resolve(out);
      });
    } catch {
      try {
        resolve(createWorldArchive(snapshot, game));
      } catch (fallbackError) {
        reject(fallbackError);
      }
    }
  });
}

export function readWorldArchive(bytes: Uint8Array): WorldArchive {
  if (bytes.byteLength === 0 || bytes.byteLength > MAX_ARCHIVE_BYTES) {
    throw new Error('Die Weltdatei ist leer oder zu groß.');
  }

  const files = unzipSync(bytes);
  const manifestFile = files['world.json'];
  if (!manifestFile) {
    throw new Error('In der Datei fehlt world.json.');
  }

  const parsed: unknown = JSON.parse(strFromU8(manifestFile));
  if (!isRecord(parsed)) {
    throw new Error('Die Weltdatei konnte nicht gelesen werden.');
  }

  const worldType: WorldType = parsed.worldType === 'superflat' ? 'superflat' : 'normal';
  const seed = typeof parsed.seed === 'number' && Number.isFinite(parsed.seed)
    ? Math.floor(parsed.seed) >>> 0
    : 1337;

  const game = sanitizeGameState(parsed.game);
  const rawChunks = Array.isArray(parsed.chunks) ? parsed.chunks.slice(0, MAX_CHUNKS) : [];

  const chunks: { key: string; data: Uint16Array; renderMinY: number }[] = [];
  for (const rawChunk of rawChunks) {
    if (!isRecord(rawChunk) || typeof rawChunk.key !== 'string') continue;
    const fileData = files[`chunks/${rawChunk.key}.bin`];
    if (!fileData) continue; // Fehlende Chunks überspringen -> werden aus Seed neu generiert

    // Version 2: 2 Byte pro Block, Version 1: 1 Byte pro Block
    let blocks: Uint16Array;
    if (Number(parsed.version) >= 2) {
      if (fileData.byteLength !== CHUNK_BYTES * 2) continue;
      blocks = new Uint16Array(fileData.slice().buffer);
    } else {
      const migrated = migrateLegacyChunkData(fileData);
      if (!migrated) continue;
      blocks = Uint16Array.from(migrated);
    }

    const renderMinY = typeof rawChunk.renderMinY === 'number' && Number.isFinite(rawChunk.renderMinY)
      ? Math.floor(rawChunk.renderMinY)
      : WORLD_MIN_Y;

    chunks.push({
      key: rawChunk.key,
      data: blocks,
      renderMinY,
    });
  }

  return {
    snapshot: {
      worldType,
      seed,
      chunks,
    },
    game,
  };
}
