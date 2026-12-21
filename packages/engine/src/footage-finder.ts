// language: TypeScript, file: packages/engine/src/footage-finder.ts, runtime: Node.js 22+, target: T-CapCut Engine v12
import { execFile, spawn, type ChildProcess } from 'node:child_process';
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
  createDefaultTransform,
  type FootageCutArtifact,
  type FootageCutJobRecord,
  type FootageCutRange,
  type FootageFormatItem,
  type FootageHeatmapData,
  type FootageHeatmapMarker,
  type FootageSearchResult,
  type MediaAsset,
  type Project,
} from '@t-capcut/schema';
import { probeMedia } from './media.js';
import { createZipBuffer } from './zip.js';

const execFileAsync = promisify(execFile);
const EXEC_OPTS = { maxBuffer: 64 * 1024 * 1024, timeout: 45_000 };

function findBin(name: string): string | null {
  const dirs = [
    ...(process.env.PATH || '').split(path.delimiter).filter(Boolean),
    '/opt/homebrew/bin',
    '/usr/local/bin',
    '/usr/bin',
  ];
  for (const d of dirs) {
    const p = path.join(d, name);
    if (fs.existsSync(p)) return p;
  }
  return null;
}

export function extractYouTubeVideoId(input: string): string | null {
  const raw = input.trim();
  if (/^[a-zA-Z0-9_-]{11}$/.test(raw)) return raw;
  try {
    const u = new URL(raw);
    if (u.hostname.includes('youtu.be')) {
      const seg = u.pathname.replace(/^\/+/, '').split('/')[0] ?? '';
      return /^[a-zA-Z0-9_-]{11}$/.test(seg) ? seg : null;
    }
    const v = u.searchParams.get('v');
    if (v && /^[a-zA-Z0-9_-]{11}$/.test(v)) return v;
    const m = u.pathname.match(/\/(?:shorts|embed|live)\/([a-zA-Z0-9_-]{11})/);
    if (m) return m[1]!;
  } catch {
    // not a URL
  }
  return null;
}

export function formatDurationLabel(sec: number): string {
  const s = Math.max(0, Math.round(sec));
  const hrs = Math.floor(s / 3600);
  const mins = Math.floor((s % 3600) / 60);
  const rem = s % 60;
  if (hrs > 0) {
    return `${hrs}:${String(mins).padStart(2, '0')}:${String(rem).padStart(2, '0')}`;
  }
  return `${mins}:${String(rem).padStart(2, '0')}`;
}

export function formatYtDlpTimestamp(sec: number): string {
  const clamped = Math.max(0, sec);
  const hrs = Math.floor(clamped / 3600);
  const mins = Math.floor((clamped % 3600) / 60);
  const rem = (clamped % 60).toFixed(2).padStart(5, '0');
  return `${String(hrs).padStart(2, '0')}:${String(mins).padStart(2, '0')}:${rem}`;
}

export function extractHeatmapPeaks(
  markers: FootageHeatmapMarker[],
  maxPeaks = 5
): Array<{ startSec: number; endSec: number; intensity: number; label: string }> {
  if (markers.length === 0) return [];
  const sorted = [...markers].sort((a, b) => b.intensity - a.intensity);
  const picked: FootageHeatmapMarker[] = [];
  for (const m of sorted) {
    if (picked.length >= maxPeaks) break;
    const tooClose = picked.some((p) => Math.abs(p.startSec - m.startSec) < Math.max(8, (m.endSec - m.startSec) * 1.5));
    if (!tooClose) picked.push(m);
  }
  return picked
    .sort((a, b) => a.startSec - b.startSec)
    .map((p, idx) => ({
      startSec: Math.round(p.startSec * 100) / 100,
      endSec: Math.round(p.endSec * 100) / 100,
      intensity: Math.round(p.intensity * 1000) / 1000,
      label: `Viral Peak #${idx + 1} (${Math.round(p.intensity * 100)}%)`,
    }));
}

/**
 * Search YouTube videos/shorts cleanly via `yt-dlp --flat-playlist --dump-json`.
 * Supports filter ('all' | 'short' | 'long'), pagination, and publish date metadata.
 */
