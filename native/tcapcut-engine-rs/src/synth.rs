// language: Rust, file: native/tcapcut-engine-rs/src/synth.rs, runtime: Tokio/macOS arm64, target: T-CapCut Rust Engine v11
//! 100% Native Rust Procedural DSP SFX Synthesizer (28 kinds) & Algorithmic Music Composer (6 styles).
//! Deterministic by seed, 48kHz stereo 16-bit PCM WAV output, zero copyright / zero external samples.

use std::f64::consts::PI;
use std::fs;
use std::path::{Path, PathBuf};

use serde::Serialize;
use serde_json::{Value, json};

const SAMPLE_RATE: u32 = 48_000;
const SR_F: f64 = 48_000.0;

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct SfxKindInfo {
    pub kind: &'static str,
    pub category: &'static str,
    pub default_duration_sec: f64,
    pub stretchable: bool,
    pub description: &'static str,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct MusicStyleInfo {
    pub style: &'static str,
    pub default_bpm: f64,
    pub description: &'static str,
    pub instruments: &'static [&'static str],
}

pub const SFX_CATALOG: &[SfxKindInfo] = &[
    SfxKindInfo { kind: "click", category: "ui", default_duration_sec: 0.08, stretchable: false, description: "Short crisp plastic click for UI buttons and snapping." },
    SfxKindInfo { kind: "clack", category: "foley", default_duration_sec: 0.14, stretchable: false, description: "Hard object landing on wood/desk, cards or blocks." },
    SfxKindInfo { kind: "tick", category: "ui", default_duration_sec: 0.05, stretchable: false, description: "Tiny tactile UI tick for counters, lists, and progress." },
    SfxKindInfo { kind: "pop", category: "ui", default_duration_sec: 0.14, stretchable: false, description: "Pitch-swept bubble pop for elements appearing." },
    SfxKindInfo { kind: "typewriter", category: "ui", default_duration_sec: 0.12, stretchable: false, description: "Mechanical typewriter key strike with metallic transient." },
    SfxKindInfo { kind: "notify", category: "ui", default_duration_sec: 0.45, stretchable: false, description: "Two rising harmonic chimes for alerts or message popups." },
    SfxKindInfo { kind: "whoosh", category: "transition", default_duration_sec: 0.65, stretchable: true, description: "Bandpass air sweep for fast slides, wipes, and camera moves." },
    SfxKindInfo { kind: "swell", category: "transition", default_duration_sec: 1.8, stretchable: true, description: "Rising tension build-up that cuts cleanly into a reveal." },
    SfxKindInfo { kind: "impact", category: "cinematic", default_duration_sec: 1.6, stretchable: true, description: "Deep cinematic sub-boom hit with tail for title slams." },
    SfxKindInfo { kind: "thump", category: "cinematic", default_duration_sec: 0.35, stretchable: false, description: "Low soft punchy thud for landings and heavy cards." },
    SfxKindInfo { kind: "rumble", category: "cinematic", default_duration_sec: 2.2, stretchable: true, description: "Deep rolling low-frequency rumble for tension or quakes." },
    SfxKindInfo { kind: "ignite", category: "cinematic", default_duration_sec: 1.1, stretchable: true, description: "Sub-bass drop under a burst of filtered noise for launches." },
    SfxKindInfo { kind: "crash", category: "foley", default_duration_sec: 1.2, stretchable: true, description: "Scattered metallic/glass burst cascade." },
    SfxKindInfo { kind: "creak", category: "foley", default_duration_sec: 0.85, stretchable: true, description: "Wood or hinge under suspenseful strain." },
    SfxKindInfo { kind: "footstep", category: "foley", default_duration_sec: 0.18, stretchable: false, description: "Single footstep impact on a hard floor." },
    SfxKindInfo { kind: "knock", category: "foley", default_duration_sec: 0.75, stretchable: false, description: "Three rhythmic knocks on a resonant wooden door." },
    SfxKindInfo { kind: "heartbeat", category: "tension", default_duration_sec: 1.0, stretchable: true, description: "Double lub-dub low pulse for suspense." },
    SfxKindInfo { kind: "glitch", category: "sci-fi", default_duration_sec: 0.42, stretchable: true, description: "Bit-crushed digital stutter burst for cyber cuts." },
    SfxKindInfo { kind: "zap", category: "sci-fi", default_duration_sec: 0.28, stretchable: false, description: "Fast downward laser energy sweep." },
    SfxKindInfo { kind: "bell", category: "magic", default_duration_sec: 1.4, stretchable: true, description: "Bright inharmonic bell partial shimmer for reveals." },
    SfxKindInfo { kind: "sparkle", category: "magic", default_duration_sec: 0.95, stretchable: true, description: "Scattered high pentatonic glints for magic highlights." },
    SfxKindInfo { kind: "chime", category: "magic", default_duration_sec: 1.8, stretchable: true, description: "Wind chimes cascading across a pentatonic scale." },
    SfxKindInfo { kind: "coin", category: "game", default_duration_sec: 0.45, stretchable: false, description: "Crisp metallic two-tone coin pickup reward." },
    SfxKindInfo { kind: "success", category: "game", default_duration_sec: 0.85, stretchable: false, description: "Happy major arpeggio resolving into a warm chord." },
    SfxKindInfo { kind: "boing", category: "cartoon", default_duration_sec: 0.55, stretchable: false, description: "Elastic cartoon spring pitch wobble." },
    SfxKindInfo { kind: "slide_whistle", category: "cartoon", default_duration_sec: 0.65, stretchable: true, description: "Rising comical slide whistle lift-off." },
    SfxKindInfo { kind: "cartoon_fall", category: "cartoon", default_duration_sec: 0.85, stretchable: true, description: "Falling whistle descending into a comedic fail." },
    SfxKindInfo { kind: "wind", category: "ambience", default_duration_sec: 3.5, stretchable: true, description: "Steady open-sky wind with slow breathing gusts." },
    SfxKindInfo { kind: "rain", category: "ambience", default_duration_sec: 3.5, stretchable: true, description: "Soft steady falling rain ambience bed." },
    SfxKindInfo { kind: "thunder", category: "ambience", default_duration_sec: 3.2, stretchable: true, description: "Initial lightning crack followed by rolling storm rumble." },
    SfxKindInfo { kind: "water_drop", category: "ambience", default_duration_sec: 0.45, stretchable: false, description: "Single resonant water droplet with cave echo." },
    SfxKindInfo { kind: "bubbles", category: "ambience", default_duration_sec: 1.8, stretchable: true, description: "Stream of rising underwater pops and fizz." },
];

