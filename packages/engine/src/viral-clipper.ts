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
  projectRequiresWysiwyg,
  type BrandKitRecord,
  type KeyframePoint,
  type MediaAsset,
  type Project,
  type TranscriptSegment,
  type WordTimestamp,
} from '@t-capcut/schema';
import {
  AUDIO_BY_ID,
  DEMO_SCENES_CATALOG,
  STOCK_MEDIA_CATALOG,
  TEXT_CATALOG,
  applyBrandKitToProject,
  buildTextStyleFromPreset,
} from '@t-capcut/presets';
import {
  detectBeats,
  detectScenes,
  runAppleVisionActiveSpeakerTrack,
  runAppleVisionFaceTrack,
  transcribeMedia,
  type FaceTrackResult,
} from './ai.js';
import { buildLlmRequestSpec, extractJsonObject, extractLlmResponseText, type ChatCutLlmConfig } from './chatcut.js';
import type { ProjectDatabase } from './db.js';
import { exportProject, type ExportResult } from './exporter.js';
import { probeMedia } from './media.js';

export interface ViralClipCandidate {
  id: string;
  startUs: number;
  endUs: number;
  durationSec: number;
  viralityScore: number; // 0..100
  breakdown: {
    hookScore: number;
    pacingScore: number;
    emotionScore: number;
    payoffScore: number;
  };
  title: string;
  hookOverlay: string;
  reason: string;
  transcriptText: string;
  brollKeywords: string[];
  words: WordTimestamp[];
}

export interface ViralClipperAnalyzeOptions {
  asset: MediaAsset;
  tempDir: string;
  modelsDir: string;
  visionBinPath?: string | null;
  language?: string;
  targetCount?: number; // 1..12, default 6
  minDurationSec?: number; // default 15 (auto-adapts to shorter videos)
  maxDurationSec?: number; // default 60
  llmConfig?: ChatCutLlmConfig | null;
  fetchImpl?: typeof fetch;
}

export interface ViralClipperGenerateOptions extends ViralClipperAnalyzeOptions {
  db: ProjectDatabase;
  dataDir: string;
  cacheDir: string;
  exportsDir: string;
  lutsDir: string;
  presetsAssetsDir: string;
  selectedCandidateIds?: string[];
  candidates?: ViralClipCandidate[];
  captionPresetId?: string;
  addBroll?: boolean;
  brollAssets?: MediaAsset[];
  musicId?: string | null;
  brandKit?: BrandKitRecord | null;
  activeSpeakerTracking?: boolean;
  autoExport?: boolean;
  exportCodec?: 'h264' | 'hevc' | 'prores';
  onProjectCreated?: (project: Project) => void;
  onAssetRegistered?: (asset: MediaAsset) => void;
  renderProjectHeadless?: (
    project: Project,
    options: {
      outputPath?: string;
      codec?: 'h264' | 'hevc' | 'prores';
      fps?: number;
      burnSubtitles?: boolean;
      loudnorm?: boolean;
      preferWebCodecs?: boolean;
    }
  ) => Promise<ExportResult>;
}

export interface GeneratedShortItem {
  candidateId: string;
  projectId: string;
  projectName: string;
  viralityScore: number;
  startSec: number;
  endSec: number;
  speakerKeyframesCount: number;
  captionClipsCount: number;
  brollClipsCount: number;
  exportResult?: ExportResult;
}

const HOOK_PATTERNS = [
  /bí quyết|bí mật|sai lầm|đừng bao giờ|sự thật|cảnh báo|chỉ mất|tiết kiệm|tăng gấp|triệu view|viral|hack|top \d+|3 cách|5 cách|tại sao|làm sao/i,
  /\b(secret|mistake|never|truth|warning|stop|why|how to|top \d+|viral|million|crazy|insane|biggest|nobody tells)\b/i,
  /[?!]{1,3}/,
];

const EMOTION_PATTERNS = [
  /bất ngờ|sốc|khủng khiếp|tuyệt vời|đỉnh cao|thất bại|thành công|kiếm tiền|đầu tư|hối hận|thay đổi cuộc đời|cực kỳ/i,
  /\b(shocking|amazing|unbelievable|failed|million|changed my life|regret|insane|massive|breakthrough)\b/i,
];

