import { expect, test, vi } from 'vitest';
import { EventEmitter } from 'node:events';
import type { RoutingState } from '../../../src/shared/state';
import { beatHealthy } from '../../../src/main/helper/guardClient';
import { AWAKE_BY_FLOW_MS, giveBackForQuit, RELEASE_AFTER_MS, REPORT_GAP_MS, WAKE_RETRY_MS, WAKE_WINDOW_MS } from '../../../src/main/routing';
import { attachRouting, RoutingManager } from '../../../src/main/routing'; import type { AudioCtl, SessionInfo } from '../../../src/main/helper/audioCtl'; import type { EngineState } from '../../../src/shared/state';
/**
 * The sound controls, behaving as Windows does. `defaultIsCable`: the cable is the default playback
 * device Windows remembers. A switched-off cable is never a default; switching it on makes it the
 * default again. `fallback`: the other playback device, or null when there is none (a cable that is on
 * is then the default). `calls` lists what changes the machine, `order` every call, each in turn.
 */
class Fake implements AudioCtl { available = true; cable: 'on' | 'off' | 'absent' = 'off'; sessionsNow: SessionInfo[] = []; calls: string[] = []; order: string[] = []; defaultIsCable = false; fallback: string | null = 'Speakers'; follow = true;
  status = () => ({ present: this.cable !== 'absent', renderId: this.cable === 'absent' ? null : 'cable', renderState: this.cable === 'on' ? 'active' : 'disabled', captureState: this.cable === 'on' ? 'active' : 'disabled' });
  /** The default playback device now, as Windows would report it. */
  defaultDevice(): 'cable' | 'speakers' | null { return this.cable === 'on' && (this.defaultIsCable || this.fallback === null) ? 'cable' : this.fallback === null ? null : 'speakers'; }
  async cableStatus() { this.order.push('status'); return this.status(); } async cableOn() { this.calls.push('on'); this.order.push('on'); this.cable = 'on'; return this.status(); } async cableOff() { this.calls.push('off'); this.order.push('off'); if (this.cable !== 'absent') this.cable = 'off'; return this.status(); } async cableVolumeFull() { this.calls.push('full'); this.order.push('full'); }
  // As `audio defaults avoid-cable`: a default that is the cable moves to the fallback; the fallback is reported whether or not anything changed.
  async avoidCableDefaults() { this.order.push('avoid'); if (this.defaultDevice() === 'cable' && this.fallback !== null) { this.defaultIsCable = false; return { changed: ['render.console', 'render.multimedia', 'render.communications'], fallback: this.fallback }; } return { changed: [], fallback: this.fallback }; }
  async sessions() { this.order.push('sessions'); return this.sessionsNow; } async routeSet(pid: number) { this.calls.push(`set ${pid}`); this.order.push(`set ${pid}`); if (this.follow) for (const s of this.sessionsNow) if (s.pid === pid) { s.deviceId = 'cable'; s.device = 'CABLE Input'; } return [pid]; } async routeClear(pid: number) { this.calls.push(`clear ${pid}`); this.order.push(`clear ${pid}`); return [pid]; } }
const eng = (audioFlowing: boolean, status: EngineState['input']['status'] = 'ok'): EngineState => ({ seq: 0, audioFlowing, input: { status, label: 'CABLE Output', fillMs: 80, underruns: 0 }, music: { gainDb: 0, muted: false, clutched: false, fadedOut: false, eqLowDb: 0, eqMidDb: 0, eqHighDb: 0, filterPos: 0, filterOn: true, peakDb: [-20, -20] } });
const spotify = (): SessionInfo => ({ pid: 10, exe: 'Spotify.exe', device: 'Speakers', deviceId: 'spk', active: true });
const make = (f: Fake, apps = ['spotify.exe']) => { let t = 0; const m = new RoutingManager(f, { routedApps: () => apps, enabled: () => true, now: () => t }); return { m, at: async (ms: number, e?: EngineState) => { t = ms; if (e) m.onEngine(e); await m.tick(); } }; };
test('start switches the cable on and routes the chosen apps', async () => { const f = new Fake(); f.sessionsNow = [spotify(), { ...spotify(), pid: 11, exe: 'chrome.exe' }]; const { m, at } = make(f); await m.start(); await at(0, eng(true)); await at(2000, eng(true)); expect(f.calls).toEqual(['clear 10', 'on', 'full', 'set 10']); expect(m.state).toMatchObject({ cable: 'on', holding: true, apps: ['Spotify.exe'], problem: null }); });
test('an app that starts later is routed on the next poll', async () => { const f = new Fake(); const { m, at } = make(f); await m.start(); await at(2000, eng(true)); f.sessionsNow = [spotify()]; await at(4000, eng(true)); expect(f.calls).toContain('set 10'); });
test('it lets go when the engine stops and takes hold again when it recovers', async () => { const f = new Fake(); const { m, at } = make(f); await m.start(); await at(0, eng(true)); await at(1000, eng(false)); await at(3900, eng(false)); expect(m.state.holding).toBe(true); await at(4100, eng(false)); expect(f.cable).toBe('off'); expect(m.state.holding).toBe(false); await at(5000, eng(true)); await at(5900, eng(true)); expect(m.state.holding).toBe(false); await at(6100, eng(true)); expect(f.cable).toBe('on'); expect(m.state.holding).toBe(true); });
test('a missing input for five seconds lets go, then retries every thirty', async () => { const f = new Fake(); const { m, at } = make(f); await m.start(); await at(0, eng(true, 'missing')); await at(4900, eng(true, 'missing')); expect(m.state.holding).toBe(true); await at(5100, eng(true, 'missing')); expect(f.cable).toBe('off'); await at(35000, eng(true, 'missing')); expect(f.cable).toBe('off'); await at(35200, eng(true, 'missing')); expect(f.cable).toBe('on'); });
test('a paused app is not a reason to let go', async () => { const f = new Fake(); const { m, at } = make(f); await m.start(); for (let t = 0; t <= 60000; t += 500) await at(t, eng(true, 'silent')); expect(m.state.holding).toBe(true); });
test('an app that will not follow is reported', async () => { const f = new Fake(); f.follow = false; f.sessionsNow = [spotify()]; const { m, at } = make(f); await m.start(); await at(2000, eng(true)); expect(m.state.problem).toBeNull(); for (let t = 2500; t <= 8500; t += 500) await at(t, eng(true)); expect(m.state.problem).toBe('not-following'); f.sessionsNow[0]!.deviceId = 'cable'; await at(10500, eng(true)); expect(m.state.problem).toBeNull(); });
// Windows lists a process's old inactive session on the cable after its sound has moved away (runner run 37).
test('an app playing on the speakers beside an old inactive session on the cable is routed', async () => {
  const f = new Fake(); f.sessionsNow = [{ ...spotify(), deviceId: 'cable', device: 'CABLE Input', active: false }, spotify()];
  const { m, at } = make(f); await m.start(); await at(0, eng(true)); await at(2000, eng(true));
  expect(f.calls).toContain('set 10');
  expect(m.state).toMatchObject({ holding: true, apps: ['Spotify.exe'], problem: null });
});
test('an app playing on the cable beside an old inactive session on the speakers is left alone', async () => {
  const f = new Fake(); f.follow = false; f.sessionsNow = [{ ...spotify(), active: false }, { ...spotify(), deviceId: 'cable', device: 'CABLE Input' }];
  const { m, at } = make(f); await m.start();
  for (let t = 0; t <= 8500; t += 500) await at(t, eng(true));
  expect(f.calls).not.toContain('set 10'); expect(m.state).toMatchObject({ holding: true, apps: ['Spotify.exe'], problem: null });
});
test('a paused app is routed only when none of its sessions is on the cable', async () => {
  const f = new Fake(); f.follow = false;
  f.sessionsNow = [
    { ...spotify(), deviceId: 'cable', device: 'CABLE Input', active: false }, { ...spotify(), active: false },
    { pid: 11, exe: 'Spotify.exe', device: 'Speakers', deviceId: 'spk', active: false },
  ];
  const { m, at } = make(f); await m.start(); await at(0, eng(true)); await at(2000, eng(true));
  expect(f.calls).not.toContain('set 10'); expect(f.calls).toContain('set 11');
});
test('an app still playing on the speakers beside a session on the cable is routed, and named if it never follows', async () => {
  const f = new Fake(); f.follow = false; f.sessionsNow = [{ ...spotify(), deviceId: 'cable', device: 'CABLE Input' }, spotify()];
  const { m, at } = make(f); await m.start(); await at(0, eng(true));
  expect(m.state.problem).toBeNull();
  for (let t = 500; t <= 8500; t += 500) await at(t, eng(true));
  expect(f.calls).toContain('set 10'); expect(m.state.problem).toBe('not-following');
});
test('stop clears routes and switches the cable off', async () => { const f = new Fake(); f.sessionsNow = [spotify()]; const { m, at } = make(f); await m.start(); await at(2000, eng(true)); f.calls.length = 0; await m.stop(); expect(f.calls).toEqual(['clear 10', 'off']); });
test('no cable, no speakers and no helper are named and leave things alone', async () => { const a = new Fake(); a.cable = 'absent'; const ma = make(a).m; await ma.start(); expect(ma.state).toMatchObject({ cable: 'absent', problem: 'no-cable' }); const b = new Fake(); b.defaultIsCable = true; b.fallback = null; const mb = make(b).m; await mb.start(); expect(mb.state.problem).toBe('no-speakers'); expect(b.calls).not.toContain('on'); const c = new Fake(); c.available = false; const mc = make(c).m; await mc.start(); expect(mc.state).toMatchObject({ cable: 'unavailable', problem: 'helper-missing' }); expect(c.calls).toEqual([]); });

