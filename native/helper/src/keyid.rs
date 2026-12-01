//! Physical keypad key identification, ported from the reference `identify_key`, and the macro keys
//! (the navigation Home key and F13 to F24).

/// A key the hook can report: a keypad key, or a macro key (`Home`, `F(13)` to `F(24)`).
#[derive(Clone, Copy, Debug, PartialEq, Eq, Hash)]
pub enum KeyId { Kp(u8), KpDot, KpDiv, KpMul, KpSub, KpAdd, KpEnter, Home, F(u8) }

impl KeyId {
    pub fn name(self) -> &'static str {
        match self {
            KeyId::Kp(0) => "kp:0", KeyId::Kp(1) => "kp:1", KeyId::Kp(2) => "kp:2",
            KeyId::Kp(3) => "kp:3", KeyId::Kp(4) => "kp:4", KeyId::Kp(5) => "kp:5",
            KeyId::Kp(6) => "kp:6", KeyId::Kp(7) => "kp:7", KeyId::Kp(8) => "kp:8",
            KeyId::Kp(9) => "kp:9",
            KeyId::Kp(_) => "kp:?",
            KeyId::KpDot => "kp:.", KeyId::KpDiv => "kp:/", KeyId::KpMul => "kp:*",
            KeyId::KpSub => "kp:-", KeyId::KpAdd => "kp:+", KeyId::KpEnter => "kp:enter",
            KeyId::Home => "home",
            KeyId::F(13) => "f13", KeyId::F(14) => "f14", KeyId::F(15) => "f15", KeyId::F(16) => "f16",
            KeyId::F(17) => "f17", KeyId::F(18) => "f18", KeyId::F(19) => "f19", KeyId::F(20) => "f20",
            KeyId::F(21) => "f21", KeyId::F(22) => "f22", KeyId::F(23) => "f23", KeyId::F(24) => "f24",
            KeyId::F(_) => "f?",
        }
    }

    /// True for the keypad keys, the only keys the Enter and `*` layers hold; false for the macro keys.
    pub fn is_keypad(self) -> bool {
        match self {
            KeyId::Kp(_) | KeyId::KpDot | KeyId::KpDiv | KeyId::KpMul | KeyId::KpSub | KeyId::KpAdd | KeyId::KpEnter => true,
            KeyId::Home | KeyId::F(_) => false,
        }
    }

    pub fn parse(s: &str) -> Option<KeyId> {
        let Some(rest) = s.strip_prefix("kp:") else {
            // A macro key, by exactly the name `name` gives it.
            return std::iter::once(KeyId::Home).chain((13..=24).map(KeyId::F)).find(|k| k.name() == s);
        };
        match rest {
            "." => Some(KeyId::KpDot), "/" => Some(KeyId::KpDiv), "*" => Some(KeyId::KpMul),
            "-" => Some(KeyId::KpSub), "+" => Some(KeyId::KpAdd), "enter" => Some(KeyId::KpEnter),
            d if d.len() == 1 && d.as_bytes()[0].is_ascii_digit() => Some(KeyId::Kp(d.as_bytes()[0] - b'0')),
            _ => None,
        }
    }
}

const EXTENDED: u32 = 1;
const INJECTED: u32 = 0x10;

/// Keypad digit or dot by scan code, for the navigation virtual keys a keypad sends with Num Lock off.
fn by_scan(scan: u32) -> Option<KeyId> {
    Some(match scan {
        0x52 => KeyId::Kp(0), 0x4F => KeyId::Kp(1), 0x50 => KeyId::Kp(2), 0x51 => KeyId::Kp(3),
        0x4B => KeyId::Kp(4), 0x4C => KeyId::Kp(5), 0x4D => KeyId::Kp(6), 0x47 => KeyId::Kp(7),
        0x48 => KeyId::Kp(8), 0x49 => KeyId::Kp(9), 0x53 => KeyId::KpDot,
        _ => return None,
    })
}

fn is_navigation_vk(vk: u32) -> bool {
    matches!(vk, 0x0C | 0x21..=0x28 | 0x2D | 0x2E)
}

/// The numeric form of a keypad key (Num Lock on), whatever the flags.
fn numeric_form(vk: u32) -> Option<KeyId> {
    Some(match vk {
        0x60..=0x69 => KeyId::Kp((vk - 0x60) as u8),
        0x6E => KeyId::KpDot, 0x6A => KeyId::KpMul, 0x6B => KeyId::KpAdd,
        0x6D => KeyId::KpSub, 0x6F => KeyId::KpDiv,
        _ => return None,
    })
}

