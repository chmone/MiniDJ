import { expect, test } from 'vitest';
import { cleanDjName, DEFAULT_STREAM, isLiveFault, LIVE_OFF, sanitizeStream, STREAM_KBPS, uploadMbps } from '../../../src/shared/stream';

test('the stream settings start at 256 kbps, a room of 25, no Wi-Fi link and the name MiniDJ', () => {
  expect(DEFAULT_STREAM).toEqual({ kbps: 256, cap: 25, lan: false, dj: 'MiniDJ' });
  expect(STREAM_KBPS).toEqual([128, 192, 256, 320]);
  expect(Object.isFrozen(DEFAULT_STREAM)).toBe(true);
});
test('each stream field is sanitised on its own', () => {
  expect(sanitizeStream(undefined)).toEqual(DEFAULT_STREAM);
  expect(sanitizeStream({ kbps: 320, cap: 7, lan: true, dj: '  DJ Kat  ' })).toEqual({ kbps: 320, cap: 7, lan: true, dj: 'DJ Kat' });
  expect(sanitizeStream({ kbps: 510, cap: 0, lan: 'yes', dj: '' })).toEqual({ kbps: 256, cap: 1, lan: false, dj: 'MiniDJ' });
  expect(sanitizeStream({ cap: 250 }).cap).toBe(100);
  expect(sanitizeStream({ cap: 12.6 }).cap).toBe(13);
  expect(sanitizeStream({ cap: Number.NaN }).cap).toBe(25);
  expect(sanitizeStream({ dj: 'a\u0007b\nc\u009f' }).dj).toBe('abc');
  expect(sanitizeStream({ dj: 'x'.repeat(41) }).dj).toBe('MiniDJ');
  expect(sanitizeStream({ dj: 'x'.repeat(40) }).dj).toBe('x'.repeat(40));
  const a = sanitizeStream(null); a.dj = 'changed'; expect(DEFAULT_STREAM.dj).toBe('MiniDJ');
});
test('a DJ name is typed text: control characters out, trimmed, 1 to 40 characters', () => {
  expect(cleanDjName('  x ')).toBe('x');
  expect(cleanDjName('\u0000\u001f \u007f')).toBeNull();
  expect(cleanDjName('😀'.repeat(40))).toBe('😀'.repeat(40));
  expect(cleanDjName('😀'.repeat(41))).toBeNull();
  expect(cleanDjName(7)).toBeNull();
  expect(cleanDjName('<b>DJ</b>')).toBe('<b>DJ</b>');
});
test("a full room's upload is kbps × room × 1.1 / 1000, to one decimal", () => {
  expect([uploadMbps(256, 25), uploadMbps(320, 100), uploadMbps(128, 1), uploadMbps(192, 25)]).toEqual(['7.0', '35.2', '0.1', '5.3']);
});
test('off is the state MiniDJ starts in, and the tunnel problems and a stream that could not start are the faults', () => {
  expect(LIVE_OFF).toEqual({ status: 'off', url: null, lanUrl: null, listeners: 0, problem: null });
  expect(Object.isFrozen(LIVE_OFF)).toBe(true);
  for (const p of ['tunnel-missing', 'tunnel-blocked', 'tunnel-failed', 'tunnel-timeout', 'tunnel-busy', 'stream-failed'] as const) expect(isLiveFault(p)).toBe(true);
  for (const p of ['link-dropped', 'link-changed', 'no-sound', 'no-network', null] as const) expect(isLiveFault(p)).toBe(false);
});
