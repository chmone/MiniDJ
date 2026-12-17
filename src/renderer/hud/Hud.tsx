import { Fragment, useEffect, useLayoutEffect, useRef, useState, type CSSProperties, type PointerEvent, type ReactNode, type Ref } from 'react';
import type { UiBridge } from '../../preload/ui';
import { FILTER_POS_LIMIT, MUSIC_EQ_LIMIT_DB } from '../../shared/music';
import { LOOK_AHEAD_GROWTH_PX, lookAheadOn } from '../../shared/lookAhead';
import type { AppEngineState, AppState } from '../../shared/state';
import {
  BADGE_COLOUR, badgeText, compactStatus, ENGINE_STOPPED_TEXT, formatDb, formatFilter, formatGain, formatTempo, fxLine, LADDER_SIDE_SEGMENTS, ladderLit, liveMark, meterFraction,
  meterSegmentsLit, METER_SEGMENTS, recMark, STATUS_COLOUR, statusText, withRec, type LiveMark,
} from './format';
import { LookAheadStrip } from './LookAheadStrip';
import type { ColumnStore } from './lookAheadStrip';

type View = 'compact' | 'large';

/**
 * Positions in pixels, taken from the old HUD's canvas drawing: `y` values are the vertical
 * centres of rows, `x` values left edges, and `valueX` the right edge of right-aligned values.
 * The ladders end a little earlier than the old bars did so the longest filter text (`LP 19.6kHz`,
 * shown while the dial leaves the centre) clears them. The header band reaches the first rule.
 */
