import { TEMPLATE_SCENE_OVERRIDES } from './preview-scenes.js';
import { STORYBOARDS, LINKED_STORIES } from './storyboards.js';
import { ASPECT_RATIO_DIMENSIONS, US_PER_SEC, createDefaultAudioState, createDefaultChromaKey, createDefaultColorGrade, createDefaultMask, createDefaultSpeed, createDefaultTransform, type AspectRatioPreset, type CanvasBackgroundConfig, type Clip, type ClipAnimationState, type ColorGradeState, type MaskState, type MediaAsset, type Project, type TransformState, type Track, createEmptyProject } from '@t-capcut/schema';
import { STICKERS_CATALOG } from './stickers-catalog.js';
import { TEXT_CATALOG, buildTextStyleFromPreset } from './text-catalog.js';
import { TRANSITION_BY_ID } from './transitions-catalog.js';
import { VFX_BY_ID } from './vfx-catalog.js';

export type TemplateCategory = 'beatsync' | 'vlog' | 'talking_head' | 'commercial' | 'travel' | 'intro_outro' | 'gaming' | 'slideshow' | 'splitscreen' | 'collage' | 'ecommerce' | 'quotes';
export interface TemplateSlotSpec {
    id: string;
    label: string;
    durationUs: number;
    trackRole?: 'main' | 'overlay';
    startUs?: number;
    transformOverride?: Partial<TransformState>;
    maskOverride?: Partial<MaskState>;
    animation?: ClipAnimationState;
    speedMode?: 'uniform' | 'curve';
    speedRate?: number;
    speedPreset?: 'montage' | 'hero' | 'bullet' | 'jump_cut' | 'flash_in' | 'flash_out';
    transitionId?: string;
    vfxId?: string;
    kenBurnsZoom?: boolean;
}
export interface TemplateTextSpec {
    presetId: string;
    text: string;
    startUs: number;
    durationUs: number;
    karaoke?: boolean;
    y?: number;
}
export interface TemplateStickerSpec {
    presetId: string;
    startUs: number;
    durationUs: number;
    x?: number;
    y?: number;
    scale?: number;
}
export interface TemplateSfxEventSpec {
    sfxId: string;
    startUs: number;
    volume?: number;
}
export interface VideoTemplatePreset {
    id: string;
    name: string;
    category: TemplateCategory;
    categoryLabel: string;
    aspectRatio: Exclude<AspectRatioPreset, 'custom'>;
    bpm: number;
    desc: string;
    lutId: string;
    musicId: string;
    previewGradient: string;
    sceneIds?: string[];
    defaults?: { pacingScale: number; lutIntensity: number; musicVolume: number; keepOriginalAudio: boolean };
    previewVideoUrl?: string;
    previewPosterUrl?: string;
    canvasBackground?: CanvasBackgroundConfig;
    adjustmentGrade?: Partial<ColorGradeState>;
    slots: TemplateSlotSpec[];
    texts: TemplateTextSpec[];
    stickers?: TemplateStickerSpec[];
    sfxEvents?: TemplateSfxEventSpec[];
}
/**
 * Instantiate a complete ready-to-edit Project timeline from a VideoTemplatePreset + matched slot MediaAssets + optional music MediaAsset.
 */

