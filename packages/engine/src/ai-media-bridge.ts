import { execFile } from 'node:child_process';
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { promisify } from 'node:util';
import {
  ASPECT_RATIO_DIMENSIONS,
  US_PER_SEC,
  createDefaultAudioState,
  createDefaultChromaKey,
  createDefaultColorGrade,
  createDefaultMask,
  createDefaultSpeed,
  createDefaultTransform,
  type AspectRatioPreset,
  type Clip,
  type MediaAsset,
  type Project,
} from '@t-capcut/schema';
import { extractWaveformPeaks, generateThumbnailStrip, probeMedia } from './media.js';

const execFileAsync = promisify(execFile);
const EXEC_OPTS = { maxBuffer: 64 * 1024 * 1024 };

export type AiMediaProvider =
  | 'comfyui'
  | 'gemini-veo'
  | 'flux'
  | 'runway'
  | 'kling'
  | 'local-procedural';

export interface AiMediaGenerateRequest {
  provider: AiMediaProvider;
  mediaType: 'image' | 'video';
  prompt: string;
  negativePrompt?: string;
  aspectRatio?: Exclude<AspectRatioPreset, 'custom'>;
  durationSec?: number; // for video (3..10)
  apiKey?: string;
  endpoint?: string;
  model?: string;
  comfyWorkflowJson?: Record<string, unknown>;
  fetchImpl?: typeof fetch;
}

export interface AiMediaBridgeResult {
  asset: MediaAsset;
  providerUsed: AiMediaProvider;
  mediaType: 'image' | 'video';
  insertedClipId?: string;
  snappedTimeUs?: number;
}

export interface AiMediaProviderInfo {
  id: AiMediaProvider;
  name: string;
  supports: Array<'image' | 'video'>;
  requiresApiKey: boolean;
  defaultEndpoint: string;
  available: boolean;
  note: string;
}

export async function probeAiMediaProviders(comfyEndpoint?: string, fetchImpl?: typeof fetch): Promise<AiMediaProviderInfo[]> {
  const comfyUrl = (comfyEndpoint || process.env.TCAPCUT_COMFYUI_URL || 'http://127.0.0.1:8188').replace(/\/$/, '');
  const fetchFn = fetchImpl ?? fetch;
  let comfyOnline = false;
  try {
    const ctrl = new AbortController();
    const t = setTimeout(() => ctrl.abort(), 900);
    const res = await fetchFn(`${comfyUrl}/system_stats`, { signal: ctrl.signal });
    clearTimeout(t);
    comfyOnline = res.ok;
  } catch {
    comfyOnline = false;
  }

  return [
    {
      id: 'comfyui',
      name: 'ComfyUI Local (Flux / SDXL / Wan / AnimateDiff)',
      supports: ['image', 'video'],
      requiresApiKey: false,
      defaultEndpoint: comfyUrl,
      available: comfyOnline,
      note: comfyOnline ? 'Đã kết nối ComfyUI Local' : 'Chưa chạy ComfyUI tại 127.0.0.1:8188',
    },
    {
      id: 'gemini-veo',
      name: 'Google Gemini Veo & Imagen 3 (BYOK)',
      supports: ['image', 'video'],
      requiresApiKey: true,
      defaultEndpoint: 'https://generativelanguage.googleapis.com/v1beta',
      available: Boolean(process.env.GEMINI_API_KEY),
      note: 'Imagen 3 (ảnh) & Veo 2/3 (video 4-8s) qua Gemini API Key',
    },
    {
      id: 'flux',
      name: 'Flux / OpenAI Image API (BYOK)',
      supports: ['image'],
      requiresApiKey: true,
      defaultEndpoint: 'https://api.bfl.ai/v1',
      available: Boolean(process.env.BFL_API_KEY || process.env.OPENAI_API_KEY),
      note: 'Hỗ trợ BFL Flux Pro/Dev hoặc endpoint OpenAI /v1/images/generations',
    },
    {
      id: 'runway',
      name: 'Runway Gen-3 / Gen-4 (BYOK)',
      supports: ['video'],
      requiresApiKey: true,
      defaultEndpoint: 'https://api.dev.runwayml.com/v1',
      available: Boolean(process.env.RUNWAY_API_KEY),
      note: 'Video B-Roll điện ảnh từ text/image prompt',
    },
    {
      id: 'kling',
      name: 'Kling AI Video (BYOK)',
      supports: ['video'],
      requiresApiKey: true,
      defaultEndpoint: 'https://api.klingai.com/v1',
      available: Boolean(process.env.KLING_API_KEY),
      note: 'Video B-Roll 5-10s tốc độ cao qua Kling API',
    },
    {
      id: 'local-procedural',
      name: 'Offline Procedural Motion B-Roll (Zero-API)',
      supports: ['image', 'video'],
      requiresApiKey: false,
      defaultEndpoint: 'local://ffmpeg',
      available: true,
      note: 'Tạo nền chuyển động ánh sáng/màu sắc offline tức thì bằng FFmpeg (không cần internet)',
    },
  ];
}

