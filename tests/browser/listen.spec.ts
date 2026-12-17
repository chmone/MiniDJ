// The listener page in plain browsers (playwright.browser.config.ts: Chromium and Firefox, headed), against a real
// StreamServer fed in real time with real MP3 of the test signal. Run `npm run build` first. Firefox has no
// captureStream, so the levels are read in Chromium only.
import { expect, test, type Page } from '@playwright/test';
import { startLiveFeed } from '../support/liveFeed';
import { BEHIND_S } from '../../src/renderer/listen/liveEdge';
import { launchRealChromium } from '../support/realChromium';

type Listen = { player: string | null; playing: boolean; currentTime: number; stalls: number; levels: { leftDb440: number; rightDb620: number; leftDb620: number; rightDb440: number } | null; bytesPerSecond: number; latency: number | null };
const L = (page: Page) => page.evaluate(() => ({ ...(window as unknown as { __listen: Listen }).__listen }));
const playing = (page: Page, timeout: number) => expect.poll(async () => (await L(page)).playing, { timeout }).toBe(true);
const status = (page: Page) => page.getByTestId('listen-status');

for (const kbps of [256, 128] as const) {
  test(`plays within 5 s of play, at the bitrate, in stereo, 3 to 5 s behind (${kbps} kbps)`, async ({ page, browserName }) => {
    test.skip(kbps === 128 && browserName !== 'chromium', 'one bitrate is enough in Firefox');
    const feed = await startLiveFeed({ kbps });
    try {
      await page.goto(`${feed.url}?player=hlsjs`);
      await expect(status(page)).toHaveText('Press play');
      const t0 = Date.now();
      await page.getByTestId('listen-play').click();
      await playing(page, 5000);
      expect(Date.now() - t0).toBeLessThan(5000);
      await expect(status(page)).toHaveText('Playing');
      await expect(page.getByTestId('listen-light')).toHaveAttribute('data-on', 'true');
      await page.waitForTimeout(6000);
      const s = await L(page);
      expect(s.player).toBe('hlsjs');
      expect(Math.abs(s.bytesPerSecond - kbps * 125) / (kbps * 125)).toBeLessThan(0.05);
      expect(s.latency).toBeGreaterThanOrEqual(2); expect(s.latency).toBeLessThanOrEqual(6);
      if (browserName === 'chromium') {
        const lv = s.levels!;
        expect(Math.abs(lv.leftDb440 + 20)).toBeLessThan(3); expect(Math.abs(lv.rightDb620 + 20)).toBeLessThan(3);
        expect(lv.leftDb620).toBeLessThan(-50); expect(lv.rightDb440).toBeLessThan(-50);
      }
    } finally { await feed.close(); }
  });
}

// Apple's own player plays the page wherever the browser is Apple's (R-s3). Chromium also says it has an HLS player of
// its own, but it does not parse packed MP3 and the page never picks it, so it is not tested here (R-p29).
test("Apple's own player, in Apple's browser", async ({ page }) => {
  const feed = await startLiveFeed({ kbps: 256 });
  try {
    await page.goto(`${feed.url}?player=native`);
    const apple = await page.evaluate(() => /Apple/.test(navigator.vendor) && document.createElement('audio').canPlayType('application/vnd.apple.mpegurl') !== '');
    test.skip(!apple, "this is not Apple's browser with its own HLS player");
    await page.getByTestId('listen-play').click();
    await playing(page, 5000);
    expect((await L(page)).player).toBe('native');
  } finally { await feed.close(); }
});

test('keeps playing for 20 s in a background tab', async ({ page, browserName }) => {
  const feed = await startLiveFeed({ kbps: 256 });
  const real = browserName === 'chromium' ? await launchRealChromium() : null;
  try {
    const listener = real ? await real.context.newPage() : page;
    await listener.goto(`${feed.url}?player=hlsjs`);
    await listener.getByTestId('listen-play').click();
    await playing(listener, 5000);
    const other = await listener.context().newPage();
    await other.goto('about:blank'); await other.bringToFront();
    await expect.poll(() => listener.evaluate(() => document.visibilityState), { timeout: 3000 }).toBe('hidden').catch(() => {});
    const visibility = await listener.evaluate(() => document.visibilityState);
    test.skip(visibility !== 'hidden' && browserName === 'firefox', 'Playwright keeps Firefox pages visible behind another tab');
    expect(visibility).toBe('hidden');
    const before = await L(listener);
    await other.waitForTimeout(20000);
    const after = await L(listener);
    expect(await listener.evaluate(() => document.visibilityState)).toBe('hidden');
    expect(after.currentTime - before.currentTime).toBeGreaterThanOrEqual(19);
    expect(after.stalls).toBe(before.stalls);
  } finally { await real?.close(); await feed.close(); }
});

