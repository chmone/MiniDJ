// tests/unit/main/helperKeySource.test.ts
import { expect, test } from 'vitest';
import { HelperKeySource, parseKeyLine } from '../../../src/main/keys/helperKeySource'; import type { ChildLike } from '../../../src/main/helper/jsonProcess'; import type { KeyEvent } from '../../../src/keys/keyIds';
test('lines parse to keys and Num Lock changes', () => { expect(parseKeyLine('{"k":"kp:8","m":16,"d":true}', 5)).toEqual({ key: { key: 'kp:8', down: true, mods: 16, timeMs: 5 } }); expect(parseKeyLine('{"numLockOff":false}', 0)).toEqual({ numLockOff: false }); expect(parseKeyLine('{"ready":true,"numLockOff":true}', 0)).toEqual({ ready: true, numLockOff: true }); expect(parseKeyLine('{"k":"zz","m":0,"d":true}', 0)).toBeNull(); expect(parseKeyLine('garbage', 0)).toBeNull(); });
const rig = () => { const kids: { written: string[]; line: (s: string) => void; exit: (c: number) => void }[] = []; const timers: (() => void)[] = []; const spawn = (_a: string[]): ChildLike => { const k = { written: [] as string[], line: (_s: string) => {}, exit: (_c: number) => {} }; kids.push(k); return { stdin: { write: (s) => (k.written.push(s), true), end() {} }, onLine: (cb) => { k.line = cb; }, onExit: (cb) => { k.exit = cb; }, kill() {} }; }; return { kids, spawn, runTimers: () => timers.splice(0).forEach((f) => f()), setTimer: ((fn: () => void) => { timers.push(fn); return 0; }) as unknown as typeof setTimeout }; };
test('the table is sent, and sent again after a restart', () => { const r = rig(); const s = new HelperKeySource(r.spawn, { setTimer: r.setTimer }); s.start(); s.setTable([{ key: 'kp:8', mods: 0, numLockOff: true }], true); expect(JSON.parse(r.kids[0]!.written[0]!)).toEqual({ switchOn: true, entries: [{ k: 'kp:8', m: 0, nl: true }] }); r.kids[0]!.exit(1); r.runTimers(); expect(JSON.parse(r.kids[1]!.written[0]!)).toEqual({ switchOn: true, entries: [{ k: 'kp:8', m: 0, nl: true }] }); });
test('a helper that dies releases the keys it was holding', () => { const r = rig(); const s = new HelperKeySource(r.spawn, { setTimer: r.setTimer }); const seen: KeyEvent[] = []; s.onKey((e) => seen.push(e)); s.start(); r.kids[0]!.line('{"ready":true,"numLockOff":true}'); expect(s.available).toBe(true); r.kids[0]!.line('{"k":"kp:9","m":0,"d":true}'); r.kids[0]!.exit(1); expect(seen.map((e) => [e.key, e.down])).toEqual([['kp:9', true], ['kp:9', false]]); expect(s.available).toBe(false); });
test('macro keys from the hook are keys the app knows', () => {
  expect(parseKeyLine('{"k":"home","m":1,"d":true}', 3)).toEqual({ key: { key: 'home', down: true, mods: 1, timeMs: 3 } });
  expect(parseKeyLine('{"k":"f24","m":0,"d":false}', 4)).toEqual({ key: { key: 'f24', down: false, mods: 0, timeMs: 4 } }); expect(parseKeyLine('{"k":"f12","m":0,"d":true}', 0)).toBeNull();
});

// Beyond the brief: what the real hook sends (native/helper/src/win/hook.rs), and the decisions
// taken for this source: disarming lets go, the restart wait, error and garbage lines, a final
// stop, and lines read whatever their pieces. Also the fake helper's `keys`.

import { appendFileSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { afterEach, beforeEach, vi } from 'vitest';
import { MOD_CTRL, MOD_LETTER, type KeyId } from '../../../src/keys/keyIds';
import { Bus } from '../../../src/main/bus';
import { resolveHelper } from '../../../src/main/helper/helperPath';
import { makeSpawner, type Spawner } from '../../../src/main/helper/jsonProcess';
import { KeyService } from '../../../src/main/keys/keyService';
import { SettingsStore } from '../../../src/main/settingsStore';
import { MACRO_KEYS } from '../../../src/shared/settings';

// The source logs to console.warn by default, and these tests end helpers on purpose.
beforeEach(() => { vi.spyOn(console, 'warn').mockImplementation(() => {}); });
afterEach(() => { vi.restoreAllMocks(); });

interface Kid { written: string[]; ended: boolean; line(s: string): void; exit(code: number | null): void }

/**
 * A source on fake helpers, with its clock, its timers and its log in the test's hands, and a
 * record of everything it reports. `fail(true)` makes spawning throw, as a refused spawn does.
 */
function bench() {
  const kids: Kid[] = [];
  const timers: { fn: () => void; ms: number; id: number }[] = [];
  const cleared: number[] = [];
  const logs: string[] = [];
  let t = 0;
  let nextId = 1;
  let failing = false;
  const spawn: Spawner = (args) => {
    if (failing) throw new Error('spawn EPERM');
    expect(args).toEqual(['keys']);
    const k: Kid = { written: [], ended: false, line: () => {}, exit: () => {} };
    kids.push(k);
    return { stdin: { write: (s) => { k.written.push(s); return true; }, end: () => { k.ended = true; } }, onLine: (cb) => { k.line = cb; }, onExit: (cb) => { k.exit = cb; }, kill() {} };
  };
  const setTimer = ((fn: () => void, ms: number) => { const id = nextId++; timers.push({ fn, ms, id }); return id; }) as unknown as typeof setTimeout;
  const clearTimer = ((id: number) => { cleared.push(id); }) as unknown as typeof clearTimeout;
  const source = new HelperKeySource(spawn, { now: () => t, setTimer, clearTimer, log: (m) => logs.push(m) });
  const keys: [KeyId, boolean, number][] = []; source.onKey((e) => keys.push([e.key, e.down, e.mods]));
  const numLocks: boolean[] = []; source.onNumLock((off) => numLocks.push(off));
  const availability: boolean[] = []; source.onAvailable((a) => availability.push(a));
  return {
    kids, timers, cleared, logs, source, keys, numLocks, availability,
    kid: () => kids.at(-1)!,
    tick: (ms: number) => { t += ms; },
    fail: (on: boolean) => { failing = on; },
    /** Runs every timer set so far, even one cleared since, and returns their delays. */
    restart: () => timers.splice(0).map((x) => { x.fn(); return x.ms; }),
  };
}

const READY = '{"ready":true,"numLockOff":true}';
const down = (k: string, m = 0) => `{"k":"${k}","m":${m},"d":true}`;
const up = (k: string, m = 0) => `{"k":"${k}","m":${m},"d":false}`;

test('every keypad key parses, the Enter layer and Windows line ends too; other shapes do not', () => {
  for (const k of ['kp:0', 'kp:1', 'kp:5', 'kp:9', 'kp:.', 'kp:/', 'kp:*', 'kp:-', 'kp:+', 'kp:enter']) expect(parseKeyLine(up(k), 3)).toEqual({ key: { key: k, down: false, mods: 0, timeMs: 3 } });
  expect(parseKeyLine(`${down('kp:4', 16 | 1)}\r`, 2)).toEqual({ key: { key: 'kp:4', down: true, mods: 17, timeMs: 2 } });
  expect(parseKeyLine('{"numLockOff":true,"later":1}', 0)).toEqual({ numLockOff: true });
  expect(parseKeyLine('{"ready":true,"numLockOff":false}\r', 0)).toEqual({ ready: true, numLockOff: false });
  for (const bad of [
    '', '   ', 'null', '[]', '7', '"kp:8"', '{}', '{"k":"kp:8","m":0,"d":true', '{"k":"kp:8","m":0}', '{"k":"kp:8","d":true}', '{"m":0,"d":true}',
    '{"k":"kp:8","m":-1,"d":true}', '{"k":"kp:8","m":1.5,"d":true}', '{"k":"kp:8","m":256,"d":true}', '{"k":"kp:8","m":"0","d":true}', '{"k":"kp:8","m":0,"d":1}',
    '{"k":"8","m":0,"d":true}', '{"k":"kp:10","m":0,"d":true}', '{"k":"Numpad8","m":0,"d":true}', '{"k":8,"m":0,"d":true}',
    '{"ready":true}', '{"ready":false,"numLockOff":true}', '{"ready":"yes","numLockOff":true}', '{"numLockOff":"no"}', '{"error":"unknown key zz"}',
  ]) expect(parseKeyLine(bad, 0)).toBeNull();
});

test('every macro key parses, as the hook names them (Task 1.8); other spellings and other F keys do not', () => {
  for (const k of MACRO_KEYS) expect(parseKeyLine(down(k, k === 'home' ? MOD_CTRL : 0), 6), k).toEqual({ key: { key: k, down: true, mods: k === 'home' ? MOD_CTRL : 0, timeMs: 6 } });
  for (const k of ['Home', 'HOME', 'F13', 'f1', 'f11', 'f25', 'f013', 'kp:home', 'kp:f13', 'end', 'Numpad7']) expect(parseKeyLine(down(k), 0), k).toBeNull();
});

test('the source is available from the ready line until its helper ends, and hears Num Lock before it becomes available', () => {
  const b = bench(); expect(b.source.available).toBe(false);
  b.source.start(); expect(b.kids).toHaveLength(1); expect(b.source.available).toBe(false);
  const order: string[] = []; b.source.onNumLock((off) => order.push(`numLockOff ${off}`)); b.source.onAvailable((a) => order.push(`available ${a}`));
  b.kid().line('{"ready":true,"numLockOff":false}');
  expect(order).toEqual(['numLockOff false', 'available true']); expect(b.source.available).toBe(true);
  b.kid().line('{"numLockOff":true}'); b.kid().line('{"numLockOff":false}');
  expect(b.numLocks).toEqual([false, true, false]);
  b.kid().exit(0);
  expect(b.source.available).toBe(false); expect(b.availability).toEqual([true, false]);
  b.source.start(); expect(b.kids).toHaveLength(1);
});

test('a helper that keeps ending is started again after 1, 2, 4, 8 and then 10 s; the wait is back to 1 s only after one stayed up for 30 s', () => {
  const b = bench(); b.source.start();
  const waits: number[] = [];
  for (let i = 0; i < 6; i++) { b.tick(500); b.kid().line(READY); b.kid().exit(1); waits.push(...b.restart()); }
  expect(waits).toEqual([1000, 2000, 4000, 8000, 10000, 10000]); expect(b.kids).toHaveLength(7);
  // Up for a moment under 30 s: the wait stays long.
  b.tick(29999); b.kid().exit(1); expect(b.restart()).toEqual([10000]);
  // Up for 30 s: back to the first wait, and doubling again from there.
  b.tick(30000); b.kid().exit(1); expect(b.restart()).toEqual([1000]);
  b.tick(10); b.kid().exit(null); expect(b.restart()).toEqual([2000]);
  expect(b.kids).toHaveLength(10);
});

test('a helper that cannot be started is tried again with the same growing wait, up to 10 s, and keys stay unavailable', () => {
  const b = bench(); b.fail(true); b.source.start();
  expect(b.kids).toHaveLength(0); expect(b.source.available).toBe(false);
  const waits: number[] = [];
  for (let i = 0; i < 6; i++) waits.push(...b.restart());
  expect(waits).toEqual([1000, 2000, 4000, 8000, 10000, 10000]);
  expect(b.source.available).toBe(false); expect(b.availability).toEqual([]);
  // Logged once, not at every try.
  expect(b.logs).toHaveLength(1); expect(b.logs[0]).toContain('spawn EPERM');
  b.fail(false); b.restart(); expect(b.kids).toHaveLength(1);
  b.kid().line(READY); expect(b.source.available).toBe(true);
});

test('an error line is logged once per message and changes nothing; lines that are not JSON or of no known shape are ignored', () => {
  const b = bench(); b.source.start(); b.kid().line(READY); b.kid().line(down('kp:9'));
  for (const l of ['{"error":"unknown key zz"}', 'garbage', '{"error":"unknown key zz"}', '{"what":1}', '', '{"k":"kp:9"}', '{"error":"SetWinEventHook failed"}', '{"error":7}']) b.kid().line(l);
  expect(b.logs.filter((m) => m.includes('unknown key zz'))).toHaveLength(1);
  expect(b.logs.filter((m) => m.includes('SetWinEventHook failed'))).toHaveLength(1);
  expect(b.logs).toHaveLength(2);
  expect(b.source.available).toBe(true); expect(b.availability).toEqual([true]); expect(b.numLocks).toEqual([true]); expect(b.timers).toEqual([]);
  // The key held before is still held, and comes up as usual.
  b.kid().line(up('kp:9'));
  expect(b.keys).toEqual([['kp:9', true, 0], ['kp:9', false, 0]]);
});

test('a key reported down twice counts once, a release of a key that is not down is dropped, and a release carries its press\'s modifiers', () => {
  const b = bench(); b.source.start(); b.kid().line(READY);
  b.kid().line(down('kp:9')); b.kid().line(down('kp:9')); b.kid().line(up('kp:8')); b.kid().line(up('kp:9')); b.kid().line(up('kp:9'));
  expect(b.keys).toEqual([['kp:9', true, 0], ['kp:9', false, 0]]);
  b.kid().line(down('kp:2', 1)); b.kid().line(down('kp:3', 16)); b.kid().exit(1);
  expect(b.keys.slice(2)).toEqual([['kp:2', true, 1], ['kp:3', true, 16], ['kp:2', false, 1], ['kp:3', false, 16]]);
});

test('the table is remembered before start, written once per change, and written to each new helper', () => {
  const b = bench(); const line = (on: boolean, m: number, nl: boolean) => `${JSON.stringify({ switchOn: on, entries: [{ k: 'kp:8', m, nl }] })}\n`;
  b.source.setTable([{ key: 'kp:8', mods: 0, numLockOff: true }], true);
  b.source.start(); expect(b.kid().written).toEqual([line(true, 0, true)]);
  b.source.setTable([{ key: 'kp:8', mods: 0, numLockOff: true }], true); expect(b.kid().written).toHaveLength(1);
  b.source.setTable([{ key: 'kp:8', mods: 1, numLockOff: false }], false); expect(b.kid().written).toEqual([line(true, 0, true), line(false, 1, false)]);
  b.kid().exit(1); b.source.setTable([{ key: 'kp:8', mods: 0, numLockOff: true }], true);
  b.restart(); expect(b.kid().written).toEqual([line(true, 0, true)]);
});

test('lines from a helper that has ended, and its end, are ignored', () => {
  const b = bench(); b.source.start(); const old = b.kid(); old.line(READY); old.exit(1); b.restart(); b.kid().line(READY);
  old.line(down('kp:9')); old.line('{"numLockOff":false}'); old.line('{"error":"late"}'); old.exit(1);
  expect(b.keys).toEqual([]); expect(b.numLocks).toEqual([true, true]); expect(b.logs.join('\n')).not.toContain('late');
  expect(b.source.available).toBe(true); expect(b.timers).toEqual([]);
});

test('stop closes the helper\'s input, reports a release for every key still held, and nothing is started after it', () => {
  const b = bench(); b.source.start(); b.kid().line(READY);
  b.kid().line(down('kp:9')); b.kid().line(down('kp:enter')); b.kid().line(down('kp:1', 16));
  b.source.stop();
  expect(b.kids[0]!.ended).toBe(true); expect(b.source.available).toBe(false); expect(b.availability).toEqual([true, false]);
  expect(b.keys.slice(3)).toEqual([['kp:9', false, 0], ['kp:enter', false, 0], ['kp:1', false, 16]]);
  // Its last lines, its end, a new table and start() again: nothing.
  b.kids[0]!.line(down('kp:2')); b.kids[0]!.exit(0); b.source.setTable([{ key: 'kp:8', mods: 0, numLockOff: true }], true); b.source.start(); b.source.stop();
  expect(b.restart()).toEqual([]); expect(b.kids).toHaveLength(1); expect(b.keys).toHaveLength(6); expect(b.kids[0]!.written).toEqual([]);
});

test('stop cancels a restart that is waiting', () => {
  const b = bench(); b.source.start(); b.kid().exit(1);
  expect(b.timers).toHaveLength(1);
  b.source.stop();
  expect(b.cleared).toEqual([b.timers[0]!.id]);
  // Even a timer that went off all the same starts nothing.
  b.restart(); expect(b.kids).toHaveLength(1);
});

/** A key service on a real bus and settings, fed by a source on fake helpers; it records what reaches the engine. */
function withService() {
  const settings = new SettingsStore(mkdtempSync(join(tmpdir(), 'minidj-hks-'))); settings.load();
  const bus = new Bus(settings); const log: string[] = [];
  bus.dispatchAction = (ev) => { log.push(`${ev.id}:${ev.phase}`); };
  bus.engineCommand = (c) => { log.push(`cmd:${c.cmd}`); };
  const b = bench(); const svc = new KeyService(b.source, bus, settings);
  return { ...b, bus, log, svc };
}

test('Num Lock coming on lets go of a held key at once, before its release comes', () => {
  const s = withService(); s.svc.start(); s.kid().line(READY);
  s.kid().line(down('kp:9')); expect(s.log).toEqual(['high_up:down']);
  s.kid().line('{"numLockOff":false}');
  expect(s.log).toEqual(['high_up:down', 'high_up:up', 'cmd:releaseAll']);
  expect(s.bus.appState.keypad).toEqual({ switchOn: true, numLockOff: false, armed: false, available: true });
  // The hook still sends the release when the key comes up: nothing more happens.
  s.kid().line(up('kp:9')); expect(s.log).toHaveLength(3);
});

test('a helper that ends lets go of everything at once, a keypad Enter it held is not taken for a tap, and the next helper brings the keys back', () => {
  const s = withService(); s.svc.start(); s.kid().line(READY);
  s.kid().line(down('kp:9')); s.kid().line(down('kp:enter'));
  s.kid().exit(1);
  expect(s.log).toEqual(['high_up:down', 'high_up:up', 'cmd:releaseAll']);
  expect(s.bus.appState.keypad.available).toBe(false);
  s.restart(); expect(JSON.parse(s.kid().written[0]!).entries).toContainEqual({ k: 'kp:9', m: 0, nl: true });
  s.kid().line(READY); expect(s.bus.appState.keypad.available).toBe(true);
  s.kid().line(down('kp:9')); expect(s.log.at(-1)).toBe('high_up:down');
});

test('stopping the key service ends the helper and lets go once; nothing restarts', () => {
  const s = withService(); s.svc.start(); s.kid().line(READY); s.kid().line(down('kp:9'));
  s.svc.stop();
  expect(s.kids[0]!.ended).toBe(true); expect(s.log).toEqual(['high_up:down', 'high_up:up', 'cmd:releaseAll']);
  s.kids[0]!.exit(0); expect(s.restart()).toEqual([]); expect(s.kids).toHaveLength(1);
});

test('assigned macro keys from the hook act whatever Num Lock says, and only with the keypad switch on', () => { // Global Constraints, R-p8
  const settings = new SettingsStore(mkdtempSync(join(tmpdir(), 'minidj-hks-'))); settings.load();
  settings.update((s) => { s.macroKeys = true; s.musicMacroKeys.home = 'clutch'; s.musicMacroKeys.f13 = 'high_up'; });
  const bus = new Bus(settings); const log: string[] = [];
  bus.dispatchAction = (ev) => { log.push(`${ev.id}:${ev.phase}`); }; bus.engineCommand = (c) => { log.push(`cmd:${c.cmd}`); };
  const b = bench(); new KeyService(b.source, bus, settings).start(); b.kid().line(READY);
  const config = JSON.parse(b.kid().written.at(-1)!) as { switchOn: boolean; entries: unknown[] };
  expect(config.switchOn).toBe(true); expect(config.entries.slice(-2)).toEqual([{ k: 'home', m: MOD_CTRL, nl: false }, { k: 'f13', m: 0, nl: false }]);
  b.kid().line('{"numLockOff":false}'); log.length = 0;
  b.kid().line(down('home', MOD_CTRL)); b.kid().line(up('home', MOD_CTRL)); b.kid().line(down('f13')); b.kid().line(up('f13'));
  expect(log).toEqual(['clutch:down', 'clutch:up', 'high_up:down', 'high_up:up']);
  bus.command({ cmd: 'setKeypadSwitch', on: false }); log.length = 0;
  expect(JSON.parse(b.kid().written.at(-1)!)).toMatchObject({ switchOn: false });
  b.kid().line(down('f13')); b.kid().line(up('f13')); b.kid().line(down('home', MOD_CTRL)); b.kid().line(up('home', MOD_CTRL));
  expect(log).toEqual([]);
});

// Against real processes: the spawner the app uses, a small stand-in, and the fake helper.

/** Polling limit for anything that depends on a real process: far above what it needs on a quiet machine. */
const PROCESS_WAIT = { timeout: 15000, interval: 50 };
const children: { kill(): void }[] = [];
afterEach(() => { for (const c of children.splice(0)) c.kill(); });
/** `spawner`, with every child kept for the clean-up and its exit codes recorded in `ends`. */
function tracked(spawner: Spawner) {
  const ends: (number | null)[] = [];
  const spawn: Spawner = (args) => { const c = spawner(args); children.push(c); c.onExit((code) => ends.push(code)); return c; };
  return { spawn, ends };
}

/** Whether `pid` is running; one that has ended but not been reaped yet is not (as in launch.ts). */
function running(pid: number): boolean {
  try {
    process.kill(pid, 0);
  } catch (e) {
    if ((e as NodeJS.ErrnoException).code !== 'EPERM') return false;
  }
  try {
    const stat = readFileSync(`/proc/${pid}/stat`, 'utf8');
    return stat.slice(stat.lastIndexOf(')') + 2, stat.lastIndexOf(')') + 3) !== 'Z';
  } catch {
    return true;
  }
}

test('the helper\'s output is read as lines whatever its pieces: a line in two writes, several in one, and Windows line ends', async () => {
  const chunks = ['{"ready":true,"numL', 'ockOff":true}\r\n{"k":"kp:9","m":0,"d":true}\r\n{"k":"kp:9","m":0,"d":false}\r\n{"k":"kp:8","m":0,', '"d":true}\n'];
  const file = join(mkdtempSync(join(tmpdir(), 'minidj-keys-')), 'keys.mjs');
  writeFileSync(file, `const chunks = ${JSON.stringify(chunks)};\nchunks.forEach((c, i) => setTimeout(() => process.stdout.write(c), i * 200));\nprocess.stdin.resume();\nprocess.stdin.on('end', () => process.exit(0));\n`);
  const t = tracked(makeSpawner(resolveHelper({ MINIDJ_HELPER: file }, '/res', '/app', process.platform)!));
  const source = new HelperKeySource(t.spawn, { log: () => {} });
  const seen: string[] = []; source.onKey((e) => seen.push(`${e.key} ${e.down}`));
  source.start();
  await vi.waitFor(() => expect(seen).toEqual(['kp:9 true', 'kp:9 false', 'kp:8 true']), PROCESS_WAIT);
  expect(source.available).toBe(true);
  // Closing its input ends it.
  source.stop();
  await vi.waitFor(() => expect(t.ends).toEqual([0]), PROCESS_WAIT);
  expect(seen).toEqual(['kp:9 true', 'kp:9 false', 'kp:8 true', 'kp:8 false']);
});

test('a helper that cannot be started (no such file) leaves keys unavailable and is tried again after the first wait', async () => {
  const waits: number[] = [];
  const setTimer = ((_fn: () => void, ms: number) => { waits.push(ms); return 0; }) as unknown as typeof setTimeout;
  const source = new HelperKeySource(makeSpawner({ command: '/nonexistent/minidj-helper.exe', prefix: [], env: {} }), { setTimer, log: () => {} });
  source.start();
  await vi.waitFor(() => expect(waits).toEqual([1000]), PROCESS_WAIT);
  expect(source.available).toBe(false);
  source.stop();
});

test('the fake helper\'s keys: the ready line, each configuration recorded, an unknown key answered with an error that changes nothing, its feed, and the end of its input', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'minidj-fake-keys-'));
  const state = join(dir, 'state.json'); const feed = join(dir, 'keys.txt');
  writeFileSync(state, JSON.stringify({ cable: 'off', sessions: [], calls: [], defaultIsCable: false })); writeFileSync(feed, '{"k":"kp:1","m":0,"d":true}\n');
  const helper = resolveHelper({ MINIDJ_HELPER: resolve('tests/support/fake-helper.mjs') }, '/res', '/app', process.platform)!;
  Object.assign(helper.env, { MINIDJ_FAKE_HELPER_STATE: state, MINIDJ_FAKE_KEYS: feed });
  const t = tracked(makeSpawner(helper));
  const logs: string[] = [];
  const source = new HelperKeySource(t.spawn, { log: (m) => logs.push(m) });
  const seen: string[] = []; source.onKey((e) => seen.push(`${e.key} ${e.down} ${e.mods}`));
  const numLocks: boolean[] = []; source.onNumLock((off) => numLocks.push(off));
  type State = { calls: string[][]; keyConfigs?: { switchOn: boolean; entries: { k: string; m: number; nl: boolean }[] }[]; keyPids?: number[] };
  const read = () => JSON.parse(readFileSync(state, 'utf8')) as State;
  const config = (k: string, on: boolean) => ({ switchOn: on, entries: [{ k, m: 0, nl: true }] });
  source.setTable([{ key: 'kp:9', mods: 0, numLockOff: true }], true);
  source.start();
  await vi.waitFor(() => expect(source.available).toBe(true), PROCESS_WAIT);
  expect(numLocks).toEqual([true]);
  await vi.waitFor(() => expect(read().keyConfigs).toEqual([config('kp:9', true)]), PROCESS_WAIT);
  expect(read().calls).toEqual([['keys']]); expect(read().keyPids).toHaveLength(1);
  // A key it does not know: an error line, and the configuration in force stays the last one recorded.
  source.setTable([{ key: 'kp:x' as KeyId, mods: 0, numLockOff: true }], true);
  await vi.waitFor(() => expect(logs.join('\n')).toContain('unknown key kp:x'), PROCESS_WAIT);
  expect(read().keyConfigs).toEqual([config('kp:9', true)]);
  source.setTable([{ key: 'kp:8', mods: 0, numLockOff: true }], false);
  await vi.waitFor(() => expect(read().keyConfigs).toEqual([config('kp:9', true), config('kp:8', false)]), PROCESS_WAIT);
  // What was in the feed before it started is not sent; what is appended comes out as it is.
  appendFileSync(feed, '{"k":"kp:9","m":1,"d":true}\n{"numLockOff":false}\n{"k":"kp:9",');
  appendFileSync(feed, '"m":1,"d":false}\r\n');
  await vi.waitFor(() => expect(seen).toEqual(['kp:9 true 1', 'kp:9 false 1']), PROCESS_WAIT);
  expect(numLocks).toEqual([true, false]);
  // Stopping closes its input, and it ends by itself, without being killed.
  const pid = read().keyPids![0]!; expect(running(pid)).toBe(true);
  source.stop();
  await vi.waitFor(() => expect(t.ends).toEqual([0]), PROCESS_WAIT);
  await vi.waitFor(() => expect(running(pid)).toBe(false), PROCESS_WAIT);
  expect(read().calls).toEqual([['keys']]);
});

