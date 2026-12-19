// language: TypeScript, file: packages/engine/src/smart-templates.ts, runtime: Node.js 22+, target: T-CapCut Engine
import fs from 'node:fs';
import path from 'node:path';
import {
  US_PER_SEC,
  createDefaultAudioState,
  createDefaultChromaKey,
  createDefaultColorGrade,
  createDefaultMask,
  createDefaultSpeed,
  createDefaultTransform,
  type AspectRatioPreset,
  type Clip,
  type MediaAsset,
  type Project,
} from '@t-capcut/schema';
import { AUDIO_MUSIC_CATALOG, LUTS_CATALOG } from '@t-capcut/presets';
import { runAppleVisionFaceTrack } from './ai.js';
import { applyProAudioEnhancement } from './audio-ducking.js';
import { extractWaveformPeaks, generateThumbnailStrip, probeMedia } from './media.js';

export type SmartTemplateRecipeId =
  | 'tiktok-viral'
  | 'cinematic-vlog'
  | 'product-showcase'
  | 'podcast-clip'
  | 'fast-montage';

export interface SmartTemplateOptions {
  recipe?: SmartTemplateRecipeId;
  filePaths?: string[];
  assetIds?: string[];
  title?: string;
  hookText?: string;
  aspectRatio?: AspectRatioPreset;
  targetDurationSec?: number;
  musicPresetId?: string;
  enableVoiceIsolation?: boolean;
  cacheDir: string;
  presetsAssetsDir: string;
  visionBinPath: string | null;
}

export interface SmartTemplateResult {
  project: Project;
  recipe: SmartTemplateRecipeId;
  clipsCreated: number;
  bpmUsed: number;
  faceSafeCaptionY: number;
  faceDetectionsUsed: number;
  lutApplied: string | null;
  musicApplied: string | null;
}

interface RecipeConfig {
  defaultBpm: number;
  beatsPerCut: number;
  transitionType: string;
  transitionDurUs: number;
  lutKeyword: string;
  musicKeyword: string;
  karaokePreset: 'hormozi-pop' | 'capcut-yellow' | 'liquid-glass' | 'minimal-podcast' | 'neon-cyber';
  accentColor: string;
}

const RECIPE_MAP: Record<SmartTemplateRecipeId, RecipeConfig> = {
  'tiktok-viral': {
    defaultBpm: 124,
    beatsPerCut: 4,
    transitionType: 'whip_left',
    transitionDurUs: 260_000,
    lutKeyword: 'kodak',
    musicKeyword: 'phonk',
    karaokePreset: 'hormozi-pop',
    accentColor: '#FACC15',
  },
  'cinematic-vlog': {
    defaultBpm: 92,
    beatsPerCut: 8,
    transitionType: 'dissolve',
    transitionDurUs: 450_000,
    lutKeyword: 'fuji',
    musicKeyword: 'lofi',
    karaokePreset: 'liquid-glass',
    accentColor: '#38BDF8',
  },
  'product-showcase': {
    defaultBpm: 118,
    beatsPerCut: 4,
    transitionType: 'zoom_in',
    transitionDurUs: 320_000,
    lutKeyword: 'cinestill',
    musicKeyword: 'house',
    karaokePreset: 'capcut-yellow',
    accentColor: '#22D3EE',
  },
  'podcast-clip': {
    defaultBpm: 96,
    beatsPerCut: 8,
    transitionType: 'dissolve',
    transitionDurUs: 220_000,
    lutKeyword: 'clean',
    musicKeyword: 'chill',
    karaokePreset: 'minimal-podcast',
    accentColor: '#A78BFA',
  },
  'fast-montage': {
    defaultBpm: 132,
    beatsPerCut: 2,
    transitionType: 'glitch',
    transitionDurUs: 200_000,
    lutKeyword: 'cyber',
    musicKeyword: 'trap',
    karaokePreset: 'neon-cyber',
    accentColor: '#F43F5E',
  },
};

function computeFaceSafeCaptionY(avgFaceCenterY: number | null): number {
  if (avgFaceCenterY === null) return 0.56; // Standard clean lower-third
  // Vision avgFaceCenterY is [0..1] top-to-bottom; T-CapCut canvas Y is [-1..+1]
  // If face sits in lower half (> 0.58), move text cleanly to upper safe zone (-0.54)
  if (avgFaceCenterY > 0.58) return -0.54;
  // If face sits very high (< 0.28), place captions slightly below center (+0.48)
  if (avgFaceCenterY < 0.28) return 0.48;
  // Normal mid-upper face: place captions safely below chin (+0.60)
  return 0.60;
}

