import { expect, test, type Page } from '@playwright/test';
import { mkdtempSync, readFileSync, writeFileSync } from 'node:fs'; import { tmpdir } from 'node:os'; import { join, resolve } from 'node:path';
import type { Settings } from '../../src/shared/settings';
import type { AppState } from '../../src/shared/state';
import { launchApp, type AppHandle } from '../support/launch';

const LONG = { timeout: 15000 };
// A window being destroyed can still be listed, its page gone first: it is skipped (reading the page throws "Object has been destroyed").
const WINS = 'BrowserWindow.getAllWindows().filter((w) => !w.isDestroyed() && !w.webContents.isDestroyed() && w.webContents.getURL().includes("/settings/"))';
const settingsOf = (h: AppHandle) => h.main<Settings>('__minidj.settings.get()');
/** Opens the settings window as the tray and the HUD's menu do, and finds its page. */
async function open(h: AppHandle): Promise<Page> { await h.main('__minidj.bus.command({ cmd: "showSettings" })'); const p = await h.windowByPath('/settings/'); await expect(p.getByTestId('settings-root')).toBeVisible(LONG); return p; }
/** Moves a range input as a hand does: its value changes and React hears an input event. */
const slide = (p: Page, testId: string, value: number) => p.getByTestId(testId).evaluate((el, v) => {
  const input = el as HTMLInputElement; Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!.call(input, String(v));
  input.dispatchEvent(new Event('input', { bubbles: true })); input.dispatchEvent(new Event('change', { bubbles: true }));
}, value);
const fake = (sessions: { pid: number; exe: string; active: boolean }[]) => {
  const state = join(mkdtempSync(join(tmpdir(), 'minidj-fh-')), 'state.json');
  writeFileSync(state, JSON.stringify({ cable: 'off', sessions: sessions.map((s) => ({ ...s, device: 'Speakers', deviceId: 'spk' })), calls: [], defaultIsCable: false }));
  return { env: { MINIDJ_HELPER: resolve('tests/support/fake-helper.mjs'), MINIDJ_FAKE_HELPER_STATE: state }, read: () => JSON.parse(readFileSync(state, 'utf8')) };
};

test('Settings… opens one framed window titled MiniDJ settings; asking again brings it to the front; closed, it is made again', async () => {
  const h = await launchApp();
  try {
    const p = await open(h); await h.main('__minidj.bus.command({ cmd: "showSettings" })'); await new Promise((r) => setTimeout(r, 2000)); // a second window would show by then
    expect(await h.main<number>(`${WINS}.length`)).toBe(1); expect(await h.main<string>(`${WINS}[0].getTitle()`)).toBe('MiniDJ settings');
    expect(await h.main<number[]>(`${WINS}[0].getMinimumSize()`)).toEqual([700, 520]); expect(await h.main<boolean>(`${WINS}[0].isFocusable()`)).toBe(true);
    const [w, ht] = await h.main<number[]>(`${WINS}[0].getSize()`); expect(w).toBeGreaterThanOrEqual(700); expect(ht).toBeGreaterThanOrEqual(520);
    expect(await p.locator('nav [data-testid^="section-"]').allTextContents()).toEqual(['Keys', 'Feel', 'Sound', 'Apps', 'Recording', 'Loops and effects', 'Go Live', 'General', 'About']);
    await p.screenshot({ path: 'test-results/settings-keys.png' });
    await h.main(`${WINS}[0].close()`); await expect.poll(() => h.main<number>(`${WINS}.length`), LONG).toBe(0);
    await open(h); expect(await h.main<number>(`${WINS}.length`)).toBe(1);
  } finally { await h.close(); }
});

