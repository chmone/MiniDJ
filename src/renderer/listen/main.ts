// The listener page: press play and hear the DJ's mix, a few seconds behind. Apple's own player plays it on Apple's
// browsers, hls.js (loaded only when needed) wherever Media Source exists (R-s3). The sound goes straight from the
// media element to the speakers, with no Web Audio on its way, so it keeps playing with an iPhone locked. The page
// loads nothing from anywhere but the DJ's link, and shows the DJ's name as text only.
import type Hls from 'hls.js';
import './listen.css';
import { toneLevelDb } from './levels';
import { catchUpTo } from './liveEdge';
import { choosePlayer, iosNotSafari, type PlayerKind } from './player';
import { LISTEN_WORDS, retryDelayMs, SAFARI_HINT, startAllowanceMs } from './words';

const VOLUME_KEY = 'minidj-listen-volume';
const DEFAULT_VOLUME = 80;
/** /info is asked this often: the DJ's name, the count, and whether the stream is still on. */
const INFO_EVERY_MS = 5000;
/** A join that is told to wait asks again after this. */
const JOIN_WAIT_MS = 1000;
/** No answer from the DJ's side for this long: the stream has ended. */
const NO_ANSWER_MS = 30000;
/** A player that has played and then stops for want of sound this long reconnects (a new one has startAllowanceMs). */
const STALL_MS = 3000;
/** Less than this much played while a stall lasted: the player was stuck. */
const STALL_PROGRESS_S = 0.25;
/**
 * A session not renewed for this long has lapsed on the DJ's side (a listener counts for 10 s after their last
 * playlist), and its seat may have gone to someone else: a retry then joins again, and hears if the room is full.
 */
const SESSION_LAPSE_MS = 10000;

const byTestId = <T extends HTMLElement>(id: string) => document.querySelector<T>(`[data-testid="${id}"]`)!;
const audio = document.getElementById('player') as HTMLAudioElement;
const lightEl = byTestId('listen-light');
const djEl = byTestId('listen-dj');
const countEl = byTestId('listen-count');
const playEl = byTestId<HTMLButtonElement>('listen-play');
const volumeRowEl = byTestId('listen-volume-row');
const volumeEl = byTestId<HTMLInputElement>('listen-volume');
const statusEl = byTestId('listen-status');
const retryEl = byTestId<HTMLButtonElement>('listen-retry');
const safariEl = byTestId('listen-safari');

const testMode = document.querySelector('meta[name="minidj-test"]')?.getAttribute('content') === '1';
const forcedParam = testMode ? new URLSearchParams(location.search).get('player') : null;
const forced: PlayerKind | null = forcedParam === 'hlsjs' || forcedParam === 'native' ? forcedParam : null;

let playerKind: PlayerKind | null = null;
let hls: Hls | null = null;
let session: string | null = null;
/** When the session was last renewed, as far as this page can tell: joined, or a playlist answered. */
let renewedAt = 0;
/** The listener pressed play and has not pressed stop. */
let wanted = false;
let playingNow = false;
let seenPlaying = false;
/** The current player has played: only then does a stall count (until then its start allowance runs). */
let playerPlayed = false;
let stalls = 0;
/** Counts every stop of the player, and so every start: a start overtaken while it waited for hls.js knows it. */
let playerTry = 0;
let attempt = 0;
let retryTimer = 0;
let stallTimer = 0;
let startTimer = 0;
let joinTimer = 0;
let live = true;
let lastAnswerAt = Date.now();
let djName = '';
let loadedBytes = 0;
let loadedSeconds = 0;

// ---- what the page says ----

function say(text: string, tone: '' | 'amber' | 'red' = ''): void {
  statusEl.textContent = text;
  statusEl.className = tone ? `status ${tone}` : 'status';
}

function showButtons(): void {
  playEl.textContent = wanted ? '■ STOP' : '▶ PLAY';
  playEl.classList.toggle('stop', wanted);
}

function showLight(): void {
  lightEl.dataset.on = String(playingNow);
}

