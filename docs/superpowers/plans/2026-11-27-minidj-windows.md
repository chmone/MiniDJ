# MiniDJ Windows Integration and Preview Build Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** A Windows preview installer in which Spotify plays through MiniDJ's Music mode, the keypad works over any app, and Spotify sounds normal whenever MiniDJ is not running.

**Architecture:** A small Rust program, `minidj-helper.exe`, does everything that needs Windows interfaces: switching and routing sound devices, the guard that restores normal sound, the global keyboard hook, and test tools. The Electron app runs it as short commands that print JSON, as a long-running key source with JSON lines, and as a detached guard that watches a beat file. Every Windows behaviour the design depends on is first proven on a GitHub Actions Windows runner with two virtual sound devices, before the app is built on it. An NSIS installer bundles the helper and VB-CABLE.

**Tech Stack:** Rust (edition 2021) with the `windows` 0.61 and `wasapi` 0.27 crates, electron-builder 26.18.0, NSIS, GitHub Actions `windows-latest`, PowerShell and Node scripts for runner setup.

**Spec:** `docs/superpowers/specs/2026-11-27-minidj-design.md`. This plan covers build-order steps 3 and 4. It builds on `2026-11-27-minidj-core.md`; Tasks 1 to 6 here need only the repository scaffold from that plan's Task 1 and can run alongside it. Tasks 7 onward need the whole core plan.

**Reference code:** `/home/user/Voicemeeter-VirtualDJ-HUD/keyboard_controls.py` (`identify_key`, `ShortcutPresses`) and `overlay.py` (`WindowsFilterHotkeys`) for the keyboard hook.

## Global Constraints

- The anti-goal that governs this plan: Spotify must never be silent because MiniDJ is closed, crashed, frozen, killed or uninstalled. After MiniDJ stops by any means, a routed app must be audible on the normal device within five seconds.
- The cable is switched on only while MiniDJ is running and its audio is flowing.
- Installing must not change the user's default speakers or microphone.
- The app never runs as administrator. Only the VB-CABLE setup program is run with admin rights (plus the scheduled tasks in Task 6a, if that task is needed).
- The keyboard hook reports and swallows only key combinations in the table the app gives it, plus keypad keys pressed while keypad Enter is held as the layer key and the keypad is armed. It never reports a key outside the keypad. While the keypad is not armed (its switch is off, or Num Lock is on) it swallows nothing, apart from table entries that are marked as ignoring Num Lock.
- The helper never shows a console window: it is built for the Windows GUI subsystem and prints JSON to its standard output.
- The VB-CABLE package is shipped unmodified. The installer and README name it as a VB-Audio product, link to `www.vb-cable.com`, and say it is donationware.
- The cable is recognised by the text `VB-Audio Virtual Cable` in the device name. The app's Windows executable is `MiniDJ.exe`.
- No code in `src/` may import a Windows-only module at load time; everything must still run and pass on Linux with the helper absent or faked.
- Tone tests: `test tone` plays a sine at −12 dBFS. "Hears it" means `toneDb > -45`. "Does not hear it" means `toneDb < -70`.
- Commit after every task with the attribution lines from the session instructions. Never mention a model name in code, comments or docs.

## Review Focus

1. VB-CABLE was already installed before MiniDJ. Expected: the installer skips its setup and asks before MiniDJ uses that cable (a silent install leaves it alone); without a yes MiniDJ never switches, routes into or listens to it; and uninstalling MiniDJ never offers to remove it. Pinned in Tasks 10, 10b and 11.
2. A routed app keeps playing on another device because it was told inside its own settings to use that device. Expected: MiniDJ reports that the app is not following, instead of sitting silent. Pinned in Task 7.
3. The helper program is missing or blocked by antivirus. Expected: the app starts and plays, the HUD says keys or routing are unavailable, nothing crashes or respawns in a tight loop. Pinned in Tasks 7 and 9.
4. A helper process dies in the middle of a session. Expected: it is restarted with a growing delay, and any key it was holding is released. Pinned in Tasks 8 and 9.
5. The cable is the Windows default playback or recording device when MiniDJ starts. Expected: MiniDJ moves the default to another device before it plays into it; with no other device it leaves routing off and says so. Pinned in Tasks 2 and 5.

## Amendments made during execution

Each line is a decision taken while the plan was being carried out. Where it differs from a task's text below, the amendment holds. What the Windows machine showed is recorded in `docs/windows-proofs.md`.

