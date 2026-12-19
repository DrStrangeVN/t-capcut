// language: TypeScript, file: packages/engine/src/__tests__/v10-four-pillars.test.ts, runtime: Node.js 22+, target: T-CapCut Engine Tests
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import {
  US_PER_SEC,
  createDefaultAudioState,
  createDefaultChromaKey,
  createDefaultColorGrade,
  createDefaultMask,
  createDefaultSpeed,
  createDefaultTransform,
  type MediaAsset,
} from '@t-capcut/schema';
import { applyMotionTrackToClip } from '../ai.js';
import { applyProAudioEnhancement, buildDuckingVolumeKeyframes } from '../audio-ducking.js';
import { ProjectDatabase } from '../db.js';
import { generateAbHookVariants } from '../hook-factory.js';
import { shouldAutoGenerateProxy } from '../media.js';
import { applyTranscriptEdits, isFillerToken, type ProjectTranscriptDoc } from '../transcript-edit.js';
import { WatchFolderManager } from '../watch-folder.js';

function makeTempDir(prefix: string): string {
  return fs.mkdtempSync(path.join(os.tmpdir(), prefix));
}

test('Mũi 1: Transcript-Driven Editing removes fillers/silences, ripple-shifts clips, and adds 15ms crossfades', () => {
  const dir = makeTempDir('tcapcut_tx_');
  const db = new ProjectDatabase(path.join(dir, 'test.sqlite'));
  try {
    const p = db.createProject('proj_tx', 'Transcript Test');
    const vTrack = p.tracks.find((t) => t.type === 'video')!;
    const tTrack = p.tracks.find((t) => t.type === 'text')!;
    p.assets['a1'] = {
      id: 'a1',
      name: 'talk.mp4',
      kind: 'video',
      sourcePath: '/tmp/talk.mp4',
      durationUs: 6 * US_PER_SEC,
      width: 1080,
      height: 1920,
      fps: 30,
      hasAudio: true,
      fileSizeBytes: 5_000_000,
      createdAt: Date.now(),
      proxyStatus: 'none',
    };
    p.clips['v1'] = {
      id: 'v1',
      trackId: vTrack.id,
      assetId: 'a1',
      kind: 'video',
      name: 'Talk Clip',
      timelineStartUs: 0,
      durationUs: 6 * US_PER_SEC,
      sourceStartUs: 0,
      sourceDurationUs: 6 * US_PER_SEC,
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
    p.clips['txt_late'] = {
      id: 'txt_late',
      trackId: tTrack.id,
      assetId: null,
      kind: 'text',
      name: 'Late Caption',
      timelineStartUs: 4 * US_PER_SEC,
      durationUs: 1_500_000,
      sourceStartUs: 0,
      sourceDurationUs: 1_500_000,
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
      text: {
        text: 'Kết luận hay',
        fontFamily: 'Inter',
        fontSize: 48,
        fontWeight: 700,
        italic: false,
        color: '#FFFFFF',
        strokeColor: '#000000',
        strokeWidth: 2,
        backgroundColor: 'transparent',
        backgroundRadius: 8,
        backgroundPadding: 8,
        shadowColor: 'rgba(0,0,0,0.5)',
        shadowBlur: 4,
        shadowOffsetX: 0,
        shadowOffsetY: 2,
        align: 'center',
        letterSpacing: 0,
        lineHeight: 1.2,
        karaokeEnabled: false,
        karaokeActiveColor: '#FACC15',
        karaokePreset: 'none',
      },
    };

    assert.equal(isFillerToken('ừm'), true);
    assert.equal(isFillerToken('video'), false);

    const doc: ProjectTranscriptDoc = {
      projectId: p.id,
      language: 'vi',
      totalWords: 3,
      fillerCount: 1,
      silenceGapCount: 1,
      estimatedSavableSec: 1.5,
      words: [
        { wordId: 'w1', clipId: 'v1', assetId: 'a1', text: 'Xin', timelineStartUs: 0, timelineEndUs: 800_000, sourceStartUs: 0, sourceEndUs: 800_000, isFiller: false, isSilence: false },
        { wordId: 'w2', clipId: 'v1', assetId: 'a1', text: 'ừm', timelineStartUs: 1_000_000, timelineEndUs: 1_500_000, sourceStartUs: 1_000_000, sourceEndUs: 1_500_000, isFiller: true, isSilence: false },
        { wordId: 's1', clipId: 'v1', assetId: 'a1', text: '[im lặng 1.0s]', timelineStartUs: 2_500_000, timelineEndUs: 3_500_000, sourceStartUs: 2_500_000, sourceEndUs: 3_500_000, isFiller: false, isSilence: true },
        { wordId: 'w3', clipId: 'v1', assetId: 'a1', text: 'chào', timelineStartUs: 3_500_000, timelineEndUs: 4_200_000, sourceStartUs: 3_500_000, sourceEndUs: 4_200_000, isFiller: false, isSilence: false },
      ],
    };

    const res = applyTranscriptEdits(p, doc, { removeFillers: true, removeSilences: true, crossfadeMs: 15 });
    assert.equal(res.cutCount, 2);
    assert.equal(res.savedDurationSec, 1.5);
    assert.equal(res.crossfadeMs, 15);
    const vClips = Object.values(res.project.clips).filter((c) => c.kind === 'video').sort((a, b) => a.timelineStartUs - b.timelineStartUs);
    assert.equal(vClips.length, 3);
    assert.equal(vClips[0]!.audio.fadeOutUs, 15_000);
    assert.equal(vClips[1]!.audio.fadeInUs, 15_000);
    assert.equal(vClips[1]!.audio.fadeOutUs, 15_000);
    assert.equal(vClips[2]!.audio.fadeInUs, 15_000);
    // Late caption shifted back by 1.5s (4.0s -> 2.5s)
    assert.equal(res.project.clips['txt_late']!.timelineStartUs, 2_500_000);
  } finally {
    db.close();
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('Mũi 1: Auto-Proxy 4K trigger heuristic', () => {
  const base: MediaAsset = {
    id: 'm1',
    name: 'clip.mp4',
    kind: 'video',
    sourcePath: '/tmp/clip.mp4',
    durationUs: 10_000_000,
    width: 1920,
    height: 1080,
    fps: 30,
    hasAudio: true,
    fileSizeBytes: 12_000_000,
    createdAt: Date.now(),
    proxyStatus: 'none',
  };
  assert.equal(shouldAutoGenerateProxy(base), false);
  assert.equal(shouldAutoGenerateProxy({ ...base, width: 3840, height: 2160 }), true);
  assert.equal(shouldAutoGenerateProxy({ ...base, fps: 60 }), true);
  assert.equal(shouldAutoGenerateProxy({ ...base, fileSizeBytes: 95 * 1024 * 1024 }), true);
  assert.equal(shouldAutoGenerateProxy({ ...base, kind: 'audio', fileSizeBytes: 200 * 1024 * 1024 }), false);
});

test('Mũi 2: Vision Motion Track keyframes + Studio Voice Isolation & Auto-Ducking', async () => {
  const dir = makeTempDir('tcapcut_m2_');
  const db = new ProjectDatabase(path.join(dir, 'test.sqlite'));
  try {
    const p = db.createProject('proj_m2', 'Motion & Audio Test');
    const vTrack = p.tracks.find((t) => t.type === 'video')!;
    const tTrack = p.tracks.find((t) => t.type === 'text')!;
    const aTrack = p.tracks.find((t) => t.type === 'audio')!;

    p.assets['v_asset'] = {
      id: 'v_asset',
      name: 'speaker.mp4',
      kind: 'video',
      sourcePath: '/tmp/nonexistent_speaker.mp4',
      durationUs: 4 * US_PER_SEC,
      width: 1080,
      height: 1920,
      fps: 30,
      hasAudio: true,
      fileSizeBytes: 2_000_000,
      createdAt: Date.now(),
      proxyStatus: 'none',
      transcript: [{ id: 's1', startUs: 500_000, endUs: 2_500_000, text: 'Xin chào', words: [] }],
    };
    p.assets['m_asset'] = {
      id: 'm_asset',
      name: 'lofi_bg.wav',
      kind: 'audio',
      sourcePath: '/tmp/nonexistent_lofi.wav',
      durationUs: 4 * US_PER_SEC,
      width: 0,
      height: 0,
      fps: 0,
      hasAudio: true,
      fileSizeBytes: 1_000_000,
      createdAt: Date.now(),
      proxyStatus: 'none',
    };

    p.clips['vc1'] = {
      id: 'vc1',
      trackId: vTrack.id,
      assetId: 'v_asset',
      kind: 'video',
      name: 'Speaker Video',
      timelineStartUs: 0,
      durationUs: 4 * US_PER_SEC,
      sourceStartUs: 0,
      sourceDurationUs: 4 * US_PER_SEC,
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
    p.clips['tc1'] = {
      id: 'tc1',
      trackId: tTrack.id,
      assetId: null,
      kind: 'text',
      name: 'Pinned Label',
      timelineStartUs: 0,
      durationUs: 4 * US_PER_SEC,
      sourceStartUs: 0,
      sourceDurationUs: 4 * US_PER_SEC,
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
      text: {
        text: 'CEO',
        fontFamily: 'Inter',
        fontSize: 44,
        fontWeight: 800,
        italic: false,
        color: '#FFF',
        strokeColor: '#000',
        strokeWidth: 2,
        backgroundColor: 'transparent',
        backgroundRadius: 8,
        backgroundPadding: 8,
        shadowColor: 'rgba(0,0,0,0.6)',
        shadowBlur: 4,
        shadowOffsetX: 0,
        shadowOffsetY: 2,
        align: 'center',
        letterSpacing: 0,
        lineHeight: 1.2,
        karaokeEnabled: false,
        karaokeActiveColor: '#FACC15',
        karaokePreset: 'none',
      },
    };
    p.clips['mc1'] = {
      id: 'mc1',
      trackId: aTrack.id,
      assetId: 'm_asset',
      kind: 'audio',
      name: 'LoFi Beat',
      timelineStartUs: 0,
      durationUs: 4 * US_PER_SEC,
      sourceStartUs: 0,
      sourceDurationUs: 4 * US_PER_SEC,
      locked: false,
      disabled: false,
      transform: createDefaultTransform(),
      colorGrade: createDefaultColorGrade(),
      chromaKey: createDefaultChromaKey(),
      mask: createDefaultMask(),
      speed: createDefaultSpeed(),
      audio: { ...createDefaultAudioState(), volume: 0.6 },
      keyframes: {},
      effects: [],
      aiMattingEnabled: false,
      autoReframeEnabled: false,
    };

    const tracked = applyMotionTrackToClip(
      p,
      'vc1',
      'tc1',
      [
        { timeUs: 0, x: 0.25, y: 0.25, width: 0.2, height: 0.2, scale: 1.0, confidence: 0.95 },
        { timeUs: 1_000_000, x: 0.5, y: 0.5, width: 0.22, height: 0.22, scale: 1.1, confidence: 0.92 },
        { timeUs: 2_000_000, x: 0.75, y: 0.6, width: 0.24, height: 0.24, scale: 1.2, confidence: 0.9 },
      ],
      { followScale: true, smoothWindow: 1 }
    );
    assert.equal(tracked.keyframeCount, 3);
    assert.equal(tracked.project.clips['tc1']!.text?.pinToClipId, 'vc1');
    assert.equal(tracked.project.clips['tc1']!.keyframes.x![0]!.value, -0.5);
    assert.equal(tracked.project.clips['tc1']!.keyframes.scaleX!.length, 3);

    const kfs = buildDuckingVolumeKeyframes(p.clips['mc1']!, [{ startUs: 500_000, endUs: 2_500_000 }], -12);
    assert.equal(kfs.length, 4);
    assert.ok(kfs[1]!.value < kfs[0]!.value);

    const audioRes = await applyProAudioEnhancement(tracked.project, { voiceIsolation: true, autoDucking: true, duckAmountDb: -12 });
    assert.equal(audioRes.voiceClipsEnhanced, 1);
    assert.equal(audioRes.musicClipsDucked, 1);
    assert.equal(audioRes.project.clips['vc1']!.audio.voiceIsolation, true);
    assert.equal(audioRes.project.clips['mc1']!.audio.autoDucking, true);
    assert.ok((audioRes.project.clips['mc1']!.keyframes.volume?.length ?? 0) >= 4);
  } finally {
    db.close();
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('Mũi 4: A/B/C Viral Hook Generator & Watch-Folder Manager persistence', async () => {
  const dir = makeTempDir('tcapcut_m4_');
  const inbox = path.join(dir, 'inbox');
  const db = new ProjectDatabase(path.join(dir, 'test.sqlite'));
  const wf = new WatchFolderManager({
    db,
    dataDir: dir,
    cacheDir: path.join(dir, 'cache'),
    exportsDir: path.join(dir, 'exports'),
    tempDir: path.join(dir, 'tmp'),
    lutsDir: path.join(dir, 'luts'),
    presetsAssetsDir: path.join(dir, 'presets'),
    modelsDir: path.join(dir, 'models'),
    getVisionBinaryPath: () => null,
  });
  try {
    const base = db.createProject('proj_base', 'AI Video Tips');
    const ab = await generateAbHookVariants(db, base, {
      topic: 'AI Video Tips',
      renderVariants: false,
      exportsDir: path.join(dir, 'exports'),
      tempDir: path.join(dir, 'tmp'),
      lutsDir: path.join(dir, 'luts'),
      presetsAssetsDir: path.join(dir, 'presets'),
      modelsDir: path.join(dir, 'models'),
    });
    assert.equal(ab.variants.length, 3);
    assert.deepEqual(ab.variants.map((v) => v.variantKey), ['A', 'B', 'C']);
    assert.ok(ab.winner.retentionScore >= 0 && ab.winner.retentionScore <= 100);
    assert.ok(db.getProject(ab.variants[0]!.projectId));

    const rule = wf.addRule({
      name: 'TikTok Inbox',
      folderPath: inbox,
      recipe: 'tiktok-viral',
      aspectRatio: '9:16',
      generateAbHooks: true,
    });
    assert.equal(wf.listRules().length, 1);
    assert.equal(wf.toggleRule(rule.id, false)?.enabled, false);
    assert.equal(wf.removeRule(rule.id), true);
    assert.equal(wf.listRules().length, 0);
  } finally {
    wf.stopAll();
    db.close();
    fs.rmSync(dir, { recursive: true, force: true });
  }
});
