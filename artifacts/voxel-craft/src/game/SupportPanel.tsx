import { useEffect, useRef, useState, type FormEvent } from 'react';
import type { AuthAccount } from './account';
import { Btn, MENU_FONT, MenuStyles, Panel } from './MenuUI';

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
  error?: string;
  ticket?: SupportTicket;
  tickets?: SupportTicket[];
}

interface Props {
  account: AuthAccount | null;
  token: string | null;
  onClose: () => void;
}

const privacyNotice = 'TipeCraft ist ein kostenloses, nicht-kommerzielles Hobby-Projekt. Für den Multiplayer speichern wir nur deinen gewählten Benutzernamen, dein sicher gehashtes Passwort und deine Online-Spielzeit in einer Turso-Datenbank. Bitte verwende keinen echten Namen als Benutzernamen. Singleplayer-Welten bleiben lokal auf deinem Gerät.';

export default function SupportPanel({ account, token, onClose }: Props) {
  const [username, setUsername] = useState(account?.username ?? '');
  const [category, setCategory] = useState('Sonstiges');
  const [message, setMessage] = useState('');
  const [tickets, setTickets] = useState<SupportTicket[]>([]);
  const [showForm, setShowForm] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [success, setSuccess] = useState('');
  const formRef = useRef<HTMLFormElement>(null);

  useEffect(() => {
    setUsername(account?.username ?? '');
  }, [account?.username]);

  useEffect(() => {
    if (!account || !token) return;
    let active = true;
    void fetch('/api/support-tickets/mine', {
      headers: { Authorization: `Bearer ${token}` },
    })
      .then(async response => {
        const data = await response.json() as ApiResponse;
        if (!response.ok) throw new Error(data.error || 'Deine Anfragen konnten nicht geladen werden.');
        return data.tickets ?? [];
      })
      .then(result => { if (active) setTickets(result); })
      .catch(reason => {
        if (active) setError(reason instanceof Error ? reason.message : 'Deine Anfragen konnten nicht geladen werden.');
      });
    return () => { active = false; };
  }, [account, token]);

  const submit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (busy) return;
    setBusy(true);
    setError('');
    setSuccess('');
    try {
      const response = await fetch('/api/support-tickets', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          ...(account && token ? { Authorization: `Bearer ${token}` } : {}),
        },
        body: JSON.stringify({ username: username.trim(), category, message: message.trim() }),
      });
      const data = await response.json() as ApiResponse;
      const createdTicket = data.ticket;
      if (!response.ok || !createdTicket) throw new Error(data.error || 'Die Anfrage konnte nicht gesendet werden.');
      setMessage('');
      setShowForm(false);
      setSuccess('Deine Anfrage wurde gesendet.');
      if (account) setTickets(previous => [createdTicket, ...previous]);
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : 'Die Anfrage konnte nicht gesendet werden.');
    } finally {
      setBusy(false);
    }
  };

  return (
    <div
      data-no-look="1"
      role="dialog"
      aria-modal="true"
      aria-label="Datenschutz und Support"
      style={{
        position: 'absolute', inset: 0, zIndex: 140,
        display: 'flex', alignItems: 'center', justifyContent: 'center',
        padding: 18, background: 'rgba(0,0,0,0.76)',
        fontFamily: MENU_FONT, color: '#fff',
      }}
      onClick={onClose}
    >
      <MenuStyles />
      <Panel
        title="DATENSCHUTZ & SUPPORT"
        width={600}
        onClose={onClose}
        style={{ background: 'rgba(30,30,30,0.98)', border: '2px solid #efffdc' }}
      >
        <div style={{
          padding: 13, marginBottom: 18, background: 'rgba(0,0,0,0.42)',
          border: '2px solid #aaa', fontSize: 12, lineHeight: 1.65, color: '#e8e8e8',
        }}>
          {privacyNotice}
        </div>

        {!showForm ? (
          <Btn
            label="NEUE ANFRAGE STELLEN"
            variant="primary"
            onAction={() => {
              setSuccess('');
              setError('');
              setShowForm(true);
            }}
            style={{ width: '100%', padding: '13px 10px' }}
          />
        ) : (
          <form ref={formRef} onSubmit={event => { void submit(event); }} style={{ display: 'grid', gap: 12 }}>
            <label style={{ display: 'grid', gap: 6, fontSize: 12, letterSpacing: 1 }}>
              KATEGORIE
              <select value={category} onChange={event => setCategory(event.target.value)} style={fieldStyle}>
                <option value="Account löschen">Account löschen</option>
                <option value="Bug melden">Bug melden</option>
                <option value="Spieler melden">Spieler melden</option>
                <option value="Sonstiges">Sonstiges</option>
              </select>
            </label>
            <label style={{ display: 'grid', gap: 6, fontSize: 12, letterSpacing: 1 }}>
              BENUTZERNAME
              <input
                value={username}
                onChange={event => setUsername(event.target.value)}
                style={fieldStyle}
                required
                maxLength={32}
                readOnly={Boolean(account)}
                autoComplete="nickname"
              />
            </label>
            <label style={{ display: 'grid', gap: 6, fontSize: 12, letterSpacing: 1 }}>
              NACHRICHT ({message.length}/1000)
              <textarea
                value={message}
                onChange={event => setMessage(event.target.value)}
                style={{ ...fieldStyle, minHeight: 110, resize: 'vertical', lineHeight: 1.5 }}
                required
                maxLength={1000}
              />
            </label>
            <div style={{ display: 'grid', gridTemplateColumns: '1fr 2fr', gap: 10 }}>
              <Btn
                label="ABBRECHEN"
                disabled={busy}
                onAction={() => {
                  setShowForm(false);
                  setError('');
                }}
                style={{ width: '100%', padding: '13px 10px' }}
              />
              <Btn
                label={busy ? 'WIRD GESENDET …' : 'ANFRAGE ABSENDEN'}
                variant="primary"
                disabled={busy || !message.trim() || !username.trim()}
                onAction={() => formRef.current?.requestSubmit()}
                style={{ width: '100%', padding: '13px 10px' }}
              />
            </div>
          </form>
        )}

        {error && <p role="alert" style={{ color: '#ffb2a5', fontSize: 12 }}>{error}</p>}
        {success && <p role="status" style={{ color: '#b8ee9a', fontSize: 12 }}>{success}</p>}

        {account && (
          <section style={{ marginTop: 22 }}>
            <h2 style={{ margin: '0 0 10px', fontSize: 15, letterSpacing: 1 }}>DEINE ANFRAGEN</h2>
            {tickets.length === 0 ? (
              <p style={{ color: '#ccc', fontSize: 12 }}>Du hast noch keine Support-Anfragen.</p>
            ) : (
              <div className="tc-scroll" style={{ display: 'grid', gap: 9, maxHeight: 220, overflowY: 'auto' }}>
                {tickets.map(ticket => (
                  <article key={ticket.id} style={{
                    padding: 11, background: 'rgba(0,0,0,0.38)',
                    border: `2px solid ${ticket.status === 'open' ? '#d9bc65' : '#78946a'}`,
                    fontSize: 12, lineHeight: 1.5,
                  }}>
                    <div style={{ display: 'flex', justifyContent: 'space-between', gap: 10, color: '#ddd' }}>
                      <strong>{ticket.category}</strong>
                      <span>{ticket.status === 'open' ? 'OFFEN' : 'ERLEDIGT'}</span>
                    </div>
                    <div style={{ marginTop: 4, whiteSpace: 'pre-wrap', overflowWrap: 'anywhere' }}>{ticket.message}</div>
                    {ticket.admin_reply && (
                      <div style={{ marginTop: 8, paddingTop: 8, borderTop: '1px solid #666', color: '#c9f1b3' }}>
                        <strong>Antwort von TipeCraft:</strong><br />{ticket.admin_reply}
                      </div>
                    )}
                  </article>
                ))}
              </div>
            )}
          </section>
        )}
      </Panel>
    </div>
  );
}

const fieldStyle = {
  width: '100%',
  boxSizing: 'border-box' as const,
  padding: '10px 11px',
  border: '2px solid #ddd',
  borderRadius: 0,
  background: '#151515',
  color: '#fff',
  fontFamily: MENU_FONT,
  fontSize: 13,
  outlineColor: '#84c86c',
};
