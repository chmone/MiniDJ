#![cfg_attr(windows, windows_subsystem = "windows")]
// Off Windows only `version` runs, so most of the portable code is unused there.
#![cfg_attr(not(windows), allow(dead_code))]

mod cli;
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
        Ok(cmd) => exit(run_platform(&cmd)),
    }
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
