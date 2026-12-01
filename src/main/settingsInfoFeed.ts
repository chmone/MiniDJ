import { EventEmitter } from 'node:events';
import { isDeepStrictEqual } from 'node:util';
import type { EngineDevices } from '../engine/devices';
import type { SettingsInfo } from '../shared/settingsInfo';
import type { SoundApp } from './soundApps';

export const APPS_EVERY_MS = 3000;

/** The displays as the HUD's menu names them. */
export function monitorLabels(displays: readonly { width: number; height: number }[]): string[] {
  return displays.map((d, i) => `Monitor ${i + 1} (${d.width}×${d.height})`);
}

export interface InfoSources {
  version: string;
  windows: boolean;
  devices(): EngineDevices | null;
  listApps(): Promise<SoundApp[]>;
  appsListable(): boolean;
  displays(): { width: number; height: number }[];
  cornerHudFile(): boolean;
  setTimer?: (fn: () => void, ms: number) => unknown;
  clearTimer?: (t: unknown) => void;
}

/** Gathers what the settings window shows beyond the settings; emits 'info' when it changes. */
export class SettingsInfoFeed extends EventEmitter {
  private apps: SoundApp[] = [];
  private timer: unknown = null;
  private started = false;
  private last: SettingsInfo;

  constructor(private readonly src: InfoSources) {
    super();
    this.last = this.build();
  }

  get info(): SettingsInfo {
    return structuredClone(this.build());
  }

  start(): void {
    if (this.started) return;
    this.started = true;
    const setTimer = this.src.setTimer ?? ((fn, ms) => setInterval(fn, ms));
    void this.poll();
    this.timer = setTimer(() => void this.poll(), APPS_EVERY_MS);
  }

  stop(): void {
    if (!this.started) return;
    this.started = false;
    const clear = this.src.clearTimer ?? ((t) => clearInterval(t as ReturnType<typeof setInterval>));
    clear(this.timer);
    this.timer = null;
  }

  refresh(): void {
    this.tell();
  }

  private async poll(): Promise<void> {
    try {
      const list = await this.src.listApps();
      if (!this.started || isDeepStrictEqual(list, this.apps)) return;
      this.apps = list;
      this.tell();
    } catch {
      // The last list stays.
    }
  }

  private build(): SettingsInfo {
    const d = this.src.devices();
    return {
      version: this.src.version,
      windows: this.src.windows,
      inputs: d ? [...d.inputs] : [],
      outputs: d ? [...d.outputs] : [],
      outputMissing: d ? d.outputMissing : false,
      outputFailed: d ? d.outputFailed : false,
      inUse: d ? d.inUse : null,
      apps: this.apps.map((a) => ({ ...a })),
      appsListable: this.src.appsListable(),
      displays: monitorLabels(this.src.displays()),
      cornerHudFile: this.src.cornerHudFile(),
    };
  }

  private tell(): void {
    const next = this.build();
    if (isDeepStrictEqual(next, this.last)) return;
    this.last = next;
    this.emit('info', structuredClone(next));
  }
}
