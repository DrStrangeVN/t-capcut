// language: TypeScript, file: packages/engine/src/edit-ops-v11.ts, runtime: Node.js 22+, target: T-CapCut Engine
import { execFile } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { promisify } from 'node:util';
import {
  US_PER_SEC,
  createDefaultAudioState,
  createDefaultChromaKey,
  createDefaultColorGrade,
  createDefaultMask,
  createDefaultSpeed,
  createDefaultTransform,
  type Clip,
  type MediaAsset,
  type Project,
} from '@t-capcut/schema';
import { applyTranscriptEdits, type TranscriptCutRange } from './transcript-edit.js';

const execFileAsync = promisify(execFile);

export type PasteAttributeKey =
  | 'transform'
  | 'colorGrade'
  | 'audio'
  | 'effects'
  | 'speed'
  | 'mask'
  | 'retouch'
  | 'subjectStroke'
  | 'animation';

export function createCompoundClip(
  project: Project,
  clipIds: string[],
  name = 'Compound Clip'
): { project: Project; compoundClip: Clip; nestedId: string } {
  const uniqueIds = [...new Set(clipIds)].filter((id) => Boolean(project.clips[id]));
  if (uniqueIds.length < 1) {
    throw new Error('Provide at least 1 valid clipId to create a compound clip.');
  }
  const next = structuredClone(project);
  const selected = uniqueIds.map((id) => next.clips[id]!).sort((a, b) => a.timelineStartUs - b.timelineStartUs);
  const minStart = selected.reduce((m, c) => Math.min(m, c.timelineStartUs), Number.POSITIVE_INFINITY);
  const maxEnd = selected.reduce((m, c) => Math.max(m, c.timelineStartUs + c.durationUs), 0);
  const spanUs = Math.max(200_000, maxEnd - minStart);

  const nestedId = `nest_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`;
  const usedTrackIds = new Set(selected.map((c) => c.trackId));
  const nestedTracks = next.tracks.filter((t) => usedTrackIds.has(t.id));
  const nestedClips: Record<string, Clip> = {};

  for (const c of selected) {
    const child = structuredClone(c);
    child.timelineStartUs = Math.max(0, child.timelineStartUs - minStart);
    nestedClips[child.id] = child;
    delete next.clips[c.id];
  }

  const hostTrack =
    next.tracks.find((t) => t.id === selected[0]!.trackId) ??
    next.tracks.find((t) => t.isMain) ??
    next.tracks[0];
  if (!hostTrack) throw new Error('Project has no valid track.');

  const compoundId = `cmp_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`;
  const compoundClip: Clip = {
    id: compoundId,
    trackId: hostTrack.id,
    assetId: null,
    kind: 'compound',
    name: name.trim() || `Compound (${selected.length})`,
    timelineStartUs: minStart,
    durationUs: spanUs,
    sourceStartUs: 0,
    sourceDurationUs: spanUs,
    locked: false,
    disabled: false,
    transform: createDefaultTransform(),
    colorGrade: createDefaultColorGrade(),
    chromaKey: createDefaultChromaKey(),
    mask: createDefaultMask(),
    speed: createDefaultSpeed(),
    audio: createDefaultAudioState(),
    keyframes: {},
    effects: [],
    aiMattingEnabled: false,
    autoReframeEnabled: false,
    compoundTimelineId: nestedId,
  };

  next.nestedTimelines = {
    ...(next.nestedTimelines ?? {}),
    [nestedId]: {
      id: nestedId,
      name: compoundClip.name,
      tracks: nestedTracks.length > 0 ? nestedTracks : structuredClone(next.tracks),
      clips: nestedClips,
    },
  };
  next.clips[compoundId] = compoundClip;
  return { project: next, compoundClip, nestedId };
}

