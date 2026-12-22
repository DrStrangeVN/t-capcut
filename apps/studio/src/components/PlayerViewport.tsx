import React, { useEffect, useRef, useState } from 'react';
import {
  Activity,
  Circle,
  Copy,
  Crop,
  Eye,
  Film,
  FlipHorizontal2,
  Maximize,
  Maximize2,
  Pause,
  Pipette,
  Play,
  RotateCcw,
  RotateCw,
  Scissors,
  ScrollText,
  SkipBack,
  SkipForward,
  Sparkles,
  SplitSquareHorizontal,
  Trash2,
  Type,
} from 'lucide-react';
import {
  US_PER_SEC,
  evaluateBezierMaskAtTime,
  getClipPropertyAtTime,
  isClipAudioAudible,
  mapLocalTimelineToSourceUs,
  resolveEffectiveClips,
  type BezierMaskPoint,
  type MaskState,
} from '@t-capcut/schema';
import type { ComposedTextTemplate, StickerPreset, StockMediaPreset, TextPreset, VfxPreset } from '@t-capcut/presets';
import { assetMediaUrl, engineApi } from '../engine/api';
import { AudioGraphEngine } from '../engine/AudioGraphEngine';
import { renderAllOverlays2D, subscribeOverlayAssetReady } from '../engine/OverlayRenderer';
import { playbackClock } from '../engine/PlaybackClock';
import {
  applyMaskGizmoDrag,
  clientToNormalizedCanvas,
  clipUvToStageNorm,
  computeClipFitFactors,
  computeMaskGizmoStageBox,
  projectDeltaToMaskLocal,
  stageDeltaToClipUvDelta,
  type ClipFitFactors,
  type ClipStageTransformInput,
} from '../engine/proControlsHelpers';
import { WebGLCompositor } from '../engine/WebGLCompositor';
import { useEditorStore } from '../store/useEditorStore';
import { TeleprompterOverlay } from './TeleprompterOverlay';
import { VideoScopesPanel } from './VideoScopesPanel';

function formatTimecode(us: number): string {
  const totalMs = Math.max(0, Math.floor(us / 1000));
  const ms = Math.floor((totalMs % 1000) / 10);
  const s = Math.floor(totalMs / 1000) % 60;
  const m = Math.floor(totalMs / 60_000) % 60;
  const h = Math.floor(totalMs / 3_600_000);
  return `${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}.${String(ms).padStart(2, '0')}`;
}

type GizmoDragState =
  | {
      kind: 'move';
      clipId: string;
      startX: number;
      startY: number;
      origX: number;
      origY: number;
    }
  | {
      kind: 'scale';
      clipId: string;
      centerClientX: number;
      centerClientY: number;
      startDist: number;
      origScaleX: number;
      origScaleY: number;
    }
  | {
      kind: 'rotate';
      clipId: string;
      centerClientX: number;
      centerClientY: number;
      startAngle: number;
      origRotation: number;
    }
  | {
      kind: 'compare';
    }
  | {
      kind: 'mask-move';
      clipId: string;
      startX: number;
      startY: number;
      origMask: MaskState;
      clipTransform: ClipStageTransformInput;
      fit: ClipFitFactors;
    }
  | {
      kind: 'mask-resize';
      clipId: string;
      startX: number;
      startY: number;
      signX: 1 | -1;
      signY: 1 | -1;
      origMask: MaskState;
      clipTransform: ClipStageTransformInput;
      fit: ClipFitFactors;
    }
  | {
      kind: 'mask-rotate';
      clipId: string;
      centerClientX: number;
      centerClientY: number;
      startAngle: number;
      flipSign: 1 | -1;
      origMask: MaskState;
    }
  | {
      kind: 'bezier-pt';
      clipId: string;
      pointIdx: number;
      handle: 'anchor' | 'in' | 'out';
      startX: number;
      startY: number;
      origPoints: BezierMaskPoint[];
      clipTransform: ClipStageTransformInput;
      fit: ClipFitFactors;
      localUs: number;
    }
  | {
      kind: 'brush-paint';
      clipId: string;
      strokeId: string;
    };

