
import { useSyncExternalStore } from 'react';

// Persönliche Einstellungen, die im Browser gespeichert werden (gelten für alle Welten).
export interface GameSettings {
  viewDistance: number;        // Chunks
  lodEnabled: boolean;         // Detailstufen (LOD) für entfernte Chunks nutzen
  fogEnabled: boolean;
  worldBorderEnabled: boolean;
  fov: number;                 // Grad
  masterVolume: number;        // 0..100
  lookSensitivity: number;     // Prozent (100 = Standard)
  renderScale: number;         // Render-Auflösung in Prozent der Bildschirm-Pixeldichte
  shadows: boolean;            // Schattenwurf (kostet viel Leistung)
  adaptiveResolution: boolean; // Auflösung automatisch senken, wenn das Spiel ruckelt
  showStats: boolean;          // F3-Debug-HUD
  gamma: number;               // Helligkeit in Prozent
  particles: boolean;          // Wetter- und Effektpartikel
  antialias: boolean;          // Kantenglättung (WebGL-Kontextoption)
  showCrosshair: boolean;
}

function detectTouchDevice(): boolean {
  try {
    if (typeof window === 'undefined') return false;
    return (
      window.matchMedia?.('(pointer: coarse)').matches === true ||
      'ontouchstart' in window ||
      (typeof navigator !== 'undefined' && navigator.maxTouchPoints > 0)
    );
  } catch {
    return false;
  }
}

export function getDevicePixelRatio(): number {
  return typeof window === 'undefined' ? 1 : Math.max(1, window.devicePixelRatio || 1);
}

export const SETTING_LIMITS = {
  viewDistance: { min: 3, max: 256 },
  fov: { min: 50, max: 110 },
  masterVolume: { min: 0, max: 100 },
  lookSensitivity: { min: 25, max: 200 },
  renderScale: { min: 40, max: 100 },
  gamma: { min: 50, max: 150 },
} as const;

// Voreinstellung nach Gerät: Touch-Geräte (iPad, Handy) rendern mit 1 Pixel pro CSS-Pixel,
// statt mit 2 oder 3. Das spart bis zu 4x bzw. 9x Pixelarbeit für die Grafikkarte.
function defaultRenderScale(): number {
  const ratio = getDevicePixelRatio();
  const target = detectTouchDevice() ? 1 : Math.min(ratio, 1.5);
  const limits = SETTING_LIMITS.renderScale;
  return Math.max(limits.min, Math.min(limits.max, Math.round((target / ratio) * 100)));
}

export const DEFAULT_SETTINGS: GameSettings = {
  viewDistance: 16,
  lodEnabled: true,
  fogEnabled: true,
  worldBorderEnabled: true,
  fov: 75,
  masterVolume: 100,
  lookSensitivity: 100,
  renderScale: defaultRenderScale(),
  shadows: !detectTouchDevice(),
  adaptiveResolution: true,
  showStats: false,
  gamma: 100,
  particles: true,
  antialias: true,
  showCrosshair: true,
};

const STORAGE_KEY = 'tipecraft.settings.v1';

function clampNumber(value: unknown, min: number, max: number, fallback: number): number {
  if (typeof value !== 'number' || !Number.isFinite(value)) return fallback;
  return Math.max(min, Math.min(max, Math.round(value)));
}

function bool(value: unknown, fallback: boolean): boolean {
  return typeof value === 'boolean' ? value : fallback;
}

function sanitize(raw: unknown): GameSettings {
  const src = typeof raw === 'object' && raw !== null ? (raw as Record<string, unknown>) : {};
  const limits = SETTING_LIMITS;
  return {
    viewDistance: clampNumber(src.viewDistance, limits.viewDistance.min, limits.viewDistance.max, DEFAULT_SETTINGS.viewDistance),
    lodEnabled: bool(src.lodEnabled, DEFAULT_SETTINGS.lodEnabled),
    fogEnabled: bool(src.fogEnabled, DEFAULT_SETTINGS.fogEnabled),
    worldBorderEnabled: bool(src.worldBorderEnabled, DEFAULT_SETTINGS.worldBorderEnabled),
    fov: clampNumber(src.fov, limits.fov.min, limits.fov.max, DEFAULT_SETTINGS.fov),
    masterVolume: clampNumber(src.masterVolume, limits.masterVolume.min, limits.masterVolume.max, DEFAULT_SETTINGS.masterVolume),
    lookSensitivity: clampNumber(src.lookSensitivity, limits.lookSensitivity.min, limits.lookSensitivity.max, DEFAULT_SETTINGS.lookSensitivity),
    renderScale: clampNumber(src.renderScale, limits.renderScale.min, limits.renderScale.max, DEFAULT_SETTINGS.renderScale),
    shadows: bool(src.shadows, DEFAULT_SETTINGS.shadows),
    adaptiveResolution: bool(src.adaptiveResolution, DEFAULT_SETTINGS.adaptiveResolution),
    showStats: bool(src.showStats, DEFAULT_SETTINGS.showStats),
    gamma: clampNumber(src.gamma, limits.gamma.min, limits.gamma.max, DEFAULT_SETTINGS.gamma),
    particles: bool(src.particles, DEFAULT_SETTINGS.particles),
    antialias: bool(src.antialias, DEFAULT_SETTINGS.antialias),
    showCrosshair: bool(src.showCrosshair, DEFAULT_SETTINGS.showCrosshair),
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

/** Tatsächliche Render-Pixeldichte (Bildschirm-Pixeldichte x eingestellte Auflösung). */
export function getRenderPixelRatio(settings: GameSettings = current): number {
  return Math.max(0.4, getDevicePixelRatio() * (settings.renderScale / 100));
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

