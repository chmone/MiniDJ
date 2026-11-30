import { useEffect, useRef, type CSSProperties, type PointerEvent, type ReactNode } from 'react';
import type { UiBridge } from '../../preload/ui';
import { FILTER_POS_LIMIT, MUSIC_EQ_LIMIT_DB } from '../../shared/music';
import type { AppState, EngineState } from '../../shared/state';
import { BADGE_COLOUR, badgeText, ENGINE_STOPPED_TEXT, formatDb, formatFilter, formatGain, meterFraction, statusText, type StatusText } from './format';

type View = 'compact' | 'large';

/**
 * Positions in pixels, taken from the old HUD's canvas drawing: `y` values are the vertical
 * centres of rows, `x` values left edges, and `valueX` the right edge of right-aligned values.
 * The bars end a little earlier than the old ones so the longest filter text (`LP 19.6kHz`, shown
 * while the dial leaves the centre) clears them.
 */
const LAYOUT = {
  large: {
    width: 366, radius: 15, dot: { x: 17, y: 15 }, titleX: 32, headerY: 18, titleSize: 13, badgeX: 331, badgeSize: 11, badgeBold: true,
    toggle: { x: 337, y: 7 }, ruleInset: 18, rules: [36, 106, 222, 262],
    rows: { label: 20, left: 114, right: 266, valueX: 345, size: 13, valueSize: 13, filterValueSize: 12 },
    eq: [150, 176, 202], filt: 242,
  },
  compact: {
    width: 240, radius: 12, dot: { x: 12, y: 11 }, titleX: 26, headerY: 14, titleSize: 12, badgeX: 208, badgeSize: 10, badgeBold: false,
    toggle: { x: 214, y: 6 }, ruleInset: 11, rules: [29, 100, 130], statusY: 142,
    rows: { label: 13, left: 52, right: 160, valueX: 228, size: 12, valueSize: 12, filterValueSize: 10.5 },
    eq: [44, 65, 86], filt: 116,
  },
} as const;
type Rows = (typeof LAYOUT)[View]['rows'];

/** In the compact view, a badge longer than this (`KEYS UNAVAILABLE`) leaves room for the title's first word only. */
const LONG_BADGE_CHARS = 12;

/**
 * The large view's source block and footer. The meter starts a little right of where the old HUD's
 * did, so that the status line has room for its longest word (`CHECK OUTPUT`).
 */
const SOURCE = { labelX: 20, y: 58, gainSize: 15, statusY: 84, meterLeft: 132, meterRight: 344, footerY: 284, footerLeftX: 19, sectionY: 124 } as const;

const STATUS_COLOUR: Record<StatusText, string> = {
  PLAYING: 'var(--green)', CLUTCH: 'var(--orange)', MUTED: 'var(--red)', 'NO SOUND': 'var(--orange)', 'NO INPUT': 'var(--red)', STARTING: 'var(--muted)',
  'CHECK OUTPUT': 'var(--orange)', 'NO CABLE': 'var(--red)', 'NO SPEAKERS': 'var(--red)', 'MIC BLOCKED': 'var(--red)', 'NO GUARD': 'var(--red)', 'NOT SET UP': 'var(--red)',
  'HELPER LOST': 'var(--red)', [ENGINE_STOPPED_TEXT]: 'var(--red)',
};

/** The level meter falls by this factor every 100 ms… */
const METER_FALL_PER_100MS = 0.81;
/** …and to empty once no state has arrived for this long. */
const METER_STALE_MS = 300;

/** Text placed by its vertical centre. */
function Text(p: { x?: number; right?: number; y: number; size: number; colour?: string; bold?: boolean; maxWidth?: number; testId?: string; children: ReactNode }) {
  const style: CSSProperties = { top: p.y, fontSize: p.size, color: p.colour };
  if (p.maxWidth !== undefined) Object.assign(style, { maxWidth: p.maxWidth, overflow: 'hidden', textOverflow: 'ellipsis' });
  if (p.right !== undefined) style.right = p.right;
  else style.left = p.x;
  return <div className={`el t${p.bold ? ' bold' : ''}`} style={style} data-testid={p.testId}>{p.children}</div>;
}

/** A centre-origin bar over ±`limit`, with its centre tick. */
function CentreBar(p: { rows: Rows; y: number; value: number | null; limit: number; colour: string; tick: string; testId?: string }) {
  const { left, right } = p.rows;
  const mid = (left + right) / 2;
  const half = (right - left) / 2;
  const v = p.value === null ? 0 : Math.max(-p.limit, Math.min(p.limit, p.value));
  const end = mid + (v / p.limit) * half;
  const from = Math.min(mid, end);
  const width = Math.abs(end - mid);
  return (
    <>
      <div className="el track" style={{ left, top: p.y - 4, width: right - left, height: 8 }} data-testid={p.testId} />
      {width > 0.5 && <div className="el fill" style={{ left: from, top: p.y - 4, width, height: 8, background: p.colour }} />}
      <div className="el tick" style={{ left: Math.round(mid), top: p.y - 7, background: p.tick }} />
    </>
  );
}

