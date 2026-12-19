// language: Rust, file: native/tcapcut-engine-rs/src/server.rs, runtime: Tokio/macOS arm64, target: T-CapCut Rust Engine
use std::collections::{HashMap, VecDeque};
use std::convert::Infallible;
use std::sync::Arc;
use std::time::Duration;

use axum::extract::{Path as AxumPath, Query, State};
use axum::http::{HeaderMap, HeaderValue, Method, StatusCode, header};
use axum::response::sse::{Event, KeepAlive, Sse};
use axum::response::{IntoResponse, Response};
use axum::routing::{any, get, post};
use axum::{Json, Router};
use futures_util::stream::Stream;
use serde::Deserialize;
use serde_json::{Value, json};
use tokio::sync::{RwLock, broadcast};
use tokio_stream::StreamExt;
use tokio_stream::wrappers::BroadcastStream;
use uuid::Uuid;

use crate::bridge::NodeWorkerBridge;
use crate::catalogs::CatalogRegistry;
use crate::config::{ENGINE_VERSION, EngineConfig, SERVER_NAME};
use crate::db::ProjectDatabase;
use crate::mcp::{
    McpEngine, McpJsonRpcRequest, StudioBroadcastEvent, build_tool_index, resolve_legacy_alias,
};
use crate::security::{
    MusePermissionTier, MuseRemoteStore, classify_tool_tier, has_remote_proxy_headers,
    is_allowed_loopback_origin, is_allowed_remote_host, is_allowed_remote_origin,
    is_allowed_tailscale_host, is_loopback_management_request,
};

const MAX_SESSIONS: usize = 256;

#[derive(Clone)]
pub struct AppState {
    pub config: EngineConfig,
    pub port: u16,
    pub db: Arc<ProjectDatabase>,
    pub catalogs: Arc<CatalogRegistry>,
    pub tool_index: Arc<HashMap<String, Value>>,
    pub muse_store: Arc<MuseRemoteStore>,
    pub mcp: Arc<McpEngine>,
    pub events_tx: broadcast::Sender<StudioBroadcastEvent>,
    pub muse_sessions: Arc<RwLock<VecDeque<String>>>,
}

impl AppState {
    pub fn build(config: EngineConfig, port: u16) -> anyhow::Result<Self> {
        let catalogs = Arc::new(CatalogRegistry::load(&config.presets_assets_dir));
        let db = Arc::new(ProjectDatabase::open(
            &config.db_path(),
            &catalogs.default_brand_kits,
        )?);
        let muse_store = Arc::new(MuseRemoteStore::load(config.security_dir.clone()));
        let (events_tx, _) = broadcast::channel::<StudioBroadcastEvent>(128);
        let bridge = Arc::new(NodeWorkerBridge::new(
            config.node_bridge_url.clone(),
            port,
            config.data_dir.clone(),
            config.presets_assets_dir.clone(),
            config.studio_dist_dir.clone(),
        ));
        let mcp = Arc::new(McpEngine::new(
            Arc::clone(&db),
            Arc::clone(&catalogs),
            bridge,
            config.data_dir.clone(),
            config.presets_assets_dir.clone(),
            events_tx.clone(),
        ));
        let tool_index = Arc::new(build_tool_index(&catalogs.mcp_tools));

        Ok(Self {
            config,
            port,
            db,
            catalogs,
            tool_index,
            muse_store,
            mcp,
            events_tx,
            muse_sessions: Arc::new(RwLock::new(VecDeque::with_capacity(MAX_SESSIONS))),
        })
    }

    async fn register_session(&self) -> String {
        let sid = Uuid::new_v4().to_string();
        let mut guard = self.muse_sessions.write().await;
        guard.push_back(sid.clone());
        while guard.len() > MAX_SESSIONS {
            let _ = guard.pop_front();
        }
        sid
    }

    async fn remove_session(&self, sid: &str) {
        let mut guard = self.muse_sessions.write().await;
        if let Some(pos) = guard.iter().position(|s| s == sid) {
            let _ = guard.remove(pos);
        }
    }
}