const RAW_HANDCRAFTED_TEMPLATES: VideoTemplatePreset[] = [
    ...STORYBOARDS, ...LINKED_STORIES,
    {
        id: 'tpl_tiktok_beatsync',
        name: 'TikTok Beat-Sync Flash (6 Slots)',
        category: 'beatsync',
        categoryLabel: 'Beat-Sync',
        aspectRatio: '9:16',
        bpm: 128,
        desc: '6 cảnh cắt đúng phách 128 BPM + Zoom Pulse + Flash White + Speed Montage',
        lutId: 'lut_tokyo_cyber',
        musicId: 'mus_beat_tiktok128',
        previewGradient: 'linear-gradient(135deg, #be185d, #06b6d4)',
        slots: [
            { id: 's1', label: 'Cảnh mở đầu bắt mắt', durationUs: 1_400_000, vfxId: 'beat_pulse' },
            { id: 's2', label: 'Góc cận động 1', durationUs: 940_000, transitionId: 'flash_white', speedMode: 'curve', speedPreset: 'montage' },
            { id: 's3', label: 'Góc chuyển động 2', durationUs: 940_000, transitionId: 'whip_left' },
            { id: 's4', label: 'Cao trào giữa nhịp', durationUs: 940_000, transitionId: 'zoom_in', vfxId: 'chromatic' },
            { id: 's5', label: 'Biến hình nhanh', durationUs: 940_000, transitionId: 'glitch' },
            { id: 's6', label: 'Kết thúc bùng nổ', durationUs: 1_500_000, transitionId: 'spin' },
        ],
        texts: [
            { presetId: 'ttl_hook_hook', text: 'CHUẨN BỊ ĐẾM NHỊP!', startUs: 0, durationUs: 1_300_000 },
            { presetId: 'krk_hormozi', text: 'BÙNG NỔ TREND TIKTOK 2026', startUs: 1_450_000, durationUs: 2_500_000, karaoke: true },
        ],
    },
    {
        id: 'tpl_daily_vlog',
        name: 'Daily Aesthetic Vlog',
        category: 'vlog',
        categoryLabel: 'Vlog & Đời sống',
        aspectRatio: '9:16',
        bpm: 84,
        desc: 'Màu phim Fuji Eterna + Super 8mm + Nhạc Lo-Fi Chill + Date Stamp',
        lutId: 'lut_fuji_eterna',
        musicId: 'mus_lofi_midnight',
        previewGradient: 'linear-gradient(135deg, #065f46, #fcd34d)',
        slots: [
            { id: 's1', label: 'Toàn cảnh buổi sáng', durationUs: 2_000_000, vfxId: 'super8_grain' },
            { id: 's2', label: 'Pha cà phê / Chuẩn bị', durationUs: 2_000_000, transitionId: 'dissolve', vfxId: 'halation' },
            { id: 's3', label: 'Khoảnh khắc đường phố', durationUs: 2_000_000, transitionId: 'light_leak' },
            { id: 's4', label: 'Kết thúc nhẹ nhàng', durationUs: 2_200_000, transitionId: 'dissolve' },
        ],
        texts: [
            { presetId: 'ttl_vlog_stamp', text: 'SAIGON · A SLOW MORNING', startUs: 200_000, durationUs: 2_500_000 },
            { presetId: 'krk_liquid_glass', text: 'Một ngày bình yên bên ly cà phê sáng', startUs: 3_000_000, durationUs: 3_000_000, karaoke: true },
        ],
    },
    {
        id: 'tpl_hormozi_viral',
        name: 'Hormozi Talking Head Viral',
        category: 'talking_head',
        categoryLabel: 'Talking Head',
        aspectRatio: '9:16',
        bpm: 112,
        desc: 'Chuyên gia nói trước ống kính + Karaoke vàng nổi + Lower Third',
        lutId: 'lut_skin_glow',
        musicId: 'mus_tech_studio',
        previewGradient: 'linear-gradient(135deg, #78350f, #facc15)',
        slots: [
            { id: 's1', label: 'Video người nói chính (Talking Head)', durationUs: 6_000_000 },
        ],
        texts: [
            { presetId: 'krk_hormozi', text: '3 BÍ QUYẾT TĂNG TƯƠNG TÁC NGAY LẬP TỨC', startUs: 0, durationUs: 3_000_000, karaoke: true },
            { presetId: 'lt_glass_speaker', text: 'T-CapCut Creator Lab', startUs: 1_000_000, durationUs: 3_500_000 },
        ],
    },
    {
        id: 'tpl_product_showcase',
        name: 'Product Showcase 3-Step',
        category: 'commercial',
        categoryLabel: 'Bán hàng & Review',
        aspectRatio: '9:16',
        bpm: 122,
        desc: '3 góc cận sản phẩm + Whip Pan + Price Badge -50% + Nhạc Pop',
        lutId: 'lut_minimal_bright',
        musicId: 'mus_pop_flash',
        previewGradient: 'linear-gradient(135deg, #ea580c, #facc15)',
        slots: [
            { id: 's1', label: 'Tổng thể sản phẩm', durationUs: 1_800_000 },
            { id: 's2', label: 'Cận chất liệu / Chi tiết', durationUs: 1_800_000, transitionId: 'whip_right' },
            { id: 's3', label: 'Sử dụng thực tế', durationUs: 2_000_000, transitionId: 'zoom_in' },
        ],
        texts: [
            { presetId: 'soc_price_sale', text: 'GIẢM 50% · HÔM NAY', startUs: 200_000, durationUs: 2_200_000 },
            { presetId: 'soc_cta_link', text: 'ĐẶT NGAY TRONG GIỎ HÀNG ↓', startUs: 3_200_000, durationUs: 2_200_000 },
        ],
    },
    {
        id: 'tpl_before_after',
        name: 'Before / After Magic Wipe',
        category: 'commercial',
        categoryLabel: 'Bán hàng & Review',
        aspectRatio: '9:16',
        bpm: 120,
        desc: 'So sánh trước & sau biến hình với Iris Wipe + Nhãn BEFORE/AFTER',
        lutId: 'lut_seoul_pastel',
        musicId: 'mus_beat_cyber120',
        previewGradient: 'linear-gradient(135deg, #4f46e5, #22d3ee)',
        slots: [
            { id: 's1', label: 'Cảnh BEFORE (Gốc)', durationUs: 2_500_000 },
            { id: 's2', label: 'Cảnh AFTER (Thành phẩm)', durationUs: 3_000_000, transitionId: 'diagonal_slash', vfxId: 'dreamy' },
        ],
        texts: [
            { presetId: 'soc_before_label', text: 'TRƯỚC  →  SAU', startUs: 200_000, durationUs: 4_500_000 },
        ],
    },
    {
        id: 'tpl_travel_cinema',
        name: 'Travel Cinematic Montage',
        category: 'travel',
        categoryLabel: 'Du lịch & Kể chuyện',
        aspectRatio: '2.35:1',
        bpm: 72,
        desc: 'Khung điện ảnh 2.35:1 + LUT Kodak 2383 + Light Leak + Speed Hero',
        lutId: 'lut_kodak_2383',
        musicId: 'mus_cine_horizon',
        previewGradient: 'linear-gradient(135deg, #164e63, #f59e0b)',
        slots: [
            { id: 's1', label: 'Flycam / Toàn cảnh mở đầu', durationUs: 2_400_000, vfxId: 'anamorphic_flare' },
            { id: 's2', label: 'Chủ thể bước đi (Hero Ramp)', durationUs: 2_200_000, transitionId: 'light_leak', speedMode: 'curve', speedPreset: 'hero' },
            { id: 's3', label: 'Cảnh thiên nhiên / Biển núi', durationUs: 2_200_000, transitionId: 'dissolve' },
            { id: 's4', label: 'Hoàng hôn kết phim', durationUs: 2_500_000, transitionId: 'film_burn' },
        ],
        texts: [
            { presetId: 'ttl_cinematic_letter', text: 'ENDLESS HORIZONS', startUs: 300_000, durationUs: 2_600_000 },
            { presetId: 'lt_location_pin', text: 'VIỆT NAM · 2026', startUs: 3_500_000, durationUs: 2_500_000 },
        ],
    },
    {
        id: 'tpl_youtube_tech',
        name: 'YouTube Tech Review Kit',
        category: 'commercial',
        categoryLabel: 'Bán hàng & Review',
        aspectRatio: '16:9',
        bpm: 112,
        desc: 'Intro công nghệ + Chapter Divider + 5-Star Card + Nhạc Review sạch',
        lutId: 'lut_minimal_bright',
        musicId: 'mus_tech_review',
        previewGradient: 'linear-gradient(135deg, #0f172a, #38bdf8)',
        slots: [
            { id: 's1', label: 'B-Roll Mở hộp', durationUs: 2_200_000 },
            { id: 's2', label: 'Trải nghiệm thực tế', durationUs: 2_400_000, transitionId: 'wipe_left' },
            { id: 's3', label: 'So sánh hiệu năng', durationUs: 2_200_000, transitionId: 'whip_left' },
            { id: 's4', label: 'Tổng kết đánh giá', durationUs: 2_200_000, transitionId: 'dissolve' },
        ],
        texts: [
            { presetId: 'ttl_chapter_01', text: '01 / ĐÁNH GIÁ CHI TIẾT', startUs: 100_000, durationUs: 2_000_000 },
            { presetId: 'soc_rating_5star', text: '★★★★★ 4.9 / 5 ĐÁNG TIỀN', startUs: 5_000_000, durationUs: 3_000_000 },
        ],
    },
    {
        id: 'tpl_podcast_clip',
        name: 'Podcast Highlight 9:16',
        category: 'talking_head',
        categoryLabel: 'Talking Head',
        aspectRatio: '9:16',
        bpm: 92,
        desc: 'Khung 9:16 + Phụ đề Liquid Glass + Thẻ khách mời + Auto-Ducking',
        lutId: 'lut_teal_orange',
        musicId: 'mus_tech_studio',
        previewGradient: 'linear-gradient(135deg, #1e1b4b, #22d3ee)',
        slots: [
            { id: 's1', label: 'Đoạn hội thoại Podcast', durationUs: 6_000_000 },
        ],
        texts: [
            { presetId: 'lt_glass_speaker', text: 'Khách mời · Host Podcast', startUs: 200_000, durationUs: 3_000_000 },
            { presetId: 'krk_minimal_podcast', text: 'Chia sẻ góc nhìn thực tế nhất', startUs: 800_000, durationUs: 4_000_000, karaoke: true },
        ],
    },
    {
        id: 'tpl_food_slowmo',
        name: 'Food & Coffee Slow-Mo',
        category: 'vlog',
        categoryLabel: 'Vlog & Đời sống',
        aspectRatio: '9:16',
        bpm: 96,
        desc: 'Speed Curve Bullet làm chậm giọt cà phê + LUT Food Vibrant + Pro-Mist',
        lutId: 'lut_food_vibrant',
        musicId: 'mus_vlog_coffee',
        previewGradient: 'linear-gradient(135deg, #991b1b, #22c55e)',
        slots: [
            { id: 's1', label: 'Rót cà phê / Món ăn nóng', durationUs: 2_000_000, vfxId: 'dreamy', speedMode: 'curve', speedPreset: 'bullet' },
            { id: 's2', label: 'Cận cảnh thưởng thức 1', durationUs: 2_000_000, transitionId: 'water_ripple' },
            { id: 's3', label: 'Cận cảnh thưởng thức 2', durationUs: 2_000_000, transitionId: 'dissolve' },
        ],
        texts: [
            { presetId: 'lt_location_pin', text: 'QUÁN NGON SÀI GÒN', startUs: 300_000, durationUs: 2_800_000 },
        ],
    },
    {
        id: 'tpl_real_estate',
        name: 'Interior & Bất Động Sản',
        category: 'travel',
        categoryLabel: 'Du lịch & Kể chuyện',
        aspectRatio: '16:9',
        bpm: 104,
        desc: 'Chuyển cảnh Cross Dissolve sang trọng + LUT Golden Hour + Nhạc Acoustic',
        lutId: 'lut_golden_hour',
        musicId: 'mus_vlog_morning',
        previewGradient: 'linear-gradient(135deg, #78350f, #fbbf24)',
        slots: [
            { id: 's1', label: 'Phòng khách chính', durationUs: 2_200_000 },
            { id: 's2', label: 'Bếp & Nội thất', durationUs: 2_200_000, transitionId: 'dissolve' },
            { id: 's3', label: 'Ban công view đẹp', durationUs: 2_200_000, transitionId: 'iris_circle' },
        ],
        texts: [
            { presetId: 'lt_location_pin', text: 'PENTHOUSE VIEW SÔNG', startUs: 200_000, durationUs: 3_000_000 },
        ],
    },
    {
        id: 'tpl_flash_sale_1_1',
        name: 'Flash Sale Vuông 1:1',
        category: 'commercial',
        categoryLabel: 'Bán hàng & Review',
        aspectRatio: '1:1',
        bpm: 135,
        desc: 'Tỉ lệ 1:1 chạy Ads Facebook/IG + Glitch Cut + Bass Drop',
        lutId: 'lut_cinestill_800t',
        musicId: 'mus_beat_drift135',
        previewGradient: 'linear-gradient(135deg, #991b1b, #38bdf8)',
        slots: [
            { id: 's1', label: 'Cảnh 1 - Sản phẩm', durationUs: 1_500_000, vfxId: 'glitch' },
            { id: 's2', label: 'Cảnh 2 - Ưu đãi', durationUs: 1_500_000, transitionId: 'shake_cut' },
            { id: 's3', label: 'Cảnh 3 - Chốt đơn', durationUs: 1_800_000, transitionId: 'flash_white' },
        ],
        texts: [
            { presetId: 'soc_price_sale', text: 'FLASH SALE 50% NGAY', startUs: 200_000, durationUs: 4_000_000 },
        ],
    },
    {
        id: 'tpl_photo_memories',
        name: 'Slideshow Kỷ Niệm (Ken Burns)',
        category: 'travel',
        categoryLabel: 'Du lịch & Kể chuyện',
        aspectRatio: '16:9',
        bpm: 76,
        desc: 'Tự động tạo Keyframe Zoom Ken Burns + Film Burn + Piano sâu lắng',
        lutId: 'lut_dark_forest',
        musicId: 'mus_cine_piano',
        previewGradient: 'linear-gradient(135deg, #052e16, #a3e635)',
        slots: [
            { id: 's1', label: 'Ảnh / Clip kỷ niệm 1', durationUs: 2_500_000, kenBurnsZoom: true },
            { id: 's2', label: 'Ảnh / Clip kỷ niệm 2', durationUs: 2_500_000, kenBurnsZoom: true, transitionId: 'film_burn' },
            { id: 's3', label: 'Ảnh / Clip kỷ niệm 3', durationUs: 2_500_000, kenBurnsZoom: true, transitionId: 'dissolve' },
            { id: 's4', label: 'Ảnh / Clip kỷ niệm 4', durationUs: 2_500_000, kenBurnsZoom: true, transitionId: 'light_leak' },
        ],
        texts: [
            { presetId: 'krk_doc_serif', text: 'Những khoảnh khắc không thể nào quên', startUs: 500_000, durationUs: 4_500_000, karaoke: true },
        ],
    },
    {
        id: 'tpl_velocity_edit',
        name: 'CapCut Velocity Sync Edit (5 Slots)',
        category: 'beatsync',
        categoryLabel: 'Beat-Sync & Velocity',
        aspectRatio: '9:16',
        bpm: 135,
        desc: 'Trend giật nhịp Velocity Speed Curve + Radial RGB Flash + Whip Zoom',
        lutId: 'lut_tokyo_cyber',
        musicId: 'mus_beat_drift135',
        previewGradient: 'linear-gradient(135deg, #ec4899, #8b5cf6)',
        slots: [
            { id: 's1', label: 'Mở đầu slow-in', durationUs: 1_400_000, speedMode: 'curve', speedPreset: 'hero', vfxId: 'radial_zoom_fast' },
            { id: 's2', label: 'Drop #1 Velocity', durationUs: 900_000, transitionId: 'whip_zoom_blur', speedMode: 'curve', speedPreset: 'montage' },
            { id: 's3', label: 'Drop #2 Beat Split', durationUs: 900_000, transitionId: 'radial_rgb_flash', vfxId: 'beat_rgb_split' },
            { id: 's4', label: 'Drop #3 Flip 3D', durationUs: 900_000, transitionId: 'card_flip', speedMode: 'curve', speedPreset: 'bullet' },
            { id: 's5', label: 'Kết chậm ngầu', durationUs: 1_500_000, transitionId: 'flash_white', vfxId: 'subject_neon_glow' },
        ],
        texts: [
            { presetId: 'krk_neon_cyber', text: 'VELOCITY ON THE BEAT', startUs: 1_300_000, durationUs: 2_600_000, karaoke: true },
        ],
    },
    {
        id: 'tpl_capcut_intro_neon',
        name: 'CapCut Neon Glitch Intro (5s)',
        category: 'intro_outro',
        categoryLabel: 'Intro & Outro',
        aspectRatio: '16:9',
        bpm: 120,
        desc: 'Intro mở kênh YouTube / Streamer với Cyber Grid + Neon Glitch Title',
        lutId: 'lut_cinestill_800t',
        musicId: 'mus_beat_cyber120',
        previewGradient: 'linear-gradient(135deg, #0ea5e9, #a855f7)',
        slots: [
            { id: 's1', label: 'Clip highlight nền 1', durationUs: 2_200_000, vfxId: 'cyber_grid' },
            { id: 's2', label: 'Clip highlight nền 2', durationUs: 2_500_000, transitionId: 'glitch', vfxId: 'chromatic' },
        ],
        texts: [
            { presetId: 'ttl_glitch_intro', text: 'CHÀO MỪNG TỚI KÊNH CỦA TÔI', startUs: 200_000, durationUs: 3_600_000 },
            { presetId: 'lt_channel_handle', text: '@TCAPCUT.CREATOR', startUs: 1_200_000, durationUs: 3_000_000 },
        ],
    },
    {
        id: 'tpl_capcut_outro_cta',
        name: 'CapCut Ending Subscribe Outro',
        category: 'intro_outro',
        categoryLabel: 'Intro & Outro',
        aspectRatio: '16:9',
        bpm: 112,
        desc: 'End-screen chuyên nghiệp với Frosted Glass + CTA Đăng ký & Like',
        lutId: 'lut_minimal_bright',
        musicId: 'mus_tech_review',
        previewGradient: 'linear-gradient(135deg, #1e293b, #06b6d4)',
        slots: [
            { id: 's1', label: 'Cảnh hậu trường / Video kết thúc', durationUs: 5_000_000, vfxId: 'frosted_glass', kenBurnsZoom: true },
        ],
        texts: [
            { presetId: 'ttl_minimal_quote', text: 'CẢM ƠN BẠN ĐÃ XEM HẾT VIDEO', startUs: 200_000, durationUs: 4_500_000 },
            { presetId: 'soc_cta_link', text: 'LIKE · SHARE · SUBSCRIBE KÊNH NGAY ↑', startUs: 1_400_000, durationUs: 3_400_000 },
        ],
    },
    {
        id: 'tpl_photo_dump_polaroid',
        name: 'Photo Dump Polaroid 2026 (6 Ảnh)',
        category: 'slideshow',
        categoryLabel: 'Photo Dump & Lyrics',
        aspectRatio: '9:16',
        bpm: 104,
        desc: 'Khung ảnh Polaroid + Cuộn trang Page Peel + Nhạc Acoustic Morning',
        lutId: 'lut_seoul_pastel',
        musicId: 'mus_vlog_morning',
        previewGradient: 'linear-gradient(135deg, #f472b6, #fde047)',
        slots: [
            { id: 's1', label: 'Ảnh 1', durationUs: 1_150_000, vfxId: 'polaroid_frame', kenBurnsZoom: true },
            { id: 's2', label: 'Ảnh 2', durationUs: 1_150_000, transitionId: 'page_peel', vfxId: 'polaroid_frame' },
            { id: 's3', label: 'Ảnh 3', durationUs: 1_150_000, transitionId: 'card_flip', kenBurnsZoom: true },
            { id: 's4', label: 'Ảnh 4', durationUs: 1_150_000, transitionId: 'light_leak', vfxId: 'super8_grain' },
            { id: 's5', label: 'Ảnh 5', durationUs: 1_150_000, transitionId: 'mosaic_tiles' },
            { id: 's6', label: 'Ảnh 6 kết', durationUs: 1_400_000, transitionId: 'dissolve', kenBurnsZoom: true },
        ],
        texts: [
            { presetId: 'ttl_vlog_stamp', text: '2026 PHOTO DUMP RECAP ✨', startUs: 150_000, durationUs: 3_500_000 },
            { presetId: 'lt_music_credit', text: '♫ Morning Acoustic Pluck · 104 BPM', startUs: 3_800_000, durationUs: 3_000_000 },
        ],
    },
    {
        id: 'tpl_gaming_montage_rgb',
        name: 'Gaming Montage Valorant / PUBG',
        category: 'gaming',
        categoryLabel: 'Gaming & Anime',
        aspectRatio: '16:9',
        bpm: 128,
        desc: 'Highlight Clutch + Perlin Camera Shake + RGB Beat Split + Speed Cut',
        lutId: 'lut_tokyo_cyber',
        musicId: 'mus_beat_tiktok128',
        previewGradient: 'linear-gradient(135deg, #b91c1c, #0f172a)',
        slots: [
            { id: 's1', label: 'Setup pha giao tranh', durationUs: 1_800_000, speedMode: 'curve', speedPreset: 'hero' },
            { id: 's2', label: 'Highlight Kill 1', durationUs: 950_000, transitionId: 'shake_cut', vfxId: 'perlin_shake' },
            { id: 's3', label: 'Highlight Kill 2', durationUs: 950_000, transitionId: 'radial_rgb_flash', vfxId: 'beat_rgb_split' },
            { id: 's4', label: 'Clutch Finish', durationUs: 1_800_000, transitionId: 'cube_turn', vfxId: 'speed_lines' },
        ],
        texts: [
            { presetId: 'krk_comic_punch', text: 'UNSTOPPABLE ACE CLUTCH!', startUs: 1_700_000, durationUs: 2_500_000, karaoke: true },
        ],
    },
    {
        id: 'tpl_anime_amv_flash',
        name: 'Anime AMV & Speed Lines',
        category: 'gaming',
        categoryLabel: 'Gaming & Anime',
        aspectRatio: '9:16',
        bpm: 135,
        desc: 'Tia tốc độ Manga Speed Lines + Chớp Flash White + Whip Down đúng nhịp',
        lutId: 'lut_cinestill_800t',
        musicId: 'mus_beat_drift135',
        previewGradient: 'linear-gradient(135deg, #4338ca, #f43f5e)',
        slots: [
            { id: 's1', label: 'Cảnh anime 1', durationUs: 1_100_000, vfxId: 'speed_lines', speedMode: 'curve', speedPreset: 'flash_in' },
            { id: 's2', label: 'Cảnh biến hình 2', durationUs: 1_100_000, transitionId: 'flash_white', vfxId: 'beat_pulse', speedMode: 'curve', speedPreset: 'bullet' },
            { id: 's3', label: 'Cảnh tung chiêu 3', durationUs: 1_100_000, transitionId: 'whip_down', vfxId: 'chromatic', speedMode: 'curve', speedPreset: 'jump_cut' },
            { id: 's4', label: 'Kết khung ngầu', durationUs: 1_500_000, transitionId: 'zoom_out', vfxId: 'cine_halation_pro', speedMode: 'curve', speedPreset: 'hero' },
        ],
        texts: [
            { presetId: 'ttl_glitch_intro', text: 'LIMIT BREAK MODE', startUs: 200_000, durationUs: 2_200_000 },
        ],
    },
    {
        id: 'tpl_lyrics_music_video',
        name: 'Music Video & Aesthetic Lyrics',
        category: 'slideshow',
        categoryLabel: 'Photo Dump & Lyrics',
        aspectRatio: '9:16',
        bpm: 78,
        desc: 'Phụ đề hát Karaoke chữ mềm Liquid Glass + Rain Lens + Lo-Fi Rainy',
        lutId: 'lut_nordic_cold',
        musicId: 'mus_lofi_rainy',
        previewGradient: 'linear-gradient(135deg, #0f172a, #38bdf8)',
        slots: [
            { id: 's1', label: 'Cảnh mưa / Đêm chill 1', durationUs: 3_000_000, vfxId: 'rain_lens' },
            { id: 's2', label: 'Cảnh đèn phố 2', durationUs: 3_000_000, transitionId: 'luma_fade', vfxId: 'dreamy' },
        ],
        texts: [
            { presetId: 'krk_liquid_glass', text: 'Chiều mưa Sài Gòn nhớ một người thương', startUs: 300_000, durationUs: 5_200_000, karaoke: true },
            { presetId: 'lt_music_credit', text: 'Rainy Saigon Cafe · Lo-Fi Studio', startUs: 200_000, durationUs: 2_800_000 },
        ],
    },
    {
        id: 'tpl_podcast_clip_pro',
        name: 'Podcast & Debate Shorts Pro',
        category: 'talking_head',
        categoryLabel: 'Talking Head & Podcast',
        aspectRatio: '9:16',
        bpm: 92,
        desc: 'Phụ đề Hormozi Pop giữ chân người xem + Morph Dissolve cắt mượt jump cut',
        lutId: 'lut_apple_log',
        musicId: 'mus_tech_studio',
        previewGradient: 'linear-gradient(135deg, #312e81, #fbbf24)',
        slots: [
            { id: 's1', label: 'Câu mở Hook gây tò mò', durationUs: 2_500_000 },
            { id: 's2', label: 'Luận điểm chính (Auto Morph)', durationUs: 3_500_000, transitionId: 'morph_dissolve' },
        ],
        texts: [
            { presetId: 'ttl_hook_hook', text: 'SỰ THẬT ÍT AI DÁM NÓI!', startUs: 0, durationUs: 1_800_000 },
            { presetId: 'krk_hormozi', text: 'Đừng bao giờ bỏ qua bước quan trọng nhất này', startUs: 1_900_000, durationUs: 3_800_000, karaoke: true },
        ],
    },
    {
        id: 'tpl_fashion_lookbook',
        name: 'Fashion & Beauty Lookbook',
        category: 'vlog',
        categoryLabel: 'Vlog & Aesthetic',
        aspectRatio: '9:16',
        bpm: 90,
        desc: 'Làm mịn da Beauty + Cine Halation Pro + Màu phim dịu Seoul Pastel',
        lutId: 'lut_seoul_pastel',
        musicId: 'mus_lofi_sunset',
        previewGradient: 'linear-gradient(135deg, #fbcfe8, #818cf8)',
        slots: [
            { id: 's1', label: 'Toàn thân Outfit 1', durationUs: 2_000_000, vfxId: 'skin_beauty' },
            { id: 's2', label: 'Cận trang phục / Phụ kiện', durationUs: 1_800_000, transitionId: 'light_leak', vfxId: 'cine_halation_pro' },
            { id: 's3', label: 'Tạo dáng Outfit 2', durationUs: 2_200_000, transitionId: 'luma_fade', vfxId: 'skin_beauty' },
        ],
        texts: [
            { presetId: 'ttl_minimal_quote', text: 'AUTUMN LOOKBOOK · OOTD', startUs: 250_000, durationUs: 2_800_000 },
        ],
    },
    {
        id: 'tpl_food_review_tasty',
        name: 'Ẩm Thực & Review Quán Ngon',
        category: 'commercial',
        categoryLabel: 'Bán hàng & Review',
        aspectRatio: '9:16',
        bpm: 110,
        desc: 'Màu món ăn rực rỡ + Miniature Tilt Focus + Pin Địa điểm & Rating 5 Sao',
        lutId: 'lut_food_vibrant',
        musicId: 'mus_vlog_coastal',
        previewGradient: 'linear-gradient(135deg, #dc2626, #f59e0b)',
        slots: [
            { id: 's1', label: 'Biển hiệu & Không gian quán', durationUs: 1_800_000 },
            { id: 's2', label: 'Cận món ăn đặc trưng', durationUs: 1_800_000, transitionId: 'wipe_left', vfxId: 'miniature_tilt' },
            { id: 's3', label: 'Gắp / Cắt món hấp dẫn', durationUs: 2_000_000, transitionId: 'water_ripple' },
        ],
        texts: [
            { presetId: 'lt_location_pin', text: 'QUÁN BÍ MẬT · QUẬN 1', startUs: 150_000, durationUs: 2_500_000 },
            { presetId: 'soc_rating_5star', text: '★★★★★ NGON NHỨC NÁCH', startUs: 3_000_000, durationUs: 2_400_000 },
        ],
    },
    {
        id: 'tpl_real_estate_tour',
        name: 'Luxury Drone & Villa Tour',
        category: 'travel',
        categoryLabel: 'Du lịch & Cinematic',
        aspectRatio: '16:9',
        bpm: 100,
        desc: 'Nhạc giao hưởng Epic + LUT DJI D-Log M + Chuyển cảnh Cube Turn mượt mà',
        lutId: 'lut_dji_dlogm',
        musicId: 'mus_cine_epic',
        previewGradient: 'linear-gradient(135deg, #064e3b, #38bdf8)',
        slots: [
            { id: 's1', label: 'Flycam toàn khu', durationUs: 2_500_000, vfxId: 'god_rays' },
            { id: 's2', label: 'Cảnh kiến trúc chính', durationUs: 2_400_000, transitionId: 'cube_turn' },
            { id: 's3', label: 'Hồ bơi / Cảnh quan đêm', durationUs: 2_500_000, transitionId: 'luma_fade', vfxId: 'anamorphic_flare' },
        ],
        texts: [
            { presetId: 'ttl_cinematic_letter', text: 'SIGNATURE COLLECTION', startUs: 200_000, durationUs: 3_000_000 },
            { presetId: 'lt_camera_exif', text: '4K · 60FPS · D-LOG M', startUs: 3_800_000, durationUs: 2_500_000 },
        ],
    },
    {
        id: 'tpl_fitness_pump_135',
        name: 'Gym Transformation & Sports',
        category: 'beatsync',
        categoryLabel: 'Beat-Sync & Velocity',
        aspectRatio: '9:16',
        bpm: 135,
        desc: 'Phonk Beat 135 BPM + Impact Shake Cut + Trước/Sau lột xác ấn tượng',
        lutId: 'lut_leica_bw',
        musicId: 'mus_beat_drift135',
        previewGradient: 'linear-gradient(135deg, #18181b, #ef4444)',
        slots: [
            { id: 's1', label: 'Quá trình tập luyện', durationUs: 1_800_000, vfxId: 'cinema_flicker' },
            { id: 's2', label: 'Khoảnh khắc bứt phá', durationUs: 1_200_000, transitionId: 'shake_cut', speedMode: 'curve', speedPreset: 'jump_cut' },
            { id: 's3', label: 'Thành quả (After)', durationUs: 2_000_000, transitionId: 'radial_rgb_flash', vfxId: 'beat_pulse' },
        ],
        texts: [
            { presetId: 'soc_before_label', text: 'DAY 1  →  DAY 90', startUs: 200_000, durationUs: 2_400_000 },
            { presetId: 'krk_sweep_fill', text: 'KHÔNG BAO GIỜ BỎ CUỘC', startUs: 2_800_000, durationUs: 2_000_000, karaoke: true },
        ],
    },
    // =================== 28 NEW v5.0 MULTI-TRACK / SPLIT-SCREEN / COLLAGE / E-COMMERCE / QUOTES / BODY FX TEMPLATES ===================
    {
        id: 'tpl_split_top_bottom',
        name: 'Chia Đôi Trên / Dưới (Reaction 2 Video)',
        category: 'splitscreen',
        categoryLabel: 'Chia Màn Hình',
        aspectRatio: '9:16',
        bpm: 120,
        desc: 'Video chính ở nửa trên + video reaction/minh họa ở nửa dưới chạy song song',
        lutId: 'lut_minimal_bright',
        musicId: 'mus_vlog_morning',
        previewGradient: 'linear-gradient(180deg, #0ea5e9 50%, #ec4899 50%)',
        canvasBackground: { mode: 'color', color: '#0b101b' },
        slots: [
            { id: 's1', label: 'Cảnh nửa trên (Main)', durationUs: 5_500_000, trackRole: 'main', transformOverride: { x: 0, y: -0.5, scaleX: 1.0, scaleY: 0.48, fillMode: 'cover' } },
            { id: 's2', label: 'Cảnh nửa dưới (Overlay)', durationUs: 5_500_000, trackRole: 'overlay', startUs: 0, transformOverride: { x: 0, y: 0.5, scaleX: 1.0, scaleY: 0.48, fillMode: 'cover' }, animation: { in: 'slide_up', inDurationUs: 400_000 } },
        ],
        texts: [
            { presetId: 'wa_candy_pop', text: 'BẠN CHỌN BÊN NÀO?', startUs: 250_000, durationUs: 3_000_000 },
        ],
        stickers: [
            { presetId: 'ann_vs_badge', startUs: 400_000, durationUs: 4_800_000, x: 0, y: 0, scale: 0.85 },
        ],
        sfxEvents: [{ sfxId: 'sfx_bubble_pop', startUs: 400_000, volume: 0.8 }],
    },
    {
        id: 'tpl_split_vs_battle',
        name: 'So Sánh VS Kèo Cân Não (Trái / Phải)',
        category: 'splitscreen',
        categoryLabel: 'Chia Màn Hình',
        aspectRatio: '16:9',
        bpm: 128,
        desc: 'Hai video chia đôi màn hình ngang + chữ 3D vàng + SFX Va Chạm kịch tính',
        lutId: 'lut_blockbuster_gold',
        musicId: 'mus_trap_hype',
        previewGradient: 'linear-gradient(90deg, #ef4444 48%, #3b82f6 52%)',
        canvasBackground: { mode: 'gradient', gradient: ['#0f172a', '#1e1b4b'] },
        slots: [
            { id: 's1', label: 'Bên Trái (A)', durationUs: 5_000_000, trackRole: 'main', transformOverride: { x: -0.5, y: 0, scaleX: 0.48, scaleY: 0.96, fillMode: 'cover' }, maskOverride: { shape: 'rectangle', centerX: 0.5, centerY: 0.5, width: 0.92, height: 0.96 } },
            { id: 's2', label: 'Bên Phải (B)', durationUs: 5_000_000, trackRole: 'overlay', startUs: 0, transformOverride: { x: 0.5, y: 0, scaleX: 0.48, scaleY: 0.96, fillMode: 'cover' }, maskOverride: { shape: 'rectangle', centerX: 0.5, centerY: 0.5, width: 0.92, height: 0.96 }, animation: { in: 'slide_right', inDurationUs: 350_000 } },
        ],
        texts: [
            { presetId: 'wa_gold_3d', text: 'TEAM A   VS   TEAM B', startUs: 300_000, durationUs: 4_000_000 },
        ],
        stickers: [
            { presetId: 'ann_vs_badge', startUs: 200_000, durationUs: 4_500_000, x: 0, y: 0.05, scale: 1 },
        ],
        sfxEvents: [{ sfxId: 'sfx_punch_hit', startUs: 200_000, volume: 0.9 }],
    },
    {
        id: 'tpl_split_three_strip',
        name: 'Collage 3 Khung Dọc Tạp Chí (3 Strips)',
        category: 'splitscreen',
        categoryLabel: 'Chia Màn Hình',
        aspectRatio: '9:16',
        bpm: 112,
        desc: '3 cảnh xếp dọc song song chuẩn tạp chí thời trang + nền mờ Gaussian Blur',
        lutId: 'lut_creamy_peach',
        musicId: 'mus_pop_fashion',
        previewGradient: 'linear-gradient(90deg, #f472b6 33%, #fb7185 66%, #c084fc 100%)',
        canvasBackground: { mode: 'blur', blurAmount: 0.85 },
        slots: [
            { id: 's1', label: 'Khung 1 (Trên)', durationUs: 4_800_000, trackRole: 'main', transformOverride: { x: 0, y: -0.62, scaleX: 0.92, scaleY: 0.28, fillMode: 'cover' } },
            { id: 's2', label: 'Khung 2 (Giữa)', durationUs: 4_800_000, trackRole: 'overlay', startUs: 0, transformOverride: { x: 0, y: 0, scaleX: 0.92, scaleY: 0.3, fillMode: 'cover' }, animation: { in: 'zoom_in', inDurationUs: 400_000 } },
            { id: 's3', label: 'Khung 3 (Dưới)', durationUs: 4_800_000, trackRole: 'overlay', startUs: 0, transformOverride: { x: 0, y: 0.62, scaleX: 0.92, scaleY: 0.28, fillMode: 'cover' }, animation: { in: 'slide_up', inDurationUs: 500_000 } },
        ],
        texts: [
            { presetId: 'ttl_aesthetic_script', text: 'OOTD Lookbook', startUs: 200_000, durationUs: 4_200_000 },
        ],
        stickers: [
            { presetId: 'lt_star_burst', startUs: 400_000, durationUs: 3_500_000, x: 0.34, y: -0.38, scale: 0.7 },
        ],
    },
    {
        id: 'tpl_pip_podcast_circle',
        name: 'PiP Tròn Phản Biện (Circle Facecam)',
        category: 'collage',
        categoryLabel: 'PiP & Ghép Khung',
        aspectRatio: '9:16',
        bpm: 100,
        desc: 'Video chủ đề toàn màn hình + khung mặt người nói hình tròn góc dưới phải',
        lutId: 'lut_skin_glow',
        musicId: 'mus_lofi_chillhop',
        previewGradient: 'linear-gradient(135deg, #1e293b, #0284c7)',
        slots: [
            { id: 's1', label: 'Video nội dung chính', durationUs: 6_000_000, trackRole: 'main' },
            { id: 's2', label: 'Khung mặt Facecam PiP', durationUs: 6_000_000, trackRole: 'overlay', startUs: 0, transformOverride: { x: 0.48, y: 0.48, scaleX: 0.36, scaleY: 0.36, fillMode: 'cover' }, maskOverride: { shape: 'circle', centerX: 0.5, centerY: 0.5, width: 0.56, height: 0.9, feather: 0.03 }, animation: { in: 'bounce_in', inDurationUs: 350_000 } },
        ],
        texts: [
            { presetId: 'bb_comment_reply', text: 'Góc nhìn thật sự về chuyện này...', startUs: 300_000, durationUs: 4_800_000 },
        ],
        stickers: [
            { presetId: 'frm_podcast_wave', startUs: 200_000, durationUs: 5_000_000, x: -0.2, y: 0.28, scale: 0.8 },
        ],
    },
    {
        id: 'tpl_collage_4grid_album',
        name: 'Khung Ảnh 4 Ô Polaroid (4-Grid Album)',
        category: 'collage',
        categoryLabel: 'PiP & Ghép Khung',
        aspectRatio: '1:1',
        bpm: 108,
        desc: '4 kỷ niệm xuất hiện lần lượt vào 4 góc vuông gọn gàng trên nền mờ',
        lutId: 'lut_polaroid_600',
        musicId: 'mus_vlog_coffee',
        previewGradient: 'linear-gradient(135deg, #f59e0b, #ec4899)',
        canvasBackground: { mode: 'blur', blurAmount: 0.9 },
        slots: [
            { id: 's1', label: 'Ô 1 (Trên Trái)', durationUs: 5_000_000, trackRole: 'main', transformOverride: { x: -0.46, y: -0.46, scaleX: 0.44, scaleY: 0.44, fillMode: 'cover' }, maskOverride: { shape: 'rectangle', centerX: 0.5, centerY: 0.5, width: 0.56, height: 0.94 } },
            { id: 's2', label: 'Ô 2 (Trên Phải)', durationUs: 4_500_000, trackRole: 'overlay', startUs: 500_000, transformOverride: { x: 0.46, y: -0.46, scaleX: 0.44, scaleY: 0.44, fillMode: 'cover' }, maskOverride: { shape: 'rectangle', centerX: 0.5, centerY: 0.5, width: 0.56, height: 0.94 }, animation: { in: 'bounce_in', inDurationUs: 300_000 } },
            { id: 's3', label: 'Ô 3 (Dưới Trái)', durationUs: 4_000_000, trackRole: 'overlay', startUs: 1_000_000, transformOverride: { x: -0.46, y: 0.46, scaleX: 0.44, scaleY: 0.44, fillMode: 'cover' }, maskOverride: { shape: 'rectangle', centerX: 0.5, centerY: 0.5, width: 0.56, height: 0.94 }, animation: { in: 'bounce_in', inDurationUs: 300_000 } },
            { id: 's4', label: 'Ô 4 (Dưới Phải)', durationUs: 3_500_000, trackRole: 'overlay', startUs: 1_500_000, transformOverride: { x: 0.46, y: 0.46, scaleX: 0.44, scaleY: 0.44, fillMode: 'cover' }, maskOverride: { shape: 'rectangle', centerX: 0.5, centerY: 0.5, width: 0.56, height: 0.94 }, animation: { in: 'bounce_in', inDurationUs: 300_000 } },
        ],
        texts: [
            { presetId: 'wa_pastel_cream', text: 'WEEKEND PHOTO DUMP', startUs: 200_000, durationUs: 4_500_000 },
        ],
        sfxEvents: [
            { sfxId: 'sfx_camera_shutter', startUs: 500_000, volume: 0.8 },
            { sfxId: 'sfx_camera_shutter', startUs: 1_000_000, volume: 0.8 },
            { sfxId: 'sfx_camera_shutter', startUs: 1_500_000, volume: 0.8 },
        ],
    },
    {
        id: 'tpl_pip_macbook_demo',
        name: 'PiP Quay Màn Hình & Facecam (Tutorial)',
        category: 'collage',
        categoryLabel: 'PiP & Ghép Khung',
        aspectRatio: '16:9',
        bpm: 114,
        desc: 'Nền quay màn hình phần mềm + người hướng dẫn góc trái dưới + phím tắt nổi bật',
        lutId: 'lut_minimal_bright',
        musicId: 'mus_tech_studio',
        previewGradient: 'linear-gradient(135deg, #0f172a, #22d3ee)',
        canvasBackground: { mode: 'gradient', gradient: ['#0b1120', '#162447'] },
        slots: [
            { id: 's1', label: 'Video quay màn hình', durationUs: 6_500_000, trackRole: 'main', transformOverride: { scaleX: 0.92, scaleY: 0.92 }, maskOverride: { shape: 'rectangle', centerX: 0.5, centerY: 0.5, width: 0.98, height: 0.96, roundness: 0.04 } },
            { id: 's2', label: 'Facecam góc trái', durationUs: 6_500_000, trackRole: 'overlay', startUs: 0, transformOverride: { x: -0.34, y: 0.28, scaleX: 0.25, scaleY: 0.25, fillMode: 'cover' }, maskOverride: { shape: 'circle', centerX: 0.5, centerY: 0.5, width: 0.9, height: 0.9, feather: 0.02 } },
        ],
        texts: [
            { presetId: 'lt_chapter_step', text: 'BƯỚC 1: KÉO THẢ VIDEO VÀO TIMELINE', startUs: 400_000, durationUs: 5_000_000 },
        ],
        stickers: [
            { presetId: 'frm_macos_window', startUs: 100_000, durationUs: 6_000_000, x: 0, y: -0.42, scale: 0.9 },
            { presetId: 'ann_cursor_gold', startUs: 1_500_000, durationUs: 3_000_000, x: 0.12, y: 0.08, scale: 0.85 },
        ],
        sfxEvents: [{ sfxId: 'sfx_mouse_double', startUs: 1_500_000, volume: 0.8 }],
    },
    {
        id: 'tpl_shop_live_deal',
        name: 'TikTok Shop Flash Deal (Chốt Đơn 9:16)',
        category: 'ecommerce',
        categoryLabel: 'TikTok Shop',
        aspectRatio: '9:16',
        bpm: 128,
        desc: 'Mẫu livestream / gắn giỏ hàng với tem Freeship, Giỏ Hàng, Giá Sốc & Ping Ding',
        lutId: 'lut_crisp_ecommerce',
        musicId: 'mus_pop_flash',
        previewGradient: 'linear-gradient(135deg, #f97316, #ef4444)',
        slots: [
            { id: 's1', label: 'Sản phẩm trên tay (Hook)', durationUs: 2_000_000, vfxId: 'beat_pulse' },
            { id: 's2', label: 'Zoom chi tiết chất liệu', durationUs: 2_200_000, transitionId: 'cross_zoom_flare', kenBurnsZoom: true },
            { id: 's3', label: 'Feedback & Đóng gói', durationUs: 2_200_000, transitionId: 'whip_left' },
        ],
        texts: [
            { presetId: 'soc_shopee_cart', text: 'BẤM GIỎ HÀNG GÓC TRÁI ↓', startUs: 200_000, durationUs: 3_200_000 },
            { presetId: 'soc_freeship_pill', text: 'GIẢM 40% + FREESHIP', startUs: 3_500_000, durationUs: 2_600_000 },
        ],
        stickers: [
            { presetId: 'stk_shopee_bag', startUs: 200_000, durationUs: 5_800_000, x: -0.28, y: 0.34, scale: 0.85 },
            { presetId: 'stk_bestseller', startUs: 300_000, durationUs: 3_500_000, x: 0.28, y: -0.35, scale: 0.85 },
        ],
        sfxEvents: [
            { sfxId: 'sfx_cash_ding', startUs: 300_000, volume: 0.9 },
            { sfxId: 'sfx_bling_chime', startUs: 3_500_000, volume: 0.8 },
        ],
    },
    {
        id: 'tpl_shop_unboxing_4k',
        name: 'Unboxing Đập Hộp Công Nghệ ASMR',
        category: 'ecommerce',
        categoryLabel: 'TikTok Shop',
        aspectRatio: '9:16',
        bpm: 110,
        desc: 'Cắt cảnh đập hộp dứt khoát + nhãn 5 Sao + âm thanh giòn tai',
        lutId: 'lut_apple_log',
        musicId: 'mus_tech_review',
        previewGradient: 'linear-gradient(135deg, #1e293b, #38bdf8)',
        slots: [
            { id: 's1', label: 'Mở seal hộp', durationUs: 1_800_000 },
            { id: 's2', label: 'Lấy sản phẩm ra', durationUs: 2_000_000, transitionId: 'shutter_freeze' },
            { id: 's3', label: 'Test tính năng chính', durationUs: 2_200_000, transitionId: 'pull_in_blur' },
        ],
        texts: [
            { presetId: 'bb_glass_tag', text: 'ĐÁNG TIỀN NHẤT 2026', startUs: 200_000, durationUs: 2_400_000 },
            { presetId: 'soc_rating_5star', text: '5.0 ★★★★★  REVIEW THẬT', startUs: 3_200_000, durationUs: 2_500_000 },
        ],
        stickers: [
            { presetId: 'stk_authentic', startUs: 200_000, durationUs: 4_000_000, x: 0.28, y: -0.36, scale: 0.8 },
        ],
        sfxEvents: [{ sfxId: 'sfx_camera_shutter', startUs: 1_800_000, volume: 0.85 }],
    },
    {
        id: 'tpl_shop_cosmetic_glow',
        name: 'Mỹ Phẩm Skincare Glow & Lấp Lánh',
        category: 'ecommerce',
        categoryLabel: 'TikTok Shop',
        aspectRatio: '9:16',
        bpm: 118,
        desc: 'Tông trắng kem sang trọng + hiệu ứng Kira-Kira Sparkle bắt sáng sản phẩm',
        lutId: 'lut_creamy_peach',
        musicId: 'mus_pop_summer',
        previewGradient: 'linear-gradient(135deg, #fbcfe8, #fda4af)',
        slots: [
            { id: 's1', label: 'Texture kem / serum cận cảnh', durationUs: 2_400_000, vfxId: 'kira_sparkle', kenBurnsZoom: true },
            { id: 's2', label: 'Thoa lên da / Kết quả', durationUs: 2_800_000, transitionId: 'liquid_morph', vfxId: 'skin_beauty' },
        ],
        texts: [
            { presetId: 'ttl_aesthetic_script', text: 'Glass Skin Routine', startUs: 250_000, durationUs: 2_600_000 },
            { presetId: 'soc_freeship_pill', text: 'MUA 1 TẶNG 1 HÔM NAY', startUs: 3_000_000, durationUs: 2_000_000 },
        ],
        stickers: [
            { presetId: 'ptc_bokeh', startUs: 0, durationUs: 5_200_000, x: 0, y: 0, scale: 1 },
        ],
        sfxEvents: [{ sfxId: 'sfx_sparkle_magic', startUs: 400_000, volume: 0.8 }],
    },
    {
        id: 'tpl_shop_fashion_hauls',
        name: 'Fashion Haul Thử Đồ Thay Áo Nhanh',
        category: 'ecommerce',
        categoryLabel: 'TikTok Shop',
        aspectRatio: '9:16',
        bpm: 124,
        desc: 'Nhảy thay outfit theo nhịp vỗ tay + viền mờ aesthetic & nhãn giá ưu đãi',
        lutId: 'lut_seoul_pastel',
        musicId: 'mus_pop_fashion',
        previewGradient: 'linear-gradient(135deg, #a855f7, #f43f5e)',
        slots: [
            { id: 's1', label: 'Outfit 1 (Trước khi biến hình)', durationUs: 1_600_000 },
            { id: 's2', label: 'Outfit 2 (Sau cái búng tay)', durationUs: 1_800_000, transitionId: 'whip_up', vfxId: 'beat_pulse' },
            { id: 's3', label: 'Outfit 3 (Chốt style)', durationUs: 2_000_000, transitionId: 'split_slide' },
        ],
        texts: [
            { presetId: 'wa_pastel_cream', text: '3 OUTFIT ĐI CHƠI CUỐI TUẦN', startUs: 150_000, durationUs: 2_000_000 },
            { presetId: 'soc_price_sale', text: 'CHỈ TỪ 199K', startUs: 3_400_000, durationUs: 1_800_000 },
        ],
        sfxEvents: [{ sfxId: 'sfx_whip_swish', startUs: 1_600_000, volume: 0.9 }],
    },
    {
        id: 'tpl_quote_midnight_lofi',
        name: 'Chữ Chữa Lành Đêm Khuya (Midnight Quote)',
        category: 'quotes',
        categoryLabel: 'Quotes & Chữ',
        aspectRatio: '9:16',
        bpm: 78,
        desc: 'Nền cảnh tối tĩnh + chữ trắng tối giản + tuyết nhẹ tạo cảm giác sâu lắng',
        lutId: 'lut_lavender_haze',
        musicId: 'mus_lofi_midnight',
        previewGradient: 'linear-gradient(135deg, #1e1b4b, #4c1d95)',
        canvasBackground: { mode: 'blur', blurAmount: 0.7 },
        adjustmentGrade: { contrast: 0.1, shadows: -0.1, vignette: 0.35 },
        slots: [
            { id: 's1', label: 'Cảnh đêm / Đèn đường', durationUs: 3_500_000, kenBurnsZoom: true },
            { id: 's2', label: 'Cảnh mưa / Cà phê tối', durationUs: 3_500_000, transitionId: 'luma_melt', vfxId: 'fog_mist' },
        ],
        texts: [
            { presetId: 'ttl_minimal_quote', text: '"Chậm lại một nhịp để nghe lòng mình..."', startUs: 300_000, durationUs: 3_200_000 },
            { presetId: 'bb_diary_paper', text: 'Ngày bình yên rồi sẽ tới.', startUs: 3_800_000, durationUs: 3_000_000 },
        ],
        stickers: [
            { presetId: 'ptc_snow', startUs: 0, durationUs: 7_000_000, x: 0, y: 0, scale: 1 },
        ],
    },
    {
        id: 'tpl_quote_stoic_gold',
        name: 'Triết Lý Thành Công Chữ Vàng 3D',
        category: 'quotes',
        categoryLabel: 'Quotes & Chữ',
        aspectRatio: '9:16',
        bpm: 95,
        desc: 'Tone tối sang trọng + chữ Vàng Kim Loại 3D + âm Bass Drop uy quyền',
        lutId: 'lut_street_noir',
        musicId: 'mus_cine_horizon',
        previewGradient: 'linear-gradient(135deg, #09090b, #ca8a04)',
        adjustmentGrade: { saturation: -0.35, contrast: 0.25, vignette: 0.45 },
        slots: [
            { id: 's1', label: 'Nhân vật / Thành phố đêm', durationUs: 3_000_000, vfxId: 'cinema_flicker' },
            { id: 's2', label: 'Khoảnh khắc quyết định', durationUs: 3_000_000, transitionId: 'dip_black', kenBurnsZoom: true },
        ],
        texts: [
            { presetId: 'wa_gold_3d', text: 'KỶ LUẬT TẠO SỨC MẠNH', startUs: 300_000, durationUs: 2_800_000 },
            { presetId: 'krk_capcut_yellow_v2', text: 'Không bỏ cuộc khi chưa thấy kết quả', startUs: 3_300_000, durationUs: 2_500_000, karaoke: true },
        ],
        sfxEvents: [{ sfxId: 'sfx_sub_boom', startUs: 3_000_000, volume: 0.9 }],
    },
    {
        id: 'tpl_quote_rainbow_curve',
        name: 'Chữ Cầu Vồng Uốn Cong (Good Vibes)',
        category: 'quotes',
        categoryLabel: 'Quotes & Chữ',
        aspectRatio: '1:1',
        bpm: 116,
        desc: 'Chữ nghệ thuật uốn cong năng lượng tích cực + Sticker lottie trái tim',
        lutId: 'lut_matcha_soft',
        musicId: 'mus_lofi_sunset',
        previewGradient: 'linear-gradient(135deg, #34d399, #fbbf24)',
        canvasBackground: { mode: 'gradient', gradient: ['#fef3c7', '#d1fae5'] },
        slots: [
            { id: 's1', label: 'Bầu trời / Thiên nhiên', durationUs: 5_000_000, transformOverride: { scaleX: 0.92, scaleY: 0.92 }, maskOverride: { shape: 'rectangle', centerX: 0.5, centerY: 0.5, width: 0.96, height: 0.96, roundness: 0.08 } },
        ],
        texts: [
            { presetId: 'wa_rainbow_arc', text: 'HÔM NAY THẬT TUYỆT!', startUs: 300_000, durationUs: 4_200_000 },
        ],
        stickers: [
            { presetId: 'lt_pink_heart_pop', startUs: 600_000, durationUs: 3_500_000, x: 0.3, y: 0.25, scale: 0.8 },
        ],
    },
    {
        id: 'tpl_beatsync_phonk_nightclub',
        name: 'Nightclub Phonk Đèn Chớp & Bass Quake',
        category: 'beatsync',
        categoryLabel: 'Beat-Sync & Velocity',
        aspectRatio: '9:16',
        bpm: 135,
        desc: 'Tối đa năng lượng: Nightclub Strobe + Bass Quake + Invert Beat cắt phách nhanh',
        lutId: 'lut_blade_runner',
        musicId: 'mus_phonk_sigma',
        previewGradient: 'linear-gradient(135deg, #312e81, #e11d48)',
        slots: [
            { id: 's1', label: 'Build up', durationUs: 1_500_000, vfxId: 'laser_sweep', speedMode: 'curve', speedPreset: 'flash_out' },
            { id: 's2', label: 'Drop 1 (Chớp Đỏ Xanh)', durationUs: 900_000, transitionId: 'radial_rgb_flash', vfxId: 'rgb_strobe', speedMode: 'curve', speedPreset: 'jump_cut' },
            { id: 's3', label: 'Drop 2 (Rung Bass)', durationUs: 900_000, transitionId: 'glitch_tear_v2', vfxId: 'bass_quake', speedMode: 'curve', speedPreset: 'bullet' },
            { id: 's4', label: 'Drop 3 (Đảo màu Beat)', durationUs: 1_200_000, transitionId: 'rgb_slice_lr', vfxId: 'invert_beat', speedMode: 'curve', speedPreset: 'montage' },
        ],
        texts: [
            { presetId: 'wa_violet_glitch', text: 'NIGHT DRIVE 135 BPM', startUs: 150_000, durationUs: 1_400_000 },
        ],
        sfxEvents: [{ sfxId: 'sfx_bass_drop', startUs: 1_500_000, volume: 1.0 }],
    },
    {
        id: 'tpl_body_clone_dance',
        name: 'Vũ Điệu Phân Thân Body FX (TikTok Dance)',
        category: 'beatsync',
        categoryLabel: 'Beat-Sync & Velocity',
        aspectRatio: '9:16',
        bpm: 124,
        desc: 'Sử dụng AI Body Effects: Viền Neon Tách Nền & Bóng Phân Thân theo nhạc EDM',
        lutId: 'lut_tokyo_cyber',
        musicId: 'mus_edm_festival',
        previewGradient: 'linear-gradient(135deg, #06b6d4, #a855f7)',
        slots: [
            { id: 's1', label: 'Nhảy phần 1 (Viền Neon)', durationUs: 2_000_000, vfxId: 'body_neon_outline' },
            { id: 's2', label: 'Nhảy phần 2 (Phân thân 3 bóng)', durationUs: 2_000_000, transitionId: 'cross_zoom_flare', vfxId: 'body_clone_trail' },
            { id: 's3', label: 'Kết điệu (Chớp Hào Quang)', durationUs: 1_800_000, transitionId: 'flash_white', vfxId: 'body_fire_aura' },
        ],
        texts: [
            { presetId: 'wa_neon_aqua', text: 'BODY AI DANCE', startUs: 200_000, durationUs: 2_200_000 },
        ],
        stickers: [
            { presetId: 'lt_lime_pulse', startUs: 2_000_000, durationUs: 3_500_000, x: -0.3, y: 0.34, scale: 0.75 },
        ],
    },
    {
        id: 'tpl_vlog_blur_frame_43',
        name: 'Vlog Nền Mờ Nghệ Thuật (Tỉ lệ Điện Ảnh)',
        category: 'vlog',
        categoryLabel: 'Vlog & Aesthetic',
        aspectRatio: '9:16',
        bpm: 92,
        desc: 'Khung video 4:3 đặt giữa nền kính mờ Blur Canvas rất được ưa chuộng trên Reels',
        lutId: 'lut_kodak_2383',
        musicId: 'mus_asian_zen',
        previewGradient: 'linear-gradient(135deg, #475569, #94a3b8)',
        canvasBackground: { mode: 'blur', blurAmount: 0.92 },
        slots: [
            { id: 's1', label: 'Cảnh sáng nhẹ nhàng', durationUs: 2_500_000, transformOverride: { scaleX: 0.88, scaleY: 0.62, fillMode: 'cover' }, maskOverride: { shape: 'rectangle', centerX: 0.5, centerY: 0.5, width: 0.96, height: 0.94, roundness: 0.05 } },
            { id: 's2', label: 'Cảnh chiều vàng nắng', durationUs: 2_500_000, transitionId: 'dissolve', transformOverride: { scaleX: 0.88, scaleY: 0.62, fillMode: 'cover' }, maskOverride: { shape: 'rectangle', centerX: 0.5, centerY: 0.5, width: 0.96, height: 0.94, roundness: 0.05 } },
        ],
        texts: [
            { presetId: 'ttl_vlog_stamp', text: 'SÀI GÒN · BUỔI SÁNG', startUs: 250_000, durationUs: 4_200_000 },
        ],
        stickers: [
            { presetId: 'frm_polaroid_white', startUs: 200_000, durationUs: 4_500_000, x: 0, y: 0.36, scale: 0.85 },
        ],
    },
    {
        id: 'tpl_vlog_90s_camcorder',
        name: 'Máy Quay Băng VHS 1998 Hoài Cổ',
        category: 'vlog',
        categoryLabel: 'Vlog & Aesthetic',
        aspectRatio: '4:3',
        bpm: 88,
        desc: 'Hiệu ứng VHS + Khung Play Tape + Màu Hongkong thập niên 90 đầy hoài niệm',
        lutId: 'lut_hongkong_90s',
        musicId: 'mus_lofi_rainy',
        previewGradient: 'linear-gradient(135deg, #065f46, #b45309)',
        slots: [
            { id: 's1', label: 'Bật băng VHS', durationUs: 2_800_000, vfxId: 'vhs' },
            { id: 's2', label: 'Chuyển cảnh Tua Băng', durationUs: 2_800_000, transitionId: 'film_roll_up', vfxId: 'super8_grain' },
        ],
        texts: [
            { presetId: 'lt_camera_exif', text: 'REC · OCT 24 1998 · SP', startUs: 100_000, durationUs: 5_200_000 },
        ],
        stickers: [
            { presetId: 'frm_vhs_osd', startUs: 0, durationUs: 5_600_000, x: -0.26, y: -0.38, scale: 0.9 },
        ],
        sfxEvents: [{ sfxId: 'sfx_film_projector', startUs: 200_000, volume: 0.6 }],
    },
    {
        id: 'tpl_vlog_kawaii_pastel',
        name: 'Nhật Ký Dễ Thương Pastel & Bong Bóng',
        category: 'vlog',
        categoryLabel: 'Vlog & Aesthetic',
        aspectRatio: '9:16',
        bpm: 112,
        desc: 'Màu Matcha Soft tươi sáng + khung chat iMessage + sticker trái tim lấp lánh',
        lutId: 'lut_matcha_soft',
        musicId: 'mus_vlog_morning',
        previewGradient: 'linear-gradient(135deg, #86efac, #fbcfe8)',
        slots: [
            { id: 's1', label: 'Khoảnh khắc đáng yêu 1', durationUs: 2_200_000 },
            { id: 's2', label: 'Khoảnh khắc đáng yêu 2', durationUs: 2_200_000, transitionId: 'heart_reveal' },
        ],
        texts: [
            { presetId: 'bb_imessage', text: 'Đi đâu chơi hôm nay nè? ✨', startUs: 250_000, durationUs: 2_000_000 },
            { presetId: 'bb_chat_white', text: 'Đi uống trà sữa thôi!!', startUs: 2_400_000, durationUs: 1_900_000 },
        ],
        stickers: [
            { presetId: 'ptc_hearts', startUs: 0, durationUs: 4_400_000, x: 0, y: 0, scale: 1 },
        ],
        sfxEvents: [
            { sfxId: 'sfx_message_send', startUs: 250_000, volume: 0.85 },
            { sfxId: 'sfx_iphone_ding', startUs: 2_400_000, volume: 0.85 },
        ],
    },
    {
        id: 'tpl_talking_news_breaking',
        name: 'Bản Tin Thời Sự Nóng 24H (Breaking News)',
        category: 'talking_head',
        categoryLabel: 'Talking Head & Podcast',
        aspectRatio: '9:16',
        bpm: 120,
        desc: 'Banner Tin Nóng Đỏ Chói + Chữ Highlight Hormozi + Chuông thông báo tin mới',
        lutId: 'lut_minimal_bright',
        musicId: 'mus_suspense_dark',
        previewGradient: 'linear-gradient(135deg, #991b1b, #1e293b)',
        slots: [
            { id: 's1', label: 'Người dẫn đọc tin nóng', durationUs: 5_000_000 },
        ],
        texts: [
            { presetId: 'ttl_breaking_red', text: 'TIN NÓNG VỪA XẢY RA!', startUs: 100_000, durationUs: 2_500_000 },
            { presetId: 'krk_capcut_yellow_v2', text: '3 ĐIỂM MỚI BẠN CẦN BIẾT NGAY', startUs: 2_700_000, durationUs: 2_200_000, karaoke: true },
        ],
        stickers: [
            { presetId: 'frm_breaking_ticker', startUs: 0, durationUs: 5_000_000, x: -0.22, y: -0.38, scale: 0.9 },
        ],
        sfxEvents: [{ sfxId: 'sfx_alarm_siren', startUs: 100_000, volume: 0.5 }],
    },
    {
        id: 'tpl_talking_keynote_apple',
        name: 'Thuyết Trình Apple Keynote Tối Giản',
        category: 'talking_head',
        categoryLabel: 'Talking Head & Podcast',
        aspectRatio: '16:9',
        bpm: 105,
        desc: 'Phong cách ra mắt sản phẩm công nghệ hiện đại + thanh tiêu đề kính mờ sạch sẽ',
        lutId: 'lut_apple_log',
        musicId: 'mus_tech_keynote',
        previewGradient: 'linear-gradient(135deg, #0f172a, #475569)',
        slots: [
            { id: 's1', label: 'Diễn giả mở đầu', durationUs: 2_800_000 },
            { id: 's2', label: 'Cận cảnh công nghệ', durationUs: 2_800_000, transitionId: 'pull_out_blur', kenBurnsZoom: true },
        ],
        texts: [
            { presetId: 'wa_chrome_silver', text: 'THẾ HỆ MỚI.', startUs: 300_000, durationUs: 2_400_000 },
            { presetId: 'lt_glass_speaker', text: 'STEVEN NGUYEN · PRODUCT LEAD', startUs: 2_900_000, durationUs: 2_500_000 },
        ],
    },
    {
        id: 'tpl_travel_drone_epic',
        name: 'Flycam Hùng Vĩ & Đánh Lửa Điện Ảnh',
        category: 'travel',
        categoryLabel: 'Du lịch & Cinematic',
        aspectRatio: '2.35:1',
        bpm: 100,
        desc: 'Tỉ lệ 2.35:1 Anamorphic + DJI D-LogM + Caustics nước & tia nắng God Rays',
        lutId: 'lut_dji_dlogm',
        musicId: 'mus_cine_action',
        previewGradient: 'linear-gradient(135deg, #0284c7, #0f172a)',
        slots: [
            { id: 's1', label: 'Cảnh Flycam toàn cảnh núi/biển', durationUs: 2_800_000, vfxId: 'god_rays', kenBurnsZoom: true },
            { id: 's2', label: 'Lao nhanh qua mây', durationUs: 2_400_000, transitionId: 'cross_zoom_flare', vfxId: 'anamorphic_flare' },
        ],
        texts: [
            { presetId: 'ttl_movie_trailer', text: 'KHÁM PHÁ CHÂN TRỜI MỚI', startUs: 400_000, durationUs: 4_000_000 },
        ],
        sfxEvents: [{ sfxId: 'sfx_cine_braam', startUs: 200_000, volume: 0.75 }],
    },
    {
        id: 'tpl_travel_maldives_sun',
        name: 'Biển Xanh Maldives & Hè Rực Rỡ',
        category: 'travel',
        categoryLabel: 'Du lịch & Cinematic',
        aspectRatio: '9:16',
        bpm: 122,
        desc: 'LUT xanh ngọc bích Maldives + Gợn sóng nước Water Caustics + Nhạc Tropical Pop',
        lutId: 'lut_maldives_teal',
        musicId: 'mus_pop_summer',
        previewGradient: 'linear-gradient(135deg, #06b6d4, #2dd4bf)',
        slots: [
            { id: 's1', label: 'Nước biển trong vắt', durationUs: 2_200_000, vfxId: 'water_caustics' },
            { id: 's2', label: 'Hoàng hôn bãi cát', durationUs: 2_400_000, transitionId: 'water_ripple', vfxId: 'light_leak' },
        ],
        texts: [
            { presetId: 'lt_location_pin', text: 'PHÚ QUỐC · SUMMER 2026', startUs: 300_000, durationUs: 4_000_000 },
        ],
    },
    {
        id: 'tpl_intro_youtube_pro',
        name: 'Intro Kênh YouTube 4K (3-2-1 Bắt Đầu)',
        category: 'intro_outro',
        categoryLabel: 'Intro & Outro',
        aspectRatio: '16:9',
        bpm: 124,
        desc: 'Mở đầu video YouTube chuyên nghiệp + HUD máy quay Sony + nút Like Subscribe',
        lutId: 'lut_sony_slog3',
        musicId: 'mus_vlog_coastal',
        previewGradient: 'linear-gradient(135deg, #ef4444, #f97316)',
        slots: [
            { id: 's1', label: 'Trailer highlight 3 giây', durationUs: 3_000_000, vfxId: 'beat_pulse' },
            { id: 's2', label: 'Vào bài chính', durationUs: 2_500_000, transitionId: 'door_open_3d' },
        ],
        texts: [
            { presetId: 'ttl_countdown_big', text: 'T-STUDIO CHANNEL', startUs: 150_000, durationUs: 2_500_000 },
            { presetId: 'lt_yt_subscribe_bar', text: 'ĐĂNG KÝ KÊNH ĐỂ KHÔNG BỎ LỠ!', startUs: 2_800_000, durationUs: 2_400_000 },
        ],
        stickers: [
            { presetId: 'frm_sony_osd', startUs: 0, durationUs: 5_500_000, x: 0, y: 0, scale: 1 },
            { presetId: 'stk_yt_bar', startUs: 2_800_000, durationUs: 2_500_000, x: 0, y: 0.34, scale: 0.9 },
        ],
        sfxEvents: [{ sfxId: 'sfx_countdown_321', startUs: 100_000, volume: 0.8 }],
    },
    {
        id: 'tpl_outro_part2_next',
        name: 'Outro Hẹn Xem Phần 2 (Giữ Chân Người Xem)',
        category: 'intro_outro',
        categoryLabel: 'Intro & Outro',
        aspectRatio: '9:16',
        bpm: 115,
        desc: 'Cắt cảnh bất ngờ CRT Tắt Nguồn + Thẻ Xem Phần 2 + Âm thanh hồi hộp',
        lutId: 'lut_street_noir',
        musicId: 'mus_suspense_dark',
        previewGradient: 'linear-gradient(135deg, #18181b, #a855f7)',
        slots: [
            { id: 's1', label: 'Đoạn cao trào trước khi hết', durationUs: 2_500_000, vfxId: 'cctv_cam' },
            { id: 's2', label: 'Cảnh đóng màn CRT', durationUs: 2_000_000, transitionId: 'flash_black_cut', vfxId: 'crt_poweroff' },
        ],
        texts: [
            { presetId: 'soc_part_next', text: 'ĐÓN XEM PHẦN 2 →', startUs: 2_500_000, durationUs: 1_900_000 },
        ],
        stickers: [
            { presetId: 'stk_follow_pill', startUs: 2_500_000, durationUs: 1_900_000, x: 0, y: 0.25, scale: 0.95 },
        ],
        sfxEvents: [{ sfxId: 'sfx_power_down', startUs: 2_500_000, volume: 0.9 }],
    },
    {
        id: 'tpl_gaming_arcade_retro',
        name: 'Gaming 8-Bit Arcade & Lửa Chiến Đấu',
        category: 'gaming',
        categoryLabel: 'Gaming & Anime',
        aspectRatio: '16:9',
        bpm: 132,
        desc: 'Hiệu ứng Pixel Arcade + Khung Gamer HUD + Tàn lửa bay đậm chất Esports',
        lutId: 'lut_cobalt_drama',
        musicId: 'mus_synthwave_80',
        previewGradient: 'linear-gradient(135deg, #4338ca, #06b6d4)',
        slots: [
            { id: 's1', label: 'Pha mở combat (Pixel Retro)', durationUs: 1_800_000, vfxId: 'pixel_arcade' },
            { id: 's2', label: 'Pha quét sạch (Speed Lines)', durationUs: 2_200_000, transitionId: 'diagonal_slash', vfxId: 'speed_lines' },
        ],
        texts: [
            { presetId: 'bb_gamer_hud', text: 'PENTAKILL · MVP +999', startUs: 1_800_000, durationUs: 2_000_000 },
        ],
        stickers: [
            { presetId: 'ptc_embers', startUs: 1_800_000, durationUs: 2_200_000, x: 0, y: 0, scale: 1 },
        ],
        sfxEvents: [{ sfxId: 'sfx_victory_fanfare', startUs: 1_800_000, volume: 0.85 }],
    },
    {
        id: 'tpl_anime_shinkai_sky',
        name: 'Anime Makoto Shinkai Hoàng Hôn Lãng Mạn',
        category: 'gaming',
        categoryLabel: 'Gaming & Anime',
        aspectRatio: '16:9',
        bpm: 98,
        desc: 'LUT Makoto Anime rực rỡ tím cam + Halation Pro + Cánh sao lấp lánh',
        lutId: 'lut_makoto_anime',
        musicId: 'mus_piano_sad',
        previewGradient: 'linear-gradient(135deg, #c084fc, #fb923c)',
        slots: [
            { id: 's1', label: 'Bầu trời mây trôi', durationUs: 3_000_000, vfxId: 'cine_halation_pro', kenBurnsZoom: true },
            { id: 's2', label: 'Ánh nhìn hồi ức', durationUs: 3_000_000, transitionId: 'morph_dissolve', vfxId: 'dreamy' },
        ],
        texts: [
            { presetId: 'ttl_cinematic_letter', text: 'K I M I   N O   N A', startUs: 400_000, durationUs: 4_800_000 },
        ],
        stickers: [
            { presetId: 'ptc_stars', startUs: 0, durationUs: 6_000_000, x: 0, y: 0, scale: 1 },
        ],
    },
    {
        id: 'tpl_slideshow_wedding_gold',
        name: 'Thiệp Cưới & Kỷ Niệm Sang Trọng',
        category: 'slideshow',
        categoryLabel: 'Photo Dump & Lyrics',
        aspectRatio: '9:16',
        bpm: 84,
        desc: 'Chuyển cảnh mở cửa 3D lộng lẫy + Ánh bụi vàng Golden Dust + Chữ viết tay tinh tế',
        lutId: 'lut_golden_hour',
        musicId: 'mus_vlog_wedding',
        previewGradient: 'linear-gradient(135deg, #fbbf24, #f43f5e)',
        slots: [
            { id: 's1', label: 'Ảnh 1: Khoảnh khắc hạnh phúc', durationUs: 2_500_000, kenBurnsZoom: true },
            { id: 's2', label: 'Ảnh 2: Tay trong tay', durationUs: 2_500_000, transitionId: 'heart_reveal', kenBurnsZoom: true },
            { id: 's3', label: 'Ảnh 3: Mãi bên nhau', durationUs: 2_500_000, transitionId: 'dissolve', vfxId: 'dream_bokeh' },
        ],
        texts: [
            { presetId: 'ttl_aesthetic_script', text: 'Forever & Always ♥', startUs: 300_000, durationUs: 4_500_000 },
        ],
        stickers: [
            { presetId: 'ptc_golden_dust', startUs: 0, durationUs: 7_500_000, x: 0, y: 0, scale: 1 },
        ],
    },
    {
        id: 'tpl_podcast_reaction_pip',
        name: 'Podcast & Bình Luận Đa Luồng (Picture-in-Picture)',
        category: 'talking_head',
        categoryLabel: 'Talking Head & Podcast',
        aspectRatio: '9:16',
        bpm: 100,
        desc: 'Nền tối hiện đại + Video dẫn dắt chính + Cửa sổ minh họa nổi bật phía trên',
        lutId: 'lut_sony_slog3',
        musicId: 'mus_lofi_chillhop',
        previewGradient: 'linear-gradient(135deg, #1e1b4b, #06b6d4)',
        canvasBackground: { mode: 'gradient', gradient: ['#090d16', '#172554'] },
        slots: [
            { id: 's1', label: 'Host Podcast (Nửa dưới)', durationUs: 6_000_000, trackRole: 'main', transformOverride: { x: 0, y: 0.44, scaleX: 0.96, scaleY: 0.48, fillMode: 'cover' } },
            { id: 's2', label: 'Clip dẫn chứng (Nửa trên)', durationUs: 5_200_000, trackRole: 'overlay', startUs: 400_000, transformOverride: { x: 0, y: -0.48, scaleX: 0.9, scaleY: 0.4, fillMode: 'cover' }, animation: { in: 'zoom_in', inDurationUs: 350_000 } },
        ],
        texts: [
            { presetId: 'krk_capcut_yellow_v2', text: 'ĐÂY LÀ SỰ THẬT ÍT AI NÓI', startUs: 250_000, durationUs: 4_500_000, karaoke: true },
        ],
        stickers: [
            { presetId: 'frm_spotify_card', startUs: 200_000, durationUs: 5_400_000, x: 0, y: 0.43, scale: 0.85 },
        ],
    },
    // === v6.0 +20 CapCut Pro Signature Templates (= 72 Total) ===
    {
        id: 'tpl_v6_3d_photo_zoom',
        name: '3D Photo Zoom Parallax TikTok',
        category: 'beatsync',
        categoryLabel: 'Beat-Sync & Velocity',
        aspectRatio: '9:16',
        bpm: 134,
        desc: 'Phóng ảnh 3D giật nhịp mạnh + Blur Zoom + Flash trắng chuẩn trend CapCut',
        lutId: 'lut_tokyo_cyber',
        musicId: 'mus_vina_bounce134',
        previewGradient: 'linear-gradient(135deg, #0ea5e9, #6366f1)',
        slots: [
            { id: 's1', label: 'Ảnh 1: Khởi động chậm', durationUs: 1_800_000, animation: { in: 'zoom_in', combo: 'ken_burns_in', motionBlur: 0.25 } },
            { id: 's2', label: 'Ảnh 2: Drop 3D Zoom #1', durationUs: 900_000, transitionId: 'pull_in_blur', animation: { in: 'zoom_slam', combo: 'whip_zoom_loop', motionBlur: 0.55 }, vfxId: 'beat_pulse' },
            { id: 's3', label: 'Ảnh 3: Drop 3D Zoom #2', durationUs: 900_000, transitionId: 'flash_white', animation: { in: 'blur_zoom_in', combo: 'rock_vertical', motionBlur: 0.55 } },
            { id: 's4', label: 'Ảnh 4: Chốt ảnh đẹp', durationUs: 1_600_000, transitionId: 'spin', animation: { in: 'elastic_pop', combo: 'bounce_3d', motionBlur: 0.35 } },
        ],
        texts: [{ presetId: 'wa_cyber_double', text: '3D PHOTO ZOOM', startUs: 1_800_000, durationUs: 2_400_000 }],
        sfxEvents: [{ sfxId: 'sfx_sub_riser_fast', startUs: 700_000, volume: 0.85 }, { sfxId: 'sfx_imp_bass_hit_clean', startUs: 1_800_000, volume: 0.9 }],
    },
    {
        id: 'tpl_v6_before_after_slider',
        name: 'Before / After Slider Mask Biến Hình',
        category: 'splitscreen',
        categoryLabel: 'Chia Màn Hình & PiP',
        aspectRatio: '9:16',
        bpm: 118,
        desc: 'Mặt nạ chia đôi mượt kéo so sánh Trước & Sau chỉnh màu / Makeup / Kiến trúc',
        lutId: 'lut_creamy_peach',
        musicId: 'mus_pop_unboxing',
        previewGradient: 'linear-gradient(135deg, #6366f1, #22d3ee)',
        slots: [
            { id: 's1', label: 'Clip TRƯỚC (Toàn khung)', durationUs: 5_400_000, trackRole: 'main', transformOverride: { fillMode: 'cover' } },
            { id: 's2', label: 'Clip SAU (Mask chia nửa)', durationUs: 5_000_000, trackRole: 'overlay', startUs: 400_000, transformOverride: { fillMode: 'cover' }, maskOverride: { shape: 'linear', centerX: 0.5, centerY: 0.5, rotation: 90, feather: 0.01 }, animation: { in: 'slide_right', inDurationUs: 800_000 } },
        ],
        texts: [
            { presetId: 'soc_before_label', text: 'TRƯỚC   |   SAU', startUs: 200_000, durationUs: 4_800_000 },
        ],
        sfxEvents: [{ sfxId: 'sfx_vlog_sparkle_up', startUs: 400_000, volume: 0.85 }],
    },
    {
        id: 'tpl_v6_lyric_mv_karaoke',
        name: 'Lyric MV Karaoke Tự Động Hát Theo',
        category: 'quotes',
        categoryLabel: 'Quotes & Chữ',
        aspectRatio: '9:16',
        bpm: 82,
        desc: 'Cảnh mưa đêm điện ảnh + nền blur sâu + chữ Karaoke phát sáng chạy theo câu hát',
        lutId: 'lut_cinestill_800t',
        musicId: 'mus_lofi_sakura',
        previewGradient: 'linear-gradient(135deg, #0f172a, #38bdf8)',
        canvasBackground: { mode: 'blur', blurAmount: 0.8 },
        slots: [
            { id: 's1', label: 'Cảnh tâm trạng 1', durationUs: 3_500_000, animation: { combo: 'ken_burns_in' }, vfxId: 'cine_halation_pro' },
            { id: 's2', label: 'Cảnh tâm trạng 2', durationUs: 3_500_000, transitionId: 'dissolve', animation: { combo: 'ken_burns_out' } },
        ],
        texts: [
            { presetId: 'krk_neon_cyan_v2', text: 'Có những chiều mưa rơi thật khẽ', startUs: 300_000, durationUs: 3_000_000, karaoke: true },
            { presetId: 'krk_neon_cyan_v2', text: 'Lòng bỗng nhớ về những ngày đã qua', startUs: 3_600_000, durationUs: 3_100_000, karaoke: true },
        ],
        stickers: [{ presetId: 'ptc_rain', startUs: 0, durationUs: 7_000_000, x: 0, y: 0, scale: 1 }],
    },
    {
        id: 'tpl_v6_doc_callout',
        name: 'Phim Tài Liệu & Chú Thích Số Liệu',
        category: 'talking_head',
        categoryLabel: 'Talking Head & Podcast',
        aspectRatio: '16:9',
        bpm: 88,
        desc: 'Tone phim tài liệu trầm sâu + chữ đánh máy + highlight số liệu chuyên nghiệp',
        lutId: 'lut_oppenheimer',
        musicId: 'mus_cine_documentary',
        previewGradient: 'linear-gradient(135deg, #18181b, #d97706)',
        slots: [
            { id: 's1', label: 'Cảnh mở bối cảnh rộng', durationUs: 3_200_000, animation: { combo: 'ken_burns_in' } },
            { id: 's2', label: 'Cảnh tư liệu / phỏng vấn', durationUs: 3_400_000, transitionId: 'dip_black', animation: { in: 'fade_in' } },
        ],
        texts: [
            { presetId: 'lt_camera_exif', text: 'TƯ LIỆU LỊCH SỬ · THÁNG 11/2026', startUs: 200_000, durationUs: 2_800_000 },
            { presetId: 'ttl_cinematic_letter', text: 'CÂU CHUYỆN ĐẰNG SAU THÀNH CÔNG', startUs: 3_400_000, durationUs: 3_000_000 },
        ],
        sfxEvents: [{ sfxId: 'sfx_vlog_pen_write', startUs: 200_000, volume: 0.75 }, { sfxId: 'sfx_keyboard_type', startUs: 3_400_000, volume: 0.65 }],
    },
    {
        id: 'tpl_v6_film_roll_35mm',
        name: 'Cuộn Phim 35mm Film Strip Cổ Điển',
        category: 'travel',
        categoryLabel: 'Du Lịch & Cinematic',
        aspectRatio: '9:16',
        bpm: 96,
        desc: 'Màu Kodak 2383 + rung máy chiếu 16mm + tiếng màn trập tách từng khung hình',
        lutId: 'lut_kodak_2383',
        musicId: 'mus_vlog_coffee',
        previewGradient: 'linear-gradient(135deg, #451a03, #f59e0b)',
        slots: [
            { id: 's1', label: 'Khung phim 01', durationUs: 1_800_000, animation: { combo: 'film_jitter' }, vfxId: 'super8_grain' },
            { id: 's2', label: 'Khung phim 02', durationUs: 1_800_000, transitionId: 'film_burn', animation: { combo: 'film_jitter' } },
            { id: 's3', label: 'Khung phim 03', durationUs: 2_000_000, transitionId: 'shutter_freeze', animation: { combo: 'ken_burns_in' } },
        ],
        texts: [{ presetId: 'lt_camera_exif', text: 'KODAK PORTRA 400 · FRAME 24A', startUs: 150_000, durationUs: 5_200_000 }],
        sfxEvents: [{ sfxId: 'sfx_film_projector', startUs: 0, volume: 0.65 }, { sfxId: 'sfx_imp_shutter_flash', startUs: 3_600_000, volume: 0.85 }],
    },
    {
        id: 'tpl_v6_multicam_podcast_169',
        name: 'Podcast 2 Góc Máy Chia Đôi 16:9',
        category: 'splitscreen',
        categoryLabel: 'Chia Màn Hình & PiP',
        aspectRatio: '16:9',
        bpm: 92,
        desc: 'Bố cục 2 khung bo tròn sang trọng cho Host & Khách mời trên YouTube 16:9',
        lutId: 'lut_apple_log',
        musicId: 'mus_tech_studio',
        previewGradient: 'linear-gradient(135deg, #0f172a, #6366f1)',
        canvasBackground: { mode: 'gradient', gradient: ['#0b1020', '#1e1b4b'] },
        slots: [
            { id: 's1', label: 'Góc máy Host (Bên trái)', durationUs: 6_000_000, trackRole: 'main', transformOverride: { x: -0.46, y: 0, scaleX: 0.45, scaleY: 0.78, fillMode: 'cover' }, maskOverride: { shape: 'rectangle', width: 0.96, height: 0.96, roundness: 0.14 } },
            { id: 's2', label: 'Góc máy Khách mời (Bên phải)', durationUs: 6_000_000, trackRole: 'overlay', startUs: 0, transformOverride: { x: 0.46, y: 0, scaleX: 0.45, scaleY: 0.78, fillMode: 'cover' }, maskOverride: { shape: 'rectangle', width: 0.96, height: 0.96, roundness: 0.14 } },
        ],
        texts: [{ presetId: 'bb_glass_tag', text: 'THE CREATOR PODCAST · EP.18', startUs: 200_000, durationUs: 4_500_000 }],
    },
    {
        id: 'tpl_v6_tech_spec_showcase',
        name: 'Đánh Giá Công Nghệ Spec Showcase',
        category: 'commercial',
        categoryLabel: 'Quảng Cáo & Review',
        aspectRatio: '16:9',
        bpm: 116,
        desc: 'Chuẩn bài review Apple/Tech sạch sẽ: lia máy mượt + thông số nổi sắc nét',
        lutId: 'lut_crisp_ecommerce',
        musicId: 'mus_tech_ai_launch',
        previewGradient: 'linear-gradient(135deg, #020617, #0ea5e9)',
        slots: [
            { id: 's1', label: 'Cận cảnh thiết kế sản phẩm', durationUs: 2_200_000, animation: { in: 'fade_in', combo: 'ken_burns_in' } },
            { id: 's2', label: 'Demo tính năng nổi bật', durationUs: 2_400_000, transitionId: 'wipe_left', animation: { in: 'slide_left' } },
            { id: 's3', label: 'Tổng kết & chấm điểm', durationUs: 2_200_000, transitionId: 'dissolve', animation: { combo: 'ken_burns_out' } },
        ],
        texts: [
            { presetId: 'bb_neon_box', text: 'M4 MAX · LIQUID GLASS UI', startUs: 250_000, durationUs: 2_000_000 },
            { presetId: 'soc_pros_tag', text: '✓ MƯỢT 120HZ · PIN TRÂU CẢ NGÀY', startUs: 2_600_000, durationUs: 2_000_000 },
            { presetId: 'soc_rating_5star', text: '9.6 / 10  ĐÁNG NÂNG CẤP', startUs: 4_800_000, durationUs: 1_900_000 },
        ],
        sfxEvents: [{ sfxId: 'sfx_ui_scan_beep', startUs: 250_000, volume: 0.8 }, { sfxId: 'sfx_ui_unlock_chime', startUs: 4_800_000, volume: 0.85 }],
    },
    {
        id: 'tpl_v6_sports_hype_card',
        name: 'Highlight Thể Thao & Bóng Đá Phonk',
        category: 'gaming',
        categoryLabel: 'Gaming & Phonk',
        aspectRatio: '9:16',
        bpm: 130,
        desc: 'Slow-mo trước pha ghi bàn → cắt nhanh Brazil Phonk + rung màn hình cực cháy',
        lutId: 'lut_blockbuster_gold',
        musicId: 'mus_phonk_brazil',
        previewGradient: 'linear-gradient(135deg, #7f1d1d, #f59e0b)',
        slots: [
            { id: 's1', label: 'Pha lấy đà (Slow-Mo)', durationUs: 1_800_000, speedRate: 0.65, animation: { combo: 'ken_burns_in' } },
            { id: 's2', label: 'Khoảnh khắc bùng nổ!', durationUs: 1_200_000, transitionId: 'flash_white', animation: { in: 'zoom_slam', combo: 'rock_vertical', motionBlur: 0.6 }, vfxId: 'camera_shake' },
            { id: 's3', label: 'Ăn mừng chiến thắng', durationUs: 2_000_000, transitionId: 'pull_in_blur', animation: { combo: 'beat_pulse' } },
        ],
        texts: [{ presetId: 'wa_fire_flame', text: 'UNSTOPPABLE!!', startUs: 1_800_000, durationUs: 2_000_000 }],
        sfxEvents: [{ sfxId: 'sfx_imp_sub_drop_deep', startUs: 1_800_000, volume: 0.95 }],
    },
    {
        id: 'tpl_v6_event_countdown',
        name: 'Teaser Đếm Ngược Sự Kiện Ra Mắt',
        category: 'intro_outro',
        categoryLabel: 'Intro & Teaser',
        aspectRatio: '16:9',
        bpm: 130,
        desc: 'Nhịp trống dồn dập + chuyển cảnh chớp nhanh tạo sự hồi hộp trước sự kiện',
        lutId: 'lut_cobalt_drama',
        musicId: 'mus_cine_action',
        previewGradient: 'linear-gradient(135deg, #09090b, #2563eb)',
        slots: [
            { id: 's1', label: 'Cảnh hé lộ #1', durationUs: 1_200_000, animation: { in: 'zoom_slam' } },
            { id: 's2', label: 'Cảnh hé lộ #2', durationUs: 1_200_000, transitionId: 'glitch', animation: { in: 'whip_left_in' } },
            { id: 's3', label: 'Logo / Sản phẩm chính', durationUs: 2_600_000, transitionId: 'flash_white', animation: { in: 'elastic_pop', combo: 'ken_burns_in' } },
        ],
        texts: [
            { presetId: 'ttl_countdown_big', text: '3 · 2 · 1 · READY', startUs: 100_000, durationUs: 2_200_000 },
            { presetId: 'ttl_movie_trailer', text: 'CHÍNH THỨC RA MẮT', startUs: 2_500_000, durationUs: 2_400_000 },
        ],
        sfxEvents: [{ sfxId: 'sfx_countdown_321', startUs: 100_000, volume: 0.9 }, { sfxId: 'sfx_cine_braam', startUs: 2_400_000, volume: 0.9 }],
    },
    {
        id: 'tpl_v6_cooking_asmr',
        name: 'Ẩm Thực & Nấu Ăn ASMR Ấm Áp',
        category: 'vlog',
        categoryLabel: 'Vlog & Lifestyle',
        aspectRatio: '9:16',
        bpm: 106,
        desc: 'Màu đồ ăn tươi ngon + chuyển cảnh mềm mượt + nhãn công thức từng bước',
        lutId: 'lut_food_vibrant',
        musicId: 'mus_vlog_cooking',
        previewGradient: 'linear-gradient(135deg, #9a3412, #fbbf24)',
        slots: [
            { id: 's1', label: 'Chuẩn bị nguyên liệu', durationUs: 2_000_000, animation: { combo: 'handheld_float' } },
            { id: 's2', label: 'Chế biến cận cảnh', durationUs: 2_200_000, transitionId: 'whip_up', animation: { in: 'zoom_in' } },
            { id: 's3', label: 'Thành phẩm hấp dẫn', durationUs: 2_400_000, transitionId: 'dissolve', animation: { combo: 'ken_burns_in' } },
        ],
        texts: [
            { presetId: 'lt_chapter_step', text: 'CÔNG THỨC 5 PHÚT SIÊU NGON', startUs: 200_000, durationUs: 2_600_000 },
            { presetId: 'wa_pastel_cream', text: 'Thơm Ngon Khó Cưỡng', startUs: 4_300_000, durationUs: 2_100_000 },
        ],
        sfxEvents: [{ sfxId: 'sfx_vlog_wow_chord', startUs: 4_200_000, volume: 0.8 }],
    },
    {
        id: 'tpl_v6_car_drift_edit',
        name: 'Edit Siêu Xe & Motor Night Drill',
        category: 'beatsync',
        categoryLabel: 'Beat-Sync & Velocity',
        aspectRatio: '9:16',
        bpm: 142,
        desc: 'Tăng tốc Speed Ramp + Glitch mạnh + màu đêm lạnh siêu ngầu',
        lutId: 'lut_street_noir',
        musicId: 'mus_hiphop_drill',
        previewGradient: 'linear-gradient(135deg, #09090b, #e11d48)',
        slots: [
            { id: 's1', label: 'Lia thân xe chậm', durationUs: 1_700_000, speedMode: 'curve', speedPreset: 'hero', animation: { combo: 'ken_burns_in' } },
            { id: 's2', label: 'Đèn pha & bánh xe', durationUs: 1_000_000, transitionId: 'glitch', animation: { in: 'glitch_in', combo: 'rock_horizontal', motionBlur: 0.55 }, vfxId: 'beat_rgb_split' },
            { id: 's3', label: 'Tăng tốc bỏ xa', durationUs: 1_800_000, transitionId: 'pull_in_blur', animation: { in: 'zoom_slam', combo: 'whip_zoom_loop', motionBlur: 0.5 } },
        ],
        texts: [{ presetId: 'wa_chrome_silver', text: 'MIDNIGHT RUNNER', startUs: 1_700_000, durationUs: 2_200_000 }],
        sfxEvents: [{ sfxId: 'sfx_vlog_time_warp', startUs: 1_500_000, volume: 0.9 }],
    },
    {
        id: 'tpl_v6_pet_funny_diary',
        name: 'Nhật Ký Thú Cưng Hài Hước',
        category: 'vlog',
        categoryLabel: 'Vlog & Lifestyle',
        aspectRatio: '9:16',
        bpm: 124,
        desc: 'Khung thoại truyện tranh vui nhộn + hiệu ứng nảy bật + âm thanh hài',
        lutId: 'lut_minimal_bright',
        musicId: 'mus_mood_comedy_chase',
        previewGradient: 'linear-gradient(135deg, #facc15, #f97316)',
        slots: [
            { id: 's1', label: 'Biểu cảm ngơ ngác', durationUs: 2_000_000, animation: { in: 'bounce_in' } },
            { id: 's2', label: 'Khoảnh khắc gây cười', durationUs: 2_200_000, transitionId: 'spin', animation: { in: 'elastic_pop', combo: 'wobble' } },
        ],
        texts: [
            { presetId: 'bb_comic_burst', text: 'Ủa Gì Vậy Sen?!', startUs: 300_000, durationUs: 1_800_000 },
            { presetId: 'wa_candy_pop', text: 'Cưng Xỉu Luôn ♡', startUs: 2_300_000, durationUs: 1_800_000 },
        ],
        sfxEvents: [{ sfxId: 'sfx_cartoon_boing', startUs: 2_000_000, volume: 0.85 }],
    },
    {
        id: 'tpl_v6_island_drone_4k',
        name: 'Flycam Biển Đảo Maldives Teal',
        category: 'travel',
        categoryLabel: 'Du Lịch & Cinematic',
        aspectRatio: '16:9',
        bpm: 114,
        desc: 'Màu xanh ngọc Maldives nổi bật + chuyển cảnh ánh nắng + nhịp guitar du lịch',
        lutId: 'lut_maldives_teal',
        musicId: 'mus_vlog_travel_v2',
        previewGradient: 'linear-gradient(135deg, #0891b2, #34d399)',
        slots: [
            { id: 's1', label: 'Toàn cảnh bờ biển trên cao', durationUs: 3_000_000, animation: { combo: 'ken_burns_in' } },
            { id: 's2', label: 'Lướt sóng / Khám phá', durationUs: 2_800_000, transitionId: 'light_leak', animation: { in: 'slide_left' } },
            { id: 's3', label: 'Hoàng hôn kết chuyến đi', durationUs: 3_000_000, transitionId: 'dissolve', animation: { combo: 'ken_burns_out' } },
        ],
        texts: [{ presetId: 'ttl_aesthetic_script', text: 'Summer Escape 2026', startUs: 300_000, durationUs: 3_500_000 }],
    },
    {
        id: 'tpl_v6_kpop_dance_flash',
        name: 'Dance Cover K-Pop Flash & Glow',
        category: 'beatsync',
        categoryLabel: 'Beat-Sync & Velocity',
        aspectRatio: '9:16',
        bpm: 126,
        desc: 'Hiệu ứng bắt sáng lấp lánh + cắt nhịp nhảy mượt trên nền nhạc Dance Pop',
        lutId: 'lut_seoul_pastel',
        musicId: 'mus_pop_kpop_spark',
        previewGradient: 'linear-gradient(135deg, #ec4899, #8b5cf6)',
        slots: [
            { id: 's1', label: 'Đoạn Verse khởi động', durationUs: 2_200_000, animation: { in: 'fade_in' } },
            { id: 's2', label: 'Điệp khúc Chorus bùng nổ', durationUs: 2_400_000, transitionId: 'flash_white', animation: { in: 'zoom_slam', combo: 'beat_pulse' }, vfxId: 'kira_sparkle' },
            { id: 's3', label: 'Ending Pose chốt dáng', durationUs: 1_800_000, transitionId: 'whip_up', animation: { in: 'elastic_pop' } },
        ],
        texts: [{ presetId: 'wa_rainbow_arc', text: 'DANCE CHALLENGE', startUs: 200_000, durationUs: 2_400_000 }],
    },
    {
        id: 'tpl_v6_tutorial_3steps',
        name: 'Hướng Dẫn Nhanh 3 Bước (Tutorial)',
        category: 'talking_head',
        categoryLabel: 'Talking Head & Podcast',
        aspectRatio: '9:16',
        bpm: 100,
        desc: 'Chia rõ Bước 1 → Bước 2 → Bước 3 kèm hiệu ứng bấm chuột & nhạc nền dịu',
        lutId: 'lut_minimal_bright',
        musicId: 'mus_tech_tutorial',
        previewGradient: 'linear-gradient(135deg, #0284c7, #22d3ee)',
        slots: [
            { id: 's1', label: 'Bước 1: Mở ứng dụng', durationUs: 2_200_000 },
            { id: 's2', label: 'Bước 2: Chọn hiệu ứng', durationUs: 2_200_000, transitionId: 'wipe_left' },
            { id: 's3', label: 'Bước 3: Xuất video nét căng', durationUs: 2_200_000, transitionId: 'wipe_left' },
        ],
        texts: [
            { presetId: 'lt_chapter_step', text: 'BƯỚC 01 · NHẬP MEDIA', startUs: 100_000, durationUs: 2_000_000 },
            { presetId: 'lt_chapter_step', text: 'BƯỚC 02 · THÊM MẪU & LUT', startUs: 2_300_000, durationUs: 2_000_000 },
            { presetId: 'lt_chapter_step', text: 'BƯỚC 03 · XUẤT 4K 60FPS', startUs: 4_500_000, durationUs: 2_000_000 },
        ],
        sfxEvents: [{ sfxId: 'sfx_ui_soft_pop', startUs: 100_000, volume: 0.8 }, { sfxId: 'sfx_ui_soft_pop', startUs: 2_300_000, volume: 0.8 }, { sfxId: 'sfx_ui_unlock_chime', startUs: 4_500_000, volume: 0.85 }],
    },
    {
        id: 'tpl_v6_healing_journal',
        name: 'Chữa Lành Cuối Ngày (Healing Harp)',
        category: 'quotes',
        categoryLabel: 'Quotes & Chữ',
        aspectRatio: '9:16',
        bpm: 74,
        desc: 'Đàn Harp êm ái + màu Matcha dịu mắt + giấy ghi chú trích dẫn sâu lắng',
        lutId: 'lut_matcha_soft',
        musicId: 'mus_mood_heal_harp',
        previewGradient: 'linear-gradient(135deg, #065f46, #fde68a)',
        slots: [
            { id: 's1', label: 'Cảnh thiên nhiên / ly trà', durationUs: 3_600_000, animation: { combo: 'ken_burns_in' } },
            { id: 's2', label: 'Ánh nắng qua cửa sổ', durationUs: 3_600_000, transitionId: 'dissolve', animation: { combo: 'ken_burns_out' } },
        ],
        texts: [{ presetId: 'bb_diary_paper', text: 'Hôm nay bạn đã cố gắng rất nhiều rồi.', startUs: 400_000, durationUs: 6_200_000 }],
    },
    {
        id: 'tpl_v6_real_estate_tour',
        name: 'Home Tour & Bất Động Sản Sang Trọng',
        category: 'commercial',
        categoryLabel: 'Quảng Cáo & Review',
        aspectRatio: '16:9',
        bpm: 94,
        desc: 'Chuyển cảnh lia mượt giữa các phòng + nhạc giao hưởng sang trọng + thẻ thông tin',
        lutId: 'lut_fuji_eterna',
        musicId: 'mus_cine_orchestra',
        previewGradient: 'linear-gradient(135deg, #1e293b, #ca8a04)',
        slots: [
            { id: 's1', label: 'Mặt tiền / Phòng khách', durationUs: 2_600_000, animation: { combo: 'ken_burns_in' } },
            { id: 's2', label: 'Phòng bếp / Nội thất', durationUs: 2_600_000, transitionId: 'luma_melt', animation: { combo: 'ken_burns_in' } },
            { id: 's3', label: 'Ban công & View toàn cảnh', durationUs: 2_800_000, transitionId: 'dissolve', animation: { combo: 'ken_burns_out' } },
        ],
        texts: [
            { presetId: 'wa_gold_3d', text: 'LUXURY PENTHOUSE TOUR', startUs: 200_000, durationUs: 2_500_000 },
            { presetId: 'bb_glass_tag', text: '180M² · 3 PHÒNG NGỦ · VIEW SÔNG', startUs: 3_000_000, durationUs: 4_200_000 },
        ],
    },
    {
        id: 'tpl_v6_scrapbook_collage',
        name: 'Scrapbook Xé Giấy 3 Khung Kỷ Niệm',
        category: 'collage',
        categoryLabel: 'Collage & Khung',
        aspectRatio: '9:16',
        bpm: 86,
        desc: 'Xếp 3 khung ảnh bo tròn lên nền kem ấm kèm hiệu ứng xé giấy cực chất',
        lutId: 'lut_polaroid_600',
        musicId: 'mus_lofi_nightdrive',
        previewGradient: 'linear-gradient(135deg, #78350f, #fde68a)',
        canvasBackground: { mode: 'color', color: '#1c1917' },
        slots: [
            { id: 's1', label: 'Ảnh chính giữa', durationUs: 5_400_000, trackRole: 'main', transformOverride: { x: 0, y: -0.25, scaleX: 0.82, scaleY: 0.42, fillMode: 'cover' }, maskOverride: { shape: 'rectangle', width: 0.94, height: 0.94, roundness: 0.14 } },
            { id: 's2', label: 'Ảnh dưới trái', durationUs: 4_800_000, trackRole: 'overlay', startUs: 500_000, transformOverride: { x: -0.44, y: 0.36, scaleX: 0.42, scaleY: 0.34, rotation: -4, fillMode: 'cover' }, maskOverride: { shape: 'rectangle', width: 0.94, height: 0.94, roundness: 0.14 }, animation: { in: 'swing_in' } },
            { id: 's3', label: 'Ảnh dưới phải', durationUs: 4_400_000, trackRole: 'overlay', startUs: 1_000_000, transformOverride: { x: 0.44, y: 0.36, scaleX: 0.42, scaleY: 0.34, rotation: 4, fillMode: 'cover' }, maskOverride: { shape: 'rectangle', width: 0.94, height: 0.94, roundness: 0.14 }, animation: { in: 'swing_in' } },
        ],
        texts: [{ presetId: 'bb_sticky_note', text: 'MEMORIES · 2026', startUs: 300_000, durationUs: 4_800_000 }],
        sfxEvents: [{ sfxId: 'sfx_paper_tear', startUs: 500_000, volume: 0.85 }, { sfxId: 'sfx_paper_tear', startUs: 1_000_000, volume: 0.85 }],
    },
    {
        id: 'tpl_v6_night_drive_neon',
        name: 'Lái Xe Đêm Thành Phố Neon',
        category: 'travel',
        categoryLabel: 'Du Lịch & Cinematic',
        aspectRatio: '9:16',
        bpm: 86,
        desc: 'Ánh đèn CineStill 800T + Halation dịu + chữ phát sáng trôi nhẹ theo xe',
        lutId: 'lut_cinestill_800t',
        musicId: 'mus_lofi_nightdrive',
        previewGradient: 'linear-gradient(135deg, #020617, #06b6d4)',
        slots: [
            { id: 's1', label: 'Đèn đường qua kính lái', durationUs: 3_000_000, vfxId: 'cine_halation_pro', animation: { combo: 'handheld_float' } },
            { id: 's2', label: 'Phố đêm lấp lánh', durationUs: 3_000_000, transitionId: 'light_leak', animation: { combo: 'ken_burns_in' } },
        ],
        texts: [{ presetId: 'wa_neon_aqua', text: 'NIGHT DRIVE · 02:00 AM', startUs: 400_000, durationUs: 5_000_000 }],
    },
    {
        id: 'tpl_v6_flash_sale_countdown',
        name: 'Livestream / Sale Chốt Đơn Siêu Tốc',
        category: 'ecommerce',
        categoryLabel: 'TikTok Shop',
        aspectRatio: '9:16',
        bpm: 122,
        desc: 'Đếm ngược săn deal + nhãn giá nổi 3D + âm thanh chốt đơn giòn tai',
        lutId: 'lut_crisp_ecommerce',
        musicId: 'mus_pop_flash',
        previewGradient: 'linear-gradient(135deg, #dc2626, #facc15)',
        slots: [
            { id: 's1', label: 'Cận cảnh sản phẩm hot', durationUs: 1_800_000, animation: { in: 'zoom_slam', combo: 'beat_pulse' } },
            { id: 's2', label: 'Chứng minh chất lượng', durationUs: 2_000_000, transitionId: 'whip_left', animation: { in: 'elastic_pop' } },
            { id: 's3', label: 'Báo giá sốc chốt đơn', durationUs: 2_200_000, transitionId: 'flash_white', animation: { in: 'zoom_slam' } },
        ],
        texts: [
            { presetId: 'soc_price_sale', text: 'SĂN DEAL 99K · DUY NHẤT HÔM NAY', startUs: 150_000, durationUs: 2_500_000 },
            { presetId: 'soc_shopee_cart', text: 'CHỐT NGAY Ở GIỎ HÀNG ↓', startUs: 3_200_000, durationUs: 2_600_000 },
        ],
        sfxEvents: [{ sfxId: 'sfx_cash_ding', startUs: 200_000, volume: 0.9 }, { sfxId: 'sfx_bling_chime', startUs: 3_200_000, volume: 0.85 }],
    },
    // === v7.0.0 Quick-Create High-Conversion Expansion (12 new templates → 84 total) ===
    {
        id: 'tpl_v7_tiktok_shop_live',
        name: 'TikTok Shop Chốt Đơn Thần Tốc',
        category: 'ecommerce',
        categoryLabel: 'TikTok Shop',
        aspectRatio: '9:16',
        bpm: 128,
        desc: 'Mở đầu 1.5s hook giá sốc + 3 góc cận sản phẩm + CTA giỏ hàng chốt đơn tức thì',
        lutId: 'lut_crisp_ecommerce',
        musicId: 'mus_beat_tiktok128',
        previewGradient: 'linear-gradient(135deg, #0f172a, #2563eb)',
        slots: [
            { id: 's1', label: 'Hook Cận Sản Phẩm (1.5s)', durationUs: 1_500_000, animation: { in: 'zoom_slam', combo: 'beat_pulse' } },
            { id: 's2', label: 'Test Tính Năng Thực Tế', durationUs: 2_200_000, transitionId: 'whip_left', animation: { in: 'elastic_pop' } },
            { id: 's3', label: 'So Sánh Chất Lượng', durationUs: 2_000_000, transitionId: 'flash_white', animation: { in: 'slide_up' } },
            { id: 's4', label: 'Chốt Deal + Quà Tặng', durationUs: 2_300_000, transitionId: 'zoom_in', animation: { in: 'zoom_slam' } },
        ],
        texts: [
            { presetId: 'krk_hormozi', text: 'DEAL SỐC CHỈ CÒN 199K', startUs: 100_000, durationUs: 1_600_000, karaoke: true },
            { presetId: 'krk_classic_pill', text: 'BẢO HÀNH 1 ĐỔI 1 · FREESHIP', startUs: 2_000_000, durationUs: 2_800_000 },
            { presetId: 'soc_shopee_cart', text: 'BẤM GIỎ HÀNG GÓC TRÁI NGAY ↓', startUs: 5_200_000, durationUs: 2_600_000 },
        ],
        stickers: [{ presetId: 'stk_hot', startUs: 150_000, durationUs: 1_800_000, x: 0.34, y: -0.32, scale: 0.8 }],
        sfxEvents: [{ sfxId: 'sfx_fast_whoosh', startUs: 1_450_000, volume: 0.85 }, { sfxId: 'sfx_bell_ding', startUs: 5_200_000, volume: 0.9 }],
    },
    {
        id: 'tpl_v7_realestate_luxury',
        name: 'BĐS & Kiến Trúc Luxury Tour',
        category: 'commercial',
        categoryLabel: 'Quảng Cáo',
        aspectRatio: '9:16',
        bpm: 90,
        desc: 'Chuyển cảnh mượt tốc độ điện ảnh cho review căn hộ, biệt thự, resort cao cấp',
        lutId: 'lut_fuji_eterna',
        musicId: 'mus_cine_horizon',
        previewGradient: 'linear-gradient(135deg, #1e293b, #64748b)',
        slots: [
            { id: 's1', label: 'Toàn Cảnh Mặt Tiền / View', durationUs: 2_600_000, kenBurnsZoom: true, animation: { in: 'fade_in' } },
            { id: 's2', label: 'Phòng Khách & Ánh Sáng', durationUs: 2_600_000, transitionId: 'dissolve', speedMode: 'curve', speedPreset: 'hero' },
            { id: 's3', label: 'Chi Tiết Nội Thất Tinh Tế', durationUs: 2_400_000, transitionId: 'light_leak', kenBurnsZoom: true },
            { id: 's4', label: 'Không Gian Ban Công / Hồ Bơi', durationUs: 2_800_000, transitionId: 'dissolve', animation: { out: 'fade_out' } },
        ],
        texts: [
            { presetId: 'ttl_cinematic_letter', text: 'PENTHOUSE SKY VIEW · 180M²', startUs: 300_000, durationUs: 2_400_000 },
            { presetId: 'krk_liquid_glass', text: 'Full Nội Thất Châu Âu · Bàn Giao Ngay', startUs: 3_200_000, durationUs: 3_600_000 },
            { presetId: 'ttl_minimal_quote', text: 'LIÊN HỆ XEM NHÀ TRỰC TIẾP', startUs: 7_400_000, durationUs: 2_800_000 },
        ],
        sfxEvents: [{ sfxId: 'sfx_air_pass', startUs: 2_550_000, volume: 0.7 }, { sfxId: 'sfx_air_pass', startUs: 5_150_000, volume: 0.7 }],
    },
    {
        id: 'tpl_v7_cafe_food_aesthetic',
        name: 'Review Cafe & Ẩm Thực Aesthetic',
        category: 'vlog',
        categoryLabel: 'Vlog',
        aspectRatio: '9:16',
        bpm: 84,
        desc: 'Tông màu ẩm thực tươi ấm + nhạc Lo-Fi chill + nhịp cắt cận món ăn bắt mắt',
        lutId: 'lut_food_vibrant',
        musicId: 'mus_vlog_coffee',
        previewGradient: 'linear-gradient(135deg, #451a03, #d97706)',
        slots: [
            { id: 's1', label: 'Mặt Tiền Quán & Không Gian', durationUs: 2_000_000, animation: { in: 'fade_in', combo: 'handheld_float' } },
            { id: 's2', label: 'Cận Cảnh Rót Cafe / Món Ăn', durationUs: 2_400_000, transitionId: 'dissolve', speedRate: 0.85 },
            { id: 's3', label: 'Cắt Miếng / Kéo Phô Mai', durationUs: 2_200_000, transitionId: 'whip_right', animation: { in: 'zoom_in' } },
            { id: 's4', label: 'Thưởng Thức & Đánh Giá', durationUs: 2_400_000, transitionId: 'dissolve' },
        ],
        texts: [
            { presetId: 'ttl_vlog_stamp', text: 'QUÁN CAFE ẨN MÌNH GIỮA SÀI GÒN', startUs: 200_000, durationUs: 2_200_000 },
            { presetId: 'krk_classic_pill', text: 'Matcha Kem Muối Đậm Vị · 9.5/10', startUs: 3_000_000, durationUs: 3_000_000 },
            { presetId: 'krk_minimal_podcast', text: 'Lưu lại cuối tuần ghé thử nhé', startUs: 6_500_000, durationUs: 2_300_000 },
        ],
        sfxEvents: [{ sfxId: 'sfx_camera_shutter', startUs: 1_950_000, volume: 0.75 }, { sfxId: 'sfx_bubble_pop', startUs: 6_450_000, volume: 0.7 }],
    },
    {
        id: 'tpl_v7_ai_saas_launch',
        name: 'AI & SaaS Product Keynote Launch',
        category: 'commercial',
        categoryLabel: 'Quảng Cáo',
        aspectRatio: '16:9',
        bpm: 120,
        desc: 'Phong cách Apple Keynote sắc nét: giới thiệu phần mềm, AI App, giao diện màn hình',
        lutId: 'lut_minimal_bright',
        musicId: 'mus_tech_review',
        previewGradient: 'linear-gradient(135deg, #090d16, #0ea5e9)',
        slots: [
            { id: 's1', label: 'Hero Reveal Giao Diện', durationUs: 2_400_000, animation: { in: 'zoom_in' } },
            { id: 's2', label: 'Tính Năng Cốt Lõi #1', durationUs: 2_800_000, transitionId: 'whip_left', kenBurnsZoom: true },
            { id: 's3', label: 'Tính Năng Cốt Lõi #2 (AI)', durationUs: 2_800_000, transitionId: 'zoom_in', kenBurnsZoom: true },
            { id: 's4', label: 'Kết Quả & CTA Trải Nghiệm', durationUs: 2_500_000, transitionId: 'dissolve', animation: { out: 'fade_out' } },
        ],
        texts: [
            { presetId: 'ttl_cinematic_letter', text: 'INTRODUCING NEXT-GEN WORKFLOW', startUs: 250_000, durationUs: 2_200_000 },
            { presetId: 'krk_liquid_glass', text: 'Nhanh Hơn 10 Lần · Chạy 100% Cục Bộ', startUs: 2_900_000, durationUs: 4_500_000 },
            { presetId: 'ttl_chapter_01', text: 'TẢI MIỄN PHÍ NGAY HÔM NAY', startUs: 8_100_000, durationUs: 2_300_000 },
        ],
        sfxEvents: [{ sfxId: 'sfx_crisp_click', startUs: 2_400_000, volume: 0.8 }, { sfxId: 'sfx_notif_chime', startUs: 8_050_000, volume: 0.85 }],
    },
    {
        id: 'tpl_v7_podcast_viral_split',
        name: 'Podcast Viral Split + Karaoke',
        category: 'talking_head',
        categoryLabel: 'Talking Head',
        aspectRatio: '9:16',
        bpm: 96,
        desc: 'Khung chia đôi Host/Khách mời + phụ đề karaoke Hormozi nổi bật từng từ',
        lutId: 'lut_skin_glow',
        musicId: 'mus_lofi_midnight',
        previewGradient: 'linear-gradient(135deg, #18181b, #3f3f46)',
        slots: [
            { id: 's1', label: 'Khung Trên · Diễn Giả A', durationUs: 9_000_000, transformOverride: { y: -0.25, scaleX: 1.0, scaleY: 0.52, fillMode: 'cover' } },
            { id: 's2', label: 'Khung Dưới · Diễn Giả B / B-Roll', durationUs: 9_000_000, trackRole: 'overlay', startUs: 0, transformOverride: { y: 0.25, scaleX: 1.0, scaleY: 0.52, fillMode: 'cover' } },
        ],
        texts: [
            { presetId: 'krk_hormozi', text: 'BÍ QUYẾT TĂNG GẤP ĐÔI HIỆU SUẤT MỖI NGÀY', startUs: 200_000, durationUs: 4_200_000, karaoke: true },
            { presetId: 'krk_hormozi', text: 'KHÔNG PHẢI LÀM NHIỀU HƠN MÀ LÀM ĐÚNG VIỆC', startUs: 4_600_000, durationUs: 4_200_000, karaoke: true },
        ],
        stickers: [{ presetId: 'stk_mic_live', startUs: 200_000, durationUs: 8_600_000, x: -0.34, y: -0.4, scale: 0.7 }],
    },
    {
        id: 'tpl_v7_before_after_wipe',
        name: 'Before → After Biến Hình Cực Mượt',
        category: 'splitscreen',
        categoryLabel: 'Chia Màn Hình',
        aspectRatio: '9:16',
        bpm: 128,
        desc: 'Khoe sự khác biệt Trước & Sau cho chỉnh màu, thiết kế, skincare, cải tạo phòng',
        lutId: 'lut_golden_hour',
        musicId: 'mus_beat_cyber120',
        previewGradient: 'linear-gradient(135deg, #1e1b4b, #0284c7)',
        slots: [
            { id: 's1', label: 'BEFORE · Hiện Trạng Ban Đầu', durationUs: 2_600_000, animation: { in: 'fade_in' } },
            { id: 's2', label: 'Quá Trình Thực Hiện (Fast)', durationUs: 1_800_000, transitionId: 'whip_left', speedRate: 1.8 },
            { id: 's3', label: 'AFTER · Kết Quả Lột Xác', durationUs: 3_600_000, transitionId: 'flash_white', animation: { in: 'zoom_slam', combo: 'ken_burns_in' } },
        ],
        texts: [
            { presetId: 'krk_classic_pill', text: 'TRƯỚC KHI LÀM (BEFORE)', startUs: 150_000, durationUs: 2_300_000 },
            { presetId: 'ttl_hook_hook', text: 'SAU KHI LỘT XÁC (AFTER) ✨', startUs: 4_500_000, durationUs: 3_300_000 },
        ],
        sfxEvents: [{ sfxId: 'sfx_cinema_riser', startUs: 3_200_000, volume: 0.85 }, { sfxId: 'sfx_fast_whoosh', startUs: 4_400_000, volume: 0.9 }],
    },
    {
        id: 'tpl_v7_top5_countdown',
        name: 'Top 5 Countdown Giữ Chân Tới Cuối',
        category: 'talking_head',
        categoryLabel: 'Talking Head',
        aspectRatio: '9:16',
        bpm: 124,
        desc: 'Đếm ngược từ #5 đến #1 kích thích tò mò và tăng tỷ lệ xem lại trên TikTok/Reels',
        lutId: 'lut_teal_orange',
        musicId: 'mus_beat_tiktok128',
        previewGradient: 'linear-gradient(135deg, #0f172a, #0284c7)',
        slots: [
            { id: 's1', label: 'Top #5', durationUs: 1_600_000, animation: { in: 'slide_left' } },
            { id: 's2', label: 'Top #4', durationUs: 1_600_000, transitionId: 'whip_left', animation: { in: 'slide_left' } },
            { id: 's3', label: 'Top #3', durationUs: 1_600_000, transitionId: 'whip_left', animation: { in: 'slide_left' } },
            { id: 's4', label: 'Top #2', durationUs: 1_800_000, transitionId: 'zoom_in', animation: { in: 'elastic_pop' } },
            { id: 's5', label: 'Top #1 (Bất Ngờ Nhất)', durationUs: 2_400_000, transitionId: 'flash_white', animation: { in: 'zoom_slam' } },
        ],
        texts: [
            { presetId: 'ttl_chapter_01', text: 'TOP #5 · ĐIỀU ÍT AI BIẾT', startUs: 100_000, durationUs: 1_450_000 },
            { presetId: 'ttl_chapter_01', text: 'TOP #4 · TIẾT KIỆM 50% THỜI GIAN', startUs: 1_700_000, durationUs: 1_450_000 },
            { presetId: 'ttl_chapter_01', text: 'TOP #3 · TỰ ĐỘNG HÓA 1 CLICK', startUs: 3_300_000, durationUs: 1_450_000 },
            { presetId: 'ttl_chapter_01', text: 'TOP #2 · CHẤT LƯỢNG 4K 60FPS', startUs: 4_900_000, durationUs: 1_650_000 },
            { presetId: 'krk_hormozi', text: 'TOP #1 · QUÁN QUÂN KHÔNG ĐỐI THỦ', startUs: 6_700_000, durationUs: 2_200_000, karaoke: true },
        ],
        sfxEvents: [{ sfxId: 'sfx_bubble_pop', startUs: 1_600_000, volume: 0.8 }, { sfxId: 'sfx_bubble_pop', startUs: 3_200_000, volume: 0.8 }, { sfxId: 'sfx_bell_ding', startUs: 6_650_000, volume: 0.9 }],
    },
    {
        id: 'tpl_v7_daily_mini_film',
        name: 'Aesthetic Daily Mini-Film 24fps',
        category: 'vlog',
        categoryLabel: 'Vlog',
        aspectRatio: '16:9',
        bpm: 78,
        desc: 'Nhật ký ngày thường chất phim Kodak 2383 + tiêu đề nhẹ nhàng tinh tế',
        lutId: 'lut_kodak_2383',
        musicId: 'mus_lofi_rainy',
        previewGradient: 'linear-gradient(135deg, #1c1917, #78716c)',
        slots: [
            { id: 's1', label: 'Buổi Sáng Thức Dậy', durationUs: 2_800_000, kenBurnsZoom: true, vfxId: 'super8_grain' },
            { id: 's2', label: 'Pha Trà / Chuẩn Bị', durationUs: 2_600_000, transitionId: 'dissolve' },
            { id: 's3', label: 'Góc Làm Việc & Ánh Nắng', durationUs: 2_800_000, transitionId: 'dissolve', vfxId: 'halation' },
            { id: 's4', label: 'Hoàng Hôn Kết Ngày', durationUs: 3_000_000, transitionId: 'film_burn', animation: { out: 'fade_out' } },
        ],
        texts: [
            { presetId: 'ttl_minimal_quote', text: 'A QUIET DAY IN SAIGON', startUs: 400_000, durationUs: 2_400_000, y: 0.28 },
            { presetId: 'krk_liquid_glass', text: 'Chậm lại một nhịp để tận hưởng hiện tại.', startUs: 6_000_000, durationUs: 4_200_000, y: 0.3 },
        ],
    },
    {
        id: 'tpl_v7_wedding_travel_slowmo',
        name: 'Wedding & Travel Slow-Mo Điện Ảnh',
        category: 'travel',
        categoryLabel: 'Du Lịch',
        aspectRatio: '16:9',
        bpm: 82,
        desc: 'Slow-motion cảm xúc + chuyển cảnh ánh sáng Light Leak + màu phim ấm áp',
        lutId: 'lut_golden_hour',
        musicId: 'mus_cine_piano',
        previewGradient: 'linear-gradient(135deg, #451a03, #f59e0b)',
        slots: [
            { id: 's1', label: 'Cảnh Mở Đầu Toàn Cảnh', durationUs: 3_000_000, speedRate: 0.75, animation: { in: 'fade_in' } },
            { id: 's2', label: 'Khoảnh Khắc Cận Cảm Xúc', durationUs: 3_000_000, transitionId: 'light_leak', speedRate: 0.7, vfxId: 'dreamy' },
            { id: 's3', label: 'Chuyển Động Tự Do', durationUs: 2_800_000, transitionId: 'dissolve', kenBurnsZoom: true },
            { id: 's4', label: 'Kết Thúc Hoàng Hôn', durationUs: 3_200_000, transitionId: 'film_burn', animation: { out: 'fade_out' } },
        ],
        texts: [
            { presetId: 'ttl_cinematic_letter', text: 'FOREVER BEGINS HERE', startUs: 500_000, durationUs: 2_600_000 },
            { presetId: 'ttl_minimal_quote', text: 'MEMORIES CAPTURED IN MOTION', startUs: 8_800_000, durationUs: 2_800_000 },
        ],
    },
    {
        id: 'tpl_v7_fitness_drop_edit',
        name: 'Gym & Fitness Beat Drop Năng Lượng',
        category: 'beatsync',
        categoryLabel: 'Beat-Sync',
        aspectRatio: '9:16',
        bpm: 135,
        desc: 'Cắt nhanh theo tiếng trống Phonk 135 BPM + Speed Ramp cực gắt cho thể thao/gym',
        lutId: 'lut_cinestill_800t',
        musicId: 'mus_beat_drift135',
        previewGradient: 'linear-gradient(135deg, #09090b, #dc2626)',
        slots: [
            { id: 's1', label: 'Chuẩn Bị / Siết Cơ', durationUs: 1_600_000, animation: { in: 'zoom_in' } },
            { id: 's2', label: 'Build-up Nâng Tạ', durationUs: 1_200_000, transitionId: 'whip_up', speedMode: 'curve', speedPreset: 'montage' },
            { id: 's3', label: 'DROP #1 Bùng Nổ', durationUs: 1_400_000, transitionId: 'flash_white', animation: { in: 'zoom_slam', combo: 'beat_pulse' } },
            { id: 's4', label: 'DROP #2 Góc Cận', durationUs: 1_400_000, transitionId: 'whip_left', animation: { in: 'shake_in', combo: 'rock_vertical' } },
            { id: 's5', label: 'Kết Thúc Bản Lĩnh', durationUs: 1_800_000, transitionId: 'zoom_out', animation: { in: 'zoom_slam' } },
        ],
        texts: [
            { presetId: 'ttl_glitch_intro', text: 'NO EXCUSES · JUST RESULTS', startUs: 2_800_000, durationUs: 2_600_000 },
        ],
        sfxEvents: [{ sfxId: 'sfx_deep_whoosh', startUs: 2_750_000, volume: 0.9 }],
    },
    {
        id: 'tpl_v7_edu_explainer_pro',
        name: 'Giáo Dục & Kiến Thức 3 Phần Chuyên Nghiệp',
        category: 'talking_head',
        categoryLabel: 'Talking Head',
        aspectRatio: '16:9',
        bpm: 100,
        desc: 'Bố cục khóa học / YouTube giải thích rõ ràng: Đặt vấn đề → Minh họa → Tổng kết',
        lutId: 'lut_minimal_bright',
        musicId: 'mus_tech_studio',
        previewGradient: 'linear-gradient(135deg, #0f172a, #1d4ed8)',
        slots: [
            { id: 's1', label: 'Phần 1 · Đặt Vấn Đề', durationUs: 3_200_000, animation: { in: 'fade_in' } },
            { id: 's2', label: 'Phần 2 · Phân Tích & Minh Họa', durationUs: 4_000_000, transitionId: 'wipe_left' },
            { id: 's3', label: 'Phần 3 · Tóm Tắt & Áp Dụng', durationUs: 3_300_000, transitionId: 'dissolve' },
        ],
        texts: [
            { presetId: 'ttl_chapter_01', text: '01 · VẤN ĐỀ CỐT LÕI', startUs: 150_000, durationUs: 2_800_000 },
            { presetId: 'ttl_chapter_01', text: '02 · GIẢI PHÁP THỰC CHIẾN', startUs: 3_350_000, durationUs: 3_600_000 },
            { presetId: 'krk_liquid_glass', text: '03 · GHI NHỚ & HÀNH ĐỘNG NGAY', startUs: 7_400_000, durationUs: 2_900_000 },
        ],
        sfxEvents: [{ sfxId: 'sfx_crisp_click', startUs: 3_200_000, volume: 0.75 }, { sfxId: 'sfx_crisp_click', startUs: 7_200_000, volume: 0.75 }],
    },
    {
        id: 'tpl_v7_yt_shorts_hook_cta',
        name: 'YouTube Shorts Hook-Value-CTA Chuẩn',
        category: 'intro_outro',
        categoryLabel: 'Intro / Outro',
        aspectRatio: '9:16',
        bpm: 118,
        desc: 'Công thức giữ chân 3 giây đầu + nội dung cô đọng + nút Subscribe cuối clip',
        lutId: 'lut_seoul_pastel',
        musicId: 'mus_vlog_morning',
        previewGradient: 'linear-gradient(135deg, #111827, #2563eb)',
        slots: [
            { id: 's1', label: 'Hook 2.5s Kéo Người Xem', durationUs: 2_500_000, animation: { in: 'zoom_in' } },
            { id: 's2', label: 'Giá Trị Chính (Value)', durationUs: 3_500_000, transitionId: 'whip_left' },
            { id: 's3', label: 'Chốt CTA & Subscribe', durationUs: 2_500_000, transitionId: 'dissolve' },
        ],
        texts: [
            { presetId: 'krk_hormozi', text: '3 GIÂY THAY ĐỔI CÁCH BẠN DỰNG VIDEO', startUs: 100_000, durationUs: 2_300_000, karaoke: true },
            { presetId: 'krk_classic_pill', text: 'Tự động cắt, phụ đề & nhạc trong 1 click', startUs: 2_700_000, durationUs: 3_100_000 },
            { presetId: 'ttl_hook_hook', text: 'SUBSCRIBE ĐỂ XEM MẸO TIẾP THEO!', startUs: 6_100_000, durationUs: 2_200_000 },
        ],
        stickers: [{ presetId: 'stk_subscribe', startUs: 6_100_000, durationUs: 2_300_000, x: 0, y: 0.3, scale: 0.9 }],
        sfxEvents: [{ sfxId: 'sfx_fast_whoosh', startUs: 2_450_000, volume: 0.8 }, { sfxId: 'sfx_bell_ding', startUs: 6_100_000, volume: 0.85 }],
    },
    {
        id: 'tpl_v12_glowup_transform',
        name: 'Biến Hình Glow-Up 3-2-1 Drop',
        category: 'beatsync',
        categoryLabel: 'Beat-Sync & Velocity',
        aspectRatio: '9:16',
        bpm: 132,
        desc: 'Đếm nhịp biến hình siêu hút view: Trước biến hình → Flash Drop → Speed Ramp Bullet → Chốt thần thái',
        lutId: 'lut_seoul_pastel',
        musicId: 'mus_phonk_sigma',
        previewGradient: 'linear-gradient(135deg, #db2777, #7c3aed)',
        slots: [
            { id: 's1', label: 'Trước biến hình (Build-up)', durationUs: 1_600_000, speedMode: 'curve', speedPreset: 'flash_out', animation: { in: 'zoom_in', combo: 'handheld_float' } },
            { id: 's2', label: 'Khoảnh khắc Drop #1', durationUs: 1_100_000, transitionId: 'flash_white', speedMode: 'curve', speedPreset: 'bullet', vfxId: 'beat_pulse', animation: { in: 'zoom_slam', combo: 'beat_pulse' } },
            { id: 's3', label: 'Góc cận thần thái', durationUs: 1_100_000, transitionId: 'whip_up', speedMode: 'curve', speedPreset: 'montage', vfxId: 'chromatic', animation: { in: 'whip_left_in', combo: 'rock_vertical' } },
            { id: 's4', label: 'Chốt khung Glow-Up', durationUs: 1_800_000, transitionId: 'zoom_in', speedMode: 'curve', speedPreset: 'hero', animation: { in: 'zoom_slam', combo: 'ken_burns_in' } },
        ],
        texts: [
            { presetId: 'ttl_hook_hook', text: '3 · 2 · 1  LỘT XÁC!', startUs: 100_000, durationUs: 1_450_000, y: 0.3 },
            { presetId: 'krk_hormozi', text: 'GLOW UP PHIÊN BẢN ĐỈNH NHẤT 2026', startUs: 1_650_000, durationUs: 3_600_000, karaoke: true, y: 0.3 },
        ],
        sfxEvents: [
            { sfxId: 'sfx_cinema_riser', startUs: 850_000, volume: 0.85 },
            { sfxId: 'sfx_bass_drop', startUs: 1_600_000, volume: 0.95 },
            { sfxId: 'sfx_fast_whoosh', startUs: 2_650_000, volume: 0.8 },
        ],
    },
    {
        id: 'tpl_v12_food_review_viral',
        name: 'Review Quán Ngon & Đồ Ăn Viral',
        category: 'ecommerce',
        categoryLabel: 'TikTok Shop & Chốt Đơn',
        aspectRatio: '9:16',
        bpm: 118,
        desc: 'Màu đồ ăn căng mọng + Slow-mo Hero kéo phô mai/rót nước + Thẻ chấm điểm 5 Sao & Địa chỉ quán',
        lutId: 'lut_food_vibrant',
        musicId: 'mus_pop_summer',
        previewGradient: 'linear-gradient(135deg, #c2410c, #facc15)',
        slots: [
            { id: 's1', label: 'Mở màn món ngon nhất', durationUs: 1_700_000, speedMode: 'curve', speedPreset: 'hero', animation: { in: 'elastic_pop', combo: 'ken_burns_in' } },
            { id: 's2', label: 'Cận cảnh cắt / rưới sốt', durationUs: 1_600_000, transitionId: 'whip_left', speedMode: 'curve', speedPreset: 'montage', animation: { in: 'zoom_in', combo: 'handheld_float' } },
            { id: 's3', label: 'Không gian quán & menu', durationUs: 1_500_000, transitionId: 'whip_right', animation: { in: 'slide_up', combo: 'ken_burns_out' } },
            { id: 's4', label: 'Chốt chấm điểm & địa chỉ', durationUs: 2_000_000, transitionId: 'zoom_in', animation: { in: 'zoom_slam', combo: 'ken_burns_in' } },
        ],
        texts: [
            { presetId: 'krk_hormozi', text: 'QUÁN NGON PHẢI THỬ NGAY TUẦN NÀY', startUs: 120_000, durationUs: 2_900_000, karaoke: true },
            { presetId: 'soc_rating_5star', text: '9.8 / 10 ★★★★★ · ĐÁNG TIỀN!', startUs: 3_300_000, durationUs: 1_900_000 },
            { presetId: 'lt_location_pin', text: 'QUẬN 1 · SÀI GÒN · 10:00 – 22:00', startUs: 5_000_000, durationUs: 1_750_000 },
        ],
        stickers: [
            { presetId: 'stk_top1', startUs: 150_000, durationUs: 3_000_000, x: -0.28, y: -0.36, scale: 0.8 },
        ],
        sfxEvents: [
            { sfxId: 'sfx_fast_whoosh', startUs: 1_650_000, volume: 0.8 },
            { sfxId: 'sfx_bell_ding', startUs: 3_300_000, volume: 0.85 },
        ],
    },
    {
        id: 'tpl_v12_year_recap_memories',
        name: 'Nhìn Lại Hành Trình Recap (6 Cảnh)',
        category: 'slideshow',
        categoryLabel: 'Photo Dump & Lyrics',
        aspectRatio: '9:16',
        bpm: 94,
        desc: '6 khoảnh khắc đáng nhớ lướt mượt theo piano cảm xúc + hạt phim 8mm + phụ đề tâm sự',
        lutId: 'lut_kodak_2383',
        musicId: 'mus_cine_piano',
        previewGradient: 'linear-gradient(135deg, #1e293b, #f59e0b)',
        slots: [
            { id: 's1', label: 'Khởi đầu hành trình', durationUs: 1_400_000, vfxId: 'super8_grain', animation: { in: 'fade_in', combo: 'ken_burns_in' } },
            { id: 's2', label: 'Chuyến đi đáng nhớ', durationUs: 1_100_000, transitionId: 'light_leak', speedMode: 'curve', speedPreset: 'montage', animation: { combo: 'ken_burns_out' } },
            { id: 's3', label: 'Gặp gỡ những người thương', durationUs: 1_100_000, transitionId: 'dissolve', vfxId: 'halation', animation: { combo: 'ken_burns_in' } },
            { id: 's4', label: 'Cột mốc tự hào', durationUs: 1_100_000, transitionId: 'whip_left', speedMode: 'curve', speedPreset: 'hero', animation: { combo: 'handheld_float' } },
            { id: 's5', label: 'Buổi chiều bình yên', durationUs: 1_100_000, transitionId: 'film_burn', animation: { combo: 'ken_burns_out' } },
            { id: 's6', label: 'Sẵn sàng chương mới', durationUs: 1_700_000, transitionId: 'dissolve', vfxId: 'dreamy', animation: { combo: 'ken_burns_in', out: 'fade_out' } },
        ],
        texts: [
            { presetId: 'ttl_vlog_stamp', text: 'CHAPTER 2026 · RECAP', startUs: 150_000, durationUs: 2_300_000, y: 0.31 },
            { presetId: 'krk_liquid_glass', text: 'Cảm ơn tất cả những khoảnh khắc đã qua', startUs: 2_700_000, durationUs: 4_400_000, karaoke: true, y: 0.3 },
        ],
        stickers: [
            { presetId: 'ptc_golden_dust', startUs: 0, durationUs: 7_400_000, x: 0, y: 0, scale: 1 },
        ],
        sfxEvents: [
            { sfxId: 'sfx_camera_shutter', startUs: 1_380_000, volume: 0.78 },
            { sfxId: 'sfx_camera_shutter', startUs: 3_580_000, volume: 0.78 },
        ],
    },
    {
        id: 'tpl_v12_ootd_lookbook_split',
        name: 'OOTD Lookbook 4 Góc Sành Điệu',
        category: 'collage',
        categoryLabel: 'PiP & Ghép Khung',
        aspectRatio: '9:16',
        bpm: 124,
        desc: 'Trình diễn trang phục kiểu tạp chí: toàn thân → cận phụ kiện → chuyển góc Whip Zoom sắc nét',
        lutId: 'lut_creamy_peach',
        musicId: 'mus_pop_fashion',
        previewGradient: 'linear-gradient(135deg, #4c1d95, #f472b6)',
        slots: [
            { id: 's1', label: 'OOTD Toàn Thân', durationUs: 1_500_000, speedMode: 'curve', speedPreset: 'flash_in', animation: { in: 'zoom_in', combo: 'ken_burns_in' } },
            { id: 's2', label: 'Cận Chi Tiết Áo / Phụ Kiện', durationUs: 1_200_000, transitionId: 'whip_left', speedMode: 'curve', speedPreset: 'montage', animation: { in: 'whip_right_in', combo: 'handheld_float' } },
            { id: 's3', label: 'Góc Bước Đi Tự Tin', durationUs: 1_300_000, transitionId: 'flash_white', speedMode: 'curve', speedPreset: 'hero', animation: { in: 'zoom_slam', combo: 'ken_burns_out' } },
            { id: 's4', label: 'Chốt Dáng Tạp Chí', durationUs: 1_800_000, transitionId: 'zoom_in', vfxId: 'halation', animation: { in: 'elastic_pop', combo: 'ken_burns_in' } },
        ],
        texts: [
            { presetId: 'ttl_cinematic_letter', text: 'OOTD · LOOKBOOK', startUs: 120_000, durationUs: 2_300_000 },
            { presetId: 'krk_classic_pill', text: 'Minimal Chic · Phối Đồ Chuẩn Gu', startUs: 2_800_000, durationUs: 2_700_000, karaoke: true },
        ],
        stickers: [
            { presetId: 'stk_verified', startUs: 200_000, durationUs: 5_200_000, x: 0.32, y: -0.36, scale: 0.75 },
        ],
        sfxEvents: [
            { sfxId: 'sfx_camera_shutter', startUs: 1_480_000, volume: 0.82 },
            { sfxId: 'sfx_fast_whoosh', startUs: 2_650_000, volume: 0.85 },
        ],
    },
    {
        id: 'tpl_v12_kpi_founder_pitch',
        name: 'Báo Cáo KPI & Pitch Khởi Nghiệp',
        category: 'commercial',
        categoryLabel: 'Bán hàng & Review',
        aspectRatio: '16:9',
        bpm: 112,
        desc: 'Video thuyết trình startup & báo cáo tăng trưởng sạch đẹp chuẩn Apple Keynote với thẻ Glass',
        lutId: 'lut_minimal_bright',
        musicId: 'mus_tech_review',
        previewGradient: 'linear-gradient(135deg, #0f172a, #0284c7)',
        slots: [
            { id: 's1', label: 'Mở Màn Tầm Nhìn Sản Phẩm', durationUs: 2_200_000, animation: { in: 'fade_in', combo: 'ken_burns_in' } },
            { id: 's2', label: 'Demo Tính Năng Cốt Lõi', durationUs: 2_200_000, transitionId: 'whip_left', animation: { in: 'slide_up', combo: 'handheld_float' } },
            { id: 's3', label: 'Con Số Tăng Trưởng KPI', durationUs: 2_200_000, transitionId: 'zoom_in', animation: { in: 'zoom_in', combo: 'ken_burns_in' } },
            { id: 's4', label: 'Kêu Gọi Hợp Tác / CTA', durationUs: 2_400_000, transitionId: 'dissolve', animation: { in: 'fade_in', combo: 'ken_burns_out' } },
        ],
        texts: [
            { presetId: 'ttl_chapter_01', text: 'Q4 GROWTH REPORT · +320% ARR', startUs: 150_000, durationUs: 2_100_000, y: 0.28 },
            { presetId: 'krk_classic_pill', text: 'Tự động hóa quy trình · Hiệu suất x4', startUs: 2_400_000, durationUs: 2_100_000, y: 0.3 },
            { presetId: 'krk_liquid_glass', text: 'Sẵn sàng mở rộng quy mô toàn cầu', startUs: 4_700_000, durationUs: 3_800_000, karaoke: true, y: 0.3 },
        ],
        sfxEvents: [
            { sfxId: 'sfx_crisp_click', startUs: 2_180_000, volume: 0.8 },
            { sfxId: 'sfx_notif_chime', startUs: 4_400_000, volume: 0.85 },
        ],
    },
];

