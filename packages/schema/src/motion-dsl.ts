// language: TypeScript, file: packages/schema/src/motion-dsl.ts, runtime: Node.js/Browser, target: T-CapCut Schema
/**
 * Procedural Motion Graphics Recipe DSL (100% Local Offline).
 * Agents & creators author declarative JSON recipes (geometry + motion verbs) instead of raw keyframes;
 * the engine compiles and evaluates them deterministically across Preview, Contact-Sheet QA, and Export.
 */

export type MotionNodeType =
  | 'rect'
  | 'ellipse'
  | 'line'
  | 'path'
  | 'text'
  | 'group'
  | 'image'
  | 'camera';

export type MotionVerbType =
  | 'fade_in'
  | 'fade_out'
  | 'draw_on'
  | 'pop'
  | 'slide'
  | 'orbit'
  | 'twinkle'
  | 'shake'
  | 'pulse'
  | 'spin'
  | 'counter'
  | 'typewriter'
  | 'bounce'
  | 'wipe'
  | 'zoom';

export type MotionEasingName = 'linear' | 'ease_out' | 'ease_in' | 'ease_in_out' | 'spring' | 'expo_out';

export interface MotionVerbSpec {
  verb: MotionVerbType;
  start?: number; // seconds, default 0
  dur?: number; // seconds, default 0.6
  easing?: MotionEasingName;
  from?: [number, number] | number;
  to?: [number, number] | number;
  amp?: number; // shake/pulse/bounce/orbit radius
  freq?: number; // Hz for twinkle/shake/pulse/orbit
  dir?: 'left' | 'right' | 'up' | 'down';
  prefix?: string; // counter prefix e.g. "$"
  suffix?: string; // counter suffix e.g. "%" or "K"
  decimals?: number; // counter decimal precision
  seed?: number;
}

export interface MotionNodeSpec {
  id: string;
  type: MotionNodeType;
  x?: number; // canvas coordinates (or 0..width)
  y?: number;
  w?: number;
  h?: number;
  x2?: number; // for line
  y2?: number;
  radius?: number; // corner radius for rect
  d?: string; // SVG path data for type='path'
  text?: string;
  fontFamily?: string;
  fontSize?: number;
  fontWeight?: number;
  align?: 'left' | 'center' | 'right';
  fill?: string;
  stroke?: string;
  strokeWidth?: number;
  opacity?: number;
  rotation?: number; // degrees
  scaleX?: number;
  scaleY?: number;
  shadowBlur?: number;
  shadowColor?: string;
  imagePath?: string;
  children?: MotionNodeSpec[];
  motion?: MotionVerbSpec[];
}

export interface MotionRecipe {
  name: string;
  width?: number; // default 1920
  height?: number; // default 1080
  fps?: number; // default 30
  durationSec: number;
  background?: string; // 'transparent' or hex/rgba
  nodes: MotionNodeSpec[];
}

export interface MotionValidationError {
  path: string;
  message: string;
}

export interface MotionCompiledScene {
  version: 1;
  name: string;
  width: number;
  height: number;
  fps: number;
  durationSec: number;
  background: string;
  nodes: MotionNodeSpec[];
  warnings: string[];
  stats: {
    nodeCount: number;
    verbCount: number;
    frameCount: number;
  };
}

export interface MotionEvaluatedNode {
  id: string;
  type: MotionNodeType;
  x: number;
  y: number;
  w: number;
  h: number;
  x2: number;
  y2: number;
  radius: number;
  d: string;
  text: string;
  fontFamily: string;
  fontSize: number;
  fontWeight: number;
  align: 'left' | 'center' | 'right';
  fill: string;
  stroke: string;
  strokeWidth: number;
  opacity: number;
  rotation: number;
  scaleX: number;
  scaleY: number;
  shadowBlur: number;
  shadowColor: string;
  drawProgress: number; // 0..1 for draw_on
  wipeProgress: number; // 0..1 for wipe
  wipeDir: 'left' | 'right' | 'up' | 'down';
  children: MotionEvaluatedNode[];
}

export interface MotionEvaluatedFrame {
  timeSec: number;
  width: number;
  height: number;
  background: string;
  camera: {
    x: number;
    y: number;
    zoom: number;
    rotation: number;
  };
  nodes: MotionEvaluatedNode[];
}

export const MOTION_VERB_DOCS: Record<
  MotionVerbType,
  { summary: string; params: string[]; example: MotionVerbSpec }
