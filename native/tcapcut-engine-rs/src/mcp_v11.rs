// language: Rust, file: native/tcapcut-engine-rs/src/mcp_v11.rs, runtime: Tokio/macOS arm64, target: T-CapCut Rust Engine
//! v11.0 Native Rust MCP Tools: Visual QA (preview_frame / source_waveform), Transactional Batch Edit
//! with revision & idempotency guards, Progressive Guide, Audio Synth, Wireless QR, ONNX/Stems/TTS,
//! Subject Stroke, 3D Retouch, and Bezier Mask mutations.

use std::fs;
use std::path::{Path, PathBuf};
use std::process::Stdio;

use serde_json::{Map, Value, json};
use tokio::process::Command;
use uuid::Uuid;

use crate::catalogs::CatalogRegistry;
use crate::db::{aspect_ratio_dimensions, now_ms};
use crate::media::probe_media_native;
use crate::png_util::{encode_base64, encode_rgba_png};

const US_PER_SEC: f64 = 1_000_000.0;

pub fn project_revision(project: &Value) -> u64 {
    project.get("revision").and_then(Value::as_u64).unwrap_or(1)
}

pub fn check_expected_revision(project: &Value, args: &Value) -> Result<u64, String> {
    let current = project_revision(project);
    let expected = args
        .get("expectedRevision")
        .or_else(|| args.get("expected_revision"))
        .and_then(Value::as_u64);
    if let Some(exp) = expected
        && exp != current
    {
        return Err(format!(
            "Revision conflict: expectedRevision={exp}, actual project revision={current}. Re-read project state via tcapcut_timeline_page or tcapcut_get_project_summary before retrying."
        ));
    }
    Ok(current)
}