// Curated 48 flagship real templates spanning all 12 categories and aspect ratios (zero scraped web stubs).
export const FLAGSHIP_TEMPLATE_IDS: readonly string[] = [
    ...LINKED_STORIES.map(t => t.id),
    ...STORYBOARDS.map(t => t.id),
    // Beat-Sync & Velocity (6)
    'tpl_tiktok_beatsync',
    'tpl_velocity_edit',
    'tpl_v12_glowup_transform',
    'tpl_beatsync_phonk_nightclub',
    'tpl_v6_car_drift_edit',
    'tpl_v7_fitness_drop_edit',
    // TikTok Shop & E-Commerce (5)
    'tpl_v7_tiktok_shop_live',
    'tpl_v12_food_review_viral',
    'tpl_shop_unboxing_4k',
    'tpl_shop_cosmetic_glow',
    'tpl_shop_fashion_hauls',
    // Split Screen & Comparison (5)
    'tpl_split_top_bottom',
    'tpl_split_vs_battle',
    'tpl_split_three_strip',
    'tpl_v6_before_after_slider',
    'tpl_v7_before_after_wipe',
    // PiP & Collage (5)
    'tpl_v12_ootd_lookbook_split',
    'tpl_pip_podcast_circle',
    'tpl_collage_4grid_album',
    'tpl_pip_macbook_demo',
    'tpl_v6_scrapbook_collage',
    // Vlog & Aesthetic (5)
    'tpl_daily_vlog',
    'tpl_v7_cafe_food_aesthetic',
    'tpl_v7_daily_mini_film',
    'tpl_vlog_blur_frame_43',
    'tpl_vlog_90s_camcorder',
    // Talking Head & Podcast (5)
    'tpl_hormozi_viral',
    'tpl_v7_podcast_viral_split',
    'tpl_talking_news_breaking',
    'tpl_v7_top5_countdown',
    'tpl_v7_edu_explainer_pro',
    // Commercial & Review (4)
    'tpl_v7_ai_saas_launch',
    'tpl_v12_kpi_founder_pitch',
    'tpl_v7_realestate_luxury',
    'tpl_flash_sale_1_1',
    // Travel & Cinematic (4)
    'tpl_travel_cinema',
    'tpl_v7_wedding_travel_slowmo',
    'tpl_v6_film_roll_35mm',
    'tpl_v6_island_drone_4k',
    // Quotes & Lyric MV (2)
    'tpl_quote_midnight_lofi',
    'tpl_v6_lyric_mv_karaoke',
    // Photo Dump & Slideshow (3)
    'tpl_v12_year_recap_memories',
    'tpl_photo_dump_polaroid',
    'tpl_slideshow_wedding_gold',
    // Intro & Outro (2)
    'tpl_intro_youtube_pro',
    'tpl_v7_yt_shorts_hook_cta',
    // Gaming & Anime (2)
    'tpl_gaming_montage_rgb',
    'tpl_anime_amv_flash',
];

