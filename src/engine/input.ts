import { createRing, type RingHandles } from '../shared/ring';
import { listensToCable } from '../shared/settings';
import type { InputStatus } from '../shared/state';
import type { CoreInputState, ToCore } from './protocol';
import type { WorkerReport, WorkerStart } from './input.worker';

type DeviceInfo = Pick<MediaDeviceInfo, 'kind' | 'label' | 'deviceId'>;

/** deviceId of the first audio input whose label contains `match`, ignoring case; null for none or an empty match. */
export function pickInput(devices: DeviceInfo[], match: string): string | null {
  for (const d of devices) if (d.kind === 'audioinput' && matches(d.label, match)) return d.deviceId;
  return null;
}

function matches(label: string, match: string): boolean {
  return match !== '' && label.toLowerCase().includes(match.toLowerCase());
}

/** How the log names an input: never by its name, which can carry a person's name ("Headset (Chris's AirPods)"). */
const named = (label: string): string => (listensToCable(label) ? 'the cable' : 'the chosen input');

// The DOM library has no types for this yet.
declare class MediaStreamTrackProcessor {
  constructor(init: { track: MediaStreamTrack });
  readonly readable: ReadableStream;
}

/** Below this input level for SILENT_AFTER_MS the input counts as silent. */
const SILENT_DB = -70;
const SILENT_AFTER_MS = 3000;
/**
 * An open input that has delivered no frames for this long is closed and opened again. The core's
 * reader stops running (it goes back to filling) when its ring runs dry, that is when no frames are
 * arriving. A capture that delivers silence (VB-CABLE does while nothing plays) keeps it running.
 */
const STALLED_AFTER_MS = 3000;
/** While no device is open, the device list is checked at least this often. */
const RETRY_MS = 5000;

interface OpenInput {
  deviceId: string;
  label: string;
  track: MediaStreamTrack;
  worker: Worker;
  ring: RingHandles;
  inputRate: number;
}

export interface InputCaptureOptions {
  match: string;
  createWorker: () => Worker;
  /** Sends a message to the engine core. */
  toCore: (msg: ToCore) => void;
  /** Called whenever the status or the label may have changed. */
  onChange: () => void;
  media?: MediaDevices;
}

/**
 * Keeps the first input device matching a label open and streams it into a ring for the core.
 * Opens on start and whenever the device list changes (checked on `devicechange` and every
 * RETRY_MS), closes when the track ends or the device leaves the list. An input whose frames stop
 * arriving for STALLED_AFTER_MS is closed and opened again, and is missing until frames arrive; one
 * opened again that still delivers none for as long is opened once more.
 */
export class InputCapture {
  private readonly o: InputCaptureOptions;
  private readonly media: MediaDevices;
  private match: string;
  private current: OpenInput | null = null;
  private dropped = false;
  private busy = false;
  private again = false;
  private lastError = '';
  /** True before the first look at the device list and while a device is being opened. */
  private searching = true;

  // Status, driven by the core's input state.
  private sawIdle = false;
  private flowing = false;
  private quietSince: number | null = null;
  /** Since when no frames have arrived (the core's reader is not running) on an input that was flowing. */
  private dryAt: number | null = null;
  /** The input stopped delivering frames and was opened again: missing until its frames arrive. */
  private stalled = false;
  /** When the core first reported on the input opened again after a stall. */
  private reopenedAt: number | null = null;

  constructor(o: InputCaptureOptions) {
    this.o = o;
    this.match = o.match;
    this.media = o.media ?? navigator.mediaDevices;
  }

  start(): void {
    this.media.addEventListener('devicechange', () => this.reconcile());
    setInterval(() => this.reconcile(), RETRY_MS);
    this.reconcile();
  }

  setMatch(match: string): void {
    this.match = match;
    this.stalled = false;
    this.reconcile();
  }

  /** Test hook: from now on the device list looks empty, exactly as if the device had vanished. */
  drop(): void {
    this.dropped = true;
    this.reconcile();
  }

  restore(): void {
    this.dropped = false;
    this.reconcile();
  }

  get label(): string | null {
    return this.current?.label ?? null;
  }

  /** The ring the core should read, for a core that has to be told again. */
  attachment(): { ring: RingHandles; inputRate: number } | null {
    return this.current ? { ring: this.current.ring, inputRate: this.current.inputRate } : null;
  }

  /**
   * Call when the open input's ring has been handed to a fresh core: frames count as flowing again
   * once it reports its reader running. Only the fresh core's states arrive from then on, and the
   * ring is usually full already, so its first state may show the reader running at once.
   */
  reattached(): void {
    this.resetFlow(true);
  }

  private resetFlow(sawIdle: boolean): void {
    this.sawIdle = sawIdle;
    this.flowing = false;
    this.quietSince = null;
    this.dryAt = null;
    this.reopenedAt = null;
  }

