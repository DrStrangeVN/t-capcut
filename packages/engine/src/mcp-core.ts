import path from 'node:path';
import type { MediaAsset, Project } from '@t-capcut/schema';
import {
  AUDIO_MUSIC_CATALOG,
  AUDIO_SFX_CATALOG,
  BODY_EFFECTS_CATALOG,
  CAPCUT_FONTS_CATALOG,
  CLIP_ANIM_COMBO_CATALOG,
  CLIP_ANIM_IN_CATALOG,
  CLIP_ANIM_OUT_CATALOG,
  LUTS_CATALOG,
  STICKERS_CATALOG,
  STOCK_MEDIA_CATALOG,
  SUB_TEMPLATES_CATALOG,
  TEXT_CATALOG,
  TEXT_TEMPLATES_CATALOG,
  TRANSITIONS_CATALOG,
  VFX_CATALOG,
  VIDEO_TEMPLATES_CATALOG,
} from '@t-capcut/presets';
import { getAiCapabilities } from './ai.js';
import { findHeadlessBrowserBinary } from './headless-render.js';
import { extractWaveformPeaks, generateThumbnailStrip, probeMedia } from './media.js';
import { detectLocalTtsCapabilities } from './tts.js';
import { McpAsyncJobManager, type McpAsyncJobSnapshot } from './mcp/async-jobs.js';
import { handleAiMcpTool } from './mcp/handlers-ai.js';
import { handleEditingMcpTool } from './mcp/handlers-editing.js';
import { handleProjectMcpTool } from './mcp/handlers-project.js';
import { handleV9McpTool } from './mcp/handlers-v9.js';
import { handleV11McpTool } from './mcp/handlers-v11.js';
import { handleV12McpTool } from './mcp/handlers-v12.js';
import {
  LEGACY_TOOL_ALIASES,
  MCP_PROMPTS,
  MCP_PROTOCOL_VERSIONS,
  MCP_RESOURCES,
  MCP_TOOLS_V2,
} from './mcp/tools-schema.js';
import type {
  HeadlessRenderRequestOptions,
  McpCallLogEntry,
  McpCoreOptions,
  McpJsonRpcRequest,
  McpToolAnnotations,
  McpToolContext,
  McpToolDefinition,
} from './mcp/types.js';

export {
  LEGACY_TOOL_ALIASES,
  MCP_PROMPTS,
  MCP_PROTOCOL_VERSIONS,
  MCP_RESOURCES,
  MCP_TOOLS_V2,
  McpAsyncJobManager,
  type HeadlessRenderRequestOptions,
  type McpAsyncJobSnapshot,
  type McpCallLogEntry,
  type McpCoreOptions,
  type McpJsonRpcRequest,
  type McpToolAnnotations,
  type McpToolDefinition,
};

export class TCapCutMcpCore {
  opts: McpCoreOptions;
  logs: McpCallLogEntry[] = [];
  asyncJobs = new McpAsyncJobManager();
  private idempotencyCache = new Map<string, unknown>();
  cacheDir: string;
  mediaDir: string;
  exportsDir: string;
  modelsDir: string;
  lutsDir: string;
  tempDir: string;

  constructor(opts: McpCoreOptions) {
    this.opts = opts;
    this.cacheDir = path.join(opts.dataDir, 'cache');
    this.mediaDir = path.join(opts.dataDir, 'media');
    this.exportsDir = path.join(opts.dataDir, 'exports');
    this.modelsDir = path.join(opts.dataDir, 'models');
    this.lutsDir = path.join(opts.dataDir, 'luts');
    this.tempDir = path.join(opts.dataDir, 'tmp');
  }

  getLogs(limit = 60): McpCallLogEntry[] {
    return this.logs.slice(-limit).reverse();
  }

  pushLog(entry: McpCallLogEntry): void {
    this.logs.push(entry);
    if (this.logs.length > 200) this.logs.splice(0, this.logs.length - 200);
  }

  commitProject(projectId: string, label: string, next: Project, client: string): Project {
    const saved = this.opts.db.applyProjectSnapshot(projectId, label, next);
    this.opts.onProjectMutated?.(projectId, saved, label, client);
    return saved;
  }

