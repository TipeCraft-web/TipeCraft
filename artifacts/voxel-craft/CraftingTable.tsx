import { useMemo, useState } from 'react';
import ContainerScreen from './ContainerScreen';
import { INV_ALL, INV_HOTBAR, INV_MAIN, type Groups, type Rules } from './containerEngine';
import { RecipeBook, craftingParts, fillRecipe } from './craftingUi';
import type { InventorySlot } from './inventoryModel';
import { Label, Row } from './uiKit';

interface Props {
  mode?: 'CREATIVE' | 'SURVIVAL';
  inventorySlots: InventorySlot[];
  onInventoryChange: (slots: InventorySlot[]) => void;
  onClose: () => void;
}

const craft = craftingParts();
const rules: Rules = {
  defs: craft.defs,
  recompute: craft.recompute,
  onTake: craft.onTake,
  quickMove: (group, index) => (group === 'inv' ? [index < 9 ? INV_MAIN : INV_HOTBAR] : INV_ALL),
};

export default function CraftingTable({ inventorySlots, onInventoryChange, onClose }: Props) {
  const initial: Groups = useMemo(() => ({
    inv: [...inventorySlots],
    craft: Array<InventorySlot>(9).fill(null),
    craftOut: [null],
  }), []); // eslint-disable-line react-hooks/exhaustive-deps
  const [bookOpen, setBookOpen] = useState(
    () => typeof window !== 'undefined' && window.innerWidth >= 980,
  );

  return (
    <ContainerScreen
      rules={rules}
      initial={initial}
      returnOnClose={['craft']}
      onClose={onClose}
      onCommit={groups => onInventoryChange(groups.inv)}
    >
      {api => (
        <div style={{ display: 'flex', gap: 14, alignItems: 'flex-start' }}>
          {bookOpen && (
            <RecipeBook
              gridSize={3}
              inv={api.groups.inv}
              onPick={recipe => api.update(state => fillRecipe(state, rules, recipe, 3))}
            />
          )}
          <div>
            <Label>Werkbank</Label>
            <div style={{ display: 'flex', alignItems: 'center', gap: 12, margin: '4px 0 12px', justifyContent: 'center' }}>
              <div>
                {[0, 1, 2].map(r => (
                  <Row key={r}>{[0, 1, 2].map(c => api.slot('craft', r * 3 + c))}</Row>
                ))}
              </div>
              <span style={{ fontSize: 28, fontWeight: 700 }}>→</span>
              {api.slot('craftOut', 0, { big: true })}
            </div>
            <Label>Inventar</Label>
            {[0, 1, 2].map(r => (
              <Row key={r}>{Array.from({ length: 9 }, (_, c) => api.slot('inv', 9 + r * 9 + c))}</Row>
            ))}
            <div style={{ height: 8 }} />
            <Row>{Array.from({ length: 9 }, (_, c) => api.slot('inv', c))}</Row>
            <div
              role="button"
              data-touch-btn="1"
              onPointerDown={e => { e.preventDefault(); e.stopPropagation(); setBookOpen(v => !v); }}
              style={{
                marginTop: 8, padding: '4px 8px', fontSize: 12, fontWeight: 700, textAlign: 'center',
                background: '#8b8b8b', border: '2px solid #373737', cursor: 'pointer', userSelect: 'none', color: '#222',
              }}
            >{bookOpen ? 'Rezeptbuch schließen' : 'Rezeptbuch öffnen'}</div>
          </div>
        </div>
      )}
    </ContainerScreen>
  );
}
