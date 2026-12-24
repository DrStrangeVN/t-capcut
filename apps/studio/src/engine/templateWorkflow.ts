import type { VideoTemplatePreset } from '@t-capcut/presets/templates';

export interface TemplateSlotTransform {
  scale: number;
  x: number;
  y: number;
  fillMode: 'cover' | 'fit';
}

export interface TemplateVibePreset {
  id: string;
  label: string;
  lutId: string;
  lutIntensity: number;
  previewSwatch: string;
}

export const VIBE_PRESETS: TemplateVibePreset[] = [
  { id: 'vibe_cinema', label: 'Điện ảnh Kodak', lutId: 'lut_kodak_2383', lutIntensity: 0.85, previewSwatch: 'linear-gradient(135deg, #1e293b, #b45309)' },
  { id: 'vibe_vintage', label: 'Film Fuji', lutId: 'lut_fuji_eterna', lutIntensity: 0.8, previewSwatch: 'linear-gradient(135deg, #273c2c, #c28e5c)' },
  { id: 'vibe_bright', label: 'Sáng trong', lutId: 'lut_minimal_bright', lutIntensity: 0.72, previewSwatch: 'linear-gradient(135deg, #cbd5e1, #f8fafc)' },
  { id: 'vibe_cyber', label: 'Đêm Tokyo', lutId: 'lut_tokyo_cyber', lutIntensity: 0.88, previewSwatch: 'linear-gradient(135deg, #0f172a, #ec4899)' },
  { id: 'vibe_golden', label: 'Hoàng hôn', lutId: 'lut_golden_hour', lutIntensity: 0.82, previewSwatch: 'linear-gradient(135deg, #7c2d12, #f59e0b)' },
  { id: 'vibe_raw', label: 'Nguyên bản', lutId: 'lut_kodak_2383', lutIntensity: 0, previewSwatch: 'linear-gradient(135deg, #334155, #64748b)' },
];

export const TEXT_POSITION_Y = {
  top: -0.32,
  center: 0,
  bottom: 0.32,
} as const;

export type TextPositionBucket = keyof typeof TEXT_POSITION_Y;

export function parseTextPositionBucket(y?: number): TextPositionBucket {
  if (typeof y !== 'number' || !Number.isFinite(y)) return 'bottom';
  if (y <= -0.14) return 'top';
  if (y < 0.14) return 'center';
  return 'bottom';
}

export function clampSlotTransform(raw?: Partial<TemplateSlotTransform>): TemplateSlotTransform {
  const scale =
    typeof raw?.scale === 'number' && Number.isFinite(raw.scale)
      ? Math.max(0.5, Math.min(2.5, Number(raw.scale.toFixed(2))))
      : 1;
  const x =
    typeof raw?.x === 'number' && Number.isFinite(raw.x)
      ? Math.max(-0.5, Math.min(0.5, Number(raw.x.toFixed(3))))
      : 0;
  const y =
    typeof raw?.y === 'number' && Number.isFinite(raw.y)
      ? Math.max(-0.5, Math.min(0.5, Number(raw.y.toFixed(3))))
      : 0;
  const fillMode = raw?.fillMode === 'fit' ? 'fit' : 'cover';
  return { scale, x, y, fillMode };
}

const fold = (s: string) => s.toLowerCase().normalize('NFD').replace(/\p{M}/gu, '').replaceAll('đ', 'd');

export function matchesTemplate(t: VideoTemplatePreset, query: string) {
  const hay = fold([
    t.name,
    t.desc,
    t.categoryLabel,
    t.aspectRatio,
    t.bpm + 'bpm',
    t.id,
    ...t.slots.map((s) => s.label),
    ...t.texts.map((s) => s.text),
  ].join(' '));
  return fold(query).trim().split(/\s+/).every((word) => hay.includes(word));
}

export function fillShots<T>(current: Record<number, T>, offsets: Record<number, number>, count: number, start: number, items: T[]) {
  const media = { ...current };
  const slips = { ...offsets };
  let used = 0;
  for (let n = 0; n < count && used < items.length; n++) {
    const i = (start + n) % count;
    if (n && media[i] !== undefined) continue;
    media[i] = items[used++]!;
    delete slips[i];
  }
  return { media, slips, used };
}

export function fillRemainingByCyclingAssigned<T>(
  current: Record<number, T>,
  count: number
): { media: Record<number, T>; added: number } {
  const assignedKeys = Object.keys(current)
    .map(Number)
    .filter((i) => i >= 0 && i < count && current[i] !== undefined)
    .sort((a, b) => a - b);
  const media = { ...current };
  if (assignedKeys.length === 0) return { media, added: 0 };
  let cycle = 0;
  let added = 0;
  for (let i = 0; i < count; i++) {
    if (media[i] === undefined) {
      const sourceIdx = assignedKeys[cycle % assignedKeys.length]!;
      media[i] = current[sourceIdx]!;
      cycle++;
      added++;
    }
  }
  return { media, added };
}

export function rotateShots<T>(current: Record<number, T>, offsets: Record<number, number>, count: number) {
  const keys = Object.keys(current).map(Number).filter((i) => i >= 0 && i < count).sort((a, b) => a - b);
  const media: Record<number, T> = {};
  const slips: Record<number, number> = {};
  keys.forEach((i, n) => {
    const source = keys[(n + 1) % keys.length]!;
    media[i] = current[source]!;
    if (offsets[source] !== undefined) slips[i] = offsets[source]!;
  });
  return { media, slips };
}

export function saveTemplateSettings(
  t: VideoTemplatePreset,
  name: string,
  edits: Record<number, string>,
  defaults: NonNullable<VideoTemplatePreset['defaults']>,
  textPositions?: Record<number, number>
): VideoTemplatePreset {
  return {
    ...t,
    id: 'tpl_custom_' + crypto.randomUUID(),
    name,
    categoryLabel: 'Mẫu Của Tôi',
    texts: t.texts.map((x, i) => ({
      ...x,
      text: edits[i]?.trim() || x.text,
      ...(typeof textPositions?.[i] === 'number' ? { y: textPositions[i] } : {}),
    })),
    defaults,
    previewPosterUrl: undefined,
    previewVideoUrl: undefined,
  };
}
