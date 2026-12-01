import { expect, test } from 'vitest';
import { applySettingsPatch } from '../../../src/shared/settingsPatch';
import { DEFAULT_SETTINGS, sanitizeSettings } from '../../../src/shared/settings';

const base = () => sanitizeSettings(null);

test('a patch changes exactly the fields it names: objects key by key, lists whole', () => {
  const s = applySettingsPatch(base(), { hud: { opacity: 0.5 }, musicKeys: { '9': 'clutch' }, routedApps: ['Game.exe'] })!;
  expect(s.hud).toEqual({ ...DEFAULT_SETTINGS.hud, opacity: 0.5 }); expect(s.musicKeys).toEqual({ ...DEFAULT_SETTINGS.musicKeys, '9': 'clutch' }); expect(s.routedApps).toEqual(['Game.exe']);
  expect({ ...s, hud: DEFAULT_SETTINGS.hud, musicKeys: DEFAULT_SETTINGS.musicKeys, routedApps: DEFAULT_SETTINGS.routedApps }).toEqual(DEFAULT_SETTINGS);
  expect(applySettingsPatch(base(), {})).toEqual(DEFAULT_SETTINGS);
});

test('a patch is ignored whole when anything in it would not be kept exactly as given', () => { // Review Focus 2
  for (const bad of [
    { hud: { opacity: 7 } }, // clamped to 1
    { hud: { opacity: 0.5 }, feel: { tapSeconds: 0.9 } }, // one bad field spoils the whole patch
    { musicKeys: { '9': 'explode' } }, { routedApps: [' Spotify.exe '] }, { hud: null }, { feel: 'fast' }, { macroKeys: 1 },
  ]) expect(applySettingsPatch(base(), bad), JSON.stringify(bad)).toBeNull();
});

test('a patch may not name the version, a field the settings do not have, or a key a field does not have', () => {
  for (const bad of [{ version: 2 }, { zzz: 1 }, { musicKeys: { zzz: 'clutch' } }, { hud: { colour: 'red' } }, JSON.parse('{"__proto__":{"macroKeys":true}}'), JSON.parse('{"hud":{"__proto__":{"x":1}}}')]) {
    expect(applySettingsPatch(base(), bad), JSON.stringify(bad)).toBeNull();
  }
  for (const bad of [null, 5, 'x', [], [{ macroKeys: true }]]) expect(applySettingsPatch(base(), bad), JSON.stringify(bad)).toBeNull();
});

test('the base is left as it was, and the result shares nothing with the patch', () => {
  const b = base(); const p = { routedApps: ['A.exe'], hud: { opacity: 0.5 } }; const s = applySettingsPatch(b, p)!;
  expect(b).toEqual(DEFAULT_SETTINGS); s.routedApps.push('B.exe'); s.hud.opacity = 1; expect(p).toEqual({ routedApps: ['A.exe'], hud: { opacity: 0.5 } });
});

test("the new fields take patches too, and MiniDJ in the apps spoils one", () => { // Review Focus 2
  expect(applySettingsPatch(base(), { steps: { eqDb: 3 }, musicMacroKeys: { f13: 'clutch' }, outputDevice: 'Headphones (USB)' })).toMatchObject({ steps: { eqDb: 3 }, musicMacroKeys: { f13: 'clutch' }, outputDevice: 'Headphones (USB)' });
  expect(applySettingsPatch(base(), { routedApps: ['Spotify.exe', 'MiniDJ.exe'] })).toBeNull(); expect(applySettingsPatch(base(), { steps: { filter: 1.5 } })).toBeNull();
});
