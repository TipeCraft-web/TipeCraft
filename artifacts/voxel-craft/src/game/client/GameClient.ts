/**
 * GameClient – die Client-Seite des Protokolls. Sendet nur Absichten und hält den zuletzt vom Server
 * gemeldeten Zustand (Inventar, offenes Fenster). Wer ihn benutzt (React), hört mit `subscribe` auf Nachrichten.
 */
import type {
  ClientMessage, ContainerAction, RemoteWindow, ServerMessage, Slot, Vec3, WindowKind,
} from '../core/protocol';
import type { Endpoint } from '../server/transport';

export interface ReplicatedInventory {
  slots: Slot[];
  armor: Slot[];
  offhand: Slot;
  selected: number;
}

type Listener = (message: ServerMessage) => void;

export class GameClient {
  playerId = '';
  inventory: ReplicatedInventory | null = null;
  window: (RemoteWindow & { raw: Extract<ServerMessage, { t: 'window-open' }> }) | null = null;

  private readonly listeners = new Set<Listener>();
  private windowListeners = new Set<Parameters<RemoteWindow['subscribe']>[0]>();
  private seq = 0;

  constructor(private readonly endpoint: Endpoint) {
    endpoint.onMessage(message => this.receive(message as ServerMessage));
  }

  subscribe(listener: Listener): () => void {
    this.listeners.add(listener);
    return () => { this.listeners.delete(listener); };
  }

  private receive(message: ServerMessage): void {
    switch (message.t) {
      case 'welcome': this.playerId = message.playerId; break;
      case 'inventory':
        this.inventory = { slots: message.slots, armor: message.armor, offhand: message.offhand, selected: message.selected };
        break;
      case 'window-open': {
        this.windowListeners = new Set();
        const id = message.windowId;
        this.window = {
          id, kind: message.kind,
          pos: message.x === undefined ? undefined : { x: message.x, y: message.y!, z: message.z! },
          initial: { groups: message.groups, cursor: message.cursor, extra: message.extra },
          send: action => this.sendWindowAction(id, action),
          subscribe: cb => {
            this.windowListeners.add(cb);
            return () => { this.windowListeners.delete(cb); };
          },
          raw: message,
        };
        break;
      }
      case 'window-update':
        if (this.window && this.window.id === message.windowId) {
          for (const cb of [...this.windowListeners]) cb(message);
        }
        break;
      case 'window-close':
        if (this.window && this.window.id === message.windowId) this.window = null;
        break;
      default: break;
    }
    for (const listener of [...this.listeners]) listener(message);
  }

  private post(message: ClientMessage): void {
    this.endpoint.send(message);
  }

  private sendWindowAction(windowId: number, action: ContainerAction): number {
    const seq = ++this.seq;
    this.post({ t: 'window-action', windowId, seq, action });
    return seq;
  }

  // ── Absichten ───────────────────────────────────────────────────────────
  sendPose(x: number, y: number, z: number, yaw: number, pitch: number): void { this.post({ t: 'pose', x, y, z, yaw, pitch }); }
  selectSlot(slot: number): void { this.post({ t: 'select-slot', slot }); }
  breakStart(p: Vec3): void { this.post({ t: 'break-start', x: p.x, y: p.y, z: p.z }); }
  breakFinish(p: Vec3): void { this.post({ t: 'break-finish', x: p.x, y: p.y, z: p.z }); }
  breakInstant(p: Vec3): void { this.post({ t: 'break-instant', x: p.x, y: p.y, z: p.z }); }
  place(hit: Vec3, normal: Vec3): void {
    this.post({ t: 'place', x: hit.x, y: hit.y, z: hit.z, nx: normal.x, ny: normal.y, nz: normal.z });
  }
  interact(p: Vec3): void { this.post({ t: 'interact', x: p.x, y: p.y, z: p.z }); }
  openInventory(): void { this.post({ t: 'open-inventory' }); }
  closeWindow(): void {
    const win = this.window;
    if (!win) return;
    this.window = null;
    this.post({ t: 'window-close', windowId: win.id });
  }
  dropItem(slot: number, whole: boolean, dir: Vec3): void {
    this.post({ t: 'drop-item', slot, whole, dx: dir.x, dy: dir.y, dz: dir.z });
  }
  pickup(id: number): void { this.post({ t: 'pickup', id }); }
  consume(type: number): void { this.post({ t: 'consume', type }); }
  swapHands(): void { this.post({ t: 'swap-hands' }); }
  mobLoot(type: number, count: number, p: Vec3): void { this.post({ t: 'mob-loot', type, count, x: p.x, y: p.y, z: p.z }); }
  resync(): void { this.post({ t: 'resync' }); }

  get windowKind(): WindowKind | null { return this.window?.kind ?? null; }

  close(): void { this.endpoint.close(); }
}
