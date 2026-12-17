
import type { MobSnapshot } from './mobSystem';

export type MultiplayerRole = 'host' | 'guest';

export interface BlockChangeMessage {
  type: 'block-change';
  x: number;
  y: number;
  z: number;
  blockType: number;
}

export interface PlayerStateMessage {
  type: 'player-state';
  playerId?: string;
  username?: string;
  isAdmin?: boolean;
  x: number;
  y: number;
  z: number;
  yaw: number;
  mode?: 'CREATIVE' | 'SURVIVAL';
  armor?: (number | null)[];
  /** Blickneigung, Schlag-Zähler und Item in der Hand für die Darstellung bei anderen Spielern */
  pitch?: number;
  swing?: number;
  held?: number;
}

export interface MobStateMessage {
  type: 'mob-state';
  mobs: MobSnapshot[];
}

export interface MobAttackMessage {
  type: 'mob-attack';
  mobId: number;
  damage: number;
  direction: [number, number, number];
  ranged?: boolean;
}

export interface PlayerAttackMessage {
  type: 'player-attack';
  targetPlayerId: string;
  damage?: number;
  ranged?: boolean;
}

export interface PlayerDamageMessage {
  type: 'player-damage';
  targetPlayerId: string;
  damage: number;
  cause: string;
  knockback?: [number, number, number];
}

export interface WorldInitMessage {
  type: 'world-init';
  seed: number;
  worldType: 'normal' | 'superflat';
  mode: 'CREATIVE' | 'SURVIVAL';
  modeLocked: boolean;
  worldBorderEnabled: boolean;
  viewDistance: number;
  fogEnabled: boolean;
  spawn: { x: number; y: number; z: number };
}

export interface BlockHistoryMessage {
  type: 'block-history';
  changes: BlockChangeMessage[];
}

export interface ChatMessage {
  type: 'chat';
  text: string;
  sender?: string;
  isAdmin?: boolean;
  isVip?: boolean;
  playerId?: string;
  timestamp?: number;
  privateMessage?: 'sent' | 'received';
  recipient?: string;
  systemMessage?: boolean;
}

export interface OnlinePlayer {
  peerId: string;
  username: string;
  isAdmin: boolean;
  isVip?: boolean;
  isHost: boolean;
}

export interface TimeSyncMessage {
  type: 'time-sync';
  dayTime: number;
  weather: 'clear' | 'rain';
  weatherTimer?: number;
}

/** Nur vom Server erzeugte Steuerpakete */
export type ServerControlMessage =
  | { type: 'tnt-ignite'; x: number; y: number; z: number }
  | { type: 'tnt-primed'; x: number; y: number; z: number; fuse: number }
  | { type: 'explosion'; x: number; y: number; z: number; blocks: Array<[number, number, number]> }
  | { type: 'chest-state'; x: number; y: number; z: number; slots: Array<{ type: number; count: number } | null> }
  | { type: 'chest-denied'; reason: string }
  | { type: 'chest-open' | 'chest-close'; x: number; y: number; z: number }
  | { type: 'chest-update'; x: number; y: number; z: number; slots: Array<{ type: number; count: number } | null> }
  | { type: 'banned'; reason: string; until?: number | null; bannedBy?: string }
  | { type: 'player-kill'; targetPlayerId: string }
  | { type: 'position-correct'; x: number; y: number; z: number };

export type MultiplayerGameMessage =
  | ServerControlMessage
  | BlockChangeMessage
  | PlayerStateMessage
  | PlayerAttackMessage
  | PlayerDamageMessage
  | MobStateMessage
  | MobAttackMessage
  | WorldInitMessage
  | BlockHistoryMessage
  | ChatMessage
  | TimeSyncMessage;

type SignalMessage =
  | { kind: 'offer' | 'answer'; description: RTCSessionDescriptionInit }
  | { kind: 'candidate'; candidate: RTCIceCandidateInit };

type ServerMessage =
  | { type: 'room-created'; code: string; peerId: string }
  | { type: 'joined'; peerId: string; hostId: string; dedicated?: boolean; username?: string; hostUsername?: string }
  | { type: 'heartbeat' }
  | { type: 'peer-joined'; peerId: string; username?: string }
  | { type: 'peer-left'; peerId: string }
  | { type: 'players-list'; players: OnlinePlayer[] }
  | { type: 'signal'; fromId: string; signal: SignalMessage }
  | { type: 'game-data'; fromId: string; data: unknown }
  | { type: 'room-closed'; reason: string }
  | { type: 'error'; message: string };

