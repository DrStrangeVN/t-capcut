// language: Rust, file: native/tcapcut-engine-rs/src/media.rs, runtime: Tokio/macOS arm64, target: T-CapCut Rust Engine Phase 2
use std::env;
use std::fs;
use std::os::unix::fs::PermissionsExt;
use std::path::{Path, PathBuf};
use std::process::Stdio;
use std::time::Instant;

use serde_json::{Value, json};
use tokio::process::Command;

use crate::db::now_ms;

const US_PER_SEC: f64 = 1_000_000.0;

pub fn parse_fraction_fps(raw: &str) -> f64 {
    let trimmed = raw.trim();
    if trimmed.is_empty() || trimmed == "0/0" {
        return 30.0;
    }
    if let Some((num_s, den_s)) = trimmed.split_once('/')
        && let (Ok(num), Ok(den)) = (num_s.parse::<f64>(), den_s.parse::<f64>())
        && den > 0.0
    {
        return ((num / den) * 100.0).round() / 100.0;
    }
    trimmed.parse::<f64>().unwrap_or(30.0)
}

fn is_executable(path: &Path) -> bool {
    fs::metadata(path).is_ok_and(|m| m.is_file() && (m.permissions().mode() & 0o111) != 0)
}

pub fn resolve_vision_binary() -> Option<PathBuf> {
    if let Ok(explicit) = env::var("TCAPCUT_VISION_BIN") {
        let p = PathBuf::from(explicit.trim());
        if is_executable(&p) {
            return Some(p);
        }
    }
    if let Ok(exe) = env::current_exe()
        && let Some(dir) = exe.parent()
    {
        let sibling = dir.join("tcapcut-vision");
        if is_executable(&sibling) {
            return Some(sibling);
        }
        let repo_bin = dir.join("..").join("..").join("bin").join("tcapcut-vision");
        if is_executable(&repo_bin) {
            return Some(repo_bin);
        }
    }
    let candidates = [
        PathBuf::from("/Applications/T-CapCut.app/Contents/Resources/native/bin/tcapcut-vision"),
        PathBuf::from("native/bin/tcapcut-vision"),
    ];
    candidates.into_iter().find(|p| is_executable(p))
}

pub fn should_auto_proxy(asset: &Value) -> bool {
    if asset.get("kind").and_then(Value::as_str) != Some("video") {
        return false;
    }
    let width = asset.get("width").and_then(Value::as_u64).unwrap_or(0);
    let height = asset.get("height").and_then(Value::as_u64).unwrap_or(0);
    let fps = asset.get("fps").and_then(Value::as_f64).unwrap_or(0.0);
    let size = asset
        .get("fileSizeBytes")
        .and_then(Value::as_u64)
        .unwrap_or(0);
    width >= 2560 || height >= 1440 || (width >= 1920 && fps >= 59.0) || size >= 80 * 1024 * 1024
}