function defaultAnimationForSlot(tpl: VideoTemplatePreset, slot: TemplateSlotSpec, idx: number): ClipAnimationState | undefined {
    if (slot.animation) return slot.animation;
    // Keep mask/PiP overlays pinned to their layout coordinates unless they already specify an animation
    if (slot.trackRole === 'overlay' || slot.maskOverride) return undefined;
    if (tpl.id === 'tpl_vlog_90s_camcorder') {
        return { in: 'fade_in', inDurationUs: 240_000, combo: 'film_jitter' };
    }
    if (tpl.category === 'beatsync') {
        const ins: Array<ClipAnimationState['in']> = ['zoom_slam', 'whip_left_in', 'whip_right_in', 'shake_in'];
        const combos: Array<ClipAnimationState['combo']> = ['beat_pulse', 'rock_vertical', 'bounce_3d', 'whip_zoom_loop'];
        return { in: ins[idx % ins.length], inDurationUs: 260_000, combo: combos[idx % combos.length] };
    }
    if (tpl.category === 'gaming') {
        const ins: Array<ClipAnimationState['in']> = ['zoom_slam', 'glitch_in', 'shake_in', 'whip_left_in'];
        const combos: Array<ClipAnimationState['combo']> = ['bounce_3d', 'rock_horizontal', 'distort_swing', 'whip_zoom_loop'];
        return { in: ins[idx % ins.length], inDurationUs: 240_000, combo: combos[idx % combos.length] };
    }
    if (tpl.category === 'ecommerce' || tpl.category === 'commercial') {
        const ins: Array<ClipAnimationState['in']> = ['elastic_pop', 'zoom_in', 'slide_up', 'whip_right_in'];
        return { in: ins[idx % ins.length], inDurationUs: 320_000, combo: idx % 2 === 0 ? 'ken_burns_in' : 'handheld_float' };
    }
    if (tpl.category === 'intro_outro') {
        return { in: idx === 0 ? 'zoom_slam' : 'slide_up', inDurationUs: 350_000, combo: 'ken_burns_in' };
    }
    if (tpl.category === 'talking_head') {
        return { in: idx === 0 ? 'zoom_in' : 'slide_up', inDurationUs: 300_000, combo: 'handheld_float' };
    }
    if (tpl.category === 'slideshow') {
        const ins: Array<ClipAnimationState['in']> = ['fade_in', 'zoom_in', 'slide_left', 'bounce_in'];
        return { in: ins[idx % ins.length], inDurationUs: 360_000, combo: idx % 2 === 0 ? 'ken_burns_in' : 'ken_burns_out' };
    }
    return { in: idx === 0 ? 'fade_in' : 'zoom_in', inDurationUs: 380_000, combo: idx % 2 === 0 ? 'ken_burns_in' : 'handheld_float' };
}

