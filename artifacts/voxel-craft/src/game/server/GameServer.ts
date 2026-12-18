/**
 * GameServer – die maßgebliche Spiellogik.
 *
 * Der Client schickt nur Eingaben (siehe core/protocol.ts). Der Server prüft jede davon (Reichweite,
 * Sichtlinie, Werkzeug, Abbauzeit, Inventar) und schickt den neuen Zustand zurück. Dieselbe Klasse läuft
 * im Einzelspieler (Loopback) und später auf dem 24/7-Server (WebSocket) – nur der Transport unterscheidet sich.
 *
 * Schritt 1+2: Blöcke, Inventar, Crafting, Ofen, Truhen, Drops.
 * Noch client-seitig (folgt in Schritt 3–5): Bewegung, Kampf, Mobs, TNT, Flüssigkeiten.
 */
import { BlockType } from '../blocks';
import {
  BREAK_TIME_TOLERANCE, breakDurationMs, dependentBlocks, eyeOf, hasLineOfSight, inReach, isBreakable,
  harvestDrop, planPlacement, type WorldAccess,
} from '../core/blockRules';
import {
  applyAction, gridSizeFor, isValidAction, rulesFor, CHEST_SLOT_COUNT,
} from '../core/containerRules';
import {
  isFiniteNumber, isInt, type ClientMessage, type FurnaceExtra, type GameMode, type ServerMessage, type Slot,
  type Vec3, type WindowGroups, type WindowKind, type WireDrop,
} from '../core/protocol';
import { INV_ALL, insertStack, returnCursor, type ContainerState, type Groups } from '../containerEngine';
import {
  catchUpFurnace, createFurnace, migrateFurnace, tickFurnace, type FurnaceContents,
} from '../furnaceModel';
import {
  INVENTORY_SLOT_COUNT, addItems, createEmptyArmor, createEmptyInventory, isValidItemType, removeItems,
} from '../inventoryModel';
import { rollLoot } from '../lootTables';
import { isFood } from '../survivalSystem';
import type { Endpoint } from './transport';

export interface ServerOptions {
  world: WorldAccess;
  /** Einzelspieler: der Client darf seinen Zustand beim Laden/Wechseln des Modus setzen */
  allowStateReset?: boolean;
  /** Solange Mobs noch auf dem Client laufen: Mob-Beute vom Client annehmen */
  trustClientMobLoot?: boolean;
  /** Zeitquelle (für Tests) */
  now?: () => number;
  onError?: (error: unknown) => void;
}

export interface PlayerSnapshot {
  mode: GameMode;
  inventory: Slot[];
  armor: Slot[];
  offhand: Slot;
  selected: number;
}

export interface WorldStateSnapshot {
  chests: [string, Slot[]][];
  furnaces: [string, FurnaceContents][];
}

interface ServerWindow {
  id: number;
  kind: WindowKind;
  pos?: Vec3;
  key?: string;
  state: ContainerState;
  furnace?: FurnaceContents;
  extra?: FurnaceExtra;
  lastTick: number;
  ack: number;
}

interface ServerPlayer {
  id: string;
  name: string;
  endpoint: Endpoint;
  mode: GameMode;
  inv: Slot[];
  armor: Slot[];
  offhand: Slot;
  selected: number;
  pose: (Vec3 & { yaw: number; pitch: number }) | null;
  breaking: { x: number; y: number; z: number; at: number } | null;
  lastBreakAt: number;
  lastPlaceAt: number;
  lastInteractAt: number;
  window: ServerWindow | null;
}

interface ServerDrop {
  id: number;
  type: number;
  count: number;
  x: number; y: number; z: number;
  bornAt: number;
  pickupAt: number;
}

const DROP_LIFETIME_MS = 300_000;
const DROP_PICKUP_RADIUS = 8; // Drops fallen/fliegen noch client-seitig – großzügig bis Schritt 5
const THROW_SPEED = 4.4;
const MAX_MOB_LOOT = 8;

const cloneSlot = (slot: Slot): Slot => (slot ? { type: slot.type, count: slot.count } : null);
const cloneSlots = (slots: readonly Slot[]): Slot[] => slots.map(cloneSlot);
const key3 = (x: number, y: number, z: number) => `${x},${y},${z}`;