- **Task 6a was not needed.** The Windows run showed that a standard user can switch the cable (proof P17). There are no `elevate` commands and no scheduled tasks; every sentence below that starts "If Task 6a was done" is void.
- **Task 7, hear before you move.** Apps are routed to the cable only while the engine reports the cable input open (`ok` or `silent`).
- **Task 7, let go cleanly.** Letting go first clears the routes of the running routed apps, then switches the cable off.
- **Task 7, microphone access.** Recording from the cable needs Windows' microphone privacy setting. When it is denied the cable is not switched on, the problem is `mic-blocked` (HUD: `MIC BLOCKED`), the menu offers the Windows settings page, and the answer is asked again on every tick.
- **Task 7, an engine that stops answering** is let go on the next tick; a live engine that reports no audio keeps `RELEASE_AFTER_MS`.
- **Task 7, a cable found switched on is never left on unheld:** from launch, before the engine flows, and whenever routing does not take hold.
- **Task 7, taking hold needs flowing audio,** also when routing is switched back on. The manager is started on the engine's first flowing state.
- **Task 7, quitting.** The shutdown steps also run when the app is asked to quit by a signal or by `app.quit()`. Helper runs still in flight at exit are killed unless they switch the cable off or clear a route.
- **Task 7 and 8, names.** The one-shot helper runner is `runJson` (the text below says `runOnce`). The wiring between the routing manager and the bus is `attachRouting` in `src/main/routing.ts`.
- **Task 8, what the heartbeat means.** The beat is `ok` unless the cable may be on while the engine has not passed audio for more than `RELEASE_AFTER_MS + 1000` ms. The guard runs from the app's start to its quit, and is started before the cable is first switched on.
- **Task 8, no guard, no hold.** If the guard cannot be started or the beat file cannot be written, apps are not sent through the cable and the HUD shows `NO GUARD`.
- **Task 8, quit order.** `stop` is written only when the routing manager reports that the cable is not on; otherwise the guard switches it off when the process ends.
- **Task 8, a guard that has acted is noticed.** When the guard is found gone, the routing manager looks at the cable again.
- **Task 9.** Disarming (Num Lock on, or the key source becoming unavailable) lets go of everything a held key was turning. The restart delay returns to 1 s only after a helper has run for 30 s. Only one key source drives the engine at a time.
- **Task 10, an existing cable.** The design says MiniDJ asks before managing a cable that was already there. The installer asks (default No; a silent install leaves such a cable alone), keeps its record in `HKCU\Software\MiniDJ` (`CableInstalledByMiniDJ`, `ManageCable`), and says yes to the app with the marker file `resources\vbcable\managed-by-minidj`. Without a yes nothing is registered and no cable command is run, at install, upgrade or uninstall. Task 10b makes the app honour the marker; the app's own "Install the audio cable…" from Task 7 is replaced by a note to run Setup again.
- **Task 10, the workflow.** The `installer` job runs beside `proofs`, not after it. The preview is taken only from a run in which every job is green.
- **Task 11, three legs:** `fresh`, `preinstalled` (the record says yes before the silent install) and `declined` (an existing cable and no record), plus checks of the microphone switch and of an upgrade.
- **Task 7, the defaults after the cable is on (final review C1).** Taking hold runs `avoidCableDefaults` after `cableOn` and before the first route is set (Windows never reports a switched-off cable as a default, and makes a remembered one the default again when it is switched on), and again every `ROUTE_POLL_MS` while holding; with no other playback device it lets go with `no-speakers`. The check before switching on stays: with no other playback device to begin with, the cable is not switched on at all.
- **Task 7, an input that is not heard (final review I1).** The engine reports an open input whose frames have stopped arriving for 3 s as `missing` and opens it again; while holding, `starting` counts like `missing`, and either one for `INPUT_MISSING_AFTER_MS` lets go. `silent` (a paused app) is heard and never lets go.
- **Tasks 7 and 8, a helper that cannot be started (final review I2).** It is tried again after 1 s, doubling to 30 s, and meanwhile the problem is `helper-blocked` (HUD `HELPER BLOCKED`). A cable that was, or may have been, on when that began counts as on: the beat turns `bad` by its rule, and `stop` is written to the guard only when the cable is known to be off or absent. This corrects the earlier rules for the beat and the quit, under which a cable published as `unavailable` counted as off.
- **Task 10, a running MiniDJ at upgrade and uninstall (final review I3).** `installer/minidj.nsh` defines `customCheckAppRunning`: when MiniDJ manages the cable, the installed helper switches it off; a running MiniDJ is asked to quit by a second launch with `--quit`, which runs its shutdown steps, and Setup waits at most 10 s for it to be gone; then electron-builder's own check ends whatever is left.
- **The engine window (final review I5).** An engine window whose page process ends, or that is destroyed, other than at quit, is replaced after 1 s, doubling to 30 s (back to 1 s after one has run for 30 s); after three in a row without such a run the HUD says `AUDIO STOPPED · RESTART MINIDJ` until an engine passes audio again. A new engine starts with its controls at their starting values.
- **A log file (final review I6).** `minidj.log` in the app's data folder (`%APPDATA%\MiniDJ`), rotated to one `minidj.log.old` at 1 MB: a line at start, each take-hold and let-go of the cable with its reason, and the main process's warnings and errors (the engine's reach it), with the user's home folder written as `~`. It never throws and never makes the audio or the keys wait.

## File Structure

```
native/helper/Cargo.toml
native/helper/src/  main.rs cli.rs keyid.rs decider.rs watch.rs dsp.rs
native/helper/src/win/  mod.rs endpoints.rs policy.rs cable.rs sessions.rs route.rs defaults.rs
                        guard.rs hook.rs tone.rs listen.rs witness.rs sendkeys.rs muted.rs
src/main/helper/   helperPath.ts jsonProcess.ts audioCtl.ts guardClient.ts
src/main/routing.ts
src/main/keys/helperKeySource.ts
installer/minidj.nsh   electron-builder.yml   resources/icon.ico
scripts/fetch-vendor.mjs   vendor/vendor.lock.json
tests/windows/  setup-audio.ps1 proofs.mjs
tests/support/fake-helper.mjs
.github/workflows/windows.yml
docs/windows-proofs.md   docs/preview-checklist.md   README.md
```

`cli.rs`, `keyid.rs`, `decider.rs`, `watch.rs` and `dsp.rs` are portable and unit-tested on Linux. Everything under `win/` is `#[cfg(windows)]`.

---

### Task 1: Helper crate with its portable logic

**Files:**
- Create: `native/helper/Cargo.toml`, `native/helper/src/main.rs`, `cli.rs`, `keyid.rs`, `decider.rs`, `watch.rs`, `dsp.rs`
- Modify: `.github/workflows/ci.yml`

**Interfaces:**
- Produces the command line (the only interface the app and the scripts use):

```
minidj-helper version
minidj-helper audio devices
minidj-helper audio cable status|on|off|volume-full [--match <text>] [--notify]
minidj-helper audio sessions
minidj-helper audio route set|clear (--pid <n> | --exe <name>) [--match <text>]
minidj-helper audio defaults snapshot|restore --file <path>
minidj-helper audio defaults avoid-cable [--match <text>]
minidj-helper audio default-set --match <text>
minidj-helper guard watch --parent <pid> --beat-file <path> [--timeout-ms <n>] [--match <text>] [--foreground]
minidj-helper guard check --app-exe <name> [--match <text>]
minidj-helper keys
minidj-helper test tone --hz <n> --seconds <n>
minidj-helper test listen (--capture <text> | --loopback <text>) --hz <n> --seconds <n>
minidj-helper test witness --seconds <n>
minidj-helper test sendkeys <token>...
minidj-helper test muted-capture --seconds <n>
```

`--match` defaults to `VB-Audio Virtual Cable`; `--timeout-ms` defaults to `3000`. Every command prints one JSON line and exits 0. Failures print `{"error":"<text>"}` and exit 1, or exit 5 when Windows refused for lack of rights. `audio cable status` exits 3 when the cable is not installed. On a platform other than Windows, any command except `version` prints `{"error":"windows-only"}` and exits 2.

- Produces in Rust:

```rust
// keyid.rs
pub enum KeyId { Kp(u8), KpDot, KpDiv, KpMul, KpSub, KpAdd, KpEnter }     // Kp(0..=9); derive Copy, Eq, Hash, Debug
impl KeyId { pub fn name(self) -> &'static str; pub fn parse(s: &str) -> Option<KeyId>; }   // "kp:0".."kp:9","kp:.","kp:/","kp:*","kp:-","kp:+","kp:enter"
pub fn identify(vk: u32, scan: u32, flags: u32) -> Option<KeyId>;
pub fn digit_reveals_num_lock(vk: u32, scan: u32, flags: u32) -> Option<bool>;   // Some(true) = Num Lock is on
// decider.rs
pub const MOD_CTRL: u8 = 1; pub const MOD_ALT: u8 = 2; pub const MOD_SHIFT: u8 = 4; pub const MOD_WIN: u8 = 8; pub const MOD_ENTER: u8 = 16;
pub struct Entry { pub key: KeyId, pub mods: u8, pub num_lock_off: bool }
pub struct Config { pub switch_on: bool, pub entries: Vec<Entry> }
pub struct KeyOut { pub key: KeyId, pub mods: u8, pub down: bool }
pub struct Decision { pub swallow: bool, pub emit: Option<KeyOut> }
impl Decider { pub fn new(num_lock_on: bool) -> Self; pub fn set_config(&mut self, c: Config); pub fn set_num_lock(&mut self, on: bool) -> bool; pub fn key(&mut self, key: KeyId, down: bool, mods: u8) -> Decision; }
pub fn parse_config(json_line: &str) -> Result<Config, String>;   // {"switchOn":true,"entries":[{"k":"kp:8","m":0,"nl":true}]}
pub fn key_line(out: &KeyOut) -> String;                          // {"k":"kp:8","m":0,"d":true}
// watch.rs
pub enum Fire { Heartbeat, Parent }
pub enum Beat { Alive, Stale, Stop }
impl Watch { pub fn new(now_ms: u64, timeout_ms: u64) -> Self; pub fn beat(&mut self, file_text: &str, now_ms: u64) -> Beat; pub fn tick(&mut self, now_ms: u64) -> Option<Fire>; pub fn parent_gone(&mut self) -> Option<Fire>; }
// dsp.rs
pub fn tone_db(samples: &[f32], hz: f32, rate: f32) -> f32;      // Goertzel amplitude in dBFS
pub fn rms_db(samples: &[f32]) -> f32;
// cli.rs
pub enum Command { /* one variant per command line above */ }
pub fn parse(args: &[&str]) -> Result<Command, String>;
```

Rules for `identify`, ported from `identify_key`: virtual key `0x0D` with the extended flag (`flags & 1`) is `KpEnter`, without it is nothing. `0x60..=0x69` are `Kp(0..=9)`; `0x6E` dot, `0x6A` multiply, `0x6B` add, `0x6D` subtract, `0x6F` divide, whatever the flags. A non-extended key whose virtual key is one of `0x0C, 0x21, 0x22, 0x23, 0x24, 0x25, 0x26, 0x27, 0x28, 0x2D, 0x2E` and whose scan code is one of `0x52→0, 0x4F→1, 0x50→2, 0x51→3, 0x4B→4, 0x4C→5, 0x4D→6, 0x47→7, 0x48→8, 0x49→9, 0x53→dot` is that keypad key. Everything else is nothing. `digit_reveals_num_lock` returns `Some(false)` for the navigation form of a keypad digit or dot and `Some(true)` for the numeric form, but only when the injected flag (`0x10`) is clear; otherwise `None`.

Rules for `Decider`. An entry applies when its key and modifier bits match exactly, the switch is on, and either `num_lock_off` is false or Num Lock is off. On a press of a key not already down: if an entry applies, swallow and emit; otherwise pass. A repeated press of a key that is down repeats the first decision and emits nothing. A release repeats the decision made at the press, and emits only if the press emitted, with the modifiers the press had. While keypad Enter is down and was swallowed, and the keypad is still armed (switch on and Num Lock off), every other keypad key is looked up with `MOD_ENTER` added, and is swallowed and emitted with `MOD_ENTER` whether or not an entry exists, so nothing typed under Enter reaches another app. The guard reads a small beat file the app rewrites twice a second with `ok <counter>` while healthy, `bad <counter>` while not, and `stop` when quitting cleanly. `Watch::beat` returns `Alive` only when the text starts with `ok ` and differs from the text it saw last time, so a frozen app that stops rewriting the file counts as silent. It returns `Stop` for the text `stop`, and `Stale` otherwise. `Watch` fires at most once: on `tick` when the last `Alive` is older than the timeout, or when told the parent is gone. A file is used rather than a pipe so the guard can run detached from the app: ending the app's whole process tree must not end the guard.

- [ ] **Step 1: Write the failing tests**

```rust
// in keyid.rs
#[cfg(test)] mod tests { use super::*;
  #[test] fn physical_keypad_survives_num_lock() {
    assert_eq!(identify(0x68, 0x48, 0), Some(KeyId::Kp(8)));
    assert_eq!(identify(0x26, 0x48, 0), Some(KeyId::Kp(8)));
    assert_eq!(identify(0x26, 0x48, 1), None);
    assert_eq!(identify(0x38, 0x09, 0), None);
    for (vk, key) in [(0x6e, KeyId::KpDot), (0x6f, KeyId::KpDiv), (0x6a, KeyId::KpMul), (0x6b, KeyId::KpAdd), (0x6d, KeyId::KpSub)] { assert_eq!(identify(vk, 0, 0x10), Some(key)); }
    assert_eq!(identify(0x0d, 0x1c, 1), Some(KeyId::KpEnter)); assert_eq!(identify(0x0d, 0x1c, 0), None);
    assert_eq!(identify(0x24, 0x47, 0), Some(KeyId::Kp(7))); assert_eq!(identify(0x24, 0x47, 1), None);
    assert_eq!(identify(0x0c, 0x4c, 0), Some(KeyId::Kp(5))); assert_eq!(identify(0x2e, 0x53, 0), Some(KeyId::KpDot));
  }
  #[test] fn names_round_trip() { for k in ["kp:0","kp:9","kp:.","kp:/","kp:*","kp:-","kp:+","kp:enter"] { assert_eq!(KeyId::parse(k).unwrap().name(), k); } assert!(KeyId::parse("kp:x").is_none()); assert!(KeyId::parse("8").is_none()); }
  #[test] fn real_digits_reveal_num_lock() { assert_eq!(digit_reveals_num_lock(0x68, 0x48, 0), Some(true)); assert_eq!(digit_reveals_num_lock(0x26, 0x48, 0), Some(false)); assert_eq!(digit_reveals_num_lock(0x26, 0x48, 0x10), None); assert_eq!(digit_reveals_num_lock(0x6b, 0x4e, 0), None); }
}
// in decider.rs
#[cfg(test)] mod tests { use super::*;
  fn cfg(e: &[(&str, u8, bool)]) -> Config { Config { switch_on: true, entries: e.iter().map(|(k, m, nl)| Entry { key: KeyId::parse(k).unwrap(), mods: *m, num_lock_off: *nl }).collect() } }
  fn out(k: KeyId, m: u8, d: bool) -> Option<KeyOut> { Some(KeyOut { key: k, mods: m, down: d }) }
  const K8: KeyId = KeyId::Kp(8);
  #[test] fn bound_keys_are_swallowed_only_when_armed() {
    let mut d = Decider::new(false); d.set_config(cfg(&[("kp:8", 0, true)]));
    assert_eq!(d.key(K8, true, 0), Decision { swallow: true, emit: out(K8, 0, true) });
    assert_eq!(d.key(K8, true, 0), Decision { swallow: true, emit: None });
    assert_eq!(d.key(K8, false, 0), Decision { swallow: true, emit: out(K8, 0, false) });
    d.set_num_lock(true); assert_eq!(d.key(K8, true, 0), Decision { swallow: false, emit: None }); assert_eq!(d.key(K8, false, 0), Decision { swallow: false, emit: None });
  }
  #[test] fn unbound_and_modified_keys_pass() { let mut d = Decider::new(false); d.set_config(cfg(&[("kp:8", 0, true)])); assert!(!d.key(KeyId::KpDiv, true, 0).swallow); assert!(!d.key(K8, true, MOD_SHIFT).swallow); d.key(K8, false, MOD_SHIFT); assert!(!d.key(K8, true, MOD_CTRL).swallow); }
  #[test] fn ctrl_alias_ignores_num_lock() { let mut d = Decider::new(true); d.set_config(cfg(&[("kp:8", 0, true), ("kp:8", MOD_CTRL, false)])); assert_eq!(d.key(K8, true, MOD_CTRL), Decision { swallow: true, emit: out(K8, MOD_CTRL, true) }); assert_eq!(d.key(K8, false, 0), Decision { swallow: true, emit: out(K8, MOD_CTRL, false) }); }
  #[test] fn a_release_pairs_with_its_press() {
    let mut d = Decider::new(false); d.set_config(cfg(&[("kp:8", 0, true)])); d.key(K8, true, 0); d.set_num_lock(true); d.set_config(cfg(&[])); assert_eq!(d.key(K8, false, 0), Decision { swallow: true, emit: out(K8, 0, false) });
    let mut p = Decider::new(true); p.set_config(cfg(&[("kp:8", 0, true)])); p.key(K8, true, 0); p.set_num_lock(false); assert_eq!(p.key(K8, false, 0), Decision { swallow: false, emit: None });
  }
  #[test] fn switch_off_passes_everything() { let mut d = Decider::new(false); let mut c = cfg(&[("kp:8", 0, true), ("kp:8", MOD_CTRL, false)]); c.switch_on = false; d.set_config(c); assert!(!d.key(K8, true, 0).swallow); d.key(K8, false, 0); assert!(!d.key(K8, true, MOD_CTRL).swallow); }
  #[test] fn keys_under_enter_never_leak() {
    let mut d = Decider::new(false); d.set_config(cfg(&[("kp:enter", 0, true), ("kp:8", 0, true)])); let k9 = KeyId::Kp(9);
    assert_eq!(d.key(KeyId::KpEnter, true, 0), Decision { swallow: true, emit: out(KeyId::KpEnter, 0, true) });
    assert_eq!(d.key(k9, true, 0), Decision { swallow: true, emit: out(k9, MOD_ENTER, true) }); assert_eq!(d.key(k9, false, 0), Decision { swallow: true, emit: out(k9, MOD_ENTER, false) });
    assert_eq!(d.key(KeyId::KpEnter, false, 0), Decision { swallow: true, emit: out(KeyId::KpEnter, 0, false) }); assert!(!d.key(k9, true, 0).swallow);
  }
  #[test] fn config_and_lines_use_the_wire_format() { let c = parse_config(r#"{"switchOn":true,"entries":[{"k":"kp:8","m":1,"nl":false}]}"#).unwrap(); assert!(c.switch_on); assert_eq!(c.entries[0].mods, 1); assert!(parse_config("{").is_err()); assert!(parse_config(r#"{"switchOn":true,"entries":[{"k":"zz","m":0,"nl":true}]}"#).is_err()); assert_eq!(key_line(&KeyOut { key: K8, mods: 0, down: true }), r#"{"k":"kp:8","m":0,"d":true}"#); }
}
// in watch.rs
#[cfg(test)] mod tests { use super::*;
  #[test] fn fresh_ok_beats_keep_it_quiet() { let mut w = Watch::new(0, 3000); assert_eq!(w.beat("ok 1", 1000), Beat::Alive); assert_eq!(w.beat("ok 2", 2000), Beat::Alive); assert_eq!(w.tick(4999), None); assert_eq!(w.tick(5001), Some(Fire::Heartbeat)); assert_eq!(w.tick(9000), None); }
  #[test] fn a_frozen_or_unhealthy_app_does_not_count() { let mut w = Watch::new(0, 3000); w.beat("ok 1", 500); assert_eq!(w.beat("ok 1", 2500), Beat::Stale); assert_eq!(w.beat("bad 2", 2600), Beat::Stale); assert_eq!(w.beat("", 2700), Beat::Stale); assert_eq!(w.tick(3499), None); assert_eq!(w.tick(3501), Some(Fire::Heartbeat)); }
  #[test] fn a_dead_parent_fires_once_and_stop_is_recognised() { let mut w = Watch::new(0, 3000); assert_eq!(w.parent_gone(), Some(Fire::Parent)); assert_eq!(w.parent_gone(), None); assert_eq!(w.tick(99999), None); let mut v = Watch::new(0, 3000); assert_eq!(v.beat("stop", 10), Beat::Stop); }
}
// in dsp.rs
#[cfg(test)] mod tests { use super::*;
  #[test] fn measures_a_tone() { let x: Vec<f32> = (0..48000).map(|n| 0.25 * (2.0 * std::f32::consts::PI * 440.0 * n as f32 / 48000.0).sin()).collect(); assert!((tone_db(&x, 440.0, 48000.0) + 12.04).abs() < 0.2); assert!(tone_db(&x, 1000.0, 48000.0) < -70.0); assert!((rms_db(&x) + 15.05).abs() < 0.2); }
}
// in cli.rs
#[cfg(test)] mod tests { use super::*;
  #[test] fn parses_the_command_line() {
    assert_eq!(parse(&["audio", "cable", "off"]), Ok(Command::Cable { op: CableOp::Off, matcher: DEFAULT_MATCH.into(), notify: false }));
    assert_eq!(parse(&["audio", "cable", "off", "--notify", "--match", "Hi-Fi"]), Ok(Command::Cable { op: CableOp::Off, matcher: "Hi-Fi".into(), notify: true }));
    assert_eq!(parse(&["audio", "route", "set", "--pid", "42"]), Ok(Command::Route { set: true, target: Target::Pid(42), matcher: DEFAULT_MATCH.into() }));
    assert_eq!(parse(&["audio", "route", "clear", "--exe", "Spotify.exe"]), Ok(Command::Route { set: false, target: Target::Exe("Spotify.exe".into()), matcher: DEFAULT_MATCH.into() }));
    assert_eq!(parse(&["guard", "watch", "--parent", "7", "--beat-file", "C:\\b.txt"]), Ok(Command::GuardWatch { parent: 7, beat_file: "C:\\b.txt".into(), timeout_ms: 3000, matcher: DEFAULT_MATCH.into(), foreground: false }));
    assert_eq!(parse(&["guard", "watch", "--parent", "7", "--beat-file", "b", "--timeout-ms", "1500", "--foreground"]), Ok(Command::GuardWatch { parent: 7, beat_file: "b".into(), timeout_ms: 1500, matcher: DEFAULT_MATCH.into(), foreground: true }));
    assert!(parse(&["guard", "watch", "--parent", "7"]).is_err());
    assert_eq!(parse(&["guard", "check", "--app-exe", "MiniDJ.exe"]), Ok(Command::GuardCheck { app_exe: "MiniDJ.exe".into(), matcher: DEFAULT_MATCH.into() }));
    assert_eq!(parse(&["test", "listen", "--loopback", "Scream", "--hz", "440", "--seconds", "2"]), Ok(Command::Listen { source: Source::Loopback("Scream".into()), hz: 440.0, seconds: 2.0 }));
    assert!(parse(&["audio", "route", "set"]).is_err()); assert!(parse(&["audio", "route", "set", "--pid", "x"]).is_err()); assert!(parse(&["nope"]).is_err()); assert!(parse(&[]).is_err());
  }
}
```

- [ ] **Step 2: Run to verify failure**

Run: `cd native/helper && cargo test`
Expected: FAIL to compile, items not found.

- [ ] **Step 3: Implement the crate skeleton and the portable modules**

`Cargo.toml`: package `minidj-helper`, edition 2021; dependencies `serde` (with `derive`) and `serde_json`; under `[target.'cfg(windows)'.dependencies]`: `windows = "0.61"` with the features the `win` modules need, `windows-core = "0.61"`, `wasapi = "0.27"`; `[profile.release]` with `opt-level = "s"`, `lto = true`, `strip = true`, `panic = "abort"`. `main.rs` starts with `#![cfg_attr(windows, windows_subsystem = "windows")]`, parses the arguments, and for now answers `version` with `{"version":"0.1.0"}` and everything else with the "windows-only" or "not implemented" error.

- [ ] **Step 4: Run to verify pass, on Linux and against the Windows target**

Run: `cd native/helper && cargo test && rustup target add x86_64-pc-windows-msvc && cargo check --target x86_64-pc-windows-msvc`
Expected: 15 tests pass; the Windows check finishes with no errors.

- [ ] **Step 5: Add CI and commit**

Add to the `linux` job of `.github/workflows/ci.yml`: `cargo test` and `cargo check --target x86_64-pc-windows-msvc` in `native/helper` (after `rustup target add`). Add a job `windows` on `windows-latest`: checkout, `cargo test` and `cargo build --release` in `native/helper`, upload `native/helper/target/release/minidj-helper.exe` as artifact `minidj-helper`.

```bash
git add -A && git commit -m "Add the Windows helper crate with its portable key and guard logic"
```

---

### Task 2: Helper sound-device commands

**Files:**
- Create: `native/helper/src/win/mod.rs`, `endpoints.rs`, `policy.rs`, `cable.rs`, `sessions.rs`, `route.rs`, `defaults.rs`
- Modify: `native/helper/src/main.rs`

**Interfaces:**
- Consumes: `cli::Command`.
- Produces JSON on standard output:

```
audio devices            {"render":[{"id":"…","name":"…","state":"active","default":true}],"capture":[…]}
audio cable status|on|off|volume-full
                         {"present":true,"render":{"id":"…","name":"…","state":"active"},"capture":{"id":"…","name":"…","state":"active"}}
                         {"present":false,"render":null,"capture":null}          (exits 3 for all four: a missing cable is nothing to do, not an error)
audio sessions           {"sessions":[{"pid":4242,"exe":"Spotify.exe","device":"Speakers (…)","deviceId":"…","active":true}]}
audio route set|clear    {"pids":[4242]}
audio defaults snapshot  {"ok":true}        file: {"render":{"console":"<id>","multimedia":"<id>","communications":"<id>"},"capture":{…}}
audio defaults restore   {"restored":["render.console","capture.communications"]}
audio defaults avoid-cable   {"changed":["render.console","render.multimedia"],"fallback":"Speakers (…)"}   or {"changed":[],"fallback":null}
                             (fallback: name of the first active playback device that is not the cable, whether or not anything changed; null when there is none)
audio default-set        {"ok":true}
```

`state` is one of `active`, `disabled`, `notpresent`, `unplugged`.

- Produces in Rust: `pub fn choose_fallback(devices: &[(String /*id*/, String /*name*/, bool /*active*/)], cable_match: &str) -> Option<String>` in `defaults.rs`, portable and unit-tested: the id of the first active device whose name does not contain the cable text.

Facts the implementer cannot derive, all confirmed against a working reference:
- Endpoints are enumerated with state mask `DEVICE_STATEMASK_ALL` so disabled ones are seen.
- Switching a device on or off, and setting a default, use the undocumented `IPolicyConfig`: interface `f8679f50-850a-41cf-9c72-430f290290c8`, class `870af99c-171d-4f9e-af0d-e63df40c2bc9`, methods in this order after `IUnknown`: `GetMixFormat`, `GetDeviceFormat`, `ResetDeviceFormat`, `SetDeviceFormat`, `GetProcessingPeriod`, `SetProcessingPeriod`, `GetShareMode`, `SetShareMode`, `GetPropertyValue`, `SetPropertyValue`, `SetDefaultEndpoint(PCWSTR deviceId, ERole role)`, `SetEndpointVisibility(PCWSTR deviceId, BOOL visible)`. The `com-policy-config` crate may be used if it builds against `windows` 0.61; otherwise declare the interface with `#[interface]`.
- Per-app routing uses the WinRT activation factory for class `Windows.Media.Internal.AudioPolicyConfig`, with interface `ab3d4648-e242-459f-b02f-541c70306324` on Windows build 21390 and later and `2a59116d-6c4f-45e0-a74f-707e3fef9258` before. Slot 25 of its vtable is `SetPersistedDefaultAudioEndpoint(this, u32 processId, i32 flow, i32 role, HSTRING deviceId) -> HRESULT` and slot 26 the matching getter. The device string is `\\?\SWD#MMDEVAPI#` + the endpoint id + `#{e6327cad-dcec-4949-ae8a-991e976a79d2}` for playback. Routing sets roles 0 (console) and 1 (multimedia) with flow 0 (render). Clearing passes a null `HSTRING`.
- `route … --exe` resolves process ids from the open sound sessions whose executable name matches, ignoring case.
- `cable on` and `off` act on both the playback and the recording side. `volume-full` sets both to full scale and unmuted.
- `defaults avoid-cable` changes a default only when it is currently the cable, to `choose_fallback`.
- An `E_ACCESSDENIED` result maps to exit code 5.
- `--notify` shows a message box reading "Normal sound restored." after `cable off`.

- [ ] **Step 1: Write the failing test**

```rust
// in win/defaults.rs — the function itself is not cfg(windows)
#[cfg(test)] mod tests { use super::*;
  #[test] fn falls_back_to_the_first_active_non_cable_device() {
    let d = vec![("a".to_string(), "CABLE Input (VB-Audio Virtual Cable)".to_string(), true), ("b".to_string(), "Headset".to_string(), false), ("c".to_string(), "Speakers (Realtek)".to_string(), true)];
    assert_eq!(choose_fallback(&d, "VB-Audio Virtual Cable"), Some("c".to_string()));
    assert_eq!(choose_fallback(&d[..2], "VB-Audio Virtual Cable"), None);
  }
}
```

Keep `choose_fallback` in a portable module (`native/helper/src/fallback.rs`) and re-export it from `win/defaults.rs`, so the test runs on Linux.

- [ ] **Step 2: Run to verify failure**

Run: `cd native/helper && cargo test fallback`
Expected: FAIL to compile.

- [ ] **Step 3: Implement the commands**

- [ ] **Step 4: Verify**

Run: `cd native/helper && cargo test && cargo check --target x86_64-pc-windows-msvc`
Expected: all tests pass (one more than before); the Windows check has no errors. Behaviour on Windows is proven in Task 5.

- [ ] **Step 5: Commit**

```bash
git add -A && git commit -m "Add helper commands for sound devices, routing and defaults"
```

---

### Task 3: Helper guard and keyboard hook

**Files:**
- Create: `native/helper/src/win/guard.rs`, `native/helper/src/win/hook.rs`
- Modify: `native/helper/src/main.rs`

**Interfaces:**
- Consumes: `Watch`, `Decider`, `identify`, `digit_reveals_num_lock`, `parse_config`, `key_line`, the cable functions from Task 2.
- Produces:
  - `guard watch` without `--foreground`: starts a copy of itself with the same arguments plus `--foreground`, detached (`DETACHED_PROCESS`, `CREATE_NEW_PROCESS_GROUP`, and `CREATE_BREAKAWAY_FROM_JOB`, retrying without the last flag if Windows refuses it), prints `{"started":true,"pid":<guard pid>}` and exits 0. Because the launcher exits, the guard has no living parent and is not part of the app's process tree.
  - `guard watch --foreground`: every 250 ms it reads the beat file and feeds the text to `Watch`, and checks whether the parent process still exists. On `Stop` it exits 0 without touching the cable. When `Watch` fires it switches the cable off, appends `{"event":"cable-off","reason":"heartbeat"}` (or `"parent"`) to `<beat-file>.log`, and exits 0. A beat file that cannot be read counts as `Stale`.
  - `guard check`: if no process named `--app-exe` is running it switches the cable off. Prints `{"appRunning":false,"cable":"off"}` or `{"appRunning":true,"cable":"unchanged"}`.
  - `keys`: prints `{"ready":true,"numLockOff":<bool>}`, then one `key_line` per emitted key and `{"numLockOff":<bool>}` whenever Num Lock changes. Reads configuration lines from standard input. Exits when standard input closes.

Facts: the hook is `WH_KEYBOARD_LL` installed on a dedicated thread that runs a message loop and has priority `THREAD_PRIORITY_HIGHEST`. In `KBDLLHOOKSTRUCT.flags`, bit `0x01` is extended, `0x10` injected, `0x80` key-up. Injected keys are handled like real ones. Modifier state comes from `GetAsyncKeyState` for Ctrl (`0x11`), Alt (`0x12`), Shift (`0x10`) and both Windows keys (`0x5B`, `0x5C`). Num Lock (`0x90`) starts from `GetKeyState(0x90) & 1`, flips on each Num Lock press that is not a repeat, and is corrected by `digit_reveals_num_lock`. Returning 1 from the hook swallows the key. The configuration is shared with the reader thread under a mutex that the hook holds only for the lookup. The hook never blocks on output: lines go through a channel to a writer thread.

- [ ] **Step 1: Implement both commands**

There is no new portable logic here, so there is no new unit test: the state machines were tested in Task 1 and the Windows behaviour is proven in Task 5.

- [ ] **Step 2: Verify**

Run: `cd native/helper && cargo test && cargo check --target x86_64-pc-windows-msvc`
Expected: all tests pass; the Windows check has no errors and no warnings about unused results from Windows calls.

- [ ] **Step 3: Commit**

```bash
git add -A && git commit -m "Add the helper guard and the global keyboard hook"
```

---

### Task 4: Helper test tools

**Files:**
- Create: `native/helper/src/win/tone.rs`, `listen.rs`, `witness.rs`, `sendkeys.rs`, `muted.rs`
- Modify: `native/helper/src/main.rs`, `native/helper/src/cli.rs`

**Interfaces:**
- Produces:
  - `test tone`: plays a sine at −12 dBFS on the default playback device through an ordinary shared-mode stream, so per-app routing applies to it. It behaves like a media app that follows its default device: about every 200 ms it checks which playback device is the default for this process, and it reopens its stream there when that changed or when the stream reports that its device went away. Prints `{"pid":<n>}` when the stream has first started and exits after `--seconds`.
  - `test listen --capture <text>`: records from the recording device whose name contains the text. `--loopback <text>`: records what is being played on the playback device whose name contains the text. Both print `{"toneDb":<n>,"rmsDb":<n>}` for the last half of the recording. Both stop by the clock after `--seconds` whether or not any sound arrived, and report −200 for silence (loopback delivers nothing while nothing is playing).
  - `test witness`: installs its own low-level keyboard hook, never swallows, prints `{"vk":<n>,"scan":<n>,"flags":<n>}` per key event, exits after `--seconds`.
  - `test sendkeys`: sends keys with `SendInput`. Tokens: `kp0`…`kp9`, `kpdot`, `kpdiv`, `kpmul`, `kpsub`, `kpadd`, `kpenter`, `numlock`, `a` (an ordinary letter); a suffix `:down` or `:up` sends half a press; a prefix `ctrl+` holds Ctrl around it; `sleep:<ms>` waits. Keypad digit tokens are sent as the scan code with the virtual key Windows would produce for the current Num Lock state.
  - `test muted-capture`: starts a tone in a child process, captures that process alone with process loopback, mutes its sound session, captures again, and prints `{"unmutedDb":<n>,"mutedDb":<n>}`.
- Produces in `cli.rs`: `pub fn parse_sendkeys(tokens: &[&str]) -> Result<Vec<KeyStep>, String>` with `pub enum KeyStep { Press { key: SendKey, ctrl: bool }, Down { key: SendKey, ctrl: bool }, Up { key: SendKey, ctrl: bool }, Sleep(u64) }`.

- [ ] **Step 1: Write the failing test**

```rust
// in cli.rs tests
#[test] fn parses_sendkeys_tokens() {
  let s = parse_sendkeys(&["kp8", "ctrl+kp9", "kpenter:down", "sleep:200", "kpenter:up", "numlock", "a"]).unwrap();
  assert_eq!(s.len(), 7); assert_eq!(s[0], KeyStep::Press { key: SendKey::Kp(8), ctrl: false }); assert_eq!(s[1], KeyStep::Press { key: SendKey::Kp(9), ctrl: true });
  assert_eq!(s[2], KeyStep::Down { key: SendKey::KpEnter, ctrl: false }); assert_eq!(s[3], KeyStep::Sleep(200)); assert_eq!(s[5], KeyStep::Press { key: SendKey::NumLock, ctrl: false }); assert_eq!(s[6], KeyStep::Press { key: SendKey::Letter('a'), ctrl: false });
  assert!(parse_sendkeys(&["kp12"]).is_err()); assert!(parse_sendkeys(&["sleep:x"]).is_err());
}
```

- [ ] **Step 2: Run to verify failure**

Run: `cd native/helper && cargo test sendkeys`
Expected: FAIL to compile.

- [ ] **Step 3: Implement the tools**

Use the `wasapi` crate for playback, capture, loopback and process loopback.

- [ ] **Step 4: Verify and commit**

Run: `cd native/helper && cargo test && cargo check --target x86_64-pc-windows-msvc`
Expected: all tests pass (one more than before); no errors.

```bash
git add -A && git commit -m "Add helper tools for proving sound routing and key capture"
```

---

### Task 5: Prove the Windows behaviour on a runner

**Files:**
- Create: `tests/windows/setup-audio.ps1`, `tests/windows/proofs.mjs`, `.github/workflows/windows.yml`, `scripts/fetch-vendor.mjs`, `vendor/vendor.lock.json`

**Interfaces:**
- Consumes: the helper command line from Tasks 1 to 4.
- Produces: `node scripts/fetch-vendor.mjs [--allow-unpinned]` puts the unmodified VB-CABLE package in `vendor/vbcable/` (so `vendor/vbcable/VBCABLE_Setup_x64.exe` exists) and prints `{"name":"vbcable","url":"…","sha256":"…"}`. It tries the URLs in `vendor/vendor.lock.json` in order and refuses a download whose SHA-256 is not recorded there unless `--allow-unpinned` is given.
- Produces: `tests/windows/setup-audio.ps1` leaves the runner with the Windows Audio service running, VB-CABLE installed, a second playback device named Scream installed and set as default playback, and the cable switched on.
- Produces: `node tests/windows/proofs.mjs <path-to-helper>` runs the proofs below, writes `windows-proofs.json` (`[{ "id": "P1", "name": "…", "required": true, "pass": true, "detail": "…" }]`), appends a table to `$GITHUB_STEP_SUMMARY`, and exits 1 if any required proof failed.

`vendor/vendor.lock.json` starts as:

```json
{ "vbcable": { "urls": ["https://download.vb-audio.com/Download_CABLE/VBCABLE_Driver_Pack46.zip", "https://download.vb-audio.com/Download_CABLE/VBCABLE_Driver_Pack45.zip", "https://download.vb-audio.com/Download_CABLE/VBCABLE_Driver_Pack43.zip"], "sha256": {} } }
```

Runner setup, in order: `Start-Service audiosrv`; fetch the vendor package; take the signer certificate from the package's `.cat` file with `Get-AuthenticodeSignature` and import it into `Cert:\LocalMachine\TrustedPublisher` so the driver prompt does not appear; run `VBCABLE_Setup_x64.exe -i -h` with a time limit and wait until `audio cable status` exits 0 (up to 60 s); if that does not produce the cable on a server runner, fall back to installing the package's driver with `devcon install <inf> VBAudioVACWDM` as the Windows script in `github.com/LABSN/sound-ci-helpers` does (the Windows 10 driver first, then the Windows 7 one), and record which way worked; install Scream 4.0 from `https://github.com/duncanthrax/scream/releases/download/4.0/Scream4.0.zip` the way other projects' workflows do (self-signed certificate, `signtool` on the catalogue, import to the root and trusted-publisher stores, `devcon-x64.exe install …\Scream.inf *Scream`); `audio default-set --match Scream`; `audio cable on`.

The proofs. `T` is a `test tone --hz 440 --seconds 120` process started for the purpose; "on Scream" means `test listen --loopback Scream --hz 440 --seconds 2`; "on the cable" means `test listen --capture "CABLE Output" --hz 440 --seconds 2`.

| Id | Required | Proof | Passes when |
| --- | --- | --- | --- |
| P1 | yes | `audio devices` | It lists a playback and a recording device containing `VB-Audio Virtual Cable`, and a playback device containing `Scream` that is the default. |
| P2 | yes | `audio cable off`, then `on` | Status reports both sides `disabled`, then both `active`. |
| P3 | yes | Start `T`; listen on Scream; `audio route set --pid T`; listen on both | Before: heard on Scream. After, within 3 s: heard on the cable and not heard on Scream. `audio sessions` shows `T` on the cable. |
| P4 | yes | With `T` routed: `audio cable off`; listen on Scream | Heard on Scream within 5 s. |
| P5 | yes | `audio cable on`, `audio route set --pid T`; listen on the cable | Heard on the cable within 5 s. |
| P6 | yes | With the cable off, start a second tone process at 660 Hz; listen on Scream at 660 Hz | Heard on Scream within 3 s. A late-starting routed app is not silent. |
| P7 | yes | `audio default-set --match "VB-Audio Virtual Cable"`, then `audio defaults avoid-cable` | `changed` is not empty and `audio devices` shows Scream as default again. |
| P8 | yes | `audio defaults snapshot`, `audio default-set` to the cable, `audio defaults restore` | Scream is default again. |
| P9 | yes | Cable on, `T` routed. Start a dummy process `D` (`cmd /c pause`) and `guard watch --parent D --beat-file F`, rewriting `F` with `ok <n>` twice a second. End `D` and everything it started with `taskkill /F /T` | The guard's log shows `cable-off` with reason `parent`, and `T` is heard on Scream within 5 s of the kill. |
| P10 | yes | As P9, but keep `D` alive and stop rewriting `F` | Reason `heartbeat`; heard on Scream within 5 s of the last rewrite. |
| P11 | yes | As P9, but have `D` itself start the guard, then `taskkill /F /T` on `D`; and separately write `stop` to `F` | After the tree kill the guard still switched the cable off. After `stop` the guard exited and left the cable on. |
| P12 | yes | `guard check --app-exe NoSuchApp.exe` with the cable on | Cable reports `disabled`. |
| P13 | yes | Start `test witness`, then `keys` with a table binding `kp:8` and `kp:enter` (Num Lock off entries) and the switch on. Make sure Num Lock is off. `test sendkeys kp8 kp9 a` | `keys` printed down and up for `kp:8` only. The witness saw `kp9` and `a` and did not see `kp8`. The Num Lock state in the `keys` ready line agrees with PowerShell's `[console]::NumberLock`. |
| P14 | yes | `test sendkeys numlock kp8 numlock` | `keys` printed `{"numLockOff":false}` then `{"numLockOff":true}`, printed nothing for `kp8`, and the witness saw `kp8`. |
| P15 | yes | `test sendkeys kpenter:down kp9 kpenter:up` | `keys` printed `kp:enter` down, `kp:9` down and up with `m` 16, `kp:enter` up. The witness saw none of them. |
| P16 | yes | Close the standard input of `keys`, then `test sendkeys kp8` | The `keys` process has exited and the witness saw `kp8`. |
| P17 | no | Create a local standard user and a scheduled task that runs `audio cable off` as that user; run it | Report the exit code: 0 means switching needs no admin rights, 5 means it does. |
| P18 | no | `test muted-capture --seconds 2`, run last, followed by a fresh tone on the default device | Report both levels: `mutedDb` close to `unmutedDb` means an app can be captured while muted. The fresh tone afterwards must be audible (no mute left behind). |
| P19 | yes | Num Lock on; `keys` with one entry binding `kp:8` with Ctrl that ignores Num Lock, switch on; `test sendkeys ctrl+kp8` | `keys` printed `kp:8` down and up with `m` 1. The witness did not see keypad 8. |

- [ ] **Step 1: Write the vendor script, the setup script, the proofs runner and the workflow**

`.github/workflows/windows.yml`, on push and `workflow_dispatch`, job `proofs` on `windows-latest`: checkout, Node 22, `cargo build --release` in `native/helper`, `node scripts/fetch-vendor.mjs --allow-unpinned` (printing the hash), `pwsh tests/windows/setup-audio.ps1`, `node tests/windows/proofs.mjs native/helper/target/release/minidj-helper.exe`, and upload `windows-proofs.json` as an artifact whether or not the job failed.

- [ ] **Step 2: Push and read the result**

```bash
git add -A && git commit -m "Prove routing, fail-open and key capture on a Windows runner" && git push
```

Read the `proofs` job's summary and log. Expected on the first run: a failure somewhere, with the detail naming the proof.

- [ ] **Step 3: Fix what the runner shows until P1 to P16 pass**

Fix the helper or the setup, never the thresholds. Each fix is its own commit with a message saying what the runner showed. P19 counts with P1 to P16 as required. If runner setup itself cannot produce two working sound devices after reasonable effort on both `windows-latest` and `windows-2022`, stop and report to the owner: the proofs would then need a real PC.

If P4 or P6 cannot be made to pass because Windows does not move a routed app back to the default device when the cable is switched off, stop this plan here and report to the owner. The design's fallback (undo routing per app, plus Windows' own pass-through) needs its own plan.

