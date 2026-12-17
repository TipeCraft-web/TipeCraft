import { getMasterGain } from './blockSounds';

let sharedContext: AudioContext | null = null;
let cachedNoiseBuffer: AudioBuffer | null = null;

function getAudioContext(): AudioContext | null {
  if (sharedContext && sharedContext.state !== 'closed') {
    if (sharedContext.state === 'suspended') {
      void sharedContext.resume();
    }
    return sharedContext;
  }
  try {
    const AudioCtx = window.AudioContext ||
      (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
    sharedContext = AudioCtx ? new AudioCtx() : null;
    return sharedContext;
  } catch {
    return null;
  }
}

// Einmalig 1 Sekunde Rauschen generieren und wiederverwenden (spart CPU/RAM)
function getNoiseBuffer(context: AudioContext): AudioBuffer {
  if (cachedNoiseBuffer && cachedNoiseBuffer.sampleRate === context.sampleRate) {
    return cachedNoiseBuffer;
  }
  const length = context.sampleRate; // 1 Sekunde
  const buffer = context.createBuffer(1, length, context.sampleRate);
  const data = buffer.getChannelData(0);
  for (let i = 0; i < length; i++) {
    data[i] = Math.random() * 2 - 1;
  }
  cachedNoiseBuffer = buffer;
  return buffer;
}

export function playDamageFeedback(): void {
  const context = getAudioContext();
  if (!context) return;

  const now = context.currentTime;
  const master = getMasterGain(context);
  // Leichte Zufallsvariation wie in Minecraft (Pitch 0.9 - 1.1)
  const pitchVar = 0.92 + Math.random() * 0.16;

  // 1. Trockener "Slap / Flesh"-Aufprall (charakteristisches Minecraft-Klatschen)
  const slapNoise = context.createBufferSource();
  slapNoise.buffer = getNoiseBuffer(context);

  const slapFilter = context.createBiquadFilter();
  slapFilter.type = 'bandpass';
  slapFilter.frequency.setValueAtTime(1100 * pitchVar, now);
  slapFilter.frequency.exponentialRampToValueAtTime(320 * pitchVar, now + 0.085);
  slapFilter.Q.setValueAtTime(1.8, now);

  const slapGain = context.createGain();
  slapGain.gain.setValueAtTime(0.85, now);
  slapGain.gain.exponentialRampToValueAtTime(0.001, now + 0.09);

  slapNoise.connect(slapFilter);
  slapFilter.connect(slapGain);
  slapGain.connect(master);

  // Zufälliger Startpunkt im Rausch-Buffer für organischen Klang
  slapNoise.start(now, Math.random() * 0.5, 0.1);

  // 2. Kurzer, gedämpfter Körper-Impuls (kein langer Bass, sondern knackig)
  const bodyOsc = context.createOscillator();
  const bodyGain = context.createGain();
  bodyOsc.type = 'triangle';
  bodyOsc.frequency.setValueAtTime(210 * pitchVar, now);
  bodyOsc.frequency.exponentialRampToValueAtTime(65 * pitchVar, now + 0.095);

  bodyGain.gain.setValueAtTime(0.7, now);
  bodyGain.gain.exponentialRampToValueAtTime(0.001, now + 0.1);

  bodyOsc.connect(bodyGain);
  bodyGain.connect(master);

  bodyOsc.start(now);
  bodyOsc.stop(now + 0.11);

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
  const context = getAudioContext();
  if (!context) return;

  const now = context.currentTime;
  const master = getMasterGain(context);

  // 4 schnelle, knusprige Bisse wie beim Minecraft-Essen
  const biteOffsets = [0, 0.095, 0.19, 0.285];

  biteOffsets.forEach((offset) => {
    const startTime = now + offset;
    const pitchVar = 0.85 + Math.random() * 0.35; // Jeder Biss klingt leicht anders

    // Knuspriges "Crunch"-Rauschen
    const crunch = context.createBufferSource();
    crunch.buffer = getNoiseBuffer(context);

    const filter = context.createBiquadFilter();
    filter.type = 'bandpass';
    filter.frequency.setValueAtTime(1450 * pitchVar, startTime);
    filter.frequency.exponentialRampToValueAtTime(750 * pitchVar, startTime + 0.065);
    filter.Q.setValueAtTime(2.8, startTime); // Höheres Q = knuspriger

    const gain = context.createGain();
    gain.gain.setValueAtTime(0.65, startTime);
    gain.gain.exponentialRampToValueAtTime(0.001, startTime + 0.07);

    crunch.connect(filter);
    filter.connect(gain);
    gain.connect(master);

    crunch.start(startTime, Math.random() * 0.5, 0.08);
  });

  // Legendärer Minecraft-"Burp" (Rülpser) nach dem letzten Bissen
  const burpStart = now + 0.37;
  const burpDuration = 0.22;

  // Tiefe, knarrende Stimme (Sägezahn)
  const burpOsc = context.createOscillator();
  burpOsc.type = 'sawtooth';
  burpOsc.frequency.setValueAtTime(115, burpStart);
  burpOsc.frequency.linearRampToValueAtTime(135, burpStart + 0.04); // Kurzer Anstieg
  burpOsc.frequency.exponentialRampToValueAtTime(68, burpStart + burpDuration); // Abfallen

  // Kehliger Resonanzfilter
  const burpFilter = context.createBiquadFilter();
  burpFilter.type = 'bandpass';
  burpFilter.frequency.setValueAtTime(380, burpStart);
  burpFilter.Q.setValueAtTime(3.2, burpStart);

  const burpGain = context.createGain();
  burpGain.gain.setValueAtTime(0.01, burpStart);
  burpGain.gain.linearRampToValueAtTime(0.42, burpStart + 0.03);
  burpGain.gain.exponentialRampToValueAtTime(0.001, burpStart + burpDuration);

  burpOsc.connect(burpFilter);
  burpFilter.connect(burpGain);
  burpGain.connect(master);

  burpOsc.start(burpStart);
  burpOsc.stop(burpStart + burpDuration + 0.01);
}