export function expandCompoundClip(
  project: Project,
  compoundClipId: string
): { project: Project; restoredClipIds: string[] } {
  const next = structuredClone(project);
  const comp = next.clips[compoundClipId];
  if (!comp || comp.kind !== 'compound' || !comp.compoundTimelineId) {
    throw new Error(`Clip "${compoundClipId}" is not a valid compound clip.`);
  }
  const nested = next.nestedTimelines?.[comp.compoundTimelineId];
  if (!nested) {
    throw new Error(`Nested timeline "${comp.compoundTimelineId}" not found.`);
  }
  const restoredClipIds: string[] = [];
  for (const child of Object.values(nested.clips)) {
    const cloned = structuredClone(child);
    cloned.timelineStartUs = comp.timelineStartUs + child.timelineStartUs;
    if (next.clips[cloned.id]) {
      cloned.id = `${cloned.id}_exp_${Math.random().toString(36).slice(2, 5)}`;
    }
    next.clips[cloned.id] = cloned;
    restoredClipIds.push(cloned.id);
  }
  delete next.clips[compoundClipId];
  delete next.nestedTimelines?.[comp.compoundTimelineId];
  return { project: next, restoredClipIds };
}

export function pasteClipAttributes(
  project: Project,
  sourceClipId: string,
  targetClipIds: string[],
  attributes: PasteAttributeKey[]
): { project: Project; updatedClipIds: string[]; copiedAttributes: PasteAttributeKey[] } {
  const next = structuredClone(project);
  const src = next.clips[sourceClipId];
  if (!src) throw new Error(`Source clip "${sourceClipId}" not found.`);
  if (attributes.length === 0) throw new Error('Select at least one attribute to paste.');

  const updatedClipIds: string[] = [];
  for (const tid of targetClipIds) {
    if (tid === sourceClipId) continue;
    const dst = next.clips[tid];
    if (!dst) continue;
    for (const attr of attributes) {
      if (attr === 'transform') dst.transform = structuredClone(src.transform);
      else if (attr === 'colorGrade') dst.colorGrade = structuredClone(src.colorGrade);
      else if (attr === 'audio') dst.audio = structuredClone(src.audio);
      else if (attr === 'effects') dst.effects = structuredClone(src.effects);
      else if (attr === 'speed') dst.speed = structuredClone(src.speed);
      else if (attr === 'mask') dst.mask = structuredClone(src.mask);
      else if (attr === 'retouch' && src.retouch) dst.retouch = structuredClone(src.retouch);
      else if (attr === 'subjectStroke' && src.subjectStroke) dst.subjectStroke = structuredClone(src.subjectStroke);
      else if (attr === 'animation' && src.animation) dst.animation = structuredClone(src.animation);
    }
    updatedClipIds.push(tid);
  }
  return { project: next, updatedClipIds, copiedAttributes: attributes };
}

