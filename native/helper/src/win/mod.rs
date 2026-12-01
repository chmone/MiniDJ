//! Windows implementations of the helper's commands.

mod cable;
mod cornerhud;
mod defaults;
mod endpoints;
mod freeze;
mod guard;
mod hook;
mod listen;
mod muted;
mod policy;
mod route;
mod sendkeys;
mod sessions;
mod stream;
mod tone;
mod tunnel;
mod witness;

use crate::cli::{CableOp, Command};
use serde_json::Value;
use std::io::Write;
use windows::core::HSTRING;
use windows::Win32::Foundation::E_ACCESSDENIED;
use windows::Win32::System::Com::{CoInitializeEx, COINIT_MULTITHREADED};
use windows::Win32::UI::WindowsAndMessaging::{MessageBoxW, MB_ICONINFORMATION, MB_OK, MB_SETFOREGROUND};

/// How a command failed, which decides the exit code.
pub enum HelperError {
    /// Windows refused for lack of rights (exit 5).
    AccessDenied(String),
    /// `cable status` found no cable (exit 3); the value is still printed.
    CableMissing(Value),
    /// Anything else (exit 1).
    Other(String),
}

pub type Result<T> = std::result::Result<T, HelperError>;

impl From<windows::core::Error> for HelperError {
    fn from(e: windows::core::Error) -> Self {
        let text = format!("{} (0x{:08X})", e.message(), e.code().0 as u32);
        if e.code() == E_ACCESSDENIED { HelperError::AccessDenied(text) } else { HelperError::Other(text) }
    }
}

/// Adds the name of the failing call to a Windows error.
trait Context<T> {
    fn context(self, what: &str) -> Result<T>;
}

impl<T> Context<T> for windows::core::Result<T> {
    fn context(self, what: &str) -> Result<T> {
        self.map_err(|e| match HelperError::from(e) {
            HelperError::AccessDenied(m) => HelperError::AccessDenied(format!("{what}: {m}")),
            HelperError::Other(m) => HelperError::Other(format!("{what}: {m}")),
            other => other,
        })
    }
}

/// Runs one command and returns the JSON to print.
pub fn run(cmd: &Command) -> Result<Value> {
    // A test command (a test hook) asks again, before anything is touched: `main` has refused it already outside a
    // test run (MINIDJ_TEST=1).
    if let Some(message) = crate::refusal(cmd, std::env::var("MINIDJ_TEST").ok().as_deref()) {
        return Err(HelperError::Other(message));
    }
    // SAFETY: called once, on the main thread, before any other COM call.
    unsafe { CoInitializeEx(None, COINIT_MULTITHREADED) }.ok().context("CoInitializeEx")?;
    match cmd {
        Command::Devices => endpoints::devices_json(),
        Command::Cable { op, matcher, .. } => {
            if *op == CableOp::Off {
                stall_before_cable_off();
            }
            cable::run(*op, matcher)
        }
        Command::Sessions => sessions::sessions_json(),
        Command::Route { set, target, matcher } => route::run(*set, target, matcher),
        Command::DefaultsSnapshot { file } => defaults::snapshot(file),
        Command::DefaultsRestore { file } => defaults::restore(file),
        Command::DefaultsAvoidCable { matcher } => defaults::avoid_cable(matcher),
        Command::DefaultSet { matcher } => defaults::default_set(matcher),
        Command::GuardWatch { foreground: false, .. } => guard::launch(),
        Command::GuardWatch { parent, beat_file, timeout_ms, matcher, foreground: true } => {
            guard::watch(*parent, beat_file, *timeout_ms, matcher)
        }
        Command::GuardCheck { app_exe, matcher } => guard::check(app_exe, matcher),
        Command::TunnelRun { parent, program, args } => tunnel::run(*parent, program, args).map(|never| match never {}),
        Command::Keys => hook::run().map(|never| match never {}),
        Command::CornerHud => cornerhud::run(),
        Command::Tone { hz, seconds } => tone::run(*hz, *seconds),
        Command::Listen { source, hz, seconds } => listen::run(source, *hz, *seconds),
        Command::Gaps { source, hz, seconds, window_ms } => listen::gaps(source, *hz, *seconds, *window_ms),
        Command::Witness { seconds } => witness::run(*seconds),
        Command::SendKeys { steps } => sendkeys::run(steps),
        Command::MutedCapture { seconds } => muted::run(*seconds),
        Command::Freeze { exe, ms } => freeze::run(exe, *ms),
        Command::Version => Ok(crate::version_json()),
    }
}

/// The test hook of `audio cable off` (see `testhooks::stall_ms`): in a test run with
/// MINIDJ_TEST_STALL_CABLE_OFF_MS set, it waits that long first, printing nothing, as a helper stuck
/// in Windows' sound service would. MINIDJ_TEST_STALL_LOG, when set, names a file that gets
/// `start <pid>` before the wait and `end <pid>` after it, so a test can tell a switch-off ended
/// during its wait from one that waited it out.
fn stall_before_cable_off() {
    let var = |name: &str| std::env::var(name).ok();
    let stall = crate::testhooks::stall_ms(var("MINIDJ_TEST").as_deref(), var("MINIDJ_TEST_STALL_CABLE_OFF_MS").as_deref());
    let Some(ms) = stall else { return };
    let log = std::env::var_os("MINIDJ_TEST_STALL_LOG");
    let note = |what: &str| {
        let Some(path) = &log else { return };
        if let Ok(mut f) = std::fs::OpenOptions::new().create(true).append(true).open(path) {
            let _ = writeln!(f, "{what} {}", std::process::id());
        }
    };
    note("start");
    std::thread::sleep(std::time::Duration::from_millis(ms));
    note("end");
}

/// Work done after a successful command's JSON has been printed.
pub fn after_output(cmd: &Command) {
    if let Command::Cable { op: CableOp::Off, notify: true, .. } = cmd {
        let text = HSTRING::from("Normal sound restored.");
        let caption = HSTRING::from("MiniDJ");
        // SAFETY: both strings outlive the call; no owner window.
        unsafe { MessageBoxW(None, &text, &caption, MB_OK | MB_ICONINFORMATION | MB_SETFOREGROUND) };
    }
}
