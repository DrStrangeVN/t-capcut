// language: TypeScript, file: packages/engine/src/mcp/handlers-v12.ts, runtime: Node.js 22+, target: T-CapCut Engine v12
import fs from 'node:fs';
import path from 'node:path';
import type {
  FavoriteCategory,
  FootageCutRange,
  Project,
  RecapPlanRecord,
  RecapTemplateMode,
  VoiceStudioEngineId,
} from '@t-capcut/schema';
import {
  assembleRecap7ActTimeline,
  buildRecap7ActPlan,
} from '../ai-recap-v12.js';
import {
  exportProjectArchiveZip,
  importProjectArchiveZip,
} from '../export-cache-v12.js';
import {
  FootageCutJobManager,
  addFootageCutsToProject,
  fetchYouTubeHeatmap,
  searchYouTubeFootage,
} from '../footage-finder.js';
import { analyzeAudio22RhythmFormulas } from '../rhythm-ota-v12.js';
import {
  VOICE_STUDIO_VOICES,
  createClonedVoiceProfile,
  generateTimelineTextToSpeech,
  insertVoiceStudioClipIntoProject,
  listVoiceStudioEngines,
  synthesizeVoiceStudio,
} from '../voice-studio-v12.js';
import type { McpToolContext } from './types.js';

