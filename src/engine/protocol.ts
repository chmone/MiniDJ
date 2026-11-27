import type { ProbeResult } from '../dsp/probe';
import type { ActionEvent, Feel } from '../shared/actions';
import type { RingHandles } from '../shared/ring';
import type { MusicState } from '../shared/state';

/** The core reports its state each time this many frames have been processed. */
export const STATE_INTERVAL_FRAMES = 1024;

export type ToCore =
  | { t: 'action'; ev: ActionEvent }
  | { t: 'feel'; feel: Feel }
  | { t: 'releaseAll' }
  | { t: 'input'; ring: RingHandles | null; inputRate: number }
  | { t: 'probe'; id: number; freqs: number[]; frames: number };

export interface CoreInputState { attached: boolean; running: boolean; fillMs: number; underruns: number; levelDb: number }

export type FromCore =
  | { t: 'state'; frames: number; music: MusicState; input: CoreInputState }
  | { t: 'probe'; result: ProbeResult };
