import { useRef, useEffect, useLayoutEffect, useMemo } from 'react';
import { useFrame, useThree } from '@react-three/fiber';
import * as THREE from 'three';
import {
  worldManager,
  getChunkKey,
} from './worldGen';
import { getAtlas } from './textures';
import { buildChunkGeometryData, type ChunkGeometryData } from './chunkMeshing';
import type { ChunkBuildResponse, ChunkBuildTask } from './chunkWorkerProtocol';

const MAX_SYNC_CHUNKS_PER_FRAME = 2;
// Zeitbudget pro Frame für GPU-Uploads während des Spielens (in Millisekunden)
const FRAME_UPLOAD_BUDGET_MS = 4.0;

export interface BreakingState {
  active: boolean;
  x: number;
  y: number;
  z: number;
  progress: number;
}

const CRACK_PATHS: { stage: number; points: [number, number][] }[] = [
  { stage: 0, points: [[0.50, 0.98], [0.48, 0.78], [0.56, 0.63], [0.50, 0.48], [0.58, 0.31], [0.54, 0.08]] },
  { stage: 1, points: [[0.50, 0.48], [0.36, 0.42], [0.24, 0.47], [0.09, 0.42]] },
  { stage: 2, points: [[0.56, 0.63], [0.68, 0.56], [0.76, 0.44], [0.94, 0.39]] },
  { stage: 3, points: [[0.48, 0.78], [0.35, 0.68], [0.22, 0.70], [0.08, 0.62]] },
  { stage: 4, points: [[0.50, 0.48], [0.61, 0.38], [0.67, 0.23], [0.82, 0.13]] },
  { stage: 5, points: [[0.36, 0.42], [0.31, 0.28], [0.19, 0.20], [0.10, 0.08]] },
  { stage: 6, points: [[0.68, 0.56], [0.79, 0.67], [0.91, 0.72], [0.98, 0.88]] },
  { stage: 7, points: [[0.35, 0.68], [0.45, 0.84], [0.42, 0.96]] },
  { stage: 8, points: [[0.61, 0.38], [0.52, 0.28], [0.42, 0.25], [0.30, 0.10]] },
  { stage: 9, points: [[0.24, 0.47], [0.31, 0.56], [0.43, 0.58], [0.54, 0.50]] },
];

function createCrackTexture(stage: number) {
  const canvas = document.createElement('canvas');
  canvas.width = 64;
  canvas.height = 64;
  const ctx = canvas.getContext('2d');
  if (!ctx) return new THREE.CanvasTexture(canvas);

  ctx.clearRect(0, 0, 64, 64);
  ctx.strokeStyle = 'rgba(12, 12, 12, 0.95)';
  ctx.lineWidth = 3;
  ctx.lineCap = 'square';
  ctx.lineJoin = 'miter';

  for (const path of CRACK_PATHS) {
    if (path.stage > stage) continue;
    ctx.beginPath();
    path.points.forEach(([x, y], index) => {
      if (index === 0) ctx.moveTo(x * 64, y * 64);
      else ctx.lineTo(x * 64, y * 64);
    });
    ctx.stroke();
  }

  const texture = new THREE.CanvasTexture(canvas);
  texture.magFilter = THREE.NearestFilter;
  texture.minFilter = THREE.NearestFilter;
  texture.generateMipmaps = false;
  texture.colorSpace = THREE.SRGBColorSpace;
  return texture;
}

interface ChunkEntry { opaque: THREE.Mesh | null; transparent: THREE.Mesh | null }

interface ActiveChunkJob {
  jobId: number;
  key: string;
  cx: number;
  cz: number;
  revision: number;
}

interface ChunkWorkerSlot {
  worker: Worker;
  inFlight: number;
  failed: boolean;
  jobs: Map<number, ActiveChunkJob>;
}

interface CompletedChunkJob {
  job: ActiveChunkJob;
  response: Extract<ChunkBuildResponse, { geometry: ChunkGeometryData }>;
}

function createGeometry(buffers: ChunkGeometryData['opaque']): THREE.BufferGeometry | null {
  if (!buffers) return null;
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.BufferAttribute(buffers.positions, 3));
  geometry.setAttribute('normal', new THREE.BufferAttribute(buffers.normals, 3));
  geometry.setAttribute('color', new THREE.BufferAttribute(buffers.colors, 3));
  geometry.setAttribute('uv', new THREE.BufferAttribute(buffers.uvs, 2));
  geometry.setIndex(new THREE.BufferAttribute(buffers.indices, 1));
  return geometry;
}

