// language: TypeScript, file: packages/engine/src/mcp/async-jobs.ts, runtime: Node.js 22+, target: T-CapCut Engine
import crypto from 'node:crypto';

export type McpAsyncJobStatus = 'running' | 'done' | 'error' | 'cancelled';

export interface McpAsyncJobSnapshot {
  jobId: string;
  toolName: string;
  client: string;
  status: McpAsyncJobStatus;
  progressPct: number;
  message: string;
  startedAt: number;
  finishedAt: number | null;
  durationMs: number;
  result?: unknown;
  error?: string;
}

interface InternalAsyncJob {
  jobId: string;
  toolName: string;
  client: string;
  status: McpAsyncJobStatus;
  progressPct: number;
  message: string;
  startedAt: number;
  finishedAt: number | null;
  result?: unknown;
  error?: string;
  abortController: AbortController;
}

const MAX_RETAINED_JOBS = 120;

export class McpAsyncJobManager {
  private jobs = new Map<string, InternalAsyncJob>();

  start(
    toolName: string,
    client: string,
    runner: (ctx: {
      signal: AbortSignal;
      updateProgress: (pct: number, message: string) => void;
    }) => Promise<unknown>
  ): McpAsyncJobSnapshot {
    const jobId = `mjob_${Date.now()}_${crypto.randomBytes(4).toString('hex')}`;
    const abortController = new AbortController();
    const record: InternalAsyncJob = {
      jobId,
      toolName,
      client,
      status: 'running',
      progressPct: 1,
      message: `Started ${toolName}`,
      startedAt: Date.now(),
      finishedAt: null,
      abortController,
    };
    this.jobs.set(jobId, record);
    this.prune();

    const updateProgress = (pct: number, message: string) => {
      if (record.status !== 'running') return;
      record.progressPct = Math.max(0, Math.min(99, Math.round(pct)));
      record.message = message;
    };

    void runner({ signal: abortController.signal, updateProgress })
      .then((res) => {
        if (record.status !== 'running') return;
        record.status = 'done';
        record.progressPct = 100;
        record.message = 'Completed';
        record.finishedAt = Date.now();
        record.result = res;
      })
      .catch((err) => {
        if (record.status !== 'running') return;
        record.status = abortController.signal.aborted ? 'cancelled' : 'error';
        record.finishedAt = Date.now();
        record.error = err instanceof Error ? err.message : String(err);
        record.message = record.status === 'cancelled' ? 'Cancelled' : `Failed: ${record.error}`;
      });

    return this.toSnapshot(record);
  }

  get(jobId: string): McpAsyncJobSnapshot | null {
    const rec = this.jobs.get(jobId);
    return rec ? this.toSnapshot(rec) : null;
  }

  list(limit = 30): McpAsyncJobSnapshot[] {
    const capped = Math.max(1, Math.min(MAX_RETAINED_JOBS, limit));
    return Array.from(this.jobs.values())
      .slice(-capped)
      .reverse()
      .map((r) => this.toSnapshot(r));
  }

  cancel(jobId: string): McpAsyncJobSnapshot | null {
    const rec = this.jobs.get(jobId);
    if (!rec) return null;
    if (rec.status === 'running') {
      rec.status = 'cancelled';
      rec.finishedAt = Date.now();
      rec.message = 'Cancelled by MCP client';
      rec.abortController.abort();
    }
    return this.toSnapshot(rec);
  }

  private prune(): void {
    while (this.jobs.size > MAX_RETAINED_JOBS) {
      const oldestKey = this.jobs.keys().next().value;
      if (!oldestKey) break;
      const oldest = this.jobs.get(oldestKey);
      if (oldest?.status === 'running') break;
      this.jobs.delete(oldestKey);
    }
  }

  private toSnapshot(rec: InternalAsyncJob): McpAsyncJobSnapshot {
    const end = rec.finishedAt ?? Date.now();
    return {
      jobId: rec.jobId,
      toolName: rec.toolName,
      client: rec.client,
      status: rec.status,
      progressPct: rec.progressPct,
      message: rec.message,
      startedAt: rec.startedAt,
      finishedAt: rec.finishedAt,
      durationMs: Math.max(0, end - rec.startedAt),
      ...(rec.result !== undefined ? { result: rec.result } : {}),
      ...(rec.error !== undefined ? { error: rec.error } : {}),
    };
  }
}