  async registerMediaFile(filePath: string, assetIdPrefix: string, displayName?: string): Promise<MediaAsset> {
    const assetId = `${assetIdPrefix}_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`;
    const asset = await probeMedia(filePath, assetId);
    if (displayName) asset.name = displayName;
    const [stripPath, waveformPath] = await Promise.all([
      asset.kind !== 'audio' ? generateThumbnailStrip(asset, this.cacheDir).catch(() => null) : Promise.resolve(null),
      asset.hasAudio ? extractWaveformPeaks(asset, this.cacheDir).catch(() => null) : Promise.resolve(null),
    ]);
    asset.thumbnailStripPath = stripPath;
    asset.waveformPath = waveformPath;
    this.opts.onAssetRegistered?.(asset);
    return asset;
  }

  requireProject(projectId: unknown): Project {
    const id = String(projectId ?? '').trim();
    if (!id) throw new Error('Missing projectId. Call tcapcut_list_projects first to get valid project IDs.');
    const project = this.opts.db.getProject(id);
    if (!project) throw new Error(`Project "${id}" not found. Call tcapcut_list_projects to list existing projects.`);
    return project;
  }

  private buildToolContext(): McpToolContext {
    return {
      opts: this.opts,
      cacheDir: this.cacheDir,
      mediaDir: this.mediaDir,
      exportsDir: this.exportsDir,
      modelsDir: this.modelsDir,
      lutsDir: this.lutsDir,
      tempDir: this.tempDir,
      requireProject: (id) => this.requireProject(id),
      commitProject: (pid, label, next, client) => this.commitProject(pid, label, next, client),
      registerMediaFile: (fp, prefix, name) => this.registerMediaFile(fp, prefix, name),
      asyncJobs: this.asyncJobs,
    };
  }

