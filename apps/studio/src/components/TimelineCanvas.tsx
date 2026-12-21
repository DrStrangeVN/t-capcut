import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  ArrowLeft,
  BookmarkPlus,
  ClipboardCopy,
  ClipboardPaste,
  Copy,
  Diamond,
  Layers,
  Lock,
  Magnet,
  Mic,
  MousePointer2,
  Palette,
  Plus,
  Scissors,
  Shuffle,
  Snowflake,
  Sparkles,
  Trash2,
  Unlink,
  Volume2,
  VolumeX,
  Zap,
  ZoomIn,
  ZoomOut,
} from 'lucide-react';
import {
  US_PER_SEC,
  getScopeTracksAndClips,
  type Clip,
  type Track,
  type TrackType,
} from '@t-capcut/schema';
import { TRANSITIONS_CATALOG } from '@t-capcut/presets/core';
import type { AudioPreset, ComposedTextTemplate, StickerPreset, StockMediaPreset, TextPreset, VfxPreset } from '@t-capcut/presets';
import { assetMediaUrl, engineApi } from '../engine/api';
import { playbackClock } from '../engine/PlaybackClock';
import {
  computeAudioFadeDragUs,
  computeAudioVolumeFromY,
  computeAudioVolumeLineY,
  volumeToDbLabel,
} from '../engine/proControlsHelpers';
import { useEditorStore } from '../store/useEditorStore';
import { KeyframeGraphDrawer } from './KeyframeGraphDrawer';
import { VoiceoverRecorder } from './VoiceoverRecorder';

const RULER_H = 26;
const TRACK_H = 44;
const HEADER_W = 212;

const CLIP_THEME: Record<Clip['kind'], { fill: string; border: string; accent: string }> = {
  video: { fill: 'rgba(14, 116, 144, 0.52)', border: 'rgba(34, 211, 238, 0.55)', accent: '#22d3ee' },
  image: { fill: 'rgba(29, 78, 216, 0.52)', border: 'rgba(96, 165, 250, 0.55)', accent: '#60a5fa' },
  audio: { fill: 'rgba(6, 95, 70, 0.56)', border: 'rgba(52, 211, 153, 0.55)', accent: '#34d399' },
  text: { fill: 'rgba(146, 64, 14, 0.56)', border: 'rgba(251, 191, 36, 0.55)', accent: '#fbbf24' },
  effect: { fill: 'rgba(91, 33, 182, 0.56)', border: 'rgba(167, 139, 250, 0.55)', accent: '#a78bfa' },
  adjustment: { fill: 'rgba(109, 40, 217, 0.52)', border: 'rgba(192, 132, 252, 0.55)', accent: '#c084fc' },
  sticker: { fill: 'rgba(190, 24, 93, 0.52)', border: 'rgba(244, 114, 182, 0.55)', accent: '#f472b6' },
  compound: { fill: 'rgba(51, 65, 85, 0.72)', border: 'rgba(192, 132, 252, 0.7)', accent: '#c084fc' },
  motion: { fill: 'rgba(14, 165, 233, 0.56)', border: 'rgba(56, 189, 248, 0.72)', accent: '#38bdf8' },
};

type DragMode =
  | { kind: 'scrub' }
  | {
      kind: 'move';
      clipId: string;
      startClientX: number;
      startClientY: number;
      origStartUs: number;
      origTrackId: string;
      isDuplicate: boolean;
    }
  | { kind: 'trim-left'; clipId: string; startClientX: number; origStartUs: number; origDurUs: number; origSrcStartUs: number }
  | { kind: 'trim-right'; clipId: string; startClientX: number; origDurUs: number }
  | { kind: 'keyframe'; clipId: string; origTimeUs: number; currentTimeUs: number }
  | { kind: 'marquee'; startX: number; startY: number; curX: number; curY: number }
  | { kind: 'audio-fade-in'; clipId: string; clipLeftX: number; clipWidthPx: number }
  | { kind: 'audio-fade-out'; clipId: string; clipLeftX: number; clipWidthPx: number }
  | { kind: 'audio-volume'; clipId: string; cy: number; ch: number };

interface TimelineCanvasProps {
  heightPx?: number;
}

