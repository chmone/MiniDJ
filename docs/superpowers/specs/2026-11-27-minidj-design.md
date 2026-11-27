# MiniDJ design

Date: 2026-11-27. Status: approved by the owner on 2026-11-27, with the tap
and hold behaviour in "How controls feel" as the owner specified it.

## 1. What it is and why

MiniDJ is a small Windows app that puts a mixer on the numpad. It floats in a
corner of the screen and keeps working while a game or another app has focus.
It does three things:

1. It takes the sound of Spotify, or any other app pointed at it, and lets the
   user EQ, filter, loop and add effects to it before it reaches the speakers.
2. It has two decks for the user's own audio files, for real two-deck mixing.
3. It streams the result to friends through a link.

It replaces the Voicemeeter Corner HUD in `chmone/Voicemeeter-VirtualDJ-HUD`.
That HUD is a remote control: Voicemeeter and ELKA shape Spotify's sound,
VirtualDJ plays decks, and a Python install runs the overlay. Setting it up
means installing and configuring five other programs. MiniDJ does the same job
from one installer with nothing to configure.

The owner mixes Spotify most of the time, "similar to how the current app
works", and wants friends to be able to install MiniDJ and use it straight
away. It is a hobby app for the owner and friends, not a commercial product.
The owner wants it to feel like real DJ equipment: controls that move like
knobs being turned, effects that come and go musically, and loops on Spotify.

## 2. Goals, non-goals, anti-goals

**Goals**

1. One installer. It may ask for admin rights once. After it finishes, Spotify
   plays through MiniDJ with nothing else to set up.
2. Whenever MiniDJ is not running, Spotify sounds exactly as it would if
   MiniDJ had never been installed.
3. Music mode: the current HUD's Spotify controls on the numpad. Three-band
   EQ, filter, volume, mute, clutch, fades, bass drop.
4. Controls that feel like hardware. A tap moves a control one step at once,
   quick but eased, like a DJ flicking a knob. Holding a key turns it slowly.
   Nothing cuts hard or clicks.
5. Loops and effects on Spotify: loop the last beats, echo, reverb, brake,
   filter sweeps, each switched in and out in time with the music.
6. DJ mode: two decks that play the user's own files, with the HUD's DJ
   controls. Three-band EQ, filter, volume, play, cue, stop, loops, sync, bass
   swap, resets.
7. The HUD's numpad behaviour, working over any app: Num Lock off arms the
   keypad, Num Lock on gives the keyboard back.
8. The corner HUD: always on top, compact and large views, drag, opacity,
   monitor and corner choice, tray icon, keybind guide.
9. Go Live: one button makes a link. Anyone who opens it sees a page with a
   play button and a volume slider and hears the mix in high quality. It keeps
   playing while they game or watch something else. The DJ's IP address is
   not exposed.
10. Recording the mix to a file.
11. A build pipeline that produces the Windows installer and updates installed
    copies.

**Non-goals**

- Loading Spotify, Apple Music, Tidal or YouTube tracks into the decks. Those
  services only open DJ access to partner apps. Spotify comes in as live sound
  instead.
- Moving Spotify's own playback position. MiniDJ cannot rewind Spotify. Loops
  are made from MiniDJ's own recording of the last moments (section 7).
- A microphone or game sound in the stream. The owner does not want them.
- A speakers and headphones switch. That was a personal item in the old HUD.
- Mac and Linux builds. The code stays portable and the tests run on Linux,
  but only Windows is packaged and supported.
- More than two decks, video, turntables, hosting VST plug-ins, accounts, a
  public directory of streams.
- A fixed link that never changes. That is a later add-on.
- Feeding the owner's Music History project, which the HUD does from
  VirtualDJ's library today. That is a later add-on; the library keeps play
  counts and cue points so it can be added without rework.
- A code-signed installer. Windows will show its "unrecognized app" prompt.

**Anti-goals: these make it a failure even if it works**

- Spotify being silent, at any time, because MiniDJ is closed, crashed,
  frozen, killed, or uninstalled.
- Needing a second download or manual configuration before Spotify plays
  through it.
- Changing the user's default speakers or microphone.
- A control that jumps, clicks or cuts off abruptly.
- Clicks or dropouts in music that has been playing for hours.
- Touching any key while the keypad is not armed.
- Music stopping because the HUD window was hidden, closed or redrawn.
- The stream stopping because the listener's tab is in the background.
- A listener being able to see the DJ's IP address, or MiniDJ showing or
  keeping a listener's.

## 3. Constraints

- **No Windows machine in the build environment.** Development and automated
  tests run on Linux. Windows builds and Windows-only tests run in GitHub
  Actions on a Windows runner. The first run on a real PC, with real keys,
  games, Spotify and networks, is the owner's.
- **Windows gives no supported way to process one app's sound without a
  virtual audio device.** A device needs a signed driver. See section 4.
- **Per-app output routing and switching a sound device on or off are done
  through undocumented Windows interfaces**, the ones Windows' own sound
  settings use. Other tools rely on them, but Microsoft could change them.
- **Spotify does not give an app like this precise control of its playback.**
  Its tempo and beat data are closed to new apps. Play, pause and skip are
  available through Windows. Jumping to a position needs each user to sign in
  to a Spotify developer app, and is too slow to land on a beat. MiniDJ
  therefore works on the sound alone.
- **Cloudflare offers quick tunnels for testing, with no uptime promise.** The
  address is new each time a tunnel starts. A tunnel carries at most 200
  requests at once and does not pass server-sent events.
- **The build environment cannot reach vb-audio.com or Cloudflare's network.**
  The driver package is fetched by GitHub Actions, and the real tunnel is
  tested there.