test('the key editor changes a key at once, marks a duplicate, and the key guide follows; Restore puts the keys back', async () => {
  const h = await launchApp(); const guide = await h.windowByPath('/guide/');
  try {
    const p = await open(h); await p.getByTestId('section-keys').click(); await p.getByTestId('cap-9').click();
    await p.getByTestId('key-press').selectOption('clutch'); await expect.poll(async () => (await settingsOf(h)).musicKeys['9'], LONG).toBe('clutch');
    await expect(guide.getByTestId('guide-key-9')).toContainText('Clutch toggle');
    await expect(p.getByTestId('cap-9')).toHaveClass(/\bdup\b/); await expect(p.getByTestId('cap-+')).toHaveClass(/\bdup\b/); await expect(p.getByTestId('key-press-dups')).toHaveText('Also on +');
    await p.getByTestId('key-layer-*').selectOption('none'); await expect.poll(async () => (await settingsOf(h)).musicStarKeys['9'], LONG).toBe('none');
    await p.getByTestId('macro-f13').selectOption('high_up'); await expect.poll(async () => (await settingsOf(h)).musicMacroKeys.f13, LONG).toBe('high_up');
    await p.getByTestId('keys-restore').click(); await p.getByTestId('keys-restore-yes').click();
    await expect.poll(async () => (await settingsOf(h)).musicKeys['9'], LONG).toBe('high_up'); expect((await settingsOf(h)).musicMacroKeys.f13).toBe('none');
  } finally { await h.close(); }
});

test('a step size changes the labels and what a key does; Restore the default feel puts it back', async () => {
  const h = await launchApp(); const guide = await h.windowByPath('/guide/');
  try {
    const p = await open(h); await p.getByTestId('section-feel').click();
    await slide(p, 'steps-eqDb', 3); await expect(p.getByTestId('steps-eqDb-value')).toHaveText('3 dB');
    await expect.poll(async () => (await settingsOf(h)).steps.eqDb, LONG).toBe(3); await expect(guide.getByTestId('guide-key-9')).toContainText('Highs +3 dB');
    await expect.poll(async () => (await h.engineState()) !== null, LONG).toBe(true);
    await h.dispatch({ id: 'high_up', phase: 'down' }); await h.dispatch({ id: 'high_up', phase: 'up' }); await expect.poll(async () => (await h.engineState())!.music.eqHighDb, LONG).toBeCloseTo(3, 5);
    await p.getByTestId('feel-restore').click(); await expect.poll(async () => (await settingsOf(h)).steps.eqDb, LONG).toBe(1.92);
  } finally { await h.close(); }
});

test('a change the settings would not keep is ignored, and the page goes on showing what is stored', async () => { // Review Focus 2
  const h = await launchApp();
  try {
    const p = await open(h); await p.getByTestId('section-feel').click(); await slide(p, 'steps-eqDb', 3); await expect.poll(async () => (await settingsOf(h)).steps.eqDb, LONG).toBe(3);
    await p.evaluate(() => (window as unknown as { minidj: { command(c: unknown): void } }).minidj.command({ cmd: 'patchSettings', patch: { steps: { eqDb: 60 } } }));
    await new Promise((r) => setTimeout(r, 2000)); expect((await settingsOf(h)).steps.eqDb).toBe(3); await expect(p.getByTestId('steps-eqDb-value')).toHaveText('3 dB');
  } finally { await h.close(); }
});

test('an output that is not connected shows as such while the music plays on, and choosing the default clears it', async () => { // Review Focus 5
  const h = await launchApp();
  try {
    const p = await open(h); await p.getByTestId('section-sound').click();
    await h.main('__minidj.bus.command({ cmd: "patchSettings", patch: { outputDevice: "No Such Speakers" } })');
    await expect(p.getByTestId('sound-output').locator('option:checked')).toHaveText('No Such Speakers (not connected)', LONG);
    await expect(p.getByTestId('sound-output-note')).toHaveText('Playing on the Windows default until it is back.');
    await expect.poll(async () => (await h.engineState())?.audioFlowing ?? false, LONG).toBe(true);
    await p.getByTestId('sound-output').selectOption(''); await expect.poll(async () => (await settingsOf(h)).outputDevice, LONG).toBeNull();
  } finally { await h.close(); }
});

