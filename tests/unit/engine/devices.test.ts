import { expect, test } from 'vitest';
import { deviceLists, engineDevices, isCableOutput, parseEngineDevices, sinkFor, type DeviceInfo } from '../../../src/engine/devices';

const list: DeviceInfo[] = [
  { kind: 'audioinput', deviceId: 'default', label: 'Default - CABLE Output (VB-Audio Virtual Cable)' },
  { kind: 'audioinput', deviceId: 'communications', label: 'Communications - Microphone (USB Mic)' },
  { kind: 'audioinput', deviceId: 'a1', label: 'CABLE Output (VB-Audio Virtual Cable)' },
  { kind: 'audioinput', deviceId: 'a2', label: 'Microphone (USB Mic)' },
  { kind: 'audioinput', deviceId: 'a3', label: ' Microphone (USB Mic) ' },
  { kind: 'audiooutput', deviceId: 'default', label: 'Default - Speakers (Realtek)' },
  { kind: 'audiooutput', deviceId: 'communications', label: 'Communications - Headphones (USB)' },
  { kind: 'audiooutput', deviceId: 'o1', label: 'Speakers (Realtek)' },
  { kind: 'audiooutput', deviceId: 'o2', label: 'CABLE Input (VB-Audio Virtual Cable)' },
  { kind: 'audiooutput', deviceId: 'o3', label: 'CABLE In 16ch (VB-Audio Virtual Cable)' },
  { kind: 'audiooutput', deviceId: 'o4', label: 'VoiceMeeter Input (VB-Audio VoiceMeeter VAIO)' },
  { kind: 'audiooutput', deviceId: 'o5', label: 'Headphones (USB)' },
  { kind: 'videoinput', deviceId: 'v1', label: 'Camera' },
  { kind: 'audiooutput', deviceId: 'o6', label: '' },
];

test("each name once, in Windows' order, without the Default and Communications entries; the outputs never hold the cable", () => {
  expect(deviceLists(list)).toEqual({
    inputs: ['CABLE Output (VB-Audio Virtual Cable)', 'Microphone (USB Mic)'],
    outputs: ['Speakers (Realtek)', 'VoiceMeeter Input (VB-Audio VoiceMeeter VAIO)', 'Headphones (USB)'],
  });
});

test('what counts as the cable', () => {
  for (const l of ['CABLE Input (VB-Audio Virtual Cable)', 'CABLE In 16ch (VB-Audio Virtual Cable)', 'CABLE Input']) expect(isCableOutput(l), l).toBe(true);
  for (const l of ['VoiceMeeter Input (VB-Audio VoiceMeeter VAIO)', 'Speakers (Realtek)', 'Cable TV Audio']) expect(isCableOutput(l), l).toBe(false);
});

test('the output played on is the chosen name, else the Windows default; the cable never', () => { // Review Focus 5
  expect(sinkFor(list, 'Headphones (USB)')).toBe('o5'); expect(sinkFor(list, null)).toBe(''); expect(sinkFor(list, 'Gone (USB)')).toBe('');
  expect(sinkFor(list, 'CABLE Input (VB-Audio Virtual Cable)')).toBe('');
  expect(engineDevices(list, 'Gone (USB)').outputMissing).toBe(true); expect(engineDevices(list, 'CABLE Input (VB-Audio Virtual Cable)').outputMissing).toBe(true);
  expect(engineDevices(list, 'Headphones (USB)').outputMissing).toBe(false); expect(engineDevices(list, null).outputMissing).toBe(false);
});

test('a chosen output that stopped working is said so only while it is listed', () => { // the whole-step review, I-1
  expect(engineDevices(list, 'Headphones (USB)', true)).toMatchObject({ outputMissing: false, outputFailed: true });
  expect(engineDevices(list, 'Headphones (USB)')).toMatchObject({ outputMissing: false, outputFailed: false });
  expect(engineDevices(list, 'Gone (USB)', true)).toMatchObject({ outputMissing: true, outputFailed: false });
  expect(engineDevices(list, null, true)).toMatchObject({ outputMissing: false, outputFailed: false });
});

test('what the bus takes as device lists', () => {
  const d = { inputs: ['A'], outputs: ['B'], outputMissing: true, outputFailed: false, inUse: 'A' };
  const copy = parseEngineDevices(d)!; expect(copy).toEqual(d); copy.inputs.push('C'); expect(d.inputs).toEqual(['A']);
  const ok = { outputMissing: false, outputFailed: false, inUse: null };
  expect(parseEngineDevices({ inputs: [], outputs: [], ...ok })).toEqual({ inputs: [], outputs: [], ...ok });
  for (const bad of [null, [], { inputs: 'A', outputs: [], ...ok }, { inputs: [1], outputs: [], ...ok }, { inputs: [], outputs: [], ...ok, outputMissing: 'no' }, { inputs: [], outputs: [], outputMissing: false },
    { inputs: [], outputs: [], ...ok, outputFailed: 1 }, { inputs: [], outputs: [], outputMissing: false, outputFailed: false }, { inputs: [], outputs: [], ...ok, inUse: 3 }, { inputs: [], outputs: [], ...ok, inUse: 'x'.repeat(201) }, { inputs: Array(65).fill('x'), outputs: [], ...ok }, { inputs: ['x'.repeat(201)], outputs: [], ...ok }]) expect(parseEngineDevices(bad)).toBeNull();
});