export async function searchYouTubeFootage(opts: {
  query: string;
  filter?: 'all' | 'short' | 'long';
  limit?: number;
  page?: number;
}): Promise<{ query: string; filter: string; page: number; hasMore: boolean; results: FootageSearchResult[]; source: string }> {
  const query = opts.query.trim();
  if (!query) throw new Error('Search query is required');
  const filter = opts.filter ?? 'all';
  const limit = Math.max(1, Math.min(30, Number(opts.limit ?? 12)));
  const page = Math.max(1, Number(opts.page ?? 1));
  const fetchCount = Math.min(60, limit * page + (filter === 'all' ? 4 : 14));

  const ytdlp = findBin('yt-dlp');
  if (!ytdlp) {
    throw new Error('yt-dlp binary not found in PATH (/opt/homebrew/bin/yt-dlp)');
  }

  const searchTerm = filter === 'short' ? `${query} #shorts` : query;
  const { stdout } = await execFileAsync(
    ytdlp,
    ['--dump-json', '--flat-playlist', '--no-warnings', '--skip-download', `ytsearch${fetchCount}:${searchTerm}`],
    EXEC_OPTS
  );

  const lines = stdout
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter((l) => l.startsWith('{'));

  const parsed: FootageSearchResult[] = [];
  for (const line of lines) {
    try {
      const obj = JSON.parse(line) as Record<string, unknown>;
      const videoId = String(obj.id ?? '').trim();
      if (!videoId || videoId.length < 6) continue;
      const durationSec = Math.max(0, Number(obj.duration ?? 0));
      const isShort =
        durationSec > 0 && durationSec <= 65
          ? true
          : String(obj.url ?? obj.webpage_url ?? '').includes('/shorts/');
      if (filter === 'short' && !isShort) continue;
      if (filter === 'long' && (isShort || (durationSec > 0 && durationSec <= 65))) continue;

      const viewCount = Number(obj.view_count ?? 0);
      const viewCountText =
        viewCount >= 1_000_000
          ? `${(viewCount / 1_000_000).toFixed(1)}M views`
          : viewCount >= 1_000
            ? `${Math.round(viewCount / 1_000)}K views`
            : viewCount > 0
              ? `${viewCount} views`
              : undefined;

      const uploadDate = typeof obj.upload_date === 'string' && obj.upload_date.length === 8
        ? `${obj.upload_date.slice(0, 4)}-${obj.upload_date.slice(4, 6)}-${obj.upload_date.slice(6, 8)}`
        : typeof obj.release_timestamp === 'number'
          ? new Date(obj.release_timestamp * 1000).toISOString().slice(0, 10)
          : undefined;

      const thumbs = Array.isArray(obj.thumbnails) ? (obj.thumbnails as Array<{ url?: string }>) : [];
      const thumbnailUrl =
        thumbs[thumbs.length - 1]?.url ||
        (typeof obj.thumbnail === 'string' ? obj.thumbnail : `https://i.ytimg.com/vi/${videoId}/hqdefault.jpg`);

      parsed.push({
        videoId,
        title: String(obj.title ?? 'Untitled Video'),
        channel: String(obj.channel ?? obj.uploader ?? 'YouTube'),
        durationSec,
        durationLabel: formatDurationLabel(durationSec),
        viewCountText,
        publishedText: uploadDate,
        thumbnailUrl,
        url: `https://www.youtube.com/watch?v=${videoId}`,
        isShort,
      });
    } catch {
      // ignore malformed JSON line
    }
  }

  const startIdx = (page - 1) * limit;
  const pageResults = parsed.slice(startIdx, startIdx + limit);
  return {
    query,
    filter,
    page,
    hasMore: parsed.length > startIdx + limit,
    results: pageResults,
    source: 'yt-dlp',
  };
}

/**
 * Parse Most-Replayed `heatMarkerRenderer` entries from YouTube watch HTML / Innertube JSON.
 */
