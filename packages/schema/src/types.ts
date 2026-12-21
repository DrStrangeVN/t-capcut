/** Microseconds (1_000_000 = 1 second), matching CapCut draft precision */
export type Microseconds = number;

export const US_PER_SEC = 1_000_000;

export type AspectRatioPreset =
  | '16:9'
  | '9:16'
  | '1:1'
  | '4:3'
  | '3:4'
  | '2.35:1'
  | '2:1'
  | '1.85:1'
  | 'custom';

export type BlendMode =
  | 'normal'
  | 'multiply'
  | 'screen'
  | 'overlay'
  | 'soft_light'
  | 'hard_light'
  | 'color_dodge'
  | 'darken'
  | 'lighten'
  | 'difference'
  | 'add'
  | 'exclusion';

export type TrackType = 'video' | 'overlay' | 'audio' | 'text' | 'effect' | 'adjustment';

export type ClipKind = 'video' | 'image' | 'audio' | 'text' | 'sticker' | 'effect' | 'adjustment' | 'compound' | 'motion';

export type MaskShape = 'none' | 'linear' | 'mirror' | 'circle' | 'rectangle' | 'heart' | 'star' | 'bezier' | 'text' | 'brush';

export interface TextMaskConfig {
  text: string;
  fontFamily: string;
  fontSize: number;
  fontWeight: number;
  letterSpacing: number;
  lineHeight: number;
  align: 'left' | 'center' | 'right';
}

export interface BrushMaskStroke {
  id: string;
  points: Array<{ x: number; y: number }>; // normalized 0..1
  radius: number; // normalized 0.005..0.2
  erase?: boolean;
}

export interface BrushMaskConfig {
  strokes: BrushMaskStroke[];
  defaultRadius?: number;
}

export interface BezierMaskPoint {
  x: number; // 0..1 normalized
  y: number; // 0..1 normalized
  inX: number; // cubic handle relative/normalized 0..1
  inY: number;
  outX: number;
  outY: number;
}

export interface BezierMaskKeyframe {
  timeUs: Microseconds;
  points: BezierMaskPoint[];
}

export interface SubjectStrokeState {
  enabled: boolean;
  color: string;
  width: number; // pixels 1..32
  opacity: number; // 0..1
  style: 'solid' | 'dashed' | 'glow';
  presetId?: string;
}

export interface RetouchState {
  smoothSkin: number; // 0..1
  brighten: number; // 0..1
  glow: number; // 0..1
  teethWhiten?: number; // 0..1
  eyeBrighten?: number; // 0..1
  eyeEnlarge?: number; // 0..1
  faceSlim?: number; // 0..1
  jawSlim?: number; // 0..1
  noseSlim?: number; // 0..1
  lipColor?: string; // hex
  lipIntensity?: number; // 0..1
  blushColor?: string; // hex
  blushIntensity?: number; // 0..1
  contour?: number; // 0..1
  bodySlim?: number; // 0..1
  legLengthen?: number; // 0..1
  landmarksPath?: string | null;
}

export interface AutoEditAppliedCut {
  id: string;
  startUs: Microseconds;
  endUs: Microseconds;
  reason: 'word' | 'filler' | 'silence';
  label: string;
  restored?: boolean;
}

export interface AutoEditBatchRecord {
  id: string;
  createdAt: number;
  revisionBefore: number;
  savedDurationSec: number;
  cuts: AutoEditAppliedCut[];
  snapshotClipsBefore?: Record<string, Clip>;
}

export interface MediaAsset {
  id: string;
  name: string;
  kind: 'video' | 'audio' | 'image';
  sourcePath: string;
  proxyPath?: string | null;
  mattingMaskPath?: string | null;
  waveformPath?: string | null;
  thumbnailStripPath?: string | null;
  filmstripCols?: number;
  objectMaskPath?: string | null;
  stabilizedPath?: string | null;
  upscaledPath?: string | null;
  durationUs: Microseconds;
  width: number;
  height: number;
  fps: number;
  hasAudio: boolean;
  codecVideo?: string;
  codecAudio?: string;
  colorSpace?: 'sdr-709' | 'hdr-hlg' | 'hdr-pq';
  fileSizeBytes: number;
  createdAt: number;
  proxyStatus: 'none' | 'generating' | 'ready' | 'failed';
  beatsUs?: Microseconds[];
  scenesUs?: Microseconds[];
  transcript?: TranscriptSegment[];
  vocalsStemPath?: string | null;
  instrumentalStemPath?: string | null;
  retouchLandmarksPath?: string | null;
  ocrSubtitles?: TranscriptSegment[];
}

