import fs from 'node:fs';
import path from 'node:path';
import {
  US_PER_SEC,
  importFromCapCutDraftDetailed,
  projectRequiresWysiwyg,
  type AspectRatioPreset,
  type CapCutDraftContent,
} from '@t-capcut/schema';
import { applyMotionTrackToClip, getAiCapabilities, runAppleVisionObjectTrack } from '../ai.js';
import { generateAiBrollMedia, type AiMediaProvider } from '../ai-media-bridge.js';
import { applyProAudioEnhancement } from '../audio-ducking.js';
import { runBatchVideoFactory, type BatchFactoryItemSpec } from '../batch-factory.js';
import type { ChatCutLlmConfig } from '../chatcut.js';
import { exportProject } from '../exporter.js';
import { generateAbHookVariants } from '../hook-factory.js';
import { applyParametricSmartTemplate, type SmartTemplateRecipeId } from '../smart-templates.js';
import { applyTranscriptEdits, buildProjectTranscript } from '../transcript-edit.js';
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
      name === 'tcapcut_generate_ai_media' ||
      name === 'tcapcut_apply_smart_template' ||
      name === 'tcapcut_generate_ab_hooks')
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

  // 1. Unified Preview <-> Export <-> Native Metal GPU <-> Headless MCP Render
  if (name === 'tcapcut_render_project') {
    const project = ctx.requireProject(args.projectId);
    const requestedMode = String(args.mode ?? 'auto');
    const parity = projectRequiresWysiwyg(project);
    const caps = getAiCapabilities(ctx.opts.projectRoot, ctx.modelsDir);
    const hasWebGlOnlyFx = Object.values(project.clips).some(
      (c) => (c.effects && c.effects.length > 0) || c.kind === 'sticker' || c.chromaKey?.enabled
    );
    const preferNativeMetal =
      (requestedMode === 'native-metal' || (requestedMode === 'auto' && !hasWebGlOnlyFx)) &&
      Boolean(caps.visionBinaryPath);
    const useWysiwyg =
      !preferNativeMetal &&
      (requestedMode === 'wysiwyg-headless' || (requestedMode === 'auto' && parity.required));

    const outPath =
      (typeof args.outputPath === 'string' && args.outputPath.trim()) ||
      path.join(ctx.exportsDir, `${project.id}_render_${Date.now()}.${args.codec === 'prores' ? 'mov' : 'mp4'}`);
    const codec = (args.codec === 'hevc' || args.codec === 'prores' ? args.codec : 'h264') as 'h264' | 'hevc' | 'prores';

    if (preferNativeMetal && caps.visionBinaryPath) {
      const res = await exportProject(
        project,
        {
          mode: 'native-metal',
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
          visionBinaryPath: caps.visionBinaryPath,
        },
        ctx.tempDir,
        ctx.opts.db
      );
      return { handled: true, result: { ok: true, parityAssessment: parity, ...res } };
    }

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

  // 6. Mũi 1 — Descript-style Transcript-Driven Video Editing
  if (name === 'tcapcut_transcript_edit') {
    const project = ctx.requireProject(args.projectId);
    const action = args.action === 'apply' ? 'apply' : 'build';
    const caps = getAiCapabilities(ctx.opts.projectRoot, ctx.modelsDir);
    const doc = await buildProjectTranscript(project, ctx.tempDir, ctx.modelsDir, caps.visionBinaryPath, {
      language: typeof args.language === 'string' ? args.language : 'vi',
      minSilenceSec: typeof args.minSilenceSec === 'number' ? args.minSilenceSec : 0.35,
    });
    if (action === 'build') {
      return { handled: true, result: { ok: true, action: 'build', transcript: doc } };
    }
    const edited = applyTranscriptEdits(project, doc, {
      deleteWordIds: Array.isArray(args.deleteWordIds) ? (args.deleteWordIds as string[]) : undefined,
      removeFillers: Boolean(args.removeFillers),
      removeSilences: Boolean(args.removeSilences),
      crossfadeMs: typeof args.crossfadeMs === 'number' ? args.crossfadeMs : 15,
    });
    const saved = ctx.commitProject(project.id, `MCP Transcript Edit (-${edited.savedDurationSec}s)`, edited.project, client);
    return {
      handled: true,
      result: {
        ok: true,
        action: 'apply',
        projectId: saved.id,
        cutCount: edited.cutCount,
        savedDurationSec: edited.savedDurationSec,
        crossfadeMs: edited.crossfadeMs,
        removedSpans: edited.removedSpans,
      },
    };
  }

  // 7. Mũi 2 — Apple Vision VNTrackObjectRequest Motion Tracker
  if (name === 'tcapcut_motion_track_clip') {
    const project = ctx.requireProject(args.projectId);
    const sourceClipId = String(args.sourceClipId ?? '');
    const targetClipId = String(args.targetClipId ?? '');
    const srcClip = project.clips[sourceClipId];
    if (!srcClip || !srcClip.assetId) throw new Error(`Source video clip "${sourceClipId}" not found.`);
    const asset = project.assets[srcClip.assetId];
    if (!asset || asset.kind !== 'video') throw new Error(`Asset for clip "${sourceClipId}" is not a video.`);
    const caps = getAiCapabilities(ctx.opts.projectRoot, ctx.modelsDir);
    if (!caps.visionBinaryPath) throw new Error('Apple Vision native binary (tcapcut-vision) not available.');

    const track = await runAppleVisionObjectTrack(
      asset,
      ctx.cacheDir,
      caps.visionBinaryPath,
      {
        x: typeof args.x === 'number' ? args.x : undefined,
        y: typeof args.y === 'number' ? args.y : undefined,
        width: typeof args.width === 'number' ? args.width : 0,
        height: typeof args.height === 'number' ? args.height : 0,
      },
      {
        startSec: srcClip.sourceStartUs / US_PER_SEC,
        endSec: (srcClip.sourceStartUs + srcClip.sourceDurationUs) / US_PER_SEC,
        fps: typeof args.fps === 'number' ? args.fps : 15,
      }
    );
    const applied = applyMotionTrackToClip(project, sourceClipId, targetClipId, track.points, {
      offsetX: typeof args.offsetX === 'number' ? args.offsetX : 0,
      offsetY: typeof args.offsetY === 'number' ? args.offsetY : 0,
      followScale: Boolean(args.followScale),
    });
    const saved = ctx.commitProject(project.id, `MCP Vision Motion Track (${applied.keyframeCount} kfs)`, applied.project, client);
    return {
      handled: true,
      result: {
        ok: true,
        projectId: saved.id,
        sourceClipId,
        targetClipId,
        autoFaceLocked: track.autoFaceLocked,
        trackedPoints: track.points.length,
        keyframesWritten: applied.keyframeCount,
      },
    };
  }

  // 8. Mũi 2 — Studio Voice Isolation + Speech-Envelope Auto-Ducking + True-Peak Loudnorm
  if (name === 'tcapcut_enhance_audio_pro') {
    const project = ctx.requireProject(args.projectId);
    const enhanced = await applyProAudioEnhancement(project, {
      voiceIsolation: args.voiceIsolation !== false,
      voiceIsolationStrength: typeof args.voiceIsolationStrength === 'number' ? args.voiceIsolationStrength : 0.85,
      autoDucking: args.autoDucking !== false,
      duckAmountDb: typeof args.duckAmountDb === 'number' ? args.duckAmountDb : -12,
      loudnessTargetLufs: typeof args.loudnessTargetLufs === 'number' ? args.loudnessTargetLufs : -14,
    });
    const saved = ctx.commitProject(project.id, 'MCP Studio Audio Pro (Voice Isolation + Ducking)', enhanced.project, client);
    return {
      handled: true,
      result: {
        ok: true,
        projectId: saved.id,
        voiceClipsEnhanced: enhanced.voiceClipsEnhanced,
        musicClipsDucked: enhanced.musicClipsDucked,
        speechIntervalsCount: enhanced.speechIntervalsCount,
        loudnessTargetLufs: enhanced.loudnessTargetLufs,
      },
    };
  }

  // 9. Mũi 4 — Parametric Smart Template (Vision Face-Safe + BPM Beat Sync)
  if (name === 'tcapcut_apply_smart_template') {
    const project = ctx.requireProject(args.projectId);
    const caps = getAiCapabilities(ctx.opts.projectRoot, ctx.modelsDir);
    const smart = await applyParametricSmartTemplate(project, {
      recipe: (args.recipe as SmartTemplateRecipeId) ?? 'tiktok-viral',
      filePaths: Array.isArray(args.filePaths) ? (args.filePaths as string[]) : undefined,
      assetIds: Array.isArray(args.assetIds) ? (args.assetIds as string[]) : undefined,
      title: typeof args.title === 'string' ? args.title : undefined,
      hookText: typeof args.hookText === 'string' ? args.hookText : undefined,
      aspectRatio: args.aspectRatio as AspectRatioPreset | undefined,
      targetDurationSec: typeof args.targetDurationSec === 'number' ? args.targetDurationSec : undefined,
      musicPresetId: typeof args.musicPresetId === 'string' ? args.musicPresetId : undefined,
      enableVoiceIsolation: args.enableVoiceIsolation !== false,
      cacheDir: ctx.cacheDir,
      presetsAssetsDir: ctx.opts.presetsAssetsDir,
      visionBinPath: caps.visionBinaryPath,
    });
    const saved = ctx.commitProject(project.id, `MCP Smart Template (${smart.recipe})`, smart.project, client);
    return {
      handled: true,
      result: {
        ok: true,
        projectId: saved.id,
        recipe: smart.recipe,
        clipsCreated: smart.clipsCreated,
        bpmUsed: smart.bpmUsed,
        faceSafeCaptionY: smart.faceSafeCaptionY,
        faceDetectionsUsed: smart.faceDetectionsUsed,
        lutApplied: smart.lutApplied,
        musicApplied: smart.musicApplied,
      },
    };
  }

  // 10. Mũi 4 — A/B/C Viral Hook Generator & Retention Ranking
  if (name === 'tcapcut_generate_ab_hooks') {
    const project = ctx.requireProject(args.projectId);
    const caps = getAiCapabilities(ctx.opts.projectRoot, ctx.modelsDir);
    const res = await generateAbHookVariants(ctx.opts.db, project, {
      topic: typeof args.topic === 'string' ? args.topic : undefined,
      hookA: typeof args.hookA === 'string' ? args.hookA : undefined,
      hookB: typeof args.hookB === 'string' ? args.hookB : undefined,
      hookC: typeof args.hookC === 'string' ? args.hookC : undefined,
      renderVariants: Boolean(args.renderVariants),
      exportsDir: ctx.exportsDir,
      tempDir: ctx.tempDir,
      lutsDir: ctx.lutsDir,
      presetsAssetsDir: ctx.opts.presetsAssetsDir,
      modelsDir: ctx.modelsDir,
      visionBinaryPath: caps.visionBinaryPath,
    });
    return { handled: true, result: { ok: true, ...res } };
  }

  // 11. Mũi 4 — Autonomous Watch-Folder Pipeline for Muse AI
  if (name === 'tcapcut_watch_folder') {
    const mgr = ctx.opts.watchFolders;
    if (!mgr) throw new Error('WatchFolderManager not initialized on this server.');
    const action = String(args.action ?? 'status');
    if (action === 'status') {
      return { handled: true, result: { ok: true, ...mgr.getStatus() } };
    }
    if (action === 'add') {
      const folderPath = String(args.folderPath ?? '').trim();
      if (!folderPath) throw new Error('folderPath is required for action=add.');
      const rule = mgr.addRule({
        name: typeof args.name === 'string' ? args.name : undefined,
        folderPath,
        recipe: (args.recipe as SmartTemplateRecipeId) ?? 'tiktok-viral',
        aspectRatio: (args.aspectRatio as AspectRatioPreset) ?? '9:16',
        enableVoiceIsolation: args.enableVoiceIsolation !== false,
        generateAbHooks: Boolean(args.generateAbHooks),
        autoRender: Boolean(args.autoRender),
      });
      return { handled: true, result: { ok: true, rule } };
    }
    if (action === 'remove') {
      const removed = mgr.removeRule(String(args.ruleId ?? ''));
      return { handled: true, result: { ok: true, removed } };
    }
    if (action === 'start' || action === 'stop') {
      const rule = mgr.toggleRule(String(args.ruleId ?? ''), action === 'start');
      if (!rule) throw new Error(`Watch-folder rule not found: ${args.ruleId}`);
      return { handled: true, result: { ok: true, rule } };
    }
    if (action === 'process_now') {
      const records = await mgr.processNow(typeof args.ruleId === 'string' ? args.ruleId : undefined);
      return { handled: true, result: { ok: true, processedCount: records.length, records } };
    }
    throw new Error(`Unsupported watch_folder action: ${action}`);
  }

  return { handled: false };
}
