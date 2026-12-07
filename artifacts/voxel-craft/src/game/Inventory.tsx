import { useState, useMemo, useRef } from 'react';
import { BlockType, BLOCK_COLORS, BLOCK_NAMES, isItemOnly } from './blocks';
import { blockTextureUrl } from './textures';
import { getCraftOutput } from './craftingRecipes';
import { getToolIconStyle } from './itemIcons';

interface Props {
  mode: 'CREATIVE' | 'SURVIVAL';
  counts: Record<number, number>;
  hotbar: BlockType[];
  selectedSlot: number;
  onAssign: (slot: number, type: BlockType) => void;
  onCraft: (result: BlockType, count: number, consume: { type: BlockType; count: number }[]) => void;
  onClose: () => void;
}

function colorStr(t: BlockType): string {
  const c = BLOCK_COLORS[t];
  if (!c) return '#555';
  return `rgb(${Math.round(c[0] * 255)},${Math.round(c[1] * 255)},${Math.round(c[2] * 255)})`;
}

type Cat = 'all' | 'natural' | 'stone' | 'wood' | 'ores' | 'building' | 'color' | 'special' | 'tools';

function getBlockCat(t: BlockType): Cat {
  if (t >= BlockType.STICK && t <= BlockType.DIAMOND_SWORD) return 'tools';
  if (t >= 1 && t <= 14) return 'natural';
  if (t >= 15 && t <= 34) return 'stone';
  if (t >= 35 && t <= 54) return 'wood';
  if (t >= 55 && t <= 77) return 'ores';
  if (t >= 78 && t <= 126) return 'natural';
  if (t >= 127 && t <= 167) return 'color';
  if (t >= 168 && t <= 200) return 'building';
  return 'special';
}

const ALL_BLOCKS: BlockType[] = Array.from(
  { length: BlockType.DIAMOND_SWORD },
  (_, i) => i + 1
) as BlockType[];

const CATS: { key: Cat; label: string }[] = [
  { key: 'all', label: 'All' },
  { key: 'natural', label: 'Natural' },
  { key: 'stone', label: 'Stone' },
  { key: 'wood', label: 'Wood' },
  { key: 'ores', label: 'Ores' },
  { key: 'color', label: 'Color' },
  { key: 'building', label: 'Building' },
  { key: 'special', label: 'Special' },
  { key: 'tools', label: 'Tools & items' },
];

function blockSwatch(type: BlockType, size: number): React.CSSProperties {
  const itemOnly = isItemOnly(type);

  return {
    width: size,
    height: size,
    borderRadius: 2,
    backgroundColor: itemOnly ? 'transparent' : colorStr(type),
    backgroundImage:
      type !== BlockType.AIR && !itemOnly
        ? `url(${blockTextureUrl(type)})`
        : undefined,
    backgroundSize: 'cover',
    imageRendering: 'pixelated',
    border: itemOnly ? 'none' : '2px solid #5c5c5c',
    boxShadow: itemOnly
      ? 'none'
      : 'inset 2px 2px 0 rgba(255,255,255,0.35), inset -2px -2px 0 rgba(0,0,0,0.3)',
    ...getToolIconStyle(type),
  };
}

function detectTouchDevice(): boolean {
  if (typeof window === 'undefined') return false;

  return window.matchMedia('(pointer: coarse)').matches &&
    !window.matchMedia('(pointer: fine)').matches;
}

