import { useCallback, useEffect, useRef, useState } from 'react';
import { BlockType, BLOCK_NAMES } from './blocks';
import { blockSwatch } from './Inventory';
import {
  addItems, getMaxStackSize, type InventorySlot,
} from './inventoryModel';
import {
  COOK_SECONDS, FUEL_SECONDS, SMELT_RECIPES, canPlaceIn, clickStack, tickFurnace,
  type FurnaceContents, type SlotKind,
} from './furnaceModel';

export type { FurnaceContents } from './furnaceModel';

interface FurnaceUIProps {
  /** bereits migriert und aufgeholt (siehe Game.handleFurnaceOpen) */
  contents: FurnaceContents;
  inventorySlots: InventorySlot[];
  /** Nutzer-Aktion: Ofen + Inventar ändern sich */
  onChange: (contents: FurnaceContents, inventorySlots: InventorySlot[]) => void;
  /** reine Simulation (kein Re-Render des Spiels) */
  onSimulate: (contents: FurnaceContents) => void;
  onClose: () => void;
}

const SLOT = 44;

function Slot({
  stack, kind, onDown, onHover, highlight,
}: {
  stack: InventorySlot;
  kind: SlotKind;
  onDown: (e: React.PointerEvent) => void;
  onHover: (stack: InventorySlot) => void;
  highlight?: boolean;
}) {
  return (
    <div
      role="button"
      data-touch-btn="1"
      data-kind={kind}
      onPointerDown={onDown}
      onPointerEnter={() => onHover(stack)}
      onPointerLeave={() => onHover(null)}
      onContextMenu={e => e.preventDefault()}
      style={{
        width: SLOT, height: SLOT, boxSizing: 'border-box', flexShrink: 0, position: 'relative',
        background: highlight ? '#a9a9a9' : '#8b8b8b',
        borderTop: '2px solid #373737', borderLeft: '2px solid #373737',
        borderBottom: '2px solid #fff', borderRight: '2px solid #fff',
        display: 'flex', alignItems: 'center', justifyContent: 'center',
        cursor: 'pointer', userSelect: 'none', WebkitUserSelect: 'none', touchAction: 'none',
      }}
    >
      {stack && (
        <>
          <div style={blockSwatch(stack.type, 30)} />
          {stack.count > 1 && (
            <span style={{
              position: 'absolute', right: 2, bottom: 0, color: '#fff', fontWeight: 700, fontSize: 13,
              textShadow: '1px 1px 0 #3f3f3f', fontFamily: '"Courier New", monospace', pointerEvents: 'none',
            }}>{stack.count}</span>
          )}
        </>
      )}
    </div>
  );
}

function Flame({ fraction }: { fraction: number }) {
  return (
    <svg width="28" height="32" viewBox="0 0 14 16" style={{ imageRendering: 'pixelated' }}>
      <defs><clipPath id="flame-fill"><rect x="0" y={16 - 16 * fraction} width="14" height={16 * fraction} /></clipPath></defs>
      <path d="M7 0 C9 4 13 6 13 11 C13 14 10 16 7 16 C4 16 1 14 1 11 C1 8 3 7 4 5 C5 7 6 7 6 6 C6 4 6 2 7 0Z" fill="#3b3b3b" />
      <path clipPath="url(#flame-fill)" d="M7 0 C9 4 13 6 13 11 C13 14 10 16 7 16 C4 16 1 14 1 11 C1 8 3 7 4 5 C5 7 6 7 6 6 C6 4 6 2 7 0Z" fill="#ff8a1c" />
    </svg>
  );
}

function Arrow({ fraction }: { fraction: number }) {
  return (
    <svg width="44" height="32" viewBox="0 0 22 16">
      <defs><clipPath id="arrow-fill"><rect x="0" y="0" width={22 * fraction} height="16" /></clipPath></defs>
      <path d="M0 5 H13 V0 L22 8 L13 16 V11 H0Z" fill="#3b3b3b" />
      <path clipPath="url(#arrow-fill)" d="M0 5 H13 V0 L22 8 L13 16 V11 H0Z" fill="#f4f4f4" />
    </svg>
  );
}