pub async fn probe_media_native(file_path: &Path, asset_id: &str) -> Result<Value, String> {
    if !file_path.exists() {
        return Err(format!(
            "Media file does not exist: {}",
            file_path.display()
        ));
    }
    let meta = fs::metadata(file_path).map_err(|e| e.to_string())?;
    let abs_path = fs::canonicalize(file_path).unwrap_or_else(|_| file_path.to_path_buf());

    let out = Command::new("ffprobe")
        .args([
            "-v",
            "quiet",
            "-print_format",
            "json",
            "-show_format",
            "-show_streams",
        ])
        .arg(&abs_path)
        .stdin(Stdio::null())
        .output()
        .await
        .map_err(|e| format!("ffprobe execution failed: {e}"))?;

    if !out.status.success() {
        return Err(format!("ffprobe exited with status {}", out.status));
    }

    let info: Value =
        serde_json::from_slice(&out.stdout).map_err(|e| format!("Invalid ffprobe JSON: {e}"))?;
    let streams = info
        .get("streams")
        .and_then(Value::as_array)
        .map(Vec::as_slice)
        .unwrap_or(&[]);

    let v_stream = streams
        .iter()
        .find(|s| s.get("codec_type").and_then(Value::as_str) == Some("video"));
    let a_stream = streams
        .iter()
        .find(|s| s.get("codec_type").and_then(Value::as_str) == Some("audio"));

    let raw_dur_sec = info
        .get("format")
        .and_then(|f| f.get("duration"))
        .and_then(Value::as_str)
        .and_then(|s| s.parse::<f64>().ok())
        .or_else(|| {
            v_stream
                .and_then(|v| v.get("duration"))
                .and_then(Value::as_str)
                .and_then(|s| s.parse::<f64>().ok())
        })
        .or_else(|| {
            a_stream
                .and_then(|a| a.get("duration"))
                .and_then(Value::as_str)
                .and_then(|s| s.parse::<f64>().ok())
        })
        .unwrap_or(5.0);

    let ext = abs_path
        .extension()
        .and_then(|e| e.to_str())
        .unwrap_or("")
        .to_ascii_lowercase();
    let is_image = a_stream.is_none()
        && v_stream.is_some()
        && matches!(
            ext.as_str(),
            "png" | "jpg" | "jpeg" | "webp" | "bmp" | "tif" | "tiff" | "avif"
        );
    let kind = if is_image {
        "image"
    } else if v_stream.is_some() {
        "video"
    } else {
        "audio"
    };
    let duration_us = if is_image {
        5_000_000_i64
    } else {
        ((raw_dur_sec * US_PER_SEC).round() as i64).max(100_000)
    };

    let color_transfer = v_stream
        .and_then(|v| v.get("color_transfer"))
        .and_then(Value::as_str)
        .unwrap_or("");
    let color_space = match color_transfer {
        "arib-std-b67" => "hdr-hlg",
        "smpte2084" => "hdr-pq",
        _ => "sdr-709",
    };

    let fps = v_stream
        .and_then(|v| {
            v.get("avg_frame_rate")
                .and_then(Value::as_str)
                .or_else(|| v.get("r_frame_rate").and_then(Value::as_str))
        })
        .map(parse_fraction_fps)
        .unwrap_or(0.0);

    let name = abs_path
        .file_name()
        .and_then(|n| n.to_str())
        .unwrap_or("media")
        .to_string();

    Ok(json!({
        "id": asset_id,
        "name": name,
        "kind": kind,
        "sourcePath": abs_path.display().to_string(),
        "durationUs": duration_us,
        "width": v_stream.and_then(|v| v.get("width")).and_then(Value::as_u64).unwrap_or(0),
        "height": v_stream.and_then(|v| v.get("height")).and_then(Value::as_u64).unwrap_or(0),
        "fps": fps,
        "hasAudio": a_stream.is_some(),
        "codecVideo": v_stream.and_then(|v| v.get("codec_name")).and_then(Value::as_str),
        "codecAudio": a_stream.and_then(|a| a.get("codec_name")).and_then(Value::as_str),
        "colorSpace": color_space,
        "fileSizeBytes": meta.len(),
        "createdAt": now_ms(),
        "proxyStatus": "none",
        "filmstripCols": if is_image { 1 } else { 24 }
    }))
}

