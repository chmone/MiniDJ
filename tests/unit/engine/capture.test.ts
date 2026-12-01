import { afterEach, beforeEach, expect, test, vi } from 'vitest';
import { InputCapture } from '../../../src/engine/input';
import type { ToCore } from '../../../src/engine/protocol';

class FakeTrack {
  stopped = false;
  getSettings() { return { sampleRate: 44100 }; }
  stop() { this.stopped = true; }
  addEventListener() {}
}

/** A device list with one matching input whose every open hands out a new track. */
function fakeMedia() {
  const tracks: FakeTrack[] = [];
  const media = {
    addEventListener() {},
    enumerateDevices: async () => [{ kind: 'audioinput', label: 'CABLE Output', deviceId: 'c1' }],
    getUserMedia: async () => {
      const t = new FakeTrack();
      tracks.push(t);
      return { getAudioTracks: () => [t], getTracks: () => [t] };
    },
  };
  return { media: media as unknown as MediaDevices, tracks };
}

let warn: ReturnType<typeof vi.spyOn>;
let error: ReturnType<typeof vi.spyOn>;
beforeEach(() => {
  vi.useFakeTimers();
  vi.stubGlobal('MediaStreamTrackProcessor', class { readable = {}; });
  warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
  error = vi.spyOn(console, 'error').mockImplementation(() => {});
});
afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

function capture(createWorker: () => Worker) {
  const { media, tracks } = fakeMedia();
  const sent: ToCore[] = [];
  const c = new InputCapture({ match: 'cable', createWorker, toCore: (m) => void sent.push(m), onChange: () => {}, media });
  return { c, sent, tracks };
}

const rings = (sent: ToCore[]) => sent.map((m) => (m.t === 'input' ? (m.ring ? 'ring' : 'null') : m.t));

test('an input that fails after the device opened is closed again and retried', async () => {
  const { c, sent, tracks } = capture(() => { throw new Error('no worker'); });
  c.start();
  await vi.advanceTimersByTimeAsync(10);
  expect(tracks).toHaveLength(1);
  expect(tracks[0]!.stopped).toBe(true);
  expect(rings(sent)).toEqual(['ring', 'null']);
  expect(c.status(0)).toBe('missing');
  expect(c.attachment()).toBeNull();
  expect(warn).toHaveBeenCalledWith(expect.stringContaining('no worker'));

  await vi.advanceTimersByTimeAsync(5000);
  expect(tracks).toHaveLength(2);
  expect(tracks.every((t) => t.stopped)).toBe(true);
  expect(rings(sent)).toEqual(['ring', 'null', 'ring', 'null']);
  expect(error).not.toHaveBeenCalled();
});

test('the log names an input as the cable or the chosen input, never by its name', async () => { // the whole-step review, M-5
  for (const [label, words] of [["Headset (Chris's AirPods)", 'the chosen input'], ['CABLE Output (VB-Audio Virtual Cable)', 'the cable']] as const) {
    warn.mockClear();
    const media = { addEventListener() {}, enumerateDevices: async () => [{ kind: 'audioinput', label, deviceId: 'd1' }], getUserMedia: async () => { throw new Error('Could not start audio source'); } };
    const c = new InputCapture({ match: label.slice(0, 6), createWorker: () => { throw new Error('unused'); }, toCore: () => {}, onChange: () => {}, media: media as unknown as MediaDevices });
    c.start(); await vi.advanceTimersByTimeAsync(10);
    const lines = warn.mock.calls.map((a: unknown[]) => String(a[0]));
    expect(lines, label).toEqual([`input: could not open ${words}: Could not start audio source`]);
    expect(lines.join('\n')).not.toMatch(/Chris|Headset|VB-Audio/);
  }
});

test('a worker that cannot take the stream is terminated', async () => {
  const worker = { terminated: false, terminate() { this.terminated = true; }, postMessage() { throw new Error('cannot transfer'); } };
  const { c, sent, tracks } = capture(() => worker as unknown as Worker);
  c.start();
  await vi.advanceTimersByTimeAsync(10);
  expect(worker.terminated).toBe(true);
  expect(tracks[0]!.stopped).toBe(true);
  expect(rings(sent)).toEqual(['ring', 'null']);
  expect(c.status(0)).toBe('missing');
});

test('an input that opens cleanly stays open', async () => {
  const worker = { terminate() {}, postMessage() {} };
  const { c, sent, tracks } = capture(() => worker as unknown as Worker);
  c.start();
  await vi.advanceTimersByTimeAsync(10);
  expect(tracks[0]!.stopped).toBe(false);
  expect(rings(sent)).toEqual(['ring']);
  expect(c.status(0)).toBe('starting');
  expect(c.label).toBe('CABLE Output');
});

