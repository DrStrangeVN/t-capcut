// language: Rust, file: native/tcapcut-engine-rs/src/bridge.rs, runtime: Tokio/macOS arm64, target: T-CapCut Rust Engine
use std::env;
use std::fs;
use std::os::unix::fs::PermissionsExt;
use std::path::{Path, PathBuf};
use std::process::Stdio;
use std::sync::atomic::{AtomicI64, AtomicU16, Ordering};
use std::time::Duration;

use serde_json::{Value, json};
use tokio::io::{AsyncBufReadExt, BufReader};
use tokio::process::{Child, Command};
use tokio::sync::Mutex;
use tokio::time::timeout;

use crate::db::now_ms;

const WORKER_READY_TIMEOUT_SECS: u64 = 15;
const WORKER_CALL_TIMEOUT_SECS: u64 = 600;
const PROBE_TIMEOUT_MS: u64 = 900;

struct ManagedNodeWorker {
    child: Child,
    base_url: String,
    port: u16,
}

#[derive(Debug, Clone)]
pub struct ResolvedNodeRuntime {
    pub node_bin: PathBuf,
    pub engine_entry: PathBuf,
    pub resources_bin_dir: Option<PathBuf>,
    pub vision_bin: Option<PathBuf>,
}

pub struct NodeWorkerBridge {
    explicit_url: Option<String>,
    own_port: u16,
    data_dir: PathBuf,
    presets_assets_dir: PathBuf,
    studio_dist_dir: Option<PathBuf>,
    resolved_runtime: Option<ResolvedNodeRuntime>,
    http_client: reqwest::Client,
    probe_client: reqwest::Client,
    managed: Mutex<Option<ManagedNodeWorker>>,
    managed_port: AtomicU16,
    last_used_ms: AtomicI64,
}

impl NodeWorkerBridge {
    pub fn new(
        explicit_url: Option<String>,
        own_port: u16,
        data_dir: PathBuf,
        presets_assets_dir: PathBuf,
        studio_dist_dir: Option<PathBuf>,
    ) -> Self {
        let http_client = reqwest::Client::builder()
            .connect_timeout(Duration::from_secs(5))
            .timeout(Duration::from_secs(WORKER_CALL_TIMEOUT_SECS))
            .build()
            .unwrap_or_else(|_| reqwest::Client::new());
        let probe_client = reqwest::Client::builder()
            .connect_timeout(Duration::from_millis(PROBE_TIMEOUT_MS))
            .timeout(Duration::from_millis(PROBE_TIMEOUT_MS))
            .build()
            .unwrap_or_else(|_| reqwest::Client::new());
        let resolved_runtime = resolve_node_runtime();

        Self {
            explicit_url,
            own_port,
            data_dir,
            presets_assets_dir,
            studio_dist_dir,
            resolved_runtime,
            http_client,
            probe_client,
            managed: Mutex::new(None),
            managed_port: AtomicU16::new(0),
            last_used_ms: AtomicI64::new(0),
        }
    }

    pub fn is_configured_or_spawnable(&self) -> bool {
        self.explicit_url.is_some() || self.resolved_runtime.is_some()
    }

    pub fn status_sync(&self) -> Value {
        let managed_port = self.managed_port.load(Ordering::Relaxed);
        json!({
            "explicitUrl": self.explicit_url,
            "autoSpawnAvailable": self.resolved_runtime.is_some(),
            "managedWorkerRunning": managed_port > 0,
            "managedWorkerPort": if managed_port > 0 { Value::from(managed_port) } else { Value::Null },
            "nodeBin": self.resolved_runtime.as_ref().map(|r| r.node_bin.display().to_string()),
            "engineEntry": self.resolved_runtime.as_ref().map(|r| r.engine_entry.display().to_string()),
        })
    }

    pub async fn call_tool(
        &self,
        tool_name: &str,
        args: &Value,
        client: &str,
    ) -> Result<Value, String> {
        let (base_url, is_managed) = self.resolve_active_worker_url().await?;
        self.last_used_ms.store(now_ms(), Ordering::Relaxed);

        match self.post_mcp_tool(&base_url, tool_name, args, client).await {
            Ok(val) => {
                self.last_used_ms.store(now_ms(), Ordering::Relaxed);
                Ok(val)
            }
            Err(first_err) if is_managed => {
                // Retry once after recycling an exited/crashed managed worker
                self.shutdown().await;
                let (fresh_url, _) = self.resolve_active_worker_url().await?;
                let res = self
                    .post_mcp_tool(&fresh_url, tool_name, args, client)
                    .await
                    .map_err(|retry_err| format!("{first_err}; retry failed: {retry_err}"));
                self.last_used_ms.store(now_ms(), Ordering::Relaxed);
                res
            }
            Err(err) => Err(err),
        }
    }

