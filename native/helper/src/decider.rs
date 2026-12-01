//! Swallow-or-pass decision machine for the global keyboard hook.

use crate::keyid::KeyId;
use serde::Deserialize;
use std::collections::HashMap;

pub const MOD_CTRL: u8 = 1;
pub const MOD_ALT: u8 = 2;
pub const MOD_SHIFT: u8 = 4;
pub const MOD_WIN: u8 = 8;
pub const MOD_ENTER: u8 = 16;
pub const MOD_STAR: u8 = 32;
/// The mark of a letter chord: a letter acting as a keypad key on a keyboard without a numpad.
pub const MOD_LETTER: u8 = 64;

/// F12's virtual key: with exactly Ctrl and Alt, it arms and disarms the letter chords.
const VK_F12: u32 = 0x7B;

/// The preset for keyboards without a numpad (R7.5): each letter, by its virtual key, and the keypad
/// key it acts as.
const LETTERS: [(u8, KeyId); 16] = [
    (b'Q', KeyId::Kp(9)), (b'A', KeyId::Kp(8)), (b'W', KeyId::Kp(6)), (b'S', KeyId::Kp(5)),
    (b'E', KeyId::Kp(3)), (b'D', KeyId::Kp(2)), (b'R', KeyId::KpDot), (b'F', KeyId::Kp(0)),
    (b'T', KeyId::KpEnter), (b'X', KeyId::Kp(4)), (b'Z', KeyId::Kp(1)), (b'C', KeyId::Kp(7)),
    (b'V', KeyId::KpAdd), (b'B', KeyId::KpSub), (b'G', KeyId::KpMul), (b'H', KeyId::KpDiv),
];

/// The keypad key a letter of the preset acts as, by the letter's virtual key.
pub fn letter_key(vk: u32) -> Option<KeyId> {
    LETTERS.iter().find(|&&(letter, _)| u32::from(letter) == vk).map(|&(_, key)| key)
}

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub struct Entry { pub key: KeyId, pub mods: u8, pub num_lock_off: bool }

/// `letters`: the preset for keyboards without a numpad is chosen, so Ctrl+Alt+F12 arms its letter chords.
#[derive(Clone, Debug, PartialEq, Eq)]
pub struct Config { pub switch_on: bool, pub entries: Vec<Entry>, pub letters: bool }

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub struct KeyOut { pub key: KeyId, pub mods: u8, pub down: bool }

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub struct Decision { pub swallow: bool, pub emit: Option<KeyOut> }

const PASS: Decision = Decision { swallow: false, emit: None };

/// What `letter` decided: as a `Decision`, and `armed` holds the new state when Ctrl+Alt+F12 changed it.
#[derive(Debug, PartialEq, Eq)]
pub struct LetterDecision { pub swallow: bool, pub emit: Option<KeyOut>, pub armed: Option<bool> }

const LETTER_PASS: LetterDecision = LetterDecision { swallow: false, emit: None, armed: None };

/// What happened at the press of a key that is still down: the release repeats it.
#[derive(Clone, Copy)]
struct Pressed { swallow: bool, emitted_mods: Option<u8> }

/// What happened at the press of a letter of the preset, or F12, that is still down: the release
/// repeats it, and a chord's release reports its keypad key again.
#[derive(Clone, Copy)]
struct HeldLetter { swallow: bool, chord: Option<KeyId> }

pub struct Decider {
    config: Config,
    num_lock_on: bool,
    down: HashMap<KeyId, Pressed>,
    enter_swallowed: bool,
    star_swallowed: bool,
    /// Ctrl+Alt+F12 has armed the letter chords; a new helper starts disarmed.
    letters_armed: bool,
    /// The letters of the preset and F12 that `letter` saw go down and not yet up, by virtual key.
    /// Kept apart from `down`: a chord and the keypad key it acts as can be held at the same time.
    letters_down: HashMap<u32, HeldLetter>,
}

impl Decider {
    pub fn new(num_lock_on: bool) -> Self {
        Decider {
            config: Config { switch_on: false, entries: Vec::new(), letters: false },
            num_lock_on,
            down: HashMap::new(),
            enter_swallowed: false,
            star_swallowed: false,
            letters_armed: false,
            letters_down: HashMap::new(),
        }
    }

    /// Returns `Some(false)` when the new configuration ends the letter chords (the preset or the
    /// keypad switch turned off) while they are armed: they are disarmed, and a chord still held
    /// keeps its release. `None` otherwise.
    pub fn set_config(&mut self, c: Config) -> Option<bool> {
        self.config = c;
        if self.letters_armed && !self.letters_on() {
            self.letters_armed = false;
            Some(false)
        } else {
            None
        }
    }

    /// Returns true when the state changed.
    pub fn set_num_lock(&mut self, on: bool) -> bool {
        let changed = self.num_lock_on != on;
        self.num_lock_on = on;
        changed
    }

    fn applies(&self, key: KeyId, mods: u8) -> bool {
        self.config.switch_on && self.config.entries.iter().any(|e| e.key == key && self.matches(e, mods))
    }

    /// An armed keypad entry (one that needs Num Lock off) takes its key with any Ctrl, Alt and Shift
    /// held, but never with Win: Windows opens the Start menu when Win comes up with no key seen in
    /// between. Any other entry (a Ctrl alias or a macro key, which work whatever Num Lock says) takes
    /// it only with exactly its own modifiers.
    fn matches(&self, e: &Entry, mods: u8) -> bool {
        if e.num_lock_off {
            !self.num_lock_on && mods & MOD_WIN == 0
        } else {
            e.mods == mods
        }
    }

    /// Forgets every held key and the Enter and `*` layers, for when key-ups may have been lost.
    /// Returns a release for each held key that was reported, with the modifiers of its press, and
    /// for each held letter chord, with `MOD_LETTER`. Armed letter chords stay armed. A letter of the
    /// preset (or F12) whose press passed is kept: its release must still reach the program in front,
    /// and if that key-up was lost, its next press passes as a repeat would (it cannot be a chord).
    pub fn release_all(&mut self) -> Vec<KeyOut> {
        self.enter_swallowed = false;
        self.star_swallowed = false;
        let keys = self.down.drain().filter_map(|(key, p)| p.emitted_mods.map(|mods| KeyOut { key, mods, down: false }));
        let chords: Vec<KeyOut> = self.letters_down.values().filter_map(|h| h.chord.map(|key| KeyOut { key, mods: MOD_LETTER, down: false })).collect();
        self.letters_down.retain(|_, h| !h.swallow);
        keys.chain(chords).collect()
    }