  async handleRpc(req: McpJsonRpcRequest, clientLabel = 'mcp-client'): Promise<unknown> {
    const t0 = Date.now();
    const method = req.method;
    if (method === 'initialize') {
      const requested = typeof req.params?.protocolVersion === 'string' ? req.params.protocolVersion : '2025-03-26';
      const protocolVersion = MCP_PROTOCOL_VERSIONS.includes(requested) ? requested : '2025-03-26';
      this.pushLog({
        id: `mcp_${Date.now()}`,
        timestamp: Date.now(),
        client: clientLabel,
        method,
        ok: true,
        durationMs: Date.now() - t0,
        summary: `Connected (${protocolVersion})`,
      });
      return {
        protocolVersion,
        capabilities: {
          tools: { listChanged: false },
          resources: { subscribe: false, listChanged: false },
          prompts: { listChanged: false },
        },
        serverInfo: {
          name: 'tcapcut-mcp-server',
          version: '12.1.0',
        },
        instructions: `You are connected to T-CapCut Studio v12.1 (${MCP_TOOLS_V2.length} MCP tools: YouTube Footage Finder + Most-Replayed Heatmap + Batch Partial Cut, Voice Studio Pro + VieNeu v3/Audio8 Zero-Shot Voice Cloning + Timeline TTS, 7-Act AI Movie/Doc Recap Studio, 22-Formula Audio Rhythm Analyzer, Smart Content-Hash Export Cache, Text/Brush Masks, Project Archive .zip, Global Favorites, Visual QA, Atomic batch_edit, Motion DSL, Rust DSP Synth & Local ONNX AI). Start with tcapcut_guide for focused topic guidance.`,
      };
    }
    if (method === 'notifications/initialized' || method === 'notifications/cancelled' || method === 'ping') {
      return {};
    }
    if (method === 'tools/list') return { tools: MCP_TOOLS_V2 };
    if (method === 'resources/list') return { resources: MCP_RESOURCES };
    if (method === 'resources/read') {
      const uri = String(req.params?.uri ?? '');
      const content = this.readResource(uri);
      return { contents: [{ uri, mimeType: 'application/json', text: JSON.stringify(content, null, 2) }] };
    }
    if (method === 'prompts/list') return { prompts: MCP_PROMPTS };
    if (method === 'prompts/get') {
      const name = String(req.params?.name ?? '');
      const pArgs = (req.params?.arguments ?? {}) as Record<string, unknown>;
      return this.getPrompt(name, pArgs);
    }
    if (method === 'tools/call') {
      const params = req.params ?? {};
      const rawName = String(params.name ?? '');
      const toolName = LEGACY_TOOL_ALIASES[rawName] ?? rawName;
      const args = (params.arguments ?? {}) as Record<string, unknown>;
      const projectId = typeof args.projectId === 'string' ? args.projectId : undefined;
      const reqIdRaw = typeof args.requestId === 'string' ? args.requestId.trim() : typeof args.request_id === 'string' ? args.request_id.trim() : '';
      const cacheKey = reqIdRaw ? `${toolName}:${reqIdRaw}` : '';
      if (cacheKey && this.idempotencyCache.has(cacheKey)) {
        const cached = structuredClone(this.idempotencyCache.get(cacheKey));
        if (cached && typeof cached === 'object') {
          (cached as Record<string, unknown>).idempotentReplay = true;
        }
        return this.formatToolReply(cached);
      }
      try {
        const result = await this.callTool(toolName, args, clientLabel);
        if (cacheKey) {
          if (this.idempotencyCache.size >= 256) this.idempotencyCache.clear();
          this.idempotencyCache.set(cacheKey, structuredClone(result));
        }
        this.pushLog({
          id: `mcp_${Date.now()}_${Math.random().toString(36).slice(2, 5)}`,
          timestamp: Date.now(),
          client: clientLabel,
          method: 'tools/call',
          toolName,
          projectId,
          ok: true,
          durationMs: Date.now() - t0,
          summary: `${toolName}${projectId ? ` (${projectId})` : ''}`,
        });
        return this.formatToolReply(result);
      } catch (err) {
        const msg = err instanceof Error ? err.message : String(err);
        this.pushLog({
          id: `mcp_${Date.now()}_${Math.random().toString(36).slice(2, 5)}`,
          timestamp: Date.now(),
          client: clientLabel,
          method: 'tools/call',
          toolName,
          projectId,
          ok: false,
          durationMs: Date.now() - t0,
          summary: `ERROR ${toolName}: ${msg.slice(0, 120)}`,
        });
        return {
          isError: true,
          content: [{ type: 'text', text: `Error executing ${toolName}: ${msg}` }],
        };
      }
    }
    throw new Error(`Unsupported MCP method: ${method}`);
  }

