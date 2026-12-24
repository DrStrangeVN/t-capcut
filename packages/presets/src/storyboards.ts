import { AUDIO_BY_ID } from './audio-catalog.js';
import type { TemplateCategory, TemplateSlotSpec, VideoTemplatePreset } from './templates-catalog.js';

type Shot = [
  scene: string,
  label: string,
  beats: number,
  transition?: string,
  effect?: string,
  speedPreset?: TemplateSlotSpec['speedPreset'],
];
function story(key: string, name: string, category: TemplateCategory, aspectRatio: VideoTemplatePreset['aspectRatio'],
  music: string, grade: string, title: string, headline: string, closing: string, shots: Shot[]): VideoTemplatePreset {
  const musicId = 'mus_' + music;
  const bpm = AUDIO_BY_ID[musicId]!.bpm;
  let beat = 0;
  const at = (n: number) => Math.round(n * 60_000_000 / bpm);
  const slots: TemplateSlotSpec[] = shots.map(([,label,beats,transitionId,vfxId,speedPreset], i) => {
    const durationUs = at(beat + beats) - at(beat);
    beat += beats;
    return {
      id: key + '_' + i,
      label,
      durationUs,
      transitionId,
      vfxId,
      ...(speedPreset ? { speedMode: 'curve' as const, speedPreset } : {}),
    };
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
  // 12 Multi-app inspired templates (Mojo, VN, Remotion, Instagram Edits, Filmora)
  story('mojo_brand','Mojo Story Thương Hiệu Tối Giản','ecommerce','9:16','pop_fashion','minimal_bright','wa_pastel_cream','NEW DROP 2026','MUA NGAY TRONG GIỎ',[
    ['skincare_bottle','Cận cảnh sản phẩm',4],['fashion_portrait','Phong cách thương hiệu',3,'split_slide'],['luxury_watch','Chi tiết hoàn thiện',5,'dissolve']]),
  story('mojo_menu','Thực Đơn Quán Cafe & Giá Món','commercial','9:16','vlog_coffee','food_vibrant','ttl_vlog_stamp','MENU HÔM NAY','Ghé quán ngay nhé',[
    ['morning_coffee','Ly signature sáng',3],['brunch_table','Combo bánh ngọt',3,'whip_right'],['saigon_vlog','Không gian quán',3,'light_leak'],['brunch_table','Ưu đãi thành viên',4,'zoom_out']]),
  story('remotion_stats','Remotion Thẻ Số Liệu Tăng Trưởng','commercial','16:9','tech_ai_launch','kodak_2383','ttl_chapter_01','TĂNG TRƯỞNG +240%','Đặt lịch demo ngay',[
    ['tech_laptop','Tổng quan dashboard',4],['podcast_duo','Đội ngũ trình bày',4,'pull_in_blur'],['cinema_stage','Cột mốc & kết quả',5,'dissolve']]),
  story('remotion_saas','Demo Ứng Dụng & Tính Năng (16:9)','commercial','16:9','tech_keynote','minimal_bright','wa_chrome_silver','RA MẮT PHIÊN BẢN MỚI','Trải nghiệm miễn phí',[
    ['cinema_stage','Mở màn vấn đề',3],['tech_laptop','Thao tác trực tiếp',4,'split_curtains'],['podcast_duo','Phản hồi người dùng',3,'wipe_left'],['tech_laptop','Kêu gọi cài đặt',4,'dip_black']]),
  story('vn_travel_8','VN Du Lịch Nhịp Nhanh 8 Cảnh','travel','9:16','vlog_travel_v2','teal_orange','ttl_cinematic_letter','VIỆT NAM 2026','Lưu làm lịch trình',[
    ['saigon_vlog','Khởi hành sáng sớm',2],['mountain_sunrise','Đón bình minh',2,'whip_left'],['ocean_coast','Đường ven biển',2,'pull_in_blur'],['morning_coffee','Dừng chân quán nhỏ',2,'film_burn'],['brunch_table','Ẩm thực địa phương',2,'whip_right'],['friends_sunset','Khoảnh khắc hoàng hôn',2,'light_leak'],['neon_street','Phố đêm rực rỡ',2,'flash_white'],['ocean_coast','Khép lại hành trình',4,'luma_fade']]),
  story('edits_talking','Edits Talking Head + B-Roll','talking_head','9:16','tech_tutorial','skin_glow','krk_hormozi','ĐỪNG BỎ QUA MẸO NÀY','Lưu video để thử',[
    ['creator_host','Hook nói thẳng camera',4],['desk_journal','B-Roll minh họa bước 1',3,'pull_in_blur'],['tech_laptop','B-Roll kết quả thực tế',3,'whip_left'],['creator_host','Chốt CTA cuối video',4,'wipe_right']]),
  story('edits_then_now','Hồi Đó vs Bây Giờ (Then & Now)','slideshow','9:16','cine_piano','sepia_heritage','ttl_minimal_quote','HỒI ĐÓ · 2019','VÀ BÂY GIỜ · 2026',[
    ['friends_sunset','Kỷ niệm cũ',4,undefined,'super8_grain'],['rainy_window','Quãng thời gian chuyển tiếp',3,'film_burn'],['saigon_vlog','Hiện tại trưởng thành',3,'flash_white'],['fashion_portrait','Phiên bản hôm nay',5,'light_leak']]),
  story('filmora_review4','Filmora Review 4 Góc Sản Phẩm','ecommerce','16:9','pop_unboxing','crisp_ecommerce','soc_rating_5star','ĐÁNH GIÁ CHI TIẾT 5★','Link ở phần mô tả',[
    ['tech_laptop','Toàn cảnh thiết bị',4],['podcast_duo','Cảm nhận ban đầu',3,'wipe_left'],['tech_laptop','Hiệu năng thực tế',4,'zoom_in'],['cinema_stage','Tổng kết đáng mua',4,'dissolve']]),
  story('couple_story','Chuyện Hai Đứa (Love Story)','slideshow','9:16','vlog_wedding','creamy_peach','ttl_cinematic_letter','NGÀY MÌNH GẶP NHAU','Mãi bên nhau nhé',[
    ['morning_coffee','Buổi hẹn đầu tiên',4],['saigon_vlog','Dạo phố cùng nhau',3,'heart_reveal'],['rainy_window','Ngày mưa trú tạm',3,'dissolve'],['brunch_table','Bữa tối kỷ niệm',3,'light_leak'],['friends_sunset','Khoảnh khắc trọn vẹn',5,'luma_fade']]),
  story('book_quote','Trích Dẫn Sách & Podcast Chill','quotes','1:1','lofi_midnight','fuji_eterna','krk_doc_serif','Một trang sách hay mỗi tối','Đọc thêm hôm nay',[
    ['desk_journal','Trang sách bên đèn vàng',6,undefined,'halation'],['morning_coffee','Khoảnh khắc suy ngẫm',6,'dissolve']]),
  story('event_promo','Mời Tham Gia Workshop / Sự Kiện','intro_outro','1:1','pop_flash','blockbuster_gold','wa_gold_3d','WORKSHOP SÁNG TẠO','ĐĂNG KÝ GIỮ CHỖ',[
    ['cinema_stage','Chủ đề sự kiện',3],['concert_stage','Không khí kết nối',3,'flash_white'],['creator_host','Diễn giả & lịch hẹn',4,'zoom_out']]),
  story('gaming_shorts','Highlight Game 15s Cực Gắt','gaming','9:16','phonk_sigma','tokyo_cyber','wa_neon_aqua','CLUTCH 1v4!','FOLLOW XEM THÊM',[
    ['gaming_esports','Vào giao tranh',3,undefined,undefined,'flash_in'],['neon_street','Pha xử lý tốc độ',2,'glitch',undefined,'montage'],['sports_car','Chuyển cảnh cao trào',2,'shake_cut','beat_pulse','bullet'],['concert_stage','Bùng nổ chiến thắng',2,'radial_rgb_flash'],['gaming_esports','Bảng MVP chốt hạ',4,'flash_white']]),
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
  // +12 Verified Public CapCut Templates
  linked('7577216553293483269',26396,story('photodump10','Photo Dump 10 Ảnh Aesthetic','slideshow','9:16','lofi_sunset','polaroid_600','ttl_vlog_stamp','10 KHOẢNH KHẮC','Hẹn tháng sau',[
    ['friends_sunset','Ảnh 1 · Khởi đầu',4],['morning_coffee','Ảnh 2 · Buổi sáng',4,'page_peel'],['saigon_vlog','Ảnh 3 · Đường phố',4,'dissolve'],['brunch_table','Ảnh 4 · Bữa trưa',4,'card_flip'],['desk_journal','Ảnh 5 · Góc làm việc',4,'light_leak'],['fashion_portrait','Ảnh 6 · Outfit hôm nay',4,'whip_left'],['ocean_coast','Ảnh 7 · Chiều biển',4,'film_burn'],['rainy_window','Ảnh 8 · Chiều mưa',4,'dissolve'],['neon_street','Ảnh 9 · Lên đèn',4,'flash_white'],['friends_sunset','Ảnh 10 · Tổng kết',5,'luma_fade']])),
  linked('7598579071844371719',16147,story('loadinggo','Loading Let\'s Go Slow-Mo','beatsync','9:16','beat_tiktok128','tokyo_cyber','wa_neon_aqua','LOADING... 100%','LET\'S GO!',[
    ['neon_street','Lấy đà mở đầu',4,undefined,undefined,'hero'],['sports_car','Chuyển tốc giữa nhịp',4,'whip_left','beat_pulse','montage'],['fashion_portrait','Slow-Mo thần thái',4,'flash_white','halation','bullet'],['concert_stage','Cao trào bùng nổ',4,'zoom_out']])),
  linked('7522153215266245949',17900,story('trend6','Xu Hướng 6 Khung Viral','beatsync','9:16','pop_kpop_spark','seoul_pastel','wa_pastel_cream','NEW TREND 2026','THỬ NGAY NHÉ',[
    ['fashion_portrait','Cảnh mở đầu',4],['sneaker_drop','Cận bước chuyển',3,'whip_down',undefined,'montage'],['saigon_vlog','Góc đường phố',3,'pull_in_blur'],['brunch_table','Khoảnh khắc vui',3,'flash_white'],['luxury_watch','Chi tiết điểm nhấn',3,'spin'],['friends_sunset','Kết thúc rực rỡ',4,'zoom_out']])),
  linked('7609700048347090194',14476,story('farhad','Pro Velocity 3 Cảnh','beatsync','9:16','phonk_brazil','cinestill_800t','wa_chrome_silver','VELOCITY PRO','00:14',[
    ['sports_car','Cảnh dẫn tốc độ',5,undefined,undefined,'flash_in'],['neon_street','Drop giữa nhịp',5,'whip_zoom_blur','beat_pulse','bullet'],['concert_stage','Hạ màn cực cuốn',5,'flash_white',undefined,'flash_out']])),
  linked('7596198828693441797',14321,story('cinematic5','Cinematic Pro 5 Cảnh','travel','9:16','cine_horizon','teal_orange','ttl_cinematic_letter','MY CINEMA','24FPS · MEMORY',[
    ['mountain_sunrise','Cảnh mở đại cảnh',4],['ocean_coast','Đường bờ biển',3,'luma_fade'],['saigon_vlog','Nhịp sống chậm',3,'dissolve'],['rainy_window','Ánh chiều qua kính',3,'film_burn'],['friends_sunset','Khung hình cuối',4,'dip_black']])),
  linked('7436065574519704893',10087,story('partymonster','Party Monster Beat Flash 1:1','beatsync','1:1','edm_festival','blade_runner','wa_violet_glitch','PARTY MONSTER','TONIGHT',[
    ['concert_stage','Nhịp 1',2],['neon_street','Nhịp 2',2,'flash_white'],['sports_car','Nhịp 3',2,'whip_left'],['fashion_portrait','Nhịp 4',2,'zoom_in'],['sneaker_drop','Nhịp 5',2,'glitch'],['luxury_watch','Nhịp 6',2,'spin'],['concert_stage','Nhịp 7',2,'flash_white'],['neon_street','Nhịp 8',2,'whip_right'],['sports_car','Nhịp 9',2,'zoom_out'],['fashion_portrait','Nhịp 10',2,'chromatic'],['friends_sunset','Nhịp 11',2,'flash_white'],['concert_stage','Nhịp 12',2,'shake_cut','beat_pulse'],['neon_street','Nhịp 13 · Kết',3,'dip_black']])),
  linked('7590214517804584208',15448,story('aesthetic3','Aesthetic 3 Cảnh Xu Hướng','vlog','9:16','lofi_sakura','fuji_eterna','ttl_vlog_stamp','NHẸ NHÀNG THÔI','Lưu lại khoảnh khắc',[
    ['morning_coffee','Khởi đầu buổi sáng',4],['desk_journal','Góc bàn nhỏ',4,'dissolve'],['saigon_vlog','Chiều nắng dịu',4,'light_leak']])),
  linked('7482172478484172085',14600,story('epic8','Epic Beat-Sync 8 Cảnh','gaming','9:16','trap_hype','tokyo_cyber','wa_cyber_double','EPIC EDIT','GGWP',[
    ['gaming_esports','Pha 1',3],['neon_street','Pha 2',2,'glitch'],['sports_car','Pha 3',2,'whip_left'],['concert_stage','Pha 4',2,'flash_white','beat_pulse'],['gaming_esports','Pha 5',2,'shake_cut'],['luxury_watch','Pha 6',2,'zoom_in'],['fashion_portrait','Pha 7',2,'chromatic'],['concert_stage','Pha 8 · Finale',3,'radial_rgb_flash']])),
  linked('7535752053906312501',7092,story('openingsimple','Mở Bài Thuyết Trình 16:9','intro_outro','16:9','tech_studio','nordic_cold','ttl_chapter_01','BÀI THUYẾT TRÌNH','',[
    ['cinema_stage','Khung mở đầu thuyết trình',8]])),
  linked('7003659578818809089',25893,story('luachon6','Trend Lựa Chọn 6 Cảnh (VN)','splitscreen','9:16','vina_bounce134','minimal_bright','wa_candy_pop','BẠN CHỌN CÁI NÀO?','BÌNH LUẬN BÊN DƯỚI ↓',[
    ['fashion_portrait','Lựa chọn 1',4],['sneaker_drop','Lựa chọn 2',4,'split_slide'],['luxury_watch','Lựa chọn 3',4,'wipe_left'],['skincare_bottle','Lựa chọn 4',4,'wipe_right'],['brunch_table','Lựa chọn 5',4,'whip_up'],['saigon_vlog','Chốt lựa chọn cuối',4,'zoom_out']])),
  linked('7313625815688809734',17716,story('portrait4','Chân Dung Aesthetic 4 Cảnh','quotes','9:16','lofi_rainy','creamy_peach','ttl_minimal_quote','TỰ TIN LÀ CHÍNH MÌNH','Hãy dịu dàng với bản thân',[
    ['fashion_portrait','Ánh nhìn đầu tiên',4],['rainy_window','Khoảnh khắc lắng lại',4,'dissolve'],['morning_coffee','Một góc bình yên',4,'light_leak'],['fashion_portrait','Nụ cười cuối',4,'luma_fade']])),
  linked('7314077713449372934',8497,story('retro43','Retro 4:3 Mini Edit 6 Cảnh','collage','4:3','lofi_chillhop','kodachrome_64','ttl_vlog_stamp','MY MINI EDIT','1998 · TAPE',[
    ['friends_sunset','Khung 1',3],['saigon_vlog','Khung 2',2,'page_peel'],['morning_coffee','Khung 3',2,'card_flip'],['brunch_table','Khung 4',2,'film_burn'],['neon_street','Khung 5',2,'whip_left'],['friends_sunset','Khung 6',3,'dissolve']])),
];
