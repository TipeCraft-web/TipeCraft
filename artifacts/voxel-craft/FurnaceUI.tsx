import { useCallback, useMemo, useRef } from 'react';
import ContainerScreen from './ContainerScreen';
import { INV_ALL, INV_HOTBAR, INV_MAIN, type Groups, type Rules } from './containerEngine';
import {
  COOK_SECONDS, FUEL_SECONDS, SMELT_RECIPES, tickFurnace, type FurnaceContents,
} from './furnaceModel';
import type { InventorySlot } from './inventoryModel';
import { Label, Row } from './uiKit';

export type { FurnaceContents } from './furnaceModel';

interface FurnaceUIProps {
  /** bereits migriert und aufgeholt (siehe Game.handleFurnaceOpen) */
  contents: FurnaceContents;
  inventorySlots: InventorySlot[];
  onChange: (contents: FurnaceContents, inventorySlots: InventorySlot[]) => void;
  /** reine Simulation (kein Re-Render des Spiels) */
  onSimulate: (contents: FurnaceContents) => void;
  onClose: () => void;
}

const rules: Rules = {
  defs: {
    input: {},
    fuel: { accepts: t => FUEL_SECONDS.has(t) },
    output: { takeOnly: true },
  },
  quickMove: (group, _index, stack) => {
    if (group !== 'inv') return INV_ALL;
    if (SMELT_RECIPES.has(stack.type)) return [{ group: 'input' }];
    if (FUEL_SECONDS.has(stack.type)) return [{ group: 'fuel' }];
    return _index < 9 ? [INV_MAIN] : [INV_HOTBAR];
  },
};

function Flame({ fraction }: { fraction: number }) {
  const path = 'M7 0 C9 4 13 6 13 11 C13 14 10 16 7 16 C4 16 1 14 1 11 C1 8 3 7 4 5 C5 7 6 7 6 6 C6 4 6 2 7 0Z';
  return (
    <svg width="28" height="32" viewBox="0 0 14 16">
      <defs><clipPath id="flame-fill"><rect x="0" y={16 - 16 * fraction} width="14" height={16 * fraction} /></clipPath></defs>
      <path d={path} fill="#3b3b3b" />
      <path clipPath="url(#flame-fill)" d={path} fill="#ff8a1c" />
    </svg>
  );
}

function Arrow({ fraction }: { fraction: number }) {
  const path = 'M0 5 H13 V0 L22 8 L13 16 V11 H0Z';
  return (
    <svg width="44" height="32" viewBox="0 0 22 16">
      <defs><clipPath id="arrow-fill"><rect x="0" y="0" width={22 * fraction} height="16" /></clipPath></defs>
      <path d={path} fill="#3b3b3b" />
      <path clipPath="url(#arrow-fill)" d={path} fill="#f4f4f4" />
    </svg>
  );
}

export default function FurnaceUI({ contents, inventorySlots, onChange, onSimulate, onClose }: FurnaceUIProps) {
  const meta = useRef({
    burnLeft: contents.burnLeft ?? 0, burnTotal: contents.burnTotal ?? 0, cook: contents.cook ?? 0,
  });
  const base = useRef(contents);

  const initial: Groups = useMemo(() => ({
    inv: [...inventorySlots],
    input: [contents.input ?? null],
    fuel: [contents.fuel ?? null],
    output: [contents.output ?? null],
  }), []); // eslint-disable-line react-hooks/exhaustive-deps

  const toFurnace = useCallback((g: Groups): FurnaceContents => ({
    ...base.current,
    input: g.input[0], fuel: g.fuel[0], output: g.output[0],
    burnLeft: meta.current.burnLeft, burnTotal: meta.current.burnTotal, cook: meta.current.cook,
    lastTick: Date.now(),
  }), []);

  const tick = useCallback((g: Groups, seconds: number): Groups | null => {
    const next = tickFurnace(toFurnace(g), seconds);
    meta.current = { burnLeft: next.burnLeft ?? 0, burnTotal: next.burnTotal ?? 0, cook: next.cook ?? 0 };
    return { ...g, input: [next.input ?? null], fuel: [next.fuel ?? null], output: [next.output ?? null] };
  }, [toFurnace]);

  const burning = meta.current.burnLeft > 0;
  const flame = burning && meta.current.burnTotal ? Math.max(0.05, meta.current.burnLeft / meta.current.burnTotal) : 0;
  const arrow = Math.min(1, meta.current.cook / COOK_SECONDS);

  return (
    <ContainerScreen
      rules={rules}
      initial={initial}
      onClose={onClose}
      tick={tick}
      onSimulate={g => onSimulate(toFurnace(g))}
      onCommit={g => onChange(toFurnace(g), g.inv)}
    >
      {api => (
        <div>
          <Label>Ofen</Label>
          <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'center', gap: 14, margin: '4px 0 14px' }}>
            <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', gap: 2 }}>
              {api.slot('input', 0)}
              <Flame fraction={flame} />
              {api.slot('fuel', 0)}
            </div>
            <Arrow fraction={arrow} />
            {api.slot('output', 0, { big: true })}
          </div>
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
