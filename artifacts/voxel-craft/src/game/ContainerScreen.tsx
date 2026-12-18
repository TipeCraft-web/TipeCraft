import { useCallback, useEffect, useRef, useState, type ReactNode } from 'react';
import { BLOCK_NAMES } from './blocks';
import {
  insertStack, returnCursor, INV_ALL,
  type ContainerState, type Groups, type Rules,
} from './containerEngine';
import { applyAction } from './core/containerRules';
import type { ContainerAction, FurnaceExtra, GameMode, RemoteWindow } from './core/protocol';
import { useIconVersion } from './itemIcons';
import { Backdrop, ItemView, Label, SlotBox, UI_FONT, panelStyle } from './uiKit';
import type { InventorySlot } from './inventoryModel';

export interface ScreenApi {
  groups: Groups;
  cursor: InventorySlot;
  /** rendert einen Slot (Klick-/Drag-/Hover-Logik inklusive) */
  slot: (group: string, index: number, opts?: { big?: boolean; ghost?: ReactNode }) => ReactNode;
  /** beliebige Zustandsänderung (z. B. Rezeptbuch-Befüllung, Creative-Palette) */
  update: (fn: (state: ContainerState) => ContainerState) => void;
  /** Aktion ausführen: lokal vorhersagen und (bei Server-Fenstern) an den Server schicken */
  act: (action: ContainerAction) => void;
  /** Ofen-Fortschritt vom Server (nur Server-Fenster) */
  extra: FurnaceExtra | null;
  rightMode: boolean;
}

interface ContainerScreenProps {
  title?: string;
  rules: Rules;
  initial: Groups;
  /** nach jeder Nutzer-Aktion: neue Slot-Gruppen speichern (nur ohne Server-Fenster) */
  onCommit?: (groups: Groups) => void;
  /** Fenster, das der Server verwaltet: Aktionen gehen als Absicht an den Server */
  remote?: RemoteWindow;
  mode?: GameMode;
  gridSize?: number;
  onClose: () => void;
  /** periodische Simulation (Ofen) – gibt neue Gruppen zurück oder null */
  /** Gruppen (z. B. Crafting-Gitter), deren Inhalt beim Schließen ins Inventar zurückgelegt wird */
  returnOnClose?: string[];
  tick?: (groups: Groups, seconds: number) => Groups | null;
  onSimulate?: (groups: Groups) => void;
  children: (api: ScreenApi) => ReactNode;
}

const isTouchDevice = () =>
  typeof window !== 'undefined' && typeof window.matchMedia === 'function' &&
  window.matchMedia('(pointer: coarse)').matches;

