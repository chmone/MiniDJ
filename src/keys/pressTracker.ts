import type { ActionEvent, MusicActionId } from '../shared/actions';
import type { KeypadKey, MacroKey, Settings } from '../shared/settings';
import { ENTER_TAP_MAX_MS, MOD_ALT, MOD_CTRL, MOD_SHIFT, MOD_WIN, isMacroKey, macroMods, type KeyEvent, type KeyId } from './keyIds';
import { KEY_LAYERS, layerInUse, type KeyLayer } from './layers';

type Rules = Pick<Settings, 'musicKeys' | 'musicStarKeys' | 'musicEnterKeys' | 'macroKeys' | 'musicMacroKeys'>;

/** The modifier keys; the layer bits the hook adds are not modifiers. */
const MODIFIERS = MOD_CTRL | MOD_ALT | MOD_SHIFT | MOD_WIN;

/** What a key's press started. Looked up again on release so that down and up always pair. */
type Held =
  | { kind: 'silent' }
  | { kind: 'action'; id: MusicActionId }
  | { kind: 'layer'; layer: KeyLayer; id: MusicActionId | null; pressedAt: number; cancelled: boolean };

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
    // Before any layer: a macro key never belongs to one, and leaves the taps of the layer keys held now alone.
    if (isMacroKey(ev.key)) return this.start(ev, this.macroAction(ev.key, ev.mods));
    // So does a key the hook leaves to Windows (Win held): it is held silent, so that its release pairs.
    if (!this.modsAllowed(ev.mods)) {
      this.held.set(ev.key, { kind: 'silent' });
      return [];
    }
    const name = ev.key.slice(3) as KeypadKey;

    const layer = this.layerOf(ev);
    if (layer) {
      // Whatever it does, it spoils the taps of the layer keys held now.
      for (const h of this.held.values()) if (h.kind === 'layer') h.cancelled = true;
      return this.start(ev, layer.table(this.rules)[name]);
    }

    const assigned = this.rules.musicKeys[name];
    const own = KEY_LAYERS.find((l) => l.key === name);
    if (own && layerInUse(own, this.rules)) {
      this.held.set(ev.key, { kind: 'layer', layer: own, id: assigned === 'none' ? null : assigned, pressedAt: ev.timeMs, cancelled: false });
      return [];
    }
    return this.start(ev, assigned);
  }

  /**
   * The layer a pressed key belongs to: that of the first layer key held here, or else the one whose
   * bit the hook set on the key. A key never starts a layer itself, so Enter pressed under `*` is the
   * `*` layer's Enter.
   */
  private layerOf(ev: KeyEvent): KeyLayer | null {
    for (const h of this.held.values()) if (h.kind === 'layer') return h.layer;
    // A bit counts only while its own key is not held here: held, that key started no layer.
    return KEY_LAYERS.find((l) => (ev.mods & l.bit) !== 0 && !this.held.has(`kp:${l.key}`)) ?? null;
  }

  /** Holds the key as an action's down, or as silent when nothing is assigned. */
  private start(ev: KeyEvent, assigned: MusicActionId | 'none' | undefined): ActionEvent[] {
    if (assigned === undefined || assigned === 'none') {
      this.held.set(ev.key, { kind: 'silent' });
      return [];
    }
    this.held.set(ev.key, { kind: 'action', id: assigned });
    return [{ id: assigned, phase: 'down' }];
  }

  private release(ev: KeyEvent): ActionEvent[] {
    const h = this.held.get(ev.key);
    if (!h) return [];
    this.held.delete(ev.key);
    if (h.kind === 'action') return [{ id: h.id, phase: 'up' }];
    // Serves both layer keys: a quick lone tap of one acts as the key itself.
    if (h.kind === 'layer' && h.id !== null && !h.cancelled && ev.timeMs - h.pressedAt < ENTER_TAP_MAX_MS) {
      return [{ id: h.id, phase: 'down' }, { id: h.id, phase: 'up' }];
    }
    return [];
  }

  /**
   * Ctrl, Alt and Shift in any mix count as the key alone, as the hook takes them; with Win held the
   * key is not MiniDJ's (the hook leaves it to Windows).
   */
  private modsAllowed(mods: number): boolean {
    return (mods & MOD_WIN) === 0;
  }

  /** A macro key's action with macro keys on and exactly its own modifiers (Ctrl for Home, none for an F key); else none. */
  private macroAction(key: MacroKey, mods: number): MusicActionId | 'none' {
    return this.rules.macroKeys && (mods & MODIFIERS) === macroMods(key) ? this.rules.musicMacroKeys[key] : 'none';
  }
}
