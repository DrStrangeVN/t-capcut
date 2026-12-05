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
  applyChatCutPlan,
  buildChatCutPlan,
  buildLlmRequestSpec,
  createDemoMediaSample,
  detectBeats,
  detectScenes,
  detectSilence,
  exportProject,
  extractJsonObject,
  extractLlmResponseText,
  extractWaveformPeaks,
  generateProxy,
  generateThumbnailStrip,
  prerenderSegment,
  probeMedia,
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
      assert.equal(healthJson.version, '8.0.0');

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
      assert.equal(mcpListJson.result.tools.length, 37);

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

  it('enforces strict TypeScript with zero @ts-nocheck directives in mcp-core.ts and server.ts', () => {
    const srcDir = path.resolve(path.dirname(new URL(import.meta.url).pathname), '../../src');
    for (const file of ['mcp-core.ts', 'server.ts']) {
      const content = fs.readFileSync(path.join(srcDir, file), 'utf8');
      assert.equal(content.includes('@ts-nocheck'), false, `${file} must not contain @ts-nocheck`);
    }
  });
});