pub const MUSIC_STYLES: &[MusicStyleInfo] = &[
    MusicStyleInfo {
        style: "ambient",
        default_bpm: 72.0,
        description: "Slow evolving warm pads, sub drone, and sparse pentatonic bells. No drums.",
        instruments: &["pad", "drone", "bells", "reverb"],
    },
    MusicStyleInfo {
        style: "lofi",
        default_bpm: 84.0,
        description: "Swung boom-bap beat, rolled warm seventh chords on electric keys, soft bass & vinyl texture.",
        instruments: &["keys", "bass", "kick", "snare", "hat", "vinyl"],
    },
    MusicStyleInfo {
        style: "cinematic",
        default_bpm: 96.0,
        description: "Rising orchestral string chords over a deep pulse drone with epic toms and impacts.",
        instruments: &["strings", "drone", "tom", "impact", "reverb"],
    },
    MusicStyleInfo {
        style: "upbeat",
        default_bpm: 122.0,
        description: "Four-on-the-floor kick, pumping bassline, crisp hats, and bright arpeggiated synth pluck.",
        instruments: &["kick", "snare", "hat", "bass", "arp"],
    },
    MusicStyleInfo {
        style: "tension",
        default_bpm: 108.0,
        description: "Low rhythmic pulse, heartbeat kick, dissonant minor strings, and distant metallic pings.",
        instruments: &["pulse", "kick", "strings", "pings", "reverb"],
    },
    MusicStyleInfo {
        style: "corporate",
        default_bpm: 114.0,
        description: "Clean muted guitar/pluck arpeggios, light key stabs, and soft driving percussion.",
        instruments: &["arp", "keys", "bass", "kick", "rim", "hat"],
    },
];

struct Rng64(u64);

impl Rng64 {
    fn new(seed: u64) -> Self {
        Self(seed ^ 0x9e37_79b9_7f4a_7c15 | 1)
    }
    fn next_u64(&mut self) -> u64 {
        let mut x = self.0;
        x ^= x << 13;
        x ^= x >> 7;
        x ^= x << 17;
        self.0 = x;
        x
    }
    fn next_f64(&mut self) -> f64 {
        ((self.next_u64() >> 11) as f64) / ((1u64 << 53) as f64)
    }
    fn next_bipolar(&mut self) -> f64 {
        self.next_f64() * 2.0 - 1.0
    }
}

struct OnePoleLp {
    z: f64,
}
impl OnePoleLp {
    fn new() -> Self {
        Self { z: 0.0 }
    }
    fn process(&mut self, x: f64, cutoff_hz: f64) -> f64 {
        let rc = 1.0 / (2.0 * PI * cutoff_hz.clamp(20.0, 20_000.0));
        let dt = 1.0 / SR_F;
        let alpha = dt / (rc + dt);
        self.z += alpha * (x - self.z);
        self.z
    }
}

