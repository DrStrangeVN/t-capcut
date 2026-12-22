// language: JavaScript, file: scripts/export-catalog-manifest.mjs, runtime: Node.js 22+, target: T-CapCut Rust Engine
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import * as presets from '../packages/presets/dist/index.js';
import { MCP_PROMPTS, MCP_RESOURCES, MCP_TOOLS_V2 } from '../packages/engine/dist/mcp/tools-schema.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const rootDir = path.resolve(__dirname, '..');
const outDir = path.join(rootDir, 'packages', 'presets', 'assets', 'catalogs');
fs.mkdirSync(outDir, { recursive: true });

function slimItem(item) {
  return {
    id: item.id,
    name: item.name ?? item.title ?? item.label ?? item.id,
    category: item.category ?? 'general',
    categoryLabel: item.categoryLabel ?? item.category ?? '',
    desc: item.desc ?? '',
    ...(item.aspectRatio ? { aspectRatio: item.aspectRatio } : {}),
    ...(item.bpm ? { bpm: item.bpm } : {}),
    ...(item.filename ? { filename: item.filename } : {}),
    ...(item.imageFilename ? { imageFilename: item.imageFilename } : {}),
    ...(item.family ? { family: item.family } : {}),
    ...(item.durationSec ? { durationSec: item.durationSec } : {}),
    ...(item.defaultDurationUs ? { defaultDurationUs: item.defaultDurationUs } : {}),
    ...(item.style ? { style: item.style } : {}),
    ...(item.slots ? { slotCount: item.slots.length } : {}),
  };
}

const fullCatalog = {
  version: '12.1.0',
  generatedAt: Date.now(),
  catalogs: {
    vfx: presets.VFX_CATALOG.map(slimItem),
    body_fx: presets.BODY_EFFECTS_CATALOG.map(slimItem),
    transitions: presets.TRANSITIONS_CATALOG.map(slimItem),
    luts: presets.LUTS_CATALOG.map(slimItem),
    text: presets.TEXT_CATALOG.map(slimItem),
    text_templates: presets.TEXT_TEMPLATES_CATALOG.map(slimItem),
    stickers: presets.STICKERS_CATALOG.map(slimItem),
    fonts: presets.CAPCUT_FONTS_CATALOG.map(slimItem),
    music: presets.AUDIO_MUSIC_CATALOG.map(slimItem),
    sfx: presets.AUDIO_SFX_CATALOG.map(slimItem),
    stock: presets.STOCK_MEDIA_CATALOG.map(slimItem),
    templates: presets.VIDEO_TEMPLATES_CATALOG.map(slimItem),
    sub_templates: presets.SUB_TEMPLATES_CATALOG.map(slimItem),
    animations: [
      ...presets.CLIP_ANIM_IN_CATALOG.filter((a) => a.id !== 'none').map((a) => ({ ...slimItem(a), category: 'in' })),
      ...presets.CLIP_ANIM_OUT_CATALOG.filter((a) => a.id !== 'none').map((a) => ({ ...slimItem(a), category: 'out' })),
      ...presets.CLIP_ANIM_COMBO_CATALOG.filter((a) => a.id !== 'none').map((a) => ({ ...slimItem(a), category: 'combo' })),
    ],
  },
  defaultBrandKits: presets.DEFAULT_BRAND_KITS,
};

const catalogOut = path.join(outDir, 'full-catalog-index.json');
fs.writeFileSync(catalogOut, JSON.stringify(fullCatalog), 'utf8');

const mcpManifest = {
  version: '12.1.0',
  tools: MCP_TOOLS_V2,
  resources: MCP_RESOURCES,
  prompts: MCP_PROMPTS,
};
const mcpOut = path.join(outDir, 'mcp-tools-manifest.json');
fs.writeFileSync(mcpOut, JSON.stringify(mcpManifest), 'utf8');

const totalPresets = Object.values(fullCatalog.catalogs).reduce((sum, arr) => sum + arr.length, 0);
console.log(
  `[export-catalog-manifest] Wrote ${totalPresets} presets -> ${path.relative(rootDir, catalogOut)} (${Math.round(
    fs.statSync(catalogOut).size / 1024
  )} KB) and ${MCP_TOOLS_V2.length} MCP tools -> ${path.relative(rootDir, mcpOut)}`
);
