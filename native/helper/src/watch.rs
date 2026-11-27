//! The guard's watchdog state machine. Time and file contents are passed in, so it is pure.

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum Fire { Heartbeat, Parent }

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum Beat { Alive, Stale, Stop }

pub struct Watch {
    timeout_ms: u64,
    last_alive_ms: u64,
    last_text: Option<String>,
    fired: bool,
}

impl Watch {
    pub fn new(now_ms: u64, timeout_ms: u64) -> Self {
        Watch { timeout_ms, last_alive_ms: now_ms, last_text: None, fired: false }
    }

    /// Classify the beat file's current text. Only a changed `ok <n>` counts as alive.
    pub fn beat(&mut self, file_text: &str, now_ms: u64) -> Beat {
        let changed = self.last_text.as_deref() != Some(file_text);
        if changed {
            self.last_text = Some(file_text.to_string());
        }
        if file_text == "stop" {
            Beat::Stop
        } else if file_text.starts_with("ok ") && changed {
            self.last_alive_ms = now_ms;
            Beat::Alive
        } else {
            Beat::Stale
        }
    }

    pub fn tick(&mut self, now_ms: u64) -> Option<Fire> {
        if !self.fired && now_ms.saturating_sub(self.last_alive_ms) > self.timeout_ms {
            self.fired = true;
            return Some(Fire::Heartbeat);
        }
        None
    }

    pub fn parent_gone(&mut self) -> Option<Fire> {
        if self.fired {
            return None;
        }
        self.fired = true;
        Some(Fire::Parent)
    }
}

#[cfg(test)] mod tests { use super::*;
  #[test] fn fresh_ok_beats_keep_it_quiet() { let mut w = Watch::new(0, 3000); assert_eq!(w.beat("ok 1", 1000), Beat::Alive); assert_eq!(w.beat("ok 2", 2000), Beat::Alive); assert_eq!(w.tick(4999), None); assert_eq!(w.tick(5001), Some(Fire::Heartbeat)); assert_eq!(w.tick(9000), None); }
  #[test] fn a_frozen_or_unhealthy_app_does_not_count() { let mut w = Watch::new(0, 3000); w.beat("ok 1", 500); assert_eq!(w.beat("ok 1", 2500), Beat::Stale); assert_eq!(w.beat("bad 2", 2600), Beat::Stale); assert_eq!(w.beat("", 2700), Beat::Stale); assert_eq!(w.tick(3499), None); assert_eq!(w.tick(3501), Some(Fire::Heartbeat)); }
  #[test] fn a_dead_parent_fires_once_and_stop_is_recognised() { let mut w = Watch::new(0, 3000); assert_eq!(w.parent_gone(), Some(Fire::Parent)); assert_eq!(w.parent_gone(), None); assert_eq!(w.tick(99999), None); let mut v = Watch::new(0, 3000); assert_eq!(v.beat("stop", 10), Beat::Stop); }
}
