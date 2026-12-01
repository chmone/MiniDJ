import { EventEmitter } from 'node:events';
import { afterEach, beforeEach, expect, test, vi } from 'vitest';
import { formatLiveDuration, GoLive, type GoLiveDeps } from '../../../../src/main/stream/goLive';
import type { TunnelStart } from '../../../../src/main/stream/tunnel';
import { SegmentStore } from '../../../../src/stream/hls';
import { DEFAULT_STREAM, type LiveState, type StreamSettings } from '../../../../src/shared/stream';

const U1 = 'https://first-link.trycloudflare.com', U2 = 'https://second-link.trycloudflare.com', LAN = '192.168.1.23';
const LAN_URL = 'http://192.168.1.23:47474/';
/** A valid 256 kbps segment of the given epoch. */
const seg = (epoch: number, index = 0, extra: Record<string, unknown> = {}) => {
  const bytes = new Uint8Array(32256); for (let o = 0; o < bytes.length; o += 768) bytes.set([0xff, 0xfb, 0xd4, 0x44], o);
  return { epoch, index, kbps: 256, gap: false, bytes, tapDropped: 0, ...extra };
};
class FakeServer extends EventEmitter {
  startLoopback = vi.fn(async () => 40001); setLan = vi.fn(async (a: string | null) => (a ? 47474 : null)); setInfo = vi.fn(); close = vi.fn(async () => {});
}
class FakeTunnel extends EventEmitter {
  answers: (TunnelStart | Promise<TunnelStart>)[] = []; lastLines: string[] = [];
  start = vi.fn(async (_url: string) => this.answers.shift() ?? new Promise<TunnelStart>(() => {})); stop = vi.fn(async () => {});
}
function harness(settings: Partial<StreamSettings> = {}) {
  const tunnel = new FakeTunnel(); const servers: FakeServer[] = []; const stores: SegmentStore[] = []; const states: LiveState[] = [];
  let address: string | null = LAN; const s = { ...DEFAULT_STREAM, ...settings };
  const deps = { makeStore: vi.fn(() => { const st = new SegmentStore(); stores.push(st); return st; }), makeServer: vi.fn(() => { const sv = new FakeServer(); servers.push(sv); return sv; }),
    tunnel, engineStream: vi.fn(), lanAddress: vi.fn(() => address), copy: vi.fn(), showPanel: vi.fn(), settings: () => s, publish: (st: LiveState) => states.push(st), log: vi.fn(), now: () => Date.now() };
  const g = new GoLive(deps as unknown as GoLiveDeps);
  return { g, deps, tunnel, servers, stores, states, s, setAddress: (a: string | null) => { address = a; }, logs: () => deps.log.mock.calls.map((c) => c[0] as string) };
}
/** A tunnel answer the test resolves when it wants. */
function held(): { promise: Promise<TunnelStart>; resolve: (r: TunnelStart) => void } {
  let resolve!: (r: TunnelStart) => void; const promise = new Promise<TunnelStart>((r) => { resolve = r; }); return { promise, resolve };
}
beforeEach(() => vi.useFakeTimers()); afterEach(() => vi.useRealTimers());

test('Go Live starts the encoder, the loopback socket and the tunnel, opens the panel, and copies the public link once it is ready', async () => {
  const h = harness(); h.tunnel.answers.push({ ok: true, url: U1, ms: 4200 });
  h.g.start(); expect(h.g.state.status).toBe('starting');
  await vi.advanceTimersByTimeAsync(0);
  expect(h.deps.showPanel).toHaveBeenCalledTimes(1); expect(h.deps.engineStream).toHaveBeenCalledWith(256);
  expect(h.tunnel.start).toHaveBeenCalledWith('http://127.0.0.1:40001'); expect(h.servers[0]!.setInfo).toHaveBeenCalledWith({ dj: 'MiniDJ', cap: 25 });
  expect(h.g.state).toEqual({ status: 'live', url: U1, lanUrl: null, listeners: 0, problem: null }); expect(h.g.loopbackUrl).toBe('http://127.0.0.1:40001/');
  expect(h.deps.copy.mock.calls).toEqual([[U1]]);
  expect(h.logs()).toEqual(['Go Live: starting', expect.stringMatching(/^Go Live: the public link is up \(\d+ ms\)$/)]);
  expect(h.states.at(-1)).toEqual(h.g.state);
});

