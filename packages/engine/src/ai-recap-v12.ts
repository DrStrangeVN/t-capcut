// language: TypeScript, file: packages/engine/src/ai-recap-v12.ts, runtime: Node.js 22+, target: T-CapCut Engine v12
import {
  US_PER_SEC,
  createDefaultAudioState,
  createDefaultChromaKey,
  createDefaultColorGrade,
  createDefaultMask,
  createDefaultSpeed,
  createDefaultTextStyle,
  createDefaultTransform,
  type ClonedVoiceRecord,
  type MediaAsset,
  type Project,
  type RecapActSection,
  type RecapPlanRecord,
  type RecapSentenceAudioMode,
  type RecapSentenceItem,
  type RecapTemplateMode,
  type VoiceStudioEngineId,
} from '@t-capcut/schema';
import { probeMedia } from './media.js';
import { synthesizeVoiceStudio } from './voice-studio-v12.js';

interface ActBlueprint {
  actNumber: number;
  code: string;
  titleVi: string;
  titleEn: string;
  ratioStart: number;
  ratioEnd: number;
  defaultLinesVi: Array<{ text: string; audioMode: RecapSentenceAudioMode }>;
  defaultLinesEn: Array<{ text: string; audioMode: RecapSentenceAudioMode }>;
}

const BLUEPRINTS: Record<RecapTemplateMode, ActBlueprint[]> = {
  movie_recap: [
    {
      actNumber: 0,
      code: 'ACT 0 · CLIMAX HOOK',
      titleVi: 'Hook Cao Trào 30s Mở Đầu',
      titleEn: '30s Climax Hook Teaser',
      ratioStart: 0.72,
      ratioEnd: 0.84,
      defaultLinesVi: [
        { text: 'Khoảnh khắc định mệnh này đã thay đổi hoàn toàn số phận của nhân vật chính chỉ trong vài giây.', audioMode: 'AI_VOICE' },
        { text: '[Trích thoại gốc cao trào]', audioMode: 'ORIGINAL_VOICE' },
      ],
      defaultLinesEn: [
        { text: 'This single split-second decision shattered everything our protagonist believed in.', audioMode: 'AI_VOICE' },
        { text: '[Original climax dialogue quote]', audioMode: 'ORIGINAL_VOICE' },
      ],
    },
    {
      actNumber: 1,
      code: 'ACT 1 · WORLD & HERO',
      titleVi: 'Bối Cảnh & Nhân Vật Chính',
      titleEn: 'World & Protagonist Setup',
      ratioStart: 0.0,
      ratioEnd: 0.14,
      defaultLinesVi: [
        { text: 'Câu chuyện bắt đầu trong một thế giới tưởng chừng bình yên nhưng ẩn chứa quy luật tàn khốc.', audioMode: 'AI_VOICE' },
        { text: 'Nhân vật chính xuất hiện với điểm yếu chí mạng mà không ai ngờ tới.', audioMode: 'AI_VOICE' },
      ],
      defaultLinesEn: [
        { text: 'The story opens in an ordinary world hiding a ruthless secret beneath the surface.', audioMode: 'AI_VOICE' },
        { text: 'We meet our lead carrying a flaw nobody expects to matter.', audioMode: 'AI_VOICE' },
      ],
    },
    {
      actNumber: 2,
      code: 'ACT 2 · INCITING INCIDENT',
      titleVi: 'Biến Cố Khởi Phát',
      titleEn: 'The Inciting Incident',
      ratioStart: 0.14,
      ratioEnd: 0.28,
      defaultLinesVi: [
        { text: 'Mọi thứ đảo lộn ngay khi biến cố bất ngờ ập đến, buộc anh phải rời khỏi vùng an toàn.', audioMode: 'AI_VOICE' },
        { text: '[Nhịp thở ASMR chuyển cảnh]', audioMode: 'ASMR_BREAK' },
      ],
      defaultLinesEn: [
        { text: 'Everything snaps out of balance the instant an irreversible incident forces them to act.', audioMode: 'AI_VOICE' },
        { text: '[Ambient ASMR transition beat]', audioMode: 'ASMR_BREAK' },
      ],
    },
    {
      actNumber: 3,
      code: 'ACT 3 · RISING TRIALS',
      titleVi: 'Thử Thách Liên Tiếp',
      titleEn: 'Rising Trials & Allies',
      ratioStart: 0.28,
      ratioEnd: 0.44,
      defaultLinesVi: [
        { text: 'Bước vào chuỗi thử thách đầu tiên, cái giá phải trả ngày càng đắt và đồng minh bắt đầu lộ diện.', audioMode: 'AI_VOICE' },
      ],
      defaultLinesEn: [
        { text: 'Escalating tests push the stakes higher as fragile alliances form under pressure.', audioMode: 'AI_VOICE' },
      ],
    },
    {
      actNumber: 4,
      code: 'ACT 4 · MIDPOINT TWIST',
      titleVi: 'Cú Twist Giữa Phim',
      titleEn: 'The Midpoint Twist',
      ratioStart: 0.44,
      ratioEnd: 0.58,
      defaultLinesVi: [
        { text: 'Ngay giữa câu chuyện, sự thật động trời bị phơi bày khiến toàn bộ kế hoạch ban đầu sụp đổ.', audioMode: 'AI_VOICE' },
        { text: '[Trích thoại gốc cú twist]', audioMode: 'ORIGINAL_VOICE' },
      ],
      defaultLinesEn: [
        { text: 'At the midpoint, a brutal betrayal exposes the real enemy hiding in plain sight.', audioMode: 'AI_VOICE' },
        { text: '[Original midpoint reveal quote]', audioMode: 'ORIGINAL_VOICE' },
      ],
    },
    {
      actNumber: 5,
      code: 'ACT 5 · DARKEST HOUR',
      titleVi: 'Đáy Tuyệt Vọng',
      titleEn: 'All Is Lost / Darkest Hour',
      ratioStart: 0.58,
      ratioEnd: 0.72,
      defaultLinesVi: [
        { text: 'Bị dồn vào đường cùng và mất đi chỗ dựa quan trọng nhất, tưởng như tất cả đã chấm hết.', audioMode: 'AI_VOICE' },
        { text: '[Nhịp lắng ASMR]', audioMode: 'ASMR_BREAK' },
      ],
      defaultLinesEn: [
        { text: 'Cornered and stripped of every advantage, defeat looks absolute.', audioMode: 'AI_VOICE' },
        { text: '[Quiet tension ASMR breath]', audioMode: 'ASMR_BREAK' },
      ],
    },
    {
      actNumber: 6,
      code: 'ACT 6 · FINAL SHOWDOWN',
      titleVi: 'Trận Đối Đầu Cuối Cùng',
      titleEn: 'The Final Showdown',
      ratioStart: 0.72,
      ratioEnd: 0.88,
      defaultLinesVi: [
        { text: 'Quay trở lại cảnh cao trào mở đầu, nhân vật chính tung ra nước cờ quyết định lật ngược thế cờ.', audioMode: 'AI_VOICE' },
      ],
      defaultLinesEn: [
        { text: 'Returning to the opening climax, the final gamble flips the entire board.', audioMode: 'AI_VOICE' },
      ],
    },
    {
      actNumber: 7,
      code: 'ACT 7 · RESOLUTION & CTA',
      titleVi: 'Cái Kết & Thông Điệp Đọng Lại',
      titleEn: 'Resolution & Final Takeaway',
      ratioStart: 0.88,
      ratioEnd: 1.0,
      defaultLinesVi: [
        { text: 'Cái kết khép lại với một dư âm ám ảnh — bạn nghĩ quyết định đó đúng hay sai? Bình luận bên dưới nhé!', audioMode: 'AI_VOICE' },
      ],
      defaultLinesEn: [
        { text: 'The ending leaves one haunting question — would you have made the same call? Drop your take below.', audioMode: 'AI_VOICE' },
      ],
    },
  ],
  discovery_process: [
    { actNumber: 0, code: 'ACT 0 · RESULT HOOK', titleVi: 'Hook Kết Quả Đỉnh Cao', titleEn: 'Final Result Hook', ratioStart: 0.85, ratioEnd: 0.96, defaultLinesVi: [{ text: 'Từ con số không đến thành phẩm đáng kinh ngạc này — đây là toàn bộ quy trình thực tế.', audioMode: 'AI_VOICE' }], defaultLinesEn: [{ text: 'From raw materials to this unbelievable finish — here is the full process.', audioMode: 'AI_VOICE' }] },
    { actNumber: 1, code: 'ACT 1 · PROBLEM', titleVi: 'Bài Toán & Nguyên Liệu', titleEn: 'The Challenge & Raw Input', ratioStart: 0.0, ratioEnd: 0.14, defaultLinesVi: [{ text: 'Bước đầu tiên là kiểm tra hiện trạng và chuẩn bị toàn bộ công cụ cần thiết.', audioMode: 'AI_VOICE' }], defaultLinesEn: [{ text: 'First, we inspect the baseline challenge and stage every critical material.', audioMode: 'AI_VOICE' }] },
    { actNumber: 2, code: 'ACT 2 · FIRST BUILD', titleVi: 'Giai Đoạn Thử Nghiệm', titleEn: 'Prototype & First Attempt', ratioStart: 0.14, ratioEnd: 0.28, defaultLinesVi: [{ text: 'Lần thử đầu tiên diễn ra với âm thanh thực tế cực kỳ cuốn hút.', audioMode: 'AI_VOICE' }, { text: '[Âm thanh ASMR gia công]', audioMode: 'ASMR_BREAK' }], defaultLinesEn: [{ text: 'The initial pass immediately reveals the texture of the work.', audioMode: 'AI_VOICE' }, { text: '[Process ASMR sound break]', audioMode: 'ASMR_BREAK' }] },
    { actNumber: 3, code: 'ACT 3 · OBSTACLE', titleVi: 'Sự Cố Bất Ngờ', titleEn: 'Unexpected Bottleneck', ratioStart: 0.28, ratioEnd: 0.44, defaultLinesVi: [{ text: 'Nhưng ngay lúc tưởng sắp xong, một sự cố kỹ thuật buộc phải đổi hoàn toàn phương án.', audioMode: 'AI_VOICE' }], defaultLinesEn: [{ text: 'Right on schedule, a critical bottleneck forces a complete rethink.', audioMode: 'AI_VOICE' }] },
    { actNumber: 4, code: 'ACT 4 · BREAKTHROUGH', titleVi: 'Bước Ngoặt Kỹ Thuật', titleEn: 'Engineering Breakthrough', ratioStart: 0.44, ratioEnd: 0.6, defaultLinesVi: [{ text: 'Bí quyết nằm ở chi tiết nhỏ này giúp tăng tốc gấp ba lần mà vẫn giữ độ chính xác tuyệt đối.', audioMode: 'AI_VOICE' }], defaultLinesEn: [{ text: 'This tiny adjustment unlocks triple the speed with zero precision loss.', audioMode: 'AI_VOICE' }] },
    { actNumber: 5, code: 'ACT 5 · PRECISION DETAIL', titleVi: 'Tinh Chỉnh Hoàn Thiện', titleEn: 'Precision Refinement', ratioStart: 0.6, ratioEnd: 0.74, defaultLinesVi: [{ text: 'Từng chi tiết nhỏ được mài giũa cẩn thận trước bài kiểm tra chịu tải cuối cùng.', audioMode: 'AI_VOICE' }], defaultLinesEn: [{ text: 'Every tolerance is dialed in ahead of the final stress test.', audioMode: 'AI_VOICE' }] },
    { actNumber: 6, code: 'ACT 6 · LIVE TEST', titleVi: 'Kiểm Chứng Thực Tế', titleEn: 'Real-World Stress Test', ratioStart: 0.74, ratioEnd: 0.88, defaultLinesVi: [{ text: 'Khoảnh khắc bật công tắc kiểm chứng thực tế — và kết quả vượt xa kỳ vọng.', audioMode: 'AI_VOICE' }, { text: '[Âm thanh thực tế vận hành]', audioMode: 'ORIGINAL_VOICE' }], defaultLinesEn: [{ text: 'Switch flipped — the real-world test delivers beyond every benchmark.', audioMode: 'AI_VOICE' }, { text: '[Original live test audio]', audioMode: 'ORIGINAL_VOICE' }] },
    { actNumber: 7, code: 'ACT 7 · VERDICT', titleVi: 'Tổng Kết & Bài Học', titleEn: 'Final Verdict & Takeaway', ratioStart: 0.88, ratioEnd: 1.0, defaultLinesVi: [{ text: 'Tổng chi phí, thời gian và bài học đắt giá nhất bạn có thể áp dụng ngay hôm nay.', audioMode: 'AI_VOICE' }], defaultLinesEn: [{ text: 'Total cost, time invested, and the key lesson you can apply right away.', audioMode: 'AI_VOICE' }] },
  ],
  universal_recap: [
    { actNumber: 0, code: 'ACT 0 · VIRAL HOOK', titleVi: 'Hook Tóm Tắt Đắt Giá', titleEn: 'High-Retention Hook', ratioStart: 0.65, ratioEnd: 0.78, defaultLinesVi: [{ text: 'Đừng bỏ qua 30 giây đầu nếu bạn muốn biết điều gì thực sự xảy ra ở đoạn kết.', audioMode: 'AI_VOICE' }], defaultLinesEn: [{ text: 'Stay locked for the first 30 seconds to see why this ending broke the internet.', audioMode: 'AI_VOICE' }] },
    { actNumber: 1, code: 'ACT 1 · CONTEXT', titleVi: 'Đặt Vấn Đề', titleEn: 'Context & Premise', ratioStart: 0.0, ratioEnd: 0.14, defaultLinesVi: [{ text: 'Bối cảnh ban đầu đặt ra một câu hỏi lớn thu hút hàng triệu lượt xem.', audioMode: 'AI_VOICE' }], defaultLinesEn: [{ text: 'The setup introduces a premise that hooked millions immediately.', audioMode: 'AI_VOICE' }] },
    { actNumber: 2, code: 'ACT 2 · CATALYST', titleVi: 'Điểm Kích Hoạt', titleEn: 'The Catalyst', ratioStart: 0.14, ratioEnd: 0.28, defaultLinesVi: [{ text: 'Sự kiện kích hoạt khiến nhịp độ tăng vọt ngay từ phút đầu tiên.', audioMode: 'AI_VOICE' }], defaultLinesEn: [{ text: 'One catalyst launches the pace into overdrive.', audioMode: 'AI_VOICE' }] },
    { actNumber: 3, code: 'ACT 3 · ESCALATION', titleVi: 'Đẩy Cao Kịch Tính', titleEn: 'Escalation', ratioStart: 0.28, ratioEnd: 0.44, defaultLinesVi: [{ text: 'Mỗi lựa chọn đều kéo theo hệ quả bất ngờ khiến người xem không thể rời mắt.', audioMode: 'AI_VOICE' }], defaultLinesEn: [{ text: 'Every move raises the stakes and deepens the mystery.', audioMode: 'AI_VOICE' }] },
    { actNumber: 4, code: 'ACT 4 · PLOT TURN', titleVi: 'Bước Ngoặt Lớn', titleEn: 'Major Plot Turn', ratioStart: 0.44, ratioEnd: 0.6, defaultLinesVi: [{ text: 'Bước ngoặt bất ngờ đảo chiều hoàn toàn nhận định ban đầu của tất cả mọi người.', audioMode: 'AI_VOICE' }, { text: '[Trích đoạn âm thanh gốc]', audioMode: 'ORIGINAL_VOICE' }], defaultLinesEn: [{ text: 'A sharp plot turn flips every assumption upside down.', audioMode: 'AI_VOICE' }, { text: '[Original clip quote]', audioMode: 'ORIGINAL_VOICE' }] },
    { actNumber: 5, code: 'ACT 5 · TENSION PEAK', titleVi: 'Căng Thẳng Cực Độ', titleEn: 'Peak Tension', ratioStart: 0.6, ratioEnd: 0.75, defaultLinesVi: [{ text: 'Không khí nghẹt thở trước khi đáp án cuối cùng được hé lộ.', audioMode: 'AI_VOICE' }, { text: '[Khoảng lặng ASMR]', audioMode: 'ASMR_BREAK' }], defaultLinesEn: [{ text: 'Tension maxes out right before the truth hits.', audioMode: 'AI_VOICE' }, { text: '[ASMR suspense beat]', audioMode: 'ASMR_BREAK' }] },
    { actNumber: 6, code: 'ACT 6 · PAYOFF', titleVi: 'Màn Lật Kèo Đỉnh Cao', titleEn: 'The Big Payoff', ratioStart: 0.75, ratioEnd: 0.9, defaultLinesVi: [{ text: 'Mọi manh mối ghép lại hoàn hảo trong màn lật kèo thỏa mãn nhất.', audioMode: 'AI_VOICE' }], defaultLinesEn: [{ text: 'Every clue locks into place for the ultimate payoff.', audioMode: 'AI_VOICE' }] },
    { actNumber: 7, code: 'ACT 7 · OUTRO', titleVi: 'Đúc Kết & Kêu Gọi', titleEn: 'Takeaway & Outro', ratioStart: 0.9, ratioEnd: 1.0, defaultLinesVi: [{ text: 'Theo dõi kênh để không bỏ lỡ phần phân tích tiếp theo!', audioMode: 'AI_VOICE' }], defaultLinesEn: [{ text: 'Subscribe for the next deep breakdown!', audioMode: 'AI_VOICE' }] },
  ],
};

