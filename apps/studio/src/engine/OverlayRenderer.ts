import {
  getClipPropertyAtTime,
  US_PER_SEC,
  type Clip,
  type Microseconds,
  type StickerState,
  type TextStyleState,
} from '@t-capcut/schema';
import {
  getAnimatedStickerFrame,
  preloadAnimatedStickers,
  subscribeAnimatedStickerReady,
} from './AnimatedImageCache';
import { preloadLottieEngine, renderLottieFrameToCanvas, subscribeLottieReady } from './LottieCache';
import { presetStickerUrl } from './api';
import { drawMotionClip2D } from './MotionRenderer';
import { collectFontLoadSpecsForClips, preloadTextFontsForClips } from './overlayPreloadHelpers';

export { collectFontLoadSpecsForClips, preloadTextFontsForClips };

const overlayAssetReadyListeners = new Set<() => void>();

function notifyOverlayAssetReady(): void {
  for (const cb of overlayAssetReadyListeners) {
    try {
      cb();
    } catch {
      // ignore listener errors
    }
  }
}

/**
 * Subscribes to asynchronous readiness of overlay assets (decoded animated GIF/WebP stickers,
 * loaded static sticker images, lazy Lottie player, and lazy `@font-face` rules) so paused
 * viewports repaint immediately once assets finish decoding.
 */
export function subscribeOverlayAssetReady(listener: () => void): () => void {
  overlayAssetReadyListeners.add(listener);
  const unsubAnim = subscribeAnimatedStickerReady(listener);
  const unsubLottie = subscribeLottieReady(listener);
  const onFontsDone = () => listener();
  const fontsObj = typeof document !== 'undefined' ? document.fonts : undefined;
  fontsObj?.addEventListener?.('loadingdone', onFontsDone);
  return () => {
    overlayAssetReadyListeners.delete(listener);
    unsubAnim();
    unsubLottie();
    fontsObj?.removeEventListener?.('loadingdone', onFontsDone);
  };
}

function waitForStaticStickerImage(fn: string): Promise<void> {
  return new Promise<void>((res) => {
    const img = getCachedStickerImage(fn);
    if (img) {
      res();
      return;
    }
    const el = stickerImageCache.get(fn);
    // If element does not exist OR already finished (including prior error where complete=true, naturalWidth=0), resolve immediately so preload never deadlocks!
    if (!el || el.complete) {
      res();
      return;
    }
    el.addEventListener('load', () => res(), { once: true });
    el.addEventListener('error', () => res(), { once: true });
  });
}

export async function preloadOverlaysForClips(clips: Clip[]): Promise<void> {
  const gifNames: string[] = [];
  const staticNames: string[] = [];
  let hasLottie = false;
  for (const c of clips) {
    if (c.kind === 'sticker' && c.sticker) {
      if (c.sticker.lottieJson) hasLottie = true;
      if (c.sticker.imageFilename) {
        if (/\.(gif|webp)$/i.test(c.sticker.imageFilename)) gifNames.push(c.sticker.imageFilename);
        else staticNames.push(c.sticker.imageFilename);
      }
    }
  }
  const tasks: Array<Promise<unknown>> = [];
  if (gifNames.length > 0) {
    tasks.push(
      preloadAnimatedStickers(gifNames).then(async () => {
        // Single-frame static .gif/.webp stickers (or WebP without ImageDecoder) fall back to HTMLImageElement:
        // preload them before Frame 0 so WYSIWYG export never paints a placeholder rectangle!
        const fallbackStatic = Array.from(new Set(gifNames)).filter((fn) => !getAnimatedStickerFrame(fn, 0));
        if (fallbackStatic.length > 0) {
          await Promise.all(fallbackStatic.map((fn) => waitForStaticStickerImage(fn)));
        }
      })
    );
  }
  if (hasLottie) tasks.push(preloadLottieEngine());
  for (const fn of staticNames) {
    tasks.push(waitForStaticStickerImage(fn));
  }
  tasks.push(preloadTextFontsForClips(clips, typeof document !== 'undefined' ? document.fonts : null));
  await Promise.all(tasks);
}

const stickerImageCache = new Map<string, HTMLImageElement>();
function getCachedStickerImage(filename: string): HTMLImageElement | null {
  if (typeof Image === 'undefined') return null;
  let img = stickerImageCache.get(filename);
  if (!img) {
    img = new Image();
    img.crossOrigin = 'anonymous';
    img.addEventListener('load', () => notifyOverlayAssetReady(), { once: true });
    img.src = presetStickerUrl(filename);
    stickerImageCache.set(filename, img);
  }
  return img.complete && img.naturalWidth > 0 ? img : null;
}

function clamp01(v: number): number {
  return Math.max(0, Math.min(1, v));
}

function easeOutBack(t: number): number {
  const c1 = 1.70158;
  const c3 = c1 + 1;
  return 1 + c3 * Math.pow(t - 1, 3) + c1 * Math.pow(t - 1, 2);
}

function easeOutCubic(t: number): number {
  return 1 - Math.pow(1 - clamp01(t), 3);
}

function hash01(seed: number): number {
  const x = Math.sin(seed * 12.9898 + 78.233) * 43758.5453;
  return x - Math.floor(x);
}

