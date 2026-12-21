// language: Rust, file: native/tcapcut-engine-rs/src/security.rs, runtime: Tokio/macOS arm64, target: T-CapCut Rust Engine
use std::fs::{self, OpenOptions};
use std::io::Write;
use std::os::unix::fs::{OpenOptionsExt, PermissionsExt};
use std::path::{Path, PathBuf};
use std::sync::RwLock;

use axum::http::HeaderMap;
use rand::RngCore;
use serde::{Deserialize, Serialize};
use serde_json::Value;
use subtle::ConstantTimeEq;
use thiserror::Error;
use url::Url;

use crate::config::{APP_SLUG, SERVER_NAME};

pub const MUSE_TOKEN_FILENAME: &str = ".mcp-remote-token";
pub const MUSE_CONFIG_FILENAME: &str = "mcp-remote-config.json";
pub const ENV_REMOTE_TOKEN: &str = "TCAPCUT_MCP_REMOTE_TOKEN";
pub const ENV_REMOTE_ENABLED: &str = "TCAPCUT_MCP_REMOTE_ENABLED";
pub const ENV_REMOTE_PERMISSION: &str = "TCAPCUT_MCP_REMOTE_PERMISSION";

#[derive(Debug, Error)]
pub enum SecurityError {
    #[error("I/O error writing security file: {0}")]
    Io(#[from] std::io::Error),
    #[error("Serialization error: {0}")]
    Serde(#[from] serde_json::Error),
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, PartialOrd, Ord, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum MusePermissionTier {
    ReadOnly = 0,
    SafeControl = 1,
    Full = 2,
}

impl MusePermissionTier {
    pub fn as_str(self) -> &'static str {
        match self {
            Self::ReadOnly => "read_only",
            Self::SafeControl => "safe_control",
            Self::Full => "full",
        }
    }

    pub fn parse_str(raw: &str) -> Option<Self> {
        match raw.trim().to_ascii_lowercase().as_str() {
            "read_only" => Some(Self::ReadOnly),
            "safe_control" => Some(Self::SafeControl),
            "full" => Some(Self::Full),
            _ => None,
        }
    }

    pub fn allows(self, required: Self) -> bool {
        (self as u8) >= (required as u8)
    }
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct MuseRemoteConfig {
    pub enabled: bool,
    pub permission: MusePermissionTier,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct MuseRemoteStatusSnapshot {
    pub app_slug: String,
    pub server_name: String,
    pub port: u16,
    pub remote_enabled: bool,
    pub permission: MusePermissionTier,
    pub masked_token: String,
    pub token_storage: String,
    pub total_tool_count: usize,
    pub allowed_tool_count: usize,
    pub allowed_tool_names: Vec<String>,
    pub local_muse_endpoint: String,
    pub tailscale_path: String,
    pub tailscale_serve_command: String,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub token: Option<String>,
}

#[derive(Debug, Clone)]
struct StoreState {
    token: String,
    token_storage: &'static str,
    config: MuseRemoteConfig,
}

pub struct MuseRemoteStore {
    security_dir: PathBuf,
    state: RwLock<StoreState>,
}

impl MuseRemoteStore {
    pub fn load(security_dir: PathBuf) -> Self {
        let env_token = std::env::var(ENV_REMOTE_TOKEN)
            .ok()
            .map(|s| s.trim().to_string())
            .filter(|s| s.len() >= 16);

        let (token, token_storage) = if let Some(tok) = env_token {
            (tok, "env")
        } else {
            let token_path = security_dir.join(MUSE_TOKEN_FILENAME);
            let loaded = fs::read_to_string(&token_path)
                .ok()
                .map(|s| s.trim().to_string())
                .filter(|s| s.len() >= 16);
            if let Some(tok) = loaded {
                (tok, "file_0600")
            } else {
                let fresh = generate_remote_token_hex();
                let _ = write_secret_file_atomic(&security_dir, &token_path, &fresh);
                (fresh, "file_0600")
            }
        };

        let mut cfg = MuseRemoteConfig {
            enabled: true,
            permission: MusePermissionTier::ReadOnly,
        };
        let cfg_path = security_dir.join(MUSE_CONFIG_FILENAME);
        if let Ok(raw) = fs::read_to_string(&cfg_path)
            && let Ok(parsed) = serde_json::from_str::<MuseRemoteConfig>(&raw)
        {
            cfg = parsed;
        }
        if let Ok(env_enabled) = std::env::var(ENV_REMOTE_ENABLED) {
            match env_enabled.trim().to_ascii_lowercase().as_str() {
                "1" | "true" | "yes" | "on" => cfg.enabled = true,
                "0" | "false" | "no" | "off" => cfg.enabled = false,
                _ => {}
            }
        }
        if let Ok(env_perm) = std::env::var(ENV_REMOTE_PERMISSION)
            && let Some(tier) = MusePermissionTier::parse_str(&env_perm)
        {
            cfg.permission = tier;
        }

        Self {
            security_dir,
            state: RwLock::new(StoreState {
                token,
                token_storage,
                config: cfg,
            }),
        }
    }

    pub fn config(&self) -> MuseRemoteConfig {
        self.state
            .read()
            .map(|g| g.config.clone())
            .unwrap_or(MuseRemoteConfig {
                enabled: false,
                permission: MusePermissionTier::ReadOnly,
            })
    }

    pub fn reveal_token(&self) -> String {
        self.state
            .read()
            .map(|g| g.token.clone())
            .unwrap_or_default()
    }

    pub fn verify_bearer(&self, auth_header: Option<&str>) -> bool {
        let expected = self.reveal_token();
        verify_bearer_header(auth_header, &expected)
    }

    pub fn update_config(
        &self,
        enabled: Option<bool>,
        permission: Option<MusePermissionTier>,
    ) -> Result<MuseRemoteConfig, SecurityError> {
        let next = {
            let mut guard = self
                .state
                .write()
                .map_err(|_| std::io::Error::other("security state lock poisoned"))?;
            if let Some(en) = enabled {
                guard.config.enabled = en;
            }
            if let Some(perm) = permission {
                guard.config.permission = perm;
            }
            guard.config.clone()
        };
        let payload = serde_json::to_string_pretty(&next)?;
        write_secret_file_atomic(
            &self.security_dir,
            &self.security_dir.join(MUSE_CONFIG_FILENAME),
            &payload,
        )?;
        Ok(next)
    }

    pub fn rotate_token(&self) -> Result<String, SecurityError> {
        let fresh = generate_remote_token_hex();
        write_secret_file_atomic(
            &self.security_dir,
            &self.security_dir.join(MUSE_TOKEN_FILENAME),
            &fresh,
        )?;
        let mut guard = self
            .state
            .write()
            .map_err(|_| std::io::Error::other("security state lock poisoned"))?;
        guard.token = fresh.clone();
        guard.token_storage = "file_0600";
        Ok(fresh)
    }

    pub fn status_snapshot(
        &self,
        port: u16,
        tools: &[Value],
        include_token: bool,
    ) -> MuseRemoteStatusSnapshot {
        let snapshot_state = self.state.read().map(|g| g.clone()).unwrap_or(StoreState {
            token: String::new(),
            token_storage: "file_0600",
            config: MuseRemoteConfig {
                enabled: false,
                permission: MusePermissionTier::ReadOnly,
            },
        });
        let mut allowed_names: Vec<String> = tools
            .iter()
            .filter_map(|t| {
                let name = t.get("name")?.as_str()?;
                let tier = classify_tool_tier(t, None);
                if snapshot_state.config.permission.allows(tier) {
                    Some(name.to_string())
                } else {
                    None
                }
            })
            .collect();
        allowed_names.sort();

        let tailscale_path = format!("/{APP_SLUG}/mcp");
        let local_muse_endpoint = format!("http://127.0.0.1:{port}/muse/mcp");
        let tailscale_serve_command = format!(
            "tailscale serve --bg --https=443 --set-path={tailscale_path} {local_muse_endpoint}"
        );

        MuseRemoteStatusSnapshot {
            app_slug: APP_SLUG.to_string(),
            server_name: SERVER_NAME.to_string(),
            port,
            remote_enabled: snapshot_state.config.enabled,
            permission: snapshot_state.config.permission,
            masked_token: mask_remote_token(&snapshot_state.token),
            token_storage: snapshot_state.token_storage.to_string(),
            total_tool_count: tools.len(),
            allowed_tool_count: allowed_names.len(),
            allowed_tool_names: allowed_names,
            local_muse_endpoint,
            tailscale_path,
            tailscale_serve_command,
            token: if include_token {
                Some(snapshot_state.token)
            } else {
                None
            },
        }
    }
}

pub fn generate_remote_token_hex() -> String {
    let mut bytes = [0u8; 32];
    rand::rng().fill_bytes(&mut bytes);
    hex::encode(bytes)
}

pub fn mask_remote_token(token: &str) -> String {
    if token.len() <= 12 {
        return "••••••••".to_string();
    }
    format!("{}••••{}", &token[..6], &token[token.len() - 4..])
}

pub fn constant_time_token_equal(expected: &str, provided: &str) -> bool {
    if expected.is_empty() || provided.is_empty() {
        return false;
    }
    let a = expected.as_bytes();
    let b = provided.as_bytes();
    if a.len() != b.len() {
        return false;
    }
    bool::from(a.ct_eq(b))
}

pub fn verify_bearer_header(raw_header: Option<&str>, expected_token: &str) -> bool {
    let Some(header) = raw_header else {
        return false;
    };
    let trimmed = header.trim();
    if trimmed.len() <= 7 || !trimmed[..7].eq_ignore_ascii_case("bearer ") {
        return false;
    }
    let provided = trimmed[7..].trim();
    constant_time_token_equal(expected_token, provided)
}

fn is_valid_port_str(raw: &str) -> bool {
    if raw.is_empty() || raw.len() > 5 || !raw.bytes().all(|b| b.is_ascii_digit()) {
        return false;
    }
    matches!(raw.parse::<u32>(), Ok(1..=65535))
}

pub fn is_allowed_loopback_host(raw_host: Option<&str>) -> bool {
    let Some(raw) = raw_host else {
        return false;
    };
    let lower = raw.trim().to_ascii_lowercase();
    if lower.is_empty() {
        return false;
    }
    if lower.starts_with("[::1]") {
        if lower == "[::1]" {
            return true;
        }
        return lower.strip_prefix("[::1]:").is_some_and(is_valid_port_str);
    }
    let (host_only, port_part) = match lower.split_once(':') {
        Some((h, p)) => (h, Some(p)),
        None => (lower.as_str(), None),
    };
    if host_only != "127.0.0.1" && host_only != "localhost" {
        return false;
    }
    port_part.is_none_or(is_valid_port_str)
}

pub fn is_allowed_tailscale_host(raw_host: Option<&str>) -> bool {
    let Some(raw) = raw_host else {
        return false;
    };
    let lower = raw.trim().to_ascii_lowercase();
    if lower.is_empty() {
        return false;
    }
    if lower.starts_with('[') {
        let Some(close_idx) = lower.find(']') else {
            return false;
        };
        let ipv6 = &lower[1..close_idx];
        let tail = &lower[close_idx + 1..];
        if !tail.is_empty() && !tail.strip_prefix(':').is_some_and(is_valid_port_str) {
            return false;
        }
        return ipv6.starts_with("fd7a:115c:a1e0:")
            && ipv6.bytes().all(|b| b.is_ascii_hexdigit() || b == b':');
    }

    if lower.starts_with("fd7a:115c:a1e0:")
        && lower.bytes().all(|b| b.is_ascii_hexdigit() || b == b':')
    {
        return true;
    }

    let (mut host_only, port_part) = match lower.split_once(':') {
        Some((h, p)) => (h, Some(p)),
        None => (lower.as_str(), None),
    };
    if let Some(p) = port_part
        && !is_valid_port_str(p)
    {
        return false;
    }
    host_only = host_only.strip_suffix('.').unwrap_or(host_only);
    if host_only.is_empty() {
        return false;
    }

    if host_only.ends_with(".ts.net") {
        let labels: Vec<&str> = host_only.split('.').collect();
        if labels.len() < 3 {
            return false;
        }
        return labels.iter().all(|label| {
            !label.is_empty()
                && !label.starts_with('-')
                && !label.ends_with('-')
                && label
                    .bytes()
                    .all(|b| b.is_ascii_lowercase() || b.is_ascii_digit() || b == b'-')
        });
    }

    let octets: Vec<&str> = host_only.split('.').collect();
    if octets.len() == 4
        && octets
            .iter()
            .all(|o| !o.is_empty() && o.len() <= 3 && o.bytes().all(|b| b.is_ascii_digit()))
        && let (Ok(a), Ok(b), Ok(_c), Ok(_d)) = (
            octets[0].parse::<u8>(),
            octets[1].parse::<u8>(),
            octets[2].parse::<u8>(),
            octets[3].parse::<u8>(),
        )
        && a == 100
        && (64..=127).contains(&b)
    {
        return true;
    }
    false
}

pub fn is_allowed_remote_host(raw_host: Option<&str>) -> bool {
    is_allowed_loopback_host(raw_host) || is_allowed_tailscale_host(raw_host)
}

pub fn is_allowed_loopback_origin(raw_origin: Option<&str>) -> bool {
    let Some(raw) = raw_origin else {
        return false;
    };
    let trimmed = raw.trim().to_ascii_lowercase();
    if trimmed.is_empty() || trimmed == "null" {
        return false;
    }
    let Ok(parsed) = Url::parse(&trimmed) else {
        return false;
    };
    if parsed.scheme() != "http" && parsed.scheme() != "https" {
        return false;
    }
    if !parsed.username().is_empty()
        || parsed.password().is_some()
        || parsed.path() != "/"
        || parsed.query().is_some()
        || parsed.fragment().is_some()
    {
        return false;
    }
    matches!(
        parsed.host_str(),
        Some("127.0.0.1" | "localhost" | "::1" | "[::1]")
    )
}

pub fn is_allowed_remote_origin(raw_origin: Option<&str>) -> bool {
    let Some(raw) = raw_origin else {
        return true;
    };
    if raw.trim().is_empty() {
        return true;
    }
    if is_allowed_loopback_origin(Some(raw)) {
        return true;
    }
    let trimmed = raw.trim().to_ascii_lowercase();
    if trimmed == "null" {
        return false;
    }
    let Ok(parsed) = Url::parse(&trimmed) else {
        return false;
    };
    if parsed.scheme() != "https" {
        return false;
    }
    if !parsed.username().is_empty()
        || parsed.password().is_some()
        || parsed.path() != "/"
        || parsed.query().is_some()
        || parsed.fragment().is_some()
    {
        return false;
    }
    is_allowed_tailscale_host(parsed.host_str())
}

pub fn has_remote_proxy_headers(headers: &HeaderMap) -> bool {
    headers.contains_key("x-forwarded-for")
        || headers.contains_key("x-forwarded-host")
        || headers.contains_key("tailscale-user-login")
        || headers.contains_key("tailscale-user-name")
}

pub fn is_loopback_management_request(headers: &HeaderMap) -> bool {
    let host = headers.get("host").and_then(|v| v.to_str().ok());
    if !is_allowed_loopback_host(host) {
        return false;
    }
    if has_remote_proxy_headers(headers) {
        return false;
    }
    if let Some(origin) = headers.get("origin").and_then(|v| v.to_str().ok())
        && !is_allowed_loopback_origin(Some(origin))
    {
        return false;
    }
    true
}

const FULL_MARKERS: &[&str] = &[
    "delete",
    "remove",
    "drop",
    "purge",
    "wipe",
    "destroy",
    "reset",
    "shell",
    "exec",
    "eval",
    "run_command",
    "terminal",
    "raw_sql",
    "secret",
    "password",
    "credential",
    "private_key",
    "decrypt",
    "unseal",
    "cookie",
    "revoke",
    "kill",
    "shutdown",
    "format",
    "restore_backup",
    "sign_pdf",
    "sign_contract",
    "export_secret",
    "export_key",
    "transfer",
    "payout",
    "deploy",
    "push",
    "overwrite",
    "bypass",
    "inject",
    "patch_binary",
    "hook",
    "batch_factory",
];

const READ_PREFIXES: &[&str] = &[
    "list_",
    "get_",
    "search_",
    "read_",
    "inspect_",
    "check_",
    "probe_",
    "query_",
    "find_",
    "fetch_",
    "lookup_",
    "audit_",
    "scan_",
    "analyze_",
    "calculate_",
    "convert_",
    "view_",
    "show_",
    "count_",
    "verify_",
    "validate_",
    "score_",
    "recommend_",
    "suggest_",
    "explain_",
    "describe_",
    "preview_",
    "diff_",
    "summarize_",
    "summary_",
    "status",
    "health",
    "ping",
    "echo",
    "info",
    "version",
    "catalog",
    "overview",
    "stats",
    "extract_",
    "parse_",
    "resolve_",
    "export_subtitles",
    "guide",
    "source_waveform",
    "timeline_page",
    "sfx_list",
    "music_styles",
    "motion_guide",
    "motion_contact_sheet",
];

const READ_SUFFIXES: &[&str] = &[
    "_status",
    "_health",
    "_info",
    "_summary",
    "_stats",
    "_count",
    "_list",
    "_search",
    "_audit",
    "_report",
    "_preview",
    "_overview",
];

fn has_marker_token(lower_tool_name: &str, marker: &str) -> bool {
    let mut normalized = String::with_capacity(lower_tool_name.len());
    let mut prev_underscore = false;
    for ch in lower_tool_name.chars() {
        if ch.is_ascii_alphanumeric() {
            normalized.push(ch);
            prev_underscore = false;
        } else if !prev_underscore && !normalized.is_empty() {
            normalized.push('_');
            prev_underscore = true;
        }
    }
    let normalized = normalized.trim_matches('_');
    if normalized.is_empty() || marker.is_empty() {
        return false;
    }
    if normalized == marker {
        return true;
    }
    normalized.starts_with(&format!("{marker}_"))
        || normalized.ends_with(&format!("_{marker}"))
        || normalized.contains(&format!("_{marker}_"))
}

pub fn classify_tool_tier(tool: &Value, args: Option<&Value>) -> MusePermissionTier {
    let raw_name = tool.get("name").and_then(Value::as_str).unwrap_or("");
    let lower = raw_name.trim().to_ascii_lowercase();
    let stripped = lower.strip_prefix("tcapcut_").unwrap_or(&lower);
    let annotations = tool.get("annotations");

    if annotations
        .and_then(|a| a.get("destructiveHint"))
        .and_then(Value::as_bool)
        == Some(true)
    {
        return MusePermissionTier::Full;
    }
    if FULL_MARKERS
        .iter()
        .any(|m| has_marker_token(&lower, m) || has_marker_token(stripped, m))
    {
        return MusePermissionTier::Full;
    }

    if lower == "tcapcut_ai_models"
        && args.and_then(|a| a.get("action")).and_then(Value::as_str).unwrap_or("list") == "list"
    {
        return MusePermissionTier::ReadOnly;
    }
    if lower == "tcapcut_voice_clone_manage" {
        let act = args
            .and_then(|a| a.get("action"))
            .and_then(Value::as_str)
            .unwrap_or("list");
        return match act {
            "list" => MusePermissionTier::ReadOnly,
            "delete" => MusePermissionTier::Full,
            _ => MusePermissionTier::SafeControl,
        };
    }
    if lower == "tcapcut_favorites_manage" {
        let act = args
            .and_then(|a| a.get("action"))
            .and_then(Value::as_str)
            .unwrap_or("list");
        return if act == "list" {
            MusePermissionTier::ReadOnly
        } else {
            MusePermissionTier::SafeControl
        };
    }
    if lower == "tcapcut_audit_timeline"
        && args.and_then(|a| a.get("autoFix")).and_then(Value::as_bool) == Some(true)
    {
        return MusePermissionTier::SafeControl;
    }
    if lower == "tcapcut_export_subtitles"
        && args
            .and_then(|a| a.get("outputPath"))
            .and_then(Value::as_str)
            .is_some_and(|s| !s.trim().is_empty())
    {
        return MusePermissionTier::SafeControl;
    }

    match annotations
        .and_then(|a| a.get("readOnlyHint"))
        .and_then(Value::as_bool)
    {
        Some(true) => return MusePermissionTier::ReadOnly,
        Some(false) => return MusePermissionTier::SafeControl,
        None => {}
    }

    if READ_PREFIXES
        .iter()
        .any(|p| stripped.starts_with(p) || stripped == *p || lower.starts_with(p) || lower == *p)
    {
        return MusePermissionTier::ReadOnly;
    }
    if READ_SUFFIXES.iter().any(|s| stripped.ends_with(s)) {
        return MusePermissionTier::ReadOnly;
    }
    MusePermissionTier::SafeControl
}

fn write_secret_file_atomic(
    dir: &Path,
    file_path: &Path,
    content: &str,
) -> Result<(), SecurityError> {
    fs::create_dir_all(dir)?;
    let _ = fs::set_permissions(dir, fs::Permissions::from_mode(0o700));

    let mut rand_bytes = [0u8; 6];
    rand::rng().fill_bytes(&mut rand_bytes);
    let tmp_path = dir.join(format!(
        ".tmp-{}-{}",
        std::process::id(),
        hex::encode(rand_bytes)
    ));

    let write_res = (|| -> Result<(), SecurityError> {
        let mut f = OpenOptions::new()
            .write(true)
            .create_new(true)
            .mode(0o600)
            .open(&tmp_path)?;
        f.write_all(content.as_bytes())?;
        f.sync_all()?;
        drop(f);
        fs::rename(&tmp_path, file_path)?;
        let _ = fs::set_permissions(file_path, fs::Permissions::from_mode(0o600));
        Ok(())
    })();

    if write_res.is_err() {
        let _ = fs::remove_file(&tmp_path);
    }
    write_res
}