function resolveDimensions(aspectRatio?: Exclude<AspectRatioPreset, 'custom'>): { width: number; height: number } {
  const dims = ASPECT_RATIO_DIMENSIONS[aspectRatio ?? '9:16'] ?? ASPECT_RATIO_DIMENSIONS['9:16'];
  // Keep AI gen dimensions efficient (divisible by 8, capped to 1024/1280 for fast generation)
  const scale = Math.min(1, 1024 / Math.max(dims.width, dims.height));
  const width = Math.max(256, Math.round((dims.width * scale) / 8) * 8);
  const height = Math.max(256, Math.round((dims.height * scale) / 8) * 8);
  return { width, height };
}

function buildDefaultComfyWorkflow(prompt: string, negativePrompt: string, width: number, height: number, modelName: string): Record<string, unknown> {
  return {
    '3': {
      class_type: 'KSampler',
      inputs: {
        seed: Math.floor(Math.random() * 1_000_000_000),
        steps: 20,
        cfg: 7.0,
        sampler_name: 'euler',
        scheduler: 'normal',
        denoise: 1.0,
        model: ['4', 0],
        positive: ['6', 0],
        negative: ['7', 0],
        latent_image: ['5', 0],
      },
    },
    '4': { class_type: 'CheckpointLoaderSimple', inputs: { ckpt_name: modelName } },
    '5': { class_type: 'EmptyLatentImage', inputs: { width, height, batch_size: 1 } },
    '6': { class_type: 'CLIPTextEncode', inputs: { text: prompt, clip: ['4', 1] } },
    '7': { class_type: 'CLIPTextEncode', inputs: { text: negativePrompt || 'blurry, lowres, watermark, text', clip: ['4', 1] } },
    '8': { class_type: 'VAEDecode', inputs: { samples: ['3', 0], vae: ['4', 2] } },
    '9': { class_type: 'SaveImage', inputs: { filename_prefix: 'tcapcut_broll', images: ['8', 0] } },
  };
}

