import {
  type AnimatableProperty,
  type AudioClipState,
  type Clip,
  type ClipAnimationState,
  type KeyframePoint,
  type MediaAsset,
  type Project,
  type SpeedCurvePoint,
  type SpeedState,
  type Track,
  type TrackType,
  US_PER_SEC,
  createDefaultAudioState,
  createDefaultChromaKey,
  createDefaultColorGrade,
  createDefaultMask,
  createDefaultSpeed,
  createDefaultTextStyle,
  createDefaultTransform,
  createEmptyProject,
} from './types.js';

/**
 * CapCut / JianYing draft_content.json schema (aligned with pyJianYingDraft & CapCut PC 7.x/8.x).
 */
export interface CapCutTimeRange {
  start: number;
  duration: number;
}

export interface CapCutKeyframePointRaw {
  id: string;
  time_offset: number;
  values: number[];
  curveType?: string;
  left_control?: { x: number; y: number };
  right_control?: { x: number; y: number };
}

export interface CapCutKeyframeGroup {
  id: string;
  property_type: string;
  keyframe_list: CapCutKeyframePointRaw[];
}

export interface CapCutSegment {
  id: string;
  material_id: string;
  target_timerange: CapCutTimeRange;
  source_timerange?: CapCutTimeRange;
  extra_material_refs?: string[];
  speed?: number;
  reverse?: boolean;
  volume?: number;
  visible?: boolean;
  clip?: {
    alpha?: number;
    rotation?: number;
    scale?: { x: number; y: number };
    transform?: { x: number; y: number };
    flip?: { horizontal: boolean; vertical: boolean };
  };
  common_keyframes?: CapCutKeyframeGroup[];
}

export interface CapCutSpeedCurvePointRaw {
  position?: number;
  speed?: number;
  time_fraction?: number;
  x?: number;
  y?: number;
}

export interface CapCutSpeedMaterial {
  id: string;
  speed: number;
  mode?: number;
  type?: string;
  name?: string;
  keep_tone?: boolean;
  reverse?: boolean;
  curve_infos?: CapCutSpeedCurvePointRaw[];
  speed_points?: CapCutSpeedCurvePointRaw[];
  curve_speed?: {
    name?: string;
    speed_points?: CapCutSpeedCurvePointRaw[];
    curve_infos?: CapCutSpeedCurvePointRaw[];
  };
}

export interface CapCutAudioEffectMaterial {
  id: string;
  name?: string;
  type?: string;
  category_name?: string;
  resource_id?: string;
  audio_adjust_params?: Array<{ name?: string; value?: number }>;
  tone_type?: string;
  pitch?: number;
  denoise_level?: number;
}

export interface CapCutBeatMaterial {
  id: string;
  type?: string;
  gear?: number;
  mode?: number;
  user_beats?: number[];
  times?: number[];
  beat_points?: number[];
  ai_beats?: {
    beats?: number[];
    beat_times?: number[];
    beats_path?: string;
    melody_path?: string;
    beat_speed_infos?: Array<{ time?: number; time_us?: number; timestamp?: number }>;
    melody_percents?: number[];
  };
}

export interface CapCutMaterialRef {
  id: string;
  name?: string;
  type?: string;
  effect_id?: string;
  duration?: number;
  fade_in_duration?: number;
  fade_out_duration?: number;
  curve_infos?: Array<{ position: number; speed: number }>;
  pan?: number;
  channel_mode?: number;
  choice?: number;
}

export interface CapCutTrack {
  id: string;
  type: 'video' | 'audio' | 'text' | 'effect' | 'filter' | 'sticker';
  name?: string;
  attribute?: number;
  flag?: number;
  segments: CapCutSegment[];
}

export interface CapCutDraftContent {
  id: string;
  name?: string;
  version?: number;
  fps: number;
  duration: number;
  canvas_config: {
    width: number;
    height: number;
    ratio: string;
  };
  materials: {
    videos: Array<{
      id: string;
      path: string;
      material_name: string;
      duration: number;
      width: number;
      height: number;
      type: 'video' | 'photo';
    }>;
    audios: Array<{
      id: string;
      path: string;
      name: string;
      duration: number;
      beats?: number[];
    }>;
    texts: Array<{
      id: string;
      content: string;
      font_size?: number;
      text_color?: string;
      alignment?: number;
    }>;
    speeds: CapCutSpeedMaterial[];
    transitions?: CapCutMaterialRef[];
    video_effects?: CapCutMaterialRef[];
    effects?: CapCutMaterialRef[];
    audio_fades?: CapCutMaterialRef[];
    audio_effects?: CapCutAudioEffectMaterial[];
    audio_balances?: CapCutMaterialRef[];
    sound_channel_mappings?: CapCutMaterialRef[];
    vocal_separations?: CapCutMaterialRef[];
    beats?: CapCutBeatMaterial[];
    filters?: CapCutMaterialRef[];
    material_animations?: Array<{
      id: string;
      name?: string;
      type?: string;
      duration?: number;
      animations?: Array<{ type?: string; name?: string; category_id?: string; duration?: number }>;
    }>;
  };
  tracks: CapCutTrack[];
}

export interface CapCutSlotInfo {
  slotIndex: number;
  clipId: string;
  originalPath: string;
  label: string;
  durationUs: number;
}

export interface CapCutImportReport {
  compatibilityPct: number;
  mappedItems: string[];
  fallbackItems: string[];
  missingMediaSlots: CapCutSlotInfo[];
  keyframeCount: number;
  speedRampCount: number;
  audioEffectCount: number;
  beatMarkerCount: number;
}

function mapTrackTypeToCapCut(t: TrackType): CapCutTrack['type'] {
  if (t === 'overlay' || t === 'video') return 'video';
  if (t === 'audio') return 'audio';
  if (t === 'text') return 'text';
  if (t === 'adjustment') return 'filter';
  return 'effect';
}

function clamp(v: number, lo: number, hi: number): number {
  return Math.max(lo, Math.min(hi, v));
}

