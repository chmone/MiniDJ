import type { MenuItemConstructorOptions } from 'electron';
import { expect, test, vi } from 'vitest';
import type { AppCommand } from '../../../src/main/bus';
import { updateMenuItem } from '../../../src/main/update/updateMenu';
import { DEFAULT_SETTINGS, sanitizeSettings } from '../../../src/shared/settings';
import type { RoutingProblem, RoutingState } from '../../../src/shared/state';

vi.mock('electron', () => ({ BrowserWindow: class {}, Menu: {}, screen: {} }));
const { hudMenuTemplate, hudMenuWithUpdate } = await import('../../../src/main/windows/hudWindow');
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
  expect(items[1]!.type).toBe('separator');
  expect(items.filter((i) => i.type !== 'separator').map((i) => i.label)).toEqual([
    'Settings…', 'Keypad keys', 'Macro keys: Ctrl + keypad, Ctrl+Home, F13 to F24', 'Compact view', 'Large view', 'Anchor bottom left', 'Anchor bottom right',
    'Monitor', 'Opacity', 'When a loop ends', 'Hold effects stay on after a double press', 'Look-ahead', 'Go Live', 'Go Live panel…', 'Start recording', 'Show keybinds', 'Hide to tray', 'Quit MiniDJ',
  ]);
  expect(find('Keypad keys').checked).toBe(true); expect(find('Macro keys: Ctrl + keypad, Ctrl+Home, F13 to F24').checked).toBe(false);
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
  click(find('Settings…')); click(find('Keypad keys')); click(find('Macro keys: Ctrl + keypad, Ctrl+Home, F13 to F24')); click(find('Large view')); click(find('Compact view'));
  click(find('Anchor bottom left')); click(find('Monitor 2 (2560×1440)', find('Monitor').submenu as MenuItemConstructorOptions[]));
  click(find('50%', find('Opacity').submenu as MenuItemConstructorOptions[]));
  click(find('Start recording')); click(find('Show keybinds')); click(find('Hide to tray')); click(find('Quit MiniDJ'));
  expect(sent).toEqual([
    { cmd: 'showSettings' }, { cmd: 'setKeypadSwitch', on: false }, { cmd: 'setMacroKeys', on: true }, { cmd: 'toggleHudView' },
    { cmd: 'setCorner', corner: 'bottom-left' }, { cmd: 'setMonitor', index: 1 }, { cmd: 'setOpacity', value: 0.5 },
    { cmd: 'startRecording' }, { cmd: 'showGuide', show: false }, { cmd: 'toggleHud' }, { cmd: 'quit' },
  ]);
});

const routing = (problem: RoutingProblem = null): RoutingState => ({ cable: 'on', holding: problem === null, apps: [], problem });
const labels = (items: MenuItemConstructorOptions[]) => items.filter((i) => i.type !== 'separator').map((i) => i.label);

test('the routing items: a switch everywhere, the Windows pages only on Windows', () => {
  const sent: AppCommand[] = [];
  const s = sanitizeSettings(null);
  const win = hudMenuTemplate(s, displays, (c) => sent.push(c), { state: routing(), windows: true });
  expect(labels(win)).toEqual([
    'Settings…', 'Keypad keys', 'Macro keys: Ctrl + keypad, Ctrl+Home, F13 to F24', 'Compact view', 'Large view', 'Anchor bottom left', 'Anchor bottom right',
    'Monitor', 'Opacity', 'When a loop ends', 'Hold effects stay on after a double press', 'Look-ahead', 'Send apps through MiniDJ', 'Open Windows volume mixer',
    'Go Live', 'Go Live panel…', 'Start recording', 'Show keybinds', 'Hide to tray', 'Quit MiniDJ',
  ]);
  const toggle = win.find((i) => i.label === 'Send apps through MiniDJ')!;
  expect(toggle).toMatchObject({ type: 'checkbox', checked: true });
  (toggle.click as () => void)(); (win.find((i) => i.label === 'Open Windows volume mixer')!.click as () => void)();
  expect(sent).toEqual([{ cmd: 'setRouting', on: false }, { cmd: 'openVolumeMixer' }]);
  const off = hudMenuTemplate(sanitizeSettings({ routingOn: false }), displays, () => {}, { state: routing(), windows: true });
  expect(off.find((i) => i.label === 'Send apps through MiniDJ')!.checked).toBe(false);
  const linux = hudMenuTemplate(s, displays, () => {}, { state: routing('no-cable'), windows: false });
  expect(labels(linux)).toContain('Send apps through MiniDJ');
  expect(labels(linux).filter((l) => /Windows|cable|microphone/.test(l ?? ''))).toEqual([]);
});

