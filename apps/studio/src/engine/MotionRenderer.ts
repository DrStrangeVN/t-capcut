// language: TypeScript, file: apps/studio/src/engine/MotionRenderer.ts, runtime: Browser/Canvas2D, target: T-CapCut Studio
import {
  compileMotionRecipe,
  evaluateMotionSceneAt,
  getClipPropertyAtTime,
  US_PER_SEC,
  type Clip,
  type Microseconds,
  type MotionCompiledScene,
  type MotionEvaluatedNode,
  type MotionRecipe,
} from '@t-capcut/schema';

const compiledSceneCache = new Map<string, { sig: string; scene: MotionCompiledScene | null }>();
const motionImageCache = new Map<string, HTMLImageElement>();

function getCompiledSceneForClip(clip: Clip): MotionCompiledScene | null {
  const recipe = clip.motion?.recipe;
  if (!recipe || typeof recipe !== 'object') return null;
  const sig = JSON.stringify(recipe);
  const cached = compiledSceneCache.get(clip.id);
  if (cached && cached.sig === sig) return cached.scene;

  // Support both raw MotionRecipe and pre-compiled MotionCompiledScene
  const maybeCompiled = recipe as Partial<MotionCompiledScene>;
  let scene: MotionCompiledScene | null = null;
  if (maybeCompiled.version === 1 && Array.isArray(maybeCompiled.nodes) && typeof maybeCompiled.width === 'number') {
    scene = maybeCompiled as MotionCompiledScene;
  } else {
    const res = compileMotionRecipe(recipe as MotionRecipe);
    if (res.ok) scene = res.scene;
  }

  if (compiledSceneCache.size > 64) {
    const oldest = compiledSceneCache.keys().next().value;
    if (oldest) compiledSceneCache.delete(oldest);
  }
  compiledSceneCache.set(clip.id, { sig, scene });
  return scene;
}

function getMotionImage(src: string): HTMLImageElement | null {
  if (!src || typeof Image === 'undefined') return null;
  let img = motionImageCache.get(src);
  if (!img) {
    img = new Image();
    img.crossOrigin = 'anonymous';
    img.src = src;
    motionImageCache.set(src, img);
  }
  return img.complete && img.naturalWidth > 0 ? img : null;
}

function applyWipeClip(
  ctx: CanvasRenderingContext2D,
  node: MotionEvaluatedNode,
  sceneW: number,
  sceneH: number
): void {
  const p = Math.max(0, Math.min(1, node.wipeProgress));
  if (p >= 0.999) return;
  const bx = node.type === 'text' ? -sceneW * 0.5 : -node.w * 0.6;
  const by = node.type === 'text' ? -node.fontSize * 1.4 : -node.h * 0.6;
  const bw = node.type === 'text' ? sceneW : Math.max(node.w * 1.2, 400);
  const bh = node.type === 'text' ? node.fontSize * 2.8 : Math.max(node.h * 1.2, 400);

  ctx.beginPath();
  if (node.wipeDir === 'right') {
    ctx.rect(bx, by, bw * p, bh);
  } else if (node.wipeDir === 'left') {
    ctx.rect(bx + bw * (1 - p), by, bw * p, bh);
  } else if (node.wipeDir === 'down') {
    ctx.rect(bx, by, bw, bh * p);
  } else {
    ctx.rect(bx, by + bh * (1 - p), bw, bh * p);
  }
  ctx.clip();
}

