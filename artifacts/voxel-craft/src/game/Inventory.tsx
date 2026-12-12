import { useState, useMemo, useRef } from 'react';
import { BlockType, BLOCK_COLORS, BLOCK_NAMES, isItemOnly } from './blocks';
import { blockTextureUrl } from './textures';
import { getCraftOutput } from './craftingRecipes';
import { getToolIconStyle } from './itemIcons';
import {
  addItems, getArmorSlot, getMaxStackSize, isArmorAllowed, removeItems,
  type ArmorSlots, type InventorySlot, type ItemStack,
} from './inventoryModel';

interface Props {
  mode: 'CREATIVE' | 'SURVIVAL';
  counts: Record<number, number>;
  selectedSlot: number;
  onAssign: (slot: number, type: BlockType) => void;
  inventorySlots: InventorySlot[];
  armorSlots: ArmorSlots;
  offhandSlot: InventorySlot;
  onInventoryChange: (slots: InventorySlot[], armor: ArmorSlots, offhand: InventorySlot) => void;
  onCraft: (result: BlockType, count: number, consume: { type: BlockType; count: number }[]) => void;
  onClose: () => void;
}

function colorStr(t: BlockType): string {
  const c = BLOCK_COLORS[t];
  if (!c) return '#555';
  return `rgb(${Math.round(c[0] * 255)},${Math.round(c[1] * 255)},${Math.round(c[2] * 255)})`;
}

type Cat = 'all' | 'natural' | 'stone' | 'wood' | 'ores' | 'building' | 'color' | 'special' | 'tools' | 'food';

function getBlockCat(t: BlockType): Cat {
  if ((t >= BlockType.RAW_BEEF && t <= BlockType.BAKED_POTATO) || t === BlockType.ROTTEN_FLESH) return 'food';
  if (t >= BlockType.STICK && t <= BlockType.STRING) return 'tools';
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
  { length: BlockType.STRING },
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
  { key: 'food', label: 'Food' },
];