test('a missing cable offers how to set it up in place of the installer, and a blocked microphone the privacy page', () => {
  const sent: AppCommand[] = [];
  const s = sanitizeSettings(null);
  const noCable = hudMenuTemplate(s, displays, (c) => sent.push(c), { state: routing('no-cable'), windows: true });
  expect(labels(noCable)).toEqual([
    'Settings…', 'Keypad keys', 'Macro keys: Ctrl + keypad, Ctrl+Home, F13 to F24', 'Compact view', 'Large view', 'Anchor bottom left', 'Anchor bottom right',
    'Monitor', 'Opacity', 'When a loop ends', 'Hold effects stay on after a double press', 'Look-ahead', 'Send apps through MiniDJ', 'Open Windows volume mixer', 'Set up the audio cable…',
    'Go Live', 'Go Live panel…', 'Start recording', 'Show keybinds', 'Hide to tray', 'Quit MiniDJ',
  ]);
  // With consent the switch works as before.
  expect(noCable.find((i) => i.label === 'Send apps through MiniDJ')).toMatchObject({ type: 'checkbox', checked: true, enabled: true });
  (noCable.find((i) => i.label === 'Set up the audio cable…')!.click as () => void)();
  expect(labels(hudMenuTemplate(s, displays, () => {}, { state: routing(), windows: true }))).not.toContain('Set up the audio cable…');
  const mic = hudMenuTemplate(s, displays, (c) => sent.push(c), { state: routing('mic-blocked'), windows: true });
  expect(labels(mic)).not.toContain('Set up the audio cable…');
  (mic.find((i) => i.label === 'Allow microphone access…')!.click as () => void)();
  expect(labels(hudMenuTemplate(s, displays, () => {}, { state: routing(), windows: true }))).not.toContain('Allow microphone access…');
  expect(sent).toEqual([{ cmd: 'cableSetupHelp' }, { cmd: 'openMicPrivacy' }]);
});

test('the Go Live group follows the live state, and each item sends its command', () => {
  const sent: AppCommand[] = [];
  const live = { status: 'live' as const, url: 'https://a.trycloudflare.com', lanUrl: null, listeners: 2, problem: null };
  const items = hudMenuTemplate(sanitizeSettings(null), displays, (c) => sent.push(c), undefined, live);
  const names = labels(items);
  expect(names.slice(names.indexOf('Hold effects stay on after a double press') + 1)).toEqual(['Look-ahead', 'Stop the stream', 'Copy the link', 'Go Live panel…', 'Start recording', 'Show keybinds', 'Hide to tray', 'Quit MiniDJ']);
  for (const label of ['Stop the stream', 'Copy the link', 'Go Live panel…']) (items.find((i) => i.label === label)!.click as () => void)();
  expect(sent).toEqual([{ cmd: 'stopLive' }, { cmd: 'copyLiveLink' }, { cmd: 'showLivePanel' }]);
  const off = hudMenuTemplate(sanitizeSettings(null), displays, (c) => sent.push(c));
  (off.find((i) => i.label === 'Go Live')!.click as () => void)();
  expect(sent.at(-1)).toEqual({ cmd: 'goLive' });
  expect(labels(off)).not.toContain('Copy the link');
});

test('after a failed Go Live the menu offers Try again and Stop the stream, which clears the failure', () => {
  const sent: AppCommand[] = [];
  const failed = { status: 'failed' as const, url: null, lanUrl: null, listeners: 0, problem: 'tunnel-failed' as const };
  const items = hudMenuTemplate(sanitizeSettings(null), displays, (c) => sent.push(c), undefined, failed);
  const names = labels(items);
  expect(names.slice(names.indexOf('Hold effects stay on after a double press') + 1)).toEqual(['Look-ahead', 'Try again', 'Stop the stream', 'Go Live panel…', 'Start recording', 'Show keybinds', 'Hide to tray', 'Quit MiniDJ']);
  for (const label of ['Try again', 'Stop the stream', 'Go Live panel…']) (items.find((i) => i.label === label)!.click as () => void)();
  expect(sent).toEqual([{ cmd: 'goLive' }, { cmd: 'stopLive' }, { cmd: 'showLivePanel' }]);
});

const notSetUp: RoutingState = { cable: 'unavailable', holding: false, apps: [], problem: 'not-set-up' };

