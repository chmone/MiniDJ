import { expect, test } from 'vitest';
import { countLine, panelStatus, PROBLEM_WORDS, uploadLine } from '../../../src/renderer/live/words';
import { LIVE_OFF, type LiveState } from '../../../src/shared/stream';
const live = (o: Partial<LiveState>): LiveState => ({ ...LIVE_OFF, ...o });
test('the panel says what is happening, in plain words', () => {
  expect(panelStatus(LIVE_OFF)).toEqual({ text: 'Press Go Live to make a link for your friends.', tone: 'ivory' });
  expect(panelStatus(live({ status: 'starting' }))).toEqual({ text: 'Making the link…', tone: 'ivory' });
  expect(panelStatus(live({ status: 'live', url: 'https://a.trycloudflare.com' }))).toEqual({ text: 'Live. Send your friends the link.', tone: 'ivory' });
  expect(panelStatus(live({ status: 'live', lanUrl: 'http://192.168.1.23:47474/' }))).toEqual({ text: 'Live on this Wi-Fi. Send your friends the Wi-Fi link.', tone: 'ivory' });
  expect(panelStatus(live({ status: 'live', url: 'https://a.trycloudflare.com', problem: 'link-changed' }))).toEqual({ text: 'The link has changed. Send your friends the new one.', tone: 'amber' });
  expect(panelStatus(live({ status: 'live', lanUrl: 'http://192.168.1.23:47474/', problem: 'tunnel-failed' }))).toEqual({ text: PROBLEM_WORDS['tunnel-failed'], tone: 'red' });
  expect(panelStatus(live({ status: 'failed', problem: 'tunnel-timeout' }))).toEqual({ text: 'Cloudflare did not answer within 30 seconds. Check the internet connection, then try again.', tone: 'red' });
});
test('each failure says whose it is: Cloudflare busy, or MiniDJ itself', () => {
  expect(panelStatus(live({ status: 'failed', problem: 'tunnel-busy' }))).toEqual({ text: 'Cloudflare is busy making links right now. Try again in a minute.', tone: 'red' });
  expect(panelStatus(live({ status: 'live', lanUrl: 'http://192.168.1.23:47474/', problem: 'tunnel-busy' }))).toEqual({ text: PROBLEM_WORDS['tunnel-busy'], tone: 'red' });
  expect(panelStatus(live({ status: 'failed', problem: 'stream-failed' }))).toEqual({ text: 'MiniDJ could not start the stream. Try again, or restart MiniDJ.', tone: 'red' });
  expect(PROBLEM_WORDS['stream-failed']).not.toMatch(/Cloudflare/);
});
test('the count and the upload lines', () => {
  expect(countLine(3, 25)).toBe('3 OF 25 LISTENING');
  expect(uploadLine(256, 25)).toBe('A full room uses about 7.0 Mbit/s of upload.');
  expect(uploadLine(320, 100)).toBe('A full room uses about 35.2 Mbit/s of upload.');
});
test('every problem has its words from the design (link-dropped true for a lost connection as for a new link)', () => {
  expect(PROBLEM_WORDS).toEqual({
    'tunnel-missing': 'The program that makes the link is missing. Reinstalling MiniDJ puts it back (some antivirus programs remove it).',
    'tunnel-blocked': 'Windows would not start the program that makes the link. An antivirus program may be blocking it.',
    'tunnel-failed': 'Cloudflare could not make a link. Check the internet connection, then try again.',
    'tunnel-timeout': 'Cloudflare did not answer within 30 seconds. Check the internet connection, then try again.',
    'tunnel-busy': 'Cloudflare is busy making links right now. Try again in a minute.',
    'stream-failed': 'MiniDJ could not start the stream. Try again, or restart MiniDJ.',
    'link-dropped': 'The link stopped working. Trying to get it back…',
    'link-changed': 'The link has changed. Send your friends the new one.',
    'no-sound': 'No sound is reaching the stream.',
    'no-network': 'No home network found for a Wi-Fi link.',
  });
});
