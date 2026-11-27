//! Choosing a default device to use instead of the cable (portable, so it is tested everywhere).

/// The id of the first active device whose name does not contain `cable_match`.
/// Each device is `(id, friendly name, active)`.
pub fn choose_fallback(devices: &[(String, String, bool)], cable_match: &str) -> Option<String> {
    devices
        .iter()
        .find(|(_, name, active)| *active && !name.contains(cable_match))
        .map(|(id, _, _)| id.clone())
}

#[cfg(test)] mod tests { use super::*;
  #[test] fn falls_back_to_the_first_active_non_cable_device() {
    let d = vec![("a".to_string(), "CABLE Input (VB-Audio Virtual Cable)".to_string(), true), ("b".to_string(), "Headset".to_string(), false), ("c".to_string(), "Speakers (Realtek)".to_string(), true)];
    assert_eq!(choose_fallback(&d, "VB-Audio Virtual Cable"), Some("c".to_string()));
    assert_eq!(choose_fallback(&d[..2], "VB-Audio Virtual Cable"), None);
  }
}
