#![cfg_attr(windows, windows_subsystem = "windows")]
// The portable modules are consumed by the Windows implementations added in later tasks.
#![allow(dead_code)]

mod cli;
mod decider;
mod dsp;
mod fallback;
mod keyid;
mod steps;
mod watch;
#[cfg(windows)]
mod win;

use std::process::exit;

fn print_error(message: &str) {
    println!("{}", serde_json::json!({ "error": message }));
}

fn main() {
    let owned: Vec<String> = std::env::args().skip(1).collect();
    let args: Vec<&str> = owned.iter().map(String::as_str).collect();
    match cli::parse(&args) {
        Err(message) => {
            print_error(&message);
            exit(1);
        }
        Ok(cli::Command::Version) => println!(r#"{{"version":"0.1.0"}}"#),
        Ok(cmd) => exit(run_platform(&cmd)),
    }
}

#[cfg(not(windows))]
fn run_platform(_cmd: &cli::Command) -> i32 {
    print_error("windows-only");
    2
}

/// Runs a command on Windows, prints its JSON and returns the exit code.
#[cfg(windows)]
fn run_platform(cmd: &cli::Command) -> i32 {
    use std::io::Write;
    match win::run(cmd) {
        Ok(value) => {
            println!("{value}");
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