export interface WordTimestamp {
  text: string;
  startUs: Microseconds;
  endUs: Microseconds;
  confidence?: number;
}

export interface TranscriptSegment {
  id: string;
  startUs: Microseconds;
  endUs: Microseconds;
  text: string;
  words: WordTimestamp[];
  speaker?: string;
  isSilence?: boolean;
}

export interface KeyframePoint {
  id: string;
  timeUs: Microseconds; // Relative to clip start
  value: number;
  easing: [number, number, number, number]; // Cubic bezier [x1, y1, x2, y2]
}

export type AnimatableProperty =
  | 'x'
  | 'y'
  | 'scaleX'
  | 'scaleY'
  | 'rotation'
  | 'opacity'
  | 'volume'
  | 'blur'
  | 'brightness'
  | 'contrast'
  | 'saturation'
  | 'maskScale'
  | 'maskRoundness'
  | 'effectIntensity';

export type KeyframeMap = Partial<Record<AnimatableProperty, KeyframePoint[]>>;

export interface TransformState {
  x: number; // Normalized -1..1 or canvas pixels relative to center
  y: number;
  scaleX: number;
  scaleY: number;
  rotation: number; // Degrees
  opacity: number; // 0..1
  anchorX: number; // 0..1
  anchorY: number; // 0..1
  flipH: boolean;
  flipV: boolean;
  cropLeft: number; // 0..1
  cropRight: number;
  cropTop: number;
  cropBottom: number;
  blendMode: BlendMode;
  fillMode?: 'fit' | 'cover';
}

export interface ColorWheelValues {
  lift: [number, number, number]; // R, G, B offsets -1..1
  gamma: [number, number, number];
  gain: [number, number, number];
}

export interface ColorGradeState {
  exposure: number; // -1..1
  brightness: number; // -1..1
  contrast: number; // -1..1
  saturation: number; // -1..1
  vibrance: number; // -1..1
  temperature: number; // -1..1
  tint: number; // -1..1
  highlights: number; // -1..1
  shadows: number; // -1..1
  sharpness: number; // 0..1
  vignette: number; // 0..1
  lutId?: string | null;
  lutName?: string | null;
  lutIntensity: number; // 0..1
  wheels: ColorWheelValues;
  curves: {
    master: [number, number][]; // normalized 0..1 points
    red: [number, number][];
    green: [number, number][];
    blue: [number, number][];
  };
  hsl: Record<string, { hue: number; sat: number; lum: number }>;
}

export interface ChromaKeyState {
  enabled: boolean;
  colorHex: string;
  similarity: number; // 0..1
  smoothness: number; // 0..1
  spillSuppression: number; // 0..1
}

export interface MaskState {
  shape: MaskShape;
  centerX: number; // 0..1
  centerY: number; // 0..1
  width: number; // 0..1
  height: number; // 0..1
  rotation: number; // degrees
  feather: number; // 0..1
  roundness: number; // 0..1
  inverted: boolean;
  expand?: number; // -0.2..0.2
  bezierPoints?: BezierMaskPoint[];
  bezierClosed?: boolean;
  bezierKeyframes?: BezierMaskKeyframe[];
  textMask?: TextMaskConfig;
  brushMask?: BrushMaskConfig;
}

export interface SpeedCurvePoint {
  position: number; // 0..1 normalized source progress
  speed: number; // 0.1..10x
}

export interface SpeedState {
  mode: 'uniform' | 'curve';
  rate: number; // 0.1..16
  pitchPreserved: boolean;
  reverse: boolean;
  smoothMode?: 'none' | 'frame_blend' | 'optical_flow';
  presetName?: 'custom' | 'montage' | 'hero' | 'bullet' | 'jump_cut' | 'flash_in' | 'flash_out';
  curvePoints: SpeedCurvePoint[];
}

