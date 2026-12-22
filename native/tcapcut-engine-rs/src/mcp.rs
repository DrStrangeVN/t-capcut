// language: Rust, file: native/tcapcut-engine-rs/src/mcp.rs, runtime: Tokio/macOS arm64, target: T-CapCut Rust Engine
use std::collections::{HashMap, VecDeque};
use std::fs;
use std::path::{Path, PathBuf};
use std::sync::Arc;

use serde::{Deserialize, Serialize};
use serde_json::{Map, Value, json};
use tokio::sync::{RwLock, broadcast};
use uuid::Uuid;

use crate::bridge::NodeWorkerBridge;
use crate::catalogs::CatalogRegistry;
use crate::config::{ENGINE_VERSION, SERVER_NAME};
use crate::db::{ProjectDatabase, aspect_ratio_dimensions, now_ms};
use crate::jobs::AsyncJobManager;
use crate::mcp_v11::{
    apply_batch_operations, apply_bezier_mask_on_project, apply_retouch_on_project,
    apply_subject_stroke_on_project, attach_audio_asset_to_project, build_progressive_guide,
    check_expected_revision, project_revision, render_preview_frame_png,
};
use crate::media::{
    generate_proxy_native, probe_media_native, project_can_render_native_metal,
    render_project_native_metal, resolve_vision_binary, should_auto_proxy,
};
use crate::onnx_ai::{
    download_onnx_model, list_onnx_models_status, separate_audio_stems_native,
    synthesize_local_tts_native,
};
use crate::png_util::{encode_base64, extract_audio_waveform_png};
use crate::synth::{MUSIC_STYLES, SFX_CATALOG, compose_music_wav, generate_sfx_wav};
use crate::wireless::{WirelessImportStore, detect_lan_ipv4, render_qr_svg};

const US_PER_SEC: f64 = 1_000_000.0;
const MAX_LOGS: usize = 200;

pub const MCP_PROTOCOL_VERSIONS: &[&str] =
    &["2025-11-25", "2025-06-18", "2025-03-26", "2024-11-05"];

#[derive(Debug, Clone, Deserialize)]
pub struct McpJsonRpcRequest {
    #[allow(dead_code)]
    pub jsonrpc: Option<String>,
    #[serde(default)]
    pub id: Option<Value>,
    pub method: String,
    #[serde(default)]
    pub params: Option<Value>,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct McpCallLogEntry {
    pub id: String,
    pub timestamp: i64,
    pub client: String,
    pub method: String,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub tool_name: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub project_id: Option<String>,
    pub ok: bool,
    pub duration_ms: i64,
    pub summary: String,
}

#[derive(Debug, Clone, Serialize)]
pub struct StudioBroadcastEvent {
    pub event: String,
    pub data: Value,
}

pub fn resolve_legacy_alias(raw: &str) -> &str {
    match raw {
        "list_projects" => "tcapcut_list_projects",
        "get_timeline" => "tcapcut_get_timeline",
        "import_media_to_timeline" => "tcapcut_import_media",
        "add_text_caption" => "tcapcut_add_text_clip",
        "chatcut_execute" => "tcapcut_chatcut_execute",
        "analyze_media_ai" => "tcapcut_analyze_media_ai",
        "export_timeline" => "tcapcut_export_timeline",
        "render_project" => "tcapcut_render_project",
        other => other,
    }
}

pub struct McpEngine {
    pub db: Arc<ProjectDatabase>,
    pub catalogs: Arc<CatalogRegistry>,
    pub jobs: AsyncJobManager,
    pub bridge: Arc<NodeWorkerBridge>,
    pub data_dir: PathBuf,
    pub presets_assets_dir: PathBuf,
    pub wireless: Arc<WirelessImportStore>,
    pub wireless_lan_port: Arc<RwLock<Option<u16>>>,
    pub http_port: u16,
    idempotency_cache: RwLock<HashMap<String, Value>>,
    logs: RwLock<VecDeque<McpCallLogEntry>>,
    events_tx: broadcast::Sender<StudioBroadcastEvent>,
}

impl McpEngine {
    #[allow(clippy::too_many_arguments)]
    pub fn new(
        db: Arc<ProjectDatabase>,
        catalogs: Arc<CatalogRegistry>,
        bridge: Arc<NodeWorkerBridge>,
        data_dir: PathBuf,
        presets_assets_dir: PathBuf,
        events_tx: broadcast::Sender<StudioBroadcastEvent>,
        wireless: Arc<WirelessImportStore>,
        wireless_lan_port: Arc<RwLock<Option<u16>>>,
        http_port: u16,
    ) -> Self {
        Self {
            db,
            catalogs,
            jobs: AsyncJobManager::new(),
            bridge,
            data_dir,
            presets_assets_dir,
            wireless,
            wireless_lan_port,
            http_port,
            idempotency_cache: RwLock::new(HashMap::new()),
            logs: RwLock::new(VecDeque::with_capacity(MAX_LOGS)),
            events_tx,
        }
    }

    pub async fn get_logs(&self, limit: usize) -> Vec<McpCallLogEntry> {
        let guard = self.logs.read().await;
        guard
            .iter()
            .rev()
            .take(limit.clamp(1, MAX_LOGS))
            .cloned()
            .collect()
    }

    async fn push_log(&self, entry: McpCallLogEntry) {
        let mut guard = self.logs.write().await;
        guard.push_back(entry);
        while guard.len() > MAX_LOGS {
            let _ = guard.pop_front();
        }
    }

    fn emit_project_mutated(&self, project_id: &str, project: &Value, label: &str, source: &str) {
        let _ = self.events_tx.send(StudioBroadcastEvent {
            event: "project_updated".to_string(),
            data: json!({
                "projectId": project_id,
                "label": label,
                "source": source,
                "project": project,
            }),
        });
    }

    pub async fn handle_rpc(
        self: &Arc<Self>,
        req: &McpJsonRpcRequest,
        client_label: &str,
    ) -> Result<Value, String> {
        let t0 = now_ms();
        let params = req.params.as_ref();

        match req.method.as_str() {
            "initialize" => {
                let requested = params
                    .and_then(|p| p.get("protocolVersion"))
                    .and_then(Value::as_str)
                    .unwrap_or("2025-03-26");
                let protocol_version = if MCP_PROTOCOL_VERSIONS.contains(&requested) {
                    requested
                } else {
                    "2025-03-26"
                };
                self.push_log(McpCallLogEntry {
                    id: format!("mcp_{}", now_ms()),
                    timestamp: now_ms(),
                    client: client_label.to_string(),
                    method: "initialize".to_string(),
                    tool_name: None,
                    project_id: None,
                    ok: true,
                    duration_ms: (now_ms() - t0).max(0),
                    summary: format!("Connected ({protocol_version}) [Rust Engine]"),
                })
                .await;
                Ok(json!({
                    "protocolVersion": protocol_version,
                    "capabilities": {
                        "tools": { "listChanged": false },
                        "resources": { "subscribe": false, "listChanged": false },
                        "prompts": { "listChanged": false }
                    },
                    "serverInfo": {
                        "name": SERVER_NAME,
                        "version": ENGINE_VERSION
                    },
                    "instructions": format!(
                        "Connected to T-CapCut v12.1 Native Rust Engine ({} MCP tools: Footage Finder + Heatmap + Partial Cut, Voice Studio Pro + Zero-Shot Cloning + Timeline TTS, 7-Act AI Recap, 22-Formula Rhythm DSP, Project Archive .zip, Favorites, offline Studio presets, SQLite WAL JSON-Patch Undo/Redo, async jobs via tcapcut_get_job_status).",
                        self.catalogs.mcp_tools.len()
                    )
                }))
            }
            "notifications/initialized" | "notifications/cancelled" | "ping" => Ok(json!({})),
            "tools/list" => Ok(json!({ "tools": self.catalogs.mcp_tools })),
            "resources/list" => Ok(json!({ "resources": self.catalogs.mcp_resources })),
            "resources/read" => {
                let uri = params
                    .and_then(|p| p.get("uri"))
                    .and_then(Value::as_str)
                    .unwrap_or("");
                let content = self.read_resource(uri)?;
                let text = serde_json::to_string_pretty(&content).map_err(|e| e.to_string())?;
                Ok(json!({
                    "contents": [{ "uri": uri, "mimeType": "application/json", "text": text }]
                }))
            }
            "prompts/list" => Ok(json!({ "prompts": self.catalogs.mcp_prompts })),
            "prompts/get" => {
                let name = params
                    .and_then(|p| p.get("name"))
                    .and_then(Value::as_str)
                    .unwrap_or("");
                let p_args = params
                    .and_then(|p| p.get("arguments"))
                    .cloned()
                    .unwrap_or_else(|| json!({}));
                self.get_prompt(name, &p_args)
            }
            "tools/call" => {
                let raw_name = params
                    .and_then(|p| p.get("name"))
                    .and_then(Value::as_str)
                    .unwrap_or("");
                let tool_name = resolve_legacy_alias(raw_name);
                let args = params
                    .and_then(|p| p.get("arguments"))
                    .cloned()
                    .unwrap_or_else(|| json!({}));
                let project_id = args
                    .get("projectId")
                    .and_then(Value::as_str)
                    .map(ToString::to_string);

                let req_id_key = args
                    .get("requestId")
                    .or_else(|| args.get("request_id"))
                    .and_then(Value::as_str)
                    .map(str::trim)
                    .filter(|s| !s.is_empty())
                    .map(|rid| format!("{tool_name}:{rid}"));

                if let Some(ref cache_key) = req_id_key
                    && let Some(cached) = self.idempotency_cache.read().await.get(cache_key).cloned()
                {
                    let mut reply_val = cached;
                    if let Some(obj) = reply_val.as_object_mut() {
                        obj.insert("idempotentReplay".to_string(), json!(true));
                    }
                    return Ok(format_mcp_tool_reply(reply_val));
                }

                match self.call_tool(tool_name, &args, client_label).await {
                    Ok(result) => {
                        if let Some(cache_key) = req_id_key {
                            let mut guard = self.idempotency_cache.write().await;
                            if guard.len() >= 256 {
                                guard.clear();
                            }
                            guard.insert(cache_key, result.clone());
                        }
                        self.push_log(McpCallLogEntry {
                            id: format!(
                                "mcp_{}_{}",
                                now_ms(),
                                &Uuid::new_v4().simple().to_string()[..5]
                            ),
                            timestamp: now_ms(),
                            client: client_label.to_string(),
                            method: "tools/call".to_string(),
                            tool_name: Some(tool_name.to_string()),
                            project_id: project_id.clone(),
                            ok: true,
                            duration_ms: (now_ms() - t0).max(0),
                            summary: match project_id {
                                Some(pid) => format!("{tool_name} ({pid})"),
                                None => tool_name.to_string(),
                            },
                        })
                        .await;
                        Ok(format_mcp_tool_reply(result))
                    }
                    Err(err_msg) => {
                        self.push_log(McpCallLogEntry {
                            id: format!(
                                "mcp_{}_{}",
                                now_ms(),
                                &Uuid::new_v4().simple().to_string()[..5]
                            ),
                            timestamp: now_ms(),
                            client: client_label.to_string(),
                            method: "tools/call".to_string(),
                            tool_name: Some(tool_name.to_string()),
                            project_id,
                            ok: false,
                            duration_ms: (now_ms() - t0).max(0),
                            summary: format!(
                                "ERROR {tool_name}: {}",
                                err_msg.chars().take(120).collect::<String>()
                            ),
                        })
                        .await;
                        Ok(json!({
                            "isError": true,
                            "content": [{ "type": "text", "text": format!("Error executing {tool_name}: {err_msg}") }]
                        }))
                    }
                }
            }
            other => Err(format!("Unsupported MCP method: {other}")),
        }
    }

