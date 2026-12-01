//! `tunnel run`: the tunnel program (cloudflared) in a Windows job of its own (R-s7's fallback).
//!
//! The job ends every process in it as soon as its last handle closes (JOB_OBJECT_LIMIT_KILL_ON_JOB_CLOSE), and the
//! only handle is this helper's. So when MiniDJ, this helper's parent, ends, however it ends, this helper ends at
//! once and Windows ends the program; and when this helper itself is ended, however it is ended, the same. The
//! program starts suspended and goes into the job before it runs at all, and may not break away from it. Its process
//! id is printed first (MiniDJ keeps it in tunnel.pid, the second line of defence); its output goes to this helper's
//! own standard output and error, untouched; it gets this helper's environment as it is. This helper ends with the
//! program's exit code. Nothing here shows a window.

use super::{Context, HelperError, Result};
use crate::cmdline::command_line;
use serde_json::json;
use std::convert::Infallible;
use std::io::Write;
use std::os::windows::ffi::OsStrExt;
use windows::core::{HRESULT, PCWSTR, PWSTR};
use windows::Win32::Foundation::{CloseHandle, SetHandleInformation, ERROR_FILE_NOT_FOUND, ERROR_PATH_NOT_FOUND, HANDLE, HANDLE_FLAG_INHERIT, WAIT_OBJECT_0, WAIT_TIMEOUT};
use windows::Win32::System::Console::{GetStdHandle, STD_ERROR_HANDLE, STD_HANDLE, STD_INPUT_HANDLE, STD_OUTPUT_HANDLE};
use windows::Win32::System::JobObjects::{
    AssignProcessToJobObject, CreateJobObjectW, JobObjectExtendedLimitInformation, SetInformationJobObject, JOBOBJECT_EXTENDED_LIMIT_INFORMATION, JOB_OBJECT_LIMIT_KILL_ON_JOB_CLOSE,
};
use windows::Win32::System::Threading::{
    CreateProcessW, GetExitCodeProcess, OpenProcess, ResumeThread, TerminateProcess, WaitForMultipleObjects, WaitForSingleObject, CREATE_NO_WINDOW, CREATE_SUSPENDED, INFINITE,
    PROCESS_INFORMATION, PROCESS_SYNCHRONIZE, STARTF_USESTDHANDLES, STARTUPINFOW,
};

/// A handle closed when dropped.
struct Owned(HANDLE);

impl Drop for Owned {
    fn drop(&mut self) {
        // SAFETY: each handle is owned here alone and closed once.
        let _ = unsafe { CloseHandle(self.0) };
    }
}

fn wide(text: &str) -> Vec<u16> { std::ffi::OsStr::new(text).encode_wide().chain(std::iter::once(0)).collect() }

/// Runs `program` with `args` in a job of its own until it ends (this helper then ends with its exit code) or MiniDJ,
/// the process `parent`, ends (this helper then ends at once, and with it the job and the program).
pub fn run(parent: u32, program: &str, args: &[String]) -> Result<Infallible> {
    // MiniDJ, opened before anything starts, so that a process id used again later cannot pass for it.
    // SAFETY: plain call; the handle is closed on drop.
    let parent = Owned(unsafe { OpenProcess(PROCESS_SYNCHRONIZE, false, parent) }.context("OpenProcess (MiniDJ)")?);
    // SAFETY: the handle is open.
    if unsafe { WaitForSingleObject(parent.0, 0) } != WAIT_TIMEOUT {
        return Err(HelperError::Other("MiniDJ has already ended".into()));
    }
    let job = job_that_ends_its_processes()?;
    let (process, thread, pid) = start_suspended_in(&job, program, args);
    // Its process id first: it cannot print anything before it is resumed.
    println!("{}", json!({ "pid": pid }));
    let _ = std::io::stdout().flush();
    // SAFETY: the thread handle is open; the program starts running only now, already in the job.
    if unsafe { ResumeThread(thread.0) } == u32::MAX {
        // SAFETY: the process handle is open.
        let _ = unsafe { TerminateProcess(process.0, 1) };
        return Err(HelperError::Other("ResumeThread failed".into()));
    }
    drop(thread);
    // SAFETY: both handles are open.
    let ended = unsafe { WaitForMultipleObjects(&[parent.0, process.0], false, INFINITE) };
    if ended.0 != WAIT_OBJECT_0.0 + 1 {
        // MiniDJ has ended (or the wait itself failed, so nothing could watch MiniDJ any more): the program is ended
        // here, and this helper ends too, closing the job, which would end the program anyway.
        // SAFETY: the process handle is open.
        let _ = unsafe { TerminateProcess(process.0, 1) };
        std::process::exit(if ended == WAIT_OBJECT_0 { 0 } else { 1 });
    }
    let mut code = 1u32;
    // SAFETY: the process handle is open and `code` is a place to write to.
    let _ = unsafe { GetExitCodeProcess(process.0, &mut code) };
    std::process::exit(code as i32)
}

