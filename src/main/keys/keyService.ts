import { PressTracker } from '../../keys/pressTracker';
import { MOD_LETTER, type KeyEvent } from '../../keys/keyIds';
import { buildKeyTable, type KeyTableEntry } from '../../keys/table';
import type { Settings } from '../../shared/settings';
import type { Bus } from '../bus';
import type { SettingsStore } from '../settingsStore';

/** Where key events come from: MiniDJ's own windows, or (on Windows) the whole system. */
export interface KeySource {
  start(): void;
  stop(): void;
  /** The keys to take, the keypad switch, and whether the letter preset for keyboards without a numpad is on. */
  setTable(entries: KeyTableEntry[], switchOn: boolean, letters: boolean): void;
  onKey(cb: (e: KeyEvent) => void): void;
  onNumLock(cb: (off: boolean) => void): void;
  /** Called with `available` each time it changes. */
  onAvailable(cb: (available: boolean) => void): void;
  /** Called each time the letter keys are armed or disarmed (Ctrl+Alt+F12). Only the hook has them: the windows' source never calls it. */
  onLettersArmed(cb: (armed: boolean) => void): void;
  /** Whether the source can deliver keys now. */
  readonly available: boolean;
}

export interface KeyServiceOptions {
  /**
   * The global keypad was asked for but there is no helper to run it: the source given (MiniDJ's
   * own windows) works as before, but the keypad counts as unavailable, so the HUD says so.
   */
  hookMissing?: boolean;
}

/**
 * Turns key events into actions on the bus, and tells the bus what the source says about Num Lock,
 * whether keys are available and whether the letter keys are armed (only while the service runs). A
 * press is ignored unless the keypad switch is on and the source is available, and Num Lock is off,
 * the press is a table entry that ignores Num Lock, or it carries the letter mark (as the hook
 * decides: it reports a letter chord only while the letters are armed); a release always reaches the
 * tracker, so a key that went down while armed is lifted whatever happened in between. Whenever the
 * keypad stops being armed (the switch goes off or Num Lock goes on) or the source becomes
 * unavailable, and on `stop`, every held action is lifted at once and the engine is told to release
 * everything, without waiting for the keys to come up: by then the keypad may be typing again. A
 * held letter chord is let go then too; otherwise its release comes from the hook, which reports it
 * even after the letters are disarmed, and lets go of held chords itself when the switch goes off.
 */
export class KeyService {
  private readonly tracker: PressTracker;
  private started = false;
  /** Whether the keypad was armed and the source available, as last seen. */
  private live = false;
  private numLockOff = true;
  /** Whether the source last said the letter keys are armed. */
  private lettersArmed = false;
  private table: KeyTableEntry[] = [];
  private readonly onSettings = (next: Settings) => this.follow(next);

  constructor(private readonly source: KeySource, private readonly bus: Bus, private readonly settings: SettingsStore, private readonly o: KeyServiceOptions = {}) {
    this.tracker = new PressTracker(settings.get());
    // Registered once; the source is only listened to while the service runs.
    source.onKey((e) => this.key(e));
    source.onNumLock((off) => {
      if (!this.started) return;
      this.numLockOff = off;
      this.sourceChanged();
    });
    source.onAvailable(() => { if (this.started) this.sourceChanged(); });
    source.onLettersArmed((armed) => {
      if (!this.started) return;
      this.lettersArmed = armed;
      this.publish();
    });
  }

  start(): void {
    if (this.started) return;
    this.started = true;
    const s = this.settings.get();
    this.tracker.update(s);
    this.publish();
    this.live = this.isLive();
    this.table = buildKeyTable(s);
    this.source.setTable(this.table, s.keypadSwitchOn, s.letterKeys);
    this.bus.on('settings', this.onSettings);
    this.source.start();
  }

  stop(): void {
    if (!this.started) return;
    this.started = false;
    this.bus.off('settings', this.onSettings);
    this.source.stop();
    // A stopped source has let the letter keys go (a helper takes them with it); the bus hears it at the next start.
    this.lettersArmed = false;
    this.releaseAll();
  }

  /** Lifts every held action, then tells the engine to release everything it still turns. */
  releaseAll(): void {
    for (const ev of this.tracker.releaseAll()) this.bus.dispatchAction(ev);
    this.bus.engineCommand({ cmd: 'releaseAll' });
  }

  private key(e: KeyEvent): void {
    if (!this.started) return;
    if (e.down && !this.accepts(e)) return;
    for (const ev of this.tracker.handle(e)) this.bus.dispatchAction(ev);
  }

  /**
   * Whether a press counts: with the switch on and the source available, Num Lock off, a table entry that
   * ignores it, or a letter chord, which counts whatever Num Lock says.
   */
  private accepts(e: KeyEvent): boolean {
    if (!this.settings.get().keypadSwitchOn || !this.source.available) return false;
    if ((e.mods & MOD_LETTER) !== 0) return true;
    return this.numLockOff || this.table.some((t) => !t.numLockOff && t.key === e.key && t.mods === e.mods);
  }

  private follow(next: Settings): void {
    this.tracker.update(next);
    this.table = buildKeyTable(next);
    this.source.setTable(this.table, next.keypadSwitchOn, next.letterKeys);
    this.recheck();
  }

  private sourceChanged(): void {
    this.publish();
    this.recheck();
  }

  /** Lets go of everything held when the keypad has just stopped being armed or the source available. */
  private recheck(): void {
    const live = this.isLive();
    const lost = this.live && !live;
    this.live = live;
    if (lost) this.releaseAll();
  }

  private isLive(): boolean {
    return this.bus.appState.keypad.armed && this.source.available;
  }

  private publish(): void {
    this.bus.setKeypad({ numLockOff: this.numLockOff, available: !this.o.hookMissing && this.source.available, lettersArmed: this.lettersArmed });
  }
}
