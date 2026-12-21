// language: Rust, file: native/tcapcut-engine-rs/src/config.rs, runtime: Tokio/macOS arm64, target: T-CapCut Rust Engine
use std::env;
use std::path::{Path, PathBuf};

pub const DEFAULT_MCP_PORT: u16 = 47_890;
pub const APP_SLUG: &str = "t-capcut";
pub const APP_FOLDER: &str = "T-CapCut";
pub const SERVER_NAME: &str = "tcapcut-mcp-server";
pub const ENGINE_VERSION: &str = "12.0.0-rs";

#[derive(Debug, Clone)]
pub struct EngineConfig {
    pub port: u16,
    pub data_dir: PathBuf,
    pub security_dir: PathBuf,
    pub presets_assets_dir: PathBuf,
    pub studio_dist_dir: Option<PathBuf>,
    pub node_bridge_url: Option<String>,
    pub session_token: Option<String>,
}

impl EngineConfig {
    pub fn from_env(port_override: Option<u16>, data_dir_override: Option<PathBuf>) -> Self {
        let port = port_override.unwrap_or_else(resolve_mcp_port);
        let data_dir = data_dir_override.unwrap_or_else(resolve_default_data_dir);
        let security_dir = resolve_default_security_dir(&data_dir);
        let presets_assets_dir = resolve_presets_assets_dir();
        let studio_dist_dir = resolve_studio_dist_dir();
        let node_bridge_url = env::var("TCAPCUT_NODE_BRIDGE_URL")
            .ok()
            .map(|s| s.trim().trim_end_matches('/').to_string())
            .filter(|s| !s.is_empty());
        let session_token = env::var("TCAPCUT_SESSION_TOKEN")
            .ok()
            .map(|s| s.trim().to_string())
            .filter(|s| !s.is_empty());

        Self {
            port,
            data_dir,
            security_dir,
            presets_assets_dir,
            studio_dist_dir,
            node_bridge_url,
            session_token,
        }
    }

    pub fn db_path(&self) -> PathBuf {
        self.data_dir.join("tcapcut.sqlite")
    }
}

pub fn resolve_mcp_port() -> u16 {
    for key in ["TCAPCUT_MCP_PORT", "TCAPCUT_PORT"] {
        if let Ok(raw) = env::var(key)
            && let Ok(parsed) = raw.trim().parse::<u16>()
            && parsed >= 1024
        {
            return parsed;
        }
    }
    DEFAULT_MCP_PORT
}

pub fn real_home_dir() -> PathBuf {
    if let Ok(home) = env::var("HOME") {
        let trimmed = home.trim();
        if !trimmed.is_empty() {
            return PathBuf::from(trimmed);
        }
    }
    PathBuf::from("/tmp")
}

pub fn resolve_default_data_dir() -> PathBuf {
    if let Ok(explicit) = env::var("TCAPCUT_DATA_DIR") {
        let trimmed = explicit.trim();
        if !trimmed.is_empty() {
            return PathBuf::from(trimmed);
        }
    }
    real_home_dir()
        .join("Library")
        .join("Application Support")
        .join(APP_FOLDER)
}

pub fn resolve_default_security_dir(data_dir: &Path) -> PathBuf {
    if let Ok(explicit) = env::var("TCAPCUT_SECURITY_DIR") {
        let trimmed = explicit.trim();
        if !trimmed.is_empty() {
            return PathBuf::from(trimmed);
        }
    }
    let tmp = env::temp_dir();
    if data_dir.starts_with(&tmp)
        || data_dir.starts_with("/tmp")
        || data_dir.starts_with("/private/tmp")
    {
        return data_dir.join("security");
    }
    real_home_dir()
        .join("Library")
        .join("Application Support")
        .join(APP_FOLDER)
        .join("security")
}

pub fn resolve_presets_assets_dir() -> PathBuf {
    if let Ok(explicit) = env::var("TCAPCUT_PRESETS_ASSETS") {
        let p = PathBuf::from(explicit.trim());
        if p.exists() {
            return p;
        }
    }
    if let Ok(exe) = env::current_exe()
        && let Some(exe_dir) = exe.parent()
    {
        // Inside T-CapCut.app/Contents/Resources/native/bin/tcapcut-engine-rs
        let app_res = exe_dir.join("..").join("..").join("presets-assets");
        if app_res.exists() {
            return app_res;
        }
        // Repo native/bin/tcapcut-engine-rs
        let repo_res = exe_dir
            .join("..")
            .join("..")
            .join("packages")
            .join("presets")
            .join("assets");
        if repo_res.exists() {
            return repo_res;
        }
    }
    let candidates = [
        PathBuf::from("packages/presets/assets"),
        PathBuf::from("/Applications/T-CapCut.app/Contents/Resources/presets-assets"),
    ];
    for c in candidates {
        if c.exists() {
            return c;
        }
    }
    PathBuf::from("packages/presets/assets")
}

pub fn resolve_studio_dist_dir() -> Option<PathBuf> {
    if let Ok(explicit) = env::var("TCAPCUT_STUDIO_DIST") {
        let p = PathBuf::from(explicit.trim());
        if p.exists() {
            return Some(p);
        }
    }
    if let Ok(exe) = env::current_exe()
        && let Some(exe_dir) = exe.parent()
    {
        let app_dist = exe_dir.join("..").join("..").join("studio-dist");
        if app_dist.exists() {
            return Some(app_dist);
        }
    }
    let repo_dist = PathBuf::from("apps/studio/dist");
    if repo_dist.exists() {
        return Some(repo_dist);
    }
    None
}

pub fn render_launch_agent_plist(
    binary_path: &Path,
    data_dir: &Path,
    presets_assets_dir: &Path,
    port: u16,
) -> String {
    let log_dir = data_dir.join("logs");
    let home_dir = real_home_dir();
    let security_dir = resolve_default_security_dir(data_dir);
    format!(
        r#"<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0">
<dict>
  <key>Label</key>
  <string>com.tcapcut.engine-rs</string>
  <key>ProgramArguments</key>
  <array>
    <string>{bin}</string>
    <string>serve</string>
    <string>--port</string>
    <string>{port}</string>
  </array>
  <key>EnvironmentVariables</key>
  <dict>
    <key>HOME</key>
    <string>{home_dir}</string>
    <key>TCAPCUT_MCP_PORT</key>
    <string>{port}</string>
    <key>TCAPCUT_DATA_DIR</key>
    <string>{data_dir}</string>
    <key>TCAPCUT_SECURITY_DIR</key>
    <string>{security_dir}</string>
    <key>TCAPCUT_PRESETS_ASSETS</key>
    <string>{presets}</string>
    <key>PATH</key>
    <string>/Applications/T-CapCut.app/Contents/Resources/bin:/opt/homebrew/bin:/usr/local/bin:/usr/bin:/bin</string>
  </dict>
  <key>RunAtLoad</key>
  <true/>
  <key>KeepAlive</key>
  <true/>
  <key>StandardOutPath</key>
  <string>{stdout_log}</string>
  <key>StandardErrorPath</key>
  <string>{stderr_log}</string>
</dict>
</plist>
"#,
        bin = binary_path.display(),
        home_dir = home_dir.display(),
        port = port,
        data_dir = data_dir.display(),
        security_dir = security_dir.display(),
        presets = presets_assets_dir.display(),
        stdout_log = log_dir.join("engine-rs.stdout.log").display(),
        stderr_log = log_dir.join("engine-rs.stderr.log").display(),
    )
}
