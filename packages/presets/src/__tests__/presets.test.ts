import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import path from 'node:path';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { fileURLToPath } from 'node:url';
import { createEmptyProject, type MediaAsset } from '@t-capcut/schema';
import {
  VFX_CATALOG,
  BODY_EFFECTS_CATALOG,
  TRANSITIONS_CATALOG,
  LUTS_CATALOG,
  TEXT_CATALOG,
  TEXT_TEMPLATES_CATALOG,
  STICKERS_CATALOG,
  AUDIO_MUSIC_CATALOG,
  AUDIO_SFX_CATALOG,
  ALL_AUDIO_CATALOG,
  STOCK_MEDIA_CATALOG,
  DEMO_SCENES_CATALOG,
  VIDEO_TEMPLATES_CATALOG,
  SUB_TEMPLATES_CATALOG,
  CAPCUT_FONTS_CATALOG,
  CAPCUT_CLONED_LUTS,
  CAPCUT_CLONED_WORDARTS,
  CAPCUT_CLONED_KARAOKES,
  CAPCUT_CLONED_TEXT_TEMPLATES,
  CAPCUT_CLONED_STICKERS,
  CAPCUT_CLONED_TEMPLATES,
  CLIP_ANIM_IN_CATALOG,
  CLIP_ANIM_OUT_CATALOG,
  CLIP_ANIM_COMBO_CATALOG,
  LUT_BY_ID,
  AUDIO_BY_ID,
  VFX_BY_ID,
  TRANSITION_BY_ID,
  buildTextStyleFromPreset,
  applyVideoTemplateToProject,
  insertSubTemplateAtPlayhead,
  buildAutoBeatMontageProject,
  DEFAULT_BRAND_KITS,
  applyBrandKitToProject,
  SCRIPT_BLUEPRINTS,
  parseScriptToScenes,
} from '../index.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ASSETS_DIR = path.resolve(__dirname, '../../assets');

