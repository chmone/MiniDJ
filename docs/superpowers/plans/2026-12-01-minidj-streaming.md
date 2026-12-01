# MiniDJ Streaming (Go Live) Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Build 1 step 6: Go Live makes a Cloudflare quick-tunnel link; anyone who opens it gets MiniDJ's listener page and hears the program bus (after the limiter) as a live HLS stream of packed MP3 segments, in a background tab and on a locked phone; a Wi-Fi link does the same at home; the HUD shows LIVE and the listener count; the music path is never touched by any of it.

**Architecture:** The engine core copies what goes to the speakers into a 2 s SharedArrayBuffer ring; a worker of the engine window encodes it with LAME (WebAssembly) into 42-frame MP3 segments of 1.008 s and the host passes them to main. Main's `GoLive` keeps them in a `SegmentStore` (ID3 timestamps, a 10-segment live playlist, 60 s kept) served from memory by a `StreamServer` on 127.0.0.1 (the tunnel's target) and, when asked, on the PC's private address; `Tunnel` runs `cloudflared` as a quick tunnel. The listener page is built on its own into `out/listen` and plays through Apple's player or hls.js; the Go Live panel is a window of its own, the LIVE mark sits on the HUD.

**Tech Stack:** As before (Electron 45.5.0, TypeScript 7.0.2, React 19, Vite 8.4.0, Vitest 5.1.2, Playwright 1.63.0, Node 22), plus `wasm-media-encoders` **0.7.0** (MIT wrapper of LAME 3.100, LGPL) and `hls.js` **1.7.4** (Apache-2.0), both exact devDependencies, and `cloudflared` **2026.11.2** (Apache-2.0) fetched at build time with a pinned SHA-256.

**Spec:** `docs/superpowers/specs/2026-12-01-minidj-streaming-design.md` (binding; rulings R-s1 to R-s25), with `docs/superpowers/specs/2026-11-27-minidj-design.md` (sections 2–7, 9, 13). This plan replaces `docs/superpowers/plans/2026-11-30-minidj-streaming.md` entirely. The look's tokens are those of `src/renderer/hud/hud.css` (`docs/superpowers/plans/2026-11-30-minidj-controls-and-look.md`, Task 5); settings stay at version 2.

## How to run this plan

- **Waves.** Tasks are numbered *wave.task*. All tasks of one wave can be built at the same time by different implementers, each in a worktree of its own made from the orchestrator's branch as it stands when the wave starts: within a wave the **Files** blocks are disjoint, and a task uses only what earlier waves made (its **Consumes**). A wave starts once every task of the wave before it is merged and `npm run typecheck && npx vitest run` is green on the merged branch.
- **In a new worktree, first:** `npm ci`. New dependencies come only from Task 1.1. Run commands from the repository root.
- **Each task ends with** its own tests green, `npm run typecheck` green, and one commit on the task's branch whose message ends with exactly the two attribution lines the orchestrator's brief gives, copied from there (use `git commit -F <file>`, so the two lines stay together). Never push. No pull request.
- **App tests** run with `npm run build && xvfb-run -a npx playwright test <files>`. **Browser tests** run with `npm run build && xvfb-run -a npx playwright test -c playwright.browser.config.ts`. In the build environment used to write this plan, Playwright's Chromium is preinstalled (`PLAYWRIGHT_BROWSERS_PATH=/opt/pw-browsers`) but Playwright's Firefox cannot be downloaded (its host is refused): there, run `--project=chromium` only; the Firefox project runs in the Linux CI job (R-p27).
- An implementer who finds that the plan contradicts the code or itself stops and reports, rather than guessing.

## Global Constraints

