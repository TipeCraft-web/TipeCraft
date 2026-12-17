import { isShapedBlock } from './blocks';
import { useEffect, useMemo, useRef } from 'react';
import { useFrame } from '@react-three/fiber';
import * as THREE from 'three';
import { BlockType, isSolid, isPlaceableBlock } from './blocks';
import { getBlockDropTextures } from './textures';
import { worldManager } from './worldGen';
import { ItemSprite } from './ItemSprite';

const DROP_GRAVITY = 24;
const DROP_HALF_SIZE = 0.14;
const BLOCK_SIZE = 0.28;
const SPRITE_SIZE = 0.46;
const REST_Y_OFFSET = 0.16; // Mitte des Items über dem Boden
const DESPAWN_SECONDS = 300;
const PICKUP_RADIUS = 1.15;
const MAGNET_RADIUS = 1.9;

export interface DroppedItem {
  id: number;
  type: BlockType;
  position: { x: number; y: number; z: number };
  /** Startgeschwindigkeit (z. B. beim Werfen mit Q) */
  velocity?: [number, number, number];
  /** Sekunden, in denen das Item noch nicht aufgesammelt werden kann */
  pickupDelay?: number;
  /** Stapelgröße (Q-Drop mit Strg); fehlt = 1 */
  count?: number;
}

interface ItemDropsProps {
  drops: DroppedItem[];
  playerPosRef: React.MutableRefObject<THREE.Vector3>;
  onCollect: (drop: DroppedItem) => boolean;
  onExpire?: (drop: DroppedItem) => void;
}

type ObjRef = (obj: THREE.Object3D | null) => void;

// Geteilte Geometrie/Materialien: kein neues Material pro Drop mehr
const blockGeometry = new THREE.BoxGeometry(BLOCK_SIZE, BLOCK_SIZE, BLOCK_SIZE);
const blockMaterialCache = new Map<BlockType, THREE.Material[]>();
function getBlockMaterials(type: BlockType): THREE.Material[] {
  let mats = blockMaterialCache.get(type);
  if (!mats) {
    const [side, top, down] = getBlockDropTextures(type);
    const make = (map: THREE.Texture) => new THREE.MeshLambertMaterial({ map });
    mats = [make(side), make(side), make(top), make(down), make(side), make(side)];
    blockMaterialCache.set(type, mats);
  }
  return mats;
}

function DroppedBlock({ drop, meshRef }: { drop: DroppedItem; meshRef: ObjRef }) {
  const materials = useMemo(() => getBlockMaterials(drop.type), [drop.type]);
  return (
    <group ref={meshRef} position={[drop.position.x, drop.position.y + REST_Y_OFFSET, drop.position.z]}>
      <group>
        {COPY_OFFSETS.slice(0, copiesFor(drop.count)).map((o, i) => (
          <mesh key={i} position={o} geometry={blockGeometry} material={materials} />
        ))}
      </group>
    </group>
  );
}

function DroppedSprite({ drop, meshRef }: { drop: DroppedItem; meshRef: ObjRef }) {
  return (
    <group ref={meshRef} position={[drop.position.x, drop.position.y + REST_Y_OFFSET, drop.position.z]}>
      <group>
        {COPY_OFFSETS.slice(0, copiesFor(drop.count)).map((o, i) => (
          <group key={i} position={o}>
            <ItemSprite type={drop.type} size={SPRITE_SIZE} />
          </group>
        ))}
      </group>
    </group>
  );
}

const COPY_OFFSETS: [number, number, number][] = [
  [0, 0, 0], [0.08, 0.02, 0.06], [-0.07, 0.04, -0.06], [0.06, 0.06, -0.08], [-0.06, 0.08, 0.07],
];
function copiesFor(count = 1): number {
  return count >= 48 ? 5 : count >= 32 ? 4 : count >= 16 ? 3 : count > 1 ? 2 : 1;
}

interface DropState { vel: THREE.Vector3; age: number; delay: number; phase: number; }

