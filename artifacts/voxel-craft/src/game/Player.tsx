import { dependentsOf, hitBox, rayBox, resolvePlacement } from './blockShapes';
import { useRef, useEffect } from 'react';
import { useFrame, useThree } from '@react-three/fiber';
import { useKeyboardControls } from '@react-three/drei';
import * as THREE from 'three';
import { Controls } from './Game';
import { worldManager, CHUNK_SIZE, WORLD_MIN_Y, WORLD_BORDER_LIMIT } from './worldGen';
import {
  BlockType, BLOCK_COLORS, isSolid, isShapedBlock, isWaterBlock, isLavaBlock, canHarvestBlockWithTool, getBlockDrop,
  getBlockHardness, getMiningSpeedMultiplier,
  getSwordDamage, isPlaceableBlock,
} from './blocks';
import { raycastMobs, damageMob } from './mobSystem';
import type { ArmorSlots } from './inventoryModel';
import type { TouchState } from './TouchControls';
import type { BreakingState } from './World';
import { getMasterGain, playBlockBreakSound, primeBlockAudio } from './blockSounds';
import { getSettings } from './settings';
import { getAtlas, getBlockDropTextures } from './textures';
import PlayerAvatar from './PlayerAvatar';
import { ItemSprite } from './ItemSprite';
import BowModel from './BowModel';
import type { DebugTargetBlock } from './Game';
import type { RemotePlayerSnapshot } from './RemotePlayerAvatar';
import { advanceHunger, applyNaturalRegeneration, damageHealth, eatFood, getFallDamage, isFood } from './survivalSystem';
import { playDamageFeedback, playEatingSound } from './survivalAudio';
import { reduceDamageByArmor } from './inventoryModel';

const SPEED              = 5;
const CREATIVE_SPEED     = 10;
const FLY_SPEED          = 12;
const SWIM_SPEED         = 5.5;
const JUMP_FORCE         = 7;
const SWIM_UP_SPEED      = 4.6;
const GRAVITY            = 22;
const WATER_GRAVITY      = 6.5;
const PLAYER_H           = 1.8;
const PLAYER_W           = 0.58;
const EYE_H              = 1.6;
const MAX_REACH_CREATIVE = 8;
const MAX_REACH_SURVIVAL = 4;

const MAX_OXYGEN         = 10;
const BUBBLE_DRAIN_SEC   = 1.5;
const BUBBLE_REFILL_SEC  = 0.2;
const DROWN_TICK_SEC     = 1.0;

export interface ServerBlockApi {
  breakStart(p: { x: number; y: number; z: number }): void;
  breakFinish(p: { x: number; y: number; z: number }): void;
  breakInstant(p: { x: number; y: number; z: number }): void;
  place(hit: { x: number; y: number; z: number }, normal: { x: number; y: number; z: number }): void;
}

interface PlayerProps {
  mode:           'CREATIVE' | 'SURVIVAL';
  healthValue: number;
  hungerValue: number;
  saturationValue: number;
  setMode:        (m: 'CREATIVE' | 'SURVIVAL') => void;
  playerChunkRef: React.MutableRefObject<{ x: number; z: number }>;
  onStateChange:  (s: {
    health: number; hunger: number; saturation: number;
    hotbar: BlockType[]; selectedSlot: number;
    armorSlots: ArmorSlots;
    pos: THREE.Vector3;
    yaw: number;
    pitch: number;
    swing: number;
    held: number;
  }) => void;
  touchRef:       React.MutableRefObject<TouchState>;
  breakingRef:    React.MutableRefObject<BreakingState>;
  externalSlot:   number;
  externalHotbar: BlockType[];
  offhandValue: BlockType;
  armorSlots: ArmorSlots;
  authoritativeMobs: boolean;
  onMobAttackRequest: (mobId: number, damage: number, direction: [number, number, number], ranged?: boolean) => void;
  onFireArrow: (origin: THREE.Vector3, direction: THREE.Vector3, power: number) => void;
  armorPoints: number;
  chatOpen: boolean;
  onSwapHands: () => void;
  canPlace:       (type: BlockType) => boolean;
  onBlockBreak:   (type: BlockType, position: THREE.Vector3) => void;
  onBlockPlace:   (type: BlockType) => void;
  onWorldBlockChange?: (x: number, y: number, z: number, blockType: BlockType) => void;
  onChestOpen?:    (x: number, y: number, z: number) => void;
  onCraftingTableOpen?: (x: number, y: number, z: number) => void;
  onFurnaceOpen?: (x: number, y: number, z: number) => void;
  onIgniteTnt?: (x: number, y: number, z: number) => void;
  /** Wenn gesetzt, entscheidet der Server über Abbauen/Platzieren; der Client sendet nur Absichten. */
  serverApi?: ServerBlockApi | null;
  worldBorderEnabled?: boolean;
  thirdPerson?: boolean;
  isDead?:         boolean;
  respawnTrigger?: number;
  tpRef:           React.MutableRefObject<{ x: number; y: number; z: number } | null>;
  pendingMobDamageRef: React.MutableRefObject<number>;
  pendingKnockbackRef: React.MutableRefObject<THREE.Vector3>;
  debugTargetRef: React.MutableRefObject<DebugTargetBlock | null>;
  onDamage: (cause: string) => void;
  onConsumeFood: (type: BlockType) => boolean;
  remotePlayers: RemotePlayerSnapshot[];
  pvpEnabled: boolean;
  onPlayerAttack: (targetPlayerId: string, damage?: number, ranged?: boolean) => void;
  /** Q = 1 Item, Strg+Q = ganzer Stack. Origin/Richtung für den Wurf. */
  onDropItem: (slotIndex: number, whole: boolean, origin: THREE.Vector3, direction: THREE.Vector3) => void;
}

function collidesAt(pos: THREE.Vector3): boolean {
  const hw = PLAYER_W / 2;
  const x0 = Math.floor(pos.x - hw), x1 = Math.floor(pos.x + hw - 0.001);
  const y0 = Math.floor(pos.y),      y1 = Math.floor(pos.y + PLAYER_H - 0.001);
  const z0 = Math.floor(pos.z - hw), z1 = Math.floor(pos.z + hw - 0.001);
  for (let bx = x0; bx <= x1; bx++)
    for (let by = y0; by <= y1; by++)
      for (let bz = z0; bz <= z1; bz++)
      {
          const block = worldManager.getBlock(bx, by, bz);
          if (!isSolid(block)) continue;
          if (block === BlockType.STONE_SLAB && pos.y >= by + 0.5) continue;
          return true;
        }
  return false;
}

function isBodyInLava(pos: THREE.Vector3): boolean {
  const hw = PLAYER_W / 2;
  const x0 = Math.floor(pos.x - hw), x1 = Math.floor(pos.x + hw - 0.001);
  const y0 = Math.floor(pos.y + 0.1), y1 = Math.floor(pos.y + PLAYER_H - 0.2);
  const z0 = Math.floor(pos.z - hw), z1 = Math.floor(pos.z + hw - 0.001);
  for (let bx = x0; bx <= x1; bx++)
    for (let by = y0; by <= y1; by++)
      for (let bz = z0; bz <= z1; bz++)
        if (isLavaBlock(worldManager.getBlock(bx, by, bz))) return true;
  return false;
}

