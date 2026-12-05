import { ASPECT_RATIO_DIMENSIONS, US_PER_SEC, createDefaultAudioState, createDefaultChromaKey, createDefaultColorGrade, createDefaultMask, createDefaultSpeed, createDefaultTextStyle, createDefaultTransform, type AspectRatioPreset, type Clip, type MediaAsset, type Project, type TextStyleState, type Track, createEmptyProject } from '@t-capcut/schema';
import { STICKERS_CATALOG } from './stickers-catalog.js';
import { TEXT_CATALOG, buildTextStyleFromPreset } from './text-catalog.js';
import { TRANSITIONS_CATALOG } from './transitions-catalog.js';
import { CAPCUT_CLONED_TEXT_TEMPLATES } from './capcut-cloned-texts.js';

export type TextTemplateCategory = 'title_pack' | 'lower_third' | 'promo' | 'chapter' | 'social' | 'cinema';
export interface ComposedTextTemplate {
    id: string;
    name: string;
    category: TextTemplateCategory;
    categoryLabel: string;
    desc: string;
    titleText: string;
    subtitleText: string;
    accentBarColor: string;
    defaultY: number;
    style: Partial<TextStyleState>;
}
export type SubTemplateCategory = 'intro' | 'outro' | 'lower_third' | 'chapter' | 'cta' | 'compare';
export interface SubTemplateBlock {
    id: string;
    name: string;
    category: SubTemplateCategory;
    categoryLabel: string;
    desc: string;
    durationSec: number;
    accentColor: string;
    textTemplateId?: string;
    titleOverride?: string;
    subtitleOverride?: string;
    stickerId?: string;
    stickerPos?: {
        x: number;
        y: number;
        scale: number;
    };
    sfxId?: string;
    vfxId?: string;
}
export type AutoMontageStyle = 'velocity' | 'vlog' | 'cinematic' | 'polaroid' | 'commercial' | 'hypercut';
export interface AutoBeatMontageOptions {
    assets: MediaAsset[];
    musicAsset?: MediaAsset | null;
    style: AutoMontageStyle;
    aspectRatio?: Exclude<AspectRatioPreset, 'custom'>;
    beatsPerCut?: number;
    titleText?: string;
    lutId?: string | null;
}

