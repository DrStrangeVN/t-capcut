import fs from 'node:fs';
import path from 'node:path';
import {
  US_PER_SEC,
  importFromCapCutDraftDetailed,
  projectRequiresWysiwyg,
  type AspectRatioPreset,
  type CapCutDraftContent,
} from '@t-capcut/schema';
import { getAiCapabilities } from '../ai.js';
import { generateAiBrollMedia, type AiMediaProvider } from '../ai-media-bridge.js';
import { runBatchVideoFactory, type BatchFactoryItemSpec } from '../batch-factory.js';
import type { ChatCutLlmConfig } from '../chatcut.js';
import { exportProject } from '../exporter.js';
import { analyzeLongVideoForViralClips, generateViralShortsBatch } from '../viral-clipper.js';
import type { McpToolContext } from './types.js';

export async function handleV9McpTool(
  ctx: McpToolContext,
  name: string,
  args: Record<string, unknown>,
  client: string
): Promise<{ handled: boolean; result?: unknown }> {
  // 0. Async MCP Job Status & Cancel (prevents remote Tailscale/Muse timeouts on long tasks)
  if (name === 'tcapcut_get_job_status') {
    const jobId = typeof args.jobId === 'string' ? args.jobId.trim() : '';
    if (jobId) {
      const job = ctx.asyncJobs.get(jobId);
      if (!job) throw new Error(`Async job "${jobId}" not found.`);
      return { handled: true, result: { ok: true, job } };
    }
    const limit = typeof args.limit === 'number' ? args.limit : 20;
    return { handled: true, result: { ok: true, jobs: ctx.asyncJobs.list(limit) } };
  }

  if (name === 'tcapcut_cancel_job') {
    const jobId = String(args.jobId ?? '').trim();
    if (!jobId) throw new Error('jobId is required.');
    const job = ctx.asyncJobs.cancel(jobId);
    if (!job) throw new Error(`Async job "${jobId}" not found.`);
    return { handled: true, result: { ok: true, job } };
  }

  if (
    args.async === true &&
    (name === 'tcapcut_render_project' ||
      name === 'tcapcut_viral_clipper' ||
      name === 'tcapcut_batch_factory' ||
      name === 'tcapcut_generate_ai_media')
  ) {
    const syncArgs = { ...args, async: false };
    const snap = ctx.asyncJobs.start(name, client, async ({ updateProgress }) => {
      updateProgress(10, `Running ${name}...`);
      const out = await handleV9McpTool(ctx, name, syncArgs, client);
      return out.result;
    });
    return {
      handled: true,
      result: {
        ok: true,
        async: true,
        jobId: snap.jobId,
        status: snap.status,
        pollTool: 'tcapcut_get_job_status',
        job: snap,
      },
    };
  }

  // 1. Unified Preview <-> Export <-> Headless MCP Render
  if (name === 'tcapcut_render_project') {
    const project = ctx.requireProject(args.projectId);
    const requestedMode = String(args.mode ?? 'auto');
    const parity = projectRequiresWysiwyg(project);
    const useWysiwyg =
      requestedMode === 'wysiwyg-headless' || (requestedMode === 'auto' && parity.required);

    const outPath =
      (typeof args.outputPath === 'string' && args.outputPath.trim()) ||
      path.join(ctx.exportsDir, `${project.id}_render_${Date.now()}.mp4`);
    const codec = (args.codec === 'hevc' || args.codec === 'prores' ? args.codec : 'h264') as 'h264' | 'hevc' | 'prores';

    if (useWysiwyg && ctx.opts.renderProjectHeadless) {
      try {
        const res = await ctx.opts.renderProjectHeadless(project, {
          outputPath: outPath,
          codec,
          tenBitHevc: Boolean(args.tenBitHevc),
          width: typeof args.width === 'number' ? args.width : project.settings.width,
          height: typeof args.height === 'number' ? args.height : project.settings.height,
          fps: typeof args.fps === 'number' ? args.fps : project.settings.fps,
          burnSubtitles: args.burnSubtitles !== false,
          loudnorm: args.loudnorm !== false,
          preferWebCodecs: args.preferWebCodecs !== false,
        });
        return {
          handled: true,
          result: {
            ok: true,
            parityAssessment: parity,
            ...res,
          },
        };
      } catch (err) {
        if (requestedMode === 'wysiwyg-headless') {
          const fallbackRes = await exportProject(
            project,
            {
              mode: 'hardware',
              codec,
              tenBitHevc: Boolean(args.tenBitHevc),
              outputPath: outPath,
              width: typeof args.width === 'number' ? args.width : undefined,
              height: typeof args.height === 'number' ? args.height : undefined,
              fps: typeof args.fps === 'number' ? args.fps : undefined,
              burnSubtitles: args.burnSubtitles !== false,
              loudnorm: args.loudnorm !== false,
              lutsDir: ctx.lutsDir,
              presetsAssetsDir: ctx.opts.presetsAssetsDir,
              modelsDir: ctx.modelsDir,
            },
            ctx.tempDir,
            ctx.opts.db
          );
          return {
            handled: true,
            result: {
              ok: true,
              parityAssessment: parity,
              fallbackReason: err instanceof Error ? err.message : String(err),
              ...fallbackRes,
              modeUsed: 'hardware-fallback',
            },
          };
        }
      }
    }

    const res = await exportProject(
      project,
      {
        mode: requestedMode === 'lossless-hybrid' ? 'lossless-hybrid' : 'hardware',
        codec,
        tenBitHevc: Boolean(args.tenBitHevc),
        outputPath: outPath,
        width: typeof args.width === 'number' ? args.width : undefined,
        height: typeof args.height === 'number' ? args.height : undefined,
        fps: typeof args.fps === 'number' ? args.fps : undefined,
        burnSubtitles: args.burnSubtitles !== false,
        loudnorm: args.loudnorm !== false,
        lutsDir: ctx.lutsDir,
        presetsAssetsDir: ctx.opts.presetsAssetsDir,
        modelsDir: ctx.modelsDir,
      },
      ctx.tempDir,
      ctx.opts.db
    );
    return {
      handled: true,
      result: {
        ok: true,
        parityAssessment: parity,
        ...res,
      },
    };
  }

  // 2. Long-to-Shorts Viral Clipper (OpusClip Local + MCP)
  if (name === 'tcapcut_viral_clipper') {
    const mode = args.mode === 'analyze' ? 'analyze' : 'generate';
    let sourceAsset = null;
    if (typeof args.filePath === 'string' && args.filePath.trim()) {
      const fp = args.filePath.trim();
      if (!fs.existsSync(fp)) throw new Error(`Source video not found: ${fp}`);
      sourceAsset = await ctx.registerMediaFile(fp, 'vc_src');
    } else if (args.projectId && args.assetId) {
      const p = ctx.requireProject(args.projectId);
      sourceAsset = p.assets[String(args.assetId)] ?? null;
    }
    if (!sourceAsset) {
      throw new Error('Provide either filePath (absolute video path) or projectId + assetId.');
    }

    const caps = getAiCapabilities(ctx.opts.projectRoot, ctx.modelsDir);
    const commonOpts = {
      asset: sourceAsset,
      tempDir: ctx.tempDir,
      modelsDir: ctx.modelsDir,
      visionBinPath: caps.visionBinaryPath,
      language: typeof args.language === 'string' ? args.language : 'vi',
      targetCount: typeof args.targetCount === 'number' ? args.targetCount : 6,
      minDurationSec: typeof args.minDurationSec === 'number' ? args.minDurationSec : 18,
      maxDurationSec: typeof args.maxDurationSec === 'number' ? args.maxDurationSec : 60,
      llmConfig: (args.llmConfig as ChatCutLlmConfig | undefined) ?? null,
    };

    if (mode === 'analyze') {
      const res = await analyzeLongVideoForViralClips(commonOpts);
      return { handled: true, result: { ok: true, mode, assetId: sourceAsset.id, ...res } };
    }

    const brandKit =
      typeof args.brandKitId === 'string' && args.brandKitId.trim()
        ? ctx.opts.db.getBrandKit(args.brandKitId.trim())
        : null;
    const res = await generateViralShortsBatch({
      ...commonOpts,
      db: ctx.opts.db,
      dataDir: ctx.opts.dataDir,
      cacheDir: ctx.cacheDir,
      exportsDir: ctx.exportsDir,
      lutsDir: ctx.lutsDir,
      presetsAssetsDir: ctx.opts.presetsAssetsDir,
      captionPresetId: typeof args.captionPresetId === 'string' ? args.captionPresetId : 'krk_hormozi',
      addBroll: args.addBroll !== false,
      musicId: typeof args.musicId === 'string' ? args.musicId : null,
      brandKit,
      activeSpeakerTracking: args.activeSpeakerTracking !== false,
      autoExport: Boolean(args.autoExport),
      onProjectCreated: (p) => ctx.opts.onProjectMutated?.(p.id, p, `MCP Viral Clipper: ${p.name}`, client),
      onAssetRegistered: ctx.opts.onAssetRegistered,
      renderProjectHeadless: ctx.opts.renderProjectHeadless,
    });
    return { handled: true, result: { ok: true, mode, ...res } };
  }

  // 3. Batch Factory (CSV / JSON -> Multi-video pipeline)
  if (name === 'tcapcut_batch_factory') {
    const csvText = typeof args.csvText === 'string' ? args.csvText : undefined;
    const items = Array.isArray(args.items) ? (args.items as BatchFactoryItemSpec[]) : undefined;
    const defaults = (args.defaults && typeof args.defaults === 'object' ? args.defaults : {}) as Partial<BatchFactoryItemSpec>;
    const report = await runBatchVideoFactory({
      db: ctx.opts.db,
      csvText,
      items,
      defaults,
      mediaDir: ctx.mediaDir,
      exportsDir: ctx.exportsDir,
      lutsDir: ctx.lutsDir,
      modelsDir: ctx.modelsDir,
      presetsAssetsDir: ctx.opts.presetsAssetsDir,
      onProjectCreated: (p) => ctx.opts.onProjectMutated?.(p.id, p, `MCP Batch Factory: ${p.name}`, client),
      onAssetRegistered: ctx.opts.onAssetRegistered,
      renderProjectHeadless: ctx.opts.renderProjectHeadless,
    });
    return { handled: true, result: { ok: true, ...report } };
  }

  // 4. Generative B-Roll & AI Media Bridge (ComfyUI + Veo + Kling + Runway + Flux)
  if (name === 'tcapcut_generate_ai_media') {
    const project = args.projectId ? ctx.requireProject(args.projectId) : null;
    const provider = String(args.provider ?? 'local-procedural') as AiMediaProvider;
    const mediaType = args.mediaType === 'image' ? 'image' : 'video';
    const prompt = String(args.prompt ?? '').trim();
    if (!prompt) throw new Error('prompt is required.');
    const res = await generateAiBrollMedia({
      request: {
        provider,
        mediaType,
        prompt,
        negativePrompt: typeof args.negativePrompt === 'string' ? args.negativePrompt : undefined,
        aspectRatio: (args.aspectRatio as Exclude<AspectRatioPreset, 'custom'> | undefined) ?? (project?.settings.aspectRatio !== 'custom' ? project?.settings.aspectRatio : '9:16'),
        durationSec: typeof args.durationSec === 'number' ? args.durationSec : 4,
        apiKey: typeof args.apiKey === 'string' ? args.apiKey : undefined,
        endpoint: typeof args.endpoint === 'string' ? args.endpoint : undefined,
        model: typeof args.model === 'string' ? args.model : undefined,
        comfyWorkflowJson: args.comfyWorkflowJson && typeof args.comfyWorkflowJson === 'object' ? (args.comfyWorkflowJson as Record<string, unknown>) : undefined,
      },
      mediaDir: ctx.mediaDir,
      cacheDir: ctx.cacheDir,
      project,
      insertToTimeline: args.insertToTimeline !== false,
      startUs: typeof args.startSec === 'number' ? Math.round(args.startSec * US_PER_SEC) : 0,
      snapToBeat: args.snapToBeat !== false,
      onAssetRegistered: ctx.opts.onAssetRegistered,
    });
    if (project && res.insertedClipId) {
      ctx.commitProject(project.id, `MCP AI B-Roll (${provider})`, project, client);
    }
    return {
      handled: true,
      result: {
        ok: true,
        providerUsed: res.providerUsed,
        mediaType: res.mediaType,
        assetId: res.asset.id,
        filePath: res.asset.sourcePath,
        insertedClipId: res.insertedClipId ?? null,
        snappedTimeSec: res.snappedTimeUs != null ? Number((res.snappedTimeUs / US_PER_SEC).toFixed(3)) : null,
      },
    };
  }

  // 5. Full-Fidelity CapCut Draft Importer
  if (name === 'tcapcut_import_capcut_draft') {
    let rawDraft: CapCutDraftContent | null = null;
    let draftDir: string | null = null;
    if (typeof args.draftPath === 'string' && args.draftPath.trim()) {
      const dp = args.draftPath.trim();
      if (!fs.existsSync(dp)) throw new Error(`CapCut draft not found: ${dp}`);
      draftDir = path.dirname(dp);
      rawDraft = JSON.parse(fs.readFileSync(dp, 'utf8')) as CapCutDraftContent;
    } else if (args.draftJson && typeof args.draftJson === 'object') {
      rawDraft = args.draftJson as CapCutDraftContent;
    }
    if (!rawDraft) throw new Error('Provide either draftPath or draftJson.');

    const pathResolver = draftDir
      ? (orig: string): string | null => {
          if (!orig) return null;
          if (fs.existsSync(orig)) return orig;
          const base = path.basename(orig);
          const direct = path.join(draftDir!, base);
          if (fs.existsSync(direct)) return direct;
          const inRes = path.join(draftDir!, 'Resources', base);
          if (fs.existsSync(inRes)) return inRes;
          return null;
        }
      : undefined;
    const readBeatFile = (beatPath: string): string | null => {
      const resolved = pathResolver?.(beatPath) ?? (fs.existsSync(beatPath) ? beatPath : null);
      if (!resolved || !fs.existsSync(resolved)) return null;
      try {
        return fs.readFileSync(resolved, 'utf8');
      } catch {
        return null;
      }
    };

    const pid = typeof args.projectId === 'string' && args.projectId.trim() ? args.projectId.trim() : `cc_imp_${Date.now()}`;
    const { project, report } = importFromCapCutDraftDetailed(rawDraft, pid, (p) => fs.existsSync(p), pathResolver, readBeatFile);
    if (!rawDraft.name?.trim() && draftDir) {
      project.name = path.basename(draftDir) || project.name;
    }
    Object.values(project.assets).forEach((a) => ctx.opts.onAssetRegistered?.(a));
    const saved = ctx.opts.db.saveImportedProject(project);
    ctx.opts.onProjectMutated?.(saved.id, saved, `MCP Import CapCut Draft (${saved.name})`, client);
    return {
      handled: true,
      result: {
        ok: true,
        projectId: saved.id,
        name: saved.name,
        clipCount: Object.keys(saved.clips).length,
        markerCount: saved.markers.length,
        report,
      },
    };
  }

  return { handled: false };
}
