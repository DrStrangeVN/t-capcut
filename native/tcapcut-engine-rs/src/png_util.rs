// language: Rust, file: native/tcapcut-engine-rs/src/png_util.rs, runtime: Tokio/macOS arm64, target: T-CapCut Rust Engine v11
//! Pure safe Rust PNG encoder, base64 encoder, and audio waveform PNG renderer.
//! Zero external crates, zero unsafe, zero unwrap/expect.

use std::path::Path;
use std::process::Stdio;

use serde_json::{Value, json};
use tokio::process::Command;

const BASE64_TABLE: &[u8; 64] =
    b"ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/";

pub fn encode_base64(input: &[u8]) -> String {
    let mut out = String::with_capacity(input.len().div_ceil(3) * 4);
    let mut i = 0;
    while i < input.len() {
        let b0 = input[i];
        let b1 = if i + 1 < input.len() { input[i + 1] } else { 0 };
        let b2 = if i + 2 < input.len() { input[i + 2] } else { 0 };
        let n = ((b0 as u32) << 16) | ((b1 as u32) << 8) | (b2 as u32);

        out.push(BASE64_TABLE[((n >> 18) & 0x3f) as usize] as char);
        out.push(BASE64_TABLE[((n >> 12) & 0x3f) as usize] as char);
        if i + 1 < input.len() {
            out.push(BASE64_TABLE[((n >> 6) & 0x3f) as usize] as char);
        } else {
            out.push('=');
        }
        if i + 2 < input.len() {
            out.push(BASE64_TABLE[(n & 0x3f) as usize] as char);
        } else {
            out.push('=');
        }
        i += 3;
    }
    out
}

fn crc32(data: &[u8]) -> u32 {
    let mut crc: u32 = 0xffff_ffff;
    for &byte in data {
        crc ^= byte as u32;
        for _ in 0..8 {
            if (crc & 1) != 0 {
                crc = (crc >> 1) ^ 0xedb8_8320;
            } else {
                crc >>= 1;
            }
        }
    }
    !crc
}

fn adler32(data: &[u8]) -> u32 {
    let mut s1: u32 = 1;
    let mut s2: u32 = 0;
    for &b in data {
        s1 = (s1 + b as u32) % 65521;
        s2 = (s2 + s1) % 65521;
    }
    (s2 << 16) | s1
}

fn push_chunk(out: &mut Vec<u8>, chunk_type: &[u8; 4], payload: &[u8]) {
    let len = payload.len() as u32;
    out.extend_from_slice(&len.to_be_bytes());
    let crc_start = out.len();
    out.extend_from_slice(chunk_type);
    out.extend_from_slice(payload);
    let c = crc32(&out[crc_start..]);
    out.extend_from_slice(&c.to_be_bytes());
}

/// Encode raw RGBA8 pixel buffer (width * height * 4 bytes) into a standard RFC 2083 PNG.
pub fn encode_rgba_png(width: u32, height: u32, rgba: &[u8]) -> Result<Vec<u8>, String> {
    let expected = (width as usize)
        .checked_mul(height as usize)
        .and_then(|n| n.checked_mul(4))
        .ok_or_else(|| "PNG dimensions overflow".to_string())?;
    if rgba.len() < expected || width == 0 || height == 0 {
        return Err("Invalid RGBA buffer size for PNG encoding".to_string());
    }

    let row_bytes = (width as usize) * 4;
    let raw_len = (row_bytes + 1) * (height as usize);
    let mut raw = Vec::with_capacity(raw_len);
    for y in 0..(height as usize) {
        raw.push(0u8); // Filter type 0 (None)
        let start = y * row_bytes;
        raw.extend_from_slice(&rgba[start..start + row_bytes]);
    }

    // Wrap raw scanlines in valid RFC 1950 zlib stream using uncompressed DEFLATE stored blocks (<= 65535 bytes each).
    let mut zlib = Vec::with_capacity(raw.len() + (raw.len() / 65535 + 2) * 5 + 6);
    zlib.push(0x78); // CMF: Deflate, 32K window
    zlib.push(0x01); // FLG: no dict, check bits valid (0x7801 % 31 == 0)

    let mut offset = 0usize;
    while offset < raw.len() {
        let remaining = raw.len() - offset;
        let block_len = remaining.min(65535);
        let is_final = offset + block_len >= raw.len();
        zlib.push(if is_final { 0x01 } else { 0x00 });
        let len16 = block_len as u16;
        let nlen16 = !len16;
        zlib.extend_from_slice(&len16.to_le_bytes());
        zlib.extend_from_slice(&nlen16.to_le_bytes());
        zlib.extend_from_slice(&raw[offset..offset + block_len]);
        offset += block_len;
    }
    zlib.extend_from_slice(&adler32(&raw).to_be_bytes());

    let mut png = Vec::with_capacity(zlib.len() + 64);
    png.extend_from_slice(&[137, 80, 78, 71, 13, 10, 26, 10]);

    let mut ihdr = Vec::with_capacity(13);
    ihdr.extend_from_slice(&width.to_be_bytes());
    ihdr.extend_from_slice(&height.to_be_bytes());
    ihdr.push(8); // bit depth
    ihdr.push(6); // color type RGBA
    ihdr.push(0); // compression
    ihdr.push(0); // filter
    ihdr.push(0); // interlace
    push_chunk(&mut png, b"IHDR", &ihdr);
    push_chunk(&mut png, b"IDAT", &zlib);
    push_chunk(&mut png, b"IEND", &[]);
    Ok(png)
}

