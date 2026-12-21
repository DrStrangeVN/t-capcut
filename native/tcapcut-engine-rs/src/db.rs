// language: Rust, file: native/tcapcut-engine-rs/src/db.rs, runtime: Tokio/macOS arm64, target: T-CapCut Rust Engine
use std::collections::HashMap;
use std::fs;
use std::path::Path;
use std::sync::Mutex;
use std::time::{SystemTime, UNIX_EPOCH};

use rusqlite::{Connection, OptionalExtension, params};
use serde::{Deserialize, Serialize};
use serde_json::{Value, json};
use thiserror::Error;
use uuid::Uuid;

const SNAPSHOT_INTERVAL: usize = 25;

#[derive(Debug, Error)]
pub enum DbError {
    #[error("SQLite error: {0}")]
    Sql(#[from] rusqlite::Error),
    #[error("I/O error: {0}")]
    Io(#[from] std::io::Error),
    #[error("JSON error: {0}")]
    Json(#[from] serde_json::Error),
    #[error("JSON patch error: {0}")]
    Patch(#[from] json_patch::PatchError),
    #[error("Project not found: {0}")]
    ProjectNotFound(String),
    #[error("Database mutex poisoned")]
    LockPoisoned,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ProjectSummary {
    pub id: String,
    pub name: String,
    pub updated_at: i64,
    pub clip_count: usize,
    pub aspect_ratio: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct CommandHistoryEntry {
    pub id: String,
    pub parent_id: Option<String>,
    pub label: String,
    pub timestamp: i64,
    pub active: bool,
}

pub fn now_ms() -> i64 {
    SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .map(|d| d.as_millis() as i64)
        .unwrap_or(0)
}

pub fn aspect_ratio_dimensions(ratio: &str) -> (u32, u32) {
    match ratio {
        "9:16" => (1080, 1920),
        "1:1" => (1080, 1080),
        "4:3" => (1440, 1080),
        "3:4" => (1080, 1440),
        "2.35:1" => (2560, 1088),
        _ => (1920, 1080),
    }
}

pub fn create_empty_project_json(id: &str, name: &str, aspect_ratio: &str, fps: u32) -> Value {
    let ts = now_ms();
    let (width, height) = aspect_ratio_dimensions(aspect_ratio);
    json!({
        "id": id,
        "name": name,
        "schemaVersion": 3,
        "revision": 1,
        "createdAt": ts,
        "updatedAt": ts,
        "settings": {
            "width": width,
            "height": height,
            "fps": fps,
            "aspectRatio": aspect_ratio,
            "backgroundColor": "#05070b",
            "canvasBackground": { "mode": "black", "blurAmount": 28, "color": "#05070b" },
            "sampleRate": 48000,
            "loudnessTargetLufs": -14,
            "proxyEnabled": false,
            "coloristMode": false
        },
        "tracks": [
            { "id": "trk_fx", "name": "Hiệu Ứng (FX)", "type": "effect", "order": 0, "muted": false, "solo": false, "locked": false, "visible": true, "heightPx": 44, "isMain": false },
            { "id": "trk_adj", "name": "Chỉnh Màu (Adj)", "type": "adjustment", "order": 1, "muted": false, "solo": false, "locked": false, "visible": true, "heightPx": 44, "isMain": false },
            { "id": "trk_text", "name": "Chữ & Phụ Đề", "type": "text", "order": 2, "muted": false, "solo": false, "locked": false, "visible": true, "heightPx": 48, "isMain": false },
            { "id": "trk_sticker", "name": "Nhãn Dán", "type": "sticker", "order": 3, "muted": false, "solo": false, "locked": false, "visible": true, "heightPx": 44, "isMain": false },
            { "id": "trk_ovl", "name": "Lớp Phủ (PIP)", "type": "overlay", "order": 4, "muted": false, "solo": false, "locked": false, "visible": true, "heightPx": 56, "isMain": false },
            { "id": "trk_main", "name": "Video Chính", "type": "video", "order": 5, "muted": false, "solo": false, "locked": false, "visible": true, "heightPx": 68, "isMain": true },
            { "id": "trk_audio", "name": "Âm Thanh", "type": "audio", "order": 6, "muted": false, "solo": false, "locked": false, "visible": true, "heightPx": 52, "isMain": false }
        ],
        "clips": {},
        "assets": {},
        "markers": [],
        "inPointUs": null,
        "outPointUs": null
    })
}

struct DbInner {
    conn: Connection,
    undo_cursors: HashMap<String, Option<String>>,
    step_counters: HashMap<String, usize>,
}

/// Crash-proof SQLite WAL persistence + RFC6902 JSON-Patch command-sourced Undo/Redo store.
/// 100% schema-compatible with `packages/engine/src/db.ts`.
pub struct ProjectDatabase {
    inner: Mutex<DbInner>,
}

impl ProjectDatabase {
    pub fn open(db_path: &Path, default_brand_kits: &[Value]) -> Result<Self, DbError> {
        if let Some(parent) = db_path.parent() {
            fs::create_dir_all(parent)?;
        }
        let conn = Connection::open(db_path)?;
        conn.execute_batch(
            "
            PRAGMA journal_mode = WAL;
            PRAGMA synchronous = NORMAL;
            PRAGMA foreign_keys = ON;
            PRAGMA busy_timeout = 5000;

            CREATE TABLE IF NOT EXISTS projects (
              id TEXT PRIMARY KEY,
              name TEXT NOT NULL,
              json_data TEXT NOT NULL,
              updated_at INTEGER NOT NULL,
              cursor_cmd_id TEXT
            );

            CREATE TABLE IF NOT EXISTS commands (
              id TEXT PRIMARY KEY,
              project_id TEXT NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
              parent_id TEXT,
              label TEXT NOT NULL,
              timestamp INTEGER NOT NULL,
              before_json TEXT NOT NULL,
              after_json TEXT NOT NULL,
              patch_forward TEXT,
              patch_inverse TEXT,
              is_snapshot INTEGER NOT NULL DEFAULT 0
            );

            CREATE INDEX IF NOT EXISTS idx_commands_project ON commands(project_id, timestamp);

            CREATE TABLE IF NOT EXISTS cache_entries (
              hash TEXT PRIMARY KEY,
              kind TEXT NOT NULL,
              file_path TEXT NOT NULL,
              bytes INTEGER NOT NULL,
              last_accessed INTEGER NOT NULL
            );

            CREATE TABLE IF NOT EXISTS custom_templates (
              id TEXT PRIMARY KEY,
              name TEXT NOT NULL,
              category_label TEXT NOT NULL,
              aspect_ratio TEXT NOT NULL,
              duration_us INTEGER NOT NULL,
              clip_count INTEGER NOT NULL,
              preview_gradient TEXT NOT NULL,
              json_data TEXT NOT NULL,
              created_at INTEGER NOT NULL
            );

            CREATE TABLE IF NOT EXISTS brand_kits (
              id TEXT PRIMARY KEY,
              name TEXT NOT NULL,
              json_data TEXT NOT NULL,
              updated_at INTEGER NOT NULL
            );
            ",
        )?;

        let bk_count: i64 =
            conn.query_row("SELECT COUNT(*) FROM brand_kits", [], |row| row.get(0))?;
        if bk_count == 0 {
            for kit in default_brand_kits {
                if let (Some(id), Some(name)) = (
                    kit.get("id").and_then(Value::as_str),
                    kit.get("name").and_then(Value::as_str),
                ) {
                    let ts = kit
                        .get("updatedAt")
                        .and_then(Value::as_i64)
                        .unwrap_or_else(now_ms);
                    let json_str = serde_json::to_string(kit)?;
                    conn.execute(
                        "INSERT OR REPLACE INTO brand_kits (id, name, json_data, updated_at) VALUES (?1, ?2, ?3, ?4)",
                        params![id, name, json_str, ts],
                    )?;
                }
            }
        }

        Ok(Self {
            inner: Mutex::new(DbInner {
                conn,
                undo_cursors: HashMap::new(),
                step_counters: HashMap::new(),
            }),
        })
    }

    pub fn list_projects(&self) -> Result<Vec<ProjectSummary>, DbError> {
        let guard = self.inner.lock().map_err(|_| DbError::LockPoisoned)?;
        let mut stmt = guard.conn.prepare(
            "SELECT id, name, json_data, updated_at FROM projects ORDER BY updated_at DESC",
        )?;
        let rows = stmt.query_map([], |row| {
            let id: String = row.get(0)?;
            let name: String = row.get(1)?;
            let json_data: String = row.get(2)?;
            let updated_at: i64 = row.get(3)?;
            Ok((id, name, json_data, updated_at))
        })?;
        let mut out = Vec::new();
        for item in rows {
            let (id, name, json_data, updated_at) = item?;
            let (clip_count, aspect_ratio) = match serde_json::from_str::<Value>(&json_data) {
                Ok(val) => {
                    let clips = val
                        .get("clips")
                        .and_then(Value::as_object)
                        .map_or(0, |m| m.len());
                    let ratio = val
                        .get("settings")
                        .and_then(|s| s.get("aspectRatio"))
                        .and_then(Value::as_str)
                        .unwrap_or("16:9")
                        .to_string();
                    (clips, ratio)
                }
                Err(_) => (0, "16:9".to_string()),
            };
            out.push(ProjectSummary {
                id,
                name,
                updated_at,
                clip_count,
                aspect_ratio,
            });
        }
        Ok(out)
    }

    pub fn get_project(&self, id: &str) -> Result<Option<Value>, DbError> {
        let mut guard = self.inner.lock().map_err(|_| DbError::LockPoisoned)?;
        let row: Option<(String, Option<String>)> = guard
            .conn
            .query_row(
                "SELECT json_data, cursor_cmd_id FROM projects WHERE id = ?1",
                params![id],
                |r| Ok((r.get(0)?, r.get(1)?)),
            )
            .optional()?;
        let Some((json_data, cursor)) = row else {
            return Ok(None);
        };
        guard.undo_cursors.entry(id.to_string()).or_insert(cursor);
        let parsed: Value = serde_json::from_str(&json_data)?;
        Ok(Some(parsed))
    }

    pub fn create_project(
        &self,
        id: &str,
        name: &str,
        aspect_ratio: &str,
        fps: u32,
    ) -> Result<Value, DbError> {
        let project = create_empty_project_json(id, name, aspect_ratio, fps);
        let updated_at = project
            .get("updatedAt")
            .and_then(Value::as_i64)
            .unwrap_or_else(now_ms);
        let json_str = serde_json::to_string(&project)?;

        let mut guard = self.inner.lock().map_err(|_| DbError::LockPoisoned)?;
        guard.conn.execute(
            "INSERT INTO projects (id, name, json_data, updated_at, cursor_cmd_id) VALUES (?1, ?2, ?3, ?4, NULL)",
            params![id, name, json_str, updated_at],
        )?;
        guard.undo_cursors.insert(id.to_string(), None);
        guard.step_counters.insert(id.to_string(), 0);
        Ok(project)
    }

    pub fn delete_project(&self, id: &str) -> Result<bool, DbError> {
        let mut guard = self.inner.lock().map_err(|_| DbError::LockPoisoned)?;
        let changed = guard
            .conn
            .execute("DELETE FROM projects WHERE id = ?1", params![id])?;
        guard.undo_cursors.remove(id);
        guard.step_counters.remove(id);
        Ok(changed > 0)
    }

    pub fn apply_project_snapshot(
        &self,
        project_id: &str,
        label: &str,
        mut next_project: Value,
    ) -> Result<Value, DbError> {
        let mut guard = self.inner.lock().map_err(|_| DbError::LockPoisoned)?;
        let row: Option<(String, Option<String>)> = guard
            .conn
            .query_row(
                "SELECT json_data, cursor_cmd_id FROM projects WHERE id = ?1",
                params![project_id],
                |r| Ok((r.get(0)?, r.get(1)?)),
            )
            .optional()?;
        let Some((current_raw, db_cursor)) = row else {
            return Err(DbError::ProjectNotFound(project_id.to_string()));
        };
        let current: Value = serde_json::from_str(&current_raw)?;
        let next_rev = current
            .get("revision")
            .and_then(Value::as_u64)
            .unwrap_or(1)
            .saturating_add(1);
        let ts = now_ms();
        if let Some(obj) = next_project.as_object_mut() {
            obj.insert("updatedAt".to_string(), json!(ts));
            obj.insert("revision".to_string(), json!(next_rev));
        }
        let name = next_project
            .get("name")
            .and_then(Value::as_str)
            .unwrap_or("Untitled")
            .to_string();
        let after_json = serde_json::to_string(&next_project)?;

        let forward_patch = json_patch::diff(&current, &next_project);
        let inverse_patch = json_patch::diff(&next_project, &current);
        let forward_str = serde_json::to_string(&forward_patch)?;
        let inverse_str = serde_json::to_string(&inverse_patch)?;

        let parent_id = guard
            .undo_cursors
            .get(project_id)
            .cloned()
            .unwrap_or(db_cursor);
        let step_count = guard.step_counters.get(project_id).copied().unwrap_or(0) + 1;
        guard
            .step_counters
            .insert(project_id.to_string(), step_count);
        let is_snapshot = i32::from(step_count.is_multiple_of(SNAPSHOT_INTERVAL));
        let before_col = if is_snapshot == 1 {
            current_raw.as_str()
        } else {
            ""
        };
        let after_col = if is_snapshot == 1 {
            after_json.as_str()
        } else {
            ""
        };
        let short_uid = &Uuid::new_v4().simple().to_string()[..6];
        let cmd_id = format!("cmd_{ts}_{short_uid}");

        let tx = guard.conn.transaction()?;
        tx.execute(
            "INSERT INTO commands
               (id, project_id, parent_id, label, timestamp, before_json, after_json, patch_forward, patch_inverse, is_snapshot)
             VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10)",
            params![
                cmd_id,
                project_id,
                parent_id,
                label,
                ts,
                before_col,
                after_col,
                forward_str,
                inverse_str,
                is_snapshot
            ],
        )?;
        tx.execute(
            "UPDATE projects SET name = ?1, json_data = ?2, updated_at = ?3, cursor_cmd_id = ?4 WHERE id = ?5",
            params![name, after_json, ts, cmd_id, project_id],
        )?;
        tx.commit()?;
        guard
            .undo_cursors
            .insert(project_id.to_string(), Some(cmd_id));
        Ok(next_project)
    }

    pub fn undo(&self, project_id: &str) -> Result<Option<Value>, DbError> {
        let mut guard = self.inner.lock().map_err(|_| DbError::LockPoisoned)?;
        let row: Option<(String, Option<String>)> = guard
            .conn
            .query_row(
                "SELECT json_data, cursor_cmd_id FROM projects WHERE id = ?1",
                params![project_id],
                |r| Ok((r.get(0)?, r.get(1)?)),
            )
            .optional()?;
        let Some((current_raw, db_cursor)) = row else {
            return Ok(None);
        };
        let cursor = guard
            .undo_cursors
            .get(project_id)
            .cloned()
            .unwrap_or(db_cursor);
        let Some(cmd_id) = cursor else {
            return Ok(None);
        };
        let cmd_row: Option<(Option<String>, String, Option<String>)> = guard
            .conn
            .query_row(
                "SELECT parent_id, before_json, patch_inverse FROM commands WHERE id = ?1 AND project_id = ?2",
                params![cmd_id, project_id],
                |r| Ok((r.get(0)?, r.get(1)?, r.get(2)?)),
            )
            .optional()?;
        let Some((parent_id, before_json, patch_inverse)) = cmd_row else {
            return Ok(None);
        };

        let mut restored: Value = if !before_json.is_empty() {
            serde_json::from_str(&before_json)?
        } else if let Some(inv_str) = patch_inverse {
            let mut cur: Value = serde_json::from_str(&current_raw)?;
            let patch: json_patch::Patch = serde_json::from_str(&inv_str)?;
            json_patch::patch(&mut cur, &patch)?;
            cur
        } else {
            return Ok(None);
        };

        let current_val: Value = serde_json::from_str(&current_raw)?;
        let next_rev = current_val
            .get("revision")
            .and_then(Value::as_u64)
            .unwrap_or(1)
            .saturating_add(1);
        let ts = now_ms();
        if let Some(obj) = restored.as_object_mut() {
            obj.insert("updatedAt".to_string(), json!(ts));
            obj.insert("revision".to_string(), json!(next_rev));
        }
        let restored_name = restored
            .get("name")
            .and_then(Value::as_str)
            .unwrap_or("Untitled")
            .to_string();
        let restored_str = serde_json::to_string(&restored)?;
        guard.conn.execute(
            "UPDATE projects SET name = ?1, json_data = ?2, updated_at = ?3, cursor_cmd_id = ?4 WHERE id = ?5",
            params![restored_name, restored_str, ts, parent_id, project_id],
        )?;
        guard.undo_cursors.insert(project_id.to_string(), parent_id);
        Ok(Some(restored))
    }

    pub fn redo(&self, project_id: &str) -> Result<Option<Value>, DbError> {
        let mut guard = self.inner.lock().map_err(|_| DbError::LockPoisoned)?;
        let row: Option<(String, Option<String>)> = guard
            .conn
            .query_row(
                "SELECT json_data, cursor_cmd_id FROM projects WHERE id = ?1",
                params![project_id],
                |r| Ok((r.get(0)?, r.get(1)?)),
            )
            .optional()?;
        let Some((current_raw, db_cursor)) = row else {
            return Ok(None);
        };
        let cursor = guard
            .undo_cursors
            .get(project_id)
            .cloned()
            .unwrap_or(db_cursor);

        let next_row: Option<(String, String, Option<String>)> = if let Some(cid) = cursor {
            guard
                .conn
                .query_row(
                    "SELECT id, after_json, patch_forward FROM commands WHERE project_id = ?1 AND parent_id = ?2 ORDER BY timestamp DESC LIMIT 1",
                    params![project_id, cid],
                    |r| Ok((r.get(0)?, r.get(1)?, r.get(2)?)),
                )
                .optional()?
        } else {
            guard
                .conn
                .query_row(
                    "SELECT id, after_json, patch_forward FROM commands WHERE project_id = ?1 AND parent_id IS NULL ORDER BY timestamp DESC LIMIT 1",
                    params![project_id],
                    |r| Ok((r.get(0)?, r.get(1)?, r.get(2)?)),
                )
                .optional()?
        };

        let Some((next_id, after_json, patch_forward)) = next_row else {
            return Ok(None);
        };
        let mut restored: Value = if !after_json.is_empty() {
            serde_json::from_str(&after_json)?
        } else if let Some(fwd_str) = patch_forward {
            let mut cur: Value = serde_json::from_str(&current_raw)?;
            let patch: json_patch::Patch = serde_json::from_str(&fwd_str)?;
            json_patch::patch(&mut cur, &patch)?;
            cur
        } else {
            return Ok(None);
        };

        let current_val: Value = serde_json::from_str(&current_raw)?;
        let next_rev = current_val
            .get("revision")
            .and_then(Value::as_u64)
            .unwrap_or(1)
            .saturating_add(1);
        let ts = now_ms();
        if let Some(obj) = restored.as_object_mut() {
            obj.insert("updatedAt".to_string(), json!(ts));
            obj.insert("revision".to_string(), json!(next_rev));
        }
        let restored_name = restored
            .get("name")
            .and_then(Value::as_str)
            .unwrap_or("Untitled")
            .to_string();
        let restored_str = serde_json::to_string(&restored)?;
        guard.conn.execute(
            "UPDATE projects SET name = ?1, json_data = ?2, updated_at = ?3, cursor_cmd_id = ?4 WHERE id = ?5",
            params![restored_name, restored_str, ts, next_id, project_id],
        )?;
        guard
            .undo_cursors
            .insert(project_id.to_string(), Some(next_id));
        Ok(Some(restored))
    }

    pub fn get_history(&self, project_id: &str) -> Result<Vec<CommandHistoryEntry>, DbError> {
        let guard = self.inner.lock().map_err(|_| DbError::LockPoisoned)?;
        let active_cursor: Option<String> = guard
            .conn
            .query_row(
                "SELECT cursor_cmd_id FROM projects WHERE id = ?1",
                params![project_id],
                |r| r.get(0),
            )
            .optional()?
            .flatten();
        let mut stmt = guard.conn.prepare(
            "SELECT id, parent_id, label, timestamp FROM commands WHERE project_id = ?1 ORDER BY timestamp ASC",
        )?;
        let rows = stmt.query_map(params![project_id], |r| {
            let id: String = r.get(0)?;
            let parent_id: Option<String> = r.get(1)?;
            let label: String = r.get(2)?;
            let timestamp: i64 = r.get(3)?;
            let active = active_cursor.as_deref() == Some(id.as_str());
            Ok(CommandHistoryEntry {
                id,
                parent_id,
                label,
                timestamp,
                active,
            })
        })?;
        let mut out = Vec::new();
        for item in rows {
            out.push(item?);
        }
        Ok(out)
    }

    pub fn list_brand_kits(&self) -> Result<Vec<Value>, DbError> {
        let guard = self.inner.lock().map_err(|_| DbError::LockPoisoned)?;
        let mut stmt = guard
            .conn
            .prepare("SELECT json_data FROM brand_kits ORDER BY updated_at DESC")?;
        let rows = stmt.query_map([], |r| r.get::<_, String>(0))?;
        let mut out = Vec::new();
        for item in rows {
            if let Ok(val) = serde_json::from_str::<Value>(&item?) {
                out.push(val);
            }
        }
        Ok(out)
    }

    pub fn save_brand_kit(&self, mut kit: Value) -> Result<Value, DbError> {
        let ts = now_ms();
        let id = kit
            .get("id")
            .and_then(Value::as_str)
            .map(str::trim)
            .filter(|s| !s.is_empty())
            .map(ToString::to_string)
            .unwrap_or_else(|| format!("bk_{ts}"));
        let name = kit
            .get("name")
            .and_then(Value::as_str)
            .map(str::trim)
            .filter(|s| !s.is_empty())
            .unwrap_or("Custom Brand Kit")
            .to_string();
        if let Some(obj) = kit.as_object_mut() {
            obj.insert("id".to_string(), json!(id));
            obj.insert("name".to_string(), json!(name));
            obj.insert("updatedAt".to_string(), json!(ts));
        }
        let json_str = serde_json::to_string(&kit)?;
        let guard = self.inner.lock().map_err(|_| DbError::LockPoisoned)?;
        guard.conn.execute(
            "INSERT OR REPLACE INTO brand_kits (id, name, json_data, updated_at) VALUES (?1, ?2, ?3, ?4)",
            params![id, name, json_str, ts],
        )?;
        Ok(kit)
    }

    pub fn delete_brand_kit(&self, id: &str) -> Result<bool, DbError> {
        let guard = self.inner.lock().map_err(|_| DbError::LockPoisoned)?;
        let changed = guard
            .conn
            .execute("DELETE FROM brand_kits WHERE id = ?1", params![id])?;
        Ok(changed > 0)
    }
}
