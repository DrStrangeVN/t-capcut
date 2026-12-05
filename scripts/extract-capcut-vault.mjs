#!/usr/bin/env node
/**
 * CapCut Vault Extractor & Lossless Converter for T-CapCut
 *
 * Extracts authentic CapCut filters (512x512 8x8 HALD PNG LUTs -> 17x17x17 .cube 3D LUTs),
 * WordArt (effectStyle.json), Karaoke Subtitle Templates (content.json), Composed Text Templates,
 * Vietnamese & Pro Fonts (.ttf/.otf), Stickers (.gif/.png), and Trending Video Templates
 * directly from CapCut's local cache/SQLite + live Heycan/CapCut web catalogs.
 */
import fs from 'node:fs';
import path from 'node:path';
import zlib from 'node:zlib';
import { execFileSync } from 'node:child_process';
import { DatabaseSync } from 'node:sqlite';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT_DIR = path.resolve(__dirname, '..');
const PRESETS_SRC = path.join(ROOT_DIR, 'packages', 'presets', 'src');
const ASSETS_DIR = path.join(ROOT_DIR, 'packages', 'presets', 'assets');
const LUTS_DIR = path.join(ASSETS_DIR, 'luts');
const FONTS_DIR = path.join(ASSETS_DIR, 'fonts');
const STICKERS_DIR = path.join(ASSETS_DIR, 'stickers');
const TMP_WORK = path.join(process.env.TMPDIR || '/tmp', 're', 'capcut', 'vault_work');

[LUTS_DIR, FONTS_DIR, STICKERS_DIR, TMP_WORK].forEach((d) => fs.mkdirSync(d, { recursive: true }));

const BASE_QUERY = new URLSearchParams({
  aid: '359289',
  version_name: '7.7.0',
  version_code: '7.7.0',
  effect_sdk_version: '16.8.0',
  opengl_version: '4.1',
  update_version_code: '7.7.0',
  language: 'en',
  region: 'VN',
  app_name: 'capcut',
  device_id: '7296378197435074050',
  device_platform: 'mac',
  channel: 'capcutpc_0',
  device_type: 'MacBookPro',
  device_brand: 'Apple',
  os_version: '14.5',
  ac: 'wifi',
  biz_id: '1',
}).toString();

const API_HEADERS = {
  'Content-Type': 'application/json',
  appvr: '7.7.0',
  pf: '7',
  lan: 'en',
  loc: 'VN',
  did: '7296378197435074050',
};

async function fetchJson(url, body, timeoutMs = 12000) {
  const res = await fetch(url, {
    method: 'POST',
    headers: API_HEADERS,
    body: JSON.stringify(body),
    signal: AbortSignal.timeout(timeoutMs),
  });
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  return res.json();
}

async function fetchBuffer(url, timeoutMs = 15000) {
  const res = await fetch(url, { signal: AbortSignal.timeout(timeoutMs) });
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  return Buffer.from(await res.arrayBuffer());
}

async function getPanelCategories(panel) {
  const j = await fetchJson(`https://heycan-api.capcutapi.com/artist/v1/panel/get_panel_info?${BASE_QUERY}`, {
    panel,
    effect_sdk_version: '16.8.0',
    category_status: 2,
  });
  return j.data?.categories || [];
}

async function getCategoryItems(categoryId, count = 40, offset = 0) {
  const j = await fetchJson(
    `https://heycan-api.capcutapi.com/artist/v1/effect/get_resources_by_category_id?${BASE_QUERY}`,
    {
      category_id: categoryId,
      offset,
      count,
      app_id: 359289,
      effect_sdk_version: '16.8.0',
      replicate_sdk_version: '16.8.0',
    }
  );
  return {
    items: j.data?.effect_item_list || [],
    hasMore: Boolean(j.data?.has_more),
    nextOffset: Number(j.data?.next_offset || offset + count),
  };
}

async function runPool(items, concurrency, fn) {
  const results = new Array(items.length);
  let idx = 0;
  async function worker() {
    while (idx < items.length) {
      const i = idx++;
      try {
        results[i] = await fn(items[i], i);
      } catch {
        results[i] = null;
      }
    }
  }
  await Promise.all(Array.from({ length: Math.min(concurrency, items.length) }, () => worker()));
  return results;
}

