//! `audio cable status|on|off|volume-full`: the virtual cable's two endpoints.

use super::endpoints::{self, Endpoint};
use super::policy::PolicyConfig;
use super::{Context, HelperError, Result};
use crate::cli::CableOp;
use serde_json::{json, Value};
use windows::Win32::Media::Audio::Endpoints::IAudioEndpointVolume;
use windows::Win32::Media::Audio::{eCapture, eRender, IMMDeviceEnumerator};
use windows::Win32::System::Com::CLSCTX_ALL;

/// The cable's playback and recording endpoints, in any state.
pub struct Cable {
    pub render: Option<Endpoint>,
    pub capture: Option<Endpoint>,
}

impl Cable {
    pub fn find(en: &IMMDeviceEnumerator, matcher: &str) -> Result<Cable> {
        let pick = |list: Vec<Endpoint>| list.into_iter().find(|e| e.name.contains(matcher));
        Ok(Cable {
            render: pick(endpoints::list_all(en, eRender)?),
            capture: pick(endpoints::list_all(en, eCapture)?),
        })
    }

    pub fn present(&self) -> bool { self.render.is_some() && self.capture.is_some() }

    fn sides(&self) -> impl Iterator<Item = &Endpoint> { self.render.iter().chain(self.capture.iter()) }

    fn json(&self) -> Value {
        json!({
            "present": self.present(),
            "render": self.render.as_ref().map(Endpoint::json),
            "capture": self.capture.as_ref().map(Endpoint::json),
        })
    }
}

fn volume_full(endpoint: &Endpoint) -> Result<()> {
    // SAFETY: plain COM calls on a live device; a null event context is allowed.
    unsafe {
        let volume: IAudioEndpointVolume = endpoint.device.Activate(CLSCTX_ALL, None).context("Activate IAudioEndpointVolume")?;
        volume.SetMasterVolumeLevelScalar(1.0, std::ptr::null()).context("SetMasterVolumeLevelScalar")?;
        volume.SetMute(false, std::ptr::null()).context("SetMute")?;
    }
    Ok(())
}

pub fn run(op: CableOp, matcher: &str) -> Result<Value> {
    let en = endpoints::enumerator()?;
    let cable = Cable::find(&en, matcher)?;
    // `on`, `off` and `volume-full` act on whichever sides exist, so `off` silences as much as it can;
    // with neither side there is nothing to do.
    if cable.render.is_none() && cable.capture.is_none() {
        return Err(HelperError::CableMissing(cable.json()));
    }
    match op {
        CableOp::Status => {}
        CableOp::On | CableOp::Off => {
            let policy = PolicyConfig::new()?;
            for side in cable.sides() {
                policy.set_enabled(&side.id, op == CableOp::On)?;
            }
        }
        CableOp::VolumeFull => {
            for side in cable.sides() {
                volume_full(side)?;
            }
        }
    }
    let after = if op == CableOp::Status { cable } else { Cable::find(&en, matcher)? };
    // Every operation reports a cable that is missing, or missing a side, the same way: exit 3.
    if after.present() { Ok(after.json()) } else { Err(HelperError::CableMissing(after.json())) }
}