- **Checked in the build environment on 2026-11-27:** a browser there encoded
  stereo Opus at 256 kbps and decoded it again with both channels intact, and
  a test signal can stand in for the audio cable. So the audio and streaming
  paths can be tested before hand-over.
- Decoded deck tracks sit in memory: roughly 60 to 115 MB per five-minute
  track.
- The repository is public, so installers can be downloaded from GitHub
  Releases without an account.

## 4. Approaches considered

### How the app is built

| Approach | For | Against |
| --- | --- | --- |
| **Electron, with the audio engine and streaming on browser technology (chosen)** | The engine tested on Linux is the same engine that runs on Windows. The real app can be driven end to end in automated tests. Fastest to extend. | Roughly 120 MB installer and more memory than a native app. Windows-only pieces (keyboard hook, routing, guard) still need separate proof. |
| Native app with a Rust audio engine | Small download, lightest next to a game. | About twice the work, and none of its Windows audio code can be exercised before a real PC. |
| Package the existing Python HUD with its own audio engine | Reuses the HUD code. | Python is a poor fit for glitch-free real-time audio, and packaged Python apps are often flagged by antivirus. |
| A website only | Nothing to install. | A browser cannot catch the numpad while a game has focus, float over other windows, or receive another app's sound. |

Electron was chosen by Claude because the owner left the how open and the main
risk is a first run that does not work.

### How Spotify's sound gets in

| Approach | For | Against |
| --- | --- | --- |
| **Bundle VB-CABLE and route Spotify to it (chosen)** | A signed, widely used virtual cable from the makers of Voicemeeter. About 1 MB. Its licence permits shipping the unmodified package inside another app's installer, including silently, provided users can see it is a VB-Audio product and where to donate. MiniDJ reads the cable as an ordinary recording device, so no custom audio-capture code is needed. | A third-party driver. Windows shows its own "install this device software?" prompt naming VB-Audio. The devices are called "CABLE Input" and "CABLE Output". The licence page could not be opened from the build environment and must be re-read before release. |
| Write and sign our own driver | Fully ours, any name. | Needs an extended-validation certificate and a Microsoft hardware account, which cost several hundred dollars a year. |
| Bundle the open-source Virtual Audio Driver | MIT licensed. | Its page says it is a beta that needs Windows test-signing mode, which anti-cheat systems generally reject. |
| Capture Spotify directly and mute its own output, with no driver | No driver and no admin prompt. | Unproven. Windows may silence the capture when the app is muted, and this cannot be checked without a Windows machine. |
| Process everything on the speakers system-wide | No per-app routing. | Game and voice-chat sound would be EQ'd and filtered too. |

VB-CABLE was chosen by Claude. The driverless route is tested on a Windows
runner during the build. If it works it can replace the driver later.

### How Spotify stays audible when MiniDJ is not running

Sending an app to the cable is a saved Windows setting. If nothing reads the
cable, that app is silent. The owner called that a design flaw.

| Approach | For | Against |
| --- | --- | --- |
| **Keep the cable switched off unless MiniDJ is running and healthy (chosen)** | Windows treats a switched-off device like an unplugged one: apps sent to it play on the normal device instead. Putting things right needs one switch, and it works whether or not Spotify is open. Spotify's sound is untouched and direct when MiniDJ is closed. | Something must flip the switch if MiniDJ dies, so a small guard program is needed. There is a brief pause in Spotify when MiniDJ starts or stops. |
| Undo each app's routing when MiniDJ stops | No device switching. | Windows only lets a running app's routing be changed. If Spotify is closed at that moment, it stays routed and is silent next time. |
| Let Windows copy the cable to the speakers ("Listen to this device") when MiniDJ is closed | Works with Spotify closed. | Spotify would always pass through the cable, and Windows' own copy is known to crackle and lag on some systems. |
| Start MiniDJ with Windows and rely on that | Simple. | Fails on a crash, or when the user quits or disables it. |

The first was chosen by Claude. Whether Windows needs admin rights to switch
the device, and that apps really fall back as expected, are both proven on a
Windows runner before anything else is built on them. If either fails, the
second and third approaches are combined instead. The requirement does not
change: see goal 2.

### How Spotify is looped

| Approach | For | Against |
| --- | --- | --- |
| **Loop MiniDJ's own recording of the last moments (chosen)** | Needs nothing from Spotify. Works for any app. Instant, and exact to the sample. | Spotify keeps playing underneath, so MiniDJ must choose what happens when the loop ends (section 5). |
| Pause Spotify for the length of the loop | Nothing is skipped. | Depends on how fast and how cleanly Spotify pauses and resumes, which MiniDJ cannot control. |
| Jump Spotify back through its web service | A real rewind. | Each user would need a Spotify developer login, and the jump takes long enough to miss the beat. |

The first was chosen by Claude. The second is tried on a real PC afterwards as
an optional refinement.

### How the link carries audio

| Approach | For | Against |
| --- | --- | --- |
| **A web server inside MiniDJ, reached through a Cloudflare quick tunnel (chosen)** | This is the model the owner uses today. No account and no hosting. Listeners talk to Cloudflare and never reach the DJ's PC, so they cannot see the DJ's IP address. Each person who installs MiniDJ gets their own tunnel, so the owner runs nothing for friends. | A new address every time. No uptime promise. Adds a 55 MB helper program to the install. Cloudflare passes each listener's address to the DJ's PC inside the request, so MiniDJ has to discard it. |
| A relay the owner hosts | A fixed address. Hides IP addresses. | The owner runs and pays for one service that carries every user's audio. |
| Direct connections between the DJ's PC and each listener | Lowest delay, nothing in the middle. | Each side can see the other's IP address, which the owner ruled out. |

The quick tunnel was chosen by the owner, and Claude found nothing better for
an app at this scale. The audio does not depend on Cloudflare specifically:
the same server works behind any tunnel or on the local network.

