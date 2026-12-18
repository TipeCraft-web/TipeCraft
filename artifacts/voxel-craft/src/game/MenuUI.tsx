import type { CSSProperties, MouseEvent as ReactMouseEvent, ReactNode, TouchEvent as ReactTouchEvent } from 'react';
import { playMenuClickSound } from './blockSounds';

// Gemeinsame Bausteine für alle Menüs (Titel, Welten, Optionen, Pause).
// Der Look bleibt wie bisher: dunkle Panels, heller Rand, harter Schatten, Courier-Schrift.

export const MENU_FONT = '"Courier New", monospace';

// ── Tippen (Maus, Tastatur und Touch) ────────────────────────────────────────
// Touch löst beim Loslassen aus und nur, wenn der Finger kaum gewandert ist – so lassen sich
// Listen weiter scrollen. Der nachfolgende "click" wird unterdrückt, damit nichts doppelt passiert.
let lastTouchActionAt = 0;
let touchStart: { x: number; y: number; t: number } | null = null;

export function tapProps(action: () => void, disabled = false) {
  return {
    onClick: (event: ReactMouseEvent) => {
      event.stopPropagation();
      if (disabled) return;
      if (Date.now() - lastTouchActionAt < 500) return;
      action();
    },
    onTouchStart: (event: ReactTouchEvent) => {
      event.stopPropagation();
      const touch = event.touches[0];
      touchStart = touch ? { x: touch.clientX, y: touch.clientY, t: Date.now() } : null;
    },
    onTouchEnd: (event: ReactTouchEvent) => {
      event.stopPropagation();
      const start = touchStart;
      touchStart = null;
      const touch = event.changedTouches[0];
      if (!start || !touch || disabled) return;
      if (Math.abs(touch.clientX - start.x) > 10 || Math.abs(touch.clientY - start.y) > 10) return;
      if (Date.now() - start.t > 700) return;
      lastTouchActionAt = Date.now();
      if (event.cancelable) event.preventDefault();
      action();
    },
  };
}

// ── Stile (einmal pro Menü einbinden) ────────────────────────────────────────
export function MenuStyles() {
  return (
    <style>{`
      .tc-btn { transition: transform 60ms linear, box-shadow 60ms linear, filter 80ms linear; }
      .tc-btn:hover:not(:disabled) { filter: brightness(1.14); }
      .tc-btn:active:not(:disabled) { transform: translateY(2px); box-shadow: 0 1px 0 rgba(0,0,0,0.65) !important; }
      .tc-btn:focus-visible, .tc-field:focus-visible { outline: 2px solid #84c86c; outline-offset: 2px; }
      .tc-btn:disabled { cursor: not-allowed; }
      .tc-scroll { scrollbar-width: thin; scrollbar-color: #888 #222; }
      @media (prefers-reduced-motion: reduce) { .tc-btn { transition: none; } }
    `}</style>
  );
}

// ── Panel ────────────────────────────────────────────────────────────────────
interface PanelProps {
  title?: string;
  width?: number;
  onClose?: () => void;
  children: ReactNode;
  style?: CSSProperties;
}

export function Panel({ title, width = 430, onClose, children, style }: PanelProps) {
  return (
    <div
      data-no-look="1"
      onClick={event => event.stopPropagation()}
      onTouchStart={event => event.stopPropagation()}
      className="tc-scroll"
      style={{
        width: `min(${width}px, 92vw)`, padding: 22, boxSizing: 'border-box',
        background: 'rgba(30,30,30,0.94)', border: '2px solid #eee',
        boxShadow: '0 4px 0 rgba(0,0,0,0.7)', color: '#fff',
        maxHeight: 'calc(100dvh - 36px)', overflowY: 'auto',
        touchAction: 'manipulation', fontFamily: MENU_FONT,
        ...style,
      }}
    >
      {title && (
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 18 }}>
          <div style={{ fontSize: 22, letterSpacing: 2, flex: 1, textAlign: onClose ? 'left' : 'center' }}>{title}</div>
          {onClose && (
            <button
              type="button"
              aria-label="Schließen"
              data-touch-btn="1"
              className="tc-btn"
              {...tapProps(onClose)}
              style={{ background: 'transparent', border: 0, color: '#fff', fontSize: 22, cursor: 'pointer' }}
            >✕</button>
          )}
        </div>
      )}
      {children}
    </div>
  );
}