function removeChunkMeshes(
  group: THREE.Group | null,
  chunkMap: Map<string, ChunkEntry>,
  key: string,
): void {
  const entry = chunkMap.get(key);
  if (!entry) return;
  if (entry.opaque) {
    group?.remove(entry.opaque);
    entry.opaque.geometry.dispose();
  }
  if (entry.transparent) {
    group?.remove(entry.transparent);
    entry.transparent.geometry.dispose();
  }
  chunkMap.delete(key);
}

function addChunkMeshes(
  group: THREE.Group | null,
  chunkMap: Map<string, ChunkEntry>,
  cx: number,
  cz: number,
  data: ChunkGeometryData,
  opaqueMaterial: THREE.MeshLambertMaterial,
  transparentMaterial: THREE.MeshLambertMaterial,
): boolean {
  if (!group) return false;
  const entry: ChunkEntry = { opaque: null, transparent: null };
  const opaque = createGeometry(data.opaque);
  if (opaque) {
    const mesh = new THREE.Mesh(opaque, opaqueMaterial);
    mesh.receiveShadow = true;
    mesh.matrixAutoUpdate = false; // Statische Chunks brauchen keine Matrix-Neuberechnung pro Frame
    group.add(mesh);
    entry.opaque = mesh;
  }
  const transparent = createGeometry(data.transparent);
  if (transparent) {
    const mesh = new THREE.Mesh(transparent, transparentMaterial);
    mesh.matrixAutoUpdate = false;
    group.add(mesh);
    entry.transparent = mesh;
  }
  chunkMap.set(getChunkKey(cx, cz), entry);
  return true;
}

interface WorldProps {
  playerChunkRef: React.MutableRefObject<{ x: number; z: number }>;
  viewDistance: number;
  breakingRef: React.MutableRefObject<BreakingState>;
  worldRevision: number;
  isWorldLoading: boolean;
  onWorldLoadProgress: (loadedChunks: number, totalChunks: number) => void;
  onWorldReady: () => void;
}

