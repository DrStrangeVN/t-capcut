import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Eye, Pause, Play, RotateCcw, Type, Volume2, VolumeX } from 'lucide-react';
import {
  US_PER_SEC,
  createEmptyProject,
  mapLocalTimelineToSourceUs,
  resolveEffectiveClips,
  type MediaAsset,
} from '@t-capcut/schema';
import { AUDIO_BY_ID } from '@t-capcut/presets/core';
import {
  applyVideoTemplateToProject,
  type VideoTemplatePreset,
} from '@t-capcut/presets/templates';
import { assetMediaUrl, engineApi, presetAudioStreamUrl } from '../engine/api';
import { renderAllOverlays2D, subscribeOverlayAssetReady } from '../engine/OverlayRenderer';
import { SCENE_BY_ID, resolveTemplateSceneIds } from '../engine/templateSceneCatalog';
import { clampSlotTransform } from '../engine/templateWorkflow';
import { WebGLCompositor } from '../engine/WebGLCompositor';

export interface TemplateRealPreviewProps {
  template: VideoTemplatePreset;
  /** Slot-indexed user assets (video or image). Null/undefined slots automatically display HD template scenes. */
  slotAssets: Array<MediaAsset | null>;
  slotSlipUs?: Record<number, number>;
  slotTransforms?: Record<number, { scale?: number; x?: number; y?: number; fillMode?: 'cover' | 'fit' }>;
  textOverrides?: Record<number, string>;
  textPositions?: Record<number, number>;
  lutIntensity?: number;
  pacingScale?: number;
  musicVolume?: number;
  keepOriginalAudio?: boolean;
  /** Active slot index currently selected in tray for canvas drag-to-pan. */
  activeSlotIdx?: number;
  /** When changed to a non-null slot index, seeks the live WebGL preview directly into that slot. */
  focusSlotIdx?: number | null;
  /** Increment to force re-seeking to focusSlotIdx (e.g. when scrubbing slot slip). */
  seekTrigger?: number;
  height?: number;
  autoPlay?: boolean;
  onActiveSlotChange?: (slotIdx: number) => void;
  onSlotPan?: (slotIdx: number, x: number, y: number) => void;
  onSelectText?: (textIdx: number) => void;
}

function formatSec(us: number): string {
  const s = Math.max(0, us / US_PER_SEC);
  return `${s.toFixed(1)}s`;
}

/**
 * Embedded REAL WebGL2 + Overlay2D + Audio WYSIWYG Preview Engine for CapCut-style Template editing.
 * Renders BOTH user videos and user images with the template's real 3D .cube LUT, GPU VFX shaders,
 * WebGL transitions, split/PiP masks, clip animations, and live-edited WordArt/Karaoke/Stickers.
 */
