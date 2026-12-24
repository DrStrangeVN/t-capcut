import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import zlib from 'node:zlib';
import type { VideoTemplatePreset, TemplateCategory } from '@t-capcut/presets';

export interface SyncedLocalLut {
  id: string;
  title: string;
  filename: string;
  filePath: string;
  size: number;
  previewGradient: string;
  sourcePath: string;
}

export interface LocalCapCutVaultSyncResult {
  scannedDirs: string[];
  syncedLuts: SyncedLocalLut[];
  skippedExistingLuts: number;
  foundLocalFonts: number;
  foundLocalWordArts: number;
  foundLocalDrafts: number;
}

interface DecodedPng {
  width: number;
  height: number;
  bpp: number;
  data: Buffer;
}

function decodePngRgb(buf: Buffer): DecodedPng | null {
  if (buf.length < 24 || buf.readUInt32BE(0) !== 0x89504e47 || buf.readUInt32BE(4) !== 0x0d0a1a0a) {
    return null;
  }
  let pos = 8;
  let width = 0;
  let height = 0;
  let bitDepth = 0;
  let colorType = 0;
  const idatChunks: Buffer[] = [];
  while (pos + 8 <= buf.length) {
    const len = buf.readUInt32BE(pos);
    const type = buf.subarray(pos + 4, pos + 8).toString('ascii');
    const body = buf.subarray(pos + 8, pos + 8 + len);
    pos += 12 + len;
    if (type === 'IHDR') {
      width = body.readUInt32BE(0);
      height = body.readUInt32BE(4);
      bitDepth = body[8] ?? 0;
      colorType = body[9] ?? 0;
    } else if (type === 'IDAT') {
      idatChunks.push(body);
    } else if (type === 'IEND') {
      break;
    }
  }
  if (bitDepth !== 8 || (colorType !== 2 && colorType !== 6)) return null;
  const bpp = colorType === 6 ? 4 : 3;
  let raw: Buffer;
  try {
    raw = zlib.inflateSync(Buffer.concat(idatChunks));
  } catch {
    return null;
  }
  const stride = width * bpp;
  if (raw.length < height * (stride + 1)) return null;
  const out = Buffer.allocUnsafe(height * stride);
  for (let y = 0; y < height; y++) {
    const rowStart = y * (stride + 1);
    const ft = raw[rowStart] ?? 0;
    const off = y * stride;
    for (let i = 0; i < stride; i++) {
      const x = raw[rowStart + 1 + i] ?? 0;
      const a = i >= bpp ? (out[off + i - bpp] ?? 0) : 0;
      const b = y > 0 ? (out[off - stride + i] ?? 0) : 0;
      const c = y > 0 && i >= bpp ? (out[off - stride + i - bpp] ?? 0) : 0;
      let val = x;
      if (ft === 1) val = (x + a) & 255;
      else if (ft === 2) val = (x + b) & 255;
      else if (ft === 3) val = (x + ((a + b) >> 1)) & 255;
      else if (ft === 4) {
        const p = a + b - c;
        const pa = Math.abs(p - a);
        const pb = Math.abs(p - b);
        const pc = Math.abs(p - c);
        const pr = pa <= pb && pa <= pc ? a : pb <= pc ? b : c;
        val = (x + pr) & 255;
      }
      out[off + i] = val;
    }
  }
  return { width, height, bpp, data: out };
}

function isValid512Lut(png: DecodedPng | null): png is DecodedPng {
  if (!png || png.width !== 512 || png.height !== 512) return false;
  const px = (x: number, y: number): [number, number, number] => {
    const idx = (y * 512 + x) * png.bpp;
    return [png.data[idx] ?? 0, png.data[idx + 1] ?? 0, png.data[idx + 2] ?? 0];
  };
  const blk = px(0, 0);
  const red = px(63, 0);
  const grn = px(0, 63);
  const blu = px(448, 448);
  const wht = px(511, 511);
  const blkL = blk[0] + blk[1] + blk[2];
  const whtL = wht[0] + wht[1] + wht[2];
  const redDiff = Math.abs(red[0] - blk[0]) + Math.abs(red[1] - blk[1]) + Math.abs(red[2] - blk[2]);
  const grnDiff = Math.abs(grn[0] - blk[0]) + Math.abs(grn[1] - blk[1]) + Math.abs(grn[2] - blk[2]);
  const bluDiff = Math.abs(blu[0] - blk[0]) + Math.abs(blu[1] - blk[1]) + Math.abs(blu[2] - blk[2]);
  return whtL > blkL + 120 && redDiff >= 35 && grnDiff >= 35 && bluDiff >= 25;
}

