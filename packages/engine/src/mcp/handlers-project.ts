import fs from 'node:fs';
import path from 'node:path';
import {
  ASPECT_RATIO_DIMENSIONS,
  US_PER_SEC,
  exportSubtitlesToASS,
  exportSubtitlesToSRT,
  exportSubtitlesToVTT,
  type AspectRatioPreset,
  type CanvasBackgroundConfig,
  type Project,
  type TextStyleState,
  type TimelineMarker,
} from '@t-capcut/schema';
import {
  AUDIO_MUSIC_CATALOG,
  AUDIO_SFX_CATALOG,
  BODY_EFFECTS_CATALOG,
  CAPCUT_FONTS_CATALOG,
  CLIP_ANIM_COMBO_CATALOG,
  CLIP_ANIM_IN_CATALOG,
  CLIP_ANIM_OUT_CATALOG,
  DEFAULT_BRAND_KITS,
  LUTS_CATALOG,
  STICKERS_CATALOG,
  STOCK_MEDIA_CATALOG,
  SUB_TEMPLATES_CATALOG,
  TEXT_CATALOG,
  TEXT_TEMPLATES_CATALOG,
  TRANSITIONS_CATALOG,
  VFX_CATALOG,
  VIDEO_TEMPLATES_CATALOG,
  applyBrandKitToProject,
} from '@t-capcut/presets';
import type { McpToolContext } from './types.js';

export function summarizeProjectMarkdown(project: Project): string {
  const clips = Object.values(project.clips).sort((a, b) => a.timelineStartUs - b.timelineStartUs);
  const totalSec = clips.reduce((m, c) => Math.max(m, (c.timelineStartUs + c.durationUs) / US_PER_SEC), 0);
  const lines = [
    `# ${project.name} (\`${project.id}\`)`,
    `- Canvas: **${project.settings.width}×${project.settings.height}** (${project.settings.aspectRatio}) @ **${project.settings.fps}fps**`,
    `- Duration: **${totalSec.toFixed(2)}s** · Clips: **${clips.length}** · Assets: **${Object.keys(project.assets).length}** · Markers: **${project.markers.length}**`,
    '',
    '## Tracks & Clips',
  ];
  for (const track of project.tracks) {
    const tClips = clips.filter((c) => c.trackId === track.id);
    lines.push(`### ${track.name} (\`${track.id}\`, type=${track.type}, ${tClips.length} clips)`);
    for (const c of tClips.slice(0, 30)) {
      const s = (c.timelineStartUs / US_PER_SEC).toFixed(2);
      const e = ((c.timelineStartUs + c.durationUs) / US_PER_SEC).toFixed(2);
      const extra: string[] = [];
      if (c.text?.text) extra.push(`text="${c.text.text.slice(0, 32)}"`);
      if (c.colorGrade.lutId) extra.push(`lut=${c.colorGrade.lutId}`);
      if (c.transitionIn) extra.push(`trans=${c.transitionIn.type}`);
      if (c.effects.length > 0) extra.push(`fx=[${c.effects.map((x) => x.shaderId).join(',')}]`);
      if (c.animation?.in && c.animation.in !== 'none') extra.push(`in=${c.animation.in}`);
      lines.push(`- \`${c.id}\` [${s}s→${e}s] **${c.name}** (${c.kind})${extra.length ? ` — ${extra.join(', ')}` : ''}`);
    }
  }
  return lines.join('\n');
}