pub fn build_progressive_guide(catalogs: &CatalogRegistry, args: &Value) -> Value {
    let topic = args
        .get("topic")
        .and_then(Value::as_str)
        .unwrap_or("overview")
        .trim()
        .to_ascii_lowercase();
    let search = args
        .get("search")
        .and_then(Value::as_str)
        .map(|s| s.trim().to_ascii_lowercase())
        .filter(|s| !s.is_empty());

    if let Some(q) = search {
        let matches: Vec<Value> = catalogs
            .mcp_tools
            .iter()
            .filter(|t| {
                let n = t
                    .get("name")
                    .and_then(Value::as_str)
                    .unwrap_or("")
                    .to_ascii_lowercase();
                let d = t
                    .get("description")
                    .and_then(Value::as_str)
                    .unwrap_or("")
                    .to_ascii_lowercase();
                n.contains(&q) || d.contains(&q)
            })
            .take(25)
            .map(|t| {
                json!({
                    "name": t.get("name"),
                    "description": t.get("description"),
                    "readOnly": t.get("annotations").and_then(|a| a.get("readOnlyHint")).and_then(Value::as_bool).unwrap_or(false),
                })
            })
            .collect();
        return json!({
            "topic": "search",
            "query": q,
            "matchCount": matches.len(),
            "tools": matches,
        });
    }

    let (title, summary, recommended_tools, tips) = match topic.as_str() {
        "connecting" => (
            "Connecting & Safety Invariants",
            "T-CapCut v11 runs a 24/7 native Rust MCP daemon on loopback 127.0.0.1:47890 (with Tailscale Serve Bearer Auth for Muse AI). Every project exposes a monotonically increasing `revision` integer.",
            vec![
                "tcapcut_list_projects",
                "tcapcut_get_project_summary",
                "tcapcut_timeline_page",
            ],
            vec![
                "Read `project://document` or `project://timeline` MCP resources before mutating.",
                "Pass `expectedRevision` and `requestId` on mutating calls for race-free idempotent edits.",
                "Use `async=true` on heavy render/AI tools and poll `tcapcut_get_job_status`.",
            ],
        ),
        "editing" => (
            "Atomic Timeline Editing & History",
            "Bundle related edits into `tcapcut_batch_edit` for a single SQLite undo snapshot and full rollback on failure. Supports compound clips, paste attributes, random zoom, freeze frame, and Bezier keyframed masks.",
            vec![
                "tcapcut_batch_edit",
                "tcapcut_history_undo",
                "tcapcut_history_redo",
                "tcapcut_compound_clip",
                "tcapcut_paste_attributes",
                "tcapcut_random_zoom",
                "tcapcut_freeze_frame",
            ],
            vec![
                "All timestamps use seconds (`startSec`, `durationSec`) in MCP inputs and microseconds (`timelineStartUs`) internally.",
                "Use `tcapcut_timeline_page(offset, limit)` on large projects instead of dumping full clip maps.",
            ],
        ),
        "visual_qa" => (
            "Visual & Audio Self-Inspection (Multimodal QA)",
            "Inspect rendered video frames and audio waveforms directly as native MCP `image/png` content blocks without moving the user's playhead.",
            vec![
                "tcapcut_preview_frame",
                "tcapcut_source_waveform",
                "tcapcut_motion_contact_sheet",
                "tcapcut_audit_timeline",
            ],
            vec![
                "Call `tcapcut_preview_frame(projectId, timeSec)` after applying titles, LUTs, retouch, or subject stroke to visually verify alignment.",
                "Call `tcapcut_source_waveform` to inspect exact speech pauses, music peaks, and silence gaps before trimming.",
            ],
        ),
        "motion" => (
            "Procedural Motion Graphics Recipe DSL",
            "Create resolution-independent vector motion graphics (lower-thirds, counters, callouts, animated badges, SVG draw-on paths) offline from declarative JSON recipes.",
            vec![
                "tcapcut_motion_guide",
                "tcapcut_motion_generate",
                "tcapcut_motion_contact_sheet",
            ],
            vec![
                "Start with `tcapcut_motion_guide` to inspect all 8 node types, 15 motion verbs, and built-in starter recipes.",
                "Verify timing visually with `tcapcut_motion_contact_sheet` (multi-frame PNG grid).",
            ],
        ),
        "audio" => (
            "Procedural DSP SFX, Algorithmic Music & Stem Separation",
            "Zero-dependency native Rust 48kHz stereo synthesis (32 SFX kinds + 6 algorithmic music styles), vocal/BGM stem separation, and offline TTS/multi-speaker dialogue.",
            vec![
                "tcapcut_sfx_list",
                "tcapcut_sfx_generate",
                "tcapcut_music_styles",
                "tcapcut_music_compose",
                "tcapcut_separate_stems",
                "tcapcut_local_tts",
                "tcapcut_dialogue_tts",
                "tcapcut_enhance_audio_pro",
            ],
            vec![
                "Pass identical `seed` to reproduce identical WAV audio deterministically.",
                "Pass `projectId` and `insertAtSec` directly to place generated SFX/music onto the timeline in one call.",
            ],
        ),
        "ai" => (
            "Local Apple Silicon & ONNX AI Suite",
            "100% local privacy-first AI: ONNX model manager, Auto-Film Dubbing (stems + OCR/ASR + translate + TTS + duck), Hardsub OCR, interactive object cutout/tracking, 3D face/body retouch, and Metal Optical Flow slow-mo.",
            vec![
                "tcapcut_ai_models",
                "tcapcut_auto_film_dub",
                "tcapcut_ocr_subtitles",
                "tcapcut_segment_object",
                "tcapcut_set_retouch",
                "tcapcut_set_subject_stroke",
                "tcapcut_optical_flow_slowmo",
            ],
            vec![
                "Check installed models and Apple Vision/Metal availability via `tcapcut_ai_models(action=\"list\")`.",
                "Use `tcapcut_optical_flow_slowmo` for buttery 0.25x–0.5x Metal GPU motion-interpolated slow-motion.",
            ],
        ),
        "media" => (
            "Media Import, Wireless Phone QR & Proxy Workflow",
            "Import local files or open a tokenized Wi-Fi LAN QR session so phones can push video/photos straight into the active project.",
            vec![
                "tcapcut_import_media",
                "tcapcut_wireless_import_session",
                "tcapcut_source_waveform",
            ],
            vec![
                "Wireless upload runs on an isolated ephemeral LAN listener; the main MCP server stays strictly on loopback.",
            ],
        ),
        "troubleshooting" => (
            "Troubleshooting & Recovery",
            "Common failure patterns and deterministic fixes.",
            vec![
                "tcapcut_history_undo",
                "tcapcut_get_job_status",
                "tcapcut_restore_auto_edit",
            ],
            vec![
                "On `Revision conflict`, re-read `tcapcut_timeline_page` to fetch latest `revision` and retry with a fresh `requestId`.",
                "If a `tcapcut_batch_edit` op fails, no partial edits were written — inspect the reported operation index and resubmit.",
            ],
        ),
        _ => (
            "T-CapCut v12 Studio — Progressive MCP Guide",
            "Complete native Rust + Metal + Apple Vision + ONNX v12 video production engine (YouTube Footage Finder + Heatmap + Partial Cut, Voice Studio Pro + Zero-Shot Cloning + Timeline TTS, 7-Act AI Recap, 22-Formula Audio Rhythm DSP, Project Archive .zip, Global Favorites). Call `tcapcut_guide(topic=...)` for focused deep dives or `tcapcut_guide(search=\"keyword\")` to discover tools.",
            vec![
                "tcapcut_list_projects",
                "tcapcut_timeline_page",
                "tcapcut_batch_edit",
                "tcapcut_footage_search",
                "tcapcut_voice_studio_speak",
                "tcapcut_ai_recap_plan",
                "tcapcut_audio_rhythm_diagnose",
                "tcapcut_preview_frame",
            ],
            vec![
                "Topics: overview | connecting | editing | visual_qa | motion | audio | ai | media | troubleshooting",
                "MCP Resources: project://document, project://timeline, project://media, project://markers, tcapcut://projects, tcapcut://catalog/summary",
            ],
        ),
    };

    json!({
        "topic": topic,
        "title": title,
        "summary": summary,
        "totalTools": catalogs.mcp_tools.len(),
        "recommendedTools": recommended_tools,
        "tips": tips,
        "availableTopics": [
            "overview", "connecting", "editing", "visual_qa",
            "motion", "audio", "ai", "media", "troubleshooting"
        ]
    })
}

