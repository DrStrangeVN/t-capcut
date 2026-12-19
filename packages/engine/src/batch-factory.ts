import fs from 'node:fs';
import path from 'node:path';
import {
  createDefaultAudioState,
  createDefaultChromaKey,
  createDefaultColorGrade,
  createDefaultMask,
  createDefaultSpeed,
  createDefaultTransform,
  projectRequiresWysiwyg,
  type AspectRatioPreset,
  type BrandKitRecord,
  type MediaAsset,
  type Project,
} from '@t-capcut/schema';
import {
  AUDIO_BY_ID,
  DEMO_SCENES_CATALOG,
  STOCK_MEDIA_CATALOG,
  TEMPLATE_BY_ID,
  TEXT_CATALOG,
  applyBrandKitToProject,
  applyVideoTemplateToProject,
  buildTextStyleFromPreset,
} from '@t-capcut/presets';
import { applyChatCutPlan } from './chatcut.js';
import type { ProjectDatabase } from './db.js';
import { exportProject, type ExportResult } from './exporter.js';
import { probeMedia } from './media.js';
import { auditTimelineRetention } from './retention-audit.js';
import { buildScriptToVideoProject } from './script-director.js';
import { generateNeuralTtsVoiceover, type TtsConfig, type TtsProvider } from './tts.js';

export interface BatchFactoryItemSpec {
  id?: string;
  projectName: string;
  scriptText?: string;
  templateId?: string;
  textOverrides?: string[];
  mediaPaths?: string[];
  aspectRatio?: Exclude<AspectRatioPreset, 'custom'>;
  language?: 'vi' | 'en';
  generateVoiceover?: boolean;
  ttsProvider?: TtsProvider;
  voiceName?: string;
  captionPresetId?: string;
  lutId?: string | null;
  musicId?: string | null;
  brandKitId?: string | null;
  autoAuditFix?: boolean;
  autoExport?: boolean;
  exportCodec?: 'h264' | 'hevc' | 'prores';
}

export interface BatchFactoryOptions {
  db: ProjectDatabase;
  items?: BatchFactoryItemSpec[];
  csvText?: string;
  defaults?: Partial<BatchFactoryItemSpec> & { ttsConfig?: TtsConfig };
  mediaDir: string;
  exportsDir: string;
  lutsDir: string;
  modelsDir: string;
  tempDir?: string;
  presetsAssetsDir: string;
  onProjectCreated?: (project: Project) => void;
  onAssetRegistered?: (asset: MediaAsset) => void;
  renderProjectHeadless?: (
    project: Project,
    options: {
      outputPath?: string;
      codec?: 'h264' | 'hevc' | 'prores';
      fps?: number;
      burnSubtitles?: boolean;
      loudnorm?: boolean;
      preferWebCodecs?: boolean;
    }
  ) => Promise<ExportResult>;
}

export interface BatchFactoryItemResult {
  index: number;
  ok: boolean;
  projectId?: string;
  projectName: string;
  mode: 'template' | 'script-to-video';
  voiceoverCount: number;
  retentionScoreBefore?: number;
  retentionScoreAfter?: number;
  exportResult?: ExportResult;
  error?: string;
}

export interface BatchFactoryReport {
  batchId: string;
  total: number;
  succeeded: number;
  failed: number;
  durationMs: number;
  items: BatchFactoryItemResult[];
}

/**
 * RFC-4180 compliant CSV parser (supports UTF-8 Vietnamese, BOM, quoted fields with commas & newlines).
 */
