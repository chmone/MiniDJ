import type { IpcMain } from 'electron';
import { expect, test } from 'vitest';
import { FocusedKeySource, fromInput, parseUiKey } from '../../../src/main/keys/focusedKeySource';
import { MACRO_CODES, MOD_ALT, MOD_CTRL, MOD_SHIFT, MOD_WIN } from '../../../src/keys/keyIds';
import type { KeyEvent } from '../../../src/keys/keyIds';
import { MACRO_KEYS } from '../../../src/shared/settings';

const inp = (code: string, type: 'keydown' | 'keyup' = 'keydown', extra = {}) => ({ type, code, ctrlKey: false, altKey: false, shiftKey: false, metaKey: false, repeat: false, ...extra });
test('keypad codes map to key ids', () => { expect(fromInput(inp('Numpad8'), 5)).toEqual({ key: 'kp:8', down: true, mods: 0, timeMs: 5 }); expect(fromInput(inp('NumpadEnter', 'keyup'), 9)).toEqual({ key: 'kp:enter', down: false, mods: 0, timeMs: 9 }); expect(fromInput(inp('NumpadDecimal'), 0)?.key).toBe('kp:.'); expect(fromInput(inp('NumpadDivide'), 0)?.key).toBe('kp:/'); expect(fromInput(inp('NumpadMultiply'), 0)?.key).toBe('kp:*'); expect(fromInput(inp('NumpadSubtract'), 0)?.key).toBe('kp:-'); expect(fromInput(inp('NumpadAdd'), 0)?.key).toBe('kp:+'); });
test('other keys and repeats are ignored', () => { expect(fromInput(inp('Digit8'), 0)).toBeNull(); expect(fromInput(inp('ArrowUp'), 0)).toBeNull(); expect(fromInput(inp('Numpad8', 'keydown', { repeat: true }), 0)).toBeNull(); });
test('modifiers are carried', () => { expect(fromInput(inp('Numpad8', 'keydown', { ctrlKey: true, altKey: true }), 0)?.mods).toBe(MOD_CTRL | MOD_ALT); });
test("the windows' own keys: Home and F13 to F24 are macro keys, nothing else is", () => {
  expect(fromInput(inp('Home', 'keydown', { ctrlKey: true }), 2)).toEqual({ key: 'home', down: true, mods: MOD_CTRL, timeMs: 2 });
  expect(fromInput(inp('F13'), 0)?.key).toBe('f13'); expect(fromInput(inp('F24', 'keyup'), 0)?.key).toBe('f24'); expect(fromInput(inp('F12'), 0)).toBeNull(); expect(fromInput(inp('End'), 0)).toBeNull();
});
// Beyond the plan: every macro key has its code, and a repeat of one is ignored like a keypad key's.
test('MACRO_CODES names every macro key once, in their order, and each code maps to its key', () => {
  expect(Object.values(MACRO_CODES)).toEqual(MACRO_KEYS);
  for (const [code, key] of Object.entries(MACRO_CODES)) expect(fromInput(inp(code, 'keyup', { shiftKey: true }), 7), code).toEqual({ key, down: false, mods: MOD_SHIFT, timeMs: 7 });
  expect(fromInput(inp('F13', 'keydown', { repeat: true }), 0)).toBeNull(); expect(fromInput(inp('NumpadHome'), 0)).toBeNull();
});

test('shift and the windows key are carried, and the Enter bit is never set', () => {
  expect(fromInput(inp('Numpad8', 'keydown', { shiftKey: true, metaKey: true }), 0)?.mods).toBe(MOD_SHIFT | MOD_WIN);
  expect(fromInput(inp('NumpadEnter', 'keydown', { ctrlKey: true }), 0)?.mods).toBe(MOD_CTRL);
});

