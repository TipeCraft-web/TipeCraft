import { useEffect, useRef, useState, type FormEvent } from 'react';
import type { AuthAccount } from './account';
import { Btn, BtnRow, MENU_FONT, Panel } from './MenuUI';

interface AccountRow {
  id: string;
  username: string;
  is_admin: boolean;
  is_banned: boolean;
  ban_reason: string | null;
  last_online: string | null;
  total_playtime_seconds: number;
}

interface SupportTicket {
  id: number;
  username: string;
  category: string;
  message: string;
  admin_reply: string | null;
  status: 'open' | 'closed';
  created_at: string;
}

interface ApiResponse {
  account?: AuthAccount;
  token?: string;
  error?: string;
  accounts?: AccountRow[];
  tickets?: SupportTicket[];
  openCount?: number;
}

interface Props {
  account: AuthAccount | null;
  token: string | null;
  onAuthenticated: (account: AuthAccount, token: string) => void;
  onLogout: () => void;
}

type Panel = 'closed' | 'auth' | 'accounts' | 'support';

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
  const [supportTickets, setSupportTickets] = useState<SupportTicket[]>([]);
  const [openTicketCount, setOpenTicketCount] = useState(0);
  const [replyDrafts, setReplyDrafts] = useState<Record<number, string>>({});
  const formRef = useRef<HTMLFormElement>(null);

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

  useEffect(() => {
    if (!account?.isAdmin || !token) {
      setOpenTicketCount(0);
      return;
    }
    let active = true;
    void fetch('/api/support-tickets/admin/count', {
      headers: { Authorization: `Bearer ${token}` },
    })
      .then(async response => {
        const data = await response.json() as ApiResponse;
        if (!response.ok) throw new Error(data.error || 'Die Anzahl offener Anfragen konnte nicht geladen werden.');
        return data.openCount ?? 0;
      })
      .then(count => { if (active) setOpenTicketCount(count); })
      .catch(error => {
        if (active) setMessage(error instanceof Error ? error.message : 'Die Anzahl offener Anfragen konnte nicht geladen werden.');
      });
    return () => { active = false; };
  }, [account?.isAdmin, token]);

  useEffect(() => {
    if (panel !== 'support' || !token || !account?.isAdmin) return;
    let active = true;
    setBusy(true);
    setMessage('');
    void fetch('/api/support-tickets/admin', {
      headers: { Authorization: `Bearer ${token}` },
    })
      .then(async response => {
        const data = await response.json() as ApiResponse;
        if (!response.ok) throw new Error(data.error || 'Die Support-Anfragen konnten nicht geladen werden.');
        return data.tickets ?? [];
      })
      .then(tickets => {
        if (!active) return;
        setSupportTickets(tickets);
        setOpenTicketCount(tickets.filter(ticket => ticket.status === 'open').length);
        setReplyDrafts(Object.fromEntries(tickets.map(ticket => [ticket.id, ticket.admin_reply ?? ''])));
      })
      .catch(error => {
        if (active) setMessage(error instanceof Error ? error.message : 'Die Support-Anfragen konnten nicht geladen werden.');
      })
      .finally(() => { if (active) setBusy(false); });
    return () => { active = false; };
  }, [panel, token, account?.isAdmin]);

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

  const refreshAccounts = () => {
    if (!token) return;
    setBusy(true);
    setMessage('');
    void fetch('/api/accounts', { headers: { Authorization: `Bearer ${token}` } })
      .then(async response => {
        const data = await response.json() as ApiResponse;
        if (!response.ok) throw new Error(data.error || 'Die Account-Liste konnte nicht geladen werden.');
        setAccounts(data.accounts ?? []);
      })
      .catch(error => setMessage(error instanceof Error ? error.message : 'Die Account-Liste konnte nicht geladen werden.'))
      .finally(() => setBusy(false));
  };

  const refreshSupportTickets = async () => {
    if (!token) return;
    const response = await fetch('/api/support-tickets/admin', {
      headers: { Authorization: `Bearer ${token}` },
    });
    const data = await response.json() as ApiResponse;
    if (!response.ok) throw new Error(data.error || 'Die Support-Anfragen konnten nicht geladen werden.');
    const tickets = data.tickets ?? [];
    setSupportTickets(tickets);
    setOpenTicketCount(tickets.filter(ticket => ticket.status === 'open').length);
    setReplyDrafts(Object.fromEntries(tickets.map(ticket => [ticket.id, ticket.admin_reply ?? ''])));
  };

  const updateTicket = async (id: number, updates: { adminReply?: string; status?: 'open' | 'closed' }) => {
    if (!token) return;
    setBusy(true);
    setMessage('');
    try {
      const response = await fetch(`/api/support-tickets/${id}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
        body: JSON.stringify(updates),
      });
      const data = await response.json() as ApiResponse;
      if (!response.ok) throw new Error(data.error || 'Die Support-Anfrage konnte nicht aktualisiert werden.');
      await refreshSupportTickets();
    } catch (error) {
      setMessage(error instanceof Error ? error.message : 'Die Support-Anfrage konnte nicht aktualisiert werden.');
    } finally {
      setBusy(false);
    }
  };

  const removeTicket = async (ticket: SupportTicket) => {
    if (!token || !window.confirm(`Support-Anfrage von ${ticket.username} wirklich löschen?`)) return;
    setBusy(true);
    setMessage('');
    try {
      const response = await fetch(`/api/support-tickets/${ticket.id}`, {
        method: 'DELETE',
        headers: { Authorization: `Bearer ${token}` },
      });
      const data = await response.json() as ApiResponse;
      if (!response.ok) throw new Error(data.error || 'Die Support-Anfrage konnte nicht gelöscht werden.');
      await refreshSupportTickets();
    } catch (error) {
      setMessage(error instanceof Error ? error.message : 'Die Support-Anfrage konnte nicht gelöscht werden.');
    } finally {
      setBusy(false);
    }
  };

  const banAccount = (row: AccountRow) => {
    if (!token || row.is_admin) return;
    const reason = window.prompt('Begründung für den globalen Bann:', row.ban_reason ?? '');
    if (reason === null) return;
    setBusy(true);
    void fetch(`/api/accounts/${encodeURIComponent(row.id)}/ban`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
      body: JSON.stringify({ reason }),
    })
      .then(async response => {
        const data = await response.json() as ApiResponse;
        if (!response.ok) throw new Error(data.error || 'Der Bann konnte nicht gespeichert werden.');
        refreshAccounts();
      })
      .catch(error => setMessage(error instanceof Error ? error.message : 'Der Bann konnte nicht gespeichert werden.'))
      .finally(() => setBusy(false));
  };

  const unbanAccount = (row: AccountRow) => {
    if (!token || row.is_admin) return;
    setBusy(true);
    void fetch(`/api/accounts/${encodeURIComponent(row.id)}/unban`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${token}` },
    })
      .then(async response => {
        const data = await response.json() as ApiResponse;
        if (!response.ok) throw new Error(data.error || 'Der Account konnte nicht entbannt werden.');
        refreshAccounts();
      })
      .catch(error => setMessage(error instanceof Error ? error.message : 'Der Account konnte nicht entbannt werden.'))
      .finally(() => setBusy(false));
  };

  const deleteAccount = (row: AccountRow) => {
    if (!token || row.is_admin) return;
    if (!window.confirm(`Soll der Account „${row.username}“ dauerhaft gelöscht werden?`)) return;
    setBusy(true);
    void fetch(`/api/accounts/${encodeURIComponent(row.id)}`, {
      method: 'DELETE',
      headers: { Authorization: `Bearer ${token}` },
    })
      .then(async response => {
        const data = await response.json() as ApiResponse;
        if (!response.ok) throw new Error(data.error || 'Der Account konnte nicht gelöscht werden.');
        refreshAccounts();
      })
      .catch(error => setMessage(error instanceof Error ? error.message : 'Der Account konnte nicht gelöscht werden.'))
      .finally(() => setBusy(false));
  };

  return (
    <>
      <div
        data-no-look="1"
        style={{
          position: 'absolute', right: 16, bottom: 14, zIndex: 110,
          display: 'flex', alignItems: 'center', justifyContent: 'flex-end',
          flexWrap: 'wrap', gap: 10, maxWidth: 'calc(100% - 32px)',
          color: '#fff', fontFamily: MENU_FONT,
        }}
      >
        {account ? (
          <>
            <span style={{
              padding: '10px 12px', border: '2px solid #d8ffb0',
              background: 'rgba(24,38,26,0.94)', boxShadow: '0 3px 0 rgba(0,0,0,0.72)',
              fontSize: 13, fontWeight: 'bold', letterSpacing: 1,
              overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap',
            }}>{account.username.toLocaleUpperCase()}</span>
            {account.isAdmin && (
              <>
                <Btn
                  size="sm"
                  variant="info"
                  label="ADMIN: ACCOUNTS"
                  onAction={() => { setMessage(''); setPanel('accounts'); }}
                  style={{ padding: '11px 13px', letterSpacing: 1 }}
                />
                <Btn
                  size="sm"
                  variant="info"
                  label={`SUPPORT-ANFRAGEN (${openTicketCount})`}
                  onAction={() => { setMessage(''); setPanel('support'); }}
                  style={{ padding: '11px 13px', letterSpacing: 1 }}
                />
              </>
            )}
            <Btn size="sm" variant="plain" label="ABMELDEN" onAction={onLogout} style={{ padding: '11px 13px' }} />
          </>
        ) : (
          <Btn
            size="sm"
            variant="primary"
            label="ANMELDEN / REGISTRIEREN"
            onAction={() => { setMessage(''); setPanel('auth'); }}
            style={{ padding: '12px 15px', letterSpacing: 1 }}
          />
        )}
      </div>

      {panel !== 'closed' && (
        <div
          data-no-look="1"
          role="dialog"
          aria-modal="true"
          aria-label={panel === 'accounts' ? 'Account-Liste' : panel === 'support' ? 'Support-Anfragen' : 'Anmelden oder Registrieren'}
          style={{
            position: 'absolute', inset: 0, zIndex: 130,
            display: 'flex', alignItems: 'center', justifyContent: 'center',
            padding: 18, background: 'rgba(0,0,0,0.74)',
            fontFamily: MENU_FONT, color: '#fff',
          }}
        >
          <Panel
            width={560}
            title={panel === 'accounts'
              ? 'REGISTRIERTE ACCOUNTS'
              : panel === 'support'
                ? `SUPPORT-ANFRAGEN (${openTicketCount} OFFEN)`
                : mode === 'login' ? 'ANMELDEN' : 'ACCOUNT ERSTELLEN'}
            onClose={() => setPanel('closed')}
            style={{ background: 'rgba(30,30,30,0.97)', border: '2px solid #efffdc', boxShadow: '0 5px 0 rgba(0,0,0,0.78)' }}
          >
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
                        <th style={{ padding: 8, borderBottom: '1px solid #8da78a' }}>Aktionen</th>
                      </tr></thead>
                      <tbody>{accounts.map(item => (
                        <tr key={item.username} style={item.is_banned ? { background: 'rgba(150,45,35,0.22)' } : undefined}>
                          <td style={{ padding: 8, borderBottom: '1px solid #465447' }}>
                            {item.username}{item.is_banned ? ' · GEBANNT' : ''}
                            {item.ban_reason ? <div style={{ color: '#ffb2a5', fontSize: 10, marginTop: 3 }}>{item.ban_reason}</div> : null}
                          </td>
                          <td style={{ padding: 8, borderBottom: '1px solid #465447' }}>
                            {item.last_online ? new Date(item.last_online).toLocaleString('de-DE') : 'Noch nie'}
                          </td>
                          <td style={{ padding: 8, borderBottom: '1px solid #465447', whiteSpace: 'nowrap' }}>
                            {formatPlaytime(item.total_playtime_seconds)}
                          </td>
                          <td style={{ padding: 8, borderBottom: '1px solid #465447' }}>
                            {!item.is_admin ? (
                              <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
                                {item.is_banned ? (
                                  <Btn size="sm" variant="selected" label="ENTBANNEN" onAction={() => unbanAccount(item)} style={{ padding: '7px 8px', fontSize: 10 }} />
                                ) : (
                                  <Btn size="sm" variant="danger" label="BANNEN" onAction={() => banAccount(item)} style={{ padding: '7px 8px', fontSize: 10 }} />
                                )}
                                <Btn size="sm" variant="danger" label="LÖSCHEN" onAction={() => deleteAccount(item)} style={{ padding: '7px 8px', fontSize: 10 }} />
                              </div>
                            ) : (
                              <span style={{ color: '#d8ffb0', fontSize: 10 }}>ADMIN</span>
                            )}
                          </td>
                        </tr>
                      ))}</tbody>
                    </table>
                  </div>
                )}
              </>
            ) : panel === 'support' ? (
              <>
                {busy && <p>Support-Anfragen werden geladen …</p>}
                {!busy && supportTickets.length === 0 && !message && (
                  <p style={{ color: '#ccc', textAlign: 'center', fontSize: 13 }}>Es gibt noch keine Support-Anfragen.</p>
                )}
                {!busy && supportTickets.length > 0 && (
                  <div className="tc-scroll" style={{ display: 'grid', gap: 12, maxHeight: '60dvh', overflowY: 'auto', paddingRight: 4 }}>
                    {supportTickets.map(ticket => (
                      <article key={ticket.id} style={{
                        padding: 13, background: 'rgba(0,0,0,0.42)',
                        border: `2px solid ${ticket.status === 'open' ? '#d9bc65' : '#78946a'}`,
                        boxShadow: '0 3px 0 rgba(0,0,0,0.65)',
                      }}>
                        <div style={{ display: 'flex', justifyContent: 'space-between', flexWrap: 'wrap', gap: 6, fontSize: 11, color: '#ddd' }}>
                          <strong>{ticket.username} · {ticket.category}</strong>
                          <span>{new Date(ticket.created_at).toLocaleString('de-DE')} · {ticket.status === 'open' ? 'OFFEN' : 'ERLEDIGT'}</span>
                        </div>
                        <p style={{ margin: '10px 0', fontSize: 13, lineHeight: 1.55, whiteSpace: 'pre-wrap', overflowWrap: 'anywhere' }}>
                          {ticket.message}
                        </p>
                        <label style={{ display: 'grid', gap: 6, fontSize: 11, letterSpacing: 1 }}>
                          ANTWORT
                          <textarea
                            value={replyDrafts[ticket.id] ?? ''}
                            onChange={event => setReplyDrafts(previous => ({ ...previous, [ticket.id]: event.target.value }))}
                            maxLength={1000}
                            rows={3}
                            style={{ ...accountInputStyle, resize: 'vertical', fontSize: 12, letterSpacing: 0 }}
                          />
                        </label>
                        <div style={{ display: 'flex', gap: 7, flexWrap: 'wrap', marginTop: 10 }}>
                          <Btn
                            size="sm"
                            variant="primary"
                            label="ANTWORT SPEICHERN"
                            disabled={busy || (replyDrafts[ticket.id] ?? '').length > 1000}
                            onAction={() => { void updateTicket(ticket.id, { adminReply: replyDrafts[ticket.id] ?? '' }); }}
                          />
                          <Btn
                            size="sm"
                            variant={ticket.status === 'open' ? 'selected' : 'info'}
                            label={ticket.status === 'open' ? 'ALS ERLEDIGT MARKIEREN' : 'WIEDER ÖFFNEN'}
                            disabled={busy}
                            onAction={() => { void updateTicket(ticket.id, { status: ticket.status === 'open' ? 'closed' : 'open' }); }}
                          />
                          <Btn
                            size="sm"
                            variant="danger"
                            label="LÖSCHEN"
                            disabled={busy}
                            onAction={() => { void removeTicket(ticket); }}
                          />
                        </div>
                      </article>
                    ))}
                  </div>
                )}
              </>
            ) : (
              <form ref={formRef} onSubmit={event => { void submit(event); }} style={{ display: 'grid', gap: 15 }}>
                <label style={{ display: 'grid', gap: 7, fontSize: 13, letterSpacing: 1 }}>
                  Benutzername
                  <input
                    className="tc-field"
                    style={accountInputStyle}
                    value={username}
                    onChange={event => setUsername(event.target.value)}
                    autoComplete="username"
                    required
                    maxLength={16}
                  />
                  {mode === 'register' && (
                    <span style={{ fontSize: 11, lineHeight: 1.45, letterSpacing: 0, color: '#ddd' }}>
                      Bitte verwende keinen echten Namen als Benutzernamen.
                    </span>
                  )}
                </label>
                <label style={{ display: 'grid', gap: 7, fontSize: 13, letterSpacing: 1 }}>
                  Passwort
                  <input
                    className="tc-field"
                    style={accountInputStyle}
                    type="password"
                    value={password}
                    onChange={event => setPassword(event.target.value)}
                    autoComplete={mode === 'register' ? 'new-password' : 'current-password'}
                    required
                  />
                </label>
                {mode === 'register' && (
                  <label style={{ display: 'flex', alignItems: 'flex-start', gap: 9, fontSize: 12, lineHeight: 1.55 }}>
                    <input type="checkbox" checked={ageConfirmed} onChange={event => setAgeConfirmed(event.target.checked)} />
                    Ich bin mindestens 13 Jahre alt oder habe die Erlaubnis meiner Eltern, Multiplayer zu spielen.
                  </label>
                )}
                <BtnRow columns={2}>
                  <Btn
                    variant={mode === 'login' ? 'selected' : 'plain'}
                    label="ANMELDEN"
                    disabled={busy}
                    onAction={() => { setMode('login'); setMessage(''); }}
                    style={{ padding: '12px 10px', fontSize: 12 }}
                  />
                  <Btn
                    variant={mode === 'register' ? 'selected' : 'plain'}
                    label="REGISTRIEREN"
                    disabled={busy}
                    onAction={() => {
                      setMode('register');
                      setMessage('');
                    }}
                    style={{ padding: '12px 10px', fontSize: 12 }}
                  />
                </BtnRow>
                <Btn
                  variant="primary"
                  label={busy ? 'BITTE WARTEN …' : mode === 'register' ? 'ACCOUNT ERSTELLEN' : 'ANMELDEN'}
                  disabled={busy || (mode === 'register' && !ageConfirmed)}
                  onAction={() => formRef.current?.requestSubmit()}
                  style={{ width: '100%', padding: '13px 10px', marginTop: 2 }}
                />
              </form>
            )}

            {message && <p role="alert" style={{ color: '#ffb2a5', fontSize: 12 }}>{message}</p>}
          </Panel>
        </div>
      )}
    </>
  );
}

const accountInputStyle = {
  width: '100%',
  boxSizing: 'border-box' as const,
  padding: '12px 13px',
  border: '2px solid #eee',
  borderRadius: 0,
  background: '#151515',
  color: '#fff',
  boxShadow: 'inset 2px 2px 0 rgba(0,0,0,0.7)',
  fontFamily: MENU_FONT,
  fontSize: 15,
  letterSpacing: 1,
  outlineColor: '#84c86c',
};
