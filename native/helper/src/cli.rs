//! Hand-rolled command-line parser.

use crate::decider::{MOD_ALT, MOD_CTRL, MOD_SHIFT, MOD_WIN};
use std::collections::{HashMap, HashSet};

pub const DEFAULT_MATCH: &str = "VB-Audio Virtual Cable";
const DEFAULT_TIMEOUT_MS: u64 = 3000;
const DEFAULT_WINDOW_MS: u32 = 20;
const MIN_WINDOW_MS: u32 = 5;
const MAX_WINDOW_MS: u32 = 1000;
/// The shortest and the longest freeze `test freeze` may be asked for.
pub const MIN_FREEZE_MS: u64 = 100;
pub const MAX_FREEZE_MS: u64 = 120_000;

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum CableOp { Status, On, Off, VolumeFull }

#[derive(Clone, Debug, PartialEq, Eq)]
pub enum Target { Pid(u32), Exe(String) }

#[derive(Clone, Debug, PartialEq, Eq)]
pub enum Source { Capture(String), Loopback(String) }

#[derive(Clone, Debug, PartialEq)]
pub enum Command {
    Version,
    Devices,
    Cable { op: CableOp, matcher: String, notify: bool },
    Sessions,
    Route { set: bool, target: Target, matcher: String },
    DefaultsSnapshot { file: String },
    DefaultsRestore { file: String },
    DefaultsAvoidCable { matcher: String },
    DefaultSet { matcher: String },
    GuardWatch { parent: u32, beat_file: String, timeout_ms: u64, matcher: String, foreground: bool },
    GuardCheck { app_exe: String, matcher: String },
    /// Runs the tunnel program (cloudflared) in a Windows job of its own, which ends it when MiniDJ (`parent`) or this
    /// helper ends, however they end (R-s7's fallback).
    TunnelRun { parent: u32, program: String, args: Vec<String> },
    Keys,
    CornerHud,
    Tone { hz: f32, seconds: f32 },
    Listen { source: Source, hz: f32, seconds: f32 },
    Gaps { source: Source, hz: f32, seconds: f32, window_ms: u32 },
    Witness { seconds: f32 },
    SendKeys { steps: Vec<KeyStep> },
    MutedCapture { seconds: f32 },
    Freeze { exe: String, ms: u64 },
}

impl Command {
    /// The name of a test hook (`test <name>`), which runs only in a test run; `None` for every other command. Every
    /// command is listed by name, so a new one must be put on one side or the other.
    pub fn test_hook(&self) -> Option<&'static str> {
        match self {
            Command::Tone { .. } => Some("tone"),
            Command::Listen { .. } => Some("listen"),
            Command::Gaps { .. } => Some("gaps"),
            Command::Witness { .. } => Some("witness"),
            Command::SendKeys { .. } => Some("sendkeys"),
            Command::MutedCapture { .. } => Some("muted-capture"),
            Command::Freeze { .. } => Some("freeze"),
            Command::Version
            | Command::Devices
            | Command::Cable { .. }
            | Command::Sessions
            | Command::Route { .. }
            | Command::DefaultsSnapshot { .. }
            | Command::DefaultsRestore { .. }
            | Command::DefaultsAvoidCable { .. }
            | Command::DefaultSet { .. }
            | Command::GuardWatch { .. }
            | Command::GuardCheck { .. }
            | Command::TunnelRun { .. }
            | Command::Keys
            | Command::CornerHud => None,
        }
    }
}

/// A key `test sendkeys` can send: `Letter` is `a` to `z`, `F` is F12 to F24.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum SendKey { Kp(u8), KpDot, KpDiv, KpMul, KpSub, KpAdd, KpEnter, NumLock, Letter(char), Home, F(u8) }

/// One step of `test sendkeys`. `mods` are the keys held around it, as the hook's bits
/// (`MOD_CTRL`, `MOD_ALT`, `MOD_SHIFT`, `MOD_WIN`).
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum KeyStep {
    Press { key: SendKey, mods: u8 },
    Down { key: SendKey, mods: u8 },
    Up { key: SendKey, mods: u8 },
    Sleep(u64),
}

/// What one key event carries: the virtual key, the scan code and whether it is an extended key.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub struct KeyCodes { pub vk: u16, pub scan: u16, pub extended: bool }

pub const CTRL_CODES: KeyCodes = KeyCodes { vk: 0x11, scan: 0x1D, extended: false };
// The left Alt, Shift and Windows keys.
pub const ALT_CODES: KeyCodes = KeyCodes { vk: 0x12, scan: 0x38, extended: false };
pub const SHIFT_CODES: KeyCodes = KeyCodes { vk: 0x10, scan: 0x2A, extended: false };
pub const WIN_CODES: KeyCodes = KeyCodes { vk: 0x5B, scan: 0x5B, extended: true };

