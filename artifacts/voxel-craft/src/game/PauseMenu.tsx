import type { ComponentProps } from 'react';
import GameOptionsPanel from './GameOptionsPanel';
import { Btn, MENU_FONT, MenuStyles, Notice } from './MenuUI';
import type { MultiplayerRole } from './multiplayer';

export type SaveState = 'idle' | 'saving' | 'saved' | 'error' | 'unavailable';

type OptionsProps = Omit<ComponentProps<typeof GameOptionsPanel>, 'onBack' | 'embedded'>;

interface PauseMenuProps {
  worldName: string | null;
  multiplayerRole: MultiplayerRole | null;
  saveState: SaveState;
  saveMessage: string;
  exporting: boolean;
  archiveMessage: string;
  optionsOpen: boolean;
  onOptionsOpenChange: (open: boolean) => void;
  options: OptionsProps;
  onResume: () => void;
  onSave: () => void;
  onExport: () => void;
  onQuit: () => void;
}

export default function PauseMenu({
  worldName, multiplayerRole, saveState, saveMessage, exporting, archiveMessage,
  optionsOpen, onOptionsOpenChange, options, onResume, onSave, onExport, onQuit,
}: PauseMenuProps) {
  const isGuest = multiplayerRole === 'guest';
  const canSave = !isGuest && saveState !== 'unavailable' && worldName !== null;

  const status = isGuest
    ? 'Gäste speichern die Welt nicht. Der Host verwaltet sie.'
    : saveState === 'unavailable' || worldName === null
      ? 'Diese Welt wird nicht im Browser gespeichert. Exportiere sie als Datei, um sie zu behalten.'
      : saveState === 'saving' ? 'Speichert …'
      : saveState === 'saved' ? 'Gespeichert.'
      : saveState === 'error' ? saveMessage || 'Speichern fehlgeschlagen.'
      : 'Die Welt wird automatisch gespeichert.';

  return (
    <div
      data-no-look="1"
      onClick={event => event.stopPropagation()}
      onTouchStart={event => event.stopPropagation()}
      style={{
        position: 'absolute', inset: 0, zIndex: 120, padding: 20, boxSizing: 'border-box',
        display: 'flex', alignItems: 'center', justifyContent: 'center',
        background: 'rgba(0,0,0,0.72)', color: '#fff',
        fontFamily: MENU_FONT, touchAction: 'manipulation',
      }}
    >
      <MenuStyles />
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby="pause-menu-title"
        style={{
          width: 'min(400px, 92vw)', padding: 22, boxSizing: 'border-box',
          display: 'flex', flexDirection: 'column', alignItems: 'stretch', gap: 11,
          background: 'rgba(30,30,30,0.96)', border: '2px solid #eee',
          boxShadow: '0 4px 0 rgba(0,0,0,0.7)',
          maxHeight: 'calc(100dvh - 40px)', overflowY: 'auto',
        }}
      >
        {optionsOpen ? (
          <>
            <div id="pause-menu-title" style={{ fontSize: 22, letterSpacing: 2, textAlign: 'center', marginBottom: 6 }}>OPTIONS</div>
            <GameOptionsPanel {...options} embedded onBack={() => onOptionsOpenChange(false)} />
          </>
        ) : (
          <>
            <div id="pause-menu-title" style={{ fontSize: 22, letterSpacing: 2, textAlign: 'center' }}>PAUSE</div>
            {worldName && (
              <div style={{ fontSize: 12, color: '#ccc', textAlign: 'center', marginBottom: 6, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap', flexShrink: 0 }}>
                {worldName}
              </div>
            )}
            <Btn label="FORTSETZEN" variant="primary" onAction={onResume} style={{ padding: '12px 10px', fontSize: 15 }} />
            <Btn label={saveState === 'saving' ? 'SPEICHERT …' : 'JETZT SPEICHERN'} variant="info" disabled={!canSave || saveState === 'saving'} onAction={onSave} />
            <Notice tone={saveState === 'error' ? 'error' : 'info'} style={{ textAlign: 'center' }}>{status}</Notice>
            <Btn label={exporting ? 'EXPORTIERT …' : 'WELT EXPORTIEREN (.tipeworld)'} disabled={exporting} onAction={onExport} />
            {archiveMessage && <Notice tone="warn" style={{ textAlign: 'center' }}>{archiveMessage}</Notice>}
            <Btn label="OPTIONS" onAction={() => onOptionsOpenChange(true)} />
            <Btn label="TO TITLE SCREEN" onAction={onQuit} style={{ borderColor: '#aaa' }} />
            <div style={{ marginTop: 2, fontSize: 11, color: '#ddd', textAlign: 'center' }}>TAB — FORTSETZEN</div>
          </>
        )}
      </div>
    </div>
  );
}

// Kleine Anzeige oben links, wenn gespeichert wird
export function SaveIndicator({ state, message }: { state: SaveState; message: string }) {
  if (state !== 'saving' && state !== 'saved' && state !== 'error') return null;
  const text = state === 'saving' ? 'Speichert …' : state === 'saved' ? 'Gespeichert' : message || 'Speichern fehlgeschlagen';
  return (
    <div
      role="status"
      style={{
        position: 'absolute', top: 14, left: 10, zIndex: 33, maxWidth: '40vw',
        padding: '5px 9px', fontFamily: MENU_FONT, fontSize: 11, pointerEvents: 'none',
        background: state === 'error' ? 'rgba(90,20,12,0.88)' : 'rgba(20,28,20,0.82)',
        border: `1px solid ${state === 'error' ? '#ff9b67' : 'rgba(180,230,170,0.7)'}`,
        color: state === 'error' ? '#ffe0c8' : '#e4ffe0',
      }}
    >{text}</div>
  );
}