    fn read_resource(&self, uri: &str) -> Result<Value, String> {
        match uri {
            "tcapcut://projects" => {
                let projects = self.db.list_projects().map_err(|e| e.to_string())?;
                Ok(json!({ "projects": projects }))
            }
            "tcapcut://catalog/summary" => Ok(self.catalogs.summary()),
            "tcapcut://capabilities" => Ok(json!({
                "runtime": "rust",
                "engineVersion": ENGINE_VERSION,
                "nativeSqliteWal": true,
                "nodeBridgeConfigured": self.bridge.is_configured_or_spawnable(),
                "nodeBridge": self.bridge.status_sync(),
                "dataDir": self.data_dir,
            })),
            "tcapcut://brand-kits" => {
                let kits = self.db.list_brand_kits().map_err(|e| e.to_string())?;
                Ok(json!({ "brandKits": kits }))
            }
            "tcapcut://templates/featured" => {
                let all = self
                    .catalogs
                    .catalogs
                    .get("templates")
                    .map(Vec::as_slice)
                    .unwrap_or(&[]);
                let featured: Vec<&Value> = all
                    .iter()
                    .filter(|t| {
                        t.get("id")
                            .and_then(Value::as_str)
                            .is_some_and(|id| id.starts_with("tpl_v7_") || id.starts_with("tpl_story_") || id.starts_with("tpl_link_"))
                    })
                    .collect();
                Ok(json!({ "total": all.len(), "featured": featured }))
            }
            "project://document" | "project://timeline" | "project://media" | "project://markers" => {
                let projects = self.db.list_projects().map_err(|e| e.to_string())?;
                let first = projects
                    .first()
                    .ok_or_else(|| "No projects exist yet. Create one with tcapcut_create_project.".to_string())?;
                let project = self.require_project(&first.id)?;
                match uri {
                    "project://document" => Ok(project),
                    "project://timeline" => Ok(json!({
                        "projectId": project.get("id"),
                        "name": project.get("name"),
                        "revision": project_revision(&project),
                        "settings": project.get("settings"),
                        "tracks": project.get("tracks"),
                        "clips": project.get("clips"),
                    })),
                    "project://media" => Ok(json!({
                        "projectId": project.get("id"),
                        "revision": project_revision(&project),
                        "assets": project.get("assets"),
                    })),
                    _ => Ok(json!({
                        "projectId": project.get("id"),
                        "revision": project_revision(&project),
                        "markers": project.get("markers"),
                    })),
                }
            }
            other => {
                if let Some(pid) = other.strip_prefix("tcapcut://project/") {
                    let project = self
                        .db
                        .get_project(pid)
                        .map_err(|e| e.to_string())?
                        .ok_or_else(|| format!("Project not found: {pid}"))?;
                    return Ok(project);
                }
                if let Some(rest) = other.strip_prefix("project://") {
                    let parts: Vec<&str> = rest.split('/').collect();
                    if parts.len() == 2 {
                        let project = self.require_project(parts[0])?;
                        return match parts[1] {
                            "document" => Ok(project),
                            "timeline" => Ok(json!({
                                "projectId": project.get("id"),
                                "revision": project_revision(&project),
                                "tracks": project.get("tracks"),
                                "clips": project.get("clips"),
                            })),
                            "media" => Ok(json!({
                                "projectId": project.get("id"),
                                "revision": project_revision(&project),
                                "assets": project.get("assets"),
                            })),
                            "markers" => Ok(json!({
                                "projectId": project.get("id"),
                                "revision": project_revision(&project),
                                "markers": project.get("markers"),
                            })),
                            _ => Err(format!("Unknown project resource view: {}", parts[1])),
                        };
                    }
                }
                Err(format!("Unknown MCP resource URI: {other}"))
            }
        }
    }

    fn get_prompt(&self, name: &str, args: &Value) -> Result<Value, String> {
        let prompt_meta = self
            .catalogs
            .mcp_prompts
            .iter()
            .find(|p| p.get("name").and_then(Value::as_str) == Some(name));
        let desc = prompt_meta
            .and_then(|p| p.get("description"))
            .and_then(Value::as_str)
            .ok_or_else(|| format!("Unknown MCP prompt: {name}"))?;
        let args_str = serde_json::to_string(args).unwrap_or_else(|_| "{}".to_string());
        Ok(json!({
            "description": desc,
            "messages": [{
                "role": "user",
                "content": {
                    "type": "text",
                    "text": format!("Execute T-CapCut workflow '{name}' with arguments {args_str}. Use tcapcut_search_presets to discover CapCut Vault presets and pass async=true for heavy renders (poll via tcapcut_get_job_status).")
                }
            }]
        }))
    }