async function generateViaComfyUi(req: AiMediaGenerateRequest, outDir: string, id: string): Promise<string> {
  const baseUrl = (req.endpoint || process.env.TCAPCUT_COMFYUI_URL || 'http://127.0.0.1:8188').replace(/\/$/, '');
  const fetchFn = req.fetchImpl ?? fetch;
  const { width, height } = resolveDimensions(req.aspectRatio);
  const workflow =
    req.comfyWorkflowJson ??
    buildDefaultComfyWorkflow(req.prompt, req.negativePrompt ?? '', width, height, req.model || 'sd_xl_base_1.0.safetensors');

  const queueRes = await fetchFn(`${baseUrl}/prompt`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ prompt: workflow, client_id: `tcapcut_${id}` }),
  });
  if (!queueRes.ok) {
    throw new Error(`ComfyUI /prompt failed (HTTP ${queueRes.status})`);
  }
  const queued = (await queueRes.json()) as { prompt_id?: string };
  if (!queued.prompt_id) throw new Error('ComfyUI did not return prompt_id');

  // Poll /history/:promptId up to 120s
  const deadline = Date.now() + 120_000;
  let foundFile: { filename: string; subfolder?: string; type?: string } | null = null;

  while (Date.now() < deadline) {
    const histRes = await fetchFn(`${baseUrl}/history/${encodeURIComponent(queued.prompt_id)}`);
    if (histRes.ok) {
      const hist = (await histRes.json()) as Record<
        string,
        {
          outputs?: Record<
            string,
            {
              images?: Array<{ filename: string; subfolder?: string; type?: string }>;
              gifs?: Array<{ filename: string; subfolder?: string; type?: string }>;
              videos?: Array<{ filename: string; subfolder?: string; type?: string }>;
            }
          >;
        }
      >;
      const entry = hist[queued.prompt_id];
      if (entry?.outputs) {
        for (const nodeOut of Object.values(entry.outputs)) {
          const item = nodeOut.videos?.[0] ?? nodeOut.gifs?.[0] ?? nodeOut.images?.[0];
          if (item) {
            foundFile = item;
            break;
          }
        }
      }
      if (foundFile) break;
    }
    await new Promise((r) => setTimeout(r, 400));
  }

  if (!foundFile) throw new Error('ComfyUI generation timed out without output artifact');
  const viewUrl =
    `${baseUrl}/view?filename=${encodeURIComponent(foundFile.filename)}` +
    `&subfolder=${encodeURIComponent(foundFile.subfolder ?? '')}` +
    `&type=${encodeURIComponent(foundFile.type ?? 'output')}`;
  const binRes = await fetchFn(viewUrl);
  if (!binRes.ok) throw new Error(`ComfyUI /view failed (HTTP ${binRes.status})`);
  const ext = path.extname(foundFile.filename) || (req.mediaType === 'video' ? '.mp4' : '.png');
  const outPath = path.join(outDir, `${id}${ext}`);
  fs.writeFileSync(outPath, Buffer.from(await binRes.arrayBuffer()));
  return outPath;
}

