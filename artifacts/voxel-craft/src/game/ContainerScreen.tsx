import { useCallback, useEffect, useRef, useState, type ReactNode } from 'react';
import { BLOCK_NAMES } from './blocks';
import {
  clickSlot, distribute, gatherToCursor, insertStack, returnCursor, swapWithHotbar, INV_ALL,
  type ContainerState, type Groups, type Rules,
} from './containerEngine';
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
  rightMode: boolean;
}

interface ContainerScreenProps {
  title?: string;
  rules: Rules;
  initial: Groups;
  /** nach jeder Nutzer-Aktion: neue Slot-Gruppen speichern */
  onCommit: (groups: Groups) => void;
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
}: ContainerScreenProps) {
  useIconVersion();
  const [state, setStateRaw] = useState<ContainerState>(() => ({
    groups: rules.recompute ? rules.recompute(initial) : initial, cursor: null,
  }));
  const stateRef = useRef(state);
  const [rightMode, setRightMode] = useState(false);
  const rightModeRef = useRef(false);
  rightModeRef.current = rightMode;
  const live = useRef({ onCommit, onSimulate, rules, returnOnClose });
  live.current = { onCommit, onSimulate, rules, returnOnClose };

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
    if (commit) live.current.onCommit(next.groups);
  }, []);

  const update = useCallback((fn: (s: ContainerState) => ContainerState) => {
    setState(fn(stateRef.current), true);
  }, [setState]);

  // Ofen & Co.: Simulation
  useEffect(() => {
    if (!tick) return;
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
  }, [tick, setState]);

  // Beim Schließen: Cursor-Stack zurück ins Inventar
  useEffect(() => () => {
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
    live.current.onCommit(r.recompute ? r.recompute(result.groups) : result.groups);
  }, []);

  const finishDrag = useCallback(() => {
    const d = drag.current;
    drag.current = null;
    if (!d) return;
    const rulesNow = live.current.rules;
    if (d.keys.length <= 1) {
      const k = d.keys[0];
      if (k) setState(clickSlot(stateRef.current, rulesNow, k.group, k.index, d.button, false), true);
    } else {
      setState(distribute(stateRef.current, rulesNow, d.keys, d.button), true);
    }
  }, [setState]);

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
        setState(swapWithHotbar(stateRef.current, live.current.rules, h.group, h.index, Number(digit[1]) - 1), true);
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
  }, [finishDrag, setState]);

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
        setState(gatherToCursor(current, live.current.rules), true);
        return;
      }
      lastClick.current = { key: id, time: now };
      if (current.cursor && !e.shiftKey && !def?.takeOnly) {
        drag.current = { button, keys: [{ group, index }] };
        return; // wird beim Loslassen ausgeführt (Klick oder Verteilen)
      }
      setState(clickSlot(current, live.current.rules, group, index, button, e.shiftKey), true);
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
        {children({ groups: state.groups, cursor: state.cursor, slot, update, rightMode })}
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
