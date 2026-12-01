//! Level measurement for the audio self-tests.

const FLOOR_DB: f32 = -200.0;

fn to_db(amplitude: f64) -> f32 {
    if amplitude <= 1e-10 { FLOOR_DB } else { (20.0 * amplitude.log10()) as f32 }
}

/// Amplitude of the `hz` component (Goertzel), in dBFS where a full-scale sine is 0.
pub fn tone_db(samples: &[f32], hz: f32, rate: f32) -> f32 {
    if samples.is_empty() {
        return FLOOR_DB;
    }
    let w = 2.0 * std::f64::consts::PI * hz as f64 / rate as f64;
    let coeff = 2.0 * w.cos();
    let (mut s1, mut s2) = (0.0f64, 0.0f64);
    for &x in samples {
        let s = x as f64 + coeff * s1 - s2;
        s2 = s1;
        s1 = s;
    }
    let power = (s1 * s1 + s2 * s2 - coeff * s1 * s2).max(0.0);
    to_db(2.0 * power.sqrt() / samples.len() as f64)
}

pub fn rms_db(samples: &[f32]) -> f32 {
    if samples.is_empty() {
        return FLOOR_DB;
    }
    let sum: f64 = samples.iter().map(|&x| (x as f64) * (x as f64)).sum();
    to_db((sum / samples.len() as f64).sqrt())
}

/// The level `test tone` plays at, in dBFS.
pub const TONE_DBFS: f32 = -12.0;

/// How the samples of a shared-mode stream are stored.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum SampleFormat { F32, I16, I32 }

impl SampleFormat {
    pub fn bytes(self) -> usize {
        match self {
            SampleFormat::I16 => 2,
            SampleFormat::F32 | SampleFormat::I32 => 4,
        }
    }

    fn read(self, b: &[u8]) -> f32 {
        match self {
            SampleFormat::F32 => f32::from_le_bytes([b[0], b[1], b[2], b[3]]),
            SampleFormat::I16 => f32::from(i16::from_le_bytes([b[0], b[1]])) / 32768.0,
            SampleFormat::I32 => (f64::from(i32::from_le_bytes([b[0], b[1], b[2], b[3]])) / 2147483648.0) as f32,
        }
    }

    fn write(self, x: f32, out: &mut Vec<u8>) {
        let x = x.clamp(-1.0, 1.0);
        match self {
            SampleFormat::F32 => out.extend_from_slice(&x.to_le_bytes()),
            SampleFormat::I16 => out.extend_from_slice(&((x * 32767.0).round() as i16).to_le_bytes()),
            SampleFormat::I32 => out.extend_from_slice(&((f64::from(x) * 2147483647.0).round() as i32).to_le_bytes()),
        }
    }
}

/// Interleaved frames mixed down to mono (the mean of the channels). A trailing partial frame is ignored.
pub fn decode_mono(bytes: &[u8], format: SampleFormat, channels: usize) -> Vec<f32> {
    let width = format.bytes();
    let channels = channels.max(1);
    bytes
        .chunks_exact(width * channels)
        .map(|frame| frame.chunks_exact(width).map(|b| format.read(b)).sum::<f32>() / channels as f32)
        .collect()
}

/// A sine whose phase carries over from one buffer to the next, even when the sample rate changes.
pub struct Sine { hz: f64, amplitude: f32, cycles: f64 }

impl Sine {
    pub fn new(hz: f32, dbfs: f32) -> Sine { Sine { hz: f64::from(hz), amplitude: 10f32.powf(dbfs / 20.0), cycles: 0.0 } }

    /// Appends `frames` frames to `out`, the same sample on every channel.
    pub fn fill(&mut self, out: &mut Vec<u8>, frames: usize, format: SampleFormat, channels: usize, rate: u32) {
        let step = self.hz / f64::from(rate.max(1));
        for _ in 0..frames {
            let x = self.amplitude * (2.0 * std::f64::consts::PI * self.cycles).sin() as f32;
            for _ in 0..channels {
                format.write(x, out);
            }
            self.cycles = (self.cycles + step).fract();
        }
    }
}

/// `(toneDb, rmsDb)` of the last half of a mono recording; -200 for both when it is empty.
/// Always finite, so it can be printed as JSON.
pub fn measure_last_half(mono: &[f32], hz: f32, rate: f32) -> (f32, f32) {
    let tail = &mono[mono.len() / 2..];
    let finite = |db: f32| if db.is_finite() { db } else { FLOOR_DB };
    (finite(tone_db(tail, hz, rate)), finite(rms_db(tail)))
}

