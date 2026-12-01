import { afterEach, beforeEach, expect, test, vi } from 'vitest';
import { AudioClock, GuardClient, beatHealthy, type GuardDeps } from '../../../src/main/helper/guardClient';
// The client logs what goes wrong to the console by default; these tests cause that on purpose.
beforeEach(() => { vi.spyOn(console, 'warn').mockImplementation(() => {}); });
afterEach(() => { vi.restoreAllMocks(); });
const rig = () => { const r = { launches: [] as string[][], beats: [] as string[], alive: true, fail: false, deps: null as unknown as GuardDeps }; r.deps = { launch: async (args) => { r.launches.push(args); return r.fail ? null : { pid: 500 + r.launches.length }; }, writeBeat: (t) => { r.beats.push(t); }, isAlive: () => r.alive }; return r; };
test('it launches the guard and beats ok or bad with a rising counter', async () => { const r = rig(); let healthy = true; const g = new GuardClient(r.deps, { pid: 77, beatFile: '/u/guard.beat', healthy: () => healthy }); await g.start(); expect(r.launches).toEqual([['guard', 'watch', '--parent', '77', '--beat-file', '/u/guard.beat', '--timeout-ms', '3000']]); expect(r.beats).toEqual(['bad 0']); await g.beat(); healthy = false; await g.beat(); expect(r.beats).toEqual(['bad 0', 'ok 1', 'bad 2']); });
test('a guard that has gone is launched again once things are healthy', async () => { const r = rig(); let healthy = false; const g = new GuardClient(r.deps, { pid: 1, beatFile: 'f', healthy: () => healthy }); await g.start(); r.alive = false; for (let i = 0; i < 20; i++) await g.beat(); expect(g.launches).toBe(1); healthy = true; for (let i = 0; i < 10; i++) await g.beat(); expect(g.launches).toBe(2); });
test('a failed launch is tried again at the next check', async () => { const r = rig(); r.fail = true; const g = new GuardClient(r.deps, { pid: 1, beatFile: 'f', healthy: () => true }); await g.start(); r.fail = false; for (let i = 0; i < 10; i++) await g.beat(); expect(r.launches).toHaveLength(2); });
test('stop writes stop and then stays quiet', async () => { const r = rig(); const g = new GuardClient(r.deps, { pid: 1, beatFile: 'f', healthy: () => true }); await g.start(); g.stop(); await g.beat(); await g.beat(); expect(r.beats).toEqual(['bad 0', 'stop']); });

// Beyond the brief: what a beat means, and nothing the guard client does may disturb the app.

test('the beat is bad only while the cable may be on and audio has not flowed for more than four seconds', () => {
  for (const cable of ['off', 'absent', 'unavailable'] as const) {
    expect(beatHealthy(cable, 0)).toBe(true);
    expect(beatHealthy(cable, 60000)).toBe(true);
  }
  expect(beatHealthy('on', 0)).toBe(true);
  expect(beatHealthy('on', 3999)).toBe(true);
  expect(beatHealthy('on', 4000)).toBe(true);
  expect(beatHealthy('on', 4001)).toBe(false);
  expect(beatHealthy('on', 60000)).toBe(false);
});

test('audio that has never flowed counts from the start, and flowing audio resets the count', () => {
  let t = 1000; const c = new AudioClock(() => t);
  t = 3000; expect(c.sinceAudioMs()).toBe(2000);
  c.onEngine(true); t = 3500; expect(c.sinceAudioMs()).toBe(500);
  c.onEngine(false); t = 9000; expect(c.sinceAudioMs()).toBe(6000);
  c.onEngine(true); expect(c.sinceAudioMs()).toBe(0);
});

test('a launch that never finishes does not hold back the beats, and no second launch starts meanwhile', async () => {
  const beats: string[] = []; let launches = 0;
  const g = new GuardClient({ launch: () => { launches++; return new Promise(() => {}); }, writeBeat: (t) => { beats.push(t); }, isAlive: () => false }, { pid: 1, beatFile: 'f', healthy: () => true, log: () => {} });
  void g.start();
  for (let i = 0; i < 25; i++) await g.beat();
  expect(beats).toHaveLength(26); expect(beats.at(-1)).toBe('ok 25'); expect(launches).toBe(1);
});

