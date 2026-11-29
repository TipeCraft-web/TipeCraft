import { buildChunkGeometryData } from './chunkMeshing';
import type { ChunkBuildResponse, ChunkBuildTask } from './chunkWorkerProtocol';
import { DEFAULT_CHUNK_RENDER_MIN_Y, getChunkKey, worldManager, type WorldChunkSnapshot } from './worldGen';

const workerScope = self as unknown as {
  onmessage: ((event: MessageEvent<ChunkBuildTask>) => void) | null;
  postMessage: (message: ChunkBuildResponse, transfer?: Transferable[]) => void;
};

let currentSeed: number | null = null;
let currentWorldType: string | null = null;

// Maximaler Cache im Worker, damit der RAM nicht vollläuft
const MAX_WORKER_CACHED_CHUNKS = 256;

workerScope.onmessage = event => {
  const task = event.data;
  try {
    // 1. Nur resetten, wenn eine neue Welt/Seed geladen wurde!
    // Spart 6x createNoise2D() + komplettes Cache-Löschen bei jedem Chunk.
    if (currentSeed !== task.seed || currentWorldType !== task.worldType) {
      worldManager.resetWorld(task.worldType, task.seed);
      currentSeed = task.seed;
      currentWorldType = task.worldType;
    } else if (worldManager.chunks.size > MAX_WORKER_CACHED_CHUNKS) {
      // Einfaches Cache-Limit, falls der Spieler extrem weit reist
      worldManager.chunks.clear();
    }

    // 2. Nur die übergebenen Chunks direkt aktualisieren (kein .slice() nötig,
    // da die Daten durch postMessage bereits dem Worker gehören)
    const knownKeys = new Set<string>();
    for (let i = 0; i < task.chunks.length; i++) {
      const chunk = task.chunks[i];
      knownKeys.add(chunk.key);
      worldManager.chunks.set(chunk.key, chunk.data);
    }

    // 3. Zentrum & Mesh bauen (nutzt jetzt bereits im Worker gecachte Nachbarn!)
    const data = worldManager.getOrGenerateChunk(task.cx, task.cz);
    const geometry = buildChunkGeometryData(task.cx, task.cz, data, task.renderMinY);

    // 4. Nur die neu generierten Nachbarn einsammeln (ohne teures worldManager.snapshot())
    const generatedChunks: WorldChunkSnapshot[] = [];
    const transfer: Transferable[] = [];

    const coords = [
      [task.cx, task.cz],
      [task.cx + 1, task.cz],
      [task.cx - 1, task.cz],
      [task.cx, task.cz + 1],
      [task.cx, task.cz - 1],
    ];

    for (let i = 0; i < coords.length; i++) {
      const cx = coords[i][0];
      const cz = coords[i][1];
      const key = getChunkKey(cx, cz);
      if (knownKeys.has(key)) continue;

      const chunkData = worldManager.chunks.get(key);
      if (!chunkData) continue;

      // .slice() ist hier nötig, damit der Worker seine eigene Kopie im Cache behält,
      // während der Buffer per Transferable an den Main-Thread wandert
      const bufferCopy = chunkData.slice();
      generatedChunks.push({
        key,
        data: bufferCopy,
        renderMinY: worldManager.getChunkRenderMinY(cx, cz) ?? DEFAULT_CHUNK_RENDER_MIN_Y,
      });
      transfer.push(bufferCopy.buffer);
    }

    for (const part of [geometry.opaque, geometry.transparent]) {
      if (!part) continue;
      transfer.push(
        part.positions.buffer,
        part.normals.buffer,
        part.colors.buffer,
        part.uvs.buffer,
        part.indices.buffer,
      );
    }

    workerScope.postMessage({
      jobId: task.jobId,
      key: task.key,
      revision: task.revision,
      geometry,
      generatedChunks,
    }, transfer);
  } catch (error) {
    workerScope.postMessage({
      jobId: task.jobId,
      key: task.key,
      revision: task.revision,
      error: error instanceof Error ? error.message : String(error),
    });
  }
};