- [ ] **Step 4: Pin the vendor hash**

Copy the SHA-256 that `fetch-vendor.mjs` printed into `vendor/vendor.lock.json` under `sha256`, keyed by the URL that succeeded. Remove `--allow-unpinned` from the workflow. Push and confirm the job is still green.

- [ ] **Step 5: Commit**

```bash
git add -A && git commit -m "Pin the VB-CABLE package checksum" && git push
```

---

### Task 6: Record what the runner proved

**Files:**
- Create: `docs/windows-proofs.md`

- [ ] **Step 1: Write the record**

`docs/windows-proofs.md` states, from the green run's `windows-proofs.json`: the runner image and Windows build; the table of P1 to P18 with pass or fail and the measured levels; and three conclusions in plain sentences: whether switching the cable needs admin rights (P17), whether an app can be captured while muted (P18), and how long fail-open took in P9 and P10.

- [ ] **Step 2: Decide Task 6a**

If P17 reported exit code 5, do Task 6a next. If it reported 0, skip Task 6a and say so in the record.

- [ ] **Step 3: Commit**

```bash
git add -A && git commit -m "Record the Windows proofs and their conclusions"
```

### Task 6a (only if P17 reported exit code 5): Switch the cable without a prompt

**Files:**
- Modify: `native/helper/src/win/cable.rs`, `native/helper/src/cli.rs`, `native/helper/src/main.rs`, `tests/windows/proofs.mjs`

