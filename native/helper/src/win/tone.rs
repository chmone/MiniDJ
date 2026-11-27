//! `test tone`: a sine at -12 dBFS on this process's default playback device, through an ordinary
//! shared-mode stream, so per-app routing applies to it. Like a media app, it follows the default
//! device: it reopens its stream when the default changes or the stream fails.

use super::sessions;
use super::stream::{self, BUFFER_HNS};
use super::{HelperError, Result};
use crate::dsp::{SampleFormat, Sine, TONE_DBFS};
use serde_json::Value;
use std::cell::Cell;
use std::io::Write;
use std::time::{Duration, Instant};
use wasapi::{AudioClient, AudioRenderClient, DeviceEnumerator, Direction, StreamMode};

/// How often the default device is checked, and how often a failed open is retried.
const CHECK: Duration = Duration::from_millis(200);
/// How often the buffer is topped up; well inside the buffer's length.
const FEED: Duration = Duration::from_millis(10);

/// An open, started stream on one playback endpoint.
struct Player {
    id: String,
    client: AudioClient,
    render: AudioRenderClient,
    layout: SampleFormat,
    channels: usize,
    rate: u32,
    /// Whether this stream's session has been unmuted and set to full volume yet.
    session_reset: Cell<bool>,
}

impl Player {
    /// Opens a stream in the mix format on the default playback endpoint (console role), fills it and starts it.
    fn open(en: &DeviceEnumerator, sine: &mut Sine, buf: &mut Vec<u8>) -> std::result::Result<Player, String> {
        let text = |what: &'static str| move |e: wasapi::WasapiError| format!("{what}: {e}");
        let device = en.get_default_device(Direction::Render).map_err(text("GetDefaultAudioEndpoint"))?;
        let id = device.get_id().map_err(text("IMMDevice::GetId"))?;
        let mut client = device.get_iaudioclient().map_err(text("IMMDevice::Activate"))?;
        let format = client.get_mixformat().map_err(text("IAudioClient::GetMixFormat"))?;
        let layout = stream::sample_format(&format)?;
        let mode = StreamMode::PollingShared { autoconvert: false, buffer_duration_hns: BUFFER_HNS };
        client.initialize_client(&format, Direction::Render, mode, None).map_err(text("IAudioClient::Initialize"))?;
        let render = client.get_audiorenderclient().map_err(text("IAudioRenderClient"))?;
        let player = Player {
            id,
            client,
            render,
            layout,
            channels: usize::from(format.get_nchannels()),
            rate: format.get_samplespersec(),
            session_reset: Cell::new(false),
        };
        player.feed(sine, buf)?;
        player.client.start_stream().map_err(text("IAudioClient::Start"))?;
        player.reset_session();
        Ok(player)
    }

    /// Fills whatever room the buffer has with the next stretch of the sine.
    fn feed(&self, sine: &mut Sine, buf: &mut Vec<u8>) -> std::result::Result<(), String> {
        let frames = self.client.get_available_space_in_frames().map_err(|e| format!("GetCurrentPadding: {e}"))?;
        buf.clear();
        sine.fill(buf, frames as usize, self.layout, self.channels, self.rate);
        self.render.write_to_device(buf, None).map_err(|e| format!("IAudioRenderClient::GetBuffer: {e}"))
    }

    /// Windows remembers a session's mute and volume per program, so a tone could start muted or turned
    /// down. Best effort: unmutes this process's sessions and sets them to full volume, until that has
    /// worked once for this stream. A session not listed yet, or a failed call, is tried again later.
    fn reset_session(&self) {
        if !self.session_reset.get() {
            self.session_reset.set(sessions::unmute_full(std::process::id()).is_ok());
        }
    }

    fn close(self) { let _ = self.client.stop_stream(); }
}

/// The id of the current default playback endpoint (console role), if there is one.
fn default_id(en: &DeviceEnumerator) -> Option<String> {
    en.get_default_device(Direction::Render).and_then(|d| d.get_id()).ok()
}

pub fn run(hz: f32, seconds: f32) -> Result<Value> {
    let en = DeviceEnumerator::new().map_err(|e| HelperError::Other(format!("MMDeviceEnumerator: {e}")))?;
    let deadline = Instant::now() + Duration::from_secs_f32(seconds);
    let mut sine = Sine::new(hz, TONE_DBFS);
    let mut buf = Vec::new();
    let mut player: Option<Player> = None;
    let mut started = false;
    let mut last_error = String::from("no playback device");
    let mut checked = Instant::now();
    let mut opened = Instant::now();
    loop {
        let now = Instant::now();
        if now >= deadline {
            break;
        }
        let Some(current) = player.as_ref() else {
            match Player::open(&en, &mut sine, &mut buf) {
                Ok(p) => {
                    if !started {
                        started = true;
                        let mut out = std::io::stdout();
                        let _ = writeln!(out, r#"{{"pid":{}}}"#, std::process::id()).and_then(|_| out.flush());
                    }
                    player = Some(p);
                    opened = Instant::now();
                    checked = opened;
                }
                Err(message) => {
                    last_error = message;
                    std::thread::sleep(CHECK.min(deadline.saturating_duration_since(now)));
                }
            }
            continue;
        };
        let mut healthy = current.feed(&mut sine, &mut buf).is_ok();
        if healthy && now.duration_since(checked) >= CHECK {
            checked = now;
            current.reset_session();
            healthy = default_id(&en).as_deref() == Some(current.id.as_str());
        }
        if !healthy {
            if let Some(p) = player.take() {
                p.close();
            }
            // A stream that fails as soon as it opens is retried at the open-retry pace, not in a busy loop.
            if now.duration_since(opened) < CHECK {
                std::thread::sleep(CHECK.min(deadline.saturating_duration_since(now)));
            }
            continue;
        }
        std::thread::sleep(FEED);
    }
    if let Some(p) = player.take() {
        p.close();
    }
    if started { Ok(Value::Null) } else { Err(HelperError::Other(format!("test tone: no playback stream could be started: {last_error}"))) }
}
