
import { useEffect, useRef, useState, type ComponentProps } from 'react';
import startBackgroundUrl from '@assets/IMG_1402_1791524151994.jpeg';
import GameOptionsPanel from './GameOptionsPanel';
import { Btn, BtnRow, MENU_FONT, MenuStyles, Notice, Panel, SectionLabel, TextInput, tapProps } from './MenuUI';
import { formatLastPlayed, suggestWorldName, type SavedWorldMeta } from './worldStorage';
import type { MultiplayerRole } from './multiplayer';
import AccountPanel from './AccountPanel';
import SupportPanel from './SupportPanel';
import type { AuthAccount } from './account';
import type { WorldType } from './worldGen';

export type MenuScreen = 'title' | 'worlds' | 'create' | 'multiplayer' | 'options' | 'links';
export type WorldListState = 'loading' | 'ready' | 'unavailable';

export interface CreateWorldOptions {
  name: string;
  seedText: string;
  mode: 'CREATIVE' | 'SURVIVAL';
  worldType: WorldType;
}

type OptionsProps = Omit<ComponentProps<typeof GameOptionsPanel>, 'onBack' | 'embedded'>;

interface StartMenuProps {
  screen: MenuScreen;
  onScreenChange: (screen: MenuScreen) => void;

  // Ladebildschirm
  loading: boolean;
  loadingTitle: string;
  loadingText: string;
  loadProgress: number;

  // Welten
  worlds: SavedWorldMeta[];
  worldListState: WorldListState;
  selectedWorldId: string | null;
  onSelectWorld: (id: string) => void;
  onPlayWorld: (id: string) => void;
  onHostWorld: (id: string) => void;
  onCreateWorld: (options: CreateWorldOptions, host: boolean) => void;
  onRenameWorld: (id: string, name: string) => void;
  onDeleteWorld: (id: string) => void;
  onExportWorld: (id: string) => void;
  onImportFile: (file: File) => void;
  worldMessage: string;

  // Multiplayer
  joiningCode: string;
  onJoiningCodeChange: (code: string) => void;
  onJoin: (directCode?: string) => void;
  multiplayerStatus: string;
  multiplayerRole: MultiplayerRole | null;
  multiplayerCode: string;

  account: AuthAccount | null;
  accountToken: string | null;
  onAuthenticated: (account: AuthAccount, token: string) => void;
  onLogout: () => void;

  options: OptionsProps;
}

const MODE_LABEL = { CREATIVE: 'KREATIV', SURVIVAL: 'SURVIVAL' } as const;
const TYPE_LABEL: Record<WorldType, string> = { normal: 'Normal', superflat: 'Superflach' };

function WorldRow({ world, selected, onSelect, onPlay }: {
  world: SavedWorldMeta; selected: boolean; onSelect: () => void; onPlay: () => void;
}) {
  return (
    <button
      type="button"
      data-touch-btn="1"
      className="tc-btn"
      aria-pressed={selected}
      {...tapProps(onSelect)}
      onDoubleClick={onPlay}
      style={{
        width: '100%', textAlign: 'left', cursor: 'pointer', color: '#fff',
        background: selected ? 'rgba(91,142,75,0.95)' : 'rgba(45,45,45,0.92)',
        border: `2px solid ${selected ? '#d8ffb0' : '#aaa'}`,
        padding: '9px 10px', fontFamily: MENU_FONT,
        boxShadow: '0 3px 0 rgba(0,0,0,0.65)',
      }}
    >
      <span style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'baseline', gap: 10 }}>
        <span style={{ fontSize: 15, fontWeight: 'bold', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{world.name}</span>
        <span style={{ fontSize: 10, letterSpacing: 1, flexShrink: 0, padding: '1px 5px', border: '1px solid rgba(255,255,255,0.55)' }}>{MODE_LABEL[world.mode]}</span>
      </span>
      <span style={{ display: 'block', fontSize: 11, color: '#e2e2e2', marginTop: 4 }}>
        {TYPE_LABEL[world.worldType]} · Seed {world.seed} · {world.chunkCount > 0 ? `${world.chunkCount} Chunks` : 'noch nicht gespeichert'}
      </span>
      <span style={{ display: 'block', fontSize: 11, color: '#c4c4c4', marginTop: 2 }}>
        Zuletzt gespielt: {formatLastPlayed(world.lastPlayedAt)}
      </span>
    </button>
  );
}

