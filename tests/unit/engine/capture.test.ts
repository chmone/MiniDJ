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
