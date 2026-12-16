import { deflate as deflateAsync, deflateSync, inflateSync } from 'fflate';
import { CHUNK_SIZE, WORLD_HEIGHT, type WorldChunkSnapshot, type WorldType } from './worldGen';
import type { WorldArchive, WorldArchiveGameState } from './worldArchive';

// ─────────────────────────────────────────────────────────────────────────────
// Welten im Browser speichern (IndexedDB).
//   Speicher "worlds": ein Eintrag pro Welt (Name, Seed, Modus, Spielstand …)
//   Speicher "chunks": ein Eintrag pro Chunk, mit deflate komprimiert
// Es werden alle erkundeten Chunks gespeichert. So bleibt eine Welt auch dann unverändert,
// wenn sich der Weltgenerator später ändert (nur nie besuchte Chunks werden neu erzeugt).
// ─────────────────────────────────────────────────────────────────────────────

const DB_NAME = 'tipecraft';
const DB_VERSION = 1;
const WORLD_STORE = 'worlds';
const CHUNK_STORE = 'chunks';
const CHUNK_BYTES = CHUNK_SIZE * CHUNK_SIZE * WORLD_HEIGHT;

/** Version des Weltgenerators. Erhöhen, wenn sich die Landschaft für denselben Seed ändert. */
export const CURRENT_WORLDGEN_VERSION = 2;

export interface SavedWorldMeta {
  id: string;
  name: string;
  worldType: WorldType;
  seed: number;
  mode: 'CREATIVE' | 'SURVIVAL';
  modeLocked: boolean;
  createdAt: number;
  lastPlayedAt: number;
  worldgenVersion: number;
  chunkCount: number;
  /** Spielstand (Position, Inventar, Kisten …). null, solange die Welt noch nie gespeichert wurde. */
  game: WorldArchiveGameState | null;
}

interface ChunkRecord {
  id: string;
  worldId: string;
  key: string;
  renderMinY: number;
  data: Uint8Array;
}

// ── IndexedDB-Helfer ──────────────────────────────────────────────────────────

let dbPromise: Promise<IDBDatabase> | null = null;

function openDb(): Promise<IDBDatabase> {
  if (dbPromise) return dbPromise;
  dbPromise = new Promise<IDBDatabase>((resolve, reject) => {
    if (typeof indexedDB === 'undefined') {
      reject(new Error('Der Browser-Speicher ist nicht verfügbar.'));
      return;
    }
    let request: IDBOpenDBRequest;
    try {
      request = indexedDB.open(DB_NAME, DB_VERSION);
    } catch (error) {
      reject(error instanceof Error ? error : new Error('Der Browser-Speicher ist nicht verfügbar.'));
      return;
    }
    request.onupgradeneeded = () => {
      const db = request.result;
      if (!db.objectStoreNames.contains(WORLD_STORE)) db.createObjectStore(WORLD_STORE, { keyPath: 'id' });
      if (!db.objectStoreNames.contains(CHUNK_STORE)) db.createObjectStore(CHUNK_STORE, { keyPath: 'id' });
    };
    request.onsuccess = () => {
      const db = request.result;
      db.onversionchange = () => { db.close(); dbPromise = null; };
      resolve(db);
    };
    request.onerror = () => reject(request.error ?? new Error('Der Browser-Speicher konnte nicht geöffnet werden.'));
    request.onblocked = () => reject(new Error('Der Browser-Speicher ist von einem anderen Tab blockiert.'));
  });
  dbPromise.catch(() => { dbPromise = null; });
  return dbPromise;
}

function requestToPromise<T>(request: IDBRequest<T>): Promise<T> {
  return new Promise<T>((resolve, reject) => {
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error ?? new Error('Speicherfehler'));
  });
}

function transactionDone(tx: IDBTransaction): Promise<void> {
  return new Promise<void>((resolve, reject) => {
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error ?? new Error('Speicherfehler'));
    tx.onabort = () => reject(tx.error ?? new Error('Speichern abgebrochen'));
  });
}

