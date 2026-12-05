import type {
  BrandKitRecord,
  ChatCutPlan,
  CustomTemplateRecord,
  MediaAsset,
  Project,
  RetentionAuditReport,
  ScriptSceneSpec,
  TranscriptSegment,
} from '@t-capcut/schema';

export const API_BASE =
  (typeof window !== 'undefined' && (window as unknown as { __TCAPCUT_API__?: string }).__TCAPCUT_API__) ||
  '';

export function getSessionToken(): string {
  if (typeof window !== 'undefined') {
    const winTok = (window as unknown as { __TCAPCUT_TOKEN__?: string }).__TCAPCUT_TOKEN__;
    if (winTok) return winTok;
  }
  const envTok = (import.meta as unknown as { env?: Record<string, string> }).env?.VITE_TCAPCUT_TOKEN;
  return envTok || '';
}

export function authHeaders(extra?: HeadersInit): HeadersInit {
  const token = getSessionToken();
  return {
    ...(token ? { 'X-TCapCut-Token': token } : {}),
    ...(extra ?? {}),
  };
}

export function assetMediaUrl(
  assetId: string,
  variant: 'source' | 'proxy' | 'mask' | 'strip' | 'waveform' = 'source'
): string {
  const token = getSessionToken();
  const tokParam = token ? `&token=${encodeURIComponent(token)}` : '';
  return `${API_BASE}/api/media/asset/${encodeURIComponent(assetId)}?variant=${variant}${tokParam}`;
}

export function mediaStreamUrl(filePath: string): string {
  const token = getSessionToken();
  const tokParam = token ? `&token=${encodeURIComponent(token)}` : '';
  return `${API_BASE}/api/media/stream?path=${encodeURIComponent(filePath)}${tokParam}`;
}

export function presetAudioStreamUrl(filename: string): string {
  const token = getSessionToken();
  const tokParam = token ? `?token=${encodeURIComponent(token)}` : '';
  return `${API_BASE}/api/presets/audio/${encodeURIComponent(filename)}${tokParam}`;
}

export function presetFontUrl(filename: string): string {
  const token = getSessionToken();
  const tokParam = token ? `?token=${encodeURIComponent(token)}` : '';
  return `${API_BASE}/api/presets/font/${encodeURIComponent(filename)}${tokParam}`;
}

export function presetStickerUrl(filename: string): string {
  const token = getSessionToken();
  const tokParam = token ? `?token=${encodeURIComponent(token)}` : '';
  return `${API_BASE}/api/presets/sticker/${encodeURIComponent(filename)}${tokParam}`;
}

async function reqJson<T>(url: string, init?: RequestInit): Promise<T> {
  const res = await fetch(`${API_BASE}${url}`, {
    ...init,
    headers: {
      'Content-Type': 'application/json',
      ...authHeaders(init?.headers),
    },
  });
  const data = await res.json();
  if (!res.ok) {
    throw new Error((data as { error?: string }).error || `Request failed: ${res.status}`);
  }
  return data as T;
}

export interface EngineHealth {
  ok: boolean;
  version: string;
  dataDir: string;
  ai: {
    visionAvailable: boolean;
    appleSpeechAvailable?: boolean;
    whisperCliPath: string | null;
    whisperModelPath: string | null;
    parakeetCliPath: string | null;
    rnnoiseModelPath?: string | null;
    ffmpegAvailable?: boolean;
    ffprobeAvailable?: boolean;
  };
}

export interface HistoryItem {
  id: string;
  parentId: string | null;
  label: string;
  timestamp: number;
  isCurrent: boolean;
}

export interface ExportProgressPayload {
  percent: number;
  outTimeUs: number;
  fps: number;
  speed: string;
  totalSizeBytes: number;
}

export interface ChatCutLlmConfig {
  provider: 'ollama' | 'openai' | 'gemini' | 'claude';
  endpoint?: string;
  model?: string;
  apiKey?: string;
}

