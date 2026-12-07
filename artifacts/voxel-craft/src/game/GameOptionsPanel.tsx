import { useEffect, useState } from 'react';
import { Btn, Divider, Notice, Panel, SectionLabel, Slider, Switch } from './MenuUI';
import { SETTING_LIMITS, updateSettings, useSettings } from './settings';
import { formatBytes, getStorageInfo, requestPersistentStorage, type StorageInfo } from './worldStorage';

interface GameOptionsPanelProps {
  viewDistance: number;
  onViewDistanceChange: (value: number) => void;
  fogEnabled: boolean;
  onFogEnabledChange: (enabled: boolean) => void;
  worldBorderEnabled: boolean;
  onWorldBorderEnabledChange: (enabled: boolean) => void;
  onBack: () => void;
  /** Im Pausenmenü steckt das Panel in einem eigenen Rahmen, dann ohne eigenen Rand anzeigen. */
  embedded?: boolean;
}

function StorageSection() {
  const [info, setInfo] = useState<StorageInfo | null>(null);
  const [message, setMessage] = useState('');

  useEffect(() => {
    let alive = true;
    void getStorageInfo().then(result => { if (alive) setInfo(result); });
    return () => { alive = false; };
  }, []);

  const askForPersistence = async () => {
    const granted = await requestPersistentStorage();
    setInfo(await getStorageInfo());
    setMessage(granted
      ? 'Der Browser löscht deine Welten jetzt nicht mehr automatisch.'
      : 'Der Browser hat das abgelehnt. Exportiere wichtige Welten zusätzlich als Datei.');
  };

  return (
    <>
      <SectionLabel>SPEICHER</SectionLabel>
      <div style={{ fontSize: 12, lineHeight: 1.6, color: '#ddd', marginBottom: 10 }}>
        {info
          ? <>Belegt: <b>{formatBytes(info.usage)}</b> von {formatBytes(info.quota)}<br />
              Dauerhaft gesichert: <b>{info.persisted ? 'ja' : 'nein'}</b></>
          : 'Speicherinformationen sind in diesem Browser nicht verfügbar.'}
      </div>
      {info && !info.persisted && (
        <Btn label="DAUERHAFT SPEICHERN" size="sm" variant="info" onAction={() => { void askForPersistence(); }} style={{ width: '100%' }} />
      )}
      {message && <Notice tone="warn" style={{ marginTop: 8 }}>{message}</Notice>}
    </>
  );
}

export default function GameOptionsPanel({
  viewDistance,
  onViewDistanceChange,
  fogEnabled,
  onFogEnabledChange,
  worldBorderEnabled,
  onWorldBorderEnabledChange,
  onBack,
  embedded = false,
}: GameOptionsPanelProps) {
  const settings = useSettings();
  const limits = SETTING_LIMITS;

  const content = (
    <>
      <SectionLabel>GRAFIK</SectionLabel>
      <Slider
        label="Sichtweite"
        value={viewDistance}
        min={limits.viewDistance.min}
        max={limits.viewDistance.max}
        format={value => `${value} Chunks`}
        onChange={onViewDistanceChange}
      />
      <Slider
        label="Sichtfeld"
        value={settings.fov}
        min={limits.fov.min}
        max={limits.fov.max}
        format={value => `${value}°`}
        onChange={value => updateSettings({ fov: value })}
      />
      <Switch label="Nebel" checked={fogEnabled} onChange={onFogEnabledChange} />

      <Divider />
      <SectionLabel>TON UND STEUERUNG</SectionLabel>
      <Slider
        label="Lautstärke"
        value={settings.masterVolume}
        min={limits.masterVolume.min}
        max={limits.masterVolume.max}
        step={5}
        format={value => (value === 0 ? 'aus' : `${value} %`)}
        onChange={value => updateSettings({ masterVolume: value })}
      />
      <Slider
        label="Kamera-Empfindlichkeit"
        value={settings.lookSensitivity}
        min={limits.lookSensitivity.min}
        max={limits.lookSensitivity.max}
        step={5}
        format={value => `${value} %`}
        onChange={value => updateSettings({ lookSensitivity: value })}
      />

      <Divider />
      <SectionLabel>WELT</SectionLabel>
      <Switch label="Weltgrenze (±1.048.576 Blöcke)" checked={worldBorderEnabled} onChange={onWorldBorderEnabledChange} />
      {!worldBorderEnabled && (
        <Notice tone="warn" style={{ marginTop: -8, marginBottom: 16 }}>
          Warnung: Ohne Weltgrenze kannst du weit reisen und dich hinter die Grenze teleportieren.
        </Notice>
      )}

      <Divider />
      <StorageSection />

      <Btn label="ZURÜCK" onAction={onBack} style={{ width: '100%', marginTop: 20 }} />
    </>
  );

  if (embedded) return <div style={{ maxHeight: 'calc(100dvh - 120px)', overflowY: 'auto', paddingRight: 2 }}>{content}</div>;
  return <Panel title="OPTIONEN" onClose={onBack}>{content}</Panel>;
}
