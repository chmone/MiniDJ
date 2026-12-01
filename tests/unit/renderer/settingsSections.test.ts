import { expect, test } from 'vitest';
import { SettingsPage } from '../../../src/renderer/settings/SettingsPage';
import { SECTIONS, type SectionProps } from '../../../src/renderer/settings/sections';
import { sanitizeSettings } from '../../../src/shared/settings';
import type { SettingsInfo } from '../../../src/shared/settingsInfo';
import type { AppState } from '../../../src/shared/state';
import { markup, options, selected, tag, text } from './markup';

const INFO: SettingsInfo = { version: '0.2.0', windows: true, inputs: ['CABLE Output (VB-Audio Virtual Cable)', 'Microphone (USB Mic)'], outputs: ['Speakers (Realtek)', 'Headphones (USB)'], outputMissing: false,
  apps: [{ exe: 'Spotify.exe', playing: true }, { exe: 'Game.exe', playing: false }, { exe: 'MiniDJ.exe', playing: true }], appsListable: true, displays: ['Monitor 1 (1920×1080)', 'Monitor 2 (2560×1440)'], cornerHudFile: false };
const STATE = { engine: { seq: 1, audioFlowing: true, input: { status: 'ok', label: 'CABLE Output (VB-Audio Virtual Cable)', fillMs: 80, underruns: 0 }, music: { gainDb: 0, muted: false, clutched: false, fadedOut: false, eqLowDb: 0, eqMidDb: 0, eqHighDb: 0, filterPos: 0, filterOn: true, peakDb: [-20, -20] } },
  mode: 'music', keypad: { switchOn: true, numLockOff: true, armed: true, available: true }, hud: { view: 'large', opacity: 0.94 }, source: { label: 'SPOTIFY' }, routing: { cable: 'on', holding: true, apps: ['Spotify.exe'], problem: null } } as unknown as AppState;
const props = (o: Partial<SectionProps> = {}): SectionProps => ({ settings: sanitizeSettings(null), info: INFO, state: STATE, patch: () => {}, send: () => {}, ...o });
const render = (id: string, o?: Partial<SectionProps>) => markup(SECTIONS.find((s) => s.id === id)!.Component, props(o));

test('the page: its sections down the left in order, the first one open', () => {
  expect(SECTIONS.map((s) => [s.id, s.title])).toEqual([['feel', 'Feel'], ['sound', 'Sound'], ['apps', 'Apps'], ['recording', 'Recording'], ['general', 'General'], ['about', 'About']]);
  const html = markup(SettingsPage, props());
  expect(tag(html, 'settings-root')).not.toBe(''); expect(tag(html, 'section-feel')).toContain('class="on"'); expect(text(html, 'section-sound')).toBe('Sound');
  expect(html).toContain('<h1>Feel</h1>');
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
  expect(options(html, 'sound-output')).toEqual([['', 'Windows default'], ['Speakers (Realtek)', 'Speakers (Realtek)'], ['Headphones (USB)', 'Headphones (USB)']]); expect(selected(html, 'sound-output')).toBe('');
  expect(text(html, 'sound-output-note')).toBeNull(); expect(text(html, 'sound-no-cable')).toBeNull();
  html = render('sound', { settings: sanitizeSettings({ outputDevice: 'Gone (USB)' }), info: { ...INFO, outputMissing: true } });
  expect(options(html, 'sound-output')).toContainEqual(['Gone (USB)', 'Gone (USB) (not connected)']); expect(selected(html, 'sound-output')).toBe('Gone (USB)');
  expect(text(html, 'sound-output-note')).toBe('Playing on the Windows default until it is back.');
  html = render('sound', { state: { ...STATE, routing: { ...STATE.routing, problem: 'not-set-up' } } });
  expect(text(html, 'sound-no-cable')).toBe('MiniDJ is not using VB-CABLE on this PC. Run MiniDJ Setup again to use it.');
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
