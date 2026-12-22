import React, { useEffect, useRef, useState } from 'react';
import type {
  BuiltinLutPreset,
  ComposedTextTemplate,
  StickerPreset,
  TransitionPreset,
  VfxPreset,
} from '@t-capcut/presets';
import {
  bakeLutThumbnail,
  getCachedLutThumb,
  getReferenceSwatchCanvas,
  getReferenceSwatchVersion,
  getSecondaryReferenceSwatchCanvas,
  subscribeReferenceSwatchReady,
} from '../engine/PresetThumbnailBaker';
import { presetStickerUrl } from '../engine/api';
import { useEditorStore } from '../store/useEditorStore';

interface BakedLutThumbProps {
  kind: 'lut';
  preset: BuiltinLutPreset;
  height?: number;
  hovered?: boolean;
}

interface BakedVfxThumbProps {
  kind: 'vfx';
  preset: Pick<VfxPreset, 'id' | 'name' | 'category' | 'previewGradient' | 'shaderIndex'>;
  height?: number;
  hovered?: boolean;
}

interface BakedTransitionThumbProps {
  kind: 'transition';
  preset: TransitionPreset;
  height?: number;
  hovered?: boolean;
}

interface BakedStickerThumbProps {
  kind: 'sticker';
  preset: StickerPreset;
  height?: number;
  hovered?: boolean;
}

interface BakedTextTemplateThumbProps {
  kind: 'textTemplate';
  preset: ComposedTextTemplate;
  height?: number;
  hovered?: boolean;
}

export type BakedThumbProps =
  | BakedLutThumbProps
  | BakedVfxThumbProps
  | BakedTransitionThumbProps
  | BakedStickerThumbProps
  | BakedTextTemplateThumbProps;

let mosaicScratchCanvas: HTMLCanvasElement | null = null;
function getMosaicScratchCanvas(): HTMLCanvasElement {
  if (!mosaicScratchCanvas) {
    mosaicScratchCanvas = document.createElement('canvas');
    mosaicScratchCanvas.width = 18;
    mosaicScratchCanvas.height = 10;
  }
  return mosaicScratchCanvas;
}

