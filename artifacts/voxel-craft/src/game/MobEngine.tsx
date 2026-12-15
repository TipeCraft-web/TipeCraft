import { useEffect, useRef, useState } from 'react';
import { useFrame } from '@react-three/fiber';
import * as THREE from 'three';
import { BlockType, isSolid, isWaterBlock, isLavaBlock } from './blocks';
import {
  applyMobSnapshot, cleanDeadMobs, clearMobs, createMobSnapshot, getLivingAnimalCount, getMobDrops,
  getMobs, getProjectiles, MAX_PROJECTILES, MOB_SPECS, spawnArrow, spawnMob,
  type MobSpec, type MobState, type MobType,
} from './mobSystem';
import { getMobTexture } from './mobTextures';
import { MOB_MODELS, mapBoxUV, type Vec3 } from './mobModels';
import { worldManager, WORLD_MIN_Y } from './worldGen';
import { playMobSound } from './mobAudio';

const GRAVITY = 18;
const ARROW_G = 12;
const MAX_HOSTILES = 20;
const PASSIVE_COUNT = 12;
const ZERO: Vec3 = [0, 0, 0];

// Hostile types that burn in daylight (remove a type to make it sun-proof) and damage per second.
const BURNS_IN_DAYLIGHT = new Set<MobType>(['zombie', 'skeleton', 'creeper', 'spider', 'slime']);
const BURN_DPS = 2;

function skyExposed(mob: MobState, spec: MobSpec): boolean {
  const x = Math.floor(mob.pos[0]);
  const z = Math.floor(mob.pos[2]);
  const y0 = Math.floor(mob.pos[1] + spec.h) + 1;
  for (let y = y0; y < y0 + 64; y++) {
    if (isSolid(worldManager.getBlock(x, y, z))) return false;
  }
  return true;
}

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

// Light-emitting blocks (name -> light level). Names that don't exist in your BlockType are ignored.
const EMITTER_LEVELS: Record<string, number> = {
  TORCH: 14, WALL_TORCH: 14, GLOWSTONE: 15, LAVA: 15, SEA_LANTERN: 15, LANTERN: 15,
  JACK_O_LANTERN: 15, REDSTONE_LAMP: 15, FIRE: 15, SHROOMLIGHT: 15,
};
const EMITTERS = new Map<number, number>();
for (const [name, level] of Object.entries(EMITTER_LEVELS)) {
  const id = (BlockType as unknown as Record<string, number | undefined>)[name];
  if (typeof id === 'number') EMITTERS.set(id, level);
}

/** True if block light at this cell is 0 (light drops by 1 per block of distance). */
function isDarkSpot(x: number, y: number, z: number): boolean {
  if (EMITTERS.size === 0) return true;
  const bx = Math.floor(x);
  const by = Math.floor(y);
  const bz = Math.floor(z);
  const R = 14;
  for (let dx = -R; dx <= R; dx++) {
    for (let dy = -R; dy <= R; dy++) {
      const dxy = Math.abs(dx) + Math.abs(dy);
      if (dxy >= R) continue;
      for (let dz = -R; dz <= R; dz++) {
        const d = dxy + Math.abs(dz);
        if (d >= R) continue;
        const level = EMITTERS.get(worldManager.getBlock(bx + dx, by + dy, bz + dz));
        if (level !== undefined && level - d > 0) return false;
      }
    }
  }
  return true;
}

function turnToward(current: number, target: number, maxStep: number): number {
  let diff = (target - current) % (Math.PI * 2);
  if (diff > Math.PI) diff -= Math.PI * 2;
  else if (diff < -Math.PI) diff += Math.PI * 2;
  return current + Math.max(-maxStep, Math.min(maxStep, diff));
}

// ---------------------------------------------------------------------------
// Rendering
// ---------------------------------------------------------------------------

