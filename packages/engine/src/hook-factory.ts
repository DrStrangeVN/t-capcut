// language: TypeScript, file: packages/engine/src/hook-factory.ts, runtime: Node.js 22+, target: T-CapCut Engine
import path from 'node:path';
import {
  US_PER_SEC,
  createDefaultAudioState,
  createDefaultChromaKey,
  createDefaultColorGrade,
  createDefaultMask,
  createDefaultSpeed,
  createDefaultTransform,
  type Clip,
  type Project,
} from '@t-capcut/schema';
import type { ProjectDatabase } from './db.js';
import { exportProject } from './exporter.js';
import { auditTimelineRetention } from './retention-audit.js';

export interface AbHookVariantSpec {
  variantKey: 'A' | 'B' | 'C';
  hookStyle: string;
  headline: string;
  badgeText?: string;
  karaokePreset: 'hormozi-pop' | 'capcut-yellow' | 'neon-cyber';
  accentColor: string;
  animationIn: 'zoom-slam' | 'pop' | 'slide-up';
  punchZoom: number;
  yPos: number;
}

export interface AbHookVariantResult {
  variantKey: 'A' | 'B' | 'C';
  projectId: string;
  name: string;
  hookStyle: string;
  headline: string;
  retentionScore: number;
  grade: string;
  outputPath?: string;
  summary: string;
}

export interface AbHookFactoryResult {
  sourceProjectId: string;
  winner: AbHookVariantResult;
  variants: AbHookVariantResult[];
}

export interface GenerateAbHooksOptions {
  topic?: string;
  hookA?: string;
  hookB?: string;
  hookC?: string;
  renderVariants?: boolean;
  exportsDir: string;
  tempDir: string;
  lutsDir: string;
  presetsAssetsDir: string;
  modelsDir: string;
  visionBinaryPath?: string | null;
}

/**
 * Clones a source project into 3 high-converting 3-second viral hook variants (A/B/C),
 * scores each with RetentionAudit, optionally renders MP4s via Native Metal GPU, and ranks the winner.
 */