async function generateViaGeminiVeo(req: AiMediaGenerateRequest, outDir: string, id: string): Promise<string> {
  const apiKey = req.apiKey || process.env.GEMINI_API_KEY;
  if (!apiKey) throw new Error('Gemini Veo / Imagen 3 yêu cầu API Key (apiKey hoặc GEMINI_API_KEY)');
  const baseUrl = (req.endpoint || 'https://generativelanguage.googleapis.com/v1beta').replace(/\/$/, '');
  const fetchFn = req.fetchImpl ?? fetch;
  const aspectRatio = req.aspectRatio === '16:9' || req.aspectRatio === '9:16' || req.aspectRatio === '1:1' ? req.aspectRatio : '9:16';

  if (req.mediaType === 'image') {
    const model = req.model || 'imagen-3.0-generate-002';
    const res = await fetchFn(`${baseUrl}/models/${encodeURIComponent(model)}:predict?key=${encodeURIComponent(apiKey)}`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        instances: [{ prompt: req.prompt }],
        parameters: { sampleCount: 1, aspectRatio },
      }),
    });
    if (!res.ok) throw new Error(`Gemini Imagen HTTP ${res.status}: ${(await res.text().catch(() => '')).slice(0, 180)}`);
    const data = (await res.json()) as { predictions?: Array<{ bytesBase64Encoded?: string }> };
    const b64 = data.predictions?.[0]?.bytesBase64Encoded;
    if (!b64) throw new Error('Gemini Imagen returned no image bytes');
    const outPath = path.join(outDir, `${id}.png`);
    fs.writeFileSync(outPath, Buffer.from(b64, 'base64'));
    return outPath;
  }

  // Video: Gemini Veo predictLongRunning
  const model = req.model || 'veo-2.0-generate-001';
  const startRes = await fetchFn(`${baseUrl}/models/${encodeURIComponent(model)}:predictLongRunning?key=${encodeURIComponent(apiKey)}`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      instances: [{ prompt: req.prompt }],
      parameters: { aspectRatio, durationSeconds: Math.min(8, Math.max(4, Math.round(req.durationSec ?? 5))) },
    }),
  });
  if (!startRes.ok) throw new Error(`Gemini Veo HTTP ${startRes.status}: ${(await startRes.text().catch(() => '')).slice(0, 180)}`);
  const op = (await startRes.json()) as { name?: string };
  if (!op.name) throw new Error('Gemini Veo did not return operation name');

  const deadline = Date.now() + 180_000;
  let videoUri: string | null = null;
  while (Date.now() < deadline) {
    const pollRes = await fetchFn(`${baseUrl}/${op.name}?key=${encodeURIComponent(apiKey)}`);
    if (pollRes.ok) {
      const st = (await pollRes.json()) as {
        done?: boolean;
        error?: { message?: string };
        response?: { generateVideoResponse?: { generatedSamples?: Array<{ video?: { uri?: string } }> } };
      };
      if (st.error?.message) throw new Error(`Gemini Veo error: ${st.error.message}`);
      if (st.done) {
        videoUri = st.response?.generateVideoResponse?.generatedSamples?.[0]?.video?.uri ?? null;
        break;
      }
    }
    await new Promise((r) => setTimeout(r, 1500));
  }
  if (!videoUri) throw new Error('Gemini Veo completed without video URI');
  const dlUrl = videoUri.includes('?') ? `${videoUri}&key=${encodeURIComponent(apiKey)}` : `${videoUri}?key=${encodeURIComponent(apiKey)}`;
  const vidRes = await fetchFn(dlUrl);
  if (!vidRes.ok) throw new Error(`Gemini Veo download failed (HTTP ${vidRes.status})`);
  const outPath = path.join(outDir, `${id}.mp4`);
  fs.writeFileSync(outPath, Buffer.from(await vidRes.arrayBuffer()));
  return outPath;
}

function signKlingJwt(rawKey: string): string {
  // Official Kling AI accepts HS256 JWT signed with AccessKey:SecretKey; pass pre-signed Bearer token straight through if no colon.
  const colonIdx = rawKey.indexOf(':');
  if (colonIdx <= 0 || colonIdx === rawKey.length - 1) return rawKey;
  const accessKey = rawKey.slice(0, colonIdx).trim();
  const secretKey = rawKey.slice(colonIdx + 1).trim();
  const b64u = (obj: unknown) =>
    Buffer.from(JSON.stringify(obj), 'utf8').toString('base64url');
  const nowSec = Math.floor(Date.now() / 1000);
  const header = b64u({ alg: 'HS256', typ: 'JWT' });
  const payload = b64u({ iss: accessKey, exp: nowSec + 1800, nbf: nowSec - 5 });
  const sig = crypto
    .createHmac('sha256', secretKey)
    .update(`${header}.${payload}`)
    .digest('base64url');
  return `${header}.${payload}.${sig}`;
}

