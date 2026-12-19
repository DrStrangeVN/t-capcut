import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import type { MediaAsset } from '@t-capcut/schema';
import { detectBeats } from './ai.js';
import { extractWaveformPeaks, probeMedia } from './media.js';

export interface RoyaltyFreeAudioTrack {
  id: string;
  title: string;
  artist: string;
  source: 'openverse' | 'pixabay' | 'freesound' | 'local';
  license: string;
  durationSec: number;
  previewUrl: string;
  downloadUrl: string;
  tags: string[];
  kind: 'music' | 'sfx';
}

export interface AudioSearchOptions {
  query: string;
  kind?: 'music' | 'sfx';
  provider?: 'openverse' | 'pixabay' | 'freesound';
  apiKey?: string;
  limit?: number;
  fetchImpl?: typeof fetch;
}

const AUDIO_EXTENSIONS = new Set(['.mp3', '.m4a', '.wav', '.aac', '.flac', '.ogg', '.aiff', '.opus']);

/**
 * Search real CC0 / Royalty-Free music & SFX via Openverse (zero-key CC audio from Freesound/Jamendo/Wikimedia)
 * or Pixabay / Freesound BYOK API.
 */
export async function searchRoyaltyFreeAudio(opts: AudioSearchOptions): Promise<{
  provider: string;
  items: RoyaltyFreeAudioTrack[];
}> {
  const q = opts.query.trim() || (opts.kind === 'sfx' ? 'whoosh' : 'cinematic');
  const limit = Math.min(25, Math.max(1, opts.limit ?? 12));
  const fetchFn = opts.fetchImpl ?? fetch;
  const provider = opts.provider ?? (opts.apiKey ? 'pixabay' : 'openverse');

  if (provider === 'pixabay') {
    const key = opts.apiKey || process.env.PIXABAY_API_KEY;
    if (!key) {
      throw new Error('Pixabay yêu cầu API Key (nhập key hoặc chuyển sang Openverse CC0 miễn phí không cần key)');
    }
    const url = `https://pixabay.com/api/music/?key=${encodeURIComponent(key)}&q=${encodeURIComponent(q)}&per_page=${limit}`;
    const res = await fetchFn(url);
    if (!res.ok) throw new Error(`Pixabay Audio API HTTP ${res.status}`);
    const data = (await res.json()) as {
      hits?: Array<{
        id: number;
        title?: string;
        user?: string;
        duration?: number;
        audio?: string;
        previewURL?: string;
        tags?: string;
      }>;
    };
    const items: RoyaltyFreeAudioTrack[] = (data.hits ?? [])
      .filter((h) => Boolean(h.audio || h.previewURL))
      .map((h) => ({
        id: `px_${h.id}`,
        title: h.title || `Pixabay Track #${h.id}`,
        artist: h.user || 'Pixabay Artist',
        source: 'pixabay',
        license: 'Pixabay Content License (Royalty-Free)',
        durationSec: h.duration ?? 30,
        previewUrl: h.previewURL || h.audio!,
        downloadUrl: h.audio || h.previewURL!,
        tags: (h.tags ?? '').split(',').map((t) => t.trim()).filter(Boolean),
        kind: opts.kind ?? 'music',
      }));
    return { provider: 'pixabay', items };
  }

  if (provider === 'freesound') {
    const key = opts.apiKey || process.env.FREESOUND_API_KEY;
    if (!key) throw new Error('Freesound yêu cầu API Key (FREESOUND_API_KEY)');
    const url =
      `https://freesound.org/apiv2/search/text/?query=${encodeURIComponent(q)}&page_size=${limit}` +
      `&fields=id,name,username,duration,license,previews,tags&token=${encodeURIComponent(key)}`;
    const res = await fetchFn(url);
    if (!res.ok) throw new Error(`Freesound API HTTP ${res.status}`);
    const data = (await res.json()) as {
      results?: Array<{
        id: number;
        name: string;
        username?: string;
        duration?: number;
        license?: string;
        previews?: { 'preview-hq-mp3'?: string; 'preview-lq-mp3'?: string };
        tags?: string[];
      }>;
    };
    const items: RoyaltyFreeAudioTrack[] = (data.results ?? [])
      .filter((r) => Boolean(r.previews?.['preview-hq-mp3'] || r.previews?.['preview-lq-mp3']))
      .map((r) => {
        const audioUrl = r.previews?.['preview-hq-mp3'] || r.previews?.['preview-lq-mp3']!;
        return {
          id: `fs_${r.id}`,
          title: r.name,
          artist: r.username || 'Freesound',
          source: 'freesound',
          license: r.license || 'Creative Commons',
          durationSec: Math.round((r.duration ?? 5) * 10) / 10,
          previewUrl: audioUrl,
          downloadUrl: audioUrl,
          tags: r.tags ?? [],
          kind: opts.kind ?? 'sfx',
        };
      });
    return { provider: 'freesound', items };
  }

  // Default: Openverse CC0 / CC-BY Audio API (no API key required!)
  const category = opts.kind === 'sfx' ? 'sound_effect' : 'music';
  const url =
    `https://api.openverse.org/v1/audio/?q=${encodeURIComponent(q)}` +
    `&category=${category}&license_type=commercial&page_size=${limit}`;
  const res = await fetchFn(url, {
    headers: { 'User-Agent': 'T-CapCut-Studio/9.0 (local-first video editor)' },
  });
  if (!res.ok) throw new Error(`Openverse Audio API HTTP ${res.status}`);
  const data = (await res.json()) as {
    results?: Array<{
      id: string;
      title?: string;
      creator?: string;
      license?: string;
      duration?: number;
      url?: string;
      tags?: Array<{ name: string }>;
    }>;
  };
  const items: RoyaltyFreeAudioTrack[] = (data.results ?? [])
    .filter((r) => Boolean(r.url))
    .map((r) => ({
      id: `ov_${r.id}`,
      title: r.title || 'Royalty-Free Track',
      artist: r.creator || 'CC Creator',
      source: 'openverse',
      license: (r.license || 'CC0').toUpperCase(),
      durationSec: r.duration ? Math.round((r.duration / 1000) * 10) / 10 : 30,
      previewUrl: r.url!,
      downloadUrl: r.url!,
      tags: (r.tags ?? []).map((t) => t.name).filter(Boolean),
      kind: opts.kind ?? 'music',
    }));
  return { provider: 'openverse', items };
}

