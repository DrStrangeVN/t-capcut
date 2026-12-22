import os from 'node:os';
import path from 'node:path';
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import type { ExportResult } from './exporter.js';

export interface HeadlessWysiwygRenderOptions {
  serverBaseUrl: string;
  sessionToken: string;
  projectId: string;
  jobId: string;
  codec: 'h264' | 'hevc' | 'prores';
  tenBitHevc?: boolean;
  fps: number;
  width: number;
  height: number;
  burnSubtitles: boolean;
  loudnorm: boolean;
  rangeStartUs?: number | null;
  rangeEndUs?: number | null;
  preferWebCodecs?: boolean;
  timeoutMs?: number;
  waitForJobCompletion: (onAdvance: () => void) => Promise<ExportResult>;
}

const MACOS_CHROMIUM_CANDIDATES = [
  process.env.TCAPCUT_CHROME_BIN,
  '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
  '/Applications/Chromium.app/Contents/MacOS/Chromium',
  '/Applications/Brave Browser.app/Contents/MacOS/Brave Browser',
  '/Applications/Microsoft Edge.app/Contents/MacOS/Microsoft Edge',
  '/Applications/Google Chrome Canary.app/Contents/MacOS/Google Chrome Canary',
].filter((x): x is string => Boolean(x));

export function findHeadlessBrowserBinary(): string | null {
  for (const candidate of MACOS_CHROMIUM_CANDIDATES) {
    if (fs.existsSync(candidate)) return candidate;
  }
  return null;
}

/**
 * Spawns a GPU-enabled headless Chromium instance pointing at Studio's `?headlessRender=1` mode,
 * which runs the exact same WebGL2 compositor + OverlayRenderer (GIF/WebP/Lottie/WordArt/Karaoke)
 * and pipes frames over WebSocket directly into FFmpeg VideoToolbox!
 */
export async function runHeadlessBrowserWysiwygRender(
  opts: HeadlessWysiwygRenderOptions
): Promise<ExportResult> {
  const chromeBin = findHeadlessBrowserBinary();
  if (!chromeBin) {
    throw new Error('No headless Chromium/Chrome browser found on this Mac');
  }

  const params = new URLSearchParams({
    headlessRender: '1',
    projectId: opts.projectId,
    jobId: opts.jobId,
    token: opts.sessionToken,
    codec: opts.codec,
    fps: String(opts.fps),
    width: String(opts.width),
    height: String(opts.height),
    burnSubtitles: opts.burnSubtitles ? '1' : '0',
    loudnorm: opts.loudnorm ? '1' : '0',
  });
  if (opts.tenBitHevc) params.set('tenBitHevc', '1');
  params.set('preferWebCodecs', opts.preferWebCodecs === false ? '0' : '1');
  if (opts.rangeStartUs != null) params.set('rangeStartUs', String(opts.rangeStartUs));
  if (opts.rangeEndUs != null) params.set('rangeEndUs', String(opts.rangeEndUs));

  const targetUrl = `${opts.serverBaseUrl.replace(/\/$/, '')}/?${params.toString()}`;
  const timeoutMs = opts.timeoutMs ?? 240_000;

  // Concurrent jobs must not contend for a Chrome profile or inherit a desktop session.
  const profile = fs.mkdtempSync(path.join(os.tmpdir(), 'tcapcut-chrome-'));
  const chromeArgs = [
    `--user-data-dir=${profile}`,
    '--headless=new',
    '--no-first-run',
    '--no-default-browser-check',
    '--disable-background-timer-throttling',
    '--disable-backgrounding-occluded-windows',
    '--disable-renderer-backgrounding',
    '--autoplay-policy=no-user-gesture-required',
    '--enable-webgl',
    '--ignore-gpu-blocklist',
    '--use-gl=angle',
    '--use-angle=metal',
    '--window-size=1280,720',
    '--disable-extensions',
    targetUrl,
  ];

  const proc = spawn(chromeBin, chromeArgs, { stdio: ['ignore', 'pipe', 'pipe'] });
  let stderrTail = '';
  proc.stderr?.on('data', (d: Buffer) => {
    stderrTail = (stderrTail + d.toString('utf8')).slice(-2048);
  });

  let forceKill: NodeJS.Timeout | undefined;
  proc.once('close', () => {
    if (forceKill) clearTimeout(forceKill);
    void fs.promises.rm(profile, { recursive:true, force:true, maxRetries:4 }).catch(() => {});
  });
  const killChrome = () => {
    if (proc.exitCode !== null || proc.signalCode !== null || !proc.pid) return;
    proc.kill('SIGTERM');
    forceKill = setTimeout(() => {
      if (proc.exitCode === null && proc.signalCode === null) proc.kill('SIGKILL');
    }, 1500);
    forceKill.unref();
  };

  let timer: NodeJS.Timeout | null = null;
  try {
    const result = await Promise.race([
      opts.waitForJobCompletion(() => timer?.refresh()),
      new Promise<never>((_, reject) => {
        timer = setTimeout(() => {
          reject(new Error(`Headless WYSIWYG render made no progress for ${Math.round(timeoutMs / 1000)}s`));
        }, timeoutMs);
      }),
      new Promise<never>((_, reject) => {
        proc.once('error', (err) => reject(new Error(`Headless Chrome spawn failed: ${err.message}`)));
        proc.once('exit', (code) => {
          // Give job promise 350ms to settle if Chrome exited right after finish-frames
          setTimeout(() => {
            reject(new Error(`Headless Chrome exited early (code=${code}): ${stderrTail.trim()}`));
          }, 350);
        });
      }),
    ]);
    return {
      ...result,
      modeUsed: 'wysiwyg-headless',
    };
  } finally {
    if (timer) clearTimeout(timer);
    killChrome();
  }
}
