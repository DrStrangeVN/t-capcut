

export type TransitionCategory = 'camera' | 'light' | 'geometric' | 'glitch';
export interface TransitionPreset {
    id: string;
    transIndex: number;
    name: string;
    category: TransitionCategory;
    categoryLabel: string;
    desc: string;
    defaultDurationUs: number;
    recommendedSfxId?: string;
}

export const TRANSITION_CATEGORIES: Array<{ id: TransitionCategory | 'all'; label: string }> = [
    { id: 'all', label: 'Tất cả (50)' },
    { id: 'camera', label: 'Camera' },
    { id: 'light', label: 'Ánh sáng' },
    { id: 'geometric', label: 'Hình học' },
    { id: 'glitch', label: 'Glitch & VFX' },
];
export const TRANSITIONS_CATALOG: TransitionPreset[] = [
    // Camera & Motion (1..7)
    { id: 'whip_left', transIndex: 1, name: 'Whip Pan Left', category: 'camera', categoryLabel: 'Camera', desc: 'Lia máy nhanh sang trái kèm motion blur', defaultDurationUs: 380_000, recommendedSfxId: 'sfx_whip_swish' },
    { id: 'whip_right', transIndex: 2, name: 'Whip Pan Right', category: 'camera', categoryLabel: 'Camera', desc: 'Lia máy nhanh sang phải kèm motion blur', defaultDurationUs: 380_000, recommendedSfxId: 'sfx_whip_swish' },
    { id: 'whip_up', transIndex: 3, name: 'Whip Pan Up', category: 'camera', categoryLabel: 'Camera', desc: 'Hất máy lên trên chuyển cảnh mượt', defaultDurationUs: 380_000, recommendedSfxId: 'sfx_fast_whoosh' },
    { id: 'whip_down', transIndex: 4, name: 'Whip Pan Down', category: 'camera', categoryLabel: 'Camera', desc: 'Hạ máy xuống dưới chuyển cảnh nhanh', defaultDurationUs: 380_000, recommendedSfxId: 'sfx_fast_whoosh' },
    { id: 'zoom_in', transIndex: 5, name: 'Zoom In Pull', category: 'camera', categoryLabel: 'Camera', desc: 'Hút vào tâm clip sau kèm mờ tốc độ', defaultDurationUs: 450_000, recommendedSfxId: 'sfx_deep_whoosh' },
    { id: 'zoom_out', transIndex: 6, name: 'Zoom Out Push', category: 'camera', categoryLabel: 'Camera', desc: 'Thu phóng lùi mở rộng sang cảnh mới', defaultDurationUs: 450_000, recommendedSfxId: 'sfx_air_pass' },
    { id: 'spin', transIndex: 7, name: 'Spin Vortex 360°', category: 'camera', categoryLabel: 'Camera', desc: 'Xoay xoáy ốc tốc độ cao giữa 2 cảnh', defaultDurationUs: 500_000, recommendedSfxId: 'sfx_whip_swish' },
    // Light & Film (8..12)
    { id: 'dissolve', transIndex: 8, name: 'Cross Dissolve', category: 'light', categoryLabel: 'Ánh sáng', desc: 'Hòa tan chéo điện ảnh giữa Clip A & B', defaultDurationUs: 600_000 },
    { id: 'dip_black', transIndex: 9, name: 'Dip to Black', category: 'light', categoryLabel: 'Ánh sáng', desc: 'Chuyển qua nền đen chuyển hồi chuyên nghiệp', defaultDurationUs: 700_000 },
    { id: 'flash_white', transIndex: 10, name: 'Camera Flash White', category: 'light', categoryLabel: 'Ánh sáng', desc: 'Chớp sáng trắng đúng nhịp beat', defaultDurationUs: 350_000, recommendedSfxId: 'sfx_camera_shutter' },
    { id: 'film_burn', transIndex: 11, name: 'Film Burn Flash', category: 'light', categoryLabel: 'Ánh sáng', desc: 'Cháy phim analog cam rực giữa 2 clip', defaultDurationUs: 550_000, recommendedSfxId: 'sfx_air_pass' },
    { id: 'light_leak', transIndex: 12, name: 'Light Leak Sweep', category: 'light', categoryLabel: 'Ánh sáng', desc: 'Quét tia nắng vàng sang cảnh mới', defaultDurationUs: 600_000, recommendedSfxId: 'sfx_sparkle_magic' },
    // Geometric & Mask (13..18)
    { id: 'wipe_left', transIndex: 13, name: 'Wipe Left', category: 'geometric', categoryLabel: 'Hình học', desc: 'Gạt dải mịn từ phải qua trái', defaultDurationUs: 450_000, recommendedSfxId: 'sfx_fast_whoosh' },
    { id: 'wipe_right', transIndex: 14, name: 'Wipe Right', category: 'geometric', categoryLabel: 'Hình học', desc: 'Gạt dải mịn từ trái qua phải', defaultDurationUs: 450_000, recommendedSfxId: 'sfx_fast_whoosh' },
    { id: 'iris_circle', transIndex: 15, name: 'Iris Circle Open', category: 'geometric', categoryLabel: 'Hình học', desc: 'Mở vòng tròn từ tâm khung hình', defaultDurationUs: 550_000, recommendedSfxId: 'sfx_bubble_pop' },
    { id: 'split_curtains', transIndex: 16, name: 'Split Curtains', category: 'geometric', categoryLabel: 'Hình học', desc: 'Tách màn đôi sang 2 bên mở cảnh mới', defaultDurationUs: 500_000, recommendedSfxId: 'sfx_air_pass' },
    { id: 'clock_wipe', transIndex: 17, name: 'Clock Radial Wipe', category: 'geometric', categoryLabel: 'Hình học', desc: 'Quét kim đồng hồ 360°', defaultDurationUs: 550_000, recommendedSfxId: 'sfx_clock_tick' },
    { id: 'diagonal_slash', transIndex: 18, name: 'Diagonal Slash', category: 'geometric', categoryLabel: 'Hình học', desc: 'Đường chéo sắc nét cắt chuyển cảnh', defaultDurationUs: 420_000, recommendedSfxId: 'sfx_whip_swish' },
    // Glitch & Creative (19..24)
    { id: 'glitch', transIndex: 19, name: 'Glitch Tear', category: 'glitch', categoryLabel: 'Glitch & VFX', desc: 'Nhiễu sóng TV xé hình sang clip B', defaultDurationUs: 400_000, recommendedSfxId: 'sfx_glitch_sweep' },
    { id: 'chromatic', transIndex: 20, name: 'Chromatic Whip', category: 'glitch', categoryLabel: 'Glitch & VFX', desc: 'Tách kênh màu RGB phóng giật mạnh', defaultDurationUs: 420_000, recommendedSfxId: 'sfx_glitch_sweep' },
    { id: 'pixel_morph', transIndex: 21, name: 'Pixelate Morph', category: 'glitch', categoryLabel: 'Glitch & VFX', desc: 'Vỡ hạt pixel rồi tái tạo thành cảnh B', defaultDurationUs: 500_000, recommendedSfxId: 'sfx_laser_zap' },
    { id: 'water_ripple', transIndex: 22, name: 'Water Ripple Wave', category: 'glitch', categoryLabel: 'Glitch & VFX', desc: 'Gợn sóng mặt nước lan từ tâm', defaultDurationUs: 600_000, recommendedSfxId: 'sfx_bubble_pop' },
    { id: 'swirl_blur', transIndex: 23, name: 'Swirl Blur Warp', category: 'glitch', categoryLabel: 'Glitch & VFX', desc: 'Uốn xoáy mượt mà giữa hai khung hình', defaultDurationUs: 520_000, recommendedSfxId: 'sfx_deep_whoosh' },
    { id: 'shake_cut', transIndex: 24, name: 'Impact Shake Cut', category: 'glitch', categoryLabel: 'Glitch & VFX', desc: 'Giật rung mạnh tại điểm chuyển clip', defaultDurationUs: 350_000, recommendedSfxId: 'sfx_punch_hit' },
    // v4.0 3D, Matte & Motion Transitions (25..32)
    { id: 'cube_turn', transIndex: 25, name: '3D Cube Perspective Spin', category: 'geometric', categoryLabel: 'Hình học', desc: 'Xoay khối lập phương 3D có chiều sâu sang cảnh B', defaultDurationUs: 550_000, recommendedSfxId: 'sfx_deep_whoosh' },
    { id: 'card_flip', transIndex: 26, name: '3D Card Flip', category: 'geometric', categoryLabel: 'Hình học', desc: 'Lật thẻ 3D ngang giữa hai clip nhanh gọn', defaultDurationUs: 480_000, recommendedSfxId: 'sfx_page_flip' },
    { id: 'page_peel', transIndex: 27, name: 'Cinema Page Peel', category: 'geometric', categoryLabel: 'Hình học', desc: 'Cuộn góc trang giấy hé lộ khung hình tiếp theo', defaultDurationUs: 600_000, recommendedSfxId: 'sfx_page_flip' },
    { id: 'luma_fade', transIndex: 28, name: 'Luma Cloud Matte', category: 'light', categoryLabel: 'Ánh sáng', desc: 'Chuyển cảnh mượt từ vùng sáng sang tối', defaultDurationUs: 620_000, recommendedSfxId: 'sfx_air_pass' },
    { id: 'whip_zoom_blur', transIndex: 29, name: 'Whip Zoom Beat Cut', category: 'camera', categoryLabel: 'Camera', desc: 'Phóng tốc độ kết hợp lia ống kính chuẩn Beat-Sync', defaultDurationUs: 380_000, recommendedSfxId: 'sfx_whip_swish' },
    { id: 'morph_dissolve', transIndex: 30, name: 'Talking-Head Morph Cut', category: 'camera', categoryLabel: 'Camera', desc: 'Hòa tan mềm kèm bù phơi sáng cho đoạn cắt Talking Head', defaultDurationUs: 320_000 },
    { id: 'mosaic_tiles', transIndex: 31, name: 'Mosaic Glass Tiles', category: 'geometric', categoryLabel: 'Hình học', desc: 'Chia ô vuông pha lê lật chuyển từng vùng', defaultDurationUs: 540_000, recommendedSfxId: 'sfx_bubble_pop' },
    { id: 'radial_rgb_flash', transIndex: 32, name: 'Radial RGB Hyper Flash', category: 'glitch', categoryLabel: 'Glitch & VFX', desc: 'Chớp sáng tách kênh màu tỏa tâm cho Music Video', defaultDurationUs: 400_000, recommendedSfxId: 'sfx_bass_drop' },
    // v5.0 Extended CapCut Transitions (33..50)
    { id: 'venetian_blinds', transIndex: 33, name: 'Venetian Blinds', category: 'geometric', categoryLabel: 'Hình học', desc: 'Rèm cửa chớp ngang lật đồng bộ sang cảnh mới', defaultDurationUs: 520_000, recommendedSfxId: 'sfx_fast_whoosh' },
    { id: 'heart_reveal', transIndex: 34, name: 'Romantic Heart Reveal', category: 'geometric', categoryLabel: 'Hình học', desc: 'Mở rộng hình trái tim từ giữa màn hình', defaultDurationUs: 600_000, recommendedSfxId: 'sfx_sparkle_magic' },
    { id: 'star_wipe', transIndex: 35, name: 'Starburst Mask Wipe', category: 'geometric', categoryLabel: 'Hình học', desc: 'Ngôi sao 5 cánh phóng to mở cảnh kế tiếp', defaultDurationUs: 540_000, recommendedSfxId: 'sfx_sparkle_magic' },
    { id: 'burn_paper', transIndex: 36, name: 'Burn Paper Edge', category: 'light', categoryLabel: 'Ánh sáng', desc: 'Lửa cháy lan viền giấy từ tâm để lộ Clip B', defaultDurationUs: 640_000, recommendedSfxId: 'sfx_air_pass' },
    { id: 'shutter_freeze', transIndex: 37, name: 'DSLR Shutter Blackout', category: 'camera', categoryLabel: 'Camera', desc: 'Màn trập máy ảnh đóng sập chuyển cảnh gắt', defaultDurationUs: 320_000, recommendedSfxId: 'sfx_camera_shutter' },
    { id: 'split_slide', transIndex: 38, name: 'Split Opposite Slide', category: 'geometric', categoryLabel: 'Hình học', desc: 'Nửa trên trượt trái, nửa dưới trượt phải siêu mượt', defaultDurationUs: 480_000, recommendedSfxId: 'sfx_whip_swish' },
    { id: 'glitch_tear_v2', transIndex: 39, name: 'VHS Tape Tear Cut', category: 'glitch', categoryLabel: 'Glitch & VFX', desc: 'Nhiễu băng VHS kéo giật răng cưa chuyển cảnh', defaultDurationUs: 440_000, recommendedSfxId: 'sfx_glitch_sweep' },
    { id: 'pull_in_blur', transIndex: 40, name: 'Pull In Hyper Blur', category: 'camera', categoryLabel: 'Camera', desc: 'Lao vào trung tâm kèm hiệu ứng Motion Blur cực mạnh', defaultDurationUs: 380_000, recommendedSfxId: 'sfx_deep_whoosh' },
    { id: 'pull_out_blur', transIndex: 41, name: 'Pull Out Elastic Bounce', category: 'camera', categoryLabel: 'Camera', desc: 'Thu phóng đàn hồi lùi ra cảnh toàn', defaultDurationUs: 420_000, recommendedSfxId: 'sfx_fast_whoosh' },
    { id: 'cross_zoom_flare', transIndex: 42, name: 'Cross Zoom Flare', category: 'light', categoryLabel: 'Ánh sáng', desc: 'Phóng cận kết hợp lóe tia sáng anamorphic', defaultDurationUs: 460_000, recommendedSfxId: 'sfx_reverse_cymbal' },
    { id: 'checker_flip', transIndex: 43, name: 'Checkerboard Flip 3D', category: 'geometric', categoryLabel: 'Hình học', desc: 'Bàn cờ caro xoay lật từng ô chuyển sang cảnh B', defaultDurationUs: 580_000, recommendedSfxId: 'sfx_page_flip' },
    { id: 'liquid_morph', transIndex: 44, name: 'Liquid Glass Wave', category: 'glitch', categoryLabel: 'Glitch & VFX', desc: 'Gợn sóng lỏng tan chảy pha trộn giữa hai cảnh', defaultDurationUs: 560_000, recommendedSfxId: 'sfx_bubble_pop' },
    { id: 'rgb_slice_lr', transIndex: 45, name: 'RGB Horizontal Slices', category: 'glitch', categoryLabel: 'Glitch & VFX', desc: 'Cắt từng dải ngang xen kẽ lệch kênh màu RGB', defaultDurationUs: 400_000, recommendedSfxId: 'sfx_glitch_sweep' },
    { id: 'door_open_3d', transIndex: 46, name: 'Cinema Door Open', category: 'geometric', categoryLabel: 'Hình học', desc: 'Mở cánh cửa đôi hé lộ khung cảnh phía sau', defaultDurationUs: 550_000, recommendedSfxId: 'sfx_air_pass' },
    { id: 'spiral_vortex', transIndex: 47, name: 'Cosmic Spiral Spin', category: 'camera', categoryLabel: 'Camera', desc: 'Xoáy trôn ốc 720 độ hút mượt vào giữa', defaultDurationUs: 520_000, recommendedSfxId: 'sfx_whip_swish' },
    { id: 'luma_melt', transIndex: 48, name: 'Sunlight Glow Melt', category: 'light', categoryLabel: 'Ánh sáng', desc: 'Tan chảy ánh sáng vàng dịu ấm áp cho Vlog', defaultDurationUs: 600_000, recommendedSfxId: 'sfx_sparkle_magic' },
    { id: 'film_roll_up', transIndex: 49, name: 'Analog Film Roll Scroll', category: 'camera', categoryLabel: 'Camera', desc: 'Cuộn khung phim thẳng đứng kiểu máy chiếu 35mm', defaultDurationUs: 460_000, recommendedSfxId: 'sfx_fast_whoosh' },
    { id: 'flash_black_cut', transIndex: 50, name: 'Strobe Black Beat Cut', category: 'light', categoryLabel: 'Ánh sáng', desc: 'Nháy đen chớp nhanh đúng nhịp trống EDM/Phonk', defaultDurationUs: 300_000, recommendedSfxId: 'sfx_punch_hit' },
];
export const TRANSITION_BY_ID: Record<string, TransitionPreset> = Object.fromEntries(TRANSITIONS_CATALOG.map((t) => [t.id, t]));
