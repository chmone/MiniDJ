import { expect, test } from 'vitest';
import { clamp, dbToGain, gainToDb } from '../../../src/shared/math';
test('clamp limits to the range', () => { expect(clamp(5, 0, 1)).toBe(1); expect(clamp(-5, 0, 1)).toBe(0); expect(clamp(0.5, 0, 1)).toBe(0.5); });
test('decibel conversions round-trip', () => { expect(dbToGain(0)).toBe(1); expect(dbToGain(-6.0206)).toBeCloseTo(0.5, 4); expect(gainToDb(dbToGain(-30))).toBeCloseTo(-30, 9); expect(gainToDb(0)).toBe(-Infinity); });