export class GameServer {
  private readonly players = new Map<string, ServerPlayer>();
  private readonly chests = new Map<string, Slot[]>();
  private readonly furnaces = new Map<string, FurnaceContents>();
  private readonly drops = new Map<number, ServerDrop>();
  private nextDropId = 1;
  private nextWindowId = 1;
  private readonly world: WorldAccess;
  private readonly now: () => number;

  constructor(private readonly options: ServerOptions) {
    this.world = options.world;
    this.now = options.now ?? (() => Date.now());
  }

  // ── Verbindung ──────────────────────────────────────────────────────────
  attach(endpoint: Endpoint, identity: { id: string; name: string; mode: GameMode }): void {
    const player: ServerPlayer = {
      id: identity.id, name: identity.name, endpoint, mode: identity.mode,
      inv: createEmptyInventory(), armor: [...createEmptyArmor()], offhand: null, selected: 0,
      pose: null, breaking: null, lastBreakAt: 0, lastPlaceAt: 0, lastInteractAt: 0, window: null,
    };
    this.players.set(player.id, player);
    endpoint.onMessage(message => {
      try {
        this.handle(player, message as ClientMessage);
      } catch (error) {
        this.options.onError?.(error);
      }
    });
    this.send(player, { t: 'welcome', playerId: player.id, mode: player.mode });
    this.sendInventory(player);
    for (const drop of this.drops.values()) this.send(player, { t: 'drop-spawn', drop: this.toWire(drop) });
  }

  detach(playerId: string): void {
    const player = this.players.get(playerId);
    if (!player) return;
    this.closeWindow(player, false);
    player.endpoint.close();
    this.players.delete(playerId);
  }

  dispose(): void {
    for (const id of [...this.players.keys()]) this.detach(id);
  }

  // ── Zustand (Speichern/Laden, nur lokal) ───────────────────────────────
  exportPlayer(playerId: string): PlayerSnapshot | null {
    const p = this.players.get(playerId);
    if (!p) return null;
    return { mode: p.mode, inventory: cloneSlots(p.inv), armor: cloneSlots(p.armor), offhand: cloneSlot(p.offhand), selected: p.selected };
  }

  exportWorldState(): WorldStateSnapshot {
    return {
      chests: [...this.chests.entries()].map(([key, slots]) => [key, cloneSlots(slots)]),
      furnaces: [...this.furnaces.entries()].map(([key, contents]) => [key, { ...contents }]),
    };
  }

  /** Setzt den Spieler (und optional Truhen/Öfen) neu – nur wenn der Server das erlaubt (Einzelspieler). */
  resetPlayer(playerId: string, snapshot: PlayerSnapshot, world?: WorldStateSnapshot): boolean {
    if (!this.options.allowStateReset) return false;
    const p = this.players.get(playerId);
    if (!p) return false;
    this.closeWindow(p, true);
    p.mode = snapshot.mode;
    p.inv = this.fitInventory(snapshot.inventory);
    p.armor = [0, 1, 2, 3].map(i => this.cleanSlot(snapshot.armor[i] ?? null));
    p.offhand = this.cleanSlot(snapshot.offhand);
    p.selected = isInt(snapshot.selected) && snapshot.selected >= 0 && snapshot.selected < 9 ? snapshot.selected : 0;
    p.breaking = null;
    if (world) {
      this.chests.clear();
      this.furnaces.clear();
      for (const [key, slots] of world.chests) this.chests.set(key, this.fitChest(slots));
      for (const [key, contents] of world.furnaces) this.furnaces.set(key, { ...contents });
      this.drops.clear();
    }
    this.send(p, { t: 'mode', mode: p.mode });
    this.sendInventory(p);
    return true;
  }

  // ── Takt ────────────────────────────────────────────────────────────────
  tick(): void {
    const now = this.now();
    for (const [id, drop] of this.drops) {
      if (now - drop.bornAt > DROP_LIFETIME_MS) this.removeDrop(id);
    }
    for (const player of this.players.values()) {
      const win = player.window;
      if (win?.kind !== 'furnace' || !win.furnace) continue;
      const seconds = Math.min(0.5, (now - win.lastTick) / 1000);
      win.lastTick = now;
      if (seconds <= 0) continue;
      const { groups } = win.state;
      const next = tickFurnace({
        ...win.furnace, input: groups.input[0], fuel: groups.fuel[0], output: groups.output[0],
      }, seconds);
      win.furnace = next;
      win.extra = { burnLeft: next.burnLeft ?? 0, burnTotal: next.burnTotal ?? 0, cook: next.cook ?? 0 };
      win.state = {
        ...win.state,
        groups: { ...groups, input: [next.input ?? null], fuel: [next.fuel ?? null], output: [next.output ?? null] },
      };
      this.furnaces.set(win.key!, next);
      this.sendWindowUpdate(player);
    }
  }

