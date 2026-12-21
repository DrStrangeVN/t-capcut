// language: TypeScript, file: packages/engine/src/auto-film.ts, runtime: Node.js 22+, target: T-CapCut Engine
import { execFile } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { promisify } from 'node:util';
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
  type Project,
  type TranscriptSegment,
} from '@t-capcut/schema';
import { getAiCapabilities, transcribeMedia } from './ai.js';

const execFileAsync = promisify(execFile);

export interface OcrSubtitleLine {
  startSec: number;
  endSec: number;
  text: string;
  confidence: number;
}

export async function runVisionOcrSubtitles(
  sourcePath: string,
  projectRoot: string,
  modelsDir: string,
  options: { languages?: string[]; region?: 'bottom' | 'top' | 'full'; sampleFps?: number } = {}
): Promise<{ lines: OcrSubtitleLine[]; engine: string }> {
  if (!fs.existsSync(sourcePath)) {
    throw new Error(`Source file not found: ${sourcePath}`);
  }
  const caps = getAiCapabilities(projectRoot, modelsDir);
  if (!caps.visionBinaryPath) {
    throw new Error('tcapcut-vision binary is not built yet. Build native/tcapcut-vision first.');
  }
  const langs = (options.languages && options.languages.length > 0 ? options.languages : ['vi-VN', 'en-US']).join(',');
  const region = options.region ?? 'bottom';
  const fps = Math.max(0.5, Math.min(6, options.sampleFps ?? 2));

  const { stdout } = await execFileAsync(
    caps.visionBinaryPath,
    ['ocr-subtitles', sourcePath, '--langs', langs, '--region', region, '--fps', String(fps)],
    { timeout: 180_000, maxBuffer: 16 * 1024 * 1024 }
  );
  const parsed = JSON.parse(stdout.trim()) as { lines?: OcrSubtitleLine[]; engine?: string };
  return {
    lines: parsed.lines ?? [],
    engine: parsed.engine ?? 'apple-vision-ocr',
  };
}

export async function runVisionRetouchAnalysis(
  sourcePath: string,
  outJsonPath: string,
  projectRoot: string,
  modelsDir: string,
  fps = 10
): Promise<{ landmarksPath: string; sampleCount: number; facesDetected: number; bodiesDetected: number }> {
  if (!fs.existsSync(sourcePath)) throw new Error(`Source file not found: ${sourcePath}`);
  const caps = getAiCapabilities(projectRoot, modelsDir);
  if (!caps.visionBinaryPath) {
    throw new Error('tcapcut-vision binary not available.');
  }
  fs.mkdirSync(path.dirname(outJsonPath), { recursive: true });
  const { stdout } = await execFileAsync(
    caps.visionBinaryPath,
    ['analyze-retouch', sourcePath, outJsonPath, '--fps', String(Math.max(2, Math.min(30, fps)))],
    { timeout: 180_000, maxBuffer: 16 * 1024 * 1024 }
  );
  const parsed = JSON.parse(stdout.trim()) as {
    sampleCount?: number;
    facesDetected?: number;
    bodiesDetected?: number;
  };
  return {
    landmarksPath: outJsonPath,
    sampleCount: parsed.sampleCount ?? 0,
    facesDetected: parsed.facesDetected ?? 0,
    bodiesDetected: parsed.bodiesDetected ?? 0,
  };
}