test('the fake helper\'s keys takes a table of every macro key, as the real one does (Task 1.8)', async () => {
  const state = join(mkdtempSync(join(tmpdir(), 'minidj-fake-keys-')), 'state.json');
  writeFileSync(state, JSON.stringify({ cable: 'off', sessions: [], calls: [], defaultIsCable: false }));
  const helper = resolveHelper({ MINIDJ_HELPER: resolve('tests/support/fake-helper.mjs') }, '/res', '/app', process.platform)!;
  Object.assign(helper.env, { MINIDJ_FAKE_HELPER_STATE: state });
  const t = tracked(makeSpawner(helper)); const logs: string[] = [];
  const source = new HelperKeySource(t.spawn, { log: (m) => logs.push(m) });
  const entries = MACRO_KEYS.map((key) => ({ key, mods: key === 'home' ? MOD_CTRL : 0, numLockOff: false }));
  source.setTable(entries, true); source.start();
  const configs = () => (JSON.parse(readFileSync(state, 'utf8')) as { keyConfigs?: unknown[] }).keyConfigs;
  await vi.waitFor(() => expect(configs()).toEqual([{ switchOn: true, entries: entries.map((e) => ({ k: e.key, m: e.mods, nl: false })) }]), PROCESS_WAIT);
  source.stop();
  await vi.waitFor(() => expect(t.ends).toEqual([0]), PROCESS_WAIT);
  expect(logs).toEqual([]);
});