fn set_px(buf: &mut [u8], w: u32, h: u32, x: i32, y: i32, rgba: [u8; 4]) {
    if x < 0 || y < 0 || x >= w as i32 || y >= h as i32 {
        return;
    }
    let idx = ((y as u32 * w + x as u32) * 4) as usize;
    if idx + 3 < buf.len() {
        let a = rgba[3] as f32 / 255.0;
        let inv = 1.0 - a;
        buf[idx] = (rgba[0] as f32 * a + buf[idx] as f32 * inv) as u8;
        buf[idx + 1] = (rgba[1] as f32 * a + buf[idx + 1] as f32 * inv) as u8;
        buf[idx + 2] = (rgba[2] as f32 * a + buf[idx + 2] as f32 * inv) as u8;
        buf[idx + 3] = 255;
    }
}

/// Render a high-contrast dark studio audio waveform PNG from peak/RMS bins.
pub fn render_waveform_png(
    peaks: &[f32],
    rms: &[f32],
    width: u32,
    height: u32,
) -> Result<Vec<u8>, String> {
    let w = width.clamp(160, 1920);
    let h = height.clamp(64, 600);
    let mut buf = vec![0u8; (w as usize) * (h as usize) * 4];

    // Background dark gradient
    for y in 0..h {
        let t = y as f32 / (h.max(1) as f32);
        let r = (10.0 + t * 6.0) as u8;
        let g = (14.0 + t * 8.0) as u8;
        let b = (24.0 + t * 12.0) as u8;
        for x in 0..w {
            let idx = ((y * w + x) * 4) as usize;
            buf[idx] = r;
            buf[idx + 1] = g;
            buf[idx + 2] = b;
            buf[idx + 3] = 255;
        }
    }

    let mid_y = (h / 2) as i32;
    // Grid lines: center, +-50%, +-25%
    for frac in [0.25_f32, 0.5_f32, 0.75_f32] {
        let gy = (frac * h as f32).round() as i32;
        let col = if (frac - 0.5).abs() < 0.01 {
            [148, 163, 184, 90]
        } else {
            [148, 163, 184, 35]
        };
        for x in 0..w as i32 {
            set_px(&mut buf, w, h, x, gy, col);
        }
    }
    // Vertical quarter-time markers
    for q in 1..4 {
        let gx = ((w * q) / 4) as i32;
        for y in 0..h as i32 {
            set_px(&mut buf, w, h, gx, y, [148, 163, 184, 30]);
        }
    }

    if !peaks.is_empty() {
        let max_half = (h as f32 * 0.44).max(4.0);
        for x in 0..w {
            let idx = ((x as usize) * peaks.len()) / (w as usize).max(1);
            let p = peaks.get(idx).copied().unwrap_or(0.0).clamp(0.0, 1.0);
            let r_val = rms.get(idx).copied().unwrap_or(p * 0.6).clamp(0.0, 1.0);
            let peak_h = (p * max_half).round() as i32;
            let rms_h = (r_val * max_half).round() as i32;
            let is_hot = p > 0.92;
            let peak_col = if is_hot {
                [251, 113, 133, 210]
            } else {
                [34, 211, 238, 180]
            };
            let rms_col = if is_hot {
                [244, 63, 94, 240]
            } else {
                [56, 189, 248, 245]
            };

            for dy in -peak_h..=peak_h {
                set_px(&mut buf, w, h, x as i32, mid_y + dy, peak_col);
            }
            for dy in -rms_h..=rms_h {
                set_px(&mut buf, w, h, x as i32, mid_y + dy, rms_col);
            }
        }
    }

    encode_rgba_png(w, h, &buf)
}

