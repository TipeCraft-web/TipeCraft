import type { CSSProperties } from 'react';

export const HUD_PILL_STYLE: CSSProperties = {
  display: 'inline-flex',
  alignItems: 'center',
  justifyContent: 'center',
  boxSizing: 'border-box',
  minHeight: 32,
  padding: '7px 11px',
  borderRadius: 8,
  background: 'rgba(30,30,30,0.88)',
  border: '1px solid rgba(220,220,220,0.72)',
  boxShadow: '0 2px 5px rgba(0,0,0,0.55)',
  color: '#fff',
  font: '700 12px/16px "Courier New", monospace',
  whiteSpace: 'nowrap',
  touchAction: 'manipulation',
  userSelect: 'none',
};