// Beyond the brief: what the manager does before it can hear the cable, and when the helper fails.

type Access = 'granted' | 'denied' | 'unknown';
const makeWith = (f: Fake, o: { mic?: () => Access; log?: string[]; enabled?: () => boolean } = {}) => {
  let t = 0;
  const m = new RoutingManager(f, {
    routedApps: () => ['spotify.exe'], enabled: o.enabled ?? (() => true), now: () => t, log: (msg) => { o.log?.push(msg); },
    ...(o.mic ? { micAccess: o.mic } : {}),
  });
  return { m, at: async (ms: number, e?: EngineState) => { t = ms; if (e) m.onEngine(e); await m.tick(); } };
};

test('routing waits until MiniDJ can hear the cable', async () => {
  const f = new Fake(); f.sessionsNow = [spotify()]; const { m, at } = make(f); await m.start();
  expect(f.cable).toBe('on');
  await at(0, eng(true, 'starting')); await at(2000, eng(true, 'starting')); await at(4000, eng(true, 'missing'));
  expect(f.calls).not.toContain('set 10'); expect(m.state.apps).toEqual([]);
  await at(4500, eng(true, 'ok'));
  expect(f.calls).toContain('set 10'); expect(m.state.apps).toEqual(['Spotify.exe']);
});

test('letting go for a stopped engine clears the route before switching the cable off', async () => {
  const f = new Fake(); f.sessionsNow = [spotify()]; const { m, at } = make(f); await m.start(); await at(0, eng(true));
  expect(f.calls).toContain('set 10'); f.calls.length = 0;
  await at(500, eng(false)); await at(3600, eng(false));
  expect(f.calls).toEqual(['clear 10', 'off']); expect(m.state).toMatchObject({ cable: 'off', holding: false, apps: [] });
});

test('a blocked microphone keeps the cable off and is named, and granting access is picked up', async () => {
  const f = new Fake(); f.sessionsNow = [spotify()]; let access: Access = 'denied';
  const { m, at } = makeWith(f, { mic: () => access }); await m.start();
  expect(f.calls).not.toContain('on'); expect(m.state).toMatchObject({ holding: false, problem: 'mic-blocked' });
  await at(10000, eng(true)); expect(f.calls).not.toContain('on'); expect(m.state.problem).toBe('mic-blocked');
  access = 'granted';
  await at(30100, eng(true));
  expect(f.cable).toBe('on'); expect(m.state).toMatchObject({ holding: true, problem: null });
});

test('a cable that fails to switch off is tried again on the following ticks', async () => {
  class Stubborn extends Fake {
    failOff = 2;
    override async cableOff() {
      if (this.failOff > 0) { this.failOff--; this.calls.push('off'); throw new Error('off failed'); }
      return super.cableOff();
    }
  }
  const f = new Stubborn(); const log: string[] = []; const { m, at } = makeWith(f, { log }); await m.start(); await at(0, eng(true));
  await at(500, eng(false)); await at(3600, eng(false));
  expect(f.cable).toBe('on'); expect(m.state.holding).toBe(false); expect(m.state.cable).toBe('on');
  await at(4100, eng(false)); expect(f.cable).toBe('on');
  await at(4600, eng(false)); expect(f.cable).toBe('off'); expect(m.state.cable).toBe('off');
  expect(f.calls.filter((c) => c === 'off')).toHaveLength(3);
  await at(5100, eng(false)); expect(f.calls.filter((c) => c === 'off')).toHaveLength(3);
  expect(log.filter((l) => l.includes('off failed'))).toHaveLength(1);
});

test('a helper call that rejects does not throw out of tick, and the error is logged once', async () => {
  class Broken extends Fake { override async sessions(): Promise<SessionInfo[]> { throw new Error('sessions broke'); } }
  const f = new Broken(); const log: string[] = []; const { m, at } = makeWith(f, { log }); await m.start();
  for (let t = 0; t <= 10000; t += 500) await at(t, eng(true));
  expect(m.state.holding).toBe(true);
  expect(log.filter((l) => l.includes('sessions broke'))).toHaveLength(1);
});

test('a switch-on that fails part-way leaves the manager switching the cable off, not believing it is off', async () => {
  class Flaky extends Fake { override async cableVolumeFull(): Promise<void> { throw new Error('volume timed out'); } }
  const f = new Flaky(); const { m, at } = makeWith(f); await m.start();
  expect(m.state.holding).toBe(false); expect(f.cable).toBe('on'); expect(m.state.cable).toBe('on');
  await at(500, eng(true)); expect(f.cable).toBe('off'); expect(m.state.cable).toBe('off');
});

test('ticks do not overlap', async () => {
  let release!: () => void; let calls = 0;
  class Slow extends Fake { slow = false; override async sessions(): Promise<SessionInfo[]> { if (!this.slow) return []; calls++; await new Promise<void>((r) => { release = r; }); return []; } }
  const f = new Slow(); let t = 0; const m = new RoutingManager(f, { routedApps: () => ['spotify.exe'], enabled: () => true, now: () => t, log: () => {} });
  await m.start(); f.slow = true; m.onEngine(eng(true));
  const first = m.tick(); t = 2500; await m.tick(); t = 5000; await m.tick();
  expect(calls).toBe(1); release(); await first;
});

test('switching routing off clears routes and lets go; switching it on takes hold again', async () => {
  const f = new Fake(); f.sessionsNow = [spotify()]; let on = true; const { m, at } = makeWith(f, { enabled: () => on }); await m.start(); await at(0, eng(true));
  f.calls.length = 0; on = false; await at(500, eng(true));
  expect(f.calls).toEqual(['clear 10', 'off']); expect(m.state.holding).toBe(false);
  await at(40000, eng(true)); expect(f.cable).toBe('off');
  on = true; await at(40500, eng(true)); expect(f.cable).toBe('on'); expect(m.state.holding).toBe(true);
});

// Follow-up: an engine that stops answering, a microphone allowed again, a cable found on, and routing switched back on.

const bare = (f: Fake, o: { enabled?: () => boolean; mic?: () => Access } = {}) => {
  const clock = { t: 0 };
  const m = new RoutingManager(f, { routedApps: () => ['spotify.exe'], enabled: o.enabled ?? (() => true), now: () => clock.t, log: () => {}, ...(o.mic ? { micAccess: o.mic } : {}) });
  return { m, clock };
};

test('an engine gone stale is let go on the next tick, and taken again a second after it flows', async () => {
  const f = new Fake(); const { m, clock } = bare(f); await m.start(); m.onEngine(eng(true)); await m.tick();
  clock.t = 3000; m.onEngine(eng(false), true); await m.tick();
  expect(f.cable).toBe('off'); expect(m.state.holding).toBe(false);
  clock.t = 3500; m.onEngine(eng(true)); await m.tick(); expect(f.cable).toBe('off');
  clock.t = 4400; await m.tick(); expect(f.cable).toBe('off');
  clock.t = 4600; await m.tick(); expect(f.cable).toBe('on'); expect(m.state.holding).toBe(true);
});

test('an engine that is gone is let go on the next tick', async () => {
  const f = new Fake(); const { m, clock } = bare(f); await m.start(); m.onEngine(eng(true)); await m.tick();
  clock.t = 500; m.onEngine(null); await m.tick();
  expect(f.cable).toBe('off'); expect(m.state.holding).toBe(false);
  clock.t = 1000; m.onEngine(eng(true)); await m.tick(); clock.t = 2100; await m.tick();
  expect(f.cable).toBe('on');
});

test('a microphone allowed again is picked up on the next tick', async () => {
  const f = new Fake(); let access: Access = 'denied'; const { m, clock } = bare(f, { mic: () => access }); await m.start();
  m.onEngine(eng(true)); clock.t = 500; await m.tick(); expect(m.state.problem).toBe('mic-blocked');
  access = 'granted'; clock.t = 1000; await m.tick();
  expect(f.cable).toBe('on'); expect(m.state).toMatchObject({ holding: true, problem: null });
});

test('a cable found on while routing is off at start is switched off', async () => {
  const f = new Fake(); f.cable = 'on'; const { m } = bare(f, { enabled: () => false }); await m.start();
  expect(f.calls).toEqual(['off']); expect(m.state.cable).toBe('off');
});