test('remembers the volume', async ({ page }) => {
  const feed = await startLiveFeed({ kbps: 128 });
  try {
    await page.goto(feed.url);
    const volume = page.getByTestId('listen-volume');
    await expect(volume).toHaveValue('80');
    await volume.fill('35');
    await expect.poll(() => page.evaluate(() => localStorage.getItem('minidj-listen-volume'))).toBe('35');
    await page.reload(); await expect(page.getByTestId('listen-volume')).toHaveValue('35');
    const fresh = await page.context().browser()!.newContext();
    try {
      const p2 = await fresh.newPage(); await p2.goto(feed.url); await expect(p2.getByTestId('listen-volume')).toHaveValue('80');
    } finally { await fresh.close(); }
  } finally { await feed.close(); }
});

test('says the room is full', async ({ page }) => {
  const feed = await startLiveFeed({ kbps: 128, cap: 1 });
  try {
    await page.goto(feed.url); await page.getByTestId('listen-play').click(); await playing(page, 5000);
    const other = await page.context().browser()!.newContext();
    try {
      const p2 = await other.newPage(); await p2.goto(feed.url); await p2.getByTestId('listen-play').click();
      await expect(status(p2)).toHaveText('The room is full', { timeout: 5000 });
      await expect(p2.getByTestId('listen-retry')).toBeVisible();
    } finally { await other.close(); }
  } finally { await feed.close(); }
});

test('a listener whose seat went to someone else while they were away hears the room is full when back, not Reconnecting… for ever', async ({ page }) => {
  const feed = await startLiveFeed({ kbps: 128, cap: 1 });
  try {
    await page.goto(feed.url); await page.getByTestId('listen-play').click(); await playing(page, 5000);
    // Away (a phone between networks): every request fails, long enough for the seat to lapse (10 s without a playlist).
    await page.route('**/*', (route) => route.abort('internetdisconnected'));
    await expect(status(page)).toHaveText('Reconnecting…', { timeout: 10000 });
    await page.waitForTimeout(12000);
    const other = await page.context().browser()!.newContext();
    try {
      const friend = await other.newPage(); await friend.goto(feed.url); await friend.getByTestId('listen-play').click(); await playing(friend, 5000);
      await page.unroute('**/*');
      await expect(status(page)).toHaveText('The room is full', { timeout: 15000 });
      await expect(page.getByTestId('listen-retry')).toBeVisible();
      expect((await L(friend)).playing).toBe(true);
    } finally { await other.close(); }
  } finally { await feed.close(); }
});

test('a reconnect long after joining keeps its own seat in a full room: its playlists renewed it', async ({ page }) => {
  const feed = await startLiveFeed({ kbps: 128, cap: 1 });
  try {
    await page.goto(feed.url); await page.getByTestId('listen-play').click(); await playing(page, 5000);
    await page.waitForTimeout(15000); // well past 10 s since it joined: only its playlists say its seat is still its own
    await page.route('**/*', (route) => route.abort('internetdisconnected'));
    await expect(status(page)).toHaveText('Reconnecting…', { timeout: 10000 });
    await page.unroute('**/*');
    await expect(status(page)).toHaveText('Playing', { timeout: 15000 });
    await expect(page.getByTestId('listen-retry')).toBeHidden();
  } finally { await feed.close(); }
});

test('says the stream has ended', async ({ page }) => {
  const feed = await startLiveFeed({ kbps: 128 });
  try {
    await page.goto(feed.url); await page.getByTestId('listen-play').click(); await playing(page, 5000);
    feed.end();
    await expect(status(page)).toHaveText('The stream has ended', { timeout: 10000 });
    await expect(page.getByTestId('listen-retry')).toBeVisible();
    await expect(page.getByTestId('listen-light')).toHaveAttribute('data-on', 'false');
  } finally { await feed.close(); }
});

test('a server restart gives Reconnecting… then Playing', async ({ page }) => {
  const feed = await startLiveFeed({ kbps: 128 });
  try {
    await page.goto(feed.url); await page.getByTestId('listen-play').click(); await playing(page, 5000);
    await feed.restart();
    await expect(status(page)).toHaveText('Reconnecting…', { timeout: 10000 });
    await expect(status(page)).toHaveText('Playing', { timeout: 20000 });
  } finally { await feed.close(); }
});

/** Counts the players the page makes (each hls.js player makes a MediaSource), so a test can slow each new one. */
const countPlayers = (page: Page) => page.addInitScript(() => {
  const Base = window.MediaSource;
  let made = 0;
  (window as unknown as { __players: () => number }).__players = () => made;
  window.MediaSource = class extends Base { constructor() { super(); made++; } } as typeof MediaSource;
});
const players = (page: Page) => page.evaluate(() => (window as unknown as { __players: () => number }).__players());