test('all creative catalog counts, unique IDs, and cross-references match v8.0.0 CapCut Vault specification', () => {
  assert.equal(VFX_CATALOG.length, 80);
  assert.equal(BODY_EFFECTS_CATALOG.length, 18);
  assert.equal(TRANSITIONS_CATALOG.length, 50);
  assert.equal(LUTS_CATALOG.length, 36 + CAPCUT_CLONED_LUTS.length);
  assert.ok(CAPCUT_CLONED_LUTS.length >= 400, `Expected >=400 cloned CapCut LUTs, got ${CAPCUT_CLONED_LUTS.length}`);
  assert.equal(TEXT_CATALOG.length, 65 + 22 + CAPCUT_CLONED_WORDARTS.length + CAPCUT_CLONED_KARAOKES.length);
  assert.ok(CAPCUT_CLONED_WORDARTS.length >= 100);
  assert.ok(CAPCUT_CLONED_KARAOKES.length >= 80);
  assert.equal(TEXT_TEMPLATES_CATALOG.length, 30 + CAPCUT_CLONED_TEXT_TEMPLATES.length);
  assert.equal(STICKERS_CATALOG.length, 80 + CAPCUT_CLONED_STICKERS.length);
  assert.ok(CAPCUT_CLONED_STICKERS.length >= 50);
  assert.ok(CAPCUT_FONTS_CATALOG.length >= 40);
  assert.equal(AUDIO_MUSIC_CATALOG.length, 45);
  assert.equal(AUDIO_SFX_CATALOG.length, 100);
  assert.equal(STOCK_MEDIA_CATALOG.length, 32);
  assert.equal(VIDEO_TEMPLATES_CATALOG.length, 100);
  assert.equal(CAPCUT_CLONED_TEMPLATES.length, 38);
  assert.equal(SUB_TEMPLATES_CATALOG.length, 32);
  assert.ok(CLIP_ANIM_IN_CATALOG.length + CLIP_ANIM_OUT_CATALOG.length + CLIP_ANIM_COMBO_CATALOG.length >= 48);

  const textIds = new Set(TEXT_CATALOG.map((t) => t.id));
  const stickerIds = new Set(STICKERS_CATALOG.map((s) => s.id));
  const animInIds = new Set(CLIP_ANIM_IN_CATALOG.map((a) => a.id));
  const animOutIds = new Set(CLIP_ANIM_OUT_CATALOG.map((a) => a.id));
  const animComboIds = new Set(CLIP_ANIM_COMBO_CATALOG.map((a) => a.id));
  for (const tpl of VIDEO_TEMPLATES_CATALOG) {
    assert.ok(LUT_BY_ID[tpl.lutId], `Invalid lutId ${tpl.lutId} in ${tpl.id}`);
    assert.ok(AUDIO_BY_ID[tpl.musicId], `Invalid musicId ${tpl.musicId} in ${tpl.id}`);
    assert.equal(tpl.previewVideoUrl, `/template-previews/${tpl.id}.mp4`);
    assert.equal(tpl.previewPosterUrl, `/template-previews/${tpl.id}.webp`);
    assert.ok(!/like\+follow|zubayer|efxran/i.test(JSON.stringify(tpl.texts)), `Spam subtitle found in ${tpl.id}`);
    for (const s of tpl.slots) {
      if (s.vfxId) assert.ok(VFX_BY_ID[s.vfxId], `Invalid vfxId ${s.vfxId} in ${tpl.id}`);
      if (s.transitionId) assert.ok(TRANSITION_BY_ID[s.transitionId], `Invalid transitionId ${s.transitionId} in ${tpl.id}`);
      if (s.animation?.in) assert.ok(animInIds.has(s.animation.in), `Invalid animIn ${s.animation.in} in ${tpl.id}`);
      if (s.animation?.out) assert.ok(animOutIds.has(s.animation.out), `Invalid animOut ${s.animation.out} in ${tpl.id}`);
      if (s.animation?.combo) assert.ok(animComboIds.has(s.animation.combo), `Invalid animCombo ${s.animation.combo} in ${tpl.id}`);
    }
    for (const tx of tpl.texts) {
      assert.ok(textIds.has(tx.presetId), `Invalid text presetId ${tx.presetId} in ${tpl.id}`);
    }
    for (const stk of tpl.stickers ?? []) {
      assert.ok(stickerIds.has(stk.presetId), `Invalid sticker presetId ${stk.presetId} in ${tpl.id}`);
    }
    for (const sfx of tpl.sfxEvents ?? []) {
      assert.ok(AUDIO_BY_ID[sfx.sfxId], `Invalid sfxId ${sfx.sfxId} in ${tpl.id}`);
    }
  }

  const textTplIds = new Set(TEXT_TEMPLATES_CATALOG.map((t) => t.id));
  for (const sub of SUB_TEMPLATES_CATALOG) {
    if (sub.textTemplateId) assert.ok(textTplIds.has(sub.textTemplateId), `Invalid textTemplateId ${sub.textTemplateId} in ${sub.id}`);
    if (sub.stickerId) assert.ok(stickerIds.has(sub.stickerId), `Invalid stickerId ${sub.stickerId} in ${sub.id}`);
    if (sub.sfxId) assert.ok(AUDIO_BY_ID[sub.sfxId], `Invalid sfxId ${sub.sfxId} in ${sub.id}`);
    if (sub.vfxId) assert.ok(VFX_BY_ID[sub.vfxId], `Invalid vfxId ${sub.vfxId} in ${sub.id}`);
  }

  const uniqueIds = (items: Array<{ id: string }>) => new Set(items.map((x) => x.id)).size === items.length;
  assert.equal(uniqueIds(VFX_CATALOG), true);
  assert.equal(uniqueIds(BODY_EFFECTS_CATALOG), true);
  assert.equal(uniqueIds(TRANSITIONS_CATALOG), true);
  assert.equal(uniqueIds(LUTS_CATALOG), true);
  assert.equal(uniqueIds(TEXT_CATALOG), true);
  assert.equal(uniqueIds(TEXT_TEMPLATES_CATALOG), true);
  assert.equal(uniqueIds(STICKERS_CATALOG), true);
  assert.equal(uniqueIds(ALL_AUDIO_CATALOG), true);
  assert.equal(uniqueIds(VIDEO_TEMPLATES_CATALOG), true);
  assert.equal(uniqueIds(SUB_TEMPLATES_CATALOG), true);

  const lottieStickers = STICKERS_CATALOG.filter((s) => s.category === 'lottie');
  assert.ok(lottieStickers.length >= 6);
  for (const ls of lottieStickers) {
    assert.ok(ls.lottieJson && JSON.parse(ls.lottieJson).layers.length > 0);
  }
});