function extractKeywords(text: string): string[] {
  const stop = new Set(['và', 'là', 'của', 'cho', 'trong', 'một', 'những', 'các', 'này', 'với', 'khi', 'nhưng', 'the', 'and', 'for', 'that', 'this', 'with', 'you', 'your']);
  const tokens = text
    .toLowerCase()
    .replace(/[^\p{L}\p{N}\s]/gu, ' ')
    .split(/\s+/)
    .filter((w) => w.length >= 4 && !stop.has(w));
  return Array.from(new Set(tokens)).slice(0, 4);
}

function buildTranscriptWindows(
  segments: TranscriptSegment[],
  totalDurationUs: number,
  minDurSec: number,
  maxDurSec: number,
  targetCount: number
): Array<{ startUs: number; endUs: number; text: string; words: WordTimestamp[] }> {
  const totalSec = Math.max(1, totalDurationUs / US_PER_SEC);
  const effMinSec = Math.min(minDurSec, Math.max(2, totalSec * 0.3));
  const effMaxSec = Math.min(maxDurSec, Math.max(effMinSec + 1, totalSec));

  const windows: Array<{ startUs: number; endUs: number; text: string; words: WordTimestamp[] }> = [];

  if (segments.length > 0) {
    for (let i = 0; i < segments.length; i++) {
      const startUs = segments[i]!.startUs;
      let endUs = segments[i]!.endUs;
      const texts: string[] = [segments[i]!.text];
      const words: WordTimestamp[] = [...(segments[i]!.words ?? [])];

      let j = i + 1;
      while (j < segments.length && (segments[j]!.endUs - startUs) / US_PER_SEC <= effMaxSec) {
        endUs = segments[j]!.endUs;
        texts.push(segments[j]!.text);
        words.push(...(segments[j]!.words ?? []));
        if ((endUs - startUs) / US_PER_SEC >= effMinSec) {
          windows.push({ startUs, endUs, text: texts.join(' ').trim(), words: [...words] });
        }
        j++;
      }
      if ((endUs - startUs) / US_PER_SEC >= Math.max(1.5, effMinSec * 0.6)) {
        windows.push({ startUs, endUs, text: texts.join(' ').trim(), words });
      }
    }
  }

  // Fallback sliding windows if transcript had too few/short segments (e.g. short video or music-only)
  if (windows.length < targetCount) {
    const stepCount = Math.max(targetCount, Math.min(12, Math.ceil(totalSec / Math.max(3, effMinSec))));
    const winLenUs = Math.round(Math.min(totalDurationUs, Math.max(effMinSec, Math.min(effMaxSec, totalSec / Math.max(1, Math.min(3, stepCount)))) * US_PER_SEC));
    const strideUs = stepCount > 1 ? Math.max(500_000, Math.floor((totalDurationUs - winLenUs) / Math.max(1, stepCount - 1))) : totalDurationUs;
    for (let k = 0; k < stepCount; k++) {
      const s = Math.min(Math.max(0, totalDurationUs - winLenUs), k * strideUs);
      const e = Math.min(totalDurationUs, s + winLenUs);
      const segsIn = segments.filter((sg) => sg.startUs < e && sg.endUs > s);
      const words = segsIn.flatMap((sg) => (sg.words ?? []).filter((w) => w.startUs >= s && w.endUs <= e));
      const text = segsIn.map((sg) => sg.text).join(' ').trim() || `Highlight #${k + 1} (${(s / US_PER_SEC).toFixed(1)}s)`;
      windows.push({ startUs: s, endUs: e, text, words });
      if (e >= totalDurationUs) break;
    }
  }

  return windows;
}

