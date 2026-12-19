// language: TypeScript, file: packages/engine/src/audio-ducking.ts, runtime: Node.js 22+, target: T-CapCut Engine
import { US_PER_SEC, type Clip, type KeyframePoint, type Microseconds, type Project } from '@t-capcut/schema';
import { detectSilence } from './ai.js';

export interface SpeechInterval {
  startUs: Microseconds;
  endUs: Microseconds;
}

export interface ProAudioEnhanceOptions {
  voiceIsolation?: boolean;
  voiceIsolationStrength?: number;
  autoDucking?: boolean;
  duckAmountDb?: number;
  loudnessTargetLufs?: number;
  clipIds?: string[];
}

export interface ProAudioEnhanceResult {
  project: Project;
  voiceClipsEnhanced: number;
  musicClipsDucked: number;
  speechIntervalsCount: number;
  loudnessTargetLufs: number;
}

/**
 * Extracts active dialogue/voice intervals on the timeline from transcripts or FFmpeg silencedetect.
 */
export async function extractProjectSpeechIntervals(project: Project): Promise<SpeechInterval[]> {
  const intervals: SpeechInterval[] = [];
  const clips = Object.values(project.clips).filter((c) => !c.disabled);

  for (const clip of clips) {
    const track = project.tracks.find((t) => t.id === clip.trackId);
    const isVoiceClip =
      !clip.audio.autoDucking &&
      (clip.kind === 'video' ||
        clip.audio.voicePreset !== 'none' ||
        clip.audio.voiceIsolation ||
        /voiceover|tts|mic|ghi âm|thoại|narration/i.test(clip.name) ||
        /voiceover|thoại|mic/i.test(track?.name ?? ''));
    if (!isVoiceClip || !clip.assetId) continue;
    const asset = project.assets[clip.assetId];
    if (!asset || !asset.hasAudio) continue;

    const rate = clip.speed.mode === 'uniform' ? Math.max(0.1, clip.speed.rate || 1) : 1;
    if (asset.transcript && asset.transcript.length > 0) {
      for (const seg of asset.transcript) {
        const s = Math.max(clip.sourceStartUs, seg.startUs);
        const e = Math.min(clip.sourceStartUs + clip.sourceDurationUs, seg.endUs);
        if (e > s + 50_000) {
          intervals.push({
            startUs: clip.timelineStartUs + Math.round((s - clip.sourceStartUs) / rate),
            endUs: clip.timelineStartUs + Math.round((e - clip.sourceStartUs) / rate),
          });
        }
      }
      continue;
    }

    // Fallback: invert FFmpeg silencedetect into active speech spans
    try {
      const silences = await detectSilence(asset.sourcePath, -32, 0.35);
      const srcStart = clip.sourceStartUs;
      const srcEnd = clip.sourceStartUs + clip.sourceDurationUs;
      let cursor = srcStart;
      for (const sil of silences) {
        if (sil.endUs <= srcStart || sil.startUs >= srcEnd) continue;
        if (sil.startUs > cursor + 80_000) {
          intervals.push({
            startUs: clip.timelineStartUs + Math.round((cursor - srcStart) / rate),
            endUs: clip.timelineStartUs + Math.round((Math.min(srcEnd, sil.startUs) - srcStart) / rate),
          });
        }
        cursor = Math.max(cursor, sil.endUs);
      }
      if (srcEnd > cursor + 80_000) {
        intervals.push({
          startUs: clip.timelineStartUs + Math.round((cursor - srcStart) / rate),
          endUs: clip.timelineStartUs + Math.round((srcEnd - srcStart) / rate),
        });
      }
    } catch {
      // Treat entire clip as speech span when audio probe fails
      intervals.push({
        startUs: clip.timelineStartUs,
        endUs: clip.timelineStartUs + clip.durationUs,
      });
    }
  }

  // Merge adjacent intervals separated by < 250ms so ducking stays smooth
  intervals.sort((a, b) => a.startUs - b.startUs);
  const merged: SpeechInterval[] = [];
  for (const iv of intervals) {
    const last = merged[merged.length - 1];
    if (last && iv.startUs <= last.endUs + 250_000) {
      last.endUs = Math.max(last.endUs, iv.endUs);
    } else {
      merged.push({ ...iv });
    }
  }
  return merged;
}

/**
 * Generates real WebAudio volume keyframes (120ms attack / 350ms release) on a music clip
 * so real-time Studio playback ducks smoothly under voiceover without waiting for export.
 */
