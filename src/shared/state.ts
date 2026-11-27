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