export interface MultiplayerCallbacks {
  onRoomCreated: (code: string) => void;
  onJoined: () => void;
  onPeerConnected: (peerId: string) => void;
  onPeerDisconnected: (peerId: string) => void;
  onPlayersChanged: (players: OnlinePlayer[]) => void;
  onData: (peerId: string, message: MultiplayerGameMessage) => void;
  onError: (message: string) => void;
  onRoomClosed: (reason: string) => void;
}

interface PeerConnectionEntry {
  connection: RTCPeerConnection;
  channel: RTCDataChannel | null;
  pendingCandidates: RTCIceCandidateInit[];
}

const STUN_SERVERS: RTCIceServer[] = [
  { urls: 'stun:stun.l.google.com:19302' },
  { urls: 'stun:stun1.l.google.com:19302' },
];

const MAX_PACKET_LENGTH = 1_048_576; // 1 MB Limit gegen abgeschnittene Pakete

export let activeMultiplayerSession: MultiplayerSession | null = null;

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function isBlockChange(value: unknown): value is BlockChangeMessage {
  return isRecord(value) && value.type === 'block-change' &&
    Number.isInteger(value.x) && Number.isInteger(value.y) &&
    Number.isInteger(value.z) && Number.isInteger(value.blockType);
}

function isMobSnapshot(value: unknown): value is MobSnapshot {
  const states = ['idle', 'patrol', 'aggro', 'attack', 'flee', 'dead'];
  const types = ['zombie', 'skeleton', 'spider', 'creeper', 'slime', 'cow', 'pig', 'sheep'];
  return isRecord(value) &&
    Number.isInteger(value.id) &&
    typeof value.type === 'string' && types.includes(value.type) &&
    Array.isArray(value.pos) && value.pos.length === 3 &&
    value.pos.every(component => typeof component === 'number' && Number.isFinite(component)) &&
    Number.isFinite(value.yaw) && Number.isFinite(value.health) &&
    typeof value.state === 'string' && states.includes(value.state) &&
    Number.isFinite(value.deathTimer) && Number.isFinite(value.hitFlash);
}

