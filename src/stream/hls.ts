// The stream's segments as HLS serves them: each led by the ID3 timestamp tag packed audio needs, kept for
// 60 s, and the live playlist of the last ten (RFC 8216: packed audio, section 3.4). Plain TypeScript, used by
// the main process and the tests.
import { SAMPLE_RATE, SEGMENT_SAMPLES, SEGMENT_SECONDS } from './segment';

/** Segments in the playlist: players start about three from its end (3 to 5 s behind the DJ). */
export const PLAYLIST_SEGMENTS = 10;
/** Segments kept (60.48 s), for players that are a little behind. */
export const KEEP_SEGMENTS = 60;
/** The playlist's target duration in seconds; every segment rounds to it. */
export const TARGET_DURATION = 1;
/** One segment in 90 kHz ticks (48384 samples). */
export const TICKS_PER_SEGMENT = (SEGMENT_SAMPLES * 90000) / SAMPLE_RATE;

const PTS_WRAP = 2 ** 33;
const OWNER = 'com.apple.streaming.transportStreamTimestamp';
const EXTINF = SEGMENT_SECONDS.toFixed(3);

/**
 * The 73-byte ID3v2.4 tag that HLS requires before packed audio: one PRIV frame, owner
 * com.apple.streaming.transportStreamTimestamp, holding `ticks` mod 2^33 as 8 big-endian bytes.
 */
export function id3Timestamp(ticks: number): Uint8Array {
  const t = ((ticks % PTS_WRAP) + PTS_WRAP) % PTS_WRAP;
  const out = new Uint8Array(73);
  out.set([0x49, 0x44, 0x33, 4, 0, 0, 0, 0, 0, 63], 0); // "ID3", version 4.0, no flags, 63 bytes follow
  out.set([0x50, 0x52, 0x49, 0x56, 0, 0, 0, 53, 0, 0], 10); // "PRIV", 53 bytes, no flags
  for (let i = 0; i < OWNER.length; i++) out[20 + i] = OWNER.charCodeAt(i);
  const view = new DataView(out.buffer);
  view.setUint32(65, Math.floor(t / 2 ** 32));
  view.setUint32(69, t % 2 ** 32);
  return out;
}

/** How a segment's frames are wrapped for serving (R-s20: MPEG-TS would be another writer). */
export interface SegmentWriter {
  readonly extension: string;
  readonly contentType: string;
  write(mp3: Uint8Array, ticks: number): Uint8Array;
}

/** Packed MP3: the timestamp tag, then the frames. */
export const packedMp3: SegmentWriter = {
  extension: 'mp3',
  contentType: 'audio/mpeg',
  write(mp3, ticks) {
    const tag = id3Timestamp(ticks);
    const out = new Uint8Array(tag.length + mp3.length);
    out.set(tag, 0);
    out.set(mp3, tag.length);
    return out;
  },
};

export interface HeldSegment { seq: number; bytes: Uint8Array; discontinuity: boolean }

interface Held extends HeldSegment {
  /** Discontinuity tags on the segments before this one. */
  discontinuitiesBefore: number;
}

function randomHex(bytes: number): string {
  const b = new Uint8Array(bytes);
  globalThis.crypto.getRandomValues(b);
  return [...b].map((x) => x.toString(16).padStart(2, '0')).join('');
}

/**
 * One Go Live's segments: numbered from 0, stamped on one running sample count across encoder restarts,
 * a discontinuity before the first segment of each new epoch (not the stream's first) and before a gap,
 * the last KEEP_SEGMENTS kept, and the end once it is put in.
 */
export class SegmentStore {
  readonly streamId: string;
  readonly writer: SegmentWriter;
  private readonly held: Held[] = [];
  private nextSeq = 0;
  private lastEpoch: number | null = null;
  private discontinuities = 0;
  private isEnded = false;

  constructor(o: { streamId?: string; writer?: SegmentWriter } = {}) {
    this.streamId = o.streamId ?? randomHex(8);
    this.writer = o.writer ?? packedMp3;
  }

  /** Stores a segment and returns its sequence number; −1 once the stream has ended. */
  add(seg: { epoch: number; gap: boolean; bytes: Uint8Array }): number {
    if (this.isEnded) return -1;
    const seq = this.nextSeq++;
    const discontinuity = this.lastEpoch !== null && (seg.epoch !== this.lastEpoch || seg.gap);
    this.lastEpoch = seg.epoch;
    this.held.push({ seq, bytes: this.writer.write(seg.bytes, seq * TICKS_PER_SEGMENT), discontinuity, discontinuitiesBefore: this.discontinuities });
    if (discontinuity) this.discontinuities++;
    if (this.held.length > KEEP_SEGMENTS) this.held.shift();
    return seq;
  }

  /** Puts the end into the playlist; nothing is added after it. */
  end(): void {
    this.isEnded = true;
  }

  get ended(): boolean {
    return this.isEnded;
  }

  get count(): number {
    return this.held.length;
  }

  get(seq: number): HeldSegment | undefined {
    const first = this.held[0];
    if (!first || !Number.isInteger(seq)) return undefined;
    const h = this.held[seq - first.seq];
    return h && h.seq === seq ? { seq: h.seq, bytes: h.bytes, discontinuity: h.discontinuity } : undefined;
  }

  /** The live playlist for one listener's session: the session rides in every segment's address. */
  playlist(session: string): string {
    const listed = this.held.slice(-PLAYLIST_SEGMENTS);
    const lines = ['#EXTM3U', '#EXT-X-VERSION:3', `#EXT-X-TARGETDURATION:${TARGET_DURATION}`, `#EXT-X-MEDIA-SEQUENCE:${listed[0]?.seq ?? 0}`];
    const scrolledOff = listed[0]?.discontinuitiesBefore ?? 0;
    if (scrolledOff > 0) lines.push(`#EXT-X-DISCONTINUITY-SEQUENCE:${scrolledOff}`);
    for (const h of listed) {
      if (h.discontinuity) lines.push('#EXT-X-DISCONTINUITY');
      lines.push(`#EXTINF:${EXTINF},`, `s/${this.streamId}/${h.seq}.${this.writer.extension}?l=${session}`);
    }
    if (this.isEnded) lines.push('#EXT-X-ENDLIST');
    return `${lines.join('\n')}\n`;
  }
}
