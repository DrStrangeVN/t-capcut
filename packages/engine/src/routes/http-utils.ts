import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import type { MediaAsset, Project } from '@t-capcut/schema';
import type { ProjectDatabase } from '../db.js';
import type { ExportProgressEvent, ExportResult, WysiwygPipeSession } from '../exporter.js';
import type { HeadlessRenderRequestOptions } from '../mcp/types.js';
import type { ExportContentCacheManager } from '../export-cache-v12.js';
import type { FootageCutJobManager } from '../footage-finder.js';
import type { WatchFolderManager } from '../watch-folder.js';
import type { WirelessLanImportManager } from '../v11-synth-wireless.js';

export const MIME_MAP: Record<string, string> = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'application/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.gif': 'image/gif',
  '.webp': 'image/webp',
  '.mp4': 'video/mp4',
  '.mov': 'video/quicktime',
  '.webm': 'video/webm',
  '.mp3': 'audio/mpeg',
  '.m4a': 'audio/mp4',
  '.wav': 'audio/wav',
  '.cube': 'text/plain; charset=utf-8',
};

export const LOCAL_ORIGIN_RE = /^https?:\/\/(localhost|127\.0\.0\.1)(:\d+)?$/;

export function corsHeadersFor(req: http.IncomingMessage): Record<string, string> {
  const origin = req.headers.origin;
  if (origin && LOCAL_ORIGIN_RE.test(origin)) {
    return {
      'Access-Control-Allow-Origin': origin,
      Vary: 'Origin',
      'Access-Control-Allow-Headers': 'Content-Type, X-TCapCut-Token, Authorization, Mcp-Session-Id, X-MCP-Client',
      'Access-Control-Allow-Methods': 'GET, HEAD, POST, PUT, DELETE, OPTIONS',
    };
  }
  return {};
}

// eslint-disable-next-line @typescript-eslint/no-explicit-any
export async function readJsonBody<T = Record<string, any>>(req: http.IncomingMessage, maxBytes=Infinity): Promise<T> {
  const chunks: Buffer[] = [];
  let size = 0;
  for await (const chunk of req) {
    size += Buffer.byteLength(chunk);
    if (size > maxBytes) throw new RangeError('JSON payload too large');
    chunks.push(Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk));
  }
  const text = Buffer.concat(chunks).toString('utf8');
  return (text ? JSON.parse(text) : {}) as T;
}

export async function readRawBuffer(req: http.IncomingMessage): Promise<Buffer> {
  const chunks: Buffer[] = [];
  for await (const chunk of req) {
    chunks.push(Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk));
  }
  return Buffer.concat(chunks);
}

export function sendJson(req: http.IncomingMessage, res: http.ServerResponse, status: number, payload: unknown): void {
  const body = JSON.stringify(payload);
  res.writeHead(status, {
    'Content-Type': 'application/json; charset=utf-8',
    ...corsHeadersFor(req),
  });
  res.end(body);
}

export function serveMediaWithRange(req: http.IncomingMessage, res: http.ServerResponse, filePath: string): void {
  if (!fs.existsSync(filePath)) {
    sendJson(req, res, 404, { error: 'File not found' });
    return;
  }
  const stat = fs.statSync(filePath);
  const ext = path.extname(filePath).toLowerCase();
  const contentType = MIME_MAP[ext] ?? 'application/octet-stream';
  const range = req.headers.range;
  const cors = corsHeadersFor(req);
  const isHead = req.method === 'HEAD';
  if (!range) {
    res.writeHead(200, {
      'Content-Type': contentType,
      'Content-Length': stat.size,
      'Accept-Ranges': 'bytes',
      'Cache-Control': 'public, max-age=3600',
      ...cors,
    });
    if (isHead) {
      res.end();
      return;
    }
    fs.createReadStream(filePath).pipe(res);
    return;
  }
  const [startRaw = '', endRaw = ''] = range.replace(/bytes=/, '').split('-');
  let start = 0;
  let end = stat.size - 1;
  if (startRaw === '' && endRaw !== '') {
    const suffix = Number.parseInt(endRaw, 10);
    if (!Number.isFinite(suffix) || suffix <= 0) {
      res.writeHead(416, { 'Content-Range': `bytes */${stat.size}`, ...cors });
      res.end();
      return;
    }
    start = Math.max(0, stat.size - suffix);
  } else {
    start = Number.parseInt(startRaw, 10) || 0;
    end = endRaw ? Math.min(stat.size - 1, Number.parseInt(endRaw, 10)) : stat.size - 1;
  }
  if (start >= stat.size || start > end) {
    res.writeHead(416, { 'Content-Range': `bytes */${stat.size}`, ...cors });
    res.end();
    return;
  }
  res.writeHead(206, {
    'Content-Range': `bytes ${start}-${end}/${stat.size}`,
    'Accept-Ranges': 'bytes',
    'Content-Length': end - start + 1,
    'Content-Type': contentType,
    'Cache-Control': 'public, max-age=3600',
    ...cors,
  });
  if (isHead) {
    res.end();
    return;
  }
  fs.createReadStream(filePath, { start, end }).pipe(res);
}

export type ExportJobListener = (event: string, data: unknown) => void;

export interface ExportJobRecord {
  id: string;
  status: 'running' | 'done' | 'error' | 'cancelled';
  progress: ExportProgressEvent;
  abortController: AbortController;
  listeners: Set<ExportJobListener>;
  pipeSession?: WysiwygPipeSession;
  pipeInputFormat?: 'rgba' | 'h264';
  attachPipe?: (inputFormat: 'rgba' | 'h264') => { inputFormat: 'rgba' | 'h264'; outputPath: string };
  result?: ExportResult;
  error?: string;
}

export interface ServerRouteContext {
  db: ProjectDatabase;
  projectRoot: string;
  dataDir: string;
  cacheDir: string;
  mediaDir: string;
  exportsDir: string;
  modelsDir: string;
  lutsDir: string;
  tempDir: string;
  presetsAssetsDir: string;
  registeredAssets: Map<string, MediaAsset>;
  exportJobs: Map<string, ExportJobRecord>;
  broadcastStudioEvent: (event: string, data: unknown) => void;
  emitJobEvent: (job: ExportJobRecord, event: string, data: unknown) => void;
  resolveAssetVariantPath: (assetId: string, variant: string) => string | null;
  isAllowedStreamPath: (candidatePath: string) => boolean;
  renderProjectHeadless: (project: Project, options: HeadlessRenderRequestOptions) => Promise<ExportResult>;
  watchFolders: WatchFolderManager;
  wireless: WirelessLanImportManager;
  footageJobs: FootageCutJobManager;
  exportCache: ExportContentCacheManager;
  voiceAbortControllers: Map<string, AbortController>;
}