export function buildDuckingVolumeKeyframes(
  clip: Clip,
  speechIntervals: SpeechInterval[],
  duckAmountDb = -12
): KeyframePoint[] {
  const baseVol = Math.max(0.05, Math.min(2, clip.audio.volume || 1));
  const duckGain = Math.pow(10, Math.max(-30, Math.min(-2, duckAmountDb)) / 20);
  const duckedVol = Math.max(0.04, Math.round(baseVol * duckGain * 1000) / 1000);
  const attackUs = 120_000;
  const releaseUs = 350_000;
  const cStart = clip.timelineStartUs;
  const cEnd = clip.timelineStartUs + clip.durationUs;
  const kfs: KeyframePoint[] = [];
  let idx = 0;

  const push = (relUs: number, val: number) => {
    const clamped = Math.max(0, Math.min(clip.durationUs, Math.round(relUs)));
    const prev = kfs[kfs.length - 1];
    if (prev && Math.abs(prev.timeUs - clamped) < 20_000) {
      prev.value = val;
      return;
    }
    kfs.push({
      id: `duck_kf_${++idx}`,
      timeUs: clamped,
      value: val,
      easing: [0.42, 0, 0.58, 1],
    });
  };

  for (const iv of speechIntervals) {
    if (iv.endUs <= cStart || iv.startUs >= cEnd) continue;
    const relStart = Math.max(0, iv.startUs - cStart);
    const relEnd = Math.min(clip.durationUs, iv.endUs - cStart);
    push(Math.max(0, relStart - attackUs), baseVol);
    push(relStart, duckedVol);
    push(relEnd, duckedVol);
    push(Math.min(clip.durationUs, relEnd + releaseUs), baseVol);
  }
  return kfs;
}

/**
 * Applies Studio Voice Isolation, Speech-Envelope Auto-Ducking, and True-Peak Loudnorm (-14 LUFS) across a project.
 */
export async function applyProAudioEnhancement(
  project: Project,
  options: ProAudioEnhanceOptions = {}
): Promise<ProAudioEnhanceResult> {
  const next: Project = structuredClone(project);
  const enableVoiceIso = options.voiceIsolation !== false;
  const strength = Math.max(0.2, Math.min(1, options.voiceIsolationStrength ?? 0.85));
  const enableDuck = options.autoDucking !== false;
  const duckDb = Math.max(-24, Math.min(-4, options.duckAmountDb ?? -12));
  const targetLufs = options.loudnessTargetLufs ?? -14;
  const filterSet = options.clipIds && options.clipIds.length > 0 ? new Set(options.clipIds) : null;

  let voiceClipsEnhanced = 0;
  let musicClipsDucked = 0;

  for (const clip of Object.values(next.clips)) {
    if (filterSet && !filterSet.has(clip.id)) continue;
    const track = next.tracks.find((t) => t.id === clip.trackId);
    const asset = clip.assetId ? next.assets[clip.assetId] : undefined;
    if (!asset || !asset.hasAudio) continue;

    const isMusic =
      clip.kind === 'audio' &&
      !/voiceover|tts|mic|ghi âm|thoại|narration/i.test(clip.name) &&
      !/voiceover|thoại|mic/i.test(track?.name ?? '');

    if (!isMusic && enableVoiceIso) {
      clip.audio.voiceIsolation = true;
      clip.audio.voiceIsolationStrength = strength;
      clip.audio.denoise = true;
      clip.audio.denoiseStrength = strength;
      clip.audio.compressorEnabled = true;
      clip.audio.noiseGateEnabled = true;
      voiceClipsEnhanced++;
    }
  }

  const speechIntervals = enableDuck ? await extractProjectSpeechIntervals(next) : [];
  if (enableDuck) {
    for (const clip of Object.values(next.clips)) {
      if (filterSet && !filterSet.has(clip.id)) continue;
      const track = next.tracks.find((t) => t.id === clip.trackId);
      const isMusic =
        clip.kind === 'audio' &&
        !/voiceover|tts|mic|ghi âm|thoại|narration/i.test(clip.name) &&
        !/voiceover|thoại|mic/i.test(track?.name ?? '');
      if (isMusic) {
        clip.audio.autoDucking = true;
        clip.audio.duckAmountDb = duckDb;
        if (speechIntervals.length > 0) {
          const kfs = buildDuckingVolumeKeyframes(clip, speechIntervals, duckDb);
          if (kfs.length > 0) {
            clip.keyframes.volume = kfs;
          }
        }
        musicClipsDucked++;
      }
    }
  }

  next.settings.loudnessTargetLufs = targetLufs;
  next.updatedAt = Date.now();
  return {
    project: next,
    voiceClipsEnhanced,
    musicClipsDucked,
    speechIntervalsCount: speechIntervals.length,
    loudnessTargetLufs: targetLufs,
  };
}