export default function World({
  playerChunkRef,
  viewDistance,
  breakingRef,
  worldRevision,
  isWorldLoading,
  onWorldLoadProgress,
  onWorldReady,
}: WorldProps) {
  const { camera } = useThree();
  const groupRef = useRef<THREE.Group>(null);
  const chunkMap = useRef<Map<string, ChunkEntry>>(new Map());
  const lastLoadProgressRef = useRef(-1);
  const readyWorldRevisionRef = useRef(-1);
  const camDirRef = useRef(new THREE.Vector3(0, 0, -1));

  // Basis-Spiralreihenfolge + vorberechnete Distanzen für schnelle Blickrichtungs-Sortierung
  const chunkOffsets = useMemo(() => {
    const offsets: { x: number; z: number; distSq: number; invDist: number }[] = [];
    for (let x = -viewDistance; x <= viewDistance; x++) {
      for (let z = -viewDistance; z <= viewDistance; z++) {
        const distSq = x * x + z * z;
        const dist = Math.sqrt(distSq);
        offsets.push({ x, z, distSq, invDist: dist > 0 ? 1 / dist : 0 });
      }
    }
    return offsets.sort((a, b) => a.distSq - b.distSq || a.x - b.x || a.z - b.z);
  }, [viewDistance]);

  const crackMeshRef = useRef<THREE.Mesh>(null);
  const crackMaterialRef = useRef<THREE.MeshBasicMaterial>(null);
  const crackTextures = useMemo(
    () => Array.from({ length: 10 }, (_, stage) => createCrackTexture(stage)),
    [],
  );
  const crackGeometry = useMemo(() => new THREE.BoxGeometry(1.006, 1.006, 1.006), []);

  const atlas = getAtlas();

  const opaqueMat = useRef(new THREE.MeshLambertMaterial({
    vertexColors: true,
    map: atlas,
  }));
  const transparentMat = useRef(new THREE.MeshLambertMaterial({
    vertexColors: true,
    map: atlas,
    transparent: true,
    opacity: 0.65,
    depthWrite: false,
  }));

  const workerSlotsRef = useRef<ChunkWorkerSlot[]>([]);
  const workerSetupCompleteRef = useRef(false);
  const pendingJobsRef = useRef<Map<string, number>>(new Map());
  const completedJobsRef = useRef<CompletedChunkJob[]>([]);
  const dirtyQueueRef = useRef(new Set<string>());
  const nextJobIdRef = useRef(0);
  const currentRevisionRef = useRef(worldRevision);
  currentRevisionRef.current = worldRevision;

  const buildChunkLocally = (job: ActiveChunkJob) => {
    if (job.revision !== currentRevisionRef.current || !groupRef.current) return;
    const data = worldManager.getOrGenerateChunk(job.cx, job.cz);
    const geometry = buildChunkGeometryData(
      job.cx,
      job.cz,
      data,
      worldManager.getChunkRenderMinY(job.cx, job.cz),
    );
    worldManager.dirtyChunks.delete(job.key);
    dirtyQueueRef.current.delete(job.key);
    removeChunkMeshes(groupRef.current, chunkMap.current, job.key);
    addChunkMeshes(
      groupRef.current,
      chunkMap.current,
      job.cx,
      job.cz,
      geometry,
      opaqueMat.current,
      transparentMat.current,
    );
  };

  useLayoutEffect(() => {
    for (const key of Array.from(chunkMap.current.keys())) {
      removeChunkMeshes(groupRef.current, chunkMap.current, key);
    }
    pendingJobsRef.current.clear();
    completedJobsRef.current.length = 0;
    dirtyQueueRef.current.clear();
    lastLoadProgressRef.current = -1;
    readyWorldRevisionRef.current = -1;
  }, [worldRevision]);

  useEffect(() => {
    workerSetupCompleteRef.current = false;
    const slots: ChunkWorkerSlot[] = [];
    if (typeof Worker !== 'undefined') {
      // Mehr CPU-Kerne nutzen (bis zu 8 Worker parallel)
      const hardwareThreads = typeof navigator === 'undefined' ? 4 : navigator.hardwareConcurrency || 4;
      const workerCount = Math.max(2, Math.min(8, hardwareThreads - 1));

      for (let index = 0; index < workerCount; index++) {
        try {
          const worker = new Worker(new URL('./chunkWorker.ts', import.meta.url), { type: 'module' });
          const slot: ChunkWorkerSlot = { worker, inFlight: 0, failed: false, jobs: new Map() };
          slots.push(slot);

          worker.onmessage = (event: MessageEvent<ChunkBuildResponse>) => {
            const response = event.data;
            const job = slot.jobs.get(response.jobId);
            if (job) {
              slot.jobs.delete(response.jobId);
              slot.inFlight = Math.max(0, slot.inFlight - 1);
            }
            if (!job) return;
            if (pendingJobsRef.current.get(job.key) !== job.jobId) return;

            if ('error' in response) {
              pendingJobsRef.current.delete(job.key);
              console.error(`Chunk worker failed for ${job.key}: ${response.error}`);
              buildChunkLocally(job);
              return;
            }
            if (response.revision !== currentRevisionRef.current) {
              pendingJobsRef.current.delete(job.key);
              return;
            }
            completedJobsRef.current.push({ job, response });
          };

          worker.onerror = event => {
            event.preventDefault();
            console.error('Chunk worker crashed; falling back to main-thread generation.', event.message);
            slot.failed = true;
            slot.worker.terminate();
            const failedJobs = Array.from(slot.jobs.values());
            slot.jobs.clear();
            slot.inFlight = 0;
            for (const job of failedJobs) {
              if (pendingJobsRef.current.get(job.key) === job.jobId) {
                pendingJobsRef.current.delete(job.key);
                buildChunkLocally(job);
              }
            }
          };
        } catch (error) {
          console.error('Unable to start a chunk worker; using main-thread generation.', error);
        }
      }
    }

    workerSlotsRef.current = slots;
    workerSetupCompleteRef.current = true;
    return () => {
      for (const slot of slots) slot.worker.terminate();
      if (workerSlotsRef.current === slots) workerSlotsRef.current = [];
      workerSetupCompleteRef.current = false;
    };
  }, []);

  useFrame(() => {
    if (!groupRef.current) return;
    const { x: pcx, z: pcz } = playerChunkRef.current;
    const breaking = breakingRef.current;
    const crackMesh = crackMeshRef.current;
    const crackMaterial = crackMaterialRef.current;

    if (crackMesh && crackMaterial) {
      if (!breaking.active) {
        crackMesh.visible = false;
      } else {
        crackMesh.position.set(breaking.x + 0.5, breaking.y + 0.5, breaking.z + 0.5);
        crackMesh.visible = true;

        const stage = Math.min(9, Math.floor(breaking.progress * 10));
        if (crackMaterial.map !== crackTextures[stage]) {
          crackMaterial.map = crackTextures[stage];
          crackMaterial.needsUpdate = true;
        }
      }
    }

    for (const key of worldManager.dirtyChunks) dirtyQueueRef.current.add(key);
    worldManager.dirtyChunks.clear();

    // 1. Fertige Worker-Ergebnisse hochladen:
    // Während des Ladebildschirms (isWorldLoading) ALLE fertigen Chunks sofort hochladen!
    // Im Spiel selbst mit Zeitbudget (4ms), damit die Framerate stabil bei 60+ FPS bleibt.
    const uploadStart = performance.now();
    while (completedJobsRef.current.length > 0) {
      const completed = completedJobsRef.current.shift()!;
      const { job, response } = completed;
      if (pendingJobsRef.current.get(job.key) === job.jobId) {
        pendingJobsRef.current.delete(job.key);
        const stillInRange = Math.abs(job.cx - pcx) <= viewDistance + 1
          && Math.abs(job.cz - pcz) <= viewDistance + 1;
        if (job.revision === worldRevision && response.revision === worldRevision && stillInRange) {
          if (dirtyQueueRef.current.has(job.key) || worldManager.dirtyChunks.has(job.key)) {
            dirtyQueueRef.current.add(job.key);
          } else {
            worldManager.installGeneratedChunks(response.generatedChunks);
            removeChunkMeshes(groupRef.current, chunkMap.current, job.key);
            addChunkMeshes(
              groupRef.current,
              chunkMap.current,
              job.cx,
              job.cz,
              response.geometry,
              opaqueMat.current,
              transparentMat.current,
            );
          }
        }
      }
      if (!isWorldLoading && performance.now() - uploadStart >= FRAME_UPLOAD_BUDGET_MS) {
        break;
      }
    }

    // 2. Zu weit entfernte Chunks aufräumen
    for (const key of Array.from(chunkMap.current.keys())) {
      const [cxStr, czStr] = key.split(',');
      const cx = Number(cxStr), cz = Number(czStr);
      if (Math.abs(cx - pcx) > viewDistance + 1 || Math.abs(cz - pcz) > viewDistance + 1) {
        removeChunkMeshes(groupRef.current, chunkMap.current, key);
      }
    }

    // 3. Offene Chunks sammeln und nach Blickrichtung priorisieren
    camera.getWorldDirection(camDirRef.current);
    const dirX = camDirRef.current.x;
    const dirZ = camDirRef.current.z;

    const getOrderedKeysToLoad = (limit: number): string[] => {
      const result: string[] = [];

      // Dirty Chunks (z. B. Block abgebaut/platziert) haben immer höchste Priorität
      for (const key of dirtyQueueRef.current) {
        if (pendingJobsRef.current.has(key)) continue;
        const [cxStr, czStr] = key.split(',');
        const cx = Number(cxStr), cz = Number(czStr);
        if (Math.abs(cx - pcx) > viewDistance + 1 || Math.abs(cz - pcz) > viewDistance + 1) {
          dirtyQueueRef.current.delete(key);
          continue;
        }
        result.push(key);
        if (result.length >= limit) return result;
      }

      // Fehlende Chunks sammeln und nach Distanz + Blickrichtung bewerten
      const candidates: { key: string; score: number }[] = [];
      for (let i = 0; i < chunkOffsets.length; i++) {
        const offset = chunkOffsets[i];
        const cx = pcx + offset.x;
        const cz = pcz + offset.z;
        const key = getChunkKey(cx, cz);
        if (chunkMap.current.has(key) || pendingJobsRef.current.has(key)) continue;

        // Dot-Product: +1 direkt vor dem Spieler, -1 hinter dem Spieler
        const dot = (offset.x * dirX + offset.z * dirZ) * offset.invDist;
        // Chunks direkt vor dem Spieler erhalten einen starken Prioritäts-Bonus
        const score = offset.distSq - dot * 12;
        candidates.push({ key, score });

        // Wir brauchen nicht alle 300+ Kandidaten sortieren, die nächsten 48 reichen völlig
        if (candidates.length >= 48) break;
      }

      candidates.sort((a, b) => a.score - b.score);
      for (let i = 0; i < candidates.length && result.length < limit; i++) {
        result.push(candidates[i].key);
      }
      return result;
    };

    const availableWorkers = workerSlotsRef.current.filter(slot => !slot.failed);

    const dispatchJob = (key: string) => {
      const [cxStr, czStr] = key.split(',');
      const cx = Number(cxStr), cz = Number(czStr);

      // Räumliche Worker-Affinität: Derselbe Chunk-Bereich landet beim selben Worker,
      // sodass bereits gecachte Nachbar-Chunks im Worker wiederverwendet werden!
      const preferredIdx = (((cx * 31 + cz) % availableWorkers.length) + availableWorkers.length) % availableWorkers.length;
      let targetSlot = availableWorkers[preferredIdx];

      // Falls der bevorzugte Worker voll ist (max. 2 Jobs gleichzeitig in der Pipeline),
      // nimm den Worker mit den wenigsten aktiven Jobs
      if (targetSlot.inFlight >= 2) {
        let minLoad = targetSlot.inFlight;
        for (let i = 0; i < availableWorkers.length; i++) {
          if (availableWorkers[i].inFlight < minLoad) {
            minLoad = availableWorkers[i].inFlight;
            targetSlot = availableWorkers[i];
          }
        }
      }
      if (targetSlot.inFlight >= 2) return false;

      const job: ActiveChunkJob = {
        jobId: ++nextJobIdRef.current,
        key,
        cx,
        cz,
        revision: worldRevision,
      };
      const chunks = worldManager.snapshotChunkNeighborhood(cx, cz);
      const task: ChunkBuildTask = {
        ...job,
        worldType: worldManager.worldType,
        seed: worldManager.getWorldSeed(),
        renderMinY: worldManager.getChunkRenderMinY(cx, cz),
        chunks,
      };

      targetSlot.inFlight++;
      targetSlot.jobs.set(job.jobId, job);
      pendingJobsRef.current.set(key, job.jobId);
      dirtyQueueRef.current.delete(key);

      try {
        targetSlot.worker.postMessage(task, chunks.map(chunk => chunk.data.buffer as ArrayBuffer));
        return true;
      } catch (error) {
        targetSlot.inFlight = Math.max(0, targetSlot.inFlight - 1);
        targetSlot.jobs.delete(job.jobId);
        pendingJobsRef.current.delete(key);
        console.error('Unable to send chunk data to a worker; using main-thread generation.', error);
        buildChunkLocally(job);
        return true;
      }
    };

    if (workerSetupCompleteRef.current) {
      if (availableWorkers.length > 0) {
        // Jeder Worker darf bis zu 2 Jobs in der Pipeline halten (kein Leerlauf!)
        const maxOutstandingJobs = availableWorkers.length * 2;
        const capacity = maxOutstandingJobs - pendingJobsRef.current.size;
        if (capacity > 0) {
          const keysToLoad = getOrderedKeysToLoad(capacity);
          for (let i = 0; i < keysToLoad.length; i++) {
            if (!dispatchJob(keysToLoad[i])) break;
          }
        }
      } else {
        const keysToLoad = getOrderedKeysToLoad(MAX_SYNC_CHUNKS_PER_FRAME);
        for (let i = 0; i < keysToLoad.length; i++) {
          const key = keysToLoad[i];
          const [cxStr, czStr] = key.split(',');
          const job: ActiveChunkJob = {
            jobId: ++nextJobIdRef.current,
            key,
            cx: Number(cxStr),
            cz: Number(czStr),
            revision: worldRevision,
          };
          dirtyQueueRef.current.delete(key);
          buildChunkLocally(job);
        }
      }
    }

    if (isWorldLoading) {
      const totalChunks = (viewDistance * 2 + 1) ** 2;
      let loadedChunks = 0;
      for (let dx = -viewDistance; dx <= viewDistance; dx++) {
        for (let dz = -viewDistance; dz <= viewDistance; dz++) {
          if (chunkMap.current.has(getChunkKey(pcx + dx, pcz + dz))) loadedChunks++;
        }
      }

      const progress = Math.floor((loadedChunks / totalChunks) * 100);
      if (progress !== lastLoadProgressRef.current) {
        lastLoadProgressRef.current = progress;
        onWorldLoadProgress(loadedChunks, totalChunks);
      }

      if (loadedChunks === totalChunks && readyWorldRevisionRef.current !== worldRevision) {
        readyWorldRevisionRef.current = worldRevision;
        onWorldReady();
      }
    }
  });

  useEffect(() => {
    return () => {
      opaqueMat.current.dispose();
      transparentMat.current.dispose();
      crackGeometry.dispose();
      crackMaterialRef.current?.dispose();
      crackTextures.forEach(texture => texture.dispose());
    };
  }, [crackGeometry, crackTextures]);

  return (
    <>
      <group ref={groupRef} />
      <mesh
        ref={crackMeshRef}
        visible={false}
        renderOrder={1000}
        geometry={crackGeometry}
      >
        <meshBasicMaterial
          ref={crackMaterialRef}
          transparent
          depthTest
          depthWrite={false}
          side={THREE.DoubleSide}
          opacity={0.95}
        />
      </mesh>
    </>
  );
}

