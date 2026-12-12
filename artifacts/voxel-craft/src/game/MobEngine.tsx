import { useEffect, useRef, useState } from 'react';
import { useFrame } from '@react-three/fiber';
import * as THREE from 'three';
import { BlockType, isSolid } from './blocks';
import {
  applyMobSnapshot, cleanDeadMobs, clearMobs, createMobSnapshot, getMobDrops, getMobs,
  MOB_SPECS, spawnMob, type MobState, type MobType,
} from './mobSystem';
import { getMobTexture } from './textures';
import { worldManager, WORLD_MIN_Y } from './worldGen';
import { playMobSound } from './mobAudio';

const GRAVITY = 18;
const MAX_HOSTILES = 20;
const PASSIVE_COUNT = 12;
const HIT_FLASH_COLOR = new THREE.Color(0xff3030);

function randomUnit(seed: number): number {
  const value = Math.sin(seed * 9301 + 49297) * 233280;
  return value - Math.floor(value);
}

function findGround(x: number, z: number, startY: number): number | null {
  for (let y = Math.floor(startY); y >= WORLD_MIN_Y; y--) {
    if (isSolid(worldManager.getBlock(Math.floor(x), y, Math.floor(z)))) return y + 1;
  }
  return null;
}

function mapCuboidUV(geometry: THREE.BufferGeometry, rect: [number, number, number, number]): void {
  const uv = geometry.getAttribute('uv');
  if (!uv) return;
  const [x, y, width, height] = rect;
  const left = x / 64;
  const right = (x + width) / 64;
  const bottom = 1 - (y + height) / 64;
  const top = 1 - y / 64;
  const corners: [number, number][] = [[left, top], [right, top], [left, bottom], [right, bottom]];
  for (let vertex = 0; vertex < uv.count; vertex++) {
    const [u, v] = corners[vertex % 4];
    uv.setXY(vertex, u, v);
  }
  uv.needsUpdate = true;
}

