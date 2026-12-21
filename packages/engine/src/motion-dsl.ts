// language: TypeScript, file: packages/engine/src/motion-dsl.ts, runtime: Node.js 22+, target: T-CapCut Engine
import fs from 'node:fs';
import path from 'node:path';
import zlib from 'node:zlib';
import {
  BUILTIN_MOTION_RECIPES,
  MOTION_VERB_DOCS,
  US_PER_SEC,
  compileMotionRecipe,
  createDefaultAudioState,
  createDefaultChromaKey,
  createDefaultColorGrade,
  createDefaultMask,
  createDefaultSpeed,
  createDefaultTransform,
  evaluateMotionSceneAt,
  validateMotionRecipe,
  type Clip,
  type MotionEvaluatedNode,
  type MotionRecipe,
  type Project,
} from '@t-capcut/schema';

export function getMotionGuide(builtinId?: string): Record<string, unknown> {
  const builtins = Object.entries(BUILTIN_MOTION_RECIPES).map(([id, rec]) => ({
    id,
    name: rec.name,
    width: rec.width,
    height: rec.height,
    durationSec: rec.durationSec,
    nodeCount: rec.nodes.length,
  }));
  if (builtinId) {
    const rec = BUILTIN_MOTION_RECIPES[builtinId];
    if (!rec) {
      throw new Error(
        `Unknown built-in motion recipe "${builtinId}". Available: ${Object.keys(BUILTIN_MOTION_RECIPES).join(', ')}`
      );
    }
    return {
      builtinId,
      recipe: rec,
      verbs: MOTION_VERB_DOCS,
    };
  }
  return {
    nodeKinds: ['rect', 'ellipse', 'line', 'path', 'text', 'group', 'image', 'camera'],
    nodeTypes: ['rect', 'ellipse', 'line', 'path', 'text', 'group', 'image', 'camera'],
    easings: ['linear', 'ease_out', 'ease_in', 'ease_in_out', 'spring', 'expo_out'],
    verbs: MOTION_VERB_DOCS,
    builtins,
    builtinRecipes: builtins,
    exampleUsage: 'Call tcapcut_motion_generate(projectId, builtinId="lower_third_glass", textOverrides={"title":"Trí Dev"}) or pass a custom recipe object.',
  };
}

export function applyTextOverridesToRecipe(
  recipe: MotionRecipe,
  overrides?: Record<string, unknown>
): MotionRecipe {
  const cloned = structuredClone(recipe);
  if (!overrides || typeof overrides !== 'object') return cloned;
  for (const node of cloned.nodes) {
    if (typeof overrides[node.id] === 'string') {
      node.text = String(overrides[node.id]);
    }
  }
  return cloned;
}

