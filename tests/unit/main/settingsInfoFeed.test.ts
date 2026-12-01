import { afterEach, beforeEach, expect, test, vi } from 'vitest';
import type { EngineDevices } from '../../../src/engine/devices';
import { APPS_EVERY_MS, monitorLabels, SettingsInfoFeed, type InfoSources } from '../../../src/main/settingsInfoFeed';
import type { SoundApp } from '../../../src/main/soundApps';
import type { SettingsInfo } from '../../../src/shared/settingsInfo';

beforeEach(() => vi.useFakeTimers()); afterEach(() => vi.useRealTimers());
const sources = (o: Partial<InfoSources> & { apps?: SoundApp[][]; dev?: EngineDevices | null } = {}) => {
  const lists = o.apps ?? [[]]; let calls = 0;
  const src: InfoSources = { version: '1.2.3', windows: false, devices: () => o.dev ?? null, listApps: async () => lists[Math.min(calls++, lists.length - 1)]!, appsListable: () => true, displays: () => [{ width: 1920, height: 1080 }], cornerHudFile: () => false, ...o };
  return { src, calls: () => calls };
};

test('the displays are named as the HUD menu names them, and a polling period of 3 s', () => {
  expect(monitorLabels([{ width: 1920, height: 1080 }, { width: 2560, height: 1440 }])).toEqual(['Monitor 1 (1920×1080)', 'Monitor 2 (2560×1440)']); expect(APPS_EVERY_MS).toBe(3000);
});
test('what the window is told: the version, the platform, the devices, the displays and the Corner HUD file', () => {
  const f = new SettingsInfoFeed(sources({ dev: { inputs: ['A'], outputs: ['B'], outputMissing: true, outputFailed: false, inUse: 'A' } }).src);
  expect(f.info).toEqual({ version: '1.2.3', windows: false, inputs: ['A'], outputs: ['B'], outputMissing: true, outputFailed: false, inUse: 'A', apps: [], appsListable: true, displays: ['Monitor 1 (1920×1080)'], cornerHudFile: false });
  expect(new SettingsInfoFeed(sources().src).info).toMatchObject({ inputs: [], outputs: [], outputMissing: false, outputFailed: false, inUse: null });
  expect(new SettingsInfoFeed(sources({ dev: { inputs: [], outputs: ['B'], outputMissing: false, outputFailed: true, inUse: null } }).src).info.outputFailed).toBe(true);
});
test('while started the apps are listed at once and every 3 s, the window is told only when the list changed, and stop ends it', async () => {
  const spotify = { exe: 'Spotify.exe', playing: true }; const game = { exe: 'Game.exe', playing: false };
  const s = sources({ apps: [[spotify], [spotify], [spotify, game]] }); const f = new SettingsInfoFeed(s.src); const told: SettingsInfo[] = []; f.on('info', (i: SettingsInfo) => told.push(i));
  f.start(); f.start(); await vi.advanceTimersByTimeAsync(0); expect(s.calls()).toBe(1); expect(told.map((i) => i.apps)).toEqual([[spotify]]);
  await vi.advanceTimersByTimeAsync(3000); expect(s.calls()).toBe(2); expect(told).toHaveLength(1);
  await vi.advanceTimersByTimeAsync(3000); expect(told.at(-1)!.apps).toEqual([spotify, game]);
  f.stop(); await vi.advanceTimersByTimeAsync(9000); expect(s.calls()).toBe(3);
});
test('a listing that fails keeps the last list', async () => {
  let n = 0; const f = new SettingsInfoFeed(sources({ listApps: async () => { if (n++ > 0) throw new Error('helper gone'); return [{ exe: 'Spotify.exe', playing: true }]; } }).src);
  f.start(); await vi.advanceTimersByTimeAsync(3000); expect(f.info.apps).toEqual([{ exe: 'Spotify.exe', playing: true }]); f.stop();
});
test('a refresh tells the window only when something changed', () => {
  let dev: EngineDevices | null = null; let file = false; const f = new SettingsInfoFeed(sources({ devices: () => dev, cornerHudFile: () => file }).src); const told: SettingsInfo[] = []; f.on('info', (i: SettingsInfo) => told.push(i));
  f.refresh(); expect(told).toEqual([]);
  dev = { inputs: ['A'], outputs: [], outputMissing: false, outputFailed: false, inUse: null }; f.refresh(); file = true; f.refresh(); f.refresh();
  expect(told.map((i) => [i.inputs, i.cornerHudFile])).toEqual([[['A'], false], [['A'], true]]);
});