export function parseInnertubeHeatmapFromHtml(html: string): FootageHeatmapMarker[] {
  const markers: FootageHeatmapMarker[] = [];
  const regex =
    /"heatMarkerRenderer"\s*:\s*\{[^}]*"timeRangeStartMillis"\s*:\s*"?(\d+)"?[^}]*"markerDurationMillis"\s*:\s*"?(\d+)"?[^}]*"heatMarkerIntensityScoreNormalized"\s*:\s*"?([0-9.]+)"?/g;
  let m: RegExpExecArray | null;
  while ((m = regex.exec(html)) !== null) {
    const startSec = Number(m[1]) / 1000;
    const durSec = Math.max(0.5, Number(m[2]) / 1000);
    const intensity = Math.max(0, Math.min(1, Number(m[3])));
    markers.push({
      startSec: Math.round(startSec * 100) / 100,
      endSec: Math.round((startSec + durSec) * 100) / 100,
      intensity,
    });
  }
  return markers;
}

/**
 * Fetch and disk-cache YouTube Most-Replayed Heatmap for any video ID or URL.
 */
export async function fetchYouTubeHeatmap(
  videoIdOrUrl: string,
  cacheDir: string,
  opts?: { forceRefresh?: boolean; fetchImpl?: typeof fetch }
): Promise<FootageHeatmapData> {
  const videoId = extractYouTubeVideoId(videoIdOrUrl);
  if (!videoId) throw new Error(`Invalid YouTube video ID or URL: "${videoIdOrUrl}"`);

  const heatmapDir = path.join(cacheDir, 'heatmaps');
  fs.mkdirSync(heatmapDir, { recursive: true });
  const cacheFile = path.join(heatmapDir, `${videoId}.json`);

  if (!opts?.forceRefresh && fs.existsSync(cacheFile)) {
    try {
      const cached = JSON.parse(fs.readFileSync(cacheFile, 'utf8')) as FootageHeatmapData;
      return { ...cached, cached: true };
    } catch {
      // re-fetch if cache corrupted
    }
  }

  let markers: FootageHeatmapMarker[] = [];
  let durationSec = 0;
  let title = `YouTube ${videoId}`;
  let source: FootageHeatmapData['source'] = 'fallback';

  // 1. Try direct watch page Innertube heatMarkers extraction (fast, ~300ms)
  try {
    const fetchFn = opts?.fetchImpl ?? fetch;
    const res = await fetchFn(`https://www.youtube.com/watch?v=${videoId}`, {
      headers: {
        'User-Agent':
          'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36',
        'Accept-Language': 'en-US,en;q=0.9',
      },
      signal: AbortSignal.timeout(12_000),
    });
    if (res.ok) {
      const html = await res.text();
      const titleMatch = html.match(/<title>([^<]+)<\/title>/i);
      if (titleMatch) title = titleMatch[1]!.replace(/\s*-\s*YouTube\s*$/i, '').trim();
      const durMatch = html.match(/"lengthSeconds"\s*:\s*"(\d+)"/);
      if (durMatch) durationSec = Number(durMatch[1]);
      const parsed = parseInnertubeHeatmapFromHtml(html);
      if (parsed.length > 0) {
        markers = parsed;
        source = 'innertube';
      }
    }
  } catch {
    // fall through to yt-dlp
  }

  // 2. Fallback to yt-dlp metadata heatmap
  if (markers.length === 0) {
    const ytdlp = findBin('yt-dlp');
    if (ytdlp) {
      try {
        const { stdout } = await execFileAsync(
          ytdlp,
          ['--dump-single-json', '--skip-download', '--no-warnings', `https://www.youtube.com/watch?v=${videoId}`],
          { ...EXEC_OPTS, timeout: 25_000 }
        );
        const info = JSON.parse(stdout) as Record<string, unknown>;
        if (typeof info.title === 'string') title = info.title;
        if (typeof info.duration === 'number') durationSec = info.duration;
        if (Array.isArray(info.heatmap) && info.heatmap.length > 0) {
          markers = (info.heatmap as Array<{ start_time?: number; end_time?: number; value?: number }>).map((h) => ({
            startSec: Math.round(Number(h.start_time ?? 0) * 100) / 100,
            endSec: Math.round(Number(h.end_time ?? 0) * 100) / 100,
            intensity: Math.max(0, Math.min(1, Number(h.value ?? 0))),
          }));
          source = 'yt-dlp';
        }
      } catch {
        // fall through to deterministic baseline curve
      }
    }
  }

  // 3. Deterministic chapter/baseline intensity curve when video has no public Most-Replayed data
  if (markers.length === 0) {
    const total = Math.max(30, durationSec || 180);
    durationSec = total;
    const bins = 40;
    const step = total / bins;
    for (let i = 0; i < bins; i++) {
      const u = i / bins;
      const hookBump = Math.exp(-Math.pow((u - 0.08) / 0.07, 2)) * 0.88;
      const midBump = Math.exp(-Math.pow((u - 0.48) / 0.12, 2)) * 0.72;
      const climaxBump = Math.exp(-Math.pow((u - 0.82) / 0.09, 2)) * 0.94;
      const intensity = Math.max(0.12, Math.min(1, 0.22 + hookBump + midBump + climaxBump * 0.85));
      markers.push({
        startSec: Math.round(i * step * 100) / 100,
        endSec: Math.round((i + 1) * step * 100) / 100,
        intensity: Math.round(intensity * 1000) / 1000,
      });
    }
    source = 'fallback';
  }

  if (durationSec <= 0 && markers.length > 0) {
    durationSec = markers[markers.length - 1]!.endSec;
  }

  const data: FootageHeatmapData = {
    videoId,
    title,
    durationSec,
    markers,
    peaks: extractHeatmapPeaks(markers, 5),
    source,
    cached: false,
  };
  fs.writeFileSync(cacheFile, JSON.stringify(data, null, 2), 'utf8');
  return data;
}