function isBodyInWater(pos: THREE.Vector3): boolean {
  const hw = PLAYER_W / 2;
  const x0 = Math.floor(pos.x - hw), x1 = Math.floor(pos.x + hw - 0.001);
  const y0 = Math.floor(pos.y + 0.1), y1 = Math.floor(pos.y + PLAYER_H - 0.2);
  const z0 = Math.floor(pos.z - hw), z1 = Math.floor(pos.z + hw - 0.001);
  for (let bx = x0; bx <= x1; bx++)
    for (let by = y0; by <= y1; by++)
      for (let bz = z0; bz <= z1; bz++)
        if (isWaterBlock(worldManager.getBlock(bx, by, bz))) return true;
  return false;
}

// lose Pflanzen/Fackeln entfernen
function removeDependents(x: number, y: number, z: number, sync?: (x: number, y: number, z: number, t: BlockType) => void) {
  for (const [dx, dy, dz] of dependentsOf(x, y, z, (a, b, c) => worldManager.getBlock(a, b, c))) {
    worldManager.setBlock(dx, dy, dz, BlockType.AIR);
    sync?.(dx, dy, dz, BlockType.AIR);
  }
}

function castRay(origin: THREE.Vector3, dir: THREE.Vector3, maxD: number) {
  const d = dir.clone().normalize();
  let bx = Math.floor(origin.x), by = Math.floor(origin.y), bz = Math.floor(origin.z);
  const sx = d.x > 0 ? 1 : -1, sy = d.y > 0 ? 1 : -1, sz = d.z > 0 ? 1 : -1;
  const dtx = d.x !== 0 ? Math.abs(1/d.x) : Infinity;
  const dty = d.y !== 0 ? Math.abs(1/d.y) : Infinity;
  const dtz = d.z !== 0 ? Math.abs(1/d.z) : Infinity;
  let tmx = d.x !== 0 ? (sx>0 ? Math.ceil(origin.x)-origin.x : origin.x-Math.floor(origin.x)) / Math.abs(d.x) : Infinity;
  let tmy = d.y !== 0 ? (sy>0 ? Math.ceil(origin.y)-origin.y : origin.y-Math.floor(origin.y)) / Math.abs(d.y) : Infinity;
  let tmz = d.z !== 0 ? (sz>0 ? Math.ceil(origin.z)-origin.z : origin.z-Math.floor(origin.z)) / Math.abs(d.z) : Infinity;
  if (tmx === 0) tmx = dtx; if (tmy === 0) tmy = dty; if (tmz === 0) tmz = dtz;
  let pbx = bx, pby = by, pbz = bz, nx = 0, ny = 0, nz = 0, t = 0;
  while (t < maxD) {
    const block = worldManager.getBlock(bx, by, bz);
    const box = hitBox(block);
    if (box) {
      const hit = rayBox(origin, d, bx, by, bz, box);
      if (hit && hit.t < maxD) {
        const normal = new THREE.Vector3(...hit.normal);
        const hitPos = new THREE.Vector3(bx, by, bz);
        return { hit: true, hitPos, prevPos: hitPos.clone().add(normal), normal, dist: hit.t };
      }
    } else if (isSolid(block))
      return { hit:true, hitPos:new THREE.Vector3(bx,by,bz), prevPos:new THREE.Vector3(pbx,pby,pbz), normal:new THREE.Vector3(nx,ny,nz), dist:t };
    pbx=bx; pby=by; pbz=bz;
    if (tmx<tmy && tmx<tmz) { t=tmx; bx+=sx; tmx+=dtx; nx=-sx; ny=0;  nz=0; }
    else if (tmy<tmz)        { t=tmy; by+=sy; tmy+=dty; nx=0;  ny=-sy; nz=0; }
    else                      { t=tmz; bz+=sz; tmz+=dtz; nx=0;  ny=0;  nz=-sz; }
  }
  return { hit:false, hitPos:null, prevPos:null, normal:null, dist:maxD };
}

function raycastRemotePlayers(
  origin: THREE.Vector3,
  direction: THREE.Vector3,
  players: RemotePlayerSnapshot[],
  maxDistance: number,
): { playerId: string; distance: number } | null {
  let closest: { playerId: string; distance: number } | null = null;
  const ray = direction.clone().normalize();
  for (const player of players) {
    // Körper als Kapsel testen (Fuß-, Mitte-, Kopfhöhe), Trefferradius 0,6
    for (const offset of [0.35, 0.9, 1.45]) {
      const center = new THREE.Vector3(player.x, player.y + offset, player.z);
      const toCenter = center.clone().sub(origin);
      const distance = toCenter.dot(ray);
      if (distance < 0 || distance > maxDistance) continue;
      const closestPoint = origin.clone().addScaledVector(ray, distance);
      if (closestPoint.distanceTo(center) > 0.6) continue;
      if (!closest || distance < closest.distance) closest = { playerId: player.playerId, distance };
    }
  }
  return closest;
}

function getWaterPatternDataUrl(): string {
  try {
    const atlas = getAtlas();
    const img = atlas.image as HTMLCanvasElement | HTMLImageElement | undefined;
    if (!img) return '';
    const tileW = Math.floor((img.width || 768) / 48);
    const tileH = Math.floor((img.height || 256) / 16);
    const col = (BlockType.WATER % 16) * 3;
    const row = Math.floor(BlockType.WATER / 16);
    const canvas = document.createElement('canvas');
    canvas.width = tileW;
    canvas.height = tileH;
    const ctx = canvas.getContext('2d');
    if (!ctx) return '';
    ctx.drawImage(img, col * tileW, row * tileH, tileW, tileH, 0, 0, tileW, tileH);
    return canvas.toDataURL();
  } catch {
    return '';
  }
}

function HeldItemModel({ type }: { type: BlockType }) {
  if (isPlaceableBlock(type) && !isShapedBlock(type)) {
    const t = getBlockDropTextures(type);
    return (
      <mesh rotation={[0.15, -0.65, 0]}>
        <boxGeometry args={[0.26, 0.26, 0.26]} />
        <meshLambertMaterial attach="material-0" map={t[0]} />
        <meshLambertMaterial attach="material-1" map={t[0]} />
        <meshLambertMaterial attach="material-2" map={t[1]} />
        <meshLambertMaterial attach="material-3" map={t[2]} />
        <meshLambertMaterial attach="material-4" map={t[0]} />
        <meshLambertMaterial attach="material-5" map={t[0]} />
      </mesh>
    );
  }
  // Werkzeuge/Items: 1-Pixel-dickes Sprite, leicht gekippt wie in Minecraft
  return (
    <group rotation={[0.1, -0.55, -0.35]}>
      <ItemSprite type={type} size={0.62} />
    </group>
  );
}