/// The level of the `hz` tone in each whole window of `window` frames, in order, rounded to 0.1 dB.
/// A trailing partial window is left out; empty when `window` is 0.
pub fn window_levels(samples: &[f32], hz: f32, rate: f32, window: usize) -> Vec<f32> {
    if window == 0 {
        return Vec::new();
    }
    samples.chunks_exact(window).map(|w| (tone_db(w, hz, rate) * 10.0).round() / 10.0).collect()
}

/// How late a packet may be read after it ended without that counting as a gap before it.
/// A gap's end is placed up to this much early.
const READ_SLACK_SECONDS: f64 = 0.05;

/// A recording laid out on the wall clock: `seconds × rate` mono frames, silent wherever no packet landed.
/// Packets carry no reliable time of their own while nothing plays (loopback then delivers nothing),
/// so each is placed after the previous one, or later when the time it was read says there was a gap.
pub struct Timeline { rate: f32, slack: usize, cursor: usize, samples: Vec<f32>, started_at_ms: u64 }

impl Timeline {
    pub fn new(seconds: f32, rate: f32) -> Timeline {
        let total = (f64::from(seconds) * f64::from(rate)).round().max(0.0) as usize;
        let slack = (READ_SLACK_SECONDS * f64::from(rate)) as usize;
        Timeline { rate, slack, cursor: 0, samples: vec![0.0; total], started_at_ms: 0 }
    }

    /// Adds a packet that was read `elapsed` after the recording started. Anything past the end is dropped.
    pub fn add(&mut self, elapsed: std::time::Duration, packet: &[f32]) {
        let read_at = (elapsed.as_secs_f64() * f64::from(self.rate)) as usize;
        let start = self.cursor.max(read_at.saturating_sub(packet.len() + self.slack));
        let total = self.samples.len();
        let (from, to) = (start.min(total), (start + packet.len()).min(total));
        self.samples[from..to].copy_from_slice(&packet[..to - from]);
        self.cursor = start + packet.len();
    }

    /// Records the wall clock (ms since 1970) at which the recording's first frame began.
    pub fn mark_started(&mut self, unix_ms: u64) { self.started_at_ms = unix_ms; }

    /// When the recording began, in ms since 1970; 0 until marked.
    pub fn started_at_ms(&self) -> u64 { self.started_at_ms }

    /// The tone's level in each whole window of `window_ms` of the recording, in order.
    pub fn window_levels(&self, hz: f32, window_ms: u32) -> Vec<f32> {
        let window = (f64::from(window_ms) * f64::from(self.rate) / 1000.0).round() as usize;
        window_levels(&self.samples, hz, self.rate, window)
    }

    #[cfg(test)]
    pub fn samples(&self) -> &[f32] { &self.samples }

    /// `(toneDb, rmsDb)` of the last half of the recording's whole length.
    pub fn levels(&self, hz: f32) -> (f32, f32) { measure_last_half(&self.samples, hz, self.rate) }
}

