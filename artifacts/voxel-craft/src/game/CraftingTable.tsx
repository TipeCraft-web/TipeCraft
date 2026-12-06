import { useMemo, useRef, useState } from 'react';
import { BlockType, BLOCK_COLORS, BLOCK_NAMES, ITEM_ONLY_TYPES, isItemOnly } from './blocks';
import { blockTextureUrl } from './textures';
import { getCraftOutput } from './craftingRecipes';
import { getToolIconStyle } from './itemIcons';

interface Props {
  mode: 'CREATIVE' | 'SURVIVAL';
  counts: Record<number, number>;
  onCraft: (result: BlockType, count: number, consume: { type: BlockType; count: number }[]) => void;
  onClose: () => void;
}

const BLOCK_TYPES: BlockType[] = Array.from({ length: BlockType.RAW_STONE }, (_, i) => i + 1) as BlockType[];
const ITEM_TYPES: BlockType[] = [...ITEM_ONLY_TYPES];
const ALL_BLOCKS: BlockType[] = [...ITEM_TYPES, ...BLOCK_TYPES];

function detectTouchDevice(): boolean {
  if (typeof window === 'undefined') return false;
  const coarsePointer = typeof window.matchMedia === 'function' && window.matchMedia('(pointer: coarse)').matches;
  const finePointer = typeof window.matchMedia === 'function' && window.matchMedia('(pointer: fine)').matches;
  return coarsePointer || ('ontouchstart' in window && !finePointer);
}

function colorStr(type: BlockType): string {
  const color = BLOCK_COLORS[type];
  if (!color) return '#555';
  return `rgb(${Math.round(color[0] * 255)},${Math.round(color[1] * 255)},${Math.round(color[2] * 255)})`;
}

function blockSwatch(type: BlockType, size: number): React.CSSProperties {
  const itemOnly = isItemOnly(type);
  return {
    width: size,
    height: size,
    borderRadius: 2,
    backgroundColor: itemOnly ? 'transparent' : colorStr(type),
    backgroundImage: type !== BlockType.AIR && !itemOnly ? `url(${blockTextureUrl(type)})` : undefined,
    backgroundSize: 'cover',
    imageRendering: 'pixelated',
    border: itemOnly ? '1px solid transparent' : '2px solid #5c5c5c',
    boxShadow: itemOnly ? 'none' : 'inset 2px 2px 0 rgba(255,255,255,0.35), inset -2px -2px 0 rgba(0,0,0,0.3)',
    ...getToolIconStyle(type),
  };
}

