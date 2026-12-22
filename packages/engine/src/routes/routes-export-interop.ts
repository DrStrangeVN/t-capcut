import fs from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import {
  exportToCapCutDraft,
  exportToFCPXML,
  exportToOTIO,
  importFromCapCutDraftDetailed,
  importFromFCPXML,
  importFromOTIO,
  parseCubeLUT,
  parseSRT,
  projectRequiresWysiwyg,
  type Project,
} from '@t-capcut/schema';
import { getAiCapabilities, scanLocalCapCutDrafts } from '../ai.js';
import {
  exportAnimatedGifOrWebp,
  exportCoverFrame,
  exportProject,
  prerenderSegment,
  startWysiwygPipeExport,
  type ExportOptions,
  type ExportProgressEvent,
} from '../exporter.js';
import { unzipBufferToMap } from '../zip.js';
import {
  corsHeadersFor,
  readJsonBody,
  readRawBuffer,
  sendJson,
  type ExportJobListener,
  type ExportJobRecord,
  type ServerRouteContext,
} from './http-utils.js';

export async function handleExportInteropRoutes(
  ctx: ServerRouteContext,
  req: http.IncomingMessage,
  res: http.ServerResponse,
  reqUrl: URL,
  pathname: string
): Promise<boolean> {
  if (pathname === '/api/prerender' && req.method === 'POST') {
    const body = await readJsonBody(req);
    const project = ctx.db.getProject(body.projectId);
    const clip = project?.clips[body.clipId];
    if (!project || !clip) {
      sendJson(req, res, 404, { error: 'Clip not found' });
      return true;
    }
    const resCache = await prerenderSegment(project, clip, path.join(ctx.cacheDir, 'prerender'), ctx.db);
    clip.prerenderHash = resCache.hash;
    const updated = ctx.db.applyProjectSnapshot(project.id, `Pre-render Segment: ${clip.name}`, project);
    sendJson(req, res, 200, { ...resCache, project: updated });
    return true;
  }

  if (pathname === '/api/export/gif-webp' && req.method === 'POST') {
    const body = await readJsonBody(req);
    const project = ctx.db.getProject(body.projectId);
    if (!project) {
      sendJson(req, res, 404, { error: 'Project not found' });
      return true;
    }
    const ext = body.format === 'webp' ? 'webp' : 'gif';
    const outPath = path.join(ctx.exportsDir, `${project.name.replace(/[^a-zA-Z0-9_-]/g, '_')}_${Date.now()}.${ext}`);
    const result = await exportAnimatedGifOrWebp(project, {
      format: body.format === 'webp' ? 'webp' : 'gif',
      outputPath: outPath,
      width: body.width ?? 480,
      fps: body.fps ?? 15,
      maxDurationSec: body.maxDurationSec ?? 12,
      lutsDir: ctx.lutsDir,
      presetsAssetsDir: ctx.presetsAssetsDir,
      modelsDir: ctx.modelsDir,
    }, ctx.tempDir, ctx.db);
    sendJson(req, res, 200, { result });
    return true;
  }

  if (pathname === '/api/export/cover-frame' && req.method === 'POST') {
    const body = await readJsonBody(req);
    const project = ctx.db.getProject(body.projectId);
    if (!project) {
      sendJson(req, res, 404, { error: 'Project not found' });
      return true;
    }
    const outPath = path.join(ctx.exportsDir, `${project.name.replace(/[^a-zA-Z0-9_-]/g, '_')}_cover_${Date.now()}.png`);
    if (body.pngBase64) {
      const clean = body.pngBase64.replace(/^data:image\/\w+;base64,/, '');
      const buf = Buffer.from(clean, 'base64');
      fs.writeFileSync(outPath, buf);
      sendJson(req, res, 200, { result: { outputPath: outPath, modeUsed: 'cover-canvas-png', durationMs: 12, fileSizeBytes: buf.length } });
      return true;
    }
    const result = await exportCoverFrame(project, body.timeUs ?? 0, outPath, ctx.tempDir);
    sendJson(req, res, 200, { result });
    return true;
  }

  // Headless WYSIWYG Render endpoint (also used internally by MCP tcapcut_render_project)
  if (pathname === '/api/export/headless-wysiwyg' && req.method === 'POST') {
    const body = await readJsonBody(req);
    const project = ctx.db.getProject(body.projectId);
    if (!project) {
      sendJson(req, res, 404, { error: 'Project not found' });
      return true;
    }
    const result = await ctx.renderProjectHeadless(project, body.options ?? {});
    sendJson(req, res, 200, { result, parity: projectRequiresWysiwyg(project) });
    return true;
  }

  // Start Async / SSE Export Job (Fast Path or Exact WYSIWYG Frame Pipe with RGBA or WebCodecs H.264)
  if (pathname === '/api/export/start' && req.method === 'POST') {
    const body = await readJsonBody(req);
    const project = ctx.db.getProject(body.projectId);
    if (!project) {
      sendJson(req, res, 404, { error: 'Project not found' });
      return true;
    }
    const safeTitle = project.name.replace(/[^a-zA-Z0-9_-]/g, '_');
    const mode = body.options?.mode ?? 'hardware';
    const ext = mode === 'audio-only' ? 'wav' : mode === 'subtitle-only' ? body.options?.subtitleFormat ?? 'srt' : body.options?.codec === 'prores' ? 'mov' : 'mp4';
    const outPath = body.options?.outputPath || path.join(ctx.exportsDir, `${safeTitle}_${Date.now()}.${ext}`);
    const jobId = `exp_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`;
    const abortController = new AbortController();
    const job: ExportJobRecord = {
      id: jobId,
      status: 'running',
      progress: { percent: 0, outTimeUs: 0, fps: 0, speed: '0x', totalSizeBytes: 0 },
      abortController,
      listeners: new Set(),
    };
    ctx.exportJobs.set(jobId, job);
    const fullOpts: ExportOptions = {
      mode,
      inputFormat: body.options?.inputFormat === 'h264' ? 'h264' : 'rgba',
      codec: body.options?.codec ?? 'h264',
      tenBitHevc: Boolean(body.options?.tenBitHevc),
      width: body.options?.width ?? project.settings.width,
      height: body.options?.height ?? project.settings.height,
      fps: body.options?.fps ?? project.settings.fps,
      bitrateKbps: body.options?.bitrateKbps ?? 10000,
      burnSubtitles: body.options?.burnSubtitles ?? true,
      loudnorm: body.options?.loudnorm ?? true,
      subtitleFormat: body.options?.subtitleFormat,
      rangeStartUs: body.options?.rangeStartUs ?? null,
      rangeEndUs: body.options?.rangeEndUs ?? null,
      lutsDir: ctx.lutsDir,
      presetsAssetsDir: ctx.presetsAssetsDir,
      modelsDir: ctx.modelsDir,
      visionBinaryPath: getAiCapabilities(ctx.projectRoot, ctx.modelsDir).visionBinaryPath,
      outputPath: outPath,
      abortSignal: abortController.signal,
      onProgress: (ev: ExportProgressEvent) => {
        job.progress = ev;
        ctx.emitJobEvent(job, 'progress', ev);
      },
    };
    if (mode === 'wysiwyg-pipe') {
      job.pipeInputFormat = fullOpts.inputFormat === 'h264' ? 'h264' : 'rgba';
      job.pipeSession = startWysiwygPipeExport(project, fullOpts);
      sendJson(req, res, 200, { jobId, outputPath: outPath, mode: 'wysiwyg-pipe', inputFormat: job.pipeInputFormat });
      return true;
    }
    void exportProject(project, fullOpts, ctx.tempDir, ctx.db)
      .then((result) => {
        job.status = 'done';
        job.result = result;
        job.progress = { percent: 100, outTimeUs: job.progress.outTimeUs, fps: fullOpts.fps ?? 30, speed: '100%', totalSizeBytes: result.fileSizeBytes };
        ctx.emitJobEvent(job, 'done', { result });
      })
      .catch((err) => {
        const msg = err instanceof Error ? err.message : String(err);
        job.status = abortController.signal.aborted ? 'cancelled' : 'error';
        job.error = msg;
        ctx.emitJobEvent(job, job.status, { error: msg });
      });
    sendJson(req, res, 200, { jobId, outputPath: outPath, mode });
    return true;
  }

  const attachPipeMatch = pathname.match(/^\/api\/export\/([^/]+)\/attach-pipe$/);
  if (attachPipeMatch && req.method === 'POST') {
    const job = ctx.exportJobs.get(decodeURIComponent(attachPipeMatch[1]!));
    if (!job) {
      sendJson(req, res, 404, { error: 'WYSIWYG job not found' });
      return true;
    }
    const body = await readJsonBody(req);
    const requestedFormat: 'rgba' | 'h264' = body.inputFormat === 'h264' ? 'h264' : 'rgba';
    if (job.pipeSession) {
      const activeFormat = job.pipeInputFormat ?? 'rgba';
      if (activeFormat !== requestedFormat && !job.attachPipe) {
        sendJson(req, res, 409, { error: `WYSIWYG pipe already active with inputFormat=${activeFormat}` });
        return true;
      }
      sendJson(req, res, 200, { ok: true, jobId: job.id, inputFormat: activeFormat });
      return true;
    }
    if (!job.attachPipe) {
      sendJson(req, res, 400, { error: 'Export job does not support deferred WYSIWYG pipe attachment' });
      return true;
    }
    const attached = job.attachPipe(requestedFormat);
    sendJson(req, res, 200, {
      ok: true,
      jobId: job.id,
      inputFormat: attached.inputFormat,
      outputPath: attached.outputPath,
    });
    return true;
  }

  const framesMatch = pathname.match(/^\/api\/export\/([^/]+)\/frames$/);
  if (framesMatch && req.method === 'POST') {
    const job = ctx.exportJobs.get(decodeURIComponent(framesMatch[1]!));
    if (!job || !job.pipeSession) {
      sendJson(req, res, 404, { error: 'WYSIWYG job not found' });
      return true;
    }
    const buf = await readRawBuffer(req);
    await job.pipeSession.writeFrame(buf);
    sendJson(req, res, 200, { ok: true, bytes: buf.byteLength });
    return true;
  }

  const finishFramesMatch = pathname.match(/^\/api\/export\/([^/]+)\/finish-frames$/);
  if (finishFramesMatch && req.method === 'POST') {
    const job = ctx.exportJobs.get(decodeURIComponent(finishFramesMatch[1]!));
    if (!job || !job.pipeSession) {
      sendJson(req, res, 404, { error: 'WYSIWYG job not found' });
      return true;
    }
    try {
      const result = await job.pipeSession.finish();
      job.status = 'done';
      job.result = result;
      ctx.emitJobEvent(job, 'done', { result });
      sendJson(req, res, 200, { result });
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      job.status = 'error';
      job.error = msg;
      ctx.emitJobEvent(job, 'error', { error: msg });
      sendJson(req, res, 500, { error: msg });
    }
    return true;
  }

  const sseMatch = pathname.match(/^\/api\/export\/([^/]+)\/events$/);
  if (sseMatch && req.method === 'GET') {
    const job = ctx.exportJobs.get(decodeURIComponent(sseMatch[1]!));
    if (!job) {
      sendJson(req, res, 404, { error: 'Export job not found' });
      return true;
    }
    res.writeHead(200, {
      'Content-Type': 'text/event-stream; charset=utf-8',
      'Cache-Control': 'no-cache',
      Connection: 'keep-alive',
      ...corsHeadersFor(req),
    });
    const sendSse = (event: string, data: unknown) => {
      res.write(`event: ${event}\ndata: ${JSON.stringify(data)}\n\n`);
    };
    sendSse('progress', job.progress);
    if (job.status === 'done') {
      sendSse('done', { result: job.result });
      res.end();
      return true;
    }
    if (job.status === 'error' || job.status === 'cancelled') {
      sendSse(job.status, { error: job.error ?? 'Cancelled' });
      res.end();
      return true;
    }
    const listener: ExportJobListener = (event, data) => {
      sendSse(event, data);
      if (event === 'done' || event === 'error' || event === 'cancelled') {
        job.listeners.delete(listener);
        res.end();
      }
    };
    job.listeners.add(listener);
    req.on('close', () => job.listeners.delete(listener));
    return true;
  }

  const cancelMatch = pathname.match(/^\/api\/export\/([^/]+)\/cancel$/);
  if (cancelMatch && req.method === 'POST') {
    const job = ctx.exportJobs.get(decodeURIComponent(cancelMatch[1]!));
    if (!job) {
      sendJson(req, res, 404, { error: 'Export job not found' });
      return true;
    }
    const body = await readJsonBody<{ error?: string }>(req).catch(() => ({} as { error?: string }));
    const errReason = typeof body?.error === 'string' && body.error.trim() ? body.error.trim() : null;
    job.status = errReason ? 'error' : 'cancelled';
    if (errReason) job.error = errReason;
    job.abortController.abort();
    job.pipeSession?.cancel();
    ctx.emitJobEvent(job, errReason ? 'error' : 'cancelled', { error: errReason ?? 'Cancelled by user' });
    sendJson(req, res, 200, { cancelled: true });
    return true;
  }

  if (pathname === '/api/export' && req.method === 'POST') {
    const body = await readJsonBody(req);
    const project = ctx.db.getProject(body.projectId);
    if (!project) {
      sendJson(req, res, 404, { error: 'Project not found' });
      return true;
    }
    const safeTitle = project.name.replace(/[^a-zA-Z0-9_-]/g, '_');
    const ext = body.options.mode === 'audio-only' ? 'wav' : body.options.mode === 'subtitle-only' ? body.options.subtitleFormat ?? 'srt' : body.options?.codec === 'prores' ? 'mov' : 'mp4';
    const outPath = body.options.outputPath || path.join(ctx.exportsDir, `${safeTitle}_${Date.now()}.${ext}`);
    const result = await exportProject(project, {
      mode: body.options.mode ?? 'hardware',
      codec: body.options.codec ?? 'h264',
      width: body.options.width ?? project.settings.width,
      height: body.options.height ?? project.settings.height,
      fps: body.options.fps ?? project.settings.fps,
      bitrateKbps: body.options.bitrateKbps ?? 10000,
      burnSubtitles: body.options.burnSubtitles ?? true,
      loudnorm: body.options.loudnorm ?? true,
      subtitleFormat: body.options.subtitleFormat,
      rangeStartUs: body.options.rangeStartUs ?? null,
      rangeEndUs: body.options.rangeEndUs ?? null,
      lutsDir: ctx.lutsDir,
      presetsAssetsDir: ctx.presetsAssetsDir,
      modelsDir: ctx.modelsDir,
      visionBinaryPath: getAiCapabilities(ctx.projectRoot, ctx.modelsDir).visionBinaryPath,
      outputPath: outPath,
    }, ctx.tempDir, ctx.db);
    sendJson(req, res, 200, { result });
    return true;
  }

  if (pathname === '/api/export/batch' && req.method === 'POST') {
    const body = await readJsonBody(req);
    const results = [];
    for (const job of body.jobs ?? []) {
      const project = ctx.db.getProject(job.projectId);
      if (!project) continue;
      const safeTitle = project.name.replace(/[^a-zA-Z0-9_-]/g, '_');
      const outPath = job.options.outputPath || path.join(ctx.exportsDir, `${safeTitle}_${Date.now()}.${job.options.codec === 'prores' ? 'mov' : 'mp4'}`);
      const resExport = await exportProject(project, {
        mode: job.options.mode ?? 'hardware',
        codec: job.options.codec ?? 'h264',
        width: job.options.width ?? project.settings.width,
        height: job.options.height ?? project.settings.height,
        fps: job.options.fps ?? project.settings.fps,
        bitrateKbps: job.options.bitrateKbps ?? 10000,
        burnSubtitles: job.options.burnSubtitles ?? true,
        loudnorm: job.options.loudnorm ?? true,
        lutsDir: ctx.lutsDir,
        presetsAssetsDir: ctx.presetsAssetsDir,
        modelsDir: ctx.modelsDir,
        outputPath: outPath,
      }, ctx.tempDir, ctx.db);
      results.push({ projectId: project.id, name: project.name, ...resExport });
    }
    sendJson(req, res, 200, { results });
    return true;
  }

  // Interop
  if (pathname === '/api/interop/export' && req.method === 'POST') {
    const body = await readJsonBody(req);
    const project = ctx.db.getProject(body.projectId);
    if (!project) {
      sendJson(req, res, 404, { error: 'Project not found' });
      return true;
    }
    if (body.format === 'capcut') {
      sendJson(req, res, 200, { filename: `${project.name}_draft_content.json`, content: JSON.stringify(exportToCapCutDraft(project), null, 2) });
      return true;
    }
    if (body.format === 'fcpxml') {
      sendJson(req, res, 200, { filename: `${project.name}.fcpxml`, content: exportToFCPXML(project) });
      return true;
    }
    sendJson(req, res, 200, { filename: `${project.name}.otio`, content: exportToOTIO(project) });
    return true;
  }

  if (pathname === '/api/interop/import-capcut' && req.method === 'POST') {
    const body = await readJsonBody(req);
    const { project, report } = importFromCapCutDraftDetailed(body.draft, body.projectId, (p) => fs.existsSync(p));
    ctx.db.saveImportedProject(project);
    sendJson(req, res, 200, { project, report });
    return true;
  }

  if (pathname === '/api/interop/scan-capcut-local' && req.method === 'GET') {
    const customDir = reqUrl.searchParams.get('dir') || undefined;
    sendJson(req, res, 200, { drafts: scanLocalCapCutDrafts(customDir) });
    return true;
  }

  if (pathname === '/api/interop/import-path-draft' && req.method === 'POST') {
    const body = await readJsonBody(req);
    const rawPath = (body.draftPath || '').trim().replace(/^~(?=\/|$)/, os.homedir());
    if (!rawPath || !fs.existsSync(rawPath)) {
      sendJson(req, res, 404, { error: 'Không tìm thấy file draft_content.json / draft_info.json tại đường dẫn này' });
      return true;
    }
    let realHome: string;
    let realDraft: string;
    try {
      realHome = fs.realpathSync(os.homedir());
      realDraft = fs.realpathSync(rawPath);
    } catch {
      sendJson(req, res, 404, { error: 'Đường dẫn CapCut Draft không hợp lệ' });
      return true;
    }
    if (!(realDraft === realHome || realDraft.startsWith(realHome + path.sep)) || !realDraft.toLowerCase().endsWith('.json')) {
      sendJson(req, res, 403, { error: 'Forbidden: CapCut draft path must be a .json file inside your home directory' });
      return true;
    }
    const draftDir = path.dirname(realDraft);
    const pathResolver = (orig: string): string | null => {
      if (!orig) return null;
      if (fs.existsSync(orig)) return orig;
      const base = path.basename(orig);
      const directInDraft = path.join(draftDir, base);
      if (fs.existsSync(directInDraft)) return directInDraft;
      const inResources = path.join(draftDir, 'Resources', base);
      if (fs.existsSync(inResources)) return inResources;
      return null;
    };
    const readBeatFile = (beatPath: string): string | null => {
      const resolved = pathResolver(beatPath);
      if (!resolved || !fs.existsSync(resolved)) return null;
      try {
        return fs.readFileSync(resolved, 'utf8');
      } catch {
        return null;
      }
    };
    const rawDraft = JSON.parse(fs.readFileSync(realDraft, 'utf8'));
    const { project, report } = importFromCapCutDraftDetailed(rawDraft, `proj_cc_${Date.now()}`, (p) => fs.existsSync(p), pathResolver, readBeatFile);
    project.name = rawDraft.name || path.basename(draftDir) || project.name;
    Object.values(project.assets).forEach((a) => ctx.registeredAssets.set(a.id, a));
    ctx.db.saveImportedProject(project);
    sendJson(req, res, 200, { project, report });
    return true;
  }

  if (pathname === '/api/interop/import-universal' && req.method === 'POST') {
    const body = await readJsonBody(req);
    const buf = Buffer.from(body.contentBase64, 'base64');
    const ext = path.extname(body.filename).toLowerCase();
    let importedProject: Project;
    let report: unknown;
    if (ext === '.fcpxml' || ext === '.xml') {
      importedProject = importFromFCPXML(buf.toString('utf8'));
    } else if (ext === '.otio') {
      importedProject = importFromOTIO(buf.toString('utf8'));
    } else if (ext === '.tcapcut-tpl' || ext === '.capcut' || ext === '.zip' || ext === '.lottie') {
      const files = unzipBufferToMap(buf);
      const tplEntry = files.get('manifest.json');
      const ccEntry = Array.from(files.entries()).find(([k]) => k.endsWith('draft_content.json') || k.endsWith('draft_info.json'))?.[1];
      const lottieEntry = Array.from(files.entries()).find(([k]) => k.endsWith('.json'))?.[1];
      const MEDIA_EXTS = new Set(['.mp4', '.mov', '.mkv', '.webm', '.m4v', '.mp3', '.m4a', '.wav', '.aac', '.png', '.jpg', '.jpeg', '.webp']);
      const extractedMap = new Map<string, string>();
      const importDir = path.join(ctx.dataDir, 'imported-templates', `imp_${Date.now()}`);
      for (const [entryName, entryBuf] of files.entries()) {
        const entryExt = path.extname(entryName).toLowerCase();
        if (!MEDIA_EXTS.has(entryExt) || entryBuf.length === 0) continue;
        const safeRel = entryName.replace(/\\/g, '/').replace(/^\/+/, '');
        if (safeRel.includes('..')) continue;
        const base = path.basename(safeRel);
        if (!base) continue;
        fs.mkdirSync(importDir, { recursive: true });
        const outFile = path.join(importDir, `${extractedMap.size}_${base.replace(/[^a-zA-Z0-9._-]/g, '_')}`);
        fs.writeFileSync(outFile, entryBuf);
        extractedMap.set(safeRel.toLowerCase(), outFile);
        extractedMap.set(base.toLowerCase(), outFile);
      }
      const zipResolver = (orig: string): string | null => {
        if (!orig) return null;
        const norm = orig.replace(/\\/g, '/').toLowerCase();
        const byRel = extractedMap.get(norm);
        if (byRel && fs.existsSync(byRel)) return byRel;
        const byBase = extractedMap.get(path.basename(norm));
        if (byBase && fs.existsSync(byBase)) return byBase;
        return fs.existsSync(orig) ? orig : null;
      };
      if (tplEntry) {
        const pkg = JSON.parse(tplEntry.toString('utf8'));
        importedProject = { ...pkg.project, id: `proj_tpl_${Date.now()}`, name: pkg.name };
        for (const asset of Object.values(importedProject.assets)) {
          const resolved = zipResolver(asset.sourcePath);
          if (resolved) asset.sourcePath = resolved;
        }
      } else if (ccEntry) {
        const parsed = importFromCapCutDraftDetailed(JSON.parse(ccEntry.toString('utf8')), `proj_cczip_${Date.now()}`, (p) => fs.existsSync(p), zipResolver);
        importedProject = parsed.project;
        report = parsed.report;
      } else if (lottieEntry) {
        sendJson(req, res, 200, { kind: 'lottie', lottieJson: lottieEntry.toString('utf8'), name: path.basename(body.filename, ext) });
        return true;
      } else {
        sendJson(req, res, 400, { error: 'Không tìm thấy manifest.json / draft_content.json / draft_info.json / Lottie JSON trong gói zip' });
        return true;
      }
    } else {
      const rawText = buf.toString('utf8');
      const parsedJson = JSON.parse(rawText);
      if (parsedJson.OTIO_SCHEMA) {
        importedProject = importFromOTIO(rawText);
      } else if (parsedJson.format === 'tcapcut-template-v1' && parsedJson.project) {
        importedProject = { ...parsedJson.project, id: `proj_tpl_${Date.now()}`, name: parsedJson.name };
      } else if (parsedJson.layers && Array.isArray(parsedJson.layers)) {
        sendJson(req, res, 200, { kind: 'lottie', lottieJson: rawText, name: path.basename(body.filename, ext) });
        return true;
      } else {
        const detailed = importFromCapCutDraftDetailed(parsedJson, `proj_cc_${Date.now()}`, (p) => fs.existsSync(p));
        importedProject = detailed.project;
        report = detailed.report;
      }
    }
    Object.values(importedProject.assets).forEach((a) => ctx.registeredAssets.set(a.id, a));
    ctx.db.saveImportedProject(importedProject);
    sendJson(req, res, 200, { kind: 'project', project: importedProject, report });
    return true;
  }

  if (pathname === '/api/interop/parse-lut' && req.method === 'POST') {
    const body = await readJsonBody(req);
    const parsed = parseCubeLUT(body.content);
    sendJson(req, res, 200, { title: parsed.title, size: parsed.size, data: Array.from(parsed.data) });
    return true;
  }

  if (pathname === '/api/interop/parse-srt' && req.method === 'POST') {
    const body = await readJsonBody(req);
    sendJson(req, res, 200, { segments: parseSRT(body.content) });
    return true;
  }

  return false;
}
