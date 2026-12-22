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
    .normalize('NFC')
    .replace(/[\p{Extended_Pictographic}\uFE0F\u200D]/gu, '')
    .replace(/\s+/g, ' ')
    .trim();
}

export async function importCapCutTemplateFromUrl(rawUrl: string): Promise<{
  template: VideoTemplatePreset;
  sourceUrl: string;
  useCount: number;
}> {
  let parsed: URL;
  try {
    parsed = new URL(rawUrl.trim());
  } catch {
    throw new Error('URL mẫu CapCut không hợp lệ. Vui lòng dán link https://www.capcut.com/...');
  }
  const host = parsed.hostname.toLowerCase();
  const allowedHosts = new Set(['www.capcut.com', 'capcut.com', 'm.capcut.com']);
  if (parsed.protocol !== 'https:' || !allowedHosts.has(host) || parsed.username || parsed.password || parsed.port) {
    throw new Error('Chỉ hỗ trợ nhập link công khai từ https://www.capcut.com/...');
  }
  const res = await fetch(parsed, {
    headers: { 'Accept-Language':'en-US,en;q=0.9' },
    redirect:'error',
    signal: AbortSignal.timeout(12_000),
  });
  if (!res.ok || !res.body) throw new Error(`Không tải được trang mẫu CapCut (HTTP ${res.status}).`);
  const reader=res.body.getReader();
  const chunks:Uint8Array[]=[];
  let bytes=0;
  while (true) {
    const {value,done}=await reader.read();
    if(done) break;
    bytes+=value.byteLength;
    if(bytes>5*1024*1024) {
      await reader.cancel();
      throw new Error('Trang mẫu vượt giới hạn 5 MB.');
    }
    chunks.push(value);
  }
  return parseCapCutPage(Buffer.concat(chunks).toString('utf8'),parsed);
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
  const slotCount=Number(selected.match(/"(?:segmentAmount|clipsCount)":(\d+)/)?.[1]);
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
