// language: TypeScript, file: packages/engine/src/routes/routes-v12.ts, runtime: Node.js 22+, target: T-CapCut Engine v12
import http from 'node:http';
import path from 'node:path';
import type {
  FavoriteCategory,
  FootageCutRange,
  Project,
  RecapPlanRecord,
  RecapSentenceAudioMode,
  RecapTemplateMode,
  VoiceStudioEngineId,
} from '@t-capcut/schema';
import {
  assembleRecap7ActTimeline,
  buildRecap7ActPlan,
  rematchRecapSentence,
} from '../ai-recap-v12.js';
import {
  exportProjectArchiveZip,
  importProjectArchiveZip,
  type OverlayCacheKind,
} from '../export-cache-v12.js';
import {
  addFootageCutsToProject,
  fetchYouTubeHeatmap,
  listYouTubeFormats,
  searchYouTubeFootage,
} from '../footage-finder.js';
import { probeMedia } from '../media.js';
import {
  analyzeAudio22RhythmFormulas,
  checkGitHubOtaRelease,
  downloadAndVerifyOtaDmg,
} from '../rhythm-ota-v12.js';
import {
  VOICE_STUDIO_VOICES,
  createClonedVoiceProfile,
  generateTimelineTextToSpeech,
  importScriptFromUpload,
  insertVoiceStudioClipIntoProject,
  listVoiceStudioEngines,
  synthesizeVoiceStudio,
} from '../voice-studio-v12.js';
import {
  corsHeadersFor,
  readJsonBody,
  readRawBuffer,
  sendJson,
  serveMediaWithRange,
  type ServerRouteContext,
} from './http-utils.js';

function commitAndBroadcast(
  ctx: ServerRouteContext,
  projectId: string,
  label: string,
  nextProject: Project
): Project {
  const saved = ctx.db.applyProjectSnapshot(projectId, label, nextProject);
  Object.values(saved.assets).forEach((a) => ctx.registeredAssets.set(a.id, a));
  ctx.broadcastStudioEvent('project-updated', {
    projectId: saved.id,
    project: saved,
    history: ctx.db.getHistory(saved.id),
    label,
    source: 'studio-v12',
    timestamp: Date.now(),
  });
  return saved;
}