export interface TextStyleState {
  text: string;
  fontFamily: string;
  fontSize: number;
  fontWeight: number;
  italic: boolean;
  color: string;
  strokeColor: string;
  strokeWidth: number;
  backgroundColor: string;
  backgroundRadius: number;
  backgroundPadding: number;
  shadowColor: string;
  shadowBlur: number;
  shadowOffsetX: number;
  shadowOffsetY: number;
  align: 'left' | 'center' | 'right';
  letterSpacing: number;
  lineHeight: number;
  karaokeEnabled: boolean;
  karaokeActiveColor: string;
  karaokePreset:
    | 'none'
    | 'capcut-yellow'
    | 'hormozi-pop'
    | 'classic-pill'
    | 'liquid-glass'
    | 'sweep-fill'
    | 'neon-cyber'
    | 'minimal-podcast'
    | 'comic-punch'
    | 'doc-serif'
    | 'neon-cyan'
    | 'pop-bounce'
    | 'word-highlight';
  words?: WordTimestamp[];
  animationIn?:
    | 'none'
    | 'fade'
    | 'pop'
    | 'typewriter'
    | 'slide-up'
    | 'slide-down'
    | 'slide-left'
    | 'slide-right'
    | 'blur-in'
    | 'glitch'
    | 'zoom-slam';
  animationOut?: 'none' | 'fade' | 'pop' | 'slide-down' | 'zoom-out';
  animationLoop?: 'none' | 'float' | 'pulse' | 'neon-flicker' | 'wave' | 'shake';
  animationDurationUs?: Microseconds;
  badgeText?: string;
  roleLabel?: string;
  behindSubject?: boolean;
  highlightKeywords?: string[];
  highlightColor?: string;
  gradientColors?: [string, string];
  gradientAngle?: number;
  outerStrokeColor?: string;
  outerStrokeWidth?: number;
  extrudeDepth?: number;
  extrudeColor?: string;
  bubbleStyle?: 'none' | 'imessage_blue' | 'chat_white' | 'comic_burst' | 'neon_box' | 'glass_tag' | 'ribbon_banner' | 'sticky_note';
  curveAngle?: number;
  subtitleText?: string;
  accentBarColor?: string;
  glowColor?: string;
  glowStrength?: number;
  pinToClipId?: string | null;
  templateId?: string;
  autoEmoji?: boolean;
  autoKeywordHighlight?: boolean;
  wordPopSpring?: boolean;
}

export interface StickerState {
  presetId: string;
  category: 'creator' | 'particle' | 'badge' | 'lottie' | 'annotation' | 'frame';
  name: string;
  label?: string;
  primaryColor: string;
  secondaryColor: string;
  particleType?: 'snow' | 'rain' | 'dust' | 'hearts' | 'confetti' | 'bokeh' | null;
  iconType?: string;
  imageFilename?: string;
  lottieJson?: string | null;
  lottieDurationSec?: number;
  animationIn?: 'none' | 'pop' | 'fade' | 'slide_up' | 'slide_down' | 'zoom_slam' | 'spin_in' | 'elastic_pop' | 'glitch_in';
  animationOut?: 'none' | 'fade' | 'pop' | 'slide_down' | 'zoom_out' | 'spin_out';
  animationLoop?: 'none' | 'float' | 'pulse' | 'wobble' | 'spin' | 'shake' | 'heartbeat';
  pinToClipId?: string | null;
}

export interface TransitionConfig {
  id: string;
  name: string;
  type: string; // e.g. dissolve, whip_left, zoom_in, film_burn, iris_circle, glitch, etc.
  durationUs: Microseconds;
  easing?: 'linear' | 'easeInOut' | 'expoOut';
  customFragmentShader?: string;
}

export interface ShaderEffectInstance {
  id: string;
  name: string;
  shaderId: string;
  intensity: number; // 0..1
  speed: number; // 0..3
  scale?: number; // 0.2..3
  enabled?: boolean;
  scope?: 'clip' | 'main' | 'all';
  colorHex?: string;
  customFragmentGlsl?: string;
}

export interface AudioClipState {
  volume: number; // 0..2 (1 = 0dB)
  pan: number; // -1..1
  fadeInUs: Microseconds;
  fadeOutUs: Microseconds;
  muted: boolean;
  denoise: boolean;
  denoiseStrength: number; // 0..1
  autoDucking: boolean;
  duckAmountDb: number; // e.g. -14
  voicePreset: 'none' | 'podcast' | 'megaphone' | 'deep' | 'chipmunk' | 'robot';
  eqBands?: [number, number, number, number, number]; // dB at 80Hz, 250Hz, 1kHz, 4kHz, 12kHz (-12..+12)
  compressorEnabled?: boolean;
  noiseGateEnabled?: boolean;
  pitchSemitones?: number; // -12..+12
  voiceIsolation?: boolean;
  voiceIsolationStrength?: number; // 0..1
}

