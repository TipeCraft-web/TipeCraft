import { BlockType, isWaterBlock } from './blocks';
import { playMobSound } from './mobAudio';
import { SEA_LEVEL, worldManager } from './worldGen';

export type MobType = 'zombie' | 'skeleton' | 'spider' | 'creeper' | 'slime' | 'cow' | 'pig' | 'sheep';
export type MobBehavior = 'passive' | 'hostile';

export interface MobState {
  id: number;
  type: MobType;
  behavior: MobBehavior;
  pos: [number, number, number];
  vel: [number, number, number];
  yaw: number;
  health: number;
  maxHealth: number;
  state: 'idle' | 'patrol' | 'aggro' | 'attack' | 'flee' | 'dead';
  deathTimer: number;
  hitFlash: number;
  attackCooldown: number;
  patrolTimer: number;
  patrolDir: [number, number];
  fleeTimer: number;
  stepTimer: number;
  dropEmitted: boolean;
  /** Creeper fuse in seconds (0 = not lit). */
  fuse: number;
  onGround: boolean;
  strafeDir: 1 | -1;
  strafeTimer: number;
  stuckTimer: number;
  /** Seconds the mob still remembers the player's last known position. */
  memTimer: number;
  /** Last known player position (x, z). */
  target: [number, number];
  hopTimer: number;
  losTimer: number;
  hasLos: boolean;
  /** Remaining burn time in seconds (0 = not burning). */
  burnTimer: number;
  /** Internal timer for periodic fire damage. */
  burnTickTimer: number;
}

export interface MobSpec {
  h: number;
  hw: number;
  depth: number;
  speed: number;
  aggroRange: number;
  attackRange: number;
  attackDamage: number;
  color: number;
  headColor: number;
  maxHealth: number;
  behavior: MobBehavior;
  burnsInDaylight?: boolean;
}

export const MOB_SPECS: Record<MobType, MobSpec> = {
  zombie:   { h:1.9, hw:0.4, depth:0.4, speed:1.5, aggroRange:16, attackRange:1.2, attackDamage:3, color:0x3a7a3a, headColor:0x4a9a4a, maxHealth:20, behavior:'hostile', burnsInDaylight: true },
  skeleton: { h:1.9, hw:0.35,depth:0.35,speed:1.7, aggroRange:20, attackRange:14,  attackDamage:3, color:0xc8c8c8, headColor:0xdddddd, maxHealth:20, behavior:'hostile', burnsInDaylight: true },
  spider:   { h:0.8, hw:0.7, depth:0.7, speed:2.5, aggroRange:14, attackRange:1.0, attackDamage:2, color:0x222222, headColor:0x882222, maxHealth:16, behavior:'hostile' },
  creeper:  { h:1.7, hw:0.4, depth:0.4, speed:1.5, aggroRange:16, attackRange:2.0, attackDamage:10,color:0x44aa44, headColor:0x44aa44, maxHealth:20, behavior:'hostile' },
  slime:    { h:1.0, hw:0.5, depth:0.5, speed:1.2, aggroRange:10, attackRange:1.2, attackDamage:2, color:0x60c840, headColor:0x60c840, maxHealth:8, behavior:'hostile' },
  cow:      { h:1.4, hw:0.5, depth:0.9, speed:1.0, aggroRange:0, attackRange:0, attackDamage:0, color:0x5c4033, headColor:0x4a3327, maxHealth:10, behavior:'passive' },
  pig:      { h:0.9, hw:0.45,depth:0.7, speed:1.1, aggroRange:0, attackRange:0, attackDamage:0, color:0xffb6c1, headColor:0xf09090, maxHealth:10, behavior:'passive' },
  sheep:    { h:1.2, hw:0.5, depth:0.85,speed:1.0, aggroRange:0, attackRange:0, attackDamage:0, color:0xdddddd, headColor:0xaaaaaa, maxHealth:10, behavior:'passive' },
};

const mobs: MobState[] = [];
let nextId = 0;

export function getMobs(): MobState[] { return mobs; }

function makeMob(id: number, type: MobType, pos: [number, number, number], yaw: number): MobState {
  const spec = MOB_SPECS[type];
  return {
    id, type, behavior: spec.behavior, pos, vel: [0, 0, 0], yaw,
    health: spec.maxHealth, maxHealth: spec.maxHealth,
    state: 'idle', deathTimer: 0, hitFlash: 0, attackCooldown: 0, patrolTimer: 0,
    patrolDir: [0, 0], fleeTimer: 0, stepTimer: 0, dropEmitted: false,
    fuse: 0, onGround: false, strafeDir: 1, strafeTimer: 0, stuckTimer: 0,
    memTimer: 0, target: [pos[0], pos[2]], hopTimer: 0, losTimer: 0, hasLos: false,
    burnTimer: 0, burnTickTimer: 0,
  };
}

