import type { MenuItemConstructorOptions } from 'electron';
import { expect, test, vi } from 'vitest';
import type { AppCommand } from '../../../src/main/bus';
import { DEFAULT_SETTINGS, sanitizeSettings } from '../../../src/shared/settings';

vi.mock('electron', () => ({ BrowserWindow: class {}, Menu: {}, screen: {} }));
const { hudMenuTemplate } = await import('../../../src/main/windows/hudWindow');
const { guideKeys } = await import('../../../src/main/windows/guideWindow');

const displays = [{ x: 0, y: 0, width: 1920, height: 1080 }, { x: 1920, y: 0, width: 2560, height: 1440 }];

function menu(s = sanitizeSettings(null)) {
  const sent: AppCommand[] = [];
  const items = hudMenuTemplate(s, displays, (c) => sent.push(c));
  const find = (label: string, list: MenuItemConstructorOptions[] = items): MenuItemConstructorOptions => {
    const item = list.find((i) => i.label === label);
    if (!item) throw new Error(`no item ${label}`);
    return item;
  };
  const click = (item: MenuItemConstructorOptions) => (item.click as () => void)();
  return { items, sent, find, click };
}

test('the menu has the items in order and reflects the settings', () => {
  const { items, find } = menu();
  expect(items.filter((i) => i.type !== 'separator').map((i) => i.label)).toEqual([
    'Keypad keys', 'Macro keys: Ctrl + keypad', 'Compact view', 'Large view', 'Anchor bottom left', 'Anchor bottom right',
    'Monitor', 'Opacity', 'Show keybinds', 'Hide to tray', 'Quit MiniDJ',
  ]);
  expect(find('Keypad keys').checked).toBe(true); expect(find('Macro keys: Ctrl + keypad').checked).toBe(false);
  expect(find('Large view').checked).toBe(true); expect(find('Compact view').checked).toBe(false);
  expect(find('Anchor bottom right').checked).toBe(true); expect(find('Show keybinds').checked).toBe(true);
  const monitors = find('Monitor').submenu as MenuItemConstructorOptions[];
  expect(monitors.map((m) => [m.label, m.checked])).toEqual([['Monitor 1 (1920×1080)', true], ['Monitor 2 (2560×1440)', false]]);
  const opacity = find('Opacity').submenu as MenuItemConstructorOptions[];
  expect(opacity.map((o) => o.label)).toEqual(['100%', '90%', '80%', '70%', '60%', '50%', '40%', '30%', '20%']);
});

test('every item sends a command through the bus', () => {
  const s = sanitizeSettings({ ...DEFAULT_SETTINGS, hud: { ...DEFAULT_SETTINGS.hud, opacity: 0.7 } });
  const { sent, find, click } = menu(s);
  expect((find('Opacity').submenu as MenuItemConstructorOptions[]).find((o) => o.checked)?.label).toBe('70%');
  click(find('Keypad keys')); click(find('Macro keys: Ctrl + keypad')); click(find('Large view')); click(find('Compact view'));
  click(find('Anchor bottom left')); click(find('Monitor 2 (2560×1440)', find('Monitor').submenu as MenuItemConstructorOptions[]));
  click(find('50%', find('Opacity').submenu as MenuItemConstructorOptions[]));
  click(find('Show keybinds')); click(find('Hide to tray')); click(find('Quit MiniDJ'));
  expect(sent).toEqual([
    { cmd: 'setKeypadSwitch', on: false }, { cmd: 'setMacroKeys', on: true }, { cmd: 'toggleHudView' },
    { cmd: 'setCorner', corner: 'bottom-left' }, { cmd: 'setMonitor', index: 1 }, { cmd: 'setOpacity', value: 0.5 },
    { cmd: 'showGuide', show: false }, { cmd: 'toggleHud' }, { cmd: 'quit' },
  ]);
});

test('the guide table lists every keypad key with its action label', () => {
  const s = sanitizeSettings({ musicKeys: { ...DEFAULT_SETTINGS.musicKeys, '/': 'music_normalize' } });
  const keys = guideKeys(s);
  expect(keys).toHaveLength(16);
  expect(keys).toContainEqual({ key: '9', label: 'Highs +1.92 dB' });
  expect(keys).toContainEqual({ key: 'enter', label: 'Toggle music filter' });
  expect(keys).toContainEqual({ key: '*', label: 'No assignment' });
  expect(keys).toContainEqual({ key: '/', label: 'Normalize EQ and gain' });
});