export async function runInteractiveObjectSegment(
  sourcePath: string,
  outMaskPath: string,
  points: Array<{ x: number; y: number; positive?: boolean }>,
  timeSec: number,
  projectRoot: string,
  modelsDir: string
): Promise<{ maskPath: string; engine: string; pointCount: number }> {
  if (!fs.existsSync(sourcePath)) throw new Error(`Source file not found: ${sourcePath}`);
  const caps = getAiCapabilities(projectRoot, modelsDir);
  if (!caps.visionBinaryPath) throw new Error('tcapcut-vision binary not available.');
  fs.mkdirSync(path.dirname(outMaskPath), { recursive: true });
  const ptsJson = JSON.stringify(points.length > 0 ? points : [{ x: 0.5, y: 0.5, positive: true }]);
  const { stdout } = await execFileAsync(
    caps.visionBinaryPath,
    ['segment-object', sourcePath, outMaskPath, '--points', ptsJson, '--time', String(Math.max(0, timeSec))],
    { timeout: 180_000, maxBuffer: 16 * 1024 * 1024 }
  );
  const parsed = JSON.parse(stdout.trim()) as { engine?: string };
  return {
    maskPath: outMaskPath,
    engine: parsed.engine ?? 'apple-vision-foreground-instance',
    pointCount: points.length,
  };
}

export async function runOpticalFlowSlowMo(
  sourcePath: string,
  outPath: string,
  options: { rate?: number; mode?: 'optical_flow' | 'frame_blend'; targetFps?: number },
  projectRoot: string,
  modelsDir: string
): Promise<{ outputPath: string; engine: string; rate: number; mode: string; targetFps: number }> {
  if (!fs.existsSync(sourcePath)) throw new Error(`Source file not found: ${sourcePath}`);
  const rate = Math.max(0.2, Math.min(0.75, options.rate ?? 0.5));
  const mode = options.mode ?? 'optical_flow';
  const targetFps = Math.max(24, Math.min(120, Math.round(options.targetFps ?? 60)));
  fs.mkdirSync(path.dirname(outPath), { recursive: true });

  const caps = getAiCapabilities(projectRoot, modelsDir);
  if (caps.visionBinaryPath) {
    try {
      const { stdout } = await execFileAsync(
        caps.visionBinaryPath,
        [
          'optical-flow-slowmo',
          sourcePath,
          outPath,
          '--rate',
          rate.toFixed(3),
          '--mode',
          mode,
          '--fps',
          String(targetFps),
        ],
        { timeout: 240_000, maxBuffer: 16 * 1024 * 1024 }
      );
      const parsed = JSON.parse(stdout.trim()) as { engine?: string };
      if (fs.existsSync(outPath) && fs.statSync(outPath).size > 1024) {
        return {
          outputPath: outPath,
          engine: parsed.engine ?? 'metal-block-motion-optical-flow',
          rate,
          mode,
          targetFps,
        };
      }
    } catch {
      // Fallback gracefully to FFmpeg minterpolate / tblend
    }
  }

  const ptsFactor = (1 / rate).toFixed(4);
  const vf =
    mode === 'optical_flow'
      ? `setpts=${ptsFactor}*PTS,minterpolate=fps=${targetFps}:mi_mode=mci:mc_mode=aobmc:me_mode=bidir:vsbmc=1`
      : `setpts=${ptsFactor}*PTS,minterpolate=fps=${targetFps}:mi_mode=blend`;
  await execFileAsync(
    'ffmpeg',
    ['-y', '-v', 'error', '-i', sourcePath, '-an', '-vf', vf, '-c:v', 'libx264', '-preset', 'fast', '-crf', '18', '-pix_fmt', 'yuv420p', outPath],
    { timeout: 240_000 }
  );
  return {
    outputPath: outPath,
    engine: mode === 'optical_flow' ? 'ffmpeg-minterpolate-mci' : 'ffmpeg-frame-blend',
    rate,
    mode,
    targetFps,
  };
}

