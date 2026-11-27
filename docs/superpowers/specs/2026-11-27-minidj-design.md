# MiniDJ design

Date: 2026-11-27. Status: awaiting approval.

## 1. What it is and why

MiniDJ is a small Windows app that turns the numpad into a two-deck DJ rig. It
floats in a corner of the screen, keeps working while a game or another app has
focus, and can broadcast the mix to other people through a link.

It is the product version of the Voicemeeter Corner HUD in
`chmone/Voicemeeter-VirtualDJ-HUD`. That HUD is a remote control: VirtualDJ
plays the tracks, Voicemeeter and ELKA shape the sound, and a Python install
runs the overlay. Setting it up means installing and configuring five other
programs. MiniDJ has to do the same job with one download and no setup, so it
makes the sound itself.

The owner wants other people to be able to download it and use it straight
away, and has invited extra capability beyond what the HUD does today.

## 2. Goals, non-goals, anti-goals

**Goals for the first build**

1. One installer, no admin rights, no other software. Sound within seconds of
   first launch, with nothing to configure.
2. Two decks that play the user's own audio files, with the HUD's mixing
   controls: three-band EQ, filter, volume, play, cue, stop, loops, sync, bass
   swap, resets.
3. The HUD's numpad layout, working globally: Num Lock off arms the keypad,
   Num Lock on gives the keyboard back.
4. The corner HUD: always on top, compact and large views, drag, opacity,
   monitor and corner choice, tray icon, keybind guide.
5. A track library: add folders, automatic BPM, key and loudness analysis,
   search, a queue, loading tracks from the numpad.
6. Go live: one button makes a link. Anyone who opens it sees a page with a
   play button and a volume slider and hears the mix in high quality.
7. Recording a set to a file.
8. A build pipeline that produces the Windows installer and updates installed
   copies.

**Non-goals for the first build**

- Loading Spotify, Apple Music, Tidal or YouTube tracks into decks. Those
  services only open DJ access to partner apps.
- Changing how another app sounds on the user's own speakers (what Voicemeeter
  does for Spotify today). That needs a virtual audio device, which means a
  driver install and admin rights.
- Mac and Linux builds. The code stays portable and the tests run on Linux,
  but only Windows is packaged and supported.
- More than two decks, video, turntable or MIDI controller support, accounts,
  a public directory of streams.
- A code-signed installer. Windows will show its "unrecognized app" prompt
  until a certificate is bought.

**Anti-goals: these make it a failure even if it works**

- Needing any other app, driver or account before it plays.
- Asking setup questions before the first sound.
- Touching any key while Num Lock is on. The keyboard must be completely
  normal when the keypad is not armed.
- The stream getting quieter when the DJ turns their own speakers down.
- Music stopping because the HUD window was hidden, closed or redrawn.

## 3. Constraints

- **No Windows machine in the build environment.** Development and automated
  tests run on Linux. Windows builds and Windows-only tests run in GitHub
  Actions. The first run on a real PC, with real keys, games and networks, is
  the owner's.
- **A link needs something on the internet.** Listeners open a web page, and
  their browser has to find the DJ's PC. That takes a hosted page and one
  small hosted service. Deploying them uses the owner's hosting account and
  needs their go-ahead.
- **Streaming can be tested in the build environment.** A probe on 2026-11-27
  sent stereo Opus at 256 kbps between two browser peers there and measured
  both channels arriving separately.
- **Direct streaming exposes IP addresses** between the DJ and each listener,
  as any peer-to-peer connection does.
- **Decoded tracks sit in memory.** A five-minute track is roughly 60 to
  115 MB while loaded.
- The repository is public, so installers can be downloaded from GitHub
  Releases without an account.

## 4. Approaches considered

**How the app is built**

| Approach | For | Against |
| --- | --- | --- |
| **Electron, with the audio engine and streaming on browser technology (chosen)** | The engine tested on Linux is the same engine that runs on Windows. Streaming to browsers uses the technology browsers already speak. The real app can be driven end to end in automated tests. Fastest to extend. | Roughly 100 MB installer and more memory than a native app. The global keyboard hook still needs a small Windows-specific piece. |
| Native app with a Rust audio engine (Tauri) | Roughly 10 MB installer, lightest next to a game. | About twice the work. Its Windows audio and streaming paths cannot be exercised before reaching a real PC, so the first run is riskier. |
| Package the existing Python HUD with its own audio engine | Reuses the HUD code. | Python is a poor fit for glitch-free real-time audio, and packaged Python apps are often flagged by antivirus. |
| A website only | Nothing to install. | A browser cannot catch the numpad while a game has focus and cannot float over other windows, which is the whole idea. |

