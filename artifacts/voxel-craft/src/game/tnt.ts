/** Gezündete TNT (Anzeige, Physik, Sound) und lokale Explosion für Einzelspieler / Web-Welten. */
import { useSyncExternalStore } from 'react';
import { BlockType } from './blocks';
import { worldManager } from './worldGen';
import { chainFuseMs, computeExplosion, MAX_PRIMED, TNT_FUSE_MS, type Pos } from './explosion';

export interface Primed {
  id: number;
  x: number;
  y: number;
  z: number;
  vx: number;
  vy: number;
  vz: number;
  until: number;
}

export interface Velocity {
  vx: number;
  vy: number;
  vz: number;
}

// --- Web Audio API Sound-Generator (benötigt keine MP3/WAV-Dateien) ---
let audioCtx: AudioContext | null = null;
function getAudio(): AudioContext | null {
  if (typeof window === 'undefined') return null;
  if (!audioCtx) {
    audioCtx = new (window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext)();
  }
  if (audioCtx.state === 'suspended') audioCtx.resume();
  return audioCtx;
}

function playFuseSound(durationSec: number): void {
  const ctx = getAudio();
  if (!ctx) return;

  // Weißes Rauschen für das Zischen der Zündschnur
  const bufferSize = ctx.sampleRate * Math.min(durationSec, 4);
  const buffer = ctx.createBuffer(1, bufferSize, ctx.sampleRate);
  const data = buffer.getChannelData(0);
  for (let i = 0; i < bufferSize; i++) data[i] = Math.random() * 2 - 1;

  const noise = ctx.createBufferSource();
  noise.buffer = buffer;

  // Bandpass-Filter für den typischen "Zisch"-Klang
  const filter = ctx.createBiquadFilter();
  filter.type = 'bandpass';
  filter.frequency.value = 3500;
  filter.Q.value = 1.2;

  const gain = ctx.createGain();
  gain.gain.setValueAtTime(0.15, ctx.currentTime);
  gain.gain.exponentialRampToValueAtTime(0.01, ctx.currentTime + durationSec);

  noise.connect(filter).connect(gain).connect(ctx.destination);
  noise.start();
  noise.stop(ctx.currentTime + durationSec);
}

export function playExplosionSound(): void {
  const ctx = getAudio();
  if (!ctx) return;

  // 1. Tiefer Bass-Wumms (Oszillator)
  const osc = ctx.createOscillator();
  const oscGain = ctx.createGain();
  osc.type = 'triangle';
  osc.frequency.setValueAtTime(140, ctx.currentTime);
  osc.frequency.exponentialRampToValueAtTime(25, ctx.currentTime + 0.6);

  oscGain.gain.setValueAtTime(0.8, ctx.currentTime);
  oscGain.gain.exponentialRampToValueAtTime(0.01, ctx.currentTime + 0.65);

  osc.connect(oscGain).connect(ctx.destination);
  osc.start();
  osc.stop(ctx.currentTime + 0.65);

  // 2. Druckwelle / Grollen (Tiefpass-Rauschen)
  const bufferSize = ctx.sampleRate * 1.2;
  const buffer = ctx.createBuffer(1, bufferSize, ctx.sampleRate);
  const data = buffer.getChannelData(0);
  for (let i = 0; i < bufferSize; i++) data[i] = Math.random() * 2 - 1;

  const noise = ctx.createBufferSource();
  noise.buffer = buffer;

  const filter = ctx.createBiquadFilter();
  filter.type = 'lowpass';
  filter.frequency.setValueAtTime(800, ctx.currentTime);
  filter.frequency.exponentialRampToValueAtTime(80, ctx.currentTime + 1.1);

  const noiseGain = ctx.createGain();
  noiseGain.gain.setValueAtTime(0.7, ctx.currentTime);
  noiseGain.gain.exponentialRampToValueAtTime(0.01, ctx.currentTime + 1.2);

  noise.connect(filter).connect(noiseGain).connect(ctx.destination);
  noise.start();
  noise.stop(ctx.currentTime + 1.2);
}