function fmtYtTs(sec: number): string {
  const s = Math.max(0, Math.floor(sec));
  const m = Math.floor(s / 60);
  const r = s % 60;
  return `${String(m).padStart(2, '0')}:${String(r).padStart(2, '0')}`;
}

export function buildYouTubeTimestampsFromActs(acts: RecapActSection[]): string {
  let cursor = 0;
  const lines: string[] = [];
  for (const act of acts) {
    lines.push(`${fmtYtTs(cursor)} ${act.title}`);
    const actDur = act.sentences.reduce((sum, s) => {
      if (s.audioMode === 'ASMR_BREAK') return sum + 1.5;
      const words = s.text.split(/\s+/).filter(Boolean).length;
      return sum + Math.max(2.0, Math.min(12.0, words * 0.42));
    }, 0);
    cursor += Math.max(2, actDur);
  }
  return lines.join('\n');
}

export function generateViralTitleFormulas(topic: string, language: string): Array<{ formula: string; title: string; hookScore: number }> {
  const clean = topic.replace(/\.[^.]+$/, '').replace(/[_-]+/g, ' ').trim() || 'Câu Chuyện Kỳ Lạ';
  if (language.startsWith('en')) {
    return [
      { formula: 'Curiosity Gap', title: `What Nobody Noticed About ${clean} Until the Final 30 Seconds`, hookScore: 95 },
      { formula: 'Stakes & Twist', title: `He Risked Everything in ${clean} — And the Ending Changed Everything`, hookScore: 93 },
      { formula: '7-Act Breakdown', title: `${clean} Explained in 7 Unforgettable Acts (Full Recap)`, hookScore: 89 },
      { formula: 'Contrast Shock', title: `Everyone Thought ${clean} Was Over... Until This Happened`, hookScore: 91 },
    ];
  }
  return [
    { formula: 'Curiosity Gap (Khoảng Trống Tò Mò)', title: `Sự Thật Đằng Sau ${clean} Mà 99% Người Xem Bỏ Lỡ Ở 30 Giây Cuối`, hookScore: 96 },
    { formula: 'Stakes & Twist (Đánh Cược & Lật Kèo)', title: `Đánh Cược Tất Cả Trong ${clean} — Cú Twist Phút Chót Khiến Cả Rạp Lặng Người`, hookScore: 94 },
    { formula: '7-Act Recap (Tóm Tắt 7 Hồi)', title: `Tóm Tắt Trọn Vẹn ${clean} Trong 7 Hồi Kịch Tính (Review Chi Tiết)`, hookScore: 90 },
    { formula: 'Contrast Shock (Tương Phản Gây Sốc)', title: `Ai Cũng Tưởng ${clean} Đã Hết Hy Vọng... Cho Đến Khoảnh Khắc Này`, hookScore: 92 },
  ];
}