function updateMediaSession(): void {
  if (!('mediaSession' in navigator)) return;
  try {
    navigator.mediaSession.metadata = new MediaMetadata({ title: 'MiniDJ Live', artist: djName || 'MiniDJ' });
    navigator.mediaSession.setActionHandler('play', () => { void audio.play().catch(() => {}); });
    navigator.mediaSession.setActionHandler('pause', () => audio.pause());
  } catch {
    // Not offered here.
  }
}

// ---- the DJ's side ----

async function askInfo(): Promise<void> {
  try {
    const res = await fetch(`info${session ? `?l=${encodeURIComponent(session)}` : ''}`, { cache: 'no-store' });
    if (!res.ok) throw new Error(String(res.status));
    const info = (await res.json()) as { dj?: unknown; listeners?: unknown; live?: unknown };
    lastAnswerAt = Date.now();
    if (typeof info.dj === 'string' && info.dj !== djName) {
      djName = info.dj;
      djEl.textContent = info.dj;
      updateMediaSession();
    }
    if (typeof info.listeners === 'number') countEl.textContent = `${info.listeners} listening`;
    live = info.live === true;
    if (!live) ended();
  } catch {
    if (Date.now() - lastAnswerAt > NO_ANSWER_MS) ended();
  }
}

/** The stream has ended (or nobody answers): everything stops, and Try again joins anew. */
function ended(): void {
  wanted = false;
  stopPlayer();
  showButtons();
  say(LISTEN_WORDS.ended);
  retryEl.hidden = false;
}

async function join(): Promise<void> {
  if (!wanted) return;
  let answer: { id?: unknown; full?: unknown; wait?: unknown; ended?: unknown };
  try {
    const res = await fetch('join', { method: 'POST', cache: 'no-store' });
    if (!res.ok) throw new Error(String(res.status));
    answer = (await res.json()) as typeof answer;
    lastAnswerAt = Date.now();
  } catch {
    scheduleRetry();
    return;
  }
  if (!wanted) return;
  if (answer.full === true) {
    wanted = false;
    showButtons();
    say(LISTEN_WORDS.full);
    retryEl.hidden = false;
  } else if (answer.ended === true) {
    ended();
  } else if (typeof answer.id === 'string') {
    session = answer.id;
    renewedAt = Date.now();
    await startPlayer();
  } else {
    joinTimer = window.setTimeout(() => void join(), JOIN_WAIT_MS);
  }
}

// ---- the player ----

async function startPlayer(): Promise<void> {
  stopPlayer();
  if (!wanted || session === null) return;
  const thisTry = playerTry;
  // A new player has its own allowance to start, longer on each try since the stream last played: a start that is
  // only slow still plays, and one that never does is made again.
  startTimer = window.setTimeout(() => { if (wanted && !playerPlayed) lost(); }, startAllowanceMs(attempt));
  const url = `live.m3u8?l=${encodeURIComponent(session)}`;
  if (playerKind === 'native') {
    audio.src = url;
  } else {
    const { default: HlsLight } = await import('hls.js/light');
    // While hls.js was on its way (the first time, a download), the allowance may have run out and a newer try begun,
    // or the listener stopped and played again: then this try is over, so two players never run at once.
    if (!wanted || thisTry !== playerTry) return;
    const h = new HlsLight({ enableWorker: false, liveSyncDurationCount: 3, liveMaxLatencyDurationCount: 10, manifestLoadingMaxRetry: 2, levelLoadingMaxRetry: 2, fragLoadingMaxRetry: 4 });
    hls = h;
    h.on(HlsLight.Events.FRAG_LOADED, (_e, data) => {
      loadedBytes += data.payload.byteLength;
      loadedSeconds += data.frag.duration;
    });
    h.on(HlsLight.Events.ERROR, (_e, data) => { if (data.fatal && hls === h) lost(); });
    // Each playlist answered renews the session on the DJ's side.
    const renewed = () => { if (hls === h) renewedAt = Date.now(); };
    h.on(HlsLight.Events.MANIFEST_LOADED, renewed);
    h.on(HlsLight.Events.LEVEL_LOADED, renewed);
    h.loadSource(url);
    h.attachMedia(audio);
  }
  audio.volume = volume / 100;
  audio.play().catch(() => {
    // The element plays once it can; 'playing' says when.
  });
}