test('with the Wi-Fi switch on, the Wi-Fi link works at once, and is the one copied when the tunnel fails', async () => {
  const h = harness({ lan: true }); const answer = held(); h.tunnel.answers.push(answer.promise);
  h.g.start(); await vi.advanceTimersByTimeAsync(0);
  expect(h.servers[0]!.setLan).toHaveBeenCalledWith(LAN);
  expect(h.g.state).toEqual({ status: 'starting', url: null, lanUrl: LAN_URL, listeners: 0, problem: null }); expect(h.deps.copy).not.toHaveBeenCalled();
  answer.resolve({ ok: false, problem: 'tunnel-failed', detail: 'ERR x <address>' }); await vi.advanceTimersByTimeAsync(0);
  expect(h.g.state).toEqual({ status: 'live', url: null, lanUrl: LAN_URL, listeners: 0, problem: 'tunnel-failed' });
  expect(h.deps.copy.mock.calls).toEqual([[LAN_URL]]);
  expect(h.logs()).toContain('Go Live: sharing on the Wi-Fi'); expect(h.logs()).toContain('Go Live: the public link could not be made: tunnel-failed (ERR x <address>)');
});

test('without the Wi-Fi link, a failed tunnel fails Go Live and ends everything', async () => {
  const h = harness(); h.tunnel.answers.push({ ok: false, problem: 'tunnel-timeout', detail: null });
  h.g.start(); await vi.advanceTimersByTimeAsync(0);
  expect(h.g.state).toEqual({ status: 'failed', url: null, lanUrl: null, listeners: 0, problem: 'tunnel-timeout' });
  expect(h.deps.engineStream).toHaveBeenLastCalledWith(null); expect(h.servers[0]!.close).toHaveBeenCalled(); expect(h.deps.copy).not.toHaveBeenCalled();
  const m = harness(); m.tunnel.answers.push({ ok: false, problem: 'tunnel-missing', detail: null });
  m.g.start(); await vi.advanceTimersByTimeAsync(0);
  expect(m.g.state.status).toBe('failed'); expect(m.logs()).toContain('Go Live: the public link could not be made: tunnel-missing');
});

test('Stop after a failed Go Live clears the failure at once and leaves everything as it was before Go Live', async () => {
  for (const wifiOnly of [false, true]) {
    const h = harness();
    if (wifiOnly) h.setAddress(null); else h.tunnel.answers.push({ ok: false, problem: 'tunnel-timeout', detail: null });
    h.g.start({ wifiOnly }); await vi.advanceTimersByTimeAsync(0);
    expect(h.g.state).toMatchObject({ status: 'failed', problem: wifiOnly ? 'no-network' : 'tunnel-timeout' });
    const calls = { engine: h.deps.engineStream.mock.calls.length, close: h.servers[0]!.close.mock.calls.length, tunnelStop: h.tunnel.stop.mock.calls.length };
    const published = h.states.length;
    h.g.stop();
    expect(h.g.state).toEqual({ status: 'off', url: null, lanUrl: null, listeners: 0, problem: null });
    expect(h.states.slice(published)).toEqual([{ status: 'off', url: null, lanUrl: null, listeners: 0, problem: null }]);
    // Everything had already ended with the failure: Stop starts nothing and ends nothing more.
    await vi.advanceTimersByTimeAsync(4000);
    expect({ engine: h.deps.engineStream.mock.calls.length, close: h.servers[0]!.close.mock.calls.length, tunnelStop: h.tunnel.stop.mock.calls.length }).toEqual(calls);
    expect(h.tunnel.start).toHaveBeenCalledTimes(wifiOnly ? 0 : 1); expect(h.deps.makeServer).toHaveBeenCalledTimes(1);
    // Go Live afterwards starts afresh.
    h.setAddress(LAN); h.tunnel.answers.push({ ok: true, url: U1, ms: 300 }); h.g.start(); await vi.advanceTimersByTimeAsync(0);
    expect(h.g.state).toMatchObject({ status: 'live', url: U1, problem: null }); expect(h.deps.makeServer).toHaveBeenCalledTimes(2);
  }
});

