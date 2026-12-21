// language: TypeScript, file: packages/engine/src/export-cache-v12.ts, runtime: Node.js 22+, target: T-CapCut Engine v12
import { spawn } from 'node:child_process';
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import type { Project } from '@t-capcut/schema';
import type { ProjectDatabase } from './db.js';
import { createZipBuffer, unzipBufferToMap } from './zip.js';

export type OverlayCacheKind = 'text' | 'filter' | 'sticker';

function sanitizeHash(raw: string): string {
  const cleaned = raw.trim().toLowerCase().replace(/[^a-z0-9_-]/g, '');
  if (!cleaned || cleaned.length < 6 || cleaned.length > 128) {
    throw new Error(`Invalid content hash: "${raw}"`);
  }
  return cleaned;
}

export function canonicalWaveformKey(rawSourceKey: string): string {
  const base = path.basename(rawSourceKey.split('?')[0] ?? rawSourceKey);
  const stripped = base.replace(/(_proxy|\.proxy)(?=\.[^.]+$)/i, '');
  return crypto.createHash('sha1').update(stripped).digest('hex').slice(0, 20);
}

/**
 * Smart Content-Hash Export Cache (GL Seams + Cropped-Band Text/Filter/Sticker PNGs)
 * and 3-Tier Waveform Disk Cache.
 */
export class ExportContentCacheManager {
  readonly baseDir: string;
  readonly glSeamDir: string;
  readonly textDir: string;
  readonly filterDir: string;
  readonly stickerDir: string;
  readonly waveformDir: string;

  constructor(cacheDir: string, private readonly db?: ProjectDatabase) {
    this.baseDir = path.join(cacheDir, 'v12-export');
    this.glSeamDir = path.join(this.baseDir, 'gl-seams');
    this.textDir = path.join(this.baseDir, 'text-overlays');
    this.filterDir = path.join(this.baseDir, 'filter-overlays');
    this.stickerDir = path.join(this.baseDir, 'stickers');
    this.waveformDir = path.join(cacheDir, 'waveforms-v12');
    [this.glSeamDir, this.textDir, this.filterDir, this.stickerDir, this.waveformDir].forEach((d) =>
      fs.mkdirSync(d, { recursive: true })
    );
  }

  private dirForKind(kind: OverlayCacheKind): string {
    if (kind === 'text') return this.textDir;
    if (kind === 'filter') return this.filterDir;
    return this.stickerDir;
  }

  checkGlSeamBatch(hashes: string[]): { hits: string[]; misses: string[]; paths: Record<string, string> } {
    const hits: string[] = [];
    const misses: string[] = [];
    const paths: Record<string, string> = {};
    for (const raw of hashes) {
      const h = sanitizeHash(raw);
      const mp4 = path.join(this.glSeamDir, `${h}.mp4`);
      const bin = path.join(this.glSeamDir, `${h}.bin`);
      if (fs.existsSync(mp4) && fs.statSync(mp4).size > 0) {
        hits.push(h);
        paths[h] = mp4;
      } else if (fs.existsSync(bin) && fs.statSync(bin).size > 0) {
        hits.push(h);
        paths[h] = bin;
      } else {
        misses.push(h);
      }
    }
    return { hits, misses, paths };
  }