**Interfaces:**
- Produces: `minidj-helper elevate setup [--vbcable <setup.exe>]`. It restarts itself with admin rights through `ShellExecuteW` with the `runas` verb (one Windows prompt), and in that elevated run: runs the VB-CABLE setup with `-i -h` if `--vbcable` was given, then registers two scheduled tasks from XML, `MiniDJ\CableOn` and `MiniDJ\CableOff`, each with no trigger, `AllowStartOnDemand`, run level highest, the current user as principal, and the action `"<helper path>" audio cable on` or `off`. Prints `{"tasks":true}`.
- Produces: `minidj-helper elevate remove` deletes the two tasks.
- Changes: `audio cable on|off` first tries directly. On access denied it runs the matching task with `schtasks /run` and polls the cable status for up to 4 s. It exits 5 only if the task does not exist or the status did not change.

- [ ] **Step 1: Add the failing parse test**

```rust
#[test] fn parses_elevate() { assert_eq!(parse(&["elevate", "setup", "--vbcable", "C:\\x\\VBCABLE_Setup_x64.exe"]), Ok(Command::ElevateSetup { vbcable: Some("C:\\x\\VBCABLE_Setup_x64.exe".into()) })); assert_eq!(parse(&["elevate", "setup"]), Ok(Command::ElevateSetup { vbcable: None })); assert_eq!(parse(&["elevate", "remove"]), Ok(Command::ElevateRemove)); }
```

- [ ] **Step 2: Implement, and add proof P19 (required)**

P19: run `elevate setup` on the runner, then run `audio cable off` and `audio cable on` as the standard user from P17. Passes when both exit 0 and the status changed each time.

