import type { ScriptSceneSpec } from '@t-capcut/schema';

export interface ScriptBlueprint {
  id: string;
  name: string;
  category: 'tiktok_shop' | 'tech_review' | 'educational' | 'storytelling' | 'top_list';
  aspectRatio: '9:16' | '16:9';
  language: 'vi' | 'en';
  recommendedLutId: string;
  recommendedMusicId: string;
  sampleScript: string;
}

export const SCRIPT_BLUEPRINTS: ScriptBlueprint[] = [
  {
    id: 'sb_tiktok_hook_cta',
    name: 'TikTok Hook → Giá Trị → CTA (20s)',
    category: 'tiktok_shop',
    aspectRatio: '9:16',
    language: 'vi',
    recommendedLutId: 'lut_crisp_ecommerce',
    recommendedMusicId: 'mus_beat_tiktok128',
    sampleScript: `[Hook] Đừng tốn cả buổi tối cắt từng đoạn video thủ công nữa!
[Vấn đề] Nhiều nhà sáng tạo mất hơn hai giờ chỉ để căn nhịp nhạc, gõ phụ đề và chỉnh màu cho một clip ngắn.
[Giải pháp] Với T-CapCut Studio, bạn chỉ cần dán kịch bản hoặc chọn mẫu làm nhanh là toàn bộ timeline, giọng đọc và phụ đề karaoke tự động sẵn sàng trong vài giây.
[CTA] Lưu video này lại và thử ngay tính năng Quick Create hôm nay nhé!`,
  },
  {
    id: 'sb_product_review',
    name: 'Review Sản Phẩm Chuyển Đổi Cao (25s)',
    category: 'tiktok_shop',
    aspectRatio: '9:16',
    language: 'vi',
    recommendedLutId: 'lut_minimal_bright',
    recommendedMusicId: 'mus_vlog_morning',
    sampleScript: `[Mở đầu] Món đồ nhỏ gọn nhưng thay đổi hoàn toàn góc làm việc của mình!
[Điểm mạnh 1] Thiết kế nhôm nguyên khối cầm chắc tay, hoàn thiện tỉ mỉ đến từng đường viền.
[Điểm mạnh 2] Hiệu năng chạy cực êm suốt cả ngày mà không hề nóng máy hay tụt pin nhanh.
[Tổng kết] Chấm 9.5 trên 10 điểm, link sản phẩm chính hãng mình để ngay ở giỏ hàng bên dưới.`,
  },
  {
    id: 'sb_ai_tech_demo',
    name: 'Demo Ứng Dụng AI & Tech Keynote (16:9)',
    category: 'tech_review',
    aspectRatio: '16:9',
    language: 'vi',
    recommendedLutId: 'lut_minimal_bright',
    recommendedMusicId: 'mus_tech_review',
    sampleScript: `[Giới thiệu] Chào mừng đến với thế hệ dựng phim kết nối trực tiếp AI Agent qua giao thức MCP.
[Tự động hóa] Chỉ với một câu lệnh tự nhiên, hệ thống tự phân tích nhịp điệu, loại bỏ khoảng lặng và căn chỉnh màu sắc đồng bộ.
[Hiệu năng] Mọi tác vụ giải mã và xuất phim 4K 60fps chạy trực tiếp trên phần cứng Apple Silicon hoàn toàn ngoại tuyến.
[Kết thúc] Bắt đầu tăng tốc quy trình sáng tạo của bạn ngay hôm nay.`,
  },
  {
    id: 'sb_top3_tips',
    name: 'Top 3 Mẹo Nhanh Tăng View (Shorts/Reels)',
    category: 'top_list',
    aspectRatio: '9:16',
    language: 'vi',
    recommendedLutId: 'lut_teal_orange',
    recommendedMusicId: 'mus_beat_cyber120',
    sampleScript: `[Hook] Ba mẹo dựng video giúp giữ chân người xem tăng gấp đôi ngay lập tức!
[Mẹo 1] Luôn đặt câu hook và chữ lớn trong ba giây đầu tiên để chặn lượt lướt qua.
[Mẹo 2] Cắt gọn toàn bộ khoảng lặng thừa và đổi góc quay mỗi ba đến bốn giây.
[Mẹo 3] Dùng phụ đề chạy chữ karaoke rõ nét và đặt nội dung tránh vùng che của nút tương tác.`,
  },
  {
    id: 'sb_daily_story',
    name: 'Storytelling Mini-Vlog Aesthetic',
    category: 'storytelling',
    aspectRatio: '9:16',
    language: 'vi',
    recommendedLutId: 'lut_kodak_2383',
    recommendedMusicId: 'mus_lofi_rainy',
    sampleScript: `[Sáng sớm] Sáu giờ sáng Sài Gòn sau cơn mưa luôn mang một nhịp điệu rất khác.
[Khoảnh khắc] Một ly cà phê nóng, vài dòng ghi chú mới và không gian yên tĩnh trước khi thành phố thức giấc.
[Thông điệp] Đôi khi điều giúp chúng ta đi xa hơn không phải là vội vã, mà là giữ được sự tập trung bền bỉ mỗi ngày.`,
  },
];

