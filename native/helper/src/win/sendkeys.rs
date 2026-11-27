//! `test sendkeys`: sends key events with `SendInput`, each with both its virtual key and its scan code,
//! so that low-level hooks see the same codes a physical keyboard would give them.

use super::{Context, Result};
use crate::cli::{KeyCodes, KeyStep, SendKey, CTRL_CODES};
use serde_json::{json, Value};
use std::time::Duration;
use windows::Win32::UI::Input::KeyboardAndMouse::{
    GetKeyState, SendInput, INPUT, INPUT_0, INPUT_KEYBOARD, KEYBDINPUT, KEYBD_EVENT_FLAGS, KEYEVENTF_EXTENDEDKEY,
    KEYEVENTF_KEYUP, VIRTUAL_KEY,
};

/// The pause after every event, so hooks see the events in order.
const GAP: Duration = Duration::from_millis(30);
const VK_NUMLOCK: i32 = 0x90;

struct Keyboard {
    /// Our own copy of the Num Lock toggle: read once, flipped on every Num Lock press we send.
    num_lock_on: bool,
    sent: usize,
}

impl Keyboard {
    fn event(&mut self, codes: KeyCodes, up: bool) -> Result<()> {
        let mut flags = KEYBD_EVENT_FLAGS(0);
        if codes.extended {
            flags |= KEYEVENTF_EXTENDEDKEY;
        }
        if up {
            flags |= KEYEVENTF_KEYUP;
        }
        let input = INPUT {
            r#type: INPUT_KEYBOARD,
            Anonymous: INPUT_0 {
                ki: KEYBDINPUT { wVk: VIRTUAL_KEY(codes.vk), wScan: codes.scan, dwFlags: flags, time: 0, dwExtraInfo: 0 },
            },
        };
        // SAFETY: one fully initialised keyboard INPUT, with its true size.
        if unsafe { SendInput(&[input], std::mem::size_of::<INPUT>() as i32) } != 1 {
            return Err(windows::core::Error::from_win32()).context("SendInput");
        }
        self.sent += 1;
        std::thread::sleep(GAP);
        Ok(())
    }

    fn key(&mut self, key: SendKey, up: bool) -> Result<()> {
        self.event(key.codes(self.num_lock_on), up)?;
        if key == SendKey::NumLock && !up {
            self.num_lock_on = !self.num_lock_on;
        }
        Ok(())
    }

    /// The key's half presses (`false` is down), with Ctrl held around them when asked.
    fn send(&mut self, key: SendKey, ctrl: bool, halves: &[bool]) -> Result<()> {
        if !ctrl {
            return halves.iter().try_for_each(|&up| self.key(key, up));
        }
        self.event(CTRL_CODES, false)?;
        let keys = halves.iter().try_for_each(|&up| self.key(key, up));
        // Ctrl is released even when the key failed, so it is never left held.
        let released = self.event(CTRL_CODES, true);
        keys.and(released)
    }
}

pub fn run(steps: &[KeyStep]) -> Result<Value> {
    // SAFETY: plain call. The low bit is the toggle.
    let num_lock_on = unsafe { GetKeyState(VK_NUMLOCK) } & 1 != 0;
    let mut keyboard = Keyboard { num_lock_on, sent: 0 };
    for &step in steps {
        match step {
            KeyStep::Press { key, ctrl } => keyboard.send(key, ctrl, &[false, true])?,
            KeyStep::Down { key, ctrl } => keyboard.send(key, ctrl, &[false])?,
            KeyStep::Up { key, ctrl } => keyboard.send(key, ctrl, &[true])?,
            KeyStep::Sleep(ms) => std::thread::sleep(Duration::from_millis(ms)),
        }
    }
    Ok(json!({ "sent": keyboard.sent }))
}