Electron was chosen by Claude because the owner left the how open, and because
the main risk in this project is a first run that does not work.

**How the link carries audio**

| Approach | For | Against |
| --- | --- | --- |
| **Direct from the DJ's PC to each listener (chosen)** | No server carries audio, so nothing to pay for. About a second of delay. | Each listener uses the DJ's upload, which limits a stream to roughly 25 listeners on home internet. A minority of listeners on strict networks cannot connect. Shows IP addresses to each other. |
| Through a relay the owner runs | Hundreds of listeners, works on every network, hides IP addresses. | Bandwidth cost grows with every listener of every MiniDJ user. |

Direct was chosen by Claude. The design keeps a place for a relay (section 12).

## 5. What the DJ sees and does

### First run

1. The user runs `MiniDJ-Setup.exe`. It installs for the current user without
   an admin prompt and starts the app.
2. The HUD appears at the bottom right of the primary monitor in the large
   view. Two built-in demo tracks are already loaded, one per deck, and the
   keybind guide is open beside it.
3. Sound goes to the Windows default output device. Clicking play on a deck, or
   turning Num Lock off and pressing the play key, starts music.
4. In the background the app scans the user's Music folder and analyses what it
   finds. Tracks appear in the library as they finish.
5. A stream link already exists and is shown in the Go Live panel.

The demo tracks are generated by the app itself (short loops at known tempos),
so there is no licensing question and the app is never silent on first run.

### The HUD

The look carries over from the current HUD: dark navy panel, blue for Deck 1,
orange for Deck 2, green for active states, Segoe UI, rounded corners. Colours
and sizes are in `overlay.py` in the HUD repository.

Compact view:

```
┌───────────────────────────────────────────────┐
│ MINIDJ   ● LIVE 3        KEYPAD ARMED      ↗  │
├───────────────────────┬───────────────────────┤
│▌DECK 1         124.0  │ DECK 2         126.0  │
│ Track title - Artist  │ Track title - Artist  │
│ ▁▃▅▇▅▃▁▃▅▇▅▃   -2:31  │ ▁▃▅▇▅▃▁▃▅▇▅▃   -4:02  │
│ HIGH ━━━━━╋━━━━ 100%  │ HIGH ━━━━━╋━━━━ 100%  │
│ MID  ━━━━━╋━━━━ 100%  │ MID  ━━━━━╋━━━━ 100%  │
│ LOW  ━━━╋━━━━━━  70%  │ LOW  ━━━━━╋━━━━ 100%  │
│ FILT ━━━━━╋━━━━  OFF  │ FILT ━━╋━━━━━ LP 35%  │
│ VOL  ━━━━━━━━━━ 100%  │ VOL  ━━━━━━━     70%  │
├───────────────────────┴───────────────────────┤
│ / *  SELECT DECK   ·   NUM ENTER  FILTER      │
└───────────────────────────────────────────────┘
```

Large view adds, per deck, a scrolling waveform with beat marks, loop and sync
indicators and clickable transport buttons. Below the decks it adds a master
level meter, the track list (queue and library), the Go Live and Record
buttons, and the key hints.

Behaviour carried over from the HUD:

- The window has no frame, stays on top and never takes focus from the game.
  Dragging moves it. The diagonal button in the top right switches compact and
  large. Its position, view, monitor, corner and opacity are remembered.
- Right-click opens settings. The tray icon shows or hides the HUD and offers
  Go Live, copy link, settings and quit.
- Hiding the HUD does not stop the music or the stream. Quit does.
- The selected deck is highlighted. Values on screen are the real values, not
  estimates, because MiniDJ owns the mixer.
- The footer says when Num Lock is on and the keypad is therefore not armed.
- The keybind guide is a separate small window next to the HUD that can be
  dismissed and reopened.

### Controls

Every control is a named action. Keys, mouse clicks, the tray and tests all
send the same actions. All bindings can be changed in settings. Step sizes are
settings too.

**Keypad, Num Lock off.** Same layout as the HUD's DJ mode.