    pub async fn reap_if_idle(&self, idle_ms: i64, active_jobs: usize) -> bool {
        if active_jobs > 0 {
            return false;
        }
        let last = self.last_used_ms.load(Ordering::Relaxed);
        if last == 0 || (now_ms() - last) < idle_ms {
            return false;
        }
        let mut guard = self.managed.lock().await;
        if let Some(mut worker) = guard.take() {
            let _ = worker.child.kill().await;
            let _ = worker.child.wait().await;
            self.managed_port.store(0, Ordering::Relaxed);
            eprintln!(
                "[tcapcut-engine-rs] Reaped idle Node media worker (was port {})",
                worker.port
            );
            return true;
        }
        false
    }

    pub async fn shutdown(&self) {
        let mut guard = self.managed.lock().await;
        if let Some(mut worker) = guard.take() {
            let _ = worker.child.kill().await;
            let _ = worker.child.wait().await;
            self.managed_port.store(0, Ordering::Relaxed);
        }
    }

    async fn resolve_active_worker_url(&self) -> Result<(String, bool), String> {
        if let Some(ref explicit) = self.explicit_url {
            return Ok((explicit.clone(), false));
        }

        // 1. Reuse an already-running T-CapCut.app Node engine discovered via runtime.json
        if let Some(studio_url) = self.discover_running_studio_node().await {
            return Ok((studio_url, false));
        }

        // 2. Reuse or lazily spawn our managed ephemeral headless Node worker
        let mut guard = self.managed.lock().await;
        if let Some(ref mut worker) = *guard {
            let still_alive = matches!(worker.child.try_wait(), Ok(None));
            if still_alive && self.is_healthy_node_engine(&worker.base_url).await {
                return Ok((worker.base_url.clone(), true));
            }
            let _ = worker.child.kill().await;
            let _ = worker.child.wait().await;
            self.managed_port.store(0, Ordering::Relaxed);
            *guard = None;
        }

        let worker = self.spawn_managed_node_worker().await?;
        let url = worker.base_url.clone();
        self.managed_port.store(worker.port, Ordering::Relaxed);
        self.last_used_ms.store(now_ms(), Ordering::Relaxed);
        *guard = Some(worker);
        Ok((url, true))
    }

    async fn discover_running_studio_node(&self) -> Option<String> {
        let path = self.data_dir.join("runtime.json");
        let raw = fs::read_to_string(&path).ok()?;
        let parsed: Value = serde_json::from_str(&raw).ok()?;
        let port = parsed.get("port").and_then(Value::as_u64)? as u16;
        if port == 0 || port == self.own_port {
            return None;
        }
        let candidate = format!("http://127.0.0.1:{port}");
        if self.is_healthy_node_engine(&candidate).await {
            Some(candidate)
        } else {
            None
        }
    }

    async fn is_healthy_node_engine(&self, base_url: &str) -> bool {
        let Ok(resp) = self
            .probe_client
            .get(format!("{base_url}/api/health"))
            .send()
            .await
        else {
            return false;
        };
        if !resp.status().is_success() {
            return false;
        }
        let Ok(body) = resp.json::<Value>().await else {
            return false;
        };
        // Never loop back to a Rust engine instance
        body.get("runtime").and_then(Value::as_str) != Some("rust")
    }