export async function generateAbHookVariants(
  db: ProjectDatabase,
  sourceProject: Project,
  options: GenerateAbHooksOptions
): Promise<AbHookFactoryResult> {
  const topic = (options.topic || sourceProject.name || 'Video này').trim();
  const specs: AbHookVariantSpec[] = [
    {
      variantKey: 'A',
      hookStyle: 'Pattern Interrupt (Câu hỏi sốc + Zoom Slam)',
      headline: (options.hookA || `90% người làm sai điều này về ${topic}!`).trim(),
      badgeText: 'DỪNG LẠI 3S',
      karaokePreset: 'hormozi-pop',
      accentColor: '#FACC15',
      animationIn: 'zoom-slam',
      punchZoom: 1.14,
      yPos: -0.35,
    },
    {
      variantKey: 'B',
      hookStyle: 'Visual Proof (Kết quả trước + Nhịp cắt nhanh)',
      headline: (options.hookB || `Xem kết quả thật sau 30 giây: ${topic}`).trim(),
      badgeText: 'THỰC TẾ 100%',
      karaokePreset: 'capcut-yellow',
      accentColor: '#22D3EE',
      animationIn: 'pop',
      punchZoom: 1.08,
      yPos: 0.45,
    },
    {
      variantKey: 'C',
      hookStyle: 'Contrarian / Stat Hook (Con số + Glass Badge)',
      headline: (options.hookC || `3 bí mật giúp ${topic} tăng gấp 5 lần`).trim(),
      badgeText: 'BÍ MẬT #1',
      karaokePreset: 'neon-cyber',
      accentColor: '#F43F5E',
      animationIn: 'slide-up',
      punchZoom: 1.1,
      yPos: -0.1,
    },
  ];

  const results: AbHookVariantResult[] = [];
  const mainTrack = sourceProject.tracks.find((t) => t.isMain) ?? sourceProject.tracks.find((t) => t.type === 'video');
  const textTrack = sourceProject.tracks.find((t) => t.type === 'text') ?? sourceProject.tracks[0]!;

  for (const spec of specs) {
    const varPid = `proj_hook_${spec.variantKey.toLowerCase()}_${Date.now()}_${Math.random().toString(36).slice(2, 5)}`;
    const varName = `${sourceProject.name} [Hook ${spec.variantKey}]`;
    const cloned: Project = structuredClone(sourceProject);
    cloned.id = varPid;
    cloned.name = varName;
    cloned.createdAt = Date.now();
    cloned.updatedAt = Date.now();

    // Apply punch-in zoom & opener animation to the first main video clip
    const firstVideo = Object.values(cloned.clips)
      .filter((c) => (mainTrack ? c.trackId === mainTrack.id : c.kind === 'video'))
      .sort((a, b) => a.timelineStartUs - b.timelineStartUs)[0];

    if (firstVideo) {
      firstVideo.animation = { in: 'zoom_slam', inDurationUs: 320_000 };
      firstVideo.keyframes.scaleX = [
        { id: `hk_sx0_${spec.variantKey}`, timeUs: 0, value: spec.punchZoom, easing: [0.16, 1, 0.3, 1] },
        { id: `hk_sx1_${spec.variantKey}`, timeUs: Math.min(firstVideo.durationUs, 2_500_000), value: 1.0, easing: [0.42, 0, 0.58, 1] },
      ];
      firstVideo.keyframes.scaleY = [
        { id: `hk_sy0_${spec.variantKey}`, timeUs: 0, value: spec.punchZoom, easing: [0.16, 1, 0.3, 1] },
        { id: `hk_sy1_${spec.variantKey}`, timeUs: Math.min(firstVideo.durationUs, 2_500_000), value: 1.0, easing: [0.42, 0, 0.58, 1] },
      ];
      if (spec.variantKey === 'B') {
        firstVideo.colorGrade.contrast = Math.min(0.6, (firstVideo.colorGrade.contrast || 0) + 0.14);
        firstVideo.colorGrade.saturation = Math.min(0.6, (firstVideo.colorGrade.saturation || 0) + 0.12);
      }
    }

    // Add distinct 3-second viral hook text overlay
    const hookDurUs = 3 * US_PER_SEC;
    const words = spec.headline.split(/\s+/).filter(Boolean);
    const stepUs = Math.max(120_000, Math.floor(hookDurUs / Math.max(1, words.length)));
    const hookClipId = `hook_txt_${spec.variantKey}_${Date.now()}`;
    const hookClip: Clip = {
      id: hookClipId,
      trackId: textTrack.id,
      assetId: null,
      kind: 'text',
      name: `Hook ${spec.variantKey}: ${spec.headline.slice(0, 26)}`,
      timelineStartUs: 0,
      durationUs: hookDurUs,
      sourceStartUs: 0,
      sourceDurationUs: hookDurUs,
      locked: false,
      disabled: false,
      transform: { ...createDefaultTransform(), x: 0, y: spec.yPos },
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
        text: spec.headline,
        fontFamily: 'Inter, SF Pro Display, sans-serif',
        fontSize: 64,
        fontWeight: 900,
        italic: false,
        color: '#FFFFFF',
        strokeColor: '#000000',
        strokeWidth: 5,
        backgroundColor: spec.variantKey === 'C' ? 'rgba(15, 23, 42, 0.72)' : 'rgba(0, 0, 0, 0)',
        backgroundRadius: 16,
        backgroundPadding: 14,
        shadowColor: 'rgba(0,0,0,0.85)',
        shadowBlur: 12,
        shadowOffsetX: 0,
        shadowOffsetY: 4,
        align: 'center',
        letterSpacing: 0,
        lineHeight: 1.2,
        karaokeEnabled: true,
        karaokeActiveColor: spec.accentColor,
        karaokePreset: spec.karaokePreset,
        animationIn: spec.animationIn,
        animationOut: 'fade',
        animationLoop: 'none',
        badgeText: spec.badgeText,
        accentBarColor: spec.accentColor,
        autoEmoji: true,
        autoKeywordHighlight: true,
        wordPopSpring: true,
        words: words.map((w, wi) => ({
          text: w,
          startUs: wi * stepUs,
          endUs: wi === words.length - 1 ? hookDurUs : (wi + 1) * stepUs,
        })),
      },
    };
    cloned.clips[hookClipId] = hookClip;

    // Persist cloned variant project into SQLite WAL
    db.createProject(varPid, varName);
    const saved = db.applyProjectSnapshot(varPid, `Generate Hook Variant ${spec.variantKey}`, cloned);
    const report = auditTimelineRetention(saved);

    let outputPath: string | undefined;
    if (options.renderVariants) {
      const mp4Out = path.join(options.exportsDir, `${varPid}_hook_${spec.variantKey}.mp4`);
      const rendered = await exportProject(
        saved,
        {
          mode: options.visionBinaryPath ? 'native-metal' : 'hardware',
          codec: 'h264',
          outputPath: mp4Out,
          burnSubtitles: true,
          loudnorm: true,
          lutsDir: options.lutsDir,
          presetsAssetsDir: options.presetsAssetsDir,
          modelsDir: options.modelsDir,
          visionBinaryPath: options.visionBinaryPath,
        },
        options.tempDir,
        db
      );
      outputPath = rendered.outputPath;
    }

    results.push({
      variantKey: spec.variantKey,
      projectId: varPid,
      name: varName,
      hookStyle: spec.hookStyle,
      headline: spec.headline,
      retentionScore: report.score,
      grade: report.grade,
      outputPath,
      summary: `${spec.hookStyle} — Retention ${report.score}/100 (Grade ${report.grade}, ${report.issues.length} gợi ý)`,
    });
  }

  const ranked = [...results].sort((a, b) => b.retentionScore - a.retentionScore);
  return {
    sourceProjectId: sourceProject.id,
    winner: ranked[0]!,
    variants: results,
  };
}
