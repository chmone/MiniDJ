//! `guard watch` and `guard check`: switching the cable off when MiniDJ is gone or frozen.
//! Nothing here may show a window: the guard runs unattended.

use super::{cable, Context, HelperError, Result};
use crate::cli::CableOp;
use crate::watch::{Beat, Fire, Watch};
use serde_json::{json, Value};
use std::io::Write;
use std::os::windows::ffi::OsStrExt;
use std::time::Duration;
use windows::core::{PCWSTR, PWSTR};
use windows::Win32::Foundation::{CloseHandle, HANDLE, WAIT_TIMEOUT};
use windows::Win32::System::Diagnostics::ToolHelp::{CreateToolhelp32Snapshot, Process32FirstW, Process32NextW, PROCESSENTRY32W, TH32CS_SNAPPROCESS};
use windows::Win32::System::Environment::GetCommandLineW;
use windows::Win32::System::Threading::{
    CreateProcessW, OpenProcess, WaitForSingleObject, CREATE_BREAKAWAY_FROM_JOB, CREATE_NEW_PROCESS_GROUP, DETACHED_PROCESS,
    PROCESS_CREATION_FLAGS, PROCESS_INFORMATION, PROCESS_SYNCHRONIZE, STARTUPINFOW,
};
use windows::Win32::System::WindowsProgramming::QueryUnbiasedInterruptTime;

const POLL: Duration = Duration::from_millis(250);
const RETRY: Duration = Duration::from_secs(1);
const RETRIES: u32 = 10;

/// Starts a detached copy of this program with the same arguments plus `--foreground`.
pub fn launch() -> Result<Value> {
    let exe = std::env::current_exe().map_err(|e| HelperError::Other(format!("current_exe: {e}")))?;
    let exe: Vec<u16> = exe.as_os_str().encode_wide().chain(std::iter::once(0)).collect();
    // SAFETY: GetCommandLineW returns this process's command line, valid for its whole life.
    let mut line: Vec<u16> = unsafe { GetCommandLineW().as_wide().to_vec() };
    line.extend(" --foreground".encode_utf16());
    line.push(0);
    let base = DETACHED_PROCESS | CREATE_NEW_PROCESS_GROUP;
    let info = spawn(&exe, &mut line, base | CREATE_BREAKAWAY_FROM_JOB)
        .or_else(|_| spawn(&exe, &mut line, base))
        .context("CreateProcessW")?;
    // SAFETY: both handles were just returned by CreateProcessW and are closed once.
    unsafe {
        let _ = CloseHandle(info.hThread);
        let _ = CloseHandle(info.hProcess);
    }
    Ok(json!({ "started": true, "pid": info.dwProcessId }))
}

fn spawn(exe: &[u16], line: &mut [u16], flags: PROCESS_CREATION_FLAGS) -> windows::core::Result<PROCESS_INFORMATION> {
    let startup = STARTUPINFOW { cb: std::mem::size_of::<STARTUPINFOW>() as u32, ..Default::default() };
    let mut info = PROCESS_INFORMATION::default();
    // SAFETY: `exe` and `line` are NUL-terminated and outlive the call; CreateProcessW may write
    // into `line`, which is mutable. No handles are inherited and no standard handles are passed.
    unsafe {
        CreateProcessW(
            PCWSTR(exe.as_ptr()),
            Some(PWSTR(line.as_mut_ptr())),
            None,
            None,
            false,
            flags,
            None,
            PCWSTR::null(),
            &startup,
            &mut info,
        )?;
    }
    Ok(info)
}

/// The parent process, opened once so that a reused process id cannot pass for it.
struct Parent(Option<HANDLE>);

impl Parent {
    fn open(pid: u32) -> Parent {
        // SAFETY: plain call; a failure means the parent counts as gone.
        Parent(unsafe { OpenProcess(PROCESS_SYNCHRONIZE, false, pid) }.ok())
    }

    fn alive(&self) -> bool {
        // SAFETY: the handle stays open until drop. Only "still running" counts as alive.
        self.0.is_some_and(|h| unsafe { WaitForSingleObject(h, 0) } == WAIT_TIMEOUT)
    }
}

impl Drop for Parent {
    fn drop(&mut self) {
        if let Some(h) = self.0 {
            // SAFETY: closed once, here.
            let _ = unsafe { CloseHandle(h) };
        }
    }
}

fn append_log(beat_file: &str, line: &str) {
    let path = format!("{beat_file}.log");
    if let Ok(mut f) = std::fs::OpenOptions::new().create(true).append(true).open(path) {
        let _ = writeln!(f, "{line}");
    }
}

