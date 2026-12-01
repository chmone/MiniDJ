import { expect, test, vi } from 'vitest';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, statSync, utimesSync, writeFileSync } from 'node:fs'; import { tmpdir } from 'node:os'; import { join } from 'node:path';
import { SettingsStore } from '../../../src/main/settingsStore'; import { DEFAULT_SETTINGS } from '../../../src/shared/settings';
const dir = () => mkdtempSync(join(tmpdir(), 'minidj-set-'));
test('a missing file gives defaults and update persists', () => { const d = dir(); const a = new SettingsStore(d); expect(a.load()).toEqual(DEFAULT_SETTINGS); a.update((s) => { s.hud.view = 'compact'; }); expect(new SettingsStore(d).load().hud.view).toBe('compact'); expect(existsSync(join(d, 'settings.json.tmp'))).toBe(false); });
test('a corrupt file is set aside and defaults are used', () => { const d = dir(); writeFileSync(join(d, 'settings.json'), '{not json'); expect(new SettingsStore(d).load()).toEqual(DEFAULT_SETTINGS); expect(readFileSync(join(d, 'settings.bad.json'), 'utf8')).toBe('{not json'); });
test('an old file with missing and out-of-range values still loads', () => { const d = dir(); writeFileSync(join(d, 'settings.json'), JSON.stringify({ version: 0, hud: { opacity: -3 }, keypadSwitchOn: false })); const s = new SettingsStore(d).load(); expect(s.version).toBe(2); expect(s.hud.opacity).toBe(0.2); expect(s.keypadSwitchOn).toBe(false); expect(s.musicKeys['8']).toBe('high_down'); });

test('valid JSON of the wrong shape is sanitised without a bad-file copy', () => {
  const d = dir(); writeFileSync(join(d, 'settings.json'), '[1,2]');
  expect(new SettingsStore(d).load()).toEqual(DEFAULT_SETTINGS); expect(existsSync(join(d, 'settings.bad.json'))).toBe(false);
});
test('a newer corrupt file replaces an older bad copy', () => {
  const d = dir(); writeFileSync(join(d, 'settings.bad.json'), 'old'); writeFileSync(join(d, 'settings.json'), '{{');
  new SettingsStore(d).load(); expect(readFileSync(join(d, 'settings.bad.json'), 'utf8')).toBe('{{');
});
test('get loads first, and callers cannot change the store through returned objects', () => {
  const d = dir(); writeFileSync(join(d, 'settings.json'), JSON.stringify({ macroKeys: true }));
  const s = new SettingsStore(d); const a = s.get(); expect(a.macroKeys).toBe(true);
  a.macroKeys = false; a.routedApps.push('z'); expect(s.get().macroKeys).toBe(true); expect(s.get().routedApps).toEqual(['Spotify.exe']);
  const b = s.update((x) => { x.hud.opacity = 0.5; }); b.hud.opacity = 1; expect(s.get().hud.opacity).toBe(0.5);
});
test('update sanitises the result and creates the directory', () => {
  const d = join(dir(), 'sub', 'deeper'); const s = new SettingsStore(d);
  expect(s.update((x) => { x.hud.opacity = 9; }).hud.opacity).toBe(1);
  expect(JSON.parse(readFileSync(join(d, 'settings.json'), 'utf8')).hud.opacity).toBe(1);
});
test('a failed save is logged, never thrown, and the new settings stay in memory', () => {
  const d = dir(); mkdirSync(join(d, 'settings.json')); // a directory where the file should go: the rename fails
  const err = vi.spyOn(console, 'error').mockImplementation(() => {});
  const s = new SettingsStore(d); s.load();
  expect(() => s.update((x) => { x.macroKeys = true; })).not.toThrow();
  expect(s.get().macroKeys).toBe(true); expect(err).toHaveBeenCalled(); err.mockRestore();
  expect(existsSync(join(d, 'settings.json.tmp'))).toBe(false);
});

test('an update that changes nothing does not touch the file', () => {
  const d = dir(); const s = new SettingsStore(d);
  s.update((x) => { x.macroKeys = true; });
  const f = join(d, 'settings.json'); utimesSync(f, 1000, 1000);
  s.update((x) => { x.macroKeys = true; });
  expect(statSync(f).mtimeMs).toBe(1000000);
  s.update((x) => { x.macroKeys = false; });
  expect(statSync(f).mtimeMs).not.toBe(1000000);
});
test('a file with a byte-order mark loads normally', () => {
  const d = dir(); writeFileSync(join(d, 'settings.json'), '\uFEFF' + JSON.stringify({ macroKeys: true }));
  expect(new SettingsStore(d).load().macroKeys).toBe(true); expect(existsSync(join(d, 'settings.bad.json'))).toBe(false);
});

test('the first run is the one that finds no settings file; a broken file is not a first run', () => {
  const d = dir(); const a = new SettingsStore(d); a.load(); expect(a.firstRun).toBe(true);
  a.update((s) => { s.macroKeys = true; }); const b = new SettingsStore(d); b.load(); expect(b.firstRun).toBe(false);
  const e = dir(); writeFileSync(join(e, 'settings.json'), '{not json'); const c = new SettingsStore(e); c.load(); expect(c.firstRun).toBe(false);
});
test('put saves the settings even when nothing changed, sanitised', () => {
  const d = dir(); const s = new SettingsStore(d); s.load(); expect(s.put(DEFAULT_SETTINGS)).toEqual(DEFAULT_SETTINGS);
  expect(JSON.parse(readFileSync(join(d, 'settings.json'), 'utf8'))).toEqual(DEFAULT_SETTINGS);
  expect(s.put({ ...DEFAULT_SETTINGS, hud: { ...DEFAULT_SETTINGS.hud, opacity: 9 } }).hud.opacity).toBe(1); expect(s.get().hud.opacity).toBe(1);
});