test('music tracks have valid BPM-aligned beat grids & text presets produce valid TextStyleState', () => {
  for (const track of AUDIO_MUSIC_CATALOG) {
    assert.ok(track.bpm >= 65 && track.bpm <= 155, `Expected valid BPM for ${track.id}`);
    assert.ok(track.durationSec >= 30, `Expected studio length >=30s for ${track.id}`);
    assert.ok(track.beatsUs.length >= 30, `Expected full beat markers for ${track.id}`);
    assert.ok(track.structure && track.structure.outroStartUs > track.structure.dropUs);
  }
  const style = buildTextStyleFromPreset(TEXT_CATALOG[0]!);
  assert.ok(style.fontSize > 20);
  assert.ok(style.karaokePreset);
});

test('applyVideoTemplateToProject stamps slot metadata, applies Brand Kit idempotently, and builds Auto-Beat Montage', () => {
  const base = createEmptyProject('proj-test', 'Template Test');
  const tpl = VIDEO_TEMPLATES_CATALOG.find((t) => t.id === 'tpl_v7_tiktok_shop_live')!;
  assert.ok(tpl);
  const mockA: MediaAsset = {
    id: 'asset-a',
    name: 'a.mp4',
    kind: 'video',
    sourcePath: '/tmp/a.mp4',
    durationUs: 10_000_000,
    width: 1080,
    height: 1920,
    fps: 30,
    hasAudio: true,
    fileSizeBytes: 1024,
    createdAt: Date.now(),
    proxyStatus: 'ready',
  };
  const mockB: MediaAsset = {
    id: 'asset-b',
    name: 'b.png',
    kind: 'image',
    sourcePath: '/tmp/b.png',
    durationUs: 5_000_000,
    width: 1080,
    height: 1920,
    fps: 30,
    hasAudio: false,
    fileSizeBytes: 512,
    createdAt: Date.now(),
    proxyStatus: 'ready',
  };
  const mockMus: MediaAsset = {
    id: 'mus_beat_tiktok128',
    name: 'Neon TikTok Pulse 128',
    kind: 'audio',
    sourcePath: '/tmp/mus.m4a',
    durationUs: 16_000_000,
    width: 0,
    height: 0,
    fps: 30,
    hasAudio: true,
    fileSizeBytes: 2048,
    createdAt: Date.now(),
    proxyStatus: 'ready',
    beatsUs: AUDIO_MUSIC_CATALOG[3]!.beatsUs,
  };

  const updated = applyVideoTemplateToProject(base, tpl, [mockA, mockB], mockMus, {
    textOverrides: { 0: 'FLASH SALE 99K' },
    textPositions: { 0: -0.28 },
    slotTransforms: { 0: { scale: 1.35, x: 0.12, y: -0.08, fillMode: 'fit' } },
  });

  assert.equal(updated.templateId, tpl.id);
  assert.equal(updated.settings.width, 1080);
  assert.equal(updated.settings.height, 1920);
  const allClips = Object.values(updated.clips);
  const videoClips = allClips.filter((c) => c.kind === 'video' || c.kind === 'image');
  assert.equal(videoClips.length, tpl.slots.length);
  assert.equal(videoClips[0]!.templateSlotIndex, 0);
  assert.equal(videoClips[0]!.templateSlotLabel, tpl.slots[0]!.label);
  assert.equal(videoClips[0]!.transform.fillMode, 'fit');
  assert.ok(Math.abs(videoClips[0]!.transform.scaleX - 1.35) < 0.001);
  assert.ok(Math.abs(videoClips[0]!.transform.x - 0.12) < 0.001);
  assert.ok(Math.abs(videoClips[0]!.transform.y - (-0.08)) < 0.001);
  const overriddenTextClip = allClips.find((c) => c.kind === 'text' && c.text?.text === 'FLASH SALE 99K');
  assert.ok(overriddenTextClip);
  assert.ok(Math.abs(overriddenTextClip.transform.y - (-0.28)) < 0.001);

  // Verify distinct CapCut speed-ramp curves + live Stage-2 customization options (lutIntensity, keepOriginalAudio, pacingScale, musicVolume)
  const velTpl = VIDEO_TEMPLATES_CATALOG.find((t) => t.id === 'tpl_velocity_edit')!;
  const velProj = applyVideoTemplateToProject(base, velTpl, [mockA, mockB], mockMus, {
    lutIntensity: 0.45,
    keepOriginalAudio: false,
    musicVolume: 0.55,
    pacingScale: 1.25,
  });
  const velClips = Object.values(velProj.clips)
    .filter((c) => c.kind === 'video' || c.kind === 'image')
    .sort((a, b) => (a.templateSlotIndex ?? 0) - (b.templateSlotIndex ?? 0));
  const velAudio = Object.values(velProj.clips).find((c) => c.kind === 'audio');
  assert.equal(velAudio?.audio.volume, 0.55);
  assert.equal(velClips[0]!.speed.presetName, 'hero');
  assert.equal(velClips[1]!.speed.presetName, 'montage');
  assert.equal(velClips[3]!.speed.presetName, 'bullet');
  assert.notDeepEqual(velClips[0]!.speed.curvePoints, velClips[1]!.speed.curvePoints);
  assert.notDeepEqual(velClips[1]!.speed.curvePoints, velClips[3]!.speed.curvePoints);
  assert.equal(velClips[0]!.colorGrade.lutIntensity, 0.45);
  assert.equal(velClips[0]!.audio.muted, true);
  assert.equal(velClips[0]!.durationUs, Math.round(velTpl.slots[0]!.durationUs / 1.25));

  // Sub-template insertion
  const subRes = insertSubTemplateAtPlayhead(updated, 'sub_v7_intro_glass', 0, { titleOverride: 'XIN CHÀO' });
  assert.ok(subRes.insertedClipIds.length >= 1);

  // Brand Kit idempotency
  const kit = DEFAULT_BRAND_KITS[0]!;
  const bk1 = applyBrandKitToProject(subRes.project, kit);
  const bk2 = applyBrandKitToProject(bk1.project, kit);
  assert.equal(bk2.project.brandKitId, kit.id);
  assert.equal(bk2.watermarkClipId, 'brand_kit_watermark');
  assert.equal(Object.keys(bk1.project.clips).length, Object.keys(bk2.project.clips).length);

  // Auto-Beat Montage (new v7 styles: commercial + hypercut)
  const montage = buildAutoBeatMontageProject(base, {
    assets: [mockA, mockB],
    musicAsset: mockMus,
    style: 'hypercut',
    titleText: 'HYPERCUT DEMO',
  });
  assert.ok(Object.values(montage.clips).length >= 3);
});

