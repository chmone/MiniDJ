// The whole-step review of recording and settings, I-1: a chosen output device that fails while Windows still lists it was never
// noticed. The engine now plays on the Windows default at once, says the device is not working, and tries it again when Windows
// reports a change in its devices.
import { expect, test } from 'vitest';
import type { DeviceInfo, EngineDevices } from '../../../src/engine/devices';
import { ERROR_RESUME_MS, OUTPUT_STALL_MS, OutputDevice, type OutputContext } from '../../../src/engine/output';

const HEADPHONES = "Headphones (Chris's AirPods)";
const LIST: DeviceInfo[] = [
  { kind: 'audiooutput', deviceId: 'default', label: 'Default - Speakers (Realtek)' },
  { kind: 'audiooutput', deviceId: 'spk', label: 'Speakers (Realtek)' },
  { kind: 'audiooutput', deviceId: 'hp', label: HEADPHONES },
];

/** An audio context as Chromium has it: an error stops it (suspended) until it is started again; a refused device keeps the one in use. */
class FakeContext implements OutputContext {
  sink = ''; st = 'running'; sets: string[] = []; resumes = 0; refuse = new Set<string>();
  sinkId = () => this.sink;
  setSinkId = async (id: string) => {
    this.sets.push(id);
    if (this.refuse.has(id)) throw Object.assign(new Error(`could not open ${HEADPHONES}`), { name: 'NotAllowedError' });
    this.sink = id;
  };
  state = () => this.st;
  resume = async () => { this.resumes++; this.st = 'running'; };
}

function rig(o: { chosen?: string | null; devices?: DeviceInfo[] } = {}) {
  const ctx = new FakeContext(); const reports: EngineDevices[] = []; const warns: string[] = [];
  const clock = { t: 0 }; let timers: { at: number; fn: () => void }[] = [];
  const out = new OutputDevice({
    context: ctx, chosen: o.chosen === undefined ? HEADPHONES : o.chosen, listDevices: async () => o.devices ?? LIST,
    report: (d) => reports.push(d), warn: (w) => warns.push(w), now: () => clock.t, setTimer: (fn, ms) => void timers.push({ at: clock.t + ms, fn }),
  });
  /** Lets every look under way finish (they wait only on promises). */
  const settle = () => new Promise((r) => setTimeout(r, 0));
  /** Moves the clock on, running the timers that come due. */
  const advance = async (ms: number) => {
    clock.t += ms;
    const due = timers.filter((x) => x.at <= clock.t); timers = timers.filter((x) => x.at > clock.t);
    for (const x of due) x.fn();
    await settle();
  };
  return { ctx, out, reports, warns, clock, settle, advance, timers: () => timers.length };
}

test('the limits: 2 s without sound on the chosen device, and a second between tries after an error', () => {
  expect(OUTPUT_STALL_MS).toBe(2000); expect(ERROR_RESUME_MS).toBe(1000);
});

test('an error from the chosen device plays the Windows default at once, marks the device as not working, and starts the context only there', async () => {
  const r = rig(); r.out.look(); await r.settle();
  expect(r.ctx.sink).toBe('hp'); expect(r.reports.at(-1)).toMatchObject({ outputMissing: false, outputFailed: false });
  // As Chromium does: the error, then the context suspended (its statechange).
  r.ctx.st = 'suspended'; r.out.error(); r.out.stateChanged();
  expect(r.ctx.resumes).toBe(0); // never started again on the device that failed
  await r.settle();
  expect(r.ctx.sink).toBe(''); expect(r.ctx.resumes).toBe(1); expect(r.ctx.st).toBe('running'); expect(r.timers()).toBe(0);
  expect(r.reports.at(-1)).toMatchObject({ outputMissing: false, outputFailed: true });
  expect(r.warns).toEqual(['engine: the chosen output device stopped working (the audio device reported an error); the Windows default plays until Windows reports a change in its devices']);
});

test('the device that failed is tried again only when Windows reports a change in its devices, never on a change of state or a heartbeat', async () => {
  const r = rig(); r.out.look(); await r.settle(); r.out.error(); await r.settle(); expect(r.ctx.sets).toEqual(['hp', '']);
  for (let i = 0; i < 5; i++) { r.ctx.st = 'suspended'; r.out.stateChanged(); await r.advance(1000); r.out.check(r.clock.t); r.out.look(); await r.settle(); }
  expect(r.ctx.sets).toEqual(['hp', '']); expect(r.reports.at(-1)!.outputFailed).toBe(true);
  r.out.devicesChanged(); await r.settle();
  expect(r.ctx.sets).toEqual(['hp', '', 'hp']); expect(r.ctx.sink).toBe('hp'); expect(r.reports.at(-1)!.outputFailed).toBe(false);
  // Failing again, it is said again only in the report: the log has one line per failure.
  r.out.error(); await r.settle(); expect(r.ctx.sink).toBe(''); expect(r.reports.at(-1)!.outputFailed).toBe(true); expect(r.warns).toHaveLength(2);
});

