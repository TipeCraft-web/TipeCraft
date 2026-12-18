import { useCallback, useMemo, useRef } from 'react';
import ContainerScreen from './ContainerScreen';
import type { Groups } from './containerEngine';
import { rulesFor } from './core/containerRules';
import type { RemoteWindow } from './core/protocol';
import { COOK_SECONDS, tickFurnace, type FurnaceContents } from './furnaceModel';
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
  remote?: RemoteWindow;
}

const rules = rulesFor('furnace');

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

export default function FurnaceUI({ contents, inventorySlots, onChange, onSimulate, onClose, remote }: FurnaceUIProps) {
  const meta = useRef({
    burnLeft: contents.burnLeft ?? 0, burnTotal: contents.burnTotal ?? 0, cook: contents.cook ?? 0,
  });
  const base = useRef(contents);

  const initial: Groups = useMemo(() => remote ? remote.initial.groups : ({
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


  return (
    <ContainerScreen
      rules={rules}
      initial={initial}
      remote={remote}
      onClose={onClose}
      tick={tick}
      onSimulate={g => onSimulate(toFurnace(g))}
      onCommit={g => onChange(toFurnace(g), g.inv)}
    >
      {api => {
        const m = api.extra ?? meta.current;
        const burning = m.burnLeft > 0;
        const flame = burning && m.burnTotal ? Math.max(0.05, m.burnLeft / m.burnTotal) : 0;
        const arrow = Math.min(1, m.cook / COOK_SECONDS);
        return (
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
        );
      }}
    </ContainerScreen>
  );
}
