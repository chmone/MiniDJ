// The stream's segments: what the encoder worker makes and the main process stores. A segment is 42 whole
// MP3 frames (MPEG-1 Layer III, 48 kHz stereo, constant bitrate), 1.008 s of the program bus.
import { STREAM_KBPS, type StreamKbps } from '../shared/stream';

export const SAMPLE_RATE = 48000;
/** Samples in one MP3 frame (24 ms at 48 kHz). */
export const FRAME_SAMPLES = 1152;
/** Frames in one segment. */
export const SEGMENT_FRAMES = 42;
export const SEGMENT_SAMPLES = FRAME_SAMPLES * SEGMENT_FRAMES;
export const SEGMENT_SECONDS = SEGMENT_SAMPLES / SAMPLE_RATE;

/** At 48 kHz and a constant bitrate an MPEG-1 Layer III frame is 144 × bitrate / 48000 bytes, and never padded. */
export function frameBytes(kbps: StreamKbps): number {
  return 3 * kbps;
}

export function segmentBytes(kbps: StreamKbps): number {
  return SEGMENT_FRAMES * frameBytes(kbps);
}

/** One segment from the stream worker, as the engine host sends it to the main process. */
export interface StreamSegment {
  /** A new random number each time an encoder starts: a change means a discontinuity. */
  epoch: number;
  /** 0, 1, 2… within the epoch. */
  index: number;
  kbps: StreamKbps;
  /** Audio was dropped just before this segment (the encoder fell behind). */
  gap: boolean;
  /** Exactly segmentBytes(kbps) bytes of whole frames. */
  bytes: Uint8Array;
  /** Frames the engine's tap dropped since its ring was attached (a running count). */
  tapDropped: number;
}

/** The third header byte for each bitrate: its bitrate index, the 48 kHz sample-rate index (1), no padding. */
const HEADER_BYTE2: Record<StreamKbps, number> = { 128: 0x94, 192: 0xb4, 256: 0xd4, 320: 0xe4 };

/** Whether b[offset..offset+3] is an MPEG-1 Layer III frame header at 48 kHz and this bitrate, not padded (with or without a CRC). */
export function isFrameHeader(b: Uint8Array, offset: number, kbps: StreamKbps): boolean {
  if (offset < 0 || offset + 4 > b.length) return false;
  return b[offset] === 0xff && (b[offset + 1]! & 0xfe) === 0xfa && (b[offset + 2]! & 0xfe) === HEADER_BYTE2[kbps];
}

const isRecord = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v);
const isWhole = (v: unknown, min: number, max: number): v is number => typeof v === 'number' && Number.isInteger(v) && v >= min && v <= max;

/** The segment if it is exactly that shape, with a frame header where every frame starts; else null. */
export function parseSegment(v: unknown): StreamSegment | null {
  if (!isRecord(v)) return null;
  const { epoch, index, kbps, gap, bytes, tapDropped } = v;
  if (!isWhole(epoch, 1, 2 ** 31 - 1) || !isWhole(index, 0, Number.MAX_SAFE_INTEGER) || !isWhole(tapDropped, 0, Number.MAX_SAFE_INTEGER)) return null;
  if (!STREAM_KBPS.includes(kbps as StreamKbps) || typeof gap !== 'boolean' || !(bytes instanceof Uint8Array)) return null;
  const k = kbps as StreamKbps;
  if (bytes.length !== segmentBytes(k)) return null;
  for (let o = 0; o < bytes.length; o += frameBytes(k)) if (!isFrameHeader(bytes, o, k)) return null;
  return { epoch, index, kbps: k, gap, bytes, tapDropped };
}
