import { StrictMode, useSyncExternalStore, type CSSProperties } from 'react';
import { createRoot } from 'react-dom/client';
import type { GuideKey, UiBridge } from '../../preload/ui';
import { ACTION_LABELS } from '../../shared/actions';
import type { AppState } from '../../shared/state';
import { forwardKeys } from '../shared/keys';
import { BADGE_COLOUR, badgeText } from '../hud/format';
import { guideLegend, layerLine } from './legend';
import '../hud/hud.css';

declare global {
  interface Window {
    minidj: UiBridge;
  }
}

const bridge = window.minidj;
forwardKeys(window, bridge);

// A file or link dropped on the window must not open in it.
for (const type of ['dragover', 'drop'] as const) window.addEventListener(type, (e) => e.preventDefault());

// The latest key table and state; each new one replaces the last.
let keys: GuideKey[] = [];
let state: AppState | null = null;
const listeners = new Set<() => void>();
const changed = () => { for (const l of listeners) l(); };
bridge.onGuide((k) => { keys = Array.isArray(k) ? k : []; changed(); });
bridge.onState((s) => { state = s; changed(); });
const subscribe = (l: () => void) => {
  listeners.add(l);
  return () => listeners.delete(l);
};

/** Where each key sits on a numeric keypad: [column, row, columns spanned, rows spanned]. */
const PAD: readonly [key: string, col: number, row: number, cols: number, rows: number][] = [
  ['/', 2, 1, 1, 1], ['*', 3, 1, 1, 1], ['-', 4, 1, 1, 1],
  ['7', 1, 2, 1, 1], ['8', 2, 2, 1, 1], ['9', 3, 2, 1, 1], ['+', 4, 2, 1, 2],
  ['4', 1, 3, 1, 1], ['5', 2, 3, 1, 1], ['6', 3, 3, 1, 1],
  ['1', 1, 4, 1, 1], ['2', 2, 4, 1, 1], ['3', 3, 4, 1, 1], ['enter', 4, 4, 1, 2],
  ['0', 1, 5, 2, 1], ['.', 3, 5, 1, 1],
];

const keyName = (key: string) => (key === 'enter' ? 'Enter' : key);
const place = (col: number, row: number, cols: number, rows: number): CSSProperties => ({ gridColumn: `${col} / span ${cols}`, gridRow: `${row} / span ${rows}` });

function Guide() {
  useSyncExternalStore(subscribe, () => keys);
  useSyncExternalStore(subscribe, () => state);
  const labels = new Map(keys.map((k) => [k.key, k.label]));
  const badge = state ? badgeText(state.keypad) : null;
  const legend = guideLegend(keys);
  return (
    <div className="guide" data-testid="guide-root">
      <div className="guide-head">
        <span className="guide-title">MUSIC KEYS</span>
        {badge && <span className="guide-sub" style={{ color: BADGE_COLOUR[badge] }}>{badge}</span>}
        <button type="button" className="guide-close" data-testid="guide-close" title="Close" onClick={() => bridge.command({ cmd: 'showGuide', show: false })}>×</button>
      </div>
      <div className="pad">
        <div className="key numlock" style={place(1, 1, 1, 1)}>
          <span className="key-name">Num</span>
          <span className="key-label">Off arms the keys</span>
        </div>
        {PAD.map(([key, col, row, cols, rows]) => {
          const label = labels.get(key) ?? ACTION_LABELS.none;
          const star = key === '*' ? '' : layerLine(labels, '*', key);
          const enter = key === 'enter' ? '' : layerLine(labels, 'enter', key);
          const unassigned = label === ACTION_LABELS.none && star === '' && enter === '';
          return (
            <div key={key} className={`key${unassigned ? ' unassigned' : ''}`} style={place(col, row, cols, rows)} data-testid={`guide-key-${key}`}>
              <span className="key-name">{keyName(key)}</span>
              <span className="key-label">{label}</span>
              {key !== '*' && <span className="key-layer" data-testid={`guide-star-${key}`}>{star}</span>}
              {key !== 'enter' && <span className="key-enter" data-testid={`guide-enter-${key}`}>{enter}</span>}
            </div>
          );
        })}
      </div>
      {legend !== '' && <div className="guide-foot" data-testid="guide-legend">{legend}</div>}
    </div>
  );
}

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <Guide />
  </StrictMode>,
);
