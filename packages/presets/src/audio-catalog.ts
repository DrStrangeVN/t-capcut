import { US_PER_SEC } from '@t-capcut/schema';

export type AudioPresetKind = 'music' | 'sfx';
export type MusicMood = 'lofi' | 'beatsync' | 'vlog' | 'cinematic' | 'corporate' | 'pop' | 'hiphop' | 'mood';
export type SfxCategory = 'transitions' | 'ui' | 'impacts' | 'vlog' | 'ambience';
export interface AudioPreset {
    id: string;
    kind: AudioPresetKind;
    category: MusicMood | SfxCategory;
    categoryLabel: string;
    name: string;
    desc: string;
    bpm: number;
    durationSec: number;
    filename: string;
    beatsUs: number[];
    structure?: {
        introEndUs: number;
        dropUs: number;
        outroStartUs: number;
    };
}

function buildBeatGrid(bpm: number, durationSec: number): number[] {
    if (bpm <= 0)
        return [];
    const stepUs = Math.round((60 / bpm) * US_PER_SEC);
    const totalUs = Math.round(durationSec * US_PER_SEC);
    const beats = [];
    for (let t = 0; t < totalUs; t += stepUs) {
        beats.push(t);
    }
    return beats;
}
export const AUDIO_MUSIC_CATEGORIES: Array<{ id: MusicMood | 'all'; label: string }> = [
    { id: 'all', label: 'Tất cả Nhạc (45)' },
    { id: 'lofi', label: 'Lo-Fi Chill' },
    { id: 'beatsync', label: 'Beat-Sync' },
    { id: 'hiphop', label: 'Hip-Hop / Phonk' },
    { id: 'vlog', label: 'Vlog Acoustic' },
    { id: 'cinematic', label: 'Cinematic' },
    { id: 'corporate', label: 'Tech / Review' },
    { id: 'pop', label: 'Upbeat Pop' },
    { id: 'mood', label: 'Tâm trạng / Hài' },
];
export const AUDIO_SFX_CATEGORIES: Array<{ id: SfxCategory | 'all'; label: string }> = [
    { id: 'all', label: 'Tất cả SFX (100)' },
    { id: 'transitions', label: 'Whoosh & Chuyển cảnh' },
    { id: 'ui', label: 'Pop & UI' },
    { id: 'impacts', label: 'Bass & Impact' },
    { id: 'vlog', label: 'Vlog & Reaction' },
    { id: 'ambience', label: 'Nền Môi Trường' },
];
const RAW_MUSIC: Array<{ id: string; category: MusicMood; categoryLabel: string; name: string; desc: string; bpm: number; durationSec: number; filename: string }> = [
    // Lo-Fi Chill (3)
    { id: 'mus_lofi_midnight', category: 'lofi', categoryLabel: 'Lo-Fi Chill', name: 'Midnight Study Rhodes', desc: 'Hợp âm Rhodes ấm + vinyl crackle + Reverb Studio 84 BPM', bpm: 84, durationSec: 44, filename: 'mus_lofi_midnight.m4a' },
    { id: 'mus_lofi_rainy', category: 'lofi', categoryLabel: 'Lo-Fi Chill', name: 'Rainy Saigon Cafe', desc: 'Lo-Fi piano thư giãn cấu trúc Intro-Verse-Outro 78 BPM', bpm: 78, durationSec: 46, filename: 'mus_lofi_rainy.m4a' },
    { id: 'mus_lofi_sunset', category: 'lofi', categoryLabel: 'Lo-Fi Chill', name: 'Golden Sunset Tape', desc: 'Âm hưởng tape analog êm dịu + stereo chorus 90 BPM', bpm: 90, durationSec: 42, filename: 'mus_lofi_sunset.m4a' },
    // Beat-Sync / EDM / Phonk (3)
    { id: 'mus_beat_tiktok128', category: 'beatsync', categoryLabel: 'Beat-Sync', name: 'Neon TikTok Pulse 128', desc: 'Kick trống sidechain + Build-up & Drop bùng nổ 128 BPM', bpm: 128, durationSec: 40, filename: 'mus_beat_tiktok128.m4a' },
    { id: 'mus_beat_drift135', category: 'beatsync', categoryLabel: 'Beat-Sync', name: 'Night Drift Cowbell 135', desc: 'Nhịp bass phonk + 808 glide + Drop gắt 135 BPM', bpm: 135, durationSec: 40, filename: 'mus_beat_drift135.m4a' },
    { id: 'mus_beat_cyber120', category: 'beatsync', categoryLabel: 'Beat-Sync', name: 'Cyber Future Bass 120', desc: 'Synth arp + SuperSaw Drop rõ từng phách 120 BPM', bpm: 120, durationSec: 42, filename: 'mus_beat_cyber120.m4a' },
    // Vlog Acoustic (3)
    { id: 'mus_vlog_morning', category: 'vlog', categoryLabel: 'Vlog Acoustic', name: 'Morning Acoustic Pluck', desc: 'Gảy đàn dây tươi sáng, điệp khúc rộn ràng 104 BPM', bpm: 104, durationSec: 44, filename: 'mus_vlog_morning.m4a' },
    { id: 'mus_vlog_coastal', category: 'vlog', categoryLabel: 'Vlog Acoustic', name: 'Coastal Breeze Indie', desc: 'Giai điệu du lịch thoáng đãng có Outro mượt 110 BPM', bpm: 110, durationSec: 44, filename: 'mus_vlog_coastal.m4a' },
    { id: 'mus_vlog_coffee', category: 'vlog', categoryLabel: 'Vlog Acoustic', name: 'Slow Coffee Strings', desc: 'Hợp âm mộc mạc + đàn dây ấm cho Food & Coffee 96 BPM', bpm: 96, durationSec: 45, filename: 'mus_vlog_coffee.m4a' },
    // Cinematic (3)
    { id: 'mus_cine_horizon', category: 'cinematic', categoryLabel: 'Cinematic', name: 'Endless Horizon Pad', desc: 'Pad giao hưởng sâu rộng + Sub Taiko cho Drone 72 BPM', bpm: 72, durationSec: 48, filename: 'mus_cine_horizon.m4a' },
    { id: 'mus_cine_piano', category: 'cinematic', categoryLabel: 'Cinematic', name: 'Memories Solo Piano', desc: 'Grand Piano cảm xúc kèm hồi âm Hall cho Kể chuyện 76 BPM', bpm: 76, durationSec: 46, filename: 'mus_cine_piano.m4a' },
    { id: 'mus_cine_epic', category: 'cinematic', categoryLabel: 'Cinematic', name: 'Titan Riser Pulse', desc: 'Nhịp trầm hùng ép cao trào + Braam Trailer 100 BPM', bpm: 100, durationSec: 44, filename: 'mus_cine_epic.m4a' },
    // Corporate Tech (2)
    { id: 'mus_tech_review', category: 'corporate', categoryLabel: 'Tech / Review', name: 'Clean Tech Minimal', desc: 'Nhạc nền hiện đại cho Review sản phẩm/công nghệ 112 BPM', bpm: 112, durationSec: 42, filename: 'mus_tech_review.m4a' },
    { id: 'mus_tech_studio', category: 'corporate', categoryLabel: 'Tech / Review', name: 'Podcast Talk Bed', desc: 'Nhịp nền tinh tế không lấn giọng nói 92 BPM', bpm: 92, durationSec: 45, filename: 'mus_tech_studio.m4a' },
    // Pop / Promo (15 total)
    { id: 'mus_pop_flash', category: 'pop', categoryLabel: 'Upbeat Pop', name: 'Flash Sale Groove', desc: 'Nhạc sôi động quảng cáo sản phẩm & Shorts 122 BPM', bpm: 122, durationSec: 40, filename: 'mus_pop_flash.m4a' },
    // === v5.0 Studio Music Pack (+15 = 30 Total) ===
    { id: 'mus_phonk_sigma', category: 'hiphop', categoryLabel: 'Hip-Hop / Phonk', name: 'Tokyo Drift Phonk 132', desc: 'Bass 808 trầm gắt + cowbell + Drop bốc 132 BPM', bpm: 132, durationSec: 40, filename: 'mus_phonk_sigma.m4a' },
    { id: 'mus_trap_hype', category: 'hiphop', categoryLabel: 'Hip-Hop / Phonk', name: 'Street Trap Swag 140', desc: 'Hi-hat roll nhanh + sub bass nặng cho Fashion & Sneaker 140 BPM', bpm: 140, durationSec: 40, filename: 'mus_trap_hype.m4a' },
    { id: 'mus_hiphop_boom', category: 'hiphop', categoryLabel: 'Hip-Hop / Phonk', name: 'Old School BoomBap 92', desc: 'Nhịp trống mộc mac hiphop cho Storytelling & Street 92 BPM', bpm: 92, durationSec: 44, filename: 'mus_hiphop_boom.m4a' },
    { id: 'mus_edm_festival', category: 'beatsync', categoryLabel: 'Beat-Sync', name: 'Festival Progressive Drop 128', desc: 'Build-up căng thẳng 8 nhịp rồi Drop EDM bùng nổ 128 BPM', bpm: 128, durationSec: 42, filename: 'mus_edm_festival.m4a' },
    { id: 'mus_synthwave_80', category: 'beatsync', categoryLabel: 'Beat-Sync', name: 'Retro Synthwave 1984', desc: 'Arp synth cổ điển + trống gated reverb 116 BPM', bpm: 116, durationSec: 42, filename: 'mus_synthwave_80.m4a' },
    { id: 'mus_pop_summer', category: 'pop', categoryLabel: 'Upbeat Pop', name: 'Summer Roadtrip Pop 118', desc: 'Giai điệu vui tươi rạng rỡ cho Du lịch & Biển 118 BPM', bpm: 118, durationSec: 44, filename: 'mus_pop_summer.m4a' },
    { id: 'mus_pop_fashion', category: 'pop', categoryLabel: 'Upbeat Pop', name: 'Seoul Runway House 124', desc: 'Deep House thời trang sành điệu cho Lookbook 124 BPM', bpm: 124, durationSec: 40, filename: 'mus_pop_fashion.m4a' },
    { id: 'mus_lofi_chillhop', category: 'lofi', categoryLabel: 'Lo-Fi Chill', name: 'Da Lat Misty Window 80', desc: 'Guitar điện dịu nhẹ + tiếng mưa xa xăm 80 BPM', bpm: 80, durationSec: 46, filename: 'mus_lofi_chillhop.m4a' },
    { id: 'mus_piano_sad', category: 'mood', categoryLabel: 'Tâm trạng / Hài', name: 'Heartbreak Solo Piano 70', desc: 'Piano nốt trầm sâu lắng cho Quotes buồn & Kỷ niệm 70 BPM', bpm: 70, durationSec: 46, filename: 'mus_piano_sad.m4a' },
    { id: 'mus_asian_zen', category: 'mood', categoryLabel: 'Tâm trạng / Hài', name: 'Oriental Zen Bamboo 82', desc: 'Âm hưởng ngũ cung Á Đông thanh tịnh cho Ẩm thực / Trà đạo 82 BPM', bpm: 82, durationSec: 44, filename: 'mus_asian_zen.m4a' },
    { id: 'mus_funny_sitcom', category: 'mood', categoryLabel: 'Tâm trạng / Hài', name: 'Quirky Funny Ukulele 116', desc: 'Nhạc Pizzicato / Ukulele dí dỏm cho vlog hài hước & thú cưng 116 BPM', bpm: 116, durationSec: 40, filename: 'mus_funny_sitcom.m4a' },
    { id: 'mus_suspense_dark', category: 'mood', categoryLabel: 'Tâm trạng / Hài', name: 'Dark Mystery Thriller 90', desc: 'Nhịp tim & dây căng kịch tính cho Kể chuyện trinh thám 90 BPM', bpm: 90, durationSec: 44, filename: 'mus_suspense_dark.m4a' },
    { id: 'mus_vlog_wedding', category: 'vlog', categoryLabel: 'Vlog Acoustic', name: 'Romantic Guitar Waltz 88', desc: 'Acoustic êm ái ngọt ngào cho video Cưới / Tình cảm 88 BPM', bpm: 88, durationSec: 46, filename: 'mus_vlog_wedding.m4a' },
    { id: 'mus_cine_action', category: 'cinematic', categoryLabel: 'Cinematic', name: 'Blockbuster Trailer Drums 130', desc: 'Trống Taiko dồn dập + Braam hoành tráng 130 BPM', bpm: 130, durationSec: 42, filename: 'mus_cine_action.m4a' },
    { id: 'mus_tech_keynote', category: 'corporate', categoryLabel: 'Tech / Review', name: 'Future Keynote Pulse 108', desc: 'Nhịp điện tử tinh gọn chuẩn bài thuyết trình công nghệ 108 BPM', bpm: 108, durationSec: 44, filename: 'mus_tech_keynote.m4a' },
    // === v6.0 Expanded Studio Music Pack (+15 = 45 Total) ===
    { id: 'mus_vina_bounce134', category: 'beatsync', categoryLabel: 'Beat-Sync', name: 'Saigon Bounce EDM 134', desc: 'Bass nhảy sôi động chuẩn trend TikTok Việt 134 BPM', bpm: 134, durationSec: 40, filename: 'mus_vina_bounce134.m4a' },
    { id: 'mus_phonk_brazil', category: 'hiphop', categoryLabel: 'Hip-Hop / Phonk', name: 'Brazil Phonk Bass 130', desc: 'Trống trầm uy lực cho Edit Xe / Gaming / Thể thao 130 BPM', bpm: 130, durationSec: 40, filename: 'mus_phonk_brazil.m4a' },
    { id: 'mus_lofi_sakura', category: 'lofi', categoryLabel: 'Lo-Fi Chill', name: 'Kyoto Sakura Lo-Fi 82', desc: 'Đàn dây nhẹ nhàng kết hợp nhịp chill học bài 82 BPM', bpm: 82, durationSec: 44, filename: 'mus_lofi_sakura.m4a' },
    { id: 'mus_lofi_nightdrive', category: 'lofi', categoryLabel: 'Lo-Fi Chill', name: 'Midnight Highway Chill 86', desc: 'Synth ấm áp cho cảnh lái xe đêm & Story 86 BPM', bpm: 86, durationSec: 44, filename: 'mus_lofi_nightdrive.m4a' },
    { id: 'mus_vlog_cooking', category: 'vlog', categoryLabel: 'Vlog Acoustic', name: 'Sunny Kitchen Acoustic 106', desc: 'Nhịp đàn tươi sáng cho Food Vlog & Nấu ăn 106 BPM', bpm: 106, durationSec: 42, filename: 'mus_vlog_cooking.m4a' },
    { id: 'mus_vlog_travel_v2', category: 'vlog', categoryLabel: 'Vlog Acoustic', name: 'Island Hopping Guitar 114', desc: 'Guitar vui tươi cho Vlog biển đảo & Kỳ nghỉ 114 BPM', bpm: 114, durationSec: 44, filename: 'mus_vlog_travel_v2.m4a' },
    { id: 'mus_cine_orchestra', category: 'cinematic', categoryLabel: 'Cinematic', name: 'Grand Orchestra Rise 94', desc: 'Dàn dây cao trào cho Flycam & Phim ngắn 94 BPM', bpm: 94, durationSec: 46, filename: 'mus_cine_orchestra.m4a' },
    { id: 'mus_cine_documentary', category: 'cinematic', categoryLabel: 'Cinematic', name: 'Documentary Pulse Bed 88', desc: 'Nhịp trầm tinh tế dẫn chuyện phim tài liệu 88 BPM', bpm: 88, durationSec: 46, filename: 'mus_cine_documentary.m4a' },
    { id: 'mus_tech_ai_launch', category: 'corporate', categoryLabel: 'Tech / Review', name: 'Silicon AI Launch 116', desc: 'Âm thanh hiện đại cho giới thiệu ứng dụng / AI 116 BPM', bpm: 116, durationSec: 42, filename: 'mus_tech_ai_launch.m4a' },
    { id: 'mus_tech_tutorial', category: 'corporate', categoryLabel: 'Tech / Review', name: 'Clean Tutorial Groove 100', desc: 'Nhịp đều dịu tai làm nền hướng dẫn không lấn giọng 100 BPM', bpm: 100, durationSec: 44, filename: 'mus_tech_tutorial.m4a' },
    { id: 'mus_pop_kpop_spark', category: 'pop', categoryLabel: 'Upbeat Pop', name: 'Seoul Dance Pop 126', desc: 'Nhịp Pop rộn ràng cho Fashion Haul & Dance 126 BPM', bpm: 126, durationSec: 40, filename: 'mus_pop_kpop_spark.m4a' },
    { id: 'mus_pop_unboxing', category: 'pop', categoryLabel: 'Upbeat Pop', name: 'Happy Unboxing Funk 115', desc: 'Nhịp funk tươi tắn cho Review đồ đẹp & Shopee 115 BPM', bpm: 115, durationSec: 40, filename: 'mus_pop_unboxing.m4a' },
    { id: 'mus_hiphop_drill', category: 'hiphop', categoryLabel: 'Hip-Hop / Phonk', name: 'Urban Night Drill 142', desc: 'Slide 808 sắc bén cho Streetwear & Rap 142 BPM', bpm: 142, durationSec: 40, filename: 'mus_hiphop_drill.m4a' },
    { id: 'mus_mood_heal_harp', category: 'mood', categoryLabel: 'Tâm trạng / Hài', name: 'Soft Healing Harp 74', desc: 'Giai điệu chữa lành dịu nhẹ cho Quotes & Thiền 74 BPM', bpm: 74, durationSec: 46, filename: 'mus_mood_heal_harp.m4a' },
    { id: 'mus_mood_comedy_chase', category: 'mood', categoryLabel: 'Tâm trạng / Hài', name: 'Playful Pet Comedy 124', desc: 'Nhịp vui nhộn cho clip thú cưng & hài tình huống 124 BPM', bpm: 124, durationSec: 40, filename: 'mus_mood_comedy_chase.m4a' },
];
const RAW_SFX: Array<{ id: string; category: SfxCategory; categoryLabel: string; name: string; desc: string; durationSec: number; filename: string }> = [
    // Transitions (8)
    { id: 'sfx_fast_whoosh', category: 'transitions', categoryLabel: 'Chuyển cảnh', name: 'Fast Whoosh', desc: 'Tiếng gió lướt nhanh', durationSec: 0.7, filename: 'sfx_fast_whoosh.m4a' },
    { id: 'sfx_deep_whoosh', category: 'transitions', categoryLabel: 'Chuyển cảnh', name: 'Deep Cinema Whoosh', desc: 'Chuyển cảnh trầm điện ảnh', durationSec: 1.2, filename: 'sfx_deep_whoosh.m4a' },
    { id: 'sfx_whip_swish', category: 'transitions', categoryLabel: 'Chuyển cảnh', name: 'Whip Pan Swish', desc: 'Lia máy gấp dứt khoát', durationSec: 0.5, filename: 'sfx_whip_swish.m4a' },
    { id: 'sfx_cinema_riser', category: 'transitions', categoryLabel: 'Chuyển cảnh', name: 'Tension Riser', desc: 'Tăng áp lực trước điểm bùng nổ', durationSec: 2.5, filename: 'sfx_cinema_riser.m4a' },
    { id: 'sfx_reverse_cymbal', category: 'transitions', categoryLabel: 'Chuyển cảnh', name: 'Reverse Shimmer', desc: 'Hút ngược ánh kim vào câu chốt', durationSec: 1.8, filename: 'sfx_reverse_cymbal.m4a' },
    { id: 'sfx_air_pass', category: 'transitions', categoryLabel: 'Chuyển cảnh', name: 'Soft Air Pass', desc: 'Lướt khí nhẹ giữa 2 đoạn Vlog', durationSec: 0.9, filename: 'sfx_air_pass.m4a' },
    { id: 'sfx_tape_stop', category: 'transitions', categoryLabel: 'Chuyển cảnh', name: 'Vinyl Tape Stop', desc: 'Tua chậm dừng băng đĩa bất ngờ', durationSec: 1.1, filename: 'sfx_tape_stop.m4a' },
    { id: 'sfx_glitch_sweep', category: 'transitions', categoryLabel: 'Chuyển cảnh', name: 'Digital Glitch Sweep', desc: 'Rè điện tử chuyển cảnh công nghệ', durationSec: 0.65, filename: 'sfx_glitch_sweep.m4a' },
    // UI & Pop (8)
    { id: 'sfx_bubble_pop', category: 'ui', categoryLabel: 'Pop & UI', name: 'Bubble Pop', desc: 'Tiếng pop hiện chữ / sticker kinh điển', durationSec: 0.35, filename: 'sfx_bubble_pop.m4a' },
    { id: 'sfx_crisp_click', category: 'ui', categoryLabel: 'Pop & UI', name: 'Crisp Mouse Click', desc: 'Click chuột sắc nét', durationSec: 0.25, filename: 'sfx_crisp_click.m4a' },
    { id: 'sfx_bell_ding', category: 'ui', categoryLabel: 'Pop & UI', name: 'Idea Bell Ding', desc: 'Chuông sáng kiến / đáp án đúng', durationSec: 1.4, filename: 'sfx_bell_ding.m4a' },
    { id: 'sfx_notif_chime', category: 'ui', categoryLabel: 'Pop & UI', name: 'Glass Chime', desc: 'Âm thông báo pha lê tinh tế', durationSec: 1.0, filename: 'sfx_notif_chime.m4a' },
    { id: 'sfx_camera_shutter', category: 'ui', categoryLabel: 'Pop & UI', name: 'DSLR Camera Shutter', desc: 'Tiếng bấm máy ảnh chụp màn hình', durationSec: 0.45, filename: 'sfx_camera_shutter.m4a' },
    { id: 'sfx_keyboard_type', category: 'ui', categoryLabel: 'Pop & UI', name: 'Mechanical Typewriter', desc: 'Gõ phím khớp hiệu ứng Typewriter', durationSec: 1.6, filename: 'sfx_keyboard_type.m4a' },
    { id: 'sfx_page_flip', category: 'ui', categoryLabel: 'Pop & UI', name: 'Paper Page Flip', desc: 'Lật trang giấy tài liệu', durationSec: 0.55, filename: 'sfx_page_flip.m4a' },
    { id: 'sfx_cash_ding', category: 'ui', categoryLabel: 'Pop & UI', name: 'Cha-Ching Coin', desc: 'Tiếng tiền vàng cho video sale/tài chính', durationSec: 1.1, filename: 'sfx_cash_ding.m4a' },
    // Impacts & Bass (8)
    { id: 'sfx_sub_boom', category: 'impacts', categoryLabel: 'Bass & Impact', name: 'Cinema Sub Boom', desc: 'Tiếng trống trầm rạp chiếu phim', durationSec: 1.8, filename: 'sfx_sub_boom.m4a' },
    { id: 'sfx_bass_drop', category: 'impacts', categoryLabel: 'Bass & Impact', name: '808 Bass Drop', desc: 'Sập bass kéo dài 808', durationSec: 1.6, filename: 'sfx_bass_drop.m4a' },
    { id: 'sfx_punch_hit', category: 'impacts', categoryLabel: 'Bass & Impact', name: 'Impact Punch Hit', desc: 'Va chạm mạnh đúng khung cắt', durationSec: 0.5, filename: 'sfx_punch_hit.m4a' },
    { id: 'sfx_door_slam', category: 'impacts', categoryLabel: 'Bass & Impact', name: 'Heavy Thud Slam', desc: 'Tiếng dậm nặng dứt khoát', durationSec: 0.7, filename: 'sfx_door_slam.m4a' },
    { id: 'sfx_metal_clang', category: 'impacts', categoryLabel: 'Bass & Impact', name: 'Metal Sword Clang', desc: 'Va chạm kim loại sắc lạnh', durationSec: 1.3, filename: 'sfx_metal_clang.m4a' },
    { id: 'sfx_thunder_rumble', category: 'impacts', categoryLabel: 'Bass & Impact', name: 'Distant Thunder', desc: 'Sấm rền nền kịch tính', durationSec: 2.6, filename: 'sfx_thunder_rumble.m4a' },
    { id: 'sfx_laser_zap', category: 'impacts', categoryLabel: 'Bass & Impact', name: 'Sci-Fi Laser Zap', desc: 'Tia la-de chuyển cảnh tương lai', durationSec: 0.55, filename: 'sfx_laser_zap.m4a' },
    { id: 'sfx_power_down', category: 'impacts', categoryLabel: 'Bass & Impact', name: 'System Power Down', desc: 'Tắt nguồn hạ pitch đột ngột', durationSec: 1.1, filename: 'sfx_power_down.m4a' },
    // Vlog & Reaction (8)
    { id: 'sfx_record_scratch', category: 'vlog', categoryLabel: 'Vlog & Reaction', name: 'Record Scratch Freeze', desc: 'Cào đĩa than dùng với Freeze Frame hài hước', durationSec: 0.65, filename: 'sfx_record_scratch.m4a' },
    { id: 'sfx_applause_burst', category: 'vlog', categoryLabel: 'Vlog & Reaction', name: 'Studio Applause', desc: 'Tràng pháo tay cổ vũ', durationSec: 2.4, filename: 'sfx_applause_burst.m4a' },
    { id: 'sfx_sparkle_magic', category: 'vlog', categoryLabel: 'Vlog & Reaction', name: 'Fairy Sparkle Magic', desc: 'Âm thanh lấp lánh biến hình', durationSec: 1.5, filename: 'sfx_sparkle_magic.m4a' },
    { id: 'sfx_cartoon_boing', category: 'vlog', categoryLabel: 'Vlog & Reaction', name: 'Comic Spring Boing', desc: 'Lò xo bật nảy vui nhộn', durationSec: 0.75, filename: 'sfx_cartoon_boing.m4a' },
    { id: 'sfx_clock_tick', category: 'vlog', categoryLabel: 'Vlog & Reaction', name: 'Stopwatch Ticking', desc: 'Tiếng tích tắc đếm giờ hồi hộp', durationSec: 2.0, filename: 'sfx_clock_tick.m4a' },
    { id: 'sfx_heartbeat', category: 'vlog', categoryLabel: 'Vlog & Reaction', name: 'Tense Heartbeat', desc: 'Nhịp tim đập kịch tính', durationSec: 2.0, filename: 'sfx_heartbeat.m4a' },
    { id: 'sfx_error_buzzer', category: 'vlog', categoryLabel: 'Vlog & Reaction', name: 'Quiz Error Buzzer', desc: 'Tiếng báo sai / troll hài', durationSec: 0.65, filename: 'sfx_error_buzzer.m4a' },
    { id: 'sfx_victory_fanfare', category: 'vlog', categoryLabel: 'Vlog & Reaction', name: 'Level Up Fanfare', desc: 'Hòa âm tăng hạng / hoàn thành', durationSec: 1.5, filename: 'sfx_victory_fanfare.m4a' },
    // Ambience Loops (8)
    { id: 'sfx_amb_rain', category: 'ambience', categoryLabel: 'Môi trường', name: 'Soft Night Rain', desc: 'Tiếng mưa rơi êm dịu', durationSec: 4.0, filename: 'sfx_amb_rain.m4a' },
    { id: 'sfx_amb_cafe', category: 'ambience', categoryLabel: 'Môi trường', name: 'Warm Room Ambience', desc: 'Không gian phòng ấm cho Vlog', durationSec: 4.0, filename: 'sfx_amb_cafe.m4a' },
    { id: 'sfx_amb_vinyl', category: 'ambience', categoryLabel: 'Môi trường', name: 'Vintage Vinyl Crackle', desc: 'Tiếng nổ lách tách đĩa than cũ', durationSec: 4.0, filename: 'sfx_amb_vinyl.m4a' },
    { id: 'sfx_amb_ocean', category: 'ambience', categoryLabel: 'Môi trường', name: 'Ocean Waves Shore', desc: 'Sóng biển vỗ rì rào theo chu kỳ', durationSec: 4.0, filename: 'sfx_amb_ocean.m4a' },
    { id: 'sfx_amb_forest', category: 'ambience', categoryLabel: 'Môi trường', name: 'Morning Forest Chirps', desc: 'Tiếng chim hót rừng ban mai', durationSec: 4.0, filename: 'sfx_amb_forest.m4a' },
    { id: 'sfx_amb_city', category: 'ambience', categoryLabel: 'Môi trường', name: 'Night City Hum', desc: 'Âm nền thành phố về đêm', durationSec: 4.0, filename: 'sfx_amb_city.m4a' },
    { id: 'sfx_amb_fire', category: 'ambience', categoryLabel: 'Môi trường', name: 'Campfire Crackling', desc: 'Tiếng lửa trại tí tách', durationSec: 4.0, filename: 'sfx_amb_fire.m4a' },
    { id: 'sfx_amb_wind', category: 'ambience', categoryLabel: 'Môi trường', name: 'Mountain Wind Breeze', desc: 'Gió thổi đỉnh núi thoáng đạt', durationSec: 4.0, filename: 'sfx_amb_wind.m4a' },
    // === v5.0 +40 Viral SFX Pack (= 80 Total) ===
    // +8 Transitions
    { id: 'sfx_swoosh_soft', category: 'transitions', categoryLabel: 'Chuyển cảnh', name: 'Velvet Soft Swoosh', desc: 'Lướt gió êm ái cho B-Roll', durationSec: 0.65, filename: 'sfx_swoosh_soft.m4a' },
    { id: 'sfx_jet_pass', category: 'transitions', categoryLabel: 'Chuyển cảnh', name: 'Sonic Jet Flyby', desc: 'Tiếng phản lực lướt cực nhanh', durationSec: 0.9, filename: 'sfx_jet_pass.m4a' },
    { id: 'sfx_zoom_whoosh', category: 'transitions', categoryLabel: 'Chuyển cảnh', name: 'Hyper Zoom Whoosh', desc: 'Hút vào điểm zoom gấp', durationSec: 0.55, filename: 'sfx_zoom_whoosh.m4a' },
    { id: 'sfx_wind_chime_rise', category: 'transitions', categoryLabel: 'Chuyển cảnh', name: 'Magic Wind Chime Swell', desc: 'Chuông gió ngân mở màn cảnh mơ mộng', durationSec: 1.6, filename: 'sfx_wind_chime_rise.m4a' },
    { id: 'sfx_static_cut', category: 'transitions', categoryLabel: 'Chuyển cảnh', name: 'TV Static Burst', desc: 'Tiếng rè sóng TV cắt chuyển cảnh', durationSec: 0.4, filename: 'sfx_static_cut.m4a' },
    { id: 'sfx_digital_rewind', category: 'transitions', categoryLabel: 'Chuyển cảnh', name: 'Fast Tape Rewind', desc: 'Tua ngược băng từ cực nhanh', durationSec: 0.8, filename: 'sfx_digital_rewind.m4a' },
    { id: 'sfx_film_projector', category: 'transitions', categoryLabel: 'Chuyển cảnh', name: 'Film Reel Click Start', desc: 'Khởi động máy chiếu phim 16mm', durationSec: 1.2, filename: 'sfx_film_projector.m4a' },
    { id: 'sfx_portal_open', category: 'transitions', categoryLabel: 'Chuyển cảnh', name: 'Sci-Fi Portal Open', desc: 'Mở cổng không gian 3D', durationSec: 1.4, filename: 'sfx_portal_open.m4a' },
    // +8 UI & Tech
    { id: 'sfx_mouse_double', category: 'ui', categoryLabel: 'Pop & UI', name: 'Double Mouse Click', desc: 'Click đúp chuột sáng rõ cho Tutorial', durationSec: 0.4, filename: 'sfx_mouse_double.m4a' },
    { id: 'sfx_iphone_ding', category: 'ui', categoryLabel: 'Pop & UI', name: 'Notification Ping', desc: 'Âm báo tin nhắn đến', durationSec: 0.7, filename: 'sfx_iphone_ding.m4a' },
    { id: 'sfx_message_send', category: 'ui', categoryLabel: 'Pop & UI', name: 'Chat Bubble Send', desc: 'Tiếng gửi tin nhắn Text Bubble', durationSec: 0.35, filename: 'sfx_message_send.m4a' },
    { id: 'sfx_keyboard_fast', category: 'ui', categoryLabel: 'Pop & UI', name: 'Laptop Typing Burst', desc: 'Gõ bàn phím MacBook nhanh', durationSec: 1.4, filename: 'sfx_keyboard_fast.m4a' },
    { id: 'sfx_focus_beep', category: 'ui', categoryLabel: 'Pop & UI', name: 'Camera Focus Beep-Beep', desc: 'Tiếng lấy nét kép máy ảnh DSLR', durationSec: 0.45, filename: 'sfx_focus_beep.m4a' },
    { id: 'sfx_toggle_switch', category: 'ui', categoryLabel: 'Pop & UI', name: 'UI Switch Snap', desc: 'Gạt nút bật tính năng UI', durationSec: 0.25, filename: 'sfx_toggle_switch.m4a' },
    { id: 'sfx_stamp_press', category: 'ui', categoryLabel: 'Pop & UI', name: 'Rubber Stamp Thud', desc: 'Đóng dấu chữ OK / APPROVED', durationSec: 0.4, filename: 'sfx_stamp_press.m4a' },
    { id: 'sfx_swipe_card', category: 'ui', categoryLabel: 'Pop & UI', name: 'Swipe Card Flick', desc: 'Vuốt thẻ màn hình TikTok', durationSec: 0.35, filename: 'sfx_swipe_card.m4a' },
    // +8 Impacts & Sub
    { id: 'sfx_vine_boom', category: 'impacts', categoryLabel: 'Bass & Impact', name: 'Meme Sub Boom', desc: 'Tiếng nổ bass meme kịch tính kinh điển', durationSec: 1.4, filename: 'sfx_vine_boom.m4a' },
    { id: 'sfx_cine_braam', category: 'impacts', categoryLabel: 'Bass & Impact', name: 'Trailer Brass Braam', desc: 'Kèn trầm khổng lồ chuẩn trailer Inception', durationSec: 2.2, filename: 'sfx_cine_braam.m4a' },
    { id: 'sfx_glass_shatter', category: 'impacts', categoryLabel: 'Bass & Impact', name: 'Glass Crash Hit', desc: 'Vỡ kính mạnh dứt khoát', durationSec: 1.0, filename: 'sfx_glass_shatter.m4a' },
    { id: 'sfx_kick_thump', category: 'impacts', categoryLabel: 'Bass & Impact', name: 'Beat Kick Thump', desc: 'Tiếng trống kick đánh dấu từng beat', durationSec: 0.35, filename: 'sfx_kick_thump.m4a' },
    { id: 'sfx_snare_crack', category: 'impacts', categoryLabel: 'Bass & Impact', name: 'Tight Trap Snare', desc: 'Snare đanh gọn nhấn đoạn cắt', durationSec: 0.35, filename: 'sfx_snare_crack.m4a' },
    { id: 'sfx_gong_deep', category: 'impacts', categoryLabel: 'Bass & Impact', name: 'Eastern Deep Gong', desc: 'Tiếng chiêng trầm vang ngân dài', durationSec: 2.6, filename: 'sfx_gong_deep.m4a' },
    { id: 'sfx_wood_knock', category: 'impacts', categoryLabel: 'Bass & Impact', name: 'Wood Block Knock', desc: 'Gõ mõ gỗ nhấn chữ bật nảy', durationSec: 0.35, filename: 'sfx_wood_knock.m4a' },
    { id: 'sfx_glitch_hit', category: 'impacts', categoryLabel: 'Bass & Impact', name: 'Cyber Glitch Impact', desc: 'Va chạm điện tử kèm tách kênh màu', durationSec: 0.65, filename: 'sfx_glitch_hit.m4a' },
    // +10 Vlog & Comedy Reactions
    { id: 'sfx_sad_horn', category: 'vlog', categoryLabel: 'Vlog & Reaction', name: 'Fail Slide Down Horn', desc: 'Âm thanh hạ tông hài hước khi fail', durationSec: 1.5, filename: 'sfx_sad_horn.m4a' },
    { id: 'sfx_tada_chord', category: 'vlog', categoryLabel: 'Vlog & Reaction', name: 'Ta-Da! Reveal Chord', desc: 'Hòa âm khoe thành quả Before → After', durationSec: 1.3, filename: 'sfx_tada_chord.m4a' },
    { id: 'sfx_slide_up_whistle', category: 'vlog', categoryLabel: 'Vlog & Reaction', name: 'Slide Whistle Up', desc: 'Sáo trượt đi lên vui nhộn', durationSec: 0.7, filename: 'sfx_slide_up_whistle.m4a' },
    { id: 'sfx_slide_down_whistle', category: 'vlog', categoryLabel: 'Vlog & Reaction', name: 'Slide Whistle Down', desc: 'Sáo trượt tụt xuống hài hước', durationSec: 0.7, filename: 'sfx_slide_down_whistle.m4a' },
    { id: 'sfx_bling_chime', category: 'vlog', categoryLabel: 'Vlog & Reaction', name: 'Sparkle Bling Diamond', desc: 'Ánh kim lấp lánh khoe đồ đẹp', durationSec: 1.0, filename: 'sfx_bling_chime.m4a' },
    { id: 'sfx_censor_bleep', category: 'vlog', categoryLabel: 'Vlog & Reaction', name: 'Studio Censor 1kHz Bleep', desc: 'Tiếng bíp 1000Hz che từ nhạy cảm', durationSec: 0.6, filename: 'sfx_censor_bleep.m4a' },
    { id: 'sfx_countdown_321', category: 'vlog', categoryLabel: 'Vlog & Reaction', name: 'Countdown Beep-Beep-Go', desc: '3 tiếng bíp đếm ngược xuất phát', durationSec: 2.4, filename: 'sfx_countdown_321.m4a' },
    { id: 'sfx_alarm_siren', category: 'vlog', categoryLabel: 'Vlog & Reaction', name: 'Warning Alert Siren', desc: 'Còi báo động ngắn cho cảnh báo đỏ', durationSec: 1.2, filename: 'sfx_alarm_siren.m4a' },
    { id: 'sfx_pop_multi', category: 'vlog', categoryLabel: 'Vlog & Reaction', name: 'Triple Bubble Pop', desc: '3 tiếng pop liên hoàn hiện 3 sticker', durationSec: 0.9, filename: 'sfx_pop_multi.m4a' },
    { id: 'sfx_laugh_chime', category: 'vlog', categoryLabel: 'Vlog & Reaction', name: 'Comedy Drum Rimshot', desc: 'Ba-dum-tss gõ trống chốt câu đùa', durationSec: 1.1, filename: 'sfx_laugh_chime.m4a' },
    // +6 Ambience Loops
    { id: 'sfx_amb_subway', category: 'ambience', categoryLabel: 'Môi trường', name: 'Underground Metro Rumble', desc: 'Tiếng tàu điện ngầm về đêm', durationSec: 4.0, filename: 'sfx_amb_subway.m4a' },
    { id: 'sfx_amb_vinyl_warm', category: 'ambience', categoryLabel: 'Môi trường', name: 'Lo-Fi Warm Tape Hiss', desc: 'Hơi băng cassette êm dịu nền Podcast', durationSec: 4.0, filename: 'sfx_amb_vinyl_warm.m4a' },
    { id: 'sfx_amb_thunderstorm', category: 'ambience', categoryLabel: 'Môi trường', name: 'Deep Storm Rain & Wind', desc: 'Mưa bão kèm gió rít nền kịch tính', durationSec: 4.0, filename: 'sfx_amb_thunderstorm.m4a' },
    { id: 'sfx_amb_office', category: 'ambience', categoryLabel: 'Môi trường', name: 'Quiet Studio Room Tone', desc: 'Không gian phòng thu êm dịu ghép khoảng lặng', durationSec: 4.0, filename: 'sfx_amb_office.m4a' },
    { id: 'sfx_amb_space', category: 'ambience', categoryLabel: 'Môi trường', name: 'Deep Space Drone Hum', desc: 'Âm nền vũ trụ sâu thẳm Sci-Fi', durationSec: 4.0, filename: 'sfx_amb_space.m4a' },
    { id: 'sfx_amb_crowd', category: 'ambience', categoryLabel: 'Môi trường', name: 'Stadium Arena Murmur', desc: 'Âm thanh khán đài sự kiện sôi động', durationSec: 4.0, filename: 'sfx_amb_crowd.m4a' },
    // === v6.0 +20 Studio Pro SFX (= 100 Total) ===
    { id: 'sfx_sub_riser_fast', category: 'transitions', categoryLabel: 'Chuyển cảnh', name: 'Fast Sub Riser 1.2s', desc: 'Hút bass nhanh trước nhịp chuyển cảnh', durationSec: 1.2, filename: 'sfx_sub_riser_fast.m4a' },
    { id: 'sfx_paper_tear', category: 'transitions', categoryLabel: 'Chuyển cảnh', name: 'Paper Rip & Tear', desc: 'Xé giấy chuyển cảnh Scrapbook / Collage', durationSec: 0.6, filename: 'sfx_paper_tear.m4a' },
    { id: 'sfx_film_clap', category: 'transitions', categoryLabel: 'Chuyển cảnh', name: 'Cinema Clapperboard Clap', desc: 'Tiếng bảng đập cảnh quay sắc gọn', durationSec: 0.45, filename: 'sfx_film_clap.m4a' },
    { id: 'sfx_whip_double', category: 'transitions', categoryLabel: 'Chuyển cảnh', name: 'Double Whip Swish', desc: '2 nhịp lia máy liền nhau cực mượt', durationSec: 0.75, filename: 'sfx_whip_double.m4a' },
    { id: 'sfx_ui_soft_pop', category: 'ui', categoryLabel: 'Pop & UI', name: 'Minimal Glass Tap', desc: 'Chạm nút pha lê nhẹ chuẩn Apple', durationSec: 0.22, filename: 'sfx_ui_soft_pop.m4a' },
    { id: 'sfx_ui_hover_tick', category: 'ui', categoryLabel: 'Pop & UI', name: 'Precision Dial Tick', desc: 'Tiếng xoay bánh xe thông số kỹ thuật', durationSec: 0.25, filename: 'sfx_ui_hover_tick.m4a' },
    { id: 'sfx_ui_unlock_chime', category: 'ui', categoryLabel: 'Pop & UI', name: 'Success Unlock Chime', desc: 'Hòa âm hoàn thành tinh tế 2 nốt', durationSec: 0.8, filename: 'sfx_ui_unlock_chime.m4a' },
    { id: 'sfx_ui_scan_beep', category: 'ui', categoryLabel: 'Pop & UI', name: 'AI Scanner Lock-On', desc: 'Âm thanh AI khóa nét đối tượng', durationSec: 0.65, filename: 'sfx_ui_scan_beep.m4a' },
    { id: 'sfx_imp_bass_hit_clean', category: 'impacts', categoryLabel: 'Bass & Impact', name: 'Clean Cinematic Hit', desc: 'Cú đánh trầm gọn cho chữ tiêu đề xuất hiện', durationSec: 1.1, filename: 'sfx_imp_bass_hit_clean.m4a' },
    { id: 'sfx_imp_sub_drop_deep', category: 'impacts', categoryLabel: 'Bass & Impact', name: 'Deep 40Hz Sub Drop', desc: 'Rơi tần số siêu trầm cho chuyển động chậm', durationSec: 1.9, filename: 'sfx_imp_sub_drop_deep.m4a' },
    { id: 'sfx_imp_shutter_flash', category: 'impacts', categoryLabel: 'Bass & Impact', name: 'Flashbulb Pop + Shutter', desc: 'Chớp đèn flash máy ảnh kết hợp màn trập', durationSec: 0.55, filename: 'sfx_imp_shutter_flash.m4a' },
    { id: 'sfx_imp_steel_whoosh', category: 'impacts', categoryLabel: 'Bass & Impact', name: 'Steel Blade Slice', desc: 'Tiếng chém gió kim loại cho Gaming / Action', durationSec: 0.7, filename: 'sfx_imp_steel_whoosh.m4a' },
    { id: 'sfx_vlog_pen_write', category: 'vlog', categoryLabel: 'Vlog & Reaction', name: 'Marker Highlight Stroke', desc: 'Tiếng bút đánh dấu bôi sáng chữ tài liệu', durationSec: 0.55, filename: 'sfx_vlog_pen_write.m4a' },
    { id: 'sfx_vlog_sparkle_up', category: 'vlog', categoryLabel: 'Vlog & Reaction', name: 'Glow Up Shimmer', desc: 'Lấp lánh biến hình Before → After', durationSec: 1.15, filename: 'sfx_vlog_sparkle_up.m4a' },
    { id: 'sfx_vlog_wow_chord', category: 'vlog', categoryLabel: 'Vlog & Reaction', name: 'Bright Reveal Bell', desc: 'Hòa âm sáng khoe sản phẩm mới', durationSec: 1.1, filename: 'sfx_vlog_wow_chord.m4a' },
    { id: 'sfx_vlog_time_warp', category: 'vlog', categoryLabel: 'Vlog & Reaction', name: 'Speed Ramp Whoosh', desc: 'Âm thanh tăng tốc tua nhanh mượt mà', durationSec: 0.9, filename: 'sfx_vlog_time_warp.m4a' },
    { id: 'sfx_amb_coffee_shop', category: 'ambience', categoryLabel: 'Môi trường', name: 'Saigon Coffee Murmur', desc: 'Không gian quán cafe nhẹ nhàng ấm cúng', durationSec: 4.0, filename: 'sfx_amb_coffee_shop.m4a' },
    { id: 'sfx_amb_night_crickets', category: 'ambience', categoryLabel: 'Môi trường', name: 'Summer Night Crickets', desc: 'Tiếng dế kêu đêm hè thanh bình', durationSec: 4.0, filename: 'sfx_amb_night_crickets.m4a' },
    { id: 'sfx_amb_airplane', category: 'ambience', categoryLabel: 'Môi trường', name: 'Cabin Travel Hum', desc: 'Âm thanh khoang máy bay cho Travel Vlog', durationSec: 4.0, filename: 'sfx_amb_airplane.m4a' },
    { id: 'sfx_amb_stream', category: 'ambience', categoryLabel: 'Môi trường', name: 'Mountain Stream Water', desc: 'Tiếng suối chảy róc rách thư giãn', durationSec: 4.0, filename: 'sfx_amb_stream.m4a' },
];
export const AUDIO_MUSIC_CATALOG: AudioPreset[] = RAW_MUSIC.map((m) => ({
    ...m,
    kind: 'music',
    beatsUs: buildBeatGrid(m.bpm, m.durationSec),
    structure: {
        introEndUs: Math.round(m.durationSec * 0.18 * US_PER_SEC),
        dropUs: Math.round(m.durationSec * 0.42 * US_PER_SEC),
        outroStartUs: Math.round(m.durationSec * 0.84 * US_PER_SEC),
    },
}));
export const AUDIO_SFX_CATALOG: AudioPreset[] = RAW_SFX.map((s) => ({
    ...s,
    kind: 'sfx',
    bpm: 0,
    beatsUs: [],
}));
export const ALL_AUDIO_CATALOG: AudioPreset[] = [...AUDIO_MUSIC_CATALOG, ...AUDIO_SFX_CATALOG];
export const AUDIO_BY_ID: Record<string, AudioPreset> = Object.fromEntries(ALL_AUDIO_CATALOG.map((a) => [a.id, a]));
