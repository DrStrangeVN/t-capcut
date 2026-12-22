import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {
  US_PER_SEC,
  createDefaultAudioState,
  createDefaultChromaKey,
  createDefaultColorGrade,
  createDefaultMask,
  createDefaultSpeed,
  createDefaultTextStyle,
  createDefaultTransform,
  type Clip,
  type MediaAsset,
} from '@t-capcut/schema';
import {
  ProjectDatabase,
  TCapCutEngineServer,
  ExportContentCacheManager,
  analyzeLongVideoForViralClips,
  buildRecap7ActPlan,
  canonicalWaveformKey,
  compareSemver,
  compute22RhythmFormulasFromPcm,
  exportProjectArchiveZip,
  extractHeatmapPeaks,
  importProjectArchiveZip,
  parseInnertubeHeatmapFromHtml,
  parseVoiceScriptSegments,
  rematchRecapSentence,
  applyChatCutPlan,
  buildChatCutPlan,
  buildLlmRequestSpec,
  createDemoMediaSample,
  detectBeats,
  detectScenes,
  detectSilence,
  downloadWhisperModel,
  exportProject,
  extractJsonObject,
  extractLlmResponseText,
  extractWaveformPeaks,
  findHeadlessBrowserBinary,
  findNearestBeatUs,
  findWhisperModel,
  generateAiBrollMedia,
  generateEdgeSecMsGec,
  generateNeuralTtsVoiceover,
  generateProxy,
  generateThumbnailStrip,
  generateViralShortsBatch,
  getAiCapabilities,
  importLocalAudioFolder,
  parseBatchCsvToItems,
  prerenderSegment,
  probeAiMediaProviders,
  probeMedia,
  runAppleVisionActiveSpeakerTrack,
  searchRoyaltyFreeAudio,
  transcribeMedia,
} from '../index.js';