const CANONICAL_CATEGORY_LABELS: Record<TemplateCategory, string> = {
    beatsync: 'Beat-Sync & Velocity',
    splitscreen: 'Chia Màn Hình & So Sánh',
    collage: 'PiP & Ghép Khung',
    ecommerce: 'TikTok Shop & Chốt Đơn',
    quotes: 'Quotes & Chữ Nghệ Thuật',
    vlog: 'Vlog & Aesthetic',
    talking_head: 'Talking Head & Podcast',
    commercial: 'Bán hàng & Review',
    travel: 'Du lịch & Cinematic',
    intro_outro: 'Intro & Outro',
    gaming: 'Gaming & Anime',
    slideshow: 'Photo Dump & Lyrics',
};

export function buildSpeedCurveForPreset(preset: NonNullable<TemplateSlotSpec['speedPreset']>): Array<{ position: number; speed: number }> {
    switch (preset) {
        case 'hero':
            return [
                { position: 0, speed: 1.0 },
                { position: 0.25, speed: 2.6 },
                { position: 0.55, speed: 0.42 },
                { position: 0.82, speed: 2.3 },
                { position: 1, speed: 1.0 },
            ];
        case 'bullet':
            return [
                { position: 0, speed: 3.0 },
                { position: 0.28, speed: 0.38 },
                { position: 0.72, speed: 0.45 },
                { position: 1, speed: 2.8 },
            ];
        case 'jump_cut':
            return [
                { position: 0, speed: 0.8 },
                { position: 0.25, speed: 2.6 },
                { position: 0.5, speed: 0.55 },
                { position: 0.75, speed: 2.6 },
                { position: 1, speed: 0.8 },
            ];
        case 'flash_in':
            return [
                { position: 0, speed: 3.2 },
                { position: 0.32, speed: 0.95 },
                { position: 1, speed: 0.85 },
            ];
        case 'flash_out':
            return [
                { position: 0, speed: 0.85 },
                { position: 0.68, speed: 1.0 },
                { position: 1, speed: 3.2 },
            ];
        case 'montage':
        default:
            return [
                { position: 0, speed: 2.4 },
                { position: 0.35, speed: 0.55 },
                { position: 0.72, speed: 0.75 },
                { position: 1, speed: 2.2 },
            ];
    }
}

