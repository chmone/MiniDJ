import { join } from 'node:path';
import { expect, test } from 'vitest';
import { resolveHelper } from '../../../src/main/helper/helperPath';
import { cornerHudChecks, cornerHudFile, helperLookupEnv, recordDialogs, testMusicDir, testUserData } from '../../../src/main/testHooks';

// The final review, M3: the test settings that choose the helper and the data folder are taken only in
// a test run (MINIDJ_TEST=1), like every other one. The test launcher sets MINIDJ_TEST=1.

test('a data folder asked for in the environment is used only in a test run', () => {
  expect(testUserData({ MINIDJ_TEST: '1', MINIDJ_USER_DATA: '/tmp/minidj-x' })).toBe('/tmp/minidj-x');
  expect(testUserData({ MINIDJ_USER_DATA: '/tmp/minidj-x' })).toBeNull();
  expect(testUserData({ MINIDJ_TEST: '0', MINIDJ_USER_DATA: '/tmp/minidj-x' })).toBeNull();
  expect(testUserData({ MINIDJ_TEST: '1', MINIDJ_USER_DATA: '' })).toBeNull();
  expect(testUserData({ MINIDJ_TEST: '1' })).toBeNull();
});

test('a stand-in helper named in the environment is used only in a test run', () => {
  const run = { MINIDJ_TEST: '1', MINIDJ_HELPER: '/x/fake.mjs', PATH: '/bin' };
  expect(resolveHelper(helperLookupEnv(run), '/res', '/app', 'linux')).toMatchObject({ prefix: ['/x/fake.mjs'] });
  const outside = { MINIDJ_HELPER: 'C:\\evil.exe', PATH: '/bin' };
  expect(helperLookupEnv(outside)).toEqual({ PATH: '/bin' });
  expect(resolveHelper(helperLookupEnv(outside), '/res', '/app', 'linux')).toBeNull();
  expect(resolveHelper(helperLookupEnv({ ...outside, MINIDJ_TEST: '0' }), '/res', '/app', 'linux')).toBeNull();
});

test('the test settings for recordings, the Corner HUD and message boxes count only in a test run', () => {
  expect(testMusicDir({ MINIDJ_TEST: '1', MINIDJ_MUSIC_DIR: '/tmp/m' })).toBe('/tmp/m'); expect(testMusicDir({ MINIDJ_MUSIC_DIR: '/tmp/m' })).toBeNull(); expect(testMusicDir({ MINIDJ_TEST: '1' })).toBeNull();
  expect(cornerHudFile({ MINIDJ_TEST: '1', MINIDJ_CORNER_HUD_DIR: '/tmp/c' }, '/appdata')).toBe(join('/tmp/c', 'settings.json'));
  expect(cornerHudFile({ MINIDJ_TEST: '1' }, '/appdata')).toBeNull(); // a test run without one has no Corner HUD at all
  expect(cornerHudFile({ MINIDJ_CORNER_HUD_DIR: '/tmp/c' }, '/appdata')).toBe(join('/appdata', 'VoicemeeterCornerHUD', 'settings.json'));
  expect(cornerHudChecks({})).toEqual([5000, 60000]); expect(cornerHudChecks({ MINIDJ_TEST: '1', MINIDJ_CORNER_HUD_CHECKS_MS: '500,2500' })).toEqual([500, 2500]);
  expect(cornerHudChecks({ MINIDJ_CORNER_HUD_CHECKS_MS: '500' })).toEqual([5000, 60000]); expect(cornerHudChecks({ MINIDJ_TEST: '1', MINIDJ_CORNER_HUD_CHECKS_MS: 'x,-1' })).toEqual([5000, 60000]);
  expect(recordDialogs({ MINIDJ_TEST: '1', MINIDJ_TEST_DIALOGS: 'record' })).toBe(true); expect(recordDialogs({ MINIDJ_TEST_DIALOGS: 'record' })).toBe(false);
});
