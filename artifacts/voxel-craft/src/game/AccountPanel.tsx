import { useEffect, useState, type FormEvent } from 'react';
import type { AuthAccount } from './account';

interface AccountRow {
  username: string;
  last_online: string | null;
  total_playtime_seconds: number;
}

interface ApiResponse {
  account?: AuthAccount;
  token?: string;
  error?: string;
  accounts?: AccountRow[];
}

interface Props {
  account: AuthAccount | null;
  token: string | null;
  onAuthenticated: (account: AuthAccount, token: string) => void;
  onLogout: () => void;
}

type Panel = 'closed' | 'auth' | 'accounts';

function formatPlaytime(seconds: number): string {
  const totalMinutes = Math.floor(seconds / 60);
  return `${Math.floor(totalMinutes / 60)} Std. ${totalMinutes % 60} Min.`;
}

export default function AccountPanel({ account, token, onAuthenticated, onLogout }: Props) {
  const [panel, setPanel] = useState<Panel>('closed');
  const [mode, setMode] = useState<'login' | 'register'>('login');
  const [username, setUsername] = useState('');
  const [password, setPassword] = useState('');
  const [ageConfirmed, setAgeConfirmed] = useState(false);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState('');
  const [accounts, setAccounts] = useState<AccountRow[]>([]);

  useEffect(() => {
    if (panel !== 'accounts' || !token) return;
    let active = true;
    setBusy(true);
    setMessage('');
    void fetch('/api/accounts', { headers: { Authorization: `Bearer ${token}` } })
      .then(async response => {
        const data = await response.json() as ApiResponse;
        if (!response.ok) throw new Error(data.error || 'Die Account-Liste konnte nicht geladen werden.');
        return data.accounts ?? [];
      })
      .then(result => {
        if (active) setAccounts(result);
      })
      .catch(error => {
        if (active) setMessage(error instanceof Error ? error.message : 'Die Account-Liste konnte nicht geladen werden.');
      })
      .finally(() => {
        if (active) setBusy(false);
      });
    return () => { active = false; };
  }, [panel, token]);

  const submit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    setMessage('');
    if (mode === 'register' && !ageConfirmed) {
      setMessage('Bitte bestätige die Alters- oder Elternerlaubnis.');
      return;
    }

    setBusy(true);
    try {
      const response = await fetch(`/api/auth/${mode === 'register' ? 'register' : 'login'}`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          username,
          password,
          ...(mode === 'register' ? { ageConfirmed } : {}),
        }),
      });
      const data = await response.json() as ApiResponse;
      if (!response.ok || !data.account || !data.token) {
        throw new Error(data.error || 'Die Anmeldung ist fehlgeschlagen.');
      }
      onAuthenticated(data.account, data.token);
      setPassword('');
      setMessage('');
      setPanel('closed');
    } catch (error) {
      setMessage(error instanceof Error ? error.message : 'Die Anmeldung ist fehlgeschlagen.');
    } finally {
      setBusy(false);
    }
  };

  return (
    <>
      <div
        data-no-look="1"
        style={{
          position: 'absolute', right: 16, bottom: 14, zIndex: 110,
          display: 'flex', alignItems: 'center', gap: 8, maxWidth: 'calc(100% - 32px)',
          padding: '7px 9px', borderRadius: 6, color: '#fff',
          background: 'rgba(0,0,0,0.68)', border: '1px solid rgba(255,255,255,0.32)',
          font: '12px "Courier New", monospace',
        }}
      >
        {account ? (
          <>
            <span style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{account.username}</span>
            {account.isAdmin && <button type="button" onClick={() => { setMessage(''); setPanel('accounts'); }}>Admin: Accounts</button>}
            <button type="button" onClick={onLogout}>Abmelden</button>
          </>
        ) : (
          <button type="button" onClick={() => { setMessage(''); setPanel('auth'); }}>
            Anmelden / Registrieren
          </button>
        )}
      </div>

      {panel !== 'closed' && (
        <div
          data-no-look="1"
          role="dialog"
          aria-modal="true"
          aria-label={panel === 'accounts' ? 'Account-Liste' : 'Anmelden oder Registrieren'}
          style={{
            position: 'absolute', inset: 0, zIndex: 130,
            display: 'flex', alignItems: 'center', justifyContent: 'center',
            padding: 18, background: 'rgba(0,0,0,0.74)',
            fontFamily: '"Courier New", monospace', color: '#fff',
          }}
        >
          <section style={{
            width: 'min(560px, 94vw)', maxHeight: '85vh', overflow: 'auto',
            padding: 20, border: '2px solid #d5efc4', borderRadius: 8,
            background: '#18251d', boxShadow: '0 12px 40px rgba(0,0,0,0.65)',
          }}>
            <header style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 12, marginBottom: 16 }}>
              <strong style={{ fontSize: 17 }}>{panel === 'accounts' ? 'REGISTRIERTE ACCOUNTS' : mode === 'login' ? 'ANMELDEN' : 'ACCOUNT ERSTELLEN'}</strong>
              <button type="button" aria-label="Schließen" onClick={() => setPanel('closed')}>Schließen</button>
            </header>

            {panel === 'accounts' ? (
              <>
                {busy && <p>Accounts werden geladen …</p>}
                {!busy && !message && (
                  <div style={{ overflowX: 'auto' }}>
                    <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: 12, textAlign: 'left' }}>
                      <thead><tr>
                        <th style={{ padding: 8, borderBottom: '1px solid #8da78a' }}>Benutzername</th>
                        <th style={{ padding: 8, borderBottom: '1px solid #8da78a' }}>Zuletzt online</th>
                        <th style={{ padding: 8, borderBottom: '1px solid #8da78a' }}>Spielzeit</th>
                      </tr></thead>
                      <tbody>{accounts.map(item => (
                        <tr key={item.username}>
                          <td style={{ padding: 8, borderBottom: '1px solid #465447' }}>{item.username}</td>
                          <td style={{ padding: 8, borderBottom: '1px solid #465447' }}>
                            {item.last_online ? new Date(item.last_online).toLocaleString('de-DE') : 'Noch nie'}
                          </td>
                          <td style={{ padding: 8, borderBottom: '1px solid #465447', whiteSpace: 'nowrap' }}>
                            {formatPlaytime(item.total_playtime_seconds)}
                          </td>
                        </tr>
                      ))}</tbody>
                    </table>
                  </div>
                )}
              </>
            ) : (
              <form onSubmit={event => { void submit(event); }} style={{ display: 'grid', gap: 12 }}>
                <label style={{ display: 'grid', gap: 5, fontSize: 12 }}>
                  Benutzername
                  <input value={username} onChange={event => setUsername(event.target.value)} autoComplete="username" required maxLength={16} />
                </label>
                <label style={{ display: 'grid', gap: 5, fontSize: 12 }}>
                  Passwort
                  <input type="password" value={password} onChange={event => setPassword(event.target.value)} autoComplete={mode === 'register' ? 'new-password' : 'current-password'} required />
                </label>
                {mode === 'register' && (
                  <label style={{ display: 'flex', alignItems: 'flex-start', gap: 8, fontSize: 12, lineHeight: 1.5 }}>
                    <input type="checkbox" checked={ageConfirmed} onChange={event => setAgeConfirmed(event.target.checked)} />
                    Ich bin mindestens 13 Jahre alt oder habe die Erlaubnis meiner Eltern, Multiplayer zu spielen.
                  </label>
                )}
                <button type="submit" disabled={busy || (mode === 'register' && !ageConfirmed)}>
                  {busy ? 'Bitte warten …' : mode === 'register' ? 'Registrieren' : 'Anmelden'}
                </button>
                <button type="button" disabled={busy} onClick={() => {
                  setMode(current => current === 'login' ? 'register' : 'login');
                  setMessage('');
                }}>
                  {mode === 'login' ? 'Neuen Account erstellen' : 'Ich habe bereits einen Account'}
                </button>
              </form>
            )}

            {message && <p role="alert" style={{ color: '#ffb2a5', fontSize: 12 }}>{message}</p>}
          </section>
        </div>
      )}
    </>
  );
}
