import { expect, test } from '@playwright/test';
import { appendFileSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs'; import { tmpdir } from 'node:os'; import { join, resolve } from 'node:path';
import { launchApp } from '../support/launch';

const LONG = { timeout: 15000 };
test('the letter preset: the hook is asked for it, the badge says when the letters are armed, and their keys act whatever Num Lock says', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'minidj-fh-')); const state = join(dir, 'state.json'), feed = join(dir, 'keys.txt');
  writeFileSync(state, JSON.stringify({ cable: 'off', sessions: [], calls: [], defaultIsCable: false })); writeFileSync(feed, '');
  const send = (...lines: string[]) => appendFileSync(feed, lines.map((l) => `${l}\n`).join(''));
  const data = mkdtempSync(join(tmpdir(), 'minidj-data-')); writeFileSync(join(data, 'settings.json'), JSON.stringify({ version: 2, letterKeys: true }));
  const h = await launchApp({ env: { MINIDJ_HELPER: resolve('tests/support/fake-helper.mjs'), MINIDJ_FAKE_HELPER_STATE: state, MINIDJ_FAKE_KEYS: feed, MINIDJ_FORCE_HELPER_KEYS: '1', MINIDJ_USER_DATA: data } });
  const hud = await h.windowByPath('/hud/');
  try {
    await expect.poll(() => JSON.parse(readFileSync(state, 'utf8')).keyConfigs?.at(-1)?.letters, LONG).toBe(true);
    await expect.poll(async () => (await h.engineState()) !== null, LONG).toBe(true);
    send('{"numLockOff":false}'); await expect(hud.getByTestId('armed-badge')).toHaveText('NUM LOCK ON', LONG);
    send('{"lettersArmed":true}'); await expect(hud.getByTestId('armed-badge')).toHaveText('LETTER KEYS ARMED', LONG);
    send('{"k":"kp:9","m":64,"d":true}', '{"k":"kp:9","m":64,"d":false}'); await expect.poll(async () => (await h.engineState())!.music.eqHighDb, LONG).toBeCloseTo(1.92, 5);
    send('{"lettersArmed":false}'); await expect(hud.getByTestId('armed-badge')).toHaveText('NUM LOCK ON', LONG);
  } finally { await h.close(); }
});

// Beyond the brief: LETTER KEYS ARMED is the longest badge; like KEYS UNAVAILABLE, it clears the title and the view
// toggle in both views, the compact view keeping only the title's first word.
test('the letter keys badge clears the title and the view toggle in both views', async () => {
  const h = await launchApp(); const hud = await h.windowByPath('/hud/');
  try {
    const badge = hud.getByTestId('armed-badge'); const title = hud.getByTestId('hud-title');
    await h.main('__minidj.bus.setKeypad({ numLockOff: true, available: true, lettersArmed: true })'); await expect(badge).toHaveText('LETTER KEYS ARMED', LONG);
    for (const [view, text] of [['large', 'MINIDJ · MUSIC'], ['compact', 'MINIDJ']] as const) {
      await expect(hud.getByTestId('hud-root')).toHaveAttribute('data-view', view, LONG); await expect(title).toHaveText(text);
      const t = (await title.boundingBox())!; const b = (await badge.boundingBox())!; const toggle = (await hud.getByTestId('view-toggle').boundingBox())!;
      expect(b.x).toBeGreaterThan(t.x + t.width + 10); expect(b.x + b.width).toBeLessThan(toggle.x);
      if (view === 'large') await hud.getByTestId('view-toggle').click();
    }
  } finally { await h.close(); }
});
