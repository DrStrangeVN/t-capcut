import fs from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import {
  US_PER_SEC,
  buildTemplatePackageFromProject,
  exportSubtitlesToASS,
  exportSubtitlesToSRT,
  exportSubtitlesToVTT,
  type CustomTemplateRecord,
  type MediaAsset,
  type Project,
} from '@t-capcut/schema';
import {
  AUDIO_BY_ID,
  DEMO_SCENES_CATALOG,
  TEMPLATE_BY_ID,
  applyBrandKitToProject,
  applyVideoTemplateToProject,
} from '@t-capcut/presets';
import { probeMedia } from '../media.js';
import { createZipBuffer } from '../zip.js';
import { readJsonBody, sendJson, type ServerRouteContext } from './http-utils.js';

export async function handleProjectRoutes(
  ctx: ServerRouteContext,
  req: http.IncomingMessage,
  res: http.ServerResponse,
  reqUrl: URL,
  pathname: string
): Promise<boolean> {
  if (pathname === '/api/projects' && req.method === 'GET') {
    sendJson(req, res, 200, { projects: ctx.db.listProjects() });
    return true;
  }
  if (pathname === '/api/projects' && req.method === 'POST') {
    const body = await readJsonBody(req);
    const id = body.id || `proj_${Date.now()}`;
    const project = ctx.db.createProject(id, body.name || 'Dự án T-CapCut Mới');
    sendJson(req, res, 201, { project });
    return true;
  }
  const projMatch = pathname.match(/^\/api\/projects\/([^/]+)$/);
  if (projMatch) {
    const id = decodeURIComponent(projMatch[1]!);
    if (req.method === 'GET') {
      const project = ctx.db.getProject(id);
      if (!project) {
        sendJson(req, res, 404, { error: 'Project not found' });
        return true;
      }
      Object.values(project.assets).forEach((a) => ctx.registeredAssets.set(a.id, a));
      sendJson(req, res, 200, { project, history: ctx.db.getHistory(id) });
      return true;
    }
    if (req.method === 'DELETE') {
      sendJson(req, res, 200, { deleted: ctx.db.deleteProject(id) });
      return true;
    }
  }
  const mutateMatch = pathname.match(/^\/api\/projects\/([^/]+)\/mutate$/);
  if (mutateMatch && req.method === 'POST') {
    const id = decodeURIComponent(mutateMatch[1]!);
    const body = await readJsonBody(req);
    const saved = ctx.db.applyProjectSnapshot(id, body.label || 'Edit Timeline', body.project);
    sendJson(req, res, 200, { project: saved, history: ctx.db.getHistory(id) });
    return true;
  }
  const undoMatch = pathname.match(/^\/api\/projects\/([^/]+)\/(undo|redo)$/);
  if (undoMatch && req.method === 'POST') {
    const id = decodeURIComponent(undoMatch[1]!);
    const action = undoMatch[2];
    const result = action === 'undo' ? ctx.db.undo(id) : ctx.db.redo(id);
    sendJson(req, res, 200, { ...result, history: ctx.db.getHistory(id) });
    return true;
  }
  const jumpMatch = pathname.match(/^\/api\/projects\/([^/]+)\/jump$/);
  if (jumpMatch && req.method === 'POST') {
    const id = decodeURIComponent(jumpMatch[1]!);
    const body = await readJsonBody(req);
    const project = ctx.db.jumpToCommand(id, body.commandId);
    sendJson(req, res, 200, { project, history: ctx.db.getHistory(id) });
    return true;
  }

  // Brand Kits
  if (pathname === '/api/brand-kits' && req.method === 'GET') {
    sendJson(req, res, 200, { brandKits: ctx.db.listBrandKits() });
    return true;
  }
  if (pathname === '/api/brand-kits' && req.method === 'POST') {
    const body = await readJsonBody(req);
    const id = body.id?.trim() || `bk_${Date.now()}`;
    const saved = ctx.db.saveBrandKit({
      id,
      name: body.name?.trim() || 'Brand Kit Mới',
      handleText: body.handleText ?? '',
      primaryColor: body.primaryColor || '#FFFFFF',
      secondaryColor: body.secondaryColor || '#0F172A',
      accentColor: body.accentColor || '#0A84FF',
      fontFamily: body.fontFamily || 'Inter, -apple-system, BlinkMacSystemFont, sans-serif',
      captionPreset: body.captionPreset || 'liquid-glass',
      defaultLutId: body.defaultLutId ?? null,
      introSubTemplateId: body.introSubTemplateId ?? null,
      outroSubTemplateId: body.outroSubTemplateId ?? null,
      createdAt: body.createdAt || Date.now(),
      updatedAt: Date.now(),
    });
    sendJson(req, res, 200, { brandKit: saved });
    return true;
  }
  const brandKitDelMatch = pathname.match(/^\/api\/brand-kits\/([^/]+)$/);
  if (brandKitDelMatch && req.method === 'DELETE') {
    const id = decodeURIComponent(brandKitDelMatch[1]!);
    sendJson(req, res, 200, { deleted: ctx.db.deleteBrandKit(id) });
    return true;
  }

  // Custom Templates & Export Pack
  if (pathname === '/api/templates/export-pack' && req.method === 'POST') {
    const body = await readJsonBody(req);
    const project = ctx.db.getProject(body.projectId);
    if (!project) {
      sendJson(req, res, 404, { error: 'Project not found' });
      return true;
    }
    const pkg = buildTemplatePackageFromProject(project, body.templateName);
    const entries: Array<{ name: string; data: string | Buffer }> = [
      { name: 'manifest.json', data: JSON.stringify(pkg, null, 2) },
    ];
    Object.values(project.luts ?? {}).forEach((lut) => {
      if (lut.filePath && fs.existsSync(lut.filePath)) {
        entries.push({ name: `luts/${lut.id}.cube`, data: fs.readFileSync(lut.filePath) });
      }
    });
    const zipBuf = createZipBuffer(entries);
    sendJson(req, res, 200, {
      filename: `${(body.templateName || project.name).replace(/[^a-zA-Z0-9_-]/g, '_')}.tcapcut-tpl`,
      contentBase64: zipBuf.toString('base64'),
    });
    return true;
  }
  if (pathname === '/api/templates/custom' && req.method === 'GET') {
    sendJson(req, res, 200, { templates: ctx.db.listCustomTemplates() });
    return true;
  }
  if (pathname === '/api/templates/custom' && req.method === 'POST') {
    const body = await readJsonBody(req);
    const project = ctx.db.getProject(body.projectId);
    if (!project) {
      sendJson(req, res, 404, { error: 'Project not found' });
      return true;
    }
    const allClips = Object.values(project.clips);
    const durationUs = allClips.reduce((m, c) => Math.max(m, c.timelineStartUs + c.durationUs), 0);
    const rec: CustomTemplateRecord = {
      id: `mytpl_${Date.now()}`,
      name: body.name?.trim() || `${project.name} (Mẫu)`,
      categoryLabel: body.categoryLabel?.trim() || 'Mẫu Của Tôi',
      aspectRatio: project.settings.aspectRatio,
      durationUs,
      clipCount: allClips.length,
      previewGradient: body.previewGradient || 'linear-gradient(135deg, #06b6d4, #6366f1)',
      project: JSON.parse(JSON.stringify(project)) as Project,
      createdAt: Date.now(),
    };
    ctx.db.saveCustomTemplate(rec);
    sendJson(req, res, 200, { template: rec });
    return true;
  }
  const customTplMatch = pathname.match(/^\/api\/templates\/custom\/([^/]+)$/);
  if (customTplMatch && req.method === 'DELETE') {
    const id = decodeURIComponent(customTplMatch[1]!);
    sendJson(req, res, 200, { deleted: ctx.db.deleteCustomTemplate(id) });
    return true;
  }

  // Quick Create Template
  if (pathname === '/api/quick-create/template' && req.method === 'POST') {
    const body = await readJsonBody(req);
    const tpl = TEMPLATE_BY_ID[String(body.templateId ?? '')];
    if (!tpl) {
      sendJson(req, res, 404, { error: `Unknown templateId: ${body.templateId}` });
      return true;
    }
    const pid = body.projectId?.trim() || `proj_qc_${Date.now()}`;
    let base = ctx.db.getProject(pid);
    if (!base) base = ctx.db.createProject(pid, body.projectName?.trim() || tpl.name);
    const slotAssets: MediaAsset[] = [];
    if (Array.isArray(body.assetIds)) {
      for (const aid of body.assetIds as string[]) {
        const found = base.assets[aid] ?? ctx.registeredAssets.get(aid) ?? ctx.db.findAssetById(aid);
        if (found) slotAssets.push(found);
      }
    }
    if (slotAssets.length === 0) {
      for (const demo of DEMO_SCENES_CATALOG) {
        const fp = path.join(ctx.presetsAssetsDir, 'demo', demo.filename);
        if (fs.existsSync(fp)) {
          const stat = fs.statSync(fp);
          const asset: MediaAsset = {
            id: `demo_qc_${demo.id}`,
            name: demo.name,
            kind: 'video',
            sourcePath: fp,
            durationUs: Math.round(demo.durationSec * US_PER_SEC),
            width: demo.width,
            height: demo.height,
            fps: 30,
            hasAudio: false,
            fileSizeBytes: stat.size,
            createdAt: Date.now(),
            proxyStatus: 'ready',
          };
          ctx.registeredAssets.set(asset.id, asset);
          slotAssets.push(asset);
        }
      }
    }
    let musicAsset: MediaAsset | null = null;
    const musPreset = AUDIO_BY_ID[body.musicId || tpl.musicId];
    if (musPreset) {
      const mp = path.join(ctx.presetsAssetsDir, 'audio', musPreset.filename);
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
          fps: 30,
          hasAudio: true,
          fileSizeBytes: stat.size,
          createdAt: Date.now(),
          proxyStatus: 'ready',
          beatsUs: musPreset.beatsUs,
        };
        ctx.registeredAssets.set(musicAsset.id, musicAsset);
      }
    }
    let next = applyVideoTemplateToProject(base, tpl, slotAssets, musicAsset, { textOverrides: body.textOverrides || {} });
    if (body.projectName?.trim()) next.name = body.projectName.trim();
    if (body.brandKitId) {
      const kit = ctx.db.getBrandKit(body.brandKitId);
      if (kit) next = applyBrandKitToProject(next, kit).project;
    }
    const saved = ctx.db.applyProjectSnapshot(base.id, `Quick Create: ${tpl.name}`, next);
    ctx.broadcastStudioEvent('project-updated', { projectId: saved.id, label: `Quick Create: ${tpl.name}`, source: 'studio', project: saved });
    sendJson(req, res, 200, { project: saved, history: ctx.db.getHistory(saved.id) });
    return true;
  }

  // Project sub-actions
  const v7ProjAction = pathname.match(/^\/api\/projects\/([^/]+)\/(duplicate|apply-brand-kit|replace-clip-media|batch-texts|subtitles)$/);
  if (v7ProjAction) {
    const pid = decodeURIComponent(v7ProjAction[1]!);
    const action = v7ProjAction[2];
    if (action === 'duplicate' && req.method === 'POST') {
      const body = await readJsonBody(req);
      if (!ctx.db.getProject(pid)) {
        sendJson(req, res, 404, { error: 'Project not found' });
        return true;
      }
      const copy = ctx.db.duplicateProject(pid, `proj_${Date.now()}`, body.name);
      sendJson(req, res, 200, { project: copy });
      return true;
    }
    if (action === 'apply-brand-kit' && req.method === 'POST') {
      const body = await readJsonBody(req);
      const project = ctx.db.getProject(pid);
      if (!project) {
        sendJson(req, res, 404, { error: 'Project not found' });
        return true;
      }
      const kit = ctx.db.getBrandKit(String(body.brandKitId ?? ''));
      if (!kit) {
        sendJson(req, res, 404, { error: 'Brand Kit not found' });
        return true;
      }
      const applied = applyBrandKitToProject(project, kit, { applyLut: body.applyLut, includeWatermark: body.includeWatermark });
      const saved = ctx.db.applyProjectSnapshot(pid, `Brand Kit: ${kit.name}`, applied.project);
      ctx.broadcastStudioEvent('project-updated', { projectId: saved.id, label: `Brand Kit: ${kit.name}`, source: 'studio', project: saved });
      sendJson(req, res, 200, { project: saved, history: ctx.db.getHistory(pid), updatedClips: applied.updatedClips });
      return true;
    }
    if (action === 'replace-clip-media' && req.method === 'POST') {
      const body = await readJsonBody(req);
      const project = ctx.db.getProject(pid);
      if (!project) {
        sendJson(req, res, 404, { error: 'Project not found' });
        return true;
      }
      const next = JSON.parse(JSON.stringify(project)) as Project;
      const clip = next.clips[String(body.clipId ?? '')];
      if (!clip) {
        sendJson(req, res, 404, { error: 'Clip not found' });
        return true;
      }
      let asset = body.assetId ? (next.assets[body.assetId] ?? ctx.registeredAssets.get(body.assetId) ?? ctx.db.findAssetById(body.assetId)) : null;
      if (!asset && typeof body.filePath === 'string' && body.filePath.trim()) {
        const rawPath = body.filePath.trim().replace(/^~(?=\/|$)/, os.homedir());
        if (!fs.existsSync(rawPath)) {
          sendJson(req, res, 404, { error: 'Replacement file not found' });
          return true;
        }
        const realTarget = fs.realpathSync(rawPath);
        const allowedRoots = [os.homedir(), ctx.dataDir, ctx.presetsAssetsDir, os.tmpdir()]
          .filter((r): r is string => Boolean(r) && fs.existsSync(r))
          .map((r) => fs.realpathSync(r));
        const isAllowed = allowedRoots.some((root) => realTarget === root || realTarget.startsWith(root + path.sep));
        if (!isAllowed || fs.statSync(realTarget).isDirectory()) {
          sendJson(req, res, 403, { error: 'Forbidden replacement media path' });
          return true;
        }
        try {
          asset = await probeMedia(realTarget, `swap_${Date.now()}`);
          ctx.registeredAssets.set(asset.id, asset);
        } catch (err) {
          sendJson(req, res, 400, { error: `Invalid media file: ${err instanceof Error ? err.message : String(err)}` });
          return true;
        }
      }
      if (!asset) {
        sendJson(req, res, 400, { error: 'Replacement assetId or valid filePath required' });
        return true;
      }
      next.assets[asset.id] = asset;
      clip.assetId = asset.id;
      clip.kind = asset.kind === 'image' ? 'image' : asset.kind === 'audio' ? 'audio' : 'video';
      const slipUs = Math.max(0, Math.round(Number(body.sourceStartUs ?? 0)));
      clip.sourceStartUs = asset.kind === 'image' ? 0 : Math.min(slipUs, Math.max(0, asset.durationUs - clip.durationUs));
      clip.sourceDurationUs = asset.kind === 'image' ? clip.durationUs : Math.min(clip.durationUs, Math.max(100_000, asset.durationUs - clip.sourceStartUs));
      const saved = ctx.db.applyProjectSnapshot(pid, `Thay media: ${clip.name}`, next);
      ctx.broadcastStudioEvent('project-updated', { projectId: saved.id, label: `Thay media: ${clip.name}`, source: 'studio', project: saved });
      sendJson(req, res, 200, { project: saved, history: ctx.db.getHistory(pid) });
      return true;
    }
    if (action === 'batch-texts' && req.method === 'POST') {
      const body = await readJsonBody(req);
      const project = ctx.db.getProject(pid);
      if (!project) {
        sendJson(req, res, 404, { error: 'Project not found' });
        return true;
      }
      const next = JSON.parse(JSON.stringify(project)) as Project;
      let updated = 0;
      for (const ed of Array.isArray(body.edits) ? body.edits : []) {
        const c = next.clips[String(ed.clipId ?? '')];
        if (!c || c.kind !== 'text' || !c.text) continue;
        if (typeof ed.text === 'string') {
          c.text.text = ed.text;
          c.name = ed.text.slice(0, 28) || c.name;
          if (c.text.karaokeEnabled || (Array.isArray(c.text.words) && c.text.words.length > 0)) {
            const rawWords = ed.text.trim().split(/\s+/).filter(Boolean);
            const stepUs = Math.floor(c.durationUs / Math.max(1, rawWords.length));
            c.text.words = rawWords.map((w: string, wi: number) => ({
              text: w,
              startUs: c.timelineStartUs + wi * stepUs,
              endUs: c.timelineStartUs + Math.min(c.durationUs, (wi + 1) * stepUs),
            }));
          }
        }
        if (typeof ed.subtitleText === 'string') c.text.subtitleText = ed.subtitleText;
        updated++;
      }
      const saved = ctx.db.applyProjectSnapshot(pid, `Cập nhật ${updated} chữ nhanh`, next);
      ctx.broadcastStudioEvent('project-updated', { projectId: saved.id, label: `Cập nhật ${updated} chữ nhanh`, source: 'studio', project: saved });
      sendJson(req, res, 200, { project: saved, history: ctx.db.getHistory(pid), updated });
      return true;
    }
    if (action === 'subtitles' && req.method === 'GET') {
      const project = ctx.db.getProject(pid);
      if (!project) {
        sendJson(req, res, 404, { error: 'Project not found' });
        return true;
      }
      const fmtParam = reqUrl.searchParams.get('format');
      const fmt = fmtParam === 'vtt' ? 'vtt' : fmtParam === 'ass' ? 'ass' : 'srt';
      const content =
        fmt === 'vtt'
          ? exportSubtitlesToVTT(Object.values(project.clips))
          : fmt === 'ass'
            ? exportSubtitlesToASS(Object.values(project.clips), project.settings.width, project.settings.height)
            : exportSubtitlesToSRT(Object.values(project.clips));
      sendJson(req, res, 200, { format: fmt, content });
      return true;
    }
  }

  return false;
}
