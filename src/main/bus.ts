import type { WebContents } from 'electron';
import { EventEmitter } from 'node:events';
import type { ProbeResult } from '../dsp/probe';
import { ENGINE_SAMPLE_RATE } from '../engine/protocol';
import type { EngineCommand } from '../preload/engine';
import type { ActionEvent } from '../shared/actions';
import type { EngineState } from '../shared/state';

/** How much longer than its own length a probe may take before it is given up. */
const PROBE_GRACE_SECONDS = 5;
/** An engine that has sent no state for this long counts as not flowing, however its last state read. */
export const ENGINE_STALE_MS = 3000;

interface PendingProbe { resolve(r: ProbeResult): void; reject(e: Error): void; timer: ReturnType<typeof setTimeout> }

/**
 * The main process's link to the engine window: actions and commands out, state and probe results
 * in. Emits 'engine' with each new state, once with `audioFlowing` forced false when the engine
 * goes stale (no state for ENGINE_STALE_MS, or its window stops responding), and with null when the
 * engine goes away.
 */
export class Bus extends EventEmitter {
  private engine: WebContents | null = null;
  private state: EngineState | null = null;
  private stale = false;
  private staleTimer: ReturnType<typeof setTimeout> | null = null;
  private nextProbeId = 1;
  private readonly probes = new Map<number, PendingProbe>();

  attachEngine(wc: WebContents): void {
    this.lose(new Error('engine replaced'));
    this.engine = wc;
    wc.ipc.on('engine:state', (_e, s: EngineState) => {
      if (this.engine !== wc || !s || typeof s !== 'object') return;
      this.state = s;
      this.stale = false;
      this.watch();
      this.emit('engine', s);
    });
    wc.ipc.on('engine:probe', (_e, r: ProbeResult) => {
      const p = this.engine === wc && r ? this.probes.get(r.id) : undefined;
      if (!p) return;
      this.probes.delete(r.id);
      clearTimeout(p.timer);
      p.resolve(r);
    });
    const gone = (why: string) => () => {
      if (this.engine !== wc) return;
      this.lose(new Error(why));
      if (wc.isDestroyed()) this.engine = null;
    };
    wc.on('unresponsive', () => {
      if (this.engine === wc) this.goStale();
    });
    wc.on('render-process-gone', gone('engine process gone'));
    wc.once('destroyed', gone('engine window closed'));
  }

  dispatchAction(ev: ActionEvent): void {
    this.send('engine:action', ev);
  }

  engineCommand(c: EngineCommand): void {
    this.send('engine:command', c);
  }

  /** Measures the engine's output for `seconds`; rejects if no result arrives within `seconds + 5` s. */
  probe(freqs: number[], seconds: number): Promise<ProbeResult> {
    return new Promise((resolve, reject) => {
      if (!this.engine || this.engine.isDestroyed()) {
        reject(new Error('no engine to probe'));
        return;
      }
      const id = this.nextProbeId++;
      const timer = setTimeout(() => {
        this.probes.delete(id);
        reject(new Error(`probe ${id} got no result within ${seconds + PROBE_GRACE_SECONDS} s`));
      }, (seconds + PROBE_GRACE_SECONDS) * 1000);
      this.probes.set(id, { resolve, reject, timer });
      this.engineCommand({ cmd: 'probe', id, freqs, frames: Math.round(seconds * ENGINE_SAMPLE_RATE) });
    });
  }

  get engineState(): EngineState | null {
    return this.state && this.stale ? { ...this.state, audioFlowing: false } : this.state;
  }

  /** Restarts the countdown after which the latest state is stale. */
  private watch(): void {
    if (this.staleTimer !== null) clearTimeout(this.staleTimer);
    this.staleTimer = setTimeout(() => this.goStale(), ENGINE_STALE_MS);
    this.staleTimer.unref?.();
  }

  private goStale(): void {
    if (this.staleTimer !== null) clearTimeout(this.staleTimer);
    this.staleTimer = null;
    if (!this.state || this.stale) return;
    this.stale = true;
    this.emit('engine', this.engineState);
  }

  private send(channel: string, payload: unknown): void {
    if (this.engine && !this.engine.isDestroyed()) this.engine.send(channel, payload);
  }

  /** Forgets the engine's state and fails its pending probes. */
  private lose(reason: Error): void {
    for (const p of this.probes.values()) {
      clearTimeout(p.timer);
      p.reject(reason);
    }
    this.probes.clear();
    if (this.staleTimer !== null) clearTimeout(this.staleTimer);
    this.staleTimer = null;
    this.stale = false;
    if (this.state !== null) {
      this.state = null;
      this.emit('engine', null);
    }
  }
}