export const PlayerViewport: React.FC = () => {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const overlayCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const stageRef = useRef<HTMLDivElement | null>(null);
  const timecodeRef = useRef<HTMLSpanElement | null>(null);
  const renderMsRef = useRef<HTMLSpanElement | null>(null);
  const shuttleBadgeRef = useRef<HTMLSpanElement | null>(null);
  const vuLeftRef = useRef<HTMLDivElement | null>(null);
  const vuRightRef = useRef<HTMLDivElement | null>(null);
  const lufsRef = useRef<HTMLSpanElement | null>(null);
  const behindCanvasRef = useRef<HTMLCanvasElement | null>(null);

  const compositorRef = useRef<WebGLCompositor | null>(null);
  const audioGraphRef = useRef<AudioGraphEngine | null>(null);
  const mediaElementsRef = useRef<Map<string, HTMLVideoElement | HTMLImageElement>>(new Map());
  const mediaSrcSignatureRef = useRef<Map<string, string>>(new Map());
  const maskElementsRef = useRef<Map<string, HTMLVideoElement>>(new Map());
  const dragRef = useRef<GizmoDragState | null>(null);
  const assetReadyVersionRef = useRef(0);

  const project = useEditorStore((s) => s.project);
  const nestedScopeId = useEditorStore((s) => s.nestedScopeId);
  const playheadUs = useEditorStore((s) => s.playheadUs);
  const isPlaying = useEditorStore((s) => s.isPlaying);
  const selectedClipId = useEditorStore((s) => s.selectedClipId);
  const showSafeZones = useEditorStore((s) => s.showSafeZones);
  const showScopes = useEditorStore((s) => s.showScopes);
  const cropMode = useEditorStore((s) => s.cropMode);
  const eyedropperActive = useEditorStore((s) => s.eyedropperActive);
  const loadedLuts = useEditorStore((s) => s.loadedLuts);
  const ambientGlowColor = useEditorStore((s) => s.ambientGlowColor);

  const setPlayheadUs = useEditorStore((s) => s.setPlayheadUs);
  const setIsPlaying = useEditorStore((s) => s.setIsPlaying);
  const setSelectedClipId = useEditorStore((s) => s.setSelectedClipId);
  const setShowSafeZones = useEditorStore((s) => s.setShowSafeZones);
  const setShowScopes = useEditorStore((s) => s.setShowScopes);
  const setCropMode = useEditorStore((s) => s.setCropMode);
  const setEyedropperActive = useEditorStore((s) => s.setEyedropperActive);
  const setAmbientGlowColor = useEditorStore((s) => s.setAmbientGlowColor);
  const splitClipAtPlayhead = useEditorStore((s) => s.splitClipAtPlayhead);
  const duplicateSelectedClip = useEditorStore((s) => s.duplicateSelectedClip);
  const deleteSelectedClip = useEditorStore((s) => s.deleteSelectedClip);
  const previewSelectedClip = useEditorStore((s) => s.previewSelectedClip);
  const commitCurrentProject = useEditorStore((s) => s.commitCurrentProject);
  const updateSelectedClip = useEditorStore((s) => s.updateSelectedClip);
  const addTextPresetClip = useEditorStore((s) => s.addTextPresetClip);
  const addTextTemplateClip = useEditorStore((s) => s.addTextTemplateClip);
  const addStickerClip = useEditorStore((s) => s.addStickerClip);
  const addStockMediaPreset = useEditorStore((s) => s.addStockMediaPreset);
  const addVfxPreset = useEditorStore((s) => s.addVfxPreset);
  const addAssetToTimeline = useEditorStore((s) => s.addAssetToTimeline);
  const uploadMediaFile = useEditorStore((s) => s.uploadMediaFile);
  const toggleColoristMode = useEditorStore((s) => s.toggleColoristMode);
  const setPreviewScale = useEditorStore((s) => s.setPreviewScale);
  const objectSegmentMode = useEditorStore((s) => s.objectSegmentMode);
  const fullscreenPreview = useEditorStore((s) => s.fullscreenPreview);
  const setFullscreenPreview = useEditorStore((s) => s.setFullscreenPreview);
  const setObjectSegmentMode = useEditorStore((s) => s.setObjectSegmentMode);
  const runAiTask = useEditorStore((s) => s.runAiTask);
  const setStatusMessage = useEditorStore((s) => s.setStatusMessage);
  const brushMaskErase = useEditorStore((s) => s.brushMaskErase);

  const [snapAxes, setSnapAxes] = useState<{ x: boolean; y: boolean }>({ x: false, y: false });
  const [compareMode, setCompareMode] = useState(false);
  const [compareSplitX, setCompareSplitX] = useState(0.5);
  const compareStateRef = useRef<{ active: boolean; splitX: number }>({ active: false, splitX: 0.5 });
  const [inlineTextEdit, setInlineTextEdit] = useState<{ clipId: string; value: string } | null>(null);
  const [canvasDragOver, setCanvasDragOver] = useState(false);
  const [showTeleprompter, setShowTeleprompter] = useState(false);

  useEffect(() => {
    compareStateRef.current = { active: compareMode, splitX: compareSplitX };
  }, [compareMode, compareSplitX]);

  // Initialize WebGL2 Compositor + WebAudio Graph + dispose on unmount
  useEffect(() => {
    if (!canvasRef.current) return;
    const comp = new WebGLCompositor(canvasRef.current);
    const ag = new AudioGraphEngine();
    compositorRef.current = comp;
    audioGraphRef.current = ag;
    return () => {
      comp.dispose();
      ag.dispose();
      compositorRef.current = null;
      audioGraphRef.current = null;
      mediaElementsRef.current.forEach((el) => {
        if (el instanceof HTMLVideoElement) {
          el.pause();
          el.removeAttribute('src');
          el.load();
        }
      });
      mediaElementsRef.current.clear();
      maskElementsRef.current.forEach((m) => {
        m.pause();
        m.removeAttribute('src');
        m.load();
      });
      maskElementsRef.current.clear();
    };
  }, []);

  // Upload registered 3D LUTs
  useEffect(() => {
    const comp = compositorRef.current;
    if (!comp) return;
    Object.values(loadedLuts).forEach((lut) => comp.uploadLut(lut));
  }, [loadedLuts]);

  // Synchronize Clip-Keyed HTML Media Pool with effective flattened clips (fixes same-assetId PiP/split bug + Compound clips)
  useEffect(() => {
    if (!project) return;
    const flatClips = resolveEffectiveClips(project, nestedScopeId);
    const map = mediaElementsRef.current;
    const sigMap = mediaSrcSignatureRef.current;
    const maskMap = maskElementsRef.current;
    const validIds = new Set<string>();

    for (const clip of flatClips) {
      if (!clip.assetId || (clip.kind !== 'video' && clip.kind !== 'image' && clip.kind !== 'audio')) continue;
      const asset = project.assets[clip.assetId];
      if (!asset) continue;
      validIds.add(clip.id);

      const useProxy = project.settings.proxyEnabled && asset.proxyPath;
      const streamSrc = assetMediaUrl(asset.id, useProxy ? 'proxy' : 'source');

      if (asset.kind === 'image') {
        let img = map.get(clip.id) as HTMLImageElement | undefined;
        if (!img || !(img instanceof HTMLImageElement)) {
          img = new Image();
          img.crossOrigin = 'anonymous';
          img.addEventListener('load', () => {
            assetReadyVersionRef.current += 1;
          });
          img.src = streamSrc;
          map.set(clip.id, img);
          sigMap.set(clip.id, streamSrc);
        } else if (sigMap.get(clip.id) !== streamSrc) {
          img.src = streamSrc;
          sigMap.set(clip.id, streamSrc);
        }
      } else {
        let vid = map.get(clip.id) as HTMLVideoElement | undefined;
        if (!vid || !(vid instanceof HTMLVideoElement)) {
          vid = document.createElement('video');
          vid.crossOrigin = 'anonymous';
          vid.preload = 'auto';
          vid.playsInline = true;
          vid.src = streamSrc;
          map.set(clip.id, vid);
          sigMap.set(clip.id, streamSrc);
        } else if (sigMap.get(clip.id) !== streamSrc) {
          vid.src = streamSrc;
          sigMap.set(clip.id, streamSrc);
        }
      }

      if (asset.mattingMaskPath && clip.aiMattingEnabled) {
        let mVid = maskMap.get(clip.id);
        const mSrc = assetMediaUrl(asset.id, 'mask');
        if (!mVid) {
          mVid = document.createElement('video');
          mVid.crossOrigin = 'anonymous';
          mVid.preload = 'auto';
          mVid.muted = true;
          mVid.playsInline = true;
          mVid.src = mSrc;
          maskMap.set(clip.id, mVid);
        }
      }
    }

    // Prune stale pool entries when clips are deleted
    for (const oldId of Array.from(map.keys())) {
      if (!validIds.has(oldId)) {
        const el = map.get(oldId);
        if (el instanceof HTMLVideoElement) {
          el.pause();
          el.removeAttribute('src');
          el.load();
        }
        map.delete(oldId);
        sigMap.delete(oldId);
      }
    }
    for (const oldMaskId of Array.from(maskMap.keys())) {
      if (!validIds.has(oldMaskId)) {
        const m = maskMap.get(oldMaskId);
        m?.pause();
        m?.removeAttribute('src');
        maskMap.delete(oldMaskId);
      }
    }
  }, [project, nestedScopeId]);

  // Wake WebAudio on play toggle
  useEffect(() => {
    if (isPlaying) {
      audioGraphRef.current?.ensureReady();
    }
  }, [isPlaying]);

  // Zero-ReRender 120Hz Playback Clock & Frame Render Loop
  useEffect(() => {
    if (!project) return;
    let rafId = 0;
    let lastTs = performance.now();
    let lastRenderKey = '';
    let lastMsTextUpdate = 0;

    const flatClips = resolveEffectiveClips(project, nestedScopeId);
    const totalDurationUs = Math.max(
      5 * US_PER_SEC,
      flatClips.reduce((m, c) => Math.max(m, c.timelineStartUs + c.durationUs), 0)
    );

    const drawOverlaysAt = (curUs: number): boolean => {
      const ovCanvas = overlayCanvasRef.current;
      const w = project.settings.width;
      const h = project.settings.height;
      const hasBehindTexts = flatClips.some(
        (c) => c.kind === 'text' && c.text?.behindSubject && curUs >= c.timelineStartUs && curUs < c.timelineStartUs + c.durationUs
      );
      if (hasBehindTexts) {
        if (!behindCanvasRef.current) behindCanvasRef.current = document.createElement('canvas');
        const bc = behindCanvasRef.current;
        if (bc.width !== w || bc.height !== h) {
          bc.width = w;
          bc.height = h;
        }
        const bCtx = bc.getContext('2d');
        if (bCtx) {
          renderAllOverlays2D(bCtx, flatClips, curUs, w, h, {
            selectedClipId: useEditorStore.getState().selectedClipId,
            burnSubtitles: true,
            layerFilter: 'behind',
          });
        }
      }
      if (ovCanvas) {
        if (ovCanvas.width !== w || ovCanvas.height !== h) {
          ovCanvas.width = w;
          ovCanvas.height = h;
        }
        const ovCtx = ovCanvas.getContext('2d');
        if (ovCtx) {
          renderAllOverlays2D(ovCtx, flatClips, curUs, w, h, {
            selectedClipId: useEditorStore.getState().selectedClipId,
            burnSubtitles: true,
            layerFilter: 'front',
          });
        }
      }
      return hasBehindTexts;
    };

    const unsubAssetReady = subscribeOverlayAssetReady(() => {
      assetReadyVersionRef.current += 1;
      lastRenderKey = '';
      drawOverlaysAt(playbackClock.getTimeUs());
    });

    const tick = (now: number) => {
      const dtMs = Math.min(80, Math.max(0, now - lastTs));
      lastTs = now;

      let curUs = playbackClock.getTimeUs();
      const playing = playbackClock.isPlaying();
      const shuttle = playbackClock.getShuttleRate();

      if (playing) {
        curUs += Math.round(dtMs * 1000 * shuttle);
        const inPt = project.inPointUs;
        const outPt = project.outPointUs;
        if (inPt != null && outPt != null && outPt > inPt + 100_000) {
          if (curUs >= outPt) curUs = inPt;
          else if (curUs < inPt) curUs = outPt - 50_000;
        } else if (curUs >= totalDurationUs) {
          curUs = 0;
          playbackClock.setPlaying(false);
          setIsPlaying(false);
        } else if (curUs < 0) {
          curUs = 0;
          playbackClock.setPlaying(false);
          setIsPlaying(false);
        }
        playbackClock.setTimeUs(curUs);
      }

      // Direct DOM timecode & shuttle badge update (0 React re-render)
      if (timecodeRef.current) {
        timecodeRef.current.textContent = formatTimecode(curUs);
      }
      if (shuttleBadgeRef.current) {
        shuttleBadgeRef.current.textContent = playing && shuttle !== 1 ? `${shuttle}x` : '';
      }

      // Render 2D Overlays + Behind-Subject Text Depth Sandwich
      const hasBehindTexts = drawOverlaysAt(curUs);

      // Active media & audio synchronization per clip.id
      const activeClips = flatClips.filter(
        (c) => c.assetId && curUs >= c.timelineStartUs && curUs < c.timelineStartUs + c.durationUs
      );
      const activeMap = new Map(activeClips.map((c) => [c.id, c]));
      const anyVoiceActive = activeClips.some((c) => c.kind === 'video' && !c.audio.autoDucking && isClipAudioAudible(c, project));

      mediaElementsRef.current.forEach((el, clipId) => {
        if (!(el instanceof HTMLVideoElement)) return;
        const clip = activeMap.get(clipId);
        if (!clip) {
          if (!el.paused) el.pause();
          return;
        }
        const track = project.tracks.find((t) => t.id === clip.trackId);
        const localUs = curUs - clip.timelineStartUs;
        const targetSec = mapLocalTimelineToSourceUs(clip, localUs) / US_PER_SEC;
        const audible = isClipAudioAudible(clip, project);

        el.playbackRate = Math.min(4, Math.max(0.25, (clip.speed.rate || 1) * Math.abs(shuttle)));
        audioGraphRef.current?.attachAndSyncClip(
          el,
          clip,
          localUs,
          audible,
          track?.volume ?? 1,
          anyVoiceActive
        );

        if (playing && shuttle > 0 && !clip.speed.reverse) {
          if (el.paused) {
            el.currentTime = targetSec;
            void el.play().catch(() => {});
          } else if (Math.abs(el.currentTime - targetSec) > 0.16) {
            el.currentTime = targetSec;
          }
        } else {
          if (!el.paused) el.pause();
          if (Math.abs(el.currentTime - targetSec) > 0.03) {
            el.currentTime = targetSec;
          }
        }

        const maskVid = maskElementsRef.current.get(clipId);
        if (maskVid && clip.aiMattingEnabled && Math.abs(maskVid.currentTime - targetSec) > 0.05) {
          maskVid.currentTime = targetSec;
        }
      });

      maskElementsRef.current.forEach((mVid, cid) => {
        if (!activeMap.has(cid) && !mVid.paused) mVid.pause();
      });

      // Dirty-frame check: skip GPU pass if paused and project+playhead+media unchanged
      const comp = compositorRef.current;
      const cmp = compareStateRef.current;
      const hp = useEditorStore.getState().hoverPreview;
      const pScale = project.settings.previewScale ?? 1;
      const renderKey = `${project.updatedAt}:${curUs}:${nestedScopeId ?? ''}:${cmp.active ? cmp.splitX.toFixed(3) : 'off'}:${pScale}:${hp ? `${hp.kind}_${hp.id}` : 'none'}:${Object.keys(project.clips).length}:${assetReadyVersionRef.current}`;
      if (comp && (playing || renderKey !== lastRenderKey || activeClips.some((c) => c.kind === 'video'))) {
        lastRenderKey = renderKey;
        const tStart = performance.now();
        let renderProj = project;
        if (hp) {
          const tempClips: typeof project.clips = {};
          for (const [k, c] of Object.entries(project.clips)) {
            if ((c.kind === 'video' || c.kind === 'image') && curUs >= c.timelineStartUs && curUs < c.timelineStartUs + c.durationUs) {
              if (hp.kind === 'lut') {
                tempClips[k] = { ...c, colorGrade: { ...c.colorGrade, lutId: hp.id, lutIntensity: 0.85 } };
              } else {
                tempClips[k] = {
                  ...c,
                  effects: [...c.effects, { id: `hp_${hp.id}`, name: hp.name, shaderId: hp.id, intensity: 0.72, speed: 1, scale: 1, enabled: true }],
                };
              }
            } else {
              tempClips[k] = c;
            }
          }
          renderProj = { ...project, clips: tempClips };
        }
        const glow = comp.renderFrame(renderProj, curUs, mediaElementsRef.current, maskElementsRef.current, {
          nestedScopeId,
          compareSplitX: cmp.active ? cmp.splitX : null,
          previewScale: pScale,
          behindOverlayCanvas: hasBehindTexts ? behindCanvasRef.current : null,
        });
        const costMs = Math.round((performance.now() - tStart) * 10) / 10;
        if (renderMsRef.current && now - lastMsTextUpdate > 140) {
          lastMsTextUpdate = now;
          renderMsRef.current.textContent = `GPU ${costMs}ms`;
        }
        if (glow && glow !== ambientGlowColor) {
          setAmbientGlowColor(glow);
        }
      }

      // Live Stereo VU Meter + LUFS DOM update
      if (audioGraphRef.current && vuLeftRef.current && vuRightRef.current) {
        const lv = playing ? audioGraphRef.current.getStereoLevels() : { leftNorm: 0, rightNorm: 0, lufs: -60 };
        vuLeftRef.current.style.width = `${Math.round(lv.leftNorm * 100)}%`;
        vuRightRef.current.style.width = `${Math.round(lv.rightNorm * 100)}%`;
        if (lufsRef.current) {
          lufsRef.current.textContent = playing && lv.lufs > -55 ? `${lv.lufs} LUFS` : '-- LUFS';
        }
      }

      rafId = requestAnimationFrame(tick);
    };

    rafId = requestAnimationFrame(tick);
    return () => {
      cancelAnimationFrame(rafId);
      unsubAssetReady();
    };
  }, [project, nestedScopeId, setIsPlaying, setAmbientGlowColor, ambientGlowColor]);

  const effectiveClips = project ? resolveEffectiveClips(project, nestedScopeId) : [];
  const totalDurationUs = project
    ? Math.max(
        5 * US_PER_SEC,
        effectiveClips.reduce((m, c) => Math.max(m, c.timelineStartUs + c.durationUs), 0)
      )
    : 5 * US_PER_SEC;

  const selectedClip = project && selectedClipId ? project.clips[selectedClipId] : null;
  const aspectRatioCss = project ? `${project.settings.width} / ${project.settings.height}` : '16 / 9';

  const handleStagePointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    if (!project) return;
    const curUs = playbackClock.getTimeUs();

    if (objectSegmentMode && stageRef.current) {
      const rect = stageRef.current.getBoundingClientRect();
      const nx = (e.clientX - rect.left) / Math.max(1, rect.width);
      const ny = (e.clientY - rect.top) / Math.max(1, rect.height);
      const activeVisual = Object.values(project.clips).find(
        (c) => !c.disabled && c.assetId && (c.kind === 'video' || c.kind === 'image') && curUs >= c.timelineStartUs && curUs < c.timelineStartUs + c.durationUs
      );
      if (activeVisual?.assetId) {
        setObjectSegmentMode(false);
        const positive = !e.altKey;
        const localTimeSec = Math.max(0, (curUs - activeVisual.timelineStartUs) / US_PER_SEC);
        setStatusMessage(`Đang tách vật thể bằng điểm ${positive ? 'Positive (+)' : 'Negative (-)'} tại (${Math.round(nx * 100)}%, ${Math.round(ny * 100)}%)...`);
        void engineApi
          .segmentObjectInteractive({
            projectId: project.id,
            clipId: activeVisual.id,
            points: [{ x: nx, y: ny, positive }],
            timeSec: localTimeSec,
          })
          .then((res) => {
            useEditorStore.setState({
              project: res.project,
              history: res.history,
              statusMessage: `Đã tách chủ thể chính xác (${res.engine})!`,
            });
          })
          .catch(() => {
            void runAiTask(activeVisual.assetId!, 'object-matting', { normX: nx, normY: ny });
          });
        return;
      }
    }

    if (eyedropperActive && selectedClip && compositorRef.current && stageRef.current) {
      const rect = stageRef.current.getBoundingClientRect();
      const nx = (e.clientX - rect.left) / Math.max(1, rect.width);
      const ny = (e.clientY - rect.top) / Math.max(1, rect.height);
      const pickedHex = compositorRef.current.samplePixelHex(nx, ny);
      setEyedropperActive(false);
      void updateSelectedClip(`Chroma Eyedropper ${pickedHex}`, (c) => {
        c.chromaKey.enabled = true;
        c.chromaKey.colorHex = pickedHex;
      });
      setStatusMessage(`Đã hút màu Chroma Key: ${pickedHex}`);
      return;
    }

    const rect = stageRef.current?.getBoundingClientRect();
    if (
      rect &&
      selectedClip &&
      selectedClip.mask.shape === 'brush' &&
      curUs >= selectedClip.timelineStartUs &&
      curUs < selectedClip.timelineStartUs + selectedClip.durationUs
    ) {
      const ux = Math.min(1, Math.max(0, (e.clientX - rect.left) / Math.max(1, rect.width)));
      const uy = Math.min(1, Math.max(0, (e.clientY - rect.top) / Math.max(1, rect.height)));
      const strokeId = `bs_${Date.now()}_${Math.random().toString(36).slice(2, 5)}`;
      const radius = selectedClip.mask.brushMask?.defaultRadius ?? 0.05;
      previewSelectedClip((c) => {
        const prev = c.mask.brushMask?.strokes ?? [];
        c.mask.brushMask = {
          defaultRadius: radius,
          strokes: [...prev, { id: strokeId, radius, erase: brushMaskErase, points: [{ x: ux, y: uy }] }],
        };
      });
      e.currentTarget.setPointerCapture(e.pointerId);
      dragRef.current = { kind: 'brush-paint', clipId: selectedClip.id, strokeId };
      return;
    }
    const clickNormX = rect ? ((e.clientX - rect.left) / Math.max(1, rect.width)) * 2 - 1 : 0;
    const clickNormY = rect ? ((e.clientY - rect.top) / Math.max(1, rect.height)) * 2 - 1 : 0;

    const activeAll = Object.values(project.clips).filter(
      (c) => !c.disabled && curUs >= c.timelineStartUs && curUs < c.timelineStartUs + c.durationUs
    );
    const overlayHit = activeAll.find(
      (c) =>
        (c.kind === 'text' || (c.kind === 'sticker' && !c.sticker?.particleType)) &&
        Math.abs(clickNormX - c.transform.x) < 0.42 &&
        Math.abs(clickNormY - c.transform.y) < 0.22
    );

    const hit =
      overlayHit ??
      (selectedClip && curUs >= selectedClip.timelineStartUs && curUs < selectedClip.timelineStartUs + selectedClip.durationUs
        ? selectedClip
        : activeAll.find((c) => c.kind === 'video' || c.kind === 'image' || c.kind === 'compound'));
    if (!hit) return;
    setSelectedClipId(hit.id);
    e.currentTarget.setPointerCapture(e.pointerId);
    dragRef.current = {
      kind: 'move',
      clipId: hit.id,
      startX: e.clientX,
      startY: e.clientY,
      origX: hit.transform.x,
      origY: hit.transform.y,
    };
  };

  const handleCornerScalePointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    if (!selectedClip || !stageRef.current) return;
    e.stopPropagation();
    stageRef.current.setPointerCapture(e.pointerId);
    const rect = stageRef.current.getBoundingClientRect();
    const cx = rect.left + (0.5 + selectedClip.transform.x * 0.5) * rect.width;
    const cy = rect.top + (0.5 + selectedClip.transform.y * 0.5) * rect.height;
    const dist = Math.max(12, Math.hypot(e.clientX - cx, e.clientY - cy));
    dragRef.current = {
      kind: 'scale',
      clipId: selectedClip.id,
      centerClientX: cx,
      centerClientY: cy,
      startDist: dist,
      origScaleX: selectedClip.transform.scaleX,
      origScaleY: selectedClip.transform.scaleY,
    };
  };

  const handleRotatePointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    if (!selectedClip || !stageRef.current) return;
    e.stopPropagation();
    stageRef.current.setPointerCapture(e.pointerId);
    const rect = stageRef.current.getBoundingClientRect();
    const cx = rect.left + (0.5 + selectedClip.transform.x * 0.5) * rect.width;
    const cy = rect.top + (0.5 + selectedClip.transform.y * 0.5) * rect.height;
    const ang = Math.atan2(e.clientY - cy, e.clientX - cx);
    dragRef.current = {
      kind: 'rotate',
      clipId: selectedClip.id,
      centerClientX: cx,
      centerClientY: cy,
      startAngle: ang,
      origRotation: selectedClip.transform.rotation,
    };
  };

  const handleStagePointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    const drag = dragRef.current;
    if (!drag || !project) return;

    if (drag.kind === 'move') {
      const rect = e.currentTarget.getBoundingClientRect();
      const dx = ((e.clientX - drag.startX) / Math.max(1, rect.width)) * 2;
      const dy = ((e.clientY - drag.startY) / Math.max(1, rect.height)) * 2;
      const snapX = Math.abs(drag.origX + dx) < 0.035;
      const snapY = Math.abs(drag.origY + dy) < 0.035;
      setSnapAxes({ x: snapX, y: snapY });
      const nextX = snapX ? 0 : Number((drag.origX + dx).toFixed(3));
      const nextY = snapY ? 0 : Number((drag.origY + dy).toFixed(3));
      previewSelectedClip((c) => {
        c.transform.x = nextX;
        c.transform.y = nextY;
      });
    } else if (drag.kind === 'scale') {
      const curDist = Math.max(10, Math.hypot(e.clientX - drag.centerClientX, e.clientY - drag.centerClientY));
      const ratio = curDist / drag.startDist;
      const sx = Math.min(4, Math.max(0.1, Number((drag.origScaleX * ratio).toFixed(3))));
      const sy = Math.min(4, Math.max(0.1, Number((drag.origScaleY * ratio).toFixed(3))));
      previewSelectedClip((c) => {
        c.transform.scaleX = sx;
        c.transform.scaleY = sy;
      });
    } else if (drag.kind === 'rotate') {
      const curAng = Math.atan2(e.clientY - drag.centerClientY, e.clientX - drag.centerClientX);
      const deg = ((curAng - drag.startAngle) * 180) / Math.PI;
      let nextRot = Math.round(drag.origRotation + deg);
      if (Math.abs(nextRot % 90) < 4) nextRot = Math.round(nextRot / 90) * 90;
      previewSelectedClip((c) => {
        c.transform.rotation = nextRot;
      });
    } else if (drag.kind === 'compare') {
      const rect = e.currentTarget.getBoundingClientRect();
      const nx = Math.min(0.95, Math.max(0.05, (e.clientX - rect.left) / Math.max(1, rect.width)));
      setCompareSplitX(nx);
      compareStateRef.current.splitX = nx;
    } else if (drag.kind === 'mask-move') {
      const rect = e.currentTarget.getBoundingClientRect();
      const dsx = (e.clientX - drag.startX) / Math.max(1, rect.width);
      const dsy = (e.clientY - drag.startY) / Math.max(1, rect.height);
      const { du, dv } = stageDeltaToClipUvDelta(dsx, dsy, drag.clipTransform, drag.fit);
      const nextMask = applyMaskGizmoDrag(drag.origMask, 'move', du, dv);
      previewSelectedClip((c) => {
        c.mask.centerX = nextMask.centerX;
        c.mask.centerY = nextMask.centerY;
      });
    } else if (drag.kind === 'mask-resize') {
      const rect = e.currentTarget.getBoundingClientRect();
      const dsx = (e.clientX - drag.startX) / Math.max(1, rect.width);
      const dsy = (e.clientY - drag.startY) / Math.max(1, rect.height);
      const { du, dv } = stageDeltaToClipUvDelta(dsx, dsy, drag.clipTransform, drag.fit);
      const { localDu, localDv } = projectDeltaToMaskLocal(du, dv, drag.origMask.rotation);
      const nextMask = applyMaskGizmoDrag(
        drag.origMask,
        'resize',
        localDu * drag.signX,
        localDv * drag.signY
      );
      previewSelectedClip((c) => {
        c.mask.width = nextMask.width;
        c.mask.height = nextMask.height;
      });
    } else if (drag.kind === 'mask-rotate') {
      const curAng = Math.atan2(e.clientY - drag.centerClientY, e.clientX - drag.centerClientX);
      const deg = (((curAng - drag.startAngle) * 180) / Math.PI) * drag.flipSign;
      const nextMask = applyMaskGizmoDrag(drag.origMask, 'rotate', 0, 0, deg);
      previewSelectedClip((c) => {
        c.mask.rotation = nextMask.rotation;
      });
    } else if (drag.kind === 'bezier-pt') {
      const rect = e.currentTarget.getBoundingClientRect();
      const dsx = (e.clientX - drag.startX) / Math.max(1, rect.width);
      const dsy = (e.clientY - drag.startY) / Math.max(1, rect.height);
      const { du, dv } = stageDeltaToClipUvDelta(dsx, dsy, drag.clipTransform, drag.fit);
      const clampUv = (v: number) => Math.max(-0.2, Math.min(1.2, Number(v.toFixed(4))));
      const nextPoints = drag.origPoints.map((pt, idx) => {
        if (idx !== drag.pointIdx) return { ...pt };
        if (drag.handle === 'anchor') {
          return {
            x: clampUv(pt.x + du),
            y: clampUv(pt.y + dv),
            inX: clampUv(pt.inX + du),
            inY: clampUv(pt.inY + dv),
            outX: clampUv(pt.outX + du),
            outY: clampUv(pt.outY + dv),
          };
        }
        if (drag.handle === 'in') {
          return { ...pt, inX: clampUv(pt.inX + du), inY: clampUv(pt.inY + dv) };
        }
        return { ...pt, outX: clampUv(pt.outX + du), outY: clampUv(pt.outY + dv) };
      });
      previewSelectedClip((c) => {
        c.mask.bezierPoints = nextPoints;
        if (c.mask.bezierKeyframes && c.mask.bezierKeyframes.length > 0) {
          const hit = c.mask.bezierKeyframes.find((kf) => Math.abs(kf.timeUs - drag.localUs) < 80_000);
          if (hit) {
            hit.points = nextPoints.map((p) => ({ ...p }));
          }
        }
      });
    } else if (drag.kind === 'brush-paint') {
      const rect = e.currentTarget.getBoundingClientRect();
      const ux = Math.min(1, Math.max(0, (e.clientX - rect.left) / Math.max(1, rect.width)));
      const uy = Math.min(1, Math.max(0, (e.clientY - rect.top) / Math.max(1, rect.height)));
      previewSelectedClip((c) => {
        const strokes = c.mask.brushMask?.strokes;
        if (!strokes) return;
        const target = strokes.find((s) => s.id === drag.strokeId);
        if (!target) return;
        const last = target.points[target.points.length - 1];
        if (!last || Math.hypot(last.x - ux, last.y - uy) >= 0.006) {
          target.points.push({ x: Number(ux.toFixed(4)), y: Number(uy.toFixed(4)) });
        }
      });
    }
  };

  const handleStageDragOver = (e: React.DragEvent<HTMLDivElement>) => {
    e.preventDefault();
    e.dataTransfer.dropEffect = 'copy';
    if (!canvasDragOver) setCanvasDragOver(true);
  };

  const handleStageDrop = (e: React.DragEvent<HTMLDivElement>) => {
    e.preventDefault();
    setCanvasDragOver(false);
    if (!project || !stageRef.current) return;
    const pos = clientToNormalizedCanvas(e.clientX, e.clientY, stageRef.current.getBoundingClientRect());

    const presetJson = e.dataTransfer.getData('application/x-tcapcut-preset');
    if (presetJson) {
      try {
        const parsed = JSON.parse(presetJson) as { kind: string; preset: unknown };
        if (parsed.kind === 'text') {
          void addTextPresetClip(parsed.preset as TextPreset, undefined, pos);
        } else if (parsed.kind === 'textTemplate') {
          void addTextTemplateClip(parsed.preset as ComposedTextTemplate, pos);
        } else if (parsed.kind === 'sticker') {
          void addStickerClip(parsed.preset as StickerPreset, playbackClock.getTimeUs(), pos);
        } else if (parsed.kind === 'stock') {
          void addStockMediaPreset((parsed.preset as StockMediaPreset).id, pos);
        } else if (parsed.kind === 'vfx') {
          void addVfxPreset(parsed.preset as VfxPreset);
        }
        setStatusMessage(`Đã thả ${parsed.kind} trực tiếp lên khung hình (${pos.x.toFixed(2)}, ${pos.y.toFixed(2)})!`);
      } catch {
        // ignore invalid drop payload
      }
      return;
    }

    const assetJson = e.dataTransfer.getData('application/x-tcapcut-asset');
    if (assetJson) {
      try {
        const asset = JSON.parse(assetJson) as NonNullable<typeof project.assets[string]>;
        void addAssetToTimeline(asset, undefined, playbackClock.getTimeUs(), pos);
        setStatusMessage(`Đã thả "${asset.name}" lên khung hình!`);
      } catch {
        // ignore
      }
      return;
    }

    const file = e.dataTransfer.files?.[0];
    if (file) {
      void (async () => {
        const uploaded = await uploadMediaFile(file);
        if (uploaded) {
          await addAssetToTimeline(uploaded, undefined, playbackClock.getTimeUs(), pos);
        }
      })();
    }
  };

  const handleStagePointerUp = (e: React.PointerEvent<HTMLDivElement>) => {
    const drag = dragRef.current;
    if (!drag) return;
    if (e.currentTarget.hasPointerCapture(e.pointerId)) {
      e.currentTarget.releasePointerCapture(e.pointerId);
    }
    const wasCompare = drag.kind === 'compare';
    dragRef.current = null;
    setSnapAxes({ x: false, y: false });
    if (!wasCompare) {
      void commitCurrentProject(`Viewport Gizmo (${drag.kind})`);
    }
  };

  const handleStageDoubleClick = () => {
    if (!project) return;
    const curUs = playbackClock.getTimeUs();
    const activeText = Object.values(project.clips).find(
      (c) => c.kind === 'text' && c.text && !c.disabled && curUs >= c.timelineStartUs && curUs < c.timelineStartUs + c.durationUs
    );
    const target = selectedClip?.kind === 'text' && selectedClip.text ? selectedClip : activeText;
    if (target?.text) {
      setSelectedClipId(target.id);
      setInlineTextEdit({ clipId: target.id, value: target.text.text });
    }
  };

  const curTimeForGizmo = playbackClock.getTimeUs();
  const showGizmo =
    selectedClip &&
    (selectedClip.kind === 'video' ||
      selectedClip.kind === 'image' ||
      selectedClip.kind === 'compound' ||
      selectedClip.kind === 'text' ||
      (selectedClip.kind === 'sticker' && !selectedClip.sticker?.particleType)) &&
    curTimeForGizmo >= selectedClip.timelineStartUs &&
    curTimeForGizmo < selectedClip.timelineStartUs + selectedClip.durationUs;

  return (
    <div className="nle-content-surface" style={{ flex: 1, display: 'flex', flexDirection: 'column', padding: 12, minHeight: 0, position: 'relative', overflow: 'hidden' }}>
      {/* Ambient Video Glow Halo */}
      {project?.settings.ambientGlow && !project?.settings.coloristMode && (
        <div
          style={{
            position: 'absolute',
            inset: '12% 16%',
            borderRadius: '32px',
            background: ambientGlowColor,
            filter: 'blur(64px)',
            pointerEvents: 'none',
            transition: 'background 300ms ease',
            zIndex: 0,
          }}
        />
      )}

      {/* Viewport Header Bar */}
      <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: 8, zIndex: 2, gap: 6, flexWrap: 'wrap' }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: 6, fontSize: 11.5, color: 'var(--text-secondary)', whiteSpace: 'nowrap' }}>
          <Film size={13} color="var(--cyan)" />
          <span>Preview</span>
          {project && (
            <span className="mono" style={{ padding: '2px 6px', borderRadius: 6, background: 'var(--raised)', border: '1px solid var(--line)', color: 'var(--text)', fontSize: 10.5 }}>
              {project.settings.width}×{project.settings.height} · {project.settings.fps}fps
            </span>
          )}
          <span ref={renderMsRef} className="mono" style={{ fontSize: 10.5, color: 'var(--green)' }}>
            GPU 0ms
          </span>
        </div>

        <div style={{ display: 'flex', alignItems: 'center', gap: 4 }}>
          {selectedClip && (selectedClip.kind === 'video' || selectedClip.kind === 'image') && (
            <button
              className={`glass-btn ${selectedClip.transform.fillMode === 'cover' ? 'glass-btn-active' : ''}`}
              style={{ padding: '4px 8px', fontSize: 11, whiteSpace: 'nowrap' }}
              onClick={() =>
                void updateSelectedClip(
                  selectedClip.transform.fillMode === 'cover' ? 'Fit Khung Hình' : 'Fill Đầy Khung (Cover)',
                  (c) => {
                    c.transform.fillMode = c.transform.fillMode === 'cover' ? 'fit' : 'cover';
                  }
                )
              }
              title="Bật/tắt Fill đầy khung (loại bỏ viền đen khi khung dọc/ngang lệch nhau)"
            >
              <Maximize size={12} /> {selectedClip.transform.fillMode === 'cover' ? 'Cover' : 'Fit'}
            </button>
          )}
          <button
            className={`glass-btn ${compareMode ? 'glass-btn-active' : ''}`}
            style={{ padding: '4px 8px', fontSize: 11, whiteSpace: 'nowrap' }}
            onClick={() => setCompareMode(!compareMode)}
            title="So sánh Before/After (Gốc ↔ LUT + Multi-FX GPU)"
          >
            <SplitSquareHorizontal size={12} /> Compare
          </button>
          <button
            className={`glass-btn ${cropMode ? 'glass-btn-active' : ''}`}
            style={{ padding: '4px 8px', fontSize: 11, whiteSpace: 'nowrap' }}
            onClick={() => setCropMode(!cropMode)}
            title="Chế độ Crop khung hình"
          >
            <Crop size={12} /> Crop
          </button>
          <button
            className={`glass-btn ${eyedropperActive ? 'glass-btn-active' : ''}`}
            style={{ padding: '4px 8px', fontSize: 11, whiteSpace: 'nowrap' }}
            onClick={() => setEyedropperActive(!eyedropperActive)}
            disabled={!selectedClip}
            title="Hút màu Phông Xanh trực tiếp từ Video"
          >
            <Pipette size={12} /> Eyedropper
          </button>
          <button
            className={`glass-btn ${showScopes ? 'glass-btn-active' : ''}`}
            style={{ padding: '4px 8px', fontSize: 11, whiteSpace: 'nowrap' }}
            onClick={() => setShowScopes(!showScopes)}
            title="Bật RGB Parade & Luma Waveform Scopes"
          >
            <Activity size={12} /> Scopes
          </button>
          <button
            className={`glass-btn ${showSafeZones ? 'glass-btn-active' : ''}`}
            style={{ padding: '4px 8px', fontSize: 11, whiteSpace: 'nowrap' }}
            onClick={() => setShowSafeZones(!showSafeZones)}
            title="Khung an toàn TikTok / Reels / YouTube"
          >
            <Maximize2 size={12} /> Safe
          </button>
          <button
            className={`glass-btn ${showTeleprompter ? 'glass-btn-active' : ''}`}
            style={{ padding: '4px 8px', fontSize: 11, whiteSpace: 'nowrap' }}
            onClick={() => setShowTeleprompter((v) => !v)}
            title="Teleprompter nổi (Máy nhắc chữ tự cuộn theo WPM)"
          >
            <ScrollText size={12} /> Prompter
          </button>
          <button
            className={`glass-btn ${project?.settings.coloristMode ? 'glass-btn-active' : ''}`}
            style={{ padding: '4px 8px', fontSize: 11, whiteSpace: 'nowrap' }}
            onClick={() => void toggleColoristMode()}
            title="Colorist Mode: Nền xám Rec.709 trung tính khi chỉnh màu"
          >
            <Eye size={12} /> {project?.settings.coloristMode ? 'Colorist On' : 'Colorist'}
          </button>
          <button
            className="glass-btn mono"
            style={{ padding: '4px 7px', fontSize: 10.5, whiteSpace: 'nowrap' }}
            onClick={() => {
              const cur = project?.settings.previewScale ?? 1;
              const nextScale = cur === 1 ? 0.5 : cur === 0.5 ? 0.25 : 1;
              void setPreviewScale(nextScale);
            }}
            title="Playback Resolution Scaling (Full / 1/2 / 1/4 tiết kiệm GPU khi dựng 4K)"
          >
            {(project?.settings.previewScale ?? 1) === 1 ? 'Full' : project?.settings.previewScale === 0.5 ? '1/2' : '1/4'}
          </button>
          <button
            className={`glass-btn ${fullscreenPreview ? 'glass-btn-active' : ''}`}
            style={{ padding: '4px 7px', fontSize: 11 }}
            onClick={() => setFullscreenPreview(!fullscreenPreview)}
            title="Toàn màn hình Preview (Cmd+Shift+F)"
          >
            <Maximize size={12} />
          </button>
        </div>
      </div>

      <VideoScopesPanel sourceCanvasRef={canvasRef} />

      {/* Centered Aspect-Ratio Canvas Stage */}
      <div
        style={{
          flex: 1,
          minHeight: 0,
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'center',
          position: 'relative',
          zIndex: 1,
        }}
      >
        <div
          ref={stageRef}
          onPointerDown={handleStagePointerDown}
          onPointerMove={handleStagePointerMove}
          onPointerUp={handleStagePointerUp}
          onDoubleClick={handleStageDoubleClick}
          onDragOver={handleStageDragOver}
          onDragLeave={() => setCanvasDragOver(false)}
          onDrop={handleStageDrop}
          style={{
            position: 'relative',
            aspectRatio: aspectRatioCss,
            maxWidth: '100%',
            maxHeight: '100%',
            height: '100%',
            borderRadius: 12,
            overflow: 'hidden',
            border: canvasDragOver
              ? '2px dashed var(--accent)'
              : eyedropperActive
                ? '2px solid #34d399'
                : '1px solid rgba(255,255,255,0.18)',
            boxShadow: '0 20px 50px rgba(0,0,0,0.65)',
            background: '#05070b',
            cursor:
              eyedropperActive || objectSegmentMode || selectedClip?.mask.shape === 'brush'
                ? 'crosshair'
                : 'grab',
          }}
        >
          <canvas ref={canvasRef} style={{ width: '100%', height: '100%', display: 'block' }} />

          {/* Unified WYSIWYG 2D Overlay Layer (Stickers + Particles + Text/Karaoke Animations) */}
          <canvas
            ref={overlayCanvasRef}
            style={{ position: 'absolute', inset: 0, width: '100%', height: '100%', pointerEvents: 'none' }}
          />

          {/* Interactive On-Canvas Gizmo (Corner Scale + Top Rotate Handle + Magnetic Snap Guides) */}
          {showGizmo && selectedClip && (
            <div
              style={{
                position: 'absolute',
                inset: '6%',
                border: '1.5px solid rgba(34, 211, 238, 0.85)',
                borderRadius: 6,
                pointerEvents: 'none',
                transform: `translate(${selectedClip.transform.x * 50}%, ${selectedClip.transform.y * 50}%) scale(${selectedClip.transform.scaleX}, ${selectedClip.transform.scaleY}) rotate(${selectedClip.transform.rotation}deg)`,
              }}
            >
              {/* Top Rotation Handle */}
              <div
                onPointerDown={handleRotatePointerDown}
                title="Kéo để xoay clip"
                style={{
                  position: 'absolute',
                  top: -26,
                  left: '50%',
                  transform: 'translateX(-50%)',
                  width: 20,
                  height: 20,
                  borderRadius: '50%',
                  background: '#0e1726',
                  border: '1.5px solid #22d3ee',
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'center',
                  cursor: 'grab',
                  pointerEvents: 'auto',
                }}
              >
                <RotateCw size={11} color="#22d3ee" />
              </div>
              {(
                [
                  { top: -5, left: -5, cursor: 'nwse-resize' },
                  { top: -5, right: -5, cursor: 'nesw-resize' },
                  { bottom: -5, left: -5, cursor: 'nesw-resize' },
                  { bottom: -5, right: -5, cursor: 'nwse-resize' },
                ] as const
              ).map((pos, idx) => (
                <div
                  key={idx}
                  onPointerDown={handleCornerScalePointerDown}
                  title="Kéo để thay đổi tỉ lệ (Scale)"
                  style={{
                    position: 'absolute',
                    width: 11,
                    height: 11,
                    background: '#22d3ee',
                    border: '1.5px solid #04121a',
                    borderRadius: 3,
                    pointerEvents: 'auto',
                    ...pos,
                  }}
                />
              ))}
            </div>
          )}

          {/* Interactive On-Canvas Mask Gizmo (aligned to WebGL clip aspect-fit + transform) */}
          {showGizmo &&
            selectedClip &&
            project &&
            selectedClip.mask.shape !== 'none' &&
            selectedClip.mask.shape !== 'bezier' &&
            selectedClip.mask.shape !== 'brush' && (() => {
            const localUs = Math.max(0, curTimeForGizmo - selectedClip.timelineStartUs);
            const asset = selectedClip.assetId ? project.assets[selectedClip.assetId] : undefined;
            const mediaEl = selectedClip.assetId
              ? mediaElementsRef.current.get(selectedClip.id) ?? mediaElementsRef.current.get(selectedClip.assetId)
              : undefined;
            const srcW =
              (mediaEl instanceof HTMLVideoElement ? mediaEl.videoWidth : mediaEl?.naturalWidth) ||
              asset?.width ||
              project.settings.width;
            const srcH =
              (mediaEl instanceof HTMLVideoElement ? mediaEl.videoHeight : mediaEl?.naturalHeight) ||
              asset?.height ||
              project.settings.height;
            const fit = computeClipFitFactors(
              srcW,
              srcH,
              project.settings.width,
              project.settings.height,
              selectedClip.transform.fillMode
            );
            const clipTransform: ClipStageTransformInput = {
              x: getClipPropertyAtTime(selectedClip, 'x', localUs),
              y: getClipPropertyAtTime(selectedClip, 'y', localUs),
              scaleX: getClipPropertyAtTime(selectedClip, 'scaleX', localUs),
              scaleY: getClipPropertyAtTime(selectedClip, 'scaleY', localUs),
              rotation: getClipPropertyAtTime(selectedClip, 'rotation', localUs),
              flipH: selectedClip.transform.flipH,
              flipV: selectedClip.transform.flipV,
              fillMode: selectedClip.transform.fillMode,
            };
            const maskScale = getClipPropertyAtTime(selectedClip, 'maskScale', localUs);
            const stageAspect = project.settings.width / Math.max(1, project.settings.height);
            const box = computeMaskGizmoStageBox(selectedClip.mask, clipTransform, fit, stageAspect, maskScale);
            const flipSign: 1 | -1 = (clipTransform.flipH ? -1 : 1) * (clipTransform.flipV ? -1 : 1) < 0 ? -1 : 1;

            return (
              <div
                data-testid="mask-gizmo"
                style={{
                  position: 'absolute',
                  left: `${box.leftPct}%`,
                  top: `${box.topPct}%`,
                  width: `${box.widthPct}%`,
                  height: `${box.heightPct}%`,
                  transform: `translate(-50%, -50%) rotate(${box.rotationDeg}deg)`,
                  border: '1.5px dashed #fbbf24',
                  borderRadius: selectedClip.mask.shape === 'circle' ? '50%' : `${Math.round((selectedClip.mask.roundness ?? 0.05) * 40)}px`,
                  boxShadow: '0 0 0 1px rgba(0,0,0,0.55)',
                  pointerEvents: 'none',
                  zIndex: 6,
                }}
              >
                {/* Mask Center Move Handle */}
                <div
                  onPointerDown={(e) => {
                    e.stopPropagation();
                    stageRef.current?.setPointerCapture(e.pointerId);
                    dragRef.current = {
                      kind: 'mask-move',
                      clipId: selectedClip.id,
                      startX: e.clientX,
                      startY: e.clientY,
                      origMask: { ...selectedClip.mask },
                      clipTransform,
                      fit,
                    };
                  }}
                  title="Kéo tâm Mask trực tiếp trên Preview"
                  style={{
                    position: 'absolute',
                    left: '50%',
                    top: '50%',
                    transform: 'translate(-50%, -50%)',
                    width: 18,
                    height: 18,
                    borderRadius: '50%',
                    background: 'rgba(251, 191, 36, 0.25)',
                    border: '2px solid #fbbf24',
                    cursor: 'move',
                    pointerEvents: 'auto',
                  }}
                />
                {/* Mask Rotate Handle */}
                <div
                  onPointerDown={(e) => {
                    e.stopPropagation();
                    if (!stageRef.current) return;
                    stageRef.current.setPointerCapture(e.pointerId);
                    const rect = stageRef.current.getBoundingClientRect();
                    const stageCenter = clipUvToStageNorm(
                      selectedClip.mask.centerX,
                      selectedClip.mask.centerY,
                      clipTransform,
                      fit
                    );
                    const cx = rect.left + stageCenter.sx * rect.width;
                    const cy = rect.top + stageCenter.sy * rect.height;
                    dragRef.current = {
                      kind: 'mask-rotate',
                      clipId: selectedClip.id,
                      centerClientX: cx,
                      centerClientY: cy,
                      startAngle: Math.atan2(e.clientY - cy, e.clientX - cx),
                      flipSign,
                      origMask: { ...selectedClip.mask },
                    };
                  }}
                  title="Xoay góc Mask"
                  style={{
                    position: 'absolute',
                    top: -22,
                    left: '50%',
                    transform: 'translateX(-50%)',
                    width: 16,
                    height: 16,
                    borderRadius: '50%',
                    background: '#18181b',
                    border: '1.5px solid #fbbf24',
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'center',
                    cursor: 'grab',
                    pointerEvents: 'auto',
                  }}
                >
                  <RotateCw size={9} color="#fbbf24" />
                </div>
                {/* 4 Corner Resize Handles for Mask */}
                {(
                  [
                    { top: -5, left: -5, signX: -1, signY: -1, cursor: 'nwse-resize' },
                    { top: -5, right: -5, signX: 1, signY: -1, cursor: 'nesw-resize' },
                    { bottom: -5, left: -5, signX: -1, signY: 1, cursor: 'nesw-resize' },
                    { bottom: -5, right: -5, signX: 1, signY: 1, cursor: 'nwse-resize' },
                  ] as Array<{
                    top?: number;
                    bottom?: number;
                    left?: number;
                    right?: number;
                    signX: 1 | -1;
                    signY: 1 | -1;
                    cursor: string;
                  }>
                ).map((h, i) => (
                  <div
                    key={i}
                    onPointerDown={(e) => {
                      e.stopPropagation();
                      stageRef.current?.setPointerCapture(e.pointerId);
                      dragRef.current = {
                        kind: 'mask-resize',
                        clipId: selectedClip.id,
                        startX: e.clientX,
                        startY: e.clientY,
                        signX: h.signX,
                        signY: h.signY,
                        origMask: { ...selectedClip.mask },
                        clipTransform,
                        fit,
                      };
                    }}
                    title="Kéo thay đổi kích thước Mask"
                    style={{
                      position: 'absolute',
                      width: 10,
                      height: 10,
                      borderRadius: '50%',
                      background: '#fbbf24',
                      border: '1.5px solid #18181b',
                      cursor: h.cursor,
                      pointerEvents: 'auto',
                      ...(h.top !== undefined ? { top: h.top } : {}),
                      ...(h.bottom !== undefined ? { bottom: h.bottom } : {}),
                      ...(h.left !== undefined ? { left: h.left } : {}),
                      ...(h.right !== undefined ? { right: h.right } : {}),
                    }}
                  />
                ))}
              </div>
            );
          })()}

          {/* Interactive On-Canvas Bezier Pen Path Gizmo (v11) */}
          {showGizmo && selectedClip && project && selectedClip.mask.shape === 'bezier' && (() => {
            const localUs = Math.max(0, curTimeForGizmo - selectedClip.timelineStartUs);
            const pts = evaluateBezierMaskAtTime(selectedClip.mask, localUs);
            if (pts.length === 0) return null;
            const asset = selectedClip.assetId ? project.assets[selectedClip.assetId] : undefined;
            const mediaEl = selectedClip.assetId
              ? mediaElementsRef.current.get(selectedClip.id) ?? mediaElementsRef.current.get(selectedClip.assetId)
              : undefined;
            const srcW =
              (mediaEl instanceof HTMLVideoElement ? mediaEl.videoWidth : mediaEl?.naturalWidth) ||
              asset?.width ||
              project.settings.width;
            const srcH =
              (mediaEl instanceof HTMLVideoElement ? mediaEl.videoHeight : mediaEl?.naturalHeight) ||
              asset?.height ||
              project.settings.height;
            const fit = computeClipFitFactors(srcW, srcH, project.settings.width, project.settings.height, selectedClip.transform.fillMode);
            const clipTransform: ClipStageTransformInput = {
              x: getClipPropertyAtTime(selectedClip, 'x', localUs),
              y: getClipPropertyAtTime(selectedClip, 'y', localUs),
              scaleX: getClipPropertyAtTime(selectedClip, 'scaleX', localUs),
              scaleY: getClipPropertyAtTime(selectedClip, 'scaleY', localUs),
              rotation: getClipPropertyAtTime(selectedClip, 'rotation', localUs),
              flipH: selectedClip.transform.flipH,
              flipV: selectedClip.transform.flipV,
              fillMode: selectedClip.transform.fillMode,
            };
            const stagePts = pts.map((p) => {
              const a = clipUvToStageNorm(p.x, p.y, clipTransform, fit);
              const hi = clipUvToStageNorm(p.inX, p.inY, clipTransform, fit);
              const ho = clipUvToStageNorm(p.outX, p.outY, clipTransform, fit);
              return {
                ax: a.sx * 100,
                ay: a.sy * 100,
                ix: hi.sx * 100,
                iy: hi.sy * 100,
                ox: ho.sx * 100,
                oy: ho.sy * 100,
              };
            });
            const closed = selectedClip.mask.bezierClosed !== false;
            const segCount = closed ? stagePts.length : Math.max(0, stagePts.length - 1);
            let d = `M ${stagePts[0]!.ax.toFixed(2)} ${stagePts[0]!.ay.toFixed(2)}`;
            for (let i = 0; i < segCount; i++) {
              const cur = stagePts[i]!;
              const nxt = stagePts[(i + 1) % stagePts.length]!;
              d += ` C ${cur.ox.toFixed(2)} ${cur.oy.toFixed(2)}, ${nxt.ix.toFixed(2)} ${nxt.iy.toFixed(2)}, ${nxt.ax.toFixed(2)} ${nxt.ay.toFixed(2)}`;
            }
            if (closed && stagePts.length >= 2) d += ' Z';

            const startDragPt = (e: React.PointerEvent, idx: number, handle: 'anchor' | 'in' | 'out') => {
              e.stopPropagation();
              stageRef.current?.setPointerCapture(e.pointerId);
              dragRef.current = {
                kind: 'bezier-pt',
                clipId: selectedClip.id,
                pointIdx: idx,
                handle,
                startX: e.clientX,
                startY: e.clientY,
                origPoints: pts.map((p) => ({ ...p })),
                clipTransform,
                fit,
                localUs,
              };
            };

            return (
              <svg
                data-testid="bezier-mask-gizmo"
                viewBox="0 0 100 100"
                preserveAspectRatio="none"
                style={{ position: 'absolute', inset: 0, width: '100%', height: '100%', pointerEvents: 'none', zIndex: 7 }}
              >
                <path
                  d={d}
                  fill="rgba(56, 189, 248, 0.10)"
                  stroke="#fbbf24"
                  strokeWidth={0.45}
                  strokeDasharray="1.2 0.8"
                  vectorEffect="non-scaling-stroke"
                />
                {stagePts.map((sp, idx) => (
                  <g key={idx}>
                    <line x1={sp.ix} y1={sp.iy} x2={sp.ax} y2={sp.ay} stroke="rgba(56,189,248,0.65)" strokeWidth={0.28} />
                    <line x1={sp.ax} y1={sp.ay} x2={sp.ox} y2={sp.oy} stroke="rgba(56,189,248,0.65)" strokeWidth={0.28} />
                    <circle
                      cx={sp.ix}
                      cy={sp.iy}
                      r={0.85}
                      fill="#0ea5e9"
                      stroke="#05131f"
                      strokeWidth={0.25}
                      style={{ pointerEvents: 'auto', cursor: 'grab' }}
                      onPointerDown={(e) => startDragPt(e, idx, 'in')}
                    />
                    <circle
                      cx={sp.ox}
                      cy={sp.oy}
                      r={0.85}
                      fill="#38bdf8"
                      stroke="#05131f"
                      strokeWidth={0.25}
                      style={{ pointerEvents: 'auto', cursor: 'grab' }}
                      onPointerDown={(e) => startDragPt(e, idx, 'out')}
                    />
                    <circle
                      cx={sp.ax}
                      cy={sp.ay}
                      r={1.35}
                      fill="#fbbf24"
                      stroke="#18181b"
                      strokeWidth={0.35}
                      style={{ pointerEvents: 'auto', cursor: 'move' }}
                      onPointerDown={(e) => startDragPt(e, idx, 'anchor')}
                    />
                  </g>
                ))}
              </svg>
            );
          })()}

          {/* Floating Liquid Glass Teleprompter Overlay (v11) */}
          <TeleprompterOverlay open={showTeleprompter} onClose={() => setShowTeleprompter(false)} />

          {/* Drop-to-Canvas Visual Indicator */}
          {canvasDragOver && (
            <div
              style={{
                position: 'absolute',
                inset: 0,
                background: 'rgba(10, 132, 255, 0.16)',
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'center',
                pointerEvents: 'none',
                zIndex: 14,
              }}
            >
              <div className="liquid-glass-pill" style={{ padding: '7px 14px', fontSize: 12, fontWeight: 700, color: 'var(--text)' }}>
                Thả vào đây để đặt trực tiếp lên Canvas
              </div>
            </div>
          )}

          {/* Floating Quick-Action Mini Bar for Selected Active Clip */}
          {showGizmo && selectedClip && !inlineTextEdit && (
            <div
              data-testid="floating-quick-bar"
              onPointerDown={(e) => e.stopPropagation()}
              className="liquid-glass-pill"
              style={{
                position: 'absolute',
                bottom: 10,
                left: '50%',
                transform: 'translateX(-50%)',
                padding: '4px 8px',
                display: 'flex',
                alignItems: 'center',
                gap: 4,
                zIndex: 11,
              }}
            >
              <button
                className="glass-btn"
                style={{ padding: '3px 6px', fontSize: 10.5 }}
                onClick={() => void splitClipAtPlayhead(selectedClip.id)}
                title="Cắt đôi tại Playhead"
              >
                <Scissors size={11} />
              </button>
              <button
                className="glass-btn"
                style={{ padding: '3px 6px', fontSize: 10.5 }}
                onClick={() => void duplicateSelectedClip()}
                title="Nhân bản clip"
              >
                <Copy size={11} />
              </button>
              <button
                className={`glass-btn ${selectedClip.transform.flipH ? 'glass-btn-active' : ''}`}
                style={{ padding: '3px 6px', fontSize: 10.5 }}
                onClick={() =>
                  void updateSelectedClip('Lật ngang (Flip H)', (c) => {
                    c.transform.flipH = !c.transform.flipH;
                  })
                }
                title="Lật ngang"
              >
                <FlipHorizontal2 size={11} />
              </button>
              {(selectedClip.kind === 'video' || selectedClip.kind === 'image') && (
                <button
                  className={`glass-btn ${selectedClip.mask.shape !== 'none' ? 'glass-btn-active' : ''}`}
                  style={{ padding: '3px 6px', fontSize: 10.5 }}
                  onClick={() =>
                    void updateSelectedClip(
                      selectedClip.mask.shape === 'none' ? 'Bật Mask Tròn' : 'Tắt Mask',
                      (c) => {
                        c.mask.shape = c.mask.shape === 'none' ? 'circle' : 'none';
                      }
                    )
                  }
                  title="Bật/Tắt Mask nhanh trên Canvas"
                >
                  <Circle size={11} />
                </button>
              )}
              {selectedClip.kind === 'text' && selectedClip.text && (
                <button
                  className="glass-btn"
                  style={{ padding: '3px 6px', fontSize: 10.5 }}
                  onClick={() => setInlineTextEdit({ clipId: selectedClip.id, value: selectedClip.text!.text })}
                  title="Sửa nhanh nội dung chữ"
                >
                  <Type size={11} />
                </button>
              )}
              <button
                className="glass-btn"
                style={{ padding: '3px 6px', fontSize: 10.5 }}
                onClick={() =>
                  void updateSelectedClip('Reset vị trí & tỷ lệ', (c) => {
                    c.transform.x = 0;
                    c.transform.y = 0;
                    c.transform.scaleX = 1;
                    c.transform.scaleY = 1;
                    c.transform.rotation = 0;
                  })
                }
                title="Đặt lại Transform về mặc định"
              >
                <RotateCcw size={11} />
              </button>
              <button
                className="glass-btn"
                style={{ padding: '3px 6px', fontSize: 10.5, color: 'var(--rose)' }}
                onClick={() => void deleteSelectedClip()}
                title="Xóa clip"
              >
                <Trash2 size={11} />
              </button>
            </div>
          )}

          {/* Snap Center Flash Guides */}
          {snapAxes.x && (
            <div style={{ position: 'absolute', left: '50%', top: 0, bottom: 0, width: 1.5, background: '#22d3ee', pointerEvents: 'none' }} />
          )}
          {snapAxes.y && (
            <div style={{ position: 'absolute', top: '50%', left: 0, right: 0, height: 1.5, background: '#22d3ee', pointerEvents: 'none' }} />
          )}

          {/* Before / After Vertical Wipe Compare Handle */}
          {compareMode && (
            <div
              onPointerDown={(e) => {
                e.stopPropagation();
                stageRef.current?.setPointerCapture(e.pointerId);
                dragRef.current = { kind: 'compare' };
              }}
              style={{
                position: 'absolute',
                left: `${compareSplitX * 100}%`,
                top: 0,
                bottom: 0,
                width: 3,
                marginLeft: -1.5,
                background: 'linear-gradient(180deg, #22d3ee, #ffffff, #a78bfa)',
                boxShadow: '0 0 12px rgba(34,211,238,0.85)',
                cursor: 'ew-resize',
                zIndex: 8,
              }}
            >
              <div
                className="liquid-glass-pill mono"
                style={{
                  position: 'absolute',
                  top: 12,
                  left: '50%',
                  transform: 'translateX(-50%)',
                  padding: '3px 8px',
                  fontSize: 9.5,
                  fontWeight: 700,
                  whiteSpace: 'nowrap',
                  color: '#fff',
                  background: 'rgba(2,6,23,0.82)',
                }}
              >
                Gốc ◀ | ▶ Đã chỉnh
              </div>
            </div>
          )}

          {/* Double-Click Inline Text Quick-Edit Modal */}
          {inlineTextEdit && (
            <div
              onPointerDown={(e) => e.stopPropagation()}
              style={{
                position: 'absolute',
                bottom: 14,
                left: '8%',
                right: '8%',
                padding: 10,
                borderRadius: 12,
                background: 'rgba(15, 23, 42, 0.9)',
                backdropFilter: 'blur(16px)',
                border: '1px solid rgba(34,211,238,0.6)',
                display: 'flex',
                gap: 8,
                zIndex: 12,
              }}
            >
              <input
                autoFocus
                className="glass-input"
                value={inlineTextEdit.value}
                onChange={(e) => {
                  const val = e.target.value;
                  setInlineTextEdit({ ...inlineTextEdit, value: val });
                  previewSelectedClip((c) => {
                    if (c.text) {
                      c.text.text = val;
                      c.name = val.slice(0, 24);
                    }
                  });
                }}
                onKeyDown={(e) => {
                  if (e.key === 'Enter' || e.key === 'Escape') {
                    setInlineTextEdit(null);
                    void commitCurrentProject('Sửa nhanh Text trên Canvas');
                  }
                }}
              />
              <button
                className="glass-btn glass-btn-primary"
                onClick={() => {
                  setInlineTextEdit(null);
                  void commitCurrentProject('Sửa nhanh Text trên Canvas');
                }}
              >
                OK
              </button>
            </div>
          )}

          {/* TikTok / Reels / Shorts Safe Zone Guides (Visualizes mobile UI obstructions) */}
          {showSafeZones && (
            <div style={{ position: 'absolute', inset: 0, pointerEvents: 'none' }}>
              <div style={{ position: 'absolute', inset: '10% 15% 24% 6%', border: '1px dashed rgba(251, 191, 36, 0.72)', borderRadius: 8 }} />
              <div style={{ position: 'absolute', right: 0, top: '42%', bottom: '18%', width: '14%', background: 'rgba(244, 63, 94, 0.14)', borderLeft: '1px dashed rgba(244, 63, 94, 0.5)', display: 'flex', alignItems: 'center', justifyContent: 'center', fontSize: 9, color: 'rgba(255,255,255,0.75)', writingMode: 'vertical-rl' }}>
                UI Nút Like / Share
              </div>
              <div style={{ position: 'absolute', left: 0, right: 0, bottom: 0, height: '22%', background: 'rgba(244, 63, 94, 0.12)', borderTop: '1px dashed rgba(244, 63, 94, 0.5)', display: 'flex', alignItems: 'center', justifyContent: 'center', fontSize: 10, color: 'rgba(255,255,255,0.75)' }}>
                Vùng Caption / Mô tả TikTok & Reels (Tránh đặt chữ)
              </div>
              <div style={{ position: 'absolute', left: '50%', top: 0, bottom: 0, width: 1, background: 'rgba(56,189,248,0.28)' }} />
              <div style={{ position: 'absolute', top: '50%', left: 0, right: 0, height: 1, background: 'rgba(56,189,248,0.28)' }} />
            </div>
          )}

          {/* Empty State with 1-Click Quick Start Actions */}
          {project && Object.keys(project.clips).length === 0 && (
            <div
              onPointerDown={(e) => e.stopPropagation()}
              style={{
                position: 'absolute',
                inset: 0,
                display: 'flex',
                flexDirection: 'column',
                alignItems: 'center',
                justifyContent: 'center',
                gap: 12,
                color: 'var(--muted)',
                fontSize: 13,
                padding: 20,
                textAlign: 'center',
              }}
            >
              <Sparkles size={24} style={{ color: '#38bdf8' }} />
              <div style={{ fontWeight: 600, color: '#f3f5f9' }}>Bắt đầu nhanh trong 1 click</div>
              <div style={{ fontSize: 12, color: '#cbd5e1', maxWidth: 280 }}>
                Chọn từ 38 mẫu dựng sẵn chuẩn CapCut có video demo, dán kịch bản để AI dựng tự động hoặc kéo thả video vào cột Media.
              </div>
              <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', justifyContent: 'center' }}>
                <button
                  className="glass-btn glass-btn-primary"
                  onClick={() => useEditorStore.getState().setQuickCreateOpen(true, 'templates')}
                >
                  Mẫu Làm Nhanh (38)
                </button>
                <button
                  className="glass-btn"
                  style={{ color: '#f3f5f9', backgroundColor: 'rgba(255,255,255,0.12)', borderColor: 'rgba(255,255,255,0.22)' }}
                  onClick={() => useEditorStore.getState().setQuickCreateOpen(true, 'script')}
                >
                  AI Kịch Bản → Video
                </button>
              </div>
            </div>
          )}
        </div>
      </div>

      {/* Floating Refractive Liquid Glass Transport Capsule + Stereo VU Meter */}
      <div style={{ display: 'flex', justifyContent: 'center', marginTop: 10, zIndex: 2 }}>
        <div className="liquid-glass-pill" style={{ display: 'flex', alignItems: 'center', gap: 10, padding: '6px 14px' }}>
          <span ref={timecodeRef} className="mono" style={{ fontSize: 12, color: 'var(--cyan)', minWidth: 88 }}>
            {formatTimecode(playheadUs)}
          </span>
          <span ref={shuttleBadgeRef} className="mono" style={{ fontSize: 10.5, color: 'var(--amber)', minWidth: 18 }} />
          <span className="mono" style={{ fontSize: 11, color: 'var(--text-secondary)' }}>
            / {formatTimecode(totalDurationUs)}
          </span>

          <div style={{ width: 1, height: 18, background: 'var(--line2)' }} />

          <button className="glass-btn" onClick={() => setPlayheadUs(0)} title="Về đầu (Home)">
            <SkipBack size={13} />
          </button>
          <button
            className="glass-btn glass-btn-primary"
            style={{ width: 34, height: 30, borderRadius: 999, padding: 0 }}
            onClick={() => setIsPlaying(!isPlaying)}
            title="Phát / Tạm dừng (Space hoặc J/K/L)"
          >
            {isPlaying ? <Pause size={15} /> : <Play size={15} />}
          </button>
          <button className="glass-btn" onClick={() => setPlayheadUs(totalDurationUs)} title="Đến cuối (End)">
            <SkipForward size={13} />
          </button>

          <div style={{ width: 1, height: 18, background: 'var(--line2)' }} />

          {/* Stereo L/R dBFS Meter */}
          <div title="Master Audio Stereo VU Meter (L/R)" style={{ width: 52, display: 'flex', flexDirection: 'column', gap: 3 }}>
            <div style={{ height: 4, background: 'var(--track)', borderRadius: 3, overflow: 'hidden' }}>
              <div
                ref={vuLeftRef}
                style={{ width: '0%', height: '100%', background: 'linear-gradient(90deg, #34d399, #fbbf24 80%, #fb7185)', transition: 'width 40ms linear' }}
              />
            </div>
            <div style={{ height: 4, background: 'var(--track)', borderRadius: 3, overflow: 'hidden' }}>
              <div
                ref={vuRightRef}
                style={{ width: '0%', height: '100%', background: 'linear-gradient(90deg, #34d399, #fbbf24 80%, #fb7185)', transition: 'width 40ms linear' }}
              />
            </div>
          </div>
          <span ref={lufsRef} className="mono" style={{ fontSize: 9.5, color: 'var(--text-secondary)', minWidth: 46 }}>
            -- LUFS
          </span>

          <div style={{ width: 1, height: 18, background: 'var(--line2)' }} />

          <button className="glass-btn" onClick={() => void splitClipAtPlayhead()} title="Cắt đôi tại Playhead (Cmd+B)">
            <Scissors size={13} /> Split
          </button>
          <button
            className="glass-btn"
            onClick={() => void deleteSelectedClip()}
            disabled={!selectedClipId}
            title="Xóa clip (Delete)"
          >
            <Trash2 size={13} />
          </button>
        </div>
      </div>
    </div>
  );
};
