function createAudioContext(): AudioContext | null {
  try {
    const AudioCtx = window.AudioContext ||
      (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
    return AudioCtx ? new AudioCtx() : null;
  } catch {
    return null;
  }
}

function playTone(
  configure: (context: AudioContext, oscillator: OscillatorNode, gain: GainNode) => void,
): void {
  const context = createAudioContext();
  if (!context) return;
  const oscillator = context.createOscillator();
  const gain = context.createGain();
  oscillator.connect(gain);
  gain.connect(context.destination);
  configure(context, oscillator, gain);
  oscillator.onended = () => { void context.close(); };
}

export function playDamageFeedback(): void {
  playTone((context, oscillator, gain) => {
    const now = context.currentTime;
    oscillator.type = 'triangle';
    oscillator.frequency.setValueAtTime(150, now);
    oscillator.frequency.exponentialRampToValueAtTime(48, now + 0.18);
    gain.gain.setValueAtTime(0.34, now);
    gain.gain.exponentialRampToValueAtTime(0.001, now + 0.2);
    oscillator.start(now);
    oscillator.stop(now + 0.21);
  });

  const flash = document.createElement('div');
  Object.assign(flash.style, {
    position: 'fixed', inset: '0', zIndex: '80', pointerEvents: 'none',
    background: 'rgba(255, 0, 0, 0.26)', transition: 'opacity 0.5s ease',
  });
  document.body.appendChild(flash);
  requestAnimationFrame(() => { flash.style.opacity = '0'; });
  window.setTimeout(() => flash.remove(), 520);
}

export function playEatingSound(): void {
  playTone((context, oscillator, gain) => {
    const now = context.currentTime;
    oscillator.type = 'sine';
    oscillator.frequency.setValueAtTime(420, now);
    oscillator.frequency.exponentialRampToValueAtTime(760, now + 0.07);
    gain.gain.setValueAtTime(0.08, now);
    gain.gain.exponentialRampToValueAtTime(0.001, now + 0.12);
    oscillator.start(now);
    oscillator.stop(now + 0.13);
  });
}
