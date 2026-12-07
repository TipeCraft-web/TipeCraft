import { useSyncExternalStore } from 'react';

// Persönliche Einstellungen, die im Browser gespeichert werden (gelten für alle Welten).
export interface GameSettings {
  viewDistance: number;     // Chunks
  fogEnabled: boolean;
  worldBorderEnabled: boolean;
  fov: number;              // Grad
  masterVolume: number;     // 0..100
  lookSensitivity: number;  // Prozent (100 = Standard)
}

export const DEFAULT_SETTINGS: GameSettings = {
  viewDistance: 8,
  fogEnabled: true,
  worldBorderEnabled: true,
  fov: 75,
  masterVolume: 100,
  lookSensitivity: 100,
};

export const SETTING_LIMITS = {
  viewDistance: { min: 5, max: 32 },
  fov: { min: 50, max: 110 },
  masterVolume: { min: 0, max: 100 },
  lookSensitivity: { min: 25, max: 200 },
} as const;

const STORAGE_KEY = 'tipecraft.settings.v1';

function clampNumber(value: unknown, min: number, max: number, fallback: number): number {
  if (typeof value !== 'number' || !Number.isFinite(value)) return fallback;
  return Math.max(min, Math.min(max, Math.round(value)));
}

function sanitize(raw: unknown): GameSettings {
  const src = typeof raw === 'object' && raw !== null ? (raw as Record<string, unknown>) : {};
  const limits = SETTING_LIMITS;
  return {
    viewDistance: clampNumber(src.viewDistance, limits.viewDistance.min, limits.viewDistance.max, DEFAULT_SETTINGS.viewDistance),
    fogEnabled: typeof src.fogEnabled === 'boolean' ? src.fogEnabled : DEFAULT_SETTINGS.fogEnabled,
    worldBorderEnabled: typeof src.worldBorderEnabled === 'boolean' ? src.worldBorderEnabled : DEFAULT_SETTINGS.worldBorderEnabled,
    fov: clampNumber(src.fov, limits.fov.min, limits.fov.max, DEFAULT_SETTINGS.fov),
    masterVolume: clampNumber(src.masterVolume, limits.masterVolume.min, limits.masterVolume.max, DEFAULT_SETTINGS.masterVolume),
    lookSensitivity: clampNumber(src.lookSensitivity, limits.lookSensitivity.min, limits.lookSensitivity.max, DEFAULT_SETTINGS.lookSensitivity),
  };
}

function load(): GameSettings {
  try {
    const text = typeof localStorage === 'undefined' ? null : localStorage.getItem(STORAGE_KEY);
    return sanitize(text ? JSON.parse(text) : null);
  } catch {
    return { ...DEFAULT_SETTINGS };
  }
}

let current: GameSettings = load();
const listeners = new Set<() => void>();

export function getSettings(): GameSettings {
  return current;
}

export function updateSettings(patch: Partial<GameSettings>): void {
  const next = sanitize({ ...current, ...patch });
  if (JSON.stringify(next) === JSON.stringify(current)) return;
  current = next;
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(current));
  } catch {
    // Speichern nicht möglich (z. B. privater Modus) – Einstellung gilt trotzdem für diese Sitzung.
  }
  listeners.forEach(listener => listener());
}

export function subscribeSettings(listener: () => void): () => void {
  listeners.add(listener);
  return () => { listeners.delete(listener); };
}

export function useSettings(): GameSettings {
  return useSyncExternalStore(subscribeSettings, getSettings, getSettings);
}