export default function ContainerScreen({
  title, rules, initial, onCommit, onClose, tick, onSimulate, returnOnClose, children,
  remote, mode = 'SURVIVAL', gridSize = 2,
}: ContainerScreenProps) {
  useIconVersion();
  const [state, setStateRaw] = useState<ContainerState>(() => ({
    groups: rules.recompute ? rules.recompute(initial) : initial, cursor: null,
  }));
  const stateRef = useRef(state);
  const [rightMode, setRightMode] = useState(false);
  const rightModeRef = useRef(false);
  rightModeRef.current = rightMode;
  const live = useRef({ onCommit, onSimulate, rules, returnOnClose, mode, gridSize });
  live.current = { onCommit, onSimulate, rules, returnOnClose, mode, gridSize };
  const lastSeq = useRef(0);
  const [extra, setExtra] = useState<FurnaceExtra | null>(remote?.initial.extra ?? null);

  const hover = useRef<{ group: string; index: number } | null>(null);
  const [hoverStack, setHoverStack] = useState<InventorySlot>(null);
  const drag = useRef<{ button: 0 | 2; keys: { group: string; index: number }[] } | null>(null);
  const lastClick = useRef({ key: '', time: 0 });
  const mouse = useRef({ x: 0, y: 0 });
  const cursorEl = useRef<HTMLDivElement>(null);
  const tipEl = useRef<HTMLDivElement>(null);

  const setState = useCallback((next: ContainerState, commit: boolean) => {
    stateRef.current = next;
    setStateRaw(next);
    if (commit) live.current.onCommit?.(next.groups);
  }, []);

  const act = useCallback((action: ContainerAction) => {
    const next = applyAction(stateRef.current, live.current.rules, action, {
      mode: live.current.mode, gridSize: live.current.gridSize,
    });
    setState(next, !remote);
    if (remote) lastSeq.current = remote.send(action);
  }, [remote, setState]);

  // Server-Fenster: maßgeblichen Zustand übernehmen, sobald alle eigenen Aktionen bestätigt sind
  useEffect(() => {
    if (!remote) return;
    return remote.subscribe(update => {
      if (update.ack < lastSeq.current) return;
      const next = { groups: update.groups, cursor: update.cursor };
      stateRef.current = next;
      setStateRaw(next);
      setExtra(update.extra ?? null);
    });
  }, [remote]);

  const update = useCallback((fn: (s: ContainerState) => ContainerState) => {
    if (remote) return; // Server-Fenster: nur über act()
    setState(fn(stateRef.current), true);
  }, [remote, setState]);

  // Ofen & Co.: Simulation
  useEffect(() => {
    if (!tick || remote) return;
    let last = performance.now();
    const id = window.setInterval(() => {
      const now = performance.now();
      const seconds = Math.min(0.5, (now - last) / 1000);
      last = now;
      const next = tick(stateRef.current.groups, seconds);
      if (next) {
        setState({ ...stateRef.current, groups: next }, false);
        live.current.onSimulate?.(next);
      }
    }, 100);
    return () => window.clearInterval(id);
  }, [tick, remote, setState]);

  // Beim Schließen: Cursor-Stack zurück ins Inventar
  useEffect(() => () => {
    if (remote) return; // der Server legt Cursor und Gitter beim Schließen zurück
    const { rules: r, returnOnClose: back } = live.current;
    let result = returnCursor(stateRef.current, r, INV_ALL);
    for (const group of back ?? []) {
      for (let i = 0; i < (result.groups[group]?.length ?? 0); i++) {
        const stack = result.groups[group][i];
        if (!stack) continue;
        const inserted = insertStack(result.groups, r, INV_ALL, stack);
        const groups = { ...inserted.groups, [group]: [...inserted.groups[group]] };
        groups[group][i] = inserted.rest;
        result = { ...result, groups };
      }
    }
    live.current.onCommit?.(r.recompute ? r.recompute(result.groups) : result.groups);
  }, []); // eslint-disable-line react-hooks/exhaustive-deps

  const finishDrag = useCallback(() => {
    const d = drag.current;
    drag.current = null;
    if (!d) return;
    if (d.keys.length <= 1) {
      const k = d.keys[0];
      if (k) act({ k: 'click', group: k.group, index: k.index, button: d.button, shift: false });
    } else {
      act({ k: 'distribute', keys: d.keys, button: d.button });
    }
  }, [act]);

  useEffect(() => {
    const move = (e: PointerEvent) => {
      mouse.current = { x: e.clientX, y: e.clientY };
      if (cursorEl.current) cursorEl.current.style.transform = `translate(${e.clientX + 6}px, ${e.clientY + 6}px)`;
      if (tipEl.current) tipEl.current.style.transform = `translate(${e.clientX + 14}px, ${e.clientY - 28}px)`;
    };
    const up = () => finishDrag();
    const key = (e: KeyboardEvent) => {
      const digit = /^Digit([1-9])$/.exec(e.code);
      const h = hover.current;
      if (digit && h) {
        e.preventDefault();
        act({ k: 'swap', group: h.group, index: h.index, hotbar: Number(digit[1]) - 1 });
      }
    };
    window.addEventListener('pointermove', move);
    window.addEventListener('pointerup', up);
    window.addEventListener('keydown', key);
    return () => {
      window.removeEventListener('pointermove', move);
      window.removeEventListener('pointerup', up);
      window.removeEventListener('keydown', key);
    };
  }, [finishDrag, act]);

  const slot = (group: string, index: number, opts?: { big?: boolean; ghost?: ReactNode }) => {
    const stack = state.groups[group]?.[index] ?? null;
    const onDown = (e: React.PointerEvent) => {
      e.preventDefault();
      e.stopPropagation();
      const button: 0 | 2 = e.button === 2 || (e.pointerType === 'touch' && rightModeRef.current) ? 2 : 0;
      const current = stateRef.current;
      const def = live.current.rules.defs[group];
      const id = `${group}:${index}`;
      const now = performance.now();
      // Doppelklick: alles Gleiche einsammeln
      if (button === 0 && current.cursor && lastClick.current.key === id && now - lastClick.current.time < 320 && !e.shiftKey) {
        lastClick.current = { key: '', time: 0 };
        act({ k: 'gather' });
        return;
      }
      lastClick.current = { key: id, time: now };
      if (current.cursor && !e.shiftKey && !def?.takeOnly) {
        drag.current = { button, keys: [{ group, index }] };
        return; // wird beim Loslassen ausgeführt (Klick oder Verteilen)
      }
      act({ k: 'click', group, index, button, shift: e.shiftKey });
    };
    const onEnter = () => {
      hover.current = { group, index };
      setHoverStack(stateRef.current.groups[group]?.[index] ?? null);
      const d = drag.current;
      if (d && !d.keys.some(k => k.group === group && k.index === index)) {
        const def = live.current.rules.defs[group];
        const target = stateRef.current.groups[group]?.[index] ?? null;
        const cur = stateRef.current.cursor;
        if (!def?.takeOnly && cur && (!target || target.type === cur.type)) d.keys.push({ group, index });
      }
    };
    const onLeave = () => {
      if (hover.current?.group === group && hover.current.index === index) hover.current = null;
      setHoverStack(null);
    };
    const inDrag = drag.current?.keys.some(k => k.group === group && k.index === index) && drag.current.keys.length > 1;
    return (
      <SlotBox
        key={`${group}:${index}`}
        stack={stack}
        big={opts?.big}
        ghost={opts?.ghost}
        highlight={Boolean(inDrag)}
        onPointerDown={onDown}
        onPointerEnter={onEnter}
        onPointerLeave={onLeave}
      />
    );
  };

  return (
    <Backdrop onClose={() => { if (!stateRef.current.cursor) onClose(); }}>
      <div
        role="button"
        aria-label="Schließen"
        data-touch-btn="1"
        data-no-look="1"
        onPointerDown={e => { e.preventDefault(); e.stopPropagation(); onClose(); }}
        onClick={e => e.stopPropagation()}
        style={{
          position: 'fixed', top: 'max(10px, env(safe-area-inset-top))', left: 'max(10px, env(safe-area-inset-left))',
          width: 46, height: 46, zIndex: 95, display: 'flex', alignItems: 'center', justifyContent: 'center',
          background: '#c0392b', color: '#fff', fontFamily: UI_FONT, fontWeight: 700, fontSize: 28, lineHeight: 1,
          borderTop: '3px solid #ff8a7a', borderLeft: '3px solid #ff8a7a',
          borderBottom: '3px solid #6b1d14', borderRight: '3px solid #6b1d14',
          outline: '2px solid #000', cursor: 'pointer', userSelect: 'none', touchAction: 'none',
        }}
      >✕</div>
      <section data-no-look="1" onClick={e => e.stopPropagation()} style={panelStyle}>
        {title && <Label>{title}</Label>}
        {children({ groups: state.groups, cursor: state.cursor, slot, update, act, extra, rightMode })}
        {isTouchDevice() && (
          <div
            role="button"
            data-touch-btn="1"
            onPointerDown={e => { e.preventDefault(); e.stopPropagation(); setRightMode(v => !v); }}
            style={{
              marginTop: 8, padding: '6px 10px', textAlign: 'center', fontSize: 12, fontWeight: 700,
              background: rightMode ? '#5b8c3a' : '#8b8b8b', color: '#fff', cursor: 'pointer',
              border: '2px solid #373737', userSelect: 'none',
            }}
          >
            {rightMode ? 'Modus: Einzeln / Teilen' : 'Modus: Ganzer Stapel'}
          </div>
        )}
        <div style={{ height: 18, marginTop: 6, fontSize: 12, fontFamily: UI_FONT }}>
          {hoverStack ? (BLOCK_NAMES[hoverStack.type] ?? '?') : ''}
        </div>
      </section>

      {state.cursor && (
        <div
          ref={cursorEl}
          style={{
            position: 'fixed', left: 0, top: 0, pointerEvents: 'none', zIndex: 90,
            transform: `translate(${mouse.current.x + 6}px, ${mouse.current.y + 6}px)`,
          }}
        >
          <div style={{ position: 'relative', width: 34, height: 34 }}>
            <ItemView stack={state.cursor} size={30} />
          </div>
        </div>
      )}
      <div ref={tipEl} style={{ position: 'fixed', left: 0, top: 0, pointerEvents: 'none', zIndex: 91 }} />
    </Backdrop>
  );
}
