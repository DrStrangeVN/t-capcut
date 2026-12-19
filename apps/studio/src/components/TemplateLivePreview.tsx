import React, { useEffect, useMemo, useRef, useState } from 'react';
import { US_PER_SEC } from '@t-capcut/schema';
import type { VideoTemplatePreset } from '@t-capcut/presets';

function guessTextY(presetId: string, karaoke?: boolean): number {
  const id = presetId.toLowerCase();
  if (karaoke || id.includes('karaoke') || id.includes('sub') || id.includes('lower') || id.includes('caption')) return 0.28;
  if (id.includes('badge') || id.includes('top') || id.includes('tag')) return -0.32;
  return 0;
}

interface TemplateLivePreviewProps {
  template: VideoTemplatePreset;
  height?: number;
  autoPlay?: boolean;
  hovered?: boolean;
  compact?: boolean;
}

const SLOT_PALETTES: Array<[string, string, string]> = [
  ['#0f172a', '#0284c7', '#38bdf8'],
  ['#1e1b4b', '#7c3aed', '#f472b6'],
  ['#052e16', '#059669', '#34d399'],
  ['#451a03', '#d97706', '#fbbf24'],
  ['#18181b', '#e11d48', '#fb7185'],
  ['#083344', '#0891b2', '#67e8f9'],
];

