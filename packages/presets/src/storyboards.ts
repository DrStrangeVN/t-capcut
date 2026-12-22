import { AUDIO_BY_ID } from './audio-catalog.js';
import type { TemplateCategory, VideoTemplatePreset } from './templates-catalog.js';

type Shot = [scene: string, label: string, beats: number, transition?: string, effect?: string];
function story(key: string, name: string, category: TemplateCategory, aspectRatio: VideoTemplatePreset['aspectRatio'],
  music: string, grade: string, title: string, headline: string, closing: string, shots: Shot[]): VideoTemplatePreset {
  const musicId = 'mus_' + music;
  const bpm = AUDIO_BY_ID[musicId]!.bpm;
  let beat = 0;
  const at = (n: number) => Math.round(n * 60_000_000 / bpm);
  const slots = shots.map(([,label,beats,transitionId,vfxId], i) => {
    const durationUs = at(beat + beats) - at(beat);
    beat += beats;
    return { id: key + '_' + i, label, durationUs, transitionId, vfxId };
  });
  const last = slots[slots.length - 1]!;
  const texts = [{ presetId: title, text: headline, startUs: 0, durationUs: slots[0]!.durationUs }];
  if (closing) texts.push({ presetId: category === 'ecommerce' ? 'soc_cta_link' : 'ttl_minimal_quote',
    text: closing, startUs: at(beat) - last.durationUs, durationUs: last.durationUs });
  return {
    id: 'tpl_story_' + key, name, category, categoryLabel: category, aspectRatio, bpm,
    musicId, lutId: 'lut_' + grade, slots, texts, sceneIds: shots.map(([scene]) => 'scene_' + scene),
    desc: shots.map(([,label]) => label).join(' → '),
    previewGradient: 'linear-gradient(145deg, #172936, #436b74)',
  };
}