test('parseScriptToScenes splits Vietnamese scripts cleanly and handles edge cases', () => {
  assert.deepEqual(parseScriptToScenes('   '), []);
  const scenes = parseScriptToScenes(SCRIPT_BLUEPRINTS[0]!.sampleScript);
  assert.equal(scenes.length, 4);
  assert.equal(scenes[0]!.heading, 'Hook');
  assert.ok(scenes[0]!.durationSec >= 2.4 && scenes[0]!.durationSec <= 8.5);
  assert.equal(scenes[0]!.transitionId, undefined);
  assert.ok(scenes[1]!.transitionId);

  // Single long paragraph fallback splits on sentences
  const paraScenes = parseScriptToScenes(
    'Câu đầu tiên mở màn thật ấn tượng để giữ chân người xem. Câu thứ hai giải thích lợi ích cốt lõi một cách dễ hiểu và trực quan. Câu thứ ba kêu gọi hành động ngay lập tức.'
  );
  assert.equal(paraScenes.length, 3);

  // Standalone [Heading] lines merge with following narration instead of becoming literal "[Hook]"
  const standaloneScenes = parseScriptToScenes('[Hook]\nMở đầu cực cuốn.\n[CTA]:\nBấm lưu video ngay!');
  assert.equal(standaloneScenes.length, 2);
  assert.equal(standaloneScenes[0]!.heading, 'Hook');
  assert.equal(standaloneScenes[0]!.narration, 'Mở đầu cực cuốn.');
  assert.equal(standaloneScenes[1]!.heading, 'CTA');
  assert.equal(standaloneScenes[1]!.narration, 'Bấm lưu video ngay!');
});