  async storeGlSeamBinary(opts: {
    hash: string;
    codec: 'h264-annexb' | 'mjpeg' | 'mp4';
    fps?: number;
    width?: number;
    height?: number;
    payload: Buffer;
  }): Promise<{ hash: string; filePath: string; bytes: number; muxedMp4: boolean }> {
    const h = sanitizeHash(opts.hash);
    if (!opts.payload || opts.payload.length === 0) {
      throw new Error('Empty GL seam binary payload');
    }
    const fps = Math.max(1, Math.min(120, Number(opts.fps ?? 30)));
    const mp4Path = path.join(this.glSeamDir, `${h}.mp4`);

    if (opts.codec === 'mp4') {
      fs.writeFileSync(mp4Path, opts.payload);
      this.db?.putCacheEntry(`glseam:${h}`, 'gl-seam', mp4Path);
      return { hash: h, filePath: mp4Path, bytes: opts.payload.length, muxedMp4: true };
    }

    // Attempt zero-reencode Annex-B H.264 remux (or MJPEG -> H.264) into cached MP4 seam
    const muxed = await new Promise<boolean>((resolve) => {
      const args =
        opts.codec === 'h264-annexb'
          ? ['-y', '-v', 'error', '-f', 'h264', '-r', String(fps), '-i', 'pipe:0', '-c:v', 'copy', '-movflags', '+faststart', mp4Path]
          : ['-y', '-v', 'error', '-f', 'mjpeg', '-r', String(fps), '-i', 'pipe:0', '-c:v', 'libx264', '-preset', 'veryfast', '-crf', '18', '-pix_fmt', 'yuv420p', '-movflags', '+faststart', mp4Path];
      const proc = spawn('ffmpeg', args, { stdio: ['pipe', 'ignore', 'ignore'] });
      proc.on('error', () => resolve(false));
      proc.on('close', (code) => resolve(code === 0 && fs.existsSync(mp4Path) && fs.statSync(mp4Path).size > 256));
      proc.stdin.on('error', () => {
        // ignore broken pipe on synthetic non-H264 payloads
      });
      proc.stdin.end(opts.payload);
    });

    if (muxed) {
      const bytes = fs.statSync(mp4Path).size;
      this.db?.putCacheEntry(`glseam:${h}`, 'gl-seam', mp4Path);
      return { hash: h, filePath: mp4Path, bytes, muxedMp4: true };
    }

    // Preserve raw cached binary stream with metadata if FFmpeg couldn't parse raw payload (e.g. partial probe)
    const binPath = path.join(this.glSeamDir, `${h}.bin`);
    fs.writeFileSync(binPath, opts.payload);
    this.db?.putCacheEntry(`glseam:${h}`, 'gl-seam', binPath);
    return { hash: h, filePath: binPath, bytes: opts.payload.length, muxedMp4: false };
  }

  checkOverlayBatch(
    kind: OverlayCacheKind,
    hashes: string[]
  ): { kind: OverlayCacheKind; hits: string[]; misses: string[]; paths: Record<string, string> } {
    const dir = this.dirForKind(kind);
    const hits: string[] = [];
    const misses: string[] = [];
    const paths: Record<string, string> = {};
    for (const raw of hashes) {
      const h = sanitizeHash(raw);
      const pngPath = path.join(dir, `${h}.png`);
      if (fs.existsSync(pngPath) && fs.statSync(pngPath).size > 0) {
        hits.push(h);
        paths[h] = pngPath;
      } else {
        misses.push(h);
      }
    }
    return { kind, hits, misses, paths };
  }

  storeOverlayPngBatch(
    kind: OverlayCacheKind,
    items: Array<{ hash: string; pngBase64: string; x?: number; y?: number; width?: number; height?: number }>
  ): { kind: OverlayCacheKind; storedCount: number; paths: Record<string, string> } {
    const dir = this.dirForKind(kind);
    const paths: Record<string, string> = {};
    let storedCount = 0;

    for (const item of items) {
      const h = sanitizeHash(item.hash);
      const rawB64 = item.pngBase64.replace(/^data:image\/\w+;base64,/, '');
      const buf = Buffer.from(rawB64, 'base64');
      if (buf.length === 0) continue;
      const pngPath = path.join(dir, `${h}.png`);
      fs.writeFileSync(pngPath, buf);
      if (item.x !== undefined || item.y !== undefined || item.width !== undefined || item.height !== undefined) {
        fs.writeFileSync(
          path.join(dir, `${h}.meta.json`),
          JSON.stringify({ x: item.x ?? 0, y: item.y ?? 0, width: item.width ?? 0, height: item.height ?? 0 }),
          'utf8'
        );
      }
      this.db?.putCacheEntry(`${kind}:${h}`, `${kind}-overlay`, pngPath);
      paths[h] = pngPath;
      storedCount++;
    }

    return { kind, storedCount, paths };
  }