function MobModel({ mob }: { mob: MobState }) {
  const rootRef = useRef<THREE.Group>(null);
  const headRef = useRef<THREE.Group>(null);
  const limbsRef = useRef<(THREE.Group | null)[]>([]);
  const phaseRef = useRef(0);
  const spec = MOB_SPECS[mob.type];
  const texture = getMobTexture(mob.type);
  const isAnimal = mob.behavior === 'passive';
  const isSpider = mob.type === 'spider';
  const isSlime = mob.type === 'slime';
  const isCreeper = mob.type === 'creeper';
  const limbCount = isAnimal || isCreeper ? 4 : isSpider ? 8 : 6;
  const bodyHeight = isAnimal ? spec.h * 0.46 : isSpider ? 0.38 : spec.h * 0.42;
  const bodyY = isAnimal ? spec.h * 0.52 : isSpider ? 0.4 : spec.h * 0.58;

  useFrame((_, delta) => {
    const root = rootRef.current;
    if (!root) return;
    root.position.set(mob.pos[0], mob.pos[1], mob.pos[2]);
    root.rotation.y = mob.yaw;
    if (mob.state === 'dead') {
      const progress = THREE.MathUtils.clamp(1 - mob.deathTimer / 0.7, 0, 1);
      root.rotation.z = -progress * Math.PI / 2;
      root.scale.setScalar(Math.max(0.5, 1 - progress * 0.22));
    } else {
      root.rotation.z = 0;
      root.scale.setScalar(1);
    }

    const speed = Math.hypot(mob.vel[0], mob.vel[2]);
    if (speed > 0.08 && mob.state !== 'dead') phaseRef.current += delta * (5 + speed * 2);
    const swing = Math.sin(phaseRef.current) * Math.min(0.65, speed * 0.22);
    limbsRef.current.forEach((limb, index) => {
      if (!limb) return;
      if (isSpider) limb.rotation.z = (index % 2 === 0 ? -1 : 1) * (0.62 + Math.abs(swing) * 0.24);
      else limb.rotation.x = (index % 2 === 0 ? 1 : -1) * swing;
    });
    if (headRef.current) headRef.current.rotation.x = mob.state === 'attack' ? -0.15 : 0;
    const flash = mob.hitFlash > 0 ? 0.82 : 0;
    root.traverse(object => {
      if (!(object instanceof THREE.Mesh)) return;
      const materials = Array.isArray(object.material) ? object.material : [object.material];
      for (const material of materials) {
        if (!('color' in material)) continue;
        const colored = material as THREE.Material & { color: THREE.Color; userData: Record<string, unknown> };
        const stored = colored.userData.baseMobColor;
        if (!(stored instanceof THREE.Color)) colored.userData.baseMobColor = colored.color.clone();
        const baseColor = colored.userData.baseMobColor as THREE.Color;
        colored.color.copy(baseColor).lerp(HIT_FLASH_COLOR, flash);
      }
    });
  });

  const legPositions: [number, number, number][] = isSpider
    ? [[-0.3, 0.22, -0.22], [0.3, 0.22, -0.22], [-0.3, 0.22, -0.08], [0.3, 0.22, -0.08], [-0.3, 0.22, 0.08], [0.3, 0.22, 0.08], [-0.3, 0.22, 0.22], [0.3, 0.22, 0.22]]
    : isAnimal
      ? [[-spec.hw * 0.55, spec.h * 0.3, -spec.depth * 0.3], [spec.hw * 0.55, spec.h * 0.3, -spec.depth * 0.3], [-spec.hw * 0.55, spec.h * 0.3, spec.depth * 0.3], [spec.hw * 0.55, spec.h * 0.3, spec.depth * 0.3]]
      : [[-0.15, 0.85, 0], [0.15, 0.85, 0], [-0.15, 0.85, 0], [0.15, 0.85, 0], [-0.38, 1.4, 0], [0.38, 1.4, 0]];
  const headUv: [number, number, number, number] = isAnimal ? [0, 0, 8, 8] : isCreeper ? [0, 0, 64, 64] : [8, 8, 8, 8];
  const bodyUv: [number, number, number, number] = isAnimal ? [28, 8, 12, 10] : isSpider || isCreeper ? [0, 0, 64, 64] : [20, 20, 8, 12];
  const limbUv: [number, number, number, number] = isAnimal ? [0, 16, 4, 12] : [4, 20, 4, 12];

  return (
    <group ref={rootRef}>
      {isSlime ? (
        <mesh castShadow receiveShadow position={[0, 0.45, 0]}>
          <boxGeometry args={[0.8, 0.8, 0.8]} onUpdate={geometry => mapCuboidUV(geometry, [0, 0, 64, 64])} />
          <meshLambertMaterial color={spec.color} map={texture} transparent opacity={0.88} />
        </mesh>
      ) : (
        <>
          <mesh castShadow receiveShadow position={[0, bodyY, 0]}>
            <boxGeometry
              args={isSpider ? [0.75, bodyHeight, 0.48] : isAnimal ? [spec.hw * 1.65, bodyHeight, spec.depth * 0.9] : [0.5, bodyHeight, 0.32]}
              onUpdate={geometry => mapCuboidUV(geometry, bodyUv)}
            />
            <meshLambertMaterial color={spec.color} map={texture} />
          </mesh>
          {!isSpider && (
            <group ref={headRef} position={isAnimal ? [0, spec.h * 0.72, -spec.depth * 0.48] : [0, spec.h * 0.87, 0]}>
              <mesh castShadow receiveShadow>
                <boxGeometry
                  args={isAnimal ? [spec.hw * 0.9, spec.h * 0.42, spec.hw * 0.9] : [0.52, 0.52, 0.52]}
                  onUpdate={geometry => mapCuboidUV(geometry, headUv)}
                />
                <meshLambertMaterial color={spec.headColor} map={texture} />
              </mesh>
              {!isAnimal && (
                <>
                  <mesh position={[-0.13, 0.03, -0.27]}><boxGeometry args={[0.09, 0.07, 0.015]} /><meshLambertMaterial color={mob.type === 'skeleton' ? 0x222222 : 0xff2020} /></mesh>
                  <mesh position={[0.13, 0.03, -0.27]}><boxGeometry args={[0.09, 0.07, 0.015]} /><meshLambertMaterial color={mob.type === 'skeleton' ? 0x222222 : 0xff2020} /></mesh>
                </>
              )}
            </group>
          )}
          {isCreeper && (
            <mesh position={[0, 1.52, -0.26]}>
              <boxGeometry args={[0.3, 0.2, 0.02]} />
              <meshLambertMaterial color={0x172017} />
            </mesh>
          )}
          {legPositions.slice(0, limbCount).map((position, index) => (
            <group key={index} ref={node => { limbsRef.current[index] = node; }} position={position}>
              <mesh
                castShadow
                receiveShadow
                position={[0, isSpider ? -0.08 : isAnimal ? -spec.h * 0.15 : isCreeper ? -0.15 : index < 4 ? -0.42 : -0.28, 0]}
              >
                <boxGeometry
                  args={isSpider ? [0.07, 0.4, 0.07] : isAnimal ? [0.16, spec.h * 0.35, 0.16] : isCreeper ? [0.2, 0.3, 0.2] : index < 4 ? [0.22, 0.8, 0.22] : [0.22, 0.56, 0.22]}
                  onUpdate={geometry => mapCuboidUV(
                    geometry,
                    isSpider || isCreeper ? [0, 0, 64, 64] : isAnimal ? [0, 16, 4, 12] : index < 4 ? limbUv : [44, 20, 4, 12],
                  )}
                />
                <meshLambertMaterial color={spec.color} map={texture} />
              </mesh>
            </group>
          ))}
        </>
      )}
      {mob.state === 'dead' && mob.deathTimer < 0.58 && mob.deathTimer > 0 && (
        <group position={[0, bodyY, 0]}>
          {Array.from({ length: 10 }, (_, index) => (
            <mesh key={index} position={[
              Math.sin(index * 2.4) * (0.12 + (0.58 - mob.deathTimer) * 0.7),
              (0.58 - mob.deathTimer) * (0.6 + (index % 3) * 0.24),
              Math.cos(index * 2.4) * (0.12 + (0.58 - mob.deathTimer) * 0.7),
            ]}>
              <boxGeometry args={[0.08, 0.08, 0.08]} />
              <meshBasicMaterial color="#f4f4f4" transparent opacity={mob.deathTimer / 0.58} />
            </mesh>
          ))}
        </group>
      )}
    </group>
  );
}