test('a switch to a listed device that is refused plays the Windows default and marks it as not working, without its name in the log', async () => {
  const r = rig(); r.ctx.refuse.add('hp'); r.out.look(); await r.settle();
  expect(r.ctx.sets).toEqual(['hp']); expect(r.ctx.sink).toBe(''); expect(r.reports.at(-1)).toMatchObject({ outputMissing: false, outputFailed: true });
  expect(r.warns).toEqual(['engine: the chosen output device stopped working (it could not be opened: NotAllowedError); the Windows default plays until Windows reports a change in its devices']);
  expect(r.warns.join('\n')).not.toMatch(/Headphones|Chris/);
});

test('no sound on the chosen device for 2 s while the context runs plays the Windows default; not sooner, not on the default, not while stopped', async () => {
  const r = rig(); r.out.look(); await r.settle(); expect(r.ctx.sink).toBe('hp'); // set at 0 ms
  r.clock.t = 1900; r.out.check(-Infinity); await r.settle(); expect(r.ctx.sink).toBe('hp');
  r.clock.t = 3000; r.out.check(1500); await r.settle(); expect(r.ctx.sink).toBe('hp'); // the core reported 1.5 s ago
  r.ctx.st = 'suspended'; r.clock.t = 9000; r.out.check(1500); await r.settle(); expect(r.ctx.sink).toBe('hp');
  r.ctx.st = 'running'; r.out.check(1500); await r.settle();
  expect(r.ctx.sink).toBe(''); expect(r.reports.at(-1)!.outputFailed).toBe(true);
  expect(r.warns).toEqual(['engine: the chosen output device stopped working (no sound for 2 s); the Windows default plays until Windows reports a change in its devices']);
  const d = rig({ chosen: null }); d.out.look(); await d.settle(); d.clock.t = 60000; d.out.check(-Infinity); await d.settle();
  expect(d.ctx.sets).toEqual([]); expect(d.warns).toEqual([]);
});

test('an error on the Windows default starts the context again after a second, never in a loop, and says so once', async () => {
  const r = rig({ chosen: null }); r.out.look(); await r.settle();
  r.ctx.st = 'suspended'; r.out.error(); r.out.stateChanged(); r.out.stateChanged(); await r.settle();
  expect(r.ctx.resumes).toBe(0); expect(r.timers()).toBe(1);
  await r.advance(ERROR_RESUME_MS); expect(r.ctx.resumes).toBe(1); expect(r.ctx.st).toBe('running');
  r.ctx.st = 'suspended'; r.out.error(); r.out.stateChanged(); await r.advance(ERROR_RESUME_MS);
  expect(r.ctx.resumes).toBe(2);
  expect(r.warns).toEqual(['engine: the Windows default output reported an error; trying it again every second']); // the context had not said it ran between
  expect(r.ctx.sets).toEqual([]); expect(r.reports.at(-1)).toMatchObject({ outputMissing: false, outputFailed: false });
});

test('a new choice is tried at once, even the device that failed; a chosen device that is not listed is missing, not failed', async () => {
  const r = rig(); r.out.look(); await r.settle(); r.out.error(); await r.settle(); expect(r.ctx.sink).toBe('');
  r.out.choose(HEADPHONES); await r.settle(); expect(r.ctx.sink).toBe('hp'); expect(r.reports.at(-1)!.outputFailed).toBe(false);
  r.out.choose(null); await r.settle(); expect(r.ctx.sink).toBe('');
  const g = rig({ chosen: 'Gone (USB)' }); g.out.look(); await g.settle(); g.out.error(); await g.settle();
  expect(g.ctx.sets).toEqual([]); expect(g.reports.at(-1)).toMatchObject({ outputMissing: true, outputFailed: false });
});

test('a device list that cannot be read plays the Windows default, and says so once', async () => {
  const ctx = new FakeContext(); ctx.sink = 'hp'; const warns: string[] = []; const reports: EngineDevices[] = [];
  const out = new OutputDevice({ context: ctx, chosen: HEADPHONES, listDevices: async () => { throw Object.assign(new Error('x'), { name: 'NotReadableError' }); }, report: (d) => reports.push(d), warn: (w) => warns.push(w), now: () => 0, setTimer: () => {} });
  out.look(); out.look(); await new Promise((r) => setTimeout(r, 0)); out.look(); await new Promise((r) => setTimeout(r, 0));
  expect(ctx.sink).toBe(''); expect(warns).toEqual(['engine: could not list the devices (NotReadableError)']); expect(reports.at(-1)).toMatchObject({ outputs: [], outputMissing: true });
});