> = {
  fade_in: {
    summary: 'Smoothly fades node opacity from 0 to target opacity.',
    params: ['start', 'dur', 'easing'],
    example: { verb: 'fade_in', start: 0, dur: 0.4, easing: 'ease_out' },
  },
  fade_out: {
    summary: 'Fades node opacity down to 0 at end of interval.',
    params: ['start', 'dur', 'easing'],
    example: { verb: 'fade_out', start: 2.4, dur: 0.4, easing: 'ease_in' },
  },
  draw_on: {
    summary: 'Draws SVG path/line/rect/ellipse stroke progressively from 0% to 100%.',
    params: ['start', 'dur', 'easing'],
    example: { verb: 'draw_on', start: 0.1, dur: 0.9, easing: 'expo_out' },
  },
  pop: {
    summary: 'Spring overshoot scale-in from 0 to 1.',
    params: ['start', 'dur', 'amp'],
    example: { verb: 'pop', start: 0, dur: 0.45, amp: 1.15 },
  },
  slide: {
    summary: 'Translates node from offset [dx, dy] (or directional dir) into resting x, y.',
    params: ['start', 'dur', 'dir', 'from', 'to', 'easing'],
    example: { verb: 'slide', start: 0, dur: 0.5, dir: 'up', amp: 80, easing: 'expo_out' },
  },
  orbit: {
    summary: 'Moves node along a circular orbit of radius amp at freq Hz.',
    params: ['start', 'dur', 'amp', 'freq'],
    example: { verb: 'orbit', start: 0, dur: 4, amp: 40, freq: 0.5 },
  },
  twinkle: {
    summary: 'Deterministic sinusoidal opacity shimmer (ideal for stars/sparkles).',
    params: ['start', 'dur', 'amp', 'freq', 'seed'],
    example: { verb: 'twinkle', start: 0, dur: 4, amp: 0.6, freq: 2.5, seed: 7 },
  },
  shake: {
    summary: 'Deterministic high-frequency micro-shake on x/y/rotation.',
    params: ['start', 'dur', 'amp', 'freq', 'seed'],
    example: { verb: 'shake', start: 0.3, dur: 0.35, amp: 12, freq: 24, seed: 3 },
  },
  pulse: {
    summary: 'Breathing scale rhythm around 1.0.',
    params: ['start', 'dur', 'amp', 'freq'],
    example: { verb: 'pulse', start: 0.5, dur: 3, amp: 0.08, freq: 1.5 },
  },
  spin: {
    summary: 'Continuous or bounded rotation in degrees (from -> to).',
    params: ['start', 'dur', 'from', 'to', 'easing'],
    example: { verb: 'spin', start: 0, dur: 2, from: 0, to: 360, easing: 'linear' },
  },
  counter: {
    summary: 'Animates numeric text from `from` to `to` with prefix/suffix/decimals.',
    params: ['start', 'dur', 'from', 'to', 'prefix', 'suffix', 'decimals', 'easing'],
    example: { verb: 'counter', start: 0.2, dur: 1.4, from: 0, to: 100, suffix: '%', decimals: 0, easing: 'expo_out' },
  },
  typewriter: {
    summary: 'Reveals text character by character over dur seconds.',
    params: ['start', 'dur'],
    example: { verb: 'typewriter', start: 0.2, dur: 1.2 },
  },
  bounce: {
    summary: 'Elastic vertical bounce settling onto resting y.',
    params: ['start', 'dur', 'amp'],
    example: { verb: 'bounce', start: 0, dur: 0.8, amp: 60 },
  },
  wipe: {
    summary: 'Clips node reveal cleanly along left/right/up/down edge.',
    params: ['start', 'dur', 'dir', 'easing'],
    example: { verb: 'wipe', start: 0, dur: 0.5, dir: 'right', easing: 'expo_out' },
  },
  zoom: {
    summary: 'Scales node or camera smoothly from `from` to `to`.',
    params: ['start', 'dur', 'from', 'to', 'easing'],
    example: { verb: 'zoom', start: 0, dur: 3, from: 1.0, to: 1.12, easing: 'ease_in_out' },
  },
};

const VALID_NODE_TYPES = new Set<MotionNodeType>([
  'rect',
  'ellipse',
  'line',
  'path',
  'text',
  'group',
  'image',
  'camera',
]);
const VALID_VERBS = new Set<MotionVerbType>(Object.keys(MOTION_VERB_DOCS) as MotionVerbType[]);