export async function listYouTubeFormats(videoIdOrUrl: string): Promise<{
  videoId: string;
  title: string;
  durationSec: number;
  formats: FootageFormatItem[];
}> {
  const videoId = extractYouTubeVideoId(videoIdOrUrl);
  if (!videoId) throw new Error(`Invalid YouTube video ID or URL: "${videoIdOrUrl}"`);
  const ytdlp = findBin('yt-dlp');
  if (!ytdlp) throw new Error('yt-dlp binary not found');

  const { stdout } = await execFileAsync(
    ytdlp,
    ['-J', '--no-playlist', '--no-warnings', `https://www.youtube.com/watch?v=${videoId}`],
    { ...EXEC_OPTS, timeout: 30_000 }
  );
  const info = JSON.parse(stdout) as Record<string, unknown>;
  const rawFormats = Array.isArray(info.formats) ? (info.formats as Array<Record<string, unknown>>) : [];
  const byHeight = new Map<number, FootageFormatItem>();

  for (const f of rawFormats) {
    const h = Number(f.height ?? 0);
    if (!Number.isFinite(h) || h < 144) continue;
    const vcodec = String(f.vcodec ?? 'none');
    if (vcodec === 'none') continue;
    const ext = String(f.ext ?? 'mp4');
    const existing = byHeight.get(h);
    const prefer = !existing || (ext === 'mp4' && existing.ext !== 'mp4');
    if (prefer) {
      byHeight.set(h, {
        formatId: String(f.format_id ?? ''),
        ext,
        height: h,
        width: typeof f.width === 'number' ? f.width : undefined,
        fps: typeof f.fps === 'number' ? Math.round(f.fps) : undefined,
        vcodec,
        acodec: String(f.acodec ?? 'none'),
        filesizeApprox: typeof f.filesize === 'number' ? f.filesize : typeof f.filesize_approx === 'number' ? f.filesize_approx : undefined,
        label: `${h}p${typeof f.fps === 'number' && f.fps >= 50 ? Math.round(f.fps) : ''} (${ext.toUpperCase()})`,
      });
    }
  }

  const formats = Array.from(byHeight.values()).sort((a, b) => b.height - a.height);
  return {
    videoId,
    title: String(info.title ?? `YouTube ${videoId}`),
    durationSec: Number(info.duration ?? 0),
    formats,
  };
}