test("without Setup's yes the switch is off and cannot be used, and how to set the cable up is offered, on every platform", () => {
  const sent: AppCommand[] = [];
  const s = sanitizeSettings(null);
  expect(s.routingOn).toBe(true);
  const win = hudMenuTemplate(s, displays, (c) => sent.push(c), { state: notSetUp, windows: true });
  const other = hudMenuTemplate(s, displays, (c) => sent.push(c), { state: notSetUp, windows: false });
  expect(labels(win)).toEqual([
    'Settings…', 'Keypad keys', 'Macro keys: Ctrl + keypad, Ctrl+Home, F13 to F24', 'Compact view', 'Large view', 'Anchor bottom left', 'Anchor bottom right',
    'Monitor', 'Opacity', 'When a loop ends', 'Hold effects stay on after a double press', 'Look-ahead', 'Send apps through MiniDJ', 'Open Windows volume mixer', 'Set up the audio cable…',
    'Go Live', 'Go Live panel…', 'Start recording', 'Show keybinds', 'Hide to tray', 'Quit MiniDJ',
  ]);
  expect(labels(other)).toEqual([
    'Settings…', 'Keypad keys', 'Macro keys: Ctrl + keypad, Ctrl+Home, F13 to F24', 'Compact view', 'Large view', 'Anchor bottom left', 'Anchor bottom right',
    'Monitor', 'Opacity', 'When a loop ends', 'Hold effects stay on after a double press', 'Look-ahead', 'Send apps through MiniDJ', 'Set up the audio cable…',
    'Go Live', 'Go Live panel…', 'Start recording', 'Show keybinds', 'Hide to tray', 'Quit MiniDJ',
  ]);
  for (const items of [win, other]) {
    expect(items.find((i) => i.label === 'Send apps through MiniDJ')).toMatchObject({ type: 'checkbox', checked: false, enabled: false });
    (items.find((i) => i.label === 'Set up the audio cable…')!.click as () => void)();
  }
  expect(sent).toEqual([{ cmd: 'cableSetupHelp' }, { cmd: 'cableSetupHelp' }]);
});

test('the guide table lists every keypad key with its action label, then the * layer, then the Enter layer', () => {
  const s = sanitizeSettings({ musicKeys: { ...DEFAULT_SETTINGS.musicKeys, '/': 'music_normalize' } });
  const keys = guideKeys(s);
  expect(keys).toHaveLength(46);
  expect(keys.slice(0, 16).map((k) => k.key)).toEqual(['0', '1', '2', '3', '4', '5', '6', '7', '8', '9', '.', '/', '*', '-', '+', 'enter']);
  expect(keys.slice(31).map((k) => k.key)).toEqual(['enter+0', 'enter+1', 'enter+2', 'enter+3', 'enter+4', 'enter+5', 'enter+6', 'enter+7', 'enter+8', 'enter+9', 'enter+.', 'enter+/', 'enter+*', 'enter+-', 'enter++']);
  expect(keys).toContainEqual({ key: '9', label: 'Highs +1.92 dB' });
  expect(keys).toContainEqual({ key: 'enter', label: 'Toggle music filter' });
  expect(keys).toContainEqual({ key: '/', label: 'Normalize EQ and gain' });
  expect(keys).toContainEqual({ key: '*', label: 'Hold for the grey line' });
  expect(keys).toContainEqual({ key: '*+9', label: 'Highs +6 dB' });
  expect(keys).toContainEqual({ key: '*+enter', label: 'Filter to centre' });
  expect(keys).toContainEqual({ key: '*+/', label: 'No assignment' });
  expect(keys).toContainEqual({ key: 'enter+4', label: 'Loop on / off' });
  expect(keys).toContainEqual({ key: 'enter+.', label: 'Brake / back' });
  expect(keys).toContainEqual({ key: 'enter+/', label: 'Next effect' });
  expect(keys).toContainEqual({ key: 'enter+*', label: 'Hold effect' });
  expect(keys.some((k) => k.key === '*+*' || k.key === 'enter+enter')).toBe(false);
  expect(guideKeys(sanitizeSettings({ musicEnterKeys: { '4': 'none' } })).find((k) => k.key === 'enter+4')).toEqual({ key: 'enter+4', label: 'No assignment' });
  expect(guideKeys(sanitizeSettings(null)).find((k) => k.key === '/')).toEqual({ key: '/', label: 'Reset all' });
  const empty = Object.fromEntries(Object.keys(s.musicStarKeys).map((k) => [k, 'none']));
  expect(guideKeys(sanitizeSettings({ musicStarKeys: empty })).find((k) => k.key === '*')).toEqual({ key: '*', label: 'No assignment' });
  expect(guideKeys(sanitizeSettings({ musicKeys: { '*': 'clutch' } })).find((k) => k.key === '*')).toEqual({ key: '*', label: 'Clutch toggle' });
});
test('the loop-end choice and the latch sit after Opacity, reflect the settings and send their commands', () => {
  const { items, sent, find, click } = menu(sanitizeSettings({ loopEnd: 'continue', holdLatch: true }));
  const order = items.filter((i) => i.type !== 'separator').map((i) => i.label);
  expect(order.indexOf('When a loop ends')).toBe(order.indexOf('Opacity') + 1);
  expect(order.indexOf('Hold effects stay on after a double press')).toBe(order.indexOf('Opacity') + 2);
  const loopEnd = find('When a loop ends').submenu as MenuItemConstructorOptions[];
  expect(loopEnd.map((m) => [m.label, m.type, m.checked])).toEqual([['Rejoin Spotify', 'radio', false], ['Carry on from the loop', 'radio', true]]);
  expect(find('Hold effects stay on after a double press')).toMatchObject({ type: 'checkbox', checked: true });
  click(find('Rejoin Spotify', loopEnd)); click(find('Carry on from the loop', loopEnd)); click(find('Hold effects stay on after a double press'));
  expect(sent).toEqual([{ cmd: 'setLoopEnd', end: 'rejoin' }, { cmd: 'setLoopEnd', end: 'continue' }, { cmd: 'setHoldLatch', on: false }]);
  const plain = menu();
  expect((plain.find('When a loop ends').submenu as MenuItemConstructorOptions[]).map((m) => m.checked)).toEqual([true, false]);
  expect(plain.find('Hold effects stay on after a double press').checked).toBe(false);
});