- [ ] **Step 3: Verify and commit**

Run: `cd native/helper && cargo test && cargo check --target x86_64-pc-windows-msvc`, push, and confirm the `proofs` job passes including P19.

```bash
git add -A && git commit -m "Switch the cable through pre-registered tasks when Windows needs admin rights" && git push
```

---

### Task 7: Routing and fail-open in the app

**Files:**
- Create: `src/main/helper/helperPath.ts`, `src/main/helper/jsonProcess.ts`, `src/main/helper/audioCtl.ts`, `src/main/routing.ts`, `tests/support/fake-helper.mjs`
- Modify: `src/shared/state.ts`, `src/shared/settings.ts`, `src/main/index.ts`, `src/main/bus.ts`, `src/renderer/hud/Hud.tsx`, `src/renderer/hud/format.ts`, `src/main/windows/hudWindow.ts`
- Test: `tests/unit/main/audioCtl.test.ts`, `tests/unit/main/routing.test.ts`, `tests/app/routing.spec.ts`

**Interfaces:**
- Consumes: `Bus`, `SettingsStore`, `EngineState`, the helper command line.
- Produces:

```ts
// src/main/helper/helperPath.ts
export function resolveHelper(env: NodeJS.ProcessEnv, resourcesPath: string, appPath: string, platform: NodeJS.Platform): { command: string; prefix: string[]; env: Record<string, string> } | null;
// MINIDJ_HELPER wins: a path ending .mjs runs through process.execPath with ELECTRON_RUN_AS_NODE=1; otherwise the path itself.
// Else on win32: <resourcesPath>/bin/minidj-helper.exe if it exists, else <appPath>/native/helper/target/release/minidj-helper.exe if it exists. Else null.
// src/main/helper/audioCtl.ts
export interface CableStatus { present: boolean; renderId: string | null; renderState: string | null; captureState: string | null }
export interface SessionInfo { pid: number; exe: string; device: string; deviceId: string; active: boolean }
export interface AudioCtl {
  readonly available: boolean;
  cableStatus(): Promise<CableStatus>; cableOn(): Promise<CableStatus>; cableOff(): Promise<CableStatus>; cableVolumeFull(): Promise<void>;
  avoidCableDefaults(): Promise<{ changed: string[]; fallback: string | null }>;
  sessions(): Promise<SessionInfo[]>; routeSet(pid: number): Promise<number[]>; routeClear(pid: number): Promise<number[]>;
}
export class HelperAudioCtl implements AudioCtl { constructor(helper: NonNullable<ReturnType<typeof resolveHelper>>); }   // each call runs the helper once with a 5 s limit
export class NullAudioCtl implements AudioCtl {}                                                                         // available is false; every call resolves to an empty result
// src/main/routing.ts
export const ROUTE_POLL_MS = 2000, RELEASE_AFTER_MS = 3000, INPUT_MISSING_AFTER_MS = 5000, RETAKE_AFTER_MS = 1000, RETRY_INPUT_MS = 30000, NOT_FOLLOWING_AFTER_MS = 6000;
export type RoutingProblem = null | 'helper-missing' | 'no-cable' | 'no-speakers' | 'not-following';
export interface RoutingState { cable: 'on' | 'off' | 'absent' | 'unavailable'; holding: boolean; apps: string[]; problem: RoutingProblem }
export class RoutingManager extends EventEmitter {
  constructor(ctl: AudioCtl, o: { routedApps: () => string[]; enabled: () => boolean; now?: () => number });
  start(): Promise<void>;
  onEngine(s: EngineState): void;         // call with every engine state
  tick(): Promise<void>;                  // called every 500 ms by a timer; all decisions happen here
  stop(): Promise<void>;                  // clears routes of running apps, switches the cable off
  get state(): RoutingState;              // emits 'state'
}
// src/shared/state.ts: AppState gains  routing: RoutingState
// src/shared/settings.ts: Settings gains  routingOn: boolean (default true)
// src/main/bus.ts: AppCommand gains  { cmd: 'setRouting'; on: boolean } | { cmd: 'openVolumeMixer' } | { cmd: 'installCable' }
```

Behaviour of `RoutingManager`. `start`: if the controller is not available, `problem` is `helper-missing` and nothing else happens. Otherwise `cableStatus`; if not present, `problem` is `no-cable`. Otherwise `avoidCableDefaults`; if the cable was a default and there is no fallback, `problem` is `no-speakers` and the cable stays off. Otherwise `cableOn`, `cableVolumeFull`, and it is holding. While holding, every `ROUTE_POLL_MS` it lists sessions and calls `routeSet` for each session whose executable is in `routedApps` (ignoring case) and whose device is not the cable. `apps` lists the routed executables. If a session it routed is still on another device `NOT_FOLLOWING_AFTER_MS` later, `problem` is `not-following`; it clears when that session is on the cable or gone. It lets go, switching the cable off and setting `holding` false, when `audioFlowing` has been false for `RELEASE_AFTER_MS`, or the input status has been `missing` for `INPUT_MISSING_AFTER_MS` while holding. After letting go for the engine, it takes hold again once `audioFlowing` has been true for `RETAKE_AFTER_MS`. After letting go for a missing input, it tries again every `RETRY_INPUT_MS`. When `enabled()` turns false it clears routes and switches the cable off; when it turns true it starts again. `source.label` in `AppState` becomes the first routed app's name without `.exe`, upper-cased, or `MUSIC`.

HUD changes: `statusText` returns `CHECK OUTPUT` when `problem` is `not-following`, `NO CABLE` for `no-cable`, `NO SPEAKERS` for `no-speakers`. The context menu gains a checkbox "Send apps through MiniDJ" (`setRouting`) and an item "Open Windows volume mixer" (`openVolumeMixer`, which opens `ms-settings:apps-volume`). While `problem` is `no-cable` it also shows "Install the audio cable…" (`installCable`), which runs `<resources>/vbcable/VBCABLE_Setup_x64.exe -i -h` (Windows asks for admin rights) and starts routing again when the cable appears.

`tests/support/fake-helper.mjs` implements the `audio` commands against a JSON file named by `MINIDJ_FAKE_HELPER_STATE` (`{ "cable": "on"|"off"|"absent", "sessions": [...], "calls": [...], "defaultIsCable": false }`), appending each invocation's arguments to `calls`. It also implements `guard watch` and `keys` for Tasks 8 and 9.

- [ ] **Step 1: Write the failing tests**

```ts
// tests/unit/main/routing.test.ts
import { expect, test } from 'vitest';
import { RoutingManager } from '../../../src/main/routing'; import type { AudioCtl, SessionInfo } from '../../../src/main/helper/audioCtl'; import type { EngineState } from '../../../src/shared/state';
class Fake implements AudioCtl { available = true; cable: 'on' | 'off' | 'absent' = 'off'; sessionsNow: SessionInfo[] = []; calls: string[] = []; defaultIsCable = false; fallback: string | null = 'Speakers'; follow = true;
  status = () => ({ present: this.cable !== 'absent', renderId: this.cable === 'absent' ? null : 'cable', renderState: this.cable === 'on' ? 'active' : 'disabled', captureState: this.cable === 'on' ? 'active' : 'disabled' });
  async cableStatus() { return this.status(); } async cableOn() { this.calls.push('on'); this.cable = 'on'; return this.status(); } async cableOff() { this.calls.push('off'); if (this.cable !== 'absent') this.cable = 'off'; return this.status(); } async cableVolumeFull() { this.calls.push('full'); }
  async avoidCableDefaults() { return this.defaultIsCable ? { changed: this.fallback ? ['render.console'] : [], fallback: this.fallback } : { changed: [], fallback: 'Speakers' }; }
  async sessions() { return this.sessionsNow; } async routeSet(pid: number) { this.calls.push(`set ${pid}`); if (this.follow) for (const s of this.sessionsNow) if (s.pid === pid) { s.deviceId = 'cable'; s.device = 'CABLE Input'; } return [pid]; } async routeClear(pid: number) { this.calls.push(`clear ${pid}`); return [pid]; } }
const eng = (audioFlowing: boolean, status: EngineState['input']['status'] = 'ok'): EngineState => ({ seq: 0, audioFlowing, input: { status, label: 'CABLE Output', fillMs: 80, underruns: 0 }, music: { gainDb: 0, muted: false, clutched: false, eqLowDb: 0, eqMidDb: 0, eqHighDb: 0, filterPos: 0, filterOn: true, peakDb: [-20, -20] } });
const spotify = (): SessionInfo => ({ pid: 10, exe: 'Spotify.exe', device: 'Speakers', deviceId: 'spk', active: true });
const make = (f: Fake, apps = ['spotify.exe']) => { let t = 0; const m = new RoutingManager(f, { routedApps: () => apps, enabled: () => true, now: () => t }); return { m, at: async (ms: number, e?: EngineState) => { t = ms; if (e) m.onEngine(e); await m.tick(); } }; };
test('start switches the cable on and routes the chosen apps', async () => { const f = new Fake(); f.sessionsNow = [spotify(), { ...spotify(), pid: 11, exe: 'chrome.exe' }]; const { m, at } = make(f); await m.start(); await at(0, eng(true)); await at(2000, eng(true)); expect(f.calls).toEqual(['on', 'full', 'set 10']); expect(m.state).toMatchObject({ cable: 'on', holding: true, apps: ['Spotify.exe'], problem: null }); });
test('an app that starts later is routed on the next poll', async () => { const f = new Fake(); const { m, at } = make(f); await m.start(); await at(2000, eng(true)); f.sessionsNow = [spotify()]; await at(4000, eng(true)); expect(f.calls).toContain('set 10'); });
test('it lets go when the engine stops and takes hold again when it recovers', async () => { const f = new Fake(); const { m, at } = make(f); await m.start(); await at(0, eng(true)); await at(1000, eng(false)); await at(3900, eng(false)); expect(m.state.holding).toBe(true); await at(4100, eng(false)); expect(f.cable).toBe('off'); expect(m.state.holding).toBe(false); await at(5000, eng(true)); await at(5900, eng(true)); expect(m.state.holding).toBe(false); await at(6100, eng(true)); expect(f.cable).toBe('on'); expect(m.state.holding).toBe(true); });
test('a missing input for five seconds lets go, then retries every thirty', async () => { const f = new Fake(); const { m, at } = make(f); await m.start(); await at(0, eng(true, 'missing')); await at(4900, eng(true, 'missing')); expect(m.state.holding).toBe(true); await at(5100, eng(true, 'missing')); expect(f.cable).toBe('off'); await at(35000, eng(true, 'missing')); expect(f.cable).toBe('off'); await at(35200, eng(true, 'missing')); expect(f.cable).toBe('on'); });
test('a paused app is not a reason to let go', async () => { const f = new Fake(); const { m, at } = make(f); await m.start(); for (let t = 0; t <= 60000; t += 500) await at(t, eng(true, 'silent')); expect(m.state.holding).toBe(true); });
test('an app that will not follow is reported', async () => { const f = new Fake(); f.follow = false; f.sessionsNow = [spotify()]; const { m, at } = make(f); await m.start(); await at(2000, eng(true)); expect(m.state.problem).toBeNull(); for (let t = 2500; t <= 8500; t += 500) await at(t, eng(true)); expect(m.state.problem).toBe('not-following'); f.sessionsNow[0]!.deviceId = 'cable'; await at(10500, eng(true)); expect(m.state.problem).toBeNull(); });
test('stop clears routes and switches the cable off', async () => { const f = new Fake(); f.sessionsNow = [spotify()]; const { m, at } = make(f); await m.start(); await at(2000, eng(true)); f.calls.length = 0; await m.stop(); expect(f.calls).toEqual(['clear 10', 'off']); });
test('no cable, no speakers and no helper are named and leave things alone', async () => { const a = new Fake(); a.cable = 'absent'; const ma = make(a).m; await ma.start(); expect(ma.state).toMatchObject({ cable: 'absent', problem: 'no-cable' }); const b = new Fake(); b.defaultIsCable = true; b.fallback = null; const mb = make(b).m; await mb.start(); expect(mb.state.problem).toBe('no-speakers'); expect(b.calls).not.toContain('on'); const c = new Fake(); c.available = false; const mc = make(c).m; await mc.start(); expect(mc.state).toMatchObject({ cable: 'unavailable', problem: 'helper-missing' }); expect(c.calls).toEqual([]); });
```

```ts
// tests/unit/main/audioCtl.test.ts
import { expect, test } from 'vitest';
import { resolveHelper } from '../../../src/main/helper/helperPath';
test('the helper is found by override, then by platform', () => { expect(resolveHelper({ MINIDJ_HELPER: '/x/fake.mjs' }, '/res', '/app', 'linux')).toMatchObject({ prefix: ['/x/fake.mjs'], env: { ELECTRON_RUN_AS_NODE: '1' } }); expect(resolveHelper({ MINIDJ_HELPER: 'C:\\h.exe' }, '/res', '/app', 'win32')).toMatchObject({ command: 'C:\\h.exe', prefix: [] }); expect(resolveHelper({}, '/res', '/app', 'linux')).toBeNull(); });
```

