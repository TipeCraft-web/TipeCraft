import { getMasterGain } from './blockSounds';
import type { MobType } from './mobSystem';

let context: AudioContext | null = null;

function getContext(): AudioContext {
  if (!context || context.state === 'closed') {
    const AudioContextConstructor = window.AudioContext ||
      (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
    if (!AudioContextConstructor) throw new Error('Web Audio API ist nicht verfügbar.');
    context = new AudioContextConstructor();
  }
  return context;
}

export function playMobSound(event: 'step' | 'hit' | 'death', mob: MobType, volume = 0.1): void {
  try {
    const audio = getContext();
    if (audio.state === 'suspended') void audio.resume();
    const oscillator = audio.createOscillator();
    const gain = audio.createGain();
    const now = audio.currentTime;
    const base = mob === 'cow' ? 110 : mob === 'pig' ? 145 : mob === 'sheep' ? 170 : 95;
    const duration = event === 'step' ? 0.09 : event === 'hit' ? 0.16 : 0.34;
    oscillator.type = event === 'step' ? 'triangle' : event === 'hit' ? 'square' : 'sawtooth';
    const startFrequency = event === 'step' ? base * 0.7 : event === 'hit' ? base * 1.8 : base;
    oscillator.frequency.setValueAtTime(startFrequency, now);
    oscillator.frequency.exponentialRampToValueAtTime(Math.max(32, startFrequency * (event === 'death' ? 0.45 : 0.62)), now + duration);
    gain.gain.setValueAtTime(Math.max(0.005, volume), now);
    gain.gain.exponentialRampToValueAtTime(0.001, now + duration);
    oscillator.connect(gain);
    gain.connect(getMasterGain(audio));
    oscillator.start(now);
    oscillator.stop(now + duration);
  } catch {
    // Audio is optional when unavailable or blocked by the browser.
  }
}
