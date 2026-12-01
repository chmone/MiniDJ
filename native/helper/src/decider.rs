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

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub struct Entry { pub key: KeyId, pub mods: u8, pub num_lock_off: bool }

#[derive(Clone, Debug, PartialEq, Eq)]
pub struct Config { pub switch_on: bool, pub entries: Vec<Entry> }

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub struct KeyOut { pub key: KeyId, pub mods: u8, pub down: bool }

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub struct Decision { pub swallow: bool, pub emit: Option<KeyOut> }

const PASS: Decision = Decision { swallow: false, emit: None };

/// What happened at the press of a key that is still down: the release repeats it.
#[derive(Clone, Copy)]
struct Pressed { swallow: bool, emitted_mods: Option<u8> }

pub struct Decider {
    config: Config,
    num_lock_on: bool,
    down: HashMap<KeyId, Pressed>,
    enter_swallowed: bool,
    star_swallowed: bool,
}

impl Decider {
    pub fn new(num_lock_on: bool) -> Self {
        Decider {
            config: Config { switch_on: false, entries: Vec::new() },
            num_lock_on,
            down: HashMap::new(),
            enter_swallowed: false,
            star_swallowed: false,
        }
    }

    pub fn set_config(&mut self, c: Config) { self.config = c; }

    /// Returns true when the state changed.
    pub fn set_num_lock(&mut self, on: bool) -> bool {
        let changed = self.num_lock_on != on;
        self.num_lock_on = on;
        changed
    }

    fn applies(&self, key: KeyId, mods: u8) -> bool {
        self.config.switch_on
            && self.config.entries.iter().any(|e| {
                e.key == key && e.mods == mods && (!e.num_lock_off || !self.num_lock_on)
            })
    }

    /// Forgets every held key and the Enter and `*` layers, for when key-ups may have been lost.
    /// Returns a release for each held key that was reported, with the modifiers of its press.
    pub fn release_all(&mut self) -> Vec<KeyOut> {
        self.enter_swallowed = false;
        self.star_swallowed = false;
        self.down
            .drain()
            .filter_map(|(key, p)| p.emitted_mods.map(|mods| KeyOut { key, mods, down: false }))
            .collect()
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
        // The layers hold keypad keys only, while the keypad is armed: a macro key is swallowed by
        // its own table entry or not at all, and never marked with a layer's bit.
        let layered = key.is_keypad() && self.config.switch_on && !self.num_lock_on;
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
}

#[derive(Deserialize)]
struct WireEntry { k: String, m: u8, nl: bool }

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
struct WireConfig { switch_on: bool, entries: Vec<WireEntry> }

pub fn parse_config(json_line: &str) -> Result<Config, String> {
    let w: WireConfig = serde_json::from_str(json_line).map_err(|e| e.to_string())?;
    let mut entries = Vec::with_capacity(w.entries.len());
    for e in w.entries {
        let key = KeyId::parse(&e.k).ok_or_else(|| format!("unknown key {}", e.k))?;
        entries.push(Entry { key, mods: e.m, num_lock_off: e.nl });
    }
    Ok(Config { switch_on: w.switch_on, entries })
}

pub fn key_line(out: &KeyOut) -> String {
    format!(r#"{{"k":"{}","m":{},"d":{}}}"#, out.key.name(), out.mods, out.down)
}

#[cfg(test)] mod tests { use super::*;
  fn cfg(e: &[(&str, u8, bool)]) -> Config { Config { switch_on: true, entries: e.iter().map(|(k, m, nl)| Entry { key: KeyId::parse(k).unwrap(), mods: *m, num_lock_off: *nl }).collect() } }
  fn out(k: KeyId, m: u8, d: bool) -> Option<KeyOut> { Some(KeyOut { key: k, mods: m, down: d }) }
  const K8: KeyId = KeyId::Kp(8);
  #[test] fn bound_keys_are_swallowed_only_when_armed() {
    let mut d = Decider::new(false); d.set_config(cfg(&[("kp:8", 0, true)]));
    assert_eq!(d.key(K8, true, 0), Decision { swallow: true, emit: out(K8, 0, true) });
    assert_eq!(d.key(K8, true, 0), Decision { swallow: true, emit: None });
    assert_eq!(d.key(K8, false, 0), Decision { swallow: true, emit: out(K8, 0, false) });
    d.set_num_lock(true); assert_eq!(d.key(K8, true, 0), Decision { swallow: false, emit: None }); assert_eq!(d.key(K8, false, 0), Decision { swallow: false, emit: None });
  }
  #[test] fn unbound_and_modified_keys_pass() { let mut d = Decider::new(false); d.set_config(cfg(&[("kp:8", 0, true)])); assert!(!d.key(KeyId::KpDiv, true, 0).swallow); assert!(!d.key(K8, true, MOD_SHIFT).swallow); d.key(K8, false, MOD_SHIFT); assert!(!d.key(K8, true, MOD_CTRL).swallow); }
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
}
