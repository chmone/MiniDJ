//! Hand-rolled command-line parser.

use std::collections::{HashMap, HashSet};

pub const DEFAULT_MATCH: &str = "VB-Audio Virtual Cable";
const DEFAULT_TIMEOUT_MS: u64 = 3000;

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
    Keys,
    Tone { hz: f32, seconds: f32 },
    Listen { source: Source, hz: f32, seconds: f32 },
    Witness { seconds: f32 },
    SendKeys { tokens: Vec<String> },
    MutedCapture { seconds: f32 },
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

    fn seconds(&self) -> Result<f32, String> {
        let s: f32 = self.number("--seconds")?;
        if s.is_finite() && s >= 0.0 { Ok(s) } else { Err("--seconds: out of range".into()) }
    }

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
        "audio" => parse_audio(rest),
        "guard" => parse_guard(rest),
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

fn parse_test(args: &[&str]) -> Result<Command, String> {
    let (&sub, rest) = args.split_first().ok_or("test: missing subcommand")?;
    match sub {
        "tone" => {
            let o = Opts::new(rest, &["--hz", "--seconds"], &[])?;
            Ok(Command::Tone { hz: o.number("--hz")?, seconds: o.seconds()? })
        }
        "listen" => {
            let o = Opts::new(rest, &["--capture", "--loopback", "--hz", "--seconds"], &[])?;
            let source = match (o.text("--capture"), o.text("--loopback")) {
                (Some(_), Some(_)) => return Err("test listen: give --capture or --loopback, not both".into()),
                (Some(c), None) => Source::Capture(c),
                (None, Some(l)) => Source::Loopback(l),
                (None, None) => return Err("test listen: --capture or --loopback is required".into()),
            };
            Ok(Command::Listen { source, hz: o.number("--hz")?, seconds: o.seconds()? })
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
            Ok(Command::SendKeys { tokens: rest.iter().map(|s| s.to_string()).collect() })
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
    assert!(parse(&["audio", "route", "set"]).is_err()); assert!(parse(&["audio", "route", "set", "--pid", "x"]).is_err()); assert!(parse(&["nope"]).is_err()); assert!(parse(&[]).is_err());
  }
}
