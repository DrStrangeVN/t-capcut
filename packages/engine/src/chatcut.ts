import {
  ASPECT_RATIO_DIMENSIONS,
  US_PER_SEC,
  computeDurationFromSpeed,
  createDefaultAudioState,
  createDefaultChromaKey,
  createDefaultColorGrade,
  createDefaultMask,
  createDefaultSpeed,
  createDefaultTextStyle,
  createDefaultTransform,
  type ChatCutDiffOp,
  type ChatCutPlan,
  type Clip,
  type Project,
} from '@t-capcut/schema';
import { detectBeats, detectScenes, detectSilence, findFillerWordSpans, transcribeMedia } from './ai.js';
import {
  AUDIO_MUSIC_CATALOG,
  DEFAULT_BRAND_KITS,
  LUTS_CATALOG,
  STICKERS_CATALOG,
  SUB_TEMPLATES_CATALOG,
  TEXT_CATALOG,
  TEXT_TEMPLATES_CATALOG,
  TRANSITIONS_CATALOG,
  VFX_CATALOG,
  VIDEO_TEMPLATES_CATALOG,
  applyBrandKitToProject,
  applyVideoTemplateToProject,
  buildAutoBeatMontageProject,
  buildComposedTextStyle,
  buildTextStyleFromPreset,
  insertSubTemplateAtPlayhead,
  type AutoMontageStyle,
} from '@t-capcut/presets';
import { auditTimelineRetention } from './retention-audit.js';

export interface ChatCutLlmConfig {
  provider: 'ollama' | 'openai' | 'gemini' | 'claude';
  endpoint?: string;
  model?: string;
  apiKey?: string;
}

export interface BuildChatCutOptions {
  selectedClipId?: string | null;
  visionBinPath?: string | null;
  llmConfig?: ChatCutLlmConfig | null;
  fetchImpl?: typeof fetch;
}

export function extractJsonObject(rawText: string): string {
  const trimmed = rawText.trim();
  if (!trimmed) return '';
  const fenced = trimmed.match(/```(?:json)?\s*([\s\S]*?)```/i);
  const candidate = fenced ? fenced[1]!.trim() : trimmed;
  if (candidate.startsWith('{') && candidate.endsWith('}')) return candidate;
  const firstBrace = candidate.indexOf('{');
  const lastBrace = candidate.lastIndexOf('}');
  if (firstBrace >= 0 && lastBrace > firstBrace) {
    return candidate.slice(firstBrace, lastBrace + 1);
  }
  return candidate;
}