// The whole-step review, I-1: a chosen output that fails while Windows still lists it (another app taking it in exclusive mode, a
// Bluetooth link failing) was never noticed. The fake devices list "Fake Audio Output 1"; the error is the audio context's own event.
test('an output that stops working while listed: the Windows default plays at once, the window says so, and it is tried again when the devices change', async () => {
  const h = await launchApp();
  try {
    const p = await open(h); await p.getByTestId('section-sound').click();
    await p.getByTestId('sound-output').selectOption('Fake Audio Output 1'); await expect.poll(async () => (await settingsOf(h)).outputDevice, LONG).toBe('Fake Audio Output 1');
    await expect.poll(async () => (await h.engineState())?.audioFlowing ?? false, LONG).toBe(true);
    await expect(p.getByTestId('sound-output').locator('option:checked')).toHaveText('Fake Audio Output 1', LONG); await expect(p.getByTestId('sound-output-note')).toHaveCount(0);
    await h.engineCommand({ cmd: 'test:outputError' });
    await expect(p.getByTestId('sound-output').locator('option:checked')).toHaveText('Fake Audio Output 1 (not working)', LONG);
    await expect(p.getByTestId('sound-output-note')).toHaveText('Playing on the Windows default because this device stopped working. MiniDJ tries it again when a sound device is plugged in or out.');
    expect(await h.main<boolean | null>('__minidj.bus.devices?.outputFailed ?? null')).toBe(true);
    await expect.poll(async () => (await h.engineState())?.audioFlowing ?? false, LONG).toBe(true);
    // Windows reports a change in its devices: the chosen device is tried again.
    await h.engine.evaluate(() => navigator.mediaDevices.dispatchEvent(new Event('devicechange')));
    await expect(p.getByTestId('sound-output').locator('option:checked')).toHaveText('Fake Audio Output 1', LONG); await expect(p.getByTestId('sound-output-note')).toHaveCount(0);
  } finally { await h.close(); }
});

// The whole-step review, M-5: a device's name can carry a person's name; only the settings window's own channel carries it.
test("the input in use is named in the settings window only, never in the app's state", async () => {
  const h = await launchApp();
  try {
    const p = await open(h); await p.getByTestId('section-sound').click();
    await expect(p.getByTestId('sound-in-use')).toHaveText('Now in use: Fake Default Audio Input', LONG);
    const s = await h.main<AppState>('__minidj.bus.appState'); expect(s.engine?.input).not.toHaveProperty('label');
    expect(JSON.stringify(s)).not.toContain('Fake Default Audio Input');
  } finally { await h.close(); }
});

test('the apps come from the helper, MiniDJ is never among them, and ticking an app sends it through MiniDJ', async () => {
  const f = fake([{ pid: 10, exe: 'Spotify.exe', active: true }, { pid: 11, exe: 'Game.exe', active: false }, { pid: 12, exe: 'MiniDJ.exe', active: true }]);
  const h = await launchApp({ env: f.env });
  try {
    const p = await open(h); await p.getByTestId('section-apps').click();
    await expect(p.getByTestId('app-Spotify.exe')).toBeChecked(LONG); await expect(p.getByTestId('app-Spotify.exe-note')).toHaveText('Playing');
    await expect(p.getByTestId('app-Game.exe')).not.toBeChecked(); await expect(p.getByTestId('app-Game.exe-note')).toHaveText('Quiet'); await expect(p.getByTestId('app-MiniDJ.exe')).toHaveCount(0);
    await p.getByTestId('app-Game.exe').check(); await expect.poll(async () => (await settingsOf(h)).routedApps, LONG).toEqual(['Spotify.exe', 'Game.exe']);
  } finally { await h.close(); }
});

test('About names VB-CABLE as donationware and opens only its address; the page can neither leave itself nor open a window', async () => {
  const h = await launchApp();
  try {
    const p = await open(h); await p.getByTestId('section-about').click();
    await expect(p.getByTestId('section-body')).toContainText('VB-CABLE is made by VB-Audio. It is donationware:');
    await p.getByTestId('about-vb-cable').click(); await expect.poll(() => h.main<string[]>('__minidj.opened ?? []'), LONG).toEqual(['https://www.vb-cable.com']);
    await p.evaluate(() => { window.open('https://example.com/'); location.href = 'https://example.com/'; }); await new Promise((r) => setTimeout(r, 2000));
    expect(p.url()).toBe('app://minidj/settings/index.html'); expect(await h.main<number>(`${WINS}.length`)).toBe(1);
  } finally { await h.close(); }
});