#[cfg(test)] mod tests { use super::*;
  #[test] fn measures_a_tone() { let x: Vec<f32> = (0..48000).map(|n| 0.25 * (2.0 * std::f32::consts::PI * 440.0 * n as f32 / 48000.0).sin()).collect(); assert!((tone_db(&x, 440.0, 48000.0) + 12.04).abs() < 0.2); assert!(tone_db(&x, 1000.0, 48000.0) < -70.0); assert!((rms_db(&x) + 15.05).abs() < 0.2); }
  #[test] fn the_tone_survives_every_sample_format() {
    for format in [SampleFormat::F32, SampleFormat::I16, SampleFormat::I32] {
      let mut bytes = Vec::new(); let mut sine = Sine::new(440.0, TONE_DBFS);
      sine.fill(&mut bytes, 48000, format, 2, 48000);
      assert_eq!(bytes.len(), 48000 * 2 * format.bytes());
      let mono = decode_mono(&bytes, format, 2);
      assert_eq!(mono.len(), 48000);
      assert!((tone_db(&mono, 440.0, 48000.0) - TONE_DBFS).abs() < 0.2, "{format:?}");
    }
  }
  #[test] fn the_sine_phase_carries_over() {
    let (mut one, mut two) = (Sine::new(440.0, TONE_DBFS), Sine::new(440.0, TONE_DBFS));
    let (mut a, mut b) = (Vec::new(), Vec::new());
    one.fill(&mut a, 200, SampleFormat::F32, 1, 48000);
    two.fill(&mut b, 120, SampleFormat::F32, 1, 48000); two.fill(&mut b, 80, SampleFormat::F32, 1, 48000);
    let (a, b) = (decode_mono(&a, SampleFormat::F32, 1), decode_mono(&b, SampleFormat::F32, 1));
    assert!(a.iter().zip(&b).all(|(x, y)| (x - y).abs() < 1e-5));
  }
  #[test] fn measures_the_last_half() {
    assert_eq!(measure_last_half(&[], 440.0, 48000.0), (-200.0, -200.0));
    let mut mono = vec![0.0f32; 48000];
    mono.extend((0..48000).map(|n| 0.25 * (2.0 * std::f32::consts::PI * 440.0 * n as f32 / 48000.0).sin()));
    let (tone, rms) = measure_last_half(&mono, 440.0, 48000.0);
    assert!((tone + 12.04).abs() < 0.2 && (rms + 15.05).abs() < 0.2);
    let silent_tail: Vec<f32> = mono.iter().rev().copied().collect();
    assert!(measure_last_half(&silent_tail, 440.0, 48000.0).0 < -70.0);
    let (tone, rms) = measure_last_half(&[f32::NAN; 8], 440.0, 48000.0); assert!(tone.is_finite() && rms.is_finite());
  }
  fn tone(from: usize, frames: usize) -> Vec<f32> { (from..from + frames).map(|n| 0.25 * (2.0 * std::f32::consts::PI * 440.0 * n as f32 / 48000.0).sin()).collect() }
  fn packets(t: &mut Timeline, from: usize, to: usize) { for start in (from..to).step_by(480) { t.add(std::time::Duration::from_secs_f64((start + 480) as f64 / 48000.0 + 0.005), &tone(start, 480)); } }
  #[test] fn a_tone_that_stops_part_way_reads_as_silence() {
    let mut t = Timeline::new(4.0, 48000.0);
    packets(&mut t, 0, 72000);
    assert_eq!(t.samples().len(), 192000);
    let (tone_db, rms) = t.levels(440.0); assert!(tone_db < -70.0 && rms < -70.0, "{tone_db} {rms}");
    assert_eq!(Timeline::new(2.0, 48000.0).levels(440.0), (-200.0, -200.0));
  }
  #[test] fn packets_after_a_gap_land_where_they_were_played() {
    let mut t = Timeline::new(2.0, 48000.0);
    packets(&mut t, 0, 24000); packets(&mut t, 72000, 96000);
    let s = t.samples();
    assert!(s[24000..69600].iter().all(|&x| x == 0.0)); // the gap, less the 50 ms read slack
    assert!(s[73000..96000].iter().any(|&x| x.abs() > 0.2));
    let (tone_db, _) = t.levels(440.0); assert!((tone_db + 18.06).abs() < 0.5, "{tone_db}");
  }
  #[test] fn a_late_read_of_back_to_back_packets_leaves_no_gap() {
    let mut t = Timeline::new(1.0, 48000.0);
    for start in (0..48000).step_by(480) { t.add(std::time::Duration::from_secs_f64(((start / 9600) * 9600 + 9600) as f64 / 48000.0 + 0.02), &tone(start, 480)); }
    let (tone_db, _) = t.levels(440.0); assert!((tone_db + 12.04).abs() < 0.2, "{tone_db}");
  }
  #[test] fn window_levels_find_a_hole_in_a_tone() {
    let mut x = tone(0, 48000); x[19200..33600].iter_mut().for_each(|s| *s = 0.0); // 300 ms of silence from 400 ms
    let w = window_levels(&x, 440.0, 48000.0, 960);
    assert_eq!(w.len(), 50);
    for i in [0, 10, 19, 36, 49] { assert!((w[i] + 12.0).abs() < 0.6, "window {i}: {}", w[i]); }
    for i in 21..34 { assert!(w[i] < -70.0, "window {i}: {}", w[i]); }
    assert!(window_levels(&x, 440.0, 48000.0, 0).is_empty());
    assert_eq!(window_levels(&x[..1000], 440.0, 48000.0, 960).len(), 1);
    assert_eq!(w[0], (w[0] * 10.0).round() / 10.0);
  }
  #[test] fn a_timeline_reports_its_windows_and_when_it_started() {
    let mut t = Timeline::new(1.0, 48000.0); packets(&mut t, 0, 48000);
    assert_eq!(t.started_at_ms(), 0); t.mark_started(1_764_470_000_123); assert_eq!(t.started_at_ms(), 1_764_470_000_123);
    let w = t.window_levels(440.0, 20); assert_eq!(w.len(), 50); assert!(w.iter().all(|&l| (l + 12.0).abs() < 0.6));
  }
}