function EqRow(p: { view: View; y: number; label: string; db: number | null; colour: string; testId: string }) {
  const rows = LAYOUT[p.view].rows;
  const width = LAYOUT[p.view].width;
  return (
    <>
      <Text x={rows.label} y={p.y} size={rows.size} colour="var(--muted)" bold>{p.label}</Text>
      <CentreBar rows={rows} y={p.y} value={p.db} limit={MUSIC_EQ_LIMIT_DB} colour={p.colour} tick="var(--tick)" />
      <Text right={width - rows.valueX} y={p.y} size={rows.valueSize} colour={p.db === null ? 'var(--muted)' : 'var(--text)'} testId={p.testId}>
        {p.db === null ? '—' : formatDb(p.db)}
      </Text>
    </>
  );
}

function FilterRow(p: { view: View; y: number; engine: EngineState | null }) {
  const rows = LAYOUT[p.view].rows;
  const width = LAYOUT[p.view].width;
  const pos = p.engine?.music.filterPos ?? null;
  const centred = pos === null || formatFilter(pos) === 'CENTER';
  const effective = !!p.engine?.music.filterOn && !centred;
  return (
    <>
      <Text x={rows.label} y={p.y} size={rows.size} colour="var(--muted)" bold>FILT</Text>
      <CentreBar rows={rows} y={p.y} value={pos} limit={FILTER_POS_LIMIT} colour={effective ? 'var(--green)' : 'var(--dim)'} tick={centred ? 'var(--text)' : 'var(--tick-off)'} testId="filter-track" />
      <Text right={width - rows.valueX} y={p.y} size={rows.filterValueSize} colour={effective ? 'var(--text)' : 'var(--muted)'} testId="filter-value">
        {pos === null ? '—' : formatFilter(pos)}
      </Text>
    </>
  );
}

/**
 * The music level: rises at once to the louder channel's peak and falls back slowly, driven by
 * animation frames. Frames run only while there is something to show: at rest (empty, and nothing
 * with a level arriving) no frame is requested and nothing is written.
 */
function Meter(p: { engine: EngineState | null }) {
  const fill = useRef<HTMLDivElement>(null);
  const target = useRef({ value: 0, at: 0 });
  const loop = useRef({ shown: 0, last: 0, frame: 0, written: '' });
  const tick = useRef((now: number) => {
    const l = loop.current;
    const t = target.current;
    const want = now - t.at > METER_STALE_MS ? 0 : t.value;
    l.shown = Math.max(want, l.shown * Math.pow(METER_FALL_PER_100MS, Math.max(0, now - l.last) / 100));
    if (l.shown < 0.002) l.shown = 0;
    l.last = now;
    const width = `${(l.shown * 100).toFixed(1)}%`;
    if (fill.current && width !== l.written) {
      fill.current.style.width = width;
      l.written = width;
    }
    l.frame = l.shown === 0 && want === 0 ? 0 : requestAnimationFrame(tick.current);
  });
  useEffect(() => {
    const e = p.engine;
    const value = e && e.audioFlowing ? meterFraction(Math.max(e.music.peakDb[0], e.music.peakDb[1])) : 0;
    target.current = { value, at: performance.now() };
    const l = loop.current;
    if (l.frame === 0 && value > 0) {
      l.last = performance.now();
      l.frame = requestAnimationFrame(tick.current);
    }
  }, [p.engine]);
  useEffect(() => {
    const l = loop.current;
    return () => {
      cancelAnimationFrame(l.frame);
      l.frame = 0;
    };
  }, []);
  return (
    <div className="el track" style={{ left: SOURCE.meterLeft, top: SOURCE.statusY - 4, width: SOURCE.meterRight - SOURCE.meterLeft, height: 9 }}>
      <div ref={fill} className="meter-fill" data-testid="meter-fill" />
    </div>
  );
}

