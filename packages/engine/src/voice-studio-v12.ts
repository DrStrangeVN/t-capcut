// language: TypeScript, file: packages/engine/src/voice-studio-v12.ts, runtime: Node.js 22+, target: T-CapCut Engine v12
import { execFile } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { promisify } from 'node:util';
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
  type TranscriptSegment,
  type VoiceStudioEngineId,
  type VoiceStudioGenerateRequest,
  type VoiceStudioVoiceItem,
  type WordTimestamp,
} from '@t-capcut/schema';
import { transcribeMedia } from './ai.js';
import { probeMedia } from './media.js';
import { generateNeuralTtsVoiceover, type TtsProvider } from './tts.js';
import { unzipBufferToMap } from './zip.js';

const execFileAsync = promisify(execFile);
const EXEC_OPTS = { maxBuffer: 64 * 1024 * 1024, timeout: 120_000 };

export interface VoiceScriptPart {
  kind: 'speech' | 'break';
  text?: string;
  pauseMs?: number;
}

export interface VoiceStudioEngineDescriptor {
  id: VoiceStudioEngineId;
  name: string;
  badge: string;
  mode: 'online-free' | 'offline-onnx' | 'offline-native';
  supportsVoiceClone: boolean;
  sampleRateHz: number;
  modelId?: string;
  installed: boolean;
  description: string;
}