function drawVfxPreviewFrame(
  ctx: CanvasRenderingContext2D,
  w: number,
  h: number,
  fx: Pick<VfxPreset, 'id' | 'category' | 'shaderIndex'>,
  t: number
): void {
  const base = getReferenceSwatchCanvas();
  ctx.save();
  ctx.clearRect(0, 0, w, h);

  const id = fx.id.toLowerCase();
  const pulse = 0.5 + 0.5 * Math.sin(t * Math.PI * 2);

  // Camera shake / zoom motion transforms
  if (id.includes('shake') || id.includes('perlin')) {
    const sx = Math.sin(t * 28) * 3.5;
    const sy = Math.cos(t * 22) * 2.5;
    ctx.drawImage(base, -4 + sx, -3 + sy, w + 8, h + 6);
  } else if (id.includes('pulse') || id.includes('zoom')) {
    const sc = 1 + pulse * 0.14;
    const nw = w * sc;
    const nh = h * sc;
    ctx.drawImage(base, (w - nw) * 0.5, (h - nh) * 0.5, nw, nh);
  } else if (id.includes('mosaic') || id.includes('pixel')) {
    ctx.imageSmoothingEnabled = false;
    const tmp = getMosaicScratchCanvas();
    tmp.getContext('2d')!.drawImage(base, 0, 0, 18, 10);
    ctx.drawImage(tmp, 0, 0, w, h);
    ctx.imageSmoothingEnabled = true;
  } else if (id.includes('blur') || id.includes('dreamy') || id.includes('tilt')) {
    ctx.filter = `blur(${(1.8 + pulse * 1.4).toFixed(1)}px)`;
    ctx.drawImage(base, 0, 0, w, h);
    ctx.filter = 'none';
    if (id.includes('tilt')) {
      ctx.save();
      ctx.beginPath();
      ctx.rect(0, h * 0.3, w, h * 0.4);
      ctx.clip();
      ctx.drawImage(base, 0, 0, w, h);
      ctx.restore();
    }
  } else {
    ctx.drawImage(base, 0, 0, w, h);
  }

  // Stylized effect overlays matching real GPU shaders
  if (id.includes('glitch') || id.includes('rgb') || id.includes('chromatic') || id.includes('prism') || id.includes('datamosh')) {
    const shift = 3 + Math.sin(t * 16) * 2.5;
    ctx.globalCompositeOperation = 'screen';
    ctx.fillStyle = 'rgba(255, 45, 95, 0.22)';
    ctx.fillRect(shift, 0, w, h);
    ctx.fillStyle = 'rgba(0, 235, 255, 0.22)';
    ctx.fillRect(-shift, 0, w, h);
    ctx.globalCompositeOperation = 'source-over';
    for (let i = 0; i < 4; i++) {
      const sy = ((i * 19 + Math.floor(t * 40)) % Math.max(12, h - 6));
      const dx = Math.sin(t * 32 + i * 3) * 8;
      ctx.drawImage(base, 0, (sy / h) * base.height, base.width, 6, dx, sy, w, 5);
    }
  } else if (id.includes('vhs') || id.includes('crt') || id.includes('scan') || id.includes('holo')) {
    ctx.fillStyle = id.includes('holo') ? 'rgba(6, 182, 212, 0.28)' : 'rgba(0, 0, 0, 0.28)';
    for (let y = 0; y < h; y += 3) {
      ctx.fillRect(0, y, w, 1);
    }
    const bandY = (t * 48) % h;
    ctx.fillStyle = 'rgba(255, 255, 255, 0.22)';
    ctx.fillRect(0, bandY, w, 4);
  } else if (id.includes('leak') || id.includes('burn') || id.includes('flare') || id.includes('halation') || id.includes('ray')) {
    const gx = w * (0.15 + 0.7 * pulse);
    const grad = ctx.createRadialGradient(gx, h * 0.45, 2, gx, h * 0.45, w * 0.55);
    grad.addColorStop(0, id.includes('flare') ? 'rgba(56, 189, 248, 0.85)' : 'rgba(255, 138, 42, 0.82)');
    grad.addColorStop(0.5, id.includes('flare') ? 'rgba(139, 92, 246, 0.35)' : 'rgba(244, 63, 94, 0.35)');
    grad.addColorStop(1, 'rgba(0, 0, 0, 0)');
    ctx.globalCompositeOperation = 'screen';
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, w, h);
    ctx.globalCompositeOperation = 'source-over';
  } else if (id.includes('neon') || id.includes('glow') || id.includes('cyber') || id.includes('body')) {
    const hue = Math.round((t * 140) % 360);
    ctx.strokeStyle = `hsla(${hue}, 95%, 62%, 0.9)`;
    ctx.lineWidth = 2;
    ctx.strokeRect(5, 5, w - 10, h - 10);
    ctx.beginPath();
    ctx.arc(w * 0.45, h * 0.5, 17 + pulse * 3, 0, Math.PI * 2);
    ctx.stroke();
  } else if (id.includes('thermal') || id.includes('duotone') || id.includes('night')) {
    ctx.globalCompositeOperation = 'color';
    ctx.fillStyle = id.includes('night') ? '#10b981' : id.includes('thermal') ? '#f97316' : '#06b6d4';
    ctx.fillRect(0, 0, w, h);
    ctx.globalCompositeOperation = 'source-over';
  } else if (id.includes('speed_lines') || id.includes('kaleidoscope')) {
    ctx.strokeStyle = 'rgba(255,255,255,0.65)';
    ctx.lineWidth = 1;
    for (let i = 0; i < 12; i++) {
      const ang = (i / 12) * Math.PI * 2 + t * 2;
      ctx.beginPath();
      ctx.moveTo(w * 0.5 + Math.cos(ang) * 16, h * 0.5 + Math.sin(ang) * 10);
      ctx.lineTo(w * 0.5 + Math.cos(ang) * w * 0.65, h * 0.5 + Math.sin(ang) * h * 0.65);
      ctx.stroke();
    }
  } else if (id.includes('polaroid')) {
    ctx.strokeStyle = '#f5f0e1';
    ctx.lineWidth = 6;
    ctx.strokeRect(3, 3, w - 6, h - 6);
  } else if (id.includes('grain') || id.includes('flicker') || id.includes('film')) {
    ctx.fillStyle = `rgba(255, 240, 210, ${(0.06 + pulse * 0.08).toFixed(2)})`;
    ctx.fillRect(0, 0, w, h);
  }
  ctx.restore();
}

