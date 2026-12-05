import fs from 'node:fs/promises';
import path from 'node:path';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { fileURLToPath } from 'node:url';
import {
  AUDIO_MUSIC_CATALOG,
  AUDIO_SFX_CATALOG,
  CAPCUT_FONTS_CATALOG,
  DEMO_SCENES_CATALOG,
  LUTS_CATALOG,
  STICKERS_CATALOG,
  STOCK_MEDIA_CATALOG,
} from '../dist/index.js';

const execFileAsync = promisify(execFile);
const __dirname = path.dirname(fileURLToPath(import.meta.url));

function readArgValue(flag) {
  const idx = process.argv.indexOf(flag);
  if (idx >= 0 && idx + 1 < process.argv.length) return process.argv[idx + 1];
  return null;
}

const outDirArg = readArgValue('--out-dir');
const limitArg = readArgValue('--limit');
const LIMIT = limitArg ? Math.max(1, Number.parseInt(limitArg, 10) || 0) : null;
const ASSETS_DIR = outDirArg ? path.resolve(outDirArg) : path.resolve(__dirname, '../assets');
const LUTS_DIR = path.join(ASSETS_DIR, 'luts');
const FONTS_DIR = path.join(ASSETS_DIR, 'fonts');
const STICKERS_DIR = path.join(ASSETS_DIR, 'stickers');
const AUDIO_DIR = path.join(ASSETS_DIR, 'audio');
const STOCK_DIR = path.join(ASSETS_DIR, 'stock');
const DEMO_DIR = path.join(ASSETS_DIR, 'demo');
const FORCE = process.argv.includes('--force');
const CHECK_ONLY = process.argv.includes('--check');

const clamp01 = (v) => Math.max(0, Math.min(1, v));
const mix = (a, b, t) => a + (b - a) * t;
const smoothstep = (e0, e1, x) => {
  const t = clamp01((x - e0) / (e1 - e0));
  return t * t * (3 - 2 * t);
};
const luma = (r, g, b) => 0.2126 * r + 0.7152 * g + 0.0722 * b;

function hashString(str) {
  let h = 2166136261 >>> 0;
  for (let i = 0; i < str.length; i++) {
    h ^= str.charCodeAt(i);
    h = Math.imul(h, 16777619) >>> 0;
  }
  return h;
}

function sCurve(x, strength) {
  const centered = x - 0.5;
  const curved = 0.5 + (Math.tanh(centered * strength) / Math.tanh(0.5 * strength)) * 0.5;
  return clamp01(curved);
}

function adjustSaturation(r, g, b, sat) {
  const l = luma(r, g, b);
  return [clamp01(l + (r - l) * sat), clamp01(l + (g - l) * sat), clamp01(l + (b - l) * sat)];
}

function splitTone(r, g, b, shTint, hiTint, balance = 0.5) {
  const l = luma(r, g, b);
  const shMask = Math.pow(clamp01(1 - l / Math.max(0.15, balance)), 1.6);
  const hiMask = Math.pow(clamp01((l - balance * 0.6) / (1 - balance * 0.6)), 1.6);
  return [
    clamp01(r + shTint[0] * shMask + hiTint[0] * hiMask),
    clamp01(g + shTint[1] * shMask + hiTint[1] * hiMask),
    clamp01(b + shTint[2] * shMask + hiTint[2] * hiMask),
  ];
}

function logDecode(x, lift = 0.09, gamma = 0.45, contrast = 3.2) {
  const lin = Math.pow(clamp01((x - lift) / (1 - lift * 0.7)), 1 / Math.max(0.25, gamma + 0.55));
  return sCurve(lin, contrast);
}