export const TEXT_TEMPLATES_CATALOG: ComposedTextTemplate[] = [
    { id: 'ttpl_minimal_dual', name: 'Tiêu Đề Tối Giản Đôi', category: 'title_pack', categoryLabel: 'Tiêu Đề Đôi', desc: 'Chữ trắng sắc nét + phụ đề mảnh & thanh cyan', titleText: 'HÀNH TRÌNH ĐÀ LẠT', subtitleText: 'VLOG DU LỊCH · 4K 60FPS', accentBarColor: '#22d3ee', defaultY: 0, style: { fontSize: 64, fontWeight: 900, color: '#FFFFFF', strokeWidth: 0, glowColor: '#22d3ee', glowStrength: 10, animationIn: 'slide-up' } },
    { id: 'ttpl_editorial_serif', name: 'Tạp Chí Vogue Editorial', category: 'title_pack', categoryLabel: 'Tiêu Đề Đôi', desc: 'Font Serif thanh lịch + phụ đề giãn chữ rộng', titleText: 'AUTUMN LOOKBOOK', subtitleText: 'NEW COLLECTION · SAIGON 2026', accentBarColor: '#fde68a', defaultY: -0.05, style: { fontFamily: 'Georgia, serif', fontSize: 66, fontWeight: 700, italic: true, color: '#FEF3C7', letterSpacing: 4, strokeWidth: 0, animationIn: 'blur-in' } },
    { id: 'ttpl_cyber_hud', name: 'Cyberpunk Tech Header', category: 'title_pack', categoryLabel: 'Tiêu Đề Đôi', desc: 'Khung neon công nghệ + dòng mô tả monospace', titleText: 'AI VIDEO ENGINE V6', subtitleText: 'MCP PROTOCOL · HARDWARE ACCELERATED', accentBarColor: '#06b6d4', defaultY: -0.1, style: { fontSize: 60, fontWeight: 900, gradientColors: ['#67e8f9', '#818cf8'], strokeWidth: 2, strokeColor: '#020617', glowColor: '#22d3ee', glowStrength: 18, animationIn: 'glitch' } },
    { id: 'ttpl_bold_hook', name: 'Hook 3 Giây Viral', category: 'title_pack', categoryLabel: 'Tiêu Đề Đôi', desc: 'Tiêu đề vàng khối lớn + phụ đề trắng giữ chân', titleText: 'ĐỪNG BỎ LỠ BÍ KÍP NÀY', subtitleText: 'XEM HẾT 15 GIÂY ĐỂ BIẾT CÁCH LÀM', accentBarColor: '#facc15', defaultY: -0.18, style: { fontSize: 64, fontWeight: 900, color: '#FACC15', strokeColor: '#000000', strokeWidth: 6, extrudeDepth: 5, extrudeColor: '#000000', animationIn: 'zoom-slam' } },
    { id: 'ttpl_podcast_ep', name: 'Bìa Tập Podcast Studio', category: 'title_pack', categoryLabel: 'Tiêu Đề Đôi', desc: 'Tiêu đề tập + tên khách mời sạch sẽ', titleText: 'TẬP #24: TƯ DUY SÁNG TẠO', subtitleText: 'CÙNG KHÁCH MỜI ĐẶC BIỆT', accentBarColor: '#a78bfa', defaultY: 0.2, style: { fontSize: 52, fontWeight: 800, color: '#F8FAFC', backgroundColor: 'rgba(15, 23, 42, 0.78)', strokeWidth: 0, animationIn: 'slide-up' } },
    { id: 'ttpl_lt_host', name: 'Thẻ Giới Thiệu MC / Host', category: 'lower_third', categoryLabel: 'Giới Thiệu', desc: 'Tên nhân vật + chức danh có thanh dọc cyan', titleText: 'NGUYỄN MINH TRÍ', subtitleText: 'FOUNDER & CREATIVE DIRECTOR', accentBarColor: '#22d3ee', defaultY: 0.34, style: { fontSize: 44, fontWeight: 800, color: '#FFFFFF', backgroundColor: 'rgba(9, 13, 22, 0.8)', strokeWidth: 0, align: 'left', animationIn: 'slide-left' } },
    { id: 'ttpl_lt_guest', name: 'Thẻ Khách Mời Trắng Kính', category: 'lower_third', categoryLabel: 'Giới Thiệu', desc: 'Phong cách Apple Keynote sáng sang trọng', titleText: 'TRẦN LAN ANH', subtitleText: 'PRODUCT DESIGNER · STUDIO', accentBarColor: '#0ea5e9', defaultY: 0.34, style: { fontSize: 42, fontWeight: 800, color: '#0F172A', backgroundColor: 'rgba(248, 250, 252, 0.92)', strokeWidth: 0, align: 'left', animationIn: 'slide-up' } },
    { id: 'ttpl_lt_location', name: 'Thẻ Địa Điểm & Thời Gian', category: 'lower_third', categoryLabel: 'Giới Thiệu', desc: 'Gắn góc trên hiển thị địa điểm quay Vlog', titleText: 'HỘI AN, VIỆT NAM', subtitleText: '06:30 AM · GOLDEN HOUR', accentBarColor: '#f59e0b', defaultY: -0.34, style: { fontSize: 40, fontWeight: 800, color: '#FEF3C7', backgroundColor: 'rgba(15, 23, 42, 0.72)', strokeWidth: 0, animationIn: 'fade' } },
    { id: 'ttpl_lt_news', name: 'Bản Tin Truyền Hình Live', category: 'lower_third', categoryLabel: 'Giới Thiệu', desc: 'Dải tiêu đề bản tin đỏ trắng có phụ đề', titleText: 'CÔNG NGHỆ AI BÙNG NỔ 2026', subtitleText: 'TRỰC TIẾP TỪ SỰ KIỆN CÔNG NGHỆ', accentBarColor: '#ef4444', defaultY: 0.34, style: { fontSize: 44, fontWeight: 900, color: '#FFFFFF', badgeText: 'LIVE', backgroundColor: 'rgba(185, 28, 28, 0.92)', strokeWidth: 0, animationIn: 'slide-right' } },
    { id: 'ttpl_promo_flash', name: 'Thẻ Flash Sale Giảm Sốc', category: 'promo', categoryLabel: 'Bán Hàng', desc: 'Giá sốc + dòng mã giảm giá chốt đơn ngay', titleText: 'GIẢM SỐC 50% HÔM NAY', subtitleText: 'FREESHIP TOÀN QUỐC · MÃ: TCAP50', accentBarColor: '#f97316', defaultY: 0.24, style: { fontSize: 52, fontWeight: 900, color: '#FFFFFF', backgroundColor: 'rgba(234, 88, 12, 0.94)', strokeWidth: 2, strokeColor: '#431407', animationIn: 'zoom-slam', animationLoop: 'pulse' } },
    { id: 'ttpl_promo_spec', name: 'Thông Số Sản Phẩm Tech', category: 'promo', categoryLabel: 'Bán Hàng', desc: 'Nhấn mạnh thông số kỹ thuật chuẩn Review', titleText: 'CHIP M4 MAX · 120HZ OLED', subtitleText: 'PIN 22 GIỜ · SẠC NHANH 140W', accentBarColor: '#38bdf8', defaultY: 0.28, style: { fontSize: 46, fontWeight: 800, color: '#E0F2FE', backgroundColor: 'rgba(2, 6, 23, 0.85)', strokeWidth: 0, animationIn: 'slide-up' } },
    { id: 'ttpl_promo_price', name: 'Tag Giá Sang Trọng Gold', category: 'promo', categoryLabel: 'Bán Hàng', desc: 'Chữ vàng kim nổi bật cho mỹ phẩm/thời trang', titleText: 'CHỈ TỪ 299.000Đ', subtitleText: 'ƯU ĐÃI GIỚI HẠN 100 SUẤT ĐẦU TIÊN', accentBarColor: '#eab308', defaultY: 0.24, style: { fontSize: 58, fontWeight: 900, gradientColors: ['#fef08a', '#ca8a04'], strokeColor: '#422006', strokeWidth: 4, animationIn: 'pop' } },
    { id: 'ttpl_promo_review', name: 'Chấm Điểm 9.5/10 Review', category: 'promo', categoryLabel: 'Bán Hàng', desc: 'Khung tổng kết ưu điểm cuối video Review', titleText: 'ĐÁNH GIÁ: 9.5 / 10 ĐIỂM', subtitleText: 'ĐÁNG TIỀN NHẤT PHÂN KHÚC', accentBarColor: '#10b981', defaultY: 0.26, style: { fontSize: 48, fontWeight: 900, color: '#ECFDF5', backgroundColor: 'rgba(5, 150, 105, 0.9)', strokeWidth: 0, animationIn: 'pop' } },
    { id: 'ttpl_chap_01', name: 'Thẻ Chương 01 (Chapter)', category: 'chapter', categoryLabel: 'Chương', desc: 'Mở đầu phân đoạn rõ ràng cho YouTube/Khóa học', titleText: 'CHƯƠNG 01 · CHUẨN BỊ', subtitleText: 'NHỮNG CÔNG CỤ CẦN THIẾT TRƯỚC KHI QUAY', accentBarColor: '#6366f1', defaultY: 0, style: { fontSize: 58, fontWeight: 900, color: '#FFFFFF', strokeWidth: 0, backgroundColor: 'rgba(15, 23, 42, 0.82)', animationIn: 'slide-right' } },
    { id: 'ttpl_chap_step', name: 'Bước Thực Hiện Tutorial', category: 'chapter', categoryLabel: 'Chương', desc: 'Thẻ hướng dẫn từng bước gọn ở góc trên', titleText: 'BƯỚC 02 · CHỈNH MÀU LUT', subtitleText: 'CHỌN KODAK 2383 ĐỘ MẠNH 70%', accentBarColor: '#22d3ee', defaultY: -0.32, style: { fontSize: 42, fontWeight: 800, color: '#0F172A', backgroundColor: '#A5F3FC', strokeWidth: 0, animationIn: 'slide-left' } },
    { id: 'ttpl_chap_top3', name: 'Bảng Xếp Hạng TOP #1', category: 'chapter', categoryLabel: 'Chương', desc: 'Khung xếp hạng to rõ cho video Top List', titleText: 'TOP #1: QUÁN CAFE VIEW ĐỒI', subtitleText: 'ĐỊA ĐIỂM CHECK-IN HOT NHẤT TUẦN', accentBarColor: '#f43f5e', defaultY: -0.22, style: { fontSize: 56, fontWeight: 900, gradientColors: ['#fda4af', '#f43f5e'], strokeColor: '#000000', strokeWidth: 5, animationIn: 'zoom-slam' } },
    { id: 'ttpl_chap_quiz', name: 'Câu Hỏi Tương Tác Quiz', category: 'chapter', categoryLabel: 'Chương', desc: 'Gợi mở câu hỏi tăng bình luận giữ chân', titleText: 'BẠN CHỌN PHƯƠNG ÁN NÀO?', subtitleText: 'BÌNH LUẬN A HOẶC B BÊN DƯỚI NHÉ ↓', accentBarColor: '#facc15', defaultY: -0.24, style: { fontSize: 48, fontWeight: 900, color: '#FEF08A', backgroundColor: 'rgba(15, 23, 42, 0.84)', strokeWidth: 0, animationIn: 'pop' } },
    { id: 'ttpl_soc_subscribe', name: 'Kêu Gọi Đăng Ký Kênh', category: 'social', categoryLabel: 'Mạng Xã Hội', desc: 'Thanh CTA đăng ký & bật chuông cuối clip', titleText: 'FOLLOW & ĐĂNG KÝ KÊNH', subtitleText: 'RA VIDEO MỚI MỖI TỐI THỨ 3 & THỨ 6', accentBarColor: '#ef4444', defaultY: 0.3, style: { fontSize: 48, fontWeight: 900, color: '#FFFFFF', backgroundColor: 'rgba(220, 38, 38, 0.92)', strokeWidth: 0, animationIn: 'slide-up', animationLoop: 'pulse' } },
    { id: 'ttpl_soc_handle', name: 'Gắn Tài Khoản @Handle', category: 'social', categoryLabel: 'Mạng Xã Hội', desc: 'Nhãn tài khoản TikTok / Instagram / YouTube', titleText: '@TCAPCUT.STUDIO', subtitleText: 'TIKTOK · INSTAGRAM · YOUTUBE', accentBarColor: '#ec4899', defaultY: 0.34, style: { fontSize: 42, fontWeight: 800, color: '#FFFFFF', backgroundColor: 'rgba(17, 24, 39, 0.78)', strokeWidth: 0, animationIn: 'pop' } },
    { id: 'ttpl_soc_music', name: 'Thẻ Nhạc Đang Phát', category: 'social', categoryLabel: 'Mạng Xã Hội', desc: 'Hiển thị tên bài hát & nghệ sĩ ở góc', titleText: 'NOW PLAYING · MIDNIGHT LO-FI', subtitleText: 'T-CAPCUT ORIGINAL SOUNDTRACK', accentBarColor: '#34d399', defaultY: -0.35, style: { fontSize: 36, fontWeight: 700, color: '#ECFDF5', backgroundColor: 'rgba(6, 78, 59, 0.78)', strokeWidth: 0, animationIn: 'fade' } },
    { id: 'ttpl_soc_part2', name: 'Giữ Chân Xem Phần 2', category: 'social', categoryLabel: 'Mạng Xã Hội', desc: 'Thẻ cuối video kéo người xem qua tập tiếp', titleText: 'XEM TIẾP PHẦN 2 TRÊN KÊNH', subtitleText: 'LƯU VIDEO ĐỂ KHÔNG BỊ TRÔI NHÉ', accentBarColor: '#818cf8', defaultY: 0.28, style: { fontSize: 46, fontWeight: 800, color: '#FFFFFF', bubbleStyle: 'neon_box', backgroundColor: 'rgba(30, 27, 75, 0.88)', strokeWidth: 0, animationIn: 'pop' } },
    { id: 'ttpl_cine_trailer', name: 'Trailer Phim Bom Tấn', category: 'cinema', categoryLabel: 'Điện Ảnh', desc: 'Chữ giãn rộng + phụ đề công chiếu', titleText: 'THE NEXT HORIZON', subtitleText: 'A FILM BY T-CAPCUT STUDIO · 2026', accentBarColor: '#e2e8f0', defaultY: 0, style: { fontSize: 64, fontWeight: 700, letterSpacing: 9, gradientColors: ['#ffffff', '#94a3b8'], strokeWidth: 0, glowColor: '#ffffff', glowStrength: 12, animationIn: 'blur-in' } },
    { id: 'ttpl_cine_credit', name: 'Màn Cảm Ơn End Credits', category: 'cinema', categoryLabel: 'Điện Ảnh', desc: 'Khối credit cảm ơn cuối phim chuyên nghiệp', titleText: 'CẢM ƠN ĐÃ XEM HẾT VIDEO', subtitleText: 'DIRECTED & EDITED IN T-CAPCUT V6', accentBarColor: '#fbbf24', defaultY: 0, style: { fontFamily: 'Georgia, serif', fontSize: 54, fontWeight: 700, color: '#FEF3C7', strokeWidth: 0, animationIn: 'fade' } },
    { id: 'ttpl_cine_quote', name: 'Trích Dẫn Điện Ảnh', category: 'cinema', categoryLabel: 'Điện Ảnh', desc: 'Câu trích dẫn sâu sắc + tên tác giả phía dưới', titleText: '"Sáng tạo bắt đầu từ sự đơn giản."', subtitleText: '— STUDIO NOTEBOOK', accentBarColor: '#cbd5e1', defaultY: 0.05, style: { fontFamily: 'Georgia, serif', fontSize: 50, italic: true, color: '#F8FAFC', strokeWidth: 0, animationIn: 'fade' } },
    { id: 'ttpl_cine_doc', name: 'Chú Thích Phim Tài Liệu', category: 'cinema', categoryLabel: 'Điện Ảnh', desc: 'Hộp thông tin lịch sử / số liệu sắc nét', titleText: 'THÁNG 11 · NĂM 2026', subtitleText: 'DỮ LIỆU GHI NHẬN TẠI HIỆN TRƯỜNG', accentBarColor: '#f59e0b', defaultY: 0.32, style: { fontFamily: '"SF Mono", ui-monospace, monospace', fontSize: 40, fontWeight: 700, color: '#FEF08A', backgroundColor: 'rgba(15, 23, 42, 0.85)', strokeWidth: 0, animationIn: 'typewriter' } },
    // v7.0.0 Additions (5)
    { id: 'ttpl_v7_glass_pill', name: 'Thẻ Kính Liquid Glass', category: 'title_pack', categoryLabel: 'Tiêu Đề Đôi', desc: 'Nền kính mờ chuẩn macOS Tahoe 26, cực dễ đọc tiếng Việt', titleText: 'THIẾT KẾ TỐI GIẢN', subtitleText: 'LIQUID GLASS · T-CAPCUT V7', accentBarColor: '#0A84FF', defaultY: 0, style: { fontSize: 56, fontWeight: 800, color: '#FFFFFF', backgroundColor: 'rgba(18, 22, 34, 0.76)', backgroundRadius: 16, backgroundPadding: 18, strokeWidth: 0, lineHeight: 1.35, animationIn: 'slide-up' } },
    { id: 'ttpl_v7_price_drop', name: 'Thẻ Giảm Giá Sốc Độc Quyền', category: 'promo', categoryLabel: 'Bán Hàng', desc: 'Tạo cảm giác khan hiếm chuyển đổi đơn hàng cao', titleText: 'GIẢM NGAY 40% · CHỈ 24H', subtitleText: 'NHẬP MÃ VIP40 TẠI GIỎ HÀNG', accentBarColor: '#ef4444', defaultY: 0.24, style: { fontSize: 50, fontWeight: 900, color: '#FFFFFF', backgroundColor: 'rgba(220, 38, 38, 0.94)', backgroundRadius: 12, strokeWidth: 0, lineHeight: 1.35, animationIn: 'zoom-slam' } },
    { id: 'ttpl_v7_speaker_clean', name: 'Diễn Giả Tối Giản Studio', category: 'lower_third', categoryLabel: 'Giới Thiệu', desc: 'Thẻ tên mảnh gọn góc dưới trái chuẩn phỏng vấn/podcast', titleText: 'VŨ ĐÌNH TRÍ', subtitleText: 'PRODUCT ARCHITECT · STUDIO', accentBarColor: '#0A84FF', defaultY: 0.34, style: { fontSize: 40, fontWeight: 800, color: '#F8FAFC', backgroundColor: 'rgba(16, 18, 23, 0.88)', strokeWidth: 0, align: 'left', lineHeight: 1.35, animationIn: 'slide-left' } },
    { id: 'ttpl_v7_countdown_slate', name: 'Đếm Ngược 3 · 2 · 1 Sẵn Sàng', category: 'chapter', categoryLabel: 'Chương', desc: 'Mở màn nhanh gọn trước cảnh cao trào hoặc demo', titleText: '3 · 2 · 1 · BẮT ĐẦU', subtitleText: 'XEM KẾT QUẢ BẤT NGỜ NGAY SAU ĐÂY', accentBarColor: '#f59e0b', defaultY: 0, style: { fontSize: 66, fontWeight: 900, color: '#FFFFFF', strokeColor: '#090D16', strokeWidth: 5, lineHeight: 1.3, animationIn: 'zoom-slam' } },
    { id: 'ttpl_v7_quote_glass', name: 'Thẻ Trích Dẫn Chuyên Gia', category: 'cinema', categoryLabel: 'Điện Ảnh', desc: 'Trích dẫn tinh gọn cho video kiến thức & chia sẻ tư duy', titleText: '"Tốc độ tạo nên lợi thế cạnh tranh."', subtitleText: '— GHI CHÚ CHIẾN LƯỢC', accentBarColor: '#38bdf8', defaultY: 0.04, style: { fontSize: 46, fontWeight: 700, italic: true, color: '#F3F5F9', backgroundColor: 'rgba(16, 18, 23, 0.78)', backgroundRadius: 14, strokeWidth: 0, lineHeight: 1.4, animationIn: 'fade' } },
    ...CAPCUT_CLONED_TEXT_TEMPLATES,
];
export const TEXT_TEMPLATE_CATEGORIES: Array<{ id: TextTemplateCategory | 'all'; label: string }> = [
    { id: 'all', label: `Tất cả Mẫu Chữ (${TEXT_TEMPLATES_CATALOG.length})` },
    { id: 'title_pack', label: `Tiêu Đề Đôi (${TEXT_TEMPLATES_CATALOG.filter((t) => t.category === 'title_pack').length})` },
    { id: 'lower_third', label: `Giới Thiệu (${TEXT_TEMPLATES_CATALOG.filter((t) => t.category === 'lower_third').length})` },
    { id: 'promo', label: `Bán Hàng & Sale (${TEXT_TEMPLATES_CATALOG.filter((t) => t.category === 'promo').length})` },
    { id: 'chapter', label: `Chương (${TEXT_TEMPLATES_CATALOG.filter((t) => t.category === 'chapter').length})` },
    { id: 'social', label: `Mạng Xã Hội (${TEXT_TEMPLATES_CATALOG.filter((t) => t.category === 'social').length})` },
    { id: 'cinema', label: `Điện Ảnh (${TEXT_TEMPLATES_CATALOG.filter((t) => t.category === 'cinema').length})` },
];
export function buildComposedTextStyle(tpl: ComposedTextTemplate, titleOverride?: string, subtitleOverride?: string): TextStyleState {
    return {
        ...createDefaultTextStyle(titleOverride ?? tpl.titleText),
        ...tpl.style,
        text: titleOverride ?? tpl.titleText,
        subtitleText: subtitleOverride ?? tpl.subtitleText,
        accentBarColor: tpl.accentBarColor,
        templateId: tpl.id,
    };
}
export const SUB_TEMPLATE_CATEGORIES: Array<{ id: SubTemplateCategory | 'all'; label: string }> = [
    { id: 'all', label: 'Tất cả Khối Chèn (32)' },
    { id: 'intro', label: 'Mở Đầu Intro (6)' },
    { id: 'outro', label: 'Kết Thúc Outro (6)' },
    { id: 'lower_third', label: 'Giới Thiệu Tên (5)' },
    { id: 'chapter', label: 'Chuyển Chương (5)' },
    { id: 'cta', label: 'Kêu Gọi CTA / Shop (5)' },
    { id: 'compare', label: 'So Sánh / Nhấn Mạnh (5)' },
];
export const SUB_TEMPLATES_CATALOG: SubTemplateBlock[] = [
    // Intro (4)
    { id: 'sub_intro_minimal', name: 'Intro Tiêu Đề Tối Giản', category: 'intro', categoryLabel: 'Intro', desc: 'Tiêu đề đôi sạch sẽ + âm gió nhẹ 3 giây', durationSec: 3, accentColor: '#22d3ee', textTemplateId: 'ttpl_minimal_dual', sfxId: 'sfx_air_pass' },
    { id: 'sub_intro_hook_slam', name: 'Hook Viral 3 Giây Bùng Nổ', category: 'intro', categoryLabel: 'Intro', desc: 'Chữ 3D đập mạnh + bass boom kéo view ngay', durationSec: 2.8, accentColor: '#facc15', textTemplateId: 'ttpl_bold_hook', stickerId: 'stk_hot', stickerPos: { x: 0.34, y: -0.32, scale: 0.78 }, sfxId: 'sfx_sub_boom' },
    { id: 'sub_intro_cyber', name: 'Intro Công Nghệ Cyberpunk', category: 'intro', categoryLabel: 'Intro', desc: 'Tiêu đề glitch neon + hiệu ứng tách kênh nhẹ', durationSec: 3.2, accentColor: '#06b6d4', textTemplateId: 'ttpl_cyber_hud', sfxId: 'sfx_glitch_sweep', vfxId: 'beat_rgb_split' },
    { id: 'sub_intro_cinema', name: 'Intro Trailer Điện Ảnh', category: 'intro', categoryLabel: 'Intro', desc: 'Chữ giãn rộng điện ảnh + Braam trailer trầm hùng', durationSec: 3.8, accentColor: '#94a3b8', textTemplateId: 'ttpl_cine_trailer', sfxId: 'sfx_cine_braam' },
    // Outro (4)
    { id: 'sub_outro_subscribe', name: 'Outro Kêu Gọi Subscribe', category: 'outro', categoryLabel: 'Outro', desc: 'Thẻ đăng ký kênh đỏ + chuông thông báo + âm pop', durationSec: 4, accentColor: '#ef4444', textTemplateId: 'ttpl_soc_subscribe', stickerId: 'stk_subscribe', stickerPos: { x: 0, y: 0.08, scale: 1.0 }, sfxId: 'sfx_bell_ding' },
    { id: 'sub_outro_credits', name: 'Outro Cảm Ơn Điện Ảnh', category: 'outro', categoryLabel: 'Outro', desc: 'Lời cảm ơn Serif ấm áp + hạt bụi sáng nhẹ', durationSec: 4.5, accentColor: '#fbbf24', textTemplateId: 'ttpl_cine_credit', stickerId: 'ptc_bokeh', stickerPos: { x: 0, y: 0, scale: 1.0 } },
    { id: 'sub_outro_part2', name: 'Outro Hẹn Tập Sau (Part 2)', category: 'outro', categoryLabel: 'Outro', desc: 'Khung neon giữ chân người xem sang phần 2', durationSec: 3.5, accentColor: '#818cf8', textTemplateId: 'ttpl_soc_part2', sfxId: 'sfx_notif_chime' },
    { id: 'sub_outro_handle', name: 'Outro Gắn Kênh Social', category: 'outro', categoryLabel: 'Outro', desc: 'Hiển thị @handle đẹp mắt kèm hiệu ứng lấp lánh', durationSec: 3.5, accentColor: '#ec4899', textTemplateId: 'ttpl_soc_handle', sfxId: 'sfx_sparkle_magic' },
    // Lower Thirds (4)
    { id: 'sub_lt_speaker', name: 'Thẻ Tên Diễn Giả / MC', category: 'lower_third', categoryLabel: 'Giới Thiệu', desc: 'Góc dưới bên trái giới thiệu tên & chức vụ', durationSec: 3.5, accentColor: '#22d3ee', textTemplateId: 'ttpl_lt_host', sfxId: 'sfx_swoosh_soft' },
    { id: 'sub_lt_apple_light', name: 'Thẻ Tên Kính Sáng Keynote', category: 'lower_third', categoryLabel: 'Giới Thiệu', desc: 'Nền trắng thanh lịch chuẩn bài giảng/review', durationSec: 3.5, accentColor: '#0ea5e9', textTemplateId: 'ttpl_lt_guest', sfxId: 'sfx_crisp_click' },
    { id: 'sub_lt_location', name: 'Thẻ Địa Điểm & Giờ Quay', category: 'lower_third', categoryLabel: 'Giới Thiệu', desc: 'Góc trên màn hình cho Travel Vlog', durationSec: 3.5, accentColor: '#f59e0b', textTemplateId: 'ttpl_lt_location' },
    { id: 'sub_lt_breaking', name: 'Thanh Tin Nóng Breaking', category: 'lower_third', categoryLabel: 'Giới Thiệu', desc: 'Băng rôn đỏ trắng LIVE cho video tin tức', durationSec: 3.5, accentColor: '#ef4444', textTemplateId: 'ttpl_lt_news', sfxId: 'sfx_punch_hit' },
    // Chapters (4)
    { id: 'sub_chap_01', name: 'Mở Chương 01 (YouTube)', category: 'chapter', categoryLabel: 'Chương', desc: 'Thẻ chuyển mục rõ ràng cho video dài', durationSec: 3, accentColor: '#6366f1', textTemplateId: 'ttpl_chap_01', sfxId: 'sfx_page_flip' },
    { id: 'sub_chap_step', name: 'Thẻ Bước Hướng Dẫn', category: 'chapter', categoryLabel: 'Chương', desc: 'Đánh số bước thực hành ở góc trên', durationSec: 3.5, accentColor: '#22d3ee', textTemplateId: 'ttpl_chap_step', sfxId: 'sfx_bubble_pop' },
    { id: 'sub_chap_top1', name: 'Thẻ Xếp Hạng TOP #1', category: 'chapter', categoryLabel: 'Chương', desc: 'Nhấn mạnh vị trí Top #1 kèm âm ăn mừng', durationSec: 3, accentColor: '#f43f5e', textTemplateId: 'ttpl_chap_top3', sfxId: 'sfx_tada_chord' },
    { id: 'sub_chap_doc', name: 'Mốc Thời Gian Phim Tài Liệu', category: 'chapter', categoryLabel: 'Chương', desc: 'Chữ đánh máy kèm tiếng gõ phím sắc nét', durationSec: 3.5, accentColor: '#f59e0b', textTemplateId: 'ttpl_cine_doc', sfxId: 'sfx_keyboard_type' },
    // CTA / Shop (4)
    { id: 'sub_cta_flashsale', name: 'Banner Flash Sale Chốt Đơn', category: 'cta', categoryLabel: 'CTA / Shop', desc: 'Khung cam giảm giá + giỏ hàng + tiếng tiền vàng', durationSec: 3.5, accentColor: '#f97316', textTemplateId: 'ttpl_promo_flash', stickerId: 'stk_shopee_bag', stickerPos: { x: -0.32, y: 0.34, scale: 0.8 }, sfxId: 'sfx_cash_ding' },
    { id: 'sub_cta_price_gold', name: 'Tag Giá Vàng Sang Trọng', category: 'cta', categoryLabel: 'CTA / Shop', desc: 'Hiện giá ưu đãi kèm ánh sáng lấp lánh', durationSec: 3.5, accentColor: '#eab308', textTemplateId: 'ttpl_promo_price', sfxId: 'sfx_bling_chime' },
    { id: 'sub_cta_spec_card', name: 'Bảng Thông Số Tech', category: 'cta', categoryLabel: 'CTA / Shop', desc: 'Hiển thị cấu hình sản phẩm gọn gàng', durationSec: 3.5, accentColor: '#38bdf8', textTemplateId: 'ttpl_promo_spec', sfxId: 'sfx_toggle_switch' },
    { id: 'sub_cta_review_score', name: 'Chốt Điểm Review 9.5/10', category: 'cta', categoryLabel: 'CTA / Shop', desc: 'Chấm điểm cuối bài đánh giá kèm âm fanfare', durationSec: 3.5, accentColor: '#10b981', textTemplateId: 'ttpl_promo_review', sfxId: 'sfx_victory_fanfare' },
    // Compare & Emphasis (4)
    { id: 'sub_cmp_before_after', name: 'Nhãn So Sánh Trước → Sau', category: 'compare', categoryLabel: 'So Sánh', desc: 'Nhãn BEFORE → AFTER + hiệu ứng Ta-Da', durationSec: 3, accentColor: '#6366f1', textTemplateId: 'ttpl_minimal_dual', titleOverride: 'TRƯỚC  →  SAU', subtitleOverride: 'SO SÁNH KẾT QUẢ THỰC TẾ', sfxId: 'sfx_tada_chord' },
    { id: 'sub_cmp_quiz', name: 'Hỏi Đáp Tương Tác Khán Giả', category: 'compare', categoryLabel: 'So Sánh', desc: 'Khung câu hỏi kéo bình luận + pop', durationSec: 3.5, accentColor: '#facc15', textTemplateId: 'ttpl_chap_quiz', sfxId: 'sfx_bubble_pop' },
    { id: 'sub_cmp_quote', name: 'Trích Dẫn Đắt Giá', category: 'compare', categoryLabel: 'So Sánh', desc: 'Chữ trích dẫn nghiêng sâu lắng', durationSec: 4, accentColor: '#cbd5e1', textTemplateId: 'ttpl_cine_quote' },
    { id: 'sub_cmp_music_tag', name: 'Tag Nhạc Đang Phát', category: 'compare', categoryLabel: 'So Sánh', desc: 'Hiển thị tên bài nhạc ở góc trên màn hình', durationSec: 4, accentColor: '#34d399', textTemplateId: 'ttpl_soc_music' },
    // v7.0.0 Modular Sub-Template Additions (8 → 32 total)
    { id: 'sub_v7_intro_glass', name: 'Intro Kính Mờ Liquid Glass', category: 'intro', categoryLabel: 'Intro', desc: 'Thẻ tiêu đề Liquid Glass tối giản chuẩn macOS 26', durationSec: 3, accentColor: '#0A84FF', textTemplateId: 'ttpl_v7_glass_pill', sfxId: 'sfx_air_pass' },
    { id: 'sub_v7_intro_countdown', name: 'Intro Đếm Ngược 3-2-1', category: 'intro', categoryLabel: 'Intro', desc: 'Đếm ngược nhanh vào thẳng cảnh cao trào', durationSec: 2.5, accentColor: '#f59e0b', textTemplateId: 'ttpl_v7_countdown_slate', sfxId: 'sfx_fast_whoosh' },
    { id: 'sub_v7_outro_bell', name: 'Outro Nhắc Bật Chuông', category: 'outro', categoryLabel: 'Outro', desc: 'CTA Đăng ký + Sticker Subscribe + Chuông đinh tai', durationSec: 3.6, accentColor: '#ef4444', textTemplateId: 'ttpl_soc_subscribe', stickerId: 'stk_subscribe', stickerPos: { x: 0, y: 0.06, scale: 0.95 }, sfxId: 'sfx_bell_ding' },
    { id: 'sub_v7_outro_brand_card', name: 'Outro Thẻ Thương Hiệu Kính', category: 'outro', categoryLabel: 'Outro', desc: 'Kết thúc chuyên nghiệp bằng thẻ Brand Kit + Handle', durationSec: 3.5, accentColor: '#0A84FF', textTemplateId: 'ttpl_v7_glass_pill', titleOverride: 'CẢM ƠN ĐÃ THEO DÕI', subtitleOverride: '@TCAPCUT.STUDIO · HẸN GẶP LẠI', sfxId: 'sfx_notif_chime' },
    { id: 'sub_v7_lt_studio_pro', name: 'Thẻ Diễn Giả Studio Pro', category: 'lower_third', categoryLabel: 'Giới Thiệu', desc: 'Lower-third gọn gàng không che nội dung, chuẩn phỏng vấn', durationSec: 3.5, accentColor: '#0A84FF', textTemplateId: 'ttpl_v7_speaker_clean', sfxId: 'sfx_crisp_click' },
    { id: 'sub_v7_chap_kinetic', name: 'Thẻ Chuyển Mục Tốc Độ', category: 'chapter', categoryLabel: 'Chương', desc: 'Ngắt chương mượt với âm gió nhanh cho YouTube/Khóa học', durationSec: 2.8, accentColor: '#38bdf8', textTemplateId: 'ttpl_chap_01', titleOverride: 'PHẦN TIẾP THEO', subtitleOverride: 'THỰC HÀNH CHI TIẾT TỪNG BƯỚC', sfxId: 'sfx_fast_whoosh' },
    { id: 'sub_v7_cta_price_drop', name: 'Thẻ Flash Giảm Giá 40%', category: 'cta', categoryLabel: 'CTA / Shop', desc: 'Banner đỏ chốt đơn nhanh cho TikTok Shop / Livestream', durationSec: 3.2, accentColor: '#ef4444', textTemplateId: 'ttpl_v7_price_drop', sfxId: 'sfx_bell_ding' },
    { id: 'sub_v7_cmp_quote_glass', name: 'Thẻ Trích Dẫn Chuyên Gia', category: 'compare', categoryLabel: 'So Sánh', desc: 'Trích dẫn kính mờ nổi bật ý chính trong bài nói', durationSec: 3.8, accentColor: '#38bdf8', textTemplateId: 'ttpl_v7_quote_glass', sfxId: 'sfx_bubble_pop' },
];
export function insertSubTemplateAtPlayhead(project: Project, subId: string, playheadUs: number, opts?: { sfxAsset?: MediaAsset | null; titleOverride?: string; subtitleOverride?: string }): { project: Project; insertedClipIds: string[] } {
    const block = SUB_TEMPLATES_CATALOG.find((s) => s.id === subId);
    if (!block)
        throw new Error(`Unknown sub-template: ${subId}`);
    const next = JSON.parse(JSON.stringify(project));
    const textTrack = next.tracks.find((t: Track) => t.type === 'text') ?? next.tracks[0];
    const effectTrack = next.tracks.find((t: Track) => t.type === 'effect') ?? next.tracks[0];
    const audioTrack = next.tracks.find((t: Track) => t.type === 'audio') ?? next.tracks[next.tracks.length - 1];
    const startUs = Math.max(0, Math.round(playheadUs));
    const durationUs = Math.round(block.durationSec * US_PER_SEC);
    const insertedClipIds = [];
    const stamp = Date.now();
    if (block.textTemplateId) {
        const ttpl = TEXT_TEMPLATES_CATALOG.find((t) => t.id === block.textTemplateId);
        if (ttpl) {
            const id = `sub_txt_${stamp}`;
            const style = buildComposedTextStyle(ttpl, opts?.titleOverride ?? block.titleOverride, opts?.subtitleOverride ?? block.subtitleOverride);
            next.clips[id] = {
                id,
                trackId: textTrack.id,
                assetId: null,
                kind: 'text',
                name: block.name,
                timelineStartUs: startUs,
                durationUs,
                sourceStartUs: 0,
                sourceDurationUs: durationUs,
                locked: false,
                disabled: false,
                transform: { ...createDefaultTransform(), y: ttpl.defaultY },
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
            insertedClipIds.push(id);
        }
    }
    if (block.stickerId) {
        const sp = STICKERS_CATALOG.find((s) => s.id === block.stickerId);
        if (sp) {
            const id = `sub_stk_${stamp}`;
            next.clips[id] = {
                id,
                trackId: textTrack.id,
                assetId: null,
                kind: 'sticker',
                name: sp.name,
                timelineStartUs: startUs,
                durationUs,
                sourceStartUs: 0,
                sourceDurationUs: durationUs,
                locked: false,
                disabled: false,
                transform: {
                    ...createDefaultTransform(),
                    x: block.stickerPos?.x ?? 0,
                    y: block.stickerPos?.y ?? 0,
                    scaleX: block.stickerPos?.scale ?? 0.9,
                    scaleY: block.stickerPos?.scale ?? 0.9,
                },
                colorGrade: createDefaultColorGrade(),
                chromaKey: createDefaultChromaKey(),
                mask: createDefaultMask(),
                speed: createDefaultSpeed(),
                audio: createDefaultAudioState(),
                keyframes: {},
                sticker: {
                    presetId: sp.presetId,
                    category: sp.category,
                    name: sp.name,
                    label: sp.label,
                    primaryColor: sp.primaryColor,
                    secondaryColor: sp.secondaryColor,
                    particleType: sp.particleType ?? null,
                    iconType: sp.iconType,
                    lottieJson: sp.lottieJson ?? null,
                    lottieDurationSec: sp.lottieDurationSec,
                    animationIn: 'elastic_pop',
                    animationOut: 'fade',
                    animationLoop: 'pulse',
                },
                effects: [],
                aiMattingEnabled: false,
                autoReframeEnabled: false,
            };
            insertedClipIds.push(id);
        }
    }
    if (block.vfxId) {
        const id = `sub_fx_${stamp}`;
        next.clips[id] = {
            id,
            trackId: effectTrack.id,
            assetId: null,
            kind: 'effect',
            name: `FX: ${block.name}`,
            timelineStartUs: startUs,
            durationUs: Math.min(durationUs, 1_400_000),
            sourceStartUs: 0,
            sourceDurationUs: Math.min(durationUs, 1_400_000),
            locked: false,
            disabled: false,
            transform: createDefaultTransform(),
            colorGrade: createDefaultColorGrade(),
            chromaKey: createDefaultChromaKey(),
            mask: createDefaultMask(),
            speed: createDefaultSpeed(),
            audio: createDefaultAudioState(),
            keyframes: {},
            effects: [{ id: `fx_${stamp}`, name: block.vfxId, shaderId: block.vfxId, intensity: 0.72, speed: 1.1, scale: 1.0, enabled: true, scope: 'all' }],
            aiMattingEnabled: false,
            autoReframeEnabled: false,
        };
        insertedClipIds.push(id);
    }
    if (opts?.sfxAsset) {
        next.assets[opts.sfxAsset.id] = opts.sfxAsset;
        const id = `sub_sfx_${stamp}`;
        const sfxDur = Math.min(durationUs, opts.sfxAsset.durationUs || 1_200_000);
        next.clips[id] = {
            id,
            trackId: audioTrack.id,
            assetId: opts.sfxAsset.id,
            kind: 'audio',
            name: opts.sfxAsset.name,
            timelineStartUs: startUs,
            durationUs: sfxDur,
            sourceStartUs: 0,
            sourceDurationUs: sfxDur,
            locked: false,
            disabled: false,
            transform: createDefaultTransform(),
            colorGrade: createDefaultColorGrade(),
            chromaKey: createDefaultChromaKey(),
            mask: createDefaultMask(),
            speed: createDefaultSpeed(),
            audio: { ...createDefaultAudioState(), volume: 0.85 },
            keyframes: {},
            effects: [],
            aiMattingEnabled: false,
            autoReframeEnabled: false,
        };
        insertedClipIds.push(id);
    }
    return { project: next, insertedClipIds };
}
export function buildAutoBeatMontageProject(baseProject: Project, opts: AutoBeatMontageOptions): Project {
    const fresh = JSON.parse(JSON.stringify(baseProject));
    if (opts.assets.length === 0)
        throw new Error('Cần ít nhất 1 ảnh hoặc video để dựng Auto-Beat Montage.');
    const ratio = opts.aspectRatio ?? (opts.style === 'cinematic' ? '16:9' : '9:16');
    const dims = ASPECT_RATIO_DIMENSIONS[ratio];
    fresh.settings.aspectRatio = ratio;
    fresh.settings.width = dims.width;
    fresh.settings.height = dims.height;
    fresh.clips = {};
    fresh.markers = [];
    const mainTrack = fresh.tracks.find((t: Track) => t.isMain) ?? fresh.tracks[0];
    const textTrack = fresh.tracks.find((t: Track) => t.type === 'text') ?? mainTrack;
    const audioTrack = fresh.tracks.find((t: Track) => t.type === 'audio') ?? fresh.tracks[fresh.tracks.length - 1];
    const stylePreset = {
        velocity: {
            defaultBeatsPerCut: 2,
            transitions: ['pull_in_blur', 'whip_left', 'glitch_cut', 'flash_white', 'zoom_spin'],
            animsIn: ['zoom_slam', 'blur_zoom_in', 'shake_in', 'whip_left_in'],
            combos: ['rock_vertical', 'beat_pulse', 'whip_zoom_loop', 'rock_horizontal'],
            lutId: 'lut_tokyo_cyber',
            textPresetId: 'wa_cyber_double',
        },
        vlog: {
            defaultBeatsPerCut: 4,
            transitions: ['dissolve', 'whip_right', 'luma_melt', 'slide_left'],
            animsIn: ['fade_in', 'slide_up', 'zoom_in'],
            combos: ['handheld_float', 'ken_burns_in', 'wobble'],
            lutId: 'lut_seoul_pastel',
            textPresetId: 'ttl_aesthetic_script',
        },
        cinematic: {
            defaultBeatsPerCut: 6,
            transitions: ['dissolve', 'film_burn', 'light_leak_wipe', 'fade_black'],
            animsIn: ['fade_in', 'zoom_in'],
            combos: ['ken_burns_in', 'ken_burns_out'],
            lutId: 'lut_kodak_2383',
            textPresetId: 'ttl_movie_trailer',
        },
        polaroid: {
            defaultBeatsPerCut: 3,
            transitions: ['shutter_freeze', 'flash_white', 'slide_right', 'dissolve'],
            animsIn: ['elastic_pop', 'swing_in', 'bounce_in'],
            combos: ['pendulum', 'film_jitter', 'wobble'],
            lutId: 'lut_polaroid_600',
            textPresetId: 'bb_diary_paper',
        },
        commercial: {
            defaultBeatsPerCut: 3,
            transitions: ['whip_left', 'zoom_in', 'dissolve', 'flash_white'],
            animsIn: ['zoom_in', 'slide_up', 'elastic_pop'],
            combos: ['ken_burns_in', 'handheld_float'],
            lutId: 'lut_crisp_ecommerce',
            textPresetId: 'krk_liquid_glass',
        },
        hypercut: {
            defaultBeatsPerCut: 1,
            transitions: ['whip_left', 'whip_right', 'flash_white', 'zoom_in'],
            animsIn: ['zoom_slam', 'shake_in', 'whip_left_in'],
            combos: ['beat_pulse', 'rock_vertical', 'zoom_bounce'],
            lutId: 'lut_teal_orange',
            textPresetId: 'krk_hormozi',
        },
    };
    const cfg = stylePreset[opts.style];
    const beatsPerCut = Math.max(1, opts.beatsPerCut ?? cfg.defaultBeatsPerCut);
    const rawBeats = opts.musicAsset?.beatsUs && opts.musicAsset.beatsUs.length >= 2
        ? opts.musicAsset.beatsUs
        : Array.from({ length: 64 }, (_, i) => Math.round(i * 0.5 * US_PER_SEC));
    let cursorUs = 0;
    let beatIdx = 0;
    const stamp = Date.now();
    const lutId = opts.lutId !== undefined ? opts.lutId : cfg.lutId;
    opts.assets.forEach((asset, idx) => {
        fresh.assets[asset.id] = asset;
        const nextBeatIdx = Math.min(rawBeats.length - 1, beatIdx + beatsPerCut);
        const beatSpan = nextBeatIdx > beatIdx ? rawBeats[nextBeatIdx] - rawBeats[beatIdx] : beatsPerCut * 500_000;
        beatIdx = nextBeatIdx;
        const durUs = Math.max(600_000, Math.min(6_000_000, Math.round(beatSpan)));
        const sourceDur = asset.kind === 'image' ? durUs : Math.max(durUs, asset.durationUs || durUs);
        const transId = idx > 0 ? cfg.transitions[(idx - 1) % cfg.transitions.length] : null;
        const transPreset = transId ? TRANSITIONS_CATALOG.find((t) => t.id === transId) : null;
        const animIn = cfg.animsIn[idx % cfg.animsIn.length];
        const animCombo = cfg.combos[idx % cfg.combos.length];
        const clipId = `montage_${idx}_${stamp}`;
        const clip = {
            id: clipId,
            trackId: mainTrack.id,
            assetId: asset.id,
            kind: asset.kind === 'image' ? 'image' : 'video',
            name: `${asset.name} #${idx + 1}`,
            timelineStartUs: cursorUs,
            durationUs: durUs,
            sourceStartUs: 0,
            sourceDurationUs: sourceDur,
            locked: false,
            disabled: false,
            transform: { ...createDefaultTransform(), fillMode: 'cover' },
            colorGrade: {
                ...createDefaultColorGrade(),
                lutId: lutId ?? null,
                lutName: lutId ?? null,
                lutIntensity: lutId ? 0.78 : 0,
            },
            chromaKey: createDefaultChromaKey(),
            mask: createDefaultMask(),
            speed: createDefaultSpeed(),
            audio: { ...createDefaultAudioState(), volume: opts.musicAsset ? 0.15 : 1.0 },
            keyframes: {},
            effects: [],
            animation: {
                in: animIn,
                combo: animCombo,
                inDurationUs: Math.min(350_000, Math.round(durUs * 0.35)),
                motionBlur: opts.style === 'velocity' ? 0.45 : 0.15,
            },
            transitionIn: transPreset
                ? {
                    id: `tr_${clipId}`,
                    name: transPreset.name,
                    type: transPreset.id,
                    durationUs: Math.min(transPreset.defaultDurationUs, Math.round(durUs * 0.45)),
                }
                : null,
            aiMattingEnabled: false,
            autoReframeEnabled: false,
        };
        fresh.clips[clipId] = clip;
        cursorUs += durUs;
    });
    if (opts.titleText?.trim()) {
        const preset = TEXT_CATALOG.find((p) => p.id === cfg.textPresetId) ?? TEXT_CATALOG[0];
        const tId = `montage_txt_${stamp}`;
        const titleDur = Math.min(cursorUs, 3_000_000);
        fresh.clips[tId] = {
            id: tId,
            trackId: textTrack.id,
            assetId: null,
            kind: 'text',
            name: opts.titleText.trim().slice(0, 28),
            timelineStartUs: 150_000,
            durationUs: titleDur,
            sourceStartUs: 0,
            sourceDurationUs: titleDur,
            locked: false,
            disabled: false,
            transform: { ...createDefaultTransform(), y: -0.15 },
            colorGrade: createDefaultColorGrade(),
            chromaKey: createDefaultChromaKey(),
            mask: createDefaultMask(),
            speed: createDefaultSpeed(),
            audio: createDefaultAudioState(),
            keyframes: {},
            text: buildTextStyleFromPreset(preset, opts.titleText.trim()),
            effects: [],
            aiMattingEnabled: false,
            autoReframeEnabled: false,
        };
    }
    if (opts.musicAsset) {
        fresh.assets[opts.musicAsset.id] = opts.musicAsset;
        const musId = `montage_mus_${stamp}`;
        const musDur = Math.min(cursorUs, opts.musicAsset.durationUs || cursorUs);
        fresh.clips[musId] = {
            id: musId,
            trackId: audioTrack.id,
            assetId: opts.musicAsset.id,
            kind: 'audio',
            name: opts.musicAsset.name,
            timelineStartUs: 0,
            durationUs: musDur,
            sourceStartUs: 0,
            sourceDurationUs: musDur,
            locked: false,
            disabled: false,
            transform: createDefaultTransform(),
            colorGrade: createDefaultColorGrade(),
            chromaKey: createDefaultChromaKey(),
            mask: createDefaultMask(),
            speed: createDefaultSpeed(),
            audio: { ...createDefaultAudioState(), volume: 0.78, fadeOutUs: 700_000 },
            keyframes: {},
            effects: [],
            aiMattingEnabled: false,
            autoReframeEnabled: false,
        };
    }
    rawBeats.forEach((bUs, bi) => {
        if (bUs <= cursorUs) {
            fresh.markers.push({ id: `mb_${bi}`, timeUs: bUs, label: `Beat ${bi + 1}`, color: '#FFD60A', kind: 'beat' });
        }
    });
    return fresh;
}
