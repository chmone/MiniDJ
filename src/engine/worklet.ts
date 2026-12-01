import { DEFAULT_FEEL, type Feel } from '../shared/actions';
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

  constructor(options?: { processorOptions?: { feel: Feel; music?: MusicSettings | null; tape?: TapeSettings | null } }) {
    super(options);
    this.core = new EngineCore({ sampleRate, feel: options?.processorOptions?.feel ?? DEFAULT_FEEL, music: options?.processorOptions?.music ?? null, tape: options?.processorOptions?.tape ?? DEFAULT_TAPE });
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
