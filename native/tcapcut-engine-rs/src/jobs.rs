// language: Rust, file: native/tcapcut-engine-rs/src/jobs.rs, runtime: Tokio/macOS arm64, target: T-CapCut Rust Engine
use std::collections::VecDeque;
use std::future::Future;
use std::sync::Arc;

use serde::Serialize;
use serde_json::Value;
use tokio::sync::RwLock;
use tokio::task::AbortHandle;
use uuid::Uuid;

use crate::db::now_ms;

const MAX_RETAINED_JOBS: usize = 120;

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize)]
#[serde(rename_all = "snake_case")]
pub enum AsyncJobStatus {
    Running,
    Done,
    Error,
    Cancelled,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct AsyncJobSnapshot {
    pub job_id: String,
    pub tool_name: String,
    pub client: String,
    pub status: AsyncJobStatus,
    pub progress_pct: u8,
    pub message: String,
    pub started_at: i64,
    pub finished_at: Option<i64>,
    pub duration_ms: i64,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub result: Option<Value>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub error: Option<String>,
}

struct JobEntry {
    snapshot: AsyncJobSnapshot,
    abort_handle: Option<AbortHandle>,
}

#[derive(Clone, Default)]
pub struct AsyncJobManager {
    jobs: Arc<RwLock<VecDeque<JobEntry>>>,
}

impl AsyncJobManager {
    pub fn new() -> Self {
        Self::default()
    }

    pub async fn spawn_job<F>(&self, tool_name: &str, client: &str, fut: F) -> AsyncJobSnapshot
    where
        F: Future<Output = Result<Value, String>> + Send + 'static,
    {
        let ts = now_ms();
        let short = &Uuid::new_v4().simple().to_string()[..8];
        let job_id = format!("rjob_{ts}_{short}");
        let initial = AsyncJobSnapshot {
            job_id: job_id.clone(),
            tool_name: tool_name.to_string(),
            client: client.to_string(),
            status: AsyncJobStatus::Running,
            progress_pct: 5,
            message: format!("Started {tool_name}"),
            started_at: ts,
            finished_at: None,
            duration_ms: 0,
            result: None,
            error: None,
        };

        let store = Arc::clone(&self.jobs);
        let jid_for_task = job_id.clone();
        let handle = tokio::spawn(async move {
            let outcome = fut.await;
            let end_ts = now_ms();
            let mut guard = store.write().await;
            if let Some(entry) = guard.iter_mut().find(|e| e.snapshot.job_id == jid_for_task) {
                if entry.snapshot.status != AsyncJobStatus::Running {
                    return;
                }
                entry.snapshot.finished_at = Some(end_ts);
                entry.snapshot.duration_ms = (end_ts - entry.snapshot.started_at).max(0);
                entry.abort_handle = None;
                match outcome {
                    Ok(val) => {
                        entry.snapshot.status = AsyncJobStatus::Done;
                        entry.snapshot.progress_pct = 100;
                        entry.snapshot.message = "Completed".to_string();
                        entry.snapshot.result = Some(val);
                    }
                    Err(err_msg) => {
                        entry.snapshot.status = AsyncJobStatus::Error;
                        entry.snapshot.message = format!("Failed: {err_msg}");
                        entry.snapshot.error = Some(err_msg);
                    }
                }
            }
        });

        let mut guard = self.jobs.write().await;
        guard.push_back(JobEntry {
            snapshot: initial.clone(),
            abort_handle: Some(handle.abort_handle()),
        });
        while guard.len() > MAX_RETAINED_JOBS {
            if let Some(pos) = guard
                .iter()
                .position(|e| e.snapshot.status != AsyncJobStatus::Running)
            {
                let _ = guard.remove(pos);
            } else {
                break;
            }
        }
        initial
    }

    pub async fn get(&self, job_id: &str) -> Option<AsyncJobSnapshot> {
        let guard = self.jobs.read().await;
        guard.iter().find(|e| e.snapshot.job_id == job_id).map(|e| {
            let mut snap = e.snapshot.clone();
            if snap.finished_at.is_none() {
                snap.duration_ms = (now_ms() - snap.started_at).max(0);
            }
            snap
        })
    }

    pub async fn list(&self, limit: usize) -> Vec<AsyncJobSnapshot> {
        let guard = self.jobs.read().await;
        let capped = limit.clamp(1, MAX_RETAINED_JOBS);
        guard
            .iter()
            .rev()
            .take(capped)
            .map(|e| {
                let mut snap = e.snapshot.clone();
                if snap.finished_at.is_none() {
                    snap.duration_ms = (now_ms() - snap.started_at).max(0);
                }
                snap
            })
            .collect()
    }

    pub async fn active_count(&self) -> usize {
        let guard = self.jobs.read().await;
        guard
            .iter()
            .filter(|e| e.snapshot.status == AsyncJobStatus::Running)
            .count()
    }

    pub async fn cancel(&self, job_id: &str) -> Option<AsyncJobSnapshot> {
        let mut guard = self.jobs.write().await;
        let entry = guard.iter_mut().find(|e| e.snapshot.job_id == job_id)?;
        if entry.snapshot.status == AsyncJobStatus::Running {
            if let Some(h) = entry.abort_handle.take() {
                h.abort();
            }
            let end_ts = now_ms();
            entry.snapshot.status = AsyncJobStatus::Cancelled;
            entry.snapshot.finished_at = Some(end_ts);
            entry.snapshot.duration_ms = (end_ts - entry.snapshot.started_at).max(0);
            entry.snapshot.message = "Cancelled by MCP client".to_string();
        }
        Some(entry.snapshot.clone())
    }
}