function computeClipAnimation(
  localUs: Microseconds,
  durationUs: Microseconds,
  animIn: TextStyleState['animationIn'] | undefined,
  animOut: TextStyleState['animationOut'] | undefined,
  animLoop: TextStyleState['animationLoop'] | undefined,
  w: number,
  h: number
): { alpha: number; dx: number; dy: number; scale: number; rotRad: number; typeFrac: number; blurPx: number; glitchPx: number } {
  const inDurUs = Math.min(420_000, durationUs * 0.35);
  const outDurUs = Math.min(350_000, durationUs * 0.25);
  const pIn = inDurUs > 0 ? clamp01(localUs / inDurUs) : 1;
  const remUs = durationUs - localUs;
  const pOut = outDurUs > 0 && remUs < outDurUs ? clamp01(remUs / outDurUs) : 1;
  const tSec = localUs / US_PER_SEC;

  let alpha = 1;
  let dx = 0;
  let dy = 0;
  let scale = 1;
  let rotRad = 0;
  let typeFrac = 1;
  let blurPx = 0;
  let glitchPx = 0;

  if (animIn && animIn !== 'none' && pIn < 1) {
    const e = easeOutCubic(pIn);
    if (animIn === 'fade') alpha *= e;
    else if (animIn === 'pop') {
      alpha *= clamp01(pIn * 2.5);
      scale *= Math.max(0.05, easeOutBack(pIn));
    } else if (animIn === 'zoom-slam') {
      alpha *= 0.35 + 0.65 * clamp01(pIn * 3);
      scale *= 1.45 - 0.45 * easeOutCubic(pIn);
    } else if (animIn === 'slide-up') {
      alpha *= e;
      dy += (1 - e) * h * 0.06;
    } else if (animIn === 'slide-down') {
      alpha *= e;
      dy -= (1 - e) * h * 0.06;
    } else if (animIn === 'slide-left') {
      alpha *= e;
      dx += (1 - e) * w * 0.1;
    } else if (animIn === 'slide-right') {
      alpha *= e;
      dx -= (1 - e) * w * 0.1;
    } else if (animIn === 'typewriter') {
      typeFrac = pIn;
    } else if (animIn === 'blur-in') {
      alpha *= e;
      blurPx = (1 - e) * 14;
      scale *= 1.08 - 0.08 * e;
    } else if (animIn === 'glitch') {
      glitchPx = (1 - pIn) * 18 * Math.sin(pIn * 45);
      alpha *= pIn > 0.15 ? 1 : 0.4;
    }
  }

  if (animOut && animOut !== 'none' && pOut < 1) {
    const e = easeOutCubic(pOut);
    if (animOut === 'fade') alpha *= e;
    else if (animOut === 'pop' || animOut === 'zoom-out') {
      alpha *= e;
      scale *= e;
    } else if (animOut === 'slide-down') {
      alpha *= e;
      dy += (1 - e) * h * 0.05;
    }
  }

  if (animLoop && animLoop !== 'none') {
    if (animLoop === 'pulse') scale *= 1 + Math.sin(tSec * 5.2) * 0.055;
    else if (animLoop === 'float' || animLoop === 'wave') dy += Math.sin(tSec * 2.6) * h * 0.008;
    else if (animLoop === 'shake') {
      dx += Math.sin(tSec * 14) * w * 0.004;
      rotRad += Math.sin(tSec * 9.5) * 0.03;
    } else if (animLoop === 'neon-flicker') alpha *= 0.85 + 0.15 * Math.sin(tSec * 27 + Math.sin(tSec * 7));
  }

  return { alpha, dx, dy, scale, rotRad, typeFrac, blurPx, glitchPx };
}

const POWER_KEYWORD_RE =
  /^(\d+[%x×kKmMbB]?|\$\d+|\d+k|bí|mật|ngay|miễn|phí|cảnh|báo|top|sai|lầm|thật|pro|hack|viral|free|secret|best|fast|money|tiền|giàu|triệu|tỷ|ai|tăng|gấp)[.,!?…]*$/i;

function pickContextualEmoji(word: string): string | null {
  const clean = word.trim().toLowerCase().replace(/[.,!?…]+$/g, '');
  if (!clean) return null;
  if (/^(tiền|money|\$|triệu|tỷ|giàu|sale|giảm|free|miễn)/.test(clean)) return '💰';
  if (/^(cháy|viral|hot|top|đỉnh|bùng|nổ|sốc)/.test(clean)) return '🔥';
  if (/^(bí|mật|secret|mẹo|tip|hack|ý|tưởng|ai)/.test(clean)) return '💡';
  if (/^(nhanh|ngay|tốc|fast|tăng|gấp|scale|x\d|5x|10x)/.test(clean)) return '⚡';
  if (/^(cảnh|báo|sai|lầm|đừng|stop|dừng|tránh)/.test(clean)) return '⚠️';
  if (/^(mục|tiêu|chốt|kết|quả|100%|thật|chính)/.test(clean)) return '🎯';
  if (/^(bay|lên|phóng|ship|ra|mắt|launch|pro)/.test(clean)) return '🚀';
  return null;
}

function springWordScale(elapsedUs: number, peakBoost: number, baseActiveScale: number): number {
  const p = clamp01(elapsedUs / 150_000);
  if (p >= 1) return baseActiveScale;
  // Damped spring overshoot on word attack (pops cleanly then settles)
  const wave = Math.sin(p * Math.PI) * Math.exp(-p * 1.45);
  return baseActiveScale + peakBoost * wave;
}