describe('@t-capcut/engine', () => {
  it('persists SQLite WAL JSON-Patch deltas cleanly and performs fast branching Undo/Redo', () => {
    const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'tcapcut-db-'));
    const db = new ProjectDatabase(path.join(tmpDir, 'test.sqlite'));
    try {
      const p0 = db.createProject('p1', 'WAL Test');
      assert.equal(p0.name, 'WAL Test');

      const t0 = Date.now();
      let cur = p0;
      for (let i = 0; i < 100; i++) {
        cur = db.applyProjectSnapshot('p1', `Step ${i}`, { ...cur, name: `WAL Test ${i}` });
      }
      const elapsed = Date.now() - t0;
      assert.ok(elapsed < 3000, `100 WAL patch commits took ${elapsed}ms`);

      const stats = db.getCommandStorageStats('p1');
      assert.equal(stats.count, 100);
      assert.ok(stats.totalBytes < 120_000, `Expected compact JSON patch history, got ${stats.totalBytes} bytes`);

      const undone = db.undo('p1');
      assert.equal(undone.project.name, 'WAL Test 98');
      const redone = db.redo('p1');
      assert.equal(redone.project.name, 'WAL Test 99');
    } finally {
      db.close();
      fs.rmSync(tmpDir, { recursive: true, force: true });
    }
  });

  it('enforces session-token auth & media path confinement, exports compounds & LUTs, and streams SSE progress', async () => {
    const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'tcapcut-media-'));
    const projectRoot = path.resolve(process.cwd(), '..', '..');
    const server = new TCapCutEngineServer({ projectRoot, dataDir: tmpDir });
    const { url } = await server.start(0);
    const authHeaders = { 'X-TCapCut-Token': server.sessionToken };

    try {
      const samplePath = await createDemoMediaSample(path.join(tmpDir, 'media'));
      const asset = await probeMedia(samplePath, 'asset_demo');
      assert.equal(asset.kind, 'video');
      assert.ok(asset.durationUs > 5 * US_PER_SEC);
      assert.equal(asset.hasAudio, true);
      assert.equal(asset.filmstripCols, 24);

      const [proxyPath, stripPath, waveformPath] = await Promise.all([
        generateProxy(asset, path.join(tmpDir, 'cache')),
        generateThumbnailStrip(asset, path.join(tmpDir, 'cache'), 24),
        extractWaveformPeaks(asset, path.join(tmpDir, 'cache')),
      ]);
      assert.ok(fs.existsSync(proxyPath));
      assert.ok(fs.existsSync(stripPath));
      assert.ok(fs.existsSync(waveformPath));

      const silences = await detectSilence(samplePath, -30, 0.4);
      assert.ok(silences.length >= 1, 'Expected at least 1 silence gap around 2.0-3.2s');

      const beats = await detectBeats(samplePath, path.join(tmpDir, 'tmp'));
      assert.ok(Array.isArray(beats));

      const scenes = await detectScenes(samplePath, 14);
      assert.ok(Array.isArray(scenes));

      const tx = await transcribeMedia(asset, path.join(tmpDir, 'tmp'), path.join(tmpDir, 'models'), 'vi');
      assert.ok(tx.segments.length >= 1);

      let project = server.db.createProject('p_e2e', 'E2E Pipeline');
      project.assets[asset.id] = asset;

      // Upload a 3D LUT via API and attach it to clip
      const lutCube = `TITLE "Warm Test"\nLUT_3D_SIZE 2\n0 0 0\n1 0 0\n0 1 0\n1 1 0\n0 0 1\n1 0 1\n0 1 1\n1 1 1\n`;
      const lutRes = await fetch(`${url}/api/luts/upload`, {
        method: 'POST',
        headers: { ...authHeaders, 'Content-Type': 'application/json' },
        body: JSON.stringify({ id: 'lut_test_warm', content: lutCube }),
      });
      assert.equal(lutRes.status, 200);
      const lutJson = (await lutRes.json()) as { id: string; title: string; size: number; filePath: string };
      project.luts = { [lutJson.id]: { id: lutJson.id, title: lutJson.title, size: lutJson.size, filePath: lutJson.filePath } };

      const clip: Clip = {
        id: 'c_main',
        trackId: 'track_main',
        assetId: asset.id,
        kind: 'video',
        name: asset.name,
        timelineStartUs: 0,
        durationUs: asset.durationUs,
        sourceStartUs: 0,
        sourceDurationUs: asset.durationUs,
        locked: false,
        disabled: false,
        transform: createDefaultTransform(),
        colorGrade: { ...createDefaultColorGrade(), lutId: lutJson.id, lutName: lutJson.title },
        chromaKey: createDefaultChromaKey(),
        mask: createDefaultMask(),
        speed: createDefaultSpeed(),
        audio: createDefaultAudioState(),
        keyframes: {},
        effects: [],
        aiMattingEnabled: false,
        autoReframeEnabled: false,
      };
      project.clips[clip.id] = clip;
      project = server.db.applyProjectSnapshot('p_e2e', 'Add main clip', project);

      // Test Segment Pre-Render Cache (miss then hit)
      const pre1 = await prerenderSegment(project, clip, path.join(tmpDir, 'cache', 'prerender'), server.db);
      assert.equal(pre1.cacheHit, false);
      const pre2 = await prerenderSegment(project, clip, path.join(tmpDir, 'cache', 'prerender'), server.db);
      assert.equal(pre2.cacheHit, true);

      // Test Security: unauthenticated API rejected (401)
      const unauthResp = await fetch(`${url}/api/projects`);
      assert.equal(unauthResp.status, 401);

      // Test Security: /etc/passwd traversal rejected even WITH token (403)
      const traversalResp = await fetch(`${url}/api/media/stream?path=${encodeURIComponent('/etc/passwd')}`, {
        headers: authHeaders,
      });
      assert.equal(traversalResp.status, 403);

      // Test asset streaming by assetId with HTTP 206 Range
      const assetStreamResp = await fetch(
        `${url}/api/media/asset/${encodeURIComponent(asset.id)}?variant=source&token=${server.sessionToken}`,
        { headers: { Range: 'bytes=0-1023' } }
      );
      assert.equal(assetStreamResp.status, 206);

      // Test Compound Clip Export
      const cmpProject = JSON.parse(JSON.stringify(project)) as typeof project;
      cmpProject.nestedTimelines = {
        cmp_e2e: {
          id: 'cmp_e2e',
          name: 'Compound E2E',
          tracks: [cmpProject.tracks[3]],
          clips: { c_inner: { ...clip, id: 'c_inner', durationUs: 2 * US_PER_SEC, sourceDurationUs: 2 * US_PER_SEC } },
        },
      };
      cmpProject.clips = {
        c_cmp: {
          ...clip,
          id: 'c_cmp',
          kind: 'compound',
          assetId: null,
          compoundTimelineId: 'cmp_e2e',
          durationUs: 2 * US_PER_SEC,
        },
      };
      const cmpOut = path.join(tmpDir, 'exports', 'compound.mp4');
      const cmpRes = await exportProject(
        cmpProject,
        { mode: 'hardware', codec: 'h264', lutsDir: server.lutsDir, outputPath: cmpOut },
        path.join(tmpDir, 'tmp'),
        server.db
      );
      assert.ok(fs.existsSync(cmpOut) && cmpRes.fileSizeBytes > 5_000);

      // Test T-ChatCut v2 Plan + Apply + Word-level Karaoke Export + Audio-only mix
      const plan = await buildChatCutPlan(
        project,
        'Cắt hết khoảng lặng và thêm phụ đề karaoke màu vàng',
        path.join(tmpDir, 'tmp'),
        path.join(tmpDir, 'models')
      );
      assert.ok(plan.ops.length >= 2);
      const edited = applyChatCutPlan(project, plan);
      assert.ok(Object.values(edited.clips).some((c) => c.kind === 'text' && c.text?.karaokeEnabled));

      const hwOut = path.join(tmpDir, 'exports', 'hardware.mp4');
      const progressSeen: number[] = [];
      const hwRes = await exportProject(
        edited,
        {
          mode: 'hardware',
          codec: 'h264',
          burnSubtitles: true,
          loudnorm: true,
          lutsDir: server.lutsDir,
          outputPath: hwOut,
          onProgress: (ev) => progressSeen.push(ev.percent),
        },
        path.join(tmpDir, 'tmp'),
        server.db
      );
      assert.ok(fs.existsSync(hwOut) && hwRes.fileSizeBytes > 10_000);
      assert.ok(progressSeen.length >= 1, 'Expected FFmpeg progress callbacks');

      const wavOut = path.join(tmpDir, 'exports', 'mix.wav');
      const wavRes = await exportProject(
        edited,
        { mode: 'audio-only', loudnorm: true, outputPath: wavOut },
        path.join(tmpDir, 'tmp'),
        server.db
      );
      assert.ok(fs.existsSync(wavOut) && wavRes.fileSizeBytes > 10_000);

      // Test HTTP Range Streaming on exported MP4 in exportsDir
      const rangeResp = await fetch(`${url}/api/media/stream?path=${encodeURIComponent(hwOut)}`, {
        headers: { ...authHeaders, Range: 'bytes=0-1023' },
      });
      assert.equal(rangeResp.status, 206);

      // Test Public Health endpoint
      const healthResp = await fetch(`${url}/api/health`);
      assert.equal(healthResp.status, 200);
      const healthJson = (await healthResp.json()) as { ok: boolean; version: string };
      assert.equal(healthJson.ok, true);
      assert.equal(healthJson.version, '12.0.0');

      // Test SSE /api/export/start + /events progress stream
      const startRes = await fetch(`${url}/api/export/start`, {
        method: 'POST',
        headers: { ...authHeaders, 'Content-Type': 'application/json' },
        body: JSON.stringify({
          projectId: project.id,
          options: { mode: 'audio-only', loudnorm: false },
        }),
      });
      assert.equal(startRes.status, 200);
      const { jobId } = (await startRes.json()) as { jobId: string };
      const sseRes = await fetch(`${url}/api/export/${encodeURIComponent(jobId)}/events`, {
        headers: authHeaders,
      });
      assert.equal(sseRes.status, 200);
      const sseText = await sseRes.text();
      assert.ok(sseText.includes('event: done'), `Expected SSE done event, got:\n${sseText}`);

      // Test Exact WYSIWYG Frame-Pipe Export endpoint (4 solid cyan RGBA frames at 320x180)
      const pipeProj = server.db.createProject('p_pipe', 'Pipe Test');
      pipeProj.settings.width = 320;
      pipeProj.settings.height = 180;
      pipeProj.settings.fps = 2;
      server.db.saveImportedProject(pipeProj);
      const pipeOut = path.join(tmpDir, 'exports', 'wysiwyg_pipe.mp4');
      const pipeStart = await fetch(`${url}/api/export/start`, {
        method: 'POST',
        headers: { ...authHeaders, 'Content-Type': 'application/json' },
        body: JSON.stringify({
          projectId: pipeProj.id,
          options: { mode: 'wysiwyg-pipe', codec: 'h264', width: 320, height: 180, fps: 2, outputPath: pipeOut },
        }),
      });
      assert.equal(pipeStart.status, 200);
      const { jobId: pipeJobId } = (await pipeStart.json()) as { jobId: string };
      const rgbaFrame = new Uint8Array(320 * 180 * 4);
      for (let i = 0; i < rgbaFrame.length; i += 4) {
        rgbaFrame[i] = 34;
        rgbaFrame[i + 1] = 211;
        rgbaFrame[i + 2] = 238;
        rgbaFrame[i + 3] = 255;
      }
      for (let f = 0; f < 4; f++) {
        const fRes = await fetch(`${url}/api/export/${encodeURIComponent(pipeJobId)}/frames`, {
          method: 'POST',
          headers: { ...authHeaders, 'Content-Type': 'application/octet-stream' },
          body: rgbaFrame,
        });
        assert.equal(fRes.status, 200);
      }
      const finishRes = await fetch(`${url}/api/export/${encodeURIComponent(pipeJobId)}/finish-frames`, {
        method: 'POST',
        headers: authHeaders,
      });
      assert.equal(finishRes.status, 200);
      assert.ok(fs.existsSync(pipeOut) && fs.statSync(pipeOut).size > 500);
      const probedPipe = await probeMedia(pipeOut, 'pipe_out');
      assert.equal(probedPipe.kind, 'video');
      assert.equal(probedPipe.width, 320);
      assert.equal(probedPipe.height, 180);

      // Verify v3.0.0 Embedded Offline Presets endpoints (LUTs, Audio Range 206, Audio Add + ChatCut v3)
      const presetLutRes = await fetch(`${url}/api/presets/luts/lut_kodak_2383`, { headers: authHeaders });
      assert.equal(presetLutRes.status, 200);
      const presetLutJson = (await presetLutRes.json()) as { id: string; size: number; data: number[] };
      assert.equal(presetLutJson.id, 'lut_kodak_2383');
      assert.equal(presetLutJson.size, 17);
      assert.equal(presetLutJson.data.length, 17 * 17 * 17 * 3);

      const audioRangeRes = await fetch(`${url}/api/presets/audio/mus_lofi_midnight.m4a`, {
        headers: { ...authHeaders, Range: 'bytes=0-1023' },
      });
      assert.equal(audioRangeRes.status, 206);
      const audioBytes = await audioRangeRes.arrayBuffer();
      assert.equal(audioBytes.byteLength, 1024);

      const addAudioRes = await fetch(`${url}/api/presets/audio/add`, {
        method: 'POST',
        headers: { ...authHeaders, 'Content-Type': 'application/json' },
        body: JSON.stringify({ presetId: 'mus_beat_tiktok128' }),
      });
      assert.equal(addAudioRes.status, 200);
      const { asset: addedMus } = (await addAudioRes.json()) as { asset: MediaAsset };
      assert.equal(addedMus.kind, 'audio');
      assert.ok((addedMus.beatsUs?.length ?? 0) > 15);

      // Verify HEAD + 206 Byte-Range streaming for preset audio & stock (required by macOS WKWebView CoreMedia)
      const queryTok = encodeURIComponent(authHeaders['X-TCapCut-Token'] ?? '');
      const headAudioRes = await fetch(`${url}/api/presets/audio/mus_lofi_midnight.m4a?token=${queryTok}`, {
        method: 'HEAD',
      });
      assert.equal(headAudioRes.status, 200);
      assert.equal(headAudioRes.headers.get('content-type'), 'audio/mp4');
      assert.equal(headAudioRes.headers.get('accept-ranges'), 'bytes');
      assert.ok(Number(headAudioRes.headers.get('content-length')) > 10_000);
      assert.equal((await headAudioRes.arrayBuffer()).byteLength, 0);

      const rangeAudioRes = await fetch(`${url}/api/presets/audio/mus_lofi_midnight.m4a?token=${queryTok}`, {
        headers: { Range: 'bytes=0-1023' },
      });
      assert.equal(rangeAudioRes.status, 206);
      assert.equal(rangeAudioRes.headers.get('content-type'), 'audio/mp4');
      assert.equal((await rangeAudioRes.arrayBuffer()).byteLength, 1024);

      const headStockRes = await fetch(`${url}/api/presets/stock/stock_intro_countdown.mp4?token=${queryTok}`, {
        method: 'HEAD',
      });
      assert.equal(headStockRes.status, 200);
      assert.equal(headStockRes.headers.get('content-type'), 'video/mp4');
      assert.equal((await headStockRes.arrayBuffer()).byteLength, 0);

      const unknownApiHeadRes = await fetch(`${url}/api/does-not-exist?token=${queryTok}`, {
        method: 'HEAD',
      });
      assert.equal(unknownApiHeadRes.status, 404);
      assert.ok((unknownApiHeadRes.headers.get('content-type') || '').includes('application/json'));

      pipeProj.clips.clip_chat = {
        id: 'clip_chat',
        trackId: pipeProj.tracks.find((t) => t.isMain)?.id ?? 'track_main',
        assetId: null,
        kind: 'video',
        name: 'Sample Clip',
        timelineStartUs: 0,
        durationUs: 3 * US_PER_SEC,
        sourceStartUs: 0,
        sourceDurationUs: 3 * US_PER_SEC,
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
      server.db.saveImportedProject(pipeProj);

      const v3ChatRes = await fetch(`${url}/api/chatcut/plan`, {
        method: 'POST',
        headers: { ...authHeaders, 'Content-Type': 'application/json' },
        body: JSON.stringify({
          projectId: pipeProj.id,
          prompt: 'Gắn màu Kodak 2383 và hiệu ứng Halation',
        }),
      });
      assert.equal(v3ChatRes.status, 200);
      const { plan: v3Plan } = (await v3ChatRes.json()) as { plan: { ops: Array<{ op: string; payload?: Record<string, unknown> }> } };
      assert.ok(v3Plan.ops.some((o) => o.op === 'apply_color' && o.payload?.lutId === 'lut_kodak_2383'));
      assert.ok(v3Plan.ops.some((o) => o.op === 'add_effect' && o.payload?.shaderId === 'halation'));

      // Verify v4.0 Universal Template Pack ZIP + System Fonts + Offline TTS + Smart Music Remix
      const packRes = await fetch(`${url}/api/templates/export-pack`, {
        method: 'POST',
        headers: { ...authHeaders, 'Content-Type': 'application/json' },
        body: JSON.stringify({ projectId: pipeProj.id, templateName: 'V4 Pack Test' }),
      });
      assert.equal(packRes.status, 200);
      const packJson = (await packRes.json()) as { filename: string; contentBase64: string };
      assert.ok(packJson.filename.endsWith('.tcapcut-tpl'));

      const importUnivRes = await fetch(`${url}/api/interop/import-universal`, {
        method: 'POST',
        headers: { ...authHeaders, 'Content-Type': 'application/json' },
        body: JSON.stringify({ filename: packJson.filename, contentBase64: packJson.contentBase64 }),
      });
      assert.equal(importUnivRes.status, 200);
      const univJson = (await importUnivRes.json()) as { kind: string; project?: { name: string } };
      assert.equal(univJson.kind, 'project');
      assert.equal(univJson.project?.name, 'V4 Pack Test');

      const fontsRes = await fetch(`${url}/api/system/fonts`, { headers: authHeaders });
      assert.equal(fontsRes.status, 200);
      const fontsJson = (await fontsRes.json()) as { fonts: string[] };
      assert.ok(fontsJson.fonts.length >= 4);

      const ttsRes = await fetch(`${url}/api/ai/tts`, {
        method: 'POST',
        headers: { ...authHeaders, 'Content-Type': 'application/json' },
        body: JSON.stringify({ text: 'Xin chào T-CapCut Studio', language: 'vi' }),
      });
      assert.equal(ttsRes.status, 200);
      const ttsJson = (await ttsRes.json()) as { asset: MediaAsset };
      assert.equal(ttsJson.asset.kind, 'audio');
      assert.ok(ttsJson.asset.durationUs > 400_000);

      const remixRes = await fetch(`${url}/api/audio/smart-remix`, {
        method: 'POST',
        headers: { ...authHeaders, 'Content-Type': 'application/json' },
        body: JSON.stringify({ assetId: addedMus.id, targetDurationUs: 5_000_000 }),
      });
      assert.equal(remixRes.status, 200);
      const remixJson = (await remixRes.json()) as { asset: MediaAsset };
      assert.ok(remixJson.asset.durationUs > 4_000_000 && remixJson.asset.durationUs < 6_500_000);

      // Verify v7.0.0 Brand Kits, Quick-Create Template, Script-to-Video, Retention Audit + Auto-Fix, Duplicate, Batch Texts, Subtitles & HTTP MCP v2.5 (36 tools)
      const bkRes = await fetch(`${url}/api/brand-kits`, { headers: authHeaders });
      assert.equal(bkRes.status, 200);
      const bkJson = (await bkRes.json()) as { brandKits: Array<{ id: string; name: string }> };
      assert.ok(bkJson.brandKits.length >= 4);

      const qcRes = await fetch(`${url}/api/quick-create/template`, {
        method: 'POST',
        headers: { ...authHeaders, 'Content-Type': 'application/json' },
        body: JSON.stringify({
          projectName: 'V7 Quick Create E2E',
          templateId: 'tpl_v7_tiktok_shop_live',
          textOverrides: { 0: 'FLASH SALE V7' },
          brandKitId: bkJson.brandKits[0]!.id,
        }),
      });
      assert.equal(qcRes.status, 200);
      const qcJson = (await qcRes.json()) as { project: { id: string; name: string; brandKitId?: string; clips: Record<string, { kind: string; text?: { text: string } }> } };
      assert.equal(qcJson.project.brandKitId, bkJson.brandKits[0]!.id);
      assert.ok(Object.values(qcJson.project.clips).some((c) => c.kind === 'text' && c.text?.text === 'FLASH SALE V7'));

      const dupRes = await fetch(`${url}/api/projects/${encodeURIComponent(qcJson.project.id)}/duplicate`, {
        method: 'POST',
        headers: { ...authHeaders, 'Content-Type': 'application/json' },
        body: JSON.stringify({ name: 'V7 Duplicated' }),
      });
      assert.equal(dupRes.status, 200);
      const dupJson = (await dupRes.json()) as { project: { id: string; name: string } };
      assert.equal(dupJson.project.name, 'V7 Duplicated');

      const s2vRes = await fetch(`${url}/api/ai/script-to-video`, {
        method: 'POST',
        headers: { ...authHeaders, 'Content-Type': 'application/json' },
        body: JSON.stringify({
          projectName: 'V7 Script E2E',
          scriptText: '[Hook] Chào mừng đến T-CapCut v7!\n[Body] Dựng video tự động cực nhanh không giới hạn.\n[CTA] Bắt đầu sáng tạo ngay hôm nay!',
          aspectRatio: '9:16',
          generateVoiceover: false,
        }),
      });
      assert.equal(s2vRes.status, 200);
      const s2vJson = (await s2vRes.json()) as { project: { id: string }; scenes: unknown[] };
      assert.equal(s2vJson.scenes.length, 3);

      const auditRes = await fetch(`${url}/api/ai/retention-audit`, {
        method: 'POST',
        headers: { ...authHeaders, 'Content-Type': 'application/json' },
        body: JSON.stringify({ projectId: project.id, autoFix: true }),
      });
      assert.equal(auditRes.status, 200);
      const auditJson = (await auditRes.json()) as { report: { score: number }; scoreBefore?: number };
      assert.ok(auditJson.report.score >= (auditJson.scoreBefore ?? 0));

      const subVttRes = await fetch(`${url}/api/projects/${encodeURIComponent(s2vJson.project.id)}/subtitles?format=vtt`, { headers: authHeaders });
      assert.equal(subVttRes.status, 200);
      const subVtt = (await subVttRes.json()) as { format: string; content: string };
      assert.equal(subVtt.format, 'vtt');
      assert.ok(subVtt.content.startsWith('WEBVTT'));

      // Regression: Script-to-Video with real macOS TTS voiceover + separate tracks + timeline-global Karaoke + no false loud_music audit
      const s2vVoRes = await fetch(`${url}/api/ai/script-to-video`, {
        method: 'POST',
        headers: { ...authHeaders, 'Content-Type': 'application/json' },
        body: JSON.stringify({
          projectName: 'V7 Script TTS Voiceover',
          scriptText: '[Hook]\nChào mừng đến T-CapCut.\n[Body]\nGiọng đọc và phụ đề khớp từng từ.',
          aspectRatio: '9:16',
          generateVoiceover: true,
        }),
      });
      assert.equal(s2vVoRes.status, 200);
      const s2vVoJson = (await s2vVoRes.json()) as {
        project: {
          id: string;
          clips: Record<string, { id: string; kind: string; trackId: string; timelineStartUs: number; text?: { text: string; words?: Array<{ text: string; startUs: number; endUs: number }> } }>;
        };
        voiceoverCount: number;
      };
      assert.equal(s2vVoJson.voiceoverCount, 2);
      const voAudioClips = Object.values(s2vVoJson.project.clips).filter((c) => c.kind === 'audio');
      assert.ok(new Set(voAudioClips.map((c) => c.trackId)).size >= 2, 'Voiceover and BGM must sit on distinct audio tracks');
      const voTxtClips = Object.values(s2vVoJson.project.clips)
        .filter((c) => c.kind === 'text')
        .sort((a, b) => a.timelineStartUs - b.timelineStartUs);
      assert.ok(voTxtClips.length >= 2);
      assert.ok(
        (voTxtClips[1]!.text?.words?.[0]?.startUs ?? 0) >= voTxtClips[1]!.timelineStartUs,
        'Scene 2 karaoke words must use timeline-global timestamps'
      );

      const voAuditRes = await fetch(`${url}/api/ai/retention-audit`, {
        method: 'POST',
        headers: { ...authHeaders, 'Content-Type': 'application/json' },
        body: JSON.stringify({ projectId: s2vVoJson.project.id, autoFix: false }),
      });
      assert.equal(voAuditRes.status, 200);
      const voAuditJson = (await voAuditRes.json()) as { report: { issues: Array<{ id: string }> } };
      assert.ok(
        !voAuditJson.report.issues.some((i) => i.id === 'issue_loud_music'),
        'TTS voiceover must NOT be flagged as loud music'
      );

      // Regression: batch-texts resyncs Karaoke words on edited text clips
      const targetTxtId = voTxtClips[0]!.id;
      const batchTxtRes = await fetch(`${url}/api/projects/${encodeURIComponent(s2vVoJson.project.id)}/batch-texts`, {
        method: 'POST',
        headers: { ...authHeaders, 'Content-Type': 'application/json' },
        body: JSON.stringify({ edits: [{ clipId: targetTxtId, text: 'TIÊU ĐỀ MỚI V7' }] }),
      });
      assert.equal(batchTxtRes.status, 200);
      const batchTxtJson = (await batchTxtRes.json()) as {
        project: { clips: Record<string, { text?: { text: string; words?: Array<{ text: string }> } }> };
      };
      assert.equal(batchTxtJson.project.clips[targetTxtId]?.text?.text, 'TIÊU ĐỀ MỚI V7');
      assert.equal(batchTxtJson.project.clips[targetTxtId]?.text?.words?.map((w) => w.text).join(' '), 'TIÊU ĐỀ MỚI V7');

      // Regression: duplicate unknown project -> 404; explicit musicId:null & lutId:null respected
      const dup404 = await fetch(`${url}/api/projects/nonexistent_proj_id/duplicate`, {
        method: 'POST',
        headers: { ...authHeaders, 'Content-Type': 'application/json' },
        body: JSON.stringify({}),
      });
      assert.equal(dup404.status, 404);

      const s2vNullRes = await fetch(`${url}/api/ai/script-to-video`, {
        method: 'POST',
        headers: { ...authHeaders, 'Content-Type': 'application/json' },
        body: JSON.stringify({ scriptText: 'Một câu đơn.', musicId: null, lutId: null }),
      });
      assert.equal(s2vNullRes.status, 200);
      const s2vNullJson = (await s2vNullRes.json()) as { project: { clips: Record<string, { kind: string; colorGrade?: { lutId?: string | null } }> } };
      assert.equal(Object.values(s2vNullJson.project.clips).some((c) => c.kind === 'audio'), false);
      assert.equal(Object.values(s2vNullJson.project.clips).some((c) => Boolean(c.colorGrade?.lutId)), false);

      // Regression: Animated GIF AND WebP export (incl. macOS img2webp fallback when FFmpeg lacks libwebp)
      const gifRes = await fetch(`${url}/api/export/gif-webp`, {
        method: 'POST',
        headers: { ...authHeaders, 'Content-Type': 'application/json' },
        body: JSON.stringify({ projectId: s2vJson.project.id, format: 'gif', width: 240, fps: 8, maxDurationSec: 2 }),
      });
      assert.equal(gifRes.status, 200);
      const gifJson = (await gifRes.json()) as { result: { fileSizeBytes: number; outputPath: string } };
      assert.ok(gifJson.result.fileSizeBytes > 500 && fs.existsSync(gifJson.result.outputPath));

      const webpRes = await fetch(`${url}/api/export/gif-webp`, {
        method: 'POST',
        headers: { ...authHeaders, 'Content-Type': 'application/json' },
        body: JSON.stringify({ projectId: s2vJson.project.id, format: 'webp', width: 240, fps: 8, maxDurationSec: 2 }),
      });
      assert.equal(webpRes.status, 200);
      const webpJson = (await webpRes.json()) as { result: { fileSizeBytes: number; outputPath: string } };
      assert.ok(webpJson.result.fileSizeBytes > 500 && fs.existsSync(webpJson.result.outputPath));

      // HTTP Streamable MCP endpoint (DNS rebinding guard + 36 tools)
      const badOriginRes = await fetch(`${url}/mcp`, {
        method: 'POST',
        headers: { Origin: 'https://evil.example.com', 'Content-Type': 'application/json' },
        body: JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'tools/list' }),
      });
      assert.equal(badOriginRes.status, 403);

      const mcpListRes = await fetch(`${url}/mcp`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'tools/list' }),
      });
      assert.equal(mcpListRes.status, 200);
      const mcpListJson = (await mcpListRes.json()) as { result: { tools: Array<{ name: string }> } };
      assert.equal(mcpListJson.result.tools.length, 93);

      // Verify v8.0.0 CapCut Vault endpoints (cloned CapCut 3D LUT, Font, Sticker + Local Vault Sync + MCP fonts/templates search)
      const fontsListRes = await fetch(`${url}/api/presets/fonts`, { headers: authHeaders });
      assert.equal(fontsListRes.status, 200);
      const fontsListJson = (await fontsListRes.json()) as { items: Array<{ id: string; filename: string; family: string }> };
      assert.ok(fontsListJson.items.length >= 40);
      const fontBinRes = await fetch(`${url}/api/presets/font/${encodeURIComponent(fontsListJson.items[0]!.filename)}`, { headers: authHeaders });
      assert.equal(fontBinRes.status, 200);
      assert.ok((await fontBinRes.arrayBuffer()).byteLength > 2048);

      const mcpFontsRes = await fetch(`${url}/mcp`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          jsonrpc: '2.0',
          id: 88,
          method: 'tools/call',
          params: { name: 'tcapcut_search_presets', arguments: { catalog: 'luts', query: 'CapCut', limit: 5 } },
        }),
      });
      assert.equal(mcpFontsRes.status, 200);
      const mcpFontsJson = (await mcpFontsRes.json()) as { result: { structuredContent: { total_count: number; items: Array<{ id: string }> } } };
      assert.ok(mcpFontsJson.result.structuredContent.total_count >= 400);
      const ccLutId = mcpFontsJson.result.structuredContent.items[0]!.id;
      const ccLutRes = await fetch(`${url}/api/presets/luts/${encodeURIComponent(ccLutId)}`, { headers: authHeaders });
      assert.equal(ccLutRes.status, 200);
      const ccLutJson = (await ccLutRes.json()) as { size: number; data: number[] };
      assert.equal(ccLutJson.size, 17);
      assert.equal(ccLutJson.data.length, 17 * 17 * 17 * 3);

      const vaultSyncRes = await fetch(`${url}/api/capcut/sync-local-vault`, {
        method: 'POST',
        headers: { ...authHeaders, 'Content-Type': 'application/json' },
        body: JSON.stringify({ dir: path.join(tmpDir, 'nonexistent_vault_dir') }),
      });
      assert.equal(vaultSyncRes.status, 200);
      const vaultSyncJson = (await vaultSyncRes.json()) as { syncedLuts: unknown[]; scannedDirs: string[] };
      assert.ok(Array.isArray(vaultSyncJson.syncedLuts));

      // Verify MCP mutations emit live 'project-updated' SSE event (matching api.ts subscribeStudioEvents)
      const studioSseController = new AbortController();
      const studioSseRes = await fetch(`${url}/api/events`, {
        headers: authHeaders,
        signal: studioSseController.signal,
      });
      assert.equal(studioSseRes.status, 200);
      const studioSseReader = studioSseRes.body!.getReader();
      const dec = new TextDecoder();
      let studioSseBuf = '';
      const readUntil = async (needle: string, timeoutMs = 4000) => {
        const deadline = Date.now() + timeoutMs;
        while (!studioSseBuf.includes(needle) && Date.now() < deadline) {
          const remaining = Math.max(10, deadline - Date.now());
          const chunk = await Promise.race([
            studioSseReader.read(),
            new Promise<{ value: undefined; done: true }>((resolve) =>
              setTimeout(() => resolve({ value: undefined, done: true }), remaining)
            ),
          ]);
          if (chunk.done) break;
          studioSseBuf += dec.decode(chunk.value, { stream: true });
        }
        return studioSseBuf.includes(needle);
      };
      try {
        assert.equal(await readUntil('event: connected'), true);
        const mcpMarkerRes = await fetch(`${url}/mcp`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            jsonrpc: '2.0',
            id: 99,
            method: 'tools/call',
            params: { name: 'tcapcut_add_marker', arguments: { projectId: project.id, timeSec: 1.5, label: 'SSE Sync Check' } },
          }),
        });
        assert.equal(mcpMarkerRes.status, 200);
        assert.equal(
          await readUntil('event: project-updated'),
          true,
          'MCP tool mutation must broadcast event: project-updated'
        );
      } finally {
        studioSseController.abort();
        await studioSseReader.cancel().catch(() => {});
      }
    } finally {
      await server.stop();
      fs.rmSync(tmpDir, { recursive: true, force: true });
    }
  });

  it('supports Anthropic Claude LLM provider in T-ChatCut with markdown JSON parsing and graceful fallbacks', async () => {
    const specDefault = buildLlmRequestSpec(
      { provider: 'claude', apiKey: 'sk-ant-test-key' },
      'sys prompt',
      'user prompt'
    );
    assert.ok(specDefault);
    assert.equal(specDefault.url, 'https://api.anthropic.com/v1/messages');
    assert.equal(specDefault.headers['x-api-key'], 'sk-ant-test-key');
    assert.equal(specDefault.headers['anthropic-version'], '2023-06-01');
    assert.equal(specDefault.body.model, 'claude-3-5-sonnet-latest');
    assert.equal(specDefault.body.system, 'sys prompt');

    const specCustom = buildLlmRequestSpec(
      { provider: 'claude', apiKey: 'sk-ant-test', endpoint: 'https://proxy.local/v1/', model: 'claude-3-7-sonnet-latest' },
      'sys',
      'usr'
    );
    assert.equal(specCustom?.url, 'https://proxy.local/v1/messages');
    assert.equal(specCustom?.body.model, 'claude-3-7-sonnet-latest');

    // Missing API key returns null cleanly so planner falls back deterministically
    assert.equal(buildLlmRequestSpec({ provider: 'claude', apiKey: '' }, 'sys', 'usr'), null);

    // Response text + fenced JSON extraction
    const multiBlock = extractLlmResponseText('claude', {
      content: [
        { type: 'thinking', text: 'ignored' },
        { type: 'text', text: 'Here is the plan:\n```json\n{"summary":"Claude OK","ops":[{"op":"set_aspect","description":"9:16","payload":{"aspectRatio":"9:16"}}]}\n```' },
      ],
    });
    const parsedJson = JSON.parse(extractJsonObject(multiBlock)) as { summary: string; ops: Array<{ op: string }> };
    assert.equal(parsedJson.summary, 'Claude OK');
    assert.equal(parsedJson.ops[0]?.op, 'set_aspect');

    // Full buildChatCutPlan with mocked Claude HTTP response
    const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'tcapcut-claude-'));
    try {
      const db = new ProjectDatabase(path.join(tmpDir, 'test.sqlite'));
      const proj = db.createProject('proj_claude', 'Claude Test');
      let capturedUrl = '';
      let capturedApiKey = '';
      const mockFetch = (async (input: string | URL | Request, init?: RequestInit) => {
        capturedUrl = String(input);
        capturedApiKey = (init?.headers as Record<string, string>)?.['x-api-key'] ?? '';
        return new Response(
          JSON.stringify({
            content: [
              {
                type: 'text',
                text: '```json\n{"summary":"Claude Director Plan","ops":[{"op":"set_aspect","description":"Đổi 9:16","payload":{"aspectRatio":"9:16"}},{"op":"invalid_op","description":"skip me"}]}\n```',
              },
            ],
          }),
          { status: 200, headers: { 'Content-Type': 'application/json' } }
        );
      }) as typeof fetch;

      const plan = await buildChatCutPlan(proj, 'làm video tiktok', tmpDir, tmpDir, {
        llmConfig: { provider: 'claude', apiKey: 'sk-ant-mock', model: 'claude-3-5-sonnet-latest' },
        fetchImpl: mockFetch,
      });
      assert.equal(capturedUrl, 'https://api.anthropic.com/v1/messages');
      assert.equal(capturedApiKey, 'sk-ant-mock');
      assert.equal(plan.summary, 'Claude Director Plan');
      assert.equal(plan.ops.length, 1);
      assert.equal(plan.ops[0]?.op, 'set_aspect');

      // HTTP 500 error falls back smoothly to offline deterministic planner without throwing
      const errorFetch = (async () => new Response('upstream error', { status: 500 })) as typeof fetch;
      const fallbackPlan = await buildChatCutPlan(proj, 'chuyển khung hình 9:16 cho tiktok', tmpDir, tmpDir, {
        llmConfig: { provider: 'claude', apiKey: 'sk-ant-mock' },
        fetchImpl: errorFetch,
      });
      assert.ok(fallbackPlan.ops.some((o) => o.op === 'set_aspect'));
      assert.ok(fallbackPlan.summary.includes('CLAUDE') && fallbackPlan.summary.includes('HTTP 500'));
      db.close();
    } finally {
      fs.rmSync(tmpDir, { recursive: true, force: true });
    }
  });

  it('enforces strict TypeScript with zero @ts-nocheck directives across engine core, mcp, and routes modules', () => {
    const srcDir = path.resolve(path.dirname(new URL(import.meta.url).pathname), '../../src');
    const filesToCheck = ['mcp-core.ts', 'server.ts'];
    for (const sub of ['mcp', 'routes']) {
      const subDir = path.join(srcDir, sub);
      for (const f of fs.readdirSync(subDir)) {
        if (f.endsWith('.ts')) filesToCheck.push(path.join(sub, f));
      }
    }
    assert.ok(filesToCheck.length >= 10, `Expected decomposed mcp/ and routes/ modules, found ${filesToCheck.length}`);
    for (const file of filesToCheck) {
      const content = fs.readFileSync(path.join(srcDir, file), 'utf8');
      assert.equal(content.includes('@ts-nocheck'), false, `${file} must not contain @ts-nocheck`);
    }
  });

  it('supports Phase 1 v8.1: lazy JSON catalogs, Neural TTS, royalty-free audio + folder import, and Whisper large-v3-turbo CoreML priority', async () => {
    const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'tcapcut-v81-'));
    const projectRoot = path.resolve(process.cwd(), '..', '..');
    const server = new TCapCutEngineServer({ projectRoot, dataDir: tmpDir });
    const { url } = await server.start(0);
    const authHeaders = { 'X-TCapCut-Token': server.sessionToken };

    try {
      // 1. Lazy JSON catalog endpoints
      for (const catName of ['luts', 'texts', 'stickers', 'templates']) {
        const res = await fetch(`${url}/api/presets/catalog/${catName}`, { headers: authHeaders });
        assert.equal(res.status, 200, `Catalog ${catName} must return 200`);
        const json = (await res.json()) as unknown[] | { styles?: unknown[]; templates?: unknown[] };
        if (catName === 'texts') {
          const obj = json as { wordArts?: unknown[]; karaokes?: unknown[]; textTemplates?: unknown[] };
          assert.ok(Array.isArray(obj.wordArts) && obj.wordArts.length >= 100, 'Catalog texts.wordArts must contain items');
          assert.ok(Array.isArray(obj.karaokes) && obj.karaokes.length >= 50, 'Catalog texts.karaokes must contain items');
        } else {
          assert.ok(Array.isArray(json) && json.length >= 20, `Catalog ${catName} must contain items`);
        }
      }
      const badCat = await fetch(`${url}/api/presets/catalog/nonexistent`, { headers: authHeaders });
      assert.equal(badCat.status, 404);

      // 2. Neural TTS: Sec-MS-GEC v2 token, voices catalog, macOS fallback, and mocked OpenAI TTS
      const gec = generateEdgeSecMsGec(1700000000000);
      assert.match(gec, /^[A-F0-9]{16}-[A-F0-9]{64}$/);

      const voicesRes = await fetch(`${url}/api/ai/tts/voices`, { headers: authHeaders });
      assert.equal(voicesRes.status, 200);
      const voicesJson = (await voicesRes.json()) as { voices: Array<{ id: string }>; capabilities: { edgeTtsBuiltIn: boolean } };
      assert.equal(voicesJson.capabilities.edgeTtsBuiltIn, true);
      assert.ok(voicesJson.voices.some((v) => v.id === 'vi-VN-HoaiMyNeural'));
      assert.ok(voicesJson.voices.some((v) => v.id === 'vi-VN-NamMinhNeural'));

      const sayRes = await generateNeuralTtsVoiceover('Xin chào T-CapCut chín chấm không', path.join(tmpDir, 'media'), {
        provider: 'macos-say',
        language: 'vi',
      });
      assert.ok(fs.existsSync(sayRes.audioPath));
      assert.ok(sayRes.segment.words.length >= 4);

      // Explicit BYOK provider without API key surfaces clear actionable error (never swallows silently)
      await assert.rejects(
        () =>
          generateNeuralTtsVoiceover('Kiểm thử lỗi thiếu key', path.join(tmpDir, 'media'), {
            provider: 'openai',
            apiKey: '',
            language: 'vi',
          }),
        /API Key/i
      );

      // Mocked OpenAI TTS fetch writes returned audio cleanly
      const fakeMp3Bytes = fs.readFileSync(sayRes.audioPath);
      const openaiTts = await generateNeuralTtsVoiceover('OpenAI neural voice check', path.join(tmpDir, 'media'), {
        provider: 'openai',
        apiKey: 'sk-test-mock',
        voice: 'alloy',
        language: 'en',
        fetchImpl: (async () => new Response(fakeMp3Bytes, { status: 200, headers: { 'Content-Type': 'audio/mpeg' } })) as typeof fetch,
      });
      assert.equal(openaiTts.providerUsed, 'openai');
      assert.ok(fs.existsSync(openaiTts.audioPath));

      // 3. Royalty-Free Audio search (mocked Openverse & Pixabay) + Local Audio Folder import
      const ovSearch = await searchRoyaltyFreeAudio({
        query: 'chill beat',
        kind: 'music',
        provider: 'openverse',
        fetchImpl: (async () =>
          new Response(
            JSON.stringify({
              results: [
                {
                  id: 'ov_1',
                  title: 'Lofi Sunset',
                  creator: 'Studio Artist',
                  license: 'cc0',
                  duration: 32000,
                  url: 'https://cdn.example.com/lofi.mp3',
                  tags: [{ name: 'lofi' }],
                },
              ],
            }),
            { status: 200, headers: { 'Content-Type': 'application/json' } }
          )) as typeof fetch,
      });
      assert.equal(ovSearch.provider, 'openverse');
      assert.equal(ovSearch.items.length, 1);
      assert.equal(ovSearch.items[0]!.title, 'Lofi Sunset');
      assert.equal(ovSearch.items[0]!.durationSec, 32);

      const audioDir = path.join(tmpDir, 'local-music');
      fs.mkdirSync(audioDir, { recursive: true });
      fs.copyFileSync(sayRes.audioPath, path.join(audioDir, 'track_01.m4a'));
      fs.writeFileSync(path.join(audioDir, 'notes.txt'), 'skip me');
      const importedFolder = await importLocalAudioFolder({
        folderPath: audioDir,
        cacheDir: path.join(tmpDir, 'cache'),
        tempDir: path.join(tmpDir, 'tmp'),
        detectBeatsGrid: false,
      });
      assert.equal(importedFolder.imported.length, 1);
      assert.equal(importedFolder.imported[0]!.kind, 'audio');

      // 4. Whisper large-v3-turbo priority & mocked CoreML setup
      const modelsDir = path.join(tmpDir, 'models');
      fs.mkdirSync(modelsDir, { recursive: true });
      fs.writeFileSync(path.join(modelsDir, 'ggml-tiny.bin'), Buffer.alloc(1024, 1));
      assert.ok(findWhisperModel(modelsDir)?.endsWith('ggml-tiny.bin'));

      const setupRes = await downloadWhisperModel(modelsDir, 'large-v3-turbo-q5_0', {
        includeCoreMl: false,
        fetchImpl: (async () => new Response(Buffer.alloc(4096, 7), { status: 200 })) as typeof fetch,
      });
      assert.ok(setupRes.modelPath.endsWith('ggml-large-v3-turbo-q5_0.bin'));
      assert.equal(setupRes.bytes, 4096);
      assert.ok(
        findWhisperModel(modelsDir)?.endsWith('ggml-large-v3-turbo-q5_0.bin'),
        'findWhisperModel must prioritize large-v3-turbo-q5_0 over tiny'
      );
    } finally {
      await server.stop();
      fs.rmSync(tmpDir, { recursive: true, force: true });
    }
  });

  it('supports Phase 2 v9.0: Viral Clipper + Active Speaker Vision, Batch Factory CSV/JSON, Generative B-Roll Bridge, and Headless WYSIWYG MCP Render', async () => {
    const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'tcapcut-v90-'));
    const projectRoot = path.resolve(process.cwd(), '..', '..');
    const server = new TCapCutEngineServer({ projectRoot, dataDir: tmpDir });
    const { url } = await server.start(0);
    const authHeaders = { 'X-TCapCut-Token': server.sessionToken };

    try {
      const samplePath = await createDemoMediaSample(path.join(tmpDir, 'media'));
      const asset = await probeMedia(samplePath, 'asset_v9_src');
      asset.transcript = [
        {
          id: 'seg_1',
          startUs: 0,
          endUs: 2_800_000,
          text: '3 bí quyết dựng video viral cực nhanh mà 90% creator bỏ qua!',
          words: [
            { text: '3', startUs: 0, endUs: 300_000 },
            { text: 'bí', startUs: 300_000, endUs: 600_000 },
            { text: 'quyết', startUs: 600_000, endUs: 1_100_000 },
            { text: 'viral!', startUs: 1_100_000, endUs: 2_800_000 },
          ],
        },
        {
          id: 'seg_2',
          startUs: 2_900_000,
          endUs: 5_800_000,
          text: 'Bước một là tối ưu hook 3 giây đầu và bật phụ đề karaoke động.',
          words: [
            { text: 'Bước', startUs: 2_900_000, endUs: 3_500_000 },
            { text: 'một', startUs: 3_500_000, endUs: 4_100_000 },
            { text: 'hook', startUs: 4_100_000, endUs: 4_900_000 },
            { text: 'karaoke.', startUs: 4_900_000, endUs: 5_800_000 },
          ],
        },
      ];

      // 1. Native Apple Vision active-speaker-track binary check
      const caps = getAiCapabilities(projectRoot, path.join(tmpDir, 'models'));
      if (caps.visionBinaryPath) {
        const track = await runAppleVisionActiveSpeakerTrack(asset, path.join(tmpDir, 'cache'), caps.visionBinaryPath, {
          startSec: 0,
          endSec: 2,
          intervalSec: 0.5,
        });
        assert.ok(Array.isArray(track.points), 'active-speaker-track must return FaceTrackResult with points array');
      }

      // 2. Viral Clipper analyze (with mocked LLM scorer) + generate 9:16 Short
      const analyzed = await analyzeLongVideoForViralClips({
        asset,
        tempDir: path.join(tmpDir, 'tmp'),
        modelsDir: path.join(tmpDir, 'models'),
        visionBinPath: null,
        language: 'vi',
        targetCount: 2,
        minDurationSec: 2,
        maxDurationSec: 6,
        llmConfig: { provider: 'openai', apiKey: 'sk-mock-viral', model: 'gpt-4o-mini' },
        fetchImpl: (async (_input: string | URL | Request, init?: RequestInit) => {
          const bodyStr = String(init?.body ?? '');
          const idMatch = bodyStr.match(/vclip_\d+_\d+/);
          const candidateId = idMatch ? idMatch[0] : 'vclip_0_0';
          return new Response(
            JSON.stringify({
              choices: [
                {
                  message: {
                    content: JSON.stringify({
                      clips: [
                        {
                          id: candidateId,
                          viralityScore: 93,
                          title: 'Hook 3 Giây Viral',
                          hookOverlay: '3 BÍ QUYẾT VIRAL!',
                          reason: 'Mở đầu có con số cụ thể và lời hứa rõ ràng',
                          brollKeywords: ['editing', 'studio'],
                        },
                      ],
                    }),
                  },
                },
              ],
            }),
            { status: 200, headers: { 'Content-Type': 'application/json' } }
          );
        }) as typeof fetch,
      });
      assert.equal(analyzed.scorerUsed, 'llm:openai');
      assert.ok(analyzed.candidates.length >= 1);
      assert.ok(analyzed.candidates[0]!.viralityScore >= 85);

      const generatedShorts = await generateViralShortsBatch({
        asset,
        tempDir: path.join(tmpDir, 'tmp'),
        modelsDir: path.join(tmpDir, 'models'),
        visionBinPath: caps.visionBinaryPath,
        language: 'vi',
        candidates: analyzed.candidates,
        selectedCandidateIds: [analyzed.candidates[0]!.id],
        db: server.db,
        dataDir: tmpDir,
        cacheDir: path.join(tmpDir, 'cache'),
        exportsDir: path.join(tmpDir, 'exports'),
        lutsDir: server.lutsDir,
        presetsAssetsDir: server.presetsAssetsDir,
        addBroll: true,
        activeSpeakerTracking: true,
        autoExport: false,
      });
      assert.equal(generatedShorts.shorts.length, 1);
      const shortProj = server.db.getProject(generatedShorts.shorts[0]!.projectId);
      assert.ok(shortProj);
      assert.equal(shortProj.settings.aspectRatio, '9:16');
      assert.ok(Object.values(shortProj.clips).some((c) => c.kind === 'text' && c.text?.karaokeEnabled));

      // 3. Batch Factory RFC-4180 CSV edge cases + defaults preservation + Template TTS/Karaoke + HTTP route
      const parsedCsv = parseBatchCsvToItems(
        '\uFEFFprojectName,scriptText,aspectRatio,ttsProvider,voiceName,captionPresetId\n' +
          '"SP 1, ""Cao Cấp""","Hook hay, có dấu phẩy bên trong!","9:16","edge-tts","vi-VN-HoaiMyNeural","krk_hormozi"\n' +
          '"SP 2 Tiếng Việt","Nội dung thứ hai siêu gọn.","16:9","macos-say","Linh","krk_capcut_yellow"\n'
      );
      assert.equal(parsedCsv.length, 2);
      assert.equal(parsedCsv[0]!.projectName, 'SP 1, "Cao Cấp"');
      assert.equal(parsedCsv[0]!.scriptText, 'Hook hay, có dấu phẩy bên trong!');
      assert.equal(parsedCsv[1]!.aspectRatio, '16:9');
      // Omitted CSV columns must NOT exist as explicit undefined keys that clobber batch defaults
      assert.equal('generateVoiceover' in parsedCsv[0]!, false);
      assert.equal('brandKitId' in parsedCsv[0]!, false);
      assert.equal('language' in parsedCsv[0]!, false);

      // Regression: CSV with only projectName,scriptText + defaults.generateVoiceover=true (macos-say) must synthesize voiceover!
      const bfCsvRes = await fetch(`${url}/api/ai/batch-factory`, {
        method: 'POST',
        headers: { ...authHeaders, 'Content-Type': 'application/json' },
        body: JSON.stringify({
          csvText: 'projectName,scriptText\n"CSV Default Voice","Xin chào kiểm thử mặc định"\n',
          defaults: {
            generateVoiceover: true,
            ttsProvider: 'macos-say',
            voiceName: 'Linh',
            autoAuditFix: true,
            autoExport: false,
          },
        }),
      });
      assert.equal(bfCsvRes.status, 200);
      const bfCsvJson = (await bfCsvRes.json()) as {
        succeeded: number;
        items: Array<{ ok: boolean; voiceoverCount: number; retentionScoreAfter?: number }>;
      };
      assert.equal(bfCsvJson.succeeded, 1);
      assert.equal(bfCsvJson.items[0]!.ok, true);
      assert.ok(bfCsvJson.items[0]!.voiceoverCount >= 1, 'CSV defaults.generateVoiceover=true must not be wiped by omitted CSV columns');

      const bfRes = await fetch(`${url}/api/ai/batch-factory`, {
        method: 'POST',
        headers: { ...authHeaders, 'Content-Type': 'application/json' },
        body: JSON.stringify({
          items: [
            { projectName: 'HTTP Batch 1', scriptText: '[Hook] Mở đầu. [CTA] Mua ngay!', generateVoiceover: false },
          ],
          defaults: { autoAuditFix: true, autoExport: false },
        }),
      });
      assert.equal(bfRes.status, 200);
      const bfJson = (await bfRes.json()) as { succeeded: number; items: Array<{ ok: boolean; retentionScoreAfter?: number }> };
      assert.equal(bfJson.succeeded, 1);
      assert.equal(bfJson.items[0]!.ok, true);

      // 4. Generative B-Roll Bridge (beat snap, provider probe, mocked Flux/OpenAI image, and real local-procedural HTTP drop-in)
      const pBeat = server.db.createProject('p_broll', 'B-Roll Beat Test');
      pBeat.markers.push({ id: 'm1', timeUs: 1_500_000, label: 'Drop Beat', color: '#facc15', kind: 'beat' });
      assert.equal(findNearestBeatUs(pBeat, 1_620_000), 1_500_000);
      assert.equal(findNearestBeatUs(pBeat, 3_500_000), 3_500_000);

      const providers = await probeAiMediaProviders('http://127.0.0.1:1', (async () => { throw new Error('offline'); }) as typeof fetch);
      assert.ok(providers.some((p) => p.id === 'comfyui' && p.available === false));
      assert.ok(providers.some((p) => p.id === 'local-procedural' && p.available === true));

      // Tiny 1x1 PNG base64 for mocked Flux/OpenAI image response (verify gpt-image-1 omits forbidden response_format)
      const png1x1Base64 = 'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+X2dIAAAAASUVORK5CYII=';
      let capturedOpenAiImageBody: Record<string, unknown> | null = null;
      const mockedFlux = await generateAiBrollMedia({
        request: {
          provider: 'flux',
          mediaType: 'image',
          prompt: 'Minimalist studio desk',
          apiKey: 'sk-mock-flux',
          fetchImpl: (async (_u: string | URL | Request, init?: RequestInit) => {
            capturedOpenAiImageBody = JSON.parse(String(init?.body ?? '{}')) as Record<string, unknown>;
            return new Response(JSON.stringify({ data: [{ b64_json: png1x1Base64 }] }), {
              status: 200,
              headers: { 'Content-Type': 'application/json' },
            });
          }) as typeof fetch,
        },
        mediaDir: path.join(tmpDir, 'media'),
        cacheDir: path.join(tmpDir, 'cache'),
      });
      assert.equal(mockedFlux.providerUsed, 'flux');
      assert.ok(fs.existsSync(mockedFlux.asset.sourcePath));
      assert.equal('response_format' in (capturedOpenAiImageBody ?? {}), false, 'gpt-image-1 must not send response_format');

      // Verify Kling accessKey:secretKey signs a valid 3-part HS256 JWT
      let capturedKlingAuth = '';
      const sampleVideoBytes = fs.readFileSync(samplePath);
      const mockedKling = await generateAiBrollMedia({
        request: {
          provider: 'kling',
          mediaType: 'video',
          prompt: 'Neon rain street',
          apiKey: 'myAccessKey:mySecretKey',
          fetchImpl: (async (u: string | URL | Request, init?: RequestInit) => {
            const urlStr = String(u);
            const hdrs = (init?.headers ?? {}) as Record<string, string>;
            if (hdrs.Authorization) capturedKlingAuth = hdrs.Authorization;
            if (urlStr.endsWith('/videos/text2video')) {
              return new Response(JSON.stringify({ data: { task_id: 'ktask_1' } }), { status: 200 });
            }
            if (urlStr.includes('/videos/text2video/ktask_1')) {
              return new Response(
                JSON.stringify({ data: { task_status: 'succeed', task_result: { videos: [{ url: 'https://cdn.example/kling.mp4' }] } } }),
                { status: 200 }
              );
            }
            return new Response(sampleVideoBytes, { status: 200 });
          }) as typeof fetch,
        },
        mediaDir: path.join(tmpDir, 'media'),
        cacheDir: path.join(tmpDir, 'cache'),
      });
      assert.match(capturedKlingAuth, /^Bearer [A-Za-z0-9_-]+\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+$/);
      assert.equal(mockedKling.asset.kind, 'video');

      server.db.applyProjectSnapshot(pBeat.id, 'Save beat marker', pBeat);
      const brollHttp = await fetch(`${url}/api/ai/media-bridge/generate`, {
        method: 'POST',
        headers: { ...authHeaders, 'Content-Type': 'application/json' },
        body: JSON.stringify({
          projectId: pBeat.id,
          provider: 'local-procedural',
          mediaType: 'video',
          prompt: 'Futuristic cyan wave background',
          durationSec: 2,
          startSec: 1.58,
          snapToBeat: true,
          insertToTimeline: true,
        }),
      });
      assert.equal(brollHttp.status, 200);
      const brollJson = (await brollHttp.json()) as { insertedClipId?: string; snappedTimeUs?: number; asset: MediaAsset };
      assert.ok(brollJson.insertedClipId);
      assert.equal(brollJson.snappedTimeUs, 1_500_000);
      assert.equal(brollJson.asset.kind, 'video');

      // 5. Real End-to-End Headless WYSIWYG MCP Render (if headless Chrome + built studio dist exist)
      const chromeBin = findHeadlessBrowserBinary();
      const studioIndexHtml = path.join(projectRoot, 'apps', 'studio', 'dist', 'index.html');
      if (chromeBin && fs.existsSync(studioIndexHtml)) {
        const wProj = server.db.createProject('p_wysiwyg_mcp', 'Headless WYSIWYG Parity');
        wProj.settings.width = 320;
        wProj.settings.height = 180;
        wProj.settings.fps = 10;
        wProj.assets[asset.id] = asset;
        server.registeredAssets.set(asset.id, asset);

        const mainTrackId = wProj.tracks.find((t) => t.isMain)?.id ?? 'track_main';
        const overlayTrackId = wProj.tracks.find((t) => t.type === 'overlay')?.id ?? 'track_overlay_1';
        const textTrackId = wProj.tracks.find((t) => t.type === 'text')?.id ?? 'track_text_1';

        wProj.clips.c_vid = {
          id: 'c_vid',
          trackId: mainTrackId,
          assetId: asset.id,
          kind: 'video',
          name: 'Source Video',
          timelineStartUs: 0,
          durationUs: 1_000_000,
          sourceStartUs: 0,
          sourceDurationUs: 1_000_000,
          locked: false,
          disabled: false,
          transform: createDefaultTransform(),
          colorGrade: createDefaultColorGrade(),
          chromaKey: createDefaultChromaKey(),
          mask: createDefaultMask(),
          speed: createDefaultSpeed(),
          audio: createDefaultAudioState(),
          keyframes: {},
          effects: [{ id: 'fx_1', shaderId: 'glitch', name: 'Cyber Glitch', intensity: 0.5, speed: 1, enabled: true }],
          aiMattingEnabled: false,
          autoReframeEnabled: false,
        };
        const gifStickerFile = fs
          .readdirSync(path.join(server.presetsAssetsDir, 'stickers'))
          .find((f) => f.toLowerCase().endsWith('.gif'));
        if (gifStickerFile) {
          wProj.clips.c_gif = {
            id: 'c_gif',
            trackId: overlayTrackId,
            assetId: null,
            kind: 'sticker',
            name: 'Animated GIF Sticker',
            timelineStartUs: 0,
            durationUs: 1_000_000,
            sourceStartUs: 0,
            sourceDurationUs: 1_000_000,
            locked: false,
            disabled: false,
            transform: { ...createDefaultTransform(), x: 0.25, y: -0.2, scaleX: 0.5, scaleY: 0.5 },
            colorGrade: createDefaultColorGrade(),
            chromaKey: createDefaultChromaKey(),
            mask: createDefaultMask(),
            speed: createDefaultSpeed(),
            audio: createDefaultAudioState(),
            keyframes: {},
            effects: [],
            sticker: {
              presetId: 'stk_cc_test',
              category: 'badge',
              name: 'Animated GIF',
              imageFilename: gifStickerFile,
              primaryColor: '#ffffff',
              secondaryColor: '#000000',
            },
            aiMattingEnabled: false,
            autoReframeEnabled: false,
          };
        }
        wProj.clips.c_txt = {
          id: 'c_txt',
          trackId: textTrackId,
          assetId: null,
          kind: 'text',
          name: 'Karaoke Title',
          timelineStartUs: 0,
          durationUs: 1_000_000,
          sourceStartUs: 0,
          sourceDurationUs: 1_000_000,
          locked: false,
          disabled: false,
          transform: { ...createDefaultTransform(), y: 0.3 },
          colorGrade: createDefaultColorGrade(),
          chromaKey: createDefaultChromaKey(),
          mask: createDefaultMask(),
          speed: createDefaultSpeed(),
          audio: createDefaultAudioState(),
          keyframes: {},
          effects: [],
          text: { ...createDefaultTextStyle('T-CAPCUT V9 WYSIWYG'), karaokeEnabled: true, karaokePreset: 'hormozi-pop' },
          aiMattingEnabled: false,
          autoReframeEnabled: false,
        };
        server.db.applyProjectSnapshot(wProj.id, 'Build WYSIWYG parity project', wProj);

        const headlessOut = path.join(tmpDir, 'exports', 'mcp_headless_wysiwyg.mp4');
        const mcpRenderRes = await fetch(`${url}/mcp`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            jsonrpc: '2.0',
            id: 909,
            method: 'tools/call',
            params: {
              name: 'tcapcut_render_project',
              arguments: {
                projectId: wProj.id,
                mode: 'auto',
                width: 320,
                height: 180,
                fps: 10,
                outputPath: headlessOut,
              },
            },
          }),
        });
        assert.equal(mcpRenderRes.status, 200);
        const mcpRenderJson = (await mcpRenderRes.json()) as {
          result: {
            isError?: boolean;
            structuredContent?: {
              outputPath: string;
              modeUsed: string;
              parityAssessment?: { required: boolean; reasons: string[] };
              headlessFallbackReason?: string;
            };
            content: Array<{ text: string }>;
          };
        };
        assert.ok(!mcpRenderJson.result.isError, `Headless WYSIWYG render failed: ${mcpRenderJson.result.content[0]?.text}`);
        assert.equal(mcpRenderJson.result.structuredContent?.parityAssessment?.required, true);
        assert.ok(
          mcpRenderJson.result.structuredContent?.modeUsed === 'wysiwyg-headless-webcodecs' ||
            mcpRenderJson.result.structuredContent?.modeUsed === 'wysiwyg-headless',
          `Expected wysiwyg-headless[-webcodecs], got ${mcpRenderJson.result.structuredContent?.modeUsed} (fallback=${mcpRenderJson.result.structuredContent?.headlessFallbackReason})`
        );
        assert.ok(fs.existsSync(headlessOut) && fs.statSync(headlessOut).size > 2000);
        const probed = await probeMedia(headlessOut, 'headless_out');
        assert.equal(probed.kind, 'video');
        assert.equal(probed.width, 320);
        assert.equal(probed.height, 180);

        // Regression: Headless WYSIWYG custom output resolution (project 640x360 -> render 320x180) with explicit RGBA fallback (preferWebCodecs: false)
        wProj.settings.width = 640;
        wProj.settings.height = 360;
        wProj.clips.c_vid.durationUs = 1_500_000;
        wProj.clips.c_vid.sourceDurationUs = 1_500_000;
        server.db.applyProjectSnapshot(wProj.id, 'Resize project to 640x360', wProj);

        const resizedOut = path.join(tmpDir, 'exports', 'mcp_headless_resized.mp4');
        const resizedRes = await server.renderProjectHeadless(wProj, {
          outputPath: resizedOut,
          width: 320,
          height: 180,
          fps: 10,
          preferWebCodecs: false,
        });
        assert.equal(resizedRes.modeUsed, 'wysiwyg-headless');
        const probedResized = await probeMedia(resizedOut, 'headless_resized');
        assert.equal(probedResized.width, 320);
        assert.equal(probedResized.height, 180);
        assert.ok(probedResized.durationUs >= 1_300_000, `Resized headless render duration must be ~1.5s, got ${probedResized.durationUs}`);

        // Real Headless Chrome default WebCodecs H.264 Annex-B negotiation verification (preferWebCodecs defaults to true for H.264)
        const webCodecsOut = path.join(tmpDir, 'exports', 'mcp_headless_webcodecs.mp4');
        const wcRes = await server.renderProjectHeadless(wProj, {
          outputPath: webCodecsOut,
          width: 320,
          height: 180,
          fps: 10,
        });
        assert.equal(wcRes.modeUsed, 'wysiwyg-headless-webcodecs');
        const probedWc = await probeMedia(webCodecsOut, 'headless_wc');
        assert.equal(probedWc.kind, 'video');
        assert.equal(probedWc.width, 320);
        assert.equal(probedWc.height, 180);
        assert.ok(probedWc.durationUs >= 1_300_000, `WebCodecs H.264 render duration must be ~1.5s, got ${probedWc.durationUs}`);

        // Regression: Headless negotiation fallback when preferWebCodecs=true but codec is HEVC (non-H.264) -> cleanly negotiates RGBA
        const hevcFallbackOut = path.join(tmpDir, 'exports', 'mcp_headless_hevc_rgba.mp4');
        const hevcRes = await server.renderProjectHeadless(wProj, {
          outputPath: hevcFallbackOut,
          codec: 'hevc',
          width: 320,
          height: 180,
          fps: 10,
          preferWebCodecs: true,
        });
        assert.equal(hevcRes.modeUsed, 'wysiwyg-headless');
        const probedHevc = await probeMedia(hevcFallbackOut, 'headless_hevc');
        assert.equal(probedHevc.width, 320);
        assert.equal(probedHevc.height, 180);

        // Regression: Direct /api/export/:jobId/attach-pipe deferred negotiation (preferWebCodecs=true job receiving Chrome RGBA fallback without FFmpeg mismatch)
        const { startWysiwygPipeExport } = await import('../exporter.js');
        const negOut = path.join(tmpDir, 'exports', 'negotiated_rgba_fallback.mp4');
        const negJobId = 'hwys_neg_fallback_test';
        const negAbort = new AbortController();
        const negJob: {
          id: string;
          status: 'running' | 'done' | 'error' | 'cancelled';
          progress: { percent: number; outTimeUs: number; fps: number; speed: string; totalSizeBytes: number };
          abortController: AbortController;
          listeners: Set<(_ev: string, _data: unknown) => void>;
          pipeSession?: ReturnType<typeof startWysiwygPipeExport>;
          pipeInputFormat?: 'rgba' | 'h264';
          attachPipe: (requested: 'rgba' | 'h264') => { inputFormat: 'rgba' | 'h264'; outputPath: string };
        } = {
          id: negJobId,
          status: 'running',
          progress: { percent: 0, outTimeUs: 0, fps: 0, speed: '0x', totalSizeBytes: 0 },
          abortController: negAbort,
          listeners: new Set(),
          attachPipe: (requested: 'rgba' | 'h264') => {
            const eff: 'rgba' | 'h264' = requested === 'h264' ? 'h264' : 'rgba';
            if (!negJob.pipeSession) {
              negJob.pipeInputFormat = eff;
              negJob.pipeSession = startWysiwygPipeExport(wProj, {
                mode: 'wysiwyg-pipe',
                inputFormat: eff,
                codec: 'h264',
                width: 320,
                height: 180,
                fps: 2,
                loudnorm: false,
                outputPath: negOut,
                abortSignal: negAbort.signal,
              });
            }
            return { inputFormat: negJob.pipeInputFormat!, outputPath: negOut };
          },
        };
        server.exportJobs.set(negJobId, negJob);

        // Simulate Chrome failing canUseWebCodecsH264() and attaching 'rgba' instead of 'h264'
        const attachRes = await fetch(`${url}/api/export/${encodeURIComponent(negJobId)}/attach-pipe`, {
          method: 'POST',
          headers: { ...authHeaders, 'Content-Type': 'application/json' },
          body: JSON.stringify({ inputFormat: 'rgba' }),
        });
        assert.equal(attachRes.status, 200);
        const attachJson = (await attachRes.json()) as { ok: boolean; inputFormat: string };
        assert.equal(attachJson.ok, true);
        assert.equal(attachJson.inputFormat, 'rgba');
        assert.equal(negJob.pipeInputFormat, 'rgba');

        const rgbaBuf = new Uint8Array(320 * 180 * 4).fill(180);
        for (let f = 0; f < 4; f++) {
          const fr = await fetch(`${url}/api/export/${encodeURIComponent(negJobId)}/frames`, {
            method: 'POST',
            headers: { ...authHeaders, 'Content-Type': 'application/octet-stream' },
            body: rgbaBuf,
          });
          assert.equal(fr.status, 200);
        }
        const negFinish = await fetch(`${url}/api/export/${encodeURIComponent(negJobId)}/finish-frames`, {
          method: 'POST',
          headers: authHeaders,
        });
        assert.equal(negFinish.status, 200);
        const probedNeg = await probeMedia(negOut, 'neg_rgba_out');
        assert.equal(probedNeg.width, 320);
        assert.equal(probedNeg.height, 180);

        // Verify server-side clamp when a deferred job disallows WebCodecs and client asks for 'h264'
        const clampJobId = 'hwys_clamp_rgba_test';
        server.exportJobs.set(clampJobId, {
          id: clampJobId,
          status: 'running',
          progress: { percent: 0, outTimeUs: 0, fps: 0, speed: '0x', totalSizeBytes: 0 },
          abortController: new AbortController(),
          listeners: new Set(),
          attachPipe: () => ({ inputFormat: 'rgba', outputPath: path.join(tmpDir, 'exports', 'clamped.mp4') }),
        });
        const clampRes = await fetch(`${url}/api/export/${encodeURIComponent(clampJobId)}/attach-pipe`, {
          method: 'POST',
          headers: { ...authHeaders, 'Content-Type': 'application/json' },
          body: JSON.stringify({ inputFormat: 'h264' }),
        });
        assert.equal(clampRes.status, 200);
        const clampJson = (await clampRes.json()) as { ok: boolean; inputFormat: string };
        assert.equal(clampJson.inputFormat, 'rgba');

        // Verify 404 on unknown job attach-pipe
        const missingAttach = await fetch(`${url}/api/export/nonexistent_job_99/attach-pipe`, {
          method: 'POST',
          headers: { ...authHeaders, 'Content-Type': 'application/json' },
          body: JSON.stringify({ inputFormat: 'h264' }),
        });
        assert.equal(missingAttach.status, 404);

        // Regression: Cancelling an active WYSIWYG pipe export mid-stream must NOT cause an UnhandledPromiseRejection
        // and custom error payloads sent to /cancel must propagate to job.status='error' & job.error
        const unhandledErrors: unknown[] = [];
        const onUnhandled = (err: unknown) => unhandledErrors.push(err);
        process.on('unhandledRejection', onUnhandled);
        try {
          const cancelJobId = 'hwys_cancel_safe_test';
          const cancelOut = path.join(tmpDir, 'exports', 'cancelled_pipe.mp4');
          const cancelPipe = startWysiwygPipeExport(wProj, {
            mode: 'wysiwyg-pipe',
            inputFormat: 'rgba',
            codec: 'h264',
            width: 321,
            height: 181,
            fps: 10,
            loudnorm: false,
            outputPath: cancelOut,
          });
          let emittedEv = '';
          let emittedErr = '';
          const cancelJob = {
            id: cancelJobId,
            status: 'running' as const,
            progress: { percent: 0, outTimeUs: 0, fps: 0, speed: '0x', totalSizeBytes: 0 },
            abortController: new AbortController(),
            listeners: new Set<(_ev: string, _data: unknown) => void>([
              (ev, data) => {
                emittedEv = ev;
                emittedErr = (data as { error?: string }).error ?? '';
              },
            ]),
            pipeSession: cancelPipe,
            pipeInputFormat: 'rgba' as const,
          };
          server.exportJobs.set(cancelJobId, cancelJob);
          // Write 1 even-rounded frame (320x180x4) matching FFmpeg's masked 320x180 stride, then cancel with custom error
          await cancelPipe.writeFrame(Buffer.alloc(320 * 180 * 4, 128));
          const cancelRes = await fetch(`${url}/api/export/${encodeURIComponent(cancelJobId)}/cancel`, {
            method: 'POST',
            headers: { ...authHeaders, 'Content-Type': 'application/json' },
            body: JSON.stringify({ error: 'Simulated WebGL context lost' }),
          });
          assert.equal(cancelRes.status, 200);
          await new Promise((r) => setTimeout(r, 250));
          assert.equal(unhandledErrors.length, 0, `Cancel must not trigger unhandledRejection: ${String(unhandledErrors[0])}`);
          assert.equal(emittedEv, 'error');
          assert.equal(emittedErr, 'Simulated WebGL context lost');
        } finally {
          process.off('unhandledRejection', onUnhandled);
        }

        // Hardware FFmpeg compositor with Active Speaker keyframes.x expression must render cleanly
        wProj.clips.c_vid.keyframes = {
          x: [
            { id: 'kf_0', timeUs: 0, value: -0.2, easing: [0, 0, 1, 1] },
            { id: 'kf_1', timeUs: 1_500_000, value: 0.2, easing: [0, 0, 1, 1] },
          ],
        };
        const hwKfOut = path.join(tmpDir, 'exports', 'hw_kf_pan.mp4');
        const hwKfRes = await exportProject(
          wProj,
          { outputPath: hwKfOut, mode: 'hardware', codec: 'h264', width: 320, height: 180, fps: 10, burnSubtitles: false, loudnorm: false },
          path.join(tmpDir, 'tmp'),
          server.db
        );
        assert.ok(hwKfRes.fileSizeBytes > 1000);
        const probedHwKf = await probeMedia(hwKfOut, 'hw_kf');
        assert.equal(probedHwKf.width, 320);
        assert.equal(probedHwKf.height, 180);
      }
    } finally {
      await server.stop();
      fs.rmSync(tmpDir, { recursive: true, force: true });
    }
  });

  it('validates v12.0 P0-P2 core engines: script breaks, heatmap parser, 7-Act Recap, 22-formula rhythm DSP, export cache, zip archive, favorites & semver', async () => {
    const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'tcapcut-v12-unit-'));
    const db = new ProjectDatabase(path.join(tmpDir, 'tcapcut.sqlite'));
    try {
      // 1. Voice script <break time="..." /> parser
      const segs = parseVoiceScriptSegments('Xin chào Trí. <break time="0.75s" /> Bắt đầu nào! <break time="300ms"/> Xong.');
      assert.equal(segs.filter((s) => s.kind === 'break').length, 2);
      assert.equal(segs.find((s) => s.kind === 'break')?.pauseMs, 750);

      // 2. Heatmap HTML parser + viral peak finder
      const fakeHtml = '"heatMarkerRenderer":{"timeRangeStartMillis":"10000","markerDurationMillis":"5000","heatMarkerIntensityScoreNormalized":0.95},"heatMarkerRenderer":{"timeRangeStartMillis":"15000","markerDurationMillis":"5000","heatMarkerIntensityScoreNormalized":0.4}';
      const parsedMarkers = parseInnertubeHeatmapFromHtml(fakeHtml);
      assert.equal(parsedMarkers.length, 2);
      const peaks = extractHeatmapPeaks(parsedMarkers, 2);
      assert.equal(peaks[0]?.startSec, 10);

      // 3. 22-Formula Rhythm DSP over synthetic 120 BPM stereo 16kHz PCM
      const sr = 16_000;
      const durSec = 4;
      const n = sr * durSec;
      const left = new Float32Array(n);
      const right = new Float32Array(n);
      for (let i = 0; i < n; i++) {
        const t = i / sr;
        const beatPhase = (t * 2) % 1; // 120 BPM
        const env = Math.exp(-beatPhase * 12);
        const s = env * 0.65 * Math.sin(2 * Math.PI * 110 * t) + 0.08 * Math.sin(2 * Math.PI * 880 * t);
        left[i] = s;
        right[i] = s * 0.95;
      }
      const report = compute22RhythmFormulasFromPcm(left, right, sr, { filePath: '/tmp/synth.wav' });
      assert.equal(report.formulas.length, 22);
      assert.ok(report.estimatedBpm >= 60 && report.estimatedBpm <= 200);
      assert.ok(['S', 'A', 'B', 'C', 'D'].includes(report.grade));

      // 4. 7-Act AI Recap Plan + Rematch
      const proj = db.createProject('p_recap_unit', 'Phim Hành Động Test');
      const plan = buildRecap7ActPlan({ project: proj, mode: 'movie_recap', language: 'vi' });
      assert.equal(plan.acts.length, 8); // Act 0 + Acts 1..7
      assert.equal(plan.titleFormulas.length, 4);
      assert.ok(plan.youtubeTimestamps.includes('00:00'));
      const firstSent = plan.acts[0]!.sentences[0]!;
      const rematched = rematchRecapSentence(plan, firstSent.id, { matchedStartSec: 4.5, matchedEndSec: 9.2, audioMode: 'ASMR_BREAK' });
      assert.equal(rematched.acts[0]!.sentences[0]!.audioMode, 'ASMR_BREAK');
      assert.equal(rematched.acts[0]!.sentences[0]!.matchedStartSec, 4.5);

      // 5. Smart Content-Hash Export Cache + 3-Tier Waveform Cache
      const cacheMgr = new ExportContentCacheManager(path.join(tmpDir, 'cache'), db);
      const checkBefore = cacheMgr.checkGlSeamBatch(['abcdef123456']);
      assert.deepEqual(checkBefore.misses, ['abcdef123456']);
      await cacheMgr.storeGlSeamBinary({ hash: 'abcdef123456', codec: 'mp4', fps: 30, payload: Buffer.from('FAKE_MP4_DATA_12345') });
      const checkAfter = cacheMgr.checkGlSeamBatch(['abcdef123456']);
      assert.deepEqual(checkAfter.hits, ['abcdef123456']);
      assert.equal(canonicalWaveformKey('clip_01_proxy.mp4'), canonicalWaveformKey('clip_01.mp4'));
      cacheMgr.saveWaveformCache(proj.id, 'clip_01_proxy.mp4', [0.1, 0.5, 0.9], 48000);
      const wfHit = cacheMgr.getWaveformCache(proj.id, 'clip_01.mp4');
      assert.equal(wfHit.hit, true);
      assert.equal(wfHit.peaks?.length, 3);

      // 6. Project Archive .zip Export & Import
      const zipOut = exportProjectArchiveZip(proj, { includeMedia: true });
      assert.ok(zipOut.totalBytes > 100);
      const imported = importProjectArchiveZip(zipOut.buffer, {
        mediaDir: path.join(tmpDir, 'media'),
        lutsDir: path.join(tmpDir, 'luts'),
        newName: 'Restored Archive',
      });
      assert.equal(imported.project.name, 'Restored Archive');

      // 7. Favorites CRUD + Semver compare
      const fav1 = db.toggleFavorite('transitions', 'tr_whip_left', 'Whip Left');
      assert.equal(fav1.favorited, true);
      assert.equal(db.listFavorites('transitions').length, 1);
      const fav2 = db.toggleFavorite('transitions', 'tr_whip_left');
      assert.equal(fav2.favorited, false);
      assert.equal(compareSemver('12.1.0', '12.0.0'), 1);
      assert.equal(compareSemver('12.0.0', '12.0.0'), 0);
    } finally {
      db.close();
      fs.rmSync(tmpDir, { recursive: true, force: true });
    }
  });
});