test('each failure says whose it is: Cloudflare busy making links (429) is its own fault; MiniDJ failing to start its server is not Cloudflare\'s', async () => {
  const BUSY = 'quick tunnel provisioning failed with status 429';
  const b = harness(); b.tunnel.answers.push({ ok: false, problem: 'tunnel-busy', detail: BUSY });
  b.g.start(); await vi.advanceTimersByTimeAsync(0);
  expect(b.g.state).toEqual({ status: 'failed', url: null, lanUrl: null, listeners: 0, problem: 'tunnel-busy' });
  expect(b.logs()).toContain(`Go Live: the public link could not be made: tunnel-busy (${BUSY})`);
  const w = harness({ lan: true }); w.tunnel.answers.push({ ok: false, problem: 'tunnel-busy', detail: BUSY });
  w.g.start(); await vi.advanceTimersByTimeAsync(0);
  expect(w.g.state).toEqual({ status: 'live', url: null, lanUrl: LAN_URL, listeners: 0, problem: 'tunnel-busy' });
  const s = harness(); s.deps.makeServer.mockImplementation(() => { const sv = new FakeServer(); sv.startLoopback.mockRejectedValue(new Error('listen EACCES 127.0.0.1')); s.servers.push(sv); return sv; });
  s.g.start(); await vi.advanceTimersByTimeAsync(0);
  expect(s.g.state).toEqual({ status: 'failed', url: null, lanUrl: null, listeners: 0, problem: 'stream-failed' });
  expect(s.tunnel.start).not.toHaveBeenCalled(); expect(s.deps.engineStream).toHaveBeenLastCalledWith(null);
  for (const line of s.logs()) expect(line).not.toMatch(/127\.0\.0\.1/);
});

test('Go Live again while live on the Wi-Fi alone takes the last fault away while the new try runs', async () => {
  const h = harness({ lan: true }); h.tunnel.answers.push({ ok: false, problem: 'tunnel-failed', detail: null });
  h.g.start(); await vi.advanceTimersByTimeAsync(0);
  expect(h.g.state).toMatchObject({ status: 'live', url: null, problem: 'tunnel-failed' });
  const answer = held(); h.tunnel.answers.push(answer.promise);
  h.g.start(); await vi.advanceTimersByTimeAsync(0);
  expect(h.g.state).toEqual({ status: 'live', url: null, lanUrl: LAN_URL, listeners: 0, problem: null }); expect(h.states.at(-1)).toEqual(h.g.state);
  answer.resolve({ ok: false, problem: 'tunnel-busy', detail: null }); await vi.advanceTimersByTimeAsync(0);
  expect(h.g.state).toMatchObject({ status: 'live', url: null, problem: 'tunnel-busy' });
});

test('Share on this Wi-Fi instead goes live on the Wi-Fi alone', async () => {
  const h = harness(); h.tunnel.answers.push({ ok: false, problem: 'tunnel-timeout', detail: null });
  h.g.start(); await vi.advanceTimersByTimeAsync(0); expect(h.g.state.status).toBe('failed');
  h.s.lan = true; h.g.start({ wifiOnly: true }); await vi.advanceTimersByTimeAsync(0);
  expect(h.tunnel.start).toHaveBeenCalledTimes(1);
  expect(h.g.state).toEqual({ status: 'live', url: null, lanUrl: LAN_URL, listeners: 0, problem: null }); expect(h.deps.copy.mock.calls).toEqual([[LAN_URL]]);
  const n = harness({ lan: true }); n.setAddress(null); n.g.start({ wifiOnly: true }); await vi.advanceTimersByTimeAsync(0);
  expect(n.g.state).toEqual({ status: 'failed', url: null, lanUrl: null, listeners: 0, problem: 'no-network' });
});