function chunkRange(worldId: string): IDBKeyRange {
  return IDBKeyRange.bound(`${worldId}|`, `${worldId}|\uffff`);
}

function describeError(error: unknown): Error {
  if (error instanceof DOMException && error.name === 'QuotaExceededError') {
    return new Error('Der Browser-Speicher ist voll. Lösche alte Welten oder exportiere sie als Datei.');
  }
  return error instanceof Error ? error : new Error('Speicherfehler');
}

export async function isStorageAvailable(): Promise<boolean> {
  try {
    await openDb();
    return true;
  } catch {
    return false;
  }
}

// ── Komprimierung ─────────────────────────────────────────────────────────────

function compressChunk(blocks: Uint16Array): Promise<Uint8Array> {
  const data = new Uint8Array(blocks.buffer, blocks.byteOffset, blocks.byteLength);
  return new Promise<Uint8Array>(resolve => {
    try {
      deflateAsync(data, { level: 1 }, (error, out) => {
        resolve(error || !out ? deflateSync(data, { level: 1 }) : out);
      });
    } catch {
      resolve(deflateSync(data, { level: 1 }));
    }
  });
}

// ── Welten verwalten ──────────────────────────────────────────────────────────

function newId(): string {
  const cryptoApi = typeof crypto !== 'undefined' ? crypto : undefined;
  if (cryptoApi && typeof cryptoApi.randomUUID === 'function') return cryptoApi.randomUUID();
  return `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`;
}

export async function listWorlds(): Promise<SavedWorldMeta[]> {
  const db = await openDb();
  const tx = db.transaction(WORLD_STORE, 'readonly');
  const all = await requestToPromise(tx.objectStore(WORLD_STORE).getAll()) as SavedWorldMeta[];
  return all.sort((a, b) => b.lastPlayedAt - a.lastPlayedAt);
}

export async function getWorld(id: string): Promise<SavedWorldMeta | null> {
  const db = await openDb();
  const tx = db.transaction(WORLD_STORE, 'readonly');
  const meta = await requestToPromise(tx.objectStore(WORLD_STORE).get(id)) as SavedWorldMeta | undefined;
  return meta ?? null;
}

export interface NewWorldInput {
  name: string;
  worldType: WorldType;
  seed: number;
  mode: 'CREATIVE' | 'SURVIVAL';
  modeLocked: boolean;
  worldgenVersion?: number;
  game?: WorldArchiveGameState | null;
}

export async function createWorld(input: NewWorldInput): Promise<SavedWorldMeta> {
  const now = Date.now();
  const meta: SavedWorldMeta = {
    id: newId(),
    name: sanitizeWorldName(input.name),
    worldType: input.worldType,
    seed: input.seed >>> 0,
    mode: input.mode,
    modeLocked: input.modeLocked,
    createdAt: now,
    lastPlayedAt: now,
    worldgenVersion: input.worldgenVersion ?? CURRENT_WORLDGEN_VERSION,
    chunkCount: 0,
    game: input.game ?? null,
  };
  try {
    const db = await openDb();
    const tx = db.transaction(WORLD_STORE, 'readwrite');
    tx.objectStore(WORLD_STORE).put(meta);
    await transactionDone(tx);
  } catch (error) {
    throw describeError(error);
  }
  return meta;
}

export async function updateWorldMeta(id: string, patch: Partial<Omit<SavedWorldMeta, 'id'>>): Promise<void> {
  try {
    const db = await openDb();
    const tx = db.transaction(WORLD_STORE, 'readwrite');
    const store = tx.objectStore(WORLD_STORE);
    const request = store.get(id);
    request.onsuccess = () => {
      const meta = request.result as SavedWorldMeta | undefined;
      if (!meta) { tx.abort(); return; }
      store.put({ ...meta, ...patch, id });
    };
    await transactionDone(tx);
  } catch (error) {
    throw describeError(error);
  }
}

