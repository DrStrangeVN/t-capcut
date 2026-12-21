// language: Rust, file: native/tcapcut-engine-rs/src/main.rs, runtime: Tokio/macOS arm64, target: T-CapCut Rust Engine
mod bridge;
mod catalogs;
mod config;
mod db;
mod jobs;
mod mcp;
mod mcp_v11;
mod media;
mod onnx_ai;
mod png_util;
mod security;
mod server;
mod synth;
mod wireless;

use std::fs;
use std::net::SocketAddr;
use std::path::PathBuf;

use anyhow::Context;
use clap::{Parser, Subcommand};
use serde_json::{Value, json};
use tokio::io::{AsyncBufReadExt, AsyncWriteExt, BufReader};
use tokio::net::TcpListener;
use tracing_subscriber::EnvFilter;

use crate::config::{ENGINE_VERSION, EngineConfig, real_home_dir, render_launch_agent_plist};
use crate::mcp::McpJsonRpcRequest;
use crate::server::{AppState, build_router};

#[derive(Parser)]
#[command(
    name = "tcapcut-engine-rs",
    version = ENGINE_VERSION,
    about = "T-CapCut Phase-1 Native Rust Engine & 24/7 Muse Remote MCP Daemon"
)]
struct Cli {
    #[command(subcommand)]
    command: Option<Commands>,
}

#[derive(Subcommand)]
enum Commands {
    /// Run the native Rust HTTP + SSE + Muse Remote MCP server
    Serve {
        #[arg(long)]
        port: Option<u16>,
        #[arg(long)]
        data_dir: Option<PathBuf>,
    },
    /// Run stdio JSON-RPC 2.0 MCP server (zero Node.js dependency)
    McpStdio {
        #[arg(long)]
        data_dir: Option<PathBuf>,
    },
    /// Generate or inspect macOS LaunchAgent plist for 24/7 Muse MCP daemon
    Daemon {
        #[command(subcommand)]
        action: DaemonAction,
    },
}

#[derive(Subcommand)]
enum DaemonAction {
    /// Print LaunchAgent XML plist for ~/Library/LaunchAgents/com.tcapcut.engine-rs.plist
    Plist {
        #[arg(long)]
        port: Option<u16>,
    },
    /// Print current daemon status & Muse Remote MCP summary
    Status {
        #[arg(long)]
        port: Option<u16>,
    },
}