```ts
// tests/app/routing.spec.ts
import { expect, test } from '@playwright/test';
import { mkdtempSync, readFileSync, writeFileSync } from 'node:fs'; import { tmpdir } from 'node:os'; import { join, resolve } from 'node:path';
import { launchApp } from '../support/launch';
const fake = () => { const state = join(mkdtempSync(join(tmpdir(), 'minidj-fh-')), 'state.json'); writeFileSync(state, JSON.stringify({ cable: 'off', sessions: [{ pid: 10, exe: 'Spotify.exe', device: 'Speakers', deviceId: 'spk', active: true }], calls: [], defaultIsCable: false })); return { state, env: { MINIDJ_HELPER: resolve('tests/support/fake-helper.mjs'), MINIDJ_FAKE_HELPER_STATE: state }, read: () => JSON.parse(readFileSync(state, 'utf8')) }; };
test('the app switches the cable on, routes Spotify, and undoes both on quit', async () => {
  const f = fake(); const h = await launchApp({ env: f.env }); const hud = await h.windowByPath('/hud/');
  await expect.poll(() => f.read().cable, { timeout: 10000 }).toBe('on'); await expect.poll(() => f.read().calls.some((c: string[]) => c.join(' ') === 'audio route set --pid 10'), { timeout: 10000 }).toBe(true); await expect(hud.getByText('SPOTIFY')).toBeVisible();
  const exited = h.waitForExit(); await h.main('__minidj.bus.command({ cmd: "quit" })'); await exited; expect(f.read().cable).toBe('off'); expect(f.read().calls.some((c: string[]) => c.join(' ') === 'audio route clear --pid 10')).toBe(true);
});
test('a missing helper leaves the app running and says so', async () => { const h = await launchApp({ env: { MINIDJ_HELPER: '/nonexistent/helper.exe' } }); await expect.poll(async () => (await h.main<{ routing: { problem: string } }>('__minidj.bus.appState')).routing.problem).toBe('helper-missing'); expect((await h.engineState())!.audioFlowing).toBe(true); await h.close(); });
```

- [ ] **Step 2: Run to verify failure**

Run: `npx vitest run tests/unit/main/routing.test.ts tests/unit/main/audioCtl.test.ts`
Expected: FAIL, modules not found.

- [ ] **Step 3: Implement the helper wrapper, the routing manager, the fake helper and the HUD changes**

`src/main/index.ts` builds a `HelperAudioCtl` when `resolveHelper` finds one and a `NullAudioCtl` otherwise, starts the routing manager after the engine window is created, feeds it every engine state, ticks it every 500 ms, and awaits `stop()` on the quit path before the app exits. A spawn failure in `HelperAudioCtl` marks it unavailable and is reported once, not retried per call. When `MINIDJ_TEST=1`, a comma-separated `MINIDJ_ROUTED_APPS` replaces `settings.routedApps`.

- [ ] **Step 4: Run to verify pass**

Run: `npm run typecheck && npm test && npm run build && xvfb-run -a npm run test:app`
Expected: all pass, with 9 new unit tests and 2 new app tests.

- [ ] **Step 5: Commit**

```bash
git add -A && git commit -m "Route chosen apps through the cable and let go whenever audio stops"
```

---

### Task 8: The guard client

**Files:**
- Create: `src/main/helper/guardClient.ts`
- Modify: `src/main/index.ts`, `src/main/helper/jsonProcess.ts`, `tests/support/fake-helper.mjs`
- Test: `tests/unit/main/guardClient.test.ts`, `tests/app/guard.spec.ts`

**Interfaces:**
- Consumes: `resolveHelper`, `RoutingManager`, `EngineState`.
- Produces:

```ts
// src/main/helper/jsonProcess.ts
export interface ChildLike { stdin: { write(s: string): boolean; end(): void }; onLine(cb: (line: string) => void): void; onExit(cb: (code: number | null) => void): void; kill(): void }
export type Spawner = (args: string[]) => ChildLike;                       // a long-running helper with line input and output (used by the keys source)
export function makeSpawner(helper: NonNullable<ReturnType<typeof resolveHelper>>): Spawner;
export function runOnce(helper: NonNullable<ReturnType<typeof resolveHelper>>, args: string[], timeoutMs?: number): Promise<{ code: number; json: unknown }>;   // HelperAudioCtl uses this too
// src/main/helper/guardClient.ts
export const GUARD_BEAT_MS = 500, GUARD_TIMEOUT_MS = 3000, GUARD_CHECK_EVERY_BEATS = 10;
export interface GuardDeps { launch(args: string[]): Promise<{ pid: number } | null>; writeBeat(text: string): void; isAlive(pid: number): boolean }
export class GuardClient { constructor(deps: GuardDeps, o: { pid: number; beatFile: string; healthy: () => boolean }); start(): Promise<void>; beat(): Promise<void>; stop(): void; readonly launches: number; }
```

The beat file is `guard.beat` in the `userData` directory. `start` writes `bad 0`, then launches `guard watch --parent <pid> --beat-file <file> --timeout-ms 3000` and remembers the guard's process id from its `{"started":true,"pid":…}` line. `beat`, called every `GUARD_BEAT_MS`, writes `ok <n>` when `healthy()` is true and `bad <n>` otherwise, with `n` rising by one each time. `healthy` is "routing is holding and audio is flowing". Every `GUARD_CHECK_EVERY_BEATS` beats it checks whether the guard is still alive; if it is not, and `healthy()` is true, it launches a new one. It does not relaunch while unhealthy, because that guard would only fire again. `stop` writes `stop` and beats no more. The app calls `stop` only after the routing manager has switched the cable off. A launch that fails is retried at the next check.

The fake helper's `guard watch` behaves like the real one: without `--foreground` it starts a detached copy of itself and prints its process id; with `--foreground` it polls the beat file and the parent process, and sets `"cable": "off"` in its state file when the parent is gone or the beats go stale.

- [ ] **Step 1: Write the failing tests**

```ts
// tests/unit/main/guardClient.test.ts
import { expect, test } from 'vitest';
import { GuardClient, type GuardDeps } from '../../../src/main/helper/guardClient';
const rig = () => { const r = { launches: [] as string[][], beats: [] as string[], alive: true, fail: false, deps: null as unknown as GuardDeps }; r.deps = { launch: async (args) => { r.launches.push(args); return r.fail ? null : { pid: 500 + r.launches.length }; }, writeBeat: (t) => { r.beats.push(t); }, isAlive: () => r.alive }; return r; };
test('it launches the guard and beats ok or bad with a rising counter', async () => { const r = rig(); let healthy = true; const g = new GuardClient(r.deps, { pid: 77, beatFile: '/u/guard.beat', healthy: () => healthy }); await g.start(); expect(r.launches).toEqual([['guard', 'watch', '--parent', '77', '--beat-file', '/u/guard.beat', '--timeout-ms', '3000']]); expect(r.beats).toEqual(['bad 0']); await g.beat(); healthy = false; await g.beat(); expect(r.beats).toEqual(['bad 0', 'ok 1', 'bad 2']); });
test('a guard that has gone is launched again once things are healthy', async () => { const r = rig(); let healthy = false; const g = new GuardClient(r.deps, { pid: 1, beatFile: 'f', healthy: () => healthy }); await g.start(); r.alive = false; for (let i = 0; i < 20; i++) await g.beat(); expect(g.launches).toBe(1); healthy = true; for (let i = 0; i < 10; i++) await g.beat(); expect(g.launches).toBe(2); });
test('a failed launch is tried again at the next check', async () => { const r = rig(); r.fail = true; const g = new GuardClient(r.deps, { pid: 1, beatFile: 'f', healthy: () => true }); await g.start(); r.fail = false; for (let i = 0; i < 10; i++) await g.beat(); expect(r.launches).toHaveLength(2); });
test('stop writes stop and then stays quiet', async () => { const r = rig(); const g = new GuardClient(r.deps, { pid: 1, beatFile: 'f', healthy: () => true }); await g.start(); g.stop(); await g.beat(); await g.beat(); expect(r.beats).toEqual(['bad 0', 'stop']); });
```

```ts
// tests/app/guard.spec.ts
import { expect, test } from '@playwright/test';
import { mkdtempSync, readFileSync, writeFileSync } from 'node:fs'; import { tmpdir } from 'node:os'; import { join, resolve } from 'node:path';
import { launchApp } from '../support/launch';
const setup = () => { const state = join(mkdtempSync(join(tmpdir(), 'minidj-fh-')), 'state.json'); writeFileSync(state, JSON.stringify({ cable: 'off', sessions: [], calls: [], defaultIsCable: false })); return { state, env: { MINIDJ_HELPER: resolve('tests/support/fake-helper.mjs'), MINIDJ_FAKE_HELPER_STATE: state }, cable: () => JSON.parse(readFileSync(state, 'utf8')).cable as string }; };
test('killing the app outright still switches the cable off', async () => { const f = setup(); const h = await launchApp({ env: f.env }); await expect.poll(f.cable, { timeout: 10000 }).toBe('on'); h.app.process().kill('SIGKILL'); await expect.poll(f.cable, { timeout: 5000 }).toBe('off'); });
test('a clean quit leaves no guard behind to act later', async () => { const f = setup(); const h = await launchApp({ env: f.env }); await expect.poll(f.cable, { timeout: 10000 }).toBe('on'); const exited = h.waitForExit(); await h.main('__minidj.bus.command({ cmd: "quit" })'); await exited; expect(f.cable()).toBe('off'); writeFileSync(f.state, JSON.stringify({ ...JSON.parse(readFileSync(f.state, 'utf8')), cable: 'on' })); await new Promise((r) => setTimeout(r, 5000)); expect(f.cable()).toBe('on'); });
```

- [ ] **Step 2: Run to verify failure**

Run: `npx vitest run tests/unit/main/guardClient.test.ts`
Expected: FAIL, module not found.

- [ ] **Step 3: Implement the process helpers, the guard client, the fake helper's guard, and the wiring**

- [ ] **Step 4: Run to verify pass**

Run: `npm run typecheck && npm test && npm run build && xvfb-run -a npm run test:app`
Expected: all pass, with 4 new unit tests and 2 new app tests.

- [ ] **Step 5: Commit**

```bash
git add -A && git commit -m "Run the guard beside the app so a crash still restores normal sound"
```

---

### Task 9: The global keypad

**Files:**
- Create: `src/main/keys/helperKeySource.ts`
- Modify: `src/main/index.ts`, `src/main/keys/keyService.ts`, `src/main/bus.ts`, `src/renderer/hud/Hud.tsx`, `tests/support/fake-helper.mjs`
- Test: `tests/unit/main/helperKeySource.test.ts`, `tests/app/globalKeys.spec.ts`

**Interfaces:**
- Consumes: `Spawner`, `KeySource`, `KeyTableEntry`, `KeyEvent`, the `keys` wire format from Task 1.
- Produces: `class HelperKeySource implements KeySource { constructor(spawn: Spawner, o?: { now?: () => number; setTimer?: typeof setTimeout }) }` and `parseKeyLine(line: string, timeMs: number): { key: KeyEvent } | { numLockOff: boolean } | { ready: true; numLockOff: boolean } | null`.

`start` spawns `keys`. `setTable` writes `{"switchOn":…,"entries":[{"k","m","nl"}]}` and remembers it, so it is written again after a restart. Lines become key events or Num Lock changes; a line that does not parse is ignored. `available` is false until the first `ready` line and after the helper cannot be spawned. If the process exits, the source emits a key-up for every key it believes is down, then restarts after a delay that starts at 1 s and doubles up to 10 s. On Windows `src/main/index.ts` uses `HelperKeySource` when a helper was found and `FocusedKeySource` otherwise. `AppState.keypad.numLockOff` and `available` now come from the source. The HUD badge reads `KEYS UNAVAILABLE` when `available` is false.

The fake helper's `keys` command prints `{"ready":true,"numLockOff":true}`, echoes each configuration line into its state file under `keyConfigs`, and prints any lines it finds appended to the file named by `MINIDJ_FAKE_KEYS`.

- [ ] **Step 1: Write the failing tests**