// --- State & Physik-Loop ---
let primed: Primed[] = [];
let nextId = 1;
let generation = 0;
let rafId: number | null = null;
let lastTime = 0;

const GRAVITY = -22; // Blöcke pro Sekunde² (identisch zum Backend)
const listeners = new Set<() => void>();
const emit = (next: Primed[]) => {
  primed = next;
  listeners.forEach(fn => fn());
};

function tick(now: number): void {
  if (primed.length === 0) {
    rafId = null;
    return;
  }

  const dt = Math.min((now - lastTime) / 1000, 0.05); // Max 50ms Schrittweite gegen Lag-Spikes
  lastTime = now;

  const next = primed.map(p => {
    let { x, y, z, vx, vy, vz } = p;
    vy += GRAVITY * dt;
    x += vx * dt;
    y += vy * dt;
    z += vz * dt;

    // Bodenkollision prüfen
    const blockBelow = worldManager.getBlock(Math.floor(x), Math.floor(y), Math.floor(z));
    if (vy < 0 && blockBelow !== BlockType.AIR) {
      y = Math.floor(y) + 1; // Auf Oberkante des darunterliegenden Blocks setzen
      vy = 0;
      vx *= 0.7; // Bodenreibung
      vz *= 0.7;
    }

    return { ...p, x, y, z, vx, vy, vz };
  });

  emit(next);
  rafId = requestAnimationFrame(tick);
}

function ensureLoopRunning(): void {
  if (rafId === null && typeof window !== 'undefined') {
    lastTime = performance.now();
    rafId = requestAnimationFrame(tick);
  }
}

export const usePrimedTnt = () =>
  useSyncExternalStore(
    fn => {
      listeners.add(fn);
      return () => listeners.delete(fn);
    },
    () => primed,
  );

export function showPrimed(
  x: number,
  y: number,
  z: number,
  fuse: number,
  onDone?: (finalPos: { x: number; y: number; z: number }) => void,
  vel?: Velocity,
): void {
  const angle = Math.random() * Math.PI * 2;
  const item: Primed = {
    id: nextId++,
    x,
    y,
    z,
    // Nutzt Server-Velocity im Multiplayer, sonst Zufalls-Hüpfer im Singleplayer
    vx: vel ? vel.vx : Math.cos(angle) * 1.5,
    vy: vel ? vel.vy : 4.5,
    vz: vel ? vel.vz : Math.sin(angle) * 1.5,
    until: performance.now() + fuse,
  };

  const started = generation;
  playFuseSound(fuse / 1000);
  emit([...primed, item]);
  ensureLoopRunning();

  window.setTimeout(() => {
    if (started !== generation) return;
    // Aktuelle gefallene Position VOR dem Entfernen auslesen
    const current = primed.find(p => p.id === item.id) ?? item;
    emit(primed.filter(p => p.id !== item.id));
    onDone?.({ x: current.x, y: current.y, z: current.z });
  }, fuse);
}

export function resetTnt(): void {
  generation++;
  if (rafId !== null) {
    cancelAnimationFrame(rafId);
    rafId = null;
  }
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
  hooks.primed(x, y, z, fuse);

  showPrimed(x, y, z, fuse, finalPos => {
    const ex = Math.round(finalPos.x);
    const ey = Math.round(finalPos.y);
    const ez = Math.round(finalPos.z);

    playExplosionSound();

    const { destroyed, chain } = computeExplosion(ex, ey, ez, (a, b, c) => worldManager.getBlock(a, b, c));
    destroyed.forEach((p: Pos) => hooks.setBlock(...p, BlockType.AIR));
    chain.forEach(p => igniteLocal(...p, hooks, chainFuseMs()));
    hooks.exploded(ex, ey, ez);
  });
}