export async function separateStemsNode(
  sourcePath: string,
  outDir: string
): Promise<{ vocalsPath: string; instrumentalPath: string; engine: string }> {
  if (!fs.existsSync(sourcePath)) throw new Error(`Source file not found: ${sourcePath}`);
  fs.mkdirSync(outDir, { recursive: true });
  const stem = path.basename(sourcePath, path.extname(sourcePath)).replace(/[^a-zA-Z0-9_-]+/g, '_');
  const vocalsPath = path.join(outDir, `${stem}_vocals.wav`);
  const instrumentalPath = path.join(outDir, `${stem}_instrumental.wav`);

  await execFileAsync(
    'ffmpeg',
    [
      '-y',
      '-v',
      'error',
      '-i',
      sourcePath,
      '-vn',
      '-af',
      'pan=mono|c0=0.5*c0+0.5*c1,highpass=f=180,lowpass=f=4200,acompressor=threshold=-20dB:ratio=3:attack=8:release=120',
      '-ar',
      '48000',
      '-ac',
      '2',
      '-c:a',
      'pcm_s16le',
      vocalsPath,
    ],
    { timeout: 120_000 }
  );

  await execFileAsync(
    'ffmpeg',
    [
      '-y',
      '-v',
      'error',
      '-i',
      sourcePath,
      '-vn',
      '-af',
      'stereotools=mlev=0.08:slev=1.25,equalizer=f=1200:width_type=o:width=1.8:g=-6',
      '-ar',
      '48000',
      '-ac',
      '2',
      '-c:a',
      'pcm_s16le',
      instrumentalPath,
    ],
    { timeout: 120_000 }
  );

  return { vocalsPath, instrumentalPath, engine: 'ffmpeg-spectral-ms-dsp' };
}

export async function synthesizeOfflineSpeechWav(
  text: string,
  outWavPath: string,
  options: { voice?: string; rateWpm?: number; pitchSemitones?: number } = {}
): Promise<{ filePath: string; voice: string; durationSec: number }> {
  const trimmed = text.trim();
  if (!trimmed) throw new Error('Speech text cannot be empty.');
  fs.mkdirSync(path.dirname(outWavPath), { recursive: true });

  const voice = options.voice?.trim() || 'Linh';
  const rateWpm = Math.max(90, Math.min(340, Math.round(options.rateWpm ?? 185)));
  const pitch = Math.max(-12, Math.min(12, options.pitchSemitones ?? 0));
  const aiffPath = outWavPath.replace(/\.wav$/i, '.aiff');

  let usedVoice = voice;
  try {
    await execFileAsync('say', ['-v', voice, '-r', String(rateWpm), '-o', aiffPath, trimmed], { timeout: 60_000 });
  } catch {
    await execFileAsync('say', ['-r', String(rateWpm), '-o', aiffPath, trimmed], { timeout: 60_000 });
    usedVoice = 'default-system';
  }

  const pitchRatio = Math.pow(2, pitch / 12);
  const af =
    Math.abs(pitchRatio - 1) > 0.01
      ? `asetrate=48000*${pitchRatio.toFixed(4)},aresample=48000,atempo=${Math.max(0.5, Math.min(2, 1 / pitchRatio)).toFixed(4)},loudnorm=I=-16:TP=-1.5:LRA=9`
      : 'loudnorm=I=-16:TP=-1.5:LRA=9';

  await execFileAsync(
    'ffmpeg',
    ['-y', '-v', 'error', '-i', aiffPath, '-af', af, '-ar', '48000', '-ac', '2', '-c:a', 'pcm_s16le', outWavPath],
    { timeout: 60_000 }
  );
  if (fs.existsSync(aiffPath)) fs.unlinkSync(aiffPath);

  const bytes = fs.statSync(outWavPath).size;
  const durationSec = Math.max(0.1, (bytes - 44) / (48000 * 2 * 2));
  return { filePath: outWavPath, voice: usedVoice, durationSec: Math.round(durationSec * 100) / 100 };
}

