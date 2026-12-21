// language: TypeScript, file: apps/studio/src/engine/WaveformCache.ts, runtime: Browser / Vite, target: T-CapCut Studio v12
import { engineApi } from './api';

const IDB_NAME = 'tcapcut_waveform_v12';
const IDB_STORE = 'peaks';
const ramCache = new Map<string, number[]>();

export function normalizeWaveformKey(raw: string): string {
  const base = raw.split(/[\\/]/).pop() ?? raw;
  return base
    .replace(/(_proxy|\.proxy|_lowres)(\.[a-z0-9]+)$/i, '$2')
    .replace(/\.[^.]+$/, '')
    .toLowerCase();
}

function openWaveformDb(): Promise<IDBDatabase | null> {
  if (typeof indexedDB === 'undefined') return Promise.resolve(null);
  return new Promise((resolve) => {
    try {
      const req = indexedDB.open(IDB_NAME, 1);
      req.onupgradeneeded = () => {
        const db = req.result;
        if (!db.objectStoreNames.contains(IDB_STORE)) {
          db.createObjectStore(IDB_STORE);
        }
      };
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => resolve(null);
    } catch {
      resolve(null);
    }
  });
}

async function idbGet(key: string): Promise<number[] | null> {
  const db = await openWaveformDb();
  if (!db) return null;
  return new Promise((resolve) => {
    try {
      const tx = db.transaction(IDB_STORE, 'readonly');
      const req = tx.objectStore(IDB_STORE).get(key);
      req.onsuccess = () => {
        const val = req.result;
        resolve(Array.isArray(val) ? (val as number[]) : null);
      };
      req.onerror = () => resolve(null);
    } catch {
      resolve(null);
    }
  });
}

async function idbSet(key: string, peaks: number[]): Promise<void> {
  const db = await openWaveformDb();
  if (!db) return;
  await new Promise<void>((resolve) => {
    try {
      const tx = db.transaction(IDB_STORE, 'readwrite');
      tx.objectStore(IDB_STORE).put(peaks, key);
      tx.oncomplete = () => resolve();
      tx.onerror = () => resolve();
    } catch {
      resolve();
    }
  });
}

/**
 * 3-Tier Waveform Cache:
 * Tier 1: RAM Map (instant)
 * Tier 2: IndexedDB (persists across refreshes)
 * Tier 3: Server Disk JSON (/api/projects/:id/cache/waveform) shared across proxies/devices
 */
export async function getCachedWaveformPeaks(
  projectId: string | null | undefined,
  canonicalInput: string
): Promise<{ peaks: number[]; tier: 'ram' | 'idb' | 'disk' } | null> {
  const key = normalizeWaveformKey(canonicalInput);
  const fullKey = `${projectId ?? 'global'}::${key}`;

  const fromRam = ramCache.get(fullKey) ?? ramCache.get(key);
  if (fromRam && fromRam.length > 0) {
    return { peaks: fromRam, tier: 'ram' };
  }

  const fromIdb = await idbGet(fullKey);
  if (fromIdb && fromIdb.length > 0) {
    ramCache.set(fullKey, fromIdb);
    return { peaks: fromIdb, tier: 'idb' };
  }

  if (projectId) {
    try {
      const disk = await engineApi.getWaveformCache(projectId, key);
      if (disk.hit && Array.isArray(disk.peaks) && disk.peaks.length > 0) {
        ramCache.set(fullKey, disk.peaks);
        void idbSet(fullKey, disk.peaks);
        return { peaks: disk.peaks, tier: 'disk' };
      }
    } catch {
      // non-fatal
    }
  }
  return null;
}

export async function saveCachedWaveformPeaks(
  projectId: string | null | undefined,
  canonicalInput: string,
  peaks: number[],
  sampleRate = 48000
): Promise<void> {
  if (!peaks.length) return;
  const key = normalizeWaveformKey(canonicalInput);
  const fullKey = `${projectId ?? 'global'}::${key}`;
  ramCache.set(fullKey, peaks);
  ramCache.set(key, peaks);
  void idbSet(fullKey, peaks);
  if (projectId) {
    void engineApi.saveWaveformCache(projectId, key, peaks, sampleRate).catch(() => {});
  }
}

export function clearWaveformMemoryCache(): void {
  ramCache.clear();
}
