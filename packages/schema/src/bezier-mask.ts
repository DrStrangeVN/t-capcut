// language: TypeScript, file: packages/schema/src/bezier-mask.ts, runtime: Node.js/Browser, target: T-CapCut Schema
import type { BezierMaskPoint, MaskState, Microseconds } from './types.js';

function lerp(a: number, b: number, t: number): number {
  return a + (b - a) * t;
}

function evalCubic2D(
  p0x: number,
  p0y: number,
  c1x: number,
  c1y: number,
  c2x: number,
  c2y: number,
  p3x: number,
  p3y: number,
  t: number
): [number, number] {
  const u = 1 - t;
  const tt = t * t;
  const uu = u * u;
  const uuu = uu * u;
  const ttt = tt * t;
  const x = uuu * p0x + 3 * uu * t * c1x + 3 * u * tt * c2x + ttt * p3x;
  const y = uuu * p0y + 3 * uu * t * c1y + 3 * u * tt * c2y + ttt * p3y;
  return [x, y];
}

/**
 * Flatten cubic Bezier mask points into normalized [x, y] polyline vertices.
 */
export function sampleBezierPolyline(
  points: BezierMaskPoint[],
  closed = true,
  stepsPerSeg = 16
): Array<[number, number]> {
  if (points.length === 0) return [];
  if (points.length === 1) return [[points[0]!.x, points[0]!.y]];

  const out: Array<[number, number]> = [];
  const segCount = closed ? points.length : points.length - 1;
  const steps = Math.max(2, Math.min(64, Math.round(stepsPerSeg)));

  for (let i = 0; i < segCount; i++) {
    const a = points[i]!;
    const b = points[(i + 1) % points.length]!;
    for (let s = 0; s < steps; s++) {
      const t = s / steps;
      out.push(evalCubic2D(a.x, a.y, a.outX, a.outY, b.inX, b.inY, b.x, b.y, t));
    }
  }
  if (!closed) {
    const last = points[points.length - 1]!;
    out.push([last.x, last.y]);
  }
  return out;
}

/**
 * Resample a Bezier path to exactly targetCount vertices along uniform arc-length
 * so keyframes with differing topology morph smoothly without vertex pops.
 */
export function resampleBezierPoints(
  points: BezierMaskPoint[],
  targetCount: number,
  closed = true
): BezierMaskPoint[] {
  if (points.length === targetCount || points.length < 2 || targetCount < 2) {
    return points.map((p) => ({ ...p }));
  }

  const dense = sampleBezierPolyline(points, closed, 20);
  if (dense.length < 2) return points.map((p) => ({ ...p }));

  const loopPts = closed ? [...dense, dense[0]!] : dense;
  const cumLen: number[] = [0];
  for (let i = 1; i < loopPts.length; i++) {
    const dx = loopPts[i]![0] - loopPts[i - 1]![0];
    const dy = loopPts[i]![1] - loopPts[i - 1]![1];
    cumLen.push(cumLen[i - 1]! + Math.hypot(dx, dy));
  }
  const totalLen = cumLen[cumLen.length - 1] ?? 0;
  if (totalLen < 1e-6) {
    return Array.from({ length: targetCount }, () => ({ ...points[0]! }));
  }

  const sampled: Array<[number, number]> = [];
  const denom = closed ? targetCount : Math.max(1, targetCount - 1);
  let cursor = 1;
  for (let k = 0; k < targetCount; k++) {
    const targetDist = (k / denom) * totalLen;
    while (cursor < cumLen.length - 1 && cumLen[cursor]! < targetDist) {
      cursor++;
    }
    const d0 = cumLen[cursor - 1]!;
    const d1 = cumLen[cursor]!;
    const frac = d1 > d0 ? (targetDist - d0) / (d1 - d0) : 0;
    const p0 = loopPts[cursor - 1]!;
    const p1 = loopPts[cursor]!;
    sampled.push([lerp(p0[0], p1[0], frac), lerp(p0[1], p1[1], frac)]);
  }

  // Reconstruct smooth Catmull-Rom style tangent handles
  const result: BezierMaskPoint[] = [];
  for (let i = 0; i < sampled.length; i++) {
    const cur = sampled[i]!;
    const prev = sampled[(i - 1 + sampled.length) % sampled.length]!;
    const next = sampled[(i + 1) % sampled.length]!;
    const tx = (next[0] - prev[0]) * 0.16;
    const ty = (next[1] - prev[1]) * 0.16;
    result.push({
      x: cur[0],
      y: cur[1],
      inX: cur[0] - tx,
      inY: cur[1] - ty,
      outX: cur[0] + tx,
      outY: cur[1] + ty,
    });
  }
  return result;
}

/**
 * Evaluate Bezier mask control points at localTimeUs with automatic topology-safe
 * resampling across bezierKeyframes.
 */
