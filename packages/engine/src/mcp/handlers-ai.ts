import fs from 'node:fs';
import path from 'node:path';
import {
  US_PER_SEC,
  createDefaultAudioState,
  createDefaultChromaKey,
  createDefaultColorGrade,
  createDefaultMask,
  createDefaultSpeed,
  createDefaultTextStyle,
  createDefaultTransform,
  exportSubtitlesToSRT,
  exportToCapCutDraft,
  exportToFCPXML,
  exportToOTIO,
  projectRequiresWysiwyg,
  type AspectRatioPreset,
  type MediaAsset,
} from '@t-capcut/schema';
import {
  AUDIO_BY_ID,
  DEMO_SCENES_CATALOG,
  SUB_TEMPLATES_CATALOG,
  TEMPLATE_BY_ID,
  VIDEO_TEMPLATES_CATALOG,
  applyBrandKitToProject,
  applyVideoTemplateToProject,
  buildAutoBeatMontageProject,
  insertSubTemplateAtPlayhead,
  type AutoMontageStyle,
} from '@t-capcut/presets';
import {
  detectBeats,
  detectScenes,
  detectSilence,
  detectViralHighlights,
  findFillerWordSpans,
  getAiCapabilities,
  runAppleVisionActiveSpeakerTrack,
  runAppleVisionFaceTrack,
  runAppleVisionMatting,
  separateAudioStems,
  stabilizeVideoFfmpeg,
  transcribeMedia,
  upscaleVideoFfmpeg,
} from '../ai.js';
import { importCapCutTemplateFromUrl, scanAndSyncLocalCapCutVault } from '../capcut-sync.js';
import { applyChatCutPlan, buildChatCutPlan, type ChatCutLlmConfig } from '../chatcut.js';
import { exportAnimatedGifOrWebp, exportCoverFrame, exportProject } from '../exporter.js';
import { auditTimelineRetention } from '../retention-audit.js';
import { buildScriptToVideoProject } from '../script-director.js';
import { generateNeuralTtsVoiceover, type TtsProvider } from '../tts.js';
import type { McpToolContext } from './types.js';

