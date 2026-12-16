import type { ChunkGeometryData } from './chunkMeshing';
import type { WorldChunkSnapshot, worldManager } from './worldGen';

export interface ChunkBuildTask {
  jobId: number;
  key: string;
  cx: number;
  cz: number;
  revision: number;
  worldType: typeof worldManager.worldType;
  seed: number;
  renderMinY: number;
  /** 0 = volle Qualität, 1 = Far-LOD (Heightmap) */
  lod?: number;
  chunks: WorldChunkSnapshot[];
}

export type ChunkBuildResponse =
  | {
      jobId: number;
      key: string;
      revision: number;
      geometry: ChunkGeometryData;
      generatedChunks: WorldChunkSnapshot[];
    }
  | {
      jobId: number;
      key: string;
      revision: number;
      error: string;
    };