function scoreWindowOffline(
  win: { startUs: number; endUs: number; text: string; words: WordTimestamp[] },
  scenesUs: number[],
  beatsUs: number[],
  idx: number
): ViralClipCandidate {
  const durSec = Math.max(1, (win.endUs - win.startUs) / US_PER_SEC);
  const openingText = win.text.slice(0, 140);
  const hookHits = HOOK_PATTERNS.reduce((acc, re) => acc + (re.test(openingText) ? 1 : 0), 0);
  const emotionHits = EMOTION_PATTERNS.reduce((acc, re) => acc + (re.test(win.text) ? 1 : 0), 0);

  const wordCount = Math.max(win.words.length, win.text.split(/\s+/).filter(Boolean).length);
  const wps = wordCount / durSec;
  const spanScenes = scenesUs.filter((s) => s >= win.startUs && s <= win.endUs).length;
  const spanBeats = beatsUs.filter((b) => b >= win.startUs && b <= win.endUs).length;

  const hookScore = Math.min(100, Math.round(58 + hookHits * 15 + (openingText.includes('?') ? 8 : 0) + (idx === 0 ? 4 : 0)));
  const pacingScore = Math.min(100, Math.round(55 + Math.min(25, wps * 8) + Math.min(15, spanScenes * 4) + Math.min(10, spanBeats)));
  const emotionScore = Math.min(100, Math.round(56 + emotionHits * 18 + (/[!]/g.test(win.text) ? 8 : 0)));
  const idealDurBonus = durSec >= 18 && durSec <= 58 ? 16 : 6;
  const payoffScore = Math.min(100, Math.round(62 + idealDurBonus + (/[.!]$/.test(win.text.trim()) ? 10 : 0)));

  const viralityScore = Math.min(
    99,
    Math.max(45, Math.round(hookScore * 0.38 + pacingScore * 0.24 + emotionScore * 0.22 + payoffScore * 0.16))
  );

  const firstSentence = win.text.split(/[.!?\n]/)[0]?.trim() || `Viral Clip #${idx + 1}`;
  const cleanTitle = firstSentence.slice(0, 52);
  const hookOverlay = cleanTitle.toUpperCase().slice(0, 38);

  const reasonParts: string[] = [];
  if (hookHits > 0) reasonParts.push('Mở đầu Hook mạnh');
  if (wps >= 2.2) reasonParts.push(`Nhịp nói cuốn (${wps.toFixed(1)} từ/giây)`);
  if (spanScenes >= 2) reasonParts.push(`${spanScenes} chuyển cảnh động`);
  if (emotionHits > 0) reasonParts.push('Cao trào cảm xúc rõ nét');
  if (reasonParts.length === 0) reasonParts.push('Mạch nội dung trọn vẹn, dễ giữ chân 9:16');

  return {
    id: `vclip_${idx}_${Math.round(win.startUs / 1000)}`,
    startUs: win.startUs,
    endUs: win.endUs,
    durationSec: Number(durSec.toFixed(1)),
    viralityScore,
    breakdown: { hookScore, pacingScore, emotionScore, payoffScore },
    title: cleanTitle,
    hookOverlay,
    reason: reasonParts.join(' · '),
    transcriptText: win.text,
    brollKeywords: extractKeywords(win.text),
    words: win.words,
  };
}

async function refineCandidatesWithLlm(
  candidates: ViralClipCandidate[],
  targetCount: number,
  llmConfig: ChatCutLlmConfig,
  fetchImpl?: typeof fetch
): Promise<ViralClipCandidate[] | null> {
  const compactList = candidates.slice(0, 18).map((c) => ({
    id: c.id,
    startSec: Number((c.startUs / US_PER_SEC).toFixed(1)),
    endSec: Number((c.endUs / US_PER_SEC).toFixed(1)),
    text: c.transcriptText.slice(0, 320),
  }));

  const sysPrompt =
    'You are an elite OpusClip / TikTok Viral Shorts producer. Score the transcript windows and pick the most viral self-contained Shorts clips. ' +
    'Return strict JSON: {"clips":[{"id":"...","viralityScore":0-100,"title":"punchy title","hookOverlay":"SHORT UPPERCASE HOOK","reason":"why viral","brollKeywords":["kw1","kw2"]}]}';
  const userPrompt = `Pick top ${targetCount} non-overlapping viral clips from these candidates:\n${JSON.stringify(compactList)}`;
  const spec = buildLlmRequestSpec(llmConfig, sysPrompt, userPrompt);
  if (!spec) return null;

  try {
    const fn = fetchImpl ?? fetch;
    const res = await fn(spec.url, {
      method: 'POST',
      headers: spec.headers,
      body: JSON.stringify(spec.body),
    });
    if (!res.ok) return null;
    const raw = await res.json();
    const txt = extractLlmResponseText(llmConfig.provider, raw);
    const parsed = JSON.parse(extractJsonObject(txt)) as {
      clips?: Array<{
        id: string;
        viralityScore?: number;
        title?: string;
        hookOverlay?: string;
        reason?: string;
        brollKeywords?: string[];
      }>;
    };
    if (!Array.isArray(parsed.clips) || parsed.clips.length === 0) return null;
    const byId = new Map(candidates.map((c) => [c.id, c]));
    const refined: ViralClipCandidate[] = [];
    for (const item of parsed.clips) {
      const base = byId.get(item.id);
      if (!base) continue;
      refined.push({
        ...base,
        viralityScore: Math.min(100, Math.max(1, Math.round(item.viralityScore ?? base.viralityScore))),
        title: item.title?.trim() || base.title,
        hookOverlay: item.hookOverlay?.trim().slice(0, 42) || base.hookOverlay,
        reason: item.reason?.trim() || base.reason,
        brollKeywords: Array.isArray(item.brollKeywords) && item.brollKeywords.length > 0 ? item.brollKeywords : base.brollKeywords,
      });
    }
    return refined.length > 0 ? refined : null;
  } catch {
    return null;
  }
}