## 5. What the user sees and does

### Install and first run

1. The user runs `MiniDJ-Setup.exe`. The app installs for the current user.
2. The installer says it will add the VB-CABLE audio driver by VB-Audio, with
   a link to vb-cable.com. Windows asks for admin rights once and shows its
   own driver prompt. If the cable is already installed, this step is skipped.
3. If installing the cable changed the default speakers or microphone, the
   installer puts them back. The cable is left switched off.
4. MiniDJ starts. The HUD appears at the bottom right of the primary monitor
   in Music mode, with the keybind guide beside it.
5. MiniDJ switches the cable on and, when Spotify is running, points
   Spotify's output at it. After a brief pause the music continues, now
   through MiniDJ, and the HUD's meter moves.
6. Turning Num Lock off arms the keypad.

If the user declines the admin prompt, MiniDJ still installs. Music mode then
shows a button that installs the cable, and explains why it is needed.

If MiniDJ cannot point Spotify at the cable by itself, it opens the Windows
Volume mixer page and shows which box to change.

### Music mode

Music mode controls one channel: the sound arriving from Spotify. Behaviour
and numbers come from the current HUD's Music mode (`overlay.py`).

| Key, Num Lock off | Action |
| --- | --- |
| `8` / `9` | High EQ down / up 1.92 dB |
| `5` / `6` | Mid EQ down / up 1.92 dB |
| `2` / `3` | Low EQ down / up 1.92 dB |
| `0` / `.` | Filter darker / brighter |
| `Enter` | Turn the filter on or off |
| `1` / `4` | Volume down / up 2 dB |
| `7` | Mute |
| `+` | Clutch |
| `-` | Bass reset |
| `/` and `*` | Unassigned |

Every key can be reassigned to any Music action. The other actions, unassigned
by default as in the HUD, are: fade up or down 2 dB, clutch fade, bass drop
and boost, bass cut and boost, and normalize.

- **EQ.** Each band runs from −12 to +12 dB.
- **Filter.** One dial with 25 positions. The centre is off. Left of centre is
  a low-pass that closes from 16 kHz to 250 Hz in twelve steps. Right of
  centre is a high-pass that opens from 35 Hz to 2.6 kHz in twelve steps. The
  cutoff tables are in `overlay.py`. Turning the filter off keeps the
  position, shown dimmed.
- **Volume.** −60 to +12 dB.
- **Clutch.** Fades to −30 dB in 0.3 seconds. Pressing again returns to the
  earlier level in 0.4 seconds.
- **Which apps.** Spotify by default. Settings lists the apps currently making
  sound, and any of them can be sent through MiniDJ. Everything else, games
  and voice chat included, stays on its normal path with no added delay.
- **Macro keys.** A setting, off by default, also accepts Ctrl with a keypad
  key as that key, whatever Num Lock says, and lets Ctrl+Home and F13 to F24
  be assigned. This is how the owner's keyboard macros drive the current HUD.

### How controls feel

This applies to every control in both modes.

- **Tap for an immediate change.** A tap moves the EQ, filter or volume one
  step straight away. The move is quick but eased, taking a few hundredths of
  a second, as though the DJ flicked the knob. It is never an instant jump.
- **Hold to turn slowly.** Holding a key past a short delay turns the control
  slowly and steadily for as long as the key is down, and it stays where it
  is when the key is released. It does not speed up. By default it takes
  about six seconds to travel from the centre to either end. This is how a
  slow filter sweep or a gradual bass cut is played.
- **Switches fade.** Mute and unmute fade over a few hundredths of a second.
  Turning the filter on sweeps in from fully open; turning it off sweeps back
  out. Resets move home the way a tap does.
- **Effects have tails.** When an echo or reverb is let go, what is already
  ringing fades out naturally over the dry music instead of stopping dead.
- **Nothing clicks.** No change of any control, loop or effect may put a
  discontinuity in the sound.

The tap speed, the hold delay and the hold speed are settings, with defaults
chosen by ear.

### Loops and effects on Spotify

MiniDJ always holds the last minute and a half of Spotify's sound in memory
and follows its beat, showing the tempo on the HUD. That makes these possible.
They are on the keypad with Enter held, so Enter works like a shift key.

| Key, with Enter held | Action |
| --- | --- |
| `4` | Loop on or off, at the current length |
| `5` / `6` | Halve / double the loop length |
| `1` / `2` / `3` | Hold for a loop roll of 1 beat / half a beat / a quarter beat |
| `7` | Hold for a low-pass sweep down; release to open back up |
| `9` | Hold for a high-pass sweep up; release to come back down |
| `8` | Hold for echo |
| `0` | Hold for reverb |
| `.` | Brake: slow the music to a stop like a turntable; again to bring it back |
| `+` | Hold to kill the bass; release to bring it back |
| `-` | Catch up to live (see below) |
| `/` and `*` | Unassigned |

Tapping Enter alone still toggles the filter. The toggle happens when Enter is
released, and only if no other keypad key was pressed while it was down and it
was held for under half a second.

- **Loop.** Pressing loop repeats the beats that just played. The loop starts
  and ends on the beat even if the key was a little late, because it is cut
  from what was already recorded. Lengths run from 1/8 of a beat to 8 beats,
  default 4.
- **When a loop ends**, there are two behaviours, chosen in settings:
  - **Rejoin (default).** The music carries on from where Spotify is now, as
    if the song had kept running underneath. This always lands on the beat.
    It is what DJ equipment calls a loop roll or slip loop.
  - **Continue.** The music carries on from the end of the loop, so nothing
    is skipped. MiniDJ is then playing a few seconds behind Spotify. The HUD
    shows how far behind. MiniDJ catches up by itself at the next gap between
    songs, or at once when the catch-up key is pressed. It can fall at most
    one minute behind before it rejoins by itself.
