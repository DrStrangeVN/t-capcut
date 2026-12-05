import type { AnimatableProperty, MaskState, Microseconds } from '@t-capcut/schema';
import { US_PER_SEC } from '@t-capcut/schema';

export interface PropertyBounds {
  label: string;
  min: number;
  max: number;
  step: number;
  unit: string;
}

export const KEYFRAME_PROPERTY_BOUNDS: Record<AnimatableProperty, PropertyBounds> = {
  x: { label: 'Vị trí X', min: -1.5, max: 1.5, step: 0.01, unit: '' },
  y: { label: 'Vị trí Y', min: -1.5, max: 1.5, step: 0.01, unit: '' },
  scaleX: { label: 'Tỷ lệ X', min: 0.1, max: 3.5, step: 0.02, unit: '×' },
  scaleY: { label: 'Tỷ lệ Y', min: 0.1, max: 3.5, step: 0.02, unit: '×' },
  rotation: { label: 'Góc xoay', min: -360, max: 360, step: 1, unit: '°' },
  opacity: { label: 'Độ mờ', min: 0, max: 1, step: 0.01, unit: '' },
  volume: { label: 'Âm lượng', min: 0, max: 2, step: 0.02, unit: '×' },
  blur: { label: 'Làm mờ', min: 0, max: 1, step: 0.01, unit: '' },
  brightness: { label: 'Độ sáng', min: -1, max: 1, step: 0.01, unit: '' },
  contrast: { label: 'Tương phản', min: -1, max: 1, step: 0.01, unit: '' },
  saturation: { label: 'Bão hòa', min: -1, max: 1, step: 0.01, unit: '' },
  maskScale: { label: 'Mask Scale', min: 0.1, max: 2.5, step: 0.02, unit: '×' },
  maskRoundness: { label: 'Bo góc Mask', min: 0, max: 1, step: 0.01, unit: '' },
  effectIntensity: { label: 'Cường độ FX', min: 0, max: 1.5, step: 0.02, unit: '' },
};

export function clamp(val: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, val));
}

/**
 * True trilinear 3D LUT interpolation for RGB in [0, 1].
 * Matches standard .cube ordering (r varies fastest, then g, then b).
 */
export function sampleTrilinearLut3D(
  r: number,
  g: number,
  b: number,
  size: number,
  data: Float32Array | number[]
): [number, number, number] {
  const N = Math.max(2, Math.round(size));
  const rc = clamp(r, 0, 1) * (N - 1);
  const gc = clamp(g, 0, 1) * (N - 1);
  const bc = clamp(b, 0, 1) * (N - 1);

  const r0 = Math.floor(rc);
  const g0 = Math.floor(gc);
  const b0 = Math.floor(bc);
  const r1 = Math.min(N - 1, r0 + 1);
  const g1 = Math.min(N - 1, g0 + 1);
  const b1 = Math.min(N - 1, b0 + 1);

  const fr = rc - r0;
  const fg = gc - g0;
  const fb = bc - b0;

  const idx = (ri: number, gi: number, bi: number) => ((bi * N + gi) * N + ri) * 3;
  const i000 = idx(r0, g0, b0);
  const i100 = idx(r1, g0, b0);
  const i010 = idx(r0, g1, b0);
  const i110 = idx(r1, g1, b0);
  const i001 = idx(r0, g0, b1);
  const i101 = idx(r1, g0, b1);
  const i011 = idx(r0, g1, b1);
  const i111 = idx(r1, g1, b1);

  const out: [number, number, number] = [0, 0, 0];
  for (let ch = 0; ch < 3; ch++) {
    const c00 = (data[i000 + ch] ?? 0) * (1 - fr) + (data[i100 + ch] ?? 0) * fr;
    const c10 = (data[i010 + ch] ?? 0) * (1 - fr) + (data[i110 + ch] ?? 0) * fr;
    const c01 = (data[i001 + ch] ?? 0) * (1 - fr) + (data[i101 + ch] ?? 0) * fr;
    const c11 = (data[i011 + ch] ?? 0) * (1 - fr) + (data[i111 + ch] ?? 0) * fr;
    const c0 = c00 * (1 - fg) + c10 * fg;
    const c1 = c01 * (1 - fg) + c11 * fg;
    out[ch] = clamp(c0 * (1 - fb) + c1 * fb, 0, 1);
  }
  return out;
}

/**
 * Clamp Mask Gizmo updates in normalized UV space:
 * centerX/centerY in [0, 1] (0.5 = clip center, matching schema MaskState & WebGLCompositor `uv - uMaskCenter`),
 * width/height in [0.08, 1.6].
 */