function extractGradientColors(gradient: string): [string, string] {
  const matches = gradient.match(/#[0-9a-fA-F]{6}/g);
  if (matches && matches.length >= 2) return [matches[0]!, matches[1]!];
  if (matches && matches.length === 1) return [matches[0]!, '#0f172a'];
  return ['#0f172a', '#2563eb'];
}

export const TemplateLivePreview: React.FC<TemplateLivePreviewProps> = ({
  template,
  height = 112,
  autoPlay = false,
  hovered,
  compact = false,
}) => {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const [localHover, setLocalHover] = useState(false);
  const playing = autoPlay || (hovered ?? localHover);

  const storyboard = useMemo(() => {
    const mainSlots = template.slots.filter((s) => s.trackRole !== 'overlay');
    const slots = mainSlots.length > 0 ? mainSlots : template.slots;
    let cursorUs = 0;
    const timelineSlots = slots.map((slot, idx) => {
      const startUs = cursorUs;
      const endUs = cursorUs + Math.max(400_000, slot.durationUs);
      cursorUs = endUs;
      return { slot, idx, startUs, endUs };
    });
    const totalUs = Math.max(US_PER_SEC, cursorUs);
    const [g0, g1] = extractGradientColors(template.previewGradient);
    return { timelineSlots, totalUs, g0, g1 };
  }, [template]);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const w = 280;
    const h = Math.max(88, Math.round(height * 1.6));
    if (canvas.width !== w || canvas.height !== h) {
      canvas.width = w;
      canvas.height = h;
    }
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    const renderFrame = (timeUs: number) => {
      const { timelineSlots, totalUs, g0, g1 } = storyboard;
      const curUs = timeUs % totalUs;
      const active =
        timelineSlots.find((s) => curUs >= s.startUs && curUs < s.endUs) ?? timelineSlots[0];
      if (!active) return;

      const slotDur = Math.max(1, active.endUs - active.startUs);
      const localUs = curUs - active.startUs;
      const slotProg = localUs / slotDur;
      const bpm = Math.max(60, template.bpm || 110);
      const beatPhase = ((curUs / US_PER_SEC) * (bpm / 60)) % 1;
      const beatPulse = Math.pow(Math.max(0, 1 - beatPhase * 2.6), 2);

      // Base backdrop
      ctx.save();
      ctx.clearRect(0, 0, w, h);
      const bgGrad = ctx.createLinearGradient(0, 0, w, h);
      bgGrad.addColorStop(0, '#090b10');
      bgGrad.addColorStop(1, '#121622');
      ctx.fillStyle = bgGrad;
      ctx.fillRect(0, 0, w, h);

      // Compute aspect-accurate inner storyboard frame
      const arMap: Record<string, number> = {
        '9:16': 9 / 16,
        '16:9': 16 / 9,
        '1:1': 1,
        '4:3': 4 / 3,
        '3:4': 3 / 4,
        '2.35:1': 2.35,
      };
      const targetAr = arMap[template.aspectRatio] ?? 16 / 9;
      const maxW = w - 20;
      const maxH = h - 24;
      let fw = maxW;
      let fh = fw / targetAr;
      if (fh > maxH) {
        fh = maxH;
        fw = fh * targetAr;
      }
      const fx = (w - fw) * 0.5;
      const fy = (h - 14 - fh) * 0.5 + 3;

      // Clip to storyboard viewport
      ctx.save();
      ctx.beginPath();
      ctx.roundRect(fx, fy, fw, fh, 7);
      ctx.clip();

      const pal = SLOT_PALETTES[active.idx % SLOT_PALETTES.length]!;
      const zoom = active.slot.kenBurnsZoom ? 1 + slotProg * 0.12 : 1 + beatPulse * 0.04;
      ctx.translate(fx + fw * 0.5, fy + fh * 0.5);
      ctx.scale(zoom, zoom);
      ctx.translate(-(fx + fw * 0.5), -(fy + fh * 0.5));

      const sceneGrad = ctx.createLinearGradient(fx, fy, fx + fw, fy + fh);
      sceneGrad.addColorStop(0, active.idx === 0 ? g0 : pal[0]);
      sceneGrad.addColorStop(0.55, pal[1]);
      sceneGrad.addColorStop(1, active.idx === 0 ? g1 : pal[2]);
      ctx.fillStyle = sceneGrad;
      ctx.fillRect(fx, fy, fw, fh);

      // Subtle motion shapes (cinematic light orb + diagonal ribbon)
      const orbX = fx + fw * (0.28 + 0.44 * Math.sin(slotProg * Math.PI + active.idx));
      const orbY = fy + fh * (0.35 + 0.25 * Math.cos(slotProg * Math.PI * 1.4));
      const orb = ctx.createRadialGradient(orbX, orbY, 2, orbX, orbY, Math.max(fw, fh) * 0.48);
      orb.addColorStop(0, 'rgba(255,255,255,0.42)');
      orb.addColorStop(0.5, 'rgba(255,255,255,0.12)');
      orb.addColorStop(1, 'rgba(255,255,255,0)');
      ctx.fillStyle = orb;
      ctx.fillRect(fx, fy, fw, fh);

      // Horizon / silhouette composition lines
      ctx.fillStyle = 'rgba(0, 0, 0, 0.22)';
      ctx.beginPath();
      ctx.moveTo(fx, fy + fh);
      ctx.quadraticCurveTo(fx + fw * 0.35, fy + fh * 0.64, fx + fw, fy + fh * 0.8);
      ctx.lineTo(fx + fw, fy + fh);
      ctx.closePath();
      ctx.fill();

      // Transition flash / wipe effect at slot boundary
      if (active.slot.transitionId && localUs < 260_000) {
        const tp = 1 - localUs / 260_000;
        const tid = active.slot.transitionId;
        if (tid.includes('flash') || tid.includes('burn') || tid.includes('leak')) {
          ctx.fillStyle = `rgba(255, 255, 255, ${(tp * 0.72).toFixed(2)})`;
          ctx.fillRect(fx, fy, fw, fh);
        } else {
          ctx.fillStyle = 'rgba(0, 0, 0, 0.45)';
          ctx.fillRect(fx, fy, fw * tp, fh);
        }
      }

      // VFX subtle overlay cue
      if (active.slot.vfxId) {
        if (active.slot.vfxId.includes('glitch') || active.slot.vfxId.includes('rgb')) {
          ctx.fillStyle = 'rgba(34, 211, 238, 0.26)';
          ctx.fillRect(fx, fy + fh * 0.32, fw, 3);
          ctx.fillStyle = 'rgba(244, 63, 94, 0.26)';
          ctx.fillRect(fx, fy + fh * 0.66, fw, 2);
        }
      }

      // Timed template text overlays
      const activeText = template.texts.find(
        (tx) => curUs >= tx.startUs && curUs < tx.startUs + tx.durationUs
      );
      if (activeText) {
        const txLocal = (curUs - activeText.startUs) / Math.max(1, activeText.durationUs);
        const pop = txLocal < 0.14 ? 0.8 + (txLocal / 0.14) * 0.24 : 1;
        const textY = guessTextY(activeText.presetId, activeText.karaoke);
        ctx.save();
        ctx.translate(fx + fw * 0.5, fy + fh * (0.5 + textY * 0.42));
        ctx.scale(pop, pop);
        const label = activeText.text.slice(0, compact ? 18 : 26);
        ctx.font = `800 ${compact ? 10 : 12}px -apple-system, BlinkMacSystemFont, sans-serif`;
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        const tw = Math.min(fw - 12, ctx.measureText(label).width + 12);
        ctx.fillStyle = activeText.karaoke ? 'rgba(0, 0, 0, 0.66)' : 'rgba(10, 14, 22, 0.55)';
        ctx.beginPath();
        ctx.roundRect(-tw * 0.5, -10, tw, 20, 5);
        ctx.fill();
        ctx.fillStyle = activeText.karaoke ? '#facc15' : '#ffffff';
        ctx.fillText(label, 0, 0.5, fw - 18);
        ctx.restore();
      }

      // Slot badge inside frame
      ctx.fillStyle = 'rgba(0, 0, 0, 0.55)';
      ctx.beginPath();
      ctx.roundRect(fx + 5, fy + 5, 58, 15, 4);
      ctx.fill();
      ctx.fillStyle = '#f8fafc';
      ctx.font = '600 8.5px "SF Mono", ui-monospace, monospace';
      ctx.textAlign = 'left';
      ctx.textBaseline = 'middle';
      ctx.fillText(`S${active.idx + 1}/${timelineSlots.length} · ${(curUs / US_PER_SEC).toFixed(1)}s`, fx + 9, fy + 12.5);

      ctx.restore();

      // Viewport crisp hairline border
      ctx.strokeStyle = 'rgba(255, 255, 255, 0.18)';
      ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.roundRect(fx, fy, fw, fh, 7);
      ctx.stroke();

      // Bottom segmented storyboard timeline progress + beat pulse
      const barY = h - 9;
      const barX = 10;
      const barW = w - 20;
      for (const s of timelineSlots) {
        const sx = barX + (s.startUs / totalUs) * barW;
        const sw = Math.max(2, ((s.endUs - s.startUs) / totalUs) * barW - 2);
        ctx.fillStyle = s.idx === active.idx ? 'rgba(255,255,255,0.28)' : 'rgba(255,255,255,0.12)';
        ctx.fillRect(sx, barY, sw, 3.5);
        if (s.idx === active.idx) {
          ctx.fillStyle = '#0A84FF';
          ctx.fillRect(sx, barY, sw * slotProg, 3.5);
        } else if (s.idx < active.idx) {
          ctx.fillStyle = 'rgba(10, 132, 255, 0.65)';
          ctx.fillRect(sx, barY, sw, 3.5);
        }
      }
      ctx.restore();
    };

    const reducedMotion =
      typeof window !== 'undefined' &&
      window.matchMedia &&
      window.matchMedia('(prefers-reduced-motion: reduce)').matches;

    if (!playing || reducedMotion) {
      renderFrame(Math.min(storyboard.totalUs * 0.12, 450_000));
      return;
    }

    let raf = 0;
    const t0 = performance.now();
    const tick = (now: number) => {
      const elapsedUs = Math.round((now - t0) * 1000 * 1.25);
      renderFrame(elapsedUs);
      raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, [storyboard, template, height, playing, compact]);

  return (
    <div
      onMouseEnter={() => setLocalHover(true)}
      onMouseLeave={() => setLocalHover(false)}
      style={{
        height,
        width: '100%',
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
    </div>
  );
};