/**
 * Generates a full 7-Act Recap Plan (Act 0 Climax Hook + Acts 1-7) with 4 viral title formulas,
 * YouTube 7-Act timestamps, per-sentence audio mode (AI_VOICE / ORIGINAL_VOICE / ASMR_BREAK),
 * and smart video-scene matching against the source asset.
 */
export function buildRecap7ActPlan(opts: {
  project: Project;
  sourceAssetId?: string;
  mode?: RecapTemplateMode;
  language?: string;
  customScript?: string;
  topicTitle?: string;
}): RecapPlanRecord {
  const mode: RecapTemplateMode = opts.mode ?? 'movie_recap';
  const language = opts.language ?? 'vi';
  const isEn = language.startsWith('en');

  const videoAssets = Object.values(opts.project.assets).filter((a) => a.kind === 'video');
  const asset: MediaAsset | undefined =
    (opts.sourceAssetId ? opts.project.assets[opts.sourceAssetId] : undefined) ?? videoAssets[0];
  const assetDurationSec = Math.max(12, asset ? asset.durationUs / US_PER_SEC : 120);
  const topic = opts.topicTitle?.trim() || asset?.name || opts.project.name;

  const blueprints = BLUEPRINTS[mode] ?? BLUEPRINTS.movie_recap;
  const customLines = (opts.customScript ?? '')
    .split(/\r?\n+/)
    .map((l) => l.trim())
    .filter(Boolean);

  const acts: RecapActSection[] = blueprints.map((bp, bpIdx) => {
    const startSec = Math.round(bp.ratioStart * assetDurationSec * 100) / 100;
    const endSec = Math.round(Math.max(startSec + 1.5, bp.ratioEnd * assetDurationSec) * 100) / 100;
    const actSpan = Math.max(1.5, endSec - startSec);

    let lineSpecs = isEn ? bp.defaultLinesEn : bp.defaultLinesVi;
    if (customLines.length >= 8) {
      const perAct = Math.max(1, Math.ceil(customLines.length / 8));
      const slice = customLines.slice(bpIdx * perAct, (bpIdx + 1) * perAct);
      if (slice.length > 0) {
        lineSpecs = slice.map((txt) => ({
          text: txt,
          audioMode: /\[(?:orig|thoại gốc|quote)\]/i.test(txt)
            ? 'ORIGINAL_VOICE'
            : /\[(?:asmr|ambient|nhịp thở)\]/i.test(txt)
              ? 'ASMR_BREAK'
              : 'AI_VOICE',
        }));
      }
    }

    // If source asset has transcript segments inside this act window, enrich ORIGINAL_VOICE line
    const matchingTx = (asset?.transcript ?? []).find(
      (seg) => seg.startUs / US_PER_SEC >= startSec && seg.startUs / US_PER_SEC <= endSec
    );

    const sentences: RecapSentenceItem[] = lineSpecs.map((spec, sIdx) => {
      const segDur = Math.max(1.2, actSpan / lineSpecs.length);
      const sStart = Math.round((startSec + sIdx * segDur) * 100) / 100;
      const sEnd = Math.round(Math.min(assetDurationSec, sStart + segDur) * 100) / 100;
      let text = spec.text;
      if (spec.audioMode === 'ORIGINAL_VOICE' && matchingTx?.text) {
        text = `"${matchingTx.text}"`;
      }
      return {
        id: `recap_s_${bp.actNumber}_${sIdx + 1}`,
        actNumber: bp.actNumber,
        text,
        audioMode: spec.audioMode,
        matchedStartSec: sStart,
        matchedEndSec: Math.max(sStart + 0.8, sEnd),
        confidence: matchingTx ? 0.94 : 0.86,
        pauseAfterMs: spec.audioMode === 'ASMR_BREAK' ? 350 : 180,
      };
    });

    return {
      actNumber: bp.actNumber,
      code: bp.code,
      title: isEn ? bp.titleEn : bp.titleVi,
      summary: sentences.map((s) => s.text).join(' '),
      startSec,
      endSec,
      sentences,
    };
  });

  const titleFormulas = generateViralTitleFormulas(topic, language);
  const youtubeTimestamps = buildYouTubeTimestampsFromActs(acts);
  const estimatedDurationSec = Math.round(
    acts.reduce(
      (sum, a) =>
        sum +
        a.sentences.reduce((acc, s) => {
          if (s.audioMode === 'ASMR_BREAK') return acc + 1.5;
          const words = s.text.split(/\s+/).filter(Boolean).length;
          return acc + Math.max(2.0, Math.min(10.0, words * 0.42));
        }, 0),
      0
    )
  );

  const now = Date.now();
  return {
    id: `recap_${now}_${Math.random().toString(36).slice(2, 6)}`,
    projectId: opts.project.id,
    sourceAssetId: asset?.id ?? '',
    mode,
    language,
    titleFormulas,
    selectedTitle: titleFormulas[0]!.title,
    youtubeTimestamps,
    acts,
    estimatedDurationSec,
    createdAt: now,
    updatedAt: now,
  };
}