pub async fn generate_proxy_native(
    source_path: &Path,
    asset_id: &str,
    cache_dir: &Path,
) -> Result<PathBuf, String> {
    fs::create_dir_all(cache_dir).map_err(|e| e.to_string())?;
    let out_path = cache_dir.join(format!("{asset_id}_proxy.mp4"));
    if out_path.exists() && fs::metadata(&out_path).is_ok_and(|m| m.len() > 1024) {
        return Ok(out_path);
    }

    let vt_status = Command::new("ffmpeg")
        .args(["-y", "-i"])
        .arg(source_path)
        .args([
            "-vf",
            "scale='min(1280,iw)':-2",
            "-g",
            "15",
            "-keyint_min",
            "15",
            "-movflags",
            "+faststart",
            "-c:v",
            "h264_videotoolbox",
            "-b:v",
            "2800k",
            "-c:a",
            "aac",
            "-b:a",
            "128k",
        ])
        .arg(&out_path)
        .stdin(Stdio::null())
        .stdout(Stdio::null())
        .stderr(Stdio::null())
        .status()
        .await;

    if vt_status.is_ok_and(|s| s.success()) {
        return Ok(out_path);
    }

    let sw_status = Command::new("ffmpeg")
        .args(["-y", "-i"])
        .arg(source_path)
        .args([
            "-vf",
            "scale='min(1280,iw)':-2",
            "-g",
            "15",
            "-keyint_min",
            "15",
            "-movflags",
            "+faststart",
            "-c:v",
            "libx264",
            "-preset",
            "ultrafast",
            "-crf",
            "24",
            "-c:a",
            "aac",
            "-b:a",
            "128k",
        ])
        .arg(&out_path)
        .stdin(Stdio::null())
        .stdout(Stdio::null())
        .stderr(Stdio::null())
        .status()
        .await
        .map_err(|e| format!("ffmpeg proxy generation failed: {e}"))?;

    if !sw_status.success() {
        return Err(format!("ffmpeg proxy exited with {sw_status}"));
    }
    Ok(out_path)
}

pub fn project_can_render_native_metal(project: &Value) -> bool {
    let Some(clips) = project.get("clips").and_then(Value::as_object) else {
        return false;
    };
    for c in clips.values() {
        if c.get("disabled").and_then(Value::as_bool) == Some(true) {
            continue;
        }
        let kind = c.get("kind").and_then(Value::as_str).unwrap_or("");
        if kind == "sticker" {
            return false;
        }
        if c.get("effects")
            .and_then(Value::as_array)
            .is_some_and(|arr| !arr.is_empty())
        {
            return false;
        }
        if c.get("chromaKey")
            .and_then(|ck| ck.get("enabled"))
            .and_then(Value::as_bool)
            == Some(true)
        {
            return false;
        }
    }
    true
}