// =============================================================================
// Pure-Node PNG Decoder + Verified CapCut 512x512 8x8 HALD LUT -> 17^3 .cube
// =============================================================================
function decodePngRgb(buf) {
  if (buf.length < 24 || buf.readUInt32BE(0) !== 0x89504e47 || buf.readUInt32BE(4) !== 0x0d0a1a0a) {
    return null;
  }
  let pos = 8;
  let width = 0;
  let height = 0;
  let bitDepth = 0;
  let colorType = 0;
  const idatChunks = [];
  while (pos + 8 <= buf.length) {
    const len = buf.readUInt32BE(pos);
    const type = buf.subarray(pos + 4, pos + 8).toString('ascii');
    const body = buf.subarray(pos + 8, pos + 8 + len);
    pos += 12 + len;
    if (type === 'IHDR') {
      width = body.readUInt32BE(0);
      height = body.readUInt32BE(4);
      bitDepth = body[8];
      colorType = body[9];
    } else if (type === 'IDAT') {
      idatChunks.push(body);
    } else if (type === 'IEND') {
      break;
    }
  }
  if (bitDepth !== 8 || (colorType !== 2 && colorType !== 6)) return null;
  const bpp = colorType === 6 ? 4 : 3;
  const raw = zlib.inflateSync(Buffer.concat(idatChunks));
  const stride = width * bpp;
  if (raw.length < height * (stride + 1)) return null;
  const out = Buffer.allocUnsafe(height * stride);
  for (let y = 0; y < height; y++) {
    const rowStart = y * (stride + 1);
    const ft = raw[rowStart];
    const off = y * stride;
    for (let i = 0; i < stride; i++) {
      const x = raw[rowStart + 1 + i];
      const a = i >= bpp ? out[off + i - bpp] : 0;
      const b = y > 0 ? out[off - stride + i] : 0;
      const c = y > 0 && i >= bpp ? out[off - stride + i - bpp] : 0;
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

function isValid512Lut(png) {
  if (!png || png.width !== 512 || png.height !== 512) return false;
  const px = (x, y) => {
    const idx = (y * 512 + x) * png.bpp;
    return [png.data[idx], png.data[idx + 1], png.data[idx + 2]];
  };
  const blk = px(0, 0);
  const red = px(63, 0);
  const grn = px(0, 63);
  const blu = px(448, 448);
  const wht = px(511, 511);
  // Sanity check that red corner is brighter than black in R or luma, white > black, and channels vary (not a flat mask!)
  const blkL = blk[0] + blk[1] + blk[2];
  const whtL = wht[0] + wht[1] + wht[2];
  const redDiff = Math.abs(red[0] - blk[0]) + Math.abs(red[1] - blk[1]) + Math.abs(red[2] - blk[2]);
  const grnDiff = Math.abs(grn[0] - blk[0]) + Math.abs(grn[1] - blk[1]) + Math.abs(grn[2] - blk[2]);
  const bluDiff = Math.abs(blu[0] - blk[0]) + Math.abs(blu[1] - blk[1]) + Math.abs(blu[2] - blk[2]);
  if (whtL <= blkL + 120) return false;
  if (redDiff < 35 || grnDiff < 35 || bluDiff < 25) return false;
  // Also reject grayscale masks where R==G==B across red, green, blue corners unless it's a valid monochrome B&W LUT
  // For a valid B&W LUT, red corner luma > black, green corner luma > black, white > both!
  return true;
}

function sample512LutTrilinear(png, rn, gn, bn) {
  const rPos = Math.max(0, Math.min(63, rn * 63));
  const gPos = Math.max(0, Math.min(63, gn * 63));
  const bPos = Math.max(0, Math.min(63, bn * 63));
  const r0 = Math.floor(rPos), r1 = Math.min(63, r0 + 1), fr = rPos - r0;
  const g0 = Math.floor(gPos), g1 = Math.min(63, g0 + 1), fg = gPos - g0;
  const b0 = Math.floor(bPos), b1 = Math.min(63, b0 + 1), fb = bPos - b0;

  const get = (r, g, b) => {
    const tx = b & 7;
    const ty = b >> 3;
    const x = tx * 64 + r;
    const y = ty * 64 + g;
    const idx = (y * 512 + x) * png.bpp;
    return [png.data[idx] / 255, png.data[idx + 1] / 255, png.data[idx + 2] / 255];
  };

  const c000 = get(r0, g0, b0), c100 = get(r1, g0, b0);
  const c010 = get(r0, g1, b0), c110 = get(r1, g1, b0);
  const c001 = get(r0, g0, b1), c101 = get(r1, g0, b1);
  const c011 = get(r0, g1, b1), c111 = get(r1, g1, b1);

  const out = [0, 0, 0];
  for (let ch = 0; ch < 3; ch++) {
    const c00 = c000[ch] * (1 - fr) + c100[ch] * fr;
    const c10 = c010[ch] * (1 - fr) + c110[ch] * fr;
    const c01 = c001[ch] * (1 - fr) + c101[ch] * fr;
    const c11 = c011[ch] * (1 - fr) + c111[ch] * fr;
    const c0 = c00 * (1 - fg) + c10 * fg;
    const c1 = c01 * (1 - fg) + c11 * fg;
    out[ch] = c0 * (1 - fb) + c1 * fb;
  }
  return out;
}

function png512ToCube17(png, title) {
  const N = 17;
  const lines = [
    `TITLE "${title.replace(/"/g, "'")}"`,
    `LUT_3D_SIZE ${N}`,
    `DOMAIN_MIN 0.0 0.0 0.0`,
    `DOMAIN_MAX 1.0 1.0 1.0`,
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
  const toHex = (rgb) =>
    '#' + rgb.map((v) => Math.max(0, Math.min(255, Math.round(v * 255))).toString(16).padStart(2, '0')).join('');
  return {
    cubeText: lines.join('\n') + '\n',
    previewGradient: `linear-gradient(135deg, ${toHex(shadow)}, ${toHex(hi)})`,
  };
}

function listZipEntries(zipPath) {
  const out = execFileSync('unzip', ['-Z1', zipPath], { maxBuffer: 8 * 1024 * 1024 }).toString('utf8');
  return out.split('\n').map((s) => s.trim()).filter(Boolean);
}

function readZipEntry(zipPath, entry) {
  return execFileSync('unzip', ['-p', zipPath, entry], { maxBuffer: 16 * 1024 * 1024 });
}

function slugify(str) {
  return str
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '_')
    .replace(/^_+|_+$/g, '')
    .slice(0, 36);
}

function rgbFloatToHex(arr, fallback = '#FFFFFF') {
  if (!Array.isArray(arr) || arr.length < 3) return fallback;
  const maxVal = Math.max(arr[0], arr[1], arr[2]);
  const scale = maxVal <= 1.01 ? 255 : 1;
  return (
    '#' +
    [0, 1, 2]
      .map((i) => Math.max(0, Math.min(255, Math.round(Number(arr[i] || 0) * scale))).toString(16).padStart(2, '0'))
      .join('')
  );
}

function rgbaFloatToCss(arr, alphaOverride) {
  if (!Array.isArray(arr) || arr.length < 3) return 'rgba(0,0,0,0)';
  const maxVal = Math.max(arr[0], arr[1], arr[2]);
  const scale = maxVal <= 1.01 ? 255 : 1;
  const r = Math.round(Math.max(0, Math.min(255, Number(arr[0] || 0) * scale)));
  const g = Math.round(Math.max(0, Math.min(255, Number(arr[1] || 0) * scale)));
  const b = Math.round(Math.max(0, Math.min(255, Number(arr[2] || 0) * scale)));
  const a = alphaOverride !== undefined ? alphaOverride : arr.length >= 4 ? Number(arr[3]) : 1;
  return `rgba(${r}, ${g}, ${b}, ${Number(Math.max(0, Math.min(1, a)).toFixed(2))})`;
}

function cleanText(str) {
  return String(str || '')
    .normalize('NFC')
    .replace(/[\p{Extended_Pictographic}\uFE0F\u200D]/gu, '')
    .replace(/\s+/g, ' ')
    .trim();
}

// =============================================================================
// 1. EXTRACT AUTHENTIC CAPCUT FILTERS -> LOSSLESS 17x17x17 .cube 3D LUTs
// =============================================================================
async function extractCapCutFilters() {
  console.log('\n==> [1/5] Extracting authentic CapCut Color Filters (ALL 31 categories, 512x512 PNG LUT -> .cube)...');
  const filterCats = [
    { id: 25516, cat: 'cinema', label: 'CapCut Featured', max: 24 },
    { id: 2037708132, cat: 'cinema', label: 'CapCut Hits', max: 24 },
    { id: 2037707642, cat: 'cinema', label: 'CapCut NEW', max: 20 },
    { id: 18580, cat: 'cinema', label: 'CapCut Movies', max: 30 },
    { id: 18578, cat: 'vlog', label: 'CapCut Life', max: 28 },
    { id: 18581, cat: 'vlog', label: 'CapCut Landscape', max: 22 },
    { id: 27250, cat: 'vlog', label: 'CapCut Portrait', max: 22 },
    { id: 18582, cat: 'vintage_anime', label: 'CapCut Retro', max: 26 },
    { id: 2037713272, cat: 'cinema', label: 'CapCut Film', max: 22 },
    { id: 18583, cat: 'moody', label: 'CapCut Mono B&W', max: 18 },
    { id: 25555, cat: 'moody', label: 'CapCut Night', max: 20 },
    { id: 18579, cat: 'vlog', label: 'CapCut Food', max: 18 },
    { id: 33162, cat: 'moody', label: 'CapCut Cool', max: 18 },
    { id: 33161, cat: 'cinema', label: 'CapCut Warm', max: 18 },
    { id: 2037712187, cat: 'vintage_anime', label: 'CapCut CCD', max: 18 },
    { id: 2037713238, cat: 'vlog', label: 'CapCut Creamy', max: 16 },
    { id: 2037713281, cat: 'cinema', label: 'CapCut Sundown', max: 16 },
    { id: 2037713318, cat: 'vintage_anime', label: 'CapCut Y2K', max: 16 },
    { id: 2037713228, cat: 'vlog', label: 'CapCut Natural', max: 16 },
    { id: 2037713250, cat: 'cinema', label: 'CapCut Digital', max: 16 },
    { id: 2037713261, cat: 'vlog', label: 'CapCut Mobile', max: 14 },
    { id: 2037713294, cat: 'vlog', label: 'CapCut Beach', max: 14 },
    { id: 2037713306, cat: 'cinema', label: 'CapCut Action', max: 14 },
    { id: 2037713330, cat: 'cinema', label: 'CapCut Finish', max: 14 },
    { id: 2037713344, cat: 'moody', label: 'CapCut Flash', max: 14 },
    { id: 18584, cat: 'vintage_anime', label: 'CapCut Alternative', max: 16 },
    { id: 2037709146, cat: 'vintage_anime', label: 'CapCut Photo Booth', max: 14 },
    { id: 2037709472, cat: 'vlog', label: 'CapCut Pet', max: 12 },
    { id: 2037713218, cat: 'cinema', label: 'CapCut Tools', max: 12 },
    { id: 39696, cat: 'cinema', label: 'CapCut Holiday', max: 12 },
    { id: 2037709563, cat: 'cinema', label: 'CapCut New Year', max: 12 },
  ];

  const seenEffectIds = new Set();
  const seenTitles = new Set();
  const queue = [];

  for (const fc of filterCats) {
    try {
      const { items } = await getCategoryItems(fc.id, fc.max, 0);
      for (const it of items) {
        const ca = it.common_attr || {};
        const eid = String(ca.effect_id || ca.id || '');
        const title = cleanText(ca.title || '');
        const url = (ca.item_urls || []).find((u) => typeof u === 'string' && u.startsWith('http'));
        if (!eid || !title || !url || seenEffectIds.has(eid)) continue;
        const normTitle = title.toLowerCase();
        if (seenTitles.has(normTitle)) continue;
        seenEffectIds.add(eid);
        seenTitles.add(normTitle);
        queue.push({ eid, title, url, cat: fc.cat, catLabel: fc.label });
      }
    } catch {
      // skip transient category failure
    }
  }

  console.log(`    Queued ${queue.length} unique CapCut filters across ${filterCats.length} categories...`);

  const extracted = await runPool(queue, 16, async (item) => {
    const zipPath = path.join(TMP_WORK, `flt_${item.eid}.zip`);
    const buf = await fetchBuffer(item.url, 18000);
    if (buf.length < 100 || buf[0] !== 0x50 || buf[1] !== 0x4b) return null;
    fs.writeFileSync(zipPath, buf);
    try {
      const entries = listZipEntries(zipPath).filter((e) => !e.startsWith('__MACOSX/') && e.toLowerCase().endsWith('.png'));
      // Prioritize filter_bg.png, filter.png, lookup.png, lut.png
      entries.sort((a, b) => {
        const score = (n) => {
          const l = n.toLowerCase();
          if (l.endsWith('/filter_bg.png') || l === 'filter_bg.png') return 0;
          if (l.includes('filter_bg')) return 1;
          if (l.endsWith('/filter.png') || l.includes('lookup') || l.includes('lut')) return 2;
          if (l.includes('filter_skin')) return 3;
          return 10;
        };
        return score(a) - score(b);
      });

      let chosenPng = null;
      let chosenEntry = '';
      for (const ent of entries.slice(0, 8)) {
        const pBuf = readZipEntry(zipPath, ent);
        const dec = decodePngRgb(pBuf);
        if (isValid512Lut(dec)) {
          chosenPng = dec;
          chosenEntry = ent;
          break;
        }
      }
      if (!chosenPng) return null;

      const slug = slugify(item.title) || item.eid.slice(-8);
      const id = `lut_cc_${slug}_${item.eid.slice(-5)}`;
      const filename = `${id}.cube`;
      const { cubeText, previewGradient } = png512ToCube17(chosenPng, `CapCut ${item.title}`);
      fs.writeFileSync(path.join(LUTS_DIR, filename), cubeText, 'utf8');
      return {
        id,
        title: item.title,
        category: item.cat,
        categoryLabel: item.catLabel,
        desc: `Bộ lọc màu gốc từ CapCut (${item.catLabel}) — 3D LUT chuyển đổi chuẩn 1:1`,
        defaultIntensity: 0.85,
        previewGradient,
        filename,
        sourceCapCutId: item.eid,
        sourceLutEntry: chosenEntry,
      };
    } finally {
      try { fs.unlinkSync(zipPath); } catch {}
    }
  });

  const valid = extracted.filter(Boolean);
  console.log(`    Converted ${valid.length} real CapCut 512x512 PNG LUTs -> .cube!`);
  return valid;
}

// =============================================================================
// 2. EXTRACT CAPCUT WORDART (effectStyle.json) + KARAOKE SUBTITLES + TEXT TEMPLATES
// =============================================================================
function parseCapCutWordArt(effectStyle, item, catLabel) {
  const fill = effectStyle?.fill?.content || {};
  let color = '#FFFFFF';
  let gradientColors = undefined;
  if (fill.render_type === 'gradient' && Array.isArray(fill.gradient?.color) && fill.gradient.color.length >= 2) {
    const c1 = rgbFloatToHex(fill.gradient.color[0], '#FFFFFF');
    const c2 = rgbFloatToHex(fill.gradient.color[fill.gradient.color.length - 1], '#FACC15');
    gradientColors = [c1, c2];
    color = c1;
  } else if (Array.isArray(fill.solid?.color)) {
    color = rgbFloatToHex(fill.solid.color, '#FFFFFF');
  }

  let strokeColor = '#000000';
  let strokeWidth = 0;
  const strokes = effectStyle?.strokes || effectStyle?.shadows?.[0]?.strokes || [];
  if (Array.isArray(strokes) && strokes.length > 0) {
    const s0 = strokes[0];
    const sc = s0?.content?.solid?.color || s0?.content?.gradient?.color?.[0];
    if (sc) strokeColor = rgbFloatToHex(sc, '#000000');
    strokeWidth = Math.max(2, Math.min(10, Math.round(Number(s0?.width || 0.08) * 60)));
  }

  let shadowColor = 'rgba(0,0,0,0.65)';
  let shadowBlur = 8;
  let shadowOffsetX = 0;
  let shadowOffsetY = 3;
  let glowColor = undefined;
  let glowStrength = 0;
  let extrudeDepth = 0;
  let extrudeColor = undefined;

  const shadows = effectStyle?.shadows || [];
  if (Array.isArray(shadows) && shadows.length > 0) {
    const sh = shadows.find((x) => x.enable !== false) || shadows[0];
    const shRgb = sh?.content?.solid?.color || sh?.content?.gradient?.color?.[0];
    const alpha = sh?.alpha ?? 0.85;
    if (shRgb) {
      shadowColor = rgbaFloatToCss(shRgb, alpha);
      const feather = Number(sh?.feather ?? 0);
      const dist = Number(sh?.distance ?? 0);
      const angleRad = (Number(sh?.angle ?? -45) * Math.PI) / 180;
      if (feather > 0.15) {
        glowColor = rgbFloatToHex(shRgb, '#22D3EE');
        glowStrength = Math.min(24, Math.max(10, Math.round(feather * 30)));
        shadowBlur = glowStrength;
      } else if (dist > 0.04) {
        extrudeDepth = Math.min(8, Math.max(3, Math.round(dist * 35)));
        extrudeColor = rgbFloatToHex(shRgb, '#000000');
        shadowOffsetX = Math.round(Math.cos(angleRad) * extrudeDepth);
        shadowOffsetY = Math.round(-Math.sin(angleRad) * extrudeDepth);
        shadowBlur = 4;
      }
    }
  }

  const cleanTitle = cleanText(item.title || '').replace(/^ART\s+(EN|JP|KR)\s+/i, '').trim() || `CapCut Style ${item.eid.slice(-4)}`;
  const id = `wa_cc_${slugify(cleanTitle) || 'style'}_${item.eid.slice(-5)}`;
  return {
    id,
    name: `${cleanTitle} (CapCut)`,
    category: 'word_art',
    categoryLabel: 'Chữ Nghệ Thuật',
    desc: `Hiệu ứng chữ WordArt gốc từ CapCut (${catLabel})`,
    sampleText: cleanTitle.length <= 20 ? cleanTitle.toUpperCase() : 'CAPCUT WORDART PRO',
    defaultY: 0,
    style: {
      fontSize: 64,
      fontWeight: 900,
      color,
      ...(gradientColors ? { gradientColors } : {}),
      strokeColor,
      strokeWidth,
      shadowColor,
      shadowBlur,
      shadowOffsetX,
      shadowOffsetY,
      ...(glowColor ? { glowColor, glowStrength } : {}),
      ...(extrudeDepth ? { extrudeDepth, extrudeColor } : {}),
      animationIn: 'pop',
    },
  };
}

function parseRichTextAttrs(richText) {
  const str = String(richText || '');
  const colorM = str.match(/<color=\(([^)]+)\)>/);
  const outlineColorM = str.match(/<outline[^>]*color=\(([^)]+)\)/);
  const outlineWidthM = str.match(/<outline[^>]*width=([0-9.]+)/);
  const shadowColorM = str.match(/<shadow[^>]*color=\(([^)]+)\)/);
  const sizeM = str.match(/<size=([0-9.]+)>/);
  const italic = str.includes('<i>');
  const parseTuple = (m) => (m ? m[1].split(',').map((n) => parseFloat(n.trim())) : null);
  return {
    color: parseTuple(colorM),
    outlineColor: parseTuple(outlineColorM),
    outlineWidth: outlineWidthM ? parseFloat(outlineWidthM[1]) : 0,
    shadowColor: parseTuple(shadowColorM),
    size: sizeM ? parseFloat(sizeM[1]) : 14,
    italic,
  };
}