function clamp01(v: number): number {
  return Math.max(0, Math.min(1, v));
}

function detRand(seed: number): number {
  const s = Math.sin(seed * 12.9898 + 78.233) * 43758.5453;
  return s - Math.floor(s);
}

export function evalMotionEasing(t: number, easing: MotionEasingName = 'ease_out'): number {
  const x = clamp01(t);
  switch (easing) {
    case 'linear':
      return x;
    case 'ease_in':
      return x * x * x;
    case 'ease_out':
      return 1 - Math.pow(1 - x, 3);
    case 'ease_in_out':
      return x < 0.5 ? 4 * x * x * x : 1 - Math.pow(-2 * x + 2, 3) / 2;
    case 'expo_out':
      return x >= 1 ? 1 : 1 - Math.pow(2, -10 * x);
    case 'spring': {
      if (x <= 0) return 0;
      if (x >= 1) return 1;
      const c4 = (2 * Math.PI) / 3;
      return Math.pow(2, -10 * x) * Math.sin((x * 10 - 0.75) * c4) + 1;
    }
    default:
      return 1 - Math.pow(1 - x, 3);
  }
}

export function validateMotionRecipe(recipe: unknown): MotionValidationError[] {
  const errors: MotionValidationError[] = [];
  if (!recipe || typeof recipe !== 'object') {
    return [{ path: '$', message: 'recipe must be a JSON object' }];
  }
  const r = recipe as Partial<MotionRecipe>;
  if (!r.name || typeof r.name !== 'string' || !r.name.trim()) {
    errors.push({ path: 'name', message: 'name must be a non-empty string' });
  }
  if (typeof r.durationSec !== 'number' || !Number.isFinite(r.durationSec) || r.durationSec <= 0 || r.durationSec > 120) {
    errors.push({ path: 'durationSec', message: 'durationSec must be a number in (0, 120]' });
  }
  if (r.width !== undefined && (typeof r.width !== 'number' || r.width < 64 || r.width > 4096)) {
    errors.push({ path: 'width', message: 'width must be between 64 and 4096' });
  }
  if (r.height !== undefined && (typeof r.height !== 'number' || r.height < 64 || r.height > 4096)) {
    errors.push({ path: 'height', message: 'height must be between 64 and 4096' });
  }
  if (!Array.isArray(r.nodes) || r.nodes.length === 0) {
    errors.push({ path: 'nodes', message: 'nodes must be a non-empty array' });
    return errors;
  }

  const validateNodes = (nodes: MotionNodeSpec[], basePath: string, depth: number) => {
    if (depth > 8) {
      errors.push({ path: basePath, message: 'nesting depth exceeds limit of 8' });
      return;
    }
    nodes.forEach((node, idx) => {
      const p = `${basePath}[${idx}]`;
      if (!node || typeof node !== 'object') {
        errors.push({ path: p, message: 'node must be an object' });
        return;
      }
      if (!node.id || typeof node.id !== 'string') {
        errors.push({ path: `${p}.id`, message: 'node.id must be a non-empty string' });
      }
      if (!VALID_NODE_TYPES.has(node.type)) {
        errors.push({
          path: `${p}.type`,
          message: `unknown node type "${String(node.type)}" (allowed: ${Array.from(VALID_NODE_TYPES).join(', ')})`,
        });
      }
      if (node.type === 'path' && (!node.d || typeof node.d !== 'string')) {
        errors.push({ path: `${p}.d`, message: 'path node requires SVG path string `d`' });
      }
      if (node.motion !== undefined) {
        if (!Array.isArray(node.motion)) {
          errors.push({ path: `${p}.motion`, message: 'motion must be an array of verb objects' });
        } else {
          node.motion.forEach((m, mi) => {
            const mp = `${p}.motion[${mi}]`;
            if (!m || !VALID_VERBS.has(m.verb)) {
              errors.push({
                path: `${mp}.verb`,
                message: `unknown verb "${String(m?.verb)}" (allowed: ${Array.from(VALID_VERBS).join(', ')})`,
              });
            }
            if (m?.start !== undefined && (typeof m.start !== 'number' || m.start < 0)) {
              errors.push({ path: `${mp}.start`, message: 'start must be >= 0' });
            }
            if (m?.dur !== undefined && (typeof m.dur !== 'number' || m.dur <= 0)) {
              errors.push({ path: `${mp}.dur`, message: 'dur must be > 0' });
            }
          });
        }
      }
      if (node.children !== undefined) {
        if (!Array.isArray(node.children)) {
          errors.push({ path: `${p}.children`, message: 'children must be an array' });
        } else {
          validateNodes(node.children, `${p}.children`, depth + 1);
        }
      }
    });
  };

  validateNodes(r.nodes, 'nodes', 0);
  return errors;
}