export const STORYBOARDS = [
  story('tet','Tết về phố','vlog','9:16','vina_bounce134','golden_hour','wa_gold_3d','TẾT RỒI!','Về nhà thôi',[
    ['saigon_vlog','Phố ngày Tết',4],['neon_street','Đèn lên',2,'flash_white'],['brunch_table','Mâm cơm',2,'whip_right'],['friends_sunset','Cả nhà đoàn tụ',6,'light_leak']]),
  story('room','Đổi góc phòng','commercial','9:16','tech_review','minimal_bright','soc_before_label','TRƯỚC','Sau một ngày',[
    ['interior_before','Góc phòng cũ',4],['interior_after','Đúng góc máy sau khi sửa',6,'wipe_right']]),
  story('morning','Cà phê một mình','quotes','9:16','lofi_rainy','fuji_eterna','ttl_minimal_quote','Chậm một chút','',[
    ['morning_coffee','Cận ly cà phê',8,undefined,'super8_grain']]),
  story('islands','Đi trốn cuối tuần','travel','16:9','vlog_travel_v2','maldives_teal','ttl_cinematic_letter','ĐI TRỐN','Hẹn biển lần sau',[
    ['mountain_sunrise','Bình minh trên núi',4],['ocean_coast','Đường ra biển',4,'dissolve'],['mountain_sunrise','Nhìn lại con đường',3,'film_burn'],['ocean_coast','Toàn cảnh bờ biển',5,'luma_fade']]),
  story('kitchen','Bữa sáng tại nhà','vlog','9:16','vlog_cooking','food_vibrant','ttl_vlog_stamp','BẾP NHỎ','Mời ăn sáng',[
    ['brunch_table','Món hoàn chỉnh',3],['morning_coffee','Đổ nước',2,'whip_down'],['desk_journal','Công thức',3,'page_peel'],['brunch_table','Bày lên bàn',4,'zoom_out']]),
  story('night','Phố sau mưa','beatsync','9:16','synthwave_80','cinestill_800t','ttl_glitch_intro','SAU MƯA','00:17',[
    ['rainy_window','Giọt nước trên kính',4],['neon_street','Biển hiệu',2,'chromatic'],['sports_car','Xe lướt qua',2,'whip_left'],['fashion_portrait','Người qua đường',2,'glitch'],['neon_street','Phố khuya',4,'dip_black','halation']]),
  story('podcast','Một câu đáng nhớ','talking_head','16:9','tech_studio','nordic_cold','lt_glass_speaker','Chuyện nghề','Tập 01',[
    ['podcast_duo','Hai người mở lời',6],['tech_laptop','Hình minh hoạ',4,'dissolve'],['podcast_duo','Câu trả lời',8,'luma_fade']]),
  story('watch','Giờ vàng','ecommerce','1:1','tech_keynote','blockbuster_gold','wa_chrome_silver','GIỜ VÀNG','Xem bộ sưu tập',[
    ['luxury_watch','Mặt đồng hồ',4],['fashion_portrait','Phối cùng trang phục',4,'iris_circle'],['luxury_watch','Chi tiết dây đeo',4,'zoom_in']]),
  story('friends','Gửi hội bạn','slideshow','4:3','lofi_sunset','polaroid_600','ttl_vlog_stamp','HỘI MÌNH','Hè năm ấy',[
    ['friends_sunset','Ảnh cả nhóm',4],['saigon_vlog','Chỗ hẹn',3,'page_peel'],['brunch_table','Bữa ăn chung',3,'card_flip'],['concert_stage','Đêm nhạc',2,'flash_white'],['friends_sunset','Ảnh kỷ niệm',5,'film_burn']]),
  story('drop','Mở hộp giày','ecommerce','9:16','pop_unboxing','crisp_ecommerce','wa_white_thick','MỞ HỘP','Chọn size',[
    ['sneaker_drop','Hộp giày',4],['sneaker_drop','Cận đế giày',2,'shutter_freeze'],['fashion_portrait','Lên chân',2,'whip_up'],['saigon_vlog','Bước ra phố',4,'zoom_out']]),
  story('ace','Pha lật kèo','gaming','16:9','trap_hype','tokyo_cyber','wa_neon_aqua','LẬT KÈO','GG!',[
    ['gaming_esports','Tình huống khó',4],['tech_laptop','Bàn phím',2,'glitch'],['gaming_esports','Ra đòn',2,'shake_cut','beat_pulse'],['gaming_esports','Bảng điểm',4,'flash_white']]),
  story('wedding','Thiệp hẹn ngày cưới','slideshow','9:16','vlog_wedding','creamy_peach','ttl_cinematic_letter','AN & MINH','12 • 12',[
    ['friends_sunset','Ảnh đôi',6],['brunch_table','Bàn tiệc',4,'heart_reveal'],['fashion_portrait','Chân dung',4,'light_leak'],['friends_sunset','Ngày cưới',6,'dissolve']]),
  story('reel','Showreel điện ảnh','intro_outro','2.35:1','cine_epic','teal_orange','ttl_cinematic_letter','SHOWREEL','Hết',[
    ['cinema_stage','Đèn sân khấu',4],['mountain_sunrise','Đại cảnh',3,'dip_black'],['ocean_coast','Chuyển động',3,'whip_right'],['cinema_stage','Tên đạo diễn',4,'dip_black']]),
  story('skin','Routine buổi sáng','ecommerce','9:16','lofi_sakura','skin_glow','ttl_vlog_stamp','MỖI SÁNG','Lưu lại nhé',[
    ['skincare_bottle','Chai sản phẩm',4],['fashion_portrait','Thoa sản phẩm',4,'dissolve'],['skincare_bottle','Kết cấu',3,'zoom_in'],['fashion_portrait','Kết quả',5,'light_leak']]),
  story('talk','Một mẹo nhanh','talking_head','9:16','tech_tutorial','minimal_bright','krk_classic_pill','Bạn biết chưa?','Thử ngay',[
    ['creator_host','Nói thẳng vào máy',4],['desk_journal','Quay từ trên xuống',6,'wipe_left'],['creator_host','Nhắc lại mẹo',4,'wipe_right']]),
  story('city','Sài Gòn trong ngày','travel','9:16','vlog_coffee','hongkong_90s','lt_location_pin','Sài Gòn','Hẹn mai',[
    ['morning_coffee','Quán quen',3],['saigon_vlog','Phố buổi sáng',3,'film_burn'],['brunch_table','Ăn trưa',2,'whip_left'],['rainy_window','Chiều mưa',3,'water_ripple'],['neon_street','Đêm lên đèn',5,'dissolve']]),
  story('launch','Ra mắt sản phẩm','commercial','16:9','tech_ai_launch','cobalt_drama','ttl_chapter_01','RA MẮT','Trải nghiệm ngay',[
    ['cinema_stage','Sân khấu',4],['tech_laptop','Màn hình ứng dụng',6,'split_curtains'],['podcast_duo','Nhóm sáng lập',4,'wipe_left'],['tech_laptop','Logo ứng dụng',4,'dip_black']]),
  story('fit','Đổi đồ theo nhịp','beatsync','9:16','pop_fashion','seoul_pastel','wa_pastel_cream','MẶC GÌ?','Chọn bộ nào?',[
    ['fashion_portrait','Bộ thứ nhất',4],['sneaker_drop','Giày',2,'whip_down'],['fashion_portrait','Bộ thứ hai',2,'whip_up'],['luxury_watch','Phụ kiện',2,'spin'],['fashion_portrait','Bộ cuối cùng',4,'flash_white']]),
  story('solo','Một mình trên đỉnh','quotes','16:9','mood_heal_harp','dark_forest','krk_doc_serif','Đứng yên nghe gió','',[
    ['mountain_sunrise','Máy đứng yên, mây trôi',10]]),
  story('race','Từ 0 đến 100','beatsync','9:16','beat_drift135','street_noir','wa_chrome_silver','0 → 100','',[
    ['sports_car','Đèn pha',4],['neon_street','Mặt đường',2,'whip_left'],['sports_car','Bánh xe',1,'zoom_in'],['luxury_watch','Đếm giây',1,'flash_white'],['sports_car','Tăng tốc',4,'zoom_out','motion_blur']]),
  story('journal','Trang nhật ký','slideshow','1:1','cine_piano','sepia_heritage','ttl_minimal_quote','Tháng Mười','Còn nhớ...',[
    ['desk_journal','Trang sổ',4],['rainy_window','Cơn mưa',4,'page_peel'],['morning_coffee','Góc bàn',4,'page_peel'],['friends_sunset','Bức ảnh cũ',6,'page_peel']]),
  story('onair','Mở màn livestream','intro_outro','16:9','edm_festival','blade_runner','ttl_glitch_intro','ON AIR','Bắt đầu!',[
    ['cinema_stage','Đếm ngược',4],['gaming_esports','Tên kênh',4,'radial_rgb_flash','cyber_grid']]),
  story('gig','Hàng ghế đầu','beatsync','9:16','pop_kpop_spark','lavender_haze','wa_violet_glitch','ĐÊM NHẠC','Hát cùng nhau',[
    ['concert_stage','Sân khấu',4],['fashion_portrait','Khán giả',2,'flash_white'],['neon_street','Ánh đèn',2,'spin'],['concert_stage','Điệp khúc',4,'zoom_in','beat_pulse'],['friends_sunset','Cả nhóm',4,'film_burn']]),
  story('sea','Bưu thiếp từ biển','travel','4:3','asian_zen','kodachrome_64','lt_location_pin','Bờ biển','Gửi từ miền Trung',[
    ['ocean_coast','Bờ cát',5],['mountain_sunrise','Đèo ven biển',4,'luma_fade'],['ocean_coast','Sóng vỗ',6,'dissolve']]),
];