test('Go Live again while live without a public link tries only the tunnel, and copies the link it makes', async () => {
  const h = harness({ lan: true }); h.g.start({ wifiOnly: true }); await vi.advanceTimersByTimeAsync(0);
  expect(h.g.state.status).toBe('live');
  h.tunnel.answers.push({ ok: true, url: U1, ms: 300 }); h.g.start(); await vi.advanceTimersByTimeAsync(0);
  expect(h.tunnel.start).toHaveBeenCalledTimes(1); expect(h.deps.makeServer).toHaveBeenCalledTimes(1);
  expect(h.g.state).toMatchObject({ status: 'live', url: U1, lanUrl: LAN_URL, problem: null });
  expect(h.deps.copy.mock.calls).toEqual([[LAN_URL], [U1]]);
});

test('the program ending while live drops the link and tries again at once, after 5 s and after 15 s; the new link is shown, not copied, until it is copied', async () => {
  const h = harness(); h.tunnel.answers.push({ ok: true, url: U1, ms: 300 }); h.g.start(); await vi.advanceTimersByTimeAsync(0);
  h.tunnel.answers.push({ ok: false, problem: 'tunnel-failed', detail: null }, { ok: false, problem: 'tunnel-failed', detail: null }, { ok: true, url: U2, ms: 300 });
  h.tunnel.emit('exit', 1); await vi.advanceTimersByTimeAsync(0);
  expect(h.g.state).toMatchObject({ status: 'live', url: null, problem: 'link-dropped' }); expect(h.tunnel.start).toHaveBeenCalledTimes(2);
  await vi.advanceTimersByTimeAsync(4900); expect(h.tunnel.start).toHaveBeenCalledTimes(2);
  await vi.advanceTimersByTimeAsync(200); expect(h.tunnel.start).toHaveBeenCalledTimes(3);
  await vi.advanceTimersByTimeAsync(15000); expect(h.tunnel.start).toHaveBeenCalledTimes(4);
  h.g.onSegment(seg(7)); // sound, so the warning shown is the link's
  expect(h.g.state).toMatchObject({ status: 'live', url: U2, problem: 'link-changed' }); expect(h.deps.copy.mock.calls).toEqual([[U1]]);
  h.g.copyLink('public'); expect(h.deps.copy.mock.calls).toEqual([[U1], [U2]]); expect(h.g.state.problem).toBeNull();
  expect(h.logs()).toContain('Go Live: the public link dropped; making a new one');
});

// The public link's program loses its connection to Cloudflare (an internet drop) but keeps running and its link.
test('a few seconds without a connection says link-dropped and keeps the link; plain LIVE comes back with the connection; a blip says nothing; nothing is logged', async () => {
  const h = harness(); h.tunnel.answers.push({ ok: true, url: U1, ms: 300 }); h.g.start(); await vi.advanceTimersByTimeAsync(0);
  let n = 0; const wait = async (ms: number) => { for (let t = 0; t < ms; t += 500) { h.g.onSegment(seg(7, n++)); await vi.advanceTimersByTimeAsync(500); } };
  await wait(2000); const logged = h.logs().length; const published = h.states.length;
  h.tunnel.emit('connection', false); await wait(3000); h.tunnel.emit('connection', true); await wait(3000);
  expect(h.states.slice(published).map((s) => s.problem)).not.toContain('link-dropped');
  h.tunnel.emit('connection', false); await wait(4500); expect(h.g.state.problem).toBeNull();
  await wait(1500); expect(h.g.state).toEqual({ status: 'live', url: U1, lanUrl: null, listeners: 0, problem: 'link-dropped' });
  await wait(30000); expect(h.g.state.problem).toBe('link-dropped');
  // Nothing is restarted: the program reconnects by itself, with the same link.
  expect(h.tunnel.start).toHaveBeenCalledTimes(1); expect(h.tunnel.stop).not.toHaveBeenCalled();
  h.tunnel.emit('connection', true); expect(h.g.state).toEqual({ status: 'live', url: U1, lanUrl: null, listeners: 0, problem: null });
  expect(h.states.at(-1)).toEqual(h.g.state); expect(h.deps.copy.mock.calls).toEqual([[U1]]);
  expect(h.logs().length).toBe(logged);
});