function stopPlayer(): void {
  playerTry++;
  window.clearTimeout(retryTimer);
  window.clearTimeout(stallTimer);
  window.clearTimeout(startTimer);
  window.clearTimeout(joinTimer);
  playerPlayed = false;
  if (hls) {
    const h = hls;
    hls = null;
    h.destroy();
  }
  if (audio.getAttribute('src') !== null) {
    audio.removeAttribute('src');
    audio.load();
  }
  playingNow = false;
  showLight();
}

/** The player lost the stream: Reconnecting…, and a new try by the backoff while /info says the stream is on. */
function lost(): void {
  if (!wanted) return;
  stopPlayer();
  say(LISTEN_WORDS.reconnecting, 'amber');
  scheduleRetry();
}

function scheduleRetry(): void {
  window.clearTimeout(retryTimer);
  retryTimer = window.setTimeout(() => {
    if (!wanted) return;
    if (!live) {
      ended();
      return;
    }
    // A session that has lapsed may have lost its seat: join again (the room may be full now); else go on with it.
    if (session === null || Date.now() - renewedAt >= SESSION_LAPSE_MS) {
      session = null;
      void join();
    } else {
      void startPlayer();
    }
  }, retryDelayMs(attempt++));
}

/**
 * A stall (`waiting` or `stalled`) of a player that has played: if it is still stuck STALL_MS later, having played
 * almost nothing meanwhile (and not paused by the listener), it reconnects. A player that has not played yet is left
 * to its start allowance (startPlayer).
 */
function armStall(): void {
  if (!wanted || !playerPlayed) return;
  window.clearTimeout(stallTimer);
  const from = audio.currentTime;
  stallTimer = window.setTimeout(() => {
    if (wanted && playerPlayed && !audio.paused && audio.currentTime - from < STALL_PROGRESS_S) lost();
  }, STALL_MS);
}

/**
 * Play after a pause: a player more than about 5 s behind the live edge (the end of what it may seek to) moves to
 * about 3 s behind it, where hls.js itself would put it (catchUpTo), in the same player; one at most about 5 s behind
 * plays on from where it paused. hls.js alone pulls a paused player forward only beyond 10 s, so without this a
 * listener came back anywhere from 3 to 10 s behind, and stayed there. Apple's player is moved by what it says it may
 * seek to.
 */
function catchUp(): void {
  if (!playerPlayed) return;
  const s = audio.seekable;
  if (s.length === 0) return;
  const last = s.length - 1;
  const to = catchUpTo({ currentTime: audio.currentTime, start: s.start(last), edge: s.end(last), syncPosition: hls?.liveSyncPosition ?? null });
  if (to !== null) audio.currentTime = to;
}

audio.addEventListener('playing', () => {
  playingNow = true;
  seenPlaying = true;
  playerPlayed = true;
  attempt = 0;
  window.clearTimeout(stallTimer);
  window.clearTimeout(startTimer);
  showLight();
  startLevels();
  if (wanted) {
    say(LISTEN_WORDS.playing);
    retryEl.hidden = true;
  }
});
audio.addEventListener('waiting', () => {
  if (seenPlaying) stalls++;
  armStall();
});
audio.addEventListener('stalled', armStall);
// Apple's player fetches the playlists itself, out of the page's sight: while it plays on, they are being answered.
audio.addEventListener('timeupdate', () => { if (playerKind === 'native' && !audio.paused) renewedAt = Date.now(); });
audio.addEventListener('pause', () => {
  playingNow = false;
  showLight();
});
audio.addEventListener('play', catchUp);
audio.addEventListener('ended', () => { if (wanted) ended(); });
audio.addEventListener('error', () => { if (wanted && playerKind === 'native' && audio.getAttribute('src') !== null) lost(); });

// ---- play and stop ----

playEl.addEventListener('click', () => {
  if (wanted) {
    wanted = false;
    stopPlayer();
    showButtons();
    say(LISTEN_WORDS.press);
    return;
  }
  startListening();
});
retryEl.addEventListener('click', () => startListening());

