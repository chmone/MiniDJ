import { spawn } from 'node:child_process';
import { EventEmitter } from 'node:events';
import { mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import type { WebContents } from 'electron';
import { expect, test, vi } from 'vitest';
import type { EngineState } from '../../../../src/shared/state';

const copied: string[] = [];
vi.mock('electron', () => ({ clipboard: { writeText: (t: string) => void copied.push(t) } }));
const { Bus } = await import('../../../../src/main/bus');
const { SettingsStore } = await import('../../../../src/main/settingsStore');
const { attachStreaming } = await import('../../../../src/main/stream/wiring');

const FAKE = resolve(import.meta.dirname, '../../../support/fake-cloudflared.mjs');

/** Just enough of an engine page's WebContents for the bus: its ipc emitter, its events and what was sent to it. */
function fakeEngine() {
  const ipc = new EventEmitter();
  const sent: [string, unknown][] = [];
  const wc = Object.assign(new EventEmitter(), { ipc, isDestroyed: () => false, send: (channel: string, payload: unknown) => void sent.push([channel, payload]) });
  return {
    wc: wc as unknown as WebContents,
    report: (seq: number) => ipc.emit('engine:state', {}, { seq } as EngineState),
    streamCommands: () => sent.filter(([ch, c]) => ch === 'engine:command' && (c as { cmd: string }).cmd === 'stream').map(([, c]) => (c as { kbps: number | null }).kbps),
  };
}

function setUp(env: NodeJS.ProcessEnv = {}) {
  const userData = mkdtempSync(join(tmpdir(), 'minidj-wiring-'));
  const settings = new SettingsStore(userData);
  settings.load();
  const bus = new Bus(settings);
  const engine = fakeEngine();
  bus.attachEngine(engine.wc);
  const logged: string[] = [];
  const streaming = attachStreaming({
    bus, settings, userData, appPath: mkdtempSync(join(tmpdir(), 'minidj-wiring-app-')), resourcesPath: userData, packaged: false,
    env: { MINIDJ_TEST: '1', MINIDJ_TUNNEL_PROGRAM: FAKE, FAKE_CLOUDFLARED: 'silent', ...env }, testMode: true,
    showPanel: () => {}, log: (t) => logged.push(t),
  });
  return { userData, bus, engine, streaming, logged };
}

test("a new engine page's first report is asked to stream again while Go Live is on, and at no other time", async () => {
  const { bus, engine, streaming } = setUp();
  try {
    engine.report(1);
    expect(engine.streamCommands()).toEqual([]);
    bus.command({ cmd: 'goLive' });
    expect(streaming.goLive.state.status).toBe('starting');
    expect(engine.streamCommands()).toEqual([256]);
    engine.report(2);
    expect(engine.streamCommands()).toEqual([256]);
    // A page that was still starting when Go Live asked it: its first report asks again.
    engine.report(1);
    expect(engine.streamCommands()).toEqual([256, 256]);
    bus.command({ cmd: 'stopLive' });
    expect(engine.streamCommands()).toEqual([256, 256, null]);
    engine.report(1);
    expect(engine.streamCommands()).toEqual([256, 256, null]);
  } finally {
    await streaming.endForQuit();
  }
});

test('the commands and the stream settings reach Go Live', async () => {
  const { bus, engine, streaming } = setUp();
  try {
    bus.command({ cmd: 'goLive' });
    expect(bus.appState.live?.status).toBe('starting');
    bus.command({ cmd: 'setStream', stream: { kbps: 128 } });
    expect(engine.streamCommands()).toEqual([256, 128]);
    expect(streaming.engineStream()).toEqual({ kbps: 128 });
    bus.command({ cmd: 'stopLive' });
    expect(bus.appState.live?.status).toBe('off');
    expect(streaming.engineStream()).toBeNull();
  } finally {
    await streaming.endForQuit();
  }
});

test('a tunnel program left running by an earlier run is ended once start-up is done, without holding it up, and the log says so', async () => {
  const userData = mkdtempSync(join(tmpdir(), 'minidj-wiring-left-'));
  const left = spawn(process.execPath, [FAKE, 'tunnel', '--no-autoupdate', '--url', 'http://127.0.0.1:1'], { env: { ...process.env, FAKE_CLOUDFLARED: 'silent' }, stdio: 'ignore' });
  const exited = new Promise<void>((r) => left.once('exit', () => r()));
  try {
    await new Promise((r) => setTimeout(r, 300));
    writeFileSync(join(userData, 'tunnel.pid'), String(left.pid));
    const settings = new SettingsStore(userData);
    settings.load();
    const logged: string[] = [];
    attachStreaming({
      bus: new Bus(settings), settings, userData, appPath: userData, resourcesPath: userData, packaged: false,
      env: { MINIDJ_TEST: '1', MINIDJ_TUNNEL_PROGRAM: FAKE }, testMode: true, showPanel: () => {}, log: (t) => logged.push(t),
    });
    // Not while start-up runs: once it is done.
    expect(logged).toEqual([]);
    await expect.poll(() => logged, { timeout: 3000 }).toEqual(['Go Live: ended a link program left from an earlier run']);
    await exited;
  } finally {
    left.kill('SIGKILL');
  }
});
