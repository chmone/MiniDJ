import { expect, test } from 'vitest';
import { toneLevelDb } from '../../../src/renderer/listen/levels';
import { choosePlayer, iosNotSafari } from '../../../src/renderer/listen/player';
import { LISTEN_WORDS, retryDelayMs, SAFARI_HINT, startAllowanceMs } from '../../../src/renderer/listen/words';
const apple = 'Apple Computer, Inc.', google = 'Google Inc.';
test('Apple’s player on Apple’s browsers, hls.js wherever Media Source exists, Apple’s player as a last resort', () => {
  expect(choosePlayer({ vendor: apple, nativeHls: true, mse: true, forced: null })).toBe('native');
  expect(choosePlayer({ vendor: apple, nativeHls: false, mse: true, forced: null })).toBe('hlsjs');
  expect(choosePlayer({ vendor: google, nativeHls: true, mse: true, forced: null })).toBe('hlsjs');
  expect(choosePlayer({ vendor: '', nativeHls: true, mse: false, forced: null })).toBe('native');
  expect(choosePlayer({ vendor: '', nativeHls: false, mse: false, forced: null })).toBeNull();
  expect(choosePlayer({ vendor: google, nativeHls: false, mse: true, forced: 'hlsjs' })).toBe('hlsjs');
  expect(choosePlayer({ vendor: google, nativeHls: true, mse: true, forced: 'native' })).toBe('native');
  expect(choosePlayer({ vendor: google, nativeHls: false, mse: true, forced: 'native' })).toBeNull();
});
test('iPhone browsers other than Safari are told about Safari', () => {
  const ios = (s: string) => `Mozilla/5.0 (iPhone; CPU iPhone OS 19_1 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) ${s}`;
  expect([ios('CriOS/150.0 Mobile/15E148 Safari/604.1'), ios('FxiOS/150.0 Mobile/15E148 Safari/605.1.15'), ios('EdgiOS/150.0 Mobile/15E148 Safari/605.1.15')].map(iosNotSafari)).toEqual([true, true, true]);
  expect(iosNotSafari(ios('Version/19.1 Mobile/15E148 Safari/604.1'))).toBe(false);
  expect(iosNotSafari('Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/150.0 Safari/537.36')).toBe(false);
});
test('retries after 1, 2, 4 and 8 s, then every 8 s', () => expect([0, 1, 2, 3, 4, 9].map(retryDelayMs)).toEqual([1000, 2000, 4000, 8000, 8000, 8000]));
test('a new player may take 10 s to start, then 5 s more on each try since the stream last played, at most 30 s; far more than a stall’s 3 s', () => {
  expect([0, 1, 2, 3, 4, 9].map(startAllowanceMs)).toEqual([10000, 15000, 20000, 25000, 30000, 30000]);
});
test('the page’s words', () => {
  expect(LISTEN_WORDS).toEqual({ press: 'Press play', connecting: 'Connecting…', playing: 'Playing', reconnecting: 'Reconnecting…', ended: 'The stream has ended', full: 'The room is full', unsupported: "This browser can't play the stream" });
  expect(SAFARI_HINT).toBe('To keep listening with the screen locked, open this link in Safari.');
});
test('a tone’s level, and a tone a little off its frequency', () => {
  const x = (hz: number) => Float32Array.from({ length: 8192 }, (_, i) => 0.1 * Math.sin((2 * Math.PI * hz * i) / 48000));
  expect(toneLevelDb(x(440), 440, 48000)).toBeCloseTo(-20, 1);
  expect(Math.abs(toneLevelDb(x(441.5), 440, 48000) + 20)).toBeLessThan(1);
  expect(toneLevelDb(x(620), 440, 48000)).toBeLessThan(-60);
});
