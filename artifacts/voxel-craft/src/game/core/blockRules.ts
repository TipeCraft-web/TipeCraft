/**
 * Regeln für Abbauen und Platzieren (Reichweite, Sichtlinie, Werkzeug, Abbauzeit, Platzierung).
 * Reine Funktionen ohne three.js – der Server prüft damit jede Eingabe des Clients.
 */
import {
  BlockType, canHarvestBlockWithTool, getBlockDrop, getBlockHardness, getMiningSpeedMultiplier,
  isLavaBlock, isPlaceableBlock, isSolid, isWaterBlock,
} from '../blocks';
import { dependentsOf, resolvePlacement } from '../blockShapes';
import type { GameMode, Vec3 } from './protocol';

export const PLAYER_WIDTH = 0.58;
export const PLAYER_HEIGHT = 1.8;
export const EYE_HEIGHT = 1.6;
export const MAX_REACH_CREATIVE = 8;
export const MAX_REACH_SURVIVAL = 4;
/** Toleranz für Positions-Verzögerung (Pose-Pakete kommen nur ~10× pro Sekunde). */
export const REACH_SLACK = 1.75;
/** Anteil der Abbauzeit, der serverseitig mindestens vergangen sein muss (Latenz-Toleranz). */
export const BREAK_TIME_TOLERANCE = 0.85;

export interface WorldAccess {
  getBlock(x: number, y: number, z: number): BlockType;
  setBlock(x: number, y: number, z: number, type: BlockType): void;
  /** Name der Struktur, wenn an dieser Stelle eine Loot-Truhe generiert wurde */
  structureChestAt?(x: number, y: number, z: number): string | null;
  /** Grenzen der Welt */
  isInside?(x: number, y: number, z: number): boolean;
}

export const reachFor = (mode: GameMode): number => (mode === 'CREATIVE' ? MAX_REACH_CREATIVE : MAX_REACH_SURVIVAL);

export const eyeOf = (pose: Vec3): Vec3 => ({ x: pose.x, y: pose.y + EYE_HEIGHT, z: pose.z });

/** Abstand vom Auge zum nächsten Punkt des Blocks. */
export function distanceToBlock(eye: Vec3, bx: number, by: number, bz: number): number {
  const dx = Math.max(bx - eye.x, 0, eye.x - (bx + 1));
  const dy = Math.max(by - eye.y, 0, eye.y - (by + 1));
  const dz = Math.max(bz - eye.z, 0, eye.z - (bz + 1));
  return Math.hypot(dx, dy, dz);
}

export function inReach(pose: Vec3, mode: GameMode, bx: number, by: number, bz: number): boolean {
  return distanceToBlock(eyeOf(pose), bx, by, bz) <= reachFor(mode) + REACH_SLACK;
}

/** Läuft von `from` nach `to`; false, wenn dazwischen ein fester Block liegt. */
function segmentClear(
  world: WorldAccess, from: Vec3, to: Vec3, targetCell: [number, number, number],
): boolean {
  const dx = to.x - from.x, dy = to.y - from.y, dz = to.z - from.z;
  const length = Math.hypot(dx, dy, dz);
  if (length < 1e-6) return true;
  const sx = Math.sign(dx), sy = Math.sign(dy), sz = Math.sign(dz);
  let cx = Math.floor(from.x), cy = Math.floor(from.y), cz = Math.floor(from.z);
  const startCell = [cx, cy, cz];
  const tdx = dx !== 0 ? Math.abs(length / dx) : Infinity;
  const tdy = dy !== 0 ? Math.abs(length / dy) : Infinity;
  const tdz = dz !== 0 ? Math.abs(length / dz) : Infinity;
  let tx = dx !== 0 ? ((sx > 0 ? cx + 1 - from.x : from.x - cx) * tdx) : Infinity;
  let ty = dy !== 0 ? ((sy > 0 ? cy + 1 - from.y : from.y - cy) * tdy) : Infinity;
  let tz = dz !== 0 ? ((sz > 0 ? cz + 1 - from.z : from.z - cz) * tdz) : Infinity;
  for (let step = 0; step < 64; step++) {
    const isStart = cx === startCell[0] && cy === startCell[1] && cz === startCell[2];
    const isTarget = cx === targetCell[0] && cy === targetCell[1] && cz === targetCell[2];
    if (isTarget) return true;
    if (!isStart && isSolid(world.getBlock(cx, cy, cz))) return false;
    if (tx < ty && tx < tz) { if (tx > length) return true; cx += sx; tx += tdx; }
    else if (ty < tz) { if (ty > length) return true; cy += sy; ty += tdy; }
    else { if (tz > length) return true; cz += sz; tz += tdz; }
  }
  return false;
}