/// Render a preview PNG at `timeSec` (or `clipId` + `localTimeSec`) without mutating playback.
pub async fn render_preview_frame_png(
    project: &Value,
    args: &Value,
    temp_dir: &Path,
) -> Result<(Vec<u8>, Value), String> {
    let settings = project.get("settings");
    let proj_w = settings
        .and_then(|s| s.get("width"))
        .and_then(Value::as_u64)
        .unwrap_or(1080) as u32;
    let proj_h = settings
        .and_then(|s| s.get("height"))
        .and_then(Value::as_u64)
        .unwrap_or(1920) as u32;

    let req_w = args
        .get("width")
        .and_then(Value::as_u64)
        .map(|v| (v as u32).clamp(160, 2048));
    let req_h = args
        .get("height")
        .and_then(Value::as_u64)
        .map(|v| (v as u32).clamp(160, 2048));
    let (out_w, out_h) = match (req_w, req_h) {
        (Some(w), Some(h)) => (w, h),
        (Some(w), None) => {
            let h = ((w as f64) * (proj_h as f64) / (proj_w.max(1) as f64)).round() as u32;
            (w, h.clamp(160, 2048))
        }
        (None, Some(h)) => {
            let w = ((h as f64) * (proj_w as f64) / (proj_h.max(1) as f64)).round() as u32;
            (w.clamp(160, 2048), h)
        }
        (None, None) => {
            let max_dim = 720.0;
            let scale = (max_dim / (proj_w.max(proj_h).max(1) as f64)).min(1.0);
            (
                ((proj_w as f64 * scale).round() as u32).clamp(160, 2048),
                ((proj_h as f64 * scale).round() as u32).clamp(160, 2048),
            )
        }
    };
    let out_w = (out_w / 2).max(80) * 2;
    let out_h = (out_h / 2).max(80) * 2;

    let target_clip_id = args.get("clipId").and_then(Value::as_str);
    let time_sec = args
        .get("timeSec")
        .or_else(|| args.get("time"))
        .and_then(Value::as_f64)
        .unwrap_or(0.0)
        .max(0.0);
    let time_us = (time_sec * US_PER_SEC).round() as i64;

    let clips_map = project.get("clips").and_then(Value::as_object);
    let assets_map = project.get("assets").and_then(Value::as_object);

    let mut active_clips: Vec<&Value> = Vec::new();
    let mut chosen_visual: Option<(&Value, PathBuf, f64)> = None;

    if let Some(cmap) = clips_map {
        for c in cmap.values() {
            if c.get("disabled").and_then(Value::as_bool) == Some(true) {
                continue;
            }
            let st = c
                .get("timelineStartUs")
                .and_then(Value::as_i64)
                .unwrap_or(0);
            let dur = c.get("durationUs").and_then(Value::as_i64).unwrap_or(0);
            let matches_clip = target_clip_id.is_some_and(|cid| {
                c.get("id").and_then(Value::as_str) == Some(cid)
            });
            let matches_time = target_clip_id.is_none() && time_us >= st && time_us < st + dur;
            if matches_clip || matches_time {
                active_clips.push(c);
                let kind = c.get("kind").and_then(Value::as_str).unwrap_or("");
                if (kind == "video" || kind == "image")
                    && let Some(aid) = c.get("assetId").and_then(Value::as_str)
                    && let Some(asset) = assets_map.and_then(|am| am.get(aid))
                    && let Some(fp) = asset.get("filePath").and_then(Value::as_str)
                {
                    let pb = PathBuf::from(fp);
                    if pb.exists() {
                        let local_us = if matches_clip {
                            let local_arg = args
                                .get("localTimeSec")
                                .and_then(Value::as_f64)
                                .unwrap_or(time_sec);
                            (local_arg.max(0.0) * US_PER_SEC).round() as i64
                        } else {
                            (time_us - st).max(0)
                        };
                        let src_start = c
                            .get("sourceStartUs")
                            .and_then(Value::as_i64)
                            .unwrap_or(0);
                        let rate = c
                            .get("speed")
                            .and_then(|s| s.get("rate"))
                            .and_then(Value::as_f64)
                            .unwrap_or(1.0)
                            .clamp(0.1, 8.0);
                        let src_sec = ((src_start as f64) + (local_us as f64) * rate) / US_PER_SEC;
                        chosen_visual = Some((c, pb, src_sec.max(0.0)));
                    }
                }
            }
        }
    }

    let active_summary: Vec<Value> = active_clips
        .iter()
        .map(|c| {
            json!({
                "id": c.get("id"),
                "kind": c.get("kind"),
                "name": c.get("name"),
                "text": c.get("text").and_then(|t| t.get("text")),
            })
        })
        .collect();

    fs::create_dir_all(temp_dir).map_err(|e| e.to_string())?;
    let mut png_bytes: Option<Vec<u8>> = None;
    let mut renderer = "slate-fallback";

    if let Some((clip, media_path, src_sec)) = chosen_visual {
        let out_png = temp_dir.join(format!("preview_{}_{}.png", now_ms(), &Uuid::new_v4().simple().to_string()[..5]));
        let kind = clip.get("kind").and_then(Value::as_str).unwrap_or("video");

        // Build subtle color-grade FFmpeg eq filter if adjusted
        let cg = clip.get("colorGrade");
        let bri = cg.and_then(|g| g.get("brightness")).and_then(Value::as_f64).unwrap_or(0.0);
        let con = cg.and_then(|g| g.get("contrast")).and_then(Value::as_f64).unwrap_or(0.0);
        let sat = cg.and_then(|g| g.get("saturation")).and_then(Value::as_f64).unwrap_or(0.0);
        let vf = format!(
            "scale={out_w}:{out_h}:force_original_aspect_ratio=decrease,pad={out_w}:{out_h}:(ow-iw)/2:(oh-ih)/2:color=#05070b,eq=brightness={:.3}:contrast={:.3}:saturation={:.3}",
            (bri * 0.45).clamp(-0.8, 0.8),
            (1.0 + con * 0.8).clamp(0.2, 2.5),
            (1.0 + sat).clamp(0.0, 3.0)
        );

        let mut cmd = Command::new("ffmpeg");
        cmd.args(["-y", "-v", "error"]);
        if kind == "video" {
            cmd.args(["-ss", &format!("{src_sec:.3}")]);
        }
        cmd.arg("-i")
            .arg(&media_path)
            .args(["-frames:v", "1", "-vf", &vf])
            .arg(&out_png)
            .stdin(Stdio::null());

        if let Ok(output) = cmd.output().await
            && output.status.success()
            && let Ok(bytes) = fs::read(&out_png)
            && bytes.starts_with(&[137, 80, 78, 71])
        {
            png_bytes = Some(bytes);
            renderer = "ffmpeg-exact-seek";
        }
        let _ = fs::remove_file(&out_png);
    }

    let final_png = match png_bytes {
        Some(b) => b,
        None => render_preview_slate_png(out_w, out_h, !active_clips.is_empty())?,
    };

    let meta = json!({
        "ok": true,
        "projectId": project.get("id"),
        "revision": project_revision(project),
        "timeSec": time_sec,
        "width": out_w,
        "height": out_h,
        "renderer": renderer,
        "activeClipCount": active_clips.len(),
        "activeClips": active_summary,
        "__mcpImagePngBase64": encode_base64(&final_png),
        "__mcpImageMime": "image/png",
    });

    Ok((final_png, meta))
}

