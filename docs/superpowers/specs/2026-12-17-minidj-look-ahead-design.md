# MiniDJ look-ahead: design

Status: approved by the owner (the switch's behaviour, option A, the strip's place, look and colours in conversation on 2026-12-17; the rest "approved on the builder's judgement"). Ships in 0.2.1, with the parked Build 1 fixes.

## Why

In Music mode MiniDJ hears Spotify only as Spotify plays it, so the DJ cannot see a drop or a break coming and has to guess when to start a filter sweep, a loop or an EQ move. Look-ahead is a switch: MiniDJ plays Spotify a few bars late on purpose and shows those coming bars as a scrolling picture in the HUD, so a move can be timed to land exactly where the picture shows the change. DJ mode (Build 2) will have waveforms of whole files; this brings the same help to Spotify now.

## Goals

- One switch, off at every start, that puts the music 1, 2 or 4 bars behind Spotify (2 by default) and keeps it there until switched off.
- A strip in the HUD that shows the coming bars as a scrolling waveform coloured by bass, mids and highs, with beat and bar marks and a "now" line, smooth at screen rate.
- MiniDJ's keys act at once on what is heard, as now.
- Switching on and off is musical: on, the last bars repeat on the beat; off, MiniDJ catches up in the next gap between songs (or at once with the catch-up key).

## Non-goals

