
import { useState, useRef, useEffect, useCallback, useMemo } from 'react';
import { Canvas, useThree } from '@react-three/fiber';
import { KeyboardControls } from '@react-three/drei';
import * as THREE from 'three';
import { BlockType, HOTBAR_CREATIVE, isPlaceableBlock } from './blocks';
import { getStructureChestAt, worldManager, CHUNK_SIZE, WORLD_MIN_Y, WORLD_MAX_Y, type WorldChunkSnapshot, type WorldType } from './worldGen';
import World, { type BreakingState } from './World';
import WorldBorderVisual from './WorldBorder';
import Player, { type ServerBlockApi } from './Player';
import MobEngine, { applyMobSnapshot, createMobSnapshot } from './MobEngine';
import ArrowProjectile, { type ArrowShot } from './ArrowProjectiles';
import HUD, { Coordinates } from './HUD';
import DayNight from './DayNight';
import TouchControls, { TouchState, createTouchState } from './TouchControls';
import Inventory from './Inventory';
import ChestUI from './ChestUI';
import Chat from './Chat';
import ItemDrops, { type DroppedItem } from './ItemDrops';
import CraftingTable from './CraftingTable';
import FurnaceUI, { type FurnaceContents } from './FurnaceUI';
import { catchUpFurnace, migrateFurnace, createFurnace } from './furnaceModel';
import { createWorldArchiveAsync, readWorldArchive, type WorldArchive, type WorldArchiveGameState } from './worldArchive';
import StartMenu, { type CreateWorldOptions, type MenuScreen, type WorldListState } from './StartMenu';
import PauseMenu, { SaveIndicator, type SaveState } from './PauseMenu';
import { getRenderPixelRatio, getSettings, updateSettings, useSettings } from './settings';
import { AdaptiveResolution, PerfStats } from './PerfStats';
import { setPlayerBlockPos } from './playerPosStore';
import {
  createWorld, deleteWorld, getWorld, listWorlds, loadWorldChunks, parseSeedInput, renameWorld,
  saveWorldChunks, storeWorldFromArchive, suggestWorldName, updateWorldMeta, type SavedWorldMeta,
} from './worldStorage';
import {
  MultiplayerSession,
  type BlockChangeMessage,
  type MultiplayerGameMessage,
  type MultiplayerRole,
  type OnlinePlayer,
  type PlayerStateMessage,
  type PlayerAttackMessage,
  type PlayerDamageMessage,
  type MobAttackMessage,
  type WorldInitMessage,
} from './multiplayer';
import RemotePlayerAvatar, { type RemotePlayerSnapshot } from './RemotePlayerAvatar';
import StartupSplash from './StartupSplash';
import {
  ACCOUNT_TOKEN_STORAGE_KEY, fetchServerInventory, saveServerInventory,
  type AuthAccount,
} from './account';
import { HUD_PILL_STYLE } from './hudStyle';
import DeathScreen from './DeathScreen';
import PrimedTntLayer from './PrimedTnt';
import { rollLoot } from './lootTables';
import { createLocalSession, type LocalSession } from './server/localSession';
import type { PlayerSnapshot, WorldStateSnapshot } from './server/GameServer';
import type { RemoteWindow, ServerMessage } from './core/protocol';
import { playBlockBreakSound } from './blockSounds';
import { igniteLocal, resetTnt, showPrimed } from './tnt';
import { explosionDamage } from './explosion';
import BanScreen, { getActiveBan, setActiveBan, type ActiveBanInfo } from './BanScreen';
import { damageMob, getMobs } from './mobSystem';
import {
  addItems, countInventory, createEmptyArmor, createInventoryFromLegacy, removeItems,
  getArmorPoints, getArmorSlot, isValidItemType, reconcileInventoryCounts,
  type ArmorSlots, type InventorySlot,
} from './inventoryModel';

export enum Controls {
  forward = 'forward',
  back    = 'back',
  left    = 'left',
  right   = 'right',
  jump    = 'jump',
  sneak   = 'sneak',
}

const KEY_MAP = [
  { name: Controls.forward, keys: ['ArrowUp',    'KeyW'] },
  { name: Controls.back,    keys: ['ArrowDown',  'KeyS'] },
  { name: Controls.left,    keys: ['ArrowLeft',  'KeyA'] },
  { name: Controls.right,   keys: ['ArrowRight', 'KeyD'] },
  { name: Controls.jump,    keys: ['Space'] },
  { name: Controls.sneak,   keys: ['ShiftLeft',  'ShiftRight'] },
];

const SURVIVAL_HOTBAR: BlockType[] = Array(9).fill(BlockType.AIR);
const CHEST_SLOTS = 27;

function initialInventory(mode: 'CREATIVE' | 'SURVIVAL') {
  const hotbar = mode === 'CREATIVE' ? [...HOTBAR_CREATIVE] : [...SURVIVAL_HOTBAR];
  const slots = createInventoryFromLegacy(hotbar, {}, mode);
  return {
    hotbar: slots.slice(0, 9).map(stack => stack?.type ?? BlockType.AIR),
    slots,
    counts: mode === 'CREATIVE' ? countInventory(slots) : {},
  };
}

function SceneSettings({ viewDistance, fov }: { viewDistance: number; fov: number }) {
  const { camera } = useThree();

  useEffect(() => {
    camera.far = Math.max(220, viewDistance * 16 + 64);
    if (camera instanceof THREE.PerspectiveCamera) camera.fov = fov;
    camera.updateProjectionMatrix();
  }, [camera, viewDistance, fov]);

  return null;
}

function sameHotbar(a: readonly BlockType[], b: readonly BlockType[]): boolean {
  if (a.length !== b.length) return false;
  for (let i = 0; i < a.length; i++) if (a[i] !== b[i]) return false;
  return true;
}

function downloadWorldFile(bytes: Uint8Array, name: string): void {
  const safeName = name.replace(/[^a-zA-Z0-9äöüÄÖÜß_-]+/g, '-').replace(/^-+|-+$/g, '') || 'welt';
  const buffer = bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength) as ArrayBuffer;
  const url = URL.createObjectURL(new Blob([buffer], { type: 'application/zip' }));
  const link = document.createElement('a');
  link.href = url;
  link.download = `tipecraft-${safeName}-${new Date().toISOString().slice(0, 10)}.tipeworld`;
  link.click();
  window.setTimeout(() => URL.revokeObjectURL(url), 1000);
}

// Spielstand für Welten, die noch nie gespeichert wurden (z. B. nur zum Exportieren)
function defaultGameState(mode: 'CREATIVE' | 'SURVIVAL', modeLocked: boolean): WorldArchiveGameState {
  const inventory = initialInventory(mode);
  return {
    mode, modeLocked, health: 20, hunger: 20, saturation: 5,
    hotbar: inventory.hotbar,
    selectedSlot: 0, counts: inventory.counts,
    inventorySlots: inventory.slots,
    armorSlots: createEmptyArmor(),
    offhandSlot: null,
    position: { x: 8, y: 80, z: 8 },
    viewDistance: getSettings().viewDistance, fogEnabled: getSettings().fogEnabled,
    worldBorderEnabled: getSettings().worldBorderEnabled,
    chests: [], furnaces: [],
  };
}

interface UIState {
  health:       number;
  hunger:       number;
  saturation:   number;
  hotbar:       BlockType[];
  selectedSlot: number;
  pos:          { x: number; y: number; z: number };
  mode:         'CREATIVE' | 'SURVIVAL';
  counts:       Record<number, number>;
  inventorySlots: InventorySlot[];
  armorSlots: ArmorSlots;
  offhandSlot: InventorySlot;
}

function updateInventoryState(state: UIState, counts: Record<number, number>): UIState {
  const inventorySlots = reconcileInventoryCounts(state.inventorySlots, counts);
  return {
    ...state,
    counts,
    inventorySlots,
    hotbar: inventorySlots.slice(0, 9).map(stack => stack?.type ?? BlockType.AIR),
  };
}

function inventoryWithCounts(
  slots: readonly InventorySlot[],
  counts: Record<number, number>,
): InventorySlot[] | null {
  const next = reconcileInventoryCounts(slots, counts);
  const actual = countInventory(next);
  for (const [type, count] of Object.entries(counts)) {
    if ((actual[Number(type)] ?? 0) !== count) return null;
  }
  return next;
}

export interface DebugTargetBlock {
  x: number;
  y: number;
  z: number;
  blockType: BlockType;
}