  // ── Nachrichten ─────────────────────────────────────────────────────────
  private handle(p: ServerPlayer, m: ClientMessage): void {
    if (!m || typeof m !== 'object' || typeof (m as { t?: unknown }).t !== 'string') return;
    switch (m.t) {
      case 'pose': return this.onPose(p, m);
      case 'select-slot':
        if (isInt(m.slot) && m.slot >= 0 && m.slot < 9) p.selected = m.slot;
        return;
      case 'break-start': return this.onBreakStart(p, m);
      case 'break-finish': return this.onBreakFinish(p, m);
      case 'break-instant': return this.onBreakInstant(p, m);
      case 'place': return this.onPlace(p, m);
      case 'interact': return this.onInteract(p, m);
      case 'open-inventory': return this.openWindow(p, 'inventory');
      case 'window-action': return this.onWindowAction(p, m);
      case 'window-close':
        if (p.window && p.window.id === m.windowId) this.closeWindow(p, false);
        return;
      case 'drop-item': return this.onDropItem(p, m);
      case 'pickup': return this.onPickup(p, m);
      case 'consume': return this.onConsume(p, m);
      case 'swap-hands': return this.onSwapHands(p);
      case 'mob-loot': return this.onMobLoot(p, m);
      case 'resync': this.sendInventory(p); return;
      default: return;
    }
  }

  private onPose(p: ServerPlayer, m: Extract<ClientMessage, { t: 'pose' }>): void {
    if (![m.x, m.y, m.z, m.yaw, m.pitch].every(isFiniteNumber)) return;
    if (Math.abs(m.x) > 1e7 || Math.abs(m.z) > 1e7 || Math.abs(m.y) > 1e5) return;
    p.pose = { x: m.x, y: m.y, z: m.z, yaw: m.yaw, pitch: m.pitch };
  }

  // ── Blöcke ──────────────────────────────────────────────────────────────
  private heldType(p: ServerPlayer): BlockType {
    return (p.inv[p.selected]?.type ?? BlockType.AIR) as BlockType;
  }

  private validCell(x: unknown, y: unknown, z: unknown): x is number {
    return isInt(x) && isInt(y) && isInt(z) && (this.world.isInside?.(x, y as number, z as number) ?? true);
  }

  private canTouch(p: ServerPlayer, x: number, y: number, z: number): boolean {
    if (!p.pose) return false;
    if (!inReach(p.pose, p.mode, x, y, z)) return false;
    return hasLineOfSight(this.world, eyeOf(p.pose), x, y, z);
  }

  private rejectBlock(p: ServerPlayer, x: number, y: number, z: number): void {
    this.send(p, { t: 'block', x, y, z, blockType: this.world.getBlock(x, y, z) });
  }

  private onBreakStart(p: ServerPlayer, m: Extract<ClientMessage, { t: 'break-start' }>): void {
    if (p.mode !== 'SURVIVAL' || !this.validCell(m.x, m.y, m.z)) return;
    const block = this.world.getBlock(m.x, m.y, m.z);
    if (!isBreakable(block, p.mode) || !this.canTouch(p, m.x, m.y, m.z)) return;
    p.breaking = { x: m.x, y: m.y, z: m.z, at: this.now() };
  }

  private onBreakFinish(p: ServerPlayer, m: Extract<ClientMessage, { t: 'break-finish' }>): void {
    const target = p.breaking;
    p.breaking = null;
    if (p.mode !== 'SURVIVAL' || !target || !this.validCell(m.x, m.y, m.z)) return;
    if (target.x !== m.x || target.y !== m.y || target.z !== m.z) return this.rejectBlock(p, m.x, m.y, m.z);
    const block = this.world.getBlock(m.x, m.y, m.z);
    if (!isBreakable(block, p.mode) || !this.canTouch(p, m.x, m.y, m.z)) return this.rejectBlock(p, m.x, m.y, m.z);
    const needed = breakDurationMs(block, this.heldType(p)) * BREAK_TIME_TOLERANCE;
    if (this.now() - target.at < needed) return this.rejectBlock(p, m.x, m.y, m.z);
    this.performBreak(p, m.x, m.y, m.z);
  }