export default function Inventory({
  mode,
  counts,
  hotbar,
  selectedSlot,
  onAssign,
  onCraft,
  onClose,
}: Props) {
  const [cat, setCat] = useState<Cat>('all');
  const [search, setSearch] = useState('');
  const [pickedSlot, setPickedSlot] = useState(selectedSlot);
  const [heldItem, setHeldItem] = useState<BlockType | null>(null);
  const [craftGrid, setCraftGrid] = useState<BlockType[]>(Array(4).fill(BlockType.AIR));

  const [isTouch, setIsTouch] = useState(() => detectTouchDevice());
  const touchStartPos = useRef<{ x: number; y: number } | null>(null);

  const blocks = useMemo(() => {
    const q = search.toLowerCase();

    return ALL_BLOCKS.filter(t => {
      // Im Creative-Modus werden alle Items angezeigt, im Survival nur die mit Bestand > 0
      if (mode === 'SURVIVAL' && (counts[t] || 0) === 0) return false;
      if (cat !== 'all' && getBlockCat(t) !== cat) return false;
      if (q && !(BLOCK_NAMES[t] ?? '').toLowerCase().includes(q)) return false;
      return true;
    });
  }, [mode, counts, cat, search]);

  const placeInCraftSlot = (type: BlockType, slotIndex: number) => {
    setCraftGrid(prev => {
      const currentInSlot = prev[slotIndex];

      const alreadyUsed = prev.filter(
        (item, idx) => item === type && idx !== slotIndex
      ).length;

      // Im Survival-Modus wird der Vorrat geprüft, im Creative nicht
      if (mode === 'SURVIVAL' && alreadyUsed + 1 > (counts[type] || 0)) {
        return prev;
      }

      if (currentInSlot === type) return prev;

      const next = [...prev];
      next[slotIndex] = type;
      return next;
    });
  };

  const handleCraftSlotInteract = (index: number) => {
    const current = craftGrid[index];

    if (heldItem !== null) {
      if (current === heldItem) {
        setCraftGrid(prev =>
          prev.map((t, i) => (i === index ? BlockType.AIR : t))
        );
      } else {
        placeInCraftSlot(heldItem, index);
      }
    } else if (current !== BlockType.AIR) {
      setCraftGrid(prev =>
        prev.map((t, i) => (i === index ? BlockType.AIR : t))
      );
    }
  };

  const handleHotbarSlotInteract = (slotIndex: number) => {
    setPickedSlot(slotIndex);

    if (heldItem !== null) {
      onAssign(slotIndex, heldItem);
      setHeldItem(null);
    }
  };

  const handleInventoryBlockInteract = (type: BlockType) => {
    if (mode === 'CREATIVE') {
      // Im Creative-Modus: Item direkt auf die aktive Hotbar legen oder in die Hand nehmen
      setHeldItem(type);
      onAssign(pickedSlot, type);
    } else {
      if (heldItem === type) {
        onAssign(pickedSlot, type);
        setHeldItem(null);
      } else {
        setHeldItem(type);
        onAssign(pickedSlot, type);
      }
    }
  };

  const craftOutput = getCraftOutput(craftGrid);

  const canCraftOnce = (): boolean => {
    if (!craftOutput) return false;
    if (mode === 'CREATIVE') return true;

    return craftOutput.consume.every(
      item => (counts[item.type] || 0) >= item.count
    );
  };

  const takeCraftOutput = (craftAll = false) => {
    if (!craftOutput || !canCraftOnce()) return;

    if (!craftAll || mode === 'CREATIVE') {
      onCraft(craftOutput.type, craftOutput.count, craftOutput.consume);
      setCraftGrid(Array(4).fill(BlockType.AIR));
      return;
    }

    let maxTimes = Infinity;

    for (const req of craftOutput.consume) {
      const have = counts[req.type] || 0;
      maxTimes = Math.min(maxTimes, Math.floor(have / req.count));
    }

    if (maxTimes <= 0 || !Number.isFinite(maxTimes)) return;

    onCraft(
      craftOutput.type,
      craftOutput.count * maxTimes,
      craftOutput.consume.map(req => ({
        type: req.type,
        count: req.count * maxTimes,
      }))
    );

    setCraftGrid(Array(4).fill(BlockType.AIR));
  };

  // Drag & Drop: Crafting-Slot
  const handleDropOnCraftSlot = (
    event: React.DragEvent<HTMLDivElement>,
    slot: number
  ) => {
    if (isTouch) return;

    event.preventDefault();
    event.stopPropagation();

    const fromCraft = event.dataTransfer.getData('application/x-craft-slot');

    if (fromCraft !== '') {
      const srcSlot = Number(fromCraft);

      if (
        Number.isInteger(srcSlot) &&
        srcSlot >= 0 &&
        srcSlot < 4 &&
        srcSlot !== slot
      ) {
        setCraftGrid(prev => {
          const next = [...prev];
          [next[slot], next[srcSlot]] = [next[srcSlot], next[slot]];
          return next;
        });
      }
      return;
    }

    const rawType = event.dataTransfer.getData('text/plain');
    const type = Number(rawType) as BlockType;

    if (
      Number.isInteger(type) &&
      type > BlockType.AIR &&
      BLOCK_NAMES[type]
    ) {
      placeInCraftSlot(type, slot);
    }
  };

  // Drag & Drop: Hotbar-Slot
  const handleDropOnHotbarSlot = (
    event: React.DragEvent<HTMLDivElement>,
    slot: number
  ) => {
    if (isTouch) return;

    event.preventDefault();
    event.stopPropagation();

    const rawType = event.dataTransfer.getData('text/plain');
    const type = Number(rawType) as BlockType;

    if (
      Number.isInteger(type) &&
      type > BlockType.AIR &&
      BLOCK_NAMES[type]
    ) {
      setPickedSlot(slot);
      onAssign(slot, type);
    }
  };

  return (
    <div
      data-no-look="1"
      style={{
        position: 'fixed',
        inset: 0,
        zIndex: 60,
        background: 'rgba(0,0,0,0.82)',
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'center',
      }}
      onClick={onClose}
    >
      <div
        data-no-look="1"
        onClick={e => e.stopPropagation()}
        style={{
          background: '#bcbcbc',
          border: '3px solid #333',
          borderRadius: 2,
          padding: 12,
          width: 640,
          maxWidth: '97vw',
          maxHeight: '92vh',
          display: 'flex',
          flexDirection: 'column',
          gap: 9,
          color: '#111',
          fontFamily: 'Arial, sans-serif',
          overflow: 'hidden',
        }}
      >
        {/* Header */}
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
            <div style={{ fontSize: 18, fontWeight: 700, color: '#111', letterSpacing: 1 }}>
              {mode === 'CREATIVE' ? 'KREATIV-INVENTAR' : 'INVENTAR'}
            </div>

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
                color: '#111',
                border: '1px solid #555',
                cursor: 'pointer',
                userSelect: 'none',
              }}
            >
              {isTouch ? 'Touch-Modus' : 'PC-Modus'}
            </div>

            {heldItem !== null && (
              <div
                onClick={() => setHeldItem(null)}
                onTouchEnd={e => {
                  e.stopPropagation();
                  e.preventDefault();
                  setHeldItem(null);
                }}
                style={{
                  display: 'flex',
                  alignItems: 'center',
                  gap: 5,
                  background: '#ffe030',
                  border: '2px solid #7a6200',
                  borderRadius: 4,
                  padding: '2px 8px',
                  fontSize: 11,
                  fontWeight: 700,
                  cursor: 'pointer',
                }}
              >
                <span>Hand: {BLOCK_NAMES[heldItem] ?? `#${heldItem}`}</span>
                <span>✕</span>
              </div>
            )}
          </div>

          <div
            onClick={onClose}
            onTouchEnd={e => {
              e.stopPropagation();
              e.preventDefault();
              onClose();
            }}
            style={{ cursor: 'pointer', fontSize: 20, color: '#444', padding: '0 4px' }}
          >
            ✕
          </div>
        </div>

        {/* Crafting Grid & Armor / Offhand Area */}
        <div style={{
          background: '#a4a4a4',
          border: '2px solid #555',
          padding: '8px 12px',
          display: 'flex',
          alignItems: 'center',
          gap: 14,
          flexWrap: 'wrap',
        }}>
          {/* Rüstungs- und Offhand-Slots (ohne Funktion, optisch wie Minecraft) */}
          <div style={{ display: 'flex', flexDirection: 'column', gap: 2 }}>
            <div title="Rüstung & Offhand (Ohne Funktion)" style={{ width: 28, height: 28, background: '#8e8e8e', border: '2px solid #e2e2e2', boxShadow: 'inset 2px 2px 0 #5b5b5b', borderRadius: 2 }} />
            <div title="Rüstung & Offhand (Ohne Funktion)" style={{ width: 28, height: 28, background: '#8e8e8e', border: '2px solid #e2e2e2', boxShadow: 'inset 2px 2px 0 #5b5b5b', borderRadius: 2 }} />
            <div title="Rüstung & Offhand (Ohne Funktion)" style={{ width: 28, height: 28, background: '#8e8e8e', border: '2px solid #e2e2e2', boxShadow: 'inset 2px 2px 0 #5b5b5b', borderRadius: 2 }} />
            <div title="Rüstung & Offhand (Ohne Funktion)" style={{ width: 28, height: 28, background: '#8e8e8e', border: '2px solid #e2e2e2', boxShadow: 'inset 2px 2px 0 #5b5b5b', borderRadius: 2 }} />
          </div>

          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(2, 44px)', gap: 4 }}>
            {craftGrid.map((type, index) => (
              <div
                key={index}
                data-touch-btn="1"
                draggable={!isTouch && type !== BlockType.AIR}
                onDragStart={e => {
                  if (isTouch || type === BlockType.AIR) {
                    e.preventDefault();
                    return;
                  }

                  e.dataTransfer.clearData();
                  e.dataTransfer.setData('application/x-craft-slot', String(index));
                  e.dataTransfer.effectAllowed = 'move';
                }}
                onDragOver={e => {
                  if (isTouch) return;

                  e.preventDefault();
                  e.stopPropagation();
                  e.dataTransfer.dropEffect = 'copy';
                }}
                onDrop={e => handleDropOnCraftSlot(e, index)}
                onClick={isTouch ? undefined : () => handleCraftSlotInteract(index)}
                onTouchEnd={isTouch ? e => {
                  e.stopPropagation();
                  e.preventDefault();
                  handleCraftSlotInteract(index);
                } : undefined}
                style={{
                  width: 44,
                  height: 44,
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'center',
                  background: heldItem !== null && type === BlockType.AIR ? '#9c9c82' : '#8e8e8e',
                  border: heldItem !== null ? '2px solid #d4b820' : '2px solid #e2e2e2',
                  boxShadow: 'inset 2px 2px 0 #5b5b5b',
                  cursor: heldItem !== null || type !== BlockType.AIR ? 'pointer' : 'default',
                }}
              >
                {type !== BlockType.AIR && <div style={blockSwatch(type, 34)} />}
              </div>
            ))}
          </div>

          <div style={{ fontSize: 28, color: '#555', fontWeight: 700 }}>➜</div>

          <div
            data-touch-btn="1"
            onClick={isTouch ? undefined : () => takeCraftOutput(false)}
            onTouchEnd={isTouch ? e => {
              e.stopPropagation();
              e.preventDefault();
              takeCraftOutput(false);
            } : undefined}
            style={{
              width: 56,
              height: 56,
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
              background: craftOutput ? '#9f9f9f' : '#777',
              border: craftOutput ? '3px solid #ffe030' : '3px solid #e4e4e4',
              boxShadow: 'inset 2px 2px 0 #555',
              cursor: craftOutput ? 'pointer' : 'default',
              position: 'relative',
            }}
          >
            {craftOutput && (
              <>
                <div style={blockSwatch(craftOutput.type, 40)} />
                {craftOutput.count > 1 && (
                  <div style={{
                    position: 'absolute',
                    right: 3,
                    bottom: 1,
                    color: '#fff',
                    fontSize: 12,
                    fontWeight: 700,
                    textShadow: '1px 1px #000',
                  }}>
                    {craftOutput.count}
                  </div>
                )}
              </>
            )}
          </div>

          <div style={{ display: 'flex', flexDirection: 'column', gap: 4 }}>
            <button
              type="button"
              data-touch-btn="1"
              disabled={!craftOutput || !canCraftOnce()}
              onClick={isTouch ? undefined : () => takeCraftOutput(true)}
              onTouchEnd={isTouch ? e => {
                e.stopPropagation();
                e.preventDefault();
                takeCraftOutput(true);
              } : undefined}
              style={{
                padding: '4px 8px',
                fontSize: 11,
                fontWeight: 700,
                background: craftOutput && canCraftOnce() ? '#d8d8d8' : '#8a8a8a',
                color: craftOutput && canCraftOnce() ? '#111' : '#555',
                border: '1px solid #444',
                borderRadius: 3,
                cursor: craftOutput && canCraftOnce() ? 'pointer' : 'default',
              }}
            >
              Alles craften
            </button>

            <button
              type="button"
              data-touch-btn="1"
              disabled={craftGrid.every(t => t === BlockType.AIR)}
              onClick={isTouch ? undefined : () => setCraftGrid(Array(4).fill(BlockType.AIR))}
              onTouchEnd={isTouch ? e => {
                e.stopPropagation();
                e.preventDefault();
                setCraftGrid(Array(4).fill(BlockType.AIR));
              } : undefined}
              style={{
                padding: '4px 8px',
                fontSize: 11,
                fontWeight: 700,
                background: craftGrid.some(t => t !== BlockType.AIR) ? '#d0d0d0' : '#8a8a8a',
                color: craftGrid.some(t => t !== BlockType.AIR) ? '#111' : '#555',
                border: '1px solid #444',
                borderRadius: 3,
                cursor: craftGrid.some(t => t !== BlockType.AIR) ? 'pointer' : 'default',
              }}
            >
              Leeren
            </button>
          </div>
        </div>

        {/* Hotbar */}
        <div style={{ display: 'flex', gap: 4 }}>
          {hotbar.map((b, i) => (
            <div
              key={i}
              data-touch-btn="1"
              onClick={isTouch ? undefined : () => handleHotbarSlotInteract(i)}
              onTouchEnd={isTouch ? e => {
                e.stopPropagation();
                e.preventDefault();
                handleHotbarSlotInteract(i);
              } : undefined}
              onDragOver={e => {
                if (isTouch) return;

                e.preventDefault();
                e.stopPropagation();
                e.dataTransfer.dropEffect = 'copy';
              }}
              onDrop={e => handleDropOnHotbarSlot(e, i)}
              style={{
                flex: 1,
                height: 44,
                borderRadius: 6,
                cursor: 'pointer',
                border: i === pickedSlot ? '2px solid #222' : '2px solid #666',
                background: i === pickedSlot ? '#d2d2d2' : '#858585',
                display: 'flex',
                flexDirection: 'column',
                alignItems: 'center',
                justifyContent: 'center',
                gap: 2,
              }}
            >
              <div style={{
                width: 22,
                height: 22,
                borderRadius: 3,
                ...(b !== BlockType.AIR
                  ? blockSwatch(b, 22)
                  : { background: '#777', border: '1px solid #444' }),
              }} />
              <div style={{ fontSize: 7, color: 'rgba(255,255,255,0.65)' }}>
                {i + 1}
              </div>
            </div>
          ))}
        </div>

        {/* Categories */}
        <div style={{ display: 'flex', gap: 4, flexWrap: 'wrap' }}>
          {CATS.map(c => (
            <div
              key={c.key}
              onClick={isTouch ? undefined : () => setCat(c.key)}
              onTouchEnd={isTouch ? e => {
                e.stopPropagation();
                e.preventDefault();
                setCat(c.key);
              } : undefined}
              style={{
                padding: '3px 9px',
                borderRadius: 6,
                fontSize: 10,
                cursor: 'pointer',
                background: cat === c.key ? '#555' : '#888',
                color: cat === c.key ? '#fff' : '#222',
                fontWeight: 700,
              }}
            >
              {c.label}
            </div>
          ))}
        </div>

        {/* Search */}
        <input
          type="text"
          placeholder="Search blocks…"
          value={search}
          onChange={e => setSearch(e.target.value)}
          style={{
            background: '#dedede',
            border: '1px solid #555',
            borderRadius: 2,
            color: '#111',
            padding: '6px 10px',
            fontSize: 12,
            outline: 'none',
            fontFamily: 'Arial, sans-serif',
          }}
        />

        {/* Block Grid */}
        <div style={{
          overflowY: 'auto',
          display: 'grid',
          gridTemplateColumns: 'repeat(auto-fill, minmax(68px, 1fr))',
          gap: 6,
          WebkitOverflowScrolling: 'touch',
        }}>
          {blocks.map(t => {
            const cnt = counts[t];
            const name = BLOCK_NAMES[t] ?? `#${t}`;
            const isSelected = heldItem === t;

            return (
              <div
                key={t}
                draggable={!isTouch}
                onDragStart={e => {
                  if (isTouch) {
                    e.preventDefault();
                    return;
                  }

                  e.stopPropagation();
                  e.dataTransfer.clearData();
                  e.dataTransfer.setData('text/plain', String(t));
                  e.dataTransfer.effectAllowed = 'copy';
                }}
                onDragEnd={e => {
                  e.stopPropagation();
                }}
                onClick={isTouch ? undefined : () => handleInventoryBlockInteract(t)}
                onTouchStart={isTouch ? e => {
                  const touch = e.touches[0];
                  touchStartPos.current = touch
                    ? { x: touch.clientX, y: touch.clientY }
                    : null;
                } : undefined}
                onTouchEnd={isTouch ? e => {
                  const touch = e.changedTouches[0];
                  const start = touchStartPos.current;
                  touchStartPos.current = null;

                  if (start && touch) {
                    const dx = Math.abs(touch.clientX - start.x);
                    const dy = Math.abs(touch.clientY - start.y);
                    if (dx > 10 || dy > 10) return;
                  }

                  e.stopPropagation();
                  e.preventDefault();
                  handleInventoryBlockInteract(t);
                } : undefined}
                style={{
                  display: 'flex',
                  flexDirection: 'column',
                  alignItems: 'center',
                  padding: '6px 4px',
                  borderRadius: 8,
                  cursor: 'grab',
                  background: isSelected ? '#ffe875' : '#a4a4a4',
                  border: isSelected ? '2px solid #997a00' : '1px solid #666',
                  gap: 4,
                  transition: 'background 0.1s',
                  userSelect: 'none',
                  WebkitUserSelect: 'none',
                }}
              >
                <div style={{
                  width: 36,
                  height: 36,
                  borderRadius: 5,
                  ...blockSwatch(t, 36),
                  position: 'relative',
                }}>
                  {mode === 'SURVIVAL' && cnt !== undefined && cnt > 0 && (
                    <div style={{
                      position: 'absolute',
                      bottom: -2,
                      right: -2,
                      background: '#333',
                      color: '#fff',
                      fontSize: 8,
                      padding: '1px 3px',
                      borderRadius: 3,
                      fontWeight: 700,
                    }}>
                      {cnt}
                    </div>
                  )}
                </div>

                <div style={{
                  fontSize: 7,
                  textAlign: 'center',
                  color: '#222',
                  lineHeight: 1.2,
                  maxWidth: 64,
                  overflow: 'hidden',
                  display: '-webkit-box',
                  WebkitLineClamp: 2,
                  WebkitBoxOrient: 'vertical',
                }}>
                  {name}
                </div>
              </div>
            );
          })}

          {blocks.length === 0 && (
            <div style={{
              gridColumn: '1/-1',
              textAlign: 'center',
              color: '#555',
              padding: 20,
              fontSize: 12,
            }}>
              {mode === 'SURVIVAL'
                ? 'Mine blocks to fill your inventory!'
                : 'No blocks match.'}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