function sample512LutTrilinear(png: DecodedPng, rn: number, gn: number, bn: number): [number, number, number] {
  const rPos = Math.max(0, Math.min(63, rn * 63));
  const gPos = Math.max(0, Math.min(63, gn * 63));
  const bPos = Math.max(0, Math.min(63, bn * 63));
  const r0 = Math.floor(rPos);
  const r1 = Math.min(63, r0 + 1);
  const fr = rPos - r0;
  const g0 = Math.floor(gPos);
  const g1 = Math.min(63, g0 + 1);
  const fg = gPos - g0;
  const b0 = Math.floor(bPos);
  const b1 = Math.min(63, b0 + 1);
  const fb = bPos - b0;

  const get = (r: number, g: number, b: number): [number, number, number] => {
    const tx = b & 7;
    const ty = b >> 3;
    const x = tx * 64 + r;
    const y = ty * 64 + g;
    const idx = (y * 512 + x) * png.bpp;
    return [(png.data[idx] ?? 0) / 255, (png.data[idx + 1] ?? 0) / 255, (png.data[idx + 2] ?? 0) / 255];
  };

  const c000 = get(r0, g0, b0);
  const c100 = get(r1, g0, b0);
  const c010 = get(r0, g1, b0);
  const c110 = get(r1, g1, b0);
  const c001 = get(r0, g0, b1);
  const c101 = get(r1, g0, b1);
  const c011 = get(r0, g1, b1);
  const c111 = get(r1, g1, b1);

  const out: [number, number, number] = [0, 0, 0];
  for (let ch = 0; ch < 3; ch++) {
    const c00 = c000[ch]! * (1 - fr) + c100[ch]! * fr;
    const c10 = c010[ch]! * (1 - fr) + c110[ch]! * fr;
    const c01 = c001[ch]! * (1 - fr) + c101[ch]! * fr;
    const c11 = c011[ch]! * (1 - fr) + c111[ch]! * fr;
    const c0 = c00 * (1 - fg) + c10 * fg;
    const c1 = c01 * (1 - fg) + c11 * fg;
    out[ch] = c0 * (1 - fb) + c1 * fb;
  }
  return out;
}

export function convertCapCut512PngToCube(
  pngBuffer: Buffer,
  title: string
): { cubeText: string; previewGradient: string; size: number } | null {
  const png = decodePngRgb(pngBuffer);
  if (!isValid512Lut(png)) return null;
  const N = 17;
  const lines = [
    `TITLE "${title.replace(/"/g, "'")}"`,
    `LUT_3D_SIZE ${N}`,
    'DOMAIN_MIN 0.0 0.0 0.0',
    'DOMAIN_MAX 1.0 1.0 1.0',
  ];
  for (let b = 0; b < N; b++) {
    const bn = b / (N - 1);
    for (let g = 0; g < N; g++) {
      const gn = g / (N - 1);
      for (let r = 0; r < N; r++) {
        const rn = r / (N - 1);
        const [or, og, ob] = sample512LutTrilinear(png, rn, gn, bn);
        lines.push(`${or.toFixed(5)} ${og.toFixed(5)} ${ob.toFixed(5)}`);
      }
    }
  }
  const shadow = sample512LutTrilinear(png, 0.16, 0.2, 0.28);
  const hi = sample512LutTrilinear(png, 0.86, 0.72, 0.56);
  const toHex = (rgb: [number, number, number]) =>
    '#' + rgb.map((v) => Math.max(0, Math.min(255, Math.round(v * 255))).toString(16).padStart(2, '0')).join('');
  return {
    cubeText: `${lines.join('\n')}\n`,
    previewGradient: `linear-gradient(135deg, ${toHex(shadow)}, ${toHex(hi)})`,
    size: N,
  };
}

function walkBounded(rootDir: string, maxDepth: number, maxFiles: number): string[] {
  const out: string[] = [];
  const stack: Array<{ dir: string; depth: number }> = [{ dir: rootDir, depth: 0 }];
  while (stack.length > 0 && out.length < maxFiles) {
    const cur = stack.pop()!;
    let entries: fs.Dirent[];
    try {
      entries = fs.readdirSync(cur.dir, { withFileTypes: true });
    } catch {
      continue;
    }
    for (const ent of entries) {
      if (out.length >= maxFiles) break;
      const full = path.join(cur.dir, ent.name);
      if (ent.isDirectory()) {
        if (cur.depth < maxDepth && ent.name !== '__MACOSX') {
          stack.push({ dir: full, depth: cur.depth + 1 });
        }
      } else if (ent.isFile()) {
        out.push(full);
      }
    }
  }
  return out;
}