const LAYOUT = {
  large: {
    width: 366, radius: 6, dot: { x: 17, y: 15 }, titleX: 32, headerY: 18, titleSize: 13, badgeX: 331, badgeSize: 11, badgeBold: true,
    toggle: { x: 337, y: 7 }, ruleInset: 18, rules: [36, 106, 222, 262],
    rows: { label: 20, left: 114, right: 266, valueX: 345, size: 13, valueSize: 13, filterValueSize: 12 },
    eq: [150, 176, 202], filt: 242,
  },
  compact: {
    width: 240, radius: 6, dot: { x: 12, y: 11 }, titleX: 26, headerY: 14, titleSize: 12, badgeX: 208, badgeSize: 10, badgeBold: false,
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
/** The tempo's right edge on the source row, the source name's widest, and the effects line's right edge (large view). */
const TEMPO_RIGHT = 268, SOURCE_MAX_WIDTH = 190, EFFECTS_RIGHT = 345;
/** The compact status line's widest, so that it ends 11 px from the window's edge (it starts 14 px in, past the panel's border). */
const COMPACT_STATUS_MAX_WIDTH = 215;
const METER_WIDTH = SOURCE.meterRight - SOURCE.meterLeft;

/** Streaming: the compact view's LIVE mark ends here (its right edge, in pixels from the left). */
const LIVE_MARK_COMPACT_RIGHT = 228;
/** Streaming: the compact status line ends at least this far before the LIVE mark. */
const LIVE_MARK_COMPACT_GAP = 4;

/** The level meter falls by this factor every 100 ms… */
const METER_FALL_PER_100MS = 0.81;
/** …and to empty once no state has arrived for this long. */
const METER_STALE_MS = 300;

/** Text placed by its vertical centre; a `label` is a printed legend (warm grey, semi-bold, spaced). */
function Text(p: { x?: number; right?: number; y: number; size: number; colour?: string; bold?: boolean; label?: boolean; maxWidth?: number; testId?: string; children: ReactNode }) {
  const style: CSSProperties = { top: p.y, fontSize: p.size, color: p.colour };
  if (p.maxWidth !== undefined) Object.assign(style, { maxWidth: p.maxWidth, overflow: 'hidden', textOverflow: 'ellipsis' });
  if (p.right !== undefined) style.right = p.right;
  else style.left = p.x;
  return <div className={`el t${p.bold ? ' bold' : ''}${p.label ? ' label' : ''}`} style={style} data-testid={p.testId}>{p.children}</div>;
}

/**
 * A centre-origin LED ladder over ±`limit`, in the old bar's place: a centre segment, and segments
 * lit outward from it, one per twelfth of the range. `off` dims the lit segments (a filter that is
 * off); `centred` brightens the centre segment.
 */
function Ladder(p: { rows: Rows; y: number; value: number | null; limit: number; off?: boolean; centred?: boolean; testId: string }) {
  const { left, right } = p.rows;
  const lit = ladderLit(p.value, p.limit);
  const segments: ReactNode[] = [];
  for (let i = -LADDER_SIDE_SEGMENTS; i <= LADDER_SIDE_SEGMENTS; i++) {
    const on = i !== 0 && Math.sign(i) === Math.sign(lit) && Math.abs(i) <= Math.abs(lit);
    segments.push(<i key={i} className={i === 0 ? 'seg mid' : on ? 'seg on' : 'seg'} />);
  }
  return (
    <div className={`el ladder${p.off ? ' off' : ''}${p.centred ? ' centred' : ''}`} style={{ left, top: p.y - 4, width: right - left, height: 8 }} data-testid={p.testId}>
      {segments}
    </div>
  );
}

function EqRow(p: { view: View; y: number; label: string; db: number | null; testId: string; ladderTestId: string }) {
  const rows = LAYOUT[p.view].rows;
  const width = LAYOUT[p.view].width;
  return (
    <>
      <Text x={rows.label} y={p.y} size={rows.size} label>{p.label}</Text>
      <Ladder rows={rows} y={p.y} value={p.db} limit={MUSIC_EQ_LIMIT_DB} testId={p.ladderTestId} />
      <Text right={width - rows.valueX} y={p.y} size={rows.valueSize} colour={p.db === null ? 'var(--legend)' : 'var(--ivory)'} testId={p.testId}>
        {p.db === null ? '—' : formatDb(p.db)}
      </Text>
    </>
  );
}

function FilterRow(p: { view: View; y: number; engine: AppEngineState | null }) {
  const rows = LAYOUT[p.view].rows;
  const width = LAYOUT[p.view].width;
  const pos = p.engine?.music.filterPos ?? null;
  const centred = pos === null || formatFilter(pos) === 'CENTER';
  const effective = !!p.engine?.music.filterOn && !centred;
  return (
    <>
      <Text x={rows.label} y={p.y} size={rows.size} label>FILT</Text>
      <Ladder rows={rows} y={p.y} value={pos} limit={FILTER_POS_LIMIT} off={!effective} centred={centred} testId="filter-track" />
      <Text right={width - rows.valueX} y={p.y} size={rows.filterValueSize} colour={effective ? 'var(--ivory)' : 'var(--legend)'} testId="filter-value">
        {pos === null ? '—' : formatFilter(pos)}
      </Text>
    </>
  );
}

/** A row of the meter's segments; `width` makes it that wide whatever holds it. */
function MeterRow(p: { width?: number }) {
  return (
    <div className="meter-row" style={p.width === undefined ? undefined : { width: p.width }}>
      {Array.from({ length: METER_SEGMENTS }, (_, i) => <i key={i} className="seg" />)}
    </div>
  );
}

/**
 * The music level: rises at once to the louder channel's peak and falls back slowly, driven by
 * animation frames. Frames run only while there is something to show: at rest (empty, and nothing
 * with a level arriving) no frame is requested and nothing is written. It lights whole segments:
 * the lit row is cut to k/24 of the meter's width, which falls in the gap after segment k.
 */
function Meter(p: { engine: AppEngineState | null }) {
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
    const width = `${((meterSegmentsLit(l.shown) * 100) / METER_SEGMENTS).toFixed(1)}%`;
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
    <div className="el meter" style={{ left: SOURCE.meterLeft, top: SOURCE.statusY - 4, width: METER_WIDTH, height: 9 }}>
      <MeterRow />
      <div ref={fill} className="meter-fill" data-testid="meter-fill">
        <MeterRow width={METER_WIDTH} />
      </div>
    </div>
  );
}

/**
 * Streaming: the LIVE mark, a light and its word, placed by its vertical centre from the left or the right. A
 * click opens the Go Live panel; pressing on it starts no drag, as with the view button.
 */
function LiveMarkView(p: { mark: LiveMark; bridge: UiBridge; y: number; left?: number; right?: number; markRef?: Ref<HTMLButtonElement> }) {
  const style: CSSProperties = { top: p.y };
  if (p.right !== undefined) style.right = p.right;
  else style.left = p.left;
  return (
    <button
      ref={p.markRef}
      type="button"
      className="el live-mark"
      data-testid="live-mark"
      style={style}
      onPointerDown={(e) => e.stopPropagation()}
      onClick={() => p.bridge.command({ cmd: 'showLivePanel' })}
    >
      <i className={`live-light ${p.mark.light}`} data-testid="live-mark-light" />
      <span data-testid="live-mark-text" style={{ color: p.mark.colour }}>{p.mark.text}</span>
    </button>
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

export function Hud(p: { state: AppState | null; bridge: UiBridge; fallbackView: View; columns?: ColumnStore }) {
  const s = p.state;
  const view: View = s?.hud.view ?? p.fallbackView;
  const L = LAYOUT[view];
  const engine = s?.engine ?? null;
  const live = !!engine && engine.audioFlowing && engine.input.status === 'ok';
  const badge = s ? badgeText(s.keypad) : null;
  const status = s ? statusText(s) : 'STARTING';
  const drag = useDrag(p.bridge);
  const music = engine?.music;
  // Look-ahead on: a strip below the header, and everything under the header moves down to make room.
  const lookAhead = lookAheadOn(engine);
  const shift = lookAhead ? LOOK_AHEAD_GROWTH_PX[view] : 0;
  const titleShort = view === 'compact' && badge !== null && badge.length > LONG_BADGE_CHARS;
  // The loop, the effects and the tempo show only while the music flows: a stopped or silent engine's are no
  // longer true, and STARTING and AUDIO STOPPED always show whole in the compact line.
  const flowing = !s?.engineStopped && !!engine?.audioFlowing;
  const parts = flowing ? fxLine(engine) : [];
  const tempo = flowing ? formatTempo(engine?.tempo) : '';
  // Recording: the REC mark in the large view's footer, and the time on the compact status line.
  const rec = recMark(s?.record);
  // The compact line: the status, the recording's time while recording, then what is on or behind, named only while
  // the music flows. REC comes before the effects, so that a line cut short loses them first and REC stays in its
  // place while they come and go.
  const statusLine = withRec(status, status, s?.record);
  const compactText = flowing ? compactStatus(statusLine, parts) : statusLine;
  // Streaming: the LIVE mark while Go Live is not off. In the compact view it sits at the status line's right end,
  // left out while the status needs the whole line, and the line is cut with an ellipsis before it.
  const mark = liveMark(s?.live);
  const compactMark = view === 'compact' && status !== ENGINE_STOPPED_TEXT ? mark : null;
  const compactMarkRef = useRef<HTMLButtonElement>(null);
  // Where the mark begins once drawn, in the coordinates `left` places things in (inside the HUD's border).
  const [compactMarkLeft, setCompactMarkLeft] = useState<number | null>(null);
  useLayoutEffect(() => {
    const el = compactMarkRef.current;
    const box = el?.offsetParent;
    setCompactMarkLeft(el && box ? Math.floor(el.getBoundingClientRect().left - box.getBoundingClientRect().left - box.clientLeft) : null);
  }, [compactMark?.text]);
  const compactStatusMaxWidth = compactMark && compactMarkLeft !== null
    ? Math.max(0, compactMarkLeft - LIVE_MARK_COMPACT_GAP - (LAYOUT.compact.ruleInset + 2))
    : COMPACT_STATUS_MAX_WIDTH;

  return (
    <div
      className="hud"
      data-testid="hud-root"
      data-view={view}
      style={{ borderRadius: L.radius }}
      {...drag}
      onContextMenu={(e) => { e.preventDefault(); p.bridge.contextMenu(); }}
    >
      <div className="el band" style={{ left: 0, top: 0, right: 0, height: L.rules[0] }} />
      <div className="el light" data-testid="status-dot" data-live={live} style={{ left: L.dot.x, top: L.dot.y }} />
      <Text x={L.titleX} y={L.headerY} size={L.titleSize} bold testId="hud-title">
        MINIDJ{!titleShort && <span className="legend">{' · MUSIC'}</span>}
      </Text>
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
      {/* The first rule is the band's lower edge, from side to side; the others are inset. */}
      <div className="el rule" style={{ top: L.rules[0], left: 0, right: 0 }} />
      {lookAhead && engine && <LookAheadStrip view={view} engine={engine} columns={p.columns} />}

      {/* Everything below the header; it moves down by the strip's height while look-ahead is on. Its children keep their coordinates. */}
      <div className="el" data-testid="hud-below" style={{ left: 0, right: 0, top: shift, height: 0 }}>
      {L.rules.slice(1).map((y) => <div key={y} className="el rule" style={{ top: y, left: L.ruleInset, right: L.ruleInset }} />)}

      {view === 'large' && (
        <>
          <Text x={SOURCE.labelX} y={SOURCE.y} size={13} bold maxWidth={SOURCE_MAX_WIDTH} testId="source-label">{s?.source.label ?? 'MUSIC'}</Text>
          {tempo !== '' && <Text right={L.width - TEMPO_RIGHT} y={SOURCE.y} size={12} colour="var(--legend)" testId="tempo">{tempo}</Text>}
          <Text right={L.width - L.rows.valueX} y={SOURCE.y} size={SOURCE.gainSize} colour={music ? 'var(--hot)' : 'var(--legend)'} bold testId="gain-value">
            {music ? formatGain(music.gainDb) : '—'}
          </Text>
          <Text x={SOURCE.labelX} y={SOURCE.statusY} size={12} colour={STATUS_COLOUR[status]} testId="status-text">{status}</Text>
          {/* An engine that stopped has no level to show, and its message needs the whole line. */}
          {!s?.engineStopped && <Meter engine={engine} />}
          {/* The loop and the effects, where the old HUD printed 3-BAND EQ: one span a part, two spaces apart. */}
          <Text x={SOURCE.labelX} y={SOURCE.sectionY} size={11} label maxWidth={EFFECTS_RIGHT - SOURCE.labelX} testId="effects">
            {parts.map((p, i) => <Fragment key={i}>{i > 0 && '  '}<span data-testid={`fx-${i}`} style={{ color: `var(--${p.colour})` }}>{p.text}</span></Fragment>)}
          </Text>
        </>
      )}

      <EqRow view={view} y={L.eq[0]} label="HIGH" db={music?.eqHighDb ?? null} testId="eq-high-value" ladderTestId="eq-high-ladder" />
      <EqRow view={view} y={L.eq[1]} label="MID" db={music?.eqMidDb ?? null} testId="eq-mid-value" ladderTestId="eq-mid-ladder" />
      <EqRow view={view} y={L.eq[2]} label="LOW" db={music?.eqLowDb ?? null} testId="eq-low-value" ladderTestId="eq-low-ladder" />
      <FilterRow view={view} y={L.filt} engine={engine} />

      {view === 'compact' && <Text x={L.ruleInset + 2} y={LAYOUT.compact.statusY} size={11} colour={STATUS_COLOUR[status]} maxWidth={compactStatusMaxWidth} testId="status-text">{compactText}</Text>}
      {/* Streaming: on the compact status line's right, left out while the status needs the whole line. */}
      {compactMark && <LiveMarkView mark={compactMark} bridge={p.bridge} y={LAYOUT.compact.statusY} right={L.width - LIVE_MARK_COMPACT_RIGHT} markRef={compactMarkRef} />}

      {view === 'large' && (
        <>
          {/* The marks, a row at the footer's left where the input's name was (it is in the settings window now):
              the streaming step's LIVE mark while Go Live is not off, as it draws it (the row places it), then REC,
              which starts or stops a recording. */}
          <div className="el marks" data-testid="footer-marks" style={{ left: SOURCE.footerLeftX, top: SOURCE.footerY }}>
            {mark && <LiveMarkView mark={mark} bridge={p.bridge} y={0} />}
            <button
              type="button"
              className={rec.on ? 'mark rec on' : 'mark rec'}
              data-testid="rec-mark"
              title={rec.on ? 'Stop recording' : 'Start recording'}
              onPointerDown={(e) => e.stopPropagation()}
              onClick={() => p.bridge.command({ cmd: 'toggleRecording' })}
            >
              {rec.text}
            </button>
          </div>
          {/* The hint gives way while a mark is lit: LIVE 100 with ● REC 1:02:05 needs the room. */}
          {!mark && !rec.on && <Text right={L.width - L.rows.valueX} y={SOURCE.footerY} size={11} colour="var(--legend)" testId="footer-hint">DRAG  •  RIGHT-CLICK SETTINGS</Text>}
        </>
      )}
      </div>
    </div>
  );
}