test('the letter preset goes to the helper only while it is on, and the armed state comes back', () => {
  const r = rig(); const s = new HelperKeySource(r.spawn, { setTimer: r.setTimer }); const armed: boolean[] = []; s.onLettersArmed((a) => armed.push(a)); s.start();
  s.setTable([{ key: 'kp:8', mods: 0, numLockOff: true }], true, false); expect(JSON.parse(r.kids[0]!.written[0]!)).toEqual({ switchOn: true, entries: [{ k: 'kp:8', m: 0, nl: true }] });
  s.setTable([{ key: 'kp:8', mods: 0, numLockOff: true }], true, true); expect(JSON.parse(r.kids[0]!.written[1]!)).toEqual({ switchOn: true, entries: [{ k: 'kp:8', m: 0, nl: true }], letters: true });
  r.kids[0]!.line('{"ready":true,"numLockOff":true}'); r.kids[0]!.line('{"lettersArmed":true}'); r.kids[0]!.exit(1); expect(armed).toEqual([true, false]);
});

// Beyond the brief: the letter keys' lines, the order of what a helper that ends while armed says, a letter
// chord through the key service, and the fake helper's record of the preset.

test('the letter keys being armed or disarmed parses, and a letter chord is a key like any other; other values do not parse', () => {
  expect(parseKeyLine('{"lettersArmed":true}', 0)).toEqual({ lettersArmed: true }); expect(parseKeyLine('{"lettersArmed":false}\r', 0)).toEqual({ lettersArmed: false });
  expect(parseKeyLine(down('kp:9', MOD_LETTER), 4)).toEqual({ key: { key: 'kp:9', down: true, mods: 64, timeMs: 4 } });
  for (const bad of ['{"lettersArmed":"yes"}', '{"lettersArmed":1}', '{"lettersArmed":null}']) expect(parseKeyLine(bad, 0), bad).toBeNull();
});

