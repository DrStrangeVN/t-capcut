import {
  createDefaultAudioState,
  createDefaultChromaKey,
  createDefaultColorGrade,
  createDefaultMask,
  createDefaultSpeed,
  createDefaultTextStyle,
  createDefaultTransform,
  type BrandKitRecord,
  type Clip,
  type Project,
} from '@t-capcut/schema';
import { LUT_BY_ID } from './luts-catalog.js';

export const DEFAULT_BRAND_KITS: BrandKitRecord[] = [
  {
    id: 'bk_studio_glass',
    name: 'T-Studio Liquid Glass',
    handleText: '@tcapcut.studio',
    primaryColor: '#FFFFFF',
    secondaryColor: '#94A3B8',
    accentColor: '#0A84FF',
    fontFamily: 'Inter, -apple-system, BlinkMacSystemFont, sans-serif',
    captionPreset: 'liquid-glass',
    defaultLutId: 'lut_minimal_bright',
    introSubTemplateId: 'sub_v7_intro_glass',
    outroSubTemplateId: 'sub_v7_outro_brand_card',
    createdAt: 1700000000000,
    updatedAt: 1700000000000,
  },
  {
    id: 'bk_tiktok_flash',
    name: 'TikTok Viral & Shop',
    handleText: '@shop.chotdon',
    primaryColor: '#FFFFFF',
    secondaryColor: '#090D16',
    accentColor: '#FACC15',
    fontFamily: 'Inter, -apple-system, BlinkMacSystemFont, sans-serif',
    captionPreset: 'hormozi-pop',
    defaultLutId: 'lut_crisp_ecommerce',
    introSubTemplateId: 'sub_intro_hook_slam',
    outroSubTemplateId: 'sub_cta_flashsale',
    createdAt: 1700000000000,
    updatedAt: 1700000000000,
  },
  {
    id: 'bk_cinema_editorial',
    name: 'Cinema Editorial 2383',
    handleText: 'DIRECTED IN T-CAPCUT',
    primaryColor: '#FEF3C7',
    secondaryColor: '#1C1917',
    accentColor: '#F59E0B',
    fontFamily: 'Georgia, serif',
    captionPreset: 'doc-serif',
    defaultLutId: 'lut_kodak_2383',
    introSubTemplateId: 'sub_intro_cinema',
    outroSubTemplateId: 'sub_outro_credits',
    createdAt: 1700000000000,
    updatedAt: 1700000000000,
  },
  {
    id: 'bk_podcast_clean',
    name: 'Podcast & Education Minimal',
    handleText: '@podcast.vn',
    primaryColor: '#F8FAFC',
    secondaryColor: '#1E293B',
    accentColor: '#38BDF8',
    fontFamily: 'Inter, -apple-system, BlinkMacSystemFont, sans-serif',
    captionPreset: 'minimal-podcast',
    defaultLutId: 'lut_skin_glow',
    introSubTemplateId: 'sub_v7_lt_studio_pro',
    outroSubTemplateId: 'sub_v7_outro_bell',
    createdAt: 1700000000000,
    updatedAt: 1700000000000,
  },
];

/**
 * Apply a Brand Kit across an entire project: restyles text/captions, sets LUT on main video clips,
 * and inserts/updates an idempotent corner handle watermark if `handleText` is configured.
 */
export function applyBrandKitToProject(
  project: Project,
  brandKit: BrandKitRecord,
  opts?: { applyLut?: boolean; includeWatermark?: boolean }
): { project: Project; updatedClips: number; watermarkClipId: string | null } {
  const next: Project = JSON.parse(JSON.stringify(project));
  next.brandKitId = brandKit.id;
  let updatedClips = 0;

  const applyLut = opts?.applyLut !== false;
  const includeWatermark = opts?.includeWatermark !== false && Boolean(brandKit.handleText?.trim());

  const watermarkId = 'brand_kit_watermark';
  const lutTitle = brandKit.defaultLutId ? (LUT_BY_ID[brandKit.defaultLutId]?.title ?? brandKit.defaultLutId) : null;
  let maxEndUs = 0;
  for (const clip of Object.values(next.clips)) {
    if (clip.id === watermarkId) continue;
    maxEndUs = Math.max(maxEndUs, clip.timelineStartUs + clip.durationUs);
    if (clip.kind === 'text' && clip.text) {
      clip.text.fontFamily = brandKit.fontFamily;
      clip.text.color = brandKit.primaryColor;
      clip.text.karaokeActiveColor = brandKit.accentColor;
      clip.text.highlightColor = brandKit.accentColor;
      clip.text.accentBarColor = brandKit.accentColor;
      if (clip.text.karaokeEnabled || clip.text.karaokePreset !== 'none') {
        clip.text.karaokePreset = brandKit.captionPreset;
      }
      clip.text.lineHeight = Math.max(1.3, clip.text.lineHeight || 1.3);
      updatedClips++;
    } else if (applyLut && brandKit.defaultLutId && (clip.kind === 'video' || clip.kind === 'image')) {
      clip.colorGrade.lutId = brandKit.defaultLutId;
      clip.colorGrade.lutName = lutTitle ?? brandKit.defaultLutId;
      if (!clip.colorGrade.lutIntensity || clip.colorGrade.lutIntensity <= 0) {
        clip.colorGrade.lutIntensity = 0.78;
      }
      updatedClips++;
    }
  }

  // Idempotent corner watermark
  let watermarkClipId: string | null = null;
  if (includeWatermark && brandKit.handleText?.trim()) {
    const textTrack = next.tracks.find((t) => t.type === 'text') ?? next.tracks[0];
    const durUs = Math.max(3_000_000, maxEndUs);
    const wmClip: Clip = {
      id: watermarkId,
      trackId: textTrack.id,
      assetId: null,
      kind: 'text',
      name: `Brand: ${brandKit.name}`,
      timelineStartUs: 0,
      durationUs: durUs,
      sourceStartUs: 0,
      sourceDurationUs: durUs,
      locked: false,
      disabled: false,
      transform: { ...createDefaultTransform(), x: -0.32, y: -0.42, opacity: 0.78 },
      colorGrade: createDefaultColorGrade(),
      chromaKey: createDefaultChromaKey(),
      mask: createDefaultMask(),
      speed: createDefaultSpeed(),
      audio: createDefaultAudioState(),
      keyframes: {},
      text: {
        ...createDefaultTextStyle(brandKit.handleText.trim()),
        fontFamily: brandKit.fontFamily,
        fontSize: 28,
        fontWeight: 700,
        color: brandKit.primaryColor,
        strokeWidth: 0,
        backgroundColor: 'rgba(12, 14, 20, 0.56)',
        backgroundRadius: 99,
        backgroundPadding: 10,
        accentBarColor: brandKit.accentColor,
        karaokeEnabled: false,
        karaokePreset: 'none',
        animationIn: 'fade',
        lineHeight: 1.35,
      },
      effects: [],
      aiMattingEnabled: false,
      autoReframeEnabled: false,
    };
    next.clips[watermarkId] = wmClip;
    watermarkClipId = watermarkId;
  } else if (next.clips[watermarkId]) {
    delete next.clips[watermarkId];
  }

  return { project: next, updatedClips, watermarkClipId };
}