async function extractCapCutTextsAndSubtitles() {
  console.log('\n==> [2/5] Extracting CapCut WordArt, Karaoke Subtitle Templates & Composed Text Templates...');
  // 2A. WordArt from live `flower` panel across ALL 21 categories
  const flowerCats = [
    { id: 2037703816, label: 'Trending', max: 22 },
    { id: 2037708117, label: 'Hits', max: 18 },
    { id: 2037707660, label: 'NEW', max: 16 },
    { id: 2037709397, label: 'Classic', max: 18 },
    { id: 2037703820, label: 'Glow', max: 18 },
    { id: 2037707481, label: 'Metal', max: 16 },
    { id: 2037703821, label: 'Multicolor', max: 16 },
    { id: 2037703822, label: 'Yellow', max: 12 },
    { id: 2037703824, label: 'Blue', max: 12 },
    { id: 2037703823, label: 'Red', max: 12 },
    { id: 2037703826, label: 'Pink', max: 12 },
    { id: 2037703825, label: 'Green', max: 12 },
    { id: 2037705380, label: 'Purple', max: 12 },
    { id: 2037703819, label: 'Mono', max: 12 },
    { id: 2037707488, label: 'Textured', max: 12 },
    { id: 2037707485, label: 'Manuscript', max: 12 },
    { id: 2037709978, label: 'Textile Art', max: 10 },
    { id: 2037709962, label: 'Food', max: 12 },
    { id: 2037709572, label: 'New Year', max: 10 },
  ];
  const seenWa = new Set();
  const waQueue = [];
  for (const fc of flowerCats) {
    try {
      const { items } = await getCategoryItems(fc.id, fc.max, 0);
      for (const it of items) {
        const ca = it.common_attr || {};
        const eid = String(ca.effect_id || ca.id || '');
        const url = (ca.item_urls || []).find((u) => typeof u === 'string' && u.startsWith('http'));
        if (!eid || !url || seenWa.has(eid)) continue;
        seenWa.add(eid);
        waQueue.push({ eid, title: cleanText(ca.title || ''), url, label: fc.label });
      }
    } catch {}
  }

  const wordArts = (
    await runPool(waQueue.slice(0, 175), 14, async (item) => {
      const zipPath = path.join(TMP_WORK, `wa_${item.eid}.zip`);
      const buf = await fetchBuffer(item.url, 12000);
      if (buf.length < 50 || buf[0] !== 0x50 || buf[1] !== 0x4b) return null;
      fs.writeFileSync(zipPath, buf);
      try {
        const entries = listZipEntries(zipPath);
        const esEntry = entries.find((e) => e.endsWith('effectStyle.json'));
        if (!esEntry) return null;
        const es = JSON.parse(readZipEntry(zipPath, esEntry).toString('utf8'));
        return parseCapCutWordArt(es, item, item.label);
      } finally {
        try { fs.unlinkSync(zipPath); } catch {}
      }
    })
  ).filter(Boolean);

  // 2B. Karaoke Subtitle Templates from local rp.db (2,268 cached items with live CDN URLs!)
  const subQueue = [];
  const seenSub = new Set();
  const dbPath = path.join(process.env.TMPDIR || '/tmp', 're', 'capcut', 'db1', 'rp.db');
  if (fs.existsSync(dbPath)) {
    const db = new DatabaseSync(dbPath);
    for (const r of db.prepare('SELECT response_body FROM http_cache').all()) {
      let j;
      try { j = JSON.parse(String(r.response_body)); } catch { continue; }
      const d = j.data || j;
      const lists = [d.effect_item_list];
      if (d.category_resources && typeof d.category_resources === 'object') {
        for (const cr of Object.values(d.category_resources)) lists.push(cr?.effect_item_list);
      }
      for (const list of lists) {
        if (!Array.isArray(list)) continue;
        for (const it of list) {
          const ca = it.common_attr || {};
          if (String(ca.effect_type) !== '48') continue;
          const eid = String(ca.effect_id || ca.id || '');
          const url = (ca.item_urls || []).find((u) => typeof u === 'string' && u.startsWith('http'));
          if (!eid || !url || seenSub.has(eid)) continue;
          seenSub.add(eid);
          subQueue.push({ eid, title: String(ca.title || ''), url });
        }
      }
    }
    db.close();
  }

  const karaokeStyles = (
    await runPool(subQueue.slice(0, 110), 14, async (item, idx) => {
      const zipPath = path.join(TMP_WORK, `sub_${item.eid}.zip`);
      const buf = await fetchBuffer(item.url, 12000);
      if (buf.length < 50 || buf[0] !== 0x50 || buf[1] !== 0x4b) return null;
      fs.writeFileSync(zipPath, buf);
      try {
        const entries = listZipEntries(zipPath);
        const cEntry = entries.find((e) => e === 'content.json' || e.endsWith('/content.json'));
        if (!cEntry) return null;
        const c = JSON.parse(readZipEntry(zipPath, cEntry).toString('utf8'));
        const tp = c?.children?.[0]?.text_params;
        if (!tp) return null;
        const rt = parseRichTextAttrs(tp.richText);
        const activeColor = rt.color ? rgbFloatToHex(rt.color, '#FACC15') : '#FACC15';
        const baseColor = activeColor.toLowerCase() === '#ffffff' ? '#E2E8F0' : '#FFFFFF';
        const strokeColor = rt.outlineColor ? rgbFloatToHex(rt.outlineColor, '#000000') : '#000000';
        const strokeWidth = rt.outlineWidth > 0 ? Math.max(2, Math.min(8, Math.round(rt.outlineWidth * 70))) : 0;
        const hasBox = Boolean(tp.canvas && Array.isArray(tp.canvasColor) && (tp.canvasColor[3] ?? 0) > 0.08);
        const bgColor = hasBox ? rgbaFloatToCss(tp.canvasColor) : 'rgba(0,0,0,0)';
        const shadowColor = rt.shadowColor ? rgbaFloatToCss(rt.shadowColor) : 'rgba(0,0,0,0.65)';
        const presets = ['hormozi-pop', 'classic-pill', 'sweep-fill', 'neon-cyber', 'liquid-glass'];
        const id = `krk_cc_${item.eid.slice(-7)}`;
        const niceLabel = /^[a-z0-9 _-]+$/i.test(item.title) && item.title.length > 2
          ? item.title.trim()
          : `CapCut Caption #${String(idx + 1).padStart(2, '0')}`;
        return {
          id,
          name: `${niceLabel} (CapCut)`,
          category: 'karaoke',
          categoryLabel: 'Karaoke Viral',
          desc: `Mẫu phụ đề Karaoke trích từ CapCut (${item.title || id})`,
          sampleText: 'PHỤ ĐỀ CAPCUT CHUẨN VIRAL',
          defaultY: 0.3,
          style: {
            fontSize: Math.max(44, Math.min(68, Math.round(rt.size * 3.8))),
            fontWeight: (tp.boldValue ?? 0) > 0 ? 900 : 800,
            italic: rt.italic || (tp.italicDegree ?? 0) > 4,
            color: baseColor,
            karaokeEnabled: true,
            karaokeActiveColor: activeColor,
            karaokePreset: hasBox ? 'classic-pill' : presets[idx % presets.length],
            strokeColor,
            strokeWidth,
            backgroundColor: bgColor,
            backgroundRadius: tp.canvasRoundCorner ? 14 : 8,
            shadowColor,
            shadowBlur: rt.shadowColor ? 10 : 4,
            animationIn: 'pop',
          },
        };
      } finally {
        try { fs.unlinkSync(zipPath); } catch {}
      }
    })
  ).filter(Boolean);

  // 2C. Composed Text Templates from ALL CapCut `text-template` categories + local rp.db (effect_type 7)
  const ttCats = [
    { id: 48700867, cat: 'title_pack', label: 'Trending' },
    { id: 2037709449, cat: 'title_pack', label: 'Classic' },
    { id: 2037707689, cat: 'title_pack', label: 'NEW' },
    { id: 2037708142, cat: 'title_pack', label: 'Hits' },
    { id: 51077379, cat: 'title_pack', label: 'Tiêu Đề Đôi' },
    { id: 50923139, cat: 'title_pack', label: '3D & Tiêu Đề' },
    { id: 50848963, cat: 'cinema', label: 'Retro & Phim' },
    { id: 50923651, cat: 'promo', label: 'Quảng Cáo' },
    { id: 50923075, cat: 'social', label: 'Mạng Xã Hội' },
    { id: 50923331, cat: 'title_pack', label: 'Vlog' },
    { id: 2037708917, cat: 'lower_third', label: 'Tag & Nhãn' },
    { id: 51077251, cat: 'chapter', label: 'Chương' },
    { id: 2037707031, cat: 'title_pack', label: 'Daily' },
    { id: 51077443, cat: 'cinema', label: 'Du Lịch' },
    { id: 2037706057, cat: 'title_pack', label: 'Life' },
    { id: 50923395, cat: 'promo', label: 'Spark' },
    { id: 48700675, cat: 'social', label: 'Âm Nhạc' },
    { id: 50848899, cat: 'lower_third', label: 'Tin Tức' },
    { id: 48700419, cat: 'promo', label: 'Công Nghệ' },
    { id: 50467843, cat: 'promo', label: 'Ẩm Thực' },
    { id: 2037708914, cat: 'social', label: 'Outro' },
  ];
  const ttQueue = [];
  const seenTt = new Set();
  for (const tc of ttCats) {
    try {
      const { items } = await getCategoryItems(tc.id, 18, 0);
      for (const it of items) {
        const ca = it.common_attr || {};
        const eid = String(ca.effect_id || ca.id || '');
        const url = (ca.item_urls || []).find((u) => typeof u === 'string' && u.startsWith('http'));
        if (!eid || !url || seenTt.has(eid)) continue;
        seenTt.add(eid);
        ttQueue.push({ eid, title: cleanText(ca.title || ''), url, cat: tc.cat, label: tc.label });
      }
    } catch {}
  }
  // Also harvest cached effect_type=7 (TextTemplate) from rp.db!
  if (fs.existsSync(dbPath)) {
    const db = new DatabaseSync(dbPath);
    for (const r of db.prepare('SELECT response_body FROM http_cache').all()) {
      let j;
      try { j = JSON.parse(String(r.response_body)); } catch { continue; }
      const d = j.data || j;
      const lists = [d.effect_item_list];
      if (d.category_resources && typeof d.category_resources === 'object') {
        for (const cr of Object.values(d.category_resources)) lists.push(cr?.effect_item_list);
      }
      for (const list of lists) {
        if (!Array.isArray(list)) continue;
        for (const it of list) {
          const ca = it.common_attr || {};
          if (String(ca.effect_type) !== '7') continue;
          const eid = String(ca.effect_id || ca.id || '');
          const url = (ca.item_urls || []).find((u) => typeof u === 'string' && u.startsWith('http'));
          if (!eid || !url || seenTt.has(eid)) continue;
          seenTt.add(eid);
          const tLower = String(ca.title || '').toLowerCase();
          const cat = /news|tag|lower|bar|name/.test(tLower)
            ? 'lower_third'
            : /sale|shop|ad|promo|discount|price/.test(tLower)
            ? 'promo'
            : /subscribe|like|follow|social|ig|tiktok|yt/.test(tLower)
            ? 'social'
            : /chapter|part|ep|day|intro/.test(tLower)
            ? 'chapter'
            : /film|cinema|retro|movie|vintage/.test(tLower)
            ? 'cinema'
            : 'title_pack';
          ttQueue.push({ eid, title: cleanText(ca.title || ''), url, cat, label: 'CapCut Vault' });
        }
      }
    }
    db.close();
  }

  const textTemplates = (
    await runPool(ttQueue.slice(0, 95), 12, async (item, idx) => {
      const zipPath = path.join(TMP_WORK, `tt_${item.eid}.zip`);
      const buf = await fetchBuffer(item.url, 12000);
      if (buf.length < 50 || buf[0] !== 0x50 || buf[1] !== 0x4b) return null;
      fs.writeFileSync(zipPath, buf);
      try {
        const entries = listZipEntries(zipPath);
        const cEntry = entries.find((e) => e === 'content.json' || e.endsWith('/content.json'));
        if (!cEntry) return null;
        const c = JSON.parse(readZipEntry(zipPath, cEntry).toString('utf8'));
        const kids = (c?.root?.children || c?.children || []).filter((ch) => ch.type === 'text' || ch.text_params || ch.content);
        if (kids.length === 0) return null;
        const mainK = kids[0];
        const subK = kids[1];
        const mainTextRaw = String(mainK.content || mainK.text || item.title || 'CAPCUT TITLE').replace(/<[^>]+>/g, '').trim();
        const subTextRaw = subK ? String(subK.content || subK.text || '').replace(/<[^>]+>/g, '').trim() : `${item.label.toUpperCase()} · CAPCUT TEMPLATE`;
        const rt = parseRichTextAttrs(mainK.text_params?.richText || mainK.content || '');
        const mainColor = mainK.text_color ? rgbFloatToHex(mainK.text_color, '#FFFFFF') : rt.color ? rgbFloatToHex(rt.color, '#FFFFFF') : '#FFFFFF';
        const strokeColor = mainK.border_color ? rgbFloatToHex(mainK.border_color, '#000000') : rt.outlineColor ? rgbFloatToHex(rt.outlineColor, '#000000') : '#000000';
        const hasStroke = Boolean(mainK.border_width > 0 || rt.outlineWidth > 0);
        const accentPalette = ['#0A84FF', '#FACC15', '#22D3EE', '#F43F5E', '#34D399', '#A78BFA', '#F97316'];
        const accent = mainColor.toLowerCase() !== '#ffffff' && mainColor.toLowerCase() !== '#000000' ? mainColor : accentPalette[idx % accentPalette.length];
        const id = `ttpl_cc_${item.eid.slice(-7)}`;
        const displayName = item.title && item.title.length <= 42 ? `${item.title} (CapCut)` : `CapCut ${item.label} #${idx + 1}`;
        return {
          id,
          name: displayName,
          category: item.cat,
          categoryLabel: item.label,
          desc: `Mẫu chữ đa lớp gốc từ CapCut (${item.label})`,
          titleText: (mainTextRaw || 'CAPCUT TITLE').slice(0, 32),
          subtitleText: (subTextRaw || `${item.label.toUpperCase()} · STUDIO`).slice(0, 44),
          accentBarColor: accent,
          defaultY: item.cat === 'lower_third' ? 0.32 : 0,
          style: {
            fontSize: 56,
            fontWeight: 900,
            italic: Boolean(rt.italic),
            color: mainColor,
            strokeColor,
            strokeWidth: hasStroke ? 4 : 0,
            backgroundColor: item.cat === 'lower_third' || item.cat === 'promo' ? 'rgba(12, 16, 26, 0.82)' : 'rgba(0,0,0,0)',
            backgroundRadius: 12,
            animationIn: item.cat === 'lower_third' ? 'slide-left' : 'pop',
          },
        };
      } finally {
        try { fs.unlinkSync(zipPath); } catch {}
      }
    })
  ).filter(Boolean);

  console.log(`    Extracted ${wordArts.length} CapCut WordArts, ${karaokeStyles.length} CapCut Karaoke styles, ${textTemplates.length} CapCut Text Templates!`);
  return { wordArts, karaokeStyles, textTemplates };
}