test('a beat that cannot be written does not throw, is "no guard", and recovers when writing works again', async () => {
  const r = rig(); let broken = false; const log: string[] = []; const changes: boolean[] = [];
  const g = new GuardClient({ ...r.deps, writeBeat: (t) => { if (broken) throw new Error('disk full'); r.beats.push(t); } }, { pid: 1, beatFile: 'f', healthy: () => true, log: (m) => { log.push(m); }, onGuarded: (v) => { changes.push(v); } });
  await g.start(); expect(g.guarded).toBe(true);
  broken = true; await g.beat(); await g.beat(); await g.beat();
  expect(g.guarded).toBe(false); expect(log.filter((l) => l.includes('disk full'))).toHaveLength(1);
  broken = false; await g.beat();
  expect(g.guarded).toBe(true); expect(r.beats.at(-1)).toBe('ok 4');
  expect(changes).toEqual([true, false, true]);
});

test('a single beat that cannot be written is logged and otherwise ignored; two in a row are "no guard"', async () => {
  const r = rig(); let failNext = 0; const log: string[] = []; const changes: boolean[] = [];
  const g = new GuardClient({ ...r.deps, writeBeat: (t) => { if (failNext > 0) { failNext--; throw new Error('sharing violation'); } r.beats.push(t); } }, { pid: 1, beatFile: 'f', healthy: () => true, log: (m) => { log.push(m); }, onGuarded: (v) => { changes.push(v); } });
  await g.start();
  // One failure, between good writes, now and again: never "no guard".
  for (let i = 0; i < 3; i++) { failNext = 1; await g.beat(); expect(g.guarded).toBe(true); await g.beat(); expect(g.guarded).toBe(true); }
  expect(changes).toEqual([true]); expect(log.filter((l) => l.includes('sharing violation'))).toHaveLength(1);
  // Two in a row (about a second of failing writes): "no guard", cleared by the next good write.
  failNext = 2; await g.beat(); expect(g.guarded).toBe(true); await g.beat(); expect(g.guarded).toBe(false);
  await g.beat(); expect(g.guarded).toBe(true);
  expect(changes).toEqual([true, false, true]);
});

test('a beat file that cannot be written from the start is "no guard" by the second beat, though the guard launched', async () => {
  const r = rig(); const g = new GuardClient({ ...r.deps, writeBeat: () => { throw new Error('denied'); } }, { pid: 1, beatFile: 'f', healthy: () => true, log: () => {} });
  await g.start(); expect(r.launches).toHaveLength(1); expect(g.guarded).toBe(true);
  await g.beat(); expect(g.guarded).toBe(false);
});

test('a failed or throwing launch is "no guard" until a later launch succeeds', async () => {
  const r = rig(); let mode: 'throw' | 'null' | 'ok' = 'throw'; const log: string[] = [];
  const g = new GuardClient({ ...r.deps, launch: async (args) => { r.launches.push(args); if (mode === 'throw') throw new Error('helper broke'); return mode === 'null' ? null : { pid: 9 }; } }, { pid: 1, beatFile: 'f', healthy: () => true, log: (m) => { log.push(m); } });
  await g.start(); expect(g.guarded).toBe(false); expect(log.some((l) => l.includes('helper broke'))).toBe(true);
  mode = 'null'; for (let i = 0; i < 10; i++) await g.beat(); expect(r.launches).toHaveLength(2); expect(g.guarded).toBe(false);
  mode = 'ok'; for (let i = 0; i < 9; i++) await g.beat(); expect(g.guarded).toBe(false);
  await g.beat(); expect(r.launches).toHaveLength(3); expect(g.guarded).toBe(true);
});

test('a guard found gone is reported, and stays guarded while it is launched again', async () => {
  const r = rig(); let gone = 0; const states: boolean[] = [];
  const g = new GuardClient(r.deps, { pid: 1, beatFile: 'f', healthy: () => true, onGone: () => { gone++; }, onGuarded: (v) => { states.push(v); } });
  await g.start(); for (let i = 0; i < 10; i++) await g.beat(); expect(gone).toBe(0);
  r.alive = false; for (let i = 0; i < 10; i++) await g.beat();
  expect(gone).toBe(1); expect(r.launches).toHaveLength(2); expect(g.guarded).toBe(true); expect(states).toEqual([true]);
});

