import type { VideoTemplatePreset } from '@t-capcut/presets/templates';
import type {
  AudioRhythmDiagnosisReport,
  BrandKitRecord,
  ChatCutPlan,
  Clip,
  ClonedVoiceRecord,
  CustomTemplateRecord,
  FavoriteCategory,
  FavoriteRecord,
  FootageCutArtifact,
  FootageCutJobRecord,
  FootageCutRange,
  FootageFormatItem,
  FootageHeatmapData,
  FootageProjectRecord,
  FootageSearchResult,
  MediaAsset,
  OtaReleaseInfo,
  Project,
  RecapPlanRecord,
  RecapSentenceAudioMode,
  RecapSnapshotRecord,
  RecapTemplateMode,
  RetentionAuditReport,
  ScriptSceneSpec,
  TranscriptSegment,
  VoiceStudioEngineId,
  VoiceStudioGenerateRequest,
  VoiceStudioVoiceItem,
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

export function presetStockStreamUrl(filename: string): string {
  const token = getSessionToken();
  const tokParam = token ? `?token=${encodeURIComponent(token)}` : '';
  return `${API_BASE}/api/presets/stock/${encodeURIComponent(filename)}${tokParam}`;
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
    whisperCoreMlAvailable?: boolean;
    parakeetCliPath: string | null;
    rnnoiseModelPath?: string | null;
    ffmpegAvailable?: boolean;
    ffprobeAvailable?: boolean;
    headlessWysiwygAvailable?: boolean;
    tts?: {
      edgeTtsBuiltIn: boolean;
      edgeTtsCli: string | null;
      kokoroCli: string | null;
      f5TtsCli: string | null;
      macOsSay: boolean;
    };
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
  createTemplateDemoPack: (sceneIds: string[], category?: string) =>
    reqJson<{ assets: MediaAsset[] }>('/api/media/template-demo-pack', {
      method: 'POST',
      body: JSON.stringify({ sceneIds, category }),
    }),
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
  listTtsVoices: () =>
    reqJson<{
      voices: Array<{ id: string; name: string; language: 'vi' | 'en'; gender: 'female' | 'male'; provider: string; style?: string }>;
      capabilities: { edgeTtsBuiltIn: boolean; edgeTtsCli: string | null; kokoroCli: string | null; f5TtsCli: string | null; macOsSay: boolean };
    }>('/api/ai/tts/voices'),
  generateTtsVoiceover: (
    text: string,
    language: 'vi' | 'en' = 'vi',
    voice?: string,
    extra?: { provider?: string; rate?: string; apiKey?: string; endpoint?: string; model?: string }
  ) =>
    reqJson<{ asset: MediaAsset; segment: TranscriptSegment; providerUsed?: string; voiceUsed?: string; fallbackNotice?: string }>('/api/ai/tts', {
      method: 'POST',
      body: JSON.stringify({ text, language, voice, ...(extra ?? {}) }),
    }),
  searchRoyaltyFreeAudio: (body: { query: string; kind?: 'music' | 'sfx'; provider?: 'openverse' | 'pixabay' | 'freesound'; apiKey?: string; limit?: number }) =>
    reqJson<{
      provider: string;
      items: Array<{ id: string; title: string; artist: string; source: string; license: string; durationSec: number; previewUrl: string; downloadUrl: string; tags: string[]; kind: 'music' | 'sfx' }>;
    }>('/api/audio/search-royalty-free', {
      method: 'POST',
      body: JSON.stringify(body),
    }),
  downloadRemoteAudio: (body: { url: string; title?: string; detectBeatsGrid?: boolean }) =>
    reqJson<{ asset: MediaAsset }>('/api/audio/download-url', {
      method: 'POST',
      body: JSON.stringify(body),
    }),
  importAudioFolder: (folderPath: string, limit = 20, detectBeatsGrid = false) =>
    reqJson<{ folderPath: string; imported: MediaAsset[]; skipped: number }>('/api/audio/import-folder', {
      method: 'POST',
      body: JSON.stringify({ folderPath, limit, detectBeatsGrid }),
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
  listCapCutTrending: (opts?: { locale?: 'vi-vn' | 'en'; q?: string; limit?: number }) => {
    const qs = new URLSearchParams();
    if (opts?.locale) qs.set('locale', opts.locale);
    if (opts?.q) qs.set('q', opts.q);
    if (opts?.limit) qs.set('limit', String(opts.limit));
    const suffix = qs.toString() ? `?${qs.toString()}` : '';
    return reqJson<{
      locale: 'vi-vn' | 'en';
      fetchedAt: number;
      cached: boolean;
      items: Array<{
        id: string;
        title: string;
        url: string;
        durationSec: number;
        slotCount: number;
        useCount: number;
        aspectRatio: import('@t-capcut/presets').VideoTemplatePreset['aspectRatio'];
        category: string;
        coverUrl?: string;
      }>;
    }>(`/api/templates/capcut-trending${suffix}`);
  },
  importExternalJsonTemplate: (data: unknown, filename?: string) =>
    reqJson<{ template: import('@t-capcut/presets').VideoTemplatePreset }>('/api/templates/import-external-json', {
      method: 'POST',
      body: JSON.stringify({ data, filename }),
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
  downloadWhisperModel: (variant: string = 'large-v3-turbo-q5_0', includeCoreMl = true) =>
    reqJson<{ modelPath: string; bytes: number; coreMlPath?: string | null; whisperCliInstalled?: boolean; installHint?: string }>('/api/ai/setup-whisper', {
      method: 'POST',
      body: JSON.stringify({ variant, includeCoreMl }),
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
      const ackQueue: Array<{ resolve: () => void; reject: (err: Error) => void }> = [];
      let closedError: Error | null = null;
      const failPending = (reason: string) => {
        if (!closedError) closedError = new Error(reason);
        while (ackQueue.length > 0) {
          ackQueue.shift()?.reject(closedError);
        }
      };
      ws.onmessage = () => {
        ackQueue.shift()?.resolve();
      };
      ws.onerror = () => {
        failPending('WYSIWYG WebSocket error');
      };
      ws.onclose = () => {
        failPending('WYSIWYG WebSocket closed unexpectedly');
      };
      return {
        sendFrame: (rgba: Uint8Array) =>
          new Promise<void>((resolve, reject) => {
            if (ws.readyState !== WebSocket.OPEN) {
              reject(closedError ?? new Error('WS closed'));
              return;
            }
            ackQueue.push({ resolve, reject });
            try {
              ws.send(rgba);
            } catch (err) {
              ackQueue.pop();
              reject(err instanceof Error ? err : new Error(String(err)));
            }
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
    reqJson<{ jobId: string; outputPath: string; mode: string; inputFormat?: 'rgba' | 'h264' }>('/api/export/start', {
      method: 'POST',
      body: JSON.stringify({ projectId, options }),
    }),
  attachWysiwygPipe: (jobId: string, inputFormat: 'rgba' | 'h264') =>
    reqJson<{ ok: boolean; jobId: string; inputFormat: 'rgba' | 'h264'; outputPath?: string }>(
      `/api/export/${encodeURIComponent(jobId)}/attach-pipe`,
      {
        method: 'POST',
        body: JSON.stringify({ inputFormat }),
      }
    ),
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
  cancelExport: (jobId: string, error?: string) =>
    reqJson<{ cancelled: boolean }>(`/api/export/${encodeURIComponent(jobId)}/cancel`, {
      method: 'POST',
      body: JSON.stringify(error ? { error } : {}),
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
  getMuseMcpStatus: (reveal = false) =>
    reqJson<{
      appSlug: string;
      serverName: string;
      port: number;
      remoteEnabled: boolean;
      permission: 'read_only' | 'safe_control' | 'full';
      maskedToken: string;
      tokenStorage: 'env' | 'file_0600';
      totalToolCount: number;
      allowedToolCount: number;
      allowedToolNames: string[];
      localMuseEndpoint: string;
      tailscalePath: string;
      tailscaleServeCommand: string;
      token?: string;
    }>(reveal ? '/v1/muse-mcp/status?reveal=1' : '/v1/muse-mcp/status'),
  updateMuseMcpConfig: (body: { enabled?: boolean; permission?: 'read_only' | 'safe_control' | 'full' }) =>
    reqJson<{
      appSlug: string;
      serverName: string;
      port: number;
      remoteEnabled: boolean;
      permission: 'read_only' | 'safe_control' | 'full';
      maskedToken: string;
      tokenStorage: 'env' | 'file_0600';
      totalToolCount: number;
      allowedToolCount: number;
      allowedToolNames: string[];
      localMuseEndpoint: string;
      tailscalePath: string;
      tailscaleServeCommand: string;
    }>('/v1/muse-mcp/config', {
      method: 'POST',
      body: JSON.stringify(body),
    }),
  rotateMuseMcpToken: () =>
    reqJson<{
      appSlug: string;
      serverName: string;
      port: number;
      remoteEnabled: boolean;
      permission: 'read_only' | 'safe_control' | 'full';
      maskedToken: string;
      tokenStorage: 'env' | 'file_0600';
      totalToolCount: number;
      allowedToolCount: number;
      allowedToolNames: string[];
      localMuseEndpoint: string;
      tailscalePath: string;
      tailscaleServeCommand: string;
      token?: string;
    }>('/v1/muse-mcp/rotate-token', {
      method: 'POST',
      body: '{}',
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
  listRecipes: () => reqJson<{templates:VideoTemplatePreset[]}>('/api/templates/recipes'),
  saveRecipe: (t:VideoTemplatePreset) => reqJson<{id:string}>('/api/templates/recipes',{method:'POST',body:JSON.stringify(t)}),
  deleteRecipe: (id:string) => reqJson<{deleted:boolean}>('/api/templates/recipes/'+encodeURIComponent(id),{method:'DELETE'}),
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
  // === v8.1 & v9.0 APIs: Headless WYSIWYG, Viral Clipper, Batch Factory, Generative B-Roll ===
  renderHeadlessWysiwyg: (projectId: string, options: Record<string, unknown> = {}) =>
    reqJson<{ result: { outputPath: string; modeUsed: string; durationMs: number; fileSizeBytes: number } }>('/api/export/headless-wysiwyg', {
      method: 'POST',
      body: JSON.stringify({ projectId, options }),
    }),
  analyzeViralClips: (body: {
    projectId?: string;
    assetId?: string;
    filePath?: string;
    language?: string;
    targetCount?: number;
    minDurationSec?: number;
    maxDurationSec?: number;
    llmConfig?: ChatCutLlmConfig | null;
  }) =>
    reqJson<{
      assetId: string;
      asrEngine: string;
      scorerUsed: string;
      candidates: Array<{
        id: string;
        startUs: number;
        endUs: number;
        durationSec: number;
        viralityScore: number;
        breakdown: { hookScore: number; pacingScore: number; emotionScore: number; payoffScore: number };
        title: string;
        hookOverlay: string;
        reason: string;
        transcriptText: string;
        brollKeywords: string[];
      }>;
    }>('/api/ai/viral-clipper/analyze', {
      method: 'POST',
      body: JSON.stringify(body),
    }),
  generateViralShorts: (body: Record<string, unknown>) =>
    reqJson<{
      asrEngine: string;
      scorerUsed: string;
      shorts: Array<{
        candidateId: string;
        projectId: string;
        projectName: string;
        viralityScore: number;
        startSec: number;
        endSec: number;
        speakerKeyframesCount: number;
        captionClipsCount: number;
        brollClipsCount: number;
        exportResult?: { outputPath: string; fileSizeBytes: number; durationMs: number };
      }>;
    }>('/api/ai/viral-clipper/generate', {
      method: 'POST',
      body: JSON.stringify(body),
    }),
  parseBatchCsv: (csvText: string) =>
    reqJson<{ items: Array<Record<string, unknown>>; count: number }>('/api/ai/batch-factory/parse-csv', {
      method: 'POST',
      body: JSON.stringify({ csvText }),
    }),
  runBatchFactory: (body: { csvText?: string; items?: Array<Record<string, unknown>>; defaults?: Record<string, unknown> }) =>
    reqJson<{
      batchId: string;
      total: number;
      succeeded: number;
      failed: number;
      durationMs: number;
      items: Array<{
        index: number;
        ok: boolean;
        projectId?: string;
        projectName: string;
        mode: string;
        voiceoverCount: number;
        retentionScoreBefore?: number;
        retentionScoreAfter?: number;
        exportResult?: { outputPath: string; fileSizeBytes: number };
        error?: string;
      }>;
    }>('/api/ai/batch-factory', {
      method: 'POST',
      body: JSON.stringify(body),
    }),
  listAiMediaProviders: () =>
    reqJson<{
      providers: Array<{
        id: string;
        name: string;
        supports: Array<'image' | 'video'>;
        requiresApiKey: boolean;
        defaultEndpoint: string;
        available: boolean;
        note: string;
      }>;
    }>('/api/ai/media-bridge/providers'),
  generateAiBroll: (body: {
    projectId?: string;
    provider: string;
    mediaType: 'image' | 'video';
    prompt: string;
    negativePrompt?: string;
    aspectRatio?: string;
    durationSec?: number;
    startUs?: number;
    snapToBeat?: boolean;
    insertToTimeline?: boolean;
    apiKey?: string;
    endpoint?: string;
    model?: string;
    comfyWorkflowJson?: Record<string, unknown>;
  }) =>
    reqJson<{
      asset: MediaAsset;
      providerUsed: string;
      mediaType: 'image' | 'video';
      insertedClipId?: string;
      snappedTimeUs?: number;
      project?: Project;
      history?: HistoryItem[];
    }>('/api/ai/media-bridge/generate', {
      method: 'POST',
      body: JSON.stringify(body),
    }),
  // === v10.0 Four Pillars APIs ===
  buildTranscriptDoc: (projectId: string, options: { language?: string; minSilenceSec?: number; autoTranscribe?: boolean } = {}) =>
    reqJson<{
      ok: boolean;
      transcript: {
        projectId: string;
        language: string;
        totalWords: number;
        fillerCount: number;
        silenceGapCount: number;
        estimatedSavableSec: number;
        words: Array<{
          wordId: string;
          clipId: string;
          assetId: string | null;
          text: string;
          timelineStartUs: number;
          timelineEndUs: number;
          sourceStartUs: number;
          sourceEndUs: number;
          isFiller: boolean;
          isSilence: boolean;
        }>;
      };
    }>('/api/ai/transcript-build', {
      method: 'POST',
      body: JSON.stringify({ projectId, ...options }),
    }),
  applyTranscriptEdits: (
    projectId: string,
    payload: {
      transcript?: unknown;
      deleteWordIds?: string[];
      removeFillers?: boolean;
      removeSilences?: boolean;
      crossfadeMs?: number;
    }
  ) =>
    reqJson<{
      ok: boolean;
      cutCount: number;
      savedDurationSec: number;
      crossfadeMs: number;
      project: Project;
      history: HistoryItem[];
    }>('/api/ai/transcript-apply', {
      method: 'POST',
      body: JSON.stringify({ projectId, ...payload }),
    }),
  runVisionMotionTrack: (payload: {
    projectId: string;
    sourceClipId: string;
    targetClipId: string;
    x?: number;
    y?: number;
    width?: number;
    height?: number;
    offsetX?: number;
    offsetY?: number;
    followScale?: boolean;
    fps?: number;
  }) =>
    reqJson<{
      ok: boolean;
      autoFaceLocked: boolean;
      trackedPoints: number;
      keyframesWritten: number;
      project: Project;
      history: HistoryItem[];
    }>('/api/ai/motion-track', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),
  enhanceAudioPro: (payload: {
    projectId: string;
    voiceIsolation?: boolean;
    voiceIsolationStrength?: number;
    autoDucking?: boolean;
    duckAmountDb?: number;
    loudnessTargetLufs?: number;
  }) =>
    reqJson<{
      ok: boolean;
      voiceClipsEnhanced: number;
      musicClipsDucked: number;
      speechIntervalsCount: number;
      loudnessTargetLufs: number;
      project: Project;
      history: HistoryItem[];
    }>('/api/ai/enhance-audio-pro', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),
  applySmartTemplate: (payload: {
    projectId: string;
    recipe: 'tiktok-viral' | 'cinematic-vlog' | 'product-showcase' | 'podcast-clip' | 'fast-montage';
    hookText?: string;
    aspectRatio?: string;
    enableVoiceIsolation?: boolean;
  }) =>
    reqJson<{
      ok: boolean;
      recipe: string;
      clipsCreated: number;
      bpmUsed: number;
      faceSafeCaptionY: number;
      faceDetectionsUsed: number;
      lutApplied: string | null;
      musicApplied: string | null;
      project: Project;
      history: HistoryItem[];
    }>('/api/ai/smart-template', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),
  generateAbHooks: (payload: {
    projectId: string;
    topic?: string;
    hookA?: string;
    hookB?: string;
    hookC?: string;
    renderVariants?: boolean;
  }) =>
    reqJson<{
      ok: boolean;
      sourceProjectId: string;
      winner: {
        variantKey: 'A' | 'B' | 'C';
        projectId: string;
        name: string;
        hookStyle: string;
        headline: string;
        retentionScore: number;
        grade: string;
        outputPath?: string;
        summary: string;
      };
      variants: Array<{
        variantKey: 'A' | 'B' | 'C';
        projectId: string;
        name: string;
        hookStyle: string;
        headline: string;
        retentionScore: number;
        grade: string;
        outputPath?: string;
        summary: string;
      }>;
    }>('/api/ai/ab-hooks', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),
  getWatchFolderStatus: () =>
    reqJson<{
      ok: boolean;
      activeWatchers: number;
      rules: Array<{
        id: string;
        name: string;
        folderPath: string;
        enabled: boolean;
        recipe: string;
        aspectRatio: string;
        enableVoiceIsolation: boolean;
        generateAbHooks: boolean;
        autoRender: boolean;
        processedFiles: string[];
      }>;
      recentRuns: Array<{
        id: string;
        ruleId: string;
        sourceFile: string;
        projectId?: string;
        outputPath?: string;
        ok: boolean;
        error?: string;
        timestamp: number;
      }>;
    }>('/api/ai/watch-folder'),
  updateWatchFolder: (payload: Record<string, unknown>) =>
    reqJson<{
      ok: boolean;
      activeWatchers: number;
      processedCount?: number;
      rules: Array<{
        id: string;
        name: string;
        folderPath: string;
        enabled: boolean;
        recipe: string;
        aspectRatio: string;
        enableVoiceIsolation: boolean;
        generateAbHooks: boolean;
        autoRender: boolean;
        processedFiles: string[];
      }>;
      recentRuns: Array<{
        id: string;
        ruleId: string;
        sourceFile: string;
        projectId?: string;
        outputPath?: string;
        ok: boolean;
        error?: string;
        timestamp: number;
      }>;
    }>('/api/ai/watch-folder', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),

  // === v11.0 P0–P2 APIs ===
  fetchSynthCatalog: async () => {
    const raw = await reqJson<{
      ok?: boolean;
      sfx?: Array<{ id?: string; kind?: string; category?: string; label?: string; description?: string; defaultDurationSec?: number }>;
      music?: Array<{ id?: string; style?: string; label?: string; description?: string; defaultBpm?: number; defaultDurationSec?: number; defaultKey?: string }>;
      musicStyles?: Array<{ id?: string; style?: string; label?: string; description?: string; defaultBpm?: number; defaultDurationSec?: number; defaultKey?: string }>;
    }>('/api/synth/catalog');
    const sfx = (raw.sfx ?? []).map((item) => {
      const id = item.id ?? item.kind ?? 'whoosh';
      return {
        id,
        category: item.category ?? 'fx',
        label: item.label ?? id.replace(/_/g, ' ').replace(/\b\w/g, (m) => m.toUpperCase()),
        defaultDurationSec: item.defaultDurationSec ?? 0.8,
      };
    });
    const musicList = raw.music ?? raw.musicStyles ?? [];
    const music = musicList.map((m) => {
      const id = m.id ?? m.style ?? 'lofi';
      return {
        id,
        label: m.label ?? id.replace(/_/g, ' ').replace(/\b\w/g, (m2) => m2.toUpperCase()),
        defaultBpm: m.defaultBpm ?? 96,
        defaultDurationSec: m.defaultDurationSec ?? 16,
        defaultKey: m.defaultKey ?? 'C',
      };
    });
    return {
      ok: raw.ok !== false,
      sfxCount: sfx.length,
      musicCount: music.length,
      sfx,
      music,
    };
  },

  generateSynthSfx: (payload: {
    kind: string;
    durationSec?: number;
    seed?: number;
    pitch?: number;
    intensity?: number;
    projectId?: string;
    timelineStartUs?: number;
    name?: string;
  }) =>
    reqJson<{
      ok: boolean;
      filePath: string;
      kind: string;
      durationSec: number;
      sampleRate: number;
      channels: number;
      seed: number;
      asset?: MediaAsset;
      clipId?: string;
      project?: Project;
      history?: HistoryItem[];
    }>('/api/synth/sfx', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),

  composeSynthMusic: (payload: {
    style: string;
    durationSec?: number;
    bpm?: number;
    seed?: number;
    key?: string;
    intensity?: number;
    projectId?: string;
    timelineStartUs?: number;
    name?: string;
  }) =>
    reqJson<{
      ok: boolean;
      filePath: string;
      style: string;
      durationSec: number;
      bpm: number;
      key: string;
      seed: number;
      asset?: MediaAsset;
      clipId?: string;
      project?: Project;
      history?: HistoryItem[];
    }>('/api/synth/music', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),

  createWirelessSession: (payload: { projectId?: string; ttlMinutes?: number } = {}) =>
    reqJson<{
      ok: boolean;
      token: string;
      url: string;
      lanIp: string;
      port: number;
      expiresAt: number;
      uploadedCount: number;
      files: Array<{ name: string; size: number; path: string; assetId?: string }>;
      qrSvg: string;
    }>('/api/wireless/session', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),

  pollWirelessSession: (token: string) =>
    reqJson<{
      ok: boolean;
      token: string;
      url: string;
      expiresAt: number;
      uploadedCount: number;
      files: Array<{ name: string; size: number; path: string; assetId?: string }>;
      qrSvg: string;
    }>(`/api/wireless/session/${encodeURIComponent(token)}`),

  closeWirelessSession: (token: string) =>
    reqJson<{ ok: boolean }>(`/api/wireless/session/${encodeURIComponent(token)}`, { method: 'DELETE' }),

  fetchMotionGuide: () =>
    reqJson<{
      ok: boolean;
      nodeTypes: string[];
      verbs: Record<string, { summary: string; params: string[]; example: Record<string, unknown> }>;
      builtinRecipes: Array<{ id: string; name: string; durationSec: number; width: number; height: number; nodeCount: number }>;
    }>('/api/v11/motion/guide'),

  generateMotionClip: (payload: {
    projectId?: string;
    presetId?: string;
    recipe?: Record<string, unknown>;
    textOverrides?: Record<string, string>;
    timelineStartUs?: number;
    name?: string;
  }) =>
    reqJson<{
      ok: boolean;
      clipId?: string;
      recipePath?: string;
      scene: Record<string, unknown>;
      project?: Project;
      history?: HistoryItem[];
    }>('/api/v11/motion/generate', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),

  renderMotionContactSheet: (payload: {
    presetId?: string;
    recipe?: Record<string, unknown>;
    textOverrides?: Record<string, string>;
    frames?: number;
    columns?: number;
    tileWidth?: number;
  }) =>
    reqJson<{
      ok: boolean;
      width: number;
      height: number;
      frames: number;
      pngDataUrl: string;
    }>('/api/v11/motion/contact-sheet', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),

  fetchAiModels: () =>
    reqJson<{
      ok: boolean;
      modelsDir: string;
      models: Array<{
        id: string;
        name: string;
        category: string;
        sizeMb: number;
        installed: boolean;
        fileSizeBytes: number;
        path: string;
        runtime: string;
        description: string;
      }>;
    }>('/api/ai/models'),

  downloadAiModel: (modelId: string) =>
    reqJson<{ ok: boolean; modelId: string; status: string; path?: string; sizeBytes?: number; error?: string }>(
      '/api/ai/models/download',
      {
        method: 'POST',
        body: JSON.stringify({ modelId }),
      }
    ),

  separateAudioStems: (payload: { projectId?: string; clipId?: string; filePath?: string; insertToTimeline?: boolean }) =>
    reqJson<{
      ok: boolean;
      engine: string;
      vocalsPath: string;
      instrumentalPath: string;
      project?: Project;
      history?: HistoryItem[];
    }>('/api/ai/stems', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),

  generateLocalTts: (payload: {
    text: string;
    voice?: string;
    rate?: number;
    projectId?: string;
    timelineStartUs?: number;
  }) =>
    reqJson<{
      ok: boolean;
      engine: string;
      filePath: string;
      durationSec: number;
      clipId?: string;
      project?: Project;
      history?: HistoryItem[];
    }>('/api/ai/local-tts', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),

  generateDialogueTts: (payload: {
    projectId: string;
    lines: Array<{ speaker: string; text: string; voice?: string; rate?: number; pauseAfterSec?: number }>;
    timelineStartUs?: number;
    insertCaptions?: boolean;
  }) =>
    reqJson<{
      ok: boolean;
      lineCount: number;
      clipIds: string[];
      captionClipIds: string[];
      project: Project;
      history: HistoryItem[];
    }>('/api/ai/dialogue-tts', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),

  runAutoFilmDub: (payload: {
    projectId: string;
    clipId?: string;
    sourceMode?: 'auto' | 'ocr' | 'asr' | 'script';
    script?: string;
    voice?: string;
    rate?: number;
    duckBgmDb?: number;
    insertCaptions?: boolean;
  }) =>
    reqJson<{
      ok: boolean;
      lineCount: number;
      stemsSeparated: boolean;
      bgmClipId?: string;
      dubClipIds: string[];
      captionClipIds: string[];
      project: Project;
      history: HistoryItem[];
    }>('/api/ai/auto-film-dub', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),

  runOcrSubtitles: (payload: {
    projectId?: string;
    clipId?: string;
    filePath?: string;
    languages?: string[];
    region?: 'bottom' | 'top' | 'full';
    sampleFps?: number;
    insertTextClips?: boolean;
  }) =>
    reqJson<{
      ok: boolean;
      engine: string;
      lineCount: number;
      lines: Array<{ startSec: number; endSec: number; text: string; confidence: number }>;
      insertedClipIds: string[];
      project?: Project;
      history?: HistoryItem[];
    }>('/api/ai/ocr-subtitles', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),

  segmentObjectInteractive: (payload: {
    projectId: string;
    clipId: string;
    points: Array<{ x: number; y: number; positive: boolean }>;
    timeSec?: number;
    enableSubjectStroke?: boolean;
    strokeColor?: string;
  }) =>
    reqJson<{
      ok: boolean;
      maskPath: string;
      engine: string;
      project: Project;
      history: HistoryItem[];
    }>('/api/ai/segment-object', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),

  analyzeRetouchLandmarks: (payload: { projectId: string; clipId: string; sampleFps?: number }) =>
    reqJson<{
      ok: boolean;
      landmarksPath: string;
      frameCount: number;
      project: Project;
      history: HistoryItem[];
    }>('/api/ai/analyze-retouch', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),

  runOpticalFlowSlowMo: (payload: {
    projectId: string;
    clipId: string;
    rate?: number;
    mode?: 'optical_flow' | 'frame_blend';
    targetFps?: number;
  }) =>
    reqJson<{
      ok: boolean;
      outputPath: string;
      engine: string;
      rate: number;
      project: Project;
      history: HistoryItem[];
    }>('/api/ai/optical-flow-slowmo', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),

  compoundClipOp: (payload: { projectId: string; action: 'create' | 'expand'; clipIds?: string[]; compoundClipId?: string; name?: string }) =>
    reqJson<{
      ok: boolean;
      compoundClipId?: string;
      restoredClipIds?: string[];
      project: Project;
      history: HistoryItem[];
    }>('/api/v11/edit/compound', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),

  pasteClipAttributesOp: (payload: {
    projectId: string;
    sourceClipId: string;
    targetClipIds: string[];
    attributes: Array<'colorGrade' | 'transform' | 'audio' | 'effects' | 'mask' | 'retouch' | 'subjectStroke' | 'chromaKey' | 'speed' | 'animation'>;
  }) =>
    reqJson<{
      ok: boolean;
      updatedCount: number;
      project: Project;
      history: HistoryItem[];
    }>('/api/v11/edit/paste-attributes', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),

  applyRandomZoomOp: (payload: {
    projectId: string;
    clipIds?: string[];
    minZoom?: number;
    maxZoom?: number;
    seed?: number;
  }) =>
    reqJson<{
      ok: boolean;
      updatedCount: number;
      project: Project;
      history: HistoryItem[];
    }>('/api/v11/edit/random-zoom', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),

  createFreezeFrameOp: (payload: {
    projectId: string;
    clipId: string;
    atUs: number;
    durationSec?: number;
  }) =>
    reqJson<{
      ok: boolean;
      freezeClipId: string;
      project: Project;
      history: HistoryItem[];
    }>('/api/v11/edit/freeze-frame', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),

  autoEditRestoreOp: (payload: { projectId: string; action?: 'list' | 'restore'; batchId?: string; cutIds?: string[] }) =>
    reqJson<{
      ok: boolean;
      batches?: NonNullable<Project['autoEditHistory']>;
      restoredCount?: number;
      project?: Project;
      history?: HistoryItem[];
    }>('/api/v11/edit/restore-auto-edit', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),

  setSubjectStrokeOp: (payload: {
    projectId: string;
    clipId: string;
    enabled: boolean;
    color?: string;
    width?: number;
    style?: 'solid' | 'dashed' | 'glow';
    opacity?: number;
  }) =>
    reqJson<{
      ok: boolean;
      subjectStroke: NonNullable<Clip['subjectStroke']>;
      project: Project;
      history: HistoryItem[];
    }>('/api/v11/edit/subject-stroke', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),

  setRetouchOp: (payload: { projectId: string; clipId: string; retouch: Partial<NonNullable<Clip['retouch']>> }) =>
    reqJson<{
      ok: boolean;
      retouch: NonNullable<Clip['retouch']>;
      project: Project;
      history: HistoryItem[];
    }>('/api/v11/edit/retouch', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),

  setBezierMaskOp: (payload: {
    projectId: string;
    clipId: string;
    enabled?: boolean;
    bezierPoints?: Clip['mask']['bezierPoints'];
    bezierKeyframes?: Clip['mask']['bezierKeyframes'];
    bezierClosed?: boolean;
    feather?: number;
    expand?: number;
    inverted?: boolean;
  }) =>
    reqJson<{
      ok: boolean;
      mask: Clip['mask'];
      project: Project;
      history: HistoryItem[];
    }>('/api/v11/edit/bezier-mask', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),

  fetchWaveformPng: (payload: { projectId?: string; assetId?: string; clipId?: string; startSec?: number; durationSec?: number; width?: number; height?: number }) =>
    reqJson<{
      ok: boolean;
      width: number;
      height: number;
      peakDb: number;
      rmsDb: number;
      pngDataUrl: string;
    }>('/api/waveform-png', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),

  // =========================================================================
  // T-CapCut v12.0.0 — P0.1 YouTube Footage Finder + Heatmap + Partial Cut
  // =========================================================================
  footageSearch: (payload: { query: string; filter?: 'all' | 'short' | 'long'; limit?: number; page?: number }) =>
    reqJson<{
      ok: boolean;
      query: string;
      filter: 'all' | 'short' | 'long';
      page: number;
      hasMore: boolean;
      results: FootageSearchResult[];
    }>('/api/footage/search', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),

  footageHeatmap: (videoIdOrUrl: string, forceRefresh = false) =>
    reqJson<{ ok: boolean; heatmap: FootageHeatmapData }>('/api/footage/heatmap', {
      method: 'POST',
      body: JSON.stringify({ videoId: videoIdOrUrl, forceRefresh }),
    }),

  footageFormats: (videoIdOrUrl: string) =>
    reqJson<{ ok: boolean; videoId: string; title?: string; durationSec?: number; formats: FootageFormatItem[] }>(
      '/api/footage/formats',
      {
        method: 'POST',
        body: JSON.stringify({ videoId: videoIdOrUrl }),
      }
    ),

  footageStartCut: (payload: {
    videoUrl: string;
    videoTitle?: string;
    localSourcePath?: string;
    ranges: FootageCutRange[];
    qualityHeight?: number;
  }) =>
    reqJson<{ ok: boolean; job: FootageCutJobRecord }>('/api/footage/cut', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),

  footageGetJob: (jobId: string) =>
    reqJson<{ ok: boolean; job: FootageCutJobRecord }>(`/api/footage/jobs/${encodeURIComponent(jobId)}`),

  footageCancelJob: (jobId: string) =>
    reqJson<{ ok: boolean }>(`/api/footage/jobs/${encodeURIComponent(jobId)}/cancel`, { method: 'POST' }),

  footageSubscribeJobEvents: (
    jobId: string,
    handlers: {
      onProgress?: (job: FootageCutJobRecord) => void;
      onDone?: (job: FootageCutJobRecord) => void;
      onError?: (job: FootageCutJobRecord) => void;
      onCancelled?: (job: FootageCutJobRecord) => void;
    }
  ): (() => void) => {
    const token = getSessionToken();
    const tokParam = token ? `?token=${encodeURIComponent(token)}` : '';
    const es = new EventSource(`${API_BASE}/api/footage/jobs/${encodeURIComponent(jobId)}/events${tokParam}`);
    const parse = (ev: MessageEvent) => {
      try {
        return JSON.parse(String(ev.data)) as FootageCutJobRecord;
      } catch {
        return null;
      }
    };
    es.addEventListener('progress', (e) => {
      const d = parse(e as MessageEvent);
      if (d) handlers.onProgress?.(d);
    });
    es.addEventListener('done', (e) => {
      const d = parse(e as MessageEvent);
      if (d) handlers.onDone?.(d);
      es.close();
    });
    es.addEventListener('error', (e) => {
      const d = parse(e as MessageEvent);
      if (d) handlers.onError?.(d);
      es.close();
    });
    es.addEventListener('cancelled', (e) => {
      const d = parse(e as MessageEvent);
      if (d) handlers.onCancelled?.(d);
      es.close();
    });
    return () => es.close();
  },

  footageCutStreamUrl: (cutId: string): string => {
    const token = getSessionToken();
    const tokParam = token ? `?token=${encodeURIComponent(token)}` : '';
    return `${API_BASE}/api/footage/cuts/${encodeURIComponent(cutId)}/stream${tokParam}`;
  },

  footageCutZipUrl: (jobId: string): string => {
    const token = getSessionToken();
    const tokParam = token ? `?token=${encodeURIComponent(token)}` : '';
    return `${API_BASE}/api/footage/jobs/${encodeURIComponent(jobId)}/export-zip${tokParam}`;
  },

  footageAddToEditor: (payload: {
    jobId?: string;
    cuts?: FootageCutArtifact[];
    projectId?: string;
    mode?: 'append' | 'new_project';
    projectName?: string;
  }) =>
    reqJson<{
      ok: boolean;
      project: Project;
      history: HistoryItem[];
      addedClipIds: string[];
      addedAssetIds: string[];
    }>('/api/footage/add-to-editor', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),

  footageListProjects: () => reqJson<{ ok: boolean; projects: FootageProjectRecord[] }>('/api/footage/projects'),

  footageSaveProject: (payload: Partial<FootageProjectRecord> & { name: string; cuts: FootageCutArtifact[] }) =>
    reqJson<{ ok: boolean; project: FootageProjectRecord }>('/api/footage/projects', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),

  // =========================================================================
  // P0.2 — Voice Studio Pro + Zero-Shot Voice Cloning + Timeline TTS
  // =========================================================================
  voiceStudioEngines: () =>
    reqJson<{
      ok: boolean;
      engines: Array<{
        id: VoiceStudioEngineId;
        name: string;
        badge: string;
        mode: 'online-free' | 'offline-onnx' | 'offline-native';
        supportsVoiceClone: boolean;
        sampleRateHz: number;
        installed: boolean;
        description: string;
      }>;
      voices: VoiceStudioVoiceItem[];
      clonedVoices: ClonedVoiceRecord[];
      voiceCount: number;
    }>('/api/voice-studio/engines'),

  voiceStudioImportScript: (payload: { filename: string; content?: string; contentBase64?: string }) =>
    reqJson<{
      ok: boolean;
      filename: string;
      format: 'txt' | 'srt' | 'zip';
      text: string;
      segments: Array<{ index: number; text: string; startSec?: number; endSec?: number }>;
    }>('/api/voice-studio/import-script', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),

  voiceStudioGenerate: (payload: VoiceStudioGenerateRequest & { requestId?: string }) =>
    reqJson<{
      ok: boolean;
      requestId: string;
      audioPath: string;
      durationSec: number;
      engineUsed: VoiceStudioEngineId;
      voiceUsed: string;
      partCount: number;
      asset: MediaAsset;
      assetId: string;
      audioClipId?: string;
      captionClipId?: string;
      project?: Project;
      history?: HistoryItem[];
    }>('/api/voice-studio/generate', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),

  voiceStudioCancel: (requestId?: string) =>
    reqJson<{ ok: boolean; cancelled: number }>('/api/voice-studio/cancel', {
      method: 'POST',
      body: JSON.stringify({ requestId }),
    }),

  listClonedVoices: () => reqJson<{ ok: boolean; voices: ClonedVoiceRecord[] }>('/api/cloned-voices'),

  createClonedVoice: (payload: {
    name: string;
    engine?: 'vieneu-v3' | 'audio8-int4';
    language?: string;
    audioBase64: string;
    ext?: string;
    denoise?: boolean;
    referenceText?: string;
  }) =>
    reqJson<{ ok: boolean; voice: ClonedVoiceRecord }>('/api/cloned-voices', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),

  deleteClonedVoice: (id: string) =>
    reqJson<{ ok: boolean }>(`/api/cloned-voices/${encodeURIComponent(id)}`, { method: 'DELETE' }),

  timelineTextToSpeech: (payload: {
    projectId: string;
    clipIds?: string[];
    engine?: VoiceStudioEngineId;
    voiceId?: string;
    clonedVoiceId?: string;
    language?: string;
    speed?: number;
    pitchSemitones?: number;
  }) =>
    reqJson<{
      ok: boolean;
      generatedCount: number;
      audioClipIds: string[];
      assetIds: string[];
      project: Project;
      history: HistoryItem[];
    }>('/api/v12/timeline-tts', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),

  // =========================================================================
  // P1.3 — Smart Content-Hash Export Cache
  // =========================================================================
  exportCacheStats: () =>
    reqJson<{
      ok: boolean;
      stats: {
        glSeams: { count: number; bytes: number };
        textOverlays: { count: number; bytes: number };
        filterOverlays: { count: number; bytes: number };
        stickers: { count: number; bytes: number };
        waveforms: { count: number; bytes: number };
        totalBytes: number;
      };
    }>('/api/export/cache-stats'),

  exportCacheClear: () =>
    reqJson<{ ok: boolean; clearedBytes: number }>('/api/export/cache-clear', { method: 'POST' }),

  exportGlSeamCheckBatch: (hashes: string[]) =>
    reqJson<{ ok: boolean; hits: string[]; misses: string[]; paths: Record<string, string> }>('/api/export/gl-seam-cache-check-batch', {
      method: 'POST',
      body: JSON.stringify({ hashes }),
    }),

  exportGlSeamUpload: async (opts: {
    hash: string;
    codec: 'h264-annexb' | 'mjpeg' | 'mp4';
    fps: number;
    payload: ArrayBuffer | Uint8Array;
  }): Promise<{ ok: boolean; hash: string; filePath: string; bytes: number; muxedMp4: boolean }> => {
    const qs = new URLSearchParams({
      hash: opts.hash,
      codec: opts.codec,
      fps: String(opts.fps),
    });
    const bodyBuf = opts.payload instanceof Uint8Array ? opts.payload.slice().buffer : opts.payload;
    const res = await fetch(`${API_BASE}/api/export/gl-seam-bin?${qs.toString()}`, {
      method: 'POST',
      headers: authHeaders({ 'Content-Type': 'application/octet-stream' }),
      body: bodyBuf,
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) throw new Error(data.error || `HTTP ${res.status}`);
    return data as { ok: boolean; hash: string; filePath: string; bytes: number; muxedMp4: boolean };
  },

  exportOverlayCheckBatch: (kind: 'text' | 'filter' | 'sticker', hashes: string[]) =>
    reqJson<{ ok: boolean; kind: string; hits: string[]; misses: string[]; paths: Record<string, string> }>(
      `/api/export/${kind}-overlay-cache-check-batch`,
      {
        method: 'POST',
        body: JSON.stringify({ hashes }),
      }
    ),

  exportOverlayUploadBatch: (
    kind: 'text' | 'filter' | 'sticker',
    items: Array<{ hash: string; pngBase64: string; x?: number; y?: number; width?: number; height?: number }>
  ) =>
    reqJson<{ ok: boolean; kind: string; storedCount: number; paths: Record<string, string> }>(
      `/api/export/${kind}-overlay-upload-batch`,
      {
        method: 'POST',
        body: JSON.stringify({ items }),
      }
    ),

  // =========================================================================
  // P1.4 — AI Movie / Documentary Recap 7-Act Studio
  // =========================================================================
  recapPlan: (payload: {
    projectId: string;
    sourceAssetId?: string;
    mode?: RecapTemplateMode;
    language?: string;
    customScript?: string;
    topicTitle?: string;
  }) =>
    reqJson<{ ok: boolean; plan: RecapPlanRecord; snapshot: RecapSnapshotRecord }>('/api/ai/recap/plan', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),

  recapRematchSentence: (payload: {
    plan: RecapPlanRecord;
    sentenceId: string;
    matchedStartSec?: number;
    matchedEndSec?: number;
    audioMode?: RecapSentenceAudioMode;
    text?: string;
  }) =>
    reqJson<{ ok: boolean; plan: RecapPlanRecord }>('/api/ai/recap/rematch-sentence', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),

  recapBuild: (payload: {
    projectId: string;
    plan: RecapPlanRecord;
    voiceEngine?: VoiceStudioEngineId;
    voiceId?: string;
    clonedVoiceId?: string;
    synthesizeAudio?: boolean;
  }) =>
    reqJson<{
      ok: boolean;
      project: Project;
      history: HistoryItem[];
      videoClipCount: number;
      voiceClipCount: number;
      captionClipCount: number;
      totalDurationSec: number;
      youtubeTimestamps: string;
    }>('/api/ai/recap/build', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),

  recapListSnapshots: (projectId?: string) =>
    reqJson<{ ok: boolean; snapshots: RecapSnapshotRecord[] }>(
      `/api/ai/recap/snapshots${projectId ? `?projectId=${encodeURIComponent(projectId)}` : ''}`
    ),

  recapDeleteSnapshot: (id: string) =>
    reqJson<{ ok: boolean }>(`/api/ai/recap/snapshots/${encodeURIComponent(id)}`, { method: 'DELETE' }),

  // =========================================================================
  // P1.5 — Global Favorites (★), 3-Tier Waveform Cache, Project Archive .zip
  // =========================================================================
  listFavorites: (category?: FavoriteCategory) =>
    reqJson<{ ok: boolean; favorites: FavoriteRecord[] }>(
      `/api/favorites${category ? `?category=${encodeURIComponent(category)}` : ''}`
    ),

  toggleFavorite: (category: FavoriteCategory, itemId: string, label?: string) =>
    reqJson<{ ok: boolean; category: FavoriteCategory; itemId: string; favorited: boolean }>('/api/favorites/toggle', {
      method: 'POST',
      body: JSON.stringify({ category, itemId, label }),
    }),

  getWaveformCache: (projectId: string, key: string) =>
    reqJson<{ ok: boolean; hit: boolean; key: string; peaks?: number[]; sampleRate?: number }>(
      `/api/projects/${encodeURIComponent(projectId)}/cache/waveform?key=${encodeURIComponent(key)}`
    ),

  saveWaveformCache: (projectId: string, key: string, peaks: number[], sampleRate = 48000) =>
    reqJson<{ ok: boolean; key: string; count: number; path: string }>(
      `/api/projects/${encodeURIComponent(projectId)}/cache/waveform`,
      {
        method: 'POST',
        body: JSON.stringify({ key, peaks, sampleRate }),
      }
    ),

  exportProjectZipUrl: (projectId: string, includeMedia = true): string => {
    const token = getSessionToken();
    const qs = new URLSearchParams({ includeMedia: includeMedia ? '1' : '0' });
    if (token) qs.set('token', token);
    return `${API_BASE}/api/projects/${encodeURIComponent(projectId)}/export-zip?${qs.toString()}`;
  },

  importProjectZip: async (zipFile: File, name?: string): Promise<{ ok: boolean; project: Project; extractedFiles: number }> => {
    const buf = await zipFile.arrayBuffer();
    const qs = name ? `?name=${encodeURIComponent(name)}` : '';
    const res = await fetch(`${API_BASE}/api/projects/import-zip${qs}`, {
      method: 'POST',
      headers: authHeaders({ 'Content-Type': 'application/zip' }),
      body: buf,
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) throw new Error(data.error || `HTTP ${res.status}`);
    return data as { ok: boolean; project: Project; extractedFiles: number };
  },

  // =========================================================================
  // P2.6 — 22-Formula Rhythm Audio Analyzer & In-App OTA Auto-Updater
  // =========================================================================
  analyzeAudio22Rhythm: (payload: { projectId?: string; assetId?: string; filePath?: string }) =>
    reqJson<{ ok: boolean; report: AudioRhythmDiagnosisReport }>('/api/ai/rhythm-analyze', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),

  otaCheckRelease: () => reqJson<{ ok: boolean; release: OtaReleaseInfo }>('/api/ota/check'),

  otaDownloadRelease: (release?: OtaReleaseInfo) =>
    reqJson<{
      ok: boolean;
      dmgPath: string;
      sha256Expected: string | null;
      sha256Actual: string;
      verified: boolean;
      sizeBytes: number;
    }>('/api/ota/download', {
      method: 'POST',
      body: JSON.stringify({ release }),
    }),
};
