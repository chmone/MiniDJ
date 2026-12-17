import { useEffect, useRef } from 'react';
import type { AppEngineState } from '../../shared/state';
import {
  behindText, beatMarks, bandHeights, ColumnStore, lookAheadCaption, nowX, PAST_ALPHA, pixelFrames, steadyNow, STRIP, stripDimmed, stripNow, stripRange,
} from './lookAheadStrip';

type View = 'compact' | 'large';

/**
 * The look-ahead strip: a framed screen under the header showing the coming bars as three nested bars per
 * 10 ms column (bass outermost), beat and bar marks from the grid, and "now" as a line with a flag. It draws
 * on its own animation frames from the latest state, so it scrolls at screen rate between reports.
 */
export function LookAheadStrip(p: { view: View; engine: AppEngineState; columns?: ColumnStore }) {
  const la = p.engine.lookAhead;
  const large = p.view === 'large';
  const geometry = large ? STRIP.large : STRIP.compact;
  const canvas = useRef<HTMLCanvasElement>(null);
  const latest = useRef({ la, columns: p.columns });
  latest.current = { la, columns: p.columns };
  const height = geometry.canvasHeight;

  useEffect(() => {
    let frame = 0;
    let prev: number | null = null;
    const peaks = new Uint8Array(3);
    let colours: { hot: string; amber: string; ivory: string } | null = null;
    const draw = () => {
      frame = requestAnimationFrame(draw);
      const c = canvas.current;
      const { la: s, columns } = latest.current;
      if (!c || !s) return;
      const w = c.clientWidth;
      if (w < 1) return;
      const dpr = window.devicePixelRatio || 1;
      if (c.width !== Math.round(w * dpr) || c.height !== Math.round(height * dpr)) {
        c.width = Math.round(w * dpr);
        c.height = Math.round(height * dpr);
      }
      const g = c.getContext('2d');
      if (!g) return;
      if (!colours) {
        const css = getComputedStyle(c);
        colours = { hot: css.getPropertyValue('--hot').trim() || '#ff5a1f', amber: css.getPropertyValue('--amber').trim() || '#ffb020', ivory: css.getPropertyValue('--ivory').trim() || '#f2ecdf' };
      }
      g.setTransform(dpr, 0, 0, dpr, 0, 0);
      g.clearRect(0, 0, w, height);
      const now = steadyNow(prev, stripNow(s, Date.now()), s.sampleRate);
      prev = now;
      const range = stripRange(now, s.frames);
      const nx = nowX(w);
      const mid = height / 2;
      const unit = height / 2 - 3;
      if (columns) {
        for (let x = 0; x < w; x++) {
          const [a, z] = pixelFrames(x, w, range);
          if (!columns.peak(a, z, peaks)) continue;
          const h = bandHeights(peaks, unit);
          g.globalAlpha = x < nx ? PAST_ALPHA : 1;
          g.fillStyle = colours.hot; g.fillRect(x, mid - h.hot, 1, h.hot * 2);
          g.fillStyle = colours.amber; g.fillRect(x, mid - h.amber, 1, h.amber * 2);
          g.fillStyle = colours.ivory; g.fillRect(x, mid - h.ivory, 1, h.ivory * 2);
        }
      }
      const span = range.to - range.from;
      for (const m of beatMarks(s.grid, range.from, range.to)) {
        const x = Math.round(((m.frame - range.from) * w) / span);
        if (m.bar) {
          g.globalAlpha = 1; g.fillStyle = colours.hot; g.fillRect(x - 1, 0, 2, height);
        } else {
          g.globalAlpha = 0.55; g.fillStyle = colours.ivory; g.fillRect(x, 0, 1, 4); g.fillRect(x, height - 4, 1, 4);
        }
      }
      g.globalAlpha = 1;
      g.fillStyle = colours.ivory;
      g.fillRect(nx - 1, 0, 2, height);
      g.beginPath(); g.moveTo(nx - 5, 0); g.lineTo(nx + 5, 0); g.lineTo(nx, 6); g.closePath(); g.fill();
    };
    frame = requestAnimationFrame(draw);
    return () => cancelAnimationFrame(frame);
  }, [height]);

  if (!la || la.bars === 0) return null;
  const side = geometry.bezelSide;
  return (
    <div className="el la-strip" data-testid="look-ahead-strip" data-dim={stripDimmed(p.engine.tape?.mode)} style={{ left: 0, right: 0, top: 0, height: 0 }}>
      {large && (
        <>
          <div className="el t label" style={{ top: STRIP.large.captionY, left: STRIP.large.labelX, fontSize: 11 }} data-testid="look-ahead-caption">{lookAheadCaption(la.bars)}</div>
          <div className="el t" style={{ top: STRIP.large.captionY, right: 366 - STRIP.large.behindRight, fontSize: 12, color: 'var(--amber)' }} data-testid="look-ahead-behind">
            {behindText(p.engine.tape?.behindMs ?? 0)}
          </div>
        </>
      )}
      <div className="el la-bezel" style={{ top: geometry.bezelTop, left: side, right: side }}>
        <div className="la-screen">
          <canvas ref={canvas} data-testid="look-ahead-canvas" height={height} />
        </div>
      </div>
    </div>
  );
}