export function scanAndSyncLocalCapCutVault(opts: {
  dataDir: string;
  customDir?: string;
  maxNewLuts?: number;
}): LocalCapCutVaultSyncResult {
  const home = os.homedir();
  const candidates = [
    ...(opts.customDir ? [opts.customDir.replace(/^~(?=\/|$)/, home)] : []),
    path.join(home, 'Movies', 'CapCut', 'User Data', 'Cache', 'effect'),
    path.join(home, 'Movies', 'CapCut', 'User Data', 'Cache', 'AITextTemplate', 'Resource'),
    path.join(
      home,
      'Library',
      'Containers',
      'com.lemon.lvoverseas',
      'Data',
      'Movies',
      'CapCut',
      'User Data',
      'Cache',
      'effect'
    ),
    path.join(home, 'Movies', 'JianyingPro', 'User Data', 'Cache', 'effect'),
  ];

  const scannedDirs = candidates.filter((d) => {
    try {
      return fs.existsSync(d) && fs.statSync(d).isDirectory();
    } catch {
      return false;
    }
  });

  const outLutsDir = path.join(opts.dataDir, 'luts');
  fs.mkdirSync(outLutsDir, { recursive: true });

  const syncedLuts: SyncedLocalLut[] = [];
  let skippedExistingLuts = 0;
  let foundLocalFonts = 0;
  let foundLocalWordArts = 0;
  const maxNewLuts = opts.maxNewLuts ?? 80;

  for (const dir of scannedDirs) {
    const files = walkBounded(dir, 5, 6000);
    for (const fp of files) {
      const base = path.basename(fp).toLowerCase();
      if (base.endsWith('.ttf') || base.endsWith('.otf')) {
        foundLocalFonts += 1;
      } else if (base === 'effectstyle.json') {
        foundLocalWordArts += 1;
      } else if (
        (base === 'filter_bg.png' || base === 'filter.png' || base === 'lookup.png' || base.includes('lut')) &&
        base.endsWith('.png') &&
        syncedLuts.length < maxNewLuts
      ) {
        const parentName = path.basename(path.dirname(fp));
        const grandName = path.basename(path.dirname(path.dirname(fp)));
        const rawSlug = `${grandName}_${parentName}`.replace(/[^a-zA-Z0-9_-]/g, '_').slice(0, 42);
        const id = `lut_cc_local_${rawSlug}`;
        const filename = `${id}.cube`;
        const destPath = path.join(outLutsDir, filename);
        if (fs.existsSync(destPath)) {
          skippedExistingLuts += 1;
          continue;
        }
        try {
          const st = fs.statSync(fp);
          if (st.size < 2000 || st.size > 4_000_000) continue;
          const buf = fs.readFileSync(fp);
          const title = `CapCut Local ${grandName.slice(-6) || parentName}`;
          const conv = convertCapCut512PngToCube(buf, title);
          if (!conv) continue;
          fs.writeFileSync(destPath, conv.cubeText, 'utf8');
          syncedLuts.push({
            id,
            title,
            filename,
            filePath: destPath,
            size: conv.size,
            previewGradient: conv.previewGradient,
            sourcePath: fp,
          });
        } catch {
          // ignore unreadable cache item
        }
      }
    }
  }

  // Count local CapCut drafts
  let foundLocalDrafts = 0;
  const draftRoot = path.join(home, 'Movies', 'CapCut', 'User Data', 'Projects', 'com.lveditor.draft');
  if (fs.existsSync(draftRoot)) {
    try {
      for (const ent of fs.readdirSync(draftRoot, { withFileTypes: true })) {
        if (!ent.isDirectory()) continue;
        const p1 = path.join(draftRoot, ent.name, 'draft_info.json');
        const p2 = path.join(draftRoot, ent.name, 'draft_content.json');
        if (fs.existsSync(p1) || fs.existsSync(p2)) foundLocalDrafts += 1;
      }
    } catch {
      // ignore
    }
  }

  return {
    scannedDirs,
    syncedLuts,
    skippedExistingLuts,
    foundLocalFonts,
    foundLocalWordArts,
    foundLocalDrafts,
  };
}