function playBubblePopSound(): void {
  try {
    const AudioCtx = window.AudioContext || (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
    if (!AudioCtx) return;
    const ctx = new AudioCtx();
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = 'sine';
    const now = ctx.currentTime;
    osc.frequency.setValueAtTime(520, now);
    osc.frequency.exponentialRampToValueAtTime(1150, now + 0.055);
    gain.gain.setValueAtTime(0.08, now);
    gain.gain.exponentialRampToValueAtTime(0.001, now + 0.06);
    osc.connect(gain);
    gain.connect(getMasterGain(ctx));
    osc.start(now);
    osc.stop(now + 0.065);
    osc.onended = () => { void ctx.close(); };
  } catch {
    // Ignore audio errors when blocked
  }
}

export default function Player({
  mode, healthValue, hungerValue, saturationValue, setMode, playerChunkRef, onStateChange,
  touchRef, externalSlot, externalHotbar,
  offhandValue, armorPoints, chatOpen,     onSwapHands, armorSlots, authoritativeMobs, onMobAttackRequest, onFireArrow,
  breakingRef,
  canPlace, onBlockBreak, onBlockPlace, onWorldBlockChange, onChestOpen, onCraftingTableOpen, onFurnaceOpen, onIgniteTnt,
  serverApi = null,
  worldBorderEnabled = true,
  thirdPerson = false,
  isDead = false, respawnTrigger = 0, tpRef, pendingMobDamageRef, pendingKnockbackRef,
  debugTargetRef, onDamage, onConsumeFood, remotePlayers, pvpEnabled, onPlayerAttack, onDropItem,
}: PlayerProps) {
  const { camera, gl } = useThree();
  const [, getKeys] = useKeyboardControls<Controls>();

  const pos          = useRef(new THREE.Vector3(8, 80, 8));
  const vel          = useRef(new THREE.Vector3());
  const knockbackVelocity = useRef(new THREE.Vector3());
  const yaw          = useRef(0);
  const pitch        = useRef(0);
  const grounded     = useRef(false);
  const flying       = useRef(mode === 'CREATIVE');
  const modeRef      = useRef(mode);
  const hotbar       = useRef<BlockType[]>([...externalHotbar]);
  const slot         = useRef(0);
  const health       = useRef(healthValue);
  const hunger       = useRef(hungerValue);
  const saturation   = useRef(saturationValue);
  const lmbDown      = useRef(false);
  const rmbDown      = useRef(false);
  const breakStart   = useRef(0);
  const breakPos     = useRef<THREE.Vector3 | null>(null);
  const lastPlace    = useRef(0);
  const stateT       = useRef(0);
  const survivalT    = useRef(0);
  const regenT       = useRef(0);
  const starvationT  = useRef(0);
  const lastDamageAt = useRef(-Infinity);
  const fallStartY   = useRef<number | null>(null);
  const spaceLastTap = useRef(0);
  const prevMode     = useRef(mode);
  const dir3         = useRef(new THREE.Vector3());
  const eyePos       = useRef(new THREE.Vector3());
  const tmpPos       = useRef(new THREE.Vector3());
  const lastHit      = useRef(0);
  const prevToggle   = useRef(false);
  const prevTouchFlight = useRef(false);
  const isDeadRef    = useRef(isDead);
  const avatarRef    = useRef<THREE.Group | null>(null);
  const handsRef = useRef<THREE.Group | null>(null);
  const rigRef = useRef<THREE.Group | null>(null);
  const swingCountRef = useRef(0);
  const chatOpenRef = useRef(chatOpen);
  chatOpenRef.current = chatOpen;
  const onDropItemRef = useRef(onDropItem);
  onDropItemRef.current = onDropItem;
  const lastDropAtRef = useRef(0);
  const tossStartRef = useRef(-Infinity);
  const equipRef = useRef(1);
  const lastHeldRef = useRef<BlockType>(BlockType.AIR);
  const bobPhaseRef = useRef(0);
  const bobAmtRef = useRef(0);
  const swayRef = useRef({ x: 0, y: 0, lastYaw: 0, lastPitch: 0, lastX: 0, lastZ: 0, speed: 0 });
  const bowHandRef = useRef<THREE.Group | null>(null);
  const bowChargeStartRef = useRef<number | null>(null);
  const bowReleasedAtRef = useRef(-Infinity);
  const bowHasArrowRef = useRef(true);
  const bowChargeRef = useRef(0);
  const swingStartRef = useRef(-Infinity);
  const lastSwingAtRef = useRef(-Infinity);
  const actionWasActiveRef = useRef(false);
  const cameraForward = useRef(new THREE.Vector3());
  const cameraBackward = useRef(new THREE.Vector3());

  // Underwater screen overlay + Survival oxygen bubbles
  const waterOverlayRef = useRef<HTMLDivElement | null>(null);
  const wasUnderwaterRef = useRef(false);
  const oxygenBarRef = useRef<HTMLDivElement | null>(null);
  const bubbleElsRef = useRef<HTMLDivElement[]>([]);
  const oxygenRef = useRef(MAX_OXYGEN);
  const oxygenTimerRef = useRef(0);
  const drownTimerRef = useRef(0);
  const lavaDamageTimerRef = useRef(0);
  const lastRenderedBubblesRef = useRef(-1);

  useEffect(() => {
    const overlay = document.createElement('div');
    const waterUrl = getWaterPatternDataUrl();
    Object.assign(overlay.style, {
      position: 'fixed',
      inset: '0',
      pointerEvents: 'none',
      zIndex: '15',
      display: 'none',
      backgroundColor: 'rgba(18, 68, 175, 0.34)',
      backgroundImage: waterUrl ? `url("${waterUrl}")` : 'none',
      backgroundSize: 'cover',
      backgroundPosition: 'center',
      backgroundRepeat: 'no-repeat',
      imageRendering: 'pixelated',
      opacity: '0.36',
      boxShadow: 'inset 0 0 110px rgba(6, 28, 105, 0.80)',
    });
    document.body.appendChild(overlay);
    waterOverlayRef.current = overlay;

    // Minecraft-style pixel oxygen bubbles positioned 50px higher above the hunger bar
    const bar = document.createElement('div');
    Object.assign(bar.style, {
      position: 'fixed',
      bottom: '148px',
      left: 'calc(50% + 14px)',
      display: 'none',
      flexDirection: 'row-reverse',
      alignItems: 'center',
      gap: '3px',
      pointerEvents: 'none',
      zIndex: '28',
      imageRendering: 'pixelated',
    });

    const bubbles: HTMLDivElement[] = [];
    for (let i = 0; i < MAX_OXYGEN; i++) {
      const bubble = document.createElement('div');
      Object.assign(bubble.style, {
        width: '13px',
        height: '13px',
        borderRadius: '2px',
        boxSizing: 'border-box',
        background: 'radial-gradient(circle at 35% 35%, #ffffff 0%, #9ce8ff 30%, #2492ff 75%, #0c48a8 100%)',
        border: '1.5px solid #092c6e',
        boxShadow: 'inset 1.5px 1.5px 0 rgba(255,255,255,0.85), 0 1px 0 rgba(0,0,0,0.65)',
        transition: 'transform 110ms ease-out, opacity 110ms ease-out',
      });
      bar.appendChild(bubble);
      bubbles.push(bubble);
    }
    document.body.appendChild(bar);
    oxygenBarRef.current = bar;
    bubbleElsRef.current = bubbles;

    return () => {
      overlay.remove();
      waterOverlayRef.current = null;
      wasUnderwaterRef.current = false;
      bar.remove();
      oxygenBarRef.current = null;
      bubbleElsRef.current = [];
    };
  }, [chatOpen, onSwapHands]);

  useEffect(() => {
    isDeadRef.current = isDead;
    if (isDead) {
      if (waterOverlayRef.current) waterOverlayRef.current.style.display = 'none';
      wasUnderwaterRef.current = false;
      oxygenRef.current = MAX_OXYGEN;
      oxygenTimerRef.current = 0;
      drownTimerRef.current = 0;
      if (oxygenBarRef.current) oxygenBarRef.current.style.display = 'none';
    }
  }, [isDead]);

  useEffect(() => {
    camera.rotation.order = 'YXZ';
    const spawnY = worldManager.getTerrainHeight(8, 8) + 3;
    pos.current.set(8, spawnY, 8);
  }, [camera]);

  useEffect(() => {
    if (respawnTrigger === 0) return;
    const spawnY = worldManager.getTerrainHeight(8, 8) + 3;
    pos.current.set(8, spawnY, 8);
    vel.current.set(0, 0, 0);
    health.current = 20;
    hunger.current = 20;
    saturation.current = 5;
    survivalT.current = 0;
    regenT.current = 0;
    starvationT.current = 0;
    lastDamageAt.current = -Infinity;
    fallStartY.current = null;
    pendingMobDamageRef.current = 0;
    pendingKnockbackRef.current.set(0, 0, 0);
    knockbackVelocity.current.set(0, 0, 0);
    breakPos.current = null;
    breakStart.current = 0;
    oxygenRef.current = MAX_OXYGEN;
    oxygenTimerRef.current = 0;
    drownTimerRef.current = 0;
    lastRenderedBubblesRef.current = -1;
    if (waterOverlayRef.current) waterOverlayRef.current.style.display = 'none';
    if (oxygenBarRef.current) oxygenBarRef.current.style.display = 'none';
    wasUnderwaterRef.current = false;
  }, [respawnTrigger, pendingMobDamageRef, pendingKnockbackRef]);

  const takeDamage = (amount: number, cause: string) => {
    const now = performance.now();
    if (amount <= 0 || health.current <= 0 || now - lastDamageAt.current < 500) return;
    const mitigatedAmount = reduceDamageByArmor(amount, armorPoints);
    health.current = damageHealth({
      health: health.current,
      hunger: hunger.current,
      saturation: saturation.current,
    }, mitigatedAmount).health;
    lastDamageAt.current = now;
    onDamage(cause);
    playDamageFeedback();
  };

  useEffect(() => { hotbar.current = [...externalHotbar]; }, [externalHotbar]);
  useEffect(() => { slot.current = externalSlot; }, [externalSlot]);
  useEffect(() => {
    health.current = healthValue;
    hunger.current = hungerValue;
    saturation.current = saturationValue;
  }, [healthValue, hungerValue, saturationValue]);

  useEffect(() => {
    modeRef.current = mode;
    if (mode !== prevMode.current) {
      prevMode.current = mode;
      if (mode !== 'CREATIVE') flying.current = false;
    }
  }, [mode]);

  useEffect(() => {
    const el = gl.domElement;
    const lock = () => { if (document.pointerLockElement !== el && !isDeadRef.current) el.requestPointerLock?.(); };
    const primeAudio = () => primeBlockAudio();
    el.addEventListener('click', lock);
    window.addEventListener('pointerdown', primeAudio);
    return () => {
      el.removeEventListener('click', lock);
      window.removeEventListener('pointerdown', primeAudio);
    };
  }, [gl.domElement]);

  useEffect(() => {
    const el = gl.domElement;
    const onMove = (e: MouseEvent) => {
      if (document.pointerLockElement !== el || isDeadRef.current) return;
      yaw.current   -= e.movementX * 0.002 * (getSettings().lookSensitivity / 100);
      pitch.current -= e.movementY * 0.002 * (getSettings().lookSensitivity / 100);
      pitch.current  = Math.max(-1.5, Math.min(1.5, pitch.current));
    };
    document.addEventListener('mousemove', onMove);
    return () => document.removeEventListener('mousemove', onMove);
  }, [gl]);

  useEffect(() => {
    const el = gl.domElement;
    const dn = (e: MouseEvent) => {
      if (document.pointerLockElement !== el) return;
      if (e.button === 0) { lmbDown.current = true; breakStart.current = 0; breakPos.current = null; }
      if (e.button === 2) rmbDown.current = true;
    };
    const up = (e: MouseEvent) => {
      if (e.button === 0) { lmbDown.current = false; breakStart.current = 0; breakPos.current = null; }
      if (e.button === 2) rmbDown.current = false;
    };
    const ctx = (e: Event) => e.preventDefault();
    document.addEventListener('mousedown', dn);
    document.addEventListener('mouseup', up);
    document.addEventListener('contextmenu', ctx);
    return () => {
      document.removeEventListener('mousedown', dn);
      document.removeEventListener('mouseup', up);
      document.removeEventListener('contextmenu', ctx);
    };
  }, [gl]);

  useEffect(() => {
    const dn = (e: KeyboardEvent) => {
      if (isDeadRef.current) return;
      const activeElement = document.activeElement;
      const isTyping = activeElement instanceof HTMLElement && (
        activeElement.isContentEditable || ['INPUT', 'TEXTAREA', 'SELECT'].includes(activeElement.tagName)
      );
      if (e.code === 'KeyF' && !isTyping && !chatOpen) {
        e.preventDefault();
        onSwapHands();
      }
      if (e.code === 'KeyQ' && !isTyping && !chatOpenRef.current &&
          document.pointerLockElement === gl.domElement) {
        e.preventDefault();
        const nowDrop = performance.now();
        if (nowDrop - lastDropAtRef.current > 180) {
          lastDropAtRef.current = nowDrop;
          const dirDrop = new THREE.Vector3();
          camera.getWorldDirection(dirDrop);
          onDropItemRef.current(slot.current, e.ctrlKey, eyePos.current.clone(), dirDrop);
          tossStartRef.current = nowDrop;
        }
      }
      const n = parseInt(e.code.replace('Digit',''));
      if (n >= 1 && n <= 9) slot.current = n - 1;
      if (e.code === 'Space' && modeRef.current === 'CREATIVE') {
        const now = Date.now();
        if (now - spaceLastTap.current < 350) flying.current = !flying.current;
        spaceLastTap.current = now;
      }
    };
    const wh = (e: WheelEvent) => {
      if (isDeadRef.current) return;
      slot.current = ((slot.current + (e.deltaY > 0 ? 1 : -1)) + 9) % 9;
    };
    window.addEventListener('keydown', dn);
    window.addEventListener('wheel', wh);
    return () => { window.removeEventListener('keydown', dn); window.removeEventListener('wheel', wh); };
  }, []);

  useFrame((_, delta) => {
    if (isDeadRef.current) {
      breakingRef.current.active = false;
      return;
    }

    const dt = Math.min(delta, 0.05);
    const k  = getKeys();
    const t  = touchRef.current;
    const locked  = document.pointerLockElement === gl.domElement;
    const curMode = modeRef.current;
    if (t.toggleFlight && !prevTouchFlight.current && curMode === 'CREATIVE') {
      flying.current = !flying.current;
    }
    prevTouchFlight.current = t.toggleFlight;

    const pendingDamage = pendingMobDamageRef.current;
    if (pendingDamage > 0) {
      if (curMode === 'SURVIVAL') takeDamage(pendingDamage, 'Kampf');
      pendingMobDamageRef.current = 0;
    }
    if (pendingKnockbackRef.current.lengthSq() > 0) {
      knockbackVelocity.current.add(pendingKnockbackRef.current);
      vel.current.y = Math.max(vel.current.y, pendingKnockbackRef.current.y);
      pendingKnockbackRef.current.set(0, 0, 0);
    }

    if (tpRef.current) {
      const destination = tpRef.current;
      tpRef.current = null;
      pos.current.set(destination.x, destination.y, destination.z);
      vel.current.set(0, 0, 0);
      knockbackVelocity.current.set(0, 0, 0);
      grounded.current = false;
      breakPos.current = null;
      breakStart.current = 0;
      breakingRef.current.active = false;
    }

    if (t.lookDx !== 0 || t.lookDy !== 0) {
      yaw.current   -= t.lookDx * 0.004 * (getSettings().lookSensitivity / 100);
      pitch.current -= t.lookDy * 0.004 * (getSettings().lookSensitivity / 100);
      pitch.current  = Math.max(-1.5, Math.min(1.5, pitch.current));
      t.lookDx = 0; t.lookDy = 0;
    }

    if (t.toggleMode && !prevToggle.current) {
      setMode(curMode === 'CREATIVE' ? 'SURVIVAL' : 'CREATIVE');
    }
    prevToggle.current = t.toggleMode;

    const inLava = isBodyInLava(pos.current);
    const inWater = isBodyInWater(pos.current) || inLava;
    if (inLava && curMode === 'SURVIVAL') {
      lavaDamageTimerRef.current += dt;
      if (lavaDamageTimerRef.current >= 0.5) {
        lavaDamageTimerRef.current -= 0.5;
        takeDamage(4, 'Lava');
      }
    } else lavaDamageTimerRef.current = 0;
    const isFlying = flying.current && curMode === 'CREATIVE';
    const spd = isFlying
      ? FLY_SPEED
      : inWater
        ? SWIM_SPEED
        : (curMode === 'CREATIVE' ? CREATIVE_SPEED : SPEED);
    const sinY = Math.sin(yaw.current), cosY = Math.cos(yaw.current);

    const fwd = k.forward || false, bk = k.back || false;
    const lft = k.left    || false, rgt = k.right || false;
    const jmp = k.jump || t.jump;

    let mx = 0, mz = 0;
    if (fwd) { mx -= sinY; mz -= cosY; }
    if (bk)  { mx += sinY; mz += cosY; }
    if (lft) { mx -= cosY; mz += sinY; }
    if (rgt) { mx += cosY; mz -= sinY; }
    if (t.dx !== 0 || t.dz !== 0) {
      mx = sinY * t.dz + cosY * t.dx;
      mz = cosY * t.dz - sinY * t.dx;
    }
    const ml = Math.sqrt(mx*mx + mz*mz);
    if (ml > 0) { mx /= ml; mz /= ml; }

    vel.current.x = mx * spd + knockbackVelocity.current.x;
    vel.current.z = mz * spd + knockbackVelocity.current.z;
    knockbackVelocity.current.x *= Math.exp(-5 * dt);
    knockbackVelocity.current.z *= Math.exp(-5 * dt);

    if (isFlying) {
      vel.current.y = 0;
      if (jmp)                  vel.current.y =  FLY_SPEED;
      if (k.sneak || t.flyDown) vel.current.y = -FLY_SPEED;
    } else if (inWater) {
      if (jmp) {
        vel.current.y = SWIM_UP_SPEED;
      } else if (k.sneak || t.flyDown) {
        vel.current.y = -SWIM_UP_SPEED;
      } else {
        vel.current.y -= WATER_GRAVITY * dt;
        vel.current.y = Math.max(vel.current.y, -2.6);
      }
      grounded.current = false;
    } else {
      if (jmp && grounded.current) { vel.current.y = JUMP_FORCE; grounded.current = false; }
      vel.current.y -= GRAVITY * dt;
      vel.current.y  = Math.max(vel.current.y, -50);
    }

    const p = pos.current, v = vel.current;
    if (curMode === 'SURVIVAL' && !grounded.current && v.y < 0 && fallStartY.current === null) {
      fallStartY.current = p.y;
    }
    tmpPos.current.set(p.x + v.x * dt, p.y, p.z);
    if (!collidesAt(tmpPos.current)) p.x = tmpPos.current.x; else v.x = 0;

    tmpPos.current.set(p.x, p.y + v.y * dt, p.z);
    if (!collidesAt(tmpPos.current)) {
      p.y = tmpPos.current.y;
      if (!isFlying) grounded.current = false;
    } else {
      if (v.y < 0 && !isFlying) {
        grounded.current = true;
        if (curMode === 'SURVIVAL' && !inWater && fallStartY.current !== null) {
          takeDamage(getFallDamage(fallStartY.current - p.y), 'Fallschaden');
        }
        fallStartY.current = null;
      }
      v.y = 0;
    }

    tmpPos.current.set(p.x, p.y, p.z + v.z * dt);
    if (!collidesAt(tmpPos.current)) p.z = tmpPos.current.z; else v.z = 0;

    if (worldBorderEnabled) {
      const border = WORLD_BORDER_LIMIT - PLAYER_W / 2;
      if (p.x > border) { p.x = border; if (v.x > 0) v.x = 0; }
      if (p.x < -border) { p.x = -border; if (v.x < 0) v.x = 0; }
      if (p.z > border) { p.z = border; if (v.z > 0) v.z = 0; }
      if (p.z < -border) { p.z = -border; if (v.z < 0) v.z = 0; }
    }

    if (p.y < WORLD_MIN_Y - PLAYER_H) {
      p.set(8, worldManager.getTerrainHeight(8, 8) + 3, 8);
      v.set(0, 0, 0);
      if (curMode === 'SURVIVAL') takeDamage(4, 'Fallschaden');
    }

    camera.rotation.y = yaw.current;
    camera.rotation.x = pitch.current;
    eyePos.current.set(p.x, p.y + EYE_H, p.z);
    camera.position.copy(eyePos.current);
    cameraForward.current.set(
      -Math.sin(yaw.current) * Math.cos(pitch.current),
      Math.sin(pitch.current),
      -Math.cos(yaw.current) * Math.cos(pitch.current),
    ).normalize();
    if (thirdPerson) {
      cameraBackward.current.copy(cameraForward.current).negate();
      const obstruction = castRay(eyePos.current, cameraBackward.current, 4);
      const cameraDistance = obstruction.hit ? Math.max(0.45, obstruction.dist - 0.25) : 4;
      camera.position.addScaledVector(cameraBackward.current, cameraDistance);
      camera.position.y += 0.35;
    }
    if (handsRef.current) {
      handsRef.current.position.copy(camera.position);
      handsRef.current.quaternion.copy(camera.quaternion);
      const nowAnim = performance.now();
      const rig = rigRef.current;
      const sw = swayRef.current;
      const pAnim = pos.current;
      const speedH = dt > 0 ? Math.hypot(pAnim.x - sw.lastX, pAnim.z - sw.lastZ) / dt : 0;
      sw.lastX = pAnim.x; sw.lastZ = pAnim.z;
      sw.speed += (Math.min(speedH, 12) - sw.speed) * Math.min(1, dt * 10);
      const heldNow = hotbar.current[slot.current] ?? BlockType.AIR;
      if (heldNow !== lastHeldRef.current) { lastHeldRef.current = heldNow; equipRef.current = 0; }
      equipRef.current = Math.min(1, equipRef.current + dt / 0.24);
      const eq = 1 - Math.pow(1 - equipRef.current, 3);
      const walking = grounded.current && !flying.current ? Math.min(1.5, sw.speed / 4.3) : 0;
      bobAmtRef.current += (walking - bobAmtRef.current) * Math.min(1, dt * 8);
      bobPhaseRef.current += sw.speed * dt * 2.1;
      const bobX = Math.sin(bobPhaseRef.current) * 0.016 * bobAmtRef.current;
      const bobY = -Math.abs(Math.cos(bobPhaseRef.current)) * 0.022 * bobAmtRef.current;
      const dYaw = Math.atan2(Math.sin(yaw.current - sw.lastYaw), Math.cos(yaw.current - sw.lastYaw));
      const dPitch = pitch.current - sw.lastPitch;
      sw.lastYaw = yaw.current; sw.lastPitch = pitch.current;
      const follow = Math.min(1, dt * 9);
      sw.x += (THREE.MathUtils.clamp(dYaw * 0.9, -0.09, 0.09) - sw.x) * follow;
      sw.y += (THREE.MathUtils.clamp(-dPitch * 0.9, -0.09, 0.09) - sw.y) * follow;
      const swingT = (nowAnim - swingStartRef.current) / 300;
      const s = swingT >= 0 && swingT <= 1 ? swingT : 0;
      const sq = Math.sqrt(s);
      const tossT = (nowAnim - tossStartRef.current) / 240;
      const toss = tossT >= 0 && tossT <= 1 ? Math.sin(tossT * Math.PI) : 0;
      const sprintTilt = sw.speed > 5.4 && grounded.current ? 1 : 0;
      if (rig) {
        rig.position.set(
          0.4 + bobX - sw.x - Math.sin(sq * Math.PI) * 0.34,
          -0.55 + bobY + sw.y + Math.sin(sq * Math.PI * 2) * 0.16 - (1 - eq) * 0.6 + Math.sin(nowAnim * 0.0013) * 0.004,
          -0.3 - Math.sin(s * Math.PI) * 0.22 - toss * 0.16,
        );
        rig.rotation.set(
          -Math.sin(sq * Math.PI) * 1.2 + toss * 0.45 + (1 - eq) * 0.6 - sprintTilt * 0.18 - sw.y * 0.8,
          Math.sin(s * s * Math.PI) * -0.35 + sw.x * 1.2,
          Math.sin(s * Math.PI) * -0.3 + sw.x * 0.8,
        );
      }
      if (rig && heldNow === BlockType.BOW) {
        const c = THREE.MathUtils.clamp(bowChargeRef.current, 0, 1);
        const aim = c * c * (3 - 2 * c);
        const tRel = (nowAnim - bowReleasedAtRef.current) / 1000;
        const kick = tRel >= 0 && tRel < 0.3 ? Math.exp(-tRel * 14) : 0;
        const tremble = c > 0.95 ? Math.sin(nowAnim * 0.05) * 0.003 : 0;
        rig.position.x += -aim * 0.3 + tremble;
        rig.position.y += aim * 0.09 + tremble;
        rig.position.z += aim * 0.12 + kick * 0.07;
        rig.rotation.y += aim * 0.42;
        rig.rotation.x += -aim * 0.12 + kick * 0.2;
        rig.rotation.z += aim * 0.1;
      }
      if (bowHandRef.current) {
        bowHandRef.current.position.set(0.02, 0.26, -0.28);
        bowHandRef.current.rotation.set(0, 0, -0.1);
      }
    }

    // Check if camera eye is submerged in water
    const headUnderwater = isWaterBlock(
      worldManager.getBlock(
        Math.floor(camera.position.x),
        Math.floor(camera.position.y),
        Math.floor(camera.position.z),
      ),
    );
    if (headUnderwater !== wasUnderwaterRef.current) {
      wasUnderwaterRef.current = headUnderwater;
      if (waterOverlayRef.current) {
        waterOverlayRef.current.style.display = headUnderwater ? 'block' : 'none';
      }
    }

    // Update Survival oxygen bubbles & drowning damage
    const bar = oxygenBarRef.current;
    if (curMode !== 'SURVIVAL') {
      oxygenRef.current = MAX_OXYGEN;
      oxygenTimerRef.current = 0;
      drownTimerRef.current = 0;
      if (bar && bar.style.display !== 'none') bar.style.display = 'none';
    } else {
      if (headUnderwater) {
        if (oxygenRef.current > 0) {
          oxygenTimerRef.current += dt;
          if (oxygenTimerRef.current >= BUBBLE_DRAIN_SEC) {
            oxygenTimerRef.current -= BUBBLE_DRAIN_SEC;
            oxygenRef.current = Math.max(0, oxygenRef.current - 1);
            playBubblePopSound();
          }
        } else {
          drownTimerRef.current += dt;
          if (drownTimerRef.current >= DROWN_TICK_SEC) {
            drownTimerRef.current -= DROWN_TICK_SEC;
            takeDamage(2, 'Ertrunken');
          }
        }
      } else {
        drownTimerRef.current = 0;
        if (oxygenRef.current < MAX_OXYGEN) {
          oxygenTimerRef.current += dt;
          if (oxygenTimerRef.current >= BUBBLE_REFILL_SEC) {
            oxygenTimerRef.current = 0;
            oxygenRef.current = Math.min(MAX_OXYGEN, oxygenRef.current + 1);
          }
        } else {
          oxygenTimerRef.current = 0;
        }
      }

      const showBar = headUnderwater || oxygenRef.current < MAX_OXYGEN;
      if (bar) {
        const nextDisplay = showBar ? 'flex' : 'none';
        if (bar.style.display !== nextDisplay) bar.style.display = nextDisplay;
      }
      if (showBar && lastRenderedBubblesRef.current !== oxygenRef.current) {
        lastRenderedBubblesRef.current = oxygenRef.current;
        const els = bubbleElsRef.current;
        for (let i = 0; i < els.length; i++) {
          const el = els[i];
          if (!el) continue;
          if (i < oxygenRef.current) {
            el.style.opacity = '1';
            el.style.transform = 'scale(1)';
          } else {
            el.style.opacity = '0';
            el.style.transform = 'scale(1.35)';
          }
        }
      }
    }

    if (avatarRef.current) {
      avatarRef.current.visible = thirdPerson;
      avatarRef.current.position.set(p.x, p.y, p.z);
      avatarRef.current.rotation.y = yaw.current;
    }
    playerChunkRef.current = { x: Math.floor(p.x / CHUNK_SIZE), z: Math.floor(p.z / CHUNK_SIZE) };

    const doBreak = lmbDown.current || t.doBreak;
    const doPlace = rmbDown.current || t.doPlace;
    const doAttack = doBreak || t.doAttack;
    const activeHeldType = hotbar.current[slot.current] ?? BlockType.AIR;
    const nowPerformance = performance.now();
    if (activeHeldType === BlockType.BOW) {
      if (doPlace) {
        if (bowChargeStartRef.current === null) bowChargeStartRef.current = nowPerformance;
        bowChargeRef.current = THREE.MathUtils.clamp((nowPerformance - bowChargeStartRef.current) / 1000, 0, 1);
      } else if (bowChargeStartRef.current !== null) {
        const power = THREE.MathUtils.clamp((nowPerformance - bowChargeStartRef.current) / 1000, 0.1, 1);
        bowChargeStartRef.current = null;
        bowChargeRef.current = 0;
        if (curMode === 'CREATIVE' || canPlace(BlockType.ARROW)) {
          if (curMode === 'SURVIVAL') onBlockPlace(BlockType.ARROW);
          camera.getWorldDirection(dir3.current);
          onFireArrow(
            camera.position.clone().addScaledVector(dir3.current, 0.65),
            dir3.current.clone(),
            power,
          );
          bowReleasedAtRef.current = nowPerformance;
          swingCountRef.current++;
          lastSwingAtRef.current = nowPerformance;
        }
      }
      bowHasArrowRef.current = curMode === 'CREATIVE' || canPlace(BlockType.ARROW);
    } else {
      bowChargeStartRef.current = null;
      bowChargeRef.current = 0;
    }
    const actionActive = doBreak || (doPlace && activeHeldType !== BlockType.BOW);
    const actionNow = performance.now();
    if (actionActive && (!actionWasActiveRef.current || actionNow - lastSwingAtRef.current > 320)) {
      { swingStartRef.current = actionNow; swingCountRef.current++; }
      lastSwingAtRef.current = actionNow;
    }
    actionWasActiveRef.current = actionActive;
    const heldFood = hotbar.current[slot.current] ?? BlockType.AIR;
  // ✅ KORRIGIERT:
const nowMs = Date.now();
const foodUsed = doPlace && curMode === 'SURVIVAL' && isFood(heldFood) &&
  hunger.current < 20 && nowMs - lastPlace.current > 250 &&
  onConsumeFood(heldFood);

if (foodUsed) {
  const updated = eatFood({
    health: health.current,
    hunger: hunger.current,
    saturation: saturation.current,
  }, heldFood);
  if (updated) {
    hunger.current = updated.hunger;
    saturation.current = updated.saturation;
    lastPlace.current = nowMs;
    playEatingSound();
    onStateChange({
      health: health.current,
      hunger: hunger.current,
      saturation: saturation.current,
      hotbar: hotbar.current,
      selectedSlot: slot.current,
      armorSlots,
      pos: p.clone(),
      yaw: yaw.current,
      pitch: pitch.current,
      swing: swingCountRef.current,
      held: hotbar.current[slot.current] ?? BlockType.AIR,
    });
  }
}

    if (!doBreak || curMode !== 'SURVIVAL') breakingRef.current.active = false;

    if (locked || doBreak || doPlace || doAttack || getSettings().showStats) {
      camera.getWorldDirection(dir3.current);
      const reach = curMode === 'CREATIVE' ? MAX_REACH_CREATIVE : MAX_REACH_SURVIVAL;
      const ray   = castRay(eyePos.current, dir3.current, reach);
      debugTargetRef.current = ray.hit && ray.hitPos
        ? {
          x: ray.hitPos.x,
          y: ray.hitPos.y,
          z: ray.hitPos.z,
          blockType: worldManager.getBlock(ray.hitPos.x, ray.hitPos.y, ray.hitPos.z),
        }
        : null;

      const mobHit = doAttack
        ? raycastMobs(eyePos.current.x, eyePos.current.y, eyePos.current.z, dir3.current.x, dir3.current.y, dir3.current.z, reach)
        : null;

      const playerHit = doAttack && pvpEnabled
        ? raycastRemotePlayers(eyePos.current, dir3.current, remotePlayers, reach)
        : null;
      if (playerHit && (!ray.hit || playerHit.distance < ray.dist) &&
          (!mobHit || playerHit.distance < mobHit.dist)) {
        breakingRef.current.active = false;
        breakPos.current = null;
        const now = Date.now();
        if (now - lastHit.current > 400) {
          const pvpWeapon = hotbar.current[slot.current] ?? BlockType.AIR;
          onPlayerAttack(playerHit.playerId, curMode === 'CREATIVE' ? 4 : Math.max(1, getSwordDamage(pvpWeapon)));
          { swingStartRef.current = performance.now(); swingCountRef.current++; }
          lastSwingAtRef.current = swingStartRef.current;
          lastHit.current = now;
        }
      } else if (mobHit && (!ray.hit || mobHit.dist < ray.dist)) {
        breakingRef.current.active = false;
        if (doAttack) {
          const now = Date.now();
          if (now - lastHit.current > 400) {
            const weapon = hotbar.current[slot.current] ?? BlockType.AIR;
            const damage = curMode === 'CREATIVE' ? 10 : getSwordDamage(weapon);
            const direction: [number, number, number] = [dir3.current.x, 0.2, dir3.current.z];
            if (authoritativeMobs) damageMob(mobHit.id, damage, direction);
            else onMobAttackRequest(mobHit.id, damage, direction);
            lastHit.current = now;
          }
        }
      } else if (ray.hit && ray.hitPos) {
        if (doBreak) {
          const now = Date.now();
          const hp  = ray.hitPos;
          if (curMode === 'CREATIVE') {
            breakingRef.current.active = false;
            if (now - breakStart.current > 200) {
              const blockType = worldManager.getBlock(hp.x, hp.y, hp.z);
              if (blockType !== BlockType.AIR) {
                playBlockBreakSound(blockType);
                if (serverApi) {
                  serverApi.breakInstant({ x: hp.x, y: hp.y, z: hp.z });
                } else {
                  worldManager.setBlock(hp.x, hp.y, hp.z, BlockType.AIR);
                  onWorldBlockChange?.(hp.x, hp.y, hp.z, BlockType.AIR);
                  removeDependents(hp.x, hp.y, hp.z, onWorldBlockChange);
                }
              }
              breakStart.current = now;
            }
          } else {
            const targetChanged = breakPos.current !== null && !breakPos.current.equals(hp);
            if (targetChanged) {
              breakPos.current = null;
              breakStart.current = 0;
              breakingRef.current.active = false;
            } else {
              if (breakPos.current === null) {
                breakPos.current = hp.clone();
                breakStart.current = now;
                serverApi?.breakStart({ x: hp.x, y: hp.y, z: hp.z });
              }

              const target = breakPos.current;
              const blockType = target
                ? worldManager.getBlock(target.x, target.y, target.z)
                : BlockType.AIR;
              const heldItem = hotbar.current[slot.current] ?? BlockType.AIR;
              const breakDuration = getBlockHardness(blockType) * 1_000 /
                getMiningSpeedMultiplier(blockType, heldItem);
              const elapsed = now - breakStart.current;
              if (target && ray.normal) {
                breakingRef.current.active = true;
                breakingRef.current.x = target.x;
                breakingRef.current.y = target.y;
                breakingRef.current.z = target.z;
                breakingRef.current.progress = Number.isFinite(breakDuration)
                  ? Math.min(1, Math.max(0, elapsed / Math.max(1, breakDuration)))
                  : 0;
              }

              if (elapsed >= breakDuration && target && blockType !== BlockType.AIR) {
                playBlockBreakSound(blockType);
                if (serverApi) {
                  // Der Server prüft Zeit, Reichweite und Werkzeug, entfernt den Block und erzeugt den Drop
                  serverApi.breakFinish({ x: target.x, y: target.y, z: target.z });
                } else {
                  worldManager.setBlock(target.x, target.y, target.z, BlockType.AIR);
                  onWorldBlockChange?.(target.x, target.y, target.z, BlockType.AIR);
                  removeDependents(target.x, target.y, target.z, onWorldBlockChange);
                  if (canHarvestBlockWithTool(blockType, heldItem)) {
                    onBlockBreak(getBlockDrop(blockType), new THREE.Vector3(target.x + 0.5, target.y + 0.5, target.z + 0.5));
                  }
                }
                breakPos.current = null; breakStart.current = 0;
                breakingRef.current.active = false;
              }
            }
          }
        } else {
          debugTargetRef.current = null;
          breakPos.current = null; breakStart.current = 0;
          breakingRef.current.active = false;
        }

        if (doPlace && !foodUsed && ray.hitPos) {
          const hitBlock = worldManager.getBlock(ray.hitPos.x, ray.hitPos.y, ray.hitPos.z);
          const now = Date.now();
          if (hitBlock === BlockType.CHEST && onChestOpen) {
            if (now - lastPlace.current > 400) {
              onChestOpen(ray.hitPos.x, ray.hitPos.y, ray.hitPos.z);
              lastPlace.current = now;
            }
          } else if (hitBlock === BlockType.CRAFTING_TABLE && onCraftingTableOpen) {
            if (now - lastPlace.current > 400) {
              onCraftingTableOpen(ray.hitPos.x, ray.hitPos.y, ray.hitPos.z);
              lastPlace.current = now;
            }
          } else if (hitBlock === BlockType.FURNACE && onFurnaceOpen) {
            if (now - lastPlace.current > 400) {
              onFurnaceOpen(ray.hitPos.x, ray.hitPos.y, ray.hitPos.z);
              lastPlace.current = now;
            }
          } else if (hitBlock === BlockType.TNT && onIgniteTnt) {
            if (now - lastPlace.current > 400) {
              onIgniteTnt(ray.hitPos.x, ray.hitPos.y, ray.hitPos.z);
              lastPlace.current = now;
            }
          } else if (ray.prevPos && now - lastPlace.current > 250) {
            const pp  = ray.prevPos;
            const blk = hotbar.current[slot.current];
            if (serverApi && ray.normal && isPlaceableBlock(blk)) {
              serverApi.place(
                { x: ray.hitPos.x, y: ray.hitPos.y, z: ray.hitPos.z },
                { x: ray.normal.x, y: ray.normal.y, z: ray.normal.z },
              );
              lastPlace.current = now;
              { swingStartRef.current = performance.now(); swingCountRef.current++; }
              lastSwingAtRef.current = swingStartRef.current;
            } else if (isPlaceableBlock(blk)) {
              const placed = ray.normal
                ? resolvePlacement(blk, pp.x, pp.y, pp.z, ray.normal, (a, b, c) => worldManager.getBlock(a, b, c))
                : null;
              const current = worldManager.getBlock(pp.x, pp.y, pp.z);
              const free = current === BlockType.AIR || isWaterBlock(current) || isLavaBlock(current);
              const canPl = placed !== null && free && (curMode !== 'SURVIVAL' || canPlace(blk));
              if (canPl) {
                const hw = PLAYER_W / 2;
                const inside = pp.x >= Math.floor(p.x-hw) && pp.x <= Math.floor(p.x+hw-0.001)
                            && pp.y >= Math.floor(p.y)      && pp.y <= Math.floor(p.y+PLAYER_H-0.001)
                            && pp.z >= Math.floor(p.z-hw)   && pp.z <= Math.floor(p.z+hw-0.001);
                if (!inside || !isSolid(placed)) {
                  worldManager.setBlock(pp.x, pp.y, pp.z, placed);
                  onWorldBlockChange?.(pp.x, pp.y, pp.z, placed);
                  lastPlace.current = now;
                  { swingStartRef.current = performance.now(); swingCountRef.current++; }
                  lastSwingAtRef.current = swingStartRef.current;
                  if (curMode === 'SURVIVAL') onBlockPlace(blk);
                }
              }
            }
          }
        }
      } else {
        breakPos.current = null; breakStart.current = 0;
        breakingRef.current.active = false;
      }
    }

    stateT.current += dt;
    survivalT.current += dt;
    if (survivalT.current >= 1) {
      const elapsed = Math.floor(survivalT.current);
      survivalT.current -= elapsed;
      if (curMode === 'SURVIVAL') {
        const updated = advanceHunger({
          health: health.current,
          hunger: hunger.current,
          saturation: saturation.current,
        }, elapsed);
        hunger.current = updated.hunger;
        if (hunger.current >= 18 && health.current < 20) {
          regenT.current += elapsed;
          if (regenT.current >= 4) {
            regenT.current -= 4;
            const regenerated = applyNaturalRegeneration({
              health: health.current,
              hunger: hunger.current,
              saturation: saturation.current,
            });
            health.current = regenerated.health;
            hunger.current = regenerated.hunger;
            saturation.current = regenerated.saturation;
          }
        } else {
          regenT.current = 0;
        }
        if (hunger.current <= 0) {
          starvationT.current += elapsed;
          if (starvationT.current >= 4) {
            starvationT.current -= 4;
            takeDamage(1, 'Verhungert');
          }
        } else {
          starvationT.current = 0;
        }
      }
    }
    if (stateT.current > 0.1) {
      stateT.current = 0;
      onStateChange({
        health: health.current,
        hunger: hunger.current,
        saturation: saturation.current,
        hotbar: hotbar.current,
        selectedSlot: slot.current,
        armorSlots,
        pos: p.clone(),
        yaw: yaw.current,
        pitch: pitch.current,
        swing: swingCountRef.current,
        held: hotbar.current[slot.current] ?? BlockType.AIR,
      });
    }
  });

  const heldType = externalHotbar[externalSlot] ?? BlockType.AIR;
  return (
    <>
      <PlayerAvatar groupRef={avatarRef} armorSlots={armorSlots} heldType={heldType} />
      <group ref={handsRef} visible={!thirdPerson}>
        <group ref={rigRef} position={[0.4, -0.55, -0.3]}>
          <mesh position={[-0.03, 0.07, -0.13]} rotation={[0.4, 0, 0]}>
            <boxGeometry args={[0.14, 0.14, 0.55]} />
            <meshStandardMaterial color="#b9855c" />
          </mesh>
          {heldType === BlockType.BOW && (
            <group ref={bowHandRef} position={[0.02, 0.26, -0.28]}>
              <BowModel chargeRef={bowChargeRef} releasedAtRef={bowReleasedAtRef} hasArrowRef={bowHasArrowRef} />
            </group>
          )}
          {heldType !== BlockType.AIR && heldType !== BlockType.BOW && (
            <group position={[0.02, 0.22, -0.3]}>
              <HeldItemModel type={heldType} />
            </group>
          )}
        </group>
        {offhandValue !== BlockType.AIR && (
          <group position={[-0.42, -0.32, -0.6]}>
            <HeldItemModel type={offhandValue} />
          </group>
        )}
      </group>
    </>
  );
}