export function compileMotionRecipe(
  recipe: MotionRecipe
): { ok: true; scene: MotionCompiledScene } | { ok: false; errors: MotionValidationError[] } {
  const errors = validateMotionRecipe(recipe);
  if (errors.length > 0) {
    return { ok: false, errors };
  }

  const width = Math.round(recipe.width ?? 1920);
  const height = Math.round(recipe.height ?? 1080);
  const fps = Math.max(15, Math.min(120, Math.round(recipe.fps ?? 30)));
  const durationSec = Math.round(recipe.durationSec * 1000) / 1000;
  const warnings: string[] = [];
  let nodeCount = 0;
  let verbCount = 0;

  const countTree = (nodes: MotionNodeSpec[]) => {
    for (const n of nodes) {
      nodeCount++;
      if (n.motion) {
        verbCount += n.motion.length;
        for (const v of n.motion) {
          const st = v.start ?? 0;
          if (st >= durationSec) {
            warnings.push(`Node "${n.id}" verb "${v.verb}" starts at ${st}s >= scene duration ${durationSec}s`);
          }
        }
      }
      if (n.children) countTree(n.children);
    }
  };
  countTree(recipe.nodes);

  return {
    ok: true,
    scene: {
      version: 1,
      name: recipe.name.trim(),
      width,
      height,
      fps,
      durationSec,
      background: recipe.background ?? 'transparent',
      nodes: structuredClone(recipe.nodes),
      warnings,
      stats: {
        nodeCount,
        verbCount,
        frameCount: Math.max(1, Math.round(durationSec * fps)),
      },
    },
  };
}