function cleanStr(s: string): string {
  return String(s || '')
    .replace(/&amp;/g, '&')
    .replace(/&quot;/g, '"')
    .replace(/&#x27;|&#39;/g, "'")
    .normalize('NFC')
    .replace(/[\p{Extended_Pictographic}\uFE0F\u200D]/gu, '')
    .replace(/\s+/g, ' ')
    .trim();
}

const ALLOWED_CAPCUT_HOSTS = new Set(['www.capcut.com', 'capcut.com', 'm.capcut.com']);

export function validateCapCutUrl(rawUrl: string): URL {
  let parsed: URL;
  try {
    parsed = new URL(rawUrl.trim());
  } catch {
    throw new Error('URL mẫu CapCut không hợp lệ. Vui lòng dán link https://www.capcut.com/...');
  }
  const host = parsed.hostname.toLowerCase();
  if (parsed.protocol !== 'https:' || !ALLOWED_CAPCUT_HOSTS.has(host) || parsed.username || parsed.password || parsed.port) {
    throw new Error('Chỉ hỗ trợ nhập link công khai từ https://www.capcut.com/...');
  }
  return parsed;
}

async function fetchCapCutWithRedirects(
  startUrl: URL,
  acceptLanguage = 'en-US,en;q=0.9'
): Promise<{ html: string; finalUrl: URL }> {
  let current = startUrl;
  let res: Response | null = null;
  for (let hop = 0; hop <= 3; hop++) {
    res = await fetch(current, {
      headers: {
        'Accept-Language': acceptLanguage,
        'User-Agent': 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36',
      },
      redirect: 'manual',
      signal: AbortSignal.timeout(12_000),
    });
    if (res.status >= 300 && res.status < 400) {
      const loc = res.headers.get('location');
      if (!loc) throw new Error(`Chuyển hướng CapCut thiếu đích đến (HTTP ${res.status}).`);
      const nextUrl = new URL(loc, current.toString());
      current = validateCapCutUrl(nextUrl.toString());
      continue;
    }
    break;
  }
  if (!res || (res.status >= 300 && res.status < 400)) {
    throw new Error('Quá nhiều bước chuyển hướng khi tải trang mẫu CapCut.');
  }
  if (!res.ok || !res.body) {
    throw new Error(`Không tải được trang mẫu CapCut (HTTP ${res.status}).`);
  }
  const reader = res.body.getReader();
  const chunks: Uint8Array[] = [];
  let bytes = 0;
  while (true) {
    const { value, done } = await reader.read();
    if (done) break;
    bytes += value.byteLength;
    if (bytes > 5 * 1024 * 1024) {
      await reader.cancel();
      throw new Error('Trang mẫu vượt giới hạn 5 MB.');
    }
    chunks.push(value);
  }
  return { html: Buffer.concat(chunks).toString('utf8'), finalUrl: current };
}

export async function importCapCutTemplateFromUrl(rawUrl: string): Promise<{
  template: VideoTemplatePreset;
  sourceUrl: string;
  useCount: number;
}> {
  const parsed = validateCapCutUrl(rawUrl);
  const { html, finalUrl } = await fetchCapCutWithRedirects(parsed, 'en-US,en;q=0.9');
  return parseCapCutPage(html, finalUrl);
}

function inferCategoryFromText(text: string): TemplateCategory {
  const hay = text.toLowerCase();
  if (/vlog|cafe|daily|aesthetic|coffee|cà phê/.test(hay)) return 'vlog';
  if (/shop|sale|review|product|promo|menu|saas|brand/.test(hay)) return 'ecommerce';
  if (/travel|trip|biển|đà lạt|du lịch/.test(hay)) return 'travel';
  if (/photo|dump|ảnh|album|birthday|couple|story/.test(hay)) return 'slideshow';
  if (/game|anime|phonk|highlight|fps/.test(hay)) return 'gaming';
  if (/intro|outro|opener|title/.test(hay)) return 'intro_outro';
  return 'beatsync';
}

function safeDurationUs(rawMsOrUs: number, isUs = false, fallbackUs = 2_400_000): number {
  if (!Number.isFinite(rawMsOrUs) || rawMsOrUs <= 0) return fallbackUs;
  const us = isUs ? rawMsOrUs : rawMsOrUs * 1000;
  return Math.max(350_000, Math.min(15_000_000, Math.round(us)));
}

export interface CapCutTrendingItem {
  id: string;
  title: string;
  url: string;
  durationSec: number;
  slotCount: number;
  useCount: number;
  aspectRatio: VideoTemplatePreset['aspectRatio'];
  category: TemplateCategory;
  coverUrl?: string;
}

const trendingCache = new Map<string, { fetchedAt: number; items: CapCutTrendingItem[] }>();
const TRENDING_TTL_MS = 10 * 60 * 1000;

export async function fetchCapCutTrendingTemplates(opts?: {
  locale?: 'vi-vn' | 'en';
  query?: string;
  limit?: number;
}): Promise<{ locale: 'vi-vn' | 'en'; fetchedAt: number; cached: boolean; items: CapCutTrendingItem[] }> {
  const locale: 'vi-vn' | 'en' = opts?.locale === 'en' ? 'en' : 'vi-vn';
  const query = (opts?.query ?? '').trim().toLowerCase();
  const limit = Math.max(1, Math.min(60, Math.round(opts?.limit ?? 36)));

  let entry = trendingCache.get(locale);
  let cached = true;
  if (!entry || Date.now() - entry.fetchedAt > TRENDING_TTL_MS) {
    cached = false;
    const target = new URL(locale === 'vi-vn' ? 'https://www.capcut.com/vi-vn/templates' : 'https://www.capcut.com/templates');
    const acceptLang = locale === 'vi-vn' ? 'vi-VN,vi;q=0.9,en-US;q=0.8' : 'en-US,en;q=0.9';
    const { html } = await fetchCapCutWithRedirects(target, acceptLang);
    const decoded = html.replace(/&quot;/g, '"').replace(/&amp;/g, '&');
    const byId = new Map<string, CapCutTrendingItem>();

    // Pass 1: Extract structured template blocks embedded in SSR state
    const idRe = /"templateId":"(\d{10,22})"/g;
    let match: RegExpExecArray | null;
    while ((match = idRe.exec(decoded)) !== null) {
      const id = match[1]!;
      if (byId.has(id)) continue;
      const windowStart = Math.max(0, match.index - 400);
      const block = decoded.slice(windowStart, match.index + 3200);
      const rawTitle =
        block.match(/"title":"([^"]{1,140})"/)?.[1] ??
        block.match(/"shortTitle":"([^"]{1,140})"/)?.[1] ??
        '';
      const title = cleanStr(rawTitle);
      if (!title) continue;
      const rawSeg = Number(block.match(/"(?:segmentAmount|clipsCount)":(\d+)/)?.[1] ?? 4);
      const slotCount = Math.max(1, Math.min(30, rawSeg === 0 ? 1 : rawSeg));
      const durMs = Number(block.match(/"templateDuration":(\d+)/)?.[1] ?? slotCount * 2200);
      const durationSec = Math.max(2, Math.min(180, Math.round(durMs / 1000)));
      const useCount = Number(block.match(/"(?:usageAmount|useCount)":(\d+)/)?.[1] ?? 0);
      const ratioRaw = block.match(/"videoRatio":"([0-9.:]+)"/)?.[1];
      const w = Number(block.match(/"(?:videoWidth|coverWidth)":(\d+)/)?.[1] ?? 0);
      const h = Number(block.match(/"(?:videoHeight|coverHeight)":(\d+)/)?.[1] ?? 0);
      const aspectRatio: VideoTemplatePreset['aspectRatio'] =
        ratioRaw === '9:16' || ratioRaw === '16:9' || ratioRaw === '4:3' || ratioRaw === '1:1' || ratioRaw === '2.35:1'
          ? ratioRaw
          : w > h * 1.15
          ? '16:9'
          : Math.abs(w - h) < 25 && w > 0
          ? '1:1'
          : '9:16';
      const coverRaw = block.match(/"coverUrl":"(https:[^"\\]+)"/)?.[1]?.replace(/\\u002F/gi, '/');
      const urlPrefix = locale === 'vi-vn' ? 'https://www.capcut.com/vi-vn/template-detail' : 'https://www.capcut.com/template-detail';
      byId.set(id, {
        id,
        title,
        url: `${urlPrefix}/template/${id}`,
        durationSec,
        slotCount,
        useCount: Number.isFinite(useCount) ? useCount : 0,
        aspectRatio,
        category: inferCategoryFromText(title),
        ...(coverRaw ? { coverUrl: coverRaw } : {}),
      });
    }

    // Pass 2: Fallback anchor extraction for cards rendered outside SSR JSON
    const linkRe = /href="((?:https:\/\/www\.capcut\.com)?\/(?:vi-vn\/)?template-detail\/([^/"?#]+)\/(\d{10,22})[^"]*)"/g;
    let lMatch: RegExpExecArray | null;
    while ((lMatch = linkRe.exec(decoded)) !== null) {
      const href = lMatch[1]!;
      const slug = lMatch[2]!;
      const id = lMatch[3]!;
      if (byId.has(id)) continue;
      const anchorContext = decoded.slice(lMatch.index, lMatch.index + 600);
      const altTitle =
        cleanStr(anchorContext.match(/alt="([^"]{2,120})"/)?.[1] ?? '') ||
        cleanStr(anchorContext.match(/>([^<]{3,100})<\/(?:a|span|div|h\d)>/)?.[1] ?? '') ||
        cleanStr(decodeURIComponent(slug).replace(/[-_]+/g, ' '));
      const fullUrl = href.startsWith('http') ? href : `https://www.capcut.com${href}`;
      byId.set(id, {
        id,
        title: altTitle || `CapCut ${id.slice(-6)}`,
        url: fullUrl.split('?')[0]!,
        durationSec: 12,
        slotCount: 5,
        useCount: 0,
        aspectRatio: '9:16',
        category: inferCategoryFromText(altTitle),
      });
    }

    entry = { fetchedAt: Date.now(), items: [...byId.values()] };
    trendingCache.set(locale, entry);
  }

  const filtered = query
    ? entry.items.filter(
        (item) =>
          item.title.toLowerCase().includes(query) ||
          item.category.toLowerCase().includes(query) ||
          item.id.includes(query)
      )
    : entry.items;

  return {
    locale,
    fetchedAt: entry.fetchedAt,
    cached,
    items: filtered.slice(0, limit),
  };
}