export function parseBatchCsvToItems(csvText: string): BatchFactoryItemSpec[] {
  const clean = csvText.replace(/^\uFEFF/, '').trim();
  if (!clean) return [];

  const rows: string[][] = [];
  let row: string[] = [];
  let field = '';
  let inQuotes = false;

  for (let i = 0; i < clean.length; i++) {
    const ch = clean[i]!;
    const next = clean[i + 1];
    if (inQuotes) {
      if (ch === '"' && next === '"') {
        field += '"';
        i++;
      } else if (ch === '"') {
        inQuotes = false;
      } else {
        field += ch;
      }
    } else {
      if (ch === '"') {
        inQuotes = true;
      } else if (ch === ',') {
        row.push(field.trim());
        field = '';
      } else if (ch === '\r' && next === '\n') {
        row.push(field.trim());
        rows.push(row);
        row = [];
        field = '';
        i++;
      } else if (ch === '\n' || ch === '\r') {
        row.push(field.trim());
        rows.push(row);
        row = [];
        field = '';
      } else {
        field += ch;
      }
    }
  }
  if (field.length > 0 || row.length > 0) {
    row.push(field.trim());
    rows.push(row);
  }
  if (rows.length < 2) return [];

  const headers = rows[0]!.map((h) => h.toLowerCase().replace(/[^a-z0-9_]/g, ''));
  const col = (r: string[], ...aliases: string[]): string | undefined => {
    for (const a of aliases) {
      const idx = headers.indexOf(a);
      if (idx >= 0 && r[idx] && r[idx]!.trim()) return r[idx]!.trim();
    }
    return undefined;
  };

  const items: BatchFactoryItemSpec[] = [];
  for (let ri = 1; ri < rows.length; ri++) {
    const r = rows[ri]!;
    if (r.every((cell) => !cell.trim())) continue;
    const projectName = col(r, 'projectname', 'title', 'name', 'product', 'ten') || `Batch Video #${ri}`;
    const scriptText = col(r, 'script', 'scripttext', 'kichban', 'narration', 'copy');
    const templateId = col(r, 'templateid', 'template', 'mau');
    const textsRaw = col(r, 'textoverrides', 'headlines', 'texts');
    const mediaRaw = col(r, 'mediapaths', 'media', 'files');
    const aspectRatio = col(r, 'aspectratio', 'ratio') as BatchFactoryItemSpec['aspectRatio'] | undefined;
    const langRaw = col(r, 'language', 'lang');
    const language = langRaw ? ((langRaw.toLowerCase() === 'en' ? 'en' : 'vi') as 'vi' | 'en') : undefined;
    const voiceRaw = col(r, 'generatevoiceover', 'voiceover', 'tts');
    const generateVoiceover = voiceRaw ? /^(true|1|yes|co|bat)$/i.test(voiceRaw) : undefined;
    const ttsProvider = col(r, 'ttsprovider', 'provider') as TtsProvider | undefined;
    const voiceName = col(r, 'voicename', 'voice', 'ttsvoice');
    const captionPresetId = col(r, 'captionpresetid', 'karaoke', 'caption', 'karaokepreset');
    const lutId = col(r, 'lutid', 'lut');
    const musicId = col(r, 'musicid', 'music', 'bgm');
    const brandKitId = col(r, 'brandkitid', 'brandkit', 'brand');
    const exportRaw = col(r, 'autoexport', 'export');
    const autoExport = exportRaw ? /^(true|1|yes|co|bat)$/i.test(exportRaw) : undefined;

    const item: BatchFactoryItemSpec = {
      id: `row_${ri}`,
      projectName,
    };
    if (scriptText !== undefined) item.scriptText = scriptText;
    if (templateId !== undefined) item.templateId = templateId;
    if (textsRaw) item.textOverrides = textsRaw.split('|').map((s) => s.trim()).filter(Boolean);
    if (mediaRaw) item.mediaPaths = mediaRaw.split('|').map((s) => s.trim()).filter(Boolean);
    if (aspectRatio !== undefined) item.aspectRatio = aspectRatio;
    if (language !== undefined) item.language = language;
    if (generateVoiceover !== undefined) item.generateVoiceover = generateVoiceover;
    if (ttsProvider !== undefined) item.ttsProvider = ttsProvider;
    if (voiceName !== undefined) item.voiceName = voiceName;
    if (captionPresetId !== undefined) item.captionPresetId = captionPresetId;
    if (lutId !== undefined) item.lutId = lutId;
    if (musicId !== undefined) item.musicId = musicId;
    if (brandKitId !== undefined) item.brandKitId = brandKitId;
    if (autoExport !== undefined) item.autoExport = autoExport;
    items.push(item);
  }
  return items;
}