test('the armed state is passed on when it changes; a helper that ends or is stopped while armed says it is unavailable, then disarmed, then lets go of its keys', () => {
  const b = bench(); const order: string[] = [];
  b.source.onAvailable((a) => order.push(`available ${a}`)); b.source.onLettersArmed((a) => order.push(`armed ${a}`)); b.source.onKey((e) => order.push(`${e.key} ${e.down} ${e.mods}`));
  b.source.start(); b.kid().line(READY);
  for (const l of ['{"lettersArmed":false}', '{"lettersArmed":true}', '{"lettersArmed":true}', down('kp:9', MOD_LETTER)]) b.kid().line(l);
  b.kid().exit(1);
  expect(order).toEqual(['available true', 'armed true', 'kp:9 true 64', 'available false', 'armed false', 'kp:9 false 64']);
  // A helper that ends disarmed says nothing of the letters; a stopped one that was armed says so as it goes.
  b.restart(); b.kid().line(READY); b.kid().exit(1); expect(order.slice(6)).toEqual(['available true', 'available false']);
  b.restart(); b.kid().line(READY); b.kid().line('{"lettersArmed":true}'); b.source.stop();
  expect(order.slice(8)).toEqual(['available true', 'armed true', 'available false', 'armed false']);
});

test('through the hook, an armed letter chord acts with Num Lock on, and a helper that ends lets go of it once and the letters are no longer armed', () => {
  const s = withService(); s.svc.start(); s.kid().line(READY);
  s.bus.command({ cmd: 'patchSettings', patch: { letterKeys: true } }); expect(JSON.parse(s.kid().written.at(-1)!)).toMatchObject({ switchOn: true, letters: true });
  s.kid().line('{"numLockOff":false}'); s.kid().line('{"lettersArmed":true}'); s.log.length = 0;
  expect(s.bus.appState.keypad).toMatchObject({ numLockOff: false, armed: false, lettersArmed: true });
  s.kid().line(down('kp:9', MOD_LETTER)); expect(s.log).toEqual(['high_up:down']);
  s.kid().exit(1);
  expect(s.log).toEqual(['high_up:down', 'high_up:up']); expect('lettersArmed' in s.bus.appState.keypad).toBe(false);
});