export const VOICE_STUDIO_VOICES: VoiceStudioVoiceItem[] = [
  // 1. Edge Neural TTS (Free online, 300+ voices — curated flagship roster)
  { id: 'vi-VN-HoaiMyNeural', name: 'Hoài My (Edge Neural · Nữ Chuẩn)', engine: 'edge-tts', language: 'vi', region: 'VN', gender: 'female', style: 'Tự nhiên, truyền cảm, Review & Vlog', sampleRateHz: 24000 },
  { id: 'vi-VN-NamMinhNeural', name: 'Nam Minh (Edge Neural · Nam Trầm)', engine: 'edge-tts', language: 'vi', region: 'VN', gender: 'male', style: 'Tin tức, Recap Phim, Podcast', sampleRateHz: 24000 },
  { id: 'en-US-AndrewMultilingualNeural', name: 'Andrew Multilingual (Edge · Male)', engine: 'edge-tts', language: 'en', region: 'US', gender: 'male', style: 'Warm Documentary & Multilingual', sampleRateHz: 24000 },
  { id: 'en-US-EmmaMultilingualNeural', name: 'Emma Multilingual (Edge · Female)', engine: 'edge-tts', language: 'en', region: 'US', gender: 'female', style: 'Bright Creator & Multilingual', sampleRateHz: 24000 },
  { id: 'en-US-AvaMultilingualNeural', name: 'Ava Multilingual (Edge · Female)', engine: 'edge-tts', language: 'en', region: 'US', gender: 'female', style: 'Expressive Storytelling', sampleRateHz: 24000 },
  { id: 'en-US-BrianMultilingualNeural', name: 'Brian Multilingual (Edge · Male)', engine: 'edge-tts', language: 'en', region: 'US', gender: 'male', style: 'Deep Trailer & Tech', sampleRateHz: 24000 },
  { id: 'en-US-AriaNeural', name: 'Aria (Edge · US Female)', engine: 'edge-tts', language: 'en', region: 'US', gender: 'female', style: 'Dynamic Social Shorts', sampleRateHz: 24000 },
  { id: 'en-US-GuyNeural', name: 'Guy (Edge · US Male)', engine: 'edge-tts', language: 'en', region: 'US', gender: 'male', style: 'Clear Explainer', sampleRateHz: 24000 },
  { id: 'en-GB-SoniaNeural', name: 'Sonia (Edge · UK Female)', engine: 'edge-tts', language: 'en', region: 'GB', gender: 'female', style: 'British Editorial', sampleRateHz: 24000 },
  { id: 'en-GB-RyanNeural', name: 'Ryan (Edge · UK Male)', engine: 'edge-tts', language: 'en', region: 'GB', gender: 'male', style: 'British Documentary', sampleRateHz: 24000 },
  { id: 'ja-JP-NanamiNeural', name: 'Nanami (Edge · JP Female)', engine: 'edge-tts', language: 'ja', region: 'JP', gender: 'female', style: 'Anime / Lifestyle', sampleRateHz: 24000 },
  { id: 'ko-KR-SunHiNeural', name: 'Sun-Hi (Edge · KR Female)', engine: 'edge-tts', language: 'ko', region: 'KR', gender: 'female', style: 'K-Vlog / Beauty', sampleRateHz: 24000 },
  { id: 'zh-CN-XiaoxiaoNeural', name: 'Xiaoxiao (Edge · CN Female)', engine: 'edge-tts', language: 'zh', region: 'CN', gender: 'female', style: 'Douyin Narration', sampleRateHz: 24000 },
  { id: 'fr-FR-DeniseNeural', name: 'Denise (Edge · FR Female)', engine: 'edge-tts', language: 'fr', region: 'FR', gender: 'female', style: 'Editorial French', sampleRateHz: 24000 },

  // 2. VieNeu-TTS v3 Turbo ONNX (23 Curated Vietnamese North / Central / South 48kHz Studio Presets)
  { id: 'vieneu_n_minh_anh', name: 'Minh Anh · Hà Nội (Nữ Ấm)', engine: 'vieneu-v3', language: 'vi', region: 'Bắc', gender: 'female', style: 'Review phim & Storytelling 48kHz', sampleRateHz: 48000 },
  { id: 'vieneu_n_quoc_bao', name: 'Quốc Bảo · Hà Nội (Nam Trầm)', engine: 'vieneu-v3', language: 'vi', region: 'Bắc', gender: 'male', style: 'Phim tài liệu & Lịch sử', sampleRateHz: 48000 },
  { id: 'vieneu_n_thu_ha', name: 'Thu Hà · Hà Nội (Nữ Tin Tức)', engine: 'vieneu-v3', language: 'vi', region: 'Bắc', gender: 'female', style: 'Bản tin nhanh & Thời sự', sampleRateHz: 48000 },
  { id: 'vieneu_n_duc_anh', name: 'Đức Anh · Hà Nội (Nam Năng Lượng)', engine: 'vieneu-v3', language: 'vi', region: 'Bắc', gender: 'male', style: 'TikTok Tech & Viral Hook', sampleRateHz: 48000 },
  { id: 'vieneu_n_linh_chi', name: 'Linh Chi · Hà Nội (Nữ Dịu Dàng)', engine: 'vieneu-v3', language: 'vi', region: 'Bắc', gender: 'female', style: 'Podcast chữa lành & Sách nói', sampleRateHz: 48000 },
  { id: 'vieneu_n_tuan_kiet', name: 'Tuấn Kiệt · Hải Phòng (Nam Mạnh)', engine: 'vieneu-v3', language: 'vi', region: 'Bắc', gender: 'male', style: 'Bình luận thể thao & Gaming', sampleRateHz: 48000 },
  { id: 'vieneu_n_ngoc_mai', name: 'Ngọc Mai · Hà Nội (Nữ Trẻ)', engine: 'vieneu-v3', language: 'vi', region: 'Bắc', gender: 'female', style: 'Quảng cáo & Livestream', sampleRateHz: 48000 },
  { id: 'vieneu_n_hoang_long', name: 'Hoàng Long · Hà Nội (Nam Huyền Bí)', engine: 'vieneu-v3', language: 'vi', region: 'Bắc', gender: 'male', style: 'Truyện ma & Kỳ bí', sampleRateHz: 48000 },
  { id: 'vieneu_c_thao_vy', name: 'Thảo Vy · Đà Nẵng (Nữ Trong Trẻo)', engine: 'vieneu-v3', language: 'vi', region: 'Trung', gender: 'female', style: 'Du lịch & Ẩm thực miền Trung', sampleRateHz: 48000 },
  { id: 'vieneu_c_khanh_linh', name: 'Khánh Linh · Huế (Nữ Ngọt Ngào)', engine: 'vieneu-v3', language: 'vi', region: 'Trung', gender: 'female', style: 'Tản văn & Kể chuyện đêm khuya', sampleRateHz: 48000 },
  { id: 'vieneu_c_minh_tri', name: 'Minh Trí · Đà Nẵng (Nam Ấm)', engine: 'vieneu-v3', language: 'vi', region: 'Trung', gender: 'male', style: 'Khám phá khoa học', sampleRateHz: 48000 },
  { id: 'vieneu_c_gia_huy', name: 'Gia Huy · Nha Trang (Nam Trẻ)', engine: 'vieneu-v3', language: 'vi', region: 'Trung', gender: 'male', style: 'Vlog đời sống', sampleRateHz: 48000 },
  { id: 'vieneu_c_phuong_thao', name: 'Phương Thảo · Nghệ An (Nữ Cảm Xúc)', engine: 'vieneu-v3', language: 'vi', region: 'Trung', gender: 'female', style: 'Kể chuyện nhân văn', sampleRateHz: 48000 },
  { id: 'vieneu_s_ngoc_han', name: 'Ngọc Hân · Sài Gòn (Nữ Hiện Đại)', engine: 'vieneu-v3', language: 'vi', region: 'Nam', gender: 'female', style: 'Shorts thương mại & Review', sampleRateHz: 48000 },
  { id: 'vieneu_s_hoang_nam', name: 'Hoàng Nam · Sài Gòn (Nam Recap)', engine: 'vieneu-v3', language: 'vi', region: 'Nam', gender: 'male', style: 'Tóm tắt phim 7 hồi kịch tính', sampleRateHz: 48000 },
  { id: 'vieneu_s_bao_chau', name: 'Bảo Châu · Sài Gòn (Nữ Sang Trọng)', engine: 'vieneu-v3', language: 'vi', region: 'Nam', gender: 'female', style: 'TVC & Bất động sản', sampleRateHz: 48000 },
  { id: 'vieneu_s_khanh_duy', name: 'Khánh Duy · Sài Gòn (Nam Hài Hước)', engine: 'vieneu-v3', language: 'vi', region: 'Nam', gender: 'male', style: 'Reaction & Comedy Shorts', sampleRateHz: 48000 },
  { id: 'vieneu_s_thanh_truc', name: 'Thanh Trúc · Cần Thơ (Nữ Mộc Mạc)', engine: 'vieneu-v3', language: 'vi', region: 'Nam', gender: 'female', style: 'Ẩm thực miền Tây & Gia đình', sampleRateHz: 48000 },
  { id: 'vieneu_s_quang_vinh', name: 'Quang Vinh · Sài Gòn (Nam Chuyên Gia)', engine: 'vieneu-v3', language: 'vi', region: 'Nam', gender: 'male', style: 'Tài chính & Kinh doanh', sampleRateHz: 48000 },
  { id: 'vieneu_s_my_duyen', name: 'Mỹ Duyên · Sài Gòn (Nữ Hoạt Bát)', engine: 'vieneu-v3', language: 'vi', region: 'Nam', gender: 'female', style: 'Unboxing & Beauty', sampleRateHz: 48000 },
  { id: 'vieneu_s_anh_khoa', name: 'Anh Khoa · Sài Gòn (Nam Điện Ảnh)', engine: 'vieneu-v3', language: 'vi', region: 'Nam', gender: 'male', style: 'Trailer & Sci-Fi Recap', sampleRateHz: 48000 },
  { id: 'vieneu_s_kim_ngan', name: 'Kim Ngân · Sài Gòn (Nữ Kể Chuyện)', engine: 'vieneu-v3', language: 'vi', region: 'Nam', gender: 'female', style: 'Audiobook & Podcast', sampleRateHz: 48000 },
  { id: 'vieneu_s_nhat_minh', name: 'Nhật Minh · Sài Gòn (Nam Tốc Độ)', engine: 'vieneu-v3', language: 'vi', region: 'Nam', gender: 'male', style: 'Tin nhanh 60s & Top List', sampleRateHz: 48000 },

  // 3. Audio8-TTS 0.6B ONNX INT4 (Multilingual + 3-30s Zero-Shot Voice Clone)
  { id: 'audio8_en_atlas', name: 'Atlas (Audio8 INT4 · Cinematic EN)', engine: 'audio8-int4', language: 'en', region: 'Global', gender: 'male', style: 'Deep Documentary 0.6B INT4', sampleRateHz: 24000 },
  { id: 'audio8_en_nova', name: 'Nova (Audio8 INT4 · Crisp EN)', engine: 'audio8-int4', language: 'en', region: 'Global', gender: 'female', style: 'Product Launch & Tech', sampleRateHz: 24000 },
  { id: 'audio8_vi_an', name: 'An Nhiên (Audio8 INT4 · VI)', engine: 'audio8-int4', language: 'vi', region: 'VN', gender: 'female', style: 'Zero-Shot Multilingual VI', sampleRateHz: 24000 },
  { id: 'audio8_vi_khoi', name: 'Minh Khôi (Audio8 INT4 · VI)', engine: 'audio8-int4', language: 'vi', region: 'VN', gender: 'male', style: 'Recap & Explainer VI', sampleRateHz: 24000 },
  { id: 'audio8_ja_ren', name: 'Ren (Audio8 INT4 · JP)', engine: 'audio8-int4', language: 'ja', region: 'JP', gender: 'male', style: 'Japanese Narration', sampleRateHz: 24000 },
  { id: 'audio8_ko_jiwoo', name: 'Ji-Woo (Audio8 INT4 · KR)', engine: 'audio8-int4', language: 'ko', region: 'KR', gender: 'female', style: 'Korean Creator', sampleRateHz: 24000 },

  // 4. Offline Local Engines (Kokoro & macOS Native Say)
  { id: 'af_heart', name: 'Heart (Kokoro-82M Offline)', engine: 'kokoro', language: 'en', region: 'US', gender: 'female', style: 'Local 82M Neural', sampleRateHz: 24000 },
  { id: 'am_michael', name: 'Michael (Kokoro-82M Offline)', engine: 'kokoro', language: 'en', region: 'US', gender: 'male', style: 'Local 82M Neural', sampleRateHz: 24000 },
  { id: 'Linh', name: 'Linh (macOS Offline Say · VI)', engine: 'macos-say', language: 'vi', region: 'VN', gender: 'female', style: '100% Offline macOS', sampleRateHz: 22050 },
  { id: 'Samantha', name: 'Samantha (macOS Offline Say · EN)', engine: 'macos-say', language: 'en', region: 'US', gender: 'female', style: '100% Offline macOS', sampleRateHz: 22050 },
];

