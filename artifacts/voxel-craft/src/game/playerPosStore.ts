import { useSyncExternalStore } from 'react';

// Block-Koordinaten des Spielers für die Anzeige (X/Y/Z).
// Eigener Mini-Speicher: nur die Koordinaten-Anzeige rendert neu, nicht das ganze Spiel.
export interface BlockPos { x: number; y: number; z: number }

let current: BlockPos = { x: 0, y: 0, z: 0 };
const listeners = new Set<() => void>();

export function setPlayerBlockPos(x: number, y: number, z: number): void {
  const bx = Math.floor(x);
  const by = Math.floor(y);
  const bz = Math.floor(z);
  if (bx === current.x && by === current.y && bz === current.z) return;
  current = { x: bx, y: by, z: bz };
  listeners.forEach(listener => listener());
}

export const getPlayerBlockPos = (): BlockPos => current;

function subscribe(listener: () => void): () => void {
  listeners.add(listener);
  return () => { listeners.delete(listener); };
}

function getSnapshot(): BlockPos {
  return current;
}

export function usePlayerBlockPos(): BlockPos {
  return useSyncExternalStore(subscribe, getSnapshot, getSnapshot);
}
