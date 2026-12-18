import { useMemo, useState } from 'react';
import { BlockType, BLOCK_NAMES } from './blocks';
import {
  RECIPES, RECIPE_CATEGORIES, canCraftRecipe, recipeNeeds,
  type Recipe, type RecipeCategory,
} from './craftingRecipes';
import { countInventory, type InventorySlot } from './inventoryModel';
import { blockSwatch, insetStyle, scrollAreaProps, useTap, UI_FONT } from './uiKit';

export { craftingParts, fillRecipe } from './core/containerRules';

const names = (types: readonly BlockType[]) =>
  types.length > 3 ? `${BLOCK_NAMES[types[0]] ?? '?'} (o. ä.)` : types.map(t => BLOCK_NAMES[t] ?? '?').join(' / ');

function RecipeTile({
  recipe, ok, onPick, onHover,
}: { recipe: Recipe; ok: boolean; onPick: (r: Recipe) => void; onHover: (r: Recipe | null) => void }) {
  const tap = useTap(() => { if (ok) onPick(recipe); });
  return (
    <div
      role="button"
      data-touch-btn="1"
      {...tap}
      onPointerEnter={() => onHover(recipe)}
      onPointerOut={() => onHover(null)}
      style={{
        width: 38, height: 38, boxSizing: 'border-box', position: 'relative',
        display: 'flex', alignItems: 'center', justifyContent: 'center',
        background: ok ? '#b5b5b5' : '#6f6f6f', cursor: ok ? 'pointer' : 'default',
        borderTop: '2px solid #fff', borderLeft: '2px solid #fff',
        borderBottom: '2px solid #373737', borderRight: '2px solid #373737',
        opacity: ok ? 1 : 0.55, userSelect: 'none', touchAction: 'pan-y',
      }}
    >
      <div style={blockSwatch(recipe.result, 26)} />
      {recipe.count > 1 && (
        <span style={{ position: 'absolute', right: 1, bottom: -1, fontSize: 10, fontWeight: 700, color: '#fff', textShadow: '1px 1px 0 #333' }}>{recipe.count}</span>
      )}
    </div>
  );
}

export function RecipeBook({
  gridSize, inv, onPick,
}: {
  gridSize: number;
  inv: InventorySlot[];
  onPick: (recipe: Recipe) => void;
}) {
  const [cat, setCat] = useState<RecipeCategory | 'all'>('all');
  const [query, setQuery] = useState('');
  const [onlyCraftable, setOnlyCraftable] = useState(false);
  const [hovered, setHovered] = useState<Recipe | null>(null);
  const counts = useMemo(() => countInventory(inv), [inv]);

  const list = useMemo(() => {
    const q = query.trim().toLowerCase();
    return RECIPES
      .filter(r => gridSize >= 3 || !r.needsTable)
      .filter(r => cat === 'all' || r.category === cat)
      .filter(r => !q || (BLOCK_NAMES[r.result] ?? '').toLowerCase().includes(q))
      .map(r => ({ r, ok: canCraftRecipe(r, counts, gridSize) }))
      .filter(x => !onlyCraftable || x.ok)
      // herstellbare zuerst
      .sort((a, b) => Number(b.ok) - Number(a.ok));
  }, [gridSize, cat, query, counts, onlyCraftable]);

  const tab = (key: RecipeCategory | 'all', label: string) => (
    <div
      key={key}
      role="button"
      data-touch-btn="1"
      onPointerDown={e => { e.preventDefault(); e.stopPropagation(); setCat(key); }}
      style={{
        padding: '3px 6px', fontSize: 11, fontWeight: 700, cursor: 'pointer', userSelect: 'none',
        background: cat === key ? '#c6c6c6' : '#8b8b8b', color: '#222',
        border: '2px solid #373737', borderBottom: cat === key ? '2px solid #c6c6c6' : '2px solid #373737',
      }}
    >{label}</div>
  );

  return (
    <div style={{ width: 232, display: 'flex', flexDirection: 'column', gap: 6, fontFamily: UI_FONT }}>
      <div style={{ fontWeight: 700, fontSize: 13 }}>Rezeptbuch</div>
      <input
        value={query}
        onChange={e => setQuery(e.target.value)}
        onKeyDown={e => e.stopPropagation()}
        placeholder="Suchen…"
        style={{ padding: '4px 6px', fontFamily: UI_FONT, fontSize: 12, background: '#fff', border: '2px solid #373737' }}
      />
      <div style={{ display: 'flex', flexWrap: 'wrap', gap: 2 }}>
        {tab('all', 'Alle')}
        {RECIPE_CATEGORIES.map(c => tab(c.key, c.label))}
      </div>
      <label style={{ fontSize: 11, display: 'flex', alignItems: 'center', gap: 4, cursor: 'pointer' }}>
        <input type="checkbox" checked={onlyCraftable} onChange={e => setOnlyCraftable(e.target.checked)} />
        Nur herstellbare
      </label>
      <div onWheel={scrollAreaProps.onWheel} style={{ ...insetStyle, ...scrollAreaProps.style, padding: 4, height: 198 }}>
        <div style={{ display: 'flex', flexWrap: 'wrap', gap: 2 }}>
          {list.map(({ r, ok }) => (
            <RecipeTile key={r.id} recipe={r} ok={ok} onPick={onPick} onHover={setHovered} />
          ))}
          {list.length === 0 && <div style={{ fontSize: 12, padding: 6 }}>Keine Rezepte gefunden.</div>}
        </div>
      </div>
      <div style={{ minHeight: 64, fontSize: 11, lineHeight: 1.35 }}>
        {hovered ? (
          <>
            <b>{BLOCK_NAMES[hovered.result]}{hovered.count > 1 ? ` ×${hovered.count}` : ''}</b>
            {hovered.needsTable && <span style={{ color: '#8a3b00' }}> (Werkbank)</span>}
            <div>{recipeNeeds(hovered).map(n => `${n.count}× ${names(n.options)}`).join(', ')}</div>
            <div style={{ color: '#555' }}>{hovered.shapeless ? 'Beliebige Anordnung' : 'Feste Anordnung'}</div>
          </>
        ) : <span style={{ color: '#555' }}>Tippe ein Rezept an, um es ins Gitter zu legen.</span>}
      </div>
    </div>
  );
}