  getWaveformCache(projectId: string, sourceKey: string): { hit: boolean; key: string; peaks: number[] | null; sampleRate?: number } {
    const safeProj = projectId.replace(/[^a-zA-Z0-9_-]/g, '_');
    const key = canonicalWaveformKey(sourceKey);
    const p = path.join(this.waveformDir, safeProj, `${key}.json`);
    if (!fs.existsSync(p)) return { hit: false, key, peaks: null };
    try {
      const parsed = JSON.parse(fs.readFileSync(p, 'utf8')) as { peaks: number[]; sampleRate?: number };
      return { hit: true, key, peaks: parsed.peaks, sampleRate: parsed.sampleRate };
    } catch {
      return { hit: false, key, peaks: null };
    }
  }

  saveWaveformCache(projectId: string, sourceKey: string, peaks: number[], sampleRate = 48000): { ok: boolean; key: string; count: number } {
    const safeProj = projectId.replace(/[^a-zA-Z0-9_-]/g, '_');
    const key = canonicalWaveformKey(sourceKey);
    const dir = path.join(this.waveformDir, safeProj);
    fs.mkdirSync(dir, { recursive: true });
    fs.writeFileSync(
      path.join(dir, `${key}.json`),
      JSON.stringify({ key, sourceKey, sampleRate, updatedAt: Date.now(), peaks }),
      'utf8'
    );
    return { ok: true, key, count: peaks.length };
  }

  getStats(): {
    glSeams: { count: number; bytes: number };
    textOverlays: { count: number; bytes: number };
    filterOverlays: { count: number; bytes: number };
    stickers: { count: number; bytes: number };
    waveforms: { count: number; bytes: number };
    totalBytes: number;
  } {
    const scan = (dir: string, extFilter?: string) => {
      let count = 0;
      let bytes = 0;
      if (!fs.existsSync(dir)) return { count, bytes };
      const walk = (cur: string) => {
        for (const ent of fs.readdirSync(cur, { withFileTypes: true })) {
          const full = path.join(cur, ent.name);
          if (ent.isDirectory()) walk(full);
          else if (!extFilter || ent.name.endsWith(extFilter)) {
            count++;
            bytes += fs.statSync(full).size;
          }
        }
      };
      walk(dir);
      return { count, bytes };
    };
    const glSeams = scan(this.glSeamDir);
    const textOverlays = scan(this.textDir, '.png');
    const filterOverlays = scan(this.filterDir, '.png');
    const stickers = scan(this.stickerDir, '.png');
    const waveforms = scan(this.waveformDir, '.json');
    return {
      glSeams,
      textOverlays,
      filterOverlays,
      stickers,
      waveforms,
      totalBytes: glSeams.bytes + textOverlays.bytes + filterOverlays.bytes + stickers.bytes + waveforms.bytes,
    };
  }

  clearAll(): { clearedBytes: number } {
    const before = this.getStats().totalBytes;
    for (const d of [this.glSeamDir, this.textDir, this.filterDir, this.stickerDir]) {
      fs.rmSync(d, { recursive: true, force: true });
      fs.mkdirSync(d, { recursive: true });
    }
    return { clearedBytes: before };
  }
}

/**
 * Self-contained Project Archive `.zip` Export:
 * Bundles `project.json` + all referenced local media files & `.cube` LUTs into a portable ZIP.
 */
