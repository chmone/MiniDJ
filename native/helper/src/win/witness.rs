//! `test witness`: a low-level keyboard hook of its own that passes every event on and prints it,
//! to show which key events reach programs once the `keys` hook has had its say.

use super::{Context, Result};
use serde_json::Value;
use std::io::Write;
use std::sync::mpsc::{self, Sender};
use std::sync::{Mutex, PoisonError};
use std::time::{Duration, Instant};
use windows::core::PCWSTR;
use windows::Win32::Foundation::{HINSTANCE, LPARAM, LRESULT, WPARAM};
use windows::Win32::System::LibraryLoader::GetModuleHandleW;
use windows::Win32::UI::WindowsAndMessaging::{
    CallNextHookEx, DispatchMessageW, GetMessageW, KillTimer, SetTimer, SetWindowsHookExW, UnhookWindowsHookEx, HC_ACTION,
    KBDLLHOOKSTRUCT, MSG, WH_KEYBOARD_LL, WM_TIMER,
};

/// How often the message loop wakes to look at the clock.
const TICK_MS: u32 = 50;

/// Lines for the writer thread; taken (closing the channel) once the hook is removed.
static OUT: Mutex<Option<Sender<String>>> = Mutex::new(None);

unsafe extern "system" fn keyboard(code: i32, w: WPARAM, l: LPARAM) -> LRESULT {
    if code == HC_ACTION as i32 {
        // SAFETY: for HC_ACTION, lParam points to the event's KBDLLHOOKSTRUCT.
        let info = unsafe { &*(l.0 as *const KBDLLHOOKSTRUCT) };
        let line = format!(r#"{{"vk":{},"scan":{},"flags":{}}}"#, info.vkCode, info.scanCode, info.flags.0);
        if let Some(out) = OUT.lock().unwrap_or_else(PoisonError::into_inner).as_ref() {
            let _ = out.send(line);
        }
    }
    // SAFETY: passes the event on unchanged; the witness never swallows.
    unsafe { CallNextHookEx(None, code, w, l) }
}

pub fn run(seconds: f32) -> Result<Value> {
    let deadline = Instant::now() + Duration::from_secs_f32(seconds);
    // A thread timer posts WM_TIMER to this thread's queue, so the message loop wakes to see the clock.
    // SAFETY: plain call; the timer is removed on this thread before returning.
    let timer = unsafe { SetTimer(None, 0, TICK_MS, None) };
    if timer == 0 {
        return Err(windows::core::Error::from_win32()).context("SetTimer");
    }
    let (out, lines) = mpsc::channel::<String>();
    *OUT.lock().unwrap_or_else(PoisonError::into_inner) = Some(out);
    // SAFETY: plain calls on this thread; the hook is removed on this thread before returning.
    let hook = unsafe {
        let module = GetModuleHandleW(PCWSTR::null()).ok().map(HINSTANCE::from);
        SetWindowsHookExW(WH_KEYBOARD_LL, Some(keyboard), module, 0).context("SetWindowsHookExW")
    };
    let hook = match hook {
        Ok(hook) => hook,
        Err(e) => {
            // SAFETY: the timer was created on this thread above.
            let _ = unsafe { KillTimer(None, timer) };
            return Err(e);
        }
    };
    let writer = std::thread::spawn(move || {
        let mut stdout = std::io::stdout();
        // The hook is installed: say so before any key line, so a script can wait for it.
        if writeln!(stdout, r#"{{"ready":true}}"#).and_then(|_| stdout.flush()).is_err() {
            return;
        }
        for line in lines {
            if writeln!(stdout, "{line}").and_then(|_| stdout.flush()).is_err() {
                return;
            }
        }
    });
    // SAFETY: as above; the hook is called from inside GetMessageW on this thread.
    unsafe {
        let mut msg = MSG::default();
        while Instant::now() < deadline {
            match GetMessageW(&mut msg, None, 0, 0).0 {
                0 | -1 => break,
                _ if msg.message == WM_TIMER => {}
                _ => {
                    DispatchMessageW(&msg);
                }
            }
        }
        let _ = KillTimer(None, timer);
        let _ = UnhookWindowsHookEx(hook);
    }
    OUT.lock().unwrap_or_else(PoisonError::into_inner).take();
    let _ = writer.join();
    Ok(Value::Null)
}