// Bespoke mathematical 3D LUT curves covering all 36 v7.0.0 LUTs
const LUT_TRANSFORMS = {
  lut_kodak_2383: (r, g, b) => {
    [r, g, b] = [sCurve(r, 3.1), sCurve(g, 3.1), sCurve(b, 3.1)];
    [r, g, b] = adjustSaturation(r, g, b, 1.12);
    return splitTone(r, g, b, [-0.04, 0.015, 0.06], [0.06, 0.025, -0.04], 0.52);
  },
  lut_fuji_eterna: (r, g, b) => {
    [r, g, b] = [mix(0.03, 0.96, sCurve(r, 2.1)), mix(0.035, 0.96, sCurve(g, 2.2)), mix(0.03, 0.95, sCurve(b, 2.1))];
    [r, g, b] = adjustSaturation(r, g, b, 0.9);
    return splitTone(r, g, b, [-0.02, 0.03, 0.025], [0.035, 0.02, -0.015], 0.5);
  },
  lut_cinestill_800t: (r, g, b) => {
    [r, g, b] = [sCurve(r, 2.9), sCurve(g, 2.8), sCurve(b, 2.8)];
    [r, g, b] = adjustSaturation(r, g, b, 1.08);
    return splitTone(r, g, b, [-0.08, 0.01, 0.11], [0.09, 0.015, -0.05], 0.55);
  },
  lut_teal_orange: (r, g, b) => {
    [r, g, b] = [sCurve(r, 2.7), sCurve(g, 2.6), sCurve(b, 2.7)];
    [r, g, b] = adjustSaturation(r, g, b, 1.16);
    return splitTone(r, g, b, [-0.08, 0.045, 0.085], [0.1, 0.03, -0.075], 0.5);
  },
  lut_apple_log: (r, g, b) => {
    [r, g, b] = [logDecode(r, 0.085, 0.45, 2.9), logDecode(g, 0.085, 0.45, 2.9), logDecode(b, 0.085, 0.45, 2.9)];
    return adjustSaturation(r, g, b, 1.32);
  },
  lut_sony_slog3: (r, g, b) => {
    [r, g, b] = [logDecode(r, 0.095, 0.42, 3.2), logDecode(g, 0.095, 0.42, 3.2), logDecode(b, 0.095, 0.42, 3.2)];
    [r, g, b] = adjustSaturation(r, g, b, 1.38);
    return splitTone(r, g, b, [-0.01, 0.0, 0.02], [0.02, 0.01, -0.01], 0.5);
  },
  lut_dji_dlogm: (r, g, b) => {
    [r, g, b] = [logDecode(r, 0.06, 0.48, 2.7), logDecode(g, 0.06, 0.48, 2.7), logDecode(b, 0.06, 0.48, 2.7)];
    return adjustSaturation(r, g, b, 1.26);
  },
  lut_seoul_pastel: (r, g, b) => {
    [r, g, b] = [Math.pow(r, 0.88), Math.pow(g, 0.89), Math.pow(b, 0.88)];
    [r, g, b] = [mix(0.05, 0.99, r), mix(0.045, 0.99, g), mix(0.06, 0.99, b)];
    [r, g, b] = adjustSaturation(r, g, b, 0.92);
    return splitTone(r, g, b, [0.02, 0.01, 0.04], [0.04, 0.015, 0.03], 0.55);
  },
  lut_golden_hour: (r, g, b) => {
    [r, g, b] = [sCurve(r, 2.3), sCurve(g, 2.3), sCurve(b, 2.2)];
    [r, g, b] = adjustSaturation(r, g, b, 1.15);
    return splitTone(r, g, b, [0.04, 0.01, -0.03], [0.12, 0.06, -0.08], 0.45);
  },
  lut_food_vibrant: (r, g, b) => {
    [r, g, b] = [sCurve(r, 2.6), sCurve(g, 2.6), sCurve(b, 2.5)];
    [r, g, b] = adjustSaturation(r, g, b, 1.28);
    return [clamp01(r * 1.04 + 0.01), clamp01(g * 1.02), clamp01(b * 0.96)];
  },
  lut_skin_glow: (r, g, b) => {
    [r, g, b] = [Math.pow(r, 0.9), Math.pow(g, 0.92), Math.pow(b, 0.93)];
    [r, g, b] = adjustSaturation(r, g, b, 1.04);
    return splitTone(r, g, b, [0.015, 0.0, 0.01], [0.05, 0.025, 0.015], 0.5);
  },
  lut_minimal_bright: (r, g, b) => {
    [r, g, b] = [Math.pow(sCurve(r, 2.1), 0.92), Math.pow(sCurve(g, 2.1), 0.92), Math.pow(sCurve(b, 2.1), 0.92)];
    [r, g, b] = adjustSaturation(r, g, b, 0.96);
    return [clamp01(mix(0.02, 1.0, r)), clamp01(mix(0.025, 1.0, g)), clamp01(mix(0.03, 1.0, b))];
  },
  lut_tokyo_cyber: (r, g, b) => {
    [r, g, b] = [sCurve(r, 3.0), sCurve(g, 2.9), sCurve(b, 3.0)];
    [r, g, b] = adjustSaturation(r, g, b, 1.22);
    return splitTone(r, g, b, [-0.06, 0.03, 0.11], [0.11, -0.04, 0.09], 0.5);
  },
  lut_nordic_cold: (r, g, b) => {
    [r, g, b] = [sCurve(r, 2.5), sCurve(g, 2.5), sCurve(b, 2.5)];
    [r, g, b] = adjustSaturation(r, g, b, 0.72);
    return splitTone(r, g, b, [-0.04, 0.01, 0.07], [-0.02, 0.02, 0.06], 0.5);
  },
  lut_dark_forest: (r, g, b) => {
    [r, g, b] = [sCurve(Math.pow(r, 1.08), 3.0), sCurve(Math.pow(g, 1.04), 3.0), sCurve(Math.pow(b, 1.12), 3.0)];
    [r, g, b] = adjustSaturation(r, g, b, 0.85);
    return splitTone(r, g, b, [-0.03, 0.045, -0.01], [0.02, 0.025, -0.02], 0.55);
  },
  lut_leica_bw: (r, g, b) => {
    const gray = sCurve(0.28 * r + 0.62 * g + 0.1 * b, 3.4);
    return [gray, gray, gray];
  },
  // v5.0 + v7.0 Color Suite (20 LUTs)
  lut_hongkong_90s: (r, g, b) => {
    [r, g, b] = [sCurve(r, 2.7), sCurve(g, 2.8), sCurve(b, 2.6)];
    [r, g, b] = adjustSaturation(r, g, b, 1.08);
    return splitTone(r, g, b, [-0.05, 0.075, 0.01], [0.09, 0.05, -0.04], 0.52);
  },
  lut_oppenheimer: (r, g, b) => {
    [r, g, b] = [sCurve(Math.pow(r, 1.06), 3.5), sCurve(Math.pow(g, 1.08), 3.5), sCurve(Math.pow(b, 1.14), 3.6)];
    [r, g, b] = adjustSaturation(r, g, b, 1.1);
    return splitTone(r, g, b, [-0.02, -0.01, 0.01], [0.13, 0.045, -0.06], 0.46);
  },
  lut_makoto_anime: (r, g, b) => {
    [r, g, b] = [Math.pow(sCurve(r, 2.4), 0.92), Math.pow(sCurve(g, 2.4), 0.92), Math.pow(sCurve(b, 2.5), 0.88)];
    [r, g, b] = adjustSaturation(r, g, b, 1.32);
    return splitTone(r, g, b, [-0.03, 0.03, 0.09], [0.08, 0.02, 0.06], 0.52);
  },
  lut_creamy_peach: (r, g, b) => {
    [r, g, b] = [mix(0.04, 0.99, Math.pow(r, 0.88)), mix(0.035, 0.98, Math.pow(g, 0.9)), mix(0.04, 0.96, Math.pow(b, 0.93))];
    [r, g, b] = adjustSaturation(r, g, b, 0.98);
    return splitTone(r, g, b, [0.03, 0.015, 0.01], [0.07, 0.035, 0.01], 0.5);
  },
  lut_kodachrome_64: (r, g, b) => {
    [r, g, b] = [sCurve(r, 3.2), sCurve(g, 3.0), sCurve(b, 2.9)];
    [r, g, b] = adjustSaturation(r, g, b, 1.18);
    return splitTone(r, g, b, [0.03, 0.01, -0.02], [0.09, 0.055, -0.05], 0.48);
  },
  lut_ilford_hp5: (r, g, b) => {
    const gray = mix(0.04, 0.96, sCurve(0.25 * r + 0.65 * g + 0.1 * b, 2.4));
    return [gray, gray, gray];
  },
  lut_maldives_teal: (r, g, b) => {
    [r, g, b] = [sCurve(r, 2.4), sCurve(g, 2.5), sCurve(b, 2.5)];
    [r, g, b] = adjustSaturation(r, g, b, 1.24);
    return splitTone(r, g, b, [-0.06, 0.06, 0.08], [0.02, 0.05, 0.06], 0.5);
  },
  lut_autumn_rust: (r, g, b) => {
    [r, g, b] = [sCurve(r, 2.8), sCurve(g, 2.7), sCurve(b, 2.7)];
    [r, g, b] = adjustSaturation(r, g, b, 1.08);
    return splitTone(r, g, b, [0.04, 0.01, -0.03], [0.11, 0.04, -0.07], 0.5);
  },
  lut_matrix_green: (r, g, b) => {
    [r, g, b] = [sCurve(r, 3.0), sCurve(g, 2.9), sCurve(b, 3.0)];
    [r, g, b] = adjustSaturation(r, g, b, 0.82);
    return splitTone(r, g, b, [-0.06, 0.09, -0.03], [-0.03, 0.1, -0.02], 0.5);
  },
  lut_blockbuster_gold: (r, g, b) => {
    [r, g, b] = [sCurve(r, 3.1), sCurve(g, 3.0), sCurve(b, 3.0)];
    [r, g, b] = adjustSaturation(r, g, b, 1.14);
    return splitTone(r, g, b, [-0.07, 0.02, 0.09], [0.11, 0.065, -0.06], 0.5);
  },
  lut_canon_clog: (r, g, b) => {
    [r, g, b] = [logDecode(r, 0.08, 0.46, 2.8), logDecode(g, 0.08, 0.46, 2.8), logDecode(b, 0.08, 0.46, 2.8)];
    [r, g, b] = adjustSaturation(r, g, b, 1.26);
    return splitTone(r, g, b, [0.01, 0.0, 0.005], [0.035, 0.015, 0.0], 0.5);
  },
  lut_gopro_flat: (r, g, b) => {
    [r, g, b] = [logDecode(r, 0.05, 0.52, 2.6), logDecode(g, 0.05, 0.52, 2.6), logDecode(b, 0.05, 0.52, 2.6)];
    return adjustSaturation(r, g, b, 1.36);
  },
  lut_street_noir: (r, g, b) => {
    [r, g, b] = [sCurve(Math.pow(r, 1.1), 3.4), sCurve(Math.pow(g, 1.12), 3.4), sCurve(Math.pow(b, 1.08), 3.3)];
    [r, g, b] = adjustSaturation(r, g, b, 1.18);
    return splitTone(r, g, b, [-0.03, -0.01, 0.05], [0.1, -0.02, 0.08], 0.52);
  },
  lut_matcha_soft: (r, g, b) => {
    [r, g, b] = [mix(0.03, 0.97, Math.pow(r, 0.94)), mix(0.04, 0.98, Math.pow(g, 0.9)), mix(0.03, 0.95, Math.pow(b, 0.96))];
    [r, g, b] = adjustSaturation(r, g, b, 0.88);
    return splitTone(r, g, b, [-0.01, 0.045, 0.0], [0.02, 0.04, -0.01], 0.52);
  },
  lut_lavender_haze: (r, g, b) => {
    [r, g, b] = [mix(0.04, 0.97, sCurve(r, 2.2)), mix(0.03, 0.95, sCurve(g, 2.2)), mix(0.06, 0.99, sCurve(b, 2.3))];
    [r, g, b] = adjustSaturation(r, g, b, 1.06);
    return splitTone(r, g, b, [0.04, -0.01, 0.08], [0.08, 0.02, 0.07], 0.5);
  },
  lut_sepia_heritage: (r, g, b) => {
    const l = sCurve(luma(r, g, b), 2.5);
    return [clamp01(l * 1.08 + 0.05), clamp01(l * 0.94 + 0.02), clamp01(l * 0.74)];
  },
  lut_crisp_ecommerce: (r, g, b) => {
    [r, g, b] = [Math.pow(sCurve(r, 2.4), 0.94), Math.pow(sCurve(g, 2.4), 0.94), Math.pow(sCurve(b, 2.4), 0.93)];
    [r, g, b] = adjustSaturation(r, g, b, 1.08);
    return [clamp01(mix(0.01, 1.0, r)), clamp01(mix(0.01, 1.0, g)), clamp01(mix(0.015, 1.0, b))];
  },
  lut_blade_runner: (r, g, b) => {
    [r, g, b] = [sCurve(r, 3.0), sCurve(g, 2.9), sCurve(b, 2.9)];
    [r, g, b] = adjustSaturation(r, g, b, 1.15);
    return splitTone(r, g, b, [-0.07, 0.04, 0.09], [0.15, 0.055, -0.08], 0.48);
  },
  lut_polaroid_600: (r, g, b) => {
    [r, g, b] = [mix(0.07, 0.95, sCurve(r, 2.0)), mix(0.065, 0.94, sCurve(g, 2.0)), mix(0.055, 0.91, sCurve(b, 2.0))];
    [r, g, b] = adjustSaturation(r, g, b, 0.86);
    return splitTone(r, g, b, [0.02, 0.015, -0.01], [0.05, 0.035, -0.015], 0.5);
  },
  lut_cobalt_drama: (r, g, b) => {
    [r, g, b] = [sCurve(r, 3.1), sCurve(g, 3.0), sCurve(b, 3.0)];
    [r, g, b] = adjustSaturation(r, g, b, 0.92);
    return splitTone(r, g, b, [-0.07, 0.01, 0.12], [-0.03, 0.02, 0.09], 0.52);
  },
};