export interface MotionTrackPoint {
  timeUs: Microseconds; // Relative to clip start
  x: number; // Normalized 0..1
  y: number; // Normalized 0..1
  scale?: number;
}

export type ClipAnimInId =
  | 'none'
  | 'fade_in'
  | 'zoom_in'
  | 'zoom_slam'
  | 'blur_zoom_in'
  | 'whip_left_in'
  | 'whip_right_in'
  | 'slide_left'
  | 'slide_right'
  | 'slide_up'
  | 'slide_down'
  | 'shake_in'
  | 'bounce_in'
  | 'elastic_pop'
  | 'spin_in'
  | 'flip_3d_x'
  | 'flip_3d_y'
  | 'swing_in'
  | 'glitch_in';

export type ClipAnimOutId =
  | 'none'
  | 'fade_out'
  | 'zoom_out'
  | 'zoom_out_bounce'
  | 'blur_zoom_out'
  | 'slide_left'
  | 'slide_right'
  | 'slide_up'
  | 'slide_down'
  | 'spin_out'
  | 'flip_3d_out'
  | 'whip_out'
  | 'shrink_drop'
  | 'glitch_out'
  | 'shake_out';

export type ClipAnimComboId =
  | 'none'
  | 'pendulum'
  | 'wobble'
  | 'beat_pulse'
  | 'zoom_bounce'
  | 'distort_swing'
  | 'rock_vertical'
  | 'rock_horizontal'
  | 'handheld_float'
  | 'bounce_3d'
  | 'whip_zoom_loop'
  | 'distort_left'
  | 'distort_right'
  | 'film_jitter'
  | 'ken_burns_in'
  | 'ken_burns_out'
  | 'spin_pendulum';

export interface ClipAnimationState {
  in?: ClipAnimInId;
  out?: ClipAnimOutId;
  combo?: ClipAnimComboId;
  inDurationUs?: Microseconds;
  outDurationUs?: Microseconds;
  motionBlur?: number;
}

export interface Clip {
  id: string;
  trackId: string;
  assetId: string | null; // null for text / adjustment / effect / compound
  kind: ClipKind;
  name: string;
  timelineStartUs: Microseconds;
  durationUs: Microseconds;
  sourceStartUs: Microseconds;
  sourceDurationUs: Microseconds;
  locked: boolean;
  disabled: boolean;
  transform: TransformState;
  colorGrade: ColorGradeState;
  chromaKey: ChromaKeyState;
  mask: MaskState;
  speed: SpeedState;
  audio: AudioClipState;
  keyframes: KeyframeMap;
  text?: TextStyleState;
  sticker?: StickerState;
  transitionIn?: TransitionConfig | null;
  effects: ShaderEffectInstance[];
  aiMattingEnabled: boolean;
  autoReframeEnabled: boolean;
  prerenderHash?: string | null;
  compoundTimelineId?: string | null;
  motionTrackPoints?: MotionTrackPoint[];
  animation?: ClipAnimationState;
  retouch?: RetouchState;
  subjectStroke?: SubjectStrokeState;
  customObjectMaskPath?: string | null;
  motion?: {
    recipePath?: string | null;
    recipe: unknown;
  };
  templateSlotIndex?: number;
  templateSlotLabel?: string;
}

export interface Track {
  id: string;
  type: TrackType;
  name: string;
  index: number;
  isMain: boolean;
  magnetic: boolean;
  muted: boolean;
  solo: boolean;
  hidden: boolean;
  locked: boolean;
  volume: number;
}

export interface TimelineMarker {
  id: string;
  timeUs: Microseconds;
  label: string;
  color: string;
  kind: 'user' | 'beat' | 'scene' | 'silence';
}

export interface CanvasBackgroundConfig {
  mode: 'black' | 'blur' | 'color' | 'gradient';
  blurAmount?: number;
  color?: string;
  gradient?: [string, string];
}

export interface ProjectSettings {
  width: number;
  height: number;
  fps: number;
  aspectRatio: AspectRatioPreset;
  sampleRate: number;
  coloristMode: boolean;
  ambientGlow: boolean;
  proxyEnabled: boolean;
  autoProxy4k?: boolean;
  prerenderEnabled: boolean;
  loudnessTargetLufs: number;
  previewScale?: 1 | 0.5 | 0.25;
  canvasBackground?: CanvasBackgroundConfig;
}