export function spawnMob(type: MobType, x: number, y: number, z: number): MobState {
  const mob = makeMob(nextId++, type, [x, y, z], Math.random() * Math.PI * 2);
  mobs.push(mob);
  return mob;
}

export function damageMob(id: number, amount: number, knockback: [number, number, number] = [0, 0, 0]): MobType | null {
  const mob = mobs.find(m => m.id === id);
  if (!mob || mob.state === 'dead') return null;
  mob.health = Math.max(0, mob.health - Math.max(0, amount));
  mob.hitFlash = 0.25;
  playMobSound('hit', mob.type, 0.12);
  mob.vel[0] += knockback[0];
  mob.vel[1] += Math.max(0.7, knockback[1]);
  mob.vel[2] += knockback[2];
  if (mob.health <= 0) {
    mob.state = 'dead';
    mob.deathTimer = 0.7;
    mob.fuse = 0;
    mob.burnTimer = 0;
    playMobSound('death', mob.type, 0.1);
    return mob.type;
  }
  if (mob.behavior === 'passive') {
    mob.state = 'flee';
    mob.fleeTimer = 4;
  } else {
    mob.memTimer = 8;
    if (mob.state === 'idle' || mob.state === 'patrol') mob.state = 'aggro';
  }
  return null;
}

function isMobInWater(mob: MobState): boolean {
  const mx = Math.floor(mob.pos[0]);
  const my = Math.floor(mob.pos[1] + 0.2);
  const mz = Math.floor(mob.pos[2]);
  return isWaterBlock(worldManager.getBlock(mx, my, mz));
}

function isMobExposedToSky(mob: MobState): boolean {
  const mx = Math.floor(mob.pos[0]);
  const mz = Math.floor(mob.pos[2]);
  const startY = Math.floor(mob.pos[1] + MOB_SPECS[mob.type].h);
  const maxY = Math.min(startY + 40, SEA_LEVEL + 90);

  for (let y = startY; y <= maxY; y++) {
    const block = worldManager.getBlock(mx, y, mz);
    if (block !== 0 && !isWaterBlock(block)) {
      return false;
    }
  }
  return true;
}

export function updateMobsBurning(dt: number, dayTime: number): void {
  const angle = (dayTime - 0.25) * Math.PI * 2;
  const isDay = Math.sin(angle) > 0.05;
  const isRaining = (window as unknown as { __getWeather?: () => string }).__getWeather?.() === 'rain';

  for (const mob of mobs) {
    if (mob.state === 'dead') {
      mob.burnTimer = 0;
      continue;
    }

    if (isMobInWater(mob)) {
      mob.burnTimer = 0;
      mob.burnTickTimer = 0;
      continue;
    }

    const spec = MOB_SPECS[mob.type];
    if (isDay && !isRaining && spec.burnsInDaylight && isMobExposedToSky(mob)) {
      mob.burnTimer = Math.max(mob.burnTimer, 3.0);
    }

    if (mob.burnTimer > 0) {
      mob.burnTimer = Math.max(0, mob.burnTimer - dt);
      mob.burnTickTimer += dt;
      if (mob.burnTickTimer >= 1.0) {
        mob.burnTickTimer -= 1.0;
        damageMob(mob.id, 1, [0, 0, 0]);
      }
    } else {
      mob.burnTickTimer = 0;
    }
  }
}

export function cleanDeadMobs(): void {
  for (let i = mobs.length - 1; i >= 0; i--) {
    if (mobs[i].state === 'dead' && mobs[i].deathTimer <= 0 && mobs[i].dropEmitted) mobs.splice(i, 1);
  }
}

export function clearMobs(): void {
  mobs.splice(0, mobs.length);
  projectiles.splice(0, projectiles.length);
  nextId = 0;
}

export function getLivingAnimalCount(): number {
  return mobs.filter(mob => mob.behavior === 'passive' && mob.state !== 'dead').length;
}

export function getMobDrops(type: MobType): { type: BlockType; count: number }[] {
  const randomCount = (min: number, max: number) => min + Math.floor(Math.random() * (max - min + 1));
  switch (type) {
    case 'cow': return [
      { type: BlockType.RAW_BEEF, count: randomCount(1, 3) },
      { type: BlockType.LEATHER, count: randomCount(0, 2) },
    ].filter(drop => drop.count > 0);
    case 'pig': return [{ type: BlockType.RAW_PORKCHOP, count: randomCount(1, 3) }];
    case 'sheep': return [
      { type: BlockType.RAW_MUTTON, count: randomCount(1, 2) },
      { type: BlockType.WHITE_WOOL, count: 1 },
    ];
    case 'zombie': return [{ type: BlockType.ROTTEN_FLESH, count: randomCount(1, 2) }];
    case 'skeleton': return [
      { type: BlockType.BONE, count: randomCount(0, 2) },
      { type: BlockType.ARROW, count: randomCount(0, 2) },
    ].filter(drop => drop.count > 0);
    case 'spider': return [{ type: BlockType.STRING, count: randomCount(0, 2) }].filter(drop => drop.count > 0);
    default: return [];
  }
}