export function SectionLabel({ children }: { children: ReactNode }) {
  return <div style={{ fontSize: 13, letterSpacing: 1, margin: '0 0 9px', color: '#fff' }}>{children}</div>;
}

export function Divider() {
  return <div style={{ height: 2, background: 'rgba(255,255,255,0.16)', margin: '16px 0' }} />;
}

// ── Knöpfe ───────────────────────────────────────────────────────────────────
export type BtnVariant = 'default' | 'primary' | 'info' | 'danger' | 'selected' | 'plain';

const VARIANTS: Record<BtnVariant, { background: string; border: string }> = {
  default:  { background: 'rgba(55,55,55,0.95)',  border: '#ddd' },
  primary:  { background: 'rgba(75,130,60,0.96)', border: '#efffdc' },
  info:     { background: 'rgba(55,95,125,0.95)', border: '#d5ecff' },
  danger:   { background: 'rgba(130,45,40,0.96)', border: '#ffd0c8' },
  selected: { background: 'rgba(91,142,75,0.95)', border: '#d8ffb0' },
  plain:    { background: 'rgba(35,35,35,0.88)',  border: '#f1f1f1' },
};

interface BtnProps {
  label?: string;
  onAction: () => void;
  variant?: BtnVariant;
  size?: 'sm' | 'md' | 'lg';
  disabled?: boolean;
  silent?: boolean;
  ariaLabel?: string;
  ariaPressed?: boolean;
  style?: CSSProperties;
  children?: ReactNode;
}

export function Btn({
  label, onAction, variant = 'default', size = 'md', disabled = false, silent = false,
  ariaLabel, ariaPressed, style, children,
}: BtnProps) {
  const colors = VARIANTS[variant];
  const sizing = size === 'lg'
    ? { padding: '12px 20px', fontSize: 17, letterSpacing: 2 }
    : size === 'sm'
      ? { padding: '8px 8px', fontSize: 12, letterSpacing: 1 }
      : { padding: '11px 8px', fontSize: 13, letterSpacing: 1 };
  const run = () => {
    if (disabled) return;
    if (!silent) playMenuClickSound();
    onAction();
  };
  return (
    <button
      type="button"
      data-touch-btn="1"
      className="tc-btn"
      disabled={disabled}
      aria-label={ariaLabel}
      aria-pressed={ariaPressed}
      {...tapProps(run, disabled)}
      style={{
        background: disabled ? '#3a3a3a' : colors.background,
        border: `2px solid ${disabled ? '#777' : colors.border}`,
        color: disabled ? '#9a9a9a' : '#fff',
        fontFamily: MENU_FONT, cursor: disabled ? 'not-allowed' : 'pointer',
        boxShadow: '0 3px 0 rgba(0,0,0,0.65)',
        ...sizing, ...style,
      }}
    >{children ?? label}</button>
  );
}

export function BtnRow({ children, columns = 2, gap = 9, style }: { children: ReactNode; columns?: number; gap?: number; style?: CSSProperties }) {
  return (
    <div style={{ display: 'grid', gridTemplateColumns: `repeat(${columns}, 1fr)`, gap, ...style }}>{children}</div>
  );
}

// ── Eingabe ──────────────────────────────────────────────────────────────────
interface TextInputProps {
  label: string;
  value: string;
  onChange: (value: string) => void;
  placeholder?: string;
  maxLength?: number;
  inputMode?: 'text' | 'numeric';
  onEnter?: () => void;
  autoFocus?: boolean;
  centered?: boolean;
  big?: boolean;
  disabled?: boolean;
}

