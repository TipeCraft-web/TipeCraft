import { useMemo } from 'react';
import ContainerScreen from './ContainerScreen';
import { INV_HOTBAR, INV_MAIN, type Groups, type Rules } from './containerEngine';
import { getMaxStackSize, type InventorySlot } from './inventoryModel';
import { Label, Row } from './uiKit';

export const CHEST_COLUMNS = 9;

interface Props {
  contents: InventorySlot[];
  inventorySlots: InventorySlot[];
  onChange: (contents: InventorySlot[], inventorySlots: InventorySlot[]) => void;
  onClose: () => void;
}

const rules: Rules = {
  defs: { chest: {} },
  quickMove: (group, index) =>
    group === 'inv' ? [{ group: 'chest' }] : [INV_HOTBAR, INV_MAIN].reverse(),
};

/** Gleiche Items zusammenfassen und nach Typ sortieren. */
function sortSlots(slots: InventorySlot[]): InventorySlot[] {
  const totals = new Map<number, number>();
  for (const s of slots) if (s) totals.set(s.type, (totals.get(s.type) ?? 0) + s.count);
  const out: InventorySlot[] = [];
  for (const type of [...totals.keys()].sort((a, b) => a - b)) {
    let left = totals.get(type)!;
    const max = getMaxStackSize(type);
    while (left > 0) { const n = Math.min(max, left); out.push({ type, count: n }); left -= n; }
  }
  while (out.length < slots.length) out.push(null);
  return out;
}

export default function ChestUI({ contents, inventorySlots, onChange, onClose }: Props) {
  const initial: Groups = useMemo(() => ({
    chest: [...contents], inv: [...inventorySlots],
  }), []); // eslint-disable-line react-hooks/exhaustive-deps
  const rows = Math.ceil(contents.length / CHEST_COLUMNS);

  return (
    <ContainerScreen
      rules={rules}
      initial={initial}
      onClose={onClose}
      onCommit={groups => onChange(groups.chest, groups.inv)}
    >
      {api => (
        <div>
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
            <Label>Truhe</Label>
            <div
              role="button"
              data-touch-btn="1"
              onPointerDown={e => {
                e.preventDefault(); e.stopPropagation();
                api.update(state => ({ ...state, groups: { ...state.groups, chest: sortSlots(state.groups.chest) } }));
              }}
              style={{
                padding: '2px 8px', fontSize: 11, fontWeight: 700, background: '#8b8b8b',
                border: '2px solid #373737', cursor: 'pointer', userSelect: 'none', color: '#222',
              }}
            >Sortieren</div>
          </div>
          {Array.from({ length: rows }, (_, r) => (
            <Row key={r}>
              {Array.from({ length: CHEST_COLUMNS }, (_, c) => r * CHEST_COLUMNS + c)
                .filter(i => i < contents.length)
                .map(i => api.slot('chest', i))}
            </Row>
          ))}
          <div style={{ height: 12 }} />
          <Label>Inventar</Label>
          {[0, 1, 2].map(r => (
            <Row key={r}>{Array.from({ length: 9 }, (_, c) => api.slot('inv', 9 + r * 9 + c))}</Row>
          ))}
          <div style={{ height: 8 }} />
          <Row>{Array.from({ length: 9 }, (_, c) => api.slot('inv', c))}</Row>
        </div>
      )}
    </ContainerScreen>
  );
}
