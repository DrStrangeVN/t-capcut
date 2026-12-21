// language: TypeScript, file: packages/engine/src/routes/routes-v11.ts, runtime: Node.js 22+, target: T-CapCut Engine v11
import { execFile } from 'node:child_process';
import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import { promisify } from 'node:util';
import {
  BUILTIN_MOTION_RECIPES,
  US_PER_SEC,
  createDefaultAudioState,
  createDefaultChromaKey,
  createDefaultColorGrade,
  createDefaultMask,
  createDefaultRetouch,
  createDefaultSpeed,
  createDefaultSubjectStroke,
  createDefaultTextStyle,
  createDefaultTransform,
  type BezierMaskKeyframe,
  type BezierMaskPoint,
  type MediaAsset,
  type MotionRecipe,
  type Project,
} from '@t-capcut/schema';
import {
  generateMultiSpeakerDialogue,
  runAutoFilmDubPipeline,
  runInteractiveObjectSegment,
  runOpticalFlowSlowMo,
  runVisionOcrSubtitles,
  runVisionRetouchAnalysis,
  separateStemsNode,
  synthesizeOfflineSpeechWav,
} from '../auto-film.js';
import {
  applyRandomZoomToClips,
  createCompoundClip,
  createFreezeFrameClip,
  expandCompoundClip,
  pasteClipAttributes,
  restoreAutoEditCuts,
  type PasteAttributeKey,
} from '../edit-ops-v11.js';
import { probeMedia } from '../media.js';
import {
  applyTextOverridesToRecipe,
  createMotionClipInProject,
  encodeRgbaToPng,
  getMotionGuide,
  renderMotionContactSheetPng,
} from '../motion-dsl.js';
import {
  MUSIC_STYLES,
  SFX_CATALOG,
  composeAlgorithmicMusicWav,
  downloadOnnxModelNode,
  generateProceduralSfxWav,
  insertGeneratedAudioIntoProject,
  listOnnxModelsStatus,
} from '../v11-synth-wireless.js';
import { readJsonBody, sendJson, type ServerRouteContext } from './http-utils.js';

const execFileAsync = promisify(execFile);

async function registerLocalFile(
  ctx: ServerRouteContext,
  filePath: string,
  prefix: string,
  displayName?: string
): Promise<MediaAsset> {
  const id = `${prefix}_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`;
  const asset = await probeMedia(filePath, id);
  if (displayName) asset.name = displayName;
  ctx.registeredAssets.set(asset.id, asset);
  return asset;
}

function commitAndBroadcast(
  ctx: ServerRouteContext,
  projectId: string,
  label: string,
  nextProject: Project
): Project {
  const saved = ctx.db.applyProjectSnapshot(projectId, label, nextProject);
  Object.values(saved.assets).forEach((a) => ctx.registeredAssets.set(a.id, a));
  ctx.broadcastStudioEvent('project-updated', {
    projectId: saved.id,
    project: saved,
    history: ctx.db.getHistory(saved.id),
    label,
    source: 'studio',
    timestamp: Date.now(),
  });
  return saved;
}

