import fs from 'node:fs';
import path from 'node:path';
import {
  US_PER_SEC,
  createDefaultAudioState,
  createDefaultChromaKey,
  createDefaultColorGrade,
  createDefaultMask,
  createDefaultSpeed,
  createDefaultTextStyle,
  createDefaultTransform,
  type AnimatableProperty,
  type Clip,
  type MediaAsset,
  type Project,
  type ShaderEffectInstance,
  type StickerState,
} from '@t-capcut/schema';
import {
  AUDIO_BY_ID,
  BODY_EFFECTS_CATALOG,
  LUT_BY_ID,
  STICKERS_CATALOG,
  STOCK_BY_ID,
  TEXT_CATALOG,
  TEXT_TEMPLATES_CATALOG,
  TRANSITION_BY_ID,
  VFX_BY_ID,
  buildComposedTextStyle,
  buildTextStyleFromPreset,
} from '@t-capcut/presets';
import type { McpToolContext } from './types.js';

export async function handleEditingMcpTool(
  ctx: McpToolContext,
  name: string,
  args: Record<string, unknown>,
  client: string
): Promise<{ handled: boolean; result?: unknown }> {
  if (name === 'tcapcut_import_media') {
    const project = ctx.requireProject(args.projectId);
    const filePath = String(args.filePath ?? '');
    if (!filePath || !fs.existsSync(filePath)) {
      throw new Error(`File does not exist on disk: "${filePath}"`);
    }
    const asset = await ctx.registerMediaFile(filePath, 'asset');
    project.assets[asset.id] = asset;
    let clipId: string | null = null;
    if (args.addToTimeline !== false) {
      const desiredType = args.trackType || (asset.kind === 'audio' ? 'audio' : 'video');
      const track =
        (desiredType === 'video' ? project.tracks.find((t) => t.isMain) : project.tracks.find((t) => t.type === desiredType)) ??
        project.tracks[0]!;
      const endUs = Object.values(project.clips)
        .filter((c) => c.trackId === track.id)
        .reduce((m, c) => Math.max(m, c.timelineStartUs + c.durationUs), 0);
      const startUs = typeof args.startSec === 'number' ? Math.round(args.startSec * US_PER_SEC) : endUs;
      clipId = `clip_${Date.now()}_${Math.random().toString(36).slice(2, 5)}`;
      project.clips[clipId] = {
        id: clipId,
        trackId: track.id,
        assetId: asset.id,
        kind: asset.kind === 'audio' ? 'audio' : asset.kind === 'image' ? 'image' : 'video',
        name: asset.name,
        timelineStartUs: startUs,
        durationUs: asset.durationUs,
        sourceStartUs: 0,
        sourceDurationUs: asset.durationUs,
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
    }
    ctx.commitProject(project.id, `MCP Import ${asset.name}`, project, client);
    return { handled: true, result: { ok: true, assetId: asset.id, clipId, durationSec: asset.durationUs / US_PER_SEC, kind: asset.kind } };
  }

  if (name === 'tcapcut_add_stock_media') {
    const project = ctx.requireProject(args.projectId);
    const preset = STOCK_BY_ID[String(args.presetId ?? '')];
    if (!preset) throw new Error(`Unknown stock presetId "${args.presetId}".`);
    const stockFile = path.join(ctx.opts.presetsAssetsDir, 'stock', preset.filename);
    if (!fs.existsSync(stockFile)) throw new Error(`Stock file missing on disk: ${stockFile}`);
    const asset = await ctx.registerMediaFile(stockFile, `stock_${preset.id}`, preset.name);
    project.assets[asset.id] = asset;
    const isOverlay = preset.category === 'overlay';
    const targetTrack =
      (isOverlay ? project.tracks.find((t) => t.type === 'overlay') : project.tracks.find((t) => t.isMain)) ??
      project.tracks[0]!;
    const endUs = Object.values(project.clips)
      .filter((c) => c.trackId === targetTrack.id)
      .reduce((m, c) => Math.max(m, c.timelineStartUs + c.durationUs), 0);
    const startUs = typeof args.startSec === 'number' ? Math.round(args.startSec * US_PER_SEC) : isOverlay ? 0 : endUs;
    const durUs = typeof args.durationSec === 'number' ? Math.round(args.durationSec * US_PER_SEC) : asset.durationUs;
    const clipId = `stkclip_${Date.now()}_${Math.random().toString(36).slice(2, 5)}`;
    const isGreenScreen = preset.id === 'stk_m_ovl_greenscreen';
    project.clips[clipId] = {
      id: clipId,
      trackId: targetTrack.id,
      assetId: asset.id,
      kind: 'video',
      name: preset.name,
      timelineStartUs: startUs,
      durationUs: durUs,
      sourceStartUs: 0,
      sourceDurationUs: Math.min(durUs, asset.durationUs),
      locked: false,
      disabled: false,
      transform: { ...createDefaultTransform(), blendMode: preset.blendMode ?? 'normal' },
      colorGrade: createDefaultColorGrade(),
      chromaKey: isGreenScreen ? { enabled: true, colorHex: '#00ff00', similarity: 0.34, smoothness: 0.12, spillSuppression: 0.4 } : createDefaultChromaKey(),
      mask: createDefaultMask(),
      speed: createDefaultSpeed(),
      audio: createDefaultAudioState(),
      keyframes: {},
      effects: [],
      aiMattingEnabled: false,
      autoReframeEnabled: false,
    };
    ctx.commitProject(project.id, `MCP Add Stock: ${preset.name}`, project, client);
    return { handled: true, result: { ok: true, clipId, assetId: asset.id, blendMode: preset.blendMode ?? 'normal', chromaKeyAutoEnabled: isGreenScreen } };
  }

  if (name === 'tcapcut_add_builtin_audio') {
    const project = ctx.requireProject(args.projectId);
    const preset = AUDIO_BY_ID[String(args.presetId ?? '')];
    if (!preset) throw new Error(`Unknown audio presetId "${args.presetId}".`);
    const audioFile = path.join(ctx.opts.presetsAssetsDir, 'audio', preset.filename);
    if (!fs.existsSync(audioFile)) throw new Error(`Audio file missing: ${audioFile}`);
    const asset = await ctx.registerMediaFile(audioFile, `aud_${preset.id}`, preset.name);
    asset.beatsUs = preset.beatsUs;
    project.assets[asset.id] = asset;
    const audioTrack = project.tracks.find((t) => t.type === 'audio') ?? project.tracks[project.tracks.length - 1]!;
    const startUs = Math.round(Number(args.startSec ?? 0) * US_PER_SEC);
    const durUs = typeof args.durationSec === 'number' ? Math.round(args.durationSec * US_PER_SEC) : asset.durationUs;
    const clipId = `audclip_${Date.now()}_${Math.random().toString(36).slice(2, 5)}`;
    project.clips[clipId] = {
      id: clipId,
      trackId: audioTrack.id,
      assetId: asset.id,
      kind: 'audio',
      name: preset.name,
      timelineStartUs: startUs,
      durationUs: durUs,
      sourceStartUs: 0,
      sourceDurationUs: Math.min(durUs, asset.durationUs),
      locked: false,
      disabled: false,
      transform: createDefaultTransform(),
      colorGrade: createDefaultColorGrade(),
      chromaKey: createDefaultChromaKey(),
      mask: createDefaultMask(),
      speed: createDefaultSpeed(),
      audio: {
        ...createDefaultAudioState(),
        volume: typeof args.volume === 'number' ? args.volume : preset.kind === 'music' ? 0.72 : 0.9,
        fadeInUs: typeof args.fadeInSec === 'number' ? Math.round(args.fadeInSec * US_PER_SEC) : 0,
        fadeOutUs: typeof args.fadeOutSec === 'number' ? Math.round(args.fadeOutSec * US_PER_SEC) : preset.kind === 'music' ? 600_000 : 0,
      },
      keyframes: {},
      effects: [],
      aiMattingEnabled: false,
      autoReframeEnabled: false,
    };
    if (preset.kind === 'music' && args.addBeatMarkers !== false) {
      preset.beatsUs.slice(0, 60).forEach((bUs, bi) => {
        if (bUs <= durUs) {
          project.markers.push({ id: `mb_${clipId}_${bi}`, timeUs: startUs + bUs, label: `Beat ${bi + 1}`, color: '#FFD60A', kind: 'beat' });
        }
      });
    }
    ctx.commitProject(project.id, `MCP Add Audio: ${preset.name}`, project, client);
    return { handled: true, result: { ok: true, clipId, assetId: asset.id, bpm: preset.bpm, durationSec: durUs / US_PER_SEC } };
  }

  if (name === 'tcapcut_add_text_clip') {
    const project = ctx.requireProject(args.projectId);
    const textTrack = project.tracks.find((t) => t.type === 'text') ?? project.tracks[0]!;
    const text = String(args.text ?? 'T-CapCut Title');
    const startUs = Math.round(Number(args.startSec ?? 0) * US_PER_SEC);
    const durationUs = Math.round(Number(args.durationSec ?? 3) * US_PER_SEC);
    const presetId = args.presetId ? String(args.presetId) : null;
    let style = createDefaultTextStyle(text);
    let defaultY = 0.3;
    if (presetId) {
      const composed = TEXT_TEMPLATES_CATALOG.find((t) => t.id === presetId);
      const simple = TEXT_CATALOG.find((t) => t.id === presetId);
      if (composed) {
        style = buildComposedTextStyle(composed, text, args.subtitleText ? String(args.subtitleText) : undefined);
        defaultY = composed.defaultY;
      } else if (simple) {
        style = buildTextStyleFromPreset(simple, text);
        defaultY = simple.defaultY;
      }
    }
    if (args.subtitleText !== undefined) style.subtitleText = String(args.subtitleText);
    if (args.karaokeEnabled !== undefined) style.karaokeEnabled = Boolean(args.karaokeEnabled);
    if (args.glowColor) style.glowColor = String(args.glowColor);
    if (typeof args.glowStrength === 'number') style.glowStrength = args.glowStrength;
    const clipId = `txt_${Date.now()}_${Math.random().toString(36).slice(2, 5)}`;
    project.clips[clipId] = {
      id: clipId,
      trackId: textTrack.id,
      assetId: null,
      kind: 'text',
      name: text.slice(0, 28),
      timelineStartUs: startUs,
      durationUs,
      sourceStartUs: 0,
      sourceDurationUs: durationUs,
      locked: false,
      disabled: false,
      transform: {
        ...createDefaultTransform(),
        x: typeof args.x === 'number' ? args.x : 0,
        y: typeof args.y === 'number' ? args.y : defaultY,
      },
      colorGrade: createDefaultColorGrade(),
      chromaKey: createDefaultChromaKey(),
      mask: createDefaultMask(),
      speed: createDefaultSpeed(),
      audio: createDefaultAudioState(),
      keyframes: {},
      text: style,
      effects: [],
      aiMattingEnabled: false,
      autoReframeEnabled: false,
    };
    ctx.commitProject(project.id, `MCP Add Text: ${text.slice(0, 24)}`, project, client);
    return { handled: true, result: { ok: true, clipId, presetId } };
  }

  if (name === 'tcapcut_add_sticker_clip') {
    const project = ctx.requireProject(args.projectId);
    const preset = STICKERS_CATALOG.find((s) => s.id === String(args.presetId ?? ''));
    if (!preset) throw new Error(`Unknown sticker presetId "${args.presetId}".`);
    const track = project.tracks.find((t) => t.type === 'text') ?? project.tracks.find((t) => t.type === 'overlay') ?? project.tracks[0]!;
    const startUs = Math.round(Number(args.startSec ?? 0) * US_PER_SEC);
    const durationUs = Math.round(Number(args.durationSec ?? 3) * US_PER_SEC);
    const clipId = `stk_${Date.now()}_${Math.random().toString(36).slice(2, 5)}`;
    const scale = typeof args.scale === 'number' ? args.scale : 1;
    project.clips[clipId] = {
      id: clipId,
      trackId: track.id,
      assetId: null,
      kind: 'sticker',
      name: preset.name,
      timelineStartUs: startUs,
      durationUs,
      sourceStartUs: 0,
      sourceDurationUs: durationUs,
      locked: false,
      disabled: false,
      transform: {
        ...createDefaultTransform(),
        x: typeof args.x === 'number' ? args.x : 0,
        y: typeof args.y === 'number' ? args.y : 0,
        scaleX: scale,
        scaleY: scale,
      },
      colorGrade: createDefaultColorGrade(),
      chromaKey: createDefaultChromaKey(),
      mask: createDefaultMask(),
      speed: createDefaultSpeed(),
      audio: createDefaultAudioState(),
      keyframes: {},
      sticker: {
        presetId: preset.presetId,
        category: preset.category,
        name: preset.name,
        label: preset.label,
        primaryColor: preset.primaryColor,
        secondaryColor: preset.secondaryColor,
        particleType: preset.particleType ?? null,
        iconType: preset.iconType,
        imageFilename: preset.imageFilename,
        lottieJson: preset.lottieJson ?? null,
        lottieDurationSec: preset.lottieDurationSec,
        animationIn: (args.animationIn as StickerState['animationIn']) ?? 'pop',
        animationOut: (args.animationOut as StickerState['animationOut']) ?? 'fade',
        animationLoop: (args.animationLoop as StickerState['animationLoop']) ?? 'none',
      },
      effects: [],
      aiMattingEnabled: false,
      autoReframeEnabled: false,
    };
    ctx.commitProject(project.id, `MCP Add Sticker: ${preset.name}`, project, client);
    return { handled: true, result: { ok: true, clipId, imageFilename: preset.imageFilename ?? null } };
  }

  if (name === 'tcapcut_update_clip') {
    const project = ctx.requireProject(args.projectId);
    const clip = project.clips[String(args.clipId ?? '')];
    if (!clip) throw new Error(`Clip "${args.clipId}" not found.`);
    if (typeof args.startSec === 'number') clip.timelineStartUs = Math.max(0, Math.round(args.startSec * US_PER_SEC));
    if (typeof args.durationSec === 'number') clip.durationUs = Math.max(100_000, Math.round(args.durationSec * US_PER_SEC));
    if (typeof args.disabled === 'boolean') clip.disabled = args.disabled;
    if (args.transform && typeof args.transform === 'object') Object.assign(clip.transform, args.transform);
    if (args.colorGrade && typeof args.colorGrade === 'object') Object.assign(clip.colorGrade, args.colorGrade);
    if (args.mask && typeof args.mask === 'object') Object.assign(clip.mask, args.mask);
    if (args.chromaKey && typeof args.chromaKey === 'object') Object.assign(clip.chromaKey, args.chromaKey);
    if (args.speed && typeof args.speed === 'object') Object.assign(clip.speed, args.speed);
    if (args.audio && typeof args.audio === 'object') Object.assign(clip.audio, args.audio);
    if (args.animation && typeof args.animation === 'object') clip.animation = { ...(clip.animation ?? {}), ...args.animation };
    if (args.text && typeof args.text === 'object' && clip.text) Object.assign(clip.text, args.text);
    if (args.sticker && typeof args.sticker === 'object' && clip.sticker) Object.assign(clip.sticker, args.sticker);
    ctx.commitProject(project.id, `MCP Update Clip: ${clip.name}`, project, client);
    return { handled: true, result: { ok: true, clipId: clip.id, name: clip.name } };
  }

  if (name === 'tcapcut_split_clip') {
    const project = ctx.requireProject(args.projectId);
    const clip = project.clips[String(args.clipId ?? '')];
    if (!clip) throw new Error(`Clip "${args.clipId}" not found.`);
    const splitUs = Math.round(Number(args.splitSec) * US_PER_SEC);
    if (splitUs <= clip.timelineStartUs + 80_000 || splitUs >= clip.timelineStartUs + clip.durationUs - 80_000) {
      throw new Error(`splitSec (${args.splitSec}s) must lie strictly inside clip bounds.`);
    }
    const leftDur = splitUs - clip.timelineStartUs;
    const rightDur = clip.durationUs - leftDur;
    const rightId = `${clip.id}_r_${Date.now().toString(36).slice(-4)}`;
    const rightClip: Clip = {
      ...JSON.parse(JSON.stringify(clip)),
      id: rightId,
      timelineStartUs: splitUs,
      durationUs: rightDur,
      sourceStartUs: clip.sourceStartUs + leftDur,
      sourceDurationUs: rightDur,
      transitionIn: null,
    };
    clip.durationUs = leftDur;
    clip.sourceDurationUs = leftDur;
    project.clips[rightId] = rightClip;
    ctx.commitProject(project.id, `MCP Split Clip: ${clip.name}`, project, client);
    return { handled: true, result: { ok: true, leftClipId: clip.id, rightClipId: rightId, splitSec: args.splitSec } };
  }

  if (name === 'tcapcut_delete_clip') {
    const project = ctx.requireProject(args.projectId);
    const clipId = String(args.clipId ?? '');
    const clip = project.clips[clipId];
    if (!clip) throw new Error(`Clip "${clipId}" not found.`);
    delete project.clips[clipId];
    if (args.ripple) {
      for (const other of Object.values(project.clips)) {
        if (other.trackId === clip.trackId && other.timelineStartUs > clip.timelineStartUs) {
          other.timelineStartUs = Math.max(0, other.timelineStartUs - clip.durationUs);
        }
      }
    }
    ctx.commitProject(project.id, `MCP Delete Clip: ${clip.name}`, project, client);
    return { handled: true, result: { ok: true, deletedClipId: clipId, ripple: Boolean(args.ripple) } };
  }

  if (name === 'tcapcut_add_effect') {
    const project = ctx.requireProject(args.projectId);
    const shaderId = String(args.shaderId ?? '');
    const preset = VFX_BY_ID[shaderId] ?? BODY_EFFECTS_CATALOG.find((b) => b.id === shaderId);
    const fxName = preset?.name ?? shaderId;
    const fxInst: ShaderEffectInstance = {
      id: `fx_${Date.now()}_${Math.random().toString(36).slice(2, 5)}`,
      name: fxName,
      shaderId,
      intensity: typeof args.intensity === 'number' ? args.intensity : 0.72,
      speed: typeof args.speed === 'number' ? args.speed : 1.0,
      scale: typeof args.scale === 'number' ? args.scale : 1.0,
      enabled: true,
      scope: (args.scope as ShaderEffectInstance['scope']) ?? 'all',
    };
    if (args.clipId) {
      const clip = project.clips[String(args.clipId)];
      if (!clip) throw new Error(`Clip "${args.clipId}" not found.`);
      clip.effects.push(fxInst);
      ctx.commitProject(project.id, `MCP Add FX ${fxName}`, project, client);
      return { handled: true, result: { ok: true, clipId: clip.id, effectId: fxInst.id } };
    }
    const effectTrack = project.tracks.find((t) => t.type === 'effect') ?? project.tracks[0]!;
    const startUs = Math.round(Number(args.startSec ?? 0) * US_PER_SEC);
    const durUs = Math.round(Number(args.durationSec ?? 3) * US_PER_SEC);
    const clipId = `fxclip_${Date.now()}`;
    project.clips[clipId] = {
      id: clipId,
      trackId: effectTrack.id,
      assetId: null,
      kind: 'effect',
      name: `FX: ${fxName}`,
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
      effects: [fxInst],
      aiMattingEnabled: false,
      autoReframeEnabled: false,
    };
    ctx.commitProject(project.id, `MCP Add Effect Track: ${fxName}`, project, client);
    return { handled: true, result: { ok: true, clipId, effectId: fxInst.id } };
  }

  if (name === 'tcapcut_apply_lut') {
    const project = ctx.requireProject(args.projectId);
    const lutId = String(args.lutId ?? '');
    const lut = LUT_BY_ID[lutId];
    if (!lut) throw new Error(`Unknown lutId "${lutId}".`);
    const intensity = typeof args.intensity === 'number' ? args.intensity : 0.85;
    const targets = args.clipId
      ? [project.clips[String(args.clipId)]].filter((c): c is Clip => Boolean(c))
      : Object.values(project.clips).filter((c) => c.kind === 'video' || c.kind === 'image');
    if (targets.length === 0) throw new Error('No visual clips found to apply LUT.');
    for (const c of targets) {
      c.colorGrade.lutId = lut.id;
      c.colorGrade.lutName = lut.title;
      c.colorGrade.lutIntensity = intensity;
    }
    ctx.commitProject(project.id, `MCP Apply LUT: ${lut.title}`, project, client);
    return { handled: true, result: { ok: true, lutId: lut.id, appliedCount: targets.length } };
  }

  if (name === 'tcapcut_add_transition') {
    const project = ctx.requireProject(args.projectId);
    const clip = project.clips[String(args.clipId ?? '')];
    if (!clip) throw new Error(`Clip "${args.clipId}" not found.`);
    const trans = TRANSITION_BY_ID[String(args.transitionId ?? '')];
    if (!trans) throw new Error(`Unknown transitionId "${args.transitionId}".`);
    clip.transitionIn = {
      id: `tr_${Date.now()}`,
      name: trans.name,
      type: trans.id,
      durationUs: typeof args.durationSec === 'number' ? Math.round(args.durationSec * US_PER_SEC) : trans.defaultDurationUs,
    };
    ctx.commitProject(project.id, `MCP Transition: ${trans.name}`, project, client);
    return { handled: true, result: { ok: true, clipId: clip.id, transition: clip.transitionIn } };
  }

  if (name === 'tcapcut_add_keyframe') {
    const project = ctx.requireProject(args.projectId);
    const clip = project.clips[String(args.clipId ?? '')];
    if (!clip) throw new Error(`Clip "${args.clipId}" not found.`);
    const prop = String(args.property) as AnimatableProperty;
    const timeUs = Math.max(0, Math.round(Number(args.localTimeSec) * US_PER_SEC));
    const val = Number(args.value);
    const easing: [number, number, number, number] =
      Array.isArray(args.easing) && args.easing.length === 4
        ? [Number(args.easing[0]), Number(args.easing[1]), Number(args.easing[2]), Number(args.easing[3])]
        : [0.42, 0, 0.58, 1];
    const list = [...(clip.keyframes[prop] ?? [])].filter((k) => Math.abs(k.timeUs - timeUs) > 15_000);
    const kfId = `kf_${Date.now()}_${Math.random().toString(36).slice(2, 5)}`;
    list.push({ id: kfId, timeUs, value: val, easing });
    list.sort((a, b) => a.timeUs - b.timeUs);
    clip.keyframes[prop] = list;
    ctx.commitProject(project.id, `MCP Keyframe ${prop}`, project, client);
    return { handled: true, result: { ok: true, clipId: clip.id, property: prop, keyframeCount: list.length } };
  }

  if (name === 'tcapcut_replace_clip_media') {
    const project = ctx.requireProject(args.projectId);
    const clipId = String(args.clipId ?? '');
    const filePath = typeof args.filePath === 'string' ? args.filePath.trim() : '';
    const assetIdArg = typeof args.assetId === 'string' ? args.assetId.trim() : '';
    const next = JSON.parse(JSON.stringify(project)) as Project;
    const clip = next.clips[clipId];
    if (!clip) throw new Error(`Clip not found: ${clipId}`);
    let asset: MediaAsset | null = assetIdArg ? (next.assets[assetIdArg] ?? ctx.opts.db.findAssetById(assetIdArg) ?? null) : null;
    if (!asset) {
      if (!filePath || !fs.existsSync(filePath)) throw new Error(`Replacement file not found: ${filePath || '(empty)'}`);
      asset = await ctx.registerMediaFile(filePath, 'swap');
    }
    next.assets[asset.id] = asset;
    clip.assetId = asset.id;
    clip.kind = asset.kind === 'image' ? 'image' : asset.kind === 'audio' ? 'audio' : 'video';
    const slipUs = Math.max(0, Math.round(Number(args.sourceStartSec ?? 0) * US_PER_SEC));
    clip.sourceStartUs = asset.kind === 'image' ? 0 : Math.min(slipUs, Math.max(0, asset.durationUs - clip.durationUs));
    clip.sourceDurationUs = asset.kind === 'image' ? clip.durationUs : Math.min(clip.durationUs, Math.max(100_000, asset.durationUs - clip.sourceStartUs));
    const saved = ctx.commitProject(project.id, `MCP Swap Media: ${clip.name}`, next, client);
    return { handled: true, result: { ok: true, clipId, newAssetId: asset.id, assetName: asset.name, clipCount: Object.keys(saved.clips).length } };
  }

  if (name === 'tcapcut_batch_edit_texts') {
    const project = ctx.requireProject(args.projectId);
    const edits = Array.isArray(args.edits) ? (args.edits as Array<Record<string, unknown>>) : [];
    const next = JSON.parse(JSON.stringify(project)) as Project;
    let updated = 0;
    for (const ed of edits) {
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
      if (typeof ed.color === 'string') c.text.color = ed.color;
      if (typeof ed.fontSize === 'number') c.text.fontSize = ed.fontSize;
      updated++;
    }
    const saved = ctx.commitProject(project.id, `MCP Batch Text Edit (${updated})`, next, client);
    return { handled: true, result: { ok: true, updated, projectId: saved.id } };
  }

  if (name === 'tcapcut_ripple_delete_range') {
    const project = ctx.requireProject(args.projectId);
    const startUs = Math.max(0, Math.round(Number(args.startSec ?? 0) * US_PER_SEC));
    const endUs = Math.max(startUs, Math.round(Number(args.endSec ?? 0) * US_PER_SEC));
    const spanUs = endUs - startUs;
    if (spanUs < 50_000) throw new Error('Ripple delete range must be at least 0.05s.');
    const next = JSON.parse(JSON.stringify(project)) as Project;
    const targetTrackId =
      (typeof args.trackId === 'string' && args.trackId.trim()) ||
      next.tracks.find((t) => t.isMain)?.id ||
      next.tracks[0]?.id;
    let modified = 0;
    const shiftWords = (clip: Clip, deltaUs: number): void => {
      if (clip.text?.words && Array.isArray(clip.text.words)) {
        clip.text.words = clip.text.words.map((w) => ({
          ...w,
          startUs: Math.max(0, w.startUs + deltaUs),
          endUs: Math.max(50_000, w.endUs + deltaUs),
        }));
      }
    };
    for (const c of Object.values(next.clips)) {
      if (c.trackId !== targetTrackId || c.locked) continue;
      const cStart = c.timelineStartUs;
      const cEnd = cStart + c.durationUs;
      const rate = c.speed?.mode === 'uniform' ? Math.max(0.1, c.speed.rate || 1) : 1;
      if (cEnd <= startUs) continue;
      if (cStart >= endUs) {
        const nextStart = Math.max(0, cStart - spanUs);
        shiftWords(c, nextStart - cStart);
        c.timelineStartUs = nextStart;
        modified++;
      } else if (cStart >= startUs && cEnd <= endUs) {
        delete next.clips[c.id];
        modified++;
      } else if (cStart < startUs && cEnd > endUs) {
        const leftDur = startUs - cStart;
        const rightDur = cEnd - endUs;
        if (rightDur >= 50_000) {
          const rightClip: Clip = {
            ...JSON.parse(JSON.stringify(c)),
            id: `${c.id}_rip_${Math.random().toString(36).slice(2, 6)}`,
            timelineStartUs: startUs,
            durationUs: rightDur,
            sourceStartUs: c.sourceStartUs + Math.round((endUs - cStart) * rate),
            sourceDurationUs: Math.max(50_000, Math.round(rightDur * rate)),
          };
          next.clips[rightClip.id] = rightClip;
        }
        if (leftDur < 50_000) delete next.clips[c.id];
        else {
          c.durationUs = leftDur;
          c.sourceDurationUs = Math.max(50_000, Math.round(leftDur * rate));
        }
        modified++;
      } else if (cStart < startUs && cEnd > startUs) {
        const leftDur = startUs - cStart;
        if (leftDur < 50_000) delete next.clips[c.id];
        else {
          c.durationUs = leftDur;
          c.sourceDurationUs = Math.max(50_000, Math.round(leftDur * rate));
        }
        modified++;
      } else if (cStart < endUs && cEnd > endUs) {
        const trimmed = endUs - cStart;
        const remDur = c.durationUs - trimmed;
        if (remDur < 50_000) delete next.clips[c.id];
        else {
          shiftWords(c, startUs - cStart);
          c.timelineStartUs = startUs;
          c.sourceStartUs += Math.round(trimmed * rate);
          c.durationUs = remDur;
          c.sourceDurationUs = Math.max(50_000, Math.round(remDur * rate));
        }
        modified++;
      }
    }
    const saved = ctx.commitProject(project.id, `MCP Ripple Delete ${(startUs / US_PER_SEC).toFixed(1)}s-${(endUs / US_PER_SEC).toFixed(1)}s`, next, client);
    return { handled: true, result: { ok: true, removedSec: Number((spanUs / US_PER_SEC).toFixed(2)), modifiedClips: modified, clipCount: Object.keys(saved.clips).length } };
  }

  return { handled: false };
}