function getLutTransform(lut) {
  if (LUT_TRANSFORMS[lut.id]) return LUT_TRANSFORMS[lut.id];
  const h = hashString(lut.id);
  const warm = ((h & 0xff) / 255 - 0.5) * 0.12;
  const sat = 0.9 + (((h >> 8) & 0xff) / 255) * 0.35;
  return (r, g, b) => {
    [r, g, b] = [sCurve(r, 2.5), sCurve(g, 2.5), sCurve(b, 2.5)];
    [r, g, b] = adjustSaturation(r, g, b, sat);
    return splitTone(r, g, b, [-warm * 0.6, 0.01, warm * 0.6], [warm, warm * 0.4, -warm * 0.5], 0.5);
  };
}

async function generateLuts() {
  await fs.mkdir(LUTS_DIR, { recursive: true });
  const size = 17;
  const items = LIMIT ? LUTS_CATALOG.slice(0, LIMIT) : LUTS_CATALOG;
  let generated = 0;

  for (const lut of items) {
    // Preserve authentic CapCut HALD-converted 3D .cube LUTs verbatim
    if (lut.id.startsWith('lut_cc_')) continue;
    const outPath = path.join(LUTS_DIR, lut.filename);
    if (!FORCE) {
      try {
        const st = await fs.stat(outPath);
        if (st.size > 1024) continue;
      } catch {
        // generate below
      }
    }

    const fn = getLutTransform(lut);
    const lines = [
      `TITLE "${lut.title}"`,
      `LUT_3D_SIZE ${size}`,
      'DOMAIN_MIN 0.0 0.0 0.0',
      'DOMAIN_MAX 1.0 1.0 1.0',
      '',
    ];

    for (let bi = 0; bi < size; bi++) {
      const b = bi / (size - 1);
      for (let gi = 0; gi < size; gi++) {
        const g = gi / (size - 1);
        for (let ri = 0; ri < size; ri++) {
          const r = ri / (size - 1);
          const [or, og, ob] = fn(r, g, b);
          lines.push(`${clamp01(or).toFixed(6)} ${clamp01(og).toFixed(6)} ${clamp01(ob).toFixed(6)}`);
        }
      }
    }

    await fs.writeFile(outPath, `${lines.join('\n')}\n`, 'utf-8');
    generated += 1;
  }

  console.log(`[assets] LUTs ready (${generated} newly generated, ${items.length}/${LUTS_CATALOG.length} catalog)`);
}

// Deterministic PRNG for noise & textures
function makeRng(seed = 1337) {
  let s = seed >>> 0;
  return () => {
    s = (s * 1664525 + 1013904223) >>> 0;
    return (s / 4294967296) * 2 - 1;
  };
}