#[tokio::main]
async fn main() -> anyhow::Result<()> {
    let cli = Cli::parse();
    let command = cli.command.unwrap_or(Commands::Serve {
        port: None,
        data_dir: None,
    });

    match command {
        Commands::Serve { port, data_dir } => {
            tracing_subscriber::fmt()
                .with_env_filter(
                    EnvFilter::try_from_default_env().unwrap_or_else(|_| EnvFilter::new("info")),
                )
                .with_writer(std::io::stderr)
                .init();

            let cfg = EngineConfig::from_env(port, data_dir);
            let bind_addr: SocketAddr = ([127, 0, 0, 1], cfg.port).into();
            let listener = TcpListener::bind(bind_addr)
                .await
                .with_context(|| format!("Failed to bind {bind_addr}"))?;
            let actual_port = listener.local_addr()?.port();
            let state = AppState::build(cfg.clone(), actual_port)?;
            write_runtime_discovery(&cfg, actual_port);

            let reaper_mcp = std::sync::Arc::clone(&state.mcp);
            let reaper_task = tokio::spawn(async move {
                let mut ticker = tokio::time::interval(std::time::Duration::from_secs(60));
                ticker.tick().await;
                loop {
                    ticker.tick().await;
                    let active = reaper_mcp.jobs.active_count().await;
                    let _ = reaper_mcp.bridge.reap_if_idle(300_000, active).await;
                }
            });

            let shutdown_mcp = std::sync::Arc::clone(&state.mcp);
            let app = build_router(state);
            println!(
                "TCAPCUT_READY:{}",
                json!({
                    "port": actual_port,
                    "url": format!("http://127.0.0.1:{actual_port}"),
                    "runtime": "rust",
                    "version": ENGINE_VERSION
                })
            );
            eprintln!(
                "[tcapcut-engine-rs] Listening on http://127.0.0.1:{actual_port} (muse=/muse/mcp, dataDir={})",
                cfg.data_dir.display()
            );

            axum::serve(listener, app)
                .with_graceful_shutdown(shutdown_signal())
                .await
                .context("Axum server exited with error")?;
            reaper_task.abort();
            shutdown_mcp.bridge.shutdown().await;
            Ok(())
        }
        Commands::McpStdio { data_dir } => {
            let cfg = EngineConfig::from_env(None, data_dir);
            let state = AppState::build(cfg.clone(), cfg.port)?;
            eprintln!(
                "[tcapcut-engine-rs] MCP stdio ready (v{ENGINE_VERSION}, tools={}, dataDir={})",
                state.catalogs.mcp_tools.len(),
                cfg.data_dir.display()
            );

            let stdin = BufReader::new(tokio::io::stdin());
            let mut lines = stdin.lines();
            let mut stdout = tokio::io::stdout();

            while let Some(line) = lines.next_line().await? {
                if line.trim().is_empty() {
                    continue;
                }
                let reply = match serde_json::from_str::<McpJsonRpcRequest>(&line) {
                    Ok(req) => {
                        let is_notif = req.id.is_none() && req.method.starts_with("notifications/");
                        let req_id = req.id.clone().unwrap_or(Value::Null);
                        let res = state.mcp.handle_rpc(&req, "rust-stdio").await;
                        if is_notif {
                            None
                        } else {
                            match res {
                                Ok(result) => Some(
                                    json!({ "jsonrpc": "2.0", "id": req_id, "result": result }),
                                ),
                                Err(msg) => Some(json!({
                                    "jsonrpc": "2.0",
                                    "id": req_id,
                                    "error": { "code": -32000, "message": msg }
                                })),
                            }
                        }
                    }
                    Err(e) => Some(json!({
                        "jsonrpc": "2.0",
                        "id": null,
                        "error": { "code": -32700, "message": format!("Parse error: {e}") }
                    })),
                };
                if let Some(payload) = reply {
                    let out = format!("{}\n", serde_json::to_string(&payload)?);
                    stdout.write_all(out.as_bytes()).await?;
                    stdout.flush().await?;
                }
            }
            state.mcp.bridge.shutdown().await;
            Ok(())
        }
        Commands::Daemon { action } => match action {
            DaemonAction::Plist { port } => {
                let cfg = EngineConfig::from_env(port, None);
                let exe = std::env::current_exe().unwrap_or_else(|_| {
                    PathBuf::from("/Applications/T-CapCut.app/Contents/Resources/native/bin/tcapcut-engine-rs")
                });
                let plist = render_launch_agent_plist(
                    &exe,
                    &cfg.data_dir,
                    &cfg.presets_assets_dir,
                    cfg.port,
                );
                print!("{plist}");
                Ok(())
            }
            DaemonAction::Status { port } => {
                let cfg = EngineConfig::from_env(port, None);
                let state = AppState::build(cfg.clone(), cfg.port)?;
                let snap =
                    state
                        .muse_store
                        .status_snapshot(cfg.port, &state.catalogs.mcp_tools, false);
                let plist_path = real_home_dir()
                    .join("Library")
                    .join("LaunchAgents")
                    .join("com.tcapcut.engine-rs.plist");
                let out = json!({
                    "runtime": "rust",
                    "version": ENGINE_VERSION,
                    "plistPath": plist_path,
                    "plistInstalled": plist_path.exists(),
                    "muse": snap
                });
                println!("{}", serde_json::to_string_pretty(&out)?);
                Ok(())
            }
        },
    }
}