export function drawTextOverlay2D(
  ctx: CanvasRenderingContext2D,
  clip: Clip,
  playheadUs: Microseconds,
  w: number,
  h: number,
  isSelected = false
): void {
  const t = clip.text;
  if (!t) return;
  const localUs = playheadUs - clip.timelineStartUs;
  const anim = computeClipAnimation(
    localUs,
    clip.durationUs,
    t.animationIn,
    t.animationOut,
    t.animationLoop,
    w,
    h
  );

  const x = (0.5 + getClipPropertyAtTime(clip, 'x', localUs) * 0.5) * w + anim.dx + anim.glitchPx;
  const y = (0.5 + getClipPropertyAtTime(clip, 'y', localUs) * 0.5) * h + anim.dy;
  const scaleX = getClipPropertyAtTime(clip, 'scaleX', localUs) * anim.scale;
  const scaleY = getClipPropertyAtTime(clip, 'scaleY', localUs) * anim.scale;
  const opacity = getClipPropertyAtTime(clip, 'opacity', localUs) * anim.alpha;
  const rot = (getClipPropertyAtTime(clip, 'rotation', localUs) * Math.PI) / 180 + anim.rotRad;

  ctx.save();
  ctx.globalAlpha = clamp01(opacity);
  ctx.translate(x, y);
  ctx.rotate(rot);
  ctx.scale(scaleX, scaleY);
  if (anim.blurPx > 0.5) {
    ctx.filter = `blur(${anim.blurPx.toFixed(1)}px)`;
  }

  const baseScale = Math.min(w, h) / 1080;
  const fontSize = Math.max(16, Math.round(t.fontSize * baseScale * 1.12));
  ctx.font = `${t.italic ? 'italic ' : ''}${t.fontWeight} ${fontSize}px ${t.fontFamily}`;
  ctx.textBaseline = 'middle';
  ctx.lineJoin = 'round';
  ctx.miterLimit = 2;

  const rawWords = t.karaokeEnabled && t.words && t.words.length > 0 ? t.words : null;
  const isClipLocalWords =
    Boolean(rawWords && rawWords.length > 0) &&
    clip.timelineStartUs > 50_000 &&
    rawWords![rawWords!.length - 1]!.endUs <= clip.durationUs + 150_000 &&
    rawWords![0]!.startUs < clip.timelineStartUs - 50_000;
  const wordTimeOffsetUs = isClipLocalWords ? clip.timelineStartUs : 0;
  const words = rawWords;
  const preset = t.karaokePreset || 'classic-pill';
  const padX = Math.max(10, (t.backgroundPadding || 12) * baseScale * 1.2);
  const padY = Math.max(6, (t.backgroundPadding || 12) * baseScale * 0.75);
  const hasBg = Boolean(t.backgroundColor && !t.backgroundColor.endsWith(', 0)') && t.backgroundColor !== 'transparent');
  const hasBubble = Boolean(t.bubbleStyle && t.bubbleStyle !== 'none');
  const maxContentW = w * 0.86;
  const lineH = fontSize * (t.lineHeight || 1.28);

  if (t.glowColor) {
    ctx.shadowColor = t.glowColor;
    ctx.shadowBlur = Math.max(14, (t.shadowBlur || 16) * baseScale);
    ctx.shadowOffsetY = 0;
  } else if (t.shadowBlur > 0) {
    ctx.shadowColor = t.shadowColor || 'rgba(0,0,0,0.7)';
    ctx.shadowBlur = t.shadowBlur * baseScale;
    ctx.shadowOffsetY = t.shadowOffsetY * baseScale;
  } else if (!hasBg && !hasBubble) {
    // Automatic high-contrast drop shadow so unboxed/karaoke titles pop cleanly over bright skies & products
    ctx.shadowColor = 'rgba(0, 0, 0, 0.86)';
    ctx.shadowBlur = Math.max(10, 14 * baseScale);
    ctx.shadowOffsetY = Math.max(2, 3.5 * baseScale);
  }

  if (words) {
    const strokeGap = t.strokeWidth > 0 ? t.strokeWidth * baseScale * 1.05 : 0;
    const pillGap = preset === 'classic-pill' || preset === 'word-highlight' ? 14 * baseScale : 0;
    const popGap = preset === 'hormozi-pop' || preset === 'pop-bounce' || preset === 'comic-punch' ? fontSize * 0.14 : 0;
    const spaceW = Math.max(ctx.measureText(' ').width * 1.45, fontSize * 0.3) + strokeGap + pillGap + popGap;
    const karaokeLineH = Math.max(lineH, fontSize * 1.32);
    // Wrap karaoke words cleanly into multi-line rows within maxContentW
    const rows: Array<Array<{ word: (typeof words)[number]; width: number }>> = [];
    let curRow: Array<{ word: (typeof words)[number]; width: number }> = [];
    let curRowW = 0;
    for (const wd of words) {
      const ww = ctx.measureText(wd.text).width;
      const nextW = curRow.length === 0 ? ww : curRowW + spaceW + ww;
      if (curRow.length > 0 && nextW > maxContentW) {
        rows.push(curRow);
        curRow = [{ word: wd, width: ww }];
        curRowW = ww;
      } else {
        curRow.push({ word: wd, width: ww });
        curRowW = nextW;
      }
    }
    if (curRow.length > 0) rows.push(curRow);

    const rowWidths = rows.map((r) => r.reduce((s, x) => s + x.width, 0) + spaceW * Math.max(0, r.length - 1));
    const maxRowW = Math.max(...rowWidths, 40);
    const boxW = maxRowW + padX * 2;
    const boxH = rows.length * karaokeLineH + padY * 2;

    if (hasBg || preset === 'liquid-glass') {
      ctx.save();
      ctx.fillStyle = preset === 'liquid-glass' ? 'rgba(15, 23, 42, 0.56)' : t.backgroundColor;
      ctx.beginPath();
      ctx.roundRect(-boxW * 0.5, -boxH * 0.5, boxW, boxH, Math.max(8, t.backgroundRadius * baseScale));
      ctx.fill();
      if (preset === 'liquid-glass') {
        ctx.strokeStyle = 'rgba(255,255,255,0.28)';
        ctx.lineWidth = Math.max(1.5, 2 * baseScale);
        ctx.stroke();
      }
      ctx.restore();
    }

    const startY = -((rows.length - 1) * karaokeLineH) * 0.5;
    rows.forEach((row, ri) => {
      const rw = rowWidths[ri]!;
      const ry = startY + ri * karaokeLineH;
      let cursorX = -rw * 0.5;

      row.forEach(({ word: wd, width: wordW }) => {
        const wStart = wd.startUs + wordTimeOffsetUs;
        const wEnd = wd.endUs + wordTimeOffsetUs;
        const active = playheadUs >= wStart && playheadUs <= wEnd;
        const past = playheadUs > wEnd;
        const cx = cursorX + wordW * 0.5;

        ctx.save();
        ctx.translate(cx, ry);

        if (active && (preset === 'classic-pill' || preset === 'word-highlight')) {
          ctx.save();
          ctx.shadowBlur = 0;
          ctx.fillStyle = t.karaokeActiveColor || '#06B6D4';
          ctx.beginPath();
          ctx.roundRect(-wordW * 0.5 - 8 * baseScale, -fontSize * 0.62, wordW + 16 * baseScale, fontSize * 1.24, 10 * baseScale);
          ctx.fill();
          ctx.restore();
        }

        const elapsedWordUs = Math.max(0, playheadUs - wStart);
        const useSpring = t.wordPopSpring !== false;
        const isPowerWord =
          Boolean(t.autoKeywordHighlight) &&
          (POWER_KEYWORD_RE.test(wd.text.trim()) ||
            Boolean(t.highlightKeywords?.some((kw) => wd.text.toLowerCase().includes(kw.toLowerCase()))));

        if (active && (preset === 'hormozi-pop' || preset === 'pop-bounce' || preset === 'comic-punch')) {
          const s = useSpring ? springWordScale(elapsedWordUs, 0.22, 1.14) : 1.16;
          ctx.scale(s, s);
        } else if (active) {
          const s = useSpring ? springWordScale(elapsedWordUs, 0.14, 1.06) : 1.06;
          ctx.scale(s, s);
        }

        if (active && t.autoEmoji) {
          const emo = pickContextualEmoji(wd.text);
          if (emo) {
            ctx.save();
            ctx.shadowBlur = 0;
            ctx.font = `${Math.round(fontSize * 0.92)}px "Apple Color Emoji", sans-serif`;
            ctx.textAlign = 'center';
            const popY = -fontSize * 1.08 - (1 - clamp01(elapsedWordUs / 140_000)) * 10 * baseScale;
            ctx.fillText(emo, 0, popY);
            ctx.restore();
          }
        }

        ctx.textAlign = 'center';
        if (t.strokeWidth > 0) {
          ctx.strokeStyle = t.strokeColor || '#000000';
          ctx.lineWidth = Math.max(2, t.strokeWidth * baseScale);
          ctx.strokeText(wd.text, 0, 0);
        }

        const useDarkOnActivePill = active && (preset === 'classic-pill' || preset === 'word-highlight');
        if (preset === 'sweep-fill') {
          ctx.fillStyle = past || active ? t.karaokeActiveColor : isPowerWord ? t.highlightColor || '#FACC15' : t.color;
        } else {
          ctx.fillStyle = useDarkOnActivePill
            ? '#06111D'
            : active
              ? t.karaokeActiveColor
              : isPowerWord
                ? t.highlightColor || '#FACC15'
                : t.color;
        }
        ctx.fillText(wd.text, 0, 0);

        if (active && preset === 'capcut-yellow') {
          ctx.fillStyle = t.karaokeActiveColor || '#FACC15';
          ctx.fillRect(-wordW * 0.5, fontSize * 0.55, wordW, Math.max(3, 4 * baseScale));
        }
        ctx.restore();
        cursorX += wordW + spaceW;
      });
    });

    if (isSelected) {
      ctx.strokeStyle = '#22d3ee';
      ctx.lineWidth = Math.max(2, 2.5 * baseScale);
      ctx.setLineDash([8 * baseScale, 5 * baseScale]);
      ctx.strokeRect(-boxW * 0.5 - 6, -boxH * 0.5 - 6, boxW + 12, boxH + 12);
    }
    ctx.restore();
    return;
  }

  // Non-karaoke Titles, Lower Thirds, Social Cards with Multi-line Word Wrapping
  const fullStr = t.text;
  const drawnText = anim.typeFrac < 1 ? fullStr.slice(0, Math.max(1, Math.floor(fullStr.length * anim.typeFrac))) : fullStr;
  const wrapParagraphs = (raw: string): string[] => {
    const out: string[] = [];
    for (const para of raw.split('\n')) {
      const tokens = para.split(/\s+/).filter(Boolean);
      if (tokens.length === 0) {
        out.push('');
        continue;
      }
      let cur = tokens[0]!;
      for (let i = 1; i < tokens.length; i++) {
        const candidate = `${cur} ${tokens[i]}`;
        if (ctx.measureText(candidate).width <= maxContentW) {
          cur = candidate;
        } else {
          out.push(cur);
          cur = tokens[i]!;
        }
      }
      out.push(cur);
    }
    return out.length > 0 ? out : [''];
  };

  const subFontSize = Math.max(12, Math.round(fontSize * 0.56));
  const hasSubtitle = Boolean(t.subtitleText && t.subtitleText.trim());
  const subH = hasSubtitle ? subFontSize * 1.45 : 0;
  const fullLines = wrapParagraphs(fullStr);
  const drawnLines = wrapParagraphs(drawnText);
  const maxTextW = Math.max(...fullLines.map((l) => ctx.measureText(l).width), 40);
  const badgeW = t.badgeText ? ctx.measureText(t.badgeText).width * 0.72 + 24 * baseScale : 0;
  const gapW = t.badgeText ? 12 * baseScale : 0;
  const totalContentW = maxTextW + badgeW + gapW;
  const boxW = totalContentW + padX * 2;
  const boxH = fullLines.length * lineH + subH + padY * 2;

  const bubble = t.bubbleStyle && t.bubbleStyle !== 'none' ? t.bubbleStyle : null;
  if (bubble) {
    ctx.save();
    ctx.shadowBlur = 0;
    const rad = bubble === 'comic_burst' ? 6 * baseScale : Math.max(14, t.backgroundRadius * baseScale);
    ctx.fillStyle =
      bubble === 'imessage_blue'
        ? '#0A84FF'
        : bubble === 'chat_white'
          ? '#F8FAFC'
          : bubble === 'comic_burst'
            ? '#FACC15'
            : bubble === 'neon_box'
              ? 'rgba(8, 15, 30, 0.85)'
              : bubble === 'ribbon_banner'
                ? '#D97706'
                : bubble === 'sticky_note'
                  ? '#FEF08A'
                  : t.backgroundColor || 'rgba(15, 23, 42, 0.76)';
    ctx.beginPath();
    ctx.roundRect(-boxW * 0.5, -boxH * 0.5, boxW, boxH, rad);
    ctx.fill();
    if (bubble === 'imessage_blue' || bubble === 'chat_white') {
      const tailX = bubble === 'imessage_blue' ? boxW * 0.34 : -boxW * 0.34;
      ctx.beginPath();
      ctx.moveTo(tailX, boxH * 0.5 - 2);
      ctx.lineTo(tailX + (bubble === 'imessage_blue' ? 14 : -14) * baseScale, boxH * 0.5 + 14 * baseScale);
      ctx.lineTo(tailX + (bubble === 'imessage_blue' ? -10 : 10) * baseScale, boxH * 0.5 - 2);
      ctx.closePath();
      ctx.fill();
    }
    if (bubble === 'neon_box' || bubble === 'comic_burst') {
      ctx.strokeStyle = bubble === 'comic_burst' ? '#09090B' : t.accentBarColor || '#22D3EE';
      ctx.lineWidth = Math.max(2, 3 * baseScale);
      ctx.stroke();
    }
    ctx.restore();
  } else if (hasBg) {
    ctx.save();
    ctx.fillStyle = t.backgroundColor;
    ctx.beginPath();
    ctx.roundRect(-boxW * 0.5, -boxH * 0.5, boxW, boxH, Math.max(8, t.backgroundRadius * baseScale));
    ctx.fill();
    if (t.accentBarColor) {
      ctx.fillStyle = t.accentBarColor;
      ctx.beginPath();
      ctx.roundRect(-boxW * 0.5, -boxH * 0.5, Math.max(4, 6 * baseScale), boxH, 3 * baseScale);
      ctx.fill();
    }
    ctx.restore();
  } else if (t.accentBarColor) {
    ctx.save();
    ctx.shadowBlur = 0;
    ctx.fillStyle = t.accentBarColor;
    ctx.fillRect(-boxW * 0.42, boxH * 0.5 - 3 * baseScale, boxW * 0.84, Math.max(3, 4 * baseScale));
    ctx.restore();
  }

  const textCenterX = badgeW > 0 ? (badgeW + gapW) * 0.5 : 0;

  if (t.badgeText) {
    ctx.save();
    ctx.shadowBlur = 0;
    const bx = -totalContentW * 0.5;
    const bH = fontSize * 0.98;
    ctx.fillStyle = t.accentBarColor || '#22D3EE';
    ctx.beginPath();
    ctx.roundRect(bx, -bH * 0.5 - subH * 0.35, badgeW, bH, 8 * baseScale);
    ctx.fill();
    ctx.font = `800 ${Math.round(fontSize * 0.62)}px ${t.fontFamily}`;
    ctx.fillStyle = '#04121C';
    ctx.textAlign = 'center';
    ctx.fillText(t.badgeText, bx + badgeW * 0.5, 1 - subH * 0.35);
    ctx.restore();
  }

  ctx.textAlign = 'center';
  const startY = -((drawnLines.length - 1) * lineH) * 0.5 - subH * 0.4;
  drawnLines.forEach((line, li) => {
    const ly = startY + li * lineH;
    if (t.strokeWidth > 0) {
      ctx.strokeStyle = t.strokeColor || '#000000';
      ctx.lineWidth = Math.max(2, t.strokeWidth * baseScale);
      ctx.strokeText(line, textCenterX, ly);
    }
    ctx.fillStyle = t.color;
    ctx.fillText(line, textCenterX, ly);
  });

  if (hasSubtitle) {
    ctx.save();
    ctx.font = `600 ${subFontSize}px ${t.fontFamily}`;
    ctx.fillStyle = t.accentBarColor || 'rgba(241, 245, 249, 0.85)';
    const subY = startY + drawnLines.length * lineH + subFontSize * 0.15;
    ctx.fillText(t.subtitleText!.trim(), textCenterX, subY);
    ctx.restore();
  }

  if (isSelected) {
    ctx.strokeStyle = '#22d3ee';
    ctx.lineWidth = Math.max(2, 2.5 * baseScale);
    ctx.setLineDash([8 * baseScale, 5 * baseScale]);
    ctx.strokeRect(-boxW * 0.5 - 6, -boxH * 0.5 - 6, boxW + 12, boxH + 12);
  }
  ctx.restore();
}

