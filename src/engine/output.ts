import { engineDevices, sinkFor, type DeviceInfo, type EngineDevices } from './devices';

/** No sound rendered on the chosen device for this long, while the audio context says it runs: the device has stopped working. */
export const OUTPUT_STALL_MS = 2000;
/** After an error from the device in use, the audio context is started again no sooner than this, so a failing device cannot spin. */
export const ERROR_RESUME_MS = 1000;

/** What the output needs of the audio context. */
export interface OutputContext {
  /** The device in use: '' is the Windows default. */
  sinkId(): string;
  /** Plays on device `id` ('' the Windows default); rejects when the device cannot be used. Null where the context cannot choose. */
  readonly setSinkId: ((id: string) => Promise<void>) | null;
  state(): string;
  resume(): Promise<void>;
}

export interface OutputOptions {
  context: OutputContext;
  /** The output chosen by its name; null for the Windows default. */
  chosen: string | null;
  listDevices(): Promise<DeviceInfo[]>;
  /** The device lists and the chosen output's state, each time they change. */
  report(d: EngineDevices): void;
  warn(text: string): void;
  now(): number;
  setTimer(fn: () => void, ms: number): void;
}

/** An error's name only: a message could carry the device it was about. */
export const errorName = (e: unknown): string => {
  const name = (e as { name?: unknown } | null)?.name;
  return typeof name === 'string' && name !== '' ? name : 'error';
};

/**
 * The engine's output device. It plays on the output chosen by name, on the Windows default while that device is not listed, and
 * on the Windows default at once when the chosen device stops working while Windows still lists it: an error from the audio device
 * (the context's `error` event), a switch to it that is refused, or no sound rendered on it for OUTPUT_STALL_MS while the context
 * runs. A device that stopped working is reported (`outputFailed`) and tried again only when Windows reports a change in its devices
 * (or the user chooses again), never on a change of the context's state; a context an error stopped is not started again on the
 * device that failed. One look at the devices runs at a time, and every change of device goes through it. Warnings never name a device.
 */
export class OutputDevice {
  private chosen: string | null;
  private failed = false;
  private busy = false;
  private again = false;
  private listError = '';
  private reported = '';
  /** When the device in use was last set; the stall check counts from there at the earliest. */
  private sinkSince = -Infinity;
  private lastErrorAt = -Infinity;
  /** The device in use when the last error came ('' the Windows default). */
  private errorSink: string | null = null;
  private resumeTimer = false;
  private defaultErrorTold = false;

  constructor(private readonly o: OutputOptions) {
    this.chosen = o.chosen;
  }

  /** A new choice (null: the Windows default), tried at once even if the same device failed before. */
  choose(label: string | null): void {
    this.chosen = label;
    this.failed = false;
    this.look();
  }

  /** Windows reported a change in its devices: the chosen device is tried again. */
  devicesChanged(): void {
    this.failed = false;
    this.look();
  }

  /** The audio context's error: from the device in use, or the renderer. On the chosen device, the Windows default plays instead. */
  error(): void {
    this.lastErrorAt = this.o.now();
    this.errorSink = this.o.context.sinkId();
    if (this.errorSink !== '') {
      this.fail('the audio device reported an error');
      this.look();
    } else {
      // The Windows default itself: nothing else to play on; it is started again after a pause. Said once until it runs again.
      if (!this.defaultErrorTold) this.o.warn('engine: the Windows default output reported an error; trying it again every second');
      this.defaultErrorTold = true;
      this.resume();
    }
  }

  /** The context's state changed: it is started again unless an error keeps it waiting. */
  stateChanged(): void {
    if (this.o.context.state() === 'running') this.defaultErrorTold = false;
    this.resume();
  }

  /**
   * Starts the context if it is not running: never on a device that failed, and on the device an error came from no sooner than
   * ERROR_RESUME_MS after it (on another device, such as the Windows default after a fallback, at once).
   */
  resume(): void {
    const ctx = this.o.context;
    const state = ctx.state();
    if (state === 'running' || state === 'closed') return;
    if (this.failed && ctx.sinkId() !== '') return; // the look under way moves it to the Windows default first
    const wait = ctx.sinkId() === this.errorSink ? this.lastErrorAt + ERROR_RESUME_MS - this.o.now() : 0;
    if (wait > 0) {
      if (!this.resumeTimer) {
        this.resumeTimer = true;
        this.o.setTimer(() => { this.resumeTimer = false; this.resume(); }, wait);
      }
      return;
    }
    ctx.resume().catch((e: unknown) => this.o.warn(`engine: could not resume audio (${errorName(e)})`));
  }

  /** For the heartbeat: whether the chosen device has rendered since `lastRenderAt` (the core's last report, or its node's start). */
  check(lastRenderAt: number): void {
    const ctx = this.o.context;
    if (this.failed || this.busy || this.chosen === null || ctx.sinkId() === '' || ctx.state() !== 'running') return;
    if (this.o.now() - Math.max(lastRenderAt, this.sinkSince) < OUTPUT_STALL_MS) return;
    this.fail(`no sound for ${OUTPUT_STALL_MS / 1000} s`);
    this.look();
  }

  /** Lists the devices, plays on the device that should play, and reports the lists when they changed. One at a time. */
  look(): void {
    if (this.busy) {
      this.again = true;
      return;
    }
    this.busy = true;
    void (async () => {
      try {
        do {
          this.again = false;
          await this.lookOnce();
        } while (this.again);
      } catch (e) {
        this.o.warn(`engine: checking the devices failed (${errorName(e)})`);
      } finally {
        this.busy = false;
      }
    })();
  }

  private fail(why: string): void {
    if (!this.failed) this.o.warn(`engine: the chosen output device stopped working (${why}); the Windows default plays until Windows reports a change in its devices`);
    this.failed = true;
  }

  private async lookOnce(): Promise<void> {
    let devices: DeviceInfo[] = [];
    try {
      devices = await this.o.listDevices();
      this.listError = '';
    } catch (e) {
      // Taken as no devices at all: the Windows default plays.
      const text = `engine: could not list the devices (${errorName(e)})`;
      if (text !== this.listError) this.o.warn(text);
      this.listError = text;
    }
    await this.playOn(this.failed ? '' : sinkFor(devices, this.chosen));
    // A context an error stopped runs again once it is off the device that failed.
    this.resume();
    const lists = engineDevices(devices, this.chosen, this.failed);
    const text = JSON.stringify(lists);
    if (text === this.reported) return;
    this.reported = text;
    this.o.report(lists);
  }

  /** Plays on `sink` ('' the Windows default) unless it is in use; a listed device that refuses counts as not working. */
  private async playOn(sink: string): Promise<void> {
    const ctx = this.o.context;
    if (sink === ctx.sinkId() || ctx.setSinkId === null) return;
    try {
      await ctx.setSinkId(sink);
      this.sinkSince = this.o.now();
    } catch (e) {
      if (sink === '') {
        this.o.warn(`engine: could not play on the Windows default (${errorName(e)})`);
        return;
      }
      this.fail(`it could not be opened: ${errorName(e)}`);
      await this.playOn('');
    }
  }
}