export type FootageJobListener = (event: string, data: unknown) => void;

export class FootageCutJobManager {
  private jobs = new Map<string, FootageCutJobRecord>();
  private listeners = new Map<string, Set<FootageJobListener>>();
  private activeProcs = new Map<string, ChildProcess>();

  constructor(private readonly outputBaseDir: string) {
    fs.mkdirSync(outputBaseDir, { recursive: true });
  }

  getJob(jobId: string): FootageCutJobRecord | null {
    return this.jobs.get(jobId) ?? null;
  }

  listJobs(): FootageCutJobRecord[] {
    return Array.from(this.jobs.values()).sort((a, b) => b.createdAt - a.createdAt);
  }

  subscribe(jobId: string, listener: FootageJobListener): () => void {
    let set = this.listeners.get(jobId);
    if (!set) {
      set = new Set();
      this.listeners.set(jobId, set);
    }
    set.add(listener);
    return () => {
      set?.delete(listener);
    };
  }

  private emit(jobId: string, event: string, data: unknown): void {
    const set = this.listeners.get(jobId);
    if (!set) return;
    for (const fn of set) {
      try {
        fn(event, data);
      } catch {
        // ignore closed listener
      }
    }
  }

  cancelJob(jobId: string): boolean {
    const job = this.jobs.get(jobId);
    if (!job) return false;
    job.status = 'cancelled';
    job.updatedAt = Date.now();
    const proc = this.activeProcs.get(jobId);
    if (proc) {
      try {
        proc.kill('SIGTERM');
      } catch {
        // ignore
      }
      this.activeProcs.delete(jobId);
    }
    this.emit(jobId, 'cancelled', job);
    return true;
  }

  /**
   * Queue batch partial-section cuts.
   * Supports YouTube URL/videoId via `yt-dlp --download-sections "*START-END"` (no full download)
   * AND local media path via FFmpeg `-ss/-to` fast stream/re-encode cut.
   */
  startCutJob(opts: {
    videoUrl: string;
    videoTitle?: string;
    localSourcePath?: string;
    ranges: FootageCutRange[];
    defaultQualityHeight?: number;
  }): FootageCutJobRecord {
    const ranges = opts.ranges.filter((r) => Number.isFinite(r.startSec) && Number.isFinite(r.endSec) && r.endSec > r.startSec);
    if (ranges.length === 0) throw new Error('At least one valid In/Out range (endSec > startSec) is required');

    const videoId = extractYouTubeVideoId(opts.videoUrl) ?? `local_${Date.now().toString(36)}`;
    const jobId = `fcut_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`;
    const now = Date.now();
    const job: FootageCutJobRecord = {
      id: jobId,
      videoId,
      videoUrl: opts.videoUrl,
      videoTitle: opts.videoTitle || `Footage ${videoId}`,
      status: 'queued',
      progressPct: 0,
      completedCuts: 0,
      totalCuts: ranges.length,
      cuts: [],
      createdAt: now,
      updatedAt: now,
    };
    this.jobs.set(jobId, job);

    void this.runJob(job, ranges, opts.localSourcePath, opts.defaultQualityHeight ?? 1080);
    return job;
  }

