import type { StickerState } from '@t-capcut/schema';
import { CAPCUT_CLONED_STICKERS } from './capcut-cloned-stickers.js';

export type StickerCategory = 'creator' | 'badge' | 'particle' | 'lottie' | 'annotation' | 'frame';
export interface StickerPreset extends StickerState {
    id: string;
    desc: string;
    defaultDurationUs: number;
    previewEmoji: string;
}

function makeVectorLottie(opts: { name: string; color: [number, number, number, number]; accent: [number, number, number, number]; shape: string }): string {
    const ease = { i: { x: [0.22], y: [1] }, o: { x: [0.36], y: [0] } };
    const shapeLayers = [];
    if (opts.shape === 'pulse_ring' || opts.shape === 'glass_pill') {
        shapeLayers.push({
            ddd: 0,
            ind: 1,
            ty: 4,
            nm: 'Ring',
            sr: 1,
            ks: {
                o: { a: 1, k: [{ t: 0, s: [100], ...ease }, { t: 45, s: [0] }, { t: 60, s: [100] }] },
                r: { a: 0, k: 0 },
                p: { a: 0, k: [200, 200, 0] },
                a: { a: 0, k: [0, 0, 0] },
                s: { a: 1, k: [{ t: 0, s: [60, 60, 100], ...ease }, { t: 45, s: [145, 145, 100] }, { t: 60, s: [60, 60, 100] }] },
            },
            shapes: [
                {
                    ty: 'gr',
                    it: [
                        opts.shape === 'glass_pill'
                            ? { ty: 'rc', d: 1, s: { a: 0, k: [260, 88] }, p: { a: 0, k: [0, 0] }, r: { a: 0, k: 24 } }
                            : { ty: 'el', d: 1, s: { a: 0, k: [180, 180] }, p: { a: 0, k: [0, 0] } },
                        { ty: 'st', c: { a: 0, k: opts.color }, o: { a: 0, k: 100 }, w: { a: 0, k: 12 }, lc: 2, lj: 2 },
                        { ty: 'fl', c: { a: 0, k: opts.accent }, o: { a: 0, k: 25 } },
                        { ty: 'tr', p: { a: 0, k: [0, 0] }, a: { a: 0, k: [0, 0] }, s: { a: 0, k: [100, 100] }, r: { a: 0, k: 0 }, o: { a: 0, k: 100 } },
                    ],
                },
            ],
            ip: 0,
            op: 60,
            st: 0,
        });
    }
    else if (opts.shape === 'star_burst' || opts.shape === 'flame_pop') {
        shapeLayers.push({
            ddd: 0,
            ind: 1,
            ty: 4,
            nm: 'Star',
            sr: 1,
            ks: {
                o: { a: 0, k: 100 },
                r: { a: 1, k: [{ t: 0, s: [0] }, { t: 60, s: [360] }] },
                p: { a: 0, k: [200, 200, 0] },
                a: { a: 0, k: [0, 0, 0] },
                s: { a: 1, k: [{ t: 0, s: [75, 75, 100], ...ease }, { t: 30, s: [120, 120, 100], ...ease }, { t: 60, s: [75, 75, 100] }] },
            },
            shapes: [
                {
                    ty: 'gr',
                    it: [
                        { ty: 'sr', sy: 1, d: 1, pt: { a: 0, k: opts.shape === 'star_burst' ? 6 : 8 }, p: { a: 0, k: [0, 0] }, r: { a: 0, k: 0 }, ir: { a: 0, k: 48 }, is: { a: 0, k: 0 }, or: { a: 0, k: 108 }, os: { a: 0, k: 0 } },
                        { ty: 'fl', c: { a: 0, k: opts.color }, o: { a: 0, k: 92 } },
                        { ty: 'st', c: { a: 0, k: opts.accent }, o: { a: 0, k: 100 }, w: { a: 0, k: 6 } },
                        { ty: 'tr', p: { a: 0, k: [0, 0] }, a: { a: 0, k: [0, 0] }, s: { a: 0, k: [100, 100] }, r: { a: 0, k: 0 }, o: { a: 0, k: 100 } },
                    ],
                },
            ],
            ip: 0,
            op: 60,
            st: 0,
        });
    }
    else {
        shapeLayers.push({
            ddd: 0,
            ind: 1,
            ty: 4,
            nm: 'BadgeCore',
            sr: 1,
            ks: {
                o: { a: 1, k: [{ t: 0, s: [100] }, { t: 30, s: [35] }, { t: 60, s: [100] }] },
                r: { a: 0, k: 0 },
                p: { a: 1, k: [{ t: 0, s: [200, 225, 0], ...ease }, { t: 30, s: [200, 170, 0], ...ease }, { t: 60, s: [200, 225, 0] }] },
                a: { a: 0, k: [0, 0, 0] },
                s: { a: 0, k: [100, 100, 100] },
            },
            shapes: [
                {
                    ty: 'gr',
                    it: [
                        { ty: 'el', d: 1, s: { a: 0, k: [120, 120] }, p: { a: 0, k: [0, 0] } },
                        { ty: 'fl', c: { a: 0, k: opts.color }, o: { a: 0, k: 95 } },
                        { ty: 'st', c: { a: 0, k: opts.accent }, o: { a: 0, k: 100 }, w: { a: 0, k: 8 } },
                        { ty: 'tr', p: { a: 0, k: [0, 0] }, a: { a: 0, k: [0, 0] }, s: { a: 0, k: [100, 100] }, r: { a: 0, k: 0 }, o: { a: 0, k: 100 } },
                    ],
                },
            ],
            ip: 0,
            op: 60,
            st: 0,
        });
    }
    return JSON.stringify({
        v: '5.7.4',
        fr: 30,
        ip: 0,
        op: 60,
        w: 400,
        h: 400,
        nm: opts.name,
        ddd: 0,
        assets: [],
        layers: shapeLayers,
    });
}
export const STICKERS_CATALOG: StickerPreset[] = [
    // Creator UI (10)
    { id: 'stk_subscribe', presetId: 'stk_subscribe', category: 'creator', name: 'Subscribe + Bell', label: 'ĐĂNG KÝ KÊNH', desc: 'Nút Subscribe đỏ kèm chuông thông báo rung', primaryColor: '#EF4444', secondaryColor: '#FFFFFF', iconType: 'subscribe', defaultDurationUs: 3_000_000, previewEmoji: '🔔' },
    { id: 'stk_like_thumb', presetId: 'stk_like_thumb', category: 'creator', name: 'Like Thumbs Up', label: 'THẢ TIM / LIKE', desc: 'Biểu tượng Like nảy bật sáng rực', primaryColor: '#3B82F6', secondaryColor: '#FACC15', iconType: 'like', defaultDurationUs: 2_500_000, previewEmoji: '👍' },
    { id: 'stk_rec_cam', presetId: 'stk_rec_cam', category: 'creator', name: 'REC ● Camera HUD', label: 'REC ● 4K', desc: 'Khung ngắm máy quay + chấm đỏ nhấp nháy', primaryColor: '#EF4444', secondaryColor: '#F8FAFC', iconType: 'rec', defaultDurationUs: 5_000_000, previewEmoji: '🎥' },
    { id: 'stk_countdown', presetId: 'stk_countdown', category: 'creator', name: 'Countdown 3-2-1', label: '3 · 2 · 1', desc: 'Đồng hồ đếm ngược 3 giây mở màn', primaryColor: '#22D3EE', secondaryColor: '#FFFFFF', iconType: 'countdown', defaultDurationUs: 3_000_000, previewEmoji: '⏱️' },
    { id: 'stk_arrow_cyan', presetId: 'stk_arrow_cyan', category: 'creator', name: 'Mũi Tên Chỉ Neon', label: 'CHÚ Ý', desc: 'Mũi tên cyan chuyển động chỉ vào vật thể', primaryColor: '#22D3EE', secondaryColor: '#0EA5E9', iconType: 'arrow', defaultDurationUs: 2_500_000, previewEmoji: '↗️' },
    { id: 'stk_circle_hl', presetId: 'stk_circle_hl', category: 'creator', name: 'Vòng Khoanh Đỏ', label: 'HIGHLIGHT', desc: 'Khoanh tròn vẽ tay nổi bật chi tiết', primaryColor: '#FB7185', secondaryColor: '#FFFFFF', iconType: 'circle', defaultDurationUs: 2_500_000, previewEmoji: '⭕' },
    { id: 'stk_waveform_hud', presetId: 'stk_waveform_hud', category: 'creator', name: 'Sóng Nhạc HUD', label: 'AUDIO WAVE', desc: 'Thanh equalizer nhảy theo nhịp', primaryColor: '#34D399', secondaryColor: '#22D3EE', iconType: 'wave', defaultDurationUs: 5_000_000, previewEmoji: '🎵' },
    { id: 'stk_progress_bar', presetId: 'stk_progress_bar', category: 'creator', name: 'Thanh Tiến Trình Clip', label: 'PROGRESS', desc: 'Thanh chạy tiến độ theo thời lượng clip', primaryColor: '#FACC15', secondaryColor: '#FFFFFF', iconType: 'progress', defaultDurationUs: 5_000_000, previewEmoji: '▬' },
    { id: 'stk_mic_live', presetId: 'stk_mic_live', category: 'creator', name: 'Podcast Mic Live', label: 'ON AIR', desc: 'Biểu tượng thu âm Podcast phát sáng', primaryColor: '#A78BFA', secondaryColor: '#F472B6', iconType: 'mic', defaultDurationUs: 4_000_000, previewEmoji: '🎙️' },
    { id: 'stk_cursor_click', presetId: 'stk_cursor_click', category: 'creator', name: 'Chuột Click Ripple', label: 'CLICK!', desc: 'Con trỏ chuột kèm vòng sóng chạm màn hình', primaryColor: '#FFFFFF', secondaryColor: '#22D3EE', iconType: 'cursor', defaultDurationUs: 2_000_000, previewEmoji: '🖱️' },
    // Badges (8)
    { id: 'stk_new', presetId: 'stk_new', category: 'badge', name: 'Tem NEW!', label: 'NEW', desc: 'Huy hiệu NEW góc bo tròn rực rỡ', primaryColor: '#22D3EE', secondaryColor: '#03121A', iconType: 'badge', defaultDurationUs: 3_000_000, previewEmoji: '✨' },
    { id: 'stk_hot', presetId: 'stk_hot', category: 'badge', name: 'Tem HOT TREND', label: '🔥 HOT', desc: 'Nhãn xu hướng đỏ cam bắt mắt', primaryColor: '#F97316', secondaryColor: '#FFFFFF', iconType: 'badge', defaultDurationUs: 3_000_000, previewEmoji: '🔥' },
    { id: 'stk_sale50', presetId: 'stk_sale50', category: 'badge', name: 'Nhãn SALE -50%', label: '-50% OFF', desc: 'Nhãn khuyến mãi bán hàng nổi bật', primaryColor: '#E11D48', secondaryColor: '#FFFFFF', iconType: 'badge', defaultDurationUs: 3_000_000, previewEmoji: '🏷️' },
    { id: 'stk_top1', presetId: 'stk_top1', category: 'badge', name: 'Huy Chương TOP 1', label: '★ TOP 1', desc: 'Huy hiệu vàng ranking sản phẩm', primaryColor: '#EAB308', secondaryColor: '#0F172A', iconType: 'badge', defaultDurationUs: 3_000_000, previewEmoji: '🏆' },
    { id: 'stk_verified', presetId: 'stk_verified', category: 'badge', name: 'Tích Xanh Verified', label: '✓ VERIFIED', desc: 'Nhãn xác thực chính hãng', primaryColor: '#0EA5E9', secondaryColor: '#FFFFFF', iconType: 'badge', defaultDurationUs: 3_000_000, previewEmoji: '☑️' },
    { id: 'stk_vip_pro', presetId: 'stk_vip_pro', category: 'badge', name: 'Nhãn PREMIUM', label: '✦ PRO CUT', desc: 'Huy hiệu tím indigo sang trọng', primaryColor: '#6366F1', secondaryColor: '#FFFFFF', iconType: 'badge', defaultDurationUs: 3_000_000, previewEmoji: '💎' },
    { id: 'stk_pin_map', presetId: 'stk_pin_map', category: 'badge', name: 'Location Pin Tag', label: 'CHECK-IN', desc: 'Thẻ địa điểm check-in du lịch', primaryColor: '#10B981', secondaryColor: '#FFFFFF', iconType: 'badge', defaultDurationUs: 3_000_000, previewEmoji: '📍' },
    { id: 'stk_cap_4k', presetId: 'stk_cap_4k', category: 'badge', name: 'Tem 4K ULTRA HD', label: '4K HDR', desc: 'Tem chất lượng hình ảnh rạp', primaryColor: '#334155', secondaryColor: '#67E8F9', iconType: 'badge', defaultDurationUs: 4_000_000, previewEmoji: '🎞️' },
    // Animated Particle Overlays (6)
    { id: 'ptc_snow', presetId: 'ptc_snow', category: 'particle', name: 'Tuyết Rơi Mùa Đông', desc: 'Hạt tuyết trắng rơi nhẹ có độ sâu trường ảnh', primaryColor: '#FFFFFF', secondaryColor: '#BAE6FD', particleType: 'snow', defaultDurationUs: 6_000_000, previewEmoji: '❄️' },
    { id: 'ptc_rain', presetId: 'ptc_rain', category: 'particle', name: 'Mưa Điện Ảnh', desc: 'Vệt mưa xiên tốc độ cao phong cách buồn/Noir', primaryColor: '#93C5FD', secondaryColor: '#E0F2FE', particleType: 'rain', defaultDurationUs: 6_000_000, previewEmoji: '🌧️' },
    { id: 'ptc_golden_dust', presetId: 'ptc_golden_dust', category: 'particle', name: 'Bụi Vàng Lấp Lánh', desc: 'Hạt bụi nắng vàng bay lơ lửng ấm áp', primaryColor: '#FDE047', secondaryColor: '#F59E0B', particleType: 'dust', defaultDurationUs: 6_000_000, previewEmoji: '✨' },
    { id: 'ptc_hearts', presetId: 'ptc_hearts', category: 'particle', name: 'Tim Hồng Bay Lên', desc: 'Trái tim hồng bay nổi mượt cho video tình cảm', primaryColor: '#FB7185', secondaryColor: '#F472B6', particleType: 'hearts', defaultDurationUs: 5_000_000, previewEmoji: '💖' },
    { id: 'ptc_confetti', presetId: 'ptc_confetti', category: 'particle', name: 'Pháo Giấy Chúc Mừng', desc: 'Confetti đa sắc rơi xoay chuyển động', primaryColor: '#22D3EE', secondaryColor: '#FACC15', particleType: 'confetti', defaultDurationUs: 4_000_000, previewEmoji: '🎉' },
    { id: 'ptc_bokeh', presetId: 'ptc_bokeh', category: 'particle', name: 'Bokeh Đêm Lấp Lánh', desc: 'Vòng tròn ánh sáng mờ lung linh lãng mạn', primaryColor: '#38BDF8', secondaryColor: '#C084FC', particleType: 'bokeh', defaultDurationUs: 6_000_000, previewEmoji: '🔵' },
    // Lottie Vector Motion Templates (6 — After Effects / LottieFiles Engine)
    { id: 'lt_pulse_ring', presetId: 'lt_pulse_ring', category: 'lottie', name: 'Lottie Cyber Tap Ring', label: 'TAP RING', desc: 'Vòng sóng vector Lottie lan tỏa nhấn điểm chạm', primaryColor: '#22D3EE', secondaryColor: '#6366F1', iconType: 'lottie', lottieJson: makeVectorLottie({ name: 'CyberTapRing', color: [0.13, 0.83, 0.93, 1], accent: [0.39, 0.4, 0.95, 1], shape: 'pulse_ring' }), lottieDurationSec: 2, defaultDurationUs: 3_000_000, previewEmoji: '💠' },
    { id: 'lt_star_burst', presetId: 'lt_star_burst', category: 'lottie', name: 'Lottie Starburst 6-Wing', label: 'SPARKLE', desc: 'Ngôi sao 6 cánh xoay co giãn vector Lottie', primaryColor: '#FACC15', secondaryColor: '#FFFFFF', iconType: 'lottie', lottieJson: makeVectorLottie({ name: 'StarBurst', color: [0.98, 0.8, 0.08, 1], accent: [1, 1, 1, 1], shape: 'star_burst' }), lottieDurationSec: 2, defaultDurationUs: 3_000_000, previewEmoji: '🌟' },
    { id: 'lt_glass_pill', presetId: 'lt_glass_pill', category: 'lottie', name: 'Lottie Liquid Glass Box', label: 'GLASS CARD', desc: 'Khung thẻ bo tròn pha lê bật nảy After Effects', primaryColor: '#67E8F9', secondaryColor: '#0EA5E9', iconType: 'lottie', lottieJson: makeVectorLottie({ name: 'GlassBox', color: [0.4, 0.91, 0.98, 1], accent: [0.05, 0.65, 0.91, 1], shape: 'glass_pill' }), lottieDurationSec: 2, defaultDurationUs: 3_500_000, previewEmoji: '🪟' },
    { id: 'lt_flame_pop', presetId: 'lt_flame_pop', category: 'lottie', name: 'Lottie Viral Nova Burst', label: 'VIRAL', desc: 'Bùng nổ tia 8 cánh cho cảnh cao trào', primaryColor: '#FB7185', secondaryColor: '#FDE047', iconType: 'lottie', lottieJson: makeVectorLottie({ name: 'ViralBurst', color: [0.98, 0.44, 0.52, 1], accent: [0.99, 0.88, 0.28, 1], shape: 'flame_pop' }), lottieDurationSec: 2, defaultDurationUs: 2_500_000, previewEmoji: '💥' },
    { id: 'lt_rec_pulse', presetId: 'lt_rec_pulse', category: 'lottie', name: 'Lottie Studio ON AIR Beacon', label: 'ON AIR', desc: 'Đèn nhấp nháy vector thu âm Live', primaryColor: '#EF4444', secondaryColor: '#FCA5A5', iconType: 'lottie', lottieJson: makeVectorLottie({ name: 'OnAir', color: [0.94, 0.27, 0.27, 1], accent: [0.99, 0.65, 0.65, 1], shape: 'rec_dot' }), lottieDurationSec: 2, defaultDurationUs: 4_000_000, previewEmoji: '🔴' },
    { id: 'lt_swipe_beacon', presetId: 'lt_swipe_beacon', category: 'lottie', name: 'Lottie Floating Beacon CTA', label: 'SWIPE UP', desc: 'Vòng nổi kêu gọi hành động lơ lửng', primaryColor: '#34D399', secondaryColor: '#FFFFFF', iconType: 'lottie', lottieJson: makeVectorLottie({ name: 'SwipeUp', color: [0.2, 0.83, 0.6, 1], accent: [1, 1, 1, 1], shape: 'swipe_arrow' }), lottieDurationSec: 2, defaultDurationUs: 3_000_000, previewEmoji: '⬆️' },
    // === v5.0 +50 Stickers (= 80 Total) ===
    // +10 Lottie Vector (Total 16)
    { id: 'lt_gold_ring', presetId: 'lt_gold_ring', category: 'lottie', name: 'Lottie Golden Pulse Halo', label: 'FOCUS', desc: 'Vòng hào quang vàng nhấn mạnh chi tiết', primaryColor: '#FACC15', secondaryColor: '#FEF08A', iconType: 'lottie', lottieJson: makeVectorLottie({ name: 'GoldRing', color: [0.98, 0.8, 0.08, 1], accent: [1, 0.94, 0.54, 1], shape: 'pulse_ring' }), lottieDurationSec: 2, defaultDurationUs: 3_000_000, previewEmoji: '💫' },
    { id: 'lt_pink_heart_pop', presetId: 'lt_pink_heart_pop', category: 'lottie', name: 'Lottie Love Pop Burst', label: 'LOVE', desc: 'Bùng nổ ánh hồng ngọt ngào vector Lottie', primaryColor: '#EC4899', secondaryColor: '#F9A8D4', iconType: 'lottie', lottieJson: makeVectorLottie({ name: 'LoveBurst', color: [0.92, 0.28, 0.6, 1], accent: [0.97, 0.66, 0.83, 1], shape: 'star_burst' }), lottieDurationSec: 2, defaultDurationUs: 2_500_000, previewEmoji: '💗' },
    { id: 'lt_alert_pulse', presetId: 'lt_alert_pulse', category: 'lottie', name: 'Lottie Red Alert Ring', label: 'ALERT', desc: 'Vòng cảnh báo đỏ chớp nhịp chú ý', primaryColor: '#EF4444', secondaryColor: '#FCA5A5', iconType: 'lottie', lottieJson: makeVectorLottie({ name: 'AlertRing', color: [0.94, 0.27, 0.27, 1], accent: [0.99, 0.65, 0.65, 1], shape: 'pulse_ring' }), lottieDurationSec: 1.5, defaultDurationUs: 3_000_000, previewEmoji: '🚨' },
    { id: 'lt_neon_card', presetId: 'lt_neon_card', category: 'lottie', name: 'Lottie Cyber Purple Box', label: 'CYBER CARD', desc: 'Khung thẻ vector tím cyberpunk bật nảy', primaryColor: '#A855F7', secondaryColor: '#22D3EE', iconType: 'lottie', lottieJson: makeVectorLottie({ name: 'CyberBox', color: [0.66, 0.33, 0.97, 1], accent: [0.13, 0.83, 0.93, 1], shape: 'glass_pill' }), lottieDurationSec: 2, defaultDurationUs: 3_500_000, previewEmoji: '🟪' },
    { id: 'lt_green_check_wave', presetId: 'lt_green_check_wave', category: 'lottie', name: 'Lottie Success Wave', label: 'DONE ✓', desc: 'Sóng xanh xác nhận thành công mượt mà', primaryColor: '#10B981', secondaryColor: '#A7F3D0', iconType: 'lottie', lottieJson: makeVectorLottie({ name: 'SuccessWave', color: [0.06, 0.73, 0.51, 1], accent: [0.65, 0.95, 0.82, 1], shape: 'pulse_ring' }), lottieDurationSec: 2, defaultDurationUs: 2_500_000, previewEmoji: '✅' },
    { id: 'lt_amber_star', presetId: 'lt_amber_star', category: 'lottie', name: 'Lottie Winner Trophy Burst', label: 'CHAMPION', desc: 'Ngôi sao 8 cánh vàng vinh danh Top 1', primaryColor: '#F59E0B', secondaryColor: '#FFFFFF', iconType: 'lottie', lottieJson: makeVectorLottie({ name: 'ChampBurst', color: [0.96, 0.62, 0.04, 1], accent: [1, 1, 1, 1], shape: 'flame_pop' }), lottieDurationSec: 2, defaultDurationUs: 3_000_000, previewEmoji: '🌟' },
    { id: 'lt_aqua_beacon', presetId: 'lt_aqua_beacon', category: 'lottie', name: 'Lottie Pin Locator Beacon', label: 'HERE!', desc: 'Điểm đánh dấu nhấp nháy vector trên bản đồ', primaryColor: '#0EA5E9', secondaryColor: '#BAE6FD', iconType: 'lottie', lottieJson: makeVectorLottie({ name: 'PinBeacon', color: [0.05, 0.65, 0.91, 1], accent: [0.73, 0.9, 0.99, 1], shape: 'swipe_arrow' }), lottieDurationSec: 2, defaultDurationUs: 3_000_000, previewEmoji: '📍' },
    { id: 'lt_rose_pill', presetId: 'lt_rose_pill', category: 'lottie', name: 'Lottie Hot Sale Card', label: 'SALE CARD', desc: 'Thẻ chữ nhật bo tròn đỏ cam cho Flash Sale', primaryColor: '#F43F5E', secondaryColor: '#FDE047', iconType: 'lottie', lottieJson: makeVectorLottie({ name: 'SaleCard', color: [0.96, 0.25, 0.37, 1], accent: [0.99, 0.88, 0.28, 1], shape: 'glass_pill' }), lottieDurationSec: 2, defaultDurationUs: 3_000_000, previewEmoji: '🛍️' },
    { id: 'lt_ice_crystal', presetId: 'lt_ice_crystal', category: 'lottie', name: 'Lottie Ice Crystal Spin', label: 'WINTER', desc: 'Bông tuyết tinh thể 6 cánh xoay chậm vector', primaryColor: '#BAE6FD', secondaryColor: '#FFFFFF', iconType: 'lottie', lottieJson: makeVectorLottie({ name: 'IceSpin', color: [0.73, 0.9, 0.99, 1], accent: [1, 1, 1, 1], shape: 'star_burst' }), lottieDurationSec: 3, defaultDurationUs: 4_000_000, previewEmoji: '❄️' },
    { id: 'lt_lime_pulse', presetId: 'lt_lime_pulse', category: 'lottie', name: 'Lottie Beat Drop Beacon', label: 'BEAT DROP', desc: 'Chấm nhịp nhảy đều khớp nhạc EDM / Phonk', primaryColor: '#84CC16', secondaryColor: '#ECFCCB', iconType: 'lottie', lottieJson: makeVectorLottie({ name: 'BeatBeacon', color: [0.52, 0.8, 0.09, 1], accent: [0.93, 0.99, 0.8, 1], shape: 'rec_dot' }), lottieDurationSec: 1, defaultDurationUs: 3_000_000, previewEmoji: '⚡' },
    // +8 Creator UI (Total 18)
    { id: 'stk_yt_bar', presetId: 'stk_yt_bar', category: 'creator', name: 'YouTube Like + Sub Card', label: 'LIKE · SUB · 🔔', desc: 'Thanh tương tác đầy đủ YouTube Creator', primaryColor: '#EF4444', secondaryColor: '#FFFFFF', iconType: 'subscribe', defaultDurationUs: 3_500_000, previewEmoji: '▶️' },
    { id: 'stk_follow_pill', presetId: 'stk_follow_pill', category: 'creator', name: 'TikTok + Follow Pill', label: '+ FOLLOW ME', desc: 'Nút bấm Follow đỏ hồng chuẩn TikTok', primaryColor: '#FE2C55', secondaryColor: '#FFFFFF', iconType: 'badge', defaultDurationUs: 3_000_000, previewEmoji: '➕' },
    { id: 'stk_share_arrow', presetId: 'stk_share_arrow', category: 'creator', name: 'Share Video Arrow', label: 'CHIA SẺ NGAY', desc: 'Biểu tượng mũi tên chia sẻ cuối video', primaryColor: '#38BDF8', secondaryColor: '#FFFFFF', iconType: 'arrow', defaultDurationUs: 3_000_000, previewEmoji: '📤' },
    { id: 'stk_comment_prompt', presetId: 'stk_comment_prompt', category: 'creator', name: 'Bình Luận Ý Kiến', label: 'COMMENT ↓', desc: 'Thẻ hỏi ý kiến người xem dưới phần bình luận', primaryColor: '#A855F7', secondaryColor: '#FFFFFF', iconType: 'badge', defaultDurationUs: 3_500_000, previewEmoji: '💬' },
    { id: 'stk_save_bookmark', presetId: 'stk_save_bookmark', category: 'creator', name: 'Lưu Video (Bookmark)', label: 'LƯU LẠI 📌', desc: 'Nhắc người xem lưu video bí quyết hay', primaryColor: '#F59E0B', secondaryColor: '#FFFFFF', iconType: 'badge', defaultDurationUs: 3_000_000, previewEmoji: '🔖' },
    { id: 'stk_live_badge', presetId: 'stk_live_badge', category: 'creator', name: 'Nhãn Đang Phát LIVE', label: '● LIVE STREAM', desc: 'Huy hiệu Live góc trên phát trực tiếp', primaryColor: '#E11D48', secondaryColor: '#FFFFFF', iconType: 'rec', defaultDurationUs: 5_000_000, previewEmoji: '📡' },
    { id: 'stk_shopee_bag', presetId: 'stk_shopee_bag', category: 'creator', name: 'Giỏ Hàng Mua Ngay', label: '🛒 GIỎ HÀNG', desc: 'Biểu tượng giỏ hàng rung kích thích chốt đơn', primaryColor: '#F97316', secondaryColor: '#FFFFFF', iconType: 'badge', defaultDurationUs: 4_000_000, previewEmoji: '🛒' },
    { id: 'stk_music_disc', presetId: 'stk_music_disc', category: 'creator', name: 'Đĩa Nhạc Xoay HUD', label: 'ORIGINAL SOUND', desc: 'Thanh hiển thị âm thanh gốc đang phát', primaryColor: '#22D3EE', secondaryColor: '#0F172A', iconType: 'wave', defaultDurationUs: 5_000_000, previewEmoji: '💿' },
    // +8 Badges (Total 16)
    { id: 'stk_bestseller', presetId: 'stk_bestseller', category: 'badge', name: 'Tem BÁN CHẠY #1', label: '🏆 BÁN CHẠY #1', desc: 'Tem cam vàng chứng nhận Best Seller', primaryColor: '#EA580C', secondaryColor: '#FFFFFF', iconType: 'badge', defaultDurationUs: 3_500_000, previewEmoji: '🥇' },
    { id: 'stk_freeship', presetId: 'stk_freeship', category: 'badge', name: 'Tem FREESHIP 0Đ', label: '🚚 FREESHIP', desc: 'Huy hiệu miễn phí vận chuyển xanh lá', primaryColor: '#059669', secondaryColor: '#FFFFFF', iconType: 'badge', defaultDurationUs: 3_500_000, previewEmoji: '🚚' },
    { id: 'stk_limited', presetId: 'stk_limited', category: 'badge', name: 'Nhãn LIMITED EDITION', label: '✦ LIMITED', desc: 'Nhãn phiên bản giới hạn vàng đen sang trọng', primaryColor: '#EAB308', secondaryColor: '#09090B', iconType: 'badge', defaultDurationUs: 3_500_000, previewEmoji: '👑' },
    { id: 'stk_rating_5', presetId: 'stk_rating_5', category: 'badge', name: 'Tem 5.0 ★★★★★', label: '★★★★★ 5.0', desc: 'Huy hiệu đánh giá 5 sao chất lượng cao', primaryColor: '#1E293B', secondaryColor: '#FACC15', iconType: 'badge', defaultDurationUs: 3_500_000, previewEmoji: '⭐' },
    { id: 'stk_flash_24h', presetId: 'stk_flash_24h', category: 'badge', name: 'Tem CHỈ CÒN 24H', label: '⚡ FLASH 24H', desc: 'Nhãn đếm ngược ưu đãi sắp hết hạn', primaryColor: '#DC2626', secondaryColor: '#FEF08A', iconType: 'badge', defaultDurationUs: 3_000_000, previewEmoji: '⏳' },
    { id: 'stk_authentic', presetId: 'stk_authentic', category: 'badge', name: 'Tem 100% CHÍNH HÃNG', label: '✓ AUTHENTIC', desc: 'Chứng nhận sản phẩm chính hãng bảo hành', primaryColor: '#2563EB', secondaryColor: '#FFFFFF', iconType: 'badge', defaultDurationUs: 3_500_000, previewEmoji: '🛡️' },
    { id: 'stk_spoiler', presetId: 'stk_spoiler', category: 'badge', name: 'Tem SPOILER ALERT', label: '⚠ SPOILER', desc: 'Cảnh báo tiết lộ nội dung phim / truyện', primaryColor: '#F59E0B', secondaryColor: '#0F172A', iconType: 'badge', defaultDurationUs: 2_500_000, previewEmoji: '⚠️' },
    { id: 'stk_must_watch', presetId: 'stk_must_watch', category: 'badge', name: 'Tem XEM ĐẾN CUỐI', label: '👀 WAIT FOR IT', desc: 'Nhãn giữ chân người xem tới giây cuối', primaryColor: '#7C3AED', secondaryColor: '#FFFFFF', iconType: 'badge', defaultDurationUs: 3_000_000, previewEmoji: '👀' },
    // +12 Annotation & Tutorial Stickers
    { id: 'ann_arrow_red', presetId: 'ann_arrow_red', category: 'annotation', name: 'Mũi Tên Đỏ Nhấn Mạnh', label: 'TẠI ĐÂY', desc: 'Mũi tên đỏ cỡ lớn trỏ vào điểm quan trọng', primaryColor: '#EF4444', secondaryColor: '#FFFFFF', iconType: 'arrow', defaultDurationUs: 2_500_000, previewEmoji: '➡️' },
    { id: 'ann_arrow_yellow', presetId: 'ann_arrow_yellow', category: 'annotation', name: 'Mũi Tên Vàng Review', label: 'XEM KỸ', desc: 'Mũi tên vàng sáng cho hướng dẫn công nghệ', primaryColor: '#FACC15', secondaryColor: '#09090B', iconType: 'arrow', defaultDurationUs: 2_500_000, previewEmoji: '↘️' },
    { id: 'ann_circle_yellow', presetId: 'ann_circle_yellow', category: 'annotation', name: 'Khoanh Tròn Vàng Rực', label: 'CHÚ Ý', desc: 'Vòng khoanh vàng nổi bật nút bấm trên app', primaryColor: '#FACC15', secondaryColor: '#FEF08A', iconType: 'circle', defaultDurationUs: 2_500_000, previewEmoji: '🟡' },
    { id: 'ann_circle_cyan', presetId: 'ann_circle_cyan', category: 'annotation', name: 'Khoanh Tròn Neon Xanh', label: 'FOCUS', desc: 'Vòng khoanh cyan nét mảnh hiện đại', primaryColor: '#22D3EE', secondaryColor: '#FFFFFF', iconType: 'circle', defaultDurationUs: 2_500_000, previewEmoji: '⭕' },
    { id: 'ann_check_ok', presetId: 'ann_check_ok', category: 'annotation', name: 'Dấu Tích Xanh Nên Làm', label: '✓ NÊN LÀM', desc: 'Huy hiệu tích xanh minh họa cách làm đúng', primaryColor: '#10B981', secondaryColor: '#FFFFFF', iconType: 'badge', defaultDurationUs: 2_500_000, previewEmoji: '✔️' },
    { id: 'ann_cross_no', presetId: 'ann_cross_no', category: 'annotation', name: 'Dấu X Đỏ Sai Lầm', label: '✕ TRÁNH', desc: 'Huy hiệu X đỏ gạch bỏ lỗi sai thường gặp', primaryColor: '#EF4444', secondaryColor: '#FFFFFF', iconType: 'badge', defaultDurationUs: 2_500_000, previewEmoji: '❌' },
    { id: 'ann_key_cmd_z', presetId: 'ann_key_cmd_z', category: 'annotation', name: 'Phím Tắt Keyboard Key', label: '⌘ + B SPLIT', desc: 'Minh họa tổ hợp phím khi quay tutorial Mac', primaryColor: '#334155', secondaryColor: '#F8FAFC', iconType: 'badge', defaultDurationUs: 3_000_000, previewEmoji: '⌨️' },
    { id: 'ann_cursor_gold', presetId: 'ann_cursor_gold', category: 'annotation', name: 'Con Trỏ Bấm Chọn', label: 'CLICK ĐÂY', desc: 'Con trỏ kèm vòng sóng nhấn chuột trái', primaryColor: '#FACC15', secondaryColor: '#FFFFFF', iconType: 'cursor', defaultDurationUs: 2_000_000, previewEmoji: '👆' },
    { id: 'ann_vs_badge', presetId: 'ann_vs_badge', category: 'annotation', name: 'Huy Hiệu So Sánh VS', label: '⚡ VS ⚡', desc: 'Nhãn đặt ở giữa màn hình khi chia đôi so sánh', primaryColor: '#F43F5E', secondaryColor: '#FACC15', iconType: 'badge', defaultDurationUs: 3_500_000, previewEmoji: '🆚' },
    { id: 'ann_question', presetId: 'ann_question', category: 'annotation', name: 'Dấu Hỏi Chấm Hài Hước', label: '??? GÌ VẬY', desc: 'Sticker dấu ??? bật nảy khi có tình huống lạ', primaryColor: '#FB923C', secondaryColor: '#FFFFFF', iconType: 'badge', defaultDurationUs: 2_000_000, previewEmoji: '❓' },
    { id: 'ann_exclaim', presetId: 'ann_exclaim', category: 'annotation', name: 'Dấu Chấm Than Bất Ngờ', label: '!!! SỐC', desc: 'Chấm than đỏ giật nảy theo SFX Pop', primaryColor: '#EF4444', secondaryColor: '#FEF08A', iconType: 'badge', defaultDurationUs: 2_000_000, previewEmoji: '❗' },
    { id: 'ann_timer_sec', presetId: 'ann_timer_sec', category: 'annotation', name: 'Đồng Hồ Đếm 5-4-3-2-1', label: 'COUNTDOWN', desc: 'Đồng hồ đếm ngược thời gian thử thách', primaryColor: '#38BDF8', secondaryColor: '#FFFFFF', iconType: 'countdown', defaultDurationUs: 3_000_000, previewEmoji: '⏰' },
    // +10 Frames & Camera HUDs
    { id: 'frm_iphone_dynamic', presetId: 'frm_iphone_dynamic', category: 'frame', name: 'Khung iPhone Dynamic Frame', label: '9:16 PRO FRAME', desc: 'Khung viền bo tròn mô phỏng màn hình iPhone', primaryColor: '#94A3B8', secondaryColor: '#0F172A', iconType: 'rec', defaultDurationUs: 6_000_000, previewEmoji: '📱' },
    { id: 'frm_sony_osd', presetId: 'frm_sony_osd', category: 'frame', name: 'Khung Ngắm Sony Alpha 4K', label: 'STBY 4K · F1.4', desc: 'HUD thông số máy quay chuyên nghiệp 4 góc', primaryColor: '#FFFFFF', secondaryColor: '#EF4444', iconType: 'rec', defaultDurationUs: 6_000_000, previewEmoji: '📷' },
    { id: 'frm_vhs_osd', presetId: 'frm_vhs_osd', category: 'frame', name: 'Khung Băng Từ VHS 1998', label: 'PLAY ▶ SP', desc: 'Chữ xanh góc trên máy quay băng năm 90', primaryColor: '#22C55E', secondaryColor: '#FFFFFF', iconType: 'rec', defaultDurationUs: 6_000_000, previewEmoji: '📼' },
    { id: 'frm_macos_window', presetId: 'frm_macos_window', category: 'frame', name: 'Thanh Cửa Sổ macOS Tahoe', label: 'STUDIO PRO', desc: 'Khung cửa sổ kính mờ với 3 nút đèn giao thông', primaryColor: '#E2E8F0', secondaryColor: '#22D3EE', iconType: 'badge', defaultDurationUs: 5_000_000, previewEmoji: '🖥️' },
    { id: 'frm_cine_bars', presetId: 'frm_cine_bars', category: 'frame', name: 'Viền Khung Ngắm Điện Ảnh', label: '2.39:1 SCOPE', desc: 'Khung căn thước tỉ lệ rạp chiếu phim', primaryColor: '#FACC15', secondaryColor: '#09090B', iconType: 'rec', defaultDurationUs: 6_000_000, previewEmoji: '🎬' },
    { id: 'frm_cyber_corners', presetId: 'frm_cyber_corners', category: 'frame', name: 'Khung Mục Tiêu Cyberpunk', label: 'TARGET LOCK', desc: '4 góc quét công nghệ cyan cho Review / Gaming', primaryColor: '#22D3EE', secondaryColor: '#A855F7', iconType: 'rec', defaultDurationUs: 5_000_000, previewEmoji: '🎯' },
    { id: 'frm_polaroid_white', presetId: 'frm_polaroid_white', category: 'frame', name: 'Nhãn Ảnh Polaroid 2026', label: 'MEMORIES ♥', desc: 'Thẻ ghi chú đáy ảnh phim chụp lấy liền', primaryColor: '#F8FAFC', secondaryColor: '#0F172A', iconType: 'badge', defaultDurationUs: 5_000_000, previewEmoji: '🖼️' },
    { id: 'frm_spotify_card', presetId: 'frm_spotify_card', category: 'frame', name: 'Thẻ Phát Nhạc Minimal Card', label: '♫ PLAYING NOW', desc: 'Thanh player nhạc có sóng Equalizer góc dưới', primaryColor: '#10B981', secondaryColor: '#FFFFFF', iconType: 'wave', defaultDurationUs: 5_000_000, previewEmoji: '🎧' },
    { id: 'frm_breaking_ticker', presetId: 'frm_breaking_ticker', category: 'frame', name: 'Thanh Thời Sự Tin Nhanh', label: '24H NEWS LIVE', desc: 'Huy hiệu bản tin chuyên nghiệp góc màn hình', primaryColor: '#DC2626', secondaryColor: '#FFFFFF', iconType: 'badge', defaultDurationUs: 5_000_000, previewEmoji: '📺' },
    { id: 'frm_podcast_wave', presetId: 'frm_podcast_wave', category: 'frame', name: 'Khung Sóng Âm Podcast', label: 'VOICE PODCAST', desc: 'Sóng âm cân xứng trang trí clip nói chuyện', primaryColor: '#C084FC', secondaryColor: '#22D3EE', iconType: 'wave', defaultDurationUs: 5_000_000, previewEmoji: '🎤' },
    // +2 GPU Particles (Total 8)
    { id: 'ptc_embers', presetId: 'ptc_embers', category: 'particle', name: 'Tàn Lửa Bay Lên', desc: 'Hạt tàn lửa đỏ cam bay ngược cho cảnh hành động', primaryColor: '#F97316', secondaryColor: '#FACC15', particleType: 'dust', defaultDurationUs: 6_000_000, previewEmoji: '🔥' },
    { id: 'ptc_stars', presetId: 'ptc_stars', category: 'particle', name: 'Ngôi Sao Bạc Lấp Lánh', desc: 'Hạt ánh sao trắng xanh lấp lánh nền tối', primaryColor: '#E0F2FE', secondaryColor: '#38BDF8', particleType: 'bokeh', defaultDurationUs: 6_000_000, previewEmoji: '🌠' },
    ...CAPCUT_CLONED_STICKERS,
];
export const STICKER_CATEGORIES: Array<{ id: StickerCategory | 'all'; label: string }> = [
    { id: 'all', label: `Tất cả (${STICKERS_CATALOG.length})` },
    { id: 'creator', label: `Creator & CapCut (${STICKERS_CATALOG.filter((s) => s.category === 'creator').length})` },
    { id: 'badge', label: `Nhãn & Emoji (${STICKERS_CATALOG.filter((s) => s.category === 'badge').length})` },
    { id: 'annotation', label: `Khoanh & Mũi tên (${STICKERS_CATALOG.filter((s) => s.category === 'annotation').length})` },
    { id: 'lottie', label: `Lottie Vector (${STICKERS_CATALOG.filter((s) => s.category === 'lottie').length})` },
    { id: 'frame', label: `Khung Hình & HUD (${STICKERS_CATALOG.filter((s) => s.category === 'frame').length})` },
    { id: 'particle', label: `Hạt Bay GPU (${STICKERS_CATALOG.filter((s) => s.category === 'particle').length})` },
];