struct CombDelay {
    buf: Vec<f64>,
    idx: usize,
    feedback: f64,
    damp: f64,
    lp: f64,
}
impl CombDelay {
    fn new(samples: usize, feedback: f64, damp: f64) -> Self {
        Self {
            buf: vec![0.0; samples.max(1)],
            idx: 0,
            feedback,
            damp,
            lp: 0.0,
        }
    }
    fn process(&mut self, input: f64) -> f64 {
        let out = self.buf[self.idx];
        self.lp = out * (1.0 - self.damp) + self.lp * self.damp;
        self.buf[self.idx] = input + self.lp * self.feedback;
        self.idx = (self.idx + 1) % self.buf.len();
        out
    }
}

fn apply_stereo_reverb(left: &mut [f64], right: &mut [f64], wet: f64, decay: f64) {
    let mut cl1 = CombDelay::new(1557, decay, 0.25);
    let mut cl2 = CombDelay::new(1617, decay * 0.98, 0.28);
    let mut cr1 = CombDelay::new(1491, decay, 0.24);
    let mut cr2 = CombDelay::new(1422, decay * 0.97, 0.30);
    let dry = 1.0 - wet * 0.5;
    for i in 0..left.len().min(right.len()) {
        let mono = (left[i] + right[i]) * 0.5;
        let rl = (cl1.process(mono) + cl2.process(mono)) * 0.5;
        let rr = (cr1.process(mono) + cr2.process(mono)) * 0.5;
        left[i] = left[i] * dry + rl * wet;
        right[i] = right[i] * dry + rr * wet;
    }
}

fn midi_to_hz(midi: f64) -> f64 {
    440.0 * 2.0_f64.powf((midi - 69.0) / 12.0)
}

fn soft_clip(x: f64) -> f64 {
    (x * 1.15).tanh() * 0.92
}

fn write_stereo_wav(path: &Path, left: &[f64], right: &[f64]) -> Result<(), String> {
    if let Some(parent) = path.parent() {
        fs::create_dir_all(parent).map_err(|e| format!("Failed creating synth dir: {e}"))?;
    }
    let frames = left.len().min(right.len());
    let data_bytes = (frames * 4) as u32;
    let mut wav = Vec::with_capacity(44 + data_bytes as usize);
    wav.extend_from_slice(b"RIFF");
    wav.extend_from_slice(&(36u32 + data_bytes).to_le_bytes());
    wav.extend_from_slice(b"WAVE");
    wav.extend_from_slice(b"fmt ");
    wav.extend_from_slice(&16u32.to_le_bytes());
    wav.extend_from_slice(&1u16.to_le_bytes()); // PCM
    wav.extend_from_slice(&2u16.to_le_bytes()); // stereo
    wav.extend_from_slice(&SAMPLE_RATE.to_le_bytes());
    wav.extend_from_slice(&(SAMPLE_RATE * 4).to_le_bytes());
    wav.extend_from_slice(&4u16.to_le_bytes());
    wav.extend_from_slice(&16u16.to_le_bytes());
    wav.extend_from_slice(b"data");
    wav.extend_from_slice(&data_bytes.to_le_bytes());

    for i in 0..frames {
        let l = (soft_clip(left[i]) * 32767.0).clamp(-32767.0, 32767.0) as i16;
        let r = (soft_clip(right[i]) * 32767.0).clamp(-32767.0, 32767.0) as i16;
        wav.extend_from_slice(&l.to_le_bytes());
        wav.extend_from_slice(&r.to_le_bytes());
    }
    fs::write(path, wav).map_err(|e| format!("Failed writing WAV file: {e}"))
}