/**
 * Step 1 of Long-to-Shorts Viral Clipper:
 * Runs ASR word-level transcription (if missing), detects scenes & beats, scores Virality Hooks
 * (BYOK LLM or deterministic offline scorer), and returns 5-10 ranked non-overlapping Shorts candidates.
 */
export async function analyzeLongVideoForViralClips(opts: ViralClipperAnalyzeOptions): Promise<{
  asrEngine: string;
  transcriptSegments: TranscriptSegment[];
  scorerUsed: string;
  candidates: ViralClipCandidate[];
}> {
  const targetCount = Math.min(12, Math.max(1, opts.targetCount ?? 6));
  const minDurSec = Math.max(2, opts.minDurationSec ?? 18);
  const maxDurSec = Math.max(minDurSec + 2, opts.maxDurationSec ?? 60);

  let asrEngine = 'cached-transcript';
  let segments = opts.asset.transcript ?? [];
  if (segments.length === 0) {
    const tx = await transcribeMedia(
      opts.asset,
      opts.tempDir,
      opts.modelsDir,
      opts.language ?? 'vi',
      opts.visionBinPath
    );
    asrEngine = tx.engine;
    segments = tx.segments;
  }

  const [scenesUs, beatsUs] = await Promise.all([
    opts.asset.kind === 'video' ? opts.asset.scenesUs ?? detectScenes(opts.asset.sourcePath).catch(() => []) : Promise.resolve([]),
    opts.asset.hasAudio ? opts.asset.beatsUs ?? detectBeats(opts.asset.sourcePath, opts.tempDir).catch(() => []) : Promise.resolve([]),
  ]);

  const rawWindows = buildTranscriptWindows(segments, opts.asset.durationUs, minDurSec, maxDurSec, targetCount);
  const allScored = rawWindows.map((w, idx) => scoreWindowOffline(w, scenesUs, beatsUs, idx));
  allScored.sort((a, b) => b.viralityScore - a.viralityScore);

  // Deduplicate overlapping windows while keeping diverse peaks
  const nonOverlapping: ViralClipCandidate[] = [];
  for (const cand of allScored) {
    const overlaps = nonOverlapping.some((p) => {
      const ov = Math.min(p.endUs, cand.endUs) - Math.max(p.startUs, cand.startUs);
      const shortest = Math.max(1, Math.min(p.endUs - p.startUs, cand.endUs - cand.startUs));
      return ov / shortest > 0.35;
    });
    if (!overlaps) {
      nonOverlapping.push(cand);
      if (nonOverlapping.length >= Math.max(targetCount * 2, 10)) break;
    }
  }
  const pool = nonOverlapping.length > 0 ? nonOverlapping : allScored.slice(0, targetCount);

  let scorerUsed = 'offline-virality-heuristic';
  let finalCandidates = pool.slice(0, targetCount);

  if (opts.llmConfig) {
    const llmPicked = await refineCandidatesWithLlm(pool, targetCount, opts.llmConfig, opts.fetchImpl);
    if (llmPicked && llmPicked.length > 0) {
      scorerUsed = `llm:${opts.llmConfig.provider}`;
      finalCandidates = llmPicked.slice(0, targetCount);
    }
  }

  finalCandidates.sort((a, b) => b.viralityScore - a.viralityScore);
  return {
    asrEngine,
    transcriptSegments: segments,
    scorerUsed,
    candidates: finalCandidates,
  };
}