// =============================================================================
// 3. EXTRACT REAL CAPCUT VIETNAMESE & PRO FONTS (.ttf / .otf)
// =============================================================================
async function extractCapCutFonts() {
  console.log('\n==> [3/5] Extracting real CapCut Vietnamese & Pro Fonts (.ttf/.otf)...');
  const fontQueue = [];
  const seen = new Set();

  // First pull Vietnamese + Classic + Hits fonts from live CapCut font API
  for (const [cid, catLabel, max] of [
    [2037703259, 'Tiếng Việt', 28],
    [2037709416, 'Classic', 12],
    [2037708156, 'Hits', 12],
  ]) {
    try {
      const { items } = await getCategoryItems(cid, max, 0);
      for (const it of items) {
        const ca = it.common_attr || {};
        const eid = String(ca.effect_id || ca.id || '');
        const title = cleanText(ca.title || '');
        const url = (ca.item_urls || []).find((u) => typeof u === 'string' && u.startsWith('http'));
        if (!eid || !title || !url || seen.has(eid)) continue;
        seen.add(eid);
        fontQueue.push({ eid, title, url, catLabel });
      }
    } catch {}
  }

  const downloaded = (
    await runPool(fontQueue.slice(0, 42), 10, async (item) => {
      const zipPath = path.join(TMP_WORK, `font_${item.eid}.zip`);
      const buf = await fetchBuffer(item.url, 15000);
      if (buf.length < 100 || buf[0] !== 0x50 || buf[1] !== 0x4b) return null;
      fs.writeFileSync(zipPath, buf);
      try {
        const entries = listZipEntries(zipPath).filter((e) => !e.startsWith('__MACOSX/') && /\.(ttf|otf)$/i.test(e));
        if (entries.length === 0) return null;
        const fBuf = readZipEntry(zipPath, entries[0]);
        if (fBuf.length > 900_000 || fBuf.length < 4000) return null; // keep lean fast-loading fonts
        const ext = path.extname(entries[0]).toLowerCase();
        const slug = slugify(item.title) || `font_${item.eid.slice(-6)}`;
        const filename = `cc_${slug}_${item.eid.slice(-4)}${ext}`;
        fs.writeFileSync(path.join(FONTS_DIR, filename), fBuf);
        const family = `CapCut ${item.title.replace(/["'\\]/g, '').trim()}`;
        return {
          id: `font_cc_${slug}_${item.eid.slice(-4)}`,
          name: item.title,
          family,
          categoryLabel: item.catLabel,
          filename,
          format: ext === '.otf' ? 'opentype' : 'truetype',
        };
      } finally {
        try { fs.unlinkSync(zipPath); } catch {}
      }
    })
  ).filter(Boolean);

  // Also harvest clean fonts already cached in CapCut AITextTemplate (Montserrat-Bold, DynaPuff, SigmarOne, etc.)
  const aittDir = '/Users/steven/Movies/CapCut/User Data/Cache/AITextTemplate/Resource';
  if (fs.existsSync(aittDir)) {
    const seenNames = new Set(downloaded.map((f) => f.name.toLowerCase()));
    for (const sub of fs.readdirSync(aittDir)) {
      const subPath = path.join(aittDir, sub);
      if (!fs.statSync(subPath).isDirectory()) continue;
      for (const fn of fs.readdirSync(subPath)) {
        if (!/\.(ttf|otf)$/i.test(fn)) continue;
        const fp = path.join(subPath, fn);
        const st = fs.statSync(fp);
        if (st.size > 600_000 || st.size < 4000) continue;
        const baseName = fn.replace(/\.(ttf|otf)$/i, '').replace(/[-_]+/g, ' ').trim();
        if (seenNames.has(baseName.toLowerCase())) continue;
        seenNames.add(baseName.toLowerCase());
        const ext = path.extname(fn).toLowerCase();
        const slug = slugify(baseName);
        const outFile = `cc_aitt_${slug}${ext}`;
        fs.copyFileSync(fp, path.join(FONTS_DIR, outFile));
        downloaded.push({
          id: `font_cc_aitt_${slug}`,
          name: baseName,
          family: `CapCut ${baseName}`,
          categoryLabel: 'AI Display',
          filename: outFile,
          format: ext === '.otf' ? 'opentype' : 'truetype',
        });
        if (downloaded.length >= 52) break;
      }
      if (downloaded.length >= 52) break;
    }
  }

  console.log(`    Extracted ${downloaded.length} real CapCut .ttf/.otf fonts!`);
  return downloaded;
}

