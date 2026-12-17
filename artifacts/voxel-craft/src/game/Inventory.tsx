import { useMemo, useState } from 'react';
import { BlockType, BLOCK_NAMES } from './blocks';
import ContainerScreen, { type ScreenApi } from './ContainerScreen';
import {
  INV_ALL, INV_HOTBAR, INV_MAIN, insertStack, type Groups, type MoveTarget, type Rules,
} from './containerEngine';
import { RecipeBook, craftingParts, fillRecipe } from './craftingUi';
import {
  getArmorSlot, getMaxStackSize, type ArmorSlots, type InventorySlot,
} from './inventoryModel';
import { SlotBox, Label, Row, blockSwatch, insetStyle, scrollAreaProps, UI_FONT } from './uiKit';

export { blockSwatch } from './uiKit';

interface Props {
  mode: 'CREATIVE' | 'SURVIVAL';
  selectedSlot?: number;
  inventorySlots: InventorySlot[];
  armorSlots: ArmorSlots;
  offhandSlot: InventorySlot;
  onInventoryChange: (slots: InventorySlot[], armor: ArmorSlots, offhand: InventorySlot) => void;
  onClose: () => void;
  // Altlasten (werden nicht mehr benötigt)
  counts?: Record<number, number>;
  onAssign?: (slot: number, type: BlockType) => void;
  onCraft?: unknown;
}

type Cat = 'all' | 'natural' | 'stone' | 'wood' | 'ores' | 'color' | 'building' | 'special' | 'tools' | 'food';
const CATS: { key: Cat; label: string }[] = [
  { key: 'all', label: 'Alle' }, { key: 'natural', label: 'Natur' }, { key: 'stone', label: 'Stein' },
  { key: 'wood', label: 'Holz' }, { key: 'ores', label: 'Erze' }, { key: 'color', label: 'Farben' },
  { key: 'building', label: 'Bauen' }, { key: 'special', label: 'Spezial' },
  { key: 'tools', label: 'Werkzeug' }, { key: 'food', label: 'Essen' },
];

