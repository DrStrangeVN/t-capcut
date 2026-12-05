import type { ClipAnimComboId, ClipAnimInId, ClipAnimOutId, StickerState } from '@t-capcut/schema';

export interface AnimationPresetItem<T extends string = string> {
    id: T;
    name: string;
    desc: string;
    group: 'in' | 'out' | 'combo';
    accent: string;
}

export const CLIP_ANIM_IN_CATALOG: Array<AnimationPresetItem<ClipAnimInId>> = [
    { id: 'none', name: 'Không dùng', desc: 'Tắt hiệu ứng mở đầu', group: 'in', accent: '#64748b' },
    { id: 'fade_in', name: 'Mờ dần vào', desc: 'Tăng độ rõ êm ái', group: 'in', accent: '#38bdf8' },
    { id: 'zoom_in', name: 'Phóng vào', desc: 'Phóng mượt vào khung', group: 'in', accent: '#22d3ee' },
    { id: 'zoom_slam', name: 'Đập mạnh Slam', desc: 'Phóng lớn đập gọn đúng beat', group: 'in', accent: '#f43f5e' },
    { id: 'blur_zoom_in', name: 'Blur Zoom Vào', desc: 'Phóng nhanh kèm mờ chuyển động', group: 'in', accent: '#a855f7' },
    { id: 'whip_left_in', name: 'Lia Trái Gấp', desc: 'Lia camera tốc độ cao từ phải sang', group: 'in', accent: '#06b6d4' },
    { id: 'whip_right_in', name: 'Lia Phải Gấp', desc: 'Lia camera tốc độ cao từ trái sang', group: 'in', accent: '#06b6d4' },
    { id: 'slide_left', name: 'Trượt Trái', desc: 'Trượt nhẹ từ cạnh phải vào', group: 'in', accent: '#6366f1' },
    { id: 'slide_right', name: 'Trượt Phải', desc: 'Trượt nhẹ từ cạnh trái vào', group: 'in', accent: '#6366f1' },
    { id: 'slide_up', name: 'Trượt Lên', desc: 'Đẩy từ đáy màn hình lên', group: 'in', accent: '#10b981' },
    { id: 'slide_down', name: 'Trượt Xuống', desc: 'Rơi từ đỉnh màn hình xuống', group: 'in', accent: '#10b981' },
    { id: 'shake_in', name: 'Rung Mạnh Vào', desc: 'Rung giật năng lượng cao', group: 'in', accent: '#f97316' },
    { id: 'bounce_in', name: 'Nảy Bật Vào', desc: 'Nảy đàn hồi vui tươi', group: 'in', accent: '#eab308' },
    { id: 'elastic_pop', name: 'Bật Lò Xo', desc: 'Phóng nảy overshoot chuẩn CapCut', group: 'in', accent: '#ec4899' },
    { id: 'spin_in', name: 'Xoay Vào', desc: 'Xoay vòng kèm phóng to', group: 'in', accent: '#8b5cf6' },
    { id: 'flip_3d_x', name: 'Lật 3D Dọc', desc: 'Lật thẻ 3D theo trục ngang', group: 'in', accent: '#14b8a6' },
    { id: 'flip_3d_y', name: 'Lật 3D Ngang', desc: 'Lật thẻ 3D theo trục dọc', group: 'in', accent: '#14b8a6' },
    { id: 'swing_in', name: 'Đu Đưa Vào', desc: 'Đu cánh cửa từ góc vào khung', group: 'in', accent: '#f59e0b' },
    { id: 'glitch_in', name: 'Glitch Điện Tử', desc: 'Giật lệch tín hiệu vào cảnh', group: 'in', accent: '#e11d48' },
];
export const CLIP_ANIM_OUT_CATALOG: Array<AnimationPresetItem<ClipAnimOutId>> = [
    { id: 'none', name: 'Không dùng', desc: 'Tắt hiệu ứng kết thúc', group: 'out', accent: '#64748b' },
    { id: 'fade_out', name: 'Mờ dần ra', desc: 'Giảm opacity mượt về 0', group: 'out', accent: '#38bdf8' },
    { id: 'zoom_out', name: 'Thu nhỏ ra', desc: 'Thu nhỏ khung hình dần', group: 'out', accent: '#22d3ee' },
    { id: 'zoom_out_bounce', name: 'Thu Nảy Ra', desc: 'Nhấn nhẹ rồi thu nhanh ra', group: 'out', accent: '#ec4899' },
    { id: 'blur_zoom_out', name: 'Blur Zoom Ra', desc: 'Phóng bật mờ ra ngoài', group: 'out', accent: '#a855f7' },
    { id: 'slide_left', name: 'Trượt Trái Ra', desc: 'Đẩy ra khỏi cạnh trái', group: 'out', accent: '#6366f1' },
    { id: 'slide_right', name: 'Trượt Phải Ra', desc: 'Đẩy ra khỏi cạnh phải', group: 'out', accent: '#6366f1' },
    { id: 'slide_up', name: 'Trượt Lên Ra', desc: 'Bay lên trên khỏi khung', group: 'out', accent: '#10b981' },
    { id: 'slide_down', name: 'Rơi Xuống Ra', desc: 'Rơi xuống dưới màn hình', group: 'out', accent: '#10b981' },
    { id: 'spin_out', name: 'Xoay Ra', desc: 'Xoay thu nhỏ biến mất', group: 'out', accent: '#8b5cf6' },
    { id: 'flip_3d_out', name: 'Lật 3D Ra', desc: 'Gập thẻ 3D biến mất', group: 'out', accent: '#14b8a6' },
    { id: 'whip_out', name: 'Lia Nhanh Ra', desc: 'Lia gấp chuyển cảnh', group: 'out', accent: '#06b6d4' },
    { id: 'shrink_drop', name: 'Rơi Thu Nhỏ', desc: 'Nghiêng nhẹ và rơi mất', group: 'out', accent: '#f59e0b' },
    { id: 'glitch_out', name: 'Glitch Tắt', desc: 'Nhiễu giật tắt khung hình', group: 'out', accent: '#e11d48' },
    { id: 'shake_out', name: 'Rung Tắt', desc: 'Rung mạnh rồi mờ biến mất', group: 'out', accent: '#f97316' },
];
export const CLIP_ANIM_COMBO_CATALOG: Array<AnimationPresetItem<ClipAnimComboId>> = [
    { id: 'none', name: 'Không dùng', desc: 'Tắt chuyển động kết hợp', group: 'combo', accent: '#64748b' },
    { id: 'pendulum', name: 'Con Lắc 1 (Pendulum)', desc: 'Lắc qua lại đều theo nhịp', group: 'combo', accent: '#22d3ee' },
    { id: 'wobble', name: 'Bồng Bềnh Wobble', desc: 'Nghiêng bồng bềnh mềm mại', group: 'combo', accent: '#38bdf8' },
    { id: 'beat_pulse', name: 'Nhịp Tim Beat Pulse', desc: 'Phóng nhún đều theo phách', group: 'combo', accent: '#f43f5e' },
    { id: 'zoom_bounce', name: 'Zoom Bật Nảy', desc: 'Phóng lớn rồi nhún mượt', group: 'combo', accent: '#ec4899' },
    { id: 'distort_swing', name: 'Đu Biến Dạng', desc: 'Đu nghiêng kèm co giãn mạnh', group: 'combo', accent: '#a855f7' },
    { id: 'rock_vertical', name: 'Lắc Dọc (Rock V)', desc: 'Lắc lên xuống chuẩn TikTok Velocity', group: 'combo', accent: '#f97316' },
    { id: 'rock_horizontal', name: 'Lắc Ngang (Rock H)', desc: 'Lắc ngang trái-phải theo beat', group: 'combo', accent: '#f59e0b' },
    { id: 'handheld_float', name: 'Cầm Tay Tự Nhiên', desc: 'Chuyển động camera cầm tay êm', group: 'combo', accent: '#10b981' },
    { id: 'bounce_3d', name: 'Nảy 3D Pop', desc: 'Nảy bật theo nhịp + nghiêng nhẹ', group: 'combo', accent: '#6366f1' },
    { id: 'whip_zoom_loop', name: 'Đẩy Zoom Sâu', desc: 'Phóng sâu nhanh rồi bật ngược', group: 'combo', accent: '#06b6d4' },
    { id: 'distort_left', name: 'Kéo Lệch Trái', desc: 'Vào trái mạnh rồi cân bằng', group: 'combo', accent: '#e11d48' },
    { id: 'distort_right', name: 'Kéo Lệch Phải', desc: 'Vào phải mạnh rồi cân bằng', group: 'combo', accent: '#e11d48' },
    { id: 'film_jitter', name: 'Rung Phim 16mm', desc: 'Rung nhẹ kiểu máy chiếu cổ điển', group: 'combo', accent: '#ca8a04' },
    { id: 'ken_burns_in', name: 'Ken Burns Phóng Chậm', desc: 'Phóng đều điện ảnh 1.0 → 1.18', group: 'combo', accent: '#14b8a6' },
    { id: 'ken_burns_out', name: 'Ken Burns Lùi Chậm', desc: 'Lùi góc rộng 1.18 → 1.0', group: 'combo', accent: '#14b8a6' },
    { id: 'spin_pendulum', name: 'Xoay Con Lắc Mạnh', desc: 'Vào xoay + đu chậm giữ lực', group: 'combo', accent: '#8b5cf6' },
];
export const STICKER_ANIM_IN_OPTIONS: Array<{ id: NonNullable<StickerState['animationIn']>; label: string }> = [
    { id: 'none', label: 'Không' },
    { id: 'pop', label: 'Bật Pop' },
    { id: 'elastic_pop', label: 'Lò Xo Đàn Hồi' },
    { id: 'fade', label: 'Mờ Vào' },
    { id: 'slide_up', label: 'Trượt Lên' },
    { id: 'slide_down', label: 'Rơi Xuống' },
    { id: 'zoom_slam', label: 'Đập Slam' },
    { id: 'spin_in', label: 'Xoay Vào' },
    { id: 'glitch_in', label: 'Glitch Vào' },
];
export const STICKER_ANIM_OUT_OPTIONS: Array<{ id: NonNullable<StickerState['animationOut']>; label: string }> = [
    { id: 'none', label: 'Không' },
    { id: 'fade', label: 'Mờ Ra' },
    { id: 'pop', label: 'Thu Pop' },
    { id: 'slide_down', label: 'Rơi Ra' },
    { id: 'zoom_out', label: 'Thu Nhỏ' },
    { id: 'spin_out', label: 'Xoay Ra' },
];
export const STICKER_ANIM_LOOP_OPTIONS: Array<{ id: NonNullable<StickerState['animationLoop']>; label: string }> = [
    { id: 'none', label: 'Tĩnh' },
    { id: 'float', label: 'Trôi Nhẹ' },
    { id: 'pulse', label: 'Nhấp Nhô' },
    { id: 'heartbeat', label: 'Nhịp Tim' },
    { id: 'wobble', label: 'Lắc Đu' },
    { id: 'spin', label: 'Xoay Tròn' },
    { id: 'shake', label: 'Rung Nhanh' },
];