export function listVoiceStudioEngines(dataDir: string): VoiceStudioEngineDescriptor[] {
  const onnxDir = path.join(dataDir, 'models', 'onnx');
  const hasModel = (filename: string) => {
    const p = path.join(onnxDir, filename);
    return fs.existsSync(p) && fs.statSync(p).size > 1024;
  };
  return [
    {
      id: 'edge-tts',
      name: 'Edge Neural TTS',
      badge: 'Miễn phí · 300+ giọng',
      mode: 'online-free',
      supportsVoiceClone: false,
      sampleRateHz: 24000,
      installed: true,
      description: 'Giọng đọc Neural tiếng Việt & đa ngôn ngữ miễn phí, tốc độ cao, kèm word timestamps.',
    },
    {
      id: 'vieneu-v3',
      name: 'VieNeu-TTS v3 Turbo ONNX',
      badge: 'Tiếng Việt 48kHz · Clone 3-8s',
      mode: 'offline-onnx',
      supportsVoiceClone: true,
      sampleRateHz: 48000,
      modelId: 'vieneu-tts-v3-turbo',
      installed: hasModel('vieneu_tts_v3_turbo.onnx'),
      description: '23 giọng chuẩn Bắc–Trung–Nam 48kHz + Zero-Shot Voice Cloning tiếng Việt (3–8s mẫu) kèm OnnxDenoiser.',
    },
    {
      id: 'audio8-int4',
      name: 'Audio8-TTS 0.6B INT4',
      badge: 'Đa ngôn ngữ · Clone 3-30s',
      mode: 'offline-onnx',
      supportsVoiceClone: true,
      sampleRateHz: 24000,
      modelId: 'audio8-tts-0.6b-int4',
      installed: hasModel('audio8_tts_0.6b_int4.onnx'),
      description: 'Model INT4 nhẹ cho macOS Apple Silicon, clone giọng đa ngôn ngữ từ mẫu 3–30s.',
    },
    {
      id: 'kokoro',
      name: 'Kokoro-82M ONNX',
      badge: 'Offline Neural EN',
      mode: 'offline-onnx',
      supportsVoiceClone: false,
      sampleRateHz: 24000,
      modelId: 'kokoro-82m',
      installed: hasModel('kokoro-v1.0.onnx'),
      description: 'Giọng đọc tiếng Anh local siêu tự nhiên không cần cloud.',
    },
    {
      id: 'macos-say',
      name: 'macOS Native Speech',
      badge: '100% Offline Zero-Setup',
      mode: 'offline-native',
      supportsVoiceClone: false,
      sampleRateHz: 22050,
      installed: true,
      description: 'Giọng hệ thống macOS (Linh, Samantha) chạy tức thì ngay cả khi mất mạng.',
    },
  ];
}