const SCENE_TRANSITIONS = ['dissolve', 'whip_left', 'zoom_in', 'whip_right', 'flash_white'];

/**
 * Deterministic, diacritic-safe Vietnamese & English script parser that converts raw script text
 * into timed ScriptSceneSpec items ready for multi-track timeline + TTS voiceover synthesis.
 */
export function parseScriptToScenes(
  rawScript: string,
  opts?: { wordsPerSec?: number; minSceneSec?: number; maxSceneSec?: number }
): ScriptSceneSpec[] {
  const wordsPerSec = Math.max(1.5, Math.min(5, opts?.wordsPerSec ?? 2.7));
  const minSceneSec = Math.max(1.5, opts?.minSceneSec ?? 2.4);
  const maxSceneSec = Math.max(minSceneSec, opts?.maxSceneSec ?? 8.5);

  const normalized = rawScript.replace(/\r\n/g, '\n').trim();
  if (!normalized) return [];

  // Split by blank lines or single lines; merge standalone [Heading] lines with the following narration line.
  const rawLines = normalized
    .split(/\n+/)
    .map((line) => line.trim())
    .filter(Boolean);

  let chunks: string[] = [];
  for (let i = 0; i < rawLines.length; i++) {
    const line = rawLines[i]!;
    if (/^\[([^\]]+)\]\s*:?\s*$/.test(line) && i + 1 < rawLines.length && !/^\[([^\]]+)\]\s*:?\s*$/.test(rawLines[i + 1]!)) {
      chunks.push(`${line.replace(/:\s*$/, '')} ${rawLines[i + 1]!}`);
      i++;
    } else {
      chunks.push(line);
    }
  }

  if (chunks.length === 1 && chunks[0]!.length > 110) {
    chunks = chunks[0]!
      .split(/(?<=[.!?…])\s+/)
      .map((s) => s.trim())
      .filter(Boolean);
  }

  return chunks
    .map((chunk, idx): ScriptSceneSpec | null => {
      const tagMatch = chunk.match(/^\[([^\]]+)\]\s*:?\s*(.*)$/);
      const heading = tagMatch ? tagMatch[1]!.trim() : idx === 0 ? 'Hook' : `Cảnh ${idx + 1}`;
      const narration = (tagMatch ? tagMatch[2]! : chunk).trim();
      if (!narration) return null;
      const words = narration.split(/\s+/).filter(Boolean);
      const estSec = Number(
        Math.max(minSceneSec, Math.min(maxSceneSec, words.length / wordsPerSec + 0.55)).toFixed(2)
      );

      // Compact punchy on-screen caption (first 9 words if very long)
      const onScreenText = words.length > 10 ? `${words.slice(0, 9).join(' ')}…` : narration;

      return {
        index: idx,
        heading,
        narration,
        onScreenText,
        durationSec: estSec,
        visualCue: heading,
        transitionId: idx === 0 ? undefined : SCENE_TRANSITIONS[(idx - 1) % SCENE_TRANSITIONS.length],
      };
    })
    .filter((x): x is ScriptSceneSpec => x !== null)
    .map((sc, idx): ScriptSceneSpec => ({
      ...sc,
      index: idx,
      transitionId: idx === 0 ? undefined : SCENE_TRANSITIONS[(idx - 1) % SCENE_TRANSITIONS.length],
    }));
}
