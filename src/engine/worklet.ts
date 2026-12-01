import { DEFAULT_FEEL, DEFAULT_STEPS, type Feel, type Steps } from '../shared/actions';
import { EngineCore } from './core';
import { DEFAULT_TAPE, type MusicSettings, type TapeSettings, type ToCore } from './protocol';

// The standard library has no types for the audio worklet scope.
declare class AudioWorkletProcessor {
  readonly port: MessagePort;
  constructor(options?: unknown);
}
declare function registerProcessor(name: string, ctor: new (options: never) => AudioWorkletProcessor): void;
declare const sampleRate: number;

class EngineProcessor extends AudioWorkletProcessor {
  private readonly core: EngineCore;

  constructor(options?: { processorOptions?: { feel: Feel; music?: MusicSettings | null; tape?: TapeSettings | null; steps?: Steps | null } }) {
    super(options);
    const o = options?.processorOptions;
    this.core = new EngineCore({ sampleRate, feel: o?.feel ?? DEFAULT_FEEL, music: o?.music ?? null, tape: o?.tape ?? DEFAULT_TAPE, steps: o?.steps ?? DEFAULT_STEPS });
    this.port.onmessage = (e: MessageEvent<ToCore>) => this.core.handle(e.data);
  }

  process(_inputs: Float32Array[][], outputs: Float32Array[][]): boolean {
    const out = outputs[0];
    const l = out?.[0];
    const r = out?.[1];
    if (l && r && l.length > 0) {
      this.core.process(l, r);
      const msgs = this.core.drain();
      for (let i = 0; i < msgs.length; i++) this.port.postMessage(msgs[i]);
    }
    return true;
  }
}

registerProcessor('minidj-engine', EngineProcessor);