  private onBreakInstant(p: ServerPlayer, m: Extract<ClientMessage, { t: 'break-instant' }>): void {
    if (p.mode !== 'CREATIVE' || !this.validCell(m.x, m.y, m.z)) return;
    const now = this.now();
    if (now - p.lastBreakAt < 100) return this.rejectBlock(p, m.x, m.y, m.z);
    const block = this.world.getBlock(m.x, m.y, m.z);
    if (!isBreakable(block, p.mode) || !this.canTouch(p, m.x, m.y, m.z)) return this.rejectBlock(p, m.x, m.y, m.z);
    p.lastBreakAt = now;
    this.performBreak(p, m.x, m.y, m.z);
  }

  private performBreak(p: ServerPlayer, x: number, y: number, z: number): void {
    const block = this.world.getBlock(x, y, z);
    const drop = harvestDrop(block, this.heldType(p), p.mode);
    this.setBlock(x, y, z, BlockType.AIR);
    for (const [dx, dy, dz] of dependentBlocks(this.world, x, y, z)) this.setBlock(dx, dy, dz, BlockType.AIR);
    this.blockRemoved(x, y, z, block);
    if (drop !== null) this.spawnDrop(drop, 1, x + 0.5, y + 0.5, z + 0.5);
  }

  /** Truhen/Öfen: Inhalt fällt heraus, offene Fenster schließen sich. */
  private blockRemoved(x: number, y: number, z: number, block: BlockType): void {
    const key = key3(x, y, z);
    for (const player of this.players.values()) {
      if (player.window?.key === key) this.closeWindow(player, true);
    }
    if (block === BlockType.CHEST) {
      for (const stack of this.chests.get(key) ?? []) {
        if (stack) this.spawnDrop(stack.type, stack.count, x + 0.5, y + 0.5, z + 0.5);
      }
      this.chests.delete(key);
    } else if (block === BlockType.FURNACE) {
      const furnace = this.furnaces.get(key);
      for (const stack of [furnace?.input, furnace?.fuel, furnace?.output]) {
        if (stack) this.spawnDrop(stack.type, stack.count, x + 0.5, y + 0.5, z + 0.5);
      }
      this.furnaces.delete(key);
    }
  }

  private onPlace(p: ServerPlayer, m: Extract<ClientMessage, { t: 'place' }>): void {
    if (!this.validCell(m.x, m.y, m.z) || !p.pose) return;
    const normal = { x: m.nx, y: m.ny, z: m.nz };
    const axes = [normal.x, normal.y, normal.z];
    if (!axes.every(v => v === -1 || v === 0 || v === 1) || axes.reduce((s, v) => s + Math.abs(v), 0) !== 1) return;
    const now = this.now();
    const px = m.x + normal.x, py = m.y + normal.y, pz = m.z + normal.z;
    if (now - p.lastPlaceAt < 150) return this.rejectBlock(p, px, py, pz);
    if (this.world.getBlock(m.x, m.y, m.z) === BlockType.AIR || !this.canTouch(p, m.x, m.y, m.z)) {
      return this.rejectBlock(p, px, py, pz);
    }
    const held = p.inv[p.selected];
    if (!held || !this.validCell(px, py, pz)) return this.rejectBlock(p, px, py, pz);
    const plan = planPlacement(this.world, {
      held: held.type, hit: { x: m.x, y: m.y, z: m.z }, normal, pose: p.pose,
    });
    if (!plan) return this.rejectBlock(p, px, py, pz);
    if (p.mode === 'SURVIVAL') {
      const remaining = removeItems(p.inv, held.type, 1, p.selected);
      if (!remaining) return this.rejectBlock(p, px, py, pz);
      p.inv = remaining;
      this.sendInventory(p);
    }
    p.lastPlaceAt = now;
    this.setBlock(plan.x, plan.y, plan.z, plan.type);
    // Frisch platzierte Truhen/Öfen sind leer
    if (plan.type === BlockType.CHEST) this.chests.delete(key3(plan.x, plan.y, plan.z));
    if (plan.type === BlockType.FURNACE) this.furnaces.delete(key3(plan.x, plan.y, plan.z));
  }

