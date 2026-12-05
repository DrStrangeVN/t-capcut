import { engineApi } from './api';
import { sampleTrilinearLut3D } from './proControlsHelpers';

const THUMB_W = 128;
const THUMB_H = 72;

let cachedBaseImageData: ImageData | null = null;
const bakedLutCache = new Map<string, string>();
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

/**
 * Generate a rich photographic reference swatch containing:
 * - Golden-hour sky & teal water backdrop
 * - Warm human skin-tone portrait bust highlight
 * - Emerald foliage accents & deep moody shadow
 * - 6-patch neutral + primary color checker strip at bottom
 * This makes every 3D .cube LUT's skin tone, shadow split, saturation, and contrast curve immediately readable.
 */
function getBaseReferenceSwatch(): ImageData {
  if (cachedBaseImageData) return cachedBaseImageData;

  const canvas = document.createElement('canvas');
  canvas.width = THUMB_W;
  canvas.height = THUMB_H;
  const ctx = canvas.getContext('2d')!;

  // 1. Sky-to-horizon studio scene gradient
  const sky = ctx.createLinearGradient(0, 0, THUMB_W, THUMB_H * 0.72);
  sky.addColorStop(0, '#133b5c');
  sky.addColorStop(0.42, '#2d7fa3');
  sky.addColorStop(0.75, '#e89f65');
  sky.addColorStop(1, '#202636');
  ctx.fillStyle = sky;
  ctx.fillRect(0, 0, THUMB_W, THUMB_H);

  // 2. Soft sunlit mountain silhouette + emerald foliage left
  ctx.fillStyle = '#1d4d3e';
  ctx.beginPath();
  ctx.moveTo(0, THUMB_H * 0.85);
  ctx.quadraticCurveTo(THUMB_W * 0.22, THUMB_H * 0.42, THUMB_W * 0.48, THUMB_H * 0.78);
  ctx.lineTo(0, THUMB_H);
  ctx.closePath();
  ctx.fill();

  // 3. Warm sunset orb / specular highlight right
  const sun = ctx.createRadialGradient(THUMB_W * 0.78, THUMB_H * 0.28, 2, THUMB_W * 0.78, THUMB_H * 0.28, 28);
  sun.addColorStop(0, 'rgba(255, 245, 214, 0.98)');
  sun.addColorStop(0.4, 'rgba(255, 175, 92, 0.72)');
  sun.addColorStop(1, 'rgba(255, 120, 60, 0)');
  ctx.fillStyle = sun;
  ctx.fillRect(0, 0, THUMB_W, THUMB_H);

  // 4. Portrait skin-tone reference sphere (center-left)
  const skin = ctx.createRadialGradient(THUMB_W * 0.42, THUMB_H * 0.44, 3, THUMB_W * 0.45, THUMB_H * 0.5, 22);
  skin.addColorStop(0, '#fbe1cb');
  skin.addColorStop(0.55, '#d99a74');
  skin.addColorStop(1, '#5c3424');
  ctx.fillStyle = skin;
  ctx.beginPath();
  ctx.arc(THUMB_W * 0.45, THUMB_H * 0.5, 17, 0, Math.PI * 2);
  ctx.fill();

  // 5. Crisp 6-chip ColorChecker reference bar along bottom edge
  const chips = ['#14161d', '#7a8291', '#f3f4f6', '#e04f5f', '#34c77b', '#3b82f6'];
  const chipW = THUMB_W / chips.length;
  chips.forEach((hex, idx) => {
    ctx.fillStyle = hex;
    ctx.fillRect(idx * chipW, THUMB_H - 8, chipW + 0.5, 8);
  });

  cachedBaseImageData = ctx.getImageData(0, 0, THUMB_W, THUMB_H);
  return cachedBaseImageData;
}

/**
 * Bake a real 3D .cube LUT into a cached PNG data URL by evaluating every pixel of the reference swatch
 * through true trilinear 3D LUT interpolation.
 */
export function bakeLutThumbnail(
  lutId: string,
  preloaded?: { size: number; data: Float32Array | number[] }
): Promise<string | null> {
  const existing = bakedLutCache.get(lutId);
  if (existing) return Promise.resolve(existing);

  const pending = inFlightLutBakes.get(lutId);
  if (pending) return pending;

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
      const url = canvas.toDataURL('image/png');
      bakedLutCache.set(lutId, url);
      return url;
    } catch {
      return null;
    } finally {
      inFlightLutBakes.delete(lutId);
    }
  });

  inFlightLutBakes.set(lutId, job);
  return job;
}

export function getCachedLutThumb(lutId: string): string | null {
  return bakedLutCache.get(lutId) ?? null;
}

export function getReferenceSwatchCanvas(): HTMLCanvasElement {
  const base = getBaseReferenceSwatch();
  const c = document.createElement('canvas');
  c.width = THUMB_W;
  c.height = THUMB_H;
  c.getContext('2d')?.putImageData(base, 0, 0);
  return c;
}