/**
 * Rematch a single sentence's scene timestamps, text, or audio mode (AI_VOICE / ORIGINAL_VOICE / ASMR_BREAK).
 */
export function rematchRecapSentence(
  plan: RecapPlanRecord,
  sentenceId: string,
  patch: {
    matchedStartSec?: number;
    matchedEndSec?: number;
    audioMode?: RecapSentenceAudioMode;
    text?: string;
  }
): RecapPlanRecord {
  const next = structuredClone(plan);
  let found = false;
  for (const act of next.acts) {
    for (const s of act.sentences) {
      if (s.id === sentenceId) {
        if (typeof patch.matchedStartSec === 'number' && Number.isFinite(patch.matchedStartSec)) {
          s.matchedStartSec = Math.max(0, patch.matchedStartSec);
        }
        if (typeof patch.matchedEndSec === 'number' && Number.isFinite(patch.matchedEndSec)) {
          s.matchedEndSec = Math.max(s.matchedStartSec + 0.5, patch.matchedEndSec);
        }
        if (patch.audioMode) s.audioMode = patch.audioMode;
        if (typeof patch.text === 'string' && patch.text.trim()) s.text = patch.text.trim();
        s.confidence = 0.98;
        found = true;
      }
    }
  }
  if (!found) throw new Error(`Recap sentence not found: ${sentenceId}`);
  next.youtubeTimestamps = buildYouTubeTimestampsFromActs(next.acts);
  next.updatedAt = Date.now();
  return next;
}

