import { Limiter } from './limiter';

/** The program bus: everything MiniDJ plays passes through here on its way to the speakers. */
export class ProgramBus {
  private readonly limiter: Limiter;

  constructor(sampleRate: number) {
    this.limiter = new Limiter(sampleRate);
  }

  process(l: Float32Array, r: Float32Array, frames: number): void {
    this.limiter.process(l, r, frames);
  }
}