export default function StartMenu(props: StartMenuProps) {
  const {
    screen, onScreenChange, loading, loadingTitle, loadingText, loadProgress,
    worlds, worldListState, selectedWorldId, onSelectWorld, onPlayWorld, onHostWorld,
    onCreateWorld, onRenameWorld, onDeleteWorld, onExportWorld, onImportFile, worldMessage,
    joiningCode, onJoiningCodeChange, onJoin, multiplayerStatus, multiplayerRole, multiplayerCode,
    account, accountToken, onAuthenticated, onLogout,
    options,
  } = props;

  const [panelMode, setPanelMode] = useState<'list' | 'rename' | 'delete'>('list');
  const [renameValue, setRenameValue] = useState('');
  const [form, setForm] = useState<CreateWorldOptions>({ name: '', seedText: '', mode: 'CREATIVE', worldType: 'normal' });
  const [supportOpen, setSupportOpen] = useState(false);
  const fileInputRef = useRef<HTMLInputElement>(null);

  const selected = worlds.find(world => world.id === selectedWorldId) ?? null;

  useEffect(() => {
    if (screen === 'create') setForm(previous => ({ ...previous, name: suggestWorldName(worlds), seedText: '' }));
    if (screen !== 'worlds') setPanelMode('list');
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [screen]);

  const go = (next: MenuScreen) => () => onScreenChange(next);

  const joinOfficialServer = () => {
    onJoiningCodeChange('999999');
    onJoin('999999');
  };

  // ── Ladebildschirm ─────────────────────────────────────────────────────────
  const loadingView = (
    <div role="status" aria-live="polite" style={{ width: 'min(360px, 84vw)', textAlign: 'center' }}>
      <div style={{ fontSize: 16, letterSpacing: 2, marginBottom: 12 }}>{loadingTitle}</div>
      <div
        role="progressbar"
        aria-label="Welt wird geladen"
        aria-valuemin={0}
        aria-valuemax={100}
        aria-valuenow={loadProgress}
        style={{
          width: '100%', height: 22, padding: 3, boxSizing: 'border-box',
          background: 'rgba(0,0,0,0.72)', border: '2px solid #f1f1f1',
          boxShadow: '0 3px 0 rgba(0,0,0,0.65)',
        }}
      >
        <div style={{
          width: `${loadProgress}%`, height: '100%',
          minWidth: loadProgress > 0 ? 3 : 0,
          background: 'linear-gradient(90deg, #72bb45, #c2ef67)',
          transition: 'width 120ms linear',
        }} />
      </div>
      <div style={{ marginTop: 9, fontSize: 12, textShadow: '1px 2px 0 #000' }}>{loadProgress}%</div>
    </div>
  );

  // ── Titelbild ──────────────────────────────────────────────────────────────
  const titleView = (
    <>
      <div style={{ display: 'flex', flexDirection: 'column', gap: 10, width: 'min(270px, 84vw)' }}>
        <Btn size="lg" variant="plain" label="SINGLEPLAYER" onAction={go('worlds')} />
        <Btn size="lg" variant="primary" label="24/7 SERVER" disabled={!account} onAction={joinOfficialServer} />
        <Btn size="lg" variant="plain" label="MULTIPLAYER" disabled={!account} onAction={go('multiplayer')} />
        <Btn size="lg" variant="plain" label="OPTIONS" onAction={go('options')} style={{ borderColor: '#d7d7d7' }} />
        <Btn size="lg" variant="plain" label="VERLINKUNGEN" onAction={go('links')} style={{ borderColor: '#d7d7d7' }} />
      </div>
      {!account && <div role="status" style={{ marginTop: 10, fontSize: 11, color: '#ffe0a6', textShadow: '1px 1px 0 #000' }}>Bitte anmelden für Multiplayer.</div>}
      <div style={{ marginTop: 30, fontSize: 11, color: 'rgba(255,255,255,0.84)', textShadow: '1px 1px 0 #000', lineHeight: 2, textAlign: 'center' }}>
        WASD — Bewegen &nbsp;|&nbsp; SPACE — Springen &nbsp;|&nbsp; SHIFT — Runter fliegen<br />
        LMB — Abbauen &nbsp;|&nbsp; RMB — Platzieren / Truhe öffnen &nbsp;|&nbsp; 1–9 — Hotbar
      </div>
    </>
  );

  // ── Weltliste ──────────────────────────────────────────────────────────────
  const worldsView = (
    <Panel title="SINGLEPLAYER" width={460}>
      {worldListState === 'loading' && <Notice style={{ marginBottom: 14 }}>Welten werden gelesen …</Notice>}
      {worldListState === 'unavailable' && (
        <Notice tone="warn" style={{ marginBottom: 14 }}>
          Speichern im Browser ist hier nicht möglich (zum Beispiel im privaten Modus). Du kannst trotzdem
          spielen, die Welt wird aber nicht gespeichert. Über das Pausenmenü kannst du sie als Datei exportieren.
        </Notice>
      )}
      {worldListState === 'ready' && worlds.length === 0 && (
        <div style={{ padding: '18px 8px', textAlign: 'center', fontSize: 13, lineHeight: 1.6, color: '#ddd', border: '2px dashed rgba(255,255,255,0.3)', marginBottom: 14 }}>
          Noch keine Welten gespeichert.<br />Erstelle deine erste Welt.
        </div>
      )}
      {worlds.length > 0 && (
        <div className="tc-scroll" style={{ display: 'flex', flexDirection: 'column', gap: 8, maxHeight: '34dvh', overflowY: 'auto', marginBottom: 14, padding: '0 4px 4px 0' }}>
          {worlds.map(world => (
            <WorldRow
              key={world.id}
              world={world}
              selected={world.id === selectedWorldId}
              onSelect={() => onSelectWorld(world.id)}
              onPlay={() => onPlayWorld(world.id)}
            />
          ))}
        </div>
      )}

      {panelMode === 'rename' && selected && (
        <div style={{ marginBottom: 12 }}>
          <SectionLabel>NEUER NAME</SectionLabel>
          <TextInput
            label="Neuer Name der Welt"
            value={renameValue}
            maxLength={32}
            autoFocus
            onChange={setRenameValue}
            onEnter={() => { onRenameWorld(selected.id, renameValue); setPanelMode('list'); }}
          />
          <BtnRow style={{ marginTop: 10 }}>
            <Btn label="ABBRECHEN" onAction={() => setPanelMode('list')} />
            <Btn label="SPEICHERN" variant="primary" disabled={!renameValue.trim()} onAction={() => { onRenameWorld(selected.id, renameValue); setPanelMode('list'); }} />
          </BtnRow>
        </div>
      )}

      {panelMode === 'delete' && selected && (
        <div style={{ marginBottom: 12 }}>
          <Notice tone="warn" style={{ marginBottom: 10 }}>
            „{selected.name}“ wird endgültig gelöscht. Das kann nicht rückgängig gemacht werden.
            Exportiere die Welt vorher, wenn du sie behalten möchtest.
          </Notice>
          <BtnRow>
            <Btn label="ABBRECHEN" onAction={() => setPanelMode('list')} />
            <Btn label="ENDGÜLTIG LÖSCHEN" variant="danger" onAction={() => { onDeleteWorld(selected.id); setPanelMode('list'); }} />
          </BtnRow>
        </div>
      )}

      {panelMode === 'list' && (
        <>
          <BtnRow>
            <Btn label="SPIELEN" variant="primary" disabled={!selected} onAction={() => selected && onPlayWorld(selected.id)} />
            <Btn label="NEUE WELT" onAction={go('create')} />
            <Btn label="ALS WEB-WELT HOSTEN" variant="info" size="sm" disabled={!selected || !account} onAction={() => selected && account && onHostWorld(selected.id)} />
            <Btn label="UMBENENNEN" size="sm" disabled={!selected} onAction={() => { if (selected) { setRenameValue(selected.name); setPanelMode('rename'); } }} />
            <Btn label="EXPORTIEREN" size="sm" disabled={!selected} onAction={() => selected && onExportWorld(selected.id)} />
            <Btn label="LÖSCHEN" size="sm" variant="danger" disabled={!selected} onAction={() => setPanelMode('delete')} />
          </BtnRow>
          <BtnRow columns={1} style={{ marginTop: 9 }}>
            <Btn label="WELTDATEI IMPORTIEREN" size="sm" onAction={() => fileInputRef.current?.click()} />
            <Btn label="ZURÜCK" onAction={go('title')} />
          </BtnRow>
        </>
      )}

      <input
        ref={fileInputRef}
        type="file"
        accept=".tipeworld,.tipworld"
        onChange={event => {
          const file = event.target.files?.[0];
          if (file) onImportFile(file);
          event.target.value = '';
        }}
        style={{ display: 'none' }}
      />
      {worldMessage && <Notice tone="warn" style={{ marginTop: 10 }}>{worldMessage}</Notice>}
      {multiplayerStatus && multiplayerRole === 'host' && !multiplayerCode && (
        <Notice tone="warn" style={{ marginTop: 10 }}>{multiplayerStatus}</Notice>
      )}
    </Panel>
  );

  // ── Neue Welt ──────────────────────────────────────────────────────────────
  const createView = (
    <Panel title="NEUE WELT">
      <SectionLabel>NAME</SectionLabel>
      <div style={{ marginBottom: 16 }}>
        <TextInput label="Name der Welt" value={form.name} maxLength={32} onChange={name => setForm(previous => ({ ...previous, name }))} />
      </div>

      <SectionLabel>SEED (LEER LASSEN = ZUFÄLLIG)</SectionLabel>
      <div style={{ marginBottom: 16 }}>
        <TextInput label="Seed der Welt" value={form.seedText} maxLength={24} placeholder="zum Beispiel 12345 oder ein Wort" onChange={seedText => setForm(previous => ({ ...previous, seedText }))} />
      </div>

      <SectionLabel>SPIELMODUS</SectionLabel>
      <BtnRow style={{ marginBottom: 16 }}>
        {(['CREATIVE', 'SURVIVAL'] as const).map(mode => (
          <Btn key={mode} label={mode === 'CREATIVE' ? 'KREATIV' : 'SURVIVAL'} variant={form.mode === mode ? 'selected' : 'default'} ariaPressed={form.mode === mode}
            onAction={() => setForm(previous => ({ ...previous, mode }))} />
        ))}
      </BtnRow>

      <SectionLabel>WELTTYP</SectionLabel>
      <BtnRow style={{ marginBottom: 20 }}>
        {([
          { type: 'normal' as const, label: 'NORMAL', description: 'Biom, Berge und Landschaften' },
          { type: 'superflat' as const, label: 'SUPERFLACH', description: 'Komplett flache Graswelt' },
        ]).map(world => (
          <Btn key={world.type} variant={form.worldType === world.type ? 'selected' : 'default'} ariaPressed={form.worldType === world.type}
            style={{ minHeight: 76, padding: '9px 7px' }}
            onAction={() => setForm(previous => ({ ...previous, worldType: world.type }))}>
            <span style={{ display: 'block', fontSize: 13, letterSpacing: 1, marginBottom: 5 }}>{world.label}</span>
            <span style={{ display: 'block', fontSize: 10, lineHeight: 1.35, color: '#ddd' }}>{world.description}</span>
          </Btn>
        ))}
      </BtnRow>

      <BtnRow>
        <Btn label="ZURÜCK" onAction={go('worlds')} />
        <Btn label="WELT ERSTELLEN" variant="primary" onAction={() => onCreateWorld(form, false)} />
      </BtnRow>
      <Btn label="ALS WEB-WELT ERSTELLEN" variant="info" disabled={!account} onAction={() => account && onCreateWorld(form, true)} style={{ width: '100%', marginTop: 10 }} />
      <div style={{ marginTop: 5, color: '#d5e8cd', fontSize: 10, lineHeight: 1.4, textAlign: 'center' }}>
        Weltberechnung auf deinem PC · 6-stelliger Beitrittscode
      </div>
      {multiplayerStatus && multiplayerRole === 'host' && !multiplayerCode && (
        <Notice tone="warn" style={{ marginTop: 8, textAlign: 'center' }}>{multiplayerStatus}</Notice>
      )}
    </Panel>
  );

  // ── Multiplayer ────────────────────────────────────────────────────────────
  const multiplayerView = (
    <Panel title="MULTIPLAYER" width={390}>
      <Btn
        label="24/7 SERVER BEITRETEN"
        variant="primary"
        disabled={!account}
        onAction={joinOfficialServer}
        style={{ width: '100%', marginBottom: 14 }}
      />
      <div style={{ fontSize: 12, lineHeight: 1.5, color: '#ddd', textAlign: 'center', marginBottom: 12 }}>
        Oder gib den sechsstelligen Code einer privaten Web-Welt ein:
      </div>
      <TextInput label="Sechsstelliger Web-Welt-Code" value={joiningCode} inputMode="numeric" centered big disabled={!account}
        onChange={value => onJoiningCodeChange(value.replace(/\D/g, '').slice(0, 6))}
        onEnter={() => { if (account && joiningCode.length === 6) onJoin(); }} />
      <BtnRow style={{ marginTop: 14 }}>
        <Btn label="ZURÜCK" onAction={go('title')} />
        <Btn label="BEITRETEN" variant="primary" disabled={!account || joiningCode.length !== 6} onAction={() => account && onJoin()} />
      </BtnRow>
      {!account && <Notice tone="warn" style={{ marginTop: 12, textAlign: 'center' }}>Bitte anmelden für Multiplayer.</Notice>}
      <div style={{ marginTop: 14, fontSize: 11, lineHeight: 1.5, color: '#bbb', textAlign: 'center' }}>
        Eigene Welt hosten: Singleplayer → Welt wählen → „Als Web-Welt hosten“.
      </div>
      {multiplayerStatus && <Notice style={{ marginTop: 12, textAlign: 'center' }}>{multiplayerStatus}</Notice>}
    </Panel>
  );

  // ── Verlinkungen ───────────────────────────────────────────────────────────
  const linksView = (
    <Panel title="VERLINKUNGEN" style={{ textAlign: 'center' }}>
      <p style={{ margin: '0 0 16px', fontSize: 13, lineHeight: 1.6, color: '#e5e5e5' }}>
        Möchtest du einen Fehler melden, mehr über TipeCraft erfahren oder den Quellcode ansehen?
        Im GitHub-Projekt findest du Informationen zum Spiel und kannst Fehler melden.
      </p>
      <a
        href="https://github.com/TipeCraft-web/TipeCraft"
        target="_blank"
        rel="noopener noreferrer"
        style={{ display: 'inline-block', marginBottom: 18, color: '#c8f3b8', fontSize: 14, lineHeight: 1.5, overflowWrap: 'anywhere', textDecoration: 'underline', textUnderlineOffset: 3 }}
      >https://github.com/TipeCraft-web/TipeCraft</a>
      <Btn label="ZURÜCK" onAction={go('title')} style={{ width: '100%' }} />
    </Panel>
  );

  return (
    <div
      data-no-look="1"
      style={{
        position: 'absolute', inset: 0, zIndex: 100,
        backgroundImage: `linear-gradient(180deg, rgba(8,16,28,0.1) 0%, rgba(8,12,20,0.58) 100%), url(${startBackgroundUrl})`,
        backgroundSize: 'cover', backgroundPosition: 'center',
        display: 'flex', alignItems: 'center', justifyContent: 'center',
        flexDirection: 'column', color: '#fff', cursor: 'default',
        fontFamily: MENU_FONT, padding: 24, boxSizing: 'border-box',
      }}
    >
      <MenuStyles />
      {(loading || screen === 'title') && (
        <>
          <div style={{ fontSize: 'clamp(36px, 7vw, 60px)', fontWeight: 'bold', color: '#fff', textShadow: '3px 4px 0 rgba(0,0,0,0.55), 0 0 22px rgba(0,0,0,0.7)', letterSpacing: 4, marginBottom: 8 }}>
            TipeCraft
          </div>
          <div style={{ fontSize: 13, color: '#f0f0f0', textShadow: '1px 2px 0 #000', marginBottom: 28, letterSpacing: 1, textAlign: 'center' }}>
            {loading ? loadingText : '226 Blöcke · 10 Biome · Crafting · Mobs · Tag/Nacht · Chat'}
          </div>
        </>
      )}
      {loading
        ? loadingView
        : screen === 'title' ? titleView
        : screen === 'worlds' ? worldsView
        : screen === 'create' ? createView
        : screen === 'multiplayer' ? multiplayerView
        : screen === 'links' ? linksView
        : (
          <GameOptionsPanel {...options} onBack={go('title')} />
        )}
      {!loading && screen === 'title' && (
        <Btn
          size="sm"
          variant="plain"
          label="DATENSCHUTZ & SUPPORT"
          onAction={() => setSupportOpen(true)}
          style={{ position: 'absolute', left: 16, bottom: 14, padding: '11px 13px', zIndex: 110 }}
        />
      )}
      <AccountPanel
        account={account}
        token={accountToken}
        onAuthenticated={onAuthenticated}
        onLogout={onLogout}
      />
      {supportOpen && (
        <SupportPanel
          account={account}
          token={accountToken}
          onClose={() => setSupportOpen(false)}
        />
      )}
    </div>
  );
}