function enrichFlagshipTemplate(tpl: VideoTemplatePreset): VideoTemplatePreset {
    const slots = tpl.slots.map((slot, idx) => {
        const anim = defaultAnimationForSlot(tpl, slot, idx);
        return anim ? { ...slot, animation: anim } : slot;
    });
    let sfxEvents = tpl.sfxEvents;
    if (!sfxEvents || sfxEvents.length === 0) {
        const mainSlots = slots.filter((s) => s.trackRole !== 'overlay');
        if (mainSlots.length >= 2) {
            const cutAt = mainSlots[0]!.durationUs;
            const sfxId = tpl.category === 'beatsync' || tpl.category === 'gaming' ? 'sfx_bass_drop' : 'sfx_fast_whoosh';
            sfxEvents = [{ sfxId, startUs: Math.max(0, cutAt - 120_000), volume: 0.72 }];
        }
    }
    return {
        ...tpl,
        sceneIds: tpl.sceneIds ?? TEMPLATE_SCENE_OVERRIDES[tpl.id],
        categoryLabel: CANONICAL_CATEGORY_LABELS[tpl.category] ?? tpl.categoryLabel,
        previewVideoUrl: `/template-previews/${tpl.id}.mp4`,
        previewPosterUrl: `/template-previews/${tpl.id}.webp`,
        slots,
        sfxEvents,
    };
}

