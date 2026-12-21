// language: TypeScript, file: packages/engine/src/transcript-edit.ts, runtime: Node.js 22+, target: T-CapCut Engine
import { US_PER_SEC, type Clip, type Microseconds, type Project, type TranscriptSegment } from '@t-capcut/schema';
import { detectSilence, transcribeMedia } from './ai.js';

export interface TranscriptEditWord {
  wordId: string;
  clipId: string;
  assetId: string | null;
  text: string;
  timelineStartUs: Microseconds;
  timelineEndUs: Microseconds;
  sourceStartUs: Microseconds;
  sourceEndUs: Microseconds;
  isFiller: boolean;
  isSilence: boolean;
  confidence?: number;
}

export interface ProjectTranscriptDoc {
  projectId: string;
  language: string;
  totalWords: number;
  fillerCount: number;
  silenceGapCount: number;
  estimatedSavableSec: number;
  words: TranscriptEditWord[];
}

export interface TranscriptCutRange {
  startUs: Microseconds;
  endUs: Microseconds;
  reason: 'word' | 'filler' | 'silence';
}

export interface TranscriptEditResult {
  project: Project;
  removedSpans: TranscriptCutRange[];
  savedDurationSec: number;
  cutCount: number;
  crossfadeMs: number;
}

const TRANSCRIPT_FILLER_RE =
  /^(ờ+|à+|ừm+|ừ+|ơ+|um+|uh+|erm+|hmm+|ah+|kiểu|thì là|kiểu như|like|you know)[.,!?…]*$/i;

export function isFillerToken(raw: string): boolean {
  return TRANSCRIPT_FILLER_RE.test(raw.trim());
}

/**
 * Builds a unified timeline-mapped transcript across the project's primary talking-head clips,
 * enriching with filler-word tags and FFmpeg silence gaps (> minSilenceSec).
 */
