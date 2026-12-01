> Replaced entirely by 2026-12-01-minidj-streaming.md, which builds on the design 2026-12-01-minidj-streaming-design.md.

# MiniDJ Streaming (Go Live) Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Build 1 step 6: Go Live makes a `trycloudflare.com` link; anyone who opens it gets a page with a play button and a volume slider and hears the mix in high quality, and it keeps playing in a background tab. A setting also shares the page on the local network. The DJ's IP address is never exposed, and MiniDJ never shows or keeps a listener's.

**Architecture:** The engine core copies the program bus (after the limiter) into a broadcast ring; an encoder worker in the engine window encodes it with WebCodecs as Opus in 20 ms packets, and the engine host passes them to the main process. There a small HTTP server (Node's `http` plus the `ws` package) serves the listener page and sends every listener the same packets over a WebSocket, or in short ordinary requests when a WebSocket will not stay open. Go Live starts the bundled `cloudflared` as a quick tunnel to that server. The listener page decodes the packets with a bundled WebAssembly Opus decoder, keeps about a second in a JavaScript elastic buffer, and plays through an `<audio>` element fed by a `MediaStreamAudioDestinationNode`, so the browser treats it as music, on the plain-`http` local-network link too.

**Tech Stack:** As before, plus `ws` (WebSocket server, MIT) and `opus-decoder` (WebAssembly Opus decoder for the listener page, MIT), each pinned to an exact version. `cloudflared` (Apache-2.0) fetched at build time with a pinned SHA-256, as `scripts/fetch-vendor.mjs` does for VB-CABLE.

**Spec:** `docs/superpowers/specs/2026-11-27-minidj-design.md`, sections 2 (goal 9 and the anti-goals on IP addresses and background tabs), 3 (Cloudflare's limits), 5 "Going live", 6, 7 "Streaming", 9. It builds on `2026-11-30-minidj-tape-loops-effects.md` (the engine chain, Task 8 there).

## Global Constraints

- **Opus at 256 kbps stereo, 48 kHz by default; settings offer 128, 192, 256, 320 and 510.** 20 ms packets. Every listener receives the same packets.
- **The stream is the program bus after the limiter**: the Spotify channel (and later the decks) after their controls, loops and effects. Windows' volume does not affect it.
- **Listener cap 25 by default**, changeable (1 to 100). The Go Live panel shows the upload a full room would use.
- **The link is a new `trycloudflare.com` address each time.** Go Live starts the tunnel, shows the link and copies it to the clipboard. Stop ends the stream and closes the tunnel. If the tunnel cannot start, MiniDJ says why and offers the local-network link. A leftover `cloudflared` from a crash is ended at the next start.
- **The server is bound to the local machine** (`127.0.0.1`), and to every interface only while local-network sharing is on. It serves nothing but the listener page and the audio.
- **Listener addresses**: MiniDJ never reads a listener's address (the socket's remote address, `X-Forwarded-For`, `CF-Connecting-IP`, `True-Client-IP`, `Forwarded`, `X-Real-IP`) into anything it shows, logs or saves. A test checks that none appears in the app's state, logs or files.
- **The listener page** loads nothing from anywhere except the DJ's link. Nothing plays until the listener presses play. Play starts the audio after about a second. The volume slider is theirs and is remembered in that browser. It keeps playing in a background tab: nothing in its receive-decode-play chain depends on timers or drawing. If the connection drops, it reconnects by itself; if the stream has ended, or the room is full, it says so. Current Chrome, Edge, Firefox and Safari.
- The page holds about **one second** of audio and plays it through an elastic buffer like the Spotify input's. A listener who falls too far behind skips forward to live; a listener whose connection cannot keep up has packets dropped for them alone.
- The DJ name and the listener count travel on the same connection. The DJ name is a setting, `MiniDJ` by default — never the Windows user name.
- The repository is public: `cloudflared` is fetched at build time (pinned version and SHA-256) and never committed; `vendor/bin/` is git-ignored. Its licence ships beside it.
- Spotify must never be silent because MiniDJ is closed, crashed, frozen or unhealthy (unchanged). Test hooks only in test mode (`MINIDJ_TEST=1`). App tests through `tests/support/launch.ts`, at least about 2 s of timing margin, the app closed in `finally`. Plain-words documents; runner results with run numbers. Commit after every task with the session's attribution lines; no model names.

## Review Focus

1. **The tunnel program is missing, blocked by antivirus, or prints no address within 30 s** (Cloudflare down, no internet, a captive portal). Expected: Go Live says why in plain words, ends the helper, offers the local-network link; nothing hangs; MiniDJ keeps playing. Pinned in Task 4.
2. **The DJ quits, crashes or stops while listeners are connected.** Expected: on Stop or Quit the page says the stream has ended; after a crash it reconnects for a while and then says so; the `cloudflared` process never outlives MiniDJ by more than the next start. Pinned in Tasks 4 and 6.
3. **A listener on a slow connection, or one whose tab is hidden for minutes.** Expected: no growth of memory on the DJ's side (their queue is capped, packets dropped for them alone), and the hidden tab keeps playing; on its return it is at most about a second behind. Pinned in Tasks 3 and 7.
4. **The 26th listener, and a listener count that must not drift** (sockets closed by the network without a close frame, polling listeners that just stop polling). Expected: "The room is full" for the 26th; the count comes back down within about 10 s of a listener vanishing. Pinned in Task 3.
5. **Requests that carry a listener's address in headers, through the tunnel and on the LAN.** Expected: the address appears nowhere in state, log, settings or any file under the data folder. Pinned in Task 6.

## File Structure

```
src/engine/encoder.worker.ts      reads the broadcast ring, encodes Opus with WebCodecs, posts packets
src/engine/core.ts, host.ts       broadcast ring on demand; packets to the main process
src/stream/packets.ts             packet framing for the WebSocket and for polling (shared by server and page)
src/stream/elastic.ts             the page's elastic buffer and resampler (plain TS, tested offline)
src/main/stream/packetRing.ts     the last 10 s of packets, by sequence number
src/main/stream/server.ts         HTTP + WebSocket server: page, /ws, /packets, /info; cap, count, drops
src/main/stream/tunnel.ts         cloudflared: start, read the address, stop, leftover cleanup
src/main/stream/goLive.ts         the Go Live state machine tying engine, server and tunnel together
src/main/windows/liveWindow.ts    the Go Live panel window
src/renderer/live/                the Go Live panel page
src/renderer/listen/              the listener page (built as its own entry, served by the server)
src/shared/state.ts, settings.ts  live state; stream settings
scripts/fetch-vendor.mjs, vendor/vendor.lock.json   cloudflared, pinned
electron-builder.yml              resources/bin/cloudflared.exe and its licence
tests/support/fake-cloudflared.mjs  a stand-in tunnel for tests on any platform
```

---

### Task 1: Packet framing, the packet ring and the page's elastic buffer

**Files:** Create `src/stream/packets.ts`, `src/main/stream/packetRing.ts`, `src/stream/elastic.ts`; tests `tests/unit/stream/packets.test.ts`, `tests/unit/main/packetRing.test.ts`, `tests/unit/stream/elastic.test.ts`.

**Interfaces:**
- `packets.ts`: `encodeWsPacket(seq: number, opus: Uint8Array): Uint8Array` = 4-byte big-endian `seq` then the Opus bytes; `decodeWsPacket(b: ArrayBuffer): { seq: number; opus: Uint8Array } | null` (null under 5 bytes); `encodePollBody(packets: { seq: number; opus: Uint8Array }[]): Uint8Array` = for each, 4-byte `seq`, 2-byte length, bytes; `decodePollBody(b: ArrayBuffer): { seq: number; opus: Uint8Array }[]` (stops at a truncated record). Control messages are JSON text frames: `{ type: 'hello', dj, listeners, kbps }`, `{ type: 'info', dj, listeners }`, `{ type: 'ended' }`, `{ type: 'full' }`; `parseControl(text: string): Control | null`.
- `PacketRing`: `constructor(capacity = 500)` (10 s); `push(opus: Uint8Array): number` returns the new `seq` (from 1); `after(seq: number, max = 100): { seq; opus }[]` (oldest first; a `seq` older than the ring holds returns from the ring's oldest); `latest: number` (0 before any).
- `ElasticPlayer` (no DOM, plain math): `constructor(o: { sampleRate: number; targetSeconds?: number /* 1 */ ; maxSeconds?: number /* 2.5 */ })`; `push(l: Float32Array, r: Float32Array): void` (decoded frames as they come); `pull(frames: number, l: Float32Array, r: Float32Array): number` (fills with resampled frames at a ratio within 1 ± 0.005 that steers the fill to the target; silence while it first fills to the target; returns frames that were real audio); `fillSeconds: number`; when the fill passes `maxSeconds` it drops the oldest audio down to the target (the listener skipped to live) and counts `skips`; when it runs dry it counts `underruns` and fills to the target again.

- [ ] **Step 1: Failing tests** — framing round trips (seq 0, 1, 2^32 − 1; empty and 1500-byte Opus; truncated poll bodies keep the whole records before the cut); the ring's `seq` order, wrap after 500, `after()` with a too-old `seq`; the elastic player: a 440 Hz tone pushed in 960-frame packets at 1.0004× the pull rate (a listener's clock 400 ppm slow) for 10 minutes of simulated time keeps `fillSeconds` within 1 ± 0.2 after the first 10 s with zero underruns and the output's 440 Hz level within 0.1 dB of the input's; the same at 0.9996×; a 3 s burst then nothing → one skip and the fill back near 1 s; a stall of 2 s → one underrun, then refills; the output never jumps (largest sample-to-sample change under 1.05× the input's) across a skip, an underrun or a ratio change.
- [ ] **Step 2–4:** run (FAIL) → implement → run (PASS).
- [ ] **Step 5: Commit** — "Add packet framing, the packet ring and the listener's elastic buffer"

---

### Task 2: The engine encodes the broadcast bus

**Files:** Create `src/engine/encoder.worker.ts`; modify `src/engine/protocol.ts`, `src/engine/core.ts`, `src/engine/host.ts`, `src/preload/engine.ts`, `src/main/bus.ts`; tests `tests/unit/engine/core.test.ts`, `tests/app/stream.spec.ts` (new).

**Interfaces:**
- `ToCore` gains `{ t: 'broadcast'; ring: RingHandles | null }`: the core writes every output frame, after the limiter, into the ring while one is attached (and nothing when not; no allocation).
- `EngineCommand` gains `{ cmd: 'broadcast'; kbps: number | null }` (`null` stops): the host makes a ring of 2 s, attaches it, and starts `encoder.worker.ts`, which reads it in 960-frame chunks, encodes with `AudioEncoder({ codec: 'opus', sampleRate: 48000, numberOfChannels: 2, bitrate: kbps * 1000, opus: { frameDuration: 20000 } })` and posts each chunk's bytes back; the host batches them to the main process at least every 100 ms through the bridge's new `sendPackets(packets: Uint8Array[])`. The bus emits `'packets'` with them.
- A `kbps` outside 128, 192, 256, 320, 510 is treated as 256.

- [ ] **Step 1: Failing tests** — the core writes post-limiter frames to an attached broadcast ring (a tone in, the same tone, limited, in the ring; nothing written without a ring); the app test: with the fake microphone playing the test signal, `broadcast` at 256 makes `'packets'` arrive at 50 ± 3 packets a second for 5 s, average size 640 ± 80 bytes (256 kbps), and `broadcast null` stops them within 1 s; at 128 the size is 320 ± 50 bytes.
- [ ] **Step 2–4:** run (FAIL) → implement → run (PASS); full check.
- [ ] **Step 5: Commit** — "Encode the program bus as Opus in 20 ms packets for the stream"

---

### Task 3: The stream server

**Files:** Create `src/main/stream/server.ts`; add `ws` (exact version) to `package.json`; test `tests/unit/main/streamServer.test.ts`.

**Interfaces:** `class StreamServer extends EventEmitter { constructor(o: { pageDir: string; testMode?: boolean }); start(): Promise<{ port: number }>; setLan(lan: boolean): Promise<{ lanPort: number } | null>; stop(): Promise<void>; push(opus: Uint8Array): void; setInfo(o: { dj: string; cap: number; kbps: number }): void; end(): void; readonly listeners: number }` — emits `'listeners'` with the count when it changes. `start()` listens on `127.0.0.1` on a free port (the tunnel's target); `setLan(true)` opens a second listener on every interface on a port of its own, sharing the same routes, sockets, cap and count, and `setLan(false)` closes it (its sockets with it). In test mode the page is served with `<meta name="minidj-test" content="1">` added, which is what lets it expose its test statistics.
- Routes: `GET /` → the listener page's `index.html` from `pageDir`; `GET /assets/<file>` → files under `pageDir/assets` only (no `..`, no other path); `GET /ws` → WebSocket; `GET /packets?after=<seq>&id=<session>` → `application/octet-stream` poll body of the packets after `seq` (waits up to 400 ms for one; 204 when none); `GET /info` → `{ dj, listeners, live }`; anything else 404 with an empty body. Every response: `Cache-Control: no-store`, `X-Content-Type-Options: nosniff`, `Referrer-Policy: no-referrer`, and for the page a `Content-Security-Policy` of `default-src 'self'; connect-src 'self'; media-src 'self' blob:; script-src 'self' 'wasm-unsafe-eval'; style-src 'self'; img-src 'self' data:`.
- A new WebSocket gets `hello`, then the last second of packets (50), then every new one. Its queue is capped at 2 s: when `bufferedAmount` exceeds 2 s of packets, new packets are dropped for that listener until it drains below 1 s. Pings every 5 s; a socket that has not answered two in a row is closed. When the count of listeners (open sockets plus polling sessions seen within 5 s) is at the cap, a new socket gets `full` and is closed; a new polling session gets 503 with `{ "full": true }`. `end()` sends `ended` to every socket and makes `/packets` return 410 until the next `start`.
- The server never reads a request's remote address or address headers; a test feeds requests with those headers set to a marker and checks the server's state (`listeners`, every emitted event, everything it logs through a log option) carries no marker.

- [ ] **Step 1: Failing tests** (a real server on a free port, `ws` clients) — the routes and their headers; 404 for `/../package.json`, `/assets/../index.html`, `/x`; `hello` then 50 back packets then live ones in order; the cap (25 sockets, the 26th gets `full`, polling 503); the count falls to 0 within 7 s of 3 sockets vanishing without a close frame (destroy their TCP sockets) and within 6 s of a polling session stopping; a socket that stops reading has packets dropped (its queue never above 2 s) while another socket receives every packet; `end()` → `ended` and 410; `setLan(true)` gives a port that answers on this machine's private address, and its listeners count with the loopback ones; `setLan(false)` closes it; the address markers appear nowhere.
- [ ] **Step 2–4:** run (FAIL) → implement → run (PASS).
- [ ] **Step 5: Commit** — "Add the stream server: the listener page, WebSocket and polling, the cap and the count"

---

### Task 4: The tunnel

**Files:** Create `src/main/stream/tunnel.ts`, `tests/support/fake-cloudflared.mjs`; modify `scripts/fetch-vendor.mjs`, `vendor/vendor.lock.json`, `electron-builder.yml`, `.gitignore` (if `vendor/bin` needs it); tests `tests/unit/main/tunnel.test.ts`.

**Interfaces:**
- `parseTunnelUrl(line: string): string | null` → the first `https://<name>.trycloudflare.com` in a line (name: letters, digits, hyphens), else null.
- `class Tunnel { constructor(o: { program: string; pidFile: string; spawn?: SpawnLike; kill?: (pid: number) => void; alive?: (pid: number) => boolean; isOurs?: (pid: number) => boolean }); start(localUrl: string, limitMs = 30000): Promise<{ url: string } | { error: 'missing' | 'failed' | 'timeout'; detail: string }>; stop(): Promise<void>; cleanUpLeftover(): void }` — `start` runs `<program> tunnel --no-autoupdate --url <localUrl>`, reads its standard error and output line by line for the address, writes the child's pid to `pidFile`, and gives up (killing the child) after `limitMs`; `stop` kills it (on Windows `taskkill /PID <pid> /T /F`) and deletes `pidFile`; `cleanUpLeftover` kills the pid in `pidFile` if it is still running and is ours (on Windows: its executable is `<resources>\bin\cloudflared.exe`; in tests, `isOurs`), then deletes the file. The address is never written to the log; the log says `Go Live: the tunnel is up` / `… could not start: <reason>`.
- `fetch-vendor.mjs` also fetches `cloudflared` **2026.8.0** for Windows amd64 from `https://github.com/cloudflare/cloudflared/releases/download/2026.8.0/cloudflared-windows-amd64.exe` with SHA-256 `82781b3ba8cb66c0f8fbc7d34974bc4bd8eb1fcc76f27badb97eb4cc7060f5ad` (as published in that release's notes) into `vendor/bin/cloudflared.exe`, and its `LICENSE` from `https://raw.githubusercontent.com/cloudflare/cloudflared/2026.8.0/LICENSE` (its hash pinned on the first green runner fetch and recorded as an amendment) into `vendor/bin/cloudflared-LICENSE.txt`; a mismatch is refused as for VB-CABLE. `electron-builder.yml` ships both under `resources/bin/`.
- The fake: `fake-cloudflared.mjs` prints, to standard error, the lines `INF Requesting new quick Tunnel on trycloudflare.com...` and `INF |  https://test-<random>.trycloudflare.com  |` after 300 ms, then stays alive until killed; with `FAKE_CLOUDFLARED=silent` it prints nothing; with `FAKE_CLOUDFLARED=die` it exits 1 at once.

- [ ] **Step 1: Failing tests** — `parseTunnelUrl` on real cloudflared output lines (the banner box line, a log line with the URL, lines without one, an `http://` URL, a non-trycloudflare host); `start` with the fake: the URL; with `silent` and a 1 s limit: `timeout`, the child killed; with `die`: `failed`; a missing program: `missing`; `stop` kills it and removes the pid file; `cleanUpLeftover` kills a leftover that is ours and leaves one that is not.
- [ ] **Step 2–4:** run (FAIL) → implement → run (PASS). `node scripts/fetch-vendor.mjs` is run only on the runner (the build machine here cannot reach GitHub's downloads); check its new code by reading and by a unit test of its hash check if it has one.
- [ ] **Step 5: Commit** — "Run cloudflared as a quick tunnel, read its address, and end a leftover one"

---

### Task 5: The listener page

**Files:** Create `src/renderer/listen/index.html`, `src/renderer/listen/main.ts`, `src/renderer/listen/listen.css`, `vite.listen.config.ts` (the page built on its own, with relative asset paths, to `out/listen/` — `index.html` and `assets/` — so the server's `pageDir` holds nothing but the page); `npm run build` runs it after `electron-vite build`, and `electron-builder.yml` packs `out/**` as now; add `opus-decoder` (exact version); tests `tests/browser/listen.spec.ts` (a Playwright test that runs in plain Chromium, with its own `playwright.browser.config.ts` and an `npm run test:browser` script), `tests/support/opusFixture.ts`.

**Interfaces:**
- The page: `MINIDJ LIVE`, the DJ name and `N listening`, a `PLAY` button, a volume slider (0 to 100, remembered in `localStorage` under `minidj-listen-volume`, default 80), a small level meter, and one status line: `Press play`, `Connecting…`, `Playing`, `Reconnecting…`, `The stream has ended`, `The room is full`. `data-testid`s: `play`, `volume`, `status`, `dj`, `count`, `meter`.
- Chain: WebSocket `/ws` (or, after two failed WebSocket tries in a row or a socket that opens but delivers nothing for 3 s, the polling loop on `/packets`, each request made when the last one answers) → `opus-decoder` → `ElasticPlayer` (Task 1) → on each packet, as many 960-frame `AudioBuffer`s as `pull` gives, each `AudioBufferSourceNode` started at the exact end of the last → a `GainNode` (the slider) → `MediaStreamAudioDestinationNode` → an `<audio>` element's `srcObject`, played on the PLAY press. Scheduling happens on packet arrival, never on timers; only the meter uses `requestAnimationFrame`. When the scheduled audio is more than 1.5 s ahead, it pulls nothing (the elastic buffer holds the rest).
- Reconnects after a drop: at once, then after 1, 2, 4, 8 s (timers are acceptable here: there is no audio then); after `ended`, it stops and says so.
- Only when the served page carries `<meta name="minidj-test" content="1">` (a server started in test mode), the page exposes `window.__listen = { framesPlayed, underruns, skips, levels: { leftDb440, rightDb620 }, bytesPerSecond, transport: 'ws' | 'poll' }`.
- The browser tests run headed Chromium under `xvfb-run` (as the app tests do), and the background-tab test asserts the listener page's `document.visibilityState` is `hidden` while the other page is in front, so it proves its own condition.
- `opusFixture.ts`: makes Opus packets of the test signal (`tests/support/wav.ts`'s tones, 440 Hz left and 620 Hz right) at a given bitrate by running WebCodecs' `AudioEncoder` in a Playwright Chromium page, cached under `test-results/`.

- [ ] **Step 1: Failing tests** (`tests/browser/listen.spec.ts`, a `StreamServer` fed from the fixture at real time):
  - over the WebSocket: after PLAY, within 3 s `framesPlayed` rises, `leftDb440` and `rightDb620` are each within 3 dB of the fixture's level and the other side's tone is more than 30 dB down (stereo kept), `bytesPerSecond` is within 10 % of the bitrate / 8, at 256 and at 128;
  - over polling (the page opened with the WebSocket route refused by the server): the same checks;
  - in a background tab: with the page playing, a second page is opened and brought to the front for 20 s; `framesPlayed` grew by at least 19 s worth and `underruns` stayed 0;
  - the volume slider's value survives a reload; `The room is full` with the cap at 0; `The stream has ended` after `end()`; `Reconnecting…` then `Playing` after the server restarts.
- [ ] **Step 2–4:** run (FAIL) → implement → run (PASS); `npm run test:browser` joins `npm run check` and the CI linux job.
- [ ] **Step 5: Commit** — "Add the listener page: Opus decoded in the page, an elastic second of buffer, played as media"

---

### Task 6: Go Live in the app

**Files:** Create `src/main/stream/goLive.ts`, `src/main/windows/liveWindow.ts`, `src/renderer/live/{index.html,main.tsx}`; modify `src/shared/state.ts`, `src/shared/settings.ts`, `src/main/bus.ts`, `src/main/index.ts`, `src/main/tray.ts`, `src/main/windows/hudWindow.ts`, `src/renderer/hud/Hud.tsx`, `src/main/testHooks.ts`; tests `tests/unit/main/goLive.test.ts`, `tests/unit/shared/settings.test.ts`, `tests/unit/main/tray.test.ts`, `tests/unit/main/hudMenu.test.ts`, `tests/app/stream.spec.ts`.

**Interfaces:**
- `Settings.stream = { kbps: 128 | 192 | 256 | 320 | 510 /* 256 */; cap: number /* 25, 1 to 100 */; lan: boolean /* false */; dj: string /* 'MiniDJ', 1 to 40 characters, trimmed */ }`.
- `AppState.live = { status: 'off' | 'starting' | 'live' | 'failed'; url: string | null; lanUrl: string | null; listeners: number; reason: string | null }` — `lanUrl` is `http://<this PC's first private IPv4 address>:<port>/` while sharing on the local network (the DJ's own address, never a listener's); `reason` is one of `The tunnel program is missing.`, `The tunnel could not start.`, `Cloudflare did not answer within 30 seconds.`.
- `GoLive`: `start()` → status `starting`; the server (if not running) on a free port, the engine's `broadcast` at the setting's kbps, the tunnel; on success `live` with the URL, which is copied to the clipboard; on failure `failed` with the reason, the server left running for the local-network link when `lan` is on (otherwise stopped). `stop()` → `end()` to listeners, the tunnel stopped, the broadcast stopped, the server stopped after 1 s, status `off`. The app's quit runs `stop()` as a shutdown step; the app's start runs `cleanUpLeftover()`.
- `AppCommand` gains `goLive`, `stopLive`, `copyLiveLink`, `showLivePanel`, `setStream` (a partial of `Settings.stream`).
- The tunnel program: `<resources>/bin/cloudflared.exe` on Windows; in test mode `MINIDJ_TUNNEL_PROGRAM` (with `node` when it ends in `.mjs`); elsewhere none (`missing`).
- The Go Live panel (a small framed window, 360 × 300, focusable): the status, the link with a Copy button, the LAN link when on, `N of 25 listening`, the quality choice, the cap, `A full room uses about X Mbit/s of upload` (`X` = kbps × cap / 1000, one decimal, plus 10 %), a LAN switch, and Go Live / Stop. The HUD's large footer shows `● LIVE N` (green) while live, and the HUD's menu and the tray gain `Go Live…` / `Stop the stream`, `Copy the link` (while live) and `Go Live panel…`.

- [ ] **Step 1: Failing tests** — `GoLive` with fakes (server, tunnel, engine): each path above and its state; settings sanitising; tray and menu items; the app test with the fake tunnel: `goLive` → status `live`, a URL, the clipboard holds it; a Playwright Chromium page opened at the app's local server address plays the test signal (both tones, as in Task 5), the HUD says `LIVE 1`; `stopLive` → the page says `The stream has ended`, status `off`, no fake `cloudflared` process left; and the address check: requests to the server with `X-Forwarded-For: 203.0.113.77`, `CF-Connecting-IP: 203.0.113.78`, `True-Client-IP: 203.0.113.79` and `Forwarded: for=203.0.113.80`, then a quit; the strings `203.0.113.` appear nowhere in the app state seen during the test, `minidj.log`, `settings.json` or any file under the data folder.
- [ ] **Step 2–4:** run (FAIL) → implement → run (PASS); full check.
- [ ] **Step 5: Commit** — "Go Live: the tunnel, the link, the panel, the LIVE mark and the listener count"

---

### Task 7: A real quick tunnel on the Windows runner

**Files:** Modify `.github/workflows/windows.yml` (the installer job fetches `cloudflared`; the installer's size check rises to 130 MB), `tests/app/windows-e2e.spec.ts`, the workflow's lists.

- [ ] **Step 1:** A new runner test in every leg (streaming needs no cable). In the managed legs a test tone is routed through the installed MiniDJ as the other tests route one, so the stream carries 440 Hz; in the declined leg MiniDJ has no input and streams silence, which still makes packets. `goLive` → within 45 s status `live` with a `trycloudflare.com` URL; Playwright's Chromium on the runner opens that URL, presses play, and within 15 s `framesPlayed` rises (and, in the managed legs, `leftDb440` is above −45 dB); MiniDJ's state says 1 listener; `stopLive` → the page says `The stream has ended` within 10 s and no `cloudflared.exe` is left running. The tunnel start is tried at most twice (Cloudflare's quick tunnels have no uptime promise); a second failure fails the test with cloudflared's last lines printed.
- [ ] **Step 2:** The LAN link: with `lan` on, the page at `http://<runner's private IPv4>:<port>/` plays too (the runner's own address, from the same machine).
- [ ] **Step 3:** Typecheck; list the tests; commit — "Prove a real quick tunnel with a listener on the Windows runner"

---

### Task 8: Hand-over (the controller, after the green run)

- [ ] Push; every job green on one commit.
- [ ] `README.md`: Go Live, the link and the panel, what listeners see, the local-network link and Windows Firewall's question, the quality and the cap, that listeners' addresses are not kept, that Cloudflare's quick tunnels have no uptime promise; `cloudflared` named with its licence. `docs/preview-checklist.md`: a friend on another network opens the link and hears the stream; it keeps playing while they game or watch a video; a friend on a phone reports whether it survives the screen turning off (Android and iPhone separately); the LAN link from a second device at home; the Firewall question; the quality choices audibly differ; the room-full message; Stop and Quit end it for listeners. `docs/windows-proofs.md`: the runner's tunnel results with run numbers. This plan's amendments.

## Rulings

- **R6.1 The page decodes with WebAssembly, not WebCodecs.** The local-network link is plain `http`, where browsers offer neither WebCodecs nor audio worklets nor shared memory; one decoder for every browser and both links. *Cost if wrong:* about 100 KB more page and a little more listener CPU than WebCodecs would take.
- **R6.2 The page's elastic buffer runs in JavaScript on packet arrival**, feeding scheduled `AudioBufferSourceNode`s into an `<audio>` element. *Cost if wrong:* a phone that suspends page scripts with the screen off stops the stream; that is on the owner's checklist, as the design says.
- **R6.3 `ws` for WebSockets** rather than hand-written framing. *Cost if wrong:* one more pinned dependency.
- **R6.4 The tunnel's address is not written to the log**; it is the DJ's own capability link and the log is shared with whoever gave the preview.
- **R6.5 cloudflared 2026.8.0**, the newest whose Windows checksum is published in its release notes as found on 2026-11-30. *Cost if wrong:* an older helper than the newest; Cloudflare's own update notes say quick tunnels keep working with it.
- **R6.6 Two failed WebSocket tries, or a socket that delivers nothing for 3 s, switch the page to polling** for the rest of that session. *Cost if wrong:* a listener whose WebSocket would have worked a little later polls, which costs a little more overhead.
- **R6.7 The upload estimate adds 10 %** to the audio bitrate for WebSocket and TCP overhead.

## Amendments made during execution

(None yet.)