fn render_preview_slate_png(width: u32, height: u32, has_overlay: bool) -> Result<Vec<u8>, String> {
    let w = width as usize;
    let h = height as usize;
    let mut rgba = vec![0u8; w * h * 4];
    for y in 0..h {
        let fy = y as f32 / (h.max(1) as f32);
        for x in 0..w {
            let fx = x as f32 / (w.max(1) as f32);
            let idx = (y * w + x) * 4;
            let border = x < 2 || y < 2 || x + 2 >= w || y + 2 >= h;
            let center_cross = (x as isize - (w as isize / 2)).abs() <= 1
                || (y as isize - (h as isize / 2)).abs() <= 1;
            let safe_box = ((fx - 0.1).abs() < 0.004 || (fx - 0.9).abs() < 0.004)
                && (0.1..=0.9).contains(&fy)
                || ((fy - 0.1).abs() < 0.004 || (fy - 0.9).abs() < 0.004)
                    && (0.1..=0.9).contains(&fx);
            if border {
                rgba[idx] = 56;
                rgba[idx + 1] = 189;
                rgba[idx + 2] = 248;
                rgba[idx + 3] = 255;
            } else if safe_box {
                rgba[idx] = if has_overlay { 52 } else { 71 };
                rgba[idx + 1] = if has_overlay { 211 } else { 85 };
                rgba[idx + 2] = if has_overlay { 153 } else { 105 };
                rgba[idx + 3] = 255;
            } else if center_cross && (x + y) % 8 < 4 {
                rgba[idx] = 30;
                rgba[idx + 1] = 41;
                rgba[idx + 2] = 59;
                rgba[idx + 3] = 255;
            } else {
                let r = (10.0 + fx * 12.0) as u8;
                let g = (14.0 + fy * 16.0) as u8;
                let b = (24.0 + (1.0 - fy) * 18.0) as u8;
                rgba[idx] = r;
                rgba[idx + 1] = g;
                rgba[idx + 2] = b;
                rgba[idx + 3] = 255;
            }
        }
    }
    encode_rgba_png(width, height, &rgba)
}

