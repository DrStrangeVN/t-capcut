import { ExportFrameBuffer } from './export-buffer.js';
import crypto from 'node:crypto';
import fs from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import type { AddressInfo } from 'node:net';
import type { MediaAsset, Project } from '@t-capcut/schema';
import { getAiCapabilities } from './ai.js';
import { ProjectDatabase } from './db.js';
import { startWysiwygPipeExport, type ExportResult } from './exporter.js';
import { findHeadlessBrowserBinary, runHeadlessBrowserWysiwygRender } from './headless-render.js';
import { LEGACY_TOOL_ALIASES, MCP_TOOLS_V2, TCapCutMcpCore, type HeadlessRenderRequestOptions, type McpJsonRpcRequest } from './mcp-core.js';
import {
  TCapCutMuseRemoteStore,
  classifyTCapCutToolTier,
  hasRemoteProxyHeaders,
  isAllowedLoopbackHost,
  isAllowedLoopbackOrigin,
  isAllowedRemoteHost,
  isAllowedRemoteOrigin,
  isAllowedTailscaleHost,
  isValidPermissionTier,
  resolveDefaultSecurityDir,
  resolveTCapCutMcpPort,
  tierAllows,
  verifyBearerHeader,
} from './mcp/muse-remote.js';
import { detectLocalTtsCapabilities } from './tts.js';
import {
  LOCAL_ORIGIN_RE,
  MIME_MAP,
  corsHeadersFor,
  readJsonBody,
  sendJson,
  serveMediaWithRange,
  type ExportJobListener,
  type ExportJobRecord,
  type ServerRouteContext,
} from './routes/http-utils.js';
import { handleAiV9Routes } from './routes/routes-ai-v9.js';
import { handleExportInteropRoutes } from './routes/routes-export-interop.js';
import { handleMediaPresetsRoutes } from './routes/routes-media-presets.js';
import { handleProjectRoutes } from './routes/routes-projects.js';
import { handleV11Routes } from './routes/routes-v11.js';
import { handleV12Routes } from './routes/routes-v12.js';
import { ExportContentCacheManager } from './export-cache-v12.js';
import { FootageCutJobManager } from './footage-finder.js';
import { probeMedia } from './media.js';
import { WirelessLanImportManager } from './v11-synth-wireless.js';
import { WatchFolderManager } from './watch-folder.js';

export interface EnginePaths {
  projectRoot: string;
  dataDir: string;
  studioDistDir?: string;
  presetsAssetsDir?: string;
  securityDir?: string;
}

type StudioEventListener = (event: string, data: unknown) => void;

export class TCapCutEngineServer {
  db: ProjectDatabase;
  paths: EnginePaths;
  cacheDir: string;
  mediaDir: string;
  exportsDir: string;
  modelsDir: string;
  lutsDir: string;
  tempDir: string;
  presetsAssetsDir: string;
  sessionToken: string;
  mcpCore: TCapCutMcpCore;
  museRemote: TCapCutMuseRemoteStore;
  museSessions: Set<string> = new Set();
  mcpBearerToken: string;
  mcpRequireAuth = false;
  activePort = resolveTCapCutMcpPort();
  studioEventListeners: Set<StudioEventListener> = new Set();
  registeredAssets: Map<string, MediaAsset> = new Map();
  exportJobs: Map<string, ExportJobRecord> = new Map();
  watchFolders: WatchFolderManager;
  wireless: WirelessLanImportManager;
  footageJobs: FootageCutJobManager;
  exportCache: ExportContentCacheManager;
  voiceAbortControllers: Map<string, AbortController> = new Map();
  server: http.Server | null = null;

  constructor(paths: EnginePaths, sessionToken?: string) {
    this.paths = paths;
    this.sessionToken = sessionToken || process.env.TCAPCUT_SESSION_TOKEN || crypto.randomBytes(24).toString('hex');
    this.mcpBearerToken = process.env.TCAPCUT_MCP_TOKEN || crypto.randomBytes(16).toString('hex');
    this.mcpRequireAuth = process.env.TCAPCUT_MCP_REQUIRE_AUTH === '1';
    this.cacheDir = path.join(paths.dataDir, 'cache');
    this.mediaDir = path.join(paths.dataDir, 'media');
    this.exportsDir = path.join(paths.dataDir, 'exports');
    this.modelsDir = path.join(paths.dataDir, 'models');
    this.lutsDir = path.join(paths.dataDir, 'luts');
    this.tempDir = path.join(paths.dataDir, 'tmp');

    const assetCandidates = [
      paths.presetsAssetsDir,
      process.env.TCAPCUT_PRESETS_ASSETS,
      path.join(paths.projectRoot, 'packages', 'presets', 'assets'),
      path.join(paths.projectRoot, 'presets-assets'),
    ].filter((x): x is string => Boolean(x));
    this.presetsAssetsDir = assetCandidates.find((d) => fs.existsSync(d)) ?? assetCandidates[0] ?? path.join(paths.projectRoot, 'packages', 'presets', 'assets');

    [this.cacheDir, this.mediaDir, this.exportsDir, this.modelsDir, this.lutsDir, this.tempDir].forEach((d) => fs.mkdirSync(d, { recursive: true }));
    this.db = new ProjectDatabase(path.join(paths.dataDir, 'tcapcut.sqlite'));
    if (this.db.listProjects().length === 0) {
      this.db.createProject('proj_default', 'T-CapCut Studio Demo');
    }

    this.museRemote = new TCapCutMuseRemoteStore({
      securityDir: paths.securityDir ?? resolveDefaultSecurityDir(paths.dataDir),
    });

    this.watchFolders = new WatchFolderManager({
      db: this.db,
      dataDir: paths.dataDir,
      cacheDir: this.cacheDir,
      exportsDir: this.exportsDir,
      tempDir: this.tempDir,
      lutsDir: this.lutsDir,
      presetsAssetsDir: this.presetsAssetsDir,
      modelsDir: this.modelsDir,
      getVisionBinaryPath: () => getAiCapabilities(this.paths.projectRoot, this.modelsDir).visionBinaryPath,
      onEvent: (ev, data) => this.broadcastStudioEvent(ev, data),
    });

    this.footageJobs = new FootageCutJobManager(path.join(this.mediaDir, 'footage-cuts'));
    this.exportCache = new ExportContentCacheManager(this.cacheDir, this.db);

    this.wireless = new WirelessLanImportManager({
      mediaDir: this.mediaDir,
      onFileUploaded: async (projectId, savedPath, displayName) => {
        const assetId = `wphone_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`;
        const asset = await probeMedia(savedPath, assetId);
        asset.name = displayName;
        this.registeredAssets.set(asset.id, asset);
        const cur = this.db.getProject(projectId);
        if (cur) {
          const next = structuredClone(cur);
          next.assets[asset.id] = asset;
          const saved = this.db.applyProjectSnapshot(projectId, `Wireless Phone Import: ${displayName}`, next);
          this.broadcastStudioEvent('project-updated', {
            projectId: saved.id,
            project: saved,
            history: this.db.getHistory(saved.id),
            label: `Wireless Phone Import: ${displayName}`,
            source: 'wireless-phone',
            timestamp: Date.now(),
          });
          this.broadcastStudioEvent('wireless-upload', { projectId, asset });
        }
        return asset;
      },
    });

    this.mcpCore = new TCapCutMcpCore({
      db: this.db,
      dataDir: paths.dataDir,
      projectRoot: paths.projectRoot,
      presetsAssetsDir: this.presetsAssetsDir,
      watchFolders: this.watchFolders,
      onAssetRegistered: (asset) => {
        this.registeredAssets.set(asset.id, asset);
      },
      onProjectMutated: (projectId, project, label, source) => {
        Object.values(project.assets).forEach((a) => this.registeredAssets.set(a.id, a));
        this.broadcastStudioEvent('project-updated', {
          projectId,
          project,
          history: this.db.getHistory(projectId),
          label,
          source,
          timestamp: Date.now(),
        });
      },
      renderProjectHeadless: (project, options) => this.renderProjectHeadless(project, options),
    });
  }