export function createMotionClipInProject(
  project: Project,
  motionDir: string,
  options: {
    builtinId?: string;
    recipe?: unknown;
    textOverrides?: Record<string, unknown>;
    startSec?: number;
    durationSec?: number;
  }
): { project: Project; clip: Clip; recipePath: string; recipe: MotionRecipe } {
  let rawRecipe: unknown = options.recipe;
  if (!rawRecipe && options.builtinId) {
    const normalizedId = options.builtinId.replace(/-/g, '_');
    const found = BUILTIN_MOTION_RECIPES[options.builtinId] ?? BUILTIN_MOTION_RECIPES[normalizedId];
    if (!found) {
      throw new Error(
        `Unknown built-in motion recipe "${options.builtinId}". Available: ${Object.keys(BUILTIN_MOTION_RECIPES).join(', ')}`
      );
    }
    rawRecipe = structuredClone(found);
  }
  if (!rawRecipe) {
    throw new Error('Provide either recipe or builtinId.');
  }

  const errors = validateMotionRecipe(rawRecipe);
  if (errors.length > 0) {
    const detail = errors.map((e) => `${e.path}: ${e.message}`).join('; ');
    throw new Error(`Invalid MotionRecipe: ${detail}`);
  }

  let recipe = rawRecipe as MotionRecipe;
  if (options.textOverrides) {
    recipe = applyTextOverridesToRecipe(recipe, options.textOverrides);
  }
  if (typeof options.durationSec === 'number' && Number.isFinite(options.durationSec) && options.durationSec >= 0.2) {
    recipe = { ...recipe, durationSec: Math.min(60, options.durationSec) };
  }
  const compiledRes = compileMotionRecipe(recipe);
  if (!compiledRes.ok) {
    throw new Error(`Invalid MotionRecipe: ${compiledRes.errors.map((e) => `${e.path}: ${e.message}`).join('; ')}`);
  }

  fs.mkdirSync(motionDir, { recursive: true });
  const clipId = `mot_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`;
  const recipePath = path.join(motionDir, `${clipId}.motion.json`);
  fs.writeFileSync(recipePath, JSON.stringify(recipe, null, 2), 'utf8');

  const next = structuredClone(project);
  const track =
    next.tracks.find((t) => t.type === 'overlay') ??
    next.tracks.find((t) => t.type === 'text') ??
    next.tracks.find((t) => t.isMain) ??
    next.tracks[0];
  if (!track) throw new Error('Project has no tracks');

  const startUs = Math.round(Math.max(0, options.startSec ?? 0) * US_PER_SEC);
  const durUs = Math.max(200_000, Math.round(recipe.durationSec * US_PER_SEC));

  const clip: Clip = {
    id: clipId,
    trackId: track.id,
    assetId: null,
    kind: 'motion',
    name: recipe.name.slice(0, 48),
    timelineStartUs: startUs,
    durationUs: durUs,
    sourceStartUs: 0,
    sourceDurationUs: durUs,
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
    motion: {
      recipePath,
      recipe,
    },
  };

  next.clips[clipId] = clip;
  return { project: next, clip, recipePath, recipe };
}

// --- Pure Node PNG encoder + deterministic Motion Graphics software rasterizer ---

const CRC_TABLE = (() => {
  const t = new Uint32Array(256);
  for (let i = 0; i < 256; i++) {
    let c = i;
    for (let k = 0; k < 8; k++) {
      c = (c & 1) !== 0 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    }
    t[i] = c >>> 0;
  }
  return t;
})();

function crc32(buf: Buffer): number {
  let c = 0xffffffff;
  for (let i = 0; i < buf.length; i++) {
    c = CRC_TABLE[(c ^ buf[i]!) & 0xff]! ^ (c >>> 8);
  }
  return (c ^ 0xffffffff) >>> 0;
}

function pngChunk(type: string, data: Buffer): Buffer {
  const len = Buffer.alloc(4);
  len.writeUInt32BE(data.length, 0);
  const typeBuf = Buffer.from(type, 'ascii');
  const crcBuf = Buffer.alloc(4);
  crcBuf.writeUInt32BE(crc32(Buffer.concat([typeBuf, data])), 0);
  return Buffer.concat([len, typeBuf, data, crcBuf]);
}

export function encodeRgbaToPng(width: number, height: number, rgba: Uint8Array): Buffer {
  const sig = Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]);
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(width, 0);
  ihdr.writeUInt32BE(height, 4);
  ihdr[8] = 8; // bit depth
  ihdr[9] = 6; // RGBA
  ihdr[10] = 0;
  ihdr[11] = 0;
  ihdr[12] = 0;

  const stride = width * 4;
  const raw = Buffer.alloc((stride + 1) * height);
  for (let y = 0; y < height; y++) {
    const dstRow = y * (stride + 1);
    raw[dstRow] = 0; // filter None
    const srcStart = y * stride;
    raw.set(rgba.subarray(srcStart, srcStart + stride), dstRow + 1);
  }
  const compressed = zlib.deflateSync(raw, { level: 6 });
  return Buffer.concat([sig, pngChunk('IHDR', ihdr), pngChunk('IDAT', compressed), pngChunk('IEND', Buffer.alloc(0))]);
}