const CAPCUT_KF_PROPERTY_MAP: Record<string, AnimatableProperty[]> = {
  KFTypePositionX: ['x'],
  KFTypePositionY: ['y'],
  KFTypeScaleX: ['scaleX'],
  KFTypeScaleY: ['scaleY'],
  KFTypeScale: ['scaleX', 'scaleY'],
  KFTypeUniformScale: ['scaleX', 'scaleY'],
  KFTypeRotation: ['rotation'],
  KFTypeAlpha: ['opacity'],
  KFTypeOpacity: ['opacity'],
  KFTypeVolume: ['volume'],
  KFTypeBrightness: ['brightness'],
  KFTypeContrast: ['contrast'],
  KFTypeSaturation: ['saturation'],
  KFTypeBlur: ['blur'],
  x: ['x'],
  y: ['y'],
  scaleX: ['scaleX'],
  scaleY: ['scaleY'],
  rotation: ['rotation'],
  opacity: ['opacity'],
  volume: ['volume'],
  blur: ['blur'],
  brightness: ['brightness'],
  contrast: ['contrast'],
  saturation: ['saturation'],
  maskScale: ['maskScale'],
  maskRoundness: ['maskRoundness'],
  effectIntensity: ['effectIntensity'],
};

const TCAPCUT_TO_CAPCUT_KF: Partial<Record<AnimatableProperty, string>> = {
  x: 'KFTypePositionX',
  y: 'KFTypePositionY',
  scaleX: 'KFTypeScaleX',
  scaleY: 'KFTypeScaleY',
  rotation: 'KFTypeRotation',
  opacity: 'KFTypeAlpha',
  volume: 'KFTypeVolume',
  brightness: 'KFTypeBrightness',
  contrast: 'KFTypeContrast',
  saturation: 'KFTypeSaturation',
  blur: 'KFTypeBlur',
};

function parseCapCutEasing(
  pt: CapCutKeyframePointRaw,
  nextPt?: CapCutKeyframePointRaw
): [number, number, number, number] {
  // Real CapCut stores outgoing handle on `pt.right_control` and incoming handle of the
  // segment on `nextPt.left_control`. If `nextPt.left_control` is absent or zero while `pt.left_control`
  // is non-zero (e.g. symmetric/self-contained export), fall back to `pt.left_control`.
  const rc = pt.right_control;
  const nextLc = nextPt?.left_control;
  const hasNextLc = Boolean(nextLc && (Math.abs(nextLc.x) > 1e-4 || Math.abs(nextLc.y) > 1e-4));
  const lc = hasNextLc ? nextLc : pt.left_control;
  const hasRc = Boolean(rc && (Math.abs(rc.x) > 1e-4 || Math.abs(rc.y) > 1e-4));
  const hasLc = Boolean(lc && (Math.abs(lc.x) > 1e-4 || Math.abs(lc.y) > 1e-4));

  if (rc && lc && (hasRc || hasLc)) {
    const x1 = clamp(Number.isFinite(rc.x) ? rc.x : 0.42, 0, 1);
    const y1 = clamp(Number.isFinite(rc.y) ? rc.y : 0, -0.5, 1.5);
    const x2 = clamp(Number.isFinite(lc.x) ? 1 + lc.x : 0.58, 0, 1);
    const y2 = clamp(Number.isFinite(lc.y) ? 1 + lc.y : 1, -0.5, 1.5);
    return [Number(x1.toFixed(3)), Number(y1.toFixed(3)), Number(x2.toFixed(3)), Number(y2.toFixed(3))];
  }
  const ct = (pt.curveType ?? '').toLowerCase();
  if (ct === 'line' || ct === 'linear') return [0, 0, 1, 1];
  if (ct === 'easein' || ct === 'ease_in') return [0.42, 0, 1, 1];
  if (ct === 'easeout' || ct === 'ease_out') return [0, 0, 0.58, 1];
  if (ct === 'easeinout' || ct === 'ease_in_out' || ct === 'bezier') return [0.42, 0, 0.58, 1];
  return [0.42, 0, 0.58, 1];
}

function mapSpeedPresetName(rawName?: string): SpeedState['presetName'] {
  const q = (rawName ?? '').toLowerCase();
  if (/montage/.test(q)) return 'montage';
  if (/hero/.test(q)) return 'hero';
  if (/bullet/.test(q)) return 'bullet';
  if (/jump/.test(q)) return 'jump_cut';
  if (/flash.*in/.test(q)) return 'flash_in';
  if (/flash.*out/.test(q)) return 'flash_out';
  return 'custom';
}

function normalizeSpeedCurvePoints(sp: CapCutSpeedMaterial): SpeedCurvePoint[] {
  const rawList =
    sp.curve_infos ??
    sp.speed_points ??
    sp.curve_speed?.curve_infos ??
    sp.curve_speed?.speed_points ??
    [];
  const pts: SpeedCurvePoint[] = [];
  for (const item of rawList) {
    const pos =
      typeof item.position === 'number'
        ? item.position
        : typeof item.time_fraction === 'number'
          ? item.time_fraction
          : typeof item.x === 'number'
            ? item.x
            : null;
    const spd =
      typeof item.speed === 'number'
        ? item.speed
        : typeof item.y === 'number'
          ? item.y
          : null;
    if (pos !== null && spd !== null && Number.isFinite(pos) && Number.isFinite(spd)) {
      pts.push({
        position: clamp(pos, 0, 1),
        speed: clamp(spd, 0.1, 10),
      });
    }
  }
  pts.sort((a, b) => a.position - b.position);
  return pts;
}