export function applyMaskGizmoDrag(
  orig: MaskState,
  mode: 'move' | 'resize' | 'rotate',
  deltaNormX: number,
  deltaNormY: number,
  deltaDeg = 0
): Pick<MaskState, 'centerX' | 'centerY' | 'width' | 'height' | 'rotation'> {
  if (mode === 'move') {
    return {
      centerX: Number(clamp(orig.centerX + deltaNormX, 0.0, 1.0).toFixed(3)),
      centerY: Number(clamp(orig.centerY + deltaNormY, 0.0, 1.0).toFixed(3)),
      width: orig.width,
      height: orig.height,
      rotation: orig.rotation,
    };
  }
  if (mode === 'resize') {
    return {
      centerX: orig.centerX,
      centerY: orig.centerY,
      width: Number(clamp(orig.width + deltaNormX * 2, 0.08, 1.6).toFixed(3)),
      height: Number(clamp(orig.height + deltaNormY * 2, 0.08, 1.6).toFixed(3)),
      rotation: orig.rotation,
    };
  }
  let nextRot = Math.round(orig.rotation + deltaDeg);
  const nearest45 = Math.round(nextRot / 45) * 45;
  if (Math.abs(nextRot - nearest45) <= 3) nextRot = nearest45;
  return {
    centerX: orig.centerX,
    centerY: orig.centerY,
    width: orig.width,
    height: orig.height,
    rotation: nextRot,
  };
}

/**
 * Map client coordinates on the PlayerViewport stage to normalized clip transform coordinates (-1..1).
 */
export function clientToNormalizedCanvas(
  clientX: number,
  clientY: number,
  rect: { left: number; top: number; width: number; height: number }
): { x: number; y: number } {
  const nx = ((clientX - rect.left) / Math.max(1, rect.width)) * 2 - 1;
  const ny = ((clientY - rect.top) / Math.max(1, rect.height)) * 2 - 1;
  return {
    x: Number(clamp(nx, -0.95, 0.95).toFixed(3)),
    y: Number(clamp(ny, -0.95, 0.95).toFixed(3)),
  };
}

/**
 * Clamp a Bezier tangent handle [x1, y1, x2, y2] cleanly for KeyframeGraphDrawer.
 * x1/x2 stay inside [0, 1] (monotonic time), y1/y2 allow subtle spring overshoot [-0.4, 1.4].
 */
export function clampBezierEasing(easing: [number, number, number, number]): [number, number, number, number] {
  return [
    Number(clamp(easing[0], 0, 1).toFixed(3)),
    Number(clamp(easing[1], -0.4, 1.4).toFixed(3)),
    Number(clamp(easing[2], 0, 1).toFixed(3)),
    Number(clamp(easing[3], -0.4, 1.4).toFixed(3)),
  ];
}

export function clampKeyframeTimeAndValue(
  timeUs: Microseconds,
  value: number,
  clipDurationUs: Microseconds,
  prop: AnimatableProperty
): { timeUs: Microseconds; value: number } {
  const bounds = KEYFRAME_PROPERTY_BOUNDS[prop];
  return {
    timeUs: Math.round(clamp(timeUs, 0, Math.max(0, clipDurationUs))),
    value: Number(clamp(value, bounds.min, bounds.max).toFixed(3)),
  };
}

/**
 * Compute Timeline audio rubber-band Y position & reverse-map pointer Y to volume (0..2, snaps softly at 1.0 = 0dB).
 */
export function computeAudioVolumeLineY(cy: number, ch: number, volume: number): number {
  const volFrac = clamp(volume / 2, 0, 1);
  return cy + ch - 4 - volFrac * (ch - 12);
}

export function computeAudioVolumeFromY(pointerY: number, cy: number, ch: number): number {
  const span = Math.max(8, ch - 12);
  const rawFrac = (cy + ch - 4 - pointerY) / span;
  let vol = clamp(rawFrac * 2, 0, 2);
  // Soft magnetic snap to unity gain (1.0 / 0 dB)
  if (Math.abs(vol - 1.0) < 0.05) vol = 1.0;
  return Number(vol.toFixed(2));
}

export function computeAudioFadeDragUs(
  pointerX: number,
  clipLeftX: number,
  clipWidthPx: number,
  clipDurationUs: Microseconds,
  zoomPxPerSec: number,
  side: 'in' | 'out'
): Microseconds {
  const maxFadeUs = Math.round(clipDurationUs * 0.45);
  const distPx = side === 'in' ? pointerX - clipLeftX : clipLeftX + clipWidthPx - pointerX;
  const rawUs = Math.round((Math.max(0, distPx) / Math.max(1, zoomPxPerSec)) * US_PER_SEC);
  if (rawUs < 40_000) return 0;
  return Math.min(maxFadeUs, rawUs);
}

export function volumeToDbLabel(volume: number): string {
  if (volume <= 0.001) return '-∞ dB';
  const db = 20 * Math.log10(volume);
  const sign = db > 0.05 ? '+' : '';
  return `${sign}${db.toFixed(1)} dB`;
}