- **Loop roll keys** are the hold-and-release version: held for a stutter or a
  build-up, and they always rejoin.
- **Echo and reverb** follow the tempo and ring out when released.
- **Brake** slows to a stop over about one beat. Bringing it back rejoins
  Spotify on the beat.
- **Sweeps** move like a knob while held and return smoothly when released.
- A setting makes any hold effect stay on after a quick double press, until
  pressed again.
- If MiniDJ is not confident of the beat, loops and effects use fixed lengths
  of time instead, and the HUD shows no tempo.

Music mode, large view:

```
┌──────────────────────────────────────────────┐
│ ● MINIDJ · MUSIC        KEYPAD ARMED      ↙  │
├──────────────────────────────────────────────┤
│ SPOTIFY                  124 BPM     +0.0 dB │
│ PLAYING     ▇▇▇▇▇▇▇▇▇▇▇▇▇▇▁▁▁▁▁▁             │
│ LOOP 4      ECHO                             │
├──────────────────────────────────────────────┤
│ HIGH   ━━━━━━━━━╋━━━━━━━━━             +0.0  │
│ MID    ━━━━━━━━━╋━━━━━━━━━             +0.0  │
│ LOW    ━━━━━━╋━━━━━━━━━━━━             -3.8  │
├──────────────────────────────────────────────┤
│ FILT   ━━━━━━━━━╋━━━━━━━━━           CENTER  │
├──────────────────────────────────────────────┤
│ ● LIVE 3      ○ REC                          │
└──────────────────────────────────────────────┘
```

The compact view shows only the EQ and filter rows, as the HUD does today.
Bars move smoothly with the glides. When no sound is arriving from Spotify,
the HUD says so and offers to fix the routing.

### DJ mode

DJ mode controls two decks that play audio files. The Spotify channel keeps
playing at its own settings underneath, so a set can move between Spotify and
the decks.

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
step (8%). Filter steps are 5% and volume steps are 15%. Tapping and holding
work as in Music mode.

**Hold keypad Enter, then press a key.** Play, loops and loading.

| Key, with Enter held | Action |
| --- | --- |
| `1` / `2` / `3` | Play or pause / cue / stop |
| `4` / `5` / `6` | Loop on or off / halve loop / double loop |
| `7` | Bass swap |
| `8` | Reset both decks |
| `9` | Set the selected deck's EQ to minimum |
| `0` | Sync the selected deck to the other one |
| `-` / `+` | Move the highlight up / down in the track list |
| `/` / `*` | Load the highlighted track into Deck 1 / Deck 2 |
| `.` | Load the next queued track into the selected deck |

Loop is on Enter+4 in both modes. Moving the highlight shows the track list
for a few seconds if it is hidden. The effects from Music mode can be assigned
to deck keys; they are not on the default deck layout.

Ctrl and Alt were not used for the Enter layer because games have players
holding them, which would turn an EQ nudge into a stop or a reset. A setting
offers Ctrl with a keypad key as an alternative.

**Top row with Alt, only while a MiniDJ window has focus.** The HUD's existing
shortcuts: `Alt+1` to `Alt+6` for play, cue, stop, loop, halve, double;
`Alt+Q` sync; `Alt+W` EQ minimum; `Alt+7` bass swap; `Alt+8` reset both. A
setting makes them work over other apps.

DJ mode, compact view:

