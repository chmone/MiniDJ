import { expect, test } from '@playwright/test';
import { existsSync, mkdtempSync, readdirSync, readFileSync, writeFileSync } from 'node:fs'; import { tmpdir } from 'node:os'; import { join } from 'node:path';
import type { AppState } from '../../src/shared/state';
import { launchApp, type AppHandle } from '../support/launch'; import { toneDb } from '../support/measure'; import { readWav, testSignal } from '../support/wav';

const wav = join(mkdtempSync(join(tmpdir(), 'minidj-')), 'signal.wav'); testSignal(wav);
const LONG = { timeout: 15000 };
const ENGINE = 'BrowserWindow.getAllWindows().find((w) => w.webContents.getURL().includes("/engine/"))';
const NAME = /^MiniDJ \d{4}-\d\d-\d\d \d\d-\d\d-\d\d\.wav$/;
const music = () => mkdtempSync(join(tmpdir(), 'minidj-music-'));
const recordOf = async (h: AppHandle) => (await h.main<AppState>('__minidj.bus.appState')).record;
const flowing = (h: AppHandle) => expect.poll(async () => (await h.engineState())?.input.status, LONG).toBe('ok');
const command = (h: AppHandle, cmd: string) => h.main(`__minidj.bus.command({ cmd: "${cmd}" })`);
const secondsAtLeast = (h: AppHandle, n: number) => expect.poll(async () => (await recordOf(h))?.seconds ?? 0, LONG).toBeGreaterThanOrEqual(n);
const restartEngine = async (h: AppHandle) => {
  const first = await h.main<number>(`${ENGINE}.id`); await h.main(`${ENGINE}.webContents.forcefullyCrashRenderer()`);
  await expect.poll(() => h.main<number>(`${ENGINE}?.id ?? -1`), { timeout: 20000 }).not.toBe(first); await flowing(h);
};

test('a recording of the test signal: both tones at their level, each on its own side, in Music/MiniDJ/Recordings, logged by its name only', async () => {
  const dir = music(); const data = mkdtempSync(join(tmpdir(), 'minidj-data-')); let file = '';
  const h = await launchApp({ fakeCapture: wav, env: { MINIDJ_MUSIC_DIR: dir, MINIDJ_USER_DATA: data } });
  try {
    await flowing(h); expect(await recordOf(h)).toEqual({ on: false, seconds: 0, file: null, reason: null });
    await command(h, 'startRecording'); await secondsAtLeast(h, 3); await command(h, 'stopRecording');
    const r = (await recordOf(h))!; expect(r.on).toBe(false); expect(r.file).toMatch(NAME); file = r.file!;
    expect(JSON.stringify(await h.main('__minidj.bus.appState'))).not.toContain(dir);
  } finally { await h.close(); }
  expect(readdirSync(join(dir, 'MiniDJ', 'Recordings'))).toEqual([file]);
  const f = readWav(join(dir, 'MiniDJ', 'Recordings', file));
  expect([f.sampleRate, f.channels, f.bits]).toEqual([48000, 2, 16]); expect(f.dataSize).toBe(f.fileSize - 44); expect(f.l.length / 48000).toBeGreaterThanOrEqual(3); expect(f.l.length / 48000).toBeLessThan(7); // stopped once 3 s were seen: 2 s more of margin for the poll and a slow machine
  const from = f.l.length - 96000;
  expect(toneDb(f.l, 440, 48000, from)).toBeGreaterThan(-22); expect(toneDb(f.l, 440, 48000, from)).toBeLessThan(-18); expect(toneDb(f.r, 440, 48000, from)).toBeLessThan(-60);
  expect(toneDb(f.r, 620, 48000, from)).toBeGreaterThan(-22); expect(toneDb(f.r, 620, 48000, from)).toBeLessThan(-18); expect(toneDb(f.l, 620, 48000, from)).toBeLessThan(-60);
  const log = readFileSync(join(data, 'minidj.log'), 'utf8');
  expect(log).toContain(` INFO Recording started: ${file}\n`); expect(log).toMatch(new RegExp(` INFO Recording stopped: ${file.replace(/[.()]/g, '\\$&')} \\(0:0[3-6]\\)\\n`)); expect(log).not.toContain(dir);
});

test('quitting while recording closes the file with everything in its header', async () => { // Review Focus 1
  const dir = music(); const h = await launchApp({ fakeCapture: wav, env: { MINIDJ_MUSIC_DIR: dir } });
  try {
    await flowing(h); await command(h, 'startRecording'); await secondsAtLeast(h, 2);
    const exited = h.waitForExit(); await command(h, 'quit'); await exited;
  } finally { await h.close(); } // after the quit this only removes the data folder; before it (a failure), it closes the app
  const [file] = readdirSync(join(dir, 'MiniDJ', 'Recordings')); const f = readWav(join(dir, 'MiniDJ', 'Recordings', file!));
  expect(f.dataSize).toBe(f.fileSize - 44); expect(f.riffSize).toBe(f.fileSize - 8); expect(f.dataSize / 192000).toBeGreaterThanOrEqual(2);
});