async function generateViaFluxOrOpenAiImage(req: AiMediaGenerateRequest, outDir: string, id: string): Promise<string> {
  const apiKey = req.apiKey || process.env.BFL_API_KEY || process.env.OPENAI_API_KEY;
  if (!apiKey) throw new Error('Flux / Image API yêu cầu API Key');
  const fetchFn = req.fetchImpl ?? fetch;
  // Auto-select OpenAI vs Black Forest Labs Flux endpoint when endpoint is omitted
  const looksLikeOpenAiKey = apiKey.startsWith('sk-') || (!req.apiKey && !process.env.BFL_API_KEY && Boolean(process.env.OPENAI_API_KEY));
  const looksLikeOpenAiModel = Boolean(req.model && /^(gpt-image|dall-e)/i.test(req.model));
  const defaultEp = looksLikeOpenAiKey || looksLikeOpenAiModel ? 'https://api.openai.com/v1' : 'https://api.bfl.ai/v1';
  const endpoint = (req.endpoint || defaultEp).replace(/\/$/, '');
  const { width, height } = resolveDimensions(req.aspectRatio);

  // OpenAI-compatible /images/generations path (also supported by Fal/Together/OpenRouter)
  if (endpoint.includes('openai.com') || endpoint.endsWith('/images/generations')) {
    const url = endpoint.endsWith('/images/generations') ? endpoint : `${endpoint}/images/generations`;
    const modelName = req.model || 'gpt-image-1';
    const isGptImage = /^gpt-image/i.test(modelName);
    const bodyPayload: Record<string, unknown> = {
      model: modelName,
      prompt: req.prompt,
      size: width > height ? '1536x1024' : width < height ? '1024x1536' : '1024x1024',
    };
    // gpt-image-1 always returns b64_json and rejects `response_format`; dall-e-* needs it
    if (!isGptImage) bodyPayload.response_format = 'b64_json';
    const res = await fetchFn(url, {
      method: 'POST',
      headers: { Authorization: `Bearer ${apiKey}`, 'Content-Type': 'application/json' },
      body: JSON.stringify(bodyPayload),
    });
    if (!res.ok) throw new Error(`Image API HTTP ${res.status}`);
    const data = (await res.json()) as { data?: Array<{ b64_json?: string; url?: string }> };
    const first = data.data?.[0];
    const outPath = path.join(outDir, `${id}.png`);
    if (first?.b64_json) {
      fs.writeFileSync(outPath, Buffer.from(first.b64_json, 'base64'));
      return outPath;
    }
    if (first?.url) {
      const dl = await fetchFn(first.url);
      fs.writeFileSync(outPath, Buffer.from(await dl.arrayBuffer()));
      return outPath;
    }
    throw new Error('Image API returned empty payload');
  }

  // Black Forest Labs Flux API
  const model = req.model || 'flux-pro-1.1';
  const createRes = await fetchFn(`${endpoint}/${encodeURIComponent(model)}`, {
    method: 'POST',
    headers: { 'x-key': apiKey, 'Content-Type': 'application/json' },
    body: JSON.stringify({ prompt: req.prompt, width, height }),
  });
  if (!createRes.ok) throw new Error(`BFL Flux HTTP ${createRes.status}`);
  const job = (await createRes.json()) as { id?: string; polling_url?: string };
  const pollUrl = job.polling_url || `${endpoint}/get_result?id=${encodeURIComponent(job.id ?? '')}`;

  const deadline = Date.now() + 90_000;
  let sampleUrl: string | null = null;
  while (Date.now() < deadline) {
    const pr = await fetchFn(pollUrl, { headers: { 'x-key': apiKey } });
    if (pr.ok) {
      const st = (await pr.json()) as { status?: string; result?: { sample?: string } };
      if (st.status === 'Ready' && st.result?.sample) {
        sampleUrl = st.result.sample;
        break;
      }
      if (st.status === 'Error' || st.status === 'Failed') throw new Error(`Flux job failed: ${st.status}`);
    }
    await new Promise((r) => setTimeout(r, 1000));
  }
  if (!sampleUrl) throw new Error('Flux generation timed out');
  const dl = await fetchFn(sampleUrl);
  const outPath = path.join(outDir, `${id}.png`);
  fs.writeFileSync(outPath, Buffer.from(await dl.arrayBuffer()));
  return outPath;
}

