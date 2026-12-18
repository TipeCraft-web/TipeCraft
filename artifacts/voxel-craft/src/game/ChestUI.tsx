import { useMemo } from 'react';
import ContainerScreen from './ContainerScreen';
import type { Groups } from './containerEngine';
import { rulesFor } from './core/containerRules';
import type { RemoteWindow } from './core/protocol';
import type { InventorySlot } from './inventoryModel';
import { Label, Row } from './uiKit';

export const CHEST_COLUMNS = 9;

interface Props {
  contents: InventorySlot[];
  inventorySlots: InventorySlot[];
  onChange: (contents: InventorySlot[], inventorySlots: InventorySlot[]) => void;
  onClose: () => void;
  remote?: RemoteWindow;
}

const rules = rulesFor('chest');

export default function ChestUI({ contents, inventorySlots, onChange, onClose, remote }: Props) {
  const initial: Groups = useMemo(() => remote ? remote.initial.groups : ({
    chest: [...contents], inv: [...inventorySlots],
  }), []); // eslint-disable-line react-hooks/exhaustive-deps
  const chestSize = initial.chest?.length ?? contents.length;
  const rows = Math.ceil(chestSize / CHEST_COLUMNS);

  return (
    <ContainerScreen
      rules={rules}
      initial={initial}
      remote={remote}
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
                api.act({ k: 'sort' });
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
                .filter(i => i < chestSize)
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
