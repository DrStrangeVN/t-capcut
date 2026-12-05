import type { AspectRatioPreset, BlendMode } from '@t-capcut/schema';

export type StockCategory = 'intro' | 'background' | 'outro' | 'overlay' | 'solid';
export interface StockMediaPreset {
    id: string;
    name: string;
    category: StockCategory;
    categoryLabel: string;
    desc: string;
    durationSec: number;
    width: number;
    height: number;
    aspectRatio: Exclude<AspectRatioPreset, 'custom'>;
    blendMode?: BlendMode;
    previewGradient: string;
    filename: string;
}
export interface AestheticDemoScene {
    id: string;
    name: string;
    desc: string;
    durationSec: number;
    width: number;
    height: number;
    filename: string;
    previewGradient: string;
}

export const STOCK_CATEGORIES: Array<{ id: StockCategory | 'all'; label: string }> = [
    { id: 'all', label: 'Tất cả (32)' },
    { id: 'intro', label: 'Intro & Đếm ngược (6)' },
    { id: 'background', label: 'Nền Động Canvas (8)' },
    { id: 'outro', label: 'Màn Hình Kết Outro (6)' },
    { id: 'overlay', label: 'Phủ Hòa Trộn & Green Screen (8)' },
    { id: 'solid', label: 'Nền Tĩnh & Phông (4)' },
];
export const DEMO_SCENES_CATALOG: AestheticDemoScene[] = [
    { id: 'demo_cyber_city', name: 'Neon Cyber Grid Motion', desc: 'Cảnh chuyển động ánh tím cyan Cyberpunk 720p', durationSec: 5, width: 1280, height: 720, filename: 'demo_cyber_city.mp4', previewGradient: 'linear-gradient(135deg, #701a75, #06b6d4)' },
    { id: 'demo_golden_bokeh', name: 'Golden Sunset Waves', desc: 'Sóng ánh sáng hoàng hôn vàng rực rỡ 720p', durationSec: 5, width: 1280, height: 720, filename: 'demo_golden_bokeh.mp4', previewGradient: 'linear-gradient(135deg, #9a3412, #fbbf24)' },
    { id: 'demo_lofi_rain', name: 'Emerald Aurora Calm', desc: 'Cực quang xanh ngọc dịu nhẹ cho Vlog & Lyrics', durationSec: 5, width: 1280, height: 720, filename: 'demo_lofi_rain.mp4', previewGradient: 'linear-gradient(135deg, #064e3b, #38bdf8)' },
    { id: 'demo_minimal_studio', name: 'Tech Studio Velvet Plasma', desc: 'Nền ánh sáng studio hiện đại sạch cho Review', durationSec: 5, width: 1280, height: 720, filename: 'demo_minimal_studio.mp4', previewGradient: 'linear-gradient(135deg, #0f172a, #38bdf8)' },
    { id: 'demo_synthwave_grid', name: 'Retro Synthwave Pulse', desc: 'Nhịp màu retro 80s chuyển động theo phách', durationSec: 5, width: 1280, height: 720, filename: 'demo_synthwave_grid.mp4', previewGradient: 'linear-gradient(135deg, #be185d, #f59e0b)' },
    { id: 'demo_warm_coffee', name: 'Warm Caramel Abstract', desc: 'Dải lụa hổ phách ấm cho Food & Lifestyle', durationSec: 5, width: 1280, height: 720, filename: 'demo_warm_coffee.mp4', previewGradient: 'linear-gradient(135deg, #78350f, #fde68a)' },
];
export const STOCK_MEDIA_CATALOG: StockMediaPreset[] = [
    // Intro & Countdown (6)
    { id: 'stk_m_countdown_neon', name: 'Countdown 3-2-1 Neon Grid', category: 'intro', categoryLabel: 'Intro & Đếm ngược', desc: 'Clip nền đếm ngược mở màn bắt mắt 3 giây', durationSec: 3, width: 960, height: 540, aspectRatio: '16:9', previewGradient: 'linear-gradient(135deg, #09090b, #22d3ee)', filename: 'stock_intro_countdown.mp4' },
    { id: 'stk_m_film_leader', name: '35mm Film Leader Open', category: 'intro', categoryLabel: 'Intro & Đếm ngược', desc: 'Đầu cuộn phim cổ điển chuyển nhanh vào video', durationSec: 3, width: 960, height: 540, aspectRatio: '16:9', previewGradient: 'linear-gradient(135deg, #451a03, #d97706)', filename: 'stock_intro_leader.mp4' },
    { id: 'stk_m_rec_intro', name: 'Viewfinder REC Opener', category: 'intro', categoryLabel: 'Intro & Đếm ngược', desc: 'Mở đầu phong cách máy quay phóng sự', durationSec: 3, width: 960, height: 540, aspectRatio: '16:9', previewGradient: 'linear-gradient(135deg, #1e293b, #ef4444)', filename: 'stock_intro_rec.mp4' },
    { id: 'stk_m_glitch_open', name: 'Cyber Glitch TV Opener', category: 'intro', categoryLabel: 'Intro & Đếm ngược', desc: 'Nhiễu TV mở màn cho kênh công nghệ/game', durationSec: 3, width: 960, height: 540, aspectRatio: '16:9', previewGradient: 'linear-gradient(135deg, #312e81, #ec4899)', filename: 'stock_intro_glitch.mp4' },
    { id: 'stk_m_news_flash', name: 'Breaking News Red Sweep', category: 'intro', categoryLabel: 'Intro & Đếm ngược', desc: 'Nền tin nóng chuyển động đỏ đen ấn tượng', durationSec: 3, width: 960, height: 540, aspectRatio: '16:9', previewGradient: 'linear-gradient(135deg, #7f1d1d, #ef4444)', filename: 'stock_intro_news.mp4' },
    { id: 'stk_m_vertical_hook', name: 'Vertical Shorts 3s Opener', category: 'intro', categoryLabel: 'Intro & Đếm ngược', desc: 'Nền dọc 9:16 sáng chuyển động cho Hook mở đầu', durationSec: 3, width: 540, height: 960, aspectRatio: '9:16', previewGradient: 'linear-gradient(135deg, #4c1d95, #22d3ee)', filename: 'stock_intro_v916.mp4' },
    // Animated Canvas Backgrounds (8)
    { id: 'stk_m_bg_aurora', name: 'Aurora Liquid Mesh 9:16', category: 'background', categoryLabel: 'Nền Động Canvas', desc: 'Nền cực quang lơ lửng phía sau Video / Text', durationSec: 6, width: 540, height: 960, aspectRatio: '9:16', previewGradient: 'linear-gradient(135deg, #065f46, #22d3ee)', filename: 'stock_bg_aurora.mp4' },
    { id: 'stk_m_bg_stars', name: 'Night Starry Galaxy', category: 'background', categoryLabel: 'Nền Động Canvas', desc: 'Bầu trời đêm chuyển động êm làm nền Thơ / Quote', durationSec: 6, width: 540, height: 960, aspectRatio: '9:16', previewGradient: 'linear-gradient(135deg, #020617, #6366f1)', filename: 'stock_bg_stars.mp4' },
    { id: 'stk_m_bg_pastel', name: 'Pastel Dream Waves', category: 'background', categoryLabel: 'Nền Động Canvas', desc: 'Sóng gradient pastel ngọt ngào cho Lifestyle', durationSec: 6, width: 540, height: 960, aspectRatio: '9:16', previewGradient: 'linear-gradient(135deg, #fbcfe8, #bae6fd)', filename: 'stock_bg_pastel.mp4' },
    { id: 'stk_m_bg_matrix', name: 'Tech Cyan Grid Loop', category: 'background', categoryLabel: 'Nền Động Canvas', desc: 'Nền lưới không gian 3D công nghệ tương lai', durationSec: 6, width: 960, height: 540, aspectRatio: '16:9', previewGradient: 'linear-gradient(135deg, #083344, #0ea5e9)', filename: 'stock_bg_matrix.mp4' },
    { id: 'stk_m_bg_paper', name: 'Warm Cream Parchment Loop', category: 'background', categoryLabel: 'Nền Động Canvas', desc: 'Giấy kem ấm chuyển nhẹ cho kể chuyện / sách', durationSec: 6, width: 540, height: 960, aspectRatio: '9:16', previewGradient: 'linear-gradient(135deg, #78350f, #fde68a)', filename: 'stock_bg_paper.mp4' },
    { id: 'stk_m_bg_bokeh', name: 'Gold Bokeh Glow BG', category: 'background', categoryLabel: 'Nền Động Canvas', desc: 'Ánh sáng bokeh vàng ấm cho lễ hội / cuối năm', durationSec: 6, width: 960, height: 540, aspectRatio: '16:9', previewGradient: 'linear-gradient(135deg, #451a03, #facc15)', filename: 'stock_bg_bokeh.mp4' },
    { id: 'stk_m_bg_studio', name: 'Dark Spotlight Stage', category: 'background', categoryLabel: 'Nền Động Canvas', desc: 'Nền tối ánh đèn rọi giữa cho Talking Head', durationSec: 6, width: 960, height: 540, aspectRatio: '16:9', previewGradient: 'linear-gradient(135deg, #09090b, #334155)', filename: 'stock_bg_studio.mp4' },
    { id: 'stk_m_bg_neonflow', name: 'Magenta Cyan Flow 1:1', category: 'background', categoryLabel: 'Nền Động Canvas', desc: 'Nền vuông 1:1 rực rỡ cho quảng cáo sản phẩm', durationSec: 6, width: 640, height: 640, aspectRatio: '1:1', previewGradient: 'linear-gradient(135deg, #db2777, #22d3ee)', filename: 'stock_bg_neonflow.mp4' },
    // Outros (6)
    { id: 'stk_m_outro_yt', name: 'YouTube 2-Slot Endscreen', category: 'outro', categoryLabel: 'Màn Hình Kết', desc: 'Nền 16:9 đặt ở cuối video để gắn Thẻ Đề Xuất YouTube', durationSec: 5, width: 960, height: 540, aspectRatio: '16:9', previewGradient: 'linear-gradient(135deg, #0f172a, #ef4444)', filename: 'stock_outro_yt.mp4' },
    { id: 'stk_m_outro_follow', name: 'TikTok Follow Fade Out', category: 'outro', categoryLabel: 'Màn Hình Kết', desc: 'Nền dọc tối dần nhẹ nhàng kết video Shorts', durationSec: 4, width: 540, height: 960, aspectRatio: '9:16', previewGradient: 'linear-gradient(135deg, #18181b, #ec4899)', filename: 'stock_outro_follow.mp4' },
    { id: 'stk_m_outro_thanks', name: 'Warm Cinema Credits BG', category: 'outro', categoryLabel: 'Màn Hình Kết', desc: 'Màn kết ấm áp cho lời cảm ơn khán giả', durationSec: 5, width: 960, height: 540, aspectRatio: '16:9', previewGradient: 'linear-gradient(135deg, #14532d, #f59e0b)', filename: 'stock_outro_thanks.mp4' },
    { id: 'stk_m_outro_podcast', name: 'Podcast Ending Midnight', category: 'outro', categoryLabel: 'Màn Hình Kết', desc: 'Màn kết Podcast tông tím xanh sâu lắng', durationSec: 5, width: 540, height: 960, aspectRatio: '9:16', previewGradient: 'linear-gradient(135deg, #1e1b4b, #38bdf8)', filename: 'stock_outro_podcast.mp4' },
    { id: 'stk_m_outro_shop', name: 'E-Commerce CTA Backdrop', category: 'outro', categoryLabel: 'Màn Hình Kết', desc: 'Nền rực cam chốt đơn cuối clip bán hàng', durationSec: 4, width: 540, height: 960, aspectRatio: '9:16', previewGradient: 'linear-gradient(135deg, #ea580c, #facc15)', filename: 'stock_outro_shop.mp4' },
    { id: 'stk_m_outro_minimal', name: 'Clean White Fade Outro', category: 'outro', categoryLabel: 'Màn Hình Kết', desc: 'Màn kết tối giản trắng sáng thanh lịch', durationSec: 4, width: 960, height: 540, aspectRatio: '16:9', previewGradient: 'linear-gradient(135deg, #e2e8f0, #94a3b8)', filename: 'stock_outro_minimal.mp4' },
    // Blend / Green Screen Overlays (8)
    { id: 'stk_m_ovl_lightleak', name: 'Warm Light Leak Overlay', category: 'overlay', categoryLabel: 'Lớp Phủ Hòa Trộn', desc: 'Tự đặt blend Screen phủ tia nắng ấm lên video', durationSec: 5, width: 960, height: 540, aspectRatio: '16:9', blendMode: 'screen', previewGradient: 'linear-gradient(135deg, #000000, #f59e0b)', filename: 'stock_ovl_lightleak.mp4' },
    { id: 'stk_m_ovl_dust', name: '35mm Dust & Film Grain', category: 'overlay', categoryLabel: 'Lớp Phủ Hòa Trộn', desc: 'Hạt bụi phim cổ điển hòa trộn Screen mềm mại', durationSec: 5, width: 960, height: 540, aspectRatio: '16:9', blendMode: 'screen', previewGradient: 'linear-gradient(135deg, #09090b, #a16207)', filename: 'stock_ovl_dust.mp4' },
    { id: 'stk_m_ovl_vhs', name: 'VHS Noise Snow Overlay', category: 'overlay', categoryLabel: 'Lớp Phủ Hòa Trộn', desc: 'Lớp nhiễu sóng băng từ trộn Add/Screen', durationSec: 4, width: 960, height: 540, aspectRatio: '16:9', blendMode: 'screen', previewGradient: 'linear-gradient(135deg, #09090b, #22d3ee)', filename: 'stock_ovl_vhs.mp4' },
    { id: 'stk_m_ovl_snow', name: 'Winter Snow Particles Loop', category: 'overlay', categoryLabel: 'Lớp Phủ Hòa Trộn', desc: 'Hạt tuyết trắng trên nền đen trộn Screen', durationSec: 5, width: 540, height: 960, aspectRatio: '9:16', blendMode: 'screen', previewGradient: 'linear-gradient(135deg, #020617, #e0f2fe)', filename: 'stock_ovl_snow.mp4' },
    { id: 'stk_m_ovl_embers', name: 'Glowing Sparks Screen Matte', category: 'overlay', categoryLabel: 'Lớp Phủ Hòa Trộn', desc: 'Tia lửa vàng cam phủ lên video hành động', durationSec: 5, width: 960, height: 540, aspectRatio: '16:9', blendMode: 'screen', previewGradient: 'linear-gradient(135deg, #000000, #f97316)', filename: 'stock_ovl_embers.mp4' },
    { id: 'stk_m_ovl_flash', name: 'Beat Lens Flare Flash', category: 'overlay', categoryLabel: 'Lớp Phủ Hòa Trộn', desc: 'Chớp sáng anamorphic xanh tím phủ tại cao trào', durationSec: 3, width: 960, height: 540, aspectRatio: '16:9', blendMode: 'add', previewGradient: 'linear-gradient(135deg, #000000, #38bdf8)', filename: 'stock_ovl_flash.mp4' },
    { id: 'stk_m_ovl_hearts', name: 'Romantic Rose Glow Matte', category: 'overlay', categoryLabel: 'Lớp Phủ Hòa Trộn', desc: 'Quầng sáng hồng phấn phủ lãng mạn', durationSec: 5, width: 540, height: 960, aspectRatio: '9:16', blendMode: 'screen', previewGradient: 'linear-gradient(135deg, #09090b, #f472b6)', filename: 'stock_ovl_hearts.mp4' },
    { id: 'stk_m_ovl_greenscreen', name: 'Green Screen Chroma Plate', category: 'overlay', categoryLabel: 'Lớp Phủ Hòa Trộn', desc: 'Mẫu phông xanh chuẩn #00FF00 test Chroma Key & Eyedropper', durationSec: 4, width: 960, height: 540, aspectRatio: '16:9', previewGradient: 'linear-gradient(135deg, #16a34a, #22c55e)', filename: 'stock_ovl_green.mp4' },
    // Solid & Studio Cards (4)
    { id: 'stk_m_solid_black', name: 'Cinematic Black Card', category: 'solid', categoryLabel: 'Nền Tĩnh', desc: 'Khung đen thuần làm nền mở đầu / kết thúc', durationSec: 5, width: 960, height: 540, aspectRatio: '16:9', previewGradient: 'linear-gradient(135deg, #000000, #18181b)', filename: 'stock_solid_black.mp4' },
    { id: 'stk_m_solid_white', name: 'Studio White Card', category: 'solid', categoryLabel: 'Nền Tĩnh', desc: 'Nền trắng tinh cho Flash / Minimal Presentation', durationSec: 5, width: 960, height: 540, aspectRatio: '16:9', previewGradient: 'linear-gradient(135deg, #f8fafc, #e2e8f0)', filename: 'stock_solid_white.mp4' },
    { id: 'stk_m_solid_indigo', name: 'Tahoe Deep Obsidian Card', category: 'solid', categoryLabel: 'Nền Tĩnh', desc: 'Nền xanh đen obsidian cho Infographic & Tech', durationSec: 5, width: 540, height: 960, aspectRatio: '9:16', previewGradient: 'linear-gradient(135deg, #0f172a, #1e1b4b)', filename: 'stock_solid_indigo.mp4' },
    { id: 'stk_m_solid_beige', name: 'Minimal Cream Card', category: 'solid', categoryLabel: 'Nền Tĩnh', desc: 'Nền be kem dịu mắt cho Quotes & Thơ', durationSec: 5, width: 540, height: 960, aspectRatio: '9:16', previewGradient: 'linear-gradient(135deg, #fef3c7, #fde68a)', filename: 'stock_solid_beige.mp4' },
];
export const STOCK_BY_ID: Record<string, StockMediaPreset> = Object.fromEntries(STOCK_MEDIA_CATALOG.map((s) => [s.id, s]));
