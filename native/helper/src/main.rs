#![cfg_attr(windows, windows_subsystem = "windows")]
// The portable modules are consumed by the Windows implementations added in later tasks.
#![allow(dead_code)]

mod cli;
mod decider;
mod dsp;
mod keyid;
mod watch;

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
        Ok(_) if cfg!(not(windows)) => {
            print_error("windows-only");
            exit(2);
        }
        Ok(_) => {
            print_error("not implemented");
            exit(1);
        }
    }
}