```
┌───────────────────────────────────────────────┐
│ MINIDJ · DJ   ● LIVE 3    KEYPAD ARMED     ↗  │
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

The large view adds, per deck, a scrolling waveform with beat marks, loop and
sync indicators and clickable transport buttons. Below the decks it adds the
track list, a small Spotify strip, and the key hints.

### Rules for keys in both modes

- The mode is switched from the HUD, the tray, or a key the user assigns. The
  keypad follows the mode.
- MiniDJ's keypad has its own on/off switch, on the HUD and in the tray, on by
  default. The keypad is armed only when that switch is on and Num Lock is
  off. Otherwise MiniDJ captures nothing, apart from the macro keys if that
  setting is on.
- While armed, MiniDJ swallows only the key combinations it has assignments
  for, so they do not also reach the game. Everything else passes through
  untouched.
- A key press and its release always go to the same place, and a held key
  never starts repeating into another app.
- Every assignment and every step size can be changed in settings.
- A preset for keyboards without a numpad uses a toggle hotkey to arm and
  Ctrl+Alt letter chords. Its exact layout is left to the builder.

### The HUD window

The look carries over from the current HUD: dark navy panel, blue for Deck 1,
orange for Deck 2, green for active states, Segoe UI, rounded corners. Colours
and sizes are in `overlay.py`.

- The window has no frame, stays on top and never takes focus from the game.
  Dragging moves it. The diagonal button in the top right switches compact and
  large. Its position, view, monitor, corner and opacity are remembered.
- Right-click opens settings. The tray icon shows or hides the HUD and offers
  the mode switch, Go Live, copy link, settings and quit.
- Hiding the HUD does not stop the music or the stream.
- Values on screen are the real values, because MiniDJ owns the mixer.
- The keybind guide is a separate small window next to the HUD that can be
  dismissed and reopened. It shows the current mode's keys, including the
  Enter layer.

### Coming from the Corner HUD

On first run, if the Corner HUD's settings file exists, MiniDJ copies the key
assignments, macro-key settings, view, opacity, corner and monitor from it.
The speakers and headphones keys are not carried over. MiniDJ and the Corner
HUD both grab the keypad, so they should not have their keypads armed at the
same time. MiniDJ says so once if it finds the HUD running.

Voicemeeter can stay installed. MiniDJ does not use it. If a Voicemeeter
input is still the Windows default playback device, MiniDJ's sound goes
through Voicemeeter like any other app's. Spotify is moved from its old
Voicemeeter input to the cable. To retire Voicemeeter, the owner makes the
real speakers the Windows default.

### Library and loading (DJ mode)

- Add music by dropping files or folders on the HUD, or with "Add folder" in
  the library window. Dropping a file on a deck's half of the HUD loads it
  into that deck.
- Formats: MP3, AAC and M4A, FLAC, WAV, Ogg Vorbis and Opus. Copy-protected
  files are not supported.
- Each track is analysed once in the background: tempo and beat positions,
  musical key, loudness, and a waveform. Results are cached.
- The library window is a normal window with a search box and sortable
  columns. Double-click loads into the selected deck.
- The queue is the "up next" list. A setting loads the next queued track into
  a deck when its track ends.
- Two built-in demo tracks, generated by the app itself, are loaded the first
  time DJ mode is opened, so the decks are never empty.
- Tracks longer than 20 minutes are refused with a clear message.

### Going live

- **Go Live** starts the tunnel, shows the link and copies it to the
  clipboard. This takes a few seconds. The HUD shows a LIVE mark and the
  listener count.
- The link is a new `trycloudflare.com` address each time.
- The stream carries the mix exactly as the DJ hears it: the Spotify channel
  and the decks after their controls, loops and effects, then a limiter.
  Windows' volume does not affect it.
- Default quality is Opus at 256 kbps stereo, 48 kHz. Settings offer 128, 192,
  256, 320 and 510.
- The listener cap defaults to 25 and can be changed. The Go Live panel shows
  the upload a full room would use.
- A setting also shares the page on the local network.
- If the tunnel cannot start, MiniDJ says why and offers the local-network
  link.
- **Stop** ends the stream and closes the tunnel.

### Recording

**Record** writes the same mix the stream carries to a WAV file in
`Music\MiniDJ\Recordings`.

### Closing and removing

- Whenever MiniDJ is not running, apps that were sent through it play on the
  normal device, directly, as if MiniDJ were not installed. This holds
  however MiniDJ stopped: quit, crash, freeze, Task Manager, power cut.
- The same happens within a few seconds if MiniDJ is running but its audio
  has stopped for any reason. MiniDJ says so on the HUD and takes the apps
  back when it recovers.
- Starting with Windows is a setting, off by default, as with the HUD today.
- Uninstalling removes the cable if MiniDJ installed it and the user agrees.
  Either way Spotify plays normally afterwards.

## 6. What the listener sees and does

```
            MINIDJ LIVE
      DJ name  ·  3 listening

            (  ▶  PLAY  )

      Volume  ───────●─────
      ▁▃▅▇▅▃▁▃▅  level
