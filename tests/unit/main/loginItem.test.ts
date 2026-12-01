import { expect, test, vi } from 'vitest';
import { LOGIN_ITEM_NAME, syncLoginItem, type LoginItems } from '../../../src/main/loginItem';

const fake = (names: string[]) => {
  const calls: unknown[][] = [];
  const items: LoginItems = { getLoginItemSettings: (o) => (calls.push(['get', o]), { launchItems: names.map((name) => ({ name })) }), setLoginItemSettings: (s) => void calls.push(['set', s]) };
  return { calls, items, sets: () => calls.filter((c) => c[0] === 'set') };
};
const win = { packaged: true, platform: 'win32' as const, exePath: 'C:\\Apps\\MiniDJ\\MiniDJ.exe' };

test('in a packaged app on Windows the entry named MiniDJ is written when the setting is on and it is missing, and removed when off and present', () => {
  expect(LOGIN_ITEM_NAME).toBe('MiniDJ');
  const a = fake(['OneDrive']); expect(syncLoginItem(a.items, true, win)).toBe(true); expect(a.sets()).toEqual([['set', { openAtLogin: true, path: win.exePath, name: 'MiniDJ' }]]);
  const b = fake(['MiniDJ']); expect(syncLoginItem(b.items, false, win)).toBe(true); expect(b.sets()).toEqual([['set', { openAtLogin: false, path: win.exePath, name: 'MiniDJ' }]]);
});

test('an entry that agrees with the setting is left alone, even one switched off in Task Manager', () => {
  const a = fake(['MiniDJ', 'OneDrive']); expect(syncLoginItem(a.items, true, win)).toBe(false); expect(a.sets()).toEqual([]);
  const b = fake(['OneDrive']); expect(syncLoginItem(b.items, false, win)).toBe(false); expect(b.sets()).toEqual([]);
});

test('nothing is read or written outside a packaged app on Windows', () => {
  for (const o of [{ ...win, packaged: false }, { ...win, platform: 'linux' as const }]) { const a = fake([]); expect(syncLoginItem(a.items, true, o)).toBe(false); expect(a.calls).toEqual([]); }
});

test('a failing call is logged, never thrown', () => {
  const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
  const items: LoginItems = { getLoginItemSettings: () => ({ launchItems: [] }), setLoginItemSettings: () => { throw new Error('denied'); } };
  expect(syncLoginItem(items, true, win)).toBe(false); expect(warn.mock.calls[0]![0]).toMatch(/^Start with Windows: /); warn.mockRestore();
});