const SR = 44100;

function writeWavBuffer(left, right) {
  const len = left.length;
  const buf = Buffer.alloc(44 + len * 4);
  buf.write('RIFF', 0);
  buf.writeUInt32LE(36 + len * 4, 4);
  buf.write('WAVE', 8);
  buf.write('fmt ', 12);
  buf.writeUInt32LE(16, 16);
  buf.writeUInt16LE(1, 20);
  buf.writeUInt16LE(2, 22);
  buf.writeUInt32LE(SR, 24);
  buf.writeUInt32LE(SR * 4, 28);
  buf.writeUInt16LE(4, 32);
  buf.writeUInt16LE(16, 34);
  buf.write('data', 36);
  buf.writeUInt32LE(len * 4, 40);

  let peak = 0.0001;
  for (let i = 0; i < len; i++) {
    const al = Math.abs(left[i]);
    const ar = Math.abs(right[i]);
    if (al > peak) peak = al;
    if (ar > peak) peak = ar;
  }
  const scale = peak > 0.9 ? 0.9 / peak : 1.0;

  for (let i = 0; i < len; i++) {
    const l = Math.max(-1, Math.min(1, left[i] * scale));
    const r = Math.max(-1, Math.min(1, right[i] * scale));
    buf.writeInt16LE(Math.round(l * 32767), 44 + i * 4);
    buf.writeInt16LE(Math.round(r * 32767), 46 + i * 4);
  }
  return buf;
}

const midiToFreq = (m) => 440 * Math.pow(2, (m - 69) / 12);

const CHORD_BANKS = {
  lofi: [
    [[57, 60, 64, 67], [53, 57, 60, 64], [55, 59, 62, 67], [52, 55, 59, 64]],
    [[60, 64, 67, 71], [57, 60, 64, 67], [53, 57, 60, 65], [55, 59, 62, 65]],
    [[58, 62, 65, 69], [55, 58, 62, 65], [53, 57, 60, 64], [56, 60, 63, 67]],
  ],
  edm: [
    [[45, 57, 60, 64], [41, 53, 57, 60], [43, 55, 59, 62], [40, 52, 55, 60]],
    [[48, 60, 63, 67], [44, 56, 60, 63], [46, 58, 62, 65], [43, 55, 58, 62]],
    [[55, 59, 62, 67], [53, 57, 60, 65], [60, 64, 67, 72], [57, 60, 64, 69]],
  ],
  phonk: [
    [[40, 52, 55, 59], [40, 52, 56, 60], [38, 50, 53, 57], [41, 53, 56, 60]],
    [[43, 55, 58, 62], [41, 53, 56, 60], [39, 51, 55, 58], [40, 52, 55, 59]],
  ],
  acoustic: [
    [[60, 64, 67, 72], [55, 59, 62, 67], [57, 60, 64, 69], [53, 57, 60, 65]],
    [[62, 66, 69, 74], [57, 61, 64, 69], [59, 62, 66, 71], [55, 59, 62, 67]],
    [[65, 69, 72, 76], [60, 64, 67, 72], [62, 65, 69, 72], [58, 62, 65, 69]],
  ],
  cinematic: [
    [[48, 55, 60, 67], [44, 51, 56, 63], [46, 53, 58, 65], [43, 50, 55, 62]],
    [[45, 52, 57, 64], [41, 48, 53, 60], [43, 50, 55, 62], [40, 47, 52, 59]],
  ],
  piano: [
    [[57, 64, 69, 72], [53, 60, 65, 69], [48, 55, 60, 64], [55, 62, 67, 71]],
  ],
  tech: [
    [[57, 60, 64, 69], [53, 57, 60, 65], [60, 64, 67, 72], [55, 59, 62, 67]],
    [[60, 64, 67, 71], [57, 60, 64, 67], [55, 59, 62, 67], [53, 57, 60, 64]],
  ],
};

function resolveMusicSpec(preset) {
  const id = preset.id;
  const h = hashString(id);
  let style = 'tech';
  if (id.includes('phonk') || id.includes('drift') || preset.category === 'phonk_vina') style = 'phonk';
  else if (id.includes('lofi') || preset.category === 'lofi') style = 'lofi';
  else if (id.includes('piano') || id.includes('sad') || id.includes('ballad')) style = 'piano';
  else if (preset.category === 'cinematic' || id.includes('cine') || id.includes('epic')) style = 'cinematic';
  else if (preset.category === 'vlog' || preset.category === 'vn_acoustic') style = 'acoustic';
  else if (preset.category === 'beat' || preset.category === 'gaming' || preset.bpm >= 118) style = 'edm';
  const bank = CHORD_BANKS[style] || CHORD_BANKS.tech;
  const baseChords = bank[h % bank.length];
  const transpose = ((h >> 4) % 5) - 2;
  const chords = baseChords.map((ch) => ch.map((n) => n + transpose));
  return {
    id,
    filename: preset.filename,
    bpm: preset.bpm || 110,
    dur: preset.durationSec || 40,
    style,
    chords,
  };
}