export async function generateMultiSpeakerDialogue(
  project: Project,
  script: string,
  outDir: string,
  registerAsset: (filePath: string, prefix: string, displayName?: string) => Promise<MediaAsset>,
  options: {
    speakerVoices?: Record<string, { voice?: string; pitchSemitones?: number; rateWpm?: number }>;
    startSec?: number;
    gapSec?: number;
    addCaptions?: boolean;
  } = {}
): Promise<{ project: Project; turnCount: number; totalDurationSec: number; clipIds: string[] }> {
  const rawLines = script
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter(Boolean);
  if (rawLines.length === 0) throw new Error('Dialogue script must have at least one non-empty line.');

  const defaultPalette = [
    { voice: 'Linh', pitchSemitones: 0, color: '#38bdf8' },
    { voice: 'Samantha', pitchSemitones: -2, color: '#f472b6' },
    { voice: 'Daniel', pitchSemitones: -4, color: '#34d399' },
    { voice: 'Reed', pitchSemitones: 2, color: '#fbbf24' },
  ];
  const speakerMap = new Map<string, { voice: string; pitchSemitones: number; rateWpm: number; color: string }>();

  const next = structuredClone(project);
  const audioTrack = next.tracks.find((t) => t.type === 'audio') ?? next.tracks[0]!;
  const textTrack = next.tracks.find((t) => t.type === 'text') ?? next.tracks[0]!;
  const gapUs = Math.round(Math.max(0, options.gapSec ?? 0.25) * US_PER_SEC);
  let cursorUs = Math.round(Math.max(0, options.startSec ?? 0) * US_PER_SEC);
  const startOriginUs = cursorUs;
  const clipIds: string[] = [];

  for (let i = 0; i < rawLines.length; i++) {
    const line = rawLines[i]!;
    const colon = line.indexOf(':');
    const speaker = colon > 0 && colon < 28 ? line.slice(0, colon).trim() : 'Narrator';
    const text = colon > 0 && colon < 28 ? line.slice(colon + 1).trim() : line;
    if (!text) continue;

    let profile = speakerMap.get(speaker);
    if (!profile) {
      const override = options.speakerVoices?.[speaker];
      const def = defaultPalette[speakerMap.size % defaultPalette.length]!;
      profile = {
        voice: override?.voice ?? def.voice,
        pitchSemitones: override?.pitchSemitones ?? def.pitchSemitones,
        rateWpm: override?.rateWpm ?? 185,
        color: def.color,
      };
      speakerMap.set(speaker, profile);
    }

    const wavPath = path.join(outDir, `dlg_${Date.now()}_${i}.wav`);
    const synth = await synthesizeOfflineSpeechWav(text, wavPath, profile);
    const asset = await registerAsset(wavPath, 'dlg', `${speaker}: ${text.slice(0, 26)}`);
    next.assets[asset.id] = asset;
    const durUs = Math.max(200_000, asset.durationUs || Math.round(synth.durationSec * US_PER_SEC));

    const audId = `dlg_a_${Date.now()}_${i}`;
    next.clips[audId] = {
      id: audId,
      trackId: audioTrack.id,
      assetId: asset.id,
      kind: 'audio',
      name: `${speaker}: ${text.slice(0, 32)}`,
      timelineStartUs: cursorUs,
      durationUs: durUs,
      sourceStartUs: 0,
      sourceDurationUs: durUs,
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
    clipIds.push(audId);

    if (options.addCaptions !== false) {
      const txtId = `dlg_t_${Date.now()}_${i}`;
      next.clips[txtId] = {
        id: txtId,
        trackId: textTrack.id,
        assetId: null,
        kind: 'text',
        name: `${speaker}: ${text.slice(0, 28)}`,
        timelineStartUs: cursorUs,
        durationUs: durUs,
        sourceStartUs: 0,
        sourceDurationUs: durUs,
        locked: false,
        disabled: false,
        transform: { ...createDefaultTransform(), y: 0.34 },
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
          ...createDefaultTextStyle(`${speaker}: ${text}`),
          fontSize: 48,
          fontWeight: 800,
          backgroundColor: 'rgba(9,13,22,0.72)',
          shadowColor: profile.color,
          shadowBlur: 10,
        },
      };
      clipIds.push(txtId);
    }

    cursorUs += durUs + gapUs;
  }

  return {
    project: next,
    turnCount: clipIds.filter((id) => id.startsWith('dlg_a_')).length,
    totalDurationSec: Math.round(((cursorUs - startOriginUs) / US_PER_SEC) * 100) / 100,
    clipIds,
  };
}

