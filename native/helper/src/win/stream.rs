//! WASAPI plumbing shared by the test tools: errors, sample formats and recording by the clock.

use super::{HelperError, Result};
use crate::dsp::{self, SampleFormat};
use std::collections::VecDeque;
use std::time::{Duration, Instant};
use wasapi::{AudioClient, Direction, SampleType, StreamMode, WasapiError, WaveFormat};

/// Shared-mode buffer length, in 100 ns units (200 ms).
pub const BUFFER_HNS: i64 = 2_000_000;
/// The longest a recording waits for the stream's event before looking for packets anyway.
const WAIT_MS: u32 = 20;

/// Adds the name of the failing call to a `wasapi` error.
pub trait WasapiContext<T> {
    fn context(self, what: &str) -> Result<T>;
}

impl<T> WasapiContext<T> for std::result::Result<T, WasapiError> {
    fn context(self, what: &str) -> Result<T> { self.map_err(|e| HelperError::Other(format!("{what}: {e}"))) }
}

/// The sample layout of a shared-mode format, if it is one the tools can read and write.
pub fn sample_format(format: &WaveFormat) -> std::result::Result<SampleFormat, String> {
    let kind = format.get_subformat().map_err(|e| e.to_string())?;
    match (kind, format.get_bitspersample()) {
        (SampleType::Float, 32) => Ok(SampleFormat::F32),
        (SampleType::Int, 16) => Ok(SampleFormat::I16),
        (SampleType::Int, 32) => Ok(SampleFormat::I32),
        (kind, bits) => Err(format!("unsupported sample format: {kind} {bits} bit")),
    }
}

/// A recording mixed down to mono.
pub struct Recording {
    pub mono: Vec<f32>,
    pub rate: f32,
}

impl Recording {
    /// `(toneDb, rmsDb)` of the last half of the recording.
    pub fn levels(&self, hz: f32) -> (f32, f32) { dsp::measure_last_half(&self.mono, hz, self.rate) }
}

/// Sets `client` up as a shared-mode capture stream in `format` (loopback when the client belongs to a
/// playback endpoint) and records until `seconds` have passed, whether or not any packet arrives.
/// Packets flagged as silent count as zeros. A stream error after the start ends the recording early:
/// whatever was recorded until then is kept, and the rest counts as silence.
pub fn record(mut client: AudioClient, format: &WaveFormat, autoconvert: bool, seconds: f32) -> Result<Recording> {
    let layout = sample_format(format).map_err(HelperError::Other)?;
    let channels = usize::from(format.get_nchannels());
    let mode = StreamMode::EventsShared { autoconvert, buffer_duration_hns: BUFFER_HNS };
    client.initialize_client(format, Direction::Capture, mode, None).context("IAudioClient::Initialize")?;
    let event = client.set_get_eventhandle().context("IAudioClient::SetEventHandle")?;
    let capture = client.get_audiocaptureclient().context("IAudioCaptureClient")?;
    let mut bytes = VecDeque::new();
    client.start_stream().context("IAudioClient::Start")?;
    let deadline = Instant::now() + Duration::from_secs_f32(seconds);
    'recording: loop {
        let left = deadline.saturating_duration_since(Instant::now());
        if left.is_zero() {
            break;
        }
        // A timeout is not an error here: some streams never signal, so look for packets every time.
        let _ = event.wait_for_event((left.as_millis() as u32).clamp(1, WAIT_MS));
        loop {
            match capture.get_next_packet_size() {
                Ok(Some(frames)) if frames > 0 => {
                    if capture.read_from_device_to_deque(&mut bytes).is_err() {
                        break 'recording;
                    }
                }
                Ok(_) => break,
                Err(_) => break 'recording,
            }
        }
    }
    let _ = client.stop_stream();
    let mono = dsp::decode_mono(bytes.make_contiguous(), layout, channels);
    Ok(Recording { mono, rate: format.get_samplespersec() as f32 })
}
