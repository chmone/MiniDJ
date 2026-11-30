import { expect, test } from '@playwright/test';
import { mkdtempSync, readFileSync, writeFileSync } from 'node:fs'; import { tmpdir } from 'node:os'; import { join, resolve } from 'node:path';
import { launchApp } from '../support/launch';
const fake = () => { const state = join(mkdtempSync(join(tmpdir(), 'minidj-fh-')), 'state.json'); writeFileSync(state, JSON.stringify({ cable: 'off', sessions: [{ pid: 10, exe: 'Spotify.exe', device: 'Speakers', deviceId: 'spk', active: true }], calls: [], defaultIsCable: false })); return { state, env: { MINIDJ_HELPER: resolve('tests/support/fake-helper.mjs'), MINIDJ_FAKE_HELPER_STATE: state }, read: () => JSON.parse(readFileSync(state, 'utf8')) }; };
const routed = (f: ReturnType<typeof fake>) => () => f.read().sessions[0].deviceId as string;
test('Windows going to sleep gives Spotify back to the speakers, and waking takes it back through MiniDJ', async () => {
  const f = fake(); const h = await launchApp({ env: f.env });
  try {
    await expect.poll(routed(f), { timeout: 15000 }).toContain('cable');
    await h.app.evaluate(({ powerMonitor }) => { powerMonitor.emit('suspend'); });
    await expect.poll(() => f.read().cable, { timeout: 5000 }).toBe('off'); expect(routed(f)()).toBe('spk');
    await expect.poll(async () => (await h.main<{ routing: { waking?: boolean } }>('__minidj.bus.appState')).routing.waking, { timeout: 5000 }).toBe(true);
    await new Promise((r) => setTimeout(r, 3000)); expect(f.read().cable).toBe('off');
    const guards = (f.read().guardEnds ?? []) as string[]; expect(guards).toEqual([]);
    await h.app.evaluate(({ powerMonitor }) => { powerMonitor.emit('resume'); });
    await expect.poll(() => f.read().cable, { timeout: 10000 }).toBe('on');
    await expect.poll(routed(f), { timeout: 10000 }).toContain('cable');
    // The log is written in the background: wait for its last line, then read the others.
    const log = () => readFileSync(join(h.userData, 'minidj.log'), 'utf8');
    await expect.poll(log, { timeout: 5000 }).toContain('Routing: took hold of the cable: Windows has woken up');
    expect(log()).toContain('Routing: Windows is going to sleep'); expect(log()).toContain('Routing: let go of the cable: Windows is going to sleep');
    expect(log()).toContain('Routing: Windows has woken up');
  } finally { await h.close(); }
});
