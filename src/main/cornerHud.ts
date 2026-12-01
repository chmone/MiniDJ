import { readFileSync } from 'node:fs';
import { MUSIC_ACTIONS } from '../shared/actions';
import { KEYPAD_KEYS, MACRO_KEYS, sanitizeSettings, type MacroKey, type Settings } from '../shared/settings';

// The Corner HUD is the owner's other app. This reads the parts of its settings file that MiniDJ also has,
// and says what could not be copied.

type Raw = Record<string, unknown>;
type Action = Settings['musicKeys'][keyof Settings['musicKeys']];

const isRecord = (v: unknown): v is Raw => typeof v === 'object' && v !== null && !Array.isArray(v);

/** The Corner HUD's settings: `missing` when there is no file, `unreadable` when it cannot be read as an object. */
export function readCornerHud(file: string): Raw | 'missing' | 'unreadable' {
  let text: string;
  try {
    text = readFileSync(file, 'utf8');
  } catch (e) {
    return (e as NodeJS.ErrnoException).code === 'ENOENT' ? 'missing' : 'unreadable';
  }
  try {
    const parsed: unknown = JSON.parse(text.replace(/^\uFEFF/, ''));
    return isRecord(parsed) ? parsed : 'unreadable';
  } catch {
    return 'unreadable';
  }
}

export interface CornerHudImport { settings: Settings; copied: string[]; notCopied: string[] }

/**
 * The file is another program's, and anything in it reaches a message box: only F-key names are listed as F keys not copied
 * (`F1` to `F99`, at most LISTED_F_KEYS of them), and a monitor is copied only up to `Monitor 16`.
 */
export const LISTED_F_KEYS = 12;
export const MAX_MONITOR_INDEX = 15;
const F_KEY = /^F\d{1,2}$/i;

const action = (v: unknown): Action => (typeof v === 'string' && (MUSIC_ACTIONS as readonly string[]).includes(v) ? (v as Action) : 'none');
const macroName = (k: MacroKey): string => (k === 'home' ? 'Ctrl+Home' : k.toUpperCase());
const keypad = (src: Raw): Record<string, Action> => Object.fromEntries(KEYPAD_KEYS.map((k) => [k, action(src[k])]));

