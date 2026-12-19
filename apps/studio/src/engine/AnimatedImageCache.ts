import { presetStickerUrl } from './api';
import {
  findFirstVisibleFrameOffsetUs,
  isAnimatedStickerFilename,
  parseGifFrames,
  selectFrameAtTime,
  type DecodedGifFrame,
  type DecodedGifSequence,
} from './gifDecoder';

export {
  findFirstVisibleFrameOffsetUs,
  isAnimatedStickerFilename,
  parseGifFrames,
  selectFrameAtTime,
  type DecodedGifFrame,
  type DecodedGifSequence,
};

interface CachedAnimatedSticker {
  status: 'loading' | 'ready' | 'static' | 'error';
  width: number;
  height: number;
  frames: Array<ImageBitmap | HTMLCanvasElement>;
  frameEndsUs: number[];
  totalDurationUs: number;
  firstVisibleOffsetUs: number;
  promise?: Promise<void>;
}

const animatedCache = new Map<string, CachedAnimatedSticker>();
const MAX_CACHED_ANIMATED = 24;
const animatedReadyListeners = new Set<() => void>();

function notifyAnimatedStickerReady(): void {
  for (const cb of animatedReadyListeners) {
    try {
      cb();
    } catch {
      // ignore listener errors
    }
  }
}

/**
 * Subscribe to asynchronous animated sticker decode completion so paused viewports redraw immediately.
 */
export function subscribeAnimatedStickerReady(listener: () => void): () => void {
  animatedReadyListeners.add(listener);
  return () => {
    animatedReadyListeners.delete(listener);
  };
}

interface WebImageDecoderLike {
  tracks: { ready: Promise<void>; selectedTrack?: { frameCount: number } | null };
  decode: (opts: { frameIndex: number }) => Promise<{ image: VideoFrame & { duration?: number | null } }>;
  close: () => void;
}

async function decodeViaImageDecoder(
  bytes: Uint8Array,
  mimeType: string
): Promise<{
  width: number;
  height: number;
  frames: HTMLCanvasElement[];
  frameEndsUs: number[];
  totalDurationUs: number;
  firstVisibleOffsetUs: number;
} | null> {
  const DecCtor = (globalThis as unknown as {
    ImageDecoder?: {
      new (init: { data: BufferSource; type: string }): WebImageDecoderLike;
      isTypeSupported?: (type: string) => Promise<boolean>;
    };
  }).ImageDecoder;
  if (!DecCtor) return null;
  try {
    if (DecCtor.isTypeSupported && !(await DecCtor.isTypeSupported(mimeType))) {
      return null;
    }
    const dataCopy = bytes.slice().buffer as ArrayBuffer;
    const decoder = new DecCtor({ data: dataCopy, type: mimeType });
    try {
      await decoder.tracks.ready;
      const frameCount = Math.min(240, decoder.tracks.selectedTrack?.frameCount ?? 1);
      if (frameCount <= 1) return null;
      const frames: HTMLCanvasElement[] = [];
      const frameEndsUs: number[] = [];
      let runningUs = 0;
      let width = 0;
      let height = 0;
      let firstVisibleOffsetUs = -1;

      for (let i = 0; i < frameCount; i++) {
        const res = await decoder.decode({ frameIndex: i });
        const img = res.image;
        try {
          const w = img.displayWidth || img.codedWidth || 256;
          const h = img.displayHeight || img.codedHeight || 256;
          width = width || w;
          height = height || h;
          const c = document.createElement('canvas');
          c.width = w;
          c.height = h;
          const ctx = c.getContext('2d', firstVisibleOffsetUs < 0 ? { willReadFrequently: true } : undefined);
          if (ctx) {
            ctx.drawImage(img as unknown as CanvasImageSource, 0, 0, w, h);
            if (firstVisibleOffsetUs < 0) {
              try {
                const px = ctx.getImageData(0, 0, w, h).data;
                for (let k = 3; k < px.length; k += 4) {
                  if (px[k]! > 0) {
                    firstVisibleOffsetUs = runningUs;
                    break;
                  }
                }
              } catch {
                firstVisibleOffsetUs = 0;
              }
            }
          }
          frames.push(c);
          const durUs = Math.max(20_000, Number(img.duration) || 80_000);
          runningUs += durUs;
          frameEndsUs.push(runningUs);
        } finally {
          img.close();
        }
      }
      return {
        width,
        height,
        frames,
        frameEndsUs,
        totalDurationUs: runningUs,
        firstVisibleOffsetUs: Math.max(0, firstVisibleOffsetUs),
      };
    } finally {
      decoder.close();
    }
  } catch {
    return null;
  }
}

