import fs from 'node:fs';
import http from 'node:http';
import { US_PER_SEC, type AspectRatioPreset, type MediaAsset } from '@t-capcut/schema';
import {
  applyMotionTrackToClip,
  detectBeats,
  detectScenes,
  detectSilence,
  detectViralHighlights,
  downloadWhisperModel,
  findFillerWordSpans,
  getAiCapabilities,
  runAppleVisionActiveSpeakerTrack,
  runAppleVisionFaceTrack,
  runAppleVisionMatting,
  runAppleVisionObjectMatting,
  runAppleVisionObjectTrack,
  separateAudioStems,
  stabilizeVideoFfmpeg,
  transcribeMedia,
  upscaleVideoFfmpeg,
  type WhisperModelVariant,
} from '../ai.js';
import { generateAiBrollMedia, probeAiMediaProviders, type AiMediaProvider } from '../ai-media-bridge.js';
import { applyProAudioEnhancement } from '../audio-ducking.js';
import { parseBatchCsvToItems, runBatchVideoFactory, type BatchFactoryItemSpec } from '../batch-factory.js';
import { applyChatCutPlan, buildChatCutPlan, type ChatCutLlmConfig } from '../chatcut.js';
import { generateAbHookVariants } from '../hook-factory.js';
import { extractWaveformPeaks, generateThumbnailStrip, probeMedia } from '../media.js';
import { auditTimelineRetention } from '../retention-audit.js';
import { buildScriptToVideoProject } from '../script-director.js';
import { applyParametricSmartTemplate, type SmartTemplateRecipeId } from '../smart-templates.js';
import { applyTranscriptEdits, buildProjectTranscript } from '../transcript-edit.js';
import { NEURAL_TTS_VOICES, detectLocalTtsCapabilities, generateNeuralTtsVoiceover, type TtsProvider } from '../tts.js';
import { analyzeLongVideoForViralClips, generateViralShortsBatch, type ViralClipCandidate } from '../viral-clipper.js';
import { readJsonBody, sendJson, type ServerRouteContext } from './http-utils.js';