    pub fn key(&mut self, key: KeyId, down: bool, mods: u8) -> Decision {
        if !down {
            return match self.down.remove(&key) {
                None => PASS,
                Some(p) => {
                    if key == KeyId::KpEnter {
                        self.enter_swallowed = false;
                    }
                    if key == KeyId::KpMul {
                        self.star_swallowed = false;
                    }
                    Decision {
                        swallow: p.swallow,
                        emit: p.emitted_mods.map(|m| KeyOut { key, mods: m, down: false }),
                    }
                }
            };
        }
        if let Some(p) = self.down.get(&key) {
            return Decision { swallow: p.swallow, emit: None };
        }
        // The layers hold keypad keys only, while the keypad is armed and Win is not held: a macro key
        // is swallowed by its own table entry or not at all, and never marked with a layer's bit.
        let layered = key.is_keypad() && self.config.switch_on && !self.num_lock_on && mods & MOD_WIN == 0;
        let under_enter = self.enter_swallowed && key != KeyId::KpEnter && layered;
        let under_star = !under_enter && self.star_swallowed && key != KeyId::KpMul && layered;
        let mods = if under_enter {
            mods | MOD_ENTER
        } else if under_star {
            mods | MOD_STAR
        } else {
            mods
        };
        let pressed = if under_enter || under_star || self.applies(key, mods) {
            Pressed { swallow: true, emitted_mods: Some(mods) }
        } else {
            Pressed { swallow: false, emitted_mods: None }
        };
        // Only a layer key swallowed outside any layer starts its own layer.
        if pressed.swallow && !under_enter && !under_star {
            if key == KeyId::KpEnter {
                self.enter_swallowed = true;
            } else if key == KeyId::KpMul {
                self.star_swallowed = true;
            }
        }
        self.down.insert(key, pressed);
        Decision {
            swallow: pressed.swallow,
            emit: pressed.emitted_mods.map(|m| KeyOut { key, mods: m, down: true }),
        }
    }

    /// The letter chords are on: the preset is chosen and the keypad switch is on (R-p8).
    pub fn letters_on(&self) -> bool { self.config.letters && self.config.switch_on }

    /// Whether the hook must hand `letter` this key, one `identify` does not know: a letter of the
    /// preset or F12, whatever the letter chords' state, so that every press of theirs is remembered
    /// and its repeats and its release go the way the press went however the preset changes
    /// meanwhile: a key that went down to the program in front always comes up there too.
    pub fn wants_letter(&self, vk: u32) -> bool {
        vk == VK_F12 || letter_key(vk).is_some() || self.letters_down.contains_key(&vk)
    }

    /// Whether `letter` needs the modifiers for this event: only for a new press while the letter
    /// chords are on (a repeat and a release go the way their press went). The hook reads them for
    /// nothing else, every letter while the chords are off included.
    pub fn letter_reads_mods(&self, vk: u32, down: bool) -> bool {
        down && self.letters_on() && !self.letters_down.contains_key(&vk)
    }

    /// Decides a letter of the preset or F12. While the letter chords are on, F12 pressed with exactly
    /// Ctrl and Alt arms or disarms them; once armed, a letter pressed with exactly Ctrl and Alt is its
    /// keypad key, reported with `MOD_LETTER` whatever Num Lock says. A repeat, and the release whatever
    /// the modifiers are by then, go the way the press went. Anything else passes, and is remembered.
    /// `mods` counts only where `letter_reads_mods` says so (the hook gives 0 elsewhere).
    pub fn letter(&mut self, vk: u32, down: bool, mods: u8) -> LetterDecision {
        if !down {
            return match self.letters_down.remove(&vk) {
                None => LETTER_PASS,
                Some(h) => LetterDecision {
                    swallow: h.swallow,
                    emit: h.chord.map(|key| KeyOut { key, mods: MOD_LETTER, down: false }),
                    armed: None,
                },
            };
        }
        if let Some(h) = self.letters_down.get(&vk) {
            return LetterDecision { swallow: h.swallow, emit: None, armed: None };
        }
        let key = letter_key(vk);
        if key.is_none() && vk != VK_F12 {
            return LETTER_PASS;
        }
        let chord = self.letters_on() && mods == MOD_CTRL | MOD_ALT;
        // A press that passes is kept too, so that its repeats and its release pass with it even if
        // Ctrl and Alt come down while it is held: the program in front never loses its key-up.
        let (held, armed) = match key {
            None if chord => {
                self.letters_armed = !self.letters_armed;
                (HeldLetter { swallow: true, chord: None }, Some(self.letters_armed))
            }
            Some(_) if chord && self.letters_armed => (HeldLetter { swallow: true, chord: key }, None),
            _ => (HeldLetter { swallow: false, chord: None }, None),
        };
        self.letters_down.insert(vk, held);
        LetterDecision { swallow: held.swallow, emit: held.chord.map(|key| KeyOut { key, mods: MOD_LETTER, down: true }), armed }
    }
}

#[derive(Deserialize)]
struct WireEntry { k: String, m: u8, nl: bool }

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
struct WireConfig {
    switch_on: bool,
    entries: Vec<WireEntry>,
    /// Sent only while the preset is chosen.
    #[serde(default)]
    letters: bool,
}

pub fn parse_config(json_line: &str) -> Result<Config, String> {
    let w: WireConfig = serde_json::from_str(json_line).map_err(|e| e.to_string())?;
    let mut entries = Vec::with_capacity(w.entries.len());
    for e in w.entries {
        let key = KeyId::parse(&e.k).ok_or_else(|| format!("unknown key {}", e.k))?;
        entries.push(Entry { key, mods: e.m, num_lock_off: e.nl });
    }
    Ok(Config { switch_on: w.switch_on, entries, letters: w.letters })
}

