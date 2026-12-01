import { expect, test } from '@playwright/test';
import { mkdtempSync } from 'node:fs'; import { tmpdir } from 'node:os'; import { join } from 'node:path';
import type { MusicActionId } from '../../src/shared/actions';
import { launchApp } from '../support/launch'; import { rhythmWav } from '../support/rhythm'; import { testSignal } from '../support/wav';
const wav = join(mkdtempSync(join(tmpdir(), 'minidj-')), 'signal.wav'); testSignal(wav);
test('loop on and off through the engine, on the tempo it follows', async () => { // I-3
  const rhythm = join(mkdtempSync(join(tmpdir(), 'minidj-')), 'rhythm.wav'); rhythmWav(rhythm, 120, 8);
  const h = await launchApp({ fakeCapture: rhythm });
  try {
    await expect.poll(async () => (await h.engineState())?.input.status, { timeout: 10000 }).toBe('ok');
    // The loop is pressed once the beat is followed (about 4 s of rhythm), so it is cut on the tracked grid, whose beat is not a whole number of frames.
    const tempo = async () => (await h.engineState())?.tempo ?? null;
    await expect.poll(async () => { const t = await tempo(); return t !== null && Math.abs(t - 120) < 1; }, { timeout: 30000 }).toBe(true);
    const live = await h.probe([60], 1); expect(live.rmsDb[0]).toBeGreaterThan(-40);
    await h.dispatch({ id: 'loop_toggle', phase: 'down' }); await h.dispatch({ id: 'loop_toggle', phase: 'up' });
    await expect.poll(async () => (await h.engineState())?.tape?.mode, { timeout: 5000 }).toBe('loop');
    const looped = await h.probe([60], 1); // two of the loop's four beats: it replays the rhythm, kicks and all
    const s = (await h.engineState())!;
    expect(s.tape).toMatchObject({ mode: 'loop', loopBeats: 4 });
    expect(Math.abs(looped.rmsDb[0] - live.rmsDb[0])).toBeLessThan(3);
    expect(Math.abs(looped.toneDb[0][0]! - live.toneDb[0][0]!)).toBeLessThan(3);
    await h.dispatch({ id: 'loop_toggle', phase: 'down' }); await h.dispatch({ id: 'loop_toggle', phase: 'up' });
    // Live again at the end of the loop's cycle: four beats of the tempo followed, plus 2.5 s.
    const cycleMs = (4 * 60000) / (s.tempo ?? 120);
    await expect.poll(async () => (await h.engineState())?.tape?.mode, { timeout: cycleMs + 2500 }).toBe('live');
  } finally { await h.close(); }
});
test('the extra effect is chosen and held through the engine: the gate chops the music while held', async () => {
  const h = await launchApp({ fakeCapture: wav });
  try {
    await expect.poll(async () => (await h.engineState())?.input.status, { timeout: 10000 }).toBe('ok');
    const tap = async (id: MusicActionId) => { await h.dispatch({ id, phase: 'down' }); await h.dispatch({ id, phase: 'up' }); };
    const fx = async () => (await h.engineState())?.fx;
    await expect.poll(fx, { timeout: 5000 }).toMatchObject({ extra: 'flanger', extraOn: false });
    const base = (await h.probe([1000], 1)).toneDb[0]![0]!;
    await tap('fx_next'); await tap('fx_next'); await expect.poll(fx, { timeout: 5000 }).toMatchObject({ extra: 'gate', extraOn: false });
    await h.dispatch({ id: 'fx_hold', phase: 'down' }); await expect.poll(fx, { timeout: 5000 }).toMatchObject({ extra: 'gate', extraOn: true });
    expect((await h.probe([1000], 1)).toneDb[0]![0]!).toBeLessThan(base - 4); // open half of every eighth of a second (no tempo in a steady tone): about 6 dB down
    await h.dispatch({ id: 'fx_hold', phase: 'up' }); await expect.poll(fx, { timeout: 5000 }).toMatchObject({ extra: 'gate', extraOn: false });
    expect(Math.abs((await h.probe([1000], 1)).toneDb[0]![0]! - base)).toBeLessThan(1);
  } finally { await h.close(); }
});
test('a 120 BPM rhythm is followed: the engine reports 120 BPM', async () => {
  const rhythm = join(mkdtempSync(join(tmpdir(), 'minidj-')), 'rhythm.wav'); rhythmWav(rhythm, 120, 8);
  const h = await launchApp({ fakeCapture: rhythm });
  try {
    await expect.poll(async () => { const t = (await h.engineState())?.tempo ?? null; return t !== null && Math.abs(t - 120) < 1; }, { timeout: 30000 }).toBe(true);
  } finally { await h.close(); }
});