export default function Game() {
  const [optionsOpen,    setOptionsOpen    ] = useState(false);
  const settings = useSettings();
  const [menuScreen, setMenuScreen] = useState<MenuScreen>('title');
  const [account, setAccount] = useState<AuthAccount | null>(null);
  const [accountToken, setAccountToken] = useState<string | null>(null);
  const [worlds, setWorlds] = useState<SavedWorldMeta[]>([]);
  const [worldListState, setWorldListState] = useState<WorldListState>('loading');
  const [selectedWorldId, setSelectedWorldId] = useState<string | null>(null);
  const [worldMessage, setWorldMessage] = useState('');
  const [currentWorldName, setCurrentWorldName] = useState<string | null>(null);
  const [saveState, setSaveState] = useState<SaveState>('idle');
  const [saveMessage, setSaveMessage] = useState('');
  const [exporting, setExporting] = useState(false);
  const [joiningCode, setJoiningCode] = useState('');
  const [multiplayerStatus, setMultiplayerStatus] = useState('');
  const [multiplayerRole, setMultiplayerRole] = useState<MultiplayerRole | null>(null);
  const [multiplayerCode, setMultiplayerCode] = useState('');
  const [onlinePlayers, setOnlinePlayers] = useState<OnlinePlayer[]>([]);
  const onlinePlayersRef = useRef<OnlinePlayer[]>([]);
  const [remotePlayers, setRemotePlayers] = useState<RemotePlayerSnapshot[]>([]);
  const remotePlayersRef = useRef<RemotePlayerSnapshot[]>([]);
  const [survivalRulesLocked, setSurvivalRulesLocked] = useState(false);
  const [worldRevision, setWorldRevision] = useState(0);
  const [viewDistance,   setViewDistance   ] = useState(() => getSettings().viewDistance);
  const [fogEnabled,     setFogEnabled     ] = useState(() => getSettings().fogEnabled);
  const [worldBorderEnabled, setWorldBorderEnabled] = useState(() => getSettings().worldBorderEnabled);
  const [thirdPerson, setThirdPerson] = useState(false);
  const [supportsTouchControls, setSupportsTouchControls] = useState(() =>
    typeof window !== 'undefined' &&
    (navigator.maxTouchPoints > 0 || window.matchMedia('(pointer: coarse)').matches),
  );
  const [started,        setStarted        ] = useState(false);
  const [worldLoading, setWorldLoading] = useState(false);
  const [awaitingHostWorld, setAwaitingHostWorld] = useState(false);
  const [worldLoadProgress, setWorldLoadProgress] = useState(0);
  const [gamePaused, setGamePaused] = useState(false);
  const [chatOpen, setChatOpen] = useState(false);
  const [playersMenuOpen, setPlayersMenuOpen] = useState(false);
  const [inventoryOpen,  setInventoryOpen]  = useState(false);
  const [dead,           setDead]           = useState(false);
  const [ban,            setBan]            = useState<ActiveBanInfo | null>(() => getActiveBan());
  const [deathCause, setDeathCause] = useState('Unbekannt');
  const [respawnTrigger, setRespawnTrigger] = useState(0);
  const [openChest,      setOpenChest]      = useState<{ x: number; y: number; z: number } | null>(null);
  const [openCraftingTable, setOpenCraftingTable] = useState<{ x: number; y: number; z: number } | null>(null);
  const [openFurnace, setOpenFurnace] = useState<{ x: number; y: number; z: number } | null>(null);
  const [archiveMessage, setArchiveMessage] = useState('');
  const [drops,          setDrops]          = useState<DroppedItem[]>([]);
  const [arrowShots, setArrowShots] = useState<ArrowShot[]>([]);

  useEffect(() => {
    const coarsePointer = window.matchMedia('(pointer: coarse)');
    const updateTouchSupport = () => {
      setSupportsTouchControls(navigator.maxTouchPoints > 0 || coarsePointer.matches);
    };
    updateTouchSupport();
    coarsePointer.addEventListener('change', updateTouchSupport);
    return () => coarsePointer.removeEventListener('change', updateTouchSupport);
  }, []);

  useEffect(() => {
    const onDebugToggle = (event: KeyboardEvent) => {
      if (event.code !== 'F3' || event.repeat || !started || dead) return;
      const activeElement = document.activeElement;
      const isTyping = activeElement instanceof HTMLElement && (
        activeElement.isContentEditable ||
        ['INPUT', 'TEXTAREA', 'SELECT'].includes(activeElement.tagName)
      );
      if (isTyping) return;
      event.preventDefault();
      event.stopPropagation();
      updateSettings({ showStats: !getSettings().showStats });
    };
    window.addEventListener('keydown', onDebugToggle, true);
    return () => window.removeEventListener('keydown', onDebugToggle, true);
  }, [started, dead]);

  useEffect(() => {
    const storedToken = window.localStorage.getItem(ACCOUNT_TOKEN_STORAGE_KEY);
    if (!storedToken) return;
    setAccountToken(storedToken);
    let active = true;
    void fetch('/api/auth/me', { headers: { Authorization: `Bearer ${storedToken}` } })
      .then(async response => {
        const data = await response.json() as { account?: AuthAccount };
        if (!response.ok || !data.account) throw new Error('Session abgelaufen');
        if (active) setAccount(data.account);
      })
      .catch(() => {
        window.localStorage.removeItem(ACCOUNT_TOKEN_STORAGE_KEY);
        if (active) setAccountToken(null);
      });
    return () => { active = false; };
  }, []);

  const handleAccountAuthenticated = useCallback((user: AuthAccount, token: string) => {
    window.localStorage.setItem(ACCOUNT_TOKEN_STORAGE_KEY, token);
    setAccount(user);
    setAccountToken(token);
  }, []);

  const [uiState, setUiState] = useState<UIState>({
    health: 20, hunger: 20, saturation: 5,
    hotbar: initialInventory('CREATIVE').hotbar, selectedSlot: 0,
    pos: { x: 0, y: 0, z: 0 },
    mode: 'CREATIVE',
    counts: initialInventory('CREATIVE').counts,
    inventorySlots: initialInventory('CREATIVE').slots,
    armorSlots: createEmptyArmor(),
    offhandSlot: null,
  });

  const playerChunkRef = useRef({ x: 0, z: 0 });
  const breakingRef = useRef<BreakingState>({
    active: false, x: 0, y: 0, z: 0,
    progress: 0,
  });
  const touchRef       = useRef<TouchState>(createTouchState());
  const playerPosRef   = useRef(new THREE.Vector3(8, 30, 8));
  const debugTargetRef = useRef<DebugTargetBlock | null>(null);
  const currentWorldIdRef = useRef<string | null>(null);
  const worldSessionRef = useRef(0);
  const saveChainRef = useRef<Promise<void>>(Promise.resolve());
  const saveFlashRef = useRef<number | undefined>(undefined);
  const countsRef      = useRef<Record<number, number>>(countInventory(uiState.inventorySlots));
  const nextDropIdRef  = useRef(1);
  const nextArrowIdRef = useRef(1);
  const chestsRef      = useRef<Map<string, InventorySlot[]>>(new Map());
  const furnacesRef    = useRef<Map<string, FurnaceContents>>(new Map());
  const lastPvpAttackRef = useRef(new Map<string, number>());
  // Shared refs for Chat <-> Player/DayNight communication
  const tpRef          = useRef<{ x: number; y: number; z: number } | null>(null);
  const pendingMobDamageRef = useRef(0);
  const pendingKnockbackRef = useRef(new THREE.Vector3());
  const dayTimeRef     = useRef<number>(0.5);
  const multiplayerSessionRef = useRef<MultiplayerSession | null>(null);
  const multiplayerRoleRef = useRef<MultiplayerRole | null>(null);
  const handleAccountLogout = useCallback(() => {
    multiplayerSessionRef.current?.close();
    multiplayerSessionRef.current = null;
    multiplayerRoleRef.current = null;
    setMultiplayerRole(null);
    setMultiplayerCode('');
    setRemotePlayers([]);
    window.localStorage.removeItem(ACCOUNT_TOKEN_STORAGE_KEY);
    setAccount(null);
    setAccountToken(null);
  }, []);
  const awaitingHostWorldRef = useRef(false);
  const blockHistoryRef = useRef<Map<string, BlockChangeMessage>>(new Map());
  const uiStateRef = useRef(uiState);
  const sessionSettingsRef = useRef({
    mode: uiState.mode,
    modeLocked: survivalRulesLocked,
    worldBorderEnabled,
    viewDistance,
    fogEnabled,
  });
  multiplayerRoleRef.current = multiplayerRole;
  remotePlayersRef.current = remotePlayers;
  uiStateRef.current = uiState;

  // ── Lokaler GameServer (Einzelspieler) ─────────────────────────────────
  // Der Server entscheidet über Blöcke, Inventar, Crafting, Ofen, Truhen und Drops.
  // Dieser Client sendet nur Absichten und zeigt den Zustand an, den der Server meldet.
  const localSessionRef = useRef<LocalSession | null>(null);
  const [serverReady, setServerReady] = useState(false);
  const [serverWindow, setServerWindow] = useState<RemoteWindow | null>(null);
  const serverSelectedRef = useRef(-1);
  const pendingPickupRef = useRef(new Map<number, number>());
  /** Ist der lokale Server für diese Sitzung zuständig? (Mehrspieler läuft bis Schritt 4 noch über den alten Weg) */
  const serverActive = useCallback(() => localSessionRef.current !== null && !multiplayerRoleRef.current, []);

  const pushServerState = useCallback((
    mode: 'CREATIVE' | 'SURVIVAL', slots: InventorySlot[], armor: readonly InventorySlot[],
    offhand: InventorySlot, selected: number, world?: WorldStateSnapshot,
  ) => {
    const session = localSessionRef.current;
    if (!session) return;
    const snapshot: PlayerSnapshot = { mode, inventory: slots, armor: [...armor], offhand, selected };
    session.server.resetPlayer(session.playerId, snapshot, world);
  }, []);

  useEffect(() => {
    const session = createLocalSession(uiStateRef.current.mode);
    localSessionRef.current = session;
    const off = session.client.subscribe((message: ServerMessage) => {
      switch (message.t) {
        case 'inventory': {
          countsRef.current = countInventory(message.slots);
          const next: UIState = {
            ...uiStateRef.current,
            inventorySlots: message.slots,
            armorSlots: message.armor as unknown as ArmorSlots,
            offhandSlot: message.offhand,
            counts: { ...countsRef.current },
            hotbar: message.slots.slice(0, 9).map(stack => stack?.type ?? BlockType.AIR),
          };
          uiStateRef.current = next;
          setUiState(next);
          break;
        }
        case 'block':
          worldManager.setBlock(message.x, message.y, message.z, message.blockType as BlockType);
          break;
        case 'drop-spawn':
          setDrops(prev => prev.some(item => item.id === message.drop.id) ? prev : [...prev, {
            id: message.drop.id,
            type: message.drop.type as BlockType,
            count: message.drop.count,
            position: { x: message.drop.x, y: message.drop.y, z: message.drop.z },
            velocity: message.drop.vx === undefined ? undefined : [message.drop.vx, message.drop.vy ?? 0, message.drop.vz ?? 0],
            pickupDelay: message.drop.delay,
          }]);
          break;
        case 'drop-remove':
          pendingPickupRef.current.delete(message.id);
          setDrops(prev => prev.filter(item => item.id !== message.id));
          break;
        case 'drop-count':
          setDrops(prev => prev.map(item => item.id === message.id ? { ...item, count: message.count } : item));
          break;
        case 'window-open': {
          const win = session.client.window;
          if (!win) break;
          document.exitPointerLock?.();
          setServerWindow(win);
          const pos = win.pos ? { x: win.pos.x, y: win.pos.y, z: win.pos.z } : null;
          setInventoryOpen(win.kind === 'inventory');
          setOpenChest(win.kind === 'chest' ? pos : null);
          setOpenCraftingTable(win.kind === 'crafting' ? pos : null);
          setOpenFurnace(win.kind === 'furnace' ? pos : null);
          break;
        }
        case 'window-close':
          setServerWindow(null);
          setInventoryOpen(false);
          setOpenChest(null);
          setOpenCraftingTable(null);
          setOpenFurnace(null);
          break;
        case 'notice':
          window.dispatchEvent(new CustomEvent('tipecraft-chat', { detail: { type: 'chat', text: message.text, systemMessage: true } }));
          break;
        default: break;
      }
    });
    const ui = uiStateRef.current;
    pushServerState(ui.mode, ui.inventorySlots, ui.armorSlots, ui.offhandSlot, ui.selectedSlot);
    setServerReady(true);
    return () => {
      off();
      session.dispose();
      localSessionRef.current = null;
      setServerReady(false);
    };
  }, [pushServerState]);

  // Alle Fenster zu → Server-Fenster schließen (Cursor und Crafting-Gitter gehen zurück ins Inventar)
  useEffect(() => {
    if (inventoryOpen || openChest || openCraftingTable || openFurnace) return;
    const client = localSessionRef.current?.client;
    if (client?.window) client.closeWindow();
    setServerWindow(null);
  }, [inventoryOpen, openChest, openCraftingTable, openFurnace]);

  const serverApi = useMemo<ServerBlockApi | null>(() => {
    const client = localSessionRef.current?.client;
    if (!serverReady || multiplayerRole || !client) return null;
    return {
      breakStart: p => client.breakStart(p),
      breakFinish: p => client.breakFinish(p),
      breakInstant: p => client.breakInstant(p),
      place: (hit, normal) => client.place(hit, normal),
    };
  }, [serverReady, multiplayerRole]);
  sessionSettingsRef.current = {
    mode: uiState.mode,
    modeLocked: survivalRulesLocked,
    worldBorderEnabled,
    viewDistance,
    fogEnabled,
  };

  const inventoryServerId = started && multiplayerRole ? multiplayerCode : '';
  useEffect(() => {
    if (!accountToken || !inventoryServerId || !/^[A-Za-z0-9_-]{1,32}$/.test(inventoryServerId)) return;
    let active = true;
    let loaded = false;
    let saveInterval = 0;
    const save = async (keepalive = false) => {
      const current = uiStateRef.current;
      try {
        await saveServerInventory(accountToken, inventoryServerId, {
          slots: current.inventorySlots,
          armor: current.armorSlots,
          offhand: current.offhandSlot,
          health: Math.max(0, Math.min(20, Math.round(current.health))),
          hunger: Math.max(0, Math.min(20, Math.round(current.hunger))),
        }, keepalive);
      } catch (error) {
        if (active) setMultiplayerStatus(`Inventar-Speicherung fehlgeschlagen: ${error instanceof Error ? error.message : 'Unbekannter Fehler'}`);
      }
    };
    const onPageHide = () => { void save(true); };
    const onVisibilityChange = () => {
      if (document.visibilityState === 'hidden') void save(true);
    };

    void fetchServerInventory(accountToken, inventoryServerId).then(profile => {
      if (!active) return;
      loaded = true;
      if (profile) {
        countsRef.current = countInventory(profile.slots);
        setUiState(previous => ({
          ...previous,
          inventorySlots: profile.slots,
          armorSlots: profile.armor,
          offhandSlot: profile.offhand,
          hotbar: profile.slots.slice(0, 9).map(stack => stack?.type ?? BlockType.AIR),
          counts: { ...countsRef.current },
          health: profile.health,
          hunger: profile.hunger,
        }));
      }
      saveInterval = window.setInterval(() => { void save(); }, 20_000);
      window.addEventListener('pagehide', onPageHide);
      document.addEventListener('visibilitychange', onVisibilityChange);
    }).catch(error => {
      if (active) setMultiplayerStatus(`Multiplayer-Inventar konnte nicht geladen werden: ${error instanceof Error ? error.message : 'Unbekannter Fehler'}`);
    });

    return () => {
      if (loaded) void save(true);
      active = false;
      if (saveInterval) window.clearInterval(saveInterval);
      window.removeEventListener('pagehide', onPageHide);
      document.removeEventListener('visibilitychange', onVisibilityChange);
    };
  }, [accountToken, inventoryServerId]);

  // Wendet alle empfangenen Multiplayer-Blockänderungen zuverlässig auf bereits geladene Chunks an
  const applyPendingBlockHistory = useCallback(() => {
    if (blockHistoryRef.current.size === 0) return;
    for (const change of blockHistoryRef.current.values()) {
      const cx = Math.floor(change.x / CHUNK_SIZE);
      const cz = Math.floor(change.z / CHUNK_SIZE);
      if (worldManager.chunks.has(`${cx},${cz}`)) {
        worldManager.setBlock(change.x, change.y, change.z, change.blockType as BlockType);
      }
    }
  }, []);

  const handleWorldInit = useCallback((message: WorldInitMessage) => {
    if (multiplayerRoleRef.current !== 'guest' || !awaitingHostWorldRef.current) return;
    if (!Number.isInteger(message.seed) ||
        (message.worldType !== 'normal' && message.worldType !== 'superflat') ||
        (message.mode !== 'CREATIVE' && message.mode !== 'SURVIVAL') ||
        !message.spawn ||
        ![message.spawn.x, message.spawn.y, message.spawn.z].every(Number.isFinite)) {
      setMultiplayerStatus('Der Host hat ungültige Weltinformationen gesendet.');
      return;
    }
    if (typeof message.modeLocked !== 'boolean' ||
        typeof message.worldBorderEnabled !== 'boolean' ||
        typeof message.fogEnabled !== 'boolean' ||
        !Number.isInteger(message.viewDistance) ||
        message.viewDistance < 5 || message.viewDistance > 32 ||
        message.spawn.y < WORLD_MIN_Y || message.spawn.y > WORLD_MAX_Y) {
      setMultiplayerStatus('Der Host hat ungültige Weltoptionen gesendet.');
      return;
    }

    worldManager.resetWorld(message.worldType, message.seed);
    blockHistoryRef.current.clear();
    const spawn = { x: message.spawn.x + 3, y: message.spawn.y, z: message.spawn.z + 3 };
    tpRef.current = spawn;
    playerChunkRef.current = {
      x: Math.floor(spawn.x / CHUNK_SIZE),
      z: Math.floor(spawn.z / CHUNK_SIZE),
    };
    playerPosRef.current.set(spawn.x, spawn.y, spawn.z);
    const inventory = initialInventory(message.mode);
    countsRef.current = inventory.counts;
    chestsRef.current.clear();
    furnacesRef.current.clear();
    worldSessionRef.current += 1;
    currentWorldIdRef.current = null;
    setCurrentWorldName(null);
    setSaveState('idle');
    setSurvivalRulesLocked(message.modeLocked);
    setWorldBorderEnabled(message.worldBorderEnabled);
    setViewDistance(Math.max(5, Math.min(32, message.viewDistance)));
    setFogEnabled(message.fogEnabled);
    setUiState(prev => ({
      ...prev,
      mode: message.mode,
      health: 20,
      hunger: 20,
      saturation: 5,
      hotbar: inventory.hotbar,
      selectedSlot: 0,
      counts: inventory.counts,
      inventorySlots: inventory.slots,
      armorSlots: createEmptyArmor(),
      offhandSlot: null,
      pos: spawn,
    }));
    awaitingHostWorldRef.current = false;
    setAwaitingHostWorld(false);
    setWorldLoadProgress(1);
    setWorldLoading(true);
    setStarted(false);
    setDead(false);
    setDeathCause('Unbekannt');
    setGamePaused(false);
    setMultiplayerStatus('Welt empfangen. Chunks werden lokal geladen …');
    setWorldRevision(revision => revision + 1);
  }, []);

  const handlePlayerAttack = useCallback((
    attackerId: string,
    targetId: string,
    requestedDamage = 4,
    ranged = false,
  ) => {
    if (multiplayerRoleRef.current !== 'host' || multiplayerCode === '999999' ||
        multiplayerSessionRef.current?.isServerDedicated()) return;
    const session = multiplayerSessionRef.current;
    if (!session || attackerId === targetId) return;

    const nowAttack = performance.now();
    if (nowAttack - (lastPvpAttackRef.current.get(attackerId) ?? 0) < (ranged ? 250 : 380)) return;
    lastPvpAttackRef.current.set(attackerId, nowAttack);

    const attackerIsLocal = attackerId === session.localPlayerId;
    const targetIsLocal = targetId === session.localPlayerId;
    const attacker = attackerIsLocal
      ? null
      : remotePlayersRef.current.find(player => player.playerId === attackerId);
    const target = targetIsLocal
      ? null
      : remotePlayersRef.current.find(player => player.playerId === targetId);
    if ((!attackerIsLocal && !attacker) || (!targetIsLocal && !target)) return;
    const attackerPosition = attacker
      ? new THREE.Vector3(attacker.x, attacker.y, attacker.z)
      : playerPosRef.current;
    const targetPosition = target
      ? new THREE.Vector3(target.x, target.y, target.z)
      : playerPosRef.current;
    const targetMode = targetIsLocal ? uiStateRef.current.mode : target?.mode;
    const dx = targetPosition.x - attackerPosition.x;
    const dy = targetPosition.y - attackerPosition.y;
    const dz = targetPosition.z - attackerPosition.z;
    if (targetMode !== 'SURVIVAL' || Math.hypot(dx, dy, dz) > (ranged ? 36 : 4) ||
        Math.abs(dy) > (ranged ? 24 : 2.2)) return;
    if (!ranged && attacker && attacker.yaw !== undefined) {
      const facing = -Math.sin(attacker.yaw) * dx - Math.cos(attacker.yaw) * dz;
      if (facing / Math.max(0.001, Math.hypot(dx, dz)) < 0.45) return;
    }

    if (targetIsLocal) {
      pendingMobDamageRef.current += Math.min(8, Math.max(1, requestedDamage));
      const horizontalDistance = Math.hypot(dx, dz) || 1;
      const strength = ranged ? 3.5 : 2.2;
      pendingKnockbackRef.current.add(new THREE.Vector3(
        dx / horizontalDistance * strength,
        ranged ? 0.65 : 0.35,
        dz / horizontalDistance * strength,
      ));
      return;
    }
    const horizontalDistance = Math.hypot(dx, dz) || 1;
    const strength = ranged ? 3.5 : 2.2;
    const message: PlayerDamageMessage = {
      type: 'player-damage',
      targetPlayerId: targetId,
      damage: Math.min(8, Math.max(1, requestedDamage)),
      cause: ranged ? 'Pfeil' : 'Kampf',
      knockback: [
        dx / horizontalDistance * strength,
        ranged ? 0.65 : 0.35,
        dz / horizontalDistance * strength,
      ],
    };
    session.sendToAll(message);
    window.dispatchEvent(new CustomEvent('tipecraft-player-hit', { detail: { playerId: targetId } }));
  }, [multiplayerCode]);

  const applyBlast = useCallback((x: number, y: number, z: number) => {
    const p = playerPosRef.current;
    const amount = explosionDamage(Math.hypot(p.x - x - 0.5, p.y + 0.9 - y - 0.5, p.z - z - 0.5));
    if (amount > 0) pendingMobDamageRef.current += amount;
    playBlockBreakSound(BlockType.TNT);
  }, []);

  const handleIgniteTnt = useCallback((x: number, y: number, z: number) => {
    const session = multiplayerSessionRef.current;
    if (session?.isServerDedicated()) {
      session.sendToAll({ type: 'tnt-ignite', x, y, z });
      return;
    }
    igniteLocal(x, y, z, {
      setBlock: (bx, by, bz, type) => {
        worldManager.setBlock(bx, by, bz, type);
        chestsRef.current.delete(`${bx},${by},${bz}`);
        if (!multiplayerRoleRef.current) return;
        const change: BlockChangeMessage = { type: 'block-change', x: bx, y: by, z: bz, blockType: type };
        blockHistoryRef.current.set(`${bx},${by},${bz}`, change);
        multiplayerSessionRef.current?.sendToAll(change);
      },
      primed: (px, py, pz, fuse) => multiplayerSessionRef.current?.sendToAll({ type: 'tnt-primed', x: px, y: py, z: pz, fuse }),
      exploded: (ex, ey, ez) => {
        applyBlast(ex, ey, ez);
        // Andere Spieler: nur Schaden/Ton, Blöcke kamen als block-change
        multiplayerSessionRef.current?.sendToAll({ type: 'explosion', x: ex, y: ey, z: ez, blocks: [] });
      },
    });
  }, [applyBlast]);

  const handleMultiplayerData = useCallback((
    sourcePeerId: string,
    message: MultiplayerGameMessage,
  ) => {
    if (message.type === 'tnt-primed' || message.type === 'explosion') {
      const session = multiplayerSessionRef.current;
      // Auf dem 24/7-Server nur Pakete vom Server annehmen
      if (session?.isServerDedicated() && sourcePeerId !== session.getHostId()) return;
      if (message.type === 'tnt-primed') {
        showPrimed(message.x, message.y, message.z, message.fuse);
        return;
      }
      for (const [x, y, z] of message.blocks) worldManager.setBlock(x, y, z, BlockType.AIR);
      applyBlast(message.x, message.y, message.z);
      return;
    }
            if (message.type === 'banned') {
      const info: ActiveBanInfo = {
        reason: message.reason,
        until: message.until ?? null,
        bannedBy: message.bannedBy,
      };
      setActiveBan(info);
      setBan(info);
      multiplayerSessionRef.current?.close();
      multiplayerSessionRef.current = null;
      multiplayerRoleRef.current = null;
      awaitingHostWorldRef.current = false;
      setAwaitingHostWorld(false);
      setMultiplayerRole(null);
      setMultiplayerCode('');
      setRemotePlayers([]);
      setWorldLoading(false);
      setStarted(false);
      setGamePaused(false);
      setMenuScreen('title');
      document.exitPointerLock?.();
      return;
    }


    if (message.type === 'player-kill') {
      if (message.targetPlayerId === multiplayerSessionRef.current?.localPlayerId) {
        setDeathCause('/kill');
        setDead(true);
        setInventoryOpen(false);
        setOpenChest(null);
        setOpenCraftingTable(null);
        setOpenFurnace(null);
      }
      return;
    }
    if (message.type === 'chest-state') {
      chestsRef.current.set(`${message.x},${message.y},${message.z}`,
        message.slots.map(s => (s ? { type: s.type as BlockType, count: s.count } : null)));
      setOpenChest({ x: message.x, y: message.y, z: message.z });
      return;
    }
    if (message.type === 'chest-denied') {
      window.dispatchEvent(new CustomEvent('tipecraft-chat', {
        detail: { type: 'chat', text: message.reason, systemMessage: true },
      }));
      return;
    }
    if (message.type === 'position-correct') {
      tpRef.current = { x: message.x, y: message.y, z: message.z };
      return;
    }
    if (message.type === 'mob-state') {
      const sourceIsHost = onlinePlayersRef.current.some(
        player => player.peerId === sourcePeerId && player.isHost,
      );
      if (multiplayerRoleRef.current === 'guest' && sourceIsHost) applyMobSnapshot(message.mobs);
      return;
    }
    if (message.type === 'mob-attack') {
      if (multiplayerRoleRef.current !== 'host') return;
      const attacker = remotePlayersRef.current.find(player => player.playerId === sourcePeerId);
      const mob = getMobs().find(candidate => candidate.id === message.mobId && candidate.state !== 'dead');
      if (!attacker || !mob || Math.hypot(
        attacker.x - mob.pos[0], attacker.z - mob.pos[2],
      ) > (message.ranged ? 36 : 5) || Math.abs(attacker.y + 1 - mob.pos[1]) > (message.ranged ? 24 : 4)) return;
      damageMob(message.mobId, message.damage, message.direction);
      return;
    }
    if (message.type === 'player-attack') {
      if (multiplayerRoleRef.current === 'host') {
        handlePlayerAttack(sourcePeerId, message.targetPlayerId, message.damage, message.ranged);
      }
      return;
    }
    if (message.type === 'player-damage') {
      if (message.targetPlayerId !== multiplayerSessionRef.current?.localPlayerId) {
        window.dispatchEvent(new CustomEvent('tipecraft-player-hit', { detail: { playerId: message.targetPlayerId } }));
      }
      // Auf dem 24/7-Server entscheidet der Server über Treffer
      const sourceIsHost = onlinePlayersRef.current.some(
        player => player.peerId === sourcePeerId && player.isHost,
      ) || (multiplayerSessionRef.current?.isServerDedicated() === true &&
        sourcePeerId === multiplayerSessionRef.current.getHostId());
      if (multiplayerRoleRef.current === 'guest' && sourceIsHost &&
          message.targetPlayerId === multiplayerSessionRef.current?.localPlayerId &&
          Number.isFinite(message.damage) && message.damage > 0 && message.damage <= 10) {
        pendingMobDamageRef.current += message.damage;
        if (message.knockback) pendingKnockbackRef.current.add(
          new THREE.Vector3(...message.knockback),
        );
      }
      return;
    }
    if (message.type === 'world-init') {
      handleWorldInit(message);
      return;
    }
    if (message.type === 'block-change') {
      const { x, y, z, blockType } = message;
      if (![x, y, z, blockType].every(Number.isInteger) ||
          Math.abs(x) > 1_048_576 || Math.abs(z) > 1_048_576 ||
          y < WORLD_MIN_Y || y > WORLD_MAX_Y ||
          (blockType !== BlockType.AIR && !isPlaceableBlock(blockType as BlockType))) return;
      blockHistoryRef.current.set(`${x},${y},${z}`, message);
      const cx = Math.floor(x / CHUNK_SIZE);
      const cz = Math.floor(z / CHUNK_SIZE);
      if (worldManager.chunks.has(`${cx},${cz}`)) {
        worldManager.setBlock(x, y, z, blockType as BlockType);
      }
      return;
    }
    if (message.type === 'block-history') {
      for (const change of message.changes) {
        if (![change.x, change.y, change.z, change.blockType].every(Number.isInteger) ||
            Math.abs(change.x) > 1_048_576 || Math.abs(change.z) > 1_048_576 ||
            change.y < WORLD_MIN_Y || change.y > WORLD_MAX_Y ||
            (change.blockType !== BlockType.AIR && !isPlaceableBlock(change.blockType as BlockType))) continue;
        blockHistoryRef.current.set(`${change.x},${change.y},${change.z}`, change);
        const cx = Math.floor(change.x / CHUNK_SIZE);
        const cz = Math.floor(change.z / CHUNK_SIZE);
        if (worldManager.chunks.has(`${cx},${cz}`)) {
          worldManager.setBlock(change.x, change.y, change.z, change.blockType as BlockType);
        }
      }
      return;
    }
    if (message.type === 'player-state') {
      if (!message.playerId || message.playerId === multiplayerSessionRef.current?.localPlayerId ||
          ![message.x, message.y, message.z, message.yaw].every(Number.isFinite) ||
          Math.abs(message.x) > 1_048_576 || Math.abs(message.z) > 1_048_576) return;
      const verifiedPlayer = onlinePlayersRef.current.find(player => player.peerId === message.playerId);
      if (!verifiedPlayer) return;
      const player: RemotePlayerSnapshot = {
        playerId: message.playerId,
        username: verifiedPlayer.username,
        isAdmin: verifiedPlayer.isAdmin,
        x: message.x,
        y: message.y,
        z: message.z,
        yaw: message.yaw,
        pitch: message.pitch,
        swing: message.swing,
        held: message.held !== undefined && isValidItemType(message.held) ? message.held : undefined,
        mode: message.mode === 'SURVIVAL' ? 'SURVIVAL' : 'CREATIVE',
        armor: message.armor?.reduce((slots, type, index) => {
          if (typeof type === 'number' && isValidItemType(type) && getArmorSlot(type) === index) {
            slots[index] = { type, count: 1 };
          }
          return slots;
        }, createEmptyArmor()),
      };
      setRemotePlayers(previous => {
        const next = previous.filter(entry => entry.playerId !== player.playerId);
        next.push(player);
        return next;
      });
    }
  }, [handleWorldInit, handlePlayerAttack]);

  /**
   * Schickt neuen Mitspielern ALLE Änderungen der Host-Welt (auch aus dem gespeicherten Spielstand,
   * nicht nur die in dieser Sitzung gebauten Blöcke). Zeitscheibenweise, damit das Spiel nicht hängt.
   */
  const sendWorldEditsToPeer = useCallback(async (peerId: string) => {
    const send = (changes: BlockChangeMessage[]) => {
      for (let index = 0; index < changes.length; index += 200) {
        multiplayerSessionRef.current?.sendToPlayer(peerId, {
          type: 'block-history',
          changes: changes.slice(index, index + 200),
        });
      }
    };
    const seen = new Set<string>();
    const MAX_EDITS = 100_000;
    let total = 0;
    // 1) Live-Änderungen dieser Sitzung (neuester Stand)
    const live = [...blockHistoryRef.current.values()];
    for (const change of live) seen.add(`${change.x},${change.y},${change.z}`);
    send(live);
    total += live.length;
    // 2) Änderungen aus dem gespeicherten/geladenen Spielstand (Diff zur generierten Welt)
    const keys = worldManager.getLoadedChunkKeys();
    let batch: BlockChangeMessage[] = [];
    let sliceStart = performance.now();
    for (const key of keys) {
      if (multiplayerRoleRef.current !== 'host' || total >= MAX_EDITS) break;
      for (const edit of worldManager.getEditedBlocksOfChunk(key)) {
        const id = `${edit.x},${edit.y},${edit.z}`;
        if (seen.has(id)) continue;
        seen.add(id);
        batch.push({ type: 'block-change', ...edit });
        total++;
      }
      if (batch.length >= 1000) { send(batch); batch = []; }
      if (performance.now() - sliceStart > 8) {
        await new Promise(resolve => setTimeout(resolve, 0));
        sliceStart = performance.now();
      }
    }
    send(batch);
  }, []);

  const createMultiplayerSession = useCallback(() => {
    if (!accountToken) throw new Error('Bitte anmelden für Multiplayer.');
    return new MultiplayerSession({
    onRoomCreated: code => {
      setMultiplayerCode(code);
      setMultiplayerStatus('Web-Welt bereit. Teile diesen Code mit deinen Mitspielern.');
    },
    onJoined: () => setMultiplayerStatus('Verbunden. Warte auf die Welt des Hosts …'),
    onPeerConnected: peerId => {
      setMultiplayerStatus('Verbindung hergestellt.');
      if (multiplayerRoleRef.current !== 'host') return;

      const settings = sessionSettingsRef.current;
      multiplayerSessionRef.current?.sendToPlayer(peerId, {
        type: 'world-init',
        seed: worldManager.getWorldSeed(),
        worldType: worldManager.worldType,
        mode: settings.mode,
        modeLocked: settings.modeLocked,
        worldBorderEnabled: settings.worldBorderEnabled,
        viewDistance: settings.viewDistance,
        fogEnabled: settings.fogEnabled,
        spawn: {
          x: playerPosRef.current.x,
          y: playerPosRef.current.y,
          z: playerPosRef.current.z,
        },
      });
      void sendWorldEditsToPeer(peerId);
      multiplayerSessionRef.current?.sendToPlayer(peerId, {
        type: 'mob-state',
        mobs: createMobSnapshot(),
      });
    },
    onPeerDisconnected: peerId => {
      setRemotePlayers(previous => multiplayerRoleRef.current === 'guest'
        ? []
        : previous.filter(player => player.playerId !== peerId));
    },
    onPlayersChanged: players => {
      onlinePlayersRef.current = players;
      setOnlinePlayers(players);
    },
    onData: (peerId, message) => handleMultiplayerData(peerId, message),
    onError: message => {
      setMultiplayerStatus(message);
      if (multiplayerRoleRef.current === 'guest' && awaitingHostWorldRef.current) {
        awaitingHostWorldRef.current = false;
        setAwaitingHostWorld(false);
        multiplayerSessionRef.current?.close();
        multiplayerSessionRef.current = null;
        multiplayerRoleRef.current = null;
        setMultiplayerRole(null);
        setWorldLoading(false);
        setMenuScreen('multiplayer');
      }
    },
    onRoomClosed: reason => {
      const wasWaitingForWorld = awaitingHostWorldRef.current;
      multiplayerSessionRef.current?.close();
      multiplayerSessionRef.current = null;
      multiplayerRoleRef.current = null;
      setMultiplayerRole(null);
      setMultiplayerCode('');
      setRemotePlayers([]);
      onlinePlayersRef.current = [];
      setOnlinePlayers([]);
      setPlayersMenuOpen(false);
      awaitingHostWorldRef.current = false;
      setAwaitingHostWorld(false);
      setMultiplayerStatus(reason);
      if (wasWaitingForWorld) {
        setWorldLoading(false);
        setMenuScreen('multiplayer');
      }
    },
    }, { token: accountToken, username: account?.username ?? '' });
  }, [accountToken, account?.username, handleMultiplayerData]);

  // ── Welten im Browser speichern ──────────────────────────────────────────
  const refreshWorlds = useCallback(async () => {
    try {
      const list = await listWorlds();
      setWorlds(list);
      setWorldListState('ready');
      setSelectedWorldId(previous => (previous && list.some(world => world.id === previous) ? previous : list[0]?.id ?? null));
    } catch {
      setWorlds([]);
      setWorldListState('unavailable');
    }
  }, []);

  useEffect(() => { void refreshWorlds(); }, [refreshWorlds]);

  const buildGameState = useCallback((): WorldArchiveGameState => {
    const ui = uiStateRef.current;
    const session = sessionSettingsRef.current;
    const serverWorld = multiplayerRoleRef.current ? null : localSessionRef.current?.server.exportWorldState() ?? null;
    return {
      mode: ui.mode,
      modeLocked: session.modeLocked,
      health: ui.health,
      hunger: ui.hunger,
      saturation: ui.saturation,
      hotbar: [...ui.hotbar],
      selectedSlot: ui.selectedSlot,
      counts: { ...countsRef.current },
      inventorySlots: ui.inventorySlots.map(stack => stack ? { ...stack } : null),
      armorSlots: ui.armorSlots.map(stack => stack ? { ...stack } : null) as ArmorSlots,
      offhandSlot: ui.offhandSlot ? { ...ui.offhandSlot } : null,
      position: { x: playerPosRef.current.x, y: playerPosRef.current.y, z: playerPosRef.current.z },
      viewDistance: session.viewDistance,
      fogEnabled: session.fogEnabled,
      worldBorderEnabled: session.worldBorderEnabled,
      chests: (serverWorld?.chests ?? [...chestsRef.current.entries()]).map(([key, contents]) => [key, contents.map(s => (s ? { type: s.type, count: s.count } : null))]),
      furnaces: (serverWorld?.furnaces ?? [...furnacesRef.current.entries()]).map(([key, contents]) => [key, { ...contents }]),
    };
  }, []);

  // Speichert Spielstand und alle neuen/veränderten Chunks. Mehrere Aufrufe laufen nacheinander.
  const saveCurrentWorld = useCallback((showStatus: boolean): Promise<void> => {
    const worldId = currentWorldIdRef.current;
    if (!worldId || multiplayerRoleRef.current === 'guest') return Promise.resolve();
    const sessionToken = worldSessionRef.current;
    const game = buildGameState();

    const task = async (): Promise<void> => {
      if (worldSessionRef.current !== sessionToken) return;
      if (showStatus) { setSaveState('saving'); setSaveMessage(''); }
      let patch: Partial<Omit<SavedWorldMeta, 'id'>> | undefined = { game, mode: game.mode, lastPlayedAt: Date.now() };
      try {
        for (;;) {
          if (worldSessionRef.current !== sessionToken) return;
          const batch = worldManager.takeUnsavedChunks(24);
          try {
            await saveWorldChunks(worldId, batch, patch);
          } catch (error) {
            worldManager.requeueUnsavedChunks(batch.map(chunk => chunk.key));
            throw error;
          }
          patch = undefined;
          if (!worldManager.hasUnsavedChunks()) break;
          await new Promise<void>(resolve => window.setTimeout(resolve, 0));
        }
        if (showStatus) {
          setSaveState('saved');
          window.clearTimeout(saveFlashRef.current);
          saveFlashRef.current = window.setTimeout(() => setSaveState('idle'), 1800);
        } else {
          setSaveState(previous => (previous === 'error' ? 'idle' : previous));
        }
      } catch (error) {
        setSaveState('error');
        setSaveMessage(error instanceof Error ? error.message : 'Speichern fehlgeschlagen.');
      }
    };
    saveChainRef.current = saveChainRef.current.then(task, task);
    return saveChainRef.current;
  }, [buildGameState]);

  // Autospeichern: kurz nach dem Start, danach alle 30 Sekunden und beim Verlassen der Seite
  useEffect(() => {
    if (!started) return;
    const firstSave = window.setTimeout(() => { void saveCurrentWorld(false); }, 4000);
    const interval = window.setInterval(() => { void saveCurrentWorld(false); }, 30_000);
    const onVisibility = () => { if (document.visibilityState === 'hidden') void saveCurrentWorld(false); };
    const onPageHide = () => { void saveCurrentWorld(false); };
    document.addEventListener('visibilitychange', onVisibility);
    window.addEventListener('pagehide', onPageHide);
    return () => {
      window.clearTimeout(firstSave);
      window.clearInterval(interval);
      document.removeEventListener('visibilitychange', onVisibility);
      window.removeEventListener('pagehide', onPageHide);
    };
  }, [started, saveCurrentWorld]);

  const handlePauseGame = useCallback(() => {
    void saveCurrentWorld(false);
    setGamePaused(true);
    setChatOpen(false);
    setPlayersMenuOpen(false);
    setOptionsOpen(false);
    setInventoryOpen(false);
    setOpenChest(null);
    setOpenCraftingTable(null);
    setOpenFurnace(null);
    touchRef.current = createTouchState();
    breakingRef.current.active = false;
    document.exitPointerLock?.();
  }, [saveCurrentWorld]);

  const handleResumeGame = useCallback(() => {
    setGamePaused(false);
    setOptionsOpen(false);
  }, []);

  const handleInventoryToggle = useCallback(() => {
    const opening = !inventoryOpen;
    if (opening && serverActive()) {
      // Der Server öffnet das Fenster und meldet es mit 'window-open'
      document.exitPointerLock?.();
      localSessionRef.current?.client.openInventory();
      return;
    }
    if (opening) document.exitPointerLock?.();
    else if (!supportsTouchControls && started && !gamePaused) {
      document.querySelector<HTMLCanvasElement>('.game-shell canvas')?.requestPointerLock?.();
    }
    setInventoryOpen(opening);
  }, [inventoryOpen, supportsTouchControls, started, gamePaused, serverActive]);

  const handleInventoryClose = useCallback(() => {
    if (!inventoryOpen) return;
    setInventoryOpen(false);
    if (!supportsTouchControls && started && !gamePaused && !dead) {
      document.querySelector<HTMLCanvasElement>('.game-shell canvas')?.requestPointerLock?.();
    }
  }, [inventoryOpen, supportsTouchControls, started, gamePaused, dead]);

  const handleReturnToTitle = useCallback(() => {
    void saveCurrentWorld(false).then(() => refreshWorlds());
    currentWorldIdRef.current = null;
    setCurrentWorldName(null);
    setSaveState('idle');
    multiplayerSessionRef.current?.close();
    multiplayerSessionRef.current = null;
    multiplayerRoleRef.current = null;
    awaitingHostWorldRef.current = false;
    setAwaitingHostWorld(false);
    blockHistoryRef.current.clear();
    setMultiplayerRole(null);
    setMultiplayerCode('');
    setRemotePlayers([]);
    onlinePlayersRef.current = [];
    setOnlinePlayers([]);
    setPlayersMenuOpen(false);
    setMenuScreen('title');
    setMultiplayerStatus('');
    setGamePaused(false);
    setChatOpen(false);
    setStarted(false);
    setDead(false);
    setOptionsOpen(false);
    setInventoryOpen(false);
    setOpenChest(null);
    setOpenCraftingTable(null);
    setOpenFurnace(null);
    touchRef.current = createTouchState();
    breakingRef.current.active = false;
    document.exitPointerLock?.();
  }, [saveCurrentWorld, refreshWorlds]);

  useEffect(() => {
    if (chatOpen || playersMenuOpen) document.exitPointerLock?.();
  }, [chatOpen, playersMenuOpen]);

  useEffect(() => { if (!started) resetTnt(); }, [started]);

  // /kill ohne Server (Einzelspieler)
  useEffect(() => {
    const kill = () => { setDeathCause('/kill'); setDead(true); setInventoryOpen(false); };
    window.addEventListener('tipecraft-self-kill', kill);
    return () => window.removeEventListener('tipecraft-self-kill', kill);
  }, []);

  // Death detection
  useEffect(() => {
    if (uiState.mode === 'SURVIVAL' && uiState.health <= 0 && !dead && started) {
      setDead(true);
      setInventoryOpen(false);
      setOpenChest(null);
      setOpenCraftingTable(null);
    }
  }, [uiState.health, uiState.mode, dead, started]);

  // Keyboard shortcuts
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (!started || dead) return;
      if (e.code === 'Tab') {
        e.preventDefault();
        if (e.repeat) return;
        if (gamePaused) handleResumeGame();
        else handlePauseGame();
        return;
      }
      if (gamePaused) return;

      // Don't intercept T (chat uses it) or when typing in an input
      const target = e.target as HTMLElement;
      const isTyping = target.tagName === 'INPUT' || target.tagName === 'TEXTAREA';
      if (isTyping) return;
      if (e.code === 'KeyE') {
        e.preventDefault();
        if (e.repeat) return;
        if (openCraftingTable) setOpenCraftingTable(null);
        else if (openChest) setOpenChest(null);
        else if (openFurnace) setOpenFurnace(null);
        else handleInventoryToggle();
      }
      if (e.code === 'Escape') { handleInventoryClose(); setOpenChest(null); setOpenCraftingTable(null); setOpenFurnace(null); }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [started, dead, gamePaused, openCraftingTable, openChest, openFurnace, handleInventoryToggle, handleInventoryClose, handlePauseGame, handleResumeGame]);

  const handleStateChange = useCallback((s: {
    health: number; hunger: number; saturation: number;
    hotbar: BlockType[]; selectedSlot: number;
    armorSlots: ArmorSlots;
    pos: THREE.Vector3;
    yaw: number;
    pitch: number;
    swing: number;
    held: number;
  }) => {
    playerPosRef.current.copy(s.pos);
    const serverClient = serverActive() ? localSessionRef.current!.client : null;
    if (serverClient) {
      serverClient.sendPose(s.pos.x, s.pos.y, s.pos.z, s.yaw, s.pitch);
      if (serverSelectedRef.current !== s.selectedSlot) {
        serverSelectedRef.current = s.selectedSlot;
        serverClient.selectSlot(s.selectedSlot);
      }
    }
    // Block-Änderungen auch auf neu nachgeladene Chunks beim Herumlaufen anwenden
    applyPendingBlockHistory();
    const session = multiplayerSessionRef.current;
    if (session && multiplayerRoleRef.current) {
      const message: PlayerStateMessage = {
        type: 'player-state',
        playerId: session.localPlayerId,
        x: s.pos.x,
        y: s.pos.y,
        z: s.pos.z,
        yaw: s.yaw,
        mode: uiStateRef.current.mode,
        armor: s.armorSlots.map(stack => stack?.type ?? null),
        pitch: s.pitch,
        swing: s.swing,
        held: s.held,
      };
      session.sendToAll(message);
    }
    // Koordinaten gehen an die Anzeige-Komponente, nicht an den Game-State (spart Neu-Rendern der ganzen Oberfläche)
    setPlayerBlockPos(s.pos.x, s.pos.y, s.pos.z);
    // Game rendert nur neu, wenn sich etwas Sichtbares ändert (statt 10-mal pro Sekunde)
    const hunger = Math.round(s.hunger * 10) / 10;
    const saturation = Math.round(s.saturation * 10) / 10;
    setUiState(prev => {
      if (
        prev.health === s.health && prev.hunger === hunger && prev.saturation === saturation &&
        prev.selectedSlot === s.selectedSlot && sameHotbar(prev.hotbar, s.hotbar)
      ) return prev;
      return {
        ...prev, health: s.health, hunger, saturation,
        hotbar: [...s.hotbar], selectedSlot: s.selectedSlot,
        inventorySlots: prev.mode === 'SURVIVAL'
          ? reconcileInventoryCounts(prev.inventorySlots, countsRef.current)
          : prev.inventorySlots,
      };
    });
  }, [applyPendingBlockHistory, serverActive]);

  const handleWorldBlockChange = useCallback((x: number, y: number, z: number, blockType: BlockType) => {
    // Selbst platzierte Truhen sind leer, abgebaute verlieren ihren Eintrag
    const chestKey = `${x},${y},${z}`;
    if (blockType === BlockType.CHEST) chestsRef.current.set(chestKey, Array<InventorySlot>(CHEST_SLOTS).fill(null));
    else chestsRef.current.delete(chestKey);
    if (!multiplayerRoleRef.current) return;
    const change: BlockChangeMessage = { type: 'block-change', x, y, z, blockType };
    blockHistoryRef.current.set(`${x},${y},${z}`, change);
    multiplayerSessionRef.current?.sendToAll(change);
  }, []);

  const handleMobDamage = useCallback((amount: number) => {
    if (uiState.mode !== 'SURVIVAL' || dead || !started) return;
    pendingMobDamageRef.current += amount;
  }, [uiState.mode, dead, started]);

  const handleDamageTaken = useCallback((cause: string) => {
    setDeathCause(cause);
  }, []);

  const handleConsumeFood = useCallback((type: BlockType): boolean => {
    const remaining = countsRef.current[type] ?? 0;
    if (remaining <= 0) return false;
    if (serverActive()) {
      // Der Server zieht das Item ab und meldet das neue Inventar
      localSessionRef.current!.client.consume(type);
      return true;
    }
    countsRef.current = { ...countsRef.current, [type]: remaining - 1 };
    setUiState(previous => {
      const hotbar = [...previous.hotbar];
      if (remaining === 1) {
        for (let index = 0; index < hotbar.length; index++) {
          if (hotbar[index] === type) hotbar[index] = BlockType.AIR;
        }
      }
      return updateInventoryState({ ...previous, hotbar }, { ...countsRef.current });
    });
    return true;
  }, [serverActive]);

  const handlePlayerAttackRequest = useCallback((targetPlayerId: string, damage = 4, ranged = false) => {
    const session = multiplayerSessionRef.current;
    if (!session) return;
    if (multiplayerRoleRef.current === 'host') {
      handlePlayerAttack(session.localPlayerId, targetPlayerId, damage, ranged);
    } else if (multiplayerRoleRef.current === 'guest') {
      const attack: PlayerAttackMessage = { type: 'player-attack', targetPlayerId, damage, ranged };
      session.sendToAll(attack);
      window.dispatchEvent(new CustomEvent('tipecraft-player-hit', { detail: { playerId: targetPlayerId } }));
    }
  }, [handlePlayerAttack, multiplayerCode]);

  const handleSetMode = useCallback((m: 'CREATIVE' | 'SURVIVAL') => {
    if (survivalRulesLocked) return;
    const inventory = initialInventory(m);
    countsRef.current = inventory.counts;
    pushServerState(m, inventory.slots, createEmptyArmor(), null, uiStateRef.current.selectedSlot);
    setDrops([]);
    setUiState(prev => ({
      ...prev, mode: m,
      hotbar: inventory.hotbar,
      counts: inventory.counts,
      inventorySlots: inventory.slots,
      armorSlots: createEmptyArmor(),
      offhandSlot: null,
    }));
  }, [survivalRulesLocked, pushServerState]);

  const handleWorldLoadProgress = useCallback((loadedChunks: number, totalChunks: number) => {
    if (awaitingHostWorldRef.current) return;
    applyPendingBlockHistory();
    const progress = Math.floor((loadedChunks / totalChunks) * 100);
    setWorldLoadProgress(previous => Math.max(previous, progress));
  }, [applyPendingBlockHistory]);

  const handleWorldReady = useCallback(() => {
    if (awaitingHostWorldRef.current) return;
    applyPendingBlockHistory();
    setWorldLoadProgress(100);
    setWorldLoading(false);
    setStarted(true);
  }, [applyPendingBlockHistory]);

  // ── Welten starten, laden, importieren, exportieren ──────────────────────
  const applyFreshWorld = useCallback((worldType: WorldType, seed: number, mode: 'CREATIVE' | 'SURVIVAL') => {
    const modeLocked = mode === 'SURVIVAL';
    sessionSettingsRef.current = { ...sessionSettingsRef.current, mode, modeLocked };
    setSurvivalRulesLocked(modeLocked);
    worldSessionRef.current += 1;
    worldManager.resetWorld(worldType, seed);
    blockHistoryRef.current.clear();
    setWorldRevision(revision => revision + 1);
    playerChunkRef.current = { x: 0, z: 0 };
    breakingRef.current.active = false;
    const inventory = initialInventory(mode);
    countsRef.current = inventory.counts;
    pendingMobDamageRef.current = 0;
    pendingKnockbackRef.current.set(0, 0, 0);
    chestsRef.current.clear();
    furnacesRef.current.clear();
    pushServerState(mode, inventory.slots, createEmptyArmor(), null, 0, { chests: [], furnaces: [] });
    nextDropIdRef.current = 1;
    setDrops([]);
    setDead(false);
    setDeathCause('Unbekannt');
    setGamePaused(false);
    setOptionsOpen(false);
    setWorldLoadProgress(1);
    setWorldLoading(true);
    setUiState(prev => ({
      ...prev,
      health: 20,
      hunger: 20,
      saturation: 5,
      mode,
      hotbar: inventory.hotbar,
      selectedSlot: 0,
      counts: inventory.counts,
      inventorySlots: inventory.slots,
      armorSlots: createEmptyArmor(),
      offhandSlot: null,
    }));
  }, [pushServerState]);

  const enterLoadedWorld = useCallback((
    worldType: WorldType,
    seed: number,
    chunks: WorldChunkSnapshot[],
    game: WorldArchiveGameState,
    saved: { id: string; name: string } | null,
  ) => {
    const modeLocked = game.modeLocked ?? (game.mode === 'SURVIVAL');
    worldSessionRef.current += 1;
    worldManager.restore({ worldType, seed, chunks });
    blockHistoryRef.current.clear();
    currentWorldIdRef.current = saved?.id ?? null;
    setCurrentWorldName(saved?.name ?? null);
    setSaveState(saved ? 'idle' : 'unavailable');
    sessionSettingsRef.current = { ...sessionSettingsRef.current, mode: game.mode, modeLocked, worldBorderEnabled: game.worldBorderEnabled };
    setSurvivalRulesLocked(modeLocked);
    setWorldBorderEnabled(game.worldBorderEnabled);
    countsRef.current = { ...game.counts };
    chestsRef.current = new Map(game.chests.map(([key, contents]) => [
      key,
      Array.from({ length: CHEST_SLOTS }, (_, i): InventorySlot => {
        const item = contents[i];
        if (typeof item === 'number') return item > 0 ? { type: item as BlockType, count: 1 } : null;
        return item ? { type: item.type as BlockType, count: item.count } : null;
      }),
    ]));
    furnacesRef.current = new Map(game.furnaces.map(([key, contents]) => [key, { ...contents }]));
    pushServerState(
      game.mode,
      game.inventorySlots
        ? game.inventorySlots.map(stack => stack ? { ...stack } : null)
        : createInventoryFromLegacy(game.hotbar, game.counts, game.mode),
      game.armorSlots ? game.armorSlots.map(stack => stack ? { ...stack } : null) : createEmptyArmor(),
      game.offhandSlot ? { ...game.offhandSlot } : null,
      game.selectedSlot,
      { chests: [...chestsRef.current.entries()], furnaces: [...furnacesRef.current.entries()] },
    );
    playerPosRef.current.set(game.position.x, game.position.y, game.position.z);
    tpRef.current = { ...game.position };
    playerChunkRef.current = {
      x: Math.floor(game.position.x / CHUNK_SIZE),
      z: Math.floor(game.position.z / CHUNK_SIZE),
    };
    breakingRef.current.active = false;
    pendingMobDamageRef.current = 0;
    pendingKnockbackRef.current.set(0, 0, 0);
    nextDropIdRef.current = 1;
    setDrops([]);
    setDead(false);
    setDeathCause('Unbekannt');
    setGamePaused(false);
    setOptionsOpen(false);
    setArchiveMessage('');
    setUiState({
      health: game.health,
      hunger: game.hunger,
      saturation: game.saturation ?? 5,
      hotbar: game.hotbar as BlockType[],
      selectedSlot: game.selectedSlot,
      pos: { ...game.position },
      mode: game.mode,
      counts: { ...game.counts },
      inventorySlots: game.inventorySlots
        ? game.inventorySlots.map(stack => stack ? { ...stack } : null)
        : createInventoryFromLegacy(game.hotbar, game.counts, game.mode),
      armorSlots: game.armorSlots
        ? game.armorSlots.map(stack => stack ? { ...stack } : null) as ArmorSlots
        : createEmptyArmor(),
      offhandSlot: game.offhandSlot ? { ...game.offhandSlot } : null,
    });
    setWorldLoadProgress(1);
    setStarted(false);
    setWorldLoading(true);
    setWorldRevision(revision => revision + 1);
  }, [pushServerState]);

  const startNewWorld = useCallback(async (options: CreateWorldOptions): Promise<void> => {
    await saveChainRef.current;
    const modeLocked = options.mode === 'SURVIVAL';
    const seed = parseSeedInput(options.seedText) ?? ((Math.random() * 0x100000000) >>> 0);
    let meta: SavedWorldMeta | null = null;
    try {
      meta = await createWorld({ name: options.name, worldType: options.worldType, seed, mode: options.mode, modeLocked });
    } catch (error) {
      setWorldMessage(`${error instanceof Error ? error.message : 'Speichern nicht möglich.'} Die Welt wird nur für diese Sitzung erstellt.`);
    }
    currentWorldIdRef.current = meta?.id ?? null;
    setCurrentWorldName(meta?.name ?? null);
    setSaveState(meta ? 'idle' : 'unavailable');
    applyFreshWorld(options.worldType, seed, options.mode);
    void refreshWorlds();
  }, [applyFreshWorld, refreshWorlds]);

  const playSavedWorld = useCallback(async (id: string): Promise<void> => {
    await saveChainRef.current;
    setWorldMessage('');
    setWorldLoadProgress(1);
    setWorldLoading(true);
    setStarted(false);
    const meta = await getWorld(id);
    if (!meta) throw new Error('Diese Welt wurde nicht gefunden. Sie wurde vielleicht in einem anderen Tab gelöscht.');
    const chunks = await loadWorldChunks(id, (done, total) => {
      setWorldLoadProgress(previous => Math.max(previous, Math.min(30, Math.floor((done / Math.max(1, total)) * 30))));
    });
    void updateWorldMeta(id, { lastPlayedAt: Date.now() }).catch(() => undefined);
    if (!meta.game) {
      // Welt wurde angelegt, aber noch nie gespeichert: wie eine neue Welt starten
      currentWorldIdRef.current = meta.id;
      setCurrentWorldName(meta.name);
      setSaveState('idle');
      applyFreshWorld(meta.worldType, meta.seed, meta.mode);
      return;
    }
    enterLoadedWorld(meta.worldType, meta.seed, chunks, meta.game, { id: meta.id, name: meta.name });
  }, [applyFreshWorld, enterLoadedWorld]);

  const handlePlayWorld = useCallback(async (id: string) => {
    try {
      await playSavedWorld(id);
    } catch (error) {
      setWorldLoading(false);
      setStarted(false);
      setWorldMessage(error instanceof Error ? error.message : 'Die Welt konnte nicht geladen werden.');
      setMenuScreen('worlds');
      void refreshWorlds();
    }
  }, [playSavedWorld, refreshWorlds]);

  const handleRenameWorld = useCallback(async (id: string, name: string) => {
    try {
      await renameWorld(id, name);
      setWorldMessage('');
    } catch (error) {
      setWorldMessage(error instanceof Error ? error.message : 'Umbenennen fehlgeschlagen.');
    }
    void refreshWorlds();
  }, [refreshWorlds]);

  const handleDeleteWorld = useCallback(async (id: string) => {
    try {
      await deleteWorld(id);
      setWorldMessage('Welt gelöscht.');
    } catch (error) {
      setWorldMessage(error instanceof Error ? error.message : 'Löschen fehlgeschlagen.');
    }
    void refreshWorlds();
  }, [refreshWorlds]);

  const handleExportCurrentWorld = useCallback(async () => {
    setExporting(true);
    setArchiveMessage('');
    try {
      const bytes = await createWorldArchiveAsync(worldManager.snapshot(), buildGameState());
      downloadWorldFile(bytes, currentWorldName ?? 'welt');
      setArchiveMessage('Weltdatei wurde heruntergeladen.');
    } catch (error) {
      setArchiveMessage(error instanceof Error ? error.message : 'Welt konnte nicht exportiert werden.');
    } finally {
      setExporting(false);
    }
  }, [buildGameState, currentWorldName]);

  const handleExportSavedWorld = useCallback(async (id: string) => {
    setWorldMessage('Weltdatei wird erstellt …');
    try {
      const meta = await getWorld(id);
      if (!meta) throw new Error('Diese Welt wurde nicht gefunden.');
      const chunks = await loadWorldChunks(id);
      const game = meta.game ?? defaultGameState(meta.mode, meta.modeLocked);
      const bytes = await createWorldArchiveAsync({ worldType: meta.worldType, seed: meta.seed, chunks }, game);
      downloadWorldFile(bytes, meta.name);
      setWorldMessage(`„${meta.name}“ wurde als Datei heruntergeladen.`);
    } catch (error) {
      setWorldMessage(error instanceof Error ? error.message : 'Welt konnte nicht exportiert werden.');
    }
  }, []);

  const handleImportFile = useCallback(async (file: File) => {
    const lowerName = file.name.toLowerCase();
    if (!lowerName.endsWith('.tipeworld') && !lowerName.endsWith('.tipworld')) {
      setWorldMessage('Bitte eine .tipeworld-Weltdatei auswählen.');
      return;
    }
    setWorldMessage('Weltdatei wird gelesen …');
    try {
      const archive: WorldArchive = readWorldArchive(new Uint8Array(await file.arrayBuffer()));
      const name = file.name.replace(/\.(tipeworld|tipworld)$/i, '');
      if (worldListState === 'unavailable') {
        // Ohne Browser-Speicher: Welt direkt spielen (wird nicht gespeichert)
        enterLoadedWorld(archive.snapshot.worldType, archive.snapshot.seed, archive.snapshot.chunks, archive.game, null);
        setWorldMessage('');
        return;
      }
      const meta = await storeWorldFromArchive(archive, name);
      await refreshWorlds();
      setSelectedWorldId(meta.id);
      setWorldMessage(`„${meta.name}“ wurde importiert.`);
    } catch (error) {
      setWorldMessage(error instanceof Error ? error.message : 'Diese Weltdatei kann nicht importiert werden.');
    }
  }, [enterLoadedWorld, refreshWorlds, worldListState]);

  const hostWorldWith = useCallback(async (start: () => Promise<void>) => {
    if (!accountToken) {
      setMultiplayerStatus('Bitte anmelden für Multiplayer.');
      setMenuScreen('title');
      return;
    }
    setMultiplayerStatus('Erstelle Web-Welt …');
    setMultiplayerCode('');
    setRemotePlayers([]);
    blockHistoryRef.current.clear();
    multiplayerRoleRef.current = 'host';
    setMultiplayerRole('host');

    const session = createMultiplayerSession();
    multiplayerSessionRef.current?.close();
    multiplayerSessionRef.current = session;
    try {
      await session.createRoom();
      await start();
    } catch (error) {
      session.close();
      multiplayerSessionRef.current = null;
      multiplayerRoleRef.current = null;
      setMultiplayerRole(null);
      setWorldLoading(false);
      setMultiplayerStatus(error instanceof Error ? error.message : 'Web-Welt konnte nicht gestartet werden.');
    }
  }, [accountToken, createMultiplayerSession]);

  const handleHostSavedWorld = useCallback((id: string) => {
    void hostWorldWith(() => playSavedWorld(id));
  }, [hostWorldWith, playSavedWorld]);

  const handleCreateWorldFromMenu = useCallback((options: CreateWorldOptions, host: boolean) => {
    if (host) void hostWorldWith(() => startNewWorld(options));
    else void startNewWorld(options);
  }, [hostWorldWith, startNewWorld]);

  const handleViewDistanceChange = useCallback((value: number) => {
    setViewDistance(value);
    updateSettings({ viewDistance: value });
  }, []);
  const handleFogEnabledChange = useCallback((enabled: boolean) => {
    setFogEnabled(enabled);
    updateSettings({ fogEnabled: enabled });
  }, []);
  const handleWorldBorderEnabledChange = useCallback((enabled: boolean) => {
    setWorldBorderEnabled(enabled);
    updateSettings({ worldBorderEnabled: enabled });
  }, []);

   const handleJoinWebWorld = useCallback(async (directCode?: string) => {
    if (!accountToken) {
      setMultiplayerStatus('Bitte anmelden für Multiplayer.');
      setMenuScreen('title');
      return;
    }
    const code = (directCode ?? joiningCode).trim();
    if (!/^\d{6}$/.test(code)) {
      setMultiplayerStatus('Bitte gib einen sechsstelligen Code ein.');
      return;
    }

    setMultiplayerStatus('Verbinde mit der Web-Welt …');
    setMultiplayerCode(code);
    setMultiplayerRole('guest');
    multiplayerRoleRef.current = 'guest';
    awaitingHostWorldRef.current = true;
    setAwaitingHostWorld(true);
    setWorldLoadProgress(1);
    setWorldLoading(true);
    setStarted(false);
    setRemotePlayers([]);

    const session = createMultiplayerSession();
    multiplayerSessionRef.current?.close();
    multiplayerSessionRef.current = session;
    try {
      await session.joinRoom(code);
    } catch (error) {
      session.close();
      multiplayerSessionRef.current = null;
      multiplayerRoleRef.current = null;
      awaitingHostWorldRef.current = false;
      setAwaitingHostWorld(false);
      setMultiplayerRole(null);
      setWorldLoading(false);
      setMultiplayerStatus(error instanceof Error ? error.message : 'Beitritt zur Web-Welt fehlgeschlagen.');
      setMenuScreen('multiplayer');
    }
  }, [accountToken, createMultiplayerSession, joiningCode]);

  const canPlace    = useCallback((type: BlockType) => (countsRef.current[type] || 0) > 0, []);

  const onBlockBreak = useCallback((type: BlockType, position: THREE.Vector3) => {
    if (type === BlockType.AIR) return;
    setDrops(prev => [...prev, {
      id: nextDropIdRef.current++,
      type,
      position: { x: position.x, y: position.y, z: position.z },
    }]);
  }, []);

  const onMobDrop = useCallback((type: BlockType, position: THREE.Vector3, count: number) => {
    if (serverActive()) {
      // Mobs laufen noch im Client; der Server erzeugt die Beute-Items
      localSessionRef.current!.client.mobLoot(type, count, position);
      return;
    }
    for (let index = 0; index < count; index++) {
      onBlockBreak(type, position.clone().add(new THREE.Vector3((index % 2) * 0.18, 0, Math.floor(index / 2) * 0.18)));
    }
  }, [onBlockBreak, serverActive]);

  const handleMobAttackRequest = useCallback((
    mobId: number,
    damage: number,
    direction: [number, number, number],
    ranged = false,
  ) => {
    const session = multiplayerSessionRef.current;
    if (multiplayerRoleRef.current === 'guest' && session && !session.isServerDedicated()) {
      const attack: MobAttackMessage = { type: 'mob-attack', mobId, damage, direction, ranged };
      session.sendToAll(attack);
      return;
    }
    damageMob(mobId, damage, direction);
  }, []);

  const handleFireArrow = useCallback((
    origin: THREE.Vector3,
    direction: THREE.Vector3,
    power: number,
  ) => {
    const session = multiplayerSessionRef.current;
    setArrowShots(previous => [...previous, {
      id: nextArrowIdRef.current++,
      origin: [origin.x, origin.y, origin.z],
      direction: [direction.x, direction.y, direction.z],
      power,
      ownerId: session?.localPlayerId ?? 'local',
    }]);
  }, []);

  const handleArrowExpire = useCallback((id: number) => {
    setArrowShots(previous => previous.filter(shot => shot.id !== id));
  }, []);

  const onCollectDrop = useCallback((drop: DroppedItem): boolean => {
    if (serverActive()) {
      // Der Server prüft Abstand und Platz; das Item verschwindet erst auf seine Meldung
      const now = performance.now();
      if (now - (pendingPickupRef.current.get(drop.id) ?? 0) > 350) {
        pendingPickupRef.current.set(drop.id, now);
        localSessionRef.current!.client.pickup(drop.id);
      }
      return false;
    }
    const previous = uiStateRef.current;
    const amount = drop.count ?? 1;
    const added = addItems(previous.inventorySlots, drop.type, amount);
    if (added.remainder >= amount) return false; // Inventar voll
    if (added.remainder > 0) {
      // teilweise aufgenommen: Rest bleibt liegen
      setDrops(prev => prev.map(item => item.id === drop.id ? { ...item, count: added.remainder } : item));
      drop.count = added.remainder;
    } else {
      setDrops(prev => prev.filter(item => item.id !== drop.id));
    }
    countsRef.current = countInventory(added.slots);
    const next = {
      ...previous,
      inventorySlots: added.slots,
      hotbar: added.slots.slice(0, 9).map(stack => stack?.type ?? BlockType.AIR),
      counts: { ...countsRef.current },
    };
    uiStateRef.current = next;
    setUiState(next);
    return added.remainder === 0;
  }, [serverActive]);

  const onExpireDrop = useCallback((drop: DroppedItem) => {
    setDrops(prev => prev.filter(item => item.id !== drop.id));
  }, []);

  /** Q: 1 Item werfen, Strg+Q: ganzen Stack – wie in Minecraft. */
  const handleDropItem = useCallback((
    slotIndex: number,
    whole: boolean,
    origin: THREE.Vector3,
    direction: THREE.Vector3,
  ) => {
    if (serverActive()) {
      localSessionRef.current!.client.dropItem(slotIndex, whole, direction);
      return;
    }
    const previous = uiStateRef.current;
    const stack = previous.inventorySlots[slotIndex];
    if (!stack || previous.mode === undefined) return;
    const amount = whole ? stack.count : 1;
    if (previous.mode === 'SURVIVAL') {
      const slots = [...previous.inventorySlots];
      slots[slotIndex] = stack.count - amount > 0 ? { ...stack, count: stack.count - amount } : null;
      countsRef.current = countInventory(slots);
      const next = {
        ...previous,
        inventorySlots: slots,
        hotbar: slots.slice(0, 9).map(item => item?.type ?? BlockType.AIR),
        counts: { ...countsRef.current },
      };
      uiStateRef.current = next;
      setUiState(next);
    }
    const speed = 4.4;
    setDrops(prev => [...prev, {
      id: nextDropIdRef.current++,
      type: stack.type,
      count: amount,
      position: { x: origin.x, y: origin.y - 0.55, z: origin.z },
      velocity: [direction.x * speed, direction.y * speed + 1.8, direction.z * speed],
      pickupDelay: 1.6,
    }]);
  }, []);

  const onBlockPlace = useCallback((type: BlockType) => {
    if (serverActive()) {
      // Blöcke zieht der Server beim Platzieren selbst ab; hier nur andere Verbrauchsitems (Pfeile)
      localSessionRef.current!.client.consume(type);
      return;
    }
    const newCnt = Math.max(0, (countsRef.current[type] || 0) - 1);
    countsRef.current[type] = newCnt;
    setUiState(prev => {
      const hotbar = [...prev.hotbar];
      if (newCnt === 0) { const i = hotbar.indexOf(type); if (i !== -1) hotbar[i] = BlockType.AIR; }
      return updateInventoryState({ ...prev, hotbar }, { ...countsRef.current });
    });
  }, []);

  const handleSlotSelect = useCallback((i: number) => {
    if (serverActive()) {
      serverSelectedRef.current = i;
      localSessionRef.current!.client.selectSlot(i);
    }
    setUiState(prev => ({ ...prev, selectedSlot: i }));
  }, [serverActive]);

  const handleCraft = useCallback((result: BlockType, count: number, consume: { type: BlockType; count: number }[]) => {
    const previous = uiStateRef.current;
    if (previous.mode === 'SURVIVAL' && !consume.every(ing => (countsRef.current[ing.type] || 0) >= ing.count)) return;
    let slots = [...previous.inventorySlots];
    if (previous.mode === 'SURVIVAL') {
      for (const ingredient of consume) {
        const remaining = removeItems(slots, ingredient.type, ingredient.count);
        if (!remaining) return;
        slots = remaining;
      }
    }
    const added = addItems(slots, result, count);
    if (added.remainder > 0) return;
    slots = added.slots;
    countsRef.current = countInventory(slots);
    const next = {
      ...previous,
      inventorySlots: slots,
      hotbar: slots.slice(0, 9).map(stack => stack?.type ?? BlockType.AIR),
      counts: { ...countsRef.current },
    };
    uiStateRef.current = next;
    setUiState(next);
  }, []);

  const handleInventoryAssign = useCallback((slotIdx: number, _type: BlockType) => {
    setUiState(prev => ({ ...prev, selectedSlot: slotIdx }));
  }, []);

  const handleInventoryChange = useCallback((
    inventorySlots: InventorySlot[],
    armorSlots: ArmorSlots,
    offhandSlot: InventorySlot,
  ) => {
    const counts = countInventory(inventorySlots);
    countsRef.current = counts;
    setUiState(prev => ({
      ...prev,
      inventorySlots,
      armorSlots,
      offhandSlot,
      counts,
      hotbar: inventorySlots.slice(0, 9).map(stack => stack?.type ?? BlockType.AIR),
    }));
  }, []);

  const handleSwapHands = useCallback(() => {
    if (serverActive()) {
      localSessionRef.current!.client.swapHands();
      return;
    }
    setUiState(prev => {
      const slots = [...prev.inventorySlots];
      const mainHand = slots[prev.selectedSlot] ?? null;
      slots[prev.selectedSlot] = prev.offhandSlot;
      return {
        ...prev,
        inventorySlots: slots,
        hotbar: slots.slice(0, 9).map(stack => stack?.type ?? BlockType.AIR),
        offhandSlot: mainHand,
      };
    });
  }, []);

  /** Setzt das Spieler-Inventar (Container-Bildschirme schreiben hier hinein). */
  const applyInventorySlots = useCallback((inventorySlots: InventorySlot[]) => {
    countsRef.current = countInventory(inventorySlots);
    const next = {
      ...uiStateRef.current,
      inventorySlots,
      counts: { ...countsRef.current },
      hotbar: inventorySlots.slice(0, 9).map(s => s?.type ?? BlockType.AIR),
    };
    uiStateRef.current = next;
    setUiState(next);
  }, []);

  const handleChestOpen = useCallback((x: number, y: number, z: number) => {
    document.exitPointerLock?.();
    if (serverActive()) { localSessionRef.current!.client.interact({ x, y, z }); return; }
    const session = multiplayerSessionRef.current;
    const onServer = session?.isServerDedicated() === true;
    if (onServer) {
      // Der Server öffnet die Truhe mit 'chest-state'
      session.sendToAll({ type: 'chest-open', x, y, z });
    } else {
      const key = `${x},${y},${z}`;
      if (!chestsRef.current.has(key)) {
        // Loot nur im Einzelspieler bzw. beim Host; Gäste sehen eine leere Truhe
        const structure = multiplayerRoleRef.current === 'guest' ? null : getStructureChestAt(x, y, z);
        chestsRef.current.set(key, structure
          ? (rollLoot(structure) as InventorySlot[])
          : Array<InventorySlot>(CHEST_SLOTS).fill(null));
      }
      setOpenChest({ x, y, z });
    }
    setInventoryOpen(false);
    setOpenCraftingTable(null);
    setOpenFurnace(null);
  }, []);

  const handleCraftingTableOpen = useCallback((x: number, y: number, z: number) => {
    document.exitPointerLock?.();
    if (serverActive()) { localSessionRef.current!.client.interact({ x, y, z }); return; }
    setOpenCraftingTable({ x, y, z });
    setInventoryOpen(false);
    setOpenChest(null);
    setOpenFurnace(null);
  }, []);

  const handleFurnaceOpen = useCallback((x: number, y: number, z: number) => {
    document.exitPointerLock?.();
    if (serverActive()) { localSessionRef.current!.client.interact({ x, y, z }); return; }
    const key = `${x},${y},${z}`;
    const stored = furnacesRef.current.get(key) ?? createFurnace();
    const { contents, leftovers } = migrateFurnace(stored);
    furnacesRef.current.set(key, catchUpFurnace(contents));
    if (leftovers.length > 0) {
      // alte Spielstände: überschüssige Items zurück ins Inventar
      let slots = uiStateRef.current.inventorySlots;
      for (const item of leftovers) slots = addItems(slots, item.type, item.count).slots;
      countsRef.current = countInventory(slots);
      const next = { ...uiStateRef.current, inventorySlots: slots,
        hotbar: slots.slice(0, 9).map(s => s?.type ?? BlockType.AIR), counts: { ...countsRef.current } };
      uiStateRef.current = next;
      setUiState(next);
    }
    setOpenFurnace({ x, y, z });
    setOpenChest(null);
    setOpenCraftingTable(null);
    setInventoryOpen(false);
  }, []);

  const handleFurnaceChange = useCallback((
    contents: FurnaceContents,
    inventorySlots: InventorySlot[],
  ) => {
    if (!openFurnace) return;
    furnacesRef.current.set(`${openFurnace.x},${openFurnace.y},${openFurnace.z}`, contents);
    countsRef.current = countInventory(inventorySlots);
    const next = {
      ...uiStateRef.current,
      inventorySlots,
      counts: { ...countsRef.current },
      hotbar: inventorySlots.slice(0, 9).map(s => s?.type ?? BlockType.AIR),
    };
    uiStateRef.current = next;
    setUiState(next);
  }, [openFurnace]);

  const handleFurnaceSimulate = useCallback((contents: FurnaceContents) => {
    if (!openFurnace) return;
    furnacesRef.current.set(`${openFurnace.x},${openFurnace.y},${openFurnace.z}`, contents);
  }, [openFurnace]);

  const handleChestChange = useCallback((newContents: InventorySlot[], inventorySlots: InventorySlot[]) => {
    if (!openChest) return;
    chestsRef.current.set(`${openChest.x},${openChest.y},${openChest.z}`, newContents);
    applyInventorySlots(inventorySlots);
    const session = multiplayerSessionRef.current;
    if (session?.isServerDedicated()) {
      session.sendToAll({ type: 'chest-update', ...openChest, slots: newContents });
    }
  }, [openChest]);

  // Sperre auf dem Server freigeben, egal wie die Truhe geschlossen wurde
  useEffect(() => {
    if (!openChest) return;
    return () => {
      const session = multiplayerSessionRef.current;
      if (session?.isServerDedicated()) session.sendToAll({ type: 'chest-close', ...openChest });
    };
  }, [openChest]);

  const handleCraftingTableChange = useCallback((inventorySlots: InventorySlot[]) => {
    applyInventorySlots(inventorySlots);
  }, []);

  const handleRespawn = useCallback(() => {
    document.querySelector<HTMLCanvasElement>('.game-shell canvas')?.requestPointerLock?.();
    setDead(false);
    setRespawnTrigger(t => t + 1);
    setDeathCause('Unbekannt');
    setUiState(prev => ({ ...prev, health: 20, hunger: 20, saturation: 5 }));
    setDrops([]);
  }, []);

  const { mode, hotbar, selectedSlot, health, hunger, counts } = uiState;
  const renderRatio = getRenderPixelRatio(settings);

  const optionsProps = {
    viewDistance,
    onViewDistanceChange: handleViewDistanceChange,
    fogEnabled,
    onFogEnabledChange: handleFogEnabledChange,
    worldBorderEnabled,
    onWorldBorderEnabledChange: handleWorldBorderEnabledChange,
  };


  const chestContents = openChest
    ? (chestsRef.current.get(`${openChest.x},${openChest.y},${openChest.z}`) ?? Array<InventorySlot>(CHEST_SLOTS).fill(null))
    : null;

  return (
    <div
      className="game-shell"
      onContextMenu={e => e.preventDefault()}
      onDragStart={e => e.preventDefault()}
      style={{
        overflow:'hidden', background:'#000', position:'relative',
        userSelect:'none', WebkitUserSelect:'none', WebkitTouchCallout:'none',
      }}
    >
      {ban && (
        <BanScreen
          ban={ban}
          onMainMenu={() => {
            setBan(null);
            setStarted(false);
            setWorldLoading(false);
            setGamePaused(false);
            setMenuScreen('title');
          }}
        />
      )}

      <StartupSplash />

      {/* ── Startmenü (Titel, Weltliste, Optionen …) ─────────── */}
      {(!started || worldLoading) && (
        <StartMenu
          screen={menuScreen}
          onScreenChange={setMenuScreen}
          loading={worldLoading}
          loadingTitle={multiplayerRole === 'guest' ? 'WEB-WELT WIRD GELADEN' : 'WELT WIRD GELADEN'}
          loadingText={multiplayerRole === 'guest' ? multiplayerStatus || 'Verbinde mit dem Host …' : 'Deine Welt wird vorbereitet …'}
          loadProgress={worldLoadProgress}
          worlds={worlds}
          worldListState={worldListState}
          selectedWorldId={selectedWorldId}
          onSelectWorld={setSelectedWorldId}
          onPlayWorld={id => { void handlePlayWorld(id); }}
          onHostWorld={handleHostSavedWorld}
          onCreateWorld={handleCreateWorldFromMenu}
          onRenameWorld={(id, name) => { void handleRenameWorld(id, name); }}
          onDeleteWorld={id => { void handleDeleteWorld(id); }}
          onExportWorld={id => { void handleExportSavedWorld(id); }}
          onImportFile={file => { void handleImportFile(file); }}
          worldMessage={worldMessage}
          joiningCode={joiningCode}
          onJoiningCodeChange={setJoiningCode}
          onJoin={code => { void handleJoinWebWorld(code); }}
          multiplayerStatus={multiplayerStatus}
          multiplayerRole={multiplayerRole}
          multiplayerCode={multiplayerCode}
          account={account}
          accountToken={accountToken}
          onAuthenticated={handleAccountAuthenticated}
          onLogout={handleAccountLogout}
          options={optionsProps}
        />
      )}

      {/* ── Pausenmenü ───────────────────────────────────────── */}
      {started && !dead && gamePaused && (
        <PauseMenu
          worldName={currentWorldName}
          multiplayerRole={multiplayerRole}
          saveState={saveState}
          saveMessage={saveMessage}
          exporting={exporting}
          archiveMessage={archiveMessage}
          optionsOpen={optionsOpen}
          onOptionsOpenChange={setOptionsOpen}
          options={optionsProps}
          onResume={handleResumeGame}
          onSave={() => { void saveCurrentWorld(true); }}
          onExport={() => { void handleExportCurrentWorld(); }}
          onQuit={handleReturnToTitle}
        />
      )}
      {started && !dead && !gamePaused && <SaveIndicator state={saveState} message={saveMessage} />}

      {/* ── Death screen ─────────────────────────────────────── */}
      {dead && (
        <DeathScreen
          cause={deathCause}
          onRespawn={handleRespawn}
          onMainMenu={handleReturnToTitle}
        />
      )}

      {/* ── HUD ──────────────────────────────────────────────── */}
      {started && !dead && (
        <HUD
          mode={mode} health={health} hunger={hunger}
          hotbar={hotbar} counts={counts}
          selectedSlot={selectedSlot}
          onSlotSelect={handleSlotSelect}
        />
      )}

      {/* ── Chat ─────────────────────────────────────────────── */}
      {started && !dead && (
        <Chat
          tpRef={tpRef}
          dayTimeRef={dayTimeRef}
          onSetMode={handleSetMode}
          currentMode={mode}
          commandsEnabled={!survivalRulesLocked}
          playerName={account?.username}
          isAdmin={account?.isAdmin ?? false}
          open={chatOpen}
          onOpenChange={setChatOpen}
          players={onlinePlayers}
          onPlayersMenuOpenChange={setPlayersMenuOpen}
        />
      )}
      {started && !gamePaused && !worldBorderEnabled && (
        <div
          role="status"
          data-hud-world-warning="1"
          style={{
            position:'absolute', top:58, left:'50%', transform:'translateX(-50%)',
            zIndex:31, padding:'5px 10px', borderRadius:5,
            background:'rgba(90,20,12,0.86)', border:'1px solid #ff9b67',
            color:'#ffe0c8', fontSize:11, fontWeight:700, textAlign:'center',
            fontFamily:'"Courier New", monospace', pointerEvents:'none',
          }}
        >⚠ WELTGRENZE DEAKTIVIERT — Teleportieren und Reisen über die Grenze möglich</div>
      )}

      {/* ── Top HUD status and controls ───────────────────────── */}
      {started && !dead && (
        <>
          <div
            role="status"
            style={{
              position: 'absolute', top: 14, left: 10, zIndex: 32,
              padding: '6px 10px', borderRadius: 4,
              background: 'rgba(0,0,0,0.78)', color: '#fff',
              font: '12px/16px "Courier New", monospace',
              pointerEvents: 'none', userSelect: 'none',
            }}
          >
            <Coordinates />
          </div>
          <div
            role="status"
            style={{
              position: 'absolute', top: 14, right: 10, zIndex: 32,
              padding: '6px 10px', borderRadius: 4,
              background: 'rgba(0,0,0,0.78)', color: '#fff',
              font: '12px/16px "Courier New", monospace',
              pointerEvents: 'none', userSelect: 'none',
            }}
          >
            {mode === 'CREATIVE' ? 'CREATIVE MODE' : 'SURVIVAL MODE'}
          </div>
          <div
            data-no-look="1"
            data-top-hud-toolbar="1"
            style={{
              position: 'absolute', top: 14, left: '50%', transform: 'translateX(-50%)',
              zIndex: 32, width: 'max-content', maxWidth: 'calc(100% - 24px)',
              display: 'flex', flexWrap: 'wrap', alignItems: 'center', justifyContent: 'center',
              gap: 6, pointerEvents: 'none',
            }}
          >
          <button
            type="button"
            aria-label={thirdPerson ? 'Zur Ego-Perspektive wechseln' : 'Zur Third-Person-Perspektive wechseln'}
            aria-pressed={thirdPerson}
            data-touch-btn="1"
            onTouchStart={event => { event.stopPropagation(); event.preventDefault(); setThirdPerson(value => !value); }}
            onClick={() => setThirdPerson(value => !value)}
            style={{ ...HUD_PILL_STYLE, cursor: 'pointer', pointerEvents: 'auto' }}
          >{thirdPerson ? '3RD PERSON' : '1ST PERSON'}</button>
          {supportsTouchControls && (
            <button
              type="button"
              aria-label={settings.showStats ? 'F3-Debug-HUD ausblenden' : 'F3-Debug-HUD einblenden'}
              aria-pressed={settings.showStats}
              title="F3 Debug-HUD"
              data-touch-btn="1"
              onTouchStart={event => {
                event.stopPropagation();
                event.preventDefault();
                updateSettings({ showStats: !getSettings().showStats });
              }}
              onClick={() => updateSettings({ showStats: !getSettings().showStats })}
              style={{
                ...HUD_PILL_STYLE,
                pointerEvents: 'auto', cursor: 'pointer',
                background: settings.showStats ? 'rgba(80,80,80,0.96)' : HUD_PILL_STYLE.background,
              }}
            >F3</button>
          )}
          <button
            type="button"
            aria-label="Inventar öffnen"
            data-touch-btn="1"
            onTouchStart={e => { e.stopPropagation(); e.preventDefault(); handleInventoryToggle(); }}
            onClick={handleInventoryToggle}
            style={{
              ...HUD_PILL_STYLE,
              pointerEvents: 'auto', cursor: 'pointer',
            }}
          >Inventory</button>
          {!gamePaused && multiplayerRole === 'host' && multiplayerCode && (
            <div style={{ ...HUD_PILL_STYLE, gap: 8, pointerEvents: 'auto' }}>
              <span>{multiplayerCode}</span>
              <button
                type="button"
                data-touch-btn="1"
                aria-label="Web-Welt-Code kopieren"
                onClick={() => {
                  const clipboard = navigator.clipboard;
                  if (clipboard) {
                    void clipboard.writeText(multiplayerCode)
                      .then(() => setMultiplayerStatus('Code kopiert.'))
                      .catch(() => setMultiplayerStatus(`Code: ${multiplayerCode}`));
                  } else {
                    setMultiplayerStatus(`Code: ${multiplayerCode}`);
                  }
                }}
                style={{ ...HUD_PILL_STYLE, cursor: 'pointer' }}
              >KOPIEREN</button>
            </div>
          )}
          {!gamePaused && (
            <>
              <button
                type="button"
                aria-label="Pausenmenü öffnen"
                title="Pausenmenü"
                data-touch-btn="1"
                onClick={handlePauseGame}
                onTouchStart={event => { event.stopPropagation(); event.preventDefault(); handlePauseGame(); }}
                style={{
                  ...HUD_PILL_STYLE,
                  cursor: 'pointer', pointerEvents: 'auto',
                }}
              >Ⅱ MENU</button>
              <button
                type="button"
                className="mobile-chat-toggle"
                aria-label={chatOpen ? 'Chat schließen' : 'Chat öffnen'}
                title="Chat"
                data-touch-btn="1"
                onClick={() => setChatOpen(open => !open)}
                onTouchStart={event => { event.stopPropagation(); event.preventDefault(); setChatOpen(open => !open); }}
                style={{
                  ...HUD_PILL_STYLE,
                  cursor: 'pointer', pointerEvents: 'auto',
                }}
              > CHAT</button>
            </>
          )}
          </div>
        </>
      )}

      {/* ── Modals ───────────────────────────────────────────── */}
      {inventoryOpen && (
        <Inventory
          key={serverWindow ? `w${serverWindow.id}` : 'local'}
          remote={serverWindow?.kind === 'inventory' ? serverWindow : undefined}
          mode={mode}
          inventorySlots={uiState.inventorySlots}
          armorSlots={uiState.armorSlots}
          offhandSlot={uiState.offhandSlot}
          onInventoryChange={handleInventoryChange}
          selectedSlot={selectedSlot}
          onClose={handleInventoryClose}
        />
      )}
      {openChest && chestContents && (
        <ChestUI
          key={`${openChest.x},${openChest.y},${openChest.z}${serverWindow ? `:w${serverWindow.id}` : ''}`}
          remote={serverWindow?.kind === 'chest' ? serverWindow : undefined}
          contents={chestContents}
          inventorySlots={uiState.inventorySlots}
          onChange={handleChestChange}
          onClose={() => setOpenChest(null)}
        />
      )}
      {openCraftingTable && (
        <CraftingTable
          key={serverWindow ? `w${serverWindow.id}` : 'local'}
          remote={serverWindow?.kind === 'crafting' ? serverWindow : undefined}
          mode={mode}
          inventorySlots={uiState.inventorySlots}
          onInventoryChange={handleCraftingTableChange}
          onClose={() => setOpenCraftingTable(null)}
        />
      )}
      {openFurnace && (
        <FurnaceUI
          key={`${openFurnace.x},${openFurnace.y},${openFurnace.z}${serverWindow ? `:w${serverWindow.id}` : ''}`}
          remote={serverWindow?.kind === 'furnace' ? serverWindow : undefined}
          inventorySlots={uiState.inventorySlots}
          contents={furnacesRef.current.get(`${openFurnace.x},${openFurnace.y},${openFurnace.z}`) ?? createFurnace()}
          onChange={handleFurnaceChange}
          onSimulate={handleFurnaceSimulate}
          onClose={() => setOpenFurnace(null)}
        />
      )}

      {/* ── Touch controls ───────────────────────────────────── */}
      {started && !gamePaused && supportsTouchControls && (
        <TouchControls
          stateRef={touchRef}
          creativeMode={mode === 'CREATIVE'}
        />
      )}

      {/* ── 3D Canvas ────────────────────────────────────────── */}
      <KeyboardControls map={KEY_MAP}>
        <Canvas
          frameloop={gamePaused || (!started && !worldLoading) ? 'never' : 'always'}
          shadows={settings.shadows}
          dpr={renderRatio}
          camera={{ fov: settings.fov, near: 0.05, far: Math.max(220, viewDistance * 16 + 64) }}
          gl={{ antialias: settings.antialias, powerPreference: 'high-performance', stencil: false, alpha: false }}
          style={{
            width:'100%', height:'100%',
            userSelect:'none', WebkitUserSelect:'none',
            WebkitTouchCallout:'none', touchAction:'none',
            filter: `brightness(${settings.gamma / 100})`,
          }}
        >
          <SceneSettings viewDistance={viewDistance} fov={settings.fov} />
          <AdaptiveResolution enabled={settings.adaptiveResolution} maxRatio={renderRatio} />
          {settings.showStats && started && (
            <PerfStats
              playerPosRef={playerPosRef}
              dayTimeRef={dayTimeRef}
              entityCount={remotePlayers.length + drops.length + 1}
              targetBlockRef={debugTargetRef}
              multiplayerSessionRef={multiplayerSessionRef}
              worldSeed={worldManager.getSeed()}
            />
          )}

          <DayNight playerPosRef={playerPosRef} dayTimeRef={dayTimeRef} viewDistance={viewDistance} />
          {!awaitingHostWorld && (
            <World
              playerChunkRef={playerChunkRef}
              viewDistance={viewDistance}
              breakingRef={breakingRef}
              worldRevision={worldRevision}
              isWorldLoading={worldLoading}
              onWorldLoadProgress={handleWorldLoadProgress}
              onWorldReady={handleWorldReady}
            />
          )}
          <WorldBorderVisual enabled={worldBorderEnabled} playerPosRef={playerPosRef} />
          <PrimedTntLayer />
          <ItemDrops drops={drops} playerPosRef={playerPosRef} onCollect={onCollectDrop} onExpire={onExpireDrop} />
          {started && arrowShots.map(shot => (
            <ArrowProjectile
              key={shot.id}
              shot={shot}
              players={remotePlayers}
              pvpEnabled={multiplayerRole !== null}
              onMobHit={(mobId, damage, direction) => handleMobAttackRequest(mobId, damage, direction, true)}
              onPlayerHit={(playerId, damage) => handlePlayerAttackRequest(playerId, damage, true)}
              onExpire={handleArrowExpire}
            />
          ))}

          {started && remotePlayers.map(player => (
            <RemotePlayerAvatar key={player.playerId} player={player} />
          ))}

          {started && (
            <>
              <MobEngine
                playerPos={playerPosRef.current}
                playerMode={mode}
                onPlayerDamage={handleMobDamage}
                dayTimeRef={dayTimeRef}
                authoritative={multiplayerRole !== 'guest' || multiplayerSessionRef.current?.isServerDedicated() === true}
                onDrop={onMobDrop}
                onSync={() => {
                  const session = multiplayerSessionRef.current;
                  if (multiplayerRoleRef.current === 'host' && session && !session.isServerDedicated()) {
                    session.sendToAll({ type: 'mob-state', mobs: createMobSnapshot() });
                  }
                }}
              />
              <Player
                mode={mode}
                healthValue={health}
                hungerValue={hunger}
                saturationValue={uiState.saturation}
                setMode={handleSetMode}
                playerChunkRef={playerChunkRef}
                onStateChange={handleStateChange}
                touchRef={touchRef}
                breakingRef={breakingRef}
                externalSlot={selectedSlot}
                externalHotbar={hotbar}
                offhandValue={uiState.offhandSlot?.type ?? BlockType.AIR}
                armorSlots={uiState.armorSlots}
                authoritativeMobs={multiplayerRole !== 'guest' || multiplayerSessionRef.current?.isServerDedicated() === true}
                onMobAttackRequest={handleMobAttackRequest}
                onFireArrow={handleFireArrow}
                armorPoints={getArmorPoints(uiState.armorSlots)}
                chatOpen={chatOpen}
                onSwapHands={handleSwapHands}
                canPlace={canPlace}
                onBlockBreak={onBlockBreak}
                onBlockPlace={onBlockPlace}
                onWorldBlockChange={handleWorldBlockChange}
                serverApi={serverApi}
                onChestOpen={handleChestOpen}
                onCraftingTableOpen={handleCraftingTableOpen}
                onFurnaceOpen={handleFurnaceOpen}
                onIgniteTnt={handleIgniteTnt}
                worldBorderEnabled={worldBorderEnabled}
                isDead={dead}
                respawnTrigger={respawnTrigger}
                tpRef={tpRef}
                pendingMobDamageRef={pendingMobDamageRef}
                pendingKnockbackRef={pendingKnockbackRef}
                debugTargetRef={debugTargetRef}
                onDamage={handleDamageTaken}
                onConsumeFood={handleConsumeFood}
                remotePlayers={remotePlayers}
                pvpEnabled={multiplayerRole !== null}
                onPlayerAttack={handlePlayerAttackRequest}
                onDropItem={handleDropItem}
                thirdPerson={thirdPerson}
              />
            </>
          )}
        </Canvas>
      </KeyboardControls>
    </div>
  );
}