test('link-dropped from a lost connection sits above no-sound (R-p11), and counts only while the public link is up', async () => {
  const h = harness(); h.tunnel.answers.push({ ok: true, url: U1, ms: 300 }); h.g.start(); await vi.advanceTimersByTimeAsync(0);
  h.tunnel.emit('connection', false); await vi.advanceTimersByTimeAsync(6000);
  expect(h.g.state.problem).toBe('link-dropped');
  h.tunnel.emit('connection', true); expect(h.g.state.problem).toBe('no-sound');
  // On the Wi-Fi alone, or with a failed tunnel, there is no public link to lose.
  const w = harness({ lan: true }); w.g.start({ wifiOnly: true }); await vi.advanceTimersByTimeAsync(0);
  w.tunnel.emit('connection', false); for (let i = 0; i < 12; i++) { w.g.onSegment(seg(7, i)); await vi.advanceTimersByTimeAsync(500); }
  expect(w.g.state).toMatchObject({ status: 'live', problem: null });
  // While a new link is being made after the program ended, and once it is up, an old 'no connection' does not count.
  const r = harness(); r.tunnel.answers.push({ ok: true, url: U1, ms: 300 }); r.g.start(); await vi.advanceTimersByTimeAsync(0);
  const held2 = held(); r.tunnel.answers.push(held2.promise);
  r.tunnel.emit('exit', 1); await vi.advanceTimersByTimeAsync(0); r.tunnel.emit('connection', false);
  held2.resolve({ ok: true, url: U2, ms: 300 });
  for (let i = 0; i < 14; i++) { r.g.onSegment(seg(7, i)); await vi.advanceTimersByTimeAsync(500); }
  expect(r.g.state).toMatchObject({ status: 'live', url: U2, problem: 'link-changed' });
  // After Stop, nothing.
  r.g.stop(); r.tunnel.emit('connection', false); await vi.advanceTimersByTimeAsync(7000); expect(r.g.state).toEqual({ status: 'off', url: null, lanUrl: null, listeners: 0, problem: null });
});

test('after the third failed try, the stream goes on on the Wi-Fi if it is on, else it fails', async () => {
  for (const lan of [true, false]) {
    const h = harness({ lan }); h.tunnel.answers.push({ ok: true, url: U1, ms: 300 }); h.g.start(); await vi.advanceTimersByTimeAsync(0);
    for (let i = 0; i < 3; i++) h.tunnel.answers.push({ ok: false, problem: 'tunnel-failed', detail: null });
    h.tunnel.emit('exit', 1); await vi.advanceTimersByTimeAsync(21000);
    expect(h.tunnel.start).toHaveBeenCalledTimes(4);
    if (lan) expect(h.g.state).toMatchObject({ status: 'live', url: null, lanUrl: LAN_URL, problem: 'tunnel-failed' });
    else expect(h.g.state).toEqual({ status: 'failed', url: null, lanUrl: null, listeners: 0, problem: 'tunnel-failed' });
  }
});

test('5 s without a segment says no-sound, which clears when segments come back', async () => {
  const h = harness(); h.tunnel.answers.push({ ok: true, url: U1, ms: 300 }); h.g.start(); await vi.advanceTimersByTimeAsync(0);
  h.g.onSegment(seg(7));
  await vi.advanceTimersByTimeAsync(4900); expect(h.g.state.problem).toBeNull();
  await vi.advanceTimersByTimeAsync(200); expect(h.g.state.problem).toBe('no-sound');
  h.g.onSegment(seg(7, 1)); expect(h.g.state.problem).toBeNull();
});

test('segments are checked and stored; an encoder that starts again, or a stream that fell behind, is logged once per Go Live', async () => {
  const h = harness(); h.tunnel.answers.push({ ok: true, url: U1, ms: 300 }); h.g.start(); await vi.advanceTimersByTimeAsync(0);
  h.g.onSegment({}); h.g.onSegment(seg(0)); expect(h.stores[0]!.count).toBe(0);
  h.g.onSegment(seg(7)); h.g.onSegment(seg(7, 1)); expect(h.stores[0]!.count).toBe(2);
  const encoder = 'Go Live: the encoder started again; listeners heard a short gap', behind = 'Go Live: the stream fell behind the music; listeners heard a gap';
  h.g.onSegment(seg(8)); h.g.onSegment(seg(9));
  expect(h.logs().filter((l) => l === encoder)).toHaveLength(1);
  h.g.onSegment(seg(9, 1, { tapDropped: 4800 })); h.g.onSegment(seg(9, 2, { gap: true }));
  expect(h.logs().filter((l) => l === behind)).toHaveLength(1);
  h.g.stop(); await vi.advanceTimersByTimeAsync(3100);
  h.tunnel.answers.push({ ok: true, url: U2, ms: 300 }); h.g.start(); await vi.advanceTimersByTimeAsync(0);
  h.g.onSegment(seg(20)); h.g.onSegment(seg(21)); h.g.onSegment(seg(21, 1, { gap: true }));
  expect(h.logs().filter((l) => l === encoder)).toHaveLength(2); expect(h.logs().filter((l) => l === behind)).toHaveLength(2);
});