const RAW_BY_ID = new Map<string, VideoTemplatePreset>(RAW_HANDCRAFTED_TEMPLATES.map((t) => [t.id, t]));

export const VIDEO_TEMPLATES_CATALOG: VideoTemplatePreset[] = FLAGSHIP_TEMPLATE_IDS
    .map((id) => RAW_BY_ID.get(id))
    .filter((t): t is VideoTemplatePreset => Boolean(t))
    .map(enrichFlagshipTemplate);
export const TEMPLATE_CATEGORIES: Array<{ id: TemplateCategory | 'all'; label: string }> = [
    { id: 'all', label: `Tất cả (${VIDEO_TEMPLATES_CATALOG.length})` },
    { id: 'beatsync', label: 'Beat-Sync & Velocity' },
    { id: 'splitscreen', label: 'Chia Màn Hình & So Sánh' },
    { id: 'collage', label: 'PiP & Ghép Khung' },
    { id: 'ecommerce', label: 'TikTok Shop & Chốt Đơn' },
    { id: 'quotes', label: 'Quotes & Chữ Nghệ Thuật' },
    { id: 'vlog', label: 'Vlog & Aesthetic' },
    { id: 'talking_head', label: 'Talking Head & Podcast' },
    { id: 'commercial', label: 'Bán hàng & Review' },
    { id: 'travel', label: 'Du lịch & Cinematic' },
    { id: 'intro_outro', label: 'Intro & Outro' },
    { id: 'gaming', label: 'Gaming & Anime' },
    { id: 'slideshow', label: 'Photo Dump & Lyrics' },
];
export const TEMPLATE_BY_ID: Record<string, VideoTemplatePreset> = Object.fromEntries(VIDEO_TEMPLATES_CATALOG.map((t) => [t.id, t]));
/**
 * Instantiate a complete ready-to-edit Project timeline from a VideoTemplatePreset + matched slot MediaAssets + optional music MediaAsset.
 */