    async fn call_tool(
        self: &Arc<Self>,
        name: &str,
        args: &Value,
        client: &str,
    ) -> Result<Value, String> {
        match name {
            // === v11.0 Native Rust Visual QA, Transactions, Guide, Audio Synth, QR & ONNX AI ===
            "tcapcut_guide" => Ok(build_progressive_guide(&self.catalogs, args)),
            "tcapcut_preview_frame" => {
                let pid = req_str(args, "projectId")?;
                let project = self.require_project(pid)?;
                let temp_dir = self.data_dir.join("tmp");
                let (_png, meta) = render_preview_frame_png(&project, args, &temp_dir).await?;
                Ok(meta)
            }
            "tcapcut_source_waveform" => {
                let source_path = if let Some(fp) = args.get("filePath").and_then(Value::as_str) {
                    PathBuf::from(fp)
                } else {
                    let pid = req_str(args, "projectId")?;
                    let project = self.require_project(pid)?;
                    let asset_id = if let Some(aid) = args.get("assetId").and_then(Value::as_str) {
                        aid.to_string()
                    } else if let Some(cid) = args.get("clipId").and_then(Value::as_str) {
                        project
                            .get("clips")
                            .and_then(|c| c.get(cid))
                            .and_then(|c| c.get("assetId"))
                            .and_then(Value::as_str)
                            .ok_or_else(|| format!("Clip '{cid}' has no linked media assetId"))?
                            .to_string()
                    } else {
                        return Err("Provide filePath, or projectId + assetId/clipId".to_string());
                    };
                    let fp = project
                        .get("assets")
                        .and_then(|a| a.get(&asset_id))
                        .and_then(|a| a.get("filePath"))
                        .and_then(Value::as_str)
                        .ok_or_else(|| format!("Asset '{asset_id}' not found in project '{pid}'"))?;
                    PathBuf::from(fp)
                };
                let start_sec = args.get("startSec").and_then(Value::as_f64).unwrap_or(0.0);
                let dur_sec = args.get("durationSec").and_then(Value::as_f64).unwrap_or(10.0);
                let width = args.get("width").and_then(Value::as_u64).unwrap_or(960) as u32;
                let height = args.get("height").and_then(Value::as_u64).unwrap_or(200) as u32;
                let (png, mut meta) =
                    extract_audio_waveform_png(&source_path, start_sec, dur_sec, width, height)
                        .await?;
                if let Some(obj) = meta.as_object_mut() {
                    obj.insert("ok".to_string(), json!(true));
                    obj.insert(
                        "filePath".to_string(),
                        json!(source_path.display().to_string()),
                    );
                    obj.insert("__mcpImagePngBase64".to_string(), json!(encode_base64(&png)));
                    obj.insert("__mcpImageMime".to_string(), json!("image/png"));
                }
                Ok(meta)
            }
            "tcapcut_timeline_page" => {
                let pid = req_str(args, "projectId")?;
                let project = self.require_project(pid)?;
                let track_filter = args.get("trackId").and_then(Value::as_str);
                let offset = args.get("offset").and_then(Value::as_u64).unwrap_or(0) as usize;
                let limit = args
                    .get("limit")
                    .and_then(Value::as_u64)
                    .map(|v| (v as usize).clamp(1, 200))
                    .unwrap_or(40);
                let mut clips: Vec<Value> = project
                    .get("clips")
                    .and_then(Value::as_object)
                    .map(|m| {
                        m.values()
                            .filter(|c| {
                                track_filter.is_none_or(|tf| {
                                    c.get("trackId").and_then(Value::as_str) == Some(tf)
                                })
                            })
                            .cloned()
                            .collect()
                    })
                    .unwrap_or_default();
                clips.sort_by_key(|c| {
                    c.get("timelineStartUs")
                        .and_then(Value::as_i64)
                        .unwrap_or(0)
                });
                let total = clips.len();
                let page: Vec<Value> = clips.into_iter().skip(offset).take(limit).collect();
                let next_offset = if offset + page.len() < total {
                    Some(offset + page.len())
                } else {
                    None
                };
                Ok(json!({
                    "ok": true,
                    "projectId": pid,
                    "name": project.get("name"),
                    "revision": project_revision(&project),
                    "totalClips": total,
                    "offset": offset,
                    "limit": limit,
                    "nextOffset": next_offset,
                    "hasMore": next_offset.is_some(),
                    "tracks": project.get("tracks"),
                    "clips": page,
                }))
            }
            "tcapcut_batch_edit" => {
                let pid = req_str(args, "projectId")?;
                let ops = args
                    .get("operations")
                    .and_then(Value::as_array)
                    .ok_or_else(|| "Missing required array: operations".to_string())?;
                let label = args
                    .get("label")
                    .and_then(Value::as_str)
                    .unwrap_or("MCP Batch Edit");
                let mut project = self.require_project(pid)?;
                let prev_rev = check_expected_revision(&project, args)?;
                let results = apply_batch_operations(&mut project, ops, &self.catalogs)?;
                let saved = self
                    .db
                    .apply_project_snapshot(pid, label, project)
                    .map_err(|e| e.to_string())?;
                let new_rev = project_revision(&saved);
                self.emit_project_mutated(pid, &saved, label, client);
                Ok(json!({
                    "ok": true,
                    "projectId": pid,
                    "previousRevision": prev_rev,
                    "revision": new_rev,
                    "appliedCount": results.len(),
                    "results": results,
                }))
            }
            "tcapcut_history_undo" => {
                let pid = req_str(args, "projectId")?;
                let restored = self.db.undo(pid).map_err(|e| e.to_string())?;
                match restored {
                    Some(proj) => {
                        let rev = project_revision(&proj);
                        self.emit_project_mutated(pid, &proj, "MCP Undo", client);
                        let history = self.db.get_history(pid).map_err(|e| e.to_string())?;
                        Ok(json!({ "ok": true, "undone": true, "projectId": pid, "revision": rev, "historyCount": history.len() }))
                    }
                    None => Ok(json!({ "ok": true, "undone": false, "projectId": pid, "message": "Nothing to undo." })),
                }
            }
            "tcapcut_history_redo" => {
                let pid = req_str(args, "projectId")?;
                let restored = self.db.redo(pid).map_err(|e| e.to_string())?;
                match restored {
                    Some(proj) => {
                        let rev = project_revision(&proj);
                        self.emit_project_mutated(pid, &proj, "MCP Redo", client);
                        let history = self.db.get_history(pid).map_err(|e| e.to_string())?;
                        Ok(json!({ "ok": true, "redone": true, "projectId": pid, "revision": rev, "historyCount": history.len() }))
                    }
                    None => Ok(json!({ "ok": true, "redone": false, "projectId": pid, "message": "Nothing to redo." })),
                }
            }
            "tcapcut_sfx_list" => Ok(json!({ "count": SFX_CATALOG.len(), "sfx": SFX_CATALOG })),
            "tcapcut_sfx_generate" => {
                let kind = req_str(args, "kind")?;
                let seed = args.get("seed").and_then(Value::as_u64).unwrap_or(1);
                let pitch = args.get("pitchSemitones").and_then(Value::as_f64).unwrap_or(0.0);
                let dur = args.get("durationSec").and_then(Value::as_f64);
                let pan = args.get("pan").and_then(Value::as_f64).unwrap_or(0.0);
                let out_dir = self.data_dir.join("generated-audio").join("sfx");
                let (wav_path, mut meta) = generate_sfx_wav(kind, &out_dir, seed, pitch, dur, pan)?;
                if let Some(pid) = args.get("projectId").and_then(Value::as_str).filter(|s| !s.is_empty()) {
                    let mut project = self.require_project(pid)?;
                    let _ = check_expected_revision(&project, args)?;
                    let insert_sec = args.get("insertAtSec").and_then(Value::as_f64);
                    let display = format!("SFX: {kind} (#{seed})");
                    let (aid, cid) =
                        attach_audio_asset_to_project(&mut project, &wav_path, "sfx", &display, insert_sec)
                            .await?;
                    let saved = self
                        .db
                        .apply_project_snapshot(pid, &format!("MCP Synth SFX: {kind}"), project)
                        .map_err(|e| e.to_string())?;
                    self.emit_project_mutated(pid, &saved, "MCP Synth SFX", client);
                    if let Some(obj) = meta.as_object_mut() {
                        obj.insert("projectId".to_string(), json!(pid));
                        obj.insert("assetId".to_string(), json!(aid));
                        obj.insert("clipId".to_string(), json!(cid));
                        obj.insert("revision".to_string(), json!(project_revision(&saved)));
                    }
                }
                if let Some(obj) = meta.as_object_mut() {
                    obj.insert("ok".to_string(), json!(true));
                }
                Ok(meta)
            }
            "tcapcut_music_styles" => Ok(json!({ "count": MUSIC_STYLES.len(), "styles": MUSIC_STYLES })),
            "tcapcut_music_compose" => {
                let style = req_str(args, "style")?;
                let seed = args.get("seed").and_then(Value::as_u64).unwrap_or(1);
                let bpm = args.get("bpm").and_then(Value::as_f64);
                let dur = args.get("durationSec").and_then(Value::as_f64);
                let bars = args.get("bars").and_then(Value::as_u64).map(|v| v as u32);
                let loopable = args.get("loopable").and_then(Value::as_bool).unwrap_or(false);
                let fade_out = args.get("fadeOut").and_then(Value::as_bool).unwrap_or(!loopable);
                let out_dir = self.data_dir.join("generated-audio").join("music");
                let (wav_path, mut meta) =
                    compose_music_wav(style, &out_dir, seed, bpm, dur, bars, loopable, fade_out)?;
                if let Some(pid) = args.get("projectId").and_then(Value::as_str).filter(|s| !s.is_empty()) {
                    let mut project = self.require_project(pid)?;
                    let _ = check_expected_revision(&project, args)?;
                    let insert_sec = args.get("insertAtSec").and_then(Value::as_f64);
                    let display = format!("Music: {style} (#{seed})");
                    let (aid, cid) =
                        attach_audio_asset_to_project(&mut project, &wav_path, "bgm", &display, insert_sec)
                            .await?;
                    let saved = self
                        .db
                        .apply_project_snapshot(pid, &format!("MCP Music: {style}"), project)
                        .map_err(|e| e.to_string())?;
                    self.emit_project_mutated(pid, &saved, "MCP Music Compose", client);
                    if let Some(obj) = meta.as_object_mut() {
                        obj.insert("projectId".to_string(), json!(pid));
                        obj.insert("assetId".to_string(), json!(aid));
                        obj.insert("clipId".to_string(), json!(cid));
                        obj.insert("revision".to_string(), json!(project_revision(&saved)));
                    }
                }
                if let Some(obj) = meta.as_object_mut() {
                    obj.insert("ok".to_string(), json!(true));
                }
                Ok(meta)
            }
            "tcapcut_wireless_import_session" => {
                let pid = req_str(args, "projectId")?;
                let _ = self.require_project(pid)?;
                let ttl = args.get("ttlMinutes").and_then(Value::as_u64).unwrap_or(20);
                let lan_ip = detect_lan_ipv4();
                let lan_port = (*self.wireless_lan_port.read().await).unwrap_or(self.http_port);
                let session = self.wireless.create_session(pid, ttl);
                let url = format!("http://{lan_ip}:{lan_port}/wireless-import/{}", session.token);
                let qr_svg = render_qr_svg(&url);
                Ok(json!({
                    "ok": true,
                    "projectId": pid,
                    "url": url,
                    "lanIp": lan_ip,
                    "port": lan_port,
                    "token": session.token,
                    "expiresAt": session.expires_at,
                    "qrSvg": qr_svg,
                }))
            }
            "tcapcut_ai_models" => {
                let action = args.get("action").and_then(Value::as_str).unwrap_or("list");
                if action == "download" {
                    let mid = req_str(args, "modelId")?;
                    let res = download_onnx_model(&self.data_dir, mid).await?;
                    Ok(json!({ "ok": true, "result": res }))
                } else {
                    Ok(list_onnx_models_status(&self.data_dir))
                }
            }
            "tcapcut_separate_stems" => {
                let source_path = if let Some(fp) = args.get("filePath").and_then(Value::as_str) {
                    PathBuf::from(fp)
                } else {
                    let pid = req_str(args, "projectId")?;
                    let project = self.require_project(pid)?;
                    let aid = req_str(args, "assetId")?;
                    let fp = project
                        .get("assets")
                        .and_then(|a| a.get(aid))
                        .and_then(|a| a.get("filePath"))
                        .and_then(Value::as_str)
                        .ok_or_else(|| format!("Asset '{aid}' not found"))?;
                    PathBuf::from(fp)
                };
                let out_dir = self.data_dir.join("stems");
                let mut stems = separate_audio_stems_native(&source_path, &out_dir, &self.data_dir).await?;
                if let Some(pid) = args.get("projectId").and_then(Value::as_str).filter(|s| !s.is_empty())
                    && args.get("insertOnTimeline").and_then(Value::as_bool) == Some(true)
                {
                    let mut project = self.require_project(pid)?;
                    let _ = check_expected_revision(&project, args)?;
                    let start = args.get("insertAtSec").and_then(Value::as_f64).unwrap_or(0.0);
                    let mut inserted = Map::new();
                    if let Some(vp) = stems.get("vocalsPath").and_then(Value::as_str) {
                        let (aid, cid) = attach_audio_asset_to_project(
                            &mut project,
                            Path::new(vp),
                            "stem_voc",
                            "Stem: Vocals",
                            Some(start),
                        )
                        .await?;
                        inserted.insert("vocals".to_string(), json!({ "assetId": aid, "clipId": cid }));
                    }
                    if let Some(ip) = stems.get("instrumentalPath").and_then(Value::as_str) {
                        let (aid, cid) = attach_audio_asset_to_project(
                            &mut project,
                            Path::new(ip),
                            "stem_bgm",
                            "Stem: Instrumental",
                            Some(start),
                        )
                        .await?;
                        inserted.insert("instrumental".to_string(), json!({ "assetId": aid, "clipId": cid }));
                    }
                    let saved = self
                        .db
                        .apply_project_snapshot(pid, "MCP Separate Stems", project)
                        .map_err(|e| e.to_string())?;
                    self.emit_project_mutated(pid, &saved, "MCP Separate Stems", client);
                    if let Some(obj) = stems.as_object_mut() {
                        obj.insert("inserted".to_string(), Value::Object(inserted));
                        obj.insert("revision".to_string(), json!(project_revision(&saved)));
                    }
                }
                Ok(json!({ "ok": true, "stems": stems }))
            }
            "tcapcut_local_tts" => {
                let text = req_str(args, "text")?;
                let voice = args.get("voice").and_then(Value::as_str);
                let rate_wpm = args.get("rateWpm").and_then(Value::as_u64).map(|v| v as u32);
                let pitch = args.get("pitchSemitones").and_then(Value::as_f64).unwrap_or(0.0);
                let out_path = self
                    .data_dir
                    .join("generated-audio")
                    .join("tts")
                    .join(format!("tts_{}_{}.wav", now_ms(), &Uuid::new_v4().simple().to_string()[..5]));
                let mut res =
                    synthesize_local_tts_native(text, voice, rate_wpm, pitch, &out_path, &self.data_dir)
                        .await?;
                if let Some(pid) = args.get("projectId").and_then(Value::as_str).filter(|s| !s.is_empty()) {
                    let mut project = self.require_project(pid)?;
                    let _ = check_expected_revision(&project, args)?;
                    let insert_sec = args.get("insertAtSec").and_then(Value::as_f64);
                    let display = format!("TTS: {}", text.chars().take(32).collect::<String>());
                    let (aid, cid) =
                        attach_audio_asset_to_project(&mut project, &out_path, "tts", &display, insert_sec)
                            .await?;
                    let saved = self
                        .db
                        .apply_project_snapshot(pid, "MCP Local TTS", project)
                        .map_err(|e| e.to_string())?;
                    self.emit_project_mutated(pid, &saved, "MCP Local TTS", client);
                    if let Some(obj) = res.as_object_mut() {
                        obj.insert("projectId".to_string(), json!(pid));
                        obj.insert("assetId".to_string(), json!(aid));
                        obj.insert("clipId".to_string(), json!(cid));
                        obj.insert("revision".to_string(), json!(project_revision(&saved)));
                    }
                }
                Ok(json!({ "ok": true, "tts": res }))
            }
            "tcapcut_set_subject_stroke" => {
                let pid = req_str(args, "projectId")?;
                let mut project = self.require_project(pid)?;
                let _ = check_expected_revision(&project, args)?;
                let res = apply_subject_stroke_on_project(&mut project, args)?;
                let saved = self
                    .db
                    .apply_project_snapshot(pid, "MCP Set Subject Stroke", project)
                    .map_err(|e| e.to_string())?;
                self.emit_project_mutated(pid, &saved, "MCP Set Subject Stroke", client);
                Ok(json!({ "ok": true, "projectId": pid, "revision": project_revision(&saved), "result": res }))
            }
            "tcapcut_set_retouch" => {
                let pid = req_str(args, "projectId")?;
                let mut project = self.require_project(pid)?;
                let _ = check_expected_revision(&project, args)?;
                let res = apply_retouch_on_project(&mut project, args)?;
                let saved = self
                    .db
                    .apply_project_snapshot(pid, "MCP Set 3D Retouch", project)
                    .map_err(|e| e.to_string())?;
                self.emit_project_mutated(pid, &saved, "MCP Set 3D Retouch", client);
                Ok(json!({ "ok": true, "projectId": pid, "revision": project_revision(&saved), "result": res }))
            }
            "tcapcut_set_bezier_mask" => {
                let pid = req_str(args, "projectId")?;
                let mut project = self.require_project(pid)?;
                let _ = check_expected_revision(&project, args)?;
                let res = apply_bezier_mask_on_project(&mut project, args)?;
                let saved = self
                    .db
                    .apply_project_snapshot(pid, "MCP Set Bezier Mask", project)
                    .map_err(|e| e.to_string())?;
                self.emit_project_mutated(pid, &saved, "MCP Set Bezier Mask", client);
                Ok(json!({ "ok": true, "projectId": pid, "revision": project_revision(&saved), "result": res }))
            }
            "tcapcut_get_job_status" => {
                if let Some(jid) = args
                    .get("jobId")
                    .and_then(Value::as_str)
                    .map(str::trim)
                    .filter(|s| !s.is_empty())
                {
                    let job = self
                        .jobs
                        .get(jid)
                        .await
                        .ok_or_else(|| format!("Async job \"{jid}\" not found."))?;
                    return Ok(json!({ "ok": true, "job": job }));
                }
                let limit = args
                    .get("limit")
                    .and_then(Value::as_u64)
                    .map(|v| v as usize)
                    .unwrap_or(20);
                let jobs = self.jobs.list(limit).await;
                Ok(json!({ "ok": true, "jobs": jobs }))
            }
            "tcapcut_cancel_job" => {
                let jid = req_str(args, "jobId")?;
                let job = self
                    .jobs
                    .cancel(jid)
                    .await
                    .ok_or_else(|| format!("Async job \"{jid}\" not found."))?;
                Ok(json!({ "ok": true, "job": job }))
            }
            "tcapcut_list_projects" => {
                let projects = self.db.list_projects().map_err(|e| e.to_string())?;
                if args.get("response_format").and_then(Value::as_str) == Some("markdown") {
                    let lines: Vec<String> = projects
                        .iter()
                        .map(|p| {
                            format!(
                                "- `{}` — **{}** ({} clips, {})",
                                p.id, p.name, p.clip_count, p.aspect_ratio
                            )
                        })
                        .collect();
                    return Ok(Value::String(format!(
                        "# T-CapCut Projects ({})\n{}",
                        projects.len(),
                        lines.join("\n")
                    )));
                }
                Ok(json!({ "count": projects.len(), "projects": projects }))
            }
            "tcapcut_create_project" => {
                let name_str = req_str(args, "name")?;
                let ratio = args
                    .get("aspectRatio")
                    .and_then(Value::as_str)
                    .unwrap_or("9:16");
                let fps = args
                    .get("fps")
                    .and_then(Value::as_u64)
                    .map(|v| v.clamp(12, 120) as u32)
                    .unwrap_or(30);
                let pid = format!(
                    "proj_{}_{}",
                    now_ms(),
                    &Uuid::new_v4().simple().to_string()[..5]
                );
                let project = self
                    .db
                    .create_project(&pid, name_str, ratio, fps)
                    .map_err(|e| e.to_string())?;
                self.emit_project_mutated(
                    &pid,
                    &project,
                    &format!("MCP Create: {name_str}"),
                    client,
                );
                Ok(json!({
                    "ok": true,
                    "projectId": pid,
                    "name": name_str,
                    "aspectRatio": ratio,
                    "fps": fps,
                    "settings": project.get("settings")
                }))
            }
            "tcapcut_get_project_summary" => {
                let pid = req_str(args, "projectId")?;
                let project = self.require_project(pid)?;
                let summary = summarize_project(&project);
                if args.get("response_format").and_then(Value::as_str) == Some("markdown") {
                    let pname = project.get("name").and_then(Value::as_str).unwrap_or(pid);
                    let clip_count = project
                        .get("clips")
                        .and_then(Value::as_object)
                        .map_or(0, Map::len);
                    let dur_sec = summary
                        .get("durationSec")
                        .and_then(Value::as_f64)
                        .unwrap_or(0.0);
                    return Ok(Value::String(format!(
                        "# Project `{pid}` — {pname}\n- Duration: {dur_sec:.2}s\n- Clips: {clip_count}\n```json\n{}\n```",
                        serde_json::to_string_pretty(&summary).unwrap_or_default()
                    )));
                }
                Ok(summary)
            }
            "tcapcut_get_timeline" => {
                let pid = req_str(args, "projectId")?;
                let project = self.require_project(pid)?;
                let limit = args
                    .get("limit")
                    .and_then(Value::as_u64)
                    .map(|v| (v as usize).clamp(1, 200))
                    .unwrap_or(50);
                let offset = args
                    .get("offset")
                    .and_then(Value::as_u64)
                    .map(|v| v as usize)
                    .unwrap_or(0);
                let mut clips: Vec<Value> = project
                    .get("clips")
                    .and_then(Value::as_object)
                    .map(|m| m.values().cloned().collect())
                    .unwrap_or_default();
                clips.sort_by_key(|c| {
                    c.get("timelineStartUs")
                        .and_then(Value::as_i64)
                        .unwrap_or(0)
                });
                let total_clips = clips.len();
                let page: Vec<Value> = clips.into_iter().skip(offset).take(limit).collect();
                let history = self.db.get_history(pid).map_err(|e| e.to_string())?;
                Ok(json!({
                    "projectId": pid,
                    "name": project.get("name"),
                    "settings": project.get("settings"),
                    "tracks": project.get("tracks"),
                    "totalClips": total_clips,
                    "offset": offset,
                    "clips": page,
                    "assets": project.get("assets"),
                    "markers": project.get("markers"),
                    "history": history
                }))
            }
            "tcapcut_set_project_settings" => {
                let pid = req_str(args, "projectId")?;
                let mut project = self.require_project(pid)?;
                if let Some(settings) = project.get_mut("settings").and_then(Value::as_object_mut) {
                    if let Some(ratio) = args.get("aspectRatio").and_then(Value::as_str) {
                        let (w, h) = aspect_ratio_dimensions(ratio);
                        settings.insert("aspectRatio".to_string(), json!(ratio));
                        settings.insert("width".to_string(), json!(w));
                        settings.insert("height".to_string(), json!(h));
                    }
                    if let Some(fps) = args.get("fps").and_then(Value::as_u64) {
                        settings.insert("fps".to_string(), json!(fps.clamp(12, 120)));
                    }
                    if let Some(lufs) = args.get("loudnessTargetLufs").and_then(Value::as_f64) {
                        settings.insert("loudnessTargetLufs".to_string(), json!(lufs));
                    }
                    if let Some(bg) = args.get("canvasBackground").filter(|v| v.is_object()) {
                        settings.insert("canvasBackground".to_string(), bg.clone());
                    }
                }
                let saved = self
                    .db
                    .apply_project_snapshot(pid, "MCP Update Settings", project)
                    .map_err(|e| e.to_string())?;
                self.emit_project_mutated(pid, &saved, "MCP Update Settings", client);
                Ok(json!({ "ok": true, "projectId": pid, "settings": saved.get("settings") }))
            }
            "tcapcut_search_presets" => {
                let catalog = req_str(args, "catalog")?;
                let query = args.get("query").and_then(Value::as_str);
                let category = args.get("category").and_then(Value::as_str);
                let limit = args
                    .get("limit")
                    .and_then(Value::as_u64)
                    .map(|v| v as usize)
                    .unwrap_or(25);
                let offset = args
                    .get("offset")
                    .and_then(Value::as_u64)
                    .map(|v| v as usize)
                    .unwrap_or(0);
                Ok(self
                    .catalogs
                    .search(catalog, query, category, limit, offset))
            }
            "tcapcut_add_text_clip" => {
                let pid = req_str(args, "projectId")?;
                let text = req_str(args, "text")?;
                let mut project = self.require_project(pid)?;
                let track_id =
                    find_track_id(&project, "text").unwrap_or_else(|| "trk_text".to_string());
                let start_us =
                    secs_to_us(args.get("startSec").and_then(Value::as_f64).unwrap_or(0.0));
                let dur_us = secs_to_us(
                    args.get("durationSec")
                        .and_then(Value::as_f64)
                        .unwrap_or(3.0),
                )
                .max(200_000);
                let clip_id = format!(
                    "txt_{}_{}",
                    now_ms(),
                    &Uuid::new_v4().simple().to_string()[..5]
                );

                let preset_style = args
                    .get("presetId")
                    .and_then(Value::as_str)
                    .and_then(|id| self.catalogs.find_preset("text", id))
                    .and_then(|p| p.get("style"))
                    .cloned();
                let mut text_style = preset_style.unwrap_or_else(|| {
                    json!({
                        "fontFamily": "Inter, -apple-system, sans-serif",
                        "fontSize": 56,
                        "fontWeight": 800,
                        "color": "#ffffff",
                        "strokeColor": "#000000",
                        "strokeWidth": 3,
                        "align": "center",
                        "animationIn": "pop",
                        "animationOut": "fade",
                        "animationLoop": "none"
                    })
                });
                if let Some(obj) = text_style.as_object_mut() {
                    obj.insert("text".to_string(), json!(text));
                    if let Some(sub) = args.get("subtitleText").and_then(Value::as_str) {
                        obj.insert("subtitleText".to_string(), json!(sub));
                    }
                    if let Some(krk) = args.get("karaokeEnabled").and_then(Value::as_bool) {
                        obj.insert("karaokeEnabled".to_string(), json!(krk));
                    }
                    if let Some(gc) = args.get("glowColor").and_then(Value::as_str) {
                        obj.insert("glowColor".to_string(), json!(gc));
                    }
                    if let Some(gs) = args.get("glowStrength").and_then(Value::as_f64) {
                        obj.insert("glowStrength".to_string(), json!(gs));
                    }
                }
                let x = args.get("x").and_then(Value::as_f64).unwrap_or(0.0);
                let y = args.get("y").and_then(Value::as_f64).unwrap_or(0.25);

                let clip = build_base_clip(
                    &clip_id,
                    &track_id,
                    "text",
                    text,
                    start_us,
                    dur_us,
                    x,
                    y,
                    1.0,
                    Some(("text", text_style)),
                );
                if let Some(clips) = project.get_mut("clips").and_then(Value::as_object_mut) {
                    clips.insert(clip_id.clone(), clip);
                }
                let saved = self
                    .db
                    .apply_project_snapshot(pid, "MCP Add Text Clip", project)
                    .map_err(|e| e.to_string())?;
                self.emit_project_mutated(pid, &saved, "MCP Add Text Clip", client);
                Ok(json!({ "ok": true, "projectId": pid, "clipId": clip_id, "trackId": track_id }))
            }
            "tcapcut_add_sticker_clip" => {
                let pid = req_str(args, "projectId")?;
                let preset_id = req_str(args, "presetId")?;
                let mut project = self.require_project(pid)?;
                let preset = self
                    .catalogs
                    .find_preset("stickers", preset_id)
                    .ok_or_else(|| format!("Sticker preset \"{preset_id}\" not found. Use tcapcut_search_presets(catalog=\"stickers\")."))?
                    .clone();
                let track_id =
                    find_track_id(&project, "sticker").unwrap_or_else(|| "trk_sticker".to_string());
                let start_us =
                    secs_to_us(args.get("startSec").and_then(Value::as_f64).unwrap_or(0.0));
                let default_dur = preset
                    .get("defaultDurationUs")
                    .and_then(Value::as_i64)
                    .unwrap_or(3_000_000);
                let dur_us = args
                    .get("durationSec")
                    .and_then(Value::as_f64)
                    .map(secs_to_us)
                    .unwrap_or(default_dur)
                    .max(200_000);
                let x = args.get("x").and_then(Value::as_f64).unwrap_or(0.0);
                let y = args.get("y").and_then(Value::as_f64).unwrap_or(0.0);
                let scale = args.get("scale").and_then(Value::as_f64).unwrap_or(1.0);
                let clip_id = format!(
                    "stk_{}_{}",
                    now_ms(),
                    &Uuid::new_v4().simple().to_string()[..5]
                );
                let name = preset
                    .get("name")
                    .and_then(Value::as_str)
                    .unwrap_or(preset_id);
                let sticker_state = json!({
                    "presetId": preset_id,
                    "name": name,
                    "label": name,
                    "imageFilename": preset.get("imageFilename"),
                    "iconType": if preset.get("imageFilename").is_some() { "image" } else { "badge" },
                    "primaryColor": "#0A84FF",
                    "secondaryColor": "#FFFFFF",
                    "animationIn": args.get("animationIn").and_then(Value::as_str).unwrap_or("pop"),
                    "animationOut": args.get("animationOut").and_then(Value::as_str).unwrap_or("fade"),
                    "animationLoop": args.get("animationLoop").and_then(Value::as_str).unwrap_or("none")
                });
                let clip = build_base_clip(
                    &clip_id,
                    &track_id,
                    "sticker",
                    name,
                    start_us,
                    dur_us,
                    x,
                    y,
                    scale,
                    Some(("sticker", sticker_state)),
                );
                if let Some(clips) = project.get_mut("clips").and_then(Value::as_object_mut) {
                    clips.insert(clip_id.clone(), clip);
                }
                let saved = self
                    .db
                    .apply_project_snapshot(pid, &format!("MCP Add Sticker: {name}"), project)
                    .map_err(|e| e.to_string())?;
                self.emit_project_mutated(pid, &saved, "MCP Add Sticker", client);
                Ok(
                    json!({ "ok": true, "projectId": pid, "clipId": clip_id, "presetId": preset_id }),
                )
            }
            "tcapcut_update_clip" => {
                let pid = req_str(args, "projectId")?;
                let cid = req_str(args, "clipId")?;
                let mut project = self.require_project(pid)?;
                let _ = check_expected_revision(&project, args)?;
                let clip = project
                    .get_mut("clips")
                    .and_then(Value::as_object_mut)
                    .and_then(|m| m.get_mut(cid))
                    .and_then(Value::as_object_mut)
                    .ok_or_else(|| format!("Clip \"{cid}\" not found in project \"{pid}\"."))?;

                if let Some(s) = args.get("startSec").and_then(Value::as_f64) {
                    clip.insert("timelineStartUs".to_string(), json!(secs_to_us(s)));
                }
                if let Some(d) = args.get("durationSec").and_then(Value::as_f64) {
                    clip.insert("durationUs".to_string(), json!(secs_to_us(d).max(100_000)));
                }
                if let Some(dis) = args.get("disabled").and_then(Value::as_bool) {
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
                ] {
                    if let Some(patch_obj) = args.get(section).and_then(Value::as_object) {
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
                let saved = self
                    .db
                    .apply_project_snapshot(pid, &format!("MCP Update Clip {cid}"), project)
                    .map_err(|e| e.to_string())?;
                self.emit_project_mutated(pid, &saved, "MCP Update Clip", client);
                Ok(json!({ "ok": true, "projectId": pid, "clipId": cid }))
            }
            "tcapcut_split_clip" => {
                let pid = req_str(args, "projectId")?;
                let cid = req_str(args, "clipId")?;
                let split_us = secs_to_us(
                    args.get("splitSec")
                        .and_then(Value::as_f64)
                        .ok_or_else(|| "splitSec is required.".to_string())?,
                );
                let mut project = self.require_project(pid)?;
                let orig = project
                    .get("clips")
                    .and_then(Value::as_object)
                    .and_then(|m| m.get(cid))
                    .cloned()
                    .ok_or_else(|| format!("Clip \"{cid}\" not found."))?;
                let start_us = orig
                    .get("timelineStartUs")
                    .and_then(Value::as_i64)
                    .unwrap_or(0);
                let dur_us = orig.get("durationUs").and_then(Value::as_i64).unwrap_or(0);
                let src_start = orig
                    .get("sourceStartUs")
                    .and_then(Value::as_i64)
                    .unwrap_or(0);
                if split_us <= start_us + 50_000 || split_us >= start_us + dur_us - 50_000 {
                    return Err("splitSec must lie inside the clip range.".to_string());
                }
                let left_dur = split_us - start_us;
                let right_dur = dur_us - left_dur;
                let right_id = format!("{cid}_r_{}", &Uuid::new_v4().simple().to_string()[..5]);

                let mut left = orig.clone();
                if let Some(o) = left.as_object_mut() {
                    o.insert("durationUs".to_string(), json!(left_dur));
                }
                let mut right = orig;
                if let Some(o) = right.as_object_mut() {
                    o.insert("id".to_string(), json!(right_id));
                    o.insert("timelineStartUs".to_string(), json!(split_us));
                    o.insert("durationUs".to_string(), json!(right_dur));
                    o.insert("sourceStartUs".to_string(), json!(src_start + left_dur));
                }
                if let Some(clips) = project.get_mut("clips").and_then(Value::as_object_mut) {
                    clips.insert(cid.to_string(), left);
                    clips.insert(right_id.clone(), right);
                }
                let saved = self
                    .db
                    .apply_project_snapshot(pid, "MCP Split Clip", project)
                    .map_err(|e| e.to_string())?;
                self.emit_project_mutated(pid, &saved, "MCP Split Clip", client);
                Ok(json!({ "ok": true, "leftClipId": cid, "rightClipId": right_id }))
            }
            "tcapcut_delete_clip" => {
                let pid = req_str(args, "projectId")?;
                let cid = req_str(args, "clipId")?;
                let ripple = args.get("ripple").and_then(Value::as_bool).unwrap_or(false);
                let mut project = self.require_project(pid)?;
                let removed = project
                    .get_mut("clips")
                    .and_then(Value::as_object_mut)
                    .and_then(|m| m.remove(cid))
                    .ok_or_else(|| format!("Clip \"{cid}\" not found."))?;
                if ripple {
                    let track_id = removed.get("trackId").and_then(Value::as_str).unwrap_or("");
                    let del_start = removed
                        .get("timelineStartUs")
                        .and_then(Value::as_i64)
                        .unwrap_or(0);
                    let del_dur = removed
                        .get("durationUs")
                        .and_then(Value::as_i64)
                        .unwrap_or(0);
                    if let Some(clips) = project.get_mut("clips").and_then(Value::as_object_mut) {
                        for c in clips.values_mut() {
                            if c.get("trackId").and_then(Value::as_str) == Some(track_id) {
                                let st = c
                                    .get("timelineStartUs")
                                    .and_then(Value::as_i64)
                                    .unwrap_or(0);
                                if st > del_start
                                    && let Some(o) = c.as_object_mut()
                                {
                                    o.insert(
                                        "timelineStartUs".to_string(),
                                        json!((st - del_dur).max(0)),
                                    );
                                }
                            }
                        }
                    }
                }
                let saved = self
                    .db
                    .apply_project_snapshot(pid, "MCP Delete Clip", project)
                    .map_err(|e| e.to_string())?;
                self.emit_project_mutated(pid, &saved, "MCP Delete Clip", client);
                Ok(json!({ "ok": true, "deletedClipId": cid, "ripple": ripple }))
            }
            "tcapcut_add_marker" => {
                let pid = req_str(args, "projectId")?;
                let time_us = secs_to_us(
                    args.get("timeSec")
                        .and_then(Value::as_f64)
                        .ok_or_else(|| "timeSec is required.".to_string())?,
                );
                let label = args
                    .get("label")
                    .and_then(Value::as_str)
                    .unwrap_or("Marker");
                let color = args
                    .get("color")
                    .and_then(Value::as_str)
                    .unwrap_or("#22d3ee");
                let mut project = self.require_project(pid)?;
                let mid = format!(
                    "mk_{}_{}",
                    now_ms(),
                    &Uuid::new_v4().simple().to_string()[..4]
                );
                if let Some(arr) = project.get_mut("markers").and_then(Value::as_array_mut) {
                    arr.push(
                        json!({ "id": mid, "timeUs": time_us, "label": label, "color": color }),
                    );
                }
                let saved = self
                    .db
                    .apply_project_snapshot(pid, &format!("MCP Marker: {label}"), project)
                    .map_err(|e| e.to_string())?;
                self.emit_project_mutated(pid, &saved, "MCP Add Marker", client);
                Ok(json!({ "ok": true, "markerId": mid, "timeUs": time_us }))
            }
            "tcapcut_undo" => {
                let pid = req_str(args, "projectId")?;
                let restored = self.db.undo(pid).map_err(|e| e.to_string())?;
                if let Some(ref p) = restored {
                    self.emit_project_mutated(pid, p, "MCP Undo", client);
                }
                Ok(json!({ "ok": true, "undone": restored.is_some() }))
            }
            "tcapcut_redo" => {
                let pid = req_str(args, "projectId")?;
                let restored = self.db.redo(pid).map_err(|e| e.to_string())?;
                if let Some(ref p) = restored {
                    self.emit_project_mutated(pid, p, "MCP Redo", client);
                }
                Ok(json!({ "ok": true, "redone": restored.is_some() }))
            }
            "tcapcut_manage_brand_kit" => {
                let action = args.get("action").and_then(Value::as_str).unwrap_or("list");
                match action {
                    "list" => {
                        let kits = self.db.list_brand_kits().map_err(|e| e.to_string())?;
                        Ok(json!({ "ok": true, "brandKits": kits }))
                    }
                    "save" => {
                        let kit = args
                            .get("kit")
                            .cloned()
                            .ok_or_else(|| "kit object is required for save.".to_string())?;
                        let saved = self.db.save_brand_kit(kit).map_err(|e| e.to_string())?;
                        Ok(json!({ "ok": true, "brandKit": saved }))
                    }
                    "delete" => {
                        let bid = req_str(args, "brandKitId")?;
                        let deleted = self.db.delete_brand_kit(bid).map_err(|e| e.to_string())?;
                        Ok(json!({ "ok": true, "deleted": deleted }))
                    }
                    _ => self.proxy_to_node_bridge(name, args, client).await,
                }
            }
            "tcapcut_batch_edit_texts" => {
                let pid = req_str(args, "projectId")?;
                let edits = args
                    .get("edits")
                    .and_then(Value::as_array)
                    .ok_or_else(|| "edits array is required.".to_string())?;
                let mut project = self.require_project(pid)?;
                let mut updated_count = 0usize;
                if let Some(clips) = project.get_mut("clips").and_then(Value::as_object_mut) {
                    for edit in edits {
                        let Some(cid) = edit.get("clipId").and_then(Value::as_str) else {
                            continue;
                        };
                        if let Some(text_obj) = clips
                            .get_mut(cid)
                            .and_then(|c| c.get_mut("text"))
                            .and_then(Value::as_object_mut)
                        {
                            for field in ["text", "subtitleText", "color", "fontSize"] {
                                if let Some(val) = edit.get(field) {
                                    text_obj.insert(field.to_string(), val.clone());
                                }
                            }
                            updated_count += 1;
                        }
                    }
                }
                let saved = self
                    .db
                    .apply_project_snapshot(
                        pid,
                        &format!("MCP Batch Edit Texts ({updated_count})"),
                        project,
                    )
                    .map_err(|e| e.to_string())?;
                self.emit_project_mutated(pid, &saved, "MCP Batch Edit Texts", client);
                Ok(json!({ "ok": true, "updatedCount": updated_count }))
            }
            "tcapcut_ripple_delete_range" => {
                let pid = req_str(args, "projectId")?;
                let start_us = secs_to_us(
                    args.get("startSec")
                        .and_then(Value::as_f64)
                        .ok_or_else(|| "startSec required".to_string())?,
                );
                let end_us = secs_to_us(
                    args.get("endSec")
                        .and_then(Value::as_f64)
                        .ok_or_else(|| "endSec required".to_string())?,
                );
                if end_us <= start_us {
                    return Err("endSec must be greater than startSec.".to_string());
                }
                let cut_dur = end_us - start_us;
                let mut project = self.require_project(pid)?;
                let target_track = args
                    .get("trackId")
                    .and_then(Value::as_str)
                    .map(ToString::to_string);
                let mut removed = 0usize;
                if let Some(clips) = project.get_mut("clips").and_then(Value::as_object_mut) {
                    let keys: Vec<String> = clips.keys().cloned().collect();
                    for k in keys {
                        let Some(c) = clips.get(&k) else { continue };
                        if let Some(ref tid) = target_track
                            && c.get("trackId").and_then(Value::as_str) != Some(tid.as_str())
                        {
                            continue;
                        }
                        let st = c
                            .get("timelineStartUs")
                            .and_then(Value::as_i64)
                            .unwrap_or(0);
                        let dur = c.get("durationUs").and_then(Value::as_i64).unwrap_or(0);
                        let en = st + dur;
                        if st >= start_us && en <= end_us {
                            clips.remove(&k);
                            removed += 1;
                        } else if st >= end_us
                            && let Some(obj) = clips.get_mut(&k).and_then(Value::as_object_mut)
                        {
                            obj.insert("timelineStartUs".to_string(), json!((st - cut_dur).max(0)));
                        }
                    }
                }
                let saved = self
                    .db
                    .apply_project_snapshot(pid, "MCP Ripple Delete Range", project)
                    .map_err(|e| e.to_string())?;
                self.emit_project_mutated(pid, &saved, "MCP Ripple Delete Range", client);
                Ok(
                    json!({ "ok": true, "removedClips": removed, "cutDurationSec": cut_dur as f64 / US_PER_SEC }),
                )
            }
            "tcapcut_export_subtitles" => {
                let pid = req_str(args, "projectId")?;
                let fmt = args.get("format").and_then(Value::as_str).unwrap_or("srt");
                let project = self.require_project(pid)?;
                let content = export_subtitles_text(&project, fmt);
                let saved_path = if let Some(out_p) = args
                    .get("outputPath")
                    .and_then(Value::as_str)
                    .map(str::trim)
                    .filter(|s| !s.is_empty())
                {
                    fs::write(out_p, &content).map_err(|e| e.to_string())?;
                    Some(out_p.to_string())
                } else {
                    None
                };
                Ok(json!({
                    "ok": true,
                    "format": fmt,
                    "savedPath": saved_path,
                    "content": content
                }))
            }
            // === Rust Phase-2 Native Media, Timeline & Metal GPU Render Tools ===
            "tcapcut_import_media" => {
                let pid = req_str(args, "projectId")?;
                let file_path_str = req_str(args, "filePath")?;
                let add_to_tl = args
                    .get("addToTimeline")
                    .and_then(Value::as_bool)
                    .unwrap_or(true);
                let mut project = self.require_project(pid)?;
                let aid = format!(
                    "asset_{}_{}",
                    now_ms(),
                    &Uuid::new_v4().simple().to_string()[..5]
                );
                let mut asset =
                    probe_media_native(std::path::Path::new(file_path_str), &aid).await?;
                let auto_proxy = should_auto_proxy(&asset);
                if auto_proxy && let Some(o) = asset.as_object_mut() {
                    o.insert("proxyStatus".to_string(), json!("generating"));
                }
                let kind = asset
                    .get("kind")
                    .and_then(Value::as_str)
                    .unwrap_or("video")
                    .to_string();
                let dur_us = asset
                    .get("durationUs")
                    .and_then(Value::as_i64)
                    .unwrap_or(5_000_000);
                let name_str = asset
                    .get("name")
                    .and_then(Value::as_str)
                    .unwrap_or("Media")
                    .to_string();
                if let Some(assets) = project.get_mut("assets").and_then(Value::as_object_mut) {
                    assets.insert(aid.clone(), asset.clone());
                }
                let mut inserted_clip_id: Option<String> = None;
                if add_to_tl {
                    let req_track = args
                        .get("trackType")
                        .and_then(Value::as_str)
                        .unwrap_or(if kind == "audio" { "audio" } else { "video" });
                    let track_id = find_track_id(&project, req_track)
                        .or_else(|| find_track_id(&project, "video"))
                        .unwrap_or_else(|| "track_v1".to_string());
                    let start_us = match args.get("startSec").and_then(Value::as_f64) {
                        Some(s) => secs_to_us(s),
                        None => track_end_us(&project, &track_id),
                    };
                    let cid = format!(
                        "clip_{}_{}",
                        now_ms(),
                        &Uuid::new_v4().simple().to_string()[..5]
                    );
                    let mut clip = build_base_clip(
                        &cid, &track_id, &kind, &name_str, start_us, dur_us, 0.0, 0.0, 1.0, None,
                    );
                    if let Some(o) = clip.as_object_mut() {
                        o.insert("assetId".to_string(), json!(aid));
                    }
                    if let Some(clips) = project.get_mut("clips").and_then(Value::as_object_mut) {
                        clips.insert(cid.clone(), clip);
                    }
                    inserted_clip_id = Some(cid);
                }
                let saved = self
                    .db
                    .apply_project_snapshot(pid, &format!("MCP Native Import: {name_str}"), project)
                    .map_err(|e| e.to_string())?;
                self.emit_project_mutated(pid, &saved, "MCP Import Media", client);

                // Kick off non-blocking VideoToolbox 720p GOP-15 proxy in background for 4K/60fps files
                if auto_proxy {
                    let db_bg = Arc::clone(&self.db);
                    let cache_bg = self.data_dir.join("cache");
                    let src_bg = PathBuf::from(file_path_str);
                    let pid_bg = pid.to_string();
                    let aid_bg = aid.clone();
                    tokio::spawn(async move {
                        if let Ok(proxy_path) =
                            generate_proxy_native(&src_bg, &aid_bg, &cache_bg).await
                            && let Ok(Some(mut proj)) = db_bg.get_project(&pid_bg)
                            && let Some(a_obj) = proj
                                .get_mut("assets")
                                .and_then(Value::as_object_mut)
                                .and_then(|m| m.get_mut(&aid_bg))
                                .and_then(Value::as_object_mut)
                        {
                            a_obj.insert(
                                "proxyPath".to_string(),
                                json!(proxy_path.display().to_string()),
                            );
                            a_obj.insert("proxyStatus".to_string(), json!("ready"));
                            let _ =
                                db_bg.apply_project_snapshot(&pid_bg, "Auto-Proxy 4K Ready", proj);
                        }
                    });
                }
                Ok(json!({
                    "ok": true,
                    "runtime": "rust",
                    "assetId": aid,
                    "clipId": inserted_clip_id,
                    "autoProxyScheduled": auto_proxy,
                    "asset": asset
                }))
            }
            "tcapcut_add_stock_media" => {
                let pid = req_str(args, "projectId")?;
                let preset_id = req_str(args, "presetId")?;
                let preset = self
                    .catalogs
                    .catalogs
                    .get("stock")
                    .and_then(|arr| {
                        arr.iter()
                            .find(|it| it.get("id").and_then(Value::as_str) == Some(preset_id))
                    })
                    .cloned()
                    .ok_or_else(|| format!("Stock preset \"{preset_id}\" not found."))?;
                let filename = preset
                    .get("filename")
                    .and_then(Value::as_str)
                    .ok_or_else(|| format!("Stock preset \"{preset_id}\" missing filename."))?;
                let stock_file = self.presets_assets_dir.join("stock").join(filename);
                if !stock_file.exists() {
                    return self.proxy_to_node_bridge(name, args, client).await;
                }
                let mut project = self.require_project(pid)?;
                let aid = format!(
                    "stock_{preset_id}_{}_{}",
                    now_ms(),
                    &Uuid::new_v4().simple().to_string()[..4]
                );
                let mut asset = probe_media_native(&stock_file, &aid).await?;
                let label = preset
                    .get("name")
                    .or_else(|| preset.get("title"))
                    .and_then(Value::as_str)
                    .unwrap_or(preset_id);
                if let Some(o) = asset.as_object_mut() {
                    o.insert("name".to_string(), json!(label));
                }
                let natural_dur = asset
                    .get("durationUs")
                    .and_then(Value::as_i64)
                    .unwrap_or(4_000_000);
                let dur_us = args
                    .get("durationSec")
                    .and_then(Value::as_f64)
                    .map(secs_to_us)
                    .unwrap_or(natural_dur)
                    .clamp(200_000, natural_dur.max(200_000));
                let track_id =
                    find_track_id(&project, "video").unwrap_or_else(|| "track_v1".to_string());
                let start_us = match args.get("startSec").and_then(Value::as_f64) {
                    Some(s) => secs_to_us(s),
                    None => track_end_us(&project, &track_id),
                };
                if let Some(assets) = project.get_mut("assets").and_then(Value::as_object_mut) {
                    assets.insert(aid.clone(), asset);
                }
                let cid = format!(
                    "stkclip_{}_{}",
                    now_ms(),
                    &Uuid::new_v4().simple().to_string()[..4]
                );
                let mut clip = build_base_clip(
                    &cid, &track_id, "video", label, start_us, dur_us, 0.0, 0.0, 1.0, None,
                );
                if let Some(o) = clip.as_object_mut() {
                    o.insert("assetId".to_string(), json!(aid));
                }
                if let Some(clips) = project.get_mut("clips").and_then(Value::as_object_mut) {
                    clips.insert(cid.clone(), clip);
                }
                let saved = self
                    .db
                    .apply_project_snapshot(pid, &format!("MCP Stock Media: {label}"), project)
                    .map_err(|e| e.to_string())?;
                self.emit_project_mutated(pid, &saved, "MCP Add Stock Media", client);
                Ok(
                    json!({ "ok": true, "runtime": "rust", "assetId": aid, "clipId": cid, "presetId": preset_id }),
                )
            }
            "tcapcut_add_builtin_audio" => {
                let pid = req_str(args, "projectId")?;
                let preset_id = req_str(args, "presetId")?;
                let (subdir, preset) = if let Some(m) =
                    self.catalogs.catalogs.get("music").and_then(|arr| {
                        arr.iter()
                            .find(|it| it.get("id").and_then(Value::as_str) == Some(preset_id))
                    }) {
                    ("music", m.clone())
                } else if let Some(s) = self.catalogs.catalogs.get("sfx").and_then(|arr| {
                    arr.iter()
                        .find(|it| it.get("id").and_then(Value::as_str) == Some(preset_id))
                }) {
                    ("sfx", s.clone())
                } else {
                    return Err(format!("Audio preset \"{preset_id}\" not found."));
                };
                let filename = preset
                    .get("filename")
                    .and_then(Value::as_str)
                    .ok_or_else(|| format!("Audio preset \"{preset_id}\" missing filename."))?;
                let audio_file = self
                    .presets_assets_dir
                    .join("audio")
                    .join(subdir)
                    .join(filename);
                if !audio_file.exists() {
                    return self.proxy_to_node_bridge(name, args, client).await;
                }
                let mut project = self.require_project(pid)?;
                let aid = format!(
                    "aud_{preset_id}_{}_{}",
                    now_ms(),
                    &Uuid::new_v4().simple().to_string()[..4]
                );
                let mut asset = probe_media_native(&audio_file, &aid).await?;
                let label = preset
                    .get("name")
                    .or_else(|| preset.get("title"))
                    .and_then(Value::as_str)
                    .unwrap_or(preset_id);
                if let Some(o) = asset.as_object_mut() {
                    o.insert("name".to_string(), json!(label));
                }
                let natural_dur = asset
                    .get("durationUs")
                    .and_then(Value::as_i64)
                    .unwrap_or(10_000_000);
                let dur_us = args
                    .get("durationSec")
                    .and_then(Value::as_f64)
                    .map(secs_to_us)
                    .unwrap_or(natural_dur)
                    .clamp(100_000, natural_dur.max(100_000));
                let track_id =
                    find_track_id(&project, "audio").unwrap_or_else(|| "track_a1".to_string());
                let start_us =
                    secs_to_us(args.get("startSec").and_then(Value::as_f64).unwrap_or(0.0));
                let vol = args.get("volume").and_then(Value::as_f64).unwrap_or(0.55);
                let fade_in_us =
                    secs_to_us(args.get("fadeInSec").and_then(Value::as_f64).unwrap_or(0.0));
                let fade_out_us = secs_to_us(
                    args.get("fadeOutSec")
                        .and_then(Value::as_f64)
                        .unwrap_or(0.0),
                );
                let bpm = preset.get("bpm").and_then(Value::as_f64);

                if let Some(assets) = project.get_mut("assets").and_then(Value::as_object_mut) {
                    assets.insert(aid.clone(), asset);
                }
                let cid = format!(
                    "audclip_{}_{}",
                    now_ms(),
                    &Uuid::new_v4().simple().to_string()[..4]
                );
                let mut clip = build_base_clip(
                    &cid, &track_id, "audio", label, start_us, dur_us, 0.0, 0.0, 1.0, None,
                );
                if let Some(o) = clip.as_object_mut() {
                    o.insert("assetId".to_string(), json!(aid));
                    o.insert(
                        "audio".to_string(),
                        json!({
                            "volume": vol,
                            "pan": 0,
                            "fadeInUs": fade_in_us,
                            "fadeOutUs": fade_out_us,
                            "muted": false,
                            "denoise": false,
                            "denoiseStrength": 0.5,
                            "autoDucking": subdir == "music",
                            "duckAmountDb": -12,
                            "voicePreset": "none"
                        }),
                    );
                }
                if let Some(clips) = project.get_mut("clips").and_then(Value::as_object_mut) {
                    clips.insert(cid.clone(), clip);
                }
                if args.get("addBeatMarkers").and_then(Value::as_bool) == Some(true)
                    && let Some(bpm_val) = bpm
                    && bpm_val >= 50.0
                    && let Some(markers) = project.get_mut("markers").and_then(Value::as_array_mut)
                {
                    let step_us = ((60.0 / bpm_val) * US_PER_SEC).round() as i64;
                    let mut bt = start_us;
                    let mut bi = 0;
                    while bt < start_us + dur_us && bi < 64 {
                        markers.push(json!({
                            "id": format!("beat_{}_{}", bi, bt),
                            "timeUs": bt,
                            "label": format!("Beat {}", bi + 1),
                            "color": "#22d3ee",
                            "kind": "beat"
                        }));
                        bt += step_us;
                        bi += 1;
                    }
                }
                let saved = self
                    .db
                    .apply_project_snapshot(pid, &format!("MCP Audio: {label}"), project)
                    .map_err(|e| e.to_string())?;
                self.emit_project_mutated(pid, &saved, "MCP Add Audio", client);
                Ok(json!({
                    "ok": true,
                    "runtime": "rust",
                    "assetId": aid,
                    "clipId": cid,
                    "bpm": bpm,
                    "durationSec": (dur_us as f64 / US_PER_SEC * 100.0).round() / 100.0
                }))
            }
            "tcapcut_apply_lut" | "tcapcut_add_effect"
                if args.get("clipId").is_none_or(Value::is_null) =>
            {
                // The studio owns track-level effect clips and multi-clip LUT edits.
                self.proxy_to_node_bridge(name, args, client).await
            }
            "tcapcut_apply_lut" => {
                let pid = req_str(args, "projectId")?;
                let cid = req_str(args, "clipId")?;
                let lut_id = req_str(args, "lutId")?;
                let intensity = args
                    .get("intensity")
                    .and_then(Value::as_f64)
                    .unwrap_or(0.85)
                    .clamp(0.0, 1.0);
                let mut project = self.require_project(pid)?;
                let lut_name = self
                    .catalogs
                    .catalogs
                    .get("luts")
                    .and_then(|arr| {
                        arr.iter()
                            .find(|l| l.get("id").and_then(Value::as_str) == Some(lut_id))
                    })
                    .and_then(|l| {
                        l.get("title")
                            .or_else(|| l.get("name"))
                            .and_then(Value::as_str)
                    })
                    .unwrap_or(lut_id)
                    .to_string();
                let clip = project
                    .get_mut("clips")
                    .and_then(Value::as_object_mut)
                    .and_then(|m| m.get_mut(cid))
                    .ok_or_else(|| format!("Clip \"{cid}\" not found."))?;
                if let Some(cg) = clip.get_mut("colorGrade").and_then(Value::as_object_mut) {
                    cg.insert("lutId".to_string(), json!(lut_id));
                    cg.insert("lutName".to_string(), json!(lut_name));
                    cg.insert("lutIntensity".to_string(), json!(intensity));
                }
                let saved = self
                    .db
                    .apply_project_snapshot(pid, &format!("MCP LUT: {lut_name}"), project)
                    .map_err(|e| e.to_string())?;
                self.emit_project_mutated(pid, &saved, "MCP Apply LUT", client);
                Ok(
                    json!({ "ok": true, "runtime": "rust", "clipId": cid, "lutId": lut_id, "lutName": lut_name, "intensity": intensity }),
                )
            }
            "tcapcut_add_effect" => {
                let pid = req_str(args, "projectId")?;
                let cid = req_str(args, "clipId")?;
                let fx_id = effect_shader(args)?;
                let intensity = args
                    .get("intensity")
                    .and_then(Value::as_f64)
                    .unwrap_or(0.75)
                    .clamp(0.0, 1.0);
                let speed = args
                    .get("speed")
                    .and_then(Value::as_f64)
                    .unwrap_or(1.0)
                    .clamp(0.1, 3.0);
                let mut project = self.require_project(pid)?;
                let fx_name = self
                    .catalogs
                    .catalogs
                    .get("vfx")
                    .and_then(|a| {
                        a.iter()
                            .find(|x| x.get("id").and_then(Value::as_str) == Some(fx_id))
                    })
                    .or_else(|| {
                        self.catalogs.catalogs.get("body_fx").and_then(|a| {
                            a.iter()
                                .find(|x| x.get("id").and_then(Value::as_str) == Some(fx_id))
                        })
                    })
                    .and_then(|x| {
                        x.get("name")
                            .or_else(|| x.get("title"))
                            .and_then(Value::as_str)
                    })
                    .unwrap_or(fx_id)
                    .to_string();
                let inst_id = format!(
                    "fx_{}_{}",
                    now_ms(),
                    &Uuid::new_v4().simple().to_string()[..4]
                );
                let clip = project
                    .get_mut("clips")
                    .and_then(Value::as_object_mut)
                    .and_then(|m| m.get_mut(cid))
                    .ok_or_else(|| format!("Clip \"{cid}\" not found."))?;
                if let Some(arr) = clip.get_mut("effects").and_then(Value::as_array_mut) {
                    arr.push(json!({
                        "id": inst_id,
                        "name": fx_name,
                        "shaderId": fx_id,
                        "intensity": intensity,
                        "speed": speed,
                        "scale": args.get("scale").and_then(Value::as_f64).unwrap_or(1.0),
                        "enabled": true,
                        "scope": "clip"
                    }));
                }
                let saved = self
                    .db
                    .apply_project_snapshot(pid, &format!("MCP Effect: {fx_name}"), project)
                    .map_err(|e| e.to_string())?;
                self.emit_project_mutated(pid, &saved, "MCP Add Effect", client);
                Ok(
                    json!({ "ok": true, "runtime": "rust", "clipId": cid, "effectInstanceId": inst_id, "shaderId": fx_id }),
                )
            }
            "tcapcut_add_transition" => {
                let pid = req_str(args, "projectId")?;
                let cid = req_str(args, "clipId")?;
                let tr_type = args
                    .get("transitionId")
                    .or_else(|| args.get("type"))
                    .and_then(Value::as_str)
                    .ok_or_else(|| "transitionId or type is required.".to_string())?;
                let dur_us = secs_to_us(
                    args.get("durationSec")
                        .and_then(Value::as_f64)
                        .unwrap_or(0.4),
                );
                let mut project = self.require_project(pid)?;
                let clip = project
                    .get_mut("clips")
                    .and_then(Value::as_object_mut)
                    .and_then(|m| m.get_mut(cid))
                    .ok_or_else(|| format!("Clip \"{cid}\" not found."))?;
                if let Some(o) = clip.as_object_mut() {
                    o.insert(
                        "transitionIn".to_string(),
                        json!({
                            "id": format!("tr_{}", now_ms()),
                            "name": tr_type,
                            "type": tr_type,
                            "durationUs": dur_us,
                            "easing": "easeInOut"
                        }),
                    );
                }
                let saved = self
                    .db
                    .apply_project_snapshot(pid, &format!("MCP Transition: {tr_type}"), project)
                    .map_err(|e| e.to_string())?;
                self.emit_project_mutated(pid, &saved, "MCP Add Transition", client);
                Ok(
                    json!({ "ok": true, "runtime": "rust", "clipId": cid, "transitionType": tr_type, "durationUs": dur_us }),
                )
            }
            "tcapcut_add_keyframe" => {
                let pid = req_str(args, "projectId")?;
                let cid = req_str(args, "clipId")?;
                let prop = req_str(args, "property")?;
                let time_us = keyframe_time_us(args)?;
                let val = args
                    .get("value")
                    .and_then(Value::as_f64)
                    .ok_or_else(|| "value is required.".to_string())?;
                let easing = args
                    .get("easing")
                    .cloned()
                    .unwrap_or_else(|| json!([0.42, 0.0, 0.58, 1.0]));
                let mut project = self.require_project(pid)?;
                let kid = format!(
                    "kf_{}_{}",
                    now_ms(),
                    &Uuid::new_v4().simple().to_string()[..4]
                );
                let clip = project
                    .get_mut("clips")
                    .and_then(Value::as_object_mut)
                    .and_then(|m| m.get_mut(cid))
                    .ok_or_else(|| format!("Clip \"{cid}\" not found."))?;
                if let Some(kfs) = clip.get_mut("keyframes").and_then(Value::as_object_mut) {
                    let list = kfs.entry(prop.to_string()).or_insert_with(|| json!([]));
                    if let Some(arr) = list.as_array_mut() {
                        arr.retain(|k| {
                            k["timeUs"].as_i64().is_none_or(|t| t.abs_diff(time_us) > 15_000)
                        });
                        arr.push(
                            json!({ "id": kid, "timeUs": time_us, "value": val, "easing": easing }),
                        );
                        arr.sort_by_key(|k| k.get("timeUs").and_then(Value::as_i64).unwrap_or(0));
                    }
                }
                let saved = self
                    .db
                    .apply_project_snapshot(pid, &format!("MCP Keyframe: {prop}"), project)
                    .map_err(|e| e.to_string())?;
                self.emit_project_mutated(pid, &saved, "MCP Add Keyframe", client);
                Ok(
                    json!({ "ok": true, "runtime": "rust", "clipId": cid, "keyframeId": kid, "property": prop, "timeUs": time_us, "value": val }),
                )
            }
            "tcapcut_audit_timeline"
                if args.get("autoFix").and_then(Value::as_bool) != Some(true) =>
            {
                let pid = req_str(args, "projectId")?;
                let project = self.require_project(pid)?;
                Ok(audit_timeline_native(&project))
            }
            "tcapcut_render_project"
                if resolve_vision_binary().is_some()
                    && (args.get("mode").and_then(Value::as_str) == Some("native-metal")
                        || (args.get("mode").and_then(Value::as_str).unwrap_or("auto")
                            == "auto"
                            && args
                                .get("projectId")
                                .and_then(Value::as_str)
                                .and_then(|pid| self.db.get_project(pid).ok().flatten())
                                .is_some_and(|p| project_can_render_native_metal(&p)))) =>
            {
                let pid = req_str(args, "projectId")?;
                let project = self.require_project(pid)?;
                let codec = args
                    .get("codec")
                    .and_then(Value::as_str)
                    .unwrap_or("h264")
                    .to_string();
                let ext = match codec.as_str() {
                    "h264" | "hevc" => "mp4",
                    "prores" => "mov",
                    _ => return Err(format!("Unsupported video codec: {codec}")),
                };
                let out_path = args
                    .get("outputPath")
                    .and_then(Value::as_str)
                    .map(str::trim)
                    .filter(|s| !s.is_empty())
                    .map(PathBuf::from)
                    .unwrap_or_else(|| {
                        self.data_dir
                            .join("exports")
                            .join(format!("{pid}_metal_{}.{ext}", now_ms()))
                    });
                let width = args.get("width").and_then(Value::as_u64).map(|v| v as u32);
                let height = args.get("height").and_then(Value::as_u64).map(|v| v as u32);
                let fps = args.get("fps").and_then(Value::as_f64);
                let burn_subtitles = args
                    .get("burnSubtitles")
                    .and_then(Value::as_bool)
                    .unwrap_or(true);
                let loudnorm = args
                    .get("loudnorm")
                    .and_then(Value::as_bool)
                    .unwrap_or(true);
                let presets_dir = self.presets_assets_dir.clone();
                let luts_dir = self.data_dir.join("luts");
                let temp_dir = self.data_dir.join("tmp");

                if args.get("async").and_then(Value::as_bool) == Some(true) {
                    let snap = self
                        .jobs
                        .spawn_job(name, client, async move {
                            render_project_native_metal(
                                &project,
                                &out_path,
                                &codec,
                                12_000,
                                width,
                                height,
                                fps,
                                burn_subtitles,
                                loudnorm,
                                &presets_dir,
                                &luts_dir,
                                &temp_dir,
                            )
                            .await
                        })
                        .await;
                    return Ok(json!({
                        "ok": true,
                        "async": true,
                        "runtime": "rust-native-metal",
                        "jobId": snap.job_id,
                        "status": snap.status,
                        "pollTool": "tcapcut_get_job_status",
                        "job": snap
                    }));
                }

                render_project_native_metal(
                    &project,
                    &out_path,
                    &codec,
                    12_000,
                    width,
                    height,
                    fps,
                    burn_subtitles,
                    loudnorm,
                    &presets_dir,
                    &luts_dir,
                    &temp_dir,
                )
                .await
            }
            _ => {
                if args.get("async").and_then(Value::as_bool) == Some(true) {
                    let engine = Arc::clone(self);
                    let tool = name.to_string();
                    let mut sync_args = args.clone();
                    if let Some(obj) = sync_args.as_object_mut() {
                        obj.insert("async".to_string(), json!(false));
                    }
                    let cli = client.to_string();
                    let snap = self
                        .jobs
                        .spawn_job(name, client, async move {
                            engine.proxy_to_node_bridge(&tool, &sync_args, &cli).await
                        })
                        .await;
                    return Ok(json!({
                        "ok": true,
                        "async": true,
                        "jobId": snap.job_id,
                        "status": snap.status,
                        "pollTool": "tcapcut_get_job_status",
                        "job": snap
                    }));
                }
                self.proxy_to_node_bridge(name, args, client).await
            }
        }
    }

    async fn proxy_to_node_bridge(
        &self,
        tool_name: &str,
        args: &Value,
        client: &str,
    ) -> Result<Value, String> {
        self.bridge.call_tool(tool_name, args, client).await
    }

    fn require_project(&self, pid: &str) -> Result<Value, String> {
        self.db
            .get_project(pid)
            .map_err(|e| e.to_string())?
            .ok_or_else(|| {
                format!("Project \"{pid}\" not found. Call tcapcut_list_projects first.")
            })
    }
}

fn req_str<'a>(args: &'a Value, key: &str) -> Result<&'a str, String> {
    args.get(key)
        .and_then(Value::as_str)
        .map(str::trim)
        .filter(|s| !s.is_empty())
        .ok_or_else(|| format!("Missing required string parameter: {key}"))
}

fn effect_shader(args: &Value) -> Result<&str, String> {
    req_str(args, "shaderId").or_else(|err| req_str(args, "effectId").map_err(|_| err))
}

fn keyframe_time_us(args: &Value) -> Result<i64, String> {
    args.get("localTimeSec")
        .or_else(|| args.get("timeSec"))
        .and_then(Value::as_f64)
        .map(secs_to_us)
        .ok_or_else(|| "localTimeSec is required.".to_string())
}

#[test]
fn advertised_and_legacy_edit_arguments() -> Result<(), String> {
    assert_eq!(effect_shader(&json!({"shaderId":"vhs"}))?, "vhs");
    assert_eq!(effect_shader(&json!({"effectId":"blur"}))?, "blur");
    assert!(effect_shader(&json!({})).is_err());
    assert_eq!(
        keyframe_time_us(&json!({"localTimeSec":0.25,"timeSec":1}))?,
        250_000
    );
    assert_eq!(keyframe_time_us(&json!({"timeSec":0.5}))?, 500_000);
    assert!(keyframe_time_us(&json!({})).is_err());
    Ok(())
}

fn secs_to_us(sec: f64) -> i64 {
    (sec.max(0.0) * US_PER_SEC).round() as i64
}

fn find_track_id(project: &Value, track_type: &str) -> Option<String> {
    project
        .get("tracks")?
        .as_array()?
        .iter()
        .find(|t| t.get("type").and_then(Value::as_str) == Some(track_type))
        .and_then(|t| t.get("id"))
        .and_then(Value::as_str)
        .map(ToString::to_string)
}

fn track_end_us(project: &Value, track_id: &str) -> i64 {
    project
        .get("clips")
        .and_then(Value::as_object)
        .map(|m| {
            m.values()
                .filter(|c| c.get("trackId").and_then(Value::as_str) == Some(track_id))
                .map(|c| {
                    c.get("timelineStartUs")
                        .and_then(Value::as_i64)
                        .unwrap_or(0)
                        + c.get("durationUs").and_then(Value::as_i64).unwrap_or(0)
                })
                .max()
                .unwrap_or(0)
        })
        .unwrap_or(0)
}

fn audit_timeline_native(project: &Value) -> Value {
    let clips: Vec<&Value> = project
        .get("clips")
        .and_then(Value::as_object)
        .map(|m| m.values().collect())
        .unwrap_or_default();
    let total_us = clips
        .iter()
        .map(|c| {
            c.get("timelineStartUs")
                .and_then(Value::as_i64)
                .unwrap_or(0)
                + c.get("durationUs").and_then(Value::as_i64).unwrap_or(0)
        })
        .max()
        .unwrap_or(0);
    let has_hook_3s = clips.iter().any(|c| {
        c.get("kind").and_then(Value::as_str) == Some("text")
            && c.get("timelineStartUs")
                .and_then(Value::as_i64)
                .unwrap_or(i64::MAX)
                < 3_000_000
    });
    let has_music = clips
        .iter()
        .any(|c| c.get("kind").and_then(Value::as_str) == Some("audio"));
    let video_clips: Vec<&Value> = clips
        .iter()
        .copied()
        .filter(|c| {
            let k = c.get("kind").and_then(Value::as_str).unwrap_or("");
            k == "video" || k == "image"
        })
        .collect();
    let avg_shot_sec = if video_clips.is_empty() {
        0.0
    } else {
        let sum_us: i64 = video_clips
            .iter()
            .map(|c| c.get("durationUs").and_then(Value::as_i64).unwrap_or(0))
            .sum();
        ((sum_us as f64 / video_clips.len() as f64) / US_PER_SEC * 100.0).round() / 100.0
    };
    let mut score: i32 = 100;
    let mut issues: Vec<Value> = Vec::new();
    if !has_hook_3s {
        score -= 22;
        issues.push(json!({ "severity": "high", "code": "missing_hook_3s", "message": "Chưa có tiêu đề / hook chữ trong 3 giây đầu." }));
    }
    if !has_music {
        score -= 12;
        issues.push(json!({ "severity": "medium", "code": "missing_music", "message": "Chưa có nhạc nền hoặc SFX giữ nhịp." }));
    }
    if avg_shot_sec > 6.5 {
        score -= 15;
        issues.push(json!({ "severity": "medium", "code": "slow_pacing", "message": format!("Nhịp cắt hơi dài ({avg_shot_sec:.1}s/shot), nên cắt gọn < 4.5s.") }));
    }
    let clamped = score.clamp(0, 100);
    let grade = match clamped {
        90..=100 => "S",
        80..=89 => "A",
        65..=79 => "B",
        50..=64 => "C",
        _ => "D",
    };
    json!({
        "ok": true,
        "runtime": "rust",
        "autoFixed": false,
        "report": {
            "score": clamped,
            "grade": grade,
            "issues": issues,
            "metrics": {
                "durationSec": (total_us as f64 / US_PER_SEC * 100.0).round() / 100.0,
                "clipCount": clips.len(),
                "avgShotLengthSec": avg_shot_sec,
                "hasHookInFirst3s": has_hook_3s,
                "hasMusicBed": has_music
            }
        }
    })
}

#[allow(clippy::too_many_arguments)]
fn build_base_clip(
    id: &str,
    track_id: &str,
    kind: &str,
    name: &str,
    start_us: i64,
    dur_us: i64,
    x: f64,
    y: f64,
    scale: f64,
    extra: Option<(&str, Value)>,
) -> Value {
    let mut obj = Map::new();
    obj.insert("id".to_string(), json!(id));
    obj.insert("trackId".to_string(), json!(track_id));
    obj.insert("assetId".to_string(), Value::Null);
    obj.insert("kind".to_string(), json!(kind));
    obj.insert(
        "name".to_string(),
        json!(name.chars().take(48).collect::<String>()),
    );
    obj.insert("timelineStartUs".to_string(), json!(start_us));
    obj.insert("durationUs".to_string(), json!(dur_us));
    obj.insert("sourceStartUs".to_string(), json!(0));
    obj.insert("sourceDurationUs".to_string(), json!(dur_us));
    obj.insert("locked".to_string(), json!(false));
    obj.insert("disabled".to_string(), json!(false));
    obj.insert(
        "transform".to_string(),
        json!({ "x": x, "y": y, "scaleX": scale, "scaleY": scale, "rotation": 0, "opacity": 1, "blendMode": "normal" }),
    );
    obj.insert(
        "colorGrade".to_string(),
        json!({ "brightness": 0, "contrast": 0, "saturation": 0 }),
    );
    obj.insert("chromaKey".to_string(), json!({ "enabled": false }));
    obj.insert("mask".to_string(), json!({ "type": "none" }));
    obj.insert("speed".to_string(), json!({ "rate": 1, "reverse": false }));
    obj.insert("audio".to_string(), json!({ "volume": 1, "muted": false }));
    obj.insert("keyframes".to_string(), json!({}));
    obj.insert("effects".to_string(), json!([]));
    obj.insert("aiMattingEnabled".to_string(), json!(false));
    obj.insert("autoReframeEnabled".to_string(), json!(false));
    if let Some((k, v)) = extra {
        obj.insert(k.to_string(), v);
    }
    Value::Object(obj)
}

fn summarize_project(project: &Value) -> Value {
    let clips_map = project.get("clips").and_then(Value::as_object);
    let mut max_end_us: i64 = 0;
    let mut clips_brief = Vec::new();
    if let Some(m) = clips_map {
        for c in m.values() {
            let st = c
                .get("timelineStartUs")
                .and_then(Value::as_i64)
                .unwrap_or(0);
            let dur = c.get("durationUs").and_then(Value::as_i64).unwrap_or(0);
            max_end_us = max_end_us.max(st + dur);
            clips_brief.push(json!({
                "id": c.get("id"),
                "kind": c.get("kind"),
                "name": c.get("name"),
                "trackId": c.get("trackId"),
                "startSec": (st as f64 / US_PER_SEC * 100.0).round() / 100.0,
                "durationSec": (dur as f64 / US_PER_SEC * 100.0).round() / 100.0,
                "text": c.get("text").and_then(|t| t.get("text")),
            }));
        }
    }
    clips_brief.sort_by(|a, b| {
        let sa = a.get("startSec").and_then(Value::as_f64).unwrap_or(0.0);
        let sb = b.get("startSec").and_then(Value::as_f64).unwrap_or(0.0);
        sa.total_cmp(&sb)
    });
    let asset_count = project
        .get("assets")
        .and_then(Value::as_object)
        .map_or(0, Map::len);
    let marker_count = project
        .get("markers")
        .and_then(Value::as_array)
        .map_or(0, Vec::len);
    json!({
        "projectId": project.get("id"),
        "name": project.get("name"),
        "settings": project.get("settings"),
        "durationSec": (max_end_us as f64 / US_PER_SEC * 100.0).round() / 100.0,
        "clipCount": clips_brief.len(),
        "assetCount": asset_count,
        "markerCount": marker_count,
        "clips": clips_brief
    })
}

fn format_srt_ts(us: i64, sep: char) -> String {
    let total_ms = (us.max(0) / 1000) as u64;
    let ms = total_ms % 1000;
    let total_s = total_ms / 1000;
    let s = total_s % 60;
    let m = (total_s / 60) % 60;
    let h = total_s / 3600;
    format!("{h:02}:{m:02}:{s:02}{sep}{ms:03}")
}

fn format_ass_ts(us: i64) -> String {
    let total_cs = (us.max(0) / 10_000) as u64;
    let cs = total_cs % 100;
    let total_s = total_cs / 100;
    let s = total_s % 60;
    let m = (total_s / 60) % 60;
    let h = total_s / 3600;
    format!("{h}:{m:02}:{s:02}.{cs:02}")
}

fn export_subtitles_text(project: &Value, format: &str) -> String {
    let mut rows: Vec<(i64, i64, String)> = project
        .get("clips")
        .and_then(Value::as_object)
        .map(|m| {
            m.values()
                .filter(|c| c.get("kind").and_then(Value::as_str) == Some("text"))
                .filter_map(|c| {
                    let txt = c
                        .get("text")
                        .and_then(|t| t.get("text"))
                        .and_then(Value::as_str)?
                        .trim();
                    if txt.is_empty() {
                        return None;
                    }
                    let st = c
                        .get("timelineStartUs")
                        .and_then(Value::as_i64)
                        .unwrap_or(0);
                    let dur = c
                        .get("durationUs")
                        .and_then(Value::as_i64)
                        .unwrap_or(2_000_000);
                    Some((st, st + dur, txt.to_string()))
                })
                .collect()
        })
        .unwrap_or_default();
    rows.sort_by_key(|r| r.0);

    match format {
        "vtt" => {
            let mut out = String::from("WEBVTT\n\n");
            for (st, en, txt) in rows {
                out.push_str(&format!(
                    "{} --> {}\n{}\n\n",
                    format_srt_ts(st, '.'),
                    format_srt_ts(en, '.'),
                    txt
                ));
            }
            out
        }
        "ass" => {
            let mut out = String::from(
                "[Script Info]\nScriptType: v4.00+\nPlayResX: 1080\nPlayResY: 1920\n\n[V4+ Styles]\nFormat: Name, Fontname, Fontsize, PrimaryColour, SecondaryColour, OutlineColour, BackColour, Bold, Italic, Underline, StrikeOut, ScaleX, ScaleY, Spacing, Angle, BorderStyle, Outline, Shadow, Alignment, MarginL, MarginR, MarginV, Encoding\nStyle: Default,Arial,58,&H00FFFFFF,&H0000FFFF,&H00000000,&H64000000,1,0,0,0,100,100,0,0,1,3,1,2,40,40,120,1\n\n[Events]\nFormat: Layer, Start, End, Style, Name, MarginL, MarginR, MarginV, Effect, Text\n",
            );
            for (st, en, txt) in rows {
                let clean = txt.replace('\n', "\\N");
                out.push_str(&format!(
                    "Dialogue: 0,{},{},Default,,0,0,0,,{}\n",
                    format_ass_ts(st),
                    format_ass_ts(en),
                    clean
                ));
            }
            out
        }
        _ => {
            let mut out = String::new();
            for (idx, (st, en, txt)) in rows.into_iter().enumerate() {
                out.push_str(&format!(
                    "{}\n{} --> {}\n{}\n\n",
                    idx + 1,
                    format_srt_ts(st, ','),
                    format_srt_ts(en, ','),
                    txt
                ));
            }
            out
        }
    }
}

pub fn build_tool_index(tools: &[Value]) -> HashMap<String, Value> {
    let mut map = HashMap::with_capacity(tools.len());
    for t in tools {
        if let Some(name) = t.get("name").and_then(Value::as_str) {
            map.insert(name.to_string(), t.clone());
        }
    }
    map
}

fn format_mcp_tool_reply(mut result: Value) -> Value {
    if let Some(s) = result.as_str() {
        return json!({ "content": [{ "type": "text", "text": s }] });
    }
    let mut image_b64: Option<String> = None;
    let mut image_mime = "image/png".to_string();
    if let Some(obj) = result.as_object_mut() {
        if let Some(b64) = obj.remove("__mcpImagePngBase64").and_then(|v| v.as_str().map(ToString::to_string)) {
            image_b64 = Some(b64);
        }
        if let Some(m) = obj.remove("__mcpImageMime").and_then(|v| v.as_str().map(ToString::to_string)) {
            image_mime = m;
        }
    }
    let text = serde_json::to_string_pretty(&result).unwrap_or_else(|_| "{}".to_string());
    let mut content = Vec::new();
    if let Some(b64) = image_b64 {
        content.push(json!({
            "type": "image",
            "data": b64,
            "mimeType": image_mime,
        }));
    }
    content.push(json!({ "type": "text", "text": text }));
    let mut reply = json!({ "content": content });
    if result.is_object()
        && let Some(obj) = reply.as_object_mut()
    {
        obj.insert("structuredContent".to_string(), result);
    }
    reply
}