  broadcastStudioEvent(event: string, data: unknown): void {
    for (const listener of this.studioEventListeners) {
      try {
        listener(event, data);
      } catch {
        // ignore closed listener
      }
    }
  }

  emitJobEvent(job: ExportJobRecord, event: string, data: unknown): void {
    for (const listener of job.listeners) {
      listener(event, data);
    }
  }

  /**
   * Renders a project headlessly via Chromium WebGL2 + Canvas2D piped into FFmpeg VideoToolbox
   * so MCP `tcapcut_render_project` achieves 100% Preview parity.
   */
  async renderProjectHeadless(project: Project, options: HeadlessRenderRequestOptions = {}): Promise<ExportResult> {
    if (!this.server) {
      throw new Error('Engine HTTP server must be running to execute headless WYSIWYG render');
    }
    const studioDist =
      this.paths.studioDistDir && fs.existsSync(this.paths.studioDistDir)
        ? this.paths.studioDistDir
        : path.join(this.paths.projectRoot, 'apps', 'studio', 'dist');
    if (!fs.existsSync(path.join(studioDist, 'index.html'))) {
      throw new Error(`Studio build not found at ${studioDist}; run pnpm build first`);
    }
    if (!this.paths.studioDistDir) {
      this.paths.studioDistDir = studioDist;
    }

    Object.values(project.assets).forEach((a) => this.registeredAssets.set(a.id, a));
    const safeTitle = project.name.replace(/[^a-zA-Z0-9_-]/g, '_');
    const outPath = options.outputPath || path.join(this.exportsDir, `${safeTitle}_wysiwyg_${Date.now()}.${options.codec === 'prores' ? 'mov' : 'mp4'}`);
    const codec = options.codec ?? 'h264';
    const fps = options.fps ?? project.settings.fps ?? 30;
    const width = options.width ?? project.settings.width;
    const height = options.height ?? project.settings.height;
    const burnSubtitles = options.burnSubtitles !== false;
    const loudnorm = options.loudnorm !== false;
    const allowWebCodecsH264 = options.preferWebCodecs !== false && codec === 'h264';

    const jobId = `hwys_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`;
    const abortController = new AbortController();
    const job: ExportJobRecord = {
      id: jobId,
      status: 'running',
      progress: { percent: 0, outTimeUs: 0, fps: 0, speed: '0x', totalSizeBytes: 0 },
      abortController,
      listeners: new Set(),
      attachPipe: (requestedFormat: 'rgba' | 'h264') => {
        const effectiveFormat: 'rgba' | 'h264' =
          allowWebCodecsH264 && requestedFormat === 'h264' ? 'h264' : 'rgba';
        if (!job.pipeSession) {
          job.pipeInputFormat = effectiveFormat;
          job.pipeSession = startWysiwygPipeExport(project, {
            mode: 'wysiwyg-pipe',
            inputFormat: effectiveFormat,
            codec,
            tenBitHevc: options.tenBitHevc,
            width,
            height,
            fps,
            burnSubtitles,
            loudnorm,
            rangeStartUs: options.rangeStartUs ?? null,
            rangeEndUs: options.rangeEndUs ?? null,
            lutsDir: this.lutsDir,
            presetsAssetsDir: this.presetsAssetsDir,
            modelsDir: this.modelsDir,
            outputPath: outPath,
            abortSignal: abortController.signal,
            onProgress: (ev) => {
              job.progress = ev;
              this.emitJobEvent(job, 'progress', ev);
            },
          });
        }
        return { inputFormat: job.pipeInputFormat ?? effectiveFormat, outputPath: outPath };
      },
    };
    this.exportJobs.set(jobId, job);

    const waitForJobCompletion = (onAdvance: () => void) =>
      new Promise<ExportResult>((resolve, reject) => {
        if (job.status === 'done' && job.result) {
          resolve(job.result);
          return;
        }
        let lastTime = 0;
        let lastSize = 0;
        const listener: ExportJobListener = (ev, data) => {
          if (ev === 'progress') {
            const { outTimeUs, totalSizeBytes } = job.progress;
            if (outTimeUs > lastTime || totalSizeBytes > lastSize) {
              lastTime = Math.max(lastTime, outTimeUs);
              lastSize = Math.max(lastSize, totalSizeBytes);
              onAdvance();
            }
          } else if (ev === 'done') {
            job.listeners.delete(listener);
            resolve((data as { result: ExportResult }).result);
          } else if (ev === 'error' || ev === 'cancelled') {
            job.listeners.delete(listener);
            reject(new Error((data as { error?: string }).error || 'Headless render cancelled'));
          }
        };
        job.listeners.add(listener);
      });

    try {
      const rendered = await runHeadlessBrowserWysiwygRender({
        serverBaseUrl: `http://127.0.0.1:${this.activePort}`,
        sessionToken: this.sessionToken,
        projectId: project.id,
        jobId,
        codec,
        tenBitHevc: options.tenBitHevc,
        fps,
        width,
        height,
        burnSubtitles,
        loudnorm,
        rangeStartUs: options.rangeStartUs,
        rangeEndUs: options.rangeEndUs,
        preferWebCodecs: allowWebCodecsH264,
        waitForJobCompletion,
      });
      return {
        ...rendered,
        modeUsed: job.pipeInputFormat === 'h264' ? 'wysiwyg-headless-webcodecs' : 'wysiwyg-headless',
      };
    } catch (err) {
      job.pipeSession?.cancel();
      throw err;
    } finally {
      job.listeners.clear();
      this.exportJobs.delete(jobId);
    }
  }

