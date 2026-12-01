import { expect, test } from 'vitest';
import { updaterKind } from '../../../src/main/update/updaterKind';
const k = (packaged: boolean, platform: NodeJS.Platform, env: NodeJS.ProcessEnv = {}) => updaterKind({ packaged, platform, env });
const t = { MINIDJ_TEST: '1' };
const url = 'http://127.0.0.1:5555/';

test('updates exist only in a packaged MiniDJ on Windows, or in a test run that asks for them', () => {
  expect(k(true, 'win32')).toEqual({ kind: 'github' });
  expect([k(false, 'win32'), k(true, 'linux'), k(false, 'linux')]).toEqual([{ kind: 'off' }, { kind: 'off' }, { kind: 'off' }]);
  // Outside a test run the test settings count for nothing.
  expect(k(true, 'win32', { MINIDJ_UPDATE_URL: url, MINIDJ_FAKE_UPDATER: '/f.json' })).toEqual({ kind: 'github' });
  expect(k(false, 'linux', { MINIDJ_FAKE_UPDATER: '/f.json' })).toEqual({ kind: 'off' });
  // In a test run, only when asked.
  expect(k(true, 'win32', t)).toEqual({ kind: 'off' });
  expect(k(true, 'win32', { ...t, MINIDJ_UPDATE_URL: url })).toEqual({ kind: 'feed', url });
  expect(k(false, 'win32', { ...t, MINIDJ_UPDATE_URL: url })).toEqual({ kind: 'off' });
  expect(k(false, 'linux', { ...t, MINIDJ_FAKE_UPDATER: '/f.json' })).toEqual({ kind: 'fake', file: '/f.json' });
  expect(k(true, 'win32', { ...t, MINIDJ_FAKE_UPDATER: '/f.json', MINIDJ_UPDATE_URL: url })).toEqual({ kind: 'fake', file: '/f.json' });
});