export async function renameWorld(id: string, name: string): Promise<void> {
  await updateWorldMeta(id, { name: sanitizeWorldName(name) });
}

export async function deleteWorld(id: string): Promise<void> {
  try {
    const db = await openDb();
    const tx = db.transaction([WORLD_STORE, CHUNK_STORE], 'readwrite');
    tx.objectStore(WORLD_STORE).delete(id);
    tx.objectStore(CHUNK_STORE).delete(chunkRange(id));
    await transactionDone(tx);
  } catch (error) {
    throw describeError(error);
  }
}

/**
 * Speichert Chunks (komprimiert) und aktualisiert gleichzeitig die Welt-Daten, in EINER Transaktion:
 * Spielstand und Chunks passen also immer zusammen.
 */
export async function saveWorldChunks(
  id: string,
  chunks: WorldChunkSnapshot[],
  patch: Partial<Omit<SavedWorldMeta, 'id'>> = {},
): Promise<void> {
  const records: ChunkRecord[] = [];
  for (let start = 0; start < chunks.length; start += 8) {
    const group = chunks.slice(start, start + 8);
    const packed = await Promise.all(group.map(chunk => compressChunk(chunk.data)));
    group.forEach((chunk, index) => {
      records.push({
        id: `${id}|${chunk.key}`,
        worldId: id,
        key: chunk.key,
        renderMinY: chunk.renderMinY,
        data: packed[index],
      });
    });
  }

  try {
    const db = await openDb();
    const tx = db.transaction([WORLD_STORE, CHUNK_STORE], 'readwrite');
    const worldStore = tx.objectStore(WORLD_STORE);
    const chunkStore = tx.objectStore(CHUNK_STORE);
    for (const record of records) chunkStore.put(record);

    const metaRequest = worldStore.get(id);
    metaRequest.onsuccess = () => {
      const meta = metaRequest.result as SavedWorldMeta | undefined;
      if (!meta) { tx.abort(); return; }
      const countRequest = chunkStore.count(chunkRange(id));
      countRequest.onsuccess = () => {
        worldStore.put({ ...meta, ...patch, id, chunkCount: countRequest.result });
      };
    };
    await transactionDone(tx);
  } catch (error) {
    throw describeError(error);
  }
}

/** Lädt und dekomprimiert alle gespeicherten Chunks einer Welt. */
export async function loadWorldChunks(
  id: string,
  onProgress?: (done: number, total: number) => void,
): Promise<WorldChunkSnapshot[]> {
  const db = await openDb();
  const tx = db.transaction(CHUNK_STORE, 'readonly');
  const records = await requestToPromise(tx.objectStore(CHUNK_STORE).getAll(chunkRange(id))) as ChunkRecord[];

  const chunks: WorldChunkSnapshot[] = [];
  for (let index = 0; index < records.length; index++) {
    const record = records[index];
    try {
      const data = inflateSync(record.data);
      // Neu: 2 Byte pro Block. Alte Speicherstände: 1 Byte pro Block.
      const blocks = data.byteLength === CHUNK_BYTES * 2 ? new Uint16Array(data.slice().buffer)
        : data.byteLength === CHUNK_BYTES ? Uint16Array.from(data)
        : null;
      if (blocks) chunks.push({ key: record.key, data: blocks, renderMinY: record.renderMinY });
    } catch {
      // Beschädigter Chunk: wird beim Spielen aus dem Seed neu erzeugt.
    }
    if (index % 16 === 15) {
      onProgress?.(index + 1, records.length);
      await new Promise<void>(resolve => setTimeout(resolve, 0));
    }
  }
  onProgress?.(records.length, records.length);
  return chunks;
}

