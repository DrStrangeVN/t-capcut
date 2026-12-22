import { engineApi } from './api';
import { sampleTrilinearLut3D } from './proControlsHelpers';

const THUMB_W = 128;
const THUMB_H = 72;

const PRIMARY_PHOTO_URL = '/template-scenes/scene_fashion_portrait.webp';
const SECONDARY_PHOTO_URL = '/template-scenes/scene_ocean_coast.webp';

let cachedBaseImageData: ImageData | null = null;
let cachedBaseCanvas: HTMLCanvasElement | null = null;
let cachedSecondaryCanvas: HTMLCanvasElement | null = null;
let usingRealPrimaryPhoto = false;
let photoBootStarted = false;
let swatchVersion = 0;

const swatchListeners = new Set<() => void>();
const bakedLutCache = new Map<string, string>();
const bakedLutVersion = new Map<string, number>();
const inFlightLutBakes = new Map<string, Promise<string | null>>();

// Bounded concurrency queue so scrolling the Filters tab never floods the local server
let activeRequests = 0;
const MAX_CONCURRENT_LUT_BAKES = 4;
const pendingQueue: Array<() => void> = [];

function runQueued<T>(fn: () => Promise<T>): Promise<T> {
  return new Promise<T>((resolve, reject) => {
    const start = () => {
      activeRequests++;
      fn()
        .then(resolve, reject)
        .finally(() => {
          activeRequests--;
          const next = pendingQueue.shift();
          if (next) next();
        });
    };
    if (activeRequests < MAX_CONCURRENT_LUT_BAKES) start();
    else pendingQueue.push(start);
  });
}

function drawCoverImage(ctx: CanvasRenderingContext2D, img: HTMLImageElement, w: number, h: number): void {
  const iw = Math.max(1, img.naturalWidth || img.width);
  const ih = Math.max(1, img.naturalHeight || img.height);
  const scale = Math.max(w / iw, h / ih);
  const dw = iw * scale;
  const dh = ih * scale;
  const dx = (w - dw) * 0.5;
  // Bias slightly upward on portraits so face/subject stays centered
  const dy = (h - dh) * 0.32;
  ctx.drawImage(img, dx, dy, dw, dh);
}

function notifySwatchUpdated(): void {
  swatchVersion += 1;
  for (const cb of swatchListeners) {
    try {
      cb();
    } catch {
      /* ignore listener errors */
    }
  }
}

function bootRealPhotoSwatches(): void {
  if (photoBootStarted || typeof window === 'undefined' || typeof Image === 'undefined') return;
  photoBootStarted = true;

  const imgA = new Image();
  imgA.decoding = 'async';
  imgA.onload = () => {
    try {
      const c = document.createElement('canvas');
      c.width = THUMB_W;
      c.height = THUMB_H;
      const ctx = c.getContext('2d');
      if (!ctx) return;
      drawCoverImage(ctx, imgA, THUMB_W, THUMB_H);
      cachedBaseImageData = ctx.getImageData(0, 0, THUMB_W, THUMB_H);
      cachedBaseCanvas = c;
      usingRealPrimaryPhoto = true;
      // Clear any LUT thumbnails baked with the temporary procedural fallback so they re-bake on the real photo
      bakedLutCache.clear();
      bakedLutVersion.clear();
      notifySwatchUpdated();
    } catch {
      /* keep procedural fallback */
    }
  };
  imgA.src = PRIMARY_PHOTO_URL;

  const imgB = new Image();
  imgB.decoding = 'async';
  imgB.onload = () => {
    try {
      const c = document.createElement('canvas');
      c.width = THUMB_W;
      c.height = THUMB_H;
      const ctx = c.getContext('2d');
      if (!ctx) return;
      drawCoverImage(ctx, imgB, THUMB_W, THUMB_H);
      cachedSecondaryCanvas = c;
      notifySwatchUpdated();
    } catch {
      /* keep procedural fallback */
    }
  };
  imgB.src = SECONDARY_PHOTO_URL;
}

export function subscribeReferenceSwatchReady(cb: () => void): () => void {
  bootRealPhotoSwatches();
  swatchListeners.add(cb);
  return () => {
    swatchListeners.delete(cb);
  };
}

export function getReferenceSwatchVersion(): number {
  bootRealPhotoSwatches();
  return swatchVersion;
}