test('a new quality restarts the encoder without calling it a restart', async () => {
  const h = harness(); h.tunnel.answers.push({ ok: true, url: U1, ms: 300 }); h.g.start(); await vi.advanceTimersByTimeAsync(0);
  h.g.onSegment(seg(7)); h.s.kbps = 320; h.g.onSettings({ ...h.s }, { ...h.s, kbps: 256 });
  expect(h.deps.engineStream).toHaveBeenLastCalledWith(320);
  const b = new Uint8Array(40320); for (let o = 0; o < b.length; o += 960) b.set([0xff, 0xfb, 0xe4, 0x44], o);
  h.g.onSegment({ epoch: 8, index: 0, kbps: 320, gap: false, bytes: b, tapDropped: 0 });
  expect(h.stores[0]!.count).toBe(2); expect(h.logs().some((l) => l.includes('encoder started again'))).toBe(false);
});

test('Stop puts the end in the playlist at once, shows off, and ends the tunnel and the sockets 3 s later', async () => {
  const h = harness(); h.tunnel.answers.push({ ok: true, url: U1, ms: 300 }); h.g.start(); await vi.advanceTimersByTimeAsync(0);
  h.servers[0]!.emit('listeners', 2); h.servers[0]!.emit('listeners', 1); await vi.advanceTimersByTimeAsync(12000);
  h.g.stop();
  expect(h.stores[0]!.ended).toBe(true); expect(h.g.state).toEqual({ status: 'off', url: null, lanUrl: null, listeners: 0, problem: null }); expect(h.deps.engineStream).toHaveBeenLastCalledWith(null);
  await vi.advanceTimersByTimeAsync(2900); expect(h.tunnel.stop).not.toHaveBeenCalled(); expect(h.servers[0]!.close).not.toHaveBeenCalled();
  await vi.advanceTimersByTimeAsync(200); expect(h.tunnel.stop).toHaveBeenCalledTimes(1); expect(h.servers[0]!.close).toHaveBeenCalledTimes(1);
  expect(h.logs()).toContain('Go Live: stopped after 12 s; at most 2 listeners at once');
});

test('quality, room, name and the Wi-Fi switch apply while live', async () => {
  const h = harness(); h.tunnel.answers.push({ ok: true, url: U1, ms: 300 }); h.g.start(); await vi.advanceTimersByTimeAsync(0);
  const was = { ...h.s };
  h.s.kbps = 320; h.g.onSettings({ ...h.s }, was); expect(h.deps.engineStream).toHaveBeenLastCalledWith(320);
  h.g.onSettings({ ...h.s, cap: 30, dj: 'DJ Kat' }, { ...h.s }); expect(h.servers[0]!.setInfo).toHaveBeenLastCalledWith({ dj: 'DJ Kat', cap: 30 });
  h.g.onSettings({ ...h.s, lan: true }, { ...h.s }); await vi.advanceTimersByTimeAsync(0);
  expect(h.servers[0]!.setLan).toHaveBeenLastCalledWith(LAN); expect(h.g.state.lanUrl).toBe(LAN_URL);
  h.g.onSettings({ ...h.s, lan: false }, { ...h.s, lan: true }); await vi.advanceTimersByTimeAsync(0);
  expect(h.servers[0]!.setLan).toHaveBeenLastCalledWith(null); expect(h.g.state.lanUrl).toBeNull(); expect(h.logs()).toContain('Go Live: stopped sharing on the Wi-Fi');
  expect(h.g.state.status).toBe('live');
  const w = harness({ lan: true }); w.g.start({ wifiOnly: true }); await vi.advanceTimersByTimeAsync(0);
  w.g.onSettings({ ...w.s, lan: false }, { ...w.s }); await vi.advanceTimersByTimeAsync(0);
  expect(w.g.state.status).toBe('off'); expect(w.stores[0]!.ended).toBe(true);
  const off = harness(); off.g.onSettings({ ...off.s, kbps: 128 }, off.s); expect(off.deps.engineStream).not.toHaveBeenCalled();
});