function isGameMessage(value: unknown): value is MultiplayerGameMessage {
  if (!isRecord(value) || typeof value.type !== 'string') return false;
  if (value.type === 'tnt-primed') {
    return [value.x, value.y, value.z].every(Number.isInteger) && Number(value.fuse) > 0 && Number(value.fuse) <= 10000;
  }
  if (value.type === 'explosion') {
    return [value.x, value.y, value.z].every(Number.isInteger) && Array.isArray(value.blocks) && value.blocks.length <= 1000;
  }
  if (value.type === 'chest-state') {
    return [value.x, value.y, value.z].every(Number.isInteger) && Array.isArray(value.slots) && value.slots.length === 27;
  }
  if (value.type === 'chest-denied') return typeof value.reason === 'string';
    if (value.type === 'banned') {
    return typeof value.reason === 'string' &&
      (value.until === undefined || value.until === null || typeof value.until === 'number') &&
      (value.bannedBy === undefined || typeof value.bannedBy === 'string');
  }
  if (value.type === 'player-kill') return typeof value.targetPlayerId === 'string';
  if (value.type === 'position-correct') return [value.x, value.y, value.z].every(Number.isFinite);
  if (value.type === 'block-change') return isBlockChange(value);
  if (value.type === 'block-history') {
    return Array.isArray(value.changes) && value.changes.length <= 25_000 &&
      value.changes.every(isBlockChange);
  }
  if (value.type === 'player-state') {
    return Number.isFinite(value.x) && Number.isFinite(value.y) &&
      Number.isFinite(value.z) && Number.isFinite(value.yaw) &&
      (value.pitch === undefined || Number.isFinite(value.pitch)) &&
      (value.swing === undefined || Number.isInteger(value.swing)) &&
      (value.held === undefined || Number.isInteger(value.held)) &&
      (value.armor === undefined || (Array.isArray(value.armor) && value.armor.length === 4 &&
        value.armor.every(type => type === null || Number.isInteger(type))));
  }
  if (value.type === 'mob-state') {
    return Array.isArray(value.mobs) && value.mobs.length <= 64 && value.mobs.every(isMobSnapshot);
  }
  if (value.type === 'mob-attack') {
    return Number.isInteger(value.mobId) && typeof value.damage === 'number' && Number.isFinite(value.damage) &&
      value.damage > 0 && value.damage <= 10 &&
      (value.ranged === undefined || typeof value.ranged === 'boolean') &&
      Array.isArray(value.direction) && value.direction.length === 3 &&
      value.direction.every(component => typeof component === 'number' && Number.isFinite(component) && Math.abs(component) <= 1);
  }
  if (value.type === 'player-attack') {
    return typeof value.targetPlayerId === 'string' && value.targetPlayerId.length <= 128 &&
      (value.damage === undefined || (typeof value.damage === 'number' &&
        Number.isFinite(value.damage) && value.damage > 0 && value.damage <= 8)) &&
      (value.ranged === undefined || typeof value.ranged === 'boolean');
  }
  if (value.type === 'player-damage') {
    return typeof value.targetPlayerId === 'string' && value.targetPlayerId.length <= 128 &&
      typeof value.damage === 'number' && Number.isFinite(value.damage) &&
      value.damage > 0 && value.damage <= 10 &&
      typeof value.cause === 'string' && value.cause.length <= 64 &&
      (value.knockback === undefined || (Array.isArray(value.knockback) && value.knockback.length === 3 &&
        value.knockback.every(component => typeof component === 'number' && Number.isFinite(component) && Math.abs(component) <= 8)));
  }
  if (value.type === 'chat') {
    return typeof value.text === 'string' && value.text.length > 0 && value.text.length <= 300 &&
      (value.privateMessage === undefined || value.privateMessage === 'sent' || value.privateMessage === 'received') &&
      (value.recipient === undefined || typeof value.recipient === 'string') &&
      (value.systemMessage === undefined || typeof value.systemMessage === 'boolean') &&
      (value.isAdmin === undefined || typeof value.isAdmin === 'boolean');
  }
  if (value.type === 'time-sync') {
    return Number.isFinite(value.dayTime) &&
      (value.weather === 'clear' || value.weather === 'rain');
  }
  if (value.type === 'world-init') {
    return Number.isInteger(value.seed) &&
      (value.worldType === 'normal' || value.worldType === 'superflat') &&
      (value.mode === 'CREATIVE' || value.mode === 'SURVIVAL') &&
      typeof value.modeLocked === 'boolean' &&
      typeof value.worldBorderEnabled === 'boolean' &&
      Number.isInteger(value.viewDistance) &&
      typeof value.fogEnabled === 'boolean' &&
      isRecord(value.spawn) &&
      Number.isFinite(value.spawn.x) && Number.isFinite(value.spawn.y) &&
      Number.isFinite(value.spawn.z);
  }
  return false;
}

function emitGlobalGameEvents(message: MultiplayerGameMessage): void {
  if (typeof window === 'undefined') return;
  if (message.type === 'chat') {
    window.dispatchEvent(new CustomEvent('tipecraft-chat', { detail: message }));
  } else if (message.type === 'time-sync') {
    window.dispatchEvent(new CustomEvent('tipecraft-time-sync', { detail: message }));
  }
}

export class MultiplayerSession {
  private socket: WebSocket | null = null;
  private readonly peers = new Map<string, PeerConnectionEntry>();
  private heartbeatTimer: number | null = null;
  private closedByUser = false;
  private hostId: string | null = null;
  private role: MultiplayerRole | null = null;
  private isDedicated = false;
  private heartbeatSentAt: number | null = null;
  private signalingPing: number | null = null;
  private readonly peerUsernames = new Map<string, string>();
  private readonly peerAdmins = new Map<string, boolean>();
  localPlayerId = '';

  constructor(
    private readonly callbacks: MultiplayerCallbacks,
    private readonly identity: { token: string; username: string },
  ) {
    activeMultiplayerSession = this;
  }

  getRole(): MultiplayerRole | null {
    return this.role;
  }

  getHostId(): string | null {
    return this.hostId;
  }

  isServerDedicated(): boolean {
    return this.isDedicated;
  }

  async getPing(): Promise<number | null> {
    if (this.isDedicated) return this.signalingPing;
    const connections = Array.from(this.peers.values(), peer => peer.connection);
    if (connections.length === 0) return this.signalingPing;

    const roundTrips: Array<number | null> = await Promise.all(connections.map(async connection => {
      try {
        const stats = await connection.getStats();
        let roundTrip: number | null = null;
        stats.forEach(report => {
          if (
            report.type === 'candidate-pair' &&
            (report.selected === true || report.nominated === true) &&
            typeof report.currentRoundTripTime === 'number' &&
            Number.isFinite(report.currentRoundTripTime)
          ) {
            roundTrip = report.currentRoundTripTime;
          }
        });
        return roundTrip;
      } catch {
        return null;
      }
    }));
    const available = roundTrips.filter((value): value is number => value !== null);
    return available.length
      ? Math.round(Math.min(...available) * 1000)
      : this.signalingPing;
  }