function buildFallbackSwatch(): HTMLCanvasElement {
  const canvas = document.createElement('canvas');
  canvas.width = THUMB_W;
  canvas.height = THUMB_H;
  const ctx = canvas.getContext('2d')!;

  const sky = ctx.createLinearGradient(0, 0, THUMB_W, THUMB_H);
  sky.addColorStop(0, '#133b5c');
  sky.addColorStop(0.5, '#2d7fa3');
  sky.addColorStop(1, '#c87d55');
  ctx.fillStyle = sky;
  ctx.fillRect(0, 0, THUMB_W, THUMB_H);

  const skin = ctx.createRadialGradient(THUMB_W * 0.45, THUMB_H * 0.48, 3, THUMB_W * 0.45, THUMB_H * 0.5, 22);
  skin.addColorStop(0, '#fbe1cb');
  skin.addColorStop(0.6, '#d99a74');
  skin.addColorStop(1, 'rgba(92, 52, 36, 0)');
  ctx.fillStyle = skin;
  ctx.fillRect(0, 0, THUMB_W, THUMB_H);
  return canvas;
}

function getBaseReferenceSwatch(): ImageData {
  bootRealPhotoSwatches();
  if (cachedBaseImageData) return cachedBaseImageData;
  const c = buildFallbackSwatch();
  cachedBaseCanvas = c;
  cachedBaseImageData = c.getContext('2d')!.getImageData(0, 0, THUMB_W, THUMB_H);
  return cachedBaseImageData;
}

/**
 * Bake a real 3D .cube LUT into a cached data URL by evaluating every pixel of the photographic reference swatch
 * through true trilinear 3D LUT interpolation.
 */
export function bakeLutThumbnail(
  lutId: string,
  preloaded?: { size: number; data: Float32Array | number[] }
): Promise<string | null> {
  bootRealPhotoSwatches();
  const existing = bakedLutCache.get(lutId);
  if (existing && bakedLutVersion.get(lutId) === swatchVersion) {
    return Promise.resolve(existing);
  }

  const key = `${lutId}@${swatchVersion}`;
  const pending = inFlightLutBakes.get(key);
  if (pending) return pending;

  const targetVer = swatchVersion;
  const job = runQueued(async () => {
    try {
      const lutData = preloaded ?? (await engineApi.getBuiltinLut(lutId));
      if (!lutData || !lutData.data || lutData.size < 2) return null;

      const base = getBaseReferenceSwatch();
      const out = new Uint8ClampedArray(base.data.length);
      const src = base.data;
      const N = lutData.size;
      const table = lutData.data;

      for (let i = 0; i < src.length; i += 4) {
        const [rr, gg, bb] = sampleTrilinearLut3D(src[i]! / 255, src[i + 1]! / 255, src[i + 2]! / 255, N, table);
        out[i] = Math.round(rr * 255);
        out[i + 1] = Math.round(gg * 255);
        out[i + 2] = Math.round(bb * 255);
        out[i + 3] = 255;
      }

      const canvas = document.createElement('canvas');
      canvas.width = THUMB_W;
      canvas.height = THUMB_H;
      const ctx = canvas.getContext('2d');
      if (!ctx) return null;
      ctx.putImageData(new ImageData(out, THUMB_W, THUMB_H), 0, 0);
      const url = canvas.toDataURL('image/jpeg', 0.86);
      bakedLutCache.set(lutId, url);
      bakedLutVersion.set(lutId, usingRealPrimaryPhoto ? swatchVersion : targetVer);
      return url;
    } catch {
      return null;
    } finally {
      inFlightLutBakes.delete(key);
    }
  });

  inFlightLutBakes.set(key, job);
  return job;
}

export function getCachedLutThumb(lutId: string): string | null {
  bootRealPhotoSwatches();
  if (bakedLutVersion.get(lutId) !== swatchVersion) return null;
  return bakedLutCache.get(lutId) ?? null;
}

export function getReferenceSwatchCanvas(): HTMLCanvasElement {
  bootRealPhotoSwatches();
  if (cachedBaseCanvas) return cachedBaseCanvas;
  const c = buildFallbackSwatch();
  cachedBaseCanvas = c;
  return c;
}

export function getSecondaryReferenceSwatchCanvas(): HTMLCanvasElement {
  bootRealPhotoSwatches();
  if (cachedSecondaryCanvas) return cachedSecondaryCanvas;
  const c = document.createElement('canvas');
  c.width = THUMB_W;
  c.height = THUMB_H;
  const ctx = c.getContext('2d')!;
  const g = ctx.createLinearGradient(0, 0, THUMB_W, THUMB_H);
  g.addColorStop(0, '#0f3854');
  g.addColorStop(0.55, '#0e7490');
  g.addColorStop(1, '#f59e0b');
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, THUMB_W, THUMB_H);
  return c;
}
