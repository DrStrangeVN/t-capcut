// language: TypeScript, file: apps/studio/src/components/TemplateLivePreview.tsx, target: Studio Canvas2D Retina Preview
import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Play } from 'lucide-react';
import { US_PER_SEC } from '@t-capcut/schema';
import type { TemplateSlotSpec, VideoTemplatePreset } from '@t-capcut/presets';
import {
  SCENE_BY_ID,
  getCachedImage,
  getSceneImage,
  resolvePreviewLutGrade,
  resolvePreviewTextStyle,
  resolveTemplateSceneIds,
} from '../engine/templateSceneCatalog';

export interface TemplateLivePreviewProps {
  template: VideoTemplatePreset;
  height?: number;
  autoPlay?: boolean;
  hovered?: boolean;
  compact?: boolean;
  /** 'poster' fills card smoothly with blurred cover backdrop; 'stage' shows crisp cinema matte */
  fillMode?: 'poster' | 'stage';
  /** Controlled playhead in microseconds (used by TemplateDemoPlayer) */
  controlledTimeUs?: number;
  paused?: boolean;
  textOverrides?: Record<number, string>;
  slotImageUrls?: Record<number, string>;
  showSlotProgress?: boolean;
  showPlayHint?: boolean;
  onTimeUpdate?: (timeUs: number, totalUs: number, activeSlotIndex: number) => void;
}

interface TimelineSlotEntry {
  slot: TemplateSlotSpec;
  slotIndex: number;
  sceneId: string;
  startUs: number;
  endUs: number;
}

const AR_MAP: Record<string, number> = {
  '9:16': 9 / 16,
  '16:9': 16 / 9,
  '1:1': 1,
  '4:3': 4 / 3,
  '3:4': 3 / 4,
  '2.35:1': 2.35,
};

