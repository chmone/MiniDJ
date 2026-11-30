//! `test listen`: records from a recording device, or loopback-records a playback device, and reports
//! how loud a tone is in the last half of the recording; `test gaps` reports it window by window.

use super::stream::{self, WasapiContext};
use super::{HelperError, Result};
use crate::cli::Source;
use crate::dsp::Timeline;
use serde_json::{json, Value};
use wasapi::{Device, DeviceEnumerator, Direction};

/// The first active endpoint of `direction` whose friendly name contains `text`.
fn find(direction: Direction, text: &str) -> Result<Device> {
    let en = DeviceEnumerator::new().context("MMDeviceEnumerator")?;
    let devices = en.get_device_collection(direction).context("EnumAudioEndpoints")?;
    for i in 0..devices.get_nbr_devices().context("IMMDeviceCollection::GetCount")? {
        let device = devices.get_device_at_index(i).context("IMMDeviceCollection::Item")?;
        if device.get_friendlyname().is_ok_and(|name| name.contains(text)) {
            return Ok(device);
        }
    }
    let kind = if direction == Direction::Capture { "recording" } else { "playback" };
    Err(HelperError::Other(format!("no active {kind} device whose name contains {text}")))
}

/// Records `source` for `seconds`; a playback device's client set up for capture records in loopback.
fn record(source: &Source, seconds: f32) -> Result<Timeline> {
    let device = match source {
        Source::Capture(text) => find(Direction::Capture, text)?,
        Source::Loopback(text) => find(Direction::Render, text)?,
    };
    let client = device.get_iaudioclient().context("IMMDevice::Activate")?;
    let format = client.get_mixformat().context("IAudioClient::GetMixFormat")?;
    stream::record(client, &format, false, seconds)
}

pub fn run(source: &Source, hz: f32, seconds: f32) -> Result<Value> {
    let recording = record(source, seconds)?;
    let (tone, rms) = recording.levels(hz);
    Ok(json!({ "toneDb": tone, "rmsDb": rms }))
}

/// `test gaps`: the tone's level in each window of the recording, and when the recording began.
pub fn gaps(source: &Source, hz: f32, seconds: f32, window_ms: u32) -> Result<Value> {
    let recording = record(source, seconds)?;
    Ok(json!({ "startedAtMs": recording.started_at_ms(), "windowMs": window_ms, "toneDb": recording.window_levels(hz, window_ms) }))
}