// ---- Projectiles (skeleton arrows) ----

export interface Projectile {
  pos: [number, number, number];
  vel: [number, number, number];
  life: number;
}

export const MAX_PROJECTILES = 24;
const projectiles: Projectile[] = [];

export function getProjectiles(): Projectile[] { return projectiles; }

export function spawnArrow(pos: [number, number, number], vel: [number, number, number]): void {
  if (projectiles.length >= MAX_PROJECTILES) projectiles.shift();
  projectiles.push({ pos: [...pos], vel: [...vel], life: 4 });
}

export function raycastMobs(
  ox: number, oy: number, oz: number,
  dx: number, dy: number, dz: number,
  maxDist: number
): { id: number; dist: number } | null {
  let best: { id: number; dist: number } | null = null;
  for (const mob of mobs) {
    if (mob.state === 'dead') continue;
    const spec = MOB_SPECS[mob.type];
    const [mx,my,mz] = mob.pos;
    const dist = rayAABB(ox,oy,oz,dx,dy,dz, mx-spec.hw,my,mz-spec.depth, mx+spec.hw,my+spec.h,mz+spec.depth);
    if (dist !== null && dist <= maxDist && (!best || dist < best.dist)) best = { id: mob.id, dist };
  }
  return best;
}

export interface MobSnapshot {
  id: number;
  type: MobType;
  pos: [number, number, number];
  yaw: number;
  health: number;
  state: MobState['state'];
  deathTimer: number;
  hitFlash: number;
  fuse?: number;
  burnTimer?: number;
}

export function createMobSnapshot(): MobSnapshot[] {
  return mobs.map(({ id, type, pos, yaw, health, state, deathTimer, hitFlash, fuse, burnTimer }) => ({
    id, type, pos: [...pos], yaw, health, state, deathTimer, hitFlash, fuse, burnTimer,
  }));
}

export function applyMobSnapshot(snapshot: readonly MobSnapshot[]): void {
  const incoming = new Set<number>();
  for (const data of snapshot) {
    if (!Number.isInteger(data.id) || !MOB_SPECS[data.type] ||
        !data.pos.every(Number.isFinite) || !Number.isFinite(data.yaw) ||
        !Number.isFinite(data.health) || !Number.isFinite(data.deathTimer)) continue;
    incoming.add(data.id);
    let mob = mobs.find(candidate => candidate.id === data.id);
    if (!mob) {
      mob = makeMob(data.id, data.type, [...data.pos], data.yaw);
      mob.health = data.health;
      mob.state = data.state;
      mob.deathTimer = data.deathTimer;
      mob.hitFlash = data.hitFlash;
      mob.fuse = data.fuse ?? 0;
      mob.burnTimer = data.burnTimer ?? 0;
      mobs.push(mob);
      nextId = Math.max(nextId, data.id + 1);
    } else {
      mob.type = data.type;
      mob.behavior = MOB_SPECS[data.type].behavior;
      mob.pos = [...data.pos];
      mob.yaw = data.yaw;
      mob.health = data.health;
      mob.state = data.state;
      mob.deathTimer = data.deathTimer;
      mob.hitFlash = data.hitFlash;
      mob.fuse = data.fuse ?? 0;
      mob.burnTimer = data.burnTimer ?? 0;
    }
  }
  for (let i = mobs.length - 1; i >= 0; i--) {
    if (!incoming.has(mobs[i].id)) mobs.splice(i, 1);
  }
}

function rayAABB(ox:number,oy:number,oz:number,dx:number,dy:number,dz:number,minX:number,minY:number,minZ:number,maxX:number,maxY:number,maxZ:number): number|null {
  let tmin=0, tmax=Infinity;
  const oArr=[ox,oy,oz], dArr=[dx,dy,dz], minArr=[minX,minY,minZ], maxArr=[maxX,maxY,maxZ];
  for(let i=0;i<3;i++){
    if(Math.abs(dArr[i])<1e-8){ if(oArr[i]<minArr[i]||oArr[i]>maxArr[i]) return null; }
    else {
      const t1=(minArr[i]-oArr[i])/dArr[i], t2=(maxArr[i]-oArr[i])/dArr[i];
      tmin=Math.max(tmin,Math.min(t1,t2)); tmax=Math.min(tmax,Math.max(t1,t2));
      if(tmin>tmax) return null;
    }
  }
  return tmin>=0?tmin:null;
}