export async function buildProjectTranscript(
  project: Project,
  tempDir: string,
  modelsDir: string,
  visionBinPath: string | null,
  options: { language?: string; minSilenceSec?: number; autoTranscribe?: boolean } = {}
): Promise<ProjectTranscriptDoc> {
  const language = options.language ?? 'vi';
  const minSilenceUs = Math.round((options.minSilenceSec ?? 0.35) * US_PER_SEC);
  const autoTranscribe = options.autoTranscribe !== false;

  const mainTrack = project.tracks.find((t) => t.isMain) ?? project.tracks.find((t) => t.type === 'video');
  const mainClips = Object.values(project.clips)
    .filter((c) => (mainTrack ? c.trackId === mainTrack.id : c.kind === 'video') && !c.disabled)
    .sort((a, b) => a.timelineStartUs - b.timelineStartUs);

  const words: TranscriptEditWord[] = [];
  let wordCounter = 0;

  for (const clip of mainClips) {
    const asset = clip.assetId ? project.assets[clip.assetId] : undefined;
    const rate = clip.speed.mode === 'uniform' ? Math.max(0.1, clip.speed.rate || 1) : 1;
    let segments: TranscriptSegment[] = asset?.transcript ?? [];

    if (segments.length === 0 && asset && asset.hasAudio && autoTranscribe) {
      try {
        const res = await transcribeMedia(asset, tempDir, modelsDir, language, visionBinPath);
        segments = res.segments;
        asset.transcript = segments;
      } catch {
        segments = [];
      }
    }

    const clipSrcStart = clip.sourceStartUs;
    const clipSrcEnd = clip.sourceStartUs + clip.sourceDurationUs;

    // 1. Add spoken words mapped onto exact timeline coordinates
    const clipWords: TranscriptEditWord[] = [];
    for (const seg of segments) {
      const segWords =
        seg.words && seg.words.length > 0
          ? seg.words
          : seg.text
              .trim()
              .split(/\s+/)
              .filter(Boolean)
              .map((txt, idx, arr) => {
                const span = Math.max(80_000, seg.endUs - seg.startUs);
                const step = span / Math.max(1, arr.length);
                return {
                  text: txt,
                  startUs: Math.round(seg.startUs + idx * step),
                  endUs: Math.round(seg.startUs + (idx + 1) * step),
                };
              });

      for (const w of segWords) {
        if (w.endUs <= clipSrcStart || w.startUs >= clipSrcEnd) continue;
        const sSrc = Math.max(clipSrcStart, w.startUs);
        const eSrc = Math.min(clipSrcEnd, w.endUs);
        if (eSrc - sSrc < 25_000) continue;
        const tlStart = clip.timelineStartUs + Math.round((sSrc - clipSrcStart) / rate);
        const tlEnd = clip.timelineStartUs + Math.round((eSrc - clipSrcStart) / rate);
        clipWords.push({
          wordId: `tw_${++wordCounter}_${clip.id}`,
          clipId: clip.id,
          assetId: clip.assetId,
          text: w.text,
          timelineStartUs: tlStart,
          timelineEndUs: tlEnd,
          sourceStartUs: sSrc,
          sourceEndUs: eSrc,
          isFiller: isFillerToken(w.text),
          isSilence: false,
          confidence: 'confidence' in w && typeof w.confidence === 'number' ? w.confidence : undefined,
        });
      }
    }

    // 2. Fallback: synthesize editable words from overlapping text/caption clips if audio wasn't transcribed
    if (clipWords.length === 0) {
      const textClips = Object.values(project.clips)
        .filter(
          (tc) =>
            tc.kind === 'text' &&
            tc.text &&
            tc.timelineStartUs < clip.timelineStartUs + clip.durationUs &&
            tc.timelineStartUs + tc.durationUs > clip.timelineStartUs
        )
        .sort((a, b) => a.timelineStartUs - b.timelineStartUs);

      for (const tc of textClips) {
        const rawWords =
          tc.text?.words && tc.text.words.length > 0
            ? tc.text.words
            : (tc.text?.text ?? '')
                .trim()
                .split(/\s+/)
                .filter(Boolean)
                .map((txt, idx, arr) => {
                  const step = tc.durationUs / Math.max(1, arr.length);
                  return {
                    text: txt,
                    startUs: Math.round(tc.timelineStartUs + idx * step),
                    endUs: Math.round(tc.timelineStartUs + (idx + 1) * step),
                  };
                });
        for (const rw of rawWords) {
          const isLocal = rw.endUs <= tc.durationUs + 50_000 && tc.timelineStartUs > 50_000 && rw.startUs < tc.timelineStartUs - 50_000;
          const tlS = Math.max(clip.timelineStartUs, (isLocal ? tc.timelineStartUs : 0) + rw.startUs);
          const tlE = Math.min(clip.timelineStartUs + clip.durationUs, (isLocal ? tc.timelineStartUs : 0) + rw.endUs);
          if (tlE - tlS < 25_000) continue;
          clipWords.push({
            wordId: `tw_${++wordCounter}_${clip.id}`,
            clipId: clip.id,
            assetId: clip.assetId,
            text: rw.text,
            timelineStartUs: tlS,
            timelineEndUs: tlE,
            sourceStartUs: clipSrcStart + Math.round((tlS - clip.timelineStartUs) * rate),
            sourceEndUs: clipSrcStart + Math.round((tlE - clip.timelineStartUs) * rate),
            isFiller: isFillerToken(rw.text),
            isSilence: false,
          });
        }
      }
    }

    // 3. Detect silence gaps via FFmpeg silencedetect (or inter-word gaps)
    if (asset && asset.hasAudio) {
      try {
        const silences = await detectSilence(asset.sourcePath, -34, minSilenceUs / US_PER_SEC);
        for (const s of silences) {
          if (s.endUs <= clipSrcStart || s.startUs >= clipSrcEnd) continue;
          const sSrc = Math.max(clipSrcStart, s.startUs);
          const eSrc = Math.min(clipSrcEnd, s.endUs);
          if (eSrc - sSrc < minSilenceUs) continue;
          const tlS = clip.timelineStartUs + Math.round((sSrc - clipSrcStart) / rate);
          const tlE = clip.timelineStartUs + Math.round((eSrc - clipSrcStart) / rate);
          // Avoid duplicating over spoken words
          const overlapsWord = clipWords.some((w) => !w.isSilence && w.timelineStartUs < tlE - 40_000 && w.timelineEndUs > tlS + 40_000);
          if (!overlapsWord) {
            clipWords.push({
              wordId: `ts_${++wordCounter}_${clip.id}`,
              clipId: clip.id,
              assetId: clip.assetId,
              text: `[im lặng ${((tlE - tlS) / US_PER_SEC).toFixed(1)}s]`,
              timelineStartUs: tlS,
              timelineEndUs: tlE,
              sourceStartUs: sSrc,
              sourceEndUs: eSrc,
              isFiller: false,
              isSilence: true,
            });
          }
        }
      } catch {
        // Non-fatal if silence detection fails on silent track
      }
    }

    clipWords.sort((a, b) => a.timelineStartUs - b.timelineStartUs);
    words.push(...clipWords);
  }

  // Also infer inter-word gaps > minSilenceUs when audio silence detection wasn't available
  if (words.length >= 2 && words.every((w) => !w.isSilence)) {
    const inferred: TranscriptEditWord[] = [];
    for (let i = 0; i < words.length - 1; i++) {
      const a = words[i]!;
      const b = words[i + 1]!;
      if (a.clipId === b.clipId && b.timelineStartUs - a.timelineEndUs >= minSilenceUs) {
        inferred.push({
          wordId: `ts_${++wordCounter}_${a.clipId}`,
          clipId: a.clipId,
          assetId: a.assetId,
          text: `[im lặng ${((b.timelineStartUs - a.timelineEndUs) / US_PER_SEC).toFixed(1)}s]`,
          timelineStartUs: a.timelineEndUs,
          timelineEndUs: b.timelineStartUs,
          sourceStartUs: a.sourceEndUs,
          sourceEndUs: b.sourceStartUs,
          isFiller: false,
          isSilence: true,
        });
      }
    }
    words.push(...inferred);
    words.sort((a, b) => a.timelineStartUs - b.timelineStartUs);
  }

  const fillerCount = words.filter((w) => w.isFiller).length;
  const silenceGapCount = words.filter((w) => w.isSilence).length;
  const savableUs = words
    .filter((w) => w.isFiller || w.isSilence)
    .reduce((acc, w) => acc + Math.max(0, w.timelineEndUs - w.timelineStartUs), 0);

  return {
    projectId: project.id,
    language,
    totalWords: words.filter((w) => !w.isSilence).length,
    fillerCount,
    silenceGapCount,
    estimatedSavableSec: Math.round((savableUs / US_PER_SEC) * 100) / 100,
    words,
  };
}