test('the listener count follows the server', async () => {
  const h = harness(); h.tunnel.answers.push({ ok: true, url: U1, ms: 300 }); h.g.start(); await vi.advanceTimersByTimeAsync(0);
  h.servers[0]!.emit('listeners', 3); expect(h.g.state.listeners).toBe(3); expect(h.states.at(-1)!.listeners).toBe(3);
});

test('Go Live pressed during the 3 s after Stop shows starting at once and starts once the end is done, with a new store and link', async () => {
  const h = harness(); h.tunnel.answers.push({ ok: true, url: U1, ms: 300 }); h.g.start(); await vi.advanceTimersByTimeAsync(0);
  h.g.stop(); await vi.advanceTimersByTimeAsync(1000);
  h.tunnel.answers.push({ ok: true, url: U2, ms: 300 }); h.g.start(); await vi.advanceTimersByTimeAsync(0);
  // Seen at once (GOING LIVE on the HUD, Stop the stream in the menus); nothing new runs until the last stream has ended.
  expect(h.deps.makeServer).toHaveBeenCalledTimes(1); expect(h.g.state).toEqual({ status: 'starting', url: null, lanUrl: null, listeners: 0, problem: null });
  expect(h.states.at(-1)).toEqual(h.g.state); expect(h.g.engineConfig()).toBeNull();
  await vi.advanceTimersByTimeAsync(2100);
  expect(h.deps.makeServer).toHaveBeenCalledTimes(2); expect(h.stores[1]!.streamId).not.toBe(h.stores[0]!.streamId);
  expect(h.tunnel.start).toHaveBeenCalledTimes(2); expect(h.g.state).toMatchObject({ status: 'live', url: U2 });
});

test('Stop pressed while a Go Live waits for the last stream to end: off at once, and it never starts', async () => {
  const h = harness(); h.tunnel.answers.push({ ok: true, url: U1, ms: 300 }); h.g.start(); await vi.advanceTimersByTimeAsync(0);
  h.g.stop(); await vi.advanceTimersByTimeAsync(1000);
  h.g.start(); await vi.advanceTimersByTimeAsync(0); expect(h.g.state.status).toBe('starting');
  h.g.stop(); expect(h.g.state).toEqual({ status: 'off', url: null, lanUrl: null, listeners: 0, problem: null });
  await vi.advanceTimersByTimeAsync(5000);
  expect(h.deps.makeServer).toHaveBeenCalledTimes(1); expect(h.tunnel.start).toHaveBeenCalledTimes(1); expect(h.g.state.status).toBe('off');
  expect(h.servers[0]!.close).toHaveBeenCalledTimes(1); expect(h.tunnel.stop).toHaveBeenCalledTimes(1);
});

test('quitting puts the end in at once; ending the tunnel and sockets waits at most 0.5 s', async () => {
  const h = harness(); h.tunnel.answers.push({ ok: true, url: U1, ms: 300 }); h.g.start(); await vi.advanceTimersByTimeAsync(0);
  h.tunnel.stop = vi.fn(() => new Promise<void>(() => {}));
  h.g.quitBegins(); expect(h.stores[0]!.ended).toBe(true); expect(h.g.state.status).toBe('off');
  let done = false; const ending = h.g.endForQuit().then(() => { done = true; });
  await vi.advanceTimersByTimeAsync(490); expect(done).toBe(false);
  await vi.advanceTimersByTimeAsync(20); await ending; expect(done).toBe(true);
  expect(h.servers[0]!.close).toHaveBeenCalled(); expect(h.tunnel.stop).toHaveBeenCalled();
});

