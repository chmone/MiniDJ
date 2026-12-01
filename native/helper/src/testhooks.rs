//! The helper's test hooks (portable, so they are tested everywhere). Like the app's, each counts only
//! in a test run (MINIDJ_TEST=1): outside one, the helper takes no test setting from its environment
//! and refuses every `test` command.

/// The longest stall a test may ask for: ten minutes.
const MAX_STALL_MS: u64 = 600_000;

/// How long `audio cable off` waits before it switches the cable off, as a helper stuck in Windows'
/// sound service would: `Some(n)` only when `test` (MINIDJ_TEST) is "1" and `stall`
/// (MINIDJ_TEST_STALL_CABLE_OFF_MS) is a whole number of milliseconds from 1 to 600000.
pub fn stall_ms(test: Option<&str>, stall: Option<&str>) -> Option<u64> {
    if test != Some("1") {
        return None;
    }
    let ms: u64 = stall?.parse().ok()?;
    (1..=MAX_STALL_MS).contains(&ms).then_some(ms)
}

/// What `test freeze` answers outside a test run, having touched nothing.
pub const FREEZE_REFUSED: &str = "test freeze runs only in a test run (MINIDJ_TEST=1)";

/// Why `test freeze` must not run: `None` only when `test` (MINIDJ_TEST) is "1".
pub fn freeze_refusal(test: Option<&str>) -> Option<&'static str> {
    (test != Some("1")).then_some(FREEZE_REFUSED)
}

/// Why the test command `test <name>` must not run: `None` only when `test` (MINIDJ_TEST) is "1"; otherwise
/// `test <name> runs only in a test run (MINIDJ_TEST=1)`, which is what it answers, having touched nothing. Every test
/// command (a tone, a recording, a keyboard hook that prints every key, synthetic key presses, a freeze) is a test hook:
/// a normal install never runs one.
pub fn test_refusal(name: &str, test: Option<&str>) -> Option<String> {
    (test != Some("1")).then(|| format!("test {name} runs only in a test run (MINIDJ_TEST=1)"))
}

#[cfg(test)] mod tests { use super::*;
  #[test] fn the_stall_counts_only_in_a_test_run() {
    assert_eq!(stall_ms(Some("1"), Some("90000")), Some(90000));
    assert_eq!(stall_ms(None, Some("90000")), None); assert_eq!(stall_ms(Some("0"), Some("90000")), None); assert_eq!(stall_ms(Some("true"), Some("90000")), None);
    for bad in ["0", "-5", "600001", "1.5", "x", ""] { assert_eq!(stall_ms(Some("1"), Some(bad)), None, "{bad}"); }
    assert_eq!(stall_ms(Some("1"), None), None); assert_eq!(stall_ms(Some("1"), Some("600000")), Some(600000));
  }
  #[test] fn freezing_is_refused_outside_a_test_run() {
    assert_eq!(freeze_refusal(Some("1")), None);
    for v in [None, Some("0"), Some("true"), Some(""), Some(" 1")] { assert_eq!(freeze_refusal(v), Some(FREEZE_REFUSED), "{v:?}"); }
    assert_eq!(FREEZE_REFUSED, "test freeze runs only in a test run (MINIDJ_TEST=1)");
  }
  #[test] fn every_test_command_is_refused_outside_a_test_run_with_its_own_name() {
    for name in ["tone", "listen", "gaps", "witness", "sendkeys", "muted-capture", "freeze"] {
      assert_eq!(test_refusal(name, Some("1")), None, "{name}");
      for v in [None, Some("0"), Some("true"), Some(""), Some(" 1"), Some("1 ")] {
        assert_eq!(test_refusal(name, v), Some(format!("test {name} runs only in a test run (MINIDJ_TEST=1)")), "{name} {v:?}");
      }
    }
    // test freeze's own message is unchanged.
    assert_eq!(test_refusal("freeze", None).as_deref(), Some(FREEZE_REFUSED));
  }
}