export default function CraftingTable({ mode, counts, onCraft, onClose }: Props) {
  // Modus per State umschaltbar gemacht (startet automatisch, lässt sich aber anklicken)
  const [isTouch, setIsTouch] = useState(() => detectTouchDevice());

  const [grid, setGrid] = useState<BlockType[]>(() => Array(9).fill(BlockType.AIR));
  const [heldItem, setHeldItem] = useState<BlockType | null>(null);
  const [dragSourceSlot, setDragSourceSlot] = useState<number | null>(null);
  const [search, setSearch] = useState('');
  const touchStartPos = useRef<{ x: number; y: number } | null>(null);

  const availableBlocks = useMemo(() => {
    const q = search.trim().toLowerCase();
    return ALL_BLOCKS.filter(type => {
      if (mode === 'SURVIVAL' && (counts[type] || 0) <= 0) return false;
      if (q && !(BLOCK_NAMES[type] ?? '').toLowerCase().includes(q)) return false;
      return true;
    });
  }, [mode, counts, search]);

  const output = getCraftOutput(grid);

  const maxCraftableTimes = useMemo(() => {
    if (!output) return 0;
    if (mode === 'CREATIVE') return 64;
    let maxTimes = Infinity;
    for (const req of output.consume) {
      const owned = counts[req.type] || 0;
      maxTimes = Math.min(maxTimes, Math.floor(owned / req.count));
    }
    return Number.isFinite(maxTimes) ? Math.max(0, maxTimes) : 0;
  }, [output, mode, counts]);

  const placeInSlot = (slot: number, type: BlockType) => {
    setGrid(prev => {
      if (mode === 'SURVIVAL') {
        const owned = counts[type] || 0;
        const usedOutsideSlot = prev.reduce((acc, item, idx) => (idx !== slot && item === type ? acc + 1 : acc), 0);
        if (usedOutsideSlot >= owned) return prev;
      }
      const next = [...prev];
      next[slot] = type;
      return next;
    });
  };

  const clearSlot = (slot: number) => {
    setGrid(prev => {
      if (prev[slot] === BlockType.AIR) return prev;
      const next = [...prev];
      next[slot] = BlockType.AIR;
      return next;
    });
  };

  const handleGridSlotActivate = (slot: number) => {
    const current = grid[slot];
    if (heldItem !== null) {
      if (current === heldItem) {
        clearSlot(slot);
      } else {
        placeInSlot(slot, heldItem);
      }
      return;
    }
    if (current !== BlockType.AIR) {
      clearSlot(slot);
    }
  };

  const handleInventoryItemActivate = (type: BlockType) => {
    setHeldItem(prev => (prev === type ? null : type));
  };

  const takeOutput = (craftAll = false) => {
    if (!output) return;
    const times = craftAll ? Math.max(1, maxCraftableTimes) : 1;
    if (mode === 'SURVIVAL') {
      const canCraft = output.consume.every(req => (counts[req.type] || 0) >= req.count * times);
      if (!canCraft) return;
    }

    const totalConsume = output.consume.map(req => ({
      type: req.type,
      count: req.count * times,
    }));

    onCraft(output.type, output.count * times, totalConsume);

    setGrid(prev => {
      if (mode === 'CREATIVE') return prev;
      const next = [...prev];
      for (const req of totalConsume) {
        const remainingOwned = (counts[req.type] || 0) - req.count;
        let inGridCount = next.filter(item => item === req.type).length;
        for (let i = next.length - 1; i >= 0 && inGridCount > remainingOwned; i--) {
          if (next[i] === req.type) {
            next[i] = BlockType.AIR;
            inGridCount--;
          }
        }
      }
      return next;
    });
  };

  const handleDropIntoSlot = (event: React.DragEvent<HTMLDivElement>, targetSlot: number) => {
    if (isTouch) return;
    event.preventDefault();
    if (dragSourceSlot !== null) {
      if (dragSourceSlot !== targetSlot) {
        setGrid(prev => {
          const next = [...prev];
          const temp = next[targetSlot];
          next[targetSlot] = next[dragSourceSlot];
          next[dragSourceSlot] = temp;
          return next;
        });
      }
      setDragSourceSlot(null);
      return;
    }
    const rawType = event.dataTransfer.getData('text/plain');
    const type = Number(rawType) as BlockType;
    if (Number.isInteger(type) && type > BlockType.AIR && BLOCK_NAMES[type]) {
      placeInSlot(targetSlot, type);
    }
  };

  const onTouchStartTrack = (e: React.TouchEvent) => {
    e.stopPropagation();
    const t = e.touches[0];
    if (t) touchStartPos.current = { x: t.clientX, y: t.clientY };
  };

  const isTapGesture = (e: React.TouchEvent): boolean => {
    const start = touchStartPos.current;
    const t = e.changedTouches[0];
    if (!start || !t) return true;
    const dx = Math.abs(t.clientX - start.x);
    const dy = Math.abs(t.clientY - start.y);
    return dx < 10 && dy < 10;
  };

  return (
    <div
      data-no-look="1"
      onClick={!isTouch ? onClose : undefined}
      onTouchStart={isTouch ? onTouchStartTrack : undefined}
      onTouchEnd={isTouch ? e => { if (e.target === e.currentTarget && isTapGesture(e)) onClose(); } : undefined}
      style={{
        position: 'fixed', inset: 0, zIndex: 70,
        background: 'rgba(0,0,0,0.82)',
        display: 'flex', alignItems: 'center', justifyContent: 'center',
      }}
    >
      <div
        data-no-look="1"
        onClick={event => event.stopPropagation()}
        onTouchStart={event => event.stopPropagation()}
        style={{
          width: 660, maxWidth: '96vw', maxHeight: '92vh', overflow: 'hidden',
          display: 'flex', flexDirection: 'column', gap: 10,
          padding: 14, border: '3px solid #333', borderRadius: 3,
          background: '#bcbcbc', color: '#111', fontFamily: 'Arial, sans-serif',
        }}
      >
        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
            <div style={{ fontSize: 18, fontWeight: 700, letterSpacing: 1 }}>Werkbank (3×3)</div>

            {/* Klickbarer Umschalt-Button für den Modus */}
            <div
              onClick={() => setIsTouch(prev => !prev)}
              onTouchEnd={e => {
                e.stopPropagation();
                e.preventDefault();
                setIsTouch(prev => !prev);
              }}
              style={{
                fontSize: 10,
                fontWeight: 700,
                padding: '3px 8px',
                borderRadius: 4,
                background: '#8e8e8e',
                color: '#fff',
                border: '1px solid #555',
                cursor: 'pointer',
                userSelect: 'none',
              }}
              title="Klicken zum Umschalten zwischen PC- und Touch-Modus"
            >
              {isTouch ? 'Touch-Modus (Klicken zum Wechseln)' : 'PC-Modus (Tippen zum Wechseln)'}
            </div>
          </div>
          <div
            data-touch-btn="1"
            onClick={!isTouch ? onClose : undefined}
            onTouchStart={isTouch ? onTouchStartTrack : undefined}
            onTouchEnd={isTouch ? event => { event.stopPropagation(); event.preventDefault(); if (isTapGesture(event)) onClose(); } : undefined}
            style={{ cursor: 'pointer', fontSize: 20, color: '#444', padding: '0 6px', fontWeight: 700 }}
          >✕</div>
        </div>

        <div style={{
          background: '#a4a4a4', border: '2px solid #555', padding: 12,
          display: 'flex', alignItems: 'center', justifyContent: 'center', gap: 16,
          flexWrap: 'wrap',
        }}>
          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(3, 50px)', gap: 5 }}>
            {grid.map((type, index) => (
              <div
                key={index}
                data-touch-btn="1"
                draggable={!isTouch && type !== BlockType.AIR}
                onDragStart={!isTouch && type !== BlockType.AIR ? () => setDragSourceSlot(index) : undefined}
                onDragEnd={!isTouch ? () => setDragSourceSlot(null) : undefined}
                onDragOver={!isTouch ? event => event.preventDefault() : undefined}
                onDrop={!isTouch ? event => handleDropIntoSlot(event, index) : undefined}
                onContextMenu={!isTouch ? event => { event.preventDefault(); clearSlot(index); } : undefined}
                onClick={!isTouch ? () => handleGridSlotActivate(index) : undefined}
                onTouchStart={isTouch ? onTouchStartTrack : undefined}
                onTouchEnd={isTouch ? event => {
                  event.stopPropagation();
                  event.preventDefault();
                  if (isTapGesture(event)) handleGridSlotActivate(index);
                } : undefined}
                style={{
                  width: 50, height: 50, display: 'flex', alignItems: 'center', justifyContent: 'center',
                  background: '#8e8e8e', border: '2px solid #e2e2e2',
                  boxShadow: 'inset 2px 2px 0 #5b5b5b',
                  cursor: 'pointer',
                  userSelect: 'none',
                }}
                title={type !== BlockType.AIR ? `${BLOCK_NAMES[type] ?? ''} (Tippen zum Entfernen)` : 'Leeres Feld'}
              >
                {type !== BlockType.AIR && <div style={blockSwatch(type, 40)} />}
              </div>
            ))}
          </div>

          <div style={{ fontSize: 30, color: '#555', fontWeight: 700 }}>➜</div>

          <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', gap: 6 }}>
            <div
              data-touch-btn="1"
              onClick={!isTouch ? () => takeOutput(false) : undefined}
              onTouchStart={isTouch ? onTouchStartTrack : undefined}
              onTouchEnd={isTouch ? event => {
                event.stopPropagation();
                event.preventDefault();
                if (isTapGesture(event)) takeOutput(false);
              } : undefined}
              style={{
                width: 64, height: 64, display: 'flex', alignItems: 'center', justifyContent: 'center',
                background: output ? '#9f9f9f' : '#777', border: '3px solid #e4e4e4',
                boxShadow: 'inset 2px 2px 0 #555', cursor: output ? 'pointer' : 'default',
                position: 'relative', userSelect: 'none',
              }}
              title={output ? `${BLOCK_NAMES[output.type]} herstellen` : 'Kein gültiges Rezept'}
            >
              {output && (
                <>
                  <div style={blockSwatch(output.type, 46)} />
                  {output.count > 1 && (
                    <div style={{
                      position: 'absolute', right: 3, bottom: 2, color: '#fff',
                      fontSize: 12, fontWeight: 700, textShadow: '1px 1px #000',
                    }}>
                      {output.count}
                    </div>
                  )}
                </>
              )}
            </div>

            <div style={{ display: 'flex', gap: 4 }}>
              <button
                type="button"
                data-touch-btn="1"
                disabled={!output || maxCraftableTimes <= 0}
                onClick={!isTouch ? () => takeOutput(true) : undefined}
                onTouchStart={isTouch ? onTouchStartTrack : undefined}
                onTouchEnd={isTouch ? event => {
                  event.stopPropagation();
                  event.preventDefault();
                  if (isTapGesture(event)) takeOutput(true);
                } : undefined}
                style={{
                  padding: '3px 8px', fontSize: 11, fontWeight: 700,
                  background: output && maxCraftableTimes > 0 ? '#4c8c3a' : '#888',
                  color: '#fff', border: '1px solid #333', borderRadius: 3,
                  cursor: output && maxCraftableTimes > 0 ? 'pointer' : 'default',
                }}
              >
                Alles{output && maxCraftableTimes > 1 ? ` (${maxCraftableTimes * output.count})` : ''}
              </button>

              <button
                type="button"
                data-touch-btn="1"
                onClick={!isTouch ? () => setGrid(Array(9).fill(BlockType.AIR)) : undefined}
                onTouchStart={isTouch ? onTouchStartTrack : undefined}
                onTouchEnd={isTouch ? event => {
                  event.stopPropagation();
                  event.preventDefault();
                  if (isTapGesture(event)) setGrid(Array(9).fill(BlockType.AIR));
                } : undefined}
                style={{
                  padding: '3px 8px', fontSize: 11, fontWeight: 700,
                  background: '#777', color: '#fff', border: '1px solid #333', borderRadius: 3,
                  cursor: 'pointer',
                }}
              >
                Leeren
              </button>
            </div>
          </div>
        </div>

        <div style={{
          display: 'flex', alignItems: 'center', justifyContent: 'space-between',
          gap: 8, flexWrap: 'wrap', fontSize: 11, color: '#222',
        }}>
          <div>
            {heldItem !== null ? (
              <span>
                Ausgewählt: <b>{BLOCK_NAMES[heldItem]}</b> — tippe auf die 3×3-Felder zum Legen
              </span>
            ) : isTouch ? (
              <span>Tippe unten ein Item an und danach auf die gewünschten 3×3-Felder.</span>
            ) : (
              <span>Item anklicken oder per Maus in die 3×3-Felder ziehen (Rechtsklick = Leeren).</span>
            )}
          </div>
          {heldItem !== null && (
            <button
              type="button"
              data-touch-btn="1"
              onClick={!isTouch ? () => setHeldItem(null) : undefined}
              onTouchStart={isTouch ? onTouchStartTrack : undefined}
              onTouchEnd={isTouch ? event => {
                event.stopPropagation();
                event.preventDefault();
                if (isTapGesture(event)) setHeldItem(null);
              } : undefined}
              style={{
                padding: '2px 8px', fontSize: 10, fontWeight: 700,
                background: '#d8b430', color: '#111', border: '1px solid #555', borderRadius: 3,
                cursor: 'pointer',
              }}
            >
              Auswahl aufheben
            </button>
          )}
        </div>

        <input
          type="text"
          placeholder="Material suchen…"
          value={search}
          onChange={e => setSearch(e.target.value)}
          style={{
            background: '#dedede', border: '1px solid #555', borderRadius: 2,
            color: '#111', padding: '5px 8px', fontSize: 12, outline: 'none',
          }}
        />

        <div style={{
          overflowY: 'auto', display: 'grid',
          gridTemplateColumns: 'repeat(auto-fill, minmax(64px, 1fr))', gap: 5,
          paddingRight: 2,
        }}>
          {availableBlocks.map(type => {
            const isSelected = heldItem === type;
            const totalOwned = counts[type] || 0;
            const usedInGrid = grid.filter(item => item === type).length;
            const remaining = mode === 'SURVIVAL' ? Math.max(0, totalOwned - usedInGrid) : totalOwned;

            return (
              <div
                key={type}
                data-touch-btn="1"
                draggable={!isTouch}
                onDragStart={!isTouch ? event => {
                  setDragSourceSlot(null);
                  event.dataTransfer.setData('text/plain', String(type));
                  event.dataTransfer.effectAllowed = 'copy';
                } : undefined}
                onClick={!isTouch ? () => handleInventoryItemActivate(type) : undefined}
                onTouchStart={isTouch ? onTouchStartTrack : undefined}
                onTouchEnd={isTouch ? event => {
                  event.stopPropagation();
                  event.preventDefault();
                  if (isTapGesture(event)) handleInventoryItemActivate(type);
                } : undefined}
                style={{
                  minHeight: 56, padding: 4, display: 'flex', flexDirection: 'column',
                  alignItems: 'center', justifyContent: 'center', gap: 3,
                  background: isSelected ? '#ffe57f' : '#a4a4a4',
                  border: isSelected ? '2px solid #d49b00' : '1px solid #666',
                  borderRadius: 4, cursor: 'pointer', userSelect: 'none',
                }}
                title={BLOCK_NAMES[type]}
              >
                <div style={{ position: 'relative' }}>
                  <div style={blockSwatch(type, 32)} />
                  {mode === 'SURVIVAL' && (
                    <div style={{
                      position: 'absolute', right: -4, bottom: -3,
                      background: remaining > 0 ? '#333' : '#8a2b2b',
                      color: '#fff', fontSize: 8, padding: '1px 3px', borderRadius: 2, fontWeight: 700,
                    }}>
                      {remaining}
                    </div>
                  )}
                </div>
                <div style={{
                  maxWidth: 60, overflow: 'hidden', whiteSpace: 'nowrap', textOverflow: 'ellipsis',
                  fontSize: 7, color: '#222', fontWeight: isSelected ? 700 : 400,
                }}>
                  {BLOCK_NAMES[type]}
                </div>
              </div>
            );
          })}
        </div>
      </div>
    </div>
  );
}
