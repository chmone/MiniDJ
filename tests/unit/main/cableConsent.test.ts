import { expect, test } from 'vitest';
import { CABLE_SETUP_HELP, engineInputMatch, mayUseCable } from '../../../src/main/cableConsent';
const marker = (p: string) => p.replaceAll('\\', '/') === '/res/vbcable/managed-by-minidj';
test("Setup's marker decides in the installed app", () => { expect(mayUseCable({ env: {}, packaged: true, resourcesPath: '/res', exists: marker })).toBe(true); expect(mayUseCable({ env: {}, packaged: true, resourcesPath: '/other', exists: marker })).toBe(false); });
test('a development run may use the cable, and only a test run can say otherwise', () => { expect(mayUseCable({ env: {}, packaged: false, resourcesPath: '/other', exists: marker })).toBe(true); expect(mayUseCable({ env: { MINIDJ_TEST: '1', MINIDJ_CABLE_CONSENT: '0' }, packaged: false, resourcesPath: '/res', exists: marker })).toBe(false); expect(mayUseCable({ env: { MINIDJ_TEST: '1', MINIDJ_CABLE_CONSENT: '1' }, packaged: true, resourcesPath: '/other', exists: marker })).toBe(true); expect(mayUseCable({ env: { MINIDJ_CABLE_CONSENT: '1' }, packaged: true, resourcesPath: '/other', exists: marker })).toBe(false); });
test('without consent the cable is not listened to, but an input the user chose is', () => { expect(engineInputMatch('CABLE Output', true)).toBe('CABLE Output'); expect(engineInputMatch('CABLE Output', false)).toBe(''); expect(engineInputMatch('Line In', false)).toBe('Line In'); });

// Beyond the brief.

test("a test run's answer counts only as 0 or 1; anything else leaves the usual rule", () => {
  for (const told of ['', 'yes', 'no', 'true', ' 1', '01']) {
    const env = { MINIDJ_TEST: '1', MINIDJ_CABLE_CONSENT: told };
    expect(mayUseCable({ env, packaged: true, resourcesPath: '/res', exists: marker })).toBe(true);
    expect(mayUseCable({ env, packaged: true, resourcesPath: '/other', exists: marker })).toBe(false);
    expect(mayUseCable({ env, packaged: false, resourcesPath: '/other', exists: marker })).toBe(true);
  }
  // Only MINIDJ_TEST=1 makes a test run.
  expect(mayUseCable({ env: { MINIDJ_TEST: 'true', MINIDJ_CABLE_CONSENT: '0' }, packaged: false, resourcesPath: '/res', exists: marker })).toBe(true);
  expect(mayUseCable({ env: { MINIDJ_TEST: '0', MINIDJ_CABLE_CONSENT: '1' }, packaged: true, resourcesPath: '/other', exists: marker })).toBe(false);
});

test('"Set up the audio cable…" shows one information box with one OK button, saying how to change the answer', () => {
  expect(CABLE_SETUP_HELP).toEqual({
    type: 'info',
    buttons: ['OK'],
    message: 'MiniDJ is not using the VB-CABLE audio driver on this PC, so Spotify does not play through MiniDJ.\n\nRun MiniDJ Setup again. It installs VB-CABLE, or asks whether MiniDJ may use the one that is already there.',
  });
});
