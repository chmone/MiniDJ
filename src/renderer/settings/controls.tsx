// The settings page's shared controls. Each is one row of a group: its label (and a note in plain words)
// on the left, the control on the right, so that the controls of a section line up.
import { useEffect, useId, useRef, useState, type CSSProperties, type ReactNode } from 'react';
import { SLIDER_SEND_MS, throttle } from './throttle';

/**
 * A control shows what the hand just set until the stored settings say the same; if they never do (the
 * change was refused), it shows what is stored again this long after the hand stops.
 */
export const SETTLE_MS = 1000;

/** A row's left side: the label (a `<label>` when it names a form control) and the note under it. */
function RowLabel(p: { label: string; htmlFor?: string; note?: string; noteId?: string }) {
  return (
    <div className="row-label">
      {p.htmlFor ? <label htmlFor={p.htmlFor}>{p.label}</label> : <span className="label">{p.label}</span>}
      {p.note && <p className="note" id={p.noteId}>{p.note}</p>}
    </div>
  );
}

/** A labelled row: the label and its note on the left, the children (a button, say) on the right. */
export function Row(p: { label: string; note?: string; children?: ReactNode }) {
  return (
    <div className="row">
      <RowLabel label={p.label} note={p.note} />
      {p.children !== undefined && <div className="row-control">{p.children}</div>}
    </div>
  );
}

/** An on/off switch: the whole row is the button, the switch at its right; the note goes under it. */
export function Toggle(p: { label: string; note?: string; on: boolean; disabled?: boolean; testId: string; onChange(on: boolean): void }) {
  const noteId = useId();
  return (
    <div className="row toggle-row">
      <button type="button" role="switch" aria-checked={p.on} className={p.on ? 'toggle on' : 'toggle'} disabled={p.disabled} aria-describedby={p.note ? noteId : undefined}
        data-testid={p.testId} onClick={() => p.onChange(!p.on)}>
        <span className="label">{p.label}</span>
        <span className="switch" aria-hidden="true" />
      </button>
      {p.note && <p className="note" id={noteId}>{p.note}</p>}
    </div>
  );
}

/**
 * A slider with its value written beside it. While the hand moves it, it shows where the hand is and
 * sends at most one value every SLIDER_SEND_MS, the last one always (still sent if the window closes
 * first); once the stored value is the last one sent, it shows the stored value again, and so it does
 * a moment after the hand stops if the settings never took it.
 */
export function Slider(p: { label: string; note?: string; value: number; min: number; max: number; step: number; format(v: number): string; testId: string; onChange(v: number): void }) {
  const id = useId();
  const noteId = useId();
  const [moving, setMoving] = useState<number | null>(null);
  const sent = useRef<number | null>(null);
  const onChange = useRef(p.onChange);
  useEffect(() => {
    onChange.current = p.onChange;
  });
  // One throttle for the slider's life (a memo could be dropped and lose a waiting value).
  const [send] = useState(() => throttle((v: number) => {
    sent.current = v;
    onChange.current(v);
  }, SLIDER_SEND_MS));
  useEffect(() => {
    const flush = () => send.flush();
    window.addEventListener('pagehide', flush);
    return () => window.removeEventListener('pagehide', flush);
  }, [send]);
  useEffect(() => {
    if (moving !== null && moving === p.value && sent.current === moving) setMoving(null);
  }, [moving, p.value]);
  useEffect(() => {
    if (moving === null) return;
    const settle = setTimeout(() => setMoving(null), SETTLE_MS);
    return () => clearTimeout(settle);
  }, [moving]);

  const value = moving ?? p.value;
  const fill = `${(Math.min(Math.max((value - p.min) / (p.max - p.min), 0), 1) * 100).toFixed(2)}%`;
  return (
    <div className="row slider">
      <RowLabel label={p.label} htmlFor={id} note={p.note} noteId={noteId} />
      <div className="row-control">
        <input id={id} type="range" min={p.min} max={p.max} step={p.step} value={value} aria-describedby={p.note ? noteId : undefined} aria-valuetext={p.format(value)}
          data-testid={p.testId} style={{ '--fill': fill } as CSSProperties}
          onChange={(e) => {
            const v = Number(e.target.value);
            if (!Number.isFinite(v)) return;
            setMoving(v);
            send(v);
          }} />
        <output htmlFor={id} data-testid={`${p.testId}-value`}>{p.format(value)}</output>
      </div>
    </div>
  );
}

/** A choice from a list, as a native dropdown. */
export function Choice<T extends string>(p: { label: string; note?: string; value: T; options: readonly { value: T; label: string }[]; disabled?: boolean; testId: string; onChange(v: T): void }) {
  const id = useId();
  const noteId = useId();
  return (
    <div className="row choice">
      <RowLabel label={p.label} htmlFor={id} note={p.note} noteId={noteId} />
      <div className="row-control">
        <span className="select">
          <select id={id} value={p.value} disabled={p.disabled} aria-describedby={p.note ? noteId : undefined} data-testid={p.testId} onChange={(e) => p.onChange(e.target.value as T)}>
            {p.options.map((o) => <option key={o.value} value={o.value}>{o.label}</option>)}
          </select>
        </span>
      </div>
    </div>
  );
}