export function buildLlmRequestSpec(
  llm: ChatCutLlmConfig,
  systemPrompt: string,
  userContent: string
): { url: string; headers: Record<string, string>; body: Record<string, unknown> } | null {
  if (llm.provider === 'ollama') {
    const endpoint = (llm.endpoint || 'http://127.0.0.1:11434').replace(/\/$/, '');
    return {
      url: `${endpoint}/api/chat`,
      headers: { 'Content-Type': 'application/json' },
      body: {
        model: llm.model || 'qwen2.5:7b',
        stream: false,
        format: 'json',
        messages: [
          { role: 'system', content: systemPrompt },
          { role: 'user', content: userContent },
        ],
      },
    };
  }
  if (llm.provider === 'openai' && llm.apiKey) {
    const endpoint = (llm.endpoint || 'https://api.openai.com/v1').replace(/\/$/, '');
    return {
      url: `${endpoint}/chat/completions`,
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${llm.apiKey}`,
      },
      body: {
        model: llm.model || 'gpt-4o-mini',
        response_format: { type: 'json_object' },
        messages: [
          { role: 'system', content: systemPrompt },
          { role: 'user', content: userContent },
        ],
      },
    };
  }
  if (llm.provider === 'gemini' && llm.apiKey) {
    const model = llm.model || 'gemini-2.5-flash';
    const base = (llm.endpoint || 'https://generativelanguage.googleapis.com/v1beta').replace(/\/$/, '');
    return {
      url: `${base}/models/${encodeURIComponent(model)}:generateContent?key=${encodeURIComponent(llm.apiKey)}`,
      headers: { 'Content-Type': 'application/json' },
      body: {
        contents: [{ parts: [{ text: `${systemPrompt}\n${userContent}` }] }],
        generationConfig: { responseMimeType: 'application/json' },
      },
    };
  }
  if (llm.provider === 'claude' && llm.apiKey) {
    const rawEndpoint = (llm.endpoint || 'https://api.anthropic.com').replace(/\/$/, '');
    const url = rawEndpoint.endsWith('/v1/messages')
      ? rawEndpoint
      : rawEndpoint.endsWith('/v1')
        ? `${rawEndpoint}/messages`
        : `${rawEndpoint}/v1/messages`;
    return {
      url,
      headers: {
        'Content-Type': 'application/json',
        'x-api-key': llm.apiKey,
        'anthropic-version': '2023-06-01',
      },
      body: {
        model: llm.model || 'claude-3-5-sonnet-latest',
        max_tokens: 1600,
        system: systemPrompt,
        messages: [{ role: 'user', content: userContent }],
      },
    };
  }
  return null;
}

export function extractLlmResponseText(provider: ChatCutLlmConfig['provider'], data: unknown): string {
  if (!data || typeof data !== 'object') return '';
  if (provider === 'ollama') {
    const d = data as { message?: { content?: string } };
    return d.message?.content ?? '';
  }
  if (provider === 'openai') {
    const d = data as { choices?: Array<{ message?: { content?: string } }> };
    return d.choices?.[0]?.message?.content ?? '';
  }
  if (provider === 'gemini') {
    const d = data as { candidates?: Array<{ content?: { parts?: Array<{ text?: string }> } }> };
    return d.candidates?.[0]?.content?.parts?.[0]?.text ?? '';
  }
  if (provider === 'claude') {
    const d = data as { content?: Array<{ type?: string; text?: string }> };
    if (!Array.isArray(d.content)) return '';
    return d.content
      .filter((block) => block && block.type === 'text' && typeof block.text === 'string')
      .map((block) => block.text!)
      .join('\n');
  }
  return '';
}

function cloneProject(p: Project): Project {
  return JSON.parse(JSON.stringify(p)) as Project;
}

const VALID_OPS = new Set<ChatCutDiffOp['op']>([
  'split',
  'delete',
  'trim',
  'add_caption',
  'apply_color',
  'apply_transform',
  'apply_audio',
  'set_speed',
  'add_effect',
  'add_marker',
  'set_aspect',
  'apply_template',
  'add_transition',
  'add_sticker',
  'add_music',
  'beat_cut',
  'apply_lut',
  'reframe_face',
  'text_behind_subject',
  'voiceover_tts',
  'remove_fillers',
  'apply_animation',
  'insert_sub_template',
  'add_text_template',
  'auto_beat_montage',
  'close_gaps',
  'add_hook_title',
  'batch_restyle_captions',
  'auto_duck_music',
  'apply_brand_kit',
]);

async function tryLlmPlan(
  project: Project,
  prompt: string,
  targetClips: Clip[],
  llm: ChatCutLlmConfig,
  fetchImpl: typeof fetch = fetch
): Promise<{ plan: ChatCutPlan | null; failureReason?: string }> {
  const summaryClips = targetClips.slice(0, 12).map((c) => ({
    id: c.id,
    kind: c.kind,
    name: c.name,
    startSec: Number((c.timelineStartUs / US_PER_SEC).toFixed(2)),
    durSec: Number((c.durationUs / US_PER_SEC).toFixed(2)),
  }));
  const systemPrompt =
    `You are T-ChatCut v7 AI video director. Reply ONLY with valid JSON: {"summary": string, "ops": [{"op": one of ${Array.from(VALID_OPS).join('|')}, "description": string, "targetClipId"?: string, "timeUs"?: number, "durationUs"?: number, "payload"?: object}]}. Units: microseconds (1s=1000000). Available LUTs: ${LUTS_CATALOG.map((l) => l.id).join(',')}. VFX: ${VFX_CATALOG.slice(0, 18).map((v) => v.id).join(',')}. Transitions: ${TRANSITIONS_CATALOG.slice(0, 16).map((t) => t.id).join(',')}. Templates: ${VIDEO_TEMPLATES_CATALOG.slice(0, 24).map((t) => t.id).join(',')}.`;
  const userContent = `Project aspectRatio=${project.settings.aspectRatio}, beats=${project.markers.filter((m) => m.kind === 'beat').length}, targetClips=${JSON.stringify(summaryClips)}\nUser request: ${prompt}`;

  const spec = buildLlmRequestSpec(llm, systemPrompt, userContent);
  if (!spec) return { plan: null, failureReason: 'thiếu API key' };

  try {
    let rawText = '';
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 45_000);
    try {
      const res = await fetchImpl(spec.url, {
        method: 'POST',
        headers: spec.headers,
        signal: controller.signal,
        body: JSON.stringify(spec.body),
      });
      if (!res.ok) return { plan: null, failureReason: `HTTP ${res.status}` };
      const data: unknown = await res.json();
      rawText = extractLlmResponseText(llm.provider, data);
    } finally {
      clearTimeout(timer);
    }

    const jsonSlice = extractJsonObject(rawText);
    if (!jsonSlice) return { plan: null, failureReason: 'phản hồi trống' };
    const parsed = JSON.parse(jsonSlice) as { summary?: string; ops?: ChatCutDiffOp[] };
    if (!Array.isArray(parsed.ops) || parsed.ops.length === 0) {
      return { plan: null, failureReason: 'không có thao tác hợp lệ' };
    }
    const validOps = parsed.ops.filter((o) => VALID_OPS.has(o.op) && typeof o.description === 'string');
    if (validOps.length === 0) return { plan: null, failureReason: 'không có thao tác hợp lệ' };

    return {
      plan: {
        id: `plan_llm_${Date.now()}`,
        prompt,
        summary: parsed.summary || `T-ChatCut (${llm.provider}) đã lập kế hoạch ${validOps.length} thao tác.`,
        ops: validOps,
        estimatedTimeSavedSec: validOps.length * 14,
      },
    };
  } catch (err) {
    const msg = err instanceof Error ? err.message : 'lỗi kết nối';
    return { plan: null, failureReason: msg.slice(0, 64) };
  }
}

export async function buildChatCutPlan(
  project: Project,
  prompt: string,
  tempDir: string,
  modelsDir: string,
  options?: BuildChatCutOptions
): Promise<ChatCutPlan> {
  const mainTrack = project.tracks.find((t) => t.isMain) ?? project.tracks[0];
  const allMainClips = Object.values(project.clips)
    .filter((c) => c.trackId === mainTrack?.id && !c.disabled)
    .sort((a, b) => a.timelineStartUs - b.timelineStartUs);

  const selectedClip = options?.selectedClipId ? project.clips[options.selectedClipId] : undefined;
  const targetClips = selectedClip ? [selectedClip] : allMainClips;
  const primaryClip = targetClips[0] ?? Object.values(project.clips)[0];
  const primaryAsset =
    (primaryClip?.assetId ? project.assets[primaryClip.assetId] : undefined) ?? Object.values(project.assets)[0];

  let llmFallbackNotice = '';
  if (options?.llmConfig) {
    const llmAttempt = await tryLlmPlan(project, prompt, targetClips, options.llmConfig, options.fetchImpl);
    if (llmAttempt.plan) return llmAttempt.plan;
    const reason = llmAttempt.failureReason ? `: ${llmAttempt.failureReason}` : '';
    llmFallbackNotice = ` (${options.llmConfig.provider.toUpperCase()} fallback${reason} → Offline Planner)`;
  }

  const q = prompt.toLowerCase();
  const ops: ChatCutDiffOp[] = [];

  // 1. Aspect Ratio / Vertical TikTok 9:16
  if (/9:16|tiktok|reels|shorts|dọc/.test(q)) {
    ops.push({
      op: 'set_aspect',
      description: 'Chuyển khung hình dự án sang 9:16 (1080×1920) cho TikTok/Reels/Shorts',
      payload: { aspectRatio: '9:16' },
    });
  } else if (/16:9|youtube|ngang/.test(q)) {
    ops.push({
      op: 'set_aspect',
      description: 'Chuyển khung hình dự án sang 16:9 (1920×1080)',
      payload: { aspectRatio: '16:9' },
    });
  } else if (/1:1|vuông/.test(q)) {
    ops.push({
      op: 'set_aspect',
      description: 'Chuyển khung hình dự án sang 1:1 (1080×1080)',
      payload: { aspectRatio: '1:1' },
    });
  }

  // 2. Remove Silence across target clips (not just first clip!)
  if (/lặng|silence|khoảng trống|ậm ừ|pause/.test(q)) {
    for (const tc of targetClips) {
      const asset = tc.assetId ? project.assets[tc.assetId] : undefined;
      if (!asset?.hasAudio) continue;
      const silences = await detectSilence(asset.sourcePath, -34, 0.4);
      for (const s of silences) {
        if (s.startUs >= tc.sourceStartUs && s.endUs <= tc.sourceStartUs + tc.sourceDurationUs) {
          const timelineAt = tc.timelineStartUs + (s.startUs - tc.sourceStartUs);
          ops.push({
            op: 'delete',
            description: `Cắt khoảng lặng ${(s.durationUs / US_PER_SEC).toFixed(2)}s tại ${(timelineAt / US_PER_SEC).toFixed(2)}s (${tc.name})`,
            targetClipId: tc.id,
            timeUs: timelineAt,
            durationUs: s.durationUs,
          });
        }
      }
    }
  }

  // 3. Auto Scene Split across target clips
  if (/cảnh|scene|tách cảnh/.test(q)) {
    for (const tc of targetClips) {
      const asset = tc.assetId ? project.assets[tc.assetId] : undefined;
      if (!asset || asset.kind !== 'video') continue;
      const scenes = asset.scenesUs ?? (await detectScenes(asset.sourcePath));
      for (const scUs of scenes) {
        if (scUs > tc.sourceStartUs + 200_000 && scUs < tc.sourceStartUs + tc.sourceDurationUs - 200_000) {
          ops.push({
            op: 'split',
            description: `Tách cảnh tự động tại ${(scUs / US_PER_SEC).toFixed(2)}s (${tc.name})`,
            targetClipId: tc.id,
            timeUs: tc.timelineStartUs + (scUs - tc.sourceStartUs),
          });
        }
      }
    }
  }

  // 4. Beat Markers
  if (/nhịp|beat|marker/.test(q) && primaryAsset?.hasAudio) {
    const beats = primaryAsset.beatsUs ?? (await detectBeats(primaryAsset.sourcePath, tempDir));
    beats.slice(0, 16).forEach((bUs, idx) => {
      ops.push({
        op: 'add_marker',
        description: `Gắn Beat Marker #${idx + 1} tại ${(bUs / US_PER_SEC).toFixed(2)}s`,
        timeUs: bUs,
        payload: { label: `Beat ${idx + 1}`, color: '#FFD60A', kind: 'beat' },
      });
    });
  }

  // 5. Auto Karaoke Captions
  if (/phụ đề|caption|subtitle|karaoke|chữ/.test(q) && primaryAsset) {
    const tx = primaryAsset.transcript
      ? { segments: primaryAsset.transcript }
      : await transcribeMedia(primaryAsset, tempDir, modelsDir, 'vi', options?.visionBinPath);
    for (const seg of tx.segments) {
      ops.push({
        op: 'add_caption',
        description: `Thêm phụ đề Karaoke: "${seg.text}" (${(seg.startUs / US_PER_SEC).toFixed(2)}s)`,
        timeUs: seg.startUs,
        durationUs: Math.max(400_000, seg.endUs - seg.startUs),
        payload: {
          text: seg.text,
          words: seg.words,
          karaokeEnabled: true,
          karaokeActiveColor: /xanh|cyan/.test(q) ? '#00F5D4' : '#FFD60A',
        },
      });
    }
  }

  // 6. Color Grading + Built-in 3D LUT matching
  const matchedLut = LUTS_CATALOG.find(
    (l) =>
      q.includes(l.id.toLowerCase()) ||
      q.includes(l.title.toLowerCase()) ||
      q.includes(l.id.replace('lut_', '').replace(/_/g, ' '))
  );
  if (matchedLut && targetClips.length > 0) {
    for (const tc of targetClips) {
      ops.push({
        op: 'apply_color',
        description: `Áp dụng 3D LUT "${matchedLut.title}" cho ${tc.name}`,
        targetClipId: tc.id,
        payload: {
          lutId: matchedLut.id,
          lutName: matchedLut.title,
          lutIntensity: matchedLut.defaultIntensity,
        },
      });
    }
  } else if (/màu|color|cinematic|ấm|warm|lạnh|vintage|noir|nét/.test(q) && targetClips.length > 0) {
    const isWarm = /ấm|warm|cinematic/.test(q);
    const isNoir = /noir|đen trắng|trắng đen/.test(q);
    for (const tc of targetClips) {
      ops.push({
        op: 'apply_color',
        description: isNoir
          ? `Áp dụng Obsidian Noir cho ${tc.name}`
          : isWarm
            ? `Áp dụng preset Cinematic Warm cho ${tc.name}`
            : `Tăng độ rực & nét cho ${tc.name}`,
        targetClipId: tc.id,
        payload: isNoir
          ? { contrast: 0.35, saturation: -0.9, vignette: 0.45 }
          : {
              contrast: 0.18,
              saturation: 0.14,
              temperature: isWarm ? 0.22 : -0.1,
              vignette: 0.28,
              sharpness: 0.2,
            },
      });
    }
  }

  // 7. Zoom / Transform
  if (/zoom|phóng/.test(q) && primaryClip) {
    const match = q.match(/([0-9]+\.[0-9]+|[12])/);
    const scale = match ? Math.min(3, Math.max(0.3, Number(match[1]))) : 1.15;
    ops.push({
      op: 'apply_transform',
      description: `Thêm hiệu ứng Zoom ${scale}x cho ${primaryClip.name}`,
      targetClipId: primaryClip.id,
      payload: { scaleX: scale, scaleY: scale },
    });
  }

  // 8. Speed / Reverse
  if (/tốc độ|speed|nhanh|chậm|slow|reverse|ngược/.test(q) && primaryClip) {
    const isReverse = /reverse|ngược/.test(q);
    const numMatch = q.match(/([0-9]+(?:\.[0-9]+)?)\s*x/);
    const rate = numMatch ? Math.min(8, Math.max(0.2, Number(numMatch[1]))) : /chậm|slow/.test(q) ? 0.5 : /nhanh|fast/.test(q) ? 1.8 : 1;
    ops.push({
      op: 'set_speed',
      description: `Đặt tốc độ ${rate}x${isReverse ? ' + Phát ngược' : ''} cho ${primaryClip.name}`,
      targetClipId: primaryClip.id,
      payload: { rate, reverse: isReverse },
    });
  }

  // 9. Audio Enhancement (Denoise / Podcast / Volume)
  if (/âm|audio|ồn|noise|podcast|giọng|lớn hơn|nhỏ/.test(q)) {
    const targets = targetClips.length > 0 ? targetClips : Object.values(project.clips).filter((c) => c.kind === 'audio' || c.kind === 'video');
    for (const tc of targets) {
      ops.push({
        op: 'apply_audio',
        description: `Tối ưu âm thanh (${/ồn|noise/.test(q) ? 'Khử ồn + ' : ''}${/podcast/.test(q) ? 'Podcast Studio EQ' : 'Cân bằng'}) cho ${tc.name}`,
        targetClipId: tc.id,
        payload: {
          denoise: /ồn|noise|khử/.test(q) ? true : tc.audio.denoise,
          voicePreset: /podcast|giọng/.test(q) ? 'podcast' : tc.audio.voicePreset,
          volume: /lớn/.test(q) ? 1.4 : /nhỏ/.test(q) ? 0.5 : tc.audio.volume,
        },
      });
    }
  }

  // 10. Shader VFX (matches all 36 VFX shaders by ID or name)
  const matchedVfx = VFX_CATALOG.find(
    (v) =>
      q.includes(v.id.replace(/_/g, ' ')) ||
      q.includes(v.id) ||
      q.includes(v.name.toLowerCase())
  );
  if (matchedVfx || /glitch|vhs|dreamy|film|hiệu ứng|effect|blur|neon|shake|retro/.test(q)) {
    const vfx =
      matchedVfx ??
      VFX_CATALOG.find((v) =>
        /glitch/.test(q)
          ? v.id === 'glitch'
          : /vhs/.test(q)
            ? v.id === 'vhs'
            : /film/.test(q)
              ? v.id === 'film_burn'
              : /neon/.test(q)
                ? v.id === 'neon_edge'
                : /blur|mờ/.test(q)
                  ? v.id === 'gaussian_blur'
                  : /shake|rung/.test(q)
                    ? v.id === 'camera_shake'
                    : v.id === 'dreamy'
      ) ??
      VFX_CATALOG[0]!;
    ops.push({
      op: 'add_effect',
      description: `Thêm lớp GPU Shader VFX (${vfx.name}) lên Track Effect`,
      timeUs: primaryClip?.timelineStartUs ?? 0,
      durationUs: Math.min(3 * US_PER_SEC, primaryClip?.durationUs ?? 3 * US_PER_SEC),
      payload: {
        shaderId: vfx.id,
        name: vfx.name,
        intensity: vfx.defaultIntensity,
        speed: vfx.defaultSpeed,
        scale: vfx.defaultScale,
      },
    });
  }

  // 11. Remove Filler Words
  if (/từ thừa|ậm ừ|filler/.test(q) && primaryAsset?.transcript) {
    const fillers = findFillerWordSpans(primaryAsset.transcript);
    for (const f of fillers) {
      if (primaryClip) {
        ops.push({
          op: 'remove_fillers',
          description: `Loại bỏ từ thừa "${f.word}" (${(f.startUs / US_PER_SEC).toFixed(2)}s)`,
          targetClipId: primaryClip.id,
          timeUs: f.startUs,
          durationUs: f.endUs - f.startUs,
          payload: { word: f.word },
        });
      }
    }
  }

  // 12. Text Behind Subject
  if (/sau người|sau chủ thể|behind subject|text behind/.test(q)) {
    ops.push({
      op: 'text_behind_subject',
      description: 'Đưa tiêu đề ra sau chủ thể (bật AI Person Matting + cờ Depth Sandwich)',
      targetClipId: primaryClip?.id,
    });
  }

  // 13. Auto Beat-Cut across Beat Markers
  if (/beat-cut|cắt theo nhịp|cut beat|khớp nhịp/.test(q) && primaryClip) {
    ops.push({
      op: 'beat_cut',
      description: `Tự động cắt ${primaryClip.name} theo toàn bộ Beat Markers hiện có`,
      targetClipId: primaryClip.id,
    });
  }

  // 14. Transition preset matching
  const matchedTrans = TRANSITIONS_CATALOG.find(
    (t) => q.includes(t.id.replace(/_/g, ' ')) || q.includes(t.name.toLowerCase())
  );
  if ((matchedTrans || /chuyển cảnh|transition/.test(q)) && allMainClips.length > 1) {
    const tr = matchedTrans ?? TRANSITIONS_CATALOG[7]!;
    allMainClips.slice(1).forEach((mc) => {
      ops.push({
        op: 'add_transition',
        description: `Gắn chuyển cảnh "${tr.name}" vào đầu ${mc.name}`,
        targetClipId: mc.id,
        payload: { id: tr.id, name: tr.name, type: tr.id, durationUs: tr.defaultDurationUs },
      });
    });
  }

  // 15. Apply Template or Script-to-Timeline
  const matchedTpl = VIDEO_TEMPLATES_CATALOG.find(
    (t) => q.includes(t.id) || q.includes(t.name.toLowerCase())
  );
  if (matchedTpl) {
    ops.push({
      op: 'apply_template',
      description: `Áp dụng bộ Template hoàn chỉnh "${matchedTpl.name}" (${matchedTpl.aspectRatio})`,
      payload: { templateId: matchedTpl.id },
    });
  } else if (/kịch bản|script:/.test(q)) {
    const bodyText = prompt.replace(/^.*?(kịch bản|script)[:：]?\s*/i, '').trim();
    const lines = bodyText
      .split(/[\n.;!?]+/)
      .map((s) => s.trim())
      .filter((s) => s.length > 2);
    const sentences = lines.length > 0 ? lines : ['Mở đầu thu hút ngay 3 giây đầu', 'Giới thiệu điểm nổi bật nhất', 'Kêu gọi hành động ngay hôm nay'];
    let curUs = 0;
    sentences.forEach((sentence, idx) => {
      const segDur = 2_400_000;
      const rawWords = sentence.split(/\s+/).filter(Boolean);
      const step = Math.floor(segDur / Math.max(1, rawWords.length));
      ops.push({
        op: 'add_caption',
        description: `Phân cảnh kịch bản #${idx + 1}: "${sentence}"`,
        timeUs: curUs,
        durationUs: segDur,
        payload: {
          text: sentence,
          karaokeEnabled: true,
          karaokeActiveColor: '#FFD60A',
          words: rawWords.map((w, wi) => ({
            text: w,
            startUs: wi * step,
            endUs: wi === rawWords.length - 1 ? segDur : (wi + 1) * step,
          })),
        },
      });
      curUs += segDur + 150_000;
    });
  }

  // 16. Add Sticker
  const matchedSticker = STICKERS_CATALOG.find((s) => q.includes(s.name.toLowerCase()) || q.includes('subscribe') || q.includes('lottie'));
  if (/sticker|nhãn|hiệu ứng hạt|tuyết|mưa/.test(q) || matchedSticker) {
    const stk =
      matchedSticker ??
      (/tuyết/.test(q)
        ? STICKERS_CATALOG.find((s) => s.id === 'ptc_snow')
        : /mưa/.test(q)
          ? STICKERS_CATALOG.find((s) => s.id === 'ptc_rain')
          : STICKERS_CATALOG[0])!;
    ops.push({
      op: 'add_sticker',
      description: `Chèn Sticker "${stk.name}" lên lớp Overlay`,
      timeUs: primaryClip?.timelineStartUs ?? 0,
      durationUs: stk.defaultDurationUs,
      payload: { presetId: stk.id },
    });
  }

  // 17. v7.0 Retention & Pacing Quick Commands (Vietnamese + English)
  if (/tối ưu giữ chân|retention|audit|chấm điểm|tối ưu pacing|tăng giữ chân/.test(q)) {
    const report = auditTimelineRetention(project);
    ops.push(...report.recommendedPlan.ops);
  }
  if (/xóa khoảng trống|ghép kín|close gap|dồn clip/.test(q)) {
    ops.push({
      op: 'close_gaps',
      description: 'Tự động ghép kín toàn bộ khoảng trống đen trên Main Track',
    });
  }
  if (/thêm hook|hook 3 giây|tiêu đề mở đầu|opening hook/.test(q)) {
    ops.push({
      op: 'add_hook_title',
      description: 'Chèn tiêu đề Hook 3 giây nổi bật ngay đầu video',
      timeUs: 150_000,
      durationUs: 2_600_000,
      payload: { text: project.name.toUpperCase() || 'BÍ KÍP KHÔNG THỂ BỎ LỠ', presetId: 'krk_hormozi' },
    });
  }
  if (/giảm nhạc nền|auto.?duck|nhạc nhỏ|cân bằng tiếng/.test(q)) {
    ops.push({
      op: 'auto_duck_music',
      description: 'Tự động giảm nhạc nền xuống 28% và bật Auto-Ducking (-14dB)',
      payload: { volume: 0.28, duckAmountDb: -14 },
    });
  }
  if (/brand kit|bộ nhận diện|đồng bộ thương hiệu/.test(q)) {
    const matchedKit = DEFAULT_BRAND_KITS.find((k) => q.includes(k.name.toLowerCase()) || q.includes(k.id)) ?? DEFAULT_BRAND_KITS[0]!;
    ops.push({
      op: 'apply_brand_kit',
      description: `Áp dụng Brand Kit "${matchedKit.name}" cho toàn bộ timeline`,
      payload: { brandKitId: matchedKit.id },
    });
  }
  if (/auto.?beat|montage|ghép theo nhịp|tự động ghép/.test(q)) {
    const style: AutoMontageStyle = /hypercut|nhanh/.test(q)
      ? 'hypercut'
      : /commercial|bán hàng|quảng cáo/.test(q)
        ? 'commercial'
        : /cinema|điện ảnh/.test(q)
          ? 'cinematic'
          : /vlog/.test(q)
            ? 'vlog'
            : /polaroid/.test(q)
              ? 'polaroid'
              : 'velocity';
    ops.push({
      op: 'auto_beat_montage',
      description: `Tự động dựng Auto-Beat Montage phong cách ${style}`,
      payload: { style },
    });
  }

  if (ops.length === 0) {
    ops.push({
      op: 'apply_color',
      description: 'Tối ưu ánh sáng nhẹ (+0.08 Contrast, +0.06 Vibrance) cho clip hiện tại',
      targetClipId: primaryClip?.id,
      payload: { contrast: 0.08, vibrance: 0.06 },
    });
  }

  return {
    id: `plan_${Date.now()}`,
    prompt,
    summary: `T-ChatCut v7 đã lập kế hoạch ${ops.length} thao tác chỉnh sửa trên ${targetClips.length} clip.${llmFallbackNotice}`,
    ops,
    estimatedTimeSavedSec: ops.length * 14,
  };
}