function drawEvaluatedNode(
  ctx: CanvasRenderingContext2D,
  node: MotionEvaluatedNode,
  sceneW: number,
  sceneH: number
): void {
  if (node.opacity <= 0.002) return;

  ctx.save();
  ctx.globalAlpha *= Math.max(0, Math.min(1, node.opacity));
  ctx.translate(node.x, node.y);
  if (node.rotation !== 0) {
    ctx.rotate((node.rotation * Math.PI) / 180);
  }
  if (node.scaleX !== 1 || node.scaleY !== 1) {
    ctx.scale(node.scaleX, node.scaleY);
  }

  if (node.wipeProgress < 0.999) {
    applyWipeClip(ctx, node, sceneW, sceneH);
  }

  if (node.shadowBlur > 0.1) {
    ctx.shadowBlur = node.shadowBlur;
    ctx.shadowColor = node.shadowColor || 'rgba(0,0,0,0.45)';
    ctx.shadowOffsetY = Math.round(node.shadowBlur * 0.2);
  }

  const hasFill = Boolean(node.fill && node.fill !== 'none' && node.fill !== 'transparent');
  const hasStroke = Boolean(node.stroke && node.stroke !== 'none' && node.stroke !== 'transparent' && node.strokeWidth > 0);
  const dp = Math.max(0, Math.min(1, node.drawProgress));

  if (node.type === 'rect') {
    const rw = node.w;
    const rh = node.h;
    const rx = -rw * 0.5;
    const ry = -rh * 0.5;
    const rad = Math.max(0, Math.min(node.radius, Math.min(rw, rh) * 0.5));
    ctx.beginPath();
    if (rad > 0 && typeof ctx.roundRect === 'function') {
      ctx.roundRect(rx, ry, rw, rh, rad);
    } else {
      ctx.rect(rx, ry, rw, rh);
    }
    if (hasFill) {
      ctx.fillStyle = node.fill;
      ctx.fill();
    }
    if (hasStroke && dp > 0.001) {
      ctx.strokeStyle = node.stroke;
      ctx.lineWidth = node.strokeWidth;
      ctx.lineCap = 'round';
      ctx.lineJoin = 'round';
      if (dp < 0.999) {
        const perim = 2 * (rw + rh);
        ctx.setLineDash([perim * dp, perim + 16]);
      }
      ctx.stroke();
      ctx.setLineDash([]);
    }
  } else if (node.type === 'ellipse') {
    const rx = Math.max(1, node.w * 0.5);
    const ry = Math.max(1, node.h * 0.5);
    ctx.beginPath();
    ctx.ellipse(0, 0, rx, ry, 0, -Math.PI * 0.5, -Math.PI * 0.5 + Math.PI * 2 * dp);
    if (hasFill && dp >= 0.99) {
      ctx.fillStyle = node.fill;
      ctx.fill();
    } else if (hasFill && dp > 0.01) {
      ctx.save();
      ctx.beginPath();
      ctx.ellipse(0, 0, rx, ry, 0, 0, Math.PI * 2);
      ctx.fillStyle = node.fill;
      ctx.globalAlpha *= dp;
      ctx.fill();
      ctx.restore();
    }
    if (hasStroke && dp > 0.001) {
      ctx.strokeStyle = node.stroke;
      ctx.lineWidth = node.strokeWidth;
      ctx.lineCap = 'round';
      ctx.stroke();
    }
  } else if (node.type === 'line') {
    const dx = node.x2 - node.x;
    const dy = node.y2 - node.y;
    if (dp > 0.001) {
      ctx.beginPath();
      ctx.moveTo(0, 0);
      ctx.lineTo(dx * dp, dy * dp);
      ctx.strokeStyle = hasStroke ? node.stroke : hasFill ? node.fill : '#ffffff';
      ctx.lineWidth = Math.max(1, node.strokeWidth || 4);
      ctx.lineCap = 'round';
      ctx.stroke();
    }
  } else if (node.type === 'path' && node.d) {
    try {
      const p2d = new Path2D(node.d);
      if (hasFill) {
        ctx.fillStyle = node.fill;
        ctx.fill(p2d);
      }
      if (hasStroke && dp > 0.001) {
        ctx.strokeStyle = node.stroke;
        ctx.lineWidth = node.strokeWidth;
        ctx.lineCap = 'round';
        ctx.lineJoin = 'round';
        if (dp < 0.999) {
          const approxLen = Math.max(node.w + node.h, 1200);
          ctx.setLineDash([approxLen * dp, approxLen + 200]);
        }
        ctx.stroke(p2d);
        ctx.setLineDash([]);
      }
    } catch {
      // ignore invalid SVG path string
    }
  } else if (node.type === 'text') {
    const lines = String(node.text ?? '').split('\n');
    ctx.font = `${node.fontWeight} ${Math.max(8, node.fontSize)}px ${node.fontFamily}`;
    ctx.textAlign = node.align;
    ctx.textBaseline = 'middle';
    const lineH = Math.max(12, node.fontSize * 1.24);
    const startY = -((lines.length - 1) * lineH) * 0.5;
    lines.forEach((line, idx) => {
      const ly = startY + idx * lineH;
      if (hasStroke) {
        ctx.strokeStyle = node.stroke;
        ctx.lineWidth = node.strokeWidth;
        ctx.lineJoin = 'round';
        ctx.strokeText(line, 0, ly);
      }
      if (hasFill) {
        ctx.fillStyle = node.fill;
        ctx.fillText(line, 0, ly);
      }
    });
  } else if (node.type === 'image') {
    const src = (node as unknown as { imagePath?: string }).imagePath ?? '';
    const img = getMotionImage(src);
    if (img) {
      ctx.drawImage(img, -node.w * 0.5, -node.h * 0.5, node.w, node.h);
    } else if (hasFill) {
      ctx.fillStyle = node.fill;
      ctx.fillRect(-node.w * 0.5, -node.h * 0.5, node.w, node.h);
    }
  }

  // Group or parent node children
  for (const child of node.children) {
    drawEvaluatedNode(ctx, child, sceneW, sceneH);
  }

  ctx.restore();
}

