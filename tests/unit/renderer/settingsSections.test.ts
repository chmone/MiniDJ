import { expect, test } from 'vitest';
import { SettingsPage } from '../../../src/renderer/settings/SettingsPage';
import { SECTIONS, type SectionProps } from '../../../src/renderer/settings/sections';
import { KeyInspector, KeyPicture, MacroKeys } from '../../../src/renderer/settings/sections/keys';
import { MUSIC_ACTIONS } from '../../../src/shared/actions';
import { DEFAULT_SETTINGS, KEYPAD_KEYS, MACRO_KEYS, sanitizeSettings } from '../../../src/shared/settings';
import type { SettingsInfo } from '../../../src/shared/settingsInfo';
import type { AppState } from '../../../src/shared/state';
import { markup, options, selected, tag, text } from './markup';

const INFO: SettingsInfo = { version: '0.2.0', windows: true, inputs: ['CABLE Output (VB-Audio Virtual Cable)', 'Microphone (USB Mic)'], outputs: ['Speakers (Realtek)', 'Headphones (USB)'], outputMissing: false, outputFailed: false, inUse: 'CABLE Output (VB-Audio Virtual Cable)',
  apps: [{ exe: 'Spotify.exe', playing: true }, { exe: 'Game.exe', playing: false }, { exe: 'MiniDJ.exe', playing: true }], appsListable: true, displays: ['Monitor 1 (1920×1080)', 'Monitor 2 (2560×1440)'], cornerHudFile: false };
const STATE = { engine: { seq: 1, audioFlowing: true, input: { status: 'ok', fillMs: 80, underruns: 0 }, music: { gainDb: 0, muted: false, clutched: false, fadedOut: false, eqLowDb: 0, eqMidDb: 0, eqHighDb: 0, filterPos: 0, filterOn: true, peakDb: [-20, -20] } },
  mode: 'music', keypad: { switchOn: true, numLockOff: true, armed: true, available: true }, hud: { view: 'large', opacity: 0.94 }, source: { label: 'SPOTIFY' }, routing: { cable: 'on', holding: true, apps: ['Spotify.exe'], problem: null } } as unknown as AppState;
const props = (o: Partial<SectionProps> = {}): SectionProps => ({ settings: sanitizeSettings(null), info: INFO, state: STATE, patch: () => {}, send: () => {}, ...o });
const render = (id: string, o?: Partial<SectionProps>) => markup(SECTIONS.find((s) => s.id === id)!.Component, props(o));

