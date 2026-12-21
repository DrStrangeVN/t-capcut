// language: TypeScript, file: apps/studio/src/engine/ExportSeamCache.ts, runtime: Browser / Vite, target: T-CapCut Studio v12
import { engineApi } from './api';

export type OverlayCacheKind = 'text' | 'filter' | 'sticker';

export interface ExportCacheStats {
  glSeams: { count: number; bytes: number };
  textOverlays: { count: number; bytes: number };
  filterOverlays: { count: number; bytes: number };
  stickers: { count: number; bytes: number };
  waveforms: { count: number; bytes: number };
  totalBytes: number;
}

/** Deterministic SHA-256 hex digest for a GL seam or static overlay descriptor */
export async function hashExportDescriptor(descriptor: unknown): Promise<string> {
  const payload = typeof descriptor === 'string' ? descriptor : JSON.stringify(descriptor);
  const bytes = new TextEncoder().encode(payload);
  if (typeof crypto !== 'undefined' && crypto.subtle) {
    const digest = await crypto.subtle.digest('SHA-256', bytes);
    return Array.from(new Uint8Array(digest))
      .map((b) => b.toString(16).padStart(2, '0'))
      .join('');
  }
  // Fallback deterministic FNV-1a 64-bit hex for non-secure contexts
  let h1 = 0x811c9dc5;
  let h2 = 0x9e3779b9;
  for (let i = 0; i < bytes.length; i++) {
    h1 ^= bytes[i]!;
    h1 = Math.imul(h1, 0x01000193);
    h2 ^= bytes[i]!;
    h2 = Math.imul(h2, 0x85ebca6b);
  }
  return `${(h1 >>> 0).toString(16).padStart(8, '0')}${(h2 >>> 0).toString(16).padStart(8, '0')}`;
}

export async function checkGlSeamCacheBatch(hashes: string[]): Promise<{ hits: string[]; misses: string[]; paths: Record<string, string> }> {
  if (hashes.length === 0) return { hits: [], misses: [], paths: {} };
  const res = await engineApi.exportGlSeamCheckBatch(hashes);
  return { hits: res.hits ?? [], misses: res.misses ?? [], paths: res.paths ?? {} };
}

export async function uploadGlSeamBinary(opts: {
  hash: string;
  codec: 'h264-annexb' | 'mjpeg' | 'mp4';
  fps: number;
  payload: ArrayBuffer | Uint8Array;
}): Promise<{ hash: string; filePath: string; bytes: number; muxedMp4: boolean }> {
  return engineApi.exportGlSeamUpload(opts);
}

export async function checkOverlayCacheBatch(
  kind: OverlayCacheKind,
  hashes: string[]
): Promise<{ hits: string[]; misses: string[]; paths: Record<string, string> }> {
  if (hashes.length === 0) return { hits: [], misses: [], paths: {} };
  const res = await engineApi.exportOverlayCheckBatch(kind, hashes);
  return { hits: res.hits ?? [], misses: res.misses ?? [], paths: res.paths ?? {} };
}

export async function uploadOverlayPngBatch(
  kind: OverlayCacheKind,
  items: Array<{ hash: string; pngBase64: string; x?: number; y?: number; width?: number; height?: number }>
): Promise<{ storedCount: number; paths: Record<string, string> }> {
  if (items.length === 0) return { storedCount: 0, paths: {} };
  return engineApi.exportOverlayUploadBatch(kind, items);
}

export async function fetchExportCacheStats(): Promise<ExportCacheStats> {
  const res = await engineApi.exportCacheStats();
  return res.stats;
}

export async function purgeExportCache(): Promise<{ clearedBytes: number }> {
  return engineApi.exportCacheClear();
}
