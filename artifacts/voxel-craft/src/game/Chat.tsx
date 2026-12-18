import { useState, useRef, useEffect, useCallback } from 'react';
import { locate } from './locate';
import { getPlayerBlockPos } from './playerPosStore';
import { worldManager, SEA_LEVEL, WORLD_MAX_Y } from './worldGen';
import { activeMultiplayerSession, type MultiplayerGameMessage, type OnlinePlayer } from './multiplayer';
import { Btn, MENU_FONT, MenuStyles, Panel } from './MenuUI';
import { containsBannedWord } from './bannedWords';

interface Message {
  text: string;
  color: string;
  ts: number;
  italic?: boolean;
  chatSender?: string;
  chatText?: string;
  isAdmin?: boolean;
  isVip?: boolean;
  isWhisper?: boolean;
  isSystemNotice?: boolean;
}

interface Props {
  tpRef:       React.MutableRefObject<{ x: number; y: number; z: number } | null>;
  dayTimeRef:  React.MutableRefObject<number>;
  onSetMode?:  (m: 'CREATIVE' | 'SURVIVAL') => void;
  currentMode: 'CREATIVE' | 'SURVIVAL';
  commandsEnabled: boolean;
  open: boolean;
  onOpenChange: (open: boolean) => void;
  playerName?: string;
  isAdmin?: boolean;
  players?: OnlinePlayer[];
  onPlayersMenuOpenChange?: (open: boolean) => void;
  onKillEntities?: () => number | void;
}

// 1. Wörter-Bann Liste (Groß- und Kleinschreibung wird komplett ignoriert)

const MUTED_STORAGE_KEY = 'tipecraft_muted_players';

const HELP = [
  '/tp <x> <y> <z>  — Teleport',
  '/spawn            — Zum Spawn teleportieren',
  '/kill             — Alle Entities töten',
  '/time day         — Tag setzen',
  '/time night       — Nacht setzen',
  '/weather clear    — Sonne',
  '/weather rain     — Regen',
  '/weather toggle   — Wetter wechseln',
  '/gamemode c|s     — Modus wechseln',
  '/clear            — Chat leeren',
  '/rtp              — Zufälliger Teleport',
  '/players          — Spieler in dieser Welt anzeigen',
  '/msg <Spieler> <Nachricht> — Private Nachricht senden',
];

