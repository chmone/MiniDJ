//! `tunnel run`: the tunnel program (cloudflared) in a Windows job of its own (R-s7's fallback).
//!
//! The job ends every process in it as soon as its last handle closes (JOB_OBJECT_LIMIT_KILL_ON_JOB_CLOSE), and the
//! only handle is this helper's. So when MiniDJ, this helper's parent, ends, however it ends, this helper ends at
//! once and Windows ends the program; and when this helper itself is ended, however it is ended, the same. The
//! program is created inside the job (PROC_THREAD_ATTRIBUTE_JOB_LIST, Windows 10 and later), so it never exists
//! outside it, not even for a moment, and it may not break away from it. It is created suspended, so that its process
//! id is printed first (MiniDJ keeps it in tunnel.pid, the second line of defence); its output goes to this helper's
//! own standard output and error, untouched; it gets this helper's environment as it is. This helper ends with the
//! program's exit code. Nothing here shows a window.

use super::{Context, HelperError, Result};
use crate::cmdline::command_line;
use serde_json::json;
use std::convert::Infallible;
use std::io::Write;
use std::marker::PhantomData;
use std::os::windows::ffi::OsStrExt;
use windows::core::{BOOL, HRESULT, PCWSTR, PWSTR};
use windows::Win32::Foundation::{CloseHandle, SetHandleInformation, ERROR_FILE_NOT_FOUND, ERROR_PATH_NOT_FOUND, HANDLE, HANDLE_FLAG_INHERIT, WAIT_OBJECT_0, WAIT_TIMEOUT};
use windows::Win32::System::Console::{GetStdHandle, STD_ERROR_HANDLE, STD_HANDLE, STD_INPUT_HANDLE, STD_OUTPUT_HANDLE};
use windows::Win32::System::JobObjects::{
    CreateJobObjectW, IsProcessInJob, JobObjectExtendedLimitInformation, SetInformationJobObject, JOBOBJECT_EXTENDED_LIMIT_INFORMATION, JOB_OBJECT_LIMIT_KILL_ON_JOB_CLOSE,
};
use windows::Win32::System::Threading::{
    CreateProcessW, DeleteProcThreadAttributeList, GetExitCodeProcess, InitializeProcThreadAttributeList, OpenProcess, ResumeThread, TerminateProcess, UpdateProcThreadAttribute,
    WaitForMultipleObjects, WaitForSingleObject, CREATE_NO_WINDOW, CREATE_SUSPENDED, EXTENDED_STARTUPINFO_PRESENT, INFINITE, LPPROC_THREAD_ATTRIBUTE_LIST, PROCESS_INFORMATION,
    PROCESS_SYNCHRONIZE, PROC_THREAD_ATTRIBUTE_JOB_LIST, STARTF_USESTDHANDLES, STARTUPINFOEXW, STARTUPINFOW,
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

/// Why the program was not started: the call that failed and Windows' own message (no paths), and whether the
/// program is missing, so that MiniDJ can tell a missing program from a blocked one.
#[derive(Debug)]
struct Refusal {
    error: String,
    missing: bool,
}

fn refusal(call: &str, e: &windows::core::Error, missing: bool) -> Refusal {
    Refusal { error: format!("{call}: {} (0x{:08X})", e.message(), e.code().0 as u32), missing }
}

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
    let (process, thread, pid) = match start_suspended_in(&job, program, args) {
        Ok(started) => started,
        Err(refused) => {
            // Why, as a line of its own; nothing was left running.
            println!("{}", json!({ "error": refused.error, "missing": refused.missing }));
            let _ = std::io::stdout().flush();
            std::process::exit(1);
        }
    };
    // Its process id first: it cannot print anything before it is resumed.
    println!("{}", json!({ "pid": pid }));
    let _ = std::io::stdout().flush();
    // SAFETY: the thread handle is open; the program starts running only now, inside the job since it was made.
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

/// A process attribute list that makes a new process inside `jobs` (PROC_THREAD_ATTRIBUTE_JOB_LIST, Windows 10 and
/// later), deleted when dropped. Windows keeps a pointer to `jobs`, so they outlive it.
struct JobList<'a> {
    list: LPPROC_THREAD_ATTRIBUTE_LIST,
    /// The list's memory, in pointer-sized pieces so that it is aligned for what Windows keeps in it.
    _memory: Vec<usize>,
    _jobs: PhantomData<&'a [HANDLE]>,
}

impl<'a> JobList<'a> {
    fn new(jobs: &'a [HANDLE]) -> std::result::Result<Self, Refusal> {
        let mut size = 0usize;
        // Asked without a list, Windows only says how large one must be (and reports that it had no room for it).
        // SAFETY: no list is passed, and `size` is a place to write to.
        let _ = unsafe { InitializeProcThreadAttributeList(None, 1, None, &mut size) };
        let mut memory = vec![0usize; size.div_ceil(std::mem::size_of::<usize>()).max(1)];
        let list = LPPROC_THREAD_ATTRIBUTE_LIST(memory.as_mut_ptr().cast());
        // SAFETY: `memory` holds at least `size` bytes, as Windows asked, and lives as long as the list.
        unsafe { InitializeProcThreadAttributeList(Some(list), 1, None, &mut size) }.map_err(|e| refusal("InitializeProcThreadAttributeList", &e, false))?;
        // From here on, dropping it deletes the list.
        let made = JobList { list, _memory: memory, _jobs: PhantomData };
        // SAFETY: the list is initialised, and the value is `jobs`, exactly that many bytes, which outlive the list.
        unsafe { UpdateProcThreadAttribute(made.list, 0, PROC_THREAD_ATTRIBUTE_JOB_LIST as usize, Some(jobs.as_ptr().cast()), std::mem::size_of_val(jobs), None, None) }
            .map_err(|e| refusal("UpdateProcThreadAttribute", &e, false))?;
        Ok(made)
    }
}