/// The keys `test sendkeys` can hold around a key: the prefix that asks for each, its bit, its codes.
/// They go down in this order.
const HELD: [(&str, u8, KeyCodes); 4] = [
    ("ctrl+", MOD_CTRL, CTRL_CODES),
    ("alt+", MOD_ALT, ALT_CODES),
    ("shift+", MOD_SHIFT, SHIFT_CODES),
    ("win+", MOD_WIN, WIN_CODES),
];

/// The codes of the keys `mods` holds, in the order they go down.
pub fn held_codes(mods: u8) -> Vec<KeyCodes> {
    HELD.iter().filter(|(_, bit, _)| mods & bit != 0).map(|&(_, _, codes)| codes).collect()
}

/// Scan codes of the keypad digits 0 to 9.
const KP_SCAN: [u16; 10] = [0x52, 0x4F, 0x50, 0x51, 0x4B, 0x4C, 0x4D, 0x47, 0x48, 0x49];
/// Virtual keys of the keypad digits 0 to 9 with Num Lock off (their navigation form).
const KP_NAV_VK: [u16; 10] = [0x2D, 0x23, 0x28, 0x22, 0x25, 0x0C, 0x27, 0x24, 0x26, 0x21];
/// Scan codes of F12 to F24.
const F_SCAN: [u16; 13] = [0x58, 0x64, 0x65, 0x66, 0x67, 0x68, 0x69, 0x6A, 0x6B, 0x6C, 0x6D, 0x6E, 0x76];
/// Scan codes of the letters a to z.
const LETTER_SCAN: [u16; 26] = [
    0x1E, 0x30, 0x2E, 0x20, 0x12, 0x21, 0x22, 0x23, 0x17, 0x24, 0x25, 0x26, 0x32,
    0x31, 0x18, 0x19, 0x10, 0x13, 0x1F, 0x14, 0x16, 0x2F, 0x11, 0x2D, 0x15, 0x2C,
];

impl SendKey {
    /// The codes a keyboard sends for this key; keypad digits and the dot depend on Num Lock.
    pub fn codes(self, num_lock_on: bool) -> KeyCodes {
        let plain = |vk, scan| KeyCodes { vk, scan, extended: false };
        match self {
            SendKey::Kp(d) => {
                let d = usize::from(d.min(9));
                plain(if num_lock_on { 0x60 + d as u16 } else { KP_NAV_VK[d] }, KP_SCAN[d])
            }
            SendKey::KpDot => plain(if num_lock_on { 0x6E } else { 0x2E }, 0x53),
            SendKey::KpMul => plain(0x6A, 0x37),
            SendKey::KpSub => plain(0x6D, 0x4A),
            SendKey::KpAdd => plain(0x6B, 0x4E),
            SendKey::KpDiv => KeyCodes { vk: 0x6F, scan: 0x35, extended: true },
            SendKey::KpEnter => KeyCodes { vk: 0x0D, scan: 0x1C, extended: true },
            SendKey::NumLock => KeyCodes { vk: 0x90, scan: 0x45, extended: true },
            SendKey::Letter(c) => {
                let i = u32::from(c).saturating_sub(u32::from('a')).min(25) as usize;
                plain(0x41 + i as u16, LETTER_SCAN[i])
            }
            SendKey::Home => KeyCodes { vk: 0x24, scan: 0x47, extended: true },
            SendKey::F(n) => {
                let i = usize::from(n.clamp(12, 24) - 12);
                plain(0x7B + i as u16, F_SCAN[i])
            }
        }
    }
}

/// The number of an F key named exactly `f12` … `f24`.
fn f_number(name: &str) -> Option<u8> {
    let digits = name.strip_prefix('f').filter(|d| d.len() == 2 && d.bytes().all(|b| b.is_ascii_digit()))?;
    digits.parse().ok().filter(|n| (12..=24).contains(n))
}

fn parse_send_key(name: &str) -> Option<SendKey> {
    Some(match name {
        "kpdot" => SendKey::KpDot, "kpdiv" => SendKey::KpDiv, "kpmul" => SendKey::KpMul,
        "kpsub" => SendKey::KpSub, "kpadd" => SendKey::KpAdd, "kpenter" => SendKey::KpEnter,
        "numlock" => SendKey::NumLock, "home" => SendKey::Home,
        _ => {
            if let Some(n) = f_number(name) {
                return Some(SendKey::F(n));
            }
            if let [c @ b'a'..=b'z'] = name.as_bytes() {
                return Some(SendKey::Letter(char::from(*c)));
            }
            let d = name.strip_prefix("kp")?;
            if d.len() != 1 || !d.as_bytes()[0].is_ascii_digit() {
                return None;
            }
            SendKey::Kp(d.as_bytes()[0] - b'0')
        }
    })
}