```ts
// tests/unit/main/helperKeySource.test.ts
import { expect, test } from 'vitest';
import { HelperKeySource, parseKeyLine } from '../../../src/main/keys/helperKeySource'; import type { ChildLike } from '../../../src/main/helper/jsonProcess'; import type { KeyEvent } from '../../../src/keys/keyIds';
test('lines parse to keys and Num Lock changes', () => { expect(parseKeyLine('{"k":"kp:8","m":16,"d":true}', 5)).toEqual({ key: { key: 'kp:8', down: true, mods: 16, timeMs: 5 } }); expect(parseKeyLine('{"numLockOff":false}', 0)).toEqual({ numLockOff: false }); expect(parseKeyLine('{"ready":true,"numLockOff":true}', 0)).toEqual({ ready: true, numLockOff: true }); expect(parseKeyLine('{"k":"zz","m":0,"d":true}', 0)).toBeNull(); expect(parseKeyLine('garbage', 0)).toBeNull(); });
const rig = () => { const kids: { written: string[]; line: (s: string) => void; exit: (c: number) => void }[] = []; const timers: (() => void)[] = []; const spawn = (_a: string[]): ChildLike => { const k = { written: [] as string[], line: (_s: string) => {}, exit: (_c: number) => {} }; kids.push(k); return { stdin: { write: (s) => (k.written.push(s), true), end() {} }, onLine: (cb) => { k.line = cb; }, onExit: (cb) => { k.exit = cb; }, kill() {} }; }; return { kids, spawn, runTimers: () => timers.splice(0).forEach((f) => f()), setTimer: ((fn: () => void) => { timers.push(fn); return 0; }) as unknown as typeof setTimeout }; };
test('the table is sent, and sent again after a restart', () => { const r = rig(); const s = new HelperKeySource(r.spawn, { setTimer: r.setTimer }); s.start(); s.setTable([{ key: 'kp:8', mods: 0, numLockOff: true }], true); expect(JSON.parse(r.kids[0]!.written[0]!)).toEqual({ switchOn: true, entries: [{ k: 'kp:8', m: 0, nl: true }] }); r.kids[0]!.exit(1); r.runTimers(); expect(JSON.parse(r.kids[1]!.written[0]!)).toEqual({ switchOn: true, entries: [{ k: 'kp:8', m: 0, nl: true }] }); });
test('a helper that dies releases the keys it was holding', () => { const r = rig(); const s = new HelperKeySource(r.spawn, { setTimer: r.setTimer }); const seen: KeyEvent[] = []; s.onKey((e) => seen.push(e)); s.start(); r.kids[0]!.line('{"ready":true,"numLockOff":true}'); expect(s.available).toBe(true); r.kids[0]!.line('{"k":"kp:9","m":0,"d":true}'); r.kids[0]!.exit(1); expect(seen.map((e) => [e.key, e.down])).toEqual([['kp:9', true], ['kp:9', false]]); expect(s.available).toBe(false); });
```

```ts
// tests/app/globalKeys.spec.ts
import { expect, test } from '@playwright/test';
import { appendFileSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs'; import { tmpdir } from 'node:os'; import { join, resolve } from 'node:path';
import { launchApp } from '../support/launch';
test('keys from the helper drive the engine without any window focused, and Num Lock disarms', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'minidj-fh-')); const state = join(dir, 'state.json'), keys = join(dir, 'keys.txt'); writeFileSync(state, JSON.stringify({ cable: 'off', sessions: [], calls: [], defaultIsCable: false })); writeFileSync(keys, '');
  const h = await launchApp({ env: { MINIDJ_HELPER: resolve('tests/support/fake-helper.mjs'), MINIDJ_FAKE_HELPER_STATE: state, MINIDJ_FAKE_KEYS: keys, MINIDJ_FORCE_HELPER_KEYS: '1' } }); const hud = await h.windowByPath('/hud/');
  await expect.poll(() => (JSON.parse(readFileSync(state, 'utf8')).keyConfigs ?? []).length, { timeout: 10000 }).toBeGreaterThan(0); expect(JSON.parse(readFileSync(state, 'utf8')).keyConfigs.at(-1).entries).toContainEqual({ k: 'kp:9', m: 0, nl: true });
  appendFileSync(keys, '{"k":"kp:9","m":0,"d":true}\n{"k":"kp:9","m":0,"d":false}\n'); await expect.poll(async () => (await h.engineState())!.music.eqHighDb).toBeCloseTo(1.92, 1);
  appendFileSync(keys, '{"numLockOff":false}\n'); await expect(hud.getByTestId('armed-badge')).toHaveText('NUM LOCK ON'); await h.close();
});
test('without a helper the badge says keys are unavailable', async () => { const h = await launchApp({ env: { MINIDJ_HELPER: '/nonexistent/helper.exe', MINIDJ_FORCE_HELPER_KEYS: '1' } }); const hud = await h.windowByPath('/hud/'); await expect(hud.getByTestId('armed-badge')).toHaveText('KEYS UNAVAILABLE'); expect((await h.engineState())!.audioFlowing).toBe(true); await h.close(); });
```

`MINIDJ_FORCE_HELPER_KEYS=1` makes the app use `HelperKeySource` on any platform, for tests.

- [ ] **Step 2: Run to verify failure**

Run: `npx vitest run tests/unit/main/helperKeySource.test.ts`
Expected: FAIL, module not found.

- [ ] **Step 3: Implement the source, the fake helper's `keys`, and the wiring**

- [ ] **Step 4: Run to verify pass**

Run: `npm run typecheck && npm test && npm run build && xvfb-run -a npm run test:app`
Expected: all pass, with 3 new unit tests and 2 new app tests.

- [ ] **Step 5: Commit**

```bash
git add -A && git commit -m "Take keypad keys from the global hook on Windows"
```

---

### Task 10: The installer

**Files:**
- Create: `electron-builder.yml`, `installer/minidj.nsh`, `resources/icon.ico`
- Modify: `package.json`, `scripts/make-icon.mjs`, `.github/workflows/windows.yml`