  readResource(uri: string): unknown {
    if (uri === 'tcapcut://projects') return { projects: this.opts.db.listProjects() };
    if (uri === 'tcapcut://catalog/summary') {
      return {
        vfx: VFX_CATALOG.length,
        bodyFx: BODY_EFFECTS_CATALOG.length,
        transitions: TRANSITIONS_CATALOG.length,
        luts: LUTS_CATALOG.length,
        textPresets: TEXT_CATALOG.length,
        textTemplates: TEXT_TEMPLATES_CATALOG.length,
        stickers: STICKERS_CATALOG.length,
        fonts: CAPCUT_FONTS_CATALOG.length,
        music: AUDIO_MUSIC_CATALOG.length,
        sfx: AUDIO_SFX_CATALOG.length,
        stockMedia: STOCK_MEDIA_CATALOG.length,
        templates: VIDEO_TEMPLATES_CATALOG.length,
        subTemplates: SUB_TEMPLATES_CATALOG.length,
        animations: {
          in: CLIP_ANIM_IN_CATALOG.length - 1,
          out: CLIP_ANIM_OUT_CATALOG.length - 1,
          combo: CLIP_ANIM_COMBO_CATALOG.length - 1,
        },
      };
    }
    if (uri === 'tcapcut://capabilities') {
      return {
        ...getAiCapabilities(this.opts.projectRoot, this.modelsDir),
        tts: detectLocalTtsCapabilities(),
        headlessBrowserPath: findHeadlessBrowserBinary(),
      };
    }
    if (uri === 'tcapcut://brand-kits') return { brandKits: this.opts.db.listBrandKits() };
    if (uri === 'tcapcut://templates/featured') {
      return {
        total: VIDEO_TEMPLATES_CATALOG.length,
        featured: VIDEO_TEMPLATES_CATALOG.filter((t) => t.id.startsWith('tpl_v7_') || t.id.startsWith('tpl_story_') || t.id.startsWith('tpl_link_')).map((t) => ({
          id: t.id,
          name: t.name,
          category: t.categoryLabel,
          aspectRatio: t.aspectRatio,
          slots: t.slots.length,
          bpm: t.bpm,
          desc: t.desc,
        })),
      };
    }
    if (uri === 'project://document' || uri === 'project://timeline' || uri === 'project://media' || uri === 'project://markers') {
      const first = this.opts.db.listProjects()[0];
      if (!first) throw new Error('No projects exist yet.');
      const p = this.opts.db.getProject(first.id);
      if (!p) throw new Error(`Project not found: ${first.id}`);
      if (uri === 'project://document') return p;
      if (uri === 'project://timeline') {
        return { projectId: p.id, name: p.name, revision: p.revision ?? 1, settings: p.settings, tracks: p.tracks, clips: p.clips };
      }
      if (uri === 'project://media') return { projectId: p.id, revision: p.revision ?? 1, assets: p.assets };
      return { projectId: p.id, revision: p.revision ?? 1, markers: p.markers };
    }
    const projMatch = uri.match(/^tcapcut:\/\/project\/(.+)$/);
    if (projMatch) {
      const p = this.opts.db.getProject(decodeURIComponent(projMatch[1]!));
      if (!p) throw new Error(`Project not found: ${projMatch[1]}`);
      return p;
    }
    const viewMatch = uri.match(/^project:\/\/([^/]+)\/(document|timeline|media|markers)$/);
    if (viewMatch) {
      const p = this.opts.db.getProject(decodeURIComponent(viewMatch[1]!));
      if (!p) throw new Error(`Project not found: ${viewMatch[1]}`);
      const view = viewMatch[2]!;
      if (view === 'document') return p;
      if (view === 'timeline') return { projectId: p.id, revision: p.revision ?? 1, tracks: p.tracks, clips: p.clips };
      if (view === 'media') return { projectId: p.id, revision: p.revision ?? 1, assets: p.assets };
      return { projectId: p.id, revision: p.revision ?? 1, markers: p.markers };
    }
    throw new Error(`Unknown MCP resource URI: ${uri}`);
  }

