import { getMasterGain } from './blockSounds';

function createAudioContext(): AudioContext | null {
  try {
    const AudioCtx = window.AudioContext ||
      (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
    return AudioCtx ? new AudioCtx() : null;
  } catch {
    return null;
  }
}

// Erzeugt einen Rausch-Buffer für knackige Kauer- und Treffergeräusche
function createNoiseBuffer(context: AudioContext, durationSec: number): AudioBuffer {
  const sampleRate = context.sampleRate;
  const length = Math.floor(sampleRate * durationSec);
  const buffer = context.createBuffer(1, length, sampleRate);
  const data = buffer.getChannelData(0);
  for (let i = 0; i < length; i++) {
    data[i] = Math.random() * 2 - 1;
  }
  return buffer;
}

export function playDamageFeedback(): void {
  const context = createAudioContext();
  if (!context) return;

  const now = context.currentTime;
  const master = getMasterGain(context);

  // 1. Dumpfer Minecraft-Schlag (Thud)
  const osc = context.createOscillator();
  const oscGain = context.createGain();
  osc.type = 'sawtooth';
  osc.frequency.setValueAtTime(165, now);
  osc.frequency.exponentialRampToValueAtTime(42, now + 0.16);

  const filter = context.createBiquadFilter();
  filter.type = 'lowpass';
  filter.frequency.setValueAtTime(450, now);

  oscGain.gain.setValueAtTime(0.65, now); // Deutlich lauter
  oscGain.gain.exponentialRampToValueAtTime(0.001, now + 0.18);

  osc.connect(filter);
  filter.connect(oscGain);
  oscGain.connect(master);

  osc.start(now);
  osc.stop(now + 0.19);

  // 2. Knackiges Aufprall-Rauschen (Bone/Hit-Crunch)
  const noise = context.createBufferSource();
  noise.buffer = createNoiseBuffer(context, 0.12);

  const noiseFilter = context.createBiquadFilter();
  noiseFilter.type = 'bandpass';
  noiseFilter.frequency.setValueAtTime(900, now);
  noiseFilter.Q.setValueAtTime(1.2, now);

  const noiseGain = context.createGain();
  noiseGain.gain.setValueAtTime(0.55, now);
  noiseGain.gain.exponentialRampToValueAtTime(0.001, now + 0.12);

  noise.connect(noiseFilter);
  noiseFilter.connect(noiseGain);
  noiseGain.connect(master);

  noise.start(now);
  noise.stop(now + 0.13);

  osc.onended = () => { void context.close(); };

  // Roter Schadens-Flash auf dem Bildschirm
  const flash = document.createElement('div');
  Object.assign(flash.style, {
    position: 'fixed', inset: '0', zIndex: '80', pointerEvents: 'none',
    background: 'rgba(255, 0, 0, 0.28)', transition: 'opacity 0.5s ease',
  });
  document.body.appendChild(flash);
  requestAnimationFrame(() => { flash.style.opacity = '0'; });
  window.setTimeout(() => flash.remove(), 520);
}

export function playEatingSound(): void {
  const context = createAudioContext();
  if (!context) return;

  const now = context.currentTime;
  const master = getMasterGain(context);

  // 3 knackige Kau-Geräusche ("Nom - Nom - Nom") wie in Minecraft
  const biteOffsets = [0, 0.11, 0.22];

  biteOffsets.forEach((offset, index) => {
    const startTime = now + offset;
    const isLastBite = index === biteOffsets.length - 1;

    // Knuspriges Kauen (gefiltertes Rauschen mit wechselnder Tonhöhe)
    const noise = context.createBufferSource();
    noise.buffer = createNoiseBuffer(context, 0.085);

    const filter = context.createBiquadFilter();
    filter.type = 'bandpass';
    // Variiert leicht pro Biss für organischen Klang
    const baseFreq = isLastBite ? 1350 : (950 + index * 180);
    filter.frequency.setValueAtTime(baseFreq, startTime);
    filter.frequency.exponentialRampToValueAtTime(baseFreq * 0.65, startTime + 0.08);
    filter.Q.setValueAtTime(2.2, startTime);

    const gain = context.createGain();
    gain.gain.setValueAtTime(0.55, startTime); // Laut und deutlich hörbar
    gain.gain.exponentialRampToValueAtTime(0.001, startTime + 0.085);

    noise.connect(filter);
    filter.connect(gain);
    gain.connect(master);

    noise.start(startTime);
    noise.stop(startTime + 0.09);

    // Beim letzten Bissen ein kurzes "Schluck"-Ploppen (Burp/Swallow-Anklang)
    if (isLastBite) {
      const swallowOsc = context.createOscillator();
      const swallowGain = context.createGain();
      swallowOsc.type = 'sine';
      swallowOsc.frequency.setValueAtTime(320, startTime + 0.04);
      swallowOsc.frequency.exponentialRampToValueAtTime(640, startTime + 0.11);

      swallowGain.gain.setValueAtTime(0.35, startTime + 0.04);
      swallowGain.gain.exponentialRampToValueAtTime(0.001, startTime + 0.12);

      swallowOsc.connect(swallowGain);
      swallowGain.connect(master);

      swallowOsc.start(startTime + 0.04);
      swallowOsc.stop(startTime + 0.13);
      swallowOsc.onended = () => { void context.close(); };
    }
  });
}
