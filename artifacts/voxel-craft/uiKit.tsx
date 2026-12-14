import { useRef, type CSSProperties, type ReactNode } from 'react';
import { BlockType, BLOCK_COLORS, isItemOnly } from './blocks';
import { blockTextureUrl } from './textures';
import { getToolIconStyle, itemIconIsCube } from './itemIcons';
import type { InventorySlot } from './inventoryModel';

export const UI_FONT = '"Courier New", monospace';
export const SLOT_SIZE = 44;

export function colorStr(t: BlockType): string {
  const c = BLOCK_COLORS[t];
  if (!c) return '#555';
  return `rgb(${Math.round(c[0] * 255)},${Math.round(c[1] * 255)},${Math.round(c[2] * 255)})`;
}

export function blockSwatch(type: BlockType, size: number): CSSProperties {
  const itemOnly = isItemOnly(type);
  if (!itemOnly && itemIconIsCube(type)) {
    return { width: size, height: size, boxSizing: 'border-box', ...getToolIconStyle(type) };
  }
  return {
    width: size, height: size, borderRadius: 2,
    backgroundColor: itemOnly ? 'transparent' : colorStr(type),
    backgroundImage: type !== BlockType.AIR && !itemOnly ? `url(${blockTextureUrl(type)})` : undefined,
    backgroundSize: 'cover', imageRendering: 'pixelated',
    border: itemOnly ? 'none' : '2px solid #5c5c5c',
    boxShadow: itemOnly ? 'none' : 'inset 2px 2px 0 rgba(255,255,255,0.35), inset -2px -2px 0 rgba(0,0,0,0.3)',
    boxSizing: 'border-box',
    ...getToolIconStyle(type),
  };
}

export const panelStyle: CSSProperties = {
  padding: '10px 12px 12px', background: '#c6c6c6', color: '#404040',
  borderTop: '3px solid #fff', borderLeft: '3px solid #fff',
  borderBottom: '3px solid #555', borderRight: '3px solid #555',
  outline: '3px solid #000', fontFamily: UI_FONT, maxWidth: '98vw', maxHeight: '96vh',
  overflow: 'auto', boxShadow: '0 10px 40px #000a', boxSizing: 'border-box',
};

export const insetStyle: CSSProperties = {
  background: '#8b8b8b',
  borderTop: '2px solid #373737', borderLeft: '2px solid #373737',
  borderBottom: '2px solid #fff', borderRight: '2px solid #fff',
};

export function Label({ children }: { children: ReactNode }) {
  return <div style={{ fontWeight: 700, fontSize: 13, margin: '2px 0 4px', color: '#404040' }}>{children}</div>;
}

export function Backdrop({ onClose, children }: { onClose: () => void; children: ReactNode }) {
  return (
    <div
      data-no-look="1"
      onClick={onClose}
      onContextMenu={e => e.preventDefault()}
      style={{
        position: 'fixed', inset: 0, zIndex: 75, display: 'flex', alignItems: 'center',
        justifyContent: 'center', background: 'rgba(0,0,0,0.72)', touchAction: 'manipulation',
      }}
    >
      {children}
    </div>
  );
}

export function ItemView({ stack, size = 30 }: { stack: InventorySlot; size?: number }) {
  if (!stack) return null;
  return (
    <>
      <div style={blockSwatch(stack.type, size)} />
      {stack.count > 1 && (
        <span style={{
          position: 'absolute', right: 2, bottom: 0, color: '#fff', fontWeight: 700, fontSize: 13,
          textShadow: '1px 1px 0 #3f3f3f', fontFamily: UI_FONT, pointerEvents: 'none',
        }}>{stack.count}</span>
      )}
    </>
  );
}

/** Tippen vs. Scrollen: löst nur aus, wenn sich der Finger/die Maus kaum bewegt hat. */
export function useTap(
  action: (info: { button: 0 | 2; shift: boolean }) => void,
): Pick<React.HTMLAttributes<HTMLElement>, 'onPointerDown' | 'onPointerUp' | 'onPointerCancel' | 'onPointerLeave'> {
  const start = useRef<{ x: number; y: number; button: 0 | 2; shift: boolean } | null>(null);
  return {
    onPointerDown: e => {
      e.stopPropagation();
      start.current = { x: e.clientX, y: e.clientY, button: e.button === 2 ? 2 : 0, shift: e.shiftKey };
    },
    onPointerUp: e => {
      const s = start.current;
      start.current = null;
      if (s && Math.hypot(e.clientX - s.x, e.clientY - s.y) < 10) action({ button: s.button, shift: s.shift });
    },
    onPointerCancel: () => { start.current = null; },
    onPointerLeave: () => { start.current = null; },
  };
}

export const scrollAreaProps = {
  onWheel: (e: React.WheelEvent) => e.stopPropagation(),
  style: { overflowY: 'auto', touchAction: 'pan-y', overscrollBehavior: 'contain' } as CSSProperties,
};

export interface SlotBoxProps {
  stack: InventorySlot;
  onPointerDown?: (e: React.PointerEvent) => void;
  onPointerEnter?: () => void;
  onPointerLeave?: () => void;
  highlight?: boolean;
  selected?: boolean;
  big?: boolean;
  ghost?: ReactNode;
  /** für scrollbare Listen (Palette): Tippen löst aus, Wischen scrollt */
  onActivate?: (info: { button: 0 | 2; shift: boolean }) => void;
}

export function SlotBox({
  stack, onPointerDown, onPointerEnter, onPointerLeave, highlight, selected, big, ghost, onActivate,
}: SlotBoxProps) {
  const size = big ? 56 : SLOT_SIZE;
  const tap = useTap(info => onActivate?.(info));
  const scrollable = Boolean(onActivate);
  return (
    <div
      role="button"
      data-touch-btn="1"
      {...(scrollable ? tap : { onPointerDown })}
      onPointerEnter={onPointerEnter}
      {...(scrollable ? {} : { onPointerLeave })}
      onContextMenu={e => e.preventDefault()}
      style={{
        width: size, height: size, boxSizing: 'border-box', flexShrink: 0, position: 'relative',
        background: highlight ? '#a9a9a9' : '#8b8b8b',
        borderTop: '2px solid #373737', borderLeft: '2px solid #373737',
        borderBottom: '2px solid #fff', borderRight: '2px solid #fff',
        outline: selected ? '3px solid #fff' : 'none', outlineOffset: -3,
        display: 'flex', alignItems: 'center', justifyContent: 'center',
        cursor: 'pointer', userSelect: 'none', WebkitUserSelect: 'none', touchAction: scrollable ? 'pan-y' : 'none',
      }}
    >
      {stack ? <ItemView stack={stack} size={big ? 38 : 30} /> : ghost}
    </div>
  );
}

export function Row({ children, gap = 0 }: { children: ReactNode; gap?: number }) {
  return <div style={{ display: 'flex', gap }}>{children}</div>;
}