test('a cable found on while the microphone is blocked is switched off, never on', async () => {
  const f = new Fake(); f.cable = 'on'; const { m } = bare(f, { mic: () => 'denied' }); await m.start();
  expect(f.calls).toContain('off'); expect(f.calls).not.toContain('on'); expect(f.cable).toBe('off'); expect(m.state.problem).toBe('mic-blocked');
});

// Fix round 1: a switch-on that finds the cable gone, and a cable left on before the engine ever flows.

test('a switch-on that finds the cable gone still switches it off on the next tick', async () => {
  class Vanishing extends Fake { override async cableOn() { this.calls.push('on'); this.cable = 'on'; return { ...this.status(), present: false }; } }
  const f = new Vanishing(); const { m, clock } = bare(f); await m.start();
  expect(m.state.problem).toBe('no-cable'); expect(f.calls).toEqual(['on']);
  m.onEngine(eng(true)); clock.t = 500; await m.tick();
  expect(f.calls).toEqual(['on', 'off']);
});

test('before it is started, a prepared manager switches off a cable it finds on, and retries a failure', async () => {
  class Stubborn extends Fake { failOff = 1; override async cableOff() { if (this.failOff-- > 0) { this.calls.push('off'); throw new Error('off failed'); } return super.cableOff(); } }
  const f = new Stubborn(); f.cable = 'on'; const { m, clock } = bare(f); await m.prepare();
  expect(f.calls).toEqual(['off']); expect(f.cable).toBe('on'); expect(m.state.holding).toBe(false);
  clock.t = 500; await m.tick();
  expect(f.calls).toEqual(['off', 'off']); expect(f.cable).toBe('off');
  clock.t = 1000; await m.tick(); expect(f.calls).toEqual(['off', 'off']);
  // Nothing else happens before start, and start works as before.
  await m.start(); expect(f.calls).toEqual(['off', 'off', 'on', 'full']);
});

test('a prepared manager leaves an off cable alone and does not name a missing helper before it starts', async () => {
  const f = new Fake(); const { m } = bare(f); await m.prepare(); expect(f.calls).toEqual([]);
  const g = new Fake(); g.available = false; const n = bare(g).m; await n.prepare(); expect(n.state.problem).toBeNull();
  await n.start(); expect(n.state.problem).toBe('helper-missing');
});

test('the wiring prepares at once, and starts on the first flowing engine state', async () => {
  const f = new Fake(); f.cable = 'on'; const { m } = bare(f);
  const bus = Object.assign(new EventEmitter(), { routing: [] as RoutingState[], setRouting(r: RoutingState) { this.routing.push(r); } });
  await attachRouting(m, bus);
  expect(f.calls).toEqual(['off']);
  bus.emit('engine', eng(false), false); bus.emit('engine', null, false);
  await new Promise((r) => setTimeout(r, 10)); expect(f.calls).toEqual(['off']);
  bus.emit('engine', eng(true), false);
  await vi.waitFor(() => expect(f.calls).toEqual(['off', 'on', 'full']));
  expect(bus.routing.at(-1)).toMatchObject({ cable: 'on', holding: true });
  // The stale flag reaches the manager: a stale state lets go on the next tick.
  bus.emit('engine', eng(false), true); await m.tick(); expect(f.cable).toBe('off');
});

test('routing switched back on takes hold only once the engine flows', async () => {
  const f = new Fake(); let on = true; const { m, clock } = bare(f, { enabled: () => on }); await m.start(); m.onEngine(eng(true)); await m.tick();
  on = false; clock.t = 500; await m.tick(); expect(f.cable).toBe('off');
  clock.t = 1000; m.onEngine(eng(false)); await m.tick();
  on = true; f.calls.length = 0; clock.t = 1500; await m.tick(); clock.t = 5000; await m.tick();
  expect(f.calls).not.toContain('on');
  clock.t = 5500; m.onEngine(eng(true)); await m.tick();
  expect(f.cable).toBe('on'); expect(m.state.holding).toBe(true);
});

// Task 8: no guard, no hold; a guard that acted is noticed; routing starts only once a guard watches.

test('without a guard the cable is never switched on, and "no guard" is named; a guard arriving lets routing start', async () => {
  const f = new Fake(); f.sessionsNow = [spotify()]; let guarded = false; const clock = { t: 0 };
  const m = new RoutingManager(f, { routedApps: () => ['spotify.exe'], enabled: () => true, guarded: () => guarded, now: () => clock.t, log: () => {} });
  await m.start(); m.onEngine(eng(true));
  expect(f.calls).not.toContain('on'); expect(m.state).toMatchObject({ holding: false, problem: 'no-guard' });
  for (clock.t = 500; clock.t <= 40000; clock.t += 500) await m.tick();
  expect(f.calls).not.toContain('on'); expect(m.state.problem).toBe('no-guard');
  guarded = true; clock.t = 40500; await m.tick();
  expect(f.cable).toBe('on'); expect(m.state).toMatchObject({ holding: true, problem: null });
});

test('a guard lost while holding lets go (routes cleared, cable off) and names it', async () => {
  const f = new Fake(); f.sessionsNow = [spotify()]; let guarded = true; const clock = { t: 0 };
  const m = new RoutingManager(f, { routedApps: () => ['spotify.exe'], enabled: () => true, guarded: () => guarded, now: () => clock.t, log: () => {} });
  await m.start(); m.onEngine(eng(true)); await m.tick(); expect(f.calls).toContain('set 10');
  f.calls.length = 0; guarded = false; clock.t = 500; await m.tick();
  expect(f.calls).toEqual(['clear 10', 'off']); expect(m.state).toMatchObject({ cable: 'off', holding: false, problem: 'no-guard' });
});

test('a missing helper is named before a missing guard', async () => {
  const f = new Fake(); f.available = false;
  const m = new RoutingManager(f, { routedApps: () => [], enabled: () => true, guarded: () => false, log: () => {} });
  await m.start(); expect(m.state.problem).toBe('helper-missing');
});

test('a cable switched off behind its back is noticed when asked to look again: it lets go and takes hold a second later', async () => {
  const f = new Fake(); f.sessionsNow = [spotify()]; const { m, clock } = bare(f); await m.start(); m.onEngine(eng(true)); await m.tick();
  expect(f.calls).toContain('set 10'); expect(m.state.holding).toBe(true);
  // A recheck while the cable is still on changes nothing.
  m.recheckCable(); clock.t = 500; await m.tick(); expect(m.state.holding).toBe(true);
  f.cable = 'off'; f.calls.length = 0; m.recheckCable(); clock.t = 10000; m.onEngine(eng(true)); await m.tick();
  expect(f.calls).toEqual(['clear 10', 'off']); expect(m.state).toMatchObject({ holding: false, cable: 'off' });
  clock.t = 10900; await m.tick(); expect(m.state.holding).toBe(false);
  clock.t = 11000; await m.tick(); expect(f.cable).toBe('on'); expect(m.state.holding).toBe(true);
});

test('the wiring starts routing only once the guard has been launched', async () => {
  const f = new Fake(); const { m } = bare(f);
  const bus = Object.assign(new EventEmitter(), { setRouting(_r: RoutingState) {} });
  let launched!: () => void; const ready = new Promise<void>((r) => { launched = r; });
  await attachRouting(m, bus, { startAfter: ready });
  bus.emit('engine', eng(true), false); bus.emit('engine', eng(true), false);
  await new Promise((r) => setTimeout(r, 10)); expect(f.calls).not.toContain('on');
  launched();
  await vi.waitFor(() => expect(f.calls).toEqual(['on', 'full']));
});

// The microphone blocked while holding: Windows may go on delivering silence, which alone reads as a paused app.

test('a microphone blocked while holding lets go (route cleared, then cable off), stays off while denied, and takes hold once allowed', async () => {
  const f = new Fake(); f.sessionsNow = [spotify()]; let access: Access = 'granted';
  const { m, at } = makeWith(f, { mic: () => access }); await m.start(); await at(0, eng(true));
  expect(f.calls).toContain('set 10'); expect(m.state.holding).toBe(true);
  f.calls.length = 0; access = 'denied'; await at(500, eng(true));
  expect(f.calls).toEqual(['clear 10', 'off']); expect(m.state).toMatchObject({ cable: 'off', holding: false, apps: [], problem: 'mic-blocked' });
  for (let t = 1000; t <= 100000; t += 500) await at(t, eng(true));
  expect(f.calls).not.toContain('on'); expect(f.cable).toBe('off'); expect(m.state).toMatchObject({ holding: false, problem: 'mic-blocked' });
  access = 'granted'; await at(100500, eng(true));
  expect(f.cable).toBe('on'); expect(m.state).toMatchObject({ holding: true, problem: null });
});