fn write_runtime_discovery(cfg: &EngineConfig, port: u16) {
    let payload = json!({
        "version": ENGINE_VERSION,
        "runtime": "rust",
        "port": port,
        "url": format!("http://127.0.0.1:{port}"),
        "mcpUrl": format!("http://127.0.0.1:{port}/mcp"),
        "museMcpUrl": format!("http://127.0.0.1:{port}/muse/mcp"),
        "dataDir": cfg.data_dir,
        "pid": std::process::id(),
        "updatedAt": db::now_ms(),
    });
    if let Ok(text) = serde_json::to_string_pretty(&payload) {
        let _ = fs::create_dir_all(&cfg.data_dir);
        let _ = fs::write(cfg.data_dir.join("runtime.json"), &text);
        let _ = fs::write(real_home_dir().join(".tcapcut-runtime.json"), &text);
    }
}

async fn shutdown_signal() {
    let ctrl_c = async {
        let _ = tokio::signal::ctrl_c().await;
    };
    #[cfg(unix)]
    let terminate = async {
        if let Ok(mut sig) =
            tokio::signal::unix::signal(tokio::signal::unix::SignalKind::terminate())
        {
            sig.recv().await;
        }
    };
    #[cfg(not(unix))]
    let terminate = std::future::pending::<()>();

    tokio::select! {
        () = ctrl_c => {},
        () = terminate => {},
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use axum::Router;
    use axum::body::Body;
    use axum::http::{Request, StatusCode};
    use std::os::unix::fs::PermissionsExt;
    use tempfile::TempDir;
    use tower::ServiceExt;

    fn make_test_state() -> anyhow::Result<(TempDir, AppState)> {
        let tmp = TempDir::new()?;
        let data_dir = tmp.path().join("data");
        let security_dir = tmp.path().join("security");
        let repo_assets = PathBuf::from(env!("CARGO_MANIFEST_DIR"))
            .join("..")
            .join("..")
            .join("packages")
            .join("presets")
            .join("assets");
        let cfg = EngineConfig {
            port: 47_890,
            data_dir,
            security_dir,
            presets_assets_dir: repo_assets,
            studio_dist_dir: None,
            node_bridge_url: None,
            session_token: None,
        };
        let state = AppState::build(cfg, 47_890)?;
        Ok((tmp, state))
    }

    async fn send_json(
        router: &Router,
        method: &str,
        uri: &str,
        headers: &[(&str, &str)],
        body: Option<Value>,
    ) -> anyhow::Result<(StatusCode, axum::http::HeaderMap, String)> {
        let mut builder = Request::builder().method(method).uri(uri);
        let mut has_host = false;
        for (k, v) in headers {
            if k.eq_ignore_ascii_case("host") {
                has_host = true;
            }
            builder = builder.header(*k, *v);
        }
        if !has_host {
            builder = builder.header("Host", "127.0.0.1:47890");
        }
        let req = match body {
            Some(v) => builder
                .header("Content-Type", "application/json")
                .body(Body::from(serde_json::to_vec(&v)?))?,
            None => builder.body(Body::empty())?,
        };
        let resp = router.clone().oneshot(req).await?;
        let status = resp.status();
        let hdrs = resp.headers().clone();
        let bytes = axum::body::to_bytes(resp.into_body(), 2 * 1024 * 1024).await?;
        Ok((status, hdrs, String::from_utf8(bytes.to_vec())?))
    }

    #[tokio::test]
    async fn rust_engine_enforces_all_muse_invariants_and_fixes_preset_search_tier()
    -> anyhow::Result<()> {
        let (_tmp, state) = make_test_state()?;
        let token = state.muse_store.reveal_token();
        assert_eq!(token.len(), 64);

        let token_path = state
            .config
            .security_dir
            .join(security::MUSE_TOKEN_FILENAME);
        let mode = fs::metadata(&token_path)?.permissions().mode() & 0o777;
        assert_eq!(mode, 0o600);

        let router = build_router(state);
        let bearer = format!("Bearer {token}");

        // 1. Disallowed Host -> 403
        let (st, hdrs, _) = send_json(
            &router,
            "POST",
            "/muse/mcp",
            &[("Host", "evil.example.com"), ("Authorization", &bearer)],
            Some(json!({"jsonrpc":"2.0","id":1,"method":"ping"})),
        )
        .await?;
        assert_eq!(st, StatusCode::FORBIDDEN);
        assert_eq!(
            hdrs.get("cache-control").and_then(|v| v.to_str().ok()),
            Some("no-store")
        );

        // 2. Missing Bearer -> 401 + WWW-Authenticate
        let (st, hdrs, _) = send_json(
            &router,
            "POST",
            "/muse/mcp",
            &[],
            Some(json!({"jsonrpc":"2.0","id":2,"method":"ping"})),
        )
        .await?;
        assert_eq!(st, StatusCode::UNAUTHORIZED);
        assert!(hdrs.get("www-authenticate").is_some());

        // 3. Tailscale Host on /mcp -> guarded like /muse/mcp
        let (st, _, _) = send_json(
            &router,
            "POST",
            "/mcp",
            &[("Host", "dr-stranges-mac.tailc0ef99.ts.net")],
            Some(json!({"jsonrpc":"2.0","id":3,"method":"ping"})),
        )
        .await?;
        assert_eq!(st, StatusCode::UNAUTHORIZED);

        // 4. Streamable HTTP initialize (2025-06-18) -> Mcp-Session-Id + GET -> 405 + DELETE -> 204
        let (st, hdrs, txt) = send_json(
            &router,
            "POST",
            "/muse/mcp",
            &[("Authorization", &bearer)],
            Some(json!({"jsonrpc":"2.0","id":4,"method":"initialize","params":{"protocolVersion":"2025-06-18"}})),
        )
        .await?;
        assert_eq!(st, StatusCode::OK);
        let init_val: Value = serde_json::from_str(&txt)?;
        assert_eq!(init_val["result"]["protocolVersion"], "2025-06-18");
        let sid = hdrs
            .get("mcp-session-id")
            .and_then(|v| v.to_str().ok())
            .unwrap_or("");
        assert!(sid.len() > 8);

        let (st, hdrs, _) = send_json(
            &router,
            "GET",
            "/muse/mcp",
            &[("Authorization", &bearer)],
            None,
        )
        .await?;
        assert_eq!(st, StatusCode::METHOD_NOT_ALLOWED);
        assert_eq!(
            hdrs.get("allow").and_then(|v| v.to_str().ok()),
            Some("POST, DELETE")
        );

        let (st, _, _) = send_json(
            &router,
            "DELETE",
            "/muse/mcp",
            &[("Authorization", &bearer), ("Mcp-Session-Id", sid)],
            None,
        )
        .await?;
        assert_eq!(st, StatusCode::NO_CONTENT);

        // 5. Default read_only tier includes tcapcut_search_presets (1858 presets) & blocks write tools + mutating args
        let (st, _, txt) = send_json(
            &router,
            "POST",
            "/muse/mcp",
            &[("Authorization", &bearer)],
            Some(json!({"jsonrpc":"2.0","id":5,"method":"tools/list"})),
        )
        .await?;
        assert_eq!(st, StatusCode::OK);
        let tools_val: Value = serde_json::from_str(&txt)?;
        let names: Vec<&str> = tools_val["result"]["tools"]
            .as_array()
            .map(|arr| arr.iter().filter_map(|t| t["name"].as_str()).collect())
            .unwrap_or_default();
        assert!(names.contains(&"tcapcut_search_presets"));
        assert!(names.contains(&"tcapcut_list_projects"));
        assert!(names.contains(&"tcapcut_get_job_status"));
        assert!(!names.contains(&"tcapcut_analyze_media_ai"));
        assert!(!names.contains(&"tcapcut_create_project"));

        let (st, _, txt) = send_json(
            &router,
            "POST",
            "/muse/mcp",
            &[("Authorization", &bearer)],
            Some(json!({
                "jsonrpc":"2.0","id":6,"method":"tools/call",
                "params":{"name":"tcapcut_search_presets","arguments":{"catalog":"luts","limit":5}}
            })),
        )
        .await?;
        assert_eq!(st, StatusCode::OK);
        let preset_res: Value = serde_json::from_str(&txt)?;
        assert!(
            preset_res["result"]["structuredContent"]["total_count"]
                .as_u64()
                .unwrap_or(0)
                >= 500
        );

        // Mutating arg under read_only -> 403 -32003
        let (st, _, txt) = send_json(
            &router,
            "POST",
            "/muse/mcp",
            &[("Authorization", &bearer)],
            Some(json!({
                "jsonrpc":"2.0","id":7,"method":"tools/call",
                "params":{"name":"tcapcut_export_subtitles","arguments":{"projectId":"p1","outputPath":"/tmp/blocked.srt"}}
            })),
        )
        .await?;
        assert_eq!(st, StatusCode::FORBIDDEN);
        let err_val: Value = serde_json::from_str(&txt)?;
        assert_eq!(err_val["error"]["code"], -32003);

        // 6. Upgrade to safe_control -> create project, add text clip, undo/redo, export SRT natively in Rust!
        let (st, _, _) = send_json(
            &router,
            "POST",
            "/v1/muse-mcp/config",
            &[],
            Some(json!({"permission": "safe_control"})),
        )
        .await?;
        assert_eq!(st, StatusCode::OK);

        let (st, _, txt) = send_json(
            &router,
            "POST",
            "/muse/mcp",
            &[("Authorization", &bearer)],
            Some(json!({
                "jsonrpc":"2.0","id":8,"method":"tools/call",
                "params":{"name":"tcapcut_create_project","arguments":{"name":"Rust Native Edit","aspectRatio":"9:16"}}
            })),
        )
        .await?;
        assert_eq!(st, StatusCode::OK);
        let created: Value = serde_json::from_str(&txt)?;
        let pid = created["result"]["structuredContent"]["projectId"]
            .as_str()
            .unwrap_or("")
            .to_string();
        assert!(!pid.is_empty());

        let (st, _, txt) = send_json(
            &router,
            "POST",
            "/muse/mcp",
            &[("Authorization", &bearer)],
            Some(json!({
                "jsonrpc":"2.0","id":9,"method":"tools/call",
                "params":{"name":"tcapcut_add_text_clip","arguments":{"projectId":pid,"text":"Xin chào Muse AI","startSec":0,"durationSec":2.5}}
            })),
        )
        .await?;
        assert_eq!(st, StatusCode::OK);
        let add_txt: Value = serde_json::from_str(&txt)?;
        assert!(
            add_txt["result"]["structuredContent"]["clipId"]
                .as_str()
                .is_some()
        );

        // Export SRT natively
        let (st, _, txt) = send_json(
            &router,
            "POST",
            "/muse/mcp",
            &[("Authorization", &bearer)],
            Some(json!({
                "jsonrpc":"2.0","id":10,"method":"tools/call",
                "params":{"name":"tcapcut_export_subtitles","arguments":{"projectId":pid,"format":"srt"}}
            })),
        )
        .await?;
        assert_eq!(st, StatusCode::OK);
        let srt_val: Value = serde_json::from_str(&txt)?;
        assert!(
            srt_val["result"]["structuredContent"]["content"]
                .as_str()
                .unwrap_or("")
                .contains("Xin chào Muse AI")
        );

        // Undo removes clip, Redo restores clip (SQLite WAL RFC6902 JSON-Patch)
        let (st, _, _) = send_json(
            &router,
            "POST",
            "/muse/mcp",
            &[("Authorization", &bearer)],
            Some(json!({"jsonrpc":"2.0","id":11,"method":"tools/call","params":{"name":"tcapcut_undo","arguments":{"projectId":pid}}})),
        )
        .await?;
        assert_eq!(st, StatusCode::OK);
        let (_, _, sum_txt) = send_json(
            &router,
            "POST",
            "/muse/mcp",
            &[("Authorization", &bearer)],
            Some(json!({"jsonrpc":"2.0","id":12,"method":"tools/call","params":{"name":"tcapcut_get_project_summary","arguments":{"projectId":pid}}})),
        )
        .await?;
        let sum_after_undo: Value = serde_json::from_str(&sum_txt)?;
        assert_eq!(
            sum_after_undo["result"]["structuredContent"]["clipCount"],
            0
        );

        let (st, _, _) = send_json(
            &router,
            "POST",
            "/muse/mcp",
            &[("Authorization", &bearer)],
            Some(json!({"jsonrpc":"2.0","id":13,"method":"tools/call","params":{"name":"tcapcut_redo","arguments":{"projectId":pid}}})),
        )
        .await?;
        assert_eq!(st, StatusCode::OK);
        let (_, _, sum_txt2) = send_json(
            &router,
            "POST",
            "/muse/mcp",
            &[("Authorization", &bearer)],
            Some(json!({"jsonrpc":"2.0","id":14,"method":"tools/call","params":{"name":"tcapcut_get_project_summary","arguments":{"projectId":pid}}})),
        )
        .await?;
        let sum_after_redo: Value = serde_json::from_str(&sum_txt2)?;
        assert_eq!(
            sum_after_redo["result"]["structuredContent"]["clipCount"],
            1
        );

        // 7. Management endpoints strictly reject Tailscale Host -> 403
        let (st, _, _) = send_json(
            &router,
            "GET",
            "/v1/muse-mcp/status",
            &[("Host", "dr-stranges-mac.tailc0ef99.ts.net")],
            None,
        )
        .await?;
        assert_eq!(st, StatusCode::FORBIDDEN);

        // 8. Destructive tool still blocked under safe_control
        let (st, _, _) = send_json(
            &router,
            "POST",
            "/muse/mcp",
            &[("Authorization", &bearer)],
            Some(json!({"jsonrpc":"2.0","id":15,"method":"tools/call","params":{"name":"tcapcut_delete_clip","arguments":{"projectId":pid,"clipId":"x"}}})),
        )
        .await?;
        assert_eq!(st, StatusCode::FORBIDDEN);

        // 9. Async job status works natively
        let (st, _, txt) = send_json(
            &router,
            "POST",
            "/muse/mcp",
            &[("Authorization", &bearer)],
            Some(json!({"jsonrpc":"2.0","id":16,"method":"tools/call","params":{"name":"tcapcut_get_job_status","arguments":{}}})),
        )
        .await?;
        assert_eq!(st, StatusCode::OK);
        let jobs_val: Value = serde_json::from_str(&txt)?;
        assert!(jobs_val["result"]["structuredContent"]["jobs"].is_array());

        // 10. Rotate token invalidates old token immediately
        let (st, _, rot_txt) =
            send_json(&router, "POST", "/v1/muse-mcp/rotate-token", &[], None).await?;
        assert_eq!(st, StatusCode::OK);
        let rot_val: Value = serde_json::from_str(&rot_txt)?;
        let new_tok = rot_val["token"].as_str().unwrap_or("");
        assert_eq!(new_tok.len(), 64);
        assert_ne!(new_tok, token);

        let (st, _, _) = send_json(
            &router,
            "POST",
            "/muse/mcp",
            &[("Authorization", &bearer)],
            Some(json!({"jsonrpc":"2.0","id":17,"method":"ping"})),
        )
        .await?;
        assert_eq!(st, StatusCode::UNAUTHORIZED);

        Ok(())
    }
}