  createRoom(): Promise<string> {
    this.role = 'host';
    return this.openSignalingSocket('host').then(result => result.code ?? '');
  }

  joinRoom(code: string): Promise<void> {
    this.role = 'guest';
    return this.openSignalingSocket('guest', code).then(() => undefined);
  }

  private openSignalingSocket(
    role: MultiplayerRole,
    code?: string,
  ): Promise<{ code?: string; peerId: string }> {
    const protocol = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
    const query = new URLSearchParams({ role });
    if (code) query.set('code', code);

    return new Promise((resolve, reject) => {
      const socket = new WebSocket(`${protocol}//${window.location.host}/api/multiplayer?${query}`);
      this.socket = socket;
      let settled = false;

      socket.onopen = () => {
        socket.send(JSON.stringify({ type: 'authenticate', token: this.identity.token }));
      };

      socket.onmessage = event => {
        let message: ServerMessage;
        try {
          message = JSON.parse(String(event.data)) as ServerMessage;
        } catch {
          this.callbacks.onError('Die Antwort des Verbindungsdienstes war ungültig.');
          return;
        }

        if (message.type === 'error') {
          this.callbacks.onError(message.message);
          if (!settled) {
            settled = true;
            reject(new Error(message.message));
          }
          return;
        }
        if (message.type === 'heartbeat') {
          if (this.heartbeatSentAt !== null) {
            this.signalingPing = Math.max(0, Date.now() - this.heartbeatSentAt);
            this.heartbeatSentAt = null;
          }
          return;
        }
        if (message.type === 'room-created') {
          this.localPlayerId = message.peerId;
          this.startHeartbeat(socket);
          this.callbacks.onRoomCreated(message.code);
          if (!settled) {
            settled = true;
            resolve({ code: message.code, peerId: message.peerId });
          }
          return;
        }
        if (message.type === 'joined') {
          this.localPlayerId = message.peerId;
          this.hostId = message.hostId;
          this.isDedicated = Boolean(message.dedicated);
          if (message.hostUsername) this.peerUsernames.set(message.hostId, message.hostUsername);
          this.startHeartbeat(socket);
          this.callbacks.onJoined();
          if (this.isDedicated) {
            this.callbacks.onPeerConnected(message.hostId);
          }
          if (!settled) {
            settled = true;
            resolve({ peerId: message.peerId });
          }
          return;
        }
        if (message.type === 'game-data' && isGameMessage(message.data)) {
          emitGlobalGameEvents(message.data);
          this.callbacks.onData(message.fromId, message.data);
          return;
        }
        if (message.type === 'peer-joined' && this.role === 'host') {
          if (message.username) this.peerUsernames.set(message.peerId, message.username);
          void this.ensurePeer(message.peerId, true);
          return;
        }
        if (message.type === 'peer-joined') {
          if (message.username) this.peerUsernames.set(message.peerId, message.username);
          return;
        }
        if (message.type === 'peer-left') {
          this.peerUsernames.delete(message.peerId);
          this.peerAdmins.delete(message.peerId);
          if (this.isDedicated) {
            this.callbacks.onPeerDisconnected(message.peerId);
          } else {
            this.removePeer(message.peerId);
          }
          return;
        }
        if (message.type === 'players-list' && Array.isArray(message.players)) {
          const players = message.players.filter((player): player is OnlinePlayer =>
            isRecord(player) &&
            typeof player.peerId === 'string' &&
            typeof player.username === 'string' &&
            typeof player.isAdmin === 'boolean' &&
            typeof player.isHost === 'boolean'
          );
          this.peerUsernames.clear();
          this.peerAdmins.clear();
          for (const player of players) {
            this.peerUsernames.set(player.peerId, player.username);
            this.peerAdmins.set(player.peerId, player.isAdmin);
          }
          this.callbacks.onPlayersChanged(players);
          return;
        }
        if (message.type === 'room-closed') {
          this.callbacks.onRoomClosed(message.reason);
          return;
        }
        if (message.type === 'signal') {
          const peerId = this.role === 'guest' ? this.hostId ?? message.fromId : message.fromId;
          void this.handleSignal(peerId, message.signal);
        }
      };

      socket.onerror = () => {
        const error = new Error('Der Verbindungsdienst ist gerade nicht erreichbar.');
        this.callbacks.onError(error.message);
        if (!settled) {
          settled = true;
          reject(error);
        }
      };

      socket.onclose = event => {
        this.clearHeartbeat();
        if (!this.closedByUser && event.code !== 1000) {
          this.callbacks.onRoomClosed(event.reason || 'Die Verbindung zum Verbindungsdienst wurde getrennt.');
        }
        if (!settled) {
          settled = true;
          reject(new Error('Die Verbindung wurde vorzeitig geschlossen.'));
        }
      };
    });
  }