test('a cable that fails to switch off after a microphone block is tried again on the next tick, and the block stays named', async () => {
  class Stubborn extends Fake { failOff = 1; override async cableOff() { if (this.failOff-- > 0) { this.calls.push('off'); throw new Error('off failed'); } return super.cableOff(); } }
  const f = new Stubborn(); f.sessionsNow = [spotify()]; let access: Access = 'granted';
  const { m, at } = makeWith(f, { mic: () => access }); await m.start(); await at(0, eng(true));
  f.calls.length = 0; access = 'denied'; await at(500, eng(true));
  expect(f.calls).toEqual(['clear 10', 'off']); expect(f.cable).toBe('on'); expect(m.state).toMatchObject({ cable: 'on', holding: false, problem: 'mic-blocked' });
  await at(1000, eng(true));
  expect(f.calls).toEqual(['clear 10', 'off', 'off']); expect(f.cable).toBe('off'); expect(m.state).toMatchObject({ cable: 'off', holding: false, problem: 'mic-blocked' });
});

test('a long silence with microphone access granted throughout never lets go', async () => {
  const f = new Fake(); f.sessionsNow = [spotify()]; const { m, at } = makeWith(f, { mic: () => 'granted' }); await m.start(); await at(0, eng(true));
  for (let t = 500; t <= 120000; t += 500) await at(t, eng(true, 'silent'));
  expect(f.calls).toEqual(['clear 10', 'on', 'full', 'set 10']); expect(m.state).toMatchObject({ cable: 'on', holding: true, apps: ['Spotify.exe'], problem: null });
});

test('an unknown microphone answer while holding does not let go, whether the input is ok or silent', async () => {
  const f = new Fake(); f.sessionsNow = [spotify()]; let access: Access = 'granted';
  const { m, at } = makeWith(f, { mic: () => access }); await m.start(); await at(0, eng(true));
  access = 'unknown';
  for (let t = 500; t <= 30000; t += 500) await at(t, eng(true));
  for (let t = 30500; t <= 60000; t += 500) await at(t, eng(true, 'silent'));
  expect(f.calls).toEqual(['clear 10', 'on', 'full', 'set 10']); expect(m.state).toMatchObject({ cable: 'on', holding: true, apps: ['Spotify.exe'], problem: null });
});

// The final review, C1: Windows makes a remembered cable the default again when it is switched on, and a
// default can be lost while MiniDJ holds the cable. The engine plays on the default device, so MiniDJ
// would play into the cable. The defaults are checked once the cable is on, and on every poll after.

test('the double behaves as Windows: a switched-off cable is never the default, and a remembered one is again once on', async () => {
  const f = new Fake(); f.defaultIsCable = true;
  expect(f.defaultDevice()).toBe('speakers');
  await f.cableOn(); expect(f.defaultDevice()).toBe('cable');
  await f.cableOff(); expect(f.defaultDevice()).toBe('speakers');
  await f.cableOn(); expect(await f.avoidCableDefaults()).toEqual({ changed: ['render.console', 'render.multimedia', 'render.communications'], fallback: 'Speakers' }); expect(f.defaultDevice()).toBe('speakers');
  f.fallback = null; expect(f.defaultDevice()).toBe('cable'); expect(await f.avoidCableDefaults()).toEqual({ changed: [], fallback: null });
  await f.cableOff(); expect(f.defaultDevice()).toBeNull();
});

test('the defaults are checked after the cable is switched on and before the first route is set', async () => {
  const f = new Fake(); f.sessionsNow = [spotify()]; const { m, at } = make(f); await m.start(); await at(0, eng(true));
  const on = f.order.indexOf('on'), set = f.order.indexOf('set 10');
  expect(on).toBeGreaterThanOrEqual(0); expect(set).toBeGreaterThan(on);
  expect(f.order.slice(on + 1, set)).toContain('avoid');
});

test('a cable that Windows remembers as the default is moved back before anything is routed to it', async () => {
  const f = new Fake(); f.defaultIsCable = true; f.sessionsNow = [spotify()];
  const defaultAtRoute: (string | null)[] = []; const route = f.routeSet.bind(f); f.routeSet = async (pid: number) => { defaultAtRoute.push(f.defaultDevice()); return route(pid); };
  const { m, at } = make(f); await m.start();
  expect(m.state).toMatchObject({ cable: 'on', holding: true, problem: null }); expect(f.defaultDevice()).toBe('speakers');
  await at(0, eng(true));
  expect(f.calls).toEqual(['clear 10', 'on', 'full', 'set 10']); expect(defaultAtRoute).toEqual(['speakers']);
});

test('the cable becoming the default while holding is moved back within one poll', async () => {
  const f = new Fake(); f.sessionsNow = [spotify()]; const { m, at } = make(f); await m.start();
  for (let t = 0; t <= 2000; t += 500) await at(t, eng(true));
  // Just after a poll: the default headset goes away, and Windows makes the cable the default.
  f.defaultIsCable = true; expect(f.defaultDevice()).toBe('cable');
  for (let t = 2100; t <= 4100; t += 500) await at(t, eng(true));
  expect(f.defaultDevice()).toBe('speakers'); expect(m.state).toMatchObject({ cable: 'on', holding: true, problem: null });
  expect(f.calls).toEqual(['clear 10', 'on', 'full', 'set 10']);
});

test('the only other playback device going away while holding lets go with no-speakers; the cable is not switched on again until one is back', async () => {
  const f = new Fake(); f.sessionsNow = [spotify()]; const { m, at } = make(f); await m.start(); await at(0, eng(true));
  f.calls.length = 0; f.fallback = null; expect(f.defaultDevice()).toBe('cable');
  for (let t = 500; t <= 2000; t += 500) await at(t, eng(true));
  expect(f.calls).toEqual(['clear 10', 'off']); expect(m.state).toMatchObject({ cable: 'off', holding: false, apps: [], problem: 'no-speakers' });
  for (let t = 2500; t <= 40000; t += 500) await at(t, eng(true));
  expect(f.calls).toEqual(['clear 10', 'off']); expect(m.state.problem).toBe('no-speakers');
  f.fallback = 'Speakers';
  for (let t = 40500; t <= 70000; t += 500) await at(t, eng(true));
  expect(f.cable).toBe('on'); expect(m.state).toMatchObject({ holding: true, problem: null });
});

// The final review, I1: an input that never starts while the cable is held. Windows puts an app whose
// route it remembers on the cable as soon as the cable is on, before MiniDJ hears anything.

test('an input stuck starting while holding lets go after five seconds, and clears a route Windows remembered', async () => {
  const f = new Fake(); f.sessionsNow = [{ ...spotify(), deviceId: 'cable', device: 'CABLE Input' }];
  const { m, at } = make(f); await m.start();
  for (let t = 0; t <= 4500; t += 500) await at(t, eng(true, 'starting'));
  expect(m.state.holding).toBe(true); expect(f.calls).toEqual(['clear 10', 'on', 'full']);
  await at(5000, eng(true, 'starting'));
  expect(f.calls).toEqual(['clear 10', 'on', 'full', 'clear 10', 'off']); expect(m.state).toMatchObject({ cable: 'off', holding: false, apps: [] });
  // Tried again every thirty seconds, as for a missing input.
  await at(34900, eng(true, 'starting')); expect(f.cable).toBe('off');
  await at(35100, eng(true, 'starting')); expect(f.cable).toBe('on');
});

test('starting and missing in turn count together towards the five seconds', async () => {
  const f = new Fake(); const { m, at } = make(f); await m.start();
  await at(0, eng(true, 'starting')); await at(2000, eng(true, 'missing')); await at(2500, eng(true, 'starting')); await at(4500, eng(true, 'missing'));
  expect(m.state.holding).toBe(true);
  await at(5000, eng(true, 'starting'));
  expect(f.cable).toBe('off'); expect(m.state.holding).toBe(false);
});

test('an input heard in between starts the five seconds again', async () => {
  const f = new Fake(); const { m, at } = make(f); await m.start();
  await at(0, eng(true, 'starting')); await at(4000, eng(true, 'ok'));
  // Not heard again from 4500: the five seconds end at 9500.
  for (let t = 4500; t <= 9000; t += 500) await at(t, eng(true, 'starting'));
  expect(m.state.holding).toBe(true);
  await at(9500, eng(true, 'starting')); expect(m.state.holding).toBe(false);
});

// The final review, I2: a helper that cannot be started in the middle of a session. Whether the cable
// may be on is kept apart from whether the helper can be run: a cable that was (or may have been) on
// counts as on, for the guard's beat and for the quit.

/**
 * A helper that something (an antivirus, say) stops from starting. `block()`: every call fails, and the
 * helper is unavailable until it is time to try again (`retryDue()`). `unblock()`: it starts again.
 */
