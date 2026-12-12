interface DeathScreenProps {
  cause: string;
  onRespawn: () => void;
  onMainMenu: () => void;
}

function DeathButton({ children, onClick }: { children: string; onClick: () => void }) {
  return (
    <button
      type="button"
      data-touch-btn="1"
      onClick={onClick}
      style={{
        minWidth: 240, padding: '13px 20px', color: '#fff',
        background: '#555', border: '2px solid #171717',
        boxShadow: 'inset 2px 2px 0 #888, inset -2px -2px 0 #333, 0 3px 0 #171717',
        font: 'bold 18px "Courier New", monospace', letterSpacing: 2,
        cursor: 'pointer',
      }}
    >
      {children}
    </button>
  );
}

export default function DeathScreen({ cause, onRespawn, onMainMenu }: DeathScreenProps) {
  return (
    <div style={{
      position: 'absolute', inset: 0, zIndex: 90,
      background: 'rgba(80, 0, 0, 0.82)',
      display: 'flex', flexDirection: 'column', alignItems: 'center', justifyContent: 'center',
      gap: 18, fontFamily: '"Courier New", monospace', color: '#fff',
      textAlign: 'center', padding: 20,
    }}>
      <h1 style={{
        margin: 0, color: '#ff4444', fontSize: 'clamp(32px, 7vw, 56px)',
        fontWeight: 900, letterSpacing: 3, textShadow: '4px 4px #320000',
      }}>
        DU BIST GESTORBEN!
      </h1>
      <p style={{ margin: '0 0 14px', color: '#f0b5b5', fontSize: 16 }}>
        Todesursache: {cause}
      </p>
      <DeathButton onClick={onRespawn}>RESPAWN</DeathButton>
      <DeathButton onClick={onMainMenu}>HAUPTMENÜ</DeathButton>
    </div>
  );
}