/** Sichtlinie zum Block: Mitte oder eine der sechs Flächenmitten muss frei erreichbar sein. */
export function hasLineOfSight(world: WorldAccess, eye: Vec3, bx: number, by: number, bz: number): boolean {
  const e = 0.02;
  const points: Vec3[] = [
    { x: bx + 0.5, y: by + 0.5, z: bz + 0.5 },
    { x: bx + 0.5, y: by + 1 - e, z: bz + 0.5 }, { x: bx + 0.5, y: by + e, z: bz + 0.5 },
    { x: bx + e, y: by + 0.5, z: bz + 0.5 }, { x: bx + 1 - e, y: by + 0.5, z: bz + 0.5 },
    { x: bx + 0.5, y: by + 0.5, z: bz + e }, { x: bx + 0.5, y: by + 0.5, z: bz + 1 - e },
  ];
  return points.some(point => segmentClear(world, eye, point, [bx, by, bz]));
}

export function breakDurationMs(block: BlockType, held: BlockType): number {
  return getBlockHardness(block) * 1_000 / getMiningSpeedMultiplier(block, held);
}

/** Welche Welt-Blöcke dürfen überhaupt abgebaut werden? */
export function isBreakable(block: BlockType, mode: GameMode): boolean {
  if (block === BlockType.AIR) return false;
  if (mode === 'SURVIVAL') return Number.isFinite(getBlockHardness(block)) && block !== BlockType.BEDROCK;
  return true;
}

/** Item, das beim Abbauen entsteht (null = nichts). */
export function harvestDrop(block: BlockType, held: BlockType, mode: GameMode): BlockType | null {
  if (mode !== 'SURVIVAL') return null;
  if (!canHarvestBlockWithTool(block, held)) return null;
  const drop = getBlockDrop(block);
  return drop === BlockType.AIR ? null : drop;
}

/** Lose Pflanzen/Fackeln, die ohne ihren Block nicht stehen bleiben. */
export function dependentBlocks(world: WorldAccess, x: number, y: number, z: number): [number, number, number][] {
  return dependentsOf(x, y, z, (a, b, c) => world.getBlock(a, b, c)).map(([dx, dy, dz]) => [dx, dy, dz]);
}

export interface PlacementInput {
  held: BlockType;
  hit: Vec3;
  normal: Vec3;
  /** Spielerposition (Füße) – verhindert, dass man sich selbst einmauert */
  pose: Vec3;
}

/** Zielblock und neuen Blocktyp für eine Platzierung bestimmen; null = nicht erlaubt. */
export function planPlacement(
  world: WorldAccess, input: PlacementInput,
): { x: number; y: number; z: number; type: BlockType } | null {
  const { held, hit, normal, pose } = input;
  if (!isPlaceableBlock(held)) return null;
  const px = hit.x + normal.x, py = hit.y + normal.y, pz = hit.z + normal.z;
  const current = world.getBlock(px, py, pz);
  const free = current === BlockType.AIR || isWaterBlock(current) || isLavaBlock(current);
  if (!free) return null;
  const placed = resolvePlacement(held, px, py, pz, normal, (a, b, c) => world.getBlock(a, b, c));
  if (placed === null) return null;
  if (isSolid(placed)) {
    const hw = PLAYER_WIDTH / 2;
    const inside = px >= Math.floor(pose.x - hw) && px <= Math.floor(pose.x + hw - 0.001) &&
      py >= Math.floor(pose.y) && py <= Math.floor(pose.y + PLAYER_HEIGHT - 0.001) &&
      pz >= Math.floor(pose.z - hw) && pz <= Math.floor(pose.z + hw - 0.001);
    if (inside) return null;
  }
  return { x: px, y: py, z: pz, type: placed };
}