pub fn build_router(state: AppState) -> Router {
    Router::new()
        .route("/api/health", get(handle_health))
        .route("/api/events", get(handle_sse_events))
        .route("/v1/muse-mcp/status", get(handle_muse_status))
        .route("/v1/muse-mcp/config", post(handle_muse_config))
        .route("/v1/muse-mcp/rotate-token", post(handle_muse_rotate_token))
        .route("/muse/mcp", any(handle_strict_muse_mcp))
        .route("/muse/mcp/", any(handle_strict_muse_mcp))
        .route("/mcp", any(handle_local_or_tailscale_mcp))
        .route("/mcp/", any(handle_local_or_tailscale_mcp))
        .route("/mcp/info", get(handle_mcp_info))
        .route(
            "/api/projects",
            get(handle_list_projects).post(handle_create_project),
        )
        .route(
            "/api/projects/{id}",
            get(handle_get_project).delete(handle_delete_project),
        )
        .with_state(state)
}

fn header_str<'a>(headers: &'a HeaderMap, name: &str) -> Option<&'a str> {
    headers.get(name).and_then(|v| v.to_str().ok())
}

fn apply_muse_headers(headers: &mut HeaderMap, origin: Option<&str>, extra: &[(&str, &str)]) {
    headers.insert(header::CACHE_CONTROL, HeaderValue::from_static("no-store"));
    headers.insert(
        header::X_CONTENT_TYPE_OPTIONS,
        HeaderValue::from_static("nosniff"),
    );
    if let Some(orig) = origin
        && is_allowed_remote_origin(Some(orig))
        && let Ok(val) = HeaderValue::from_str(orig)
    {
        headers.insert(header::ACCESS_CONTROL_ALLOW_ORIGIN, val);
        headers.insert(header::VARY, HeaderValue::from_static("Origin"));
        headers.insert(
            header::ACCESS_CONTROL_ALLOW_HEADERS,
            HeaderValue::from_static("Content-Type, Authorization, Mcp-Session-Id, X-MCP-Client"),
        );
        headers.insert(
            header::ACCESS_CONTROL_ALLOW_METHODS,
            HeaderValue::from_static("POST, DELETE, OPTIONS"),
        );
        headers.insert(
            header::ACCESS_CONTROL_EXPOSE_HEADERS,
            HeaderValue::from_static("Mcp-Session-Id"),
        );
    }
    for (k, v) in extra {
        if let (Ok(hn), Ok(hv)) = (
            header::HeaderName::from_bytes(k.as_bytes()),
            HeaderValue::from_str(v),
        ) {
            headers.insert(hn, hv);
        }
    }
}

fn json_muse_response(
    status: StatusCode,
    body: Value,
    origin: Option<&str>,
    extra: &[(&str, &str)],
) -> Response {
    let mut resp = (status, Json(body)).into_response();
    apply_muse_headers(resp.headers_mut(), origin, extra);
    resp
}

async fn handle_health(State(state): State<AppState>) -> impl IntoResponse {
    Json(json!({
        "ok": true,
        "runtime": "rust",
        "version": ENGINE_VERSION,
        "port": state.port,
        "mcpUrl": format!("http://127.0.0.1:{}/mcp", state.port),
        "museMcpUrl": format!("http://127.0.0.1:{}/muse/mcp", state.port),
        "toolCount": state.catalogs.mcp_tools.len(),
        "catalogSummary": state.catalogs.summary(),
        "studioDistAvailable": state.config.studio_dist_dir.is_some(),
        "sessionAuthConfigured": state.config.session_token.is_some(),
        "nodeBridgeUrl": state.config.node_bridge_url,
        "nodeBridge": state.mcp.bridge.status_sync(),
    }))
}

async fn handle_sse_events(
    State(state): State<AppState>,
) -> Sse<impl Stream<Item = Result<Event, Infallible>>> {
    let rx = state.events_tx.subscribe();
    let port = state.port;
    let initial = tokio_stream::once(Ok(Event::default().event("connected").data(
        json!({
            "ok": true,
            "runtime": "rust",
            "port": port,
            "mcpUrl": format!("http://127.0.0.1:{port}/mcp")
        })
        .to_string(),
    )));
    let updates = BroadcastStream::new(rx).filter_map(|msg| match msg {
        Ok(ev) => Some(Ok(Event::default()
            .event(ev.event)
            .data(ev.data.to_string()))),
        Err(_) => None,
    });
    Sse::new(initial.chain(updates)).keep_alive(KeepAlive::new().interval(Duration::from_secs(20)))
}

#[derive(Deserialize)]
struct RevealQuery {
    reveal: Option<String>,
}