function applyCapCutAudioEffect(audio: AudioClipState, fx: CapCutAudioEffectMaterial): string | null {
  const q = `${fx.name ?? ''} ${fx.type ?? ''} ${fx.category_name ?? ''} ${fx.tone_type ?? ''}`.toLowerCase();
  if (/denoise|noise.*reduc|khử ồn|giảm nhiễu/.test(q)) {
    audio.denoise = true;
    audio.denoiseStrength = clamp(fx.denoise_level ?? 0.75, 0.1, 1);
    return `Audio Denoise (${fx.name || 'CapCut'})`;
  }
  if (/podcast|studio|broadcast|vocal.*enhance|lọc giọng/.test(q)) {
    audio.voicePreset = 'podcast';
    audio.compressorEnabled = true;
    return `Audio Effect: Podcast/Studio Voice`;
  }
  if (/megaphone|radio|walkie|loa/.test(q)) {
    audio.voicePreset = 'megaphone';
    return `Audio Effect: Megaphone`;
  }
  if (/deep|bass.*voice|trầm|baritone|monster/.test(q)) {
    audio.voicePreset = 'deep';
    return `Audio Effect: Deep Voice`;
  }
  if (/chipmunk|high.*pitch|squirrel|cute|sóc/.test(q)) {
    audio.voicePreset = 'chipmunk';
    return `Audio Effect: Chipmunk`;
  }
  if (/robot|synth|electronic|echo|reverb/.test(q)) {
    audio.voicePreset = 'robot';
    return `Audio Effect: Robot/Echo`;
  }
  if (/compress|loud|limit/.test(q)) {
    audio.compressorEnabled = true;
    return `Audio Compressor`;
  }
  if (/gate/.test(q)) {
    audio.noiseGateEnabled = true;
    return `Audio Noise Gate`;
  }
  if (/duck/.test(q)) {
    audio.autoDucking = true;
    return `Audio Auto-Ducking`;
  }
  if (typeof fx.pitch === 'number' && Math.abs(fx.pitch) > 0.05) {
    audio.pitchSemitones = clamp(fx.pitch, -12, 12);
    return `Audio Pitch (${audio.pitchSemitones} st)`;
  }
  const pitchParam = fx.audio_adjust_params?.find((p) => /pitch|tone|semitone/i.test(p.name ?? ''));
  if (pitchParam && typeof pitchParam.value === 'number' && Math.abs(pitchParam.value) > 0.05) {
    audio.pitchSemitones = clamp(pitchParam.value, -12, 12);
    return `Audio Pitch (${audio.pitchSemitones} st)`;
  }
  const bassParam = fx.audio_adjust_params?.find((p) => /bass|low/i.test(p.name ?? ''));
  const trebleParam = fx.audio_adjust_params?.find((p) => /treble|high/i.test(p.name ?? ''));
  if (bassParam || trebleParam) {
    const eq: [number, number, number, number, number] = [...(audio.eqBands ?? [0, 0, 0, 0, 0])] as [
      number,
      number,
      number,
      number,
      number,
    ];
    if (bassParam && typeof bassParam.value === 'number') eq[0] = clamp(bassParam.value, -12, 12);
    if (trebleParam && typeof trebleParam.value === 'number') eq[4] = clamp(trebleParam.value, -12, 12);
    audio.eqBands = eq;
    return `Audio EQ (${fx.name || 'Custom'})`;
  }
  return null;
}

function extractBeatTimestampsUs(
  beatMat: CapCutBeatMaterial,
  readBeatFile?: (beatPath: string) => string | null
): number[] {
  const raw: number[] = [];
  if (Array.isArray(beatMat.user_beats)) raw.push(...beatMat.user_beats);
  if (Array.isArray(beatMat.times)) raw.push(...beatMat.times);
  if (Array.isArray(beatMat.beat_points)) raw.push(...beatMat.beat_points);
  if (Array.isArray(beatMat.ai_beats?.beats)) raw.push(...beatMat.ai_beats!.beats!);
  if (Array.isArray(beatMat.ai_beats?.beat_times)) raw.push(...beatMat.ai_beats!.beat_times!);
  for (const info of beatMat.ai_beats?.beat_speed_infos ?? []) {
    const t = info.time_us ?? info.time ?? info.timestamp;
    if (typeof t === 'number' && Number.isFinite(t)) raw.push(t);
  }
  const extPath = beatMat.ai_beats?.beats_path || beatMat.ai_beats?.melody_path;
  if (extPath && readBeatFile) {
    try {
      const content = readBeatFile(extPath);
      if (content) {
        const parsed = JSON.parse(content) as {
          beats?: number[];
          beat_times?: number[];
          times?: number[];
          time_list?: number[];
        };
        const arr = parsed.beats ?? parsed.beat_times ?? parsed.times ?? parsed.time_list ?? [];
        if (Array.isArray(arr)) {
          for (const v of arr) {
            if (typeof v === 'number' && Number.isFinite(v)) {
              // CapCut external beat JSONs sometimes store milliseconds (values < 500_000 for multi-sec tracks) or microseconds
              raw.push(v);
            }
          }
        }
      }
    } catch {
      // ignore malformed external beat file
    }
  }
  const cleaned = Array.from(
    new Set(
      raw
        .filter((v) => typeof v === 'number' && Number.isFinite(v) && v >= 0)
        .map((v) => Math.round(v))
    )
  ).sort((a, b) => a - b);
  return cleaned;
}

function extractRichText(raw: string): { text: string; color?: string; strokeColor?: string; fontSize?: number } {
  const trimmed = (raw ?? '').trim();
  if (trimmed.startsWith('{')) {
    try {
      const parsed = JSON.parse(trimmed) as {
        text?: string;
        styles?: Array<{ fill?: { content?: { solid?: { color?: number[] } } }; strokes?: Array<{ content?: { solid?: { color?: number[] } } }>; size?: number }>;
      };
      const firstStyle = parsed.styles?.[0];
      const toHex = (rgb?: number[]) =>
        rgb && rgb.length >= 3
          ? `#${rgb.slice(0, 3).map((v) => Math.max(0, Math.min(255, Math.round(v * 255))).toString(16).padStart(2, '0')).join('')}`
          : undefined;
      return {
        text: typeof parsed.text === 'string' ? parsed.text : trimmed,
        color: toHex(firstStyle?.fill?.content?.solid?.color),
        strokeColor: toHex(firstStyle?.strokes?.[0]?.content?.solid?.color),
        fontSize: typeof firstStyle?.size === 'number' ? Math.round(firstStyle.size * 6) : undefined,
      };
    } catch {
      // fall through
    }
  }
  return { text: trimmed || raw };
}