test('parseUiKey accepts only a well-formed key message and returns a clean copy', () => {
  expect(parseUiKey({ ...inp('Numpad8'), extra: 1 })).toEqual(inp('Numpad8'));
  for (const bad of [null, 'x', 7, {}, inp('Numpad8', 'keypress' as 'keydown'), { ...inp('Numpad8'), code: 8 }, { ...inp('Numpad8'), ctrlKey: 1 }, { ...inp('Numpad8'), repeat: undefined }]) expect(parseUiKey(bad)).toBeNull();
});

type Listener = (e: { sender: unknown }, ...args: unknown[]) => void;
function setup() {
  const listeners = new Map<string, Listener[]>();
  const ipc = { on(channel: string, l: Listener) { listeners.set(channel, [...(listeners.get(channel) ?? []), l]); return this; } };
  let now = 100;
  const src = new FocusedKeySource(ipc, () => now);
  const got: KeyEvent[] = []; src.onKey((e) => got.push(e));
  const send = (channel: string, sender: unknown, ...args: unknown[]) => { for (const l of listeners.get(channel) ?? []) l({ sender }, ...args); };
  return { src, got, send, listeners, tick: (ms: number) => { now += ms; } };
}
const A = { name: 'a' }; const B = { name: 'b' };

test('the real ipcMain shape is accepted by the constructor', () => {
  const ok: ConstructorParameters<typeof FocusedKeySource>[0] = {} as Pick<IpcMain, 'on'>;
  expect(ok).toBeDefined();
});

test('key messages become key events stamped on arrival, and the source is always available', () => {
  const { src, got, send, tick } = setup(); src.start();
  expect(src.available).toBe(true);
  send('ui:key', A, inp('Numpad8')); tick(40); send('ui:key', A, inp('Numpad8', 'keyup'));
  expect(got).toEqual([{ key: 'kp:8', down: true, mods: 0, timeMs: 100 }, { key: 'kp:8', down: false, mods: 0, timeMs: 140 }]);
});

test('malformed messages, other codes and a keyup for a key never seen down are dropped', () => {
  const { src, got, send } = setup(); src.start();
  send('ui:key', A, 'junk'); send('ui:key', A, inp('Digit1')); send('ui:key', A, inp('Numpad8', 'keyup')); send('ui:key', A, inp('Numpad8', 'keydown', { repeat: true }));
  expect(got).toEqual([]);
});

test('a second key-down for a key already down is ignored', () => {
  const { src, got, send } = setup(); src.start();
  send('ui:key', A, inp('Numpad8')); send('ui:key', B, inp('Numpad8'));
  expect(got).toHaveLength(1);
});

test('blur lifts every key that sender holds, and only those', () => {
  const { src, got, send, tick } = setup(); src.start();
  send('ui:key', A, inp('Numpad8')); send('ui:key', A, inp('Numpad9')); send('ui:key', B, inp('Numpad1')); got.length = 0; tick(7);
  send('ui:blur', A);
  expect(got).toEqual([{ key: 'kp:8', down: false, mods: 0, timeMs: 107 }, { key: 'kp:9', down: false, mods: 0, timeMs: 107 }]);
  send('ui:key', A, inp('Numpad8', 'keyup')); expect(got).toHaveLength(2);
  send('ui:blur', B); expect(got).toHaveLength(3); send('ui:blur', B); expect(got).toHaveLength(3);
});

test('nothing happens before start or after stop, and starting twice does not double events', () => {
  const { src, got, send, listeners } = setup();
  send('ui:key', A, inp('Numpad8')); expect(got).toEqual([]);
  src.start(); src.start(); expect(listeners.get('ui:key')).toHaveLength(1);
  send('ui:key', A, inp('Numpad8')); expect(got).toHaveLength(1);
  src.stop(); send('ui:key', A, inp('Numpad8', 'keyup')); send('ui:key', A, inp('Numpad9')); expect(got).toHaveLength(1);
  src.start(); send('ui:key', A, inp('Numpad8', 'keyup')); expect(got).toHaveLength(1);
});

test('it reports Num Lock as off when started', () => {
  const { src } = setup(); const seen: boolean[] = []; src.onNumLock((off) => seen.push(off)); src.start();
  expect(seen).toEqual([true]);
});
