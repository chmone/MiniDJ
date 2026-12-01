// Streaming (Go Live): the stream settings, the live state and the arithmetic the Go Live panel shows.
// Shared by the main process, the HUD, the panel and the tests; no Electron or Node import.

/** The qualities the stream offers, in kbps (MP3, 48 kHz stereo, constant bitrate). */
export const STREAM_KBPS = [128, 192, 256, 320] as const;
export type StreamKbps = (typeof STREAM_KBPS)[number];

/** The room size (how many listeners at most): a whole number in this range. */
export const STREAM_CAP_MIN = 1;
export const STREAM_CAP_MAX = 100;
/** The DJ name the listeners see: at most this many characters. */
export const DJ_NAME_MAX = 40;

export interface StreamSettings {
  kbps: StreamKbps;
  /** The room size. */
  cap: number;
  /** Whether the stream is also shared on this PC's home network (the Wi-Fi link). */
  lan: boolean;
  /** The name the listeners see, typed by the DJ; never taken from Windows, never logged. */
  dj: string;
}

export const DEFAULT_STREAM: Readonly<StreamSettings> = Object.freeze({ kbps: 256, cap: 25, lan: false, dj: 'MiniDJ' });

export type LiveStatus = 'off' | 'starting' | 'live' | 'failed';

/**
 * What is wrong with Go Live, if anything: the tunnel problems and stream-failed are faults (red), the rest warnings
 * (amber). Each fault says whose it is: tunnel-busy is Cloudflare refusing new links for a while (too many from this
 * address), stream-failed is MiniDJ's own stream server failing to start, nothing to do with Cloudflare.
 */
export type LiveProblem =
  | 'tunnel-missing' | 'tunnel-blocked' | 'tunnel-failed' | 'tunnel-timeout' | 'tunnel-busy' | 'stream-failed'
  | 'link-dropped' | 'link-changed' | 'no-sound' | 'no-network';

export const LIVE_FAULTS: readonly LiveProblem[] = Object.freeze(['tunnel-missing', 'tunnel-blocked', 'tunnel-failed', 'tunnel-timeout', 'tunnel-busy', 'stream-failed']);

export interface LiveState {
  status: LiveStatus;
  /** The public link while it works: in memory only, never saved, never logged. */
  url: string | null;
  /** The Wi-Fi link while sharing on the home network (this PC's own address). */
  lanUrl: string | null;
  /** Listeners on both links together. */
  listeners: number;
  problem: LiveProblem | null;
}

/** Go Live is off: MiniDJ always starts so. */
export const LIVE_OFF: Readonly<LiveState> = Object.freeze({ status: 'off', url: null, lanUrl: null, listeners: 0, problem: null });

export function isLiveFault(p: LiveProblem | null): boolean {
  return p !== null && LIVE_FAULTS.includes(p);
}

const CONTROL_CHARACTERS = /[\u0000-\u001f\u007f-\u009f]/g;

/** A DJ name as typed: control characters removed, trimmed; null when nothing is left or it is longer than 40 characters. */
export function cleanDjName(v: unknown): string | null {
  if (typeof v !== 'string') return null;
  const name = v.replace(CONTROL_CHARACTERS, '').trim();
  const length = [...name].length;
  return length >= 1 && length <= DJ_NAME_MAX ? name : null;
}

const isRecord = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v);

/** Turns anything into valid stream settings: each valid field is kept, each invalid one gets its default. Always a fresh object. */
export function sanitizeStream(raw: unknown): StreamSettings {
  const r = isRecord(raw) ? raw : {};
  const d = DEFAULT_STREAM;
  const kbps = STREAM_KBPS.includes(r.kbps as StreamKbps) ? (r.kbps as StreamKbps) : d.kbps;
  const cap = typeof r.cap === 'number' && Number.isFinite(r.cap) ? Math.min(STREAM_CAP_MAX, Math.max(STREAM_CAP_MIN, Math.round(r.cap))) : d.cap;
  return {
    kbps,
    cap,
    lan: typeof r.lan === 'boolean' ? r.lan : d.lan,
    dj: cleanDjName(r.dj) ?? d.dj,
  };
}

/** The upload a full room needs, in Mbit/s, to one decimal: the bitrate plus about 10 % for each listener. */
export function uploadMbps(kbps: number, cap: number): string {
  return ((kbps * cap * 1.1) / 1000).toFixed(1);
}