class Blockable extends Fake {
  blocked = false;
  block() { this.blocked = true; this.available = false; }
  retryDue() { this.available = true; }
  unblock() { this.blocked = false; this.available = true; }
  private gate<T>(call: () => Promise<T>): Promise<T> {
    if (!this.blocked) return call();
    this.order.push('refused'); this.available = false;
    return Promise.reject(new Error('helper could not be started: spawn EACCES'));
  }
  override cableStatus() { return this.gate(() => super.cableStatus()); }
  override cableOn() { return this.gate(() => super.cableOn()); }
  override cableOff() { return this.gate(() => super.cableOff()); }
  override cableVolumeFull() { return this.gate(() => super.cableVolumeFull()); }
  override avoidCableDefaults() { return this.gate(() => super.avoidCableDefaults()); }
  override sessions() { return this.gate(() => super.sessions()); }
  override routeSet(pid: number) { return this.gate(() => super.routeSet(pid)); }
  override routeClear(pid: number) { return this.gate(() => super.routeClear(pid)); }
}
const guardRig = () => ({ stopped: 0, stop() { this.stopped++; } });

test('a helper blocked while holding: the cable counts as on, the HUD names it, and once audio stops the beat turns bad', async () => {
  const f = new Blockable(); f.sessionsNow = [spotify()]; const { m, at } = make(f); await m.start(); await at(0, eng(true));
  f.block();
  for (let t = 500; t <= 5000; t += 500) { if (t % 1000 === 0) f.retryDue(); await at(t, eng(true)); }
  expect(m.state).toMatchObject({ cable: 'on', holding: true, problem: 'helper-blocked' });
  expect(beatHealthy(m.state.cable, 0)).toBe(true);
  // The engine stops: MiniDJ cannot switch the cable off itself, so the beat turns bad and the guard will.
  for (let t = 5500; t <= 12000; t += 500) { if (t % 1000 === 0) f.retryDue(); await at(t, eng(false)); }
  expect(f.cable).toBe('on'); expect(m.state).toMatchObject({ cable: 'on', holding: false, problem: 'helper-blocked' });
  expect(beatHealthy(m.state.cable, RELEASE_AFTER_MS + 1100)).toBe(false);
});

test('quitting after the helper was blocked while holding leaves the guard watching, which switches the cable off once MiniDJ has gone', async () => {
  const f = new Blockable(); f.sessionsNow = [spotify()]; const { m, at } = make(f); await m.start(); await at(0, eng(true));
  f.block(); await at(500, eng(true));
  const guard = guardRig();
  expect(await giveBackForQuit(m, guard)).toBe(false);
  expect(guard.stopped).toBe(0); expect(f.cable).toBe('on'); expect(m.state.cable).toBe('on');
});

test('quitting with a helper that works clears the routes, switches the cable off, then stands the guard down', async () => {
  const f = new Blockable(); f.sessionsNow = [spotify()]; const { m, at } = make(f); await m.start(); await at(0, eng(true));
  f.calls.length = 0; const guard = guardRig();
  expect(await giveBackForQuit(m, guard)).toBe(true);
  expect(f.calls).toEqual(['clear 10', 'off']); expect(guard.stopped).toBe(1); expect(m.state.cable).toBe('off');
});

test('a helper blocked while the cable is known to be off: the quit stands the guard down', async () => {
  const f = new Blockable(); const { m, at } = make(f, []); await m.start(); await at(0, eng(true));
  await at(500, eng(false)); await at(3600, eng(false)); expect(f.cable).toBe('off'); expect(m.state.holding).toBe(false);
  f.block(); for (let t = 4000; t <= 8000; t += 500) { if (t % 1000 === 0) f.retryDue(); await at(t, eng(false)); }
  expect(m.state).toMatchObject({ cable: 'off', holding: false, problem: 'helper-blocked' });
  const guard = guardRig(); expect(await giveBackForQuit(m, guard)).toBe(true); expect(guard.stopped).toBe(1);
});

test('a helper blocked is tried again, and once it starts routing carries on without letting go', async () => {
  const f = new Blockable(); f.sessionsNow = [spotify()]; const { m, at } = make(f); await m.start(); await at(0, eng(true));
  f.block(); for (let t = 500; t <= 3000; t += 500) await at(t, eng(true));
  expect(m.state.problem).toBe('helper-blocked');
  f.unblock(); f.calls.length = 0;
  for (let t = 3500; t <= 6000; t += 500) await at(t, eng(true));
  expect(m.state).toMatchObject({ cable: 'on', holding: true, apps: ['Spotify.exe'], problem: null });
  expect(f.calls).not.toContain('off');
});

test('a helper that cannot be started at launch: a cable left on is switched off as soon as it can be', async () => {
  const f = new Blockable(); f.cable = 'on'; f.block(); const { m, clock } = bare(f); await m.prepare();
  expect(f.cable).toBe('on'); expect(m.state.cable).toBe('on');
  clock.t = 500; await m.tick(); expect(f.cable).toBe('on');
  f.unblock(); clock.t = 1000; await m.tick();
  expect(f.cable).toBe('off'); expect(m.state.cable).toBe('off');
});

test('a helper blocked is named apart from a missing one', async () => {
  const f = new Blockable(); f.block(); const { m } = bare(f); await m.start();
  expect(m.state.problem).toBe('helper-blocked'); expect(m.state.cable).not.toBe('unavailable');
});

// The final review, I6: every take-hold and let-go is told, with its reason, for the log.

const told = (f: Fake, o: { mic?: () => Access; enabled?: () => boolean } = {}) => {
  const clock = { t: 0 }; const events: string[] = [];
  const m = new RoutingManager(f, { routedApps: () => ['spotify.exe'], enabled: o.enabled ?? (() => true), now: () => clock.t, log: () => {}, events: (e) => events.push(e), ...(o.mic ? { micAccess: o.mic } : {}) });
  return { m, clock, events };
};

test('each take-hold and let-go is told with its reason', async () => {
  const f = new Fake(); f.sessionsNow = [spotify()]; const { m, clock, events } = told(f);
  await m.start(); m.onEngine(eng(true)); await m.tick();
  clock.t = 500; m.onEngine(eng(false)); await m.tick(); clock.t = 3600; await m.tick();
  clock.t = 4000; m.onEngine(eng(true)); await m.tick(); clock.t = 5100; await m.tick();
  clock.t = 5600; m.onEngine(null); await m.tick();
  clock.t = 6000; m.onEngine(eng(true)); await m.tick(); clock.t = 7100; await m.tick();
  await m.stop();
  const cleared = 'cleared the routes Windows remembers for Spotify.exe before switching the cable on';
  expect(events).toEqual([
    cleared, 'took hold of the cable: MiniDJ started', 'let go of the cable: the engine has passed no audio for 3 s',
    cleared, 'took hold of the cable: the engine passes audio again', 'let go of the cable: the engine is gone or stopped answering',
    cleared, 'took hold of the cable: the engine passes audio again', 'let go of the cable: MiniDJ is quitting',
  ]);
});

test('the other reasons to let go are told too, and a refusal is told once while it stays the same', async () => {
  const f = new Fake(); f.sessionsNow = [spotify()]; let access: Access = 'granted'; let on = true;
  const { m, clock, events } = told(f, { mic: () => access, enabled: () => on }); await m.start(); m.onEngine(eng(true));
  access = 'denied'; clock.t = 500; await m.tick();
  for (clock.t = 1000; clock.t <= 70000; clock.t += 500) await m.tick();
  access = 'granted'; clock.t = 70500; await m.tick();
  on = false; clock.t = 71000; await m.tick(); on = true; clock.t = 71500; await m.tick();
  clock.t = 72000; m.onEngine(eng(true, 'missing')); await m.tick(); clock.t = 77000; await m.tick();
  const cleared = 'cleared the routes Windows remembers for Spotify.exe before switching the cable on';
  expect(events).toEqual([
    cleared, 'took hold of the cable: MiniDJ started', 'let go of the cable: Windows no longer lets MiniDJ record (microphone access)',
    'did not take hold of the cable: the microphone is blocked',
    cleared, 'took hold of the cable: the microphone may be used again', 'let go of the cable: routing was switched off',
    cleared, 'took hold of the cable: routing was switched on', 'let go of the cable: nothing heard from the cable for 5 s (input missing)',
  ]);
});

test('a default moved back from the cable while holding is told each time', async () => {
  const f = new Fake(); const { m, clock, events } = told(f); await m.start(); m.onEngine(eng(true));
  for (const at of [2000, 4000]) { f.defaultIsCable = true; clock.t = at; await m.tick(); }
  expect(events.filter((e) => e.startsWith('the cable had become'))).toHaveLength(2);
});

// What the Windows machine showed in run 30: the log could not tell whether the remembered default
// had come back when the cable was switched on. A default moved back while taking hold is told too.
test('a remembered default moved back as the cable is switched on is told, before the take-hold', async () => {
  const f = new Fake(); f.defaultIsCable = true; const { m, events } = told(f); await m.start();
  expect(events).toEqual([
    'the cable had become a default device (render.console, render.multimedia, render.communications) as it was switched on; it was moved back',
    'took hold of the cable: MiniDJ started',
  ]);
});