test('Start with Windows, the keypad switch and the HUD view are saved and followed at once', async () => {
  const h = await launchApp(); const hud = await h.windowByPath('/hud/');
  try {
    const p = await open(h); await p.getByTestId('section-general').click();
    await p.getByTestId('general-start').click(); await expect.poll(async () => (await settingsOf(h)).startWithWindows, LONG).toBe(true);
    await p.getByTestId('general-keypad').click(); await expect(hud.getByTestId('armed-badge')).toHaveText('KEYPAD OFF', LONG);
    await p.getByTestId('general-view').selectOption('compact'); await expect.poll(() => h.main<number[]>('BrowserWindow.getAllWindows().find((w) => w.webContents.getURL().includes("/hud/")).getSize()'), LONG).toEqual([240, 154]);
  } finally { await h.close(); }
});

test('the settings page never sends keys: a keypad key typed in it does not reach the music', async () => {
  const h = await launchApp();
  try {
    const p = await open(h); await expect.poll(async () => (await h.engineState()) !== null, LONG).toBe(true);
    await p.bringToFront(); await p.getByTestId('settings-root').click(); await p.keyboard.press('Numpad9'); await new Promise((r) => setTimeout(r, 2000));
    expect((await h.engineState())!.music.eqHighDb).toBe(0);
  } finally { await h.close(); }
});

test("the other steps' sections change their settings as their own controls do", async () => {
  const h = await launchApp();
  try {
    const p = await open(h);
    await p.getByTestId('section-loops').click(); await p.getByTestId('loops-end').selectOption('continue'); await expect.poll(async () => (await settingsOf(h)).loopEnd, LONG).toBe('continue');
    await p.getByTestId('section-streaming').click(); await p.getByTestId('stream-kbps').selectOption('320'); await expect.poll(async () => (await settingsOf(h)).stream.kbps, LONG).toBe(320);
  } finally { await h.close(); }
});

// The whole-step review, I-3: an input other than VB-CABLE left Spotify sent into a cable nothing listened to. (In a test
// run the engine hears the fake device whatever the setting says; routing follows the setting, as in a real run.)
test('another input than the cable gives Spotify back to the speakers and says so; choosing the cable again sends it through MiniDJ', async () => {
  const f = fake([{ pid: 10, exe: 'Spotify.exe', active: true }]); const h = await launchApp({ env: f.env });
  const calls = () => (f.read().calls as string[][]).map((c) => c.join(' '));
  try {
    await expect.poll(() => calls().includes('audio route set --pid 10'), LONG).toBe(true);
    const p = await open(h); await p.getByTestId('section-sound').click(); await expect(p.getByTestId('sound-input-note')).toHaveCount(0);
    let from = calls().length;
    await p.getByTestId('sound-input').selectOption('Fake Audio Input 1');
    await expect.poll(async () => (await settingsOf(h)).musicInputMatch, LONG).toBe('Fake Audio Input 1');
    await expect.poll(() => f.read().cable, LONG).toBe('off'); expect(calls().slice(from)).toContain('audio route clear --pid 10');
    await expect(p.getByTestId('sound-input-note')).toHaveText('With this input, Spotify plays straight to your speakers, not through MiniDJ, and MiniDJ plays what comes from this input. Choose VB-CABLE to send Spotify through MiniDJ again.');
    expect((await h.main<AppState>('__minidj.bus.appState')).routing).toMatchObject({ holding: false, apps: [], problem: null });
    // Nothing takes the cable again while the other input is chosen (routing decides every 0.5 s: 2.5 s is five decisions).
    from = calls().length; await new Promise((r) => setTimeout(r, 2500)); expect(calls().slice(from).filter((c) => c.startsWith('audio cable on') || c.startsWith('audio route set'))).toEqual([]);
    from = calls().length; await p.getByTestId('sound-input').selectOption('CABLE Output');
    await expect.poll(() => calls().slice(from).includes('audio route set --pid 10'), LONG).toBe(true); expect(f.read().cable).toBe('on');
    await expect(p.getByTestId('sound-input-note')).toHaveCount(0);
  } finally { await h.close(); }
});
