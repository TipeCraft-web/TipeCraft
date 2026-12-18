/**
 * Protokoll zwischen Client und GameServer.
 *
 * Der Client sendet nur ABSICHTEN (Eingaben), der Server entscheidet und schickt ZUSTAND zurück.
 * Dieses Modul enthält nur Typen und reine Hilfsfunktionen – es läuft im Browser, im Worker und in Node.
 */
import type { InventorySlot } from '../inventoryModel';

export type Slot = InventorySlot;
export type GameMode = 'CREATIVE' | 'SURVIVAL';
export type WindowKind = 'inventory' | 'crafting' | 'furnace' | 'chest';
export type WindowGroups = Record<string, Slot[]>;

export interface Vec3 { x: number; y: number; z: number }

/** Fortschrittsdaten des Ofens (nur für die Anzeige). */
export interface FurnaceExtra { burnLeft: number; burnTotal: number; cook: number }

/** Ein am Boden liegendes Item, wie es über die Leitung geht. */
export interface WireDrop {
  id: number;
  type: number;
  count: number;
  x: number; y: number; z: number;
  vx?: number; vy?: number; vz?: number;
  /** Sekunden, bevor das Item aufgenommen werden darf */
  delay?: number;
}

/** Aktionen in einem offenen Fenster (Inventar, Werkbank, Ofen, Truhe). Client und Server rechnen sie identisch. */
export type ContainerAction =
  | { k: 'click'; group: string; index: number; button: 0 | 2; shift: boolean }
  | { k: 'distribute'; keys: { group: string; index: number }[]; button: 0 | 2 }
  | { k: 'gather' }
  | { k: 'swap'; group: string; index: number; hotbar: number }
  | { k: 'fill'; recipeId: string }
  | { k: 'sort' }
  | { k: 'creative'; type: number; button: 0 | 2; shift: boolean };

export type ClientMessage =
  | { t: 'pose'; x: number; y: number; z: number; yaw: number; pitch: number }
  | { t: 'select-slot'; slot: number }
  | { t: 'break-start'; x: number; y: number; z: number }
  | { t: 'break-finish'; x: number; y: number; z: number }
  | { t: 'break-instant'; x: number; y: number; z: number }
  | { t: 'place'; x: number; y: number; z: number; nx: number; ny: number; nz: number }
  | { t: 'interact'; x: number; y: number; z: number }
  | { t: 'open-inventory' }
  | { t: 'window-action'; windowId: number; seq: number; action: ContainerAction }
  | { t: 'window-close'; windowId: number }
  | { t: 'drop-item'; slot: number; whole: boolean; dx: number; dy: number; dz: number }
  | { t: 'pickup'; id: number }
  | { t: 'consume'; type: number }
  | { t: 'swap-hands' }
  | { t: 'mob-loot'; type: number; count: number; x: number; y: number; z: number }
  | { t: 'resync' };

export type ServerMessage =
  | { t: 'welcome'; playerId: string; mode: GameMode }
  | { t: 'inventory'; slots: Slot[]; armor: Slot[]; offhand: Slot; selected: number }
  | { t: 'mode'; mode: GameMode }
  | { t: 'block'; x: number; y: number; z: number; blockType: number }
  | { t: 'drop-spawn'; drop: WireDrop }
  | { t: 'drop-remove'; id: number }
  | { t: 'drop-count'; id: number; count: number }
  | {
    t: 'window-open'; windowId: number; kind: WindowKind; x?: number; y?: number; z?: number;
    groups: WindowGroups; cursor: Slot; extra?: FurnaceExtra; ack: number;
  }
  | { t: 'window-update'; windowId: number; groups: WindowGroups; cursor: Slot; extra?: FurnaceExtra; ack: number }
  | { t: 'window-close'; windowId: number }
  | { t: 'notice'; text: string };

/** Ein offenes Fenster aus Sicht eines Containers-Bildschirms (Client-Seite). */
export interface RemoteWindow {
  id: number;
  kind: WindowKind;
  pos?: Vec3;
  initial: { groups: WindowGroups; cursor: Slot; extra?: FurnaceExtra };
  /** sendet eine Aktion, Rückgabe = Sequenznummer */
  send: (action: ContainerAction) => number;
  /** Server-Zustand; `ack` = letzte vom Server verarbeitete Sequenznummer */
  subscribe: (cb: (update: { groups: WindowGroups; cursor: Slot; extra?: FurnaceExtra; ack: number }) => void) => () => void;
}

export const isFiniteNumber = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v);
export const isInt = (v: unknown): v is number => typeof v === 'number' && Number.isInteger(v);