test('the page: its sections down the left in order, the first one open', () => {
  expect(SECTIONS.map((s) => [s.id, s.title])).toEqual([['keys', 'Keys'], ['feel', 'Feel'], ['sound', 'Sound'], ['apps', 'Apps'], ['recording', 'Recording'], ['loops', 'Loops and effects'], ['streaming', 'Go Live'], ['general', 'General'], ['about', 'About']]);
  const html = markup(SettingsPage, props());
  expect(tag(html, 'settings-root')).not.toBe(''); expect(tag(html, 'section-keys')).toContain('class="on"'); expect(text(html, 'section-sound')).toBe('Sound');
  expect(html).toContain('<h1>Keys</h1>');
});
test('Feel: each slider shows its value, and its range lets every default be set', () => {
  const html = render('feel');
  expect(['feel-tapSeconds', 'feel-holdDelaySeconds', 'feel-holdSecondsCentreToEnd', 'steps-eqDb', 'steps-volumeDb', 'steps-filter', 'steps-bigEqDb', 'steps-bigVolumeDb', 'steps-bigFilter'].map((id) => text(html, `${id}-value`)))
    .toEqual(['0.06 s', '0.25 s', '2 s', '1.92 dB', '2 dB', '1 step', '6 dB', '6 dB', '4 steps']);
  expect(tag(html, 'steps-eqDb')).toMatch(/min="0.5"/); expect(tag(html, 'steps-eqDb')).toMatch(/max="6"/); expect(tag(html, 'steps-eqDb')).toMatch(/step="0.01"/);
  expect(tag(html, 'feel-holdDelaySeconds')).toMatch(/step="0.05"/); expect(text(html, 'feel-restore')).toBe('Restore the default feel');
});
test('Sound: the cable offered by its short name, other inputs by theirs, the outputs, and a missing output as not connected', () => {
  let html = render('sound');
  expect(options(html, 'sound-input')).toEqual([['CABLE Output', 'VB-CABLE (CABLE Output)'], ['Microphone (USB Mic)', 'Microphone (USB Mic)']]); expect(selected(html, 'sound-input')).toBe('CABLE Output');
  expect(text(html, 'sound-in-use')).toBe('Now in use: CABLE Output (VB-Audio Virtual Cable)');
  // "Now in use" comes from the window's own channel, never from the app's state (the whole-step review, M-5).
  expect(text(render('sound', { info: { ...INFO, inUse: null } }), 'sound-in-use')).toBe('Now in use: nothing yet');
  expect(options(html, 'sound-output')).toEqual([['', 'Windows default'], ['Speakers (Realtek)', 'Speakers (Realtek)'], ['Headphones (USB)', 'Headphones (USB)']]); expect(selected(html, 'sound-output')).toBe('');
  expect(text(html, 'sound-output-note')).toBeNull(); expect(text(html, 'sound-no-cable')).toBeNull();
  html = render('sound', { settings: sanitizeSettings({ outputDevice: 'Gone (USB)' }), info: { ...INFO, outputMissing: true } });
  expect(options(html, 'sound-output')).toContainEqual(['Gone (USB)', 'Gone (USB) (not connected)']); expect(selected(html, 'sound-output')).toBe('Gone (USB)');
  expect(text(html, 'sound-output-note')).toBe('Playing on the Windows default until it is back.');
  html = render('sound', { state: { ...STATE, routing: { ...STATE.routing, problem: 'not-set-up' } } });
  expect(text(html, 'sound-no-cable')).toBe('MiniDJ is not using VB-CABLE on this PC. Run MiniDJ Setup again to use it.');
});
test('Sound: another input than the cable says that Spotify then plays straight to the speakers; the cable says nothing', () => { // the whole-step review, I-3
  const note = 'With this input, Spotify plays straight to your speakers, not through MiniDJ, and MiniDJ plays what comes from this input. Choose VB-CABLE to send Spotify through MiniDJ again.';
  let html = render('sound', { settings: sanitizeSettings({ musicInputMatch: 'Microphone (USB Mic)' }) });
  expect(selected(html, 'sound-input')).toBe('Microphone (USB Mic)'); expect(text(html, 'sound-input-note')).toBe(note); expect(tag(html, 'sound-input-note')).toContain('warning');
  // A setting typed into settings.json that is not offered is still another input.
  html = render('sound', { settings: sanitizeSettings({ musicInputMatch: 'Line In' }) }); expect(text(html, 'sound-input-note')).toBe(note);
  for (const match of ['CABLE Output', 'CABLE Output (VB-Audio Virtual Cable)']) expect(text(render('sound', { settings: sanitizeSettings({ musicInputMatch: match }) }), 'sound-input-note'), match).toBeNull();
});
test('Sound: a chosen output that stopped working is marked so, with the Windows default playing and when it is tried again', () => { // the whole-step review, I-1
  const settings = sanitizeSettings({ outputDevice: 'Headphones (USB)' });
  let html = render('sound', { settings, info: { ...INFO, outputFailed: true } });
  expect(options(html, 'sound-output')).toEqual([['', 'Windows default'], ['Speakers (Realtek)', 'Speakers (Realtek)'], ['Headphones (USB)', 'Headphones (USB) (not working)']]); expect(selected(html, 'sound-output')).toBe('Headphones (USB)');
  expect(text(html, 'sound-output-note')).toBe('Playing on the Windows default because this device stopped working. MiniDJ tries it again when a sound device is plugged in or out.');
  html = render('sound', { settings }); expect(options(html, 'sound-output')).toContainEqual(['Headphones (USB)', 'Headphones (USB)']); expect(text(html, 'sound-output-note')).toBeNull();
  // Not listed at all, it is not connected rather than not working.
  html = render('sound', { settings: sanitizeSettings({ outputDevice: 'Gone (USB)' }), info: { ...INFO, outputMissing: true, outputFailed: true } });
  expect(options(html, 'sound-output')).toContainEqual(['Gone (USB)', 'Gone (USB) (not connected)']); expect(text(html, 'sound-output-note')).toBe('Playing on the Windows default until it is back.');
});
test('Apps: the apps making sound, then the chosen ones not running, never MiniDJ itself', () => {
  let html = render('apps', { settings: sanitizeSettings({ routedApps: ['Spotify.exe', 'Old.exe'] }) });
  expect(tag(html, 'apps-routing')).toContain('aria-checked="true"');
  expect([...html.matchAll(/data-testid="app-([^"]+)"/g)].map((m) => m[1]!).filter((x) => !x.endsWith('-note'))).toEqual(['Spotify.exe', 'Game.exe', 'Old.exe']);
  expect([tag(html, 'app-Spotify.exe'), tag(html, 'app-Old.exe')].every((t) => t.includes('checked=""'))).toBe(true); expect(tag(html, 'app-Game.exe')).not.toContain('checked=""');
  expect(['app-Spotify.exe-note', 'app-Game.exe-note', 'app-Old.exe-note'].map((id) => text(html, id))).toEqual(['Playing', 'Quiet', 'Not running']);
  expect(tag(html, 'app-MiniDJ.exe')).toBe('');
  html = render('apps', { info: { ...INFO, apps: [], appsListable: false } }); expect(text(html, 'apps-unlisted')).toBe('This PC cannot list the apps making sound.');
});
test('Recording: start or stop, where the files go, the format, the last recording and its error', () => {
  let html = render('recording'); expect(text(html, 'record-button')).toBe('Start recording'); expect(html).toContain('Recordings go to Music › MiniDJ › Recordings.');
  expect(text(html, 'record-format')).toBe('WAV, 48 kHz, 16-bit stereo: about 660 MB an hour. A recording longer than about five hours continues in a second file.');
  html = render('recording', { state: { ...STATE, record: { on: true, seconds: 75, file: 'MiniDJ 2026-12-01 21-05-09.wav', reason: null } } });
  expect(text(html, 'record-button')).toBe('Stop recording'); expect(text(html, 'record-last')).toBe('Recording: MiniDJ 2026-12-01 21-05-09.wav (1:15)');
  html = render('recording', { state: { ...STATE, record: { on: false, seconds: 75, file: 'MiniDJ 2026-12-01 21-05-09.wav', reason: 'The disk is full.' } } });
  expect(text(html, 'record-last')).toBe('Last recording: MiniDJ 2026-12-01 21-05-09.wav (1:15)'); expect(text(html, 'record-reason')).toBe('The disk is full.'); expect(tag(html, 'record-reason')).toContain('error');
});
test('Loops and effects, as set', () => {
  const html = render('loops', { settings: sanitizeSettings({ loopEnd: 'continue', holdLatch: true }) });
  expect(options(html, 'loops-end')).toEqual([['rejoin', 'Rejoin Spotify'], ['continue', 'Carry on from the loop']]); expect(selected(html, 'loops-end')).toBe('continue');
  expect(tag(html, 'loops-latch')).toContain('aria-checked="true"');
});
test('Go Live, as set', () => {
  const html = render('streaming', { settings: sanitizeSettings({ stream: { kbps: 320, cap: 10, lan: true, dj: 'Night' } }) });
  expect(tag(html, 'stream-dj')).toContain('value="Night"'); expect(options(html, 'stream-kbps')).toEqual([['128', '128 kbps'], ['192', '192 kbps'], ['256', '256 kbps'], ['320', '320 kbps']]);
  expect(selected(html, 'stream-kbps')).toBe('320'); expect(text(html, 'stream-cap-value')).toBe('10 listeners'); expect(tag(html, 'stream-lan')).toContain('aria-checked="true"');
});
test("General: the choices as they are set, and the Corner HUD's button only when its file is there", () => {
  let html = render('general', { settings: sanitizeSettings({ startWithWindows: true, hud: { view: 'compact', corner: 'bottom-left', monitor: 1, opacity: 0.94 } }) });
  expect(tag(html, 'general-start')).toContain('aria-checked="true"'); expect(tag(html, 'general-keypad')).toContain('aria-checked="true"');
  expect([selected(html, 'general-view'), selected(html, 'general-corner'), selected(html, 'general-monitor')]).toEqual(['compact', 'bottom-left', '1']);
  expect(options(html, 'general-monitor')).toEqual([['0', 'Monitor 1 (1920×1080)'], ['1', 'Monitor 2 (2560×1440)']]); expect(text(html, 'general-opacity-value')).toBe('94 %');
  expect(tag(html, 'general-corner-hud')).toBe('');
  html = render('general', { info: { ...INFO, cornerHudFile: true, windows: false } });
  expect(text(html, 'general-corner-hud')).toBe('Copy from the Corner HUD…'); expect(tag(html, 'general-start')).not.toContain('disabled'); expect(html).toContain('Takes effect on Windows only.');
});
test('About: the version, VB-CABLE as donationware with its address, and where the log is', () => {
  const html = render('about');
  expect(text(html, 'about-version')).toBe('MiniDJ 0.2.0'); expect(html).toContain('VB-CABLE is made by VB-Audio. It is donationware: '); expect(text(html, 'about-vb-cable')).toBe('www.vb-cable.com');
  expect(text(html, 'about-log')).toBe("MiniDJ's log is %APPDATA%\\MiniDJ\\minidj.log.");
});
test('About names cloudflared and its licence', () => { expect(text(render('about'), 'about-cloudflared')).toBe('The Go Live link uses cloudflared by Cloudflare, under the Apache License 2.0.'); });
test('Keys: the keypad as the guide draws it, each key with its action, its * line, and the layer key with its hold line', () => {
  const html = markup(KeyPicture, { settings: sanitizeSettings(null), selected: '9', onSelect: () => {} });
  expect([...html.matchAll(/data-testid="cap-([^"]+)"/g)].map((m) => m[1]).sort()).toEqual([...KEYPAD_KEYS].sort());
  expect(text(html, 'cap-9')).toContain('Highs +1.92 dB'); expect(text(html, 'capline-9-*')).toBe('* Highs +6 dB'); expect(text(html, 'capline-/-*')).toBe('* —');
  expect(text(html, 'caphold-*')).toBe('Hold: * line'); expect(tag(html, 'capline-*-*')).toBe('');
  expect(tag(html, 'cap-9')).toMatch(/class="cap selected"/); expect(html).toContain('Off arms the keys');
});
test("Keys: Enter's cap shows its hold line now that its layer is a settings field", () => {
  const html = markup(KeyPicture, { settings: sanitizeSettings(null), selected: '9', onSelect: () => {} });
  expect(text(html, 'caphold-enter')).toBe('Hold: Enter line'); expect(tag(html, 'capline-9-enter')).not.toBe('');
});
test("Keys: the chosen key's dropdowns, a layer key's note, and every action in each list", () => {
  const s = sanitizeSettings(null);
  let html = markup(KeyInspector, { settings: s, keyId: '9', patch: () => {} });
  expect(html).toContain('<h2>Key 9</h2>'); expect(selected(html, 'key-press')).toBe('high_up'); expect(selected(html, 'key-layer-*')).toBe('high_up_big');
  expect(options(html, 'key-press')[0]).toEqual(['none', 'No assignment']); expect(options(html, 'key-press')).toHaveLength(1 + MUSIC_ACTIONS.length);
  html = markup(KeyInspector, { settings: s, keyId: '*', patch: () => {} });
  expect(text(html, 'key-layer-*-note')).toBe('Held, it gives the other keys their * line.'); expect(tag(html, 'key-layer-*')).toBe('');
});
test('Keys: a key given twice is marked on both caps and named in the inspector', () => {
  const s = sanitizeSettings({ musicKeys: { ...DEFAULT_SETTINGS.musicKeys, '8': 'clutch' } });
  const pic = markup(KeyPicture, { settings: s, selected: '8', onSelect: () => {} });
  expect(tag(pic, 'cap-8')).toMatch(/\bdup\b/); expect(tag(pic, 'cap-+')).toMatch(/\bdup\b/); expect(tag(pic, 'cap-5')).not.toMatch(/\bdup\b/);
  expect(text(markup(KeyInspector, { settings: s, keyId: '8', patch: () => {} }), 'key-press-dups')).toBe('Also on +');
});
test('Keys: the macro keys, dimmed while they are off, each with its dropdown', () => {
  let html = markup(MacroKeys, { settings: sanitizeSettings(null), patch: () => {} });
  expect(tag(html, 'macro-switch')).toContain('aria-checked="false"'); expect(text(html, 'macro-switch')).toContain('Ctrl + keypad, Ctrl+Home and F13 to F24');
  expect([...html.matchAll(/<select[^>]*data-testid="macro-([^"]+)"/g)].map((m) => m[1])).toEqual([...MACRO_KEYS]); expect(tag(html, 'macros')).toMatch(/\bdim\b/);
  html = markup(MacroKeys, { settings: sanitizeSettings({ macroKeys: true, musicMacroKeys: { f13: 'clutch' } }), patch: () => {} });
  expect(tag(html, 'macros')).not.toMatch(/\bdim\b/); expect(selected(html, 'macro-f13')).toBe('clutch'); expect(text(html, 'macro-f13-dups')).toBe('Also on +');
});
test('Keys: the letter preset, and each cap with its letter while it is on', () => {
  expect(tag(render('keys'), 'letter-switch')).toContain('aria-checked="false"'); expect(tag(render('keys'), 'capletter-9')).toBe('');
  const html = render('keys', { settings: sanitizeSettings({ letterKeys: true }) });
  expect(tag(html, 'letter-switch')).toContain('aria-checked="true"'); expect(text(html, 'capletter-9')).toBe('Q'); expect(text(html, 'capletter-enter')).toBe('T');
  expect(html).toContain('Ctrl+Alt+F12 switches the letter keys on and off.');
});
test('Loops and effects: the Look-ahead switch follows the engine, the length follows the settings', () => {
  const lookAhead = { bars: 2, frames: 192000, heardFrame: 0, heardMoves: true, grid: null, sampleRate: 48000, at: 0 };
  const on = render('loops', { settings: sanitizeSettings({ lookAhead: { bars: 4 } }), state: { ...STATE, engine: { ...STATE.engine, lookAhead } } as never });
  expect(tag(on, 'loops-lookahead')).toContain('aria-checked="true"'); expect(selected(on, 'loops-lookahead-bars')).toBe('4');
  expect(options(on, 'loops-lookahead-bars')).toEqual([['1', '1 bar'], ['2', '2 bars'], ['4', '4 bars']]);
  const off = render('loops'); expect(tag(off, 'loops-lookahead')).toContain('aria-checked="false"'); expect(selected(off, 'loops-lookahead-bars')).toBe('2');
  expect(tag(render('loops', { state: { ...STATE, engine: null } as never }), 'loops-lookahead')).toContain('disabled');
});