function synthesizeMusic(spec, seed) {
  const n = Math.round(spec.dur * SR);
  const left = new Float32Array(n);
  const right = new Float32Array(n);
  const rng = makeRng(seed);
  const beatDur = 60 / spec.bpm;

  const dlyLenL = Math.round(SR * 0.19);
  const dlyLenR = Math.round(SR * 0.26);
  const dlyL = new Float32Array(dlyLenL);
  const dlyR = new Float32Array(dlyLenR);
  let dIdxL = 0;
  let dIdxR = 0;
  let lpNoise = 0;

  for (let i = 0; i < n; i++) {
    const t = i / SR;
    const prog = t / spec.dur;
    const isIntro = prog < 0.18;
    const isBuildup = prog >= 0.36 && prog < 0.42;
    const isDrop = prog >= 0.42 && prog < 0.84;
    const isOutro = prog >= 0.84;

    const beatPos = t / beatDur;
    const beatIdx = Math.floor(beatPos);
    const beatFrac = beatPos - beatIdx;
    const bt = beatFrac * beatDur;
    const barIdx = Math.floor(beatIdx / 4);
    const chord = spec.chords[barIdx % spec.chords.length];
    const barFrac = (beatPos % 4) / 4;

    const rawNoise = rng();
    lpNoise = lpNoise * 0.8 + rawNoise * 0.2;

    const sidechain =
      (spec.style === 'edm' || spec.style === 'phonk' || spec.style === 'tech') && !isIntro && !isOutro
        ? 0.48 + 0.52 * smoothstep(0.0, 0.35, beatFrac)
        : 1.0;

    let padL = 0;
    let padR = 0;
    const padEnv = smoothstep(0.0, 0.08, barFrac) * (1 - smoothstep(0.92, 1.0, barFrac) * 0.25);
    for (let c = 0; c < chord.length; c++) {
      const f = midiToFreq(chord[c]);
      const vibrato = 1 + 0.0022 * Math.sin(2 * Math.PI * 3.5 * t + c);
      const tone =
        Math.sin(2 * Math.PI * f * vibrato * t) * 0.62 +
        Math.sin(2 * Math.PI * f * 2 * t) * (isDrop ? 0.24 : 0.11);
      const pan = (c - 1.5) * 0.28;
      padL += tone * (0.5 - pan * 0.45);
      padR += tone * (0.5 + pan * 0.45);
    }
    const padGain = (spec.style === 'cinematic' ? 0.29 : 0.2) * (isDrop ? 1.25 : isIntro ? 0.8 : 1.0) * sidechain;
    let sL = padL * padEnv * padGain;
    let sR = padR * padEnv * padGain;

    if (!isIntro && !isOutro) {
      const bassNote = chord[0] - 12;
      const bf = midiToFreq(bassNote);
      const bass = Math.sin(2 * Math.PI * bf * t) + 0.2 * Math.tanh(Math.sin(2 * Math.PI * bf * t) * 2);
      const bassGain = (isDrop ? 0.26 : 0.16) * sidechain;
      sL += bass * bassGain;
      sR += bass * bassGain;
    }

    const eighthPos = beatPos * 2;
    const eighthIdx = Math.floor(eighthPos);
    const eighthTime = (eighthPos - eighthIdx) * (beatDur * 0.5);
    if (spec.style !== 'cinematic' || isDrop) {
      const octaveBoost = isDrop ? 24 : 12;
      const note = chord[(eighthIdx * 2 + (barIdx % 2)) % chord.length] + octaveBoost;
      const pf = midiToFreq(note);
      const decay = spec.style === 'acoustic' || spec.style === 'piano' ? 6.0 : 9.5;
      const pluckEnv = Math.exp(-eighthTime * decay) * smoothstep(0, 0.004, eighthTime);
      const harmonic =
        spec.style === 'phonk'
          ? Math.tanh(Math.sin(2 * Math.PI * pf * t) * 2.4) * 0.4
          : Math.sin(2 * Math.PI * pf * t) + 0.28 * Math.sin(4 * Math.PI * pf * t);
      const amp = (spec.style === 'lofi' ? 0.1 : 0.15) * (isIntro ? 0.65 : isDrop ? 1.2 : 1.0);
      sL += harmonic * pluckEnv * amp * (eighthIdx % 2 === 0 ? 1.0 : 0.68);
      sR += harmonic * pluckEnv * amp * (eighthIdx % 2 === 1 ? 1.0 : 0.68);
    }

    if (isBuildup) {
      const bProg = (prog - 0.36) / 0.06;
      const riser = Math.sin(2 * Math.PI * (240 + 1100 * bProg) * t) * 0.08 + (rawNoise - lpNoise) * 0.16 * bProg;
      sL += riser * bProg;
      sR += riser * bProg * 0.95;
    }

    const isKickBeat =
      !isOutro &&
      (spec.style === 'edm' || spec.style === 'phonk' || spec.style === 'tech'
        ? !isIntro || beatIdx % 2 === 0
        : beatIdx % 2 === 0 || (beatIdx % 4 === 3 && spec.style === 'lofi'));
    if (isKickBeat && bt < 0.24) {
      const kFreq = 46 + 112 * Math.exp(-bt * 36);
      const kEnv = Math.exp(-bt * 13);
      const kickAmp = (spec.style === 'edm' || spec.style === 'phonk' ? 0.5 : 0.32) * (isDrop ? 1.12 : isIntro ? 0.65 : 1.0);
      const kick = Math.sin(2 * Math.PI * kFreq * bt) * kEnv * kickAmp;
      sL += kick;
      sR += kick;
    }

    if (!isIntro && !isOutro && beatIdx % 2 === 1 && bt < 0.16 && spec.style !== 'piano' && spec.style !== 'cinematic') {
      const snEnv = Math.exp(-bt * 24);
      const snare = (rawNoise * 0.65 + Math.sin(2 * Math.PI * 195 * bt) * 0.35) * snEnv * (spec.style === 'lofi' ? 0.13 : 0.23);
      sL += snare;
      sR += snare;
    }

    if (!isOutro && (spec.style === 'edm' || spec.style === 'phonk' || spec.style === 'lofi' || spec.style === 'tech') && eighthTime < 0.05) {
      const hh = (rawNoise - lpNoise) * Math.exp(-eighthTime * 65) * (isDrop ? 0.11 : 0.075);
      sL += hh;
      sR += hh * 0.85;
    }
    if (spec.style === 'lofi') {
      const crackle = Math.abs(rawNoise) > 0.985 ? rawNoise * 0.05 : 0;
      sL += crackle + lpNoise * 0.015;
      sR += crackle * 0.7 + lpNoise * 0.015;
    }

    const wetL = dlyL[dIdxL];
    const wetR = dlyR[dIdxR];
    dlyL[dIdxL] = (sL + wetR * 0.28) * 0.35;
    dlyR[dIdxR] = (sR + wetL * 0.28) * 0.35;
    dIdxL = (dIdxL + 1) % dlyLenL;
    dIdxR = (dIdxR + 1) % dlyLenR;

    const mixL = sL + wetL * 0.32;
    const mixR = sR + wetR * 0.32;

    const outroEnv = isOutro ? 1 - smoothstep(0.86, 1.0, prog) * 0.85 : 1.0;
    const edgeFade = smoothstep(0, 0.06, t) * smoothstep(spec.dur, spec.dur - 0.18, t) * outroEnv;
    left[i] = Math.tanh(mixL * edgeFade * 1.15);
    right[i] = Math.tanh(mixR * edgeFade * 1.15);
  }
  return { left, right };
}