impl Drop for JobList<'_> {
    fn drop(&mut self) {
        // SAFETY: the list was initialised, and is deleted once, before its memory is freed.
        unsafe { DeleteProcThreadAttributeList(self.list) };
    }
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

/// Makes `program` suspended and inside `job` from its first moment: it runs nothing until it is resumed, and never
/// outside the job, so a helper ended at any point leaves nothing behind. When that cannot be done, nothing is left
/// running and the reason is given.
fn start_suspended_in(job: &Owned, program: &str, args: &[String]) -> std::result::Result<(Owned, Owned, u32), Refusal> {
    let app = wide(program);
    let mut line = wide(&command_line(program, args));
    let jobs = [job.0];
    let in_job = JobList::new(&jobs)?;
    let startup = STARTUPINFOEXW {
        StartupInfo: STARTUPINFOW {
            cb: std::mem::size_of::<STARTUPINFOEXW>() as u32,
            dwFlags: STARTF_USESTDHANDLES,
            hStdInput: passed_on(STD_INPUT_HANDLE),
            hStdOutput: passed_on(STD_OUTPUT_HANDLE),
            hStdError: passed_on(STD_ERROR_HANDLE),
            ..Default::default()
        },
        lpAttributeList: in_job.list,
    };
    let mut info = PROCESS_INFORMATION::default();
    // SAFETY: `app` and `line` are NUL-terminated and outlive the call, and CreateProcessW may write into `line`,
    // which is mutable. `startup` is a STARTUPINFOEXW (its size in `cb`, and EXTENDED_STARTUPINFO_PRESENT) whose list
    // outlives the call. The only inheritable handles are the standard ones above (this helper opens nothing else
    // inheritable, and the job's handle is not). No environment is passed, so the program gets this helper's own.
    let started = unsafe {
        CreateProcessW(PCWSTR(app.as_ptr()), Some(PWSTR(line.as_mut_ptr())), None, None, true, EXTENDED_STARTUPINFO_PRESENT | CREATE_SUSPENDED | CREATE_NO_WINDOW, None, PCWSTR::null(), &startup.StartupInfo, &mut info)
    };
    if let Err(e) = started {
        let missing = e.code() == HRESULT::from_win32(ERROR_FILE_NOT_FOUND.0) || e.code() == HRESULT::from_win32(ERROR_PATH_NOT_FOUND.0);
        return Err(refusal("CreateProcessW", &e, missing));
    }
    let process = Owned(info.hProcess);
    let thread = Owned(info.hThread);
    // Windows makes it in the job or not at all; should it ever not be in it, it is ended before it has run at all.
    let mut inside = BOOL::default();
    // SAFETY: both handles are open, and `inside` is a place to write to.
    let refused = match unsafe { IsProcessInJob(process.0, Some(job.0), &mut inside) } {
        Err(e) => Some(refusal("IsProcessInJob", &e, false)),
        Ok(()) if !inside.as_bool() => Some(Refusal { error: "IsProcessInJob: the program is not in its job".into(), missing: false }),
        Ok(()) => None,
    };
    if let Some(refused) = refused {
        // SAFETY: the process handle is open.
        let _ = unsafe { TerminateProcess(process.0, 1) };
        return Err(refused);
    }
    Ok((process, thread, info.dwProcessId))
}

#[cfg(test)] mod tests { use super::*;
  fn system_program(name: &str) -> String { format!(r"{}\System32\{name}", std::env::var("SystemRoot").unwrap_or_else(|_| r"C:\Windows".into())) }

  // As when this helper is ended between making the program and resuming it: the job's only handle closes, and Windows
  // ends the program, which never ran.
  #[test] fn the_program_is_made_inside_the_job_and_ends_with_its_last_handle_before_it_has_run() {
    let Ok(job) = job_that_ends_its_processes() else { panic!("no job") };
    let (process, thread, pid) = start_suspended_in(&job, &system_program("cmd.exe"), &["/c".into(), "exit".into(), "0".into()]).expect("made");
    assert_ne!(pid, 0);
    let mut inside = BOOL::default();
    // SAFETY: both handles are open.
    unsafe { IsProcessInJob(process.0, Some(job.0), &mut inside) }.expect("IsProcessInJob");
    assert!(inside.as_bool());
    // SAFETY: the process handle is open.
    assert_eq!(unsafe { WaitForSingleObject(process.0, 0) }, WAIT_TIMEOUT, "it is there, suspended");
    drop(thread);
    drop(job);
    // SAFETY: the process handle is open.
    assert_eq!(unsafe { WaitForSingleObject(process.0, 5000) }, WAIT_OBJECT_0, "ended with the job");
  }

  #[test] fn a_missing_program_is_refused_as_missing() {
    let Ok(job) = job_that_ends_its_processes() else { panic!("no job") };
    let Err(refused) = start_suspended_in(&job, r"C:\no such folder\cloudflared.exe", &[]) else { panic!("made") };
    assert!(refused.missing, "{refused:?}");
    assert!(refused.error.starts_with("CreateProcessW: "), "{refused:?}");
  }
}