export function TextInput({ label, value, onChange, placeholder, maxLength, inputMode = 'text', onEnter, autoFocus, centered, big, disabled }: TextInputProps) {
  return (
    <input
      aria-label={label}
      className="tc-field"
      data-touch-btn="1"
      autoComplete="off"
      autoCorrect="off"
      spellCheck={false}
      autoFocus={autoFocus}
      disabled={disabled}
      inputMode={inputMode}
      maxLength={maxLength}
      placeholder={placeholder}
      value={value}
      onChange={event => onChange(event.target.value)}
      onKeyDown={event => { event.stopPropagation(); if (event.key === 'Enter' && onEnter) onEnter(); }}
      onTouchStart={event => event.stopPropagation()}
      style={{
        width: '100%', boxSizing: 'border-box', padding: big ? '12px 10px' : '10px 10px',
        background: '#151515', border: '2px solid #aaa', color: '#fff',
        fontFamily: MENU_FONT, fontSize: big ? 24 : 14, letterSpacing: big ? 8 : 1,
        textAlign: centered ? 'center' : 'left', outlineColor: '#84c86c',
      }}
    />
  );
}

// ── Regler und Schalter ──────────────────────────────────────────────────────
interface SliderProps {
  label: string;
  value: number;
  min: number;
  max: number;
  step?: number;
  format?: (value: number) => string;
  onChange: (value: number) => void;
  hint?: string;
}

export function Slider({ label, value, min, max, step = 1, format, onChange, hint }: SliderProps) {
  return (
    <div style={{ marginBottom: 18 }}>
      <div style={{ display: 'flex', justifyContent: 'space-between', gap: 12, fontSize: 14, marginBottom: 8 }}>
        <span>{label}</span>
        <b>{format ? format(value) : value}</b>
      </div>
      <input
        aria-label={label}
        className="tc-field"
        data-touch-btn="1"
        type="range"
        min={min}
        max={max}
        step={step}
        value={value}
        onChange={event => onChange(Number(event.target.value))}
        onTouchStart={event => event.stopPropagation()}
        style={{ width: '100%', accentColor: '#70d7ff', touchAction: 'pan-y', margin: 0 }}
      />
      {hint && <div style={{ fontSize: 12, opacity: 0.7, marginTop: 6 }}>{hint}</div>}
    </div>
  );
}

interface SwitchProps {
  label: string;
  checked: boolean;
  onChange: (checked: boolean) => void;
  hint?: string;
}

export function Switch({ label, checked, onChange, hint }: SwitchProps) {
  return (
    <div style={{ marginBottom: 18 }}>
      <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 16, fontSize: 14 }}>
        <span>{label}</span>
        <button
          type="button"
          role="switch"
          aria-checked={checked}
          aria-label={label}
          data-touch-btn="1"
          className="tc-btn"
          {...tapProps(() => { playMenuClickSound(); onChange(!checked); })}
          style={{
            width: 70, height: 32, borderRadius: 16, flexShrink: 0,
            border: '2px solid #eee', cursor: 'pointer',
            background: checked ? '#5f9fbd' : '#444',
            color: '#fff', fontFamily: MENU_FONT,
          }}
        >{checked ? 'AN' : 'AUS'}</button>
      </div>
      {hint && <div style={{ marginTop: 6, fontSize: 11, lineHeight: 1.4, color: '#bbb' }}>{hint}</div>}
    </div>
  );
}

// ── Hinweise ─────────────────────────────────────────────────────────────────
export function Notice({ tone = 'info', children, style }: { tone?: 'info' | 'warn' | 'error'; children: ReactNode; style?: CSSProperties }) {
  const color = tone === 'warn' ? '#ffe0a0' : tone === 'error' ? '#ffb8a8' : '#d8f0c4';
  return (
    <div role="status" style={{ color, fontSize: 11, lineHeight: 1.5, ...style }}>{children}</div>
  );
}