  private async runJob(
    job: FootageCutJobRecord,
    ranges: FootageCutRange[],
    localSourcePath: string | undefined,
    defaultHeight: number
  ): Promise<void> {
    job.status = 'running';
    job.updatedAt = Date.now();
    this.emit(job.id, 'progress', job);

    const isCancelled = (): boolean => (job.status as string) === 'cancelled';
    const jobDir = path.join(this.outputBaseDir, job.id);
    fs.mkdirSync(jobDir, { recursive: true });

    try {
      for (let i = 0; i < ranges.length; i++) {
        if (isCancelled()) return;
        const range = ranges[i]!;
        const cutId = range.id || `cut_${i + 1}`;
        const safeLabel = (range.label || `Cut_${i + 1}`).replace(/[^a-zA-Z0-9_-]/g, '_').slice(0, 48);
        const outPath = path.join(jobDir, `${String(i + 1).padStart(2, '0')}_${safeLabel}.mp4`);
        const qualityHeight = Math.max(360, Math.min(2160, Number(range.qualityHeight ?? defaultHeight)));

        if (localSourcePath && fs.existsSync(localSourcePath)) {
          await this.cutLocalWithFfmpeg(job.id, localSourcePath, range.startSec, range.endSec, outPath);
        } else {
          await this.cutYouTubeSectionWithYtDlp(job.id, job.videoUrl, range.startSec, range.endSec, qualityHeight, outPath);
        }

        if (isCancelled()) return;
        const stat = fs.statSync(outPath);
        const probed = await probeMedia(outPath, cutId).catch(() => null);
        const artifact: FootageCutArtifact = {
          cutId,
          videoId: job.videoId,
          label: range.label || `Cut ${i + 1} (${formatDurationLabel(range.startSec)}–${formatDurationLabel(range.endSec)})`,
          startSec: range.startSec,
          endSec: range.endSec,
          durationSec: probed ? probed.durationUs / US_PER_SEC : Math.max(0.1, range.endSec - range.startSec),
          filePath: outPath,
          fileSizeBytes: stat.size,
          width: probed?.width || 1920,
          height: probed?.height || qualityHeight,
        };
        job.cuts.push(artifact);
        job.completedCuts = i + 1;
        job.progressPct = Math.round(((i + 1) / ranges.length) * 100);
        job.updatedAt = Date.now();
        this.emit(job.id, 'cut_done', { job, cut: artifact });
        this.emit(job.id, 'progress', job);
      }

      if (!isCancelled()) {
        job.status = 'done';
        job.progressPct = 100;
        job.updatedAt = Date.now();
        this.emit(job.id, 'done', job);
      }
    } catch (err) {
      if (!isCancelled()) {
        job.status = 'error';
        job.error = err instanceof Error ? err.message : String(err);
        job.updatedAt = Date.now();
        this.emit(job.id, 'error', job);
      }
    } finally {
      this.activeProcs.delete(job.id);
    }
  }

  private cutLocalWithFfmpeg(
    jobId: string,
    srcPath: string,
    startSec: number,
    endSec: number,
    outPath: string
  ): Promise<void> {
    return new Promise((resolve, reject) => {
      const dur = Math.max(0.1, endSec - startSec);
      const args = [
        '-y',
        '-v',
        'error',
        '-ss',
        String(Math.max(0, startSec)),
        '-i',
        srcPath,
        '-t',
        String(dur),
        '-c:v',
        'libx264',
        '-preset',
        'veryfast',
        '-crf',
        '20',
        '-c:a',
        'aac',
        '-b:a',
        '160k',
        '-movflags',
        '+faststart',
        outPath,
      ];
      const proc = spawn('ffmpeg', args, { stdio: ['ignore', 'ignore', 'pipe'] });
      this.activeProcs.set(jobId, proc);
      let stderr = '';
      proc.stderr.on('data', (d: Buffer) => {
        stderr += d.toString('utf8');
      });
      proc.on('error', reject);
      proc.on('close', (code) => {
        if (code === 0 && fs.existsSync(outPath)) resolve();
        else reject(new Error(`FFmpeg cut failed (code ${code}): ${stderr.slice(0, 240)}`));
      });
    });
  }