function mapExternalTransitionId(rawName: string): string {
  const q = rawName.toLowerCase();
  if (/whip.*left|pan.*left|slide.*left/.test(q)) return 'whip_left';
  if (/whip.*right|pan.*right|slide.*right/.test(q)) return 'whip_right';
  if (/flash|white/.test(q)) return 'flash_white';
  if (/glitch|cyber/.test(q)) return 'glitch';
  if (/zoom.*in|pull.*in/.test(q)) return 'zoom_in';
  if (/zoom.*out|push/.test(q)) return 'zoom_out';
  if (/spin|vortex/.test(q)) return 'spin';
  if (/burn/.test(q)) return 'film_burn';
  if (/light|leak/.test(q)) return 'light_leak';
  if (/iris|circle/.test(q)) return 'iris_circle';
  if (/black|dip/.test(q)) return 'dip_black';
  if (/wipe/.test(q)) return 'wipe_left';
  if (/cube/.test(q)) return 'cube_turn';
  return 'dissolve';
}

function mapExternalVfxId(rawName: string): string {
  const q = rawName.toLowerCase();
  if (/vhs|retro|tape/.test(q)) return 'vhs';
  if (/grain|8mm|film/.test(q)) return 'super8_grain';
  if (/halat|bloom|glow/.test(q)) return 'halation';
  if (/glitch|rgb/.test(q)) return 'glitch';
  if (/shake|tremor/.test(q)) return 'perlin_shake';
  if (/blur|bokeh|focus/.test(q)) return 'gaussian_blur';
  if (/pulse|beat/.test(q)) return 'beat_pulse';
  if (/dream|mist|soft/.test(q)) return 'dreamy';
  if (/chroma|aberr/.test(q)) return 'chromatic';
  if (/prism/.test(q)) return 'prism_rainbow';
  if (/mosaic|pixel|censor/.test(q)) return 'pixel_mosaic';
  if (/neon|edge/.test(q)) return 'neon_edge';
  if (/skin|beauty|smooth/.test(q)) return 'skin_beauty';
  return 'dreamy';
}

function mapExternalLutId(rawName: string): string | null {
  const q = rawName.toLowerCase();
  if (/kodak|2383/.test(q)) return 'lut_kodak_2383';
  if (/fuji|eterna|vlog/.test(q)) return 'lut_fuji_eterna';
  if (/cinestill|800t|night/.test(q)) return 'lut_cinestill_800t';
  if (/teal|orange|cinema/.test(q)) return 'lut_teal_orange';
  if (/pastel|seoul|soft/.test(q)) return 'lut_seoul_pastel';
  if (/bw|mono|noir|leica/.test(q)) return 'lut_leica_bw';
  if (/cyber|tokyo|neon/.test(q)) return 'lut_tokyo_cyber';
  if (/golden|warm|sunset/.test(q)) return 'lut_golden_hour';
  if (/food|vivid|vibrant/.test(q)) return 'lut_food_vibrant';
  return null;
}

function mapExternalAnimation(
  rawName: string,
  animType?: string,
  duration?: number,
  target: ClipAnimationState = {}
): ClipAnimationState {
  const q = rawName.toLowerCase();
  const kind = (animType ?? '').toLowerCase();
  const dur = duration && duration > 0 ? duration : 500_000;
  if (kind === 'group' || kind === 'combo' || /pendulum|wobble|beat|distort/.test(q)) {
    if (/wobble/.test(q)) target.combo = 'wobble';
    else if (/beat|pulse/.test(q)) target.combo = 'beat_pulse';
    else if (/bounce/.test(q)) target.combo = 'zoom_bounce';
    else if (/distort|swing/.test(q)) target.combo = 'distort_swing';
    else target.combo = 'pendulum';
    return target;
  }
  if (kind === 'out' || /fade.*out|zoom.*out/.test(q)) {
    target.outDurationUs = dur;
    if (/zoom/.test(q)) target.out = 'zoom_out';
    else if (/left/.test(q)) target.out = 'slide_left';
    else if (/right/.test(q)) target.out = 'slide_right';
    else if (/down/.test(q)) target.out = 'slide_down';
    else if (/spin/.test(q)) target.out = 'spin_out';
    else target.out = 'fade_out';
    return target;
  }
  target.inDurationUs = dur;
  if (/zoom/.test(q)) target.in = 'zoom_in';
  else if (/left/.test(q)) target.in = 'slide_left';
  else if (/right/.test(q)) target.in = 'slide_right';
  else if (/up/.test(q)) target.in = 'slide_up';
  else if (/down/.test(q)) target.in = 'slide_down';
  else if (/shake/.test(q)) target.in = 'shake_in';
  else if (/bounce/.test(q)) target.in = 'bounce_in';
  else if (/spin/.test(q)) target.in = 'spin_in';
  else target.in = 'fade_in';
  return target;
}

