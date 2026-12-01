#![cfg_attr(windows, windows_subsystem = "windows")]
// Off Windows only `version` runs, so most of the portable code is unused there.
#![cfg_attr(not(windows), allow(dead_code))]

mod cli;
mod cmdline;
mod decider;
mod dsp;
mod fallback;
mod keyid;
mod steps;
mod testhooks;
mod watch;
#[cfg(windows)]
mod win;

use std::process::exit;

fn print_error(message: &str) {
    println!("{}", serde_json::json!({ "error": message }));
}

fn version_json() -> serde_json::Value { serde_json::json!({ "version": env!("CARGO_PKG_VERSION") }) }

fn main() {
    let owned: Vec<String> = std::env::args().skip(1).collect();
    let args: Vec<&str> = owned.iter().map(String::as_str).collect();
    match cli::parse(&args) {
        Err(message) => {
            print_error(&message);
            exit(1);
        }
        Ok(cli::Command::Version) => println!("{}", version_json()),
        Ok(cmd) => {
            if let Some(message) = refusal(&cmd, std::env::var("MINIDJ_TEST").ok().as_deref()) {
                print_error(&message);
                exit(1);
            }
            exit(run_platform(&cmd))
        }
    }
}

/// Why `cmd` must not run, if it must not, on every platform and before anything is touched: every
/// `test` command (`test tone`, `test listen`, … `test freeze`) runs only in a test run (`test` is
/// MINIDJ_TEST). Every other command runs whatever MINIDJ_TEST says.
fn refusal(cmd: &cli::Command, test: Option<&str>) -> Option<String> {
    cmd.test_hook().and_then(|name| testhooks::test_refusal(name, test))
}

#[cfg(not(windows))]
fn run_platform(_cmd: &cli::Command) -> i32 {
    print_error("windows-only");
    2
}

/// Runs a command on Windows, prints its JSON and returns the exit code.
/// A command that printed its own output returns `null`, and nothing more is printed.
#[cfg(windows)]
fn run_platform(cmd: &cli::Command) -> i32 {
    use std::io::Write;
    match win::run(cmd) {
        Ok(value) => {
            if !value.is_null() {
                println!("{value}");
            }
            let _ = std::io::stdout().flush();
            win::after_output(cmd);
            0
        }
        Err(win::HelperError::CableMissing(value)) => {
            println!("{value}");
            3
        }
        Err(win::HelperError::AccessDenied(message)) => {
            print_error(&message);
            5
        }
        Err(win::HelperError::Other(message)) => {
            print_error(&message);
            1
        }
    }
}

#[cfg(test)] mod tests { use super::*;
  #[test] fn every_test_command_is_refused_outside_a_test_run_and_nothing_else_is() {
    let tests: [&[&str]; 7] = [
      &["test", "tone", "--hz", "440", "--seconds", "1"],
      &["test", "listen", "--loopback", "Scream", "--hz", "440", "--seconds", "1"],
      &["test", "gaps", "--capture", "CABLE Output", "--hz", "440", "--seconds", "1"],
      &["test", "witness", "--seconds", "30"],
      &["test", "sendkeys", "ctrl+alt+q"],
      &["test", "muted-capture", "--seconds", "2"],
      &["test", "freeze", "--exe", "MiniDJ.exe", "--ms", "100"],
    ];
    for args in tests {
      let cmd = cli::parse(args).expect("parses");
      for v in [None, Some("0"), Some(""), Some("true")] {
        assert_eq!(refusal(&cmd, v), Some(format!("test {} runs only in a test run (MINIDJ_TEST=1)", args[1])), "{args:?} {v:?}");
      }
      assert_eq!(refusal(&cmd, Some("1")), None, "{args:?}");
    }
    // test freeze's message is the one it always gave.
    assert_eq!(refusal(&cli::Command::Freeze { exe: "MiniDJ.exe".into(), ms: 100 }, None).as_deref(), Some(testhooks::FREEZE_REFUSED));
    // MiniDJ's own commands run whatever MINIDJ_TEST says.
    for other in [cli::Command::Version, cli::Command::Devices, cli::Command::Sessions, cli::Command::Keys, cli::Command::CornerHud] {
      for v in [None, Some("1")] { assert_eq!(refusal(&other, v), None, "{other:?} {v:?}"); }
    }
    for args in [&["audio", "cable", "off"][..], &["guard", "watch", "--parent", "7", "--beat-file", "b"], &["guard", "check", "--app-exe", "MiniDJ.exe"], &["tunnel", "run", "--parent", "7", "--program", "c.exe", "--"]] {
      assert_eq!(refusal(&cli::parse(args).expect("parses"), None), None, "{args:?}");
    }
  }
}
