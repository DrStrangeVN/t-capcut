

import { CAPCUT_CLONED_LUTS } from './capcut-cloned-luts.js';

export type LutCategory = 'cinema' | 'log' | 'vlog' | 'moody' | 'vintage_anime';
export interface BuiltinLutPreset {
    id: string;
    title: string;
    category: LutCategory;
    categoryLabel: string;
    desc: string;
    defaultIntensity: number;
    previewGradient: string;
    filename: string;
}

export const LUTS_CATALOG: BuiltinLutPreset[] = [
    // Cinema (4)
    { id: 'lut_kodak_2383', title: 'Kodak 2383 Warm', category: 'cinema', categoryLabel: 'Điện ảnh', desc: 'Tương phản film rạp, highlight kem ấm & shadow xanh sâu', defaultIntensity: 0.85, previewGradient: 'linear-gradient(135deg, #164e63, #f59e0b)', filename: 'lut_kodak_2383.cube' },
    { id: 'lut_fuji_eterna', title: 'Fuji Eterna 250D', category: 'cinema', categoryLabel: 'Điện ảnh', desc: 'Màu phim Nhật dịu nhẹ, chuyển da tự nhiên', defaultIntensity: 0.85, previewGradient: 'linear-gradient(135deg, #065f46, #fcd34d)', filename: 'lut_fuji_eterna.cube' },
    { id: 'lut_cinestill_800t', title: 'CineStill 800T Night', category: 'cinema', categoryLabel: 'Điện ảnh', desc: 'Chuyên quay đêm Tungsten xanh lạnh & đèn neon ấm', defaultIntensity: 0.85, previewGradient: 'linear-gradient(135deg, #0f172a, #ef4444)', filename: 'lut_cinestill_800t.cube' },
    { id: 'lut_teal_orange', title: 'Teal & Orange Pro', category: 'cinema', categoryLabel: 'Điện ảnh', desc: 'Tách cam da người nổi bật trên nền xanh ngọc', defaultIntensity: 0.8, previewGradient: 'linear-gradient(135deg, #0e7490, #f97316)', filename: 'lut_teal_orange.cube' },
    // Camera Log (3)
    { id: 'lut_apple_log', title: 'Apple Log → Rec.709', category: 'log', categoryLabel: 'Camera Log', desc: 'Chuyển không gian màu phẳng iPhone Pro Apple Log về chuẩn', defaultIntensity: 1.0, previewGradient: 'linear-gradient(135deg, #334155, #38bdf8)', filename: 'lut_apple_log.cube' },
    { id: 'lut_sony_slog3', title: 'Sony S-Log3 → Rec.709', category: 'log', categoryLabel: 'Camera Log', desc: 'Khôi phục dải động chuẩn máy quay Sony Alpha / FX', defaultIntensity: 1.0, previewGradient: 'linear-gradient(135deg, #1e293b, #fbbf24)', filename: 'lut_sony_slog3.cube' },
    { id: 'lut_dji_dlogm', title: 'DJI D-Log M → Rec.709', category: 'log', categoryLabel: 'Camera Log', desc: 'Chuẩn màu cho DJI Pocket 3 / Mavic / Action', defaultIntensity: 1.0, previewGradient: 'linear-gradient(135deg, #14532d, #60a5fa)', filename: 'lut_dji_dlogm.cube' },
    // Vlog & Lifestyle (5)
    { id: 'lut_seoul_pastel', title: 'Seoul Pastel Clean', category: 'vlog', categoryLabel: 'Vlog & Beauty', desc: 'Trong trẻo sáng da Hàn Quốc cho Daily Vlog', defaultIntensity: 0.78, previewGradient: 'linear-gradient(135deg, #fbcfe8, #bae6fd)', filename: 'lut_seoul_pastel.cube' },
    { id: 'lut_golden_hour', title: 'Golden Hour Sunset', category: 'vlog', categoryLabel: 'Vlog & Beauty', desc: 'Nhuộm nắng chiều vàng mật ngọt ngào', defaultIntensity: 0.8, previewGradient: 'linear-gradient(135deg, #78350f, #fbbf24)', filename: 'lut_golden_hour.cube' },
    { id: 'lut_food_vibrant', title: 'Food & Coffee Vibrant', category: 'vlog', categoryLabel: 'Vlog & Beauty', desc: 'Tăng đỏ cam & xanh lá giúp món ăn bắt mắt', defaultIntensity: 0.8, previewGradient: 'linear-gradient(135deg, #991b1b, #22c55e)', filename: 'lut_food_vibrant.cube' },
    { id: 'lut_skin_glow', title: 'Natural Skin Glow', category: 'vlog', categoryLabel: 'Vlog & Beauty', desc: 'Sáng mịn tông da hồng hào cho Talking Head', defaultIntensity: 0.75, previewGradient: 'linear-gradient(135deg, #fecdd3, #fde68a)', filename: 'lut_skin_glow.cube' },
    { id: 'lut_minimal_bright', title: 'Minimal Bright Studio', category: 'vlog', categoryLabel: 'Vlog & Beauty', desc: 'Sạch sẽ, trắng trung tính cho Tech Review', defaultIntensity: 0.8, previewGradient: 'linear-gradient(135deg, #cbd5e1, #38bdf8)', filename: 'lut_minimal_bright.cube' },
    // Moody & Creative (4)
    { id: 'lut_tokyo_cyber', title: 'Tokyo Cyber Neon', category: 'moody', categoryLabel: 'Moody & Neon', desc: 'Tím magenta & xanh cyan đậm chất phố đêm Tokyo', defaultIntensity: 0.85, previewGradient: 'linear-gradient(135deg, #701a75, #06b6d4)', filename: 'lut_tokyo_cyber.cube' },
    { id: 'lut_nordic_cold', title: 'Nordic Cold Blue', category: 'moody', categoryLabel: 'Moody & Neon', desc: 'Xám xanh Bắc Âu tĩnh lặng, sang trọng', defaultIntensity: 0.82, previewGradient: 'linear-gradient(135deg, #0f172a, #7dd3fc)', filename: 'lut_nordic_cold.cube' },
    { id: 'lut_dark_forest', title: 'Dark Forest Moody', category: 'moody', categoryLabel: 'Moody & Neon', desc: 'Xanh rêu trầm & shadow tối sâu cho cảnh thiên nhiên', defaultIntensity: 0.82, previewGradient: 'linear-gradient(135deg, #052e16, #3f6212)', filename: 'lut_dark_forest.cube' },
    { id: 'lut_leica_bw', title: 'Leica Monochrom B&W', category: 'moody', categoryLabel: 'Moody & Neon', desc: 'Đen trắng độ tương phản cao chuẩn ống kính Leica', defaultIntensity: 1.0, previewGradient: 'linear-gradient(135deg, #09090b, #e4e4e7)', filename: 'lut_leica_bw.cube' },
    // v5.0 CapCut Color Suite (+20 = 36 total)
    { id: 'lut_hongkong_90s', title: 'Hong Kong 90s Wong Kar-Wai', category: 'vintage_anime', categoryLabel: 'Vintage & Anime', desc: 'Xanh lá neon mờ ảo cổ điển phim Vương Gia Vệ', defaultIntensity: 0.85, previewGradient: 'linear-gradient(135deg, #064e3b, #f59e0b)', filename: 'lut_hongkong_90s.cube' },
    { id: 'lut_oppenheimer', title: 'Oppenheimer IMAX Amber', category: 'cinema', categoryLabel: 'Điện ảnh', desc: 'Hổ phách sâu thẳm + đen dày chuẩn IMAX 70mm', defaultIntensity: 0.86, previewGradient: 'linear-gradient(135deg, #18181b, #ea580c)', filename: 'lut_oppenheimer.cube' },
    { id: 'lut_makoto_anime', title: 'Makoto Sky Anime Blue', category: 'vintage_anime', categoryLabel: 'Vintage & Anime', desc: 'Bầu trời xanh ngọc bích & mây hồng rực rỡ Anime', defaultIntensity: 0.82, previewGradient: 'linear-gradient(135deg, #0284c7, #f472b6)', filename: 'lut_makoto_anime.cube' },
    { id: 'lut_creamy_peach', title: 'Creamy Peach Korean', category: 'vlog', categoryLabel: 'Vlog & Beauty', desc: 'Da hồng đào kem mịn màng phong cách Hàn Quốc', defaultIntensity: 0.78, previewGradient: 'linear-gradient(135deg, #fecdd3, #fef08a)', filename: 'lut_creamy_peach.cube' },
    { id: 'lut_kodachrome_64', title: 'Kodachrome 64 Slide', category: 'vintage_anime', categoryLabel: 'Vintage & Anime', desc: 'Màu phim dương bản cổ điển thập niên 70 ấm rực', defaultIntensity: 0.85, previewGradient: 'linear-gradient(135deg, #7c2d12, #fde047)', filename: 'lut_kodachrome_64.cube' },
    { id: 'lut_ilford_hp5', title: 'Ilford HP5 Film B&W', category: 'vintage_anime', categoryLabel: 'Vintage & Anime', desc: 'Đen trắng phim nhựa mượt dải mid-tone xám bạc', defaultIntensity: 1.0, previewGradient: 'linear-gradient(135deg, #27272a, #d4d4d8)', filename: 'lut_ilford_hp5.cube' },
    { id: 'lut_maldives_teal', title: 'Maldives Tropical Aqua', category: 'vlog', categoryLabel: 'Vlog & Beauty', desc: 'Nước biển xanh ngọc bích nổi bật cho cảnh du lịch', defaultIntensity: 0.84, previewGradient: 'linear-gradient(135deg, #0e7490, #67e8f9)', filename: 'lut_maldives_teal.cube' },
    { id: 'lut_autumn_rust', title: 'Dalat Autumn Rust', category: 'cinema', categoryLabel: 'Điện ảnh', desc: 'Rừng thông nâu cam ấm áp phong cách thu Đà Lạt', defaultIntensity: 0.82, previewGradient: 'linear-gradient(135deg, #451a03, #fb923c)', filename: 'lut_autumn_rust.cube' },
    { id: 'lut_matrix_green', title: 'Matrix Sci-Fi Green', category: 'moody', categoryLabel: 'Moody & Neon', desc: 'Phủ xanh lục điện tử đậm chất Hacker & Sci-Fi', defaultIntensity: 0.85, previewGradient: 'linear-gradient(135deg, #022c22, #10b981)', filename: 'lut_matrix_green.cube' },
    { id: 'lut_blockbuster_gold', title: 'Hollywood Blockbuster', category: 'cinema', categoryLabel: 'Điện ảnh', desc: 'Shadow xanh thép & highlight vàng da rạp Hollywood', defaultIntensity: 0.85, previewGradient: 'linear-gradient(135deg, #0f172a, #f59e0b)', filename: 'lut_blockbuster_gold.cube' },
    { id: 'lut_canon_clog', title: 'Canon C-Log3 → Rec.709', category: 'log', categoryLabel: 'Camera Log', desc: 'Khôi phục màu da Canon mượt từ file Log3', defaultIntensity: 1.0, previewGradient: 'linear-gradient(135deg, #334155, #fb7185)', filename: 'lut_canon_clog.cube' },
    { id: 'lut_gopro_flat', title: 'GoPro Protune Flat → Vivid', category: 'log', categoryLabel: 'Camera Log', desc: 'Bung màu thể thao ngoài trời từ GoPro Flat Profile', defaultIntensity: 1.0, previewGradient: 'linear-gradient(135deg, #0369a1, #22c55e)', filename: 'lut_gopro_flat.cube' },
    { id: 'lut_street_noir', title: 'Night Street Neon Noir', category: 'moody', categoryLabel: 'Moody & Neon', desc: 'Phố đêm tương phản cao, nổi đèn bảng hiệu rực', defaultIntensity: 0.85, previewGradient: 'linear-gradient(135deg, #09090b, #ec4899)', filename: 'lut_street_noir.cube' },
    { id: 'lut_matcha_soft', title: 'Kyoto Matcha Calm', category: 'vlog', categoryLabel: 'Vlog & Beauty', desc: 'Tông xanh trà nhật thanh tao cho Cafe & Lifestyle', defaultIntensity: 0.78, previewGradient: 'linear-gradient(135deg, #14532d, #bbf7d0)', filename: 'lut_matcha_soft.cube' },
    { id: 'lut_lavender_haze', title: 'Lavender Twilight Dream', category: 'moody', categoryLabel: 'Moody & Neon', desc: 'Sắc tím hoàng hôn mơ màng cho Lyrics Video', defaultIntensity: 0.82, previewGradient: 'linear-gradient(135deg, #4c1d95, #f9a8d4)', filename: 'lut_lavender_haze.cube' },
    { id: 'lut_sepia_heritage', title: '1960s Sepia Heritage', category: 'vintage_anime', categoryLabel: 'Vintage & Anime', desc: 'Màu nâu cổ xưa phóng sự lịch sử / ký sự', defaultIntensity: 0.88, previewGradient: 'linear-gradient(135deg, #422006, #fde68a)', filename: 'lut_sepia_heritage.cube' },
    { id: 'lut_crisp_ecommerce', title: 'Shopee / TikTok Shop Crisp', category: 'vlog', categoryLabel: 'Vlog & Beauty', desc: 'Trắng sạch, sắc nét màu thật chuẩn livestream bán hàng', defaultIntensity: 0.85, previewGradient: 'linear-gradient(135deg, #e2e8f0, #0ea5e9)', filename: 'lut_crisp_ecommerce.cube' },
    { id: 'lut_blade_runner', title: 'Cyber Blade 2049 Orange', category: 'cinema', categoryLabel: 'Điện ảnh', desc: 'Sương cam sa mạc kết hợp xanh cyan tương lai', defaultIntensity: 0.88, previewGradient: 'linear-gradient(135deg, #9a3412, #22d3ee)', filename: 'lut_blade_runner.cube' },
    { id: 'lut_polaroid_600', title: 'Polaroid 600 Fade', category: 'vintage_anime', categoryLabel: 'Vintage & Anime', desc: 'Nâng điểm đen nhẹ màu kem cho ảnh kỷ niệm', defaultIntensity: 0.82, previewGradient: 'linear-gradient(135deg, #57534e, #fed7aa)', filename: 'lut_polaroid_600.cube' },
    { id: 'lut_cobalt_drama', title: 'Cobalt Blue Documentary', category: 'moody', categoryLabel: 'Moody & Neon', desc: 'Xanh coban lạnh sâu sắc cho phóng sự công nghệ', defaultIntensity: 0.85, previewGradient: 'linear-gradient(135deg, #172554, #38bdf8)', filename: 'lut_cobalt_drama.cube' },
    ...CAPCUT_CLONED_LUTS,
];
export const LUT_CATEGORIES: Array<{ id: LutCategory | 'all'; label: string }> = [
    { id: 'all', label: `Tất cả (${LUTS_CATALOG.length})` },
    { id: 'cinema', label: `Điện ảnh (${LUTS_CATALOG.filter((l) => l.category === 'cinema').length})` },
    { id: 'vlog', label: `Vlog & Đời sống (${LUTS_CATALOG.filter((l) => l.category === 'vlog').length})` },
    { id: 'vintage_anime', label: `Retro & CCD (${LUTS_CATALOG.filter((l) => l.category === 'vintage_anime').length})` },
    { id: 'moody', label: `Moody & Đêm (${LUTS_CATALOG.filter((l) => l.category === 'moody').length})` },
    { id: 'log', label: `Camera Log (${LUTS_CATALOG.filter((l) => l.category === 'log').length})` },
];
export const LUT_BY_ID: Record<string, BuiltinLutPreset> = Object.fromEntries(LUTS_CATALOG.map((l) => [l.id, l]));
