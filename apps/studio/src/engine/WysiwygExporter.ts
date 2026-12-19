import {
  US_PER_SEC,
  mapLocalTimelineToSourceUs,
  resolveEffectiveClips,
  type Clip,
  type LoadedLutTextureLike,
  type Project,
} from './wysiwyg-helpers';
import { assetMediaUrl, engineApi } from './api';
import { preloadOverlaysForClips, renderAllOverlays2D } from './OverlayRenderer';
import { WebGLCompositor, type LoadedLutTexture } from './WebGLCompositor';

function seekVideoExact(video: HTMLVideoElement, targetSec: number): Promise<void> {
  return new Promise((resolve) => {
    const clamped = Math.max(0, Math.min(Number.isFinite(video.duration) ? video.duration : targetSec, targetSec));
    if (Math.abs(video.currentTime - clamped) < 0.004 && video.readyState >= 2) {
      resolve();
      return;
    }
    let done = false;
    const finish = () => {
      if (done) return;
      done = true;
      video.removeEventListener('seeked', onSeeked);
      clearTimeout(timer);
      resolve();
    };
    const onSeeked = () => finish();
    const timer = setTimeout(finish, 450);
    video.addEventListener('seeked', onSeeked);
    video.currentTime = clamped;
  });
}

async function loadExportMediaMaps(project: Project, clips: Clip[]) {
  const mediaMap = new Map<string, HTMLVideoElement | HTMLImageElement>();
  const maskMap = new Map<string, HTMLVideoElement>();
  await Promise.all(
    clips
      .filter((c) => c.assetId && (c.kind === 'video' || c.kind === 'image') && project.assets[c.assetId])
      .map(async (clip) => {
        const asset = project.assets[clip.assetId!]!;
        const srcUrl = assetMediaUrl(asset.id, 'source');
        if (clip.kind === 'image') {
          const img = new Image();
          img.crossOrigin = 'anonymous';
          await new Promise<void>((res) => {
            img.onload = () => res();
            img.onerror = () => res();
            img.src = srcUrl;
          });
          mediaMap.set(clip.id, img);
        } else {
          const vid = document.createElement('video');
          vid.crossOrigin = 'anonymous';
          vid.muted = true;
          vid.preload = 'auto';
          await new Promise<void>((res) => {
            vid.onloadeddata = () => res();
            vid.onerror = () => res();
            vid.src = srcUrl;
          });
          mediaMap.set(clip.id, vid);
        }
        if (clip.aiMattingEnabled && asset.mattingMaskPath) {
          const mVid = document.createElement('video');
          mVid.crossOrigin = 'anonymous';
          mVid.muted = true;
          mVid.preload = 'auto';
          await new Promise<void>((res) => {
            mVid.onloadeddata = () => res();
            mVid.onerror = () => res();
            mVid.src = assetMediaUrl(asset.id, 'mask');
          });
          maskMap.set(clip.id, mVid);
        }
      })
  );
  return { mediaMap, maskMap };
}

function disposeMediaMaps(
  compositor: WebGLCompositor,
  mediaMap: Map<string, HTMLVideoElement | HTMLImageElement>,
  maskMap: Map<string, HTMLVideoElement>
): void {
  compositor.dispose();
  mediaMap.forEach((el) => {
    if (el instanceof HTMLVideoElement) {
      el.pause();
      el.removeAttribute('src');
      el.load();
    }
  });
  maskMap.forEach((el) => {
    el.pause();
    el.removeAttribute('src');
    el.load();
  });
}

function selectH264CodecString(width: number, height: number, fps: number): string {
  const macroblocks = Math.ceil(width / 16) * Math.ceil(height / 16);
  const mbPerSec = macroblocks * fps;
  // Level 4.0 (0x28): <= 8192 MB, <= 245760 MB/s (1080p@30)
  // Level 4.2 (0x2a): <= 8704 MB, <= 522240 MB/s (1080p@60)
  // Level 5.1 (0x33): <= 36864 MB, <= 983040 MB/s (4K@30)
  // Level 5.2 (0x34): <= 36864 MB, <= 2073600 MB/s (4K@60)
  if (macroblocks <= 8192 && mbPerSec <= 245_760) return 'avc1.4d0028'; // Main L4.0
  if (macroblocks <= 8704 && mbPerSec <= 522_240) return 'avc1.4d002a'; // Main L4.2
  if (mbPerSec <= 983_040) return 'avc1.640033'; // High L5.1
  return 'avc1.640034'; // High L5.2
}