function drawParticleSystem(
  ctx: CanvasRenderingContext2D,
  s: StickerState,
  tSec: number,
  w: number,
  h: number
): void {
  const count = s.particleType === 'rain' ? 95 : s.particleType === 'dust' ? 60 : 52;
  ctx.save();
  for (let i = 0; i < count; i++) {
    const r0 = hash01(i * 1.37);
    const r1 = hash01(i * 2.91);
    const r2 = hash01(i * 5.13);
    const r3 = hash01(i * 7.73);
    const color = i % 2 === 0 ? s.primaryColor : s.secondaryColor;

    if (s.particleType === 'snow') {
      const y = ((r0 + tSec * (0.14 + r2 * 0.16)) % 1.08) - 0.04;
      const x = (r1 + Math.sin(tSec * 1.4 + i) * 0.035 + 1) % 1;
      const rad = (2.5 + r3 * 6.5) * (w / 1080);
      ctx.globalAlpha = 0.4 + r2 * 0.55;
      ctx.fillStyle = color;
      ctx.beginPath();
      ctx.arc(x * w, y * h, rad, 0, Math.PI * 2);
      ctx.fill();
    } else if (s.particleType === 'rain') {
      const y = ((r0 + tSec * (1.25 + r2 * 0.55)) % 1.15) - 0.08;
      const x = ((r1 - tSec * 0.18) % 1 + 1) % 1;
      const len = (24 + r3 * 36) * (h / 1080);
      ctx.globalAlpha = 0.28 + r2 * 0.42;
      ctx.strokeStyle = color;
      ctx.lineWidth = Math.max(1.2, 2.2 * (w / 1080));
      ctx.beginPath();
      ctx.moveTo(x * w, y * h);
      ctx.lineTo(x * w - len * 0.18, y * h + len);
      ctx.stroke();
    } else if (s.particleType === 'dust' || s.particleType === 'bokeh') {
      const x = (r0 + Math.sin(tSec * 0.45 + i) * 0.04 + 1) % 1;
      const y = ((r1 - tSec * (0.04 + r2 * 0.05)) % 1 + 1) % 1;
      const pulse = 0.5 + 0.5 * Math.sin(tSec * (2 + r3 * 3) + i);
      const rad = (s.particleType === 'bokeh' ? 14 + r3 * 36 : 2 + r3 * 5) * (w / 1080);
      ctx.globalAlpha = (s.particleType === 'bokeh' ? 0.12 + 0.2 * pulse : 0.35 + 0.55 * pulse);
      ctx.fillStyle = color;
      ctx.beginPath();
      ctx.arc(x * w, y * h, rad, 0, Math.PI * 2);
      ctx.fill();
    } else if (s.particleType === 'confetti') {
      const y = ((r0 + tSec * (0.28 + r2 * 0.28)) % 1.1) - 0.05;
      const x = (r1 + Math.sin(tSec * 2.2 + i) * 0.04 + 1) % 1;
      const cw = (9 + r3 * 9) * (w / 1080);
      const ch = cw * 0.55;
      const colors = ['#22D3EE', '#FACC15', '#FB7185', '#34D399', '#A78BFA'];
      ctx.save();
      ctx.translate(x * w, y * h);
      ctx.rotate(tSec * (2 + r2 * 4) + i);
      ctx.scale(1, Math.cos(tSec * 5 + i));
      ctx.globalAlpha = 0.9;
      ctx.fillStyle = colors[i % colors.length]!;
      ctx.fillRect(-cw * 0.5, -ch * 0.5, cw, ch);
      ctx.restore();
    } else if (s.particleType === 'hearts') {
      const y = ((r0 - tSec * (0.16 + r2 * 0.14)) % 1.1 + 1.1) % 1.1 - 0.05;
      const x = (r1 + Math.sin(tSec * 1.8 + i) * 0.04 + 1) % 1;
      const sz = (18 + r3 * 22) * (w / 1080);
      ctx.save();
      ctx.translate(x * w, y * h);
      ctx.globalAlpha = 0.72;
      ctx.font = `${Math.round(sz)}px sans-serif`;
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText(i % 2 === 0 ? '💖' : '💗', 0, 0);
      ctx.restore();
    }
  }
  ctx.restore();
}

