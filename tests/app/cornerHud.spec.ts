import { expect, test } from '@playwright/test';
import { existsSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs'; import { tmpdir } from 'node:os'; import { join, resolve } from 'node:path';
import type { Settings } from '../../src/shared/settings';
import { launchApp, type AppHandle } from '../support/launch';

const LONG = { timeout: 15000 };
const HUD = 'BrowserWindow.getAllWindows().find((w) => w.webContents.getURL().includes("/hud/"))';
const settingsOf = (h: AppHandle) => h.main<Settings>('__minidj.settings.get()');
const messages = (h: AppHandle) => h.main<{ message: string }[]>('__minidj.messages ?? []');
const dataDir = () => mkdtempSync(join(tmpdir(), 'minidj-data-'));
const logOf = (data: string) => readFileSync(join(data, 'minidj.log'), 'utf8');
const count = (text: string, part: string) => text.split(part).length - 1;
const cornerDir = (file: unknown) => { const d = mkdtempSync(join(tmpdir(), 'minidj-chud-')); writeFileSync(join(d, 'settings.json'), typeof file === 'string' ? file : JSON.stringify(file)); return d; };
const started = (h: AppHandle) => expect.poll(async () => (await h.engineState()) !== null, LONG).toBe(true);

test("on first run the Corner HUD's keys and layout are copied and said once, and the next start copies nothing", async () => { // Review Focus 4
  const data = dataDir(); const corner = cornerDir({ key_actions: { '9': 'clutch', enter: 'filter_toggle' }, view_mode: 'small', opacity: 0.7, corner: 'bottom-left', music_g_actions: { F13: 'high_up' } });
  const env = { MINIDJ_USER_DATA: data, MINIDJ_CORNER_HUD_DIR: corner, MINIDJ_TEST_DIALOGS: 'record' };
  let h = await launchApp({ env });
  try {
    await expect.poll(async () => (await messages(h)).map((m) => m.message), LONG).toEqual(['MiniDJ copied your settings from the Corner HUD.']);
    expect(await settingsOf(h)).toMatchObject({ macroKeys: true, hud: { view: 'compact', opacity: 0.7, corner: 'bottom-left' }, musicMacroKeys: { f13: 'high_up' }, musicKeys: { '9': 'clutch', '8': 'none', '/': 'reset_all' } });
    // The message is shown as the HUD window is made, before its page has loaded (until then it has no URL to find it by).
    await expect.poll(() => h.main<number[] | null>(`${HUD}?.getSize() ?? null`), LONG).toEqual([240, 154]); expect(existsSync(join(data, 'settings.json'))).toBe(true);
  } finally { await h.close(); }
  expect(count(logOf(data), " INFO Copied the Corner HUD's keys and layout\n")).toBe(1);
  h = await launchApp({ env });
  try { await started(h); await new Promise((r) => setTimeout(r, 2000)); expect(await messages(h)).toEqual([]); } finally { await h.close(); }
});

test('a Corner HUD file that cannot be read is ignored: no message, one log line', async () => { // Review Focus 4
  const data = dataDir(); const h = await launchApp({ env: { MINIDJ_USER_DATA: data, MINIDJ_CORNER_HUD_DIR: cornerDir('{not json'), MINIDJ_TEST_DIALOGS: 'record' } });
  try { await started(h); await new Promise((r) => setTimeout(r, 2000)); expect(await messages(h)).toEqual([]); expect((await settingsOf(h)).hud.view).toBe('large'); } finally { await h.close(); }
  expect(count(logOf(data), "The Corner HUD's settings could not be read; nothing was copied")).toBe(1);
});

test('Copy from the Corner HUD… copies on request, after asking', async () => {
  const data = dataDir(); writeFileSync(join(data, 'settings.json'), JSON.stringify({ version: 2 })); // not a first run
  const h = await launchApp({ env: { MINIDJ_USER_DATA: data, MINIDJ_CORNER_HUD_DIR: cornerDir({ view_mode: 'small', corner: 'bottom-left' }), MINIDJ_TEST_DIALOGS: 'record' } });
  try {
    await h.main('__minidj.bus.command({ cmd: "showSettings" })'); const p = await h.windowByPath('/settings/'); await p.getByTestId('section-general').click();
    await expect(p.getByTestId('general-corner-hud')).toHaveText('Copy from the Corner HUD…', LONG); expect(await messages(h)).toEqual([]);
    await p.getByTestId('general-corner-hud').click(); await p.getByTestId('general-corner-hud-confirm').click();
    await expect.poll(async () => (await settingsOf(h)).hud, LONG).toMatchObject({ view: 'compact', corner: 'bottom-left' });
    expect((await messages(h)).map((m) => m.message)).toEqual(['MiniDJ copied your settings from the Corner HUD.']);
  } finally { await h.close(); }
});

test('a running Corner HUD is told once ever', async () => {
  const state = join(mkdtempSync(join(tmpdir(), 'minidj-fh-')), 'state.json'); writeFileSync(state, JSON.stringify({ cable: 'off', sessions: [], calls: [], defaultIsCable: false, cornerHud: true }));
  const data = dataDir(); const env = { MINIDJ_HELPER: resolve('tests/support/fake-helper.mjs'), MINIDJ_FAKE_HELPER_STATE: state, MINIDJ_USER_DATA: data, MINIDJ_CORNER_HUD_CHECKS_MS: '500,2500', MINIDJ_TEST_DIALOGS: 'record' };
  let h = await launchApp({ env });
  try {
    await expect.poll(async () => (await messages(h)).map((m) => m.message), LONG).toEqual(['The Corner HUD is running.']);
    await new Promise((r) => setTimeout(r, 4500)); expect(await messages(h)).toHaveLength(1); expect((await settingsOf(h)).cornerHudWarned).toBe(true);
  } finally { await h.close(); }
  expect(count(logOf(data), 'The Corner HUD is running')).toBe(1);
  h = await launchApp({ env });
  try { await started(h); await new Promise((r) => setTimeout(r, 4500)); expect(await messages(h)).toEqual([]); } finally { await h.close(); }
  expect((JSON.parse(readFileSync(state, 'utf8')).calls as string[][]).filter((c) => c[0] === 'corner-hud')).toHaveLength(1); // asked once in all
});
