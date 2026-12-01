// The Go Live panel: the links, the listener count, the stream settings and Go Live / Stop, in the HUD's look.
import { useEffect, useRef, useState } from 'react';
import type { UiBridge } from '../../preload/ui';
import type { AppState } from '../../shared/state';
import { DEFAULT_STREAM, LIVE_OFF, STREAM_CAP_MAX, STREAM_CAP_MIN, STREAM_KBPS, type LiveState, type StreamSettings } from '../../shared/stream';
import { countLine, FIREWALL_LINE, panelStatus, uploadLine } from './words';

/** COPY reads COPIED for this long after a click. */
const COPIED_MS = 1500;

/** The header's light: vermilion while live, amber while starting or with a warning, red when it failed, unlit when off. */
function lightOf(live: LiveState): string {
  if (live.status === 'off') return '';
  if (live.status === 'failed') return ' red';
  return live.status === 'starting' || live.problem !== null ? ' amber' : ' hot';
}

function CopyButton(p: { testId: string; disabled: boolean; onCopy: () => void }) {
  const [copied, setCopied] = useState(false);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  useEffect(() => () => { if (timer.current !== null) clearTimeout(timer.current); }, []);
  const click = () => {
    p.onCopy();
    setCopied(true);
    if (timer.current !== null) clearTimeout(timer.current);
    timer.current = setTimeout(() => setCopied(false), COPIED_MS);
  };
  return <button type="button" className="cap" data-testid={p.testId} disabled={p.disabled} onClick={click}>{copied ? 'COPIED' : 'COPY'}</button>;
}

/** The DJ name field: sent on Enter or when it loses focus, when it is not empty and differs; otherwise it goes back. */
function DjName(p: { saved: string; send: (dj: string) => void }) {
  const [text, setText] = useState(p.saved);
  const editing = useRef(false);
  useEffect(() => { if (!editing.current) setText(p.saved); }, [p.saved]);
  const commit = () => {
    editing.current = false;
    const name = text.trim();
    if (name !== '' && name !== p.saved) p.send(name);
    else setText(p.saved);
  };
  return (
    <input
      className="field"
      data-testid="live-dj"
      maxLength={40}
      spellCheck={false}
      value={text}
      onFocus={() => { editing.current = true; }}
      onChange={(e) => setText(e.target.value)}
      onBlur={commit}
      onKeyDown={(e) => { if (e.key === 'Enter') e.currentTarget.blur(); }}
    />
  );
}

export function Panel(p: { state: AppState | null; bridge: UiBridge }) {
  const live = p.state?.live ?? LIVE_OFF;
  const stream: StreamSettings = p.state?.stream ?? DEFAULT_STREAM;
  const send = (c: Parameters<UiBridge['command']>[0]) => p.bridge.command(c);
  const status = panelStatus(live);
  // STOP while starting or live, and after a failure too: it clears the failure (beside TRY AGAIN).
  const on = live.status !== 'off';
  const setStream = (change: Partial<StreamSettings>) => send({ cmd: 'setStream', stream: change });

  return (
    <div className="live" data-testid="live-root">
      <div className="live-head">
        <i className={`live-dot${lightOf(live)}`} data-testid="live-light" />
        <span className="live-title">GO LIVE</span>
        <button type="button" className="live-close" data-testid="live-close" title="Close" onClick={() => window.close()}>×</button>
      </div>

      <div className="live-section">
        <div className={`live-status ${status.tone}`} data-testid="live-status">{status.text}</div>
        {live.status === 'failed' && (
          <div className="live-row">
            <button type="button" className="cap" data-testid="live-retry" onClick={() => send({ cmd: 'goLive' })}>TRY AGAIN</button>
            <button type="button" className="cap" data-testid="live-wifi-instead" onClick={() => { setStream({ lan: true }); send({ cmd: 'goLive', wifiOnly: true }); }}>SHARE ON THIS WI-FI INSTEAD</button>
          </div>
        )}
        <div className="live-label">LINK</div>
        <div className="live-row">
          <input className="field" readOnly data-testid="live-link" value={live.url ?? ''} />
          <CopyButton testId="live-copy" disabled={!live.url} onCopy={() => send({ cmd: 'copyLiveLink', which: 'public' })} />
        </div>
        {live.lanUrl && (
          <div className="live-group" data-testid="live-lan-row">
            <div className="live-label">WI-FI LINK</div>
            <div className="live-row">
              <input className="field" readOnly data-testid="live-lan-link" value={live.lanUrl} />
              <CopyButton testId="live-lan-copy" disabled={false} onCopy={() => send({ cmd: 'copyLiveLink', which: 'lan' })} />
            </div>
          </div>
        )}
        <div className="live-label" data-testid="live-count">{countLine(live.listeners, stream.cap)}</div>
      </div>

      <div className="live-section">
        <div className="live-setting">
          <span className="live-label">DJ NAME</span>
          <DjName saved={stream.dj} send={(dj) => setStream({ dj })} />
        </div>
        <div className="live-setting">
          <span className="live-label">QUALITY</span>
          <div className="live-row tight">
            {STREAM_KBPS.map((k) => (
              <button key={k} type="button" className={`cap${k === stream.kbps ? ' chosen' : ''}`} data-testid={`live-kbps-${k}`} onClick={() => setStream({ kbps: k })}>{k}</button>
            ))}
            <span className="live-unit">kbps</span>
          </div>
        </div>
        <div className="live-setting">
          <span className="live-label">ROOM</span>
          <div className="live-row tight">
            <button type="button" className="cap" data-testid="live-room-minus" disabled={stream.cap <= STREAM_CAP_MIN} onClick={() => setStream({ cap: stream.cap - 1 })}>−</button>
            <span className="live-room" data-testid="live-room">{stream.cap}</span>
            <button type="button" className="cap" data-testid="live-room-plus" disabled={stream.cap >= STREAM_CAP_MAX} onClick={() => setStream({ cap: stream.cap + 1 })}>+</button>
            <span className="live-unit">listeners</span>
          </div>
        </div>
        <div className="live-note" data-testid="live-upload">{uploadLine(stream.kbps, stream.cap)}</div>
        <div className="live-setting">
          <span className="live-label">WI-FI</span>
          <button type="button" className="cap" data-testid="live-wifi" onClick={() => setStream({ lan: !stream.lan })}>
            <i className={`live-dot${stream.lan ? ' hot' : ''}`} />SHARE ON THIS WI-FI
          </button>
        </div>
        {stream.lan && <div className="live-note" data-testid="live-firewall">{FIREWALL_LINE}</div>}
      </div>

      <div className="live-foot">
        <button type="button" className={`live-go${on ? ' stop' : ''}`} data-testid="live-go" onClick={() => send(on ? { cmd: 'stopLive' } : { cmd: 'goLive' })}>{on ? 'STOP' : 'GO LIVE'}</button>
      </div>
    </div>
  );
}