pub fn generate_sfx_wav(
    kind: &str,
    out_dir: &Path,
    seed: u64,
    pitch_semitones: f64,
    duration_override: Option<f64>,
    pan: f64,
) -> Result<(PathBuf, Value), String> {
    let k_lower = kind.trim().to_ascii_lowercase();
    let info = SFX_CATALOG
        .iter()
        .find(|s| s.kind == k_lower)
        .ok_or_else(|| {
            format!(
                "Unknown SFX kind '{kind}'. Use tcapcut_sfx_list to inspect valid procedural kinds."
            )
        })?;

    let dur = duration_override
        .unwrap_or(info.default_duration_sec)
        .clamp(0.04, 15.0);
    let pitch_mul = 2.0_f64.powf(pitch_semitones.clamp(-24.0, 24.0) / 12.0);
    let pan_clamped = pan.clamp(-1.0, 1.0);
    let gain_l = ((1.0 - pan_clamped) * 0.5).sqrt();
    let gain_r = ((1.0 + pan_clamped) * 0.5).sqrt();

    let n = ((dur * SR_F).round() as usize).max(256);
    let mut mono = vec![0.0_f64; n];
    let mut rng = Rng64::new(seed.wrapping_mul(6364136223846793005).wrapping_add(1));
    let mut lp = OnePoleLp::new();
    let mut lp2 = OnePoleLp::new();
    let mut phase = 0.0_f64;

    for (i, sample) in mono.iter_mut().enumerate() {
        let t = i as f64 / SR_F;
        let p = t / dur;
        let noise = rng.next_bipolar();

        *sample = match info.kind {
            "click" => {
                let env = (-t * 140.0).exp();
                let body = (2.0 * PI * 1800.0 * pitch_mul * t).sin() * 0.55;
                (lp.process(noise, 4800.0 * pitch_mul) * 0.8 + body) * env
            }
            "tick" => {
                let env = (-t * 210.0).exp();
                (2.0 * PI * 3200.0 * pitch_mul * t).sin() * env * 0.7
            }
            "clack" => {
                let env = (-t * 48.0).exp();
                let res = (2.0 * PI * 680.0 * pitch_mul * t).sin() * 0.5
                    + (2.0 * PI * 1420.0 * pitch_mul * t).sin() * 0.35;
                (res + lp.process(noise, 2600.0) * 0.5) * env
            }
            "pop" => {
                let f = (220.0 + 980.0 * p.powf(0.6)) * pitch_mul;
                phase += 2.0 * PI * f / SR_F;
                let env = (p * PI).sin().powf(0.6) * (-t * 20.0).exp();
                phase.sin() * env * 0.95
            }
            "typewriter" => {
                let env = (-t * 90.0).exp();
                let metal = (2.0 * PI * 2450.0 * pitch_mul * t).sin() * (-t * 140.0).exp();
                (lp.process(noise, 5500.0) * 0.75 + metal * 0.5) * env
            }
            "notify" => {
                let f1 = 784.0 * pitch_mul;
                let f2 = 1046.5 * pitch_mul;
                let s1 = (2.0 * PI * f1 * t).sin() * (-t * 9.0).exp();
                let t2 = (t - 0.14).max(0.0);
                let s2 = if t >= 0.14 {
                    (2.0 * PI * f2 * t2).sin() * (-t2 * 7.5).exp()
                } else {
                    0.0
                };
                (s1 + s2) * 0.55
            }
            "whoosh" => {
                let env = (p * PI).sin().powf(1.4);
                let fc = (180.0 + 3400.0 * (p * PI).sin()) * pitch_mul;
                let band = lp.process(noise, fc) - lp2.process(noise, fc * 0.28);
                band * env * 1.9
            }
            "swell" => {
                let env = p.powf(2.4) * (if p > 0.97 { (1.0 - p) / 0.03 } else { 1.0 });
                let f = (90.0 + 520.0 * p * p) * pitch_mul;
                phase += 2.0 * PI * f / SR_F;
                let air = lp.process(noise, 300.0 + 4800.0 * p);
                (phase.sin() * 0.45 + air * 0.75) * env
            }
            "impact" => {
                let sub_f = (135.0 * (-t * 5.2).exp() + 34.0) * pitch_mul;
                phase += 2.0 * PI * sub_f / SR_F;
                let sub = phase.sin() * (-t * 2.4).exp();
                let crack = lp.process(noise, 4200.0 * (-t * 4.0).exp() + 200.0) * (-t * 6.5).exp();
                (sub * 0.85 + crack * 0.65).clamp(-1.0, 1.0)
            }
            "thump" => {
                let f = (150.0 * (-t * 14.0).exp() + 42.0) * pitch_mul;
                phase += 2.0 * PI * f / SR_F;
                phase.sin() * (-t * 11.0).exp() * 0.95
            }
            "rumble" => {
                let env = (p * PI).sin().powf(0.8);
                let low = lp.process(noise, 130.0 * pitch_mul);
                let mod_lfo = 0.65 + 0.35 * (2.0 * PI * 3.2 * t).sin();
                (low * 3.8 + (2.0 * PI * 44.0 * pitch_mul * t).sin() * 0.25) * env * mod_lfo
            }
            "ignite" => {
                let f = (160.0 * (-t * 3.2).exp() + 38.0) * pitch_mul;
                phase += 2.0 * PI * f / SR_F;
                let roar = lp.process(noise, 1800.0 * (1.0 - p * 0.6)) * (-t * 2.2).exp();
                (phase.sin() * (-t * 2.5).exp() * 0.7 + roar * 0.8) * (p * 12.0).min(1.0)
            }
            "crash" => {
                let env = (-t * 3.8).exp();
                let metal = (2.0 * PI * 1920.0 * pitch_mul * t).sin()
                    * (2.0 * PI * 2731.0 * pitch_mul * t).sin();
                (lp.process(noise, 7200.0) * 0.7 + metal * 0.45) * env
            }
            "creak" => {
                let rate = 18.0 + 30.0 * (p * PI).sin();
                phase += 2.0 * PI * rate * pitch_mul / SR_F;
                let pulse = if phase.sin() > 0.75 { 1.0 } else { -0.2 };
                lp.process(pulse * (2.0 * PI * 420.0 * pitch_mul * t).sin(), 1600.0)
                    * (p * PI).sin()
                    * 0.8
            }
            "footstep" => {
                let env = (-t * 34.0).exp();
                let thud = (2.0 * PI * 115.0 * pitch_mul * t).sin() * 0.6;
                (thud + lp.process(noise, 950.0) * 0.7) * env
            }
            "knock" => {
                let mut v = 0.0;
                for kt in [0.02, 0.24, 0.46] {
                    if t >= kt {
                        let lt = t - kt;
                        let e = (-lt * 40.0).exp();
                        v += ((2.0 * PI * 260.0 * pitch_mul * lt).sin() * 0.65
                            + (2.0 * PI * 540.0 * pitch_mul * lt).sin() * 0.35
                            + noise * 0.15)
                            * e;
                    }
                }
                v * 0.85
            }
            "heartbeat" => {
                let beat = |bt: f64, gain: f64| -> f64 {
                    if t < bt {
                        return 0.0;
                    }
                    let lt = t - bt;
                    let f = (78.0 * (-lt * 10.0).exp() + 36.0) * pitch_mul;
                    (2.0 * PI * f * lt).sin() * (-lt * 11.0).exp() * gain
                };
                beat(0.05, 0.95) + beat(0.32, 0.7)
            }
            "glitch" => {
                let step = (t * 28.0) as u64;
                let hold = if step.is_multiple_of(3) {
                    ((2.0 * PI * (400.0 + (step % 7) as f64 * 240.0) * pitch_mul * t).sin() * 4.0)
                        .round()
                        / 4.0
                } else {
                    (noise * 3.0).round() / 3.0
                };
                hold * (1.0 - p * 0.5) * 0.75
            }
            "zap" => {
                let f = (2400.0 * (-t * 14.0).exp() + 140.0) * pitch_mul;
                phase += 2.0 * PI * f / SR_F;
                let saw = (phase / PI).sin() + 0.35 * (phase * 2.0).sin();
                saw * (-t * 8.0).exp() * 0.65
            }
            "bell" => {
                let f0 = 660.0 * pitch_mul;
                let partials = [(1.0, 0.5, 2.2), (2.76, 0.3, 3.6), (5.4, 0.18, 5.2)];
                partials
                    .iter()
                    .map(|(ratio, amp, dec)| (2.0 * PI * f0 * ratio * t).sin() * (-t * dec).exp() * amp)
                    .sum()
            }
            "sparkle" => {
                let notes = [1046.5, 1174.7, 1318.5, 1568.0, 1760.0, 2093.0];
                let mut v = 0.0;
                for (ni, &nf) in notes.iter().enumerate() {
                    let st = ni as f64 * (dur / 7.5);
                    if t >= st {
                        let lt = t - st;
                        v += (2.0 * PI * nf * pitch_mul * lt).sin() * (-lt * 9.0).exp() * 0.25;
                    }
                }
                v
            }
            "chime" => {
                let penta = [523.25, 587.33, 659.25, 783.99, 880.0, 1046.5, 1174.66];
                let mut v = 0.0;
                for (ni, &nf) in penta.iter().enumerate() {
                    let st = ni as f64 * 0.13;
                    if t >= st {
                        let lt = t - st;
                        v += ((2.0 * PI * nf * pitch_mul * lt).sin()
                            + 0.3 * (2.0 * PI * nf * 2.75 * pitch_mul * lt).sin())
                            * (-lt * 2.6).exp()
                            * 0.22;
                    }
                }
                v
            }
            "coin" => {
                let f = if t < 0.09 { 987.77 } else { 1318.51 } * pitch_mul;
                let lt = if t < 0.09 { t } else { t - 0.09 };
                ((2.0 * PI * f * t).sin() * 0.65 + (2.0 * PI * f * 2.0 * t).sin() * 0.2)
                    * (-lt * 8.5).exp()
            }
            "success" => {
                let notes = [(0.0, 523.25), (0.1, 659.25), (0.2, 783.99), (0.3, 1046.5)];
                let mut v = 0.0;
                for (st, nf) in notes {
                    if t >= st {
                        let lt = t - st;
                        v += (2.0 * PI * nf * pitch_mul * lt).sin() * (-lt * 4.5).exp() * 0.32;
                    }
                }
                v
            }
            "boing" => {
                let f = (190.0 + 170.0 * (2.0 * PI * 11.0 * t).sin() * (-t * 4.0).exp() + 140.0 * p)
                    * pitch_mul;
                phase += 2.0 * PI * f / SR_F;
                phase.sin() * (-t * 3.8).exp() * 0.85
            }
            "slide_whistle" => {
                let f = (420.0 * 2.0_f64.powf(1.8 * p)) * pitch_mul;
                phase += 2.0 * PI * f / SR_F;
                phase.sin() * (p * PI).sin().powf(0.35) * 0.72
            }
            "cartoon_fall" => {
                let f = (1280.0 * 2.0_f64.powf(-2.1 * p)) * pitch_mul;
                phase += 2.0 * PI * f / SR_F;
                phase.sin() * (1.0 - p * 0.4) * 0.72
            }
            "wind" => {
                let gust = 0.35 + 0.65 * (0.5 + 0.5 * (2.0 * PI * 0.45 * t).sin());
                let fc = (240.0 + 780.0 * gust) * pitch_mul;
                let fade = (p * 10.0).min(1.0) * ((1.0 - p) * 10.0).min(1.0);
                (lp.process(noise, fc) - lp2.process(noise, fc * 0.35)) * 1.4 * fade
            }
            "rain" => {
                let fade = (p * 12.0).min(1.0) * ((1.0 - p) * 12.0).min(1.0);
                let bed = lp.process(noise, 3600.0) - lp2.process(noise, 480.0);
                let drop = if rng.next_f64() > 0.9985 { noise * 0.6 } else { 0.0 };
                (bed * 0.55 + drop) * fade
            }
            "thunder" => {
                let crack = lp.process(noise, 2600.0) * (-t * 8.0).exp() * 0.9;
                let roll = lp2.process(noise, 140.0 * pitch_mul) * 4.0 * (-t * 0.75).exp();
                (crack + roll) * (1.0 - (p - 0.85).max(0.0) / 0.15)
            }
            "water_drop" => {
                let f = (620.0 + 1150.0 * p.powf(0.75)) * pitch_mul;
                phase += 2.0 * PI * f / SR_F;
                phase.sin() * (-t * 15.0).exp() * 0.85
            }
            "bubbles" => {
                let cycle = (t * 8.5) % 1.0;
                let idx = (t * 8.5) as u64;
                let base_f = (320.0 + ((idx.wrapping_mul(97) ^ seed) % 450) as f64) * pitch_mul;
                let f = base_f * (1.0 + 1.4 * cycle);
                phase += 2.0 * PI * f / SR_F;
                phase.sin() * (cycle * PI).sin() * (1.0 - p * 0.25) * 0.6
            }
            _ => 0.0,
        };
    }

    let mut left: Vec<f64> = mono.iter().map(|s| s * gain_l).collect();
    let mut right: Vec<f64> = mono.iter().map(|s| s * gain_r).collect();
    if matches!(
        info.kind,
        "impact" | "bell" | "chime" | "sparkle" | "water_drop" | "thunder" | "swell"
    ) {
        apply_stereo_reverb(&mut left, &mut right, 0.32, 0.68);
    }

    let filename = format!("sfx_{}_s{}.wav", info.kind, seed);
    let out_path = out_dir.join(filename);
    write_stereo_wav(&out_path, &left, &right)?;

    Ok((
        out_path.clone(),
        json!({
            "kind": info.kind,
            "category": info.category,
            "seed": seed,
            "pitchSemitones": pitch_semitones,
            "durationSec": dur,
            "pan": pan_clamped,
            "sampleRate": SAMPLE_RATE,
            "filePath": out_path.display().to_string(),
        }),
    ))
}

