import { expect, test } from 'vitest';
import { pickInput } from '../../../src/engine/input';
const d = (kind: MediaDeviceKind, label: string, deviceId: string) => ({ kind, label, deviceId });
test('picks the first matching input, ignoring case and outputs', () => { const devs = [d('audiooutput', 'CABLE Input (VB-Audio Virtual Cable)', 'o1'), d('audioinput', 'Microphone', 'm1'), d('audioinput', 'CABLE Output (VB-Audio Virtual Cable)', 'c1')]; expect(pickInput(devs, 'cable output')).toBe('c1'); expect(pickInput(devs, 'nothing')).toBeNull(); expect(pickInput(devs, '')).toBeNull(); });