pub fn identify(vk: u32, scan: u32, flags: u32) -> Option<KeyId> {
    if vk == 0x0D {
        return if flags & EXTENDED != 0 { Some(KeyId::KpEnter) } else { None };
    }
    if let Some(k) = numeric_form(vk) {
        return Some(k);
    }
    if flags & EXTENDED == 0 && is_navigation_vk(vk) {
        return by_scan(scan);
    }
    // The macro keys. Keypad 7 with Num Lock off sends Home's virtual key without the extended flag,
    // and stays keypad 7 above.
    if vk == 0x24 && flags & EXTENDED != 0 {
        return Some(KeyId::Home);
    }
    if (0x7C..=0x87).contains(&vk) {
        return Some(KeyId::F((vk - 0x7C) as u8 + 13));
    }
    None
}

/// Some(true) when a keypad digit or dot arrives in its numeric form (Num Lock on),
/// Some(false) in its navigation form; None for injected keys and anything else.
pub fn digit_reveals_num_lock(vk: u32, scan: u32, flags: u32) -> Option<bool> {
    if flags & INJECTED != 0 {
        return None;
    }
    match numeric_form(vk) {
        Some(KeyId::Kp(_)) | Some(KeyId::KpDot) => return Some(true),
        Some(_) => return None,
        None => {}
    }
    if flags & EXTENDED == 0 && is_navigation_vk(vk) && by_scan(scan).is_some() {
        return Some(false);
    }
    None
}

fn is_shift_vk(vk: u32) -> bool { matches!(vk, 0x10 | 0xA0 | 0xA1) }

/// Scan-code bit that low-level hooks show on the Shift events Windows makes up itself.
const ARTIFICIAL_SHIFT: u32 = 0x200;
/// A navigation-form key this soon after any Shift release had its Shift lifted by Windows.
const SHIFT_LIFT_MS: u32 = 16;

/// What one key event says, beyond its identity.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub struct Seen {
    /// A keypad key in navigation form that Shift (not Num Lock) put there.
    pub shifted: bool,
    /// What a key-down tells about Num Lock (as `digit_reveals_num_lock`), unless it was shifted.
    pub reveals: Option<bool>,
}

/// Tracks Shift from the hook's own events. With Num Lock on, Windows sends Shift + keypad digit
/// as the navigation form wrapped in an artificial Shift release, so neither the key nor
/// `GetAsyncKeyState` says that Shift is held.
pub struct ShiftTracker { real_down: bool, last_up: Option<u32> }

impl Default for ShiftTracker {
    fn default() -> Self { Self::new() }
}

impl ShiftTracker {
    pub fn new() -> Self { ShiftTracker { real_down: false, last_up: None } }

    /// Forgets Shift, for when key events may have been lost.
    pub fn reset(&mut self) { *self = Self::new(); }

    pub fn event(&mut self, vk: u32, scan: u32, flags: u32, time: u32, down: bool) -> Seen {
        if is_shift_vk(vk) {
            if !down {
                self.last_up = Some(time);
            }
            if scan & ARTIFICIAL_SHIFT == 0 {
                self.real_down = down;
            }
            return Seen { shifted: false, reveals: None };
        }
        let navigation = flags & EXTENDED == 0 && is_navigation_vk(vk) && by_scan(scan).is_some();
        let just_lifted = down && self.last_up.is_some_and(|t| time.wrapping_sub(t) <= SHIFT_LIFT_MS);
        let shifted = navigation && (self.real_down || just_lifted);
        let reveals = if down && !shifted { digit_reveals_num_lock(vk, scan, flags) } else { None };
        Seen { shifted, reveals }
    }
}