/**
 * Batch Video Factory:
 * Ingests CSV or JSON batch scripts/products, generates each timeline via Template or Neural TTS Script-to-Video,
 * applies Brand Kit + Karaoke captions, runs Retention Audit Auto-Fix, saves to SQLite, and optionally exports all MP4s.
 */
export async function runBatchVideoFactory(opts: BatchFactoryOptions): Promise<BatchFactoryReport> {
  const t0 = Date.now();
  const batchId = `batch_${t0}`;
  const rawItems: BatchFactoryItemSpec[] = [
    ...(opts.items ?? []),
    ...(opts.csvText ? parseBatchCsvToItems(opts.csvText) : []),
  ];
  if (rawItems.length === 0) {
    throw new Error('Danh sách Batch trống — hãy cung cấp mảng items JSON hoặc chuỗi CSV hợp lệ.');
  }

  const brandKitsMap = new Map<string, BrandKitRecord>(
    opts.db.listBrandKits().map((bk) => [bk.id, bk])
  );
  const results: BatchFactoryItemResult[] = [];
  const defaults = opts.defaults ?? {};

  const stripUndefined = <T extends Record<string, unknown>>(obj: T): Partial<T> => {
    const out: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(obj)) {
      if (v !== undefined) out[k] = v;
    }
    return out as Partial<T>;
  };

  for (let idx = 0; idx < rawItems.length; idx++) {
    const cleanItem = stripUndefined(rawItems[idx]! as unknown as Record<string, unknown>) as Partial<BatchFactoryItemSpec>;
    const merged: BatchFactoryItemSpec = {
      ...stripUndefined(defaults as unknown as Record<string, unknown>),
      ...cleanItem,
      projectName: cleanItem.projectName || `Batch Video #${idx + 1}`,
    };
    const mode: 'template' | 'script-to-video' =
      merged.templateId && TEMPLATE_BY_ID[merged.templateId] ? 'template' : 'script-to-video';

    try {
      const stamp = Date.now() + idx;
      const projectId = `bf_${stamp}_${idx + 1}`;
      const brandKit = merged.brandKitId ? brandKitsMap.get(merged.brandKitId) ?? null : null;

      // Probe user mediaPaths if provided
      const probedMedia: MediaAsset[] = [];
      for (const mp of merged.mediaPaths ?? []) {
        if (fs.existsSync(mp)) {
          const asset = await probeMedia(mp, `bf_m_${stamp}_${probedMedia.length}`).catch(() => null);
          if (asset) {
            probedMedia.push(asset);
            opts.onAssetRegistered?.(asset);
          }
        }
      }

      let project: Project;
      let voiceoverCount = 0;

      if (mode === 'template') {
        const tpl = TEMPLATE_BY_ID[merged.templateId!]!;
        const base = opts.db.createProject(projectId, merged.projectName);
        if (probedMedia.length === 0) {
          for (const d of DEMO_SCENES_CATALOG.slice(0, Math.min(4, tpl.slots.length))) {
            const fp = path.join(opts.presetsAssetsDir, 'demo', d.filename);
            if (fs.existsSync(fp)) {
              const a = await probeMedia(fp, `bf_demo_${d.id}`).catch(() => null);
              if (a) {
                probedMedia.push(a);
                opts.onAssetRegistered?.(a);
              }
            }
          }
          if (probedMedia.length === 0) {
            for (const stk of STOCK_MEDIA_CATALOG.slice(0, 3)) {
              const fp = path.join(opts.presetsAssetsDir, 'stock', stk.filename);
              if (fs.existsSync(fp)) {
                const a = await probeMedia(fp, `bf_stk_${stk.id}`).catch(() => null);
                if (a) {
                  probedMedia.push(a);
                  opts.onAssetRegistered?.(a);
                }
              }
            }
          }
        }
        let musicAsset: MediaAsset | null = null;
        const resolvedMusicId = merged.musicId !== undefined ? merged.musicId : tpl.musicId;
        if (resolvedMusicId && AUDIO_BY_ID[resolvedMusicId]) {
          const mp = path.join(opts.presetsAssetsDir, 'audio', AUDIO_BY_ID[resolvedMusicId]!.filename);
          if (fs.existsSync(mp)) {
            musicAsset = await probeMedia(mp, `bf_mus_${resolvedMusicId}`).catch(() => null);
            if (musicAsset) opts.onAssetRegistered?.(musicAsset);
          }
        }
        const overridesRecord: Record<number, string> = {};
        (merged.textOverrides ?? (merged.scriptText ? [merged.scriptText] : [])).forEach((t, ti) => {
          overridesRecord[ti] = t;
        });
        project = applyVideoTemplateToProject(base, tpl, probedMedia, musicAsset, {
          textOverrides: overridesRecord,
        });
        // Also support Neural TTS voiceover + Karaoke captions on Template mode when scriptText + generateVoiceover provided
        if (merged.generateVoiceover && merged.scriptText?.trim()) {
          const tts = await generateNeuralTtsVoiceover(merged.scriptText.trim(), opts.mediaDir, {
            ...(defaults.ttsConfig ?? {}),
            provider: merged.ttsProvider ?? defaults.ttsConfig?.provider ?? 'edge-tts',
            language: merged.language ?? 'vi',
            voice: merged.voiceName ?? defaults.ttsConfig?.voice,
          });
          const voAsset = await probeMedia(tts.audioPath, `bf_vo_${stamp}_${idx}`);
          voAsset.name = `Voiceover (${tts.providerUsed})`;
          voAsset.transcript = [tts.segment];
          project.assets[voAsset.id] = voAsset;
          opts.onAssetRegistered?.(voAsset);
          const audioTrack = project.tracks.find((t) => t.type === 'audio') ?? project.tracks[project.tracks.length - 1]!;
          const textTrack = project.tracks.find((t) => t.type === 'text') ?? project.tracks[0]!;
          const voClipId = `bf_voc_${stamp}_${idx}`;
          project.clips[voClipId] = {
            id: voClipId,
            trackId: audioTrack.id,
            assetId: voAsset.id,
            kind: 'audio',
            name: voAsset.name,
            timelineStartUs: 0,
            durationUs: voAsset.durationUs,
            sourceStartUs: 0,
            sourceDurationUs: voAsset.durationUs,
            locked: false,
            disabled: false,
            transform: createDefaultTransform(),
            colorGrade: createDefaultColorGrade(),
            chromaKey: createDefaultChromaKey(),
            mask: createDefaultMask(),
            speed: createDefaultSpeed(),
            audio: { ...createDefaultAudioState(), volume: 1.0, voicePreset: 'podcast', compressorEnabled: true },
            keyframes: {},
            effects: [],
            aiMattingEnabled: false,
            autoReframeEnabled: false,
          };
          const capPreset =
            TEXT_CATALOG.find((t) => t.id === (merged.captionPresetId || 'krk_hormozi')) ?? TEXT_CATALOG[0]!;
          const krkStyle = buildTextStyleFromPreset(capPreset, tts.segment.text);
          krkStyle.karaokeEnabled = true;
          krkStyle.words = tts.segment.words;
          const capClipId = `bf_krk_${stamp}_${idx}`;
          project.clips[capClipId] = {
            id: capClipId,
            trackId: textTrack.id,
            assetId: null,
            kind: 'text',
            name: 'Template Karaoke Voiceover',
            timelineStartUs: 0,
            durationUs: voAsset.durationUs,
            sourceStartUs: 0,
            sourceDurationUs: voAsset.durationUs,
            locked: false,
            disabled: false,
            transform: { ...createDefaultTransform(), y: 0.3 },
            colorGrade: createDefaultColorGrade(),
            chromaKey: createDefaultChromaKey(),
            mask: createDefaultMask(),
            speed: createDefaultSpeed(),
            audio: createDefaultAudioState(),
            keyframes: {},
            text: krkStyle,
            effects: [],
            aiMattingEnabled: false,
            autoReframeEnabled: false,
          };
          voiceoverCount = 1;
        }
        if (brandKit) {
          project = applyBrandKitToProject(project, brandKit).project;
        }
      } else {
        const script = (merged.scriptText || merged.textOverrides?.join('\n') || merged.projectName).trim();
        const built = await buildScriptToVideoProject({
          projectId,
          projectName: merged.projectName,
          scriptText: script,
          aspectRatio: merged.aspectRatio ?? '9:16',
          language: merged.language ?? 'vi',
          generateVoiceover: merged.generateVoiceover ?? false,
          ttsProvider: merged.ttsProvider,
          ttsConfig: defaults.ttsConfig,
          voiceName: merged.voiceName,
          lutId: merged.lutId,
          musicId: merged.musicId,
          captionPresetId: merged.captionPresetId,
          mediaAssets: probedMedia,
          brandKit,
          presetsAssetsDir: opts.presetsAssetsDir,
          mediaDir: opts.mediaDir,
          onAssetRegistered: opts.onAssetRegistered,
        });
        project = built.project;
        voiceoverCount = built.voiceoverCount;
        opts.db.createProject(project.id, project.name);
      }

      // Retention Audit + optional Auto-Fix
      const auditBefore = auditTimelineRetention(project);
      const retentionScoreBefore = auditBefore.score;
      let retentionScoreAfter = retentionScoreBefore;
      if (merged.autoAuditFix !== false && auditBefore.recommendedPlan.ops.length > 0) {
        project = applyChatCutPlan(project, auditBefore.recommendedPlan);
        retentionScoreAfter = auditTimelineRetention(project).score;
      }

      const savedProj = opts.db.applyProjectSnapshot(project.id, `Batch Factory #${idx + 1}: ${merged.projectName}`, project);
      project = savedProj;
      opts.onProjectCreated?.(savedProj);

      let exportResult: ExportResult | undefined;
      if (merged.autoExport) {
        fs.mkdirSync(opts.exportsDir, { recursive: true });
        const slug = merged.projectName.replace(/[^a-zA-Z0-9_-]/g, '_').slice(0, 32) || `batch_${idx + 1}`;
        const outPath = path.join(opts.exportsDir, `${slug}_${stamp}.mp4`);
        const needsWysiwyg = projectRequiresWysiwyg(project).required;
        if (needsWysiwyg && opts.renderProjectHeadless) {
          try {
            exportResult = await opts.renderProjectHeadless(project, {
              outputPath: outPath,
              codec: merged.exportCodec ?? 'h264',
              fps: project.settings.fps,
              burnSubtitles: true,
              loudnorm: true,
              preferWebCodecs: true,
            });
          } catch {
            // Fall through to FFmpeg hardware compositor if headless browser unavailable
          }
        }
        if (!exportResult) {
          exportResult = await exportProject(
            project,
            {
              outputPath: outPath,
              mode: 'hardware',
              codec: merged.exportCodec ?? 'h264',
              fps: project.settings.fps,
              burnSubtitles: true,
              loudnorm: true,
              lutsDir: opts.lutsDir,
              presetsAssetsDir: opts.presetsAssetsDir,
              modelsDir: opts.modelsDir,
            },
            opts.tempDir ?? path.join(path.dirname(opts.exportsDir), 'tmp'),
            opts.db
          );
        }
      }

      results.push({
        index: idx,
        ok: true,
        projectId: project.id,
        projectName: project.name,
        mode,
        voiceoverCount,
        retentionScoreBefore,
        retentionScoreAfter,
        ...(exportResult ? { exportResult } : {}),
      });
    } catch (err) {
      results.push({
        index: idx,
        ok: false,
        projectName: merged.projectName,
        mode,
        voiceoverCount: 0,
        error: err instanceof Error ? err.message : String(err),
      });
    }
  }

  const succeeded = results.filter((r) => r.ok).length;
  return {
    batchId,
    total: results.length,
    succeeded,
    failed: results.length - succeeded,
    durationMs: Date.now() - t0,
    items: results,
  };
}