- Seeing further than the chosen bars, zooming, scrubbing, or seeing the whole song (that is DJ mode's).
- Finding the downbeat (which beat is "one"): bar marks are every fourth beat counted from the tracker's anchor and may sit on another beat of the bar; the waveform itself shows where the change is.
- Spotify's own song data (Spotify no longer offers its audio analysis to new apps), or any change to Spotify.
- A look-ahead picture in the settings window or the Go Live page.

## Anti-goals (a failure even if it works)

- Any silence other than what Spotify itself plays; the switch never inserts a gap.
- A click, a stutter or a dropout when switching, or audio dropouts from the analysis or the drawing.
- Anything that weakens "Spotify is never silent because MiniDJ is closed, crashed, frozen or unhealthy": look-ahead changes nothing in routing, the guard or the fail-open paths. If MiniDJ goes, Spotify comes back on the speakers at the live point (a few seconds ahead of what was heard).
- Added latency on MiniDJ's keys.

## How it works today (what this builds on)

- `src/dsp/loopDeck.ts`: the live input is written to a 90 s tape. The deck plays live, a loop or roll cut from the tape, the brake, or the tape some way behind live (mode `delayed`, after a "carry on" loop). `behindMs` is in its state; the HUD's effects line shows it in amber (`format.ts`, `-3.9 s`). The catch-up key (`catch_up`, Enter + `-`) crossfades a delayed deck to live in 0.08 s. A quiet stretch of the live input (under -50 dBFS RMS for 0.4 s) catches a delayed deck up by itself, landing in the quiet. Loop and roll exits go to live (`rejoin`) or carry on from the loop's end; the brake comes back to live on the next beat.
- `src/engine/core.ts` runs the deck in the AudioWorklet and posts its state every 1024 frames (about 47 times a second at 48 kHz). The beat worker sends the grid (`BeatGrid`: `periodFrames`, `anchorFrame`, `confident`) to the core; frames are counted from the first frame processed. Without a confident tempo a "beat" is `FALLBACK_BEAT_SECONDS` (0.5 s).
- The HUD (`src/renderer/hud/Hud.tsx`) is absolutely laid out from `LAYOUT` (large 366 × 306, compact 240 × 154; `src/main/hudPlacement.ts` sizes and anchors the window to its bottom corner). EQ and filter rows are centre-origin LED ladders.
- Settings are version 2 (`src/shared/settings.ts`); new fields default when absent. Actions are in `src/shared/actions.ts` (`record_toggle` is the precedent for an unassigned toggle). The Loops and effects settings section is `src/renderer/settings/sections/loops.tsx`; the tray and the HUD menu share their item groups.

## Approaches considered

1. **The engine measures the picture as the sound arrives (chosen).** The worklet splits each block of live input into bass, mids and highs and keeps one small column per 10 ms beside the tape; new columns ride with the state message to the HUD, which keeps 90 s of them and only draws. Small (about 300 bytes a second), exact, one analysis, uses the existing path. The delay reuses the deck's `delayed` mode.
2. The HUD analyses the sound: the engine would send the sound itself (about a hundred times the data) and the analysis would be done twice. Rejected.
3. The HUD reads the engine's tape directly: the engine and the HUD are separate renderer processes and cannot share that memory. Rejected.

## Behaviour (decided)

- **Switching on.** On the next beat (with a confident tempo) the deck falls back by the look-ahead length and plays on from there: the last 1, 2 or 4 bars (4, 8 or 16 beats) are heard again, then the song continues that far behind. The fall-back is the deck's ordinary crossfaded switch (no click). Without a confident tempo it falls back by the same number of fallback beats at once (2 bars = 4 s), crossfaded. If the deck is already at least that far behind (after a "carry on" loop), nothing repeats and it stays where it is. If a loop, roll or brake is under way, the fall-back happens when the deck is back on the tape.
- **While on.** The quiet-stretch catch-up does not happen. Every return that used to go to live (loop and roll exits with `rejoin`, the brake's return, a catch-up) goes to the look-ahead point instead: the tape at exactly the look-ahead length behind live. "Carry on" loops still carry on from the loop's end, so they can leave the deck further behind; the strip then shows more of what is coming. Recording and Go Live take what is heard, as now.
- **Switching off.** The quiet-stretch catch-up comes back, so the deck catches up in the next gap between songs. The catch-up key catches up at once and also switches look-ahead off.
- **Changing the length while on** (1, 2 or 4 bars): takes effect at the next switch-on; the strip and its caption show the length in force.
- **Start-up and engine restarts.** Look-ahead is off at every start. A new engine (after an engine restart) has an empty tape, so look-ahead goes off; the menu shows it off and the log says why.
- **Where the switch is.** A "Look-ahead" checkbox item in the HUD's right-click menu and in the tray menu, next to the loop choices; a "Look-ahead" group in the settings window's Loops and effects section (the switch, and "How far ahead: 1 bar / 2 bars / 4 bars"); and an action `look_ahead`, "Look-ahead on / off", unassigned by default, usable on any key or layer like other actions.
- **Settings.** `lookAhead: { bars: 1 | 2 | 4 }` (default 2) is saved; whether it is on is not. Settings stay version 2.

## The picture (decided)

- **Place.** Large view: a strip on top of the HUD, between the header band and the source block. While look-ahead is on the large view is 72 px taller (366 × 378) and everything below the header moves down 72 px; the window grows upward from its anchored bottom corner and shrinks back when it is off. Compact view: a 26 px strip under the header band, the compact view growing by 30 px (builder's layout within that). The mockup is the reference: `https://claude.ai/artifact/743o1596pRzZGuGkQETNuF` (version 2).
- **Frame.** A caption row (`LOOK-AHEAD · 2 BARS` in the legend style on the left, the time behind in amber on the right, for example `−3.9 s`), then a raised bezel (1 px `#4a453f` border, a dark top-to-bottom gradient, 7 px radius) round a recessed screen (`#0b0a09`, inset shadow), about 46 px tall in the large view.
- **Content.** The time shown runs from 0.45 × the look-ahead length before what is heard to the look-ahead length after it, scrolling right to left. A white "now" line with a small triangle marks what is heard. Each pixel column is drawn as a centred bar from that moment's bass, mids and highs: bass in `--hot` (outermost), mids in `--amber`, highs in `--ivory` (innermost), as in the mockup; what has been heard is drawn at about 30 % opacity. Bar marks (every fourth beat from the grid's anchor) are 2 px `--hot` lines across the screen; beats are short ivory ticks at top and bottom. Without a confident tempo there are no beat or bar marks.
- **While a loop, roll or brake plays,** the strip is dimmed and shows what follows the point the deck will return to, so the DJ still sees what comes after the loop. *(Changed during building:)* on a rejoin loop, a roll or the brake, that point is the look-ahead point (or live), which moves on with the song, so the strip moves on with it; a strip held still would jump when the loop ends. It holds still only when the return point is fixed: on a "carry on" loop, at the loop's end.
- **Smoothness.** The HUD draws at screen rate, placing "now" from the last state's frame count advanced by elapsed time, so it scrolls smoothly between the engine's reports.

## The engine's columns (decided)

- One column per 480 frames (10 ms at 48 kHz; at other rates the nearest whole number of frames to 10 ms), from the live input as it is written to the tape (before the music channel, the effects and the limiter, so a mute or EQ move does not change the picture).
- Each column holds three bytes: the peak of the bass (below about 200 Hz), the mids (about 200 Hz to 2.5 kHz) and the highs (above about 2.5 kHz) over its 10 ms, each from a cheap split (two one-pole or state-variable filters on the mono sum), mapped from -60 to 0 dBFS onto 0 to 255.
- Columns are numbered by the frame at which they start. The state message carries the columns made since the last one (usually two), plus the deck's heard position (the tape frame being heard) and the grid. The engine keeps nothing extra but its write index; the main process passes the columns to the HUD, which keeps 90 s of them (27 kB) and forgets the rest.
- No allocation in the worklet's audio path; the split adds well under 1 % of a block's time.

## Constraints

- Every Build 1 rule holds: test hooks only in test mode; app tests through `tests/support/launch.ts` with at least about 2 s of timing margin, closing the app in `finally`; no listener address or user name in state, logs or files; documents in plain words; runner results in `docs/windows-proofs.md` with run numbers; no release.
- Electron 45, the existing AudioWorklet, React HUD, Vitest and Playwright. No new dependency.

## Tests the builder adds

- Deck units: switching on falls back by exactly the look-ahead length on the next beat, crossfaded, with no zeros or steps; no quiet-stretch catch-up while on; loop and roll exits, the brake and catch-up return to the look-ahead point; switching off restores the gap catch-up; the catch-up key switches it off; already far enough behind means no repeat; without a tempo the fall-back is the fallback beats.
- Column units: a 60 Hz tone lands in bass, 1 kHz in mids, 8 kHz in highs; silence is 0; columns are numbered by their start frame and none is lost across block boundaries.
- HUD units: the window's time range for each length, columns mapped to pixels, beat and bar mark positions from a grid, and the hold-still rule during a loop.
- App tests (Linux): the menu item and the action toggle look-ahead; the HUD grows by 72 px and back; the strip shows; the caption and `−` time follow the length; an engine restart turns it off; settings keep the length and not the switch.
- Windows runner (installed app, managed legs): with look-ahead on and a routed tone, stopping the tone leaves it audible on Scream through MiniDJ for the look-ahead length (2 bars without a tempo = 4 s, within the test's margins), then silence; with it off the tone stops at once.
- Checklist items for the owner's PC: switching on and off on real songs (the repeat lands on the beat), timing a filter sweep to a drop seen in the strip, the strip's readability over a game, and Go Live with look-ahead on.

## Left to the builder

- The exact filter split and the dB mapping within the stated ranges; how columns are batched in the message; the HUD's canvas drawing details and colours' exact alpha; the compact view's exact layout within its 30 px; wording of log lines and the settings group's notes, in plain words.