export interface CustomTemplateRecord {
  id: string;
  name: string;
  categoryLabel: string;
  aspectRatio: AspectRatioPreset;
  durationUs: Microseconds;
  clipCount: number;
  previewGradient: string;
  project: Project;
  createdAt: number;
}

export interface BrandKitRecord {
  id: string;
  name: string;
  handleText?: string;
  primaryColor: string;
  secondaryColor: string;
  accentColor: string;
  fontFamily: string;
  captionPreset: TextStyleState['karaokePreset'];
  defaultLutId?: string | null;
  introSubTemplateId?: string | null;
  outroSubTemplateId?: string | null;
  createdAt: number;
  updatedAt: number;
}

export interface RetentionAuditIssue {
  id: string;
  severity: 'high' | 'medium' | 'low';
  category: 'hook' | 'pacing' | 'dead_air' | 'captions' | 'audio' | 'visual_variety';
  title: string;
  detail: string;
  timeUs?: Microseconds;
  durationUs?: Microseconds;
  targetClipId?: string;
  autoFixable: boolean;
}

export interface RetentionAuditReport {
  projectId: string;
  score: number; // 0..100
  grade: 'S' | 'A' | 'B' | 'C' | 'D';
  metrics: {
    totalDurationSec: number;
    videoClipCount: number;
    avgShotLengthSec: number;
    deadAirGapCount: number;
    deadAirTotalSec: number;
    captionCoveragePct: number;
    transitionCount: number;
    hasHookInFirst3s: boolean;
    hasMusicBed: boolean;
  };
  issues: RetentionAuditIssue[];
  recommendedPlan: ChatCutPlan;
}

export interface ScriptSceneSpec {
  index: number;
  heading: string;
  narration: string;
  onScreenText: string;
  durationSec: number;
  visualCue?: string;
  transitionId?: string;
}

export interface SavedLutAsset {
  id: string;
  title: string;
  size: number;
  filePath?: string | null;
  cubeContent?: string | null;
}

export interface Project {
  id: string;
  name: string;
  revision?: number;
  createdAt: number;
  updatedAt: number;
  settings: ProjectSettings;
  assets: Record<string, MediaAsset>;
  luts?: Record<string, SavedLutAsset>;
  tracks: Track[];
  clips: Record<string, Clip>;
  markers: TimelineMarker[];
  nestedTimelines?: Record<string, { id: string; name: string; tracks: Track[]; clips: Record<string, Clip> }>;
  autoEditHistory?: AutoEditBatchRecord[];
  inPointUs?: Microseconds | null;
  outPointUs?: Microseconds | null;
  templateId?: string | null;
  brandKitId?: string | null;
}

export interface CommandEntry {
  id: string;
  projectId: string;
  parentId: string | null;
  label: string;
  timestamp: number;
  forwardPatch: unknown;
  inversePatch: unknown;
}

export interface ChatCutDiffOp {
  op:
    | 'split'
    | 'delete'
    | 'trim'
    | 'add_caption'
    | 'apply_color'
    | 'apply_transform'
    | 'apply_audio'
    | 'set_speed'
    | 'add_effect'
    | 'add_marker'
    | 'set_aspect'
    | 'apply_template'
    | 'add_transition'
    | 'add_sticker'
    | 'add_music'
    | 'beat_cut'
    | 'apply_lut'
    | 'reframe_face'
    | 'text_behind_subject'
    | 'voiceover_tts'
    | 'remove_fillers'
    | 'apply_animation'
    | 'insert_sub_template'
    | 'auto_beat_montage'
    | 'add_text_template'
    | 'apply_brand_kit'
    | 'close_gaps'
    | 'add_hook_title'
    | 'batch_restyle_captions'
    | 'auto_duck_music'
    | 'script_to_video';
  description: string;
  targetClipId?: string;
  timeUs?: Microseconds;
  durationUs?: Microseconds;
  payload?: Record<string, unknown>;
}

export interface ChatCutPlan {
  id: string;
  prompt: string;
  summary: string;
  ops: ChatCutDiffOp[];
  estimatedTimeSavedSec?: number;
}