export function importCornerHud(raw: Raw, base: Settings): CornerHudImport {
  const s = structuredClone(base) as Settings;
  const copied: string[] = [];
  const notCopied: string[] = ['F5 and F6, and any key set to speakers or headphones: MiniDJ has no switch between speakers and headphones.'];

  // 1. The keypad keys.
  const keyActions = isRecord(raw.key_actions) ? raw.key_actions : null;
  if (keyActions) {
    const read = keypad(keyActions);
    if (read.enter === 'none' && raw.keypad_profile_configured !== true) read.enter = 'filter_toggle';
    if (read['/'] === 'none') read['/'] = 'reset_all';
    for (const k of KEYPAD_KEYS) s.musicKeys[k] = read[k]!;
    copied.push('The keypad keys');
  }

  // 2. The macro keys the file speaks of.
  const spoken = new Set<MacroKey>();
  const others: string[] = [];
  if (typeof raw.music_home_action === 'string') {
    s.musicMacroKeys.home = action(raw.music_home_action);
    spoken.add('home');
  }
  if (isRecord(raw.music_g_actions)) {
    for (const k of MACRO_KEYS) if (k !== 'home') { s.musicMacroKeys[k] = 'none'; spoken.add(k); }
    for (const [name, a] of Object.entries(raw.music_g_actions)) {
      const lower = name.toLowerCase();
      const key = MACRO_KEYS.find((m) => m !== 'home' && m === lower);
      if (key) s.musicMacroKeys[key] = action(a);
      // Anything else that names an F key is said not to be copied; other names are no keys at all.
      else if (F_KEY.test(name) && !others.includes(name.toUpperCase())) others.push(name.toUpperCase());
    }
  }
  const assigned = MACRO_KEYS.filter((k) => spoken.has(k) && s.musicMacroKeys[k] !== 'none');
  if (assigned.length > 0) copied.push(`The macro keys: ${assigned.map(macroName).join(', ')}`);

  // 3. Macro keys come on.
  const ctrlNum = isRecord(raw.music_ctrl_num_actions) ? raw.music_ctrl_num_actions : null;
  const ctrlAssigned = ctrlNum !== null && Object.values(ctrlNum).some((v) => action(v) !== 'none');
  if ((assigned.length > 0 || ctrlAssigned) && !s.macroKeys) {
    s.macroKeys = true;
    copied.push('Macro keys switched on');
  }

  // 4. The keypad switch.
  s.keypadSwitchOn = raw.exclusive_shortcuts !== false;
  copied.push(`The keypad switch (${s.keypadSwitchOn ? 'on' : 'off'})`);

  // 5. The view.
  if (raw.view_mode === 'small' || raw.view_mode === 'compact') { s.hud.view = 'compact'; copied.push('The view (compact)'); }
  else if (raw.view_mode === 'large') { s.hud.view = 'large'; copied.push('The view (large)'); }

  // 6. The opacity.
  if (typeof raw.opacity === 'number' && Number.isFinite(raw.opacity)) {
    s.hud.opacity = Math.min(1, Math.max(0.2, raw.opacity));
    copied.push(`The opacity (${Math.round(s.hud.opacity * 100)} %)`);
  }

  // 7 and 8. The corner and the monitor.
  let placed = false;
  if (raw.corner === 'bottom-left' || raw.corner === 'bottom-right') {
    s.hud.corner = raw.corner;
    copied.push(`The corner (${raw.corner === 'bottom-left' ? 'bottom left' : 'bottom right'})`);
    placed = true;
  }
  if (typeof raw.monitor_index === 'number' && Number.isInteger(raw.monitor_index) && raw.monitor_index >= 0 && raw.monitor_index <= MAX_MONITOR_INDEX) {
    s.hud.monitor = raw.monitor_index;
    copied.push(`The monitor (Monitor ${raw.monitor_index + 1})`);
    placed = true;
  }
  // 9. A new corner or monitor drops MiniDJ's own dragged position.
  if (placed) { s.hud.x = null; s.hud.y = null; }

  if (ctrlNum) {
    const own = keypad(keyActions ?? {});
    const ctrl = keypad(ctrlNum);
    if (KEYPAD_KEYS.some((k) => own[k] !== ctrl[k])) {
      notCopied.push('Separate Ctrl + keypad assignments: in MiniDJ, Ctrl with a keypad key does what the key does.');
    }
  }
  if (raw.capture_number_row === true) notCopied.push('Ctrl with the top-row numbers.');
  if (others.length > 0) {
    const listed = others.slice(0, LISTED_F_KEYS).join(', ');
    const more = others.length - LISTED_F_KEYS;
    notCopied.push(`F keys other than F13 to F24 (${listed}${more > 0 ? ` and ${more} more` : ''}).`);
  }
  notCopied.push("Where the Corner HUD was dragged to: MiniDJ's HUD starts at its corner.");

  return { settings: sanitizeSettings(s), copied, notCopied };
}

export function cornerHudMessage(r: CornerHudImport): { type: 'info'; buttons: ['OK']; message: string; detail: string } {
  const detail = ['Copied:', ...r.copied.map((c) => `• ${c}`), '', 'Not copied:', ...r.notCopied.map((c) => `• ${c}`), '',
    'MiniDJ and the Corner HUD both use the keypad: do not have both armed at once.'].join('\n');
  return { type: 'info', buttons: ['OK'], message: 'MiniDJ copied your settings from the Corner HUD.', detail };
}

export const CORNER_HUD_RUNNING = {
  type: 'info', buttons: ['OK'], message: 'The Corner HUD is running.',
  detail: 'MiniDJ and the Corner HUD both use the keypad. Do not have both armed at once: turn one off with its keypad switch, or quit the Corner HUD.',
} as const;

/** Whether the helper sees the Corner HUD running; null when it cannot say. */
export async function askCornerHudRunning(run: (args: string[]) => Promise<{ code: number; json: unknown }>): Promise<boolean | null> {
  try {
    const r = await run(['corner-hud']);
    if (r.code !== 0 || !isRecord(r.json)) return null;
    return typeof r.json.running === 'boolean' ? r.json.running : null;
  } catch {
    return null;
  }
}

export function watchForCornerHud(o: {
  checksMs: readonly number[];
  warned(): boolean;
  ask: (() => Promise<boolean | null>) | null;
  onRunning(): void;
  setTimer?: (fn: () => void, ms: number) => unknown;
}): void {
  const setTimer = o.setTimer ?? ((fn, ms) => { const t = setTimeout(fn, ms); t.unref(); return t; });
  let said = false;
  for (const ms of o.checksMs) {
    setTimer(() => {
      if (said || o.warned() || !o.ask) return;
      void o.ask().then((running) => {
        if (running === true && !said && !o.warned()) { said = true; o.onRunning(); }
      }, () => undefined);
    }, ms);
  }
}