/**
 * Assemble the 7-Act Recap onto the active Project timeline:
 * Audio-driven pacing (synthesizing AI_VOICE lines via Voice Studio/Cloned Voice, keeping ORIGINAL_VOICE live audio,
 * inserting ASMR_BREAK transitions, synced captions, and Act 0..7 chapter markers).
 */
export async function assembleRecap7ActTimeline(
  project: Project,
  plan: RecapPlanRecord,
  opts: {
    voiceEngine?: VoiceStudioEngineId;
    voiceId?: string;
    clonedVoice?: ClonedVoiceRecord | null;
    synthesizeAudio?: boolean;
    outDir: string;
    tempDir: string;
    registerAsset?: (asset: MediaAsset) => void;
  }
): Promise<{
  project: Project;
  videoClipCount: number;
  voiceClipCount: number;
  captionClipCount: number;
  totalDurationSec: number;
  youtubeTimestamps: string;
}> {
  const next = structuredClone(project);
  const srcAsset =
    (plan.sourceAssetId ? next.assets[plan.sourceAssetId] : undefined) ??
    Object.values(next.assets).find((a) => a.kind === 'video');

  const mainTrack = next.tracks.find((t) => t.type === 'video' && t.isMain) ?? next.tracks.find((t) => t.type === 'video') ?? next.tracks[0]!;
  const textTrack = next.tracks.find((t) => t.type === 'text') ?? next.tracks[0]!;
  let voiceTrack = next.tracks.find((t) => t.type === 'audio' && /recap|voice/i.test(t.name));
  if (!voiceTrack) {
    voiceTrack = {
      id: `track_recap_vo_${Date.now().toString(36)}`,
      type: 'audio',
      name: 'Recap Voiceover',
      index: Math.min(...next.tracks.map((t) => t.index), 0) - 1,
      isMain: false,
      magnetic: false,
      muted: false,
      solo: false,
      hidden: false,
      locked: false,
      volume: 1,
    };
    next.tracks.push(voiceTrack);
  }

  // Clear old main-track clips only when assembling into an existing recap; keep assets intact
  const doSynth = opts.synthesizeAudio !== false;
  let cursorUs = 0;
  let videoClipCount = 0;
  let voiceClipCount = 0;
  let captionClipCount = 0;
  const ytLines: string[] = [];

  for (const act of plan.acts) {
    ytLines.push(`${fmtYtTs(cursorUs / US_PER_SEC)} ${act.title}`);
    next.markers.push({
      id: `mk_recap_${act.actNumber}_${Date.now().toString(36)}`,
      timeUs: cursorUs,
      label: `${act.code}: ${act.title}`,
      color: act.actNumber === 0 ? '#f59e0b' : '#38bdf8',
      kind: 'user',
    });

    for (const sentence of act.sentences) {
      let clipDurUs = Math.max(1_200_000, Math.round((sentence.matchedEndSec - sentence.matchedStartSec) * US_PER_SEC));
      let synthWords = undefined;

      if (sentence.audioMode === 'ASMR_BREAK') {
        clipDurUs = 1_500_000;
      } else if (sentence.audioMode === 'AI_VOICE' && doSynth) {
        try {
          const synth = await synthesizeVoiceStudio(
            {
              text: sentence.text,
              engine: opts.voiceEngine ?? 'edge-tts',
              voiceId: opts.voiceId,
              language: plan.language,
              speed: 1.08,
              pauseMs: 0,
              trimSilence: true,
            },
            {
              outDir: opts.outDir,
              tempDir: opts.tempDir,
              clonedVoice: opts.clonedVoice,
            }
          );
          const assetId = `recap_vo_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`;
          const voAsset = await probeMedia(synth.audioPath, assetId);
          voAsset.name = `Act ${act.actNumber} · ${sentence.text.slice(0, 24)}`;
          next.assets[voAsset.id] = voAsset;
          opts.registerAsset?.(voAsset);

          const voDurUs = Math.max(600_000, voAsset.durationUs || synth.durationUs);
          clipDurUs = voDurUs + Math.round((sentence.pauseAfterMs ?? 150) * 1000);
          synthWords = synth.segment.words;

          const voClipId = `clip_rvo_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`;
          next.clips[voClipId] = {
            id: voClipId,
            trackId: voiceTrack.id,
            assetId: voAsset.id,
            kind: 'audio',
            name: voAsset.name,
            timelineStartUs: cursorUs,
            durationUs: voDurUs,
            sourceStartUs: 0,
            sourceDurationUs: voDurUs,
            locked: false,
            disabled: false,
            transform: createDefaultTransform(),
            colorGrade: createDefaultColorGrade(),
            chromaKey: createDefaultChromaKey(),
            mask: createDefaultMask(),
            speed: createDefaultSpeed(),
            audio: createDefaultAudioState(),
            keyframes: {},
            effects: [],
            aiMattingEnabled: false,
            autoReframeEnabled: false,
          };
          voiceClipCount++;
        } catch {
          const words = sentence.text.split(/\s+/).filter(Boolean).length;
          clipDurUs = Math.max(1_800_000, Math.round(words * 400_000));
        }
      } else if (sentence.audioMode === 'AI_VOICE') {
        const words = sentence.text.split(/\s+/).filter(Boolean).length;
        clipDurUs = Math.max(1_800_000, Math.round(words * 400_000));
      }

      // Video clip matched to source asset range
      if (srcAsset) {
        const vClipId = `clip_rv_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`;
        const maxSrcStart = Math.max(0, srcAsset.durationUs - 500_000);
        const srcStartUs = Math.min(maxSrcStart, Math.round(sentence.matchedStartSec * US_PER_SEC));
        const availSrc = Math.max(500_000, srcAsset.durationUs - srcStartUs);
        const usedDurUs = Math.min(clipDurUs, availSrc);
        const audioState = createDefaultAudioState();
        if (sentence.audioMode === 'AI_VOICE') {
          audioState.volume = 0.12; // duck original film sound under AI narrator
        } else if (sentence.audioMode === 'ASMR_BREAK') {
          audioState.volume = 0.85;
          audioState.fadeInUs = 250_000;
          audioState.fadeOutUs = 250_000;
        }
        next.clips[vClipId] = {
          id: vClipId,
          trackId: mainTrack.id,
          assetId: srcAsset.id,
          kind: 'video',
          name: `Act ${act.actNumber} · ${sentence.audioMode}`,
          timelineStartUs: cursorUs,
          durationUs: usedDurUs,
          sourceStartUs: srcStartUs,
          sourceDurationUs: usedDurUs,
          locked: false,
          disabled: false,
          transform: createDefaultTransform(),
          colorGrade: createDefaultColorGrade(),
          chromaKey: createDefaultChromaKey(),
          mask: createDefaultMask(),
          speed: createDefaultSpeed(),
          audio: audioState,
          keyframes: {},
          effects: [],
          aiMattingEnabled: false,
          autoReframeEnabled: false,
        };
        videoClipCount++;
      }

      // Synced caption clip for AI_VOICE & ORIGINAL_VOICE
      if (sentence.audioMode !== 'ASMR_BREAK') {
        const tClipId = `clip_rt_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`;
        next.clips[tClipId] = {
          id: tClipId,
          trackId: textTrack.id,
          assetId: null,
          kind: 'text',
          name: `Act ${act.actNumber} Sub`,
          timelineStartUs: cursorUs,
          durationUs: clipDurUs,
          sourceStartUs: 0,
          sourceDurationUs: clipDurUs,
          locked: false,
          disabled: false,
          transform: { ...createDefaultTransform(), y: 0.35 },
          colorGrade: createDefaultColorGrade(),
          chromaKey: createDefaultChromaKey(),
          mask: createDefaultMask(),
          speed: createDefaultSpeed(),
          audio: createDefaultAudioState(),
          keyframes: {},
          text: {
            ...createDefaultTextStyle(sentence.text),
            fontSize: 44,
            karaokeEnabled: sentence.audioMode === 'AI_VOICE',
            karaokePreset: sentence.audioMode === 'ORIGINAL_VOICE' ? 'classic-pill' : 'capcut-yellow',
            color: sentence.audioMode === 'ORIGINAL_VOICE' ? '#38BDF8' : '#FFFFFF',
            ...(synthWords ? { words: synthWords } : {}),
          },
          effects: [],
          aiMattingEnabled: false,
          autoReframeEnabled: false,
        };
        captionClipCount++;
      }

      cursorUs += clipDurUs;
    }
  }

  return {
    project: next,
    videoClipCount,
    voiceClipCount,
    captionClipCount,
    totalDurationSec: Math.round((cursorUs / US_PER_SEC) * 100) / 100,
    youtubeTimestamps: ytLines.join('\n'),
  };
}
