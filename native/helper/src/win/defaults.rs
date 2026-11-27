//! `audio defaults snapshot|restore|avoid-cable` and `audio default-set`.

pub use crate::fallback::choose_fallback;

use crate::steps::try_all;
use super::endpoints::{self, Endpoint};
use super::policy::PolicyConfig;
use super::{HelperError, Result};
use serde_json::{json, Map, Value};
use windows::Win32::Media::Audio::{
    eCapture, eCommunications, eConsole, eMultimedia, eRender, EDataFlow, ERole, IMMDeviceEnumerator, DEVICE_STATE_ACTIVE,
};

const FLOWS: [(&str, EDataFlow); 2] = [("render", eRender), ("capture", eCapture)];
const ROLES: [(&str, ERole); 3] = [("console", eConsole), ("multimedia", eMultimedia), ("communications", eCommunications)];

/// `{"console":<id|null>,"multimedia":…,"communications":…}` for one direction.
fn current_defaults(en: &IMMDeviceEnumerator, flow: EDataFlow) -> Result<Map<String, Value>> {
    let mut roles = Map::new();
    for (role_key, role) in ROLES {
        roles.insert(role_key.into(), json!(endpoints::default_id(en, flow, role)?));
    }
    Ok(roles)
}

pub fn snapshot(file: &str) -> Result<Value> {
    let en = endpoints::enumerator()?;
    let mut out = Map::new();
    for (flow_key, flow) in FLOWS {
        out.insert(flow_key.into(), Value::Object(current_defaults(&en, flow)?));
    }
    std::fs::write(file, Value::Object(out).to_string()).map_err(|e| HelperError::Other(format!("writing {file}: {e}")))?;
    Ok(json!({ "ok": true }))
}

pub fn restore(file: &str) -> Result<Value> {
    let text = std::fs::read_to_string(file).map_err(|e| HelperError::Other(format!("reading {file}: {e}")))?;
    let saved: Value = serde_json::from_str(&text).map_err(|e| HelperError::Other(format!("{file}: {e}")))?;
    let en = endpoints::enumerator()?;
    let policy = PolicyConfig::new()?;
    let mut restored = Vec::new();
    // Every role in both directions is tried before the first failure is reported.
    try_all(FLOWS, |(flow_key, flow)| -> Result<()> {
        let active = endpoints::list(&en, flow, DEVICE_STATE_ACTIVE)?;
        try_all(ROLES, |(role_key, role)| -> Result<()> {
            let Some(wanted) = saved[flow_key][role_key].as_str() else { return Ok(()) };
            let current = endpoints::default_id(&en, flow, role)?;
            if current.as_deref() != Some(wanted) && active.iter().any(|e| e.id == wanted) {
                policy.set_default(wanted, role)?;
                restored.push(format!("{flow_key}.{role_key}"));
            }
            Ok(())
        })
    })?;
    Ok(json!({ "restored": restored }))
}

pub fn avoid_cable(matcher: &str) -> Result<Value> {
    let en = endpoints::enumerator()?;
    let policy = PolicyConfig::new()?;
    let mut changed = Vec::new();
    let mut fallback_name: Option<String> = None;
    // Every role in both directions is tried before the first failure is reported, so one refusal
    // does not leave the other roles on the cable.
    try_all(FLOWS, |(flow_key, flow)| -> Result<()> {
        let all = endpoints::list_all(&en, flow)?;
        let candidates: Vec<(String, String, bool)> = all.iter().map(|e| (e.id.clone(), e.name.clone(), e.active())).collect();
        let fallback: Option<&Endpoint> =
            choose_fallback(&candidates, matcher).and_then(|id| all.iter().find(|e| e.id == id));
        if flow == eRender {
            // Only the playback side decides `fallback`: null means there are no speakers to fall back to.
            fallback_name = fallback.map(|f| f.name.clone());
        }
        try_all(ROLES, |(role_key, role)| -> Result<()> {
            let Some(current) = endpoints::default_id(&en, flow, role)? else { return Ok(()) };
            if !all.iter().any(|e| e.id == current && e.name.contains(matcher)) {
                return Ok(());
            }
            if let Some(f) = fallback {
                policy.set_default(&f.id, role)?;
                changed.push(format!("{flow_key}.{role_key}"));
            }
            Ok(())
        })
    })?;
    Ok(json!({ "changed": changed, "fallback": fallback_name }))
}

pub fn default_set(matcher: &str) -> Result<Value> {
    let en = endpoints::enumerator()?;
    let active = endpoints::list(&en, eRender, DEVICE_STATE_ACTIVE)?;
    let target = endpoints::find(&active, matcher)
        .ok_or_else(|| HelperError::Other(format!("no active playback device matches {matcher}")))?;
    let policy = PolicyConfig::new()?;
    for (_, role) in ROLES {
        policy.set_default(&target.id, role)?;
    }
    Ok(json!({ "ok": true }))
}