test('a cable left switched on as the default is told moved back too', async () => {
  const f = new Fake(); f.cable = 'on'; f.defaultIsCable = true; const { m, events } = told(f); await m.start();
  expect(events).toEqual([
    'the cable had become a default device (render.console, render.multimedia, render.communications) while it was left switched on; it was moved back',
    'took hold of the cable: MiniDJ started',
  ]);
});

// The final review, M2: at the end of the Windows session the cable is switched off if it may be on.

test('the cable may be on from the moment it is being switched on until it is known to be off', async () => {
  let release!: () => void;
  class Slow extends Fake { override async cableOn() { await new Promise<void>((r) => { release = r; }); return super.cableOn(); } }
  const f = new Slow(); const { m, clock } = bare(f);
  expect(m.cableMayBeOn).toBe(false);
  const starting = m.start(); await vi.waitFor(() => expect(release).toBeDefined());
  expect(m.cableMayBeOn).toBe(true); expect(m.state.cable).toBe('off');
  release(); await starting; expect(m.cableMayBeOn).toBe(true); expect(m.state.cable).toBe('on');
  m.onEngine(null); clock.t = 500; await m.tick();
  expect(f.cable).toBe('off'); expect(m.cableMayBeOn).toBe(false);
});

// The final review, M1: the manager's own clock is one that cannot jump, as the guard's AudioClock is.

test('a system clock set back as the engine stops does not keep the cable held', async () => {
  let mono = 1000; const nowSpy = vi.spyOn(performance, 'now').mockImplementation(() => mono);
  try {
    const f = new Fake(); f.sessionsNow = [spotify()];
    const m = new RoutingManager(f, { routedApps: () => ['spotify.exe'], enabled: () => true, log: () => {} });
    await m.start(); m.onEngine(eng(true)); await m.tick(); expect(f.calls).toContain('set 10');
    m.onEngine(eng(false));
    // The system clock is set an hour back just as the engine stops.
    const wall = Date.now() - 3600_000; const dateSpy = vi.spyOn(Date, 'now').mockReturnValue(wall);
    try {
      mono += RELEASE_AFTER_MS + 100; await m.tick();
      expect(f.cable).toBe('off'); expect(m.state.holding).toBe(false);
    } finally {
      dateSpy.mockRestore();
    }
  } finally {
    nowSpy.mockRestore();
  }
});

test('a device that goes away while the cable is being switched on leaves the cable off, with no-speakers', async () => {
  class Vanishing extends Fake { override async cableOn() { const s = await super.cableOn(); this.fallback = null; return s; } }
  const f = new Vanishing(); f.sessionsNow = [spotify()]; const { m, at } = make(f); await m.start();
  expect(f.calls).toEqual(['clear 10', 'on', 'off']); expect(m.state).toMatchObject({ cable: 'off', holding: false, problem: 'no-speakers' });
  await at(0, eng(true)); expect(f.calls).toEqual(['clear 10', 'on', 'off']);
});

test('taking hold clears the routes Windows remembers for the routed apps before the cable goes on', async () => {
  const f = new Fake(); f.sessionsNow = [spotify(), { ...spotify(), pid: 11, exe: 'chrome.exe' }]; const events: string[] = [];
  const m = new RoutingManager(f, { routedApps: () => ['spotify.exe'], enabled: () => true, now: () => 0, events: (t) => { events.push(t); } });
  await m.start();
  expect(f.order.slice(0, f.order.indexOf('on'))).toEqual(['status', 'avoid', 'sessions', 'clear 10']);
  expect(events).toContain('cleared the routes Windows remembers for Spotify.exe before switching the cable on');
  expect(events.indexOf('cleared the routes Windows remembers for Spotify.exe before switching the cable on')).toBeLessThan(events.indexOf('took hold of the cable: MiniDJ started'));
});
test('with no routed app running, nothing is cleared and nothing is told', async () => {
  const f = new Fake(); f.sessionsNow = [{ ...spotify(), pid: 11, exe: 'chrome.exe' }]; const events: string[] = [];
  const m = new RoutingManager(f, { routedApps: () => ['spotify.exe'], enabled: () => true, now: () => 0, events: (t) => { events.push(t); } });
  await m.start();
  expect(f.calls).toEqual(['on', 'full']); expect(events.some((e) => e.startsWith('cleared'))).toBe(false);
});
test('a session list that fails before the cable goes on is logged once, and taking hold goes on', async () => {
  class Broken extends Fake { failSessions = 2; override async sessions(): Promise<SessionInfo[]> { if (this.failSessions-- > 0) throw new Error('sessions broke'); return super.sessions(); } }
  const f = new Broken(); f.sessionsNow = [spotify()]; const log: string[] = []; const { m, at } = makeWith(f, { log }); await m.start();
  expect(m.state.holding).toBe(true); expect(f.calls).toEqual(['on', 'full']);
  // The first poll's list fails too; the next one, a poll later, routes Spotify.
  await at(0, eng(true)); expect(f.calls).not.toContain('set 10'); await at(2000, eng(true)); expect(f.calls).toContain('set 10');
  expect(log.filter((l) => l.includes('sessions broke'))).toHaveLength(1);
});

test('a refusal that stays the same is told once, even though the cleared routes are told on every attempt', async () => {
  class Flaky extends Fake { override async cableVolumeFull(): Promise<void> { throw new Error('volume timed out'); } }
  const f = new Flaky(); f.sessionsNow = [spotify()]; const { m, clock, events } = told(f);
  await m.start(); m.onEngine(eng(true));
  for (clock.t = 500; clock.t <= 70000; clock.t += 500) await m.tick();
  expect(events.filter((e) => e === 'did not take hold of the cable: a helper call failed')).toHaveLength(1);
  expect(events.filter((e) => e.startsWith('cleared the routes')).length).toBeGreaterThan(1);
});
test('a route clear that fails does not hold back the take-hold, is logged once, and no cleared line is told', async () => {
  class NoClear extends Fake { override async routeClear(pid: number): Promise<number[]> { this.calls.push(`clear ${pid}`); throw new Error('clear failed'); } }
  const f = new NoClear(); f.sessionsNow = [spotify()]; const events: string[] = []; const log: string[] = []; let t = 0;
  const m = new RoutingManager(f, { routedApps: () => ['spotify.exe'], enabled: () => true, now: () => t, log: (l) => { log.push(l); }, events: (e) => { events.push(e); } });
  await m.start(); m.onEngine(eng(true)); await m.tick();
  expect(m.state.holding).toBe(true); expect(f.calls).toContain('on');
  expect(log.filter((l) => l.includes('clear failed'))).toHaveLength(1);
  expect(events.some((e) => e.startsWith('cleared the routes'))).toBe(false);
});

// The owner's follow-up: let go when Windows goes to sleep, and take hold again on wake.

test('going to sleep lets go (route cleared, then cable off) and stays let go, naming no problem, until the wake', async () => {
  const f = new Fake(); f.sessionsNow = [spotify()]; const { m, at } = make(f); await m.start(); await at(0, eng(true));
  expect(f.calls).toContain('set 10'); f.calls.length = 0;
  await m.suspend();
  expect(f.calls).toEqual(['clear 10', 'off']); expect(m.state).toMatchObject({ cable: 'off', holding: false, apps: [], problem: null, waking: true });
  for (let t = 500; t <= 60000; t += 500) await at(t);
  expect(f.calls).toEqual(['clear 10', 'off']); expect(m.state.waking).toBe(true);
  await m.suspend(); expect(f.calls).toEqual(['clear 10', 'off']);
});
test('after the wake it takes hold once a second has passed and the engine has flowed for a second', async () => {
  const f = new Fake(); f.sessionsNow = [spotify()]; const { m, at } = make(f); await m.start(); await at(0, eng(true));
  await m.suspend(); await at(100000, eng(false)); await m.resume();
  await at(100500, eng(true)); expect(f.cable).toBe('off');
  await at(101400, eng(true)); expect(f.cable).toBe('off');
  await at(101600, eng(true)); expect(f.cable).toBe('on'); expect(m.state.holding).toBe(true); expect(m.state.waking).toBeUndefined();
});
test('a wake with no sleep before it changes nothing', async () => {
  const f = new Fake(); f.sessionsNow = [spotify()]; const { m, at } = make(f); await m.start(); await at(0, eng(true)); f.calls.length = 0;
  await m.resume(); for (let t = 500; t <= 5000; t += 500) await at(t, eng(true));
  expect(f.calls).toEqual([]); expect(m.state).toMatchObject({ holding: true }); expect(m.state.waking).toBeUndefined();
});
test('while asleep a switch-off that failed is tried again on every tick', async () => {
  class Stubborn extends Fake { failOff = 2; override async cableOff() { if (this.failOff-- > 0) { this.calls.push('off'); throw new Error('off failed'); } return super.cableOff(); } }
  const f = new Stubborn(); const { m, at } = makeWith(f); await m.start(); await at(0, eng(true));
  await m.suspend(); expect(f.cable).toBe('on');
  await at(500, eng(true)); expect(f.cable).toBe('on'); await at(1000, eng(true)); expect(f.cable).toBe('off');
  expect(m.state).toMatchObject({ holding: false, cable: 'off', problem: null, waking: true });
});
test('a sleep before routing has started keeps it from taking hold until the wake', async () => {
  const f = new Fake(); const { m, at } = make(f); await m.suspend(); await m.start();
  await at(0, eng(true)); await at(5000, eng(true)); expect(f.calls).not.toContain('on');
  await m.resume(); await at(6100, eng(true)); expect(f.cable).toBe('off'); await at(7200); expect(f.cable).toBe('on');
});
test('the take-hold after a wake says why', async () => {
  const f = new Fake(); const events: string[] = []; let t = 0;
  const m = new RoutingManager(f, { routedApps: () => ['spotify.exe'], enabled: () => true, now: () => t, events: (e) => { events.push(e); } });
  await m.start(); m.onEngine(eng(true)); await m.suspend(); t = 1000; await m.resume(); t = 2100; m.onEngine(eng(true)); await m.tick();
  t = 3200; await m.tick();
  expect(events).toContain('let go of the cable: Windows is going to sleep'); expect(events).toContain('took hold of the cable: Windows has woken up');
});

