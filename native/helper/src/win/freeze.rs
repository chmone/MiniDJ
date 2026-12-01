//! `test freeze`: suspends every thread of every process with a given image name for a set time, as a
//! hung PC shows a frozen program, then resumes them. Only in a test run: main.rs refuses it outside
//! one before anything is touched. Whatever it suspended it resumes on every way out of `run`, an
//! error part-way included; only a freezer that is itself killed cannot, so its tests never kill it.
//! Nothing between the first suspend and the last resume may panic: the release build aborts on a
//! panic, which would leave the threads suspended.

use super::{Context, HelperError, Result};
use serde_json::{json, Value};
use std::collections::{BTreeSet, HashSet};
use std::io::Write;
use std::time::{Duration, SystemTime, UNIX_EPOCH};
use windows::Win32::Foundation::{CloseHandle, HANDLE, WAIT_OBJECT_0};
use windows::Win32::System::Diagnostics::ToolHelp::{
    CreateToolhelp32Snapshot, Process32FirstW, Process32NextW, Thread32First, Thread32Next, PROCESSENTRY32W, TH32CS_SNAPPROCESS,
    TH32CS_SNAPTHREAD, THREADENTRY32,
};
use windows::Win32::System::Threading::{
    OpenThread, ResumeThread, SuspendThread, WaitForSingleObject, THREAD_SUSPEND_RESUME, THREAD_SYNCHRONIZE,
};

/// The most looks at the system's processes and threads. A thread can start another, or its program
/// a new process, while it is being suspended, so the look is taken again until it finds no thread of
/// theirs left to suspend.
const MAX_PASSES: usize = 5;

/// What SuspendThread and ResumeThread return when they fail.
const FAILED: u32 = u32::MAX;

/// Milliseconds since 1970, by the wall clock.
fn now_ms() -> u64 {
    SystemTime::now().duration_since(UNIX_EPOCH).map_or(0, |d| d.as_millis() as u64)
}

/// A snapshot of the system's processes and threads, closed when dropped.
struct Snapshot(HANDLE);

impl Snapshot {
    fn take() -> Result<Snapshot> {
        // SAFETY: plain call; the handle is closed once, on drop.
        let handle = unsafe { CreateToolhelp32Snapshot(TH32CS_SNAPPROCESS | TH32CS_SNAPTHREAD, 0) }.context("CreateToolhelp32Snapshot")?;
        Ok(Snapshot(handle))
    }

    /// The ids of the processes whose image name is `exe` (ignoring case), leaving out this one.
    fn processes_named(&self, exe: &str) -> Vec<u32> {
        let wanted = exe.to_lowercase();
        let me = std::process::id();
        let mut pids = Vec::new();
        let mut entry = PROCESSENTRY32W { dwSize: std::mem::size_of::<PROCESSENTRY32W>() as u32, ..Default::default() };
        // SAFETY: the snapshot is open while `self` lives; the entry is sized as the calls require.
        let mut more = unsafe { Process32FirstW(self.0, &mut entry) }.is_ok();
        while more {
            let len = entry.szExeFile.iter().position(|&c| c == 0).unwrap_or(entry.szExeFile.len());
            if entry.th32ProcessID != me && String::from_utf16_lossy(&entry.szExeFile[..len]).to_lowercase() == wanted {
                pids.push(entry.th32ProcessID);
            }
            // SAFETY: as above.
            more = unsafe { Process32NextW(self.0, &mut entry) }.is_ok();
        }
        pids
    }

    /// Calls `visit` with the id of every thread and the id of its process.
    fn each_thread(&self, mut visit: impl FnMut(u32, u32)) {
        let mut entry = THREADENTRY32 { dwSize: std::mem::size_of::<THREADENTRY32>() as u32, ..Default::default() };
        // SAFETY: the snapshot is open while `self` lives; the entry is sized as the calls require.
        let mut more = unsafe { Thread32First(self.0, &mut entry) }.is_ok();
        while more {
            visit(entry.th32ThreadID, entry.th32OwnerProcessID);
            // SAFETY: as above.
            more = unsafe { Thread32Next(self.0, &mut entry) }.is_ok();
        }
    }
}

impl Drop for Snapshot {
    fn drop(&mut self) {
        // SAFETY: closed once, here.
        let _ = unsafe { CloseHandle(self.0) };
    }
}

/// A thread this command suspended, with the handle that resumes it.
struct Held {
    thread: u32,
    pid: u32,
    handle: HANDLE,
}