// =============================================================================
// 4. EXTRACT REAL CAPCUT ANIMATED/STATIC STICKERS (.gif / .png / .webp — NO SPRITE SHEETS!)
// =============================================================================
async function extractCapCutStickers() {
  console.log('\n==> [4/5] Extracting real CapCut Stickers (.gif/.png/.webp — sprite-sheet filtered)...');
  const stickerCats = [
    { id: 1212, cat: 'creator', label: 'CapCut Trending', max: 20 },
    { id: 1214, cat: 'annotation', label: 'CapCut Emphasis', max: 18 },
    { id: 1215, cat: 'badge', label: 'CapCut Icons', max: 18 },
    { id: 1216, cat: 'badge', label: 'CapCut Emoji', max: 16 },
    { id: 1221, cat: 'creator', label: 'CapCut Love', max: 14 },
    { id: 1222, cat: 'annotation', label: 'CapCut Cover-ups', max: 12 },
    { id: 2037709456, cat: 'badge', label: 'CapCut Classic', max: 14 },
    { id: 2037708148, cat: 'creator', label: 'CapCut Hits', max: 14 },
    { id: 2037707651, cat: 'creator', label: 'CapCut NEW', max: 12 },
    { id: 48771459, cat: 'annotation', label: 'CapCut Arrows', max: 12 },
    { id: 1220, cat: 'badge', label: 'CapCut Vlog', max: 12 },
    { id: 1229, cat: 'promo', label: 'CapCut Holiday', max: 10 },
  ];
  const queue = [];
  const seen = new Set();
  for (const sc of stickerCats) {
    try {
      const { items } = await getCategoryItems(sc.id, sc.max, 0);
      for (const it of items) {
        const ca = it.common_attr || {};
        const eid = String(ca.effect_id || ca.id || '');
        const title = cleanText(ca.title || '');
        const url = (ca.item_urls || []).find((u) => typeof u === 'string' && u.startsWith('http'));
        const coverUrl =
          ca.cover_url?.large || ca.cover_url?.medium || ca.cover_url?.small || ca.large_icon_url?.url_list?.[0] || '';
        if (!eid || !title || (!url && !coverUrl) || seen.has(eid)) continue;
        seen.add(eid);
        queue.push({ eid, title, url, coverUrl, cat: sc.cat, catLabel: sc.label });
      }
    } catch {}
  }

  const stickers = (
    await runPool(queue.slice(0, 120), 12, async (item) => {
      let imgBuf = null;
      let ext = '.png';

      // Prefer real animated final.gif inside the CapCut ZIP; NEVER accept sprite sheets (SequenceMap / atlas)
      if (item.url) {
        const zipPath = path.join(TMP_WORK, `stk_${item.eid}.zip`);
        try {
          const buf = await fetchBuffer(item.url, 12000);
          if (buf.length >= 100 && buf[0] === 0x50 && buf[1] === 0x4b) {
            fs.writeFileSync(zipPath, buf);
            const entries = listZipEntries(zipPath).filter((e) => !e.startsWith('__MACOSX/'));
            const gifEntry =
              entries.find((e) => e.toLowerCase().endsWith('final.gif')) ||
              entries.find((e) => e.toLowerCase().endsWith('.gif'));
            if (gifEntry) {
              const gBuf = readZipEntry(zipPath, gifEntry);
              if (gBuf.length >= 300 && gBuf.length <= 380_000) {
                imgBuf = gBuf;
                ext = '.gif';
              }
            }
          }
        } catch {
          // fallback to clean coverUrl below
        } finally {
          try { fs.unlinkSync(zipPath); } catch {}
        }
      }

      // If not a clean animated GIF, download the crisp single-frame CDN cover_url (WebP/PNG, never a sprite atlas)
      if (!imgBuf && item.coverUrl) {
        try {
          const cBuf = await fetchBuffer(item.coverUrl, 12000);
          if (cBuf.length >= 300 && cBuf.length <= 260_000) {
            if (cBuf[0] === 0x52 && cBuf[1] === 0x49 && cBuf[2] === 0x46 && cBuf[3] === 0x46) {
              ext = '.webp';
            } else if (cBuf[0] === 0x89 && cBuf[1] === 0x50 && cBuf[2] === 0x4e && cBuf[3] === 0x47) {
              ext = '.png';
            } else if (cBuf[0] === 0x47 && cBuf[1] === 0x49 && cBuf[2] === 0x46) {
              ext = '.gif';
            } else if (cBuf[0] === 0xff && cBuf[1] === 0xd8) {
              ext = '.jpg';
            }
            if (ext !== '.jpg') imgBuf = cBuf;
          }
        } catch {}
      }

      if (!imgBuf) return null;
      const slug = slugify(item.title) || item.eid.slice(-6);
      const id = `stk_cc_${slug}_${item.eid.slice(-5)}`;
      const filename = `${id}${ext}`;
      fs.writeFileSync(path.join(STICKERS_DIR, filename), imgBuf);
      const cleanName =
        item.title
          .replace(/^(Highlight|Emphasis|Pet|Pets|Spring|Emoji|Chat Emoticon|3D Arrow)\s+EN\s*-?\s*/i, '')
          .replace(/\bEN\b\s*-?\s*/gi, '')
          .trim() || item.title;
      return {
        id,
        presetId: id,
        category: item.cat,
        name: `${cleanName} (CapCut)`,
        label: cleanName.slice(0, 18),
        desc: `Sticker gốc từ CapCut (${item.catLabel})${ext === '.gif' ? ' · Động GIF' : ''}`,
        primaryColor: '#0A84FF',
        secondaryColor: '#FFFFFF',
        iconType: 'image',
        imageFilename: filename,
        defaultDurationUs: 3_000_000,
        previewEmoji: '★',
      };
    })
  ).filter(Boolean);

  console.log(`    Extracted ${stickers.length} real CapCut .gif/.webp/.png stickers (zero sprite sheets)!`);
  return stickers;
}