test('the Wi-Fi address is looked at every 10 s: a change moves the socket, none says no-network', async () => {
  const h = harness({ lan: true }); h.tunnel.answers.push({ ok: true, url: U1, ms: 300 }); h.g.start(); await vi.advanceTimersByTimeAsync(0);
  const sound = () => h.g.onSegment(seg(7, Math.floor(Date.now() / 1000)));
  h.setAddress('10.0.0.9'); await vi.advanceTimersByTimeAsync(10000); sound();
  expect(h.servers[0]!.setLan).toHaveBeenLastCalledWith('10.0.0.9'); expect(h.g.state.lanUrl).toBe('http://10.0.0.9:47474/');
  h.setAddress(null); await vi.advanceTimersByTimeAsync(10000); sound();
  expect(h.servers[0]!.setLan).toHaveBeenLastCalledWith(null); expect(h.g.state).toMatchObject({ lanUrl: null, problem: 'no-network' });
  h.setAddress(LAN); await vi.advanceTimersByTimeAsync(10000); sound();
  expect(h.servers[0]!.setLan).toHaveBeenLastCalledWith(LAN); expect(h.g.state).toMatchObject({ lanUrl: LAN_URL, problem: null });
});

test('pressing Go Live twice, Stop twice, or quitting while the link is being made leaves one tunnel and nothing running', async () => {
  const h = harness(); const answer = held(); h.tunnel.answers.push(answer.promise);
  h.g.start(); h.g.start(); await vi.advanceTimersByTimeAsync(0);
  expect(h.tunnel.start).toHaveBeenCalledTimes(1); expect(h.deps.showPanel).toHaveBeenCalledTimes(2);
  const end = vi.spyOn(h.stores[0]!, 'end');
  h.g.stop(); h.g.stop(); expect(end).toHaveBeenCalledTimes(1);
  answer.resolve({ ok: true, url: U1, ms: 300 }); await vi.advanceTimersByTimeAsync(0);
  expect(h.g.state.status).toBe('off'); expect(h.deps.copy).not.toHaveBeenCalled(); expect(h.tunnel.stop).toHaveBeenCalled();
  await vi.advanceTimersByTimeAsync(3100); expect(h.servers[0]!.close).toHaveBeenCalledTimes(1);
  const q = harness(); q.g.start(); await vi.advanceTimersByTimeAsync(0);
  q.g.quitBegins(); await q.g.endForQuit(); expect(q.tunnel.stop).toHaveBeenCalled();
});

test('engineConfig is the quality while starting or live, null otherwise', async () => {
  const h = harness(); expect(h.g.engineConfig()).toBeNull();
  const answer = held(); h.tunnel.answers.push(answer.promise); h.g.start(); expect(h.g.engineConfig()).toEqual({ kbps: 256 });
  answer.resolve({ ok: true, url: U1, ms: 300 }); await vi.advanceTimersByTimeAsync(0);
  h.s.kbps = 192; h.g.onSettings({ ...h.s }, { ...h.s, kbps: 256 }); expect(h.g.engineConfig()).toEqual({ kbps: 192 });
  h.g.stop(); expect(h.g.engineConfig()).toBeNull();
  const f = harness(); f.tunnel.answers.push({ ok: false, problem: 'tunnel-failed', detail: null }); f.g.start(); await vi.advanceTimersByTimeAsync(0);
  expect(f.g.state.status).toBe('failed'); expect(f.g.engineConfig()).toBeNull();
});

test('the log never holds a link, an address or a session', async () => {
  const h = harness({ lan: true }); h.tunnel.answers.push({ ok: true, url: U1, ms: 300 }); h.g.start(); await vi.advanceTimersByTimeAsync(0);
  h.g.onSegment(seg(5)); h.g.onSegment(seg(6)); h.tunnel.emit('exit', 1); await vi.advanceTimersByTimeAsync(30000); h.g.stop(); await vi.advanceTimersByTimeAsync(4000);
  for (const line of h.logs()) expect(line).not.toMatch(/trycloudflare|192\.168|127\.0\.0\.1|https?:|47474|40001/);
});

test('the duration in the log', () => expect([12000, 125000, 3725000].map(formatLiveDuration)).toEqual(['12 s', '2 min 5 s', '1 h 2 min']));
