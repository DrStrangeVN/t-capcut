// language: TypeScript, file: packages/engine/src/mcp/handlers-v11.ts, runtime: Node.js 22+, target: T-CapCut Engine
import { execFile } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { promisify } from 'node:util';
import {
  BUILTIN_MOTION_RECIPES,
  US_PER_SEC,
  createDefaultAudioState,
  createDefaultChromaKey,
  createDefaultColorGrade,
  createDefaultMask,
  createDefaultRetouch,
  createDefaultSpeed,
  createDefaultSubjectStroke,
  createDefaultTextStyle,
  createDefaultTransform,
  type BezierMaskKeyframe,
  type BezierMaskPoint,
  type Clip,
  type MotionRecipe,
  type Project,
} from '@t-capcut/schema';
import {
  generateMultiSpeakerDialogue,
  runAutoFilmDubPipeline,
  runInteractiveObjectSegment,
  runOpticalFlowSlowMo,
  runVisionOcrSubtitles,
  separateStemsNode,
  synthesizeOfflineSpeechWav,
} from '../auto-film.js';
import {
  applyRandomZoomToClips,
  createCompoundClip,
  createFreezeFrameClip,
  expandCompoundClip,
  pasteClipAttributes,
  restoreAutoEditCuts,
  type PasteAttributeKey,
} from '../edit-ops-v11.js';
import {
  createMotionClipInProject,
  encodeRgbaToPng,
  getMotionGuide,
  renderMotionContactSheetPng,
} from '../motion-dsl.js';
import { MCP_TOOLS_V2 } from './tools-schema.js';
import type { McpToolContext } from './types.js';

const execFileAsync = promisify(execFile);

function projectRevision(project: Project): number {
  return typeof project.revision === 'number' && Number.isFinite(project.revision) ? project.revision : 1;
}

function assertExpectedRevision(project: Project, args: Record<string, unknown>): number {
  const cur = projectRevision(project);
  const exp = args.expectedRevision ?? args.expected_revision;
  if (typeof exp === 'number' && Number.isFinite(exp) && exp !== cur) {
    throw new Error(
      `Revision conflict: expectedRevision=${exp}, actual project revision=${cur}. Re-read timeline before retrying.`
    );
  }
  return cur;
}

function renderSlatePngBase64(width: number, height: number): string {
  const rgba = new Uint8Array(width * height * 4);
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const idx = (y * width + x) * 4;
      const border = x < 2 || y < 2 || x + 2 >= width || y + 2 >= height;
      rgba[idx] = border ? 56 : 12;
      rgba[idx + 1] = border ? 189 : 18;
      rgba[idx + 2] = border ? 248 : 30;
      rgba[idx + 3] = 255;
    }
  }
  return encodeRgbaToPng(width, height, rgba).toString('base64');
}