  private setBlock(x: number, y: number, z: number, type: BlockType): void {
    this.world.setBlock(x, y, z, type);
    this.broadcast({ t: 'block', x, y, z, blockType: type });
  }

  // ── Fenster ─────────────────────────────────────────────────────────────
  private onInteract(p: ServerPlayer, m: Extract<ClientMessage, { t: 'interact' }>): void {
    if (!this.validCell(m.x, m.y, m.z)) return;
    const now = this.now();
    if (now - p.lastInteractAt < 250) return;
    p.lastInteractAt = now;
    const block = this.world.getBlock(m.x, m.y, m.z);
    const kind: WindowKind | null = block === BlockType.CHEST ? 'chest'
      : block === BlockType.CRAFTING_TABLE ? 'crafting'
        : block === BlockType.FURNACE ? 'furnace' : null;
    if (!kind) return;
    if (!p.pose || !inReach(p.pose, p.mode, m.x, m.y, m.z)) return;
    this.openWindow(p, kind, { x: m.x, y: m.y, z: m.z });
  }

  private openWindow(p: ServerPlayer, kind: WindowKind, pos?: Vec3): void {
    this.closeWindow(p, false);
    const rules = rulesFor(kind);
    const groups: Groups = { inv: cloneSlots(p.inv) };
    const win: ServerWindow = {
      id: this.nextWindowId++, kind, pos, state: { groups, cursor: null }, lastTick: this.now(), ack: 0,
    };
    if (kind === 'inventory') {
      groups.armor = cloneSlots(p.armor);
      groups.offhand = [cloneSlot(p.offhand)];
      groups.craft = Array<Slot>(4).fill(null);
      groups.craftOut = [null];
    } else if (kind === 'crafting') {
      groups.craft = Array<Slot>(9).fill(null);
      groups.craftOut = [null];
    } else if (kind === 'chest' && pos) {
      win.key = key3(pos.x, pos.y, pos.z);
      let contents = this.chests.get(win.key);
      if (!contents) {
        const structure = this.world.structureChestAt?.(pos.x, pos.y, pos.z) ?? null;
        contents = structure ? (rollLoot(structure) as Slot[]) : Array<Slot>(CHEST_SLOT_COUNT).fill(null);
        this.chests.set(win.key, contents);
      }
      groups.chest = cloneSlots(contents);
    } else if (kind === 'furnace' && pos) {
      win.key = key3(pos.x, pos.y, pos.z);
      const migrated = migrateFurnace(this.furnaces.get(win.key) ?? createFurnace());
      const furnace = catchUpFurnace(migrated.contents, this.now());
      for (const item of migrated.leftovers) {
        const added = addItems(p.inv, item.type, item.count);
        p.inv = added.slots;
        if (added.remainder > 0 && p.pose) this.spawnDrop(item.type, added.remainder, p.pose.x, p.pose.y + 1, p.pose.z);
      }
      groups.inv = cloneSlots(p.inv);
      win.furnace = furnace;
      this.furnaces.set(win.key, furnace);
      groups.input = [furnace.input ?? null];
      groups.fuel = [furnace.fuel ?? null];
      groups.output = [furnace.output ?? null];
      win.extra = { burnLeft: furnace.burnLeft ?? 0, burnTotal: furnace.burnTotal ?? 0, cook: furnace.cook ?? 0 };
    } else {
      return;
    }
    win.state = { groups: rules.recompute ? rules.recompute(groups) : groups, cursor: null };
    p.window = win;
    this.send(p, {
      t: 'window-open', windowId: win.id, kind, x: pos?.x, y: pos?.y, z: pos?.z,
      groups: win.state.groups, cursor: null, extra: win.extra, ack: 0,
    });
    if (kind === 'furnace') this.sendInventory(p);
  }

  private onWindowAction(p: ServerPlayer, m: Extract<ClientMessage, { t: 'window-action' }>): void {
    const win = p.window;
    if (!win || win.id !== m.windowId || !isInt(m.seq) || !m.action) return;
    win.ack = Math.max(win.ack, m.seq);
    if (!isValidAction(m.action, win.kind, win.state.groups)) return this.sendWindowUpdate(p);
    const next = applyAction(win.state, rulesFor(win.kind), m.action, { mode: p.mode, gridSize: gridSizeFor(win.kind) });
    win.state = next;
    this.commitWindow(p, win);
    this.sendInventory(p);
    this.sendWindowUpdate(p);
  }