async function generateViaRunwayOrKling(
  provider: 'runway' | 'kling',
  req: AiMediaGenerateRequest,
  outDir: string,
  id: string
): Promise<string> {
  const apiKey = req.apiKey || (provider === 'runway' ? process.env.RUNWAY_API_KEY : process.env.KLING_API_KEY);
  if (!apiKey) throw new Error(`${provider.toUpperCase()} yêu cầu API Key`);
  const fetchFn = req.fetchImpl ?? fetch;

  if (provider === 'runway') {
    const base = (req.endpoint || 'https://api.dev.runwayml.com/v1').replace(/\/$/, '');
    const res = await fetchFn(`${base}/text_to_video`, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${apiKey}`,
        'Content-Type': 'application/json',
        'X-Runway-Version': '2024-11-06',
      },
      body: JSON.stringify({
        model: req.model || 'gen4_turbo',
        promptText: req.prompt,
        duration: Math.min(10, Math.max(5, Math.round(req.durationSec ?? 5))),
        ratio: req.aspectRatio === '16:9' ? '1280:720' : '720:1280',
      }),
    });
    if (!res.ok) throw new Error(`Runway HTTP ${res.status}`);
    const created = (await res.json()) as { id?: string };
    if (!created.id) throw new Error('Runway did not return task id');
    const deadline = Date.now() + 180_000;
    while (Date.now() < deadline) {
      const pr = await fetchFn(`${base}/tasks/${encodeURIComponent(created.id)}`, {
        headers: { Authorization: `Bearer ${apiKey}`, 'X-Runway-Version': '2024-11-06' },
      });
      if (pr.ok) {
        const st = (await pr.json()) as { status?: string; output?: string[] };
        if (st.status === 'SUCCEEDED' && st.output?.[0]) {
          const dl = await fetchFn(st.output[0]);
          const outPath = path.join(outDir, `${id}.mp4`);
          fs.writeFileSync(outPath, Buffer.from(await dl.arrayBuffer()));
          return outPath;
        }
        if (st.status === 'FAILED') throw new Error('Runway generation failed');
      }
      await new Promise((r) => setTimeout(r, 1500));
    }
    throw new Error('Runway generation timed out');
  }

  // Kling AI text2video (supports either pre-signed Bearer token or official accessKey:secretKey JWT signing)
  const base = (req.endpoint || 'https://api.klingai.com/v1').replace(/\/$/, '');
  const klingBearer = signKlingJwt(apiKey);
  const res = await fetchFn(`${base}/videos/text2video`, {
    method: 'POST',
    headers: { Authorization: `Bearer ${klingBearer}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({
      model_name: req.model || 'kling-v1-6',
      prompt: req.prompt,
      negative_prompt: req.negativePrompt || '',
      duration: String(req.durationSec && req.durationSec > 6 ? 10 : 5),
      aspect_ratio: req.aspectRatio === '16:9' ? '16:9' : req.aspectRatio === '1:1' ? '1:1' : '9:16',
    }),
  });
  if (!res.ok) throw new Error(`Kling HTTP ${res.status}`);
  const created = (await res.json()) as { data?: { task_id?: string } };
  const taskId = created.data?.task_id;
  if (!taskId) throw new Error('Kling did not return task_id');
  const deadline = Date.now() + 180_000;
  while (Date.now() < deadline) {
    const pr = await fetchFn(`${base}/videos/text2video/${encodeURIComponent(taskId)}`, {
      headers: { Authorization: `Bearer ${klingBearer}` },
    });
    if (pr.ok) {
      const st = (await pr.json()) as { data?: { task_status?: string; task_result?: { videos?: Array<{ url?: string }> } } };
      const vidUrl = st.data?.task_result?.videos?.[0]?.url;
      if (st.data?.task_status === 'succeed' && vidUrl) {
        const dl = await fetchFn(vidUrl);
        const outPath = path.join(outDir, `${id}.mp4`);
        fs.writeFileSync(outPath, Buffer.from(await dl.arrayBuffer()));
        return outPath;
      }
      if (st.data?.task_status === 'failed') throw new Error('Kling generation failed');
    }
    await new Promise((r) => setTimeout(r, 1500));
  }
  throw new Error('Kling generation timed out');
}