function evaluateNode(node: MotionNodeSpec, t: number): MotionEvaluatedNode {
  let x = node.x ?? 0;
  let y = node.y ?? 0;
  const w = node.w ?? 240;
  const h = node.h ?? 100;
  const x2 = node.x2 ?? x + w;
  const y2 = node.y2 ?? y;
  let opacity = node.opacity ?? 1;
  let rotation = node.rotation ?? 0;
  let scaleX = node.scaleX ?? 1;
  let scaleY = node.scaleY ?? 1;
  let drawProgress = 1;
  let wipeProgress = 1;
  let wipeDir: 'left' | 'right' | 'up' | 'down' = 'right';
  let text = node.text ?? '';

  for (const m of node.motion ?? []) {
    const start = m.start ?? 0;
    const dur = Math.max(0.01, m.dur ?? 0.6);
    const local = t - start;
    const rawP = clamp01(local / dur);
    const eased = evalMotionEasing(rawP, m.easing ?? 'ease_out');

    switch (m.verb) {
      case 'fade_in': {
        opacity *= local < 0 ? 0 : eased;
        break;
      }
      case 'fade_out': {
        if (local >= 0) {
          opacity *= 1 - eased;
        }
        break;
      }
      case 'draw_on': {
        drawProgress = local < 0 ? 0 : Math.min(drawProgress, eased);
        break;
      }
      case 'pop': {
        if (local < 0) {
          scaleX = 0;
          scaleY = 0;
          opacity = 0;
        } else {
          const sp = evalMotionEasing(rawP, 'spring');
          const peak = m.amp ?? 1.0;
          const s = Math.max(0, sp * (peak > 1 ? 1 + (peak - 1) * Math.sin(rawP * Math.PI) : 1));
          scaleX *= s;
          scaleY *= s;
        }
        break;
      }
      case 'slide': {
        const amp = m.amp ?? 90;
        let fx = 0;
        let fy = 0;
        if (Array.isArray(m.from)) {
          fx = m.from[0];
          fy = m.from[1];
        } else if (m.dir === 'left') {
          fx = amp;
        } else if (m.dir === 'right') {
          fx = -amp;
        } else if (m.dir === 'down') {
          fy = -amp;
        } else {
          fy = amp; // 'up' enters from below
        }
        const tx = Array.isArray(m.to) ? m.to[0] : 0;
        const ty = Array.isArray(m.to) ? m.to[1] : 0;
        const factor = local < 0 ? 0 : eased;
        x += fx + (tx - fx) * factor;
        y += fy + (ty - fy) * factor;
        break;
      }
      case 'orbit': {
        if (local >= 0 && local <= dur) {
          const radius = m.amp ?? 36;
          const freq = m.freq ?? 0.5;
          const angle = local * freq * Math.PI * 2;
          x += Math.cos(angle) * radius;
          y += Math.sin(angle) * radius;
        }
        break;
      }
      case 'twinkle': {
        const freq = m.freq ?? 2.2;
        const amp = m.amp ?? 0.55;
        const phase = detRand((m.seed ?? 1) + 17) * Math.PI * 2;
        const wave = 0.5 + 0.5 * Math.sin(Math.max(0, local) * freq * Math.PI * 2 + phase);
        opacity *= 1 - amp + amp * wave;
        break;
      }
      case 'shake': {
        if (local >= 0 && local <= dur) {
          const amp = m.amp ?? 10;
          const freq = m.freq ?? 24;
          const decay = 1 - rawP * 0.5;
          const s = m.seed ?? 1;
          x += Math.sin(local * freq * Math.PI * 2 + s) * amp * decay;
          y += Math.cos(local * freq * 1.37 * Math.PI * 2 + s * 3) * amp * 0.7 * decay;
          rotation += Math.sin(local * freq * 0.9 * Math.PI * 2 + s * 7) * (amp * 0.15) * decay;
        }
        break;
      }
      case 'pulse': {
        if (local >= 0 && local <= dur) {
          const amp = m.amp ?? 0.08;
          const freq = m.freq ?? 1.5;
          const s = 1 + Math.sin(local * freq * Math.PI * 2) * amp;
          scaleX *= s;
          scaleY *= s;
        }
        break;
      }
      case 'spin': {
        const from = typeof m.from === 'number' ? m.from : 0;
        const to = typeof m.to === 'number' ? m.to : 360;
        rotation += local < 0 ? from : from + (to - from) * eased;
        break;
      }
      case 'counter': {
        const from = typeof m.from === 'number' ? m.from : 0;
        const to = typeof m.to === 'number' ? m.to : 100;
        const decimals = Math.max(0, Math.min(4, m.decimals ?? 0));
        const val = local < 0 ? from : from + (to - from) * eased;
        const formatted = decimals > 0 ? val.toFixed(decimals) : Math.round(val).toLocaleString('en-US');
        text = `${m.prefix ?? ''}${formatted}${m.suffix ?? ''}`;
        break;
      }
      case 'typewriter': {
        if (local < 0) {
          text = '';
        } else {
          const chars = Array.from(text);
          const visible = Math.floor(rawP * chars.length);
          text = chars.slice(0, visible).join('');
        }
        break;
      }
      case 'bounce': {
        if (local < 0) {
          y -= m.amp ?? 70;
        } else if (rawP < 1) {
          const amp = m.amp ?? 70;
          y -= Math.abs(Math.cos(rawP * Math.PI * 2.5)) * amp * Math.pow(1 - rawP, 1.8);
        }
        break;
      }
      case 'wipe': {
        wipeDir = m.dir ?? 'right';
        wipeProgress = local < 0 ? 0 : Math.min(wipeProgress, eased);
        break;
      }
      case 'zoom': {
        const from = typeof m.from === 'number' ? m.from : 1;
        const to = typeof m.to === 'number' ? m.to : 1.15;
        const s = local < 0 ? from : from + (to - from) * eased;
        scaleX *= s;
        scaleY *= s;
        break;
      }
    }
  }

  return {
    id: node.id,
    type: node.type,
    x,
    y,
    w,
    h,
    x2,
    y2,
    radius: node.radius ?? 0,
    d: node.d ?? '',
    text,
    fontFamily: node.fontFamily ?? 'Inter, -apple-system, sans-serif',
    fontSize: node.fontSize ?? 52,
    fontWeight: node.fontWeight ?? 700,
    align: node.align ?? 'center',
    fill: node.fill ?? '#FFFFFF',
    stroke: node.stroke ?? 'none',
    strokeWidth: node.strokeWidth ?? 0,
    opacity: clamp01(opacity),
    rotation,
    scaleX,
    scaleY,
    shadowBlur: node.shadowBlur ?? 0,
    shadowColor: node.shadowColor ?? 'rgba(0,0,0,0.45)',
    drawProgress,
    wipeProgress,
    wipeDir,
    children: (node.children ?? []).map((ch) => evaluateNode(ch, t)),
  };
}