function MobModel({ mob, playerPos }: { mob: MobState; playerPos: THREE.Vector3 }) {
  const rootRef = useRef<THREE.Group>(null);
  const partRefs = useRef<(THREE.Group | null)[]>([]);
  const materials = useRef<THREE.MeshLambertMaterial[]>([]);
  const anim = useRef({ phase: 0, time: 0, speed: 0, lastX: mob.pos[0], lastZ: mob.pos[2], head: 0, flash: -1 });
  const flameRef = useRef<THREE.Group>(null);
  const flameMeshes = useRef<(THREE.Mesh | null)[]>([]);
  const model = MOB_MODELS[mob.type];
  const texture = getMobTexture(mob.type);
  const spec = MOB_SPECS[mob.type];

  useFrame((_, delta) => {
    const root = rootRef.current;
    if (!root) return;
    const a = anim.current;
    const dt = Math.max(delta, 1e-4);
    a.time += delta;

    // Model front is -z, movement yaw points along +z -> rotate by PI.
    root.position.set(mob.pos[0], mob.pos[1], mob.pos[2]);
    root.rotation.y = mob.yaw + Math.PI;

    if (mob.state === 'dead') {
      const progress = THREE.MathUtils.clamp(1 - mob.deathTimer / 0.7, 0, 1);
      root.rotation.z = -progress * Math.PI / 2;
      root.scale.setScalar(Math.max(0.5, 1 - progress * 0.22));
    } else {
      root.rotation.z = 0;
      if (mob.type === 'creeper' && mob.fuse > 0) {
        const k = Math.min(1, mob.fuse / 1.5);
        const s = 1 + k * 0.3 + Math.sin(mob.fuse * 35) * 0.03 * k;
        root.scale.set(s, 1 + k * 0.12, s);
      } else if (mob.type === 'slime') {
        const sy = THREE.MathUtils.clamp(1 + mob.vel[1] * 0.035, 0.75, 1.35);
        const sxz = 1 / Math.sqrt(sy);
        root.scale.set(sxz, sy, sxz);
      } else {
        root.scale.set(1, 1, 1);
      }
    }

    // Walk cycle driven by real movement (mob.vel only holds knockback).
    const moved = Math.hypot(mob.pos[0] - a.lastX, mob.pos[2] - a.lastZ) / dt;
    a.lastX = mob.pos[0];
    a.lastZ = mob.pos[2];
    a.speed += (Math.min(moved, 6) - a.speed) * Math.min(1, delta * 8);
    if (a.speed > 0.15 && mob.state !== 'dead') a.phase += delta * (4 + a.speed * 3.2);
    const amp = Math.min(0.85, a.speed * 0.45);
    const swing = Math.sin(a.phase) * amp;

    // Head tracking
    const dx = playerPos.x - mob.pos[0];
    const dz = playerPos.z - mob.pos[2];
    const dist = Math.hypot(dx, dz);
    const aiming = mob.state === 'aggro' || mob.state === 'attack';
    let rel = 0;
    if (mob.state !== 'dead' && dist > 0.1 && (aiming || dist < 7)) {
      rel = Math.atan2(dx, dz) - mob.yaw;
      rel = THREE.MathUtils.clamp(Math.atan2(Math.sin(rel), Math.cos(rel)), -1, 1);
    }
    a.head += (rel - a.head) * Math.min(1, delta * 6);

    model.parts.forEach((part, i) => {
      const group = partRefs.current[i];
      if (!group) return;
      const r = part.rot ?? ZERO;
      let rx = r[0];
      let ry = r[1];
      let rz = r[2];
      const sign = part.sign ?? 1;
      switch (part.kind) {
        case 'head':
          ry += a.head;
          break;
        case 'leg':
          rx += sign * swing;
          break;
        case 'arm':
          if (aiming && mob.type === 'zombie') {
            rx = 1.5 + (mob.state === 'attack' ? Math.sin(a.time * 14 + sign * 1.5) * 0.3 : Math.sin(a.time * 2 + sign) * 0.05);
          } else if (aiming && mob.type === 'skeleton') {
            rx = 1.45;
          } else {
            rx += sign * swing;
          }
          break;
        case 'bow':
          group.visible = aiming;
          rx = 1.45;
          break;
        case 'spider': {
          const ph = a.phase + (part.idx ?? 0) * 1.9 + (sign < 0 ? Math.PI : 0);
          ry += sign * Math.sin(ph) * amp * 0.45;
          rz += sign * Math.max(0, Math.cos(ph)) * Math.min(0.5, amp * 0.5);
          break;
        }
        default:
          break;
      }
      group.rotation.set(rx, ry, rz);
    });

    // Flames while burning
    const flames = flameRef.current;
    if (flames) {
      const on = mob.burning && mob.state !== 'dead';
      flames.visible = on;
      if (on) {
        flameMeshes.current.forEach((flame, i) => {
          if (!flame) return;
          const t = (a.time * 1.6 + i * 0.37) % 1;
          const ang = i * 2.4 + a.time * 2;
          flame.position.set(
            Math.sin(ang) * spec.hw * 0.9,
            0.1 + t * spec.h,
            Math.cos(ang) * Math.min(spec.hw, spec.depth) * 0.9,
          );
          flame.scale.setScalar(1 - t * 0.7);
        });
      }
    }

    // Hit flash (red) and creeper fuse flash (white) via emissive
    const hit = mob.hitFlash > 0 ? 1 : 0;
    const fz = mob.fuse > 0 && Math.floor(mob.fuse * 10) % 2 === 0 ? 1 : 0;
    const key = hit * 2 + fz;
    if (key !== a.flash) {
      a.flash = key;
      if (materials.current.length === 0) {
        root.traverse(object => {
          if (object instanceof THREE.Mesh && object.material instanceof THREE.MeshLambertMaterial) {
            materials.current.push(object.material);
          }
        });
      }
      const er = hit * 0.55 + fz * 0.6;
      const eg = hit * 0.05 + fz * 0.6;
      const eb = hit * 0.05 + fz * 0.6;
      for (const material of materials.current) material.emissive.setRGB(er, eg, eb);
    }
  });

  const bodyY = spec.h * 0.55;

  return (
    <group ref={rootRef}>
      <group scale={model.scale}>
        {model.parts.map((part, index) => (
          <group
            key={index}
            ref={node => { partRefs.current[index] = node; }}
            position={part.pivot}
            rotation={part.rot ?? ZERO}
          >
            <mesh
              castShadow={!part.glass}
              receiveShadow
              position={part.off ?? ZERO}
              renderOrder={part.glass ? 2 : 0}
            >
              <boxGeometry args={part.size} onUpdate={geometry => mapBoxUV(geometry, part.uv, part.uvSize ?? part.size)} />
              <meshLambertMaterial map={texture} transparent={!!part.glass} depthWrite={!part.glass} />
            </mesh>
          </group>
        ))}
      </group>
      <group ref={flameRef} visible={false}>
        {Array.from({ length: 8 }, (_, i) => (
          <mesh key={i} ref={node => { flameMeshes.current[i] = node; }}>
            <boxGeometry args={[0.16, 0.16, 0.16]} />
            <meshBasicMaterial color={i % 2 === 0 ? '#ff8a1a' : '#ffd23a'} />
          </mesh>
        ))}
      </group>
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

function Arrows() {
  const refs = useRef<(THREE.Group | null)[]>([]);
  useFrame(() => {
    const list = getProjectiles();
    for (let i = 0; i < MAX_PROJECTILES; i++) {
      const group = refs.current[i];
      if (!group) continue;
      const arrow = list[i];
      group.visible = !!arrow;
      if (!arrow) continue;
      group.position.set(arrow.pos[0], arrow.pos[1], arrow.pos[2]);
      group.lookAt(arrow.pos[0] + arrow.vel[0], arrow.pos[1] + arrow.vel[1], arrow.pos[2] + arrow.vel[2]);
    }
  });
  return (
    <>
      {Array.from({ length: MAX_PROJECTILES }, (_, i) => (
        <group key={i} ref={node => { refs.current[i] = node; }} visible={false}>
          <mesh position={[0, 0, -0.1]}>
            <boxGeometry args={[0.04, 0.04, 0.7]} />
            <meshLambertMaterial color={0x8b6b3d} />
          </mesh>
          <mesh position={[0, 0, 0.28]}>
            <boxGeometry args={[0.07, 0.07, 0.1]} />
            <meshLambertMaterial color={0x999999} />
          </mesh>
          <mesh position={[0, 0, -0.42]}>
            <boxGeometry args={[0.1, 0.1, 0.06]} />
            <meshLambertMaterial color={0xeeeeee} />
          </mesh>
        </group>
      ))}
    </>
  );
}

// ---------------------------------------------------------------------------
// AI
// ---------------------------------------------------------------------------

interface Ctx {
  dt: number;
  player: THREE.Vector3;
  survival: boolean;
  night: boolean;
  sunUp: boolean;
  raining: boolean;
  mobs: MobState[];
  damagePlayer: (amount: number) => void;
  explode: (position: THREE.Vector3, radius: number) => void;
}

function clearLine(ax: number, ay: number, az: number, bx: number, by: number, bz: number): boolean {
  const dx = bx - ax;
  const dy = by - ay;
  const dz = bz - az;
  const steps = Math.max(1, Math.ceil(Math.hypot(dx, dy, dz) / 0.6));
  for (let i = 1; i < steps; i++) {
    const t = i / steps;
    if (isSolid(worldManager.getBlock(Math.floor(ax + dx * t), Math.floor(ay + dy * t), Math.floor(az + dz * t)))) return false;
  }
  return true;
}

function canSee(mob: MobState, spec: MobSpec, p: THREE.Vector3): boolean {
  const ey = mob.pos[1] + spec.h * 0.85;
  return clearLine(mob.pos[0], ey, mob.pos[2], p.x, p.y + 0.5, p.z) ||
    clearLine(mob.pos[0], ey, mob.pos[2], p.x, p.y - 0.5, p.z);
}

function tickTimers(mob: MobState, dt: number): void {
  mob.hitFlash = Math.max(0, mob.hitFlash - dt);
  mob.attackCooldown = Math.max(0, mob.attackCooldown - dt);
  mob.patrolTimer = Math.max(0, mob.patrolTimer - dt);
  mob.fleeTimer = Math.max(0, mob.fleeTimer - dt);
  mob.strafeTimer = Math.max(0, mob.strafeTimer - dt);
  mob.hopTimer = Math.max(0, mob.hopTimer - dt);
  mob.memTimer = Math.max(0, mob.memTimer - dt);
}

/** Idle/patrol cycle. Animals drift back towards their herd. Returns [dirX, dirZ, speed]. */
function wander(mob: MobState, spec: MobSpec, mobs: MobState[] | null): [number, number, number] {
  if (mob.state !== 'idle' && mob.state !== 'patrol') mob.patrolTimer = 0;
  if (mob.patrolTimer <= 0) {
    mob.patrolTimer = 2 + Math.random() * 4;
    if (Math.random() < 0.4) {
      mob.state = 'idle';
      mob.patrolDir = [0, 0];
    } else {
      let angle = Math.random() * Math.PI * 2;
      if (mobs) {
        let best: MobState | null = null;
        let bestDist = Infinity;
        for (const other of mobs) {
          if (other === mob || other.type !== mob.type || other.state === 'dead') continue;
          const d = Math.hypot(other.pos[0] - mob.pos[0], other.pos[2] - mob.pos[2]);
          if (d < bestDist) { bestDist = d; best = other; }
        }
        if (best && bestDist > 8 && bestDist < 32 && Math.random() < 0.7) {
          angle = Math.atan2(best.pos[0] - mob.pos[0], best.pos[2] - mob.pos[2]) + (Math.random() - 0.5);
        }
      }
      mob.patrolDir = [Math.sin(angle), Math.cos(angle)];
      mob.state = 'patrol';
    }
  }
  if (mob.state === 'idle') return [0, 0, 0];
  return [mob.patrolDir[0], mob.patrolDir[1], spec.speed * 0.55];
}

/** Tries to move; returns false if blocked by a wall, a ledge or a too-high step. */
function moveMob(mob: MobState, dirX: number, dirZ: number, speed: number, dt: number, maxDrop: number): boolean {
  const nextX = mob.pos[0] + dirX * speed * dt + mob.vel[0] * dt;
  const nextZ = mob.pos[2] + dirZ * speed * dt + mob.vel[2] * dt;
  const bx = Math.floor(nextX);
  const bz = Math.floor(nextZ);
  const footY = Math.floor(mob.pos[1] + 0.05);
  const feet = isSolid(worldManager.getBlock(bx, footY, bz));
  const head = isSolid(worldManager.getBlock(bx, footY + 1, bz));
  const top = isSolid(worldManager.getBlock(bx, footY + 2, bz));
  const ground = findGround(nextX, nextZ, mob.pos[1] + 1.5);
  const nextGround = ground ?? -Infinity;
  const safe = ground !== null && nextGround >= mob.pos[1] - maxDrop && nextGround <= mob.pos[1] + 1.25;
  if (!safe || head || (feet && top)) {
    mob.vel[0] *= 0.2;
    mob.vel[2] *= 0.2;
    return false;
  }
  if (nextGround > mob.pos[1] + 0.15 && mob.onGround) {
    mob.vel[1] = 6.5;
    return true;
  }
  mob.pos[0] = nextX;
  mob.pos[2] = nextZ;
  return true;
}

function shootArrow(mob: MobState, spec: MobSpec, player: THREE.Vector3): void {
  const ex = mob.pos[0];
  const ey = mob.pos[1] + spec.h * 0.8;
  const ez = mob.pos[2];
  const ddx = player.x - ex;
  const ddz = player.z - ez;
  const hd = Math.hypot(ddx, ddz) || 1;
  const speed = 20;
  const t = hd / speed;
  // Ballistic aim with a bit of spread so a moving player can dodge.
  const vy = (player.y + 0.4 - ey + 0.5 * ARROW_G * t * t) / t;
  spawnArrow([ex, ey, ez], [
    (ddx / hd) * speed + (Math.random() - 0.5) * 1.2,
    vy + (Math.random() - 0.5) * 0.6,
    (ddz / hd) * speed + (Math.random() - 0.5) * 1.2,
  ]);
  playMobSound('hit', 'skeleton', 0.05);
}

function explodeCreeper(mob: MobState, spec: MobSpec, dist: number, dy: number, c: Ctx): void {
  const reach = 5;
  const d = Math.hypot(dist, dy * 0.5);
  if (c.survival && d < reach) c.damagePlayer(Math.max(1, Math.round(spec.attackDamage * (1 - d / reach))));
  c.explode(new THREE.Vector3(mob.pos[0], mob.pos[1] + 0.8, mob.pos[2]), 3);
  playMobSound('death', 'creeper', 0.4);
  mob.health = 0;
  mob.fuse = 0;
  mob.state = 'dead';
  mob.deathTimer = 0;
  mob.dropEmitted = true;
}

function updateMob(mob: MobState, c: Ctx): void {
  const spec = MOB_SPECS[mob.type];
  const { dt, player } = c;
  const dx = player.x - mob.pos[0];
  const dz = player.z - mob.pos[2];
  const dy = player.y - mob.pos[1];
  const dist = Math.hypot(dx, dz);
  const hostile = mob.behavior === 'hostile';

  // Despawn: fell out of the world, too far away, or hostile left over after the night.
  if (mob.pos[1] < WORLD_MIN_Y - 8 ||
      (hostile && (dist > 56 || (!c.night && !BURNS_IN_DAYLIGHT.has(mob.type) && dist > 14 && mob.memTimer <= 0 && Math.random() < dt * 0.25)))) {
    mob.state = 'dead';
    mob.deathTimer = 0;
    mob.dropEmitted = true;
    return;
  }

  // Ertrinken: Kopf unter Wasser → Luft läuft ab, danach 2 Schaden pro Sekunde. Lava verbrennt.
  {
    const bx = Math.floor(mob.pos[0]), bz = Math.floor(mob.pos[2]);
    const headUnder = isWaterBlock(worldManager.getBlock(bx, Math.floor(mob.pos[1] + spec.h * 0.9), bz));
    const inLava = isLavaBlock(worldManager.getBlock(bx, Math.floor(mob.pos[1] + 0.3), bz));
    let envDamage = 0;
    if (headUnder) {
      mob.air -= dt;
      if (mob.air <= 0) {
        mob.envTimer -= dt;
        if (mob.envTimer <= 0) { mob.envTimer = 1; envDamage = 2; }
      }
    } else {
      mob.air = Math.min(12, mob.air + dt * 4);
    }
    if (inLava) {
      mob.burning = true;
      mob.envTimer -= dt;
      if (mob.envTimer <= 0) { mob.envTimer = 0.5; envDamage = Math.max(envDamage, 4); }
    }
    if (envDamage > 0) {
      mob.health -= envDamage;
      mob.hitFlash = 0.25;
      playMobSound('hit', mob.type, 0.1);
      if (mob.health <= 0) {
        mob.health = 0;
        mob.burning = false;
        mob.fuse = 0;
        mob.state = 'dead';
        mob.deathTimer = 0.7;
        playMobSound('death', mob.type, 0.1);
        return;
      }
    }
  }

  // Daylight: exposed hostiles catch fire and take damage until they die; water or shade puts it out.
  if (hostile && BURNS_IN_DAYLIGHT.has(mob.type)) {
    mob.skyTimer -= dt;
    if (mob.skyTimer <= 0) {
      mob.skyTimer = 0.25;
      const wet = isWaterBlock(worldManager.getBlock(Math.floor(mob.pos[0]), Math.floor(mob.pos[1] + 0.3), Math.floor(mob.pos[2])));
      mob.burning = c.sunUp && !c.raining && !wet && skyExposed(mob, spec);
      if (mob.burning) mob.hitFlash = Math.max(mob.hitFlash, 0.12);
    }
    if (mob.burning) {
      mob.health -= BURN_DPS * dt;
      if (mob.health <= 0) {
        mob.health = 0;
        mob.burning = false;
        mob.fuse = 0;
        mob.state = 'dead';
        mob.deathTimer = 0.7;
        playMobSound('death', mob.type, 0.1);
        return;
      }
    }
  }

  let dirX = 0;
  let dirZ = 0;
  let speed = 0;
  let faceX = 0;
  let faceZ = 0;
  let chasing = false;

  if (hostile) {
    // Line of sight is re-evaluated a few times per second only.
    mob.losTimer -= dt;
    if (mob.losTimer <= 0) {
      mob.losTimer = 0.2 + Math.random() * 0.1;
      mob.hasLos = c.survival && dist <= spec.aggroRange * 1.5 && canSee(mob, spec, player);
    }
    const engaged = mob.state === 'aggro' || mob.state === 'attack';
    const range = engaged ? spec.aggroRange * 1.5 : spec.aggroRange;
    const sees = c.survival && dist <= range && (mob.hasLos || dist < 4);
    if (c.survival && mob.hitFlash > 0.15) { mob.memTimer = 8; mob.target = [player.x, player.z]; }
    if (sees) { mob.memTimer = 5; mob.target = [player.x, player.z]; }

    if (sees || (c.survival && mob.memTimer > 0)) {
      const tx = mob.target[0] - mob.pos[0];
      const tz = mob.target[1] - mob.pos[2];
      const td = Math.hypot(tx, tz) || 1e-6;
      const ux = tx / td;
      const uz = tz / td;
      if (!sees && td < 1.2) mob.memTimer = 0;
      chasing = true;
      mob.state = 'aggro';
      dirX = ux;
      dirZ = uz;
      faceX = ux;
      faceZ = uz;
      speed = spec.speed;

      const melee = () => {
        if (sees && dist < spec.attackRange && Math.abs(dy) < 2.3) {
          mob.state = 'attack';
          speed *= 0.3;
          if (mob.attackCooldown <= 0) {
            c.damagePlayer(spec.attackDamage);
            mob.attackCooldown = 1;
          }
        }
      };

      switch (mob.type) {
        case 'skeleton': {
          // Keeps its distance, circles the player and shoots.
          if (sees) {
            if (mob.strafeTimer <= 0) {
              mob.strafeDir = Math.random() < 0.5 ? 1 : -1;
              mob.strafeTimer = 1.5 + Math.random() * 2;
            }
            const sx = -uz * mob.strafeDir;
            const sz = ux * mob.strafeDir;
            if (dist < 5) {
              dirX = -ux * 0.9 + sx * 0.4;
              dirZ = -uz * 0.9 + sz * 0.4;
            } else if (dist <= 11) {
              dirX = sx;
              dirZ = sz;
              speed = spec.speed * 0.6;
            }
            if (mob.hasLos && dist <= spec.attackRange && mob.attackCooldown <= 0) {
              shootArrow(mob, spec, player);
              mob.attackCooldown = 1.6 + Math.random() * 0.8;
            }
            mob.state = mob.attackCooldown < 0.5 ? 'attack' : 'aggro';
          }
          break;
        }
        case 'creeper': {
          const ignite = sees && dist < 3.2;
          if (ignite || (mob.fuse > 0 && sees && dist < 6.5)) {
            if (mob.fuse === 0) playMobSound('hit', 'creeper', 0.12);
            mob.fuse += dt;
            speed = ignite ? 0 : spec.speed * 0.5;
            mob.state = 'attack';
            if (mob.fuse >= 1.5) {
              explodeCreeper(mob, spec, dist, dy, c);
              return;
            }
          } else {
            mob.fuse = Math.max(0, mob.fuse - dt * 1.5);
          }
          break;
        }
        case 'slime': {
          // Slimes only move in hops.
          speed = 0;
          if (mob.onGround && mob.hopTimer <= 0) {
            mob.vel[1] = 6.2;
            mob.vel[0] = ux * 3.4;
            mob.vel[2] = uz * 3.4;
            mob.hopTimer = 0.5 + Math.random() * 0.5;
          }
          melee();
          break;
        }
        case 'spider': {
          // Pounces from a few blocks away.
          if (sees && mob.onGround && mob.hopTimer <= 0 && dist > 2.5 && dist < 6) {
            mob.vel[0] = ux * 18;
            mob.vel[2] = uz * 18;
            mob.vel[1] = 5.5;
            mob.hopTimer = 2.5 + Math.random() * 1.5;
          }
          melee();
          break;
        }
        default:
          melee();
          break;
      }

      // Stuck behind an obstacle: sidestep for a moment.
      if (mob.strafeTimer > 0 && mob.type !== 'skeleton' && mob.type !== 'slime') {
        dirX = ux * 0.35 - uz * mob.strafeDir * 0.9;
        dirZ = uz * 0.35 + ux * mob.strafeDir * 0.9;
      }
    } else {
      if (mob.fuse > 0) mob.fuse = Math.max(0, mob.fuse - dt * 1.5);
      const w = wander(mob, spec, null);
      dirX = w[0];
      dirZ = w[1];
      speed = w[2];
      faceX = dirX;
      faceZ = dirZ;
      if (mob.type === 'slime') {
        if (speed > 0 && mob.onGround && mob.hopTimer <= 0) {
          mob.vel[1] = 6;
          mob.vel[0] = dirX * 2.6;
          mob.vel[2] = dirZ * 2.6;
          mob.hopTimer = 1.5 + Math.random() * 1.5;
        }
        speed = 0;
      }
    }
  } else if (mob.fleeTimer > 0) {
    // Panicking animal: runs away from the player and zigzags.
    mob.state = 'flee';
    if (mob.strafeTimer <= 0) {
      mob.strafeDir = Math.random() < 0.5 ? 1 : -1;
      mob.strafeTimer = 0.5 + Math.random() * 0.6;
    }
    const ax = dist > 0.1 ? -dx / dist : Math.cos(mob.yaw);
    const az = dist > 0.1 ? -dz / dist : Math.sin(mob.yaw);
    dirX = ax - az * mob.strafeDir * 0.5;
    dirZ = az + ax * mob.strafeDir * 0.5;
    faceX = dirX;
    faceZ = dirZ;
    speed = spec.speed * 1.8;
  } else {
    const w = wander(mob, spec, c.mobs);
    dirX = w[0];
    dirZ = w[1];
    speed = w[2];
    faceX = dirX;
    faceZ = dirZ;
  }

  // Keep a little distance to other mobs.
  if (speed > 0) {
    for (const other of c.mobs) {
      if (other === mob || other.state === 'dead') continue;
      const sx = mob.pos[0] - other.pos[0];
      const sz = mob.pos[2] - other.pos[2];
      const sd = Math.hypot(sx, sz);
      if (sd > 0.001 && sd < 0.9) {
        const push = (0.9 - sd) / 0.9;
        dirX += (sx / sd) * push * 1.2;
        dirZ += (sz / sd) * push * 1.2;
      }
    }
    const len = Math.hypot(dirX, dirZ);
    if (len > 1) { dirX /= len; dirZ /= len; }
  }

  if (Math.hypot(faceX, faceZ) > 0.01) mob.yaw = turnToward(mob.yaw, Math.atan2(faceX, faceZ), 9 * dt);

  mob.stepTimer -= dt;
  const distance = Math.hypot(dx, dz);
  if (speed > 0.25 && distance < 10 && mob.stepTimer <= 0) {
    playMobSound('step', mob.type, 0.035 * (1 - distance / 12));
    mob.stepTimer = 0.55 + randomUnit(mob.id + Date.now() * 0.001) * 0.3;
  }

  if (speed > 0 || Math.abs(mob.vel[0]) + Math.abs(mob.vel[2]) > 0.05) {
    const moved = moveMob(mob, dirX, dirZ, speed, dt, hostile ? 3.5 : 1.25);
    if (!moved && chasing && speed > 0) {
      mob.stuckTimer += dt;
      if (mob.stuckTimer > 0.45) {
        mob.strafeDir = Math.random() < 0.5 ? 1 : -1;
        mob.strafeTimer = 1;
        mob.stuckTimer = 0;
      }
    } else {
      mob.stuckTimer = Math.max(0, mob.stuckTimer - dt * 2);
    }
    if (!moved && mob.state === 'patrol') mob.patrolTimer = 0;
  }

  // Gravity / ground
  mob.vel[1] = Math.max(-30, mob.vel[1] - GRAVITY * dt);
  mob.pos[1] += mob.vel[1] * dt;
  const ground = findGround(mob.pos[0], mob.pos[2], mob.pos[1] + 1);
  mob.onGround = false;
  if (ground !== null && mob.pos[1] <= ground) {
    mob.pos[1] = ground;
    mob.vel[1] = 0;
    mob.onGround = true;
  }
  const friction = mob.type === 'slime' ? (mob.onGround ? 20 : 0) : 5;
  mob.vel[0] *= Math.max(0, 1 - dt * friction);
  mob.vel[2] *= Math.max(0, 1 - dt * friction);
}

// ---------------------------------------------------------------------------
// Engine
// ---------------------------------------------------------------------------

interface Props {
  playerPos: THREE.Vector3;
  playerMode: 'CREATIVE' | 'SURVIVAL';
  dayTimeRef: React.MutableRefObject<number>;
  authoritative: boolean;
  onPlayerDamage: (amount: number) => void;
  onDrop: (type: BlockType, position: THREE.Vector3, count: number) => void;
  onSync?: () => void;
  /** Optional: called when a creeper explodes, e.g. to remove blocks or play an effect. */
  onExplosion?: (position: THREE.Vector3, radius: number) => void;
}

export default function MobEngine({
  playerPos, playerMode, dayTimeRef, authoritative, onPlayerDamage, onDrop, onSync, onExplosion,
}: Props) {
  const spawnTimer = useRef(2);
  const animalTimer = useRef(20);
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

    // Hostile spawns at night; zombies sometimes come in small packs.
    spawnTimer.current -= dt;
    const hostiles = mobs.filter(mob => mob.behavior === 'hostile' && mob.state !== 'dead').length;
    if (night && spawnTimer.current <= 0 && hostiles < MAX_HOSTILES) {
      spawnTimer.current = 0.3; // quick retry if the spot is lit
      const angle = Math.random() * Math.PI * 2;
      const distance = 16 + Math.random() * 10;
      const x = playerPos.x + Math.cos(angle) * distance;
      const z = playerPos.z + Math.sin(angle) * distance;
      const types: MobType[] = ['zombie', 'zombie', 'skeleton', 'creeper', 'spider', 'slime'];
      const type = types[Math.floor(Math.random() * types.length)];
      const count = type === 'zombie' && Math.random() < 0.5 ? 2 + Math.floor(Math.random() * 2) : 1;
      let spawned = false;
      for (let i = 0; i < count; i++) {
        const sx = x + (Math.random() - 0.5) * 3;
        const sz = z + (Math.random() - 0.5) * 3;
        const ground = findGround(sx, sz, playerPos.y + 8);
        if (ground !== null && isDarkSpot(sx, ground, sz)) {
          spawnMob(type, sx, ground, sz);
          spawned = true;
        }
      }
      if (spawned) spawnTimer.current = 4 + Math.random() * 4;
    }

    // Replenish animals slowly.
    animalTimer.current -= dt;
    if (animalTimer.current <= 0) {
      animalTimer.current = 20;
      if (getLivingAnimalCount() < PASSIVE_COUNT) {
        const angle = Math.random() * Math.PI * 2;
        const distance = 22 + Math.random() * 12;
        const x = playerPos.x + Math.cos(angle) * distance;
        const z = playerPos.z + Math.sin(angle) * distance;
        const ground = findGround(x, z, playerPos.y + 8);
        if (ground !== null) spawnMob((['cow', 'pig', 'sheep'] as const)[Math.floor(Math.random() * 3)], x, ground, z);
      }
    }

    const survival = playerMode === 'SURVIVAL';
    const sunUp = dayTimeRef.current > 0.28 && dayTimeRef.current < 0.72;
    const raining = (window as unknown as { __getWeather?: () => string }).__getWeather?.() === 'rain';

    // Arrows
    const arrows = getProjectiles();
    for (let i = arrows.length - 1; i >= 0; i--) {
      const arrow = arrows[i];
      let remove = false;
      for (let s = 0; s < 2 && !remove; s++) {
        const h = dt / 2;
        arrow.vel[1] -= ARROW_G * h;
        arrow.pos[0] += arrow.vel[0] * h;
        arrow.pos[1] += arrow.vel[1] * h;
        arrow.pos[2] += arrow.vel[2] * h;
        if (isSolid(worldManager.getBlock(Math.floor(arrow.pos[0]), Math.floor(arrow.pos[1]), Math.floor(arrow.pos[2])))) {
          remove = true;
        } else if (survival &&
          Math.hypot(arrow.pos[0] - playerPos.x, arrow.pos[2] - playerPos.z) < 0.6 &&
          Math.abs(arrow.pos[1] - playerPos.y) < 1.5) {
          onPlayerDamage(MOB_SPECS.skeleton.attackDamage);
          remove = true;
        }
      }
      arrow.life -= dt;
      if (remove || arrow.life <= 0) arrows.splice(i, 1);
    }

    const ctx: Ctx = {
      dt,
      player: playerPos,
      survival,
      night,
      sunUp,
      raining,
      mobs,
      damagePlayer: onPlayerDamage,
      explode: (position, radius) => onExplosion?.(position, radius),
    };

    for (const mob of mobs) {
      tickTimers(mob, dt);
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
      updateMob(mob, ctx);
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
      {visibleMobs.map(mob => <MobModel key={mob.id} mob={mob} playerPos={playerPos} />)}
      <Arrows />
    </>
  );
}

export { applyMobSnapshot, createMobSnapshot };
