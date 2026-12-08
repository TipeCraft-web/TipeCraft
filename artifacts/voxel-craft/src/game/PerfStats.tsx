import { useEffect, useRef } from 'react';
import { useFrame, useThree } from '@react-three/fiber';
import { worldManager } from './worldGen';

// ── Automatische Auflösung ────────────────────────────────────────────────────
// Misst die Bildrate. Ruckelt das Spiel länger als 2 Sekunden (unter 40 FPS), sinkt die Render-Auflösung
// schrittweise (bis 0.5x). Läuft es lange stabil (über 56 FPS), steigt sie langsam zurück bis zum Wunschwert.
const MIN_RATIO = 0.5;

export function AdaptiveResolution({ enabled, maxRatio }: { enabled: boolean; maxRatio: number }) {
  const setDpr = useThree(state => state.setDpr);
  const state = useRef({ time: 0, frames: 0, slow: 0, fast: 0, ratio: maxRatio });

  useEffect(() => {
    // Wunschwert geändert (Regler oder Gerät): neu starten
    state.current = { time: 0, frames: 0, slow: 0, fast: 0, ratio: maxRatio };
    setDpr(maxRatio);
  }, [maxRatio, setDpr]);

  useFrame((_, delta) => {
    if (!enabled) return;
    const s = state.current;
    if (delta > 0.25) { // Pause, Tab-Wechsel oder Laderuckler: nicht mitzählen
      s.time = 0; s.frames = 0;
      return;
    }
    s.time += delta;
    s.frames += 1;
    if (s.time < 1) return;

    const fps = s.frames / s.time;
    s.time = 0;
    s.frames = 0;
    if (fps < 40) { s.slow += 1; s.fast = 0; }
    else if (fps > 56) { s.fast += 1; s.slow = 0; }
    else { s.slow = 0; s.fast = 0; }

    if (s.slow >= 2 && s.ratio > MIN_RATIO) {
      s.ratio = Math.max(MIN_RATIO, s.ratio * 0.8);
      s.slow = 0;
      setDpr(s.ratio);
    } else if (s.fast >= 6 && s.ratio < maxRatio) {
      s.ratio = Math.min(maxRatio, s.ratio * 1.15);
      s.fast = 0;
      setDpr(s.ratio);
    }
  });

  return null;
}

// ── Leistungsanzeige ──────────────────────────────────────────────────────────
function formatCount(value: number): string {
  if (value >= 1_000_000) return `${(value / 1_000_000).toFixed(1)}M`;
  if (value >= 1_000) return `${(value / 1_000).toFixed(1)}k`;
  return String(value);
}

export function PerfStats() {
  const gl = useThree(state => state.gl);
  const box = useRef<HTMLDivElement | null>(null);
  const acc = useRef({ time: 0, frames: 0, worst: 0 });

  useEffect(() => {
    const element = document.createElement('div');
    element.setAttribute('data-no-look', '1');
    Object.assign(element.style, {
      position: 'fixed', top: '8px', left: '50%', transform: 'translateX(-50%)', zIndex: '45',
      padding: '4px 8px', background: 'rgba(0,0,0,0.62)', color: '#d8ffd0',
      font: '11px/1.45 "Courier New", monospace', whiteSpace: 'pre', textAlign: 'center',
      pointerEvents: 'none', border: '1px solid rgba(255,255,255,0.25)',
    });
    element.textContent = 'Messe …';
    document.body.appendChild(element);
    box.current = element;
    return () => { element.remove(); box.current = null; };
  }, []);

  useFrame((_, delta) => {
    const a = acc.current;
    a.time += delta;
    a.frames += 1;
    if (delta > a.worst) a.worst = delta;
    if (a.time < 0.5 || !box.current) return;

    const fps = a.frames / a.time;
    const avgMs = (a.time / a.frames) * 1000;
    const info = gl.info;
    const heap = (performance as unknown as { memory?: { usedJSHeapSize: number } }).memory;
    box.current.textContent =
      `${Math.round(fps)} FPS  (Ø ${avgMs.toFixed(1)} ms, langsamstes Bild ${(a.worst * 1000).toFixed(0)} ms)\n` +
      `Draw-Calls ${info.render.calls}  Dreiecke ${formatCount(info.render.triangles)}\n` +
      `Chunks ${worldManager.chunks.size}  Auflösung ${gl.getPixelRatio().toFixed(2)}x  Schatten ${gl.shadowMap.enabled ? 'an' : 'aus'}` +
      (heap ? `\nSpeicher ${Math.round(heap.usedJSHeapSize / 1048576)} MB` : '');
    a.time = 0;
    a.frames = 0;
    a.worst = 0;
  });

  return null;
}