  /** Feeds the core's latest input state. */
  update(core: CoreInputState, now: number): void {
    if (!this.current) return;
    if (!this.flowing) {
      // A state queued before the core took the new ring can still show the old one running, so
      // frames count as flowing only once the new reader has been seen idle first.
      if (!core.running) this.sawIdle = true;
      else if (this.sawIdle) this.flowing = true;
      if (!this.flowing) {
        if (this.stalled) {
          this.reopenedAt ??= now;
          if (now - this.reopenedAt >= STALLED_AFTER_MS) this.reopenStalled();
        }
        return;
      }
      this.stalled = false;
    }
    if (core.running) {
      this.dryAt = null;
    } else {
      this.dryAt ??= now;
      if (now - this.dryAt >= STALLED_AFTER_MS) {
        this.reopenStalled();
        return;
      }
    }
    if (core.levelDb < SILENT_DB) this.quietSince ??= now;
    else this.quietSince = null;
  }

  status(now: number): InputStatus {
    if (!this.current) return this.searching && !this.stalled ? 'starting' : 'missing';
    if (!this.flowing) return this.stalled ? 'missing' : 'starting';
    return this.quietSince !== null && now - this.quietSince >= SILENT_AFTER_MS ? 'silent' : 'ok';
  }

  /** The open input delivers no frames: closes it, and opens it again if it is still listed. */
  private reopenStalled(): void {
    if (!this.stalled) console.warn(`input: ${named(this.current?.label ?? '')} has delivered no sound for ${STALLED_AFTER_MS / 1000} s; opening it again`);
    this.stalled = true;
    this.close();
    this.reconcile();
  }

  private reconcile(): void {
    if (this.busy) {
      this.again = true;
      return;
    }
    this.busy = true;
    void (async () => {
      try {
        do {
          this.again = false;
          await this.step();
        } while (this.again);
      } catch (e) {
        console.error('input: checking the devices failed', e);
      } finally {
        this.busy = false;
      }
    })();
  }

  private async step(): Promise<void> {
    let devices: DeviceInfo[] = [];
    if (!this.dropped) {
      try {
        devices = await this.media.enumerateDevices();
      } catch (e) {
        this.report('could not list devices', e);
      }
    }
    if (this.dropped) devices = [];
    const cur = this.current;
    if (cur) {
      // Keep the open device while it is still listed and still matches.
      if (devices.some((d) => d.kind === 'audioinput' && d.deviceId === cur.deviceId && matches(d.label, this.match))) return;
      this.close();
      // A device that has left is not one that stalled.
      this.stalled = false;
    }
    const id = pickInput(devices, this.match);
    if (id !== null) {
      const label = devices.find((d) => d.kind === 'audioinput' && d.deviceId === id)!.label;
      this.searching = true;
      await this.open(id, label);
    }
    if (this.searching) {
      this.searching = false;
      this.o.onChange();
    }
  }

  private async open(deviceId: string, label: string): Promise<void> {
    let stream: MediaStream;
    try {
      stream = await this.media.getUserMedia({
        audio: { deviceId: { exact: deviceId }, echoCancellation: false, noiseSuppression: false, autoGainControl: false, channelCount: 2 },
      });
    } catch (e) {
      this.report(`could not open ${named(label)}`, e);
      return;
    }
    const track = stream.getAudioTracks()[0];
    const inputRate = track?.getSettings().sampleRate;
    if (!track || !(inputRate && inputRate > 0)) {
      for (const t of stream.getTracks()) t.stop();
      this.report(`could not open ${named(label)}`, new Error('no audio track with a sample rate'));
      return;
    }
    let toldCore = false;
    let worker: Worker | null = null;
    let input: OpenInput;
    try {
      const ring = createRing(inputRate);
      this.o.toCore({ t: 'input', ring, inputRate });
      toldCore = true;
      const processor = new MediaStreamTrackProcessor({ track });
      const w = this.o.createWorker();
      worker = w;
      const opened: OpenInput = { deviceId, label, track, worker: w, ring, inputRate };
      input = opened;
      const lost = (why: string) => {
        if (this.current !== opened) return;
        console.warn(`input: ${named(label)} ${why}`);
        this.close();
      };
      track.addEventListener('ended', () => lost('ended'));
      w.onmessage = (e: MessageEvent<WorkerReport>) => lost(e.data.t === 'error' ? `failed: ${e.data.message}` : 'stopped');
      w.onerror = (e) => lost(`failed: ${e.message}`);
      const start: WorkerStart = { readable: processor.readable, ring };
      w.postMessage(start, [processor.readable]);
    } catch (e) {
      // Undo whatever was set up, in the same order as close().
      if (toldCore) this.o.toCore({ t: 'input', ring: null, inputRate: 0 });
      worker?.terminate();
      for (const t of stream.getTracks()) t.stop();
      this.report(`could not start ${named(label)}`, e);
      return;
    }
    this.lastError = '';
    this.current = input;
    this.resetFlow(false);
    this.o.onChange();
  }

  private close(): void {
    const cur = this.current;
    if (!cur) return;
    this.o.toCore({ t: 'input', ring: null, inputRate: 0 });
    this.current = null;
    cur.worker.terminate();
    cur.track.stop();
    this.resetFlow(false);
    this.o.onChange();
  }

  private report(what: string, e: unknown): void {
    const text = `input: ${what}: ${e instanceof Error ? e.message : String(e)}`;
    if (text !== this.lastError) console.warn(text);
    this.lastError = text;
  }
}
