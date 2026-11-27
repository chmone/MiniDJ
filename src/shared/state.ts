export interface MusicState {
  gainDb: number;
  muted: boolean;
  clutched: boolean;
  eqLowDb: number;
  eqMidDb: number;
  eqHighDb: number;
  filterPos: number;
  filterOn: boolean;
  peakDb: [number, number];
}

export type InputStatus = 'starting' | 'ok' | 'silent' | 'missing';

export interface EngineState {
  seq: number;
  audioFlowing: boolean;
  input: { status: InputStatus; label: string | null; fillMs: number; underruns: number };
  music: MusicState;
}