function parseHexRgba(color: string | undefined, alphaMul = 1): [number, number, number, number] {
  if (!color || color === 'none' || color === 'transparent') return [0, 0, 0, 0];
  const m = color.trim().match(/^#([0-9a-f]{3}|[0-9a-f]{6}|[0-9a-f]{8})$/i);
  if (m) {
    const h = m[1]!;
    if (h.length === 3) {
      return [
        parseInt(h[0]! + h[0]!, 16),
        parseInt(h[1]! + h[1]!, 16),
        parseInt(h[2]! + h[2]!, 16),
        Math.round(255 * alphaMul),
      ];
    }
    const r = parseInt(h.slice(0, 2), 16);
    const g = parseInt(h.slice(2, 4), 16);
    const b = parseInt(h.slice(4, 6), 16);
    const a = h.length === 8 ? parseInt(h.slice(6, 8), 16) / 255 : 1;
    return [r, g, b, Math.round(255 * a * alphaMul)];
  }
  const rgbaM = color.match(/rgba?\(\s*([\d.]+)\s*,\s*([\d.]+)\s*,\s*([\d.]+)(?:\s*,\s*([\d.]+))?\s*\)/i);
  if (rgbaM) {
    return [
      Math.round(Number(rgbaM[1])),
      Math.round(Number(rgbaM[2])),
      Math.round(Number(rgbaM[3])),
      Math.round(255 * (rgbaM[4] !== undefined ? Number(rgbaM[4]) : 1) * alphaMul),
    ];
  }
  return [226, 232, 240, Math.round(255 * alphaMul)];
}

function blendPixel(buf: Uint8Array, w: number, h: number, x: number, y: number, r: number, g: number, b: number, a: number): void {
  if (x < 0 || y < 0 || x >= w || y >= h || a <= 0) return;
  const idx = (y * w + x) * 4;
  const af = a / 255;
  const inv = 1 - af;
  buf[idx] = Math.round(r * af + buf[idx]! * inv);
  buf[idx + 1] = Math.round(g * af + buf[idx + 1]! * inv);
  buf[idx + 2] = Math.round(b * af + buf[idx + 2]! * inv);
  buf[idx + 3] = Math.min(255, Math.round(a + buf[idx + 3]! * inv));
}

function fillRectClipped(
  buf: Uint8Array,
  bufW: number,
  bufH: number,
  cx0: number,
  cy0: number,
  cx1: number,
  cy1: number,
  x: number,
  y: number,
  w: number,
  h: number,
  col: [number, number, number, number]
): void {
  const x0 = Math.max(cx0, Math.floor(x));
  const y0 = Math.max(cy0, Math.floor(y));
  const x1 = Math.min(cx1, Math.ceil(x + w));
  const y1 = Math.min(cy1, Math.ceil(y + h));
  for (let py = y0; py < y1; py++) {
    for (let px = x0; px < x1; px++) {
      blendPixel(buf, bufW, bufH, px, py, col[0], col[1], col[2], col[3]);
    }
  }
}

function fillEllipseClipped(
  buf: Uint8Array,
  bufW: number,
  bufH: number,
  cx0: number,
  cy0: number,
  cx1: number,
  cy1: number,
  centerX: number,
  centerY: number,
  rx: number,
  ry: number,
  col: [number, number, number, number]
): void {
  if (rx <= 0.5 || ry <= 0.5) return;
  const x0 = Math.max(cx0, Math.floor(centerX - rx));
  const y0 = Math.max(cy0, Math.floor(centerY - ry));
  const x1 = Math.min(cx1, Math.ceil(centerX + rx));
  const y1 = Math.min(cy1, Math.ceil(centerY + ry));
  for (let py = y0; py < y1; py++) {
    const dy = (py + 0.5 - centerY) / ry;
    for (let px = x0; px < x1; px++) {
      const dx = (px + 0.5 - centerX) / rx;
      if (dx * dx + dy * dy <= 1.0) {
        blendPixel(buf, bufW, bufH, px, py, col[0], col[1], col[2], col[3]);
      }
    }
  }
}

function drawLineClipped(
  buf: Uint8Array,
  bufW: number,
  bufH: number,
  cx0: number,
  cy0: number,
  cx1: number,
  cy1: number,
  x0: number,
  y0: number,
  x1: number,
  y1: number,
  thick: number,
  col: [number, number, number, number]
): void {
  const steps = Math.max(2, Math.ceil(Math.hypot(x1 - x0, y1 - y0)));
  const rad = Math.max(1, Math.round(thick * 0.5));
  for (let s = 0; s <= steps; s++) {
    const t = s / steps;
    const px = Math.round(x0 + (x1 - x0) * t);
    const py = Math.round(y0 + (y1 - y0) * t);
    for (let oy = -rad; oy <= rad; oy++) {
      for (let ox = -rad; ox <= rad; ox++) {
        const tx = px + ox;
        const ty = py + oy;
        if (tx >= cx0 && tx < cx1 && ty >= cy0 && ty < cy1) {
          blendPixel(buf, bufW, bufH, tx, ty, col[0], col[1], col[2], col[3]);
        }
      }
    }
  }
}

function rasterizeNodeIntoCell(
  buf: Uint8Array,
  bufW: number,
  bufH: number,
  cellX: number,
  cellY: number,
  cellW: number,
  cellH: number,
  sceneW: number,
  sceneH: number,
  node: MotionEvaluatedNode
): void {
  if (node.opacity <= 0.01) return;
  const sx = cellW / Math.max(1, sceneW);
  const sy = cellH / Math.max(1, sceneH);
  const cx0 = cellX;
  const cy0 = cellY;
  const cx1 = cellX + cellW;
  const cy1 = cellY + cellH;
  const fillCol = parseHexRgba(node.fill, node.opacity);
  const strokeCol = parseHexRgba(node.stroke, node.opacity);

  const nx = cellX + node.x * sx;
  const ny = cellY + node.y * sy;
  const nw = Math.max(1, node.w * node.scaleX * sx * node.wipeProgress);
  const nh = Math.max(1, node.h * node.scaleY * sy);

  if (node.type === 'rect') {
    if (fillCol[3] > 0) fillRectClipped(buf, bufW, bufH, cx0, cy0, cx1, cy1, nx - nw / 2, ny - nh / 2, nw, nh, fillCol);
    if (strokeCol[3] > 0) {
      const th = Math.max(1, node.strokeWidth * sx);
      fillRectClipped(buf, bufW, bufH, cx0, cy0, cx1, cy1, nx - nw / 2, ny - nh / 2, nw, th, strokeCol);
      fillRectClipped(buf, bufW, bufH, cx0, cy0, cx1, cy1, nx - nw / 2, ny + nh / 2 - th, nw, th, strokeCol);
    }
  } else if (node.type === 'ellipse') {
    if (fillCol[3] > 0) {
      fillEllipseClipped(buf, bufW, bufH, cx0, cy0, cx1, cy1, nx, ny, nw / 2, nh / 2, fillCol);
    }
  } else if (node.type === 'line') {
    const prog = Math.max(0, Math.min(1, node.drawProgress));
    const lx0 = cellX + node.x * sx;
    const ly0 = cellY + node.y * sy;
    const lx1 = cellX + node.x2 * sx;
    const ly1 = cellY + node.y2 * sy;
    drawLineClipped(
      buf,
      bufW,
      bufH,
      cx0,
      cy0,
      cx1,
      cy1,
      lx0,
      ly0,
      lx0 + (lx1 - lx0) * prog,
      ly0 + (ly1 - ly0) * prog,
      Math.max(1, node.strokeWidth * sx),
      strokeCol[3] > 0 ? strokeCol : fillCol
    );
  } else if (node.type === 'text') {
    const txt = node.text ?? '';
    if (txt.length > 0) {
      const estW = Math.min(cellW * 0.85, txt.length * Math.max(3, node.fontSize * 0.55 * sx) * node.scaleX);
      const estH = Math.max(4, node.fontSize * 0.72 * sy * node.scaleY);
      const col = fillCol[3] > 0 ? fillCol : [255, 255, 255, Math.round(255 * node.opacity)] as [number, number, number, number];
      fillRectClipped(buf, bufW, bufH, cx0, cy0, cx1, cy1, nx - estW / 2, ny - estH / 2, estW, estH, col);
    }
  } else if (node.type === 'path') {
    const col = strokeCol[3] > 0 ? strokeCol : fillCol;
    const r = Math.max(6, Math.min(cellW, cellH) * 0.14 * node.scaleX);
    drawLineClipped(
      buf,
      bufW,
      bufH,
      cx0,
      cy0,
      cx1,
      cy1,
      nx - r,
      ny + r * 0.3,
      nx - r + r * 2 * node.drawProgress,
      ny - r * 0.3,
      Math.max(2, node.strokeWidth * sx),
      col
    );
  } else if (node.type === 'group' && node.children.length > 0) {
    for (const child of node.children) {
      rasterizeNodeIntoCell(buf, bufW, bufH, cellX, cellY, cellW, cellH, sceneW, sceneH, child);
    }
  }
}

export function renderMotionContactSheetPng(
  recipe: MotionRecipe,
  options: { frames?: number; cellWidth?: number } = {}
): { png: Buffer; width: number; height: number; timestamps: number[]; sceneDurationSec: number } {
  const compiledRes = compileMotionRecipe(recipe);
  if (!compiledRes.ok) {
    throw new Error(`Invalid MotionRecipe: ${compiledRes.errors.map((e) => `${e.path}: ${e.message}`).join('; ')}`);
  }
  const scene = compiledRes.scene;
  const frameCount = Math.max(4, Math.min(9, Math.round(options.frames ?? 6)));
  const cols = frameCount <= 4 ? 2 : 3;
  const rows = Math.ceil(frameCount / cols);
  const cellW = Math.max(160, Math.min(480, Math.round(options.cellWidth ?? 320)));
  const cellH = Math.max(96, Math.round((cellW * scene.height) / Math.max(1, scene.width)));
  const pad = 12;
  const totalW = cols * cellW + (cols + 1) * pad;
  const totalH = rows * cellH + (rows + 1) * pad;

  const rgba = new Uint8Array(totalW * totalH * 4);
  // Dark studio sheet background
  for (let i = 0; i < totalW * totalH; i++) {
    rgba[i * 4] = 9;
    rgba[i * 4 + 1] = 13;
    rgba[i * 4 + 2] = 22;
    rgba[i * 4 + 3] = 255;
  }

  const timestamps: number[] = [];
  for (let idx = 0; idx < frameCount; idx++) {
    const frac = frameCount === 1 ? 0 : idx / (frameCount - 1);
    const t = Math.round(frac * scene.durationSec * 1000) / 1000;
    timestamps.push(t);

    const col = idx % cols;
    const row = Math.floor(idx / cols);
    const cellX = pad + col * (cellW + pad);
    const cellY = pad + row * (cellH + pad);

    const bg = parseHexRgba(scene.background || '#0f172a', 1);
    fillRectClipped(rgba, totalW, totalH, cellX, cellY, cellX + cellW, cellY + cellH, cellX, cellY, cellW, cellH, [
      bg[0],
      bg[1],
      bg[2],
      255,
    ]);

    const evaluated = evaluateMotionSceneAt(scene, t);
    for (const node of evaluated.nodes) {
      rasterizeNodeIntoCell(rgba, totalW, totalH, cellX, cellY, cellW, cellH, scene.width, scene.height, node);
    }

    // Progress bar strip at bottom of cell + crisp border
    const barW = Math.round(cellW * frac);
    fillRectClipped(rgba, totalW, totalH, cellX, cellY, cellX + cellW, cellY + cellH, cellX, cellY + cellH - 4, barW, 4, [
      34,
      211,
      238,
      255,
    ]);
    const borderCol: [number, number, number, number] = [51, 65, 85, 255];
    fillRectClipped(rgba, totalW, totalH, cellX, cellY, cellX + cellW, cellY + cellH, cellX, cellY, cellW, 1, borderCol);
    fillRectClipped(rgba, totalW, totalH, cellX, cellY, cellX + cellW, cellY + cellH, cellX, cellY + cellH - 1, cellW, 1, borderCol);
  }

  const png = encodeRgbaToPng(totalW, totalH, rgba);
  return { png, width: totalW, height: totalH, timestamps, sceneDurationSec: scene.durationSec };
}
