import { Btn, MenuStyles } from './MenuUI';

interface DeathScreenProps {
  cause: string;
  onRespawn: () => void;
  onMainMenu: () => void;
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
      <MenuStyles />
      <h1 style={{
        margin: 0, color: '#ff4444', fontSize: 'clamp(32px, 7vw, 56px)',
        fontWeight: 900, letterSpacing: 3, textShadow: '4px 4px #320000',
      }}>
        DU BIST GESTORBEN!
      </h1>
      <p style={{ margin: '0 0 14px', color: '#f0b5b5', fontSize: 16 }}>
        Todesursache: {cause}
      </p>
      <div style={{ width: 'min(320px, 90vw)', display: 'grid', gap: 12 }}>
        <Btn label="RESPAWN" onAction={onRespawn} variant="primary" size="lg" />
        <Btn label="HAUPTMENÜ" onAction={onMainMenu} variant="default" size="lg" />
      </div>
    </div>
  );
}