/**
 * Safely download a remote royalty-free audio URL into local mediaDir, probe with FFprobe,
 * extract waveform peaks + beat markers, and return a ready-to-use MediaAsset.
 */
export async function downloadRemoteAudioAsset(opts: {
  url: string;
  title?: string;
  mediaDir: string;
  cacheDir: string;
  tempDir: string;
  detectBeatsGrid?: boolean;
  fetchImpl?: typeof fetch;
}): Promise<MediaAsset> {
  const parsed = new URL(opts.url);
  if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') {
    throw new Error('Chỉ hỗ trợ tải nhạc từ đường dẫn http:// hoặc https://');
  }
  if (!opts.fetchImpl) {
    const host = parsed.hostname.toLowerCase();
    if (
      host === 'localhost' ||
      host === '::1' ||
      host === '0.0.0.0' ||
      host.startsWith('127.') ||
      host.startsWith('10.') ||
      host.startsWith('169.254.') ||
      host.startsWith('192.168.') ||
      /^172\.(1[6-9]|2\d|3[01])\./.test(host)
    ) {
      throw new Error('Từ chối tải từ địa chỉ mạng nội bộ (SSRF protection)');
    }
  }
  const fetchFn = opts.fetchImpl ?? fetch;
  const res = await fetchFn(opts.url, { redirect: 'follow' });
  if (!res.ok) throw new Error(`Tải file âm thanh thất bại (HTTP ${res.status})`);
  const arr = Buffer.from(await res.arrayBuffer());
  if (arr.byteLength < 256) throw new Error('File âm thanh tải về trống hoặc không hợp lệ');
  if (arr.byteLength > 80 * 1024 * 1024) throw new Error('File âm thanh vượt quá giới hạn 80 MB');

  fs.mkdirSync(opts.mediaDir, { recursive: true });
  const extFromUrl = path.extname(parsed.pathname).toLowerCase();
  const safeExt = AUDIO_EXTENSIONS.has(extFromUrl) ? extFromUrl : '.mp3';
  const safeTitle = (opts.title || path.basename(parsed.pathname, extFromUrl) || 'royalty_free')
    .replace(/[^a-zA-Z0-9_\u00C0-\u024F\u1E00-\u1EFF -]/g, '')
    .trim()
    .slice(0, 48);
  const id = `rf_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`;
  const destPath = path.join(opts.mediaDir, `${id}_${safeTitle.replace(/\s+/g, '_') || 'audio'}${safeExt}`);
  fs.writeFileSync(destPath, arr);

  try {
    const asset = await probeMedia(destPath, id);
    if (safeTitle) asset.name = safeTitle;
    asset.waveformPath = await extractWaveformPeaks(asset, opts.cacheDir).catch(() => null);
    if (opts.detectBeatsGrid !== false) {
      asset.beatsUs = await detectBeats(asset.sourcePath, opts.tempDir).catch(() => []);
    }
    return asset;
  } catch (err) {
    if (fs.existsSync(destPath)) fs.unlinkSync(destPath);
    throw err;
  }
}

/**
 * Scan a local folder of music/SFX (.mp3/.m4a/.wav/.flac/.ogg) and import probed assets into the library.
 */
export async function importLocalAudioFolder(opts: {
  folderPath: string;
  cacheDir: string;
  tempDir: string;
  limit?: number;
  detectBeatsGrid?: boolean;
}): Promise<{ folderPath: string; imported: MediaAsset[]; skipped: number }> {
  const home = path.resolve(os.homedir());
  const resolved = path.resolve(opts.folderPath.trim().replace(/^~(?=\/|$)/, home));
  if (!fs.existsSync(resolved) || !fs.statSync(resolved).isDirectory()) {
    throw new Error(`Không tìm thấy thư mục nhạc cục bộ: ${resolved}`);
  }

  const maxFiles = Math.min(50, Math.max(1, opts.limit ?? 20));
  const entries = fs.readdirSync(resolved, { withFileTypes: true });
  const audioFiles = entries
    .filter((e) => e.isFile() && AUDIO_EXTENSIONS.has(path.extname(e.name).toLowerCase()))
    .map((e) => path.join(resolved, e.name))
    .sort();

  const imported: MediaAsset[] = [];
  let skipped = 0;

  for (const fp of audioFiles.slice(0, maxFiles)) {
    try {
      const id = `locaud_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`;
      const asset = await probeMedia(fp, id);
      asset.waveformPath = await extractWaveformPeaks(asset, opts.cacheDir).catch(() => null);
      if (opts.detectBeatsGrid) {
        asset.beatsUs = await detectBeats(asset.sourcePath, opts.tempDir).catch(() => []);
      }
      imported.push(asset);
    } catch {
      skipped++;
    }
  }

  return { folderPath: resolved, imported, skipped };
}
