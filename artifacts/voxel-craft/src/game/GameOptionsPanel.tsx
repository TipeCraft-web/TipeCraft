
import { useEffect, useState } from 'react';
import { Btn, Divider, Notice, Panel, SectionLabel, Slider, Switch } from './MenuUI';
import { DEFAULT_SETTINGS, SETTING_LIMITS, getDevicePixelRatio, updateSettings, useSettings } from './settings';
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
        hint="Empfohlen: 16–32 Chunks. Wenn du einen starken PC hast, kannst du auch hohe Werte bis 96 probieren."
      />
      <Switch
        label="Detailstufen (LOD)"
        checked={settings.lodEnabled}
        onChange={checked => updateSettings({ lodEnabled: checked })}
        hint="Vereinfacht weit entfernte Chunks (ab 12 Chunks) für extrem hohe FPS. Ausschalten rendert alles in voller Qualität."
      />
      {!settings.lodEnabled && viewDistance > 24 && (
        <Notice tone="warn" style={{ marginTop: -8, marginBottom: 12 }}>
          Hinweis: Ohne LOD kosten Sichtweiten über 24 Chunks sehr viel Leistung und Arbeitsspeicher.
        </Notice>
      )}
      <Slider
        label="Sichtfeld"
        value={settings.fov}
        min={limits.fov.min}
        max={limits.fov.max}
        format={value => `${value}°`}
        onChange={value => updateSettings({ fov: value })}
      />
      <Slider
        label="Helligkeit / Gamma"
        value={settings.gamma}
        min={limits.gamma.min}
        max={limits.gamma.max}
        format={value => `${value} %`}
        onChange={value => updateSettings({ gamma: value })}
      />
      <Switch label="Nebel" checked={fogEnabled} onChange={onFogEnabledChange} />
      <Slider
        label="Auflösung"
        value={settings.renderScale}
        min={limits.renderScale.min}
        max={limits.renderScale.max}
        step={5}
        format={value => `${value} % (${((getDevicePixelRatio() * value) / 100).toFixed(2)}x)`}
        onChange={value => updateSettings({ renderScale: value })}
      />
      <Switch
        label="Auto-Auflösung"
        checked={settings.adaptiveResolution}
        onChange={checked => updateSettings({ adaptiveResolution: checked })}
        hint="Senkt die Auflösung automatisch, wenn das Spiel ruckelt, und erhöht sie wieder, wenn es flüssig läuft."
      />
      <Switch
        label="Schatten"
        checked={settings.shadows}
        onChange={checked => updateSettings({ shadows: checked })}
        hint="Sieht schöner aus, kostet aber viel Leistung, vor allem auf Tablets."
      />
      <Switch
        label="Partikel-Effekte"
        checked={settings.particles}
        onChange={checked => updateSettings({ particles: checked })}
        hint="Schaltet Regen- und Schneepartikel für bessere Leistung aus."
      />
      <Switch
        label="Kantenglättung / Anti-Aliasing"
        checked={settings.antialias}
        onChange={checked => updateSettings({ antialias: checked })}
        hint="Die Einstellung wird nach einem Neuladen des Spiels übernommen."
      />
      <Switch
        label="Fadenkreuz anzeigen"
        checked={settings.showCrosshair}
        onChange={checked => updateSettings({ showCrosshair: checked })}
      />
      <Switch
        label="F3 Debug-HUD"
        checked={settings.showStats}
        onChange={checked => updateSettings({ showStats: checked })}
        hint="Zeigt technische Spielinformationen. Kann auch mit F3 ein- und ausgeschaltet werden."
      />
      <Btn
        label="GRAFIK ZURÜCKSETZEN"
        size="sm"
        variant="info"
        onAction={() => {
          onViewDistanceChange(DEFAULT_SETTINGS.viewDistance);
          onFogEnabledChange(DEFAULT_SETTINGS.fogEnabled);
          updateSettings({
            lodEnabled: DEFAULT_SETTINGS.lodEnabled,
            fov: DEFAULT_SETTINGS.fov,
            renderScale: DEFAULT_SETTINGS.renderScale,
            adaptiveResolution: DEFAULT_SETTINGS.adaptiveResolution,
            shadows: DEFAULT_SETTINGS.shadows,
            showStats: DEFAULT_SETTINGS.showStats,
            gamma: DEFAULT_SETTINGS.gamma,
            particles: DEFAULT_SETTINGS.particles,
            antialias: DEFAULT_SETTINGS.antialias,
            showCrosshair: DEFAULT_SETTINGS.showCrosshair,
          });
        }}
        style={{ width: '100%', marginBottom: 16 }}
      />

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
  return <Panel title="OPTIONS" onClose={onBack}>{content}</Panel>;
}