export function evaluateMotionSceneAt(scene: MotionCompiledScene, timeSec: number): MotionEvaluatedFrame {
  const t = Math.max(0, Math.min(scene.durationSec, timeSec));
  const camera = { x: 0, y: 0, zoom: 1, rotation: 0 };
  const evaluated: MotionEvaluatedNode[] = [];

  for (const node of scene.nodes) {
    const ev = evaluateNode(node, t);
    if (node.type === 'camera') {
      camera.x += ev.x;
      camera.y += ev.y;
      camera.zoom *= ev.scaleX;
      camera.rotation += ev.rotation;
    } else {
      evaluated.push(ev);
    }
  }

  return {
    timeSec: t,
    width: scene.width,
    height: scene.height,
    background: scene.background,
    camera,
    nodes: evaluated,
  };
}

export const BUILTIN_MOTION_RECIPES: Record<string, MotionRecipe> = {
  'lower-third-glass': {
    name: 'Lower Third Liquid Glass',
    width: 1920,
    height: 1080,
    fps: 30,
    durationSec: 4,
    background: 'transparent',
    nodes: [
      {
        id: 'card',
        type: 'rect',
        x: 110,
        y: 840,
        w: 680,
        h: 136,
        radius: 22,
        fill: 'rgba(15, 23, 42, 0.82)',
        stroke: 'rgba(255, 255, 255, 0.28)',
        strokeWidth: 2,
        shadowBlur: 24,
        shadowColor: 'rgba(0, 0, 0, 0.45)',
        motion: [
          { verb: 'slide', start: 0, dur: 0.45, dir: 'right', amp: 140, easing: 'expo_out' },
          { verb: 'fade_in', start: 0, dur: 0.3 },
          { verb: 'fade_out', start: 3.5, dur: 0.45 },
        ],
      },
      {
        id: 'accent-bar',
        type: 'rect',
        x: 132,
        y: 862,
        w: 10,
        h: 92,
        radius: 5,
        fill: '#22d3ee',
        motion: [
          { verb: 'pop', start: 0.12, dur: 0.4 },
          { verb: 'fade_out', start: 3.5, dur: 0.45 },
        ],
      },
      {
        id: 'speaker-name',
        type: 'text',
        x: 164,
        y: 896,
        text: 'TRÍ NGUYỄN',
        fontSize: 44,
        fontWeight: 800,
        align: 'left',
        fill: '#F8FAFC',
        motion: [
          { verb: 'slide', start: 0.18, dur: 0.45, dir: 'up', amp: 32, easing: 'expo_out' },
          { verb: 'fade_in', start: 0.18, dur: 0.35 },
          { verb: 'fade_out', start: 3.5, dur: 0.45 },
        ],
      },
      {
        id: 'speaker-role',
        type: 'text',
        x: 164,
        y: 944,
        text: 'Founder & AI Video Architect',
        fontSize: 24,
        fontWeight: 500,
        align: 'left',
        fill: '#94A3B8',
        motion: [
          { verb: 'typewriter', start: 0.35, dur: 0.9 },
          { verb: 'fade_out', start: 3.5, dur: 0.45 },
        ],
      },
    ],
  },
  'title-slam': {
    name: 'Cinematic Title Slam',
    width: 1920,
    height: 1080,
    fps: 30,
    durationSec: 3,
    background: 'transparent',
    nodes: [
      {
        id: 'cam',
        type: 'camera',
        motion: [{ verb: 'zoom', start: 0, dur: 3, from: 1.0, to: 1.06, easing: 'ease_in_out' }],
      },
      {
        id: 'badge',
        type: 'rect',
        x: 780,
        y: 380,
        w: 360,
        h: 52,
        radius: 26,
        fill: 'rgba(34, 211, 238, 0.2)',
        stroke: '#22d3ee',
        strokeWidth: 2,
        motion: [{ verb: 'pop', start: 0, dur: 0.35 }],
      },
      {
        id: 'badge-text',
        type: 'text',
        x: 960,
        y: 416,
        text: 'BREAKING INSIGHT',
        fontSize: 22,
        fontWeight: 700,
        align: 'center',
        fill: '#22d3ee',
        motion: [{ verb: 'fade_in', start: 0.1, dur: 0.3 }],
      },
      {
        id: 'headline',
        type: 'text',
        x: 960,
        y: 550,
        text: 'NEXT-GEN EDITING',
        fontSize: 112,
        fontWeight: 900,
        align: 'center',
        fill: '#FFFFFF',
        shadowBlur: 32,
        shadowColor: 'rgba(34, 211, 238, 0.45)',
        motion: [
          { verb: 'pop', start: 0.18, dur: 0.42, amp: 1.18 },
          { verb: 'shake', start: 0.28, dur: 0.24, amp: 10, freq: 28, seed: 2 },
          { verb: 'fade_out', start: 2.5, dur: 0.45 },
        ],
      },
      {
        id: 'underline',
        type: 'path',
        d: 'M 540 600 L 1380 600',
        stroke: '#22d3ee',
        strokeWidth: 8,
        fill: 'none',
        motion: [
          { verb: 'draw_on', start: 0.38, dur: 0.65, easing: 'expo_out' },
          { verb: 'fade_out', start: 2.5, dur: 0.45 },
        ],
      },
    ],
  },
  'metric-counter': {
    name: 'KPI Metric Counter Card',
    width: 1920,
    height: 1080,
    fps: 30,
    durationSec: 3.5,
    background: 'transparent',
    nodes: [
      {
        id: 'panel',
        type: 'rect',
        x: 680,
        y: 360,
        w: 560,
        h: 320,
        radius: 32,
        fill: 'rgba(10, 15, 28, 0.88)',
        stroke: 'rgba(56, 189, 248, 0.5)',
        strokeWidth: 3,
        shadowBlur: 40,
        shadowColor: 'rgba(0,0,0,0.6)',
        motion: [{ verb: 'pop', start: 0, dur: 0.45 }],
      },
      {
        id: 'number',
        type: 'text',
        x: 960,
        y: 525,
        text: '0',
        fontSize: 124,
        fontWeight: 900,
        align: 'center',
        fill: '#38bdf8',
        motion: [
          { verb: 'counter', start: 0.2, dur: 1.6, from: 0, to: 1000, prefix: '+', suffix: '%', decimals: 0, easing: 'expo_out' },
          { verb: 'pulse', start: 1.85, dur: 1.5, amp: 0.05, freq: 1.5 },
        ],
      },
      {
        id: 'caption',
        type: 'text',
        x: 960,
        y: 610,
        text: 'RENDER SPEED BOOST',
        fontSize: 28,
        fontWeight: 700,
        align: 'center',
        fill: '#CBD5E1',
        motion: [{ verb: 'fade_in', start: 0.4, dur: 0.4 }],
      },
    ],
  },
  'svg-callout-arrow': {
    name: 'Hand-Drawn Callout Arrow',
    width: 1920,
    height: 1080,
    fps: 30,
    durationSec: 3,
    background: 'transparent',
    nodes: [
      {
        id: 'arrow-curve',
        type: 'path',
        d: 'M 420 680 Q 680 380 1120 430 L 1060 390 M 1120 430 L 1068 485',
        fill: 'none',
        stroke: '#facc15',
        strokeWidth: 10,
        shadowBlur: 18,
        shadowColor: 'rgba(250, 204, 21, 0.55)',
        motion: [
          { verb: 'draw_on', start: 0.1, dur: 0.85, easing: 'expo_out' },
          { verb: 'fade_out', start: 2.5, dur: 0.4 },
        ],
      },
      {
        id: 'callout-label',
        type: 'text',
        x: 420,
        y: 740,
        text: 'CHÚ Ý ĐIỂM NÀY',
        fontSize: 44,
        fontWeight: 800,
        align: 'center',
        fill: '#fef08a',
        motion: [
          { verb: 'pop', start: 0.35, dur: 0.4 },
          { verb: 'fade_out', start: 2.5, dur: 0.4 },
        ],
      },
    ],
  },
  'subscribe-pill': {
    name: 'Creator Subscribe Pill',
    width: 1920,
    height: 1080,
    fps: 30,
    durationSec: 3.5,
    background: 'transparent',
    nodes: [
      {
        id: 'pill',
        type: 'rect',
        x: 690,
        y: 860,
        w: 540,
        h: 104,
        radius: 52,
        fill: '#ef4444',
        shadowBlur: 28,
        shadowColor: 'rgba(239, 68, 68, 0.5)',
        motion: [
          { verb: 'bounce', start: 0, dur: 0.65, amp: 85 },
          { verb: 'pulse', start: 1.0, dur: 2.0, amp: 0.05, freq: 2.0 },
          { verb: 'fade_out', start: 3.1, dur: 0.35 },
        ],
      },
      {
        id: 'label',
        type: 'text',
        x: 960,
        y: 928,
        text: 'ĐĂNG KÝ KÊNH NGAY',
        fontSize: 36,
        fontWeight: 800,
        align: 'center',
        fill: '#FFFFFF',
        motion: [
          { verb: 'bounce', start: 0, dur: 0.65, amp: 85 },
          { verb: 'fade_out', start: 3.1, dur: 0.35 },
        ],
      },
    ],
  },
  'starfield-ambient': {
    name: 'Ambient Twinkling Sparkles',
    width: 1920,
    height: 1080,
    fps: 30,
    durationSec: 5,
    background: 'transparent',
    nodes: Array.from({ length: 14 }, (_, idx) => ({
      id: `star_${idx + 1}`,
      type: 'ellipse' as const,
      x: Math.round(140 + ((idx * 173) % 1640)),
      y: Math.round(90 + ((idx * 241) % 900)),
      w: 14 + (idx % 3) * 8,
      h: 14 + (idx % 3) * 8,
      fill: idx % 2 === 0 ? '#fef08a' : '#7dd3fc',
      shadowBlur: 18,
      shadowColor: idx % 2 === 0 ? '#facc15' : '#38bdf8',
      motion: [
        { verb: 'twinkle' as const, start: 0, dur: 5, amp: 0.75, freq: 1.2 + (idx % 4) * 0.4, seed: idx + 1 },
        { verb: 'orbit' as const, start: 0, dur: 5, amp: 12 + (idx % 5) * 4, freq: 0.25 },
      ],
    })),
  },
  'neon-frame-draw': {
    name: 'Neon Frame Reveal',
    width: 1920,
    height: 1080,
    fps: 30,
    durationSec: 4,
    background: 'transparent',
    nodes: [
      {
        id: 'outer-frame',
        type: 'path',
        d: 'M 120 100 L 1800 100 L 1800 980 L 120 980 Z',
        fill: 'none',
        stroke: '#22d3ee',
        strokeWidth: 6,
        shadowBlur: 24,
        shadowColor: '#22d3ee',
        motion: [
          { verb: 'draw_on', start: 0, dur: 1.2, easing: 'expo_out' },
          { verb: 'fade_out', start: 3.4, dur: 0.5 },
        ],
      },
      {
        id: 'corner-tag',
        type: 'text',
        x: 160,
        y: 158,
        text: 'REC ● 4K 60FPS',
        fontSize: 28,
        fontWeight: 700,
        align: 'left',
        fill: '#f43f5e',
        motion: [{ verb: 'twinkle', start: 0.2, dur: 3.8, amp: 0.7, freq: 1.6, seed: 9 }],
      },
    ],
  },
  'bar-chart-reveal': {
    name: 'Animated 3-Bar Comparison',
    width: 1920,
    height: 1080,
    fps: 30,
    durationSec: 4,
    background: 'transparent',
    nodes: [
      {
        id: 'bar-1',
        type: 'rect',
        x: 520,
        y: 560,
        w: 180,
        h: 260,
        radius: 16,
        fill: '#64748b',
        motion: [{ verb: 'wipe', start: 0.1, dur: 0.7, dir: 'up', easing: 'expo_out' }],
      },
      {
        id: 'bar-2',
        type: 'rect',
        x: 870,
        y: 420,
        w: 180,
        h: 400,
        radius: 16,
        fill: '#38bdf8',
        motion: [{ verb: 'wipe', start: 0.3, dur: 0.75, dir: 'up', easing: 'expo_out' }],
      },
      {
        id: 'bar-3',
        type: 'rect',
        x: 1220,
        y: 260,
        w: 180,
        h: 560,
        radius: 16,
        fill: '#22c55e',
        shadowBlur: 24,
        shadowColor: 'rgba(34, 197, 94, 0.45)',
        motion: [{ verb: 'wipe', start: 0.5, dur: 0.85, dir: 'up', easing: 'expo_out' }],
      },
      {
        id: 'axis',
        type: 'line',
        x: 420,
        y: 824,
        x2: 1500,
        y2: 824,
        stroke: '#e2e8f0',
        strokeWidth: 4,
        motion: [{ verb: 'draw_on', start: 0, dur: 0.5 }],
      },
    ],
  },
};