async function generateLocalProceduralBroll(req: AiMediaGenerateRequest, outDir: string, id: string): Promise<string> {
  const { width, height } = resolveDimensions(req.aspectRatio);
  const dur = Math.min(10, Math.max(2, Math.round(req.durationSec ?? 4)));
  // Hash prompt into distinct rich gradient palette so every prompt yields a unique visual tone
  let h = 0;
  for (let i = 0; i < req.prompt.length; i++) h = (h * 31 + req.prompt.charCodeAt(i)) >>> 0;
  const rBase = 40 + (h % 140);
  const gBase = 50 + ((h >> 8) % 140);
  const bBase = 80 + ((h >> 16) % 150);

  const geq = `r='clip(${rBase}+65*sin(2*PI*(X/W+T*0.25))+35*cos(2*PI*Y/H),0,255)':g='clip(${gBase}+60*cos(2*PI*(Y/H-T*0.2))+25*sin(2*PI*X/W),0,255)':b='clip(${bBase}+70*sin(2*PI*((X+Y)/(W+H)+T*0.3)),0,255)'`;

  if (req.mediaType === 'image') {
    const outPath = path.join(outDir, `${id}.png`);
    await execFileAsync(
      'ffmpeg',
      ['-y', '-f', 'lavfi', '-i', `color=c=black:s=${width}x${height}:d=0.1`, '-vf', `format=rgb24,geq=${geq}`, '-frames:v', '1', outPath],
      EXEC_OPTS
    );
    return outPath;
  }

  const outPath = path.join(outDir, `${id}.mp4`);
  await execFileAsync(
    'ffmpeg',
    [
      '-y',
      '-f', 'lavfi',
      '-i', `color=c=black:s=${width}x${height}:r=30:d=${dur}`,
      '-vf', `format=rgb24,geq=${geq},format=yuv420p`,
      '-c:v', 'h264_videotoolbox',
      '-b:v', '6000k',
      '-movflags', '+faststart',
      outPath,
    ],
    EXEC_OPTS
  );
  return outPath;
}

/**
 * Snap a desired insertion timestamp to the closest project beat marker (or audio asset beat grid) within maxSnapUs.
 */
export function findNearestBeatUs(project: Project, targetUs: number, maxSnapUs = 450_000): number {
  const beats: number[] = [];
  for (const m of project.markers ?? []) {
    if (m.kind === 'beat') beats.push(m.timeUs);
  }
  for (const clip of Object.values(project.clips)) {
    if (clip.kind === 'audio' && clip.assetId) {
      const aBeats = project.assets[clip.assetId]?.beatsUs ?? [];
      for (const b of aBeats) {
        const tl = clip.timelineStartUs + (b - clip.sourceStartUs);
        if (tl >= clip.timelineStartUs && tl <= clip.timelineStartUs + clip.durationUs) {
          beats.push(tl);
        }
      }
    }
  }
  if (beats.length === 0) return Math.max(0, targetUs);
  let best = targetUs;
  let bestDist = maxSnapUs + 1;
  for (const b of beats) {
    const d = Math.abs(b - targetUs);
    if (d < bestDist) {
      bestDist = d;
      best = b;
    }
  }
  return Math.max(0, bestDist <= maxSnapUs ? best : targetUs);
}

/**
 * Generate AI B-Roll image or video via ComfyUI / Gemini Veo / Flux / Runway / Kling / Local Procedural,
 * probe it, and optionally drop it directly onto the project's B-Roll Overlay track snapped to the beat!
 */
