import type { MediaAsset, Project } from '@t-capcut/schema';
import type { ProjectDatabase } from '../db.js';
import type { ExportResult } from '../exporter.js';
import type { WatchFolderManager } from '../watch-folder.js';
import type { McpAsyncJobManager } from './async-jobs.js';

export interface McpJsonRpcRequest {
  jsonrpc: '2.0';
  id?: string | number | null;
  method: string;
  params?: Record<string, unknown>;
}

export interface McpToolAnnotations {
  title?: string;
  readOnlyHint?: boolean;
  destructiveHint?: boolean;
  idempotentHint?: boolean;
  openWorldHint?: boolean;
}

export interface McpToolDefinition {
  name: string;
  description: string;
  inputSchema: Record<string, unknown>;
  annotations?: McpToolAnnotations;
}

export interface McpCallLogEntry {
  id: string;
  timestamp: number;
  client: string;
  method: string;
  toolName?: string;
  projectId?: string;
  ok: boolean;
  durationMs: number;
  summary: string;
}

export interface HeadlessRenderRequestOptions {
  outputPath?: string;
  codec?: 'h264' | 'hevc' | 'prores';
  tenBitHevc?: boolean;
  width?: number;
  height?: number;
  fps?: number;
  burnSubtitles?: boolean;
  loudnorm?: boolean;
  rangeStartUs?: number | null;
  rangeEndUs?: number | null;
  preferWebCodecs?: boolean;
}

export interface McpCoreOptions {
  db: ProjectDatabase;
  dataDir: string;
  projectRoot: string;
  presetsAssetsDir: string;
  onProjectMutated?: (projectId: string, project: Project, label: string, source: string) => void;
  onAssetRegistered?: (asset: MediaAsset) => void;
  renderProjectHeadless?: (project: Project, options: HeadlessRenderRequestOptions) => Promise<ExportResult>;
  watchFolders?: WatchFolderManager;
}

export interface McpToolContext {
  opts: McpCoreOptions;
  cacheDir: string;
  mediaDir: string;
  exportsDir: string;
  modelsDir: string;
  lutsDir: string;
  tempDir: string;
  requireProject: (projectId: unknown) => Project;
  commitProject: (projectId: string, label: string, next: Project, client: string) => Project;
  registerMediaFile: (filePath: string, assetIdPrefix: string, displayName?: string) => Promise<MediaAsset>;
  asyncJobs: McpAsyncJobManager;
}