export function createDefaultTransform(): TransformState {
  return {
    x: 0,
    y: 0,
    scaleX: 1,
    scaleY: 1,
    rotation: 0,
    opacity: 1,
    anchorX: 0.5,
    anchorY: 0.5,
    flipH: false,
    flipV: false,
    cropLeft: 0,
    cropRight: 0,
    cropTop: 0,
    cropBottom: 0,
    blendMode: 'normal',
  };
}

export function createDefaultColorGrade(): ColorGradeState {
  return {
    exposure: 0,
    brightness: 0,
    contrast: 0,
    saturation: 0,
    vibrance: 0,
    temperature: 0,
    tint: 0,
    highlights: 0,
    shadows: 0,
    sharpness: 0,
    vignette: 0,
    lutId: null,
    lutName: null,
    lutIntensity: 1,
    wheels: {
      lift: [0, 0, 0],
      gamma: [0, 0, 0],
      gain: [0, 0, 0],
    },
    curves: {
      master: [
        [0, 0],
        [1, 1],
      ],
      red: [
        [0, 0],
        [1, 1],
      ],
      green: [
        [0, 0],
        [1, 1],
      ],
      blue: [
        [0, 0],
        [1, 1],
      ],
    },
    hsl: {
      red: { hue: 0, sat: 0, lum: 0 },
      orange: { hue: 0, sat: 0, lum: 0 },
      yellow: { hue: 0, sat: 0, lum: 0 },
      green: { hue: 0, sat: 0, lum: 0 },
      aqua: { hue: 0, sat: 0, lum: 0 },
      blue: { hue: 0, sat: 0, lum: 0 },
      purple: { hue: 0, sat: 0, lum: 0 },
      magenta: { hue: 0, sat: 0, lum: 0 },
    },
  };
}

export function createDefaultChromaKey(): ChromaKeyState {
  return {
    enabled: false,
    colorHex: '#00ff00',
    similarity: 0.25,
    smoothness: 0.1,
    spillSuppression: 0.3,
  };
}

export function createDefaultMask(): MaskState {
  return {
    shape: 'none',
    centerX: 0.5,
    centerY: 0.5,
    width: 0.6,
    height: 0.6,
    rotation: 0,
    feather: 0.05,
    roundness: 0.05,
    inverted: false,
  };
}

export function createDefaultSpeed(): SpeedState {
  return {
    mode: 'uniform',
    rate: 1,
    pitchPreserved: true,
    reverse: false,
    presetName: 'custom',
    curvePoints: [
      { position: 0, speed: 1 },
      { position: 0.5, speed: 1 },
      { position: 1, speed: 1 },
    ],
  };
}

export function createDefaultAudioState(): AudioClipState {
  return {
    volume: 1,
    pan: 0,
    fadeInUs: 0,
    fadeOutUs: 0,
    muted: false,
    denoise: false,
    denoiseStrength: 0.6,
    autoDucking: false,
    duckAmountDb: -14,
    voicePreset: 'none',
    eqBands: [0, 0, 0, 0, 0],
    compressorEnabled: false,
    noiseGateEnabled: false,
    pitchSemitones: 0,
  };
}

export function createDefaultTextStyle(text = 'T-CapCut Title'): TextStyleState {
  return {
    text,
    fontFamily: 'Inter, -apple-system, BlinkMacSystemFont, sans-serif',
    fontSize: 56,
    fontWeight: 700,
    italic: false,
    color: '#FFFFFF',
    strokeColor: '#000000',
    strokeWidth: 4,
    backgroundColor: 'rgba(10, 12, 18, 0)',
    backgroundRadius: 12,
    backgroundPadding: 14,
    shadowColor: 'rgba(0, 0, 0, 0.65)',
    shadowBlur: 12,
    shadowOffsetX: 0,
    shadowOffsetY: 4,
    align: 'center',
    letterSpacing: 0,
    lineHeight: 1.25,
    karaokeEnabled: false,
    karaokeActiveColor: '#FFD60A',
    karaokePreset: 'capcut-yellow',
    animationIn: 'pop',
    animationDurationUs: 250_000,
  };
}

export function createDefaultSubjectStroke(): SubjectStrokeState {
  return {
    enabled: false,
    color: '#FFFFFF',
    width: 6,
    opacity: 1,
    style: 'solid',
  };
}

