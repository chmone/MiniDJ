import { useEffect, useId, useRef, useState } from 'react';
import { cleanDjName, DJ_NAME_MAX, STREAM_CAP_MAX, STREAM_CAP_MIN, STREAM_KBPS, uploadMbps, type StreamKbps, type StreamSettings } from '../../../shared/stream';
import { Choice, SETTLE_MS, Slider, Toggle } from '../controls';
import type { SectionProps, SettingsSection } from '../sections';

const QUALITIES = STREAM_KBPS.map((k) => ({ value: String(k), label: `${k} kbps` }));

const listeners = (n: number) => (n === 1 ? '1 listener' : `${n} listeners`);

/**
 * The DJ name as a text box. It is sent when the box loses focus (Enter does that too, and so does the window
 * closing), cleaned as the stream's settings clean a name (control characters removed, trimmed), and only
 * when 1 to 40 characters remain and the name differs from the stored one; otherwise the box shows the
 * stored name again. A name just sent shows until the stored one is the same, or for SETTLE_MS if it never is.
 */
function DjName({ saved, onSend }: { saved: string; onSend(dj: string): void }) {
  const id = useId();
  const noteId = useId();
  // What the hand is typing (null while it is not), and the name last sent.
  const [draft, setDraft] = useState<string | null>(null);
  const [sent, setSent] = useState<string | null>(null);
  useEffect(() => {
    if (sent !== null && sent === saved) setSent(null);
  }, [sent, saved]);
  useEffect(() => {
    if (sent === null) return;
    const settle = setTimeout(() => setSent(null), SETTLE_MS);
    return () => clearTimeout(settle);
  }, [sent]);

  const commit = () => {
    if (draft === null) return;
    const name = cleanDjName(draft);
    if (name !== null && name !== saved) {
      setSent(name);
      onSend(name);
    }
    setDraft(null);
  };
  const latest = useRef(commit);
  useEffect(() => {
    latest.current = commit;
  });
  useEffect(() => {
    const flush = () => latest.current();
    window.addEventListener('pagehide', flush);
    return () => window.removeEventListener('pagehide', flush);
  }, []);

  return (
    <div className="row text-row">
      <div className="row-label">
        <label htmlFor={id}>DJ name</label>
        <p className="note" id={noteId}>The name your friends see while they listen.</p>
      </div>
      <div className="row-control">
        <input id={id} type="text" value={draft ?? sent ?? saved} maxLength={DJ_NAME_MAX} spellCheck={false} autoComplete="off" aria-describedby={noteId} data-testid="stream-dj"
          onChange={(e) => setDraft(e.target.value)} onBlur={commit} onKeyDown={(e) => { if (e.key === 'Enter') e.currentTarget.blur(); }} />
      </div>
    </div>
  );
}

/**
 * Go Live's settings: the DJ name, the quality, the listener limit and the Wi-Fi link. Each control sends
 * what the Go Live panel's control for it sends, `setStream` with that one field, so a change made here
 * reaches a running stream the same way.
 */
function StreamingSection({ settings, send }: SectionProps) {
  const { stream } = settings;
  const setStream = (change: Partial<StreamSettings>) => send({ cmd: 'setStream', stream: change });
  return (
    <>
      <p className="intro">Go Live gives your friends a link to hear what MiniDJ plays. You start it from the tray or the HUD's right-click menu.</p>
      <div className="group go-live">
        <DjName saved={stream.dj} onSend={(dj) => setStream({ dj })} />
        <Choice label="Quality" note="Higher sounds better and needs a faster internet upload. A change while live leaves a gap of a second or two." value={String(stream.kbps)}
          options={QUALITIES} testId="stream-kbps" onChange={(v) => {
            const kbps = Number(v) as StreamKbps;
            if (STREAM_KBPS.includes(kbps)) setStream({ kbps });
          }} />
        <Slider label="Listener limit" note="How many friends can listen at once." value={stream.cap} min={STREAM_CAP_MIN} max={STREAM_CAP_MAX} step={1} format={listeners} testId="stream-cap"
          onChange={(v) => setStream({ cap: Math.round(v) })} />
        <p className="status" data-testid="stream-upload">{`With that many listeners, Go Live uses about ${uploadMbps(stream.kbps, stream.cap)} Mbit/s of your internet upload.`}</p>
        <Toggle label="Share on the local network too" note="A second link, for friends on the same Wi-Fi as this PC. If Windows asks, allow private networks." on={stream.lan} testId="stream-lan"
          onChange={(lan) => setStream({ lan })} />
      </div>
    </>
  );
}

export const streamingSection: SettingsSection = { id: 'streaming', title: 'Go Live', Component: StreamingSection };