function buildActiveSpeakerKeyframes(
  track: FaceTrackResult,
  clipStartUs: number,
  clipDurationUs: number
): KeyframePoint[] {
  const pts = track.points.filter((p) => p.timeUs >= clipStartUs - 250_000 && p.timeUs <= clipStartUs + clipDurationUs + 250_000);
  if (pts.length === 0) return [];

  // Smooth EMA on centerX and map normalized [0..1] face X to canvas pan offset [-0.42..+0.42]
  const kfs: KeyframePoint[] = [];
  let smoothedX = pts[0]!.centerX;
  const alpha = 0.38;
  let lastPushedVal: number | null = null;

  for (let i = 0; i < pts.length; i++) {
    const p = pts[i]!;
    // Snap faster on speaker switch (jump > 0.22), smooth otherwise
    smoothedX = Math.abs(p.centerX - smoothedX) > 0.22 ? p.centerX : smoothedX + (p.centerX - smoothedX) * alpha;
    const panX = Math.max(-0.45, Math.min(0.45, Number(((0.5 - smoothedX) * 1.15).toFixed(3))));
    const localUs = Math.max(0, Math.min(clipDurationUs, p.timeUs - clipStartUs));

    if (lastPushedVal === null || Math.abs(panX - lastPushedVal) >= 0.025 || i === pts.length - 1) {
      kfs.push({
        id: `ast_x_${i}_${localUs}`,
        timeUs: localUs,
        value: panX,
        easing: Math.abs(panX - (lastPushedVal ?? panX)) > 0.16 ? [0.16, 1, 0.3, 1] : [0.42, 0, 0.58, 1],
      });
      lastPushedVal = panX;
    }
  }
  return kfs;
}

function groupWordsIntoKaraokeLines(words: WordTimestamp[], maxWordsPerLine = 4): Array<{ startUs: number; endUs: number; words: WordTimestamp[] }> {
  const lines: Array<{ startUs: number; endUs: number; words: WordTimestamp[] }> = [];
  let buf: WordTimestamp[] = [];
  for (const w of words) {
    const prev = buf[buf.length - 1];
    if (buf.length > 0 && (buf.length >= maxWordsPerLine || (prev && w.startUs - prev.endUs > 650_000))) {
      lines.push({ startUs: buf[0]!.startUs, endUs: buf[buf.length - 1]!.endUs, words: buf });
      buf = [];
    }
    buf.push(w);
  }
  if (buf.length > 0) {
    lines.push({ startUs: buf[0]!.startUs, endUs: buf[buf.length - 1]!.endUs, words: buf });
  }
  return lines;
}

/**
 * Step 2 of Long-to-Shorts Viral Clipper:
 * Generates 9:16 Shorts projects with Apple Vision Active Speaker Tracking keyframes,
 * CapCut Karaoke word-synced captions, Hook title banner, optional B-roll cutaways,
 * Brand Kit styling, and optional batch export!
 */
