import { BlockType, isItemOnly, isWaterBlock } from './blocks';
import { getSettings, subscribeSettings } from './settings';

type SoundProfile = {
  filter: BiquadFilterType;
  frequency: number;
  volume: number;
  duration: number;
  tone?: number;
};


// ── Gesamtlautstärke (Einstellung "Lautstärke") ───────────────────────────────
// Alle Effekte laufen über einen gemeinsamen Gain-Knoten pro AudioContext.
const masterGains = new Map<AudioContext, GainNode>();

function masterVolume(): number {
  return getSettings().masterVolume / 100;
}

export function getMasterGain(context: AudioContext): AudioNode {
  let gain = masterGains.get(context);
  if (!gain) {
    gain = context.createGain();
    gain.gain.value = masterVolume();
    gain.connect(context.destination);
    masterGains.set(context, gain);
  }
  return gain;
}

function applyMasterVolume(): void {
  const volume = masterVolume();
  masterGains.forEach((gain, context) => {
    if (context.state === 'closed') { masterGains.delete(context); return; }
    gain.gain.setTargetAtTime(volume, context.currentTime, 0.02);
  });
  applyMusicVolume();
}

if (typeof window !== 'undefined') subscribeSettings(applyMasterVolume);

let audioContext: AudioContext | null = null;
let noiseBuffer: AudioBuffer | null = null;

const decodedSounds = new Map<string, AudioBuffer>();
const soundLoads = new Map<string, Promise<AudioBuffer | null>>();

function getAudioContext(): AudioContext | null {
  if (typeof window === 'undefined') return null;
  const browserWindow = window as Window & { webkitAudioContext?: typeof AudioContext };
  const AudioContextConstructor = window.AudioContext ?? browserWindow.webkitAudioContext;
  if (!AudioContextConstructor) return null;
  audioContext ??= new AudioContextConstructor();
  return audioContext;
}

function getNoiseBuffer(context: AudioContext): AudioBuffer {
  if (noiseBuffer) return noiseBuffer;
  const length = Math.floor(context.sampleRate * 0.18);
  noiseBuffer = context.createBuffer(1, length, context.sampleRate);
  const samples = noiseBuffer.getChannelData(0);
  for (let i = 0; i < samples.length; i++) {
    const fade = 1 - i / samples.length;
    samples[i] = (Math.random() * 2 - 1) * fade * fade;
  }
  return noiseBuffer;
}

function getBlockSoundName(block: BlockType): string {
  const enumName = BlockType[block];
  if (!enumName) return 'soft';
  return enumName.toLowerCase();
}

function fetchAndDecode(context: AudioContext, name: string): Promise<AudioBuffer | null> {
  const decoded = decodedSounds.get(name);
  if (decoded) return Promise.resolve(decoded);

  const existingLoad = soundLoads.get(name);
  if (existingLoad) return existingLoad;

  const path = `${import.meta.env.BASE_URL}textures/sounds/${name}.wav`;
  const loading = fetch(path)
    .then(response => {
      if (!response.ok) throw new Error(`Sound asset not found: ${name}`);
      return response.arrayBuffer();
    })
    .then(data => context.decodeAudioData(data))
    .then(buffer => {
      decodedSounds.set(name, buffer);
      return buffer;
    })
    .catch(() => null);

  soundLoads.set(name, loading);
  return loading;
}

async function loadBlockSound(context: AudioContext, block: BlockType): Promise<AudioBuffer | null> {
  const name = getBlockSoundName(block);

  // 1. Versuche spezifische Block-Datei zu laden
  const blockBuffer = await fetchAndDecode(context, name);
  if (blockBuffer) return blockBuffer;

  // 2. Fallback auf soft.wav und direkt unter dem Blocknamen im Cache ablegen
  const softBuffer = await fetchAndDecode(context, 'soft');
  if (softBuffer) {
    decodedSounds.set(name, softBuffer);
  }
  return softBuffer;
}

function playBuffer(
  context: AudioContext,
  buffer: AudioBuffer,
  playbackRate = 1,
  volume = 0.45,
): void {
  const now = context.currentTime;
  const source = context.createBufferSource();
  const gain = context.createGain();
  source.buffer = buffer;
  source.playbackRate.setValueAtTime(playbackRate, now);
  gain.gain.setValueAtTime(volume, now);
  source.connect(gain);
  gain.connect(getMasterGain(context));
  source.start(now);
}

function fallbackSynthProfile(block: BlockType): SoundProfile {
  const id = Number(block);
  return {
    filter: 'lowpass',
    frequency: 560 + id * 5.7,
    volume: 0.18,
    duration: 0.13 + (id % 11) * 0.004,
  };
}

export function primeBlockAudio(): void {
  const context = getAudioContext();
  if (context?.state === 'suspended') void context.resume().catch(() => {});
  if (!context) return;

  // Nur noch die Basis-Sounds beim Start vorladen (keine 200+ Requests mehr)
  void fetchAndDecode(context, 'soft');
  void fetchAndDecode(context, 'menu-click');

  startBackgroundMusic();
}