  private cutYouTubeSectionWithYtDlp(
    jobId: string,
    videoUrl: string,
    startSec: number,
    endSec: number,
    qualityHeight: number,
    outPath: string
  ): Promise<void> {
    return new Promise((resolve, reject) => {
      const ytdlp = findBin('yt-dlp');
      if (!ytdlp) {
        reject(new Error('yt-dlp not found'));
        return;
      }
      const sectionSpec = `*${formatYtDlpTimestamp(startSec)}-${formatYtDlpTimestamp(endSec)}`;
      const fmt = `bestvideo[height<=${qualityHeight}][ext=mp4]+bestaudio[ext=m4a]/bestvideo[height<=${qualityHeight}]+bestaudio/best[height<=${qualityHeight}]/best`;
      const args = [
        '--no-playlist',
        '--no-warnings',
        '--download-sections',
        sectionSpec,
        '--force-keyframes-at-cuts',
        '-f',
        fmt,
        '--merge-output-format',
        'mp4',
        '-o',
        outPath,
        videoUrl,
      ];
      const proc = spawn(ytdlp, args, { stdio: ['ignore', 'pipe', 'pipe'] });
      this.activeProcs.set(jobId, proc);
      let stderr = '';
      proc.stderr.on('data', (d: Buffer) => {
        stderr += d.toString('utf8');
      });
      proc.on('error', reject);
      proc.on('close', (code) => {
        if (code === 0 && fs.existsSync(outPath)) {
          resolve();
        } else {
          reject(new Error(`yt-dlp partial cut failed (code ${code}): ${stderr.slice(0, 280)}`));
        }
      });
    });
  }

  findCutArtifact(cutId: string): FootageCutArtifact | null {
    for (const job of this.jobs.values()) {
      const hit = job.cuts.find((c) => c.cutId === cutId);
      if (hit) return hit;
    }
    return null;
  }

  buildCutsZipBuffer(jobId: string): { filename: string; buffer: Buffer } {
    const job = this.jobs.get(jobId);
    if (!job) throw new Error(`Footage cut job not found: ${jobId}`);
    if (job.cuts.length === 0) throw new Error('No completed cuts to export');
    const entries: Array<{ name: string; data: Buffer | string }> = [
      {
        name: 'manifest.json',
        data: JSON.stringify(
          {
            jobId: job.id,
            videoId: job.videoId,
            videoTitle: job.videoTitle,
            videoUrl: job.videoUrl,
            exportedAt: new Date().toISOString(),
            cuts: job.cuts.map((c) => ({
              cutId: c.cutId,
              label: c.label,
              startSec: c.startSec,
              endSec: c.endSec,
              durationSec: c.durationSec,
              file: path.basename(c.filePath),
            })),
          },
          null,
          2
        ),
      },
    ];
    for (const c of job.cuts) {
      if (fs.existsSync(c.filePath)) {
        entries.push({
          name: `cuts/${path.basename(c.filePath)}`,
          data: fs.readFileSync(c.filePath),
        });
      }
    }
    const safeName = job.videoTitle.replace(/[^a-zA-Z0-9_-]/g, '_').slice(0, 40) || job.videoId;
    return {
      filename: `${safeName}_cuts.zip`,
      buffer: createZipBuffer(entries),
    };
  }
}

export async function addFootageCutsToProject(
  project: Project,
  cuts: FootageCutArtifact[],
  registerAsset?: (asset: MediaAsset) => void
): Promise<{ project: Project; addedClipIds: string[]; addedAssetIds: string[] }> {
  const next = structuredClone(project);
  const mainTrack = next.tracks.find((t) => t.type === 'video' && t.isMain) ?? next.tracks.find((t) => t.type === 'video') ?? next.tracks[0]!;
  let cursorUs = 0;
  for (const c of Object.values(next.clips)) {
    if (c.trackId === mainTrack.id) {
      cursorUs = Math.max(cursorUs, c.timelineStartUs + c.durationUs);
    }
  }

  const addedClipIds: string[] = [];
  const addedAssetIds: string[] = [];

  for (const cut of cuts) {
    if (!fs.existsSync(cut.filePath)) continue;
    const assetId = `ftg_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`;
    const asset = await probeMedia(cut.filePath, assetId);
    asset.name = cut.label;
    next.assets[asset.id] = asset;
    registerAsset?.(asset);
    addedAssetIds.push(asset.id);

    const clipId = `clip_ftg_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`;
    const durUs = Math.max(100_000, asset.durationUs || Math.round(cut.durationSec * US_PER_SEC));
    next.clips[clipId] = {
      id: clipId,
      trackId: mainTrack.id,
      assetId: asset.id,
      kind: 'video',
      name: cut.label,
      timelineStartUs: cursorUs,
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
    addedClipIds.push(clipId);
    cursorUs += durUs;
  }

  return { project: next, addedClipIds, addedAssetIds };
}