function synthesizeSfx(id, dur, seed, category = 'transition') {
  const n = Math.max(4410, Math.round(dur * SR));
  const left = new Float32Array(n);
  const right = new Float32Array(n);
  const rng = makeRng(seed);
  const pitchVar = 0.85 + ((seed % 37) / 37) * 0.35;

  let b0 = 0;
  let b1 = 0;
  let phase = 0;

  for (let i = 0; i < n; i++) {
    const t = i / SR;
    const p = t / dur;
    const wn = rng();
    b0 = b0 * 0.85 + wn * 0.15;
    b1 = b1 * 0.96 + wn * 0.04;
    const hp = wn - b0;

    let sampleL = 0;
    let sampleR = 0;

    if (id.includes('whoosh') || id.includes('swish') || id.includes('swipe') || id.includes('swoosh') || id.includes('pass') || id.includes('wind_cut')) {
      const peakPos = id.includes('whip') || id.includes('fast') ? 0.38 : 0.5;
      const env = Math.exp(-Math.pow((p - peakPos) / 0.24, 2));
      const f = (id.includes('deep') ? 140 + 480 * Math.sin(p * Math.PI) : 300 + 1800 * Math.sin(p * Math.PI)) * pitchVar;
      phase += (2 * Math.PI * f) / SR;
      const wind = (b0 * 0.65 + hp * 0.35 + Math.sin(phase) * 0.2) * env;
      sampleL = wind * (1 - p * 0.3);
      sampleR = wind * (0.7 + p * 0.3);
    } else if (id.includes('riser') || id.includes('reverse') || id.includes('swell') || id.includes('build')) {
      const env = Math.pow(p, 2.2) * (1 - smoothstep(0.95, 1.0, p));
      const f = (id.includes('cymbal') ? 1200 + 3800 * p : 90 * Math.pow(10, p)) * pitchVar;
      phase += (2 * Math.PI * f) / SR;
      const shimmer = id.includes('cymbal') ? (hp * 0.7 + Math.sin(phase) * 0.25) : (Math.sin(phase) * 0.55 + Math.sin(phase * 1.5) * 0.3 + b0 * 0.25);
      sampleL = shimmer * env;
      sampleR = shimmer * env * 0.95;
    } else if (id.includes('tape') || id.includes('power_down') || id.includes('vinyl_stop') || id.includes('rewind')) {
      const env = (1 - p) * smoothstep(0, 0.02, t);
      const f = 480 * pitchVar * Math.pow(1 - p * 0.92, 1.4);
      phase += (2 * Math.PI * f) / SR;
      sampleL = sampleR = (Math.sin(phase) + 0.35 * Math.sin(phase * 2)) * env * 0.7;
    } else if (id.includes('glitch') || id.includes('scratch') || id.includes('static') || id.includes('cyber') || id.includes('modem')) {
      const stepFreq = (120 + Math.abs(Math.floor(Math.sin(t * 95) * 14)) * 180) * pitchVar;
      phase += (2 * Math.PI * stepFreq) / SR;
      const env = smoothstep(0, 0.02, p) * (1 - smoothstep(0.85, 1.0, p));
      sampleL = Math.tanh(Math.sin(phase) * 2.5 + wn * 0.25) * env * 0.65;
      sampleR = Math.tanh(Math.sin(phase * 1.03) * 2.5 + hp * 0.25) * env * 0.65;
    } else if (id.includes('pop') || id.includes('bloop') || id.includes('bubble') || id.includes('like')) {
      const f = (320 + 620 * Math.exp(-t * 28)) * pitchVar;
      phase += (2 * Math.PI * f) / SR;
      sampleL = sampleR = Math.sin(phase) * Math.exp(-t * 18) * 0.85;
    } else if (id.includes('click') || id.includes('shutter') || id.includes('flip') || id.includes('tap') || id.includes('snap') || id.includes('switch')) {
      const click1 = t < 0.03 ? hp * Math.exp(-t * 180) : 0;
      const click2 = id.includes('shutter') && t > 0.08 ? hp * Math.exp(-(t - 0.08) * 160) * 0.8 : 0;
      sampleL = sampleR = (click1 + click2 + Math.sin(2 * Math.PI * 950 * pitchVar * t) * Math.exp(-t * 90) * 0.3) * 0.9;
    } else if (id.includes('bell') || id.includes('ding') || id.includes('chime') || id.includes('notif') || id.includes('coin') || id.includes('cash') || id.includes('msg') || id.includes('ping')) {
      const f = (id.includes('cash') && t > 0.14 ? 2637 : 1380) * pitchVar;
      const dt = id.includes('cash') && t > 0.14 ? t - 0.14 : t;
      const bell = Math.sin(2 * Math.PI * f * t) + 0.45 * Math.sin(2 * Math.PI * f * 2 * t) + 0.2 * Math.sin(2 * Math.PI * f * 3.01 * t);
      sampleL = sampleR = bell * Math.exp(-dt * 4.2) * 0.55;
    } else if (id.includes('type') || id.includes('keyboard') || id.includes('countdown') || id.includes('beep')) {
      const slot = Math.floor(t / 0.11);
      const local = t - slot * 0.11;
      const burst = local < 0.03 ? (hp * 0.5 + Math.sin(2 * Math.PI * 880 * pitchVar * local) * 0.5) * Math.exp(-local * 110) : 0;
      sampleL = sampleR = burst * 0.9;
    } else if (id.includes('boom') || id.includes('drop') || id.includes('punch') || id.includes('slam') || id.includes('hit') || id.includes('thud') || id.includes('impact') || id.includes('kick') || category === 'impact') {
      const startF = id.includes('punch') || id.includes('hit') ? 180 : 125;
      const f = 36 + startF * Math.exp(-t * (id.includes('drop') ? 3.5 : 18));
      phase += (2 * Math.PI * f) / SR;
      const body = Math.sin(phase) * Math.exp(-t * (id.includes('punch') ? 12 : 2.2));
      const snap = b0 * Math.exp(-t * 32) * 0.55;
      sampleL = sampleR = Math.tanh((body + snap) * 1.3);
    } else if (id.includes('clang') || id.includes('sword') || id.includes('metal') || id.includes('glass')) {
      const clang = Math.sin(2 * Math.PI * 520 * pitchVar * t) + 0.7 * Math.sin(2 * Math.PI * 1190 * pitchVar * t) + 0.5 * Math.sin(2 * Math.PI * 2130 * t);
      sampleL = sampleR = Math.tanh(clang * Math.exp(-t * 3.8)) * 0.7;
    } else if (id.includes('thunder') || id.includes('explosion') || id.includes('quake')) {
      const crack = t < 0.12 ? wn * Math.exp(-t * 25) * 0.5 : 0;
      const rumble = b1 * 2.8 * Math.exp(-Math.max(0, t - 0.1) * 1.1) * (0.7 + 0.3 * Math.sin(t * 7));
      sampleL = (crack + rumble) * 0.95;
      sampleR = (crack + rumble * 0.92) * 0.95;
    } else if (id.includes('laser') || id.includes('zap') || id.includes('sci')) {
      const f = (2200 * Math.exp(-t * 8.5) + 120) * pitchVar;
      phase += (2 * Math.PI * f) / SR;
      sampleL = sampleR = Math.tanh(Math.sin(phase) * 1.8) * Math.exp(-t * 5.5) * 0.75;
    } else if (id.includes('sparkle') || id.includes('magic') || id.includes('level') || id.includes('fanfare') || id.includes('victory') || id.includes('success') || id.includes('win')) {
      const notes = [523.25, 659.25, 783.99, 1046.5, 1318.5];
      const idx = Math.min(notes.length - 1, Math.floor(p * notes.length));
      const local = t - (idx / notes.length) * dur;
      sampleL = Math.sin(2 * Math.PI * notes[idx] * pitchVar * t) * Math.exp(-local * 4.5) * 0.55;
      sampleR = Math.sin(2 * Math.PI * notes[idx] * pitchVar * 1.003 * t) * Math.exp(-local * 4.5) * 0.55;
    } else if (id.includes('boing') || id.includes('cartoon') || id.includes('slide') || id.includes('laugh') || id.includes('quack') || category === 'meme') {
      const f = (260 + 280 * Math.abs(Math.sin(2 * Math.PI * 5.5 * t))) * pitchVar;
      phase += (2 * Math.PI * f) / SR;
      sampleL = sampleR = Math.sin(phase) * Math.exp(-t * 3.2) * 0.8;
    } else if (id.includes('clock') || id.includes('tick') || id.includes('heartbeat')) {
      const beat = t % 0.5;
      if (id.includes('heartbeat')) {
        const lub = beat < 0.14 ? Math.sin(2 * Math.PI * 52 * beat) * Math.exp(-beat * 26) : 0;
        const dubT = beat - 0.16;
        const dub = dubT > 0 && dubT < 0.14 ? Math.sin(2 * Math.PI * 44 * dubT) * Math.exp(-dubT * 28) * 0.75 : 0;
        sampleL = sampleR = (lub + dub) * 0.95;
      } else {
        sampleL = sampleR = beat < 0.02 ? hp * Math.exp(-beat * 180) * 0.85 : 0;
      }
    } else if (id.includes('error') || id.includes('buzzer') || id.includes('fail') || id.includes('horn') || id.includes('alarm')) {
      sampleL = sampleR = Math.tanh((Math.sin(2 * Math.PI * 155 * pitchVar * t) + Math.sin(2 * Math.PI * 165 * pitchVar * t)) * 2.0) * 0.55;
    } else if (id.includes('applause') || id.includes('cheer') || id.includes('crowd')) {
      const burst = hp * (0.6 + 0.4 * Math.sin(2 * Math.PI * 9 * t)) * Math.sin(p * Math.PI);
      sampleL = burst * 0.75;
      sampleR = burst * 0.65;
    } else if (id.includes('amb_') || category === 'ambience') {
      if (id.includes('rain')) {
        sampleL = (b0 * 0.55 + hp * 0.35) * 0.55;
        sampleR = (b0 * 0.5 + hp * 0.4) * 0.55;
      } else if (id.includes('ocean') || id.includes('wave')) {
        const wave = 0.25 + 0.75 * Math.pow(0.5 - 0.5 * Math.cos((2 * Math.PI * t) / dur), 1.4);
        sampleL = sampleR = (b0 * 0.75 + hp * 0.15) * wave * 0.65;
      } else if (id.includes('vinyl') || id.includes('fire')) {
        const pop = Math.abs(wn) > 0.975 ? wn * 0.45 : 0;
        sampleL = b1 * 0.4 + pop * 0.7;
        sampleR = b1 * 0.4 + pop * 0.5;
      } else if (id.includes('forest') || id.includes('bird')) {
        const chirpSlot = t % 1.1;
        const chirp = chirpSlot < 0.12 ? Math.sin(2 * Math.PI * (2400 + 800 * Math.sin(chirpSlot * 45)) * chirpSlot) * Math.exp(-chirpSlot * 24) * 0.35 : 0;
        sampleL = b1 * 0.25 + chirp;
        sampleR = b1 * 0.25 + chirp * 0.6;
      } else {
        sampleL = b1 * 0.5 + b0 * 0.12;
        sampleR = b1 * 0.48 + b0 * 0.12;
      }
    } else {
      // Crisp universal accent chime/swoosh fallback
      const env = Math.exp(-t * 5.0);
      const f = (420 + 680 * Math.sin(p * Math.PI)) * pitchVar;
      phase += (2 * Math.PI * f) / SR;
      sampleL = (Math.sin(phase) * 0.6 + hp * 0.25) * env;
      sampleR = (Math.sin(phase * 1.01) * 0.6 + hp * 0.25) * env;
    }

    const fade = smoothstep(0, 0.012, t) * smoothstep(dur, dur - 0.04, t);
    left[i] = Math.max(-1, Math.min(1, sampleL * fade));
    right[i] = Math.max(-1, Math.min(1, sampleR * fade));
  }
  return { left, right };
}