export function parseExternalJsonTemplate(raw: unknown, filename?: string): VideoTemplatePreset | null {
  if (!raw || typeof raw !== 'object') return null;
  const obj = raw as Record<string, unknown>;
  const baseName = cleanStr((filename ?? '').replace(/\.[^.]+$/, '').replace(/[-_]+/g, ' '));
  const titleFromDoc = cleanStr(
    String(obj.name ?? obj.title ?? obj.compositionId ?? obj.id ?? baseName ?? 'External JSON Template')
  ).slice(0, 80);

  const transitions = ['whip_left', 'pull_in_blur', 'flash_white', 'zoom_in', 'dissolve'] as const;
  const animIns = ['zoom_slam', 'whip_left_in', 'elastic_pop', 'fade_in'] as const;

  const normalizeRatio = (val: unknown, w?: number, h?: number): VideoTemplatePreset['aspectRatio'] => {
    const s = String(val ?? '').trim();
    if (s === '9:16' || s === '16:9' || s === '4:3' || s === '1:1' || s === '2.35:1') return s;
    if (w && h) {
      if (w > h * 1.15) return '16:9';
      if (Math.abs(w - h) < 25) return '1:1';
    }
    return '9:16';
  };

  // Format A: Shotstack JSON ({ timeline: { tracks: [...] }, output?: { aspectRatio, size } })
  const timeline = obj.timeline as Record<string, unknown> | undefined;
  if (timeline && Array.isArray(timeline.tracks)) {
    const visualSlots: VideoTemplatePreset['slots'] = [];
    const texts: VideoTemplatePreset['texts'] = [];
    let cursorUs = 0;

    for (const track of timeline.tracks as Array<Record<string, unknown>>) {
      const clips = Array.isArray(track.clips) ? (track.clips as Array<Record<string, unknown>>) : [];
      for (const clip of clips) {
        const asset = (clip.asset ?? {}) as Record<string, unknown>;
        const assetType = String(asset.type ?? '').toLowerCase();
        const durUs = safeDurationUs(Number(clip.length ?? 2.4) * 1000, false, 2_400_000);
        const startUs = Math.max(0, Math.round(Number(clip.start ?? cursorUs / 1_000_000) * 1_000_000));
        if (assetType === 'title' || assetType === 'html') {
          const textVal = cleanStr(String(asset.text ?? asset.html ?? 'TITLE')).replace(/<[^>]+>/g, '');
          if (textVal && texts.length < 12) {
            texts.push({
              presetId: texts.length === 0 ? 'wa_gold_3d' : 'ttl_chapter_01',
              text: textVal.slice(0, 48),
              startUs,
              durationUs: durUs,
            });
          }
        } else if (assetType === 'video' || assetType === 'image' || assetType === 'luma') {
          if (visualSlots.length < 30) {
            const idx = visualSlots.length;
            visualSlots.push({
              id: `ss_${idx + 1}`,
              label: cleanStr(String(clip.label ?? `Shotstack #${idx + 1}`)) || `Shotstack #${idx + 1}`,
              durationUs: durUs,
              ...(idx > 0 ? { transitionId: transitions[idx % transitions.length] } : {}),
              animation: { in: animIns[idx % animIns.length], combo: 'ken_burns_in' },
            });
            cursorUs += durUs;
          }
        }
      }
    }

    if (visualSlots.length > 0) {
      const output = (obj.output ?? {}) as Record<string, unknown>;
      const size = (output.size ?? {}) as Record<string, unknown>;
      const ratio = normalizeRatio(output.aspectRatio, Number(size.width ?? 0), Number(size.height ?? 0));
      const category = inferCategoryFromText(titleFromDoc);
      return {
        id: `tpl_json_shotstack_${Date.now().toString(36)}`,
        name: `${titleFromDoc || 'Shotstack Edit'} (Shotstack)`,
        category,
        categoryLabel: 'External JSON',
        aspectRatio: ratio,
        bpm: 120,
        desc: `Nhập từ Shotstack JSON · ${visualSlots.length} cảnh`,
        lutId: 'lut_kodak_2383',
        musicId: category === 'vlog' ? 'mus_vlog_morning' : 'mus_beat_tiktok128',
        previewGradient: 'linear-gradient(135deg, #111827, #0A84FF)',
        slots: visualSlots,
        texts: texts.length > 0 ? texts : [{ presetId: 'wa_gold_3d', text: (titleFromDoc || 'SHOTSTACK').toUpperCase(), startUs: 0, durationUs: visualSlots[0]!.durationUs }],
      };
    }
  }

  // Format B: FableCut / Open-Cut project.json ({ tracks: [{ type?, clips: [...] }] } or { clips: [...] })
  const directTracks = Array.isArray(obj.tracks) ? (obj.tracks as Array<Record<string, unknown>>) : null;
  const directClips = Array.isArray(obj.clips) ? (obj.clips as Array<Record<string, unknown>>) : null;
  if (directTracks || directClips) {
    const visualSlots: VideoTemplatePreset['slots'] = [];
    const texts: VideoTemplatePreset['texts'] = [];
    const allClips: Array<{ clip: Record<string, unknown>; trackType: string }> = [];
    if (directTracks) {
      for (const tr of directTracks) {
        const trackType = String(tr.type ?? 'video').toLowerCase();
        const clips = Array.isArray(tr.clips) ? (tr.clips as Array<Record<string, unknown>>) : [];
        for (const clip of clips) allClips.push({ clip, trackType });
      }
    }
    if (directClips) {
      for (const clip of directClips) allClips.push({ clip, trackType: String(clip.type ?? 'video').toLowerCase() });
    }

    let cursorUs = 0;
    for (const { clip, trackType } of allClips) {
      const durUs =
        typeof clip.durationUs === 'number'
          ? safeDurationUs(clip.durationUs, true)
          : safeDurationUs(Number(clip.duration ?? clip.length ?? 2.2) * 1000, false);
      const startUs =
        typeof clip.startUs === 'number'
          ? Math.max(0, Math.round(clip.startUs))
          : Math.max(0, Math.round(Number(clip.start ?? cursorUs / 1_000_000) * 1_000_000));
      const clipType = String(clip.type ?? trackType).toLowerCase();

      if (clipType.includes('text') || typeof clip.text === 'string' || typeof clip.content === 'string') {
        const txt = cleanStr(String(clip.text ?? clip.content ?? ''));
        if (txt && texts.length < 12) {
          texts.push({ presetId: 'ttl_chapter_01', text: txt.slice(0, 48), startUs, durationUs: durUs });
        }
      } else if (!clipType.includes('audio') && visualSlots.length < 30) {
        const idx = visualSlots.length;
        visualSlots.push({
          id: String(clip.id ?? `fc_${idx + 1}`).slice(0, 24),
          label: cleanStr(String(clip.label ?? clip.name ?? `Cảnh #${idx + 1}`)) || `Cảnh #${idx + 1}`,
          durationUs: durUs,
          ...(idx > 0 ? { transitionId: transitions[idx % transitions.length] } : {}),
          animation: { in: animIns[idx % animIns.length], combo: 'ken_burns_in' },
        });
        cursorUs += durUs;
      }
    }

    if (visualSlots.length > 0) {
      const ratio = normalizeRatio(obj.aspectRatio, Number(obj.width ?? 0), Number(obj.height ?? 0));
      const category = inferCategoryFromText(titleFromDoc);
      return {
        id: `tpl_json_fable_${Date.now().toString(36)}`,
        name: `${titleFromDoc || 'OpenCut Project'} (JSON)`,
        category,
        categoryLabel: 'External JSON',
        aspectRatio: ratio,
        bpm: Number(obj.bpm) > 40 ? Number(obj.bpm) : 120,
        desc: `Nhập từ OpenCut / FableCut JSON · ${visualSlots.length} cảnh`,
        lutId: 'lut_fuji_eterna',
        musicId: category === 'ecommerce' ? 'mus_tech_keynote' : 'mus_vlog_morning',
        previewGradient: 'linear-gradient(135deg, #1e293b, #6366f1)',
        slots: visualSlots,
        texts: texts.length > 0 ? texts : [{ presetId: 'ttl_minimal_quote', text: (titleFromDoc || 'PROJECT').toUpperCase(), startUs: 0, durationUs: visualSlots[0]!.durationUs }],
      };
    }
  }

  // Format C: Remotion / Generic scenes[] or slots[]
  const listRaw = Array.isArray(obj.scenes)
    ? (obj.scenes as Array<Record<string, unknown>>)
    : Array.isArray(obj.slots)
    ? (obj.slots as Array<Record<string, unknown>>)
    : null;
  if (listRaw && listRaw.length > 0) {
    const fps = Number(obj.fps) > 0 ? Number(obj.fps) : 30;
    const visualSlots: VideoTemplatePreset['slots'] = [];
    const texts: VideoTemplatePreset['texts'] = [];
    let cursorUs = 0;

    for (const item of listRaw.slice(0, 30)) {
      if (!item || typeof item !== 'object') continue;
      const idx = visualSlots.length;
      let durUs = 2_400_000;
      if (typeof item.durationUs === 'number') durUs = safeDurationUs(item.durationUs, true);
      else if (typeof item.durationMs === 'number') durUs = safeDurationUs(item.durationMs, false);
      else if (typeof item.durationInFrames === 'number') durUs = safeDurationUs((item.durationInFrames / fps) * 1000, false);
      else if (typeof item.duration === 'number') durUs = safeDurationUs(item.duration * 1000, false);

      visualSlots.push({
        id: String(item.id ?? `rm_${idx + 1}`).slice(0, 24),
        label: cleanStr(String(item.label ?? item.title ?? `Cảnh #${idx + 1}`)) || `Cảnh #${idx + 1}`,
        durationUs: durUs,
        ...(idx > 0 ? { transitionId: transitions[idx % transitions.length] } : {}),
        animation: { in: animIns[idx % animIns.length], combo: 'ken_burns_in' },
      });

      const sceneText = cleanStr(String(item.text ?? item.caption ?? ''));
      if (sceneText && texts.length < 12) {
        texts.push({ presetId: 'krk_hormozi', text: sceneText.slice(0, 48), startUs: cursorUs, durationUs: durUs });
      }
      cursorUs += durUs;
    }

    if (visualSlots.length > 0) {
      const ratio = normalizeRatio(obj.aspectRatio, Number(obj.width ?? 0), Number(obj.height ?? 0));
      const category = inferCategoryFromText(titleFromDoc);
      return {
        id: `tpl_json_remotion_${Date.now().toString(36)}`,
        name: `${titleFromDoc || 'Remotion Scenes'} (JSON)`,
        category,
        categoryLabel: 'External JSON',
        aspectRatio: ratio,
        bpm: 124,
        desc: `Nhập từ Remotion / Scene JSON · ${visualSlots.length} cảnh`,
        lutId: 'lut_minimal_bright',
        musicId: 'mus_tech_keynote',
        previewGradient: 'linear-gradient(135deg, #0f172a, #10b981)',
        slots: visualSlots,
        texts: texts.length > 0 ? texts : [{ presetId: 'ttl_chapter_01', text: (titleFromDoc || 'SCENE PACK').toUpperCase(), startUs: 0, durationUs: visualSlots[0]!.durationUs }],
      };
    }
  }

  return null;
}