| Key | Action |
| --- | --- |
| `/` and `*` | Select Deck 1 or Deck 2 |
| `8` / `9` | High EQ down / up |
| `5` / `6` | Mid EQ down / up |
| `2` / `3` | Low EQ down / up |
| `0` / `.` | Filter left / right |
| `1` / `4` | Volume down / up |
| `7` | Reset the selected deck's EQ |
| `-` | Centre the selected deck's EQ and filter |
| `+` | Volume to zero, or to full if it is already zero |
| `Enter` | Turn the selected deck's filter on or off |

Bare keys take the coarse EQ step (15% of travel). Holding Alt takes the fine
step (8%). Filter steps are 5% and volume steps are 15%.

**Hold keypad Enter, then press a key.** New. Enter works like a shift key for
the keypad, so play, loops and loading also live there and can be done with
one hand.

| Key | Action |
| --- | --- |
| `Enter+1` / `2` / `3` | Play or pause / cue / stop |
| `Enter+4` / `5` / `6` | Loop on or off / halve loop / double loop |
| `Enter+7` | Bass swap |
| `Enter+8` | Reset both decks |
| `Enter+9` | Set the selected deck's EQ to minimum |
| `Enter+0` | Sync the selected deck to the other one |
| `Enter+-` / `Enter++` | Move the highlight up / down in the track list |
| `Enter+/` / `Enter+*` | Load the highlighted track into Deck 1 / Deck 2 |
| `Enter+.` | Load the next queued track into the selected deck |

Tapping Enter alone still toggles the filter. The toggle happens when Enter is
released, and only if no other keypad key was pressed while it was down and it
was held for under half a second. Moving the highlight shows the track list
for a few seconds if it is hidden.

Ctrl and Alt were not used for this layer for two reasons. Games have players
holding Ctrl or Alt, which would turn an EQ nudge into a stop or a reset. And
the owner's macro keys already send Ctrl + keypad chords to the current HUD. A
setting offers Ctrl + keypad as an alternative.

**Top row with Alt, only while a MiniDJ window has focus.** The HUD's existing
shortcuts: `Alt+1` to `Alt+6` for play, cue, stop, loop, halve, double;
`Alt+Q` sync; `Alt+W` EQ minimum; `Alt+7` bass swap; `Alt+8` reset both. They
are not captured globally by default, because games and other apps use Alt
with number keys. A setting makes them global.

**Other rules**

- MiniDJ's keypad has its own on/off switch, on the HUD and in the tray, on by
  default. The keypad is armed only when that switch is on and Num Lock is off.
  Otherwise MiniDJ captures nothing.
- While armed, MiniDJ swallows only the key combinations it has bindings for,
  so they do not also reach the game. Everything else passes through
  untouched, including Ctrl, Shift or Windows held with a keypad key.
- A key press and its release always go to the same place, and a held key
  never starts repeating into another app.
- F13 to F24 can be bound, for macro keyboards.
- A second preset for keyboards without a numpad uses a toggle hotkey to arm
  and Ctrl+Alt letter chords. Its exact layout is left to the builder.

**Running next to the current Corner HUD.** The owner may keep the HUD for
Spotify. Both apps arm on Num Lock off, so MiniDJ must be first in line for
keys while its keypad is on, and out of the way when it is off. Windows calls
the most recently installed keyboard hook first, so MiniDJ re-installs its
hook each time its keypad is switched on. With the keypad on, MiniDJ's keys
win and the HUD's Ctrl + keypad chords still reach the HUD. With it off, the
HUD behaves as if MiniDJ were not running. MiniDJ shows a one-time note when
it finds the Corner HUD running.

### Library and loading

- Add music by dropping files or folders on the HUD, or with "Add folder" in
  the library window. Dropping a file on a deck's half of the HUD loads it into
  that deck.
- Formats: MP3, AAC and M4A, FLAC, WAV, Ogg Vorbis and Opus. Copy-protected
  files are not supported.
- Each track is analysed once in the background: tempo and beat positions,
  musical key, loudness, and a waveform. Results are cached.
- The library window is a normal window with a search box and sortable columns
  (title, artist, BPM, key, length). Double-click loads into the selected deck.
- The queue is the "up next" list. Tracks can be queued from the library, and
  a setting loads the next queued track into a deck when its track ends.