/** Moves the window with the pointer while the left button is held, and says when the drag ends. */
function useDrag(bridge: UiBridge) {
  const drag = useRef<{ x: number; y: number; moved: boolean } | null>(null);
  return {
    onPointerDown: (e: PointerEvent<HTMLDivElement>) => {
      if (e.button !== 0) return;
      e.currentTarget.setPointerCapture(e.pointerId);
      drag.current = { x: e.screenX, y: e.screenY, moved: false };
    },
    onPointerMove: (e: PointerEvent<HTMLDivElement>) => {
      const d = drag.current;
      if (!d) return;
      const dx = e.screenX - d.x;
      const dy = e.screenY - d.y;
      if (dx === 0 && dy === 0) return;
      d.x = e.screenX;
      d.y = e.screenY;
      d.moved = true;
      bridge.dragBy(dx, dy);
    },
    onPointerUp: () => {
      if (drag.current?.moved) bridge.dragEnd();
      drag.current = null;
    },
    onPointerCancel: () => {
      if (drag.current?.moved) bridge.dragEnd();
      drag.current = null;
    },
  };
}

export function Hud(p: { state: AppState | null; bridge: UiBridge; fallbackView: View }) {
  const s = p.state;
  const view: View = s?.hud.view ?? p.fallbackView;
  const L = LAYOUT[view];
  const engine = s?.engine ?? null;
  const live = !!engine && engine.audioFlowing && engine.input.status === 'ok';
  const badge = s ? badgeText(s.keypad) : null;
  const status = s ? statusText(s) : 'STARTING';
  const drag = useDrag(p.bridge);
  const music = engine?.music;

  return (
    <div
      className="hud"
      data-testid="hud-root"
      data-view={view}
      style={{ borderRadius: L.radius }}
      {...drag}
      onContextMenu={(e) => { e.preventDefault(); p.bridge.contextMenu(); }}
    >
      <div className="el dot" data-testid="status-dot" data-live={live} style={{ left: L.dot.x, top: L.dot.y, width: 6, height: 6, background: live ? 'var(--green)' : 'var(--red)' }} />
      <Text x={L.titleX} y={L.headerY} size={L.titleSize} bold testId="hud-title">{view === 'compact' && badge !== null && badge.length > LONG_BADGE_CHARS ? 'MINIDJ' : 'MINIDJ · MUSIC'}</Text>
      {badge && <Text right={L.width - L.badgeX} y={L.headerY} size={L.badgeSize} colour={BADGE_COLOUR[badge]} bold={L.badgeBold} testId="armed-badge">{badge}</Text>}
      <button
        type="button"
        className="el toggle"
        data-testid="view-toggle"
        title={view === 'large' ? 'Compact view' : 'Large view'}
        style={{ left: L.toggle.x, top: L.toggle.y }}
        onPointerDown={(e) => e.stopPropagation()}
        onClick={() => p.bridge.command({ cmd: 'toggleHudView' })}
      >
        {view === 'large' ? '↙' : '↗'}
      </button>
      {L.rules.map((y) => <div key={y} className="el rule" style={{ top: y, left: L.ruleInset, right: L.ruleInset }} />)}

      {view === 'large' && (
        <>
          <Text x={SOURCE.labelX} y={SOURCE.y} size={13} bold>{s?.source.label ?? 'MUSIC'}</Text>
          <Text right={L.width - L.rows.valueX} y={SOURCE.y} size={SOURCE.gainSize} colour={music ? 'var(--orange)' : 'var(--muted)'} bold testId="gain-value">
            {music ? formatGain(music.gainDb) : '—'}
          </Text>
          <Text x={SOURCE.labelX} y={SOURCE.statusY} size={12} colour={STATUS_COLOUR[status]} testId="status-text">{status}</Text>
          {/* An engine that stopped has no level to show, and its message needs the whole line. */}
          {!s?.engineStopped && <Meter engine={engine} />}
          <Text x={SOURCE.labelX} y={SOURCE.sectionY} size={12} colour="var(--muted)" bold>3-BAND EQ</Text>
        </>
      )}

      <EqRow view={view} y={L.eq[0]} label="HIGH" db={music?.eqHighDb ?? null} colour="var(--blue)" testId="eq-high-value" />
      <EqRow view={view} y={L.eq[1]} label="MID" db={music?.eqMidDb ?? null} colour="var(--green)" testId="eq-mid-value" />
      <EqRow view={view} y={L.eq[2]} label="LOW" db={music?.eqLowDb ?? null} colour="var(--orange)" testId="eq-low-value" />
      <FilterRow view={view} y={L.filt} engine={engine} />

      {view === 'compact' && <Text x={L.ruleInset + 2} y={LAYOUT.compact.statusY} size={11} colour={STATUS_COLOUR[status]} testId="status-text">{status}</Text>}

      {view === 'large' && (
        <>
          <Text x={SOURCE.footerLeftX} y={SOURCE.footerY} size={11} colour="var(--muted)" maxWidth={150}>{engine?.input.label ?? 'No input yet'}</Text>
          <Text right={L.width - L.rows.valueX} y={SOURCE.footerY} size={11} colour="var(--muted)">DRAG  •  RIGHT-CLICK SETTINGS</Text>
        </>
      )}
    </div>
  );
}