#[cfg(test)] mod tests { use super::*;
  #[test] fn physical_keypad_survives_num_lock() {
    assert_eq!(identify(0x68, 0x48, 0), Some(KeyId::Kp(8)));
    assert_eq!(identify(0x26, 0x48, 0), Some(KeyId::Kp(8)));
    assert_eq!(identify(0x26, 0x48, 1), None);
    assert_eq!(identify(0x38, 0x09, 0), None);
    for (vk, key) in [(0x6e, KeyId::KpDot), (0x6f, KeyId::KpDiv), (0x6a, KeyId::KpMul), (0x6b, KeyId::KpAdd), (0x6d, KeyId::KpSub)] { assert_eq!(identify(vk, 0, 0x10), Some(key)); }
    assert_eq!(identify(0x0d, 0x1c, 1), Some(KeyId::KpEnter)); assert_eq!(identify(0x0d, 0x1c, 0), None);
    assert_eq!(identify(0x24, 0x47, 0), Some(KeyId::Kp(7))); assert_eq!(identify(0x24, 0x47, 1), Some(KeyId::Home));
    assert_eq!(identify(0x0c, 0x4c, 0), Some(KeyId::Kp(5))); assert_eq!(identify(0x2e, 0x53, 0), Some(KeyId::KpDot));
  }
  #[test] fn names_round_trip() { for k in ["kp:0","kp:9","kp:.","kp:/","kp:*","kp:-","kp:+","kp:enter"] { assert_eq!(KeyId::parse(k).unwrap().name(), k); } assert!(KeyId::parse("kp:x").is_none()); assert!(KeyId::parse("8").is_none()); }
  #[test] fn home_and_f13_to_f24_are_macro_keys_and_keypad_7_stays_keypad_7() {
    assert_eq!(identify(0x24, 0x47, 1), Some(KeyId::Home)); assert_eq!(identify(0x24, 0x47, 0), Some(KeyId::Kp(7)));
    assert_eq!(identify(0x7C, 0x64, 0), Some(KeyId::F(13))); assert_eq!(identify(0x80, 0x68, 0), Some(KeyId::F(17))); assert_eq!(identify(0x87, 0x76, 0), Some(KeyId::F(24)));
    assert_eq!(identify(0x7B, 0x58, 0), None); assert_eq!(identify(0x88, 0, 0), None);
    assert!(!KeyId::Home.is_keypad() && !KeyId::F(13).is_keypad() && KeyId::Kp(7).is_keypad() && KeyId::KpEnter.is_keypad());
    assert_eq!(digit_reveals_num_lock(0x24, 0x47, 1), None);
  }
  #[test] fn macro_names_round_trip() {
    for k in ["home", "f13", "f14", "f20", "f24"] { assert_eq!(KeyId::parse(k).unwrap().name(), k); }
    for bad in ["f12", "f25", "f1", "F13", "Home", "f"] { assert!(KeyId::parse(bad).is_none(), "{bad}"); }
  }
  const UP: (u32, u32) = (0x26, 0x48);
  fn nav(t: &mut ShiftTracker, down: bool, time: u32) -> Seen { t.event(UP.0, UP.1, 0, time, down) }
  #[test] fn flagged_artificial_shift_keeps_the_key_shifted() {
    let mut t = ShiftTracker::new();
    t.event(0xA0, 0x2A, 0, 1000, true); t.event(0xA0, 0x22A, 0, 2000, false);
    assert_eq!(nav(&mut t, true, 2000), Seen { shifted: true, reveals: None });
    assert_eq!(nav(&mut t, false, 2100), Seen { shifted: true, reveals: None });
    t.event(0xA0, 0x22A, 0, 2100, true); t.event(0xA0, 0x2A, 0, 2300, false);
    assert_eq!(nav(&mut t, true, 2800), Seen { shifted: false, reveals: Some(false) });
  }
  #[test] fn unflagged_artificial_shift_is_caught_by_its_timing() {
    let mut t = ShiftTracker::new();
    t.event(0x10, 0x2A, 0, 1000, true); t.event(0x10, 0x2A, 0, 2000, false);
    assert_eq!(nav(&mut t, true, 2010), Seen { shifted: true, reveals: None });
    assert_eq!(nav(&mut t, false, 2100), Seen { shifted: false, reveals: None });
    t.event(0x10, 0x2A, 0, 2100, true); t.event(0x10, 0x2A, 0, 2300, false);
    assert_eq!(nav(&mut t, true, 2800), Seen { shifted: false, reveals: Some(false) });
  }
  #[test] fn an_old_shift_release_does_not_shift() {
    let mut t = ShiftTracker::new();
    t.event(0xA1, 0x36, 0, 900, true); t.event(0xA1, 0x36, 0, 1000, false);
    assert_eq!(nav(&mut t, true, 1100), Seen { shifted: false, reveals: Some(false) });
  }
  #[test] fn numeric_form_reveals_on_whatever_shift_does() {
    let mut t = ShiftTracker::new();
    t.event(0xA0, 0x2A, 0, 1000, true);
    assert_eq!(t.event(0x68, 0x48, 0, 1001, true), Seen { shifted: false, reveals: Some(true) });
    t.event(0xA0, 0x22A, 0, 2000, false);
    assert_eq!(t.event(0x68, 0x48, 0, 2000, true), Seen { shifted: false, reveals: Some(true) });
  }
  #[test] fn reset_forgets_a_held_shift() {
    let mut t = ShiftTracker::new();
    t.event(0xA0, 0x2A, 0, 1000, true); t.reset();
    assert_eq!(nav(&mut t, true, 5000), Seen { shifted: false, reveals: Some(false) });
  }
  #[test] fn real_digits_reveal_num_lock() { assert_eq!(digit_reveals_num_lock(0x68, 0x48, 0), Some(true)); assert_eq!(digit_reveals_num_lock(0x26, 0x48, 0), Some(false)); assert_eq!(digit_reveals_num_lock(0x26, 0x48, 0x10), None); assert_eq!(digit_reveals_num_lock(0x6b, 0x4e, 0), None); }
}