/// Extract audio PCM via ffmpeg over `[start_sec, start_sec + duration_sec]` and return
/// both a rendered waveform PNG (base64) and peak/RMS metrics.
pub async fn extract_audio_waveform_png(
    source_path: &Path,
    start_sec: f64,
    duration_sec: f64,
    width: u32,
    height: u32,
) -> Result<(Vec<u8>, Value), String> {
    if !source_path.exists() {
        return Err(format!("Source file not found: {}", source_path.display()));
    }
    let start = start_sec.max(0.0);
    let dur = duration_sec.clamp(0.1, 300.0);
    let w = width.clamp(200, 1600);
    let h = height.clamp(80, 480);

    let out = Command::new("ffmpeg")
        .args([
            "-v",
            "error",
            "-ss",
            &format!("{start:.3}"),
            "-t",
            &format!("{dur:.3}"),
            "-i",
        ])
        .arg(source_path)
        .args([
            "-vn",
            "-ac",
            "1",
            "-ar",
            "16000",
            "-f",
            "s16le",
            "pipe:1",
        ])
        .stdin(Stdio::null())
        .output()
        .await
        .map_err(|e| format!("ffmpeg waveform decode failed: {e}"))?;

    if !out.status.success() {
        let stderr = String::from_utf8_lossy(&out.stderr);
        return Err(format!("Source has no decodable audio stream: {stderr}"));
    }

    let bytes = &out.stdout;
    let total_samples = bytes.len() / 2;
    if total_samples == 0 {
        return Err("Audio interval produced zero PCM samples".to_string());
    }

    let bins = (w as usize).min(total_samples).max(1);
    let samples_per_bin = (total_samples / bins).max(1);
    let mut peaks = Vec::with_capacity(bins);
    let mut rms_bins = Vec::with_capacity(bins);
    let mut global_peak = 0.0_f32;
    let mut global_sq_sum = 0.0_f64;

    for b in 0..bins {
        let s0 = b * samples_per_bin;
        let s1 = ((b + 1) * samples_per_bin).min(total_samples);
        let mut max_v = 0.0_f32;
        let mut sq = 0.0_f64;
        for idx in s0..s1 {
            let lo = bytes[idx * 2];
            let hi = bytes[idx * 2 + 1];
            let sample = i16::from_le_bytes([lo, hi]) as f32 / 32768.0;
            let abs = sample.abs();
            if abs > max_v {
                max_v = abs;
            }
            sq += (sample as f64) * (sample as f64);
        }
        let n = (s1 - s0).max(1) as f64;
        let r = (sq / n).sqrt() as f32;
        if max_v > global_peak {
            global_peak = max_v;
        }
        global_sq_sum += sq;
        peaks.push(max_v);
        rms_bins.push(r);
    }

    let global_rms = (global_sq_sum / total_samples as f64).sqrt();
    let peak_db = if global_peak > 1e-6 {
        20.0 * (global_peak as f64).log10()
    } else {
        -96.0
    };
    let rms_db = if global_rms > 1e-6 {
        20.0 * global_rms.log10()
    } else {
        -96.0
    };

    let png = render_waveform_png(&peaks, &rms_bins, w, h)?;
    let summary_bins: Vec<f32> = peaks
        .iter()
        .step_by((peaks.len() / 64).max(1))
        .map(|v| (v * 1000.0).round() / 1000.0)
        .collect();

    let meta = json!({
        "startSec": start,
        "durationSec": dur,
        "width": w,
        "height": h,
        "peakLinear": ((global_peak as f64) * 10000.0).round() / 10000.0,
        "peakDb": (peak_db * 100.0).round() / 100.0,
        "rmsDb": (rms_db * 100.0).round() / 100.0,
        "sampleCount": total_samples,
        "peakPreview64": summary_bins,
    });
    Ok((png, meta))
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn encodes_valid_png_and_base64() -> Result<(), String> {
        let peaks = vec![0.1, 0.4, 0.9, 0.5, 0.2, 0.8];
        let rms = vec![0.05, 0.2, 0.6, 0.3, 0.1, 0.5];
        let png = render_waveform_png(&peaks, &rms, 240, 96)?;
        assert!(png.starts_with(&[137, 80, 78, 71, 13, 10, 26, 10]));
        let b64 = encode_base64(&png);
        assert!(b64.starts_with("iVBORw0KGgo"));
        Ok(())
    }
}
