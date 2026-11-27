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

/// The name VB-CABLE gives its usual playback and recording endpoints. Newer packages add more
/// endpoints with the cable's name (for example `CABLE In 16ch`); those are switched with the cable
/// but never chosen as its sides.
const USUAL_RENDER: &str = "CABLE Input";
const USUAL_CAPTURE: &str = "CABLE Output";

/// The cable's playback and recording endpoints, in any state.
pub struct Cable {
    pub render: Option<Endpoint>,
    pub capture: Option<Endpoint>,
    /// Other endpoints whose name contains the match text.
    pub extra: Vec<Endpoint>,
}

/// Splits the endpoints matching `matcher` into the side to use (the usual one if there is one,
/// otherwise the first) and the rest.
fn split(list: Vec<Endpoint>, matcher: &str, usual: &str) -> (Option<Endpoint>, Vec<Endpoint>) {
    let mut matching: Vec<Endpoint> = list.into_iter().filter(|e| e.name.contains(matcher)).collect();
    let names: Vec<&str> = matching.iter().map(|e| e.name.as_str()).collect();
    match crate::fallback::pick_side(&names, usual) {
        Some(i) => {
            let side = matching.remove(i);
            (Some(side), matching)
        }
        None => (None, matching),
    }
}

impl Cable {
    pub fn find(en: &IMMDeviceEnumerator, matcher: &str) -> Result<Cable> {
        let (render, mut extra) = split(endpoints::list_all(en, eRender)?, matcher, USUAL_RENDER);
        let (capture, more) = split(endpoints::list_all(en, eCapture)?, matcher, USUAL_CAPTURE);
        extra.extend(more);
        Ok(Cable { render, capture, extra })
    }

    pub fn present(&self) -> bool { self.render.is_some() && self.capture.is_some() }

    fn sides(&self) -> impl Iterator<Item = &Endpoint> {
        self.render.iter().chain(self.capture.iter()).chain(self.extra.iter())
    }

    pub fn json(&self) -> Value {
        json!({
            "present": self.present(),
            "render": self.render.as_ref().map(Endpoint::json),
            "capture": self.capture.as_ref().map(Endpoint::json),
            "extra": self.extra.iter().map(Endpoint::json).collect::<Vec<_>>(),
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
    if cable.render.is_none() && cable.capture.is_none() && cable.extra.is_empty() {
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
                    for side in cable.render.iter_mut().chain(cable.capture.iter_mut()).chain(cable.extra.iter_mut()) {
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