- **Spotify first.** Spotify must never be silent because MiniDJ is closed, crashed, frozen or unhealthy. The stream shares no code with routing, the cable or the guard; every fault of the stream is caught where it happens; every bus listener the stream adds catches its own errors and never throws back into the bus; nothing of the stream waits on the engine's audio; the stream's shutdown step comes after "give the music back to the speakers" and waits at most 0.5 s.
- **The audio thread** never waits for the stream and creates no objects for it in steady state (a `RingWriter` is made only when a ring is attached, as `setInput` makes its reader). The tap reads the output after `this.bus.process(...)` and writes nothing back.
- **MP3:** MPEG-1 Layer III, 48000 Hz, stereo (the encoder's joint stereo), constant bitrate **128, 192, 256 or 320 kbps, 256 by default**. A frame is 1152 samples (24 ms) and exactly `3 × kbps` bytes (384, 576, 768, 960), never padded. A segment is **42 frames = 48384 samples = 1.008 s** = `126 × kbps` bytes (16128, 24192, 32256, 40320).
- **The tap ring holds 2 s** (96000 frames). The worker reads it every 20 ms in 1152-frame steps; past **1 s** (48000 frames) behind it drops everything waiting, discards the half-built segment, and marks the next segment `gap: true`.
- **HLS:** packed MP3, each segment led by a 73-byte ID3v2.4 tag whose PRIV frame (owner `com.apple.streaming.transportStreamTimestamp`) holds a 33-bit 90 kHz timestamp counted on one running sample count (90720 ticks per segment). Playlist: version 3, target duration 1, `#EXTINF:1.008,`, the **last 10** segments, **60 segments kept** (60.48 s); `#EXT-X-DISCONTINUITY` before the first segment of each new epoch (not the stream's first) and before a gap; `#EXT-X-DISCONTINUITY-SEQUENCE` once such a tag has scrolled off; `#EXT-X-ENDLIST` once ended. Segment paths `s/<streamId>/<seq>.mp3?l=<session>`, `streamId` 16 random hex digits per Go Live.
- **Server:** loopback `127.0.0.1:<free port>` from Go Live to the end of Stop; Wi-Fi `<private IPv4>:47474` (else 47475–47483, else any free port) only while live and the Wi-Fi switch is on. Routes exactly as design 6.4 (plus R-p4, R-p25, R-p26). Segments `Cache-Control: public, max-age=60, immutable`; everything else `no-store`; every answer `X-Content-Type-Options: nosniff`, `Referrer-Policy: no-referrer`, `X-Robots-Tag: noindex`. The page's CSP is exactly `default-src 'self'; script-src 'self'; style-src 'self'; img-src 'self'; media-src 'self' blob:; worker-src 'self' blob:; connect-src 'self'; base-uri 'none'; form-action 'none'; frame-ancestors 'none'`. At most **2** segment responses in flight per session and **150** in all, beyond that `503` with `Retry-After: 1`. A session counts while it fetched the playlist in the last **10 s**; both links share one count; the room is checked at `/join` and at the playlist for an id it does not know. `/join` says wait until the store holds **3** segments.
- **Privacy.** The server reads a request's method, path, query and `Range` header and nothing else: never the socket's address, never `CF-Connecting-IP`, `X-Forwarded-For`, `True-Client-IP`, `Forwarded`, `X-Real-IP`, `CF-IPCountry` or any other header. Nothing logs a request, a session id, the public link, the Wi-Fi link or its address. Logged `cloudflared` lines are scrubbed (URLs → `<link>`, host names and IP addresses → `<address>`, `location=` values → `<place>`). MiniDJ never opens its own public link. The DJ name is typed by the DJ, never taken from Windows, never logged, and shown on the page as text only.
- **Tunnel:** `cloudflared tunnel --no-autoupdate --url http://127.0.0.1:<port>`, `windowsHide`, not detached, its `HOME` and `USERPROFILE` a folder of its own (`<userData>/tunnel-home`, emptied at each start), no `TUNNEL_*` variables in its environment (R-p12). Program: `MINIDJ_TUNNEL_PROGRAM` in test mode (a `.mjs` file runs as `process.execPath` with `ELECTRON_RUN_AS_NODE=1`), else `<resources>/bin/cloudflared.exe` in the installed Windows app, else none (`tunnel-missing`). Ready = the first `https://<letters, digits, hyphens>.trycloudflare.com` (not `api.`) and a "Registered tunnel connection" line, within **30 s** (`tunnel-timeout`). Its last **50** lines are kept in memory only. Restart only when its program ended on its own while live: at once, then 5 s and 15 s after each failed try (R-p10). `tunnel.pid` in the data folder while it runs; a leftover running as the tunnel program is ended at the next start.
- **Go Live states** exactly as design 6.7: off at start, never started by itself; Stop: the end into the playlist at once, the DJ sees off, the sockets answer **3 s** more, then tunnel and sockets end; quit: the end at once, the tunnel and sockets ended after the music is given back, waiting at most **0.5 s**; **5 s** without a segment → `no-sound`; the Wi-Fi address looked at every **10 s**.
- **Settings** `stream = { kbps: 128|192|256|320 (256); cap: 1–100 (25); lan: boolean (false); dj: 1–40 characters, trimmed, control characters removed ('MiniDJ') }`, each field sanitised on its own; settings stay **version 2** (R-s13).
- **cloudflared 2026.11.2**: `https://github.com/cloudflare/cloudflared/releases/download/2026.11.2/cloudflared-windows-amd64.exe`, SHA-256 `555b46c85582461d189cac30d14ad05480d612613801be9f110b8ce08c5b2113` (R-p19); licence `https://raw.githubusercontent.com/cloudflare/cloudflared/2026.11.2/LICENSE`, SHA-256 `58d1e17ffe5109a7ae296caafcadfdbe6a7d176f0bc4ab01e12a689b0499d8bd`. Never trust on first use. Never commit `cloudflared`, VB-CABLE or `.superpowers/`.
- **Test hooks only in test mode** (`MINIDJ_TEST=1`): `MINIDJ_TUNNEL_PROGRAM`, `MINIDJ_TUNNEL_READY_MS` (500–30000), `MINIDJ_LAN_ADDRESS`, the page's test meta and `window.__listen`, `__minidj.goLive` on the test bridge (the loopback address is read there, never from the app state).
- **Project rules:** app tests launch through `tests/support/launch.ts`, keep at least about 2 s of timing margin, and close the app in `finally`; documents for the owner in plain words; never a model name in code, comments, docs or test names; nothing in `src/` imports a Windows-only module; changes to shared files (`src/engine/core.ts`, `host.ts`, `protocol.ts`, `src/shared/state.ts`, `settings.ts`, `src/main/index.ts`, `bus.ts`, `tray.ts`, `src/renderer/hud/*`, `.github/workflows/*.yml`, `tests/app/windows-e2e.spec.ts`, `README.md`, `docs/preview-checklist.md`) stay small, additive and in clearly separate blocks; streaming code goes in new files.

## Review Focus

1. **A listener who pauses for minutes and presses play again, or whose phone was locked and unlocked.** Expected: playback comes back about 3 s behind the live edge, never old audio and never a failure because old segments are gone. Pinned in Task 3.2 (browser test "after a long pause…").
2. **The PC changes network (a new Wi-Fi address, a cable unplugged) or sleeps while sharing on the Wi-Fi.** Expected: within 10 s the Wi-Fi link moves to the new address or says `no-network`, and comes back when a network does. Pinned in Task 3.3 (test "the Wi-Fi address is looked at every 10 s…").
3. **Go Live pressed twice, Stop pressed twice, Go Live during the 3 s after Stop, quit while the link is still being made.** Expected: one tunnel at a time, no program left running, the late answer of a stopped tunnel ignored. Pinned in Task 3.3 (test "pressing Go Live twice…").
4. **A DJ name with markup, emoji, control characters or over 40 characters.** Expected: shown as literal text on the page, control characters gone, emoji kept, a 41-character name refused by the panel's command. Pinned in Task 1.1 (settings and command tests) and Task 3.2 (browser test "the DJ name shows as text…").
5. **A stream left running for a day and more.** Expected: timestamps wrap at 2^33 as HLS requires, memory stays at 60 segments, sequence numbers keep counting. Pinned in Task 2.3 (test "after a day and more…").

## File structure and waves

```
Wave 1  1.1  the shared contract: src/shared/stream.ts, src/stream/segment.ts, state.ts, settings.ts, bus.ts,
             protocol.ts (tap, config), preload/engine.ts, index.ts (one line), electron.vite.config.ts,
             vite.listen.config.ts, playwright.browser.config.ts, package.json (+lock), page stubs
Wave 2  2.1  src/engine/core.ts, protocol.ts (tapDropped)                        the tap
        2.2  src/stream/encoder.ts, src/stream/mp3Frames.ts, tests/support/mp3Fixture.ts   encoder and cutter
        2.3  src/stream/hls.ts                                                    segments and the playlist
        2.4  src/main/stream/lanAddress.ts, src/main/stream/hooks.ts               Wi-Fi address, test hooks
        2.5  src/main/stream/tunnel.ts, scrub.ts, tests/support/fake-cloudflared.mjs     the tunnel
        2.6  scripts/fetch-vendor.mjs, scripts/pinned-file.mjs, vendor/vendor.lock.json, electron-builder.yml,
             resources/licenses/*, windows.yml (installer job)                     fetching and packaging
        2.7  src/renderer/hud/{Hud.tsx,format.ts,hud.css}, src/main/tray.ts, hudWindow.ts   LIVE mark, tray, menu
        2.8  src/main/windows/liveWindow.ts, src/renderer/live/*, index.ts (panel hook)    the Go Live panel
        2.9  src/main/stream/server.ts                                            the stream server
Wave 3  3.1  src/engine/host.ts, src/engine/stream.worker.ts                      the engine streams
        3.2  src/renderer/listen/*, tests/browser/*, ci.yml                       the listener page
        3.3  src/main/stream/goLive.ts                                            the Go Live state machine
Wave 4  4.1  src/main/stream/wiring.ts, index.ts, testBridge.ts, tests/app/stream.spec.ts   wiring, app tests
        4.2  tests/app/windows-e2e.spec.ts, windows.yml (e2e job)                 the Windows runner
C.1     (contingent) src/stream/mpegts.ts — only if Firefox cannot play packed MP3 in CI (R-s20)
Hand-over (the main controller, after the green run): README.md, docs/preview-checklist.md, docs/windows-proofs.md
```

---

## Wave 1

### Task 1.1: The shared contract

Everything the parallel tasks build on: the stream settings and live state, the segment shape, the new commands and their validation, the engine messages' types, the two dependencies, the build of the listener page, and stub pages so the build works before Tasks 2.8 and 3.2 fill them.

**Files:**
- Create: `src/shared/stream.ts`, `src/stream/segment.ts`, `src/renderer/live/index.html`, `src/renderer/live/main.tsx` (stub), `src/renderer/listen/index.html` (stub), `src/renderer/listen/main.ts` (stub), `vite.listen.config.ts`, `playwright.browser.config.ts`, `tests/unit/shared/stream.test.ts`, `tests/unit/stream/segment.test.ts`
- Modify: `src/shared/state.ts`, `src/shared/settings.ts`, `src/main/bus.ts`, `src/engine/protocol.ts`, `src/preload/engine.ts`, `src/main/index.ts` (one line), `electron.vite.config.ts`, `package.json`, `package-lock.json`, `tests/unit/shared/settings.test.ts`, `tests/unit/main/bus.test.ts`, `tests/unit/engine/config.test.ts`

**Interfaces:**
- Consumes: nothing new.
- Produces (`src/shared/stream.ts`, no imports from Electron or Node):
  ```ts
  export const STREAM_KBPS = [128, 192, 256, 320] as const;
  export type StreamKbps = (typeof STREAM_KBPS)[number];
  export const STREAM_CAP_MIN = 1; export const STREAM_CAP_MAX = 100; export const DJ_NAME_MAX = 40;
  export interface StreamSettings { kbps: StreamKbps; cap: number; lan: boolean; dj: string }
  export const DEFAULT_STREAM: Readonly<StreamSettings>;            // frozen { kbps: 256, cap: 25, lan: false, dj: 'MiniDJ' }
  export type LiveStatus = 'off' | 'starting' | 'live' | 'failed';
  export type LiveProblem = 'tunnel-missing' | 'tunnel-blocked' | 'tunnel-failed' | 'tunnel-timeout' | 'link-dropped' | 'link-changed' | 'no-sound' | 'no-network';
  export const LIVE_FAULTS: readonly LiveProblem[];                  // the four tunnel-* problems
  export interface LiveState { status: LiveStatus; url: string | null; lanUrl: string | null; listeners: number; problem: LiveProblem | null }
  export const LIVE_OFF: Readonly<LiveState>;                        // frozen { status: 'off', url: null, lanUrl: null, listeners: 0, problem: null }
  export function isLiveFault(p: LiveProblem | null): boolean;
  export function cleanDjName(v: unknown): string | null;           // C0/C1 controls (U+0000–U+001F, U+007F–U+009F) removed, trimmed; 1–40 code points, else null
  export function sanitizeStream(raw: unknown): StreamSettings;      // each field on its own; cap: finite → rounded and clamped 1–100, else 25
  export function uploadMbps(kbps: number, cap: number): string;     // (kbps × cap × 1.1 / 1000).toFixed(1)
  ```
- Produces (`src/stream/segment.ts`, imports only `StreamKbps`):
  ```ts
  export const SAMPLE_RATE = 48000; export const FRAME_SAMPLES = 1152; export const SEGMENT_FRAMES = 42;
  export const SEGMENT_SAMPLES = 48384; export const SEGMENT_SECONDS = 1.008;
  export function frameBytes(kbps: StreamKbps): number;              // 3 × kbps
  export function segmentBytes(kbps: StreamKbps): number;            // 42 × 3 × kbps
  /** One segment from the stream worker, as the host sends it to main. */
  export interface StreamSegment { epoch: number; index: number; kbps: StreamKbps; gap: boolean; bytes: Uint8Array; tapDropped: number }
  /** Whether b[offset..offset+3] is an MPEG-1 Layer III header at 48 kHz, this bitrate, not padded (CRC bit either way). */
  export function isFrameHeader(b: Uint8Array, offset: number, kbps: StreamKbps): boolean;
  /** The segment if it is exactly that: epoch an integer 1…2^31−1, index an integer ≥ 0, kbps one of STREAM_KBPS, gap a boolean,
      tapDropped an integer ≥ 0, bytes a Uint8Array of segmentBytes(kbps) with a frame header every frameBytes(kbps); else null. */
  export function parseSegment(v: unknown): StreamSegment | null;
  ```
  Frame header bytes: `b[o] === 0xFF`, `(b[o+1] & 0xFE) === 0xFA`, `(b[o+2] & 0xFE) === byte2` with byte2 `0x94`, `0xB4`, `0xD4`, `0xE4` for 128, 192, 256, 320 (bitrate index 9, 11, 13, 14; sample-rate index 1; padding 0).
- Produces (`src/shared/state.ts`): `export type { LiveProblem, LiveState, LiveStatus } from './stream';` and in `AppState`, after `routing`: `live?: LiveState;` (Go Live; the bus always fills it, absent reads as off, R-p1) and `stream?: StreamSettings;` (the stream settings, for the panel).
- Produces (`src/shared/settings.ts`): `Settings.stream: StreamSettings`; `DEFAULT_SETTINGS.stream = { ...DEFAULT_STREAM }`; `sanitizeSettings` returns `stream: sanitizeStream(r.stream)`. Version stays 2.
- Produces (`src/main/bus.ts`):
  ```ts
  // AppCommand gains:
  | { cmd: 'goLive'; wifiOnly?: boolean }
  | { cmd: 'stopLive' }
  | { cmd: 'copyLiveLink'; which?: 'public' | 'lan' }
  | { cmd: 'showLivePanel' }
  | { cmd: 'setStream'; stream: Partial<StreamSettings> }
  setLive(l: LiveState): void   // keeps a copy; emits 'app' only when it changed (deep equality)
  // appState gains live (a copy of the latest, LIVE_OFF before any) and stream (settings.get().stream)
  // attachEngine also relays wc.ipc 'engine:segment' as bus event 'segment' (payload unchanged, unvalidated),
  // only while that wc is the attached engine.
  ```
  `settingsPatch`: `goLive` → announced when `wifiOnly` is absent or boolean, else ignored; `stopLive`, `showLivePanel` → announced; `copyLiveLink` → announced when `which` is absent, `'public'` or `'lan'`, else ignored; `setStream` → `stream` must be a plain object whose every key is one of `kbps` (one of `STREAM_KBPS`), `cap` (an integer 1–100), `lan` (a boolean), `dj` (`cleanDjName` not null; the cleaned name is saved); any other key or value ignores the whole command.
- Produces (`src/engine/protocol.ts`): `ToCore` gains `{ t: 'tap'; name: 'stream'; ring: RingHandles | null }`; `EngineConfig` gains `stream: { kbps: StreamKbps } | null`; `parseEngineConfig` reads it (`{ kbps }` when `o.stream` is an object whose `kbps` is one of `STREAM_KBPS`, else `null`).
- Produces (`src/preload/engine.ts`): `EngineCommand` gains `{ cmd: 'stream'; kbps: StreamKbps | null }`; `EngineBridge` gains `sendSegment(s: StreamSegment): void`, implemented as `ipcRenderer.send('engine:segment', s)`.
- Produces (`src/main/index.ts`): the engine keeper's config literal gains `stream: null` (Task 4.1 replaces it).
- Produces (`electron.vite.config.ts`): renderer input `live: resolve('src/renderer/live/index.html')`.
- Produces (`package.json`): devDependencies `"hls.js": "1.7.4"`, `"wasm-media-encoders": "0.7.0"` (exact, R-p14); scripts `"build": "electron-vite build && vite build -c vite.listen.config.ts"`, `"test:browser": "playwright test -c playwright.browser.config.ts"`. `check` stays as it is.
- Produces (`vite.listen.config.ts`), exactly:
  ```ts
  import { defineConfig } from 'vite';
  import { resolve } from 'node:path';

  // The listener page, built on its own with relative paths into out/listen (index.html and assets/), which the
  // stream server reads once and serves from memory. hls.js becomes a lazily loaded chunk in out/listen/assets.
  export default defineConfig({
    root: resolve('src/renderer/listen'),
    base: './',
    publicDir: false,
    build: { outDir: resolve('out/listen'), emptyOutDir: true, assetsDir: 'assets', sourcemap: false, modulePreload: { polyfill: false }, reportCompressedSize: false },
  });
  ```
- Produces (`playwright.browser.config.ts`), exactly:
  ```ts
  import { defineConfig } from '@playwright/test';
  // The listener page in plain browsers (tests/browser), headed (under xvfb on Linux). Run `npm run build` first.
  export default defineConfig({
    testDir: 'tests/browser', workers: 1, timeout: 120000, retries: process.env.CI ? 1 : 0, outputDir: 'test-results-browser',
    use: { headless: false },
    projects: [{ name: 'chromium', use: { browserName: 'chromium' } }, { name: 'firefox', use: { browserName: 'firefox' } }],
  });
  ```
- Produces (stubs): `src/renderer/live/index.html` with the HUD's CSP meta (`default-src 'self'; script-src 'self'; style-src 'self'`), title `MiniDJ Go Live`, `<div id="root">` and `main.tsx`, which renders `<div data-testid="live-root">GO LIVE</div>`; `src/renderer/listen/index.html` (title `MiniDJ Live`, `<script type="module" src="./main.ts">`) and `main.ts` containing `export {};`.

- [ ] **Step 1: Write the failing tests**

`tests/unit/shared/stream.test.ts`:
```ts
import { expect, test } from 'vitest';
import { cleanDjName, DEFAULT_STREAM, isLiveFault, LIVE_OFF, sanitizeStream, STREAM_KBPS, uploadMbps } from '../../../src/shared/stream';

test('the stream settings start at 256 kbps, a room of 25, no Wi-Fi link and the name MiniDJ', () => {
  expect(DEFAULT_STREAM).toEqual({ kbps: 256, cap: 25, lan: false, dj: 'MiniDJ' });
  expect(STREAM_KBPS).toEqual([128, 192, 256, 320]);
  expect(Object.isFrozen(DEFAULT_STREAM)).toBe(true);
});
test('each stream field is sanitised on its own', () => {
  expect(sanitizeStream(undefined)).toEqual(DEFAULT_STREAM);
  expect(sanitizeStream({ kbps: 320, cap: 7, lan: true, dj: '  DJ Kat  ' })).toEqual({ kbps: 320, cap: 7, lan: true, dj: 'DJ Kat' });
  expect(sanitizeStream({ kbps: 510, cap: 0, lan: 'yes', dj: '' })).toEqual({ kbps: 256, cap: 1, lan: false, dj: 'MiniDJ' });
  expect(sanitizeStream({ cap: 250 }).cap).toBe(100);
  expect(sanitizeStream({ cap: 12.6 }).cap).toBe(13);
  expect(sanitizeStream({ cap: Number.NaN }).cap).toBe(25);
  expect(sanitizeStream({ dj: 'a\u0007b\nc\u009f' }).dj).toBe('abc');
  expect(sanitizeStream({ dj: 'x'.repeat(41) }).dj).toBe('MiniDJ');
  expect(sanitizeStream({ dj: 'x'.repeat(40) }).dj).toBe('x'.repeat(40));
  const a = sanitizeStream(null); a.dj = 'changed'; expect(DEFAULT_STREAM.dj).toBe('MiniDJ');
});
test('a DJ name is typed text: control characters out, trimmed, 1 to 40 characters', () => {
  expect(cleanDjName('  x ')).toBe('x');
  expect(cleanDjName('\u0000\u001f \u007f')).toBeNull();
  expect(cleanDjName('😀'.repeat(40))).toBe('😀'.repeat(40));
  expect(cleanDjName('😀'.repeat(41))).toBeNull();
  expect(cleanDjName(7)).toBeNull();
  expect(cleanDjName('<b>DJ</b>')).toBe('<b>DJ</b>');
});
test("a full room's upload is kbps × room × 1.1 / 1000, to one decimal", () => {
  expect([uploadMbps(256, 25), uploadMbps(320, 100), uploadMbps(128, 1), uploadMbps(192, 25)]).toEqual(['7.0', '35.2', '0.1', '5.3']);
});
test('off is the state MiniDJ starts in, and the tunnel problems are the faults', () => {
  expect(LIVE_OFF).toEqual({ status: 'off', url: null, lanUrl: null, listeners: 0, problem: null });
  expect(Object.isFrozen(LIVE_OFF)).toBe(true);
  for (const p of ['tunnel-missing', 'tunnel-blocked', 'tunnel-failed', 'tunnel-timeout'] as const) expect(isLiveFault(p)).toBe(true);
  for (const p of ['link-dropped', 'link-changed', 'no-sound', 'no-network', null] as const) expect(isLiveFault(p)).toBe(false);
});
```

`tests/unit/stream/segment.test.ts`:
```ts
import { expect, test } from 'vitest';
import { FRAME_SAMPLES, frameBytes, isFrameHeader, parseSegment, SEGMENT_FRAMES, SEGMENT_SAMPLES, SEGMENT_SECONDS, segmentBytes } from '../../../src/stream/segment';

const BYTE2 = { 128: 0x94, 192: 0xb4, 256: 0xd4, 320: 0xe4 } as const;
/** 42 frames of the right size, each starting with a real frame header (the rest zeros). */
function frames(kbps: 128 | 192 | 256 | 320): Uint8Array {
  const b = new Uint8Array(segmentBytes(kbps));
  for (let o = 0; o < b.length; o += frameBytes(kbps)) b.set([0xff, 0xfb, BYTE2[kbps], 0x44], o);
  return b;
}
const seg = (over: Record<string, unknown> = {}) => ({ epoch: 12345, index: 0, kbps: 256, gap: false, bytes: frames(256), tapDropped: 0, ...over });

test('a segment is 42 frames of 1152 samples: 1.008 s and 126 × kbps bytes', () => {
  expect([FRAME_SAMPLES, SEGMENT_FRAMES, SEGMENT_SAMPLES, SEGMENT_SECONDS]).toEqual([1152, 42, 48384, 1.008]);
  expect(([128, 192, 256, 320] as const).map((k) => [frameBytes(k), segmentBytes(k)])).toEqual([[384, 16128], [576, 24192], [768, 32256], [960, 40320]]);
});
test('a well-formed segment is taken as it is', () => {
  for (const kbps of [128, 192, 256, 320] as const) expect(parseSegment(seg({ kbps, bytes: frames(kbps) }))).toEqual(seg({ kbps, bytes: frames(kbps) }));
});
test('anything else is refused', () => {
  const bad = [null, 'x', seg({ epoch: 0 }), seg({ epoch: -3 }), seg({ epoch: 1.5 }), seg({ epoch: 2 ** 31 }), seg({ index: -1 }), seg({ kbps: 510 }), seg({ gap: 'no' }),
    seg({ tapDropped: -1 }), seg({ bytes: [...frames(256)] }), seg({ bytes: frames(256).subarray(1) }), seg({ bytes: frames(128) }), seg({ kbps: 320 })];
  for (const b of bad) expect(parseSegment(b)).toBeNull();
  const lost = frames(256); lost[768 * 7] = 0x00; expect(parseSegment(seg({ bytes: lost }))).toBeNull();
  const padded = frames(256); padded[768 * 3 + 2] = padded[768 * 3 + 2]! | 0x02; expect(parseSegment(seg({ bytes: padded }))).toBeNull();
  const at44k = frames(256); at44k[2] = 0xd0; expect(parseSegment(seg({ bytes: at44k }))).toBeNull();
});
test('a frame header is MPEG-1 Layer III at 48 kHz, at the bitrate given, not padded', () => {
  const b = frames(256);
  expect([isFrameHeader(b, 0, 256), isFrameHeader(b, 768, 256), isFrameHeader(b, 1, 256), isFrameHeader(b, 0, 320)]).toEqual([true, true, false, false]);
  expect(isFrameHeader(new Uint8Array([0xff, 0xfa, 0xd4, 0x44]), 0, 256)).toBe(true); // with a CRC
  expect(isFrameHeader(new Uint8Array([0xff, 0xfb, 0xd4]), 0, 256)).toBe(false); // cut short
});
```

In `tests/unit/shared/settings.test.ts`, add:
```ts
test('the stream settings are part of the settings, each field sanitised on its own, at version 2', () => {
  expect(sanitizeSettings(null).stream).toEqual({ kbps: 256, cap: 25, lan: false, dj: 'MiniDJ' });
  expect(sanitizeSettings({ stream: { kbps: 128, cap: 500, dj: '' } }).stream).toEqual({ kbps: 128, cap: 100, lan: false, dj: 'MiniDJ' });
  const s = sanitizeSettings({ version: 2, stream: 'x' }); expect(s.version).toBe(2); expect(s.stream).toEqual(DEFAULT_SETTINGS.stream);
  expect(() => { (DEFAULT_SETTINGS.stream as { dj: string }).dj = 'x'; }).toThrow();
});
```

In `tests/unit/main/bus.test.ts`: give `fakeEngine()` a `segment: (s: unknown) => ipc.emit('engine:segment', {}, s)`, import `LIVE_OFF`, `DEFAULT_STREAM` from `src/shared/stream`, and add:
```ts
test('setStream changes the stream settings, and anything malformed in it ignores the whole command', () => {
  const store = testStore(); const bus = new Bus(store);
  const commands: AppCommand[] = []; const settings: Settings[] = [];
  bus.on('command', (c: AppCommand) => commands.push(c)); bus.on('settings', (s: Settings) => settings.push(s));
  bus.command({ cmd: 'setStream', stream: { kbps: 320, cap: 7, lan: true, dj: ' DJ\u0007 Kat ' } });
  expect(store.get().stream).toEqual({ kbps: 320, cap: 7, lan: true, dj: 'DJ Kat' });
  expect(bus.appState.stream).toEqual({ kbps: 320, cap: 7, lan: true, dj: 'DJ Kat' });
  expect([settings.length, commands.length]).toEqual([1, 1]);
  for (const stream of [{ kbps: 510 }, { cap: 0 }, { cap: 101 }, { cap: 1.5 }, { lan: 'yes' }, { dj: '   ' }, { dj: 'x'.repeat(41) }, { dj: 5 }, { nope: 1 }, { kbps: 128, cap: 'x' }, null, [], 'x']) {
    bus.command({ cmd: 'setStream', stream } as never);
  }
  expect(store.get().stream).toEqual({ kbps: 320, cap: 7, lan: true, dj: 'DJ Kat' });
  expect([settings.length, commands.length]).toEqual([1, 1]);
});
test('the Go Live commands are announced and change no setting; a malformed one is ignored', () => {
  const store = testStore(); const bus = new Bus(store); const before = store.get();
  const commands: AppCommand[] = []; bus.on('command', (c: AppCommand) => commands.push(c));
  const good: AppCommand[] = [{ cmd: 'goLive' }, { cmd: 'goLive', wifiOnly: true }, { cmd: 'stopLive' }, { cmd: 'showLivePanel' }, { cmd: 'copyLiveLink' }, { cmd: 'copyLiveLink', which: 'public' }, { cmd: 'copyLiveLink', which: 'lan' }];
  for (const c of good) bus.command(c);
  for (const c of [{ cmd: 'goLive', wifiOnly: 'yes' }, { cmd: 'copyLiveLink', which: 'both' }]) bus.command(c as never);
  expect(commands).toEqual(good); expect(store.get()).toEqual(before);
});
test('the live state is part of the app state, and a change of it is announced once', () => {
  const bus = new Bus(testStore()); const apps: AppState[] = []; bus.on('app', (a: AppState) => apps.push(a));
  expect(bus.appState.live).toEqual(LIVE_OFF); expect(bus.appState.stream).toEqual(DEFAULT_STREAM);
  const live = { status: 'live' as const, url: 'https://a-b.trycloudflare.com', lanUrl: null, listeners: 2, problem: null };
  bus.setLive(live); bus.setLive({ ...live });
  expect(apps).toHaveLength(1); expect(apps[0]!.live).toEqual(live);
  live.listeners = 9; expect(bus.appState.live!.listeners).toBe(2);
});
test("the engine's segments are passed on as 'segment', only from the engine attached now", () => {
  const bus = new Bus(testStore()); const a = fakeEngine(); const b = fakeEngine(); const got: unknown[] = [];
  bus.on('segment', (s: unknown) => got.push(s));
  bus.attachEngine(a.wc); a.segment({ epoch: 1 }); bus.attachEngine(b.wc); a.segment({ epoch: 2 }); b.segment({ epoch: 3 });
  expect(got).toEqual([{ epoch: 1 }, { epoch: 3 }]);
});
```

In `tests/unit/engine/config.test.ts`: `defaults` gains `stream: null`; the well-formed configuration gains `stream: { kbps: 192 }` (kept); every `toEqual` of a whole configuration gains `stream: null`; add:
```ts
test('the stream a new engine starts with is a known quality or none', () => {
  expect(parseEngineConfig(JSON.stringify({ stream: { kbps: 320 } })).stream).toEqual({ kbps: 320 });
  for (const stream of [{ kbps: 510 }, { kbps: '256' }, 'x', null, []]) expect(parseEngineConfig(JSON.stringify({ stream })).stream).toBeNull();
  expect(parseEngineConfig(undefined).stream).toBeNull();
});
```

- [ ] **Step 2: Run them and see them fail**

Run: `npx vitest run tests/unit/shared/stream.test.ts tests/unit/stream/segment.test.ts tests/unit/shared/settings.test.ts tests/unit/main/bus.test.ts tests/unit/engine/config.test.ts`
Expected: FAIL (modules not found, `stream` missing, `setLive` not a function).

- [ ] **Step 3: Implement** everything in the Interfaces block. `npm install --save-dev --save-exact hls.js@1.7.4 wasm-media-encoders@0.7.0` updates both package files. In `index.ts` only the keeper's config literal changes. Keep each shared-file change a separate, commented block.

- [ ] **Step 4: Run them and see them pass; check the build**

Run: the vitest command above, then `npm run typecheck && npx vitest run && npm run build && ls out/listen/index.html out/renderer/live/index.html`
Expected: PASS; both files listed.

- [ ] **Step 5: Commit** — all files above; message `Lay down the streaming contract: stream settings, live state, segments, commands and engine messages`.

---

## Wave 2

### Task 2.1: The tap in the engine core

**Files:**
- Modify: `src/engine/core.ts`, `src/engine/protocol.ts` (`FromCore` only)
- Create: `tests/unit/engine/tap.test.ts`

**Interfaces:**
- Consumes: `ToCore { t: 'tap'; name: 'stream'; ring }` (1.1); `RingWriter`, `createRing` (`src/shared/ring.ts`).
- Produces: `FromCore` `'state'` gains `tapDropped: number` (frames the tap dropped since its ring was attached; 0 without one). In `EngineCore`: fields `tapWriter: RingWriter | null`, `tapDropped: number`; `dispatch` case `'tap'` → only `name === 'stream'` counts; `ring === null` detaches; a ring that fails `isRing` is ignored (the tap in place stays); a valid ring makes a new `RingWriter` and sets `tapDropped = 0`. In `process`, right after `this.bus.process(outL, outR, frames)`: `const n = tap.write(outL, outR, frames); if (n < frames) this.tapDropped += frames - n;` — one comment line, no other change to `process`.

- [ ] **Step 1: Write the failing test** `tests/unit/engine/tap.test.ts`:
```ts
import { expect, test } from 'vitest';
import { LIMITER_CEILING } from '../../../src/dsp/limiter';
import { EngineCore } from '../../../src/engine/core';
import type { FromCore } from '../../../src/engine/protocol';
import { DEFAULT_FEEL } from '../../../src/shared/actions';
import { createRing, RingReader, RingWriter, type RingHandles } from '../../../src/shared/ring';
import { sine } from '../../support/measure';

const SR = 48000;
/** An input ring fed with a tone of amplitude `amp`, phase-continuous. */
const feeder = (hz: number, amp: number) => { const ring = createRing(SR); const w = new RingWriter(ring); let n = 0; return { ring, feed: (k: number) => { const x = sine(hz, amp, k, SR, (2 * Math.PI * hz * n) / SR); n += k; w.write(x, x, k); } }; };
const core = (input: ReturnType<typeof feeder>) => { const c = new EngineCore({ sampleRate: SR, feel: DEFAULT_FEEL }); c.handle({ t: 'input', ring: input.ring, inputRate: SR }); return c; };
/** Runs `frames` frames in 128-frame blocks; returns both outputs and every message. */
function run(c: EngineCore, frames: number, feed?: (n: number) => void) {
  const l = new Float32Array(frames), r = new Float32Array(frames); const msgs: FromCore[] = [];
  for (let i = 0; i < frames; i += 128) { const k = Math.min(128, frames - i); feed?.(k); c.process(l.subarray(i, i + k), r.subarray(i, i + k)); msgs.push(...c.drain()); }
  return { l, r, msgs };
}
const lastState = (msgs: FromCore[]) => msgs.filter((m): m is Extract<FromCore, { t: 'state' }> => m.t === 'state').at(-1)!;
const readAll = (ring: RingHandles) => { const rd = new RingReader(ring); const n = rd.available(); const l = new Float32Array(n), r = new Float32Array(n); rd.read(l, r, n); return { l, r }; };
const peak = (x: Float32Array) => x.reduce((m, v) => Math.max(m, Math.abs(v)), 0);

test('the tap holds exactly what goes to the speakers, after the limiter', () => {
  const f = feeder(1000, 2); const c = core(f); const tap = createRing(SR); c.handle({ t: 'tap', name: 'stream', ring: tap });
  const { l, r } = run(c, 47104, f.feed); const got = readAll(tap);
  expect(got.l.length).toBe(47104); expect(got.l).toEqual(l); expect(got.r).toEqual(r);
  expect(peak(got.l)).toBeLessThanOrEqual(LIMITER_CEILING + 1e-4); expect(peak(got.l.subarray(24000))).toBeGreaterThan(0.85);
});
test('the sound is the same with or without a tap, and a detached tap writes no more', () => {
  const a = feeder(1000, 0.25), b = feeder(1000, 0.25); const plain = core(a), tapped = core(b);
  const tap = createRing(SR); tapped.handle({ t: 'tap', name: 'stream', ring: tap });
  const x = run(plain, 24576, a.feed), y = run(tapped, 24576, b.feed);
  expect(y.l).toEqual(x.l); expect(y.r).toEqual(x.r);
  tapped.handle({ t: 'tap', name: 'stream', ring: null }); readAll(tap);
  run(tapped, 4096, b.feed); expect(new RingReader(tap).available()).toBe(0);
});
test('a ring that is never read fills, then drops what does not fit and counts it; the sound does not change', () => {
  const a = feeder(1000, 0.25), b = feeder(1000, 0.25); const plain = core(a), tapped = core(b);
  tapped.handle({ t: 'tap', name: 'stream', ring: createRing(1024) });
  const x = run(plain, 24576, a.feed), y = run(tapped, 24576, b.feed);
  expect(y.l).toEqual(x.l); expect(lastState(y.msgs).tapDropped).toBe(24576 - 1024); expect(lastState(x.msgs).tapDropped).toBe(0);
});
test('a new ring starts the count again', () => {
  const f = feeder(1000, 0.25); const c = core(f);
  c.handle({ t: 'tap', name: 'stream', ring: createRing(1024) }); expect(lastState(run(c, 2048, f.feed).msgs).tapDropped).toBe(1024);
  const b = createRing(SR); c.handle({ t: 'tap', name: 'stream', ring: b }); expect(lastState(run(c, 1024, f.feed).msgs).tapDropped).toBe(0);
  expect(new RingReader(b).available()).toBe(1024);
});
test('a malformed tap message is ignored and the tap in place stays', () => {
  const f = feeder(1000, 0.25); const c = core(f); const tap = createRing(SR), other = createRing(SR);
  c.handle({ t: 'tap', name: 'stream', ring: tap });
  for (const m of [{ t: 'tap', name: 'record', ring: other }, { t: 'tap', name: 'stream', ring: {} }, { t: 'tap', name: 'stream' }, { t: 'tap' }]) expect(() => c.handle(m as never)).not.toThrow();
  run(c, 2048, f.feed); expect(new RingReader(tap).available()).toBe(2048); expect(new RingReader(other).available()).toBe(0);
});
```
- [ ] **Step 2: Run** `npx vitest run tests/unit/engine/tap.test.ts` — Expected: FAIL (`tapDropped` undefined, nothing in the ring).
- [ ] **Step 3: Implement** as the Interfaces block says.
- [ ] **Step 4: Run** the test, then `npm run typecheck && npx vitest run tests/unit/engine` — Expected: PASS (the existing core tests unchanged).
- [ ] **Step 5: Commit** — `src/engine/core.ts src/engine/protocol.ts tests/unit/engine/tap.test.ts`; message `Copy the program bus after the limiter into the stream's ring, never waiting and counting what does not fit`.

---

### Task 2.2: The MP3 encoder and the segment cutter

**Files:**
- Create: `src/stream/encoder.ts`, `src/stream/mp3Frames.ts`, `tests/support/mp3Fixture.ts`, `tests/unit/stream/encoder.test.ts`, `tests/unit/stream/mp3Frames.test.ts`

**Interfaces:**
- Consumes: `wasm-media-encoders` 0.7.0 (1.1); `frameBytes`, `segmentBytes`, `isFrameHeader`, `SEGMENT_SAMPLES` (1.1).
- Produces (`src/stream/encoder.ts`, the only module that imports `wasm-media-encoders`, and only `createEncoder` from it, so the bundle never inlines the `.wasm`):
  ```ts
  /** The one way the stream reaches its MP3 encoder (LAME): 48 kHz stereo at a constant bitrate. */
  export interface Mp3Encoder { encode(l: Float32Array, r: Float32Array): Uint8Array }  // l, r of equal length; returns a copy of the bytes ready (often none or part of a frame)
  /** `wasm`: the encoder's .wasm as a URL (in the worker) or its bytes (in Node). */
  export function createMp3Encoder(kbps: StreamKbps, wasm: string | ArrayBuffer | Uint8Array): Promise<Mp3Encoder>;
  ```
  `createEncoder('audio/mpeg', wasm)` then `configure({ channels: 2, sampleRate: 48000, bitrate: kbps })`; `encode` returns `out.slice()` (the library reuses its buffer).
- Produces (`src/stream/mp3Frames.ts`):
  ```ts
  /** Cuts the encoder's byte stream into segments of 42 whole frames. */
  export class SegmentCutter {
    constructor(kbps: StreamKbps);
    push(bytes: Uint8Array): Uint8Array[];   // every segment completed by these bytes, each exactly segmentBytes(kbps), in a buffer of its own
    dropPartialSegment(): void;              // forgets the whole frames gathered since the last segment; keeps a partial frame (the encoder's stream goes on)
    readonly skipped: number;                // bytes skipped to find a frame header (stays 0 with LAME)
  }
  ```
  Where a frame header is expected and absent, it skips byte by byte to the next header (counting `skipped`).
- Produces (`tests/support/mp3Fixture.ts`):
  ```ts
  export function mp3Wasm(): Uint8Array;   // the package's mp3.wasm, via createRequire(import.meta.url).resolve('wasm-media-encoders/wasm/mp3')
  /** The test signal of tests/support/wav.ts at 48 kHz: 100, 1000, 8000 Hz on both sides, 440 Hz left only, 620 Hz right only, each −20 dBFS, phase-continuous from sample `from`. */
  export function testTones(from: number, frames: number): { l: Float32Array; r: Float32Array };
  /** Real MP3 segments of the test signal, one after another (the next 48384 samples each time, the first after the encoder's start-up). */
  export function toneSegments(kbps: StreamKbps): Promise<{ next(): Uint8Array }>;
  ```

- [ ] **Step 1: Write the failing tests**

`tests/unit/stream/encoder.test.ts`:
```ts
import { expect, test } from 'vitest';
import { createMp3Encoder } from '../../../src/stream/encoder';
import { frameBytes, isFrameHeader } from '../../../src/stream/segment';
import { STREAM_KBPS } from '../../../src/shared/stream';
import { mp3Wasm, testTones } from '../../support/mp3Fixture';

async function encode(kbps: (typeof STREAM_KBPS)[number], seconds: number): Promise<Uint8Array> {
  const enc = await createMp3Encoder(kbps, mp3Wasm()); const parts: Uint8Array[] = [];
  for (let n = 0; n < seconds * 48000; n += 1152) { const { l, r } = testTones(n, 1152); parts.push(enc.encode(l, r)); }
  const out = new Uint8Array(parts.reduce((s, p) => s + p.length, 0)); let o = 0; for (const p of parts) { out.set(p, o); o += p.length; } return out;
}
test.each(STREAM_KBPS)('at %i kbps the stream is whole frames of 3 × kbps bytes, MPEG-1 Layer III at 48 kHz in joint stereo, from the first byte', async (kbps) => {
  const b = await encode(kbps, 10); const fb = frameBytes(kbps); const whole = Math.floor(b.length / fb);
  expect(whole).toBeGreaterThanOrEqual(410);
  for (let i = 0; i < whole; i++) { expect(isFrameHeader(b, i * fb, kbps)).toBe(true); expect(b[i * fb + 3]! >> 6).toBe(1); }
});
test('it encodes at least ten times faster than real time', async () => {
  const t0 = performance.now(); await encode(320, 30); expect(performance.now() - t0).toBeLessThan(3000);
});
test('the bytes it returns are its own: a later call does not change them', async () => {
  const enc = await createMp3Encoder(256, mp3Wasm()); let first = new Uint8Array(0); let n = 0;
  while (first.length === 0) { const { l, r } = testTones(n, 1152); first = enc.encode(l, r); n += 1152; }
  const copy = first.slice(); for (let i = 0; i < 20; i++, n += 1152) { const { l, r } = testTones(n, 1152); enc.encode(l, r); }
  expect(first).toEqual(copy);
});
```

`tests/unit/stream/mp3Frames.test.ts`:
```ts
import { expect, test } from 'vitest';
import { createMp3Encoder } from '../../../src/stream/encoder';
import { SegmentCutter } from '../../../src/stream/mp3Frames';
import { frameBytes, isFrameHeader, segmentBytes } from '../../../src/stream/segment';
import { mp3Wasm, testTones, toneSegments } from '../../support/mp3Fixture';

async function stream(seconds: number): Promise<Uint8Array> {
  const enc = await createMp3Encoder(256, mp3Wasm()); const parts: number[] = [];
  for (let n = 0; n < seconds * 48000; n += 1152) { const { l, r } = testTones(n, 1152); parts.push(...enc.encode(l, r)); }
  return Uint8Array.from(parts);
}
let seed = 7; const rand = (n: number) => { seed = (seed * 1103515245 + 12345) % 2 ** 31; return 1 + (seed % n); };

test('a byte stream cut anywhere becomes the same whole segments', async () => {
  const s = await stream(5); const cut = new SegmentCutter(256); const segs: Uint8Array[] = [];
  for (let o = 0; o < s.length;) { const k = Math.min(rand(2000), s.length - o); segs.push(...cut.push(s.subarray(o, o + k))); o += k; }
  expect(segs.length).toBe(Math.floor(s.length / segmentBytes(256)));
  segs.forEach((g, i) => { expect(g.length).toBe(32256); expect(g).toEqual(s.subarray(i * 32256, (i + 1) * 32256)); for (let o = 0; o < g.length; o += 768) expect(isFrameHeader(g, o, 256)).toBe(true); });
  expect(cut.skipped).toBe(0);
});
test('dropping the half-built segment keeps the partial frame, so the next segment starts on a frame', async () => {
  const s = await stream(5); const fb = frameBytes(256); const cut = new SegmentCutter(256);
  expect(cut.push(s.subarray(0, 10 * fb + 100))).toEqual([]);
  cut.dropPartialSegment();
  const segs = cut.push(s.subarray(10 * fb + 100, 52 * fb));
  expect(segs).toHaveLength(1); expect(segs[0]).toEqual(s.subarray(10 * fb, 52 * fb));
});
test('bytes before the first frame header are skipped and counted', async () => {
  const s = await stream(3); const cut = new SegmentCutter(256);
  const segs = cut.push(Uint8Array.from([0, 1, 2, 3, 4, ...s.subarray(0, 32256)]));
  expect(cut.skipped).toBe(5); expect(segs).toHaveLength(1); expect(segs[0]).toEqual(s.subarray(0, 32256));
});
test('the fixture makes one real segment of the test signal at a time', async () => {
  const t = await toneSegments(128); const a = t.next(), b = t.next();
  expect([a.length, b.length]).toEqual([16128, 16128]); expect(a).not.toEqual(b); expect(isFrameHeader(b, 0, 128)).toBe(true);
});
```
- [ ] **Step 2: Run** `npx vitest run tests/unit/stream/encoder.test.ts tests/unit/stream/mp3Frames.test.ts` — Expected: FAIL (modules not found).
- [ ] **Step 3: Implement** the three modules.
- [ ] **Step 4: Run** the tests, then `npm run typecheck` — Expected: PASS.
- [ ] **Step 5: Commit** — the five files; message `Encode MP3 with LAME through one small interface and cut its stream into 1.008 s segments`.

---

### Task 2.3: Segments and the live playlist

**Files:**
- Create: `src/stream/hls.ts`, `tests/unit/stream/hls.test.ts`

**Interfaces:**
- Consumes: `SAMPLE_RATE`, `SEGMENT_SAMPLES`, `SEGMENT_SECONDS` (1.1).
- Produces (`src/stream/hls.ts`; random ids from `globalThis.crypto.getRandomValues`):
  ```ts
  export const PLAYLIST_SEGMENTS = 10; export const KEEP_SEGMENTS = 60; export const TARGET_DURATION = 1;
  export const TICKS_PER_SEGMENT = 90720;                             // 48384 samples at 90 kHz
  /** The 73-byte ID3v2.4 tag HLS requires before packed audio: one PRIV frame, owner com.apple.streaming.transportStreamTimestamp, `ticks` mod 2^33 as 8 big-endian bytes. */
  export function id3Timestamp(ticks: number): Uint8Array;
  /** How a segment's frames are wrapped for serving (R-s20: MPEG-TS would be another writer). */
  export interface SegmentWriter { readonly extension: string; readonly contentType: string; write(mp3: Uint8Array, ticks: number): Uint8Array }
  export const packedMp3: SegmentWriter;                              // extension 'mp3', 'audio/mpeg', id3Timestamp(ticks) then the frames
  export interface HeldSegment { seq: number; bytes: Uint8Array; discontinuity: boolean }
  export class SegmentStore {
    constructor(o?: { streamId?: string; writer?: SegmentWriter });   // streamId: 16 random lowercase hex digits by default
    readonly streamId: string; readonly writer: SegmentWriter;
    add(seg: { epoch: number; gap: boolean; bytes: Uint8Array }): number;  // the seq given (0, 1, 2…); −1 once ended
    end(): void; readonly ended: boolean;
    readonly count: number;                                           // held, at most KEEP_SEGMENTS
    get(seq: number): HeldSegment | undefined;
    playlist(session: string): string;
  }
  ```
  Segment `seq`'s timestamp is `seq × 90720` (one running count across epochs). A segment carries a discontinuity when it is not the store's first and its epoch differs from the previous segment's, or its `gap` is true. The playlist, with LF line ends and a final LF: `#EXTM3U`, `#EXT-X-VERSION:3`, `#EXT-X-TARGETDURATION:1`, `#EXT-X-MEDIA-SEQUENCE:<first listed seq, 0 when empty>`, then `#EXT-X-DISCONTINUITY-SEQUENCE:<n>` only when n > 0 (n = discontinuities on segments before the first listed), then per listed segment an optional `#EXT-X-DISCONTINUITY`, `#EXTINF:1.008,` and `s/<streamId>/<seq>.<extension>?l=<session>`; then `#EXT-X-ENDLIST` once ended.

- [ ] **Step 1: Write the failing test** `tests/unit/stream/hls.test.ts`:
```ts
import { expect, test } from 'vitest';
import { id3Timestamp, KEEP_SEGMENTS, packedMp3, PLAYLIST_SEGMENTS, SegmentStore, TICKS_PER_SEGMENT } from '../../../src/stream/hls';

const OWNER = [...'com.apple.streaming.transportStreamTimestamp'].map((c) => c.charCodeAt(0));
const mp3 = (n: number) => Uint8Array.from([0xff, 0xfb, 0xd4, n]);
const add = (s: SegmentStore, epoch: number, n: number, gap = false) => s.add({ epoch, gap, bytes: mp3(n) });
const head = ['#EXTM3U', '#EXT-X-VERSION:3', '#EXT-X-TARGETDURATION:1'];
const entry = (seq: number) => ['#EXTINF:1.008,', `s/abc/${seq}.mp3?l=S1`];

test('the timestamp tag is 73 bytes: an ID3v2.4 header and one PRIV frame holding 33 bits of 90 kHz', () => {
  expect([...id3Timestamp(90720)]).toEqual([0x49, 0x44, 0x33, 4, 0, 0, 0, 0, 0, 0x3f, 0x50, 0x52, 0x49, 0x56, 0, 0, 0, 0x35, 0, 0, ...OWNER, 0, 0, 0, 0, 0, 0, 0x01, 0x62, 0x60]);
  expect([...id3Timestamp(2 ** 33 - 1).subarray(65)]).toEqual([0, 0, 0, 1, 0xff, 0xff, 0xff, 0xff]);
  expect([...id3Timestamp(2 ** 33 + 5).subarray(65)]).toEqual([0, 0, 0, 0, 0, 0, 0, 5]);
  expect(TICKS_PER_SEGMENT).toBe(90720); expect([PLAYLIST_SEGMENTS, KEEP_SEGMENTS]).toEqual([10, 60]);
});
test('packed MP3 is the timestamp tag, then the frames', () => {
  expect([packedMp3.extension, packedMp3.contentType]).toEqual(['mp3', 'audio/mpeg']);
  expect(packedMp3.write(mp3(9), 181440)).toEqual(Uint8Array.from([...id3Timestamp(181440), ...mp3(9)]));
});
test('segments are numbered from 0, each stamped on one running count', () => {
  const s = new SegmentStore({ streamId: 'abc' });
  expect([add(s, 7, 0), add(s, 7, 1), add(s, 8, 2)]).toEqual([0, 1, 2]);
  expect(s.get(2)).toEqual({ seq: 2, bytes: packedMp3.write(mp3(2), 2 * 90720), discontinuity: true });
  expect(s.get(3)).toBeUndefined(); expect(s.count).toBe(3);
});
test('the playlist lists the last 10, with the session in every address', () => {
  const s = new SegmentStore({ streamId: 'abc' }); for (let i = 0; i < 12; i++) add(s, 7, i);
  expect(s.playlist('S1')).toBe([...head, '#EXT-X-MEDIA-SEQUENCE:2', ...[2, 3, 4, 5, 6, 7, 8, 9, 10, 11].flatMap(entry), ''].join('\n'));
  expect(new SegmentStore({ streamId: 'abc' }).playlist('S1')).toBe([...head, '#EXT-X-MEDIA-SEQUENCE:0', ''].join('\n'));
});
test('a new epoch or a gap starts a discontinuity, and the discontinuity sequence counts tags that scrolled off', () => {
  const s = new SegmentStore({ streamId: 'abc' }); [1, 1, 2, 2, 2].forEach((e, i) => add(s, e, i, i === 3));
  expect(s.playlist('S1')).toBe([...head, '#EXT-X-MEDIA-SEQUENCE:0', ...entry(0), ...entry(1), '#EXT-X-DISCONTINUITY', ...entry(2), '#EXT-X-DISCONTINUITY', ...entry(3), ...entry(4), ''].join('\n'));
  for (let i = 5; i < 12; i++) add(s, 2, i);  // listed: 2..11
  expect(s.playlist('S1').split('\n').slice(3, 6)).toEqual(['#EXT-X-MEDIA-SEQUENCE:2', '#EXT-X-DISCONTINUITY', '#EXTINF:1.008,']);
  add(s, 2, 12);                              // listed: 3..12, the tag on 2 scrolled off
  expect(s.playlist('S1').split('\n').slice(3, 6)).toEqual(['#EXT-X-MEDIA-SEQUENCE:3', '#EXT-X-DISCONTINUITY-SEQUENCE:1', '#EXT-X-DISCONTINUITY']);
  for (let i = 13; i < 15; i++) add(s, 2, i); // listed: 5..14
  expect(s.playlist('S1')).toBe([...head, '#EXT-X-MEDIA-SEQUENCE:5', '#EXT-X-DISCONTINUITY-SEQUENCE:2', ...[5, 6, 7, 8, 9, 10, 11, 12, 13, 14].flatMap(entry), ''].join('\n'));
});
test('it keeps 60 segments and no more', () => {
  const s = new SegmentStore({ streamId: 'abc' }); for (let i = 0; i < 70; i++) add(s, 7, i);
  expect(s.count).toBe(60); expect(s.get(9)).toBeUndefined(); expect(s.get(10)?.seq).toBe(10); expect(s.get(69)?.seq).toBe(69);
});
test('the end goes into the playlist, and nothing is added after it', () => {
  const s = new SegmentStore({ streamId: 'abc' }); add(s, 7, 0); s.end();
  expect(s.ended).toBe(true); expect(s.playlist('S1').endsWith('#EXT-X-ENDLIST\n')).toBe(true);
  expect(add(s, 7, 1)).toBe(-1); expect(s.count).toBe(1);
});
test('a stream id is 16 hex digits and differs each time', () => {
  const a = new SegmentStore(), b = new SegmentStore(); expect(a.streamId).toMatch(/^[0-9a-f]{16}$/); expect(a.streamId).not.toBe(b.streamId);
});
test('after a day and more, timestamps wrap at 2^33 and the store stays at 60 segments', () => {
  const s = new SegmentStore({ streamId: 'abc' }); for (let i = 0; i < 94688; i++) add(s, 7, i & 0xff);
  expect(s.count).toBe(60); expect([...s.get(94687)!.bytes.subarray(65, 73)]).toEqual([0, 0, 0, 0, 0, 0x01, 0x11, 0xa0]); // 94687 × 90720 − 2^33 = 70048
  expect(s.playlist('S1').split('\n')[3]).toBe('#EXT-X-MEDIA-SEQUENCE:94678');
});
```
- [ ] **Step 2: Run** `npx vitest run tests/unit/stream/hls.test.ts` — Expected: FAIL (module not found).
- [ ] **Step 3: Implement** `src/stream/hls.ts`.
- [ ] **Step 4: Run** the test, then `npm run typecheck` — Expected: PASS.
- [ ] **Step 5: Commit** — the two files; message `Keep the stream's segments with their ID3 timestamps and write the live playlist`.

---

### Task 2.4: The Wi-Fi address and the stream's test hooks

**Files:**
- Create: `src/main/stream/lanAddress.ts`, `src/main/stream/hooks.ts`, `tests/unit/main/stream/lanAddress.test.ts`, `tests/unit/main/stream/hooks.test.ts`

**Interfaces:**
- Consumes: nothing new (Node's `os` types).
- Produces (`src/main/stream/lanAddress.ts`):
  ```ts
  /** Adapter names that show an adapter to be virtual. */
  export const VIRTUAL_ADAPTER = /hyper-v|vethernet|\bwsl\b|virtualbox|vbox|vmware|vmnet|docker|\bvpn\b|\btap\b|tap-|\btun\d*\b|wireguard|tailscale|zerotier|hamachi|npcap|loopback|bluetooth/i;
  /** 1 for 192.168/16, 2 for 10/8, 3 for 172.16/12, 0 for anything else (link-local 169.254 included). */
  export function privateRank(address: string): 0 | 1 | 2 | 3;
  /** This PC's private IPv4 on an adapter that is not internal: by rank, then real adapters before virtual ones (VIRTUAL_ADAPTER on the name), then the system's order; null if none. Family 'IPv4' or 4. */
  export function chooseLanAddress(ifaces: NodeJS.Dict<import('node:os').NetworkInterfaceInfo[]>): string | null;
  ```
  The order is: real 192.168, real 10, real 172, then virtual 192.168, virtual 10, virtual 172.
- Produces (`src/main/stream/hooks.ts`, every override only when `env.MINIDJ_TEST === '1'`):
  ```ts
  export const TUNNEL_READY_MS = 30000;
  /** test mode: MINIDJ_TUNNEL_PROGRAM if set; then, on Windows in the installed app, <resourcesPath>/bin/cloudflared.exe; else null. */
  export function tunnelProgram(o: { env: NodeJS.ProcessEnv; resourcesPath: string; packaged: boolean; platform: NodeJS.Platform }): string | null;
  /** test mode: MINIDJ_TUNNEL_READY_MS when it is a whole number 500–30000; else 30000. */
  export function tunnelReadyMs(env: NodeJS.ProcessEnv): number;
  /** test mode: MINIDJ_LAN_ADDRESS when it is a dotted IPv4 address; else chooseLanAddress(os.networkInterfaces()). */
  export function lanAddressNow(env: NodeJS.ProcessEnv, ifaces?: NodeJS.Dict<import('node:os').NetworkInterfaceInfo[]>): string | null;
  ```

- [ ] **Step 1: Write the failing tests**

`tests/unit/main/stream/lanAddress.test.ts`:
```ts
import { expect, test } from 'vitest';
import { chooseLanAddress, privateRank } from '../../../../src/main/stream/lanAddress';
const v4 = (address: string, internal = false) => ({ address, family: 'IPv4' as const, internal, netmask: '255.255.255.0', mac: '00:00:00:00:00:00', cidr: null });
const v6 = (address: string) => ({ address, family: 'IPv6' as const, internal: false, netmask: 'ffff::', mac: '00:00:00:00:00:00', scopeid: 0, cidr: null });

test('private ranks: 192.168 first, then 10, then 172.16 to 172.31', () => {
  expect(['192.168.1.23', '10.0.0.5', '172.16.0.1', '172.31.255.254', '172.32.0.1', '172.15.0.1', '169.254.1.2', '8.8.8.8', '127.0.0.1'].map(privateRank)).toEqual([1, 2, 3, 3, 0, 0, 0, 0, 0]);
});
test('the home network wins over other private addresses, and real adapters over virtual ones', () => {
  expect(chooseLanAddress({ Ethernet: [v4('10.0.0.5')], 'Wi-Fi': [v4('192.168.1.23')] })).toBe('192.168.1.23');
  expect(chooseLanAddress({ 'vEthernet (WSL)': [v4('192.168.80.1')], Ethernet: [v4('10.1.2.3')] })).toBe('10.1.2.3');
  expect(chooseLanAddress({ 'VirtualBox Host-Only Network': [v4('192.168.56.1')], 'Wi-Fi': [v4('172.20.10.4')] })).toBe('172.20.10.4');
  expect(chooseLanAddress({ 'vEthernet (Default Switch)': [v4('172.17.0.1')], 'VMware Network Adapter VMnet8': [v4('192.168.5.1')] })).toBe('192.168.5.1');
});
test('only private IPv4 on adapters that are not internal count; none gives null', () => {
  expect(chooseLanAddress({ lo: [v4('127.0.0.1', true)], eth0: [v6('fe80::1'), v4('169.254.3.4'), v4('8.8.8.8')] })).toBeNull();
  expect(chooseLanAddress({ eth0: [{ ...v4('192.168.0.9'), family: 4 as unknown as 'IPv4' }] })).toBe('192.168.0.9');
  expect(chooseLanAddress({ a: [v4('10.0.0.1')], b: [v4('10.0.0.2')] })).toBe('10.0.0.1');
  expect(chooseLanAddress({})).toBeNull();
});
```

`tests/unit/main/stream/hooks.test.ts`:
```ts
import { expect, test } from 'vitest';
import { lanAddressNow, tunnelProgram, tunnelReadyMs } from '../../../../src/main/stream/hooks';
const test1 = { MINIDJ_TEST: '1' };
test('the tunnel program: the stand-in only in a test run, else the installed app’s own, else none', () => {
  const base = { resourcesPath: 'C:\\MiniDJ\\resources', packaged: true, platform: 'win32' as const };
  expect(tunnelProgram({ ...base, env: { ...test1, MINIDJ_TUNNEL_PROGRAM: '/x/fake.mjs' } })).toBe('/x/fake.mjs');
  expect(tunnelProgram({ ...base, env: { MINIDJ_TUNNEL_PROGRAM: '/x/fake.mjs' } })).toMatch(/resources[\\/]bin[\\/]cloudflared\.exe$/);
  expect(tunnelProgram({ ...base, env: test1 })).toMatch(/resources[\\/]bin[\\/]cloudflared\.exe$/);
  expect(tunnelProgram({ ...base, packaged: false, env: {} })).toBeNull();
  expect(tunnelProgram({ ...base, platform: 'linux', env: {} })).toBeNull();
});
test('the tunnel’s time limit is 30 s, shorter only in a test run', () => {
  expect(tunnelReadyMs({})).toBe(30000); expect(tunnelReadyMs({ MINIDJ_TUNNEL_READY_MS: '2500' })).toBe(30000);
  expect(tunnelReadyMs({ ...test1, MINIDJ_TUNNEL_READY_MS: '2500' })).toBe(2500);
  for (const v of ['0', '499', '30001', 'x', '1.5']) expect(tunnelReadyMs({ ...test1, MINIDJ_TUNNEL_READY_MS: v })).toBe(30000);
});
test('the Wi-Fi address: the stand-in only in a test run, else this PC’s own', () => {
  const ifaces = { 'Wi-Fi': [{ address: '192.168.1.23', family: 'IPv4' as const, internal: false, netmask: '255.255.255.0', mac: '00:00:00:00:00:00', cidr: null }] };
  expect(lanAddressNow({ ...test1, MINIDJ_LAN_ADDRESS: '127.0.0.2' }, ifaces)).toBe('127.0.0.2');
  expect(lanAddressNow({ MINIDJ_LAN_ADDRESS: '127.0.0.2' }, ifaces)).toBe('192.168.1.23');
  expect(lanAddressNow({ ...test1, MINIDJ_LAN_ADDRESS: 'nope' }, ifaces)).toBe('192.168.1.23');
});
```
- [ ] **Step 2: Run** `npx vitest run tests/unit/main/stream/lanAddress.test.ts tests/unit/main/stream/hooks.test.ts` — Expected: FAIL.
- [ ] **Step 3: Implement** both modules (no Electron import).
- [ ] **Step 4: Run** them, then `npm run typecheck` — Expected: PASS.
- [ ] **Step 5: Commit** — the four files; message `Choose this PC's address for the Wi-Fi link, and add the stream's test-mode stand-ins`.

---

### Task 2.5: The tunnel

**Files:**
- Create: `src/main/stream/tunnel.ts`, `src/main/stream/scrub.ts`, `tests/support/fake-cloudflared.mjs`, `tests/unit/main/stream/tunnel.test.ts`, `tests/unit/main/stream/scrub.test.ts`

**Interfaces:**
- Consumes: `LiveProblem` (1.1).
- Produces (`src/main/stream/scrub.ts`):
  ```ts
  /** A cloudflared line fit for the log: every URL → <link>; every location=<value> → location=<place>; every IPv4 (with an optional :port), and every IPv6 that holds '::' or eight groups (bracketed or not, with an optional :port), → <address>; every host name (two or more dot-separated labels ending in 2–24 letters, the last label not one of yml yaml json exe log txt pem md go) → <address>. Applied in that order. */
  export function scrubTunnelLine(line: string): string;
  ```
- Produces (`src/main/stream/tunnel.ts`, Node only):
  ```ts
  export type TunnelProblem = 'tunnel-missing' | 'tunnel-blocked' | 'tunnel-failed' | 'tunnel-timeout';
  export type TunnelStart = { ok: true; url: string; ms: number } | { ok: false; problem: TunnelProblem; detail: string | null };
  export interface TunnelOptions { program: string | null; homeDir: string; pidFile: string; readyMs?: number; env?: NodeJS.ProcessEnv }
  export const TUNNEL_LINES_KEPT = 50;
  /** Emits 'exit' (code: number | null) when a ready tunnel's program ends by itself (never after stop()). */
  export class Tunnel extends EventEmitter {
    constructor(o: TunnelOptions);
    start(localUrl: string): Promise<TunnelStart>;  // a running one is stopped first
    stop(): Promise<void>;                          // kills it, waits for its end (at most 2 s), removes the pid file
    readonly running: boolean;
    readonly lastLines: readonly string[];          // its last 50 lines of output, in memory only
  }
  export function parseTunnelUrl(line: string): string | null;   // first https://<[a-z0-9-]+>.trycloudflare.com followed by whitespace, '|', a quote or the end; never api.trycloudflare.com
  export function isRegisteredLine(line: string): boolean;        // /Registered tunnel connection/
  export function isTunnelProcess(pid: number, programName: string): boolean;  // Windows: `tasklist /FI "PID eq <pid>" /FO CSV /NH` names cloudflared.exe; elsewhere /proc/<pid>/cmdline contains programName
  /** At start: a process named in pidFile that is still running as the tunnel program is ended; the file is removed either way. True when one was ended. */
  export function cleanUpLeftoverTunnel(pidFile: string, programName: string, deps?: { isTunnel?: (pid: number, name: string) => boolean; kill?: (pid: number) => void }): boolean;
  /** For the app's last moment: kills every tunnel program still running, synchronously. */
  export function endTunnelsForExit(): void;
  ```
  `start`: `program` null or not on disk → `{ ok: false, problem: 'tunnel-missing', detail: null }` without spawning. Otherwise empty `homeDir` (remove and make again), then spawn `[...(program ends '.mjs' ? [program] : []), 'tunnel', '--no-autoupdate', '--url', localUrl]` with command `process.execPath` (adding `ELECTRON_RUN_AS_NODE=1`) for a `.mjs`, else `program`; `windowsHide: true`, `stdio: ['ignore', 'pipe', 'pipe']`, not detached; environment = `o.env ?? process.env` without any key matching `/^TUNNEL_/i`, with `HOME` and `USERPROFILE` set to `homeDir`. Write the child's pid to `pidFile`. Read both streams line by line into `lastLines`. Ready once both a link and a registered line were seen → `{ ok: true, url, ms }`. A spawn error `ENOENT` → `tunnel-missing`, any other spawn error → `tunnel-blocked` (detail: the error's code only). The program ending before ready → `tunnel-failed` with `detail` = the last line containing `ERR` or `error=`, scrubbed, else `exit code <n>`. No ready within `readyMs` (default 30000) → killed, `tunnel-timeout` with the same kind of detail or null. After ready, its end without `stop()` → `running` false, pid file removed, `'exit'` emitted. Every child is in a module-level set until it ends (`endTunnelsForExit`).
- Produces (`tests/support/fake-cloudflared.mjs`), a stand-in run as `node fake-cloudflared.mjs tunnel --no-autoupdate --url <u>`, printing to standard error. If `FAKE_CLOUDFLARED_LOG` names a file, every event appends one JSON line: `{ pid, event: 'start', args, home: { HOME, USERPROFILE }, tunnelVars: [names of env keys starting TUNNEL_] }`, `{ pid, event: 'ready', url }`, `{ pid, event: 'died' }`. Modes by `FAKE_CLOUDFLARED`:
  - unset: after 300 ms prints the banner lines below with `https://test-<8 random [a-z0-9]>.trycloudflare.com`, then `<ts> INF Registered tunnel connection connIndex=0 connection=0f6e1a2b-3c4d-4e5f-8a9b-0c1d2e3f4a5b event=0 ip=198.41.200.13 location=ams08 protocol=quic`, logs `ready`, and stays until killed;
  - `silent`: prints nothing and stays;
  - `no-connection`: prints the banner, never the registered line, and stays;
  - `die`: prints `<ts> ERR failed to request quick Tunnel: Post "https://api.trycloudflare.com/tunnel": dial tcp 198.41.192.7:443: i/o timeout location=fra12` and exits 1;
  - `die-later`: as unset, then — only if the log holds no earlier `died` event (or there is no log) — after `FAKE_CLOUDFLARED_DIE_MS` (default 1500) logs `died`, prints `<ts> ERR Connection terminated error="EOF" connIndex=0` and exits 1.
  - In every mode, `FAKE_CLOUDFLARED_LINES=<n>` first prints n lines `<ts> INF line <i>`.
  The banner (each line prefixed `<ISO time> INF `): `Thank you for trying Cloudflare Tunnel. Doing so, without a Cloudflare account, is a quick way to experiment and try it out. However, be aware that these account-less Tunnels have no uptime guarantee, are subject to the Cloudflare Online Services Terms of Use (https://www.cloudflare.com/website-terms/), and Cloudflare reserves the right to investigate your use of Tunnels for violations of such terms. If you intend to use Tunnels in production you should use a pre-created named tunnel by following: https://developers.cloudflare.com/cloudflare-one/connections/connect-apps`, `Requesting new quick Tunnel on trycloudflare.com...`, `+--------------------------------------------------------------------------------------------+`, `|  Your quick Tunnel has been created! Visit it at (it may take some time to be reachable):  |`, `|  https://test-xxxxxxxx.trycloudflare.com                                                   |`, the `+---…---+` line again.

- [ ] **Step 1: Write the failing tests**

`tests/unit/main/stream/scrub.test.ts` — exactly these real-format lines and results:
```ts
import { expect, test } from 'vitest';
import { scrubTunnelLine } from '../../../../src/main/stream/scrub';
test.each([
  ['2026-12-01T10:00:00Z ERR Failed to dial a quic connection error="failed to dial to edge with quic: timeout: no recent network activity" connIndex=0 event=0 ip=198.41.192.167',
   '2026-12-01T10:00:00Z ERR Failed to dial a quic connection error="failed to dial to edge with quic: timeout: no recent network activity" connIndex=0 event=0 ip=<address>'],
  ['2026-12-01T10:00:01Z ERR failed to request quick Tunnel: Post "https://api.trycloudflare.com/tunnel": dial tcp: lookup api.trycloudflare.com on 127.0.0.53:53: server misbehaving',
   '2026-12-01T10:00:01Z ERR failed to request quick Tunnel: Post "<link>": dial tcp: lookup <address> on <address>: server misbehaving'],
  ['2026-12-01T10:00:02Z ERR Unable to establish connection with Cloudflare edge error="DialContext error: dial tcp 198.41.200.193:7844: i/o timeout" connIndex=1 event=0 ip=198.41.200.193',
   '2026-12-01T10:00:02Z ERR Unable to establish connection with Cloudflare edge error="DialContext error: dial tcp <address>: i/o timeout" connIndex=1 event=0 ip=<address>'],
  ['2026-12-01T10:00:03Z INF Registered tunnel connection connIndex=0 connection=8ee2a2b4-7c35-4d8e-9a1f-2b0e3f4c5d6e event=0 ip=198.41.200.13 location=ams08 protocol=quic',
   '2026-12-01T10:00:03Z INF Registered tunnel connection connIndex=0 connection=8ee2a2b4-7c35-4d8e-9a1f-2b0e3f4c5d6e event=0 ip=<address> location=<place> protocol=quic'],
  ['2026-12-01T10:00:04Z ERR Failed to dial a quic connection error="failed to dial to edge with quic: INTERNAL_ERROR" connIndex=0 event=0 ip=2606:4700:a0::1',
   '2026-12-01T10:00:04Z ERR Failed to dial a quic connection error="failed to dial to edge with quic: INTERNAL_ERROR" connIndex=0 event=0 ip=<address>'],
  ['2026-12-01T10:00:05Z ERR Serve tunnel error error="dial tcp [2606:4700:a8::3]:7844: connect: network is unreachable"',
   '2026-12-01T10:00:05Z ERR Serve tunnel error error="dial tcp <address>: connect: network is unreachable"'],
  ['2026-12-01T10:00:06Z ERR Cannot determine default origin certificate path. No file cert.pem in [~/.cloudflared ~/.cloudflare-warp ~/cloudflare-warp /etc/cloudflared /usr/local/etc/cloudflared]',
   '2026-12-01T10:00:06Z ERR Cannot determine default origin certificate path. No file cert.pem in [~/.cloudflared ~/.cloudflare-warp ~/cloudflare-warp /etc/cloudflared /usr/local/etc/cloudflared]'],
  ['2026-12-01T10:00:07Z INF |  https://lucky-fish-ab12.trycloudflare.com                                  |', '2026-12-01T10:00:07Z INF |  <link>                                  |'],
  ['2026-12-01T10:00:08Z ERR error="Unauthorized: Failed to get tunnel"', '2026-12-01T10:00:08Z ERR error="Unauthorized: Failed to get tunnel"'],
])('%s', (line, scrubbed) => expect(scrubTunnelLine(line)).toBe(scrubbed));
```

`tests/unit/main/stream/tunnel.test.ts` — with the real fake as a child process (Node runs `.mjs` the same way), a temporary folder per test for `homeDir`, `pidFile` and `FAKE_CLOUDFLARED_LOG`, `env: { ...process.env, FAKE_CLOUDFLARED: <mode>, FAKE_CLOUDFLARED_LOG: <file>, TUNNEL_TOKEN: 'x' }`, and `afterEach` stopping every tunnel. Tests and their assertions:
  - `parseTunnelUrl`: the banner line `INF |  https://test-ab12cd34.trycloudflare.com    |` → `https://test-ab12cd34.trycloudflare.com`; `Post "https://api.trycloudflare.com/tunnel"` → null; `https://API.trycloudflare.com ` → null; `http://x.trycloudflare.com` → null; `https://x.trycloudflare.com.evil.example ` → null; the first banner line (cloudflare.com links) → null. `isRegisteredLine` true for the fake's registered line, false for the banner.
  - "a tunnel is ready with its link once a connection is registered, and runs with a home of its own and no TUNNEL_ variables": `start('http://127.0.0.1:1234')` → `{ ok: true, url: /^https:\/\/test-[a-z0-9]{8}\.trycloudflare\.com$/, ms < 3000 }`; the log's start event has `args` `['tunnel', '--no-autoupdate', '--url', 'http://127.0.0.1:1234']`, `home.HOME === home.USERPROFILE === homeDir`, `tunnelVars` `[]`; a file put in `homeDir` before the start is gone; `readFileSync(pidFile)` is the fake's pid; `running` true; `lastLines` holds the registered line.
  - "silent: ended at the time limit": `readyMs: 1000`, mode `silent` → `{ ok: false, problem: 'tunnel-timeout' }` within 3000 ms; the fake's pid not running within 3000 ms; pid file gone.
  - "no-connection: ended at the time limit" — the same with mode `no-connection`.
  - "die: failed, with the scrubbed error line": → `{ ok: false, problem: 'tunnel-failed', detail: <string containing '<link>', '<address>' and 'location=<place>', and not containing '198.41.' or 'https:' or 'fra12'> }`.
  - "missing": `program` a path that does not exist → `tunnel-missing`, detail null; `program: null` → the same.
  - "blocked": `program` a file that exists without execute permission (write `#!/bin/sh` to a `.bin` file, mode 0o644; on Linux spawn gives `EACCES`) → `tunnel-blocked`, detail `'EACCES'`. Skipped on Windows.
  - "a ready tunnel whose program ends by itself says so once": mode `die-later` with `FAKE_CLOUDFLARED_DIE_MS: '500'` → ready; within 3000 ms one `'exit'` with code 1; `running` false; pid file gone. A second start with the same log → ready, and still running 1500 ms later.
  - "stop ends it, says nothing, and removes the pid file": after ready, `await stop()` → the pid not running (checked for up to 3000 ms), no `'exit'` event, pid file gone, `running` false.
  - "only the last 50 lines are kept": mode unset with `FAKE_CLOUDFLARED_LINES: '80'` → `lastLines.length === 50` and `lastLines.at(-1)` is the registered line.
  - "endTunnelsForExit kills every tunnel still running": two `Tunnel`s ready → `endTunnelsForExit()` → both pids end within 3000 ms.
  - "a leftover from an earlier run is ended at start; anything else named in the file is left alone": spawn the fake directly (`spawn(process.execPath, [fake, 'tunnel'])`, mode unset), write its pid to a pid file → `cleanUpLeftoverTunnel(pidFile, 'fake-cloudflared.mjs')` → true, the pid ends within 3000 ms, file gone; a `node -e "setInterval(() => {}, 1000)"` child's pid in the file → false, still running (kill it after), file gone; a pid file naming a pid that is not running → false, file gone; no file → false.
- [ ] **Step 2: Run** `npx vitest run tests/unit/main/stream/scrub.test.ts tests/unit/main/stream/tunnel.test.ts` — Expected: FAIL.
- [ ] **Step 3: Implement** the fake, `scrub.ts` and `tunnel.ts`.
- [ ] **Step 4: Run** them (twice, to see no leftover process: `pgrep -f fake-cloudflared` prints nothing afterwards), then `npm run typecheck` — Expected: PASS.
- [ ] **Step 5: Commit** — the five files; message `Run cloudflared as a quick tunnel with a home of its own, read its link, scrub its errors, and end a leftover one`.

---

### Task 2.6: Fetching cloudflared, and what the installer carries

**Files:**
- Create: `scripts/pinned-file.mjs`, `scripts/pinned-file.d.mts`, `resources/licenses/THIRD-PARTY-NOTICES.txt`, `resources/licenses/LAME-COPYING.txt`, `tests/unit/scripts/pinnedFile.test.ts`, `tests/unit/resources/packaging.test.ts`
- Modify: `scripts/fetch-vendor.mjs`, `vendor/vendor.lock.json`, `electron-builder.yml`, `.github/workflows/windows.yml` (the `on.push.paths` list and the `installer` job only)

**Interfaces:**
- Consumes: the two packages in `node_modules` (1.1), for their licence files.
- Produces (`scripts/pinned-file.mjs`, Node built-ins only, with `scripts/pinned-file.d.mts` declaring it for TypeScript):
  ```js
  /** Downloads entry.url into <vendorDir>/<entry.to> only if its SHA-256 is exactly entry.sha256 (64 lowercase hex digits).
      No pin, a wrong pin, an HTTP error, or a `to` outside vendorDir: throws an Error saying which, and writes nothing.
      The file is written beside its place and renamed into it. Resolves with { name, url, sha256, path }. */
  export async function fetchPinned(entry, vendorDir, fetchFn = fetch);
  ```
- Produces (`vendor/vendor.lock.json`): a `files` array beside `vbcable`:
  ```json
  "files": [
    { "name": "cloudflared", "url": "https://github.com/cloudflare/cloudflared/releases/download/2026.11.2/cloudflared-windows-amd64.exe", "sha256": "555b46c85582461d189cac30d14ad05480d612613801be9f110b8ce08c5b2113", "to": "bin/cloudflared.exe" },
    { "name": "cloudflared-licence", "url": "https://raw.githubusercontent.com/cloudflare/cloudflared/2026.11.2/LICENSE", "sha256": "58d1e17ffe5109a7ae296caafcadfdbe6a7d176f0bc4ab01e12a689b0499d8bd", "to": "bin/cloudflared-LICENSE.txt" }
  ]
  ```
- Produces (`scripts/fetch-vendor.mjs`): after the VB-CABLE package, `fetchPinned` for each `files` entry into `vendor/`; a refusal exits 1 with the reason (`--allow-unpinned` never applies to them); each success prints one JSON line `{"name":…,"url":…,"sha256":…}`. The header comment says so.
- Produces (`electron-builder.yml`): under `extraResources`, each with a comment: `vendor/bin/cloudflared.exe` → `bin/cloudflared.exe`; `vendor/bin/cloudflared-LICENSE.txt` → `bin/cloudflared-LICENSE.txt`; `resources/licenses` → `licenses`; `node_modules/hls.js/LICENSE` → `licenses/hls.js-LICENSE.txt`; `node_modules/wasm-media-encoders/LICENSE` → `licenses/wasm-media-encoders-LICENSE.txt`. And `asarUnpack: ['out/renderer/assets/*.wasm']` (the LAME `.wasm` outside the archive, replaceable, R-p14).
- Produces (`resources/licenses/LAME-COPYING.txt`): the GNU Library General Public License version 2 text, byte for byte from `https://raw.githubusercontent.com/spdx/license-list-data/main/text/LGPL-2.0-only.txt` (starts `GNU LIBRARY GENERAL PUBLIC LICENSE`, then `Version 2, June 1991`; R-p28).
- Produces (`resources/licenses/THIRD-PARTY-NOTICES.txt`), plain words, naming for each: what it is, its version, its licence and where its source is — `cloudflared 2026.11.2` (Apache-2.0, https://github.com/cloudflare/cloudflared, licence in `bin/cloudflared-LICENSE.txt`); `LAME 3.100` (GNU LGPL version 2 or later, https://lame.sourceforge.io/, licence in `LAME-COPYING.txt`), as compiled to WebAssembly by `wasm-media-encoders 0.7.0` (MIT, https://github.com/arseneyr/wasm-media-encoders); that the LAME `.wasm` sits as its own file under `resources/app.asar.unpacked/out/renderer/assets/` and can be replaced by a build of LAME's source; `hls.js 1.7.4` (Apache-2.0, https://github.com/video-dev/hls.js), part of the listener page.
- Produces (`.github/workflows/windows.yml`): `'vite.listen.config.ts'` added to `on.push.paths` (what the installer is built from); in the `installer` job the fetch step's name becomes `Fetch the VB-CABLE package and cloudflared`; the size check's floor rises from 80 MB to **95 MB** (its comment says the installer also carries `cloudflared`); a new step right after `Build the installer`:
  ```yaml
      # The installed app must carry cloudflared as pinned, its licence, the notices, and the LAME .wasm outside the archive.
      - name: Check what the installer carries for streaming
        timeout-minutes: 1
        shell: pwsh
        run: |
          $lock = Get-Content vendor/vendor.lock.json -Raw | ConvertFrom-Json
          $pin = ($lock.files | Where-Object { $_.name -eq 'cloudflared' }).sha256
          $exe = 'dist/win-unpacked/resources/bin/cloudflared.exe'
          if (-not (Test-Path -LiteralPath $exe)) { Write-Host "::error::$exe is missing"; exit 1 }
          $hash = (Get-FileHash -Algorithm SHA256 -LiteralPath $exe).Hash.ToLower()
          if ($hash -ne $pin) { Write-Host "::error::$exe has SHA-256 $hash, not the pinned $pin"; exit 1 }
          $need = @('dist/win-unpacked/resources/bin/cloudflared-LICENSE.txt', 'dist/win-unpacked/resources/licenses/THIRD-PARTY-NOTICES.txt', 'dist/win-unpacked/resources/licenses/LAME-COPYING.txt', 'dist/win-unpacked/resources/licenses/hls.js-LICENSE.txt', 'dist/win-unpacked/resources/licenses/wasm-media-encoders-LICENSE.txt')
          $missing = $need | Where-Object { -not (Test-Path -LiteralPath $_) }
          if ($missing) { Write-Host "::error::missing: $($missing -join ', ')"; exit 1 }
          $wasm = @(Get-ChildItem -Path 'dist/win-unpacked/resources/app.asar.unpacked/out/renderer/assets' -Filter '*.wasm' -File -ErrorAction SilentlyContinue)
          if ($wasm.Count -lt 1) { Write-Host '::error::no .wasm under app.asar.unpacked/out/renderer/assets'; exit 1 }
          Write-Host "cloudflared $hash, licences and $($wasm.Count) .wasm present"
  ```

- [ ] **Step 1: Write the failing tests**

`tests/unit/scripts/pinnedFile.test.ts`:
```ts
import { createHash } from 'node:crypto';
import { existsSync, mkdtempSync, readFileSync, readdirSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { expect, test } from 'vitest';
import { fetchPinned } from '../../../scripts/pinned-file.mjs';

const body = Buffer.from('cloudflared stand-in');
const sha = createHash('sha256').update(body).digest('hex');
const ok = async () => new Response(body, { status: 200 });
const dir = () => mkdtempSync(join(tmpdir(), 'minidj-pinned-'));

test('a file whose SHA-256 is the pinned one is written in place', async () => {
  const d = dir(); const r = await fetchPinned({ name: 'x', url: 'https://example.invalid/x', sha256: sha, to: 'bin/x.exe' }, d, ok);
  expect(r).toEqual({ name: 'x', url: 'https://example.invalid/x', sha256: sha, path: join(d, 'bin', 'x.exe') });
  expect(readFileSync(join(d, 'bin', 'x.exe'))).toEqual(body);
});
test('a wrong pin, no pin, an HTTP error or a place outside the folder is refused, and nothing is written', async () => {
  const d = dir();
  await expect(fetchPinned({ name: 'x', url: 'u', sha256: '0'.repeat(64), to: 'bin/x.exe' }, d, ok)).rejects.toThrow(/does not match/);
  await expect(fetchPinned({ name: 'x', url: 'u', to: 'bin/x.exe' }, d, ok)).rejects.toThrow(/not pinned/);
  await expect(fetchPinned({ name: 'x', url: 'u', sha256: 'ABC', to: 'bin/x.exe' }, d, ok)).rejects.toThrow(/not pinned/);
  await expect(fetchPinned({ name: 'x', url: 'u', sha256: sha, to: 'bin/x.exe' }, d, async () => new Response('', { status: 404 }))).rejects.toThrow(/HTTP 404/);
  await expect(fetchPinned({ name: 'x', url: 'u', sha256: sha, to: '../x.exe' }, d, ok)).rejects.toThrow(/outside/);
  expect(existsSync(join(d, 'bin')) ? readdirSync(join(d, 'bin')) : []).toEqual([]);
});
test('cloudflared 2026.11.2 and its licence are pinned to Cloudflare’s published checksums', () => {
  const lock = JSON.parse(readFileSync(new URL('../../../vendor/vendor.lock.json', import.meta.url), 'utf8')) as { files: { name: string; url: string; sha256: string; to: string }[] };
  expect(lock.files).toEqual([
    { name: 'cloudflared', url: 'https://github.com/cloudflare/cloudflared/releases/download/2026.11.2/cloudflared-windows-amd64.exe', sha256: '555b46c85582461d189cac30d14ad05480d612613801be9f110b8ce08c5b2113', to: 'bin/cloudflared.exe' },
    { name: 'cloudflared-licence', url: 'https://raw.githubusercontent.com/cloudflare/cloudflared/2026.11.2/LICENSE', sha256: '58d1e17ffe5109a7ae296caafcadfdbe6a7d176f0bc4ab01e12a689b0499d8bd', to: 'bin/cloudflared-LICENSE.txt' },
  ]);
});
```

`tests/unit/resources/packaging.test.ts`:
```ts
import { readFileSync } from 'node:fs';
import { expect, test } from 'vitest';
const read = (p: string) => readFileSync(new URL(`../../../${p}`, import.meta.url), 'utf8');

test('the installer carries cloudflared, the licences and the notices, and keeps the LAME .wasm outside the archive', () => {
  const yml = read('electron-builder.yml').replace(/\r\n/g, '\n');
  for (const [from, to] of [['vendor/bin/cloudflared.exe', 'bin/cloudflared.exe'], ['vendor/bin/cloudflared-LICENSE.txt', 'bin/cloudflared-LICENSE.txt'], ['resources/licenses', 'licenses'],
    ['node_modules/hls.js/LICENSE', 'licenses/hls.js-LICENSE.txt'], ['node_modules/wasm-media-encoders/LICENSE', 'licenses/wasm-media-encoders-LICENSE.txt']]) {
    expect(yml).toMatch(new RegExp(`- from: ${from.replace(/[.]/g, '\\.')}\\n\\s+to: ${to.replace(/[.]/g, '\\.')}\\n`));
  }
  expect(yml).toMatch(/asarUnpack:\n\s+- out\/renderer\/assets\/\*\.wasm\n/);
});
test('the notices name each piece with its version, licence and source', () => {
  const n = read('resources/licenses/THIRD-PARTY-NOTICES.txt');
  for (const s of ['cloudflared 2026.11.2', 'Apache-2.0', 'LAME 3.100', 'LGPL', 'https://lame.sourceforge.io/', 'wasm-media-encoders 0.7.0', 'https://github.com/arseneyr/wasm-media-encoders', 'hls.js 1.7.4', 'https://github.com/video-dev/hls.js', 'https://github.com/cloudflare/cloudflared']) expect(n).toContain(s);
  expect(read('resources/licenses/LAME-COPYING.txt').startsWith('GNU LIBRARY GENERAL PUBLIC LICENSE\n\nVersion 2, June 1991')).toBe(true);
});
test('both new packages are pinned exactly', () => {
  const p = JSON.parse(read('package.json')) as { devDependencies: Record<string, string> };
  expect([p.devDependencies['hls.js'], p.devDependencies['wasm-media-encoders']]).toEqual(['1.7.4', '0.7.0']);
});
```
- [ ] **Step 2: Run** `npx vitest run tests/unit/scripts/pinnedFile.test.ts tests/unit/resources/packaging.test.ts` — Expected: FAIL.
- [ ] **Step 3: Implement** everything in the Interfaces block. Fetch the LGPL text with Node's `fetch` from the SPDX URL above (it is reachable from the build environment; GitHub's release downloads are not, so `node scripts/fetch-vendor.mjs` itself is proven only on the Windows runner).
- [ ] **Step 4: Run** the tests, then `npm run typecheck` and `node -e "JSON.parse(require('fs').readFileSync('vendor/vendor.lock.json','utf8'))"` — Expected: PASS.
- [ ] **Step 5: Commit** — every file above; message `Fetch cloudflared 2026.11.2 against its published checksum and ship it with the licences and notices`.

---

### Task 2.7: The LIVE mark, the tray and the HUD's menu

**Files:**
- Modify: `src/renderer/hud/Hud.tsx`, `src/renderer/hud/format.ts`, `src/renderer/hud/hud.css`, `src/main/tray.ts`, `src/main/windows/hudWindow.ts`, `tests/unit/main/tray.test.ts`, `tests/unit/main/hudMenu.test.ts`
- Create: `tests/unit/renderer/liveMark.test.ts`, `tests/app/liveMark.spec.ts`

**Interfaces:**
- Consumes: `LiveState`, `LIVE_OFF` (1.1); `AppState.live` (1.1); the commands `goLive`, `stopLive`, `copyLiveLink`, `showLivePanel` (1.1).
- Produces (`format.ts`):
  ```ts
  export interface LiveMark { light: 'hot' | 'amber' | 'red'; text: string; colour: string }
  /** starting → amber, GOING LIVE, var(--legend); live without a problem → hot, LIVE n, var(--hot); live with any problem → amber, LIVE n, var(--amber); failed → red, NO LINK, var(--red); off or absent → null. */
  export function liveMark(live: LiveState | null | undefined): LiveMark | null;
  ```
- Produces (`Hud.tsx`): a `LiveMarkView` — a `<button type="button" className="el live-mark" data-testid="live-mark">` holding `<i className="live-light <light>" data-testid="live-mark-light" />` and `<span data-testid="live-mark-text">` (11 px, weight 600, letter spacing 0.08em, `colour`); `onPointerDown` stops propagation (no drag), `onClick` sends `{ cmd: 'showLivePanel' }`. Large view: in the footer at `left: 19`, centred on y 284, replacing the input's name whenever `liveMark` is not null. Compact view: right edge at x 228 (`right: 12`), centred on y 142, left out while the status reads `ENGINE_STOPPED_TEXT`. The footer's right text gets `testId="footer-hint"`. Nothing else in the HUD moves.
- Produces (`hud.css`): `.hud .live-mark` (flex row, gap 5 px, no border, no background, padding 0, cursor pointer, translateY(−50%)), `.hud .live-light` (6 × 6, radius 1.5 px), `.hot` (`--hot` with `box-shadow: 0 0 6px var(--hot)`), `.amber` (`--amber`), `.red` (`--red`). Tokens only.
- Produces (`tray.ts`): `buildTrayMenu` gains the group, right after `Keypad keys` and a separator: `Go Live` (status off or failed; `{ cmd: 'goLive' }`) or `Stop the stream` (starting or live; `{ cmd: 'stopLive' }`); `Copy the link` while `url` or `lanUrl` is set (`{ cmd: 'copyLiveLink' }`); `Go Live panel…` (`{ cmd: 'showLivePanel' }`); then a separator before `Show keybinds` (R-p24). `trayToolTip` adds ` · LIVE <n>` while the status is live.
- Produces (`hudWindow.ts`): `hudMenuTemplate(s, displays, send, routing?, live?: LiveState)` puts the same group (same labels and commands) after the routing items' separator, then a separator, then `Show keybinds`; `live` absent reads as off. `popupMenu` passes `this.bus.appState.live`.

- [ ] **Step 1: Write the failing tests**

`tests/unit/renderer/liveMark.test.ts`:
```ts
import { expect, test } from 'vitest';
import { liveMark } from '../../../src/renderer/hud/format';
import { LIVE_OFF, type LiveState } from '../../../src/shared/stream';
const live = (o: Partial<LiveState>): LiveState => ({ ...LIVE_OFF, ...o });
test('the LIVE mark for each live state', () => {
  expect([liveMark(undefined), liveMark(null), liveMark(LIVE_OFF)]).toEqual([null, null, null]);
  expect(liveMark(live({ status: 'starting' }))).toEqual({ light: 'amber', text: 'GOING LIVE', colour: 'var(--legend)' });
  expect(liveMark(live({ status: 'live', url: 'https://a.trycloudflare.com', listeners: 3 }))).toEqual({ light: 'hot', text: 'LIVE 3', colour: 'var(--hot)' });
  for (const problem of ['no-sound', 'link-changed', 'link-dropped', 'no-network', 'tunnel-failed'] as const) expect(liveMark(live({ status: 'live', listeners: 0, problem }))).toEqual({ light: 'amber', text: 'LIVE 0', colour: 'var(--amber)' });
  expect(liveMark(live({ status: 'failed', problem: 'tunnel-timeout' }))).toEqual({ light: 'red', text: 'NO LINK', colour: 'var(--red)' });
});
```

`tests/unit/main/tray.test.ts`: change the first test's expected labels to `['Hide HUD', 'Keypad keys', '', 'Go Live', 'Go Live panel…', '', 'Show keybinds', '', 'Quit MiniDJ']` (with `m[8]!.command` the quit), and add:
```ts
const withLive = (live: AppState['live']): AppState => ({ ...state(true), live });
test('the Go Live group follows the live state', () => {
  const labels = (s: AppState) => buildTrayMenu(s, true).map((i) => i.label);
  expect(labels(withLive({ status: 'live', url: 'https://a.trycloudflare.com', lanUrl: null, listeners: 1, problem: null }))).toEqual(['Hide HUD', 'Keypad keys', '', 'Stop the stream', 'Copy the link', 'Go Live panel…', '', 'Show keybinds', '', 'Quit MiniDJ']);
  expect(labels(withLive({ status: 'starting', url: null, lanUrl: null, listeners: 0, problem: null }))).toEqual(['Hide HUD', 'Keypad keys', '', 'Stop the stream', 'Go Live panel…', '', 'Show keybinds', '', 'Quit MiniDJ']);
  expect(labels(withLive({ status: 'live', url: null, lanUrl: 'http://192.168.1.23:47474/', listeners: 0, problem: null }))).toContain('Copy the link');
  expect(labels(withLive({ status: 'failed', url: null, lanUrl: null, listeners: 0, problem: 'tunnel-timeout' }))[3]).toBe('Go Live');
  const cmds = buildTrayMenu(withLive({ status: 'live', url: 'https://a.trycloudflare.com', lanUrl: null, listeners: 1, problem: null }), true).slice(3, 6).map((i) => i.command);
  expect(cmds).toEqual([{ cmd: 'stopLive' }, { cmd: 'copyLiveLink' }, { cmd: 'showLivePanel' }]);
  expect(buildTrayMenu(state(true), true)[3]!.command).toEqual({ cmd: 'goLive' });
});
test('the tooltip says LIVE and the count while live, and stays under 128 characters', () => {
  const on = (n: number): AppState => ({ ...playing(), live: { status: 'live', url: 'https://a.trycloudflare.com', lanUrl: null, listeners: n, problem: null } });
  expect(trayToolTip(on(3))).toBe('MiniDJ · PLAYING · LIVE 3');
  expect(trayToolTip({ ...playing(), live: { status: 'starting', url: null, lanUrl: null, listeners: 0, problem: null } })).toBe('MiniDJ · PLAYING');
  expect(trayToolTip({ ...on(100), engineStopped: true }).length).toBeLessThan(128);
});
```

`tests/unit/main/hudMenu.test.ts`: the expected order of non-separator labels becomes `['Keypad keys', 'Macro keys: Ctrl + keypad', 'Compact view', 'Large view', 'Anchor bottom left', 'Anchor bottom right', 'Monitor', 'Opacity', 'Go Live', 'Go Live panel…', 'Show keybinds', 'Hide to tray', 'Quit MiniDJ']`; adjust any index-based assertion accordingly; add a test that with `live` set to a live state with a link the group reads `Stop the stream`, `Copy the link`, `Go Live panel…` and clicking each sends `stopLive`, `copyLiveLink`, `showLivePanel`.

`tests/app/liveMark.spec.ts` (states sent to the HUD as `hud.spec.ts` does: stop the engine's states reaching the bus, wait out the stale notice, then `webContents.send("ui:state", s)`):
  - "the LIVE mark shows each live state in both views, in the look's colours": for starting / live 3 / live 0 with `no-sound` / failed `tunnel-timeout`, in the large view: `live-mark-text` reads `GOING LIVE`, `LIVE 3`, `LIVE 0`, `NO LINK`; its colour is `rgb(163, 154, 139)`, `rgb(255, 90, 31)`, `rgb(255, 176, 32)`, `rgb(255, 77, 94)`; the light's background `rgb(255, 176, 32)`, `rgb(255, 90, 31)` (with a box-shadow other than `none`), `rgb(255, 176, 32)`, `rgb(255, 77, 94)`; the input's name is not shown while a mark is; with `LIVE_OFF` no `live-mark` and the input's name is back. In the compact view (240 × 154) the same texts, and the mark's right edge ≤ 228.5. Screenshots `test-results/hud-live-<state>-<view>.png`.
  - "a click on the mark opens the panel and does not drag the HUD": commands recorded in the main process (`__minidj.bus.on("command", …)`); a `click()` on `live-mark` records `{ cmd: 'showLivePanel' }`; `mouse.down()` on the mark, `mouse.move(+40, +0)`, `mouse.up()` leaves the HUD window's position unchanged.
  - "every status text fits beside every mark in the compact view, and the mark beside the footer in the large view": the states for each compact status — `PLAYING` (engine flowing, input ok), `STARTING` (engine null), `MUTED` (`music.muted`), `CLUTCH` (`music.clutched`), `NO SOUND` (input silent), `NO INPUT` (input missing), and the routing problems `not-following`, `no-cable`, `no-speakers`, `mic-blocked`, `no-guard`, `not-set-up`, `helper-blocked` — each with each of the marks `GOING LIVE`, `LIVE 100`, `NO LINK`: `status-text` right edge ≤ `live-mark` left edge − 4. With `engineStopped: true` and a live mark there is no `live-mark` in the compact view. In the large view, with each mark, `live-mark` right edge ≤ `footer-hint` left edge − 4.
- [ ] **Step 2: Run** `npx vitest run tests/unit/renderer/liveMark.test.ts tests/unit/main/tray.test.ts tests/unit/main/hudMenu.test.ts` and `npm run build && xvfb-run -a npx playwright test tests/app/liveMark.spec.ts` — Expected: FAIL.
- [ ] **Step 3: Implement** the Interfaces block.
- [ ] **Step 4: Run** the same, plus `xvfb-run -a npx playwright test tests/app/hud.spec.ts` (the HUD unchanged otherwise) and `npm run typecheck` — Expected: PASS.
- [ ] **Step 5: Commit** — every file above; message `Show LIVE and the listener count on the HUD, and put Go Live in the tray and the HUD's menu`.

---

### Task 2.8: The Go Live panel

**Files:**
- Create: `src/main/windows/liveWindow.ts`, `src/renderer/live/Panel.tsx`, `src/renderer/live/live.css`, `src/renderer/live/words.ts`, `tests/unit/renderer/liveWords.test.ts`, `tests/app/livePanel.spec.ts`
- Modify: `src/renderer/live/index.html`, `src/renderer/live/main.tsx`, `src/main/index.ts` (one block)

**Interfaces:**
- Consumes: `UiBridge` (`window.minidj`: `onState`, `command`); `AppState.live`, `AppState.stream`, `LIVE_FAULTS`, `uploadMbps`, `DEFAULT_STREAM` (1.1); the commands of 1.1; `UiLink`, `QuitState` (existing).
- Produces (`src/renderer/live/words.ts`, pure):
  ```ts
  export const PROBLEM_WORDS: Record<LiveProblem, string>;   // exactly the design 6.7 table:
  // tunnel-missing 'The program that makes the link is missing. Reinstalling MiniDJ puts it back (some antivirus programs remove it).'
  // tunnel-blocked 'Windows would not start the program that makes the link. An antivirus program may be blocking it.'
  // tunnel-failed 'Cloudflare could not make a link. Check the internet connection, then try again.'
  // tunnel-timeout 'Cloudflare did not answer within 30 seconds. Check the internet connection, then try again.'
  // link-dropped 'The link stopped working. Making a new one…'   link-changed 'The link has changed. Send your friends the new one.'
  // no-sound 'No sound is reaching the stream.'   no-network 'No home network found for a Wi-Fi link.'
  export function panelStatus(live: LiveState): { text: string; tone: 'ivory' | 'amber' | 'red' };
  // off → 'Press Go Live to make a link for your friends.' ivory; starting → 'Making the link…' ivory;
  // live, no problem, a public link → 'Live. Send your friends the link.' ivory; live, no problem, Wi-Fi only → 'Live on this Wi-Fi. Send your friends the Wi-Fi link.' ivory;
  // live with a problem → its words, red for a fault, else amber; failed → its problem's words, red.
  export function countLine(listeners: number, cap: number): string;   // '3 OF 25 LISTENING'
  export function uploadLine(kbps: number, cap: number): string;       // 'A full room uses about 7.0 Mbit/s of upload.'
  export const FIREWALL_LINE = 'If Windows asks, allow MiniDJ on private networks.';
  ```
- Produces (`src/main/windows/liveWindow.ts`):
  ```ts
  export const LIVE_PANEL_SIZE = { width: 360, height: 440 } as const;
  /** The Go Live panel: one window at a time, made on show() and destroyed on close; closing it does nothing to the stream. */
  export class LiveWindow {
    constructor(link: UiLink, quit: QuitState);
    show(): void;          // opens it, or brings the open one forward (show + focus)
    readonly isOpen: boolean;
    close(): void;
  }
  ```
  Window options: the size above, `frame: false`, `transparent: true`, `backgroundColor: '#00000000'`, `resizable: false`, `maximizable: false`, `fullscreenable: false`, `skipTaskbar: false`, `alwaysOnTop: false`, `focusable: true`, `center: true`, `show: false` (shown and focused on `ready-to-show`), `title: 'MiniDJ Go Live'`, the UI preload as in `uiWindowOptions`; `quit.watchWindow(win)`; `link.attach(win.webContents, { owner: win })`; loads `app://minidj/live/index.html`.
- Produces (`index.ts`), one commented block right after `createTray(…)`: `const livePanel = new LiveWindow(link, quit);` and `bus.on('command', (c: AppCommand) => { if (c.cmd === 'showLivePanel') livePanel.show(); });`.
- Produces (the page): the layout and tokens of design 6.9; the header band is `-webkit-app-region: drag` (its × button `no-drag`); Escape or × calls `window.close()`. The page does not forward keys (R-p18). Test ids: `live-root`, `live-light`, `live-status`, `live-link`, `live-copy`, `live-lan-row`, `live-lan-link`, `live-lan-copy`, `live-count`, `live-dj`, `live-kbps-128`, `live-kbps-192`, `live-kbps-256`, `live-kbps-320`, `live-room-minus`, `live-room`, `live-room-plus`, `live-upload`, `live-wifi`, `live-firewall`, `live-go`, `live-retry`, `live-wifi-instead`, `live-close`. Rows: the LINK row shows `url` (read-only field, empty while none, COPY disabled); the WI-FI LINK row only while `lanUrl` is set; `live-firewall` only while the Wi-Fi switch is on. Controls: COPY → `copyLiveLink { which: 'public' }`, Wi-Fi COPY → `{ which: 'lan' }`, each reading `COPIED` for 1.5 s; a quality → `setStream { stream: { kbps } }`; − / + → `setStream { stream: { cap: cap ∓ 1 } }`, disabled at 1 / 100; the Wi-Fi switch → `setStream { stream: { lan: !lan } }`; DJ NAME (`maxLength` 40) on Enter or blur → `setStream { stream: { dj } }` when the trimmed text is not empty and differs, else it goes back to the saved name; `live-go` reads GO LIVE (→ `goLive`) while off or failed, STOP (→ `stopLive`) while starting or live; while failed, TRY AGAIN (→ `goLive`) and SHARE ON THIS WI-FI INSTEAD (→ `setStream { stream: { lan: true } }` then `goLive { wifiOnly: true }`, R-p2).

- [ ] **Step 1: Write the failing tests**

`tests/unit/renderer/liveWords.test.ts`:
```ts
import { expect, test } from 'vitest';
import { countLine, panelStatus, PROBLEM_WORDS, uploadLine } from '../../../src/renderer/live/words';
import { LIVE_OFF, type LiveState } from '../../../src/shared/stream';
const live = (o: Partial<LiveState>): LiveState => ({ ...LIVE_OFF, ...o });
test('the panel says what is happening, in plain words', () => {
  expect(panelStatus(LIVE_OFF)).toEqual({ text: 'Press Go Live to make a link for your friends.', tone: 'ivory' });
  expect(panelStatus(live({ status: 'starting' }))).toEqual({ text: 'Making the link…', tone: 'ivory' });
  expect(panelStatus(live({ status: 'live', url: 'https://a.trycloudflare.com' }))).toEqual({ text: 'Live. Send your friends the link.', tone: 'ivory' });
  expect(panelStatus(live({ status: 'live', lanUrl: 'http://192.168.1.23:47474/' }))).toEqual({ text: 'Live on this Wi-Fi. Send your friends the Wi-Fi link.', tone: 'ivory' });
  expect(panelStatus(live({ status: 'live', url: 'https://a.trycloudflare.com', problem: 'link-changed' }))).toEqual({ text: 'The link has changed. Send your friends the new one.', tone: 'amber' });
  expect(panelStatus(live({ status: 'live', lanUrl: 'http://192.168.1.23:47474/', problem: 'tunnel-failed' }))).toEqual({ text: PROBLEM_WORDS['tunnel-failed'], tone: 'red' });
  expect(panelStatus(live({ status: 'failed', problem: 'tunnel-timeout' }))).toEqual({ text: 'Cloudflare did not answer within 30 seconds. Check the internet connection, then try again.', tone: 'red' });
});
test('the count and the upload lines', () => {
  expect(countLine(3, 25)).toBe('3 OF 25 LISTENING');
  expect(uploadLine(256, 25)).toBe('A full room uses about 7.0 Mbit/s of upload.');
  expect(uploadLine(320, 100)).toBe('A full room uses about 35.2 Mbit/s of upload.');
});
```

`tests/app/livePanel.spec.ts` (commands recorded in the main process with `__minidj.bus.on("command", …)`; states sent to the panel's `webContents` as the HUD tests do; a helper `cutOff(page)` like `tests/support/guideFit.ts` over `.live *`):
  - "Go Live panel… opens one panel, frameless and focusable, and asking again brings it forward": `bus.command({ cmd: "showLivePanel" })` → a window whose URL contains `/live/`; its size `[360, 440]`; `isAlwaysOnTop()` false; `isFocusable()` true; asked again → still one `/live/` window.
  - "the panel shows each state in words, and nothing in it is cut off": for off; starting; live with url `https://test-abcd1234.trycloudflare.com`, lanUrl `http://192.168.1.23:47474/`, 3 listeners, stream `{ kbps: 256, cap: 25, lan: true, dj: 'MiniDJ' }`; live Wi-Fi only; each of the eight problems while live; failed with each fault and with `no-network`: `live-status` equals `panelStatus(...)`'s text; `live-link` has the url's value; `live-lan-row` present only with a lanUrl; `live-count` `3 OF 25 LISTENING`; `live-upload` `A full room uses about 7.0 Mbit/s of upload.`; `live-firewall` present only while `lan`; `live-retry` and `live-wifi-instead` only while failed; `live-go` reads `GO LIVE` or `STOP` as above; `cutOff(page)` is `[]`. A screenshot per state in `test-results/live-panel-<n>.png`.
  - "every control sends its command": in the live state above: `live-copy` → `copyLiveLink { which: 'public' }` and reads `COPIED`, then `COPY` within 3.5 s; `live-lan-copy` → `{ which: 'lan' }`; `live-kbps-320` → `setStream { stream: { kbps: 320 } }`; `live-room-plus` → `{ cap: 26 }`; `live-room-minus` → `{ cap: 24 }`; `live-wifi` → `{ lan: false }`; `live-dj` filled `DJ Kat` + Enter → `{ dj: 'DJ Kat' }`; `live-go` → `stopLive`; in the failed state `live-retry` → `goLive`, `live-wifi-instead` → `setStream { stream: { lan: true } }` then `goLive { wifiOnly: true }`; in the off state `live-go` → `goLive`.
  - "Escape and × close the panel, and closing it sends nothing": Escape → no `/live/` window within 3 s; opened again, `live-close` → none within 3 s; the recorded commands are only the two `showLivePanel`.
- [ ] **Step 2: Run** `npx vitest run tests/unit/renderer/liveWords.test.ts` and `npm run build && xvfb-run -a npx playwright test tests/app/livePanel.spec.ts` — Expected: FAIL.
- [ ] **Step 3: Implement** the Interfaces block (React, as the HUD; `import '../hud/hud.css'` for the tokens and `./live.css` for the panel's own rules; colours only from the tokens).
- [ ] **Step 4: Run** the same, then `npm run typecheck` — Expected: PASS.
- [ ] **Step 5: Commit** — every file above; message `Add the Go Live panel: the links, the count, quality, room, name and the Wi-Fi switch`.

---

### Task 2.9: The stream server

**Files:**
- Create: `src/main/stream/server.ts`, `tests/unit/main/stream/server.test.ts`

**Interfaces:**
- Consumes: nothing from wave 2 (it declares the source it reads; Task 2.3's `SegmentStore` fits it).
- Produces (`src/main/stream/server.ts`, Node's `http` only, no Electron import):
  ```ts
  export const LAN_PORT = 47474; export const LAN_PORT_LAST = 47483;
  export const LISTENER_WINDOW_MS = 10000; export const SESSION_SEGMENT_LIMIT = 2; export const TOTAL_SEGMENT_LIMIT = 150; export const JOIN_MIN_SEGMENTS = 3;
  export const PAGE_CSP = "default-src 'self'; script-src 'self'; style-src 'self'; img-src 'self'; media-src 'self' blob:; worker-src 'self' blob:; connect-src 'self'; base-uri 'none'; form-action 'none'; frame-ancestors 'none'";
  /** What the server serves the sound from: Task 2.3's SegmentStore. */
  export interface SegmentSource {
    readonly streamId: string; readonly ended: boolean; readonly count: number;
    readonly writer: { readonly extension: string; readonly contentType: string };
    get(seq: number): { bytes: Uint8Array } | undefined;
    playlist(session: string): string;
  }
  export interface StreamServerOptions {
    pageDir: string;              // the built page: index.html and assets/ (read once, here; *.map left out)
    source: SegmentSource;
    testMode?: boolean;           // adds <meta name="minidj-test" content="1"> right after <head>
    log?: (message: string) => void;   // failures only, never a request's details or an address
    now?: () => number;           // ms; performance.now by default
    sweepMs?: number;             // how often quiet sessions are counted out (1000)
    sessionLimit?: number;        // SESSION_SEGMENT_LIMIT
    totalLimit?: number;          // TOTAL_SEGMENT_LIMIT
  }
  /** Emits 'listeners' (count: number) whenever the count changes. */
  export class StreamServer extends EventEmitter {
    constructor(o: StreamServerOptions);
    startLoopback(): Promise<number>;                       // 127.0.0.1, a free port
    setLan(address: string | null): Promise<number | null>; // opens, moves or closes the Wi-Fi socket: LAN_PORT…LAN_PORT_LAST, else a free port; null when closed or it could not listen
    setInfo(info: { dj: string; cap: number }): void;
    readonly listeners: number; readonly loopbackPort: number | null; readonly lanPort: number | null;
    close(): Promise<void>;                                 // both sockets and every open connection
  }
  ```
  One handler serves both sockets; it reads `req.method`, `req.url` and `req.headers.range` only. Routes: `GET|HEAD /` → the page (`text/html; charset=utf-8`, `Content-Security-Policy: PAGE_CSP`); `GET|HEAD /assets/<name>` → an allow-listed file (`.js` `text/javascript; charset=utf-8`, `.css` `text/css; charset=utf-8`, `.svg` `image/svg+xml`, else `application/octet-stream`); `POST /join` → `application/json` `{"ended":true}` once the source ended (R-p4), `{"full":true}` at the room size, `{"wait":true}` below 3 segments, else `{"id":"<22 base64url characters>"}` (a new session, counted at once); `GET|HEAD /live.m3u8?l=<id>` → `l` must match `/^[A-Za-z0-9_-]{1,64}$/` (else 400); an unknown id at the room size → 503; else the session is renewed (or made) and the answer is `source.playlist(id)` as `application/vnd.apple.mpegurl`; `GET|HEAD /s/<streamId>/<seq>.<extension>` (`l` optional, the session key for the limit) → 404 unless `streamId` is the source's and `seq` is held; at the session's 2 or the total 150 in flight → 503 `Retry-After: 1`; else `source.writer.contentType`, `Accept-Ranges: bytes`, one byte range answered 206 with `Content-Range` (`bytes=a-b`, `bytes=a-`, `bytes=-n`), an unsatisfiable one 416 with `Content-Range: bytes */<size>`, several or malformed ranges ignored (200); in flight from its start until the response's `close`; `GET|HEAD /info` → `{"dj":…,"listeners":…,"live":!ended}`; a known path with another method → 405 with `Allow`; any other path → 404, empty body. Every answer: `X-Content-Type-Options: nosniff`, `Referrer-Policy: no-referrer`, `X-Robots-Tag: noindex`, and `Cache-Control: no-store` except segments (`public, max-age=60, immutable`). A session counts while its playlist was fetched (or it joined) within `LISTENER_WINDOW_MS`; quiet ones are counted out by the sweep. A handler error answers 500 if it can and logs `Stream server: a request failed`.

- [ ] **Step 1: Write the failing test** `tests/unit/main/stream/server.test.ts`. Harness:
```ts
import { mkdirSync, mkdtempSync, writeFileSync } from 'node:fs';
import { request, type IncomingHttpHeaders } from 'node:http';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, expect, test } from 'vitest';
import { LAN_PORT, PAGE_CSP, StreamServer, type SegmentSource } from '../../../../src/main/stream/server';

/** A source of `n` segments of `size` bytes (byte i of segment s is (s + i) & 255). */
function source(n: number, size = 1000): SegmentSource & { ended: boolean; count: number } {
  const segs = Array.from({ length: n }, (_, s) => Uint8Array.from({ length: size }, (_, i) => (s + i) & 255));
  return { streamId: 'abc', ended: false, count: n, writer: { extension: 'mp3', contentType: 'audio/mpeg' },
    get: (seq) => (segs[seq] ? { bytes: segs[seq]! } : undefined), playlist: (session) => `#EXTM3U\n#S ${session}\n` };
}
function page(): string {
  const d = mkdtempSync(join(tmpdir(), 'minidj-page-')); mkdirSync(join(d, 'assets'));
  writeFileSync(join(d, 'index.html'), '<!doctype html><html><head><title>t</title></head><body></body></html>');
  writeFileSync(join(d, 'assets', 'app-1.js'), 'console.log(1)'); writeFileSync(join(d, 'assets', 'app-1.js.map'), '{}'); writeFileSync(join(d, 'assets', 'listen-2.css'), 'a{}');
  return d;
}
type Res = { status: number; headers: IncomingHttpHeaders; body: Buffer };
function call(port: number, path: string, o: { method?: string; headers?: Record<string, string>; host?: string } = {}): Promise<Res> {
  return new Promise((resolve, reject) => {
    const req = request({ host: o.host ?? '127.0.0.1', port, path, method: o.method ?? 'GET', headers: o.headers, agent: false }, (res) => {
      const chunks: Buffer[] = []; res.on('data', (c: Buffer) => chunks.push(c)); res.on('end', () => resolve({ status: res.statusCode!, headers: res.headers, body: Buffer.concat(chunks) }));
    });
    req.on('error', reject); req.end();
  });
}
const servers: StreamServer[] = []; afterEach(async () => { for (const s of servers.splice(0)) await s.close(); });
async function serve(o: Partial<ConstructorParameters<typeof StreamServer>[0]> = {}) {
  const s = new StreamServer({ pageDir: page(), source: source(5), ...o }); servers.push(s); const port = await s.startLoopback(); s.setInfo({ dj: 'MiniDJ', cap: 25 }); return { s, port };
}
const join_ = async (port: number) => JSON.parse((await call(port, '/join', { method: 'POST' })).body.toString()) as { id?: string; full?: true; wait?: true; ended?: true };
```
Tests (exact values):
  - "the page, its files and nothing else": `/` → 200, `content-type` `text/html; charset=utf-8`, `content-security-policy` === `PAGE_CSP`, `x-content-type-options` `nosniff`, `referrer-policy` `no-referrer`, `x-robots-tag` `noindex`, `cache-control` `no-store`, body has no `minidj-test`; with `testMode: true` the body contains `<head><meta name="minidj-test" content="1">`; `/assets/app-1.js` 200 `text/javascript; charset=utf-8`; `/assets/listen-2.css` 200 `text/css; charset=utf-8`; `/assets/app-1.js.map`, `/assets/nope.js`, `/assets/../index.html`, `/index.html`, `/x` → 404 with an empty body; `PUT /` → 405; `GET /join` → 405; `HEAD /` → 200, empty body, same `content-type`.
  - "join: an id, full, wait and ended": with 5 segments `join_` → `{ id: /^[A-Za-z0-9_-]{22}$/ }`; with `setInfo({ dj: 'x', cap: 1 })` after one join → `{ full: true }`; with `source(2)` → `{ wait: true }`; with `ended = true` → `{ ended: true }`.
  - "the playlist renews its session and is refused to strangers when the room is full": `/live.m3u8?l=<id>` → 200, `application/vnd.apple.mpegurl`, body `#EXTM3U\n#S <id>\n`, `no-store`; `l=bad!` → 400; cap 1 and an unknown id → 503; an unknown id with room → 200 and `listeners` 2.
  - "segments: whole, ranges, and refusals": `/s/abc/3.mp3?l=x` → 200, `audio/mpeg`, `cache-control` `public, max-age=60, immutable`, `accept-ranges` `bytes`, body = segment 3; `Range: bytes=0-99` → 206, `content-range` `bytes 0-99/1000`, 100 bytes equal to its start; `bytes=990-` → 10 bytes; `bytes=-10` → the last 10; `bytes=5000-` → 416 with `content-range` `bytes */1000`; `bytes=0-1,5-6` → 200 whole; `bytes=x` → 200 whole; `/s/zzz/3.mp3` → 404; `/s/abc/9.mp3` → 404; `/s/abc/3.ts` → 404.
  - "info": → `{ dj: 'MiniDJ', listeners: 0, live: true }`; after a join `listeners` 1; with `ended` → `live: false`; `setInfo({ dj: '<b>x</b>', cap: 25 })` → `dj` `'<b>x</b>'` (JSON, served `application/json; charset=utf-8`).
  - "the count falls once a session has been quiet for 10 s": `now` a variable `t` the test moves, `sweepMs: 20`; two joins → `listeners` 2 and two `'listeners'` events (1, 2); `t += 9000` and a playlist fetch for the first → still 2; `t += 1500` (the second quiet 10.5 s) → within 200 ms `listeners` 1; `t += 10500` → 0.
  - "both sockets share one count": `setLan('127.0.0.1')` → a port in 47474–47483 (or another if all are taken); a join on the loopback port and one on the Wi-Fi port → `listeners` 2; the page answers on both.
  - "the Wi-Fi socket takes the next port when 47474 is taken, moves, and closes": with a plain `http` server holding `127.0.0.1:47474`, `setLan('127.0.0.1')` → 47475; `setLan(null)` → null, the port refuses connections; `setLan('127.0.0.1')` again → a number; `close()` → both ports refuse connections.
  - "at most 2 segment responses at a time per session and 150 in all": a `source(1, 8 * 1024 * 1024)`; open responses for `/s/abc/0.mp3?l=A` without reading their bodies (pause each response) — the first two get 200, the third gets 503 with `retry-after` `1`; `?l=B` still gets 200; with `totalLimit: 3` a fourth session's request gets 503; after the paused responses are destroyed, `?l=A` gets 200 again (within 1 s).
  - "nothing the server emits, logs or answers carries a listener's address": every request of the tests above repeated with headers `X-Forwarded-For: 203.0.113.77`, `CF-Connecting-IP: 203.0.113.78`, `True-Client-IP: 203.0.113.79`, `Forwarded: for=203.0.113.80`, `X-Real-IP: 203.0.113.81`, `CF-IPCountry: XZ`; collect every `'listeners'` payload, every `log` call, every response's headers and body: `JSON.stringify` of all of it contains neither `203.0.113.` nor `XZ`.
- [ ] **Step 2: Run** `npx vitest run tests/unit/main/stream/server.test.ts` — Expected: FAIL.
- [ ] **Step 3: Implement** `server.ts`.
- [ ] **Step 4: Run** it, then `npm run typecheck` — Expected: PASS.
- [ ] **Step 5: Commit** — the two files; message `Serve the listener page, the playlist and the segments from memory, on loopback and the Wi-Fi, without reading anyone's address`.

---

## Wave 3

### Task 3.1: The engine streams

**Files:**
- Create: `src/engine/stream.worker.ts`, `tests/app/streamEngine.spec.ts`
- Modify: `src/engine/host.ts` (one block), and only if the encoder's compile is refused there: `src/renderer/engine/index.html` (add `'wasm-unsafe-eval'` to `script-src`)

**Interfaces:**
- Consumes: the tap (2.1); `createMp3Encoder` (2.2, with `import mp3WasmUrl from 'wasm-media-encoders/wasm/mp3?url'` in the worker); `SegmentCutter` (2.2); `RingReader`, `createRing` (existing); `EngineCommand 'stream'`, `bridge.sendSegment`, `EngineConfig.stream`, `StreamSegment` (1.1).
- Produces (`src/engine/stream.worker.ts`):
  ```ts
  export interface StreamWorkerStart { ring: RingHandles; kbps: StreamKbps; epoch: number }
  export type StreamWorkerMessage = { t: 'segment'; epoch: number; index: number; kbps: StreamKbps; gap: boolean; bytes: Uint8Array } | { t: 'error'; message: string };
  ```
  On its one start message: make the encoder, a `RingReader` and a `SegmentCutter`; skip whatever the ring already holds (start from the newest audio); then every 20 ms: if more than 48000 frames wait, skip them all, `dropPartialSegment()`, and mark the next segment `gap`; else read whole steps of 1152 frames into two preallocated arrays, encode, and post each completed segment `{ t: 'segment', epoch, index: index++, kbps, gap, bytes }` transferring `bytes.buffer` (keeping nothing). Any exception → post `{ t: 'error', message }` and `close()`.
- Produces (`host.ts`): `startEngine`'s options gain `stream?: { kbps: StreamKbps } | null`. A comment-marked block keeps `stream: { kbps; ring; worker; epoch; told } | null` and the latest `tapDropped` from the core's states. `{ cmd: 'stream', kbps }`: a number while not streaming → `createRing(2 * ENGINE_SAMPLE_RATE)`, `toCore({ t: 'tap', name: 'stream', ring })`, start a worker with a new epoch; a different number while streaming → end the worker, start a new one at the new kbps with a new epoch (same ring); the same number → nothing; `null` → end the worker, `toCore({ t: 'tap', name: 'stream', ring: null })`, forget the ring. Epochs: a random integer 1…2^31−1 from `crypto.getRandomValues`, different from the last (R-p9). A worker's `segment` → `bridge.sendSegment({ epoch, index, kbps, gap, bytes, tapDropped })`. A worker's `error` or `onerror` → terminate it; `console.error` once per `stream` command (R-p23); a new worker (new epoch) 1000 ms later if still streaming at that kbps. `build()` re-sends the tap to a new worklet node while streaming. At start, `opts.stream` starts streaming at that kbps (R-s5). Every stream step is inside try/catch: a stream fault never stops the engine's other commands.

- [ ] **Step 1: Write the failing test** `tests/app/streamEngine.spec.ts` (with `testSignal` as `engine.spec.ts` uses it; segments recorded in the main process: `globalThis.__segs = []; __minidj.bus.on("segment", (s) => __segs.push({ epoch: s.epoch, index: s.index, kbps: s.kbps, gap: s.gap, size: s.bytes.length, tapDropped: s.tapDropped, at: Date.now() }))`):
  - "the engine streams the program bus as 1.008 s MP3 segments at the chosen quality, and stops when asked": input `ok` within 10 s; `engineCommand({ cmd: 'stream', kbps: 256 })` → at least 3 segments within 8 s; then over the next 10 s between 9 and 11 new segments; every segment so far: size 32256, one epoch, indexes 0, 1, 2… without a hole, `gap` false, `tapDropped` 0; `{ cmd: 'stream', kbps: 128 }` → within 4 s a segment of a different epoch, size 16128, index 0; `{ cmd: 'stream', kbps: null }` → no segment arrives in the 3 s that follow a 1.5 s wait.
  - "streaming does not change what the DJ hears": probes `[440, 620, 1000]` for 1 s before streaming and while streaming at 320: each of the six levels within 0.3 dB of the first probe's (Task 2.1 proves the samples identical; this checks the running app); underruns unchanged over 10 s of streaming.
  - "a stream asked for again at the same quality changes nothing": streaming at 192; `{ cmd: 'stream', kbps: 192 }` again → the next 3 segments keep the epoch and continue the indexes.
- [ ] **Step 2: Run** `npm run build && xvfb-run -a npx playwright test tests/app/streamEngine.spec.ts` — Expected: FAIL (no segment arrives).
- [ ] **Step 3: Implement** the worker and the host block. Check the built worker: `ls out/renderer/assets/*.wasm` lists the LAME `.wasm`, and `grep -c "data:application/wasm;base64" out/renderer/assets/stream.worker-*.js` prints 0 (the `.wasm` is never inlined). If the engine window's console shows a CSP refusal of the WebAssembly compile, add `'wasm-unsafe-eval'` to `script-src` in `src/renderer/engine/index.html` and say so in the report.
- [ ] **Step 4: Run** it, then `npm run typecheck && npx vitest run tests/unit/engine` and `xvfb-run -a npx playwright test tests/app/engine.spec.ts` — Expected: PASS.
- [ ] **Step 5: Commit** — the files changed; message `Encode the stream in a worker of the engine window and send whole segments to main`.

---

### Task 3.2: The listener page

**Files:**
- Create: `src/renderer/listen/player.ts`, `src/renderer/listen/words.ts`, `src/renderer/listen/levels.ts`, `src/renderer/listen/listen.css`, `src/renderer/listen/icon.svg`, `src/renderer/listen/hlsLight.d.ts`, `tests/unit/renderer/listenPlayer.test.ts`, `tests/unit/renderer/listenLook.test.ts`, `tests/browser/listen.spec.ts`, `tests/support/liveFeed.ts`, `tests/support/realChromium.ts`
- Modify: `src/renderer/listen/index.html`, `src/renderer/listen/main.ts`, `.github/workflows/ci.yml`

**Interfaces:**
- Consumes: the routes of 2.9 and `StreamServer`, `SegmentStore` (2.3), `toneSegments` (2.2), `hls.js/light` 1.7.4 (1.1), `vite.listen.config.ts` (1.1).
- Produces (`player.ts`, `words.ts`, `levels.ts`, pure; `choosePlayer` and `iosNotSafari` in `player.ts`, the words and `retryDelayMs` in `words.ts`, `toneLevelDb` in `levels.ts`):
  ```ts
  export type PlayerKind = 'native' | 'hlsjs';
  /** R-s3: Apple's browsers with their own HLS player → native; else Media Source → hlsjs; else a native HLS player → native; else null. A forced kind that is not available → null. */
  export function choosePlayer(o: { vendor: string; nativeHls: boolean; mse: boolean; forced: PlayerKind | null }): PlayerKind | null;
  /** An iPhone or iPad browser that is not Safari (CriOS, FxiOS, EdgiOS, OPiOS, GSA in an iOS user agent). */
  export function iosNotSafari(userAgent: string): boolean;
  export const LISTEN_WORDS = { press: 'Press play', connecting: 'Connecting…', playing: 'Playing', reconnecting: 'Reconnecting…', ended: 'The stream has ended', full: 'The room is full', unsupported: "This browser can't play the stream" } as const;
  export const SAFARI_HINT = 'To keep listening with the screen locked, open this link in Safari.';
  export function retryDelayMs(attempt: number): number;   // 1000, 2000, 4000, 8000, then 8000
  /** The level in dBFS of the tone at `hz` in `x`: a Hann-windowed single-bin DFT, 20·log10(2·|X| / Σw). */
  export function toneLevelDb(x: Float32Array, hz: number, sampleRate: number): number;
  ```
- Produces (the page, `main.ts` plain TypeScript, no framework): header band `● MINIDJ LIVE` (`listen-title`, the light `listen-light` with `data-on="true"` while playing), `listen-dj` (the DJ name from `/info`, set with `textContent` only), `listen-count` (`<n> listening`), `listen-play` (`▶ PLAY` / `■ STOP`), `listen-volume` (range 0–100, `hidden` where the element's volume cannot be set: a probe `Audio` whose `volume = 0.5` does not read back 0.5), `listen-status`, `listen-retry` (`TRY AGAIN`, shown with ended or full), `listen-safari` (`SAFARI_HINT`, only when `iosNotSafari`). `index.html`: `<meta name="viewport" content="width=device-width, initial-scale=1">`, `<meta name="robots" content="noindex">`, `<link rel="icon" type="image/svg+xml" href="./icon.svg">` (R-p5), no manifest. Behaviour as design 6.8: `/info` every 5 s; PLAY → `POST /join` (wait: again after 1 s; full; ended); the player by `choosePlayer` (test mode only: `?player=hlsjs|native`); native: `audio.src = 'live.m3u8?l=' + id`; hls.js (`await import('hls.js/light')`, R-p7) with `{ enableWorker: false, liveSyncDurationCount: 3, liveMaxLatencyDurationCount: 10 }`, `loadSource('live.m3u8?l=' + id)`, `attachMedia(audio)`; `audio.play()`. On a fatal player error or a `stalled`/`error` that lasts 3 s: `Reconnecting…`, the player destroyed and made again after `retryDelayMs(attempt)` with the same id while `/info` says live. `The stream has ended` (and TRY AGAIN, which joins anew) when `/info` says not live, when the element ends, or after 30 s without an answer. On `play` after a pause, more than 10 s behind the live edge → moved to 3 s behind it. STOP destroys the player and reads `Press play`. Volume: `audio.volume = v / 100`, kept in `localStorage['minidj-listen-volume']` (default 80), every access in try/catch. Media Session: `MediaMetadata({ title: 'MiniDJ Live', artist: <dj> })`, `play`/`pause` handlers. No Web Audio on the sound's way. Only with `<meta name="minidj-test" content="1">`: `window.__listen` with getters `player` (`'native' | 'hlsjs' | null`), `playing`, `currentTime`, `stalls` (`waiting` events after the first `playing`), `levels` (`{ leftDb440, rightDb620, leftDb620, rightDb440 }` from `audio.captureStream()` through a channel splitter and two `AnalyserNode`s of 8192 samples with `toneLevelDb`, refreshed every 500 ms; null where `captureStream` is missing), `bytesPerSecond` (hls.js `FRAG_LOADED` bytes ÷ the loaded segments' durations; 0 for the native player), `latency` (hls.js `hls.latency`; native `seekable.end(last) − currentTime`; null before playing) (R-p6).
- Produces (`listen.css`): `:root` tokens with exactly the HUD's values (`--body #141311`, `--panel #1d1b18`, `--edge #3a3631`, `--rule #2c2925`, `--ivory #f2ecdf`, `--legend #a39a8b`, `--dim #5f5850`, `--led-off #2b2824`, `--hot #ff5a1f`, `--amber #ffb020`, `--red #ff4d5e`) and `--font: Bahnschrift, 'Segoe UI Variable Text', 'Segoe UI', -apple-system, BlinkMacSystemFont, Roboto, Arial, system-ui, sans-serif`; every colour elsewhere is `var(--…)`; no web font; laid out for a phone at 320 px wide and a computer.
- Produces (`tests/support/liveFeed.ts`):
  ```ts
  export interface LiveFeed { url: string; store: SegmentStore; server: StreamServer; newEpoch(): void; end(): void; restart(): Promise<void>; setInfo(i: { dj: string; cap: number }): void; close(): Promise<void> }
  /** A real StreamServer (testMode, pageDir out/listen) and SegmentStore fed in real time with real MP3 of the test signal: `prefill` segments at once (3), then one every 1008 ms. newEpoch(): a new encoder (a new epoch). restart(): closes the server, waits 1 s, and serves a new store (prefilled) on the same port. */
  export function startLiveFeed(o: { kbps: StreamKbps; cap?: number; prefill?: number; dj?: string }): Promise<LiveFeed>;
  ```
- Produces (`tests/support/realChromium.ts`): `launchRealChromium(): Promise<{ context: BrowserContext; close(): Promise<void> }>` — spawns `chromium.executablePath()` with `--remote-debugging-port=0`, a temporary `--user-data-dir`, `--no-first-run`, `--no-default-browser-check` (and `--no-sandbox` when running as root), none of Playwright's switches, reads `DevTools listening on ws://…` from its standard error, and attaches with `chromium.connectOverCDP(ws, { noDefaults: true } as never)`; pages are tabs of its default context, so a tab behind another is really hidden and its timers are really throttled (R-p15).
- Produces (`.github/workflows/ci.yml`, linux job): before `xvfb-run -a npm run test:app`, a step `run: npx playwright install --with-deps chromium firefox` (the app tests open the listener page in Chromium); after the app tests, a step that gives the browsers a sound output (R-p16):
  ```yaml
      # The browsers need a sound output to play to: PulseAudio with a null sink.
      - run: |
          sudo apt-get install -y pulseaudio
          pulseaudio --start --exit-idle-time=-1
          pactl load-module module-null-sink sink_name=minidj_null
          pactl set-default-sink minidj_null
      - run: xvfb-run -a npm run test:browser
  ```
  and the failure upload's `path` lists `test-results-browser` beside `test-results`.

- [ ] **Step 1: Write the failing tests**

`tests/unit/renderer/listenPlayer.test.ts`:
```ts
import { expect, test } from 'vitest';
import { toneLevelDb } from '../../../src/renderer/listen/levels';
import { choosePlayer, iosNotSafari } from '../../../src/renderer/listen/player';
import { retryDelayMs } from '../../../src/renderer/listen/words';
const apple = 'Apple Computer, Inc.', google = 'Google Inc.';
test('Apple’s player on Apple’s browsers, hls.js wherever Media Source exists, Apple’s player as a last resort', () => {
  expect(choosePlayer({ vendor: apple, nativeHls: true, mse: true, forced: null })).toBe('native');
  expect(choosePlayer({ vendor: apple, nativeHls: false, mse: true, forced: null })).toBe('hlsjs');
  expect(choosePlayer({ vendor: google, nativeHls: true, mse: true, forced: null })).toBe('hlsjs');
  expect(choosePlayer({ vendor: '', nativeHls: true, mse: false, forced: null })).toBe('native');
  expect(choosePlayer({ vendor: '', nativeHls: false, mse: false, forced: null })).toBeNull();
  expect(choosePlayer({ vendor: google, nativeHls: false, mse: true, forced: 'hlsjs' })).toBe('hlsjs');
  expect(choosePlayer({ vendor: google, nativeHls: true, mse: true, forced: 'native' })).toBe('native');
  expect(choosePlayer({ vendor: google, nativeHls: false, mse: true, forced: 'native' })).toBeNull();
});
test('iPhone browsers other than Safari are told about Safari', () => {
  const ios = (s: string) => `Mozilla/5.0 (iPhone; CPU iPhone OS 19_1 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) ${s}`;
  expect([ios('CriOS/150.0 Mobile/15E148 Safari/604.1'), ios('FxiOS/150.0 Mobile/15E148 Safari/605.1.15'), ios('EdgiOS/150.0 Mobile/15E148 Safari/605.1.15')].map(iosNotSafari)).toEqual([true, true, true]);
  expect(iosNotSafari(ios('Version/19.1 Mobile/15E148 Safari/604.1'))).toBe(false);
  expect(iosNotSafari('Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/150.0 Safari/537.36')).toBe(false);
});
test('retries after 1, 2, 4 and 8 s, then every 8 s', () => expect([0, 1, 2, 3, 4, 9].map(retryDelayMs)).toEqual([1000, 2000, 4000, 8000, 8000, 8000]));
test('a tone’s level, and a tone a little off its frequency', () => {
  const x = (hz: number) => Float32Array.from({ length: 8192 }, (_, i) => 0.1 * Math.sin((2 * Math.PI * hz * i) / 48000));
  expect(toneLevelDb(x(440), 440, 48000)).toBeCloseTo(-20, 1);
  expect(Math.abs(toneLevelDb(x(441.5), 440, 48000) + 20)).toBeLessThan(1);
  expect(toneLevelDb(x(620), 440, 48000)).toBeLessThan(-60);
});
```
`tests/unit/renderer/listenLook.test.ts`:
```ts
import { readFileSync } from 'node:fs';
import { expect, test } from 'vitest';
const read = (p: string) => readFileSync(new URL(`../../../${p}`, import.meta.url), 'utf8');
const tokens = (css: string) => Object.fromEntries([...css.matchAll(/(--[a-z-]+):\s*([^;]+);/g)].map((m) => [m[1], m[2]!.trim()]));
test('the listener page has the HUD’s colours, and no colour of its own', () => {
  const hud = tokens(read('src/renderer/hud/hud.css')); const listen = tokens(read('src/renderer/listen/listen.css'));
  for (const name of ['--body', '--panel', '--edge', '--rule', '--ivory', '--legend', '--dim', '--led-off', '--hot', '--amber', '--red']) expect(listen[name], name).toBe(hud[name]);
  const outside = read('src/renderer/listen/listen.css').split('\n').filter((l) => /#[0-9a-f]{3,8}\b|rgb\(/i.test(l) && !/^\s*--[a-z-]+:/.test(l));
  expect(outside).toEqual([]);
  expect(listen['--font']).toMatch(/^Bahnschrift, /);
});
```

`tests/browser/listen.spec.ts` (each test uses `startLiveFeed` and closes it in `finally`; `L = () => page.evaluate(() => window.__listen)`; Firefox has no `captureStream`, so level checks run in Chromium only):
  - "plays within 5 s of play, at the bitrate, in stereo, 3 to 5 s behind" — `test.describe` over kbps 256 and 128 (128 in Chromium only): feed prefilled with 3; `goto(feed.url + '?player=hlsjs')`; status `Press play`; click `listen-play`; `__listen.playing` true within 5000 ms; status `Playing`; light `data-on` `true`; after 6 s more: `player` `'hlsjs'`, `bytesPerSecond` within 5 % of `kbps × 125`, `latency` between 2 and 6; in Chromium `levels.leftDb440` and `levels.rightDb620` within 3 dB of −20, `levels.leftDb620` and `levels.rightDb440` below −50.
  - "Chromium's own player, where it says it has one": skipped (with the reason) unless `document.createElement('audio').canPlayType('application/vnd.apple.mpegurl')` is not empty; then `?player=native` plays within 5 s and `player` is `'native'`.
  - "keeps playing for 20 s in a background tab": in Chromium through `launchRealChromium()`: play, then a second tab brought to the front; the listener tab's `document.visibilityState` is `'hidden'`; over 20 s `currentTime` grows by at least 19 and `stalls` does not change. In Firefox through the test's own context: the same, except that when the listener page still reads `'visible'` behind the other page the test is skipped with the reason "Playwright keeps Firefox pages visible" (R-p15).
  - "remembers the volume": move `listen-volume` to 35 (`fill('35')` and an `input` event) → `localStorage['minidj-listen-volume']` `'35'`; reload → the slider reads 35; a new context → 80.
  - "says the room is full": feed with cap 1; page A plays; page B (another context) presses play → `The room is full` within 5 s and `listen-retry` visible.
  - "says the stream has ended": playing; `feed.end()` → `The stream has ended` within 10 s; `listen-retry` visible; the light off.
  - "a server restart gives Reconnecting… then Playing": playing; `await feed.restart()` → `Reconnecting…` within 10 s, then `Playing` within 20 s.
  - "a discontinuity plays through": playing; `feed.newEpoch()`; over the next 8 s the status stays `Playing` and `currentTime` grows by at least 6.
  - "after a long pause it comes back about 3 s behind the live edge" (Review Focus 1): playing; `audio.pause()` in the page; 15 s later `audio.play()` → `Playing` within 5 s and `latency` at most 6.
  - "the DJ name shows as text, never markup" (Review Focus 4): `feed.setInfo({ dj: '<img src=x onerror="window.__xss=1">', cap: 25 })` → within 6 s `listen-dj` has exactly that text, it holds no element, and `window.__xss` is undefined.
- [ ] **Step 2: Run** `npx vitest run tests/unit/renderer/listenPlayer.test.ts tests/unit/renderer/listenLook.test.ts` and `npm run build && xvfb-run -a npx playwright test -c playwright.browser.config.ts --project=chromium` — Expected: FAIL.
- [ ] **Step 3: Implement** the page, the two supports and the CI steps. Build and check `ls out/listen/assets` holds the page's script, its CSS, `icon-*.svg` and an `hls.light-*.js` chunk, and that `out/listen/index.html` loads nothing from another origin (`grep -E "https?://" out/listen/index.html` prints nothing).
- [ ] **Step 4: Run** the same, then `npm run typecheck` — Expected: PASS (Chromium project; the Firefox project runs in CI).
- [ ] **Step 5: Commit** — every file above; message `Add the listener page: Apple's player or hls.js, plain status words, the volume kept, and browser tests in Chromium and Firefox`.

---

### Task 3.3: The Go Live state machine

**Files:**
- Create: `src/main/stream/goLive.ts`, `tests/unit/main/stream/goLive.test.ts`

**Interfaces:**
- Consumes: `SegmentStore` (2.3), `TunnelStart` (2.5), `parseSegment`, `StreamSettings`, `LiveState`, `LIVE_OFF`, `StreamKbps` (1.1). No Electron import.
- Produces (`src/main/stream/goLive.ts`):
  ```ts
  export const STOP_TAIL_MS = 3000; export const QUIT_WAIT_MS = 500; export const NO_SOUND_MS = 5000; export const LAN_CHECK_MS = 10000;
  export const RESTART_WAITS_MS = [0, 5000, 15000] as const;   // before the 1st, 2nd and 3rd try after a drop (R-p10)
  export interface GoLiveServer extends EventEmitter {           // StreamServer (2.9) fits; emits 'listeners'
    startLoopback(): Promise<number>; setLan(address: string | null): Promise<number | null>;
    setInfo(i: { dj: string; cap: number }): void; close(): Promise<void>;
  }
  export interface GoLiveTunnel extends EventEmitter {           // Tunnel (2.5) fits; emits 'exit'
    start(localUrl: string): Promise<TunnelStart>; stop(): Promise<void>; readonly lastLines: readonly string[];
  }
  export interface GoLiveDeps {
    makeStore(): SegmentStore; makeServer(store: SegmentStore): GoLiveServer; tunnel: GoLiveTunnel;
    engineStream(kbps: StreamKbps | null): void;   // bus.engineCommand({ cmd: 'stream', kbps })
    lanAddress(): string | null; copy(text: string): void; showPanel(): void;
    settings(): StreamSettings; publish(state: LiveState): void; log(text: string): void;
    now?(): number;                                // ms, performance.now by default
  }
  export function formatLiveDuration(ms: number): string;   // 12000 → '12 s'; 125000 → '2 min 5 s'; 3725000 → '1 h 2 min'
  export class GoLive {
    constructor(deps: GoLiveDeps);
    readonly state: LiveState;                 // a copy
    readonly loopbackUrl: string | null;       // http://127.0.0.1:<port>/ while the server runs (test bridge only)
    readonly tunnelLines: readonly string[];   // the tunnel's last lines (test bridge only)
    start(o?: { wifiOnly?: boolean }): void;
    stop(): void;
    copyLink(which?: 'public' | 'lan'): void;
    onSegment(raw: unknown): void;
    onSettings(next: StreamSettings, prev: StreamSettings): void;
    engineConfig(): { kbps: StreamKbps } | null;   // while starting or live
    quitBegins(): void;
    endForQuit(): Promise<void>;
  }
  ```
  Behaviour (design 6.7, with R-p2, R-p10, R-p11, R-p22): every change of the state goes to `publish`; every method catches its own errors (logged as `Go Live: something went wrong: <message>`, no link or address in it). `start` while off or failed: `log('Go Live: starting')`, `showPanel()`, a new store and server, `startLoopback`, `setInfo({ dj, cap })`, `engineStream(kbps)`, the Wi-Fi socket when `lan` is on or `wifiOnly` (`setLan(lanAddress())`; `lanUrl` `http://<address>:<port>/` at once, `log('Go Live: sharing on the Wi-Fi')`; no address → `no-network`), and unless `wifiOnly` `tunnel.start('http://127.0.0.1:<port>')`; status `starting` (or `live` at once for `wifiOnly` with a Wi-Fi link, copying it; `failed` with `no-network` for `wifiOnly` without one). Tunnel ready → `live`, `url`, `log('Go Live: the public link is up (<ms> ms)')`, and the link copied when this is the first working link of this Go Live or Go Live was pressed for it. Tunnel failed at the start → `log('Go Live: the public link could not be made: <problem>' + (detail ? ' (<detail>)' : ''))`; with a Wi-Fi link → `live` without `url`, problem the tunnel's, the Wi-Fi link copied if it is the first working one; else `failed`: encoder, server and Wi-Fi socket ended. `start` while starting or live with a public link → `showPanel()` only; while live without a public link → only the tunnel is tried again; during the stop tail → remembered and run once the tail is done. Tunnel `'exit'` while live → `url` null, `link-dropped`, `log('Go Live: the public link dropped; making a new one')`, tries after `RESTART_WAITS_MS` (each after the previous one failed); success → the new `url`, `link-changed` (not copied); the third failure → as a failure at the start. `copyLink('public')` → copies `url` and clears `link-changed`; `'lan'` → `lanUrl`; none → `url ?? lanUrl`. Segments: `parseSegment`; refused ones ignored; stored while starting or live; a new epoch after the first of this Go Live → `log('Go Live: the encoder started again; listeners heard a short gap')` once per Go Live; `tapDropped > 0` or `gap` → `log('Go Live: the stream fell behind the music; listeners heard a gap')` once per Go Live. A 1 s timer while not off: no segment for `NO_SOUND_MS` since streaming began or since the last segment → `no-sound` (cleared by the next segment); every `LAN_CHECK_MS` while the Wi-Fi link is wanted, a changed address → `setLan(new)` and a new `lanUrl`, none → `setLan(null)`, `lanUrl` null, `no-network`, an address again → back. One problem at a time, in the order: the tunnel faults, `link-dropped`, `no-sound`, `link-changed`, `no-network` (R-p11). `listeners` follows the server's `'listeners'`, and the highest count is kept for the log. `stop` while not off → `store.end()`, `engineStream(null)`, state `LIVE_OFF`, timers stopped, `log('Go Live: stopped after <formatLiveDuration> ; at most <n> listeners at once')` (exactly `Go Live: stopped after 12 s; at most 2 listeners at once`), and `STOP_TAIL_MS` later `tunnel.stop()` and `server.close()`; a tunnel answer that arrives after a stop is ignored (and that tunnel stopped). `onSettings` while starting or live: a new `kbps` → `engineStream(kbps)`; `cap` or `dj` → `setInfo`; `lan` on → the Wi-Fi socket as at the start; `lan` off → `setLan(null)`, `lanUrl` null, `log('Go Live: stopped sharing on the Wi-Fi')`, and `stop()` when no public link is working or coming. `quitBegins` → `store.end()`, state off, timers stopped (no waiting); `endForQuit` → `tunnel.stop()` and `server.close()`, resolving when both are done or after `QUIT_WAIT_MS`. Nothing ever logs a link, an address, a port or a session.

- [ ] **Step 1: Write the failing test** `tests/unit/main/stream/goLive.test.ts` with fakes and Vitest's fake timers (`vi.useFakeTimers()`, `now: () => Date.now()`, and `await vi.advanceTimersByTimeAsync(ms)` to let promises settle):
```ts
import { EventEmitter } from 'node:events';
import { afterEach, beforeEach, expect, test, vi } from 'vitest';
import { formatLiveDuration, GoLive, type GoLiveDeps } from '../../../../src/main/stream/goLive';
import type { TunnelStart } from '../../../../src/main/stream/tunnel';
import { SegmentStore } from '../../../../src/stream/hls';
import { DEFAULT_STREAM, type LiveState, type StreamSettings } from '../../../../src/shared/stream';

const U1 = 'https://first-link.trycloudflare.com', U2 = 'https://second-link.trycloudflare.com', LAN = '192.168.1.23';
/** A valid 256 kbps segment of the given epoch. */
const seg = (epoch: number, index = 0, extra: Record<string, unknown> = {}) => {
  const bytes = new Uint8Array(32256); for (let o = 0; o < bytes.length; o += 768) bytes.set([0xff, 0xfb, 0xd4, 0x44], o);
  return { epoch, index, kbps: 256, gap: false, bytes, tapDropped: 0, ...extra };
};
class FakeServer extends EventEmitter {
  startLoopback = vi.fn(async () => 40001); setLan = vi.fn(async (a: string | null) => (a ? 47474 : null)); setInfo = vi.fn(); close = vi.fn(async () => {});
}
class FakeTunnel extends EventEmitter {
  answers: (TunnelStart | Promise<TunnelStart>)[] = []; lastLines: string[] = [];
  start = vi.fn(async (_url: string) => this.answers.shift() ?? new Promise<TunnelStart>(() => {})); stop = vi.fn(async () => {});
}
function harness(settings: Partial<StreamSettings> = {}) {
  const tunnel = new FakeTunnel(); const servers: FakeServer[] = []; const stores: SegmentStore[] = []; const states: LiveState[] = [];
  let address: string | null = LAN; const s = { ...DEFAULT_STREAM, ...settings };
  const deps = { makeStore: vi.fn(() => { const st = new SegmentStore(); stores.push(st); return st; }), makeServer: vi.fn(() => { const sv = new FakeServer(); servers.push(sv); return sv; }),
    tunnel, engineStream: vi.fn(), lanAddress: vi.fn(() => address), copy: vi.fn(), showPanel: vi.fn(), settings: () => s, publish: (st: LiveState) => states.push(st), log: vi.fn(), now: () => Date.now() };
  const g = new GoLive(deps as unknown as GoLiveDeps);
  return { g, deps, tunnel, servers, stores, states, s, setAddress: (a: string | null) => { address = a; }, logs: () => deps.log.mock.calls.map((c) => c[0] as string) };
}
beforeEach(() => vi.useFakeTimers()); afterEach(() => vi.useRealTimers());

test('Go Live starts the encoder, the loopback socket and the tunnel, opens the panel, and copies the public link once it is ready', async () => {
  const h = harness(); h.tunnel.answers.push({ ok: true, url: U1, ms: 4200 });
  h.g.start(); expect(h.g.state.status).toBe('starting');
  await vi.advanceTimersByTimeAsync(0);
  expect(h.deps.showPanel).toHaveBeenCalledTimes(1); expect(h.deps.engineStream).toHaveBeenCalledWith(256);
  expect(h.tunnel.start).toHaveBeenCalledWith('http://127.0.0.1:40001'); expect(h.servers[0]!.setInfo).toHaveBeenCalledWith({ dj: 'MiniDJ', cap: 25 });
  expect(h.g.state).toEqual({ status: 'live', url: U1, lanUrl: null, listeners: 0, problem: null }); expect(h.g.loopbackUrl).toBe('http://127.0.0.1:40001/');
  expect(h.deps.copy.mock.calls).toEqual([[U1]]);
  expect(h.logs()).toEqual(['Go Live: starting', expect.stringMatching(/^Go Live: the public link is up \(\d+ ms\)$/)]);
});
test('Stop puts the end in the playlist at once, shows off, and ends the tunnel and the sockets 3 s later', async () => {
  const h = harness(); h.tunnel.answers.push({ ok: true, url: U1, ms: 300 }); h.g.start(); await vi.advanceTimersByTimeAsync(0);
  h.servers[0]!.emit('listeners', 2); h.servers[0]!.emit('listeners', 1); await vi.advanceTimersByTimeAsync(12000);
  h.g.stop();
  expect(h.stores[0]!.ended).toBe(true); expect(h.g.state).toEqual({ status: 'off', url: null, lanUrl: null, listeners: 0, problem: null }); expect(h.deps.engineStream).toHaveBeenLastCalledWith(null);
  await vi.advanceTimersByTimeAsync(2900); expect(h.tunnel.stop).not.toHaveBeenCalled(); expect(h.servers[0]!.close).not.toHaveBeenCalled();
  await vi.advanceTimersByTimeAsync(200); expect(h.tunnel.stop).toHaveBeenCalledTimes(1); expect(h.servers[0]!.close).toHaveBeenCalledTimes(1);
  expect(h.logs()).toContain('Go Live: stopped after 12 s; at most 2 listeners at once');
});
test('the program ending while live drops the link and tries again at once, after 5 s and after 15 s; the new link is shown, not copied, until it is copied', async () => {
  const h = harness(); h.tunnel.answers.push({ ok: true, url: U1, ms: 300 }); h.g.start(); await vi.advanceTimersByTimeAsync(0);
  h.tunnel.answers.push({ ok: false, problem: 'tunnel-failed', detail: null }, { ok: false, problem: 'tunnel-failed', detail: null }, { ok: true, url: U2, ms: 300 });
  h.tunnel.emit('exit', 1); await vi.advanceTimersByTimeAsync(0);
  expect(h.g.state).toMatchObject({ status: 'live', url: null, problem: 'link-dropped' }); expect(h.tunnel.start).toHaveBeenCalledTimes(2);
  await vi.advanceTimersByTimeAsync(4900); expect(h.tunnel.start).toHaveBeenCalledTimes(2);
  await vi.advanceTimersByTimeAsync(200); expect(h.tunnel.start).toHaveBeenCalledTimes(3);
  await vi.advanceTimersByTimeAsync(15000);
  expect(h.g.state).toMatchObject({ status: 'live', url: U2, problem: 'link-changed' }); expect(h.deps.copy.mock.calls).toEqual([[U1]]);
  h.g.copyLink('public'); expect(h.deps.copy.mock.calls).toEqual([[U1], [U2]]); expect(h.g.state.problem).toBeNull();
  expect(h.logs()).toContain('Go Live: the public link dropped; making a new one');
});
test('the log never holds a link, an address or a session', async () => {
  const h = harness({ lan: true }); h.tunnel.answers.push({ ok: true, url: U1, ms: 300 }); h.g.start(); await vi.advanceTimersByTimeAsync(0);
  h.g.onSegment(seg(5)); h.g.onSegment(seg(6)); h.tunnel.emit('exit', 1); await vi.advanceTimersByTimeAsync(30000); h.g.stop(); await vi.advanceTimersByTimeAsync(4000);
  for (const line of h.logs()) expect(line).not.toMatch(/trycloudflare|192\.168|127\.0\.0\.1|https?:|47474|40001/);
});
test('the duration in the log', () => expect([12000, 125000, 3725000].map(formatLiveDuration)).toEqual(['12 s', '2 min 5 s', '1 h 2 min']));
```
And, in the same style, these tests with these exact expectations:
  - "with the Wi-Fi switch on, the Wi-Fi link works at once, and is the one copied when the tunnel fails": `lan: true`; tunnel answer `{ ok: false, problem: 'tunnel-failed', detail: 'ERR x <address>' }` held back as a promise; after `start` and one tick: `setLan('192.168.1.23')`, state `starting` with `lanUrl` `http://192.168.1.23:47474/`, no copy yet; resolve the answer → `{ status: 'live', url: null, lanUrl: 'http://192.168.1.23:47474/', listeners: 0, problem: 'tunnel-failed' }`; copy `[['http://192.168.1.23:47474/']]`; logs include `Go Live: sharing on the Wi-Fi` and `Go Live: the public link could not be made: tunnel-failed (ERR x <address>)`.
  - "without the Wi-Fi link, a failed tunnel fails Go Live and ends everything": answer `tunnel-timeout` → `{ status: 'failed', url: null, lanUrl: null, listeners: 0, problem: 'tunnel-timeout' }`; `engineStream` last called with null; the server closed; no copy. The same for `tunnel-missing` (detail null) logs exactly `Go Live: the public link could not be made: tunnel-missing`.
  - "Share on this Wi-Fi instead goes live on the Wi-Fi alone": from that failed state, `s.lan = true; g.start({ wifiOnly: true })` → no further `tunnel.start`; state live with `lanUrl` and `url` null, problem null; copy of the Wi-Fi link. With no address (`setAddress(null)`) → `failed` with `no-network`.
  - "Go Live again while live without a public link tries only the tunnel, and copies the link it makes": from the Wi-Fi-only live state, `start()` → `tunnel.start` once more, `makeServer` still called once; answer ok `U1` → `url` U1, problem null, `U1` copied.
  - "after the third failed try, the stream goes on on the Wi-Fi if it is on, else it fails": two variants of the drop test with three failures.
  - "5 s without a segment says no-sound, which clears when segments come back": live; `onSegment(seg(7))` at once; after 4900 ms problem null; after 5100 ms `no-sound`; `onSegment(seg(7, 1))` → null.
  - "segments are checked and stored; an encoder that starts again, or a stream that fell behind, is logged once per Go Live": `onSegment({})` and `onSegment(seg(0))` (epoch 0) → `store.count` 0; `seg(7)`, `seg(7, 1)` → 2; `seg(8)` → the encoder line once; `seg(9)` → no second one; `seg(9, 1, { tapDropped: 4800 })` and `seg(9, 2, { gap: true })` → the fell-behind line once. After a new Go Live, each can be logged once more.
  - "quality, room, name and the Wi-Fi switch apply while live": `onSettings({ ...s, kbps: 320 }, s)` → `engineStream(320)`; `cap: 30, dj: 'DJ Kat'` → `setInfo({ dj: 'DJ Kat', cap: 30 })`; `lan` on → `setLan(LAN)` and `lanUrl`; `lan` off → `setLan(null)`, `lanUrl` null, `Go Live: stopped sharing on the Wi-Fi`; when the Wi-Fi link is the only link, `lan` off → state off and the store ended. While off, `onSettings` calls nothing.
  - "the listener count follows the server": `'listeners'` 3 → `state.listeners` 3.
  - "Go Live pressed during the 3 s after Stop starts once the end is done, with a new store and link": `stop()`; at +1000 `start()` → `makeServer` still once; at +3100 → twice, a second store with another `streamId`, `tunnel.start` again.
  - "quitting puts the end in at once; ending the tunnel and sockets waits at most 0.5 s": `tunnel.stop` never resolving; `quitBegins()` → store ended, state off; `endForQuit()` resolves after 500 ms (not before 490); `server.close` called.
  - "the Wi-Fi address is looked at every 10 s: a change moves the socket, none says no-network" (Review Focus 2): `lan: true`, live; `setAddress('10.0.0.9')`, +10000 → `setLan('10.0.0.9')`, `lanUrl` `http://10.0.0.9:47474/`; `setAddress(null)`, +10000 → `setLan(null)`, `lanUrl` null, problem `no-network`; `setAddress(LAN)`, +10000 → `setLan(LAN)`, problem null.
  - "pressing Go Live twice, Stop twice, or quitting while the link is being made leaves one tunnel and nothing running" (Review Focus 3): `start(); start()` → one `tunnel.start`, `showPanel` twice; `stop(); stop()` → `store.end` once, one `close` after 3 s; a held answer `ok U1` resolved after `stop()` → state stays off, no copy, `tunnel.stop` called; `start()` then `quitBegins()` while the tunnel is pending, `await endForQuit()` → `tunnel.stop` called.
  - "engineConfig is the quality while starting or live, null otherwise": off null; starting `{ kbps: 256 }`; live after `onSettings` to 192 → `{ kbps: 192 }`; after stop null; failed null.
- [ ] **Step 2: Run** `npx vitest run tests/unit/main/stream/goLive.test.ts` — Expected: FAIL.
- [ ] **Step 3: Implement** `goLive.ts`.
- [ ] **Step 4: Run** it, then `npm run typecheck` — Expected: PASS.
- [ ] **Step 5: Commit** — the two files; message `Add the Go Live state machine: starting, live, failed, the restart rule, Stop's 3 s and quitting`.

---

## Wave 4

### Task 4.1: Go Live in the app

**Files:**
- Create: `src/main/stream/wiring.ts`, `tests/app/stream.spec.ts`
- Modify: `src/main/index.ts` (separate commented blocks), `src/main/testBridge.ts`

**Interfaces:**
- Consumes: `GoLive` (3.3), `StreamServer` (2.9), `SegmentStore` (2.3), `Tunnel`, `cleanUpLeftoverTunnel`, `endTunnelsForExit` (2.5), `tunnelProgram`, `tunnelReadyMs`, `lanAddressNow` (2.4), `LiveWindow` (2.8), the bus's `'segment'`, `setLive`, commands (1.1), the engine streaming (3.1).
- Produces (`src/main/stream/wiring.ts`; it may import Electron's `clipboard`):
  ```ts
  export interface StreamingOptions { bus: Bus; settings: SettingsStore; userData: string; appPath: string; resourcesPath: string; packaged: boolean; env: NodeJS.ProcessEnv; testMode: boolean; showPanel: () => void; log: (text: string) => void }
  export interface Streaming { goLive: GoLive; engineStream(): { kbps: StreamKbps } | null; quitBegins(): void; endForQuit(): Promise<void> }
  export function attachStreaming(o: StreamingOptions): Streaming;
  ```
  It ends a leftover tunnel at once (`cleanUpLeftoverTunnel(join(userData, 'tunnel.pid'), basename(program))`, logging `Go Live: ended a link program left from an earlier run` when one was ended); makes one `Tunnel({ program, homeDir: join(userData, 'tunnel-home'), pidFile: join(userData, 'tunnel.pid'), readyMs: tunnelReadyMs(env) })`; makes `GoLive` with `makeStore: () => new SegmentStore()`, `makeServer: (store) => new StreamServer({ pageDir: join(appPath, 'out', 'listen'), source: store, testMode, log })`, `engineStream: (kbps) => bus.engineCommand({ cmd: 'stream', kbps })`, `lanAddress: () => lanAddressNow(env)`, `copy: (t) => clipboard.writeText(t)`, `settings: () => settings.get().stream`, `publish: (s) => bus.setLive(s)`; listens on the bus — `'segment'` → `goLive.onSegment`; `'command'` → `goLive`, `stopLive`, `copyLiveLink`; `'settings'` → `goLive.onSettings(next.stream, previous)` — each listener in its own try/catch.
- Produces (`index.ts`): `app.once('quit', () => endTunnelsForExit())` and `process.once('exit', () => endTunnelsForExit())` beside the `endRunsForExit` lines; before the keeper, `let streamConfig = (): { kbps: StreamKbps } | null => null;` and the keeper's config `stream: streamConfig()`; after the panel block of Task 2.8, `const streaming = attachStreaming({ …, showPanel: () => livePanel.show(), log: (t) => log.write('info', t) }); streamConfig = () => streaming.engineStream();`; in `quitAfterSteps`, before `shutdown.run()`, `streaming.quitBegins()`; `shutdown.add('end the stream', () => streaming.endForQuit())` right after the give-back step (before `write the log`); in test mode `globalThis.__minidj!.goLive = streaming.goLive`.
- Produces (`testBridge.ts`): the global type gains `goLive?: GoLive`.

- [ ] **Step 1: Write the failing test** `tests/app/stream.spec.ts`. Every test launches with `fakeCapture` (the test signal), `MINIDJ_TUNNEL_PROGRAM` = the absolute path of `tests/support/fake-cloudflared.mjs`, `FAKE_CLOUDFLARED_LOG` = a temporary file, and the mode the test names; the listener page opens in Playwright's Chromium (`chromium.launch({ headless: false })`) at `await h.main<string>('__minidj.goLive.loopbackUrl')`; the app and the browser close in `finally`. Helpers: `live(h)` = `__minidj.bus.appState.live`; `fakePids(log)` from the fake's `start` events; `running(pid)`.
  - "Go Live gives a link on the clipboard and the HUD, a listener hears both tones, and Stop ends it for them": at launch the live state is `LIVE_OFF` and no `/live/` window exists (Go Live never starts by itself); `bus.command({ cmd: 'goLive' })` → within 10 s status `live`, `url` matching `/^https:\/\/test-[a-z0-9]{8}\.trycloudflare\.com$/`; `h.app.evaluate(({ clipboard }) => clipboard.readText())` equals it; one `/live/` window; the page's PLAY → `__listen.playing` within 15 s; after 4 s `levels.leftDb440` and `levels.rightDb620` above −26, `levels.leftDb620` and `levels.rightDb440` below −50; the HUD's `live-mark-text` `LIVE 1` within 15 s; `stopLive` → status `off` within 1 s; the page reads `The stream has ended` within 10 s; within 8 s every fake pid has ended and a connection to the loopback port is refused.
  - "the Wi-Fi link plays too, and both links count together": `MINIDJ_LAN_ADDRESS=127.0.0.2`; `setStream { stream: { lan: true } }` then `goLive` → `lanUrl` matching `/^http:\/\/127\.0\.0\.2:474(7[4-9]|8[0-3])\/$/`; a page at the `lanUrl` and one at the loopback address both play within 15 s; `live.listeners` 2 and the HUD `LIVE 2` within 15 s.
  - "the engine window killed while live: the stream goes on after a gap": live and a page playing; segments recorded as in Task 3.1; `forcefullyCrashRenderer()` on the engine window (as `engine.spec.ts` does) → within 12 s a segment of a new epoch; the page reads `Playing` within 25 s and its `currentTime` grows by at least 3 over the following 5 s.
  - "a tunnel that dies later gives a new link, shown but not copied, and the mark is amber until it is copied": mode `die-later` (`FAKE_CLOUDFLARED_DIE_MS=1500`) → live with `url` A; within 15 s `url` B ≠ A and problem `link-changed`; the clipboard still A; `live-mark-text` colour `rgb(255, 176, 32)`; `copyLiveLink { which: 'public' }` → clipboard B, problem null, colour `rgb(255, 90, 31)` within 2 s.
  - "a silent tunnel fails with its reason, and Share on this Wi-Fi instead goes live on the Wi-Fi alone": mode `silent`, `MINIDJ_TUNNEL_READY_MS=2000`, `MINIDJ_LAN_ADDRESS=127.0.0.2` → status `failed`, problem `tunnel-timeout` within 6 s; every fake pid ended within 5 s; the panel's `live-status` reads the timeout's words; a click on `live-wifi-instead` → status `live`, `url` null, `lanUrl` set, clipboard the `lanUrl`, within 6 s.
  - "quitting while live leaves no tunnel program, and no listener's address or the link is kept anywhere": the data folder given by `env: { MINIDJ_USER_DATA: <own temporary folder> }` (so it outlives the app); every app state recorded (`__minidj.bus.on("app", (s) => __states.push(JSON.stringify(s)))`); live; requests to the loopback address — `POST /join`, `GET /live.m3u8?l=<id>`, `GET /info`, `GET` a segment path from the playlist — each with `X-Forwarded-For: 203.0.113.77`, `CF-Connecting-IP: 203.0.113.78`, `True-Client-IP: 203.0.113.79`, `Forwarded: for=203.0.113.80`; `bus.command({ cmd: 'quit' })` and `waitForExit()` within 10 s; every fake pid ended within 5 s; no recorded state contains `203.0.113.`; no file anywhere under the data folder contains `203.0.113.` (read as latin1); `minidj.log` contains `Go Live: starting` and neither `trycloudflare` nor `127.0.0.1:`; the folder removed in `finally`.
- [ ] **Step 2: Run** `npm run build && xvfb-run -a npx playwright test tests/app/stream.spec.ts` — Expected: FAIL (`__minidj.goLive` undefined).
- [ ] **Step 3: Implement** `wiring.ts`, the `index.ts` blocks and the test bridge type.
- [ ] **Step 4: Run** it, then the whole app suite `xvfb-run -a npm run test:app` and `npm run typecheck && npx vitest run` — Expected: PASS.
- [ ] **Step 5: Commit** — the files above; message `Wire Go Live into the app: the tunnel, the server, the panel, the engine and quitting`.

---

### Task 4.2: A real quick tunnel on the Windows runner

**Files:**
- Modify: `tests/app/windows-e2e.spec.ts` (a new block at the end, before nothing else changes), `.github/workflows/windows.yml` (the `e2e` job only)

**Interfaces:**
- Consumes: the installed app (with `resources/bin/cloudflared.exe`, Task 2.6), `__minidj.goLive` (`loopbackUrl`, `tunnelLines`) and `AppState.live` (4.1), the listener page's test meta and `__listen` (3.2).
- Produces (`windows-e2e.spec.ts`), two tests, in every leg, after the existing ones:
  1. `Go Live: a listener hears MiniDJ through a real quick tunnel, and Stop and a kill leave no cloudflared running` — `test.setTimeout(300000)` (R-s23). Before: `%USERPROFILE%\.cloudflared\config.yaml` written with `tunnel: 00000000-0000-0000-0000-000000000000` and `credentials-file: C:\nowhere.json` (removed in `finally`, with the folder if the test made it). In the managed legs a 440 Hz helper tone plays (`test tone --hz 440 --seconds 280`) and the app is launched with the job's `MINIDJ_ROUTED_APPS` and `MINIDJ_INPUT_MATCH`, as the other tests do; in the declined leg the app streams silence. `goLive` → within 45 s status `live` and `url` matching `/^https:\/\/[a-z0-9-]+\.trycloudflare\.com$/`; else the tunnel's last lines (`__minidj.goLive.tunnelLines`) are printed, `stopLive`, and a second attempt; a second failure fails the test with those lines. Playwright's Chromium opens the link, retrying the page load (every 3 s, for up to 60 s) until `listen-play` is there; PLAY → `__listen.playing` within 20 s; in the managed legs `levels.leftDb440` above −45 within 10 s; `live.listeners` 1 within 15 s; `fetch(url + 'info?l=x')` with the four marker headers (`203.0.113.77`–`.80`) answers 200. `stopLive` → the page reads `The stream has ended` within 10 s; no `cloudflared.exe` process (`tasklist /FI "IMAGENAME eq cloudflared.exe" /FO CSV /NH`) within 10 s; within 15 s the link no longer serves the page (its answer is not 200, or it fails); no file under the app's data folder contains `203.0.113.` or `trycloudflare`. Then `goLive` again → live (45 s), and `taskkill /F /PID <the app's main process>` (no `/T`) → no `cloudflared.exe` within 5 s (R-s7); the data folder removed after.
  2. `Go Live on the Wi-Fi: a listener at this PC's own address hears MiniDJ` — `test.setTimeout(120000)`; the same input set-up per leg; `setStream { stream: { lan: true } }` then `goLive { wifiOnly: true }` → within 10 s status `live`, `lanUrl` `http://<an address that is not 127.*>:<port>/`; Chromium at the `lanUrl` → `__listen.playing` within 20 s (in the managed legs `levels.leftDb440` above −45); `stopLive`; no `cloudflared.exe` was started (none in `tasklist` at any check).
  Each prints what it saw with the spec's `say()`; the app and the browser are closed in `finally`; timings go to the log for `docs/windows-proofs.md`.
- Produces (`windows.yml`, `e2e` job): after `Install the dependencies`, a step `- name: Install Playwright's Chromium` / `run: npx playwright install chromium` / `timeout-minutes: 5`; `Test the installed app` `timeout-minutes` 35 → **42** with its comment saying about 33 minutes of the tests' own limits in the fresh leg (streaming adds 7); the job's `timeout-minutes` 90 → **100**; in `Check which tests ran`, `$tunnel = 'Go Live: a listener hears MiniDJ through a real quick tunnel, and Stop and a kill leave no cloudflared running'` and `$wifi = 'Go Live on the Wi-Fi: a listener at this PC''s own address hears MiniDJ'` added to `$passed` in all three legs (the skipped counts stay 3, 5 and 10).

- [ ] **Step 1:** Write both tests and the workflow changes.
- [ ] **Step 2:** `npm run typecheck`; `npx playwright test --config playwright.e2e.config.ts --list | grep -c "Go Live"` prints 2; on Linux the whole spec still skips itself (`npx playwright test --config playwright.e2e.config.ts` reports every test skipped).
- [ ] **Step 3:** Check the workflow parses: `python3 -c "import yaml; yaml.safe_load(open('.github/workflows/windows.yml'))"` prints nothing and exits 0.
- [ ] **Step 4: Commit** — the two files; message `Prove a real quick tunnel, a kill and the Wi-Fi link with a listener on the Windows runner`.

---

## Contingent Task C.1: MPEG-TS segments (only if Firefox cannot play packed MP3 in Linux CI, R-s20)

Run this task only if the Linux CI job's `firefox` project fails the browser test "plays within 5 s of play…" while `chromium` passes, and the failure is the player's (hls.js reports a media or buffer error), not the browser's sound output.

**Files:** Create `src/stream/mpegts.ts`, `tests/unit/stream/mpegts.test.ts`; modify `src/main/stream/wiring.ts` (the store's writer) and `tests/support/liveFeed.ts` (the same writer).

**Interfaces:** `export const mpegTs: SegmentWriter` with `extension: 'ts'`, `contentType: 'video/mp2t'`: each segment as 188-byte TS packets — a PAT (PID 0, program 1 → PMT PID 0x1000), a PMT (PID 0x1000, PCR PID 0x101, one stream of type 0x03, MPEG-1 audio, on PID 0x101), then one PES (stream id 0xC0, PTS = `ticks` mod 2^33, data alignment set) carrying the 42 frames, split over packets of PID 0x101 with continuity counters that run on from segment to segment per PID, the first packet of the PES with payload-unit-start and an adaptation field carrying the PCR (= PTS × 300); the last packet padded with an adaptation field. No ID3 tag.

Tests: the bytes are a whole number of 188-byte packets each starting 0x47; the PAT and PMT at the start with correct CRC-32 (MPEG-2); the PES header's PTS equals `ticks`; the frames come back out byte for byte when the PES payloads are joined; continuity counters run on across two segments. Then the browser tests with this writer pass in both projects.

---

## Hand-over (the main controller, after one green run of every job on one commit)

Not part of the build waves. After the push, with CI and the Windows workflow green on one commit:

- **README.md**, a new section "Go Live" in plain words: press Go Live (tray, the HUD's right-click menu or the panel) and within about ten seconds a link is on the clipboard; send it to friends; they open it on a phone or computer and press play; they hear the mix a few seconds after you; it keeps playing in a background tab and with the phone locked in Safari on an iPhone (other iPhone browsers stop when the screen locks, so the page tells them to use Safari) and in Chrome on Android; the HUD shows LIVE and how many are listening; Stop (or quitting) ends it for everyone and the link stops working; each Go Live makes a new link; Cloudflare's quick tunnels promise no uptime, so a link can drop — MiniDJ makes a new one and marks it amber until you copy it; the Wi-Fi link for friends at home, and Windows Firewall's question the first time (allow private networks); quality (128 to 320 kbps, 256 by default), the room size (25 by default, up to 100) and the upload a full room needs; listeners' addresses are never shown or kept, and they cannot see yours; your DJ name is what you type. Under "Third-party software": `cloudflared` 2026.11.2 (Apache-2.0), LAME 3.100 (LGPL, its source at https://lame.sourceforge.io/, compiled to WebAssembly by wasm-media-encoders 0.7.0, MIT; its `.wasm` is a separate file you can replace), hls.js 1.7.4 (Apache-2.0), with where their licences are in the installed app.
- **docs/preview-checklist.md**, new items in plain words: a friend on another network opens the link on a computer and keeps hearing it in a background tab while gaming or watching a video; a friend on an iPhone in Safari and one on Android in Chrome each lock the phone for 10 minutes and still hear it; the Wi-Fi link from a phone at home; the Windows Firewall question appears once and allowing private networks works; 128 and 320 kbps sound audibly different; with the room set to 1, a second friend sees "The room is full"; Stop and Quit each end it for listeners ("The stream has ended"); after MiniDJ is ended in Task Manager the link stops working within seconds; the amber LIVE mark after a link drops, and copying the new link turns it back.
- **docs/windows-proofs.md**: the runner's results with the run number: time from Go Live to the link, from PLAY to playing, the level heard through the tunnel in the managed legs, the listener count, Stop to "ended" and to the link failing, the kill test (no `cloudflared.exe` after the main process alone was ended), the Wi-Fi link; and Firefox's browser-test result from Linux CI.
- **This plan:** the amendments made during the build, below.

## Rulings

Rulings of this plan, beside the design's R-s1 to R-s25. Each says what it costs if it is wrong.

- **R-p1 `AppState.live` and `AppState.stream` are optional in the type; the bus always fills them.** AppState literals elsewhere (tests, the loops branch) keep compiling. *Cost if wrong:* a reader that forgets `?? LIVE_OFF` reads undefined; one line each.
- **R-p2 "Share on this Wi-Fi instead" sends `setStream { lan: true }` then `goLive { wifiOnly: true }`; `goLive` gains the optional `wifiOnly`.** *Cost if wrong:* one more field on one command.
- **R-p3 Segment addresses carry the session (`?l=<id>`) so the per-listener limit (R-s24) can count them.** *Cost if wrong:* Cloudflare cannot serve one cached copy to several listeners; the upload estimate already assumes it does not (R-s17).
- **R-p4 `POST /join` answers `{ "ended": true }` once the stream has ended.** *Cost if wrong:* none; the page would otherwise learn it from `/info` a moment later.
- **R-p5 The page's icon is an SVG served from the page's own files, so the CSP stays own-origin only (plus `blob:`), with no `data:`.** *Cost if wrong:* one small request per listener.
- **R-p6 `window.__listen` also has `levels.leftDb620`, `levels.rightDb440` (the other side) and `latency`.** *Cost if wrong:* none; test mode only.
- **R-p7 hls.js runs without its worker (`enableWorker: false`): the light ES build has no self-contained worker.** *Cost if wrong:* demuxing on the page's main thread, in a tab that plays sound and is not throttled.
- **R-p8 Falling behind discards the half-built segment, so every segment is exactly 42 frames.** *Cost if wrong:* up to one more second lost in an overload that already costs a gap.
- **R-p9 An epoch is a random number per encoder start.** *Cost if wrong:* a one-in-two-billion chance that a restart is not marked as a discontinuity.
- **R-p10 After a drop, tries come at once, then 5 s and 15 s after each failed try; after the third failure the stream goes on on the Wi-Fi if it is on, else it fails as at the start.** *Cost if wrong:* a DJ on a flaky network presses Try again.
- **R-p11 One problem shows at a time: the tunnel faults, then `link-dropped`, `no-sound`, `link-changed`, `no-network`.** *Cost if wrong:* a lesser warning shows only once the first clears.
- **R-p12 The tunnel's environment has no `TUNNEL_*` variables.** cloudflared reads its flags from them; a `TUNNEL_TOKEN` would turn the quick tunnel into someone's named one. *Cost if wrong:* none.
- **R-p13 The installer job checks `cloudflared.exe`'s SHA-256 in the unpacked app, the licences and the unpacked `.wasm`, and its size floor rises from 80 MB to 95 MB.** *Cost if wrong:* the floor alone might not catch a missing program; the explicit check does.
- **R-p14 Both new packages are devDependencies (their code reaches the app only through the build), and the LAME `.wasm` is unpacked from the app archive (`asarUnpack`) so that it can be replaced (LGPL).** *Cost if wrong:* none.
- **R-p15 The background-tab test uses a Chromium the test starts itself, attached over CDP without Playwright's defaults, because Playwright keeps its own pages visible and their timers unthrottled; in Firefox it runs only if the page reads hidden, else it is skipped with the reason.** *Cost if wrong:* Firefox's background behaviour may stay unproven in CI; the owner's checklist covers it.
- **R-p16 The Linux job starts a PulseAudio null sink before the browser tests.** *Cost if wrong:* one apt install per run.
- **R-p17 `MINIDJ_TUNNEL_READY_MS` (test mode only, 500–30000) shortens the tunnel's 30 s limit in the app tests.** *Cost if wrong:* none.
- **R-p18 The Go Live panel does not forward keypad keys (it holds a text field).** *Cost if wrong:* none on Windows, where the hook takes the keypad keys anyway.
- **R-p19 cloudflared 2026.11.2's SHA-256 `555b46c8…2113` was read on 2026-12-01 from its release page's published checksums and agrees with GitHub's own digest of that asset; the release carries no "do not use" note (R-s6, R-s21).** *Cost if wrong:* the fetch refuses the download and the build stops — it fails safe; the hash is then read again from the release page.
- **R-p20 Stop ends the encoder at once; the sockets and the tunnel end after the 3 s.** *Cost if wrong:* none.
- **R-p21 A public link made by pressing Go Live again (while live on the Wi-Fi alone) is copied; only a link made by the restart rule is not (R-s8).** *Cost if wrong:* the clipboard changes when the DJ asked for a link.
- **R-p22 The panel's status line for off reads "Press Go Live to make a link for your friends."; for starting "Making the link…"; for live "Live. Send your friends the link." or, on the Wi-Fi alone, "Live on this Wi-Fi. Send your friends the Wi-Fi link."; the firewall line "If Windows asks, allow MiniDJ on private networks."** *Cost if wrong:* wording, one constant each.
- **R-p23 The engine logs an encoder failure at most once per `stream` command; main logs restarts once per Go Live.** *Cost if wrong:* a fault that repeats shows once.
- **R-p24 The tray's Go Live group sits above "Show keybinds", as in the HUD's menu.** *Cost if wrong:* none.
- **R-p25 HEAD is answered like GET without a body; a known route with another method gets 405.** *Cost if wrong:* none.
- **R-p26 The page's playlist and segment requests answer 400 for a malformed session id.** *Cost if wrong:* none; the page makes the ids.
- **R-p27 Firefox's browser tests are proven in Linux CI only: Playwright's Firefox cannot be downloaded in the build environment (its host is refused).** *Cost if wrong:* a Firefox failure shows only after the push; then Contingent Task C.1.
- **R-p28 LAME's licence text is the GNU LGPL version 2 text from SPDX's licence list.** *Cost if wrong:* none; it is the licence LAME 3.100 names.

Rulings made during the build:

- **R-p29 The browser test of the browser's own player runs only in Apple's browser.** Chromium 158 says it can play HLS (`canPlayType` answers "maybe"), but its own player cannot read packed MP3 (`CHUNK_DEMUXER_ERROR_APPEND_FAILED`), and the page never picks it: it uses the browser's own player only on Apple's browsers. In this project's browsers (Chromium, Firefox) the test is skipped with that reason. *Cost if wrong:* Apple's player stays unproven by the tests; the owner's iPhone check proves it.
- **R-p30 Each new engine page's first report (seq 1) is asked to stream again while Go Live is on.** An engine page that is still starting does not hear commands: the app tests found Go Live pressed then lost its stream command, and the stream stayed silent. *Cost if wrong:* one more stream command per engine start, which changes nothing at the same quality.
- **R-p31 The panel's DJ name field stops typing at 40 UTF-16 units, while the settings accept 40 characters.** *Cost if wrong:* a name with many emoji is cut shorter than 40 characters.
- **R-p32 (parked) The design's Android fallback (R-s3: "Android moves to Chrome's own player") does not work with packed MP3: Chrome's own player cannot read it (R-p29).** If the owner's check finds that Android stops hls.js with the screen locked, the fallback needs the MPEG-TS writer of Contingent Task C.1 as well. *Cost if wrong:* until then a locked Android phone stops the sound; the page still plays with the screen on.
- **R-p33 The e2e job's vendor fetch also downloads cloudflared, which that job does not use (the installed app carries its own).** *Cost if wrong:* about 40 MB more downloaded per leg.

## Amendments made during execution

- **A-1 (process).** The orchestrator's session had no tool to start subagents, so this step was built by the orchestrator alone: the waves one task at a time in the order above, each task its own commit; the pre-flight and the whole-step review were the orchestrator's own separate passes. *Cost if wrong:* no independent eyes on the code before the main controller's push; the CI runs and the main controller's review are the next check.
- **A-2 (pre-flight).** Timing margins of the tunnel's unit tests widened to 2 s beyond each limit; the listener page's pure helpers each named in one module; the packaging test's version check passes from Task 1.1 on (it guards, it cannot fail first).
- **A-3 (wave 2).** The stream server's count is `listenersNow` (an EventEmitter already has `listeners()`). The panel's firewall line reads "If Windows asks, allow private networks." (R-p22's longer words did not fit the 360 × 440 panel). The tray and the HUD's menu share one Go Live group, `src/main/stream/liveMenu.ts`. The HUD's input name and footer hint have test ids (`input-label`, `footer-hint`). The server test's marker is `ZZ-MARKER` (`XZ` can occur by chance in a base64url id). The Go Live unit tests feed segments before they look for `link-changed` and `no-network`, because `no-sound` comes first (R-p11).
- **A-4 (Task 3.2).** `StreamServer.startLoopback(port = 0)` takes a port, so the browser tests' restart serves again at the same address. The test of the browser's own player runs only in Apple's browser (R-p29).
- **A-5 (Task 4.1).** A new engine page's first report asks it to stream again while Go Live is on (R-p30), with `tests/unit/main/stream/wiring.test.ts` (3 tests). The app test checks that the DJ sees off at once after Stop instead of within 1 s.
- **A-6 (Task 4.2).** The marker request goes to `<link>/info?l=x` (the link has no slash at its end). In the declined leg the two Go Live tests wait for audio to flow instead of for the input (MiniDJ may not record the cable there; found by the review). The tunnel test waits out Stop's 3 s before going live again.
- **A-7 (the whole-step review, the orchestrator's own pass, A-1).** Critical: the declined leg's wait (A-6). Important: a tunnel start while a stop was under way began the new program before the old one had ended, and the old stop then removed the new program's pid file; `Tunnel.stop()` now hands a stop under way to every later call, and a start waits for it (with a unit test). Minor: the Windows workflow also runs when `scripts/pinned-file.mjs` changes; R-p31 and R-p33 parked.

## Independent review and its fix wave

An independent review of the step (at b6a39bd) found no Critical issue, three Important and seven Minor. One fix
wave fixed them all on the main branch after the merge (027e10b), with two more items from the first real Windows
runs: the 429 wording, and R-s7's fallback.

**Each finding, and what changed**

- **I-1** The HUD said LIVE while cloudflared ran without a connection, so nothing reached listeners. Now, while the
  public link is up, MiniDJ asks cloudflared's own readiness answer every second; 5 s without a connection shows
  `link-dropped` (amber on the HUD, its words in the panel, the link kept), and plain LIVE comes back with the
  connection. Nothing is restarted (R-f1 to R-f3).
- **I-2** A failed Go Live could not be dismissed. Now the tray's and the HUD menu's group offer Try again and Stop the
  stream after a failure, and the panel's foot button reads STOP beside TRY AGAIN and SHARE ON THIS WI-FI INSTEAD;
  Stop clears the failure and NO LINK at once (R-f4).
- **I-3** A listener's reconnect looped for ever when its first sound came more than 3 s late. Now the 3 s rule
  applies only to a stall after the player has played, and each new player has a start allowance of its own, longer
  on each try (R-f5).
- **M-1** A Wi-Fi socket still opening when Stop or the switch came stayed open. The server now closes it again (a
  closed flag and a count of the socket's changes); the loopback socket too.
- **M-2** R-s24's limits bind only while a listener lags, and nothing capped connections. Correction to R-s24 and the
  Global Constraints: the limits count the answers MiniDJ is still writing; a segment is handed to the system at once,
  so they bind only while a listener's connection backs up, and they do not bound what Cloudflare counts in flight.
  Each socket now keeps at most 256 connections and gives a request 10 s for its headers (R-f7).
- **M-3** The page's own files were served `no-store`. Those named by their content are now kept by browsers and
  Cloudflare (R-f8).
- **M-4** The leftover clean-up matched by name and ran a synchronous `tasklist` before routing. It now runs after
  start-up's own work, never waits on the main thread, matches the program's full path, and the first tunnel waits
  for it (R-f9).
- **M-5** Go Live pressed during Stop's 3 s showed nothing. It now shows starting at once and still starts once the
  last stream has ended; Stop in that wait cancels it (R-f10).
- **M-6** A listener whose session lapsed in a full room saw Reconnecting… for ever, and a stall kept saying Playing.
  A retry now joins again once the session has lapsed, and hears that the room is full; a stall that lasts says
  Reconnecting… (I-3) (R-f11).
- **M-7** Failures that are not Cloudflare's were worded as Cloudflare's. MiniDJ's own server failing to start now
  says so (`stream-failed`), and Go Live again while live on the Wi-Fi alone takes the last fault away while the new
  try runs (R-f6).
- **The first real Windows run (46575609094)** showed cloudflared ending with "quick tunnel provisioning failed with
  status 429" (Cloudflare refusing new quick tunnels from that address for a while) and MiniDJ saying Cloudflare could
  not make a link. It now has its own fault, `tunnel-busy`: "Cloudflare is busy making links right now. Try again in
  a minute." (R-f6).
- **R-s7's fallback (the Windows runner, run 46579372820).** After `taskkill /F /PID <MiniDJ's main process>` (no
  `/T`) while live, cloudflared was still running 5 s later: the job Node puts its children in did not end it. As R-s7
  says for that case, the helper now starts cloudflared in a job of its own: `minidj-helper tunnel run --parent <pid>
  --program <cloudflared> -- <its arguments>` opens MiniDJ's process, makes a job with
  `JOB_OBJECT_LIMIT_KILL_ON_JOB_CLOSE` and no breakaway, starts cloudflared suspended with the helper's own output and
  environment, puts it in the job, prints `{"pid": <cloudflared's>}`, resumes it, and waits on MiniDJ and cloudflared
  together: it ends with cloudflared's exit code, or, when MiniDJ ends however it ended, ends cloudflared and itself at
  once; if the helper itself is killed, closing the job ends cloudflared. A packaged MiniDJ on Windows starts
  cloudflared through it (cloudflared's process id still goes into `tunnel.pid`); Linux, a run from the source tree and
  a test's stand-in start it directly (R-f12).

**The controller's rulings**

- I-1: MiniDJ watches whether cloudflared has a working connection to Cloudflare (its readiness or metrics endpoint
  on 127.0.0.1, or its log lines: the most reliable signal in 2026.11.2), shows the existing `link-dropped` problem on
  the HUD and in the panel once the tunnel has had no connection for a few seconds, and goes back to plain LIVE when
  it returns. Nothing about the user's PC or network goes into the state, logs or files beyond what is there today.
  *Cost if wrong:* a short internet blip shows a warning for a few seconds.
- I-2: after a failure, the tray's and the HUD menu's group and the panel offer Stop the stream beside Try again (and
  the Wi-Fi choice where it is offered today); it clears the failure and NO LINK at once and returns to the state
  before Go Live.
- I-3: as the plan says: the 3 s rebuild only for a stall or an error after the player has played; a new player after
  a reconnect gets a longer first-fragment allowance with back-off.
- The Minor findings: each fixed as the review suggests, unless a fix needs a design change.
- The 429 (after the first Windows run): its own message in plain words, recognised from cloudflared's output; Try
  again and the Wi-Fi choice as they are; each failure says whose it is.
- R-s7's fallback (after the runner's kill test): a long-running helper command, in the pattern of `keys` and `guard`,
  that runs cloudflared in a Windows job of its own (kill on close, no breakaway), relays its output unchanged,
  reports its process id first, passes the environment it is given, ends with its exit code and ends at once when
  MiniDJ (its parent, by process id) ends; a product feature, not a test hook; a packaged MiniDJ on Windows uses it,
  Linux and unpackaged runs start cloudflared directly; the runner's kill test is the proof.

**Rulings of the fix wave**

- **R-f1 The connection signal is cloudflared's own readiness answer.** cloudflared runs with `--metrics 127.0.0.1:0`;
  its port is read from its line "Starting metrics server on 127.0.0.1:<port>/metrics"; `GET /ready` (200 with a
  connection to Cloudflare, 503 without) is asked every second while the link is up, and an unanswered question (2 s)
  counts as none; 5 s without a connection is `link-dropped`. Why this one: in 2026.11.2's source `/ready` reads
  cloudflared's own connection tracker, which every end of a served connection updates, whatever the error, while the
  log lines that mark a drop are several wordings on different paths and levels ("Serve tunnel error" is missing for
  an edge dial error and only at debug for a cancelled context; "Retrying connection…" is missing when no other edge
  address is left; "Connection terminated" comes only after the retry wait, up to 32 s later); it is a status code,
  not wording; it exists to be asked.
  And cloudflared keeps retrying for ever, further apart as a drop goes on (up to a few minutes), so a link that
  comes back is seen. The port is random and on this PC's loopback only (never the fixed 20241 to 20245 of an
  owner's own cloudflared), held in memory and written nowhere. *Cost if wrong:* if a later cloudflared stops
  printing that line, the watch never starts and the HUD is as before; a PC too busy to answer for 5 s shows the
  warning that long.
- **R-f2 `link-dropped` reads "The link stopped working. Trying to get it back…"** (it read "Making a new one…"). True
  for a lost connection (the same link comes back) and for an ended program (a new link, then `link-changed`).
  *Cost if wrong:* wording.
- **R-f3 A lost connection is not logged.** *Cost if wrong:* the log does not show internet drops.
- **R-f4 After a failure the menus read Try again and Stop the stream, and the panel's foot button reads STOP.** The
  panel's STOP is its one stop control, as while live; the Wi-Fi switch stays as the DJ left it. *Cost if wrong:*
  wording.
- **R-f5 A new player may take 10 s to start, then 5 s more on each try since the stream last played, at most 30 s (the
  first player too); a stall makes a new one only after it has played, when 3 s later it has played less than 0.25 s
  and is not paused by the listener.** *Cost if wrong:* a start that never plays waits 10 to 30 s before it is made
  again; a 3 s stall now makes a new player (Reconnecting…) where the page used to say Playing in silence.
- **R-f6 Two faults join design 6.7's list: `tunnel-busy` ("Cloudflare is busy making links right now. Try again in a
  minute.") and `stream-failed` ("MiniDJ could not start the stream. Try again, or restart MiniDJ.").** A start that
  fails is answered once all of cloudflared's output is read (the child's `close`), so its last line is there.
  *Cost if wrong:* a 429 that a later cloudflared words differently is shown as `tunnel-failed` again.
- **R-f7 Each stream socket keeps at most 256 connections; a request has 10 s for its headers and 15 s in all.**
  *Cost if wrong:* none at the room's 100; a client that cannot send its headers within 10 s is cut off.
- **R-f8 The page's files named by their content are served `public, max-age=31536000, immutable`; the page, `/info`,
  the playlist and any other file stay `no-store`** (design 6.4 said everything but segments is `no-store`). *Cost if
  wrong:* none expected: a changed file gets a new name.
- **R-f9 The leftover clean-up runs once start-up's work is done and matches the full path (on Windows the path
  PowerShell gives for the process, elsewhere its command line); the first tunnel waits for it; any doubt leaves the
  process alone.** *Cost if wrong:* where PowerShell is blocked, a real leftover is not ended (Windows' job still ends
  cloudflared with MiniDJ, R-s7); a Go Live in MiniDJ's first seconds may wait for the lookup.
- **R-f10 A Go Live pressed during Stop's 3 s shows starting at once; Stop then cancels it.** *Cost if wrong:* none.
- **R-f11 A retry joins again once the session has lapsed (10 s since the page last saw it renewed: joined, a playlist
  answered, or Apple's player playing on); otherwise it keeps its session, so a reconnect never loses its own seat.**
  The page never sees a renewal before the DJ's side made it, so a session it calls lapsed has lapsed (no listener
  counted twice). *Cost if wrong:* one it calls held may just have lapsed (Apple's player is judged by its playing
  on); in a full room that listener hears that the room is full one try later.

- **R-f12 R-s7's fallback, `tunnel run`, refuses rather than run cloudflared outside its job; cloudflared's output
  is the helper's own standard output and error, passed on as handles (no copying); the first line of the helper's
  output is its report; a packaged MiniDJ without the helper (an antivirus took it) starts cloudflared directly.** The
  helper ends cloudflared itself when MiniDJ ends, as well as by closing the job. *Cost if wrong:* where Windows will
  not nest the new job, Go Live says Windows would not start the link's program (`tunnel-blocked`, with the reason in
  the log); without the helper, a killed MiniDJ may leave cloudflared running until the next start ends it, as before.

**Left to the Windows runner and the owner:** that the real cloudflared answers `/ready` and prints its metrics line
as its source says (the runner's real tunnel now runs with `--metrics 127.0.0.1:0`); that `tunnel run` ends
cloudflared when MiniDJ's main process alone is ended by force (the runner's kill test is the proof); the PowerShell
path check of a leftover; a real 429 shown as busy. The review recommends two checklist items for the owner: pull the network for
30 s while live and see what the HUD and a friend's page say; a phone listener walking from home Wi-Fi to mobile data.

### Re-review and its follow-up

A re-review of the fix wave (at 8cb3edc) found three Minor items and, outside its diff, the long pause behind the
long-pause test's failures. One follow-up after ed81dff fixed all four.

**Each item, and what changed**

- **The long pause:** play now moves a player more than about 5 s behind the live edge to about 3 s behind, in the
  same player (it came back 3 to 10 s behind, and near 10 s stayed there); this replaces design 6.8's "10 s" (R-f13, R-f14).
- **A start ready for a cloudflared that had ended** (`tunnel.ts`): ready only while it runs and within its time (R-f16).
- **A killed helper's suspended cloudflared outside any job** (`tunnel.rs`): it is now created inside the job (R-f17).
- **The start allowance during the hls.js download** (`listen/main.ts`): an overtaken try does nothing (R-f15).

**The controller's rulings**

- The long pause: on play, more than about 5 s behind the live edge goes to about 3 s behind (hls.js's live sync
  position, or the page's own catch-up below hls.js's threshold), smoothly and without a new player; at most about 5 s
  behind is left alone. The long-pause test passes every time (15 runs or more), with a second case after hls.js has
  pulled the player forward once; Apple's player behaves the same where the page can make it.
- The Minor items, as the re-review suggests: ready only while cloudflared is alive and the start has not timed out
  (with a unit test of the exit seen before the last lines); cloudflared created inside the job with
  `PROC_THREAD_ATTRIBUTE_JOB_LIST` (`STARTUPINFOEX`, Windows 10 and later), every other behaviour of `tunnel run` kept,
  refusing as today if the attribute fails; a try overtaken while awaiting the import does nothing.

**Rulings of the follow-up**

- **R-f13 How far behind a player is counts from the end of what it may seek to; it moves to hls.js's own live
  position (for Apple's player, 3 s short of that end), never outside that range or backwards, and only once it has
  played.** hls.js's latency is stale after a pause (it updates only while playing); its live position is where it
  starts and pulls to. *Cost if wrong:* if Safari's seekable range ends 3 target durations short of the edge, Apple's
  player comes back about 6 s behind; the owner's iPhone check shows it.
- **R-f14 "Smoothly": the same player, no Reconnecting…, no wait for sound: a seek as play begins, into what hls.js has
  already buffered (it buffers to the edge while paused); not a faster playback rate, which would play the mix audibly
  fast for many seconds.** Chromium answers the seek with `waiting` and `playing` in the same instant (one stall in the
  test readout; the stall rule never fires). *Cost if wrong:* the listener hears the music jump forward as it resumes.
- **R-f15 Every stop of the player, and so every start, counts a try; the start allowance still runs during the
  download,** so a download that hangs or fails is still answered. *Cost if wrong:* on a very slow first load the page
  says Reconnecting… while hls.js arrives, and may join again (the unused session has lapsed: nobody counts twice).
- **R-f16 Ready needs `exitCode` and `signalCode` null and the time limit not reached; a `stop()` during a start is left
  as it was** (Go Live ignores a start it no longer waits for). *Cost if wrong:* a cloudflared that ends just after
  registering may show as a failed start (Try again) instead of a dropped link made again by itself.
- **R-f17 No fallback to `AssignProcessToJobObject` (Electron 45 runs only on Windows 10 and later), and the new process
  is checked to be in the job (`IsProcessInJob`), else ended before it runs and refused.** The start returns its refusal
  (the same line and exit code), so two Windows-only unit tests run in CI's Windows job. *Cost if wrong:* R-f12's.

**Left to CI, the Windows runner and the owner:** the two `tunnel.rs` tests run only in CI's Windows job; the runner's
kill test still proves `tunnel run`; Firefox runs the new browser tests only in Linux CI; Apple's player's catch-up only
the owner's iPhone check can show.

## What the Windows runner showed

- **Run 46575609094 (#79):** Cloudflare refused, with a 403, a request through the tunnel that carried a `CF-Connecting-IP` header set by the test itself. The tunnel test now sends only the forwarded headers Cloudflare lets a client set (`X-Forwarded-For`, `Forwarded`), and the Wi-Fi test sends all four kinds and checks MiniDJ's data folder for them; a 429 from Cloudflare is waited out (20, 40 and 60 s) instead of failing the test (c13fd3d, R-c-t1).
- **Run 46579372820 (#87):** a request to a brand-new trycloudflare name could fail to resolve for a few seconds, so the test retries it every 3 s (c5708e8).
- **Runs 46597875052 (#103) and 46600895661 (#104):** cloudflared "outliving" a killed MiniDJ (runs 46579372820 and 46593726141) was the test's mistake. The process the test tool starts is the launch's wrapper, with MiniDJ's main process as its child, and the test had killed the wrapper. It now kills MiniDJ's own main process (asked from inside it): cloudflared was gone 167 ms later in run #104 (9705012, R-c-t3). R-s7's fallback, the helper's job (R-f12, R-f17), stays as a second guard. *Cost if wrong:* none beyond the Rust work already done (R-c-s4).
- **The green run:** Windows proofs run 46608218623 (#108) and CI run 46608218741 (#171), both on 0a1349e. `docs/windows-proofs.md` has the figures.
- **Runs 46688754993 (#109) to 46708015548 (#111):** Cloudflare's brand-new links took 10 to 30 s to load from the runner (1 to 2 s in #108), and in #111's fresh leg, on main, more than 60 s, which failed the test. The page and the request through the tunnel now get up to 3 minutes each, every failed load says why, and the test has 10 minutes in all (R-c-pr3). The README and the checklist tell friends to wait a minute and reload; checking that a link opens before MiniDJ shows it is left for the next build (R-c-pr4).