export function drawMotionClip2D(
  ctx: CanvasRenderingContext2D,
  clip: Clip,
  playheadUs: Microseconds,
  w: number,
  h: number,
  isSelected = false
): void {
  const scene = getCompiledSceneForClip(clip);
  if (!scene) return;

  const localUs = Math.max(0, playheadUs - clip.timelineStartUs);
  const localSec = localUs / US_PER_SEC;
  const frame = evaluateMotionSceneAt(scene, localSec);

  const cx = (0.5 + getClipPropertyAtTime(clip, 'x', localUs) * 0.5) * w;
  const cy = (0.5 + getClipPropertyAtTime(clip, 'y', localUs) * 0.5) * h;
  const scaleX = getClipPropertyAtTime(clip, 'scaleX', localUs);
  const scaleY = getClipPropertyAtTime(clip, 'scaleY', localUs);
  const opacity = getClipPropertyAtTime(clip, 'opacity', localUs);
  const rotRad = (getClipPropertyAtTime(clip, 'rotation', localUs) * Math.PI) / 180;

  ctx.save();
  ctx.globalAlpha = Math.max(0, Math.min(1, opacity));
  ctx.translate(cx, cy);
  if (rotRad !== 0) ctx.rotate(rotRad);
  ctx.scale(scaleX, scaleY);

  // Map motion scene native resolution cleanly onto project viewport
  const fitX = w / Math.max(1, frame.width);
  const fitY = h / Math.max(1, frame.height);
  ctx.scale(fitX, fitY);
  ctx.translate(-frame.width * 0.5, -frame.height * 0.5);

  if (frame.background && frame.background !== 'transparent' && frame.background !== 'none') {
    ctx.fillStyle = frame.background;
    ctx.fillRect(0, 0, frame.width, frame.height);
  }

  // Apply Motion DSL Camera node (zoom/pan/rotation around scene center)
  ctx.save();
  ctx.translate(frame.width * 0.5, frame.height * 0.5);
  if (frame.camera.rotation !== 0) ctx.rotate((frame.camera.rotation * Math.PI) / 180);
  if (frame.camera.zoom !== 1) ctx.scale(frame.camera.zoom, frame.camera.zoom);
  ctx.translate(-frame.width * 0.5 - frame.camera.x, -frame.height * 0.5 - frame.camera.y);

  for (const node of frame.nodes) {
    drawEvaluatedNode(ctx, node, frame.width, frame.height);
  }
  ctx.restore();

  if (isSelected) {
    ctx.strokeStyle = '#22d3ee';
    ctx.lineWidth = Math.max(2, 3 / Math.max(0.2, Math.min(fitX, fitY)));
    ctx.setLineDash([12, 8]);
    ctx.strokeRect(8, 8, frame.width - 16, frame.height - 16);
    ctx.setLineDash([]);
  }

  ctx.restore();
}
