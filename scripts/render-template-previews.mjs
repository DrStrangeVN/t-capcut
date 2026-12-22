#!/usr/bin/env node
/**
 * Batch-render REAL WYSIWYG .mp4 video previews + .webp posters for all curated flagship templates
 * using T-CapCut's own WebGLCompositor + OverlayRenderer + FFmpeg audio mixer via Headless Chromium.
 *
 * Output:
 *   apps/studio/public/template-previews/<template.id>.mp4   (H.264 Main yuv420p + AAC + faststart)
 *   apps/studio/public/template-previews/<template.id>.webp  (Crisp hero frame with typography + LUT)
 */
import { execFile } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { promisify } from 'node:util';
import { fileURLToPath } from 'node:url';
import { createEmptyProject, US_PER_SEC } from '../packages/schema/dist/index.js';
import {
  AUDIO_BY_ID,
  LUT_BY_ID,
  VIDEO_TEMPLATES_CATALOG,
  applyVideoTemplateToProject,
} from '../packages/presets/dist/index.js';
import { TCapCutEngineServer } from '../packages/engine/dist/server.js';

const execFileAsync = promisify(execFile);
const __dirname = path.dirname(fileURLToPath(import.meta.url));
const REPO_ROOT = path.resolve(__dirname, '..');
const SCENES_DIR = path.join(REPO_ROOT, 'packages', 'presets', 'assets', 'template-scenes');
const AUDIO_DIR = path.join(REPO_ROOT, 'packages', 'presets', 'assets', 'audio');
const LUTS_DIR = path.join(REPO_ROOT, 'packages', 'presets', 'assets', 'luts');
const OUT_DIR = path.join(REPO_ROOT, 'apps', 'studio', 'public', 'template-previews');

const LANDSCAPE_SCENES = new Set([
  'scene_gaming_esports',
  'scene_podcast_duo',
  'scene_tech_laptop',
  'scene_mountain_sunrise',
  'scene_ocean_coast',
  'scene_cinema_stage',
]);

const PREVIEW_DIMS = {
  '9:16': { width: 360, height: 640 },
  '16:9': { width: 640, height: 360 },
  '1:1': { width: 480, height: 480 },
  '4:3': { width: 480, height: 360 },
  '2.35:1': { width: 640, height: 272 },
};

