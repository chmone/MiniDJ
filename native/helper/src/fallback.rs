//! Choosing a default device to use instead of the cable (portable, so it is tested everywhere).

/// The id of the first active device whose name does not contain `cable_match`.
/// Each device is `(id, friendly name, active)`.
pub fn choose_fallback(devices: &[(String, String, bool)], cable_match: &str) -> Option<String> {
    devices
        .iter()
        .find(|(_, name, active)| *active && !name.contains(cable_match))
        .map(|(id, _, _)| id.clone())
}

/// Which of the cable's endpoints of one direction to use: the first whose name starts with `usual`
/// (VB-CABLE's own `CABLE Input` / `CABLE Output`), otherwise the first one.
pub fn pick_side(names: &[&str], usual: &str) -> Option<usize> {
    if names.is_empty() {
        return None;
    }
    Some(names.iter().position(|n| n.starts_with(usual)).unwrap_or(0))
}

#[cfg(test)] mod tests { use super::*;
  #[test] fn falls_back_to_the_first_active_non_cable_device() {
    let d = vec![("a".to_string(), "CABLE Input (VB-Audio Virtual Cable)".to_string(), true), ("b".to_string(), "Headset".to_string(), false), ("c".to_string(), "Speakers (Realtek)".to_string(), true)];
    assert_eq!(choose_fallback(&d, "VB-Audio Virtual Cable"), Some("c".to_string()));
    assert_eq!(choose_fallback(&d[..2], "VB-Audio Virtual Cable"), None);
  }
  #[test] fn picks_the_usual_cable_side_over_extra_endpoints() {
    assert_eq!(pick_side(&["CABLE In 16ch (VB-Audio Virtual Cable)", "CABLE Input (VB-Audio Virtual Cable)"], "CABLE Input"), Some(1));
    assert_eq!(pick_side(&["CABLE Input (VB-Audio Virtual Cable)", "CABLE In 16ch (VB-Audio Virtual Cable)"], "CABLE Input"), Some(0));
    assert_eq!(pick_side(&["CABLE In 16ch (VB-Audio Virtual Cable)"], "CABLE Input"), Some(0));
    assert_eq!(pick_side(&[], "CABLE Input"), None);
  }
}