pub fn apply_subject_stroke_on_project(project: &mut Value, args: &Value) -> Result<Value, String> {
    let cid = args
        .get("clipId")
        .and_then(Value::as_str)
        .map(str::trim)
        .filter(|s| !s.is_empty())
        .ok_or_else(|| "Missing required parameter: clipId".to_string())?;
    let clip = project
        .get_mut("clips")
        .and_then(Value::as_object_mut)
        .and_then(|m| m.get_mut(cid))
        .and_then(Value::as_object_mut)
        .ok_or_else(|| format!("Clip \"{cid}\" not found"))?;

    let enabled = args.get("enabled").and_then(Value::as_bool).unwrap_or(true);
    let color = args
        .get("color")
        .and_then(Value::as_str)
        .unwrap_or("#ffffff");
    let width_px = args
        .get("width")
        .or_else(|| args.get("widthPx"))
        .and_then(Value::as_f64)
        .unwrap_or(8.0)
        .clamp(1.0, 48.0);
    let style = args.get("style").and_then(Value::as_str).unwrap_or("solid");
    let glow_strength = args
        .get("glowStrength")
        .and_then(Value::as_f64)
        .unwrap_or(0.35)
        .clamp(0.0, 1.0);
    let opacity = args
        .get("opacity")
        .and_then(Value::as_f64)
        .unwrap_or(1.0)
        .clamp(0.0, 1.0);

    let stroke = json!({
        "enabled": enabled,
        "color": color,
        "width": width_px,
        "widthPx": width_px,
        "style": style,
        "glowStrength": glow_strength,
        "opacity": opacity,
    });
    clip.insert("subjectStroke".to_string(), stroke.clone());
    if enabled {
        clip.insert("aiMattingEnabled".to_string(), json!(true));
    }
    Ok(json!({ "clipId": cid, "subjectStroke": stroke }))
}

pub fn apply_retouch_on_project(project: &mut Value, args: &Value) -> Result<Value, String> {
    let cid = args
        .get("clipId")
        .and_then(Value::as_str)
        .map(str::trim)
        .filter(|s| !s.is_empty())
        .ok_or_else(|| "Missing required parameter: clipId".to_string())?;
    let clip = project
        .get_mut("clips")
        .and_then(Value::as_object_mut)
        .and_then(|m| m.get_mut(cid))
        .and_then(Value::as_object_mut)
        .ok_or_else(|| format!("Clip \"{cid}\" not found"))?;

    let mut cur = clip
        .get("retouch")
        .and_then(Value::as_object)
        .cloned()
        .unwrap_or_default();
    cur.insert(
        "enabled".to_string(),
        json!(args.get("enabled").and_then(Value::as_bool).unwrap_or(true)),
    );
    for key in [
        "smooth",
        "skinSmooth",
        "skinTone",
        "brighten",
        "teethWhiten",
        "eyeEnlarge",
        "eyeBrighten",
        "faceSlim",
        "jawSlim",
        "noseSlim",
        "lipIntensity",
        "lipColorIntensity",
        "blushIntensity",
        "contour",
        "contourIntensity",
        "glow",
        "bodySlim",
        "legLengthen",
        "waistSlim",
    ] {
        if let Some(v) = args.get(key).and_then(Value::as_f64) {
            cur.insert(key.to_string(), json!(v.clamp(0.0, 1.0)));
        }
    }
    for key in ["lipColor", "lipColorHex", "blushColor", "blushColorHex"] {
        if let Some(s) = args.get(key).and_then(Value::as_str) {
            cur.insert(key.to_string(), json!(s));
        }
    }
    let retouch_val = Value::Object(cur);
    clip.insert("retouch".to_string(), retouch_val.clone());
    Ok(json!({ "clipId": cid, "retouch": retouch_val }))
}

pub fn apply_bezier_mask_on_project(project: &mut Value, args: &Value) -> Result<Value, String> {
    let cid = args
        .get("clipId")
        .and_then(Value::as_str)
        .map(str::trim)
        .filter(|s| !s.is_empty())
        .ok_or_else(|| "Missing required parameter: clipId".to_string())?;
    let clip = project
        .get_mut("clips")
        .and_then(Value::as_object_mut)
        .and_then(|m| m.get_mut(cid))
        .and_then(Value::as_object_mut)
        .ok_or_else(|| format!("Clip \"{cid}\" not found"))?;

    let mut mask = clip
        .get("mask")
        .and_then(Value::as_object)
        .cloned()
        .unwrap_or_default();

    let enabled = args.get("enabled").and_then(Value::as_bool).unwrap_or(true);
    let shape_str = if enabled { "bezier" } else { "none" };
    mask.insert("shape".to_string(), json!(shape_str));
    mask.insert("type".to_string(), json!(shape_str));
    if let Some(pts) = args.get("bezierPoints").filter(|v| v.is_array()) {
        mask.insert("bezierPoints".to_string(), pts.clone());
    }
    if let Some(kfs) = args.get("bezierKeyframes").filter(|v| v.is_array()) {
        mask.insert("bezierKeyframes".to_string(), kfs.clone());
    }
    if let Some(closed) = args.get("bezierClosed").and_then(Value::as_bool) {
        mask.insert("bezierClosed".to_string(), json!(closed));
    } else {
        mask.entry("bezierClosed".to_string()).or_insert_with(|| json!(true));
    }
    if let Some(feather) = args.get("feather").and_then(Value::as_f64) {
        mask.insert("feather".to_string(), json!(feather.clamp(0.0, 0.5)));
    }
    if let Some(expand) = args
        .get("expand")
        .or_else(|| args.get("bezierExpand"))
        .and_then(Value::as_f64)
    {
        mask.insert("expand".to_string(), json!(expand.clamp(-0.5, 0.5)));
    }
    if let Some(inv) = args.get("inverted").and_then(Value::as_bool) {
        mask.insert("inverted".to_string(), json!(inv));
    }

    let mask_val = Value::Object(mask);
    clip.insert("mask".to_string(), mask_val.clone());
    Ok(json!({ "clipId": cid, "mask": mask_val }))
}

