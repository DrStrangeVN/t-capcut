// language: TypeScript, file: apps/studio/src/engine/templateSceneCatalog.ts, target: Studio WebGL2/Canvas2D
import type { TemplateCategory, VideoTemplatePreset } from '@t-capcut/presets';

export interface TemplateSceneAsset {
  id: string;
  filename: string;
  url: string;
  label: string;
  dominantColor: string;
  orientation: 'portrait' | 'landscape';
}

export const TEMPLATE_SCENE_CATALOG: TemplateSceneAsset[] = [
  { id: 'scene_neon_street', filename: 'scene_neon_street.webp', url: '/template-scenes/scene_neon_street.webp', label: 'Phố Đêm Neon', dominantColor: '#111827', orientation: 'portrait' },
  { id: 'scene_sports_car', filename: 'scene_sports_car.webp', url: '/template-scenes/scene_sports_car.webp', label: 'Siêu Xe Đêm', dominantColor: '#0f172a', orientation: 'portrait' },
  { id: 'scene_concert_stage', filename: 'scene_concert_stage.webp', url: '/template-scenes/scene_concert_stage.webp', label: 'Sân Khấu Beat', dominantColor: '#1e1b4b', orientation: 'portrait' },
  { id: 'scene_gaming_esports', filename: 'scene_gaming_esports.webp', url: '/template-scenes/scene_gaming_esports.webp', label: 'Góc Gaming Esports', dominantColor: '#0f172a', orientation: 'landscape' },

  { id: 'scene_morning_coffee', filename: 'scene_morning_coffee.webp', url: '/template-scenes/scene_morning_coffee.webp', label: 'Pha Cà Phê Sáng', dominantColor: '#292524', orientation: 'portrait' },
  { id: 'scene_saigon_vlog', filename: 'scene_saigon_vlog.webp', url: '/template-scenes/scene_saigon_vlog.webp', label: 'Phố Nắng Chiều', dominantColor: '#1c1917', orientation: 'portrait' },
  { id: 'scene_brunch_table', filename: 'scene_brunch_table.webp', url: '/template-scenes/scene_brunch_table.webp', label: 'Bàn Brunch & Matcha', dominantColor: '#292524', orientation: 'portrait' },
  { id: 'scene_desk_journal', filename: 'scene_desk_journal.webp', url: '/template-scenes/scene_desk_journal.webp', label: 'Góc Bàn Nhật Ký', dominantColor: '#1f2937', orientation: 'portrait' },

  { id: 'scene_creator_host', filename: 'scene_creator_host.webp', url: '/template-scenes/scene_creator_host.webp', label: 'Studio Người Nói', dominantColor: '#0f172a', orientation: 'portrait' },
  { id: 'scene_podcast_duo', filename: 'scene_podcast_duo.webp', url: '/template-scenes/scene_podcast_duo.webp', label: 'Podcast Đôi Studio', dominantColor: '#1c1917', orientation: 'landscape' },
  { id: 'scene_fashion_portrait', filename: 'scene_fashion_portrait.webp', url: '/template-scenes/scene_fashion_portrait.webp', label: 'Chân Dung Lookbook', dominantColor: '#27272a', orientation: 'portrait' },
  { id: 'scene_friends_sunset', filename: 'scene_friends_sunset.webp', url: '/template-scenes/scene_friends_sunset.webp', label: 'Kỷ Niệm Hoàng Hôn', dominantColor: '#451a03', orientation: 'portrait' },

  { id: 'scene_tech_laptop', filename: 'scene_tech_laptop.webp', url: '/template-scenes/scene_tech_laptop.webp', label: 'Review Công Nghệ', dominantColor: '#0f172a', orientation: 'landscape' },
  { id: 'scene_luxury_watch', filename: 'scene_luxury_watch.webp', url: '/template-scenes/scene_luxury_watch.webp', label: 'Đồng Hồ Cao Cấp', dominantColor: '#18181b', orientation: 'portrait' },
  { id: 'scene_skincare_bottle', filename: 'scene_skincare_bottle.webp', url: '/template-scenes/scene_skincare_bottle.webp', label: 'Mỹ Phẩm Skincare', dominantColor: '#44403c', orientation: 'portrait' },
  { id: 'scene_sneaker_drop', filename: 'scene_sneaker_drop.webp', url: '/template-scenes/scene_sneaker_drop.webp', label: 'Giày Sneaker Sale', dominantColor: '#1e293b', orientation: 'portrait' },

  { id: 'scene_mountain_sunrise', filename: 'scene_mountain_sunrise.webp', url: '/template-scenes/scene_mountain_sunrise.webp', label: 'Biển Mây Bình Minh', dominantColor: '#164e63', orientation: 'landscape' },
  { id: 'scene_ocean_coast', filename: 'scene_ocean_coast.webp', url: '/template-scenes/scene_ocean_coast.webp', label: 'Bờ Biển Hoàng Hôn', dominantColor: '#0c4a6e', orientation: 'landscape' },
  { id: 'scene_interior_before', filename: 'scene_interior_before.webp', url: '/template-scenes/scene_interior_before.webp', label: 'Phòng Trước Makeover', dominantColor: '#334155', orientation: 'portrait' },
  { id: 'scene_interior_after', filename: 'scene_interior_after.webp', url: '/template-scenes/scene_interior_after.webp', label: 'Phòng Sau Makeover', dominantColor: '#451a03', orientation: 'portrait' },

  { id: 'scene_rainy_window', filename: 'scene_rainy_window.webp', url: '/template-scenes/scene_rainy_window.webp', label: 'Cửa Kính Đêm Mưa', dominantColor: '#0f172a', orientation: 'portrait' },
  { id: 'scene_cinema_stage', filename: 'scene_cinema_stage.webp', url: '/template-scenes/scene_cinema_stage.webp', label: 'Sân Khấu Điện Ảnh', dominantColor: '#09090b', orientation: 'landscape' },
];