/**
 * Applies a Data-Driven Parametric Smart Template to 1..N media assets of arbitrary lengths:
 * - Picks face-centered best in-point via Apple Vision
 * - Syncs cut lengths to music BPM beat bars
 * - Places hook & captions in Vision-computed face-safe Y zones
 * - Applies curated LUT + transitions + auto-ducking music bed
 */
export async function applyParametricSmartTemplate(
  baseProject: Project,
  options: SmartTemplateOptions
): Promise<SmartTemplateResult> {
  const recipe: SmartTemplateRecipeId = options.recipe ?? 'tiktok-viral';
  const cfg = RECIPE_MAP[recipe] ?? RECIPE_MAP['tiktok-viral'];
  let next: Project = structuredClone(baseProject);

  if (options.aspectRatio) {
    const dims: Record<string, [number, number]> = {
      '9:16': [1080, 1920],
      '16:9': [1920, 1080],
      '1:1': [1080, 1080],
      '4:3': [1440, 1080],
      '3:4': [1080, 1440],
      '2.35:1': [1920, 816],
    };
    const [w, h] = dims[options.aspectRatio] ?? [1080, 1920];
    next.settings.aspectRatio = options.aspectRatio;
    next.settings.width = w;
    next.settings.height = h;
  }

  // 1. Gather or ingest 1..N media assets
  const sourceAssets: MediaAsset[] = [];
  for (const fp of options.filePaths ?? []) {
    if (!fs.existsSync(fp)) continue;
    const aid = `st_asset_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`;
    const probed = await probeMedia(fp, aid);
    probed.thumbnailStripPath = probed.kind !== 'audio' ? await generateThumbnailStrip(probed, options.cacheDir).catch(() => null) : null;
    probed.waveformPath = probed.hasAudio ? await extractWaveformPeaks(probed, options.cacheDir).catch(() => null) : null;
    next.assets[probed.id] = probed;
    sourceAssets.push(probed);
  }
  for (const aid of options.assetIds ?? []) {
    const existing = next.assets[aid];
    if (existing) sourceAssets.push(existing);
  }
  if (sourceAssets.length === 0) {
    // Use existing video/image assets already in project
    for (const a of Object.values(next.assets)) {
      if (a.kind === 'video' || a.kind === 'image') sourceAssets.push(a);
    }
  }
  if (sourceAssets.length === 0) {
    throw new Error('Parametric Smart Template requires at least 1 video/image filePath or existing project media asset.');
  }

  // 2. Pick music track + BPM beat bar grid
  const musicPreset =
    (options.musicPresetId ? AUDIO_MUSIC_CATALOG.find((m) => m.id === options.musicPresetId) : null) ??
    AUDIO_MUSIC_CATALOG.find((m) => `${m.id} ${m.name} ${m.category}`.toLowerCase().includes(cfg.musicKeyword)) ??
    AUDIO_MUSIC_CATALOG[0];
  const bpm = musicPreset?.bpm ?? cfg.defaultBpm;
  const beatDurUs = Math.round((60 / Math.max(60, Math.min(200, bpm))) * US_PER_SEC);
  const slotDurUs = Math.max(900_000, beatDurUs * cfg.beatsPerCut);

  // 3. Pick curated LUT from 509-LUT catalog
  const lutPreset =
    LUTS_CATALOG.find((l) => `${l.id} ${l.title} ${l.category}`.toLowerCase().includes(cfg.lutKeyword)) ??
    LUTS_CATALOG[0] ??
    null;

  // 4. Analyze faces via Apple Vision to pick sharpest best-framed in-point & compute face-safe caption zone
  let faceDetectionsUsed = 0;
  const faceYValues: number[] = [];
  const chosenInPoints = new Map<string, number>();

  for (const asset of sourceAssets) {
    if (asset.kind === 'video' && options.visionBinPath && fs.existsSync(options.visionBinPath)) {
      try {
        const track = await runAppleVisionFaceTrack(asset, options.cacheDir, options.visionBinPath);
        if (track.points.length > 0) {
          faceDetectionsUsed++;
          // Pick the point with highest confidence * face size that still leaves enough tail duration
          const maxStart = Math.max(0, asset.durationUs - slotDurUs);
          const bestPt = track.points
            .filter((p) => p.timeUs <= maxStart + 500_000)
            .sort((a, b) => b.confidence * b.width * b.height - a.confidence * a.width * a.height)[0] ?? track.points[0]!;
          chosenInPoints.set(asset.id, Math.max(0, Math.min(maxStart, bestPt.timeUs - 200_000)));
          const avgY = track.points.reduce((s, p) => s + p.centerY, 0) / track.points.length;
          faceYValues.push(avgY);
        }
      } catch {
        // Fallback to center-biased start
      }
    }
  }

  const avgFaceY = faceYValues.length > 0 ? faceYValues.reduce((a, b) => a + b, 0) / faceYValues.length : null;
  const faceSafeCaptionY = computeFaceSafeCaptionY(avgFaceY);

  // 5. Ensure tracks exist & assemble beat-synced timeline
  const videoTrack = next.tracks.find((t) => t.type === 'video') ?? next.tracks[0]!;
  const textTrack = next.tracks.find((t) => t.type === 'text') ?? videoTrack;
  const audioTrack = next.tracks.find((t) => t.type === 'audio') ?? videoTrack;

  // Clear existing main video clips before laying down the parametric template assembly
  for (const [cid, c] of Object.entries(next.clips)) {
    if (c.trackId === videoTrack.id) delete next.clips[cid];
  }

  const targetUs = options.targetDurationSec ? Math.round(options.targetDurationSec * US_PER_SEC) : null;
  let cursorUs = 0;
  let clipsCreated = 0;

  for (let i = 0; i < sourceAssets.length; i++) {
    const asset = sourceAssets[i]!;
    const naturalDur = asset.kind === 'image' ? slotDurUs : Math.min(asset.durationUs, slotDurUs);
    const clipDur = targetUs ? Math.min(naturalDur, Math.max(600_000, targetUs - cursorUs)) : Math.max(800_000, naturalDur);
    if (targetUs && cursorUs >= targetUs) break;

    const srcStart = chosenInPoints.get(asset.id) ?? 0;
    const cid = `st_clip_${Date.now()}_${i}`;
    const cg = createDefaultColorGrade();
    if (lutPreset) {
      cg.lutId = lutPreset.id;
      cg.lutName = lutPreset.title;
      cg.lutIntensity = 0.72;
    }

    const clip: Clip = {
      id: cid,
      trackId: videoTrack.id,
      assetId: asset.id,
      kind: asset.kind === 'image' ? 'image' : 'video',
      name: asset.name,
      timelineStartUs: cursorUs,
      durationUs: clipDur,
      sourceStartUs: Math.min(srcStart, Math.max(0, asset.durationUs - clipDur)),
      sourceDurationUs: clipDur,
      locked: false,
      disabled: false,
      transform: { ...createDefaultTransform(), fillMode: 'cover' },
      colorGrade: cg,
      chromaKey: createDefaultChromaKey(),
      mask: createDefaultMask(),
      speed: createDefaultSpeed(),
      audio: createDefaultAudioState(),
      keyframes: {},
      effects: [],
      transitionIn:
        i > 0
          ? {
              id: `tr_st_${i}`,
              name: cfg.transitionType,
              type: cfg.transitionType,
              durationUs: Math.min(cfg.transitionDurUs, Math.floor(clipDur / 3)),
              easing: 'expoOut',
            }
          : null,
      aiMattingEnabled: false,
      autoReframeEnabled: false,
      animation: i === 0 ? { in: 'zoom_in', inDurationUs: 380_000 } : undefined,
    };
    next.clips[cid] = clip;
    cursorUs += clipDur;
    clipsCreated++;
  }

  // 6. Place face-safe Hook title / Karaoke text overlay in opening 3s
  const hookTitle = (options.hookText || options.title || next.name || 'Smart Template Cut').trim();
  const hookDurUs = Math.min(cursorUs, 3_000_000);
  const hookWords = hookTitle.split(/\s+/).filter(Boolean);
  const perWordUs = Math.max(120_000, Math.floor(hookDurUs / Math.max(1, hookWords.length)));
  const txtId = `st_hook_${Date.now()}`;
  next.clips[txtId] = {
    id: txtId,
    trackId: textTrack.id,
    assetId: null,
    kind: 'text',
    name: `Hook: ${hookTitle.slice(0, 28)}`,
    timelineStartUs: 0,
    durationUs: hookDurUs,
    sourceStartUs: 0,
    sourceDurationUs: hookDurUs,
    locked: false,
    disabled: false,
    transform: { ...createDefaultTransform(), x: 0, y: faceSafeCaptionY },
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
      text: hookTitle,
      fontFamily: 'Inter, SF Pro Display, sans-serif',
      fontSize: 60,
      fontWeight: 800,
      italic: false,
      color: '#FFFFFF',
      strokeColor: '#000000',
      strokeWidth: 4,
      backgroundColor: 'rgba(15, 23, 42, 0.55)',
      backgroundRadius: 14,
      backgroundPadding: 14,
      shadowColor: 'rgba(0,0,0,0.75)',
      shadowBlur: 10,
      shadowOffsetX: 0,
      shadowOffsetY: 3,
      align: 'center',
      letterSpacing: 0,
      lineHeight: 1.24,
      karaokeEnabled: true,
      karaokeActiveColor: cfg.accentColor,
      karaokePreset: cfg.karaokePreset,
      animationIn: 'pop',
      animationOut: 'fade',
      animationLoop: 'none',
      autoEmoji: true,
      autoKeywordHighlight: true,
      wordPopSpring: true,
      words: hookWords.map((w, wi) => ({
        text: w,
        startUs: wi * perWordUs,
        endUs: wi === hookWords.length - 1 ? hookDurUs : (wi + 1) * perWordUs,
      })),
    },
  };

  // 7. Add beat-synced music bed with Auto-Ducking
  let musicApplied: string | null = null;
  if (musicPreset) {
    const musicFile = path.join(options.presetsAssetsDir, 'audio', 'music', musicPreset.filename);
    if (fs.existsSync(musicFile)) {
      const mAsset = await probeMedia(musicFile, `st_mus_${Date.now()}`);
      mAsset.name = musicPreset.name;
      next.assets[mAsset.id] = mAsset;
      const mClipId = `st_mus_clip_${Date.now()}`;
      const mDur = Math.min(cursorUs, mAsset.durationUs);
      next.clips[mClipId] = {
        id: mClipId,
        trackId: audioTrack.id,
        assetId: mAsset.id,
        kind: 'audio',
        name: musicPreset.name,
        timelineStartUs: 0,
        durationUs: mDur,
        sourceStartUs: 0,
        sourceDurationUs: mDur,
        locked: false,
        disabled: false,
        transform: createDefaultTransform(),
        colorGrade: createDefaultColorGrade(),
        chromaKey: createDefaultChromaKey(),
        mask: createDefaultMask(),
        speed: createDefaultSpeed(),
        audio: {
          ...createDefaultAudioState(),
          volume: 0.35,
          fadeInUs: 300_000,
          fadeOutUs: 800_000,
          autoDucking: true,
          duckAmountDb: -12,
        },
        keyframes: {},
        effects: [],
        aiMattingEnabled: false,
        autoReframeEnabled: false,
      };
      musicApplied = musicPreset.id;
    }
  }

  // Add beat markers for visual alignment
  for (let bt = 0, idx = 0; bt < cursorUs && idx < 48; bt += beatDurUs, idx++) {
    next.markers.push({
      id: `beat_st_${idx}_${bt}`,
      timeUs: bt,
      label: `Beat ${idx + 1}`,
      color: '#22D3EE',
      kind: 'beat',
    });
  }

  // 8. Optional Studio Voice Isolation + Auto-Ducking polish
  if (options.enableVoiceIsolation !== false) {
    const enhanced = await applyProAudioEnhancement(next, {
      voiceIsolation: true,
      autoDucking: true,
      duckAmountDb: -12,
      loudnessTargetLufs: -14,
    });
    next = enhanced.project;
  }

  next.updatedAt = Date.now();
  return {
    project: next,
    recipe,
    clipsCreated,
    bpmUsed: bpm,
    faceSafeCaptionY,
    faceDetectionsUsed,
    lutApplied: lutPreset?.id ?? null,
    musicApplied,
  };
}
