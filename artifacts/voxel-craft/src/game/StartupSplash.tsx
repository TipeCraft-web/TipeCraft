import { useEffect, useState } from 'react';
import { createPortal } from 'react-dom';
import startBackgroundUrl from '@assets/IMG_1402_1791524151994.jpeg';
import { preloadGameTextures } from './textures';
import './StartupSplash.css';

export default function StartupSplash() {
  const [fadingOut, setFadingOut] = useState(false);
  const [unmounted, setUnmounted] = useState(false);

  useEffect(() => {
    let active = true;
    const previousBodyOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';

    const backgroundReady = new Promise<void>((resolve) => {
      const image = new Image();
      image.src = startBackgroundUrl;
      image.decode().then(() => resolve()).catch(() => resolve());
    });

    const preloadTasks = Promise.all([
      preloadGameTextures(),
      backgroundReady,
      document.fonts?.ready ?? Promise.resolve(),
    ]);

    const timeout = new Promise<void>((resolve) => setTimeout(resolve, 6000));

    void Promise.race([preloadTasks, timeout]).finally(() => {
      if (!active) return;
      // Startet die Ausblend-Animation
      setFadingOut(true);
      document.body.style.overflow = previousBodyOverflow;

      // Entfernt die Komponente nach der CSS-Transition (400ms)
      setTimeout(() => {
        if (active) setUnmounted(true);
      }, 400);
    });

    return () => {
      active = false;
      document.body.style.overflow = previousBodyOverflow;
    };
  }, []);

  if (unmounted || typeof document === 'undefined') return null;

  return createPortal(
    <div
      className={`startup-splash ${fadingOut ? 'is-fading' : ''}`}
      role="status"
      aria-live="polite"
    >
      <div className="startup-splash-center">
        <div className="startup-splash-title">TIPETEK</div>
        <div className="startup-splash-subtitle">TIPECRAFT STUDIOS</div>
      </div>

      <div className="startup-splash-footer">
        <div className="startup-splash-track" aria-hidden="true">
          <span className="startup-splash-bar" />
        </div>
        <div className="startup-splash-caption">Loading resources...</div>
      </div>
    </div>,
    document.body,
  );
}
