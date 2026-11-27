import { PressTracker } from '../../keys/pressTracker';
import type { KeyEvent } from '../../keys/keyIds';
import { buildKeyTable, type KeyTableEntry } from '../../keys/table';
import type { Settings } from '../../shared/settings';
import type { Bus } from '../bus';
import type { SettingsStore } from '../settingsStore';

/** Where key events come from: MiniDJ's own windows, or (on Windows) the whole system. */
export interface KeySource {
  start(): void;
  stop(): void;
  setTable(entries: KeyTableEntry[], switchOn: boolean): void;
  onKey(cb: (e: KeyEvent) => void): void;
  onNumLock(cb: (off: boolean) => void): void;
  readonly available: boolean;
}

/**
 * Turns key events into actions on the bus. A press while the keypad is not armed is ignored, but a
 * release always reaches the tracker, so a key that went down while armed is lifted whatever
 * happened in between. Whenever the keypad stops being armed, and on `stop`, every held action is
 * lifted and the engine is told to release everything.
 */
export class KeyService {
  private readonly tracker: PressTracker;
  private started = false;
  private armed = false;
  private readonly onSettings = (next: Settings) => this.follow(next);

  constructor(private readonly source: KeySource, private readonly bus: Bus, private readonly settings: SettingsStore) {
    this.tracker = new PressTracker(settings.get());
    // Registered once; the source is only listened to while the service runs.
    source.onKey((e) => this.key(e));
  }

  start(): void {
    if (this.started) return;
    this.started = true;
    const s = this.settings.get();
    this.tracker.update(s);
    this.armed = this.bus.appState.keypad.armed;
    this.source.setTable(buildKeyTable(s), s.keypadSwitchOn);
    this.bus.on('settings', this.onSettings);
    this.source.start();
  }

  stop(): void {
    if (!this.started) return;
    this.started = false;
    this.bus.off('settings', this.onSettings);
    this.source.stop();
    this.releaseAll();
  }

  /** Lifts every held action, then tells the engine to release everything it still turns. */
  releaseAll(): void {
    for (const ev of this.tracker.releaseAll()) this.bus.dispatchAction(ev);
    this.bus.engineCommand({ cmd: 'releaseAll' });
  }

  private key(e: KeyEvent): void {
    if (!this.started) return;
    if (e.down && !this.bus.appState.keypad.armed) return;
    for (const ev of this.tracker.handle(e)) this.bus.dispatchAction(ev);
  }

  private follow(next: Settings): void {
    this.tracker.update(next);
    this.source.setTable(buildKeyTable(next), next.keypadSwitchOn);
    const armed = this.bus.appState.keypad.armed;
    const disarmed = this.armed && !armed;
    this.armed = armed;
    if (disarmed) this.releaseAll();
  }
}
