import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  US_PER_SEC,
  computeDurationFromSpeed,
  applyJsonPatch,
  createDefaultAudioState,
  createDefaultChromaKey,
  createDefaultColorGrade,
  createDefaultMask,
  createDefaultSpeed,
  createDefaultTextStyle,
  createDefaultTransform,
  createEmptyProject,
  createJsonPatch,
  evaluateCubicBezier,
  buildTemplatePackageFromProject,
  exportSubtitlesToASS,
  exportSubtitlesToSRT,
  exportToCapCutDraft,
  exportToFCPXML,
  exportToOTIO,
  importFromCapCutDraft,
  importFromCapCutDraftDetailed,
  importFromFCPXML,
  importFromOTIO,
  interpolateKeyframes,
  mapLocalTimelineToSourceUs,
  parseCubeLUT,
  parseSRT,
  projectRequiresWysiwyg,
  resolveEffectiveClips,
  type Clip,
} from '../index.js';

describe('@t-capcut/schema', () => {
  it('interpolates cubic bezier keyframes accurately', () => {
    assert.equal(evaluateCubicBezier(0, [0.42, 0, 0.58, 1]), 0);
    assert.equal(evaluateCubicBezier(1, [0.42, 0, 0.58, 1]), 1);
    const mid = evaluateCubicBezier(0.5, [0.42, 0, 0.58, 1]);
    assert.ok(Math.abs(mid - 0.5) < 0.02, `Expected ~0.5, got ${mid}`);

    const val = interpolateKeyframes(
      [
        { id: 'k1', timeUs: 0, value: 1.0, easing: [0, 0, 1, 1] },
        { id: 'k2', timeUs: 2 * US_PER_SEC, value: 2.0, easing: [0, 0, 1, 1] },
      ],
      1 * US_PER_SEC,
      1.0
    );
    assert.ok(Math.abs(val - 1.5) < 1e-4);
  });

  it('maps speed ramps and uniform reverse playback', () => {
    const clip: Clip = {
      id: 'c1',
      trackId: 'track_main',
      assetId: 'a1',
      kind: 'video',
      name: 'demo.mp4',
      timelineStartUs: 0,
      durationUs: 4 * US_PER_SEC,
      sourceStartUs: 1 * US_PER_SEC,
      sourceDurationUs: 8 * US_PER_SEC,
      locked: false,
      disabled: false,
      transform: createDefaultTransform(),
      colorGrade: createDefaultColorGrade(),
      chromaKey: createDefaultChromaKey(),
      mask: createDefaultMask(),
      speed: { ...createDefaultSpeed(), rate: 2 },
      audio: createDefaultAudioState(),
      keyframes: {},
      effects: [],
      aiMattingEnabled: false,
      autoReframeEnabled: false,
    };
    assert.equal(mapLocalTimelineToSourceUs(clip, 1 * US_PER_SEC), 3 * US_PER_SEC);
  });

  it('round-trips CapCut draft_content.json, FCPXML, OTIO, SRT, and ASS Karaoke', () => {
    const project = createEmptyProject('p_test', 'Test CapCut Roundtrip');
    project.assets['a1'] = {
      id: 'a1',
      name: 'clip.mp4',
      kind: 'video',
      sourcePath: '/tmp/clip.mp4',
      durationUs: 10 * US_PER_SEC,
      width: 1920,
      height: 1080,
      fps: 30,
      hasAudio: true,
      fileSizeBytes: 123456,
      createdAt: Date.now(),
      proxyStatus: 'none',
    };
    const vClip: Clip = {
      id: 'c_vid',
      trackId: 'track_main',
      assetId: 'a1',
      kind: 'video',
      name: 'clip.mp4',
      timelineStartUs: 0,
      durationUs: 5 * US_PER_SEC,
      sourceStartUs: 0,
      sourceDurationUs: 5 * US_PER_SEC,
      locked: false,
      disabled: false,
      transform: createDefaultTransform(),
      colorGrade: createDefaultColorGrade(),
      chromaKey: createDefaultChromaKey(),
      mask: createDefaultMask(),
      speed: createDefaultSpeed(),
      audio: createDefaultAudioState(),
      keyframes: {
        scaleX: [{ id: 'k1', timeUs: 0, value: 1.2, easing: [0.42, 0, 0.58, 1] }],
      },
      effects: [],
      aiMattingEnabled: false,
      autoReframeEnabled: false,
    };
    const tClip: Clip = {
      ...vClip,
      id: 'c_txt',
      trackId: 'track_text_1',
      assetId: null,
      kind: 'text',
      name: 'Xin chào Trí',
      keyframes: {},
      text: {
        ...createDefaultTextStyle('Xin chào Trí'),
        karaokeEnabled: true,
        words: [
          { text: 'Xin', startUs: 0, endUs: 400_000 },
          { text: 'chào', startUs: 400_000, endUs: 800_000 },
          { text: 'Trí', startUs: 800_000, endUs: 1_200_000 },
        ],
      },
    };
    project.clips[vClip.id] = vClip;
    project.clips[tClip.id] = tClip;

    const ccDraft = exportToCapCutDraft(project);
    assert.equal(ccDraft.materials.videos.length, 1);
    assert.equal(ccDraft.materials.texts.length, 1);
    const reimported = importFromCapCutDraft(ccDraft, 'p_reimported');
    assert.equal(Object.keys(reimported.clips).length, 2);
    assert.equal(reimported.clips['c_txt']?.text?.text, 'Xin chào Trí');

    const fcpxml = exportToFCPXML(project);
    assert.ok(fcpxml.includes('<fcpxml version="1.11">'));

    const otio = JSON.parse(exportToOTIO(project));
    assert.equal(otio.OTIO_SCHEMA, 'Timeline.1');

    const srt = exportSubtitlesToSRT([tClip]);
    assert.ok(srt.includes('Xin chào Trí'));
    const parsedSrt = parseSRT(srt);
    assert.equal(parsedSrt.length, 1);
    assert.equal(parsedSrt[0].words.length, 3);

    const ass = exportSubtitlesToASS([tClip]);
    assert.ok(ass.includes('\\kf40'));

    const fcpxmlImported = importFromFCPXML(fcpxml, 'p_fcpx');
    assert.ok(Object.keys(fcpxmlImported.clips).length >= 2);

    const otioImported = importFromOTIO(exportToOTIO(project), 'p_otio');
    assert.ok(Object.keys(otioImported.clips).length >= 2);

    const detailed = importFromCapCutDraftDetailed(
      {
        ...ccDraft,
        materials: {
          ...ccDraft.materials,
          transitions: [{ id: 'tr1', name: 'Flash White Cut', duration: 350_000 }],
          video_effects: [{ id: 'vfx1', name: 'Kodak Halation Glow' }],
        },
        tracks: ccDraft.tracks.map((tr) => ({
          ...tr,
          segments: tr.segments.map((sg) => ({ ...sg, extra_material_refs: ['tr1', 'vfx1'] })),
        })),
      },
      'p_cc2',
      () => false
    );
    assert.ok(detailed.report.compatibilityPct >= 80);
    assert.equal(detailed.report.missingMediaSlots.length, 1);
    assert.ok(Object.values(detailed.project.clips).some((c) => c.transitionIn?.type === 'flash_white'));
    assert.ok(Object.values(detailed.project.clips).some((c) => c.effects.some((e) => e.shaderId === 'halation')));

    const tplPkg = buildTemplatePackageFromProject(project, 'My Custom Template');
    assert.equal(tplPkg.format, 'tcapcut-template-v1');
    assert.equal(tplPkg.slots.length, 1);
  });

  it('parses a 3D .cube LUT file', () => {
    const cube = `TITLE "Teal Orange"
LUT_3D_SIZE 2
0.0 0.0 0.0
1.0 0.0 0.0
0.0 1.0 0.0
1.0 1.0 0.0
0.0 0.0 1.0
1.0 0.0 1.0
0.0 1.0 1.0
1.0 1.0 1.0`;
    const parsed = parseCubeLUT(cube);
    assert.equal(parsed.title, 'Teal Orange');
    assert.equal(parsed.size, 2);
    assert.equal(parsed.data.length, 24);
  });

  it('flattens compound clips with inherited offsets/transforms and round-trips RFC6902 JSON patches', () => {
    const project = createEmptyProject('p_cmp', 'Compound Test');
    const baseClip: Clip = {
      id: 'inner_1',
      trackId: 'track_main',
      assetId: 'a1',
      kind: 'video',
      name: 'clip1',
      timelineStartUs: 1_000_000,
      durationUs: 2_000_000,
      sourceStartUs: 0,
      sourceDurationUs: 2_000_000,
      locked: false,
      disabled: false,
      transform: { ...createDefaultTransform(), opacity: 0.5 },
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
    project.nestedTimelines = {
      cmp_1: {
        id: 'cmp_1',
        name: 'Nested',
        tracks: [{ ...project.tracks[3] }],
        clips: {
          inner_1: baseClip,
          inner_2: { ...baseClip, id: 'inner_2', timelineStartUs: 3_000_000 },
        },
      },
    };
    project.clips['c_cmp'] = {
      ...baseClip,
      id: 'c_cmp',
      kind: 'compound',
      assetId: null,
      compoundTimelineId: 'cmp_1',
      timelineStartUs: 5_000_000,
      durationUs: 4_000_000,
      transform: { ...createDefaultTransform(), opacity: 0.8 },
    };

    const flat = resolveEffectiveClips(project);
    assert.equal(flat.length, 2);
    assert.equal(flat[0].timelineStartUs, 5_000_000);
    assert.equal(flat[1].timelineStartUs, 7_000_000);
    assert.ok(Math.abs(flat[0].transform.opacity - 0.4) < 1e-6);

    const durCurve = computeDurationFromSpeed(4_000_000, {
      mode: 'curve',
      rate: 1,
      pitchPreserved: true,
      reverse: false,
      curvePoints: [{ position: 0, speed: 2 }, { position: 1, speed: 2 }],
    });
    assert.ok(Math.abs(durCurve - 2_000_000) < 10_000);

    const mutated = JSON.parse(JSON.stringify(project)) as typeof project;
    mutated.name = 'Updated Compound';
    mutated.clips['c_cmp'].transform.x = 0.25;
    const fwd = createJsonPatch(project, mutated);
    const inv = createJsonPatch(mutated, project);
    assert.ok(fwd.length === 2);
    assert.deepEqual(applyJsonPatch(project, fwd), mutated);
    assert.deepEqual(applyJsonPatch(mutated, inv), project);
  });

  it('imports and round-trips CapCut KFType keyframes with Bezier curves, speed ramps, audio effects, and beat markers', () => {
    const richDraft = {
      id: 'cc_v9_rich',
      name: 'CapCut Fidelity Draft',
      fps: 30,
      duration: 6_000_000,
      canvas_config: { width: 1080, height: 1920, ratio: '9:16' },
      materials: {
        videos: [
          { id: 'v1', path: '/tmp/v1.mp4', material_name: 'v1.mp4', duration: 6_000_000, width: 1080, height: 1920, type: 'video' as const },
        ],
        audios: [
          { id: 'a1', path: '/tmp/bgm.m4a', name: 'bgm.m4a', duration: 6_000_000 },
        ],
        texts: [],
        speeds: [
          {
            id: 'spd_curve_1',
            speed: 1,
            mode: 1,
            name: 'Montage',
            keep_tone: false,
            reverse: true,
            speed_points: [
              { time_fraction: 0, speed: 0.5 },
              { time_fraction: 0.5, speed: 3.0 },
              { time_fraction: 1, speed: 1.0 },
            ],
          },
        ],
        audio_effects: [
          { id: 'afx_1', name: 'Podcast Vocal Enhance', type: 'audio_effect' },
          { id: 'afx_2', name: 'Denoise Pro', denoise_level: 0.85 },
          { id: 'afx_3', name: 'Pitch Shift', pitch: 3 },
        ],
        audio_balances: [{ id: 'bal_1', pan: -0.35 }],
        beats: [
          {
            id: 'beats_1',
            user_beats: [500_000, 1_500_000],
            ai_beats: { beat_speed_infos: [{ time_us: 2_500_000 }, { time: 3_500_000 }] },
          },
        ],
      },
      tracks: [
        {
          id: 't_vid',
          type: 'video' as const,
          segments: [
            {
              id: 'seg_v1',
              material_id: 'v1',
              target_timerange: { start: 0, duration: 5_000_000 },
              source_timerange: { start: 0, duration: 5_000_000 },
              extra_material_refs: ['spd_curve_1'],
              common_keyframes: [
                {
                  id: 'kf_pos_x',
                  property_type: 'KFTypePositionX',
                  keyframe_list: [
                    { id: 'k1', time_offset: 0, values: [-0.2], curveType: 'Line' },
                    { id: 'k2', time_offset: 2_000_000, values: [0.3], curveType: 'Bezier', right_control: { x: 0.25, y: 0.1 }, left_control: { x: -0.25, y: 0.0 } },
                  ],
                },
                {
                  id: 'kf_scale',
                  property_type: 'KFTypeScale',
                  keyframe_list: [
                    { id: 'ks1', time_offset: 0, values: [1.0] },
                    { id: 'ks2', time_offset: 2_000_000, values: [1.35] },
                  ],
                },
                {
                  id: 'kf_rot',
                  property_type: 'KFTypeRotation',
                  keyframe_list: [{ id: 'kr1', time_offset: 1_000_000, values: [12] }],
                },
              ],
            },
          ],
        },
        {
          id: 't_aud',
          type: 'audio' as const,
          segments: [
            {
              id: 'seg_a1',
              material_id: 'a1',
              target_timerange: { start: 1_000_000, duration: 4_000_000 },
              source_timerange: { start: 500_000, duration: 4_000_000 },
              extra_material_refs: ['afx_1', 'afx_2', 'afx_3', 'bal_1', 'beats_1'],
            },
          ],
        },
      ],
    };

    const { project, report } = importFromCapCutDraftDetailed(richDraft, 'p_rich');
    const vClip = project.clips['seg_v1']!;
    const aClip = project.clips['seg_a1']!;

    assert.equal(vClip.speed.mode, 'curve');
    assert.equal(vClip.speed.presetName, 'montage');
    assert.equal(vClip.speed.reverse, true);
    assert.equal(vClip.speed.pitchPreserved, false);
    assert.equal(vClip.speed.curvePoints.length, 3);
    assert.equal(vClip.keyframes.x?.length, 2);
    assert.deepEqual(vClip.keyframes.x?.[0]?.easing, [0, 0, 1, 1]);
    assert.deepEqual(vClip.keyframes.x?.[1]?.easing, [0.25, 0.1, 0.75, 1]);
    assert.equal(vClip.keyframes.scaleX?.length, 2);
    assert.equal(vClip.keyframes.scaleY?.length, 2);
    assert.equal(vClip.keyframes.rotation?.[0]?.value, 12);

    assert.equal(aClip.audio.voicePreset, 'podcast');
    assert.equal(aClip.audio.denoise, true);
    assert.equal(aClip.audio.pitchSemitones, 3);
    assert.equal(aClip.audio.pan, -0.35);

    const beatMarkers = project.markers.filter((m) => m.kind === 'beat');
    assert.equal(beatMarkers.length, 4);
    // Source beat 500_000 at seg sourceStart 500_000 -> timelineStart 1_000_000
    assert.equal(beatMarkers[0]!.timeUs, 1_000_000);
    assert.equal(report.keyframeCount, 5);
    assert.equal(report.speedRampCount, 1);
    assert.equal(report.audioEffectCount, 4);
    assert.equal(report.beatMarkerCount, 4);

    // Bidirectional export preserves speed curve, audio effects, beats, and Bezier KFType
    const exported = exportToCapCutDraft(project);
    assert.ok(exported.materials.speeds.some((s) => s.mode === 1 && (s.curve_infos?.length ?? 0) === 3));
    assert.ok((exported.materials.audio_effects?.length ?? 0) >= 3);
    assert.ok((exported.materials.beats?.length ?? 0) >= 1);
    const reimported = importFromCapCutDraftDetailed(exported, 'p_rt');
    assert.equal(reimported.project.clips['seg_v1']?.speed.mode, 'curve');
    assert.equal(reimported.project.clips['seg_a1']?.audio.voicePreset, 'podcast');
    assert.equal(reimported.project.markers.filter((m) => m.kind === 'beat').length, 4);

    // Regression: real CapCut segment-paired Bezier handles (k[0].right_control + k[1].left_control) & external beats_path
    const capcutNativeDraft = {
      id: 'cc_native_bezier',
      name: 'Native Bezier & Beats Path',
      fps: 30,
      duration: 4_000_000,
      canvas_config: { width: 1080, height: 1920, ratio: '9:16' },
      materials: {
        videos: [{ id: 'v1', path: '/tmp/v1.mp4', material_name: 'v1.mp4', duration: 4_000_000, width: 1080, height: 1920, type: 'video' as const }],
        audios: [{ id: 'a1', path: '/tmp/a1.m4a', name: 'a1.m4a', duration: 4_000_000 }],
        texts: [],
        speeds: [],
        beats: [{ id: 'b_ext', ai_beats: { beats_path: '/draft/Resources/beats.json' } }],
      },
      tracks: [
        {
          id: 't_v',
          type: 'video' as const,
          segments: [
            {
              id: 's1',
              material_id: 'v1',
              target_timerange: { start: 0, duration: 4_000_000 },
              source_timerange: { start: 0, duration: 4_000_000 },
              common_keyframes: [
                {
                  id: 'kf_x',
                  property_type: 'KFTypePositionX',
                  keyframe_list: [
                    { id: 'p0', time_offset: 0, values: [-0.3], curveType: 'Bezier', right_control: { x: 0.35, y: 0.05 }, left_control: { x: 0, y: 0 } },
                    { id: 'p1', time_offset: 2_000_000, values: [0.3], curveType: 'Bezier', right_control: { x: 0, y: 0 }, left_control: { x: -0.2, y: -0.1 } },
                  ],
                },
              ],
            },
          ],
        },
        {
          id: 't_a',
          type: 'audio' as const,
          segments: [
            {
              id: 'sa1',
              material_id: 'a1',
              target_timerange: { start: 0, duration: 4_000_000 },
              source_timerange: { start: 0, duration: 4_000_000 },
              extra_material_refs: ['b_ext'],
            },
          ],
        },
      ],
    };
    const nativeImp = importFromCapCutDraftDetailed(
      capcutNativeDraft,
      'p_native',
      undefined,
      undefined,
      (bp) => (bp.endsWith('beats.json') ? JSON.stringify({ beat_times: [400_000, 1_200_000, 2_000_000] }) : null)
    );
    assert.deepEqual(nativeImp.project.clips['s1']?.keyframes.x?.[0]?.easing, [0.35, 0.05, 0.8, 0.9]);
    assert.equal(nativeImp.report.beatMarkerCount, 3);
  });

  it('assesses WYSIWYG parity requirements accurately', () => {
    const clean = createEmptyProject('p_clean', 'Clean');
    assert.equal(projectRequiresWysiwyg(clean).required, false);
    assert.equal(projectRequiresWysiwyg(clean).recommendedMode, 'hardware');

    clean.clips['stk_gif'] = {
      id: 'stk_gif',
      trackId: 'track_overlay_1',
      assetId: null,
      kind: 'sticker',
      name: 'Fire GIF',
      timelineStartUs: 0,
      durationUs: 2_000_000,
      sourceStartUs: 0,
      sourceDurationUs: 2_000_000,
      locked: false,
      disabled: false,
      transform: createDefaultTransform(),
      colorGrade: createDefaultColorGrade(),
      chromaKey: createDefaultChromaKey(),
      mask: createDefaultMask(),
      speed: createDefaultSpeed(),
      audio: createDefaultAudioState(),
      keyframes: {},
      sticker: {
        presetId: 'stk_cc_fire',
        category: 'badge',
        name: 'Fire',
        primaryColor: '#fff',
        secondaryColor: '#000',
        imageFilename: 'stk_cc_015_34373.gif',
      },
      effects: [{ id: 'fx1', name: 'VHS', shaderId: 'vhs', intensity: 0.7, speed: 1 }],
      aiMattingEnabled: false,
      autoReframeEnabled: false,
    };
    const res = projectRequiresWysiwyg(clean);
    assert.equal(res.required, true);
    assert.equal(res.recommendedMode, 'wysiwyg-pipe');
    assert.ok(res.reasons.includes('Animated GIF/WebP Stickers'));
    assert.ok(res.reasons.includes('WebGL2 VFX Shaders'));
  });
});
