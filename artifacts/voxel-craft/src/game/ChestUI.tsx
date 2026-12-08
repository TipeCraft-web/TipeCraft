import { useState } from 'react';
import { BlockType, BLOCK_NAMES } from './blocks';
import { blockSwatch } from './Inventory';
import { tapProps } from './MenuUI';

// Kiste im gleichen Look wie das Inventar: graues Panel, dunkler Rand, gleiche Block-Symbole.

interface Props {
  contents:    BlockType[];
  counts:      Record<number, number>;
  onClose:     () => void;
  onContentsChange: (newContents: BlockType[], newCounts: Record<number, number>) => void;
}

function SlotCell({
  block, count, selected, onAction,
}: {
  block: BlockType;
  count?: number;
  selected?: boolean;
  onAction: () => void;
}) {
  const name = block === BlockType.AIR ? 'Leerer Platz' : BLOCK_NAMES[block] ?? '?';
  return (
    <div
      role="button"
      aria-label={name}
      aria-pressed={selected === true}
      title={name}
      data-touch-btn="1"
      {...tapProps(onAction)}
      style={{
        width: 46, height: 46, borderRadius: 5, boxSizing: 'border-box',
        background: selected ? '#ffe875' : '#8e8e8e',
        border: selected ? '2px solid #997a00' : '2px solid #5f5f5f',
        boxShadow: selected ? 'none' : 'inset 2px 2px 0 rgba(0,0,0,0.25), inset -2px -2px 0 rgba(255,255,255,0.25)',
        display: 'flex', alignItems: 'center', justifyContent: 'center',
        position: 'relative', cursor: 'pointer', flexShrink: 0,
        userSelect: 'none', WebkitUserSelect: 'none',
      }}
    >
      {block !== BlockType.AIR && (
        <div style={{ position: 'relative', ...blockSwatch(block, 32) }}>
          {count !== undefined && count > 0 && (
            <div style={{
              position: 'absolute', bottom: -4, right: -4,
              background: '#333', color: '#fff', fontSize: 9, fontWeight: 700,
              padding: '1px 3px', borderRadius: 3, lineHeight: 1.1,
            }}>{count}</div>
          )}
        </div>
      )}
    </div>
  );
}