**Interfaces:**
- Consumes: `minidj-helper.exe`, `vendor/vbcable/`, the built app in `out/`.
- Produces: `npm run dist` (`electron-builder --win nsis --x64 --publish never`) writes `dist/MiniDJ-Setup-<version>.exe`. Installed layout: `%LOCALAPPDATA%\Programs\MiniDJ\MiniDJ.exe`, with `resources\bin\minidj-helper.exe` and `resources\vbcable\`.

`electron-builder.yml`: `appId: com.chmone.minidj`, `productName: MiniDJ`, `files: [out/**, package.json]`, `extraResources` copying `native/helper/target/release/minidj-helper.exe` to `bin/`, `vendor/vbcable` to `vbcable`, and `resources/icon.png`; `win.target: nsis` for `x64`, `win.icon: resources/icon.ico`; `nsis`: `oneClick: true`, `perMachine: false`, `runAfterFinish: true`, `createDesktopShortcut: false`, `include: installer/minidj.nsh`, `artifactName: MiniDJ-Setup-${version}.${ext}`. Add `electron-builder@26.18.0` as a dev dependency. `scripts/make-icon.mjs` also writes `resources/icon.ico` holding 16, 32, 48 and 256 pixel images of the same four bars.

`installer/minidj.nsh` defines two macros, with `$H` standing for `"$INSTDIR\resources\bin\minidj-helper.exe"`:

`customInstall`, in order:
1. Run `$H audio defaults snapshot --file "$PLUGINSDIR\defaults.json"`.
2. Run `$H audio cable status`. If the exit code is 3: unless silent, show an information box with exactly this text: "MiniDJ uses the VB-CABLE audio driver by VB-Audio to bring Spotify in. VB-CABLE is donationware: www.vb-cable.com. Windows will now ask for permission to install it." Then run `"$INSTDIR\resources\vbcable\VBCABLE_Setup_x64.exe" -i -h` with admin rights and wait. If Task 6a was done, run `$H elevate setup --vbcable "<that path>"` instead. Create the empty marker file `$INSTDIR\resources\vbcable\installed-by-minidj`. Poll `$H audio cable status` once a second for up to 30 s.
3. If Task 6a was done and step 2 skipped the setup, run `$H elevate setup`.
4. Run `$H audio defaults restore --file "$PLUGINSDIR\defaults.json"`, then `$H audio cable off`.
5. Write the Run value `MiniDJGuard` under `HKCU\Software\Microsoft\Windows\CurrentVersion\Run` with the data `$H guard check --app-exe MiniDJ.exe`.
6. Create the Start menu shortcut `Restore normal sound (MiniDJ).lnk` running `$H audio cable off --notify`.

`customUnInstall`, in order: run `$H audio cable off`; delete the Run value and the shortcut; if Task 6a was done, run `$H elevate remove`; if the marker file exists and the uninstall is not silent, ask "Remove the VB-CABLE audio driver as well?" and on Yes run the VB-CABLE setup with `-u -h` with admin rights. A silent uninstall leaves the driver in place.

- [ ] **Step 1: Write the configuration, the installer script and the icon**

- [ ] **Step 2: Add the `installer` job to `.github/workflows/windows.yml`**

Job `installer` on `windows-latest`, after `proofs`: checkout, Node 22, `npm ci`, `cargo build --release` in `native/helper`, `node scripts/fetch-vendor.mjs`, `npm run build`, `npm run dist`, and upload `dist/MiniDJ-Setup-*.exe` as artifact `MiniDJ-Setup`.

- [ ] **Step 3: Push and verify**

```bash
git add -A && git commit -m "Build a Windows installer that brings the cable and the guard" && git push
```

Expected: the `installer` job is green and the artifact `MiniDJ-Setup` exists and is larger than 80 MB.

---

### Task 10b: Use the cable only when Setup said so

The design says: "The user already uses VB-CABLE for something else: MiniDJ asks before managing an existing cable." Setup (Task 10) asks, and records a yes with the empty marker file `<resources>\vbcable\managed-by-minidj` in the install folder. This task makes the installed app honour it: with the marker it works as before; without it, it keeps its hands off the cable, says so, and tells the user how to change that. Setup is the only thing that installs the cable, so the app's own cable install goes away.

**Files:**
- Create: `src/main/cableConsent.ts`
- Modify: `src/main/index.ts`, `src/shared/state.ts`, `src/main/bus.ts`, `src/renderer/hud/format.ts`, `src/renderer/hud/Hud.tsx`, `src/main/windows/hudWindow.ts`
- Test: `tests/unit/main/cableConsent.test.ts`, `tests/unit/renderer/format.test.ts`, `tests/unit/main/hudMenu.test.ts`, `tests/unit/main/bus.test.ts`, `tests/app/cableConsent.spec.ts`

**Interfaces:**
- Consumes: `RoutingManager`, the guard client, `HudWindow`, `Bus`, `DEFAULT_SETTINGS`, the fake helper.
- Produces:

```ts
// src/main/cableConsent.ts
/** Whether MiniDJ may switch and use the cable. */
export function mayUseCable(o: { env: NodeJS.ProcessEnv; packaged: boolean; resourcesPath: string; exists: (path: string) => boolean }): boolean;
// With MINIDJ_TEST=1 and MINIDJ_CABLE_CONSENT set to 0 or 1: that value. Otherwise, when not packaged (a development run): true.
// Otherwise: exists(join(resourcesPath, 'vbcable', 'managed-by-minidj')).
/** The input the engine is given: the setting, except that without consent the default setting (the cable) selects no input. */
export function engineInputMatch(setting: string, mayUse: boolean): string;   // '' when !mayUse and setting === DEFAULT_SETTINGS.musicInputMatch
// src/shared/state.ts: RoutingProblem gains 'not-set-up'
// src/main/bus.ts: AppCommand loses { cmd: 'installCable' } and gains { cmd: 'cableSetupHelp' }
```

Behaviour when the app may not use the cable:
- No routing manager and no guard are started, and no helper command that concerns the cable is ever run, at start, while running or on quit. (The keyboard helper is not affected.)
- `AppState.routing` is `{ cable: 'unavailable', holding: false, apps: [], problem: 'not-set-up' }` from the start.
- The engine's input is `engineInputMatch(setting, false)`, at start and after every change of the setting: MiniDJ does not listen to a cable it was told to leave alone, but an input the user chose by changing the setting is used. In a test run the value that replaces the setting (`MINIDJ_INPUT_MATCH`) goes through the same function, so the installed app can be checked on the build machine.
- The HUD status is `NOT SET UP`, ranked with the other routing problems.
- The HUD menu shows "Send apps through MiniDJ" unchecked and disabled, and an item "Set up the audio cable…" (`cableSetupHelp`).

`cableSetupHelp` shows a message box (information, one OK button, on every platform) with exactly this text: "MiniDJ is not using the VB-CABLE audio driver on this PC, so Spotify does not play through MiniDJ.\n\nRun MiniDJ Setup again. It installs VB-CABLE, or asks whether MiniDJ may use the one that is already there."

When the app may use the cable, everything stays as it is, with one change: while the problem is `no-cable`, the menu shows the same "Set up the audio cable…" item in place of "Install the audio cable…".

Removed: the `installCable` command, the elevated launch of the cable's setup program from the app, and what only served them (the check for the setup file, the flag passed to the HUD window).

- [ ] **Step 1: Write the failing tests**

```ts
// tests/unit/main/cableConsent.test.ts
import { expect, test } from 'vitest';
import { engineInputMatch, mayUseCable } from '../../../src/main/cableConsent';
const marker = (p: string) => p.replaceAll('\\', '/') === '/res/vbcable/managed-by-minidj';
test("Setup's marker decides in the installed app", () => { expect(mayUseCable({ env: {}, packaged: true, resourcesPath: '/res', exists: marker })).toBe(true); expect(mayUseCable({ env: {}, packaged: true, resourcesPath: '/other', exists: marker })).toBe(false); });
test('a development run may use the cable, and only a test run can say otherwise', () => { expect(mayUseCable({ env: {}, packaged: false, resourcesPath: '/other', exists: marker })).toBe(true); expect(mayUseCable({ env: { MINIDJ_TEST: '1', MINIDJ_CABLE_CONSENT: '0' }, packaged: false, resourcesPath: '/res', exists: marker })).toBe(false); expect(mayUseCable({ env: { MINIDJ_TEST: '1', MINIDJ_CABLE_CONSENT: '1' }, packaged: true, resourcesPath: '/other', exists: marker })).toBe(true); expect(mayUseCable({ env: { MINIDJ_CABLE_CONSENT: '1' }, packaged: true, resourcesPath: '/other', exists: marker })).toBe(false); });
test('without consent the cable is not listened to, but an input the user chose is', () => { expect(engineInputMatch('CABLE Output', true)).toBe('CABLE Output'); expect(engineInputMatch('CABLE Output', false)).toBe(''); expect(engineInputMatch('Line In', false)).toBe('Line In'); });
```

```ts
// tests/app/cableConsent.spec.ts
import { expect, test } from '@playwright/test';
import { mkdtempSync, readFileSync, writeFileSync } from 'node:fs'; import { tmpdir } from 'node:os'; import { join, resolve } from 'node:path';
import { launchApp } from '../support/launch';
test("without Setup's yes the cable is never touched", async () => {
  const state = join(mkdtempSync(join(tmpdir(), 'minidj-fh-')), 'state.json'); writeFileSync(state, JSON.stringify({ cable: 'on', sessions: [{ pid: 10, exe: 'Spotify.exe', device: 'Speakers', deviceId: 'spk', active: true }], calls: [], defaultIsCable: false }));
  const read = () => JSON.parse(readFileSync(state, 'utf8')); const cableCalls = () => read().calls.filter((c: string[]) => c[0] === 'audio' || c[0] === 'guard');
  const h = await launchApp({ env: { MINIDJ_HELPER: resolve('tests/support/fake-helper.mjs'), MINIDJ_FAKE_HELPER_STATE: state, MINIDJ_CABLE_CONSENT: '0' } }); const hud = await h.windowByPath('/hud/');
  await expect(hud.getByText('NOT SET UP')).toBeVisible(); await expect.poll(async () => (await h.engineState())?.audioFlowing, { timeout: 15000 }).toBe(true); await new Promise((r) => setTimeout(r, 3000));
  expect(cableCalls()).toEqual([]); expect(read().cable).toBe('on');
  const exited = h.waitForExit(); await h.main('__minidj.bus.command({ cmd: "quit" })'); await exited; expect(cableCalls()).toEqual([]); expect(read().cable).toBe('on');
});
```

Unit tests to add in the existing files: `statusText` gives `NOT SET UP` for the new problem and ranks it with the other routing problems; the menu for `not-set-up` has the checkbox unchecked and disabled and the "Set up the audio cable…" item, and for `no-cable` (with consent) the same item and no "Install the audio cable…"; the Bus accepts `cableSetupHelp` and no longer knows `installCable`.

- [ ] **Step 2: Run to verify failure**

Run: `npx vitest run tests/unit/main/cableConsent.test.ts`
Expected: FAIL, module not found.

- [ ] **Step 3: Implement the consent check, the wiring, the status, the menu and the removal**

- [ ] **Step 4: Run to verify pass**

Run: `npm run typecheck && npm test && npm run build && xvfb-run -a npm run test:app`
Expected: all pass, including the new tests; the existing routing and guard app tests still pass unchanged (a development run may use the cable).

- [ ] **Step 5: Commit**

```bash
git add -A && git commit -m "Use the cable only when Setup recorded a yes"
```

---

### Task 11: Prove the installed app on the runner

**Files:**
- Create: `tests/app/windows-e2e.spec.ts`, `playwright.e2e.config.ts`
- Modify: `.github/workflows/windows.yml`, `tests/support/launch.ts`

**Interfaces:**
- Consumes: the installer, `launchApp`, the helper test tools, `tests/windows/setup-audio.ps1`.
- Produces: `launchApp` accepts `executablePath` so it can launch the installed `MiniDJ.exe`. `playwright.e2e.config.ts` runs only `tests/app/windows-e2e.spec.ts`. `tests/windows/setup-audio.ps1` accepts `-SkipCable` to install only Scream and trust the VB-Audio certificate.

**Amended:** the matrix is `cable: [fresh, preinstalled, declined]`. In `preinstalled` the job writes `ManageCable` = 1 under `HKCU\Software\MiniDJ` before the silent install, standing for a user who answered yes. In `declined` the cable is installed first and nothing is recorded: after the silent install the cable must still be switched on and untouched, with no marker, no `MiniDJGuard` Run value and no shortcut; the app shows `NOT SET UP`, runs no cable command, does not open the cable even when told to listen to `CABLE Output`, a tone stays on the second device, and the cable is still switched on after quitting and after the silent uninstall. The managed legs also check the microphone privacy switch (off: `MIC BLOCKED` and no switch-on; on again: the app takes hold) and run the installer a second time over the installed app (record, markers, Run value and the cable's state unchanged).

Job `e2e` on `windows-latest` with a matrix `cable: [fresh, preinstalled]`, after `installer`: download the installer artifact; run `setup-audio.ps1` with `-SkipCable` for `fresh` and without it for `preinstalled`; record the default playback and recording device ids; run the installer with `/S` and wait for it; then run the spec with `MINIDJ_E2E_EXE` set to the installed path, `MINIDJ_E2E_CABLE=fresh|preinstalled`, and `MINIDJ_ROUTED_APPS=minidj-helper.exe` (in test mode the app reads its routed apps from this variable).

- [ ] **Step 1: Write the spec**

```ts
// tests/app/windows-e2e.spec.ts
import { expect, test } from '@playwright/test';
import { execFileSync, spawn } from 'node:child_process'; import { existsSync } from 'node:fs'; import { dirname, join } from 'node:path';
import { launchApp } from '../support/launch';
const exe = process.env.MINIDJ_E2E_EXE!; const helper = join(dirname(exe), 'resources', 'bin', 'minidj-helper.exe');
const run = (...a: string[]) => JSON.parse(execFileSync(helper, a, { encoding: 'utf8' }).trim().split('\n').at(-1)!);
const onScream = (hz: number) => run('test', 'listen', '--loopback', 'Scream', '--hz', String(hz), '--seconds', '2').toneDb as number;
test.skip(process.platform !== 'win32' || !exe, 'Windows runner only');
test('the installer left the machine as it found it', () => { const s = run('audio', 'cable', 'status'); expect(s.present).toBe(true); expect(s.render.state).toBe('disabled'); expect(run('audio', 'devices').render.find((d: { default: boolean }) => d.default).name).toContain('Scream'); expect(existsSync(join(dirname(exe), 'resources', 'vbcable', 'installed-by-minidj'))).toBe(process.env.MINIDJ_E2E_CABLE === 'fresh'); });
test('a routed app plays through MiniDJ, and survives MiniDJ being killed', async () => {
  const tone = spawn(helper, ['test', 'tone', '--hz', '440', '--seconds', '120']); expect(onScream(440)).toBeGreaterThan(-45);
  const h = await launchApp({ executablePath: exe, env: { MINIDJ_ROUTED_APPS: 'minidj-helper.exe', MINIDJ_INPUT_MATCH: 'CABLE Output' } });
  await expect.poll(async () => (await h.engineState())?.input.status, { timeout: 30000 }).toBe('ok'); await expect.poll(async () => (await h.probe([440], 1)).toneDb[0][0], { timeout: 15000 }).toBeGreaterThan(-45);
  expect(run('audio', 'cable', 'status').render.state).toBe('active');
  await h.dispatch({ id: 'music_mute', phase: 'down' }); await expect.poll(() => onScream(440)).toBeLessThan(-70); await h.dispatch({ id: 'music_mute', phase: 'down' }); await expect.poll(() => onScream(440)).toBeGreaterThan(-45);
  const killedAt = Date.now(); execFileSync('taskkill', ['/F', '/T', '/IM', 'MiniDJ.exe']); await expect.poll(() => run('audio', 'cable', 'status').render.state, { timeout: 5000 }).toBe('disabled'); await expect.poll(() => onScream(440), { timeout: 6000 }).toBeGreaterThan(-45); expect(Date.now() - killedAt).toBeLessThan(9000); tone.kill();
});
test('keypad keys work with another window in front, and only when armed', async () => {
  const h = await launchApp({ executablePath: exe }); await expect.poll(async () => (await h.main<{ keypad: { available: boolean } }>('__minidj.bus.appState')).keypad.available, { timeout: 15000 }).toBe(true);
  const pad = spawn('notepad.exe'); await new Promise((r) => setTimeout(r, 2000)); const armed = async () => (await h.main<{ keypad: { numLockOff: boolean } }>('__minidj.bus.appState')).keypad.numLockOff; if (!(await armed())) execFileSync(helper, ['test', 'sendkeys', 'numlock']);
  execFileSync(helper, ['test', 'sendkeys', 'kp9']); await expect.poll(async () => (await h.engineState())!.music.eqHighDb).toBeCloseTo(1.92, 1);
  execFileSync(helper, ['test', 'sendkeys', 'numlock', 'kp9']); await new Promise((r) => setTimeout(r, 800)); expect((await h.engineState())!.music.eqHighDb).toBeCloseTo(1.92, 1); execFileSync(helper, ['test', 'sendkeys', 'numlock']); pad.kill(); await h.close();
});
test('quitting normally also switches the cable off', async () => { const h = await launchApp({ executablePath: exe }); await expect.poll(() => run('audio', 'cable', 'status').render.state, { timeout: 15000 }).toBe('active'); const exited = h.waitForExit(); await h.main('__minidj.bus.command({ cmd: "quit" })'); await exited; expect(run('audio', 'cable', 'status').render.state).toBe('disabled'); });
```

After the spec, the job runs the uninstaller with `/S` and checks with `audio cable status` (using the helper built in the job, not the installed one) that the cable is still present in both matrix legs, since a silent uninstall must not remove the driver. It also checks that the Run value `MiniDJGuard` is gone.

- [ ] **Step 2: Push and read the result**

```bash
git add -A && git commit -m "Prove the installed app end to end on a Windows runner" && git push
```

Expected on the first run: failures. Fix the app, the installer or the helper until both legs pass. Do not loosen any time limit or level.

- [ ] **Step 3: Commit the fixes**

Each fix is its own commit saying what the runner showed.

---

### Task 12: Hand the preview to the owner

**Files:**
- Create: `README.md`, `docs/preview-checklist.md`

**Amended:** the README also says what Setup asks when VB-CABLE is already on the PC and how to change the answer (run Setup again), and that MiniDJ needs Windows' microphone privacy setting to be on for desktop apps. The checklist also covers every point of "What this does not prove" in `docs/windows-proofs.md`, and: Shift with the keypad in both Num Lock states; the tray icon and its menu; the HUD's opacity and dragging it between monitors with different scaling; the microphone privacy switch turned off and on again while MiniDJ runs; the question Setup asks about an existing cable, and uninstalling afterwards; ending MiniDJ from Task Manager and starting it again while Spotify plays (how long the sound drops); waking the PC from sleep while MiniDJ runs; and short dropouts over a long session.

- [ ] **Step 1: Write `README.md`**

Sections, in plain words: what MiniDJ is (two sentences); status ("preview: Spotify through MiniDJ with keypad Music mode; the link, loops, effects and decks are not in yet"); installing (download the installer from the workflow run, Windows will say "Windows protected your PC" because the installer is unsigned, choose More info then Run anyway, then accept one driver prompt from VB-Audio); the keypad table for Music mode from the spec; "If Spotify has no sound" (start MiniDJ, or run "Restore normal sound (MiniDJ)" from the Start menu, or uninstall); the VB-CABLE notice ("MiniDJ installs VB-CABLE, a virtual audio driver by VB-Audio Software. VB-CABLE is donationware. If you find it useful, see www.vb-cable.com."); uninstalling; and "For developers" with `npm install`, `npm run check`, and the note that app tests on Linux need `xvfb-run -a`.

- [ ] **Step 2: Write `docs/preview-checklist.md`**

A numbered list the owner can tick, each with what to do and what should happen:
1. Install. Your default speakers and microphone are the same as before.
2. Start Spotify and play. After a brief pause the music continues and the HUD meter moves. The HUD shows SPOTIFY.
3. Turn Num Lock off. 8 and 9 move HIGH, 5 and 6 MID, 2 and 3 LOW, 0 and . the filter, 1 and 4 the volume, 7 mutes, + is the clutch, Enter toggles the filter. A tap is a quick eased step; holding turns slowly.
4. With a game or another app in front, the keys still work and the game does not receive them. With Num Lock on, the keypad types normally.
5. Open Task Manager and end MiniDJ. Spotify carries on through your speakers within a few seconds.
6. Restart the PC and do not start MiniDJ. Spotify plays normally.
7. Leave Spotify playing through MiniDJ for an hour, some of it with a game running. No clicks or dropouts.
8. The HUD stays above a borderless-windowed game and clicking it does not take focus from the game.
9. Uninstall. Spotify plays normally.
With a line asking the owner to report anything that differs, including what the HUD showed.

- [ ] **Step 3: Push, confirm every workflow is green, and give the owner the artifact**

```bash
git add -A && git commit -m "Add the README and the preview checklist" && git push
```

Confirm the `linux`, `windows`, `proofs`, `installer` and both `e2e` jobs are green for the pushed commit. Then tell the owner where the installer is (the `MiniDJ-Setup` artifact of that workflow run), point them at `docs/preview-checklist.md`, and say plainly what was proven on the runner and what only their PC can show. Do not create a public release.
