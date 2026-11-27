import { expect, test } from 'vitest';
import { toStereo } from '../../../src/engine/stereo';
test('mono goes to both sides', () => { const l = new Float32Array(3), r = new Float32Array(3); toStereo([Float32Array.of(1, 2, 3)], 3, l, r); expect([...l]).toEqual([1, 2, 3]); expect([...r]).toEqual([1, 2, 3]); });
test('extra channels are ignored', () => { const l = new Float32Array(2), r = new Float32Array(2); toStereo([Float32Array.of(1, 2), Float32Array.of(3, 4), Float32Array.of(9, 9), Float32Array.of(9, 9)], 2, l, r); expect([...l]).toEqual([1, 2]); expect([...r]).toEqual([3, 4]); });
test('no channels gives silence', () => { const l = Float32Array.of(5), r = Float32Array.of(5); toStereo([], 1, l, r); expect([...l, ...r]).toEqual([0, 0]); });