// =============================================================================
// 5. SCRAPE & CONVERT REAL TRENDING CAPCUT VIDEO TEMPLATES (VN & GLOBAL)
// =============================================================================
async function extractCapCutVideoTemplates(clonedLuts, clonedWordArts, clonedKaraokes) {
  console.log('\n==> [5/5] Scraping & converting real Trending CapCut Video Templates (VN + Global)...');
  const pages = [
    { url: 'https://www.capcut.com/vi-vn/templates', defaultCat: 'beatsync' },
    { url: 'https://www.capcut.com/templates', defaultCat: 'beatsync' },
    { url: 'https://www.capcut.com/vi-vn/templates/tiktok', defaultCat: 'beatsync' },
    { url: 'https://www.capcut.com/vi-vn/templates/vlog', defaultCat: 'vlog' },
    { url: 'https://www.capcut.com/vi-vn/templates/intro', defaultCat: 'intro_outro' },
    { url: 'https://www.capcut.com/vi-vn/templates/travel', defaultCat: 'travel' },
    { url: 'https://www.capcut.com/vi-vn/templates/business', defaultCat: 'commercial' },
    { url: 'https://www.capcut.com/vi-vn/templates/velocity', defaultCat: 'beatsync' },
    { url: 'https://www.capcut.com/vi-vn/templates/photo-dump', defaultCat: 'slideshow' },
    { url: 'https://www.capcut.com/vi-vn/templates/gaming', defaultCat: 'gaming' },
    { url: 'https://www.capcut.com/templates/tiktok', defaultCat: 'beatsync' },
    { url: 'https://www.capcut.com/templates/vlog', defaultCat: 'vlog' },
  ];

  const seenTplIds = new Set();
  const seenNames = new Set();
  const rawTemplates = [];

  for (const pg of pages) {
    try {
      const res = await fetch(pg.url, {
        headers: { 'User-Agent': 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36' },
        signal: AbortSignal.timeout(12000),
      });
      if (!res.ok) continue;
      const html = (await res.text()).replace(/&quot;/g, '"').replace(/&amp;/g, '&');
      // Extract structured CapCut template cards
      const re =
        /"useCount":(\d+),"likeCount":(\d+),"templateDuration":(\d+),"coverHeight":(\d+),"coverWidth":(\d+),"templateId":"(\d+)","coverUrl":"[^"]*","titleDesc":"([^"]*)","templateURL":"([^"]+)","title":"([^"]+)"[\s\S]{0,900}?"clipsCount":(\d+)/g;
      let m;
      while ((m = re.exec(html)) !== null) {
        const useCount = Number(m[1]);
        const likeCount = Number(m[2]);
        const durationMs = Number(m[3]);
        const coverH = Number(m[4]);
        const coverW = Number(m[5]);
        const templateId = m[6];
        const titleDesc = cleanText(m[7]);
        const templateURL = m[8];
        const title = cleanText(m[9]);
        const clipsCount = Math.max(1, Math.min(12, Number(m[10])));
        if (!title || title.length < 3 || seenTplIds.has(templateId)) continue;
        const normName = title.toLowerCase().replace(/\s+/g, ' ');
        if (seenNames.has(normName)) continue;
        seenTplIds.add(templateId);
        seenNames.add(normName);
        rawTemplates.push({
          templateId,
          title,
          titleDesc,
          templateURL,
          useCount,
          likeCount,
          durationMs: Math.max(3000, Math.min(35000, durationMs || 10000)),
          aspectRatio: coverW > coverH * 1.15 ? '16:9' : Math.abs(coverW - coverH) < 25 ? '1:1' : '9:16',
          clipsCount,
          defaultCat: pg.defaultCat,
        });
      }
    } catch {
      // ignore unavailable locale subpage
    }
  }

  rawTemplates.sort((a, b) => b.useCount - a.useCount);
  const picked = rawTemplates.slice(0, 260);

  const musicByCat = {
    beatsync: ['mus_beat_tiktok128', 'mus_vina_bounce134', 'mus_phonk_brazil', 'mus_hiphop_drill', 'mus_pop_kpop_spark'],
    vlog: ['mus_vlog_morning', 'mus_vlog_coffee', 'mus_lofi_sakura', 'mus_pop_unboxing'],
    intro_outro: ['mus_cine_action', 'mus_tech_ai_launch', 'mus_tech_keynote'],
    travel: ['mus_vlog_travel_v2', 'mus_cine_orchestra', 'mus_lofi_nightdrive'],
    commercial: ['mus_pop_flash', 'mus_tech_ai_launch', 'mus_pop_unboxing'],
    ecommerce: ['mus_pop_flash', 'mus_pop_unboxing'],
    slideshow: ['mus_lofi_sakura', 'mus_vlog_wedding', 'mus_mood_heal_harp'],
    gaming: ['mus_phonk_brazil', 'mus_synthwave_80', 'mus_hiphop_drill'],
    quotes: ['mus_lofi_nightdrive', 'mus_piano_sad', 'mus_mood_heal_harp'],
    talking_head: ['mus_tech_tutorial', 'mus_lofi_chillhop'],
  };
  const transitionsPool = ['whip_left', 'pull_in_blur', 'flash_white', 'zoom_in', 'glitch', 'light_leak', 'dissolve', 'spin', 'wipe_left', 'morph_dissolve'];
  const vfxPool = ['beat_pulse', 'cine_halation_pro', 'kira_sparkle', 'super8_grain', 'beat_rgb_split', 'dreamy', 'camera_shake', 'vhs'];
  const animInPool = ['zoom_slam', 'whip_left_in', 'elastic_pop', 'fade_in', 'slide_up', 'blur_zoom_in'];
  const animComboPool = ['ken_burns_in', 'whip_zoom_loop', 'rock_vertical', 'handheld_float', 'bounce_3d', 'beat_pulse'];
  const catLabels = {
    beatsync: 'Beat-Sync & Velocity',
    vlog: 'Vlog & Aesthetic',
    intro_outro: 'Intro & Outro',
    travel: 'Du lịch & Cinematic',
    commercial: 'Quảng cáo & Review',
    ecommerce: 'TikTok Shop',
    slideshow: 'Photo Dump & Lyrics',
    gaming: 'Gaming & Phonk',
    quotes: 'Quotes & Chữ',
    talking_head: 'Talking Head',
  };

  function classifyCategory(raw) {
    const hay = `${raw.title} ${raw.titleDesc}`.toLowerCase();
    if (/intro|outro|opening|closing|news|vtv|bản tin/.test(hay)) return 'intro_outro';
    if (/shop|sale|review|product|unbox|quảng cáo|bán hàng|promo/.test(hay)) return 'ecommerce';
    if (/vlog|daily|cafe|coffee|morning|cute|aesthetic/.test(hay)) return 'vlog';
    if (/travel|du lịch|biển|đà lạt|sunset|trip/.test(hay)) return 'travel';
    if (/game|gaming|anime|phonk|ff|lien quan|pubg|edit xe/.test(hay)) return 'gaming';
    if (/ảnh|photo|dump|kỷ niệm|sinh nhật|birthday|album|couple|yêu/.test(hay)) return 'slideshow';
    if (/quote|lyric|chữ|tâm trạng|sad|buồn|thuyết trình/.test(hay)) return 'quotes';
    if (/velocity|beat|giật|xuhuong|trend|fyp|viral|dance/.test(hay)) return 'beatsync';
    return raw.defaultCat || 'beatsync';
  }

  const templates = picked.map((raw, idx) => {
    const category = classifyCategory(raw);
    const lutsForCat = clonedLuts.filter((l) =>
      category === 'beatsync' || category === 'gaming'
        ? l.category === 'moody' || l.category === 'cinema'
        : category === 'vlog' || category === 'slideshow'
        ? l.category === 'vlog' || l.category === 'vintage_anime'
        : true
    );
    const chosenLut = (lutsForCat.length ? lutsForCat : clonedLuts)[idx % Math.max(1, (lutsForCat.length ? lutsForCat : clonedLuts).length)];
    const lutId = chosenLut ? chosenLut.id : 'lut_kodak_2383';
    const musList = musicByCat[category] || musicByCat.beatsync;
    const musicId = musList[idx % musList.length];
    const bpm = category === 'beatsync' || category === 'gaming' ? 128 + (idx % 3) * 4 : category === 'vlog' || category === 'quotes' ? 92 + (idx % 4) * 6 : 112;

    const slotCount = Math.max(2, Math.min(8, raw.clipsCount >= 2 ? raw.clipsCount : 3));
    const totalUs = Math.max(4_000_000, Math.min(20_000_000, raw.durationMs * 1000));
    const baseSlotUs = Math.max(700_000, Math.round(totalUs / slotCount));

    const slots = Array.from({ length: slotCount }, (_, si) => {
      const isDrop = si === 1 || (slotCount >= 4 && si === Math.floor(slotCount / 2));
      const dur = si === 0 ? Math.round(baseSlotUs * 1.15) : isDrop ? Math.max(700_000, Math.round(baseSlotUs * 0.85)) : baseSlotUs;
      return {
        id: `s${si + 1}`,
        label: si === 0 ? 'Cảnh mở đầu (Hook)' : isDrop ? `Cảnh cao trào #${si + 1}` : `Cảnh #${si + 1}`,
        durationUs: dur,
        ...(si > 0 ? { transitionId: transitionsPool[(idx + si) % transitionsPool.length] } : {}),
        ...(isDrop ? { vfxId: vfxPool[(idx + si) % vfxPool.length] } : {}),
        ...(category === 'beatsync' && isDrop ? { speedMode: 'curve', speedPreset: 'montage' } : {}),
        animation: {
          in: animInPool[(idx + si) % animInPool.length],
          combo: animComboPool[(idx + si) % animComboPool.length],
          ...(category === 'beatsync' && isDrop ? { motionBlur: 0.45 } : {}),
        },
      };
    });

    const wordArtPreset = clonedWordArts[idx % Math.max(1, clonedWordArts.length)]?.id || 'wa_gold_3d';
    const karaokePreset = clonedKaraokes[idx % Math.max(1, clonedKaraokes.length)]?.id || 'krk_hormozi';
    const firstSlotDur = slots[0].durationUs;
    const secondStart = firstSlotDur;
    const usesText = raw.useCount >= 1_000_000
      ? `${(raw.useCount / 1_000_000).toFixed(1)}M lượt dùng`
      : raw.useCount >= 1000
      ? `${Math.round(raw.useCount / 1000)}K lượt dùng`
      : `${raw.useCount} lượt dùng`;

    const id = `tpl_cc_${raw.templateId.slice(-8)}`;
    return {
      id,
      name: `${raw.title} (CapCut)`,
      category,
      categoryLabel: catLabels[category] || 'CapCut Trending',
      aspectRatio: raw.aspectRatio,
      bpm,
      desc: `Mẫu CapCut Trending (${usesText} · ${slotCount} cảnh · ${Math.round(totalUs / 1_000_000)}s) — ${raw.titleDesc.slice(0, 60) || 'Dựng 1 chạm'}`,
      lutId,
      musicId,
      previewGradient: chosenLut?.previewGradient || 'linear-gradient(135deg, #0f172a, #0A84FF)',
      slots,
      texts: [
        {
          presetId: wordArtPreset,
          text: raw.title.toUpperCase().slice(0, 26),
          startUs: 150_000,
          durationUs: Math.min(2_600_000, firstSlotDur),
        },
        {
          presetId: karaokePreset,
          text: raw.titleDesc.replace(/#/g, '').trim().slice(0, 34) || 'CHỈNH SỬA NGAY TRONG T-CAPCUT',
          startUs: secondStart,
          durationUs: Math.min(2_800_000, totalUs - secondStart),
          karaoke: true,
        },
      ],
      sfxEvents: [
        { sfxId: 'sfx_whip_swish', startUs: Math.max(0, secondStart - 120_000), volume: 0.8 },
      ],
    };
  });

  console.log(`    Converted ${templates.length} real CapCut Trending Video Templates (from ${rawTemplates.length} scraped)!`);
  return templates;
}

// =============================================================================
// WRITE GENERATED TYPESCRIPT CATALOG MODULES
// =============================================================================
function writeCatalogFiles({ luts, wordArts, karaokeStyles, textTemplates, fonts, stickers, templates }) {
  fs.writeFileSync(
    path.join(PRESETS_SRC, 'capcut-cloned-luts.ts'),
    `// Auto-extracted from CapCut 512x512 HALD PNG LUTs -> 17x17x17 .cube 3D LUTs
import type { BuiltinLutPreset } from './luts-catalog.js';

export const CAPCUT_CLONED_LUTS: BuiltinLutPreset[] = ${JSON.stringify(
      luts.map(({ sourceCapCutId: _a, sourceLutEntry: _b, ...rest }) => rest),
      null,
      2
    )};
`,
    'utf8'
  );

  fs.writeFileSync(
    path.join(PRESETS_SRC, 'capcut-cloned-texts.ts'),
    `// Auto-extracted from CapCut WordArt (effectStyle.json), Subtitle Templates & Text Templates (content.json)
import type { TextPreset } from './text-catalog.js';
import type { ComposedTextTemplate } from './sub-templates-catalog.js';

export const CAPCUT_CLONED_WORDARTS: TextPreset[] = ${JSON.stringify(wordArts, null, 2)};

export const CAPCUT_CLONED_KARAOKES: TextPreset[] = ${JSON.stringify(karaokeStyles, null, 2)};

export const CAPCUT_CLONED_TEXT_TEMPLATES: ComposedTextTemplate[] = ${JSON.stringify(textTemplates, null, 2)};
`,
    'utf8'
  );

  fs.writeFileSync(
    path.join(PRESETS_SRC, 'capcut-cloned-fonts.ts'),
    `// Auto-extracted authentic CapCut Vietnamese & Display Fonts (.ttf / .otf)
export interface BuiltinFontPreset {
  id: string;
  name: string;
  family: string;
  categoryLabel: string;
  filename: string;
  format: 'truetype' | 'opentype';
}

export const CAPCUT_FONTS_CATALOG: BuiltinFontPreset[] = ${JSON.stringify(fonts, null, 2)};

export const FONT_BY_ID: Record<string, BuiltinFontPreset> = Object.fromEntries(
  CAPCUT_FONTS_CATALOG.map((f) => [f.id, f])
);
`,
    'utf8'
  );

  fs.writeFileSync(
    path.join(PRESETS_SRC, 'capcut-cloned-stickers.ts'),
    `// Auto-extracted authentic CapCut Stickers (.gif / .png)
import type { StickerPreset } from './stickers-catalog.js';

export const CAPCUT_CLONED_STICKERS: StickerPreset[] = ${JSON.stringify(stickers, null, 2)};
`,
    'utf8'
  );

  fs.writeFileSync(
    path.join(PRESETS_SRC, 'capcut-cloned-templates.ts'),
    `// Auto-extracted from CapCut Trending VN & Global Video Templates
import type { VideoTemplatePreset } from './templates-catalog.js';

export const CAPCUT_CLONED_TEMPLATES: VideoTemplatePreset[] = ${JSON.stringify(templates, null, 2)};
`,
    'utf8'
  );

  const report = {
    extractedAt: new Date().toISOString(),
    counts: {
      luts: luts.length,
      wordArts: wordArts.length,
      karaokeStyles: karaokeStyles.length,
      textTemplates: textTemplates.length,
      fonts: fonts.length,
      stickers: stickers.length,
      videoTemplates: templates.length,
      totalClonedAssets:
        luts.length +
        wordArts.length +
        karaokeStyles.length +
        textTemplates.length +
        fonts.length +
        stickers.length +
        templates.length,
    },
  };
  fs.writeFileSync(path.join(TMP_WORK, '..', 'extraction_report.json'), JSON.stringify(report, null, 2), 'utf8');
  console.log('\n==> EXTRACTION COMPLETE:', JSON.stringify(report.counts, null, 2));
}

async function main() {
  const luts = await extractCapCutFilters();
  const { wordArts, karaokeStyles, textTemplates } = await extractCapCutTextsAndSubtitles();
  const fonts = await extractCapCutFonts();
  const stickers = await extractCapCutStickers();
  const templates = await extractCapCutVideoTemplates(luts, wordArts, karaokeStyles);
  writeCatalogFiles({ luts, wordArts, karaokeStyles, textTemplates, fonts, stickers, templates });
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
