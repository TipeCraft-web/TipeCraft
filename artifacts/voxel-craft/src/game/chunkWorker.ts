
import { buildChunkGeometryData } from './chunkMeshing';
import { buildChunkGeometryFar, LOD_STEPS } from './chunkMeshingFar';
import type { ChunkBuildResponse, ChunkBuildTask } from './chunkWorkerProtocol';
import { DEFAULT_CHUNK_RENDER_MIN_Y, getChunkKey, worldManager, type WorldChunkSnapshot } from './worldGen';

const workerScope = self as unknown as {
  onmessage: ((event: MessageEvent<ChunkBuildTask>) => void) | null;
  postMessage: (message: ChunkBuildResponse, transfer?: Transferable[]) => void;
};

let currentSeed: number | null = null;
let currentWorldType: string | null = null;

// FIFO-Cache-Limit: verhindert unbegrenztes Wachstum bei 96 Chunks Sichtweite
const MAX_WORKER_CACHED_CHUNKS = 512;
const EVICT_BATCH_SIZE = 128;

function pruneWorkerCache() {
  if (worldManager.chunks.size <= MAX_WORKER_CACHED_CHUNKS) return;
  let removed = 0;
  for (const key of worldManager.chunks.keys()) {
    worldManager.chunks.delete(key);
    removed++;
    if (removed >= EVICT_BATCH_SIZE) break;
  }
}

workerScope.onmessage = event => {
  const task = event.data;
  try {
    if (currentSeed !== task.seed || currentWorldType !== task.worldType) {
      worldManager.resetWorld(task.worldType, task.seed);
      currentSeed = task.seed;
      currentWorldType = task.worldType;
    } else {
      pruneWorkerCache();
    }

    // Übergebene Chunks im Worker-Cache ablegen
    const knownKeys = new Set<string>();
    for (let i = 0; i < task.chunks.length; i++) {
      const chunk = task.chunks[i];
      knownKeys.add(chunk.key);
      if (worldManager.chunks.has(chunk.key)) worldManager.chunks.delete(chunk.key);
      worldManager.chunks.set(chunk.key, chunk.data);
    }

    const lod = task.lod ?? 0;
    const isFar = lod > 0;
    const data = worldManager.getOrGenerateChunk(task.cx, task.cz);
    const maxLodIndex = LOD_STEPS.length - 1;
    const geometry = isFar
      ? buildChunkGeometryFar(task.cx, task.cz, data, LOD_STEPS[Math.min(maxLodIndex, lod)])
      : buildChunkGeometryData(task.cx, task.cz, data, task.renderMinY);

    const generatedChunks: WorldChunkSnapshot[] = [];
    const transfer: Transferable[] = [];

    // Far-LOD: keine Chunk-Daten zurücksenden (spart Speicher im Hauptthread)
    if (!isFar) {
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

        const bufferCopy = chunkData.slice();
        generatedChunks.push({
          key,
          data: bufferCopy,
          renderMinY: worldManager.getChunkRenderMinY(cx, cz) ?? DEFAULT_CHUNK_RENDER_MIN_Y,
        });
        transfer.push(bufferCopy.buffer);
      }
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