export function drawStickerOverlay2D(
  ctx: CanvasRenderingContext2D,
  clip: Clip,
  playheadUs: Microseconds,
  w: number,
  h: number,
  isSelected = false
): void {
  const s = clip.sticker;
  if (!s) return;
  const localUs = playheadUs - clip.timelineStartUs;
  const tSec = localUs / US_PER_SEC;

  if (s.particleType) {
    drawParticleSystem(ctx, s, tSec, w, h);
    return;
  }

  // Image/GIF/WebP/Lottie stickers already carry native entrance motion; avoid synthetic pop alpha=0 at localUs=0.
  // Procedural stickers use a smooth monotonic pop entrance starting at phase=0.16 (alpha=0.40, scale=0.60 at t=0)
  // so they are visible while paused at localUs=0 without any discontinuous alpha drop on subsequent frames.
  const hasNativeMedia = Boolean(s.imageFilename || s.lottieJson);
  const inDurUs = Math.min(420_000, clip.durationUs * 0.35);
  const animLocalUs = !hasNativeMedia && inDurUs > 0 && localUs < inDurUs ? inDurUs * 0.16 + localUs * 0.84 : localUs;
  const anim = computeClipAnimation(animLocalUs, clip.durationUs, hasNativeMedia ? 'none' : 'pop', 'fade', 'none', w, h);
  const effectiveAlpha = anim.alpha;
  const effectiveScale = anim.scale;
  const x = (0.5 + getClipPropertyAtTime(clip, 'x', localUs) * 0.5) * w;
  const y = (0.5 + getClipPropertyAtTime(clip, 'y', localUs) * 0.5) * h;
  const scaleX = getClipPropertyAtTime(clip, 'scaleX', localUs) * effectiveScale;
  const scaleY = getClipPropertyAtTime(clip, 'scaleY', localUs) * effectiveScale;
  const rot = (getClipPropertyAtTime(clip, 'rotation', localUs) * Math.PI) / 180;
  const opacity = getClipPropertyAtTime(clip, 'opacity', localUs) * effectiveAlpha;
  const bs = Math.min(w, h) / 1080;

  ctx.save();
  ctx.globalAlpha = clamp01(opacity);
  ctx.translate(x, y);
  ctx.rotate(rot);
  ctx.scale(scaleX, scaleY);

  const label = s.label || s.name;
  let boxW = 240 * bs;
  let boxH = 84 * bs;

  if (s.lottieJson) {
    const lottieCanvas = renderLottieFrameToCanvas(s.lottieJson, tSec, s.lottieDurationSec);
    if (lottieCanvas) {
      boxW = 300 * bs;
      boxH = 300 * bs;
      ctx.drawImage(lottieCanvas, -boxW * 0.5, -boxH * 0.5, boxW, boxH);
    } else {
      ctx.fillStyle = s.primaryColor;
      ctx.beginPath();
      ctx.roundRect(-boxW * 0.5, -boxH * 0.5, boxW, boxH, 16 * bs);
      ctx.fill();
    }
  } else if (s.imageFilename) {
    const animFrame = getAnimatedStickerFrame(s.imageFilename, tSec);
    const img = animFrame ? null : getCachedStickerImage(s.imageFilename);
    boxW = 280 * bs;
    boxH = 280 * bs;
    if (animFrame) {
      const ratio = animFrame.width / Math.max(1, animFrame.height);
      const drawW = ratio >= 1 ? boxW : boxH * ratio;
      const drawH = ratio >= 1 ? boxW / ratio : boxH;
      boxW = drawW;
      boxH = drawH;
      ctx.drawImage(animFrame.source, -drawW * 0.5, -drawH * 0.5, drawW, drawH);
    } else if (img) {
      const ratio = img.naturalWidth / Math.max(1, img.naturalHeight);
      const drawW = ratio >= 1 ? boxW : boxH * ratio;
      const drawH = ratio >= 1 ? boxW / ratio : boxH;
      boxW = drawW;
      boxH = drawH;
      ctx.drawImage(img, -drawW * 0.5, -drawH * 0.5, drawW, drawH);
    } else {
      ctx.fillStyle = 'rgba(15, 23, 42, 0.55)';
      ctx.beginPath();
      ctx.roundRect(-boxW * 0.4, -boxH * 0.25, boxW * 0.8, boxH * 0.5, 16 * bs);
      ctx.fill();
    }
  } else if (s.iconType === 'subscribe') {
    boxW = 330 * bs;
    boxH = 86 * bs;
    ctx.fillStyle = s.primaryColor || '#EF4444';
    ctx.beginPath();
    ctx.roundRect(-boxW * 0.5, -boxH * 0.5, boxW, boxH, 43 * bs);
    ctx.fill();
    ctx.fillStyle = s.secondaryColor || '#FFFFFF';
    ctx.font = `800 ${Math.round(30 * bs)}px -apple-system, sans-serif`;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    const bellTilt = Math.sin(tSec * 12) * 0.15;
    ctx.fillText(`🔔  ${label}`, Math.sin(bellTilt) * 2, 1);
  } else if (s.iconType === 'rec') {
    boxW = 240 * bs;
    boxH = 74 * bs;
    ctx.fillStyle = 'rgba(2, 6, 23, 0.72)';
    ctx.strokeStyle = 'rgba(255,255,255,0.28)';
    ctx.lineWidth = 2 * bs;
    ctx.beginPath();
    ctx.roundRect(-boxW * 0.5, -boxH * 0.5, boxW, boxH, 14 * bs);
    ctx.fill();
    ctx.stroke();
    const blink = Math.floor(tSec * 2.5) % 2 === 0;
    ctx.fillStyle = blink ? s.primaryColor : 'rgba(239,68,68,0.3)';
    ctx.beginPath();
    ctx.arc(-boxW * 0.32, 0, 12 * bs, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = s.secondaryColor || '#FFFFFF';
    ctx.font = `700 ${Math.round(28 * bs)}px "SF Mono", ui-monospace, monospace`;
    ctx.textAlign = 'left';
    ctx.textBaseline = 'middle';
    ctx.fillText(label, -boxW * 0.18, 1);
  } else if (s.iconType === 'countdown') {
    const remSec = Math.max(1, Math.ceil(Math.max(0.01, (clip.durationUs - localUs) / US_PER_SEC)));
    boxW = 160 * bs;
    boxH = 160 * bs;
    ctx.strokeStyle = s.primaryColor;
    ctx.lineWidth = 10 * bs;
    ctx.beginPath();
    ctx.arc(0, 0, 68 * bs, -Math.PI / 2, -Math.PI / 2 + Math.PI * 2 * (1 - ((localUs / US_PER_SEC) % 1)));
    ctx.stroke();
    ctx.fillStyle = s.secondaryColor;
    ctx.font = `900 ${Math.round(74 * bs)}px -apple-system, sans-serif`;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(String(remSec), 0, 2);
  } else if (s.iconType === 'wave') {
    boxW = 300 * bs;
    boxH = 88 * bs;
    const bars = 14;
    const bw = 12 * bs;
    const gap = 8 * bs;
    const startX = -((bars * bw + (bars - 1) * gap) * 0.5);
    ctx.fillStyle = s.primaryColor;
    for (let b = 0; b < bars; b++) {
      const hBar = (18 + Math.abs(Math.sin(tSec * 9 + b * 0.85)) * 58) * bs;
      ctx.beginPath();
      ctx.roundRect(startX + b * (bw + gap), -hBar * 0.5, bw, hBar, 6 * bs);
      ctx.fill();
    }
  } else if (s.iconType === 'progress') {
    boxW = w * 0.86;
    boxH = 22 * bs;
    const p = clamp01(localUs / Math.max(1, clip.durationUs));
    ctx.fillStyle = 'rgba(255,255,255,0.22)';
    ctx.beginPath();
    ctx.roundRect(-boxW * 0.5, -7 * bs, boxW, 14 * bs, 7 * bs);
    ctx.fill();
    ctx.fillStyle = s.primaryColor;
    ctx.beginPath();
    ctx.roundRect(-boxW * 0.5, -7 * bs, boxW * p, 14 * bs, 7 * bs);
    ctx.fill();
  } else if (s.iconType === 'arrow') {
    boxW = 160 * bs;
    boxH = 120 * bs;
    const nudge = Math.sin(tSec * 7) * 10 * bs;
    ctx.translate(nudge, -nudge);
    ctx.strokeStyle = s.primaryColor;
    ctx.lineWidth = 12 * bs;
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';
    ctx.beginPath();
    ctx.moveTo(-48 * bs, 44 * bs);
    ctx.lineTo(44 * bs, -44 * bs);
    ctx.moveTo(8 * bs, -46 * bs);
    ctx.lineTo(44 * bs, -44 * bs);
    ctx.lineTo(46 * bs, -8 * bs);
    ctx.stroke();
  } else if (s.iconType === 'circle') {
    boxW = 220 * bs;
    boxH = 160 * bs;
    ctx.strokeStyle = s.primaryColor;
    ctx.lineWidth = 10 * bs;
    ctx.lineCap = 'round';
    ctx.beginPath();
    ctx.ellipse(0, 0, 96 * bs, 64 * bs, -0.08, 0, Math.PI * 1.92 * clamp01(localUs / 350_000 + 0.25));
    ctx.stroke();
  } else {
    // Badge / Pill / Social Like / Mic / Cursor
    ctx.font = `800 ${Math.round(32 * bs)}px -apple-system, sans-serif`;
    const tw = ctx.measureText(label).width;
    boxW = Math.max(180 * bs, tw + 68 * bs);
    boxH = 78 * bs;
    ctx.fillStyle = s.primaryColor;
    ctx.beginPath();
    ctx.roundRect(-boxW * 0.5, -boxH * 0.5, boxW, boxH, 20 * bs);
    ctx.fill();
    ctx.fillStyle = s.secondaryColor;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(label, 0, 1);
  }

  if (isSelected) {
    ctx.strokeStyle = '#22d3ee';
    ctx.lineWidth = 2.5 * bs;
    ctx.setLineDash([8 * bs, 5 * bs]);
    ctx.strokeRect(-boxW * 0.5 - 8, -boxH * 0.5 - 8, boxW + 16, boxH + 16);
  }
  ctx.restore();
}

export function renderAllOverlays2D(
  ctx: CanvasRenderingContext2D,
  flatClips: Clip[],
  playheadUs: Microseconds,
  w: number,
  h: number,
  options?: { selectedClipId?: string | null; burnSubtitles?: boolean; layerFilter?: 'all' | 'behind' | 'front'; skipClear?: boolean }
): void {
  if (!options?.skipClear) {
    ctx.clearRect(0, 0, w, h);
  }
  const filterMode = options?.layerFilter ?? 'all';

  // 0. Render Procedural Motion Graphics DSL clips (v11 P0.2)
  if (filterMode !== 'behind') {
    const activeMotion = flatClips.filter(
      (c) => c.kind === 'motion' && c.motion?.recipe && playheadUs >= c.timelineStartUs && playheadUs < c.timelineStartUs + c.durationUs
    );
    for (const mc of activeMotion) {
      drawMotionClip2D(ctx, mc, playheadUs, w, h, options?.selectedClipId === mc.id);
    }
  }

  // 1. Render Stickers & Particles (only in 'all' or 'front')
  if (filterMode !== 'behind') {
    const activeStickers = flatClips.filter(
      (c) => c.kind === 'sticker' && c.sticker && playheadUs >= c.timelineStartUs && playheadUs < c.timelineStartUs + c.durationUs
    );
    for (const sc of activeStickers) {
      drawStickerOverlay2D(ctx, sc, playheadUs, w, h, options?.selectedClipId === sc.id);
    }
  }

  // 2. Render Text, Titles, Lower-Thirds & Karaoke Word Animations
  if (options?.burnSubtitles !== false) {
    const activeTexts = flatClips.filter((c) => {
      if (c.kind !== 'text' || !c.text) return false;
      if (playheadUs < c.timelineStartUs || playheadUs >= c.timelineStartUs + c.durationUs) return false;
      const isBehind = Boolean(c.text.behindSubject);
      if (filterMode === 'behind') return isBehind;
      if (filterMode === 'front') return !isBehind;
      return true;
    });
    for (const tc of activeTexts) {
      drawTextOverlay2D(ctx, tc, playheadUs, w, h, options?.selectedClipId === tc.id);
    }
  }
}