export async function generateViralShortsBatch(opts: ViralClipperGenerateOptions): Promise<{
  asrEngine: string;
  scorerUsed: string;
  shorts: GeneratedShortItem[];
}> {
  let asrEngine = 'provided';
  let scorerUsed = 'provided';
  let candidates = opts.candidates ?? [];

  if (candidates.length === 0) {
    const analysis = await analyzeLongVideoForViralClips(opts);
    asrEngine = analysis.asrEngine;
    scorerUsed = analysis.scorerUsed;
    candidates = analysis.candidates;
  }

  const picked =
    opts.selectedCandidateIds && opts.selectedCandidateIds.length > 0
      ? candidates.filter((c) => opts.selectedCandidateIds!.includes(c.id))
      : candidates;

  const captionPreset =
    TEXT_CATALOG.find((t) => t.id === (opts.captionPresetId || 'krk_hormozi')) ?? TEXT_CATALOG[0]!;
  const hookPreset =
    TEXT_CATALOG.find((t) => t.id === 'ttl_hook_hook') ?? TEXT_CATALOG[0]!;

  // Prepare B-roll asset pool if addBroll enabled
  const brollPool: MediaAsset[] = [...(opts.brollAssets ?? [])];
  if (opts.addBroll !== false && brollPool.length === 0) {
    for (const demo of DEMO_SCENES_CATALOG.slice(0, 3)) {
      const fp = path.join(opts.presetsAssetsDir, 'demo', demo.filename);
      if (fs.existsSync(fp)) {
        const asset = await probeMedia(fp, `broll_vc_${demo.id}`).catch(() => null);
        if (asset) {
          brollPool.push(asset);
          opts.onAssetRegistered?.(asset);
        }
      }
    }
    if (brollPool.length === 0) {
      for (const stk of STOCK_MEDIA_CATALOG.slice(0, 3)) {
        const fp = path.join(opts.presetsAssetsDir, 'stock', stk.filename);
        if (fs.existsSync(fp)) {
          const asset = await probeMedia(fp, `broll_vc_${stk.id}`).catch(() => null);
          if (asset) {
            brollPool.push(asset);
            opts.onAssetRegistered?.(asset);
          }
        }
      }
    }
  }

  const dims916 = ASPECT_RATIO_DIMENSIONS['9:16'];
  const shorts: GeneratedShortItem[] = [];

  for (let idx = 0; idx < picked.length; idx++) {
    const cand = picked[idx]!;
    const stamp = Date.now() + idx;
    const projId = `short_${stamp}_${idx + 1}`;
    const projName = `Short #${idx + 1} (${cand.viralityScore}pt) · ${cand.title.slice(0, 28)}`;

    const project = createEmptyProject(projId, projName);
    project.settings.aspectRatio = '9:16';
    project.settings.width = dims916.width;
    project.settings.height = dims916.height;
    project.settings.fps = Math.round(opts.asset.fps || 30);
    project.assets[opts.asset.id] = opts.asset;

    const mainTrack = project.tracks.find((t) => t.isMain) ?? project.tracks[0]!;
    const overlayTrack = project.tracks.find((t) => t.type === 'overlay') ?? mainTrack;
    const textTrack = project.tracks.find((t) => t.type === 'text') ?? mainTrack;
    const audioTrack = project.tracks.find((t) => t.type === 'audio') ?? mainTrack;

    const clipDurUs = Math.max(1_000_000, cand.endUs - cand.startUs);

    // Active Speaker Tracking (Apple Vision VNDetectFaceLandmarksRequest on this window)
    let speakerKeyframes: KeyframePoint[] = [];
    if (opts.activeSpeakerTracking !== false && opts.visionBinPath && fs.existsSync(opts.visionBinPath) && opts.asset.kind === 'video') {
      try {
        const trackRes = await runAppleVisionActiveSpeakerTrack(opts.asset, opts.cacheDir, opts.visionBinPath, {
          startSec: cand.startUs / US_PER_SEC,
          endSec: cand.endUs / US_PER_SEC,
          intervalSec: 0.25,
        });
        speakerKeyframes = buildActiveSpeakerKeyframes(trackRes, cand.startUs, clipDurUs);
      } catch {
        try {
          const fallbackTrack = await runAppleVisionFaceTrack(opts.asset, opts.cacheDir, opts.visionBinPath);
          speakerKeyframes = buildActiveSpeakerKeyframes(fallbackTrack, cand.startUs, clipDurUs);
        } catch {
          // Non-fatal: center cover crop still looks clean
        }
      }
    }

    const mainClipId = `vc_main_${stamp}`;
    project.clips[mainClipId] = {
      id: mainClipId,
      trackId: mainTrack.id,
      assetId: opts.asset.id,
      kind: 'video',
      name: cand.title,
      timelineStartUs: 0,
      durationUs: clipDurUs,
      sourceStartUs: cand.startUs,
      sourceDurationUs: clipDurUs,
      locked: false,
      disabled: false,
      transform: { ...createDefaultTransform(), fillMode: 'cover' },
      colorGrade: createDefaultColorGrade(),
      chromaKey: createDefaultChromaKey(),
      mask: createDefaultMask(),
      speed: createDefaultSpeed(),
      audio: { ...createDefaultAudioState(), voicePreset: 'podcast', compressorEnabled: true },
      keyframes: speakerKeyframes.length > 0 ? { x: speakerKeyframes } : {},
      effects: [],
      aiMattingEnabled: false,
      autoReframeEnabled: speakerKeyframes.length > 0,
    };

    // Opening 2.6s Viral Hook Title Banner
    const hookDurUs = Math.min(2_600_000, Math.round(clipDurUs * 0.45));
    const hookClipId = `vc_hook_${stamp}`;
    const hookStyle = buildTextStyleFromPreset(hookPreset, cand.hookOverlay);
    hookStyle.karaokeEnabled = false;
    project.clips[hookClipId] = {
      id: hookClipId,
      trackId: textTrack.id,
      assetId: null,
      kind: 'text',
      name: `Hook: ${cand.hookOverlay.slice(0, 20)}`,
      timelineStartUs: 0,
      durationUs: hookDurUs,
      sourceStartUs: 0,
      sourceDurationUs: hookDurUs,
      locked: false,
      disabled: false,
      transform: { ...createDefaultTransform(), y: -0.34 },
      colorGrade: createDefaultColorGrade(),
      chromaKey: createDefaultChromaKey(),
      mask: createDefaultMask(),
      speed: createDefaultSpeed(),
      audio: createDefaultAudioState(),
      keyframes: {},
      text: hookStyle,
      effects: [],
      aiMattingEnabled: false,
      autoReframeEnabled: false,
    };

    // Word-synced CapCut Karaoke captions rebased to clip timeline (0..clipDurUs)
    const rawWords =
      cand.words.length > 0
        ? cand.words.map((w) => ({
            text: w.text,
            startUs: Math.max(0, w.startUs - cand.startUs),
            endUs: Math.min(clipDurUs, Math.max(50_000, w.endUs - cand.startUs)),
          }))
        : cand.transcriptText
            .split(/\s+/)
            .filter(Boolean)
            .map((w, wi, arr) => {
              const step = Math.max(120_000, Math.floor(clipDurUs / Math.max(1, arr.length)));
              return { text: w, startUs: wi * step, endUs: Math.min(clipDurUs, (wi + 1) * step) };
            });

    const karaokeLines = groupWordsIntoKaraokeLines(rawWords, 4);
    let captionClipsCount = 0;
    karaokeLines.forEach((line, li) => {
      const lineDur = Math.max(350_000, line.endUs - line.startUs);
      const lineText = line.words.map((w) => w.text).join(' ');
      const style = buildTextStyleFromPreset(captionPreset, lineText);
      style.karaokeEnabled = true;
      style.words = line.words;
      const cid = `vc_krk_${stamp}_${li}`;
      project.clips[cid] = {
        id: cid,
        trackId: textTrack.id,
        assetId: null,
        kind: 'text',
        name: `Karaoke #${li + 1}`,
        timelineStartUs: line.startUs,
        durationUs: lineDur,
        sourceStartUs: 0,
        sourceDurationUs: lineDur,
        locked: false,
        disabled: false,
        transform: { ...createDefaultTransform(), y: 0.28 },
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
      captionClipsCount++;
    });

    // Optional B-roll cutaway overlays at ~38% and ~72% of the clip
    let brollClipsCount = 0;
    if (opts.addBroll !== false && brollPool.length > 0 && clipDurUs >= 4_500_000) {
      const slots = clipDurUs >= 12_000_000 ? [0.36, 0.7] : [0.45];
      slots.forEach((frac, bi) => {
        const broll = brollPool[(idx + bi) % brollPool.length]!;
        project.assets[broll.id] = broll;
        const bStart = Math.round(clipDurUs * frac);
        const bDur = Math.min(2_400_000, Math.max(1_200_000, broll.durationUs || 2_000_000), clipDurUs - bStart);
        if (bDur < 800_000) return;
        const bid = `vc_broll_${stamp}_${bi}`;
        project.clips[bid] = {
          id: bid,
          trackId: overlayTrack.id,
          assetId: broll.id,
          kind: broll.kind === 'image' ? 'image' : 'video',
          name: `B-Roll: ${broll.name}`,
          timelineStartUs: bStart,
          durationUs: bDur,
          sourceStartUs: 0,
          sourceDurationUs: bDur,
          locked: false,
          disabled: false,
          transform: { ...createDefaultTransform(), fillMode: 'cover', scaleX: 1.04, scaleY: 1.04 },
          colorGrade: createDefaultColorGrade(),
          chromaKey: createDefaultChromaKey(),
          mask: createDefaultMask(),
          speed: createDefaultSpeed(),
          audio: { ...createDefaultAudioState(), muted: true, volume: 0 },
          keyframes: {},
          transitionIn: { id: `vc_tr_${stamp}_${bi}`, name: 'Dissolve', type: 'dissolve', durationUs: 250_000 },
          effects: [],
          aiMattingEnabled: false,
          autoReframeEnabled: false,
        };
        brollClipsCount++;
      });
    }

    // Optional auto-ducked BGM bed
    if (opts.musicId) {
      const musicPreset = AUDIO_BY_ID[opts.musicId];
      if (musicPreset) {
        const mPath = path.join(opts.presetsAssetsDir, 'audio', musicPreset.filename);
        if (fs.existsSync(mPath)) {
          const stat = fs.statSync(mPath);
          const mAsset: MediaAsset = {
            id: `mus_vc_${musicPreset.id}`,
            name: musicPreset.name,
            kind: 'audio',
            sourcePath: mPath,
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
          project.assets[mAsset.id] = mAsset;
          opts.onAssetRegistered?.(mAsset);
          const mDur = Math.min(clipDurUs, mAsset.durationUs);
          const mid = `vc_mus_${stamp}`;
          project.clips[mid] = {
            id: mid,
            trackId: audioTrack.id,
            assetId: mAsset.id,
            kind: 'audio',
            name: `BGM: ${musicPreset.name}`,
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
            audio: { ...createDefaultAudioState(), volume: 0.22, autoDucking: true, duckAmountDb: -16, fadeInUs: 400_000, fadeOutUs: 700_000 },
            keyframes: {},
            effects: [],
            aiMattingEnabled: false,
            autoReframeEnabled: false,
          };
        }
      }
    }

    const finalProject = opts.brandKit ? applyBrandKitToProject(project, opts.brandKit).project : project;
    opts.db.createProject(finalProject.id, finalProject.name);
    const savedShort = opts.db.applyProjectSnapshot(finalProject.id, `Viral Clipper Short #${idx + 1} (${cand.viralityScore}pt)`, finalProject);
    opts.onProjectCreated?.(savedShort);

    let exportResult: ExportResult | undefined;
    if (opts.autoExport) {
      fs.mkdirSync(opts.exportsDir, { recursive: true });
      const safeSlug = cand.title.replace(/[^a-zA-Z0-9_-]/g, '_').slice(0, 28) || `short_${idx + 1}`;
      const outPath = path.join(opts.exportsDir, `${safeSlug}_${stamp}.mp4`);
      if (projectRequiresWysiwyg(finalProject).required && opts.renderProjectHeadless) {
        try {
          exportResult = await opts.renderProjectHeadless(finalProject, {
            outputPath: outPath,
            codec: opts.exportCodec ?? 'h264',
            fps: finalProject.settings.fps,
            burnSubtitles: true,
            loudnorm: true,
            preferWebCodecs: true,
          });
        } catch {
          // Fallback to hardware FFmpeg compositor (with animated keyframe pan expression)
        }
      }
      if (!exportResult) {
        exportResult = await exportProject(
          finalProject,
          {
            outputPath: outPath,
            mode: 'hardware',
            codec: opts.exportCodec ?? 'h264',
            fps: finalProject.settings.fps,
            burnSubtitles: true,
            loudnorm: true,
            lutsDir: opts.lutsDir,
            presetsAssetsDir: opts.presetsAssetsDir,
            modelsDir: opts.modelsDir,
          },
          opts.tempDir,
          opts.db
        );
      }
    }

    shorts.push({
      candidateId: cand.id,
      projectId: finalProject.id,
      projectName: finalProject.name,
      viralityScore: cand.viralityScore,
      startSec: Number((cand.startUs / US_PER_SEC).toFixed(2)),
      endSec: Number((cand.endUs / US_PER_SEC).toFixed(2)),
      speakerKeyframesCount: speakerKeyframes.length,
      captionClipsCount,
      brollClipsCount,
      ...(exportResult ? { exportResult } : {}),
    });
  }

  return { asrEngine, scorerUsed, shorts };
}