test('a guard found gone while things are unhealthy is "no guard" until it is launched again', async () => {
  const r = rig(); let healthy = false;
  const g = new GuardClient(r.deps, { pid: 1, beatFile: 'f', healthy: () => healthy });
  await g.start(); r.alive = false; for (let i = 0; i < 10; i++) await g.beat();
  expect(g.guarded).toBe(false); expect(r.launches).toHaveLength(1);
  r.alive = true; healthy = true; for (let i = 0; i < 10; i++) await g.beat();
  expect(g.guarded).toBe(true); expect(r.launches).toHaveLength(2);
});

test('after stop nothing is launched or written, even by a launch still in progress', async () => {
  const r = rig(); let finish!: (v: { pid: number } | null) => void; r.fail = true;
  const g = new GuardClient({ ...r.deps, launch: (args) => { r.launches.push(args); return r.launches.length === 1 ? Promise.resolve(null) : new Promise((res) => { finish = res; }); } }, { pid: 1, beatFile: 'f', healthy: () => true });
  await g.start(); for (let i = 0; i < 10; i++) void g.beat();
  expect(r.launches).toHaveLength(2);
  g.stop(); finish({ pid: 3 }); await new Promise((res) => setTimeout(res, 0));
  for (let i = 0; i < 30; i++) await g.beat();
  expect(r.launches).toHaveLength(2); expect(r.beats.at(-1)).toBe('stop'); expect(r.beats.filter((b) => b === 'stop')).toHaveLength(1);
  g.stop(); expect(r.beats.filter((b) => b === 'stop')).toHaveLength(1);
});

test('nothing throws: not a beat that cannot be written, not a stop that cannot be written, not an isAlive that throws', async () => {
  const g = new GuardClient({ launch: async () => ({ pid: 1 }), writeBeat: () => { throw new Error('no'); }, isAlive: () => { throw new Error('ps broke'); } }, { pid: 1, beatFile: 'f', healthy: () => { throw new Error('healthy broke'); }, log: () => {} });
  await expect(g.start()).resolves.toBeUndefined();
  for (let i = 0; i < 20; i++) await expect(g.beat()).resolves.toBeUndefined();
  expect(() => g.stop()).not.toThrow();
});

// R-u12: a beat more than GUARD_TIMEOUT_MS after the last one (MiniDJ was frozen, or the PC slept) looks after the guard at once.
test('a beat more than three seconds after the last one looks after the guard at once', async () => {
  const r = rig(); let t = 0; let gone = 0;
  const g = new GuardClient(r.deps, { pid: 1, beatFile: 'f', healthy: () => true, now: () => t, onGone: () => { gone++; } });
  await g.start(); t = 500; await g.beat();
  r.alive = false;
  t = 3500; await g.beat();
  expect([gone, r.launches.length]).toEqual([0, 1]);
  t = 6501; await g.beat();
  expect([gone, r.launches.length]).toEqual([1, 2]); expect(g.guarded).toBe(true);
});

test('after a sleep the late beat finds the guard alive and changes nothing', async () => {
  const r = rig(); let t = 0; let gone = 0; const states: boolean[] = [];
  const g = new GuardClient(r.deps, { pid: 1, beatFile: 'f', healthy: () => true, now: () => t, onGone: () => { gone++; }, onGuarded: (v) => { states.push(v); } });
  await g.start(); t = 500; await g.beat(); t = 3_600_500; await g.beat();
  expect([gone, r.launches.length]).toEqual([0, 1]); expect(states).toEqual([true]); expect(r.beats).toEqual(['bad 0', 'ok 1', 'ok 2']);
});

test('a late beat while things are unhealthy finds the guard gone, and the new one waits for health', async () => {
  const r = rig(); let t = 0; let healthy = true;
  const g = new GuardClient(r.deps, { pid: 1, beatFile: 'f', healthy: () => healthy, now: () => t });
  await g.start(); t = 500; await g.beat();
  r.alive = false; healthy = false; t = 20500; await g.beat();
  expect(g.guarded).toBe(false); expect(r.launches).toHaveLength(1);
  healthy = true; for (let i = 0; i < 8; i++) { t += 500; await g.beat(); }
  expect(r.launches).toHaveLength(2); expect(g.guarded).toBe(true);
});