function drawTransitionPreviewFrame(
  ctx: CanvasRenderingContext2D,
  w: number,
  h: number,
  tr: TransitionPreset,
  p: number
): void {
  const e = p * p * (3 - 2 * p);
  const swatchA = getReferenceSwatchCanvas();
  const swatchB = getSecondaryReferenceSwatchCanvas();
  const drawSceneA = (ox = 0, oy = 0, sc = 1, alpha = 1) => {
    ctx.save();
    ctx.globalAlpha = alpha;
    ctx.translate(w * 0.5 + ox, h * 0.5 + oy);
    ctx.scale(sc, sc);
    ctx.drawImage(swatchA, -w * 0.5, -h * 0.5, w, h);
    ctx.fillStyle = 'rgba(0,0,0,0.48)';
    ctx.beginPath();
    ctx.roundRect(-w * 0.5 + 5, h * 0.5 - 16, 16, 12, 3);
    ctx.fill();
    ctx.fillStyle = '#ffffff';
    ctx.font = '700 8px -apple-system, sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText('A', -w * 0.5 + 13, h * 0.5 - 10);
    ctx.restore();
  };
  const drawSceneB = (ox = 0, oy = 0, sc = 1, alpha = 1) => {
    ctx.save();
    ctx.globalAlpha = alpha;
    ctx.translate(w * 0.5 + ox, h * 0.5 + oy);
    ctx.scale(sc, sc);
    ctx.drawImage(swatchB, -w * 0.5, -h * 0.5, w, h);
    ctx.fillStyle = 'rgba(10,132,255,0.82)';
    ctx.beginPath();
    ctx.roundRect(w * 0.5 - 21, h * 0.5 - 16, 16, 12, 3);
    ctx.fill();
    ctx.fillStyle = '#ffffff';
    ctx.font = '700 8px -apple-system, sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText('B', w * 0.5 - 13, h * 0.5 - 10);
    ctx.restore();
  };

  ctx.save();
  ctx.clearRect(0, 0, w, h);
  const id = tr.id.toLowerCase();

  if (id.includes('whip_left') || id.includes('slide_left') || id.includes('cube')) {
    drawSceneA(-e * w, 0);
    drawSceneB((1 - e) * w, 0);
  } else if (id.includes('whip_right') || id.includes('slide_right')) {
    drawSceneA(e * w, 0);
    drawSceneB(-(1 - e) * w, 0);
  } else if (id.includes('whip_up')) {
    drawSceneA(0, -e * h);
    drawSceneB(0, (1 - e) * h);
  } else if (id.includes('whip_down')) {
    drawSceneA(0, e * h);
    drawSceneB(0, -(1 - e) * h);
  } else if (id.includes('zoom_in') || id.includes('whip_zoom')) {
    drawSceneA(0, 0, 1 + e * 0.8, 1 - e);
    drawSceneB(0, 0, 0.55 + e * 0.45, e);
  } else if (id.includes('zoom_out')) {
    drawSceneA(0, 0, 1 - e * 0.45, 1 - e);
    drawSceneB(0, 0, 1.5 - e * 0.5, e);
  } else if (id.includes('iris') || id.includes('circle')) {
    drawSceneA();
    ctx.save();
    ctx.beginPath();
    ctx.arc(w * 0.5, h * 0.5, e * Math.hypot(w, h) * 0.6, 0, Math.PI * 2);
    ctx.clip();
    drawSceneB();
    ctx.restore();
  } else if (id.includes('wipe') || id.includes('slash') || id.includes('peel') || id.includes('curtain')) {
    drawSceneA();
    ctx.save();
    ctx.beginPath();
    ctx.rect(0, 0, e * w, h);
    ctx.clip();
    drawSceneB();
    ctx.restore();
    ctx.fillStyle = 'rgba(255,255,255,0.75)';
    ctx.fillRect(e * w - 1, 0, 2, h);
  } else if (id.includes('flash') || id.includes('burn') || id.includes('leak')) {
    if (p < 0.5) drawSceneA();
    else drawSceneB();
    const peak = Math.sin(p * Math.PI);
    ctx.fillStyle = id.includes('burn')
      ? `rgba(255, 115, 25, ${(peak * 0.85).toFixed(2)})`
      : `rgba(255, 255, 255, ${(peak * 0.9).toFixed(2)})`;
    ctx.fillRect(0, 0, w, h);
  } else if (id.includes('flip')) {
    const sx = Math.max(0.05, Math.abs(Math.cos(e * Math.PI)));
    ctx.translate(w * 0.5, 0);
    ctx.scale(sx, 1);
    ctx.translate(-w * 0.5, 0);
    if (e < 0.5) drawSceneA();
    else drawSceneB();
  } else {
    drawSceneA(0, 0, 1, 1);
    drawSceneB(0, 0, 1, e);
  }
  ctx.restore();
}