export default function Chat({
  tpRef,
  dayTimeRef,
  onSetMode,
  currentMode,
  commandsEnabled,
  open,
  onOpenChange,
  playerName,
  isAdmin = false,
  players = [],
  onPlayersMenuOpenChange,
  onKillEntities,
}: Props) {
  const [input,    setInput]    = useState('');
  const [playersOpen, setPlayersOpen] = useState(false);

  const playersRef = useRef(players);
  playersRef.current = players;

  const knownRolesRef = useRef<Map<string, { isAdmin: boolean; isVip: boolean }>>(new Map());
  useEffect(() => {
    for (const p of players) {
      knownRolesRef.current.set(p.username.toLocaleLowerCase('en'), {
        isAdmin: Boolean(p.isAdmin),
        isVip: Boolean(p.isVip),
      });
    }
  }, [players]);

  // Gemutete Spieler (kleingeschrieben im Set gespeichert)
  const [mutedPlayers, setMutedPlayers] = useState<Set<string>>(() => {
    try {
      const saved = localStorage.getItem(MUTED_STORAGE_KEY);
      return saved ? new Set(JSON.parse(saved)) : new Set();
    } catch {
      return new Set();
    }
  });

  const updateMutedPlayers = useCallback((updater: (prev: Set<string>) => Set<string>) => {
    setMutedPlayers(prev => {
      const next = updater(prev);
      try {
        localStorage.setItem(MUTED_STORAGE_KEY, JSON.stringify(Array.from(next)));
      } catch {
        // Ignore storage errors
      }
      return next;
    });
  }, []);

  const [messages, setMessages] = useState<Message[]>([
    {
      text: commandsEnabled
        ? 'Drücke T um den Chat zu öffnen. /help für Befehle.'
        : 'Drücke T um den Chat zu öffnen. Befehle sind in dieser Survival-Welt deaktiviert.',
      color: '#aaa',
      ts: Date.now(),
    },
  ]);
  const inputRef  = useRef<HTMLInputElement>(null);
  const listRef   = useRef<HTMLDivElement>(null);
  const isAtBottomRef = useRef(true);

  const addMsg = useCallback((text: string, color = '#fff', italic = false) => {
    setMessages(prev => [...prev.slice(-49), { text, color, ts: Date.now(), italic }]);
  }, []);

  const addPlayerMessage = useCallback((
    sender: string,
    text: string,
    admin: boolean,
    color: string,
    isWhisper = false,
    vip = false,
    isSystemNotice = false,
  ) => {
    setMessages(prev => [...prev.slice(-49), {
      text: '',
      color,
      ts: Date.now(),
      italic: isWhisper,
      chatSender: sender,
      chatText: text,
      isAdmin: admin || sender.toLocaleLowerCase('en') === 'tipecraft',
      isWhisper,
      isVip: vip,
      isSystemNotice,
    }]);
  }, []);

  useEffect(() => {
    const onIncomingChat = (e: Event) => {
      const msg = (e as CustomEvent<MultiplayerGameMessage>).detail;
      if (msg.type === 'chat') {
        if (msg.systemMessage) {
          const rawText = msg.text.trim();
          const joinLeaveMatch = rawText.match(/^(.+?)\s+(hat das Spiel betreten|hat das Spiel verlassen|ist dem Spiel beigetreten|hat die Welt betreten|hat die Welt verlassen|joined the game|left the game)[.!]?$/i);
          if (joinLeaveMatch) {
            const targetName = joinLeaveMatch[1].trim();
            const restText = rawText.slice(joinLeaveMatch[1].length);
            const lowerTarget = targetName.toLocaleLowerCase('en');
            const onlineMatch = playersRef.current.find(p => p.username.toLocaleLowerCase('en') === lowerTarget);
            const cachedRole = knownRolesRef.current.get(lowerTarget);

            const resolvedAdmin = Boolean(
              msg.isAdmin ||
              onlineMatch?.isAdmin ||
              cachedRole?.isAdmin ||
              lowerTarget === 'tipecraft'
            );
            const resolvedVip = Boolean(
              msg.isVip ||
              onlineMatch?.isVip ||
              cachedRole?.isVip
            );

            if (resolvedAdmin || resolvedVip || lowerTarget === 'tonizeit') {
              knownRolesRef.current.set(lowerTarget, { isAdmin: resolvedAdmin, isVip: resolvedVip });
              addPlayerMessage(targetName, restText, resolvedAdmin, '#FFFF55', false, resolvedVip, true);
              return;
            }
          }
          addMsg(msg.text, '#FFFF55');
          return;
        }
        const label = msg.sender || (msg.playerId ? `Spieler ${msg.playerId.slice(0, 4)}` : 'Spieler');

        // Eingehende Nachrichten von gemuteten Spielern ignorieren (außer System/Server)
        if (msg.sender && msg.sender !== 'Server' && mutedPlayers.has(msg.sender.toLowerCase())) {
          return;
        }

        // Eingehende Nachrichten mit gebannten Wörtern herausfiltern
        if (containsBannedWord(msg.text)) {
          return;
        }

        if (msg.privateMessage === 'sent') {
          addMsg(`[Privat an ${msg.recipient ?? 'Spieler'}]: ${msg.text}`, '#ff9bf2', true);
          return;
        }
        if (msg.privateMessage === 'received') {
          addPlayerMessage(label, msg.text, msg.isAdmin ?? false, '#ff9bf2', true, msg.isVip);
          return;
        }
        addPlayerMessage(label, msg.text, msg.isAdmin ?? false, msg.sender === 'Server' ? '#ffd166' : '#88ddff', false, msg.isVip);
      }
    };
    window.addEventListener('tipecraft-chat', onIncomingChat);
    return () => window.removeEventListener('tipecraft-chat', onIncomingChat);
  }, [addMsg, addPlayerMessage, mutedPlayers]);

  const runCommand = useCallback((raw: string) => {
    const parts = raw.trim().split(/\s+/);
    const cmd   = parts[0].toLowerCase();

    if (cmd === '/players') {
      if (!activeMultiplayerSession) {
        addMsg('Die Spielerliste ist nur im Multiplayer verfügbar.', '#ff6666');
        return;
      }
      setPlayersOpen(true);
      onPlayersMenuOpenChange?.(true);
      return;
    }

    if (cmd === '/msg' || cmd === '/tell' || cmd === '/w') {
      if (!activeMultiplayerSession) {
        addMsg('Private Nachrichten sind nur im Multiplayer verfügbar.', '#ff6666');
        return;
      }
      if (playerName && mutedPlayers.has(playerName.toLowerCase())) {
        addMsg('🔇 Du bist stummgeschaltet und kannst keine Nachrichten senden.', '#ff6666');
        return;
      }
      if (parts.length < 3) {
        addMsg('Nutzung: /msg <Spieler> <Nachricht>', '#ff6666');
        return;
      }
      const messageBody = raw.trim().split(/\s+/).slice(2).join(' ');
      if (containsBannedWord(messageBody)) {
        addMsg('⚠ Deine Nachricht enthält unzulässige Wörter und wurde blockiert.', '#ff6666');
        return;
      }
      activeMultiplayerSession.sendPrivateMessage(parts[1], messageBody);
      return;
    }

    // Admin-Befehle: /mute und /demute
    if (cmd === '/mute') {
      if (!isAdmin) {
        addMsg('Dir fehlt die Berechtigung für diesen Admin-Befehl.', '#ff6666');
        return;
      }
      const target = parts[1];
      if (!target) {
        addMsg('Nutzung: /mute <Spielername>', '#ff6666');
        return;
      }
      updateMutedPlayers(prev => new Set(prev).add(target.toLowerCase()));
      activeMultiplayerSession?.sendChat(`/mute ${target}`, playerName);
      addMsg(`🔇 Spieler "${target}" wurde stummgeschaltet.`, '#ffaa00');
      return;
    }

    if (cmd === '/demute') {
      if (!isAdmin) {
        addMsg('Dir fehlt die Berechtigung für diesen Admin-Befehl.', '#ff6666');
        return;
      }
      const target = parts[1];
      if (!target) {
        addMsg('Nutzung: /demute <Spielername>', '#ff6666');
        return;
      }
      updateMutedPlayers(prev => {
        const next = new Set(prev);
        next.delete(target.toLowerCase());
        return next;
      });
      activeMultiplayerSession?.sendChat(`/demute ${target}`, playerName);
      addMsg(`🔊 Stummschaltung für "${target}" wurde aufgehoben.`, '#5cb85c');
      return;
    }

    // Rechte prüft der Server
    if (activeMultiplayerSession && (cmd === '/kick' || cmd === '/vip' || (cmd === '/kill' && parts[1] !== '@e'))) {
      activeMultiplayerSession.sendChat(raw.trim(), playerName);
      return;
    }

    if (cmd === '/locate') {
      const me = players.find(p => p.username === playerName);
      if (activeMultiplayerSession && !isAdmin && !me?.isVip) {
        addMsg('/locate ist nur für VIPs und Admins.', '#ff6666');
        return;
      }
      if (!activeMultiplayerSession && !commandsEnabled) {
        addMsg('Befehle sind in dieser Survival-Welt deaktiviert.', '#ff8888');
        return;
      }
      const at = getPlayerBlockPos();
      addMsg(locate(parts.slice(1).join(' '), at.x, at.z), '#5cb85c');
      return;
    }

    if (cmd === '/ban' || cmd === '/unban') {
      if (!activeMultiplayerSession) {
        addMsg('Dieser Befehl funktioniert nur in einer Multiplayer-Welt.', '#ff6666');
        return;
      }
      activeMultiplayerSession.sendChat(raw.trim(), playerName);
      return;
    }

    // Versteckter Admin-Befehl (taucht nicht in /help auf)
    if (cmd === '/spawnprotection') {
      if (!activeMultiplayerSession) {
        addMsg('Dieser Befehl funktioniert nur auf dem Server.', '#ff6666');
        return;
      }
      if (!isAdmin) {
        addMsg('Dir fehlt die Berechtigung für diesen Admin-Befehl.', '#ff6666');
        return;
      }
      if (!activeMultiplayerSession.isServerDedicated()) {
        addMsg('Dieser Befehl funktioniert nur auf dem 24/7-Server.', '#ff6666');
        return;
      }
      activeMultiplayerSession.sendChat(raw.trim(), playerName);
      return;
    }

    if (!commandsEnabled) {
      addMsg('Befehle sind in dieser Survival-Welt deaktiviert.', '#ff8888');
      return;
    }

    if (cmd === '/tp') {
      const [x, y, z] = [parseFloat(parts[1]), parseFloat(parts[2]), parseFloat(parts[3])];
      if (isNaN(x) || isNaN(y) || isNaN(z)) { addMsg('Fehler: /tp <x> <y> <z>', '#ff6666'); return; }
      tpRef.current = { x, y, z };
      addMsg(`✓ Teleportiert zu ${x} ${y} ${z}`, '#5cb85c');
    } else if (cmd === '/spawn') {
      tpRef.current = { x: 3, y: 120, z: 3 };
      addMsg('✓ Zum Spawn teleportiert (3 120 3)', '#5cb85c');
    } else if (cmd === '/kill') {
      if (parts[1] !== '@e') {
        window.dispatchEvent(new CustomEvent('tipecraft-self-kill'));
        return;
      }
      const winApi = window as unknown as { __killEntities?: () => number | void };
      const killFn = onKillEntities ?? winApi.__killEntities;
      window.dispatchEvent(new CustomEvent('tipecraft-kill-entities'));
      if (killFn) {
        const count = killFn();
        addMsg(
          typeof count === 'number'
            ? `☠ ${count} Entitys getötet.`
            : '☠ Alle Entitys getötet.',
          '#ff6666'
        );
      } else {
        addMsg('☠ Befehl zum Töten aller Entitys ausgeführt.', '#ff6666');
      }
    } else if (cmd === '/rtp') {
      let found = false;
      for (let attempt = 0; attempt < 25; attempt++) {
        const rx = Math.floor((Math.random() - 0.5) * 4000); // Bereich -2000 bis +2000
        const rz = Math.floor((Math.random() - 0.5) * 4000);
        worldManager.getOrGenerateChunk(Math.floor(rx / 16), Math.floor(rz / 16));
        for (let y = WORLD_MAX_Y - 2; y >= SEA_LEVEL; y--) {
          const block = worldManager.getBlock(rx, y, rz);
          // 0 = AIR, 8/9 = WATER (je nach blocks.ts; sicherheitshalber nur über SEA_LEVEL landen)
          if (block !== 0 && block !== 8 && block !== 9) {
            tpRef.current = { x: rx + 0.5, y: y + 2, z: rz + 0.5 };
            addMsg(`🎲 Zufällig teleportiert zu ${rx} ${y + 2} ${rz}`, '#5cb85c');
            found = true;
            break;
          }
        }
        if (found) break;
      }
      if (!found) {
        addMsg('Kein sicherer Landeplatz gefunden – bitte nochmal /rtp versuchen.', '#ff8888');
      }
    } else if (cmd === '/time') {
      const t = parts[1]?.toLowerCase();
      if (t === 'day' || t === 'tag') {
        dayTimeRef.current = 0.5;
        const getWeather = (window as unknown as { __getWeather?: () => 'clear' | 'rain' }).__getWeather;
        activeMultiplayerSession?.sendTimeSync(0.5, getWeather?.() ?? 'clear');
        addMsg('☀ Tag!', '#ffe060');
      } else if (t === 'night' || t === 'nacht') {
        dayTimeRef.current = 0.0;
        const getWeather = (window as unknown as { __getWeather?: () => 'clear' | 'rain' }).__getWeather;
        activeMultiplayerSession?.sendTimeSync(0.0, getWeather?.() ?? 'clear');
        addMsg('🌙 Nacht!', '#8888ff');
      } else {
        addMsg('Fehler: /time day|night', '#ff6666');
      }
    } else if (cmd === '/weather' || cmd === '/wetter') {
      const weatherApi = window as unknown as {
        __setWeather?: (mode: 'clear' | 'rain') => void;
        __toggleWeather?: () => 'clear' | 'rain';
      };
      const w = parts[1]?.toLowerCase();
      if (!weatherApi.__setWeather || !weatherApi.__toggleWeather) {
        addMsg('Wetter ist gerade nicht verfügbar.', '#ff6666');
      } else if (w === 'clear' || w === 'sun' || w === 'klar' || w === 'sonne') {
        weatherApi.__setWeather('clear');
        activeMultiplayerSession?.sendTimeSync(dayTimeRef.current, 'clear', 360);
        addMsg('☀ Wetter: klar', '#ffe060');
      } else if (w === 'rain' || w === 'regen') {
        weatherApi.__setWeather('rain');
        activeMultiplayerSession?.sendTimeSync(dayTimeRef.current, 'rain', 180);
        addMsg('🌧 Wetter: Regen', '#88aaff');
      } else if (w === undefined || w === 'toggle' || w === 'wechseln') {
        const now = weatherApi.__toggleWeather();
        activeMultiplayerSession?.sendTimeSync(dayTimeRef.current, now, now === 'rain' ? 180 : 360);
        addMsg(now === 'rain' ? '🌧 Wetter: Regen' : '☀ Wetter: klar', now === 'rain' ? '#88aaff' : '#ffe060');
      } else {
        addMsg('Fehler: /weather clear|rain|toggle', '#ff6666');
      }
    } else if (cmd === '/gamemode' || cmd === '/gm') {
      const m = parts[1]?.toLowerCase();
      if (m === 'c' || m === 'creative') { onSetMode?.('CREATIVE'); addMsg('✓ Creative Mode', '#5cb85c'); }
      else if (m === 's' || m === 'survival') { onSetMode?.('SURVIVAL'); addMsg('✓ Survival Mode', '#e0a020'); }
      else addMsg('Fehler: /gamemode c|s', '#ff6666');
    } else if (cmd === '/help') {
      HELP.forEach(h => addMsg(h, '#aaddff'));
      if (isAdmin) {
        addMsg('/mute <Spieler>   — Spieler stummschalten (Admin)', '#ffaa00');
        addMsg('/demute <Spieler> — Stummschaltung aufheben (Admin)', '#ffaa00');
      }
    } else if (cmd === '/clear') {
      setMessages([]);
    } else {
      addMsg(`Unbekannter Befehl: ${cmd} — /help`, '#ff8888');
    }
  }, [tpRef, dayTimeRef, onSetMode, commandsEnabled, addMsg, playerName, isAdmin, players, onPlayersMenuOpenChange, onKillEntities, mutedPlayers, updateMutedPlayers]);

  const submit = useCallback(() => {
    const txt = input.trim();
    if (!txt) { onOpenChange(false); setInput(''); return; }
    isAtBottomRef.current = true;

    if (txt.startsWith('/')) {
      runCommand(txt);
    } else {
      // Prüfen, ob der eigene Spieler gemutet ist
      if (playerName && mutedPlayers.has(playerName.toLowerCase())) {
        addMsg('🔇 Du bist stummgeschaltet und kannst nicht im Chat schreiben.', '#ff6666');
        setInput('');
        onOpenChange(false);
        return;
      }

      // Wörter-Bann prüfen
      if (containsBannedWord(txt)) {
        addMsg('⚠ Deine Nachricht enthält unzulässige Wörter und wurde blockiert.', '#ff6666');
        setInput('');
        onOpenChange(false);
        return;
      }

      const label = playerName || 'Du';
      addPlayerMessage(label, txt, isAdmin, '#e0e0e0', false, players.find(p => p.username === playerName)?.isVip);
      activeMultiplayerSession?.sendChat(txt, playerName);
    }
    setInput('');
    onOpenChange(false);
  }, [input, runCommand, addPlayerMessage, addMsg, onOpenChange, playerName, isAdmin, players, mutedPlayers]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement;
      const isTyping = target.tagName === 'INPUT' || target.tagName === 'TEXTAREA';
      if ((e.key === 't' || e.key === 'T') && !isTyping) {
        e.preventDefault();
        isAtBottomRef.current = true;
        onOpenChange(true);
        setTimeout(() => inputRef.current?.focus(), 50);
      }
      if (e.key === 'Escape' && playersOpen) {
        e.preventDefault();
        setPlayersOpen(false);
        onPlayersMenuOpenChange?.(false);
      } else if (e.key === 'Escape' && open) {
        onOpenChange(false);
        setInput('');
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [open, onOpenChange, playersOpen, onPlayersMenuOpenChange]);

  const handleScroll = useCallback(() => {
    const el = listRef.current;
    if (!el) return;
    isAtBottomRef.current = el.scrollHeight - el.scrollTop - el.clientHeight < 16;
  }, []);

  useEffect(() => {
    if (listRef.current && (isAtBottomRef.current || !open)) {
      listRef.current.scrollTop = listRef.current.scrollHeight;
    }
  }, [messages, open]);

  const now = Date.now();
  const visible = open ? messages : messages.filter(m => now - m.ts < 7000);

  return (
    <>
    <style>{`
      .tc-chat-input::placeholder { color: #d0d0d0; opacity: 1; }
    `}</style>
    <div data-no-look="1" style={{
      position: 'absolute', bottom: 76, left: 10, zIndex: 20,
      display: 'flex', flexDirection: 'column', gap: 4,
      pointerEvents: open || playersOpen ? 'auto' : 'none',
      fontFamily: '"Courier New", monospace',
      maxWidth: 420,
    }}>
      {/* Message list */}
      <div
        ref={listRef}
        onScroll={handleScroll}
        onWheel={e => e.stopPropagation()}
        style={{
          display: 'flex', flexDirection: 'column', gap: 2,
          maxHeight: open ? 180 : 'auto',
          overflowY: open ? 'auto' : 'hidden',
          overscrollBehavior: 'contain',
          pointerEvents: open ? 'auto' : 'none',
        }}
      >
        {visible.map((m, i) => {
          const age  = (now - m.ts) / 1000;
          const fade = !open && age > 5 ? Math.max(0, 1 - (age - 5) / 2) : 1;
          const isTonizeit = m.chatSender?.toLocaleLowerCase('en') === 'tonizeit';
          const isSpecialSender = Boolean(m.isAdmin || m.isVip || isTonizeit);
          return (
            <div key={i} style={{
              background: 'rgba(0,0,0,0.55)', padding: '2px 8px', borderRadius: 0,
              fontSize: 12, color: m.color, opacity: fade,
              fontStyle: m.italic ? 'italic' : 'normal',
              maxWidth: 400, wordBreak: 'break-word',
              backdropFilter: 'blur(2px)',
            }}>
              {m.chatSender ? (
                <>
                  {m.isAdmin ? (
                    <>
                      <span style={{ color: '#FFAA00' }}>♚ </span>
                      <span style={{ color: '#00AA00' }}>{m.chatSender}</span>
                      <span style={{ color: '#FFAA00' }}> ♚ ADMIN</span>
                      {!m.isSystemNotice && (
                        <span style={{ color: '#fff' }}>{m.isWhisper ? ' flüstert dir zu: ' : ': '}</span>
                      )}
                    </>
                  ) : isTonizeit ? (
                    <>
                      <span style={{ color: '#3399FF' }}>♚ </span>
                      <span style={{ color: '#3399FF', fontWeight: 'bold' }}>{m.chatSender}</span>
                      <span style={{ color: '#3399FF' }}> ♚ </span>
                      <span style={{ color: '#FFD700', fontWeight: 'bold' }}>VIP</span>
                      {!m.isSystemNotice && (
                        <span style={{ color: '#fff' }}>{m.isWhisper ? ' flüstert dir zu: ' : ': '}</span>
                      )}
                    </>
                  ) : m.isVip ? (
                    <>
                      <span style={{ color: '#FFD700' }}>♚ </span>
                      <span style={{ color: '#00AA00', fontWeight: 'bold' }}>{m.chatSender}</span>
                      <span style={{ color: '#FFD700' }}> ♚ </span>
                      <span style={{ color: '#FFD700', fontWeight: 'bold' }}>VIP</span>
                      {!m.isSystemNotice && (
                        <span style={{ color: '#fff' }}>{m.isWhisper ? ' flüstert dir zu: ' : ': '}</span>
                      )}
                    </>
                  ) : (
                    <span>{m.isWhisper ? `[${m.chatSender} flüstert dir zu]: ` : `[${m.chatSender}] `}</span>
                  )}
                  <span style={{ color: m.isSystemNotice ? m.color : (isSpecialSender ? '#fff' : m.color) }}>{m.chatText}</span>
                </>
              ) : m.text}
            </div>
          );
        })}
      </div>

      {/* Input */}
      {open && (
        <div style={{ display: 'flex', gap: 4, pointerEvents: 'auto' }}>
          <input
            ref={inputRef}
            value={input}
            onChange={e => setInput(e.target.value)}
            onKeyDown={e => {
              e.stopPropagation();
              if (e.key === 'Enter') submit();
              if (e.key === 'Escape') { onOpenChange(false); setInput(''); }
            }}
            placeholder="Nachricht oder Befehl... (/help)"
            className="tc-chat-input"
            style={{
              flex: 1, background: 'rgba(0,0,0,0.78)', border: '2px solid #fff',
              color: '#fff', borderRadius: 4, padding: '6px 10px', fontSize: 12,
              fontFamily: '"Courier New", monospace', outline: 'none',
            }}
          />
          <div
            data-touch-btn="1"
            onTouchStart={e => { e.stopPropagation(); e.preventDefault(); submit(); }}
            onClick={submit}
            style={{
              padding: '6px 14px', borderRadius: 4, background: 'rgba(92,184,92,0.3)',
              border: '1px solid #5cb85c', color: '#5cb85c', fontSize: 12,
              cursor: 'pointer', fontFamily: '"Courier New", monospace',
            }}
          >↵</div>
        </div>
      )}
      {!open && (
        <div style={{ fontSize: 10, color: 'rgba(255,255,255,0.35)', pointerEvents: 'none', marginLeft: 4 }}>
          [T] Chat
        </div>
      )}
      {playersOpen && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label="Online-Spieler"
          style={{
            position: 'fixed', inset: 0, zIndex: 100, display: 'flex',
            alignItems: 'center', justifyContent: 'center',
            background: 'rgba(0,0,0,0.65)', pointerEvents: 'auto',
          }}
          onClick={() => {
            setPlayersOpen(false);
            onPlayersMenuOpenChange?.(false);
          }}
        >
          <div onClick={event => event.stopPropagation()}>
            <MenuStyles />
            <Panel
              title={`ONLINE SPIELER (${players.length})`}
              width={460}
              onClose={() => {
                setPlayersOpen(false);
                onPlayersMenuOpenChange?.(false);
              }}
            >
              <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
                {players.map(player => {
                  const isPlayerTonizeit = player.username.toLocaleLowerCase('en') === 'tonizeit';
                  const isPlayerVip = Boolean(player.isVip);
                  return (
                    <div
                      key={player.peerId}
                      style={{
                        display: 'flex', alignItems: 'center', justifyContent: 'space-between',
                        gap: 10, padding: '9px 10px', background: 'rgba(0,0,0,0.4)',
                        border: '1px solid rgba(255,255,255,0.25)',
                      }}
                    >
                      <div style={{ overflowWrap: 'anywhere', fontSize: 14 }}>
                        <span style={{ color: isPlayerTonizeit ? '#3399FF' : isPlayerVip ? '#00AA00' : undefined }}>
                          {player.username}
                        </span>
                        {player.isAdmin && <span style={{ color: '#ffd166', marginLeft: 8 }}>[Admin]</span>}
                        {isPlayerTonizeit ? (
                          <span style={{ marginLeft: 8 }}>
                            <span style={{ color: '#3399FF' }}>♚ </span>
                            <span style={{ color: '#FFD700' }}>VIP</span>
                          </span>
                        ) : isPlayerVip ? (
                          <span style={{ marginLeft: 8 }}>
                            <span style={{ color: '#FFD700' }}>♚ </span>
                            <span style={{ color: '#FFD700' }}>VIP</span>
                          </span>
                        ) : null}
                        {player.isHost && <span style={{ color: '#86d86d', marginLeft: 8 }}>[Host]</span>}
                        {mutedPlayers.has(player.username.toLowerCase()) && (
                          <span style={{ color: '#ff6666', marginLeft: 8 }}>[Gemutet]</span>
                        )}
                        {player.username === playerName && <span style={{ color: '#aaa', marginLeft: 8 }}>[Du]</span>}
                      </div>
                      {player.username !== playerName && (
                        <Btn
                          label="NACHRICHT"
                          size="sm"
                          variant="info"
                          onAction={() => {
                            setInput(`/msg ${player.username} `);
                            setPlayersOpen(false);
                            onPlayersMenuOpenChange?.(false);
                            onOpenChange(true);
                            window.setTimeout(() => inputRef.current?.focus(), 50);
                          }}
                          style={{ flexShrink: 0, fontFamily: MENU_FONT }}
                        />
                      )}
                    </div>
                  );
                })}
                {players.length === 0 && (
                  <div style={{ color: '#ccc', textAlign: 'center', padding: 12 }}>Keine Spieler verbunden.</div>
                )}
                <Btn
                  label="SCHLIESSEN"
                  variant="default"
                  onAction={() => {
                    setPlayersOpen(false);
                    onPlayersMenuOpenChange?.(false);
                  }}
                  style={{ alignSelf: 'center', minWidth: 150 }}
                />
              </div>
            </Panel>
          </div>
        </div>
      )}
    </div>
    </>
  );
}