export async function handleAiMcpTool(
  ctx: McpToolContext,
  name: string,
  args: Record<string, unknown>,
  client: string
): Promise<{ handled: boolean; result?: unknown }> {
  if (name === 'tcapcut_apply_template') {
    const project = ctx.requireProject(args.projectId);
    const tpl = TEMPLATE_BY_ID[String(args.templateId ?? '')];
    if (!tpl) throw new Error(`Unknown templateId "${args.templateId}".`);
    let visualAssets: MediaAsset[] = [];
    if (Array.isArray(args.slotAssetIds) && args.slotAssetIds.length > 0) {
      visualAssets = args.slotAssetIds.map((aid) => project.assets[String(aid)]).filter((a): a is MediaAsset => Boolean(a));
    } else {
      visualAssets = Object.values(project.assets).filter((a) => a.kind === 'video' || a.kind === 'image');
    }
    if (visualAssets.length === 0) {
      for (const scene of DEMO_SCENES_CATALOG.slice(0, Math.max(3, tpl.slots.length))) {
        const demoPath = path.join(ctx.opts.presetsAssetsDir, 'demo', scene.filename);
        if (fs.existsSync(demoPath)) {
          visualAssets.push(await ctx.registerMediaFile(demoPath, `demo_${scene.id}`, scene.name));
        }
      }
    }
    let musicAsset: MediaAsset | null = null;
    const musPreset = AUDIO_BY_ID[tpl.musicId];
    if (musPreset) {
      const musPath = path.join(ctx.opts.presetsAssetsDir, 'audio', musPreset.filename);
      if (fs.existsSync(musPath)) {
        musicAsset = await ctx.registerMediaFile(musPath, `aud_${musPreset.id}`, musPreset.name);
        musicAsset.beatsUs = musPreset.beatsUs;
      }
    }
    const sfxAssetsById: Record<string, MediaAsset> = {};
    for (const ev of tpl.sfxEvents ?? []) {
      const sp = AUDIO_BY_ID[ev.sfxId];
      if (sp && !sfxAssetsById[ev.sfxId]) {
        const sfxPath = path.join(ctx.opts.presetsAssetsDir, 'audio', sp.filename);
        if (fs.existsSync(sfxPath)) {
          sfxAssetsById[ev.sfxId] = await ctx.registerMediaFile(sfxPath, `sfx_${sp.id}`, sp.name);
        }
      }
    }
    const slotAssets = tpl.slots.map((_, i) => (visualAssets.length > 0 ? visualAssets[i % visualAssets.length]! : null));
    const textOverrides: Record<number, string> = {};
    if (args.textOverrides && typeof args.textOverrides === 'object') {
      for (const [k, v] of Object.entries(args.textOverrides as Record<string, unknown>)) {
        textOverrides[Number(k)] = String(v);
      }
    }
    const next = applyVideoTemplateToProject(project, tpl, slotAssets, musicAsset, { textOverrides, sfxAssetsById });
    const saved = ctx.commitProject(project.id, `MCP Apply Template: ${tpl.name}`, next, client);
    return { handled: true, result: { ok: true, projectId: saved.id, templateName: tpl.name, clipCount: Object.keys(saved.clips).length } };
  }

  if (name === 'tcapcut_insert_sub_template') {
    const project = ctx.requireProject(args.projectId);
    const subId = String(args.subTemplateId ?? '');
    const block = SUB_TEMPLATES_CATALOG.find((s) => s.id === subId);
    if (!block) throw new Error(`Unknown subTemplateId "${subId}".`);
    let sfxAsset: MediaAsset | null = null;
    if (block.sfxId && AUDIO_BY_ID[block.sfxId]) {
      const sp = AUDIO_BY_ID[block.sfxId]!;
      const sfxPath = path.join(ctx.opts.presetsAssetsDir, 'audio', sp.filename);
      if (fs.existsSync(sfxPath)) sfxAsset = await ctx.registerMediaFile(sfxPath, `sfx_${sp.id}`, sp.name);
    }
    const { project: next, insertedClipIds } = insertSubTemplateAtPlayhead(project, subId, Math.round(Number(args.atSec ?? 0) * US_PER_SEC), {
      sfxAsset,
      titleOverride: args.titleOverride ? String(args.titleOverride) : undefined,
      subtitleOverride: args.subtitleOverride ? String(args.subtitleOverride) : undefined,
    });
    ctx.commitProject(project.id, `MCP Insert Block: ${block.name}`, next, client);
    return { handled: true, result: { ok: true, insertedClipIds, blockName: block.name } };
  }

  if (name === 'tcapcut_auto_beat_montage') {
    const project = ctx.requireProject(args.projectId);
    const style = (args.style as AutoMontageStyle) || 'velocity';
    let assets: MediaAsset[] = [];
    if (Array.isArray(args.assetIds) && args.assetIds.length > 0) {
      assets = args.assetIds.map((id) => project.assets[String(id)]).filter((a): a is MediaAsset => Boolean(a));
    } else {
      assets = Object.values(project.assets).filter((a) => a.kind === 'video' || a.kind === 'image');
    }
    if (assets.length === 0) {
      for (const scene of DEMO_SCENES_CATALOG) {
        const demoPath = path.join(ctx.opts.presetsAssetsDir, 'demo', scene.filename);
        if (fs.existsSync(demoPath)) assets.push(await ctx.registerMediaFile(demoPath, `demo_${scene.id}`, scene.name));
      }
    }
    let musicAsset: MediaAsset | null = null;
    const musId = args.musicPresetId ? String(args.musicPresetId) : style === 'velocity' ? 'mus_vina_bounce134' : style === 'cinematic' ? 'mus_cine_orchestra' : 'mus_vlog_morning';
    const musPreset = AUDIO_BY_ID[musId];
    if (musPreset) {
      const musPath = path.join(ctx.opts.presetsAssetsDir, 'audio', musPreset.filename);
      if (fs.existsSync(musPath)) {
        musicAsset = await ctx.registerMediaFile(musPath, `aud_${musPreset.id}`, musPreset.name);
        musicAsset.beatsUs = musPreset.beatsUs;
      }
    }
    const next = buildAutoBeatMontageProject(project, {
      assets,
      musicAsset,
      style,
      aspectRatio: args.aspectRatio as Exclude<AspectRatioPreset, 'custom'> | undefined,
      beatsPerCut: typeof args.beatsPerCut === 'number' ? args.beatsPerCut : undefined,
      titleText: args.titleText ? String(args.titleText) : undefined,
    });
    const saved = ctx.commitProject(project.id, `MCP Auto-Beat Montage (${style})`, next, client);
    return { handled: true, result: { ok: true, projectId: saved.id, style, clipCount: Object.keys(saved.clips).length } };
  }

  if (name === 'tcapcut_analyze_media_ai') {
    const project = ctx.requireProject(args.projectId);
    const asset = project.assets[String(args.assetId ?? '')];
    if (!asset) throw new Error(`Asset "${args.assetId}" not found in project.`);
    const task = String(args.task);
    const caps = getAiCapabilities(ctx.opts.projectRoot, ctx.modelsDir);
    if (task === 'silence') return { handled: true, result: { silences: await detectSilence(asset.sourcePath) } };
    if (task === 'scenes') return { handled: true, result: { scenesUs: await detectScenes(asset.sourcePath) } };
    if (task === 'beats') return { handled: true, result: { beatsUs: await detectBeats(asset.sourcePath, ctx.tempDir) } };
    if (task === 'transcribe') {
      const res = await transcribeMedia(asset, ctx.tempDir, ctx.modelsDir, String(args.language || 'vi'), caps.visionBinaryPath);
      asset.transcript = res.segments;
      ctx.commitProject(project.id, 'MCP AI Transcribe', project, client);
      return { handled: true, result: res };
    }
    if (task === 'highlights') return { handled: true, result: { highlights: await detectViralHighlights(asset, ctx.tempDir) } };
    if (task === 'remove-fillers') {
      const segs = asset.transcript ?? (await transcribeMedia(asset, ctx.tempDir, ctx.modelsDir, String(args.language || 'vi'), caps.visionBinaryPath)).segments;
      return { handled: true, result: { fillers: findFillerWordSpans(segs) } };
    }
    if (task === 'matting') {
      if (!caps.visionBinaryPath) throw new Error('Apple Vision helper binary not found.');
      const maskPath = await runAppleVisionMatting(asset, ctx.cacheDir, caps.visionBinaryPath);
      asset.mattingMaskPath = maskPath;
      ctx.commitProject(project.id, 'MCP AI Matting', project, client);
      return { handled: true, result: { ok: true, mattingMaskPath: maskPath } };
    }
    if (task === 'face-track') {
      if (!caps.visionBinaryPath) throw new Error('Apple Vision helper binary not found.');
      return { handled: true, result: { track: await runAppleVisionFaceTrack(asset, ctx.cacheDir, caps.visionBinaryPath) } };
    }
    if (task === 'active-speaker-track') {
      if (!caps.visionBinaryPath) throw new Error('Apple Vision helper binary not found.');
      return { handled: true, result: { track: await runAppleVisionActiveSpeakerTrack(asset, ctx.cacheDir, caps.visionBinaryPath) } };
    }
    if (task === 'stabilize') {
      const out = await stabilizeVideoFfmpeg(asset, ctx.cacheDir);
      asset.stabilizedPath = out;
      ctx.commitProject(project.id, 'MCP Stabilize Video', project, client);
      return { handled: true, result: { ok: true, stabilizedPath: out } };
    }
    if (task === 'upscale') {
      const out = await upscaleVideoFfmpeg(asset, ctx.cacheDir);
      asset.upscaledPath = out;
      ctx.commitProject(project.id, 'MCP Upscale Video', project, client);
      return { handled: true, result: { ok: true, upscaledPath: out } };
    }
    if (task === 'stem-separate') return { handled: true, result: await separateAudioStems(asset, ctx.cacheDir) };
    throw new Error(`Unsupported AI task "${task}".`);
  }

  if (name === 'tcapcut_generate_tts_voiceover') {
    const project = ctx.requireProject(args.projectId);
    const text = String(args.text ?? '').trim();
    if (!text) throw new Error('Missing voiceover text.');
    const lang = args.language === 'en' ? 'en' : 'vi';
    const tts = await generateNeuralTtsVoiceover(text, ctx.mediaDir, {
      provider: (args.provider as TtsProvider) ?? 'edge-tts',
      language: lang,
      voice: typeof args.voice === 'string' ? args.voice : undefined,
      rate: typeof args.rate === 'string' ? args.rate : undefined,
      apiKey: typeof args.apiKey === 'string' ? args.apiKey : undefined,
      endpoint: typeof args.endpoint === 'string' ? args.endpoint : undefined,
    });
    const asset = await ctx.registerMediaFile(tts.audioPath, 'tts', `TTS (${tts.providerUsed}): ${text.slice(0, 22)}`);
    project.assets[asset.id] = asset;
    const audioTrack = project.tracks.find((t) => t.type === 'audio') ?? project.tracks[project.tracks.length - 1]!;
    const startUs = Math.round(Number(args.startSec ?? 0) * US_PER_SEC);
    const clipId = `tts_${Date.now()}`;
    project.clips[clipId] = {
      id: clipId,
      trackId: audioTrack.id,
      assetId: asset.id,
      kind: 'audio',
      name: asset.name,
      timelineStartUs: startUs,
      durationUs: asset.durationUs,
      sourceStartUs: 0,
      sourceDurationUs: asset.durationUs,
      locked: false,
      disabled: false,
      transform: createDefaultTransform(),
      colorGrade: createDefaultColorGrade(),
      chromaKey: createDefaultChromaKey(),
      mask: createDefaultMask(),
      speed: createDefaultSpeed(),
      audio: { ...createDefaultAudioState(), voicePreset: 'podcast' },
      keyframes: {},
      effects: [],
      aiMattingEnabled: false,
      autoReframeEnabled: false,
    };
    if (args.addCaption !== false) {
      const textTrack = project.tracks.find((t) => t.type === 'text') ?? project.tracks[0]!;
      const capId = `tts_cap_${Date.now()}`;
      const style = createDefaultTextStyle(text);
      style.karaokeEnabled = true;
      style.words = tts.segment.words.map((w) => ({
        text: w.text,
        startUs: startUs + w.startUs,
        endUs: startUs + w.endUs,
      }));
      project.clips[capId] = {
        id: capId,
        trackId: textTrack.id,
        assetId: null,
        kind: 'text',
        name: text.slice(0, 24),
        timelineStartUs: startUs,
        durationUs: asset.durationUs,
        sourceStartUs: 0,
        sourceDurationUs: asset.durationUs,
        locked: false,
        disabled: false,
        transform: { ...createDefaultTransform(), y: 0.34 },
        colorGrade: createDefaultColorGrade(),
        chromaKey: createDefaultChromaKey(),
        mask: createDefaultMask(),
        speed: createDefaultSpeed(),
        audio: createDefaultAudioState(),
        keyframes: {},
        text: style,
        effects: [],
        aiMattingEnabled: false,
        autoReframeEnabled: false,
      };
    }
    ctx.commitProject(project.id, `MCP Neural TTS (${tts.providerUsed})`, project, client);
    return {
      handled: true,
      result: {
        ok: true,
        clipId,
        assetId: asset.id,
        providerUsed: tts.providerUsed,
        voiceUsed: tts.voiceUsed,
        durationSec: asset.durationUs / US_PER_SEC,
        ...(tts.fallbackNotice ? { fallbackNotice: tts.fallbackNotice } : {}),
      },
    };
  }

  if (name === 'tcapcut_chatcut_execute') {
    const project = ctx.requireProject(args.projectId);
    const caps = getAiCapabilities(ctx.opts.projectRoot, ctx.modelsDir);
    const llmConfig = (args.llmConfig as ChatCutLlmConfig | undefined) ?? null;
    const plan = await buildChatCutPlan(project, String(args.prompt ?? ''), ctx.tempDir, ctx.modelsDir, {
      selectedClipId: args.selectedClipId ? String(args.selectedClipId) : null,
      visionBinPath: caps.visionBinaryPath,
      llmConfig,
    });
    if (args.dryRun) return { handled: true, result: { plan } };
    const next = applyChatCutPlan(project, plan);
    const saved = ctx.commitProject(project.id, `MCP ChatCut: ${String(args.prompt ?? '').slice(0, 32)}`, next, client);
    return { handled: true, result: { ok: true, plan, clipCount: Object.keys(saved.clips).length } };
  }

  if (name === 'tcapcut_export_timeline') {
    const project = ctx.requireProject(args.projectId);
    const format = String(args.format ?? 'mp4-hardware');
    if (format === 'capcut-draft') return { handled: true, result: exportToCapCutDraft(project) };
    if (format === 'fcpxml') return { handled: true, result: { fcpxml: exportToFCPXML(project) } };
    if (format === 'otio') return { handled: true, result: JSON.parse(exportToOTIO(project)) };
    if (format === 'subtitle-srt') return { handled: true, result: { srt: exportSubtitlesToSRT(Object.values(project.clips)) } };
    const ext = format === 'gif' ? 'gif' : format === 'webp' ? 'webp' : format === 'cover-frame' ? 'png' : format === 'audio-only' ? 'm4a' : 'mp4';
    const outPath = (typeof args.outputPath === 'string' && args.outputPath.trim()) || path.join(ctx.exportsDir, `${project.id}_mcp_${Date.now()}.${ext}`);
    if (format === 'gif' || format === 'webp') {
      return {
        handled: true,
        result: await exportAnimatedGifOrWebp(project, {
          format,
          outputPath: outPath,
          width: typeof args.width === 'number' ? args.width : 480,
          fps: typeof args.fps === 'number' ? args.fps : 15,
          lutsDir: ctx.lutsDir,
          presetsAssetsDir: ctx.opts.presetsAssetsDir,
          modelsDir: ctx.modelsDir,
        }, ctx.tempDir, ctx.opts.db),
      };
    }
    if (format === 'cover-frame') {
      const tUs = Math.round(Number(args.coverTimeSec ?? 0.5) * US_PER_SEC);
      return { handled: true, result: await exportCoverFrame(project, tUs, outPath, ctx.tempDir) };
    }
    const parity = projectRequiresWysiwyg(project);
    if ((format === 'mp4-wysiwyg' || (format === 'auto' && parity.required)) && ctx.opts.renderProjectHeadless) {
      return {
        handled: true,
        result: await ctx.opts.renderProjectHeadless(project, {
          outputPath: outPath,
          width: typeof args.width === 'number' ? args.width : undefined,
          height: typeof args.height === 'number' ? args.height : undefined,
          fps: typeof args.fps === 'number' ? args.fps : undefined,
          burnSubtitles: true,
          loudnorm: true,
          preferWebCodecs: args.preferWebCodecs !== false,
        }),
      };
    }
    return {
      handled: true,
      result: await exportProject(project, {
        mode: format === 'mp4-lossless' ? 'lossless-hybrid' : format === 'audio-only' ? 'audio-only' : 'hardware',
        outputPath: outPath,
        width: typeof args.width === 'number' ? args.width : undefined,
        height: typeof args.height === 'number' ? args.height : undefined,
        fps: typeof args.fps === 'number' ? args.fps : undefined,
        lutsDir: ctx.lutsDir,
        presetsAssetsDir: ctx.opts.presetsAssetsDir,
        modelsDir: ctx.modelsDir,
      }, ctx.tempDir, ctx.opts.db),
    };
  }

  if (name === 'tcapcut_quick_create_video') {
    const tplId = String(args.templateId ?? '');
    const tpl = TEMPLATE_BY_ID[tplId];
    if (!tpl) throw new Error(`Unknown templateId "${tplId}". Available: ${VIDEO_TEMPLATES_CATALOG.length} templates.`);
    const pid = typeof args.projectId === 'string' && args.projectId.trim() ? args.projectId.trim() : `proj_qc_${Date.now()}`;
    let base = ctx.opts.db.getProject(pid);
    if (!base) {
      base = ctx.opts.db.createProject(pid, typeof args.projectName === 'string' && args.projectName.trim() ? args.projectName.trim() : tpl.name);
    }
    const slotAssets: MediaAsset[] = [];
    const mediaPaths = Array.isArray(args.mediaPaths) ? args.mediaPaths.map((x) => String(x)).filter(Boolean) : [];
    for (let i = 0; i < mediaPaths.length; i++) {
      if (fs.existsSync(mediaPaths[i]!)) slotAssets.push(await ctx.registerMediaFile(mediaPaths[i]!, `qc_${i}`));
    }
    if (slotAssets.length === 0) {
      for (const demo of DEMO_SCENES_CATALOG) {
        const fp = path.join(ctx.opts.presetsAssetsDir, 'demo', demo.filename);
        if (fs.existsSync(fp)) {
          const stat = fs.statSync(fp);
          const asset: MediaAsset = {
            id: `demo_qc_${demo.id}`,
            name: demo.name,
            kind: 'video',
            sourcePath: fp,
            durationUs: Math.round(demo.durationSec * US_PER_SEC),
            width: demo.width,
            height: demo.height,
            fps: 30,
            hasAudio: false,
            fileSizeBytes: stat.size,
            createdAt: Date.now(),
            proxyStatus: 'ready',
          };
          ctx.opts.onAssetRegistered?.(asset);
          slotAssets.push(asset);
        }
      }
    }
    let musicAsset: MediaAsset | null = null;
    const musPreset = AUDIO_BY_ID[tpl.musicId];
    if (musPreset) {
      const mp = path.join(ctx.opts.presetsAssetsDir, 'audio', musPreset.filename);
      if (fs.existsSync(mp)) {
        const stat = fs.statSync(mp);
        musicAsset = {
          id: `mus_${musPreset.id}`,
          name: musPreset.name,
          kind: 'audio',
          sourcePath: mp,
          durationUs: Math.round(musPreset.durationSec * US_PER_SEC),
          width: 0,
          height: 0,
          fps: 30,
          hasAudio: true,
          fileSizeBytes: stat.size,
          createdAt: Date.now(),
          proxyStatus: 'ready',
          beatsUs: musPreset.beatsUs,
        };
        ctx.opts.onAssetRegistered?.(musicAsset);
      }
    }
    const textOverrides: Record<number, string> = {};
    if (Array.isArray(args.textOverrides)) {
      args.textOverrides.forEach((t, idx) => {
        if (typeof t === 'string' && t.trim()) textOverrides[idx] = t.trim();
      });
    }
    let next = applyVideoTemplateToProject(base, tpl, slotAssets, musicAsset, { textOverrides });
    if (typeof args.projectName === 'string' && args.projectName.trim()) next.name = args.projectName.trim();
    if (typeof args.brandKitId === 'string' && args.brandKitId.trim()) {
      const kit = ctx.opts.db.getBrandKit(args.brandKitId.trim());
      if (kit) next = applyBrandKitToProject(next, kit).project;
    }
    const saved = ctx.commitProject(base.id, `MCP Quick Create: ${tpl.name}`, next, client);
    return { handled: true, result: { ok: true, projectId: saved.id, templateId: tpl.id, name: saved.name, clipCount: Object.keys(saved.clips).length, aspectRatio: saved.settings.aspectRatio } };
  }

  if (name === 'tcapcut_script_to_video') {
    const scriptText = String(args.scriptText ?? '').trim();
    if (!scriptText) throw new Error('scriptText is required.');
    const pid = typeof args.projectId === 'string' && args.projectId.trim() ? args.projectId.trim() : `proj_s2v_${Date.now()}`;
    let existing = ctx.opts.db.getProject(pid);
    if (!existing) {
      existing = ctx.opts.db.createProject(pid, typeof args.projectName === 'string' && args.projectName.trim() ? args.projectName.trim() : 'AI Script Video');
    }
    const brandKit = typeof args.brandKitId === 'string' && args.brandKitId.trim() ? ctx.opts.db.getBrandKit(args.brandKitId.trim()) : null;
    const built = await buildScriptToVideoProject({
      projectId: existing.id,
      projectName: typeof args.projectName === 'string' ? args.projectName : existing.name,
      scriptText,
      aspectRatio: (args.aspectRatio as Exclude<AspectRatioPreset, 'custom'>) ?? '9:16',
      language: args.language === 'en' ? 'en' : 'vi',
      ttsProvider: (args.ttsProvider as TtsProvider | undefined) ?? 'edge-tts',
      voiceName: typeof args.voiceName === 'string' ? args.voiceName : undefined,
      generateVoiceover: Boolean(args.generateVoiceover),
      lutId: args.lutId === null ? null : typeof args.lutId === 'string' ? args.lutId : undefined,
      musicId: args.musicId === null ? null : typeof args.musicId === 'string' ? args.musicId : undefined,
      brandKit,
      presetsAssetsDir: ctx.opts.presetsAssetsDir,
      mediaDir: ctx.mediaDir,
      onAssetRegistered: ctx.opts.onAssetRegistered,
    });
    const saved = ctx.commitProject(existing.id, `MCP Script-to-Video (${built.scenes.length} scenes)`, built.project, client);
    return { handled: true, result: { ok: true, projectId: saved.id, sceneCount: built.scenes.length, voiceoverCount: built.voiceoverCount, usedFallbackStock: built.usedFallbackStock, clipCount: Object.keys(saved.clips).length } };
  }

  if (name === 'tcapcut_audit_timeline') {
    const project = ctx.requireProject(args.projectId);
    const report = auditTimelineRetention(project);
    if (args.autoFix && report.recommendedPlan.ops.length > 0) {
      const fixed = applyChatCutPlan(project, report.recommendedPlan);
      const saved = ctx.commitProject(project.id, `MCP Retention Auto-Fix (${report.score}→)`, fixed, client);
      const afterReport = auditTimelineRetention(saved);
      return { handled: true, result: { ok: true, autoFixed: true, scoreBefore: report.score, scoreAfter: afterReport.score, gradeAfter: afterReport.grade, appliedOps: report.recommendedPlan.ops.length, report: afterReport } };
    }
    return { handled: true, result: { ok: true, autoFixed: false, report } };
  }

  if (name === 'tcapcut_sync_capcut_vault') {
    const mode = args.mode === 'import_url' ? 'import_url' : 'scan_local';
    if (mode === 'import_url') {
      const url = String(args.templateUrl ?? '').trim();
      if (!url) throw new Error('templateUrl is required when mode="import_url"');
      const imported = await importCapCutTemplateFromUrl(url);
      return { handled: true, result: { ok: true, mode, ...imported } };
    }
    const res = scanAndSyncLocalCapCutVault({
      dataDir: ctx.opts.dataDir,
      customDir: typeof args.customDir === 'string' && args.customDir.trim() ? args.customDir.trim() : undefined,
    });
    return { handled: true, result: { ok: true, mode, ...res } };
  }

  return { handled: false };
}