async function encodeAudioItem(wavBuf, outPath) {
  const tmpWav = `${outPath}.tmp.wav`;
  await fs.writeFile(tmpWav, wavBuf);
  try {
    await execFileAsync('ffmpeg', [
      '-y',
      '-i', tmpWav,
      '-c:a', 'aac',
      '-b:a', '128k',
      '-ar', '44100',
      '-ac', '2',
      '-movflags', '+faststart',
      outPath,
    ]);
  } finally {
    await fs.rm(tmpWav, { force: true });
  }
}

async function generateAudio() {
  await fs.mkdir(AUDIO_DIR, { recursive: true });
  const musicItems = LIMIT ? AUDIO_MUSIC_CATALOG.slice(0, LIMIT) : AUDIO_MUSIC_CATALOG;
  const sfxItems = LIMIT ? AUDIO_SFX_CATALOG.slice(0, LIMIT) : AUDIO_SFX_CATALOG;
  const tasks = [];

  musicItems.forEach((preset, idx) => {
    tasks.push(async () => {
      const outPath = path.join(AUDIO_DIR, preset.filename);
      if (!FORCE) {
        try {
          const st = await fs.stat(outPath);
          if (st.size > 4096) return false;
        } catch {
          // generate
        }
      }
      const spec = resolveMusicSpec(preset);
      const { left, right } = synthesizeMusic(spec, 1000 + (hashString(preset.id) % 9000) + idx * 97);
      await encodeAudioItem(writeWavBuffer(left, right), outPath);
      return true;
    });
  });

  sfxItems.forEach((preset, idx) => {
    tasks.push(async () => {
      const outPath = path.join(AUDIO_DIR, preset.filename);
      if (!FORCE) {
        try {
          const st = await fs.stat(outPath);
          if (st.size > 1024) return false;
        } catch {
          // generate
        }
      }
      const { left, right } = synthesizeSfx(preset.id, preset.durationSec || 1.0, 5000 + (hashString(preset.id) % 9000) + idx * 131, preset.category);
      await encodeAudioItem(writeWavBuffer(left, right), outPath);
      return true;
    });
  });

  let created = 0;
  const BATCH = 6;
  for (let i = 0; i < tasks.length; i += BATCH) {
    const res = await Promise.all(tasks.slice(i, i + BATCH).map((fn) => fn()));
    created += res.filter(Boolean).length;
  }

  console.log(
    `[assets] Audio ready (${created} newly generated, ${tasks.length} checked: ${musicItems.length} music + ${sfxItems.length} sfx)`
  );
}

