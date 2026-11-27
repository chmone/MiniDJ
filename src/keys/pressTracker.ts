import type { ActionEvent, MusicActionId } from '../shared/actions';
import type { Settings } from '../shared/settings';
import { ENTER_TAP_MAX_MS, MOD_ALT, MOD_CTRL, MOD_ENTER, MOD_SHIFT, MOD_WIN, type KeyEvent, type KeyId } from './keyIds';

type Rules = Pick<Settings, 'musicKeys' | 'macroKeys'>;

/** What a key's press started. Looked up again on release so that down and up always pair. */
type Held =
  | { kind: 'silent' }
  | { kind: 'action'; id: MusicActionId }
  | { kind: 'enter'; id: MusicActionId | null; pressedAt: number; cancelled: boolean };

const ENTER: KeyId = 'kp:enter';

export class PressTracker {
  private rules: Rules;
  // Insertion order is press order; a key is never re-inserted while down.
  private readonly held = new Map<KeyId, Held>();

  constructor(s: Rules) {
    this.rules = s;
  }

  update(s: Rules): void {
    this.rules = s;
  }

  handle(ev: KeyEvent): ActionEvent[] {
    return ev.down ? this.press(ev) : this.release(ev);
  }

  releaseAll(): ActionEvent[] {
    const out: ActionEvent[] = [];
    for (const h of this.held.values()) if (h.kind === 'action') out.push({ id: h.id, phase: 'up' });
    this.held.clear();
    return out;
  }

  private press(ev: KeyEvent): ActionEvent[] {
    if (this.held.has(ev.key)) return [];

    const enterHeld = ev.key !== ENTER && this.held.get(ENTER);
    if (enterHeld || (ev.mods & MOD_ENTER) !== 0) {
      // Enter layer: no assignments yet. It still spoils Enter's tap.
      for (const h of this.held.values()) if (h.kind === 'enter') h.cancelled = true;
      this.held.set(ev.key, { kind: 'silent' });
      return [];
    }

    if (!this.modsAllowed(ev.mods)) {
      this.held.set(ev.key, { kind: 'silent' });
      return [];
    }

    const assigned = this.rules.musicKeys[ev.key.slice(3) as keyof Rules['musicKeys']];
    const id = assigned === 'none' ? null : assigned;
    if (ev.key === ENTER) {
      this.held.set(ev.key, { kind: 'enter', id, pressedAt: ev.timeMs, cancelled: false });
      return [];
    }
    if (id === null) {
      this.held.set(ev.key, { kind: 'silent' });
      return [];
    }
    this.held.set(ev.key, { kind: 'action', id });
    return [{ id, phase: 'down' }];
  }

  private release(ev: KeyEvent): ActionEvent[] {
    const h = this.held.get(ev.key);
    if (!h) return [];
    this.held.delete(ev.key);
    if (h.kind === 'action') return [{ id: h.id, phase: 'up' }];
    if (h.kind === 'enter' && h.id !== null && !h.cancelled && ev.timeMs - h.pressedAt < ENTER_TAP_MAX_MS) {
      return [{ id: h.id, phase: 'down' }, { id: h.id, phase: 'up' }];
    }
    return [];
  }

  /** No modifier, or exactly Ctrl with macro keys on, counts as the key alone. */
  private modsAllowed(mods: number): boolean {
    const m = mods & (MOD_CTRL | MOD_ALT | MOD_SHIFT | MOD_WIN);
    return m === 0 || (m === MOD_CTRL && this.rules.macroKeys);
  }
}
