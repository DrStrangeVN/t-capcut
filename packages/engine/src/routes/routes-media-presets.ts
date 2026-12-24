import { execFile } from 'node:child_process';
import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import { pipeline } from 'node:stream/promises';
import { promisify } from 'node:util';
import { US_PER_SEC, parseCubeLUT, type MediaAsset } from '@t-capcut/schema';
import {
  AUDIO_BY_ID,
  CAPCUT_FONTS_CATALOG,
  DEMO_SCENES_CATALOG,
  LUT_BY_ID,
  STOCK_BY_ID,
  STOCK_MEDIA_CATALOG,
} from '@t-capcut/presets';
import { getAiCapabilities, listSystemFonts, smartRemixAudio } from '../ai.js';
import { downloadRemoteAudioAsset, importLocalAudioFolder, searchRoyaltyFreeAudio } from '../audio-library.js';
import {
  fetchCapCutTrendingTemplates,
  importCapCutTemplateFromUrl,
  parseExternalJsonTemplate,
  scanAndSyncLocalCapCutVault,
} from '../capcut-sync.js';
import { createDemoMediaSample, extractWaveformPeaks, generateProxy, generateThumbnailStrip, probeMedia, shouldAutoGenerateProxy } from '../media.js';
import {
  corsHeadersFor,
  readJsonBody,
  readRawBuffer,
  sendJson,
  serveMediaWithRange,
  type ServerRouteContext,
} from './http-utils.js';

const execFileAsync = promisify(execFile);

const ALLOWED_CATALOG_JSONS: Record<string, string> = {
  luts: 'capcut-cloned-luts.json',
  texts: 'capcut-cloned-texts.json',
  stickers: 'capcut-cloned-stickers.json',
  templates: 'capcut-cloned-templates.json',
};