export const TimelineCanvas: React.FC<TimelineCanvasProps> = ({ heightPx = 310 }) => {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const stripCacheRef = useRef<Map<string, HTMLImageElement>>(new Map());
  const dragRef = useRef<DragMode | null>(null);
  const draftClipsRef = useRef<Record<string, Clip> | null>(null);
  const snapGuideXRef = useRef<number | null>(null);

  const project = useEditorStore((s) => s.project);
  const nestedScopeId = useEditorStore((s) => s.nestedScopeId);
  const zoomPxPerSec = useEditorStore((s) => s.zoomPxPerSec);
  const scrollLeftPx = useEditorStore((s) => s.scrollLeftPx);
  const selectedClipId = useEditorStore((s) => s.selectedClipId);
  const selectedClipIds = useEditorStore((s) => s.selectedClipIds);
  const tool = useEditorStore((s) => s.tool);
  const waveformCache = useEditorStore((s) => s.waveformCache);
  const pendingPlan = useEditorStore((s) => s.pendingPlan);

  const setPlayheadUs = useEditorStore((s) => s.setPlayheadUs);
  const setZoomPxPerSec = useEditorStore((s) => s.setZoomPxPerSec);
  const setScrollLeftPx = useEditorStore((s) => s.setScrollLeftPx);
  const setSelectedClipId = useEditorStore((s) => s.setSelectedClipId);
  const toggleClipSelection = useEditorStore((s) => s.toggleClipSelection);
  const setSelectedClipIds = useEditorStore((s) => s.setSelectedClipIds);
  const setTool = useEditorStore((s) => s.setTool);
  const commitProject = useEditorStore((s) => s.commitProject);
  const splitClipAtPlayhead = useEditorStore((s) => s.splitClipAtPlayhead);
  const duplicateSelectedClip = useEditorStore((s) => s.duplicateSelectedClip);
  const prerenderSelectedClip = useEditorStore((s) => s.prerenderSelectedClip);
  const createFreezeFrameAtPlayhead = useEditorStore((s) => s.createFreezeFrameAtPlayhead);
  const createCompoundFromTrack = useEditorStore((s) => s.createCompoundFromTrack);
  const enterNestedScope = useEditorStore((s) => s.enterNestedScope);
  const exitNestedScope = useEditorStore((s) => s.exitNestedScope);
  const ungroupCompoundClip = useEditorStore((s) => s.ungroupCompoundClip);
  const addTrack = useEditorStore((s) => s.addTrack);
  const removeTrack = useEditorStore((s) => s.removeTrack);
  const toggleTrackProp = useEditorStore((s) => s.toggleTrackProp);
  const moveKeyframeTime = useEditorStore((s) => s.moveKeyframeTime);
  const deleteKeyframeAtTime = useEditorStore((s) => s.deleteKeyframeAtTime);
  const setInOutPoint = useEditorStore((s) => s.setInOutPoint);
  const clearInOutPoints = useEditorStore((s) => s.clearInOutPoints);
  const addMarkerAtPlayhead = useEditorStore((s) => s.addMarkerAtPlayhead);
  const addAssetToTimeline = useEditorStore((s) => s.addAssetToTimeline);
  const uploadMediaFile = useEditorStore((s) => s.uploadMediaFile);
  const addBuiltinAudioToTimeline = useEditorStore((s) => s.addBuiltinAudioToTimeline);
  const addStickerClip = useEditorStore((s) => s.addStickerClip);
  const addVfxPreset = useEditorStore((s) => s.addVfxPreset);
  const addTextPresetClip = useEditorStore((s) => s.addTextPresetClip);
  const addTextTemplateClip = useEditorStore((s) => s.addTextTemplateClip);
  const addStockMediaPreset = useEditorStore((s) => s.addStockMediaPreset);
  const setClipTransition = useEditorStore((s) => s.setClipTransition);
  const autoCutSelectedClipToBeats = useEditorStore((s) => s.autoCutSelectedClipToBeats);
  const copiedAttributes = useEditorStore((s) => s.copiedAttributes);
  const copyClipAttributes = useEditorStore((s) => s.copyClipAttributes);
  const pasteClipAttributes = useEditorStore((s) => s.pasteClipAttributes);
  const detachAudioFromClip = useEditorStore((s) => s.detachAudioFromClip);
  const rippleDeleteClip = useEditorStore((s) => s.rippleDeleteClip);

  const [addTrackMenu, setAddTrackMenu] = useState(false);
  const [quickTransMenu, setQuickTransMenu] = useState<{ clipId: string; x: number; y: number } | null>(null);
  const [contextMenu, setContextMenu] = useState<{ clipId: string; kind: Clip['kind']; x: number; y: number } | null>(null);
  const [showKeyframeGraph, setShowKeyframeGraph] = useState(false);
  const [showVoiceoverPopover, setShowVoiceoverPopover] = useState(false);
  const [showPasteAttrPopover, setShowPasteAttrPopover] = useState(false);
  const [attrSourceClipId, setAttrSourceClipId] = useState<string | null>(null);
  const [selectedAttrKeys, setSelectedAttrKeys] = useState<
    Array<'colorGrade' | 'transform' | 'audio' | 'effects' | 'mask' | 'retouch' | 'subjectStroke' | 'chromaKey' | 'speed' | 'animation'>
  >(['colorGrade', 'transform', 'effects', 'retouch', 'subjectStroke']);
  const [v11ToolBusy, setV11ToolBusy] = useState(false);
  const [hoverCursor, setHoverCursor] = useState<string>('default');
  const audioDragHudRef = useRef<{ text: string; x: number; y: number } | null>(null);
  const didMutateDragRef = useRef<boolean>(false);

  const scope = project ? getScopeTracksAndClips(project, nestedScopeId) : null;
  const tracks = scope ? [...scope.tracks].sort((a, b) => b.index - a.index) : [];

  // Preload filmstrip thumbnail images via secure asset route
  useEffect(() => {
    if (!project) return;
    Object.values(project.assets).forEach((a) => {
      if (a.thumbnailStripPath && !stripCacheRef.current.has(a.id)) {
        const img = new Image();
        img.crossOrigin = 'anonymous';
        img.src = assetMediaUrl(a.id, 'strip');
        stripCacheRef.current.set(a.id, img);
      }
    });
  }, [project]);

  const drawTimeline = useCallback(() => {
    const canvas = canvasRef.current;
    const st = useEditorStore.getState();
    const proj = st.project;
    if (!canvas || !proj) return;
    const activeScope = getScopeTracksAndClips(proj, st.nestedScopeId);
    const activeTracks = [...activeScope.tracks].sort((a, b) => b.index - a.index);
    const clipsRecord = draftClipsRef.current ?? activeScope.clips;
    const curUs = playbackClock.getTimeUs();
    const zoom = st.zoomPxPerSec;
    const scrollLeft = st.scrollLeftPx;
    const selSet = new Set(st.selectedClipIds.length > 0 ? st.selectedClipIds : st.selectedClipId ? [st.selectedClipId] : []);

    const usToX = (us: number) => (us / US_PER_SEC) * zoom - scrollLeft;

    const dpr = window.devicePixelRatio || 1;
    const w = canvas.clientWidth;
    const h = canvas.clientHeight;
    if (w === 0 || h === 0) return;
    if (canvas.width !== Math.round(w * dpr) || canvas.height !== Math.round(h * dpr)) {
      canvas.width = Math.round(w * dpr);
      canvas.height = Math.round(h * dpr);
    }
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    const isLight = st.themeMode === 'light' || document.body.classList.contains('light');
    ctx.save();
    ctx.scale(dpr, dpr);
    ctx.clearRect(0, 0, w, h);

    // Ruler background (Light & Dark aware)
    ctx.fillStyle = isLight ? 'rgba(241, 245, 249, 0.96)' : 'rgba(10, 14, 24, 0.85)';
    ctx.fillRect(0, 0, w, RULER_H);
    ctx.strokeStyle = isLight ? 'rgba(15, 23, 42, 0.12)' : 'rgba(255, 255, 255, 0.1)';
    ctx.beginPath();
    ctx.moveTo(0, RULER_H);
    ctx.lineTo(w, RULER_H);
    ctx.stroke();

    // In / Out Range Bar on Ruler
    if (proj.inPointUs != null && proj.outPointUs != null && proj.outPointUs > proj.inPointUs) {
      const ix = usToX(proj.inPointUs);
      const ox = usToX(proj.outPointUs);
      ctx.fillStyle = isLight ? 'rgba(0, 113, 227, 0.22)' : 'rgba(34, 211, 238, 0.25)';
      ctx.fillRect(ix, RULER_H - 6, Math.max(4, ox - ix), 6);
    }

    // Time ticks
    const stepSec = zoom > 160 ? 1 : zoom > 70 ? 2 : 5;
    const startSec = Math.floor(scrollLeft / zoom / stepSec) * stepSec;
    const endSec = Math.ceil((scrollLeft + w) / zoom) + stepSec;
    ctx.font = '10px "SF Mono", ui-monospace, monospace';
    ctx.fillStyle = isLight ? 'rgba(51, 65, 85, 0.88)' : 'rgba(148, 163, 184, 0.85)';

    for (let s = Math.max(0, startSec); s <= endSec; s += stepSec) {
      const x = s * zoom - scrollLeft;
      ctx.strokeStyle = isLight ? 'rgba(15, 23, 42, 0.18)' : 'rgba(255, 255, 255, 0.18)';
      ctx.beginPath();
      ctx.moveTo(x, RULER_H - 9);
      ctx.lineTo(x, RULER_H);
      ctx.stroke();
      const mm = Math.floor(s / 60);
      const ss = s % 60;
      ctx.fillText(`${String(mm).padStart(2, '0')}:${String(ss).padStart(2, '0')}`, x + 4, 15);
    }

    // Track lanes & clips
    activeTracks.forEach((tr, rowIdx) => {
      const y = RULER_H + rowIdx * TRACK_H;
      ctx.fillStyle = isLight
        ? tr.isMain
          ? 'rgba(0, 113, 227, 0.055)'
          : rowIdx % 2 === 0
            ? 'rgba(255, 255, 255, 0.72)'
            : 'rgba(241, 245, 249, 0.75)'
        : tr.isMain
          ? 'rgba(34, 211, 238, 0.045)'
          : rowIdx % 2 === 0
            ? 'rgba(255,255,255,0.015)'
            : 'rgba(0,0,0,0.14)';
      ctx.fillRect(0, y, w, TRACK_H);
      ctx.strokeStyle = isLight ? 'rgba(15, 23, 42, 0.08)' : 'rgba(255, 255, 255, 0.06)';
      ctx.beginPath();
      ctx.moveTo(0, y + TRACK_H);
      ctx.lineTo(w, y + TRACK_H);
      ctx.stroke();

      const trackClips = Object.values(clipsRecord).filter((c) => c.trackId === tr.id);
      for (const clip of trackClips) {
        const x = usToX(clip.timelineStartUs);
        const cw = Math.max(8, (clip.durationUs / US_PER_SEC) * zoom);
        if (x + cw < 0 || x > w) continue;

        const cy = y + 5;
        const ch = TRACK_H - 10;
        const theme = CLIP_THEME[clip.kind];
        const isSel = selSet.has(clip.id);

        ctx.save();
        ctx.beginPath();
        ctx.roundRect(x, cy, cw, ch, 8);
        ctx.clip();

        ctx.fillStyle = theme.fill;
        ctx.fillRect(x, cy, cw, ch);

        // Filmstrip thumbnails matching exact tile cols (default 24)
        const stripImg = clip.assetId ? stripCacheRef.current.get(clip.assetId) : undefined;
        if (stripImg && stripImg.complete && stripImg.naturalWidth > 0 && (clip.kind === 'video' || clip.kind === 'image')) {
          const cols = clip.kind === 'image' ? 1 : proj.assets[clip.assetId!]?.filmstripCols ?? 24;
          ctx.globalAlpha = 0.55;
          const tileCount = Math.max(1, Math.ceil(cw / 64));
          const sw = Math.max(1, Math.floor(stripImg.naturalWidth / cols));
          for (let ti = 0; ti < tileCount; ti++) {
            const tileIdx = Math.min(cols - 1, Math.floor((ti / tileCount) * cols));
            const sx = tileIdx * sw;
            ctx.drawImage(stripImg, sx, 0, sw, stripImg.naturalHeight, x + ti * 64, cy, 64, ch);
          }
          ctx.globalAlpha = 1;
        }

        // Mipmap Audio Waveform
        const peaks = clip.assetId ? st.waveformCache[clip.assetId] : undefined;
        if (peaks && peaks.length > 0 && (clip.kind === 'audio' || clip.kind === 'video')) {
          ctx.strokeStyle = clip.kind === 'audio' ? 'rgba(110, 231, 183, 0.9)' : 'rgba(165, 243, 252, 0.65)';
          ctx.lineWidth = 1;
          ctx.beginPath();
          const midY = clip.kind === 'audio' ? cy + ch * 0.5 : cy + ch * 0.78;
          const amp = clip.kind === 'audio' ? ch * 0.42 : ch * 0.18;
          const totalBuckets = Math.floor(peaks.length / 2);
          const startBucket = Math.floor((clip.sourceStartUs / US_PER_SEC) * 100);
          const endBucket = Math.min(totalBuckets, Math.ceil(((clip.sourceStartUs + clip.sourceDurationUs) / US_PER_SEC) * 100));
          const bucketSpan = Math.max(1, endBucket - startBucket);
          const pxStep = Math.max(2, Math.floor(cw / 160));
          for (let px = 0; px < cw; px += pxStep) {
            const bi = Math.min(totalBuckets - 1, startBucket + Math.floor((px / cw) * bucketSpan));
            const minV = peaks[bi * 2] ?? 0;
            const maxV = peaks[bi * 2 + 1] ?? 0;
            ctx.moveTo(x + px, midY - maxV * amp);
            ctx.lineTo(x + px, midY - minV * amp);
          }
          ctx.stroke();
        }

        // Specular top edge highlight
        const grad = ctx.createLinearGradient(0, cy, 0, cy + 12);
        grad.addColorStop(0, 'rgba(255, 255, 255, 0.25)');
        grad.addColorStop(1, 'rgba(255, 255, 255, 0)');
        ctx.fillStyle = grad;
        ctx.fillRect(x, cy, cw, 12);

        // Clip label badge (shifts right cleanly when a cut-transition badge sits on its left seam)
        const hasLeftCutSeam = trackClips.some(
          (prev) => prev.id !== clip.id && Math.abs(prev.timelineStartUs + prev.durationUs - clip.timelineStartUs) <= 80_000
        );
        const badgeOffset = hasLeftCutSeam ? 13 : 4;
        const badgeText = clip.kind === 'compound' ? `[Compound] ${clip.name}` : clip.name;
        ctx.font = '600 10.5px -apple-system, BlinkMacSystemFont, sans-serif';
        ctx.fillStyle = 'rgba(6, 10, 18, 0.72)';
        ctx.fillRect(x + badgeOffset, cy + 3, Math.min(cw - badgeOffset - 4, ctx.measureText(badgeText).width + 10), 16);
        ctx.fillStyle = '#f8fafc';
        ctx.fillText(badgeText, x + badgeOffset + 5, cy + 14.5, Math.max(10, cw - badgeOffset - 10));

        // Interactive Keyframe Diamonds
        const allKfTimes = new Set<number>();
        Object.values(clip.keyframes).forEach((arr) => arr?.forEach((k) => allKfTimes.add(k.timeUs)));
        allKfTimes.forEach((kt) => {
          const kx = x + (kt / US_PER_SEC) * zoom;
          const ky = cy + ch - 7;
          ctx.fillStyle = '#fbbf24';
          ctx.beginPath();
          ctx.moveTo(kx, ky - 4.5);
          ctx.lineTo(kx + 4.5, ky);
          ctx.lineTo(kx, ky + 4.5);
          ctx.lineTo(kx - 4.5, ky);
          ctx.closePath();
          ctx.fill();
        });

        ctx.restore();

        // Selection ring & prerender indicator
        ctx.strokeStyle = isSel ? '#ffffff' : theme.border;
        ctx.lineWidth = isSel ? 2 : 1;
        ctx.beginPath();
        ctx.roundRect(x, cy, cw, ch, 8);
        ctx.stroke();

        if (clip.prerenderHash) {
          ctx.fillStyle = '#34d399';
          ctx.fillRect(x + 6, cy + ch - 3, Math.max(0, cw - 12), 2.5);
        }

        // Studio Audio Volume Rubber-band + Interactive Fade In/Out Top-Corner Handles
        if (clip.kind === 'audio' && cw > 24) {
          const lineY = computeAudioVolumeLineY(cy, ch, clip.audio.volume);
          const fadeInPx = Math.min(cw * 0.45, (clip.audio.fadeInUs / US_PER_SEC) * zoom);
          const fadeOutPx = Math.min(cw * 0.45, (clip.audio.fadeOutUs / US_PER_SEC) * zoom);
          ctx.strokeStyle = 'rgba(110, 231, 183, 0.92)';
          ctx.lineWidth = 1.8;
          ctx.beginPath();
          ctx.moveTo(x + 2, fadeInPx > 2 ? cy + ch - 4 : lineY);
          if (fadeInPx > 2) ctx.lineTo(x + fadeInPx, lineY);
          ctx.lineTo(x + cw - Math.max(2, fadeOutPx), lineY);
          if (fadeOutPx > 2) ctx.lineTo(x + cw - 2, cy + ch - 4);
          ctx.stroke();

          // Draggable Fade-In & Fade-Out Top Corner Handles
          const fInX = x + Math.max(6, fadeInPx);
          const fOutX = x + cw - Math.max(6, fadeOutPx);
          ctx.fillStyle = '#f8fafc';
          ctx.strokeStyle = '#059669';
          ctx.lineWidth = 1.2;
          ctx.beginPath();
          ctx.arc(fInX, cy + 5, 3.8, 0, Math.PI * 2);
          ctx.fill();
          ctx.stroke();

          ctx.beginPath();
          ctx.arc(fOutX, cy + 5, 3.8, 0, Math.PI * 2);
          ctx.fill();
          ctx.stroke();
        }
      }

      // Draw [⊞] clickable cut-transition badges between adjacent video/image clips
      if (tr.type === 'video' || tr.type === 'overlay') {
        const sortedClips = [...trackClips].sort((a, b) => a.timelineStartUs - b.timelineStartUs);
        for (let ci = 1; ci < sortedClips.length; ci++) {
          const prevC = sortedClips[ci - 1]!;
          const currC = sortedClips[ci]!;
          if (Math.abs(prevC.timelineStartUs + prevC.durationUs - currC.timelineStartUs) <= 80_000) {
            const bx = usToX(currC.timelineStartUs);
            if (bx < -12 || bx > w + 12) continue;
            const by = y + TRACK_H * 0.5;
            const hasTrans = Boolean(currC.transitionIn && currC.transitionIn.type !== 'none');
            ctx.fillStyle = hasTrans ? '#06b6d4' : 'rgba(15, 23, 42, 0.92)';
            ctx.strokeStyle = hasTrans ? '#ffffff' : 'rgba(255,255,255,0.45)';
            ctx.lineWidth = 1.2;
            ctx.beginPath();
            ctx.roundRect(bx - 9, by - 9, 18, 18, 5);
            ctx.fill();
            ctx.stroke();
            ctx.fillStyle = hasTrans ? '#04121C' : '#e2e8f0';
            ctx.font = '700 10px -apple-system, sans-serif';
            ctx.textAlign = 'center';
            ctx.textBaseline = 'middle';
            ctx.fillText(hasTrans ? '⇄' : '+', bx, by + 0.5);
          }
        }
      }
    });

    // Markers
    for (const mk of proj.markers) {
      const mx = usToX(mk.timeUs);
      if (mx < -10 || mx > w + 10) continue;
      ctx.fillStyle = mk.color;
      ctx.beginPath();
      ctx.moveTo(mx, RULER_H - 1);
      ctx.lineTo(mx - 4, RULER_H - 8);
      ctx.lineTo(mx + 4, RULER_H - 8);
      ctx.closePath();
      ctx.fill();
    }

    // T-ChatCut Ghost Diff Overlay
    if (st.pendingPlan) {
      for (const op of st.pendingPlan.ops) {
        if (op.timeUs === undefined) continue;
        const ox = usToX(op.timeUs);
        const ow = op.durationUs ? Math.max(6, (op.durationUs / US_PER_SEC) * zoom) : 3;
        ctx.fillStyle = op.op === 'delete' ? 'rgba(251, 113, 133, 0.36)' : 'rgba(34, 211, 238, 0.35)';
        ctx.fillRect(ox, RULER_H, ow, h - RULER_H);
        ctx.strokeStyle = op.op === 'delete' ? '#fb7185' : '#22d3ee';
        ctx.strokeRect(ox, RULER_H, ow, h - RULER_H);
      }
    }

    // Marquee selection box
    const drag = dragRef.current;
    if (drag?.kind === 'marquee') {
      const mx = Math.min(drag.startX, drag.curX);
      const my = Math.min(drag.startY, drag.curY);
      const mw = Math.abs(drag.curX - drag.startX);
      const mh = Math.abs(drag.curY - drag.startY);
      ctx.fillStyle = 'rgba(34, 211, 238, 0.14)';
      ctx.fillRect(mx, my, mw, mh);
      ctx.strokeStyle = '#22d3ee';
      ctx.lineWidth = 1;
      ctx.strokeRect(mx, my, mw, mh);
    }

    // Magnetic Snap Guide
    if (snapGuideXRef.current !== null) {
      ctx.strokeStyle = '#fbbf24';
      ctx.lineWidth = 1;
      ctx.setLineDash([4, 3]);
      ctx.beginPath();
      ctx.moveTo(snapGuideXRef.current, 0);
      ctx.lineTo(snapGuideXRef.current, h);
      ctx.stroke();
      ctx.setLineDash([]);
    }

    // Live Audio Fade / Volume Rubber-band HUD Badge while dragging
    if (audioDragHudRef.current) {
      const hud = audioDragHudRef.current;
      ctx.font = '700 10.5px "SF Mono", ui-monospace, monospace';
      const tw = ctx.measureText(hud.text).width + 14;
      const hx = Math.min(w - tw - 6, Math.max(6, hud.x - tw * 0.5));
      const hy = Math.max(RULER_H + 4, hud.y - 26);
      ctx.fillStyle = 'rgba(15, 23, 42, 0.92)';
      ctx.strokeStyle = '#34d399';
      ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.roundRect(hx, hy, tw, 20, 6);
      ctx.fill();
      ctx.stroke();
      ctx.fillStyle = '#6ee7b7';
      ctx.textAlign = 'left';
      ctx.textBaseline = 'middle';
      ctx.fillText(hud.text, hx + 7, hy + 10.5);
    }

    // Playhead Laser Line
    const phX = usToX(curUs);
    if (phX >= -2 && phX <= w + 2) {
      ctx.strokeStyle = '#ffffff';
      ctx.lineWidth = 1.75;
      ctx.beginPath();
      ctx.moveTo(phX, 0);
      ctx.lineTo(phX, h);
      ctx.stroke();

      ctx.fillStyle = '#22d3ee';
      ctx.beginPath();
      ctx.moveTo(phX - 6, 0);
      ctx.lineTo(phX + 6, 0);
      ctx.lineTo(phX + 6, 10);
      ctx.lineTo(phX, 17);
      ctx.lineTo(phX - 6, 10);
      ctx.closePath();
      ctx.fill();
    }

    ctx.restore();
  }, []);

  // Redraw when React store metadata changes AND imperatively on every 120Hz PlaybackClock tick!
  useEffect(() => {
    let raf = 0;
    const scheduleDraw = () => {
      cancelAnimationFrame(raf);
      raf = requestAnimationFrame(drawTimeline);
    };
    scheduleDraw();
    const unsub = playbackClock.subscribe(scheduleDraw);
    return () => {
      cancelAnimationFrame(raf);
      unsub();
    };
  }, [drawTimeline, project, nestedScopeId, zoomPxPerSec, scrollLeftPx, selectedClipId, selectedClipIds, waveformCache, pendingPlan]);

  const usToX = (us: number) => (us / US_PER_SEC) * zoomPxPerSec - scrollLeftPx;
  const xToUs = (x: number) => Math.max(0, Math.round(((x + scrollLeftPx) / zoomPxPerSec) * US_PER_SEC));

  const hitTestClip = (
    x: number,
    y: number
  ): {
    clip: Clip;
    edge: 'left' | 'right' | 'body' | 'audio-fade-in' | 'audio-fade-out' | 'audio-volume';
    keyframeTimeUs?: number;
    clipLeftX?: number;
    clipWidthPx?: number;
    cy?: number;
    ch?: number;
  } | null => {
    if (!scope || y < RULER_H) return null;
    const rowIdx = Math.floor((y - RULER_H) / TRACK_H);
    const track = tracks[rowIdx];
    if (!track) return null;
    const cy = RULER_H + rowIdx * TRACK_H + 5;
    const ch = TRACK_H - 10;

    const candidates = Object.values(scope.clips).filter((c) => c.trackId === track.id);
    for (const c of candidates) {
      const cx = usToX(c.timelineStartUs);
      const cw = Math.max(8, (c.durationUs / US_PER_SEC) * zoomPxPerSec);
      if (x >= cx - 4 && x <= cx + cw + 4) {
        // Audio Fade In / Fade Out Top-Corner Handles & Volume Rubber-Band Line hit tests
        if (c.kind === 'audio' && cw > 24) {
          const fadeInPx = Math.min(cw * 0.45, (c.audio.fadeInUs / US_PER_SEC) * zoomPxPerSec);
          const fadeOutPx = Math.min(cw * 0.45, (c.audio.fadeOutUs / US_PER_SEC) * zoomPxPerSec);
          const fInX = cx + Math.max(6, fadeInPx);
          const fOutX = cx + cw - Math.max(6, fadeOutPx);
          if (Math.hypot(x - fInX, y - (cy + 5)) <= 7.5) {
            return { clip: c, edge: 'audio-fade-in', clipLeftX: cx, clipWidthPx: cw, cy, ch };
          }
          if (Math.hypot(x - fOutX, y - (cy + 5)) <= 7.5) {
            return { clip: c, edge: 'audio-fade-out', clipLeftX: cx, clipWidthPx: cw, cy, ch };
          }
          const volLineY = computeAudioVolumeLineY(cy, ch, c.audio.volume);
          if (x > cx + 8 && x < cx + cw - 8 && Math.abs(y - volLineY) <= 5.5) {
            return { clip: c, edge: 'audio-volume', clipLeftX: cx, clipWidthPx: cw, cy, ch };
          }
        }
        // Keyframe diamond hit test
        const ky = cy + ch - 7;
        if (Math.abs(y - ky) <= 7) {
          for (const arr of Object.values(c.keyframes)) {
            if (!arr) continue;
            for (const kf of arr) {
              const kx = cx + (kf.timeUs / US_PER_SEC) * zoomPxPerSec;
              if (Math.abs(x - kx) <= 6) {
                return { clip: c, edge: 'body', keyframeTimeUs: kf.timeUs };
              }
            }
          }
        }
        if (x <= cx + 7) return { clip: c, edge: 'left' };
        if (x >= cx + cw - 7) return { clip: c, edge: 'right' };
        return { clip: c, edge: 'body' };
      }
    }
    return null;
  };

  const handlePointerDown = (e: React.PointerEvent<HTMLCanvasElement>) => {
    if (!project || !scope) return;
    const rect = e.currentTarget.getBoundingClientRect();
    const x = e.clientX - rect.left;
    const y = e.clientY - rect.top;
    e.currentTarget.setPointerCapture(e.pointerId);

    if (y <= RULER_H) {
      dragRef.current = { kind: 'scrub' };
      setPlayheadUs(xToUs(x));
      return;
    }

    // Check [⊞] cut transition badge hit before clip hit test
    if (y >= RULER_H) {
      const rowIdx = Math.floor((y - RULER_H) / TRACK_H);
      const tr = tracks[rowIdx];
      if (tr && (tr.type === 'video' || tr.type === 'overlay')) {
        const by = RULER_H + rowIdx * TRACK_H + TRACK_H * 0.5;
        if (Math.abs(y - by) <= 11) {
          const sortedClips = Object.values(scope.clips)
            .filter((c) => c.trackId === tr.id)
            .sort((a, b) => a.timelineStartUs - b.timelineStartUs);
          for (let ci = 1; ci < sortedClips.length; ci++) {
            const prevC = sortedClips[ci - 1]!;
            const currC = sortedClips[ci]!;
            if (Math.abs(prevC.timelineStartUs + prevC.durationUs - currC.timelineStartUs) <= 80_000) {
              const bx = usToX(currC.timelineStartUs);
              if (Math.abs(x - bx) <= 11) {
                setSelectedClipId(currC.id);
                setQuickTransMenu({ clipId: currC.id, x: e.clientX, y: e.clientY });
                return;
              }
            }
          }
        }
      }
    }

    const hit = hitTestClip(x, y);
    if (!hit) {
      if (!e.shiftKey) setSelectedClipId(null);
      dragRef.current = { kind: 'marquee', startX: x, startY: y, curX: x, curY: y };
      return;
    }

    const track = tracks.find((t) => t.id === hit.clip.trackId);
    if (track?.locked || hit.clip.locked) {
      setSelectedClipId(hit.clip.id);
      return;
    }

    if (e.shiftKey) {
      toggleClipSelection(hit.clip.id);
    } else {
      setSelectedClipId(hit.clip.id);
    }

    if (tool === 'blade') {
      void splitClipAtPlayhead(hit.clip.id, xToUs(x));
      return;
    }

    if (hit.keyframeTimeUs !== undefined) {
      dragRef.current = {
        kind: 'keyframe',
        clipId: hit.clip.id,
        origTimeUs: hit.keyframeTimeUs,
        currentTimeUs: hit.keyframeTimeUs,
      };
      return;
    }

    // Clone working clip map cleanly so we never mutate React state in-place before commit
    draftClipsRef.current = JSON.parse(JSON.stringify(scope.clips)) as Record<string, Clip>;
    didMutateDragRef.current = false;

    if (hit.edge === 'audio-fade-in') {
      dragRef.current = {
        kind: 'audio-fade-in',
        clipId: hit.clip.id,
        clipLeftX: hit.clipLeftX ?? x,
        clipWidthPx: hit.clipWidthPx ?? 40,
      };
    } else if (hit.edge === 'audio-fade-out') {
      dragRef.current = {
        kind: 'audio-fade-out',
        clipId: hit.clip.id,
        clipLeftX: hit.clipLeftX ?? x,
        clipWidthPx: hit.clipWidthPx ?? 40,
      };
    } else if (hit.edge === 'audio-volume') {
      dragRef.current = {
        kind: 'audio-volume',
        clipId: hit.clip.id,
        cy: hit.cy ?? y,
        ch: hit.ch ?? TRACK_H - 10,
      };
    } else if (hit.edge === 'left') {
      dragRef.current = {
        kind: 'trim-left',
        clipId: hit.clip.id,
        startClientX: e.clientX,
        origStartUs: hit.clip.timelineStartUs,
        origDurUs: hit.clip.durationUs,
        origSrcStartUs: hit.clip.sourceStartUs,
      };
    } else if (hit.edge === 'right') {
      dragRef.current = {
        kind: 'trim-right',
        clipId: hit.clip.id,
        startClientX: e.clientX,
        origDurUs: hit.clip.durationUs,
      };
    } else {
      let targetClipId = hit.clip.id;
      if (e.altKey) {
        const dupId = `${hit.clip.id}_alt_${Math.random().toString(36).slice(2, 5)}`;
        draftClipsRef.current[dupId] = { ...JSON.parse(JSON.stringify(hit.clip)), id: dupId };
        targetClipId = dupId;
      }
      dragRef.current = {
        kind: 'move',
        clipId: targetClipId,
        startClientX: e.clientX,
        startClientY: e.clientY,
        origStartUs: hit.clip.timelineStartUs,
        origTrackId: hit.clip.trackId,
        isDuplicate: e.altKey,
      };
    }
  };

  const handlePointerMove = (e: React.PointerEvent<HTMLCanvasElement>) => {
    const drag = dragRef.current;
    const rect = e.currentTarget.getBoundingClientRect();
    const x = e.clientX - rect.left;
    const y = e.clientY - rect.top;

    if (!drag) {
      if (tool === 'blade') {
        if (hoverCursor !== 'crosshair') setHoverCursor('crosshair');
        return;
      }
      if (y <= RULER_H) {
        if (hoverCursor !== 'ew-resize') setHoverCursor('ew-resize');
        return;
      }
      const hit = hitTestClip(x, y);
      let nextCursor = 'default';
      if (hit) {
        if (hit.edge === 'audio-fade-in' || hit.edge === 'audio-fade-out') nextCursor = 'ew-resize';
        else if (hit.edge === 'audio-volume') nextCursor = 'ns-resize';
        else if (hit.edge === 'left' || hit.edge === 'right') nextCursor = 'col-resize';
        else if (hit.keyframeTimeUs !== undefined) nextCursor = 'pointer';
        else nextCursor = 'grab';
      }
      if (hoverCursor !== nextCursor) setHoverCursor(nextCursor);
      return;
    }
    if (!project || !scope) return;

    if (drag.kind === 'scrub') {
      setPlayheadUs(xToUs(x));
      return;
    }

    if (drag.kind === 'marquee') {
      drag.curX = x;
      drag.curY = y;
      drawTimeline();
      return;
    }

    if (drag.kind === 'keyframe') {
      const clip = scope.clips[drag.clipId];
      if (!clip) return;
      const newLocal = Math.max(0, Math.min(clip.durationUs, xToUs(x) - clip.timelineStartUs));
      drag.currentTimeUs = newLocal;
      drawTimeline();
      return;
    }

    const draftClips = draftClipsRef.current;
    if (!draftClips) return;
    const clip = draftClips[drag.clipId];
    if (!clip) return;

    if (drag.kind === 'audio-fade-in') {
      const nextUs = computeAudioFadeDragUs(x, drag.clipLeftX, drag.clipWidthPx, clip.durationUs, zoomPxPerSec, 'in');
      if (clip.audio.fadeInUs !== nextUs) {
        clip.audio.fadeInUs = nextUs;
        didMutateDragRef.current = true;
      }
      audioDragHudRef.current = { text: `Fade In ${(nextUs / US_PER_SEC).toFixed(2)}s`, x, y };
      drawTimeline();
      return;
    }
    if (drag.kind === 'audio-fade-out') {
      const nextUs = computeAudioFadeDragUs(x, drag.clipLeftX, drag.clipWidthPx, clip.durationUs, zoomPxPerSec, 'out');
      if (clip.audio.fadeOutUs !== nextUs) {
        clip.audio.fadeOutUs = nextUs;
        didMutateDragRef.current = true;
      }
      audioDragHudRef.current = { text: `Fade Out ${(nextUs / US_PER_SEC).toFixed(2)}s`, x, y };
      drawTimeline();
      return;
    }
    if (drag.kind === 'audio-volume') {
      const nextVol = computeAudioVolumeFromY(y, drag.cy, drag.ch);
      if (clip.audio.volume !== nextVol) {
        clip.audio.volume = nextVol;
        didMutateDragRef.current = true;
      }
      audioDragHudRef.current = { text: `Vol ${Math.round(nextVol * 100)}% (${volumeToDbLabel(nextVol)})`, x, y };
      drawTimeline();
      return;
    }

    const deltaUs = Math.round(((e.clientX - drag.startClientX) / zoomPxPerSec) * US_PER_SEC);

    if (drag.kind === 'move') {
      let candidate = Math.max(0, drag.origStartUs + deltaUs);
      // Cross-track vertical dragging
      const hoverRow = Math.min(tracks.length - 1, Math.max(0, Math.floor((y - RULER_H) / TRACK_H)));
      const hoverTrack = tracks[hoverRow];
      if (hoverTrack && !hoverTrack.locked) {
        const compatible =
          (clip.kind === 'audio' && hoverTrack.type === 'audio') ||
          (clip.kind === 'text' && hoverTrack.type === 'text') ||
          ((clip.kind === 'effect' || clip.kind === 'adjustment') && (hoverTrack.type === 'effect' || hoverTrack.type === 'adjustment')) ||
          ((clip.kind === 'video' || clip.kind === 'image' || clip.kind === 'compound') &&
            (hoverTrack.type === 'video' || hoverTrack.type === 'overlay'));
        if (compatible) {
          clip.trackId = hoverTrack.id;
        }
      }

      const snapTargets = [playbackClock.getTimeUs(), 0, ...project.markers.map((m) => m.timeUs)];
      Object.values(draftClips).forEach((other) => {
        if (other.id !== clip.id) {
          snapTargets.push(other.timelineStartUs, other.timelineStartUs + other.durationUs);
        }
      });
      const snapTolUs = Math.round((8 / zoomPxPerSec) * US_PER_SEC);
      let snappedX: number | null = null;
      for (const st of snapTargets) {
        if (Math.abs(candidate - st) < snapTolUs) {
          candidate = st;
          snappedX = usToX(st);
          break;
        }
      }
      snapGuideXRef.current = snappedX;
      if (clip.timelineStartUs !== candidate || clip.trackId !== drag.origTrackId || drag.isDuplicate) {
        didMutateDragRef.current = true;
      }
      clip.timelineStartUs = candidate;
      drawTimeline();
    } else if (drag.kind === 'trim-left') {
      const clampedDelta = Math.min(drag.origDurUs - 200_000, Math.max(-drag.origStartUs, deltaUs));
      if (clampedDelta !== 0) didMutateDragRef.current = true;
      clip.timelineStartUs = drag.origStartUs + clampedDelta;
      clip.durationUs = drag.origDurUs - clampedDelta;
      clip.sourceStartUs = Math.max(0, drag.origSrcStartUs + clampedDelta);
      drawTimeline();
    } else if (drag.kind === 'trim-right') {
      const nextDur = Math.max(200_000, drag.origDurUs + deltaUs);
      if (nextDur !== drag.origDurUs) didMutateDragRef.current = true;
      clip.durationUs = nextDur;
      clip.sourceDurationUs = Math.round(clip.durationUs * (clip.speed.rate || 1));
      drawTimeline();
    }
  };

  const handlePointerUp = (e: React.PointerEvent<HTMLCanvasElement>) => {
    const drag = dragRef.current;
    if (!drag || !project || !scope) return;
    if (e.currentTarget.hasPointerCapture(e.pointerId)) {
      e.currentTarget.releasePointerCapture(e.pointerId);
    }
    dragRef.current = null;
    snapGuideXRef.current = null;
    audioDragHudRef.current = null;

    if (drag.kind === 'scrub') return;

    if (drag.kind === 'marquee') {
      const dx = Math.abs(drag.curX - drag.startX);
      const dy = Math.abs(drag.curY - drag.startY);
      if (dx < 6 && dy < 6) {
        setPlayheadUs(xToUs(drag.startX));
      } else {
        const minX = Math.min(drag.startX, drag.curX);
        const maxX = Math.max(drag.startX, drag.curX);
        const minY = Math.min(drag.startY, drag.curY);
        const maxY = Math.max(drag.startY, drag.curY);
        const hitIds: string[] = [];
        tracks.forEach((tr, rowIdx) => {
          const ty = RULER_H + rowIdx * TRACK_H;
          if (ty + TRACK_H < minY || ty > maxY) return;
          Object.values(scope.clips)
            .filter((c) => c.trackId === tr.id)
            .forEach((c) => {
              const cx = usToX(c.timelineStartUs);
              const cw = (c.durationUs / US_PER_SEC) * zoomPxPerSec;
              if (cx + cw >= minX && cx <= maxX) hitIds.push(c.id);
            });
        });
        setSelectedClipIds(hitIds);
      }
      drawTimeline();
      return;
    }

    if (drag.kind === 'keyframe') {
      if (Math.abs(drag.currentTimeUs - drag.origTimeUs) > 10_000) {
        void moveKeyframeTime(drag.clipId, drag.origTimeUs, drag.currentTimeUs);
      }
      return;
    }

    const finishedClips = draftClipsRef.current;
    draftClipsRef.current = null;
    const didMutate = didMutateDragRef.current;
    didMutateDragRef.current = false;
    if (finishedClips && didMutate) {
      const next = JSON.parse(JSON.stringify(project)) as typeof project;
      if (nestedScopeId && next.nestedTimelines?.[nestedScopeId]) {
        next.nestedTimelines[nestedScopeId].clips = finishedClips;
      } else {
        next.clips = finishedClips;
      }
      void commitProject(drag.kind === 'move' && drag.isDuplicate ? 'Nhân bản (Option+Drag)' : `Timeline (${drag.kind})`, next);
    } else {
      drawTimeline();
    }
  };

  const handleDoubleClick = (e: React.MouseEvent<HTMLCanvasElement>) => {
    const rect = e.currentTarget.getBoundingClientRect();
    const x = e.clientX - rect.left;
    const y = e.clientY - rect.top;
    const hit = hitTestClip(x, y);
    if (!hit) return;
    if (hit.keyframeTimeUs !== undefined) {
      void deleteKeyframeAtTime(hit.clip.id, hit.keyframeTimeUs);
      return;
    }
    if (hit.clip.kind === 'compound' && hit.clip.compoundTimelineId) {
      enterNestedScope(hit.clip.compoundTimelineId);
    }
  };

  const handleCanvasDrop = (e: React.DragEvent<HTMLCanvasElement>) => {
    e.preventDefault();
    if (!project) return;
    const rect = e.currentTarget.getBoundingClientRect();
    const x = e.clientX - rect.left;
    const y = e.clientY - rect.top;
    const dropUs = xToUs(x);
    const rowIdx = Math.min(tracks.length - 1, Math.max(0, Math.floor((y - RULER_H) / TRACK_H)));
    const targetTrack = tracks[rowIdx];

    const assetJson = e.dataTransfer.getData('application/x-tcapcut-asset');
    if (assetJson) {
      try {
        const asset = JSON.parse(assetJson) as NonNullable<typeof project.assets[string]>;
        void addAssetToTimeline(asset, targetTrack?.id, dropUs);
      } catch {
        // ignore
      }
      return;
    }

    const presetJson = e.dataTransfer.getData('application/x-tcapcut-preset');
    if (presetJson) {
      try {
        const parsed = JSON.parse(presetJson) as { kind: string; preset: unknown };
        setPlayheadUs(dropUs);
        if (parsed.kind === 'audio') void addBuiltinAudioToTimeline(parsed.preset as AudioPreset, dropUs);
        else if (parsed.kind === 'sticker') void addStickerClip(parsed.preset as StickerPreset, dropUs);
        else if (parsed.kind === 'vfx') void addVfxPreset(parsed.preset as VfxPreset);
        else if (parsed.kind === 'text') void addTextPresetClip(parsed.preset as TextPreset);
        else if (parsed.kind === 'textTemplate') void addTextTemplateClip(parsed.preset as ComposedTextTemplate);
        else if (parsed.kind === 'stock') void addStockMediaPreset((parsed.preset as StockMediaPreset).id);
      } catch {
        // ignore
      }
      return;
    }

    const file = e.dataTransfer.files?.[0];
    if (file) {
      void (async () => {
        await uploadMediaFile(file);
        const latest = useEditorStore.getState().project;
        if (!latest) return;
        const newestAsset = Object.values(latest.assets).sort((a, b) => b.createdAt - a.createdAt)[0];
        if (newestAsset) {
          await addAssetToTimeline(newestAsset, targetTrack?.id, dropUs);
        }
      })();
    }
  };

  const selectedClip = scope && selectedClipId ? scope.clips[selectedClipId] : null;
  const maxDrawerTimelineH = typeof window !== 'undefined' ? Math.max(360, Math.round(window.innerHeight * 0.54)) : 470;
  const effectiveHeightPx = showKeyframeGraph ? Math.min(maxDrawerTimelineH, Math.max(heightPx, heightPx + 148)) : heightPx;

  return (
    <div className="nle-content-surface" style={{ height: effectiveHeightPx, display: 'flex', flexDirection: 'column', overflow: 'hidden', flexShrink: 0, transition: 'height 140ms ease' }}>
      {/* Timeline Toolbar + Nested Breadcrumb */}
      <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', padding: '7px 12px', borderBottom: '1px solid rgba(255,255,255,0.08)' }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: 6, flexWrap: 'wrap' }}>
          {nestedScopeId && (
            <button className="glass-btn glass-btn-active" onClick={() => exitNestedScope()} title="Quay lại Main Timeline">
              <ArrowLeft size={13} /> Main Timeline &gt; {scope?.name}
            </button>
          )}
          <button
            className={`glass-btn ${tool === 'select' ? 'glass-btn-active' : ''}`}
            onClick={() => setTool('select')}
            title="Chọn & Marquee (V)"
          >
            <MousePointer2 size={13} /> Select
          </button>
          <button
            className={`glass-btn ${tool === 'blade' ? 'glass-btn-active' : ''}`}
            onClick={() => setTool('blade')}
            title="Dao cắt Blade (B)"
          >
            <Scissors size={13} /> Blade
          </button>
          <button className="glass-btn" onClick={() => void splitClipAtPlayhead()} title="Cắt đôi clip (Cmd+B)">
            Split
          </button>
          <button
            className="glass-btn"
            onClick={() => void autoCutSelectedClipToBeats()}
            disabled={!selectedClipId}
            title="Tự động cắt clip đang chọn khớp theo toàn bộ Beat Markers"
          >
            <Zap size={12} style={{ color: 'var(--amber)' }} /> Beat-Cut
          </button>
          <button
            className={`glass-btn ${showKeyframeGraph ? 'glass-btn-active' : ''}`}
            onClick={() => setShowKeyframeGraph((v) => !v)}
            title="Đồ thị Đường cong Keyframe Bezier"
          >
            <Diamond size={12} style={{ color: 'var(--amber)' }} /> Curves
          </button>
          <div style={{ position: 'relative' }}>
            <button
              className={`glass-btn ${showVoiceoverPopover ? 'glass-btn-active' : ''}`}
              onClick={() => setShowVoiceoverPopover((v) => !v)}
              title="Thu âm Voiceover trực tiếp từ Micro Mac (3-2-1 + VU Meter)"
            >
              <Mic size={12} style={{ color: 'var(--rose)' }} /> Thu âm
            </button>
            {showVoiceoverPopover && (
              <div
                className="liquid-glass-modal"
                style={{
                  position: 'fixed',
                  bottom: Math.min(typeof window !== 'undefined' ? window.innerHeight - 280 : effectiveHeightPx + 18, effectiveHeightPx + 18),
                  left: 140,
                  width: 300,
                  padding: 8,
                  zIndex: 88,
                }}
              >
                <VoiceoverRecorder compact onClose={() => setShowVoiceoverPopover(false)} />
              </div>
            )}
          </div>
          <button className="glass-btn" onClick={() => void duplicateSelectedClip()} disabled={!selectedClipId} title="Nhân bản (hoặc Option+Drag)">
            <Copy size={13} />
          </button>
          <button className="glass-btn" onClick={() => void prerenderSelectedClip()} disabled={!selectedClipId} title="Pre-render segment cache">
            <Sparkles size={13} color="#34d399" /> Pre-Render
          </button>
          <button className="glass-btn" onClick={() => void createFreezeFrameAtPlayhead()} title="Freeze Frame tại Playhead">
            <Snowflake size={13} color="#67e8f9" /> Freeze
          </button>
          <button className="glass-btn" onClick={() => void createCompoundFromTrack()} title="Gộp Compound Clip">
            <Layers size={13} color="#c084fc" /> Compound
          </button>
          {selectedClip?.kind === 'compound' && (
            <button className="glass-btn" onClick={() => void ungroupCompoundClip(selectedClip.id)} title="Tách Compound Clip">
              <Unlink size={13} color="#fbbf24" /> Ungroup
            </button>
          )}
          <button
            className="glass-btn"
            disabled={!project || v11ToolBusy}
            onClick={() => {
              if (!project) return;
              setV11ToolBusy(true);
              const targets = selectedClipIds.length > 0 ? selectedClipIds : selectedClipId ? [selectedClipId] : undefined;
              void engineApi
                .applyRandomZoomOp({
                  projectId: project.id,
                  clipIds: targets,
                  minZoom: 1.06,
                  maxZoom: 1.24,
                  seed: Date.now() % 100_000,
                })
                .then((res) => {
                  useEditorStore.setState({
                    project: res.project,
                    history: res.history,
                    statusMessage: `Đã áp dụng Random Zoom nhịp điệu lên ${res.updatedCount} clip!`,
                  });
                })
                .catch((err) => {
                  useEditorStore.setState({
                    errorMessage: `Random Zoom lỗi: ${err instanceof Error ? err.message : String(err)}`,
                  });
                })
                .finally(() => setV11ToolBusy(false));
            }}
            title="Random Zoom tự động (Ken Burns / Punch-in nhịp điệu)"
          >
            <Shuffle size={12} color="#38bdf8" /> Zoom
          </button>
          <div style={{ position: 'relative' }}>
            <button
              className={`glass-btn ${showPasteAttrPopover ? 'glass-btn-active' : ''}`}
              onClick={() => {
                if (!showPasteAttrPopover && selectedClipId && !attrSourceClipId) {
                  setAttrSourceClipId(selectedClipId);
                }
                setShowPasteAttrPopover((v) => !v);
              }}
              title="Sao chép & Dán thuộc tính có chọn lọc (Selective Paste Attributes)"
            >
              <ClipboardPaste size={12} color="#a78bfa" /> Attr
            </button>
            {showPasteAttrPopover && project && (
              <div
                className="liquid-glass-modal"
                style={{
                  position: 'fixed',
                  bottom: Math.min(typeof window !== 'undefined' ? window.innerHeight - 320 : effectiveHeightPx + 18, effectiveHeightPx + 18),
                  left: 360,
                  width: 310,
                  padding: 12,
                  zIndex: 88,
                  display: 'flex',
                  flexDirection: 'column',
                  gap: 8,
                }}
              >
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                  <span style={{ fontSize: 12, fontWeight: 700 }}>Dán Thuộc Tính Chọn Lọc (v11)</span>
                  <button className="glass-btn" style={{ fontSize: 10.5, padding: '2px 7px' }} onClick={() => setShowPasteAttrPopover(false)}>
                    Đóng
                  </button>
                </div>
                <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 6, fontSize: 11 }}>
                  <span style={{ color: 'var(--muted)' }}>
                    Nguồn: <strong style={{ color: 'var(--text)' }}>{attrSourceClipId ? (project.clips[attrSourceClipId]?.name ?? attrSourceClipId.slice(0, 8)) : 'Chưa chọn'}</strong>
                  </span>
                  <button
                    className="glass-btn"
                    style={{ fontSize: 10.5, padding: '3px 7px' }}
                    disabled={!selectedClipId}
                    onClick={() => selectedClipId && setAttrSourceClipId(selectedClipId)}
                  >
                    <ClipboardCopy size={11} /> Lấy Clip Đang Chọn
                  </button>
                </div>
                <div style={{ display: 'flex', flexWrap: 'wrap', gap: 4 }}>
                  {(
                    [
                      ['colorGrade', 'Màu & Wheels'],
                      ['transform', 'Transform'],
                      ['audio', 'Âm thanh'],
                      ['effects', 'Hiệu ứng FX'],
                      ['mask', 'Mask / Bezier'],
                      ['retouch', 'Retouch 3D'],
                      ['subjectStroke', 'Viền Chủ Thể'],
                      ['chromaKey', 'Phông Xanh'],
                      ['speed', 'Tốc độ'],
                      ['animation', 'Animation'],
                    ] as const
                  ).map(([key, label]) => {
                    const active = selectedAttrKeys.includes(key);
                    return (
                      <button
                        key={key}
                        className={`glass-btn ${active ? 'glass-btn-active' : ''}`}
                        style={{ fontSize: 10.5, padding: '3px 7px' }}
                        onClick={() =>
                          setSelectedAttrKeys((prev) =>
                            prev.includes(key) ? prev.filter((k) => k !== key) : [...prev, key]
                          )
                        }
                      >
                        {label}
                      </button>
                    );
                  })}
                </div>
                <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 6 }}>
                  <button
                    className="glass-btn glass-btn-primary"
                    style={{ fontSize: 11, justifyContent: 'center' }}
                    disabled={!attrSourceClipId || selectedAttrKeys.length === 0 || v11ToolBusy}
                    onClick={() => {
                      if (!attrSourceClipId) return;
                      const targets = (selectedClipIds.length > 0 ? selectedClipIds : selectedClipId ? [selectedClipId] : []).filter(
                        (id) => id !== attrSourceClipId
                      );
                      if (targets.length === 0) {
                        useEditorStore.setState({ statusMessage: 'Hãy chọn ít nhất 1 clip đích khác clip nguồn.' });
                        return;
                      }
                      setV11ToolBusy(true);
                      void engineApi
                        .pasteClipAttributesOp({
                          projectId: project.id,
                          sourceClipId: attrSourceClipId,
                          targetClipIds: targets,
                          attributes: selectedAttrKeys,
                        })
                        .then((res) => {
                          useEditorStore.setState({
                            project: res.project,
                            history: res.history,
                            statusMessage: `Đã dán ${selectedAttrKeys.length} nhóm thuộc tính sang ${res.updatedCount} clip!`,
                          });
                          setShowPasteAttrPopover(false);
                        })
                        .catch((err) => {
                          useEditorStore.setState({
                            errorMessage: `Paste Attributes lỗi: ${err instanceof Error ? err.message : String(err)}`,
                          });
                        })
                        .finally(() => setV11ToolBusy(false));
                    }}
                  >
                    Dán Clip Đã Chọn
                  </button>
                  <button
                    className="glass-btn"
                    style={{ fontSize: 11, justifyContent: 'center' }}
                    disabled={!attrSourceClipId || selectedAttrKeys.length === 0 || v11ToolBusy}
                    onClick={() => {
                      if (!attrSourceClipId) return;
                      const targets = Object.values(project.clips)
                        .filter((c) => c.id !== attrSourceClipId && (c.kind === 'video' || c.kind === 'image'))
                        .map((c) => c.id);
                      if (targets.length === 0) {
                        useEditorStore.setState({ statusMessage: 'Không còn clip video/ảnh đích nào khác.' });
                        return;
                      }
                      setV11ToolBusy(true);
                      void engineApi
                        .pasteClipAttributesOp({
                          projectId: project.id,
                          sourceClipId: attrSourceClipId,
                          targetClipIds: targets,
                          attributes: selectedAttrKeys,
                        })
                        .then((res) => {
                          useEditorStore.setState({
                            project: res.project,
                            history: res.history,
                            statusMessage: `Đã đồng bộ ${selectedAttrKeys.length} nhóm thuộc tính lên ${res.updatedCount} clip!`,
                          });
                          setShowPasteAttrPopover(false);
                        })
                        .catch((err) => {
                          useEditorStore.setState({
                            errorMessage: `Paste Attributes lỗi: ${err instanceof Error ? err.message : String(err)}`,
                          });
                        })
                        .finally(() => setV11ToolBusy(false));
                    }}
                  >
                    Dán Toàn Bộ Video
                  </button>
                </div>
              </div>
            )}
          </div>
          <button className="glass-btn" onClick={() => void addMarkerAtPlayhead()} title="Marker (M)">
            <BookmarkPlus size={13} color="#fbbf24" />
          </button>
          <button
            className="glass-btn"
            style={{ fontSize: 10.5, padding: '4px 8px' }}
            disabled={!project || v11ToolBusy}
            title="Timeline Text-to-Speech: tạo giọng đọc đồng bộ bên dưới các clip chữ/phụ đề đã chọn (hoặc toàn bộ phụ đề)"
            onClick={() => {
              if (!project || v11ToolBusy) return;
              const selectedTextIds = (selectedClipIds.length > 0 ? selectedClipIds : selectedClipId ? [selectedClipId] : []).filter(
                (id) => project.clips[id]?.kind === 'text'
              );
              setV11ToolBusy(true);
              void engineApi
                .timelineTextToSpeech({
                  projectId: project.id,
                  clipIds: selectedTextIds.length > 0 ? selectedTextIds : undefined,
                  language: 'vi',
                })
                .then((res) => {
                  useEditorStore.setState({
                    project: res.project,
                    history: res.history,
                    statusMessage: `Timeline TTS: đã tạo ${res.generatedCount} giọng đọc khớp dưới clip chữ!`,
                  });
                })
                .catch((err) => {
                  useEditorStore.setState({
                    errorMessage: `Timeline TTS lỗi: ${err instanceof Error ? err.message : String(err)}`,
                  });
                })
                .finally(() => setV11ToolBusy(false));
            }}
          >
            <Volume2 size={12} color="#22d3ee" /> TTS Chữ
          </button>

          <div style={{ display: 'flex', gap: 3, marginLeft: 4 }}>
            <button className="glass-btn" style={{ padding: '4px 7px', fontSize: 10.5 }} onClick={() => void setInOutPoint('in')} title="Đặt điểm In (I)">
              I
            </button>
            <button className="glass-btn" style={{ padding: '4px 7px', fontSize: 10.5 }} onClick={() => void setInOutPoint('out')} title="Đặt điểm Out (O)">
              O
            </button>
            {project?.inPointUs != null && (
              <button className="glass-btn" style={{ padding: '4px 6px', fontSize: 10 }} onClick={() => void clearInOutPoints()} title="Xóa vùng I/O">
                Clear I/O
              </button>
            )}
          </div>
        </div>

        <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
          <div style={{ position: 'relative' }}>
            <button className="glass-btn" onClick={() => setAddTrackMenu(!addTrackMenu)} title="Thêm Track mới">
              <Plus size={13} /> Track
            </button>
            {addTrackMenu && (
              <div
                className="liquid-glass-chrome"
                style={{ position: 'absolute', bottom: 36, right: 0, width: 150, padding: 6, zIndex: 30, display: 'flex', flexDirection: 'column', gap: 4 }}
              >
                {(['overlay', 'video', 'audio', 'text', 'effect'] as TrackType[]).map((tt) => (
                  <button
                    key={tt}
                    className="glass-btn"
                    style={{ fontSize: 11, justifyContent: 'flex-start' }}
                    onClick={() => {
                      setAddTrackMenu(false);
                      void addTrack(tt);
                    }}
                  >
                    + Track {tt.toUpperCase()}
                  </button>
                ))}
              </div>
            )}
          </div>

          <button className="glass-btn" onClick={() => setZoomPxPerSec(zoomPxPerSec * 0.8)}>
            <ZoomOut size={13} />
          </button>
          <input
            type="range"
            className="glass-slider"
            style={{ width: 96 }}
            min={25}
            max={400}
            value={zoomPxPerSec}
            onChange={(e) => setZoomPxPerSec(Number(e.target.value))}
          />
          <button className="glass-btn" onClick={() => setZoomPxPerSec(zoomPxPerSec * 1.25)}>
            <ZoomIn size={13} />
          </button>
        </div>
      </div>

      {/* Expandable Bezier Keyframe Curve Graph Drawer */}
      {showKeyframeGraph && (
        <KeyframeGraphDrawer clip={selectedClip} onClose={() => setShowKeyframeGraph(false)} />
      )}

      {/* Track Headers + Virtualized Canvas Body */}
      <div style={{ flex: 1, display: 'flex', minHeight: 0, overflow: 'hidden' }}>
        <div className="glass-scroll" style={{ width: HEADER_W, borderRight: '1px solid var(--line)', background: 'var(--panel)', overflowY: 'auto' }}>
          <div style={{ height: RULER_H, display: 'flex', alignItems: 'center', justifyContent: 'space-between', padding: '0 10px', fontSize: 10, color: 'var(--muted)', borderBottom: '1px solid var(--line)' }}>
            <span>TRACKS ({tracks.length})</span>
            {selectedClipIds.length > 1 && <span style={{ color: 'var(--accent)' }}>{selectedClipIds.length} chọn</span>}
          </div>
          {tracks.map((tr: Track) => (
            <div
              key={tr.id}
              style={{
                height: TRACK_H,
                padding: '0 8px',
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'space-between',
                borderBottom: '1px solid var(--line)',
                fontSize: 11,
              }}
            >
              <div style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap', maxWidth: 96 }}>
                <div style={{ fontWeight: 600, color: tr.isMain ? 'var(--accent)' : 'var(--text)' }}>{tr.name}</div>
                <div style={{ fontSize: 9.5, color: 'var(--muted)' }}>{tr.type}</div>
              </div>
              <div style={{ display: 'flex', alignItems: 'center', gap: 2 }}>
                <button
                  onClick={() => void toggleTrackProp(tr.id, 'solo')}
                  style={{
                    background: tr.solo ? 'var(--amber-s)' : 'none',
                    border: 'none',
                    borderRadius: 4,
                    color: tr.solo ? 'var(--amber)' : 'var(--dim)',
                    cursor: 'pointer',
                    fontSize: 10,
                    fontWeight: 700,
                    padding: '1px 4px',
                  }}
                  title="Solo Track (Chỉ nghe Track này)"
                >
                  S
                </button>
                <button
                  onClick={() => void toggleTrackProp(tr.id, 'muted')}
                  style={{ background: 'none', border: 'none', color: tr.muted ? 'var(--rose)' : 'var(--muted)', cursor: 'pointer', padding: 2 }}
                  title="Mute Track"
                >
                  {tr.muted ? <VolumeX size={12} /> : <Volume2 size={12} />}
                </button>
                {tr.isMain && (
                  <button
                    onClick={() => void toggleTrackProp(tr.id, 'magnetic')}
                    style={{ background: 'none', border: 'none', color: tr.magnetic ? 'var(--accent)' : 'var(--dim)', cursor: 'pointer', padding: 2 }}
                    title="Magnetic Main Track"
                  >
                    <Magnet size={12} />
                  </button>
                )}
                <button
                  onClick={() => void toggleTrackProp(tr.id, 'locked')}
                  style={{ background: 'none', border: 'none', color: tr.locked ? 'var(--amber)' : 'var(--dim)', cursor: 'pointer', padding: 2 }}
                  title="Lock Track"
                >
                  <Lock size={12} />
                </button>
                {!tr.isMain && (
                  <button
                    onClick={() => void removeTrack(tr.id)}
                    style={{ background: 'none', border: 'none', color: 'var(--dim)', cursor: 'pointer', padding: 2 }}
                    title="Xóa Track trống"
                  >
                    <Trash2 size={11} />
                  </button>
                )}
              </div>
            </div>
          ))}
        </div>

        <div
          style={{ flex: 1, position: 'relative', overflow: 'hidden' }}
          onWheel={(e) => {
            if (e.ctrlKey || e.metaKey) {
              e.preventDefault();
              setZoomPxPerSec(zoomPxPerSec * (e.deltaY < 0 ? 1.12 : 0.9));
            } else {
              setScrollLeftPx(scrollLeftPx + (Math.abs(e.deltaX) > Math.abs(e.deltaY) ? e.deltaX : e.deltaY));
            }
          }}
        >
          <canvas
            ref={canvasRef}
            onPointerDown={handlePointerDown}
            onPointerMove={handlePointerMove}
            onPointerUp={handlePointerUp}
            onDoubleClick={handleDoubleClick}
            onContextMenu={(e) => {
              e.preventDefault();
              const canvas = canvasRef.current;
              if (!canvas) return;
              const rect = canvas.getBoundingClientRect();
              const cx = e.clientX - rect.left;
              const cy = e.clientY - rect.top;
              const hit = hitTestClip(cx, cy);
              if (hit) {
                setSelectedClipId(hit.clip.id);
                setContextMenu({ clipId: hit.clip.id, kind: hit.clip.kind, x: e.clientX, y: e.clientY });
              }
            }}
            onDragOver={(e) => e.preventDefault()}
            onDrop={handleCanvasDrop}
            style={{
              width: '100%',
              height: '100%',
              display: 'block',
              cursor: tool === 'blade' ? 'crosshair' : hoverCursor,
            }}
          />
        </div>
      </div>

      {/* Cut Seam Quick Transition Picker Popover */}
      {quickTransMenu && (
        <div
          style={{ position: 'fixed', inset: 0, zIndex: 90 }}
          onClick={() => setQuickTransMenu(null)}
        >
          <div
            className="liquid-glass-modal"
            onClick={(e) => e.stopPropagation()}
            style={{
              position: 'fixed',
              left: Math.min(window.innerWidth - 280, Math.max(12, quickTransMenu.x - 130)),
              top: Math.max(16, quickTransMenu.y - 260),
              width: 268,
              maxHeight: 245,
              padding: 10,
              display: 'flex',
              flexDirection: 'column',
              gap: 6,
            }}
          >
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', fontSize: 11, fontWeight: 700, color: 'var(--cyan)' }}>
              <span>⇄ Chuyển cảnh nhanh tại vết cắt</span>
              <button
                className="glass-btn"
                style={{ fontSize: 10, padding: '2px 6px' }}
                onClick={() => {
                  void setClipTransition(quickTransMenu.clipId, 'none', false);
                  setQuickTransMenu(null);
                }}
              >
                Gỡ bỏ
              </button>
            </div>
            <div className="glass-scroll" style={{ overflowY: 'auto', display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 5 }}>
              {TRANSITIONS_CATALOG.map((tr) => (
                <button
                  key={tr.id}
                  className="glass-btn"
                  style={{ fontSize: 10.5, padding: '5px 6px', justifyContent: 'flex-start', whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}
                  onClick={() => {
                    void setClipTransition(quickTransMenu.clipId, tr.id, true);
                    setQuickTransMenu(null);
                  }}
                >
                  {tr.name}
                </button>
              ))}
            </div>
          </div>
        </div>
      )}

      {/* Clip Right-Click Pro Context Menu */}
      {contextMenu && (
        <div style={{ position: 'fixed', inset: 0, zIndex: 92 }} onClick={() => setContextMenu(null)}>
          <div
            className="liquid-glass-modal"
            onClick={(e) => e.stopPropagation()}
            style={{
              position: 'fixed',
              left: Math.min(window.innerWidth - 230, Math.max(12, contextMenu.x)),
              top: Math.max(16, contextMenu.y - 220),
              width: 215,
              padding: 8,
              display: 'flex',
              flexDirection: 'column',
              gap: 4,
            }}
          >
            <button
              className="glass-btn"
              style={{ fontSize: 11, justifyContent: 'flex-start' }}
              onClick={() => {
                copyClipAttributes(contextMenu.clipId);
                setContextMenu(null);
              }}
            >
              <ClipboardCopy size={12} /> Copy Attributes
            </button>
            {copiedAttributes && (
              <>
                <button className="glass-btn" style={{ fontSize: 11, justifyContent: 'flex-start' }} onClick={() => { void pasteClipAttributes(contextMenu.clipId, 'color'); setContextMenu(null); }}>
                  <Palette size={12} /> Dán Màu / 3D LUT
                </button>
                <button className="glass-btn" style={{ fontSize: 11, justifyContent: 'flex-start' }} onClick={() => { void pasteClipAttributes(contextMenu.clipId, 'vfx'); setContextMenu(null); }}>
                  <Sparkles size={12} /> Dán GPU VFX Stack
                </button>
                <button className="glass-btn" style={{ fontSize: 11, justifyContent: 'flex-start' }} onClick={() => { void pasteClipAttributes(contextMenu.clipId, 'all'); setContextMenu(null); }}>
                  <Zap size={12} /> Dán Tất Cả Thuộc Tính
                </button>
              </>
            )}
            <button
              className="glass-btn"
              style={{ fontSize: 11, justifyContent: 'flex-start' }}
              onClick={() => {
                void duplicateSelectedClip();
                setContextMenu(null);
              }}
            >
              <Copy size={12} /> Nhân Bản Clip
            </button>
            {(contextMenu.kind === 'video' || contextMenu.kind === 'compound') && (
              <button
                className="glass-btn"
                style={{ fontSize: 11, justifyContent: 'flex-start' }}
                onClick={() => {
                  void detachAudioFromClip(contextMenu.clipId);
                  setContextMenu(null);
                }}
              >
                <Volume2 size={12} /> Tách Audio (Detach Audio)
              </button>
            )}
            <button
              className="glass-btn"
              style={{ fontSize: 11, justifyContent: 'flex-start', color: 'var(--rose)' }}
              onClick={() => {
                void rippleDeleteClip(contextMenu.clipId);
                setContextMenu(null);
              }}
            >
              <Scissors size={12} /> Ripple Delete (Xóa & Kéo Khít)
            </button>
          </div>
        </div>
      )}
    </div>
  );
};
