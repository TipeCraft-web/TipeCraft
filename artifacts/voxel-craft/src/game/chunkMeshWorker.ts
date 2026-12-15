import { buildChunkGeometryData, type MeshBuildInput, type ChunkGeometryData } from './chunkmeshing';

export interface WorkerRequest extends MeshBuildInput {
  jobId: number;
  version: number;
}

export interface WorkerResponse {
  jobId: number;
  cx: number;
  cz: number;
  version: number;
  geometry: ChunkGeometryData;
}

self.onmessage = (e: MessageEvent<WorkerRequest>) => {
  const { jobId, cx, cz, version, neighbors, renderMinY } = e.data;

  const geometry = buildChunkGeometryData({ cx, cz, neighbors, renderMinY });

  const transferables: Transferable[] = [];
  for (const mesh of [geometry.opaque, geometry.transparent]) {
    if (!mesh) continue;
    transferables.push(
      mesh.positions.buffer,
      mesh.normals.buffer,
      mesh.colors.buffer,
      mesh.uvs.buffer,
      mesh.indices.buffer,
    );
  }

  const response: WorkerResponse = { jobId, cx, cz, version, geometry };
  self.postMessage(response, transferables);
};