/// A job whose processes all end when its last handle closes, and none of which may break away from it. Its handle
/// is not inheritable, so this helper holds the only one.
fn job_that_ends_its_processes() -> Result<Owned> {
    // SAFETY: plain call, no security attributes (so not inheritable) and no name; closed on drop.
    let job = Owned(unsafe { CreateJobObjectW(None, PCWSTR::null()) }.context("CreateJobObjectW")?);
    let mut limits = JOBOBJECT_EXTENDED_LIMIT_INFORMATION::default();
    limits.BasicLimitInformation.LimitFlags = JOB_OBJECT_LIMIT_KILL_ON_JOB_CLOSE;
    // SAFETY: the pointer and the size describe `limits`, which outlives the call.
    unsafe { SetInformationJobObject(job.0, JobObjectExtendedLimitInformation, std::ptr::addr_of!(limits).cast(), std::mem::size_of::<JOBOBJECT_EXTENDED_LIMIT_INFORMATION>() as u32) }
        .context("SetInformationJobObject")?;
    Ok(job)
}

/// One of this helper's standard handles, made inheritable so that the program writes to it (or reads from it); a
/// null handle when this helper has none.
fn passed_on(which: STD_HANDLE) -> HANDLE {
    // SAFETY: plain calls on this process's own standard handle.
    match unsafe { GetStdHandle(which) } {
        Ok(handle) if !handle.is_invalid() => {
            let _ = unsafe { SetHandleInformation(handle, HANDLE_FLAG_INHERIT.0, HANDLE_FLAG_INHERIT) };
            handle
        }
        _ => HANDLE::default(),
    }
}

/// Starts `program` suspended and puts it in `job`: it runs nothing until it is resumed, and never outside the job.
/// When it cannot be started, the reason is printed as a line of its own (with whether the program is missing, so
/// MiniDJ can tell a missing program from a blocked one) and this helper ends.
fn start_suspended_in(job: &Owned, program: &str, args: &[String]) -> (Owned, Owned, u32) {
    let app = wide(program);
    let mut line = wide(&command_line(program, args));
    let startup = STARTUPINFOW {
        cb: std::mem::size_of::<STARTUPINFOW>() as u32,
        dwFlags: STARTF_USESTDHANDLES,
        hStdInput: passed_on(STD_INPUT_HANDLE),
        hStdOutput: passed_on(STD_OUTPUT_HANDLE),
        hStdError: passed_on(STD_ERROR_HANDLE),
        ..Default::default()
    };
    let mut info = PROCESS_INFORMATION::default();
    // SAFETY: `app` and `line` are NUL-terminated and outlive the call, and CreateProcessW may write into `line`,
    // which is mutable. The only inheritable handles are the standard ones above (this helper opens nothing else
    // inheritable). No environment is passed, so the program gets this helper's own.
    let started = unsafe {
        CreateProcessW(PCWSTR(app.as_ptr()), Some(PWSTR(line.as_mut_ptr())), None, None, true, CREATE_SUSPENDED | CREATE_NO_WINDOW, None, PCWSTR::null(), &startup, &mut info)
    };
    if let Err(e) = started {
        let missing = e.code() == HRESULT::from_win32(ERROR_FILE_NOT_FOUND.0) || e.code() == HRESULT::from_win32(ERROR_PATH_NOT_FOUND.0);
        println!("{}", json!({ "error": format!("CreateProcessW: {} (0x{:08X})", e.message(), e.code().0 as u32), "missing": missing }));
        let _ = std::io::stdout().flush();
        std::process::exit(1);
    }
    let process = Owned(info.hProcess);
    let thread = Owned(info.hThread);
    // SAFETY: both handles are open.
    if let Err(e) = unsafe { AssignProcessToJobObject(job.0, process.0) } {
        // Never run outside the job: it is ended before it has run at all.
        // SAFETY: the process handle is open.
        let _ = unsafe { TerminateProcess(process.0, 1) };
        println!("{}", json!({ "error": format!("AssignProcessToJobObject: {} (0x{:08X})", e.message(), e.code().0 as u32), "missing": false }));
        let _ = std::io::stdout().flush();
        std::process::exit(1);
    }
    (process, thread, info.dwProcessId)
}
