/** Gezündete TNT (Anzeige) und lokale Explosion für Einzelspieler / Web-Welten. */
import { useSyncExternalStore } from 'react';
import { BlockType } from './blocks';
import { worldManager } from './worldGen';
import { chainFuseMs, computeExplosion, MAX_PRIMED, TNT_FUSE_MS, type Pos } from './explosion';

export interface Primed { id: number; x: number; y: number; z: number; until: number }

let primed: Primed[] = [];
let nextId = 1;
let generation = 0;
const listeners = new Set<() => void>();
const emit = (next: Primed[]) => { primed = next; listeners.forEach(fn => fn()); };

export const usePrimedTnt = () => useSyncExternalStore(
  fn => { listeners.add(fn); return () => listeners.delete(fn); },
  () => primed,
);

export function showPrimed(x: number, y: number, z: number, fuse: number): void {
  const item = { id: nextId++, x, y, z, until: performance.now() + fuse };
  emit([...primed, item]);
  window.setTimeout(() => emit(primed.filter(p => p !== item)), fuse);
}

export function resetTnt(): void {
  generation++;
  emit([]);
}

export interface LocalTntHooks {
  setBlock: (x: number, y: number, z: number, type: BlockType) => void;
  primed: (x: number, y: number, z: number, fuse: number) => void;
  exploded: (x: number, y: number, z: number) => void;
}

/** Ohne 24/7-Server ist der zündende Client zuständig. */
export function igniteLocal(x: number, y: number, z: number, hooks: LocalTntHooks, fuse = TNT_FUSE_MS): void {
  if (worldManager.getBlock(x, y, z) !== BlockType.TNT || primed.length >= MAX_PRIMED) return;
  hooks.setBlock(x, y, z, BlockType.AIR);
  showPrimed(x, y, z, fuse);
  hooks.primed(x, y, z, fuse);
  const started = generation;
  window.setTimeout(() => {
    if (started !== generation) return;
    const { destroyed, chain } = computeExplosion(x, y, z, (a, b, c) => worldManager.getBlock(a, b, c));
    destroyed.forEach((p: Pos) => hooks.setBlock(...p, BlockType.AIR));
    chain.forEach(p => igniteLocal(...p, hooks, chainFuseMs()));
    hooks.exploded(x, y, z);
  }, fuse);
}