async function buildMotionSourceClips(tmpSourcesDir) {
  fs.mkdirSync(tmpSourcesDir, { recursive: true });
  const files = fs.readdirSync(SCENES_DIR).filter((f) => f.endsWith('.webp')).sort();
  const motionMap = new Map();

  // Generate smooth 24fps cinematic motion clips (8 seconds) from each real photographic WebP scene
  // Varied camera motion patterns (dolly-in, gentle pan-right, gentle pan-left, tilt-up)
  const concurrency = 4;
  let cursor = 0;
  async function worker() {
    while (cursor < files.length) {
      const idx = cursor++;
      const fname = files[idx];
      const sid = fname.replace(/\.webp$/, '');
      const srcPath = path.join(SCENES_DIR, fname);
      const outPath = path.join(tmpSourcesDir, `${sid}.mp4`);
      const isLand = LANDSCAPE_SCENES.has(sid);
      const outW = isLand ? 800 : 480;
      const outH = isLand ? 450 : 854;
      const upW = Math.round(outW * 1.36);
      const upH = Math.round(outH * 1.36);
      const mode = idx % 4;
      // Kinetic continuous camera pan & dolly-in/out: center landscape vertically (0.50) so subjects/horizons never drift into empty sky or ceiling; upper-portrait (0.20/0.32) for portrait scenes
      const dur = 8;
      const yBias = isLand ? '0.50' : '0.20';
      const zpY = isLand ? '0.50' : '0.32';
      let cropExpr;
      if (mode === 0) {
        cropExpr = `scale=${upW}:${upH}:force_original_aspect_ratio=increase,crop=${upW}:${upH},crop=${outW}:${outH}:x='(iw-ow)*abs(mod(t/2.4,2)-1)':y='(ih-oh)*${yBias}'`;
      } else if (mode === 1) {
        cropExpr = `scale=${upW}:${upH}:force_original_aspect_ratio=increase,crop=${upW}:${upH},crop=${outW}:${outH}:x='(iw-ow)*(1-abs(mod(t/2.4,2)-1))':y='(ih-oh)*${yBias}'`;
      } else if (mode === 2) {
        cropExpr = `scale=${upW}:${upH}:force_original_aspect_ratio=increase,crop=${upW}:${upH},zoompan=z='1+0.24*min(on/72,1)':x='iw/2-(iw/zoom/2)':y='ih*${zpY}-(ih/zoom*${zpY})':d=${dur * 24}:s=${outW}x${outH}:fps=24`;
      } else {
        cropExpr = `scale=${upW}:${upH}:force_original_aspect_ratio=increase,crop=${upW}:${upH},zoompan=z='1.24-0.24*min(on/72,1)':x='iw/2-(iw/zoom/2)':y='ih*${zpY}-(ih/zoom*${zpY})':d=${dur * 24}:s=${outW}x${outH}:fps=24`;
      }

      if (!fs.existsSync(outPath)) {
        const inputArgs =
          mode === 2 || mode === 3
            ? ['-y', '-i', srcPath, '-vf', cropExpr, '-t', String(dur)]
            : ['-y', '-loop', '1', '-t', String(dur), '-framerate', '24', '-i', srcPath, '-vf', cropExpr];
        await execFileAsync('ffmpeg', [
          ...inputArgs,
          '-r', '24',
          '-c:v', 'libx264',
          '-preset', 'veryfast',
          '-crf', '18',
          '-pix_fmt', 'yuv420p',
          '-movflags', '+faststart',
          outPath,
        ]);
      }
      const stat = fs.statSync(outPath);
      motionMap.set(sid, {
        id: `mclip_${sid}`,
        name: sid,
        kind: 'video',
        sourcePath: outPath,
        durationUs: dur * US_PER_SEC,
        width: outW,
        height: outH,
        fps: 24,
        hasAudio: false,
        fileSizeBytes: stat.size,
        createdAt: Date.now(),
        proxyPath: outPath,
        proxyStatus: 'ready',
      });
    }
  }
  await Promise.all(Array.from({ length: concurrency }, () => worker()));
  return motionMap;
}

async function extractWebpPoster(mp4Path, webpPath, timeSec) {
  const tmpPng = `${webpPath}.tmp.png`;
  await execFileAsync('ffmpeg', [
    '-y',
    '-ss', timeSec.toFixed(2),
    '-i', mp4Path,
    '-frames:v', '1',
    '-q:v', '2',
    tmpPng,
  ]);
  await execFileAsync('python3', [
    '-c',
    `from PIL import Image; im = Image.open(${JSON.stringify(tmpPng)}).convert("RGB"); im.save(${JSON.stringify(webpPath)}, "WEBP", quality=84, method=6)`,
  ]);
  fs.rmSync(tmpPng, { force: true });
}