function mergeCutRanges(ranges: TranscriptCutRange[], mergeGapUs = 40_000): TranscriptCutRange[] {
  const valid = ranges
    .filter((r) => r.endUs > r.startUs + 25_000)
    .sort((a, b) => a.startUs - b.startUs);
  const merged: TranscriptCutRange[] = [];
  for (const r of valid) {
    const last = merged[merged.length - 1];
    if (last && r.startUs <= last.endUs + mergeGapUs) {
      last.endUs = Math.max(last.endUs, r.endUs);
    } else {
      merged.push({ ...r });
    }
  }
  return merged;
}

function mapTimeAfterCuts(t: number, cuts: TranscriptCutRange[]): number {
  let removed = 0;
  for (const c of cuts) {
    if (t >= c.endUs) {
      removed += c.endUs - c.startUs;
    } else if (t > c.startUs) {
      removed += t - c.startUs;
      break;
    } else {
      break;
    }
  }
  return Math.max(0, t - removed);
}

/**
 * Applies Descript-style transcript deletions onto the timeline:
 * splits clips cleanly around deleted word/filler/silence spans, ripple-shifts
 * all remaining clips & captions, and applies 15ms audio micro-crossfades at cut edges.
 */
export function applyTranscriptEdits(
  project: Project,
  doc: ProjectTranscriptDoc,
  options: {
    deleteWordIds?: string[];
    customRanges?: TranscriptCutRange[];
    removeFillers?: boolean;
    removeSilences?: boolean;
    crossfadeMs?: number;
  }
): TranscriptEditResult {
  const crossfadeMs = Math.max(5, Math.min(80, options.crossfadeMs ?? 15));
  const crossfadeUs = Math.round(crossfadeMs * 1000);
  const deleteIdSet = new Set(options.deleteWordIds ?? []);

  const rawRanges: TranscriptCutRange[] = [...(options.customRanges ?? [])];
  for (const w of doc.words) {
    if (
      deleteIdSet.has(w.wordId) ||
      (options.removeFillers && w.isFiller) ||
      (options.removeSilences && w.isSilence)
    ) {
      rawRanges.push({
        startUs: w.timelineStartUs,
        endUs: w.timelineEndUs,
        reason: w.isSilence ? 'silence' : w.isFiller ? 'filler' : 'word',
      });
    }
  }

  const cuts = mergeCutRanges(rawRanges);
  if (cuts.length === 0) {
    return {
      project: structuredClone(project),
      removedSpans: [],
      savedDurationSec: 0,
      cutCount: 0,
      crossfadeMs,
    };
  }

  const next: Project = structuredClone(project);
  const mainTrack = next.tracks.find((t) => t.isMain) ?? next.tracks.find((t) => t.type === 'video');
  const nextClips: Record<string, Clip> = {};
  let splitCounter = 0;

  for (const clip of Object.values(next.clips)) {
    const cStart = clip.timelineStartUs;
    const cEnd = clip.timelineStartUs + clip.durationUs;
    const isSyncedMediaOrCaption =
      clip.trackId === mainTrack?.id ||
      clip.kind === 'video' ||
      clip.kind === 'text' ||
      (clip.kind === 'audio' && !clip.audio.autoDucking);

    if (!isSyncedMediaOrCaption) {
      // Background music / overlays just keep playing (trimmed cleanly to new max timeline later if needed)
      nextClips[clip.id] = clip;
      continue;
    }

    // Compute surviving sub-intervals of [cStart, cEnd] outside cuts
    const overlappingCuts = cuts.filter((cut) => cut.endUs > cStart && cut.startUs < cEnd);
    if (overlappingCuts.length === 0) {
      const shiftedStart = mapTimeAfterCuts(cStart, cuts);
      const delta = shiftedStart - cStart;
      const updatedClip: Clip = { ...clip, timelineStartUs: shiftedStart };
      if (updatedClip.text?.words && delta !== 0) {
        updatedClip.text = {
          ...updatedClip.text,
          words: updatedClip.text.words.map((w) => ({
            ...w,
            startUs: Math.max(0, w.startUs + delta),
            endUs: Math.max(0, w.endUs + delta),
          })),
        };
      }
      nextClips[updatedClip.id] = updatedClip;
      continue;
    }

    const pieces: Array<{ startUs: number; endUs: number; cutLeft: boolean; cutRight: boolean }> = [];
    let cursor = cStart;
    for (const cut of overlappingCuts) {
      if (cut.startUs > cursor + 25_000) {
        pieces.push({
          startUs: cursor,
          endUs: Math.min(cEnd, cut.startUs),
          cutLeft: cursor > cStart,
          cutRight: true,
        });
      }
      cursor = Math.max(cursor, cut.endUs);
    }
    if (cEnd > cursor + 25_000) {
      pieces.push({
        startUs: cursor,
        endUs: cEnd,
        cutLeft: true,
        cutRight: false,
      });
    }

    const rate = clip.speed.mode === 'uniform' ? Math.max(0.1, clip.speed.rate || 1) : 1;
    pieces.forEach((piece, pIdx) => {
      const pieceDur = piece.endUs - piece.startUs;
      const newTlStart = mapTimeAfterCuts(piece.startUs, cuts);
      const offsetFromOrig = piece.startUs - cStart;
      const newId = pIdx === 0 ? clip.id : `${clip.id}_tx${++splitCounter}`;

      const cloned: Clip = structuredClone(clip);
      cloned.id = newId;
      cloned.timelineStartUs = newTlStart;
      cloned.durationUs = pieceDur;
      if (cloned.kind === 'video' || cloned.kind === 'audio') {
        cloned.sourceStartUs = clip.sourceStartUs + Math.round(offsetFromOrig * rate);
        cloned.sourceDurationUs = Math.max(25_000, Math.round(pieceDur * rate));
        // Anti-pop 15ms micro-crossfades at cut boundaries
        if (piece.cutLeft) {
          cloned.audio.fadeInUs = Math.max(cloned.audio.fadeInUs, Math.min(crossfadeUs, Math.floor(pieceDur / 3)));
        }
        if (piece.cutRight) {
          cloned.audio.fadeOutUs = Math.max(cloned.audio.fadeOutUs, Math.min(crossfadeUs, Math.floor(pieceDur / 3)));
        }
      }
      if (cloned.kind === 'text' && cloned.text?.words) {
        const survivingWords = cloned.text.words
          .filter((w) => w.endUs > piece.startUs + 15_000 && w.startUs < piece.endUs - 15_000)
          .map((w) => ({
            ...w,
            startUs: mapTimeAfterCuts(Math.max(piece.startUs, w.startUs), cuts),
            endUs: mapTimeAfterCuts(Math.min(piece.endUs, w.endUs), cuts),
          }));
        cloned.text.words = survivingWords;
        if (survivingWords.length > 0) {
          cloned.text.text = survivingWords.map((w) => w.text).join(' ');
        }
      }
      nextClips[newId] = cloned;
    });
  }

  next.clips = nextClips;
  next.updatedAt = Date.now();
  const savedUs = cuts.reduce((acc, c) => acc + (c.endUs - c.startUs), 0);
  const savedDurationSec = Math.round((savedUs / US_PER_SEC) * 100) / 100;
  const batchId = `ae_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`;
  const historyList = Array.isArray(next.autoEditHistory) ? [...next.autoEditHistory] : [];
  historyList.push({
    id: batchId,
    createdAt: Date.now(),
    revisionBefore: typeof project.revision === 'number' ? project.revision : 1,
    savedDurationSec,
    cuts: cuts.map((c, idx) => ({
      id: `${batchId}_c${idx + 1}`,
      startUs: c.startUs,
      endUs: c.endUs,
      reason: c.reason,
      label:
        c.reason === 'silence'
          ? `Im lặng ${((c.endUs - c.startUs) / US_PER_SEC).toFixed(2)}s`
          : c.reason === 'filler'
            ? `Từ đệm (${((c.endUs - c.startUs) / US_PER_SEC).toFixed(2)}s)`
            : `Đoạn cắt #${idx + 1}`,
      restored: false,
    })),
    snapshotClipsBefore: structuredClone(project.clips),
  });
  next.autoEditHistory = historyList.slice(-12);
  return {
    project: next,
    removedSpans: cuts,
    savedDurationSec,
    cutCount: cuts.length,
    crossfadeMs,
  };
}