export async function handleV12McpTool(
  ctx: McpToolContext,
  name: string,
  args: Record<string, unknown>,
  client: string
): Promise<{ handled: boolean; result?: unknown }> {
  // 1. YouTube Footage Search
  if (name === 'tcapcut_footage_search') {
    const query = String(args.query ?? '').trim();
    if (!query) throw new Error('Missing required parameter: query');
    const filter = args.filter === 'short' || args.filter === 'long' ? args.filter : 'all';
    const limit = typeof args.limit === 'number' ? args.limit : 10;
    const page = typeof args.page === 'number' ? args.page : 1;
    const res = await searchYouTubeFootage({ query, filter, limit, page });
    return { handled: true, result: { ok: true, ...res } };
  }

  // 2. YouTube Most-Replayed Heatmap
  if (name === 'tcapcut_footage_heatmap') {
    const videoIdOrUrl = String(args.videoId ?? args.url ?? '').trim();
    if (!videoIdOrUrl) throw new Error('Missing required parameter: videoId or url');
    const heatmap = await fetchYouTubeHeatmap(videoIdOrUrl, ctx.cacheDir, {
      forceRefresh: args.forceRefresh === true,
    });
    return { handled: true, result: { ok: true, heatmap } };
  }

  // 3. Batch Partial-Section Cut & Import to Timeline
  if (name === 'tcapcut_footage_cut_import') {
    const videoUrl = String(args.videoUrl ?? args.url ?? '').trim();
    const localSourcePath = typeof args.localSourcePath === 'string' ? args.localSourcePath.trim() : undefined;
    if (!videoUrl && !localSourcePath) {
      throw new Error('Provide videoUrl or localSourcePath');
    }
    const rangesRaw = Array.isArray(args.ranges) ? args.ranges : [];
    const ranges: FootageCutRange[] = rangesRaw.map((r, idx) => {
      const obj = r as Record<string, unknown>;
      return {
        id: typeof obj.id === 'string' && obj.id ? obj.id : `cut_${idx + 1}`,
        startSec: Number(obj.startSec ?? 0),
        endSec: Number(obj.endSec ?? 5),
        label: typeof obj.label === 'string' ? obj.label : undefined,
        qualityHeight: typeof obj.qualityHeight === 'number' ? obj.qualityHeight : undefined,
      };
    });
    if (ranges.length === 0) throw new Error('ranges must contain at least one {startSec, endSec} entry');

    const runWork = async () => {
      const mgr = new FootageCutJobManager(path.join(ctx.mediaDir, 'footage-cuts'));
      const job = mgr.startCutJob({
        videoUrl,
        videoTitle: typeof args.videoTitle === 'string' ? args.videoTitle : undefined,
        localSourcePath,
        ranges,
        defaultQualityHeight: typeof args.qualityHeight === 'number' ? args.qualityHeight : 1080,
      });

      // Wait for job completion
      const finished = await new Promise<typeof job>((resolve) => {
        const current = mgr.getJob(job.id);
        if (current && (current.status === 'done' || current.status === 'error' || current.status === 'cancelled')) {
          resolve(current);
          return;
        }
        const unsub = mgr.subscribe(job.id, (ev, data) => {
          if (ev === 'done' || ev === 'error' || ev === 'cancelled') {
            unsub();
            resolve(data as typeof job);
          }
        });
      });

      if (finished.status !== 'done' || finished.cuts.length === 0) {
        throw new Error(finished.error || 'Footage cut failed with no output cuts');
      }

      let targetProject: Project | null = null;
      if (typeof args.projectId === 'string' && args.projectId.trim()) {
        targetProject = ctx.requireProject(args.projectId);
      } else if (args.createNewProject === true) {
        const pid = `proj_ftg_${Date.now().toString(36)}`;
        targetProject = ctx.opts.db.createProject(pid, String(args.projectName || finished.videoTitle || 'Footage Edit'));
      }

      if (targetProject) {
        const added = await addFootageCutsToProject(targetProject, finished.cuts, (a) => ctx.opts.onAssetRegistered?.(a));
        const saved = ctx.commitProject(targetProject.id, `MCP Footage Cut (+${added.addedClipIds.length})`, added.project, client);
        return {
          ok: true,
          projectId: saved.id,
          revision: saved.revision ?? 1,
          cutCount: finished.cuts.length,
          addedClipIds: added.addedClipIds,
          addedAssetIds: added.addedAssetIds,
          cuts: finished.cuts,
        };
      }

      return { ok: true, cutCount: finished.cuts.length, cuts: finished.cuts };
    };

    if (args.async === true) {
      const snap = ctx.asyncJobs.start(name, client, () => runWork());
      return { handled: true, result: { ok: true, async: true, jobId: snap.jobId, status: snap.status, pollTool: 'tcapcut_get_job_status', job: snap } };
    }
    return { handled: true, result: await runWork() };
  }

  // 4. Voice Studio Voices & Engines Catalog
  if (name === 'tcapcut_voice_studio_voices') {
    const engineFilter = typeof args.engine === 'string' ? args.engine.trim().toLowerCase() : '';
    const langFilter = typeof args.language === 'string' ? args.language.trim().toLowerCase() : '';
    const engines = listVoiceStudioEngines(ctx.opts.dataDir);
    const voices = VOICE_STUDIO_VOICES.filter((v) => {
      if (engineFilter && v.engine.toLowerCase() !== engineFilter) return false;
      if (langFilter && !v.language.toLowerCase().startsWith(langFilter)) return false;
      return true;
    });
    const clonedVoices = ctx.opts.db.listClonedVoices();
    return {
      handled: true,
      result: {
        ok: true,
        engines,
        voiceCount: voices.length,
        clonedVoiceCount: clonedVoices.length,
        voices,
        clonedVoices,
      },
    };
  }

  // 5. Voice Studio Pro Synthesize (supports <break time="0.5s" /> & Zero-Shot Clones)
  if (name === 'tcapcut_voice_studio_speak') {
    const text = String(args.text ?? '').trim();
    if (!text) throw new Error('Missing required parameter: text');
    const clonedVoice =
      typeof args.clonedVoiceId === 'string' && args.clonedVoiceId.trim()
        ? ctx.opts.db.getClonedVoice(args.clonedVoiceId.trim())
        : null;

    const synth = await synthesizeVoiceStudio(
      {
        text,
        engine: args.engine as VoiceStudioEngineId | undefined,
        voiceId: typeof args.voiceId === 'string' ? args.voiceId : undefined,
        clonedVoiceId: clonedVoice?.id,
        language: typeof args.language === 'string' ? args.language : 'vi',
        speed: typeof args.speed === 'number' ? args.speed : 1.0,
        pitchSemitones: typeof args.pitchSemitones === 'number' ? args.pitchSemitones : 0,
        pauseMs: typeof args.pauseMs === 'number' ? args.pauseMs : 200,
        stability: typeof args.stability === 'number' ? args.stability : 0.7,
        similarity: typeof args.similarity === 'number' ? args.similarity : 0.85,
        trimSilence: args.trimSilence !== false,
      },
      {
        outDir: path.join(ctx.opts.dataDir, 'generated-audio', 'voice-studio'),
        tempDir: ctx.tempDir,
        clonedVoice,
      }
    );

    const asset = await ctx.registerMediaFile(synth.audioPath, 'vs', `Voice · ${synth.voiceUsed}`);
    let projectId: string | undefined;
    let audioClipId: string | undefined;
    let captionClipId: string | undefined;
    if (typeof args.projectId === 'string' && args.projectId.trim()) {
      const project = ctx.requireProject(args.projectId);
      const ins = insertVoiceStudioClipIntoProject(project, asset, synth, {
        insertAtSec: typeof args.insertAtSec === 'number' ? args.insertAtSec : 0,
        insertCaptions: args.insertCaptions !== false,
      });
      const saved = ctx.commitProject(project.id, `MCP Voice Studio (${synth.voiceUsed})`, ins.project, client);
      projectId = saved.id;
      audioClipId = ins.audioClipId;
      captionClipId = ins.captionClipId;
    }

    return {
      handled: true,
      result: {
        ok: true,
        ...synth,
        assetId: asset.id,
        projectId,
        audioClipId,
        captionClipId,
      },
    };
  }

  // 6. Voice Clone Registry Manager (dual-mode: list=read_only, create=safe_control, delete=full)
  if (name === 'tcapcut_voice_clone_manage') {
    const action = typeof args.action === 'string' ? args.action.trim().toLowerCase() : 'list';
    if (action === 'list') {
      const voices = ctx.opts.db.listClonedVoices();
      return { handled: true, result: { ok: true, count: voices.length, voices } };
    }
    if (action === 'delete') {
      const voiceId = String(args.voiceId ?? args.id ?? '').trim();
      if (!voiceId) throw new Error('voiceId is required for action="delete"');
      const deleted = ctx.opts.db.deleteClonedVoice(voiceId);
      return { handled: true, result: { ok: deleted, voiceId } };
    }
    if (action === 'create') {
      const samplePath = typeof args.samplePath === 'string' ? args.samplePath.trim() : '';
      const audioBase64 = typeof args.audioBase64 === 'string' ? args.audioBase64.replace(/^data:audio\/[^;]+;base64,/, '') : '';
      let rawBuf: Buffer;
      let ext = '.wav';
      if (samplePath) {
        if (!fs.existsSync(samplePath)) throw new Error(`Sample file not found: ${samplePath}`);
        rawBuf = fs.readFileSync(samplePath);
        ext = path.extname(samplePath) || '.wav';
      } else if (audioBase64) {
        rawBuf = Buffer.from(audioBase64, 'base64');
        ext = typeof args.ext === 'string' ? args.ext : '.wav';
      } else {
        throw new Error('Provide samplePath or audioBase64 for action="create"');
      }
      const record = await createClonedVoiceProfile({
        dataDir: ctx.opts.dataDir,
        tempDir: ctx.tempDir,
        modelsDir: ctx.modelsDir,
        name: String(args.name ?? 'Cloned Voice'),
        engine: args.engine === 'audio8-int4' ? 'audio8-int4' : 'vieneu-v3',
        language: String(args.language ?? 'vi'),
        rawAudioBuffer: rawBuf,
        originalExt: ext,
        denoise: args.denoise !== false,
        referenceText: typeof args.referenceText === 'string' ? args.referenceText : undefined,
      });
      const saved = ctx.opts.db.saveClonedVoice(record);
      return { handled: true, result: { ok: true, voice: saved } };
    }
    throw new Error(`Unsupported action "${action}". Expected list | create | delete.`);
  }

  // 7. Timeline Text-to-Speech
  if (name === 'tcapcut_timeline_text_to_speech') {
    const project = ctx.requireProject(args.projectId);
    const clonedVoice =
      typeof args.clonedVoiceId === 'string' && args.clonedVoiceId.trim()
        ? ctx.opts.db.getClonedVoice(args.clonedVoiceId.trim())
        : null;
    const out = await generateTimelineTextToSpeech(project, {
      clipIds: Array.isArray(args.clipIds) ? args.clipIds.map(String) : undefined,
      engine: args.engine as VoiceStudioEngineId | undefined,
      voiceId: typeof args.voiceId === 'string' ? args.voiceId : undefined,
      clonedVoice,
      language: typeof args.language === 'string' ? args.language : 'vi',
      speed: typeof args.speed === 'number' ? args.speed : 1.0,
      pitchSemitones: typeof args.pitchSemitones === 'number' ? args.pitchSemitones : 0,
      outDir: path.join(ctx.opts.dataDir, 'generated-audio', 'timeline-tts'),
      tempDir: ctx.tempDir,
      registerAsset: (a) => ctx.opts.onAssetRegistered?.(a),
    });
    const saved = ctx.commitProject(project.id, `MCP Timeline TTS (${out.generatedCount} clips)`, out.project, client);
    return {
      handled: true,
      result: {
        ok: true,
        projectId: saved.id,
        revision: saved.revision ?? 1,
        generatedCount: out.generatedCount,
        audioClipIds: out.audioClipIds,
        assetIds: out.assetIds,
      },
    };
  }

  // 8. AI 7-Act Recap Plan (read-only)
  if (name === 'tcapcut_ai_recap_plan') {
    const project = ctx.requireProject(args.projectId);
    const plan = buildRecap7ActPlan({
      project,
      sourceAssetId: typeof args.sourceAssetId === 'string' ? args.sourceAssetId : undefined,
      mode: args.mode as RecapTemplateMode | undefined,
      language: typeof args.language === 'string' ? args.language : 'vi',
      customScript: typeof args.customScript === 'string' ? args.customScript : undefined,
      topicTitle: typeof args.topicTitle === 'string' ? args.topicTitle : undefined,
    });
    return { handled: true, result: { ok: true, plan } };
  }

  // 9. AI 7-Act Recap Build Timeline
  if (name === 'tcapcut_ai_recap_build') {
    const project = ctx.requireProject(args.projectId);
    const plan: RecapPlanRecord =
      args.plan && typeof args.plan === 'object'
        ? (args.plan as RecapPlanRecord)
        : buildRecap7ActPlan({
            project,
            sourceAssetId: typeof args.sourceAssetId === 'string' ? args.sourceAssetId : undefined,
            mode: args.mode as RecapTemplateMode | undefined,
            language: typeof args.language === 'string' ? args.language : 'vi',
            customScript: typeof args.customScript === 'string' ? args.customScript : undefined,
            topicTitle: typeof args.topicTitle === 'string' ? args.topicTitle : undefined,
          });
    const clonedVoice =
      typeof args.clonedVoiceId === 'string' && args.clonedVoiceId.trim()
        ? ctx.opts.db.getClonedVoice(args.clonedVoiceId.trim())
        : null;

    const runBuild = async () => {
      const built = await assembleRecap7ActTimeline(project, plan, {
        voiceEngine: args.voiceEngine as VoiceStudioEngineId | undefined,
        voiceId: typeof args.voiceId === 'string' ? args.voiceId : undefined,
        clonedVoice,
        synthesizeAudio: args.synthesizeAudio !== false,
        outDir: path.join(ctx.opts.dataDir, 'generated-audio', 'recap-7act'),
        tempDir: ctx.tempDir,
        registerAsset: (a) => ctx.opts.onAssetRegistered?.(a),
      });
      const saved = ctx.commitProject(project.id, `MCP AI 7-Act Recap (${plan.mode})`, built.project, client);
      ctx.opts.db.saveRecapSnapshot({
        id: `snap_${plan.id}`,
        projectId: saved.id,
        name: plan.selectedTitle.slice(0, 64),
        mode: plan.mode,
        plan,
        createdAt: Date.now(),
      });
      return {
        ok: true,
        projectId: saved.id,
        revision: saved.revision ?? 1,
        mode: plan.mode,
        selectedTitle: plan.selectedTitle,
        videoClipCount: built.videoClipCount,
        voiceClipCount: built.voiceClipCount,
        captionClipCount: built.captionClipCount,
        totalDurationSec: built.totalDurationSec,
        youtubeTimestamps: built.youtubeTimestamps,
      };
    };

    if (args.async === true) {
      const snap = ctx.asyncJobs.start(name, client, () => runBuild());
      return { handled: true, result: { ok: true, async: true, jobId: snap.jobId, status: snap.status, pollTool: 'tcapcut_get_job_status', job: snap } };
    }
    return { handled: true, result: await runBuild() };
  }

  // 10. 22-Formula Audio Rhythm Analyzer (read-only)
  if (name === 'tcapcut_audio_rhythm_diagnose') {
    let filePath = typeof args.filePath === 'string' ? args.filePath.trim() : '';
    const assetId = typeof args.assetId === 'string' ? args.assetId.trim() : undefined;
    if (!filePath && assetId) {
      const found = ctx.opts.db.findAssetById(assetId);
      if (found) filePath = found.sourcePath;
    }
    if (!filePath && typeof args.projectId === 'string' && args.projectId.trim()) {
      const p = ctx.requireProject(args.projectId);
      const firstAud = Object.values(p.assets).find((a) => a.hasAudio);
      if (firstAud) filePath = firstAud.sourcePath;
    }
    if (!filePath) throw new Error('Provide filePath, assetId, or a projectId containing an audio asset');
    const report = await analyzeAudio22RhythmFormulas(filePath, assetId);
    return { handled: true, result: { ok: true, report } };
  }

  // 11. Self-contained Project Archive .zip (export or import)
  if (name === 'tcapcut_project_archive_zip') {
    const action = typeof args.action === 'string' ? args.action.trim().toLowerCase() : 'export';
    if (action === 'export') {
      const project = ctx.requireProject(args.projectId);
      const archived = exportProjectArchiveZip(project, {
        includeMedia: args.includeMedia !== false,
      });
      fs.mkdirSync(ctx.exportsDir, { recursive: true });
      const outPath =
        typeof args.outputPath === 'string' && args.outputPath.trim()
          ? path.resolve(args.outputPath.trim())
          : path.join(ctx.exportsDir, archived.filename);
      fs.mkdirSync(path.dirname(outPath), { recursive: true });
      fs.writeFileSync(outPath, archived.buffer);
      return {
        handled: true,
        result: {
          ok: true,
          action: 'export',
          projectId: project.id,
          outputPath: outPath,
          filename: archived.filename,
          bundledFiles: archived.bundledFiles,
          skippedMedia: archived.skippedMedia,
          totalBytes: archived.totalBytes,
        },
      };
    }
    if (action === 'import') {
      const zipPath = String(args.zipPath ?? '').trim();
      if (!zipPath || !fs.existsSync(zipPath)) throw new Error(`Archive zip not found: ${zipPath}`);
      const imported = importProjectArchiveZip(fs.readFileSync(zipPath), {
        mediaDir: ctx.mediaDir,
        lutsDir: ctx.lutsDir,
        newName: typeof args.projectName === 'string' ? args.projectName : undefined,
      });
      const saved = ctx.opts.db.saveImportedProject(imported.project);
      Object.values(saved.assets).forEach((a) => ctx.opts.onAssetRegistered?.(a));
      return {
        handled: true,
        result: {
          ok: true,
          action: 'import',
          projectId: saved.id,
          name: saved.name,
          extractedFiles: imported.extractedFiles,
          clipCount: Object.keys(saved.clips).length,
          assetCount: Object.keys(saved.assets).length,
        },
      };
    }
    throw new Error(`Unsupported action "${action}". Expected export | import.`);
  }

  // 12. Global Favorites Manager (dual-mode: list=read_only, toggle=safe_control)
  if (name === 'tcapcut_favorites_manage') {
    const action = typeof args.action === 'string' ? args.action.trim().toLowerCase() : 'list';
    if (action === 'list') {
      const category = typeof args.category === 'string' && args.category.trim() ? (args.category.trim() as FavoriteCategory) : undefined;
      const favorites = ctx.opts.db.listFavorites(category);
      return { handled: true, result: { ok: true, count: favorites.length, favorites } };
    }
    if (action === 'toggle') {
      const category = String(args.category ?? 'vfx') as FavoriteCategory;
      const itemId = String(args.itemId ?? '').trim();
      if (!itemId) throw new Error('itemId is required for action="toggle"');
      const res = ctx.opts.db.toggleFavorite(category, itemId, typeof args.label === 'string' ? args.label : undefined);
      return { handled: true, result: { ok: true, category, itemId, ...res } };
    }
    throw new Error(`Unsupported action "${action}". Expected list | toggle.`);
  }

  return { handled: false };
}