export async function generateAiBrollMedia(opts: {
  request: AiMediaGenerateRequest;
  mediaDir: string;
  cacheDir: string;
  project?: Project | null;
  insertToTimeline?: boolean;
  startUs?: number;
  snapToBeat?: boolean;
  onAssetRegistered?: (asset: MediaAsset) => void;
}): Promise<AiMediaBridgeResult> {
  const req = opts.request;
  if (!req.prompt.trim()) throw new Error('Prompt tạo B-Roll không được để trống');
  fs.mkdirSync(opts.mediaDir, { recursive: true });
  const id = `aigen_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`;

  let outPath: string;
  if (req.provider === 'comfyui') {
    outPath = await generateViaComfyUi(req, opts.mediaDir, id);
  } else if (req.provider === 'gemini-veo') {
    outPath = await generateViaGeminiVeo(req, opts.mediaDir, id);
  } else if (req.provider === 'flux') {
    outPath = await generateViaFluxOrOpenAiImage(req, opts.mediaDir, id);
  } else if (req.provider === 'runway' || req.provider === 'kling') {
    outPath = await generateViaRunwayOrKling(req.provider, req, opts.mediaDir, id);
  } else {
    outPath = await generateLocalProceduralBroll(req, opts.mediaDir, id);
  }

  const asset = await probeMedia(outPath, id);
  asset.name = `AI B-Roll: ${req.prompt.trim().slice(0, 32)}`;
  if (asset.kind === 'video') {
    asset.thumbnailStripPath = await generateThumbnailStrip(asset, opts.cacheDir).catch(() => null);
    if (asset.hasAudio) asset.waveformPath = await extractWaveformPeaks(asset, opts.cacheDir).catch(() => null);
  }
  opts.onAssetRegistered?.(asset);

  let insertedClipId: string | undefined;
  let snappedTimeUs: number | undefined;

  if (opts.project && opts.insertToTimeline !== false) {
    opts.project.assets[asset.id] = asset;
    let overlayTrack = opts.project.tracks.find((t) => t.type === 'overlay');
    if (!overlayTrack) {
      overlayTrack = {
        id: `trk_broll_${Date.now()}`,
        type: 'overlay',
        name: 'AI B-Roll Overlay',
        index: Math.max(0, opts.project.tracks.findIndex((t) => t.isMain)),
        isMain: false,
        magnetic: false,
        muted: false,
        solo: false,
        hidden: false,
        locked: false,
        volume: 1,
      };
      opts.project.tracks.push(overlayTrack);
    }

    const desiredUs = opts.startUs ?? 0;
    snappedTimeUs = opts.snapToBeat !== false ? findNearestBeatUs(opts.project, desiredUs) : desiredUs;
    const durUs = asset.kind === 'image' ? Math.round((req.durationSec ?? 3.5) * US_PER_SEC) : Math.max(1_000_000, asset.durationUs);

    const clipId = `clip_aigen_${Date.now()}_${Math.random().toString(36).slice(2, 5)}`;
    const clip: Clip = {
      id: clipId,
      trackId: overlayTrack.id,
      assetId: asset.id,
      kind: asset.kind === 'image' ? 'image' : 'video',
      name: asset.name,
      timelineStartUs: snappedTimeUs,
      durationUs: durUs,
      sourceStartUs: 0,
      sourceDurationUs: durUs,
      locked: false,
      disabled: false,
      transform: { ...createDefaultTransform(), fillMode: 'cover' },
      colorGrade: createDefaultColorGrade(),
      chromaKey: createDefaultChromaKey(),
      mask: createDefaultMask(),
      speed: createDefaultSpeed(),
      audio: { ...createDefaultAudioState(), muted: true, volume: 0 },
      keyframes:
        asset.kind === 'image'
          ? {
              scaleX: [
                { id: `${clipId}_kx0`, timeUs: 0, value: 1.0, easing: [0.42, 0, 0.58, 1] },
                { id: `${clipId}_kx1`, timeUs: durUs, value: 1.12, easing: [0.42, 0, 0.58, 1] },
              ],
              scaleY: [
                { id: `${clipId}_ky0`, timeUs: 0, value: 1.0, easing: [0.42, 0, 0.58, 1] },
                { id: `${clipId}_ky1`, timeUs: durUs, value: 1.12, easing: [0.42, 0, 0.58, 1] },
              ],
            }
          : {},
      transitionIn: { id: `tr_${clipId}`, name: 'Dissolve', type: 'dissolve', durationUs: 280_000 },
      effects: [],
      aiMattingEnabled: false,
      autoReframeEnabled: false,
    };
    opts.project.clips[clipId] = clip;
    insertedClipId = clipId;
  }

  return {
    asset,
    providerUsed: req.provider,
    mediaType: asset.kind === 'image' ? 'image' : 'video',
    insertedClipId,
    snappedTimeUs,
  };
}