/// Parses `test sendkeys` tokens: `<held>+…<key>[:down|:up]` or `sleep:<ms>`, where each `<held>` is
/// `ctrl`, `alt`, `shift` or `win`, in any order and each at most once.
pub fn parse_sendkeys(tokens: &[&str]) -> Result<Vec<KeyStep>, String> {
    tokens
        .iter()
        .map(|&token| {
            if let Some(ms) = token.strip_prefix("sleep:") {
                return ms.parse().map(KeyStep::Sleep).map_err(|_| format!("sendkeys: bad sleep {token}"));
            }
            let mut mods = 0;
            let mut rest = token;
            while let Some((bit, after)) = HELD.iter().find_map(|&(prefix, bit, _)| rest.strip_prefix(prefix).map(|after| (bit, after))) {
                if mods & bit != 0 {
                    return Err(format!("sendkeys: a key held twice in {token}"));
                }
                mods |= bit;
                rest = after;
            }
            let (name, half) = match rest.split_once(':') {
                Some((name, half)) => (name, Some(half)),
                None => (rest, None),
            };
            let key = parse_send_key(name).ok_or_else(|| format!("sendkeys: unknown key in {token}"))?;
            match half {
                None => Ok(KeyStep::Press { key, mods }),
                Some("down") => Ok(KeyStep::Down { key, mods }),
                Some("up") => Ok(KeyStep::Up { key, mods }),
                Some(_) => Err(format!("sendkeys: unknown suffix in {token}")),
            }
        })
        .collect()
}

struct Opts { values: HashMap<&'static str, String>, flags: HashSet<&'static str> }

impl Opts {
    /// Parse `args` against the allowed value options and flags; anything else is an error.
    fn new(args: &[&str], valued: &[&'static str], flags: &[&'static str]) -> Result<Opts, String> {
        let mut o = Opts { values: HashMap::new(), flags: HashSet::new() };
        let mut i = 0;
        while i < args.len() {
            let a = args[i];
            if let Some(&name) = valued.iter().find(|&&n| n == a) {
                let v = args.get(i + 1).ok_or_else(|| format!("{a} needs a value"))?;
                if o.values.insert(name, v.to_string()).is_some() {
                    return Err(format!("{a} given twice"));
                }
                i += 2;
            } else if let Some(&name) = flags.iter().find(|&&n| n == a) {
                o.flags.insert(name);
                i += 1;
            } else {
                return Err(format!("unexpected argument {a}"));
            }
        }
        Ok(o)
    }