test('the fake helper\'s keys records the letter preset when the line has it, and refuses a preset that is not true or false', async () => {
  const state = join(mkdtempSync(join(tmpdir(), 'minidj-fake-keys-')), 'state.json');
  writeFileSync(state, JSON.stringify({ cable: 'off', sessions: [], calls: [], defaultIsCable: false }));
  const helper = resolveHelper({ MINIDJ_HELPER: resolve('tests/support/fake-helper.mjs') }, '/res', '/app', process.platform)!;
  Object.assign(helper.env, { MINIDJ_FAKE_HELPER_STATE: state });
  const t = tracked(makeSpawner(helper)); const logs: string[] = [];
  const source = new HelperKeySource(t.spawn, { log: (m) => logs.push(m) });
  const configs = () => (JSON.parse(readFileSync(state, 'utf8')) as { keyConfigs?: unknown[] }).keyConfigs;
  const entries = [{ k: 'kp:9', m: 0, nl: true }];
  source.setTable([{ key: 'kp:9', mods: 0, numLockOff: true }], true, true); source.start();
  await vi.waitFor(() => expect(configs()).toEqual([{ switchOn: true, entries, letters: true }]), PROCESS_WAIT);
  source.setTable([{ key: 'kp:9', mods: 0, numLockOff: true }], true, false);
  await vi.waitFor(() => expect(configs()).toEqual([{ switchOn: true, entries, letters: true }, { switchOn: true, entries }]), PROCESS_WAIT);
  // A line the app never sends: an error, and the configuration in force stays the last one recorded.
  (children.at(-1) as unknown as ChildLike).stdin.write('{"switchOn":true,"entries":[],"letters":"yes"}\n');
  await vi.waitFor(() => expect(logs.join('\n')).toContain('letters: expected a boolean'), PROCESS_WAIT);
  expect(configs()).toHaveLength(2);
  source.stop();
  await vi.waitFor(() => expect(t.ends).toEqual([0]), PROCESS_WAIT);
});