export interface ApplyVideoTemplateOptions {
    slotSlipUs?: Record<number, number>;
    slotTransforms?: Record<number, { scale?: number; x?: number; y?: number; fillMode?: 'cover' | 'fit' }>;
    textOverrides?: Record<number, string>;
    textPositions?: Record<number, number>;
    sfxAssetsById?: Record<string, MediaAsset>;
    lutIntensity?: number;
    keepOriginalAudio?: boolean;
    musicVolume?: number;
    pacingScale?: number;
}

export function applyVideoTemplateToProject(baseProject: Project, template: VideoTemplatePreset, slotAssets: Array<MediaAsset | null>, musicAsset?: MediaAsset | null, opts?: ApplyVideoTemplateOptions): Project {
    const pacing = Math.max(0.6, Math.min(1.6, opts?.pacingScale ?? 1.0));
    const scaleTime = (us: number) => Math.max(150_000, Math.round(us / pacing));
    const scaleOffset = (us: number) => Math.max(0, Math.round(us / pacing));
    const lutIntensity = Math.max(0, Math.min(1, opts?.lutIntensity ?? 0.85));
    const keepOriginalAudio = opts?.keepOriginalAudio ?? true;
    const musicVolume = Math.max(0, Math.min(1.5, opts?.musicVolume ?? 0.72));
    const next = JSON.parse(JSON.stringify(baseProject));
    const fresh = createEmptyProject(baseProject.id, `${template.name}`);
    fresh.templateId = template.id;
    fresh.brandKitId = next.brandKitId ?? null;
    fresh.assets = { ...next.assets };
    fresh.luts = { ...(next.luts ?? {}) };
    const dims = ASPECT_RATIO_DIMENSIONS[template.aspectRatio];
    fresh.settings.aspectRatio = template.aspectRatio;
    fresh.settings.width = dims.width;
    fresh.settings.height = dims.height;
    if (template.canvasBackground) {
        fresh.settings.canvasBackground = template.canvasBackground;
    }
    const mainTrack = fresh.tracks.find((t: Track) => t.isMain) ?? fresh.tracks[0];
    const overlayTrack = fresh.tracks.find((t: Track) => t.type === 'overlay') ?? mainTrack;
    const textTrack = fresh.tracks.find((t: Track) => t.type === 'text') ?? fresh.tracks[0];
    const audioTrack = fresh.tracks.find((t: Track) => t.type === 'audio') ?? fresh.tracks[0];
    const effectTrack = fresh.tracks.find((t: Track) => t.type === 'effect') ?? fresh.tracks[0];
    const validFallbacks = slotAssets.filter((a) => Boolean(a));
    let mainCursorUs = 0;
    let maxTimelineUs = 0;
    template.slots.forEach((slot, idx) => {
        const asset = slotAssets[idx] ?? validFallbacks[idx % Math.max(1, validFallbacks.length)];
        if (!asset)
            return;
        fresh.assets[asset.id] = asset;
        const isOverlay = slot.trackRole === 'overlay';
        const targetTrack = isOverlay ? overlayTrack : mainTrack;
        const slotDurUs = scaleTime(slot.durationUs);
        const clipStartUs = isOverlay ? scaleOffset(slot.startUs ?? 0) : mainCursorUs;
        const clipId = `tpl_v_${idx}_${Date.now()}`;
        const vfx = slot.vfxId ? VFX_BY_ID[slot.vfxId] : undefined;
        const trans = slot.transitionId ? TRANSITION_BY_ID[slot.transitionId] : undefined;
        const cg = createDefaultColorGrade();
        cg.lutId = template.lutId;
        cg.lutName = template.lutId;
        cg.lutIntensity = lutIntensity;
        const speed = createDefaultSpeed();
        if (slot.speedMode === 'curve') {
            speed.mode = 'curve';
            const presetName = slot.speedPreset ?? 'montage';
            speed.presetName = presetName;
            speed.curvePoints = buildSpeedCurveForPreset(presetName);
        }
        else if (slot.speedRate) {
            speed.rate = slot.speedRate;
        }
        const keyframes: Clip['keyframes'] = slot.kenBurnsZoom
            ? {
                scaleX: [
                    { id: `kb1_${idx}`, timeUs: 0, value: 1.0, easing: [0.42, 0, 0.58, 1] },
                    { id: `kb2_${idx}`, timeUs: slotDurUs, value: 1.18, easing: [0.42, 0, 0.58, 1] },
                ],
                scaleY: [
                    { id: `kb3_${idx}`, timeUs: 0, value: 1.0, easing: [0.42, 0, 0.58, 1] },
                    { id: `kb4_${idx}`, timeUs: slotDurUs, value: 1.18, easing: [0.42, 0, 0.58, 1] },
                ],
            }
            : {};
        const requestedSlipUs = Math.max(0, opts?.slotSlipUs?.[idx] ?? 0);
        const maxSlipUs = asset.kind === 'image' ? 0 : Math.max(0, asset.durationUs - slotDurUs);
        const clampedSlipUs = Math.min(requestedSlipUs, maxSlipUs);
        const srcDur = asset.kind === 'image' ? slotDurUs : Math.min(Math.max(0, asset.durationUs - clampedSlipUs), slotDurUs);
        const slotCustomTf = opts?.slotTransforms?.[idx];
        const baseTransform = { ...createDefaultTransform(), fillMode: 'cover' as const, ...(slot.transformOverride ?? {}) };
        if (slotCustomTf) {
            if (typeof slotCustomTf.scale === 'number' && Number.isFinite(slotCustomTf.scale)) {
                const s = Math.max(0.5, Math.min(3.0, slotCustomTf.scale));
                baseTransform.scaleX = Number((baseTransform.scaleX * s).toFixed(4));
                baseTransform.scaleY = Number((baseTransform.scaleY * s).toFixed(4));
            }
            if (typeof slotCustomTf.x === 'number' && Number.isFinite(slotCustomTf.x)) {
                baseTransform.x = Math.max(-0.5, Math.min(0.5, baseTransform.x + slotCustomTf.x));
            }
            if (typeof slotCustomTf.y === 'number' && Number.isFinite(slotCustomTf.y)) {
                baseTransform.y = Math.max(-0.5, Math.min(0.5, baseTransform.y + slotCustomTf.y));
            }
            if (slotCustomTf.fillMode === 'cover' || slotCustomTf.fillMode === 'fit') {
                baseTransform.fillMode = slotCustomTf.fillMode;
            }
        }
        fresh.clips[clipId] = {
            id: clipId,
            trackId: targetTrack.id,
            assetId: asset.id,
            kind: asset.kind === 'image' ? 'image' : 'video',
            name: `${slot.label}`,
            timelineStartUs: clipStartUs,
            durationUs: slotDurUs,
            sourceStartUs: clampedSlipUs,
            sourceDurationUs: srcDur,
            locked: false,
            disabled: false,
            transform: baseTransform,
            colorGrade: cg,
            chromaKey: createDefaultChromaKey(),
            mask: { ...createDefaultMask(), ...(slot.maskOverride ?? {}) },
            speed,
            audio: isOverlay || !keepOriginalAudio ? { ...createDefaultAudioState(), muted: true, volume: 0 } : createDefaultAudioState(),
            keyframes,
            animation: slot.animation,
            transitionIn: trans
                ? { id: `tr_${idx}`, name: trans.name, type: trans.id, durationUs: Math.min(trans.defaultDurationUs, Math.round(slotDurUs * 0.45)) }
                : null,
            effects: vfx
                ? [
                    {
                        id: `fx_${idx}`,
                        name: vfx.name,
                        shaderId: vfx.id,
                        intensity: vfx.defaultIntensity,
                        speed: vfx.defaultSpeed,
                        scale: vfx.defaultScale,
                        enabled: true,
                    },
                ]
                : [],
            aiMattingEnabled: Boolean(vfx?.isBodyEffect),
            autoReframeEnabled: false,
            templateSlotIndex: idx,
            templateSlotLabel: slot.label,
        };
        if (!isOverlay) {
            mainCursorUs += slotDurUs;
        }
        maxTimelineUs = Math.max(maxTimelineUs, clipStartUs + slotDurUs);
    });
    // Add Template Text / Karaoke Overlays
    template.texts.forEach((ts, ti) => {
        const preset = TEXT_CATALOG.find((p) => p.id === ts.presetId) ?? TEXT_CATALOG[0];
        const finalText = opts?.textOverrides?.[ti]?.trim() ? opts.textOverrides[ti].trim() : ts.text;
        const style = buildTextStyleFromPreset(preset, finalText);
        const txtStartUs = scaleOffset(ts.startUs);
        const txtDurUs = scaleTime(ts.durationUs);
        if (ts.karaoke) {
            const rawWords = finalText.trim().split(/\s+/);
            const step = Math.floor(txtDurUs / Math.max(1, rawWords.length));
            style.karaokeEnabled = true;
            style.words = rawWords.map((w, wi) => ({
                text: w,
                startUs: txtStartUs + wi * step,
                endUs: wi === rawWords.length - 1 ? txtStartUs + txtDurUs : txtStartUs + (wi + 1) * step,
            }));
        }
        const id = `tpl_txt_${ti}_${Date.now()}`;
        const customTextY = opts?.textPositions?.[ti];
        const resolvedTextY = typeof customTextY === 'number' && Number.isFinite(customTextY)
            ? Math.max(-0.42, Math.min(0.42, customTextY))
            : (ts.y ?? preset.defaultY);
        fresh.clips[id] = {
            id,
            trackId: textTrack.id,
            assetId: null,
            kind: 'text',
            name: finalText.slice(0, 24),
            timelineStartUs: txtStartUs,
            durationUs: txtDurUs,
            sourceStartUs: 0,
            sourceDurationUs: txtDurUs,
            locked: false,
            disabled: false,
            transform: { ...createDefaultTransform(), y: resolvedTextY },
            colorGrade: createDefaultColorGrade(),
            chromaKey: createDefaultChromaKey(),
            mask: createDefaultMask(),
            speed: createDefaultSpeed(),
            audio: createDefaultAudioState(),
            keyframes: {},
            text: style,
            effects: [],
            aiMattingEnabled: false,
            autoReframeEnabled: false,
        };
    });
    // Add Template Stickers & Lottie Overlays
    (template.stickers ?? []).forEach((st, si) => {
        const preset = STICKERS_CATALOG.find((s) => s.id === st.presetId);
        if (!preset)
            return;
        const stkStartUs = scaleOffset(st.startUs);
        const stkDurUs = scaleTime(st.durationUs);
        const id = `tpl_stk_${si}_${Date.now()}`;
        fresh.clips[id] = {
            id,
            trackId: textTrack.id,
            assetId: null,
            kind: 'sticker',
            name: preset.name,
            timelineStartUs: stkStartUs,
            durationUs: stkDurUs,
            sourceStartUs: 0,
            sourceDurationUs: stkDurUs,
            locked: false,
            disabled: false,
            transform: {
                ...createDefaultTransform(),
                x: st.x ?? 0,
                y: st.y ?? 0,
                scaleX: st.scale ?? 1,
                scaleY: st.scale ?? 1,
            },
            colorGrade: createDefaultColorGrade(),
            chromaKey: createDefaultChromaKey(),
            mask: createDefaultMask(),
            speed: createDefaultSpeed(),
            audio: createDefaultAudioState(),
            keyframes: {},
            sticker: {
                presetId: preset.presetId,
                category: preset.category,
                name: preset.name,
                label: preset.label,
                primaryColor: preset.primaryColor,
                secondaryColor: preset.secondaryColor,
                particleType: preset.particleType ?? null,
                iconType: preset.iconType,
                imageFilename: preset.imageFilename,
                lottieJson: preset.lottieJson ?? null,
                lottieDurationSec: preset.lottieDurationSec,
            },
            effects: [],
            aiMattingEnabled: false,
            autoReframeEnabled: false,
        };
    });
    // Add Template Global Adjustment Layer if specified
    if (template.adjustmentGrade && maxTimelineUs > 0) {
        const adjId = `tpl_adj_${Date.now()}`;
        fresh.clips[adjId] = {
            id: adjId,
            trackId: effectTrack.id,
            assetId: null,
            kind: 'adjustment',
            name: 'Bộ Lọc Tổng (Template Grade)',
            timelineStartUs: 0,
            durationUs: maxTimelineUs,
            sourceStartUs: 0,
            sourceDurationUs: maxTimelineUs,
            locked: false,
            disabled: false,
            transform: createDefaultTransform(),
            colorGrade: { ...createDefaultColorGrade(), ...template.adjustmentGrade },
            chromaKey: createDefaultChromaKey(),
            mask: createDefaultMask(),
            speed: createDefaultSpeed(),
            audio: createDefaultAudioState(),
            keyframes: {},
            effects: [],
            aiMattingEnabled: false,
            autoReframeEnabled: false,
        };
    }
    // Add Template Sound Effects on a dedicated SFX track so they never overlap BGM on Audio / Music
    if (template.sfxEvents && opts?.sfxAssetsById) {
        const resolvedSfx = template.sfxEvents
            .map((ev, ei) => ({ ev, ei, sfxAsset: opts?.sfxAssetsById?.[ev.sfxId] }))
            .filter((item): item is { ev: TemplateSfxEventSpec; ei: number; sfxAsset: MediaAsset } => Boolean(item.sfxAsset));
        if (resolvedSfx.length > 0) {
            let sfxTrack = fresh.tracks.find((t: Track) => t.type === 'audio' && t.id !== audioTrack.id);
            if (!sfxTrack) {
                sfxTrack = {
                    id: 'track_sfx_1',
                    type: 'audio',
                    name: 'SFX / Hiệu ứng',
                    index: -1,
                    isMain: false,
                    magnetic: false,
                    muted: false,
                    solo: false,
                    hidden: false,
                    locked: false,
                    volume: 1,
                };
                fresh.tracks.push(sfxTrack);
            }
            resolvedSfx.forEach(({ ev, ei, sfxAsset }) => {
                const startUs = scaleOffset(ev.startUs);
                const lengthUs = Math.min(2_500_000, sfxAsset.durationUs || 1_200_000, maxTimelineUs - startUs);
                if (lengthUs <= 0) return;
                fresh.assets[sfxAsset.id] = sfxAsset;
                const sfxId = `tpl_sfx_${ei}_${Date.now()}`;
                fresh.clips[sfxId] = {
                    id: sfxId,
                    trackId: sfxTrack!.id,
                    assetId: sfxAsset.id,
                    kind: 'audio',
                    name: sfxAsset.name,
                    timelineStartUs: startUs,
                    durationUs: lengthUs,
                    sourceStartUs: 0,
                    sourceDurationUs: lengthUs,
                    locked: false,
                    disabled: false,
                    transform: createDefaultTransform(),
                    colorGrade: createDefaultColorGrade(),
                    chromaKey: createDefaultChromaKey(),
                    mask: createDefaultMask(),
                    speed: createDefaultSpeed(),
                    audio: { ...createDefaultAudioState(), volume: ev.volume ?? 0.85 },
                    keyframes: {},
                    effects: [],
                    aiMattingEnabled: false,
                    autoReframeEnabled: false,
                };
            });
        }
    }
    // Add Template Background Music + Beat Markers
    if (musicAsset) {
        fresh.assets[musicAsset.id] = musicAsset;
        const totalTimelineUs = maxTimelineUs || 4 * US_PER_SEC;
        const musClipId = `tpl_mus_${Date.now()}`;
        fresh.clips[musClipId] = {
            id: musClipId,
            trackId: audioTrack.id,
            assetId: musicAsset.id,
            kind: 'audio',
            name: musicAsset.name,
            timelineStartUs: 0,
            durationUs: Math.min(totalTimelineUs, musicAsset.durationUs),
            sourceStartUs: 0,
            sourceDurationUs: Math.min(totalTimelineUs, musicAsset.durationUs),
            locked: false,
            disabled: false,
            transform: createDefaultTransform(),
            colorGrade: createDefaultColorGrade(),
            chromaKey: createDefaultChromaKey(),
            mask: createDefaultMask(),
            speed: createDefaultSpeed(),
            audio: { ...createDefaultAudioState(), volume: musicVolume, fadeOutUs: 800_000, autoDucking: true },
            keyframes: {},
            effects: [],
            aiMattingEnabled: false,
            autoReframeEnabled: false,
        };
        (musicAsset.beatsUs ?? []).slice(0, 40).forEach((bUs, bi) => {
            if (bUs <= totalTimelineUs) {
                fresh.markers.push({ id: `tmk_${bi}`, timeUs: bUs, label: `Beat ${bi + 1}`, color: '#FFD60A', kind: 'beat' });
            }
        });
    }
    return fresh;
}

/** Portable recipes contain editing parameters only. Never resolve URLs or local file references from an import. */
export function isTemplateRecipe(value: unknown): value is VideoTemplatePreset {
    if (!value || typeof value !== 'object') return false;
    const t = value as VideoTemplatePreset;
    const str = (v:unknown, max=256) => typeof v === 'string' && v.length <= max;
    const inRange = (v:unknown,min:number,max:number) => typeof v === 'number' && Number.isFinite(v) && v>=min && v<=max;
    const time = (v:unknown) => inRange(v,0,3_600_000_000);
    const safeId = (v:unknown) => typeof v === 'string' && /^[a-zA-Z0-9_-]{1,128}$/.test(v) && !Object.hasOwn(Object.prototype,v);
    if (!safeId(t.id) || !/^tpl_(custom|user)_/.test(t.id) || !str(t.name) || !t.name.trim() ||
        !str(t.desc,4096) || !str(t.categoryLabel) || !Object.hasOwn(CANONICAL_CATEGORY_LABELS,t.category) ||
        !Object.hasOwn(ASPECT_RATIO_DIMENSIONS,t.aspectRatio) || !safeId(t.musicId) || !safeId(t.lutId) ||
        !inRange(t.bpm,1,500) || !str(t.previewGradient) || !/^linear-gradient\([#a-z0-9.,% ()-]+\)$/i.test(t.previewGradient) ||
        t.previewVideoUrl !== undefined || t.previewPosterUrl !== undefined) return false;
    const d=t.defaults;
    if (d!==undefined && (!d || !inRange(d.pacingScale,0.6,1.6) || !inRange(d.lutIntensity,0,1) ||
        !inRange(d.musicVolume,0,1.5) || typeof d.keepOriginalAudio!=='boolean')) return false;
    if (!Array.isArray(t.slots) || !t.slots.length || t.slots.length>100 ||
        !t.slots.every(s=>s && safeId(s.id) && str(s.label) && inRange(s.durationUs,1,3_600_000_000) &&
          time(s.startUs ?? 0) && inRange(s.speedRate ?? 1,0.01,100) &&
          (!s.speedPreset || ['montage','hero','bullet','jump_cut','flash_in','flash_out'].includes(s.speedPreset))) ||
        !Array.isArray(t.texts) || t.texts.length>64 || !t.texts.every(x=>x && str(x.text,4096) && safeId(x.presetId) &&
          time(x.startUs) && time(x.durationUs))) return false;
    if (t.sceneIds!==undefined && (!Array.isArray(t.sceneIds) || t.sceneIds.length>100 ||
        !t.sceneIds.every(id=>safeId(id) && id.startsWith('scene_')))) return false;
    if (t.sfxEvents!==undefined && (!Array.isArray(t.sfxEvents) || t.sfxEvents.length>64 ||
        !t.sfxEvents.every(s=>s && safeId(s.sfxId) && time(s.startUs) && inRange(s.volume ?? 1,0,5)))) return false;
    if (t.stickers!==undefined && (!Array.isArray(t.stickers) || t.stickers.length>64 ||
        !t.stickers.every(s=>s && safeId(s.presetId) && time(s.startUs) && time(s.durationUs)))) return false;
    function safeTree(item:unknown, depth:number):boolean {
        if (depth>7) return false;
        if (typeof item==='number') return Number.isFinite(item);
        if (item && typeof item==='object') return Object.entries(item).every(([key,v])=>
            !/^(?:__proto__|constructor|prototype)$|(?:url|path|src)$/i.test(key) && safeTree(v,depth+1));
        return true;
    }
    return safeTree(t,0);
}