  writeRuntimeDiscoveryFile(port: number): void {
    if (process.env.TCAPCUT_SKIP_RUNTIME_FILE === '1') return;
    const payload = JSON.stringify(
      {
        version: '12.1.0',
        port,
        url: `http://127.0.0.1:${port}`,
        mcpUrl: `http://127.0.0.1:${port}/mcp`,
        dataDir: this.paths.dataDir,
        pid: process.pid,
        updatedAt: Date.now(),
      },
      null,
      2
    );
    try {
      fs.writeFileSync(path.join(this.paths.dataDir, 'runtime.json'), payload, 'utf8');
      fs.writeFileSync(path.join(os.homedir(), '.tcapcut-runtime.json'), payload, 'utf8');
    } catch {
      // non-fatal
    }
  }

  removeRuntimeDiscoveryFile(): void {
    if (process.env.TCAPCUT_SKIP_RUNTIME_FILE === '1') return;
    for (const f of [path.join(this.paths.dataDir, 'runtime.json'), path.join(os.homedir(), '.tcapcut-runtime.json')]) {
      try {
        if (fs.existsSync(f)) {
          const parsed = JSON.parse(fs.readFileSync(f, 'utf8')) as { pid?: number };
          if (parsed.pid === process.pid) fs.unlinkSync(f);
        }
      } catch {
        // ignore
      }
    }
  }

  isAuthorized(req: http.IncomingMessage, reqUrl: URL): boolean {
    const headerToken = req.headers['x-tcapcut-token'];
    const queryToken = reqUrl.searchParams.get('token');
    return headerToken === this.sessionToken || queryToken === this.sessionToken;
  }

  resolveAssetVariantPath(assetId: string, variant: string): string | null {
    const asset = this.registeredAssets.get(assetId) ?? this.db.findAssetById(assetId);
    if (!asset) return null;
    this.registeredAssets.set(assetId, asset);
    if (variant === 'proxy' && asset.proxyPath) return asset.proxyPath;
    if (variant === 'mask' && asset.mattingMaskPath) return asset.mattingMaskPath;
    if (variant === 'strip' && asset.thumbnailStripPath) return asset.thumbnailStripPath;
    if (variant === 'waveform' && asset.waveformPath) return asset.waveformPath;
    return asset.sourcePath;
  }

  isAllowedStreamPath(candidatePath: string): boolean {
    let realTarget: string;
    try {
      realTarget = fs.realpathSync(candidatePath);
    } catch {
      return false;
    }
    for (const root of [this.paths.dataDir, this.presetsAssetsDir]) {
      try {
        const realRoot = fs.realpathSync(root);
        if (realTarget === realRoot || realTarget.startsWith(realRoot + path.sep)) return true;
      } catch {
        // ignore
      }
    }
    for (const asset of this.registeredAssets.values()) {
      const paths = [asset.sourcePath, asset.proxyPath, asset.mattingMaskPath, asset.thumbnailStripPath, asset.waveformPath].filter((p): p is string => Boolean(p));
      for (const p of paths) {
        try {
          if (fs.realpathSync(p) === realTarget) return true;
        } catch {
          // ignore
        }
      }
    }
    for (const summary of this.db.listProjects()) {
      const proj = this.db.getProject(summary.id);
      if (!proj) continue;
      for (const asset of Object.values(proj.assets)) {
        this.registeredAssets.set(asset.id, asset);
        if (asset.sourcePath) {
          try {
            if (fs.realpathSync(asset.sourcePath) === realTarget) return true;
          } catch {
            // ignore
          }
        }
      }
    }
    return false;
  }