export const SCENE_BY_ID: Record<string, TemplateSceneAsset> = Object.fromEntries(
  TEMPLATE_SCENE_CATALOG.map((s) => [s.id, s])
);

const CATEGORY_STORYBOARDS: Record<TemplateCategory, string[]> = {
  beatsync: [
    'scene_neon_street',
    'scene_sports_car',
    'scene_concert_stage',
    'scene_fashion_portrait',
    'scene_sneaker_drop',
    'scene_friends_sunset',
  ],
  vlog: [
    'scene_morning_coffee',
    'scene_saigon_vlog',
    'scene_brunch_table',
    'scene_desk_journal',
    'scene_friends_sunset',
    'scene_fashion_portrait',
  ],
  talking_head: [
    'scene_creator_host',
    'scene_podcast_duo',
    'scene_tech_laptop',
    'scene_desk_journal',
  ],
  commercial: [
    'scene_tech_laptop',
    'scene_luxury_watch',
    'scene_sneaker_drop',
    'scene_skincare_bottle',
    'scene_interior_after',
  ],
  ecommerce: [
    'scene_sneaker_drop',
    'scene_skincare_bottle',
    'scene_luxury_watch',
    'scene_fashion_portrait',
    'scene_tech_laptop',
  ],
  travel: [
    'scene_mountain_sunrise',
    'scene_ocean_coast',
    'scene_friends_sunset',
    'scene_saigon_vlog',
    'scene_rainy_window',
  ],
  intro_outro: [
    'scene_cinema_stage',
    'scene_neon_street',
    'scene_mountain_sunrise',
    'scene_tech_laptop',
    'scene_sports_car',
  ],
  gaming: [
    'scene_gaming_esports',
    'scene_neon_street',
    'scene_concert_stage',
    'scene_sports_car',
  ],
  slideshow: [
    'scene_friends_sunset',
    'scene_fashion_portrait',
    'scene_brunch_table',
    'scene_ocean_coast',
    'scene_morning_coffee',
    'scene_saigon_vlog',
  ],
  splitscreen: [
    'scene_interior_before',
    'scene_interior_after',
    'scene_creator_host',
    'scene_podcast_duo',
    'scene_fashion_portrait',
    'scene_neon_street',
  ],
  collage: [
    'scene_fashion_portrait',
    'scene_morning_coffee',
    'scene_friends_sunset',
    'scene_brunch_table',
    'scene_saigon_vlog',
    'scene_skincare_bottle',
  ],
  quotes: [
    'scene_rainy_window',
    'scene_desk_journal',
    'scene_ocean_coast',
    'scene_mountain_sunrise',
    'scene_saigon_vlog',
  ],
};

