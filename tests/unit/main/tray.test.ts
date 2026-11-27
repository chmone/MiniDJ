import { expect, test } from 'vitest';
import { buildTrayMenu } from '../../../src/main/tray';
const state = (switchOn: boolean) => ({ engine: null, mode: 'music' as const, keypad: { switchOn, numLockOff: true, armed: switchOn, available: true }, hud: { view: 'large' as const, opacity: 0.94 }, source: { label: 'MUSIC' }, routing: { cable: 'off' as const, holding: false, apps: [], problem: null } });
test('the menu reflects the HUD and the keypad switch', () => {
  const m = buildTrayMenu(state(true), true); expect(m.map((i) => i.label)).toEqual(['Hide HUD', 'Keypad keys', 'Show keybinds', '', 'Quit MiniDJ']); expect(m[1]).toMatchObject({ type: 'checkbox', checked: true, command: { cmd: 'toggleKeypadSwitch' } }); expect(m[4]!.command).toEqual({ cmd: 'quit' });
  expect(buildTrayMenu(state(false), false)[0]!.label).toBe('Show HUD'); expect(buildTrayMenu(state(false), false)[1]!.checked).toBe(false);
});