/// Switching the cable off; a missing cable counts as off.
fn cable_off(matcher: &str) -> std::result::Result<(), String> {
    match cable::run(CableOp::Off, matcher) {
        Ok(_) | Err(HelperError::CableMissing(_)) => Ok(()),
        Err(HelperError::AccessDenied(m)) | Err(HelperError::Other(m)) => Err(m),
    }
}

/// Milliseconds the machine has been awake: Windows' unbiased interrupt time, which stops while the
/// machine sleeps or hibernates.
fn awake_ms() -> u64 {
    let mut t = 0u64;
    // SAFETY: plain call that writes one u64 through a valid pointer; it fails only for a null one.
    let _ = unsafe { QueryUnbiasedInterruptTime(&mut t) };
    // In units of 100 ns.
    t / 10_000
}

/// Watches the beat file and the parent until MiniDJ stops, dies or freezes. The timeout counts awake
/// time only: a machine that slept through no beats is not a frozen MiniDJ.
pub fn watch(parent: u32, beat_file: &str, timeout_ms: u64, matcher: &str) -> Result<Value> {
    let start = awake_ms();
    let parent = Parent::open(parent);
    let mut watch = Watch::new(0, timeout_ms);
    let fire = loop {
        let now = awake_ms().saturating_sub(start);
        // An unreadable beat file is stale: it is simply not fed to `Watch`, so it cannot count as a change.
        if let Ok(text) = std::fs::read_to_string(beat_file) {
            if watch.beat(text.trim(), now) == Beat::Stop {
                return Ok(json!({ "stopped": true }));
            }
        }
        let fired = if parent.alive() { watch.tick(now) } else { watch.parent_gone() };
        if let Some(fire) = fired {
            break fire;
        }
        std::thread::sleep(POLL);
    };
    let reason = match fire { Fire::Heartbeat => "heartbeat", Fire::Parent => "parent" };
    let mut attempt = 0;
    loop {
        match cable_off(matcher) {
            Ok(()) => {
                append_log(beat_file, &format!(r#"{{"event":"cable-off","reason":"{reason}"}}"#));
                return Ok(json!({ "event": "cable-off", "reason": reason }));
            }
            Err(message) => {
                let error = Value::String(message.clone());
                append_log(beat_file, &format!(r#"{{"event":"cable-off-failed","error":{error}}}"#));
                if attempt == RETRIES {
                    return Err(HelperError::Other(message));
                }
                attempt += 1;
                std::thread::sleep(RETRY);
            }
        }
    }
}

/// Whether a process with this executable name (ignoring case) is running.
fn running(exe: &str) -> Result<bool> {
    let wanted = exe.to_lowercase();
    // SAFETY: the snapshot handle is closed below; the entry is sized as the calls require.
    unsafe {
        let snap = CreateToolhelp32Snapshot(TH32CS_SNAPPROCESS, 0).context("CreateToolhelp32Snapshot")?;
        let mut entry = PROCESSENTRY32W { dwSize: std::mem::size_of::<PROCESSENTRY32W>() as u32, ..Default::default() };
        let mut found = false;
        let mut more = Process32FirstW(snap, &mut entry).is_ok();
        while more {
            let len = entry.szExeFile.iter().position(|&c| c == 0).unwrap_or(entry.szExeFile.len());
            if String::from_utf16_lossy(&entry.szExeFile[..len]).to_lowercase() == wanted {
                found = true;
                break;
            }
            more = Process32NextW(snap, &mut entry).is_ok();
        }
        let _ = CloseHandle(snap);
        Ok(found)
    }
}

/// Switches the cable off when MiniDJ is not running (for start-up and log-on checks).
pub fn check(app_exe: &str, matcher: &str) -> Result<Value> {
    // A process list that cannot be read counts as "not running": leaving the cable on is worse.
    if running(app_exe).unwrap_or(false) {
        return Ok(json!({ "appRunning": true, "cable": "unchanged" }));
    }
    match cable::run(CableOp::Off, matcher) {
        Ok(_) | Err(HelperError::CableMissing(_)) => {}
        Err(e) => return Err(e),
    }
    Ok(json!({ "appRunning": false, "cable": "off" }))
}

#[cfg(test)] mod tests { use super::*;
  #[test] fn the_awake_clock_counts_milliseconds() { let t0 = awake_ms(); std::thread::sleep(std::time::Duration::from_millis(300)); let dt = awake_ms() - t0; assert!((250..=600).contains(&dt), "{dt}"); }
}