async function canUseWebCodecsH264(width: number, height: number, fps: number): Promise<string | null> {
  if (typeof VideoEncoder === 'undefined' || typeof VideoFrame === 'undefined') return null;
  if (width % 2 !== 0 || height % 2 !== 0) return null;
  const primary = selectH264CodecString(width, height, fps);
  const candidates = [primary, 'avc1.640028', 'avc1.420028'];
  for (const codec of candidates) {
    try {
      const support = await VideoEncoder.isConfigSupported({
        codec,
        width,
        height,
        framerate: fps,
        bitrate: Math.max(4_000_000, Math.min(24_000_000, Math.round(width * height * fps * 0.14))),
        latencyMode: 'realtime',
        avc: { format: 'annexb' },
        hardwareAcceleration: 'prefer-hardware',
      } as VideoEncoderConfig);
      if (support.supported) return codec;
    } catch {
      // try next codec profile
    }
  }
  return null;
}

export async function exportCoverFramePng(
  project: Project,
  playheadUs: number,
  loadedLuts: Record<string, LoadedLutTextureLike>
): Promise<Blob> {
  const outW = project.settings.width;
  const outH = project.settings.height;
  const flat = resolveEffectiveClips(project);
  const activeVisual = flat.filter(
    (c) => (c.kind === 'video' || c.kind === 'image') && playheadUs >= c.timelineStartUs && playheadUs < c.timelineStartUs + c.durationUs
  );

  const glCanvas = document.createElement('canvas');
  glCanvas.width = outW;
  glCanvas.height = outH;
  const compositor = new WebGLCompositor(glCanvas);
  Object.values(loadedLuts).forEach((l) => compositor.uploadLut(l as LoadedLutTexture));

  const outCanvas = document.createElement('canvas');
  outCanvas.width = outW;
  outCanvas.height = outH;
  const outCtx = outCanvas.getContext('2d')!;

  const [{ mediaMap, maskMap }] = await Promise.all([
    loadExportMediaMaps(project, activeVisual),
    preloadOverlaysForClips(flat),
  ]);
  try {
    await Promise.all(
      activeVisual.map(async (clip) => {
        const el = mediaMap.get(clip.id);
        const localUs = playheadUs - clip.timelineStartUs;
        const targetSec = mapLocalTimelineToSourceUs(clip, localUs) / US_PER_SEC;
        if (el instanceof HTMLVideoElement) await seekVideoExact(el, targetSec);
        const mVid = maskMap.get(clip.id);
        if (mVid) await seekVideoExact(mVid, targetSec);
      })
    );
    compositor.renderFrame(project, playheadUs, mediaMap, maskMap, { forceUpload: true, skipGlow: true });
    outCtx.clearRect(0, 0, outW, outH);
    outCtx.drawImage(glCanvas, 0, 0, outW, outH);
    renderAllOverlays2D(outCtx, flat, playheadUs, outW, outH, { burnSubtitles: true });
    return await new Promise<Blob>((resolve, reject) => {
      outCanvas.toBlob((blob) => (blob ? resolve(blob) : reject(new Error('PNG encode failed'))), 'image/png');
    });
  } finally {
    disposeMediaMaps(compositor, mediaMap, maskMap);
  }
}