function gifSequenceToCanvases(seq: DecodedGifSequence): HTMLCanvasElement[] {
  return seq.frames.map((f) => {
    const c = document.createElement('canvas');
    c.width = f.width;
    c.height = f.height;
    const ctx = c.getContext('2d');
    if (ctx) {
      const imgData = new ImageData(new Uint8ClampedArray(f.rgba), f.width, f.height);
      ctx.putImageData(imgData, 0, 0);
    }
    return c;
  });
}

function evictOldestIfNeeded(): void {
  if (animatedCache.size <= MAX_CACHED_ANIMATED) return;
  const firstKey = animatedCache.keys().next().value;
  if (!firstKey) return;
  const old = animatedCache.get(firstKey);
  if (old) {
    for (const f of old.frames) {
      if (typeof ImageBitmap !== 'undefined' && f instanceof ImageBitmap) {
        f.close();
      } else if (typeof HTMLCanvasElement !== 'undefined' && f instanceof HTMLCanvasElement) {
        f.width = 0;
        f.height = 0;
      }
    }
    old.frames = [];
  }
  animatedCache.delete(firstKey);
}

function startDecodeSticker(filename: string): CachedAnimatedSticker {
  const entry: CachedAnimatedSticker = {
    status: 'loading',
    width: 0,
    height: 0,
    frames: [],
    frameEndsUs: [],
    totalDurationUs: 0,
    firstVisibleOffsetUs: 0,
  };
  animatedCache.set(filename, entry);
  evictOldestIfNeeded();

  entry.promise = (async () => {
    try {
      const res = await fetch(presetStickerUrl(filename));
      if (!res.ok) {
        entry.status = 'error';
        return;
      }
      const bytes = new Uint8Array(await res.arrayBuffer());
      const isWebp = /\.webp$/i.test(filename);
      const mime = isWebp ? 'image/webp' : 'image/gif';

      // Tier 1: Hardware-accelerated browser ImageDecoder (works for both GIF & animated WebP)
      const decoded = await decodeViaImageDecoder(bytes, mime);
      if (decoded && decoded.frames.length > 1) {
        entry.width = decoded.width;
        entry.height = decoded.height;
        entry.frames = decoded.frames;
        entry.frameEndsUs = decoded.frameEndsUs;
        entry.totalDurationUs = decoded.totalDurationUs;
        entry.firstVisibleOffsetUs = decoded.firstVisibleOffsetUs;
        entry.status = 'ready';
        notifyAnimatedStickerReady();
        return;
      }

      // Tier 2: Pure-JS GIF89a LZW frame compositor (for WebKit/WKWebView builds without ImageDecoder)
      if (!isWebp) {
        const gifSeq = parseGifFrames(bytes);
        if (gifSeq && gifSeq.frames.length > 1) {
          entry.width = gifSeq.width;
          entry.height = gifSeq.height;
          entry.frames = gifSequenceToCanvases(gifSeq);
          entry.frameEndsUs = gifSeq.frameEndsUs;
          entry.totalDurationUs = gifSeq.totalDurationUs;
          entry.firstVisibleOffsetUs = findFirstVisibleFrameOffsetUs(gifSeq.frames, gifSeq.frameEndsUs);
          entry.status = 'ready';
          notifyAnimatedStickerReady();
          return;
        }
      }

      entry.status = 'static';
      notifyAnimatedStickerReady();
    } catch {
      entry.status = 'error';
    }
  })();

  return entry;
}

/**
 * Synchronously returns the decoded CanvasImageSource for an animated GIF/WebP sticker at exact timeline time tSec.
 * Triggers background decode on first access; returns null while loading (caller falls back to static HTMLImageElement).
 */
export function getAnimatedStickerFrame(
  filename: string,
  tSec: number
): { source: CanvasImageSource; width: number; height: number } | null {
  if (typeof document === 'undefined' || !isAnimatedStickerFilename(filename)) return null;
  let entry = animatedCache.get(filename);
  if (!entry) {
    entry = startDecodeSticker(filename);
  }
  if (entry.status !== 'ready' || entry.frames.length === 0) return null;
  const effectiveSec = tSec + entry.firstVisibleOffsetUs / 1_000_000;
  const idx = selectFrameAtTime(entry.frameEndsUs, entry.totalDurationUs, effectiveSec);
  const frame = entry.frames[idx];
  if (!frame) return null;
  return { source: frame, width: entry.width, height: entry.height };
}

/**
 * Preload & decode all animated GIF/WebP stickers before WYSIWYG export frame 0 so export never misses a single frame.
 */
export async function preloadAnimatedStickers(filenames: string[]): Promise<void> {
  if (typeof document === 'undefined') return;
  const unique = Array.from(new Set(filenames.filter((f) => isAnimatedStickerFilename(f))));
  await Promise.all(
    unique.map(async (fn) => {
      let entry = animatedCache.get(fn);
      if (!entry) entry = startDecodeSticker(fn);
      if (entry.promise) await entry.promise;
    })
  );
}