export async function runAutoFilmDubPipeline(
  project: Project,
  options: {
    clipId?: string;
    sourceMode?: 'ocr' | 'asr' | 'script';
    targetLanguage?: string;
    voice?: string;
    scriptLines?: Array<{ startSec: number; endSec?: number; text: string; speaker?: string }>;
    preserveBgm?: boolean;
    bgmDuckDb?: number;
    addCaptions?: boolean;
  },
  dirs: { dataDir: string; tempDir: string; modelsDir: string; projectRoot: string },
  registerAsset: (filePath: string, prefix: string, displayName?: string) => Promise<MediaAsset>
): Promise<{
  project: Project;
  lineCount: number;
  stemsSeparated: boolean;
  bgmClipId: string | null;
  dubClipIds: string[];
  captionClipIds: string[];
}> {
  const next = structuredClone(project);
  const targetClip =
    (options.clipId ? next.clips[options.clipId] : undefined) ??
    Object.values(next.clips).find((c) => c.kind === 'video' && !c.disabled);
  if (!targetClip) throw new Error('No video clip found in project for Auto-Film Dubbing.');
  const asset = targetClip.assetId ? next.assets[targetClip.assetId] : undefined;
  if (!asset || !fs.existsSync(asset.sourcePath)) {
    throw new Error('Source media file missing for Auto-Film target clip.');
  }

  // 1. Separate Vocals & Instrumental BGM
  let stemsSeparated = false;
  let bgmClipId: string | null = null;
  const audioTrack = next.tracks.find((t) => t.type === 'audio') ?? next.tracks[0]!;
  const textTrack = next.tracks.find((t) => t.type === 'text') ?? next.tracks[0]!;

  if (asset.hasAudio && options.preserveBgm !== false) {
    try {
      const stemsDir = path.join(dirs.dataDir, 'stems');
      const stems = await separateStemsNode(asset.sourcePath, stemsDir);
      stemsSeparated = true;
      asset.vocalsStemPath = stems.vocalsPath;
      asset.instrumentalStemPath = stems.instrumentalPath;

      // Mute original clip vocal track & lay preserved instrumental bed under the new dub
      targetClip.audio.muted = true;
      const bgmAsset = await registerAsset(stems.instrumentalPath, 'af_bgm', `BGM · ${asset.name}`);
      next.assets[bgmAsset.id] = bgmAsset;
      const duckGain = Math.pow(10, Math.min(0, options.bgmDuckDb ?? -10) / 20);
      bgmClipId = `af_bgm_${Date.now()}`;
      next.clips[bgmClipId] = {
        id: bgmClipId,
        trackId: audioTrack.id,
        assetId: bgmAsset.id,
        kind: 'audio',
        name: `Auto-Film BGM (${options.bgmDuckDb ?? -10}dB)`,
        timelineStartUs: targetClip.timelineStartUs,
        durationUs: targetClip.durationUs,
        sourceStartUs: targetClip.sourceStartUs,
        sourceDurationUs: targetClip.sourceDurationUs,
        locked: false,
        disabled: false,
        transform: createDefaultTransform(),
        colorGrade: createDefaultColorGrade(),
        chromaKey: createDefaultChromaKey(),
        mask: createDefaultMask(),
        speed: createDefaultSpeed(),
        audio: { ...createDefaultAudioState(), volume: Number(duckGain.toFixed(3)) },
        keyframes: {},
        effects: [],
        aiMattingEnabled: false,
        autoReframeEnabled: false,
      };
    } catch {
      targetClip.audio.volume = 0.15;
    }
  }

  // 2. Collect timed lines via scriptLines, OCR, or ASR
  let lines: Array<{ startSec: number; endSec: number; text: string }> = [];
  if (options.scriptLines && options.scriptLines.length > 0) {
    lines = options.scriptLines
      .filter((l) => typeof l.text === 'string' && l.text.trim().length > 0)
      .map((l, idx, arr) => ({
        startSec: Math.max(0, Number(l.startSec ?? idx * 2.5)),
        endSec: Math.max(0.5, Number(l.endSec ?? arr[idx + 1]?.startSec ?? Number(l.startSec ?? 0) + 2.4)),
        text: l.text.trim(),
      }));
  } else if (options.sourceMode === 'ocr') {
    const ocr = await runVisionOcrSubtitles(asset.sourcePath, dirs.projectRoot, dirs.modelsDir);
    lines = ocr.lines.map((l) => ({ startSec: l.startSec, endSec: l.endSec, text: l.text }));
  } else {
    const caps = getAiCapabilities(dirs.projectRoot, dirs.modelsDir);
    let segments: TranscriptSegment[] = asset.transcript ?? [];
    if (segments.length === 0 && asset.hasAudio) {
      const asr = await transcribeMedia(
        asset,
        dirs.tempDir,
        dirs.modelsDir,
        options.targetLanguage ?? 'vi',
        caps.visionBinaryPath
      );
      segments = asr.segments;
      asset.transcript = segments;
    }
    lines = segments.map((s) => ({
      startSec: s.startUs / US_PER_SEC,
      endSec: s.endUs / US_PER_SEC,
      text: s.text.trim(),
    }));
  }

  // 3. Synthesize dub speech for every line and insert audio + captions
  const dubDir = path.join(dirs.dataDir, 'generated-audio', 'autofilm');
  const dubClipIds: string[] = [];
  const captionClipIds: string[] = [];

  for (let i = 0; i < lines.length; i++) {
    const line = lines[i]!;
    const wavPath = path.join(dubDir, `dub_${Date.now()}_${i}.wav`);
    const synth = await synthesizeOfflineSpeechWav(line.text, wavPath, { voice: options.voice ?? 'Linh' });
    const dubAsset = await registerAsset(wavPath, 'af_dub', `Dub #${i + 1}: ${line.text.slice(0, 24)}`);
    next.assets[dubAsset.id] = dubAsset;
    const startUs = targetClip.timelineStartUs + Math.round(line.startSec * US_PER_SEC);
    const durUs = Math.max(250_000, dubAsset.durationUs || Math.round(synth.durationSec * US_PER_SEC));

    const dubId = `af_dub_${Date.now()}_${i}`;
    next.clips[dubId] = {
      id: dubId,
      trackId: audioTrack.id,
      assetId: dubAsset.id,
      kind: 'audio',
      name: `Dub #${i + 1}: ${line.text.slice(0, 28)}`,
      timelineStartUs: startUs,
      durationUs: durUs,
      sourceStartUs: 0,
      sourceDurationUs: durUs,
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
    dubClipIds.push(dubId);

    if (options.addCaptions !== false) {
      const capId = `af_cap_${Date.now()}_${i}`;
      next.clips[capId] = {
        id: capId,
        trackId: textTrack.id,
        assetId: null,
        kind: 'text',
        name: line.text.slice(0, 32),
        timelineStartUs: startUs,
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
          fontSize: 52,
          fontWeight: 800,
          backgroundColor: 'rgba(9,13,22,0.72)',
          karaokeEnabled: true,
          karaokePreset: 'hormozi-pop',
        },
      };
      captionClipIds.push(capId);
    }
  }

  return {
    project: next,
    lineCount: lines.length,
    stemsSeparated,
    bgmClipId,
    dubClipIds,
    captionClipIds,
  };
}