export function applyChatCutPlan(project: Project, plan: ChatCutPlan): Project {
  const next = cloneProject(project);

  // Process delete-silence & remove-filler regions via range subtraction on target clip
  const deleteOps = plan.ops
    .filter((o) => (o.op === 'delete' || o.op === 'remove_fillers') && o.targetClipId && o.timeUs !== undefined && o.durationUs)
    .sort((a, b) => (b.timeUs ?? 0) - (a.timeUs ?? 0));

  for (const d of deleteOps) {
    const clip = next.clips[d.targetClipId!];
    if (!clip) continue;
    const cutStart = d.timeUs!;
    const cutEnd = cutStart + d.durationUs!;
    if (cutStart <= clip.timelineStartUs || cutEnd >= clip.timelineStartUs + clip.durationUs) continue;

    const leftDur = cutStart - clip.timelineStartUs;
    const rightSourceOffset = cutEnd - clip.timelineStartUs;
    const rightDur = clip.durationUs - rightSourceOffset;
    if (rightDur <= 100_000) {
      clip.durationUs = leftDur;
      clip.sourceDurationUs = leftDur;
      continue;
    }

    const rightClip: Clip = {
      ...JSON.parse(JSON.stringify(clip)),
      id: `${clip.id}_r_${Math.random().toString(36).slice(2, 6)}`,
      timelineStartUs: cutStart,
      durationUs: rightDur,
      sourceStartUs: clip.sourceStartUs + rightSourceOffset,
      sourceDurationUs: rightDur,
    };
    clip.durationUs = leftDur;
    clip.sourceDurationUs = leftDur;
    next.clips[rightClip.id] = rightClip;
  }

  // Process splits
  const splitOps = plan.ops
    .filter((o) => o.op === 'split' && o.targetClipId && o.timeUs !== undefined)
    .sort((a, b) => (b.timeUs ?? 0) - (a.timeUs ?? 0));

  for (const sp of splitOps) {
    const clip = next.clips[sp.targetClipId!];
    if (!clip) continue;
    const splitAt = sp.timeUs!;
    if (splitAt <= clip.timelineStartUs + 100_000 || splitAt >= clip.timelineStartUs + clip.durationUs - 100_000) continue;

    const leftDur = splitAt - clip.timelineStartUs;
    const rightDur = clip.durationUs - leftDur;
    const rightClip: Clip = {
      ...JSON.parse(JSON.stringify(clip)),
      id: `${clip.id}_sp_${Math.random().toString(36).slice(2, 6)}`,
      timelineStartUs: splitAt,
      durationUs: rightDur,
      sourceStartUs: clip.sourceStartUs + leftDur,
      sourceDurationUs: rightDur,
    };
    clip.durationUs = leftDur;
    clip.sourceDurationUs = leftDur;
    next.clips[rightClip.id] = rightClip;
  }

  const textTrack = next.tracks.find((t) => t.type === 'text') ?? next.tracks[0];
  const effectTrack = next.tracks.find((t) => t.type === 'effect') ?? next.tracks[0];

  for (const op of plan.ops) {
    if (op.op === 'set_aspect' && op.payload?.aspectRatio) {
      const ratio = op.payload.aspectRatio as keyof typeof ASPECT_RATIO_DIMENSIONS;
      if (ASPECT_RATIO_DIMENSIONS[ratio]) {
        next.settings.aspectRatio = ratio;
        next.settings.width = ASPECT_RATIO_DIMENSIONS[ratio].width;
        next.settings.height = ASPECT_RATIO_DIMENSIONS[ratio].height;
      }
    } else if (op.op === 'add_marker' && op.timeUs !== undefined) {
      next.markers.push({
        id: `mk_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
        timeUs: op.timeUs,
        label: String(op.payload?.label ?? 'Marker'),
        color: String(op.payload?.color ?? '#FFD60A'),
        kind: (op.payload?.kind as 'beat' | 'user' | 'scene' | 'silence') ?? 'user',
      });
    } else if (op.op === 'add_caption' && op.timeUs !== undefined && op.durationUs && textTrack) {
      const id = `txt_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`;
      const textStr = String(op.payload?.text ?? 'Caption');
      const style = createDefaultTextStyle(textStr);
      style.karaokeEnabled = Boolean(op.payload?.karaokeEnabled ?? true);
      style.karaokeActiveColor = String(op.payload?.karaokeActiveColor ?? '#FFD60A');
      style.words = op.payload?.words as typeof style.words;
      next.clips[id] = {
        id,
        trackId: textTrack.id,
        assetId: null,
        kind: 'text',
        name: textStr.slice(0, 28),
        timelineStartUs: op.timeUs,
        durationUs: op.durationUs,
        sourceStartUs: 0,
        sourceDurationUs: op.durationUs,
        locked: false,
        disabled: false,
        transform: { ...createDefaultTransform(), y: 0.34 },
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
    } else if (op.op === 'add_effect' && effectTrack) {
      const id = `fx_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`;
      const shaderId = String(op.payload?.shaderId ?? 'dreamy');
      const name = String(op.payload?.name ?? shaderId);
      const intensity = Number(op.payload?.intensity ?? 0.72);
      const speed = Number(op.payload?.speed ?? 1);
      const scale = Number(op.payload?.scale ?? 1);
      const dur = op.durationUs ?? 3 * US_PER_SEC;
      next.clips[id] = {
        id,
        trackId: effectTrack.id,
        assetId: null,
        kind: 'effect',
        name: `FX ${name}`,
        timelineStartUs: op.timeUs ?? 0,
        durationUs: dur,
        sourceStartUs: 0,
        sourceDurationUs: dur,
        locked: false,
        disabled: false,
        transform: createDefaultTransform(),
        colorGrade: createDefaultColorGrade(),
        chromaKey: createDefaultChromaKey(),
        mask: createDefaultMask(),
        speed: createDefaultSpeed(),
        audio: createDefaultAudioState(),
        keyframes: {},
        effects: [{ id: `fxi_${Date.now()}`, name, shaderId, intensity, speed, scale, enabled: true }],
        aiMattingEnabled: false,
        autoReframeEnabled: false,
      };
    } else if (op.op === 'apply_color' && op.targetClipId && next.clips[op.targetClipId]) {
      Object.assign(next.clips[op.targetClipId].colorGrade, op.payload ?? {});
    } else if (op.op === 'apply_transform' && op.targetClipId && next.clips[op.targetClipId]) {
      Object.assign(next.clips[op.targetClipId].transform, op.payload ?? {});
    } else if (op.op === 'apply_audio' && op.targetClipId && next.clips[op.targetClipId]) {
      Object.assign(next.clips[op.targetClipId].audio, op.payload ?? {});
    } else if (op.op === 'set_speed' && op.targetClipId && next.clips[op.targetClipId]) {
      const c = next.clips[op.targetClipId];
      if (op.payload?.rate !== undefined) {
        c.speed.mode = 'uniform';
        c.speed.rate = Number(op.payload.rate);
      }
      if (op.payload?.reverse !== undefined) {
        c.speed.reverse = Boolean(op.payload.reverse);
      }
      c.durationUs = computeDurationFromSpeed(c.sourceDurationUs, c.speed);
    } else if (op.op === 'apply_lut' && op.targetClipId && next.clips[op.targetClipId]) {
      const c = next.clips[op.targetClipId];
      c.colorGrade.lutId = String(op.payload?.lutId ?? '');
      c.colorGrade.lutName = String(op.payload?.lutName ?? c.colorGrade.lutId);
      c.colorGrade.lutIntensity = Number(op.payload?.lutIntensity ?? 0.85);
    } else if (op.op === 'add_transition' && op.targetClipId && next.clips[op.targetClipId]) {
      const c = next.clips[op.targetClipId];
      const trType = String(op.payload?.type ?? op.payload?.transitionId ?? 'dissolve');
      const trPreset = TRANSITIONS_CATALOG.find((t) => t.id === trType);
      c.transitionIn = {
        id: String(op.payload?.id ?? trPreset?.id ?? `tr_${Date.now()}`),
        name: String(op.payload?.name ?? trPreset?.name ?? 'Cross Dissolve'),
        type: trType,
        durationUs: Number(op.payload?.durationUs ?? trPreset?.defaultDurationUs ?? 450_000),
      };
    } else if (op.op === 'add_sticker') {
      const overlayTrack = next.tracks.find((t) => t.type === 'overlay') ?? next.tracks[0];
      const preset = STICKERS_CATALOG.find((s) => s.id === op.payload?.presetId) ?? STICKERS_CATALOG[0]!;
      if (overlayTrack) {
        const sid = `stk_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`;
        const dur = op.durationUs ?? preset.defaultDurationUs;
        next.clips[sid] = {
          id: sid,
          trackId: overlayTrack.id,
          assetId: null,
          kind: 'sticker',
          name: preset.name,
          timelineStartUs: op.timeUs ?? 0,
          durationUs: dur,
          sourceStartUs: 0,
          sourceDurationUs: dur,
          locked: false,
          disabled: false,
          transform: createDefaultTransform(),
          colorGrade: createDefaultColorGrade(),
          chromaKey: createDefaultChromaKey(),
          mask: createDefaultMask(),
          speed: createDefaultSpeed(),
          audio: createDefaultAudioState(),
          keyframes: {},
          sticker: {
            presetId: preset.presetId,
            category: preset.category,
            name: preset.name,
            label: preset.label,
            primaryColor: preset.primaryColor,
            secondaryColor: preset.secondaryColor,
            particleType: preset.particleType,
            iconType: preset.iconType,
            lottieJson: preset.lottieJson,
            lottieDurationSec: preset.lottieDurationSec,
          },
          effects: [],
          aiMattingEnabled: false,
          autoReframeEnabled: false,
        };
      }
    } else if (op.op === 'text_behind_subject') {
      Object.values(next.clips).forEach((c) => {
        if (c.kind === 'text' && c.text) c.text.behindSubject = true;
        if ((c.kind === 'video' || c.kind === 'image') && (!op.targetClipId || c.id === op.targetClipId)) {
          c.aiMattingEnabled = true;
        }
      });
    } else if (op.op === 'beat_cut' && op.targetClipId && next.clips[op.targetClipId]) {
      const target = next.clips[op.targetClipId];
      const beats = next.markers
        .filter((m) => m.kind === 'beat' && m.timeUs > target.timelineStartUs + 150_000 && m.timeUs < target.timelineStartUs + target.durationUs - 150_000)
        .map((m) => m.timeUs)
        .sort((a, b) => a - b);
      let current = target;
      for (const bUs of beats) {
        const leftDur = bUs - current.timelineStartUs;
        const rightDur = current.durationUs - leftDur;
        if (leftDur < 120_000 || rightDur < 120_000) continue;
        const rightPiece: Clip = {
          ...JSON.parse(JSON.stringify(current)),
          id: `${current.id}_bc_${Math.random().toString(36).slice(2, 6)}`,
          timelineStartUs: bUs,
          durationUs: rightDur,
          sourceStartUs: current.sourceStartUs + leftDur,
          sourceDurationUs: rightDur,
        };
        current.durationUs = leftDur;
        current.sourceDurationUs = leftDur;
        next.clips[rightPiece.id] = rightPiece;
        current = rightPiece;
      }
    } else if (op.op === 'apply_animation' && op.targetClipId && next.clips[op.targetClipId]) {
      const c = next.clips[op.targetClipId];
      c.animation = { ...(c.animation ?? {}), ...(op.payload ?? {}) };
    } else if (op.op === 'insert_sub_template' && op.payload?.subTemplateId) {
      const subId = String(op.payload.subTemplateId);
      if (SUB_TEMPLATES_CATALOG.some((s) => s.id === subId)) {
        const inserted = insertSubTemplateAtPlayhead(next, subId, op.timeUs ?? 0, {
          titleOverride: op.payload.titleText ? String(op.payload.titleText) : undefined,
          subtitleOverride: op.payload.subtitleText ? String(op.payload.subtitleText) : undefined,
        });
        Object.assign(next, inserted.project);
      }
    } else if (op.op === 'add_text_template' && textTrack) {
      const tplId = String(op.payload?.templateId ?? TEXT_TEMPLATES_CATALOG[0]!.id);
      const ttpl = TEXT_TEMPLATES_CATALOG.find((t) => t.id === tplId) ?? TEXT_TEMPLATES_CATALOG[0]!;
      const id = `ttpl_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`;
      const dur = op.durationUs ?? 3_200_000;
      next.clips[id] = {
        id,
        trackId: textTrack.id,
        assetId: null,
        kind: 'text',
        name: ttpl.name,
        timelineStartUs: op.timeUs ?? 0,
        durationUs: dur,
        sourceStartUs: 0,
        sourceDurationUs: dur,
        locked: false,
        disabled: false,
        transform: { ...createDefaultTransform(), y: ttpl.defaultY },
        colorGrade: createDefaultColorGrade(),
        chromaKey: createDefaultChromaKey(),
        mask: createDefaultMask(),
        speed: createDefaultSpeed(),
        audio: createDefaultAudioState(),
        keyframes: {},
        text: buildComposedTextStyle(
          ttpl,
          op.payload?.titleText ? String(op.payload.titleText) : undefined,
          op.payload?.subtitleText ? String(op.payload.subtitleText) : undefined
        ),
        effects: [],
        aiMattingEnabled: false,
        autoReframeEnabled: false,
      };
    } else if (op.op === 'auto_beat_montage') {
      const visualAssets = Object.values(next.assets).filter((a) => a.kind === 'video' || a.kind === 'image');
      if (visualAssets.length > 0) {
        const style = (op.payload?.style as AutoMontageStyle) || 'velocity';
        return buildAutoBeatMontageProject(next, {
          assets: visualAssets,
          style,
          titleText: op.payload?.titleText ? String(op.payload.titleText) : undefined,
        });
      }
    } else if (op.op === 'close_gaps') {
      const targetTrackId =
        (op.payload?.trackId ? String(op.payload.trackId) : null) ??
        next.tracks.find((t) => t.isMain)?.id ??
        next.tracks.find((t) => t.type === 'video')?.id;
      if (targetTrackId) {
        const trackClips = Object.values(next.clips)
          .filter((c) => c.trackId === targetTrackId && !c.locked)
          .sort((a, b) => a.timelineStartUs - b.timelineStartUs);
        let cursor = 0;
        for (const c of trackClips) {
          c.timelineStartUs = cursor;
          cursor += c.durationUs;
        }
      }
    } else if (op.op === 'add_hook_title' && textTrack) {
      const presetId = String(op.payload?.presetId ?? 'krk_hormozi');
      const preset = TEXT_CATALOG.find((t) => t.id === presetId) ?? TEXT_CATALOG[0]!;
      const hookText = String(op.payload?.text ?? next.name.toUpperCase());
      const style = buildTextStyleFromPreset(preset, hookText);
      const startAt = op.timeUs ?? 150_000;
      const dur = op.durationUs ?? 2_600_000;
      const rawWords = hookText.trim().split(/\s+/).filter(Boolean);
      const step = Math.floor(dur / Math.max(1, rawWords.length));
      style.karaokeEnabled = true;
      style.words = rawWords.map((w, wi) => ({
        text: w,
        startUs: startAt + wi * step,
        endUs: startAt + Math.min(dur, (wi + 1) * step),
      }));
      const hid = `hook_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`;
      next.clips[hid] = {
        id: hid,
        trackId: textTrack.id,
        assetId: null,
        kind: 'text',
        name: `Hook: ${hookText.slice(0, 22)}`,
        timelineStartUs: startAt,
        durationUs: dur,
        sourceStartUs: 0,
        sourceDurationUs: dur,
        locked: false,
        disabled: false,
        transform: { ...createDefaultTransform(), y: -0.14 },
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
    } else if (op.op === 'batch_restyle_captions') {
      const preset = op.payload?.karaokePreset as NonNullable<Clip['text']>['karaokePreset'] | undefined;
      for (const c of Object.values(next.clips)) {
        if (c.kind === 'text' && c.id !== 'brand_kit_watermark' && c.text) {
          if (preset) c.text.karaokePreset = preset;
          if (op.payload?.karaokeEnabled !== undefined) c.text.karaokeEnabled = Boolean(op.payload.karaokeEnabled);
          if (op.payload?.color) c.text.color = String(op.payload.color);
          if (op.payload?.fontFamily) c.text.fontFamily = String(op.payload.fontFamily);
          c.text.strokeWidth = Math.max(3, c.text.strokeWidth || 3);
        }
      }
    } else if (op.op === 'auto_duck_music') {
      const vol = Number(op.payload?.volume ?? 0.28);
      const duckDb = Number(op.payload?.duckAmountDb ?? -14);
      for (const c of Object.values(next.clips)) {
        if (c.kind === 'audio') {
          const trackName = next.tracks.find((t) => t.id === c.trackId)?.name?.toLowerCase() ?? '';
          const isVoice =
            c.audio.voicePreset !== 'none' ||
            /voiceover|tts|mic|ghi âm|thoại|narration/.test(c.name.toLowerCase()) ||
            /voiceover|thoại|mic/.test(trackName);
          if (isVoice) continue;
          c.audio.volume = Math.min(c.audio.volume, vol);
          c.audio.autoDucking = true;
          c.audio.duckAmountDb = duckDb;
        }
      }
    } else if (op.op === 'apply_brand_kit' && op.payload?.brandKitId) {
      const kit = DEFAULT_BRAND_KITS.find((k) => k.id === op.payload?.brandKitId);
      if (kit) {
        const applied = applyBrandKitToProject(next, kit);
        Object.assign(next, applied.project);
      }
    } else if (op.op === 'apply_template' && op.payload?.templateId) {
      const tpl = VIDEO_TEMPLATES_CATALOG.find((t) => t.id === op.payload?.templateId);
      if (tpl) {
        const visualAssets = Object.values(next.assets).filter((a) => a.kind === 'video' || a.kind === 'image');
        const filled = tpl.slots.map((_, i) => (visualAssets.length > 0 ? visualAssets[i % visualAssets.length]! : null));
        return applyVideoTemplateToProject(next, tpl, filled, null);
      }
    } else if (op.op === 'add_music' && op.payload?.musicId) {
      void AUDIO_MUSIC_CATALOG;
    }
  }

  return next;
}
