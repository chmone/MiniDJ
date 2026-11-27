//! `audio cable status|on|off|volume-full`: the virtual cable's two endpoints.

use super::endpoints::{self, Endpoint};
use super::policy::PolicyConfig;
use super::{Context, HelperError, Result};
use crate::cli::CableOp;
use crate::steps::try_all;
use serde_json::{json, Value};
use windows::Win32::Media::Audio::Endpoints::IAudioEndpointVolume;
use windows::Win32::Media::Audio::{eCapture, eRender, IMMDeviceEnumerator, DEVICE_STATE_DISABLED};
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

    pub fn json(&self) -> Value {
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
    let mut cable = Cable::find(&en, matcher)?;
    // With neither side there is nothing to do.
    if cable.render.is_none() && cable.capture.is_none() {
        return Err(HelperError::CableMissing(cable.json()));
    }
    // Every operation acts on whichever sides exist. `off` and `volume-full` try every side before
    // reporting the first failure, so `off` silences as much as it can.
    let after = match op {
        CableOp::Status => cable,
        CableOp::On => {
            let policy = PolicyConfig::new()?;
            for side in cable.sides() {
                policy.set_enabled(&side.id, true)?;
            }
            Cable::find(&en, matcher)?
        }
        CableOp::Off => {
            let policy = PolicyConfig::new()?;
            try_all(cable.sides(), |side| policy.set_enabled(&side.id, false))?;
            // Every side is off; if the re-read fails, report the earlier status with the sides disabled.
            match Cable::find(&en, matcher) {
                Ok(fresh) => fresh,
                Err(_) => {
                    for side in cable.render.iter_mut().chain(cable.capture.iter_mut()) {
                        side.state = DEVICE_STATE_DISABLED;
                    }
                    cable
                }
            }
        }
        CableOp::VolumeFull => {
            try_all(cable.sides(), volume_full)?;
            Cable::find(&en, matcher)?
        }
    };
    // A cable missing a side is reported the same way by every operation: exit 3.
    if after.present() { Ok(after.json()) } else { Err(HelperError::CableMissing(after.json())) }
}