#[allow(clippy::too_many_arguments)]
pub async fn render_project_native_metal(
    project: &Value,
    output_path: &Path,
    codec: &str,
    bitrate_kbps: u32,
    width_override: Option<u32>,
    height_override: Option<u32>,
    fps_override: Option<f64>,
    burn_subtitles: bool,
    loudnorm: bool,
    presets_assets_dir: &Path,
    luts_dir: &Path,
    temp_dir: &Path,
) -> Result<Value, String> {
    let t0 = Instant::now();
    let vision_bin = resolve_vision_binary()
        .ok_or_else(|| "tcapcut-vision binary not found for native-metal render".to_string())?;
    fs::create_dir_all(temp_dir).map_err(|e| e.to_string())?;
    if let Some(parent) = output_path.parent() {
        fs::create_dir_all(parent).map_err(|e| e.to_string())?;
    }

    let settings = project.get("settings");
    let width = width_override.unwrap_or_else(|| {
        settings
            .and_then(|s| s.get("width"))
            .and_then(Value::as_u64)
            .unwrap_or(1080) as u32
    }) & !1;
    let height = height_override.unwrap_or_else(|| {
        settings
            .and_then(|s| s.get("height"))
            .and_then(Value::as_u64)
            .unwrap_or(1920) as u32
    }) & !1;
    let fps = fps_override.unwrap_or_else(|| {
        settings
            .and_then(|s| s.get("fps"))
            .and_then(Value::as_f64)
            .unwrap_or(30.0)
    });

    let tracks = project
        .get("tracks")
        .and_then(Value::as_array)
        .map(Vec::as_slice)
        .unwrap_or(&[]);
    let assets = project.get("assets").and_then(Value::as_object);
    let clips_map = project.get("clips").and_then(Value::as_object);

    let mut max_end_us: i64 = 1_000_000;
    let mut video_clips: Vec<Value> = Vec::new();
    let mut text_overlays: Vec<Value> = Vec::new();
    let mut audio_sources: Vec<(String, i64, i64, i64, f64)> = Vec::new();

    if let Some(cm) = clips_map {
        for clip in cm.values() {
            if clip.get("disabled").and_then(Value::as_bool) == Some(true) {
                continue;
            }
            let st = clip
                .get("timelineStartUs")
                .and_then(Value::as_i64)
                .unwrap_or(0);
            let dur = clip.get("durationUs").and_then(Value::as_i64).unwrap_or(0);
            if dur <= 0 {
                continue;
            }
            max_end_us = max_end_us.max(st + dur);
            let kind = clip.get("kind").and_then(Value::as_str).unwrap_or("");
            let track_id = clip.get("trackId").and_then(Value::as_str).unwrap_or("");
            let z_idx = tracks
                .iter()
                .position(|tr| tr.get("id").and_then(Value::as_str) == Some(track_id))
                .unwrap_or(0);

            if (kind == "video" || kind == "image")
                && let Some(aid) = clip.get("assetId").and_then(Value::as_str)
                && let Some(asset) = assets.and_then(|m| m.get(aid))
                && let Some(src_path) = asset.get("sourcePath").and_then(Value::as_str)
            {
                let tr = clip.get("transform");
                let cg = clip.get("colorGrade");
                let lut_cube_path = cg
                    .and_then(|g| g.get("lutId"))
                    .and_then(Value::as_str)
                    .and_then(|lid| {
                        let clean = lid.trim_end_matches(".cube");
                        let c1 = luts_dir.join(format!("{clean}.cube"));
                        if c1.exists() {
                            return Some(c1.display().to_string());
                        }
                        let c2 = presets_assets_dir
                            .join("luts")
                            .join(format!("{clean}.cube"));
                        if c2.exists() {
                            return Some(c2.display().to_string());
                        }
                        None
                    });

                video_clips.push(json!({
                    "sourcePath": src_path,
                    "kind": kind,
                    "timelineStartUs": st,
                    "durationUs": dur,
                    "sourceStartUs": clip.get("sourceStartUs").and_then(Value::as_i64).unwrap_or(0),
                    "speedRate": clip.get("speed").and_then(|s| s.get("rate")).and_then(Value::as_f64).unwrap_or(1.0),
                    "x": tr.and_then(|t| t.get("x")).and_then(Value::as_f64).unwrap_or(0.0),
                    "y": tr.and_then(|t| t.get("y")).and_then(Value::as_f64).unwrap_or(0.0),
                    "scaleX": tr.and_then(|t| t.get("scaleX")).and_then(Value::as_f64).unwrap_or(1.0),
                    "scaleY": tr.and_then(|t| t.get("scaleY")).and_then(Value::as_f64).unwrap_or(1.0),
                    "rotationDeg": tr.and_then(|t| t.get("rotation")).and_then(Value::as_f64).unwrap_or(0.0),
                    "opacity": tr.and_then(|t| t.get("opacity")).and_then(Value::as_f64).unwrap_or(1.0),
                    "fillMode": tr.and_then(|t| t.get("fillMode")).and_then(Value::as_str).unwrap_or("cover"),
                    "brightness": cg.and_then(|g| g.get("brightness")).and_then(Value::as_f64).unwrap_or(0.0),
                    "contrast": cg.and_then(|g| g.get("contrast")).and_then(Value::as_f64).unwrap_or(0.0),
                    "saturation": cg.and_then(|g| g.get("saturation")).and_then(Value::as_f64).unwrap_or(0.0),
                    "exposure": cg.and_then(|g| g.get("exposure")).and_then(Value::as_f64).unwrap_or(0.0),
                    "lutCubePath": lut_cube_path,
                    "lutIntensity": cg.and_then(|g| g.get("lutIntensity")).and_then(Value::as_f64).unwrap_or(1.0),
                    "zIndex": z_idx
                }));

                if kind == "video"
                    && asset.get("hasAudio").and_then(Value::as_bool) == Some(true)
                    && clip
                        .get("audio")
                        .and_then(|a| a.get("muted"))
                        .and_then(Value::as_bool)
                        != Some(true)
                {
                    let vol = clip
                        .get("audio")
                        .and_then(|a| a.get("volume"))
                        .and_then(Value::as_f64)
                        .unwrap_or(1.0);
                    let src_st = clip
                        .get("sourceStartUs")
                        .and_then(Value::as_i64)
                        .unwrap_or(0);
                    audio_sources.push((src_path.to_string(), st, dur, src_st, vol));
                }
            } else if kind == "audio"
                && clip
                    .get("audio")
                    .and_then(|a| a.get("muted"))
                    .and_then(Value::as_bool)
                    != Some(true)
                && let Some(aid) = clip.get("assetId").and_then(Value::as_str)
                && let Some(asset) = assets.and_then(|m| m.get(aid))
                && let Some(src_path) = asset.get("sourcePath").and_then(Value::as_str)
            {
                let vol = clip
                    .get("audio")
                    .and_then(|a| a.get("volume"))
                    .and_then(Value::as_f64)
                    .unwrap_or(1.0);
                let src_st = clip
                    .get("sourceStartUs")
                    .and_then(Value::as_i64)
                    .unwrap_or(0);
                audio_sources.push((src_path.to_string(), st, dur, src_st, vol));
            } else if burn_subtitles
                && kind == "text"
                && let Some(txt) = clip.get("text")
            {
                let tr = clip.get("transform");
                text_overlays.push(json!({
                    "text": txt.get("text").and_then(Value::as_str).unwrap_or(""),
                    "timelineStartUs": st,
                    "durationUs": dur,
                    "x": tr.and_then(|t| t.get("x")).and_then(Value::as_f64).unwrap_or(0.0),
                    "y": tr.and_then(|t| t.get("y")).and_then(Value::as_f64).unwrap_or(0.55),
                    "scaleX": tr.and_then(|t| t.get("scaleX")).and_then(Value::as_f64).unwrap_or(1.0),
                    "scaleY": tr.and_then(|t| t.get("scaleY")).and_then(Value::as_f64).unwrap_or(1.0),
                    "fontSize": txt.get("fontSize").and_then(Value::as_f64).unwrap_or(52.0),
                    "fontFamily": txt.get("fontFamily").and_then(Value::as_str).unwrap_or("Helvetica Neue"),
                    "colorHex": txt.get("color").and_then(Value::as_str).unwrap_or("#FFFFFF"),
                    "strokeColorHex": txt.get("strokeColor").and_then(Value::as_str).unwrap_or("#000000"),
                    "strokeWidth": txt.get("strokeWidth").and_then(Value::as_f64).unwrap_or(3.0),
                    "bgColorHex": txt.get("backgroundColor").and_then(Value::as_str).unwrap_or("rgba(0,0,0,0)"),
                    "bgRadius": txt.get("backgroundRadius").and_then(Value::as_f64).unwrap_or(12.0),
                    "karaokeEnabled": txt.get("karaokeEnabled").and_then(Value::as_bool).unwrap_or(false),
                    "karaokeActiveColorHex": txt.get("karaokeActiveColor").and_then(Value::as_str).unwrap_or("#FACC15"),
                    "words": txt.get("words")
                }));
            }
        }
    }

    let stamp = now_ms();
    let manifest_path = temp_dir.join(format!("rs_metal_{stamp}.json"));
    let video_only = temp_dir.join(format!("rs_metal_vid_{stamp}.mp4"));

    let manifest = json!({
        "width": width,
        "height": height,
        "fps": fps,
        "durationUs": max_end_us,
        "codec": if codec == "hevc" { "hevc" } else { "h264" },
        "bitrateKbps": bitrate_kbps,
        "backgroundHex": settings
            .and_then(|s| s.get("canvasBackground"))
            .and_then(|b| b.get("color"))
            .and_then(Value::as_str)
            .unwrap_or("#000000"),
        "videoClips": video_clips,
        "textOverlays": text_overlays
    });
    fs::write(
        &manifest_path,
        serde_json::to_string(&manifest).map_err(|e| e.to_string())?,
    )
    .map_err(|e| e.to_string())?;

    let render_out = Command::new(&vision_bin)
        .arg("metal-render")
        .arg(&manifest_path)
        .arg(&video_only)
        .stdin(Stdio::null())
        .output()
        .await
        .map_err(|e| format!("tcapcut-vision metal-render spawn failed: {e}"))?;

    let _ = fs::remove_file(&manifest_path);
    if !render_out.status.success() {
        let _ = fs::remove_file(&video_only);
        let stderr = String::from_utf8_lossy(&render_out.stderr);
        return Err(format!("metal-render failed: {stderr}"));
    }

    let total_sec = format!("{:.3}", max_end_us as f64 / US_PER_SEC);
    if audio_sources.is_empty() {
        fs::copy(&video_only, output_path).map_err(|e| e.to_string())?;
    } else {
        let mut ff = Command::new("ffmpeg");
        ff.arg("-y").arg("-i").arg(&video_only);
        let mut chains: Vec<String> = Vec::new();
        let mut labels: Vec<String> = Vec::new();
        for (idx, (src, tl_st, dur, src_st, vol)) in audio_sources.iter().enumerate() {
            ff.arg("-i").arg(src);
            let s_start = (*src_st as f64 / US_PER_SEC).max(0.0);
            let s_end = ((*src_st + *dur) as f64 / US_PER_SEC).max(s_start + 0.05);
            let delay_ms = (*tl_st / 1000).max(0);
            let lbl = format!("[a{idx}]");
            chains.push(format!(
                "[{}:a]atrim=start={s_start:.3}:end={s_end:.3},asetpts=PTS-STARTPTS,volume={vol:.2},adelay={delay_ms}|{delay_ms}{lbl}",
                idx + 1
            ));
            labels.push(lbl);
        }
        let loud = if loudnorm {
            ",loudnorm=I=-14:TP=-1.0:LRA=11"
        } else {
            ""
        };
        if labels.len() == 1 {
            chains.push(format!(
                "{}apad=whole_dur={total_sec}{loud}[afinal]",
                labels[0]
            ));
        } else {
            chains.push(format!(
                "{}amix=inputs={}:duration=longest:normalize=0,apad=whole_dur={total_sec}{loud}[afinal]",
                labels.join(""),
                labels.len()
            ));
        }
        let mux = ff
            .args([
                "-filter_complex",
                &chains.join(";"),
                "-map",
                "0:v:0",
                "-map",
                "[afinal]",
                "-c:v",
                "copy",
                "-c:a",
                "aac",
                "-b:a",
                "192k",
                "-movflags",
                "+faststart",
                "-t",
                &total_sec,
            ])
            .arg(output_path)
            .stdin(Stdio::null())
            .output()
            .await
            .map_err(|e| format!("FFmpeg audio mux failed: {e}"))?;
        if !mux.status.success() {
            let _ = fs::remove_file(&video_only);
            let stderr = String::from_utf8_lossy(&mux.stderr);
            return Err(format!("FFmpeg audio mux error: {stderr}"));
        }
    }
    let _ = fs::remove_file(&video_only);

    let file_size = fs::metadata(output_path).map(|m| m.len()).unwrap_or(0);
    Ok(json!({
        "ok": true,
        "outputPath": output_path.display().to_string(),
        "modeUsed": format!("rust-native-metal-{}", if codec == "hevc" { "hevc" } else { "h264" }),
        "durationMs": t0.elapsed().as_millis() as u64,
        "fileSizeBytes": file_size
    }))
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn parses_fps_fractions() {
        assert!((parse_fraction_fps("30000/1001") - 29.97).abs() < 0.02);
        assert!((parse_fraction_fps("60/1") - 60.0).abs() < 0.01);
        assert!((parse_fraction_fps("0/0") - 30.0).abs() < 0.01);
    }

    #[test]
    fn auto_proxy_heuristic_matches_4k_and_60fps() {
        assert!(should_auto_proxy(
            &json!({"kind": "video", "width": 3840, "height": 2160, "fps": 30, "fileSizeBytes": 1000})
        ));
        assert!(should_auto_proxy(
            &json!({"kind": "video", "width": 1920, "height": 1080, "fps": 60, "fileSizeBytes": 1000})
        ));
        assert!(!should_auto_proxy(
            &json!({"kind": "video", "width": 1920, "height": 1080, "fps": 30, "fileSizeBytes": 1000})
        ));
    }
}