export async function handleAiV9Routes(
  ctx: ServerRouteContext,
  req: http.IncomingMessage,
  res: http.ServerResponse,
  pathname: string
): Promise<boolean> {
  // Whisper 1-click model & CoreML setup
  if ((pathname === '/api/ai/download-whisper' || pathname === '/api/ai/setup-whisper') && req.method === 'POST') {
    const body = await readJsonBody(req);
    const variant = (body.variant ?? (pathname === '/api/ai/setup-whisper' ? 'large-v3-turbo-q5_0' : 'tiny')) as WhisperModelVariant;
    const resModel = await downloadWhisperModel(ctx.modelsDir, variant, {
      includeCoreMl: Boolean(body.includeCoreMl ?? pathname === '/api/ai/setup-whisper'),
    });
    sendJson(req, res, 200, resModel);
    return true;
  }

  // Neural TTS voices list & synthesizer
  if (pathname === '/api/ai/tts/voices' && req.method === 'GET') {
    sendJson(req, res, 200, {
      voices: NEURAL_TTS_VOICES,
      capabilities: detectLocalTtsCapabilities(),
    });
    return true;
  }

  if (pathname === '/api/ai/tts' && req.method === 'POST') {
    const body = await readJsonBody(req);
    if (!body.text?.trim()) {
      sendJson(req, res, 400, { error: 'Missing TTS text' });
      return true;
    }
    const resTts = await generateNeuralTtsVoiceover(body.text.trim(), ctx.mediaDir, {
      provider: (body.provider as TtsProvider) ?? 'edge-tts',
      language: body.language === 'en' ? 'en' : 'vi',
      voice: typeof body.voice === 'string' ? body.voice : undefined,
      rate: typeof body.rate === 'string' ? body.rate : undefined,
      pitch: typeof body.pitch === 'string' ? body.pitch : undefined,
      apiKey: typeof body.apiKey === 'string' ? body.apiKey : undefined,
      endpoint: typeof body.endpoint === 'string' ? body.endpoint : undefined,
      model: typeof body.model === 'string' ? body.model : undefined,
      refAudioPath: typeof body.refAudioPath === 'string' ? body.refAudioPath : undefined,
      refText: typeof body.refText === 'string' ? body.refText : undefined,
    });
    const asset = await probeMedia(resTts.audioPath, `asset_tts_${Date.now()}`);
    asset.name = `AI Voice (${resTts.providerUsed}): ${body.text.trim().slice(0, 20)}`;
    asset.transcript = [resTts.segment];
    asset.waveformPath = await extractWaveformPeaks(asset, ctx.cacheDir).catch(() => null);
    ctx.registeredAssets.set(asset.id, asset);
    sendJson(req, res, 200, {
      asset,
      segment: resTts.segment,
      providerUsed: resTts.providerUsed,
      voiceUsed: resTts.voiceUsed,
      ...(resTts.fallbackNotice ? { fallbackNotice: resTts.fallbackNotice } : {}),
    });
    return true;
  }

  // Core On-Device AI Analyze
  if (pathname === '/api/ai/analyze' && req.method === 'POST') {
    const body = await readJsonBody(req);
    const project = ctx.db.getProject(body.projectId);
    const asset = project?.assets[body.assetId];
    if (!project || !asset) {
      sendJson(req, res, 404, { error: 'Asset not found' });
      return true;
    }
    const caps = getAiCapabilities(ctx.projectRoot, ctx.modelsDir);
    if (body.task === 'silence') {
      sendJson(req, res, 200, { silences: await detectSilence(asset.sourcePath) });
      return true;
    }
    if (body.task === 'scenes') {
      const scenesUs = await detectScenes(asset.sourcePath);
      asset.scenesUs = scenesUs;
      ctx.db.applyProjectSnapshot(project.id, `AI Scene Detect: ${asset.name}`, project);
      sendJson(req, res, 200, { scenesUs });
      return true;
    }
    if (body.task === 'beats') {
      const beatsUs = await detectBeats(asset.sourcePath, ctx.tempDir);
      asset.beatsUs = beatsUs;
      ctx.db.applyProjectSnapshot(project.id, `AI Beat Detect: ${asset.name}`, project);
      sendJson(req, res, 200, { beatsUs });
      return true;
    }
    if (body.task === 'transcribe') {
      const result = await transcribeMedia(asset, ctx.tempDir, ctx.modelsDir, body.language ?? 'vi', caps.visionBinaryPath);
      asset.transcript = result.segments;
      ctx.db.applyProjectSnapshot(project.id, `AI Transcribe: ${asset.name}`, project);
      sendJson(req, res, 200, result);
      return true;
    }
    if (body.task === 'highlights') {
      sendJson(req, res, 200, { highlights: await detectViralHighlights(asset, ctx.tempDir) });
      return true;
    }
    if (body.task === 'remove-fillers') {
      const tx = asset.transcript
        ? asset.transcript
        : (await transcribeMedia(asset, ctx.tempDir, ctx.modelsDir, body.language ?? 'vi', caps.visionBinaryPath)).segments;
      asset.transcript = tx;
      sendJson(req, res, 200, { fillers: findFillerWordSpans(tx) });
      return true;
    }
    if (body.task === 'matting') {
      if (!caps.visionBinaryPath) {
        sendJson(req, res, 503, { error: 'Apple Vision native binary not compiled' });
        return true;
      }
      const maskPath = await runAppleVisionMatting(asset, ctx.cacheDir, caps.visionBinaryPath);
      asset.mattingMaskPath = maskPath;
      ctx.registeredAssets.set(asset.id, asset);
      ctx.db.applyProjectSnapshot(project.id, `AI Person Matting: ${asset.name}`, project);
      sendJson(req, res, 200, { mattingMaskPath: maskPath });
      return true;
    }
    if (body.task === 'object-matting') {
      if (!caps.visionBinaryPath) {
        sendJson(req, res, 503, { error: 'Apple Vision native binary not compiled' });
        return true;
      }
      const maskPath = await runAppleVisionObjectMatting(asset, ctx.cacheDir, caps.visionBinaryPath, body.normX ?? 0.5, body.normY ?? 0.5);
      asset.mattingMaskPath = maskPath;
      asset.objectMaskPath = maskPath;
      ctx.registeredAssets.set(asset.id, asset);
      ctx.db.applyProjectSnapshot(project.id, `AI Object Segment: ${asset.name}`, project);
      sendJson(req, res, 200, { mattingMaskPath: maskPath });
      return true;
    }
    if (body.task === 'face-track') {
      if (!caps.visionBinaryPath) {
        sendJson(req, res, 503, { error: 'Apple Vision native binary not compiled' });
        return true;
      }
      sendJson(req, res, 200, { track: await runAppleVisionFaceTrack(asset, ctx.cacheDir, caps.visionBinaryPath) });
      return true;
    }
    if (body.task === 'active-speaker-track') {
      if (!caps.visionBinaryPath) {
        sendJson(req, res, 503, { error: 'Apple Vision native binary not compiled' });
        return true;
      }
      sendJson(req, res, 200, { track: await runAppleVisionActiveSpeakerTrack(asset, ctx.cacheDir, caps.visionBinaryPath) });
      return true;
    }
    if (body.task === 'stabilize') {
      const stabPath = await stabilizeVideoFfmpeg(asset, ctx.cacheDir);
      const stabAsset = await probeMedia(stabPath, `asset_stab_${Date.now()}`);
      stabAsset.name = `${asset.name} (Chống rung)`;
      stabAsset.thumbnailStripPath = await generateThumbnailStrip(stabAsset, ctx.cacheDir).catch(() => null);
      ctx.registeredAssets.set(stabAsset.id, stabAsset);
      asset.stabilizedPath = stabPath;
      sendJson(req, res, 200, { asset: stabAsset });
      return true;
    }
    if (body.task === 'upscale') {
      const upPath = await upscaleVideoFfmpeg(asset, ctx.cacheDir);
      const upAsset = await probeMedia(upPath, `asset_up2x_${Date.now()}`);
      upAsset.name = `${asset.name} (2× Crisp)`;
      upAsset.thumbnailStripPath = await generateThumbnailStrip(upAsset, ctx.cacheDir).catch(() => null);
      ctx.registeredAssets.set(upAsset.id, upAsset);
      asset.upscaledPath = upPath;
      sendJson(req, res, 200, { asset: upAsset });
      return true;
    }
    if (body.task === 'stem-separate') {
      const { vocalsPath, instrumentalPath } = await separateAudioStems(asset, ctx.mediaDir);
      const vocalAsset = await probeMedia(vocalsPath, `asset_voc_${Date.now()}`);
      vocalAsset.name = `${asset.name} (Vocals)`;
      vocalAsset.waveformPath = await extractWaveformPeaks(vocalAsset, ctx.cacheDir).catch(() => null);
      const instAsset = await probeMedia(instrumentalPath, `asset_inst_${Date.now()}`);
      instAsset.name = `${asset.name} (Nhạc Nền)`;
      instAsset.waveformPath = await extractWaveformPeaks(instAsset, ctx.cacheDir).catch(() => null);
      ctx.registeredAssets.set(vocalAsset.id, vocalAsset);
      ctx.registeredAssets.set(instAsset.id, instAsset);
      sendJson(req, res, 200, { vocalAsset, instrumentalAsset: instAsset });
      return true;
    }
    sendJson(req, res, 400, { error: `Unknown AI analyze task: ${body.task}` });
    return true;
  }

  // T-ChatCut
  if (pathname === '/api/chatcut/plan' && req.method === 'POST') {
    const body = await readJsonBody(req);
    const project = ctx.db.getProject(body.projectId);
    if (!project) {
      sendJson(req, res, 404, { error: 'Project not found' });
      return true;
    }
    const caps = getAiCapabilities(ctx.projectRoot, ctx.modelsDir);
    const plan = await buildChatCutPlan(project, body.prompt, ctx.tempDir, ctx.modelsDir, {
      selectedClipId: body.selectedClipId,
      visionBinPath: caps.visionBinaryPath,
      llmConfig: body.llmConfig,
    });
    sendJson(req, res, 200, { plan });
    return true;
  }
  if (pathname === '/api/chatcut/apply' && req.method === 'POST') {
    const body = await readJsonBody(req);
    const project = ctx.db.getProject(body.projectId);
    if (!project) {
      sendJson(req, res, 404, { error: 'Project not found' });
      return true;
    }
    const next = applyChatCutPlan(project, body.plan);
    const saved = ctx.db.applyProjectSnapshot(project.id, `T-ChatCut: ${body.plan.prompt.slice(0, 40)}`, next);
    sendJson(req, res, 200, { project: saved, history: ctx.db.getHistory(project.id) });
    return true;
  }

  // Retention Audit
  if (pathname === '/api/ai/retention-audit' && req.method === 'POST') {
    const body = await readJsonBody(req);
    const project = ctx.db.getProject(body.projectId);
    if (!project) {
      sendJson(req, res, 404, { error: 'Project not found' });
      return true;
    }
    const report = auditTimelineRetention(project);
    if (body.autoFix && report.recommendedPlan.ops.length > 0) {
      const fixed = applyChatCutPlan(project, report.recommendedPlan);
      const saved = ctx.db.applyProjectSnapshot(project.id, `AI Retention Auto-Fix (${report.score}→)`, fixed);
      ctx.broadcastStudioEvent('project-updated', { projectId: saved.id, label: 'AI Retention Auto-Fix', source: 'studio', project: saved });
      const afterReport = auditTimelineRetention(saved);
      sendJson(req, res, 200, { project: saved, history: ctx.db.getHistory(saved.id), report: afterReport, scoreBefore: report.score });
      return true;
    }
    sendJson(req, res, 200, { report });
    return true;
  }

  // Script-to-Video (with Neural TTS!)
  if (pathname === '/api/ai/script-to-video' && req.method === 'POST') {
    const body = await readJsonBody(req);
    const scriptText = String(body.scriptText ?? '').trim();
    if (!scriptText) {
      sendJson(req, res, 400, { error: 'scriptText is required' });
      return true;
    }
    const pid = body.projectId?.trim() || `proj_s2v_${Date.now()}`;
    let existing = ctx.db.getProject(pid);
    if (!existing) existing = ctx.db.createProject(pid, body.projectName?.trim() || 'AI Script Video');
    const brandKit = body.brandKitId ? ctx.db.getBrandKit(body.brandKitId) : null;
    const userMediaAssets: MediaAsset[] = Array.isArray(body.mediaAssetIds)
      ? (body.mediaAssetIds as string[])
          .map((id: string) => existing.assets[id] ?? ctx.registeredAssets.get(id))
          .filter((a): a is MediaAsset => Boolean(a))
      : [];
    const built = await buildScriptToVideoProject({
      projectId: existing.id,
      projectName: body.projectName?.trim() || existing.name,
      scriptText,
      aspectRatio: body.aspectRatio || '9:16',
      language: body.language || 'vi',
      voiceName: body.voiceName,
      ttsProvider: body.ttsProvider,
      ttsConfig: body.ttsConfig,
      generateVoiceover: Boolean(body.generateVoiceover),
      lutId: body.lutId,
      musicId: body.musicId,
      captionPresetId: body.captionPresetId,
      mediaAssets: userMediaAssets,
      brandKit,
      presetsAssetsDir: ctx.presetsAssetsDir,
      mediaDir: ctx.mediaDir,
      onAssetRegistered: (a) => ctx.registeredAssets.set(a.id, a),
    });
    const saved = ctx.db.applyProjectSnapshot(existing.id, `AI Script-to-Video (${built.scenes.length} cảnh)`, built.project);
    ctx.broadcastStudioEvent('project-updated', { projectId: saved.id, label: 'AI Script-to-Video', source: 'studio', project: saved });
    sendJson(req, res, 200, { project: saved, history: ctx.db.getHistory(saved.id), scenes: built.scenes, voiceoverCount: built.voiceoverCount, usedFallbackStock: built.usedFallbackStock });
    return true;
  }

  // === v9.0 Phase 2 APIs ===

  // 1. Long-to-Shorts Viral Clipper
  if (pathname === '/api/ai/viral-clipper/analyze' && req.method === 'POST') {
    const body = await readJsonBody(req);
    let sourceAsset: MediaAsset | null = null;
    if (body.projectId && body.assetId) {
      sourceAsset = ctx.db.getProject(body.projectId)?.assets[body.assetId] ?? ctx.registeredAssets.get(body.assetId) ?? null;
    } else if (typeof body.filePath === 'string' && fs.existsSync(body.filePath)) {
      sourceAsset = await probeMedia(body.filePath, `vc_src_${Date.now()}`);
      ctx.registeredAssets.set(sourceAsset.id, sourceAsset);
    }
    if (!sourceAsset) {
      sendJson(req, res, 404, { error: 'Source video asset not found' });
      return true;
    }
    const caps = getAiCapabilities(ctx.projectRoot, ctx.modelsDir);
    const result = await analyzeLongVideoForViralClips({
      asset: sourceAsset,
      tempDir: ctx.tempDir,
      modelsDir: ctx.modelsDir,
      visionBinPath: caps.visionBinaryPath,
      language: body.language ?? 'vi',
      targetCount: typeof body.targetCount === 'number' ? body.targetCount : 6,
      minDurationSec: typeof body.minDurationSec === 'number' ? body.minDurationSec : 18,
      maxDurationSec: typeof body.maxDurationSec === 'number' ? body.maxDurationSec : 60,
      llmConfig: (body.llmConfig as ChatCutLlmConfig | undefined) ?? null,
    });
    sendJson(req, res, 200, { assetId: sourceAsset.id, ...result });
    return true;
  }

  if (pathname === '/api/ai/viral-clipper/generate' && req.method === 'POST') {
    const body = await readJsonBody(req);
    let sourceAsset: MediaAsset | null = null;
    if (body.projectId && body.assetId) {
      sourceAsset = ctx.db.getProject(body.projectId)?.assets[body.assetId] ?? ctx.registeredAssets.get(body.assetId) ?? null;
    } else if (typeof body.filePath === 'string' && fs.existsSync(body.filePath)) {
      sourceAsset = await probeMedia(body.filePath, `vc_src_${Date.now()}`);
      ctx.registeredAssets.set(sourceAsset.id, sourceAsset);
    }
    if (!sourceAsset) {
      sendJson(req, res, 404, { error: 'Source video asset not found' });
      return true;
    }
    const caps = getAiCapabilities(ctx.projectRoot, ctx.modelsDir);
    const brandKit = body.brandKitId ? ctx.db.getBrandKit(body.brandKitId) : null;
    const result = await generateViralShortsBatch({
      asset: sourceAsset,
      tempDir: ctx.tempDir,
      modelsDir: ctx.modelsDir,
      visionBinPath: caps.visionBinaryPath,
      language: body.language ?? 'vi',
      targetCount: typeof body.targetCount === 'number' ? body.targetCount : 6,
      minDurationSec: typeof body.minDurationSec === 'number' ? body.minDurationSec : 18,
      maxDurationSec: typeof body.maxDurationSec === 'number' ? body.maxDurationSec : 60,
      llmConfig: (body.llmConfig as ChatCutLlmConfig | undefined) ?? null,
      db: ctx.db,
      dataDir: ctx.dataDir,
      cacheDir: ctx.cacheDir,
      exportsDir: ctx.exportsDir,
      lutsDir: ctx.lutsDir,
      presetsAssetsDir: ctx.presetsAssetsDir,
      candidates: Array.isArray(body.candidates) ? (body.candidates as ViralClipCandidate[]) : undefined,
      selectedCandidateIds: Array.isArray(body.selectedCandidateIds) ? body.selectedCandidateIds : undefined,
      captionPresetId: body.captionPresetId ?? 'krk_hormozi',
      addBroll: body.addBroll !== false,
      musicId: body.musicId ?? null,
      brandKit,
      activeSpeakerTracking: body.activeSpeakerTracking !== false,
      autoExport: Boolean(body.autoExport),
      exportCodec: body.exportCodec ?? 'h264',
      onProjectCreated: (p) => ctx.broadcastStudioEvent('project-updated', { projectId: p.id, label: `Viral Short: ${p.name}`, source: 'studio', project: p }),
      onAssetRegistered: (a) => ctx.registeredAssets.set(a.id, a),
      renderProjectHeadless: (p, opts) => ctx.renderProjectHeadless(p, opts),
    });
    sendJson(req, res, 200, result);
    return true;
  }

  // 2. Batch Factory (CSV/JSON)
  if (pathname === '/api/ai/batch-factory/parse-csv' && req.method === 'POST') {
    const body = await readJsonBody(req);
    const items = parseBatchCsvToItems(String(body.csvText ?? ''));
    sendJson(req, res, 200, { items, count: items.length });
    return true;
  }

  if (pathname === '/api/ai/batch-factory' && req.method === 'POST') {
    const body = await readJsonBody(req);
    const report = await runBatchVideoFactory({
      db: ctx.db,
      csvText: typeof body.csvText === 'string' ? body.csvText : undefined,
      items: Array.isArray(body.items) ? (body.items as BatchFactoryItemSpec[]) : undefined,
      defaults: body.defaults ?? {},
      mediaDir: ctx.mediaDir,
      exportsDir: ctx.exportsDir,
      lutsDir: ctx.lutsDir,
      modelsDir: ctx.modelsDir,
      tempDir: ctx.tempDir,
      presetsAssetsDir: ctx.presetsAssetsDir,
      onProjectCreated: (p) => ctx.broadcastStudioEvent('project-updated', { projectId: p.id, label: `Batch Factory: ${p.name}`, source: 'studio', project: p }),
      onAssetRegistered: (a) => ctx.registeredAssets.set(a.id, a),
      renderProjectHeadless: (p, opts) => ctx.renderProjectHeadless(p, opts),
    });
    sendJson(req, res, 200, report);
    return true;
  }

  // 3. Generative B-Roll & AI Media Bridge (ComfyUI + Veo + Kling + Runway + Flux)
  if (pathname === '/api/ai/media-bridge/providers' && req.method === 'GET') {
    const providers = await probeAiMediaProviders();
    sendJson(req, res, 200, { providers });
    return true;
  }

  if (pathname === '/api/ai/media-bridge/generate' && req.method === 'POST') {
    const body = await readJsonBody(req);
    const project = body.projectId ? ctx.db.getProject(body.projectId) : null;
    const result = await generateAiBrollMedia({
      request: {
        provider: (body.provider as AiMediaProvider) ?? 'local-procedural',
        mediaType: body.mediaType === 'image' ? 'image' : 'video',
        prompt: String(body.prompt ?? ''),
        negativePrompt: body.negativePrompt,
        aspectRatio: (body.aspectRatio as Exclude<AspectRatioPreset, 'custom'> | undefined) ?? (project?.settings.aspectRatio !== 'custom' ? project?.settings.aspectRatio : '9:16'),
        durationSec: typeof body.durationSec === 'number' ? body.durationSec : 4,
        apiKey: body.apiKey,
        endpoint: body.endpoint,
        model: body.model,
        comfyWorkflowJson: body.comfyWorkflowJson,
      },
      mediaDir: ctx.mediaDir,
      cacheDir: ctx.cacheDir,
      project,
      insertToTimeline: body.insertToTimeline !== false,
      startUs: typeof body.startUs === 'number' ? body.startUs : Math.round(Number(body.startSec ?? 0) * US_PER_SEC),
      snapToBeat: body.snapToBeat !== false,
      onAssetRegistered: (a) => ctx.registeredAssets.set(a.id, a),
    });
    let savedProject = null;
    if (project && result.insertedClipId) {
      savedProject = ctx.db.applyProjectSnapshot(project.id, `AI B-Roll (${result.providerUsed})`, project);
      ctx.broadcastStudioEvent('project-updated', { projectId: savedProject.id, label: `AI B-Roll (${result.providerUsed})`, source: 'studio', project: savedProject });
    }
    sendJson(req, res, 200, {
      ...result,
      ...(savedProject ? { project: savedProject, history: ctx.db.getHistory(savedProject.id) } : {}),
    });
    return true;
  }

  // 4. Mũi 1 — Transcript-Driven Video Editing (Descript-style)
  if (pathname === '/api/ai/transcript-build' && req.method === 'POST') {
    const body = await readJsonBody(req);
    const project = ctx.db.getProject(body.projectId);
    if (!project) {
      sendJson(req, res, 404, { error: 'Project not found' });
      return true;
    }
    const caps = getAiCapabilities(ctx.projectRoot, ctx.modelsDir);
    const doc = await buildProjectTranscript(project, ctx.tempDir, ctx.modelsDir, caps.visionBinaryPath, {
      language: typeof body.language === 'string' ? body.language : 'vi',
      minSilenceSec: typeof body.minSilenceSec === 'number' ? body.minSilenceSec : 0.35,
      autoTranscribe: body.autoTranscribe !== false,
    });
    sendJson(req, res, 200, { ok: true, transcript: doc });
    return true;
  }

  if (pathname === '/api/ai/transcript-apply' && req.method === 'POST') {
    const body = await readJsonBody(req);
    const project = ctx.db.getProject(body.projectId);
    if (!project) {
      sendJson(req, res, 404, { error: 'Project not found' });
      return true;
    }
    const caps = getAiCapabilities(ctx.projectRoot, ctx.modelsDir);
    const doc =
      body.transcript && Array.isArray(body.transcript.words)
        ? body.transcript
        : await buildProjectTranscript(project, ctx.tempDir, ctx.modelsDir, caps.visionBinaryPath, {
            language: typeof body.language === 'string' ? body.language : 'vi',
            minSilenceSec: typeof body.minSilenceSec === 'number' ? body.minSilenceSec : 0.35,
            autoTranscribe: false,
          });
    const edited = applyTranscriptEdits(project, doc, {
      deleteWordIds: Array.isArray(body.deleteWordIds) ? body.deleteWordIds : undefined,
      customRanges: Array.isArray(body.customRanges) ? body.customRanges : undefined,
      removeFillers: Boolean(body.removeFillers),
      removeSilences: Boolean(body.removeSilences),
      crossfadeMs: typeof body.crossfadeMs === 'number' ? body.crossfadeMs : 15,
    });
    const saved = ctx.db.applyProjectSnapshot(project.id, `Transcript Edit (-${edited.savedDurationSec}s)`, edited.project);
    ctx.broadcastStudioEvent('project-updated', { projectId: saved.id, label: 'Transcript Edit', source: 'studio', project: saved });
    sendJson(req, res, 200, {
      ok: true,
      cutCount: edited.cutCount,
      savedDurationSec: edited.savedDurationSec,
      crossfadeMs: edited.crossfadeMs,
      removedSpans: edited.removedSpans,
      project: saved,
      history: ctx.db.getHistory(saved.id),
    });
    return true;
  }

  // 5. Mũi 2 — Apple Vision Motion Tracker (VNTrackObjectRequest)
  if (pathname === '/api/ai/motion-track' && req.method === 'POST') {
    const body = await readJsonBody(req);
    const project = ctx.db.getProject(body.projectId);
    if (!project) {
      sendJson(req, res, 404, { error: 'Project not found' });
      return true;
    }
    const srcClip = project.clips[body.sourceClipId];
    const targetClip = project.clips[body.targetClipId];
    if (!srcClip || !srcClip.assetId || !targetClip) {
      sendJson(req, res, 404, { error: 'Valid sourceClipId (video) and targetClipId are required' });
      return true;
    }
    const asset = project.assets[srcClip.assetId];
    if (!asset || asset.kind !== 'video') {
      sendJson(req, res, 400, { error: 'Source clip asset must be a video' });
      return true;
    }
    const caps = getAiCapabilities(ctx.projectRoot, ctx.modelsDir);
    if (!caps.visionBinaryPath) {
      sendJson(req, res, 503, { error: 'Apple Vision native binary not compiled' });
      return true;
    }
    const track = await runAppleVisionObjectTrack(
      asset,
      ctx.cacheDir,
      caps.visionBinaryPath,
      { x: body.x, y: body.y, width: body.width ?? 0, height: body.height ?? 0 },
      {
        startSec: srcClip.sourceStartUs / US_PER_SEC,
        endSec: (srcClip.sourceStartUs + srcClip.sourceDurationUs) / US_PER_SEC,
        fps: typeof body.fps === 'number' ? body.fps : 15,
      }
    );
    const applied = applyMotionTrackToClip(project, srcClip.id, targetClip.id, track.points, {
      offsetX: typeof body.offsetX === 'number' ? body.offsetX : 0,
      offsetY: typeof body.offsetY === 'number' ? body.offsetY : 0,
      followScale: Boolean(body.followScale),
    });
    const saved = ctx.db.applyProjectSnapshot(project.id, `Vision Motion Track (${applied.keyframeCount} kfs)`, applied.project);
    ctx.broadcastStudioEvent('project-updated', { projectId: saved.id, label: 'Vision Motion Track', source: 'studio', project: saved });
    sendJson(req, res, 200, {
      ok: true,
      autoFaceLocked: track.autoFaceLocked,
      trackedPoints: track.points.length,
      keyframesWritten: applied.keyframeCount,
      project: saved,
      history: ctx.db.getHistory(saved.id),
    });
    return true;
  }

  // 6. Mũi 2 — Studio Voice Isolation + Auto-Ducking + True-Peak Loudnorm
  if (pathname === '/api/ai/enhance-audio-pro' && req.method === 'POST') {
    const body = await readJsonBody(req);
    const project = ctx.db.getProject(body.projectId);
    if (!project) {
      sendJson(req, res, 404, { error: 'Project not found' });
      return true;
    }
    const enhanced = await applyProAudioEnhancement(project, {
      voiceIsolation: body.voiceIsolation !== false,
      voiceIsolationStrength: typeof body.voiceIsolationStrength === 'number' ? body.voiceIsolationStrength : 0.85,
      autoDucking: body.autoDucking !== false,
      duckAmountDb: typeof body.duckAmountDb === 'number' ? body.duckAmountDb : -12,
      loudnessTargetLufs: typeof body.loudnessTargetLufs === 'number' ? body.loudnessTargetLufs : -14,
      clipIds: Array.isArray(body.clipIds) ? body.clipIds : undefined,
    });
    const saved = ctx.db.applyProjectSnapshot(project.id, 'Studio Audio Pro (Voice Isolation + Ducking)', enhanced.project);
    ctx.broadcastStudioEvent('project-updated', { projectId: saved.id, label: 'Studio Audio Pro', source: 'studio', project: saved });
    sendJson(req, res, 200, {
      ok: true,
      voiceClipsEnhanced: enhanced.voiceClipsEnhanced,
      musicClipsDucked: enhanced.musicClipsDucked,
      speechIntervalsCount: enhanced.speechIntervalsCount,
      loudnessTargetLufs: enhanced.loudnessTargetLufs,
      project: saved,
      history: ctx.db.getHistory(saved.id),
    });
    return true;
  }

  // 7. Mũi 4 — Parametric Smart Template (Face-Safe + BPM Sync)
  if (pathname === '/api/ai/smart-template' && req.method === 'POST') {
    const body = await readJsonBody(req);
    const project = ctx.db.getProject(body.projectId);
    if (!project) {
      sendJson(req, res, 404, { error: 'Project not found' });
      return true;
    }
    const caps = getAiCapabilities(ctx.projectRoot, ctx.modelsDir);
    const smart = await applyParametricSmartTemplate(project, {
      recipe: (body.recipe as SmartTemplateRecipeId) ?? 'tiktok-viral',
      filePaths: Array.isArray(body.filePaths) ? body.filePaths : undefined,
      assetIds: Array.isArray(body.assetIds) ? body.assetIds : undefined,
      title: typeof body.title === 'string' ? body.title : undefined,
      hookText: typeof body.hookText === 'string' ? body.hookText : undefined,
      aspectRatio: body.aspectRatio as AspectRatioPreset | undefined,
      targetDurationSec: typeof body.targetDurationSec === 'number' ? body.targetDurationSec : undefined,
      musicPresetId: typeof body.musicPresetId === 'string' ? body.musicPresetId : undefined,
      enableVoiceIsolation: body.enableVoiceIsolation !== false,
      cacheDir: ctx.cacheDir,
      presetsAssetsDir: ctx.presetsAssetsDir,
      visionBinPath: caps.visionBinaryPath,
    });
    const saved = ctx.db.applyProjectSnapshot(project.id, `Smart Template (${smart.recipe})`, smart.project);
    ctx.broadcastStudioEvent('project-updated', { projectId: saved.id, label: `Smart Template (${smart.recipe})`, source: 'studio', project: saved });
    sendJson(req, res, 200, {
      ok: true,
      recipe: smart.recipe,
      clipsCreated: smart.clipsCreated,
      bpmUsed: smart.bpmUsed,
      faceSafeCaptionY: smart.faceSafeCaptionY,
      faceDetectionsUsed: smart.faceDetectionsUsed,
      lutApplied: smart.lutApplied,
      musicApplied: smart.musicApplied,
      project: saved,
      history: ctx.db.getHistory(saved.id),
    });
    return true;
  }

  // 8. Mũi 4 — A/B/C Viral Hook Variants Generator
  if (pathname === '/api/ai/ab-hooks' && req.method === 'POST') {
    const body = await readJsonBody(req);
    const project = ctx.db.getProject(body.projectId);
    if (!project) {
      sendJson(req, res, 404, { error: 'Project not found' });
      return true;
    }
    const caps = getAiCapabilities(ctx.projectRoot, ctx.modelsDir);
    const result = await generateAbHookVariants(ctx.db, project, {
      topic: typeof body.topic === 'string' ? body.topic : undefined,
      hookA: typeof body.hookA === 'string' ? body.hookA : undefined,
      hookB: typeof body.hookB === 'string' ? body.hookB : undefined,
      hookC: typeof body.hookC === 'string' ? body.hookC : undefined,
      renderVariants: Boolean(body.renderVariants),
      exportsDir: ctx.exportsDir,
      tempDir: ctx.tempDir,
      lutsDir: ctx.lutsDir,
      presetsAssetsDir: ctx.presetsAssetsDir,
      modelsDir: ctx.modelsDir,
      visionBinaryPath: caps.visionBinaryPath,
    });
    sendJson(req, res, 200, { ok: true, ...result });
    return true;
  }

  // 9. Mũi 4 — Autonomous Watch-Folder Pipeline
  if (pathname === '/api/ai/watch-folder' && req.method === 'GET') {
    sendJson(req, res, 200, { ok: true, ...ctx.watchFolders.getStatus() });
    return true;
  }
  if (pathname === '/api/ai/watch-folder' && req.method === 'POST') {
    const body = await readJsonBody(req);
    const action = String(body.action ?? 'status');
    if (action === 'add') {
      if (!body.folderPath?.trim()) {
        sendJson(req, res, 400, { error: 'folderPath is required' });
        return true;
      }
      const rule = ctx.watchFolders.addRule({
        name: body.name,
        folderPath: body.folderPath.trim(),
        recipe: (body.recipe as SmartTemplateRecipeId) ?? 'tiktok-viral',
        aspectRatio: (body.aspectRatio as AspectRatioPreset) ?? '9:16',
        enableVoiceIsolation: body.enableVoiceIsolation !== false,
        generateAbHooks: Boolean(body.generateAbHooks),
        autoRender: Boolean(body.autoRender),
      });
      sendJson(req, res, 200, { ok: true, rule, ...ctx.watchFolders.getStatus() });
      return true;
    }
    if (action === 'remove') {
      const removed = ctx.watchFolders.removeRule(String(body.ruleId ?? ''));
      sendJson(req, res, 200, { ok: true, removed, ...ctx.watchFolders.getStatus() });
      return true;
    }
    if (action === 'start' || action === 'stop') {
      const rule = ctx.watchFolders.toggleRule(String(body.ruleId ?? ''), action === 'start');
      sendJson(req, res, 200, { ok: true, rule, ...ctx.watchFolders.getStatus() });
      return true;
    }
    if (action === 'process_now') {
      const records = await ctx.watchFolders.processNow(typeof body.ruleId === 'string' ? body.ruleId : undefined);
      sendJson(req, res, 200, { ok: true, processedCount: records.length, records, ...ctx.watchFolders.getStatus() });
      return true;
    }
    sendJson(req, res, 200, { ok: true, ...ctx.watchFolders.getStatus() });
    return true;
  }

  return false;
}