export function exportToCapCutDraft(project: Project): CapCutDraftContent {
  const videos: CapCutDraftContent['materials']['videos'] = [];
  const audios: CapCutDraftContent['materials']['audios'] = [];
  const texts: CapCutDraftContent['materials']['texts'] = [];
  const speeds: CapCutSpeedMaterial[] = [];
  const audioFades: CapCutMaterialRef[] = [];
  const audioEffects: CapCutAudioEffectMaterial[] = [];
  const beats: CapCutBeatMaterial[] = [];

  for (const asset of Object.values(project.assets)) {
    if (asset.kind === 'audio') {
      audios.push({
        id: asset.id,
        path: asset.sourcePath,
        name: asset.name,
        duration: asset.durationUs,
        ...(asset.beatsUs && asset.beatsUs.length > 0 ? { beats: asset.beatsUs } : {}),
      });
    } else {
      videos.push({
        id: asset.id,
        path: asset.sourcePath,
        material_name: asset.name,
        duration: asset.durationUs,
        width: asset.width || project.settings.width,
        height: asset.height || project.settings.height,
        type: asset.kind === 'image' ? 'photo' : 'video',
      });
    }
  }

  const projectBeatMarkers = (project.markers ?? [])
    .filter((m) => m.kind === 'beat')
    .map((m) => Math.round(m.timeUs))
    .sort((a, b) => a - b);

  let totalDurationUs = 0;
  const sortedTracks = [...project.tracks].sort((a, b) => a.index - b.index);

  const tracks: CapCutTrack[] = sortedTracks.map((track) => {
    const trackClips = Object.values(project.clips)
      .filter((c) => c.trackId === track.id)
      .sort((a, b) => a.timelineStartUs - b.timelineStartUs);

    const segments: CapCutSegment[] = trackClips.map((clip) => {
      const endUs = clip.timelineStartUs + clip.durationUs;
      if (endUs > totalDurationUs) totalDurationUs = endUs;

      let materialId = clip.assetId ?? clip.id;
      const extraRefs: string[] = [];

      if (clip.kind === 'text' && clip.text) {
        materialId = `txt_${clip.id}`;
        texts.push({
          id: materialId,
          content: JSON.stringify({ text: clip.text.text }),
          font_size: clip.text.fontSize,
          text_color: clip.text.color,
          alignment: clip.text.align === 'left' ? 0 : clip.text.align === 'right' ? 2 : 1,
        });
      }

      const spdId = `spd_${clip.id}`;
      speeds.push({
        id: spdId,
        speed: clip.speed.rate,
        mode: clip.speed.mode === 'curve' ? 1 : 0,
        type: clip.speed.mode === 'curve' ? 'curve_speed' : 'speed',
        name: clip.speed.presetName,
        keep_tone: clip.speed.pitchPreserved,
        reverse: clip.speed.reverse,
        ...(clip.speed.mode === 'curve' && clip.speed.curvePoints.length >= 2
          ? { curve_infos: clip.speed.curvePoints }
          : {}),
      });
      extraRefs.push(spdId);

      if (clip.audio.fadeInUs > 0 || clip.audio.fadeOutUs > 0) {
        const fadeId = `fade_${clip.id}`;
        audioFades.push({
          id: fadeId,
          fade_in_duration: clip.audio.fadeInUs,
          fade_out_duration: clip.audio.fadeOutUs,
        });
        extraRefs.push(fadeId);
      }

      if (clip.audio.voicePreset && clip.audio.voicePreset !== 'none') {
        const afxId = `afx_voice_${clip.id}`;
        audioEffects.push({
          id: afxId,
          name: clip.audio.voicePreset,
          type: 'audio_effect',
          category_name: 'voice_changer',
        });
        extraRefs.push(afxId);
      }
      if (clip.audio.denoise) {
        const afxId = `afx_denoise_${clip.id}`;
        audioEffects.push({
          id: afxId,
          name: 'Denoise',
          type: 'denoise',
          denoise_level: clip.audio.denoiseStrength,
        });
        extraRefs.push(afxId);
      }
      if (clip.audio.pitchSemitones && Math.abs(clip.audio.pitchSemitones) > 0.05) {
        const afxId = `afx_pitch_${clip.id}`;
        audioEffects.push({
          id: afxId,
          name: 'Pitch Shift',
          type: 'pitch',
          pitch: clip.audio.pitchSemitones,
        });
        extraRefs.push(afxId);
      }

      if (clip.kind === 'audio') {
        const assetBeats = clip.assetId ? project.assets[clip.assetId]?.beatsUs : undefined;
        const clipBeats =
          assetBeats && assetBeats.length > 0
            ? assetBeats
            : projectBeatMarkers
                .filter((t) => t >= clip.timelineStartUs && t <= clip.timelineStartUs + clip.durationUs)
                .map((t) => t - clip.timelineStartUs + clip.sourceStartUs);
        if (clipBeats.length > 0) {
          const beatId = `beat_${clip.id}`;
          beats.push({
            id: beatId,
            type: 'beats',
            user_beats: clipBeats,
          });
          extraRefs.push(beatId);
        }
      }

      const commonKeyframes: CapCutKeyframeGroup[] = Object.entries(clip.keyframes)
        .filter(([, pts]) => pts && pts.length > 0)
        .map(([prop, pts]) => ({
          id: `kf_grp_${clip.id}_${prop}`,
          property_type: TCAPCUT_TO_CAPCUT_KF[prop as AnimatableProperty] ?? prop,
          keyframe_list: (pts ?? []).map((pt) => {
            const [x1, y1, x2, y2] = pt.easing ?? [0.42, 0, 0.58, 1];
            const isLinear = x1 === 0 && y1 === 0 && x2 === 1 && y2 === 1;
            return {
              id: pt.id,
              time_offset: pt.timeUs,
              values: [pt.value],
              curveType: isLinear ? 'Line' : 'Bezier',
              right_control: { x: x1, y: y1 },
              left_control: { x: Number((x2 - 1).toFixed(3)), y: Number((y2 - 1).toFixed(3)) },
            };
          }),
        }));

      return {
        id: clip.id,
        material_id: materialId,
        target_timerange: { start: clip.timelineStartUs, duration: clip.durationUs },
        source_timerange: { start: clip.sourceStartUs, duration: clip.sourceDurationUs },
        extra_material_refs: extraRefs,
        speed: clip.speed.rate,
        reverse: clip.speed.reverse || undefined,
        volume: clip.audio.volume,
        visible: !clip.disabled,
        clip: {
          alpha: clip.transform.opacity,
          rotation: clip.transform.rotation,
          scale: { x: clip.transform.scaleX, y: clip.transform.scaleY },
          transform: { x: clip.transform.x, y: clip.transform.y },
          flip: { horizontal: clip.transform.flipH, vertical: clip.transform.flipV },
        },
        common_keyframes: commonKeyframes,
      };
    });

    return {
      id: track.id,
      type: mapTrackTypeToCapCut(track.type),
      name: track.name,
      attribute: track.muted ? 1 : 0,
      segments,
    };
  });

  return {
    id: project.id,
    name: project.name,
    version: 360000,
    fps: project.settings.fps,
    duration: totalDurationUs,
    canvas_config: {
      width: project.settings.width,
      height: project.settings.height,
      ratio: project.settings.aspectRatio,
    },
    materials: {
      videos,
      audios,
      texts,
      speeds,
      ...(audioFades.length > 0 ? { audio_fades: audioFades } : {}),
      ...(audioEffects.length > 0 ? { audio_effects: audioEffects } : {}),
      ...(beats.length > 0 ? { beats } : {}),
    },
    tracks,
  };
}