fn find_track_id_v11(project: &Value, track_type: &str) -> Option<String> {
    project
        .get("tracks")?
        .as_array()?
        .iter()
        .find(|t| t.get("type").and_then(Value::as_str) == Some(track_type))
        .and_then(|t| t.get("id"))
        .and_then(Value::as_str)
        .map(ToString::to_string)
}

fn secs_to_us_v11(sec: f64) -> i64 {
    (sec.max(0.0) * US_PER_SEC).round() as i64
}

/// Apply an atomic list of operations to a cloned project in memory.
/// If any operation returns Err, caller discards the clone (atomic rollback).
pub fn apply_batch_operations(
    project: &mut Value,
    ops: &[Value],
    catalogs: &CatalogRegistry,
) -> Result<Vec<Value>, String> {
    if ops.is_empty() {
        return Err("operations array must contain at least 1 operation".to_string());
    }
    if ops.len() > 200 {
        return Err("operations array exceeds maximum batch size of 200".to_string());
    }
    let mut results = Vec::with_capacity(ops.len());

    for (idx, op_val) in ops.iter().enumerate() {
        let op_name = op_val
            .get("op")
            .or_else(|| op_val.get("type"))
            .and_then(Value::as_str)
            .ok_or_else(|| format!("Batch op #{idx} missing 'op' string"))?;
        let params = op_val.get("params").unwrap_or(op_val);

        let res = match op_name {
            "add_text" | "tcapcut_add_text_clip" => {
                let text = params
                    .get("text")
                    .and_then(Value::as_str)
                    .filter(|s| !s.trim().is_empty())
                    .ok_or_else(|| format!("Batch op #{idx} ({op_name}): missing 'text'"))?;
                let track_id = find_track_id_v11(project, "text")
                    .unwrap_or_else(|| "trk_text".to_string());
                let start_us = secs_to_us_v11(
                    params.get("startSec").and_then(Value::as_f64).unwrap_or(0.0),
                );
                let dur_us = secs_to_us_v11(
                    params
                        .get("durationSec")
                        .and_then(Value::as_f64)
                        .unwrap_or(3.0),
                )
                .max(200_000);
                let clip_id = format!(
                    "txt_{}_{}",
                    now_ms(),
                    &Uuid::new_v4().simple().to_string()[..5]
                );
                let x = params.get("x").and_then(Value::as_f64).unwrap_or(0.0);
                let y = params.get("y").and_then(Value::as_f64).unwrap_or(0.25);
                let clip = json!({
                    "id": clip_id,
                    "trackId": track_id,
                    "assetId": null,
                    "kind": "text",
                    "name": text.chars().take(48).collect::<String>(),
                    "timelineStartUs": start_us,
                    "durationUs": dur_us,
                    "sourceStartUs": 0,
                    "sourceDurationUs": dur_us,
                    "locked": false,
                    "disabled": false,
                    "transform": { "x": x, "y": y, "scaleX": 1.0, "scaleY": 1.0, "rotation": 0, "opacity": 1, "blendMode": "normal" },
                    "colorGrade": { "brightness": 0, "contrast": 0, "saturation": 0 },
                    "chromaKey": { "enabled": false },
                    "mask": { "type": "none" },
                    "speed": { "rate": 1, "reverse": false },
                    "audio": { "volume": 1, "muted": false },
                    "keyframes": {},
                    "effects": [],
                    "text": {
                        "text": text,
                        "fontFamily": "Inter, -apple-system, sans-serif",
                        "fontSize": params.get("fontSize").and_then(Value::as_f64).unwrap_or(56.0),
                        "fontWeight": 800,
                        "color": params.get("color").and_then(Value::as_str).unwrap_or("#ffffff"),
                        "strokeColor": "#000000",
                        "strokeWidth": 3,
                        "align": "center",
                        "animationIn": "pop",
                        "animationOut": "fade",
                        "animationLoop": "none"
                    }
                });
                if let Some(clips) = project.get_mut("clips").and_then(Value::as_object_mut) {
                    clips.insert(clip_id.clone(), clip);
                }
                json!({ "op": op_name, "clipId": clip_id })
            }
            "update_clip" | "tcapcut_update_clip" => {
                let cid = params
                    .get("clipId")
                    .and_then(Value::as_str)
                    .ok_or_else(|| format!("Batch op #{idx} ({op_name}): missing 'clipId'"))?;
                let clip = project
                    .get_mut("clips")
                    .and_then(Value::as_object_mut)
                    .and_then(|m| m.get_mut(cid))
                    .and_then(Value::as_object_mut)
                    .ok_or_else(|| format!("Batch op #{idx} ({op_name}): clip '{cid}' not found"))?;
                if let Some(s) = params.get("startSec").and_then(Value::as_f64) {
                    clip.insert("timelineStartUs".to_string(), json!(secs_to_us_v11(s)));
                }
                if let Some(d) = params.get("durationSec").and_then(Value::as_f64) {
                    clip.insert("durationUs".to_string(), json!(secs_to_us_v11(d).max(100_000)));
                }
                if let Some(dis) = params.get("disabled").and_then(Value::as_bool) {
                    clip.insert("disabled".to_string(), json!(dis));
                }
                for section in [
                    "transform",
                    "colorGrade",
                    "mask",
                    "chromaKey",
                    "speed",
                    "audio",
                    "animation",
                    "text",
                    "sticker",
                    "subjectStroke",
                    "retouch",
                ] {
                    if let Some(patch_obj) = params.get(section).and_then(Value::as_object) {
                        let target = clip
                            .entry(section.to_string())
                            .or_insert_with(|| Value::Object(Map::new()));
                        if let Some(target_obj) = target.as_object_mut() {
                            for (k, v) in patch_obj {
                                target_obj.insert(k.clone(), v.clone());
                            }
                        }
                    }
                }
                json!({ "op": op_name, "clipId": cid })
            }
            "delete_clip" | "tcapcut_delete_clip" => {
                let cid = params
                    .get("clipId")
                    .and_then(Value::as_str)
                    .ok_or_else(|| format!("Batch op #{idx} ({op_name}): missing 'clipId'"))?;
                let removed = project
                    .get_mut("clips")
                    .and_then(Value::as_object_mut)
                    .and_then(|m| m.remove(cid));
                if removed.is_none() {
                    return Err(format!("Batch op #{idx} ({op_name}): clip '{cid}' not found"));
                }
                json!({ "op": op_name, "deletedClipId": cid })
            }
            "apply_lut" | "tcapcut_apply_lut" => {
                let cid = params
                    .get("clipId")
                    .and_then(Value::as_str)
                    .ok_or_else(|| format!("Batch op #{idx}: missing clipId"))?;
                let lut_id = params
                    .get("lutId")
                    .and_then(Value::as_str)
                    .ok_or_else(|| format!("Batch op #{idx}: missing lutId"))?;
                let intensity = params
                    .get("intensity")
                    .and_then(Value::as_f64)
                    .unwrap_or(0.85)
                    .clamp(0.0, 1.0);
                let lut_name = catalogs
                    .find_preset("luts", lut_id)
                    .and_then(|p| p.get("name").and_then(Value::as_str))
                    .unwrap_or(lut_id)
                    .to_string();
                let clip = project
                    .get_mut("clips")
                    .and_then(Value::as_object_mut)
                    .and_then(|m| m.get_mut(cid))
                    .ok_or_else(|| format!("Batch op #{idx}: clip '{cid}' not found"))?;
                if let Some(cg) = clip.get_mut("colorGrade").and_then(Value::as_object_mut) {
                    cg.insert("lutId".to_string(), json!(lut_id));
                    cg.insert("lutName".to_string(), json!(lut_name));
                    cg.insert("lutIntensity".to_string(), json!(intensity));
                }
                json!({ "op": op_name, "clipId": cid, "lutId": lut_id })
            }
            "set_subject_stroke" | "tcapcut_set_subject_stroke" => {
                apply_subject_stroke_on_project(project, params)
                    .map_err(|e| format!("Batch op #{idx} ({op_name}): {e}"))?
            }
            "set_retouch" | "tcapcut_set_retouch" => apply_retouch_on_project(project, params)
                .map_err(|e| format!("Batch op #{idx} ({op_name}): {e}"))?,
            "set_bezier_mask" | "tcapcut_set_bezier_mask" => {
                apply_bezier_mask_on_project(project, params)
                    .map_err(|e| format!("Batch op #{idx} ({op_name}): {e}"))?
            }
            "add_marker" => {
                let time_us = secs_to_us_v11(
                    params
                        .get("timeSec")
                        .and_then(Value::as_f64)
                        .ok_or_else(|| format!("Batch op #{idx} (add_marker): missing timeSec"))?,
                );
                let label = params
                    .get("label")
                    .and_then(Value::as_str)
                    .unwrap_or("Marker");
                let color = params
                    .get("color")
                    .and_then(Value::as_str)
                    .unwrap_or("#22d3ee");
                let mid = format!("mk_{}_{}", now_ms(), idx);
                if let Some(arr) = project.get_mut("markers").and_then(Value::as_array_mut) {
                    arr.push(json!({ "id": mid, "timeUs": time_us, "label": label, "color": color }));
                }
                json!({ "op": op_name, "markerId": mid, "timeUs": time_us })
            }
            "set_project_settings" | "tcapcut_set_project_settings" => {
                if let Some(settings) = project.get_mut("settings").and_then(Value::as_object_mut) {
                    if let Some(ratio) = params.get("aspectRatio").and_then(Value::as_str) {
                        let (w, h) = aspect_ratio_dimensions(ratio);
                        settings.insert("aspectRatio".to_string(), json!(ratio));
                        settings.insert("width".to_string(), json!(w));
                        settings.insert("height".to_string(), json!(h));
                    }
                    if let Some(fps) = params.get("fps").and_then(Value::as_u64) {
                        settings.insert("fps".to_string(), json!(fps.clamp(12, 120)));
                    }
                }
                json!({ "op": op_name, "ok": true })
            }
            other => {
                return Err(format!(
                    "Batch op #{idx}: unsupported op '{other}'. Supported: add_text, update_clip, delete_clip, apply_lut, set_subject_stroke, set_retouch, set_bezier_mask, add_marker, set_project_settings."
                ));
            }
        };
        results.push(res);
    }

    Ok(results)
}