  private startHeartbeat(socket: WebSocket): void {
    if (this.heartbeatTimer !== null) window.clearInterval(this.heartbeatTimer);
    this.heartbeatTimer = window.setInterval(() => {
      if (socket.readyState === WebSocket.OPEN) {
        this.heartbeatSentAt = Date.now();
        socket.send(JSON.stringify({ type: 'heartbeat' }));
      }
    }, 5_000);
  }

  private async ensurePeer(peerId: string, initiator: boolean): Promise<PeerConnectionEntry> {
    const existing = this.peers.get(peerId);
    if (existing) return existing;

    const connection = new RTCPeerConnection({ iceServers: STUN_SERVERS });
    const entry: PeerConnectionEntry = {
      connection,
      channel: null,
      pendingCandidates: [],
    };
    this.peers.set(peerId, entry);

    connection.onicecandidate = event => {
      if (event.candidate) {
        this.sendSignal(peerId, { kind: 'candidate', candidate: event.candidate.toJSON() });
      }
    };
    connection.ondatachannel = event => this.attachDataChannel(peerId, entry, event.channel);
    connection.onconnectionstatechange = () => {
      if (connection.connectionState === 'failed') {
        this.callbacks.onError('Direkte Verbindung fehlgeschlagen. Dieses Netzwerk benötigt möglicherweise eine Relay-Verbindung.');
        this.removePeer(peerId);
      }
    };
    connection.oniceconnectionstatechange = () => {
      if (connection.iceConnectionState === 'failed') {
        this.callbacks.onError('WebRTC konnte keine direkte Verbindung herstellen.');
      }
    };

    if (initiator) {
      this.attachDataChannel(peerId, entry, connection.createDataChannel('tipecraft-game'));
      const offer = await connection.createOffer();
      await connection.setLocalDescription(offer);
      if (connection.localDescription) {
        this.sendSignal(peerId, { kind: 'offer', description: connection.localDescription.toJSON() });
      }
    }
    return entry;
  }

  private async handleSignal(peerId: string, signal: SignalMessage): Promise<void> {
    try {
      const entry = await this.ensurePeer(peerId, false);
      if (signal.kind === 'candidate') {
        if (entry.connection.remoteDescription) {
          await entry.connection.addIceCandidate(signal.candidate);
        } else {
          entry.pendingCandidates.push(signal.candidate);
        }
        return;
      }

      await entry.connection.setRemoteDescription(signal.description);
      for (const candidate of entry.pendingCandidates.splice(0)) {
        await entry.connection.addIceCandidate(candidate);
      }

      if (signal.kind === 'offer') {
        const answer = await entry.connection.createAnswer();
        await entry.connection.setLocalDescription(answer);
        if (entry.connection.localDescription) {
          this.sendSignal(peerId, { kind: 'answer', description: entry.connection.localDescription.toJSON() });
        }
      }
    } catch {
      this.callbacks.onError('Beim Aushandeln der direkten Spielverbindung ist ein Fehler aufgetreten.');
    }
  }