    async fn spawn_managed_node_worker(&self) -> Result<ManagedNodeWorker, String> {
        let runtime = self.resolved_runtime.as_ref().ok_or_else(|| {
            "Node media/AI worker runtime not found (install T-CapCut.app or set TCAPCUT_NODE_BRIDGE_URL)."
                .to_string()
        })?;

        let mut path_parts: Vec<String> = Vec::new();
        if let Some(ref bin_dir) = runtime.resources_bin_dir {
            path_parts.push(bin_dir.display().to_string());
        }
        path_parts.push("/opt/homebrew/bin".to_string());
        path_parts.push("/usr/local/bin".to_string());
        path_parts.push("/usr/bin".to_string());
        path_parts.push("/bin".to_string());
        if let Ok(existing) = env::var("PATH")
            && !existing.trim().is_empty()
        {
            path_parts.push(existing);
        }

        let mut cmd = Command::new(&runtime.node_bin);
        cmd.arg(&runtime.engine_entry)
            .env("TCAPCUT_EPHEMERAL_PORT", "1")
            .env("TCAPCUT_SKIP_RUNTIME_FILE", "1")
            .env("TCAPCUT_DATA_DIR", &self.data_dir)
            .env("TCAPCUT_PRESETS_ASSETS", &self.presets_assets_dir)
            .env("PATH", path_parts.join(":"))
            .stdin(Stdio::null())
            .stdout(Stdio::piped())
            .stderr(Stdio::null())
            .kill_on_drop(true);

        if let Some(ref studio_dist) = self.studio_dist_dir {
            cmd.env("TCAPCUT_STUDIO_DIST", studio_dist);
        }
        if let Some(ref vision_bin) = runtime.vision_bin {
            cmd.env("TCAPCUT_VISION_BIN", vision_bin);
        }

        let mut child = cmd.spawn().map_err(|e| {
            format!(
                "Failed to spawn on-demand Node worker ({} {}): {e}",
                runtime.node_bin.display(),
                runtime.engine_entry.display()
            )
        })?;

        let stdout = child
            .stdout
            .take()
            .ok_or_else(|| "Failed to capture Node worker stdout".to_string())?;
        let mut lines = BufReader::new(stdout).lines();

        let ready_port = timeout(Duration::from_secs(WORKER_READY_TIMEOUT_SECS), async {
            while let Ok(Some(line)) = lines.next_line().await {
                if let Some(port) = parse_ready_port(&line) {
                    return Ok(port);
                }
            }
            Err("Node worker exited before emitting TCAPCUT_READY".to_string())
        })
        .await
        .map_err(|_| {
            format!(
                "Timed out after {WORKER_READY_TIMEOUT_SECS}s waiting for on-demand Node worker"
            )
        })??;

        // Keep draining stdout in the background so Node logs never block on a full pipe buffer
        tokio::spawn(async move { while let Ok(Some(_)) = lines.next_line().await {} });

        let base_url = format!("http://127.0.0.1:{ready_port}");
        eprintln!(
            "[tcapcut-engine-rs] Spawned on-demand Node media/AI worker on {base_url} (auto-reaps after 5m idle)"
        );
        Ok(ManagedNodeWorker {
            child,
            base_url,
            port: ready_port,
        })
    }

    async fn post_mcp_tool(
        &self,
        base_url: &str,
        tool_name: &str,
        args: &Value,
        client: &str,
    ) -> Result<Value, String> {
        let rpc_body = json!({
            "jsonrpc": "2.0",
            "id": now_ms(),
            "method": "tools/call",
            "params": { "name": tool_name, "arguments": args }
        });
        let res = self
            .http_client
            .post(format!("{base_url}/mcp"))
            .header("X-MCP-Client", client)
            .json(&rpc_body)
            .send()
            .await
            .map_err(|e| format!("Node media worker unreachable ({base_url}): {e}"))?;
        let status = res.status();
        let parsed: Value = res
            .json()
            .await
            .map_err(|e| format!("Invalid JSON from Node worker: {e}"))?;
        if !status.is_success() {
            return Err(format!("Node media worker HTTP {status}: {parsed}"));
        }
        if let Some(err) = parsed.get("error") {
            return Err(err
                .get("message")
                .and_then(Value::as_str)
                .unwrap_or("Node worker error")
                .to_string());
        }
        if let Some(structured) = parsed
            .get("result")
            .and_then(|r| r.get("structuredContent"))
        {
            return Ok(structured.clone());
        }
        if let Some(txt) = parsed
            .get("result")
            .and_then(|r| r.get("content"))
            .and_then(Value::as_array)
            .and_then(|arr| arr.first())
            .and_then(|c| c.get("text"))
            .and_then(Value::as_str)
        {
            if parsed
                .get("result")
                .and_then(|r| r.get("isError"))
                .and_then(Value::as_bool)
                == Some(true)
            {
                return Err(txt.to_string());
            }
            return Ok(serde_json::from_str(txt).unwrap_or_else(|_| Value::String(txt.to_string())));
        }
        Ok(parsed.get("result").cloned().unwrap_or(parsed))
    }
}

pub fn parse_ready_port(line: &str) -> Option<u16> {
    let payload = line.trim().strip_prefix("TCAPCUT_READY:")?;
    let parsed: Value = serde_json::from_str(payload).ok()?;
    let port = parsed.get("port").and_then(Value::as_u64)?;
    u16::try_from(port).ok().filter(|p| *p > 0)
}