export async function handleMediaPresetsRoutes(
  ctx: ServerRouteContext,
  req: http.IncomingMessage,
  res: http.ServerResponse,
  reqUrl: URL,
  pathname: string
): Promise<boolean> {
  // Lazy-loaded JSON catalogs endpoint (keeps Studio initial JS bundle < 450 KB)
  const catalogMatch = pathname.match(/^\/api\/presets\/catalog\/([^/]+)$/);
  if (catalogMatch && req.method === 'GET') {
    const key = decodeURIComponent(catalogMatch[1]!);
    const filename = ALLOWED_CATALOG_JSONS[key];
    if (!filename) {
      sendJson(req, res, 404, { error: `Unknown catalog: ${key}` });
      return true;
    }
    const jsonPath = path.join(ctx.presetsAssetsDir, 'catalogs', filename);
    if (!fs.existsSync(jsonPath)) {
      sendJson(req, res, 404, { error: `Catalog JSON not found on disk: ${filename}` });
      return true;
    }
    res.writeHead(200, {
      ...corsHeadersFor(req),
      'Content-Type': 'application/json; charset=utf-8',
      'Cache-Control': 'public, max-age=86400',
    });
    fs.createReadStream(jsonPath).pipe(res);
    return true;
  }

  // Asset-ID scoped secure media streaming
  const assetStreamMatch = pathname.match(/^\/api\/media\/asset\/([^/]+)$/);
  if (assetStreamMatch && (req.method === 'GET' || req.method === 'HEAD')) {
    const assetId = decodeURIComponent(assetStreamMatch[1]!);
    const variant = reqUrl.searchParams.get('variant') || 'source';
    const target = ctx.resolveAssetVariantPath(assetId, variant);
    if (!target) {
      sendJson(req, res, 404, { error: 'Asset not found' });
      return true;
    }
    serveMediaWithRange(req, res, target);
    return true;
  }

  if (pathname === '/api/media/stream' && (req.method === 'GET' || req.method === 'HEAD')) {
    const filePath = reqUrl.searchParams.get('path');
    if (!filePath) {
      sendJson(req, res, 400, { error: 'Missing path parameter' });
      return true;
    }
    if (!ctx.isAllowedStreamPath(filePath)) {
      sendJson(req, res, 403, { error: 'Forbidden: path outside registered media/cache allowlist' });
      return true;
    }
    serveMediaWithRange(req, res, filePath);
    return true;
  }

  if (pathname === '/api/system/reveal' && req.method === 'POST') {
    const body = await readJsonBody(req);
    if (body.path && fs.existsSync(body.path) && ctx.isAllowedStreamPath(body.path)) {
      await execFileAsync('open', ['-R', body.path]);
      sendJson(req, res, 200, { ok: true });
      return true;
    }
    sendJson(req, res, 404, { error: 'File not found or not allowed' });
    return true;
  }

  if (pathname === '/api/system/fonts' && req.method === 'GET') {
    const caps = getAiCapabilities(ctx.projectRoot, ctx.modelsDir);
    const fonts = await listSystemFonts(caps.visionBinaryPath);
    sendJson(req, res, 200, { fonts });
    return true;
  }

  if (pathname === '/api/media/upload' && req.method === 'POST') {
    const filename = reqUrl.searchParams.get('name') || `upload_${Date.now()}.mp4`;
    const safeName = `${Date.now()}_${path.basename(filename).replace(/[^a-zA-Z0-9._-]/g, '_')}`;
    const destPath = path.join(ctx.mediaDir, safeName);
    const writeStream = fs.createWriteStream(destPath);
    try {
      await pipeline(req, writeStream);
    } catch (err) {
      if (fs.existsSync(destPath)) fs.unlinkSync(destPath);
      throw err;
    }
    const assetId = `asset_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`;
    const asset = await probeMedia(destPath, assetId);
    asset.name = path.basename(filename);
    const [stripPath, waveformPath] = await Promise.all([
      asset.kind !== 'audio' ? generateThumbnailStrip(asset, ctx.cacheDir).catch(() => null) : Promise.resolve(null),
      asset.hasAudio ? extractWaveformPeaks(asset, ctx.cacheDir).catch(() => null) : Promise.resolve(null),
    ]);
    asset.thumbnailStripPath = stripPath;
    asset.waveformPath = waveformPath;
    if (shouldAutoGenerateProxy(asset)) {
      asset.proxyStatus = 'generating';
      ctx.registeredAssets.set(asset.id, asset);
      void generateProxy(asset, ctx.cacheDir)
        .then((proxyPath) => {
          asset.proxyPath = proxyPath;
          asset.proxyStatus = 'ready';
          ctx.registeredAssets.set(asset.id, asset);
          ctx.broadcastStudioEvent('proxy-ready', { assetId: asset.id, proxyPath, name: asset.name });
        })
        .catch(() => {
          asset.proxyStatus = 'failed';
        });
    } else {
      ctx.registeredAssets.set(asset.id, asset);
    }
    sendJson(req, res, 200, { asset });
    return true;
  }

  if (pathname === '/api/media/import-path' && req.method === 'POST') {
    const body = await readJsonBody(req);
    const assetId = `asset_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`;
    const asset = await probeMedia(body.path, assetId);
    const [stripPath, waveformPath] = await Promise.all([
      asset.kind !== 'audio' ? generateThumbnailStrip(asset, ctx.cacheDir).catch(() => null) : Promise.resolve(null),
      asset.hasAudio ? extractWaveformPeaks(asset, ctx.cacheDir).catch(() => null) : Promise.resolve(null),
    ]);
    asset.thumbnailStripPath = stripPath;
    asset.waveformPath = waveformPath;
    if (body.generateProxy && asset.kind === 'video') {
      asset.proxyPath = await generateProxy(asset, ctx.cacheDir);
      asset.proxyStatus = 'ready';
      ctx.registeredAssets.set(asset.id, asset);
    } else if (body.autoProxy !== false && shouldAutoGenerateProxy(asset)) {
      asset.proxyStatus = 'generating';
      ctx.registeredAssets.set(asset.id, asset);
      void generateProxy(asset, ctx.cacheDir)
        .then((proxyPath) => {
          asset.proxyPath = proxyPath;
          asset.proxyStatus = 'ready';
          ctx.registeredAssets.set(asset.id, asset);
          ctx.broadcastStudioEvent('proxy-ready', { assetId: asset.id, proxyPath, name: asset.name });
        })
        .catch(() => {
          asset.proxyStatus = 'failed';
        });
    } else {
      ctx.registeredAssets.set(asset.id, asset);
    }
    sendJson(req, res, 200, { asset });
    return true;
  }

  if (pathname === '/api/media/sample' && req.method === 'POST') {
    const demoFile = path.join(ctx.presetsAssetsDir, 'demo', DEMO_SCENES_CATALOG[0]!.filename);
    const samplePath = fs.existsSync(demoFile) ? demoFile : await createDemoMediaSample(ctx.mediaDir);
    const assetId = `asset_demo_${Date.now()}`;
    const asset = await probeMedia(samplePath, assetId);
    asset.name = DEMO_SCENES_CATALOG[0]?.name || 'Demo Sunset City';
    const [stripPath, waveformPath] = await Promise.all([
      generateThumbnailStrip(asset, ctx.cacheDir).catch(() => null),
      extractWaveformPeaks(asset, ctx.cacheDir).catch(() => null),
    ]);
    asset.thumbnailStripPath = stripPath;
    asset.waveformPath = waveformPath;
    asset.proxyPath = samplePath;
    asset.proxyStatus = 'ready';
    ctx.registeredAssets.set(asset.id, asset);
    sendJson(req, res, 200, { asset });
    return true;
  }

  if (pathname === '/api/media/demo-pack' && req.method === 'POST') {
    const assets = await Promise.all(
      DEMO_SCENES_CATALOG.map(async (scene, idx) => {
        const demoFile = path.join(ctx.presetsAssetsDir, 'demo', scene.filename);
        const filePath = fs.existsSync(demoFile) ? demoFile : await createDemoMediaSample(ctx.mediaDir);
        const assetId = `demo_${scene.id}_${Date.now()}_${idx}`;
        const asset = await probeMedia(filePath, assetId);
        asset.name = scene.name;
        const [stripPath, waveformPath] = await Promise.all([
          generateThumbnailStrip(asset, ctx.cacheDir).catch(() => null),
          extractWaveformPeaks(asset, ctx.cacheDir).catch(() => null),
        ]);
        asset.thumbnailStripPath = stripPath;
        asset.waveformPath = waveformPath;
        asset.proxyPath = filePath;
        asset.proxyStatus = 'ready';
        ctx.registeredAssets.set(asset.id, asset);
        return asset;
      })
    );
    sendJson(req, res, 200, { assets });
    return true;
  }

  if (pathname === '/api/media/template-demo-pack' && req.method === 'POST') {
    const body = await readJsonBody(req).catch(() => ({} as { sceneIds?: string[]; category?: string }));
    const LANDSCAPE_SCENES = new Set([
      'scene_gaming_esports',
      'scene_podcast_duo',
      'scene_tech_laptop',
      'scene_mountain_sunrise',
      'scene_ocean_coast',
      'scene_cinema_stage',
    ]);
    const SCENE_LABELS: Record<string, string> = {
      scene_neon_street: 'Phố Đêm Neon',
      scene_sports_car: 'Siêu Xe Đêm',
      scene_concert_stage: 'Sân Khấu Beat',
      scene_gaming_esports: 'Góc Gaming Esports',
      scene_morning_coffee: 'Pha Cà Phê Sáng',
      scene_saigon_vlog: 'Phố Nắng Chiều',
      scene_brunch_table: 'Bàn Brunch & Matcha',
      scene_desk_journal: 'Góc Bàn Nhật Ký',
      scene_creator_host: 'Studio Người Nói',
      scene_podcast_duo: 'Podcast Đôi Studio',
      scene_fashion_portrait: 'Chân Dung Lookbook',
      scene_friends_sunset: 'Kỷ Niệm Hoàng Hôn',
      scene_tech_laptop: 'Review Công Nghệ',
      scene_luxury_watch: 'Đồng Hồ Cao Cấp',
      scene_skincare_bottle: 'Mỹ Phẩm Skincare',
      scene_sneaker_drop: 'Giày Sneaker Sale',
      scene_mountain_sunrise: 'Biển Mây Bình Minh',
      scene_ocean_coast: 'Bờ Biển Hoàng Hôn',
      scene_interior_before: 'Phòng Trước Makeover',
      scene_interior_after: 'Phòng Sau Makeover',
      scene_rainy_window: 'Cửa Kính Đêm Mưa',
      scene_cinema_stage: 'Sân Khấu Điện Ảnh',
    };
    const requested = Array.isArray(body.sceneIds)
      ? body.sceneIds.filter((s): s is string => typeof s === 'string' && /^[a-z0-9_]+$/.test(s)).slice(0, 100)
      : [];
    const fallbackOrder = [
      'scene_neon_street',
      'scene_morning_coffee',
      'scene_fashion_portrait',
      'scene_tech_laptop',
      'scene_ocean_coast',
      'scene_friends_sunset',
    ];
    const targetIds = requested.length > 0 ? requested : fallbackOrder;
    const assets: MediaAsset[] = [];
    const now = Date.now();
    targetIds.forEach((sid, idx) => {
      const fp = path.join(ctx.presetsAssetsDir, 'template-scenes', `${sid}.webp`);
      if (!fs.existsSync(fp)) return;
      const stat = fs.statSync(fp);
      const isLand = LANDSCAPE_SCENES.has(sid);
      const asset: MediaAsset = {
        id: `tplscene_${sid}_${now}_${idx}`,
        name: SCENE_LABELS[sid] ?? sid,
        kind: 'image',
        sourcePath: fp,
        durationUs: 6 * US_PER_SEC,
        width: isLand ? 960 : 540,
        height: isLand ? 540 : 960,
        fps: 30,
        hasAudio: false,
        fileSizeBytes: stat.size,
        createdAt: now,
        thumbnailStripPath: fp,
        proxyPath: fp,
        proxyStatus: 'ready',
      };
      ctx.registeredAssets.set(asset.id, asset);
      assets.push(asset);
    });
    if (assets.length === 0) {
      for (let i = 0; i < DEMO_SCENES_CATALOG.length; i++) {
        const demo = DEMO_SCENES_CATALOG[i]!;
        const fp = path.join(ctx.presetsAssetsDir, 'demo', demo.filename);
        if (!fs.existsSync(fp)) continue;
        const stat = fs.statSync(fp);
        const asset: MediaAsset = {
          id: `demo_tpl_${demo.id}_${now}_${i}`,
          name: demo.name,
          kind: 'video',
          sourcePath: fp,
          durationUs: Math.round(demo.durationSec * US_PER_SEC),
          width: demo.width,
          height: demo.height,
          fps: 30,
          hasAudio: false,
          fileSizeBytes: stat.size,
          createdAt: now,
          proxyPath: fp,
          proxyStatus: 'ready',
        };
        ctx.registeredAssets.set(asset.id, asset);
        assets.push(asset);
      }
    }
    sendJson(req, res, 200, { assets });
    return true;
  }

  if (pathname === '/api/media/proxy' && req.method === 'POST') {
    const body = await readJsonBody(req);
    const project = ctx.db.getProject(body.projectId);
    const asset = project?.assets[body.assetId];
    if (!project || !asset) {
      sendJson(req, res, 404, { error: 'Asset not found' });
      return true;
    }
    const proxyPath = await generateProxy(asset, ctx.cacheDir);
    asset.proxyPath = proxyPath;
    asset.proxyStatus = 'ready';
    ctx.registeredAssets.set(asset.id, asset);
    const updated = ctx.db.applyProjectSnapshot(project.id, `Generate Proxy: ${asset.name}`, project);
    sendJson(req, res, 200, { proxyPath, project: updated });
    return true;
  }

  if (pathname === '/api/media/freeze-frame' && req.method === 'POST') {
    const body = await readJsonBody(req);
    const project = ctx.db.getProject(body.projectId);
    const asset = project?.assets[body.assetId];
    if (!project || !asset) {
      sendJson(req, res, 404, { error: 'Asset not found' });
      return true;
    }
    const framePath = path.join(ctx.mediaDir, `freeze_${asset.id}_${Date.now()}.png`);
    await execFileAsync('ffmpeg', [
      '-y',
      '-ss', Math.max(0, body.sourceTimeUs / US_PER_SEC).toFixed(3),
      '-i', asset.sourcePath,
      '-frames:v', '1',
      framePath,
    ]);
    const freezeAsset = await probeMedia(framePath, `asset_freeze_${Date.now()}`);
    freezeAsset.durationUs = 2 * US_PER_SEC;
    freezeAsset.thumbnailStripPath = await generateThumbnailStrip(freezeAsset, ctx.cacheDir).catch(() => null);
    ctx.registeredAssets.set(freezeAsset.id, freezeAsset);
    sendJson(req, res, 200, { asset: freezeAsset });
    return true;
  }

  // LUTs
  if (pathname === '/api/luts/upload' && req.method === 'POST') {
    const body = await readJsonBody(req);
    const parsed = parseCubeLUT(body.content);
    const lutId = body.id || `lut_${Date.now()}`;
    const cubePath = path.join(ctx.lutsDir, `${lutId}.cube`);
    fs.writeFileSync(cubePath, body.content, 'utf8');
    sendJson(req, res, 200, { id: lutId, title: parsed.title, size: parsed.size, filePath: cubePath, data: Array.from(parsed.data) });
    return true;
  }
  const lutGetMatch = pathname.match(/^\/api\/luts\/([^/]+)$/);
  if (lutGetMatch && req.method === 'GET') {
    const lutId = path.basename(decodeURIComponent(lutGetMatch[1]!)).replace(/[^a-zA-Z0-9._-]/g, '');
    const cleanId = lutId.replace(/\.cube$/i, '');
    const userCube = path.join(ctx.lutsDir, `${cleanId}.cube`);
    const builtinCube = path.join(ctx.presetsAssetsDir, 'luts', `${cleanId}.cube`);
    const cubePath = fs.existsSync(userCube) ? userCube : fs.existsSync(builtinCube) ? builtinCube : null;
    if (!cubePath) {
      sendJson(req, res, 404, { error: 'LUT not found' });
      return true;
    }
    const parsed = parseCubeLUT(fs.readFileSync(cubePath, 'utf8'));
    sendJson(req, res, 200, { id: cleanId, title: parsed.title, size: parsed.size, filePath: cubePath, data: Array.from(parsed.data) });
    return true;
  }

  // Fonts, Stickers, CapCut Vault Sync, Builtin LUTs/Audio/Stock
  const presetFontMatch = pathname.match(/^\/api\/presets\/font\/([^/]+)$/);
  if (presetFontMatch && req.method === 'GET') {
    const safeName = path.basename(decodeURIComponent(presetFontMatch[1]!)).replace(/[^a-zA-Z0-9._-]/g, '');
    const fontPath = path.join(ctx.presetsAssetsDir, 'fonts', safeName);
    if (!safeName || !fs.existsSync(fontPath)) {
      sendJson(req, res, 404, { error: 'Built-in CapCut font not found' });
      return true;
    }
    const ext = path.extname(safeName).toLowerCase();
    res.writeHead(200, { ...corsHeadersFor(req), 'Content-Type': ext === '.otf' ? 'font/otf' : 'font/ttf', 'Cache-Control': 'public, max-age=31536000, immutable' });
    fs.createReadStream(fontPath).pipe(res);
    return true;
  }
  if (pathname === '/api/presets/fonts' && req.method === 'GET') {
    sendJson(req, res, 200, { items: CAPCUT_FONTS_CATALOG });
    return true;
  }
  const presetStickerMatch = pathname.match(/^\/api\/presets\/sticker\/([^/]+)$/);
  if (presetStickerMatch && req.method === 'GET') {
    const safeName = path.basename(decodeURIComponent(presetStickerMatch[1]!)).replace(/[^a-zA-Z0-9._-]/g, '');
    const stkPath = path.join(ctx.presetsAssetsDir, 'stickers', safeName);
    if (!safeName || !fs.existsSync(stkPath)) {
      sendJson(req, res, 404, { error: 'Built-in CapCut sticker not found' });
      return true;
    }
    const ext = path.extname(safeName).toLowerCase();
    const mime = ext === '.gif' ? 'image/gif' : ext === '.webp' ? 'image/webp' : 'image/png';
    res.writeHead(200, { ...corsHeadersFor(req), 'Content-Type': mime, 'Cache-Control': 'public, max-age=31536000, immutable' });
    fs.createReadStream(stkPath).pipe(res);
    return true;
  }
  if (pathname === '/api/capcut/sync-local-vault' && req.method === 'POST') {
    const body = await readJsonBody(req);
    const result = scanAndSyncLocalCapCutVault({
      dataDir: path.dirname(ctx.lutsDir),
      customDir: typeof body.dir === 'string' && body.dir.trim() ? body.dir.trim() : undefined,
    });
    sendJson(req, res, 200, result);
    return true;
  }
  if (pathname === '/api/capcut/import-template-url' && req.method === 'POST') {
    const body = await readJsonBody(req);
    const url = String(body.url ?? '').trim();
    if (!url) {
      sendJson(req, res, 400, { error: 'url is required' });
      return true;
    }
    const imported = await importCapCutTemplateFromUrl(url);
    sendJson(req, res, 200, imported);
    return true;
  }

  if (pathname === '/api/templates/capcut-trending' && req.method === 'GET') {
    const locale = reqUrl.searchParams.get('locale') === 'en' ? 'en' : 'vi-vn';
    const query = reqUrl.searchParams.get('q') ?? undefined;
    const rawLimit = Number(reqUrl.searchParams.get('limit') ?? 36);
    const limit = Number.isFinite(rawLimit) ? rawLimit : 36;
    const trending = await fetchCapCutTrendingTemplates({ locale, query, limit });
    sendJson(req, res, 200, trending);
    return true;
  }

  if (pathname === '/api/templates/import-external-json' && req.method === 'POST') {
    const body = await readJsonBody(req);
    const filename = typeof body.filename === 'string' ? body.filename : undefined;
    const rawData = body.data ?? body.template ?? body;
    const parsed = parseExternalJsonTemplate(rawData, filename);
    if (!parsed) {
      sendJson(req, res, 400, { error: 'Không nhận diện được định dạng JSON (hỗ trợ Shotstack, FableCut/OpenCut, Remotion scenes).' });
      return true;
    }
    sendJson(req, res, 200, { template: parsed });
    return true;
  }
  const presetLutMatch = pathname.match(/^\/api\/presets\/luts\/([^/]+)$/);
  if (presetLutMatch && req.method === 'GET') {
    const rawId = path.basename(decodeURIComponent(presetLutMatch[1]!)).replace(/[^a-zA-Z0-9._-]/g, '');
    const cleanId = rawId.replace(/\.cube$/i, '');
    const preset = LUT_BY_ID[cleanId];
    const cubePath = path.join(ctx.presetsAssetsDir, 'luts', preset ? preset.filename : `${cleanId}.cube`);
    if (!fs.existsSync(cubePath)) {
      sendJson(req, res, 404, { error: 'Built-in LUT not found' });
      return true;
    }
    const parsed = parseCubeLUT(fs.readFileSync(cubePath, 'utf8'));
    sendJson(req, res, 200, { id: cleanId, title: preset?.title || parsed.title, size: parsed.size, filePath: cubePath, data: Array.from(parsed.data) });
    return true;
  }
  const presetAudioMatch = pathname.match(/^\/api\/presets\/audio\/([^/]+)$/);
  if (presetAudioMatch && (req.method === 'GET' || req.method === 'HEAD')) {
    const rawName = path.basename(decodeURIComponent(presetAudioMatch[1]!)).replace(/[^a-zA-Z0-9._-]/g, '');
    const cleanId = rawName.replace(/\.m4a$/i, '');
    const preset = AUDIO_BY_ID[cleanId];
    const audioPath = path.join(ctx.presetsAssetsDir, 'audio', preset ? preset.filename : `${cleanId}.m4a`);
    if (!fs.existsSync(audioPath)) {
      sendJson(req, res, 404, { error: 'Built-in audio not found' });
      return true;
    }
    serveMediaWithRange(req, res, audioPath);
    return true;
  }
  if (pathname === '/api/presets/audio/add' && req.method === 'POST') {
    const body = await readJsonBody(req);
    const preset = AUDIO_BY_ID[body.presetId];
    if (!preset) {
      sendJson(req, res, 404, { error: 'Unknown audio presetId' });
      return true;
    }
    const audioPath = path.join(ctx.presetsAssetsDir, 'audio', preset.filename);
    if (!fs.existsSync(audioPath)) {
      sendJson(req, res, 404, { error: `Built-in audio missing on disk: ${preset.filename}` });
      return true;
    }
    const stat = fs.statSync(audioPath);
    const asset: MediaAsset = {
      id: `preset_${preset.id}`,
      name: preset.name,
      kind: 'audio',
      sourcePath: audioPath,
      durationUs: Math.round(preset.durationSec * US_PER_SEC),
      width: 0,
      height: 0,
      fps: 30,
      hasAudio: true,
      codecAudio: 'aac',
      fileSizeBytes: stat.size,
      createdAt: Date.now(),
      proxyStatus: 'ready',
      beatsUs: preset.beatsUs.length > 0 ? [...preset.beatsUs] : undefined,
    };
    asset.waveformPath = await extractWaveformPeaks(asset, ctx.cacheDir).catch(() => null);
    ctx.registeredAssets.set(asset.id, asset);
    sendJson(req, res, 200, { asset, preset });
    return true;
  }
  if (pathname === '/api/presets/stock' && req.method === 'GET') {
    sendJson(req, res, 200, { items: STOCK_MEDIA_CATALOG });
    return true;
  }
  const presetStockMatch = pathname.match(/^\/api\/presets\/stock\/([^/]+)$/);
  if (presetStockMatch && (req.method === 'GET' || req.method === 'HEAD')) {
    const rawName = path.basename(decodeURIComponent(presetStockMatch[1]!)).replace(/[^a-zA-Z0-9._-]/g, '');
    const cleanId = rawName.replace(/\.mp4$/i, '');
    const preset = STOCK_BY_ID[cleanId];
    const stockPath = path.join(ctx.presetsAssetsDir, 'stock', preset ? preset.filename : `${cleanId}.mp4`);
    if (!fs.existsSync(stockPath)) {
      sendJson(req, res, 404, { error: 'Built-in stock video not found' });
      return true;
    }
    serveMediaWithRange(req, res, stockPath);
    return true;
  }
  if (pathname === '/api/presets/stock/add' && req.method === 'POST') {
    const body = await readJsonBody(req);
    const preset = STOCK_BY_ID[body.presetId];
    if (!preset) {
      sendJson(req, res, 404, { error: 'Unknown stock presetId' });
      return true;
    }
    const stockPath = path.join(ctx.presetsAssetsDir, 'stock', preset.filename);
    if (!fs.existsSync(stockPath)) {
      sendJson(req, res, 404, { error: `Built-in stock missing on disk: ${preset.filename}` });
      return true;
    }
    const asset = await probeMedia(stockPath, `stock_${preset.id}_${Date.now()}`);
    asset.name = preset.name;
    asset.thumbnailStripPath = await generateThumbnailStrip(asset, ctx.cacheDir).catch(() => null);
    asset.proxyPath = stockPath;
    asset.proxyStatus = 'ready';
    ctx.registeredAssets.set(asset.id, asset);
    sendJson(req, res, 200, { asset, preset });
    return true;
  }
  if (pathname === '/api/presets/import-pack' && req.method === 'POST') {
    const body = await readJsonBody(req);
    const importedLuts = [];
    for (const lut of body.luts ?? []) {
      const cleanId = (lut.id || lut.filename || `pack_lut_${Date.now()}`).replace(/\.cube$/i, '').replace(/[^a-zA-Z0-9._-]/g, '_');
      const parsed = parseCubeLUT(lut.content);
      const cubePath = path.join(ctx.lutsDir, `${cleanId}.cube`);
      fs.writeFileSync(cubePath, lut.content, 'utf8');
      importedLuts.push({ id: cleanId, title: parsed.title || cleanId, size: parsed.size, filePath: cubePath, data: Array.from(parsed.data) });
    }
    const importedAudio = [];
    for (const af of body.audioFiles ?? []) {
      const safeName = path.basename(af.filename).replace(/[^a-zA-Z0-9._-]/g, '_');
      const outAudio = path.join(ctx.mediaDir, `pack_${Date.now()}_${safeName}`);
      fs.writeFileSync(outAudio, Buffer.from(af.base64, 'base64'));
      const probed = await probeMedia(outAudio, `pack_aud_${Date.now()}_${Math.random().toString(36).slice(2, 5)}`);
      probed.waveformPath = await extractWaveformPeaks(probed, ctx.cacheDir).catch(() => null);
      ctx.registeredAssets.set(probed.id, probed);
      importedAudio.push(probed);
    }
    sendJson(req, res, 200, { ok: true, packName: body.packName || 'Local Pack', importedLuts, importedAudio });
    return true;
  }

  // Audio recording, Smart Remix, Royalty-Free Music/SFX search & download, Local Audio Folder Importer
  if (pathname === '/api/audio/record-upload' && req.method === 'POST') {
    const rawBuf = await readRawBuffer(req);
    const extHint = (reqUrl.searchParams.get('ext') || 'webm').replace(/[^a-z0-9]/gi, '').slice(0, 6) || 'webm';
    const stamp = Date.now();
    const rawPath = path.join(ctx.tempDir, `vo_raw_${stamp}.${extHint}`);
    const wavPath = path.join(ctx.mediaDir, `voiceover_${stamp}.wav`);
    fs.writeFileSync(rawPath, rawBuf);
    try {
      await execFileAsync('ffmpeg', ['-y', '-i', rawPath, '-ar', '48000', '-ac', '2', '-c:a', 'pcm_s16le', wavPath]);
    } finally {
      if (fs.existsSync(rawPath)) fs.unlinkSync(rawPath);
    }
    const asset = await probeMedia(wavPath, `vo_${stamp}`);
    asset.name = `Ghi Âm Voiceover ${new Date().toLocaleTimeString('vi-VN', { hour: '2-digit', minute: '2-digit', second: '2-digit' })}`;
    asset.waveformPath = await extractWaveformPeaks(asset, ctx.cacheDir).catch(() => null);
    ctx.registeredAssets.set(asset.id, asset);
    sendJson(req, res, 200, { asset });
    return true;
  }

  if (pathname === '/api/audio/smart-remix' && req.method === 'POST') {
    const body = await readJsonBody(req);
    const srcAsset = ctx.registeredAssets.get(body.assetId) ?? ctx.db.findAssetById(body.assetId);
    if (!srcAsset) {
      sendJson(req, res, 404, { error: 'Audio asset not found' });
      return true;
    }
    const outPath = path.join(ctx.mediaDir, `${srcAsset.id}_remix_${Date.now()}.m4a`);
    await smartRemixAudio(srcAsset.sourcePath, srcAsset.durationUs, body.targetDurationUs, body.outroStartUs, outPath);
    const remixAsset = await probeMedia(outPath, `asset_remix_${Date.now()}`);
    remixAsset.name = `${srcAsset.name} (Remix)`;
    remixAsset.waveformPath = await extractWaveformPeaks(remixAsset, ctx.cacheDir).catch(() => null);
    ctx.registeredAssets.set(remixAsset.id, remixAsset);
    sendJson(req, res, 200, { asset: remixAsset });
    return true;
  }

  if (pathname === '/api/audio/search-royalty-free' && req.method === 'POST') {
    const body = await readJsonBody(req);
    const result = await searchRoyaltyFreeAudio({
      query: String(body.query ?? ''),
      kind: body.kind === 'sfx' ? 'sfx' : 'music',
      provider: body.provider,
      apiKey: body.apiKey,
      limit: typeof body.limit === 'number' ? body.limit : 12,
    });
    sendJson(req, res, 200, result);
    return true;
  }

  if (pathname === '/api/audio/download-url' && req.method === 'POST') {
    const body = await readJsonBody(req);
    const asset = await downloadRemoteAudioAsset({
      url: String(body.url ?? ''),
      title: typeof body.title === 'string' ? body.title : undefined,
      mediaDir: ctx.mediaDir,
      cacheDir: ctx.cacheDir,
      tempDir: ctx.tempDir,
      detectBeatsGrid: body.detectBeatsGrid !== false,
    });
    ctx.registeredAssets.set(asset.id, asset);
    sendJson(req, res, 200, { asset });
    return true;
  }

  if (pathname === '/api/audio/import-folder' && req.method === 'POST') {
    const body = await readJsonBody(req);
    const result = await importLocalAudioFolder({
      folderPath: String(body.folderPath ?? ''),
      cacheDir: ctx.cacheDir,
      tempDir: ctx.tempDir,
      limit: typeof body.limit === 'number' ? body.limit : 20,
      detectBeatsGrid: Boolean(body.detectBeatsGrid),
    });
    result.imported.forEach((a) => ctx.registeredAssets.set(a.id, a));
    sendJson(req, res, 200, result);
    return true;
  }

  return false;
}