export function importFromCapCutDraftDetailed(
  draft: CapCutDraftContent,
  projectId?: string,
  checkPathExists?: (filePath: string) => boolean,
  pathResolver?: (originalPath: string) => string | null,
  readBeatFile?: (beatPath: string) => string | null
): { project: Project; report: CapCutImportReport } {
  const id = projectId ?? draft.id ?? `proj_${Date.now()}`;
  const project = createEmptyProject(id, draft.name || 'Imported CapCut Draft');
  const mappedItems: string[] = [];
  const fallbackItems: string[] = [];
  const missingMediaSlots: CapCutSlotInfo[] = [];
  let keyframeCount = 0;
  let speedRampCount = 0;
  let audioEffectCount = 0;
  const importedBeatTimes = new Set<number>();

  project.settings.width = draft.canvas_config?.width || 1920;
  project.settings.height = draft.canvas_config?.height || 1080;
  project.settings.fps = draft.fps || 30;
  const ratio = draft.canvas_config?.ratio;
  if (
    ratio === '16:9' ||
    ratio === '9:16' ||
    ratio === '1:1' ||
    ratio === '4:3' ||
    ratio === '3:4' ||
    ratio === '2.35:1'
  ) {
    project.settings.aspectRatio = ratio;
  }

  for (const v of draft.materials?.videos ?? []) {
    const rawPath = v.path || v.material_name || '';
    const resolvedPath = pathResolver?.(rawPath) ?? rawPath;
    const asset: MediaAsset = {
      id: v.id,
      name: v.material_name || rawPath.split('/').pop() || 'Video',
      kind: v.type === 'photo' ? 'image' : 'video',
      sourcePath: resolvedPath,
      durationUs: v.duration || 5 * US_PER_SEC,
      width: v.width || 1920,
      height: v.height || 1080,
      fps: draft.fps || 30,
      hasAudio: v.type !== 'photo',
      fileSizeBytes: 0,
      createdAt: Date.now(),
      proxyStatus: 'none',
    };
    project.assets[asset.id] = asset;
  }

  for (const a of draft.materials?.audios ?? []) {
    const rawPath = a.path || a.name || '';
    const resolvedPath = pathResolver?.(rawPath) ?? rawPath;
    project.assets[a.id] = {
      id: a.id,
      name: a.name || rawPath.split('/').pop() || 'Audio',
      kind: 'audio',
      sourcePath: resolvedPath,
      durationUs: a.duration || 10 * US_PER_SEC,
      width: 0,
      height: 0,
      fps: 0,
      hasAudio: true,
      fileSizeBytes: 0,
      createdAt: Date.now(),
      proxyStatus: 'none',
      ...(Array.isArray(a.beats) && a.beats.length > 0 ? { beatsUs: a.beats } : {}),
    };
  }

  const textMap = new Map((draft.materials?.texts ?? []).map((t) => [t.id, t]));
  const speedMap = new Map((draft.materials?.speeds ?? []).map((s) => [s.id, s]));
  const transMap = new Map((draft.materials?.transitions ?? []).map((t) => [t.id, t]));
  const vfxMap = new Map([...(draft.materials?.video_effects ?? []), ...(draft.materials?.effects ?? [])].map((e) => [e.id, e]));
  const fadeMap = new Map((draft.materials?.audio_fades ?? []).map((f) => [f.id, f]));
  const audioFxMap = new Map((draft.materials?.audio_effects ?? []).map((fx) => [fx.id, fx]));
  const audioBalanceMap = new Map((draft.materials?.audio_balances ?? []).map((b) => [b.id, b]));
  const beatMap = new Map((draft.materials?.beats ?? []).map((b) => [b.id, b]));
  const filterMap = new Map((draft.materials?.filters ?? []).map((f) => [f.id, f]));
  const animMap = new Map((draft.materials?.material_animations ?? []).map((m) => [m.id, m]));

  const tracks: Track[] = [];
  let seenMainVideo = false;
  let slotCounter = 0;

  (draft.tracks ?? []).forEach((ct, idx) => {
    let type: TrackType = 'video';
    if (ct.type === 'audio') type = 'audio';
    else if (ct.type === 'text') type = 'text';
    else if (ct.type === 'filter') type = 'adjustment';
    else if (ct.type === 'effect') type = 'effect';
    else if (ct.type === 'video') {
      type = seenMainVideo ? 'overlay' : 'video';
      seenMainVideo = true;
    }

    const isMain = type === 'video' && tracks.every((t) => !t.isMain);
    const track: Track = {
      id: ct.id || `track_${idx}`,
      type,
      name: ct.name || `${type.toUpperCase()} ${idx + 1}`,
      index: idx,
      isMain,
      magnetic: isMain,
      muted: ct.attribute === 1,
      solo: false,
      hidden: false,
      locked: false,
      volume: 1,
    };
    tracks.push(track);

    for (const seg of ct.segments ?? []) {
      const textMat = textMap.get(seg.material_id);
      const asset = project.assets[seg.material_id];
      const kind: Clip['kind'] = textMat
        ? 'text'
        : type === 'audio'
          ? 'audio'
          : type === 'adjustment'
            ? 'adjustment'
            : type === 'effect'
              ? 'effect'
              : asset?.kind === 'image'
                ? 'image'
                : 'video';

      if (asset && (kind === 'video' || kind === 'image') && checkPathExists && !checkPathExists(asset.sourcePath)) {
        missingMediaSlots.push({
          slotIndex: slotCounter++,
          clipId: seg.id,
          originalPath: asset.sourcePath,
          label: asset.name || `Slot ${slotCounter}`,
          durationUs: seg.target_timerange.duration,
        });
      }

      const transform = createDefaultTransform();
      if (project.settings.aspectRatio !== '16:9') {
        transform.fillMode = 'cover';
      }
      if (seg.clip) {
        transform.opacity = seg.clip.alpha ?? 1;
        transform.rotation = seg.clip.rotation ?? 0;
        transform.scaleX = seg.clip.scale?.x ?? 1;
        transform.scaleY = seg.clip.scale?.y ?? 1;
        transform.x = seg.clip.transform?.x ?? 0;
        transform.y = seg.clip.transform?.y ?? 0;
        transform.flipH = seg.clip.flip?.horizontal ?? false;
        transform.flipV = seg.clip.flip?.vertical ?? false;
      }

      const speed = createDefaultSpeed();
      speed.rate = seg.speed ?? 1;
      if (seg.reverse) speed.reverse = true;

      const audio = createDefaultAudioState();
      audio.volume = seg.volume ?? 1;

      const colorGrade = createDefaultColorGrade();
      const effects: Clip['effects'] = [];
      let transitionIn: Clip['transitionIn'] = null;
      let clipAnimation: ClipAnimationState | undefined;

      for (const refId of seg.extra_material_refs ?? []) {
        const sp = speedMap.get(refId);
        if (sp) {
          speed.rate = sp.speed ?? speed.rate;
          if (typeof sp.keep_tone === 'boolean') speed.pitchPreserved = sp.keep_tone;
          if (sp.reverse) speed.reverse = true;
          const curvePts = normalizeSpeedCurvePoints(sp);
          if (curvePts.length >= 2 || sp.mode === 1 || sp.type === 'curve_speed') {
            if (curvePts.length >= 2) {
              speed.mode = 'curve';
              speed.curvePoints = curvePts;
              speed.presetName = mapSpeedPresetName(sp.name || sp.curve_speed?.name);
              speedRampCount++;
              mappedItems.push(`Speed Ramp (${speed.presetName}, ${curvePts.length} pts)`);
            } else {
              mappedItems.push(`Speed (${speed.rate}x)`);
            }
          } else {
            mappedItems.push(`Speed (${speed.rate}x)`);
          }
        }
        const fd = fadeMap.get(refId);
        if (fd) {
          audio.fadeInUs = fd.fade_in_duration ?? 0;
          audio.fadeOutUs = fd.fade_out_duration ?? 0;
          mappedItems.push('Audio Fade In/Out');
        }
        const afx = audioFxMap.get(refId);
        if (afx) {
          const appliedLabel = applyCapCutAudioEffect(audio, afx);
          if (appliedLabel) {
            audioEffectCount++;
            mappedItems.push(appliedLabel);
          } else {
            fallbackItems.push(`Audio Effect "${afx.name || refId}" (chưa hỗ trợ trực tiếp)`);
          }
        }
        const bal = audioBalanceMap.get(refId);
        if (bal && typeof bal.pan === 'number') {
          audio.pan = clamp(bal.pan, -1, 1);
          audioEffectCount++;
          mappedItems.push(`Audio Pan (${audio.pan.toFixed(2)})`);
        }
        const beatMat = beatMap.get(refId);
        if (beatMat) {
          const srcBeats = extractBeatTimestampsUs(beatMat, readBeatFile);
          if (srcBeats.length > 0) {
            if (asset) {
              asset.beatsUs = Array.from(new Set([...(asset.beatsUs ?? []), ...srcBeats])).sort((a, b) => a - b);
            }
            const segSrcStart = seg.source_timerange?.start ?? 0;
            const segSrcEnd = segSrcStart + (seg.source_timerange?.duration ?? seg.target_timerange.duration);
            for (const bt of srcBeats) {
              if (bt >= segSrcStart && bt <= segSrcEnd) {
                const tlTime = Math.round(seg.target_timerange.start + (bt - segSrcStart) / Math.max(0.1, speed.rate));
                importedBeatTimes.add(tlTime);
              }
            }
            mappedItems.push(`Beat Markers (${srcBeats.length})`);
          }
        }
        const tr = transMap.get(refId);
        if (tr) {
          const mapped = mapExternalTransitionId(tr.name || tr.type || '');
          transitionIn = {
            id: `tr_${refId}`,
            name: tr.name || mapped,
            type: mapped,
            durationUs: tr.duration || 450_000,
          };
          mappedItems.push(`Transition: ${tr.name || mapped}`);
        }
        const fx = vfxMap.get(refId);
        if (fx) {
          const mappedVfx = mapExternalVfxId(fx.name || fx.type || '');
          effects.push({
            id: `fx_${refId}`,
            name: fx.name || mappedVfx,
            shaderId: mappedVfx,
            intensity: 0.72,
            speed: 1,
            scale: 1,
            enabled: true,
          });
          mappedItems.push(`VFX: ${fx.name || mappedVfx} -> ${mappedVfx}`);
        }
        const flt = filterMap.get(refId);
        if (flt) {
          const mappedLut = mapExternalLutId(flt.name || flt.type || '');
          if (mappedLut) {
            colorGrade.lutId = mappedLut;
            colorGrade.lutName = flt.name || mappedLut;
            mappedItems.push(`LUT Filter: ${flt.name || mappedLut}`);
          } else {
            fallbackItems.push(`Filter "${flt.name || refId}" (dùng màu trung tính)`);
          }
        }
        const animMat = animMap.get(refId);
        if (animMat) {
          clipAnimation = clipAnimation ?? {};
          const items = animMat.animations && animMat.animations.length > 0
            ? animMat.animations
            : [{ name: animMat.name ?? 'Fade In', type: animMat.type ?? 'in', duration: animMat.duration ?? 500_000 }];
          for (const a of items) {
            mapExternalAnimation(a.name || a.category_id || '', a.type, a.duration, clipAnimation);
            mappedItems.push(`Animation: ${a.name || a.type || 'in'}`);
          }
        }
      }

      // Also propagate beats attached directly to audio materials
      if (kind === 'audio' && asset?.beatsUs && asset.beatsUs.length > 0) {
        const segSrcStart = seg.source_timerange?.start ?? 0;
        const segSrcEnd = segSrcStart + (seg.source_timerange?.duration ?? seg.target_timerange.duration);
        for (const bt of asset.beatsUs) {
          if (bt >= segSrcStart && bt <= segSrcEnd) {
            const tlTime = Math.round(seg.target_timerange.start + (bt - segSrcStart) / Math.max(0.1, speed.rate));
            importedBeatTimes.add(tlTime);
          }
        }
      }

      // Full CapCut Keyframe Curve fidelity (KFType* + Bezier easing handles)
      const keyframes: Clip['keyframes'] = {};
      for (const grp of seg.common_keyframes ?? []) {
        const targetProps = CAPCUT_KF_PROPERTY_MAP[grp.property_type];
        if (!targetProps || targetProps.length === 0) {
          fallbackItems.push(`Keyframe "${grp.property_type}" (chưa map)`);
          continue;
        }
        const sortedRaw = [...(grp.keyframe_list ?? [])].sort(
          (a, b) => (a.time_offset ?? 0) - (b.time_offset ?? 0)
        );
        const parsedPoints: KeyframePoint[] = sortedRaw.map((k, ki) => ({
          id: k.id || `kf_${seg.id}_${grp.property_type}_${ki}`,
          timeUs: Math.max(0, Math.round(k.time_offset ?? 0)),
          value: k.values?.[0] ?? 0,
          easing: parseCapCutEasing(k, sortedRaw[ki + 1]),
        }));

        if (parsedPoints.length > 0) {
          for (const prop of targetProps) {
            keyframes[prop] = parsedPoints.map((pt, pi) => ({
              ...pt,
              id: targetProps.length > 1 ? `${pt.id}_${prop}_${pi}` : pt.id,
            }));
          }
          keyframeCount += parsedPoints.length;
          mappedItems.push(`Keyframes: ${targetProps.join('/')} (${parsedPoints.length} pts)`);
        }
      }

      const rich = textMat ? extractRichText(textMat.content) : null;
      const clip: Clip = {
        id: seg.id,
        trackId: track.id,
        assetId: textMat ? null : seg.material_id,
        kind,
        name: rich ? rich.text : asset?.name ?? seg.id,
        timelineStartUs: seg.target_timerange.start,
        durationUs: seg.target_timerange.duration,
        sourceStartUs: seg.source_timerange?.start ?? 0,
        sourceDurationUs: seg.source_timerange?.duration ?? seg.target_timerange.duration,
        locked: false,
        disabled: seg.visible === false,
        transform,
        colorGrade,
        chromaKey: createDefaultChromaKey(),
        mask: createDefaultMask(),
        speed,
        audio,
        keyframes,
        text: textMat && rich
          ? {
              ...createDefaultTextStyle(rich.text),
              fontSize: rich.fontSize ?? textMat.font_size ?? 56,
              color: rich.color ?? textMat.text_color ?? '#FFFFFF',
              strokeColor: rich.strokeColor ?? '#000000',
            }
          : undefined,
        transitionIn,
        effects,
        animation: clipAnimation,
        aiMattingEnabled: false,
        autoReframeEnabled: false,
      };
      project.clips[clip.id] = clip;
      if (kind !== 'video' && kind !== 'audio' && !mappedItems.some((m) => m.includes(clip.id))) {
        mappedItems.push(`Clip ${clip.kind}: ${clip.name.slice(0, 24)}`);
      }
    }
  });

  // Also capture unreferenced top-level materials.beats if not bound via extra_material_refs
  if (importedBeatTimes.size === 0 && (draft.materials?.beats?.length ?? 0) > 0) {
    for (const beatMat of draft.materials.beats ?? []) {
      for (const bt of extractBeatTimestampsUs(beatMat, readBeatFile)) {
        importedBeatTimes.add(bt);
      }
    }
  }

  const sortedBeatTimes = Array.from(importedBeatTimes).sort((a, b) => a - b);
  sortedBeatTimes.forEach((timeUs, bi) => {
    project.markers.push({
      id: `cc_beat_${bi}_${timeUs}`,
      timeUs,
      label: `Beat #${bi + 1}`,
      color: '#F59E0B',
      kind: 'beat',
    });
  });

  if (tracks.length > 0) {
    project.tracks = tracks;
  }

  const totalItems = Math.max(1, mappedItems.length + fallbackItems.length + Object.keys(project.clips).length);
  const compatibilityPct = Math.max(50, Math.min(100, Math.round(((totalItems - fallbackItems.length) / totalItems) * 100)));

  return {
    project,
    report: {
      compatibilityPct,
      mappedItems: Array.from(new Set(mappedItems)),
      fallbackItems,
      missingMediaSlots,
      keyframeCount,
      speedRampCount,
      audioEffectCount,
      beatMarkerCount: sortedBeatTimes.length,
    },
  };
}

export function importFromCapCutDraft(draft: CapCutDraftContent, projectId?: string): Project {
  return importFromCapCutDraftDetailed(draft, projectId).project;
}