  /** Schreibt den Fensterinhalt in den maßgeblichen Zustand (Inventar, Truhe, Ofen). */
  private commitWindow(p: ServerPlayer, win: ServerWindow): void {
    const { groups } = win.state;
    p.inv = cloneSlots(groups.inv);
    if (win.kind === 'inventory') {
      p.armor = [0, 1, 2, 3].map(i => cloneSlot(groups.armor[i] ?? null));
      p.offhand = cloneSlot(groups.offhand[0] ?? null);
    } else if (win.kind === 'chest' && win.key) {
      this.chests.set(win.key, cloneSlots(groups.chest));
      for (const other of this.players.values()) {
        if (other === p || other.window?.key !== win.key || other.window.kind !== 'chest') continue;
        other.window.state = { ...other.window.state, groups: { ...other.window.state.groups, chest: cloneSlots(groups.chest) } };
        this.sendWindowUpdate(other);
      }
    } else if (win.kind === 'furnace' && win.key && win.furnace) {
      win.furnace = {
        ...win.furnace, input: groups.input[0] ?? null, fuel: groups.fuel[0] ?? null, output: groups.output[0] ?? null,
        lastTick: this.now(),
      };
      this.furnaces.set(win.key, win.furnace);
    }
  }

  private closeWindow(p: ServerPlayer, notify: boolean): void {
    const win = p.window;
    if (!win) return;
    p.window = null;
    const rules = rulesFor(win.kind);
    let state = returnCursor(win.state, rules, INV_ALL);
    // Zutaten im Crafting-Gitter zurück ins Inventar
    for (const group of ['craft']) {
      for (let i = 0; i < (state.groups[group]?.length ?? 0); i++) {
        const stack = state.groups[group][i];
        if (!stack) continue;
        const inserted = insertStack(state.groups, rules, INV_ALL, stack);
        const groups = { ...inserted.groups, [group]: [...inserted.groups[group]] };
        groups[group][i] = inserted.rest;
        state = { ...state, groups };
      }
    }
    if (rules.recompute) state = { ...state, groups: rules.recompute(state.groups) };
    // Was nicht mehr ins Inventar passt, fällt zu Boden
    const leftovers: Slot[] = [state.cursor];
    for (const group of ['craft']) for (const stack of state.groups[group] ?? []) leftovers.push(stack);
    win.state = { groups: state.groups, cursor: null };
    this.commitWindow(p, win);
    if (p.pose) {
      for (const stack of leftovers) {
        if (stack) this.spawnDrop(stack.type, stack.count, p.pose.x, p.pose.y + 1, p.pose.z, [0, 2, 0], 1.6);
      }
    }
    this.sendInventory(p);
    if (notify) this.send(p, { t: 'window-close', windowId: win.id });
  }

  // ── Items ───────────────────────────────────────────────────────────────
  private onDropItem(p: ServerPlayer, m: Extract<ClientMessage, { t: 'drop-item' }>): void {
    if (!isInt(m.slot) || m.slot < 0 || m.slot >= INVENTORY_SLOT_COUNT || !p.pose) return;
    if (![m.dx, m.dy, m.dz].every(isFiniteNumber)) return;
    const stack = p.inv[m.slot];
    if (!stack) return;
    const amount = m.whole === true ? stack.count : 1;
    if (p.mode === 'SURVIVAL') {
      const slots = [...p.inv];
      slots[m.slot] = stack.count - amount > 0 ? { ...stack, count: stack.count - amount } : null;
      p.inv = slots;
      this.sendInventory(p);
    }
    const length = Math.hypot(m.dx, m.dy, m.dz) || 1;
    const eye = eyeOf(p.pose);
    this.spawnDrop(stack.type, amount, eye.x, eye.y - 0.55, eye.z, [
      (m.dx / length) * THROW_SPEED, (m.dy / length) * THROW_SPEED + 1.8, (m.dz / length) * THROW_SPEED,
    ], 1.6);
  }

  private onPickup(p: ServerPlayer, m: Extract<ClientMessage, { t: 'pickup' }>): void {
    const drop = this.drops.get(m.id);
    if (!drop || !p.pose || this.now() < drop.pickupAt) return;
    if (Math.hypot(p.pose.x - drop.x, p.pose.y + 0.9 - drop.y, p.pose.z - drop.z) > DROP_PICKUP_RADIUS + 4) return;
    const added = addItems(p.inv, drop.type as BlockType, drop.count);
    if (added.remainder >= drop.count) return; // Inventar voll
    p.inv = added.slots;
    if (added.remainder > 0) {
      drop.count = added.remainder;
      this.broadcast({ t: 'drop-count', id: drop.id, count: drop.count });
    } else {
      this.removeDrop(drop.id);
    }
    this.sendInventory(p);
  }