// Beyond the brief: a late beat is late against the beat before it, never against the start or the clock's zero.
test('the first beat is never late, however long after the start it runs and whatever the clock reads', async () => {
  const r = rig(); let t = 1_000_000; let gone = 0;
  const g = new GuardClient(r.deps, { pid: 1, beatFile: 'f', healthy: () => true, now: () => t, onGone: () => { gone++; } });
  await g.start(); r.alive = false; t += 10_000; await g.beat();
  expect([gone, r.launches.length]).toEqual([0, 1]);
});

test('a clock that throws is logged once and the beats go on, the guard looked after every tenth beat as before', async () => {
  const r = rig(); let gone = 0; const log: string[] = [];
  const g = new GuardClient(r.deps, { pid: 1, beatFile: 'f', healthy: () => true, now: () => { throw new Error('clock broke'); }, log: (m) => { log.push(m); }, onGone: () => { gone++; } });
  await g.start(); r.alive = false;
  for (let i = 0; i < 9; i++) await expect(g.beat()).resolves.toBeUndefined();
  expect([gone, r.launches.length]).toEqual([0, 1]);
  await g.beat();
  expect([gone, r.launches.length]).toEqual([1, 2]); expect(r.beats.at(-1)).toBe('ok 10');
  expect(log.filter((l) => l.includes('clock broke'))).toHaveLength(1);
});

// Beyond the brief: the client's deps against the fake helper's guard, which behaves like the real one.