export async function runWysiwygClientExport(
  project: Project,
  options: {
    codec: 'h264' | 'hevc' | 'prores';
    tenBitHevc?: boolean;
    width?: number;
    height?: number;
    fps: number;
    burnSubtitles: boolean;
    loudnorm: boolean;
    rangeStartUs?: number | null;
    rangeEndUs?: number | null;
    existingJobId?: string | null;
    preferWebCodecs?: boolean;
    loadedLuts: Record<string, LoadedLutTextureLike>;
    onJobCreated: (jobId: string) => void;
    onProgress: (pct: number, speed: string) => void;
    shouldCancel: () => boolean;
  }
): Promise<{ outputPath: string; modeUsed: string; durationMs: number; fileSizeBytes: number }> {
  const outW = Math.max(2, (options.width || project.settings.width) & ~1);
  const outH = Math.max(2, (options.height || project.settings.height) & ~1);
  const fps = options.fps || project.settings.fps || 30;
  const flat = resolveEffectiveClips(project);

  const hasRange =
    options.rangeStartUs != null &&
    options.rangeEndUs != null &&
    options.rangeEndUs > options.rangeStartUs + 100_000;
  const rStart = hasRange ? Math.max(0, options.rangeStartUs!) : 0;
  const rEnd = hasRange
    ? options.rangeEndUs!
    : Math.max(US_PER_SEC, flat.reduce((m, c) => Math.max(m, c.timelineStartUs + c.durationUs), 0));

  const webCodecsCodec =
    options.preferWebCodecs !== false && options.codec === 'h264'
      ? await canUseWebCodecsH264(outW, outH, fps)
      : null;

  // Strictly ordered upload queue:
  // - Over WebSocket: pipelined up to MAX_IN_FLIGHT=3 (TCP guarantees in-order arrival on single WS).
  // - Over HTTP fallback: serialized chain so frames/NALUs NEVER arrive out of order at FFmpeg!
  let jobId = options.existingJobId || '';
  let wsPipe: Awaited<ReturnType<typeof engineApi.openWysiwygFramePipeSocket>> = null;
  const MAX_IN_FLIGHT = 3;
  const pendingUploads: Array<Promise<void>> = [];
  let httpChain: Promise<void> = Promise.resolve();
  let uploadErr: Error | null = null;

  const scheduleChunkUpload = (bytes: Uint8Array): Promise<void> => {
    let p: Promise<void>;
    if (wsPipe) {
      p = wsPipe.sendFrame(bytes);
    } else {
      httpChain = httpChain.then(() => engineApi.sendWysiwygFrame(jobId, bytes));
      p = httpChain;
    }
    const tracked = p.catch((e) => {
      if (!uploadErr) uploadErr = e instanceof Error ? e : new Error(String(e));
    });
    pendingUploads.push(tracked);
    return tracked;
  };

  const applyBackpressure = async (): Promise<void> => {
    while (pendingUploads.length >= MAX_IN_FLIGHT) {
      await pendingUploads.shift();
      if (uploadErr) throw uploadErr;
    }
  };

  const drainUploads = async (): Promise<void> => {
    while (pendingUploads.length > 0) {
      await pendingUploads.shift();
    }
    if (uploadErr) throw uploadErr;
  };

  // Configure & probe-flush WebCodecs H.264 encoder BEFORE spawning/attaching the server FFmpeg pipe so
  // both synchronous and asynchronous GPU configure() failures cleanly negotiate 'rgba' instead of mismatching!
  let encoder: VideoEncoder | null = null;
  let encoderErr: Error | null = null;
  if (webCodecsCodec) {
    let probeEnc: VideoEncoder | null = null;
    try {
      probeEnc = new VideoEncoder({
        output: (chunk) => {
          const buf = new Uint8Array(chunk.byteLength);
          chunk.copyTo(buf);
          scheduleChunkUpload(buf);
        },
        error: (e) => {
          encoderErr = e instanceof Error ? e : new Error(String(e));
        },
      });
      probeEnc.configure({
        codec: webCodecsCodec,
        width: outW,
        height: outH,
        framerate: fps,
        bitrate: Math.max(4_000_000, Math.min(24_000_000, Math.round(outW * outH * fps * 0.14))),
        latencyMode: 'realtime',
        avc: { format: 'annexb' },
        hardwareAcceleration: 'prefer-hardware',
      } as VideoEncoderConfig);
      // Zero-frame flush drains the codec control queue so async GPU init errors surface BEFORE attach-pipe
      await probeEnc.flush();
      if (encoderErr || probeEnc.state !== 'configured') {
        throw encoderErr ?? new Error(`VideoEncoder entered state=${probeEnc.state}`);
      }
      encoder = probeEnc;
      probeEnc = null;
    } catch {
      if (probeEnc) {
        try {
          if (probeEnc.state !== 'closed') probeEnc.close();
        } catch {
          // ignore
        }
      }
      encoder = null;
      encoderErr = null;
    }
  }
  let useWebCodecs = Boolean(encoder);

  let compositor: WebGLCompositor | null = null;
  let mediaMap = new Map<string, HTMLVideoElement | HTMLImageElement>();
  let maskMap = new Map<string, HTMLVideoElement>();

  try {
    const desiredInputFormat: 'h264' | 'rgba' = useWebCodecs ? 'h264' : 'rgba';
    if (jobId) {
      // Headless WYSIWYG job: report negotiated format so server spawns FFmpeg with exact inputFormat
      const attached = await engineApi.attachWysiwygPipe(jobId, desiredInputFormat);
      if (attached.inputFormat !== 'h264' && encoder) {
        try {
          if (encoder.state !== 'closed') encoder.close();
        } catch {
          // ignore
        }
        encoder = null;
        useWebCodecs = false;
      }
    } else {
      const started = await engineApi.startExport(project.id, {
        mode: 'wysiwyg-pipe',
        inputFormat: desiredInputFormat,
        codec: options.codec,
        tenBitHevc: options.tenBitHevc,
        width: outW,
        height: outH,
        fps,
        burnSubtitles: options.burnSubtitles,
        loudnorm: options.loudnorm,
        rangeStartUs: hasRange ? rStart : null,
        rangeEndUs: hasRange ? rEnd : null,
      });
      jobId = started.jobId;
    }
    options.onJobCreated(jobId);

    const glCanvas = document.createElement('canvas');
    glCanvas.width = outW;
    glCanvas.height = outH;
    compositor = new WebGLCompositor(glCanvas);
    Object.values(options.loadedLuts).forEach((l) => compositor!.uploadLut(l as LoadedLutTexture));

    const outCanvas = document.createElement('canvas');
    outCanvas.width = outW;
    outCanvas.height = outH;
    const outCtx = outCanvas.getContext('2d', { willReadFrequently: !useWebCodecs })!;
    const behindCanvas = document.createElement('canvas');
    behindCanvas.width = outW;
    behindCanvas.height = outH;
    const behindCtx = behindCanvas.getContext('2d')!;

    const [loadedMaps] = await Promise.all([
      loadExportMediaMaps(project, flat),
      preloadOverlaysForClips(flat),
    ]);
    mediaMap = loadedMaps.mediaMap;
    maskMap = loadedMaps.maskMap;
    wsPipe = await engineApi.openWysiwygFramePipeSocket(jobId);

    const spanUs = Math.max(US_PER_SEC, rEnd - rStart);
    const totalFrames = Math.max(1, Math.round((spanUs / US_PER_SEC) * fps));
    const frameDurUs = Math.round(US_PER_SEC / fps);
    const t0 = performance.now();

    for (let f = 0; f < totalFrames; f++) {
      if (encoderErr) throw encoderErr;
      if (uploadErr) throw uploadErr;
      if (options.shouldCancel()) {
        await engineApi.cancelExport(jobId).catch(() => {});
        throw new Error('Đã hủy xuất video');
      }
      const curUs = rStart + Math.round((f / fps) * US_PER_SEC);
      const activeVisual = flat.filter(
        (c) => (c.kind === 'video' || c.kind === 'image') && curUs >= c.timelineStartUs && curUs < c.timelineStartUs + c.durationUs
      );

      await Promise.all(
        activeVisual.map(async (clip) => {
          const el = mediaMap.get(clip.id);
          const localUs = curUs - clip.timelineStartUs;
          const targetSec = mapLocalTimelineToSourceUs(clip, localUs) / US_PER_SEC;
          if (el instanceof HTMLVideoElement) {
            await seekVideoExact(el, targetSec);
          }
          const mVid = maskMap.get(clip.id);
          if (mVid) {
            await seekVideoExact(mVid, targetSec);
          }
        })
      );

      const hasBehind = flat.some(
        (c) => c.kind === 'text' && c.text?.behindSubject && curUs >= c.timelineStartUs && curUs < c.timelineStartUs + c.durationUs
      );
      if (hasBehind) {
        renderAllOverlays2D(behindCtx, flat, curUs, outW, outH, {
          burnSubtitles: options.burnSubtitles,
          layerFilter: 'behind',
        });
      }

      compositor.renderFrame(project, curUs, mediaMap, maskMap, {
        forceUpload: true,
        skipGlow: true,
        behindOverlayCanvas: hasBehind ? behindCanvas : null,
      });
      outCtx.clearRect(0, 0, outW, outH);
      outCtx.drawImage(glCanvas, 0, 0, outW, outH);

      renderAllOverlays2D(outCtx, flat, curUs, outW, outH, {
        burnSubtitles: options.burnSubtitles,
        layerFilter: 'front',
        skipClear: true,
      });

      if (encoder) {
        while (encoder.encodeQueueSize > 6) {
          await new Promise((r) => setTimeout(r, 4));
        }
        await applyBackpressure();
        const vf = new VideoFrame(outCanvas, {
          timestamp: f * frameDurUs,
          duration: frameDurUs,
        });
        encoder.encode(vf, { keyFrame: f % Math.max(1, fps * 2) === 0 });
        vf.close();
      } else {
        const rgba = outCtx.getImageData(0, 0, outW, outH).data;
        const copy = new Uint8Array(rgba.byteLength);
        copy.set(rgba);
        scheduleChunkUpload(copy);
        await applyBackpressure();
      }

      const elapsedSec = Math.max(0.05, (performance.now() - t0) / 1000);
      const effFps = ((f + 1) / elapsedSec).toFixed(1);
      const tag = encoder ? '⚡WebCodecs' : wsPipe ? '⚡WS-Pipe' : 'HTTP';
      options.onProgress(
        Math.min(98, Math.round(((f + 1) / totalFrames) * 100)),
        `Frame ${f + 1}/${totalFrames} · ${effFps} fps ${tag}`
      );
    }

    if (encoder) {
      await encoder.flush();
      if (encoderErr) throw encoderErr;
    }
    await drainUploads();

    const finished = await engineApi.finishWysiwygFrames(jobId);
    options.onProgress(100, '100%');
    return finished.result;
  } finally {
    try {
      if (encoder && encoder.state !== 'closed') encoder.close();
    } catch {
      // ignore
    }
    wsPipe?.close();
    if (compositor) {
      disposeMediaMaps(compositor, mediaMap, maskMap);
    }
  }
}