function seededRand(seed: number): () => number {
  let s = (seed >>> 0) || 1;
  return () => {
    s = (s + 0x6d2b79f5) >>> 0;
    let t = Math.imul(s ^ (s >>> 15), 1 | s);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export function applyRandomZoomToClips(
  project: Project,
  options: {
    clipIds?: string[];
    minScale?: number;
    maxScale?: number;
    seed?: number;
    mode?: 'zoom_in' | 'zoom_out' | 'alternate' | 'random';
  } = {}
): { project: Project; updatedClipIds: string[] } {
  const next = structuredClone(project);
  const minScale = Math.max(1.0, Math.min(2.5, options.minScale ?? 1.04));
  const maxScale = Math.max(minScale + 0.02, Math.min(3.0, options.maxScale ?? 1.18));
  const mode = options.mode ?? 'alternate';
  const rand = seededRand(options.seed ?? 42);

  const mainTrack = next.tracks.find((t) => t.isMain);
  const targets = (
    options.clipIds && options.clipIds.length > 0
      ? options.clipIds.map((id) => next.clips[id]).filter((c): c is Clip => Boolean(c))
      : Object.values(next.clips).filter(
          (c) => (c.kind === 'video' || c.kind === 'image') && (!mainTrack || c.trackId === mainTrack.id)
        )
  ).sort((a, b) => a.timelineStartUs - b.timelineStartUs);

  const updatedClipIds: string[] = [];
  targets.forEach((clip, idx) => {
    const spanScale = minScale + rand() * (maxScale - minScale);
    const zoomIn =
      mode === 'zoom_in'
        ? true
        : mode === 'zoom_out'
          ? false
          : mode === 'alternate'
            ? idx % 2 === 0
            : rand() >= 0.5;
    const startScale = zoomIn ? 1.0 : Number(spanScale.toFixed(3));
    const endScale = zoomIn ? Number(spanScale.toFixed(3)) : 1.0;
    const panX = Number(((rand() - 0.5) * 0.05).toFixed(3));
    const panY = Number(((rand() - 0.5) * 0.04).toFixed(3));
    const endUs = Math.max(100_000, clip.durationUs);

    clip.keyframes = {
      ...clip.keyframes,
      scaleX: [
        { id: `rz_sx0_${clip.id}`, timeUs: 0, value: startScale, easing: [0.42, 0, 0.58, 1] },
        { id: `rz_sx1_${clip.id}`, timeUs: endUs, value: endScale, easing: [0.42, 0, 0.58, 1] },
      ],
      scaleY: [
        { id: `rz_sy0_${clip.id}`, timeUs: 0, value: startScale, easing: [0.42, 0, 0.58, 1] },
        { id: `rz_sy1_${clip.id}`, timeUs: endUs, value: endScale, easing: [0.42, 0, 0.58, 1] },
      ],
      x: [
        { id: `rz_x0_${clip.id}`, timeUs: 0, value: zoomIn ? 0 : panX, easing: [0.42, 0, 0.58, 1] },
        { id: `rz_x1_${clip.id}`, timeUs: endUs, value: zoomIn ? panX : 0, easing: [0.42, 0, 0.58, 1] },
      ],
      y: [
        { id: `rz_y0_${clip.id}`, timeUs: 0, value: zoomIn ? 0 : panY, easing: [0.42, 0, 0.58, 1] },
        { id: `rz_y1_${clip.id}`, timeUs: endUs, value: zoomIn ? panY : 0, easing: [0.42, 0, 0.58, 1] },
      ],
    };
    updatedClipIds.push(clip.id);
  });

  return { project: next, updatedClipIds };
}

export async function createFreezeFrameClip(
  project: Project,
  clipId: string,
  timeSec: number,
  holdDurationSec: number,
  mediaDir: string,
  registerAsset: (filePath: string, prefix: string, displayName?: string) => Promise<MediaAsset>
): Promise<{ project: Project; freezeClip: Clip; asset: MediaAsset; imagePath: string }> {
  const next = structuredClone(project);
  const clip = next.clips[clipId];
  if (!clip) throw new Error(`Clip "${clipId}" not found.`);
  const asset = clip.assetId ? next.assets[clip.assetId] : undefined;
  if (!asset || !fs.existsSync(asset.sourcePath)) {
    throw new Error(`Source media file for clip "${clipId}" not found on disk.`);
  }

  const holdUs = Math.max(200_000, Math.round(Math.max(0.2, Math.min(30, holdDurationSec)) * US_PER_SEC));
  const tlUs = Math.round(Math.max(clip.timelineStartUs, timeSec * US_PER_SEC));
  const localUs = Math.max(0, Math.min(clip.durationUs, tlUs - clip.timelineStartUs));
  const rate = clip.speed.mode === 'uniform' ? Math.max(0.1, clip.speed.rate || 1) : 1;
  const srcSec = (clip.sourceStartUs + localUs * rate) / US_PER_SEC;

  const freezeDir = path.join(mediaDir, 'freeze-frames');
  fs.mkdirSync(freezeDir, { recursive: true });
  const imagePath = path.join(freezeDir, `freeze_${clipId}_${Date.now()}.png`);

  await execFileAsync(
    'ffmpeg',
    ['-y', '-v', 'error', '-ss', srcSec.toFixed(3), '-i', asset.sourcePath, '-frames:v', '1', imagePath],
    { timeout: 20_000 }
  );

  const freezeAsset = await registerAsset(imagePath, 'freeze', `Freeze ${clip.name} @ ${timeSec.toFixed(1)}s`);
  next.assets[freezeAsset.id] = freezeAsset;

  // Shift downstream clips on the same track by holdUs to make room cleanly
  const splitInside = localUs > 80_000 && localUs < clip.durationUs - 80_000;
  const insertAtUs = splitInside ? clip.timelineStartUs + localUs : clip.timelineStartUs + clip.durationUs;

  for (const other of Object.values(next.clips)) {
    if (other.trackId === clip.trackId && other.id !== clip.id && other.timelineStartUs >= insertAtUs) {
      other.timelineStartUs += holdUs;
    }
  }

  if (splitInside) {
    const rightDur = clip.durationUs - localUs;
    const rightId = `${clip.id}_fzr_${Math.random().toString(36).slice(2, 5)}`;
    const rightClip = structuredClone(clip);
    rightClip.id = rightId;
    rightClip.timelineStartUs = insertAtUs + holdUs;
    rightClip.durationUs = rightDur;
    rightClip.sourceStartUs = clip.sourceStartUs + Math.round(localUs * rate);
    rightClip.sourceDurationUs = Math.max(50_000, Math.round(rightDur * rate));
    clip.durationUs = localUs;
    clip.sourceDurationUs = Math.max(50_000, Math.round(localUs * rate));
    next.clips[rightId] = rightClip;
  }

  const freezeClipId = `fz_${Date.now()}_${Math.random().toString(36).slice(2, 5)}`;
  const freezeClip: Clip = {
    id: freezeClipId,
    trackId: clip.trackId,
    assetId: freezeAsset.id,
    kind: 'image',
    name: `Freeze · ${clip.name}`.slice(0, 48),
    timelineStartUs: insertAtUs,
    durationUs: holdUs,
    sourceStartUs: 0,
    sourceDurationUs: holdUs,
    locked: false,
    disabled: false,
    transform: structuredClone(clip.transform),
    colorGrade: structuredClone(clip.colorGrade),
    chromaKey: structuredClone(clip.chromaKey),
    mask: structuredClone(clip.mask),
    speed: createDefaultSpeed(),
    audio: createDefaultAudioState(),
    keyframes: {},
    effects: structuredClone(clip.effects),
    aiMattingEnabled: clip.aiMattingEnabled,
    autoReframeEnabled: false,
    retouch: clip.retouch ? structuredClone(clip.retouch) : undefined,
    subjectStroke: clip.subjectStroke ? structuredClone(clip.subjectStroke) : undefined,
  };
  next.clips[freezeClipId] = freezeClip;

  return { project: next, freezeClip, asset: freezeAsset, imagePath };
}

export function restoreAutoEditCuts(
  project: Project,
  options: { batchId?: string; cutIds?: string[] }
): { project: Project; restoredCount: number; batchId: string; remainingActiveCuts: number } {
  const history = project.autoEditHistory ?? [];
  if (history.length === 0) {
    throw new Error('Project has no recorded auto-edit history to restore.');
  }
  const batchIdx = options.batchId
    ? history.findIndex((b) => b.id === options.batchId)
    : history.length - 1;
  if (batchIdx < 0) {
    throw new Error(`Auto-edit batch "${options.batchId}" not found.`);
  }

  const batch = history[batchIdx]!;
  if (!batch.snapshotClipsBefore) {
    throw new Error(`Auto-edit batch "${batch.id}" does not carry a pre-cut snapshot.`);
  }

  const targetIds = new Set(
    options.cutIds && options.cutIds.length > 0
      ? options.cutIds
      : batch.cuts.filter((c) => !c.restored).map((c) => c.id)
  );

  let restoredCount = 0;
  const updatedCuts = batch.cuts.map((c) => {
    if (targetIds.has(c.id) && !c.restored) {
      restoredCount++;
      return { ...c, restored: true };
    }
    return c;
  });

  const remainingCuts: TranscriptCutRange[] = updatedCuts
    .filter((c) => !c.restored)
    .map((c) => ({ startUs: c.startUs, endUs: c.endUs, reason: c.reason }));

  const baseProject = structuredClone(project);
  baseProject.clips = structuredClone(batch.snapshotClipsBefore);

  let finalProject: Project;
  if (remainingCuts.length === 0) {
    finalProject = baseProject;
  } else {
    const reapplied = applyTranscriptEdits(
      baseProject,
      {
        projectId: project.id,
        language: 'vi',
        totalWords: 0,
        fillerCount: 0,
        silenceGapCount: 0,
        estimatedSavableSec: 0,
        words: [],
      },
      { customRanges: remainingCuts }
    );
    finalProject = reapplied.project;
  }

  const nextHistory = structuredClone(history);
  nextHistory[batchIdx] = { ...batch, cuts: updatedCuts };
  finalProject.autoEditHistory = nextHistory;
  return {
    project: finalProject,
    restoredCount,
    batchId: batch.id,
    remainingActiveCuts: remainingCuts.length,
  };
}