test('all embedded offline .cube LUTs, CapCut fonts/stickers, .m4a Audio, and Stock MP4 files exist on disk and are non-empty', async () => {
  for (const lut of LUTS_CATALOG) {
    const p = path.join(ASSETS_DIR, 'luts', lut.filename);
    const stat = await fs.stat(p);
    assert.ok(stat.size > 1000, `Missing or empty LUT: ${lut.filename}`);
  }
  // Verify authentic cloned CapCut .cube header & 17^3 entries on sampled LUTs
  for (const sampleLut of CAPCUT_CLONED_LUTS.slice(0, 10)) {
    const txt = await fs.readFile(path.join(ASSETS_DIR, 'luts', sampleLut.filename), 'utf8');
    assert.match(txt, /LUT_3D_SIZE 17/);
    const dataLines = txt.trim().split('\n').filter((l) => /^[0-9]/.test(l));
    assert.equal(dataLines.length, 17 * 17 * 17, `Expected 4913 RGB lines in ${sampleLut.filename}`);
  }
  for (const font of CAPCUT_FONTS_CATALOG) {
    const p = path.join(ASSETS_DIR, 'fonts', font.filename);
    const stat = await fs.stat(p);
    assert.ok(stat.size > 2048, `Missing or empty CapCut font: ${font.filename}`);
  }
  for (const stk of CAPCUT_CLONED_STICKERS) {
    assert.ok(stk.imageFilename, `Missing imageFilename on ${stk.id}`);
    const p = path.join(ASSETS_DIR, 'stickers', stk.imageFilename);
    const stat = await fs.stat(p);
    assert.ok(stat.size > 300, `Missing or empty CapCut sticker: ${stk.imageFilename}`);
  }
  for (const audio of ALL_AUDIO_CATALOG) {
    const p = path.join(ASSETS_DIR, 'audio', audio.filename);
    const stat = await fs.stat(p);
    assert.ok(stat.size > 1000, `Missing or empty audio: ${audio.filename}`);
  }
  for (const stk of STOCK_MEDIA_CATALOG) {
    const p = path.join(ASSETS_DIR, 'stock', stk.filename);
    const stat = await fs.stat(p);
    assert.ok(stat.size > 1000, `Missing or empty stock clip: ${stk.filename}`);
  }
  for (const demo of DEMO_SCENES_CATALOG) {
    const p = path.join(ASSETS_DIR, 'demo', demo.filename);
    const stat = await fs.stat(p);
    assert.ok(stat.size > 1000, `Missing or empty demo clip: ${demo.filename}`);
  }
  // Verify v8.0.0 CapCut Vault asset parity script --check passes
  const execFileAsync = promisify(execFile);
  const genScript = path.resolve(__dirname, '../../scripts/generate-assets.mjs');
  const { stdout } = await execFileAsync(process.execPath, [genScript, '--check']);
  assert.match(stdout, /Verified v8\.0\.0 CapCut Vault parity/);
});

test('new storyboards have distinct, playable shot lists and local sources', async () => {
  const stories = VIDEO_TEMPLATES_CATALOG.filter(t => t.id.startsWith('tpl_story_'));
  const linked = VIDEO_TEMPLATES_CATALOG.filter(t => t.id.startsWith('tpl_link_'));
  assert.equal(stories.length, 36);
  assert.equal(linked.length, 16);
  assert.equal(new Set(VIDEO_TEMPLATES_CATALOG.map(t=>t.id)).size, 100);
  for(const t of [...stories, ...linked]) {
    const sceneIds = t.sceneIds;
    assert.ok(sceneIds);
    assert.equal(sceneIds.length,t.slots.length);
    const end = t.slots.reduce((sum,s)=>sum+s.durationUs,0);
    assert.ok(t.texts.every(x=>x.startUs+x.durationUs<=end));
    for(const id of sceneIds) await fs.access(new URL('../../assets/template-scenes/'+id+'.webp',import.meta.url));
  }
});

test('music and effects stop with the last frame, including short clips at 1.25x',()=>{
  const t=VIDEO_TEMPLATES_CATALOG.find(x=>x.id==='tpl_story_onair')!;
  const image:MediaAsset={id:'still',name:'a.jpg',kind:'image',sourcePath:'a.jpg',durationUs:10_000_000,
    width:1920,height:1080,fps:24,hasAudio:false,fileSizeBytes:50,createdAt:0,proxyStatus:'ready'};
  const music:MediaAsset={...image,kind:'audio',id:'music',hasAudio:true};
  const p=applyVideoTemplateToProject(createEmptyProject('p','Intro'),t,[image,image],music,{
    pacingScale:1.25,sfxAssetsById:{[t.sfxEvents![0]!.sfxId]:{...music,id:'effect'}},
  });
  assert.equal(Math.max(...Object.values(p.clips).map(c=>c.timelineStartUs+c.durationUs)),3_000_000);
});