test('a fresh core makes the input start over', async () => {
  const worker = { terminate() {}, postMessage() {} };
  const { c } = capture(() => worker as unknown as Worker);
  c.start();
  await vi.advanceTimersByTimeAsync(10);
  const core = (running: boolean) => ({ attached: true, running, fillMs: 80, underruns: 0, levelDb: -20 });
  c.update(core(false), 0);
  c.update(core(true), 0);
  expect(c.status(0)).toBe('ok');
  c.reattached();
  expect(c.status(0)).toBe('starting');
  c.update(core(false), 0);
  expect(c.status(0)).toBe('starting');
  c.update(core(true), 0);
  expect(c.status(0)).toBe('ok');
  // The ring is usually full already, so the fresh core's first state can show it running.
  c.reattached();
  expect(c.status(0)).toBe('starting');
  c.update(core(true), 0);
  expect(c.status(0)).toBe('ok');
});

// The final review, I1: a capture that stops delivering frames. The core's `running` is its reader
// playing: it falls back to filling when the ring runs dry, that is when no frames arrive. Silence
// that arrives as frames (VB-CABLE delivers it while nothing plays) keeps it running.

const coreState = (running: boolean, levelDb = -20) => ({ attached: true, running, fillMs: running ? 80 : 0, underruns: 0, levelDb });

/** An input that has opened and flows, with its device opened once. */
async function flowing() {
  const worker = { terminate() {}, postMessage() {} };
  const r = capture(() => worker as unknown as Worker);
  r.c.start();
  await vi.advanceTimersByTimeAsync(10);
  r.c.update(coreState(false), 0);
  r.c.update(coreState(true), 0);
  expect(r.c.status(0)).toBe('ok');
  return r;
}

test('an input whose frames stop arriving for three seconds is reported missing and opened again', async () => {
  const { c, tracks } = await flowing();
  for (let t = 100; t <= 2900; t += 100) c.update(coreState(false, -200), t);
  expect(c.status(2900)).not.toBe('missing'); expect(tracks).toHaveLength(1); expect(tracks[0]!.stopped).toBe(false);
  c.update(coreState(false, -200), 3100);
  expect(c.status(3100)).toBe('missing'); expect(tracks[0]!.stopped).toBe(true);
  await vi.advanceTimersByTimeAsync(10);
  expect(tracks).toHaveLength(2); expect(tracks[1]!.stopped).toBe(false);
  // Still missing until the device opened again delivers frames.
  expect(c.status(3200)).toBe('missing');
  c.update(coreState(false), 3300); expect(c.status(3300)).toBe('missing');
  c.update(coreState(true), 3400); expect(c.status(3400)).toBe('ok');
  expect(warn).toHaveBeenCalledWith(expect.stringContaining('opening it again'));
});

test('frames that arrive now and then keep the input open', async () => {
  const { c, tracks } = await flowing();
  for (let t = 100; t <= 20000; t += 100) c.update(coreState(t % 2000 === 0, -20), t);
  expect(c.status(20000)).toBe('ok'); expect(tracks).toHaveLength(1); expect(tracks[0]!.stopped).toBe(false);
});

test('a paused app, whose silence still arrives as frames, reads silent and is never opened again', async () => {
  const { c, tracks } = await flowing();
  for (let t = 100; t <= 60000; t += 100) c.update(coreState(true, -200), t);
  expect(c.status(60000)).toBe('silent'); expect(tracks).toHaveLength(1); expect(tracks[0]!.stopped).toBe(false);
});

test('an input opened again after it stalled is opened once more if its frames still do not come', async () => {
  const { c, tracks } = await flowing();
  for (let t = 100; t <= 3100; t += 100) c.update(coreState(false, -200), t);
  await vi.advanceTimersByTimeAsync(10);
  expect(tracks).toHaveLength(2);
  for (let t = 3200; t <= 6100; t += 100) c.update(coreState(false, -200), t);
  expect(c.status(6100)).toBe('missing'); expect(tracks).toHaveLength(2);
  c.update(coreState(false, -200), 6300);
  await vi.advanceTimersByTimeAsync(10);
  expect(tracks).toHaveLength(3); expect(tracks[1]!.stopped).toBe(true); expect(c.status(6400)).toBe('missing');
  expect(warn.mock.calls.filter((a: unknown[]) => String(a[0]).includes('opening it again'))).toHaveLength(1);
});