// Beyond the brief: a let-go the sleep cut short, and nothing left "waking" for good.

test('a switch-off that failed as Windows went to sleep is done first after the wake, and the cable is taken again only later', async () => {
  class Stubborn extends Fake { failOff = 1; override async cableOff() { if (this.failOff-- > 0) { this.calls.push('off'); throw new Error('off failed'); } return super.cableOff(); } }
  const f = new Stubborn(); f.sessionsNow = [spotify()]; const { m, clock } = bare(f); await m.start(); m.onEngine(eng(true)); await m.tick();
  f.calls.length = 0; await m.suspend();
  expect(f.calls).toEqual(['clear 10', 'off']); expect(m.state).toMatchObject({ cable: 'on', holding: false, waking: true });
  // Asleep, nothing ticks. On the wake the first tick switches the cable off, and takes nothing yet.
  clock.t = 100000; await m.resume(); m.onEngine(eng(true)); await m.tick();
  expect(f.calls).toEqual(['clear 10', 'off', 'off']); expect(m.state).toMatchObject({ cable: 'off', holding: false, waking: true });
  clock.t = 101100; await m.tick();
  expect(f.calls).toEqual(['clear 10', 'off', 'off', 'clear 10', 'on', 'full']); expect(m.state.holding).toBe(true); expect(m.state.waking).toBeUndefined();
});
test('after the wake, routing found off or no guard watching ends waking without a take-hold, and so does the quit', async () => {
  const a = new Fake(); let on = true; const off = bare(a, { enabled: () => on }); await off.m.start(); off.m.onEngine(eng(true));
  await off.m.suspend(); on = false; await off.m.tick(); expect(off.m.state.waking).toBe(true);
  await off.m.resume(); await off.m.tick(); expect(off.m.state.waking).toBeUndefined(); expect(a.calls).toEqual(['on', 'full', 'off']);
  const b = new Fake(); let guarded = true;
  const unguarded = new RoutingManager(b, { routedApps: () => ['spotify.exe'], enabled: () => true, guarded: () => guarded, now: () => 0, log: () => {} });
  await unguarded.start(); unguarded.onEngine(eng(true)); await unguarded.suspend(); guarded = false; await unguarded.resume(); await unguarded.tick();
  expect(unguarded.state).toMatchObject({ holding: false, problem: 'no-guard' }); expect(unguarded.state.waking).toBeUndefined();
  const c = new Fake(); const quitting = bare(c); await quitting.m.suspend(); expect(quitting.m.state.waking).toBe(true);
  await quitting.m.stop(); expect(quitting.m.state.waking).toBeUndefined();
});
test('without a helper a sleep changes nothing, and nothing is left waking', async () => {
  const f = new Fake(); f.available = false; const { m } = bare(f); await m.start(); await m.suspend();
  expect(m.state).toMatchObject({ cable: 'unavailable', holding: false, problem: 'helper-missing' }); expect(m.state.waking).toBeUndefined();
  await m.resume(); await m.tick(); expect(m.state.waking).toBeUndefined(); expect(f.calls).toEqual([]);
});

test('the wake constants', () => { expect([AWAKE_BY_FLOW_MS, WAKE_RETRY_MS, WAKE_WINDOW_MS]).toEqual([30000, 2000, 30000]); expect(REPORT_GAP_MS).toBe(2000); });

test('flow reported before the sleep does not count after the wake: the take-hold waits for a report after it, and a second more', async () => {
  const f = new Fake(); f.sessionsNow = [spotify()]; const { m, at } = make(f); await m.start(); await at(0, eng(true));
  await m.suspend(); await m.resume();
  await at(1500); expect(f.cable).toBe('off');
  await at(2000, eng(true)); expect(f.cable).toBe('off');
  await at(2900); expect(f.cable).toBe('off');
  await at(3100); expect(f.cable).toBe('on'); expect(m.state.holding).toBe(true); expect(m.state.waking).toBeUndefined();
});

test('asleep, an engine that keeps passing audio for 30 s counts as a wake, told once', async () => {
  const f = new Fake(); f.sessionsNow = [spotify()]; const events: string[] = []; let t = 0;
  const m = new RoutingManager(f, { routedApps: () => ['spotify.exe'], enabled: () => true, now: () => t, events: (e) => { events.push(e); } });
  await m.start(); m.onEngine(eng(true)); await m.tick(); await m.suspend(); f.calls.length = 0;
  for (t = 500; t <= 30000; t += 500) await m.tick();
  expect(f.calls).toEqual([]); expect(m.state.waking).toBe(true);
  for (t = 30000; t < 60000; t += 500) { m.onEngine(eng(true)); await m.tick(); }
  expect(f.calls).toEqual([]); expect(m.state.waking).toBe(true);
  for (; t <= 62000; t += 500) { m.onEngine(eng(true)); await m.tick(); }
  expect(f.cable).toBe('on'); expect(m.state.holding).toBe(true); expect(m.state.waking).toBeUndefined();
  expect(events.filter((e) => e.includes('taken as awake'))).toEqual(['Windows said it was going to sleep, but the engine has passed audio for 30 s since: taken as awake']);
  expect(events).toContain('took hold of the cable: Windows has woken up');
  await m.resume(); expect(m.state.holding).toBe(true);
});
test('a real sleep is not taken for an engine that ran on: the 30 s count only runs on reports that keep coming', async () => {
  const f = new Fake(); f.sessionsNow = [spotify()]; const events: string[] = []; let t = 0;
  const m = new RoutingManager(f, { routedApps: () => ['spotify.exe'], enabled: () => true, now: () => t, events: (e) => { events.push(e); } });
  await m.start(); for (t = 0; t <= 1000; t += 500) { m.onEngine(eng(true)); await m.tick(); }
  t = 1000; await m.suspend(); f.calls.length = 0;
  for (t = 1500; t <= 2000; t += 500) { m.onEngine(eng(true)); await m.tick(); }
  t = 3602000; await m.tick();
  for (t = 3602000; t <= 3605000; t += 500) { m.onEngine(eng(true)); await m.tick(); }
  expect(f.calls).toEqual([]); expect(events.some((e) => e.includes('taken as awake'))).toBe(false); expect(m.state.waking).toBe(true);
  await m.resume(); for (t = 3605500; t <= 3607000; t += 500) { m.onEngine(eng(true)); await m.tick(); }
  expect(m.state.holding).toBe(true); expect(events).toContain('took hold of the cable: Windows has woken up');
  expect(events.some((e) => e.includes('taken as awake'))).toBe(false);
});

test('for 30 s after a wake a refused take-hold is tried every 2 s and the state stays waking; then every 30 s, naming the problem', async () => {
  const f = new Fake(); f.sessionsNow = [spotify()]; const { m, at } = make(f); await m.start(); await at(0, eng(true));
  await m.suspend(); f.fallback = null;
  await m.resume(); await at(0, eng(true)); f.order.length = 0;
  const tries = () => f.order.filter((c) => c === 'status').length;
  for (let t = 500; t <= 29500; t += 500) await at(t, eng(true));
  expect(tries()).toBe(15);
  expect(m.state).toMatchObject({ holding: false, problem: 'no-speakers', waking: true });
  f.order.length = 0;
  for (let t = 30000; t <= 60500; t += 500) await at(t, eng(true));
  expect(tries()).toBe(1); expect(m.state.waking).toBeUndefined(); expect(m.state.problem).toBe('no-speakers');
  f.fallback = 'Speakers'; await at(61000, eng(true));
  expect(m.state).toMatchObject({ holding: true, problem: null });
});