function hashString(str: string): number {
  let h = 2166136261;
  for (let i = 0; i < str.length; i++) {
    h ^= str.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return Math.abs(h);
}

function matchKeywordScene(haystack: string): string | null {
  const s = haystack.toLowerCase();
  if (/(before|trước|gốc|chưa sửa|chưa biến)/.test(s)) return 'scene_interior_before';
  if (/(after|sau|thành phẩm|makeover|biến hình xong)/.test(s)) return 'scene_interior_after';
  if (/(cà phê|coffee|latte|sáng|morning|barista)/.test(s)) return 'scene_morning_coffee';
  if (/(brunch|food|món ăn|ẩm thực|matcha|bánh|quán ăn)/.test(s)) return 'scene_brunch_table';
  if (/(podcast|khách mời|phỏng vấn|interview|trò chuyện)/.test(s)) return 'scene_podcast_duo';
  if (/(talking|hormozi|người nói|diễn giả|host|facecam|mc|reaction|chuyên gia)/.test(s)) return 'scene_creator_host';
  if (/(tech|laptop|macbook|màn hình|điện thoại|review công nghệ|unbox|setup)/.test(s)) return 'scene_tech_laptop';
  if (/(đồng hồ|watch|luxury|cao cấp|sang trọng|nước hoa|trang sức)/.test(s)) return 'scene_luxury_watch';
  if (/(skincare|serum|mỹ phẩm|beauty|làm đẹp|son|pastel|kem)/.test(s)) return 'scene_skincare_bottle';
  if (/(sneaker|giày|sale|giảm|chốt đơn|tiktok shop|flash|sản phẩm|giỏ hàng|deal)/.test(s)) return 'scene_sneaker_drop';
  if (/(car|xe|drift|supercar|moto|đua|tốc độ|speed|velocity)/.test(s)) return 'scene_sports_car';
  if (/(concert|dance|nhảy|sân khấu|dj|club|party|beat|rave)/.test(s)) return 'scene_concert_stage';
  if (/(game|gaming|esport|valorant|lol|anime|cyber|highlight|kill)/.test(s)) return 'scene_gaming_esports';
  if (/(núi|flycam|đà lạt|hà giang|mountain|mây|bình minh|sunrise|rừng)/.test(s)) return 'scene_mountain_sunrise';
  if (/(biển|ocean|beach|hoàng hôn|sunset|đảo|du lịch|travel|horizon)/.test(s)) return 'scene_ocean_coast';
  if (/(bạn bè|friends|kỷ niệm|summer|mùa hè|polaroid|photo dump|album|memories)/.test(s)) return 'scene_friends_sunset';
  if (/(lookbook|fashion|thời trang|outfit|ootd|vogue|chân dung|model)/.test(s)) return 'scene_fashion_portrait';
  if (/(mưa|rain|lofi|buồn|quote|thơ|trích dẫn|lyric|đêm|tâm trạng|sad)/.test(s)) return 'scene_rainy_window';
  if (/(trailer|intro|outro|cinema|điện ảnh|đếm ngược|countdown|logo|opener)/.test(s)) return 'scene_cinema_stage';
  if (/(nhật ký|journal|sách|học|study|desk|ghi chép|sài gòn|saigon)/.test(s)) return 'scene_desk_journal';
  if (/(phố|street|neon|tokyo|night|đường phố)/.test(s)) return 'scene_neon_street';
  return null;
}

const CURATED_TEMPLATE_SCENES: Record<string, string[]> = {
  tpl_shop_unboxing_4k: ['scene_luxury_watch', 'scene_tech_laptop', 'scene_sneaker_drop'],
  tpl_v7_before_after_wipe: ['scene_interior_before', 'scene_fashion_portrait', 'scene_interior_after'],
  tpl_v7_daily_mini_film: ['scene_ocean_coast', 'scene_podcast_duo', 'scene_ocean_coast', 'scene_tech_laptop'],
  tpl_v7_wedding_travel_slowmo: ['scene_mountain_sunrise', 'scene_ocean_coast', 'scene_mountain_sunrise', 'scene_ocean_coast'],
  tpl_v7_fitness_drop_edit: ['scene_neon_street', 'scene_concert_stage', 'scene_sports_car', 'scene_fashion_portrait', 'scene_neon_street'],
  tpl_v7_edu_explainer_pro: ['scene_podcast_duo', 'scene_tech_laptop', 'scene_mountain_sunrise'],
  tpl_v12_glowup_transform: ['scene_morning_coffee', 'scene_fashion_portrait', 'scene_neon_street', 'scene_concert_stage'],
  tpl_v12_food_review_viral: ['scene_brunch_table', 'scene_morning_coffee', 'scene_saigon_vlog', 'scene_brunch_table'],
  tpl_v12_year_recap_memories: ['scene_friends_sunset', 'scene_saigon_vlog', 'scene_morning_coffee', 'scene_fashion_portrait', 'scene_ocean_coast', 'scene_rainy_window'],
  tpl_v12_ootd_lookbook_split: ['scene_fashion_portrait', 'scene_sneaker_drop', 'scene_saigon_vlog', 'scene_luxury_watch'],
  tpl_v12_kpi_founder_pitch: ['scene_tech_laptop', 'scene_podcast_duo', 'scene_mountain_sunrise', 'scene_tech_laptop'],
};

/**
 * Resolve a coherent, visually varied sequence of real scene IDs for every slot in a template.
 */
export function resolveTemplateSceneIds(template: VideoTemplatePreset): string[] {
  const curated = CURATED_TEMPLATE_SCENES[template.id];
  if (curated && curated.length > 0) {
    return template.slots.map((_, idx) => curated[idx % curated.length]!);
  }
  const pool = CATEGORY_STORYBOARDS[template.category] ?? CATEGORY_STORYBOARDS.beatsync;
  const tplText = `${template.name} ${template.desc}`;
  const isBeforeAfter = /(before|after|trước.*sau|so sánh|makeover|biến hình)/i.test(tplText);

  if (isBeforeAfter) {
    return template.slots.map((slot, idx) => {
      const slotMatch = matchKeywordScene(slot.label);
      if (slotMatch) return slotMatch;
      return idx % 2 === 0 ? 'scene_interior_before' : 'scene_interior_after';
    });
  }

  const tplKeyword = matchKeywordScene(tplText);
  const seed = hashString(template.id);
  const rotatedPool = pool.map((_, i) => pool[(i + seed) % pool.length]!);
  const orderedPool = tplKeyword
    ? [tplKeyword, ...rotatedPool.filter((id) => id !== tplKeyword)]
    : rotatedPool;

  const used = new Set<string>();
  return template.slots.map((slot, idx) => {
    const slotMatch = matchKeywordScene(slot.label);
    if (slotMatch && (!used.has(slotMatch) || idx === 0)) {
      used.add(slotMatch);
      return slotMatch;
    }
    const pick = orderedPool[idx % orderedPool.length]!;
    used.add(pick);
    return pick;
  });
}

// Singleton decoded image cache for smooth 60fps Canvas2D rendering
const imageCache = new Map<string, HTMLImageElement>();
const imageStatus = new Map<string, 'loading' | 'loaded' | 'error'>();
const pendingListeners = new Map<string, Set<() => void>>();

export function getCachedImage(url: string, onReady?: () => void): HTMLImageElement | null {
  if (!url) return null;
  const status = imageStatus.get(url);
  if (status === 'loaded') {
    const img = imageCache.get(url);
    return img && img.naturalWidth > 0 ? img : null;
  }
  if (status === 'error') return null;

  if (onReady) {
    let set = pendingListeners.get(url);
    if (!set) {
      set = new Set();
      pendingListeners.set(url, set);
    }
    set.add(onReady);
  }

  if (!status && typeof Image !== 'undefined') {
    imageStatus.set(url, 'loading');
    const img = new Image();
    img.crossOrigin = 'anonymous';
    img.decoding = 'async';
    img.onload = () => {
      imageCache.set(url, img);
      imageStatus.set(url, 'loaded');
      const listeners = pendingListeners.get(url);
      if (listeners) {
        listeners.forEach((cb) => cb());
        pendingListeners.delete(url);
      }
    };
    img.onerror = () => {
      imageStatus.set(url, 'error');
      pendingListeners.delete(url);
    };
    img.src = url;
  }

  return null;
}

export function getSceneImage(sceneId: string, onReady?: () => void): HTMLImageElement | null {
  const asset = SCENE_BY_ID[sceneId] ?? TEMPLATE_SCENE_CATALOG[0]!;
  return getCachedImage(asset.url, onReady);
}

// Fast LUT Visual Grading approximation so each template shows its distinct film/color look
export interface PreviewLutGrade {
  cssFilter: string;
  tintOverlay: string | null;
  tintMode: GlobalCompositeOperation;
  vignetteAlpha: number;
}

export function resolvePreviewLutGrade(lutId?: string): PreviewLutGrade {
  const id = (lutId || '').toLowerCase();
  if (/(bw|mono|noir|ilford|leica_bw|black_white|gray)/.test(id)) {
    return { cssFilter: 'grayscale(1) contrast(1.22) brightness(0.98)', tintOverlay: null, tintMode: 'source-over', vignetteAlpha: 0.34 };
  }
  if (/(cyber|neon|tokyo|blade|synth|glitch|street_noir)/.test(id)) {
    return { cssFilter: 'contrast(1.16) saturate(1.28) brightness(0.97)', tintOverlay: 'rgba(6, 182, 212, 0.14)', tintMode: 'overlay', vignetteAlpha: 0.3 };
  }
  if (/(kodak|2383|oppenheimer|blockbuster|autumn|golden|amber|warm|sepia)/.test(id)) {
    return { cssFilter: 'contrast(1.12) saturate(1.15) sepia(0.18)', tintOverlay: 'rgba(245, 158, 11, 0.14)', tintMode: 'soft-light', vignetteAlpha: 0.28 };
  }
  if (/(fuji|eterna|matcha|forest|hongkong|matrix)/.test(id)) {
    return { cssFilter: 'contrast(1.06) saturate(1.08) brightness(0.99)', tintOverlay: 'rgba(16, 185, 129, 0.13)', tintMode: 'soft-light', vignetteAlpha: 0.22 };
  }
  if (/(seoul|pastel|peach|skin|cream|minimal|bright|crisp|ecommerce)/.test(id)) {
    return { cssFilter: 'contrast(1.04) saturate(1.1) brightness(1.06)', tintOverlay: 'rgba(255, 228, 230, 0.1)', tintMode: 'screen', vignetteAlpha: 0.12 };
  }
  if (/(teal|aqua|maldives|nordic|cobalt|cold|cinestill|night|800t)/.test(id)) {
    return { cssFilter: 'contrast(1.14) saturate(1.12) brightness(0.96)', tintOverlay: 'rgba(14, 116, 144, 0.16)', tintMode: 'overlay', vignetteAlpha: 0.3 };
  }
  if (/(lavender|dream|anime|makoto|polaroid)/.test(id)) {
    return { cssFilter: 'contrast(1.05) saturate(1.2) brightness(1.03)', tintOverlay: 'rgba(167, 139, 250, 0.15)', tintMode: 'soft-light', vignetteAlpha: 0.18 };
  }
  return { cssFilter: 'contrast(1.06) saturate(1.08)', tintOverlay: null, tintMode: 'source-over', vignetteAlpha: 0.18 };
}

// Lightweight authentic Text Style Resolver matching TEXT_CATALOG without bundling 150KB JSON
export interface PreviewTextStyle {
  fontFamily: string;
  fontWeight: number;
  italic: boolean;
  color: string;
  gradientColors?: [string, string];
  strokeColor?: string;
  strokeWidth: number;
  backgroundColor?: string;
  borderColor?: string;
  glowColor?: string;
  karaokeActiveColor?: string;
  karaokeActiveBg?: string;
  yNorm: number; // -0.45 (top) to +0.42 (bottom)
  uppercase?: boolean;
  letterSpacing?: number;
  sizeScale: number;
  badgeTag?: string;
}

const KNOWN_TEXT_STYLES: Record<string, Partial<PreviewTextStyle>> = {
  krk_hormozi: {
    fontWeight: 900,
    color: '#FFFFFF',
    karaokeActiveColor: '#FACC15',
    strokeColor: '#000000',
    strokeWidth: 4,
    yNorm: 0.24,
    uppercase: true,
    sizeScale: 1.12,
  },
  krk_classic_pill: {
    fontWeight: 800,
    color: '#FFFFFF',
    karaokeActiveColor: '#FFFFFF',
    karaokeActiveBg: '#06B6D4',
    backgroundColor: 'rgba(10, 14, 24, 0.72)',
    yNorm: 0.3,
    sizeScale: 0.96,
  },
  krk_liquid_glass: {
    fontWeight: 700,
    color: '#F8FAFC',
    karaokeActiveColor: '#38BDF8',
    backgroundColor: 'rgba(15, 23, 42, 0.62)',
    borderColor: 'rgba(255, 255, 255, 0.22)',
    yNorm: 0.31,
    sizeScale: 0.92,
  },
  krk_neon_cyber: {
    fontWeight: 900,
    color: '#E0F2FE',
    karaokeActiveColor: '#F472B6',
    strokeColor: '#831843',
    strokeWidth: 2,
    glowColor: '#F472B6',
    yNorm: 0.26,
    uppercase: true,
    sizeScale: 1.04,
  },
  krk_comic_punch: {
    fontWeight: 900,
    italic: true,
    color: '#FFFFFF',
    karaokeActiveColor: '#34D399',
    strokeColor: '#000000',
    strokeWidth: 3.5,
    yNorm: 0.25,
    uppercase: true,
    sizeScale: 1.08,
  },
  krk_doc_serif: {
    fontFamily: 'Georgia, "Times New Roman", serif',
    fontWeight: 600,
    italic: true,
    color: '#F1F5F9',
    karaokeActiveColor: '#FBBF24',
    strokeColor: 'rgba(0,0,0,0.65)',
    strokeWidth: 1.5,
    yNorm: 0.32,
    sizeScale: 0.92,
  },
  ttl_cinematic_letter: {
    fontFamily: 'Georgia, "Times New Roman", serif',
    fontWeight: 400,
    color: '#FFFFFF',
    letterSpacing: 3,
    glowColor: 'rgba(255,255,255,0.45)',
    yNorm: 0,
    uppercase: true,
    sizeScale: 1.15,
  },
  ttl_vlog_stamp: {
    fontFamily: '"SF Mono", ui-monospace, Menlo, monospace',
    fontWeight: 700,
    color: '#FDE68A',
    backgroundColor: 'rgba(15, 23, 42, 0.56)',
    borderColor: 'rgba(253, 230, 138, 0.35)',
    yNorm: -0.32,
    sizeScale: 0.78,
  },
  ttl_hook_hook: {
    fontWeight: 900,
    color: '#FACC15',
    strokeColor: '#000000',
    strokeWidth: 4,
    yNorm: -0.06,
    uppercase: true,
    sizeScale: 1.18,
  },
  soc_price_sale: {
    fontWeight: 900,
    color: '#FFFFFF',
    backgroundColor: 'rgba(234, 88, 12, 0.94)',
    borderColor: '#FED7AA',
    yNorm: 0.22,
    uppercase: true,
    sizeScale: 1.0,
    badgeTag: 'HOT DEAL',
  },
  soc_cta_link: {
    fontWeight: 800,
    color: '#FFFFFF',
    backgroundColor: 'rgba(220, 38, 38, 0.92)',
    borderColor: 'rgba(255,255,255,0.35)',
    yNorm: 0.33,
    uppercase: true,
    sizeScale: 0.88,
  },
  soc_before_label: {
    fontWeight: 900,
    color: '#FFFFFF',
    backgroundColor: 'rgba(15, 23, 42, 0.78)',
    borderColor: '#38BDF8',
    yNorm: -0.32,
    uppercase: true,
    sizeScale: 0.94,
  },
  lt_glass_speaker: {
    fontWeight: 700,
    color: '#FFFFFF',
    backgroundColor: 'rgba(15, 23, 42, 0.76)',
    borderColor: '#38BDF8',
    yNorm: 0.34,
    sizeScale: 0.84,
  },
  lt_location_pin: {
    fontFamily: '"SF Mono", ui-monospace, monospace',
    fontWeight: 700,
    color: '#FEF3C7',
    backgroundColor: 'rgba(15, 23, 42, 0.68)',
    yNorm: -0.33,
    sizeScale: 0.78,
  },
};

export function resolvePreviewTextStyle(presetId: string, karaoke?: boolean): PreviewTextStyle {
  const base: PreviewTextStyle = {
    fontFamily: '-apple-system, BlinkMacSystemFont, "SF Pro Display", sans-serif',
    fontWeight: 800,
    italic: false,
    color: '#FFFFFF',
    strokeColor: 'rgba(0,0,0,0.85)',
    strokeWidth: 2.5,
    yNorm: karaoke ? 0.27 : 0,
    sizeScale: 1,
  };
  const exact = KNOWN_TEXT_STYLES[presetId];
  if (exact) return { ...base, ...exact };

  const id = presetId.toLowerCase();
  if (id.includes('news') || id.includes('live') || id.includes('breaking')) {
    return { ...base, backgroundColor: 'rgba(220, 38, 38, 0.92)', strokeWidth: 0, yNorm: 0.32, uppercase: true, sizeScale: 0.88, badgeTag: 'LIVE' };
  }
  if (id.includes('price') || id.includes('sale') || id.includes('shop') || id.includes('promo')) {
    return { ...base, backgroundColor: 'rgba(234, 88, 12, 0.92)', borderColor: '#FDE047', strokeWidth: 0, yNorm: 0.24, uppercase: true, sizeScale: 0.96 };
  }
  if (id.includes('serif') || id.includes('editorial') || id.includes('vogue') || id.includes('quote') || id.includes('cinema')) {
    return { ...base, fontFamily: 'Georgia, "Times New Roman", serif', italic: true, fontWeight: 600, color: '#FEF3C7', strokeWidth: 1.5, yNorm: 0.02, sizeScale: 1.05 };
  }
  if (id.includes('neon') || id.includes('cyber') || id.includes('glitch')) {
    return { ...base, gradientColors: ['#67E8F9', '#C084FC'], glowColor: '#22D3EE', strokeColor: '#020617', strokeWidth: 2.5, yNorm: -0.05, uppercase: true, sizeScale: 1.08 };
  }
  if (id.includes('lt_') || id.includes('lower') || id.includes('speaker')) {
    return { ...base, backgroundColor: 'rgba(15, 23, 42, 0.76)', borderColor: '#38BDF8', strokeWidth: 0, yNorm: 0.33, sizeScale: 0.84 };
  }
  if (id.includes('stamp') || id.includes('date') || id.includes('pin') || id.includes('badge') || id.includes('top')) {
    return { ...base, fontFamily: '"SF Mono", ui-monospace, monospace', color: '#FDE68A', backgroundColor: 'rgba(15, 23, 42, 0.62)', strokeWidth: 0, yNorm: -0.32, sizeScale: 0.8 };
  }
  if (karaoke || id.includes('krk') || id.includes('sub') || id.includes('caption')) {
    return { ...base, fontWeight: 900, karaokeActiveColor: '#FACC15', strokeColor: '#000000', strokeWidth: 3.5, yNorm: 0.26, uppercase: true, sizeScale: 1.02 };
  }
  // Diverse deterministic accents for CapCut cloned word arts (`wa_cc_*`)
  if (id.startsWith('wa_cc_')) {
    const palettes: Array<Partial<PreviewTextStyle>> = [
      { gradientColors: ['#FFFFFF', '#BAE6FD'], strokeColor: '#020617', strokeWidth: 3.5, uppercase: true, yNorm: -0.06, sizeScale: 1.12 },
      { color: '#FEF08A', strokeColor: '#000000', strokeWidth: 4, italic: true, uppercase: true, yNorm: 0.0, sizeScale: 1.14 },
      { fontFamily: 'Georgia, serif', color: '#FFFFFF', glowColor: 'rgba(255,255,255,0.55)', strokeWidth: 1.5, yNorm: 0.04, sizeScale: 1.08 },
      { color: '#FFFFFF', backgroundColor: 'rgba(15, 23, 42, 0.72)', borderColor: 'rgba(255,255,255,0.28)', strokeWidth: 0, yNorm: 0.16, sizeScale: 0.94 },
    ];
    return { ...base, ...palettes[hashString(presetId) % palettes.length]! };
  }
  return base;
}
