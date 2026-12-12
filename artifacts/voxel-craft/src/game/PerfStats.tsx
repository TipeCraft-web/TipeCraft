import { useEffect, useRef } from 'react';
import { useFrame, useThree } from '@react-three/fiber';
import * as THREE from 'three';
import { getBiomeAt, worldManager } from './worldGen';
import { BIOME_DEFS } from './biomes';
import { useSettings } from './settings';
import { getLivingAnimalCount } from './Animals';
import { getMobs } from './mobSystem';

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

interface PerfStatsProps {
  playerPosRef: React.MutableRefObject<{ x: number; y: number; z: number }>;
  dayTimeRef: React.MutableRefObject<number>;
  entityCount: number;
}

interface WeatherWindow extends Window {
  __getWeather?: () => 'clear' | 'rain';
}

export function PerfStats({ playerPosRef, dayTimeRef, entityCount }: PerfStatsProps) {
  const { gl, camera } = useThree();
  const settings = useSettings();
  const leftColumn = useRef<HTMLDivElement | null>(null);
  const rightColumn = useRef<HTMLDivElement | null>(null);
  const acc = useRef({ time: 0, frames: 0 });
  const direction = useRef(new THREE.Vector3());

  useEffect(() => {
    const element = document.createElement('div');
    element.setAttribute('data-no-look', '1');
    Object.assign(element.style, {
      position: 'fixed', top: '54px', left: '10px', right: '10px', zIndex: '45',
      display: 'grid', gridTemplateColumns: 'minmax(0, 1fr) minmax(0, 1fr)', gap: '12px',
      color: '#e8e8e8', font: '11px/1.4 "Courier New", monospace',
      pointerEvents: 'none', textShadow: '1px 1px #000',
    });
    const left = document.createElement('div');
    const right = document.createElement('div');
    Object.assign(left.style, {
      display: 'flex', flexDirection: 'column', alignItems: 'flex-start', overflow: 'hidden',
    });
    Object.assign(right.style, {
      display: 'flex', flexDirection: 'column', alignItems: 'flex-end', overflow: 'hidden',
    });
    element.append(left, right);
    document.body.appendChild(element);
    const positionBelowHud = () => {
      const hudBottom = Array.from(document.querySelectorAll<HTMLElement>(
        '[data-top-hud-toolbar], [data-hud-world-warning]',
      )).reduce((bottom, hudElement) => {
        return Math.max(bottom, hudElement.getBoundingClientRect().bottom);
      }, 46);
      element.style.top = `${Math.max(54, hudBottom + 8)}px`;
    };
    const observer = new MutationObserver(positionBelowHud);
    observer.observe(document.body, { childList: true, subtree: true });
    window.addEventListener('resize', positionBelowHud);
    positionBelowHud();
    leftColumn.current = left;
    rightColumn.current = right;
    return () => {
      observer.disconnect();
      window.removeEventListener('resize', positionBelowHud);
      element.remove();
      leftColumn.current = null;
      rightColumn.current = null;
    };
  }, []);

  useFrame((_, delta) => {
    const a = acc.current;
    a.time += delta;
    a.frames += 1;
    if (a.time < 0.5 || !leftColumn.current || !rightColumn.current) return;

    const fps = a.frames / a.time;
    const info = gl.info;
    const pos = playerPosRef.current;
    const chunkX = Math.floor(pos.x / 16);
    const chunkZ = Math.floor(pos.z / 16);
    const localX = ((pos.x % 16) + 16) % 16;
    const localZ = ((pos.z % 16) + 16) % 16;
    camera.getWorldDirection(direction.current);
    const facingIndex = ((Math.round(
      Math.atan2(direction.current.x, -direction.current.z) / (Math.PI / 2),
    ) % 4) + 4) % 4;
    const facing = ['Norden', 'Osten', 'Süden', 'Westen'][facingIndex];
    const timeMinutes = Math.floor((((dayTimeRef.current % 1) + 1) % 1) * 24 * 60);
    const timeLabel = `${String(Math.floor(timeMinutes / 60)).padStart(2, '0')}:${String(timeMinutes % 60).padStart(2, '0')}`;
    const weather = (window as WeatherWindow).__getWeather?.() ?? 'clear';
    const heap = (performance as Performance & { memory?: { usedJSHeapSize: number } }).memory;

    const leftLines = [
      'TipeCraft (WebGL)',
      `FPS: ${Math.round(fps)}`,
      `Draw-Calls: ${info.render.calls}`,
      `Auflösung: ${gl.domElement.width} x ${gl.domElement.height}`,
      `Chunk X/Z: ${chunkX} / ${chunkZ}`,
      `Position im Chunk: ${localX.toFixed(1)} / ${localZ.toFixed(1)}`,
      `Biom: ${BIOME_DEFS[getBiomeAt(pos.x, pos.z)].name}`,
      `Blickrichtung: ${facing}`,
      `Tageszeit / Wetter: ${timeLabel} / ${weather === 'rain' ? 'Regen' : 'Klar'}`,
    ];
    const rightLines = [
      'GRAFIK / WELT',
      `Sichtweite: ${settings.viewDistance} Chunks`,
      `Schatten: ${settings.shadows ? 'AN' : 'AUS'}`,
      `Auflösung: ${settings.renderScale} % (${gl.getPixelRatio().toFixed(2)}x)`,
      `Gamma: ${settings.gamma} %`,
      `Partikel: ${settings.particles ? 'AN' : 'AUS'}  AA: ${settings.antialias ? 'AN' : 'AUS'}`,
      `Geladene Chunks: ${worldManager.chunks.size}`,
      `Entities: ${entityCount + getLivingAnimalCount() + getMobs().filter(mob => mob.state !== 'dead').length}`,
      ...(heap ? [`JS Heap: ${(heap.usedJSHeapSize / 1048576).toFixed(1)} MB`] : []),
    ];
    const renderLines = (column: HTMLDivElement, lines: string[]) => {
      column.replaceChildren(...lines.map(text => {
        const line = document.createElement('span');
        line.textContent = text;
        Object.assign(line.style, {
          display: 'inline-block', width: 'fit-content', maxWidth: '100%',
          boxSizing: 'border-box', padding: '2px 6px',
          background: 'rgba(0,0,0,0.45)', whiteSpace: 'pre-wrap',
          overflowWrap: 'anywhere',
        });
        return line;
      }));
    };
    renderLines(leftColumn.current, leftLines);
    renderLines(rightColumn.current, rightLines);
    a.time = 0;
    a.frames = 0;
  });

  return null;
}
