import { expect, test } from 'vitest';
import { resolveHelper } from '../../../src/main/helper/helperPath';
import { helperLookupEnv, testUserData } from '../../../src/main/testHooks';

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