test('a take-hold that works inside the 30 s ends waking at once, and a let-go for no speakers after it waits the 30 s retry', async () => {
  const f = new Fake(); f.sessionsNow = [spotify()]; const { m, at } = make(f); await m.start(); await at(0, eng(true));
  await m.suspend(); await m.resume(); await at(0, eng(true)); await at(1000, eng(true));
  expect(m.state.holding).toBe(true); expect(m.state.waking).toBeUndefined();
  f.fallback = null; f.order.length = 0;
  for (let t = 1500; t <= 20000; t += 500) await at(t, eng(true));
  expect(m.state).toMatchObject({ holding: false, problem: 'no-speakers' }); expect(m.state.waking).toBeUndefined();
  expect(f.order.filter((c) => c === 'status').length).toBe(0);
});

test('a refusal inside the 30 s after a wake is tried again after 2 s even once a take-hold has worked', async () => {
  const f = new Fake(); f.sessionsNow = [spotify()]; const { m, at } = make(f); await m.start(); await at(0, eng(true));
  await m.suspend(); await m.resume(); await at(0, eng(true)); await at(1000, eng(true));
  expect(m.state.holding).toBe(true);
  await at(1500, eng(false)); await at(4500, eng(false)); expect(m.state.holding).toBe(false);
  f.fallback = null; await at(5000, eng(true)); f.order.length = 0;
  const tries = () => f.order.filter((c) => c === 'status').length;
  await at(6000, eng(true)); expect(tries()).toBe(1); expect(m.state.problem).toBe('no-speakers');
  await at(7500, eng(true)); expect(tries()).toBe(1);
  await at(8000, eng(true)); expect(tries()).toBe(2);
});
test('a take-hold after a wake that works on a quick retry is told as the wake', async () => {
  const f = new Fake(); f.sessionsNow = [spotify()]; const events: string[] = []; let t = 0;
  const m = new RoutingManager(f, { routedApps: () => ['spotify.exe'], enabled: () => true, now: () => t, events: (e) => { events.push(e); } });
  await m.start(); m.onEngine(eng(true)); await m.tick(); await m.suspend(); f.fallback = null; await m.resume();
  for (t = 0; t <= 1000; t += 500) { m.onEngine(eng(true)); await m.tick(); }
  expect(m.state.holding).toBe(false); f.fallback = 'Speakers';
  for (; t <= 3000; t += 500) { m.onEngine(eng(true)); await m.tick(); }
  expect(m.state.holding).toBe(true); expect(events[events.length - 1]).toBe('took hold of the cable: Windows has woken up');
});

// The whole-step review of recording and settings, I-3: an input other than VB-CABLE chosen under "Music comes from"
// left Spotify sent into a cable nothing listened to. Routing sends nothing into the cable while the engine listens to
// another input, and takes the cable again once it listens to the cable.

test('an input other than the cable lets go (routes cleared, then the cable off) and takes nothing; back on the cable it takes hold once the engine flows', async () => {
  const f = new Fake(); f.sessionsNow = [spotify()]; let cable = true; const clock = { t: 0 }; const events: string[] = [];
  const m = new RoutingManager(f, { routedApps: () => ['spotify.exe'], enabled: () => true, cableInput: () => cable, now: () => clock.t, log: () => {}, events: (e) => events.push(e) });
  await m.start(); m.onEngine(eng(true)); await m.tick(); expect(f.calls).toContain('set 10');
  f.calls.length = 0; cable = false; clock.t = 500; await m.tick();
  expect(f.calls).toEqual(['clear 10', 'off']); expect(m.state).toEqual({ cable: 'off', holding: false, apps: [], problem: null });
  f.sessionsNow = [spotify()]; // its route cleared, Spotify plays on the speakers again
  // Not even the thirty-second retry takes the cable while another input is heard, and nothing is named a problem.
  for (clock.t = 1000; clock.t <= 70000; clock.t += 500) { m.onEngine(eng(true)); await m.tick(); }
  expect(f.calls).toEqual(['clear 10', 'off']); expect(m.state.problem).toBeNull();
  cable = true; clock.t = 70500; await m.tick();
  expect(f.cable).toBe('on'); expect(m.state).toMatchObject({ holding: true, problem: null });
  clock.t = 72500; await m.tick(); expect(f.calls).toContain('set 10');
  expect(events.filter((e) => !e.startsWith('cleared'))).toEqual([
    'took hold of the cable: MiniDJ started', 'let go of the cable: MiniDJ listens to another input than the cable', 'took hold of the cable: MiniDJ listens to the cable again',
  ]);
});

test('started while the engine listens to another input, routing never switches the cable on, and switches off a cable it finds on', async () => {
  const f = new Fake(); f.cable = 'on'; f.sessionsNow = [spotify()]; const clock = { t: 0 };
  const m = new RoutingManager(f, { routedApps: () => ['spotify.exe'], enabled: () => true, cableInput: () => false, now: () => clock.t, log: () => {} });
  await m.start(); expect(f.calls).toEqual(['off']);
  for (clock.t = 500; clock.t <= 40000; clock.t += 500) { m.onEngine(eng(true)); await m.tick(); }
  expect(f.calls).toEqual(['off']); expect(m.state).toEqual({ cable: 'off', holding: false, apps: [], problem: null });
});

test('another input chosen while the engine has stopped takes nothing when the engine flows again', async () => {
  const f = new Fake(); let cable = true; const clock = { t: 0 };
  const m = new RoutingManager(f, { routedApps: () => ['spotify.exe'], enabled: () => true, cableInput: () => cable, now: () => clock.t, log: () => {} });
  await m.start(); m.onEngine(eng(true)); await m.tick();
  clock.t = 500; m.onEngine(null); await m.tick(); expect(f.cable).toBe('off');
  cable = false; f.calls.length = 0;
  for (clock.t = 1000; clock.t <= 10000; clock.t += 500) { m.onEngine(eng(true)); await m.tick(); }
  expect(f.calls).toEqual([]); expect(m.state.holding).toBe(false);
});

// Review of pull request #1: an app unticked while MiniDJ held the cable kept its route into the cable, so
// its sound went on through MiniDJ (its effects, a recording and Go Live), also after a quit.
/** As Windows does for an app that follows: a cleared route puts the app's sessions back on its own device. */
class Moves extends Fake { override async routeClear(pid: number) { const r = await super.routeClear(pid); for (const s of this.sessionsNow) if (s.pid === pid && s.deviceId === 'cable') { s.deviceId = 'spk'; s.device = 'Speakers'; } return r; } }
test('an app unticked while MiniDJ holds the cable goes back to its own device on the next poll, and is cleared once', async () => {
  const f = new Moves(); f.sessionsNow = [spotify()]; const apps = ['spotify.exe'];
  const { m, at } = make(f, apps); await m.start(); await at(0, eng(true)); await at(2000, eng(true));
  expect(f.sessionsNow[0]!.deviceId).toBe('cable');
  apps.length = 0; f.calls.length = 0;
  await at(4000, eng(true));
  expect(f.calls).toEqual(['clear 10']); expect(f.sessionsNow[0]!.deviceId).toBe('spk');
  expect(m.state).toMatchObject({ holding: true, apps: [], problem: null });
  await at(6000, eng(true)); await at(8000, eng(true));
  expect(f.calls).toEqual(['clear 10']);
});
test('an app ticked again after being unticked is routed again, and cleared again when unticked', async () => {
  const f = new Moves(); f.sessionsNow = [spotify()]; const apps = ['spotify.exe'];
  const { m, at } = make(f, apps); await m.start(); await at(0, eng(true)); await at(2000, eng(true));
  apps.length = 0; await at(4000, eng(true));
  apps.push('spotify.exe'); f.calls.length = 0; await at(6000, eng(true));
  expect(f.calls).toEqual(['set 10']);
  apps.length = 0; await at(8000, eng(true));
  expect(f.calls).toEqual(['set 10', 'clear 10']);
});
test('an app that is not ticked but plays into the cable, by a route Windows remembered, goes back to its own device', async () => {
  const f = new Moves(); f.sessionsNow = [spotify(), { pid: 12, exe: 'Discord.exe', device: 'CABLE Input', deviceId: 'cable', active: true }];
  const { m, at } = make(f); await m.start(); await at(0, eng(true)); await at(2000, eng(true));
  expect(f.calls).toContain('clear 12'); expect(f.calls).not.toContain('set 12');
  expect(f.sessionsNow[1]!.deviceId).toBe('spk');
  expect(m.state).toMatchObject({ holding: true, apps: ['Spotify.exe'] });
});
test('quitting right after an app is unticked still clears the route MiniDJ gave it', async () => {
  const f = new Fake(); f.sessionsNow = [spotify()]; const apps = ['spotify.exe'];
  const { m, at } = make(f, apps); await m.start(); await at(0, eng(true)); await at(2000, eng(true));
  apps.length = 0; f.calls.length = 0;
  await m.stop();
  expect(f.calls).toEqual(['clear 10', 'off']);
});
