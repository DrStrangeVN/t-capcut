import fs from 'node:fs';
import path from 'node:path';
import {
  ASPECT_RATIO_DIMENSIONS,
  US_PER_SEC,
  createDefaultAudioState,
  createDefaultChromaKey,
  createDefaultColorGrade,
  createDefaultMask,
  createDefaultSpeed,
  createDefaultTransform,
  createEmptyProject,
  type AspectRatioPreset,
  type BrandKitRecord,
  type Clip,
  type MediaAsset,
  type Project,
  type ScriptSceneSpec,
} from '@t-capcut/schema';
import {
  AUDIO_BY_ID,
  DEMO_SCENES_CATALOG,
  LUT_BY_ID,
  STOCK_MEDIA_CATALOG,
  TEXT_CATALOG,
  TRANSITION_BY_ID,
  applyBrandKitToProject,
  buildTextStyleFromPreset,
  parseScriptToScenes,
} from '@t-capcut/presets';
import { generateNeuralTtsVoiceover, type TtsConfig, type TtsProvider } from './tts.js';
import { probeMedia } from './media.js';

export interface ScriptToVideoOptions {
  projectId: string;
  projectName?: string;
  scriptText: string;
  aspectRatio?: Exclude<AspectRatioPreset, 'custom'>;
  language?: 'vi' | 'en';
  voiceName?: string;
  ttsProvider?: TtsProvider;
  ttsConfig?: TtsConfig;
  generateVoiceover?: boolean;
  lutId?: string | null;
  musicId?: string | null;
  captionPresetId?: string;
  mediaAssets?: MediaAsset[];
  brandKit?: BrandKitRecord | null;
  presetsAssetsDir: string;
  mediaDir: string;
  onAssetRegistered?: (asset: MediaAsset) => void;
}

export interface ScriptToVideoResult {
  project: Project;
  scenes: ScriptSceneSpec[];
  voiceoverCount: number;
  usedFallbackStock: boolean;
}

/**
 * Full AI Script-to-Video Multi-Track Director (T-CapCut v7.0).
 * Splits Vietnamese/English scripts into timed scenes, synthesizes offline macOS TTS voiceovers (optional),
 * auto-matches user or built-in stock/demo B-roll, adds word-synced Karaoke captions, transitions, LUT,
 * and auto-ducked background music.
 */