// The whole-step review, I-2: at the end of the Windows session no shutdown step runs, and a recording's header stayed up to 10 s short.
test('Windows ending the session while recording finishes the file before the handler returns: its header counts everything recorded', async () => {
  const dir = music(); const data = mkdtempSync(join(tmpdir(), 'minidj-data-')); const h = await launchApp({ fakeCapture: wav, env: { MINIDJ_MUSIC_DIR: dir, MINIDJ_USER_DATA: data } });
  try {
    await flowing(h); await command(h, 'startRecording'); await secondsAtLeast(h, 2);
    // Under 10 s in, the header has not been brought up to date yet: only the end of the session can.
    await h.main('BrowserWindow.getAllWindows().find((w) => w.webContents.getURL().includes("/hud/")).emit("session-end", { reasons: ["shutdown"] })');
    // A chunk whose write was under way as the session ended is counted, and lands a moment later as the app ends.
    const [file] = readdirSync(join(dir, 'MiniDJ', 'Recordings')); const path = join(dir, 'MiniDJ', 'Recordings', file!);
    await expect.poll(() => { const w = readWav(path); return w.fileSize - 44 - w.dataSize; }, { timeout: 5000 }).toBe(0);
    const f = readWav(path); expect(f.riffSize).toBe(f.fileSize - 8); expect(f.dataSize / 192000).toBeGreaterThanOrEqual(2);
    expect((await recordOf(h))!.on).toBe(false);
    expect(readFileSync(join(data, 'minidj.log'), 'utf8')).toContain(` INFO Recording stopped as Windows ended the session: ${file}`);
  } finally { await h.close(); }
});

test('a recordings folder that cannot be made: nothing starts, the reason is given, and the music goes on', async () => { // Review Focus 1
  const base = music(); writeFileSync(join(base, 'MiniDJ'), 'a file where the folder should be');
  const h = await launchApp({ fakeCapture: wav, env: { MINIDJ_MUSIC_DIR: base } });
  try {
    await flowing(h); await command(h, 'startRecording');
    await expect.poll(() => recordOf(h), LONG).toEqual({ on: false, seconds: 0, file: null, reason: 'The recordings folder could not be made.' });
    expect((await h.engineState())!.audioFlowing).toBe(true);
  } finally { await h.close(); }
});

test('a sound engine that restarts while recording goes on in the same file', async () => { // Review Focus 1
  const dir = music(); const h = await launchApp({ fakeCapture: wav, env: { MINIDJ_MUSIC_DIR: dir } });
  try {
    await flowing(h); await command(h, 'startRecording'); await secondsAtLeast(h, 2);
    await restartEngine(h); const at = (await recordOf(h))!.seconds; await secondsAtLeast(h, at + 2);
    expect((await recordOf(h))!.on).toBe(true); await command(h, 'stopRecording');
  } finally { await h.close(); }
  const files = readdirSync(join(dir, 'MiniDJ', 'Recordings')); expect(files).toHaveLength(1);
  expect(readWav(join(dir, 'MiniDJ', 'Recordings', files[0]!)).dataSize / 192000).toBeGreaterThanOrEqual(4);
});

// The whole-step review, M-1: a recording started while a new engine page was still starting showed ● REC 0:00 and recorded nothing.
test('a recording started the moment MiniDJ starts records once the engine page has started', async () => {
  const dir = music(); const h = await launchApp({ fakeCapture: wav, env: { MINIDJ_MUSIC_DIR: dir } });
  try {
    // As REC pressed as MiniDJ starts with Windows: the engine window is there, its page usually not listening yet.
    await command(h, 'startRecording'); await secondsAtLeast(h, 2);
    await command(h, 'stopRecording');
  } finally { await h.close(); }
  const [file] = readdirSync(join(dir, 'MiniDJ', 'Recordings')); expect(readWav(join(dir, 'MiniDJ', 'Recordings', file!)).dataSize / 192000).toBeGreaterThanOrEqual(2);
});

test('the record key starts and stops a recording, and Open the recordings folder makes it and asks for it', async () => {
  const dir = music(); const h = await launchApp({ fakeCapture: wav, env: { MINIDJ_MUSIC_DIR: dir } });
  try {
    await flowing(h);
    for (const on of [true, false]) { await h.dispatch({ id: 'record_toggle', phase: 'down' }); await h.dispatch({ id: 'record_toggle', phase: 'up' }); await expect.poll(async () => (await recordOf(h))?.on, LONG).toBe(on); }
    await command(h, 'showRecordings'); await expect.poll(() => h.main<string[]>('__minidj.opened ?? []'), LONG).toEqual([join(dir, 'MiniDJ', 'Recordings')]);
    expect(existsSync(join(dir, 'MiniDJ', 'Recordings'))).toBe(true);
  } finally { await h.close(); }
});