export async function handleV11McpTool(
  ctx: McpToolContext,
  name: string,
  args: Record<string, unknown>,
  client: string
): Promise<{ handled: boolean; result?: unknown }> {
  // 1. Progressive MCP Guide & Tool Search
  if (name === 'tcapcut_guide') {
    const search = typeof args.search === 'string' ? args.search.trim().toLowerCase() : '';
    if (search) {
      const matches = MCP_TOOLS_V2.filter(
        (t) => t.name.toLowerCase().includes(search) || t.description.toLowerCase().includes(search)
      )
        .slice(0, 25)
        .map((t) => ({ name: t.name, description: t.description, readOnly: Boolean(t.annotations?.readOnlyHint) }));
      return { handled: true, result: { topic: 'search', query: search, matchCount: matches.length, tools: matches } };
    }
    const topic = typeof args.topic === 'string' ? args.topic : 'overview';
    return {
      handled: true,
      result: {
        topic,
        totalTools: MCP_TOOLS_V2.length,
        availableTopics: ['overview', 'connecting', 'editing', 'visual_qa', 'motion', 'audio', 'ai', 'media', 'troubleshooting'],
        summary: `T-CapCut v12 Studio (${MCP_TOOLS_V2.length} MCP tools): YouTube Footage Finder + Heatmap + Partial Cut, Voice Studio Pro + Zero-Shot Cloning + Timeline TTS, 7-Act AI Recap, 22-Formula Rhythm DSP, Project Archive .zip, Favorites (★), Visual QA, Atomic Batch Edit, Motion DSL, Rust DSP Synth, Wireless QR, and Local ONNX/Vision/Metal AI.`,
      },
    };
  }

  // 2. Preview Frame Visual QA (Node fallback when invoked directly via TS MCP)
  if (name === 'tcapcut_preview_frame') {
    const project = ctx.requireProject(args.projectId);
    const timeSec = Math.max(0, Number(args.timeSec ?? args.time ?? 0));
    const width = Math.max(160, Math.min(2048, Math.round(Number(args.width ?? 640))));
    const height = Math.max(
      160,
      Math.min(2048, Math.round(Number(args.height ?? Math.round((width * project.settings.height) / Math.max(1, project.settings.width)))))
    );
    const timeUs = Math.round(timeSec * US_PER_SEC);
    const activeClips = Object.values(project.clips).filter(
      (c) => !c.disabled && timeUs >= c.timelineStartUs && timeUs < c.timelineStartUs + c.durationUs
    );
    const visual = activeClips.find((c) => (c.kind === 'video' || c.kind === 'image') && c.assetId && project.assets[c.assetId]);
    let b64 = '';
    let renderer = 'slate-fallback';
    if (visual && visual.assetId) {
      const asset = project.assets[visual.assetId]!;
      if (fs.existsSync(asset.sourcePath)) {
        fs.mkdirSync(ctx.tempDir, { recursive: true });
        const outPng = path.join(ctx.tempDir, `preview_${Date.now()}.png`);
        const srcSec = (visual.sourceStartUs + Math.max(0, timeUs - visual.timelineStartUs)) / US_PER_SEC;
        try {
          await execFileAsync(
            'ffmpeg',
            [
              '-y',
              '-v',
              'error',
              ...(visual.kind === 'video' ? ['-ss', srcSec.toFixed(3)] : []),
              '-i',
              asset.sourcePath,
              '-frames:v',
              '1',
              '-vf',
              `scale=${width}:${height}:force_original_aspect_ratio=decrease,pad=${width}:${height}:(ow-iw)/2:(oh-ih)/2:color=#05070b`,
              outPng,
            ],
            { timeout: 15_000 }
          );
          if (fs.existsSync(outPng)) {
            b64 = fs.readFileSync(outPng).toString('base64');
            renderer = 'ffmpeg-exact-seek';
            fs.unlinkSync(outPng);
          }
        } catch {
          // fallback to slate
        }
      }
    }
    if (!b64) b64 = renderSlatePngBase64(width, height);
    return {
      handled: true,
      result: {
        ok: true,
        projectId: project.id,
        revision: projectRevision(project),
        timeSec,
        width,
        height,
        renderer,
        activeClipCount: activeClips.length,
        activeClips: activeClips.map((c) => ({ id: c.id, kind: c.kind, name: c.name })),
        __mcpImagePngBase64: b64,
        __mcpImageMime: 'image/png',
      },
    };
  }

  // 3. Source Waveform PNG QA (Node fallback)
  if (name === 'tcapcut_source_waveform') {
    let filePath = typeof args.filePath === 'string' ? args.filePath : '';
    if (!filePath && args.projectId) {
      const project = ctx.requireProject(args.projectId);
      const aid =
        typeof args.assetId === 'string'
          ? args.assetId
          : typeof args.clipId === 'string'
            ? project.clips[args.clipId]?.assetId ?? ''
            : '';
      filePath = aid ? project.assets[aid]?.sourcePath ?? '' : '';
    }
    if (!filePath || !fs.existsSync(filePath)) {
      throw new Error('Source file not found for waveform inspection.');
    }
    const startSec = Math.max(0, Number(args.startSec ?? 0));
    const durationSec = Math.max(0.1, Math.min(300, Number(args.durationSec ?? 10)));
    const width = Math.max(200, Math.min(1600, Math.round(Number(args.width ?? 800))));
    const height = Math.max(80, Math.min(480, Math.round(Number(args.height ?? 180))));
    const { stdout } = await execFileAsync(
      'ffmpeg',
      ['-v', 'error', '-ss', startSec.toFixed(3), '-t', durationSec.toFixed(3), '-i', filePath, '-vn', '-ac', '1', '-ar', '16000', '-f', 's16le', 'pipe:1'],
      { encoding: 'buffer', maxBuffer: 32 * 1024 * 1024, timeout: 25_000 }
    );
    const totalSamples = Math.floor(stdout.length / 2);
    if (totalSamples === 0) throw new Error('Audio interval produced zero PCM samples.');
    const bins = Math.min(width, totalSamples);
    const step = Math.max(1, Math.floor(totalSamples / bins));
    const rgba = new Uint8Array(width * height * 4);
    for (let i = 0; i < width * height; i++) {
      rgba[i * 4] = 9;
      rgba[i * 4 + 1] = 13;
      rgba[i * 4 + 2] = 22;
      rgba[i * 4 + 3] = 255;
    }
    let globalPeak = 0;
    let sqSum = 0;
    for (let b = 0; b < bins; b++) {
      let pk = 0;
      for (let s = b * step; s < Math.min(totalSamples, (b + 1) * step); s++) {
        const v = stdout.readInt16LE(s * 2) / 32768;
        const a = Math.abs(v);
        if (a > pk) pk = a;
        sqSum += v * v;
      }
      if (pk > globalPeak) globalPeak = pk;
      const x = Math.floor((b * width) / bins);
      const half = Math.max(1, Math.floor(pk * (height * 0.44)));
      const cy = Math.floor(height / 2);
      for (let y = Math.max(0, cy - half); y < Math.min(height, cy + half); y++) {
        const idx = (y * width + x) * 4;
        rgba[idx] = 34;
        rgba[idx + 1] = 211;
        rgba[idx + 2] = 238;
        rgba[idx + 3] = 255;
      }
    }
    const rms = Math.sqrt(sqSum / totalSamples);
    const png = encodeRgbaToPng(width, height, rgba);
    return {
      handled: true,
      result: {
        ok: true,
        filePath,
        startSec,
        durationSec,
        width,
        height,
        peakLinear: Math.round(globalPeak * 10000) / 10000,
        peakDb: globalPeak > 1e-6 ? Math.round(20 * Math.log10(globalPeak) * 100) / 100 : -96,
        rmsDb: rms > 1e-6 ? Math.round(20 * Math.log10(rms) * 100) / 100 : -96,
        __mcpImagePngBase64: png.toString('base64'),
        __mcpImageMime: 'image/png',
      },
    };
  }

  // 4. Paginated Timeline Reader
  if (name === 'tcapcut_timeline_page') {
    const project = ctx.requireProject(args.projectId);
    const trackId = typeof args.trackId === 'string' ? args.trackId : undefined;
    const offset = Math.max(0, Math.round(Number(args.offset ?? 0)));
    const limit = Math.max(1, Math.min(200, Math.round(Number(args.limit ?? 40))));
    const all = Object.values(project.clips)
      .filter((c) => (!trackId ? true : c.trackId === trackId))
      .sort((a, b) => a.timelineStartUs - b.timelineStartUs);
    const page = all.slice(offset, offset + limit);
    const nextOffset = offset + page.length < all.length ? offset + page.length : null;
    return {
      handled: true,
      result: {
        ok: true,
        projectId: project.id,
        name: project.name,
        revision: projectRevision(project),
        totalClips: all.length,
        offset,
        limit,
        nextOffset,
        hasMore: nextOffset !== null,
        tracks: project.tracks,
        clips: page,
      },
    };
  }

  // 5. Atomic Batch Edit (Node parity with Rust)
  if (name === 'tcapcut_batch_edit') {
    const project = ctx.requireProject(args.projectId);
    const prevRev = assertExpectedRevision(project, args);
    const ops = Array.isArray(args.operations) ? (args.operations as Array<Record<string, unknown>>) : [];
    if (ops.length === 0) throw new Error('operations array must contain at least 1 operation.');
    const next = structuredClone(project);
    const results: Array<Record<string, unknown>> = [];

    for (let i = 0; i < ops.length; i++) {
      const item = ops[i]!;
      const op = String(item.op ?? item.type ?? '');
      const p = (item.params && typeof item.params === 'object' ? item.params : item) as Record<string, unknown>;
      if (op === 'add_text' || op === 'tcapcut_add_text_clip') {
        const text = String(p.text ?? '').trim();
        if (!text) throw new Error(`Batch op #${i} (${op}): missing text`);
        const track = next.tracks.find((t) => t.type === 'text') ?? next.tracks[0]!;
        const cid = `txt_${Date.now()}_${i}`;
        const durUs = Math.max(200_000, Math.round(Number(p.durationSec ?? 3) * US_PER_SEC));
        next.clips[cid] = {
          id: cid,
          trackId: track.id,
          assetId: null,
          kind: 'text',
          name: text.slice(0, 48),
          timelineStartUs: Math.round(Math.max(0, Number(p.startSec ?? 0)) * US_PER_SEC),
          durationUs: durUs,
          sourceStartUs: 0,
          sourceDurationUs: durUs,
          locked: false,
          disabled: false,
          transform: { ...createDefaultTransform(), x: Number(p.x ?? 0), y: Number(p.y ?? 0.25) },
          colorGrade: createDefaultColorGrade(),
          chromaKey: createDefaultChromaKey(),
          mask: createDefaultMask(),
          speed: createDefaultSpeed(),
          audio: createDefaultAudioState(),
          keyframes: {},
          effects: [],
          aiMattingEnabled: false,
          autoReframeEnabled: false,
          text: {
            ...createDefaultTextStyle(text),
            fontSize: Number(p.fontSize ?? 56),
            fontWeight: 800,
            color: String(p.color ?? '#ffffff'),
          },
        };
        results.push({ op, clipId: cid });
      } else if (op === 'delete_clip' || op === 'tcapcut_delete_clip') {
        const cid = String(p.clipId ?? '');
        if (!next.clips[cid]) throw new Error(`Batch op #${i} (${op}): clip "${cid}" not found`);
        delete next.clips[cid];
        results.push({ op, deletedClipId: cid });
      } else if (op === 'update_clip' || op === 'tcapcut_update_clip') {
        const cid = String(p.clipId ?? '');
        const clip = next.clips[cid];
        if (!clip) throw new Error(`Batch op #${i} (${op}): clip "${cid}" not found`);
        if (typeof p.startSec === 'number') clip.timelineStartUs = Math.round(Math.max(0, p.startSec) * US_PER_SEC);
        if (typeof p.durationSec === 'number') clip.durationUs = Math.max(100_000, Math.round(p.durationSec * US_PER_SEC));
        if (p.transform && typeof p.transform === 'object') Object.assign(clip.transform, p.transform);
        if (p.colorGrade && typeof p.colorGrade === 'object') Object.assign(clip.colorGrade, p.colorGrade);
        if (p.speed && typeof p.speed === 'object') Object.assign(clip.speed, p.speed);
        results.push({ op, clipId: cid });
      } else if (op === 'add_marker') {
        const mid = `mk_${Date.now()}_${i}`;
        next.markers.push({
          id: mid,
          timeUs: Math.round(Math.max(0, Number(p.timeSec ?? 0)) * US_PER_SEC),
          label: String(p.label ?? 'Marker'),
          color: String(p.color ?? '#22d3ee'),
          kind: 'user',
        });
        results.push({ op, markerId: mid });
      } else {
        throw new Error(`Batch op #${i}: unsupported op "${op}"`);
      }
    }

    const label = typeof args.label === 'string' && args.label.trim() ? args.label.trim() : 'MCP Batch Edit';
    const saved = ctx.commitProject(project.id, label, next, client);
    return {
      handled: true,
      result: {
        ok: true,
        projectId: project.id,
        previousRevision: prevRev,
        revision: projectRevision(saved),
        appliedCount: results.length,
        results,
      },
    };
  }

  // 6. History Undo / Redo
  if (name === 'tcapcut_history_undo') {
    const project = ctx.requireProject(args.projectId);
    const res = ctx.opts.db.undo(project.id);
    if (res.undoneLabel) ctx.opts.onProjectMutated?.(project.id, res.project, 'MCP Undo', client);
    return {
      handled: true,
      result: {
        ok: true,
        undone: Boolean(res.undoneLabel),
        undoneLabel: res.undoneLabel,
        projectId: project.id,
        revision: projectRevision(res.project),
      },
    };
  }

  if (name === 'tcapcut_history_redo') {
    const project = ctx.requireProject(args.projectId);
    const res = ctx.opts.db.redo(project.id);
    if (res.redoneLabel) ctx.opts.onProjectMutated?.(project.id, res.project, 'MCP Redo', client);
    return {
      handled: true,
      result: {
        ok: true,
        redone: Boolean(res.redoneLabel),
        redoneLabel: res.redoneLabel,
        projectId: project.id,
        revision: projectRevision(res.project),
      },
    };
  }

  // 7. Motion Graphics Recipe DSL (Guide, Generate, Contact Sheet)
  if (name === 'tcapcut_motion_guide') {
    return {
      handled: true,
      result: getMotionGuide(typeof args.builtinId === 'string' ? args.builtinId : undefined),
    };
  }

  if (name === 'tcapcut_motion_generate') {
    const project = ctx.requireProject(args.projectId);
    assertExpectedRevision(project, args);
    const motionDir = path.join(ctx.opts.dataDir, 'motion-recipes');
    const created = createMotionClipInProject(project, motionDir, {
      builtinId: typeof args.builtinId === 'string' ? args.builtinId : undefined,
      recipe: args.recipe,
      textOverrides: (args.textOverrides as Record<string, unknown> | undefined) ?? undefined,
      startSec: typeof args.startSec === 'number' ? args.startSec : 0,
      durationSec: typeof args.durationSec === 'number' ? args.durationSec : undefined,
    });
    const saved = ctx.commitProject(project.id, `MCP Motion Graphic: ${created.recipe.name}`, created.project, client);
    return {
      handled: true,
      result: {
        ok: true,
        projectId: project.id,
        revision: projectRevision(saved),
        clipId: created.clip.id,
        recipePath: created.recipePath,
        name: created.recipe.name,
        durationSec: created.recipe.durationSec,
      },
    };
  }

  if (name === 'tcapcut_motion_contact_sheet') {
    let recipe: MotionRecipe | undefined;
    if (args.recipe && typeof args.recipe === 'object') {
      recipe = args.recipe as MotionRecipe;
    } else if (typeof args.builtinId === 'string' && BUILTIN_MOTION_RECIPES[args.builtinId]) {
      recipe = BUILTIN_MOTION_RECIPES[args.builtinId];
    } else if (args.projectId && typeof args.clipId === 'string') {
      const project = ctx.requireProject(args.projectId);
      const clip = project.clips[args.clipId];
      if (!clip || clip.kind !== 'motion' || !clip.motion?.recipe) {
        throw new Error(`Motion clip "${args.clipId}" not found.`);
      }
      recipe = clip.motion.recipe as MotionRecipe;
    }
    if (!recipe) {
      throw new Error('Provide recipe, builtinId, or projectId + clipId.');
    }
    const sheet = renderMotionContactSheetPng(recipe, {
      frames: typeof args.frames === 'number' ? args.frames : 6,
      cellWidth: typeof args.cellWidth === 'number' ? args.cellWidth : 320,
    });
    return {
      handled: true,
      result: {
        ok: true,
        recipeName: recipe.name,
        width: sheet.width,
        height: sheet.height,
        timestamps: sheet.timestamps,
        sceneDurationSec: sheet.sceneDurationSec,
        __mcpImagePngBase64: sheet.png.toString('base64'),
        __mcpImageMime: 'image/png',
      },
    };
  }

  // 8. Subject Stroke, 3D Retouch, Bezier Mask (Node parity)
  if (name === 'tcapcut_set_subject_stroke') {
    const project = ctx.requireProject(args.projectId);
    assertExpectedRevision(project, args);
    const cid = String(args.clipId ?? '');
    const next = structuredClone(project);
    const clip = next.clips[cid];
    if (!clip) throw new Error(`Clip "${cid}" not found.`);
    const enabled = args.enabled !== false;
    clip.subjectStroke = {
      ...createDefaultSubjectStroke(),
      ...(clip.subjectStroke ?? {}),
      enabled,
      color: typeof args.color === 'string' ? args.color : clip.subjectStroke?.color ?? '#ffffff',
      width: typeof args.width === 'number'
        ? Math.max(1, Math.min(48, args.width))
        : typeof args.widthPx === 'number'
          ? Math.max(1, Math.min(48, args.widthPx))
          : clip.subjectStroke?.width ?? 8,
      style: (args.style as 'solid' | 'dashed' | 'glow') ?? clip.subjectStroke?.style ?? 'solid',
      opacity: typeof args.opacity === 'number' ? Math.max(0, Math.min(1, args.opacity)) : clip.subjectStroke?.opacity ?? 1,
    };
    if (enabled) clip.aiMattingEnabled = true;
    const saved = ctx.commitProject(project.id, 'MCP Set Subject Stroke', next, client);
    return { handled: true, result: { ok: true, projectId: project.id, revision: projectRevision(saved), clipId: cid, subjectStroke: clip.subjectStroke } };
  }

  if (name === 'tcapcut_set_retouch') {
    const project = ctx.requireProject(args.projectId);
    assertExpectedRevision(project, args);
    const cid = String(args.clipId ?? '');
    const next = structuredClone(project);
    const clip = next.clips[cid];
    if (!clip) throw new Error(`Clip "${cid}" not found.`);
    const cur = { ...createDefaultRetouch(), ...(clip.retouch ?? {}) };
    const rawSmooth = typeof args.smoothSkin === 'number' ? args.smoothSkin : typeof args.smooth === 'number' ? args.smooth : undefined;
    if (typeof rawSmooth === 'number') cur.smoothSkin = Math.max(0, Math.min(1, rawSmooth));
    const numKeys = [
      'brighten', 'glow', 'teethWhiten', 'eyeBrighten', 'eyeEnlarge',
      'faceSlim', 'jawSlim', 'noseSlim', 'lipIntensity', 'blushIntensity', 'contour', 'bodySlim', 'legLengthen',
    ] as const;
    for (const k of numKeys) {
      if (typeof args[k] === 'number') {
        (cur as Record<string, unknown>)[k] = Math.max(0, Math.min(1, args[k] as number));
      }
    }
    if (args.enabled === false) {
      cur.smoothSkin = 0;
      cur.brighten = 0;
      cur.glow = 0;
      for (const k of numKeys) (cur as Record<string, unknown>)[k] = 0;
    }
    if (typeof args.lipColor === 'string') cur.lipColor = args.lipColor;
    if (typeof args.blushColor === 'string') cur.blushColor = args.blushColor;
    clip.retouch = cur;
    const saved = ctx.commitProject(project.id, 'MCP Set 3D Retouch', next, client);
    return { handled: true, result: { ok: true, projectId: project.id, revision: projectRevision(saved), clipId: cid, retouch: cur } };
  }

  if (name === 'tcapcut_set_bezier_mask') {
    const project = ctx.requireProject(args.projectId);
    assertExpectedRevision(project, args);
    const cid = String(args.clipId ?? '');
    const next = structuredClone(project);
    const clip = next.clips[cid];
    if (!clip) throw new Error(`Clip "${cid}" not found.`);
    const enabled = args.enabled !== false;
    clip.mask = {
      ...clip.mask,
      shape: enabled ? 'bezier' : 'none',
      bezierPoints: Array.isArray(args.bezierPoints) ? (args.bezierPoints as BezierMaskPoint[]) : clip.mask.bezierPoints,
      bezierKeyframes: Array.isArray(args.bezierKeyframes) ? (args.bezierKeyframes as BezierMaskKeyframe[]) : clip.mask.bezierKeyframes,
      bezierClosed: typeof args.bezierClosed === 'boolean' ? args.bezierClosed : clip.mask.bezierClosed ?? true,
      feather: typeof args.feather === 'number' ? Math.max(0, Math.min(0.5, args.feather)) : clip.mask.feather,
      expand: typeof args.expand === 'number' ? Math.max(-0.5, Math.min(0.5, args.expand)) : clip.mask.expand ?? 0,
      inverted: typeof args.inverted === 'boolean' ? args.inverted : clip.mask.inverted,
    };
    const saved = ctx.commitProject(project.id, 'MCP Set Bezier Mask', next, client);
    return { handled: true, result: { ok: true, projectId: project.id, revision: projectRevision(saved), clipId: cid, mask: clip.mask } };
  }

  // 9. Creator Edit Ops: Compound Clip, Paste Attributes, Random Zoom, Freeze Frame, Restore Auto-Edit
  if (name === 'tcapcut_compound_clip') {
    const project = ctx.requireProject(args.projectId);
    assertExpectedRevision(project, args);
    const action = String(args.action ?? 'create');
    if (action === 'expand') {
      const res = expandCompoundClip(project, String(args.compoundClipId ?? ''));
      const saved = ctx.commitProject(project.id, 'MCP Expand Compound Clip', res.project, client);
      return { handled: true, result: { ok: true, action: 'expand', projectId: project.id, revision: projectRevision(saved), restoredClipIds: res.restoredClipIds } };
    }
    const clipIds = Array.isArray(args.clipIds) ? args.clipIds.map(String) : [];
    const res = createCompoundClip(project, clipIds, typeof args.name === 'string' ? args.name : 'Compound Clip');
    const saved = ctx.commitProject(project.id, `MCP Compound Clip: ${res.compoundClip.name}`, res.project, client);
    return {
      handled: true,
      result: { ok: true, action: 'create', projectId: project.id, revision: projectRevision(saved), compoundClipId: res.compoundClip.id, nestedId: res.nestedId },
    };
  }

  if (name === 'tcapcut_paste_attributes') {
    const project = ctx.requireProject(args.projectId);
    assertExpectedRevision(project, args);
    const res = pasteClipAttributes(
      project,
      String(args.sourceClipId ?? ''),
      Array.isArray(args.targetClipIds) ? args.targetClipIds.map(String) : [],
      Array.isArray(args.attributes) ? (args.attributes as PasteAttributeKey[]) : []
    );
    const saved = ctx.commitProject(project.id, 'MCP Paste Attributes', res.project, client);
    return {
      handled: true,
      result: { ok: true, projectId: project.id, revision: projectRevision(saved), updatedClipIds: res.updatedClipIds, copiedAttributes: res.copiedAttributes },
    };
  }

  if (name === 'tcapcut_random_zoom') {
    const project = ctx.requireProject(args.projectId);
    assertExpectedRevision(project, args);
    const res = applyRandomZoomToClips(project, {
      clipIds: Array.isArray(args.clipIds) ? args.clipIds.map(String) : undefined,
      minScale: typeof args.minScale === 'number' ? args.minScale : undefined,
      maxScale: typeof args.maxScale === 'number' ? args.maxScale : undefined,
      seed: typeof args.seed === 'number' ? args.seed : undefined,
      mode: args.mode as 'zoom_in' | 'zoom_out' | 'alternate' | 'random' | undefined,
    });
    const saved = ctx.commitProject(project.id, 'MCP Random Zoom', res.project, client);
    return { handled: true, result: { ok: true, projectId: project.id, revision: projectRevision(saved), updatedClipIds: res.updatedClipIds } };
  }

  if (name === 'tcapcut_freeze_frame') {
    const project = ctx.requireProject(args.projectId);
    assertExpectedRevision(project, args);
    const res = await createFreezeFrameClip(
      project,
      String(args.clipId ?? ''),
      Number(args.timeSec ?? 0),
      Number(args.holdDurationSec ?? 2),
      ctx.mediaDir,
      ctx.registerMediaFile
    );
    const saved = ctx.commitProject(project.id, 'MCP Freeze Frame', res.project, client);
    return {
      handled: true,
      result: { ok: true, projectId: project.id, revision: projectRevision(saved), freezeClipId: res.freezeClip.id, assetId: res.asset.id, imagePath: res.imagePath },
    };
  }

  if (name === 'tcapcut_restore_auto_edit') {
    const project = ctx.requireProject(args.projectId);
    const action = String(args.action ?? 'list');
    if (action === 'list') {
      const batches = (project.autoEditHistory ?? []).map((b) => ({
        id: b.id,
        createdAt: b.createdAt,
        savedDurationSec: b.savedDurationSec,
        cuts: b.cuts,
      }));
      return { handled: true, result: { ok: true, projectId: project.id, batchCount: batches.length, batches } };
    }
    const res = restoreAutoEditCuts(project, {
      batchId: typeof args.batchId === 'string' ? args.batchId : undefined,
      cutIds: Array.isArray(args.cutIds) ? args.cutIds.map(String) : undefined,
    });
    const saved = ctx.commitProject(project.id, 'MCP Restore Auto-Edit Cuts', res.project, client);
    return {
      handled: true,
      result: { ok: true, projectId: project.id, revision: projectRevision(saved), batchId: res.batchId, restoredCount: res.restoredCount, remainingActiveCuts: res.remainingActiveCuts },
    };
  }

  // 10. Hardsub Subtitle OCR Extractor
  if (name === 'tcapcut_ocr_subtitles') {
    let sourcePath = typeof args.filePath === 'string' ? args.filePath : '';
    let project: Project | null = null;
    let targetClip: Clip | undefined;
    if (args.projectId) {
      project = ctx.requireProject(args.projectId);
      targetClip = typeof args.clipId === 'string'
        ? project.clips[args.clipId]
        : Object.values(project.clips).find((c) => c.kind === 'video' && !c.disabled);
      if (!sourcePath && targetClip?.assetId) {
        sourcePath = project.assets[targetClip.assetId]?.sourcePath ?? '';
      }
    }
    if (!sourcePath) throw new Error('Provide filePath or projectId (+ clipId).');

    const ocr = await runVisionOcrSubtitles(sourcePath, ctx.opts.projectRoot, ctx.modelsDir, {
      languages: Array.isArray(args.languages) ? args.languages.map(String) : undefined,
      region: args.region as 'bottom' | 'top' | 'full' | undefined,
      sampleFps: typeof args.sampleFps === 'number' ? args.sampleFps : 2,
    });

    const insertedClipIds: string[] = [];
    if (project && args.insertTextClips !== false && ocr.lines.length > 0) {
      const next = structuredClone(project);
      const textTrack = next.tracks.find((t) => t.type === 'text') ?? next.tracks[0]!;
      const originUs = targetClip?.timelineStartUs ?? 0;
      ocr.lines.forEach((line, idx) => {
        const cid = `ocr_${Date.now()}_${idx}`;
        const stUs = originUs + Math.round(line.startSec * US_PER_SEC);
        const durUs = Math.max(250_000, Math.round((line.endSec - line.startSec) * US_PER_SEC));
        next.clips[cid] = {
          id: cid,
          trackId: textTrack.id,
          assetId: null,
          kind: 'text',
          name: line.text.slice(0, 36),
          timelineStartUs: stUs,
          durationUs: durUs,
          sourceStartUs: 0,
          sourceDurationUs: durUs,
          locked: false,
          disabled: false,
          transform: { ...createDefaultTransform(), y: 0.36 },
          colorGrade: createDefaultColorGrade(),
          chromaKey: createDefaultChromaKey(),
          mask: createDefaultMask(),
          speed: createDefaultSpeed(),
          audio: createDefaultAudioState(),
          keyframes: {},
          effects: [],
          aiMattingEnabled: false,
          autoReframeEnabled: false,
          text: {
            ...createDefaultTextStyle(line.text),
            fontSize: 48,
            fontWeight: 700,
            backgroundColor: 'rgba(9,13,22,0.7)',
            animationIn: 'fade',
          },
        };
        insertedClipIds.push(cid);
      });
      ctx.commitProject(project.id, `MCP OCR Subtitles (${ocr.lines.length} lines)`, next, client);
    }

    return {
      handled: true,
      result: { ok: true, engine: ocr.engine, lineCount: ocr.lines.length, lines: ocr.lines, insertedClipIds },
    };
  }

  // 11. Interactive Object Cutout & Mask Tracking
  if (name === 'tcapcut_segment_object') {
    const project = ctx.requireProject(args.projectId);
    const cid = String(args.clipId ?? '');
    const clip = project.clips[cid];
    if (!clip || !clip.assetId || !project.assets[clip.assetId]) {
      throw new Error(`Video/image clip "${cid}" with valid media asset not found.`);
    }
    const asset = project.assets[clip.assetId]!;
    const outMask = path.join(ctx.cacheDir, 'masks', `obj_${cid}_${Date.now()}.mp4`);
    const points = Array.isArray(args.points)
      ? (args.points as Array<{ x: number; y: number; positive?: boolean }>)
      : [{ x: 0.5, y: 0.5, positive: true }];
    const seg = await runInteractiveObjectSegment(
      asset.sourcePath,
      outMask,
      points,
      Number(args.timeSec ?? 0),
      ctx.opts.projectRoot,
      ctx.modelsDir
    );
    const next = structuredClone(project);
    next.clips[cid]!.aiMattingEnabled = true;
    next.clips[cid]!.customObjectMaskPath = seg.maskPath;
    next.assets[asset.id]!.objectMaskPath = seg.maskPath;
    if (args.enableSubjectStroke === true) {
      next.clips[cid]!.subjectStroke = {
        ...createDefaultSubjectStroke(),
        enabled: true,
        color: typeof args.strokeColor === 'string' ? args.strokeColor : '#ffffff',
      };
    }
    const saved = ctx.commitProject(project.id, 'MCP Interactive Object Segment', next, client);
    return {
      handled: true,
      result: { ok: true, projectId: project.id, revision: projectRevision(saved), clipId: cid, ...seg },
    };
  }

  // 12. Auto-Film Dubbing & Subtitle Pipeline
  if (name === 'tcapcut_auto_film_dub') {
    const project = ctx.requireProject(args.projectId);
    const runTask = async () => {
      const res = await runAutoFilmDubPipeline(
        project,
        {
          clipId: typeof args.clipId === 'string' ? args.clipId : undefined,
          sourceMode: args.sourceMode as 'ocr' | 'asr' | 'script' | undefined,
          targetLanguage: typeof args.targetLanguage === 'string' ? args.targetLanguage : 'vi',
          voice: typeof args.voice === 'string' ? args.voice : 'Linh',
          scriptLines: Array.isArray(args.scriptLines)
            ? (args.scriptLines as Array<{ startSec: number; endSec?: number; text: string; speaker?: string }>)
            : undefined,
          preserveBgm: args.preserveBgm !== false,
          bgmDuckDb: typeof args.bgmDuckDb === 'number' ? args.bgmDuckDb : -10,
          addCaptions: args.addCaptions !== false,
        },
        {
          dataDir: ctx.opts.dataDir,
          tempDir: ctx.tempDir,
          modelsDir: ctx.modelsDir,
          projectRoot: ctx.opts.projectRoot,
        },
        ctx.registerMediaFile
      );
      const saved = ctx.commitProject(project.id, `MCP Auto-Film Dub (${res.lineCount} lines)`, res.project, client);
      return {
        ok: true,
        projectId: project.id,
        revision: projectRevision(saved),
        lineCount: res.lineCount,
        stemsSeparated: res.stemsSeparated,
        bgmClipId: res.bgmClipId,
        dubClipIds: res.dubClipIds,
        captionClipIds: res.captionClipIds,
      };
    };
    if (args.async === true) {
      const snap = ctx.asyncJobs.start(name, client, () => runTask());
      return { handled: true, result: { ok: true, async: true, jobId: snap.jobId, status: snap.status, job: snap } };
    }
    return { handled: true, result: await runTask() };
  }

  // 13. Multi-Speaker Dialogue Local TTS
  if (name === 'tcapcut_dialogue_tts') {
    const project = ctx.requireProject(args.projectId);
    const outDir = path.join(ctx.opts.dataDir, 'generated-audio', 'dialogue');
    const res = await generateMultiSpeakerDialogue(
      project,
      String(args.script ?? ''),
      outDir,
      ctx.registerMediaFile,
      {
        speakerVoices: (args.speakerVoices as Record<string, { voice?: string; pitchSemitones?: number; rateWpm?: number }> | undefined) ?? undefined,
        startSec: typeof args.startSec === 'number' ? args.startSec : 0,
        gapSec: typeof args.gapSec === 'number' ? args.gapSec : 0.25,
        addCaptions: args.addCaptions !== false,
      }
    );
    const saved = ctx.commitProject(project.id, `MCP Dialogue TTS (${res.turnCount} turns)`, res.project, client);
    return {
      handled: true,
      result: { ok: true, projectId: project.id, revision: projectRevision(saved), turnCount: res.turnCount, totalDurationSec: res.totalDurationSec, clipIds: res.clipIds },
    };
  }

  // 14. GPU Metal Block-Motion Optical Flow Slow-Mo
  if (name === 'tcapcut_optical_flow_slowmo') {
    const project = ctx.requireProject(args.projectId);
    const cid = String(args.clipId ?? '');
    const clip = project.clips[cid];
    if (!clip || !clip.assetId || !project.assets[clip.assetId]) {
      throw new Error(`Video clip "${cid}" not found.`);
    }
    const asset = project.assets[clip.assetId]!;
    const rate = Math.max(0.2, Math.min(0.75, Number(args.rate ?? 0.5)));
    const mode = args.mode === 'frame_blend' ? 'frame_blend' : 'optical_flow';
    const targetFps = Math.max(24, Math.min(120, Math.round(Number(args.targetFps ?? 60))));
    const prerenderFile = args.prerenderFile !== false;

    const runTask = async () => {
      const next = structuredClone(project);
      const target = next.clips[cid]!;
      target.speed.mode = 'uniform';
      target.speed.rate = rate;
      target.speed.smoothMode = mode;

      let flowInfo: Record<string, unknown> = { engine: 'realtime-metadata', outputPath: null };
      if (prerenderFile) {
        const outPath = path.join(ctx.cacheDir, 'optical-flow', `slowmo_${cid}_${Math.round(rate * 100)}_${Date.now()}.mp4`);
        const rendered = await runOpticalFlowSlowMo(
          asset.sourcePath,
          outPath,
          { rate, mode, targetFps },
          ctx.opts.projectRoot,
          ctx.modelsDir
        );
        const slowAsset = await ctx.registerMediaFile(rendered.outputPath, 'slowmo', `${clip.name} (${rate}x ${mode})`);
        next.assets[slowAsset.id] = slowAsset;
        target.assetId = slowAsset.id;
        target.sourceStartUs = 0;
        target.sourceDurationUs = slowAsset.durationUs;
        target.durationUs = slowAsset.durationUs;
        target.speed.rate = 1; // already baked smoothly into slowAsset
        flowInfo = rendered;
      } else {
        target.durationUs = Math.round(target.sourceDurationUs / rate);
      }
      const saved = ctx.commitProject(project.id, `MCP Optical Flow ${rate}x (${mode})`, next, client);
      return {
        ok: true,
        projectId: project.id,
        revision: projectRevision(saved),
        clipId: cid,
        rate,
        mode,
        targetFps,
        prerenderFile,
        ...flowInfo,
      };
    };

    if (args.async === true) {
      const snap = ctx.asyncJobs.start(name, client, () => runTask());
      return { handled: true, result: { ok: true, async: true, jobId: snap.jobId, status: snap.status, job: snap } };
    }
    return { handled: true, result: await runTask() };
  }

  // 15. Node fallbacks for Rust-native tools (when TS MCP runs standalone in unit tests)
  if (name === 'tcapcut_separate_stems') {
    let sourcePath = typeof args.filePath === 'string' ? args.filePath : '';
    if (!sourcePath && args.projectId && typeof args.assetId === 'string') {
      const p = ctx.requireProject(args.projectId);
      sourcePath = p.assets[args.assetId]?.sourcePath ?? '';
    }
    const stems = await separateStemsNode(sourcePath, path.join(ctx.opts.dataDir, 'stems'));
    return { handled: true, result: { ok: true, stems } };
  }

  if (name === 'tcapcut_local_tts') {
    const outPath = path.join(ctx.opts.dataDir, 'generated-audio', 'tts', `tts_${Date.now()}.wav`);
    const tts = await synthesizeOfflineSpeechWav(String(args.text ?? ''), outPath, {
      voice: typeof args.voice === 'string' ? args.voice : undefined,
      rateWpm: typeof args.rateWpm === 'number' ? args.rateWpm : undefined,
      pitchSemitones: typeof args.pitchSemitones === 'number' ? args.pitchSemitones : undefined,
    });
    return { handled: true, result: { ok: true, tts } };
  }

  return { handled: false };
}