export default function ChestUI({ contents, counts, onClose, onContentsChange }: Props) {
  const [selected, setSelected] = useState<{ source: 'chest' | 'inv'; idx: number } | null>(null);

  const invBlocks: { type: BlockType; count: number }[] = Object.entries(counts)
    .filter(([, c]) => c > 0)
    .map(([k, c]) => ({ type: Number(k) as BlockType, count: c }));

  function handleChestSlot(idx: number) {
    const slot = contents[idx];
    if (!selected) {
      if (slot !== BlockType.AIR) setSelected({ source: 'chest', idx });
      return;
    }

    if (selected.source === 'chest' && selected.idx === idx) {
      setSelected(null);
      return;
    }

    if (selected.source === 'chest') {
      const newContents = [...contents];
      const tmp = newContents[idx];
      newContents[idx] = newContents[selected.idx];
      newContents[selected.idx] = tmp;
      onContentsChange(newContents, counts);
      setSelected(null);
      return;
    }

    if (selected.source === 'inv') {
      const item = invBlocks[selected.idx];
      if (!item) { setSelected(null); return; }
      const newContents = [...contents];
      const oldBlock = newContents[idx];
      newContents[idx] = item.type;
      const newCounts = { ...counts };
      newCounts[item.type] = (newCounts[item.type] || 0) - 1;
      if (newCounts[item.type] <= 0) delete newCounts[item.type];
      if (oldBlock !== BlockType.AIR) {
        newCounts[oldBlock] = (newCounts[oldBlock] || 0) + 1;
      }
      onContentsChange(newContents, newCounts);
      setSelected(null);
      return;
    }

    setSelected(null);
  }

  function handleInvSlot(idx: number) {
    const item = invBlocks[idx];
    if (!selected) {
      if (item) setSelected({ source: 'inv', idx });
      return;
    }

    if (selected.source === 'inv' && selected.idx === idx) {
      setSelected(null);
      return;
    }

    if (selected.source === 'chest') {
      const chestSlot = selected.idx;
      const takenBlock = contents[chestSlot];
      if (takenBlock === BlockType.AIR) { setSelected(null); return; }
      const newContents = [...contents];
      newContents[chestSlot] = BlockType.AIR;
      const newCounts = { ...counts };
      newCounts[takenBlock] = (newCounts[takenBlock] || 0) + 1;
      onContentsChange(newContents, newCounts);
      setSelected(null);
      return;
    }

    if (item) {
      const empty = contents.indexOf(BlockType.AIR);
      if (empty !== -1) {
        const newContents = [...contents];
        newContents[empty] = item.type;
        const newCounts = { ...counts };
        newCounts[item.type] = (newCounts[item.type] || 0) - 1;
        if (newCounts[item.type] <= 0) delete newCounts[item.type];
        onContentsChange(newContents, newCounts);
      }
      setSelected(null);
    }
  }

  const chestRows = [0, 1, 2].map(row => contents.slice(row * 9, row * 9 + 9));
  const selectedName = selected
    ? (selected.source === 'chest' ? BLOCK_NAMES[contents[selected.idx]] : BLOCK_NAMES[invBlocks[selected.idx]?.type]) ?? '?'
    : null;

  return (
    <div
      data-no-look="1"
      style={{
        position: 'fixed', inset: 0, zIndex: 60,
        background: 'rgba(0,0,0,0.82)',
        display: 'flex', alignItems: 'center', justifyContent: 'center',
      }}
      onClick={onClose}
    >
      <div
        data-no-look="1"
        onClick={e => e.stopPropagation()}
        onTouchStart={e => e.stopPropagation()}
        style={{
          background: '#bcbcbc', border: '3px solid #333', borderRadius: 2,
          padding: 12, width: 520, maxWidth: '97vw', maxHeight: '94dvh', boxSizing: 'border-box',
          color: '#111', fontFamily: 'Arial, sans-serif',
          display: 'flex', flexDirection: 'column', gap: 9, overflow: 'hidden',
          touchAction: 'manipulation',
        }}
      >
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
          <div style={{ fontSize: 18, fontWeight: 700, letterSpacing: 1 }}>CHEST</div>
          <div
            role="button"
            aria-label="Schließen"
            data-touch-btn="1"
            {...tapProps(onClose)}
            style={{
              cursor: 'pointer', fontSize: 18, fontWeight: 700, color: '#222',
              padding: '2px 10px', background: '#a4a4a4', border: '2px solid #555', borderRadius: 3,
            }}
          >✕</div>
        </div>

        <div style={{ fontSize: 11, color: '#333', minHeight: 14 }}>
          {selectedName
            ? `Ausgewählt: ${selectedName} — tippe einen Platz, um es dorthin zu legen`
            : 'Tippe einen Platz zum Auswählen, dann einen anderen zum Verschieben'}
        </div>

        {/* Kisten-Gitter: 3 Reihen × 9 Spalten */}
        <div style={{ background: '#a4a4a4', border: '2px solid #555', padding: 8, display: 'flex', flexDirection: 'column', gap: 4, alignSelf: 'flex-start', maxWidth: '100%', overflowX: 'auto' }}>
          {chestRows.map((row, ri) => (
            <div key={ri} style={{ display: 'flex', gap: 4 }}>
              {row.map((block, ci) => {
                const idx = ri * 9 + ci;
                return (
                  <SlotCell
                    key={idx}
                    block={block}
                    selected={selected?.source === 'chest' && selected.idx === idx}
                    onAction={() => handleChestSlot(idx)}
                  />
                );
              })}
            </div>
          ))}
        </div>

        {/* Inventar */}
        <div style={{ fontWeight: 700, fontSize: 15 }}>Inventar</div>
        <div style={{ background: '#a4a4a4', border: '2px solid #555', padding: 8, overflowY: 'auto', minHeight: 54 }}>
          {invBlocks.length === 0 ? (
            <div style={{ fontSize: 12, color: '#444', padding: '6px 2px' }}>Leer</div>
          ) : (
            <div style={{ display: 'flex', flexWrap: 'wrap', gap: 4 }}>
              {invBlocks.map((item, idx) => (
                <SlotCell
                  key={idx}
                  block={item.type}
                  count={item.count}
                  selected={selected?.source === 'inv' && selected.idx === idx}
                  onAction={() => handleInvSlot(idx)}
                />
              ))}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