  private onConsume(p: ServerPlayer, m: Extract<ClientMessage, { t: 'consume' }>): void {
    if (p.mode !== 'SURVIVAL' || !isValidItemType(m.type)) return;
    if (!isFood(m.type) && m.type !== BlockType.ARROW) return;
    const remaining = removeItems(p.inv, m.type, 1, p.selected);
    if (!remaining) return this.sendInventory(p);
    p.inv = remaining;
    this.sendInventory(p);
  }

  private onSwapHands(p: ServerPlayer): void {
    const main = p.inv[p.selected] ?? null;
    p.inv = [...p.inv];
    p.inv[p.selected] = p.offhand;
    p.offhand = main;
    this.sendInventory(p);
  }

  private onMobLoot(p: ServerPlayer, m: Extract<ClientMessage, { t: 'mob-loot' }>): void {
    if (!this.options.trustClientMobLoot || !isValidItemType(m.type) || !p.pose) return;
    if (!isInt(m.count) || m.count < 1 || m.count > MAX_MOB_LOOT) return;
    if (![m.x, m.y, m.z].every(isFiniteNumber) || Math.hypot(m.x - p.pose.x, m.z - p.pose.z) > 64) return;
    for (let i = 0; i < m.count; i++) this.spawnDrop(m.type, 1, m.x + (i % 2) * 0.18, m.y, m.z + Math.floor(i / 2) * 0.18);
  }

  private spawnDrop(
    type: number, count: number, x: number, y: number, z: number, velocity?: [number, number, number], delay = 0,
  ): void {
    if (count < 1 || !isValidItemType(type)) return;
    const now = this.now();
    const drop: ServerDrop = { id: this.nextDropId++, type, count, x, y, z, bornAt: now, pickupAt: now + delay * 1000 };
    this.drops.set(drop.id, drop);
    const wire = this.toWire(drop);
    if (velocity) { wire.vx = velocity[0]; wire.vy = velocity[1]; wire.vz = velocity[2]; }
    if (delay > 0) wire.delay = delay;
    this.broadcast({ t: 'drop-spawn', drop: wire });
  }

  private removeDrop(id: number): void {
    if (this.drops.delete(id)) this.broadcast({ t: 'drop-remove', id });
  }

  private toWire(drop: ServerDrop): WireDrop {
    return { id: drop.id, type: drop.type, count: drop.count, x: drop.x, y: drop.y, z: drop.z };
  }

  // ── Hilfen ──────────────────────────────────────────────────────────────
  private cleanSlot(slot: Slot | undefined): Slot {
    if (!slot || !isValidItemType(slot.type) || !isInt(slot.count) || slot.count < 1) return null;
    return { type: slot.type, count: Math.min(slot.count, 64) };
  }

  private fitInventory(slots: readonly Slot[]): Slot[] {
    const out = createEmptyInventory();
    for (let i = 0; i < INVENTORY_SLOT_COUNT; i++) out[i] = this.cleanSlot(slots[i]);
    return out;
  }

  private fitChest(slots: readonly Slot[]): Slot[] {
    return Array.from({ length: CHEST_SLOT_COUNT }, (_, i) => this.cleanSlot(slots[i]));
  }

  private sendInventory(p: ServerPlayer): void {
    this.send(p, {
      t: 'inventory', slots: cloneSlots(p.inv), armor: cloneSlots(p.armor), offhand: cloneSlot(p.offhand), selected: p.selected,
    });
  }

  private sendWindowUpdate(p: ServerPlayer): void {
    const win = p.window;
    if (!win) return;
    this.send(p, {
      t: 'window-update', windowId: win.id, groups: win.state.groups as WindowGroups, cursor: win.state.cursor,
      extra: win.extra, ack: win.ack,
    });
  }

  private send(p: ServerPlayer, message: ServerMessage): void {
    p.endpoint.send(message);
  }

  private broadcast(message: ServerMessage): void {
    for (const player of this.players.values()) this.send(player, message);
  }
}