export async function handleV11Routes(
  ctx: ServerRouteContext,
  req: http.IncomingMessage,
  res: http.ServerResponse,
  pathname: string
): Promise<boolean> {
  // 1. Procedural DSP SFX & Algorithmic Music Synth (parity with Rust /api/synth/*)
  if (pathname === '/api/synth/catalog' && req.method === 'GET') {
    sendJson(req, res, 200, {
      ok: true,
      sfxCount: SFX_CATALOG.length,
      musicCount: MUSIC_STYLES.length,
      sfx: SFX_CATALOG,
      musicStyles: MUSIC_STYLES,
      music: MUSIC_STYLES,
    });
    return true;
  }

  if (pathname === '/api/synth/sfx' && req.method === 'POST') {
    const body = await readJsonBody(req);
    const outDir = path.join(ctx.dataDir, 'generated-audio', 'sfx');
    const pitchSemis =
      typeof body.pitchSemitones === 'number'
        ? body.pitchSemitones
        : typeof body.pitch === 'number' && body.pitch > 0
          ? Math.round(Math.log2(body.pitch) * 12)
          : undefined;
    const synth = generateProceduralSfxWav(outDir, {
      kind: String(body.kind ?? body.presetId ?? 'whoosh'),
      durationSec: typeof body.durationSec === 'number' ? body.durationSec : undefined,
      seed: typeof body.seed === 'number' ? body.seed : undefined,
      pitchSemitones: pitchSemis,
      intensity: typeof body.intensity === 'number' ? body.intensity : undefined,
    });
    const asset = await registerLocalFile(ctx, synth.filePath, 'sfx', `SFX · ${synth.kind}`);
    let project: Project | undefined;
    let clipId: string | undefined;
    if (typeof body.projectId === 'string' && body.projectId) {
      const cur = ctx.db.getProject(body.projectId);
      if (cur) {
        const atSec =
          typeof body.insertAtSec === 'number'
            ? body.insertAtSec
            : typeof body.startSec === 'number'
              ? body.startSec
              : typeof body.timelineStartUs === 'number'
                ? body.timelineStartUs / US_PER_SEC
                : 0;
        const ins = insertGeneratedAudioIntoProject(cur, asset, atSec, 'SFX');
        project = commitAndBroadcast(ctx, cur.id, `Synth SFX (${synth.kind})`, ins.project);
        clipId = ins.clipId;
      }
    }
    sendJson(req, res, 200, { ok: true, ...synth, assetId: asset.id, asset, clipId, project, history: project ? ctx.db.getHistory(project.id) : undefined });
    return true;
  }

  if (pathname === '/api/synth/music' && req.method === 'POST') {
    const body = await readJsonBody(req);
    const outDir = path.join(ctx.dataDir, 'generated-audio', 'music');
    const music = composeAlgorithmicMusicWav(outDir, {
      style: String(body.style ?? 'lofi'),
      durationSec: typeof body.durationSec === 'number' ? body.durationSec : undefined,
      bpm: typeof body.bpm === 'number' ? body.bpm : undefined,
      seed: typeof body.seed === 'number' ? body.seed : undefined,
      keyRootMidi: typeof body.keyRootMidi === 'number' ? body.keyRootMidi : undefined,
    });
    const asset = await registerLocalFile(ctx, music.filePath, 'bgm', `BGM · ${music.style} (${Math.round(music.bpm)} BPM)`);
    let project: Project | undefined;
    let clipId: string | undefined;
    if (typeof body.projectId === 'string' && body.projectId) {
      const cur = ctx.db.getProject(body.projectId);
      if (cur) {
        const atSec =
          typeof body.insertAtSec === 'number'
            ? body.insertAtSec
            : typeof body.startSec === 'number'
              ? body.startSec
              : typeof body.timelineStartUs === 'number'
                ? body.timelineStartUs / US_PER_SEC
                : 0;
        const ins = insertGeneratedAudioIntoProject(cur, asset, atSec, 'BGM');
        project = commitAndBroadcast(ctx, cur.id, `Compose BGM (${music.style})`, ins.project);
        clipId = ins.clipId;
      }
    }
    sendJson(req, res, 200, { ok: true, ...music, assetId: asset.id, asset, clipId, project, history: project ? ctx.db.getHistory(project.id) : undefined });
    return true;
  }

  // 2. Wireless Phone Import QR Sessions (parity with Rust /api/wireless/*)
  if (pathname === '/api/wireless/session' && req.method === 'POST') {
    const body = await readJsonBody(req);
    const projectId = String(body.projectId ?? ctx.db.listProjects()[0]?.id ?? '');
    if (!projectId || !ctx.db.getProject(projectId)) {
      sendJson(req, res, 404, { error: 'Project not found' });
      return true;
    }
    const session = await ctx.wireless.createSession(projectId, typeof body.ttlMinutes === 'number' ? body.ttlMinutes : 30);
    sendJson(req, res, 200, session);
    return true;
  }

  const wirelessPollMatch = pathname.match(/^\/api\/wireless\/session\/([^/]+)$/);
  if (wirelessPollMatch && req.method === 'GET') {
    const session = ctx.wireless.getValidSession(decodeURIComponent(wirelessPollMatch[1]!));
    if (!session) {
      sendJson(req, res, 404, { error: 'Wireless session not found or expired' });
      return true;
    }
    sendJson(req, res, 200, { ok: true, ...session });
    return true;
  }
  if (wirelessPollMatch && req.method === 'DELETE') {
    const closed = ctx.wireless.closeSession(decodeURIComponent(wirelessPollMatch[1]!));
    sendJson(req, res, 200, { ok: true, closed });
    return true;
  }

  // 3. Offline Procedural Motion Graphics DSL
  if (pathname === '/api/v11/motion/guide' && req.method === 'GET') {
    sendJson(req, res, 200, { ok: true, ...getMotionGuide() });
    return true;
  }

  if (pathname === '/api/v11/motion/generate' && req.method === 'POST') {
    const body = await readJsonBody(req);
    const project = ctx.db.getProject(String(body.projectId ?? ''));
    if (!project) {
      sendJson(req, res, 404, { error: 'Project not found' });
      return true;
    }
    const motionDir = path.join(ctx.dataDir, 'motion-recipes');
    const startSec =
      typeof body.startSec === 'number'
        ? body.startSec
        : typeof body.timelineStartUs === 'number'
          ? body.timelineStartUs / US_PER_SEC
          : 0;
    const created = createMotionClipInProject(project, motionDir, {
      builtinId: typeof body.builtinId === 'string' ? body.builtinId : typeof body.presetId === 'string' ? body.presetId : undefined,
      recipe: body.recipe,
      textOverrides: body.textOverrides as Record<string, unknown> | undefined,
      startSec,
      durationSec: typeof body.durationSec === 'number' ? body.durationSec : undefined,
    });
    const saved = commitAndBroadcast(ctx, project.id, `Motion Graphic: ${created.recipe.name}`, created.project);
    sendJson(req, res, 200, {
      ok: true,
      clipId: created.clip.id,
      clip: created.clip,
      recipe: created.recipe,
      scene: created.recipe,
      recipePath: created.recipePath,
      project: saved,
      history: ctx.db.getHistory(saved.id),
    });
    return true;
  }

  if (pathname === '/api/v11/motion/contact-sheet' && req.method === 'POST') {
    const body = await readJsonBody(req);
    let recipe: MotionRecipe | undefined;
    const rawPresetKey = typeof body.builtinId === 'string' ? body.builtinId : typeof body.presetId === 'string' ? body.presetId : undefined;
    const presetKey = rawPresetKey ? (BUILTIN_MOTION_RECIPES[rawPresetKey] ? rawPresetKey : rawPresetKey.replace(/-/g, '_')) : undefined;
    if (body.recipe && typeof body.recipe === 'object') {
      recipe = body.recipe as MotionRecipe;
    } else if (presetKey && BUILTIN_MOTION_RECIPES[presetKey]) {
      recipe = BUILTIN_MOTION_RECIPES[presetKey];
    } else if (body.projectId && body.clipId) {
      const p = ctx.db.getProject(String(body.projectId));
      const c = p?.clips[String(body.clipId)];
      if (c?.kind === 'motion' && c.motion?.recipe) recipe = c.motion.recipe as MotionRecipe;
    }
    if (!recipe) {
      sendJson(req, res, 400, { error: 'Provide recipe, builtinId/presetId, or projectId + clipId' });
      return true;
    }
    if (body.textOverrides && typeof body.textOverrides === 'object') {
      recipe = applyTextOverridesToRecipe(recipe, body.textOverrides as Record<string, unknown>);
    }
    const sheet = renderMotionContactSheetPng(recipe, {
      frames: typeof body.frames === 'number' ? body.frames : 6,
      cellWidth: typeof body.cellWidth === 'number' ? body.cellWidth : typeof body.tileWidth === 'number' ? body.tileWidth : 320,
    });
    sendJson(req, res, 200, {
      ok: true,
      width: sheet.width,
      height: sheet.height,
      frames: sheet.timestamps.length,
      timestamps: sheet.timestamps,
      sceneDurationSec: sheet.sceneDurationSec,
      pngDataUrl: `data:image/png;base64,${sheet.png.toString('base64')}`,
    });
    return true;
  }

  // 4. Local ONNX Model Manager + Audio Stems + Local TTS + Dialogue + Auto-Film Dub + OCR + Object Cutout + Retouch + Optical Flow
  if (pathname === '/api/ai/models' && req.method === 'GET') {
    sendJson(req, res, 200, { ok: true, ...listOnnxModelsStatus(ctx.dataDir) });
    return true;
  }

  if (pathname === '/api/ai/models/download' && req.method === 'POST') {
    const body = await readJsonBody(req);
    const result = await downloadOnnxModelNode(ctx.dataDir, String(body.modelId ?? ''));
    sendJson(req, res, 200, { ok: true, ...result, catalog: listOnnxModelsStatus(ctx.dataDir) });
    return true;
  }

  if (pathname === '/api/ai/stems' && req.method === 'POST') {
    const body = await readJsonBody(req);
    const project = body.projectId ? ctx.db.getProject(String(body.projectId)) : null;
    let sourcePath = typeof body.filePath === 'string' ? body.filePath : '';
    const clip = project && body.clipId ? project.clips[String(body.clipId)] : undefined;
    if (!sourcePath && project && clip?.assetId) {
      sourcePath = project.assets[clip.assetId]?.sourcePath ?? '';
    }
    if (!sourcePath) {
      sendJson(req, res, 400, { error: 'Provide filePath or projectId + clipId' });
      return true;
    }
    const stems = await separateStemsNode(sourcePath, path.join(ctx.dataDir, 'stems'));
    let savedProject: Project | undefined;
    let vocalsClipId: string | undefined;
    let bgmClipId: string | undefined;
    if (project && body.insertIntoProject !== false && body.insertToTimeline !== false) {
      const vAsset = await registerLocalFile(ctx, stems.vocalsPath, 'vocals', `Vocals · ${clip?.name ?? path.basename(sourcePath)}`);
      const iAsset = await registerLocalFile(ctx, stems.instrumentalPath, 'inst', `BGM · ${clip?.name ?? path.basename(sourcePath)}`);
      const startSec = (clip?.timelineStartUs ?? 0) / US_PER_SEC;
      let next = structuredClone(project);
      if (clip && next.clips[clip.id]) {
        next.clips[clip.id]!.audio.muted = true;
        if (clip.assetId && next.assets[clip.assetId]) {
          next.assets[clip.assetId]!.vocalsStemPath = stems.vocalsPath;
          next.assets[clip.assetId]!.instrumentalStemPath = stems.instrumentalPath;
        }
      }
      const r1 = insertGeneratedAudioIntoProject(next, vAsset, startSec, 'Vocals');
      vocalsClipId = r1.clipId;
      const r2 = insertGeneratedAudioIntoProject(r1.project, iAsset, startSec, 'BGM');
      bgmClipId = r2.clipId;
      savedProject = commitAndBroadcast(ctx, project.id, 'Separate Vocal & BGM Stems', r2.project);
    }
    sendJson(req, res, 200, {
      ok: true,
      ...stems,
      vocalsClipId,
      bgmClipId,
      project: savedProject,
      history: savedProject ? ctx.db.getHistory(savedProject.id) : undefined,
    });
    return true;
  }

  if (pathname === '/api/ai/local-tts' && req.method === 'POST') {
    const body = await readJsonBody(req);
    const outPath = path.join(ctx.dataDir, 'generated-audio', 'tts', `tts_${Date.now()}.wav`);
    const rateWpm =
      typeof body.rateWpm === 'number'
        ? body.rateWpm
        : typeof body.rate === 'number'
          ? Math.round(body.rate * 185)
          : 185;
    const synth = await synthesizeOfflineSpeechWav(String(body.text ?? ''), outPath, {
      voice: typeof body.voice === 'string' ? body.voice : 'Linh',
      rateWpm,
      pitchSemitones: typeof body.pitchSemitones === 'number' ? body.pitchSemitones : 0,
    });
    const asset = await registerLocalFile(ctx, synth.filePath, 'tts', `TTS · ${String(body.text ?? '').slice(0, 28)}`);
    let project: Project | undefined;
    let clipId: string | undefined;
    if (body.projectId && body.insertIntoProject !== false) {
      const cur = ctx.db.getProject(String(body.projectId));
      if (cur) {
        const atSec =
          typeof body.startSec === 'number'
            ? body.startSec
            : typeof body.timelineStartUs === 'number'
              ? body.timelineStartUs / US_PER_SEC
              : 0;
        const ins = insertGeneratedAudioIntoProject(cur, asset, atSec, 'TTS');
        project = commitAndBroadcast(ctx, cur.id, 'Offline Local TTS', ins.project);
        clipId = ins.clipId;
      }
    }
    sendJson(req, res, 200, { ok: true, engine: 'macos-say-offline', ...synth, audioPath: synth.filePath, asset, clipId, project, history: project ? ctx.db.getHistory(project.id) : undefined });
    return true;
  }

  if (pathname === '/api/ai/dialogue-tts' && req.method === 'POST') {
    const body = await readJsonBody(req);
    const project = ctx.db.getProject(String(body.projectId ?? ''));
    if (!project) {
      sendJson(req, res, 404, { error: 'Project not found' });
      return true;
    }
    const scriptText =
      typeof body.script === 'string' && body.script.trim().length > 0
        ? body.script
        : Array.isArray(body.lines)
          ? (body.lines as Array<{ speaker?: string; text?: string }>)
              .map((l) => `${l.speaker || 'Speaker'}: ${l.text || ''}`)
              .join('\n')
          : '';
    const resDlg = await generateMultiSpeakerDialogue(
      project,
      scriptText,
      path.join(ctx.dataDir, 'generated-audio', 'dialogue'),
      (fp, pref, name) => registerLocalFile(ctx, fp, pref, name),
      {
        speakerVoices: body.speakerVoices,
        startSec:
          typeof body.startSec === 'number'
            ? body.startSec
            : typeof body.timelineStartUs === 'number'
              ? body.timelineStartUs / US_PER_SEC
              : 0,
        gapSec: typeof body.gapSec === 'number' ? body.gapSec : 0.25,
        addCaptions: body.addCaptions !== false && body.insertCaptions !== false,
      }
    );
    const saved = commitAndBroadcast(ctx, project.id, `Multi-Speaker Dialogue (${resDlg.turnCount} turns)`, resDlg.project);
    sendJson(req, res, 200, {
      ok: true,
      turnCount: resDlg.turnCount,
      lineCount: resDlg.turnCount,
      totalDurationSec: resDlg.totalDurationSec,
      clipIds: resDlg.clipIds,
      captionClipIds: resDlg.clipIds.filter((id) => id.startsWith('dlg_t_')),
      project: saved,
      history: ctx.db.getHistory(saved.id),
    });
    return true;
  }

  if (pathname === '/api/ai/auto-film-dub' && req.method === 'POST') {
    const body = await readJsonBody(req);
    const project = ctx.db.getProject(String(body.projectId ?? ''));
    if (!project) {
      sendJson(req, res, 404, { error: 'Project not found' });
      return true;
    }
    let scriptLines = Array.isArray(body.scriptLines) ? body.scriptLines : undefined;
    if (!scriptLines && typeof body.script === 'string' && body.script.trim().length > 0) {
      const parsedLines = body.script
        .split(/\r?\n/)
        .map((l: string) => l.trim())
        .filter(Boolean);
      scriptLines = parsedLines.map((text: string, idx: number) => ({
        startSec: idx * 3,
        endSec: (idx + 1) * 3,
        text,
      }));
    }
    const rawSourceMode = typeof body.sourceMode === 'string' && body.sourceMode !== 'auto' ? (body.sourceMode as 'ocr' | 'asr' | 'script') : undefined;
    const resDub = await runAutoFilmDubPipeline(
      project,
      {
        clipId: typeof body.clipId === 'string' ? body.clipId : undefined,
        sourceMode: rawSourceMode,
        targetLanguage: typeof body.targetLanguage === 'string' ? body.targetLanguage : 'vi',
        voice: typeof body.voice === 'string' ? body.voice : 'Linh',
        scriptLines,
        preserveBgm: body.preserveBgm !== false,
        bgmDuckDb: typeof body.bgmDuckDb === 'number' ? body.bgmDuckDb : typeof body.duckBgmDb === 'number' ? body.duckBgmDb : -10,
        addCaptions: body.addCaptions !== false && body.insertCaptions !== false,
      },
      { dataDir: ctx.dataDir, tempDir: ctx.tempDir, modelsDir: ctx.modelsDir, projectRoot: ctx.projectRoot },
      (fp, pref, name) => registerLocalFile(ctx, fp, pref, name)
    );
    const saved = commitAndBroadcast(ctx, project.id, `Auto-Film Dub (${resDub.lineCount} lines)`, resDub.project);
    sendJson(req, res, 200, {
      ok: true,
      lineCount: resDub.lineCount,
      stemsSeparated: resDub.stemsSeparated,
      bgmClipId: resDub.bgmClipId,
      dubClipIds: resDub.dubClipIds,
      captionClipIds: resDub.captionClipIds,
      project: saved,
      history: ctx.db.getHistory(saved.id),
    });
    return true;
  }

  if (pathname === '/api/ai/ocr-subtitles' && req.method === 'POST') {
    const body = await readJsonBody(req);
    const project = body.projectId ? ctx.db.getProject(String(body.projectId)) : null;
    const clip = project
      ? (body.clipId ? project.clips[String(body.clipId)] : Object.values(project.clips).find((c) => c.kind === 'video' && !c.disabled))
      : undefined;
    let sourcePath = typeof body.filePath === 'string' ? body.filePath : '';
    if (!sourcePath && project && clip?.assetId) sourcePath = project.assets[clip.assetId]?.sourcePath ?? '';
    if (!sourcePath) {
      sendJson(req, res, 400, { error: 'Provide filePath or projectId (+ clipId)' });
      return true;
    }
    const ocr = await runVisionOcrSubtitles(sourcePath, ctx.projectRoot, ctx.modelsDir, {
      languages: Array.isArray(body.languages) ? body.languages.map(String) : undefined,
      region: body.region as 'bottom' | 'top' | 'full' | undefined,
      sampleFps: typeof body.sampleFps === 'number' ? body.sampleFps : 2,
    });
    let savedProject: Project | undefined;
    const insertedClipIds: string[] = [];
    if (project && body.insertTextClips !== false && ocr.lines.length > 0) {
      const next = structuredClone(project);
      const textTrack = next.tracks.find((t) => t.type === 'text') ?? next.tracks[0]!;
      const originUs = clip?.timelineStartUs ?? 0;
      ocr.lines.forEach((line, idx) => {
        const cid = `ocr_${Date.now()}_${idx}`;
        const durUs = Math.max(250_000, Math.round((line.endSec - line.startSec) * US_PER_SEC));
        next.clips[cid] = {
          id: cid,
          trackId: textTrack.id,
          assetId: null,
          kind: 'text',
          name: line.text.slice(0, 36),
          timelineStartUs: originUs + Math.round(line.startSec * US_PER_SEC),
          durationUs: durUs,
          sourceStartUs: 0,
          sourceDurationUs: durUs,
          locked: false,
          disabled: false,
          transform: { ...createDefaultTransform(), y: 0.36 },
          colorGrade: createDefaultColorGrade(),
          chromaKey: createDefaultChromaKey(),
          mask: createDefaultMask(),
          speed: createDefaultSpeed(),
          audio: createDefaultAudioState(),
          keyframes: {},
          effects: [],
          aiMattingEnabled: false,
          autoReframeEnabled: false,
          text: {
            ...createDefaultTextStyle(line.text),
            fontSize: 48,
            fontWeight: 700,
            backgroundColor: 'rgba(9,13,22,0.7)',
            animationIn: 'fade',
          },
        };
        insertedClipIds.push(cid);
      });
      savedProject = commitAndBroadcast(ctx, project.id, `Hardsub OCR (${ocr.lines.length} lines)`, next);
    }
    sendJson(req, res, 200, {
      ok: true,
      engine: ocr.engine,
      lineCount: ocr.lines.length,
      lines: ocr.lines,
      insertedClipIds,
      project: savedProject,
      history: savedProject ? ctx.db.getHistory(savedProject.id) : undefined,
    });
    return true;
  }

  if (pathname === '/api/ai/segment-object' && req.method === 'POST') {
    const body = await readJsonBody(req);
    const project = ctx.db.getProject(String(body.projectId ?? ''));
    const cid = String(body.clipId ?? '');
    const clip = project?.clips[cid];
    if (!project || !clip || !clip.assetId || !project.assets[clip.assetId]) {
      sendJson(req, res, 404, { error: 'Video/image clip not found' });
      return true;
    }
    const asset = project.assets[clip.assetId]!;
    const outMask = path.join(ctx.cacheDir, 'masks', `obj_${cid}_${Date.now()}.mp4`);
    const points = Array.isArray(body.points) ? body.points : [{ x: 0.5, y: 0.5, positive: true }];
    const seg = await runInteractiveObjectSegment(asset.sourcePath, outMask, points, Number(body.timeSec ?? 0), ctx.projectRoot, ctx.modelsDir);
    const next = structuredClone(project);
    next.clips[cid]!.aiMattingEnabled = true;
    next.clips[cid]!.customObjectMaskPath = seg.maskPath;
    next.assets[asset.id]!.objectMaskPath = seg.maskPath;
    next.assets[asset.id]!.mattingMaskPath = seg.maskPath;
    if (body.enableSubjectStroke === true) {
      next.clips[cid]!.subjectStroke = {
        ...createDefaultSubjectStroke(),
        enabled: true,
        color: typeof body.strokeColor === 'string' ? body.strokeColor : '#ffffff',
      };
    }
    const saved = commitAndBroadcast(ctx, project.id, 'Interactive Object Cutout', next);
    sendJson(req, res, 200, { ok: true, ...seg, project: saved, history: ctx.db.getHistory(saved.id) });
    return true;
  }

  if (pathname === '/api/ai/analyze-retouch' && req.method === 'POST') {
    const body = await readJsonBody(req);
    const project = ctx.db.getProject(String(body.projectId ?? ''));
    const cid = String(body.clipId ?? '');
    const clip = project?.clips[cid];
    if (!project || !clip || !clip.assetId || !project.assets[clip.assetId]) {
      sendJson(req, res, 404, { error: 'Clip not found' });
      return true;
    }
    const asset = project.assets[clip.assetId]!;
    const outJson = path.join(ctx.cacheDir, 'retouch', `landmarks_${asset.id}_${Date.now()}.json`);
    const resAna = await runVisionRetouchAnalysis(asset.sourcePath, outJson, ctx.projectRoot, ctx.modelsDir, Number(body.fps ?? body.sampleFps ?? 10));
    const next = structuredClone(project);
    next.assets[asset.id]!.retouchLandmarksPath = resAna.landmarksPath;
    const saved = commitAndBroadcast(ctx, project.id, '3D Face & Body Landmark Analysis', next);
    sendJson(req, res, 200, { ok: true, ...resAna, project: saved, history: ctx.db.getHistory(saved.id) });
    return true;
  }

  if (pathname === '/api/ai/optical-flow-slowmo' && req.method === 'POST') {
    const body = await readJsonBody(req);
    const project = ctx.db.getProject(String(body.projectId ?? ''));
    const cid = String(body.clipId ?? '');
    const clip = project?.clips[cid];
    if (!project || !clip || !clip.assetId || !project.assets[clip.assetId]) {
      sendJson(req, res, 404, { error: 'Video clip not found' });
      return true;
    }
    const asset = project.assets[clip.assetId]!;
    const outPath = path.join(ctx.mediaDir, 'slowmo', `optflow_${cid}_${Date.now()}.mp4`);
    const result = await runOpticalFlowSlowMo(
      asset.sourcePath,
      outPath,
      {
        rate: typeof body.rate === 'number' ? body.rate : 0.5,
        mode: body.mode === 'frame_blend' ? 'frame_blend' : 'optical_flow',
        targetFps: typeof body.targetFps === 'number' ? body.targetFps : 60,
      },
      ctx.projectRoot,
      ctx.modelsDir
    );
    const slowAsset = await registerLocalFile(ctx, result.outputPath, 'slowmo', `${asset.name} (${result.rate}x Optical Flow)`);
    const next = structuredClone(project);
    next.assets[slowAsset.id] = slowAsset;
    const target = next.clips[cid]!;
    target.assetId = slowAsset.id;
    target.sourceStartUs = 0;
    target.sourceDurationUs = slowAsset.durationUs;
    target.durationUs = slowAsset.durationUs;
    target.speed.rate = 1;
    target.speed.smoothMode = result.mode === 'frame_blend' ? 'frame_blend' : 'optical_flow';
    const saved = commitAndBroadcast(ctx, project.id, `Metal Optical Flow Slow-Mo (${result.rate}x)`, next);
    sendJson(req, res, 200, { ok: true, ...result, asset: slowAsset, project: saved, history: ctx.db.getHistory(saved.id) });
    return true;
  }

  // 5. Creator UX Edit Ops (Compound Clips, Paste Attributes, Random Zoom, Freeze Frame, Auto-Edit Review, Subject Stroke, Retouch, Bezier Mask)
  if (pathname === '/api/v11/edit/compound' && req.method === 'POST') {
    const body = await readJsonBody(req);
    const project = ctx.db.getProject(String(body.projectId ?? ''));
    if (!project) {
      sendJson(req, res, 404, { error: 'Project not found' });
      return true;
    }
    if (body.action === 'expand') {
      const resExp = expandCompoundClip(project, String(body.compoundClipId ?? ''));
      const saved = commitAndBroadcast(ctx, project.id, 'Expand Compound Clip', resExp.project);
      sendJson(req, res, 200, { ok: true, restoredClipIds: resExp.restoredClipIds, project: saved, history: ctx.db.getHistory(saved.id) });
      return true;
    }
    const resComp = createCompoundClip(project, Array.isArray(body.clipIds) ? body.clipIds.map(String) : [], typeof body.name === 'string' ? body.name : 'Compound Clip');
    const saved = commitAndBroadcast(ctx, project.id, `Create Compound Clip: ${resComp.compoundClip.name}`, resComp.project);
    sendJson(req, res, 200, { ok: true, compoundClipId: resComp.compoundClip.id, compoundClip: resComp.compoundClip, nestedId: resComp.nestedId, project: saved, history: ctx.db.getHistory(saved.id) });
    return true;
  }

  if (pathname === '/api/v11/edit/paste-attributes' && req.method === 'POST') {
    const body = await readJsonBody(req);
    const project = ctx.db.getProject(String(body.projectId ?? ''));
    if (!project) {
      sendJson(req, res, 404, { error: 'Project not found' });
      return true;
    }
    const resPaste = pasteClipAttributes(
      project,
      String(body.sourceClipId ?? ''),
      Array.isArray(body.targetClipIds) ? body.targetClipIds.map(String) : [],
      Array.isArray(body.attributes) ? (body.attributes as PasteAttributeKey[]) : []
    );
    const saved = commitAndBroadcast(ctx, project.id, `Paste Attributes (${resPaste.copiedAttributes.join(', ')})`, resPaste.project);
    sendJson(req, res, 200, { ok: true, updatedCount: resPaste.updatedClipIds.length, ...resPaste, project: saved, history: ctx.db.getHistory(saved.id) });
    return true;
  }

  if (pathname === '/api/v11/edit/random-zoom' && req.method === 'POST') {
    const body = await readJsonBody(req);
    const project = ctx.db.getProject(String(body.projectId ?? ''));
    if (!project) {
      sendJson(req, res, 404, { error: 'Project not found' });
      return true;
    }
    const resZoom = applyRandomZoomToClips(project, {
      clipIds: Array.isArray(body.clipIds) ? body.clipIds.map(String) : undefined,
      minScale: typeof body.minScale === 'number' ? body.minScale : typeof body.minZoom === 'number' ? body.minZoom : undefined,
      maxScale: typeof body.maxScale === 'number' ? body.maxScale : typeof body.maxZoom === 'number' ? body.maxZoom : undefined,
      seed: typeof body.seed === 'number' ? body.seed : undefined,
      mode: body.mode,
    });
    const saved = commitAndBroadcast(ctx, project.id, `Random Zoom (${resZoom.updatedClipIds.length} clips)`, resZoom.project);
    sendJson(req, res, 200, { ok: true, updatedCount: resZoom.updatedClipIds.length, updatedClipIds: resZoom.updatedClipIds, project: saved, history: ctx.db.getHistory(saved.id) });
    return true;
  }

  if (pathname === '/api/v11/edit/freeze-frame' && req.method === 'POST') {
    const body = await readJsonBody(req);
    const project = ctx.db.getProject(String(body.projectId ?? ''));
    if (!project) {
      sendJson(req, res, 404, { error: 'Project not found' });
      return true;
    }
    const atSec =
      typeof body.timeSec === 'number'
        ? body.timeSec
        : typeof body.atUs === 'number'
          ? body.atUs / US_PER_SEC
          : 0;
    const holdSec =
      typeof body.holdDurationSec === 'number'
        ? body.holdDurationSec
        : typeof body.durationSec === 'number'
          ? body.durationSec
          : 2;
    const resFreeze = await createFreezeFrameClip(
      project,
      String(body.clipId ?? ''),
      atSec,
      holdSec,
      ctx.mediaDir,
      (fp, pref, name) => registerLocalFile(ctx, fp, pref, name)
    );
    const saved = commitAndBroadcast(ctx, project.id, 'Freeze Frame', resFreeze.project);
    sendJson(req, res, 200, { ok: true, freezeClipId: resFreeze.freezeClip.id, freezeClip: resFreeze.freezeClip, asset: resFreeze.asset, project: saved, history: ctx.db.getHistory(saved.id) });
    return true;
  }

  if (pathname === '/api/v11/edit/restore-auto-edit' && req.method === 'POST') {
    const body = await readJsonBody(req);
    const project = ctx.db.getProject(String(body.projectId ?? ''));
    if (!project) {
      sendJson(req, res, 404, { error: 'Project not found' });
      return true;
    }
    if (body.action === 'list') {
      sendJson(req, res, 200, { ok: true, batches: project.autoEditHistory ?? [] });
      return true;
    }
    const resRest = restoreAutoEditCuts(project, {
      batchId: typeof body.batchId === 'string' ? body.batchId : undefined,
      cutIds: Array.isArray(body.cutIds) ? body.cutIds.map(String) : undefined,
    });
    const saved = commitAndBroadcast(ctx, project.id, `Restore Auto-Edit (${resRest.restoredCount} cuts)`, resRest.project);
    sendJson(req, res, 200, { ok: true, ...resRest, project: saved, history: ctx.db.getHistory(saved.id) });
    return true;
  }

  if (pathname === '/api/v11/edit/subject-stroke' && req.method === 'POST') {
    const body = await readJsonBody(req);
    const project = ctx.db.getProject(String(body.projectId ?? ''));
    const cid = String(body.clipId ?? '');
    if (!project || !project.clips[cid]) {
      sendJson(req, res, 404, { error: 'Clip not found' });
      return true;
    }
    const next = structuredClone(project);
    const clip = next.clips[cid]!;
    clip.subjectStroke = {
      ...createDefaultSubjectStroke(),
      ...(clip.subjectStroke ?? {}),
      enabled: body.enabled !== false,
      color: typeof body.color === 'string' ? body.color : clip.subjectStroke?.color ?? '#ffffff',
      width: typeof body.width === 'number' ? Math.max(1, Math.min(48, body.width)) : clip.subjectStroke?.width ?? 8,
      style: (body.style as 'solid' | 'dashed' | 'glow') ?? clip.subjectStroke?.style ?? 'solid',
      opacity: typeof body.opacity === 'number' ? Math.max(0, Math.min(1, body.opacity)) : clip.subjectStroke?.opacity ?? 1,
    };
    if (clip.subjectStroke.enabled) clip.aiMattingEnabled = true;
    const saved = commitAndBroadcast(ctx, project.id, 'Update Subject Stroke', next);
    sendJson(req, res, 200, { ok: true, subjectStroke: clip.subjectStroke, project: saved, history: ctx.db.getHistory(saved.id) });
    return true;
  }

  if (pathname === '/api/v11/edit/retouch' && req.method === 'POST') {
    const body = await readJsonBody(req);
    const project = ctx.db.getProject(String(body.projectId ?? ''));
    const cid = String(body.clipId ?? '');
    if (!project || !project.clips[cid]) {
      sendJson(req, res, 404, { error: 'Clip not found' });
      return true;
    }
    const next = structuredClone(project);
    const clip = next.clips[cid]!;
    const src = (typeof body.retouch === 'object' && body.retouch ? body.retouch : body) as Record<string, unknown>;
    const cur = { ...createDefaultRetouch(), ...(clip.retouch ?? {}) };
    const rawSmooth = typeof src.smoothSkin === 'number' ? src.smoothSkin : typeof src.smooth === 'number' ? src.smooth : undefined;
    if (typeof rawSmooth === 'number') cur.smoothSkin = Math.max(0, Math.min(1, rawSmooth));
    const numKeys = [
      'brighten', 'glow', 'teethWhiten', 'eyeBrighten', 'eyeEnlarge',
      'faceSlim', 'jawSlim', 'noseSlim', 'lipIntensity', 'blushIntensity', 'contour', 'bodySlim', 'legLengthen',
    ] as const;
    for (const k of numKeys) {
      if (typeof src[k] === 'number') (cur as Record<string, unknown>)[k] = Math.max(0, Math.min(1, src[k] as number));
    }
    if (body.enabled === false) {
      cur.smoothSkin = 0;
      for (const k of numKeys) (cur as Record<string, unknown>)[k] = 0;
    }
    if (typeof src.lipColor === 'string') cur.lipColor = src.lipColor;
    if (typeof src.blushColor === 'string') cur.blushColor = src.blushColor;
    clip.retouch = cur;
    const saved = commitAndBroadcast(ctx, project.id, 'Update 3D Face/Body Retouch', next);
    sendJson(req, res, 200, { ok: true, retouch: clip.retouch, project: saved, history: ctx.db.getHistory(saved.id) });
    return true;
  }

  if (pathname === '/api/v11/edit/bezier-mask' && req.method === 'POST') {
    const body = await readJsonBody(req);
    const project = ctx.db.getProject(String(body.projectId ?? ''));
    const cid = String(body.clipId ?? '');
    if (!project || !project.clips[cid]) {
      sendJson(req, res, 404, { error: 'Clip not found' });
      return true;
    }
    const next = structuredClone(project);
    const clip = next.clips[cid]!;
    clip.mask = {
      ...clip.mask,
      shape: body.enabled === false ? 'none' : 'bezier',
      bezierPoints: Array.isArray(body.bezierPoints) ? (body.bezierPoints as BezierMaskPoint[]) : clip.mask.bezierPoints,
      bezierKeyframes: Array.isArray(body.bezierKeyframes) ? (body.bezierKeyframes as BezierMaskKeyframe[]) : clip.mask.bezierKeyframes,
      bezierClosed: typeof body.bezierClosed === 'boolean' ? body.bezierClosed : clip.mask.bezierClosed ?? true,
      feather: typeof body.feather === 'number' ? Math.max(0, Math.min(0.5, body.feather)) : clip.mask.feather,
      expand: typeof body.expand === 'number' ? Math.max(-0.5, Math.min(0.5, body.expand)) : clip.mask.expand ?? 0,
      inverted: typeof body.inverted === 'boolean' ? body.inverted : clip.mask.inverted,
    };
    const saved = commitAndBroadcast(ctx, project.id, 'Update Bezier Path Mask', next);
    sendJson(req, res, 200, { ok: true, mask: clip.mask, project: saved, history: ctx.db.getHistory(saved.id) });
    return true;
  }

  // 6. Visual QA Waveform PNG endpoint (parity with Rust /api/waveform-png)
  if (pathname === '/api/waveform-png' && req.method === 'POST') {
    const body = await readJsonBody(req);
    let filePath = typeof body.filePath === 'string' ? body.filePath : '';
    if (!filePath && body.projectId) {
      const p = ctx.db.getProject(String(body.projectId));
      const aid = typeof body.assetId === 'string' ? body.assetId : (typeof body.clipId === 'string' ? p?.clips[body.clipId]?.assetId ?? '' : '');
      filePath = aid ? p?.assets[aid]?.sourcePath ?? '' : '';
    }
    if (!filePath || !fs.existsSync(filePath)) {
      sendJson(req, res, 404, { error: 'Source file not found' });
      return true;
    }
    const startSec = Math.max(0, Number(body.startSec ?? 0));
    const durationSec = Math.max(0.1, Math.min(300, Number(body.durationSec ?? 10)));
    const width = Math.max(200, Math.min(1600, Math.round(Number(body.width ?? 800))));
    const height = Math.max(80, Math.min(480, Math.round(Number(body.height ?? 180))));
    const { stdout } = await execFileAsync(
      'ffmpeg',
      ['-v', 'error', '-ss', startSec.toFixed(3), '-t', durationSec.toFixed(3), '-i', filePath, '-vn', '-ac', '1', '-ar', '16000', '-f', 's16le', 'pipe:1'],
      { encoding: 'buffer', maxBuffer: 32 * 1024 * 1024, timeout: 25_000 }
    );
    const totalSamples = Math.floor(stdout.length / 2);
    const bins = Math.min(width, Math.max(1, totalSamples));
    const step = Math.max(1, Math.floor(totalSamples / bins));
    const rgba = new Uint8Array(width * height * 4);
    for (let i = 0; i < width * height; i++) {
      rgba[i * 4] = 9;
      rgba[i * 4 + 1] = 13;
      rgba[i * 4 + 2] = 22;
      rgba[i * 4 + 3] = 255;
    }
    let peak = 0;
    let sq = 0;
    for (let b = 0; b < bins; b++) {
      let pk = 0;
      for (let s = b * step; s < Math.min(totalSamples, (b + 1) * step); s++) {
        const v = stdout.readInt16LE(s * 2) / 32768;
        if (Math.abs(v) > pk) pk = Math.abs(v);
        sq += v * v;
      }
      if (pk > peak) peak = pk;
      const x = Math.floor((b * width) / bins);
      const half = Math.max(1, Math.floor(pk * (height * 0.44)));
      const cy = Math.floor(height / 2);
      for (let y = Math.max(0, cy - half); y < Math.min(height, cy + half); y++) {
        const idx = (y * width + x) * 4;
        rgba[idx] = 34;
        rgba[idx + 1] = 211;
        rgba[idx + 2] = 238;
        rgba[idx + 3] = 255;
      }
    }
    const rms = totalSamples > 0 ? Math.sqrt(sq / totalSamples) : 0;
    const png = encodeRgbaToPng(width, height, rgba);
    sendJson(req, res, 200, {
      ok: true,
      width,
      height,
      peakDb: peak > 1e-6 ? Math.round(20 * Math.log10(peak) * 100) / 100 : -96,
      rmsDb: rms > 1e-6 ? Math.round(20 * Math.log10(rms) * 100) / 100 : -96,
      pngDataUrl: `data:image/png;base64,${png.toString('base64')}`,
    });
    return true;
  }

  return false;
}