pub fn key_line(out: &KeyOut) -> String {
    format!(r#"{{"k":"{}","m":{},"d":{}}}"#, out.key.name(), out.mods, out.down)
}

/// The line that says whether the letter chords are armed.
pub fn letters_line(armed: bool) -> String {
    format!(r#"{{"lettersArmed":{armed}}}"#)
}

#[cfg(test)] mod tests { use super::*;
  fn cfg(e: &[(&str, u8, bool)]) -> Config { Config { switch_on: true, entries: e.iter().map(|(k, m, nl)| Entry { key: KeyId::parse(k).unwrap(), mods: *m, num_lock_off: *nl }).collect(), letters: false } }
  fn out(k: KeyId, m: u8, d: bool) -> Option<KeyOut> { Some(KeyOut { key: k, mods: m, down: d }) }
  const K8: KeyId = KeyId::Kp(8);
  #[test] fn bound_keys_are_swallowed_only_when_armed() {
    let mut d = Decider::new(false); d.set_config(cfg(&[("kp:8", 0, true)]));
    assert_eq!(d.key(K8, true, 0), Decision { swallow: true, emit: out(K8, 0, true) });
    assert_eq!(d.key(K8, true, 0), Decision { swallow: true, emit: None });
    assert_eq!(d.key(K8, false, 0), Decision { swallow: true, emit: out(K8, 0, false) });
    d.set_num_lock(true); assert_eq!(d.key(K8, true, 0), Decision { swallow: false, emit: None }); assert_eq!(d.key(K8, false, 0), Decision { swallow: false, emit: None });
  }
  // Was "unbound_and_modified_keys_pass", which also expected a bound key to pass with Shift or Ctrl: K1 takes it now.
  #[test] fn unbound_keys_pass() { let mut d = Decider::new(false); d.set_config(cfg(&[("kp:8", 0, true)])); assert!(!d.key(KeyId::KpDiv, true, 0).swallow); assert_eq!(d.key(KeyId::Kp(9), true, MOD_SHIFT), PASS); assert_eq!(d.key(KeyId::Kp(9), false, 0), PASS); }
  #[test] fn an_armed_keypad_key_is_taken_whatever_ctrl_alt_and_shift_are_held() { // K1
    for m in [MOD_CTRL, MOD_ALT, MOD_SHIFT, MOD_CTRL | MOD_ALT, MOD_CTRL | MOD_SHIFT, MOD_ALT | MOD_SHIFT, MOD_CTRL | MOD_ALT | MOD_SHIFT] {
      let mut d = Decider::new(false); d.set_config(cfg(&[("kp:8", 0, true)]));
      assert_eq!(d.key(K8, true, m), Decision { swallow: true, emit: out(K8, m, true) }, "{m}");
      assert_eq!(d.key(K8, true, m), Decision { swallow: true, emit: None }, "{m}"); // its repeat
      assert_eq!(d.key(K8, false, 0), Decision { swallow: true, emit: out(K8, m, false) }, "{m}"); // the release carries the press's modifiers
    }
    // Two keys pressed with different modifiers: each release carries its own press's.
    let k9 = KeyId::Kp(9); let mut d = Decider::new(false); d.set_config(cfg(&[("kp:8", 0, true), ("kp:9", 0, true)]));
    assert_eq!(d.key(K8, true, MOD_SHIFT), Decision { swallow: true, emit: out(K8, MOD_SHIFT, true) });
    assert_eq!(d.key(k9, true, MOD_CTRL | MOD_ALT), Decision { swallow: true, emit: out(k9, MOD_CTRL | MOD_ALT, true) });
    assert_eq!(d.key(K8, false, MOD_CTRL | MOD_ALT), Decision { swallow: true, emit: out(K8, MOD_SHIFT, false) });
    assert_eq!(d.key(k9, false, 0), Decision { swallow: true, emit: out(k9, MOD_CTRL | MOD_ALT, false) });
  }
  #[test] fn win_lets_a_keypad_key_through_also_under_a_layer() { // K2
    let k9 = KeyId::Kp(9); let mut d = Decider::new(false); d.set_config(cfg(&[("kp:8", 0, true), ("kp:9", 0, true), ("kp:*", 0, true), ("kp:enter", 0, true)]));
    for m in [MOD_WIN, MOD_WIN | MOD_SHIFT, MOD_WIN | MOD_CTRL | MOD_ALT] { assert_eq!(d.key(K8, true, m), PASS, "{m}"); assert_eq!(d.key(K8, false, m), PASS, "{m}"); }
    // A layer key pressed with Win passes and starts no layer.
    for layer in [KeyId::KpMul, KeyId::KpEnter] {
      assert_eq!(d.key(layer, true, MOD_WIN), PASS, "{layer:?}");
      assert_eq!(d.key(k9, true, 0), Decision { swallow: true, emit: out(k9, 0, true) }, "{layer:?}"); d.key(k9, false, 0);
      assert_eq!(d.key(layer, false, 0), PASS, "{layer:?}");
    }
    // Under a held layer key, Win still lets a key through, unreported; without Win the layer takes it, modifiers and all.
    for (layer, bit) in [(KeyId::KpMul, MOD_STAR), (KeyId::KpEnter, MOD_ENTER)] {
      d.key(layer, true, 0);
      assert_eq!(d.key(k9, true, MOD_WIN), PASS, "{layer:?}"); assert_eq!(d.key(k9, false, MOD_WIN), PASS, "{layer:?}");
      assert_eq!(d.key(KeyId::Kp(3), true, MOD_WIN | MOD_SHIFT), PASS, "{layer:?}"); d.key(KeyId::Kp(3), false, 0); // not in the table either
      assert_eq!(d.key(k9, true, MOD_SHIFT), Decision { swallow: true, emit: out(k9, MOD_SHIFT | bit, true) }, "{layer:?}");
      assert_eq!(d.key(k9, false, 0), Decision { swallow: true, emit: out(k9, MOD_SHIFT | bit, false) }, "{layer:?}");
      d.key(layer, false, 0);
    }
  }
  // Guards: they pass before and after K1.
  #[test] fn with_num_lock_on_modifiers_change_nothing_and_the_ctrl_alias_needs_exactly_ctrl() { // K4
    let mut d = Decider::new(true); d.set_config(cfg(&[("kp:8", 0, true), ("kp:8", MOD_CTRL, false)]));
    for m in [0, MOD_SHIFT, MOD_ALT, MOD_CTRL | MOD_SHIFT, MOD_CTRL | MOD_ALT, MOD_CTRL | MOD_WIN] { assert_eq!(d.key(K8, true, m), PASS, "{m}"); assert_eq!(d.key(K8, false, m), PASS, "{m}"); }
    assert_eq!(d.key(K8, true, MOD_CTRL), Decision { swallow: true, emit: out(K8, MOD_CTRL, true) });
  }
  #[test] fn macro_keys_keep_exactly_their_modifiers_with_num_lock_off_too() { // K4
    let mut d = Decider::new(false); d.set_config(cfg(&[("kp:8", 0, true), ("home", MOD_CTRL, false), ("f13", 0, false)]));
    for (key, m) in [(KeyId::Home, MOD_CTRL | MOD_SHIFT), (KeyId::Home, MOD_CTRL | MOD_ALT), (KeyId::Home, 0), (KeyId::F(13), MOD_SHIFT), (KeyId::F(13), MOD_ALT), (KeyId::F(13), MOD_CTRL)] {
      assert_eq!(d.key(key, true, m), PASS, "{key:?} {m}"); assert_eq!(d.key(key, false, m), PASS, "{key:?} {m}");
    }
    assert_eq!(d.key(KeyId::Home, true, MOD_CTRL), Decision { swallow: true, emit: out(KeyId::Home, MOD_CTRL, true) });
    assert_eq!(d.key(KeyId::F(13), true, 0), Decision { swallow: true, emit: out(KeyId::F(13), 0, true) });
  }
  #[test] fn two_keypad_keys_held_together_are_each_taken_and_reported() { // K5
    let k9 = KeyId::Kp(9);
    let both = || { let mut d = Decider::new(false); d.set_config(cfg(&[("kp:8", 0, true), ("kp:9", 0, true)])); d };
    // 8 down, 9 down, 8 up, 9 up; a repeat of either while it is down is swallowed and not reported.
    let mut d = both();
    assert_eq!(d.key(K8, true, 0), Decision { swallow: true, emit: out(K8, 0, true) });
    assert_eq!(d.key(k9, true, 0), Decision { swallow: true, emit: out(k9, 0, true) });
    assert_eq!(d.key(K8, true, 0), Decision { swallow: true, emit: None }); assert_eq!(d.key(k9, true, 0), Decision { swallow: true, emit: None });
    assert_eq!(d.key(K8, false, 0), Decision { swallow: true, emit: out(K8, 0, false) });
    assert_eq!(d.key(k9, true, 0), Decision { swallow: true, emit: None });
    assert_eq!(d.key(k9, false, 0), Decision { swallow: true, emit: out(k9, 0, false) });
    // 8 down, 9 down, 9 up, 8 up; a second release is nobody's.
    let mut e = both();
    assert_eq!(e.key(K8, true, 0), Decision { swallow: true, emit: out(K8, 0, true) }); assert_eq!(e.key(k9, true, 0), Decision { swallow: true, emit: out(k9, 0, true) });
    assert_eq!(e.key(k9, false, 0), Decision { swallow: true, emit: out(k9, 0, false) }); assert_eq!(e.key(K8, false, 0), Decision { swallow: true, emit: out(K8, 0, false) });
    assert_eq!(e.key(K8, false, 0), PASS); assert_eq!(e.key(k9, false, 0), PASS);
  }
  #[test] fn ctrl_alias_ignores_num_lock() { let mut d = Decider::new(true); d.set_config(cfg(&[("kp:8", 0, true), ("kp:8", MOD_CTRL, false)])); assert_eq!(d.key(K8, true, MOD_CTRL), Decision { swallow: true, emit: out(K8, MOD_CTRL, true) }); assert_eq!(d.key(K8, false, 0), Decision { swallow: true, emit: out(K8, MOD_CTRL, false) }); }
  #[test] fn a_release_pairs_with_its_press() {
    let mut d = Decider::new(false); d.set_config(cfg(&[("kp:8", 0, true)])); d.key(K8, true, 0); d.set_num_lock(true); d.set_config(cfg(&[])); assert_eq!(d.key(K8, false, 0), Decision { swallow: true, emit: out(K8, 0, false) });
    let mut p = Decider::new(true); p.set_config(cfg(&[("kp:8", 0, true)])); p.key(K8, true, 0); p.set_num_lock(false); assert_eq!(p.key(K8, false, 0), Decision { swallow: false, emit: None });
  }
  #[test] fn switch_off_passes_everything() { let mut d = Decider::new(false); let mut c = cfg(&[("kp:8", 0, true), ("kp:8", MOD_CTRL, false)]); c.switch_on = false; d.set_config(c); assert!(!d.key(K8, true, 0).swallow); d.key(K8, false, 0); assert!(!d.key(K8, true, MOD_CTRL).swallow); }
  #[test] fn keys_under_enter_never_leak() {
    let mut d = Decider::new(false); d.set_config(cfg(&[("kp:enter", 0, true), ("kp:8", 0, true)])); let k9 = KeyId::Kp(9);
    assert_eq!(d.key(KeyId::KpEnter, true, 0), Decision { swallow: true, emit: out(KeyId::KpEnter, 0, true) });
    assert_eq!(d.key(k9, true, 0), Decision { swallow: true, emit: out(k9, MOD_ENTER, true) }); assert_eq!(d.key(k9, false, 0), Decision { swallow: true, emit: out(k9, MOD_ENTER, false) });
    assert_eq!(d.key(KeyId::KpEnter, false, 0), Decision { swallow: true, emit: out(KeyId::KpEnter, 0, false) }); assert!(!d.key(k9, true, 0).swallow);
  }
  #[test] fn keys_under_star_never_leak() {
    let mut d = Decider::new(false); d.set_config(cfg(&[("kp:*", 0, true), ("kp:8", 0, true)])); let k9 = KeyId::Kp(9);
    assert_eq!(d.key(KeyId::KpMul, true, 0), Decision { swallow: true, emit: out(KeyId::KpMul, 0, true) });
    assert_eq!(d.key(k9, true, 0), Decision { swallow: true, emit: out(k9, MOD_STAR, true) }); assert_eq!(d.key(k9, false, 0), Decision { swallow: true, emit: out(k9, MOD_STAR, false) });
    assert_eq!(d.key(K8, true, MOD_CTRL), Decision { swallow: true, emit: out(K8, MOD_CTRL | MOD_STAR, true) }); d.key(K8, false, 0);
    assert_eq!(d.key(KeyId::KpMul, false, 0), Decision { swallow: true, emit: out(KeyId::KpMul, 0, false) }); assert!(!d.key(k9, true, 0).swallow);
  }
  #[test] fn the_first_layer_key_held_wins() {
    let mut d = Decider::new(false); d.set_config(cfg(&[("kp:*", 0, true), ("kp:enter", 0, true)])); let k9 = KeyId::Kp(9);
    d.key(KeyId::KpMul, true, 0);
    assert_eq!(d.key(KeyId::KpEnter, true, 0), Decision { swallow: true, emit: out(KeyId::KpEnter, MOD_STAR, true) });
    d.key(KeyId::KpMul, false, 0);
    assert_eq!(d.key(k9, true, 0), PASS); d.key(k9, false, 0); // Enter, pressed under *, started no layer of its own
    d.key(KeyId::KpEnter, false, 0); d.key(KeyId::KpEnter, true, 0);
    assert_eq!(d.key(KeyId::KpMul, true, 0), Decision { swallow: true, emit: out(KeyId::KpMul, MOD_ENTER, true) });
    assert_eq!(d.key(k9, true, 0), Decision { swallow: true, emit: out(k9, MOD_ENTER, true) });
    d.key(KeyId::KpEnter, false, 0); d.key(k9, false, 0);
    assert_eq!(d.key(KeyId::Kp(3), true, 0), PASS); // nor did * pressed under Enter
  }
  #[test] fn a_star_pressed_under_enter_leaves_no_bit_behind() {
    let mut d = Decider::new(false); d.set_config(cfg(&[("kp:*", 0, true), ("kp:enter", 0, true), ("kp:9", 0, true)])); let k9 = KeyId::Kp(9);
    d.key(KeyId::KpEnter, true, 0); d.key(KeyId::KpMul, true, 0); d.key(KeyId::KpEnter, false, 0);
    assert_eq!(d.key(k9, true, 0), Decision { swallow: true, emit: out(k9, 0, true) }); // reported without bit 32
  }
  #[test] fn the_star_layer_ends_with_num_lock_the_switch_and_release_all() {
    let k9 = KeyId::Kp(9);
    let mut d = Decider::new(false); d.set_config(cfg(&[("kp:*", 0, true)])); d.key(KeyId::KpMul, true, 0);
    assert_eq!(d.key(k9, true, 0), Decision { swallow: true, emit: out(k9, MOD_STAR, true) }); d.key(k9, false, 0);
    d.set_num_lock(true); assert_eq!(d.key(k9, true, 0), PASS);
    let mut e = Decider::new(false); e.set_config(cfg(&[("kp:*", 0, true)])); e.key(KeyId::KpMul, true, 0);
    assert_eq!(e.key(k9, true, 0), Decision { swallow: true, emit: out(k9, MOD_STAR, true) }); e.key(k9, false, 0);
    let mut off = cfg(&[("kp:*", 0, true)]); off.switch_on = false; e.set_config(off); assert_eq!(e.key(k9, true, 0), PASS);
    let mut f = Decider::new(false); f.set_config(cfg(&[("kp:*", 0, true)])); f.key(KeyId::KpMul, true, 0);
    assert_eq!(f.key(k9, true, 0), Decision { swallow: true, emit: out(k9, MOD_STAR, true) }); f.key(k9, false, 0);
    assert_eq!(f.release_all(), vec![KeyOut { key: KeyId::KpMul, mods: 0, down: false }]); assert_eq!(f.key(k9, true, 0), PASS);
  }
  // A guard: passes before and after the change.
  #[test] fn a_star_that_is_not_captured_starts_no_layer() {
    let mut d = Decider::new(false); d.set_config(cfg(&[("kp:8", 0, true)]));
    assert_eq!(d.key(KeyId::KpMul, true, 0), PASS); assert_eq!(d.key(KeyId::Kp(9), true, 0), PASS); assert_eq!(d.key(K8, true, 0), Decision { swallow: true, emit: out(K8, 0, true) });
  }
  #[test] fn enter_layer_ends_when_the_switch_turns_off() {
    let mut d = Decider::new(false); d.set_config(cfg(&[("kp:enter", 0, true)])); let k9 = KeyId::Kp(9);
    assert_eq!(d.key(KeyId::KpEnter, true, 0), Decision { swallow: true, emit: out(KeyId::KpEnter, 0, true) });
    let mut off = cfg(&[("kp:enter", 0, true)]); off.switch_on = false; d.set_config(off);
    assert_eq!(d.key(k9, true, 0), Decision { swallow: false, emit: None }); assert_eq!(d.key(k9, false, 0), Decision { swallow: false, emit: None });
    assert_eq!(d.key(KeyId::KpEnter, false, 0), Decision { swallow: true, emit: out(KeyId::KpEnter, 0, false) });
  }
  #[test] fn enter_layer_ends_when_num_lock_comes_on() {
    let mut d = Decider::new(false); d.set_config(cfg(&[("kp:enter", 0, true)])); let k9 = KeyId::Kp(9);
    d.key(KeyId::KpEnter, true, 0); d.set_num_lock(true);
    assert_eq!(d.key(k9, true, 0), Decision { swallow: false, emit: None });
  }
  #[test] fn release_all_ends_every_reported_key_once() {
    let mut d = Decider::new(false); d.set_config(cfg(&[("kp:8", MOD_CTRL, true)])); let k9 = KeyId::Kp(9);
    d.key(K8, true, MOD_CTRL); d.key(k9, true, 0);
    assert_eq!(d.release_all(), vec![KeyOut { key: K8, mods: MOD_CTRL, down: false }]);
    assert_eq!(d.release_all(), vec![]);
    assert_eq!(d.key(K8, false, 0), Decision { swallow: false, emit: None });
    assert_eq!(d.key(k9, false, 0), Decision { swallow: false, emit: None });
  }
  #[test] fn release_all_ends_the_enter_layer() {
    let mut d = Decider::new(false); d.set_config(cfg(&[("kp:enter", 0, true)])); let k9 = KeyId::Kp(9);
    d.key(KeyId::KpEnter, true, 0);
    assert_eq!(d.release_all(), vec![KeyOut { key: KeyId::KpEnter, mods: 0, down: false }]);
    assert_eq!(d.key(k9, true, 0), Decision { swallow: false, emit: None });
    assert_eq!(d.key(KeyId::KpEnter, false, 0), Decision { swallow: false, emit: None });
  }
  #[test] fn config_and_lines_use_the_wire_format() { let c = parse_config(r#"{"switchOn":true,"entries":[{"k":"kp:8","m":1,"nl":false}]}"#).unwrap(); assert!(c.switch_on); assert_eq!(c.entries[0].mods, 1); assert!(parse_config("{").is_err()); assert!(parse_config(r#"{"switchOn":true,"entries":[{"k":"zz","m":0,"nl":true}]}"#).is_err()); assert_eq!(key_line(&KeyOut { key: K8, mods: 0, down: true }), r#"{"k":"kp:8","m":0,"d":true}"#); }
  #[test] fn macro_keys_are_swallowed_with_exactly_their_modifiers_whatever_num_lock_says() { // Review Focus 3
    let mut d = Decider::new(true); d.set_config(cfg(&[("home", MOD_CTRL, false), ("f13", 0, false)]));
    assert_eq!(d.key(KeyId::Home, true, MOD_CTRL), Decision { swallow: true, emit: out(KeyId::Home, MOD_CTRL, true) });
    assert_eq!(d.key(KeyId::Home, false, 0), Decision { swallow: true, emit: out(KeyId::Home, MOD_CTRL, false) });
    assert_eq!(d.key(KeyId::Home, true, 0), PASS); d.key(KeyId::Home, false, 0);
    assert_eq!(d.key(KeyId::Home, true, MOD_CTRL | MOD_SHIFT), PASS); d.key(KeyId::Home, false, 0);
    assert_eq!(d.key(KeyId::F(13), true, 0), Decision { swallow: true, emit: out(KeyId::F(13), 0, true) }); d.key(KeyId::F(13), false, 0);
    assert_eq!(d.key(KeyId::F(13), true, MOD_CTRL), PASS); d.key(KeyId::F(13), false, 0);
    assert_eq!(d.key(KeyId::F(14), true, 0), PASS);
  }
  #[test] fn macro_keys_need_the_keypad_switch() {
    let mut d = Decider::new(false); let mut c = cfg(&[("f13", 0, false)]); c.switch_on = false; d.set_config(c); assert_eq!(d.key(KeyId::F(13), true, 0), PASS);
  }
  #[test] fn a_macro_key_under_a_held_layer_key_is_neither_marked_nor_kept_for_the_layer() { // Review Focus 3
    let mut d = Decider::new(false); d.set_config(cfg(&[("kp:*", 0, true), ("kp:enter", 0, true), ("f13", 0, false)]));
    d.key(KeyId::KpMul, true, 0);
    assert_eq!(d.key(KeyId::F(13), true, 0), Decision { swallow: true, emit: out(KeyId::F(13), 0, true) }); d.key(KeyId::F(13), false, 0);
    assert_eq!(d.key(KeyId::F(14), true, 0), PASS); d.key(KeyId::F(14), false, 0);
    assert_eq!(d.key(KeyId::Kp(9), true, 0), Decision { swallow: true, emit: out(KeyId::Kp(9), MOD_STAR, true) }); // the layer itself is as before
    d.key(KeyId::Kp(9), false, 0); d.key(KeyId::KpMul, false, 0);
    d.key(KeyId::KpEnter, true, 0); assert_eq!(d.key(KeyId::Home, true, MOD_CTRL), PASS); // not in this table: under Enter it still passes
  }
  const QV: u32 = 0x51; const GV: u32 = 0x47; const F12: u32 = 0x7B; const CA: u8 = MOD_CTRL | MOD_ALT;
  const NONE: LetterDecision = LetterDecision { swallow: false, emit: None, armed: None };
  fn lcfg(letters: bool) -> Config { let mut c = cfg(&[("kp:9", 0, true)]); c.letters = letters; c }
  fn armed(num_lock_on: bool) -> Decider { let mut d = Decider::new(num_lock_on); d.set_config(lcfg(true)); d.letter(F12, true, CA); d.letter(F12, false, CA); d }
  #[test] fn ctrl_alt_f12_arms_and_disarms_the_letters_only_with_the_preset_on() {
    let mut d = Decider::new(false); d.set_config(lcfg(false)); assert_eq!(d.letter(F12, true, CA), NONE); d.letter(F12, false, CA);
    d.set_config(lcfg(true));
    assert_eq!(d.letter(F12, true, CA), LetterDecision { swallow: true, emit: None, armed: Some(true) }); assert!(d.letter(F12, false, 0).swallow);
    assert_eq!(d.letter(F12, true, MOD_CTRL), NONE); d.letter(F12, false, 0);
    assert_eq!(d.letter(F12, true, CA).armed, Some(false));
  }
  #[test] fn armed_letters_act_as_keypad_keys_with_their_own_mark_whatever_num_lock_says() {
    let mut d = armed(true);
    assert_eq!(d.letter(QV, true, CA), LetterDecision { swallow: true, emit: out(KeyId::Kp(9), MOD_LETTER, true), armed: None });
    assert_eq!(d.letter(QV, true, CA), LetterDecision { swallow: true, emit: None, armed: None }); // a repeat
    assert_eq!(d.letter(QV, false, 0), LetterDecision { swallow: true, emit: out(KeyId::Kp(9), MOD_LETTER, false), armed: None }); // Ctrl and Alt came up first
    assert_eq!(d.letter(GV, true, CA).emit, out(KeyId::KpMul, MOD_LETTER, true)); d.letter(GV, false, CA);
    assert_eq!(d.letter(QV, true, MOD_CTRL), NONE); d.letter(QV, false, 0);
    assert_eq!(d.letter(0x4A, true, CA), NONE); // J is not one of them
  }
  #[test] fn unarmed_letters_pass_and_the_preset_ends_with_the_switch_while_held_chords_still_end() {
    let mut d = Decider::new(false); d.set_config(lcfg(true)); assert_eq!(d.letter(QV, true, CA), NONE); d.letter(QV, false, CA);
    let mut d = armed(false); d.letter(QV, true, CA);
    let mut off = lcfg(true); off.switch_on = false; assert_eq!(d.set_config(off), Some(false));
    assert_eq!(d.letter(QV, false, 0).emit, out(KeyId::Kp(9), MOD_LETTER, false)); assert_eq!(d.letter(GV, true, CA), NONE);
  }
  #[test] fn release_all_ends_held_letter_chords_and_keeps_them_armed() {
    let mut d = armed(false); d.letter(QV, true, CA);
    assert_eq!(d.release_all(), vec![KeyOut { key: KeyId::Kp(9), mods: MOD_LETTER, down: false }]); assert_eq!(d.letter(QV, false, 0), NONE);
    assert!(d.letter(QV, true, CA).swallow);
  }
  #[test] fn the_letters_of_the_preset() {
    let want = [(0x51, KeyId::Kp(9)), (0x41, KeyId::Kp(8)), (0x57, KeyId::Kp(6)), (0x53, KeyId::Kp(5)), (0x45, KeyId::Kp(3)), (0x44, KeyId::Kp(2)), (0x52, KeyId::KpDot), (0x46, KeyId::Kp(0)),
      (0x54, KeyId::KpEnter), (0x58, KeyId::Kp(4)), (0x5A, KeyId::Kp(1)), (0x43, KeyId::Kp(7)), (0x56, KeyId::KpAdd), (0x42, KeyId::KpSub), (0x47, KeyId::KpMul), (0x48, KeyId::KpDiv)];
    for (vk, k) in want { assert_eq!(letter_key(vk), Some(k), "{vk:#x}"); } assert_eq!(letter_key(0x4A), None); assert_eq!(letter_key(0x7B), None);
    assert!(parse_config(r#"{"switchOn":true,"entries":[],"letters":true}"#).unwrap().letters); assert!(!parse_config(r#"{"switchOn":true,"entries":[]}"#).unwrap().letters);
  }
  // Beyond the plan: the cases where a wrong decision would steal a key from the program in front or
  // leave MiniDJ a press without its release.
  #[test] fn a_letter_that_passed_keeps_passing_when_ctrl_and_alt_come_down_while_it_is_held() {
    let mut d = armed(false);
    assert_eq!(d.letter(QV, true, 0), NONE); // typed, as W, A, S and D are in a game
    assert_eq!(d.letter(QV, true, CA), NONE); // its repeat, once Ctrl and Alt are held as well
    assert_eq!(d.letter(QV, false, CA), NONE); // and its release still reach the program in front
    assert!(d.letter(QV, true, CA).swallow); // a new press is a chord
  }
  #[test] fn two_letter_chords_held_together_each_end_in_either_order() { // K5, for the chords
    let (k9, star) = (KeyId::Kp(9), KeyId::KpMul); let mut d = armed(false);
    assert_eq!(d.letter(QV, true, CA).emit, out(k9, MOD_LETTER, true)); assert_eq!(d.letter(GV, true, CA).emit, out(star, MOD_LETTER, true));
    assert_eq!(d.letter(QV, true, CA), LetterDecision { swallow: true, emit: None, armed: None }); assert_eq!(d.letter(GV, true, CA), LetterDecision { swallow: true, emit: None, armed: None });
    assert_eq!(d.letter(QV, false, CA).emit, out(k9, MOD_LETTER, false)); assert_eq!(d.letter(GV, false, 0).emit, out(star, MOD_LETTER, false));
    assert_eq!(d.letter(QV, true, CA).emit, out(k9, MOD_LETTER, true)); assert_eq!(d.letter(GV, true, CA).emit, out(star, MOD_LETTER, true));
    assert_eq!(d.letter(GV, false, 0).emit, out(star, MOD_LETTER, false)); assert_eq!(d.letter(QV, false, 0).emit, out(k9, MOD_LETTER, false));
    assert_eq!(d.letter(QV, false, 0), NONE); assert_eq!(d.letter(GV, false, 0), NONE); // a second release is nobody's
  }
  #[test] fn a_letter_chord_and_its_own_keypad_key_held_together_stay_apart() {
    let k9 = KeyId::Kp(9); let mut d = armed(false); // keypad 9 is in the table, and Num Lock is off
    assert_eq!(d.key(k9, true, 0), Decision { swallow: true, emit: out(k9, 0, true) });
    assert_eq!(d.letter(QV, true, CA), LetterDecision { swallow: true, emit: out(k9, MOD_LETTER, true), armed: None });
    assert_eq!(d.letter(QV, false, 0).emit, out(k9, MOD_LETTER, false));
    assert_eq!(d.key(k9, false, 0), Decision { swallow: true, emit: out(k9, 0, false) });
  }
  #[test] fn held_ctrl_alt_f12_flips_once_and_disarming_still_ends_a_held_chord() {
    let mut d = armed(false);
    assert_eq!(d.letter(QV, true, CA).emit, out(KeyId::Kp(9), MOD_LETTER, true));
    assert_eq!(d.letter(F12, true, CA), LetterDecision { swallow: true, emit: None, armed: Some(false) });
    assert_eq!(d.letter(F12, true, CA), LetterDecision { swallow: true, emit: None, armed: None }); // its repeat
    assert_eq!(d.letter(F12, false, 0), LetterDecision { swallow: true, emit: None, armed: None });
    assert_eq!(d.letter(QV, true, CA), LetterDecision { swallow: true, emit: None, armed: None }); // Q's repeat: still the chord
    assert_eq!(d.letter(QV, false, 0).emit, out(KeyId::Kp(9), MOD_LETTER, false));
    assert_eq!(d.letter(QV, true, CA), NONE); d.letter(QV, false, 0);
  }
  #[test] fn the_letters_stay_armed_through_a_new_table_and_start_disarmed_when_turned_on_again() {
    let mut d = armed(false);
    assert_eq!(d.set_config(lcfg(true)), None); assert!(d.letter(QV, true, CA).swallow); d.letter(QV, false, 0);
    assert_eq!(d.set_config(lcfg(false)), Some(false)); assert_eq!(d.set_config(lcfg(false)), None);
    assert_eq!(d.set_config(lcfg(true)), None); assert_eq!(d.letter(QV, true, CA), NONE);
  }
  #[test] fn the_hook_hands_over_every_preset_key_and_reads_modifiers_only_for_a_new_press_while_the_chords_are_on() {
    // The whole-step review, M-4: every press of the preset's keys is remembered, but no modifier is read while the chords are off.
    let mut d = Decider::new(false); d.set_config(lcfg(false));
    assert!(d.wants_letter(QV) && d.wants_letter(GV) && d.wants_letter(F12)); assert!(!d.wants_letter(0x4A) && !d.wants_letter(0x7A)); // J, F11
    assert!(!d.letter_reads_mods(QV, true) && !d.letter_reads_mods(F12, true)); // the preset off
    let mut off = lcfg(true); off.switch_on = false; d.set_config(off); assert!(!d.letter_reads_mods(QV, true) && !d.letter_reads_mods(F12, true)); // R-p8
    d.set_config(lcfg(true));
    assert!(d.letter_reads_mods(QV, true) && d.letter_reads_mods(F12, true) && !d.letter_reads_mods(QV, false));
    d.letter(QV, true, 0); assert!(!d.letter_reads_mods(QV, true)); d.letter(QV, false, 0); assert!(d.letter_reads_mods(QV, true)); // a repeat is not read
    let mut d = armed(false); d.letter(QV, true, CA); d.set_config(lcfg(false)); // the preset off, the keypad switch still on
    assert_eq!(d.letter(QV, false, 0).emit, out(KeyId::Kp(9), MOD_LETTER, false));
    assert_eq!(letters_line(true), r#"{"lettersArmed":true}"#); assert_eq!(letters_line(false), r#"{"lettersArmed":false}"#);
  }
  #[test] fn a_letter_or_f12_pressed_while_the_chords_are_off_keeps_passing_however_the_preset_changes_while_it_is_held() { // M-4
    for preset_off in [true, false] {
      let off = |d: &mut Decider| { if preset_off { d.set_config(lcfg(false)); } else { let mut c = lcfg(true); c.switch_on = false; d.set_config(c); } };
      // A letter held from before the preset came on, then Ctrl+Alt+F12 arming it, then Ctrl and Alt with the letter's repeat.
      let mut d = Decider::new(false); off(&mut d);
      assert_eq!(d.letter(QV, true, 0), NONE, "{preset_off}"); // as the hook gives it: no modifiers read
      d.set_config(lcfg(true)); assert_eq!(d.letter(F12, true, CA).armed, Some(true)); d.letter(F12, false, 0);
      assert_eq!(d.letter(QV, true, CA), NONE, "{preset_off}"); // its repeat is no chord
      assert_eq!(d.letter(QV, false, CA), NONE, "{preset_off}"); // and its release reaches the program in front
      assert!(d.letter(QV, true, CA).swallow); d.letter(QV, false, 0); // a new press is a chord
      // F12 held from before: its repeat with Ctrl and Alt neither arms nor disarms, and its release passes.
      let mut d = Decider::new(false); off(&mut d);
      assert_eq!(d.letter(F12, true, 0), NONE); d.set_config(lcfg(true));
      assert_eq!(d.letter(F12, true, CA), NONE, "{preset_off}"); assert_eq!(d.letter(F12, false, CA), NONE, "{preset_off}");
      assert_eq!(d.letter(F12, true, CA).armed, Some(true));
    }
  }
  #[test] fn a_release_all_keeps_a_letter_that_passed_so_its_release_still_passes() { // M-4
    let mut d = armed(false);
    assert_eq!(d.letter(QV, true, 0), NONE); assert_eq!(d.letter(GV, true, CA).emit, out(KeyId::KpMul, MOD_LETTER, true));
    assert_eq!(d.release_all(), vec![KeyOut { key: KeyId::KpMul, mods: MOD_LETTER, down: false }]); // the chord ends; the passed letter stays
    assert_eq!(d.letter(QV, true, CA), NONE); assert_eq!(d.letter(QV, false, CA), NONE);
    assert_eq!(d.letter(GV, false, 0), NONE); // the chord's release was given already, and its key-up passes
  }

  /// A small, fixed random source for the randomized check below.
  struct Rng(u64);
  impl Rng {
    fn next(&mut self) -> u64 { self.0 ^= self.0 << 13; self.0 ^= self.0 >> 7; self.0 ^= self.0 << 17; self.0 }
    fn below(&mut self, n: u64) -> u64 { self.next() % n }
    fn chance(&mut self, pct: u64) -> bool { self.below(100) < pct }
  }
  #[derive(Clone, Copy, PartialEq, Eq, Hash, Debug)] enum Phys { Key(KeyId), Vk(u32) }

  /// Drives the decider as the hook does, after the whole-step review's fuzz: keypad and macro keys through `key`, the preset's
  /// letters and F12 through `letter` (with modifiers only where `letter_reads_mods` says), a configuration that turns the
  /// switch off releasing everything first (as `configure` does), Num Lock, and release-all (a desktop switch). It checks that
  /// every reported press gets exactly one release with the same key and modifiers, nothing passed is reported, nothing stays
  /// reported once every key is up, and a press the program in front received never has its release swallowed: for the
  /// preset's keys always (M-4); for keypad keys except after a release-all forgot them (older than this step, not judged).
  #[test] fn a_randomized_check_pairs_every_press_and_never_swallows_the_release_of_a_letter_that_passed() {
    const KEYPAD: [KeyId; 16] = [KeyId::Kp(0), KeyId::Kp(1), KeyId::Kp(2), KeyId::Kp(3), KeyId::Kp(4), KeyId::Kp(5), KeyId::Kp(6), KeyId::Kp(7),
      KeyId::Kp(8), KeyId::Kp(9), KeyId::KpDot, KeyId::KpDiv, KeyId::KpMul, KeyId::KpSub, KeyId::KpAdd, KeyId::KpEnter];
    let config = |r: &mut Rng| -> Config {
      let mut entries: Vec<Entry> = KEYPAD.iter().filter(|_| r.chance(60)).map(|&key| Entry { key, mods: 0, num_lock_off: true }).collect();
      if r.chance(50) {
        let plain: Vec<KeyId> = entries.iter().map(|e| e.key).collect();
        entries.extend(plain.into_iter().map(|key| Entry { key, mods: MOD_CTRL, num_lock_off: false }));
        if r.chance(70) { entries.push(Entry { key: KeyId::Home, mods: MOD_CTRL, num_lock_off: false }); }
        for n in 13..=15u8 { if r.chance(60) { entries.push(Entry { key: KeyId::F(n), mods: 0, num_lock_off: false }); } }
      }
      Config { switch_on: r.chance(85), entries, letters: r.chance(60) }
    };
    let mut phys: Vec<Phys> = KEYPAD.iter().map(|k| Phys::Key(*k)).collect();
    phys.extend([Phys::Key(KeyId::Home), Phys::Key(KeyId::F(13)), Phys::Key(KeyId::F(14)), Phys::Key(KeyId::F(15))]);
    phys.extend([b'Q', b'A', b'G', b'T', b'W', b'K'].iter().map(|c| Phys::Vk(u32::from(*c))));
    phys.push(Phys::Vk(F12));
    type Reported = HashMap<Phys, KeyOut>;
    type Cleared = std::collections::HashSet<Phys>;
    /// One reported line: a press must be new, a release must match its press.
    fn check(seed: u64, emit: Option<KeyOut>, src: Phys, reported: &mut Reported, reports: &mut u64) {
      let Some(o) = emit else { return };
      *reports += 1;
      if o.down { assert!(reported.insert(src, o).is_none(), "seed {seed}: a second press reported for {src:?}"); }
      else {
        let had = reported.remove(&src).unwrap_or_else(|| panic!("seed {seed}: a release with no press for {src:?}"));
        assert_eq!((had.key, had.mods), (o.key, o.mods), "seed {seed}: a release unlike its press for {src:?}");
      }
    }
    /// A release-all, as a desktop switch or a configuration turning the switch off brings it: the keypad keys held are forgotten.
    fn released_all(seed: u64, d: &mut Decider, down: &HashMap<Phys, bool>, cleared: &mut Cleared, reported: &mut Reported, reports: &mut u64) {
      for k in down.keys() { if matches!(k, Phys::Key(_)) { cleared.insert(*k); } }
      for o in d.release_all() {
        let src = *reported.iter().find(|(_, v)| v.key == o.key && v.mods == o.mods).map(|(k, _)| k).expect("a release for something not reported");
        check(seed, Some(o), src, reported, reports);
      }
    }
    /// One key event, as the hook hands it over.
    fn event(d: &mut Decider, p: Phys, go_down: bool, mods: u8) -> (bool, Option<KeyOut>) {
      match p {
        Phys::Key(k) => { let x = d.key(k, go_down, mods); (x.swallow, x.emit) }
        Phys::Vk(vk) => {
          // Every key of the preset is handed over; any other letter (K here) passes the hook untouched.
          assert_eq!(d.wants_letter(vk), vk == F12 || letter_key(vk).is_some(), "{vk:#x}");
          if !d.wants_letter(vk) { return (false, None); }
          let given = if d.letter_reads_mods(vk, go_down) { mods } else { 0 };
          let x = d.letter(vk, go_down, given); (x.swallow, x.emit)
        }
      }
    }
    let (mut presses, mut reports) = (0u64, 0u64);
    for seed in 1..=60u64 {
      let mut r = Rng(0x9E37_79B9_7F4A_7C15 ^ seed.wrapping_mul(0x2545_F491_4F6C_DD1D));
      let mut d = Decider::new(r.chance(50)); let c = config(&mut r); d.set_config(c);
      let mut down: HashMap<Phys, bool> = HashMap::new(); // whether its press reached the program in front
      let mut cleared = Cleared::new();
      let mut reported = Reported::new();
      let mut mods = 0u8;
      for _ in 0..20_000 {
        let roll = r.below(1000);
        if roll < 15 {
          let c = config(&mut r);
          if !c.switch_on { released_all(seed, &mut d, &down, &mut cleared, &mut reported, &mut reports); }
          d.set_config(c);
        } else if roll < 20 {
          d.set_num_lock(r.chance(50));
        } else if roll < 23 {
          released_all(seed, &mut d, &down, &mut cleared, &mut reported, &mut reports);
        } else if roll < 120 {
          let bit = [MOD_CTRL, MOD_ALT, MOD_SHIFT, MOD_WIN][r.below(4) as usize];
          if r.chance(if bit == MOD_WIN { 20 } else { 50 }) { mods |= bit; } else { mods &= !bit; }
        } else {
          let p = phys[r.below(phys.len() as u64) as usize];
          let is_down = down.contains_key(&p);
          let go_down = if is_down { r.chance(40) } else { true }; // a repeat, or the release
          let (swallow, emit) = event(&mut d, p, go_down, mods);
          assert!(emit.is_none() || swallow, "seed {seed}: reported but passed: {p:?}");
          check(seed, emit, p, &mut reported, &mut reports);
          if go_down {
            if !is_down { presses += 1; down.insert(p, !swallow); }
          } else {
            let passed = down.remove(&p).unwrap();
            let was_cleared = cleared.remove(&p);
            // Keypad keys a release-all forgot can lose a key-up: the class older than this step, not judged here.
            assert!(!(passed && swallow) || (matches!(p, Phys::Key(_)) && was_cleared), "seed {seed}: the program in front got {p:?} down but its release was swallowed");
          }
        }
      }
      for p in down.keys().copied().collect::<Vec<_>>() {
        let (swallow, emit) = event(&mut d, p, false, mods);
        let passed = down.remove(&p).unwrap();
        assert!(!(passed && swallow) || (matches!(p, Phys::Key(_)) && cleared.contains(&p)), "seed {seed} (at the end): {p:?} stuck in the program in front");
        check(seed, emit, p, &mut reported, &mut reports);
      }
      assert!(reported.is_empty(), "seed {seed}: left reported once every key was up: {reported:?}");
    }
    assert!(presses > 300_000 && reports > 100_000, "{presses} presses, {reports} lines"); // about 400,000 and 140,000
  }
}