// A reconnect whose first fragment comes late (a phone moving from Wi-Fi to mobile data, a busy uplink) still plays:
// a new player has a start allowance of its own, longer than the 3 s that a stall after playing is given.
for (const lateMs of [3500, 8000]) {
  test(`after a reconnect, a first fragment ${lateMs / 1000} s late still plays`, async ({ page }) => {
    const feed = await startLiveFeed({ kbps: 128 });
    try {
      await countPlayers(page);
      // Each new player's first fragment is held back; the first player's is not, nor any player's later ones.
      let servedFor = 1;
      await page.route('**/s/**', async (route) => {
        const made = await players(page).catch(() => servedFor);
        if (made !== servedFor) { servedFor = made; await new Promise((r) => setTimeout(r, lateMs)); }
        await route.continue().catch(() => {});
      });
      await page.goto(`${feed.url}?player=hlsjs`); await page.getByTestId('listen-play').click(); await playing(page, 5000);
      const before = await players(page);
      await feed.restart();
      await expect(status(page)).toHaveText('Reconnecting…', { timeout: 10000 });
      await expect(status(page)).toHaveText('Playing', { timeout: 30000 });
      await playing(page, 5000);
      const t = (await L(page)).currentTime; await page.waitForTimeout(4000);
      expect((await L(page)).currentTime - t).toBeGreaterThanOrEqual(3);
      // No loop: a player or two after the loss, not a new one every few seconds.
      expect((await players(page)) - before).toBeLessThanOrEqual(3);
    } finally { await feed.close(); }
  });
}

// hls.js is fetched when the first player needs it, and a slow first load may outlast the start allowance (a new try
// then waits for the same fetch), or a listener may stop and play again meanwhile: only the newest try makes a player,
// so two never run at once.
for (const meanwhile of ['the start allowance runs out', 'the listener stops and plays again'] as const) {
  test(`hls.js arriving after ${meanwhile} makes one player, not two`, async ({ page }) => {
    const feed = await startLiveFeed({ kbps: 128 });
    try {
      await countPlayers(page);
      const allowance = meanwhile === 'the start allowance runs out';
      await page.route('**/assets/hls.light-*.js', async (route) => {
        await new Promise((r) => setTimeout(r, allowance ? 12500 : 3000));
        await route.continue().catch(() => {});
      });
      await page.goto(`${feed.url}?player=hlsjs`); await page.getByTestId('listen-play').click();
      if (allowance) {
        await expect(status(page)).toHaveText('Reconnecting…', { timeout: 12000 }); // 10 s, and hls.js still on its way
      } else {
        await page.waitForTimeout(500);
        await page.getByTestId('listen-play').click(); await page.getByTestId('listen-play').click(); // stop, play
      }
      await playing(page, 20000);
      await page.waitForTimeout(3000);
      expect(await players(page)).toBe(1);
      await expect(status(page)).toHaveText('Playing');
    } finally { await feed.close(); }
  });
}

test('a discontinuity plays through', async ({ page }) => {
  const feed = await startLiveFeed({ kbps: 128 });
  try {
    await page.goto(feed.url); await page.getByTestId('listen-play').click(); await playing(page, 5000);
    await feed.newEpoch();
    const before = await L(page); await page.waitForTimeout(8000); const after = await L(page);
    await expect(status(page)).toHaveText('Playing');
    expect(after.currentTime - before.currentTime).toBeGreaterThanOrEqual(6);
  } finally { await feed.close(); }
});

/** How far the element is behind the end of what it may seek to: the live edge of the playlist it last read. */
const lag = (page: Page) => page.evaluate(() => { const a = document.querySelector('audio')!; const s = a.seekable; return s.length > 0 ? s.end(s.length - 1) - a.currentTime : null; });
/** Pauses the element, counting the seeks made while it is paused (only hls.js's own pull to the live edge seeks then). */
const pauseCountingPulls = (page: Page) => page.evaluate(() => {
  const a = document.querySelector('audio')!; const w = window as unknown as { __pulls: number };
  w.__pulls = 0; a.addEventListener('seeked', () => { if (a.paused) w.__pulls++; }); a.pause();
});
const pulls = (page: Page) => page.evaluate(() => (window as unknown as { __pulls: number }).__pulls);