```

- Opening the link shows the page at once. Nothing plays until they press
  play, which browsers require anyway.
- Play starts the audio after about a second. The volume slider is theirs and
  is remembered in that browser, so they can balance the stream against a
  game or a video.
- **It keeps playing in the background.** On a computer the listener can
  switch tabs, watch something else or play a game, and the stream carries
  on. The page plays through the browser's ordinary media player so the
  browser treats it like any music tab.
- On a phone the same media player gives the stream the best chance of
  carrying on with the screen off. That is expected on Android and unproven
  on iPhone, and is on the owner's checklist rather than promised.
- If the connection drops, the page reconnects by itself. If the stream has
  ended, it says so. If the room is full, it says so.
- It works in current Chrome, Edge, Firefox and Safari.
- The page loads nothing from anywhere except the DJ's link.

## 7. How it is built

### Processes

- **Main process.** App lifecycle, windows, tray, settings, the library, file
  access, the keyboard hook, app routing, the web server, the tunnel helper,
  recording to disk, updates.
- **Engine window.** A hidden window that is never shown. It owns audio input
  and output, the Spotify channel, both decks, the mixer, track decoding and
  the stream encoder. Because it is separate from the HUD, hiding, closing or
  redrawing the HUD cannot interrupt audio. It must not be throttled when
  hidden.
- **HUD window, library window, settings window, keybind guide.** They draw
  state and send actions. They hold no audio state of their own.
- **Guard.** A very small separate program, described below.

The engine is the single source of truth. It publishes state to the windows
about 30 times a second and on every discrete change. Every control is a
named action. Keys, mouse clicks, the tray and tests all send the same
actions, through the main process, to the engine. Key presses and releases
both reach the engine, because holds and hold effects depend on the release.

### Audio engine

- One audio graph at 48 kHz. A custom processor on the audio thread does the
  mixing and deck playback, independent of the user interface.
- The signal-processing code is plain TypeScript with no browser
  dependencies, so it is unit-tested directly and rendered offline in tests.
- Three channels feed the mixer: Spotify, Deck 1 and Deck 2. Each has its own
  EQ, filter, effects and volume.
- **Every control value passes through a glide** before it reaches the sound.
  A tap sets a new target and the glide gets there quickly, with easing. A
  hold moves the target slowly and steadily. This one mechanism gives the
  knob feel everywhere, and is where "nothing clicks" is enforced and tested.
- Buses: **program** (all channels after their controls, then a limiter),
  **local out** (program, to the speakers) and **broadcast** (program, to the
  stream encoder and the recorder). A **cue** bus for headphone pre-listening
  is reserved but not built.
- Output follows the Windows default device unless the user picks another.
  The cable is never offered as an output.

### Bringing Spotify in

- The engine reads the cable's recording side, "CABLE Output", as an ordinary
  input device with all voice processing switched off. Settings let the user
  pick a different input, so other virtual cables and mixers work too.
- **The cable and the speakers run on different clocks.** Left alone, the
  input slowly runs ahead of or behind the output, and a buffer between them
  overflows or empties every few minutes, which is heard as a click. The
  engine prevents this with an elastic buffer: it watches how full the buffer
  is and plays the input a few hundred parts per million faster or slower to
  keep it steady. The change is far too small to hear. This is a hard
  requirement, tested with deliberately mismatched clocks.
- The added delay on Spotify is around a tenth of a second, which does not
  matter for music.
- The main process finds the apps to route by looking at which programs have
  open sound sessions, and sets their output to the cable through the same
  per-app setting Windows' Volume mixer page uses. It watches for the apps
  starting later.
- If Spotify has been told inside its own settings to use one particular
  device, Windows' per-app setting cannot move it. MiniDJ notices that no
  sound is arriving and tells the user what to change.
- At install, and whenever it starts, MiniDJ checks that the cable has not
  become the default playback or recording device, and that the cable's own
  volume is at full.

### Staying out of the way when MiniDJ is not running

The rule: **the cable is switched on only while MiniDJ is running and its
audio is flowing.** At every other time it is switched off, and Windows plays
the routed apps on the normal device.

- MiniDJ switches the cable on when it starts and off when it quits.
- **The guard** is a tiny program MiniDJ starts alongside itself. MiniDJ
  sends it a heartbeat that includes whether the engine is passing audio. If
  the heartbeat stops or MiniDJ's process disappears, the guard switches the
  cable off and exits. This covers crashes, freezes and Task Manager.
- **At sign-in**, the guard runs once, sees whether MiniDJ is running, and
  switches the cable off if it is not. This covers a power cut while MiniDJ
  was open. It is registered by the installer and does not depend on the
  "start with Windows" setting.
- A Start menu shortcut, "Restore normal sound", does the same by hand.
- The guard does the Windows sound-settings work for MiniDJ as well: routing
  an app, switching the cable, and restoring default devices after install.
  Keeping this in a separate small program means a fault in that code cannot
  take the app down. Its language is the builder's choice.
- If switching a device needs admin rights, the installer registers the
  guard so that it can do this without prompting. That is settled by the
  Windows runner proof.

### The tape: loops, brake and beat following

- The Spotify channel records its incoming sound, before EQ and effects,
  into a rolling ninety-second buffer called the tape. EQ, filter and effects
  come after the tape, so they still act on a loop.
- **Beat following.** A tracker listens to the incoming sound and estimates
  the tempo and where the beats fall, with a confidence. It runs off the
  audio thread. The HUD shows the tempo only when confidence is high.
- **Loop.** On the key, the engine picks the beat boundary nearest to now,
  takes the stretch ending there, and repeats it, with a few milliseconds of
  crossfade at the join. The live input keeps recording into the tape.
- **Rejoin** crossfades from the loop to the live input at the end of a loop
  cycle. Because the loop is a whole number of beats, the live music is on
  the same beat.
- **Continue** keeps reading the tape from the end of the loop, so playback
  now trails the live input by the time spent looping. The engine watches for
  a quiet gap in the live input and jumps to live there, or on the catch-up
  key, or when it would exceed one minute behind.
- **Brake** reads the tape at a falling speed until it stops. Coming back
  crossfades to live on the next beat.
- **Loop roll** is a loop that always rejoins on release.
- Echo and reverb take their timing from the tracker. Without a confident
  tempo, loop and echo lengths fall back to fixed times.
- On the decks, the same loop and effect actions use each track's own beat
  grid instead of the tracker.

### Deck and mixer behaviour (DJ mode)

Values carried from the HUD's DJ mode (`dj_setup.py`, `dj_state.py`):

- **EQ.** Three bands. Each has 0 to 100% travel, 50% is neutral, and the HUD
  shows it as 0 to 200% with 100% neutral. 0% removes the band completely,
  100% is +6 dB. The curve between is the builder's.
- **Filter.** One control with 50% as off. Below 50% is a low-pass that closes
  as it moves left; above 50% is a high-pass that opens to the right. A step
  that reaches or crosses 50% lands exactly on 50%.
- **Filter on/off.** Both filters start off. While off, the filter keys still
  move a remembered position, shown in grey. Turning the filter on applies
  that position.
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
  change pitch, like a turntable.
- **Levels.** Each deck is trimmed automatically from its loudness analysis so
  tracks match.
- **End of track.** The deck stops. If auto-load is on, the next queued track
  loads, paused.

All of these glide like every other control. Tempo and beat analysis of files
assumes a steady tempo. Tracks with a drifting tempo get an approximate grid
and sync on them will slip; that is accepted. Analysis runs off the audio
thread and never delays playback.

### Keyboard

- On Windows, a low-level keyboard hook on its own thread identifies physical
  keypad keys by scan code, so it can tell the keypad's arrows from the real
  arrow keys when Num Lock is off. The identification and press-pairing rules
  come from `keyboard_controls.py` and its tests in the HUD repository.
- The rules (which key, which mode and layer, swallow or pass, tap or hold,
  pairing of press and release) are plain TypeScript, tested on any platform.
- The hook must add no noticeable delay to typing or gaming. Whether it is
  done through a foreign-function library on a worker thread or a small
  compiled add-on is the builder's choice, proven first on a Windows runner.
- On other platforms, for development and tests, keys work when a MiniDJ
  window has focus, and tests inject actions directly.

### Streaming

- The engine encodes the broadcast bus once, as Opus, in 20 millisecond
  packets. Every listener receives the same packets, so more listeners cost
  upload but almost no processor time.
- The main process runs a small web server bound to the local machine. It
  serves the listener page and sends the packets to each listener over a
  WebSocket.
- If a listener's browser or network cannot hold a WebSocket open, the page
  falls back to fetching the same packets in short ordinary requests. This
  also keeps the stream working behind tunnels that buffer long responses.
- The listener page decodes the packets itself and plays them through the
  same kind of elastic buffer as the Spotify input, holding about a second.
  That absorbs network hiccups and the difference between the DJ's clock and
  the listener's.
- **Background playback.** The page hands its sound to the browser's media
  player rather than playing it only as page audio, and nothing in the
  receive-decode-play chain depends on timers or drawing, which browsers slow
  down in background tabs. A test holds the page in a background tab and
  checks that audio keeps arriving and playing.
- A listener who falls too far behind skips forward to live. A listener whose
  connection cannot keep up has packets dropped for them alone.
- The DJ name and listener count travel on the same connection.
- **The tunnel.** MiniDJ ships Cloudflare's `cloudflared` program, pinned to a
  known version and checksum. Go Live starts it pointing at the local server,
  reads the public address it reports, and stops it when the stream ends or
  MiniDJ quits. A leftover helper from a crash is cleaned up at next start.
- The server serves nothing except the listener page and the audio.
- Cloudflare adds each listener's address to the requests it forwards. MiniDJ
  never reads those headers into anything it shows, logs or saves. A test
  checks that no listener address appears in the app's state or logs.

### Storage

Everything lives under `%APPDATA%\MiniDJ`: settings, the library index and
analysis cache, and logs. No accounts, no telemetry.

## 8. Packaging and updates

- A per-user installer built by GitHub Actions on a Windows runner. The app
  itself never runs as administrator. Only the cable's own installer, and
  registering the guard if that proves necessary, use admin rights.
- The VB-CABLE package is included unmodified. The installer, the settings
  window and the README name it as a VB-Audio product, link to vb-cable.com,
  and say it is donationware.
- GitHub Actions downloads the VB-CABLE package and `cloudflared` at build
  time and refuses to continue if their checksums differ from the pinned ones.
- The installer registers the guard's sign-in check and the "Restore normal
  sound" shortcut.
- The app checks GitHub Releases for a newer version and updates itself.
- Test builds are delivered as workflow artifacts. A public release is
  created only when the owner says so.
- One instance at a time.

## 9. Testing and what "done" means

- **Unit tests** for the signal processing: frequency response of both EQs
  and both filters, limiter ceiling, fades, the elastic buffer under
  mismatched clocks, deck playback, cue and sync. For the glide: every
  control is stepped, held and switched while a steady tone plays, and the
  output is checked for jumps. For the tape: loops are checked to be seamless
  and beat-exact, rejoin and continue to behave as described, catch-up to
  land in silence. For effects: tails decay rather than stop. For beat
  following and file analysis: generated rhythms with known tempos, including
  swung and syncopated ones. For the keyboard rules: the HUD's tests, plus
  tap, hold and the Enter layer. For the web server.
- **Browser tests** that render the real engine with a test signal standing
  in for the cable and check its output, and that connect a listener page to
  the server and verify the audio that arrives: present, stereo, at the
  configured bitrate, over both the WebSocket and the fallback, and still
  playing after the page has been in a background tab.
- **App tests** that start the real app, send actions, and check the HUD and
  the engine state, including going live and a listener receiving sound.
- **Windows runner tests**:
  - The keyboard hook with synthetic key presses.
  - Installing the cable, with default devices unchanged afterwards.
  - A helper program playing a tone is routed to the cable and its sound
    arrives in MiniDJ.
  - Fail-open: with that helper routed, MiniDJ is quit, then killed, then
    frozen, and each time the helper's tone is found on the normal device
    within five seconds. The same with the helper started only after MiniDJ
    has gone.
  - A real quick tunnel with a listener connecting through it.
  - The installer build and a launch of the packaged app.

A build is done when all of these pass on Linux and on the Windows runner and
an installer artifact exists. It is then handed to the owner with a short
checklist of what could not be proven without a real PC:

1. After install, Spotify plays through MiniDJ without any manual step, and
   the default speakers and microphone are unchanged.
2. End MiniDJ from Task Manager while Spotify plays: Spotify carries on
   through the speakers within a few seconds. Restart the PC without starting
   MiniDJ: Spotify plays normally.
3. Spotify stays clean, with no clicks, over a long session and while a game
   is running.
4. Loops on real Spotify tracks land on the beat, and the effects feel right.
5. Keypad keys act while a game has focus, and do not reach the game. With
   Num Lock on the keyboard is fully normal.
6. The HUD stays above a borderless-windowed game and never takes focus.
7. A friend on another network opens the link, hears the stream, and it keeps
   playing while they game or watch a video. A friend on a phone reports
   whether it survives the screen turning off.

## 10. Risks

| Risk | Handling |
| --- | --- |
| Switching the cable off does not make Windows fall back as expected, or needs admin rights | Proven on a Windows runner before anything depends on it. The fallbacks are in section 4. |
| The guard itself fails | The sign-in check and the "Restore normal sound" shortcut. Uninstalling always restores sound. |
| Windows changes the per-app routing interface | MiniDJ falls back to opening the Volume mixer page with instructions. |
| The cable becomes the default device, or steals the default microphone | Checked and put back at install and at every start. |
| The user already uses VB-CABLE for something else | MiniDJ asks before managing an existing cable. Settings can pick a different input. |
| Beat following is wrong on some music | Loops fall back to fixed times when confidence is low. The loop length can be nudged. The owner's checklist covers real tracks. |
| "Continue" loops confuse because Spotify's own display runs ahead of the sound | Rejoin is the default. The HUD shows the delay. Catch-up is one key. |
| VB-CABLE's licence terms differ from what was found | The licence page is re-read before the first release. If bundling is not allowed, the installer downloads the package from VB-Audio instead. |
| Cloudflare limits, changes or withdraws quick tunnels | The local-network link always works. The server is tunnel-agnostic, so another tunnel or the owner's own domain can be slotted in. |
| Background playback differs between browsers and phones | Tested in a background tab on desktop. Phones are on the owner's checklist. |
| Windows shows "unrecognized app" for an unsigned installer | Documented in the download notes. |
| Antivirus distrusts a keyboard hook or a guard program in an unsigned app | Both do only what is described here and the code is public. |
| The hook, always-on-top and focus behaviour differ on real hardware | Windows runner tests, then the owner's checklist. |
| Games run as administrator do not pass keys to a normal app | Documented. Same as the current HUD. |
| Exclusive-fullscreen games hide any overlay | Documented. Keys and audio still work. |
| Sending Spotify or other copyrighted music to other people is not covered by a personal subscription | The link is unlisted and there is no directory. What is broadcast is the DJ's responsibility. |

## 11. Build order

**Build 1: the Spotify side.**

1. Engine: the Spotify channel, glides, mixer, limiter, elastic buffer, with
   tests.
2. App shell, HUD in Music mode, actions, keys while focused, tap and hold.
3. Windows proofs on a runner, each small and separate: the keyboard hook;
   installing the cable; reading it; routing an app to it; switching the
   cable off and seeing the app fall back, with and without admin rights.
   Also the test of whether an app can be captured while muted, which decides
   if a later version can drop the driver.
4. The guard, routing, global keypad, the keybind guide, and an installer
   with the cable. **A preview build goes to the owner here** for checklist
   items 1, 2, 3, 5 and 6, while the rest of Build 1 continues.
5. The tape, beat following, loops and effects.
6. Streaming: web server, encoder, listener page, tunnel, local-network link.
7. Recording, settings, tray, key editor, importing Corner HUD settings.
8. Updates and the full Windows runner tests. Build 1 handed over.

**Build 2: the decks.**

9. Deck engine, demo tracks, DJ mode on the HUD and keypad.
10. Library, analysis, queue, sync and loops. Build 2 handed over.

## 12. After that

Proposed order. Each gets its own short design when its turn comes.

1. **Now playing**: read the current Spotify track and show it on the HUD, to
   listeners, and in a track list saved beside each recording.
2. **Loops that pause Spotify**, so a continued loop does not run behind.
3. **More effects**: flanger, phaser, gate, noise riser, sample pads.
4. **Key lock** for the decks: change tempo without changing pitch.
5. **A second live channel**, so two apps can be mixed against each other.
6. **A fixed link** on the owner's own domain.
7. **Auto-mix**: hands-free beat-matched transitions through the deck queue.
8. **Headphone cue** on a second output device.
9. **MIDI controllers.**
10. **Import a VirtualDJ library** with its tempo and cue data.
11. **Music History sync** from MiniDJ's own library.
12. **Drop the driver**, if the muted-capture test in Build 1 succeeds.

## 13. Decisions and who made them

**The owner decided**

- Spotify is the main source, mixed the way the current HUD's Music mode does.
- Asking for admin rights at install is acceptable.
- Spotify must never be silent because MiniDJ is not running.
- The stream is reached through a Cloudflare-style link, and IP addresses
  must not be exposed.
- Listening must keep working in the background.
- No microphone or game sound in the stream. No speakers and headphones
  switch.
- Spotify loops are wanted if a way can be found.
- Changes and effects should go on and off like a real DJ deck, like knobs
  being turned, with nothing cutting out hard.
- A tap changes a control at once, quick but eased. Holding turns it slowly.
- It is a non-commercial app for the owner and friends.

**Claude decided.** Each can be changed.

- Windows only. Electron.
- VB-CABLE as the bundled driver.
- The cable is switched off whenever MiniDJ is not running and healthy, with
  a small guard program to enforce it.
- Loops are cut from MiniDJ's own recording of the last minute and a half,
  follow a beat MiniDJ detects by listening, and rejoin Spotify by default.
- The effect set for Build 1: loop, loop roll, echo, reverb, brake, the two
  filter sweeps and a bass kill.
- Loops and effects sit on "hold keypad Enter, then a key" in Music mode, and
  play, loops and loading sit there in DJ mode. Tapping Enter still toggles
  the filter.
- Holding takes about six seconds from the centre to either end by default.
- Build the Spotify side first, with an early preview build for the owner to
  check the Windows-specific parts.
- Music mode and DJ mode as two keypad modes, as in the current HUD, with the
  Spotify channel still audible in DJ mode.
- Only chosen apps are routed through MiniDJ; games and voice chat are not.
- Listener addresses that Cloudflare forwards are discarded, never shown or
  saved. That is taken as meeting the owner's wish that IPs are not exposed.
- Starting with Windows is off by default.
- The Alt top-row shortcuts work only while MiniDJ has focus unless a setting
  changes that. MiniDJ's keypad has its own on/off switch.
- Opus at 256 kbps by default, a 25-listener default cap, about one second of
  listener buffering.
- Tempo changes on the decks also change pitch until key lock is added.
- Tracks over 20 minutes are refused. Recording is WAV only.
- Built-in generated demo tracks for the decks.
- Music History sync is left for later.
- No telemetry and no accounts.
- The app icon is the HUD's four-bar tray glyph.

## 14. Left to the builder

Folder layout, the user-interface library, exact EQ and filter curves, glide
times and hold speeds, the effect algorithms, the beat-following and analysis
algorithms, file formats for settings and the library cache, the packet format
between the server and the listener page, which Opus decoder the listener page
uses, the no-numpad key preset, the installer's wording, the guard's language
and how it reaches Windows, how the hook reaches Windows, and the fallback if
the cable cannot be switched as planned.