pub async fn attach_audio_asset_to_project(
    project: &mut Value,
    wav_path: &Path,
    prefix: &str,
    display_name: &str,
    insert_at_sec: Option<f64>,
) -> Result<(String, Option<String>), String> {
    let asset_id = format!(
        "{prefix}_{}_{}",
        now_ms(),
        &Uuid::new_v4().simple().to_string()[..5]
    );
    let mut asset = probe_media_native(wav_path, &asset_id).await?;
    if let Some(obj) = asset.as_object_mut() {
        obj.insert("name".to_string(), json!(display_name));
    }
    let dur_us = asset
        .get("durationUs")
        .and_then(Value::as_i64)
        .unwrap_or(2_000_000)
        .max(100_000);
    if let Some(assets) = project.get_mut("assets").and_then(Value::as_object_mut) {
        assets.insert(asset_id.clone(), asset);
    }

    let inserted_clip_id = if let Some(at_sec) = insert_at_sec {
        let track_id = find_track_id_v11(project, "audio").unwrap_or_else(|| "trk_audio".to_string());
        let start_us = secs_to_us_v11(at_sec);
        let clip_id = format!(
            "aud_{}_{}",
            now_ms(),
            &Uuid::new_v4().simple().to_string()[..5]
        );
        let clip = json!({
            "id": clip_id,
            "trackId": track_id,
            "assetId": asset_id,
            "kind": "audio",
            "name": display_name,
            "timelineStartUs": start_us,
            "durationUs": dur_us,
            "sourceStartUs": 0,
            "sourceDurationUs": dur_us,
            "locked": false,
            "disabled": false,
            "transform": { "x": 0, "y": 0, "scaleX": 1, "scaleY": 1, "rotation": 0, "opacity": 1, "blendMode": "normal" },
            "colorGrade": { "brightness": 0, "contrast": 0, "saturation": 0 },
            "chromaKey": { "enabled": false },
            "mask": { "type": "none" },
            "speed": { "rate": 1, "reverse": false },
            "audio": { "volume": 1.0, "muted": false },
            "keyframes": {},
            "effects": []
        });
        if let Some(clips) = project.get_mut("clips").and_then(Value::as_object_mut) {
            clips.insert(clip_id.clone(), clip);
        }
        Some(clip_id)
    } else {
        None
    };

    Ok((asset_id, inserted_clip_id))
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::db::create_empty_project_json;

    #[test]
    fn batch_edit_rolls_back_on_error_and_checks_revision() {
        let mut proj = create_empty_project_json("p1", "Demo", "9:16", 30);
        assert_eq!(project_revision(&proj), 1);
        assert!(check_expected_revision(&proj, &json!({ "expectedRevision": 1 })).is_ok());
        assert!(check_expected_revision(&proj, &json!({ "expectedRevision": 2 })).is_err());

        let catalogs = CatalogRegistry::load(Path::new("/nonexistent"));
        let ops = vec![
            json!({ "op": "add_text", "text": "Hook 1", "startSec": 0.0, "durationSec": 2.0 }),
            json!({ "op": "add_marker", "timeSec": 1.5, "label": "Beat" }),
        ];
        let applied = apply_batch_operations(&mut proj, &ops, &catalogs);
        assert!(applied.is_ok());
        assert_eq!(
            proj.get("clips").and_then(Value::as_object).map(Map::len),
            Some(1)
        );
        assert_eq!(
            proj.get("markers").and_then(Value::as_array).map(Vec::len),
            Some(1)
        );

        let mut clone_before_fail = proj.clone();
        let bad_ops = vec![
            json!({ "op": "add_text", "text": "Should rollback" }),
            json!({ "op": "delete_clip", "clipId": "nonexistent_id" }),
        ];
        assert!(apply_batch_operations(&mut clone_before_fail, &bad_ops, &catalogs).is_err());
    }
}