/** Legt aus einer importierten Weltdatei (.tipeworld) eine gespeicherte Welt an. */
export async function storeWorldFromArchive(archive: WorldArchive, name: string): Promise<SavedWorldMeta> {
  const { snapshot, game } = archive;
  const meta = await createWorld({
    name,
    worldType: snapshot.worldType,
    seed: snapshot.seed,
    mode: game.mode,
    modeLocked: game.modeLocked ?? game.mode === 'SURVIVAL',
    worldgenVersion: 1, // ältere Dateien stammen vom früheren Weltgenerator
    game,
  });
  try {
    for (let start = 0; start < snapshot.chunks.length; start += 32) {
      await saveWorldChunks(meta.id, snapshot.chunks.slice(start, start + 32));
    }
  } catch (error) {
    await deleteWorld(meta.id).catch(() => undefined);
    throw error;
  }
  return (await getWorld(meta.id)) ?? meta;
}

// ── Speicherplatz ─────────────────────────────────────────────────────────────

export interface StorageInfo {
  usage: number;
  quota: number;
  persisted: boolean;
}

export async function getStorageInfo(): Promise<StorageInfo | null> {
  try {
    if (typeof navigator === 'undefined' || !navigator.storage?.estimate) return null;
    const estimate = await navigator.storage.estimate();
    const persisted = navigator.storage.persisted ? await navigator.storage.persisted() : false;
    return { usage: estimate.usage ?? 0, quota: estimate.quota ?? 0, persisted };
  } catch {
    return null;
  }
}

export async function requestPersistentStorage(): Promise<boolean> {
  try {
    if (typeof navigator === 'undefined' || !navigator.storage?.persist) return false;
    return await navigator.storage.persist();
  } catch {
    return false;
  }
}

// ── Eingaben ──────────────────────────────────────────────────────────────────

export function sanitizeWorldName(name: string): string {
  const cleaned = name.replace(/\s+/g, ' ').trim().slice(0, 32);
  return cleaned || 'Neue Welt';
}

export function suggestWorldName(existing: SavedWorldMeta[]): string {
  const names = new Set(existing.map(world => world.name));
  if (!names.has('Neue Welt')) return 'Neue Welt';
  for (let index = 2; index < 1000; index++) {
    const candidate = `Neue Welt ${index}`;
    if (!names.has(candidate)) return candidate;
  }
  return 'Neue Welt';
}

/** Zahl → direkt als Seed. Text → Hash (wie in Minecraft). Leer → undefined (zufälliger Seed). */
export function parseSeedInput(text: string): number | undefined {
  const trimmed = text.trim();
  if (!trimmed) return undefined;
  if (/^-?\d{1,15}$/.test(trimmed)) return Number(trimmed) >>> 0;
  let hash = 0;
  for (let index = 0; index < trimmed.length; index++) {
    hash = (Math.imul(hash, 31) + trimmed.charCodeAt(index)) | 0;
  }
  return hash >>> 0;
}

export function formatBytes(bytes: number): string {
  if (bytes < 1024 * 1024) return `${Math.max(1, Math.round(bytes / 1024))} KB`;
  if (bytes < 1024 * 1024 * 1024) return `${(bytes / (1024 * 1024)).toFixed(bytes < 10 * 1024 * 1024 ? 1 : 0)} MB`;
  return `${(bytes / (1024 * 1024 * 1024)).toFixed(1)} GB`;
}

export function formatLastPlayed(timestamp: number, now = Date.now()): string {
  const diff = Math.max(0, now - timestamp);
  const minutes = Math.floor(diff / 60_000);
  if (minutes < 1) return 'gerade eben';
  if (minutes < 60) return `vor ${minutes} Min.`;
  const hours = Math.floor(minutes / 60);
  if (hours < 24) return `vor ${hours} Std.`;
  const days = Math.floor(hours / 24);
  if (days < 30) return days === 1 ? 'gestern' : `vor ${days} Tagen`;
  return new Date(timestamp).toLocaleDateString('de-DE');
}