export function evaluateBezierMaskAtTime(
  mask: MaskState,
  localTimeUs: Microseconds
): BezierMaskPoint[] {
  const closed = mask.bezierClosed !== false;
  const kfs = mask.bezierKeyframes;
  if (!kfs || kfs.length === 0) {
    return mask.bezierPoints ? mask.bezierPoints.map((p) => ({ ...p })) : [];
  }
  const sorted = [...kfs].sort((a, b) => a.timeUs - b.timeUs);
  if (localTimeUs <= sorted[0]!.timeUs) {
    return sorted[0]!.points.map((p) => ({ ...p }));
  }
  const last = sorted[sorted.length - 1]!;
  if (localTimeUs >= last.timeUs) {
    return last.points.map((p) => ({ ...p }));
  }

  for (let i = 0; i < sorted.length - 1; i++) {
    const a = sorted[i]!;
    const b = sorted[i + 1]!;
    if (localTimeUs >= a.timeUs && localTimeUs <= b.timeUs) {
      const span = Math.max(1, b.timeUs - a.timeUs);
      const t = Math.max(0, Math.min(1, (localTimeUs - a.timeUs) / span));
      // Smoothstep easing for organic mask tracking
      const smooth = t * t * (3 - 2 * t);
      const count = Math.max(a.points.length, b.points.length);
      const ptsA = resampleBezierPoints(a.points, count, closed);
      const ptsB = resampleBezierPoints(b.points, count, closed);
      return ptsA.map((pa, idx) => {
        const pb = ptsB[idx] ?? pa;
        return {
          x: lerp(pa.x, pb.x, smooth),
          y: lerp(pa.y, pb.y, smooth),
          inX: lerp(pa.inX, pb.inX, smooth),
          inY: lerp(pa.inY, pb.inY, smooth),
          outX: lerp(pa.outX, pb.outX, smooth),
          outY: lerp(pa.outY, pb.outY, smooth),
        };
      });
    }
  }
  return mask.bezierPoints ? mask.bezierPoints.map((p) => ({ ...p })) : [];
}

/**
 * Starter Bezier mask polygons for instant Pen Tool onboarding & MCP presets.
 */
export function presetBezierPolygon(
  kind: 'oval' | 'pill' | 'heart' | 'star' | 'arrow' | 'speech'
): BezierMaskPoint[] {
  const k = 0.5522847498;
  if (kind === 'oval') {
    const rx = 0.28;
    const ry = 0.34;
    return [
      { x: 0.5, y: 0.5 - ry, inX: 0.5 - rx * k, inY: 0.5 - ry, outX: 0.5 + rx * k, outY: 0.5 - ry },
      { x: 0.5 + rx, y: 0.5, inX: 0.5 + rx, inY: 0.5 - ry * k, outX: 0.5 + rx, outY: 0.5 + ry * k },
      { x: 0.5, y: 0.5 + ry, inX: 0.5 + rx * k, inY: 0.5 + ry, outX: 0.5 - rx * k, outY: 0.5 + ry },
      { x: 0.5 - rx, y: 0.5, inX: 0.5 - rx, inY: 0.5 + ry * k, outX: 0.5 - rx, outY: 0.5 - ry * k },
    ];
  }
  if (kind === 'pill') {
    return [
      { x: 0.3, y: 0.3, inX: 0.2, y2: 0.3, inY: 0.3, outX: 0.4, outY: 0.3 } as BezierMaskPoint,
      { x: 0.7, y: 0.3, inX: 0.6, inY: 0.3, outX: 0.85, outY: 0.3 },
      { x: 0.7, y: 0.7, inX: 0.85, inY: 0.7, outX: 0.6, outY: 0.7 },
      { x: 0.3, y: 0.7, inX: 0.4, inY: 0.7, outX: 0.15, outY: 0.7 },
    ].map(({ x, y, inX, inY, outX, outY }) => ({ x, y, inX, inY, outX, outY }));
  }
  if (kind === 'heart') {
    return [
      { x: 0.5, y: 0.78, inX: 0.32, inY: 0.64, outX: 0.68, outY: 0.64 },
      { x: 0.78, y: 0.36, inX: 0.82, inY: 0.52, outX: 0.74, outY: 0.18 },
      { x: 0.5, y: 0.32, inX: 0.58, inY: 0.2, outX: 0.42, outY: 0.2 },
      { x: 0.22, y: 0.36, inX: 0.26, inY: 0.18, outX: 0.18, outY: 0.52 },
    ];
  }
  if (kind === 'arrow') {
    const verts: Array<[number, number]> = [
      [0.18, 0.38],
      [0.54, 0.38],
      [0.54, 0.22],
      [0.84, 0.5],
      [0.54, 0.78],
      [0.54, 0.62],
      [0.18, 0.62],
    ];
    return verts.map(([x, y]) => ({ x, y, inX: x, inY: y, outX: x, outY: y }));
  }
  if (kind === 'speech') {
    const verts: Array<[number, number]> = [
      [0.2, 0.24],
      [0.8, 0.24],
      [0.8, 0.66],
      [0.44, 0.66],
      [0.28, 0.82],
      [0.32, 0.66],
      [0.2, 0.66],
    ];
    return verts.map(([x, y]) => ({ x, y, inX: x, inY: y, outX: x, outY: y }));
  }
  // 5-point star
  const star: BezierMaskPoint[] = [];
  for (let i = 0; i < 10; i++) {
    const ang = -Math.PI / 2 + (i * Math.PI) / 5;
    const r = i % 2 === 0 ? 0.36 : 0.15;
    const x = 0.5 + Math.cos(ang) * r;
    const y = 0.5 + Math.sin(ang) * r;
    star.push({ x, y, inX: x, inY: y, outX: x, outY: y });
  }
  return star;
}