export function createDefaultRetouch(): RetouchState {
  return {
    smoothSkin: 0,
    brighten: 0,
    glow: 0,
    teethWhiten: 0,
    eyeBrighten: 0,
    eyeEnlarge: 0,
    faceSlim: 0,
    jawSlim: 0,
    noseSlim: 0,
    lipColor: '#d94668',
    lipIntensity: 0,
    blushColor: '#f472b6',
    blushIntensity: 0,
    contour: 0,
    bodySlim: 0,
    legLengthen: 0,
    landmarksPath: null,
  };
}

export function createEmptyProject(id: string, name = 'Dự án T-CapCut Mới'): Project {
  const now = Date.now();
  return {
    id,
    name,
    revision: 1,
    createdAt: now,
    updatedAt: now,
    settings: {
      width: 1920,
      height: 1080,
      fps: 30,
      aspectRatio: '16:9',
      sampleRate: 48000,
      coloristMode: false,
      ambientGlow: true,
      proxyEnabled: true,
      prerenderEnabled: true,
      loudnessTargetLufs: -14,
    },
    assets: {},
    tracks: [
      { id: 'track_effect_1', type: 'effect', name: 'Effects / LUTs', index: 4, isMain: false, magnetic: false, muted: false, solo: false, hidden: false, locked: false, volume: 1 },
      { id: 'track_text_1', type: 'text', name: 'Text & Captions', index: 3, isMain: false, magnetic: false, muted: false, solo: false, hidden: false, locked: false, volume: 1 },
      { id: 'track_overlay_1', type: 'overlay', name: 'Overlay / PiP', index: 2, isMain: false, magnetic: false, muted: false, solo: false, hidden: false, locked: false, volume: 1 },
      { id: 'track_main', type: 'video', name: 'Main Track', index: 1, isMain: true, magnetic: true, muted: false, solo: false, hidden: false, locked: false, volume: 1 },
      { id: 'track_audio_1', type: 'audio', name: 'Audio / Music', index: 0, isMain: false, magnetic: false, muted: false, solo: false, hidden: false, locked: false, volume: 1 },
    ],
    clips: {},
    markers: [],
    nestedTimelines: {},
  };
}

export const ASPECT_RATIO_DIMENSIONS: Record<Exclude<AspectRatioPreset, 'custom'>, { width: number; height: number }> = {
  '16:9': { width: 1920, height: 1080 },
  '9:16': { width: 1080, height: 1920 },
  '1:1': { width: 1080, height: 1080 },
  '4:3': { width: 1440, height: 1080 },
  '3:4': { width: 1080, height: 1440 },
  '2.35:1': { width: 1920, height: 816 },
  '2:1': { width: 1920, height: 960 },
  '1.85:1': { width: 1920, height: 1038 },
};

// ---------------- T-CapCut v12.0.0 Shared Types ----------------

export interface FootageSearchResult {
  videoId: string;
  title: string;
  channel: string;
  durationSec: number;
  durationLabel: string;
  viewCountText?: string;
  publishedText?: string;
  thumbnailUrl: string;
  url: string;
  isShort: boolean;
}

export interface FootageHeatmapMarker {
  startSec: number;
  endSec: number;
  intensity: number; // 0..1 normalized replay heat
}

export interface FootageHeatmapData {
  videoId: string;
  title?: string;
  durationSec: number;
  markers: FootageHeatmapMarker[];
  peaks: Array<{ startSec: number; endSec: number; intensity: number; label: string }>;
  source: 'innertube' | 'yt-dlp' | 'fallback';
  cached: boolean;
}

export interface FootageFormatItem {
  formatId: string;
  ext: string;
  height: number;
  width?: number;
  fps?: number;
  vcodec?: string;
  acodec?: string;
  filesizeApprox?: number;
  label: string;
}

export interface FootageCutRange {
  id: string;
  startSec: number;
  endSec: number;
  label?: string;
  qualityHeight?: number;
}

export interface FootageCutArtifact {
  cutId: string;
  videoId: string;
  label: string;
  startSec: number;
  endSec: number;
  durationSec: number;
  filePath: string;
  fileSizeBytes: number;
  width: number;
  height: number;
}

export interface FootageCutJobRecord {
  id: string;
  videoId: string;
  videoUrl: string;
  videoTitle: string;
  status: 'queued' | 'running' | 'done' | 'error' | 'cancelled';
  progressPct: number;
  completedCuts: number;
  totalCuts: number;
  cuts: FootageCutArtifact[];
  error?: string;
  createdAt: number;
  updatedAt: number;
}