export const engineApi = {
  health: () => reqJson<EngineHealth>('/api/health'),
  listProjects: () =>
    reqJson<{ projects: Array<{ id: string; name: string; updatedAt: number; clipCount: number; aspectRatio: string }> }>(
      '/api/projects'
    ),
  createProject: (name: string) =>
    reqJson<{ project: Project }>('/api/projects', { method: 'POST', body: JSON.stringify({ name }) }),
  getProject: (id: string) =>
    reqJson<{ project: Project; history: HistoryItem[] }>(`/api/projects/${encodeURIComponent(id)}`),
  mutateProject: (id: string, label: string, project: Project) =>
    reqJson<{ project: Project; history: HistoryItem[] }>(`/api/projects/${encodeURIComponent(id)}/mutate`, {
      method: 'POST',
      body: JSON.stringify({ label, project }),
    }),
  undo: (id: string) =>
    reqJson<{ project: Project; undoneLabel: string | null; history: HistoryItem[] }>(
      `/api/projects/${encodeURIComponent(id)}/undo`,
      { method: 'POST', body: '{}' }
    ),
  redo: (id: string) =>
    reqJson<{ project: Project; redoneLabel: string | null; history: HistoryItem[] }>(
      `/api/projects/${encodeURIComponent(id)}/redo`,
      { method: 'POST', body: '{}' }
    ),
  jumpToCommand: (id: string, commandId: string) =>
    reqJson<{ project: Project; history: HistoryItem[] }>(`/api/projects/${encodeURIComponent(id)}/jump`, {
      method: 'POST',
      body: JSON.stringify({ commandId }),
    }),
  createSampleMedia: () => reqJson<{ asset: MediaAsset }>('/api/media/sample', { method: 'POST', body: '{}' }),
  uploadMedia: async (file: File): Promise<{ asset: MediaAsset }> => {
    const res = await fetch(`${API_BASE}/api/media/upload?name=${encodeURIComponent(file.name)}`, {
      method: 'POST',
      headers: authHeaders(),
      body: file,
    });
    const data = await res.json();
    if (!res.ok) throw new Error((data as { error?: string }).error || 'Upload failed');
    return data as { asset: MediaAsset };
  },
  importMediaPath: (filePath: string, generateProxy = true) =>
    reqJson<{ asset: MediaAsset }>('/api/media/import-path', {
      method: 'POST',
      body: JSON.stringify({ path: filePath, generateProxy }),
    }),
  generateProxy: (projectId: string, assetId: string) =>
    reqJson<{ proxyPath: string; project: Project }>('/api/media/proxy', {
      method: 'POST',
      body: JSON.stringify({ projectId, assetId }),
    }),
  createFreezeFrame: (projectId: string, assetId: string, sourceTimeUs: number) =>
    reqJson<{ asset: MediaAsset }>('/api/media/freeze-frame', {
      method: 'POST',
      body: JSON.stringify({ projectId, assetId, sourceTimeUs }),
    }),
  uploadLut: (content: string, id?: string) =>
    reqJson<{ id: string; title: string; size: number; filePath: string; data: number[] }>('/api/luts/upload', {
      method: 'POST',
      body: JSON.stringify({ id, content }),
    }),
  getLut: (lutId: string) =>
    reqJson<{ id: string; title: string; size: number; filePath: string; data: number[] }>(
      `/api/luts/${encodeURIComponent(lutId)}`
    ),
  getBuiltinLut: (lutId: string) =>
    reqJson<{ id: string; title: string; size: number; filePath: string; data: number[] }>(
      `/api/presets/luts/${encodeURIComponent(lutId)}`
    ),
  addBuiltinAudio: (presetId: string) =>
    reqJson<{ asset: MediaAsset }>('/api/presets/audio/add', {
      method: 'POST',
      body: JSON.stringify({ presetId }),
    }),
  importLocalPack: (pack: {
    packName?: string;
    luts?: Array<{ id?: string; filename?: string; content: string }>;
    audioFiles?: Array<{ filename: string; base64: string }>;
  }) =>
    reqJson<{
      ok: boolean;
      packName: string;
      importedLuts: Array<{ id: string; title: string; size: number; filePath: string; data: number[] }>;
      importedAudio: MediaAsset[];
    }>('/api/presets/import-pack', {
      method: 'POST',
      body: JSON.stringify(pack),
    }),
  revealInFinder: (filePath: string) =>
    reqJson<{ ok: boolean }>('/api/system/reveal', {
      method: 'POST',
      body: JSON.stringify({ path: filePath }),
    }),
  getSystemFonts: () => reqJson<{ fonts: string[] }>('/api/system/fonts'),
  generateTtsVoiceover: (text: string, language: 'vi' | 'en' = 'vi', voice?: string) =>
    reqJson<{ asset: MediaAsset; segment: TranscriptSegment }>('/api/ai/tts', {
      method: 'POST',
      body: JSON.stringify({ text, language, voice }),
    }),
  smartRemixMusic: (assetId: string, targetDurationUs: number, outroStartUs?: number) =>
    reqJson<{ asset: MediaAsset }>('/api/audio/smart-remix', {
      method: 'POST',
      body: JSON.stringify({ assetId, targetDurationUs, outroStartUs }),
    }),
  scanLocalCapCutDrafts: (customDir?: string) =>
    reqJson<{ drafts: Array<{ name: string; draftPath: string; modifiedAt: number; source?: string; clipCount?: number }> }>(
      customDir ? `/api/interop/scan-capcut-local?dir=${encodeURIComponent(customDir)}` : '/api/interop/scan-capcut-local'
    ),
  syncLocalCapCutVault: (dir?: string) =>
    reqJson<{
      scannedDirs: string[];
      syncedLuts: Array<{ id: string; title: string; filename: string; filePath: string; size: number; previewGradient: string }>;
      skippedExistingLuts: number;
      foundLocalFonts: number;
      foundLocalWordArts: number;
      foundLocalDrafts: number;
    }>('/api/capcut/sync-local-vault', {
      method: 'POST',
      body: JSON.stringify({ dir }),
    }),
  importCapCutTemplateUrl: (url: string) =>
    reqJson<{
      template: import('@t-capcut/presets').VideoTemplatePreset;
      sourceUrl: string;
      useCount: number;
    }>('/api/capcut/import-template-url', {
      method: 'POST',
      body: JSON.stringify({ url }),
    }),
  importLocalCapCutDraftPath: (draftPath: string) =>
    reqJson<{ project: Project; report?: Record<string, unknown> }>('/api/interop/import-path-draft', {
      method: 'POST',
      body: JSON.stringify({ draftPath }),
    }),
  importUniversalFile: (filename: string, contentBase64: string) =>
    reqJson<{
      kind: 'project' | 'lottie';
      project?: Project;
      report?: {
        compatibilityPct: number;
        mappedItems: string[];
        fallbackItems: string[];
        missingMediaSlots: Array<{ slotIndex: number; clipId: string; originalPath: string; label: string; durationUs: number }>;
      };
      lottieJson?: string;
      name?: string;
    }>('/api/interop/import-universal', {
      method: 'POST',
      body: JSON.stringify({ filename, contentBase64 }),
    }),
  exportTemplatePack: (projectId: string, templateName?: string) =>
    reqJson<{ filename: string; contentBase64: string }>('/api/templates/export-pack', {
      method: 'POST',
      body: JSON.stringify({ projectId, templateName }),
    }),
  downloadWhisperModel: (variant: 'tiny' | 'base' = 'tiny') =>
    reqJson<{ modelPath: string; bytes: number }>('/api/ai/download-whisper', {
      method: 'POST',
      body: JSON.stringify({ variant }),
    }),
  importCapCutDraft: (draft: unknown, projectId?: string) =>
    reqJson<{ project: Project }>('/api/interop/import-capcut', {
      method: 'POST',
      body: JSON.stringify({ draft, projectId }),
    }),
  batchExport: (jobs: Array<{ projectId: string; options: Record<string, unknown> }>) =>
    reqJson<{ results: Array<{ projectId: string; name: string; outputPath: string; durationMs: number; fileSizeBytes: number }> }>(
      '/api/export/batch',
      { method: 'POST', body: JSON.stringify({ jobs }) }
    ),
  analyzeAi: <T = Record<string, unknown>>(
    projectId: string,
    assetId: string,
    task:
      | 'silence'
      | 'scenes'
      | 'beats'
      | 'transcribe'
      | 'matting'
      | 'object-matting'
      | 'face-track'
      | 'highlights'
      | 'remove-fillers'
      | 'stabilize'
      | 'upscale'
      | 'stem-separate',
    language = 'vi',
    extra?: { normX?: number; normY?: number }
  ) =>
    reqJson<T>('/api/ai/analyze', {
      method: 'POST',
      body: JSON.stringify({ projectId, assetId, task, language, ...extra }),
    }),
  openWysiwygFramePipeSocket: async (
    jobId: string
  ): Promise<{ sendFrame: (rgba: Uint8Array) => Promise<void>; close: () => void } | null> => {
    try {
      const loc = window.location;
      const proto = loc.protocol === 'https:' ? 'wss:' : 'ws:';
      const token = getSessionToken();
      const baseOrigin = API_BASE ? API_BASE.replace(/^http/, 'ws') : `${proto}//${loc.host}`;
      const wsUrl = `${baseOrigin}/ws/export/${encodeURIComponent(jobId)}${token ? `?token=${encodeURIComponent(token)}` : ''}`;
      const ws = new WebSocket(wsUrl);
      ws.binaryType = 'arraybuffer';
      await new Promise<void>((resolve, reject) => {
        const timer = setTimeout(() => reject(new Error('WS timeout')), 1500);
        ws.onopen = () => {
          clearTimeout(timer);
          resolve();
        };
        ws.onerror = () => {
          clearTimeout(timer);
          reject(new Error('WS error'));
        };
      });
      const ackQueue: Array<() => void> = [];
      ws.onmessage = () => {
        ackQueue.shift()?.();
      };
      return {
        sendFrame: (rgba: Uint8Array) =>
          new Promise<void>((resolve, reject) => {
            if (ws.readyState !== WebSocket.OPEN) {
              reject(new Error('WS closed'));
              return;
            }
            ackQueue.push(resolve);
            ws.send(rgba);
          }),
        close: () => {
          try {
            ws.close();
          } catch {
            // ignore
          }
        },
      };
    } catch {
      return null;
    }
  },
  prerenderClip: (projectId: string, clipId: string) =>
    reqJson<{ hash: string; filePath: string; cacheHit: boolean; project: Project }>('/api/prerender', {
      method: 'POST',
      body: JSON.stringify({ projectId, clipId }),
    }),
  startExport: (projectId: string, options: Record<string, unknown>) =>
    reqJson<{ jobId: string; outputPath: string; mode: string }>('/api/export/start', {
      method: 'POST',
      body: JSON.stringify({ projectId, options }),
    }),
  sendWysiwygFrame: async (jobId: string, rgba: Uint8Array): Promise<void> => {
    const res = await fetch(`${API_BASE}/api/export/${encodeURIComponent(jobId)}/frames`, {
      method: 'POST',
      headers: authHeaders({ 'Content-Type': 'application/octet-stream' }),
      body: rgba.buffer.slice(rgba.byteOffset, rgba.byteOffset + rgba.byteLength) as ArrayBuffer,
    });
    if (!res.ok) throw new Error(`WYSIWYG frame upload failed: ${res.status}`);
  },
  finishWysiwygFrames: (jobId: string) =>
    reqJson<{ result: { outputPath: string; modeUsed: string; durationMs: number; fileSizeBytes: number } }>(
      `/api/export/${encodeURIComponent(jobId)}/finish-frames`,
      { method: 'POST', body: '{}' }
    ),
  cancelExport: (jobId: string) =>
    reqJson<{ cancelled: boolean }>(`/api/export/${encodeURIComponent(jobId)}/cancel`, {
      method: 'POST',
      body: '{}',
    }),
  subscribeExportEvents: (
    jobId: string,
    handlers: {
      onProgress?: (ev: ExportProgressPayload) => void;
      onDone?: (result: { outputPath: string; modeUsed: string; durationMs: number; fileSizeBytes: number }) => void;
      onError?: (message: string) => void;
      onCancelled?: () => void;
    }
  ): (() => void) => {
    const token = getSessionToken();
    const tokParam = token ? `?token=${encodeURIComponent(token)}` : '';
    const es = new EventSource(`${API_BASE}/api/export/${encodeURIComponent(jobId)}/events${tokParam}`);
    es.addEventListener('progress', (e) => {
      handlers.onProgress?.(JSON.parse((e as MessageEvent).data) as ExportProgressPayload);
    });
    es.addEventListener('done', (e) => {
      const payload = JSON.parse((e as MessageEvent).data) as {
        result: { outputPath: string; modeUsed: string; durationMs: number; fileSizeBytes: number };
      };
      handlers.onDone?.(payload.result);
      es.close();
    });
    es.addEventListener('error', (e) => {
      const dataStr = (e as MessageEvent).data;
      if (dataStr) {
        try {
          const parsed = JSON.parse(dataStr) as { error?: string };
          handlers.onError?.(parsed.error || 'Export error');
        } catch {
          handlers.onError?.('Export stream error');
        }
        es.close();
      }
    });
    es.addEventListener('cancelled', () => {
      handlers.onCancelled?.();
      es.close();
    });
    return () => es.close();
  },
  exportVideo: (projectId: string, options: Record<string, unknown>) =>
    reqJson<{
      result: {
        outputPath: string;
        modeUsed: string;
        durationMs: number;
        fileSizeBytes: number;
        losslessSpansCount?: number;
      };
    }>('/api/export', { method: 'POST', body: JSON.stringify({ projectId, options }) }),
  exportInterop: (projectId: string, format: 'capcut' | 'fcpxml' | 'otio') =>
    reqJson<{ filename: string; content: string }>('/api/interop/export', {
      method: 'POST',
      body: JSON.stringify({ projectId, format }),
    }),
  parseCubeLut: (content: string) =>
    reqJson<{ title: string; size: number; data: number[] }>('/api/interop/parse-lut', {
      method: 'POST',
      body: JSON.stringify({ content }),
    }),
  parseSrt: (content: string) =>
    reqJson<{ segments: TranscriptSegment[] }>('/api/interop/parse-srt', {
      method: 'POST',
      body: JSON.stringify({ content }),
    }),
  planChatCut: (
    projectId: string,
    prompt: string,
    options?: { selectedClipId?: string | null; llmConfig?: ChatCutLlmConfig | null }
  ) =>
    reqJson<{ plan: ChatCutPlan }>('/api/chatcut/plan', {
      method: 'POST',
      body: JSON.stringify({ projectId, prompt, ...options }),
    }),
  applyChatCut: (projectId: string, plan: ChatCutPlan) =>
    reqJson<{ project: Project; history: HistoryItem[] }>('/api/chatcut/apply', {
      method: 'POST',
      body: JSON.stringify({ projectId, plan }),
    }),
  // === v6.0 + v7.0 Studio SSE, MCP Hub, Brand Kits, Quick Create, Script-to-Video & Retention Audit ===
  subscribeStudioEvents: (handlers: {
    onProjectUpdated?: (payload: { projectId: string; label: string; source: string; project: Project }) => void;
    onMcpActivity?: (payload: { logs: Array<{ id: string; timestamp: number; client: string; method: string; toolName?: string; ok: boolean; durationMs: number; summary: string }> }) => void;
    onConnected?: (payload: { port: number; mcpUrl: string }) => void;
  }): (() => void) => {
    const token = getSessionToken();
    const tokParam = token ? `?token=${encodeURIComponent(token)}` : '';
    const es = new EventSource(`${API_BASE}/api/events${tokParam}`);
    es.addEventListener('connected', (e) => {
      try {
        handlers.onConnected?.(JSON.parse((e as MessageEvent).data));
      } catch {
        // ignore
      }
    });
    es.addEventListener('project-updated', (e) => {
      try {
        handlers.onProjectUpdated?.(JSON.parse((e as MessageEvent).data));
      } catch {
        // ignore
      }
    });
    es.addEventListener('mcp_activity', (e) => {
      try {
        handlers.onMcpActivity?.(JSON.parse((e as MessageEvent).data));
      } catch {
        // ignore
      }
    });
    return () => es.close();
  },
  getMcpStatus: () =>
    reqJson<{
      online: boolean;
      version: string;
      port: number;
      mcpUrl: string;
      requireAuth: boolean;
      mcpToken: string;
      toolCount: number;
      tools: Array<{ name: string; title: string; description: string; readOnly: boolean; inputSchema?: Record<string, unknown> }>;
      logs: Array<{ id: string; timestamp: number; client: string; method: string; toolName?: string; ok: boolean; durationMs: number; summary: string }>;
      configs: {
        claudeDesktop: unknown;
        cursorHttp: unknown;
        antigravity: unknown;
        codexToml?: string;
        claudeCodeCli: string;
      };
    }>('/api/mcp/status'),
  updateMcpSettings: (body: { requireAuth?: boolean; rotateToken?: boolean }) =>
    reqJson<{ requireAuth: boolean; mcpToken: string }>('/api/mcp/settings', {
      method: 'POST',
      body: JSON.stringify(body),
    }),
  testMcpCall: (toolName: string, args: Record<string, unknown>) =>
    reqJson<{ result: unknown; logs: Array<{ id: string; timestamp: number; client: string; method: string; toolName?: string; ok: boolean; durationMs: number; summary: string }> }>(
      '/api/mcp/test-call',
      { method: 'POST', body: JSON.stringify({ toolName, args }) }
    ),
  listBrandKits: () => reqJson<{ brandKits: BrandKitRecord[] }>('/api/brand-kits'),
  saveBrandKit: (kit: Partial<BrandKitRecord>) =>
    reqJson<{ brandKit: BrandKitRecord }>('/api/brand-kits', {
      method: 'POST',
      body: JSON.stringify(kit),
    }),
  deleteBrandKit: (id: string) =>
    reqJson<{ deleted: boolean }>(`/api/brand-kits/${encodeURIComponent(id)}`, { method: 'DELETE' }),
  applyBrandKit: (projectId: string, brandKitId: string, opts?: { applyLut?: boolean; includeWatermark?: boolean }) =>
    reqJson<{ project: Project; history: HistoryItem[]; updatedClips: number }>(
      `/api/projects/${encodeURIComponent(projectId)}/apply-brand-kit`,
      { method: 'POST', body: JSON.stringify({ brandKitId, ...opts }) }
    ),
  runRetentionAudit: (projectId: string, autoFix = false) =>
    reqJson<{ report: RetentionAuditReport; project?: Project; history?: HistoryItem[]; scoreBefore?: number }>(
      '/api/ai/retention-audit',
      { method: 'POST', body: JSON.stringify({ projectId, autoFix }) }
    ),
  buildScriptToVideo: (body: {
    projectId?: string;
    projectName?: string;
    scriptText: string;
    aspectRatio?: string;
    language?: 'vi' | 'en';
    generateVoiceover?: boolean;
    lutId?: string;
    musicId?: string;
    captionPresetId?: string;
    brandKitId?: string;
    mediaAssetIds?: string[];
  }) =>
    reqJson<{ project: Project; history: HistoryItem[]; scenes: ScriptSceneSpec[]; voiceoverCount: number; usedFallbackStock: boolean }>(
      '/api/ai/script-to-video',
      { method: 'POST', body: JSON.stringify(body) }
    ),
  quickCreateTemplate: (body: {
    projectId?: string;
    projectName?: string;
    templateId: string;
    assetIds?: string[];
    musicId?: string;
    textOverrides?: Record<number, string>;
    brandKitId?: string;
  }) =>
    reqJson<{ project: Project; history: HistoryItem[] }>('/api/quick-create/template', {
      method: 'POST',
      body: JSON.stringify(body),
    }),
  duplicateProject: (projectId: string, name?: string) =>
    reqJson<{ project: Project }>(`/api/projects/${encodeURIComponent(projectId)}/duplicate`, {
      method: 'POST',
      body: JSON.stringify({ name }),
    }),
  deleteProjectApi: (projectId: string) =>
    reqJson<{ deleted: boolean }>(`/api/projects/${encodeURIComponent(projectId)}`, { method: 'DELETE' }),
  replaceClipMediaApi: (projectId: string, body: { clipId: string; assetId?: string; filePath?: string; sourceStartUs?: number }) =>
    reqJson<{ project: Project; history: HistoryItem[] }>(`/api/projects/${encodeURIComponent(projectId)}/replace-clip-media`, {
      method: 'POST',
      body: JSON.stringify(body),
    }),
  batchEditTextsApi: (projectId: string, edits: Array<{ clipId: string; text?: string; subtitleText?: string }>) =>
    reqJson<{ project: Project; history: HistoryItem[]; updated: number }>(
      `/api/projects/${encodeURIComponent(projectId)}/batch-texts`,
      { method: 'POST', body: JSON.stringify({ edits }) }
    ),
  exportSubtitlesApi: (projectId: string, format: 'srt' | 'vtt') =>
    reqJson<{ format: 'srt' | 'vtt'; content: string }>(
      `/api/projects/${encodeURIComponent(projectId)}/subtitles?format=${format}`
    ),
  listCustomTemplates: () => reqJson<{ templates: CustomTemplateRecord[] }>('/api/templates/custom'),
  saveCustomTemplate: (projectId: string, name: string, categoryLabel?: string) =>
    reqJson<{ template: CustomTemplateRecord }>('/api/templates/custom', {
      method: 'POST',
      body: JSON.stringify({ projectId, name, categoryLabel }),
    }),
  deleteCustomTemplate: (id: string) =>
    reqJson<{ deleted: boolean }>(`/api/templates/custom/${encodeURIComponent(id)}`, { method: 'DELETE' }),
  exportGifOrWebp: (projectId: string, format: 'gif' | 'webp', width = 480, fps = 15, maxDurationSec = 10) =>
    reqJson<{ result: { outputPath: string; modeUsed: string; durationMs: number; fileSizeBytes: number } }>('/api/export/gif-webp', {
      method: 'POST',
      body: JSON.stringify({ projectId, format, width, fps, maxDurationSec }),
    }),
  exportCoverFrame: (projectId: string, timeUs: number) =>
    reqJson<{ result: { outputPath: string; modeUsed: string; durationMs: number; fileSizeBytes: number } }>('/api/export/cover-frame', {
      method: 'POST',
      body: JSON.stringify({ projectId, timeUs }),
    }),
  createDemoPack: () => reqJson<{ assets: MediaAsset[] }>('/api/media/demo-pack', { method: 'POST', body: '{}' }),
  listStockMedia: () => reqJson<{ items: Array<{ id: string; name: string; category: string; categoryLabel: string; durationSec: number; width: number; height: number; filename: string; accent: string }> }>('/api/presets/stock'),
  addStockMedia: (presetId: string) =>
    reqJson<{ asset: MediaAsset }>('/api/presets/stock/add', { method: 'POST', body: JSON.stringify({ presetId }) }),
  uploadVoiceoverRecording: async (blob: Blob, ext = 'webm') => {
    const res = await fetch(`${API_BASE}/api/audio/record-upload?ext=${encodeURIComponent(ext)}`, {
      method: 'POST',
      headers: authHeaders({ 'Content-Type': blob.type || 'application/octet-stream' }),
      body: blob,
    });
    const json = (await res.json()) as { asset?: MediaAsset; error?: string };
    if (!res.ok || !json.asset) throw new Error(json.error || 'Upload voiceover failed');
    return { asset: json.asset };
  },
};