  getPrompt(name: string, args: Record<string, unknown>): { description: string; messages: Array<{ role: string; content: { type: string; text: string } }> } {
    if (name === 'create_viral_tiktok') {
      const topic = args.topic || 'Sản phẩm hot 2026';
      const style = args.style || 'velocity';
      return {
        description: 'Workflow to generate a viral 9:16 TikTok video in T-CapCut Studio',
        messages: [{ role: 'user', content: { type: 'text', text: `Create a new 9:16 T-CapCut project titled "${topic}". Search templates in category "${style}" via tcapcut_search_presets, apply the best template with tcapcut_apply_template using Vietnamese hook headline "${topic}", add a viral CTA sub-template at the end via tcapcut_insert_sub_template, and render with tcapcut_render_project.` } }],
      };
    }
    if (name === 'polish_podcast_interview') {
      const pid = args.projectId || 'proj_default';
      const speaker = args.speakerName || 'Host';
      return {
        description: 'Workflow to polish a talking-head or podcast edit',
        messages: [{ role: 'user', content: { type: 'text', text: `Inspect project ${pid} with tcapcut_get_project_summary. Run tcapcut_chatcut_execute with "cắt khoảng lặng, bỏ từ đệm, thêm phụ đề karaoke, chỉnh màu phim điện ảnh". Then insert a lower-third intro for "${speaker}" at 1.0s via tcapcut_insert_sub_template(subTemplateId="sub_lt_speaker").` } }],
      };
    }
    if (name === 'auto_beat_sync_edit') {
      const pid = args.projectId || 'proj_default';
      const style = args.style || 'velocity';
      return {
        description: 'Build an automatic beat-sync montage',
        messages: [{ role: 'user', content: { type: 'text', text: `Inspect project ${pid} via tcapcut_get_project_summary, pick a fitting music preset via tcapcut_search_presets(catalog="music"), and call tcapcut_auto_beat_montage with style="${style}".` } }],
      };
    }
    if (name === 'script_to_viral_short') {
      const script = args.script || '';
      const bk = args.brandKitId ? ` with brandKitId="${args.brandKitId}"` : '';
      return {
        description: 'Turn a script into a complete voiced & captioned short video',
        messages: [{ role: 'user', content: { type: 'text', text: `Call tcapcut_script_to_video with scriptText=${JSON.stringify(script)}, aspectRatio="9:16", generateVoiceover=true${bk}. Then run tcapcut_audit_timeline(autoFix=true) and render with tcapcut_render_project.` } }],
      };
    }
    if (name === 'audit_and_polish_edit') {
      const pid = args.projectId || 'proj_default';
      return {
        description: 'Audit timeline retention score and auto-polish pacing/hooks/audio',
        messages: [{ role: 'user', content: { type: 'text', text: `Run tcapcut_audit_timeline(projectId="${pid}", autoFix=true), then inspect tcapcut_get_project_summary(projectId="${pid}") and list what improved.` } }],
      };
    }
    if (name === 'podcast_to_viral_shorts') {
      const fp = args.filePath || '/path/to/podcast.mp4';
      const count = Number(args.targetCount ?? 6);
      return {
        description: 'Extract 5-10 viral 9:16 Shorts from a long video with Active Speaker Tracking & Karaoke',
        messages: [{ role: 'user', content: { type: 'text', text: `Run tcapcut_viral_clipper(mode="generate", filePath=${JSON.stringify(fp)}, targetCount=${count}, activeSpeakerTracking=true, addBroll=true) and summarize the highest-scoring viral Shorts.` } }],
      };
    }
    throw new Error(`Unknown MCP prompt: ${name}`);
  }

  private formatToolReply(result: unknown): {
    content: Array<{ type: 'text'; text: string } | { type: 'image'; data: string; mimeType: string }>;
    structuredContent?: unknown;
  } {
    if (typeof result === 'string') {
      return { content: [{ type: 'text', text: result }] };
    }
    let imageB64: string | null = null;
    let imageMime = 'image/png';
    let clean: unknown = result;
    if (result && typeof result === 'object' && !Array.isArray(result)) {
      const copy = { ...(result as Record<string, unknown>) };
      if (typeof copy.__mcpImagePngBase64 === 'string') {
        imageB64 = copy.__mcpImagePngBase64;
        delete copy.__mcpImagePngBase64;
      }
      if (typeof copy.__mcpImageMime === 'string') {
        imageMime = copy.__mcpImageMime;
        delete copy.__mcpImageMime;
      }
      clean = copy;
    }
    const text = JSON.stringify(clean, null, 2);
    const content: Array<{ type: 'text'; text: string } | { type: 'image'; data: string; mimeType: string }> = [];
    if (imageB64) {
      content.push({ type: 'image', data: imageB64, mimeType: imageMime });
    }
    content.push({ type: 'text', text });
    return {
      content,
      structuredContent: clean && typeof clean === 'object' ? clean : undefined,
    };
  }

  async callTool(name: string, args: Record<string, unknown>, client: string): Promise<unknown> {
    const ctx = this.buildToolContext();
    for (const handler of [handleV12McpTool, handleV11McpTool, handleProjectMcpTool, handleEditingMcpTool, handleAiMcpTool, handleV9McpTool]) {
      const out = await handler(ctx, name, args, client);
      if (out.handled) return out.result;
    }
    throw new Error(`Unknown MCP tool "${name}". Call tools/list to see all ${MCP_TOOLS_V2.length} available tools.`);
  }
}