function drawStickerPreviewFrame(
  ctx: CanvasRenderingContext2D,
  w: number,
  h: number,
  stk: StickerPreset,
  t: number
): void {
  ctx.save();
  ctx.clearRect(0, 0, w, h);
  const bg = ctx.createLinearGradient(0, 0, w, h);
  bg.addColorStop(0, '#0f1420');
  bg.addColorStop(1, '#1b2234');
  ctx.fillStyle = bg;
  ctx.fillRect(0, 0, w, h);

  if (stk.particleType) {
    for (let i = 0; i < 14; i++) {
      const seed = i * 37.17;
      const px = ((seed * 13 + t * (stk.particleType === 'rain' ? 35 : 14)) % (w + 8)) - 4;
      const py = ((seed * 7 + t * 34) % (h + 8)) - 4;
      ctx.fillStyle = i % 2 === 0 ? stk.primaryColor : stk.secondaryColor;
      ctx.globalAlpha = 0.78;
      if (stk.particleType === 'rain') {
        ctx.fillRect(px, py, 1.5, 7);
      } else if (stk.particleType === 'bokeh') {
        ctx.beginPath();
        ctx.arc(px, py, 3.5 + (i % 4), 0, Math.PI * 2);
        ctx.fill();
      } else {
        ctx.beginPath();
        ctx.arc(px, py, 2 + (i % 3), 0, Math.PI * 2);
        ctx.fill();
      }
    }
    ctx.globalAlpha = 1;
  } else {
    const bounce = 1 + Math.sin(t * Math.PI * 4) * 0.08;
    ctx.translate(w * 0.5, h * 0.5);
    ctx.scale(bounce, bounce);
    ctx.fillStyle = stk.primaryColor;
    ctx.strokeStyle = stk.secondaryColor;
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.roundRect(-38, -14, 76, 28, 9);
    ctx.fill();
    ctx.stroke();
    ctx.fillStyle = '#ffffff';
    ctx.font = '700 10px -apple-system, sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText((stk.label || stk.name).slice(0, 12), 0, 0.5);
  }
  ctx.restore();
}