import { spawn } from 'node:child_process';
import { existsSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { helperGuardDeps, processAlive } from '../../../src/main/helper/guardClient';
import { resolveHelper } from '../../../src/main/helper/helperPath';

const started: number[] = [];
afterEach(() => { for (const pid of started.splice(0)) if (processAlive(pid)) process.kill(pid, 'SIGKILL'); });

function fakeGuard(state: Record<string, unknown> = {}) {
  const dir = mkdtempSync(join(tmpdir(), 'minidj-guard-'));
  const file = join(dir, 'state.json'); const beatFile = join(dir, 'guard.beat');
  writeFileSync(file, JSON.stringify({ cable: 'on', sessions: [], calls: [], defaultIsCable: false, ...state }));
  const helper = resolveHelper({ MINIDJ_HELPER: resolve('tests/support/fake-helper.mjs') }, '/res', '/app', process.platform)!;
  helper.env.MINIDJ_FAKE_HELPER_STATE = file;
  const deps = helperGuardDeps(helper, beatFile);
  const read = () => JSON.parse(readFileSync(file, 'utf8')) as { cable: string; calls: string[][]; guards?: number[]; guardEnds?: string[] };
  const launch = async (parent: number, timeoutMs = 3000) => { const r = await deps.launch(['guard', 'watch', '--parent', String(parent), '--beat-file', beatFile, '--timeout-ms', String(timeoutMs)]); if (r) started.push(r.pid); return r; };
  return { deps, beatFile, read, launch };
}

/** Whether `pid` is running; one that has ended but not been reaped yet is not (as in launch.ts). */
function running(pid: number): boolean {
  if (!processAlive(pid)) return false;
  try {
    const stat = readFileSync(`/proc/${pid}/stat`, 'utf8');
    return stat.slice(stat.lastIndexOf(')') + 2, stat.lastIndexOf(')') + 3) !== 'Z';
  } catch {
    return true;
  }
}

/** Polling limit for anything that depends on a real process: far above what it needs on a quiet machine. */
const PROCESS_WAIT = { timeout: 15000, interval: 50 };

test('the fake guard starts a watching copy, keeps quiet while fresh ok beats come, and stands down at stop', async () => {
  const f = fakeGuard(); f.deps.writeBeat('bad 0');
  // The production timeout, with a beat every 100 ms: only a stall of nearly three seconds could make it act.
  const r = await f.launch(process.pid, 3000); expect(r).toEqual({ pid: expect.any(Number) });
  let n = 0; const beating = setInterval(() => f.deps.writeBeat(`ok ${++n}`), 100);
  try {
    await vi.waitFor(() => expect(f.read().guards).toEqual([r!.pid]), PROCESS_WAIT);
    const until = n + 20; await vi.waitFor(() => expect(n).toBeGreaterThanOrEqual(until), PROCESS_WAIT);
    expect(running(r!.pid)).toBe(true); expect(f.read().cable).toBe('on');
  } finally {
    clearInterval(beating);
  }
  f.deps.writeBeat('stop');
  await vi.waitFor(() => expect(running(r!.pid)).toBe(false), PROCESS_WAIT);
  expect(f.read()).toMatchObject({ cable: 'on', guardEnds: ['stopped'] }); expect(existsSync(`${f.beatFile}.log`)).toBe(false);
  expect(f.read().calls.map((c) => c.at(-1))).toEqual(['3000', '--foreground']);
});

test('the fake guard switches the cable off at once when its parent is gone, logs it and exits', async () => {
  const f = fakeGuard(); f.deps.writeBeat('bad 0');
  const parent = spawn(process.execPath, ['-e', 'setTimeout(() => {}, 60000)'], { stdio: 'ignore' });
  // A timeout far beyond the test, so that only the parent can make it act.
  const r = await f.launch(parent.pid!, 600000);
  await vi.waitFor(() => expect(f.read().guards).toEqual([r!.pid]), PROCESS_WAIT);
  expect(f.read().cable).toBe('on');
  const killedAt = Date.now(); parent.kill('SIGKILL');
  await vi.waitFor(() => expect(f.read().cable).toBe('off'), PROCESS_WAIT);
  // Well inside the five seconds a routed app may be silent.
  expect(Date.now() - killedAt).toBeLessThan(4000);
  await vi.waitFor(() => expect(running(r!.pid)).toBe(false), PROCESS_WAIT);
  expect(f.read().guardEnds).toEqual(['parent']);
  expect(readFileSync(`${f.beatFile}.log`, 'utf8')).toContain('"reason":"parent"');
});

test('the fake guard acts on an ok that does not change: only a changed ok is news', async () => {
  const f = fakeGuard(); f.deps.writeBeat('ok 1');
  // `ok 1` stays as it is for the whole wait; the copy reads it every 100 ms. The timeout counts
  // from the copy's own start, which is after this launch began.
  const r = await f.launch(process.pid, 4000);
  expect(f.read().cable).toBe('on');
  await vi.waitFor(() => expect(f.read().cable).toBe('off'), PROCESS_WAIT);
  expect(readFileSync(f.beatFile, 'utf8')).toBe('ok 1');
  await vi.waitFor(() => expect(running(r!.pid)).toBe(false), PROCESS_WAIT);
  expect(f.read().guardEnds).toEqual(['heartbeat']);
  expect(readFileSync(`${f.beatFile}.log`, 'utf8')).toContain('"reason":"heartbeat"');
});

test('the fake guard acts on bad beats: bad is no news, however often it changes', async () => {
  const f = fakeGuard(); f.deps.writeBeat('bad 0');
  const r = await f.launch(process.pid, 4000);
  expect(f.read().cable).toBe('on');
  let n = 0; const beating = setInterval(() => f.deps.writeBeat(`bad ${++n}`), 100);
  try {
    await vi.waitFor(() => expect(f.read().cable).toBe('off'), PROCESS_WAIT);
  } finally {
    clearInterval(beating);
  }
  await vi.waitFor(() => expect(running(r!.pid)).toBe(false), PROCESS_WAIT);
  expect(f.read().guardEnds).toEqual(['heartbeat']);
  expect(readFileSync(`${f.beatFile}.log`, 'utf8')).toContain('"reason":"heartbeat"');
});

test('a guard launch that fails is an error with the helper\'s message', async () => {
  const f = fakeGuard({ guardFails: true });
  await expect(f.launch(process.pid)).rejects.toThrow(/guard watch failed \(exit 1\): CreateProcessW/);
  expect(f.read().guards).toBeUndefined();
});