interface Props {
  playerPos: THREE.Vector3;
  playerMode: 'CREATIVE' | 'SURVIVAL';
  dayTimeRef: React.MutableRefObject<number>;
  authoritative: boolean;
  onPlayerDamage: (amount: number) => void;
  onDrop: (type: BlockType, position: THREE.Vector3, count: number) => void;
  onSync?: () => void;
}

export default function MobEngine({
  playerPos, playerMode, dayTimeRef, authoritative, onPlayerDamage, onDrop, onSync,
}: Props) {
  const spawnTimer = useRef(2);
  const syncTimer = useRef(0);
  const initialized = useRef(false);
  const mobIds = useRef('');
  const [renderedIds, setRenderedIds] = useState<number[]>([]);

  useEffect(() => {
    clearMobs();
    initialized.current = false;
  }, []);

  useFrame((_, frameDelta) => {
    const dt = Math.min(frameDelta, 0.05);
    const mobs = getMobs();
    const nextIds = mobs.map(mob => mob.id).join(',');
    if (mobIds.current !== nextIds) {
      mobIds.current = nextIds;
      setRenderedIds(mobs.map(mob => mob.id));
    }
    if (!authoritative) return;

    if (!initialized.current) {
      initialized.current = true;
      for (let i = 0; i < PASSIVE_COUNT; i++) {
        const angle = randomUnit(i + 1) * Math.PI * 2;
        const distance = 10 + randomUnit(i + 70) * 16;
        const x = playerPos.x + Math.cos(angle) * distance;
        const z = playerPos.z + Math.sin(angle) * distance;
        const ground = findGround(x, z, playerPos.y + 8);
        if (ground !== null) spawnMob((['cow', 'pig', 'sheep'] as const)[i % 3], x, ground, z);
      }
    }

    const night = dayTimeRef.current < 0.22 || dayTimeRef.current > 0.78;
    spawnTimer.current -= dt;
    const hostiles = mobs.filter(mob => mob.behavior === 'hostile' && mob.state !== 'dead').length;
    if (night && spawnTimer.current <= 0 && hostiles < MAX_HOSTILES) {
      spawnTimer.current = 5 + randomUnit(Date.now()) * 4;
      const angle = randomUnit(Date.now() * 0.7) * Math.PI * 2;
      const distance = 14 + randomUnit(Date.now() * 0.9) * 8;
      const x = playerPos.x + Math.cos(angle) * distance;
      const z = playerPos.z + Math.sin(angle) * distance;
      const ground = findGround(x, z, playerPos.y + 8);
      if (ground !== null) {
        const types: MobType[] = ['zombie', 'zombie', 'skeleton', 'creeper', 'spider', 'slime'];
        spawnMob(types[Math.floor(randomUnit(Date.now() * 1.1) * types.length)], x, ground, z);
      }
    }

    for (const mob of mobs) {
      const spec = MOB_SPECS[mob.type];
      mob.hitFlash = Math.max(0, mob.hitFlash - dt);
      mob.attackCooldown = Math.max(0, mob.attackCooldown - dt);
      mob.patrolTimer = Math.max(0, mob.patrolTimer - dt);
      mob.fleeTimer = Math.max(0, mob.fleeTimer - dt);
      if (mob.state === 'dead') {
        mob.deathTimer = Math.max(0, mob.deathTimer - dt);
        if (mob.deathTimer === 0 && !mob.dropEmitted) {
          mob.dropEmitted = true;
          for (const drop of getMobDrops(mob.type)) {
            onDrop(drop.type, new THREE.Vector3(mob.pos[0], mob.pos[1] + 0.5, mob.pos[2]), drop.count);
          }
        }
        continue;
      }

      const dx = playerPos.x - mob.pos[0];
      const dz = playerPos.z - mob.pos[2];
      const distance = Math.hypot(dx, dz);
      mob.stepTimer -= dt;
      let directionX = 0;
      let directionZ = 0;
      let speed = 0;
      if (mob.behavior === 'hostile' && playerMode === 'SURVIVAL' && distance <= spec.aggroRange) {
        mob.state = distance < spec.attackRange ? 'attack' : 'aggro';
        directionX = distance > 0 ? dx / distance : 0;
        directionZ = distance > 0 ? dz / distance : 0;
        speed = spec.speed;
        if (distance < spec.attackRange && mob.attackCooldown <= 0) {
          onPlayerDamage(spec.attackDamage);
          mob.attackCooldown = mob.type === 'creeper' ? 2.5 : mob.type === 'skeleton' ? 1.5 : 1;
        }
      } else if (mob.behavior === 'passive' && mob.fleeTimer > 0) {
        mob.state = 'flee';
        directionX = distance > 0 ? -dx / distance : Math.cos(mob.yaw);
        directionZ = distance > 0 ? -dz / distance : Math.sin(mob.yaw);
        speed = spec.speed * 1.8;
      } else {
        if (mob.state === 'aggro' || mob.state === 'attack' || mob.state === 'flee') mob.state = 'idle';
        if (mob.patrolTimer <= 0) {
          mob.yaw = randomUnit(Date.now() + mob.id * 31) * Math.PI * 2;
          mob.patrolDir = [Math.sin(mob.yaw), Math.cos(mob.yaw)];
          mob.patrolTimer = 2 + randomUnit(mob.id + Date.now() * 0.003) * 4;
        }
        directionX = mob.patrolDir[0];
        directionZ = mob.patrolDir[1];
        speed = spec.speed * 0.55;
        mob.state = 'patrol';
      }

      if (Math.hypot(directionX, directionZ) > 0.01) mob.yaw = Math.atan2(directionX, directionZ);
      if (speed > 0.25 && distance < 10 && mob.stepTimer <= 0) {
        playMobSound('step', mob.type, 0.035 * (1 - distance / 12));
        mob.stepTimer = 0.55 + randomUnit(mob.id + Date.now() * 0.001) * 0.3;
      }
      const nextX = mob.pos[0] + directionX * speed * dt + mob.vel[0] * dt;
      const nextZ = mob.pos[2] + directionZ * speed * dt + mob.vel[2] * dt;
      const footY = Math.floor(mob.pos[1] + 0.05);
      const nextGround = findGround(nextX, nextZ, mob.pos[1] + 1.5);
      const blocked = isSolid(worldManager.getBlock(Math.floor(nextX), footY, Math.floor(nextZ))) ||
        isSolid(worldManager.getBlock(Math.floor(nextX), footY + 1, Math.floor(nextZ)));
      const canStep = isSolid(worldManager.getBlock(Math.floor(nextX), footY, Math.floor(nextZ))) &&
        !isSolid(worldManager.getBlock(Math.floor(nextX), footY + 1, Math.floor(nextZ))) &&
        !isSolid(worldManager.getBlock(Math.floor(nextX), footY + 2, Math.floor(nextZ)));
      const safeGround = nextGround !== null && nextGround >= mob.pos[1] - 1.25 && nextGround <= mob.pos[1] + 1.25;
      if (!safeGround && mob.behavior === 'passive') {
        mob.patrolTimer = 0;
        mob.vel[0] *= 0.2;
        mob.vel[2] *= 0.2;
      } else if (blocked && !canStep) {
        mob.patrolTimer = 0;
        if (mob.vel[1] === 0 && !isSolid(worldManager.getBlock(Math.floor(nextX), footY + 2, Math.floor(nextZ)))) {
          mob.vel[1] = 6.5;
        }
      } else if (safeGround) {
        if (nextGround > mob.pos[1] + 0.15 && mob.vel[1] === 0) mob.vel[1] = 6.5;
        else {
          mob.pos[0] = nextX;
          mob.pos[2] = nextZ;
        }
      }

      mob.vel[1] = Math.max(-30, mob.vel[1] - GRAVITY * dt);
      mob.pos[1] += mob.vel[1] * dt;
      const ground = findGround(mob.pos[0], mob.pos[2], mob.pos[1] + 1);
      if (ground !== null && mob.pos[1] <= ground) {
        mob.pos[1] = ground;
        mob.vel[1] = mob.type === 'slime' && mob.behavior === 'hostile' ? 3.5 : 0;
      }
      mob.vel[0] *= Math.max(0, 1 - dt * 5);
      mob.vel[2] *= Math.max(0, 1 - dt * 5);
    }

    cleanDeadMobs();
    syncTimer.current += dt;
    if (syncTimer.current >= 0.12) {
      syncTimer.current = 0;
      onSync?.();
    }
  });

  const visibleMobs = getMobs().filter(mob => renderedIds.includes(mob.id));
  return (
    <>
      {visibleMobs.map(mob => <MobModel key={mob.id} mob={mob} />)}
    </>
  );
}

export { applyMobSnapshot, createMobSnapshot };
