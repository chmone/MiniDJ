//! `test muted-capture`: shows whether process loopback still hears an app whose sound session is muted.
//! Starts `test tone` in a child process, captures that process alone, mutes its session, captures again.

use super::stream;
use super::{sessions, HelperError, Result};
use serde_json::{json, Value};
use std::io::{BufRead, BufReader};
use std::os::windows::process::CommandExt;
use std::process::{Child, ChildStdout, Command, Stdio};
use std::sync::mpsc;
use std::sync::atomic::{AtomicU32, Ordering};
use std::sync::{Arc, Mutex, PoisonError};
use std::time::Duration;
use wasapi::{AudioClient, SampleType, WaveFormat};
use windows::Win32::System::Com::{CoInitializeEx, COINIT_MULTITHREADED};

const HZ: f32 = 440.0;
/// How long the child tone has to report that its stream started.
const START_TIMEOUT: Duration = Duration::from_secs(10);
/// The pause after muting, before the second capture.
const SETTLE: Duration = Duration::from_millis(300);
/// Slack on top of the expected run time before the watchdog gives up.
const SLACK_SECONDS: f32 = 15.0;
const CREATE_NO_WINDOW: u32 = 0x0800_0000;

/// The pid whose sessions this command muted (0 for none), so the watchdog can unmute them too.
static MUTED_PID: AtomicU32 = AtomicU32::new(0);

/// The child tone, ended (and waited for) when dropped, so it never outlives this command.
struct Tone(Arc<Mutex<Child>>);

impl Tone {
    fn end(child: &Mutex<Child>) {
        let mut child = child.lock().unwrap_or_else(PoisonError::into_inner);
        let _ = child.kill();
        let _ = child.wait();
    }
}

impl Drop for Tone {
    fn drop(&mut self) { Tone::end(&self.0); }
}

/// Unmutes the child's sessions when dropped. Windows remembers a session's mute per program, so a
/// mute left behind would silence every later `test tone`.
struct Muted(u32);

impl Muted {
    fn new(pid: u32) -> Result<Muted> {
        MUTED_PID.store(pid, Ordering::SeqCst);
        let guard = Muted(pid);
        sessions::set_mute(pid, true)?;
        Ok(guard)
    }
}

impl Drop for Muted {
    fn drop(&mut self) {
        let _ = sessions::set_mute(self.0, false);
        MUTED_PID.store(0, Ordering::SeqCst);
    }
}

/// Waits for the child's `{"pid":…}` line, then keeps draining its output.
fn wait_for_pid(stdout: ChildStdout) -> Result<u32> {
    let (tx, rx) = mpsc::channel();
    std::thread::spawn(move || {
        let mut lines = BufReader::new(stdout).lines();
        for line in lines.by_ref() {
            let Ok(line) = line else { return };
            let pid = serde_json::from_str::<Value>(&line).ok().and_then(|v| v.get("pid")?.as_u64());
            if let Some(pid) = pid.and_then(|p| u32::try_from(p).ok()) {
                let _ = tx.send(pid);
                break;
            }
        }
        for _ in lines {}
    });
    match rx.recv_timeout(START_TIMEOUT) {
        Ok(pid) => Ok(pid),
        Err(mpsc::RecvTimeoutError::Timeout) => Err(HelperError::Other("test tone did not start within 10 s".into())),
        Err(mpsc::RecvTimeoutError::Disconnected) => Err(HelperError::Other("test tone ended without starting".into())),
    }
}

/// The 440 Hz level, in the last half of `seconds` of process `pid`'s own sound.
fn capture(pid: u32, seconds: f32) -> Result<f32> {
    // `true` is PROCESS_LOOPBACK_MODE_INCLUDE_TARGET_PROCESS_TREE (wasapi 0.27, src/api.rs): the target and
    // its children, and the tone has none. `false` would record every other process instead, whatever
    // the crate's doc comment says.
    let client = AudioClient::new_application_loopback_client(pid, true)
        .map_err(|e| HelperError::Other(format!("process loopback: {e}")))?;
    // Process loopback has no mix format to ask for; it converts to the format it is given.
    let format = WaveFormat::new(32, 32, SampleType::Float, 48000, 2, None);
    Ok(stream::record(client, &format, true, seconds)?.levels(HZ).0)
}

pub fn run(seconds: f32) -> Result<Value> {
    let exe = std::env::current_exe().map_err(|e| HelperError::Other(format!("current_exe: {e}")))?;
    let budget = START_TIMEOUT.as_secs_f32() + 2.0 * seconds + SETTLE.as_secs_f32() + SLACK_SECONDS;
    // `test tone` runs only in a test run, as this command does (it got this far with MINIDJ_TEST=1).
    let mut child = Command::new(exe)
        .args(["test", "tone", "--hz", "440", "--seconds", &budget.to_string()])
        .env("MINIDJ_TEST", "1")
        .stdin(Stdio::null())
        .stdout(Stdio::piped())
        .stderr(Stdio::null())
        .creation_flags(CREATE_NO_WINDOW)
        .spawn()
        .map_err(|e| HelperError::Other(format!("starting test tone: {e}")))?;
    let stdout = child.stdout.take();
    let child = Arc::new(Mutex::new(child));
    let tone = Tone(child.clone());
    // Some calls (activating process loopback) wait on Windows without a timeout: never hang on them.
    std::thread::spawn(move || {
        std::thread::sleep(Duration::from_secs_f32(budget));
        let pid = MUTED_PID.load(Ordering::SeqCst);
        if pid != 0 {
            // SAFETY: plain call; this thread makes COM calls only after it.
            let _ = unsafe { CoInitializeEx(None, COINIT_MULTITHREADED) };
            let _ = sessions::set_mute(pid, false);
        }
        Tone::end(&child);
        println!("{}", json!({ "error": "test muted-capture: timed out" }));
        std::process::exit(1);
    });
    let Some(stdout) = stdout else { return Err(HelperError::Other("test tone: no output pipe".into())) };
    let pid = wait_for_pid(stdout)?;
    let unmuted = capture(pid, seconds)?;
    let muted_guard = Muted::new(pid)?;
    std::thread::sleep(SETTLE);
    let muted = capture(pid, seconds)?;
    drop(muted_guard);
    drop(tone);
    Ok(json!({ "unmutedDb": unmuted, "mutedDb": muted }))
}
