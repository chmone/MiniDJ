//! `keys`: the global keyboard hook that lets the keypad control MiniDJ from any program, and, on a
//! keyboard without a numpad, letter chords that Ctrl+Alt+F12 arms.
//!
//! Three threads: the hook thread (installs the hook and runs the message loop that calls it),
//! the writer thread (prints every line, so the hook never waits on output) and the calling thread
//! (reads configuration lines). The process ends, removing the hook, as soon as standard input
//! closes or a write to standard output fails: a hook must never outlive the app.

use super::{Context, HelperError, Result};
use crate::decider::{key_line, letters_line, parse_config, Decider, KeyOut, MOD_ALT, MOD_CTRL, MOD_SHIFT, MOD_WIN};
use crate::keyid::{identify, ShiftTracker};
use std::convert::Infallible;
use std::io::{BufRead, Write};
use std::sync::atomic::{AtomicU32, Ordering};
use std::sync::mpsc::{self, Receiver, Sender};
use std::sync::{Mutex, MutexGuard, OnceLock, PoisonError};
use windows::core::PCWSTR;
use windows::Win32::Foundation::{HINSTANCE, HWND, LPARAM, LRESULT, WPARAM};
use windows::Win32::System::LibraryLoader::GetModuleHandleW;
use windows::Win32::System::Threading::{GetCurrentThread, GetCurrentThreadId, SetThreadPriority, THREAD_PRIORITY_HIGHEST};
use windows::Win32::UI::Accessibility::{SetWinEventHook, UnhookWinEvent, HWINEVENTHOOK};
use windows::Win32::UI::Input::KeyboardAndMouse::{GetAsyncKeyState, GetKeyState};
use windows::Win32::UI::WindowsAndMessaging::{
    CallNextHookEx, DispatchMessageW, GetMessageW, PeekMessageW, PostThreadMessageW, SetWindowsHookExW, UnhookWindowsHookEx,
    EVENT_SYSTEM_DESKTOPSWITCH, HC_ACTION, KBDLLHOOKSTRUCT, MSG, PM_NOREMOVE, WH_KEYBOARD_LL, WINEVENT_OUTOFCONTEXT, WM_QUIT,
};

const KEY_UP: u32 = 0x80;
const VK_NUMLOCK: u32 = 0x90;

struct State {
    decider: Decider,
    num_lock_on: bool,
    num_lock_down: bool,
    shift: ShiftTracker,
}

static STATE: OnceLock<Mutex<State>> = OnceLock::new();
static OUT: OnceLock<Sender<String>> = OnceLock::new();
static HOOK_THREAD: AtomicU32 = AtomicU32::new(0);

fn lock(state: &Mutex<State>) -> MutexGuard<'_, State> { state.lock().unwrap_or_else(PoisonError::into_inner) }

/// Queues a line for the writer thread; never blocks.
fn send(line: String) {
    if let Some(out) = OUT.get() {
        let _ = out.send(line);
    }
}

