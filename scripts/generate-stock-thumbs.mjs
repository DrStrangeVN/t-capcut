#!/usr/bin/env node
/**
 * Generate crisp .webp poster thumbnails for all 32 bundled Stock HD MP4 clips
 * so MediaLibraryTab displays real visual media tiles instead of flat color bars.
 *
 * Output: apps/studio/public/stock-thumbs/<stock.id>.webp
 */
import { execFile } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { promisify } from 'node:util';
import { fileURLToPath } from 'node:url';
import { STOCK_MEDIA_CATALOG } from '../packages/presets/dist/index.js';

const execFileAsync = promisify(execFile);
const __dirname = path.dirname(fileURLToPath(import.meta.url));
const REPO_ROOT = path.resolve(__dirname, '..');
const STOCK_DIR = path.join(REPO_ROOT, 'packages', 'presets', 'assets', 'stock');
const OUT_DIR = path.join(REPO_ROOT, 'apps', 'studio', 'public', 'stock-thumbs');

async function main() {
  fs.mkdirSync(OUT_DIR, { recursive: true });
  let ok = 0;
  let cursor = 0;
  const concurrency = 6;

  async function worker() {
    while (cursor < STOCK_MEDIA_CATALOG.length) {
      const item = STOCK_MEDIA_CATALOG[cursor++];
      const srcMp4 = path.join(STOCK_DIR, item.filename);
      const outWebp = path.join(OUT_DIR, `${item.id}.webp`);
      const tmpPng = `${outWebp}.tmp.png`;
      if (!fs.existsSync(srcMp4)) {
        throw new Error(`Missing stock file: ${srcMp4}`);
      }
      const seekSec = Math.max(0.4, Math.min(1.3, item.durationSec * 0.42));
      await execFileAsync('ffmpeg', [
        '-y',
        '-ss', seekSec.toFixed(2),
        '-i', srcMp4,
        '-frames:v', '1',
        '-vf', 'scale=320:-2:flags=lanczos',
        tmpPng,
      ]);
      await execFileAsync('python3', [
        '-c',
        `from PIL import Image; im = Image.open(${JSON.stringify(tmpPng)}).convert("RGB"); im.save(${JSON.stringify(outWebp)}, "WEBP", quality=82, method=6)`,
      ]);
      fs.rmSync(tmpPng, { force: true });
      ok++;
    }
  }

  await Promise.all(Array.from({ length: concurrency }, () => worker()));
  const totalKb = Math.round(
    fs.readdirSync(OUT_DIR).reduce((s, f) => s + fs.statSync(path.join(OUT_DIR, f)).size, 0) / 1024
  );
  console.log(`[stock-thumbs] Generated ${ok}/${STOCK_MEDIA_CATALOG.length} thumbnails (${totalKb} KB total) in ${OUT_DIR}`);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
