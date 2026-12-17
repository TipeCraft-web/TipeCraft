import { useEffect, useState } from 'react';
import { Btn, MENU_FONT, MenuStyles, Panel } from './MenuUI';

export interface ActiveBanInfo {
  username?: string;
  reason: string;
  until: number | null; // Unix-Timestamp in ms oder null für permanent
  bannedBy?: string;
}


export const BAN_STORAGE_KEY = 'tipecraft_active_ban';

export function getActiveBan(): ActiveBanInfo | null {
  try {
    const raw = localStorage.getItem(BAN_STORAGE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as ActiveBanInfo;
    if (parsed.until !== null && Date.now() >= parsed.until) {
      localStorage.removeItem(BAN_STORAGE_KEY);
      return null;
    }
    return parsed;
  } catch {
    return null;
  }
}

export function setActiveBan(info: ActiveBanInfo | null): void {
  try {
    if (!info) localStorage.removeItem(BAN_STORAGE_KEY);
    else localStorage.setItem(BAN_STORAGE_KEY, JSON.stringify(info));
  } catch {
    // Ignore storage errors
  }
}

function formatRemaining(ms: number): string {
  if (ms <= 0) return 'Abgelaufen';
  const totalSec = Math.ceil(ms / 1000);
  const days = Math.floor(totalSec / 86400);
  const hours = Math.floor((totalSec % 86400) / 3600);
  const minutes = Math.floor((totalSec % 3600) / 60);
  const seconds = totalSec % 60;
  const parts: string[] = [];
  if (days > 0) parts.push(`${days}d`);
  if (hours > 0) parts.push(`${hours}h`);
  if (minutes > 0) parts.push(`${minutes}m`);
  if (days === 0 && hours === 0) parts.push(`${seconds}s`);
  return parts.join(' ');
}

interface Props {
  ban: ActiveBanInfo;
  onMainMenu: () => void;
}

export default function BanScreen({ ban, onMainMenu }: Props) {
  const [remaining, setRemaining] = useState<number | null>(() =>
    ban.until !== null ? Math.max(0, ban.until - Date.now()) : null
  );

  useEffect(() => {
    document.exitPointerLock?.();
    if (ban.until === null) return;
    const timer = window.setInterval(() => {
      const left = Math.max(0, ban.until! - Date.now());
      setRemaining(left);
      if (left <= 0) {
        setActiveBan(null);
      }
    }, 1000);
    return () => window.clearInterval(timer);
  }, [ban.until]);

  const expired = ban.until !== null && remaining !== null && remaining <= 0;

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label="Gebannt"
      style={{
        position: 'fixed',
        inset: 0,
        zIndex: 250,
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'center',
        background: 'rgba(25, 0, 0, 0.88)',
        backdropFilter: 'blur(4px)',
        fontFamily: MENU_FONT,
      }}
    >
      <MenuStyles />
      <Panel title="DU WURDEST GEBANNT" width={480}>
        <div style={{ display: 'flex', flexDirection: 'column', gap: 14, textAlign: 'center' }}>
          <div style={{ color: '#ff7777', fontSize: 15, fontWeight: 700 }}>
            Der Zugriff auf den Multiplayer wurde gesperrt.
          </div>

          <div
            style={{
              background: 'rgba(0,0,0,0.45)',
              border: '1px solid rgba(255,100,100,0.35)',
              padding: '12px 14px',
              display: 'flex',
              flexDirection: 'column',
              gap: 8,
              fontSize: 14,
            }}
          >
            <div>
              <span style={{ color: '#aaa' }}>Grund: </span>
              <span style={{ color: '#fff' }}>{ban.reason || 'Verstoß gegen die Serverregeln'}</span>
            </div>
            <div>
              <span style={{ color: '#aaa' }}>Dauer: </span>
              <span style={{ color: expired ? '#86d86d' : '#ffd166', fontWeight: 700 }}>
                {ban.until === null
                  ? 'Permanent'
                  : expired
                    ? 'Bann abgelaufen!'
                    : `Noch ${formatRemaining(remaining ?? 0)}`}
              </span>
            </div>
            {ban.bannedBy && (
              <div style={{ fontSize: 12, color: '#999' }}>
                Ausgesprochen von: {ban.bannedBy}
              </div>
            )}
          </div>

          <Btn
            label={expired ? 'WEITER ZUM HAUPTMENÜ' : 'ZURÜCK ZUM HAUPTMENÜ'}
            variant={expired ? 'primary' : 'danger'}
            onAction={onMainMenu}
            style={{ alignSelf: 'center', minWidth: 220 }}
          />
        </div>
      </Panel>
    </div>
  );
}