export function blockSwatch(type: BlockType, size: number): React.CSSProperties {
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
  selectedSlot,
  onAssign,
  inventorySlots,
  armorSlots,
  offhandSlot,
  onInventoryChange,
  onCraft,
  onClose,
}: Props) {
  const [cat, setCat] = useState<Cat>('all');
  const [search, setSearch] = useState('');
  const [pickedSlot, setPickedSlot] = useState(selectedSlot);
  const [heldItem, setHeldItem] = useState<BlockType | null>(null);
  const [cursorStack, setCursorStack] = useState<ItemStack | null>(null);
  const [craftGrid, setCraftGrid] = useState<BlockType[]>(Array(4).fill(BlockType.AIR));

  // Modus per State umschaltbar gemacht (startet automatisch, lässt sich aber anklicken)
  const [isTouch, setIsTouch] = useState(() => detectTouchDevice());

  const touchStartPos = useRef<{ x: number; y: number } | null>(null);
  const touchDragRef = useRef<{ pointerId: number; slot: number; x: number; y: number; dragging: boolean } | null>(null);

  const blocks = useMemo(() => {
    const q = search.toLowerCase();

    return ALL_BLOCKS.filter(t => {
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

  const updatePlayerInventory = (
    slots: InventorySlot[],
    armor: ArmorSlots = armorSlots,
    offhand: InventorySlot = offhandSlot,
  ) => onInventoryChange(slots, armor, offhand);

  const interactPlayerSlot = (slotIndex: number, split = false) => {
    const next = [...inventorySlots];
    const target = next[slotIndex] ?? null;
    if (!cursorStack && target) {
      const taken = split ? Math.ceil(target.count / 2) : target.count;
      setCursorStack({ type: target.type, count: taken });
      next[slotIndex] = taken === target.count ? null : { ...target, count: target.count - taken };
      updatePlayerInventory(next);
      return;
    }
    if (!cursorStack) {
      if (slotIndex < 9) {
        setPickedSlot(slotIndex);
        onAssign(slotIndex, inventorySlots[slotIndex]?.type ?? BlockType.AIR);
      }
      return;
    }
    if (!target) {
      const placed = split ? 1 : cursorStack.count;
      next[slotIndex] = { ...cursorStack, count: placed };
      setCursorStack(placed === cursorStack.count ? null : { ...cursorStack, count: cursorStack.count - placed });
      updatePlayerInventory(next);
      return;
    }
    if (target.type === cursorStack.type && target.count < getMaxStackSize(target.type)) {
      const moved = Math.min(cursorStack.count, getMaxStackSize(target.type) - target.count);
      next[slotIndex] = { ...target, count: target.count + moved };
      setCursorStack(moved === cursorStack.count ? null : { ...cursorStack, count: cursorStack.count - moved });
      updatePlayerInventory(next);
      return;
    }
    if (split) return;
    next[slotIndex] = cursorStack;
    setCursorStack(target);
    updatePlayerInventory(next);
  };

  const dropCursorOnPlayerSlot = (slotIndex: number) => {
    if (!cursorStack) return;
    interactPlayerSlot(slotIndex);
  };

  const handleTouchSlotPointerDown = (event: React.PointerEvent<HTMLDivElement>, slot: number) => {
    if (event.pointerType !== 'touch') return;
    touchDragRef.current = {
      pointerId: event.pointerId, slot, x: event.clientX, y: event.clientY, dragging: false,
    };
    event.currentTarget.setPointerCapture(event.pointerId);
  };

  const handleTouchSlotPointerMove = (event: React.PointerEvent<HTMLDivElement>) => {
    const drag = touchDragRef.current;
    if (!drag || drag.pointerId !== event.pointerId || drag.dragging) return;
    if (Math.hypot(event.clientX - drag.x, event.clientY - drag.y) < 12) return;
    const stack = inventorySlots[drag.slot];
    if (!stack) return;
    const next = [...inventorySlots];
    next[drag.slot] = null;
    setCursorStack(stack);
    updatePlayerInventory(next);
    drag.dragging = true;
  };

  const handleTouchSlotPointerUp = (event: React.PointerEvent<HTMLDivElement>) => {
    const drag = touchDragRef.current;
    if (!drag || drag.pointerId !== event.pointerId) return;
    if (drag.dragging) {
      const target = document.elementFromPoint(event.clientX, event.clientY)?.closest<HTMLElement>('[data-inventory-slot]');
      const targetSlot = Number(target?.dataset.inventorySlot);
      if (Number.isInteger(targetSlot) && targetSlot >= 0 && targetSlot < inventorySlots.length) {
        dropCursorOnPlayerSlot(targetSlot);
      }
    } else {
      interactPlayerSlot(drag.slot, event.button === 2);
    }
    touchDragRef.current = null;
  };

  const interactArmorSlot = (slot: number) => {
    const current = armorSlots[slot];
    if (cursorStack) {
      if (cursorStack.count !== 1 || getArmorSlot(cursorStack.type) !== slot) return;
      const next = [...armorSlots] as ArmorSlots;
      next[slot] = cursorStack;
      setCursorStack(current);
      updatePlayerInventory([...inventorySlots], next);
    } else if (current) {
      const next = [...armorSlots] as ArmorSlots;
      next[slot] = null;
      setCursorStack(current);
      updatePlayerInventory([...inventorySlots], next);
    }
  };

  const interactOffhand = () => {
    if (cursorStack) {
      setCursorStack(offhandSlot);
      updatePlayerInventory([...inventorySlots], armorSlots, cursorStack);
    } else if (offhandSlot) {
      setCursorStack(offhandSlot);
      updatePlayerInventory([...inventorySlots], armorSlots, null);
    }
  };

  const dropInventoryStack = (event: React.DragEvent, target: 'offhand' | number) => {
    if (isTouch) return;
    event.preventDefault();
    event.stopPropagation();
    const rawSource = event.dataTransfer.getData('application/x-inventory-slot');
    const source = Number(rawSource);
    if (rawSource === '' || !Number.isInteger(source) || source < 0 || source >= inventorySlots.length) return;
    const stack = inventorySlots[source];
    if (!stack || (target !== 'offhand' && getArmorSlot(stack.type) !== target)) return;
    const nextSlots = [...inventorySlots];
    nextSlots[source] = target === 'offhand' ? offhandSlot : armorSlots[target];
    if (target === 'offhand') {
      updatePlayerInventory(nextSlots, armorSlots, stack);
    } else {
      const nextArmor = [...armorSlots] as ArmorSlots;
      nextArmor[target] = stack;
      updatePlayerInventory(nextSlots, nextArmor);
    }
  };

  // FIX: heldItem wird jetzt in beiden Modi gesetzt (zweiter Klick hebt auf)
  const handleInventoryBlockInteract = (type: BlockType) => {
    if (mode === 'CREATIVE') {
      const added = addItems(inventorySlots, type, getMaxStackSize(type));
      updatePlayerInventory(added.slots);
    }
    setHeldItem(prev => (prev === type ? null : type));
  };

  const craftOutput = getCraftOutput(craftGrid);

  const canCraftOnce = (): boolean => {
    if (!craftOutput) return false;
    if (mode === 'SURVIVAL' && !craftOutput.consume.every(
      item => (counts[item.type] || 0) >= item.count
    )) return false;
    let remaining = [...inventorySlots];
    if (mode === 'SURVIVAL') {
      for (const ingredient of craftOutput.consume) {
        const next = removeItems(remaining, ingredient.type, ingredient.count);
        if (!next) return false;
        remaining = next;
      }
    }
    return addItems(remaining, craftOutput.type, craftOutput.count).remainder === 0;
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

    let simulatedSlots = [...inventorySlots];
    let capacity = 0;
    while (capacity < maxTimes) {
      let nextSlots: InventorySlot[] | null = simulatedSlots;
      for (const ingredient of craftOutput.consume) {
        nextSlots = removeItems(nextSlots, ingredient.type, ingredient.count);
        if (!nextSlots) break;
      }
      if (!nextSlots) break;
      const added = addItems(nextSlots, craftOutput.type, craftOutput.count);
      if (added.remainder > 0) break;
      simulatedSlots = added.slots;
      capacity++;
    }
    maxTimes = Math.min(maxTimes, capacity);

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

    // FIX: Items aus den Inventar-Slots ins Crafting-Feld ziehen
    const rawInv = event.dataTransfer.getData('application/x-inventory-slot');
    if (rawInv !== '') {
      const stackType = inventorySlots[Number(rawInv)]?.type;
      if (stackType) placeInCraftSlot(stackType, slot);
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
    const rawSource = event.dataTransfer.getData('application/x-inventory-slot');
    const sourceSlot = Number(rawSource);
    if (rawSource !== '' && Number.isInteger(sourceSlot) && sourceSlot >= 0 && sourceSlot < inventorySlots.length) {
      const next = [...inventorySlots];
      [next[slot], next[sourceSlot]] = [next[sourceSlot], next[slot]];
      updatePlayerInventory(next);
      setPickedSlot(slot);
      return;
    }
    const type = Number(rawType) as BlockType;

    if (
      Number.isInteger(type) &&
      type > BlockType.AIR &&
      BLOCK_NAMES[type]
    ) {
      if (mode === 'CREATIVE') {
        const added = addItems(inventorySlots, type, getMaxStackSize(type));
        updatePlayerInventory(added.slots);
      }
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
          overflowY: 'auto',
          overflowX: 'hidden',
        }}
      >
        {/* Header */}
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
            <div style={{ fontSize: 18, fontWeight: 700, color: '#111', letterSpacing: 1 }}>
              INVENTAR
            </div>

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
                color: '#111',
                border: '1px solid #555',
                cursor: 'pointer',
                userSelect: 'none',
              }}
              title="Klicken zum Umschalten zwischen PC- und Touch-Modus"
            >
              {isTouch ? 'Touch-Modus: Tippen (Klicken zum Wechseln)' : 'PC-Modus: Ziehen & Klicken (Tippen zum Wechseln)'}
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

        {/* Crafting Grid */}
        <div style={{
          background: '#a4a4a4',
          border: '2px solid #555',
          padding: '8px 12px',
          display: 'flex',
          alignItems: 'center',
          gap: 14,
          flexWrap: 'wrap',
        }}>
          <div style={{ fontWeight: 700, fontSize: 15, minWidth: 68 }}>
            Handwerk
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
                  // FIX: dropEffect muss zum effectAllowed der Quelle passen
                  e.dataTransfer.dropEffect = e.dataTransfer.effectAllowed === 'move' ? 'move' : 'copy';
                }}
                onDrop={e => handleDropOnCraftSlot(e, index)}
                onClick={isTouch ? undefined : () => handleCraftSlotInteract(index)}
                onTouchEnd={isTouch ? e => {
                  e.stopPropagation();
                  e.preventDefault();
                  handleCraftSlotInteract(index);
                } : undefined}
                title={heldItem !== null ? 'Item hier ablegen' : type !== BlockType.AIR ? 'Entfernen' : 'Leeres Feld'}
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
            title={craftOutput ? `${BLOCK_NAMES[craftOutput.type]} nehmen` : 'Kein gültiges Rezept'}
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

          <div style={{ fontSize: 10, color: '#333', lineHeight: 1.35, flex: 1, minWidth: 150 }}>
            {isTouch
              ? '1. Item unten antippen → 2. Auf Crafting- oder Hotbar-Slot tippen.'
              : 'Item anklicken & auf Slot klicken oder per Maus direkt ins Feld ziehen.'}
          </div>
        </div>

        {/* Survival inventory and equipment */}
        <div style={{ display: 'flex', gap: 12, alignItems: 'flex-start', flexWrap: 'wrap' }}>
          <div style={{ flex: '1 1 400px', minWidth: 0 }}>
            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(9, minmax(30px, 1fr))', gap: 3, marginBottom: 7 }}>
              {Array.from({ length: 27 }, (_, offset) => offset + 9).map(index => {
                const stack = inventorySlots[index];
                return (
                  <div
                    key={index}
                    data-touch-btn="1"
                    data-inventory-slot={index}
                    draggable={!isTouch && stack !== null}
                    onDragStart={event => {
                      if (!stack || isTouch) { event.preventDefault(); return; }
                      event.stopPropagation();
                      event.dataTransfer.setData('application/x-inventory-slot', String(index));
                      event.dataTransfer.effectAllowed = 'move';
                    }}
                    onPointerDown={event => handleTouchSlotPointerDown(event, index)}
                    onPointerMove={handleTouchSlotPointerMove}
                    onPointerUp={handleTouchSlotPointerUp}
                    onClick={isTouch ? undefined : () => interactPlayerSlot(index)}
                    onContextMenu={event => { event.preventDefault(); interactPlayerSlot(index, true); }}
                    onDragOver={event => { if (!isTouch) event.preventDefault(); }}
                    onDrop={event => handleDropOnHotbarSlot(event, index)}
                    style={{
                      aspectRatio: '1', minWidth: 30, position: 'relative', display: 'grid',
                      placeItems: 'center', background: '#777', border: '2px solid #444',
                      boxShadow: 'inset 1px 1px 0 #aaa', touchAction: 'none',
                      outline: index === pickedSlot ? '2px solid #ffe030' : 'none',
                    }}
                  >
                    {stack && <div style={{ ...blockSwatch(stack.type, 27), width: '72%', height: '72%' }} />}
                    {stack && <span style={{ position: 'absolute', right: 2, bottom: 1, color: '#fff', fontSize: 10, fontWeight: 700, textShadow: '1px 1px #000' }}>{stack.count}</span>}
                  </div>
                );
              })}
            </div>
            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(9, minmax(30px, 1fr))', gap: 3 }}>
              {Array.from({ length: 9 }, (_, index) => {
                const stack = inventorySlots[index];
                return (
                  <div
                    key={index}
                    data-touch-btn="1"
                    data-inventory-slot={index}
                    draggable={!isTouch && stack !== null}
                    onDragStart={event => {
                      if (!stack || isTouch) { event.preventDefault(); return; }
                      event.stopPropagation();
                      event.dataTransfer.setData('application/x-inventory-slot', String(index));
                      event.dataTransfer.effectAllowed = 'move';
                    }}
                    onPointerDown={event => handleTouchSlotPointerDown(event, index)}
                    onPointerMove={handleTouchSlotPointerMove}
                    onPointerUp={handleTouchSlotPointerUp}
                    onClick={isTouch ? undefined : () => interactPlayerSlot(index)}
                    onContextMenu={event => { event.preventDefault(); interactPlayerSlot(index, true); }}
                    onDragOver={event => { if (!isTouch) event.preventDefault(); }}
                    onDrop={event => handleDropOnHotbarSlot(event, index)}
                    style={{
                      aspectRatio: '1', minWidth: 30, position: 'relative', display: 'grid',
                      placeItems: 'center', background: index === pickedSlot ? '#a7a04e' : '#777',
                      border: index === pickedSlot ? '2px solid #ffe030' : '2px solid #444',
                      boxShadow: 'inset 1px 1px 0 #aaa', touchAction: 'none',
                    }}
                  >
                    {stack && <div style={{ ...blockSwatch(stack.type, 27), width: '72%', height: '72%' }} />}
                    {stack && <span style={{ position: 'absolute', right: 2, bottom: 1, color: '#fff', fontSize: 10, fontWeight: 700, textShadow: '1px 1px #000' }}>{stack.count}</span>}
                    <span style={{ position: 'absolute', left: 2, top: 0, color: '#ddd', fontSize: 8 }}>{index + 1}</span>
                  </div>
                );
              })}
            </div>
          </div>
          <div style={{ width: 146, display: 'grid', gridTemplateColumns: 'repeat(2, 1fr)', gap: 5 }}>
            <div style={{ gridColumn: '1 / -1', textAlign: 'center', fontSize: 10, fontWeight: 700 }}>AUSRÜSTUNG</div>
            {armorSlots.map((stack, index) => (
              <div
                key={index}
                data-touch-btn="1"
                onClick={isTouch ? undefined : () => interactArmorSlot(index)}
                onTouchEnd={isTouch ? event => { event.preventDefault(); event.stopPropagation(); interactArmorSlot(index); } : undefined}
                onDragOver={event => { if (!isTouch) event.preventDefault(); }}
                onDrop={event => dropInventoryStack(event, index)}
                title={['Helm', 'Brustpanzer', 'Hose', 'Stiefel'][index]}
                style={{
                  aspectRatio: '1', position: 'relative', display: 'grid', placeItems: 'center',
                  background: '#777', border: '2px solid #444', boxShadow: 'inset 1px 1px 0 #aaa',
                  outline: cursorStack && isArmorAllowed(index, cursorStack) ? '2px solid #ffe030' : undefined,
                }}
              >
                {stack ? <div style={{ ...blockSwatch(stack.type, 28), width: '72%', height: '72%' }} /> : <span style={{ fontSize: 8, color: '#ccc' }}>{['HELM', 'BRUST', 'HOSE', 'STIEFEL'][index]}</span>}
              </div>
            ))}
            <div style={{ gridColumn: '1 / -1', textAlign: 'center', fontSize: 10, fontWeight: 700, marginTop: 4 }}>ZWEITHAND</div>
            <div
              data-touch-btn="1"
              onClick={isTouch ? undefined : interactOffhand}
              onTouchEnd={isTouch ? event => { event.preventDefault(); event.stopPropagation(); interactOffhand(); } : undefined}
              onDragOver={event => { if (!isTouch) event.preventDefault(); }}
              onDrop={event => dropInventoryStack(event, 'offhand')}
              style={{ gridColumn: '1 / -1', justifySelf: 'center', width: 44, height: 44, display: 'grid', placeItems: 'center', position: 'relative', background: '#777', border: '2px solid #444', boxShadow: 'inset 1px 1px 0 #aaa' }}
            >
              {offhandSlot ? <div style={{ ...blockSwatch(offhandSlot.type, 30), width: 30, height: 30 }} /> : <span style={{ fontSize: 8, color: '#ccc' }}>F</span>}
            </div>
            {cursorStack && (
              <div style={{ gridColumn: '1 / -1', fontSize: 9, textAlign: 'center' }}>
                Cursor: {BLOCK_NAMES[cursorStack.type]} ×{cursorStack.count}
              </div>
            )}
          </div>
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
                  {cnt !== undefined && cnt > 0 && (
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