export function playBlockBreakSound(block: BlockType): void {
  if (block === BlockType.AIR) return;
  startBackgroundMusic();
  const context = getAudioContext();
  if (!context) return;

  const play = async () => {
    const name = getBlockSoundName(block);
    const pitch = 0.9 + (Number(block) % 13) * 0.014;
    const cachedBuffer = decodedSounds.get(name);

    // Wenn der Sound bereits im Cache ist, sofort abspielen
    if (cachedBuffer) {
      playBuffer(context, cachedBuffer, pitch, 0.5);
      return;
    }

    // Sofort-Fallback: Wenn soft.wav schon da ist, direkt abspielen und im Hintergrund den Block-Sound laden
    const softBuffer = decodedSounds.get('soft');
    void loadBlockSound(context, block); // Lädt die Datei (oder setzt den Fallback für das nächste Mal)

    if (softBuffer) {
      playBuffer(context, softBuffer, pitch, 0.5);
      return;
    }

    // Absoluter Notfall-Synthesizer, falls soft.wav beim ersten Millisekunden-Klick noch lädt
    const profile = fallbackSynthProfile(block);
    const now = context.currentTime;
    const source = context.createBufferSource();
    const filter = context.createBiquadFilter();
    const gain = context.createGain();

    source.buffer = getNoiseBuffer(context);
    filter.type = profile.filter;
    filter.frequency.setValueAtTime(profile.frequency, now);
    filter.Q.setValueAtTime(0.5, now);
    gain.gain.setValueAtTime(0.001, now);
    gain.gain.exponentialRampToValueAtTime(profile.volume, now + 0.008);
    gain.gain.exponentialRampToValueAtTime(0.001, now + profile.duration);
    source.connect(filter);
    filter.connect(gain);
    gain.connect(getMasterGain(context));
    source.start(now);
    source.stop(now + profile.duration);
  };

  if (context.state === 'suspended') {
    void context.resume().then(() => void play()).catch(() => {});
  } else {
    void play();
  }
}

export function playMenuClickSound(): void {
  startBackgroundMusic();
  const context = getAudioContext();
  if (!context) return;

  const play = () => {
    const cached = decodedSounds.get('menu-click');
    if (cached) {
      playBuffer(context, cached, 1, 0.32);
      return;
    }
    void fetchAndDecode(context, 'menu-click');

    const now = context.currentTime;
    const oscillator = context.createOscillator();
    const gain = context.createGain();
    const filter = context.createBiquadFilter();

    oscillator.type = 'square';
    oscillator.frequency.setValueAtTime(760, now);
    oscillator.frequency.exponentialRampToValueAtTime(480, now + 0.045);
    filter.type = 'lowpass';
    filter.frequency.setValueAtTime(1_600, now);
    gain.gain.setValueAtTime(0.0001, now);
    gain.gain.exponentialRampToValueAtTime(0.12, now + 0.004);
    gain.gain.exponentialRampToValueAtTime(0.0001, now + 0.055);

    oscillator.connect(filter);
    filter.connect(gain);
    gain.connect(getMasterGain(context));
    oscillator.start(now);
    oscillator.stop(now + 0.06);
  };

  if (context.state === 'suspended') {
    void context.resume().then(play).catch(() => {});
  } else {
    play();
  }
}

export function playDamageSound(): void {
  const context = getAudioContext();
  if (!context) return;
  const play = () => {
    const osc = context.createOscillator();
    const gain = context.createGain();
    osc.type = 'square';
    const now = context.currentTime;
    osc.frequency.setValueAtTime(180, now);
    osc.frequency.exponentialRampToValueAtTime(60, now + 0.15);
    gain.gain.setValueAtTime(0.2, now);
    gain.gain.exponentialRampToValueAtTime(0.001, now + 0.15);
    osc.connect(gain);
    gain.connect(getMasterGain(context));
    osc.start(now);
    osc.stop(now + 0.16);
  };
  if (context.state === 'suspended') {
    void context.resume().then(play).catch(() => {});
  } else {
    play();
  }
}

let bgMusicAudio: HTMLAudioElement | null = null;
let bgMusicVolume = 0.28;

function effectiveMusicVolume(): number {
  return bgMusicMuted ? 0 : Math.max(0, Math.min(1, bgMusicVolume * masterVolume()));
}

function applyMusicVolume(): void {
  if (bgMusicAudio) bgMusicAudio.volume = effectiveMusicVolume();
}
let bgMusicMuted = false;
let bgMusicListenersInstalled = false;

function getBackgroundMusicAudio(): HTMLAudioElement | null {
  if (typeof window === 'undefined' || typeof Audio === 'undefined') return null;
  if (!bgMusicAudio) {
    const audio = new Audio(`${import.meta.env.BASE_URL}textures/sounds/music.mp3`);
    audio.loop = true;
    audio.preload = 'auto';
    audio.volume = effectiveMusicVolume();
    bgMusicAudio = audio;
  }
  return bgMusicAudio;
}

export function startBackgroundMusic(): void {
  const audio = getBackgroundMusicAudio();
  if (!audio || bgMusicMuted) return;
  if (!audio.paused) return;
  void audio.play().catch(() => {});
}

export function stopBackgroundMusic(): void {
  if (!bgMusicAudio) return;
  bgMusicAudio.pause();
}

export function setBackgroundMusicVolume(volume: number): void {
  bgMusicVolume = Math.max(0, Math.min(1, volume));
  if (bgMusicAudio) bgMusicAudio.volume = effectiveMusicVolume();
}

export function setBackgroundMusicMuted(muted: boolean): void {
  bgMusicMuted = muted;
  if (bgMusicAudio) {
    bgMusicAudio.volume = effectiveMusicVolume();
    if (bgMusicMuted) bgMusicAudio.pause();
    else startBackgroundMusic();
  }
}

if (typeof window !== 'undefined' && !bgMusicListenersInstalled) {
  bgMusicListenersInstalled = true;
  const unlockMusic = () => { startBackgroundMusic(); };
  window.addEventListener('pointerdown', unlockMusic, { passive: true });
  window.addEventListener('keydown', unlockMusic, { passive: true });
}
