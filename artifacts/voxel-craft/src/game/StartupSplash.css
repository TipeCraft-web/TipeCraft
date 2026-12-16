.startup-splash {
  position: fixed;
  inset: 0;
  z-index: 9999;
  background-color: #2f7d32; /* Sattes Minecraft-Grün */
  color: #ffffff;
  display: flex;
  flex-direction: column;
  align-items: center;
  justify-content: center;
  font-family: 'Segoe UI', Roboto, Helvetica, Arial, sans-serif;
  user-select: none;
  transition: opacity 0.4s ease-out;
}

.startup-splash.is-fading {
  opacity: 0;
  pointer-events: none;
}

/* Zentrierter Logo-Bereich */
.startup-splash-center {
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: 6px;
}

.startup-splash-title {
  font-size: clamp(2.5rem, 6vw, 4.5rem);
  font-weight: 900;
  letter-spacing: 0.18em;
  text-transform: uppercase;
  line-height: 1;
}

.startup-splash-subtitle {
  font-size: 0.85rem;
  font-weight: 700;
  letter-spacing: 0.35em;
  opacity: 0.9;
}

/* Unterer Bereich mit dem typischen Mojang-Ladebalken */
.startup-splash-footer {
  position: absolute;
  bottom: 14%;
  width: min(72vw, 460px);
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: 12px;
}

.startup-splash-track {
  width: 100%;
  height: 16px;
  border: 2px solid #ffffff;
  padding: 2px; /* Typischer Abstand zwischen Rahmen und Füllung */
  background: transparent;
  box-sizing: border-box;
  overflow: hidden;
}

.startup-splash-bar {
  display: block;
  height: 100%;
  width: 35%;
  background-color: #ffffff;
  animation: mojang-indeterminate 1.4s infinite ease-in-out;
}

.startup-splash-caption {
  font-size: 0.75rem;
  letter-spacing: 0.08em;
  opacity: 0.85;
}

@keyframes mojang-indeterminate {
  0% {
    transform: translateX(-110%);
  }
  50% {
    transform: translateX(100%);
  }
  100% {
    transform: translateX(300%);
  }
}