  async start(port = resolveTCapCutMcpPort()): Promise<{ port: number; url: string }> {
    if (this.server) {
      const addr = this.server.address() as AddressInfo;
      return { port: addr.port, url: `http://127.0.0.1:${addr.port}` };
    }
    const srv = http.createServer(async (req, res) => {
      if (req.method === 'OPTIONS') {
        const reqPath = new URL(req.url ?? '/', 'http://127.0.0.1').pathname;
        if (reqPath === '/muse/mcp' || reqPath === '/muse/mcp/' || reqPath === '/mcp' || reqPath === '/mcp/') {
          const hostHdr = req.headers.host;
          const originHdr = req.headers.origin;
          if (!isAllowedRemoteHost(hostHdr) || !isAllowedRemoteOrigin(originHdr)) {
            res.writeHead(403, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' });
            res.end(JSON.stringify({ error: 'Forbidden: disallowed Host or Origin' }));
            return;
          }
          res.writeHead(204, this.museCorsHeaders(originHdr));
          res.end();
          return;
        }
        if (reqPath.startsWith('/v1/muse-mcp/')) {
          if (!this.isLoopbackManagementRequest(req)) {
            res.writeHead(403, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' });
            res.end(JSON.stringify({ error: 'Forbidden: management endpoints are loopback-only' }));
            return;
          }
          res.writeHead(204, { ...corsHeadersFor(req), 'Cache-Control': 'no-store' });
          res.end();
          return;
        }
        res.writeHead(204, corsHeadersFor(req));
        res.end();
        return;
      }
      try {
        await this.handleRequest(req, res);
      } catch (err) {
        const message = err instanceof Error ? err.message : String(err);
        sendJson(req, res, 500, { error: message });
      }
    });
    this.server = srv;
    await new Promise<void>((resolve, reject) => {
      const onErr = (err: NodeJS.ErrnoException) => {
        if (err.code === 'EADDRINUSE' && port !== 0) {
          srv.off('error', onErr);
          srv.listen(0, '127.0.0.1', () => resolve());
        } else {
          reject(err);
        }
      };
      srv.once('error', onErr);
      srv.listen(port, '127.0.0.1', () => {
        srv.off('error', onErr);
        resolve();
      });
    });

    const boundAddr = srv.address() as AddressInfo;
    this.activePort = boundAddr.port;
    this.writeRuntimeDiscoveryFile(this.activePort);

    // High-speed Binary WebSocket Pipe for Exact WYSIWYG Export (/ws/export/:jobId?token=...)
    srv.on('upgrade', (req, socket) => {
      const reqUrl = new URL(req.url ?? '/', 'http://127.0.0.1');
      const wsMatch = reqUrl.pathname.match(/^\/ws\/export\/([^/]+)$/);
      if (!wsMatch || !this.isAuthorized(req, reqUrl)) {
        socket.write('HTTP/1.1 401 Unauthorized\r\n\r\n');
        socket.destroy();
        return;
      }
      const job = this.exportJobs.get(decodeURIComponent(wsMatch[1]!));
      const wsKey = req.headers['sec-websocket-key'];
      if (!job || !job.pipeSession || !wsKey || Array.isArray(wsKey)) {
        socket.write('HTTP/1.1 404 Not Found\r\n\r\n');
        socket.destroy();
        return;
      }
      const accept = crypto.createHash('sha1').update(`${wsKey}258EAFA5-E914-47DA-95CA-C5AB0DC85B11`).digest('base64');
      socket.write(`HTTP/1.1 101 Switching Protocols\r\nUpgrade: websocket\r\nConnection: Upgrade\r\nSec-WebSocket-Accept: ${accept}\r\n\r\n`);
      const incoming = new ExportFrameBuffer();
      let processing = false;
      let fragOpcode = 0;
      let fragChunks: Buffer[] = [];
      const sendAck = (text: string) => {
        const p = Buffer.from(text, 'utf8');
        const hdr = p.length < 126 ? Buffer.from([0x81, p.length]) : Buffer.from([0x81, 126, (p.length >> 8) & 0xff, p.length & 0xff]);
        socket.write(Buffer.concat([hdr, p]));
      };
      const sendPong = (payload: Buffer) => {
        const p = payload.subarray(0, 125);
        socket.write(Buffer.concat([Buffer.from([0x8a, p.length]), p]));
      };
      const drainFrames = async () => {
        if (processing) return;
        processing = true;
        try {
          while (incoming.bytes.length >= 2) {
            const buf = incoming.bytes;
            const b0 = buf[0]!;
            const b1 = buf[1]!;
            const fin = (b0 & 0x80) !== 0;
            const opcode = b0 & 0x0f;
            const masked = (b1 & 0x80) !== 0;
            let payloadLen = b1 & 0x7f;
            let offset = 2;
            if (payloadLen === 126) {
              if (buf.length < 4) break;
              payloadLen = buf.readUInt16BE(2);
              offset = 4;
            } else if (payloadLen === 127) {
              if (buf.length < 10) break;
              payloadLen = Number(buf.readBigUInt64BE(2));
              offset = 10;
            }
            const maskLen = masked ? 4 : 0;
            if (buf.length < offset + maskLen + payloadLen) break;
            const payload = Buffer.from(buf.subarray(offset + maskLen, offset + maskLen + payloadLen));
            if (masked) {
              const mask = buf.subarray(offset, offset + 4);
              for (let i = 0; i < payload.length; i++) payload[i] = payload[i]! ^ mask[i & 3]!;
            }
            incoming.consume(offset + maskLen + payloadLen);
            if (opcode === 0x8) {
              socket.end();
              return;
            }
            if (opcode === 0x9) {
              sendPong(payload);
              continue;
            }
            if (opcode === 0xa) continue;
            if (opcode === 0x2) {
              if (fin) {
                if (job.pipeSession) {
                  await job.pipeSession.writeFrame(payload);
                  sendAck('ok');
                }
              } else {
                fragOpcode = 0x2;
                fragChunks = [payload];
              }
            } else if (opcode === 0x0 && fragOpcode === 0x2) {
              fragChunks.push(payload);
              if (fin) {
                const fullPayload = Buffer.concat(fragChunks);
                fragOpcode = 0;
                fragChunks = [];
                if (job.pipeSession) {
                  await job.pipeSession.writeFrame(fullPayload);
                  sendAck('ok');
                }
              }
            }
          }
        } catch {
          socket.destroy();
        } finally {
          processing = false;
        }
      };
      socket.on('data', (chunk: Buffer) => {
        incoming.append(chunk);
        void drainFrames();
      });
    });

    const addr = srv.address() as AddressInfo;
    return { port: addr.port, url: `http://127.0.0.1:${addr.port}` };
  }

  async stop(): Promise<void> {
    for (const job of this.exportJobs.values()) {
      if (job.status === 'running') {
        job.abortController.abort();
        job.pipeSession?.cancel();
      }
    }
    this.watchFolders.stopAll();
    this.wireless.stop();
    this.removeRuntimeDiscoveryFile();
    if (this.server) {
      const srv = this.server;
      await new Promise<void>((resolve) => srv.close(() => resolve()));
      this.server = null;
    }
    this.db.close();
  }

  private buildRouteContext(): ServerRouteContext {
    return {
      db: this.db,
      projectRoot: this.paths.projectRoot,
      dataDir: this.paths.dataDir,
      cacheDir: this.cacheDir,
      mediaDir: this.mediaDir,
      exportsDir: this.exportsDir,
      modelsDir: this.modelsDir,
      lutsDir: this.lutsDir,
      tempDir: this.tempDir,
      presetsAssetsDir: this.presetsAssetsDir,
      registeredAssets: this.registeredAssets,
      exportJobs: this.exportJobs,
      broadcastStudioEvent: (ev, data) => this.broadcastStudioEvent(ev, data),
      emitJobEvent: (job, ev, data) => this.emitJobEvent(job, ev, data),
      resolveAssetVariantPath: (id, v) => this.resolveAssetVariantPath(id, v),
      isAllowedStreamPath: (p) => this.isAllowedStreamPath(p),
      renderProjectHeadless: (p, opts) => this.renderProjectHeadless(p, opts),
      watchFolders: this.watchFolders,
      wireless: this.wireless,
      footageJobs: this.footageJobs,
      exportCache: this.exportCache,
      voiceAbortControllers: this.voiceAbortControllers,
    };
  }

  private museCorsHeaders(origin: string | undefined): Record<string, string> {
    const base: Record<string, string> = {
      'Cache-Control': 'no-store',
      'X-Content-Type-Options': 'nosniff',
    };
    if (origin && isAllowedRemoteOrigin(origin)) {
      base['Access-Control-Allow-Origin'] = origin;
      base.Vary = 'Origin';
      base['Access-Control-Allow-Headers'] = 'Content-Type, Authorization, Mcp-Session-Id, X-MCP-Client';
      base['Access-Control-Allow-Methods'] = 'POST, DELETE, OPTIONS';
      base['Access-Control-Expose-Headers'] = 'Mcp-Session-Id';
    }
    return base;
  }

  private sendMuseJson(
    req: http.IncomingMessage,
    res: http.ServerResponse,
    status: number,
    payload: unknown,
    extraHeaders?: Record<string, string>
  ): void {
    res.writeHead(status, {
      'Content-Type': 'application/json; charset=utf-8',
      ...this.museCorsHeaders(req.headers.origin),
      ...(extraHeaders ?? {}),
    });
    res.end(JSON.stringify(payload));
  }

  private isLoopbackManagementRequest(req: http.IncomingMessage): boolean {
    if (!isAllowedLoopbackHost(req.headers.host)) return false;
    if (hasRemoteProxyHeaders(req.headers)) return false;
    const origin = req.headers.origin;
    if (origin && !isAllowedLoopbackOrigin(origin)) return false;
    return true;
  }

  private async handleMuseManagementRoute(
    req: http.IncomingMessage,
    res: http.ServerResponse,
    reqUrl: URL,
    pathname: string
  ): Promise<void> {
    if (!this.isLoopbackManagementRequest(req)) {
      res.writeHead(403, {
        'Content-Type': 'application/json; charset=utf-8',
        'Cache-Control': 'no-store',
        'X-Content-Type-Options': 'nosniff',
      });
      res.end(JSON.stringify({ error: 'Forbidden: /v1/muse-mcp/* is strictly loopback-only' }));
      return;
    }

    const mgmtHeaders = {
      'Content-Type': 'application/json; charset=utf-8',
      'Cache-Control': 'no-store',
      'X-Content-Type-Options': 'nosniff',
      ...corsHeadersFor(req),
    };

    if (pathname === '/v1/muse-mcp/status' && req.method === 'GET') {
      const reveal = reqUrl.searchParams.get('reveal') === '1' || reqUrl.searchParams.get('reveal') === 'true';
      const snap = this.museRemote.getStatusSnapshot(this.activePort, MCP_TOOLS_V2, reveal);
      res.writeHead(200, mgmtHeaders);
      res.end(JSON.stringify(snap));
      return;
    }

    if (pathname === '/v1/muse-mcp/config' && req.method === 'POST') {
      let body: Record<string, unknown>;
      try {
        body = await readJsonBody<Record<string, unknown>>(req);
      } catch {
        res.writeHead(400, mgmtHeaders);
        res.end(JSON.stringify({ error: 'Invalid JSON body' }));
        return;
      }
      const patch: { enabled?: boolean; permission?: 'read_only' | 'safe_control' | 'full' } = {};
      if (typeof body.enabled === 'boolean') patch.enabled = body.enabled;
      else if (typeof body.remoteEnabled === 'boolean') patch.enabled = body.remoteEnabled;
      if (body.permission !== undefined) {
        if (!isValidPermissionTier(body.permission)) {
          res.writeHead(400, mgmtHeaders);
          res.end(JSON.stringify({ error: 'Invalid permission tier (expected read_only, safe_control, or full)' }));
          return;
        }
        patch.permission = body.permission;
      }
      this.museRemote.updateConfig(patch);
      const snap = this.museRemote.getStatusSnapshot(this.activePort, MCP_TOOLS_V2, false);
      res.writeHead(200, mgmtHeaders);
      res.end(JSON.stringify(snap));
      return;
    }

    if (pathname === '/v1/muse-mcp/rotate-token' && req.method === 'POST') {
      this.museRemote.rotateToken();
      const snap = this.museRemote.getStatusSnapshot(this.activePort, MCP_TOOLS_V2, true);
      res.writeHead(200, mgmtHeaders);
      res.end(JSON.stringify(snap));
      return;
    }

    res.writeHead(405, { ...mgmtHeaders, Allow: 'GET, POST' });
    res.end(JSON.stringify({ error: 'Method Not Allowed' }));
  }

  private async handleStrictMuseMcp(req: http.IncomingMessage, res: http.ServerResponse): Promise<void> {
    if (!isAllowedRemoteHost(req.headers.host)) {
      this.sendMuseJson(req, res, 403, { error: 'Forbidden: disallowed Host header' });
      return;
    }
    if (!isAllowedRemoteOrigin(req.headers.origin)) {
      this.sendMuseJson(req, res, 403, { error: 'Forbidden: disallowed Origin header' });
      return;
    }
    if (!verifyBearerHeader(req.headers.authorization, this.museRemote.revealToken())) {
      this.sendMuseJson(
        req,
        res,
        401,
        { jsonrpc: '2.0', id: null, error: { code: -32001, message: 'Unauthorized: missing or invalid Bearer token' } },
        { 'WWW-Authenticate': 'Bearer realm="t-capcut-muse-mcp"' }
      );
      return;
    }
    const cfg = this.museRemote.getConfig();
    if (!cfg.enabled) {
      this.sendMuseJson(req, res, 403, {
        jsonrpc: '2.0',
        id: null,
        error: { code: -32001, message: 'Muse Remote MCP is currently disabled' },
      });
      return;
    }

    if (req.method === 'GET') {
      this.sendMuseJson(
        req,
        res,
        405,
        { error: 'Method Not Allowed: Streamable HTTP requires POST or DELETE' },
        { Allow: 'POST, DELETE' }
      );
      return;
    }

    if (req.method === 'DELETE') {
      const sid = req.headers['mcp-session-id'];
      if (typeof sid === 'string' && sid) this.museSessions.delete(sid);
      res.writeHead(204, this.museCorsHeaders(req.headers.origin));
      res.end();
      return;
    }

    if (req.method !== 'POST') {
      this.sendMuseJson(req, res, 405, { error: 'Method Not Allowed' }, { Allow: 'POST, DELETE' });
      return;
    }

    let body: McpJsonRpcRequest | McpJsonRpcRequest[];
    try {
      body = await readJsonBody<McpJsonRpcRequest | McpJsonRpcRequest[]>(req);
    } catch {
      this.sendMuseJson(req, res, 400, {
        jsonrpc: '2.0',
        id: null,
        error: { code: -32700, message: 'Parse error: invalid JSON payload' },
      });
      return;
    }

    const clientLabel = String(req.headers['tailscale-user-login'] || req.headers['x-mcp-client'] || req.headers['user-agent'] || 'muse-remote').slice(0, 48);
    let createdSessionId: string | undefined;

    const handleOne = async (
      rpcReq: McpJsonRpcRequest
    ): Promise<{ status: number; payload: Record<string, unknown> } | null> => {
      if (rpcReq.id === undefined && rpcReq.method?.startsWith('notifications/')) {
        await this.mcpCore.handleRpc(rpcReq, clientLabel);
        return null;
      }

      if (rpcReq.method === 'initialize') {
        const result = await this.mcpCore.handleRpc(rpcReq, clientLabel);
        createdSessionId = crypto.randomUUID();
        this.museSessions.add(createdSessionId);
        while (this.museSessions.size > 256) {
          const oldest = this.museSessions.values().next().value;
          if (!oldest) break;
          this.museSessions.delete(oldest);
        }
        return { status: 200, payload: { jsonrpc: '2.0', id: rpcReq.id ?? null, result } };
      }

      if (rpcReq.method === 'tools/list') {
        const allowedTools = MCP_TOOLS_V2.filter((t) => tierAllows(cfg.permission, classifyTCapCutToolTier(t)));
        return { status: 200, payload: { jsonrpc: '2.0', id: rpcReq.id ?? null, result: { tools: allowedTools } } };
      }

      if (rpcReq.method === 'tools/call') {
        const rawName = String(rpcReq.params?.name ?? '');
        const resolvedName = LEGACY_TOOL_ALIASES[rawName] ?? rawName;
        const toolDef = MCP_TOOLS_V2.find((t) => t.name === resolvedName) ?? { name: resolvedName };
        const toolArgs =
          rpcReq.params?.arguments && typeof rpcReq.params.arguments === 'object'
            ? (rpcReq.params.arguments as Record<string, unknown>)
            : undefined;
        const requiredTier = classifyTCapCutToolTier(toolDef, toolArgs);
        if (!tierAllows(cfg.permission, requiredTier)) {
          return {
            status: 403,
            payload: {
              jsonrpc: '2.0',
              id: rpcReq.id ?? null,
              error: {
                code: -32003,
                message: `Forbidden: tool "${resolvedName}" requires "${requiredTier}" permission (active tier: "${cfg.permission}")`,
              },
            },
          };
        }
      }

      try {
        const result = await this.mcpCore.handleRpc(rpcReq, clientLabel);
        this.broadcastStudioEvent('mcp_activity', { logs: this.mcpCore.getLogs(40) });
        return { status: 200, payload: { jsonrpc: '2.0', id: rpcReq.id ?? null, result } };
      } catch (err) {
        return {
          status: 200,
          payload: {
            jsonrpc: '2.0',
            id: rpcReq.id ?? null,
            error: { code: -32000, message: err instanceof Error ? err.message : String(err) },
          },
        };
      }
    };

    const extraHeaders = (): Record<string, string> | undefined =>
      createdSessionId ? { 'Mcp-Session-Id': createdSessionId } : undefined;

    if (Array.isArray(body)) {
      const results = (await Promise.all(body.map(handleOne))).filter(
        (x): x is { status: number; payload: Record<string, unknown> } => x !== null
      );
      if (results.length === 0) {
        res.writeHead(202, this.museCorsHeaders(req.headers.origin));
        res.end();
        return;
      }
      const status = results.every((r) => r.status === 403) ? 403 : 200;
      this.sendMuseJson(
        req,
        res,
        status,
        results.map((r) => r.payload),
        extraHeaders()
      );
      return;
    }

    const single = await handleOne(body);
    if (!single) {
      res.writeHead(202, this.museCorsHeaders(req.headers.origin));
      res.end();
      return;
    }
    this.sendMuseJson(req, res, single.status, single.payload, extraHeaders());
  }

  async handleRequest(req: http.IncomingMessage, res: http.ServerResponse): Promise<void> {
    const reqUrl = new URL(req.url ?? '/', 'http://127.0.0.1');
    const pathname = reqUrl.pathname;

    // 0. Loopback-only Muse Remote MCP Management Endpoints
    if (pathname.startsWith('/v1/muse-mcp/')) {
      await this.handleMuseManagementRoute(req, res, reqUrl, pathname);
      return;
    }

    // 1. Public Health Check
    if (pathname === '/api/health' && req.method === 'GET') {
      const caps = getAiCapabilities(this.paths.projectRoot, this.modelsDir);
      const authed = this.isAuthorized(req, reqUrl);
      sendJson(req, res, 200, {
        ok: true,
        version: '12.1.0',
        port: this.activePort,
        mcpUrl: `http://127.0.0.1:${this.activePort}/mcp`,
        museMcpUrl: `http://127.0.0.1:${this.activePort}/muse/mcp`,
        dataDir: authed ? this.paths.dataDir : '[redacted]',
        ai: {
          visionAvailable: caps.visionAvailable,
          appleSpeechAvailable: caps.appleSpeechAvailable,
          whisperCliPath: caps.whisperCliPath,
          whisperModelPath: caps.whisperModelPath,
          whisperCoreMlAvailable: caps.whisperCoreMlAvailable,
          parakeetCliPath: caps.parakeetCliPath,
          rnnoiseModelPath: caps.rnnoiseModelPath,
          ffmpegAvailable: Boolean(caps.ffmpegPath),
          ffprobeAvailable: Boolean(caps.ffprobePath),
          ffmpegFilters: caps.ffmpegFilters,
          tts: detectLocalTtsCapabilities(),
          headlessWysiwygAvailable: Boolean(findHeadlessBrowserBinary()),
        },
      });
      return;
    }

    // 2. Streamable HTTP MCP Endpoints (/muse/mcp strictly guarded, /mcp Tailscale-aware)
    if (pathname === '/muse/mcp' || pathname === '/muse/mcp/') {
      await this.handleStrictMuseMcp(req, res);
      return;
    }

    if (pathname === '/mcp' || pathname === '/mcp/' || pathname === '/mcp/info') {
      if (!isAllowedRemoteHost(req.headers.host)) {
        this.sendMuseJson(req, res, 403, { error: 'Forbidden: disallowed Host header' });
        return;
      }
      const isTailscaleOrProxied = isAllowedTailscaleHost(req.headers.host) || hasRemoteProxyHeaders(req.headers);
      if (isTailscaleOrProxied && pathname !== '/mcp/info') {
        await this.handleStrictMuseMcp(req, res);
        return;
      }
      const origin = req.headers.origin;
      if (origin && !LOCAL_ORIGIN_RE.test(origin) && !isAllowedLoopbackOrigin(origin)) {
        return sendJson(req, res, 403, { error: 'Forbidden: non-local Origin rejected (DNS rebinding protection)' });
      }
      if (pathname === '/mcp/info' && req.method === 'GET') {
        if (isTailscaleOrProxied) {
          this.sendMuseJson(req, res, 403, { error: 'Forbidden: /mcp/info is loopback-only' });
          return;
        }
        return sendJson(req, res, 200, {
          name: 'tcapcut-mcp-server',
          version: '12.1.0',
          transport: 'streamable-http',
          endpoint: `http://127.0.0.1:${this.activePort}/mcp`,
          museEndpoint: `http://127.0.0.1:${this.activePort}/muse/mcp`,
          requireAuth: this.mcpRequireAuth,
          toolCount: MCP_TOOLS_V2.length,
        });
      }
      if (this.mcpRequireAuth) {
        const authHdr = req.headers.authorization || '';
        const provided = authHdr.startsWith('Bearer ') ? authHdr.slice(7).trim() : '';
        if (provided !== this.mcpBearerToken && !this.isAuthorized(req, reqUrl)) {
          return sendJson(req, res, 401, { jsonrpc: '2.0', id: null, error: { code: -32001, message: 'Unauthorized: invalid MCP Bearer token' } });
        }
      }
      if (req.method === 'GET') {
        this.sendMuseJson(
          req,
          res,
          405,
          { error: 'Method Not Allowed: use POST for Streamable HTTP JSON-RPC or DELETE to close session' },
          { Allow: 'POST, DELETE' }
        );
        return;
      }
      if (req.method === 'DELETE') {
        res.writeHead(204, { ...corsHeadersFor(req), 'Cache-Control': 'no-store' });
        res.end();
        return;
      }
      if (req.method === 'POST') {
        const clientLabel = String(req.headers['x-mcp-client'] || req.headers['user-agent'] || 'http-ai-client').slice(0, 48);
        const body = await readJsonBody<McpJsonRpcRequest | McpJsonRpcRequest[]>(req);
        let sessionId: string | undefined;
        const handleOne = async (rpcReq: McpJsonRpcRequest) => {
          if (rpcReq.id === undefined && rpcReq.method?.startsWith('notifications/')) {
            await this.mcpCore.handleRpc(rpcReq, clientLabel);
            return null;
          }
          try {
            const result = await this.mcpCore.handleRpc(rpcReq, clientLabel);
            if (rpcReq.method === 'initialize') {
              sessionId = crypto.randomUUID();
            }
            this.broadcastStudioEvent('mcp_activity', { logs: this.mcpCore.getLogs(40) });
            return { jsonrpc: '2.0', id: rpcReq.id ?? null, result };
          } catch (err) {
            return { jsonrpc: '2.0', id: rpcReq.id ?? null, error: { code: -32000, message: err instanceof Error ? err.message : String(err) } };
          }
        };
        const responseHeaders = {
          'Content-Type': 'application/json; charset=utf-8',
          'Cache-Control': 'no-store',
          ...corsHeadersFor(req),
        } as Record<string, string>;
        if (Array.isArray(body)) {
          const replies = (await Promise.all(body.map(handleOne))).filter(Boolean);
          if (replies.length === 0) {
            res.writeHead(202, { ...corsHeadersFor(req), 'Cache-Control': 'no-store' });
            res.end();
            return;
          }
          if (sessionId) responseHeaders['Mcp-Session-Id'] = sessionId;
          res.writeHead(200, responseHeaders);
          res.end(JSON.stringify(replies));
          return;
        }
        const reply = await handleOne(body);
        if (!reply) {
          res.writeHead(202, { ...corsHeadersFor(req), 'Cache-Control': 'no-store' });
          res.end();
          return;
        }
        if (sessionId) responseHeaders['Mcp-Session-Id'] = sessionId;
        res.writeHead(200, responseHeaders);
        res.end(JSON.stringify(reply));
        return;
      }
      res.writeHead(405, { ...corsHeadersFor(req), Allow: 'POST, DELETE', 'Cache-Control': 'no-store' });
      res.end();
      return;
    }

    // 3. Authenticated API guard
    if (pathname.startsWith('/api/') && !this.isAuthorized(req, reqUrl)) {
      sendJson(req, res, 401, { error: 'Unauthorized: missing or invalid session token' });
      return;
    }

    // 4. Studio SSE Event Stream + MCP Status Hub
    if (pathname === '/api/events' && req.method === 'GET') {
      res.writeHead(200, { 'Content-Type': 'text/event-stream', 'Cache-Control': 'no-cache', Connection: 'keep-alive', ...corsHeadersFor(req) });
      res.write(`event: connected\ndata: ${JSON.stringify({ ok: true, port: this.activePort, mcpUrl: `http://127.0.0.1:${this.activePort}/mcp` })}\n\n`);
      const listener: StudioEventListener = (ev, data) => {
        res.write(`event: ${ev}\ndata: ${JSON.stringify(data)}\n\n`);
      };
      this.studioEventListeners.add(listener);
      const keepAlive = setInterval(() => {
        try {
          res.write(': ping\n\n');
        } catch {
          // ignore
        }
      }, 20_000);
      req.on('close', () => {
        clearInterval(keepAlive);
        this.studioEventListeners.delete(listener);
      });
      return;
    }

    if (pathname === '/api/mcp/status' && req.method === 'GET') {
      const appNode = '/Applications/T-CapCut.app/Contents/Resources/bin/node';
      const appMcpEntry = '/Applications/T-CapCut.app/Contents/Resources/mcp/dist/index.js';
      const devMcpEntry = path.join(this.paths.projectRoot, 'packages', 'mcp', 'dist', 'index.js');
      const useAppBundle = fs.existsSync(appMcpEntry);
      const stdioCommand = useAppBundle && fs.existsSync(appNode) ? appNode : process.execPath;
      const stdioScript = useAppBundle ? appMcpEntry : devMcpEntry;
      const mcpUrl = `http://127.0.0.1:${this.activePort}/mcp`;
      const headersObj = this.mcpRequireAuth ? { Authorization: `Bearer ${this.mcpBearerToken}` } : undefined;
      return sendJson(req, res, 200, {
        online: true,
        version: '12.1.0',
        port: this.activePort,
        mcpUrl,
        requireAuth: this.mcpRequireAuth,
        mcpToken: this.mcpBearerToken,
        toolCount: MCP_TOOLS_V2.length,
        tools: MCP_TOOLS_V2.map((t) => ({ name: t.name, title: t.annotations?.title ?? t.name, description: t.description, readOnly: Boolean(t.annotations?.readOnlyHint), inputSchema: t.inputSchema })),
        logs: this.mcpCore.getLogs(40),
        configs: {
          claudeDesktop: { mcpServers: { 'tcapcut-studio': { command: stdioCommand, args: [stdioScript], env: { TCAPCUT_DATA_DIR: this.paths.dataDir } } } },
          cursorHttp: { mcpServers: { 'tcapcut-studio': { url: mcpUrl, ...(headersObj ? { headers: headersObj } : {}) } } },
          antigravity: { mcpServers: { 'tcapcut-studio': { serverUrl: mcpUrl, ...(headersObj ? { headers: headersObj } : {}) } } },
          codexToml: `[mcp_servers.tcapcut_studio]\nurl = "${mcpUrl}"${this.mcpRequireAuth ? `\nbearer_token_env_var = "TCAPCUT_MCP_TOKEN"` : ''}`,
          claudeCodeCli: `claude mcp add --transport http tcapcut-studio ${mcpUrl}`,
        },
      });
    }
    if (pathname === '/api/mcp/settings' && req.method === 'POST') {
      const body = await readJsonBody(req);
      if (typeof body.requireAuth === 'boolean') this.mcpRequireAuth = body.requireAuth;
      if (body.rotateToken) this.mcpBearerToken = crypto.randomBytes(16).toString('hex');
      return sendJson(req, res, 200, { requireAuth: this.mcpRequireAuth, mcpToken: this.mcpBearerToken });
    }
    if (pathname === '/api/mcp/test-call' && req.method === 'POST') {
      const body = await readJsonBody(req);
      const rpcRes = await this.mcpCore.handleRpc({ jsonrpc: '2.0', id: Date.now(), method: 'tools/call', params: { name: body.toolName, arguments: body.args ?? {} } }, 'studio-mcp-tester');
      this.broadcastStudioEvent('mcp_activity', { logs: this.mcpCore.getLogs(40) });
      return sendJson(req, res, 200, { result: rpcRes, logs: this.mcpCore.getLogs(40) });
    }

    // 5. Domain Route Modules
    const routeCtx = this.buildRouteContext();
    if (await handleProjectRoutes(routeCtx, req, res, reqUrl, pathname)) return;
    if (await handleMediaPresetsRoutes(routeCtx, req, res, reqUrl, pathname)) return;
    if (await handleAiV9Routes(routeCtx, req, res, pathname)) return;
    if (await handleV11Routes(routeCtx, req, res, pathname)) return;
    if (await handleV12Routes(routeCtx, req, res, reqUrl, pathname)) return;
    if (await handleExportInteropRoutes(routeCtx, req, res, reqUrl, pathname)) return;

    // 5b. Unmatched API routes must NEVER fall through to index.html (breaks HEAD/Range probes in WKWebView)
    if (pathname.startsWith('/api/')) {
      sendJson(req, res, 404, { error: `Unknown API route: ${req.method} ${pathname}` });
      return;
    }

    // 6. Serve built Studio frontend with injected session token
    if (this.paths.studioDistDir && fs.existsSync(this.paths.studioDistDir)) {
      let decodedPathname = pathname;
      try {
        decodedPathname = decodeURIComponent(pathname);
      } catch {
        return sendJson(req, res, 400, { error: 'Malformed path encoding' });
      }
      if (decodedPathname.includes('\0') || decodedPathname.split(/[\\/]/).includes('..')) {
        return sendJson(req, res, 403, { error: 'Forbidden path' });
      }
      const distRoot = fs.realpathSync(this.paths.studioDistDir);
      const rel = decodedPathname === '/' ? 'index.html' : decodedPathname.replace(/^\/+/, '');
      let target = path.resolve(distRoot, rel);
      if (!(target === distRoot || target.startsWith(distRoot + path.sep))) {
        return sendJson(req, res, 403, { error: 'Forbidden path' });
      }
      if (!fs.existsSync(target) || fs.statSync(target).isDirectory()) {
        target = path.join(distRoot, 'index.html');
      }
      const ext = path.extname(target).toLowerCase();
      if (ext === '.html') {
        const html = fs.readFileSync(target, 'utf8');
        const tokenScript = `<script>window.__TCAPCUT_TOKEN__=${JSON.stringify(this.sessionToken)};</script>`;
        const injected = html.includes('</head>') ? html.replace('</head>', `${tokenScript}</head>`) : `${tokenScript}${html}`;
        res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' });
        res.end(injected);
        return;
      }
      if (ext === '.mp4' || ext === '.mov' || ext === '.webm' || ext === '.m4a' || ext === '.mp3' || ext === '.wav') {
        serveMediaWithRange(req, res, target);
        return;
      }
      const stat = fs.statSync(target);
      const cacheHeader =
        ext === '.webp' || ext === '.png' || ext === '.jpg' || ext === '.jpeg' || ext === '.svg'
          ? { 'Cache-Control': 'public, max-age=3600' }
          : {};
      res.writeHead(200, {
        'Content-Type': MIME_MAP[ext] ?? 'application/octet-stream',
        'Content-Length': stat.size,
        ...cacheHeader,
      });
      if (req.method === 'HEAD') {
        res.end();
        return;
      }
      fs.createReadStream(target).pipe(res);
      return;
    }
    sendJson(req, res, 404, { error: `Unknown route: ${pathname}` });
  }
}