export function exportProjectArchiveZip(
  project: Project,
  opts?: { includeMedia?: boolean; maxMediaBytes?: number }
): { filename: string; buffer: Buffer; bundledFiles: number; skippedMedia: string[]; totalBytes: number } {
  const includeMedia = opts?.includeMedia !== false;
  const maxMediaBytes = opts?.maxMediaBytes ?? 500 * 1024 * 1024;
  const cloned = structuredClone(project);
  const entries: Array<{ name: string; data: Buffer | string }> = [];
  const skippedMedia: string[] = [];
  let mediaBytesAcc = 0;
  let bundledFiles = 0;

  if (includeMedia) {
    for (const asset of Object.values(cloned.assets)) {
      if (!asset.sourcePath || !fs.existsSync(asset.sourcePath)) {
        skippedMedia.push(asset.name);
        continue;
      }
      const stat = fs.statSync(asset.sourcePath);
      if (mediaBytesAcc + stat.size > maxMediaBytes) {
        skippedMedia.push(`${asset.name} (exceeds archive budget)`);
        continue;
      }
      const safeBase = path.basename(asset.sourcePath).replace(/[^a-zA-Z0-9._-]/g, '_');
      const rel = `media/${asset.id}_${safeBase}`;
      entries.push({ name: rel, data: fs.readFileSync(asset.sourcePath) });
      asset.sourcePath = `archive://${rel}`;
      asset.proxyPath = null;
      asset.thumbnailStripPath = null;
      asset.waveformPath = null;
      mediaBytesAcc += stat.size;
      bundledFiles++;
    }
  }

  if (cloned.luts) {
    for (const lut of Object.values(cloned.luts)) {
      if (lut.filePath && fs.existsSync(lut.filePath)) {
        const rel = `luts/${lut.id}.cube`;
        entries.push({ name: rel, data: fs.readFileSync(lut.filePath) });
        lut.filePath = `archive://${rel}`;
        bundledFiles++;
      }
    }
  }

  entries.unshift(
    {
      name: 'archive-manifest.json',
      data: JSON.stringify(
        {
          format: 't-capcut-project-archive',
          version: '12.0.0',
          projectId: project.id,
          projectName: project.name,
          exportedAt: new Date().toISOString(),
          bundledFiles,
          skippedMedia,
        },
        null,
        2
      ),
    },
    {
      name: 'project.json',
      data: JSON.stringify(cloned, null, 2),
    }
  );

  const buffer = createZipBuffer(entries);
  const safeName = project.name.replace(/[^a-zA-Z0-9_-]/g, '_').slice(0, 48) || project.id;
  return {
    filename: `${safeName}_archive.zip`,
    buffer,
    bundledFiles,
    skippedMedia,
    totalBytes: buffer.length,
  };
}

/**
 * Self-contained Project Archive `.zip` Import:
 * Unpacks `project.json` + media/LUT assets cleanly into `<mediaDir>/archives/<newId>` and remaps paths.
 */
export function importProjectArchiveZip(
  zipBuffer: Buffer,
  opts: { mediaDir: string; lutsDir: string; newProjectId?: string; newName?: string }
): { project: Project; extractedFiles: number } {
  const fileMap = unzipBufferToMap(zipBuffer);
  const projectBuf = fileMap.get('project.json');
  if (!projectBuf) {
    throw new Error('Archive ZIP is missing project.json');
  }
  const project = JSON.parse(projectBuf.toString('utf8')) as Project;
  const projectId = opts.newProjectId?.trim() || `proj_imp_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`;
  project.id = projectId;
  if (opts.newName?.trim()) project.name = opts.newName.trim();
  project.updatedAt = Date.now();

  const extractMediaDir = path.join(opts.mediaDir, 'archives', projectId);
  fs.mkdirSync(extractMediaDir, { recursive: true });
  fs.mkdirSync(opts.lutsDir, { recursive: true });
  let extractedFiles = 0;

  for (const asset of Object.values(project.assets ?? {})) {
    if (typeof asset.sourcePath === 'string' && asset.sourcePath.startsWith('archive://')) {
      const rel = asset.sourcePath.slice('archive://'.length);
      const data = fileMap.get(rel);
      if (data) {
        const outPath = path.join(extractMediaDir, path.basename(rel));
        fs.writeFileSync(outPath, data);
        asset.sourcePath = outPath;
        extractedFiles++;
      }
    }
  }

  for (const lut of Object.values(project.luts ?? {})) {
    if (typeof lut.filePath === 'string' && lut.filePath.startsWith('archive://')) {
      const rel = lut.filePath.slice('archive://'.length);
      const data = fileMap.get(rel);
      if (data) {
        const outPath = path.join(opts.lutsDir, `${projectId}_${path.basename(rel)}`);
        fs.writeFileSync(outPath, data);
        lut.filePath = outPath;
        extractedFiles++;
      }
    }
  }

  return { project, extractedFiles };
}