fn num_lock_line(on: bool) -> String { format!(r#"{{"numLockOff":{}}}"#, !on) }

/// Ends the process from the hook thread, which removes the hook first.
fn quit(code: i32) {
    let thread = HOOK_THREAD.load(Ordering::SeqCst);
    // SAFETY: plain call; if the hook thread cannot be reached, end the process here instead.
    if unsafe { PostThreadMessageW(thread, WM_QUIT, WPARAM(code as usize), LPARAM(0)) }.is_err() {
        std::process::exit(code);
    }
}

/// Modifier state, read from Windows. Only for keys the hook never swallows.
fn modifiers() -> u8 {
    // SAFETY: plain calls.
    let held = |vk: i32| unsafe { GetAsyncKeyState(vk) } < 0;
    let mut mods = 0;
    if held(0x11) { mods |= MOD_CTRL; }
    if held(0x12) { mods |= MOD_ALT; }
    if held(0x10) { mods |= MOD_SHIFT; }
    if held(0x5B) || held(0x5C) { mods |= MOD_WIN; }
    mods
}

/// Decides one key event; returns true to swallow it.
fn on_key(vk: u32, scan: u32, flags: u32, time: u32) -> bool {
    let Some(shared) = STATE.get() else { return false };
    let down = flags & KEY_UP == 0;
    let key = identify(vk, scan, flags);
    let mods = if key.is_some() { modifiers() } else { 0 };
    let (num_lock, swallow, emit, armed) = {
        let mut s = lock(shared);
        let event = s.shift.event(vk, scan, flags, time, down);
        let seen = if vk == VK_NUMLOCK {
            let toggled = down && !s.num_lock_down;
            s.num_lock_down = down;
            toggled.then_some(!s.num_lock_on)
        } else {
            event.reveals
        };
        // Windows hides Shift from a shifted keypad key; report it all the same.
        let mods = if event.shifted { mods | MOD_SHIFT } else { mods };
        let mut num_lock = None;
        if let Some(on) = seen {
            s.num_lock_on = on;
            if s.decider.set_num_lock(on) {
                num_lock = Some(on);
            }
        }
        let (swallow, emit, armed) = match key {
            Some(k) => {
                let d = s.decider.key(k, down, mods);
                (d.swallow, d.emit, None)
            }
            // A letter of the preset or F12: every press is remembered, so that its release goes the way
            // it went; its modifiers are read only for a new press while the letter chords are on.
            None if s.decider.wants_letter(vk) => {
                let mods = if s.decider.letter_reads_mods(vk, down) { modifiers() } else { 0 };
                let l = s.decider.letter(vk, down, mods);
                (l.swallow, l.emit, l.armed)
            }
            None => (false, None, None),
        };
        (num_lock, swallow, emit, armed)
    };
    if let Some(on) = num_lock {
        send(num_lock_line(on));
    }
    if let Some(out) = emit {
        send(key_line(&out));
    }
    if let Some(armed) = armed {
        send(letters_line(armed));
    }
    swallow
}

unsafe extern "system" fn keyboard(code: i32, w: WPARAM, l: LPARAM) -> LRESULT {
    if code == HC_ACTION as i32 {
        // SAFETY: for HC_ACTION, lParam points to the event's KBDLLHOOKSTRUCT.
        let info = unsafe { &*(l.0 as *const KBDLLHOOKSTRUCT) };
        if on_key(info.vkCode, info.scanCode, info.flags.0, info.time) {
            return LRESULT(1);
        }
    }
    // SAFETY: passes the event on unchanged.
    unsafe { CallNextHookEx(None, code, w, l) }
}

/// Reports a release for every held key, for when Windows may have eaten the key-ups,
/// and forgets the held Num Lock and Shift keys for the same reason.
fn release_all() {
    let Some(shared) = STATE.get() else { return };
    let released: Vec<KeyOut> = {
        let mut s = lock(shared);
        s.num_lock_down = false;
        s.shift.reset();
        s.decider.release_all()
    };
    for out in released {
        send(key_line(&out));
    }
}

unsafe extern "system" fn desktop_switch(_: HWINEVENTHOOK, _: u32, _: HWND, _: i32, _: i32, _: u32, _: u32) { release_all(); }

/// Installs the hooks, reports the outcome on `started`, then runs the message loop until `quit`.
fn hook_thread(started: Sender<Result<()>>) {
    // SAFETY: plain calls on this thread; the hooks are removed on this thread before it ends.
    unsafe {
        // Best effort: a hook at normal priority still works, only with more latency under load.
        let _ = SetThreadPriority(GetCurrentThread(), THREAD_PRIORITY_HIGHEST);
        let mut msg = MSG::default();
        // Creates this thread's message queue, so `quit` can post to it.
        let _ = PeekMessageW(&mut msg, None, 0, 0, PM_NOREMOVE);
        HOOK_THREAD.store(GetCurrentThreadId(), Ordering::SeqCst);
        let num_lock_on = GetKeyState(VK_NUMLOCK as i32) & 1 != 0;
        let state = State { decider: Decider::new(num_lock_on), num_lock_on, num_lock_down: false, shift: ShiftTracker::new() };
        if STATE.set(Mutex::new(state)).is_err() {
            let _ = started.send(Err(HelperError::Other("keys: started twice".into())));
            return;
        }
        let module = GetModuleHandleW(PCWSTR::null()).ok().map(HINSTANCE::from);
        let hook = match SetWindowsHookExW(WH_KEYBOARD_LL, Some(keyboard), module, 0).context("SetWindowsHookExW") {
            Ok(h) => h,
            Err(e) => {
                let _ = started.send(Err(e));
                return;
            }
        };
        let events = SetWinEventHook(EVENT_SYSTEM_DESKTOPSWITCH, EVENT_SYSTEM_DESKTOPSWITCH, None, Some(desktop_switch), 0, 0, WINEVENT_OUTOFCONTEXT);
        send(format!(r#"{{"ready":true,"numLockOff":{}}}"#, !num_lock_on));
        if events.is_invalid() {
            send(serde_json::json!({ "error": "SetWinEventHook failed: held keys are not released on a desktop switch" }).to_string());
        }
        let _ = started.send(Ok(()));
        let code = loop {
            match GetMessageW(&mut msg, None, 0, 0).0 {
                0 => break msg.wParam.0 as i32,
                -1 => break 1,
                _ => {
                    DispatchMessageW(&msg);
                }
            }
        };
        if !events.is_invalid() {
            let _ = UnhookWinEvent(events);
        }
        let _ = UnhookWindowsHookEx(hook);
        std::process::exit(code);
    }
}

/// Prints every queued line; a failed write means the app is gone.
fn writer(lines: Receiver<String>) {
    let mut out = std::io::stdout();
    for line in lines {
        if writeln!(out, "{line}").and_then(|_| out.flush()).is_err() {
            quit(1);
            return;
        }
    }
}

/// Applies one configuration line. A line that does not parse leaves the previous configuration.
fn configure(line: &str) {
    if line.is_empty() {
        return;
    }
    let Some(shared) = STATE.get() else { return };
    match parse_config(line) {
        Ok(config) => {
            let (released, armed) = {
                let mut s = lock(shared);
                let released = if config.switch_on { Vec::new() } else { s.decider.release_all() };
                let armed = s.decider.set_config(config);
                (released, armed)
            };
            for out in released {
                send(key_line(&out));
            }
            // The letter chords were armed and this configuration ended them.
            if let Some(armed) = armed {
                send(letters_line(armed));
            }
        }
        Err(message) => send(serde_json::json!({ "error": message }).to_string()),
    }
}

/// Runs the hook until standard input closes or standard output fails; never returns on success.
pub fn run() -> Result<Infallible> {
    let (out, lines) = mpsc::channel();
    if OUT.set(out).is_err() {
        return Err(HelperError::Other("keys: started twice".into()));
    }
    std::thread::spawn(move || writer(lines));
    let (started, outcome) = mpsc::channel();
    std::thread::spawn(move || hook_thread(started));
    match outcome.recv() {
        Ok(Ok(())) => {}
        Ok(Err(e)) => return Err(e),
        Err(_) => return Err(HelperError::Other("keys: the hook thread ended".into())),
    }
    for line in std::io::stdin().lock().lines() {
        let Ok(line) = line else { break };
        configure(line.trim());
    }
    quit(0);
    loop {
        std::thread::park();
    }
}