async fn handle_muse_status(
    State(state): State<AppState>,
    headers: HeaderMap,
    Query(q): Query<RevealQuery>,
) -> Response {
    if !is_loopback_management_request(&headers) {
        return json_muse_response(
            StatusCode::FORBIDDEN,
            json!({ "error": "Forbidden: /v1/muse-mcp/* is strictly loopback-only" }),
            None,
            &[],
        );
    }
    let reveal = matches!(q.reveal.as_deref(), Some("1" | "true"));
    let snap = state
        .muse_store
        .status_snapshot(state.port, &state.catalogs.mcp_tools, reveal);
    let body = serde_json::to_value(snap).unwrap_or_else(|_| json!({ "error": "serialize" }));
    json_muse_response(StatusCode::OK, body, header_str(&headers, "origin"), &[])
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
struct MuseConfigPatch {
    enabled: Option<bool>,
    remote_enabled: Option<bool>,
    permission: Option<String>,
}

async fn handle_muse_config(
    State(state): State<AppState>,
    headers: HeaderMap,
    body: axum::body::Bytes,
) -> Response {
    if !is_loopback_management_request(&headers) {
        return json_muse_response(
            StatusCode::FORBIDDEN,
            json!({ "error": "Forbidden: /v1/muse-mcp/* is strictly loopback-only" }),
            None,
            &[],
        );
    }
    let Ok(patch) = serde_json::from_slice::<MuseConfigPatch>(&body) else {
        return json_muse_response(
            StatusCode::BAD_REQUEST,
            json!({ "error": "Invalid JSON body" }),
            header_str(&headers, "origin"),
            &[],
        );
    };
    let perm = match patch.permission {
        Some(ref raw) => match MusePermissionTier::parse_str(raw) {
            Some(tier) => Some(tier),
            None => {
                return json_muse_response(
                    StatusCode::BAD_REQUEST,
                    json!({ "error": "Invalid permission tier (expected read_only, safe_control, or full)" }),
                    header_str(&headers, "origin"),
                    &[],
                );
            }
        },
        None => None,
    };
    let enabled = patch.enabled.or(patch.remote_enabled);
    if let Err(err) = state.muse_store.update_config(enabled, perm) {
        return json_muse_response(
            StatusCode::INTERNAL_SERVER_ERROR,
            json!({ "error": err.to_string() }),
            header_str(&headers, "origin"),
            &[],
        );
    }
    let snap = state
        .muse_store
        .status_snapshot(state.port, &state.catalogs.mcp_tools, false);
    let out = serde_json::to_value(snap).unwrap_or_else(|_| json!({}));
    json_muse_response(StatusCode::OK, out, header_str(&headers, "origin"), &[])
}

async fn handle_muse_rotate_token(State(state): State<AppState>, headers: HeaderMap) -> Response {
    if !is_loopback_management_request(&headers) {
        return json_muse_response(
            StatusCode::FORBIDDEN,
            json!({ "error": "Forbidden: /v1/muse-mcp/* is strictly loopback-only" }),
            None,
            &[],
        );
    }
    if let Err(err) = state.muse_store.rotate_token() {
        return json_muse_response(
            StatusCode::INTERNAL_SERVER_ERROR,
            json!({ "error": err.to_string() }),
            header_str(&headers, "origin"),
            &[],
        );
    }
    let snap = state
        .muse_store
        .status_snapshot(state.port, &state.catalogs.mcp_tools, true);
    let out = serde_json::to_value(snap).unwrap_or_else(|_| json!({}));
    json_muse_response(StatusCode::OK, out, header_str(&headers, "origin"), &[])
}

async fn handle_mcp_info(State(state): State<AppState>, headers: HeaderMap) -> Response {
    let host = header_str(&headers, "host");
    if !is_allowed_remote_host(host)
        || is_allowed_tailscale_host(host)
        || has_remote_proxy_headers(&headers)
    {
        return json_muse_response(
            StatusCode::FORBIDDEN,
            json!({ "error": "Forbidden: /mcp/info is loopback-only" }),
            None,
            &[],
        );
    }
    json_muse_response(
        StatusCode::OK,
        json!({
            "name": SERVER_NAME,
            "version": ENGINE_VERSION,
            "runtime": "rust",
            "transport": "streamable-http",
            "endpoint": format!("http://127.0.0.1:{}/mcp", state.port),
            "museEndpoint": format!("http://127.0.0.1:{}/muse/mcp", state.port),
            "toolCount": state.catalogs.mcp_tools.len()
        }),
        header_str(&headers, "origin"),
        &[],
    )
}

async fn handle_local_or_tailscale_mcp(
    State(state): State<AppState>,
    method: Method,
    headers: HeaderMap,
    body: axum::body::Bytes,
) -> Response {
    let host = header_str(&headers, "host");
    let origin = header_str(&headers, "origin");

    if method == Method::OPTIONS {
        if !is_allowed_remote_host(host) || !is_allowed_remote_origin(origin) {
            return json_muse_response(
                StatusCode::FORBIDDEN,
                json!({ "error": "Forbidden: disallowed Host or Origin" }),
                None,
                &[],
            );
        }
        let mut resp = StatusCode::NO_CONTENT.into_response();
        apply_muse_headers(resp.headers_mut(), origin, &[]);
        return resp;
    }

    if !is_allowed_remote_host(host) {
        return json_muse_response(
            StatusCode::FORBIDDEN,
            json!({ "error": "Forbidden: disallowed Host header" }),
            origin,
            &[],
        );
    }

    if is_allowed_tailscale_host(host) || has_remote_proxy_headers(&headers) {
        return process_strict_muse_mcp(&state, method, &headers, &body).await;
    }

    if let Some(orig) = origin
        && !is_allowed_loopback_origin(Some(orig))
    {
        return json_muse_response(
            StatusCode::FORBIDDEN,
            json!({ "error": "Forbidden: non-local Origin rejected (DNS rebinding protection)" }),
            None,
            &[],
        );
    }

    match method {
        Method::GET => json_muse_response(
            StatusCode::METHOD_NOT_ALLOWED,
            json!({ "error": "Method Not Allowed: use POST for Streamable HTTP JSON-RPC or DELETE to close session" }),
            origin,
            &[("Allow", "POST, DELETE")],
        ),
        Method::DELETE => {
            if let Some(sid) = header_str(&headers, "mcp-session-id") {
                state.remove_session(sid).await;
            }
            let mut resp = StatusCode::NO_CONTENT.into_response();
            apply_muse_headers(resp.headers_mut(), origin, &[]);
            resp
        }
        Method::POST => {
            let client = header_str(&headers, "x-mcp-client")
                .or_else(|| header_str(&headers, "user-agent"))
                .unwrap_or("http-ai-client");
            dispatch_mcp_post(&state, &body, origin, client, None).await
        }
        _ => json_muse_response(
            StatusCode::METHOD_NOT_ALLOWED,
            json!({ "error": "Method Not Allowed" }),
            origin,
            &[("Allow", "POST, DELETE")],
        ),
    }
}

async fn handle_strict_muse_mcp(
    State(state): State<AppState>,
    method: Method,
    headers: HeaderMap,
    body: axum::body::Bytes,
) -> Response {
    process_strict_muse_mcp(&state, method, &headers, &body).await
}

async fn process_strict_muse_mcp(
    state: &AppState,
    method: Method,
    headers: &HeaderMap,
    body: &[u8],
) -> Response {
    let host = header_str(headers, "host");
    let origin = header_str(headers, "origin");

    if method == Method::OPTIONS {
        if !is_allowed_remote_host(host) || !is_allowed_remote_origin(origin) {
            return json_muse_response(
                StatusCode::FORBIDDEN,
                json!({ "error": "Forbidden: disallowed Host or Origin" }),
                None,
                &[],
            );
        }
        let mut resp = StatusCode::NO_CONTENT.into_response();
        apply_muse_headers(resp.headers_mut(), origin, &[]);
        return resp;
    }

    if !is_allowed_remote_host(host) {
        return json_muse_response(
            StatusCode::FORBIDDEN,
            json!({ "error": "Forbidden: disallowed Host header" }),
            origin,
            &[],
        );
    }
    if !is_allowed_remote_origin(origin) {
        return json_muse_response(
            StatusCode::FORBIDDEN,
            json!({ "error": "Forbidden: disallowed Origin header" }),
            None,
            &[],
        );
    }
    if !state
        .muse_store
        .verify_bearer(header_str(headers, "authorization"))
    {
        return json_muse_response(
            StatusCode::UNAUTHORIZED,
            json!({
                "jsonrpc": "2.0",
                "id": null,
                "error": { "code": -32001, "message": "Unauthorized: missing or invalid Bearer token" }
            }),
            origin,
            &[("WWW-Authenticate", "Bearer realm=\"t-capcut-muse-mcp\"")],
        );
    }

    let cfg = state.muse_store.config();
    if !cfg.enabled {
        return json_muse_response(
            StatusCode::FORBIDDEN,
            json!({
                "jsonrpc": "2.0",
                "id": null,
                "error": { "code": -32001, "message": "Muse Remote MCP is currently disabled" }
            }),
            origin,
            &[],
        );
    }

    match method {
        Method::GET => json_muse_response(
            StatusCode::METHOD_NOT_ALLOWED,
            json!({ "error": "Method Not Allowed: Streamable HTTP requires POST or DELETE" }),
            origin,
            &[("Allow", "POST, DELETE")],
        ),
        Method::DELETE => {
            if let Some(sid) = header_str(headers, "mcp-session-id") {
                state.remove_session(sid).await;
            }
            let mut resp = StatusCode::NO_CONTENT.into_response();
            apply_muse_headers(resp.headers_mut(), origin, &[]);
            resp
        }
        Method::POST => {
            let client = header_str(headers, "tailscale-user-login")
                .or_else(|| header_str(headers, "x-mcp-client"))
                .or_else(|| header_str(headers, "user-agent"))
                .unwrap_or("muse-remote");
            dispatch_mcp_post(state, body, origin, client, Some(cfg.permission)).await
        }
        _ => json_muse_response(
            StatusCode::METHOD_NOT_ALLOWED,
            json!({ "error": "Method Not Allowed" }),
            origin,
            &[("Allow", "POST, DELETE")],
        ),
    }
}

async fn dispatch_mcp_post(
    state: &AppState,
    body: &[u8],
    origin: Option<&str>,
    client: &str,
    enforced_tier: Option<MusePermissionTier>,
) -> Response {
    let parsed: Value = match serde_json::from_slice(body) {
        Ok(v) => v,
        Err(_) => {
            return json_muse_response(
                StatusCode::BAD_REQUEST,
                json!({
                    "jsonrpc": "2.0",
                    "id": null,
                    "error": { "code": -32700, "message": "Parse error: invalid JSON payload" }
                }),
                origin,
                &[],
            );
        }
    };

    let is_batch = parsed.is_array();
    let req_values: Vec<Value> = if let Some(arr) = parsed.as_array() {
        arr.clone()
    } else {
        vec![parsed]
    };

    let mut created_sid: Option<String> = None;
    let mut replies: Vec<(StatusCode, Value)> = Vec::new();

    for val in req_values {
        let Ok(rpc_req) = serde_json::from_value::<McpJsonRpcRequest>(val) else {
            replies.push((
                StatusCode::OK,
                json!({
                    "jsonrpc": "2.0",
                    "id": null,
                    "error": { "code": -32600, "message": "Invalid Request" }
                }),
            ));
            continue;
        };

        if rpc_req.id.is_none() && rpc_req.method.starts_with("notifications/") {
            let _ = state.mcp.handle_rpc(&rpc_req, client).await;
            continue;
        }

        let req_id = rpc_req.id.clone().unwrap_or(Value::Null);

        if rpc_req.method == "initialize" {
            match state.mcp.handle_rpc(&rpc_req, client).await {
                Ok(result) => {
                    created_sid = Some(state.register_session().await);
                    replies.push((
                        StatusCode::OK,
                        json!({ "jsonrpc": "2.0", "id": req_id, "result": result }),
                    ));
                }
                Err(msg) => {
                    replies.push((
                        StatusCode::OK,
                        json!({ "jsonrpc": "2.0", "id": req_id, "error": { "code": -32000, "message": msg } }),
                    ));
                }
            }
            continue;
        }

        if let Some(tier) = enforced_tier {
            if rpc_req.method == "tools/list" {
                let allowed: Vec<Value> = state
                    .catalogs
                    .mcp_tools
                    .iter()
                    .filter(|t| tier.allows(classify_tool_tier(t, None)))
                    .cloned()
                    .collect();
                replies.push((
                    StatusCode::OK,
                    json!({ "jsonrpc": "2.0", "id": req_id, "result": { "tools": allowed } }),
                ));
                continue;
            }
            if rpc_req.method == "tools/call" {
                let raw_name = rpc_req
                    .params
                    .as_ref()
                    .and_then(|p| p.get("name"))
                    .and_then(Value::as_str)
                    .unwrap_or("");
                let resolved = resolve_legacy_alias(raw_name);
                let tool_def = state
                    .tool_index
                    .get(resolved)
                    .cloned()
                    .unwrap_or_else(|| json!({ "name": resolved }));
                let tool_args = rpc_req.params.as_ref().and_then(|p| p.get("arguments"));
                let required = classify_tool_tier(&tool_def, tool_args);
                if !tier.allows(required) {
                    replies.push((
                        StatusCode::FORBIDDEN,
                        json!({
                            "jsonrpc": "2.0",
                            "id": req_id,
                            "error": {
                                "code": -32003,
                                "message": format!(
                                    "Forbidden: tool \"{resolved}\" requires \"{}\" permission (active tier: \"{}\")",
                                    required.as_str(),
                                    tier.as_str()
                                )
                            }
                        }),
                    ));
                    continue;
                }
            }
        }

        match state.mcp.handle_rpc(&rpc_req, client).await {
            Ok(result) => {
                let logs = state.mcp.get_logs(40).await;
                let _ = state.events_tx.send(StudioBroadcastEvent {
                    event: "mcp_activity".to_string(),
                    data: json!({ "logs": logs }),
                });
                replies.push((
                    StatusCode::OK,
                    json!({ "jsonrpc": "2.0", "id": req_id, "result": result }),
                ));
            }
            Err(msg) => {
                replies.push((
                    StatusCode::OK,
                    json!({ "jsonrpc": "2.0", "id": req_id, "error": { "code": -32000, "message": msg } }),
                ));
            }
        }
    }

    if replies.is_empty() {
        let mut resp = StatusCode::ACCEPTED.into_response();
        apply_muse_headers(resp.headers_mut(), origin, &[]);
        return resp;
    }

    let extra_vec: Vec<(&str, &str)> = match created_sid.as_deref() {
        Some(sid) => vec![("Mcp-Session-Id", sid)],
        None => Vec::new(),
    };

    if is_batch {
        let all_forbidden = replies.iter().all(|(s, _)| *s == StatusCode::FORBIDDEN);
        let status = if all_forbidden {
            StatusCode::FORBIDDEN
        } else {
            StatusCode::OK
        };
        let payload = Value::Array(replies.into_iter().map(|(_, v)| v).collect());
        json_muse_response(status, payload, origin, &extra_vec)
    } else {
        let (status, payload) = replies.remove(0);
        json_muse_response(status, payload, origin, &extra_vec)
    }
}

async fn handle_list_projects(State(state): State<AppState>) -> Response {
    match state.db.list_projects() {
        Ok(projects) => Json(json!({ "projects": projects })).into_response(),
        Err(e) => (
            StatusCode::INTERNAL_SERVER_ERROR,
            Json(json!({ "error": e.to_string() })),
        )
            .into_response(),
    }
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
struct CreateProjectBody {
    name: Option<String>,
    aspect_ratio: Option<String>,
    fps: Option<u32>,
}

async fn handle_create_project(
    State(state): State<AppState>,
    Json(body): Json<CreateProjectBody>,
) -> Response {
    let name = body
        .name
        .as_deref()
        .map(str::trim)
        .filter(|s| !s.is_empty())
        .unwrap_or("Dự án mới");
    let ratio = body.aspect_ratio.as_deref().unwrap_or("16:9");
    let fps = body.fps.unwrap_or(30).clamp(12, 120);
    let pid = format!("proj_{}", crate::db::now_ms());
    match state.db.create_project(&pid, name, ratio, fps) {
        Ok(project) => (StatusCode::CREATED, Json(json!({ "project": project }))).into_response(),
        Err(e) => (
            StatusCode::INTERNAL_SERVER_ERROR,
            Json(json!({ "error": e.to_string() })),
        )
            .into_response(),
    }
}

async fn handle_get_project(
    State(state): State<AppState>,
    AxumPath(id): AxumPath<String>,
) -> Response {
    match state.db.get_project(&id) {
        Ok(Some(project)) => Json(json!({ "project": project })).into_response(),
        Ok(None) => (
            StatusCode::NOT_FOUND,
            Json(json!({ "error": "Project not found" })),
        )
            .into_response(),
        Err(e) => (
            StatusCode::INTERNAL_SERVER_ERROR,
            Json(json!({ "error": e.to_string() })),
        )
            .into_response(),
    }
}

async fn handle_delete_project(
    State(state): State<AppState>,
    AxumPath(id): AxumPath<String>,
) -> Response {
    match state.db.delete_project(&id) {
        Ok(deleted) => Json(json!({ "ok": deleted })).into_response(),
        Err(e) => (
            StatusCode::INTERNAL_SERVER_ERROR,
            Json(json!({ "error": e.to_string() })),
        )
            .into_response(),
    }
}