export default function ItemDrops({ drops, playerPosRef, onCollect, onExpire }: ItemDropsProps) {
  const meshRefs = useRef(new Map<number, THREE.Object3D>());
  const states = useRef(new Map<number, DropState>());
  const collectedIds = useRef(new Set<number>());
  const tempPlayer = useRef(new THREE.Vector3());
  const tmp = useRef(new THREE.Vector3());

  useEffect(() => {
    const activeIds = new Set(drops.map(drop => drop.id));
    for (const id of collectedIds.current) if (!activeIds.has(id)) collectedIds.current.delete(id);
    for (const id of states.current.keys()) if (!activeIds.has(id)) states.current.delete(id);
  }, [drops]);

  useFrame((state, delta) => {
    const dt = Math.min(delta, 0.05);
    const t = state.clock.elapsedTime;
    tempPlayer.current.copy(playerPosRef.current);
    tempPlayer.current.y += 0.9;
    for (const drop of drops) {
      const mesh = meshRefs.current.get(drop.id);
      if (!mesh) continue;
      let st = states.current.get(drop.id);
      if (!st) {
        st = {
          vel: new THREE.Vector3(...(drop.velocity ?? [0, 0, 0])),
          age: 0,
          delay: drop.pickupDelay ?? 0,
          phase: (drop.id * 1.7) % (Math.PI * 2),
        };
        states.current.set(drop.id, st);
      }
      st.age += dt;
      st.delay = Math.max(0, st.delay - dt);
      if (st.age > DESPAWN_SECONDS && !collectedIds.current.has(drop.id)) {
        collectedIds.current.add(drop.id);
        mesh.visible = false;
        onExpire?.(drop);
        continue;
      }

      // Drehen + Wippen wie in Minecraft (nur visuell, auf dem Kind)
      mesh.rotation.y += dt * 1.9;
      const inner = mesh.children[0];
      if (inner) inner.position.y = Math.sin(t * 2.2 + st.phase) * 0.045 + 0.045;

      const p = mesh.position;
      const bx = Math.floor(p.x), bz = Math.floor(p.z);
      const supportY = Math.floor(p.y - DROP_HALF_SIZE - 0.001);
      const onGround = st.vel.y <= 0 && isSolid(worldManager.getBlock(bx, supportY, bz));

      if (!onGround) st.vel.y = Math.max(-30, st.vel.y - DROP_GRAVITY * dt);

      // horizontale Bewegung mit einfacher Wandkollision
      if (st.vel.x !== 0 || st.vel.z !== 0) {
        const nx = p.x + st.vel.x * dt, nz = p.z + st.vel.z * dt;
        const by = Math.floor(p.y);
        if (isSolid(worldManager.getBlock(Math.floor(nx), by, bz))) st.vel.x = 0; else p.x = nx;
        if (isSolid(worldManager.getBlock(bx, by, Math.floor(nz)))) st.vel.z = 0; else p.z = nz;
        const damp = onGround ? Math.exp(-dt * 7) : Math.exp(-dt * 0.8);
        st.vel.x *= damp; st.vel.z *= damp;
        if (Math.abs(st.vel.x) < 0.01) st.vel.x = 0;
        if (Math.abs(st.vel.z) < 0.01) st.vel.z = 0;
      }

      if (!onGround || st.vel.y > 0) {
        let nextY = p.y + st.vel.y * dt;
        if (st.vel.y <= 0) {
          const startBlockY = Math.floor(p.y - DROP_HALF_SIZE);
          const endBlockY = Math.floor(nextY - DROP_HALF_SIZE);
          for (let y = startBlockY; y >= endBlockY; y--) {
            if (!isSolid(worldManager.getBlock(Math.floor(p.x), y, Math.floor(p.z)))) continue;
            nextY = y + 1 + DROP_HALF_SIZE;
            st.vel.y = 0;
            break;
          }
        } else if (isSolid(worldManager.getBlock(Math.floor(p.x), Math.floor(nextY + DROP_HALF_SIZE), Math.floor(p.z)))) {
          nextY = p.y; st.vel.y = 0;
        }
        p.y = nextY;
      }
      // Unter der Welt: aufräumen
      if (p.y < -80 && !collectedIds.current.has(drop.id)) {
        collectedIds.current.add(drop.id);
        mesh.visible = false;
        onExpire?.(drop);
        continue;
      }

      if (collectedIds.current.has(drop.id) || st.delay > 0) continue;
      const dist = tmp.current.copy(p).sub(tempPlayer.current).length();
      // sanftes Heranziehen kurz vor dem Einsammeln
      if (dist < MAGNET_RADIUS && dist > PICKUP_RADIUS * 0.6) {
        tmp.current.negate().normalize().multiplyScalar(5 * dt);
        p.add(tmp.current);
      }
      if (dist < PICKUP_RADIUS && onCollect(drop)) {
        collectedIds.current.add(drop.id);
        mesh.visible = false;
      }
    }
  });

  return (
    <group>
      {drops.map(drop => {
        const setRef: ObjRef = obj => {
          if (obj) meshRefs.current.set(drop.id, obj);
          else meshRefs.current.delete(drop.id);
        };
        return isPlaceableBlock(drop.type) && !isShapedBlock(drop.type)
          ? <DroppedBlock key={drop.id} drop={drop} meshRef={setRef} />
          : <DroppedSprite key={drop.id} drop={drop} meshRef={setRef} />;
      })}
    </group>
  );
}