/// The threads this command has suspended. Dropping it resumes every one still held, so that no way
/// out of `run` leaves a program frozen.
#[derive(Default)]
struct Frozen {
    held: Vec<Held>,
    ids: HashSet<u32>,
    /// The call that failed for the last thread that could not be suspended, and why.
    last_failure: Option<(&'static str, windows::core::Error)>,
}

/// What resuming gave.
struct Resumed {
    /// The processes with a thread resumed, ascending.
    pids: Vec<u32>,
    threads: usize,
    /// How many threads could not be resumed though they have not ended (they stay suspended).
    stuck: usize,
    /// The first of those: its thread id, its process id, and why.
    first_stuck: Option<(u32, u32, windows::core::Error)>,
}

impl Frozen {
    /// Suspends thread `thread` of process `pid` unless this command already has, and says whether it
    /// did now. A thread that cannot be opened or suspended (usually one that has just ended) is skipped.
    fn suspend(&mut self, thread: u32, pid: u32) -> bool {
        if self.ids.contains(&thread) {
            return false;
        }
        // SAFETY: plain call; the handle is closed below, or by `resume` once the thread is held.
        let handle = match unsafe { OpenThread(THREAD_SUSPEND_RESUME | THREAD_SYNCHRONIZE, false, thread) } {
            Ok(handle) => handle,
            Err(e) => {
                self.last_failure = Some(("OpenThread", e));
                return false;
            }
        };
        // SAFETY: the handle was just opened with THREAD_SUSPEND_RESUME.
        if unsafe { SuspendThread(handle) } == FAILED {
            self.last_failure = Some(("SuspendThread", windows::core::Error::from_win32()));
            // SAFETY: the thread was not suspended, so its handle is not kept; closed once, here.
            let _ = unsafe { CloseHandle(handle) };
            return false;
        }
        self.held.push(Held { thread, pid, handle });
        self.ids.insert(thread);
        true
    }

    /// The processes with a thread suspended, ascending.
    fn pids(&self) -> Vec<u32> {
        self.held.iter().map(|h| h.pid).collect::<BTreeSet<_>>().into_iter().collect()
    }

    /// Resumes every thread held and closes its handle. A thread that cannot be resumed because it has
    /// ended (its process was ended, say) has nothing left to resume, and is not counted as stuck.
    fn resume(&mut self) -> Resumed {
        let mut out = Resumed { pids: Vec::new(), threads: 0, stuck: 0, first_stuck: None };
        let mut pids = BTreeSet::new();
        for held in self.held.drain(..) {
            // SAFETY: the handle was opened by `suspend` with THREAD_SUSPEND_RESUME and THREAD_SYNCHRONIZE
            // and is closed once, below. The error is read before any other call can change it.
            if unsafe { ResumeThread(held.handle) } != FAILED {
                out.threads += 1;
                pids.insert(held.pid);
            } else {
                let error = windows::core::Error::from_win32();
                // SAFETY: as above; a zero timeout only asks whether the thread has ended.
                if unsafe { WaitForSingleObject(held.handle, 0) } != WAIT_OBJECT_0 {
                    out.stuck += 1;
                    if out.first_stuck.is_none() {
                        out.first_stuck = Some((held.thread, held.pid, error));
                    }
                }
            }
            // SAFETY: as above.
            let _ = unsafe { CloseHandle(held.handle) };
        }
        self.ids.clear();
        out.pids = pids.into_iter().collect();
        out
    }
}

impl Drop for Frozen {
    fn drop(&mut self) {
        // Holds threads only on an early way out of `run`, which resumes them itself otherwise.
        let _ = self.resume();
    }
}

/// Suspends every thread of every process named `exe` (other than this one), prints the `frozen` line
/// once they all are, waits `ms`, resumes them and returns the `resumed` line.
pub fn run(exe: &str, ms: u64) -> Result<Value> {
    // main.rs has refused already outside a test run; asked again so that no way here can freeze anything.
    if let Some(refusal) = crate::testhooks::freeze_refusal(std::env::var("MINIDJ_TEST").ok().as_deref()) {
        return Err(HelperError::Other(refusal.into()));
    }
    let mut frozen = Frozen::default();
    let mut found = false;
    for _ in 0..MAX_PASSES {
        let snapshot = Snapshot::take()?;
        let pids = snapshot.processes_named(exe);
        found |= !pids.is_empty();
        let mut added = 0;
        snapshot.each_thread(|thread, pid| {
            if pids.contains(&pid) && frozen.suspend(thread, pid) {
                added += 1;
            }
        });
        if added == 0 {
            break;
        }
    }
    if !found {
        return Err(HelperError::Other(format!("no running process named {exe}")));
    }
    if frozen.held.is_empty() {
        let what = format!("test freeze: no thread of {exe} could be suspended");
        return match frozen.last_failure.take() {
            Some((call, e)) => Err(e).context(&format!("{what}: {call}")),
            None => Err(HelperError::Other(what)),
        };
    }
    let frozen_at = now_ms();
    let line = json!({ "frozen": frozen.pids(), "threads": frozen.held.len(), "atMs": frozen_at });
    {
        let mut out = std::io::stdout().lock();
        let printed = writeln!(out, "{line}").and_then(|()| out.flush());
        printed.map_err(|e| HelperError::Other(format!("test freeze: could not print: {e}")))?;
    }
    std::thread::sleep(Duration::from_millis(ms));
    let resumed = frozen.resume();
    let resumed_at = now_ms();
    if let Some((thread, pid, error)) = resumed.first_stuck {
        let what = format!(
            "test freeze: could not resume {} suspended threads that have not ended (the first: thread {thread} of process {pid})",
            resumed.stuck
        );
        return Err(error).context(&format!("{what}: ResumeThread"));
    }
    Ok(json!({
        "resumed": resumed.pids,
        "threads": resumed.threads,
        "atMs": resumed_at,
        "ms": resumed_at.saturating_sub(frozen_at),
    }))
}
