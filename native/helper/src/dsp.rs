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

#[cfg(test)] mod tests { use super::*;
  #[test] fn measures_a_tone() { let x: Vec<f32> = (0..48000).map(|n| 0.25 * (2.0 * std::f32::consts::PI * 440.0 * n as f32 / 48000.0).sin()).collect(); assert!((tone_db(&x, 440.0, 48000.0) + 12.04).abs() < 0.2); assert!(tone_db(&x, 1000.0, 48000.0) < -70.0); assert!((rms_db(&x) + 15.05).abs() < 0.2); }
}