export default function FurnaceUI({ contents, inventorySlots, onChange, onSimulate, onClose }: FurnaceUIProps) {
  const [furnace, setFurnace] = useState<FurnaceContents>(contents);
  const [slots, setSlots] = useState<InventorySlot[]>(inventorySlots);
  const [cursor, setCursor] = useState<InventorySlot>(null);
  const [hover, setHover] = useState<InventorySlot>(null);
  const mouse = useRef({ x: 0, y: 0 });
  const cursorEl = useRef<HTMLDivElement>(null);

  const live = useRef({ furnace, slots, cursor, onChange, onSimulate });
  live.current = { furnace, slots, cursor, onChange, onSimulate };

  // Simulation solange das Fenster offen ist (lokal, ohne das ganze Spiel neu zu rendern)
  useEffect(() => {
    const id = window.setInterval(() => {
      setFurnace(previous => {
        const next = tickFurnace(previous, Math.min(0.5, (Date.now() - (previous.lastTick ?? Date.now())) / 1000));
        live.current.onSimulate(next);
        return next;
      });
    }, 100);
    return () => window.clearInterval(id);
  }, []);

  // Beim Schließen (auch per Esc) landet der Cursor-Stack wieder im Inventar
  useEffect(() => () => {
    const { furnace: f, slots: s, cursor: c, onChange: commit } = live.current;
    const merged = c ? addItems(s, c.type, c.count).slots : s;
    commit(f, merged);
  }, []);

  useEffect(() => {
    const move = (e: PointerEvent) => {
      mouse.current = { x: e.clientX, y: e.clientY };
      if (cursorEl.current) cursorEl.current.style.transform = `translate(${e.clientX + 6}px, ${e.clientY + 6}px)`;
    };
    window.addEventListener('pointermove', move);
    return () => window.removeEventListener('pointermove', move);
  }, []);

  const commit = useCallback((nextFurnace: FurnaceContents, nextSlots: InventorySlot[], nextCursor: InventorySlot) => {
    setFurnace(nextFurnace);
    setSlots(nextSlots);
    setCursor(nextCursor);
    live.current.onChange(nextFurnace, nextSlots);
  }, []);

  const handleDown = (kind: SlotKind, index: number) => (e: React.PointerEvent) => {
    e.preventDefault();
    e.stopPropagation();
    const button: 0 | 2 = e.button === 2 ? 2 : 0;

    // Shift-Klick: schnell verschieben
    if (e.shiftKey && button === 0) {
      const source: InventorySlot = kind === 'inventory' ? slots[index] : (furnace[kind] ?? null);
      if (!source) return;
      let nextSlots = [...slots];
      let nextFurnace = { ...furnace };
      if (kind === 'inventory') {
        const target: 'input' | 'fuel' | 'inv' =
          SMELT_RECIPES.has(source.type) ? 'input' : FUEL_SECONDS.has(source.type) ? 'fuel' : 'inv';
        if (target === 'inv') {
          // zwischen Hotbar und Hauptinventar verschieben
          const range = index < 9 ? [9, 36] : [0, 9];
          const moving = { ...source };
          nextSlots[index] = null;
          for (let i = range[0]; i < range[1] && moving.count > 0; i++) {
            const s = nextSlots[i];
            if (s && s.type === moving.type && s.count < getMaxStackSize(s.type)) {
              const moved = Math.min(moving.count, getMaxStackSize(s.type) - s.count);
              nextSlots[i] = { ...s, count: s.count + moved }; moving.count -= moved;
            }
          }
          for (let i = range[0]; i < range[1] && moving.count > 0; i++) {
            if (!nextSlots[i]) { nextSlots[i] = { ...moving }; moving.count = 0; }
          }
          if (moving.count > 0) nextSlots[index] = moving;
        } else {
          const res = clickStack((nextFurnace[target] ?? null), source, 0, target);
          // Merge-Logik: nur wenn gleicher Typ oder leer
          const cur = nextFurnace[target];
          if (!cur || cur.type === source.type) {
            const room = getMaxStackSize(source.type) - (cur?.count ?? 0);
            const moved = Math.min(room, source.count);
            if (moved > 0) {
              nextFurnace[target] = { type: source.type, count: (cur?.count ?? 0) + moved };
              nextSlots[index] = source.count - moved > 0 ? { ...source, count: source.count - moved } : null;
            }
          }
          void res;
        }
      } else {
        const added = addItems(nextSlots, source.type, source.count);
        nextSlots = added.slots;
        nextFurnace = { ...nextFurnace, [kind]: added.remainder > 0 ? { ...source, count: added.remainder } : null };
      }
      commit(nextFurnace, nextSlots, cursor);
      return;
    }

    if (kind === 'inventory') {
      const res = clickStack(slots[index], cursor, button, 'inventory');
      const nextSlots = [...slots];
      nextSlots[index] = res.slot;
      commit(furnace, nextSlots, res.cursor);
    } else {
      const res = clickStack((furnace[kind] ?? null), cursor, button, kind);
      commit({ ...furnace, [kind]: res.slot }, slots, res.cursor);
    }
  };

  const burning = (furnace.burnLeft ?? 0) > 0;
  const flameFraction = burning && furnace.burnTotal ? Math.max(0.05, (furnace.burnLeft ?? 0) / furnace.burnTotal) : 0;
  const arrowFraction = Math.min(1, (furnace.cook ?? 0) / COOK_SECONDS);

  const hotbarRow = slots.slice(0, 9);
  const rows = [slots.slice(9, 18), slots.slice(18, 27), slots.slice(27, 36)];

  return (
    <div
      data-no-look="1"
      onClick={onClose}
      onContextMenu={e => e.preventDefault()}
      style={{
        position: 'fixed', inset: 0, zIndex: 75, display: 'flex', alignItems: 'center', justifyContent: 'center',
        background: 'rgba(0,0,0,0.72)', touchAction: 'none',
      }}
    >
      <section
        data-no-look="1"
        onClick={e => e.stopPropagation()}
        style={{
          padding: '10px 14px 14px', background: '#c6c6c6', color: '#404040',
          borderTop: '3px solid #fff', borderLeft: '3px solid #fff',
          borderBottom: '3px solid #555', borderRight: '3px solid #555',
          outline: '3px solid #000', fontFamily: '"Courier New", monospace', maxWidth: '98vw',
          boxShadow: '0 10px 40px #000a',
        }}
      >
        <div style={{ fontWeight: 700, fontSize: 15, marginBottom: 6 }}>Ofen</div>

        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'center', gap: 14, margin: '4px 0 14px' }}>
          <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', gap: 2 }}>
            <Slot stack={furnace.input ?? null} kind="input" onDown={handleDown('input', 0)} onHover={setHover} />
            <Flame fraction={flameFraction} />
            <Slot stack={furnace.fuel ?? null} kind="fuel" onDown={handleDown('fuel', 0)} onHover={setHover} />
          </div>
          <Arrow fraction={arrowFraction} />
          <div style={{ padding: 6, background: '#8b8b8b', borderTop: '2px solid #373737', borderLeft: '2px solid #373737', borderBottom: '2px solid #fff', borderRight: '2px solid #fff' }}>
            <Slot stack={furnace.output ?? null} kind="output" onDown={handleDown('output', 0)} onHover={setHover} />
          </div>
        </div>

        <div style={{ fontWeight: 700, fontSize: 13, marginBottom: 4 }}>Inventar</div>
        <div style={{ display: 'flex', flexDirection: 'column', gap: 0 }}>
          {rows.map((row, r) => (
            <div key={r} style={{ display: 'flex' }}>
              {row.map((stack, c) => {
                const index = 9 + r * 9 + c;
                return <Slot key={index} stack={stack} kind="inventory" onDown={handleDown('inventory', index)} onHover={setHover} />;
              })}
            </div>
          ))}
        </div>
        <div style={{ display: 'flex', marginTop: 8 }}>
          {hotbarRow.map((stack, index) => (
            <Slot key={index} stack={stack} kind="inventory" onDown={handleDown('inventory', index)} onHover={setHover} />
          ))}
        </div>
        <div style={{ height: 16, marginTop: 6, fontSize: 12 }}>
          {hover ? (BLOCK_NAMES[hover.type] ?? '?') : ''}
        </div>
      </section>

      {cursor && (
        <div
          ref={cursorEl}
          style={{
            position: 'fixed', left: 0, top: 0, pointerEvents: 'none', zIndex: 90,
            transform: `translate(${mouse.current.x + 6}px, ${mouse.current.y + 6}px)`,
          }}
        >
          <div style={blockSwatch(cursor.type, 30)} />
          {cursor.count > 1 && (
            <span style={{
              position: 'absolute', right: -2, bottom: -2, color: '#fff', fontWeight: 700, fontSize: 13,
              textShadow: '1px 1px 0 #3f3f3f', fontFamily: '"Courier New", monospace',
            }}>{cursor.count}</span>
          )}
        </div>
      )}
    </div>
  );
}
void canPlaceIn; void BlockType;