export interface FootageProjectRecord {
  id: string;
  name: string;
  videoId?: string;
  videoUrl?: string;
  cuts: FootageCutArtifact[];
  createdAt: number;
  updatedAt: number;
}

export type VoiceStudioEngineId = 'edge-tts' | 'vieneu-v3' | 'audio8-int4' | 'kokoro' | 'macos-say';

export interface VoiceStudioVoiceItem {
  id: string;
  name: string;
  engine: VoiceStudioEngineId;
  language: string;
  region?: string;
  gender: 'female' | 'male' | 'neutral';
  style: string;
  sampleRateHz?: number;
  cloned?: boolean;
  refAudioPath?: string;
  refText?: string;
}

export interface ClonedVoiceRecord {
  id: string;
  name: string;
  engine: 'vieneu-v3' | 'audio8-int4';
  language: string;
  samplePath: string;
  denoisedPath?: string | null;
  referenceText: string;
  durationSec: number;
  denoised: boolean;
  createdAt: number;
  updatedAt: number;
}

export interface VoiceStudioGenerateRequest {
  text: string;
  engine?: VoiceStudioEngineId;
  voiceId?: string;
  clonedVoiceId?: string;
  language?: string;
  speed?: number; // 0.5..2.0
  pitchSemitones?: number; // -12..+12
  pauseMs?: number; // 0..1500 inter-sentence pause
  stability?: number; // 0..1
  similarity?: number; // 0..1
  trimSilence?: boolean;
  projectId?: string;
  insertAtSec?: number;
  insertCaptions?: boolean;
}

export type RecapTemplateMode = 'movie_recap' | 'discovery_process' | 'universal_recap';
export type RecapSentenceAudioMode = 'AI_VOICE' | 'ORIGINAL_VOICE' | 'ASMR_BREAK';

export interface RecapSentenceItem {
  id: string;
  actNumber: number; // 0 (Hook) .. 7
  text: string;
  audioMode: RecapSentenceAudioMode;
  matchedStartSec: number;
  matchedEndSec: number;
  confidence: number;
  pauseAfterMs?: number;
}

export interface RecapActSection {
  actNumber: number; // 0..7
  code: string;
  title: string;
  summary: string;
  startSec: number;
  endSec: number;
  sentences: RecapSentenceItem[];
}

export interface RecapPlanRecord {
  id: string;
  projectId: string;
  sourceAssetId: string;
  mode: RecapTemplateMode;
  language: string;
  titleFormulas: Array<{ formula: string; title: string; hookScore: number }>;
  selectedTitle: string;
  youtubeTimestamps: string;
  acts: RecapActSection[];
  estimatedDurationSec: number;
  createdAt: number;
  updatedAt: number;
}

export interface RecapSnapshotRecord {
  id: string;
  projectId: string;
  name: string;
  mode: RecapTemplateMode;
  plan: RecapPlanRecord;
  createdAt: number;
}

export interface RhythmFormulaMetric {
  id: string;
  index: number; // 1..22
  name: string;
  category: 'dynamics' | 'spectral' | 'rhythm' | 'vocal' | 'mastering';
  value: number;
  unit: string;
  score: number; // 0..100
  status: 'optimal' | 'warn' | 'fix';
  recommendation: string;
}

export interface AudioRhythmDiagnosisReport {
  assetId?: string;
  filePath: string;
  durationSec: number;
  sampleRate: number;
  overallScore: number;
  grade: 'S' | 'A' | 'B' | 'C' | 'D';
  estimatedBpm: number;
  beatTimesSec: number[];
  formulas: RhythmFormulaMetric[];
  suggestedActions: Array<{ id: string; label: string; effect: string }>;
}

export type FavoriteCategory =
  | 'fonts'
  | 'text'
  | 'vfx'
  | 'luts'
  | 'transitions'
  | 'animations'
  | 'music'
  | 'sfx'
  | 'stickers'
  | 'voices'
  | 'templates';

export interface FavoriteRecord {
  category: FavoriteCategory;
  itemId: string;
  label?: string;
  createdAt: number;
}

export interface OtaReleaseInfo {
  currentVersion: string;
  latestVersion: string;
  updateAvailable: boolean;
  releaseUrl: string;
  releaseNotes: string;
  publishedAt?: string;
  dmgAsset?: { name: string; url: string; sizeBytes: number } | null;
  sha256Asset?: { name: string; url: string } | null;
  offlineFallback?: boolean;
}