export async function buildScriptToVideoProject(opts: ScriptToVideoOptions): Promise<ScriptToVideoResult> {
  const scenes = parseScriptToScenes(opts.scriptText);
  if (scenes.length === 0) {
    throw new Error('Kịch bản trống — vui lòng nhập ít nhất 1 câu hoặc đoạn thoại.');
  }

  const ratio = opts.aspectRatio ?? '9:16';
  const dims = ASPECT_RATIO_DIMENSIONS[ratio];
  const project = createEmptyProject(opts.projectId, opts.projectName?.trim() || 'AI Script Video');
  project.settings.aspectRatio = ratio;
  project.settings.width = dims.width;
  project.settings.height = dims.height;

  const mainTrack = project.tracks.find((t) => t.isMain) ?? project.tracks[0];
  const textTrack = project.tracks.find((t) => t.type === 'text') ?? mainTrack;
  const bgmTrack = project.tracks.find((t) => t.type === 'audio') ?? project.tracks[project.tracks.length - 1];
  let voiceTrack = project.tracks.find((t) => t.type === 'audio' && t.id !== bgmTrack.id);
  if (opts.generateVoiceover && !voiceTrack) {
    const newVoTrack = {
      id: `trk_vo_${Date.now()}`,
      name: 'Voiceover AI',
      type: 'audio' as const,
      index: project.tracks.length,
      isMain: false,
      magnetic: false,
      muted: false,
      solo: false,
      hidden: false,
      locked: false,
      volume: 1,
    };
    project.tracks.push(newVoTrack);
    voiceTrack = newVoTrack;
  }
  const activeVoTrack = voiceTrack ?? bgmTrack;

  // Build B-roll pool: prefer user-provided visual assets, fallback cleanly to offline demo/stock MP4s
  const visualPool: MediaAsset[] = [...(opts.mediaAssets ?? []).filter((a) => a.kind === 'video' || a.kind === 'image')];
  let usedFallbackStock = false;

  if (visualPool.length === 0) {
    usedFallbackStock = true;
    const candidates: Array<{ id: string; name: string; filePath: string; durationSec: number; w: number; h: number }> = [];
    for (const demo of DEMO_SCENES_CATALOG) {
      const fp = path.join(opts.presetsAssetsDir, 'demo', demo.filename);
      if (fs.existsSync(fp)) {
        candidates.push({ id: demo.id, name: demo.name, filePath: fp, durationSec: demo.durationSec, w: demo.width, h: demo.height });
      }
    }
    for (const stk of STOCK_MEDIA_CATALOG.filter((s) => s.category === 'background' || s.category === 'intro')) {
      const fp = path.join(opts.presetsAssetsDir, 'stock', stk.filename);
      if (fs.existsSync(fp)) {
        candidates.push({ id: stk.id, name: stk.name, filePath: fp, durationSec: stk.durationSec, w: stk.width, h: stk.height });
      }
      if (candidates.length >= Math.max(6, scenes.length)) break;
    }

    for (const cand of candidates) {
      const stat = fs.statSync(cand.filePath);
      const asset: MediaAsset = {
        id: `stk_s2v_${cand.id}`,
        name: cand.name,
        kind: 'video',
        sourcePath: cand.filePath,
        durationUs: Math.round(cand.durationSec * US_PER_SEC),
        width: cand.w,
        height: cand.h,
        fps: 30,
        hasAudio: false,
        fileSizeBytes: stat.size,
        createdAt: Date.now(),
        proxyStatus: 'ready',
      };
      visualPool.push(asset);
      opts.onAssetRegistered?.(asset);
    }
  }

  const lutPreset =
    opts.lutId === undefined
      ? LUT_BY_ID['lut_minimal_bright']
      : opts.lutId
        ? LUT_BY_ID[opts.lutId]
        : undefined;
  const captionPreset =
    TEXT_CATALOG.find((t) => t.id === (opts.captionPresetId || 'krk_hormozi')) ??
    TEXT_CATALOG[0]!;

  let cursorUs = 0;
  let voiceoverCount = 0;
  const stamp = Date.now();
  const lang = opts.language ?? 'vi';

  for (let i = 0; i < scenes.length; i++) {
    const sc = scenes[i]!;
    let sceneDurUs = Math.round(sc.durationSec * US_PER_SEC);
    let wordsTiming: Array<{ text: string; startUs: number; endUs: number }> | undefined;

    // Optional real Neural TTS (Edge-TTS / OpenAI / ElevenLabs / Kokoro / F5-TTS / macOS Say fallback) per scene
    if (opts.generateVoiceover) {
      try {
        fs.mkdirSync(opts.mediaDir, { recursive: true });
        const tts = await generateNeuralTtsVoiceover(sc.narration, opts.mediaDir, {
          ...(opts.ttsConfig ?? {}),
          provider: opts.ttsProvider ?? opts.ttsConfig?.provider ?? 'edge-tts',
          language: lang,
          voice: opts.voiceName ?? opts.ttsConfig?.voice,
        });
        sceneDurUs = Math.max(1_800_000, tts.durationUs + 220_000);
        const voAsset = await probeMedia(tts.audioPath, `vo_${stamp}_${i}`);
        voAsset.name = `Voiceover #${i + 1}`;
        project.assets[voAsset.id] = voAsset;
        opts.onAssetRegistered?.(voAsset);

        const voClipId = `s2v_vo_${i}_${stamp}`;
        project.clips[voClipId] = {
          id: voClipId,
          trackId: activeVoTrack.id,
          assetId: voAsset.id,
          kind: 'audio',
          name: `Voiceover · ${sc.heading}`,
          timelineStartUs: cursorUs,
          durationUs: tts.durationUs,
          sourceStartUs: 0,
          sourceDurationUs: tts.durationUs,
          locked: false,
          disabled: false,
          transform: createDefaultTransform(),
          colorGrade: createDefaultColorGrade(),
          chromaKey: createDefaultChromaKey(),
          mask: createDefaultMask(),
          speed: createDefaultSpeed(),
          audio: { ...createDefaultAudioState(), volume: 1.0, voicePreset: 'podcast' },
          keyframes: {},
          effects: [],
          aiMattingEnabled: false,
          autoReframeEnabled: false,
        };
        wordsTiming = tts.segment.words.map((w) => ({
          text: w.text,
          startUs: cursorUs + w.startUs,
          endUs: cursorUs + w.endUs,
        }));
        voiceoverCount++;
      } catch {
        // Gracefully degrade to text-timed pacing if macOS say/ffmpeg fails in headless env
      }
    }

    // Visual clip for this scene
    if (visualPool.length > 0) {
      const asset = visualPool[i % visualPool.length]!;
      project.assets[asset.id] = asset;
      const trans = sc.transitionId ? TRANSITION_BY_ID[sc.transitionId] : undefined;
      const cg = createDefaultColorGrade();
      if (lutPreset) {
        cg.lutId = lutPreset.id;
        cg.lutName = lutPreset.title;
        cg.lutIntensity = 0.78;
      }
      const clipId = `s2v_vid_${i}_${stamp}`;
      const assetDurUs = asset.durationUs || sceneDurUs;
      const srcDur = asset.kind === 'image' ? sceneDurUs : Math.min(sceneDurUs, Math.max(500_000, assetDurUs));
      const clipSpeed = createDefaultSpeed();
      if (asset.kind === 'video' && assetDurUs > 0 && assetDurUs < sceneDurUs) {
        clipSpeed.rate = Number(Math.max(0.35, assetDurUs / sceneDurUs).toFixed(3));
      }
      project.clips[clipId] = {
        id: clipId,
        trackId: mainTrack.id,
        assetId: asset.id,
        kind: asset.kind === 'image' ? 'image' : 'video',
        name: `${sc.heading}`,
        timelineStartUs: cursorUs,
        durationUs: sceneDurUs,
        sourceStartUs: 0,
        sourceDurationUs: srcDur,
        locked: false,
        disabled: false,
        transform: { ...createDefaultTransform(), fillMode: 'cover' },
        colorGrade: cg,
        chromaKey: createDefaultChromaKey(),
        mask: createDefaultMask(),
        speed: clipSpeed,
        audio: { ...createDefaultAudioState(), muted: Boolean(opts.generateVoiceover), volume: opts.generateVoiceover ? 0 : 0.6 },
        keyframes: {
          scaleX: [
            { id: `s2v_kx1_${i}`, timeUs: 0, value: 1.0, easing: [0.42, 0, 0.58, 1] },
            { id: `s2v_kx2_${i}`, timeUs: sceneDurUs, value: 1.12, easing: [0.42, 0, 0.58, 1] },
          ],
          scaleY: [
            { id: `s2v_ky1_${i}`, timeUs: 0, value: 1.0, easing: [0.42, 0, 0.58, 1] },
            { id: `s2v_ky2_${i}`, timeUs: sceneDurUs, value: 1.12, easing: [0.42, 0, 0.58, 1] },
          ],
        },
        animation: { in: i === 0 ? 'zoom_in' : 'fade_in', inDurationUs: 280_000 },
        transitionIn: trans
          ? { id: `s2v_tr_${i}`, name: trans.name, type: trans.id, durationUs: trans.defaultDurationUs }
          : null,
        effects: [],
        aiMattingEnabled: false,
        autoReframeEnabled: false,
        templateSlotIndex: i,
        templateSlotLabel: sc.heading,
      };
    }

    // Word-synced Karaoke caption clip (timeline-global word timings matching OverlayRenderer & Exporter)
    const rawWords = sc.narration.split(/\s+/).filter(Boolean);
    const captionDurUs = Math.max(800_000, sceneDurUs - 80_000);
    const stepUs = Math.floor(captionDurUs / Math.max(1, rawWords.length));
    const computedWords =
      wordsTiming ??
      rawWords.map((w, wi) => ({
        text: w,
        startUs: cursorUs + wi * stepUs,
        endUs: cursorUs + Math.min(captionDurUs, (wi + 1) * stepUs),
      }));

    const captionText = computedWords.map((w) => w.text).join(' ') || sc.onScreenText;
    const textStyle = buildTextStyleFromPreset(captionPreset, captionText);
    textStyle.karaokeEnabled = true;
    textStyle.words = computedWords;
    textStyle.lineHeight = Math.max(1.35, textStyle.lineHeight || 1.35);

    const txtClipId = `s2v_txt_${i}_${stamp}`;
    project.clips[txtClipId] = {
      id: txtClipId,
      trackId: textTrack.id,
      assetId: null,
      kind: 'text',
      name: `${sc.heading}: ${sc.onScreenText.slice(0, 20)}`,
      timelineStartUs: cursorUs,
      durationUs: captionDurUs,
      sourceStartUs: 0,
      sourceDurationUs: captionDurUs,
      locked: false,
      disabled: false,
      transform: { ...createDefaultTransform(), y: i === 0 ? -0.08 : 0.28 },
      colorGrade: createDefaultColorGrade(),
      chromaKey: createDefaultChromaKey(),
      mask: createDefaultMask(),
      speed: createDefaultSpeed(),
      audio: createDefaultAudioState(),
      keyframes: {},
      text: textStyle,
      effects: [],
      aiMattingEnabled: false,
      autoReframeEnabled: false,
    };

    project.markers.push({
      id: `s2v_mk_${i}_${stamp}`,
      timeUs: cursorUs,
      label: sc.heading,
      color: i === 0 ? '#F59E0B' : '#38BDF8',
      kind: 'scene',
    });

    cursorUs += sceneDurUs;
  }

  // Add auto-ducked background music bed from offline built-in catalog (respect explicit null/empty to disable BGM)
  const musicPreset =
    opts.musicId === undefined
      ? AUDIO_BY_ID['mus_vlog_morning']
      : opts.musicId
        ? AUDIO_BY_ID[opts.musicId]
        : undefined;
  if (musicPreset) {
    const musicPath = path.join(opts.presetsAssetsDir, 'audio', musicPreset.filename);
    if (fs.existsSync(musicPath)) {
      const stat = fs.statSync(musicPath);
      const musAsset: MediaAsset = {
        id: `mus_s2v_${musicPreset.id}`,
        name: musicPreset.name,
        kind: 'audio',
        sourcePath: musicPath,
        durationUs: Math.round(musicPreset.durationSec * US_PER_SEC),
        width: 0,
        height: 0,
        fps: 30,
        hasAudio: true,
        fileSizeBytes: stat.size,
        createdAt: Date.now(),
        proxyStatus: 'ready',
        beatsUs: musicPreset.beatsUs,
      };
      project.assets[musAsset.id] = musAsset;
      opts.onAssetRegistered?.(musAsset);
      const musDur = Math.min(cursorUs, musAsset.durationUs);
      const musClipId = `s2v_mus_${stamp}`;
      project.clips[musClipId] = {
        id: musClipId,
        trackId: bgmTrack.id,
        assetId: musAsset.id,
        kind: 'audio',
        name: `BGM: ${musicPreset.name}`,
        timelineStartUs: 0,
        durationUs: musDur,
        sourceStartUs: 0,
        sourceDurationUs: musDur,
        locked: false,
        disabled: false,
        transform: createDefaultTransform(),
        colorGrade: createDefaultColorGrade(),
        chromaKey: createDefaultChromaKey(),
        mask: createDefaultMask(),
        speed: createDefaultSpeed(),
        audio: {
          ...createDefaultAudioState(),
          volume: opts.generateVoiceover ? 0.24 : 0.45,
          fadeInUs: 600_000,
          fadeOutUs: 900_000,
          autoDucking: true,
          duckAmountDb: -14,
        },
        keyframes: {},
        effects: [],
        aiMattingEnabled: false,
        autoReframeEnabled: false,
      };
    }
  }

  let finalProject = project;
  if (opts.brandKit) {
    finalProject = applyBrandKitToProject(project, opts.brandKit).project;
  }

  return {
    project: finalProject,
    scenes,
    voiceoverCount,
    usedFallbackStock,
  };
}