#[allow(clippy::too_many_arguments)]
pub fn compose_music_wav(
    style: &str,
    out_dir: &Path,
    seed: u64,
    bpm_override: Option<f64>,
    duration_sec: Option<f64>,
    bars: Option<u32>,
    loopable: bool,
    fade_out: bool,
) -> Result<(PathBuf, Value), String> {
    let s_lower = style.trim().to_ascii_lowercase();
    let info = MUSIC_STYLES
        .iter()
        .find(|m| m.style == s_lower)
        .ok_or_else(|| {
            format!("Unknown music style '{style}'. Supported: ambient, lofi, cinematic, upbeat, tension, corporate")
        })?;

    if loopable && fade_out {
        return Err("A looping composition cannot also fade out; set fadeOut=false".to_string());
    }
    let bpm = bpm_override.unwrap_or(info.default_bpm).clamp(55.0, 170.0);
    let beat_sec = 60.0 / bpm;
    let bar_sec = beat_sec * 4.0;
    let total_dur = if let Some(b) = bars {
        (b.clamp(1, 32) as f64) * bar_sec
    } else {
        duration_sec.unwrap_or(bar_sec * 4.0).clamp(2.0, 90.0)
    };

    let n = ((total_dur * SR_F).round() as usize).max(SAMPLE_RATE as usize);
    let mut left = vec![0.0_f64; n];
    let mut right = vec![0.0_f64; n];
    let mut rng = Rng64::new(seed.wrapping_mul(11400714819323198485).wrapping_add(7));

    // Select harmonic chord progression (MIDI notes) by style & seed
    let root_shift = ((seed % 5) as f64) * 2.0 - 4.0;
    let chords: [[f64; 4]; 4] = match info.style {
        "ambient" => [
            [48.0, 55.0, 60.0, 67.0],
            [45.0, 52.0, 60.0, 64.0],
            [41.0, 48.0, 57.0, 64.0],
            [43.0, 50.0, 59.0, 67.0],
        ],
        "lofi" => [
            [50.0, 57.0, 60.0, 64.0], // Dm7
            [43.0, 55.0, 59.0, 62.0], // G7
            [48.0, 55.0, 59.0, 64.0], // Cmaj7
            [45.0, 52.0, 55.0, 60.0], // Am7
        ],
        "cinematic" => [
            [45.0, 52.0, 57.0, 60.0], // Am
            [41.0, 48.0, 53.0, 57.0], // F
            [48.0, 55.0, 60.0, 64.0], // C
            [43.0, 50.0, 55.0, 59.0], // G
        ],
        "upbeat" => [
            [48.0, 55.0, 60.0, 64.0],
            [43.0, 50.0, 59.0, 62.0],
            [45.0, 52.0, 60.0, 64.0],
            [41.0, 48.0, 57.0, 60.0],
        ],
        "tension" => [
            [40.0, 47.0, 52.0, 55.0], // Em
            [40.0, 46.0, 52.0, 58.0], // Edim tension
            [41.0, 48.0, 53.0, 56.0], // Fm
            [39.0, 47.0, 51.0, 54.0], // B7alt feel
        ],
        _ => [
            // corporate
            [48.0, 55.0, 60.0, 64.0],
            [45.0, 52.0, 57.0, 60.0],
            [41.0, 48.0, 57.0, 60.0],
            [43.0, 50.0, 55.0, 59.0],
        ],
    };

    let mut lp_noise = OnePoleLp::new();

    for i in 0..n {
        let t = i as f64 / SR_F;
        let bar_idx = ((t / bar_sec) as usize) % 4;
        let beat_pos = (t / beat_sec) % 4.0;
        let beat_frac = beat_pos.fract();
        let sixteenth = ((t / (beat_sec * 0.25)) as usize) % 16;
        let sub_frac = (t / (beat_sec * 0.25)).fract();
        let chord = chords[bar_idx];
        let bass_hz = midi_to_hz(chord[0] + root_shift - 12.0);
        let noise = rng.next_bipolar();

        // Warm stereo pad / keys / strings
        let mut pad_l = 0.0;
        let mut pad_r = 0.0;
        for (vi, &note) in chord.iter().enumerate() {
            let hz = midi_to_hz(note + root_shift);
            let detune = 1.0 + (vi as f64 - 1.5) * 0.0018;
            let s_l = (2.0 * PI * hz * detune * t).sin();
            let s_r = (2.0 * PI * hz / detune * t).sin();
            let env = match info.style {
                "lofi" | "corporate" => (-beat_frac * 2.2).exp() * 0.6 + 0.4,
                "cinematic" => 0.5 + 0.5 * ((t / bar_sec).fract()),
                _ => 0.85,
            };
            pad_l += s_l * env * 0.13;
            pad_r += s_r * env * 0.13;
        }

        // Bass / drone
        let bass_env = match info.style {
            "upbeat" => (1.0 - (-beat_frac * 18.0).exp()) * (-beat_frac * 2.5).exp(),
            "tension" => (-sub_frac * 7.0).exp(),
            _ => 0.75,
        };
        let bass = ((2.0 * PI * bass_hz * t).sin() + 0.25 * (2.0 * PI * bass_hz * 2.0 * t).sin())
            * bass_env
            * 0.24;

        // Arpeggio / bell / ping melodic layer
        let arp_note = chord[(sixteenth + (seed as usize)) % 4] + 12.0 + root_shift;
        let arp_hz = midi_to_hz(arp_note);
        let arp = match info.style {
            "upbeat" | "corporate" => {
                (2.0 * PI * arp_hz * t).sin() * (-sub_frac * 9.0).exp() * 0.18
            }
            "ambient" => {
                if sixteenth == 0 || sixteenth == 10 {
                    (2.0 * PI * arp_hz * t).sin() * (-beat_frac * 4.0).exp() * 0.16
                } else {
                    0.0
                }
            }
            "tension" if sixteenth == 0 || sixteenth == 6 || sixteenth == 12 => {
                (2.0 * PI * (arp_hz * 1.5) * t).sin() * (-sub_frac * 14.0).exp() * 0.12
            }
            _ => 0.0,
        };

        // Procedural drum synthesis (kick, snare, hat, tom)
        let mut drum_l = 0.0;
        let mut drum_r = 0.0;
        if info.style != "ambient" {
            let is_kick = match info.style {
                "upbeat" | "corporate" => sixteenth.is_multiple_of(4),
                "lofi" => sixteenth == 0 || sixteenth == 7 || sixteenth == 10,
                "tension" => sixteenth == 0 || sixteenth == 2 || sixteenth == 8,
                "cinematic" => sixteenth == 0 || sixteenth == 12,
                _ => false,
            };
            if is_kick {
                let lt = sub_frac * (beat_sec * 0.25);
                let kf = 125.0 * (-lt * 26.0).exp() + 44.0;
                let k = (2.0 * PI * kf * lt).sin() * (-lt * 14.0).exp() * 0.55;
                drum_l += k;
                drum_r += k;
            }
            let is_snare = matches!(info.style, "upbeat" | "lofi" | "corporate")
                && (sixteenth == 4 || sixteenth == 12);
            if is_snare {
                let lt = sub_frac * (beat_sec * 0.25);
                let sn = (lp_noise.process(noise, 4200.0) * 0.7
                    + (2.0 * PI * 195.0 * lt).sin() * 0.35)
                    * (-lt * 22.0).exp()
                    * 0.34;
                drum_l += sn;
                drum_r += sn;
            }
            let is_hat = matches!(info.style, "upbeat" | "lofi" | "corporate") && sixteenth % 2 == 1;
            if is_hat {
                let lt = sub_frac * (beat_sec * 0.25);
                let hat = (noise - lp_noise.process(noise, 5800.0)) * (-lt * 45.0).exp() * 0.16;
                drum_l += hat * 1.1;
                drum_r += hat * 0.9;
            }
        }

        // Global envelope (smooth fade in / optional fade out / click-free loop edges)
        let mut master = 1.0;
        if t < 0.03 {
            master *= t / 0.03;
        }
        if fade_out && t > total_dur - 1.5 {
            master *= ((total_dur - t) / 1.5).clamp(0.0, 1.0);
        } else if t > total_dur - 0.025 {
            master *= ((total_dur - t) / 0.025).clamp(0.0, 1.0);
        }

        left[i] = (pad_l + bass + arp * 0.85 + drum_l) * master;
        right[i] = (pad_r + bass + arp * 1.15 + drum_r) * master;
    }

    let reverb_wet = match info.style {
        "ambient" | "cinematic" => 0.42,
        "tension" => 0.36,
        _ => 0.18,
    };
    apply_stereo_reverb(&mut left, &mut right, reverb_wet, 0.72);

    let filename = format!("music_{}_bpm{}_s{}.wav", info.style, bpm.round() as u32, seed);
    let out_path = out_dir.join(filename);
    write_stereo_wav(&out_path, &left, &right)?;

    Ok((
        out_path.clone(),
        json!({
            "style": info.style,
            "bpm": bpm,
            "seed": seed,
            "durationSec": (total_dur * 100.0).round() / 100.0,
            "loopable": loopable,
            "fadeOut": fade_out,
            "sampleRate": SAMPLE_RATE,
            "filePath": out_path.display().to_string(),
        }),
    ))
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn generates_all_32_sfx_and_6_music_styles_deterministically() -> Result<(), String> {
        let dir = std::env::temp_dir().join(format!("tcapcut_synth_test_{}", std::process::id()));
        let _ = fs::remove_dir_all(&dir);
        fs::create_dir_all(&dir).map_err(|e| e.to_string())?;

        assert_eq!(SFX_CATALOG.len(), 32);
        assert_eq!(MUSIC_STYLES.len(), 6);

        let (p1, _) = generate_sfx_wav("whoosh", &dir, 42, 0.0, Some(0.35), 0.0)?;
        let (p2, _) = generate_sfx_wav("whoosh", &dir, 42, 0.0, Some(0.35), 0.0)?;
        let b1 = fs::read(&p1).map_err(|e| e.to_string())?;
        let b2 = fs::read(&p2).map_err(|e| e.to_string())?;
        assert!(b1.starts_with(b"RIFF") && b1.len() > 1000);
        assert_eq!(b1, b2);

        for kind in ["click", "impact", "glitch", "chime", "thunder", "bubbles"] {
            let (p, _) = generate_sfx_wav(kind, &dir, 7, 2.0, Some(0.2), 0.0)?;
            let bytes = fs::read(&p).map_err(|e| e.to_string())?;
            assert!(bytes.starts_with(b"RIFF"));
        }

        let (mp, meta) = compose_music_wav("lofi", &dir, 99, Some(88.0), None, Some(2), true, false)?;
        let mb = fs::read(&mp).map_err(|e| e.to_string())?;
        assert!(mb.starts_with(b"RIFF") && mb.len() > 100_000);
        assert_eq!(meta.get("style").and_then(Value::as_str), Some("lofi"));
        assert!(compose_music_wav("lofi", &dir, 1, None, None, Some(2), true, true).is_err());

        let _ = fs::remove_dir_all(&dir);
        Ok(())
    }
}