export const TemplateRealPreview: React.FC<TemplateRealPreviewProps> = ({
  template,
  slotAssets,
  slotSlipUs,
  slotTransforms,
  textOverrides,
  textPositions,
  lutIntensity,
  pacingScale,
  musicVolume,
  keepOriginalAudio,
  activeSlotIdx = 0,
  focusSlotIdx = null,
  seekTrigger = 0,
  height = 380,
  autoPlay = true,
  onActiveSlotChange,
  onSlotPan,
  onSelectText,
}) => {
  const glCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const ovCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const stageBoxRef = useRef<HTMLDivElement | null>(null);
  const audioRef = useRef<HTMLAudioElement | null>(null);
  const compositorRef = useRef<WebGLCompositor | null>(null);
  const mediaMapRef = useRef<Map<string, HTMLVideoElement | HTMLImageElement>>(new Map());
  const srcSigRef = useRef<Map<string, string>>(new Map());
  const emptyMaskMapRef = useRef<Map<string, HTMLVideoElement>>(new Map());
  const curTimeUsRef = useRef<number>(0);
  const playingRef = useRef<boolean>(autoPlay);
  const assetReadyVerRef = useRef<number>(0);
  const lastSlotReportedRef = useRef<number>(-1);
  const lastTextSigRef = useRef<string>('');
  const progressFillRef = useRef<HTMLDivElement | null>(null);
  const timeLabelRef = useRef<HTMLSpanElement | null>(null);
  const panDragRef = useRef<{
    pointerId: number;
    startX: number;
    startY: number;
    origX: number;
    origY: number;
    slotIdx: number;
    didDrag: boolean;
  } | null>(null);
  const scrubDragRef = useRef<boolean>(false);

  const [isPlaying, setIsPlaying] = useState<boolean>(autoPlay);
  const [muted, setMuted] = useState<boolean>(true);
  const [lutReadyVer, setLutReadyVer] = useState<number>(0);
  const [bypassGrade, setBypassGrade] = useState<boolean>(false);
  const [scrubHover, setScrubHover] = useState<{ xPct: number; label: string; sec: number } | null>(null);
  const [activeTextIndices, setActiveTextIndices] = useState<number[]>([]);

  useEffect(() => {
    playingRef.current = isPlaying;
  }, [isPlaying]);

  const fallbackSceneIds = useMemo(() => resolveTemplateSceneIds(template), [template]);

  // Build real in-memory Project matching Timeline & Export 1:1
  const { previewProject, totalDurationUs, slotRanges } = useMemo(() => {
    const resolvedAssets: MediaAsset[] = template.slots.map((slot, idx) => {
      const assigned = slotAssets[idx];
      if (assigned) return assigned;
      const sid = fallbackSceneIds[idx % Math.max(1, fallbackSceneIds.length)] ?? 'scene_fashion_portrait';
      const info = SCENE_BY_ID[sid];
      return {
        id: `__scene_${sid}_${idx}`,
        name: slot.label,
        kind: 'image',
        sourcePath: info?.url ?? `/template-scenes/${sid}.webp`,
        durationUs: 6 * US_PER_SEC,
        width: info?.orientation === 'landscape' ? 960 : 540,
        height: info?.orientation === 'landscape' ? 540 : 960,
        fps: 30,
        hasAudio: false,
        fileSizeBytes: 1,
        createdAt: 0,
        proxyStatus: 'ready',
      };
    });

    const base = createEmptyProject(`tpl_prev_${template.id}`, template.name);
    const proj = applyVideoTemplateToProject(base, template, resolvedAssets, null, {
      slotSlipUs,
      slotTransforms,
      textOverrides,
      textPositions,
      lutIntensity: bypassGrade ? 0 : lutIntensity,
      pacingScale,
      musicVolume,
      keepOriginalAudio,
    });

    const clips = Object.values(proj.clips);
    const ranges: Array<{ slotIdx: number; startUs: number; endUs: number; isOverlay: boolean }> = [];
    for (const c of clips) {
      if (typeof c.templateSlotIndex === 'number') {
        ranges.push({
          slotIdx: c.templateSlotIndex,
          startUs: c.timelineStartUs,
          endUs: c.timelineStartUs + c.durationUs,
          isOverlay: template.slots[c.templateSlotIndex]?.trackRole === 'overlay',
        });
      }
    }
    ranges.sort((a, b) => a.slotIdx - b.slotIdx);
    const maxUs = Math.max(
      2 * US_PER_SEC,
      clips.reduce((acc, c) => Math.max(acc, c.timelineStartUs + c.durationUs), 0)
    );
    return { previewProject: proj, totalDurationUs: maxUs, slotRanges: ranges };
  }, [template, slotAssets, slotSlipUs, slotTransforms, textOverrides, textPositions, lutIntensity, bypassGrade, pacingScale, musicVolume, keepOriginalAudio, fallbackSceneIds]);

  const musicPreset = AUDIO_BY_ID[template.musicId];
  const musicUrl = musicPreset ? presetAudioStreamUrl(musicPreset.filename) : null;

  // Reset playhead when template switches
  useEffect(() => {
    curTimeUsRef.current = 0;
    lastSlotReportedRef.current = -1;
    setIsPlaying(autoPlay);
    playingRef.current = autoPlay;
  }, [template.id, autoPlay]);

  // Seek directly into focused slot when user clicks a slot card or drags slip slider
  useEffect(() => {
    if (focusSlotIdx == null) return;
    const r = slotRanges.find((x) => x.slotIdx === focusSlotIdx);
    if (!r) return;
    const target = Math.min(r.endUs - 50_000, r.startUs + Math.min(350_000, (r.endUs - r.startUs) * 0.25));
    curTimeUsRef.current = Math.max(0, target);
    if (audioRef.current && musicUrl) {
      try {
        audioRef.current.currentTime = curTimeUsRef.current / US_PER_SEC;
      } catch {
        /* ignore */
      }
    }
    assetReadyVerRef.current += 1;
  }, [focusSlotIdx, seekTrigger, slotRanges, musicUrl]);

  // Initialize dedicated WebGL2 compositor
  useEffect(() => {
    const glCanvas = glCanvasRef.current;
    if (!glCanvas) return;
    const comp = new WebGLCompositor(glCanvas);
    compositorRef.current = comp;
    return () => {
      comp.dispose();
      compositorRef.current = null;
      mediaMapRef.current.forEach((el) => {
        if (el instanceof HTMLVideoElement) {
          el.pause();
          el.removeAttribute('src');
          el.load();
        }
      });
      mediaMapRef.current.clear();
      srcSigRef.current.clear();
    };
  }, []);

  // Load and upload template's real 3D .cube LUT into GPU
  useEffect(() => {
    let alive = true;
    void engineApi
      .getBuiltinLut(template.lutId)
      .then((res) => {
        if (!alive || !compositorRef.current) return;
        compositorRef.current.uploadLut({
          id: template.lutId,
          title: res.title,
          size: res.size,
          data: new Float32Array(res.data),
        });
        assetReadyVerRef.current += 1;
        setLutReadyVer((v) => v + 1);
      })
      .catch(() => {});
    return () => {
      alive = false;
    };
  }, [template.lutId]);

  // Sync HTMLVideoElement / HTMLImageElement pool keyed by clip.id
  useEffect(() => {
    const flatClips = resolveEffectiveClips(previewProject, null);
    const map = mediaMapRef.current;
    const sigMap = srcSigRef.current;
    const validIds = new Set<string>();

    for (const clip of flatClips) {
      if (!clip.assetId || (clip.kind !== 'video' && clip.kind !== 'image')) continue;
      const asset = previewProject.assets[clip.assetId];
      if (!asset) continue;
      validIds.add(clip.id);

      const isFallbackScene = asset.id.startsWith('__scene_');
      const srcUrl = isFallbackScene
        ? asset.sourcePath
        : assetMediaUrl(asset.id, asset.proxyPath ? 'proxy' : 'source');

      if (asset.kind === 'image') {
        let img = map.get(clip.id) as HTMLImageElement | undefined;
        if (!img || !(img instanceof HTMLImageElement)) {
          img = new Image();
          img.crossOrigin = 'anonymous';
          img.addEventListener('load', () => {
            assetReadyVerRef.current += 1;
          });
          img.src = srcUrl;
          map.set(clip.id, img);
          sigMap.set(clip.id, srcUrl);
        } else if (sigMap.get(clip.id) !== srcUrl) {
          img.src = srcUrl;
          sigMap.set(clip.id, srcUrl);
        }
      } else {
        let vid = map.get(clip.id) as HTMLVideoElement | undefined;
        if (!vid || !(vid instanceof HTMLVideoElement)) {
          vid = document.createElement('video');
          vid.crossOrigin = 'anonymous';
          vid.preload = 'auto';
          vid.muted = true;
          vid.playsInline = true;
          vid.addEventListener('loadeddata', () => {
            assetReadyVerRef.current += 1;
          });
          vid.addEventListener('seeked', () => {
            assetReadyVerRef.current += 1;
          });
          vid.src = srcUrl;
          map.set(clip.id, vid);
          sigMap.set(clip.id, srcUrl);
        } else if (sigMap.get(clip.id) !== srcUrl) {
          vid.src = srcUrl;
          sigMap.set(clip.id, srcUrl);
        }
      }
    }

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
    assetReadyVerRef.current += 1;
  }, [previewProject]);

  // Sync background music element
  useEffect(() => {
    const audio = audioRef.current;
    if (!audio) return;
    audio.muted = muted;
    audio.volume = Math.max(0, Math.min(1, musicVolume ?? 0.72));
    if (isPlaying && !muted && musicUrl) {
      audio.currentTime = (curTimeUsRef.current / US_PER_SEC) % Math.max(1, audio.duration || 30);
      void audio.play().catch(() => {});
    } else {
      audio.pause();
    }
  }, [isPlaying, muted, musicUrl, musicVolume]);

  // Main real-time WebGL2 + Overlay2D render loop
  useEffect(() => {
    const flatClips = resolveEffectiveClips(previewProject, null);
    let rafId = 0;
    let lastTs = performance.now();
    let lastKey = '';

    const unsubOverlay = subscribeOverlayAssetReady(() => {
      assetReadyVerRef.current += 1;
      lastKey = '';
    });

    const tick = (now: number) => {
      const dtMs = Math.min(80, Math.max(0, now - lastTs));
      lastTs = now;

      if (playingRef.current) {
        curTimeUsRef.current += Math.round(dtMs * 1000);
        if (curTimeUsRef.current >= totalDurationUs) {
          curTimeUsRef.current = 0;
          if (audioRef.current && !audioRef.current.paused) {
            audioRef.current.currentTime = 0;
          }
        }
      }

      const curUs = curTimeUsRef.current;

      // Update progress bar + timecode directly via DOM (zero React re-renders)
      if (progressFillRef.current) {
        progressFillRef.current.style.width = `${Math.min(100, (curUs / totalDurationUs) * 100).toFixed(2)}%`;
      }
      if (timeLabelRef.current) {
        timeLabelRef.current.textContent = `${formatSec(curUs)} / ${formatSec(totalDurationUs)}`;
      }

      // Report active main slot index back to parent tray when it changes
      if (onActiveSlotChange) {
        const activeRange =
          slotRanges.find((r) => !r.isOverlay && curUs >= r.startUs && curUs < r.endUs) ??
          slotRanges.find((r) => curUs >= r.startUs && curUs < r.endUs);
        if (activeRange && activeRange.slotIdx !== lastSlotReportedRef.current) {
          lastSlotReportedRef.current = activeRange.slotIdx;
          onActiveSlotChange(activeRange.slotIdx);
        }
      }

      // Report currently visible template text layers for direct on-canvas edit pills
      if (onSelectText) {
        const scale = Math.max(0.5, Math.min(2, pacingScale ?? 1));
        const visible: number[] = [];
        template.texts.forEach((t, idx) => {
          const s = Math.round(t.startUs / scale);
          const e = Math.round((t.startUs + t.durationUs) / scale);
          if (curUs >= s && curUs <= e) visible.push(idx);
        });
        const sig = visible.join(',');
        if (sig !== lastTextSigRef.current) {
          lastTextSigRef.current = sig;
          setActiveTextIndices(visible);
        }
      }

      // Synchronize active video elements
      const activeVisuals = flatClips.filter(
        (c) => (c.kind === 'video' || c.kind === 'image') && c.assetId && curUs >= c.timelineStartUs && curUs < c.timelineStartUs + c.durationUs
      );
      const activeIds = new Set(activeVisuals.map((c) => c.id));
      let hasActiveVideo = false;

      mediaMapRef.current.forEach((el, clipId) => {
        if (!(el instanceof HTMLVideoElement)) return;
        if (!activeIds.has(clipId)) {
          if (!el.paused) el.pause();
          return;
        }
        hasActiveVideo = true;
        const clip = activeVisuals.find((c) => c.id === clipId);
        if (!clip) return;
        const localUs = curUs - clip.timelineStartUs;
        const rawTargetSec = mapLocalTimelineToSourceUs(clip, localUs) / US_PER_SEC;
        const safeDur = Number.isFinite(el.duration) && el.duration > 0.1 ? el.duration : 60;
        const targetSec = Math.max(0, Math.min(safeDur - 0.04, rawTargetSec % safeDur));
        el.playbackRate = Math.min(4, Math.max(0.25, clip.speed.rate || 1));

        if (playingRef.current) {
          if (el.paused) {
            el.currentTime = targetSec;
            void el.play().catch(() => {});
          } else if (Math.abs(el.currentTime - targetSec) > 0.18) {
            el.currentTime = targetSec;
          }
        } else {
          if (!el.paused) el.pause();
          if (Math.abs(el.currentTime - targetSec) > 0.03) {
            el.currentTime = targetSec;
          }
        }
      });

      const key = `${curUs}:${assetReadyVerRef.current}:${lutReadyVer}:${playingRef.current ? 1 : 0}`;
      if (playingRef.current || hasActiveVideo || key !== lastKey) {
        lastKey = key;
        const comp = compositorRef.current;
        if (comp) {
          comp.renderFrame(previewProject, curUs, mediaMapRef.current, emptyMaskMapRef.current, {
            previewScale: 0.72,
          });
        }
        const ovCanvas = ovCanvasRef.current;
        if (ovCanvas) {
          const w = previewProject.settings.width;
          const h = previewProject.settings.height;
          if (ovCanvas.width !== w || ovCanvas.height !== h) {
            ovCanvas.width = w;
            ovCanvas.height = h;
          }
          const ovCtx = ovCanvas.getContext('2d');
          if (ovCtx) {
            renderAllOverlays2D(ovCtx, flatClips, curUs, w, h, {
              selectedClipId: null,
              burnSubtitles: true,
              layerFilter: 'front',
            });
          }
        }
      }

      rafId = requestAnimationFrame(tick);
    };

    rafId = requestAnimationFrame(tick);
    return () => {
      cancelAnimationFrame(rafId);
      unsubOverlay();
    };
  }, [previewProject, totalDurationUs, slotRanges, lutReadyVer, onActiveSlotChange]);

  const aspectCss = `${previewProject.settings.width} / ${previewProject.settings.height}`;

  const seekFromClientX = (el: HTMLDivElement, clientX: number) => {
    const rect = el.getBoundingClientRect();
    const frac = Math.max(0, Math.min(1, (clientX - rect.left) / Math.max(1, rect.width)));
    const us = Math.round(frac * totalDurationUs);
    curTimeUsRef.current = us;
    if (audioRef.current && musicUrl) {
      try {
        audioRef.current.currentTime = us / US_PER_SEC;
      } catch {
        /* ignore */
      }
    }
    assetReadyVerRef.current += 1;
    const hitRange =
      slotRanges.find((r) => !r.isOverlay && us >= r.startUs && us <= r.endUs) ??
      slotRanges[0];
    setScrubHover({
      xPct: frac * 100,
      label: hitRange ? `Cảnh ${hitRange.slotIdx + 1}` : 'Xem nhanh',
      sec: us / US_PER_SEC,
    });
  };

  const mainRanges = slotRanges.filter((r) => !r.isOverlay);

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 8, width: '100%' }}>
      {/* Live WebGL2 + Overlay2D Stage (Click to Play/Pause, Drag > 5px to Pan active slot) */}
      <div
        style={{
          position: 'relative',
          width: '100%',
          height,
          borderRadius: 14,
          background: '#05070c',
          border: '1px solid var(--line2)',
          overflow: 'hidden',
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'center',
          cursor: onSlotPan ? 'grab' : 'pointer',
          touchAction: 'none',
          userSelect: 'none',
        }}
        onPointerDown={(e) => {
          if (e.button !== 0) return;
          const activeRange =
            slotRanges.find((r) => !r.isOverlay && curTimeUsRef.current >= r.startUs && curTimeUsRef.current < r.endUs) ??
            null;
          const targetSlot = activeRange ? activeRange.slotIdx : activeSlotIdx;
          const curTr = clampSlotTransform(slotTransforms?.[targetSlot]);
          panDragRef.current = {
            pointerId: e.pointerId,
            startX: e.clientX,
            startY: e.clientY,
            origX: curTr.x,
            origY: curTr.y,
            slotIdx: targetSlot,
            didDrag: false,
          };
          e.currentTarget.setPointerCapture?.(e.pointerId);
        }}
        onPointerMove={(e) => {
          const drag = panDragRef.current;
          if (!drag || drag.pointerId !== e.pointerId || !onSlotPan) return;
          const dxPx = e.clientX - drag.startX;
          const dyPx = e.clientY - drag.startY;
          if (!drag.didDrag && Math.hypot(dxPx, dyPx) < 5) return;
          drag.didDrag = true;
          const box = stageBoxRef.current?.getBoundingClientRect() ?? e.currentTarget.getBoundingClientRect();
          const nextX = Math.max(-0.5, Math.min(0.5, Number((drag.origX + dxPx / Math.max(80, box.width)).toFixed(3))));
          const nextY = Math.max(-0.5, Math.min(0.5, Number((drag.origY + dyPx / Math.max(80, box.height)).toFixed(3))));
          onSlotPan(drag.slotIdx, nextX, nextY);
        }}
        onPointerUp={(e) => {
          const drag = panDragRef.current;
          panDragRef.current = null;
          try {
            e.currentTarget.releasePointerCapture?.(e.pointerId);
          } catch {
            /* ignore */
          }
          if (!drag || !drag.didDrag) {
            setIsPlaying((p) => !p);
          }
        }}
      >
        <div
          ref={stageBoxRef}
          style={{
            position: 'relative',
            aspectRatio: aspectCss,
            height: '100%',
            maxWidth: '100%',
            maxHeight: '100%',
            boxShadow: '0 14px 40px rgba(0,0,0,0.55)',
            background: '#000',
            overflow: 'hidden',
          }}
        >
          <canvas
            ref={glCanvasRef}
            style={{ width: '100%', height: '100%', display: 'block' }}
          />
          <canvas
            ref={ovCanvasRef}
            style={{
              position: 'absolute',
              inset: 0,
              width: '100%',
              height: '100%',
              pointerEvents: 'none',
              display: 'block',
            }}
          />
        </div>

        {/* Live WebGL Badge */}
        <div
          style={{
            position: 'absolute',
            top: 10,
            left: 10,
            display: 'inline-flex',
            alignItems: 'center',
            gap: 5,
            padding: '3px 8px',
            borderRadius: 999,
            background: 'rgba(8,10,16,0.72)',
            backdropFilter: 'blur(8px)',
            border: '1px solid rgba(255,255,255,0.14)',
            fontSize: 10,
            fontWeight: 700,
            color: '#e2e8f0',
            pointerEvents: 'none',
          }}
        >
          <span
            style={{
              width: 6,
              height: 6,
              borderRadius: '50%',
              background: bypassGrade ? '#f59e0b' : isPlaying ? '#34d399' : '#94a3b8',
            }}
          />
          {bypassGrade ? 'GỐC (Bỏ LUT)' : `LIVE WebGL2 · ${template.aspectRatio}`}
        </div>

        {/* Hold-to-Compare LUT Button */}
        <button
          type="button"
          className="glass-btn"
          style={{
            position: 'absolute',
            top: 10,
            right: 10,
            padding: '3px 8px',
            fontSize: 10,
            fontWeight: 700,
            background: bypassGrade ? 'rgba(245,158,11,0.28)' : 'rgba(8,10,16,0.74)',
            borderColor: bypassGrade ? '#f59e0b' : 'rgba(255,255,255,0.16)',
            color: '#f8fafc',
          }}
          onPointerDown={(e) => {
            e.stopPropagation();
            setBypassGrade(true);
            assetReadyVerRef.current += 1;
          }}
          onPointerUp={(e) => {
            e.stopPropagation();
            setBypassGrade(false);
            assetReadyVerRef.current += 1;
          }}
          onPointerLeave={() => {
            if (bypassGrade) {
              setBypassGrade(false);
              assetReadyVerRef.current += 1;
            }
          }}
          onPointerCancel={() => setBypassGrade(false)}
          onClick={(e) => e.stopPropagation()}
          title="Nhấn giữ để so sánh cảnh gốc (chưa áp màu LUT)"
        >
          <Eye size={11} /> Gốc / Màu
        </button>

        {/* Direct clickable pills for visible texts */}
        {onSelectText && activeTextIndices.length > 0 && (
          <div
            onPointerDown={(e) => e.stopPropagation()}
            onPointerUp={(e) => e.stopPropagation()}
            onClick={(e) => e.stopPropagation()}
            style={{
              position: 'absolute',
              bottom: 10,
              left: 10,
              right: 10,
              display: 'flex',
              flexWrap: 'wrap',
              gap: 5,
              justifyContent: 'center',
              pointerEvents: 'auto',
            }}
          >
            {activeTextIndices.slice(0, 3).map((tIdx) => {
              const label = (textOverrides?.[tIdx] ?? template.texts[tIdx]?.text ?? '').trim();
              if (!label) return null;
              return (
                <button
                  key={tIdx}
                  type="button"
                  onClick={() => onSelectText(tIdx)}
                  style={{
                    display: 'inline-flex',
                    alignItems: 'center',
                    gap: 4,
                    padding: '3px 8px',
                    borderRadius: 999,
                    background: 'rgba(10,132,255,0.85)',
                    border: '1px solid rgba(255,255,255,0.28)',
                    color: '#fff',
                    fontSize: 10,
                    fontWeight: 700,
                    cursor: 'pointer',
                    maxWidth: 180,
                    overflow: 'hidden',
                    textOverflow: 'ellipsis',
                    whiteSpace: 'nowrap',
                  }}
                  title="Bấm để sửa nhanh chữ này"
                >
                  <Type size={10} /> {label}
                </button>
              );
            })}
          </div>
        )}
      </div>

      {/* Interactive Transport & Slot-Cut Scrub Bar */}
      <div
        style={{
          display: 'flex',
          alignItems: 'center',
          gap: 8,
          padding: '6px 10px',
          borderRadius: 10,
          background: 'var(--raised)',
          border: '1px solid var(--line)',
        }}
      >
        <button
          data-tpl-play-toggle="1"
          className="glass-btn"
          style={{ padding: '4px 7px' }}
          onClick={() => setIsPlaying((p) => !p)}
          title={isPlaying ? 'Tạm dừng (Space)' : 'Phát (Space)'}
        >
          {isPlaying ? <Pause size={13} /> : <Play size={13} fill="currentColor" />}
        </button>

        <button
          className="glass-btn"
          style={{ padding: '4px 6px' }}
          onClick={() => {
            curTimeUsRef.current = 0;
            if (audioRef.current) audioRef.current.currentTime = 0;
            setIsPlaying(true);
            assetReadyVerRef.current += 1;
          }}
          title="Phát lại từ đầu"
        >
          <RotateCcw size={12} />
        </button>

        {/* Pointer-draggable Progress Track with Alternating Slot Colors + Cut Markers */}
        <div
          onPointerDown={(e) => {
            scrubDragRef.current = true;
            e.currentTarget.setPointerCapture?.(e.pointerId);
            seekFromClientX(e.currentTarget, e.clientX);
          }}
          onPointerMove={(e) => {
            const rect = e.currentTarget.getBoundingClientRect();
            const frac = Math.max(0, Math.min(1, (e.clientX - rect.left) / Math.max(1, rect.width)));
            const us = Math.round(frac * totalDurationUs);
            const hit = slotRanges.find((r) => !r.isOverlay && us >= r.startUs && us <= r.endUs) ?? slotRanges[0];
            if (scrubDragRef.current) {
              seekFromClientX(e.currentTarget, e.clientX);
            } else {
              setScrubHover({
                xPct: frac * 100,
                label: hit ? `Cảnh ${hit.slotIdx + 1}` : 'Xem nhanh',
                sec: us / US_PER_SEC,
              });
            }
          }}
          onPointerUp={(e) => {
            scrubDragRef.current = false;
            try {
              e.currentTarget.releasePointerCapture?.(e.pointerId);
            } catch {
              /* ignore */
            }
          }}
          onPointerLeave={() => {
            if (!scrubDragRef.current) setScrubHover(null);
          }}
          style={{
            position: 'relative',
            flex: 1,
            height: 11,
            borderRadius: 999,
            background: 'rgba(255,255,255,0.1)',
            cursor: 'ew-resize',
            overflow: 'visible',
            touchAction: 'none',
          }}
          title="Kéo hoặc nhấp để tua xem từng cảnh"
        >
          <div style={{ position: 'absolute', inset: 0, borderRadius: 999, overflow: 'hidden', pointerEvents: 'none' }}>
            {mainRanges.map((r, idx) => (
              <div
                key={r.slotIdx}
                style={{
                  position: 'absolute',
                  left: `${(r.startUs / totalDurationUs) * 100}%`,
                  width: `${Math.max(1, ((r.endUs - r.startUs) / totalDurationUs) * 100)}%`,
                  top: 0,
                  bottom: 0,
                  background: idx % 2 === 0 ? 'rgba(56,189,248,0.22)' : 'rgba(168,85,247,0.22)',
                  borderRight: '1px solid rgba(255,255,255,0.45)',
                }}
              />
            ))}
            <div
              ref={progressFillRef}
              style={{
                position: 'relative',
                height: '100%',
                width: '0%',
                background: 'linear-gradient(90deg, var(--accent), #38bdf8)',
                borderRadius: 999,
                opacity: 0.9,
              }}
            />
          </div>
          {scrubHover && (
            <div
              style={{
                position: 'absolute',
                left: `${Math.max(6, Math.min(94, scrubHover.xPct))}%`,
                bottom: '135%',
                transform: 'translateX(-50%)',
                padding: '2px 7px',
                borderRadius: 6,
                background: 'rgba(10,12,20,0.92)',
                border: '1px solid rgba(255,255,255,0.18)',
                color: '#f8fafc',
                fontSize: 10,
                fontWeight: 700,
                whiteSpace: 'nowrap',
                pointerEvents: 'none',
                zIndex: 4,
              }}
            >
              {scrubHover.label} · {scrubHover.sec.toFixed(1)}s
            </div>
          )}
        </div>

        <span ref={timeLabelRef} className="mono" style={{ fontSize: 10.5, color: 'var(--muted)', minWidth: 68, textAlign: 'right' }}>
          0.0s / {formatSec(totalDurationUs)}
        </span>

        {musicUrl && (
          <button
            className={`glass-btn ${!muted ? 'glass-btn-active' : ''}`}
            style={{ padding: '4px 7px', fontSize: 10.5 }}
            onClick={() => {
              const nextMuted = !muted;
              setMuted(nextMuted);
              if (!nextMuted && !isPlaying) setIsPlaying(true);
            }}
            title={muted ? 'Bật nhạc nền' : 'Tắt tiếng'}
          >
            {muted ? <VolumeX size={13} /> : <Volume2 size={13} color="#34d399" />}
          </button>
        )}
      </div>

      {musicUrl && <audio ref={audioRef} src={musicUrl} loop preload="auto" style={{ display: 'none' }} />}
    </div>
  );
};