function startListening(): void {
  const kind = choosePlayer({
    vendor: navigator.vendor ?? '',
    nativeHls: audio.canPlayType('application/vnd.apple.mpegurl') !== '',
    mse: 'MediaSource' in window || 'ManagedMediaSource' in window,
    forced,
  });
  if (kind === null) {
    say(LISTEN_WORDS.unsupported, 'red');
    return;
  }
  // Within the press itself: Safari lets this element play later, once the stream is ready.
  if (audio.getAttribute('src') === null) audio.play().catch(() => {});
  playerKind = kind;
  wanted = true;
  attempt = 0;
  session = null;
  retryEl.hidden = true;
  showButtons();
  say(LISTEN_WORDS.connecting);
  void join();
}

// ---- the volume: this browser's own, remembered here ----

let volume = DEFAULT_VOLUME;
try {
  const saved = localStorage.getItem(VOLUME_KEY);
  const v = saved === null ? Number.NaN : Number(saved);
  if (Number.isFinite(v) && v >= 0 && v <= 100) volume = v;
} catch {
  // Storage is not available: the default stands.
}
volumeEl.value = String(volume);
volumeEl.addEventListener('input', () => {
  volume = Number(volumeEl.value);
  audio.volume = volume / 100;
  try {
    localStorage.setItem(VOLUME_KEY, String(volume));
  } catch {
    // Not remembered, then.
  }
});
// Where setting the volume does nothing (an iPhone, which uses its own buttons), there is no slider.
const probe = new Audio();
probe.volume = 0.5;
if (probe.volume !== 0.5) volumeRowEl.hidden = true;

if (iosNotSafari(navigator.userAgent)) {
  safariEl.textContent = SAFARI_HINT;
  safariEl.hidden = false;
}

updateMediaSession();
void askInfo();
window.setInterval(() => void askInfo(), INFO_EVERY_MS);

// ---- test mode only: what the tests read ----

type Levels = { leftDb440: number; rightDb620: number; leftDb620: number; rightDb440: number };
let levels: Levels | null = null;
let levelsStarted = false;

/** Reads both tones on both sides from a copy of the element's sound (Chromium's captureStream), never on its way. */
function startLevels(): void {
  if (!testMode || levelsStarted) return;
  const capture = (audio as HTMLAudioElement & { captureStream?: () => MediaStream }).captureStream;
  if (typeof capture !== 'function') return;
  levelsStarted = true;
  try {
    const ctx = new AudioContext();
    const source = ctx.createMediaStreamSource(capture.call(audio));
    const split = ctx.createChannelSplitter(2);
    source.connect(split);
    const analysers = [0, 1].map((channel) => {
      const a = ctx.createAnalyser();
      a.fftSize = 8192;
      split.connect(a, channel);
      return a;
    });
    const buf = new Float32Array(8192);
    window.setInterval(() => {
      analysers[0]!.getFloatTimeDomainData(buf);
      const leftDb440 = toneLevelDb(buf, 440, ctx.sampleRate);
      const leftDb620 = toneLevelDb(buf, 620, ctx.sampleRate);
      analysers[1]!.getFloatTimeDomainData(buf);
      levels = { leftDb440, rightDb620: toneLevelDb(buf, 620, ctx.sampleRate), leftDb620, rightDb440: toneLevelDb(buf, 440, ctx.sampleRate) };
    }, 500);
  } catch {
    levels = null;
  }
}

if (testMode) {
  Object.defineProperty(window, '__listen', {
    value: {
      get player() { return playerKind; },
      get playing() { return playingNow && !audio.paused; },
      get currentTime() { return audio.currentTime; },
      get stalls() { return stalls; },
      get levels() { return levels; },
      get bytesPerSecond() { return loadedSeconds > 0 ? loadedBytes / loadedSeconds : 0; },
      get latency() {
        if (!playingNow) return null;
        if (hls && Number.isFinite(hls.latency)) return hls.latency;
        const s = audio.seekable;
        return s.length > 0 ? s.end(s.length - 1) - audio.currentTime : null;
      },
    },
  });
}
