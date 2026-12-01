// Streaming: Go Live in the built app, end to end on any platform. The tunnel program is the stand-in
// (tests/support/fake-cloudflared.mjs); the listener page opens in Playwright's Chromium at the stream's loopback
// address and plays the app's real stream of the test signal (440 Hz on the left, 620 Hz on the right).
import { chromium, expect, test, type Browser, type Page } from '@playwright/test';
import { lstatSync, mkdtempSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { connect } from 'node:net';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { PROBLEM_WORDS } from '../../src/renderer/live/words';
import { LIVE_OFF, type LiveState } from '../../src/shared/stream';
import { launchApp, type AppHandle } from '../support/launch';
import { removeDir } from '../support/removeDir';
import { testSignal } from '../support/wav';

const dir = mkdtempSync(join(tmpdir(), 'minidj-stream-'));
const wav = join(dir, 'signal.wav'); testSignal(wav);
const FAKE = resolve(import.meta.dirname, '../support/fake-cloudflared.mjs');
const ENGINE = 'BrowserWindow.getAllWindows().find((w) => w.webContents.getURL().includes("/engine/"))';
const LIVE_WINDOWS = 'BrowserWindow.getAllWindows().filter((w) => w.webContents.getURL().includes("/live/")).length';
const HOT = 'rgb(255, 90, 31)', AMBER = 'rgb(255, 176, 32)';
const MARKERS = { 'X-Forwarded-For': '203.0.113.77', 'CF-Connecting-IP': '203.0.113.78', 'True-Client-IP': '203.0.113.79', Forwarded: 'for=203.0.113.80' };

let runs = 0;
/** The stand-in tunnel program in `mode` ('' for one that works), logging its starts to a file of its own. */
function tunnelEnv(mode: string, more: Record<string, string> = {}): { log: string; env: Record<string, string> } {
  const log = join(dir, `fake-cloudflared-${++runs}.log`);
  return { log, env: { MINIDJ_TUNNEL_PROGRAM: FAKE, FAKE_CLOUDFLARED_LOG: log, FAKE_CLOUDFLARED: mode, ...more } };
}
/** The process ids of every tunnel program the app started. */
function fakePids(log: string): number[] {
  let text = '';
  try { text = readFileSync(log, 'utf8'); } catch { return []; }
  return text.split('\n').filter((l) => l.trim() !== '').map((l) => JSON.parse(l) as { pid: number; event: string }).filter((e) => e.event === 'start').map((e) => e.pid);
}
function running(pid: number): boolean {
  try { process.kill(pid, 0); return true; } catch (e) { return (e as NodeJS.ErrnoException).code === 'EPERM'; }
}
const refused = (port: number) => new Promise<boolean>((res) => {
  const s = connect(port, '127.0.0.1');
  s.once('connect', () => { s.destroy(); res(false); });
  s.once('error', (e: NodeJS.ErrnoException) => res(e.code === 'ECONNREFUSED'));
});

const live = (h: AppHandle) => h.main<LiveState>('__minidj.bus.appState.live');
const command = (h: AppHandle, c: object) => h.main(`__minidj.bus.command(${JSON.stringify(c)})`);
const clipboardText = (h: AppHandle) => h.app.evaluate(({ clipboard }) => clipboard.readText());
const loopbackUrl = (h: AppHandle) => h.main<string>('__minidj.goLive.loopbackUrl');
const colourOf = (page: Page, testId: string) => page.getByTestId(testId).evaluate((el) => getComputedStyle(el).color);
async function goneLive(h: AppHandle, timeout = 10000): Promise<LiveState> {
  await expect.poll(async () => (await live(h)).status, { timeout }).toBe('live');
  return live(h);
}

type Listen = { player: string | null; playing: boolean; currentTime: number; stalls: number; levels: { leftDb440: number; rightDb620: number; leftDb620: number; rightDb440: number } | null };
const L = (page: Page) => page.evaluate(() => ({ ...(window as unknown as { __listen: Listen }).__listen }));
/** A listener: the page in a fresh browser context, PLAY pressed. */
async function listener(browser: Browser, url: string): Promise<Page> {
  const page = await browser.newPage();
  await page.goto(url);
  await page.getByTestId('listen-play').click();
  return page;
}
const playing = (page: Page, timeout: number) => expect.poll(async () => (await L(page)).playing, { timeout }).toBe(true);

/** Records every segment the bus passes on, in the main process (as tests/app/streamEngine.spec.ts does). */
const record = (h: AppHandle) => h.main('(() => { globalThis.__segs = []; __minidj.bus.on("segment", (s) => globalThis.__segs.push({ epoch: s.epoch, index: s.index })); })()');
const segs = (h: AppHandle) => h.main<{ epoch: number; index: number }[]>('globalThis.__segs');

/** Every file under `root` (links left out), read as latin1. */
function filesUnder(root: string): { path: string; text: string }[] {
  const out: { path: string; text: string }[] = [];
  const walk = (d: string) => {
    let names: string[] = [];
    try { names = readdirSync(d); } catch { return; }
    for (const name of names) {
      const p = join(d, name);
      try {
        const st = lstatSync(p);
        if (st.isDirectory()) walk(p);
        else if (st.isFile()) out.push({ path: p, text: readFileSync(p, 'latin1') });
      } catch {
        // Gone, or not readable: nothing to look in.
      }
    }
  };
  walk(root);
  return out;
}

test('Go Live gives a link on the clipboard and the HUD, a listener hears both tones, and Stop ends it for them', async () => {
  const t = tunnelEnv('');
  const h = await launchApp({ fakeCapture: wav, env: t.env });
  let browser: Browser | null = null;
  try {
    const hud = await h.windowByPath('/hud/');
    // Go Live never starts by itself.
    expect(await live(h)).toEqual(LIVE_OFF);
    expect(await h.main<number>(LIVE_WINDOWS)).toBe(0);
    await command(h, { cmd: 'goLive' });
    const l = await goneLive(h);
    expect(l.url).toMatch(/^https:\/\/test-[a-z0-9]{8}\.trycloudflare\.com$/);
    expect(await clipboardText(h)).toBe(l.url);
    expect(await h.main<number>(LIVE_WINDOWS)).toBe(1);
    const pageUrl = await loopbackUrl(h);
    const port = Number(new URL(pageUrl).port);
    browser = await chromium.launch({ headless: false });
    const page = await listener(browser, pageUrl);
    await playing(page, 15000);
    await page.waitForTimeout(4000);
    const lv = (await L(page)).levels!;
    expect(lv.leftDb440).toBeGreaterThan(-26); expect(lv.rightDb620).toBeGreaterThan(-26);
    expect(lv.leftDb620).toBeLessThan(-50); expect(lv.rightDb440).toBeLessThan(-50);
    await expect(hud.getByTestId('live-mark-text')).toHaveText('LIVE 1', { timeout: 15000 });
    await command(h, { cmd: 'stopLive' });
    // The DJ sees off at once; listeners read the end within the 3 s the sockets still answer.
    expect((await live(h)).status).toBe('off');
    await expect(page.getByTestId('listen-status')).toHaveText('The stream has ended', { timeout: 10000 });
    expect(fakePids(t.log).length).toBe(1);
    await expect.poll(() => fakePids(t.log).filter(running).length, { timeout: 8000 }).toBe(0);
    await expect.poll(() => refused(port), { timeout: 8000 }).toBe(true);
  } finally {
    await browser?.close();
    await h.close();
  }
});

test('the Wi-Fi link plays too, and both links count together', async () => {
  const t = tunnelEnv('', { MINIDJ_LAN_ADDRESS: '127.0.0.2' });
  const h = await launchApp({ fakeCapture: wav, env: t.env });
  let browser: Browser | null = null;
  try {
    const hud = await h.windowByPath('/hud/');
    await command(h, { cmd: 'setStream', stream: { lan: true } });
    await command(h, { cmd: 'goLive' });
    await expect.poll(async () => { const l = await live(h); return l.status === 'live' && l.url !== null && l.lanUrl !== null; }, { timeout: 10000 }).toBe(true);
    const lanUrl = (await live(h)).lanUrl!;
    expect(lanUrl).toMatch(/^http:\/\/127\.0\.0\.2:474(7[4-9]|8[0-3])\/$/);
    browser = await chromium.launch({ headless: false });
    const atHome = await listener(browser, lanUrl);
    const viaLoopback = await listener(browser, await loopbackUrl(h));
    await playing(atHome, 15000);
    await playing(viaLoopback, 15000);
    await expect.poll(async () => (await live(h)).listeners, { timeout: 15000 }).toBe(2);
    await expect(hud.getByTestId('live-mark-text')).toHaveText('LIVE 2', { timeout: 15000 });
  } finally {
    await browser?.close();
    await h.close();
  }
});

test('the engine window killed while live: the stream goes on after a gap', async () => {
  const t = tunnelEnv('');
  const h = await launchApp({ fakeCapture: wav, env: t.env });
  let browser: Browser | null = null;
  try {
    await command(h, { cmd: 'goLive' });
    await goneLive(h);
    browser = await chromium.launch({ headless: false });
    const page = await listener(browser, await loopbackUrl(h));
    await playing(page, 15000);
    await record(h);
    await expect.poll(async () => (await segs(h)).length, { timeout: 5000 }).toBeGreaterThanOrEqual(1);
    const epoch = (await segs(h))[0]!.epoch;
    expect(await h.main<boolean>(`(() => { const w = ${ENGINE}; if (!w) return false; w.webContents.forcefullyCrashRenderer(); return true; })()`)).toBe(true);
    // A new engine window streams again at once: a new encoder, a new epoch.
    await expect.poll(async () => (await segs(h)).some((s) => s.epoch !== epoch), { timeout: 12000 }).toBe(true);
    await expect(page.getByTestId('listen-status')).toHaveText('Playing', { timeout: 25000 });
    await playing(page, 5000);
    const before = (await L(page)).currentTime;
    await page.waitForTimeout(5000);
    expect((await L(page)).currentTime - before).toBeGreaterThanOrEqual(3);
  } finally {
    await browser?.close();
    await h.close();
  }
});

test('a tunnel that dies later gives a new link, shown but not copied, and the mark is amber until it is copied', async () => {
  const t = tunnelEnv('die-later', { FAKE_CLOUDFLARED_DIE_MS: '1500' });
  const h = await launchApp({ fakeCapture: wav, env: t.env });
  try {
    const hud = await h.windowByPath('/hud/');
    await command(h, { cmd: 'goLive' });
    const a = (await goneLive(h)).url!;
    expect(a).toMatch(/trycloudflare\.com$/);
    await expect.poll(async () => { const l = await live(h); return l.url !== null && l.url !== a && l.problem === 'link-changed'; }, { timeout: 15000 }).toBe(true);
    const b = (await live(h)).url!;
    // The new link is shown, not copied: the clipboard is the DJ's.
    expect(await clipboardText(h)).toBe(a);
    await expect.poll(() => colourOf(hud, 'live-mark-text'), { timeout: 4000 }).toBe(AMBER);
    await command(h, { cmd: 'copyLiveLink', which: 'public' });
    expect(await clipboardText(h)).toBe(b);
    expect((await live(h)).problem).toBeNull();
    await expect.poll(() => colourOf(hud, 'live-mark-text'), { timeout: 4000 }).toBe(HOT);
  } finally {
    await h.close();
  }
});

test("while the link's program has no connection to Cloudflare, the HUD and the panel say the link stopped working, and plain LIVE comes back with it", async () => {
  const connection = join(dir, 'connection');
  const t = tunnelEnv('', { FAKE_CLOUDFLARED_CONNECTION: connection });
  const h = await launchApp({ fakeCapture: wav, env: t.env });
  try {
    const hud = await h.windowByPath('/hud/');
    await command(h, { cmd: 'goLive' });
    const panel = await h.windowByPath('/live/');
    const url = (await goneLive(h)).url!;
    await expect.poll(() => colourOf(hud, 'live-mark-text'), { timeout: 5000 }).toBe(HOT);
    // The internet drops: the program keeps running, and its link, but has no connection.
    writeFileSync(connection, 'down');
    await new Promise((r) => setTimeout(r, 2000));
    expect((await live(h)).problem).toBeNull(); // a few seconds first: a blip says nothing
    await expect.poll(async () => (await live(h)).problem, { timeout: 10000 }).toBe('link-dropped');
    expect((await live(h)).url).toBe(url);
    await expect.poll(() => colourOf(hud, 'live-mark-text'), { timeout: 4000 }).toBe(AMBER);
    await expect(panel.getByTestId('live-status')).toHaveText(PROBLEM_WORDS['link-dropped']);
    await expect(panel.getByTestId('live-link')).toHaveValue(url);
    // The internet comes back: plain LIVE, the same link, from the same program.
    writeFileSync(connection, 'up');
    await expect.poll(async () => (await live(h)).problem, { timeout: 5000 }).toBeNull();
    await expect.poll(() => colourOf(hud, 'live-mark-text'), { timeout: 4000 }).toBe(HOT);
    await expect(panel.getByTestId('live-status')).toHaveText('Live. Send your friends the link.');
    expect((await live(h)).url).toBe(url);
    expect(fakePids(t.log).length).toBe(1);
    expect(await clipboardText(h)).toBe(url);
  } finally {
    await h.close();
  }
});

test('a silent tunnel fails with its reason, and Share on this Wi-Fi instead goes live on the Wi-Fi alone', async () => {
  const t = tunnelEnv('silent', { MINIDJ_TUNNEL_READY_MS: '2000', MINIDJ_LAN_ADDRESS: '127.0.0.2' });
  const h = await launchApp({ fakeCapture: wav, env: t.env });
  try {
    await command(h, { cmd: 'goLive' });
    const panel = await h.windowByPath('/live/');
    await expect.poll(async () => { const l = await live(h); return `${l.status} ${l.problem}`; }, { timeout: 6000 }).toBe('failed tunnel-timeout');
    expect(fakePids(t.log).length).toBe(1);
    await expect.poll(() => fakePids(t.log).filter(running).length, { timeout: 5000 }).toBe(0);
    await expect(panel.getByTestId('live-status')).toHaveText(PROBLEM_WORDS['tunnel-timeout']);
    await panel.getByTestId('live-wifi-instead').click();
    await expect.poll(async () => { const l = await live(h); return l.status === 'live' && l.url === null && l.lanUrl !== null; }, { timeout: 6000 }).toBe(true);
    const lanUrl = (await live(h)).lanUrl;
    await expect.poll(() => clipboardText(h), { timeout: 3000 }).toBe(lanUrl);
  } finally {
    await h.close();
  }
});

test('Cloudflare refusing new links for now (429) says so in plain words, with Try again and the Wi-Fi choice as before', async () => {
  const t = tunnelEnv('busy');
  const h = await launchApp({ fakeCapture: wav, env: t.env });
  try {
    await command(h, { cmd: 'goLive' });
    const panel = await h.windowByPath('/live/');
    await expect.poll(async () => { const l = await live(h); return `${l.status} ${l.problem}`; }, { timeout: 6000 }).toBe('failed tunnel-busy');
    await expect(panel.getByTestId('live-status')).toHaveText('Cloudflare is busy making links right now. Try again in a minute.');
    await expect(panel.getByTestId('live-retry')).toBeVisible();
    await expect(panel.getByTestId('live-wifi-instead')).toBeVisible();
  } finally {
    await h.close();
  }
});

test('a failed Go Live can be stopped: STOP clears NO LINK on the HUD at once and gives the footer its hint back', async () => {
  const t = tunnelEnv('silent', { MINIDJ_TUNNEL_READY_MS: '2000' });
  const h = await launchApp({ fakeCapture: wav, env: t.env });
  try {
    const hud = await h.windowByPath('/hud/');
    await command(h, { cmd: 'goLive' });
    const panel = await h.windowByPath('/live/');
    await expect.poll(async () => (await live(h)).status, { timeout: 6000 }).toBe('failed');
    await expect(hud.getByTestId('live-mark-text')).toHaveText('NO LINK', { timeout: 4000 });
    // The large footer's hint gives way while a mark is lit (the input's name left the footer with the REC mark).
    await expect(hud.getByTestId('footer-hint')).toHaveCount(0);
    await expect(panel.getByTestId('live-go')).toHaveText('STOP');
    await panel.getByTestId('live-go').click();
    // At once: the state is off as soon as the click arrives (the waits below are only margins).
    await expect.poll(async () => (await live(h)).status, { timeout: 2000 }).toBe('off');
    expect(await live(h)).toEqual(LIVE_OFF);
    await expect(hud.getByTestId('live-mark')).toHaveCount(0, { timeout: 3000 });
    await expect(hud.getByTestId('footer-hint')).toBeVisible();
    await expect(panel.getByTestId('live-go')).toHaveText('GO LIVE');
    await expect.poll(() => fakePids(t.log).filter(running).length, { timeout: 5000 }).toBe(0);
  } finally {
    await h.close();
  }
});

test("quitting while live leaves no tunnel program, and no listener's address or the link is kept anywhere", async () => {
  // A data folder of the test's own, so that it outlives the app.
  const data = mkdtempSync(join(tmpdir(), 'minidj-stream-data-'));
  const t = tunnelEnv('', { MINIDJ_USER_DATA: data });
  const h = await launchApp({ fakeCapture: wav, env: t.env });
  try {
    await h.main('(() => { globalThis.__states = []; __minidj.bus.on("app", (s) => globalThis.__states.push(JSON.stringify(s))); })()');
    await command(h, { cmd: 'goLive' });
    const url = (await goneLive(h)).url!;
    const base = await loopbackUrl(h);
    // A listener's requests, each carrying every header a proxy could put an address in.
    let id = '';
    await expect.poll(async () => {
      const answer = (await (await fetch(`${base}join`, { method: 'POST', headers: MARKERS })).json()) as { id?: string };
      id = answer.id ?? '';
      return id !== '';
    }, { timeout: 10000 }).toBe(true);
    const playlist = await (await fetch(`${base}live.m3u8?l=${id}`, { headers: MARKERS })).text();
    const segment = playlist.split('\n').find((line) => line.startsWith('s/'))!;
    expect((await fetch(`${base}${segment}`, { headers: MARKERS })).status).toBe(200);
    expect((await fetch(`${base}info?l=${id}`, { headers: MARKERS })).status).toBe(200);
    await expect.poll(async () => (await live(h)).listeners, { timeout: 5000 }).toBe(1);
    const states = await h.main<string[]>('globalThis.__states');
    expect(states.length).toBeGreaterThan(0);
    const exited = h.waitForExit();
    await command(h, { cmd: 'quit' });
    let timer: ReturnType<typeof setTimeout> | undefined;
    await Promise.race([exited, new Promise((_, reject) => { timer = setTimeout(() => reject(new Error('the app did not quit within 10 s')), 10000); })]);
    clearTimeout(timer);
    await expect.poll(() => fakePids(t.log).filter(running).length, { timeout: 5000 }).toBe(0);
    for (const s of states) expect(s).not.toContain('203.0.113.');
    for (const f of filesUnder(data)) expect(f.text.includes('203.0.113.'), f.path).toBe(false);
    const logText = readFileSync(join(data, 'minidj.log'), 'utf8');
    expect(logText).toContain('Go Live: starting');
    expect(logText).not.toContain('trycloudflare');
    expect(logText).not.toContain(url);
    expect(logText).not.toContain('127.0.0.1:');
  } finally {
    await h.close();
    await removeDir(data);
  }
});