test("the guide's labels follow the step sizes", () => {
  const keys = guideKeys(sanitizeSettings({ steps: { eqDb: 3, bigEqDb: 9 } }));
  expect(keys).toContainEqual({ key: '9', label: 'Highs +3 dB' }); expect(keys).toContainEqual({ key: '*+9', label: 'Highs +9 dB' });
  expect(guideKeys(sanitizeSettings(null))).toContainEqual({ key: '9', label: 'Highs +1.92 dB' });
});

test('while recording the item says Stop recording, and it comes after the routing items and Go Live', () => {
  const sent: AppCommand[] = []; const rec = { on: true, seconds: 12, file: 'MiniDJ 2026-12-01 21-05-09.wav', reason: null };
  const items = hudMenuTemplate(sanitizeSettings(null), displays, (c) => sent.push(c), { state: routing(), windows: true }, undefined, rec);
  const l = labels(items); expect(l).not.toContain('Start recording');
  expect(l.indexOf('Stop recording')).toBeGreaterThan(l.indexOf('Send apps through MiniDJ')); expect(l.indexOf('Stop recording')).toBeGreaterThan(l.indexOf('Go Live'));
  expect(l.indexOf('Stop recording')).toBe(l.indexOf('Show keybinds') - 1);
  (items.find((i) => i.label === 'Stop recording')!.click as () => void)(); expect(sent).toEqual([{ cmd: 'stopRecording' }]);
});

test('the update item sits just before Quit MiniDJ with a separator before it, and sends its command', () => {
  const sent: AppCommand[] = []; const send = (c: AppCommand) => sent.push(c);
  const base = hudMenuTemplate(sanitizeSettings(null), displays, send, { state: routing(), windows: true });
  const ready = hudMenuWithUpdate(base, updateMenuItem({ status: 'ready', version: '0.2.1', percent: null }), send);
  expect(labels(ready)).toEqual([...labels(base).slice(0, -1), 'Restart to update to 0.2.1', 'Quit MiniDJ']);
  expect(ready.at(-3)?.type).toBe('separator');
  (ready.at(-2)!.click as () => void)(); expect(sent).toEqual([{ cmd: 'restartToUpdate' }]);
  const busy = hudMenuWithUpdate(base, updateMenuItem({ status: 'downloading', version: '0.2.1', percent: 37 }), send);
  expect(busy.at(-2)).toMatchObject({ label: 'Downloading update 0.2.1… 37%', enabled: false });
  (busy.at(-2)!.click as () => void)(); expect(sent).toHaveLength(1);
  expect(labels(hudMenuWithUpdate(base, updateMenuItem({ status: 'idle', version: null, percent: null }), send)).at(-2)).toBe('Check for updates');
  expect(hudMenuWithUpdate(base, null, send)).toEqual(base);
});

test('the Look-ahead item follows the latch, shows whether it is on and sends setLookAhead', () => {
  const sent: AppCommand[] = []; const on = hudMenuTemplate(sanitizeSettings(null), displays, (c) => sent.push(c), undefined, undefined, undefined, true);
  const l = on.filter((i) => i.type !== 'separator').map((i) => i.label); expect(l.indexOf('Look-ahead')).toBe(l.indexOf('Hold effects stay on after a double press') + 1);
  const item = on.find((i) => i.label === 'Look-ahead')!; expect(item).toMatchObject({ type: 'checkbox', checked: true }); (item.click as () => void)();
  const off = menu(); expect(off.find('Look-ahead').checked).toBe(false); off.click(off.find('Look-ahead'));
  expect([...sent, ...off.sent]).toEqual([{ cmd: 'setLookAhead', on: false }, { cmd: 'setLookAhead', on: true }]);
});
