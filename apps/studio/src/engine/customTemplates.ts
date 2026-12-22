// language: TypeScript, file: apps/studio/src/engine/customTemplates.ts, target: Studio WebGL2/React
import { US_PER_SEC, type Project } from '@t-capcut/schema';
import type { TemplateCategory, TemplateSlotSpec, TemplateTextSpec, VideoTemplatePreset } from '@t-capcut/presets/templates';

const STORAGE_KEY = 'tcapcut_custom_templates_v1';

export function loadCustomTemplates(): VideoTemplatePreset[] {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return parsed.filter(
      (x): x is VideoTemplatePreset =>
        Boolean(x && typeof x.id === 'string' && typeof x.name === 'string' && Array.isArray(x.slots) && x.slots.length > 0)
    );
  } catch {
    return [];
  }
}

export function saveCustomTemplate(tpl: VideoTemplatePreset): VideoTemplatePreset[] {
  const existing = loadCustomTemplates().filter((x) => x.id !== tpl.id);
  const next = [tpl, ...existing].slice(0, 60);
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(next));
    if (typeof window !== 'undefined') window.dispatchEvent(new Event('tcapcut:custom-templates-changed'));
  } catch {
    /* ignore storage quota errors */
  }
  return next;
}

export function deleteCustomTemplate(id: string): VideoTemplatePreset[] {
  const next = loadCustomTemplates().filter((x) => x.id !== id);
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(next));
    if (typeof window !== 'undefined') window.dispatchEvent(new Event('tcapcut:custom-templates-changed'));
  } catch {
    /* ignore */
  }
  return next;
}

/**
 * Pure helper: swap two slot indices cleanly in a sparse slot record (media assets or slip offsets).
 */
export function swapSlotRecord<T>(map: Record<number, T>, fromIdx: number, toIdx: number): Record<number, T> {
  if (fromIdx === toIdx || fromIdx < 0 || toIdx < 0) return map;
  const next = { ...map };
  const a = map[fromIdx];
  const b = map[toIdx];
  if (a !== undefined) next[toIdx] = a;
  else delete next[toIdx];
  if (b !== undefined) next[fromIdx] = b;
  else delete next[fromIdx];
  return next;
}

/**
 * Pure helper: rotate/shuffle assigned entries across occupied slot indices deterministically or randomly.
 */
export function rotateAssignedSlots<T>(map: Record<number, T>, slotCount: number): Record<number, T> {
  const occupied = Object.keys(map)
    .map(Number)
    .filter((i) => Number.isInteger(i) && i >= 0 && i < slotCount)
    .sort((a, b) => a - b);
  if (occupied.length < 2) return map;
  const next = { ...map };
  for (let i = 0; i < occupied.length; i++) {
    const srcIdx = occupied[(i + 1) % occupied.length]!;
    const dstIdx = occupied[i]!;
    next[dstIdx] = map[srcIdx]!;
  }
  return next;
}

/**
 * Extract a reusable CapCut-style VideoTemplatePreset from the user's current edited Project timeline.
 */
export function createCustomTemplateFromProject(project: Project, customName?: string): VideoTemplatePreset {
  const clips = Object.values(project.clips);
  const trackMap = new Map(project.tracks.map((t) => [t.id, t]));

  const visualClips = clips
    .filter((c) => (c.kind === 'video' || c.kind === 'image') && !c.disabled)
    .sort((a, b) => a.timelineStartUs - b.timelineStartUs);

  const slots: TemplateSlotSpec[] = visualClips.slice(0, 12).map((c, idx) => {
    const tr = trackMap.get(c.trackId);
    const isOverlay = tr?.type === 'overlay';
    return {
      id: `cs_${idx + 1}`,
      label: c.templateSlotLabel || c.name || `Cảnh #${idx + 1}`,
      durationUs: Math.max(400_000, Math.round(c.durationUs)),
      trackRole: isOverlay ? 'overlay' : 'main',
      ...(isOverlay ? { startUs: Math.max(0, Math.round(c.timelineStartUs)) } : {}),
      ...(c.transitionIn?.type ? { transitionId: c.transitionIn.type } : {}),
      ...(c.effects?.[0]?.shaderId ? { vfxId: c.effects[0].shaderId } : {}),
      ...(c.animation ? { animation: c.animation } : {}),
      ...(c.speed.mode === 'curve'
        ? {
            speedMode: 'curve' as const,
            speedPreset:
              c.speed.presetName === 'hero' ||
              c.speed.presetName === 'bullet' ||
              c.speed.presetName === 'jump_cut' ||
              c.speed.presetName === 'flash_in' ||
              c.speed.presetName === 'flash_out'
                ? c.speed.presetName
                : ('montage' as const),
          }
        : c.speed.rate && c.speed.rate !== 1
          ? { speedRate: c.speed.rate }
          : {}),
    };
  });

  if (slots.length === 0) {
    slots.push(
      { id: 'cs_1', label: 'Cảnh Mở Đầu', durationUs: 2_000_000, animation: { in: 'zoom_in', combo: 'ken_burns_in' } },
      { id: 'cs_2', label: 'Cảnh Chính', durationUs: 2_200_000, transitionId: 'whip_left', animation: { combo: 'handheld_float' } },
      { id: 'cs_3', label: 'Cảnh Kết', durationUs: 2_000_000, transitionId: 'dissolve', animation: { combo: 'ken_burns_out' } }
    );
  }

  const texts: TemplateTextSpec[] = clips
    .filter((c) => c.kind === 'text' && c.text?.text?.trim() && !c.disabled)
    .sort((a, b) => a.timelineStartUs - b.timelineStartUs)
    .slice(0, 8)
    .map((c) => ({
      presetId: c.text?.karaokeEnabled ? 'krk_hormozi' : 'krk_classic_pill',
      text: c.text!.text.trim(),
      startUs: Math.max(0, Math.round(c.timelineStartUs)),
      durationUs: Math.max(600_000, Math.round(c.durationUs)),
      karaoke: Boolean(c.text?.karaokeEnabled),
    }));

  const firstLut = visualClips.find((c) => c.colorGrade?.lutId)?.colorGrade?.lutId || 'lut_kodak_2383';
  const ar =
    project.settings.aspectRatio === '16:9' ||
    project.settings.aspectRatio === '9:16' ||
    project.settings.aspectRatio === '1:1' ||
    project.settings.aspectRatio === '4:3' ||
    project.settings.aspectRatio === '2.35:1'
      ? project.settings.aspectRatio
      : '9:16';

  const totalSec = (
    slots.filter((s) => s.trackRole !== 'overlay').reduce((acc, s) => acc + s.durationUs, 0) / US_PER_SEC
  ).toFixed(1);

  const category: TemplateCategory = ar === '16:9' ? 'commercial' : 'beatsync';
  const title = (customName || project.name || 'Mẫu Của Tôi').trim();

  return {
    id: `tpl_user_${Date.now()}`,
    name: title,
    category,
    categoryLabel: 'Mẫu Của Tôi',
    aspectRatio: ar,
    bpm: 120,
    desc: `Mẫu cá nhân lưu từ dự án (${slots.length} cảnh · ${totalSec}s · ${ar})`,
    lutId: firstLut,
    musicId: 'mus_beat_tiktok128',
    previewGradient: 'linear-gradient(135deg, #0ea5e9, #6366f1)',
    slots,
    texts,
  };
}