- Tracks longer than 20 minutes are refused with a clear message in the first
  build. (Claude's call, to bound memory.)

### Going live

- **Go Live** connects to the MiniDJ live service, shows the link and copies it
  to the clipboard. The HUD shows a LIVE mark and the listener count.
- The link is the address of the listener page plus a room code. It is the
  same every time for a given install, so it can be shared once. Settings can
  replace it with a new one.
- The stream carries the mix after the limiter, at its own level. The DJ's
  local volume does not affect it.
- Default quality is Opus at 256 kbps stereo, 48 kHz. Settings offer 128, 192,
  256, 320 and 510.
- The listener cap defaults to 25 and can be changed. The Go Live panel shows
  the upload a full room would use.
- An optional DJ name and the current track title are shown to listeners.
- If the live service cannot be reached, Go Live offers a local-network link
  that works for anyone on the same network.
- **Stop** ends the stream. Listeners see that the stream has ended.

### Recording

**Record** writes the same mix the stream carries to a WAV file in
`Music\MiniDJ\Recordings`, with a text file listing which track started when.

## 6. What the listener sees and does

```
            MINIDJ LIVE
      DJ name  ·  3 listening

            (  ▶  PLAY  )

      Volume  ───────●─────
      Now playing: Title - Artist
      ▁▃▅▇▅▃▁▃▅  level
```

- Opening the link shows the page at once. Nothing plays until they press
  play, which browsers require anyway.
- Play connects to the DJ and starts audio. The volume slider is theirs and is
  remembered in that browser.
- If the DJ is not live yet, the page says so and starts on its own when they
  go live, as long as the listener has pressed play and kept the page open.
- If the connection drops, the page reconnects by itself.
- If the room is full or the listener's network blocks the connection, the page
  says which.
- It works in current Chrome, Edge, Firefox and Safari, on desktop and phone.
  Listening needs the page to stay open.

## 7. How it is built

### Processes

- **Main process.** App lifecycle, windows, tray, settings, the library, file
  access, the keyboard hook, recording to disk, updates.
- **Engine window.** A hidden window that is never shown. It owns audio output,
  both decks, the mixer, track decoding and the stream connections. Because it
  is separate from the HUD, hiding, closing or redrawing the HUD cannot
  interrupt audio. It must not be throttled when hidden.
- **HUD window, library window, settings window, keybind guide.** They draw
  state and send actions. They hold no audio state of their own.

The engine is the single source of truth. It publishes state (positions,
values, levels) to the windows about 30 times a second and on every discrete
change. Actions flow from any source through the main process to the engine.

### Audio engine

- One audio graph at 48 kHz. A custom processor on the audio thread does the
  deck playback and mixing, so everything is sample-accurate and independent of
  the user interface.
- The signal-processing code (deck, EQ, filter, fader, limiter, meters, sync
  maths, demo-track generator) is plain TypeScript with no browser
  dependencies, so it is unit-tested directly and rendered offline in tests.
- Three buses leave the engine: **program** (both decks after their faders,
  then a limiter), **local out** (program times the DJ's monitor volume, to the
  speakers) and **broadcast** (program at its own level, to the stream and the
  recorder). A **cue** bus for headphone pre-listening is reserved but not
  built in the first version.
- Each deck's level is trimmed automatically from its loudness analysis so
  tracks match. The limiter stops two loud tracks from clipping.
- Output follows the Windows default device unless the user picks another.

### Deck and mixer behaviour

Values carried from the HUD's DJ mode (`dj_setup.py`, `dj_state.py`):

- **EQ.** Three bands. Each has 0 to 100% travel, 50% is neutral, and the HUD
  shows it as 0 to 200% with 100% neutral. 0% removes the band completely, 100%
  is +6 dB. The curve between is the builder's, and must be free of clicks.
- **Filter.** One control with 50% as off. Below 50% is a low-pass that closes
  as it moves left; above 50% is a high-pass that opens to the right. A step
  that reaches or crosses 50% lands exactly on 50%.
- **Filter on/off.** Both filters start off. While off, the filter keys still
  move a remembered position, shown in grey. Turning the filter on applies that
  position.
- **Volume.** 0 to 100%. The toggle key sets 0, or 100 if it is already 0.
- **Reset EQ** sets the three bands to neutral. **Centre** sets the bands to
  neutral and the filter to 50%, and leaves volume and filter on/off alone.
  **EQ minimum** sets the three bands to 0.
- **Bass swap.** The deck with the higher low band goes to 0% and the other to
  60% of travel. If they are equal, the selected deck gets the boost.
- **Reset both** returns both decks to neutral EQ, filters centred and off,
  full volume, and selects Deck 1.
- **Play/pause, cue, stop.** Cue while paused sets the cue point; cue while
  playing returns to it and pauses; holding cue plays until released. Stop
  pauses, and a second stop returns to the start.
- **Loop.** Toggles a loop of the current size, starting on the nearest beat.
  Sizes run from 1/8 to 32 beats, default 4.
- **Sync.** Matches the selected deck's tempo to the other deck and lines up
  the beats. If the tempos differ by more than 16%, it tries half or double
  time; if still out of range it does nothing and says so. Tempo changes also
  change pitch in the first build, like a turntable.
- **End of track.** The deck stops. If auto-load is on, the next queued track
  loads, paused.

### Analysis

Tempo and beat positions assume a steady tempo, which fits electronic and most
recorded pop music. Tracks with a drifting tempo get an approximate grid and
sync on them will slip; that is accepted for the first build. Analysis runs off
the audio thread at low priority and never delays playback.

### Keyboard

- On Windows, a low-level keyboard hook on its own thread identifies physical
  keypad keys by scan code, so it can tell the keypad's arrows from the real
  arrow keys when Num Lock is off. The identification and press-pairing rules
  come from `keyboard_controls.py` and its tests in the HUD repository.
- The rules (which key, which layer, swallow or pass, pairing of press and
  release) are plain TypeScript, tested on any platform.
- The hook must add no noticeable delay to typing or gaming. Whether it is done
  through a foreign-function library on a worker thread or a small compiled
  add-on is the builder's choice, proven first with a spike on a Windows runner.
- On other platforms, for development and tests, keys work when a MiniDJ window
  has focus, and tests inject actions directly.

### Streaming

- The engine window makes one WebRTC connection per listener and sends the
  broadcast bus as stereo Opus in music mode, with error correction on and
  silence suppression off.
- The listener page asks its browser to buffer about a second, trading delay
  for smooth playback.
- Track title and DJ name travel to listeners inside the same connection, so
  the live service never sees them.
- Public STUN servers are used to find a route. A relay (TURN) is not used in
  the first build; the service can hand out relay settings later.

### The live service

Two parts, both in this repository.

**The listener page** is a static site. Its address is what every shared link
points at, so it must outlive any change of hosting behind it. It carries a
small configuration file naming the introduction service and the STUN servers.
The page and the app both read that file, so the service can move without
breaking a link.

**The introduction service** is one small Node program. It introduces
listeners to the DJ over WebSocket. No audio passes through it and it stores
nothing.

- A room code is derived from a secret kept in the app's settings, so only that
  install can host that room and the service needs no database or accounts.
- It relays connection messages between a host and its listeners, tells the
  host when listeners come and go, and tells listeners when the host leaves and
  returns.
- It limits message size, message rate and listeners per room.
- The same program, serving the same page, runs inside the app for the
  local-network fallback and in automated tests, so the public deployment is
  the tested code.

**Hosting.** The owner already runs a site and services on Render, so both
parts go there, deployed from this repository:

- The listener page as a Render static site. Static sites are free and do not
  sleep, so the page always opens at once.
- The introduction service as a free Render web service. A free service sleeps
  after 15 minutes without traffic and takes about a minute to wake. The app
  connects when it starts and stays connected, which wakes the service before
  the user reaches Go Live and keeps it awake while any copy of the app is
  open. A workspace gets 750 free hours a month; the owner's workspace has no
  other free web services (checked 2026-11-27), so one always-on service fits.
  Moving it to a paid instance later needs no code change.
- The service may restart at any time. The app reconnects and re-registers its
  room; listeners already connected keep hearing audio, because audio does not
  pass through the service.

Creating these two services uses the owner's Render account and needs their
go-ahead. It happens before the first build is handed over, so that build can
make internet links. Without the go-ahead, the first build ships with
local-network links only and the internet link follows later.

The link's address will be the static site's `onrender.com` name. A domain the
owner controls can be attached later; the `onrender.com` address keeps working
beside it, so links shared before then survive.

### Storage

Everything lives under `%APPDATA%\MiniDJ`: settings, the library index and
analysis cache, and logs. No accounts, no telemetry.

## 8. Packaging and updates

- A per-user installer built by GitHub Actions on a Windows runner. No admin
  rights.
- The app checks GitHub Releases for a newer version and updates itself.
- Test builds are delivered as workflow artifacts. A public release is created
  only when the owner says so.
- One instance at a time. "Start with Windows" is a setting, off by default.

## 9. Testing and what "done" means

- **Unit tests** for the signal processing (frequency response of EQ and
  filter, full cut at zero, limiter ceiling, playback rate, loops, cue, sync),
  for analysis (tempo and key on generated tracks with known answers), for the
  keyboard rules (ported from the HUD's tests), and for the live service.
- **Browser tests** that render the real engine and check its output, and that
  connect a listener page to a host through the live service and verify the
  audio that arrives: present, stereo, at the configured bitrate.
- **App tests** that start the real app, send actions, and check the HUD and
  the engine state, including going live and a listener receiving sound.
- **Windows runner tests**: the keyboard hook with synthetic key presses, the
  installer build, and a launch of the packaged app.

The first build is done when all of these pass on Linux and on the Windows
runner and an installer artifact exists. It is then handed to the owner with a
short checklist of what could not be proven without a real PC:

1. Keypad keys act while a game has focus, and do not reach the game.
2. Num Lock on returns a fully normal keyboard.
3. The HUD stays above a borderless-windowed game and never takes focus.
4. Audio is clean while a game is running.
5. A phone on mobile data can open the link and hear the stream. (Only if the
   Render services were created; otherwise this waits.)
6. With the Corner HUD also running, each app's keys work when expected.

## 10. Risks

| Risk | Handling |
| --- | --- |
| Windows shows "unrecognized app" for an unsigned installer | Documented in the download notes. Signing is a later step. |
| Antivirus distrusts a keyboard hook in an unsigned app | The hook only reads keys it has bindings for and the code is public. Signing helps. |
| Some listeners cannot connect without a relay | The page explains it. The relay add-on fixes it. |
| The hook, always-on-top and focus behaviour differ on real hardware | Windows runner tests, then the owner's checklist. |
| Games run as administrator do not pass keys to a normal app | Documented. Same as the current HUD. |
| Exclusive-fullscreen games hide any overlay | Documented. Keys and audio still work. |
| Streaming copyrighted music publicly can need a licence | Links are unlisted and there is no public directory. The DJ is responsible for what they broadcast. |

## 11. Build order

1. Engine: decks, mixer, limiter, demo tracks, with tests.
2. App shell and HUD, actions, keys while focused.
3. Keyboard hook spike on a Windows runner, then global keypad and the guide.
4. Library, analysis, queue, sync and loops.
5. Streaming: introduction service, host side, listener page, local-network
   link.
6. Deploy the listener page and the introduction service to Render, with the
   owner's go-ahead, and build their addresses into the app.
7. Recording, settings, tray, key editor.
8. Installer, updates, Windows runner tests. First build handed over.

## 12. After the first build

Proposed order. Each gets its own short design when its turn comes.

1. **Key lock**: change tempo without changing pitch.
2. **Effects on keys**: echo, reverb, beat repeat, brake, and sample pads.
3. **Microphone** with automatic music ducking while talking.
4. **PC audio into the stream**: send Spotify, a browser or a game to
   listeners with EQ and filter applied. The DJ still hears the original app
   directly.
5. **Auto-mix**: hands-free beat-matched transitions through the queue.
6. **Headphone cue** on a second output device.
7. **Relay**: listeners on strict networks, bigger audiences, hidden IP
   addresses.
8. **MIDI controllers.**
9. **Listener page extras**: track history, reactions.
10. **Import a VirtualDJ library** with its tempo and cue data.
11. **Signed installer.**
12. **Mac build.**

## 13. Calls Claude made

These were not decided by the owner. Each can be changed.

- Windows only for the first build.
- Electron, and direct listener connections (section 4).
- Play, loops, sync and loading on "hold keypad Enter, then a key"; the Alt
  top-row shortcuts work only while MiniDJ has focus unless a setting makes
  them global.
- MiniDJ's keypad has its own on/off switch so it can run next to the current
  Corner HUD.
- Built-in generated demo tracks, and scanning the Music folder on first run.
- Opus at 256 kbps by default, a 25-listener default cap, about one second of
  listener buffering.
- A permanent link per install.
- Tempo changes also change pitch until key lock is added.
- Tracks over 20 minutes are refused in the first build.
- Recording is WAV only in the first build.
- The listener page and introduction service go on Render, where the owner
  already hosts, on its free tiers to start. Links use the `onrender.com`
  address until the owner attaches a domain.
- No telemetry and no accounts.
- The app icon is the HUD's four-bar tray glyph.

## 14. Left to the builder

Folder layout, the user-interface library, exact EQ and filter curves, the
analysis algorithms, file formats for settings and the library cache, the
message format between the app and the live service, the no-numpad key preset,
the installer's wording, and how the hook reaches Windows.