function drawTextTemplatePreviewFrame(
  ctx: CanvasRenderingContext2D,
  w: number,
  h: number,
  tpl: ComposedTextTemplate,
  t: number
): void {
  ctx.save();
  ctx.clearRect(0, 0, w, h);
  ctx.fillStyle = '#0d111a';
  ctx.fillRect(0, 0, w, h);

  const slide = Math.min(1, t * 2.2);
  const ease = 1 - Math.pow(1 - slide, 3);
  const dy = (1 - ease) * 8;

  ctx.globalAlpha = ease;
  const st = tpl.style ?? {};
  const accent = tpl.accentBarColor || st.glowColor || '#0A84FF';

  if (tpl.accentBarColor) {
    ctx.fillStyle = tpl.accentBarColor;
    ctx.fillRect(10, 10 + dy, 3, h - 20);
  }
  if (st.bubbleStyle && st.bubbleStyle !== 'none') {
    ctx.fillStyle = st.backgroundColor && st.backgroundColor !== 'rgba(0,0,0,0)' ? st.backgroundColor : 'rgba(255,255,255,0.09)';
    ctx.strokeStyle = accent;
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.roundRect(8, 7 + dy, w - 16, h - 14, 8);
    ctx.fill();
    ctx.stroke();
  }

  ctx.textAlign = tpl.accentBarColor ? 'left' : 'center';
  const tx = tpl.accentBarColor ? 19 : w * 0.5;
  if (st.gradientColors && st.gradientColors.length === 2) {
    const grad = ctx.createLinearGradient(14, 0, w - 14, 0);
    grad.addColorStop(0, st.gradientColors[0]);
    grad.addColorStop(1, st.gradientColors[1]);
    ctx.fillStyle = grad;
  } else {
    ctx.fillStyle = st.color || '#FFFFFF';
  }
  ctx.font = '800 12px -apple-system, sans-serif';
  ctx.fillText(tpl.titleText.slice(0, 20), tx, h * 0.44 + dy, w - 26);

  if (tpl.subtitleText) {
    ctx.fillStyle = 'rgba(226, 232, 240, 0.78)';
    ctx.font = '500 9.5px -apple-system, sans-serif';
    ctx.fillText(tpl.subtitleText.slice(0, 28), tx, h * 0.73 + dy, w - 26);
  }
  ctx.restore();
}