// Public page metadata fixes total runtime, aspect and shot count. Shot weights and creative choices are local.
function linked(id:string, durationMs:number, source:VideoTemplatePreset):VideoTemplatePreset {
  const duration = durationMs*1000;
  const original = source.slots.reduce((sum,s)=>sum+s.durationUs,0);
  let cursor = 0;
  const slots = source.slots.map(slot=>{
    const start = Math.round(cursor*duration/original);
    cursor += slot.durationUs;
    return {...slot,durationUs:Math.round(cursor*duration/original)-start};
  });
  const texts = source.texts.map(t=>({...t,startUs:Math.round(t.startUs*duration/original),
    durationUs:Math.round((t.startUs+t.durationUs)*duration/original)-Math.round(t.startUs*duration/original)}));
  return {...source,id:'tpl_link_'+id,slots,texts,desc:source.desc+' · CapCut '+id+' · Nhạc và hiệu ứng T-CapCut'};
}

export const LINKED_STORIES = [
  linked('7518540216261496125',9306,story('contrast','Trước và sau','commercial','9:16','pop_flash','skin_glow','quick_bg_black','TRƯỚC','SAU',[
    ['creator_host','Chân dung ban đầu',4],['fashion_portrait','Diện mạo mới',6,'flash_white','halation']])),
  linked('7669459642325486849',8616,story('coffee','Giờ cà phê','vlog','9:16','vlog_coffee','matcha_soft','ttl_vlog_stamp','GIỜ CÀ PHÊ','Một góc bình yên',[
    ['saigon_vlog','Mặt tiền quán',3],['morning_coffee','Ly cà phê',4,'light_leak'],['brunch_table','Bánh ăn kèm',3,'whip_left'],['desk_journal','Chỗ ngồi',4,'dissolve']])),
  linked('7665856461121064193',18518,story('memories','Nhớ chuyến đi','travel','9:16','vlog_travel_v2','golden_hour','ttl_cinematic_letter','CHUYẾN ĐI','Mình sẽ trở lại',[
    ['saigon_vlog','Điểm xuất phát',5],['mountain_sunrise','Đường đèo',5,'film_burn'],['ocean_coast','Qua biển',6,'dissolve'],['brunch_table','Món địa phương',4,'whip_down'],['friends_sunset','Bạn đồng hành',6,'light_leak'],['neon_street','Đêm cuối',6,'dip_black']])),
  linked('7692083861668269313',5900,story('diary','Mở đầu nhật ký','intro_outro','9:16','vlog_morning','fuji_eterna','quick_bg_white','NHẬT KÝ','Ngày đầu tiên',[
    ['desk_journal','Sổ tay',3],['morning_coffee','Buổi sáng',2,'page_peel'],['fashion_portrait','Nhân vật',2,'zoom_in'],['saigon_vlog','Bước ra ngoài',3,'whip_left']])),
];