    fn text(&self, name: &'static str) -> Option<String> { self.values.get(name).cloned() }

    fn required(&self, name: &'static str) -> Result<String, String> {
        self.text(name).ok_or_else(|| format!("{name} is required"))
    }

    fn matcher(&self) -> String { self.text("--match").unwrap_or_else(|| DEFAULT_MATCH.to_string()) }

    fn number<T: std::str::FromStr>(&self, name: &'static str) -> Result<T, String> {
        let v = self.required(name)?;
        v.parse().map_err(|_| format!("{name}: not a number: {v}"))
    }

    /// A finite number greater than zero.
    fn positive(&self, name: &'static str) -> Result<f32, String> {
        let v: f32 = self.number(name)?;
        if v.is_finite() && v > 0.0 { Ok(v) } else { Err(format!("{name}: out of range")) }
    }

    fn seconds(&self) -> Result<f32, String> { self.positive("--seconds") }

    fn hz(&self) -> Result<f32, String> { self.positive("--hz") }

    fn flag(&self, name: &'static str) -> bool { self.flags.contains(name) }
}

fn no_more(rest: &[&str]) -> Result<(), String> {
    match rest.first() {
        None => Ok(()),
        Some(a) => Err(format!("unexpected argument {a}")),
    }
}

pub fn parse(args: &[&str]) -> Result<Command, String> {
    let (&group, rest) = args.split_first().ok_or("no command given")?;
    match group {
        "version" => no_more(rest).map(|_| Command::Version),
        "keys" => no_more(rest).map(|_| Command::Keys),
        "corner-hud" => no_more(rest).map(|_| Command::CornerHud),
        "audio" => parse_audio(rest),
        "guard" => parse_guard(rest),
        "tunnel" => parse_tunnel(rest),
        "test" => parse_test(rest),
        other => Err(format!("unknown command {other}")),
    }
}

fn parse_audio(args: &[&str]) -> Result<Command, String> {
    let (&sub, rest) = args.split_first().ok_or("audio: missing subcommand")?;
    match sub {
        "devices" => no_more(rest).map(|_| Command::Devices),
        "sessions" => no_more(rest).map(|_| Command::Sessions),
        "cable" => {
            let (&op, rest) = rest.split_first().ok_or("audio cable: missing operation")?;
            let op = match op {
                "status" => CableOp::Status, "on" => CableOp::On, "off" => CableOp::Off,
                "volume-full" => CableOp::VolumeFull,
                other => return Err(format!("audio cable: unknown operation {other}")),
            };
            let o = Opts::new(rest, &["--match"], &["--notify"])?;
            Ok(Command::Cable { op, matcher: o.matcher(), notify: o.flag("--notify") })
        }
        "route" => {
            let (&op, rest) = rest.split_first().ok_or("audio route: missing operation")?;
            let set = match op {
                "set" => true, "clear" => false,
                other => return Err(format!("audio route: unknown operation {other}")),
            };
            let o = Opts::new(rest, &["--pid", "--exe", "--match"], &[])?;
            let target = match (o.text("--pid"), o.text("--exe")) {
                (Some(_), Some(_)) => return Err("audio route: give --pid or --exe, not both".into()),
                (Some(p), None) => Target::Pid(p.parse().map_err(|_| format!("--pid: not a number: {p}"))?),
                (None, Some(e)) => Target::Exe(e),
                (None, None) => return Err("audio route: --pid or --exe is required".into()),
            };
            Ok(Command::Route { set, target, matcher: o.matcher() })
        }
        "defaults" => {
            let (&op, rest) = rest.split_first().ok_or("audio defaults: missing operation")?;
            match op {
                "snapshot" | "restore" => {
                    let o = Opts::new(rest, &["--file"], &[])?;
                    let file = o.required("--file")?;
                    Ok(if op == "snapshot" { Command::DefaultsSnapshot { file } } else { Command::DefaultsRestore { file } })
                }
                "avoid-cable" => {
                    let o = Opts::new(rest, &["--match"], &[])?;
                    Ok(Command::DefaultsAvoidCable { matcher: o.matcher() })
                }
                other => Err(format!("audio defaults: unknown operation {other}")),
            }
        }
        "default-set" => {
            let o = Opts::new(rest, &["--match"], &[])?;
            Ok(Command::DefaultSet { matcher: o.required("--match")? })
        }
        other => Err(format!("audio: unknown subcommand {other}")),
    }
}

fn parse_guard(args: &[&str]) -> Result<Command, String> {
    let (&sub, rest) = args.split_first().ok_or("guard: missing subcommand")?;
    match sub {
        "watch" => {
            let o = Opts::new(rest, &["--parent", "--beat-file", "--timeout-ms", "--match"], &["--foreground"])?;
            let timeout_ms = if o.text("--timeout-ms").is_some() { o.number("--timeout-ms")? } else { DEFAULT_TIMEOUT_MS };
            Ok(Command::GuardWatch {
                parent: o.number("--parent")?,
                beat_file: o.required("--beat-file")?,
                timeout_ms,
                matcher: o.matcher(),
                foreground: o.flag("--foreground"),
            })
        }
        "check" => {
            let o = Opts::new(rest, &["--app-exe", "--match"], &[])?;
            Ok(Command::GuardCheck { app_exe: o.required("--app-exe")?, matcher: o.matcher() })
        }
        other => Err(format!("guard: unknown subcommand {other}")),
    }
}

/// `tunnel run --parent <pid> --program <path> -- <the program's arguments…>`: everything after `--` is the program's.
fn parse_tunnel(args: &[&str]) -> Result<Command, String> {
    let (&sub, rest) = args.split_first().ok_or("tunnel: missing subcommand")?;
    match sub {
        "run" => {
            let split = rest.iter().position(|&a| a == "--").ok_or("tunnel run: -- and the program's arguments are required")?;
            let o = Opts::new(&rest[..split], &["--parent", "--program"], &[])?;
            let program = o.required("--program")?;
            if program.trim().is_empty() {
                return Err("--program: must not be empty".into());
            }
            Ok(Command::TunnelRun { parent: o.number("--parent")?, program, args: rest[split + 1..].iter().map(|a| a.to_string()).collect() })
        }
        other => Err(format!("tunnel: unknown subcommand {other}")),
    }
}

/// The recording source named by `--capture` or `--loopback` (exactly one).
fn source_of(o: &Opts, what: &str) -> Result<Source, String> {
    match (o.text("--capture"), o.text("--loopback")) {
        (Some(_), Some(_)) => Err(format!("{what}: give --capture or --loopback, not both")),
        (Some(c), None) => Ok(Source::Capture(c)),
        (None, Some(l)) => Ok(Source::Loopback(l)),
        (None, None) => Err(format!("{what}: --capture or --loopback is required")),
    }
}

fn parse_test(args: &[&str]) -> Result<Command, String> {
    let (&sub, rest) = args.split_first().ok_or("test: missing subcommand")?;
    match sub {
        "tone" => {
            let o = Opts::new(rest, &["--hz", "--seconds"], &[])?;
            Ok(Command::Tone { hz: o.hz()?, seconds: o.seconds()? })
        }
        "listen" => {
            let o = Opts::new(rest, &["--capture", "--loopback", "--hz", "--seconds"], &[])?;
            Ok(Command::Listen { source: source_of(&o, "test listen")?, hz: o.hz()?, seconds: o.seconds()? })
        }
        "gaps" => {
            let o = Opts::new(rest, &["--capture", "--loopback", "--hz", "--seconds", "--window-ms"], &[])?;
            let window_ms = if o.text("--window-ms").is_some() { o.number("--window-ms")? } else { DEFAULT_WINDOW_MS };
            if !(MIN_WINDOW_MS..=MAX_WINDOW_MS).contains(&window_ms) {
                return Err(format!("--window-ms: must be from {MIN_WINDOW_MS} to {MAX_WINDOW_MS}"));
            }
            Ok(Command::Gaps { source: source_of(&o, "test gaps")?, hz: o.hz()?, seconds: o.seconds()?, window_ms })
        }
        "witness" => {
            let o = Opts::new(rest, &["--seconds"], &[])?;
            Ok(Command::Witness { seconds: o.seconds()? })
        }
        "muted-capture" => {
            let o = Opts::new(rest, &["--seconds"], &[])?;
            Ok(Command::MutedCapture { seconds: o.seconds()? })
        }
        "sendkeys" => {
            if rest.is_empty() {
                return Err("test sendkeys: at least one token is required".into());
            }
            Ok(Command::SendKeys { steps: parse_sendkeys(rest)? })
        }
        "freeze" => {
            let o = Opts::new(rest, &["--exe", "--ms"], &[])?;
            let exe = o.required("--exe")?;
            if exe.trim().is_empty() {
                return Err("--exe: must not be empty".into());
            }
            let ms: u64 = o.number("--ms")?;
            if !(MIN_FREEZE_MS..=MAX_FREEZE_MS).contains(&ms) {
                return Err(format!("--ms: must be from {MIN_FREEZE_MS} to {MAX_FREEZE_MS}"));
            }
            Ok(Command::Freeze { exe, ms })
        }
        other => Err(format!("test: unknown subcommand {other}")),
    }
}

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
    assert_eq!(parse(&["corner-hud"]), Ok(Command::CornerHud)); assert!(parse(&["corner-hud", "--x"]).is_err());
    assert!(parse(&["audio", "route", "set"]).is_err()); assert!(parse(&["audio", "route", "set", "--pid", "x"]).is_err()); assert!(parse(&["nope"]).is_err()); assert!(parse(&[]).is_err());
  }
  #[test] fn parses_sendkeys_tokens() {
    let s = parse_sendkeys(&["kp8", "ctrl+kp9", "kpenter:down", "sleep:200", "kpenter:up", "numlock", "a"]).unwrap();
    assert_eq!(s.len(), 7); assert_eq!(s[0], KeyStep::Press { key: SendKey::Kp(8), mods: 0 }); assert_eq!(s[1], KeyStep::Press { key: SendKey::Kp(9), mods: MOD_CTRL });
    assert_eq!(s[2], KeyStep::Down { key: SendKey::KpEnter, mods: 0 }); assert_eq!(s[3], KeyStep::Sleep(200)); assert_eq!(s[5], KeyStep::Press { key: SendKey::NumLock, mods: 0 }); assert_eq!(s[6], KeyStep::Press { key: SendKey::Letter('a'), mods: 0 });
    assert!(parse_sendkeys(&["kp12"]).is_err()); assert!(parse_sendkeys(&["sleep:x"]).is_err());
  }
  #[test] fn sendkeys_holds_ctrl_alt_shift_and_win_around_a_key() {
    assert_eq!(parse_sendkeys(&["shift+kp9", "ctrl+alt+kp9", "win+kp9", "alt+ctrl+shift+win+kp8:down", "shift+kp8:up"]), Ok(vec![
      KeyStep::Press { key: SendKey::Kp(9), mods: MOD_SHIFT }, KeyStep::Press { key: SendKey::Kp(9), mods: MOD_CTRL | MOD_ALT }, KeyStep::Press { key: SendKey::Kp(9), mods: MOD_WIN },
      KeyStep::Down { key: SendKey::Kp(8), mods: MOD_CTRL | MOD_ALT | MOD_SHIFT | MOD_WIN }, KeyStep::Up { key: SendKey::Kp(8), mods: MOD_SHIFT },
    ]));
    for bad in ["shift+shift+kp9", "ctrl+alt+ctrl+kp9", "shift+", "win+", "meta+kp9", "shift+sleep:5", "kp9+shift"] { assert!(parse_sendkeys(&[bad]).is_err(), "{bad}"); }
    // They go down as Ctrl, Alt, Shift, Win (and come up the other way round).
    assert_eq!(held_codes(MOD_WIN | MOD_SHIFT | MOD_ALT | MOD_CTRL), vec![CTRL_CODES, ALT_CODES, SHIFT_CODES, WIN_CODES]);
    assert_eq!(held_codes(MOD_SHIFT | MOD_WIN), vec![SHIFT_CODES, WIN_CODES]); assert_eq!(held_codes(0), vec![]);
    // The left keys' codes: none is a key MiniDJ takes, and the hook counts this Shift as one really held.
    assert_eq!(SHIFT_CODES, KeyCodes { vk: 0x10, scan: 0x2A, extended: false }); assert_eq!(ALT_CODES, KeyCodes { vk: 0x12, scan: 0x38, extended: false });
    assert_eq!(WIN_CODES, KeyCodes { vk: 0x5B, scan: 0x5B, extended: true });
    for c in [CTRL_CODES, ALT_CODES, SHIFT_CODES, WIN_CODES] { assert_eq!(crate::keyid::identify(c.vk.into(), c.scan.into(), c.extended as u32), None, "{c:?}"); }
    let mut shift = crate::keyid::ShiftTracker::new(); shift.event(SHIFT_CODES.vk.into(), SHIFT_CODES.scan.into(), 0, 1000, true);
    let kp9 = SendKey::Kp(9).codes(false); assert!(shift.event(kp9.vk.into(), kp9.scan.into(), 0, 1100, true).shifted);
  }
  #[test] fn hz_and_seconds_must_be_positive_and_finite() {
    assert_eq!(parse(&["test", "tone", "--hz", "440", "--seconds", "0.5"]), Ok(Command::Tone { hz: 440.0, seconds: 0.5 }));
    for (hz, seconds) in [("0", "1"), ("-440", "1"), ("NaN", "1"), ("inf", "1"), ("440", "0"), ("440", "-1"), ("440", "NaN"), ("440", "inf")] {
      assert!(parse(&["test", "tone", "--hz", hz, "--seconds", seconds]).is_err(), "{hz} {seconds}");
    }
    assert!(parse(&["test", "witness", "--seconds", "0"]).is_err());
  }
  #[test] fn sent_keypad_keys_are_what_the_hook_identifies() {
    use crate::keyid::{identify, KeyId};
    let pairs = [(SendKey::KpDot, KeyId::KpDot), (SendKey::KpDiv, KeyId::KpDiv), (SendKey::KpMul, KeyId::KpMul), (SendKey::KpSub, KeyId::KpSub), (SendKey::KpAdd, KeyId::KpAdd), (SendKey::KpEnter, KeyId::KpEnter)];
    for on in [true, false] {
      let digits = (0..10).map(|d| (SendKey::Kp(d), KeyId::Kp(d)));
      for (key, id) in digits.chain(pairs) { let c = key.codes(on); assert_eq!(identify(c.vk.into(), c.scan.into(), c.extended as u32), Some(id), "{key:?} {on}"); }
    }
    assert_eq!(SendKey::Kp(8).codes(true), KeyCodes { vk: 0x68, scan: 0x48, extended: false });
    assert_eq!(SendKey::Kp(8).codes(false), KeyCodes { vk: 0x26, scan: 0x48, extended: false });
    assert_eq!(SendKey::KpDot.codes(false), KeyCodes { vk: 0x2E, scan: 0x53, extended: false });
    assert_eq!(SendKey::NumLock.codes(true), KeyCodes { vk: 0x90, scan: 0x45, extended: true });
    assert_eq!(SendKey::Letter('a').codes(false), KeyCodes { vk: 0x41, scan: 0x1E, extended: false });
    assert_eq!(identify(0x41, 0x1E, 0), None);
  }
  #[test] fn sent_macro_keys_are_what_the_hook_identifies() {
    use crate::keyid::{identify, KeyId};
    let c = SendKey::Home.codes(true); assert_eq!(c, KeyCodes { vk: 0x24, scan: 0x47, extended: true }); assert_eq!(identify(c.vk.into(), c.scan.into(), c.extended as u32), Some(KeyId::Home));
    for n in 13..=24u8 { let c = SendKey::F(n).codes(false); assert_eq!(identify(c.vk.into(), c.scan.into(), c.extended as u32), Some(KeyId::F(n)), "F{n}"); }
    assert_eq!(SendKey::F(24).codes(true), KeyCodes { vk: 0x87, scan: 0x76, extended: false });
    assert_eq!(parse_sendkeys(&["ctrl+home", "f13", "f24:down"]), Ok(vec![KeyStep::Press { key: SendKey::Home, mods: MOD_CTRL }, KeyStep::Press { key: SendKey::F(13), mods: 0 }, KeyStep::Down { key: SendKey::F(24), mods: 0 }]));
    for bad in ["f25", "end"] { assert!(parse_sendkeys(&[bad]).is_err(), "{bad}"); }
  }
  #[test] fn sendkeys_halves_and_bad_tokens() {
    assert_eq!(parse_sendkeys(&["ctrl+kpdot:up", "kp0:down"]), Ok(vec![KeyStep::Up { key: SendKey::KpDot, mods: MOD_CTRL }, KeyStep::Down { key: SendKey::Kp(0), mods: 0 }]));
    for bad in ["kp", "kpx", "kp8:sideways", "ctrl+sleep:5", "sleep:-1", "ctrl+", "kp8:down:up"] { assert!(parse_sendkeys(&[bad]).is_err(), "{bad}"); }
    assert!(parse(&["test", "sendkeys", "kp1", "nope"]).is_err());
    assert_eq!(parse(&["test", "sendkeys", "kp1"]), Ok(Command::SendKeys { steps: vec![KeyStep::Press { key: SendKey::Kp(1), mods: 0 }] }));
  }
  #[test] fn parses_test_gaps() {
    assert_eq!(parse(&["test", "gaps", "--loopback", "Scream", "--hz", "440", "--seconds", "45"]), Ok(Command::Gaps { source: Source::Loopback("Scream".into()), hz: 440.0, seconds: 45.0, window_ms: 20 }));
    assert_eq!(parse(&["test", "gaps", "--capture", "CABLE Output", "--hz", "440", "--seconds", "2", "--window-ms", "10"]), Ok(Command::Gaps { source: Source::Capture("CABLE Output".into()), hz: 440.0, seconds: 2.0, window_ms: 10 }));
    for bad in ["0", "4", "1001", "x", "-20", "20.5"] { assert!(parse(&["test", "gaps", "--loopback", "S", "--hz", "440", "--seconds", "2", "--window-ms", bad]).is_err(), "{bad}"); }
    assert!(parse(&["test", "gaps", "--hz", "440", "--seconds", "2"]).is_err());
  }
  #[test] fn parses_tunnel_run_with_the_programs_own_arguments_after_the_double_dash() {
    assert_eq!(parse(&["tunnel", "run", "--parent", "4242", "--program", r"C:\a b\cloudflared.exe", "--", "tunnel", "--no-autoupdate", "--metrics", "127.0.0.1:0", "--url", "http://127.0.0.1:5"]),
      Ok(Command::TunnelRun { parent: 4242, program: r"C:\a b\cloudflared.exe".into(), args: ["tunnel", "--no-autoupdate", "--metrics", "127.0.0.1:0", "--url", "http://127.0.0.1:5"].map(String::from).to_vec() }));
    // What follows the first -- is the program's, even what looks like this command's own options.
    assert_eq!(parse(&["tunnel", "run", "--program", "c.exe", "--parent", "1", "--", "--parent", "--"]), Ok(Command::TunnelRun { parent: 1, program: "c.exe".into(), args: vec!["--parent".into(), "--".into()] }));
    assert_eq!(parse(&["tunnel", "run", "--parent", "1", "--program", "c.exe", "--"]), Ok(Command::TunnelRun { parent: 1, program: "c.exe".into(), args: vec![] }));
    for bad in [&["tunnel", "run", "--parent", "1", "--program", "c.exe"][..], &["tunnel", "run", "--program", "c.exe", "--"], &["tunnel", "run", "--parent", "1", "--"], &["tunnel", "run", "--parent", "x", "--program", "c.exe", "--"],
      &["tunnel", "run", "--parent", "1", "--program", " ", "--"], &["tunnel", "run", "--parent", "1", "--program", "c.exe", "--extra", "--"], &["tunnel", "start"], &["tunnel"]] { assert!(parse(bad).is_err(), "{bad:?}"); }
  }
  #[test] fn parses_test_freeze() {
    assert_eq!(parse(&["test", "freeze", "--exe", "MiniDJ.exe", "--ms", "20000"]), Ok(Command::Freeze { exe: "MiniDJ.exe".into(), ms: 20000 }));
    assert_eq!(parse(&["test", "freeze", "--ms", "100", "--exe", "a.exe"]), Ok(Command::Freeze { exe: "a.exe".into(), ms: 100 }));
    assert_eq!(parse(&["test", "freeze", "--exe", "a.exe", "--ms", "120000"]), Ok(Command::Freeze { exe: "a.exe".into(), ms: 120000 }));
    for bad in ["99", "120001", "0", "-5", "1.5", "x", ""] { assert!(parse(&["test", "freeze", "--exe", "a.exe", "--ms", bad]).is_err(), "{bad}"); }
    assert!(parse(&["test", "freeze", "--ms", "1000"]).is_err());
    assert!(parse(&["test", "freeze", "--exe", "", "--ms", "1000"]).is_err());
    assert!(parse(&["test", "freeze", "--exe", " ", "--ms", "1000"]).is_err());
    assert!(parse(&["test", "freeze", "--exe", "a.exe"]).is_err());
    assert!(parse(&["test", "freeze", "--exe", "a.exe", "--ms", "1000", "--pid", "4"]).is_err());
  }
  #[test] fn parses_letter_chords_and_f12() {
    assert_eq!(parse_sendkeys(&["ctrl+alt+q", "ctrl+alt+f12", "ctrl+alt+g:down", "q:up"]), Ok(vec![
      KeyStep::Press { key: SendKey::Letter('q'), mods: MOD_CTRL | MOD_ALT }, KeyStep::Press { key: SendKey::F(12), mods: MOD_CTRL | MOD_ALT },
      KeyStep::Down { key: SendKey::Letter('g'), mods: MOD_CTRL | MOD_ALT }, KeyStep::Up { key: SendKey::Letter('q'), mods: 0 }]));
    assert_eq!(SendKey::Letter('q').codes(false), KeyCodes { vk: 0x51, scan: 0x10, extended: false }); assert_eq!(SendKey::F(12).codes(false), KeyCodes { vk: 0x7B, scan: 0x58, extended: false });
    for bad in ["ctrl+alt+", "ctrl+alt+kp"] { assert!(parse_sendkeys(&[bad]).is_err(), "{bad}"); }
    // Held keys may come in any order (sendkeys_holds_ctrl_alt_shift_and_win_around_a_key), so Alt+Ctrl+Q is Ctrl+Alt+Q.
    assert_eq!(parse_sendkeys(&["alt+ctrl+q"]), parse_sendkeys(&["ctrl+alt+q"]));
  }
  // Beyond the plan: every letter has its own codes, which the hook leaves to the letter chords, as it does F12.
  #[test] fn sent_letters_and_f12_are_left_to_the_letter_chords() {
    use crate::keyid::{identify, KeyId};
    let scans = [0x1E, 0x30, 0x2E, 0x20, 0x12, 0x21, 0x22, 0x23, 0x17, 0x24, 0x25, 0x26, 0x32, 0x31, 0x18, 0x19, 0x10, 0x13, 0x1F, 0x14, 0x16, 0x2F, 0x11, 0x2D, 0x15, 0x2C];
    for (vk, (c, scan)) in (0x41..).zip(('a'..='z').zip(scans)) {
      let codes = SendKey::Letter(c).codes(true); assert_eq!(codes, KeyCodes { vk, scan, extended: false }, "{c}");
      assert_eq!(identify(codes.vk.into(), codes.scan.into(), 0), None, "{c}");
      assert_eq!(parse_sendkeys(&[c.to_string().as_str()]), Ok(vec![KeyStep::Press { key: SendKey::Letter(c), mods: 0 }]), "{c}");
    }
    let f12 = SendKey::F(12).codes(true); assert_eq!(identify(f12.vk.into(), f12.scan.into(), 0), None);
    assert_eq!(crate::decider::letter_key(SendKey::Letter('g').codes(true).vk.into()), Some(KeyId::KpMul));
    for bad in ["Q", "qq", "ctrl+alt+Q", "f11", "f1"] { assert!(parse_sendkeys(&[bad]).is_err(), "{bad}"); }
  }
  // Every `test` command is a test hook under its own name (it runs only in a test run), and no other command is.
  #[test] fn every_test_command_and_only_those_is_a_test_hook() {
    let tests: [&[&str]; 7] = [
      &["test", "tone", "--hz", "440", "--seconds", "1"],
      &["test", "listen", "--capture", "CABLE Output", "--hz", "440", "--seconds", "1"],
      &["test", "gaps", "--loopback", "Scream", "--hz", "440", "--seconds", "1"],
      &["test", "witness", "--seconds", "1"],
      &["test", "sendkeys", "a"],
      &["test", "muted-capture", "--seconds", "1"],
      &["test", "freeze", "--exe", "MiniDJ.exe", "--ms", "100"],
    ];
    for args in tests { assert_eq!(parse(args).map(|c| c.test_hook()), Ok(Some(args[1])), "{args:?}"); }
    let others: [&[&str]; 16] = [
      &["version"], &["keys"], &["corner-hud"], &["audio", "devices"], &["audio", "sessions"], &["audio", "cable", "off"],
      &["audio", "route", "set", "--pid", "4"], &["audio", "defaults", "snapshot", "--file", "f"], &["audio", "defaults", "restore", "--file", "f"],
      &["audio", "defaults", "avoid-cable"], &["audio", "default-set", "--match", "Scream"], &["guard", "watch", "--parent", "7", "--beat-file", "b"],
      &["guard", "watch", "--parent", "7", "--beat-file", "b", "--foreground"], &["guard", "check", "--app-exe", "MiniDJ.exe"],
      &["tunnel", "run", "--parent", "7", "--program", "c.exe", "--", "tunnel"], &["audio", "cable", "status", "--notify"],
    ];
    for args in others { assert_eq!(parse(args).map(|c| c.test_hook()), Ok(None), "{args:?}"); }
  }
}