fn is_executable_file(path: &Path) -> bool {
    let Ok(meta) = fs::metadata(path) else {
        return false;
    };
    meta.is_file() && (meta.permissions().mode() & 0o111) != 0
}

fn is_runnable_node_binary(path: &Path) -> bool {
    if !is_executable_file(path) {
        return false;
    }
    std::process::Command::new(path)
        .arg("--version")
        .stdin(Stdio::null())
        .stdout(Stdio::null())
        .stderr(Stdio::null())
        .status()
        .is_ok_and(|s| s.success())
}

pub fn resolve_node_runtime() -> Option<ResolvedNodeRuntime> {
    let exe_dir = env::current_exe()
        .ok()
        .and_then(|p| p.parent().map(Path::to_path_buf));

    let mut entry_candidates: Vec<PathBuf> = Vec::new();
    if let Ok(explicit) = env::var("TCAPCUT_NODE_ENGINE_ENTRY")
        && !explicit.trim().is_empty()
    {
        entry_candidates.push(PathBuf::from(explicit.trim()));
    }
    if let Some(ref dir) = exe_dir {
        // Inside T-CapCut.app/Contents/Resources/native/bin/tcapcut-engine-rs
        entry_candidates.push(dir.join("..").join("..").join("engine/dist/bin.js"));
        // Inside repo native/bin/tcapcut-engine-rs
        entry_candidates.push(
            dir.join("..")
                .join("..")
                .join("packages/engine/dist/bin.js"),
        );
        // Inside repo native/tcapcut-engine-rs/target/{debug,release}/tcapcut-engine-rs
        entry_candidates.push(
            dir.join("..")
                .join("..")
                .join("..")
                .join("..")
                .join("packages/engine/dist/bin.js"),
        );
    }
    entry_candidates.push(PathBuf::from(
        "/Applications/T-CapCut.app/Contents/Resources/engine/dist/bin.js",
    ));
    entry_candidates.push(PathBuf::from("packages/engine/dist/bin.js"));

    let engine_entry = entry_candidates
        .into_iter()
        .find(|p| p.is_file())
        .and_then(|p| fs::canonicalize(&p).ok().or(Some(p)))?;

    let mut node_candidates: Vec<PathBuf> = Vec::new();
    if let Some(ref dir) = exe_dir {
        node_candidates.push(dir.join("..").join("..").join("bin/node"));
    }
    node_candidates.push(PathBuf::from(
        "/Applications/T-CapCut.app/Contents/Resources/bin/node",
    ));
    node_candidates.push(PathBuf::from("/opt/homebrew/bin/node"));
    node_candidates.push(PathBuf::from("/usr/local/bin/node"));
    node_candidates.push(PathBuf::from("/usr/bin/node"));

    let node_bin = node_candidates
        .into_iter()
        .find(|p| is_runnable_node_binary(p))
        .and_then(|p| fs::canonicalize(&p).ok().or(Some(p)))?;

    let mut resources_bin_candidates: Vec<PathBuf> = Vec::new();
    if let Some(ref dir) = exe_dir {
        resources_bin_candidates.push(dir.join("..").join("..").join("bin"));
    }
    resources_bin_candidates.push(PathBuf::from(
        "/Applications/T-CapCut.app/Contents/Resources/bin",
    ));
    let resources_bin_dir = resources_bin_candidates
        .into_iter()
        .find(|p| p.is_dir())
        .and_then(|p| fs::canonicalize(&p).ok().or(Some(p)));

    let mut vision_candidates: Vec<PathBuf> = Vec::new();
    if let Some(ref dir) = exe_dir {
        vision_candidates.push(dir.join("tcapcut-vision"));
    }
    vision_candidates.push(PathBuf::from(
        "/Applications/T-CapCut.app/Contents/Resources/native/bin/tcapcut-vision",
    ));
    let vision_bin = vision_candidates
        .into_iter()
        .find(|p| is_executable_file(p))
        .and_then(|p| fs::canonicalize(&p).ok().or(Some(p)));

    Some(ResolvedNodeRuntime {
        node_bin,
        engine_entry,
        resources_bin_dir,
        vision_bin,
    })
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn parses_tcapcut_ready_line() {
        assert_eq!(
            parse_ready_port(r#"TCAPCUT_READY:{"port":54321,"url":"http://127.0.0.1:54321"}"#),
            Some(54321)
        );
        assert_eq!(parse_ready_port("random log line"), None);
        assert_eq!(parse_ready_port(r#"TCAPCUT_READY:{"port":0}"#), None);
    }
}