// The same player plays on from about 3 s behind, whether hls.js last pulled the paused player forward just now
// (about 3 s behind) or nearly 7 s ago (about 10 s behind: hls.js itself pulls only beyond 10 s).
test('after a long pause it comes back about 3 s behind the live edge', async ({ page }) => {
  const feed = await startLiveFeed({ kbps: 128 });
  try {
    await countPlayers(page);
    await page.goto(feed.url); await page.getByTestId('listen-play').click(); await playing(page, 5000);
    await page.evaluate(() => document.querySelector('audio')!.pause());
    await page.waitForTimeout(15000);
    await page.evaluate(() => document.querySelector('audio')!.play());
    await playing(page, 5000);
    await expect.poll(async () => (await L(page)).latency ?? 99, { timeout: 5000 }).toBeLessThanOrEqual(6);
    await expect(status(page)).toHaveText('Playing');
    expect(await players(page)).toBe(1);
  } finally { await feed.close(); }
});

// After hls.js has pulled the paused player forward once (to about 3 s behind), the pause goes on until it is 5 to
// 10 s behind again, where hls.js does nothing: the page moves it to about 3 s behind, in the same player. About 9 s
// is where the long-pause test used to stay when its play came just before hls.js's next pull.
for (const [about, atLeast] of [[7, 6.5], [9, 8.5]] as const) {
  test(`after hls.js has pulled the paused player forward once, play from about ${about} s behind comes back about 3 s behind`, async ({ page }) => {
    const feed = await startLiveFeed({ kbps: 128 });
    try {
      await countPlayers(page);
      await page.goto(feed.url); await page.getByTestId('listen-play').click(); await playing(page, 5000);
      await pauseCountingPulls(page);
      await expect.poll(() => pulls(page), { timeout: 15000 }).toBe(1);
      // The edge moves on about a second at a time: the player is now at least `atLeast` and less than 10 s behind.
      await expect.poll(async () => (await lag(page)) ?? 0, { timeout: 10000, intervals: [100] }).toBeGreaterThanOrEqual(atLeast);
      await page.evaluate(() => document.querySelector('audio')!.play());
      await playing(page, 5000);
      await expect.poll(async () => (await L(page)).latency ?? 99, { timeout: 5000 }).toBeLessThanOrEqual(5);
      const t = (await L(page)).currentTime; await page.waitForTimeout(3000);
      expect((await L(page)).currentTime - t).toBeGreaterThanOrEqual(2.5); // and plays on from there at once
      await expect(status(page)).toHaveText('Playing');
      expect(await players(page)).toBe(1);
    } finally { await feed.close(); }
  });
}

// A listener at most about 5 s behind is left alone: after a short pause the player plays on from where it paused.
test('after a short pause it plays on from where it paused', async ({ page }) => {
  const feed = await startLiveFeed({ kbps: 128 });
  try {
    await page.goto(feed.url); await page.getByTestId('listen-play').click(); await playing(page, 5000);
    await page.waitForTimeout(2000);
    // How far behind a player sits rises by a second as each new piece of the stream arrives, then falls as it plays:
    // pause near its low point, so that the 500 ms paused cannot take it past BEHIND_S (in CI run #196 Firefox was
    // 4.51 s behind after the pause, against the 4.5 s this test used to require).
    await expect.poll(async () => (await lag(page)) ?? 99, { timeout: 10000, intervals: [50] }).toBeLessThanOrEqual(3.4);
    const pausedAt = await page.evaluate(() => {
      const a = document.querySelector('audio')!; const w = window as unknown as { __seeks: number };
      w.__seeks = 0; a.addEventListener('seeking', () => { w.__seeks++; }); a.pause();
      return a.currentTime;
    });
    await page.waitForTimeout(500);
    expect((await lag(page))!).toBeLessThan(BEHIND_S); // the page leaves it alone: what this test is about
    await page.evaluate(() => document.querySelector('audio')!.play());
    await playing(page, 5000);
    await page.waitForTimeout(2000);
    expect(await page.evaluate(() => (window as unknown as { __seeks: number }).__seeks)).toBe(0);
    const played = (await L(page)).currentTime - pausedAt;
    expect(played).toBeGreaterThan(1); expect(played).toBeLessThan(3);
  } finally { await feed.close(); }
});

test('the DJ name shows as text, never markup', async ({ page }) => {
  const name = '<img src=x onerror="window.__xss=1">';
  const feed = await startLiveFeed({ kbps: 128, dj: name });
  try {
    await page.goto(feed.url);
    await expect(page.getByTestId('listen-dj')).toHaveText(name, { timeout: 6000 });
    expect(await page.getByTestId('listen-dj').evaluate((el) => el.children.length)).toBe(0);
    expect(await page.evaluate(() => (window as unknown as { __xss?: number }).__xss)).toBeUndefined();
  } finally { await feed.close(); }
});