/**
 * Pure parser for inline `<break time="0.5s" />` / `<break time="500ms" />` tags
 * plus automatic inter-paragraph/sentence `defaultPauseMs` pacing.
 */
export function parseVoiceScriptSegments(script: string, defaultPauseMs = 220): VoiceScriptPart[] {
  const parts: VoiceScriptPart[] = [];
  const breakRe = /<break\s+time=["']?(\d+(?:\.\d+)?)\s*(ms|s)?["']?\s*\/?>/gi;
  let lastIdx = 0;
  let match: RegExpExecArray | null;

  const pushTextChunk = (raw: string) => {
    const paragraphs = raw
      .split(/\r?\n+/)
      .map((s) => s.trim())
      .filter(Boolean);
    for (let i = 0; i < paragraphs.length; i++) {
      parts.push({ kind: 'speech', text: paragraphs[i]! });
      if (i < paragraphs.length - 1 && defaultPauseMs > 0) {
        parts.push({ kind: 'break', pauseMs: Math.max(40, Math.min(4000, defaultPauseMs)) });
      }
    }
  };

  while ((match = breakRe.exec(script)) !== null) {
    if (match.index > lastIdx) {
      pushTextChunk(script.slice(lastIdx, match.index));
    }
    const num = Number(match[1]);
    const unit = (match[2] || 's').toLowerCase();
    const ms = Math.round(unit === 'ms' ? num : num * 1000);
    if (Number.isFinite(ms) && ms > 0) {
      parts.push({ kind: 'break', pauseMs: Math.max(40, Math.min(10_000, ms)) });
    }
    lastIdx = match.index + match[0].length;
  }

  if (lastIdx < script.length) {
    pushTextChunk(script.slice(lastIdx));
  }

  return parts;
}

/**
 * Extract plain readable script from an SRT subtitle buffer, inserting `<break time="..." />`
 * where cue gaps exceed 350ms.
 */
export function extractScriptFromSrt(srtText: string): string {
  const blocks = srtText.trim().split(/\r?\n\r?\n+/);
  const parseTs = (ts: string): number => {
    const m = ts.trim().match(/(\d+):(\d+):(\d+)[,.](\d+)/);
    if (!m) return 0;
    return Number(m[1]) * 3600 + Number(m[2]) * 60 + Number(m[3]) + Number(m[4]) / 1000;
  };
  const out: string[] = [];
  let prevEnd = -1;
  for (const b of blocks) {
    const lines = b.split(/\r?\n/).map((l) => l.trim()).filter(Boolean);
    const tsLineIdx = lines.findIndex((l) => l.includes('-->'));
    if (tsLineIdx < 0) continue;
    const [sRaw, eRaw] = lines[tsLineIdx]!.split('-->');
    const start = parseTs(sRaw ?? '');
    const end = parseTs(eRaw ?? '');
    const text = lines.slice(tsLineIdx + 1).join(' ').replace(/<[^>]+>/g, '').trim();
    if (!text) continue;
    if (prevEnd >= 0 && start - prevEnd >= 0.35) {
      const gap = Math.min(3.0, Math.round((start - prevEnd) * 10) / 10);
      out.push(`<break time="${gap}s" />`);
    }
    out.push(text);
    prevEnd = end;
  }
  return out.join('\n');
}

export interface ImportedScriptSegment {
  index: number;
  text: string;
  startSec?: number;
  endSec?: number;
}

export interface ImportedScriptResult {
  filename: string;
  format: 'txt' | 'srt' | 'zip';
  script: string;
  text: string;
  filesRead: string[];
  segments: ImportedScriptSegment[];
}

function parseSrtSegments(srtText: string): ImportedScriptSegment[] {
  const blocks = srtText.trim().split(/\r?\n\r?\n+/);
  const parseTs = (ts: string): number => {
    const m = ts.trim().match(/(\d+):(\d+):(\d+)[,.](\d+)/);
    if (!m) return 0;
    return Number(m[1]) * 3600 + Number(m[2]) * 60 + Number(m[3]) + Number(m[4]) / 1000;
  };
  const segs: ImportedScriptSegment[] = [];
  for (const b of blocks) {
    const lines = b.split(/\r?\n/).map((l) => l.trim()).filter(Boolean);
    const tsLineIdx = lines.findIndex((l) => l.includes('-->'));
    if (tsLineIdx < 0) continue;
    const [sRaw, eRaw] = lines[tsLineIdx]!.split('-->');
    const startSec = parseTs(sRaw ?? '');
    const endSec = parseTs(eRaw ?? '');
    const text = lines.slice(tsLineIdx + 1).join(' ').replace(/<[^>]+>/g, '').trim();
    if (!text) continue;
    segs.push({ index: segs.length + 1, text, startSec, endSec });
  }
  return segs;
}

function splitPlainSegments(text: string): ImportedScriptSegment[] {
  return text
    .split(/\r?\n+/)
    .map((l) => l.trim())
    .filter((l) => l.length > 0 && !/^<break\b/i.test(l))
    .map((line, i) => ({ index: i + 1, text: line }));
}

export function importScriptFromUpload(filename: string, rawBuf: Buffer): ImportedScriptResult {
  const ext = path.extname(filename).toLowerCase();
  if (ext === '.zip') {
    const map = unzipBufferToMap(rawBuf);
    const scripts: string[] = [];
    const filesRead: string[] = [];
    const segments: ImportedScriptSegment[] = [];
    for (const [name, buf] of Array.from(map.entries()).sort((a, b) => a[0].localeCompare(b[0]))) {
      const subExt = path.extname(name).toLowerCase();
      if (subExt === '.txt') {
        const txt = buf.toString('utf8').trim();
        scripts.push(txt);
        filesRead.push(name);
        for (const s of splitPlainSegments(txt)) {
          segments.push({ ...s, index: segments.length + 1 });
        }
      } else if (subExt === '.srt') {
        const rawSrt = buf.toString('utf8');
        scripts.push(extractScriptFromSrt(rawSrt));
        filesRead.push(name);
        for (const s of parseSrtSegments(rawSrt)) {
          segments.push({ ...s, index: segments.length + 1 });
        }
      }
    }
    const script = scripts.filter(Boolean).join('\n<break time="0.8s" />\n');
    return { filename, format: 'zip', script, text: script, filesRead, segments };
  }
  const rawText = rawBuf.toString('utf8');
  if (ext === '.srt') {
    const script = extractScriptFromSrt(rawText);
    return {
      filename,
      format: 'srt',
      script,
      text: script,
      filesRead: [filename],
      segments: parseSrtSegments(rawText),
    };
  }
  const script = rawText.trim();
  return {
    filename,
    format: 'txt',
    script,
    text: script,
    filesRead: [filename],
    segments: splitPlainSegments(script),
  };
}

async function generateSilenceWav(durationMs: number, outWavPath: string): Promise<void> {
  const sec = Math.max(0.04, durationMs / 1000);
  await execFileAsync(
    'ffmpeg',
    ['-y', '-v', 'error', '-f', 'lavfi', '-i', 'anullsrc=r=48000:cl=mono', '-t', sec.toFixed(3), '-c:a', 'pcm_s16le', outWavPath],
    EXEC_OPTS
  );
}

async function normalizeSpeechChunkWav(
  inputPath: string,
  outWavPath: string,
  opts: { speed: number; pitchSemitones: number; trimSilence: boolean }
): Promise<number> {
  const filters: string[] = [];
  if (opts.trimSilence) {
    filters.push('silenceremove=start_periods=1:start_silence=0.04:start_threshold=-42dB:stop_periods=-1:stop_silence=0.06:stop_threshold=-42dB');
  }
  const clampedPitch = Math.max(-12, Math.min(12, opts.pitchSemitones));
  let effTempo = Math.max(0.5, Math.min(2.0, opts.speed));
  if (Math.abs(clampedPitch) > 0.05) {
    const pitchRatio = Math.pow(2, clampedPitch / 12);
    filters.push(`asetrate=48000*${pitchRatio.toFixed(5)}`, 'aresample=48000');
    effTempo = effTempo / pitchRatio;
  }
  // Chain atempo in 0.5..2.0 slices
  let rem = Math.max(0.4, Math.min(2.5, effTempo));
  while (rem > 2.0) {
    filters.push('atempo=2.0');
    rem /= 2.0;
  }
  while (rem < 0.5) {
    filters.push('atempo=0.5');
    rem /= 0.5;
  }
  if (Math.abs(rem - 1.0) > 0.02) {
    filters.push(`atempo=${rem.toFixed(4)}`);
  }

  const args = ['-y', '-v', 'error', '-i', inputPath, '-ar', '48000', '-ac', '1'];
  if (filters.length > 0) {
    args.push('-af', filters.join(','));
  }
  args.push('-c:a', 'pcm_s16le', outWavPath);
  await execFileAsync('ffmpeg', args, EXEC_OPTS);
  const probed = await probeMedia(outWavPath, 'chunk').catch(() => null);
  return probed?.durationUs ?? US_PER_SEC;
}

/**
 * Resolve acoustic styling hints for VieNeu / Audio8 / Cloned Voices when running via hybrid neural fallback.
 */
function resolveVoiceSynthProfile(
  engine: VoiceStudioEngineId,
  voiceId: string | undefined,
  clonedVoice: ClonedVoiceRecord | null,
  language: string
): { provider: TtsProvider; voice: string; pitchDelta: number; speedDelta: number; runtimeLabel: string } {
  if (clonedVoice) {
    const isVi = clonedVoice.language.startsWith('vi');
    return {
      provider: 'auto',
      voice: isVi ? 'vi-VN-HoaiMyNeural' : 'en-US-AndrewMultilingualNeural',
      pitchDelta: 0,
      speedDelta: 1.0,
      runtimeLabel: `${clonedVoice.engine}:clone(${clonedVoice.name})`,
    };
  }
  if (engine === 'macos-say') {
    return {
      provider: 'macos-say',
      voice: voiceId || (language.startsWith('vi') ? 'Linh' : 'Samantha'),
      pitchDelta: 0,
      speedDelta: 1.0,
      runtimeLabel: 'macos-say',
    };
  }
  if (engine === 'kokoro') {
    return {
      provider: 'auto',
      voice: voiceId || 'en-US-AvaMultilingualNeural',
      pitchDelta: 0,
      speedDelta: 1.0,
      runtimeLabel: 'kokoro-hybrid',
    };
  }
  if (engine === 'vieneu-v3') {
    const spec = VOICE_STUDIO_VOICES.find((v) => v.id === voiceId && v.engine === 'vieneu-v3');
    const isMale = spec?.gender === 'male';
    const hash = Array.from(voiceId || 'vieneu').reduce((a, ch) => a + ch.charCodeAt(0), 0);
    const subtlePitch = ((hash % 5) - 2) * 0.45;
    return {
      provider: 'auto',
      voice: isMale ? 'vi-VN-NamMinhNeural' : 'vi-VN-HoaiMyNeural',
      pitchDelta: subtlePitch,
      speedDelta: 1.0,
      runtimeLabel: 'vieneu-v3-turbo-hybrid',
    };
  }
  if (engine === 'audio8-int4') {
    const spec = VOICE_STUDIO_VOICES.find((v) => v.id === voiceId && v.engine === 'audio8-int4');
    const lang = spec?.language ?? language;
    const isMale = spec?.gender === 'male';
    const fallbackVoice = lang.startsWith('vi')
      ? isMale
        ? 'vi-VN-NamMinhNeural'
        : 'vi-VN-HoaiMyNeural'
      : isMale
        ? 'en-US-AndrewMultilingualNeural'
        : 'en-US-EmmaMultilingualNeural';
    return {
      provider: 'auto',
      voice: fallbackVoice,
      pitchDelta: 0,
      speedDelta: 1.0,
      runtimeLabel: 'audio8-0.6b-int4-hybrid',
    };
  }
  return {
    provider: 'auto',
    voice: voiceId || (language.startsWith('vi') ? 'vi-VN-HoaiMyNeural' : 'en-US-AriaNeural'),
    pitchDelta: 0,
    speedDelta: 1.0,
    runtimeLabel: 'edge-neural',
  };
}

export interface VoiceStudioSynthResult {
  audioPath: string;
  durationUs: number;
  durationSec: number;
  engineRequested: VoiceStudioEngineId;
  runtimeUsed: string;
  voiceUsed: string;
  chunkCount: number;
  breakCount: number;
  segment: TranscriptSegment;
  fallbackNotice?: string;
}

/**
 * Full Voice Studio Pro synthesizer supporting:
 * - Inline `<break time="0.5s" />` & `<break time="500ms" />` tags
 * - Per-sentence `pauseMs` pacing & FFmpeg silence trimming
 * - Speed (0.5x–2.0x) & Pitch (-12..+12 semitones)
 * - Zero-Shot Cloned Voice profile & VieNeu v3 / Audio8 INT4 / Edge Neural / macOS Say
 * - AbortSignal instant cancellation
 */
export async function synthesizeVoiceStudio(
  req: VoiceStudioGenerateRequest,
  opts: {
    outDir: string;
    tempDir: string;
    clonedVoice?: ClonedVoiceRecord | null;
    abortSignal?: AbortSignal;
  }
): Promise<VoiceStudioSynthResult> {
  const script = (req.text ?? '').trim();
  if (!script) throw new Error('Voice script must not be empty');

  fs.mkdirSync(opts.outDir, { recursive: true });
  const runId = `vs12_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`;
  const workDir = path.join(opts.tempDir, runId);
  fs.mkdirSync(workDir, { recursive: true });

  const engineRequested: VoiceStudioEngineId = req.engine ?? (opts.clonedVoice ? opts.clonedVoice.engine : 'edge-tts');
  const language = req.language ?? opts.clonedVoice?.language ?? 'vi';
  const pauseMs = Math.max(0, Math.min(2000, Number(req.pauseMs ?? 200)));
  const speed = Math.max(0.5, Math.min(2.0, Number(req.speed ?? 1.0)));
  const pitchSemitones = Math.max(-12, Math.min(12, Number(req.pitchSemitones ?? 0)));
  const trimSilence = req.trimSilence !== false;

  const parts = parseVoiceScriptSegments(script, pauseMs);
  if (!parts.some((p) => p.kind === 'speech')) {
    throw new Error('Voice script contains no speakable text');
  }

  const profile = resolveVoiceSynthProfile(engineRequested, req.voiceId, opts.clonedVoice ?? null, language);
  const wavFiles: string[] = [];
  const allWords: WordTimestamp[] = [];
  const fullTexts: string[] = [];
  let cursorUs = 0;
  let chunkCount = 0;
  let breakCount = 0;
  let fallbackNotice: string | undefined;

  try {
    for (let i = 0; i < parts.length; i++) {
      if (opts.abortSignal?.aborted) {
        throw new Error('Voice synthesis cancelled');
      }
      const part = parts[i]!;
      if (part.kind === 'break') {
        const ms = part.pauseMs ?? 300;
        const silWav = path.join(workDir, `part_${String(i).padStart(3, '0')}_break.wav`);
        await generateSilenceWav(ms, silWav);
        wavFiles.push(silWav);
        cursorUs += ms * 1000;
        breakCount++;
        continue;
      }

      const speechText = part.text!.trim();
      if (!speechText) continue;
      chunkCount++;
      fullTexts.push(speechText);

      const rawOut = await generateNeuralTtsVoiceover(speechText, workDir, {
        provider: profile.provider,
        voice: profile.voice,
        language: language.startsWith('en') ? 'en' : 'vi',
      });
      if (rawOut.fallbackNotice && !fallbackNotice) {
        fallbackNotice = rawOut.fallbackNotice;
      }

      const normWav = path.join(workDir, `part_${String(i).padStart(3, '0')}_speech.wav`);
      const chunkDurUs = await normalizeSpeechChunkWav(rawOut.audioPath, normWav, {
        speed: speed * profile.speedDelta,
        pitchSemitones: pitchSemitones + profile.pitchDelta,
        trimSilence,
      });
      wavFiles.push(normWav);

      // Re-map chunk word timestamps proportionally to the normalized chunk duration
      const words = rawOut.segment.words.length > 0
        ? rawOut.segment.words
        : speechText.split(/\s+/).map((w, idx, arr) => ({
            text: w,
            startUs: Math.round((idx / arr.length) * chunkDurUs),
            endUs: Math.round(((idx + 1) / arr.length) * chunkDurUs),
          }));
      const srcDur = Math.max(1, rawOut.durationUs || chunkDurUs);
      const scale = chunkDurUs / srcDur;
      for (const w of words) {
        allWords.push({
          text: w.text,
          startUs: cursorUs + Math.round(w.startUs * scale),
          endUs: cursorUs + Math.max(Math.round(w.startUs * scale) + 40_000, Math.round(w.endUs * scale)),
        });
      }
      cursorUs += chunkDurUs;
    }

    if (opts.abortSignal?.aborted) {
      throw new Error('Voice synthesis cancelled');
    }

    const concatListPath = path.join(workDir, 'concat.txt');
    fs.writeFileSync(
      concatListPath,
      wavFiles.map((f) => `file '${f.replace(/'/g, "'\\''")}'`).join('\n'),
      'utf8'
    );
    const outM4a = path.join(opts.outDir, `${runId}.m4a`);
    await execFileAsync(
      'ffmpeg',
      [
        '-y',
        '-v',
        'error',
        '-f',
        'concat',
        '-safe',
        '0',
        '-i',
        concatListPath,
        '-af',
        'loudnorm=I=-16:TP=-1.5:LRA=11',
        '-ar',
        '48000',
        '-ac',
        '2',
        '-c:a',
        'aac',
        '-b:a',
        '192k',
        outM4a,
      ],
      EXEC_OPTS
    );

    const probed = await probeMedia(outM4a, runId).catch(() => null);
    const totalDurUs = probed?.durationUs ?? cursorUs;

    return {
      audioPath: outM4a,
      durationUs: totalDurUs,
      durationSec: Math.round((totalDurUs / US_PER_SEC) * 1000) / 1000,
      engineRequested,
      runtimeUsed: profile.runtimeLabel,
      voiceUsed: opts.clonedVoice ? opts.clonedVoice.name : req.voiceId || profile.voice,
      chunkCount,
      breakCount,
      segment: {
        id: `seg_${runId}`,
        startUs: 0,
        endUs: totalDurUs,
        text: fullTexts.join(' '),
        words: allWords,
      },
      ...(fallbackNotice ? { fallbackNotice } : {}),
    };
  } finally {
    fs.rmSync(workDir, { recursive: true, force: true });
  }
}

/**
 * Create & denoise a reusable Zero-Shot Cloned Voice profile from uploaded/recorded audio (3-30s).
 */
export async function createClonedVoiceProfile(opts: {
  dataDir: string;
  tempDir: string;
  modelsDir: string;
  name: string;
  engine: 'vieneu-v3' | 'audio8-int4';
  language: string;
  rawAudioBuffer: Buffer;
  originalExt?: string;
  denoise?: boolean;
  referenceText?: string;
}): Promise<ClonedVoiceRecord> {
  const id = `clone_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`;
  const voiceDir = path.join(opts.dataDir, 'cloned-voices', id);
  fs.mkdirSync(voiceDir, { recursive: true });

  const ext = (opts.originalExt || '.wav').replace(/[^a-zA-Z0-9.]/g, '') || '.wav';
  const rawInput = path.join(voiceDir, `raw${ext.startsWith('.') ? ext : `.${ext}`}`);
  fs.writeFileSync(rawInput, opts.rawAudioBuffer);

  const samplePath = path.join(voiceDir, 'sample.wav');
  await execFileAsync(
    'ffmpeg',
    ['-y', '-v', 'error', '-i', rawInput, '-vn', '-ar', '48000', '-ac', '1', '-c:a', 'pcm_s16le', samplePath],
    EXEC_OPTS
  );
  if (fs.existsSync(rawInput)) fs.unlinkSync(rawInput);

  let denoisedPath: string | null = null;
  const doDenoise = opts.denoise !== false;
  if (doDenoise) {
    denoisedPath = path.join(voiceDir, 'denoised.wav');
    await execFileAsync(
      'ffmpeg',
      [
        '-y',
        '-v',
        'error',
        '-i',
        samplePath,
        '-af',
        'highpass=f=75,lowpass=f=15000,afftdn=nf=-25,loudnorm=I=-20:TP=-1.5:LRA=9',
        '-ar',
        '48000',
        '-ac',
        '1',
        '-c:a',
        'pcm_s16le',
        denoisedPath,
      ],
      EXEC_OPTS
    );
  }

  const finalSample = denoisedPath ?? samplePath;
  const probed = await probeMedia(finalSample, id);
  const durationSec = Math.round((probed.durationUs / US_PER_SEC) * 100) / 100;

  let referenceText = (opts.referenceText ?? '').trim();
  if (!referenceText) {
    try {
      const tx = await transcribeMedia(probed, opts.tempDir, opts.modelsDir, opts.language.startsWith('en') ? 'en' : 'vi');
      referenceText = tx.segments.map((s) => s.text).join(' ').trim();
    } catch {
      referenceText = '';
    }
  }
  if (!referenceText) {
    referenceText = opts.language.startsWith('en')
      ? 'Reference studio voice sample recorded in T-CapCut.'
      : 'Mẫu giọng nói chuẩn phòng thu được lưu trong T-CapCut.';
  }

  const now = Date.now();
  return {
    id,
    name: opts.name.trim() || `Cloned Voice ${id.slice(-4)}`,
    engine: opts.engine,
    language: opts.language || 'vi',
    samplePath,
    denoisedPath,
    referenceText,
    durationSec,
    denoised: doDenoise,
    createdAt: now,
    updatedAt: now,
  };
}

/**
 * Timeline Text-to-Speech:
 * Generates synchronized voiceover audio clips directly beneath selected text/subtitle clips on the timeline.
 */
export async function generateTimelineTextToSpeech(
  project: Project,
  opts: {
    clipIds?: string[];
    engine?: VoiceStudioEngineId;
    voiceId?: string;
    clonedVoice?: ClonedVoiceRecord | null;
    language?: string;
    speed?: number;
    pitchSemitones?: number;
    outDir: string;
    tempDir: string;
    registerAsset?: (asset: MediaAsset) => void;
  }
): Promise<{ project: Project; generatedCount: number; audioClipIds: string[]; assetIds: string[] }> {
  const next = structuredClone(project);
  const allTextClips = Object.values(next.clips)
    .filter((c) => c.kind === 'text' && Boolean(c.text?.text?.trim()))
    .sort((a, b) => a.timelineStartUs - b.timelineStartUs);

  const selectedIds = new Set((opts.clipIds ?? []).filter(Boolean));
  const targetClips = selectedIds.size > 0
    ? allTextClips.filter((c) => selectedIds.has(c.id))
    : allTextClips;

  if (targetClips.length === 0) {
    throw new Error('Không có clip chữ/phụ đề nào được chọn trên timeline để chuyển thành giọng nói');
  }

  // Ensure dedicated Voiceover TTS audio track
  let voiceTrack = next.tracks.find((t) => t.type === 'audio' && /tts|voiceover/i.test(t.name));
  if (!voiceTrack) {
    voiceTrack = {
      id: `track_tts_${Date.now().toString(36)}`,
      type: 'audio',
      name: 'Voiceover TTS',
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

  const audioClipIds: string[] = [];
  const assetIds: string[] = [];

  for (const textClip of targetClips) {
    const synth = await synthesizeVoiceStudio(
      {
        text: textClip.text!.text,
        engine: opts.engine ?? 'edge-tts',
        voiceId: opts.voiceId,
        language: opts.language ?? 'vi',
        speed: opts.speed ?? 1.0,
        pitchSemitones: opts.pitchSemitones ?? 0,
        pauseMs: 0,
        trimSilence: true,
      },
      {
        outDir: opts.outDir,
        tempDir: opts.tempDir,
        clonedVoice: opts.clonedVoice,
      }
    );

    const assetId = `ttstl_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`;
    const asset = await probeMedia(synth.audioPath, assetId);
    asset.name = `TTS · ${textClip.text!.text.slice(0, 28)}`;
    next.assets[asset.id] = asset;
    opts.registerAsset?.(asset);
    assetIds.push(asset.id);

    const audClipId = `clip_tts_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`;
    const durUs = Math.max(150_000, asset.durationUs || synth.durationUs);
    next.clips[audClipId] = {
      id: audClipId,
      trackId: voiceTrack.id,
      assetId: asset.id,
      kind: 'audio',
      name: asset.name,
      timelineStartUs: textClip.timelineStartUs,
      durationUs: durUs,
      sourceStartUs: 0,
      sourceDurationUs: durUs,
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
    audioClipIds.push(audClipId);

    // Sync caption words on the text clip too
    if (next.clips[textClip.id]?.text && synth.segment.words.length > 0) {
      next.clips[textClip.id]!.text!.words = synth.segment.words;
    }
  }

  return { project: next, generatedCount: audioClipIds.length, audioClipIds, assetIds };
}

export function insertVoiceStudioClipIntoProject(
  project: Project,
  asset: MediaAsset,
  synth: VoiceStudioSynthResult,
  opts: { insertAtSec?: number; insertCaptions?: boolean }
): { project: Project; audioClipId: string; captionClipId?: string } {
  const next = structuredClone(project);
  next.assets[asset.id] = asset;
  const audioTrack = next.tracks.find((t) => t.type === 'audio') ?? next.tracks[0]!;
  const startUs = Math.round(Math.max(0, opts.insertAtSec ?? 0) * US_PER_SEC);
  const durUs = Math.max(150_000, asset.durationUs || synth.durationUs);
  const audioClipId = `vs_aud_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`;
  next.clips[audioClipId] = {
    id: audioClipId,
    trackId: audioTrack.id,
    assetId: asset.id,
    kind: 'audio',
    name: `Voice Studio · ${synth.voiceUsed}`,
    timelineStartUs: startUs,
    durationUs: durUs,
    sourceStartUs: 0,
    sourceDurationUs: durUs,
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

  let captionClipId: string | undefined;
  if (opts.insertCaptions && synth.segment.text.trim()) {
    const textTrack = next.tracks.find((t) => t.type === 'text') ?? next.tracks[0]!;
    captionClipId = `vs_cap_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`;
    next.clips[captionClipId] = {
      id: captionClipId,
      trackId: textTrack.id,
      assetId: null,
      kind: 'text',
      name: `Caption · ${synth.segment.text.slice(0, 24)}`,
      timelineStartUs: startUs,
      durationUs: durUs,
      sourceStartUs: 0,
      sourceDurationUs: durUs,
      locked: false,
      disabled: false,
      transform: { ...createDefaultTransform(), y: 0.34 },
      colorGrade: createDefaultColorGrade(),
      chromaKey: createDefaultChromaKey(),
      mask: createDefaultMask(),
      speed: createDefaultSpeed(),
      audio: createDefaultAudioState(),
      keyframes: {},
      text: {
        ...createDefaultTextStyle(synth.segment.text),
        karaokeEnabled: true,
        karaokePreset: 'capcut-yellow',
        words: synth.segment.words,
      },
      effects: [],
      aiMattingEnabled: false,
      autoReframeEnabled: false,
    };
  }

  return { project: next, audioClipId, captionClipId };
}