function getBlockCat(t: BlockType): Cat {
  if (t >= BlockType.TALL_GRASS && t <= BlockType.DANDELION) return 'natural';
  if (t === BlockType.TORCH || t === BlockType.STONE_SLAB) return 'building';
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

const isWaterType = (t: number) =>
  t === BlockType.WATER || (t >= BlockType.WATER_FLOW_7 && t <= BlockType.WATER_FLOW_1) ||
  (t >= BlockType.LAVA_FLOW_3 && t <= BlockType.LAVA_FLOW_1);
const PALETTE: BlockType[] = Array.from({ length: BlockType.STRING }, (_, i) => i + 1)
  .filter(t => !isWaterType(t))
  .concat(BlockType.TALL_GRASS, BlockType.POPPY, BlockType.DANDELION, BlockType.TORCH, BlockType.STONE_SLAB) as BlockType[];

const armorTarget = (stack: NonNullable<InventorySlot>, groups: Groups): MoveTarget[] | null => {
  const slot = getArmorSlot(stack.type);
  if (slot === null || groups.armor[slot]) return null;
  return [{ group: 'armor', from: slot, to: slot + 1 }];
};

function buildRules(): Rules {
  const craft = craftingParts();
  return {
    defs: {
      ...craft.defs,
      armor: { maxStack: 1, accepts: (t, i) => getArmorSlot(t) === i },
      offhand: {},
    },
    recompute: craft.recompute,
    onTake: craft.onTake,
    quickMove: (group, index, stack, groups) => {
      if (group === 'inv') {
        const armor = armorTarget(stack, groups);
        if (armor) return armor;
        return index < 9 ? [INV_MAIN] : [INV_HOTBAR];
      }
      return INV_ALL;
    },
  };
}

function PlayerFigure() {
  return (
    <div style={{ ...insetStyle, width: 92, height: 176, display: 'flex', flexDirection: 'column', alignItems: 'center', justifyContent: 'center', gap: 2, background: '#3a3a3a' }}>
      <div style={{ width: 28, height: 28, background: '#b9855c', border: '2px solid #00000055' }} />
      <div style={{ display: 'flex', gap: 2 }}>
        <div style={{ width: 12, height: 44, background: '#b9855c' }} />
        <div style={{ width: 28, height: 44, background: '#2f8fbf' }} />
        <div style={{ width: 12, height: 44, background: '#b9855c' }} />
      </div>
      <div style={{ display: 'flex', gap: 2 }}>
        <div style={{ width: 13, height: 44, background: '#3b3b9a' }} />
        <div style={{ width: 13, height: 44, background: '#3b3b9a' }} />
      </div>
    </div>
  );
}

function PlayerSlots({ api }: { api: ScreenApi }) {
  return (
    <>
      <Label>Inventar</Label>
      {[0, 1, 2].map(r => (
        <Row key={r}>{Array.from({ length: 9 }, (_, c) => api.slot('inv', 9 + r * 9 + c))}</Row>
      ))}
      <div style={{ height: 8 }} />
      <Row>{Array.from({ length: 9 }, (_, c) => api.slot('inv', c))}</Row>
    </>
  );
}

function CreativePalette({ api }: { api: ScreenApi }) {
  const [cat, setCat] = useState<Cat>('all');
  const [query, setQuery] = useState('');
  const items = useMemo(() => {
    const q = query.trim().toLowerCase();
    return PALETTE.filter(t => (cat === 'all' || getBlockCat(t) === cat) &&
      (!q || (BLOCK_NAMES[t] ?? '').toLowerCase().includes(q)));
  }, [cat, query]);

  const pick = (type: BlockType, button: 0 | 2, shift: boolean) => {
    api.update(state => {
      if (state.cursor) return { ...state, cursor: null }; // Item auf Palette = löschen
      const full = { type, count: getMaxStackSize(type) };
      if (shift) {
        const inserted = insertStack(state.groups, rulesRef, INV_ALL, full);
        return { ...state, groups: inserted.groups };
      }
      return { ...state, cursor: button === 2 ? { type, count: 1 } : full };
    });
  };

  return (
    <div style={{ width: 9 * 44 }}>
      <Label>Kreativ-Inventar</Label>
      <input
        value={query}
        onChange={e => setQuery(e.target.value)}
        onKeyDown={e => e.stopPropagation()}
        placeholder="Suchen…"
        style={{ width: '100%', boxSizing: 'border-box', padding: '4px 6px', fontFamily: UI_FONT, fontSize: 12, border: '2px solid #373737', marginBottom: 4 }}
      />
      <div style={{ display: 'flex', flexWrap: 'wrap', gap: 2, marginBottom: 4 }}>
        {CATS.map(c => (
          <div
            key={c.key}
            role="button"
            data-touch-btn="1"
            onPointerDown={e => { e.preventDefault(); e.stopPropagation(); setCat(c.key); }}
            style={{
              padding: '3px 6px', fontSize: 11, fontWeight: 700, cursor: 'pointer', userSelect: 'none',
              background: cat === c.key ? '#c6c6c6' : '#8b8b8b', border: '2px solid #373737', color: '#222',
            }}
          >{c.label}</div>
        ))}
      </div>
      <div onWheel={scrollAreaProps.onWheel} style={{ ...insetStyle, ...scrollAreaProps.style, height: 5 * 44 }}>
        <div style={{ display: 'flex', flexWrap: 'wrap', width: 9 * 44 }}>
          {items.map(type => (
            <SlotBox
              key={type}
              stack={{ type, count: 1 }}
              onActivate={({ button, shift }) => pick(type, button, shift)}
            />
          ))}
        </div>
      </div>
    </div>
  );
}

const rulesRef: Rules = buildRules();

export default function Inventory({
  mode, inventorySlots, armorSlots, offhandSlot, onInventoryChange, onClose,
}: Props) {
  const rules = rulesRef;
  const initial: Groups = useMemo(() => ({
    inv: [...inventorySlots],
    armor: [...armorSlots],
    offhand: [offhandSlot],
    craft: Array<InventorySlot>(4).fill(null),
    craftOut: [null],
  }), []); // eslint-disable-line react-hooks/exhaustive-deps
  const [bookOpen, setBookOpen] = useState(
    () => typeof window !== 'undefined' && window.innerWidth >= 980,
  );
  const creative = mode === 'CREATIVE';

  return (
    <ContainerScreen
      rules={rules}
      initial={initial}
      returnOnClose={['craft']}
      onClose={onClose}
      onCommit={groups => onInventoryChange(
        groups.inv, groups.armor as unknown as ArmorSlots, groups.offhand[0] ?? null,
      )}
    >
      {api => (
        <div style={{ display: 'flex', gap: 14, alignItems: 'flex-start' }}>
          {!creative && bookOpen && (
            <RecipeBook
              gridSize={2}
              inv={api.groups.inv}
              onPick={recipe => api.update(state => fillRecipe(state, rules, recipe, 2))}
            />
          )}
          <div>
            {creative ? (
              <>
                <CreativePalette api={api} />
                <div style={{ display: 'flex', gap: 10, margin: '10px 0 2px', alignItems: 'center' }}>
                  <div style={{ display: 'flex', flexDirection: 'column' }}>
                    {[0, 1, 2, 3].map(i => api.slot('armor', i))}
                  </div>
                  <div style={{ display: 'flex', flexDirection: 'column' }}>
                    {api.slot('offhand', 0)}
                    <div style={{ fontSize: 10, textAlign: 'center' }}>Zweit-<br />hand</div>
                  </div>
                  <div><PlayerSlots api={api} /></div>
                </div>
              </>
            ) : (
              <>
                <div style={{ display: 'flex', gap: 10, alignItems: 'center', marginBottom: 10 }}>
                  <div style={{ display: 'flex', flexDirection: 'column' }}>
                    {[0, 1, 2, 3].map(i => api.slot('armor', i))}
                  </div>
                  <PlayerFigure />
                  <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', gap: 4 }}>
                    {api.slot('offhand', 0)}
                    <div style={{ fontSize: 10 }}>Zweithand</div>
                  </div>
                  <div style={{ display: 'flex', alignItems: 'center', gap: 8, marginLeft: 8 }}>
                    <div>
                      <Row>{api.slot('craft', 0)}{api.slot('craft', 1)}</Row>
                      <Row>{api.slot('craft', 2)}{api.slot('craft', 3)}</Row>
                    </div>
                    <span style={{ fontSize: 26, fontWeight: 700 }}>→</span>
                    {api.slot('craftOut', 0, { big: true })}
                  </div>
                </div>
                <PlayerSlots api={api} />
                <div
                  role="button"
                  data-touch-btn="1"
                  onPointerDown={e => { e.preventDefault(); e.stopPropagation(); setBookOpen(v => !v); }}
                  style={{
                    marginTop: 8, padding: '4px 8px', fontSize: 12, fontWeight: 700, textAlign: 'center',
                    background: '#8b8b8b', border: '2px solid #373737', cursor: 'pointer', userSelect: 'none', color: '#222',
                  }}
                >{bookOpen ? 'Rezeptbuch schließen' : 'Rezeptbuch öffnen'}</div>
              </>
            )}
          </div>
        </div>
      )}
    </ContainerScreen>
  );
}
void blockSwatch;