async function main() {
  const onlyArg = process.argv.find((a) => a.startsWith('--only='));
  const onlyIds = onlyArg ? new Set(onlyArg.slice('--only='.length).split(',')) : null;
  const force = process.argv.includes('--force');

  fs.mkdirSync(OUT_DIR, { recursive: true });
  const tmpRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'tcapcut-preview-render-'));
  const tmpDataDir = path.join(tmpRoot, 'data');
  const tmpSourcesDir = path.join(os.tmpdir(), 'tcapcut-preview-sources-v4');

  console.log(`[render-previews] Building 22 smooth cinematic motion clips in ${tmpSourcesDir}...`);
  const motionClips = await buildMotionSourceClips(tmpSourcesDir);
  console.log(`[render-previews] Motion source clips ready (${motionClips.size}).`);

  process.env.TCAPCUT_SKIP_RUNTIME_FILE = '1';
  const server = new TCapCutEngineServer({
    dataDir: tmpDataDir,
    projectRoot: REPO_ROOT,
    studioDistDir: path.join(REPO_ROOT, 'apps', 'studio', 'dist'),
    presetsAssetsDir: path.join(REPO_ROOT, 'packages', 'presets', 'assets'),
  });
  const started = await server.start(0);
  console.log(`[render-previews] Engine server listening on http://127.0.0.1:${started.port}`);

  const templates = VIDEO_TEMPLATES_CATALOG.filter((t) => !onlyIds || onlyIds.has(t.id));
  const failures = [];
  let doneCount = 0;

  try {
    // Render 3 templates concurrently via headless Chromium Metal WebGL2
    const concurrency = 3;
    let idxCursor = 0;

    async function renderWorker() {
      while (idxCursor < templates.length) {
        const myIdx = idxCursor++;
        const tpl = templates[myIdx];
        const finalMp4 = path.join(OUT_DIR, `${tpl.id}.mp4`);
        const finalWebp = path.join(OUT_DIR, `${tpl.id}.webp`);
        if (!force && fs.existsSync(finalMp4) && fs.existsSync(finalWebp) && fs.statSync(finalMp4).size > 30_000) {
          doneCount++;
          console.log(`[${doneCount}/${templates.length}] SKIP (exists) ${tpl.id}`);
          continue;
        }

        const t0 = Date.now();
        try {
          const pool = tpl.sceneIds || ['scene_fashion_portrait', 'scene_neon_street', 'scene_ocean_coast'];
          const slotAssets = tpl.slots.map((_, sIdx) => {
            const sid = pool[sIdx % pool.length];
            const asset = motionClips.get(sid) || motionClips.values().next().value;
            return { ...asset };
          });

          // Real music asset
          let musicAsset = null;
          const musPreset = AUDIO_BY_ID[tpl.musicId];
          if (musPreset) {
            const mp = path.join(AUDIO_DIR, musPreset.filename);
            if (fs.existsSync(mp)) {
              const stat = fs.statSync(mp);
              musicAsset = {
                id: `mus_${musPreset.id}`,
                name: musPreset.name,
                kind: 'audio',
                sourcePath: mp,
                durationUs: Math.round(musPreset.durationSec * US_PER_SEC),
                width: 0,
                height: 0,
                fps: 24,
                hasAudio: true,
                fileSizeBytes: stat.size,
                createdAt: Date.now(),
                proxyStatus: 'ready',
                beatsUs: musPreset.beatsUs,
              };
            }
          }

          // Real SFX assets
          const sfxAssetsById = {};
          for (const ev of tpl.sfxEvents || []) {
            if (sfxAssetsById[ev.sfxId]) continue;
            const sp = AUDIO_BY_ID[ev.sfxId];
            if (!sp) continue;
            const sf = path.join(AUDIO_DIR, sp.filename);
            if (!fs.existsSync(sf)) continue;
            const sstat = fs.statSync(sf);
            sfxAssetsById[ev.sfxId] = {
              id: `sfx_${sp.id}`,
              name: sp.name,
              kind: 'audio',
              sourcePath: sf,
              durationUs: Math.round(sp.durationSec * US_PER_SEC),
              width: 0,
              height: 0,
              fps: 24,
              hasAudio: true,
              fileSizeBytes: sstat.size,
              createdAt: Date.now(),
              proxyStatus: 'ready',
            };
          }

          const projId = `prev_${tpl.id}_${Date.now()}`;
          const base = createEmptyProject(projId, tpl.name);
          const proj = applyVideoTemplateToProject(base, tpl, slotAssets, musicAsset, { sfxAssetsById });
          const lutPreset = LUT_BY_ID[tpl.lutId];
          if (lutPreset) {
            const lp = path.join(LUTS_DIR, lutPreset.filename);
            if (fs.existsSync(lp)) {
              proj.luts = {
                ...(proj.luts || {}),
                [lutPreset.id]: { id: lutPreset.id, title: lutPreset.title, size: 17, filePath: lp },
              };
            }
          }

          server.db.createProject(projId, tpl.name);
          server.db.applyProjectSnapshot(projId, 'Preview Render', proj);

          const dims = PREVIEW_DIMS[tpl.aspectRatio] || PREVIEW_DIMS['9:16'];
          const rawOut = path.join(tmpRoot, `${tpl.id}_raw.mp4`);
          const res = await server.renderProjectHeadless(proj, {
            outputPath: rawOut,
            codec: 'h264',
            fps: 24,
            width: dims.width,
            height: dims.height,
            burnSubtitles: true,
            loudnorm: true,
            preferWebCodecs: false,
          });

          // Compress & faststart-remux to Safari/WKWebView-safe Main yuv420p + AAC 96k
          await execFileAsync('ffmpeg', [
            '-y',
            '-i', res.outputPath,
            '-c:v', 'libx264',
            '-profile:v', 'main',
            '-level', '3.1',
            '-pix_fmt', 'yuv420p',
            '-crf', '26',
            '-maxrate', '850k',
            '-bufsize', '1700k',
            '-preset', 'medium',
            '-movflags', '+faststart',
            '-c:a', 'aac',
            '-b:a', '96k',
            '-ar', '44100',
            finalMp4,
          ]);
          fs.rmSync(rawOut, { force: true });

          // Pick a hero poster timestamp right where the primary kinetic title + visual scene are both clearly visible
          const totalSec = Math.max(
            2,
            tpl.slots.filter((s) => s.trackRole !== 'overlay').reduce((a, b) => a + b.durationUs, 0) / US_PER_SEC
          );
          const heroText = tpl.texts[0];
          const idealSec = heroText
            ? Math.min(totalSec - 0.35, Math.max(1.05, (heroText.startUs + Math.min(heroText.durationUs * 0.5, 950_000)) / US_PER_SEC))
            : Math.min(totalSec - 0.35, Math.max(1.05, totalSec * 0.38));
          await extractWebpPoster(finalMp4, finalWebp, idealSec);

          const mp4Kb = Math.round(fs.statSync(finalMp4).size / 1024);
          const webpKb = Math.round(fs.statSync(finalWebp).size / 1024);
          doneCount++;
          console.log(
            `[${doneCount}/${templates.length}] OK ${tpl.id} (${dims.width}x${dims.height}) -> ${mp4Kb}KB mp4 + ${webpKb}KB webp (${((Date.now() - t0) / 1000).toFixed(1)}s)`
          );
        } catch (err) {
          doneCount++;
          const msg = err instanceof Error ? err.message : String(err);
          failures.push({ id: tpl.id, error: msg });
          console.error(`[${doneCount}/${templates.length}] FAIL ${tpl.id}: ${msg}`);
        }
      }
    }

    await Promise.all(Array.from({ length: concurrency }, () => renderWorker()));
  } finally {
    await server.stop();
    fs.rmSync(tmpRoot, { recursive: true, force: true });
  }

  // Prune any stale preview files for removed templates
  const validIds = new Set(VIDEO_TEMPLATES_CATALOG.map((t) => t.id));
  for (const f of fs.readdirSync(OUT_DIR)) {
    const base = f.replace(/\.(mp4|webp)$/, '');
    if (!validIds.has(base)) {
      fs.rmSync(path.join(OUT_DIR, f), { force: true });
    }
  }

  const totalBytes = fs
    .readdirSync(OUT_DIR)
    .reduce((acc, f) => acc + fs.statSync(path.join(OUT_DIR, f)).size, 0);
  console.log(
    `\n[render-previews] COMPLETE: ${templates.length - failures.length}/${templates.length} succeeded, total disk ${(totalBytes / 1024 / 1024).toFixed(2)} MB`
  );
  if (failures.length > 0) {
    console.error('Failures:', JSON.stringify(failures, null, 2));
    process.exit(1);
  }
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