export async function handleV12Routes(
  ctx: ServerRouteContext,
  req: http.IncomingMessage,
  res: http.ServerResponse,
  reqUrl: URL,
  pathname: string
): Promise<boolean> {
  try {
    // =========================================================================
    // P0.1 — YouTube Footage Finder + Most-Replayed Heatmap + Batch Partial Cut
    // =========================================================================
    if (pathname === '/api/footage/search' && req.method === 'POST') {
      const body = await readJsonBody(req);
      const data = await searchYouTubeFootage({
        query: String(body.query ?? ''),
        filter: body.filter === 'short' || body.filter === 'long' ? body.filter : 'all',
        limit: typeof body.limit === 'number' ? body.limit : 12,
        page: typeof body.page === 'number' ? body.page : 1,
      });
      sendJson(req, res, 200, { ok: true, ...data });
      return true;
    }

    if (pathname === '/api/footage/heatmap' && (req.method === 'GET' || req.method === 'POST')) {
      const body = req.method === 'POST' ? await readJsonBody(req) : {};
      const videoIdOrUrl = String(body.videoId ?? body.url ?? reqUrl.searchParams.get('videoId') ?? reqUrl.searchParams.get('url') ?? '');
      const forceRefresh = Boolean(body.forceRefresh ?? reqUrl.searchParams.get('forceRefresh') === '1');
      const heatmap = await fetchYouTubeHeatmap(videoIdOrUrl, ctx.cacheDir, { forceRefresh });
      sendJson(req, res, 200, { ok: true, heatmap });
      return true;
    }

    if (pathname === '/api/footage/formats' && (req.method === 'GET' || req.method === 'POST')) {
      const body = req.method === 'POST' ? await readJsonBody(req) : {};
      const videoIdOrUrl = String(body.videoId ?? body.url ?? reqUrl.searchParams.get('videoId') ?? reqUrl.searchParams.get('url') ?? '');
      const info = await listYouTubeFormats(videoIdOrUrl);
      sendJson(req, res, 200, { ok: true, ...info });
      return true;
    }

    if (pathname === '/api/footage/cut' && req.method === 'POST') {
      const body = await readJsonBody(req);
      const ranges = (Array.isArray(body.ranges) ? body.ranges : []) as FootageCutRange[];
      const job = ctx.footageJobs.startCutJob({
        videoUrl: String(body.videoUrl ?? body.url ?? ''),
        videoTitle: typeof body.videoTitle === 'string' ? body.videoTitle : undefined,
        localSourcePath: typeof body.localSourcePath === 'string' ? body.localSourcePath : undefined,
        ranges,
        defaultQualityHeight: typeof body.qualityHeight === 'number' ? body.qualityHeight : 1080,
      });
      sendJson(req, res, 200, { ok: true, job });
      return true;
    }

    if (pathname === '/api/footage/jobs' && req.method === 'GET') {
      sendJson(req, res, 200, { ok: true, jobs: ctx.footageJobs.listJobs() });
      return true;
    }

    const footageJobEvents = pathname.match(/^\/api\/footage\/jobs\/([^/]+)\/events$/);
    if (footageJobEvents && req.method === 'GET') {
      const jobId = decodeURIComponent(footageJobEvents[1]!);
      const job = ctx.footageJobs.getJob(jobId);
      if (!job) {
        sendJson(req, res, 404, { error: `Footage job not found: ${jobId}` });
        return true;
      }
      res.writeHead(200, {
        'Content-Type': 'text/event-stream',
        'Cache-Control': 'no-cache',
        Connection: 'keep-alive',
        ...corsHeadersFor(req),
      });
      res.write(`event: progress\ndata: ${JSON.stringify(job)}\n\n`);
      if (job.status === 'done' || job.status === 'error' || job.status === 'cancelled') {
        res.write(`event: ${job.status}\ndata: ${JSON.stringify(job)}\n\n`);
        res.end();
        return true;
      }
      const unsub = ctx.footageJobs.subscribe(jobId, (ev, data) => {
        res.write(`event: ${ev}\ndata: ${JSON.stringify(data)}\n\n`);
        if (ev === 'done' || ev === 'error' || ev === 'cancelled') {
          unsub();
          res.end();
        }
      });
      req.on('close', unsub);
      return true;
    }

    const footageJobMatch = pathname.match(/^\/api\/footage\/jobs\/([^/]+)$/);
    if (footageJobMatch && req.method === 'GET') {
      const job = ctx.footageJobs.getJob(decodeURIComponent(footageJobMatch[1]!));
      if (!job) {
        sendJson(req, res, 404, { error: 'Footage job not found' });
        return true;
      }
      sendJson(req, res, 200, { ok: true, job });
      return true;
    }

    const footageJobCancel = pathname.match(/^\/api\/footage\/jobs\/([^/]+)\/cancel$/);
    if (footageJobCancel && req.method === 'POST') {
      const ok = ctx.footageJobs.cancelJob(decodeURIComponent(footageJobCancel[1]!));
      sendJson(req, res, ok ? 200 : 404, { ok });
      return true;
    }

    const footageZipMatch = pathname.match(/^\/api\/footage\/jobs\/([^/]+)\/export-zip$/);
    if (footageZipMatch && req.method === 'GET') {
      const { filename, buffer } = ctx.footageJobs.buildCutsZipBuffer(decodeURIComponent(footageZipMatch[1]!));
      res.writeHead(200, {
        'Content-Type': 'application/zip',
        'Content-Disposition': `attachment; filename="${filename}"`,
        'Content-Length': buffer.length,
        ...corsHeadersFor(req),
      });
      res.end(buffer);
      return true;
    }

    const footageStreamMatch = pathname.match(/^\/api\/footage\/cuts\/([^/]+)\/stream$/);
    if (footageStreamMatch && req.method === 'GET') {
      const cut = ctx.footageJobs.findCutArtifact(decodeURIComponent(footageStreamMatch[1]!));
      if (!cut) {
        sendJson(req, res, 404, { error: 'Cut file not found' });
        return true;
      }
      serveMediaWithRange(req, res, cut.filePath);
      return true;
    }

    if (pathname === '/api/footage/add-to-editor' && req.method === 'POST') {
      const body = await readJsonBody(req);
      const job = typeof body.jobId === 'string' ? ctx.footageJobs.getJob(body.jobId) : null;
      const cuts = job ? job.cuts : Array.isArray(body.cuts) ? body.cuts : [];
      if (cuts.length === 0) {
        sendJson(req, res, 400, { error: 'No completed cuts available to add' });
        return true;
      }
      let targetProject: Project;
      if (body.mode === 'new_project' || !body.projectId) {
        const newId = `proj_ftg_${Date.now().toString(36)}`;
        targetProject = ctx.db.createProject(newId, String(body.projectName || job?.videoTitle || 'Footage Edit'));
      } else {
        const existing = ctx.db.getProject(String(body.projectId));
        if (!existing) {
          sendJson(req, res, 404, { error: `Project not found: ${body.projectId}` });
          return true;
        }
        targetProject = existing;
      }
      const added = await addFootageCutsToProject(targetProject, cuts, (a) => ctx.registeredAssets.set(a.id, a));
      const saved = commitAndBroadcast(ctx, targetProject.id, `Footage Finder: +${added.addedClipIds.length} cuts`, added.project);
      sendJson(req, res, 200, {
        ok: true,
        project: saved,
        history: ctx.db.getHistory(saved.id),
        addedClipIds: added.addedClipIds,
        addedAssetIds: added.addedAssetIds,
      });
      return true;
    }

    if (pathname === '/api/footage/projects' && req.method === 'GET') {
      sendJson(req, res, 200, { ok: true, projects: ctx.db.listFootageProjects() });
      return true;
    }
    if (pathname === '/api/footage/projects' && req.method === 'POST') {
      const body = await readJsonBody(req);
      const saved = ctx.db.saveFootageProject({
        id: String(body.id || `fp_${Date.now().toString(36)}`),
        name: String(body.name || 'Footage Collection'),
        videoId: typeof body.videoId === 'string' ? body.videoId : undefined,
        videoUrl: typeof body.videoUrl === 'string' ? body.videoUrl : undefined,
        cuts: Array.isArray(body.cuts) ? body.cuts : [],
        createdAt: Number(body.createdAt || Date.now()),
        updatedAt: Date.now(),
      });
      sendJson(req, res, 200, { ok: true, project: saved });
      return true;
    }

    // =========================================================================
    // P0.2 — Voice Studio Pro + Zero-Shot Voice Cloning + Timeline TTS
    // =========================================================================
    if (pathname === '/api/voice-studio/engines' && req.method === 'GET') {
      const engines = listVoiceStudioEngines(ctx.dataDir);
      const clonedVoices = ctx.db.listClonedVoices();
      sendJson(req, res, 200, {
        ok: true,
        engines,
        voices: VOICE_STUDIO_VOICES,
        clonedVoices,
        voiceCount: VOICE_STUDIO_VOICES.length + clonedVoices.length,
      });
      return true;
    }

    if (pathname === '/api/voice-studio/import-script' && req.method === 'POST') {
      const contentType = String(req.headers['content-type'] ?? '');
      if (contentType.includes('application/json')) {
        const body = await readJsonBody(req);
        const filename = String(body.filename ?? 'script.txt');
        const rawBuf = body.contentBase64
          ? Buffer.from(String(body.contentBase64), 'base64')
          : Buffer.from(String(body.content ?? ''), 'utf8');
        const imported = importScriptFromUpload(filename, rawBuf);
        sendJson(req, res, 200, { ok: true, ...imported });
      } else {
        const filename = String(reqUrl.searchParams.get('filename') ?? 'script.txt');
        const rawBuf = await readRawBuffer(req);
        const imported = importScriptFromUpload(filename, rawBuf);
        sendJson(req, res, 200, { ok: true, ...imported });
      }
      return true;
    }

    if (pathname === '/api/voice-studio/generate' && req.method === 'POST') {
      const body = await readJsonBody(req);
      const jobKey = String(body.requestId || `vs_${Date.now()}`);
      const ac = new AbortController();
      ctx.voiceAbortControllers.set(jobKey, ac);
      try {
        const clonedVoice =
          typeof body.clonedVoiceId === 'string' && body.clonedVoiceId
            ? ctx.db.getClonedVoice(body.clonedVoiceId)
            : null;
        const synth = await synthesizeVoiceStudio(
          {
            text: String(body.text ?? ''),
            engine: body.engine as VoiceStudioEngineId | undefined,
            voiceId: typeof body.voiceId === 'string' ? body.voiceId : undefined,
            clonedVoiceId: clonedVoice?.id,
            language: typeof body.language === 'string' ? body.language : 'vi',
            speed: typeof body.speed === 'number' ? body.speed : 1.0,
            pitchSemitones: typeof body.pitchSemitones === 'number' ? body.pitchSemitones : 0,
            pauseMs: typeof body.pauseMs === 'number' ? body.pauseMs : 200,
            stability: typeof body.stability === 'number' ? body.stability : 0.7,
            similarity: typeof body.similarity === 'number' ? body.similarity : 0.85,
            trimSilence: body.trimSilence !== false,
          },
          {
            outDir: path.join(ctx.dataDir, 'generated-audio', 'voice-studio'),
            tempDir: ctx.tempDir,
            clonedVoice,
            abortSignal: ac.signal,
          }
        );

        const assetId = `vs_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`;
        const asset = await probeMedia(synth.audioPath, assetId);
        asset.name = `Voice · ${synth.voiceUsed}`;
        ctx.registeredAssets.set(asset.id, asset);

        let project: Project | undefined;
        let audioClipId: string | undefined;
        let captionClipId: string | undefined;
        if (typeof body.projectId === 'string' && body.projectId) {
          const cur = ctx.db.getProject(body.projectId);
          if (cur) {
            const ins = insertVoiceStudioClipIntoProject(cur, asset, synth, {
              insertAtSec: typeof body.insertAtSec === 'number' ? body.insertAtSec : 0,
              insertCaptions: body.insertCaptions !== false,
            });
            project = commitAndBroadcast(ctx, cur.id, `Voice Studio (${synth.voiceUsed})`, ins.project);
            audioClipId = ins.audioClipId;
            captionClipId = ins.captionClipId;
          }
        }

        sendJson(req, res, 200, {
          ok: true,
          requestId: jobKey,
          ...synth,
          asset,
          assetId: asset.id,
          audioClipId,
          captionClipId,
          project,
          history: project ? ctx.db.getHistory(project.id) : undefined,
        });
      } finally {
        ctx.voiceAbortControllers.delete(jobKey);
      }
      return true;
    }

    if (pathname === '/api/voice-studio/cancel' && req.method === 'POST') {
      const body = await readJsonBody(req);
      const reqId = typeof body.requestId === 'string' ? body.requestId : '';
      let cancelled = 0;
      if (reqId && ctx.voiceAbortControllers.has(reqId)) {
        ctx.voiceAbortControllers.get(reqId)!.abort();
        ctx.voiceAbortControllers.delete(reqId);
        cancelled = 1;
      } else {
        for (const [k, ac] of ctx.voiceAbortControllers.entries()) {
          ac.abort();
          ctx.voiceAbortControllers.delete(k);
          cancelled++;
        }
      }
      sendJson(req, res, 200, { ok: true, cancelled });
      return true;
    }

    if (pathname === '/api/cloned-voices' && req.method === 'GET') {
      sendJson(req, res, 200, { ok: true, voices: ctx.db.listClonedVoices() });
      return true;
    }

    if (pathname === '/api/cloned-voices' && req.method === 'POST') {
      const body = await readJsonBody(req);
      const rawB64 = String(body.audioBase64 ?? '').replace(/^data:audio\/[^;]+;base64,/, '');
      if (!rawB64) {
        sendJson(req, res, 400, { error: 'audioBase64 is required to create a cloned voice' });
        return true;
      }
      const record = await createClonedVoiceProfile({
        dataDir: ctx.dataDir,
        tempDir: ctx.tempDir,
        modelsDir: ctx.modelsDir,
        name: String(body.name ?? 'My Cloned Voice'),
        engine: body.engine === 'audio8-int4' ? 'audio8-int4' : 'vieneu-v3',
        language: String(body.language ?? 'vi'),
        rawAudioBuffer: Buffer.from(rawB64, 'base64'),
        originalExt: typeof body.ext === 'string' ? body.ext : '.wav',
        denoise: body.denoise !== false,
        referenceText: typeof body.referenceText === 'string' ? body.referenceText : undefined,
      });
      const saved = ctx.db.saveClonedVoice(record);
      sendJson(req, res, 200, { ok: true, voice: saved });
      return true;
    }

    const clonedVoiceDel = pathname.match(/^\/api\/cloned-voices\/([^/]+)$/);
    if (clonedVoiceDel && req.method === 'DELETE') {
      const ok = ctx.db.deleteClonedVoice(decodeURIComponent(clonedVoiceDel[1]!));
      sendJson(req, res, ok ? 200 : 404, { ok });
      return true;
    }

    if (pathname === '/api/v12/timeline-tts' && req.method === 'POST') {
      const body = await readJsonBody(req);
      const projectId = String(body.projectId ?? '');
      const project = ctx.db.getProject(projectId);
      if (!project) {
        sendJson(req, res, 404, { error: `Project not found: ${projectId}` });
        return true;
      }
      const clonedVoice =
        typeof body.clonedVoiceId === 'string' && body.clonedVoiceId
          ? ctx.db.getClonedVoice(body.clonedVoiceId)
          : null;
      const out = await generateTimelineTextToSpeech(project, {
        clipIds: Array.isArray(body.clipIds) ? body.clipIds.map(String) : undefined,
        engine: body.engine as VoiceStudioEngineId | undefined,
        voiceId: typeof body.voiceId === 'string' ? body.voiceId : undefined,
        clonedVoice,
        language: typeof body.language === 'string' ? body.language : 'vi',
        speed: typeof body.speed === 'number' ? body.speed : 1.0,
        pitchSemitones: typeof body.pitchSemitones === 'number' ? body.pitchSemitones : 0,
        outDir: path.join(ctx.dataDir, 'generated-audio', 'timeline-tts'),
        tempDir: ctx.tempDir,
        registerAsset: (a) => ctx.registeredAssets.set(a.id, a),
      });
      const saved = commitAndBroadcast(ctx, projectId, `Timeline Text-to-Speech (${out.generatedCount} clips)`, out.project);
      sendJson(req, res, 200, {
        ok: true,
        generatedCount: out.generatedCount,
        audioClipIds: out.audioClipIds,
        assetIds: out.assetIds,
        project: saved,
        history: ctx.db.getHistory(saved.id),
      });
      return true;
    }

    // =========================================================================
    // P1.3 — Smart Content-Hash Export Cache (GL Seam + Text/Filter/Sticker)
    // =========================================================================
    if (pathname === '/api/export/gl-seam-cache-check-batch' && req.method === 'POST') {
      const body = await readJsonBody(req);
      const hashes = Array.isArray(body.hashes) ? body.hashes.map(String) : [];
      sendJson(req, res, 200, { ok: true, ...ctx.exportCache.checkGlSeamBatch(hashes) });
      return true;
    }

    if (pathname === '/api/export/gl-seam-bin' && req.method === 'POST') {
      const hash = String(reqUrl.searchParams.get('hash') ?? req.headers['x-seam-hash'] ?? '');
      const codecRaw = String(reqUrl.searchParams.get('codec') ?? req.headers['x-seam-codec'] ?? 'h264-annexb');
      const codec = codecRaw === 'mjpeg' ? 'mjpeg' : codecRaw === 'mp4' ? 'mp4' : 'h264-annexb';
      const fps = Number(reqUrl.searchParams.get('fps') ?? req.headers['x-seam-fps'] ?? 30);
      const payload = await readRawBuffer(req);
      const stored = await ctx.exportCache.storeGlSeamBinary({ hash, codec, fps, payload });
      sendJson(req, res, 200, { ok: true, ...stored });
      return true;
    }

    const overlayCheckMatch = pathname.match(/^\/api\/export\/(text|filter|sticker)-overlay-cache-check(?:-batch)?$/);
    if (overlayCheckMatch && req.method === 'POST') {
      const kind = overlayCheckMatch[1] as OverlayCacheKind;
      const body = await readJsonBody(req);
      const hashes = Array.isArray(body.hashes) ? body.hashes.map(String) : body.hash ? [String(body.hash)] : [];
      sendJson(req, res, 200, { ok: true, ...ctx.exportCache.checkOverlayBatch(kind, hashes) });
      return true;
    }

    const overlayUploadMatch = pathname.match(/^\/api\/export\/(text|filter|sticker)-overlay-upload(?:-batch)?$/);
    if (overlayUploadMatch && req.method === 'POST') {
      const kind = overlayUploadMatch[1] as OverlayCacheKind;
      const body = await readJsonBody(req);
      const items = Array.isArray(body.items)
        ? body.items
        : body.hash && body.pngBase64
          ? [{ hash: String(body.hash), pngBase64: String(body.pngBase64), x: body.x, y: body.y, width: body.width, height: body.height }]
          : [];
      const resData = ctx.exportCache.storeOverlayPngBatch(kind, items);
      sendJson(req, res, 200, { ok: true, ...resData });
      return true;
    }

    if (pathname === '/api/export/cache-stats' && req.method === 'GET') {
      sendJson(req, res, 200, { ok: true, stats: ctx.exportCache.getStats() });
      return true;
    }
    if (pathname === '/api/export/cache-clear' && req.method === 'POST') {
      sendJson(req, res, 200, { ok: true, ...ctx.exportCache.clearAll() });
      return true;
    }

    // =========================================================================
    // P1.4 — AI Movie/Documentary Recap 7-Act Studio
    // =========================================================================
    if (pathname === '/api/ai/recap/plan' && req.method === 'POST') {
      const body = await readJsonBody(req);
      const project = ctx.db.getProject(String(body.projectId ?? ''));
      if (!project) {
        sendJson(req, res, 404, { error: 'Project not found' });
        return true;
      }
      const plan = buildRecap7ActPlan({
        project,
        sourceAssetId: typeof body.sourceAssetId === 'string' ? body.sourceAssetId : undefined,
        mode: body.mode as RecapTemplateMode | undefined,
        language: typeof body.language === 'string' ? body.language : 'vi',
        customScript: typeof body.customScript === 'string' ? body.customScript : undefined,
        topicTitle: typeof body.topicTitle === 'string' ? body.topicTitle : undefined,
      });
      const snapshot = ctx.db.saveRecapSnapshot({
        id: `snap_${plan.id}`,
        projectId: project.id,
        name: plan.selectedTitle.slice(0, 64),
        mode: plan.mode,
        plan,
        createdAt: Date.now(),
      });
      sendJson(req, res, 200, { ok: true, plan, snapshot });
      return true;
    }

    if (pathname === '/api/ai/recap/rematch-sentence' && req.method === 'POST') {
      const body = await readJsonBody(req);
      const updated = rematchRecapSentence(body.plan as RecapPlanRecord, String(body.sentenceId ?? ''), {
        matchedStartSec: typeof body.matchedStartSec === 'number' ? body.matchedStartSec : undefined,
        matchedEndSec: typeof body.matchedEndSec === 'number' ? body.matchedEndSec : undefined,
        audioMode: body.audioMode as RecapSentenceAudioMode | undefined,
        text: typeof body.text === 'string' ? body.text : undefined,
      });
      sendJson(req, res, 200, { ok: true, plan: updated });
      return true;
    }

    if (pathname === '/api/ai/recap/build' && req.method === 'POST') {
      const body = await readJsonBody(req);
      const project = ctx.db.getProject(String(body.projectId ?? body.plan?.projectId ?? ''));
      if (!project) {
        sendJson(req, res, 404, { error: 'Project not found' });
        return true;
      }
      const plan = (body.plan as RecapPlanRecord) ?? buildRecap7ActPlan({ project, mode: body.mode });
      const clonedVoice =
        typeof body.clonedVoiceId === 'string' && body.clonedVoiceId
          ? ctx.db.getClonedVoice(body.clonedVoiceId)
          : null;
      const built = await assembleRecap7ActTimeline(project, plan, {
        voiceEngine: body.voiceEngine as VoiceStudioEngineId | undefined,
        voiceId: typeof body.voiceId === 'string' ? body.voiceId : undefined,
        clonedVoice,
        synthesizeAudio: body.synthesizeAudio !== false,
        outDir: path.join(ctx.dataDir, 'generated-audio', 'recap-7act'),
        tempDir: ctx.tempDir,
        registerAsset: (a) => ctx.registeredAssets.set(a.id, a),
      });
      const saved = commitAndBroadcast(ctx, project.id, `AI 7-Act Recap (${plan.mode})`, built.project);
      sendJson(req, res, 200, {
        ok: true,
        project: saved,
        history: ctx.db.getHistory(saved.id),
        videoClipCount: built.videoClipCount,
        voiceClipCount: built.voiceClipCount,
        captionClipCount: built.captionClipCount,
        totalDurationSec: built.totalDurationSec,
        youtubeTimestamps: built.youtubeTimestamps,
      });
      return true;
    }

    if (pathname === '/api/ai/recap/snapshots' && req.method === 'GET') {
      const projectId = reqUrl.searchParams.get('projectId') || undefined;
      sendJson(req, res, 200, { ok: true, snapshots: ctx.db.listRecapSnapshots(projectId) });
      return true;
    }

    const recapSnapDel = pathname.match(/^\/api\/ai\/recap\/snapshots\/([^/]+)$/);
    if (recapSnapDel && req.method === 'DELETE') {
      sendJson(req, res, 200, { ok: ctx.db.deleteRecapSnapshot(decodeURIComponent(recapSnapDel[1]!)) });
      return true;
    }

    // =========================================================================
    // P1.5 — Global Favorites (★), Project Archive .zip, 3-Tier Waveform Cache
    // =========================================================================
    if (pathname === '/api/favorites' && req.method === 'GET') {
      const cat = (reqUrl.searchParams.get('category') || undefined) as FavoriteCategory | undefined;
      sendJson(req, res, 200, { ok: true, favorites: ctx.db.listFavorites(cat) });
      return true;
    }

    if (pathname === '/api/favorites/toggle' && req.method === 'POST') {
      const body = await readJsonBody(req);
      const cat = String(body.category ?? 'vfx') as FavoriteCategory;
      const itemId = String(body.itemId ?? '');
      if (!itemId) {
        sendJson(req, res, 400, { error: 'itemId is required' });
        return true;
      }
      const resData = ctx.db.toggleFavorite(cat, itemId, typeof body.label === 'string' ? body.label : undefined);
      sendJson(req, res, 200, { ok: true, category: cat, itemId, ...resData });
      return true;
    }

    const wfCacheMatch = pathname.match(/^\/api\/projects\/([^/]+)\/cache\/waveform$/);
    if (wfCacheMatch) {
      const projectId = decodeURIComponent(wfCacheMatch[1]!);
      if (req.method === 'GET') {
        const key = String(reqUrl.searchParams.get('key') ?? '');
        sendJson(req, res, 200, { ok: true, ...ctx.exportCache.getWaveformCache(projectId, key) });
        return true;
      }
      if (req.method === 'POST') {
        const body = await readJsonBody(req);
        const key = String(body.key ?? '');
        const peaks = Array.isArray(body.peaks) ? body.peaks.map(Number) : [];
        const saved = ctx.exportCache.saveWaveformCache(projectId, key, peaks, Number(body.sampleRate ?? 48000));
        sendJson(req, res, 200, saved);
        return true;
      }
    }

    const projExportZip = pathname.match(/^\/api\/projects\/([^/]+)\/export-zip$/);
    if (projExportZip && (req.method === 'GET' || req.method === 'POST')) {
      const projectId = decodeURIComponent(projExportZip[1]!);
      const project = ctx.db.getProject(projectId);
      if (!project) {
        sendJson(req, res, 404, { error: `Project not found: ${projectId}` });
        return true;
      }
      const includeMedia = reqUrl.searchParams.get('includeMedia') !== '0';
      const archived = exportProjectArchiveZip(project, { includeMedia });
      if (reqUrl.searchParams.get('format') === 'json') {
        sendJson(req, res, 200, {
          ok: true,
          filename: archived.filename,
          bundledFiles: archived.bundledFiles,
          skippedMedia: archived.skippedMedia,
          totalBytes: archived.totalBytes,
          zipBase64: archived.buffer.toString('base64'),
        });
        return true;
      }
      res.writeHead(200, {
        'Content-Type': 'application/zip',
        'Content-Disposition': `attachment; filename="${archived.filename}"`,
        'Content-Length': archived.buffer.length,
        'X-Bundled-Files': String(archived.bundledFiles),
        ...corsHeadersFor(req),
      });
      res.end(archived.buffer);
      return true;
    }

    if (pathname === '/api/projects/import-zip' && req.method === 'POST') {
      const contentType = String(req.headers['content-type'] ?? '');
      let zipBuf: Buffer;
      let newName: string | undefined;
      if (contentType.includes('application/json')) {
        const body = await readJsonBody(req);
        zipBuf = Buffer.from(String(body.zipBase64 ?? ''), 'base64');
        newName = typeof body.name === 'string' ? body.name : undefined;
      } else {
        zipBuf = await readRawBuffer(req);
        newName = reqUrl.searchParams.get('name') ?? undefined;
      }
      const imported = importProjectArchiveZip(zipBuf, {
        mediaDir: ctx.mediaDir,
        lutsDir: ctx.lutsDir,
        newName,
      });
      const saved = ctx.db.saveImportedProject(imported.project);
      Object.values(saved.assets).forEach((a) => ctx.registeredAssets.set(a.id, a));
      sendJson(req, res, 200, { ok: true, project: saved, extractedFiles: imported.extractedFiles });
      return true;
    }

    // =========================================================================
    // P2.6 — 22-Formula Rhythm Audio Analyzer & In-App OTA Auto-Updater
    // =========================================================================
    if (pathname === '/api/ai/rhythm-analyze' && req.method === 'POST') {
      const body = await readJsonBody(req);
      let filePath = typeof body.filePath === 'string' ? body.filePath : '';
      const assetId = typeof body.assetId === 'string' ? body.assetId : undefined;
      if (!filePath && assetId) {
        const asset = ctx.registeredAssets.get(assetId) ?? ctx.db.findAssetById(assetId);
        if (asset) filePath = asset.sourcePath;
      }
      if (!filePath && typeof body.projectId === 'string') {
        const p = ctx.db.getProject(body.projectId);
        const firstAud = p ? Object.values(p.assets).find((a) => a.hasAudio) : undefined;
        if (firstAud) filePath = firstAud.sourcePath;
      }
      const report = await analyzeAudio22RhythmFormulas(filePath, assetId);
      sendJson(req, res, 200, { ok: true, report });
      return true;
    }

    if (pathname === '/api/ota/check' && req.method === 'GET') {
      const release = await checkGitHubOtaRelease('12.0.0');
      sendJson(req, res, 200, { ok: true, release });
      return true;
    }

    if (pathname === '/api/ota/download' && req.method === 'POST') {
      const body = await readJsonBody(req);
      const release = body.release ?? (await checkGitHubOtaRelease('12.0.0'));
      const downloaded = await downloadAndVerifyOtaDmg(release, path.join(ctx.dataDir, 'ota-updates'));
      sendJson(req, res, 200, { ok: true, ...downloaded });
      return true;
    }

    return false;
  } catch (err) {
    sendJson(req, res, 400, {
      ok: false,
      error: err instanceof Error ? err.message : String(err),
    });
    return true;
  }
}