export async function handleProjectMcpTool(
  ctx: McpToolContext,
  name: string,
  args: Record<string, unknown>,
  client: string
): Promise<{ handled: boolean; result?: unknown }> {
  if (name === 'tcapcut_list_projects') {
    const projects = ctx.opts.db.listProjects();
    if (args.response_format === 'markdown') {
      return {
        handled: true,
        result: projects.map((p) => `- **${p.name}** (\`${p.id}\`) · ${p.aspectRatio} · ${p.clipCount} clips`).join('\n') || 'No projects yet.',
      };
    }
    return { handled: true, result: { total: projects.length, projects } };
  }

  if (name === 'tcapcut_create_project') {
    const id = `proj_${Date.now()}_${Math.random().toString(36).slice(2, 5)}`;
    const project = ctx.opts.db.createProject(id, String(args.name || 'Dự án AI MCP'));
    if (typeof args.aspectRatio === 'string' && args.aspectRatio in ASPECT_RATIO_DIMENSIONS) {
      const ar = args.aspectRatio as Exclude<AspectRatioPreset, 'custom'>;
      project.settings.aspectRatio = ar;
      project.settings.width = ASPECT_RATIO_DIMENSIONS[ar].width;
      project.settings.height = ASPECT_RATIO_DIMENSIONS[ar].height;
    }
    if (typeof args.fps === 'number' && args.fps >= 15 && args.fps <= 120) {
      project.settings.fps = args.fps;
    }
    const saved = ctx.commitProject(project.id, `MCP Create ${project.name}`, project, client);
    return { handled: true, result: { projectId: saved.id, name: saved.name, settings: saved.settings } };
  }

  if (name === 'tcapcut_get_project_summary') {
    const project = ctx.requireProject(args.projectId);
    if (args.response_format === 'json') {
      const clips = Object.values(project.clips).map((c) => ({
        id: c.id,
        trackId: c.trackId,
        kind: c.kind,
        name: c.name,
        startSec: Number((c.timelineStartUs / US_PER_SEC).toFixed(3)),
        durationSec: Number((c.durationUs / US_PER_SEC).toFixed(3)),
        text: c.text?.text,
        lutId: c.colorGrade.lutId,
        transition: c.transitionIn?.type ?? null,
        effects: c.effects.map((e) => e.shaderId),
      }));
      return {
        handled: true,
        result: {
          id: project.id,
          name: project.name,
          settings: project.settings,
          trackCount: project.tracks.length,
          clipCount: clips.length,
          assetCount: Object.keys(project.assets).length,
          markerCount: project.markers.length,
          clips,
        },
      };
    }
    return { handled: true, result: summarizeProjectMarkdown(project) };
  }

  if (name === 'tcapcut_get_timeline') {
    const project = ctx.requireProject(args.projectId);
    const limit = Math.min(200, Math.max(1, Number(args.limit ?? 50)));
    const offset = Math.max(0, Number(args.offset ?? 0));
    const allClips = Object.values(project.clips).sort((a, b) => a.timelineStartUs - b.timelineStartUs);
    const page = allClips.slice(offset, offset + limit);
    return {
      handled: true,
      result: {
        project: {
          ...project,
          clips: Object.fromEntries(page.map((c) => [c.id, c])),
        },
        pagination: {
          total_count: allClips.length,
          count: page.length,
          offset,
          has_more: offset + page.length < allClips.length,
          next_offset: offset + page.length < allClips.length ? offset + page.length : null,
        },
        history: ctx.opts.db.getHistory(project.id).slice(-15),
      },
    };
  }

  if (name === 'tcapcut_set_project_settings') {
    const project = ctx.requireProject(args.projectId);
    if (args.aspectRatio && String(args.aspectRatio) in ASPECT_RATIO_DIMENSIONS) {
      const ar = String(args.aspectRatio) as Exclude<AspectRatioPreset, 'custom'>;
      project.settings.aspectRatio = ar;
      project.settings.width = ASPECT_RATIO_DIMENSIONS[ar].width;
      project.settings.height = ASPECT_RATIO_DIMENSIONS[ar].height;
    }
    if (typeof args.fps === 'number') project.settings.fps = args.fps;
    if (typeof args.loudnessTargetLufs === 'number') project.settings.loudnessTargetLufs = args.loudnessTargetLufs;
    if (args.canvasBackground && typeof args.canvasBackground === 'object') {
      project.settings.canvasBackground = args.canvasBackground as CanvasBackgroundConfig;
    }
    const saved = ctx.commitProject(project.id, 'MCP Update Settings', project, client);
    return { handled: true, result: { ok: true, settings: saved.settings } };
  }

  if (name === 'tcapcut_search_presets') {
    const catalog = String(args.catalog ?? '');
    const q = String(args.query ?? '').toLowerCase().trim();
    const cat = String(args.category ?? '').toLowerCase().trim();
    const limit = Math.min(80, Math.max(1, Number(args.limit ?? 25)));
    const offset = Math.max(0, Number(args.offset ?? 0));
    let rows: Array<{ id: string; name: string; category?: string; desc?: string; extra?: Record<string, unknown> }> = [];
    if (catalog === 'vfx') rows = VFX_CATALOG.map((v) => ({ id: v.id, name: v.name, category: v.category, desc: v.desc }));
    else if (catalog === 'body_fx') rows = BODY_EFFECTS_CATALOG.map((v) => ({ id: v.id, name: v.name, category: v.category, desc: v.desc }));
    else if (catalog === 'transitions') rows = TRANSITIONS_CATALOG.map((t) => ({ id: t.id, name: t.name, category: t.category, desc: t.desc, extra: { transIndex: t.transIndex } }));
    else if (catalog === 'luts') rows = LUTS_CATALOG.map((l) => ({ id: l.id, name: l.title, category: l.category, desc: l.desc }));
    else if (catalog === 'text') rows = TEXT_CATALOG.map((t) => ({ id: t.id, name: t.name, category: t.category, desc: t.desc, extra: { sampleText: t.sampleText } }));
    else if (catalog === 'text_templates') rows = TEXT_TEMPLATES_CATALOG.map((t) => ({ id: t.id, name: t.name, category: t.category, desc: t.desc, extra: { titleText: t.titleText, subtitleText: t.subtitleText } }));
    else if (catalog === 'stickers') rows = STICKERS_CATALOG.map((s) => ({ id: s.id, name: s.name, category: s.category, desc: s.desc }));
    else if (catalog === 'fonts') rows = CAPCUT_FONTS_CATALOG.map((f) => ({ id: f.id, name: f.name, category: f.categoryLabel, desc: `Font ${f.family} (${f.filename})` }));
    else if (catalog === 'music') rows = AUDIO_MUSIC_CATALOG.map((a) => ({ id: a.id, name: a.name, category: a.category, desc: a.desc, extra: { bpm: a.bpm, durationSec: a.durationSec } }));
    else if (catalog === 'sfx') rows = AUDIO_SFX_CATALOG.map((a) => ({ id: a.id, name: a.name, category: a.category, desc: a.desc, extra: { durationSec: a.durationSec } }));
    else if (catalog === 'stock') rows = STOCK_MEDIA_CATALOG.map((s) => ({ id: s.id, name: s.name, category: s.category, desc: s.desc, extra: { aspectRatio: s.aspectRatio, blendMode: s.blendMode ?? null } }));
    else if (catalog === 'templates') rows = VIDEO_TEMPLATES_CATALOG.map((t) => ({ id: t.id, name: t.name, category: t.category, desc: t.desc, extra: { aspectRatio: t.aspectRatio, slots: t.slots.length, bpm: t.bpm } }));
    else if (catalog === 'sub_templates') rows = SUB_TEMPLATES_CATALOG.map((s) => ({ id: s.id, name: s.name, category: s.category, desc: s.desc, extra: { durationSec: s.durationSec } }));
    else if (catalog === 'animations') {
      rows = [
        ...CLIP_ANIM_IN_CATALOG.filter((a) => a.id !== 'none').map((a) => ({ id: a.id, name: a.name, category: 'in', desc: a.desc })),
        ...CLIP_ANIM_OUT_CATALOG.filter((a) => a.id !== 'none').map((a) => ({ id: a.id, name: a.name, category: 'out', desc: a.desc })),
        ...CLIP_ANIM_COMBO_CATALOG.filter((a) => a.id !== 'none').map((a) => ({ id: a.id, name: a.name, category: 'combo', desc: a.desc })),
      ];
    } else {
      throw new Error(`Invalid catalog "${catalog}".`);
    }
    if (cat) rows = rows.filter((r) => (r.category ?? '').toLowerCase() === cat);
    if (q) {
      const fold = (s:string) => s.toLowerCase().normalize('NFD').replace(/\p{M}/gu,'').replaceAll('đ','d');
      const words = fold(q).split(/\s+/);
      rows = rows.filter(r => {
        const text = fold([r.id,r.name,r.category,r.desc].join(' '));
        return words.every(word => text.includes(word));
      });
    }
    const slice = rows.slice(offset, offset + limit);
    return {
      handled: true,
      result: {
        catalog,
        total_count: rows.length,
        count: slice.length,
        offset,
        has_more: offset + slice.length < rows.length,
        next_offset: offset + slice.length < rows.length ? offset + slice.length : null,
        items: slice,
      },
    };
  }

  if (name === 'tcapcut_add_marker') {
    const project = ctx.requireProject(args.projectId);
    const marker: TimelineMarker = {
      id: `mk_${Date.now()}`,
      timeUs: Math.max(0, Math.round(Number(args.timeSec ?? 0) * US_PER_SEC)),
      label: String(args.label || 'Marker'),
      color: String(args.color || '#22d3ee'),
      kind: (args.kind as TimelineMarker['kind']) || 'user',
    };
    project.markers.push(marker);
    ctx.commitProject(project.id, `MCP Marker: ${marker.label}`, project, client);
    return { handled: true, result: { ok: true, marker } };
  }

  if (name === 'tcapcut_undo') {
    const project = ctx.requireProject(args.projectId);
    const res = ctx.opts.db.undo(project.id);
    ctx.opts.onProjectMutated?.(project.id, res.project, `MCP Undo (${res.undoneLabel ?? 'none'})`, client);
    return { handled: true, result: { ok: true, undoneLabel: res.undoneLabel } };
  }

  if (name === 'tcapcut_redo') {
    const project = ctx.requireProject(args.projectId);
    const res = ctx.opts.db.redo(project.id);
    ctx.opts.onProjectMutated?.(project.id, res.project, `MCP Redo (${res.redoneLabel ?? 'none'})`, client);
    return { handled: true, result: { ok: true, redoneLabel: res.redoneLabel } };
  }

  if (name === 'tcapcut_manage_brand_kit') {
    const action = String(args.action ?? 'list');
    if (action === 'list') return { handled: true, result: { brandKits: ctx.opts.db.listBrandKits() } };
    if (action === 'save') {
      const id = (typeof args.brandKitId === 'string' && args.brandKitId.trim()) || `bk_${Date.now()}`;
      const existing = ctx.opts.db.getBrandKit(id);
      const rec = ctx.opts.db.saveBrandKit({
        id,
        name: String(args.name ?? existing?.name ?? 'Custom Brand Kit'),
        handleText: args.handleText !== undefined ? String(args.handleText) : existing?.handleText ?? '',
        primaryColor: String(args.primaryColor ?? existing?.primaryColor ?? '#FFFFFF'),
        secondaryColor: String(args.secondaryColor ?? existing?.secondaryColor ?? '#0F172A'),
        accentColor: String(args.accentColor ?? existing?.accentColor ?? '#0A84FF'),
        fontFamily: String(args.fontFamily ?? existing?.fontFamily ?? 'Inter, -apple-system, BlinkMacSystemFont, sans-serif'),
        captionPreset: (args.captionPreset as TextStyleState['karaokePreset']) ?? existing?.captionPreset ?? 'liquid-glass',
        defaultLutId: args.defaultLutId !== undefined ? (args.defaultLutId === null ? null : String(args.defaultLutId)) : existing?.defaultLutId ?? null,
        createdAt: existing?.createdAt ?? Date.now(),
        updatedAt: Date.now(),
      });
      return { handled: true, result: { ok: true, brandKit: rec } };
    }
    if (action === 'delete') {
      const id = String(args.brandKitId ?? '');
      if (!id) throw new Error('brandKitId is required for delete.');
      return { handled: true, result: { ok: true, deleted: ctx.opts.db.deleteBrandKit(id) } };
    }
    if (action === 'apply') {
      const project = ctx.requireProject(args.projectId);
      const id = String(args.brandKitId ?? DEFAULT_BRAND_KITS[0]!.id);
      const kit = ctx.opts.db.getBrandKit(id);
      if (!kit) throw new Error(`Brand Kit not found: ${id}`);
      const applied = applyBrandKitToProject(project, kit);
      const saved = ctx.commitProject(project.id, `MCP Brand Kit: ${kit.name}`, applied.project, client);
      return { handled: true, result: { ok: true, projectId: saved.id, brandKitId: kit.id, updatedClips: applied.updatedClips, watermarkClipId: applied.watermarkClipId } };
    }
    throw new Error(`Unsupported brand kit action: ${action}`);
  }

  if (name === 'tcapcut_export_subtitles') {
    const project = ctx.requireProject(args.projectId);
    const fmt = args.format === 'vtt' ? 'vtt' : args.format === 'ass' ? 'ass' : 'srt';
    const content =
      fmt === 'vtt'
        ? exportSubtitlesToVTT(Object.values(project.clips))
        : fmt === 'ass'
          ? exportSubtitlesToASS(Object.values(project.clips), project.settings.width, project.settings.height)
          : exportSubtitlesToSRT(Object.values(project.clips));
    let savedPath: string | null = null;
    if (typeof args.outputPath === 'string' && args.outputPath.trim()) {
      fs.mkdirSync(path.dirname(args.outputPath.trim()), { recursive: true });
      fs.writeFileSync(args.outputPath.trim(), content, 'utf8');
      savedPath = args.outputPath.trim();
    }
    return { handled: true, result: { ok: true, format: fmt, savedPath, content } };
  }

  return { handled: false };
}