export const BakedThumb: React.FC<BakedThumbProps> = (props) => {
  const height = props.height ?? 52;
  const hostRef = useRef<HTMLDivElement | null>(null);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const [isVisible, setIsVisible] = useState(false);
  const [localHover, setLocalHover] = useState(false);
  const loadedLuts = useEditorStore((s) => s.loadedLuts);

  const lutId = props.kind === 'lut' ? props.preset.id : '';
  const presetId = props.preset.id;
  const propsRef = useRef<BakedThumbProps>(props);
  propsRef.current = props;
  const [bakedUrl, setBakedUrl] = useState<string | null>(() => (lutId ? getCachedLutThumb(lutId) : null));
  const [swatchVer, setSwatchVer] = useState<number>(() => getReferenceSwatchVersion());
  const activeHover = props.hovered ?? localHover;

  useEffect(() => {
    return subscribeReferenceSwatchReady(() => {
      setSwatchVer(getReferenceSwatchVersion());
    });
  }, []);

  // Lazy visibility detection via IntersectionObserver
  useEffect(() => {
    const el = hostRef.current;
    if (!el || typeof IntersectionObserver === 'undefined') {
      setIsVisible(true);
      return;
    }
    const io = new IntersectionObserver(
      (entries) => {
        if (entries.some((e) => e.isIntersecting)) {
          setIsVisible(true);
          io.disconnect();
        }
      },
      { rootMargin: '80px' }
    );
    io.observe(el);
    return () => io.disconnect();
  }, []);

  // Bake real 3D .cube LUT thumbnail once visible (and re-bake once real reference photo loads)
  useEffect(() => {
    if (props.kind !== 'lut' || !isVisible) return;
    const cached = getCachedLutThumb(props.preset.id);
    if (cached) {
      setBakedUrl(cached);
      return;
    }
    let alive = true;
    const pre = loadedLuts[props.preset.id];
    void bakeLutThumbnail(
      props.preset.id,
      pre ? { size: pre.size, data: pre.data } : undefined
    ).then((url) => {
      if (alive && url) setBakedUrl(url);
    });
    return () => {
      alive = false;
    };
  }, [props.kind, lutId, isVisible, swatchVer, loadedLuts]);

  // Procedural + hover-animated canvas preview for VFX, Transitions, Stickers, Composed Text Templates
  const isImageSticker = props.kind === 'sticker' && Boolean(props.preset.imageFilename);
  useEffect(() => {
    if (props.kind === 'lut' || isImageSticker || !isVisible) return;
    const canvas = canvasRef.current;
    if (!canvas) return;
    const w = 136;
    const h = Math.max(40, height);
    if (canvas.width !== w || canvas.height !== h) {
      canvas.width = w;
      canvas.height = h;
    }
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    const renderAt = (t: number) => {
      const cur = propsRef.current;
      if (cur.kind === 'vfx') {
        drawVfxPreviewFrame(ctx, w, h, cur.preset, t);
      } else if (cur.kind === 'transition') {
        drawTransitionPreviewFrame(ctx, w, h, cur.preset, t % 1);
      } else if (cur.kind === 'sticker') {
        drawStickerPreviewFrame(ctx, w, h, cur.preset, t);
      } else if (cur.kind === 'textTemplate') {
        drawTextTemplatePreviewFrame(ctx, w, h, cur.preset, t);
      }
    };

    if (!activeHover) {
      renderAt(props.kind === 'transition' ? 0.48 : 0.65);
      return;
    }

    let raf = 0;
    const t0 = performance.now();
    const loop = (now: number) => {
      const elapsedSec = (now - t0) / 1000;
      renderAt(props.kind === 'transition' ? (elapsedSec * 0.85) % 1 : elapsedSec);
      raf = requestAnimationFrame(loop);
    };
    raf = requestAnimationFrame(loop);
    return () => cancelAnimationFrame(raf);
  }, [props.kind, presetId, height, isVisible, activeHover, swatchVer]);

  if (props.kind === 'lut') {
    return (
      <div
        ref={hostRef}
        style={{
          height,
          width: '100%',
          position: 'relative',
          overflow: 'hidden',
          background: props.preset.previewGradient,
        }}
      >
        {bakedUrl && (
          <img
            src={bakedUrl}
            alt={props.preset.title}
            draggable={false}
            style={{
              position: 'absolute',
              inset: 0,
              width: '100%',
              height: '100%',
              objectFit: 'cover',
              display: 'block',
            }}
          />
        )}
      </div>
    );
  }

  if (props.kind === 'sticker' && props.preset.imageFilename) {
    return (
      <div
        ref={hostRef}
        onMouseEnter={() => setLocalHover(true)}
        onMouseLeave={() => setLocalHover(false)}
        style={{
          height,
          width: '100%',
          position: 'relative',
          overflow: 'hidden',
          background: 'rgba(13, 17, 26, 0.92)',
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'center',
          padding: 4,
        }}
      >
        <img
          src={presetStickerUrl(props.preset.imageFilename)}
          alt={props.preset.name}
          loading="lazy"
          draggable={false}
          style={{
            maxWidth: '100%',
            maxHeight: '100%',
            objectFit: 'contain',
            transform: activeHover ? 'scale(1.08)' : 'scale(1)',
            transition: 'transform 0.16s ease',
          }}
        />
      </div>
    );
  }

  return (
    <div
      ref={hostRef}
      onMouseEnter={() => setLocalHover(true)}
      onMouseLeave={() => setLocalHover(false)}
      style={{
        height,
        width: '100%',
        position: 'relative',
        overflow: 'hidden',
        background: '#0d111a',
      }}
    >
      <canvas
        ref={canvasRef}
        style={{
          width: '100%',
          height: '100%',
          display: 'block',
          objectFit: 'cover',
        }}
      />
    </div>
  );
};