  private attachDataChannel(peerId: string, entry: PeerConnectionEntry, channel: RTCDataChannel): void {
    entry.channel = channel;
    channel.onopen = () => this.callbacks.onPeerConnected(peerId);
    channel.onclose = () => {
      if (entry.channel === channel) {
        entry.channel = null;
        this.callbacks.onPeerDisconnected(peerId);
      }
    };
    channel.onerror = () => this.callbacks.onError('Die Datenverbindung zu einem Mitspieler wurde unterbrochen.');
    channel.onmessage = event => {
      if (typeof event.data !== 'string' || event.data.length > MAX_PACKET_LENGTH) return;
      let message: unknown;
      try {
        message = JSON.parse(event.data);
      } catch {
        return;
      }
      if (!isGameMessage(message)) return;
      if (
        message.type === 'chat' &&
        (message.privateMessage !== undefined || /^\/(?:msg|tell|w)(?:\s|$)/i.test(message.text))
      ) return;
      let normalized: MultiplayerGameMessage = message;
      if (normalized.type === 'player-state') {
        const statePlayerId = this.role === 'host' ? peerId : normalized.playerId;
        if (!statePlayerId || !this.peerAdmins.has(statePlayerId)) return;
        normalized = {
          ...normalized,
          playerId: statePlayerId,
          username: this.peerUsernames.get(statePlayerId),
          isAdmin: this.peerAdmins.get(statePlayerId) === true,
        };
      } else if (normalized.type === 'chat') {
        normalized = {
          ...normalized,
          playerId: peerId,
          sender: this.peerUsernames.get(peerId),
          isAdmin: this.peerAdmins.get(peerId) === true,
        };
      }
      if (
        this.role === 'host' &&
        (normalized.type === 'player-state' ||
          normalized.type === 'block-change' ||
          normalized.type === 'chat' ||
          normalized.type === 'time-sync')
      ) {
        this.sendToAll(normalized);
      }
      emitGlobalGameEvents(normalized);
      // Steuerpakete (Ban, Kill, Korrektur) darf nur der Server senden, nie ein P2P-Peer
      const kind: string = normalized.type;
      if (kind === 'banned' || kind === 'player-kill' || kind === 'position-correct' || kind.startsWith('chest-')) return;
      this.callbacks.onData(peerId, normalized);
    };
  }

  private sendSignal(targetId: string, signal: SignalMessage): void {
    if (this.socket?.readyState === WebSocket.OPEN) {
      this.socket.send(JSON.stringify({ type: 'signal', targetId, signal }));
    }
  }

  sendChat(text: string, sender?: string): void {
    const cleanText = text.trim().slice(0, 300);
    if (!cleanText) return;
    this.sendToAll({
      type: 'chat',
      text: cleanText,
      sender: sender?.trim().slice(0, 32),
      playerId: this.localPlayerId,
      timestamp: Date.now(),
    });
  }

  sendPrivateMessage(username: string, text: string): void {
    const target = username.trim();
    const content = text.trim();
    if (!target || !content) return;
    if (this.socket?.readyState !== WebSocket.OPEN) {
      this.callbacks.onError('Die Verbindung zum Multiplayer-Server ist unterbrochen.');
      return;
    }
    this.socket.send(JSON.stringify({
      type: 'game-data',
      data: { type: 'chat', text: `/msg ${target} ${content}` },
    }));
  }

  sendTimeSync(dayTime: number, weather: 'clear' | 'rain', weatherTimer?: number): void {
    this.sendToAll({
      type: 'time-sync',
      dayTime,
      weather,
      weatherTimer,
    });
  }

  sendToPlayer(peerId: string, message: MultiplayerGameMessage): void {
    if (this.isDedicated && this.socket?.readyState === WebSocket.OPEN) {
      this.socket.send(JSON.stringify({ type: 'game-data', data: message }));
      return;
    }
    const channel = this.peers.get(peerId)?.channel;
    if (channel?.readyState === 'open') channel.send(JSON.stringify(message));
  }

  sendToAll(message: MultiplayerGameMessage): void {
    if (this.isDedicated && this.socket?.readyState === WebSocket.OPEN) {
      this.socket.send(JSON.stringify({ type: 'game-data', data: message }));
      return;
    }
    if (message.type === 'chat' && this.socket?.readyState === WebSocket.OPEN) {
      this.socket.send(JSON.stringify({ type: 'game-data', data: message }));
      return;
    }
    if (this.role === 'guest' && this.hostId) {
      this.sendToPlayer(this.hostId, message);
      return;
    }
    for (const entry of this.peers.values()) {
      if (entry.channel?.readyState === 'open') entry.channel.send(JSON.stringify(message));
    }
  }

  private removePeer(peerId: string): void {
    const entry = this.peers.get(peerId);
    if (!entry) return;
    entry.channel?.close();
    entry.connection.close();
    this.peers.delete(peerId);
  }

  private clearHeartbeat(): void {
    if (this.heartbeatTimer !== null) {
      window.clearInterval(this.heartbeatTimer);
      this.heartbeatTimer = null;
    }
  }

  close(): void {
    this.closedByUser = true;
    this.clearHeartbeat();
    if (activeMultiplayerSession === this) {
      activeMultiplayerSession = null;
    }
    for (const peerId of this.peers.keys()) this.removePeer(peerId);
    this.socket?.close(1000, 'Session ended');
    this.socket = null;
  }
}