function parseGradientHexes(gradientStr) {
  const matches = (gradientStr || '').match(/#[0-9a-fA-F]{6}/g) || ['#0f172a', '#0ea5e9'];
  const hexToRgb = (hex) => [
    Number.parseInt(hex.slice(1, 3), 16),
    Number.parseInt(hex.slice(3, 5), 16),
    Number.parseInt(hex.slice(5, 7), 16),
  ];
  return [hexToRgb(matches[0]), hexToRgb(matches[1] || matches[0])];
}

async function generateProceduralVideo(outPath, { id, width, height, durationSec, previewGradient, category, blendMode }) {
  const w = Math.max(64, width & ~1);
  const h = Math.max(64, height & ~1);
  const dur = Math.max(1, durationSec || 4);
  const [[r0, g0, b0], [r1, g1, b1]] = parseGradientHexes(previewGradient);

  let vf;
  if (id === 'stk_m_ovl_greenscreen') {
    // True #00FF00 green screen chroma plate with subtle animated center subject box
    vf = `geq=r='if(lt(hypot(X-W/2-sin(T*2)*40,Y-H/2),min(W,H)*0.22),235,0)':g='if(lt(hypot(X-W/2-sin(T*2)*40,Y-H/2),min(W,H)*0.22),95,255)':b='if(lt(hypot(X-W/2-sin(T*2)*40,Y-H/2),min(W,H)*0.22),45,0)'`;
  } else if (category === 'solid') {
    vf = `geq=r='${Math.round((r0 + r1) / 2)}':g='${Math.round((g0 + g1) / 2)}':b='${Math.round((b0 + b1) / 2)}'`;
  } else if (blendMode === 'screen' || blendMode === 'add') {
    // Dark-background animated light leaks / sparkles suitable for Screen/Add blending
    const dr = Math.max(40, r1);
    const dg = Math.max(40, g1);
    const db = Math.max(40, b1);
    vf = `geq=r='clip(${dr}*pow(0.5+0.5*sin(X/W*5+T*2.4)*cos(Y/H*4-T*1.8),3),0,255)':g='clip(${dg}*pow(0.5+0.5*sin(X/W*5+T*2.4+0.4)*cos(Y/H*4-T*1.8),3),0,255)':b='clip(${db}*pow(0.5+0.5*sin(X/W*5+T*2.4+0.8)*cos(Y/H*4-T*1.8),3),0,255)'`;
  } else {
    // Smooth animated 2-stop wave gradient + subtle geometric motion
    vf = `geq=r='clip(${r0}+(${r1}-${r0})*(0.5+0.35*sin(X/W*3.14+T*1.6)+0.15*cos(Y/H*3.14-T*1.1)),0,255)':g='clip(${g0}+(${g1}-${g0})*(0.5+0.35*sin(X/W*3.14+T*1.6+0.3)+0.15*cos(Y/H*3.14-T*1.1)),0,255)':b='clip(${b0}+(${b1}-${b0})*(0.5+0.35*sin(X/W*3.14+T*1.6+0.6)+0.15*cos(Y/H*3.14-T*1.1)),0,255)'`;
  }

  await execFileAsync('ffmpeg', [
    '-y',
    '-f', 'lavfi',
    '-i', `color=c=black:s=${w}x${h}:r=30:d=${dur}`,
    '-vf', vf,
    '-c:v', 'libx264',
    '-preset', 'veryfast',
    '-pix_fmt', 'yuv420p',
    '-movflags', '+faststart',
    outPath,
  ]);
}

async function generateStockAndDemo() {
  await fs.mkdir(STOCK_DIR, { recursive: true });
  await fs.mkdir(DEMO_DIR, { recursive: true });
  const stockItems = LIMIT ? STOCK_MEDIA_CATALOG.slice(0, LIMIT) : STOCK_MEDIA_CATALOG;
  const demoItems = LIMIT ? DEMO_SCENES_CATALOG.slice(0, LIMIT) : DEMO_SCENES_CATALOG;
  const tasks = [];

  for (const stk of stockItems) {
    tasks.push(async () => {
      const outPath = path.join(STOCK_DIR, stk.filename);
      if (!FORCE) {
        try {
          const st = await fs.stat(outPath);
          if (st.size > 2048) return false;
        } catch {
          // generate
        }
      }
      await generateProceduralVideo(outPath, stk);
      return true;
    });
  }

  for (const demo of demoItems) {
    tasks.push(async () => {
      const outPath = path.join(DEMO_DIR, demo.filename);
      if (!FORCE) {
        try {
          const st = await fs.stat(outPath);
          if (st.size > 2048) return false;
        } catch {
          // generate
        }
      }
      await generateProceduralVideo(outPath, { ...demo, category: 'background' });
      return true;
    });
  }

  let created = 0;
  const BATCH = 4;
  for (let i = 0; i < tasks.length; i += BATCH) {
    const res = await Promise.all(tasks.slice(i, i + BATCH).map((fn) => fn()));
    created += res.filter(Boolean).length;
  }
  console.log(
    `[assets] Video assets ready (${created} newly generated, ${stockItems.length} stock + ${demoItems.length} demo)`
  );
}

async function checkAllAssets() {
  const missing = [];
  const verify = async (dir, filename, minBytes) => {
    const fp = path.join(dir, filename);
    try {
      const st = await fs.stat(fp);
      if (st.size < minBytes) missing.push(`${fp} (too small: ${st.size}B)`);
    } catch {
      missing.push(fp);
    }
  };
  for (const l of LUTS_CATALOG) await verify(LUTS_DIR, l.filename, 1024);
  for (const f of CAPCUT_FONTS_CATALOG) await verify(FONTS_DIR, f.filename, 2048);
  const imageStickers = STICKERS_CATALOG.filter((s) => Boolean(s.imageFilename));
  for (const st of imageStickers) await verify(STICKERS_DIR, st.imageFilename, 300);
  for (const m of AUDIO_MUSIC_CATALOG) await verify(AUDIO_DIR, m.filename, 4096);
  for (const s of AUDIO_SFX_CATALOG) await verify(AUDIO_DIR, s.filename, 1024);
  for (const stk of STOCK_MEDIA_CATALOG) await verify(STOCK_DIR, stk.filename, 2048);
  for (const d of DEMO_SCENES_CATALOG) await verify(DEMO_DIR, d.filename, 2048);

  if (missing.length > 0) {
    console.error(`[assets] Missing/invalid ${missing.length} asset(s):\n${missing.slice(0, 20).join('\n')}`);
    process.exit(1);
  }
  console.log(
    `[assets] Verified v8.0.0 CapCut Vault parity: ${LUTS_CATALOG.length} LUTs, ${CAPCUT_FONTS_CATALOG.length} fonts, ${imageStickers.length} image stickers, ${AUDIO_MUSIC_CATALOG.length} music, ${AUDIO_SFX_CATALOG.length} SFX, ${STOCK_MEDIA_CATALOG.length} stock, ${DEMO_SCENES_CATALOG.length} demo clips OK.`
  );
}

if (CHECK_ONLY) {
  await checkAllAssets();
} else {
  await generateLuts();
  await generateAudio();
  await generateStockAndDemo();
}