export function parseCapCutPage(page:string, parsed:URL) {
  const html=page.replace(/&quot;/g,'"').replace(/&amp;/g,'&');
  const templateId=parsed.pathname.match(/(?:^|\/)(\d{10,22})(?:\/|$)/)?.[1];
  if (!templateId) throw new Error('Dán địa chỉ trang chi tiết có mã mẫu CapCut.');
  // The page also embeds recommended cards, usually before the selected template.
  const marker='"templateId":"'+templateId+'"';
  const offset=html.lastIndexOf(marker);
  if (offset<0) throw new Error('Trang không cung cấp thông tin cho mã mẫu này.');
  const selected=html.slice(offset,offset+24000).split(/,"templateId":/)[0]!;
  const titleText=html.match(/<h1[^>]*>([^<]{1,180})<\/h1>/i)?.[1] ??
    html.slice(Math.max(0,offset-256),offset).match(/"title":"([^"]+)",$/)?.[1] ??
    selected.match(/"title":"([^"]{1,120})"/)?.[1];
  const title=cleanStr(titleText || '') || 'CapCut '+templateId.slice(-6);
  const titleDesc=cleanStr(selected.match(/"titleDesc":"([^"]{1,180})"/)?.[1] || '');
  const durationMs=Number(selected.match(/"templateDuration":(\d+)/)?.[1]);
  const rawSlotCount=Number(selected.match(/"(?:segmentAmount|clipsCount)":(\d+)/)?.[1]);
  const slotCount = rawSlotCount === 0 ? 1 : rawSlotCount;
  if (!Number.isSafeInteger(slotCount) || slotCount<1 || slotCount>100 ||
      !Number.isSafeInteger(durationMs) || durationMs<slotCount*150 || durationMs>600000) {
    throw new Error('Không đủ thông số mẫu hoặc mẫu vượt 100 cảnh / 10 phút.');
  }
  const useCount=Number(selected.match(/"(?:usageAmount|useCount)":(\d+)/)?.[1] || 0);
  const ratio=selected.match(/"videoRatio":"([0-9.:]+)"/)?.[1];
  const w=Number(selected.match(/"(?:videoWidth|coverWidth)":(\d+)/)?.[1]);
  const h=Number(selected.match(/"(?:videoHeight|coverHeight)":(\d+)/)?.[1]);
  const aspectRatio:VideoTemplatePreset['aspectRatio'] =
    ratio==='9:16'||ratio==='16:9'||ratio==='4:3'||ratio==='1:1'||ratio==='2.35:1' ? ratio :
    w>h*1.15 ? '16:9' : Math.abs(w-h)<25 ? '1:1' : '9:16';

  const hay = `${title} ${titleDesc}`.toLowerCase();
  const category: TemplateCategory = /vlog|cafe|daily|aesthetic/.test(hay)
    ? 'vlog'
    : /shop|sale|review|product|promo/.test(hay)
    ? 'ecommerce'
    : /travel|trip|biển|đà lạt/.test(hay)
    ? 'travel'
    : /photo|dump|ảnh|album|birthday/.test(hay)
    ? 'slideshow'
    : /game|anime|phonk/.test(hay)
    ? 'gaming'
    : /intro|outro/.test(hay)
    ? 'intro_outro'
    : 'beatsync';

  const totalUs = durationMs * 1000;
  const baseSlotUs = Math.round(totalUs / slotCount);
  const transitions = ['whip_left', 'pull_in_blur', 'flash_white', 'zoom_in', 'glitch', 'dissolve'];
  const animIns: Array<'zoom_slam' | 'whip_left_in' | 'elastic_pop' | 'fade_in'> = [
    'zoom_slam',
    'whip_left_in',
    'elastic_pop',
    'fade_in',
  ];

  const slots = Array.from({ length: slotCount }, (_, idx) => ({
    id: `s${idx + 1}`,
    label: idx === 0 ? 'Cảnh mở đầu (Hook)' : idx === 1 ? 'Cảnh cao trào' : `Cảnh #${idx + 1}`,
    durationUs: Math.round(totalUs*(idx+1)/slotCount) - Math.round(totalUs*idx/slotCount),
    ...(idx > 0 ? { transitionId: transitions[idx % transitions.length] } : {}),
    ...(idx === 1 ? { vfxId: 'beat_pulse', speedMode: 'curve' as const, speedPreset: 'montage' as const } : {}),
    animation: {
      in: animIns[idx % animIns.length],
      combo: idx % 2 === 0 ? ('ken_burns_in' as const) : ('whip_zoom_loop' as const),
    },
  }));

  const usesLabel =
    useCount >= 1_000_000
      ? `${(useCount / 1_000_000).toFixed(1)}M lượt dùng`
      : useCount >= 1000
      ? `${Math.round(useCount / 1000)}K lượt dùng`
      : 'Mẫu nhập từ CapCut Web';

  const template: VideoTemplatePreset = {
    id: `tpl_cc_url_${templateId}`,
    name: `${title} (CapCut Link)`,
    category,
    categoryLabel: 'CapCut Link',
    aspectRatio,
    bpm: category === 'vlog' ? 104 : 128,
    desc: `${usesLabel} · ${slotCount} cảnh · ${Math.round(durationMs / 1000)}s${titleDesc ? ` — ${titleDesc.slice(0, 65)}` : ''}`,
    lutId: 'lut_kodak_2383',
    musicId: category === 'vlog' ? 'mus_vlog_morning' : 'mus_beat_tiktok128',
    previewGradient: 'linear-gradient(135deg, #0f172a, #0A84FF)',
    slots,
    texts: [
      {
        presetId: 'wa_gold_3d',
        text: title.toUpperCase().slice(0, 26),
        startUs: 0,
        durationUs: Math.min(2_600_000, baseSlotUs),
      },
      {
        presetId: 'krk_hormozi',
        text: (titleDesc.replace(/#/g, '').trim() || 'TÙY CHỈNH NGAY TRONG T-CAPCUT').slice(0, 36),
        startUs: baseSlotUs,
        durationUs: Math.min(2_800_000, totalUs - baseSlotUs),
        karaoke: true,
      },
    ],
    sfxEvents: [{ sfxId: 'sfx_whip_swish', startUs: Math.max(0, baseSlotUs - 120_000), volume: 0.8 }],
  };

  if (slotCount===1) { template.texts.length=1; template.sfxEvents=[]; }
  return { template, sourceUrl: parsed.toString(), useCount };
}
