import { expect, test } from 'vitest';
import { UPDATE_READY_TIP, insertBeforeQuit, updateMenuItem } from '../../../src/main/update/updateMenu';
import type { UpdateStatus } from '../../../src/main/update/updateService';
const at = (status: UpdateStatus, version: string | null = null, percent: number | null = null) => updateMenuItem({ status, version, percent });
const check = { cmd: 'checkForUpdates' } as const;

test('the menu item follows the update state', () => {
  expect(at('off')).toBeNull();
  expect(at('idle')).toEqual({ label: 'Check for updates', enabled: true, command: check });
  expect(at('checking')).toEqual({ label: 'Checking for updates…', enabled: false, command: null });
  expect(at('current')).toEqual({ label: 'No update available · check again', enabled: true, command: check });
  expect(at('downloading', '0.2.1')).toEqual({ label: 'Downloading update 0.2.1…', enabled: false, command: null });
  expect(at('downloading', '0.2.1', 37)).toEqual({ label: 'Downloading update 0.2.1… 37%', enabled: false, command: null });
  expect(at('ready', '0.2.1')).toEqual({ label: 'Restart to update to 0.2.1', enabled: true, command: { cmd: 'restartToUpdate' } });
  expect(at('error')).toEqual({ label: 'Update check failed · try again', enabled: true, command: check });
  expect(UPDATE_READY_TIP).toBe(' · update ready');
});

test('the item goes just before Quit MiniDJ, with one separator before it', () => {
  const sep = { label: '', type: 'separator' }; const item = { label: 'X' }; const l = (xs: { label?: string }[]) => xs.map((x) => x.label);
  const withSep = [{ label: 'A' }, sep, { label: 'Quit MiniDJ' }];
  expect(l(insertBeforeQuit(withSep, item, sep))).toEqual(['A', '', 'X', 'Quit MiniDJ']);
  expect(l(insertBeforeQuit([{ label: 'A' }, { label: 'B' }, { label: 'Quit MiniDJ' }], item, sep))).toEqual(['A', 'B', '', 'X', 'Quit MiniDJ']);
  expect(l(insertBeforeQuit([{ label: 'A' }], item, sep))).toEqual(['A', '', 'X']);
  expect(l(withSep)).toEqual(['A', '', 'Quit MiniDJ']);
});
