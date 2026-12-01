# MiniDJ streaming design: Go Live, the listener page and the local-network link

Date: 2026-12-01. Build 1, step 6. Status: ready to plan from. The owner asked for the work to go
ahead without being asked, so every choice that the design spec and the earlier plans left open,
or that later facts overturned, is made here as a ruling (R-s1 to R-s25, section 10; R-s18 to R-s25 answer the builder check, see "Builder check: answers"), each with
what it costs if it turns out wrong. No decision the owner made is changed.

Read with: the design spec, `2026-11-27-minidj-design.md` (sections 2, 3, 4 "How the link carries
audio", 5 "Going live", 6, 7 "Streaming", 9 and 13); the earlier streaming plan,
`plans/2026-11-30-minidj-streaming.md`, which this design replaces where section 7 says so; and the
controls-and-look plan, whose tokens in `src/renderer/hud/hud.css` every new surface uses.

## 1. Why

MiniDJ does three things (spec section 1), and the third is to let friends hear the mix through a
link. The owner tried the preview and said "broadcasting isn't set up". This step is what they are
waiting for. Today the music goes from Spotify through MiniDJ to the speakers, and nowhere else.

The owner set the bar in the spec: one button makes a link; anyone who opens it hears the mix in
high quality; it keeps playing while they game or watch something else; the DJ's IP address is not
exposed, and MiniDJ neither shows nor keeps a listener's. The model is the one the owner uses today,
a Cloudflare quick tunnel, so nobody hosts anything and each person who installs MiniDJ gets their
own link.

## 2. What success looks like

- The DJ presses Go Live (in the tray, the HUD's right-click menu or the Go Live panel). Within about
  ten seconds the link is on the clipboard, the panel shows it, and the HUD shows `LIVE 0`.
- A friend on another network opens the link on a phone, presses play and hears what MiniDJ plays
  within a few seconds. They lock the phone and keep hearing it: Safari on an iPhone, Chrome on
  Android. On a computer the stream keeps playing in a background tab while they game or watch a
  video.
- The HUD counts them, and the count comes back down within about ten seconds of someone leaving.
- Friends on the same Wi-Fi can use a second, local link the same way, with no internet in between.
- Stop ends it: the friends' pages say the stream has ended, the link stops working within seconds,
  and nothing MiniDJ started keeps running. The same after quitting, and after a crash.
- Throughout, the DJ hears exactly what they heard before: no click, no added delay, whatever the
  listeners do. Spotify is never silent because of anything the stream does.

What the tests hold the build to: Go Live to a working link within 30 s (usually under 10 s); play to
sound within 5 s; listeners hear the mix 3 to 5 s after the DJ; the count settles within 10 s; after
Stop the link stops serving within 10 s; after MiniDJ is killed, no tunnel program within 5 s.

## 3. Goals, non-goals, anti-goals

**Goals**

1. Go Live and Stop from the tray, the HUD's menu and a Go Live panel; the link copied when it is
   ready; a LIVE mark with the listener count on the HUD.
2. A public link through a Cloudflare quick tunnel, made by `cloudflared`, which the build fetches
   with a pinned checksum.
3. A listener page served by MiniDJ: play, volume, the DJ name, the listener count and plain status
   messages; it keeps playing in a background tab and on a locked phone.
4. A local-network link ("the Wi-Fi link" on screen), off by default, for friends at home.
5. The quality, the room size (listener cap), the DJ name and the Wi-Fi switch, with the upload a
   full room would use.
6. Tests at every level, including a real quick tunnel with a real listener on the Windows runner.

**Non-goals (not in this step)**

- Accounts, passwords, or Cloudflare's email-protected quick tunnels. Chat, requests, reactions, a
  list of who is listening.
- Recording (step 7). The audio tap is built so that recording adds its own beside it.
- The settings window (step 7). Until it exists, the stream settings live in the Go Live panel.
- A fixed link or the owner's own domain (spec 12.6). Track names on the page (spec 12.1).
- A key for Go Live, QR codes, a public directory, video. Microphone or game sound in the stream,
  which the owner ruled out.
- A different quality per listener. Listening in step with the DJ's voice chat.

**Anti-goals: any of these makes it a failure, even if it works**

- A listener's address, or anything Cloudflare forwards about a listener, in MiniDJ's state, log,
  settings or any file. The link itself in the log.
- The DJ's own sound changed in any way by the stream: by a slow or stuck listener, by many
  listeners, by a failing tunnel, by a crashed encoder.
- Spotify silenced, or routing disturbed, by anything the stream does.
- A public link that keeps working after Stop, after quitting or after a crash, beyond the few
  seconds of ending. A `cloudflared` left running.
- Go Live starting by itself: at start-up, after a crash, after an update. Only the DJ starts it.
- The HUD saying LIVE while nothing reaches listeners, without saying that something is wrong.
- A listener page that loads anything from anywhere but the DJ's link.
- A listener able to reach the DJ's PC directly, or the Wi-Fi link reachable from outside the home
  network.
- A page that stops when the phone locks, in Safari on an iPhone or Chrome on Android.
- `cloudflared`, VB-CABLE or `.superpowers/` committed to the public repository.

## 4. Constraints

- **Spotify first.** Spotify must never be silent because MiniDJ is closed, crashed, frozen or
  unhealthy. The stream shares no code with routing, the cable or the guard; its faults are caught
  where they happen; nothing it does waits on the engine's audio or delays the shutdown step that
  gives the music back to the speakers.
- **The engine.** The stream is the program bus after the limiter: exactly what the DJ hears, with
  Windows' volume playing no part (spec 5). The engine plays the cable through an elastic buffer
  that follows the speakers' clock (`src/dsp/elastic.ts`), so the program bus, and with it the
  stream, runs on the output device's clock. Each listener's player runs on its own clock; that
  difference is absorbed at the listener's end, never by touching the engine's elastic buffer. The
  audio thread never waits for the stream and creates no objects for it in steady state.
- **The tunnel.** Quick tunnels have a new address every time, no uptime promise, at most 200
  requests in flight (a 429 answer beyond that), and no server-sent events; long streamed responses
  are not dependable through them. They refuse to start where the user has their own
  `.cloudflared` configuration file. `cloudflared` switched its own update timer on in 2026.10.6,
  and only from 2026.11.1 can a quick tunnel fall back to HTTP/2 on networks that block UDP.
- **Browsers.** Current Chrome, Edge, Firefox and Safari on computers; Safari on iPhone and iPad;
  Chrome on Android. On an iPhone, page scripts and the page's own audio processing (Web Audio) are
  suspended when the screen locks or Safari goes to the background, while Safari's own media player
  carries on. iPhone browsers other than Safari, and web apps added to the home screen, stop their
  sound in the background.
- **Codec.** Whatever the stream is encoded as must play in every browser above, an iPhone's own
  player included, and must be both encoded and played by the tests on Linux: Playwright's Chromium,
  which the tests use, plays MP3 but not AAC, and on Linux the engine has no AAC encoder. "High
  quality" (spec goal 9) means 256 kbps by default.
- **Latency.** Not critical: the friends are not in the room. A few seconds behind the DJ is fine
  (R-s4). The DJ's own sound gets no added delay.
- **Bandwidth.** Every listener costs the DJ upload: the bitrate plus about 10 % (the earlier plan's
  R6.7, which holds). 25 listeners at 256 kbps use about 7.0 Mbit/s.
- **CPU.** One encoder for all listeners. More listeners cost upload, not processor time.
- **Privacy.** A listener's address is never read: not the socket's, nor `CF-Connecting-IP`,
  `X-Forwarded-For`, `True-Client-IP`, `Forwarded`, `X-Real-IP` or `CF-IPCountry`. The user's name
  never appears in state, logs or files. The links are never logged.
- **The public repository.** `cloudflared` is fetched at build time and refused if its SHA-256 is
  not the pinned one; it is never committed (`vendor/bin/` is already git-ignored), and its licence
  ships beside it. New npm dependencies are pinned to exact versions, their licences in the app.
- **Project rules.** Test hooks only in test mode (`MINIDJ_TEST=1`). App tests launch through
  `tests/support/launch.ts`, keep at least about 2 s of timing margin and close the app in
  `finally`. Everything in `src/` runs and passes on Linux with the tunnel program absent or faked.
  Documents for the owner in plain words; runner results in `docs/windows-proofs.md` with their run
  numbers. No model names in code, comments, documents or test names.

## 5. Approaches

Three ways were weighed. A fourth, WebRTC, falls at once: its sound flows directly between the DJ's
PC and each listener, so each sees the other's IP address, which the owner ruled out (spec section 4).
Avoiding that needs a relay server that someone hosts, and a quick tunnel cannot carry it.

| | A. Opus packets over a WebSocket, decoded in the page (the earlier plan) | B. One endless MP3 stream into an `<audio>` element (internet radio) | C. A live playlist of short MP3 segments (HLS) played by the browser's own player (**chosen**) |
| --- | --- | --- | --- |
| How it works | A worker in the engine window encodes 20 ms Opus packets with WebCodecs; main sends them to every listener over a WebSocket, with short requests as a fallback; the page decodes them with a WebAssembly decoder, keeps an elastic second in JavaScript and plays it through Web Audio into an `<audio>` element. | The encoder's output goes to each listener in one HTTP response that never ends; the page makes it an `<audio>` element's source. | A worker in the engine window cuts MP3 into segments of about a second; main serves a playlist of the last few and the segments themselves, from memory; the page gives the playlist to the browser's own player: Apple's on Safari and iPhone, hls.js (through Media Source) elsewhere. |
| Phone, screen locked | Fails on iPhone: the whole chain is page script and Web Audio, which iPhone suspends. Unproven on Android. | Works, as radio streams do. | Works on iPhone: Safari's player fetches the segments itself, with no page script. Android: hls.js in a tab that is playing sound. |
| Through a quick tunnel | Needs a WebSocket, which quick tunnels do not document, or the polling fallback. | Fails or stutters: an endless response is the server-sent-events case that quick tunnels do not pass. | Ordinary short requests only. |
| Delay behind the DJ | About 1 s | 2 to 10 s, depending on the browser | 3 to 5 s |
| The DJ's side | A WebSocket server: a queue, drops and pings per listener, plus the polling route | A queue and backpressure per listener, a burst on connect | A playlist and files from memory: a slow listener slows only their own downloads |
| Clock drift | The page's own elastic buffer and resampler | Unmanaged: buffers grow or run dry | The player's live edge: it moves forward, or waits a moment |
| Codec | Opus, 128 to 510 kbps, the best quality per bit | MP3 or AAC | MP3, 128 to 320 kbps |
| New parts | `ws`, a WebAssembly Opus decoder, packet framing, an elastic buffer | An MP3 encoder | An MP3 encoder (LAME), hls.js, a playlist and timestamp writer |

**Chosen: C** (R-s1, R-s2). It is the only one that meets all three of the owner's conditions at once,
on every device the friends have: it passes a quick tunnel, it keeps playing with the phone locked,
and listeners talk only to Cloudflare. It also has the smallest DJ side: no connection is held open
per listener, nothing is queued per listener, and a slow listener cannot reach anything upstream of
their own download. Its costs are a delay of 3 to 5 s instead of about 1 s, MP3 instead of the Opus
codec (a little less quality per bit, 320 kbps at most), and two pinned dependencies.

## 6. How it works

### 6.1 The path of the sound

```
engine window (hidden)                                     main process
  audio thread:                                              GoLive: the state, the links, the clipboard
    cable → music channel → program bus (limiter) → speakers SegmentStore: 60 s of segments, the playlist
                                          └→ stream tap ring StreamServer:
  stream worker: ring → MP3 encoder                            127.0.0.1:<free port>  ← cloudflared ← Cloudflare ← listeners
    → segments of 1.008 s ───────── IPC ───────────────→       <private IPv4>:47474   ← listeners on the same Wi-Fi
                                                             Tunnel: runs cloudflared and reads the link
```

### 6.2 The tap

- In `EngineCore.process` (`src/engine/core.ts`), right after `this.bus.process(...)`, the frames
  that go to the speakers are also written into a stream ring while one is attached, with
  `RingWriter` from `src/shared/ring.ts`. The write never waits: whatever does not fit is dropped and
  counted in a number field that the core's state reports (`tapDropped`). The writer is made when the
  ring is attached, as `setInput` makes its reader; the steady state creates no objects. With no
  ring attached, the tap does nothing.
- Mute, clutch, EQ and filter reach the stream exactly as they reach the speakers. The tap adds no
  delay to what the DJ hears.
- The message is `ToCore { t: 'tap'; name: 'stream'; ring: RingHandles | null }`. Recording
  (step 7) adds `name: 'record'` to the same message, so the recording plan's rename of a
  `broadcast` message is no longer needed.
- The ring holds 2 s. The host (`src/engine/host.ts`) takes a new
  `EngineCommand { cmd: 'stream'; kbps: 128 | 192 | 256 | 320 | null }`: it makes the ring, attaches
  it and starts the stream worker; `null` detaches it and ends the worker. `EngineConfig` gains
  `stream: { kbps } | null`, so an engine window that the engine keeper makes again goes on encoding
  without being told (R-s5).

### 6.3 The encoder and the segments

- `src/engine/stream.worker.ts` reads the ring and encodes MP3 (MPEG-1 Layer III): 48 kHz, stereo
  (the encoder's joint stereo), constant bitrate at the chosen kbps. At 48 kHz an MP3 frame holds
  1152 samples (24 ms) and, at a constant bitrate, is always the same size: 768 bytes at 256 kbps.
- It groups 42 frames (1.008 s) into a segment and posts `{ epoch, bytes }` to the host, which
  forwards it to main through the bridge's new `sendSegment`; the bus emits `'segment'`. `epoch`
  changes each time an encoder starts. The worker transfers the bytes and keeps nothing. An encoder
  error ends the worker, and the host starts a new one after 1 s (a new epoch). Nothing the worker
  does can reach the audio thread: the ring fills and drops instead.
- The encoder is LAME (LGPL) compiled to WebAssembly, from a pinned npm package (R-s18). The first
  choice is `wasm-media-encoders` (an MIT wrapper whose MP3 encoder is LAME); the builder vets the
  exact version: it must run in a browser worker and in Node (for the tests' fixtures) and ship its
  `.wasm` as a separate file. The `.wasm` is shipped as a separate file next to the app's code, never
  inlined into a JavaScript bundle, so that a user can replace it; it is served over `app://` with
  `application/wasm` and the engine window's existing cross-origin isolation headers. The installer
  carries LAME's licence text and a third-party notice, and the README's "Third-party software" lists
  it with a link to its source. If no such package passes vetting, the fallback is `lamejs` (LGPL,
  pure JavaScript) as a separate, unbundled script file under the same notice. No GPL code. The
  worker reaches the encoder only through one interface, so swapping it touches nothing else.
- The worker reads the program bus copy from the 2 s ring (6.2). If it falls more than 1 s behind
  (half the ring), the oldest audio is dropped and the next segment is marked as a discontinuity; the
  audio thread never waits. A crash or restart of the engine window costs segment continuity (a
  discontinuity), never Spotify's sound (R-s22).
- Segments are packed MP3 with their ID3 timestamps, written behind a `SegmentWriter` interface, so
  that a different wrapping (MPEG-TS, R-s20) replaces only that writer.
- Main's `SegmentStore` (plain TypeScript, shared with the tests) numbers the segments in sequence,
  puts in front of each the ID3 timestamp tag that HLS requires of packed audio (owner
  `com.apple.streaming.transportStreamTimestamp`, 90 kHz units, counted on one running sample count
  that does not restart with a new epoch), keeps 60 s of them, and writes the playlist: a live media
  playlist (version 3, target duration 1) listing the last 10 segments, with
  `#EXT-X-DISCONTINUITY` before the first segment of each new epoch (and the discontinuity sequence
  once such a tag scrolls off), and `#EXT-X-ENDLIST` once the stream ends. Segment paths carry a
  random stream id made at each Go Live, `s/<streamId>/<seq>.mp3`, so no name is ever used twice.

### 6.4 The server

`StreamServer` (`src/main/stream/server.ts`) uses Node's `http`, no framework: one request handler,
one segment store, one set of sessions, and two listening sockets:

- **loopback**, `127.0.0.1:<free port>`, from Go Live until the end of Stop. It is the tunnel's
  target and is never shown to anyone;
- **Wi-Fi**, `<this PC's private IPv4>:47474` (R-s9), only while Go Live is on and the Wi-Fi switch is
  on.

The routes are the contract between the server and the page:

| Route | Answer |
| --- | --- |
| `GET /` | The listener page. |
| `GET /assets/<name>` | The page's own files: an allow-list taken from the built folder. |
| `POST /join` | `{ "id": "<random>" }`; `{ "full": true }` when the room is full; `{ "wait": true }` until the stream holds 3 segments. |
| `GET /live.m3u8?l=<id>` | The playlist (`application/vnd.apple.mpegurl`). Renews the session `id`; 503 for an unknown `id` while the room is full. |
| `GET /s/<streamId>/<seq>.mp3` | A segment (`audio/mpeg`). A single byte range is answered with 206. 404 when unknown. |
| `GET /info?l=<id>` | `{ "dj": "MiniDJ", "listeners": 3, "live": true }` |
| Anything else | 404 with an empty body; other methods 405. |

- Headers: segments `Cache-Control: public, max-age=60, immutable` (R-s17); everything else
  `no-store`. Every answer carries `X-Content-Type-Options: nosniff` and `Referrer-Policy:
  no-referrer`. The page also gets a Content-Security-Policy that allows its own origin only (plus
  `blob:` for media and for hls.js' worker) and `noindex`. It has no `wasm-unsafe-eval`: the page has
  no WebAssembly. The page's icon is an inline SVG, so nothing is fetched from elsewhere (R-s25).
- Load limits (R-s24): the server serves at most 2 segment responses at a time per listener session
  and 150 in all (Cloudflare's quick tunnels allow 200 requests in flight); beyond that it answers 503
  with `Retry-After: 1`, which players retry. The default room size stays as above.
- The server reads a request's method, path, query and `Range` header, and nothing else: never the
  socket's address, never any other header. It logs nothing per request; a failed request is logged
  without its details.
- The listener count (R-s16): a session is an `id` from `/join`, and it counts while its playlist was
  fetched in the last 10 s. Players fetch the playlist about every second, Safari's own player too
  when the phone is locked. Both links share one count. The room size (default 25, from 1 to 100,
  spec section 5) is checked at `/join`, and at the playlist for an `id` it does not know.
- Everything is served from memory: the page's files are read once when the server starts, and no
  request reads a file.

### 6.5 The Wi-Fi link

- The address is the PC's private IPv4 address on an interface that is up and not internal,
  preferring `192.168.x.x`, then `10.x.x.x`, then `172.16.x.x` to `172.31.x.x`, with adapters whose
  names show them to be virtual (Hyper-V, WSL, VirtualBox, VMware, VPNs) last. It is looked at again
  every 10 s while the link is on; a change moves the listening socket and updates the link. If none
  is found, the panel says so (problem `no-network`).
- The port is 47474; if it is taken, the next free one up to 47483, else any free port. The link is
  `http://<address>:<port>/`, plain HTTP: no certificate exists for a home address, and the page
  needs none.
- The first time, Windows Firewall asks whether MiniDJ may use the network; the panel says to allow
  private networks. Setup adds no firewall rule. Neither the loopback socket nor `cloudflared`'s
  outgoing connections ever cause that question.

### 6.6 The tunnel

`Tunnel` (`src/main/stream/tunnel.ts`):

- **Start.** `cloudflared tunnel --no-autoupdate --url http://127.0.0.1:<port>`, with `windowsHide`,
  as an ordinary child process (not detached), and with a home folder of its own under the data
  folder (`HOME` and `USERPROFILE` for the child), emptied at each start, so that the user's own
  `.cloudflared` setup is never read. The program is `<resources>/bin/cloudflared.exe` in the
  installed app, `MINIDJ_TUNNEL_PROGRAM` in test mode, and none otherwise (problem `tunnel-missing`).
- **The link.** The first `https://<letters, digits and hyphens>.trycloudflare.com` in its output; it
  is ready once the program has also reported a registered connection. From start to ready it has
  30 s, or it is ended (`tunnel-timeout`). MiniDJ never opens its own public link, so an early lookup
  can never leave a "no such site" answer cached on the DJ's PC. The program's output is kept in
  memory (its last 50 lines) and written nowhere.
- **Restart on failure (R-s8).** Only when the program has ended on its own while live; while it runs,
  it reconnects by itself and keeps its link. A quick tunnel cannot keep its name, so the new one is
  a new link: MiniDJ tries at once, after 5 s and after 15 s. The new link is shown but not copied by
  itself, and the HUD's mark turns amber (`link-changed`) until the DJ copies it.
- **Stop.** At the end of Stop (6.7), on a failure path, and at quit, with `child.kill()`.
- **Never left running (R-s7).** Node puts an ordinary child of MiniDJ's main process in a Windows job
  that ends the job's processes when MiniDJ's process ends, however it ends. The runner proves it.
  As a second line, the child's process id is written to `tunnel.pid` in the data folder while it
  runs; at start, a process from that file still running as `cloudflared.exe` is ended and the file
  deleted. The app's last-moment hook (`endRunsForExit`) ends it as well.

### 6.7 Go Live states

`AppState.live` in `src/shared/state.ts`:

```ts
interface LiveState {
  status: 'off' | 'starting' | 'live' | 'failed';
  url: string | null;      // the public link while it works: in memory only, never saved, never logged
  lanUrl: string | null;   // the Wi-Fi link while sharing (this PC's own address)
  listeners: number;       // both links together
  problem: LiveProblem | null;
}
type LiveProblem =
  | 'tunnel-missing' | 'tunnel-blocked' | 'tunnel-failed' | 'tunnel-timeout'   // faults: red
  | 'link-dropped' | 'link-changed' | 'no-sound' | 'no-network';               // warnings: amber
```

- **off**: nothing runs, no encoder, no server, no tunnel. MiniDJ always starts off.
- **Go Live** (R-s10) opens the panel, starts the encoder, the loopback socket (and the Wi-Fi one if
  the switch is on) and the tunnel: **starting**. The Wi-Fi link works straight away.
- The link is ready: **live**, and the first working link of this Go Live is copied to the clipboard
  (the public one, or the Wi-Fi one when it is the only one).
- The tunnel fails at the start: with the Wi-Fi link on, **live** without a public link, showing the
  problem; otherwise **failed**: everything ends, and the panel says why and offers *Try again* and
  *Share on this Wi-Fi instead* (which switches the Wi-Fi link on and goes live on it alone). While
  live without a public link, Go Live again tries only the tunnel.
- While live, the program ending gives `link-dropped` and the restart rule (6.6); 5 s without a
  segment gives `no-sound`, which clears when segments come back.
- **Stop** (R-s15): the end goes into the playlist at once and the DJ sees **off**; the sockets keep
  answering for 3 s so that players can read the end; then the tunnel, the sockets and the encoder
  end. The public link stops serving within about 5 s. A Go Live pressed in those 3 s starts once
  the end is done, with a new link.
- **Quit**: the end goes into the playlist as quitting begins (in memory, no waiting). After the
  shutdown step that gives the music back to the speakers, another step ends the tunnel and the
  sockets, waiting at most 0.5 s. The stream never delays giving the music back.
- Switching the Wi-Fi link off while it is the only link stops the stream. Changing the quality while
  live restarts the encoder at the new bitrate, a discontinuity that listeners hear as a gap of a
  second or two; the room size, the DJ name and the Wi-Fi switch apply at once.
- Sleep needs nothing special: after a wake the tunnel reconnects with the same link, and if its
  program has ended, the restart rule applies.

What the panel says for each problem (a starting point for the wording):

| Problem | Words |
| --- | --- |
| `tunnel-missing` | The program that makes the link is missing. Reinstalling MiniDJ puts it back (some antivirus programs remove it). |
| `tunnel-blocked` | Windows would not start the program that makes the link. An antivirus program may be blocking it. |
| `tunnel-failed` | Cloudflare could not make a link. Check the internet connection, then try again. |
| `tunnel-timeout` | Cloudflare did not answer within 30 seconds. Check the internet connection, then try again. |
| `link-dropped` | The link stopped working. Making a new one… |
| `link-changed` | The link has changed. Send your friends the new one. |
| `no-sound` | No sound is reaching the stream. |
| `no-network` | No home network found for a Wi-Fi link. |

### 6.8 The listener page

`src/renderer/listen/`, built on its own with relative paths into `out/listen/` (the earlier plan's
choice, which holds), served by the server, and loading nothing from anywhere else.

```
┌──────────────────────────────┐
│ ● MINIDJ LIVE                │  header band; the light is lit while playing
├──────────────────────────────┤
│ DJ NAME                      │
│ 3 listening                  │
│        [  ▶  PLAY  ]         │  ■ STOP while playing
│ VOLUME ━━━━━━━━●━━━━         │  hidden where the browser ignores it (iPhone)
│ Playing                      │  the status line
└──────────────────────────────┘
```

- Nothing plays until play is pressed. Play calls `POST /join` (full: "The room is full"; wait: it
  tries again shortly), then starts a player (R-s3): **Apple's own** where the browser is Apple's
  (`navigator.vendor`) and says it plays HLS, that is Safari and every browser on an iPhone or iPad;
  **hls.js** (its light build, loaded only when needed) wherever Media Source exists; Apple's player
  as a last resort; otherwise "This browser can't play the stream".
- The sound goes straight from the media element to the speakers, with no Web Audio anywhere on its
  way, because on an iPhone that path stops when the phone locks. So there is no level meter; the
  header's light shows that it is playing. The volume slider sets the element's volume and is
  remembered in that browser under `minidj-listen-volume` (default 80 %); it is hidden where setting
  the volume has no effect (an iPhone, which uses its own buttons). Each public link is a new site to
  the browser, so a new Go Live starts at the default volume; the Wi-Fi link keeps it.
- In the background: on an iPhone, no page script takes part once it plays. Elsewhere hls.js runs in
  a tab that is playing sound, which browsers do not throttle; the background-tab test proves it. The
  page sets the lock screen's Media Session details (MiniDJ Live and the DJ name).
- The status line reads: Press play · Connecting… · Playing · Reconnecting… · The stream has ended ·
  The room is full · This browser can't play the stream. The player retries after 1, 2, 4 and 8 s,
  then every 8 s, while `/info` says the stream is live. "The stream has ended", with a *Try again*
  button, comes when `/info` says it is not live, when the playlist's end has played, or after 30 s
  with no answer. A listener more than 10 s behind the live edge (after a pause) is moved to 3 s
  behind it.
- On iPhone browsers other than Safari, one line says: "To keep listening with the screen locked,
  open this link in Safari." The page is not an installable web app (no manifest), because an iPhone
  stops a home-screen web app's sound once it is left.
- The look is the HUD's tokens: the graphite body, ivory text, vermilion for what is live, amber,
  red. The font stack is the HUD's with the phones' system fonts after it; no web fonts. A unit test
  checks that the page's colour tokens have the HUD's values.
- In test mode only (the server then adds `<meta name="minidj-test" content="1">`), the page
  exposes `window.__listen = { player, playing, currentTime, stalls, levels: { leftDb440,
  rightDb620 }, bytesPerSecond }`, the levels read through `captureStream()` where the browser has it
  (Chromium), and `?player=hlsjs` or `?player=native` forces a player.

### 6.9 The Go Live panel

A window of its own, opened by Go Live and by *Go Live panel…*, one at a time (asking again brings it
forward). It is frameless and focusable (it holds a text field), shows in the taskbar while open, is
not always on top, and is dragged by its header band; Escape or × closes it, and closing it does
nothing to the stream. It never opens by itself, except on the DJ's own Go Live (R-s11). It talks to
main through the UI preload and commands, as the HUD does, and reads the live state and the stream
settings from the app state.

```
┌───────────────────────────────────────┐
│ ● GO LIVE                          ×  │  header band
├───────────────────────────────────────┤
│ Live. Send your friends the link.     │  status line
│ LINK                                  │
│ [ https://….trycloudflare.com ] [COPY]│
│ WI-FI LINK                            │  only while sharing on the Wi-Fi
│ [ http://192.168.1.23:47474/  ] [COPY]│
│ 3 OF 25 LISTENING                     │
├───────────────────────────────────────┤
│ DJ NAME  [ MiniDJ                   ] │
│ QUALITY  [128] [192] [256] [320] kbps │
│ ROOM     [−] 25 [+]  listeners        │
│          A full room uses about       │
│          7.0 Mbit/s of upload.        │
│ WI-FI    [● SHARE ON THIS WI-FI]      │
├───────────────────────────────────────┤
│ [              GO LIVE              ] │  STOP while starting or live
└───────────────────────────────────────┘
```

| Part | Tokens |
| --- | --- |
| Window | `--body`, a 1 px `--edge` border, 6 px radius; `--font` throughout |
| Header band | `--panel`; the title `GO LIVE` 13 px, weight 600, `--ivory`; the close button as the guide's |
| Light | 6 × 6, 1.5 px radius: `--hot` with a 6 px `--hot` glow when live; `--amber` while starting or with a warning; `--red` when failed; `--led-off` when off |
| Labels (LINK, DJ NAME, …) | The HUD's label style: 11 px, weight 600, 0.08em letter spacing, `--legend` |
| Status line | 12 px, `--ivory`; warnings `--amber`; faults `--red` |
| Links and the name field | `--body`, a 1 px `--edge` border, 4 px radius, `--ivory` text; the focused field's border `--hot` |
| Buttons (COPY, quality, − and +) | Key caps: `--panel`, a 1 px `--edge` border, 4 px radius, `--ivory`; hover border `--legend`; the chosen quality's border and text `--hot`; COPY reads COPIED for 1.5 s |
| Wi-Fi switch | A key cap holding a 6 × 6 light: `--hot` on, `--led-off` off |
| GO LIVE / STOP | GO LIVE filled `--hot` with `--body` text, weight 600; STOP outlined in `--edge` with `--ivory` text |
| Rules | 1 px `--rule` |

Vermilion stays the one accent, for what is live; amber is for warnings and red for faults only, as
on the HUD. The upload line is kbps × room × 1.1 / 1000 Mbit/s, to one decimal. The window is about
360 × 440, measured so that nothing is cut off (the guide's overflow check).

### 6.10 The LIVE mark, the tray and the menus

- **Large HUD**: the footer's left (x 19, y 284), in place of the input's name whenever Go Live is
  not off: a 6 × 6 light, then 11 px text, weight 600, 0.08em letter spacing. (The recording plan's
  R7.3 later gives that place to LIVE for good, with REC beside it.)
- **Compact HUD**: right-aligned on the status line (right edge 228, y 142), and left out while the
  status reads `AUDIO STOPPED · RESTART MINIDJ`, which needs the whole line.

| Live state | Light | Text | Text colour |
| --- | --- | --- | --- |
| starting | `--amber` | GOING LIVE | `--legend` |
| live, no problem | `--hot`, glowing | LIVE 3 | `--hot` |
| live, with a warning | `--amber` | LIVE 3 | `--amber` |
| failed | `--red` | NO LINK | `--red` |
| off | no mark | | |

A click on the mark opens the panel (the click does not start a drag, as with the view button). A
test checks that every status text fits beside every mark, in both views.

- **The tray and the HUD's menu** gain one group: `Go Live`, or `Stop the stream` while starting or
  live; `Copy the link` while there is one (the public link, else the Wi-Fi link); `Go Live panel…`.
  In the HUD's menu the group sits above *Show keybinds*.
- **The tray tooltip** adds ` · LIVE 3` while live, and stays under 128 characters.

### 6.11 Settings, commands and engine messages

- `Settings.stream = { kbps: 128 | 192 | 256 | 320; cap: number; lan: boolean; dj: string }`,
  defaulting to 256, 25, false and `MiniDJ`; `cap` is a whole number from 1 to 100; `dj` has 1 to 40
  characters, trimmed, with control characters removed. Each field is sanitised on its own, like the
  rest. The settings stay at version 2 (R-s13).
- `AppCommand` gains `goLive`, `stopLive`, `copyLiveLink { which?: 'public' | 'lan' }`,
  `showLivePanel`, and the settings command `setStream { stream: Partial<Settings['stream']> }`,
  ignored entirely when anything in it is malformed, as the existing commands are. Copying the public
  link clears `link-changed`.
- The DJ name is a name the DJ types for listeners. It is never taken from Windows and never logged,
  and the page shows it as text, never as markup (R-s13).
- The engine side: `ToCore` `'tap'`, `EngineCommand` `'stream'`, `EngineConfig.stream`, the bridge's
  `sendSegment` and the core state's `tapDropped` (6.2, 6.3). Main checks each segment's shape (its
  size and numbers) before storing it.

### 6.12 What is logged

Through the existing log (R-s14): `Go Live: starting`; `Go Live: the public link is up (<n> ms)`;
`Go Live: the public link could not be made: <problem> (<cloudflared's last error line, scrubbed>)`;
`Go Live: the public link dropped; making a new one`; `Go Live: sharing on the Wi-Fi` and `stopped
sharing on the Wi-Fi`; `Go Live: stopped after <duration>; at most <n> listeners at once`; encoder
restarts and dropped tap frames, once per Go Live. The scrub replaces every URL, host name, IP
address and `location=` value with `<link>`, `<address>` and `<place>`, and is unit-tested on real
`cloudflared` error lines. Never logged: the public link, the Wi-Fi link or its address, any request,
any session id, and the rest of `cloudflared`'s output. The earlier plan's R6.4 (the tunnel's address
is not logged) holds and now covers the Wi-Fi link too.

### 6.13 Packaging and fetching

- `scripts/fetch-vendor.mjs` learns single files beside the VB-CABLE zip: `cloudflared` release
  **2026.11.2** (R-s6, R-s21), `https://github.com/cloudflare/cloudflared/releases/download/2026.11.2/cloudflared-windows-amd64.exe`,
  into `vendor/bin/cloudflared.exe`; and its licence,
  `https://raw.githubusercontent.com/cloudflare/cloudflared/2026.11.2/LICENSE`, SHA-256
  `58d1e17ffe5109a7ae296caafcadfdbe6a7d176f0bc4ab01e12a689b0499d8bd` (the file at that tag), into
  `vendor/bin/cloudflared-LICENSE.txt`. The executable's SHA-256 must come from Cloudflare's
  published checksums for that release (its GitHub release page lists them), never from a first
  download: trust on first use is not allowed (R-s21). If 2026.11.2's published checksum cannot be
  read, the step stays on 2026.8.0, whose checksum is already pinned in `scripts/fetch-vendor.mjs` or
  the earlier plan. A release marked "do not use" is skipped for the next one with a published
  checksum. The pinned hash is recorded in `vendor/vendor.lock.json`. A mismatch is refused, as for
  VB-CABLE.
- `electron-builder.yml` ships both under `resources/bin/`. The installer job fetches them, and the
  floor of its size check rises by what `cloudflared` adds, so that an installer without it fails.
- `package.json` gains hls.js (Apache-2.0) and the MP3 encoder at exact versions; a second Vite
  configuration, `vite.listen.config.ts`, builds the listener page into `out/listen/`, and
  `npm run build` runs it after the app (R-s19); a `test:browser` script runs the browser tests.
  hls.js is bundled into `out/listen/assets` and loaded as a lazily imported chunk from the same
  origin. The packaged app keeps `out/listen` inside the asar (electron-builder's `files: out/**`);
  the `StreamServer` reads it with Electron's `fs`, which reads from asar. The installer carries
  LAME's licence text and the third-party notice (R-s18).

### 6.14 Tests

- **Unit tests (Vitest):** the tap (post-limiter frames in an attached ring, nothing without one,
  overflow counted and never waited on); segments and the playlist (sequence numbers, ID3 timestamps,
  the window, discontinuities, the end); the server on real sockets (routes, headers, ranges, 404s,
  the count falling within 12 s of a session going quiet, the room size, the end, the Wi-Fi socket
  counting with the loopback one, and address markers in every header appearing in nothing the server
  emits or logs); the tunnel with the fake (the link and readiness; silent gives a timeout; dying gives
  a failure; a missing or blocked program; dying later gives a new link; stop; the leftover clean-up;
  the child's own home folder; the scrub); the choice of Wi-Fi address; the Go Live state machine with
  fakes, every path in 6.7; settings; the tray and menu items; the LIVE mark's texts and colours.
- **Browser tests (Playwright with plain browsers, headed under xvfb, in CI; the Linux job installs
  Firefox with `npx playwright install --with-deps firefox`):** a real `StreamServer`
  fed in real time with real MP3 segments of the test signal (`tests/support/wav.ts`: 440 Hz left only,
  620 Hz right only). hls.js in Chromium and in Firefox, and Chromium's own player if it says it has
  one: playing within 5 s of play; in Chromium, 440 Hz left and 620 Hz right each within 3 dB of the
  source and the other side more than 30 dB down; bytes per second within 5 % of the bitrate; 20 s in
  a background tab (the page's `visibilityState` checked to be `hidden`) adds at least 19 s played and
  no stall; the volume remembered; the room full; the end; a server restart gives Reconnecting… then
  Playing; a discontinuity plays through.
- **App tests (Electron through `launch.ts`, with the fake tunnel):** Go Live gives live, a link, and
  the link on the clipboard; a Chromium page at the loopback address plays both tones, and the HUD
  says `LIVE 1`; with the Wi-Fi link on (`MINIDJ_LAN_ADDRESS`) a page there plays too; Stop: the page
  says the stream has ended, no fake process is left, the port is closed; the engine window killed
  while live: segments resume and the page plays on after a gap; a fake that dies later: a new link
  and the amber mark; a silent fake: failed with its reason, then *Share on this Wi-Fi instead*; quit
  while live: no fake process left; requests carrying `X-Forwarded-For: 203.0.113.77`,
  `CF-Connecting-IP: 203.0.113.78`, `True-Client-IP: 203.0.113.79` and `Forwarded: for=203.0.113.80`,
  then a quit: `203.0.113.` appears nowhere in the states seen, `minidj.log`, `settings.json` or any
  other file in the data folder.
- **Windows runner (all three legs; streaming needs no cable):** with a `config.yaml` placed in the
  runner's own `.cloudflared` folder (removed afterwards), Go Live with the real `cloudflared` is live
  within 45 s with a `trycloudflare.com` link; Playwright's Chromium opens it, retrying the page load
  for up to 60 s because a brand-new name can take a moment, and presses play; within 20 s it plays,
  and in the managed legs the routed 440 Hz tone reads above −45 dB on the page; MiniDJ says
  1 listener; a request through the tunnel carries marker address headers. Stop: the page says the
  stream has ended within 10 s, no `cloudflared.exe` is running, the link stops serving the page within
  15 s, and the markers are nowhere in the data folder. Then Go Live again, and MiniDJ's main process
  alone ended by force (`taskkill /F /PID <pid>`, without `/T`): no `cloudflared.exe` within 5 s
  (R-s7). Then the Wi-Fi link: the page at the runner's own private address plays. A tunnel start is
  tried at most twice, with a total limit of 5 minutes for the test; a second failure fails the test
  with `cloudflared`'s last lines printed (the runner's, nobody's personal data), and the workflow's
  limits grow to fit. The whole chain with a real quick tunnel and a listener connecting through it
  runs only here (it needs `cloudflared` and the internet); the Linux CI proves the server, the
  segments, the page and its playback with the fake `cloudflared` (R-s23). The workflow's lists gain
  the new tests in every leg, and the e2e job installs Playwright's Chromium.
- **Test hooks (test mode only):** `MINIDJ_TUNNEL_PROGRAM` (a `.mjs` file runs with Electron's own
  Node: `process.execPath` with `ELECTRON_RUN_AS_NODE=1`); `MINIDJ_LAN_ADDRESS`; the page's test
  meta and `__listen`; the loopback address through the test bridge, never in the app state.
  `tests/support/fake-cloudflared.mjs` prints `cloudflared`'s quick-tunnel lines (the banner with
  `https://test-<random>.trycloudflare.com`, then a registered-connection line) after 300 ms and
  waits to be killed; `FAKE_CLOUDFLARED=silent`, `die`, `die-later` or `no-connection` change that, and
  `die` prints an error line holding a URL, an address and a `location=` for the scrub test.

## 7. What this changes in the spec and the earlier plan

**Replaced**

- Spec 5 "Going live": "Default quality is Opus at 256 kbps stereo, 48 kHz. Settings offer 128,
  192, 256, 320 and 510" becomes MP3 at 256 kbps, with 128, 192, 256 and 320 (R-s2).
- Spec 6: the mock-up's level meter becomes a light that shows playing (R-s3); "Play starts the
  audio after about a second" becomes "within a few seconds" (R-s4).
- Spec 7 "Streaming": Opus in 20 ms packets over a WebSocket, a short-request fallback, decoding in
  the page and an elastic buffer of about a second become MP3 segments in a live playlist, fetched by
  ordinary requests and played by the browser's own player (R-s1, R-s4). "Nothing in the
  receive-decode-play chain depends on timers or drawing" becomes: on an iPhone no page script at
  all; elsewhere hls.js in a tab that plays sound, proven by the background-tab test.
- Spec 9: the browser tests "over both the WebSocket and the fallback" become "with hls.js in
  Chromium and Firefox, and with the browser's own player where the test browser has one".
- Spec 13, decided on the owner's behalf and changeable: "Opus at 256 kbps by default, … about one
  second of listener buffering" becomes MP3 at 256 kbps, with listeners 3 to 5 s behind the DJ.
- Spec 14, left to the builder: "the packet format between the server and the listener page, which
  Opus decoder the listener page uses" becomes the segment and playlist rules here; the MP3 encoder
  is the builder's choice.
- The earlier plan: Task 1 (packets, packet ring, elastic buffer), Task 3 (the WebSocket server) and
  Task 5 (the decoding page) are replaced; Task 2's WebCodecs encoder becomes the MP3 worker; Tasks 4
  (the tunnel), 6 (Go Live in the app), 7 (the runner) and 8 (the hand-over) keep their purpose with
  the changes in section 6.
- The earlier plan's rulings: R6.1 (WebAssembly decoding), R6.2 (an elastic buffer in the page), R6.3
  (`ws`) and R6.6 (switching to polling) fall away; R6.5 (`cloudflared` 2026.8.0) is replaced by
  R-s6; R6.4 (the tunnel's address is not logged) and R6.7 (the upload estimate adds 10 %) hold.

**Unchanged from the spec**: what Go Live does (the link copied, the LIVE mark and count, a new
address each time, Stop closes the tunnel, a failed tunnel offers the local link); the stream is the
program bus after the limiter and Windows' volume plays no part; the room size of 25, changeable;
the upload estimate in the panel; the local-network setting; the page loads nothing from elsewhere,
keeps playing in the background, reconnects by itself and says when the stream has ended or the room
is full; it works in Chrome, Edge, Firefox and Safari; the server serves only the page and the sound;
forwarded addresses are never read; `cloudflared` is pinned, fetched at build time, and a leftover is
ended at the next start.

**For the plans that follow**: the recording plan (step 7) adds `name: 'record'` to the tap message
instead of renaming it; its settings window's Streaming section offers 128 to 320 kbps; its footer
(R7.3) has LIVE where this step puts it, with REC beside it; its tray list matches section 6.10. The
tape plan's work on the engine chain happens before the program bus, so the tap is untouched by it.

## 8. Risks

| Risk | Handling |
| --- | --- |
| An iPhone will not play MP3 segments. | The owner's checklist (no test machine can run an iPhone's Safari). If so, the segments become AAC (R-s2). |
| Android stops hls.js when the screen locks. | The owner's checklist. If so, Android uses Chrome's own player (R-s3). |
| hls.js cannot play MP3 packed audio in Firefox. | A Linux CI test plays a live stream from the `StreamServer` in Playwright's Chromium and Firefox. If Firefox fails, the `SegmentWriter` switches to MPEG-TS wrapping, which hls.js converts (a contingent task in the plan, R-s20). Apple's own player plays packed MP3 natively. |
| Cloudflare limits, changes or withdraws quick tunnels. | The Wi-Fi link always works; the server does not depend on the tunnel; `cloudflared` is pinned. |
| Antivirus removes or blocks `cloudflared`. | A plain message, the Wi-Fi link offered, and a README note. |
| The DJ's network blocks UDP. | `cloudflared` 2026.11.2 falls back to HTTP/2 for quick tunnels. |
| The DJ's upload is too small for the room. | The panel shows the upload a full room needs; lower quality or a smaller room. |
| A brand-new link does not resolve for a few seconds. | Ready only once a connection registers; the page retries; the runner retries for 60 s. |
| The encoder is starved on a busy PC. | The tap's ring drops and counts; past 1 s behind, the oldest audio is dropped and a discontinuity marked (listeners hear a gap); the DJ's sound is untouched (R-s22). |
| A crowded stream asks for more than the tunnel allows. | At most 2 segment responses per listener and 150 in all; beyond that 503 with `Retry-After: 1` (R-s24). |
| `cloudflared`'s published checksum cannot be read, or its release is marked "do not use". | The step stays on 2026.8.0 (checksum already pinned) or moves to the next release with a published checksum; never a first download (R-s21). |

## 9. Left to the plan writer

- Vetting the exact version of the encoder package (`wasm-media-encoders` first, `lamejs` as the
  fallback, R-s18) and its quality setting: the best that encodes at least ten times faster than real
  time on the runner.
- The hls.js version (exact) and its configuration; how it is split out is settled (a lazily imported
  chunk in `out/listen/assets`, R-s19).
- How the stream worker waits for audio (a short timer or `Atomics.waitAsync`).
- The exact segment length (about a second, whole MP3 frames), the playlist window and how long
  segments are kept (at least 30 s).
- Files and module names (section 11 suggests them), the contents of `vite.listen.config.ts`, and the
  CI steps for the browser tests.
- Wording, sizes and spacing within the tokens, and test ids.
- How a leftover `cloudflared` is recognised (its process id from `tunnel.pid` and its image name are
  suggested).
- The fake `cloudflared`'s modes, and how it is run.
- How virtual network adapters are recognised.
- Range answers, `noindex`, and the drawing of the page's icon (an inline SVG in the new look, R-s25).
- The installer size check's new floor, and the e2e job's time limits (the tunnel test's own limit is
  5 minutes, R-s23).
- The README, the checklist and the runner results at hand-over, in plain words: Go Live, the links,
  what friends see, Safari on an iPhone, the Windows Firewall question, quality, room and upload,
  that listeners' addresses are never kept and that they cannot see the DJ's, that the link changes
  each time and stops with Stop, that friends hear the mix a few seconds after the DJ, that Cloudflare
  promises no uptime, and `cloudflared` (Apache-2.0) and the MP3 encoder (LAME, LGPL; "Third-party software", with a link to its source) named with their
  licences. The checklist adds: a friend on another network on a computer, in a background tab; on an
  iPhone in Safari and on Android in Chrome, each locked for 10 minutes; the Wi-Fi link from a phone at
  home; the firewall question; the qualities audibly different; the room full; Stop and Quit end it for
  listeners; and after a crash the link stops working.

## Builder check: answers

A builder checked this document and raised questions. The owner said to go ahead without being
asked, so each is answered here, and the answers are rulings R-s18 to R-s25 (section 10), with the
body text changed to match.

1. **The encoder and its licence.** MP3 is made by the LAME encoder, compiled to WebAssembly, from a
   pinned npm package. The first choice is `wasm-media-encoders` (MIT wrapper; LAME is LGPL). The
   builder checks the exact version. The encoder's `.wasm` file ships as a separate file next to the
   app's code, so a user can replace it, and the installer carries LAME's licence and a notice; the
   README lists it with a link to its source. If no package passes, `lamejs` is the fallback, shipped
   as a separate script file. No GPL code. (R-s18, 6.3)
2. **How the listener page is built.** A second Vite configuration builds it into `out/listen/`;
   `npm run build` does that after the app. hls.js is bundled in and loaded from the same address.
   The page may load only from itself and `blob:`. It stays inside the packaged app and the server
   reads it from there. (R-s19, 6.13, 6.4)
3. **The segment format.** Packed MP3, behind a `SegmentWriter` so it can be swapped. A Linux test
   plays a live stream in Chromium and Firefox; if Firefox cannot, the writer changes to MPEG-TS.
   Apple's player plays packed MP3 itself. (R-s20, section 8)
4. **cloudflared's checksum.** Taken only from Cloudflare's published list for that release, never
   from a first download. If it cannot be read, the step stays on 2026.8.0; a release marked "do not
   use" is skipped for the next one with a published checksum. (R-s21, 6.13)
5. **The encoder under load.** It runs in a worker of the engine window, reading a 2 s ring. If it
   falls more than 1 s behind, the oldest audio is dropped and a gap is marked; the audio thread never
   waits. A crash of the engine window costs a gap for listeners, never Spotify's sound. (R-s22, 6.3)
6. **Where the whole chain is proven.** With a real tunnel, only on the Windows runner (two attempts,
   5 minutes in all). Linux proves everything else with a fake `cloudflared`. (R-s23, 6.14)
7. **Listener load.** At most 2 segment responses at a time per listener and 150 in all; beyond that
   the server says "try again in a second" (503). The default room size is unchanged. (R-s24, 6.4)
8. **The page's icon.** An inline SVG, drawn in the new look. (R-s25)

## 10. Rulings

- **R-s1 The stream is HLS: a live playlist of short segments over ordinary requests, played by the
  browser's own player.** It replaces the WebSocket, packet and page-decoder design of the spec's
  section 7 and the earlier plan (section 7 above lists exactly what). *Cost if wrong:* friends hear
  the mix a few seconds after the DJ, so a DJ talking to them on voice chat is ahead of the music;
  shorter segments, low-latency HLS or approach A's WebSocket path for computers can be added later,
  and everything up to the segments stays.
- **R-s2 MP3 instead of the Opus codec: 48 kHz stereo at a constant bitrate of 128, 192, 256 or
  320 kbps, 256 by default; 510 is gone.** MP3 is the one codec that every listed browser plays in
  HLS, the iPhone's own player included, and that Playwright's Chromium plays, so it is tested on
  Linux. AAC would need Windows' own encoder (192 kbps at most, absent on Linux, and unplayable in
  Playwright's Chromium); the Opus codec in HLS is not dependable on iPhones. *Cost if wrong:* if an
  iPhone will not play the MP3 segments, they become AAC in ADTS packed audio from Windows' own
  encoder through WebCodecs (192 kbps at most, testable only on the runner), which changes only the
  worker and the segment type; meanwhile listeners get a little less quality per bit than the Opus
  codec would give.
- **R-s3 The page plays through the media element only: Apple's player on Apple's browsers, hls.js
  elsewhere, no Web Audio on the sound's way, and so no level meter.** It replaces the spec's
  mock-up meter with a light. *Cost if wrong:* the page shows no level; if Android stops hls.js with
  the screen locked, Android moves to Chrome's own player, one rule in the page.
- **R-s4 Listeners are 3 to 5 s behind the DJ: segments of 1.008 s, 10 in the playlist, 60 s kept,
  players starting about three segments from the live edge.** It replaces "about one second of
  listener buffering". *Cost if wrong:* the delay of R-s1; two requests a second per listener, well
  inside the tunnel's 200 in flight even at the room's maximum of 100.
- **R-s5 The tap sits after the limiter, the encoder in a worker of the engine window, and whole
  segments go to main; an engine window made again goes on encoding, marked as a discontinuity.** The
  tap message is shaped so that recording adds its own. *Cost if wrong:* an encoder that falls more
  than 1 s behind loses that audio for listeners (counted and logged), never for the DJ; an encoder
  fault that took the engine window's process down would restart the engine through the keeper's
  usual path. (R-s22 sets the behaviour: past 1 s behind, the oldest audio is dropped.)
- **R-s6 `cloudflared` 2026.11.2, not 2026.8.0; always with `--no-autoupdate` and a home folder of
  its own.** It replaces R6.5: Cloudflare's release page tells users not to use 2026.8.0, and only
  2026.11.1 and later let a quick tunnel fall back to HTTP/2 where UDP is blocked. Without
  `--no-autoupdate`, the update timer switched on in 2026.10.6 could replace the checked program in
  the per-user install folder, which it can write to. The plan writer checks that 2026.11.2's release
  page carries no "do not use" note by then. *Cost if wrong:* a newer `cloudflared` may fix more;
  moving is one lock entry and one runner run.
- **R-s7 Windows ends `cloudflared` with MiniDJ, through the job Node puts its children in, proven on
  the runner; a process-id file is the second line.** *Cost if wrong:* if the runner shows
  `cloudflared` outliving a killed MiniDJ, the helper starts it inside a job of its own instead (Rust
  work, in the long-running pattern of the keyboard hook); until then the next start ends the
  leftover.
- **R-s8 A link is ready once `cloudflared` reports a registered connection, within 30 s; it is
  restarted only when its program has ended, and a new link is shown, not copied.** *Cost if wrong:* a
  friend who opens the link in its first seconds may need to reload; after a restart the friends need
  the new link, and a DJ may miss the amber mark.
- **R-s9 The Wi-Fi link listens on the PC's private address only, port 47474, plain HTTP, off by
  default, and only while live.** *Cost if wrong:* a PC on several networks may pick the wrong one (the
  link shows which); Windows asks its firewall question once; with 47474 taken, another port is used
  and the link changes.
- **R-s10 Go Live from the tray or the menu starts at once, opens the panel, and copies the first
  working link; it never starts by itself.** *Cost if wrong:* a DJ who wanted to choose the quality
  first changes it while live, at the cost of a gap of a second or two.
- **R-s11 The Go Live panel is a frameless window of its own in the HUD's look, and holds the stream
  settings until the settings window arrives.** *Cost if wrong:* the settings will live in two places
  once the settings window exists (through the same commands); the look is tokens.
- **R-s12 The LIVE mark takes the large footer's left, in place of the input's name, and the compact
  status line's right; vermilion when live, amber with a warning, red with no link.** *Cost if
  wrong:* the input's name is hidden while live; NO LINK stays red until the DJ stops or tries again.
- **R-s13 The settings stay at version 2, and the DJ name is typed by the DJ, never taken from
  Windows and never logged.** The version-1 migration keys on "not version 2", so a version bump
  would run it again over every version-2 file. *Cost if wrong:* none expected; a later bump must
  change the migration's condition. A DJ who types their real name shares it with listeners, as they
  chose.
- **R-s14 The log says what happened, never the links or anyone's address; `cloudflared`'s error line
  is scrubbed.** *Cost if wrong:* a scrub that missed something would write it to the log; it is
  unit-tested on real error lines, and only error lines are ever written.
- **R-s15 Stop puts the end in the playlist and keeps answering for 3 s; quitting never waits on the
  stream.** *Cost if wrong:* the public link answers for about 5 s after Stop, with the end and no new
  sound; a listener whose player missed the end sees Reconnecting… before The stream has ended.
- **R-s16 Listeners are counted by sessions that fetched the playlist in the last 10 s, and the room
  is checked when they join.** *Cost if wrong:* a paused listener drops out of the count until they
  play again; two tabs count twice.
- **R-s17 Cloudflare may cache the segments, which are named once and never reused; the upload
  estimate assumes it does not.** *Cost if wrong:* none; if Cloudflare caches them, the DJ uploads less
  than the panel says.
- **R-s18 MP3 comes from LAME compiled to WebAssembly, from a pinned npm package: first
  `wasm-media-encoders`, else `lamejs`; the `.wasm` ships as a separate file.** The builder vets the
  exact version (it must run in a browser worker and in Node and ship its `.wasm` separately). The
  `.wasm` sits next to the app's code, never inlined into a bundle, so a user can replace it (LAME is
  LGPL); the installer carries LAME's licence text and a third-party notice, and the README's
  "Third-party software" lists it with a link to its source. If no package passes, `lamejs` (LGPL,
  pure JavaScript) is shipped as a separate, unbundled script file under the same notice. Not GPL
  code. *Cost if wrong:* swapping the encoder later behind the same interface.
- **R-s19 The listener page has its own build: `vite.listen.config.ts` into `out/listen/`, run by
  `npm run build` after the app.** hls.js (exact version, Apache-2.0) is bundled into
  `out/listen/assets` and loaded as a lazily imported chunk from the same origin; the page's
  Content-Security-Policy allows only its own origin and `blob:` (no `wasm-unsafe-eval`: the page has
  no WebAssembly). The packaged app keeps `out/listen` inside the asar (`files: out/**`) and the
  `StreamServer` reads it with Electron's `fs`, which reads from asar. *Cost if wrong:* one more
  build step to adjust.
- **R-s20 Segments are packed MP3 with ID3 timestamps behind a `SegmentWriter` interface; Firefox is
  proved in Linux CI, with MPEG-TS as the contingent fallback.** A Linux CI test plays a live stream
  from the `StreamServer` in Playwright's Chromium and Firefox (Firefox installed in the job with
  `npx playwright install --with-deps firefox`); if Firefox cannot play packed MP3 through hls.js, the
  writer switches to MPEG-TS wrapping, which stays in the plan as a contingent task. Apple's own
  player on Safari and iPhone plays packed MP3 natively. *Cost if wrong:* one more segment writer.
- **R-s21 cloudflared's pinned SHA-256 comes only from Cloudflare's published checksums for that
  release; trust on first use is not allowed.** If 2026.11.2's published checksum cannot be read, the
  step stays on 2026.8.0, whose checksum is already pinned in `scripts/fetch-vendor.mjs` or the earlier
  plan. A release marked "do not use" is skipped for the next one with a published checksum. This
  amends R-s6 (the plan writer's first-download fallback is gone). *Cost if wrong:* an older
  `cloudflared`.
- **R-s22 The encoder runs in a worker of the engine window (R-s5 stands), reading a 2 s
  SharedArrayBuffer ring; past 1 s behind, the oldest audio is dropped and a discontinuity is
  marked.** Its WebAssembly is served over `app://` with `application/wasm` and the window's existing
  cross-origin isolation headers. The audio thread never waits; a crash or restart of the engine
  window costs segment continuity (a discontinuity), never Spotify's sound. *Cost if wrong:* a gap
  listeners hear when the PC is overloaded.
- **R-s23 The whole chain with a real quick tunnel runs only on the Windows runner; Linux CI uses a
  fake `cloudflared`.** The real chain (it needs `cloudflared` and the internet) has a listener
  connect through the tunnel; the Linux CI proves the server, the segments, the page and its playback
  with the fake. The runner's tunnel test has two attempts and a total limit of 5 minutes, and the
  workflow's limits grow to fit. *Cost if wrong:* a slow runner day makes the test fail and it is
  re-run.
- **R-s24 The server serves at most 2 segment responses at a time per listener session and 150 in
  all; beyond that it answers 503 with `Retry-After: 1`.** Cloudflare's quick tunnels allow 200
  requests in flight; players retry a 503. The default room size stays as the document says. *Cost if
  wrong:* a listener on a crowded stream waits a second longer.
- **R-s25 The listener page's icon is an inline SVG that the builder draws in the new look.** Nothing
  is fetched from elsewhere. *Cost if wrong:* none worth naming; drawing it again.

## 11. Parallel work

First, one small change that everything else builds on, by one person: the shared contract. That is
`LiveState` and `LiveProblem` in `src/shared/state.ts`; `Settings.stream` and its sanitising in
`src/shared/settings.ts`; the new `AppCommand`s and the validation of `setStream` in
`src/main/bus.ts`; `ToCore` `'tap'`, `EngineCommand` `'stream'` and `EngineConfig.stream` in
`src/engine/protocol.ts` and `src/preload/engine.ts`; both new dependencies and the npm scripts in
`package.json` and `package-lock.json`; and the panel's renderer entry in `electron.vite.config.ts`.

Then these can be built at the same time by separate people, without touching the same files:

| Track | Files (suggested) |
| --- | --- |
| A. The encoder | `src/engine/core.ts` (the tap), `src/engine/host.ts`, `src/engine/stream.worker.ts`, the frame-to-segment grouping in plain TypeScript; `tests/unit/engine/core.test.ts` and the worker's logic tests |
| B. The segments and the server | `src/stream/hls.ts` (the segment store, playlist and ID3 tag), `src/main/stream/server.ts`, `src/main/stream/lanAddress.ts`; their unit tests |
| C. The tunnel and the build | `src/main/stream/tunnel.ts`, `tests/support/fake-cloudflared.mjs`, `scripts/fetch-vendor.mjs`, `vendor/vendor.lock.json`, `electron-builder.yml`, the installer job's fetch step and size check in `.github/workflows/windows.yml`; their unit tests |
| D. The listener page | `src/renderer/listen/`, `vite.listen.config.ts`, `tests/browser/`, `playwright.browser.config.ts`, the browser step in `.github/workflows/ci.yml`; built against the routes in 6.4, its tests finished once B's server and A's segment grouping exist (or against a fixture before then) |
| E. The panel, the mark and the menus | `src/renderer/live/`, `src/main/windows/liveWindow.ts`, the LIVE mark in `src/renderer/hud/Hud.tsx`, `format.ts` and `hud.css`, the items in `src/main/tray.ts` and `src/main/windows/hudWindow.ts`; tested with states sent in |
| F. The Go Live state machine | `src/main/stream/goLive.ts`, with fakes of B, C and the engine command |

After all of them: the wiring in `src/main/index.ts` and `src/main/bus.ts` (relaying segments,
`setLive`, the engine keeper's configuration, the two shutdown steps, the leftover clean-up at start,
the panel on Go Live) and the test bridge; then the app tests (`tests/app/stream.spec.ts`); then the
runner tests (`tests/app/windows-e2e.spec.ts` and the e2e lists in `.github/workflows/windows.yml`,
after track C's change to the same file); then the hand-over documents.

## Facts checked on 2026-12-01

- Cloudflare's quick-tunnel limits (200 requests in flight with 429 beyond, no server-sent events, no
  uptime promise, a new name each run, no quick tunnel while a `config.yaml` is in `.cloudflared`):
  [Cloudflare's TryCloudflare page](https://developers.cloudflare.com/cloudflare-one/networks/connectors/cloudflare-tunnel/do-more-with-tunnels/trycloudflare/).
- `cloudflared`'s release notes at tag 2026.11.2, the newest tag on that day, committed 2026-11-23
  (2026.11.1: quick tunnels fall back to HTTP/2; 2026.10.7: an HTTP/2 concurrency regression fixed;
  2026.10.6: the update timer switched on), and the licence's hash computed from that tag:
  [RELEASE_NOTES](https://github.com/cloudflare/cloudflared/blob/2026.11.2/RELEASE_NOTES). The
  [releases page](https://github.com/cloudflare/cloudflared/releases) marks 2026.8.0 "Do not use this
  version; upgrade to 2026.8.1 or later".
- libuv, under Node's `child_process`, puts every child not spawned detached in one job with
  `JOB_OBJECT_LIMIT_KILL_ON_JOB_CLOSE`:
  [libuv `src/win/process.c`](https://github.com/libuv/libuv/blob/v1.x/src/win/process.c).
- Background sound on iPhones: WebKit
  [bug 239602, "Non Safari browsers kill audio when going to background"](https://bugs.webkit.org/show_bug.cgi?id=239602),
  and [bug 263627](https://bugs.webkit.org/show_bug.cgi?id=263627) with related reports of Web Audio
  suspended in the background.
- HLS: [RFC 8216](https://www.rfc-editor.org/rfc/rfc8216), section 3.4 (packed audio: AAC, MP3, AC-3
  and E-AC-3, each segment starting with the ID3 timestamp) and section 6.3.3 (a player starts at
  least three target durations from the end of a live playlist).