function extractGradientColors(gradient: string): [string, string] {
  const matches = gradient.match(/#[0-9a-fA-F]{6}/g);
  if (matches && matches.length >= 2) return [matches[0]!, matches[1]!];
  if (matches && matches.length === 1) return [matches[0]!, '#0f172a'];
  return ['#0f172a', '#2563eb'];
}

function drawImageCover(
  ctx: CanvasRenderingContext2D,
  img: HTMLImageElement,
  dx: number,
  dy: number,
  dw: number,
  dh: number,
  panX = 0,
  panY = 0
): void {
  const iw = img.naturalWidth || 1;
  const ih = img.naturalHeight || 1;
  const targetRatio = dw / Math.max(1, dh);
  const srcRatio = iw / ih;
  let sx = 0;
  let sy = 0;
  let sw = iw;
  let sh = ih;
  if (srcRatio > targetRatio) {
    sw = ih * targetRatio;
    sx = (iw - sw) * (0.5 + panX * 0.25);
  } else {
    sh = iw / targetRatio;
    sy = (ih - sh) * (0.5 + panY * 0.25);
  }
  sx = Math.max(0, Math.min(iw - sw, sx));
  sy = Math.max(0, Math.min(ih - sh, sy));
  ctx.drawImage(img, sx, sy, sw, sh, dx, dy, dw, dh);
}

function wrapLines(ctx: CanvasRenderingContext2D, text: string, maxWidth: number, maxLines = 2): string[] {
  const words = text.trim().split(/\s+/).filter(Boolean);
  if (words.length === 0) return [];
  const lines: string[] = [];
  let current = words[0]!;
  for (let i = 1; i < words.length; i++) {
    const cand = `${current} ${words[i]}`;
    if (ctx.measureText(cand).width <= maxWidth) {
      current = cand;
    } else {
      lines.push(current);
      current = words[i]!;
      if (lines.length === maxLines - 1) {
        const rest = words.slice(i).join(' ');
        current = rest;
        break;
      }
    }
  }
  lines.push(current);
  return lines.slice(0, maxLines);
}

function computeEntranceTransform(
  animIn: string | undefined,
  localSec: number,
  fw: number,
  fh: number
): { tx: number; ty: number; sc: number; rot: number; alpha: number } {
  if (!animIn || animIn === 'none' || localSec >= 0.42) {
    return { tx: 0, ty: 0, sc: 1, rot: 0, alpha: 1 };
  }
  const p = Math.max(0, Math.min(1, localSec / 0.42));
  const easeOut = 1 - Math.pow(1 - p, 3);
  const id = animIn.toLowerCase();
  if (id.includes('slide_up')) return { tx: 0, ty: (1 - easeOut) * fh * 0.22, sc: 1, rot: 0, alpha: Math.min(1, p * 2.2) };
  if (id.includes('slide_right')) return { tx: -(1 - easeOut) * fw * 0.25, ty: 0, sc: 1, rot: 0, alpha: Math.min(1, p * 2.2) };
  if (id.includes('slide_left') || id.includes('whip_left')) return { tx: (1 - easeOut) * fw * 0.25, ty: 0, sc: 1, rot: 0, alpha: Math.min(1, p * 2.4) };
  if (id.includes('zoom_slam') || id.includes('zoom_in')) return { tx: 0, ty: 0, sc: 1.24 - 0.24 * easeOut, rot: 0, alpha: Math.min(1, p * 2.8) };
  if (id.includes('bounce') || id.includes('elastic')) {
    const bounce = 0.72 + 0.28 * easeOut + Math.sin(p * Math.PI) * 0.08;
    return { tx: 0, ty: 0, sc: bounce, rot: 0, alpha: Math.min(1, p * 3) };
  }
  if (id.includes('swing')) return { tx: 0, ty: (1 - easeOut) * 14, sc: 0.92 + 0.08 * easeOut, rot: (1 - easeOut) * 0.14, alpha: Math.min(1, p * 2.5) };
  return { tx: 0, ty: 0, sc: 1, rot: 0, alpha: easeOut };
}

export const TemplateLivePreview: React.FC<TemplateLivePreviewProps> = ({
  template,
  height = 180,
  autoPlay = false,
  hovered,
  compact = false,
  fillMode = 'poster',
  controlledTimeUs,
  paused = false,
  textOverrides,
  slotImageUrls,
  showSlotProgress = true,
  showPlayHint = false,
  onTimeUpdate,
}) => {
  const hostRef = useRef<HTMLDivElement | null>(null);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const [localHover, setLocalHover] = useState(false);
  const [imgRevision, setImgRevision] = useState(0);
  const [hostSize, setHostSize] = useState<{ w: number; h: number }>({ w: 280, h: height });

  const isControlled = typeof controlledTimeUs === 'number';
  const playing = !isControlled && !paused && (autoPlay || (hovered ?? localHover));

  const onTimeUpdateRef = useRef(onTimeUpdate);
  onTimeUpdateRef.current = onTimeUpdate;

  // Track exact container dimensions so Canvas renders at sharp native Retina resolution
  useEffect(() => {
    const el = hostRef.current;
    if (!el) return;
    const sync = () => {
      const r = el.getBoundingClientRect();
      const nw = Math.max(120, Math.round(r.width));
      const nh = Math.max(72, Math.round(r.height || height));
      setHostSize((prev) => (Math.abs(prev.w - nw) > 2 || Math.abs(prev.h - nh) > 2 ? { w: nw, h: nh } : prev));
    };
    sync();
    if (typeof ResizeObserver === 'undefined') return;
    const ro = new ResizeObserver(sync);
    ro.observe(el);
    return () => ro.disconnect();
  }, [height]);

  const storyboard = useMemo(() => {
    const sceneIds = resolveTemplateSceneIds(template);
    const mainSlots: TimelineSlotEntry[] = [];
    const overlaySlots: TimelineSlotEntry[] = [];

    let cursorUs = 0;
    template.slots.forEach((slot, slotIndex) => {
      const dur = Math.max(400_000, slot.durationUs);
      const sceneId = sceneIds[slotIndex] ?? 'scene_neon_street';
      if (slot.trackRole === 'overlay') {
        const startUs = Math.max(0, slot.startUs ?? 0);
        overlaySlots.push({ slot, slotIndex, sceneId, startUs, endUs: startUs + dur });
      } else {
        const startUs = cursorUs;
        const endUs = cursorUs + dur;
        cursorUs = endUs;
        mainSlots.push({ slot, slotIndex, sceneId, startUs, endUs });
      }
    });

    if (mainSlots.length === 0 && overlaySlots.length > 0) {
      mainSlots.push(overlaySlots.shift()!);
    }

    const maxOverlayEnd = overlaySlots.reduce((m, o) => Math.max(m, o.endUs), 0);
    const totalUs = Math.max(US_PER_SEC, cursorUs, maxOverlayEnd);
    const [g0, g1] = extractGradientColors(template.previewGradient);
    const lutGrade = resolvePreviewLutGrade(template.lutId);

    return { mainSlots, overlaySlots, totalUs, g0, g1, lutGrade, sceneIds };
  }, [template]);

  // Preload needed scene photos (and any user-assigned slot thumbnails) and trigger crisp repaint when ready
  useEffect(() => {
    let mounted = true;
    const bump = () => {
      if (mounted) setImgRevision((v) => v + 1);
    };
    const uniqueScenes = new Set(storyboard.sceneIds);
    uniqueScenes.forEach((sid) => {
      getSceneImage(sid, bump);
    });
    if (slotImageUrls) {
      Object.values(slotImageUrls).forEach((u) => {
        if (u) getCachedImage(u, bump);
      });
    }
    return () => {
      mounted = false;
    };
  }, [storyboard.sceneIds, slotImageUrls]);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const dpr = Math.min(2, typeof window !== 'undefined' ? window.devicePixelRatio || 1 : 1);
    const cssW = hostSize.w;
    const cssH = hostSize.h;
    const pixelW = Math.round(cssW * dpr);
    const pixelH = Math.round(cssH * dpr);
    if (canvas.width !== pixelW || canvas.height !== pixelH) {
      canvas.width = pixelW;
      canvas.height = pixelH;
    }
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    const getSlotImage = (entry: TimelineSlotEntry): HTMLImageElement | null => {
      const overrideUrl = slotImageUrls?.[entry.slotIndex];
      if (overrideUrl) {
        const extImg = getCachedImage(overrideUrl);
        if (extImg) return extImg;
      }
      return getSceneImage(entry.sceneId);
    };

    const drawLayerSlot = (
      entry: TimelineSlotEntry,
      fx: number,
      fy: number,
      fw: number,
      fh: number,
      curUs: number,
      beatPulse: number,
      isOverlay: boolean,
      extraOffsetX = 0,
      extraOffsetY = 0,
      extraScale = 1,
      extraAlpha = 1
    ) => {
      const slotDur = Math.max(1, entry.endUs - entry.startUs);
      const localUs = Math.max(0, curUs - entry.startUs);
      const localSec = localUs / US_PER_SEC;
      const slotProg = Math.min(1, localUs / slotDur);
      const tr = entry.slot.transformOverride;
      const mk = entry.slot.maskOverride;
      const entrance = computeEntranceTransform(entry.slot.animation?.in, localSec, fw, fh);

      // Speed curve dynamic surge (montage / hero / bullet)
      let speedZoom = 0;
      if (entry.slot.speedMode === 'curve') {
        const ramp = Math.sin(slotProg * Math.PI);
        speedZoom = ramp * 0.07;
      }

      const kenBurns = entry.slot.kenBurnsZoom || entry.slot.animation?.combo?.includes('ken_burns')
        ? 1 + slotProg * 0.11
        : 1 + slotProg * 0.045;
      const pulseScale = isOverlay ? 1 : 1 + beatPulse * 0.025 + speedZoom;

      // Compute normalized layout box inside (fx, fy, fw, fh)
      const normX = tr?.x ?? 0;
      const normY = tr?.y ?? 0;
      const scaleX = tr?.scaleX ?? 1;
      const scaleY = tr?.scaleY ?? 1;
      const rotDeg = tr?.rotation ?? 0;

      const boxW = fw * scaleX;
      const boxH = fh * scaleY;
      const cx = fx + fw * 0.5 + normX * fw * 0.5 + entrance.tx + extraOffsetX;
      const cy = fy + fh * 0.5 + normY * fh * 0.5 + entrance.ty + extraOffsetY;

      ctx.save();
      ctx.globalAlpha = Math.max(0, Math.min(1, entrance.alpha * extraAlpha));
      ctx.translate(cx, cy);
      if (rotDeg !== 0 || entrance.rot !== 0) {
        ctx.rotate((rotDeg * Math.PI) / 180 + entrance.rot);
      }
      ctx.scale(entrance.sc * extraScale, entrance.sc * extraScale);

      // Apply shape mask (circle PiP, rounded Polaroid/card, linear Before/After wipe)
      const maskShape = mk?.shape ?? 'none';
      const mw = boxW * (mk?.width ?? 1);
      const mh = boxH * (mk?.height ?? 1);
      const roundness = mk?.roundness ?? (isOverlay ? 0.05 : 0);

      if (maskShape === 'circle') {
        const rad = Math.min(mw, mh) * 0.48;
        ctx.beginPath();
        ctx.arc(0, 0, rad, 0, Math.PI * 2);
        ctx.clip();
      } else if (maskShape === 'linear') {
        // Animated wipe sweep across frame (e.g. Before/After Split)
        const splitX = -boxW * 0.5 + boxW * Math.min(0.88, Math.max(0.18, 0.25 + slotProg * 0.58));
        ctx.beginPath();
        ctx.rect(splitX, -boxH * 0.5, boxW - (splitX + boxW * 0.5), boxH);
        ctx.clip();
      } else if (maskShape === 'rectangle' || roundness > 0) {
        const rPx = Math.min(mw, mh) * Math.min(0.32, roundness * 0.85);
        ctx.beginPath();
        ctx.roundRect(-mw * 0.5, -mh * 0.5, mw, mh, rPx);
        ctx.clip();
      } else {
        ctx.beginPath();
        ctx.rect(-boxW * 0.5, -boxH * 0.5, boxW, boxH);
        ctx.clip();
      }

      // Draw real photographic scene or graceful tinted placeholder while decoding
      const img = getSlotImage(entry);
      const innerScale = kenBurns * pulseScale;
      const drawW = boxW * innerScale;
      const drawH = boxH * innerScale;

      if (img) {
        const panX = Math.sin(slotProg * Math.PI + entry.slotIndex) * 0.35;
        const panY = Math.cos(slotProg * Math.PI * 0.7 + entry.slotIndex) * 0.2;
        ctx.filter = storyboard.lutGrade.cssFilter;
        drawImageCover(ctx, img, -drawW * 0.5, -drawH * 0.5, drawW, drawH, panX, panY);
        ctx.filter = 'none';
      } else {
        const fallback = SCENE_BY_ID[entry.sceneId]?.dominantColor ?? storyboard.g0;
        const grad = ctx.createLinearGradient(-boxW * 0.5, -boxH * 0.5, boxW * 0.5, boxH * 0.5);
        grad.addColorStop(0, fallback);
        grad.addColorStop(1, storyboard.g1);
        ctx.fillStyle = grad;
        ctx.fillRect(-boxW * 0.5, -boxH * 0.5, boxW, boxH);
      }

      // LUT split-tone tint overlay
      if (storyboard.lutGrade.tintOverlay) {
        ctx.save();
        ctx.globalCompositeOperation = storyboard.lutGrade.tintMode;
        ctx.fillStyle = storyboard.lutGrade.tintOverlay;
        ctx.fillRect(-boxW * 0.5, -boxH * 0.5, boxW, boxH);
        ctx.restore();
      }

      // Subtle card border / drop frame for collage, split-screen, and circle PiP overlays
      if (isOverlay || maskShape === 'circle' || (tr && ((tr.scaleX ?? 1) < 0.96 || (tr.scaleY ?? 1) < 0.96))) {
        ctx.strokeStyle = 'rgba(255, 255, 255, 0.72)';
        ctx.lineWidth = compact ? 1.2 : 1.8;
        if (maskShape === 'circle') {
          ctx.beginPath();
          ctx.arc(0, 0, Math.min(mw, mh) * 0.48 - 0.5, 0, Math.PI * 2);
          ctx.stroke();
        } else if (maskShape !== 'linear') {
          const rPx = Math.min(mw, mh) * Math.min(0.32, roundness * 0.85);
          ctx.beginPath();
          ctx.roundRect(-mw * 0.5 + 0.5, -mh * 0.5 + 0.5, mw - 1, mh - 1, rPx);
          ctx.stroke();
        }
      }

      ctx.restore();

      // Glowing divider seam for linear Before/After wipe mask
      if (maskShape === 'linear') {
        const splitX = cx - boxW * 0.5 + boxW * Math.min(0.88, Math.max(0.18, 0.25 + slotProg * 0.58));
        ctx.save();
        ctx.strokeStyle = 'rgba(255,255,255,0.92)';
        ctx.lineWidth = 2;
        ctx.shadowColor = 'rgba(56, 189, 248, 0.9)';
        ctx.shadowBlur = 8;
        ctx.beginPath();
        ctx.moveTo(splitX, fy);
        ctx.lineTo(splitX, fy + fh);
        ctx.stroke();
        ctx.restore();
      }
    };

    const renderFrame = (timeUs: number) => {
      const { mainSlots, overlaySlots, totalUs, g0, g1, lutGrade } = storyboard;
      const curUs = ((timeUs % totalUs) + totalUs) % totalUs;
      const activeIdx = Math.max(
        0,
        mainSlots.findIndex((s) => curUs >= s.startUs && curUs < s.endUs)
      );
      const active = mainSlots[activeIdx] ?? mainSlots[0];
      if (!active) return;

      const prevMain = activeIdx > 0 ? mainSlots[activeIdx - 1] : null;
      const slotDur = Math.max(1, active.endUs - active.startUs);
      const localUs = Math.max(0, curUs - active.startUs);
      const slotProg = Math.min(1, localUs / slotDur);
      const bpm = Math.max(60, template.bpm || 110);
      const beatPhase = ((curUs / US_PER_SEC) * (bpm / 60)) % 1;
      const beatPulse = Math.pow(Math.max(0, 1 - beatPhase * 2.8), 2);

      ctx.save();
      ctx.scale(dpr, dpr);
      ctx.clearRect(0, 0, cssW, cssH);

      // 1. Backdrop behind aspect-accurate viewport
      const activeImg = getSlotImage(active);
      if (fillMode === 'poster' && activeImg) {
        // Blurred ambient full-bleed cover backdrop (zero ugly black sidebars!)
        ctx.save();
        ctx.filter = 'blur(18px) brightness(0.46) saturate(1.25)';
        drawImageCover(ctx, activeImg, -14, -14, cssW + 28, cssH + 28);
        ctx.filter = 'none';
        ctx.restore();
      } else {
        const bgGrad = ctx.createLinearGradient(0, 0, cssW, cssH);
        bgGrad.addColorStop(0, '#090b11');
        bgGrad.addColorStop(1, '#111623');
        ctx.fillStyle = bgGrad;
        ctx.fillRect(0, 0, cssW, cssH);
      }

      // 2. Compute aspect-accurate inner viewport
      const targetAr = AR_MAP[template.aspectRatio] ?? 16 / 9;
      const padX = fillMode === 'poster' ? (compact ? 6 : 8) : 14;
      const padTop = fillMode === 'poster' ? (compact ? 6 : 8) : 10;
      const padBottom = showSlotProgress ? (fillMode === 'poster' ? 12 : 16) : padTop;
      const maxW = Math.max(40, cssW - padX * 2);
      const maxH = Math.max(40, cssH - padTop - padBottom);
      const containerAr = maxW / maxH;

      let fw = maxW;
      let fh = maxH;
      // If poster card aspect is close to template aspect, fill cleanly edge-to-edge
      if (fillMode === 'poster' && Math.abs(containerAr - targetAr) / targetAr < 0.24) {
        fw = cssW;
        fh = cssH;
      } else {
        fw = maxW;
        fh = fw / targetAr;
        if (fh > maxH) {
          fh = maxH;
          fw = fh * targetAr;
        }
      }
      const fx = (cssW - fw) * 0.5;
      const fy = fw === cssW && fh === cssH ? 0 : padTop + (maxH - fh) * 0.5;
      const frameRadius = fw === cssW && fh === cssH ? 0 : 8;

      // Subtle cinema drop shadow around floating viewport
      if (frameRadius > 0) {
        ctx.save();
        ctx.shadowColor = 'rgba(0, 0, 0, 0.58)';
        ctx.shadowBlur = 18;
        ctx.shadowOffsetY = 4;
        ctx.fillStyle = '#090b10';
        ctx.beginPath();
        ctx.roundRect(fx, fy, fw, fh, frameRadius);
        ctx.fill();
        ctx.restore();
      }

      // 3. Clip to active template frame
      ctx.save();
      ctx.beginPath();
      if (frameRadius > 0) ctx.roundRect(fx, fy, fw, fh, frameRadius);
      else ctx.rect(fx, fy, fw, fh);
      ctx.clip();

      // Template canvasBackground (visible behind collage / split-screen / Polaroid margins!)
      const cbg = template.canvasBackground;
      if (cbg?.mode === 'color' && cbg.color) {
        ctx.fillStyle = cbg.color;
        ctx.fillRect(fx, fy, fw, fh);
      } else if (cbg?.mode === 'black') {
        ctx.fillStyle = '#050608';
        ctx.fillRect(fx, fy, fw, fh);
      } else if (cbg?.mode === 'gradient' && cbg.gradient?.length) {
        const bg = ctx.createLinearGradient(fx, fy, fx + fw, fy + fh);
        bg.addColorStop(0, cbg.gradient[0] ?? g0);
        bg.addColorStop(1, cbg.gradient[1] ?? g1);
        ctx.fillStyle = bg;
        ctx.fillRect(fx, fy, fw, fh);
      } else if (activeImg) {
        ctx.save();
        ctx.filter = 'blur(12px) brightness(0.6)';
        drawImageCover(ctx, activeImg, fx - 8, fy - 8, fw + 16, fh + 16);
        ctx.filter = 'none';
        ctx.restore();
      } else {
        const bg = ctx.createLinearGradient(fx, fy, fx + fw, fy + fh);
        bg.addColorStop(0, g0);
        bg.addColorStop(1, g1);
        ctx.fillStyle = bg;
        ctx.fillRect(fx, fy, fw, fh);
      }

      // 4. Main Layer + Smooth Real Transitions
      const transDurUs = 360_000;
      const inTransition = Boolean(active.slot.transitionId && prevMain && localUs < transDurUs);
      if (inTransition && prevMain) {
        const tp = Math.max(0, Math.min(1, localUs / transDurUs));
        const ease = tp * tp * (3 - 2 * tp);
        const tid = (active.slot.transitionId || '').toLowerCase();

        if (tid.includes('whip_left') || tid.includes('slide_left')) {
          drawLayerSlot(prevMain, fx, fy, fw, fh, prevMain.endUs - 50_000, 0, false, -ease * fw, 0, 1, 1);
          drawLayerSlot(active, fx, fy, fw, fh, curUs, beatPulse, false, (1 - ease) * fw, 0, 1, 1);
        } else if (tid.includes('whip_right') || tid.includes('slide_right')) {
          drawLayerSlot(prevMain, fx, fy, fw, fh, prevMain.endUs - 50_000, 0, false, ease * fw, 0, 1, 1);
          drawLayerSlot(active, fx, fy, fw, fh, curUs, beatPulse, false, -(1 - ease) * fw, 0, 1, 1);
        } else if (tid.includes('zoom_in') || tid.includes('pull_in')) {
          drawLayerSlot(prevMain, fx, fy, fw, fh, prevMain.endUs - 50_000, 0, false, 0, 0, 1 + ease * 0.45, 1 - ease);
          drawLayerSlot(active, fx, fy, fw, fh, curUs, beatPulse, false, 0, 0, 0.72 + ease * 0.28, ease);
        } else if (tid.includes('diagonal') || tid.includes('wipe') || tid.includes('slash')) {
          drawLayerSlot(prevMain, fx, fy, fw, fh, prevMain.endUs - 50_000, 0, false);
          ctx.save();
          ctx.beginPath();
          const cutX = fx + fw * ease;
          ctx.moveTo(fx, fy);
          ctx.lineTo(cutX + fw * 0.14, fy);
          ctx.lineTo(cutX - fw * 0.14, fy + fh);
          ctx.lineTo(fx, fy + fh);
          ctx.closePath();
          ctx.clip();
          drawLayerSlot(active, fx, fy, fw, fh, curUs, beatPulse, false);
          ctx.restore();
          // Crisp wipe seam highlight
          ctx.strokeStyle = 'rgba(255,255,255,0.85)';
          ctx.lineWidth = 2;
          ctx.beginPath();
          ctx.moveTo(cutX + fw * 0.14, fy);
          ctx.lineTo(cutX - fw * 0.14, fy + fh);
          ctx.stroke();
        } else if (tid.includes('flash') || tid.includes('burn') || tid.includes('leak')) {
          if (tp < 0.45) {
            drawLayerSlot(prevMain, fx, fy, fw, fh, prevMain.endUs - 50_000, 0, false);
          } else {
            drawLayerSlot(active, fx, fy, fw, fh, curUs, beatPulse, false);
          }
          const peak = Math.sin(tp * Math.PI);
          ctx.fillStyle = tid.includes('burn') || tid.includes('leak')
            ? `rgba(255, 148, 46, ${(peak * 0.75).toFixed(2)})`
            : `rgba(255, 255, 255, ${(peak * 0.85).toFixed(2)})`;
          ctx.fillRect(fx, fy, fw, fh);
        } else {
          // Dissolve / crossfade
          drawLayerSlot(prevMain, fx, fy, fw, fh, prevMain.endUs - 50_000, 0, false, 0, 0, 1, 1);
          drawLayerSlot(active, fx, fy, fw, fh, curUs, beatPulse, false, 0, 0, 1, ease);
        }
      } else {
        drawLayerSlot(active, fx, fy, fw, fh, curUs, beatPulse, false);
      }

      // 5. Simultaneous Overlay Slots (Split-Screen, Collage, 4-Grid, Polaroid, Facecam PiP, Before/After Wipe)
      for (const ov of overlaySlots) {
        if (curUs >= ov.startUs && curUs < ov.endUs) {
          drawLayerSlot(ov, fx, fy, fw, fh, curUs, beatPulse, true);
        }
      }

      // 6. VFX Visual Accents (Glitch RGB, Halation, Anamorphic Flare, VHS, Super8)
      const vfxId = (active.slot.vfxId || '').toLowerCase();
      if (vfxId) {
        if (vfxId.includes('glitch') || vfxId.includes('chromatic') || vfxId.includes('rgb')) {
          const shift = 2 + beatPulse * 4;
          ctx.fillStyle = 'rgba(34, 211, 238, 0.24)';
          ctx.fillRect(fx + shift, fy + fh * 0.28, fw, 3);
          ctx.fillStyle = 'rgba(244, 63, 94, 0.26)';
          ctx.fillRect(fx - shift, fy + fh * 0.68, fw, 2.5);
        } else if (vfxId.includes('halation') || vfxId.includes('flare') || vfxId.includes('dreamy')) {
          ctx.save();
          ctx.globalCompositeOperation = 'screen';
          const gx = fx + fw * (0.25 + 0.5 * Math.sin(slotProg * Math.PI));
          const flare = ctx.createRadialGradient(gx, fy + fh * 0.35, 2, gx, fy + fh * 0.35, fw * 0.58);
          flare.addColorStop(0, vfxId.includes('flare') ? 'rgba(56, 189, 248, 0.42)' : 'rgba(255, 196, 112, 0.36)');
          flare.addColorStop(1, 'rgba(0, 0, 0, 0)');
          ctx.fillStyle = flare;
          ctx.fillRect(fx, fy, fw, fh);
          ctx.restore();
        } else if (vfxId.includes('vhs') || vfxId.includes('crt')) {
          ctx.fillStyle = 'rgba(0,0,0,0.16)';
          for (let y = fy; y < fy + fh; y += 3) {
            ctx.fillRect(fx, y, fw, 1);
          }
        }
      }

      // 7. Cinematic Vignette & Readability Bottom Scrim
      const vig = ctx.createRadialGradient(
        fx + fw * 0.5,
        fy + fh * 0.46,
        Math.min(fw, fh) * 0.24,
        fx + fw * 0.5,
        fy + fh * 0.5,
        Math.hypot(fw, fh) * 0.62
      );
      vig.addColorStop(0, 'rgba(0,0,0,0)');
      vig.addColorStop(1, `rgba(0,0,0,${lutGrade.vignetteAlpha.toFixed(2)})`);
      ctx.fillStyle = vig;
      ctx.fillRect(fx, fy, fw, fh);

      // 8. Authentic Kinetic Typography & Word-by-Word Karaoke
      template.texts.forEach((tx, txIdx) => {
        if (curUs < tx.startUs || curUs >= tx.startUs + tx.durationUs) return;
        const rawText = (textOverrides?.[txIdx]?.trim() || tx.text || '').trim();
        if (!rawText) return;

        const style = resolvePreviewTextStyle(tx.presetId, tx.karaoke);
        const displayStr = style.uppercase ? rawText.toUpperCase() : rawText;
        const txLocal = (curUs - tx.startUs) / Math.max(1, tx.durationUs);
        const popScale = txLocal < 0.14 ? 0.84 + (txLocal / 0.14) * 0.2 : 1;

        const basePx = Math.max(compact ? 9.5 : 11, Math.min(compact ? 15 : 22, Math.min(fw, fh) * 0.088 * style.sizeScale));
        ctx.save();
        ctx.font = `${style.italic ? 'italic ' : ''}${style.fontWeight} ${basePx.toFixed(1)}px ${style.fontFamily}`;
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';

        const lines = wrapLines(ctx, displayStr, fw * 0.86, 2);
        const lineH = basePx * 1.24;
        const blockH = lines.length * lineH;
        const centerX = fx + fw * 0.5;
        const centerY = fy + fh * (0.5 + style.yNorm);

        ctx.translate(centerX, centerY);
        ctx.scale(popScale, popScale);

        // Background pill/card if style specifies it
        const maxLineW = Math.max(...lines.map((l) => ctx.measureText(l).width), 24);
        if (style.backgroundColor) {
          const padXBg = compact ? 7 : 10;
          const padYBg = compact ? 4 : 6;
          const bw = Math.min(fw * 0.92, maxLineW + padXBg * 2);
          const bh = blockH + padYBg * 2;
          ctx.fillStyle = style.backgroundColor;
          ctx.beginPath();
          ctx.roundRect(-bw * 0.5, -bh * 0.5, bw, bh, compact ? 5 : 7);
          ctx.fill();
          if (style.borderColor) {
            ctx.strokeStyle = style.borderColor;
            ctx.lineWidth = 1;
            ctx.stroke();
          }
        }

        if (style.glowColor) {
          ctx.shadowColor = style.glowColor;
          ctx.shadowBlur = compact ? 6 : 12;
        } else if (!style.backgroundColor) {
          ctx.shadowColor = 'rgba(0, 0, 0, 0.72)';
          ctx.shadowBlur = 6;
          ctx.shadowOffsetY = 1.5;
        }

        // Render word-by-word karaoke highlight or styled title lines
        if (tx.karaoke && style.karaokeActiveColor) {
          const allWords = displayStr.split(/\s+/).filter(Boolean);
          const activeWordGlobal = Math.min(allWords.length - 1, Math.floor(txLocal * allWords.length));
          let wordCursor = 0;

          lines.forEach((line, li) => {
            const ly = -blockH * 0.5 + lineH * (li + 0.5);
            const lineWords = line.split(/\s+/).filter(Boolean);
            const totalW = ctx.measureText(line).width;
            const maxAllowedW = fw * 0.86;
            const fitScale = totalW > maxAllowedW ? maxAllowedW / Math.max(1, totalW) : 1;
            let cursorX = -totalW * 0.5;
            const spaceW = ctx.measureText(' ').width;

            ctx.save();
            ctx.translate(0, ly);
            if (fitScale < 1) ctx.scale(fitScale, fitScale);

            lineWords.forEach((wStr) => {
              const ww = ctx.measureText(wStr).width;
              const isActive = wordCursor === activeWordGlobal;
              const wx = cursorX + ww * 0.5;

              ctx.save();
              ctx.translate(wx, 0);
              if (isActive) {
                const wordPop = 1.08;
                ctx.scale(wordPop, wordPop);
                if (style.karaokeActiveBg) {
                  ctx.fillStyle = style.karaokeActiveBg;
                  ctx.beginPath();
                  ctx.roundRect(-ww * 0.5 - 3, -basePx * 0.58, ww + 6, basePx * 1.16, 4);
                  ctx.fill();
                }
              }
              if (style.strokeWidth > 0 && style.strokeColor) {
                ctx.lineJoin = 'round';
                ctx.lineWidth = Math.max(1.5, style.strokeWidth * (compact ? 0.65 : 0.85));
                ctx.strokeStyle = style.strokeColor;
                ctx.strokeText(wStr, 0, 0);
              }
              ctx.fillStyle = isActive ? style.karaokeActiveColor! : style.color;
              ctx.fillText(wStr, 0, 0);
              ctx.restore();

              cursorX += ww + spaceW;
              wordCursor++;
            });

            ctx.restore();
          });
        } else {
          lines.forEach((line, li) => {
            const ly = -blockH * 0.5 + lineH * (li + 0.5);
            if (style.strokeWidth > 0 && style.strokeColor) {
              ctx.lineJoin = 'round';
              ctx.lineWidth = Math.max(1.5, style.strokeWidth * (compact ? 0.65 : 0.85));
              ctx.strokeStyle = style.strokeColor;
              ctx.strokeText(line, 0, ly, fw * 0.86);
            }
            if (style.gradientColors) {
              const tg = ctx.createLinearGradient(-maxLineW * 0.5, ly - basePx * 0.5, maxLineW * 0.5, ly + basePx * 0.5);
              tg.addColorStop(0, style.gradientColors[0]);
              tg.addColorStop(1, style.gradientColors[1]);
              ctx.fillStyle = tg;
            } else {
              ctx.fillStyle = style.color;
            }
            ctx.fillText(line, 0, ly, fw * 0.86);
          });
        }

        ctx.restore();
      });

      ctx.restore(); // end frame clip

      // Crisp inner viewport hairline border when letterboxed
      if (frameRadius > 0) {
        ctx.strokeStyle = 'rgba(255, 255, 255, 0.2)';
        ctx.lineWidth = 1;
        ctx.beginPath();
        ctx.roundRect(fx, fy, fw, fh, frameRadius);
        ctx.stroke();
      }

      // 9. Clean razor-thin storyboard segment bar at bottom edge (zero overlap!)
      if (showSlotProgress) {
        const barY = cssH - 5.5;
        const barX = 8;
        const barW = cssW - 16;
        for (const s of mainSlots) {
          const sx = barX + (s.startUs / totalUs) * barW;
          const sw = Math.max(3, ((s.endUs - s.startUs) / totalUs) * barW - 2);
          ctx.fillStyle = s.slotIndex === active.slotIndex ? 'rgba(255,255,255,0.34)' : 'rgba(255,255,255,0.16)';
          ctx.beginPath();
          ctx.roundRect(sx, barY, sw, 2.5, 1.5);
          ctx.fill();
          if (s.slotIndex === active.slotIndex) {
            ctx.fillStyle = '#389BFF';
            ctx.beginPath();
            ctx.roundRect(sx, barY, Math.max(2, sw * slotProg), 2.5, 1.5);
            ctx.fill();
          } else if (s.slotIndex < active.slotIndex) {
            ctx.fillStyle = 'rgba(56, 155, 255, 0.72)';
            ctx.beginPath();
            ctx.roundRect(sx, barY, sw, 2.5, 1.5);
            ctx.fill();
          }
        }
      }

      ctx.restore();
      onTimeUpdateRef.current?.(curUs, totalUs, active.slotIndex);
    };

    if (isControlled) {
      renderFrame(controlledTimeUs!);
      return;
    }

    const reducedMotion =
      typeof window !== 'undefined' &&
      window.matchMedia &&
      window.matchMedia('(prefers-reduced-motion: reduce)').matches;

    if (!playing || reducedMotion) {
      // Pick a hero frame where the opening text is cleanly visible on screen
      const firstText = template.texts[0];
      const heroUs = firstText
        ? Math.min(storyboard.totalUs - 100_000, firstText.startUs + Math.min(firstText.durationUs * 0.42, 650_000))
        : Math.min(storyboard.totalUs * 0.18, 600_000);
      renderFrame(Math.max(0, heroUs));
      return;
    }

    let raf = 0;
    const t0 = performance.now();
    const tick = (now: number) => {
      const elapsedUs = Math.round((now - t0) * 1000);
      renderFrame(elapsedUs);
      raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, [
    storyboard,
    template,
    hostSize.w,
    hostSize.h,
    playing,
    compact,
    fillMode,
    controlledTimeUs,
    isControlled,
    textOverrides,
    slotImageUrls,
    showSlotProgress,
    imgRevision,
  ]);

  return (
    <div
      ref={hostRef}
      onMouseEnter={() => setLocalHover(true)}
      onMouseLeave={() => setLocalHover(false)}
      style={{
        height,
        minHeight: height,
        width: '100%',
        flexShrink: 0,
        position: 'relative',
        overflow: 'hidden',
        background: '#090b10',
      }}
    >
      <canvas
        ref={canvasRef}
        style={{
          width: '100%',
          height: '100%',
          display: 'block',
        }}
      />
      {showPlayHint && !playing && !isControlled && (
        <div
          style={{
            position: 'absolute',
            right: 8,
            bottom: showSlotProgress ? 11 : 8,
            pointerEvents: 'none',
            transition: 'opacity 0.18s ease',
          }}
        >
          <div
            style={{
              width: compact ? 24 : 30,
              height: compact ? 24 : 30,
              borderRadius: 999,
              background: 'rgba(8, 10, 16, 0.76)',
              backdropFilter: 'blur(8px)',
              border: '1px solid rgba(255, 255, 255, 0.24)',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
              color: '#ffffff',
              boxShadow: '0 4px 12px rgba(0,0,0,0.45)',
            }}
          >
            <Play size={compact ? 10 : 12} fill="#ffffff" style={{ marginLeft: 1.5 }} />
          </div>
        </div>
      )}
    </div>
  );
};
