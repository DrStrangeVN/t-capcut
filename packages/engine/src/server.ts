import { execFile } from 'node:child_process';
import crypto from 'node:crypto';
import fs from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import { pipeline } from 'node:stream/promises';
import { promisify } from 'node:util';
import type { AddressInfo } from 'node:net';
import {
  US_PER_SEC,
  buildTemplatePackageFromProject,
  exportSubtitlesToASS,
  exportSubtitlesToSRT,
  exportSubtitlesToVTT,
  exportToCapCutDraft,
  exportToFCPXML,
  exportToOTIO,
  importFromCapCutDraftDetailed,
  importFromFCPXML,
  importFromOTIO,
  parseCubeLUT,
  parseSRT,
  type CustomTemplateRecord,
  type MediaAsset,
  type Project,
} from '@t-capcut/schema';
import { AUDIO_BY_ID, CAPCUT_FONTS_CATALOG, DEMO_SCENES_CATALOG, LUT_BY_ID, STOCK_BY_ID, STOCK_MEDIA_CATALOG, TEMPLATE_BY_ID, applyBrandKitToProject, applyVideoTemplateToProject } from '@t-capcut/presets';
import { detectBeats, detectScenes, detectSilence, detectViralHighlights, downloadWhisperModel, findFillerWordSpans, generateLocalTtsVoiceover, getAiCapabilities, listSystemFonts, runAppleVisionFaceTrack, runAppleVisionMatting, runAppleVisionObjectMatting, scanLocalCapCutDrafts, separateAudioStems, smartRemixAudio, stabilizeVideoFfmpeg, transcribeMedia, upscaleVideoFfmpeg, } from './ai.js';
import { importCapCutTemplateFromUrl, scanAndSyncLocalCapCutVault } from './capcut-sync.js';
import { createZipBuffer, unzipBufferToMap } from './zip.js';
import { applyChatCutPlan, buildChatCutPlan } from './chatcut.js';
import { ProjectDatabase } from './db.js';
import {
  exportAnimatedGifOrWebp,
  exportCoverFrame,
  exportProject,
  prerenderSegment,
  startWysiwygPipeExport,
  type ExportOptions,
  type ExportProgressEvent,
  type ExportResult,
} from './exporter.js';
import { MCP_TOOLS_V2, TCapCutMcpCore, type McpJsonRpcRequest } from './mcp-core.js';
import { createDemoMediaSample, extractWaveformPeaks, generateProxy, generateThumbnailStrip, probeMedia, } from './media.js';
import { auditTimelineRetention } from './retention-audit.js';
import { buildScriptToVideoProject } from './script-director.js';
const execFileAsync = promisify(execFile);
const MIME_MAP: Record<string, string> = {
    '.html': 'text/html; charset=utf-8',
    '.js': 'application/javascript; charset=utf-8',
    '.css': 'text/css; charset=utf-8',
    '.json': 'application/json; charset=utf-8',
    '.svg': 'image/svg+xml',
    '.png': 'image/png',
    '.jpg': 'image/jpeg',
    '.jpeg': 'image/jpeg',
    '.mp4': 'video/mp4',
    '.mov': 'video/quicktime',
    '.webm': 'video/webm',
    '.mp3': 'audio/mpeg',
    '.m4a': 'audio/mp4',
    '.wav': 'audio/wav',
    '.cube': 'text/plain; charset=utf-8',
};
const LOCAL_ORIGIN_RE = /^https?:\/\/(localhost|127\.0\.0\.1)(:\d+)?$/;
function corsHeadersFor(req: http.IncomingMessage): Record<string, string> {
    const origin = req.headers.origin;
    if (origin && LOCAL_ORIGIN_RE.test(origin)) {
        return {
            'Access-Control-Allow-Origin': origin,
            'Vary': 'Origin',
            'Access-Control-Allow-Headers': 'Content-Type, X-TCapCut-Token, Authorization, Mcp-Session-Id, X-MCP-Client',
            'Access-Control-Allow-Methods': 'GET, POST, PUT, DELETE, OPTIONS',
        };
    }
    return {};
}
// eslint-disable-next-line @typescript-eslint/no-explicit-any
async function readJsonBody<T = Record<string, any>>(req: http.IncomingMessage): Promise<T> {
    const chunks: Buffer[] = [];
    for await (const chunk of req) {
        chunks.push(Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk));
    }
    const text = Buffer.concat(chunks).toString('utf8');
    return (text ? JSON.parse(text) : {}) as T;
}
async function readRawBuffer(req: http.IncomingMessage): Promise<Buffer> {
    const chunks: Buffer[] = [];
    for await (const chunk of req) {
        chunks.push(Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk));
    }
    return Buffer.concat(chunks);
}
function sendJson(req: http.IncomingMessage, res: http.ServerResponse, status: number, payload: unknown): void {
    const body = JSON.stringify(payload);
    res.writeHead(status, {
        'Content-Type': 'application/json; charset=utf-8',
        ...corsHeadersFor(req),
    });
    res.end(body);
}
function serveMediaWithRange(req: http.IncomingMessage, res: http.ServerResponse, filePath: string): void {
    if (!fs.existsSync(filePath)) {
        sendJson(req, res, 404, { error: 'File not found' });
        return;
    }
    const stat = fs.statSync(filePath);
    const ext = path.extname(filePath).toLowerCase();
    const contentType = MIME_MAP[ext] ?? 'application/octet-stream';
    const range = req.headers.range;
    const cors = corsHeadersFor(req);
    if (!range) {
        res.writeHead(200, {
            'Content-Type': contentType,
            'Content-Length': stat.size,
            'Accept-Ranges': 'bytes',
            ...cors,
        });
        fs.createReadStream(filePath).pipe(res);
        return;
    }
    const [startRaw, endRaw] = range.replace(/bytes=/, '').split('-');
    const start = Number.parseInt(startRaw, 10) || 0;
    const end = endRaw ? Math.min(stat.size - 1, Number.parseInt(endRaw, 10)) : stat.size - 1;
    if (start >= stat.size || start > end) {
        res.writeHead(416, { 'Content-Range': `bytes */${stat.size}`, ...cors });
        res.end();
        return;
    }
    res.writeHead(206, {
        'Content-Range': `bytes ${start}-${end}/${stat.size}`,
        'Accept-Ranges': 'bytes',
        'Content-Length': end - start + 1,
        'Content-Type': contentType,
        ...cors,
    });
    fs.createReadStream(filePath, { start, end }).pipe(res);
}
export interface EnginePaths {
  projectRoot: string;
  dataDir: string;
  studioDistDir?: string;
  presetsAssetsDir?: string;
}
type StudioEventListener = (event: string, data: unknown) => void;
type ExportJobListener = (event: string, data: unknown) => void;
interface ExportJobRecord {
    id: string;
    status: 'running' | 'done' | 'error' | 'cancelled';
    progress: ExportProgressEvent;
    abortController: AbortController;
    listeners: Set<ExportJobListener>;
    pipeSession?: ReturnType<typeof startWysiwygPipeExport>;
    result?: ExportResult;
    error?: string;
}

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
    mcpBearerToken: string;
    mcpRequireAuth = false;
    activePort = 47890;
    studioEventListeners: Set<StudioEventListener> = new Set();
    registeredAssets: Map<string, MediaAsset> = new Map();
    exportJobs: Map<string, ExportJobRecord> = new Map();
    server: http.Server | null = null;
    constructor(paths: EnginePaths, sessionToken?: string) {
        this.paths = paths;
        this.sessionToken =
            sessionToken || process.env.TCAPCUT_SESSION_TOKEN || crypto.randomBytes(24).toString('hex');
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
        this.mcpCore = new TCapCutMcpCore({
            db: this.db,
            dataDir: paths.dataDir,
            projectRoot: paths.projectRoot,
            presetsAssetsDir: this.presetsAssetsDir,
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
        });
    }
    broadcastStudioEvent(event: string, data: unknown): void {
        for (const listener of this.studioEventListeners) {
            try {
                listener(event, data);
            }
            catch {
                // ignore closed listener
            }
        }
    }
    writeRuntimeDiscoveryFile(port: number): void {
        const payload = JSON.stringify({
            version: '8.0.0',
            port,
            url: `http://127.0.0.1:${port}`,
            mcpUrl: `http://127.0.0.1:${port}/mcp`,
            dataDir: this.paths.dataDir,
            pid: process.pid,
            updatedAt: Date.now(),
        }, null, 2);
        try {
            fs.writeFileSync(path.join(this.paths.dataDir, 'runtime.json'), payload, 'utf8');
            fs.writeFileSync(path.join(os.homedir(), '.tcapcut-runtime.json'), payload, 'utf8');
        }
        catch {
            // non-fatal
        }
    }
    removeRuntimeDiscoveryFile(): void {
        for (const f of [path.join(this.paths.dataDir, 'runtime.json'), path.join(os.homedir(), '.tcapcut-runtime.json')]) {
            try {
                if (fs.existsSync(f)) {
                    const parsed = JSON.parse(fs.readFileSync(f, 'utf8')) as { pid?: number };
                    if (parsed.pid === process.pid)
                        fs.unlinkSync(f);
                }
            }
            catch {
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
        if (!asset)
            return null;
        this.registeredAssets.set(assetId, asset);
        if (variant === 'proxy' && asset.proxyPath)
            return asset.proxyPath;
        if (variant === 'mask' && asset.mattingMaskPath)
            return asset.mattingMaskPath;
        if (variant === 'strip' && asset.thumbnailStripPath)
            return asset.thumbnailStripPath;
        if (variant === 'waveform' && asset.waveformPath)
            return asset.waveformPath;
        return asset.sourcePath;
    }
    isAllowedStreamPath(candidatePath: string): boolean {
        let realTarget: string;
        try {
            realTarget = fs.realpathSync(candidatePath);
        }
        catch {
            return false;
        }
        try {
            const realDataDir = fs.realpathSync(this.paths.dataDir);
            if (realTarget === realDataDir || realTarget.startsWith(realDataDir + path.sep)) {
                return true;
            }
        }
        catch {
            // ignore
        }
        try {
            const realPresetsDir = fs.realpathSync(this.presetsAssetsDir);
            if (realTarget === realPresetsDir || realTarget.startsWith(realPresetsDir + path.sep)) {
                return true;
            }
        }
        catch {
            // ignore
        }
        for (const asset of this.registeredAssets.values()) {
            const paths = [
                asset.sourcePath,
                asset.proxyPath,
                asset.mattingMaskPath,
                asset.thumbnailStripPath,
                asset.waveformPath,
            ].filter((p): p is string => Boolean(p));
            for (const p of paths) {
                try {
                    if (fs.realpathSync(p) === realTarget)
                        return true;
                }
                catch {
                    // ignore
                }
            }
        }
        for (const summary of this.db.listProjects()) {
            const proj = this.db.getProject(summary.id);
            if (!proj)
                continue;
            for (const asset of Object.values(proj.assets)) {
                this.registeredAssets.set(asset.id, asset);
                if (asset.sourcePath) {
                    try {
                        if (fs.realpathSync(asset.sourcePath) === realTarget)
                            return true;
                    }
                    catch {
                        // ignore
                    }
                }
            }
        }
        return false;
    }
    async start(port = 47890): Promise<{ port: number; url: string }> {
        if (this.server) {
            const addr = this.server.address() as AddressInfo;
            return { port: addr.port, url: `http://127.0.0.1:${addr.port}` };
        }
        const srv = http.createServer(async (req, res) => {
            if (req.method === 'OPTIONS') {
                res.writeHead(204, corsHeadersFor(req));
                res.end();
                return;
            }
            try {
                await this.handleRequest(req, res);
            }
            catch (err) {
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
                }
                else {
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
            const job = this.exportJobs.get(decodeURIComponent(wsMatch[1]));
            const wsKey = req.headers['sec-websocket-key'];
            if (!job || !job.pipeSession || !wsKey || Array.isArray(wsKey)) {
                socket.write('HTTP/1.1 404 Not Found\r\n\r\n');
                socket.destroy();
                return;
            }
            const accept = crypto
                .createHash('sha1')
                .update(`${wsKey}258EAFA5-E914-47DA-95CA-C5AB0DC85B11`)
                .digest('base64');
            socket.write(`HTTP/1.1 101 Switching Protocols\r\nUpgrade: websocket\r\nConnection: Upgrade\r\nSec-WebSocket-Accept: ${accept}\r\n\r\n`);
            let buf: Buffer = Buffer.alloc(0);
            let processing = false;
            const sendAck = (text: string) => {
                const p = Buffer.from(text, 'utf8');
                const hdr = p.length < 126 ? Buffer.from([0x81, p.length]) : Buffer.from([0x81, 126, (p.length >> 8) & 0xff, p.length & 0xff]);
                socket.write(Buffer.concat([hdr, p]));
            };
            const drainFrames = async () => {
                if (processing)
                    return;
                processing = true;
                try {
                    while (buf.length >= 2) {
                        const b0 = buf[0];
                        const b1 = buf[1];
                        const opcode = b0 & 0x0f;
                        const masked = (b1 & 0x80) !== 0;
                        let payloadLen = b1 & 0x7f;
                        let offset = 2;
                        if (payloadLen === 126) {
                            if (buf.length < 4)
                                break;
                            payloadLen = buf.readUInt16BE(2);
                            offset = 4;
                        }
                        else if (payloadLen === 127) {
                            if (buf.length < 10)
                                break;
                            payloadLen = Number(buf.readBigUInt64BE(2));
                            offset = 10;
                        }
                        const maskLen = masked ? 4 : 0;
                        if (buf.length < offset + maskLen + payloadLen)
                            break;
                        const payload = Buffer.from(buf.subarray(offset + maskLen, offset + maskLen + payloadLen));
                        if (masked) {
                            const mask = buf.subarray(offset, offset + 4);
                            for (let i = 0; i < payload.length; i++)
                                payload[i] = payload[i] ^ mask[i % 4];
                        }
                        buf = buf.subarray(offset + maskLen + payloadLen);
                        if (opcode === 0x8) {
                            socket.end();
                            return;
                        }
                        if (opcode === 0x2 && job.pipeSession) {
                            await job.pipeSession.writeFrame(payload);
                            sendAck('ok');
                        }
                    }
                }
                catch {
                    socket.destroy();
                }
                finally {
                    processing = false;
                }
            };
            socket.on('data', (chunk: Buffer) => {
                buf = Buffer.concat([buf, chunk]);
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
        this.removeRuntimeDiscoveryFile();
        if (this.server) {
            const srv = this.server;
            await new Promise<void>((resolve) => srv.close(() => resolve()));
            this.server = null;
        }
        this.db.close();
    }
    emitJobEvent(job: ExportJobRecord, event: string, data: unknown): void {
        for (const listener of job.listeners) {
            listener(event, data);
        }
    }
    async handleRequest(req: http.IncomingMessage, res: http.ServerResponse): Promise<void> {
        const reqUrl = new URL(req.url ?? '/', 'http://127.0.0.1');
        const pathname = reqUrl.pathname;
        // Public lightweight health check (redacts raw disk paths unless authorized)
        if (pathname === '/api/health' && req.method === 'GET') {
            const caps = getAiCapabilities(this.paths.projectRoot, this.modelsDir);
            const authed = this.isAuthorized(req, reqUrl);
            sendJson(req, res, 200, {
                ok: true,
                version: '8.0.0',
                port: this.activePort,
                mcpUrl: `http://127.0.0.1:${this.activePort}/mcp`,
                dataDir: authed ? this.paths.dataDir : '[redacted]',
                ai: {
                    visionAvailable: caps.visionAvailable,
                    appleSpeechAvailable: caps.appleSpeechAvailable,
                    whisperCliPath: caps.whisperCliPath,
                    whisperModelPath: caps.whisperModelPath,
                    parakeetCliPath: caps.parakeetCliPath,
                    rnnoiseModelPath: caps.rnnoiseModelPath,
                    ffmpegAvailable: Boolean(caps.ffmpegPath),
                    ffprobeAvailable: Boolean(caps.ffprobePath),
                    ffmpegFilters: caps.ffmpegFilters,
                },
            });
            return;
        }
        // Streamable HTTP MCP Server endpoint (bound strictly to 127.0.0.1 + Origin DNS rebinding protection)
        if (pathname === '/mcp' || pathname === '/mcp/info') {
            const origin = req.headers.origin;
            if (origin && !LOCAL_ORIGIN_RE.test(origin)) {
                return sendJson(req, res, 403, { error: 'Forbidden: non-local Origin rejected (DNS rebinding protection)' });
            }
            if (pathname === '/mcp/info' && req.method === 'GET') {
                return sendJson(req, res, 200, {
                    name: 'tcapcut-mcp-server',
                    version: '8.0.0',
                    transport: 'streamable-http',
                    endpoint: `http://127.0.0.1:${this.activePort}/mcp`,
                    requireAuth: this.mcpRequireAuth,
                    toolCount: MCP_TOOLS_V2.length,
                });
            }
            if (this.mcpRequireAuth) {
                const authHdr = req.headers.authorization || '';
                const provided = authHdr.startsWith('Bearer ') ? authHdr.slice(7).trim() : '';
                if (provided !== this.mcpBearerToken && !this.isAuthorized(req, reqUrl)) {
                    return sendJson(req, res, 401, {
                        jsonrpc: '2.0',
                        id: null,
                        error: { code: -32001, message: 'Unauthorized: invalid MCP Bearer token' },
                    });
                }
            }
            if (req.method === 'GET') {
                return sendJson(req, res, 200, {
                    name: 'tcapcut-mcp-server',
                    version: '8.0.0',
                    protocol: 'MCP Streamable HTTP (JSON-RPC 2.0)',
                    toolCount: MCP_TOOLS_V2.length,
                });
            }
            if (req.method === 'POST') {
                const clientLabel = String(req.headers['x-mcp-client'] || req.headers['user-agent'] || 'http-ai-client').slice(0, 48);
                const body = await readJsonBody<McpJsonRpcRequest | McpJsonRpcRequest[]>(req);
                const handleOne = async (rpcReq: McpJsonRpcRequest) => {
                    if (rpcReq.id === undefined && rpcReq.method?.startsWith('notifications/')) {
                        await this.mcpCore.handleRpc(rpcReq, clientLabel);
                        return null;
                    }
                    try {
                        const result = await this.mcpCore.handleRpc(rpcReq, clientLabel);
                        this.broadcastStudioEvent('mcp_activity', { logs: this.mcpCore.getLogs(40) });
                        return { jsonrpc: '2.0', id: rpcReq.id ?? null, result };
                    }
                    catch (err) {
                        const msg = err instanceof Error ? err.message : String(err);
                        return { jsonrpc: '2.0', id: rpcReq.id ?? null, error: { code: -32000, message: msg } };
                    }
                };
                if (Array.isArray(body)) {
                    const replies = (await Promise.all(body.map(handleOne))).filter(Boolean);
                    if (replies.length === 0) {
                        res.writeHead(202, corsHeadersFor(req));
                        res.end();
                        return;
                    }
                    return sendJson(req, res, 200, replies);
                }
                const reply = await handleOne(body);
                if (!reply) {
                    res.writeHead(202, corsHeadersFor(req));
                    res.end();
                    return;
                }
                return sendJson(req, res, 200, reply);
            }
            res.writeHead(405, corsHeadersFor(req));
            res.end();
            return;
        }
        // All /api/* endpoints enforce session token
        if (pathname.startsWith('/api/') && !this.isAuthorized(req, reqUrl)) {
            sendJson(req, res, 401, { error: 'Unauthorized: missing or invalid session token' });
            return;
        }
        // Live Studio SSE Event Stream (pushes real-time MCP / external AI edits straight into Studio UI!)
        if (pathname === '/api/events' && req.method === 'GET') {
            res.writeHead(200, {
                'Content-Type': 'text/event-stream',
                'Cache-Control': 'no-cache',
                Connection: 'keep-alive',
                ...corsHeadersFor(req),
            });
            res.write(`event: connected\ndata: ${JSON.stringify({ ok: true, port: this.activePort, mcpUrl: `http://127.0.0.1:${this.activePort}/mcp` })}\n\n`);
            const listener: StudioEventListener = (ev, data) => {
                res.write(`event: ${ev}\ndata: ${JSON.stringify(data)}\n\n`);
            };
            this.studioEventListeners.add(listener);
            const keepAlive = setInterval(() => {
                try {
                    res.write(': ping\n\n');
                }
                catch {
                    // ignore
                }
            }, 20_000);
            req.on('close', () => {
                clearInterval(keepAlive);
                this.studioEventListeners.delete(listener);
            });
            return;
        }
        // Studio MCP Connect Hub endpoints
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
                version: '8.0.0',
                port: this.activePort,
                mcpUrl,
                requireAuth: this.mcpRequireAuth,
                mcpToken: this.mcpBearerToken,
                toolCount: MCP_TOOLS_V2.length,
                tools: MCP_TOOLS_V2.map((t) => ({ name: t.name, title: t.annotations?.title ?? t.name, description: t.description, readOnly: Boolean(t.annotations?.readOnlyHint), inputSchema: t.inputSchema })),
                logs: this.mcpCore.getLogs(40),
                configs: {
                    claudeDesktop: {
                        mcpServers: {
                            'tcapcut-studio': {
                                command: stdioCommand,
                                args: [stdioScript],
                                env: { TCAPCUT_DATA_DIR: this.paths.dataDir },
                            },
                        },
                    },
                    cursorHttp: {
                        mcpServers: {
                            'tcapcut-studio': {
                                url: mcpUrl,
                                ...(headersObj ? { headers: headersObj } : {}),
                            },
                        },
                    },
                    antigravity: {
                        mcpServers: {
                            'tcapcut-studio': {
                                serverUrl: mcpUrl,
                                ...(headersObj ? { headers: headersObj } : {}),
                            },
                        },
                    },
                    codexToml: `[mcp_servers.tcapcut_studio]\nurl = "${mcpUrl}"${this.mcpRequireAuth ? `\nbearer_token_env_var = "TCAPCUT_MCP_TOKEN"` : ''}`,
                    claudeCodeCli: `claude mcp add --transport http tcapcut-studio ${mcpUrl}`,
                },
            });
        }
        if (pathname === '/api/mcp/settings' && req.method === 'POST') {
            const body = await readJsonBody(req);
            if (typeof body.requireAuth === 'boolean')
                this.mcpRequireAuth = body.requireAuth;
            if (body.rotateToken)
                this.mcpBearerToken = crypto.randomBytes(16).toString('hex');
            return sendJson(req, res, 200, { requireAuth: this.mcpRequireAuth, mcpToken: this.mcpBearerToken });
        }
        if (pathname === '/api/mcp/test-call' && req.method === 'POST') {
            const body = await readJsonBody(req);
            const rpcRes = await this.mcpCore.handleRpc({ jsonrpc: '2.0', id: Date.now(), method: 'tools/call', params: { name: body.toolName, arguments: body.args ?? {} } }, 'studio-mcp-tester');
            this.broadcastStudioEvent('mcp_activity', { logs: this.mcpCore.getLogs(40) });
            return sendJson(req, res, 200, { result: rpcRes, logs: this.mcpCore.getLogs(40) });
        }
        // Live Microphone Voiceover Recording Upload (WebM/WAV -> normalized 48kHz stereo WAV MediaAsset)
        if (pathname === '/api/audio/record-upload' && req.method === 'POST') {
            const rawBuf = await readRawBuffer(req);
            const extHint = (reqUrl.searchParams.get('ext') || 'webm').replace(/[^a-z0-9]/gi, '').slice(0, 6) || 'webm';
            const stamp = Date.now();
            const rawPath = path.join(this.tempDir, `vo_raw_${stamp}.${extHint}`);
            const wavPath = path.join(this.mediaDir, `voiceover_${stamp}.wav`);
            fs.writeFileSync(rawPath, rawBuf);
            try {
                await execFileAsync('ffmpeg', ['-y', '-i', rawPath, '-ar', '48000', '-ac', '2', '-c:a', 'pcm_s16le', wavPath]);
            }
            finally {
                if (fs.existsSync(rawPath))
                    fs.unlinkSync(rawPath);
            }
            const assetId = `vo_${stamp}`;
            const asset = await probeMedia(wavPath, assetId);
            asset.name = `Ghi Âm Voiceover ${new Date().toLocaleTimeString('vi-VN', { hour: '2-digit', minute: '2-digit', second: '2-digit' })}`;
            asset.waveformPath = await extractWaveformPeaks(asset, this.cacheDir).catch(() => null);
            this.registeredAssets.set(asset.id, asset);
            return sendJson(req, res, 200, { asset });
        }
        // Animated GIF / WebP Export & Cover Frame Thumbnail Export
        if (pathname === '/api/export/gif-webp' && req.method === 'POST') {
            const body = await readJsonBody(req);
            const project = this.db.getProject(body.projectId);
            if (!project)
                return sendJson(req, res, 404, { error: 'Project not found' });
            const ext = body.format === 'webp' ? 'webp' : 'gif';
            const outPath = path.join(this.exportsDir, `${project.name.replace(/[^a-zA-Z0-9_-]/g, '_')}_${Date.now()}.${ext}`);
            const result = await exportAnimatedGifOrWebp(project, {
                format: body.format === 'webp' ? 'webp' : 'gif',
                outputPath: outPath,
                width: body.width ?? 480,
                fps: body.fps ?? 15,
                maxDurationSec: body.maxDurationSec ?? 12,
                lutsDir: this.lutsDir,
                presetsAssetsDir: this.presetsAssetsDir,
                modelsDir: this.modelsDir,
            }, this.tempDir, this.db);
            return sendJson(req, res, 200, { result });
        }
        if (pathname === '/api/export/cover-frame' && req.method === 'POST') {
            const body = await readJsonBody(req);
            const project = this.db.getProject(body.projectId);
            if (!project)
                return sendJson(req, res, 404, { error: 'Project not found' });
            const outPath = path.join(this.exportsDir, `${project.name.replace(/[^a-zA-Z0-9_-]/g, '_')}_cover_${Date.now()}.png`);
            if (body.pngBase64) {
                const clean = body.pngBase64.replace(/^data:image\/\w+;base64,/, '');
                const buf = Buffer.from(clean, 'base64');
                fs.writeFileSync(outPath, buf);
                return sendJson(req, res, 200, {
                    result: { outputPath: outPath, modeUsed: 'cover-canvas-png', durationMs: 12, fileSizeBytes: buf.length },
                });
            }
            const result = await exportCoverFrame(project, body.timeUs ?? 0, outPath, this.tempDir);
            return sendJson(req, res, 200, { result });
        }
        if (pathname === '/api/projects' && req.method === 'GET') {
            sendJson(req, res, 200, { projects: this.db.listProjects() });
            return;
        }
        if (pathname === '/api/projects' && req.method === 'POST') {
            const body = await readJsonBody(req);
            const id = body.id || `proj_${Date.now()}`;
            const project = this.db.createProject(id, body.name || 'Dự án T-CapCut Mới');
            sendJson(req, res, 201, { project });
            return;
        }
        const projMatch = pathname.match(/^\/api\/projects\/([^/]+)$/);
        if (projMatch) {
            const id = decodeURIComponent(projMatch[1]);
            if (req.method === 'GET') {
                const project = this.db.getProject(id);
                if (!project)
                    return sendJson(req, res, 404, { error: 'Project not found' });
                Object.values(project.assets).forEach((a) => this.registeredAssets.set(a.id, a));
                return sendJson(req, res, 200, { project, history: this.db.getHistory(id) });
            }
            if (req.method === 'DELETE') {
                return sendJson(req, res, 200, { deleted: this.db.deleteProject(id) });
            }
        }
        const mutateMatch = pathname.match(/^\/api\/projects\/([^/]+)\/mutate$/);
        if (mutateMatch && req.method === 'POST') {
            const id = decodeURIComponent(mutateMatch[1]);
            const body = await readJsonBody(req);
            const saved = this.db.applyProjectSnapshot(id, body.label || 'Edit Timeline', body.project);
            return sendJson(req, res, 200, { project: saved, history: this.db.getHistory(id) });
        }
        const undoMatch = pathname.match(/^\/api\/projects\/([^/]+)\/(undo|redo)$/);
        if (undoMatch && req.method === 'POST') {
            const id = decodeURIComponent(undoMatch[1]);
            const action = undoMatch[2];
            const result = action === 'undo' ? this.db.undo(id) : this.db.redo(id);
            return sendJson(req, res, 200, { ...result, history: this.db.getHistory(id) });
        }
        const jumpMatch = pathname.match(/^\/api\/projects\/([^/]+)\/jump$/);
        if (jumpMatch && req.method === 'POST') {
            const id = decodeURIComponent(jumpMatch[1]);
            const body = await readJsonBody(req);
            const project = this.db.jumpToCommand(id, body.commandId);
            return sendJson(req, res, 200, { project, history: this.db.getHistory(id) });
        }
        // Asset-ID scoped secure media streaming
        const assetStreamMatch = pathname.match(/^\/api\/media\/asset\/([^/]+)$/);
        if (assetStreamMatch && req.method === 'GET') {
            const assetId = decodeURIComponent(assetStreamMatch[1]);
            const variant = reqUrl.searchParams.get('variant') || 'source';
            const target = this.resolveAssetVariantPath(assetId, variant);
            if (!target)
                return sendJson(req, res, 404, { error: 'Asset not found' });
            return serveMediaWithRange(req, res, target);
        }
        // Allowlist-confined stream route (rejects arbitrary paths like /etc/passwd)
        if (pathname === '/api/media/stream' && req.method === 'GET') {
            const filePath = reqUrl.searchParams.get('path');
            if (!filePath)
                return sendJson(req, res, 400, { error: 'Missing path parameter' });
            if (!this.isAllowedStreamPath(filePath)) {
                return sendJson(req, res, 403, { error: 'Forbidden: path outside registered media/cache allowlist' });
            }
            return serveMediaWithRange(req, res, filePath);
        }
        // Reveal file in macOS Finder
        if (pathname === '/api/system/reveal' && req.method === 'POST') {
            const body = await readJsonBody(req);
            if (body.path && fs.existsSync(body.path) && this.isAllowedStreamPath(body.path)) {
                await execFileAsync('open', ['-R', body.path]);
                return sendJson(req, res, 200, { ok: true });
            }
            return sendJson(req, res, 404, { error: 'File not found or not allowed' });
        }
        // Zero-OOM Streaming Upload directly to disk via node:stream/promises pipeline
        if (pathname === '/api/media/upload' && req.method === 'POST') {
            const filename = reqUrl.searchParams.get('name') || `upload_${Date.now()}.mp4`;
            const safeName = `${Date.now()}_${path.basename(filename).replace(/[^a-zA-Z0-9._-]/g, '_')}`;
            const destPath = path.join(this.mediaDir, safeName);
            const writeStream = fs.createWriteStream(destPath);
            try {
                await pipeline(req, writeStream);
            }
            catch (err) {
                if (fs.existsSync(destPath))
                    fs.unlinkSync(destPath);
                throw err;
            }
            const assetId = `asset_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`;
            const asset = await probeMedia(destPath, assetId);
            const [stripPath, waveformPath] = await Promise.all([
                asset.kind !== 'audio' ? generateThumbnailStrip(asset, this.cacheDir).catch(() => null) : Promise.resolve(null),
                asset.hasAudio ? extractWaveformPeaks(asset, this.cacheDir).catch(() => null) : Promise.resolve(null),
            ]);
            asset.thumbnailStripPath = stripPath;
            asset.waveformPath = waveformPath;
            this.registeredAssets.set(asset.id, asset);
            return sendJson(req, res, 200, { asset });
        }
        // Import existing file path on disk
        if (pathname === '/api/media/import-path' && req.method === 'POST') {
            const body = await readJsonBody(req);
            const assetId = `asset_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`;
            const asset = await probeMedia(body.path, assetId);
            const [stripPath, waveformPath] = await Promise.all([
                asset.kind !== 'audio' ? generateThumbnailStrip(asset, this.cacheDir).catch(() => null) : Promise.resolve(null),
                asset.hasAudio ? extractWaveformPeaks(asset, this.cacheDir).catch(() => null) : Promise.resolve(null),
            ]);
            asset.thumbnailStripPath = stripPath;
            asset.waveformPath = waveformPath;
            if (body.generateProxy && asset.kind === 'video') {
                asset.proxyPath = await generateProxy(asset, this.cacheDir);
                asset.proxyStatus = 'ready';
            }
            this.registeredAssets.set(asset.id, asset);
            return sendJson(req, res, 200, { asset });
        }
        // Sample demo video (uses aesthetic v5 Demo Scene #1 when present, else procedural fallback)
        if (pathname === '/api/media/sample' && req.method === 'POST') {
            const demoFile = path.join(this.presetsAssetsDir, 'demo', DEMO_SCENES_CATALOG[0].filename);
            const samplePath = fs.existsSync(demoFile) ? demoFile : await createDemoMediaSample(this.mediaDir);
            const assetId = `asset_demo_${Date.now()}`;
            const asset = await probeMedia(samplePath, assetId);
            asset.name = DEMO_SCENES_CATALOG[0]?.name || 'Demo Sunset City';
            const [stripPath, waveformPath] = await Promise.all([
                generateThumbnailStrip(asset, this.cacheDir).catch(() => null),
                extractWaveformPeaks(asset, this.cacheDir).catch(() => null),
            ]);
            asset.thumbnailStripPath = stripPath;
            asset.waveformPath = waveformPath;
            asset.proxyPath = samplePath;
            asset.proxyStatus = 'ready';
            this.registeredAssets.set(asset.id, asset);
            return sendJson(req, res, 200, { asset });
        }
        // 6-scene Aesthetic Demo Pack (used by Template Trial & Demo Media button)
        if (pathname === '/api/media/demo-pack' && req.method === 'POST') {
            const assets = await Promise.all(DEMO_SCENES_CATALOG.map(async (scene, idx) => {
                const demoFile = path.join(this.presetsAssetsDir, 'demo', scene.filename);
                const filePath = fs.existsSync(demoFile) ? demoFile : await createDemoMediaSample(this.mediaDir);
                const assetId = `demo_${scene.id}_${Date.now()}_${idx}`;
                const asset = await probeMedia(filePath, assetId);
                asset.name = scene.name;
                const [stripPath, waveformPath] = await Promise.all([
                    generateThumbnailStrip(asset, this.cacheDir).catch(() => null),
                    extractWaveformPeaks(asset, this.cacheDir).catch(() => null),
                ]);
                asset.thumbnailStripPath = stripPath;
                asset.waveformPath = waveformPath;
                asset.proxyPath = filePath;
                asset.proxyStatus = 'ready';
                this.registeredAssets.set(asset.id, asset);
                return asset;
            }));
            return sendJson(req, res, 200, { assets });
        }
        // Persistent 3D LUT (.cube) Upload & Reload Retrieval
        if (pathname === '/api/luts/upload' && req.method === 'POST') {
            const body = await readJsonBody(req);
            const parsed = parseCubeLUT(body.content);
            const lutId = body.id || `lut_${Date.now()}`;
            const cubePath = path.join(this.lutsDir, `${lutId}.cube`);
            fs.writeFileSync(cubePath, body.content, 'utf8');
            return sendJson(req, res, 200, {
                id: lutId,
                title: parsed.title,
                size: parsed.size,
                filePath: cubePath,
                data: Array.from(parsed.data),
            });
        }
        const lutGetMatch = pathname.match(/^\/api\/luts\/([^/]+)$/);
        if (lutGetMatch && req.method === 'GET') {
            const lutId = path.basename(decodeURIComponent(lutGetMatch[1])).replace(/[^a-zA-Z0-9._-]/g, '');
            const cleanId = lutId.replace(/\.cube$/i, '');
            const userCube = path.join(this.lutsDir, `${cleanId}.cube`);
            const builtinCube = path.join(this.presetsAssetsDir, 'luts', `${cleanId}.cube`);
            const cubePath = fs.existsSync(userCube) ? userCube : fs.existsSync(builtinCube) ? builtinCube : null;
            if (!cubePath)
                return sendJson(req, res, 404, { error: 'LUT not found' });
            const parsed = parseCubeLUT(fs.readFileSync(cubePath, 'utf8'));
            return sendJson(req, res, 200, {
                id: cleanId,
                title: parsed.title,
                size: parsed.size,
                filePath: cubePath,
                data: Array.from(parsed.data),
            });
        }
        // Embedded Offline Presets API (LUTs, Fonts, Stickers, Audio/SFX Stream + MediaAsset Registration, Pack Importer)
        const presetFontMatch = pathname.match(/^\/api\/presets\/font\/([^/]+)$/);
        if (presetFontMatch && req.method === 'GET') {
            const safeName = path.basename(decodeURIComponent(presetFontMatch[1])).replace(/[^a-zA-Z0-9._-]/g, '');
            const fontPath = path.join(this.presetsAssetsDir, 'fonts', safeName);
            if (!safeName || !fs.existsSync(fontPath))
                return sendJson(req, res, 404, { error: 'Built-in CapCut font not found' });
            const ext = path.extname(safeName).toLowerCase();
            res.writeHead(200, {
                ...corsHeadersFor(req),
                'Content-Type': ext === '.otf' ? 'font/otf' : 'font/ttf',
                'Cache-Control': 'public, max-age=31536000, immutable',
            });
            fs.createReadStream(fontPath).pipe(res);
            return;
        }
        if (pathname === '/api/presets/fonts' && req.method === 'GET') {
            return sendJson(req, res, 200, { items: CAPCUT_FONTS_CATALOG });
        }
        const presetStickerMatch = pathname.match(/^\/api\/presets\/sticker\/([^/]+)$/);
        if (presetStickerMatch && req.method === 'GET') {
            const safeName = path.basename(decodeURIComponent(presetStickerMatch[1])).replace(/[^a-zA-Z0-9._-]/g, '');
            const stkPath = path.join(this.presetsAssetsDir, 'stickers', safeName);
            if (!safeName || !fs.existsSync(stkPath))
                return sendJson(req, res, 404, { error: 'Built-in CapCut sticker not found' });
            const ext = path.extname(safeName).toLowerCase();
            const mime = ext === '.gif' ? 'image/gif' : ext === '.webp' ? 'image/webp' : 'image/png';
            res.writeHead(200, {
                ...corsHeadersFor(req),
                'Content-Type': mime,
                'Cache-Control': 'public, max-age=31536000, immutable',
            });
            fs.createReadStream(stkPath).pipe(res);
            return;
        }
        if (pathname === '/api/capcut/sync-local-vault' && req.method === 'POST') {
            const body = await readJsonBody(req);
            const result = scanAndSyncLocalCapCutVault({
                dataDir: path.dirname(this.lutsDir),
                customDir: typeof body.dir === 'string' && body.dir.trim() ? body.dir.trim() : undefined,
            });
            return sendJson(req, res, 200, result);
        }
        if (pathname === '/api/capcut/import-template-url' && req.method === 'POST') {
            const body = await readJsonBody(req);
            const url = String(body.url ?? '').trim();
            if (!url)
                return sendJson(req, res, 400, { error: 'url is required' });
            const imported = await importCapCutTemplateFromUrl(url);
            return sendJson(req, res, 200, imported);
        }
        const presetLutMatch = pathname.match(/^\/api\/presets\/luts\/([^/]+)$/);
        if (presetLutMatch && req.method === 'GET') {
            const rawId = path.basename(decodeURIComponent(presetLutMatch[1])).replace(/[^a-zA-Z0-9._-]/g, '');
            const cleanId = rawId.replace(/\.cube$/i, '');
            const preset = LUT_BY_ID[cleanId];
            const cubePath = path.join(this.presetsAssetsDir, 'luts', preset ? preset.filename : `${cleanId}.cube`);
            if (!fs.existsSync(cubePath))
                return sendJson(req, res, 404, { error: 'Built-in LUT not found' });
            const parsed = parseCubeLUT(fs.readFileSync(cubePath, 'utf8'));
            return sendJson(req, res, 200, {
                id: cleanId,
                title: preset?.title || parsed.title,
                size: parsed.size,
                filePath: cubePath,
                data: Array.from(parsed.data),
            });
        }
        const presetAudioMatch = pathname.match(/^\/api\/presets\/audio\/([^/]+)$/);
        if (presetAudioMatch && req.method === 'GET') {
            const rawName = path.basename(decodeURIComponent(presetAudioMatch[1])).replace(/[^a-zA-Z0-9._-]/g, '');
            const cleanId = rawName.replace(/\.m4a$/i, '');
            const preset = AUDIO_BY_ID[cleanId];
            const audioPath = path.join(this.presetsAssetsDir, 'audio', preset ? preset.filename : `${cleanId}.m4a`);
            if (!fs.existsSync(audioPath))
                return sendJson(req, res, 404, { error: 'Built-in audio not found' });
            serveMediaWithRange(req, res, audioPath);
            return;
        }
        if (pathname === '/api/presets/audio/add' && req.method === 'POST') {
            const body = await readJsonBody(req);
            const preset = AUDIO_BY_ID[body.presetId];
            if (!preset)
                return sendJson(req, res, 404, { error: 'Unknown audio presetId' });
            const audioPath = path.join(this.presetsAssetsDir, 'audio', preset.filename);
            if (!fs.existsSync(audioPath)) {
                return sendJson(req, res, 404, { error: `Built-in audio missing on disk: ${preset.filename}` });
            }
            const stat = fs.statSync(audioPath);
            const assetId = `preset_${preset.id}`;
            const asset: MediaAsset = {
                id: assetId,
                name: preset.name,
                kind: 'audio',
                sourcePath: audioPath,
                durationUs: Math.round(preset.durationSec * US_PER_SEC),
                width: 0,
                height: 0,
                fps: 30,
                hasAudio: true,
                codecAudio: 'aac',
                fileSizeBytes: stat.size,
                createdAt: Date.now(),
                proxyStatus: 'ready',
                beatsUs: preset.beatsUs.length > 0 ? [...preset.beatsUs] : undefined,
            };
            asset.waveformPath = await extractWaveformPeaks(asset, this.cacheDir).catch(() => null);
            this.registeredAssets.set(asset.id, asset);
            return sendJson(req, res, 200, { asset, preset });
        }
        // Embedded Offline Stock Media Library (Intro, Animated BG, Outro, Overlays, Solids)
        if (pathname === '/api/presets/stock' && req.method === 'GET') {
            return sendJson(req, res, 200, { items: STOCK_MEDIA_CATALOG });
        }
        const presetStockMatch = pathname.match(/^\/api\/presets\/stock\/([^/]+)$/);
        if (presetStockMatch && req.method === 'GET') {
            const rawName = path.basename(decodeURIComponent(presetStockMatch[1])).replace(/[^a-zA-Z0-9._-]/g, '');
            const cleanId = rawName.replace(/\.mp4$/i, '');
            const preset = STOCK_BY_ID[cleanId];
            const stockPath = path.join(this.presetsAssetsDir, 'stock', preset ? preset.filename : `${cleanId}.mp4`);
            if (!fs.existsSync(stockPath))
                return sendJson(req, res, 404, { error: 'Built-in stock video not found' });
            serveMediaWithRange(req, res, stockPath);
            return;
        }
        if (pathname === '/api/presets/stock/add' && req.method === 'POST') {
            const body = await readJsonBody(req);
            const preset = STOCK_BY_ID[body.presetId];
            if (!preset)
                return sendJson(req, res, 404, { error: 'Unknown stock presetId' });
            const stockPath = path.join(this.presetsAssetsDir, 'stock', preset.filename);
            if (!fs.existsSync(stockPath)) {
                return sendJson(req, res, 404, { error: `Built-in stock missing on disk: ${preset.filename}` });
            }
            const assetId = `stock_${preset.id}_${Date.now()}`;
            const asset = await probeMedia(stockPath, assetId);
            asset.name = preset.name;
            asset.thumbnailStripPath = await generateThumbnailStrip(asset, this.cacheDir).catch(() => null);
            asset.proxyPath = stockPath;
            asset.proxyStatus = 'ready';
            this.registeredAssets.set(asset.id, asset);
            return sendJson(req, res, 200, { asset, preset });
        }
        if (pathname === '/api/presets/import-pack' && req.method === 'POST') {
            const body = await readJsonBody(req);
            const importedLuts = [];
            for (const lut of body.luts ?? []) {
                const cleanId = (lut.id || lut.filename || `pack_lut_${Date.now()}`)
                    .replace(/\.cube$/i, '')
                    .replace(/[^a-zA-Z0-9._-]/g, '_');
                const parsed = parseCubeLUT(lut.content);
                const cubePath = path.join(this.lutsDir, `${cleanId}.cube`);
                fs.writeFileSync(cubePath, lut.content, 'utf8');
                importedLuts.push({
                    id: cleanId,
                    title: parsed.title || cleanId,
                    size: parsed.size,
                    filePath: cubePath,
                    data: Array.from(parsed.data),
                });
            }
            const importedAudio = [];
            for (const af of body.audioFiles ?? []) {
                const safeName = path.basename(af.filename).replace(/[^a-zA-Z0-9._-]/g, '_');
                const outAudio = path.join(this.mediaDir, `pack_${Date.now()}_${safeName}`);
                fs.writeFileSync(outAudio, Buffer.from(af.base64, 'base64'));
                const probed = await probeMedia(outAudio, `pack_aud_${Date.now()}_${Math.random().toString(36).slice(2, 5)}`);
                probed.waveformPath = await extractWaveformPeaks(probed, this.cacheDir).catch(() => null);
                this.registeredAssets.set(probed.id, probed);
                importedAudio.push(probed);
            }
            return sendJson(req, res, 200, {
                ok: true,
                packName: body.packName || 'Local Pack',
                importedLuts,
                importedAudio,
            });
        }
        // Generate proxy on demand
        if (pathname === '/api/media/proxy' && req.method === 'POST') {
            const body = await readJsonBody(req);
            const project = this.db.getProject(body.projectId);
            const asset = project?.assets[body.assetId];
            if (!project || !asset)
                return sendJson(req, res, 404, { error: 'Asset not found' });
            const proxyPath = await generateProxy(asset, this.cacheDir);
            asset.proxyPath = proxyPath;
            asset.proxyStatus = 'ready';
            this.registeredAssets.set(asset.id, asset);
            const updated = this.db.applyProjectSnapshot(project.id, `Generate Proxy: ${asset.name}`, project);
            return sendJson(req, res, 200, { proxyPath, project: updated });
        }
        // Freeze Frame extraction at exact source timestamp
        if (pathname === '/api/media/freeze-frame' && req.method === 'POST') {
            const body = await readJsonBody(req);
            const project = this.db.getProject(body.projectId);
            const asset = project?.assets[body.assetId];
            if (!project || !asset)
                return sendJson(req, res, 404, { error: 'Asset not found' });
            const framePath = path.join(this.mediaDir, `freeze_${asset.id}_${Date.now()}.png`);
            await execFileAsync('ffmpeg', [
                '-y',
                '-ss', Math.max(0, body.sourceTimeUs / US_PER_SEC).toFixed(3),
                '-i', asset.sourcePath,
                '-frames:v', '1',
                framePath,
            ]);
            const freezeAsset = await probeMedia(framePath, `asset_freeze_${Date.now()}`);
            freezeAsset.durationUs = 2 * US_PER_SEC;
            freezeAsset.thumbnailStripPath = await generateThumbnailStrip(freezeAsset, this.cacheDir).catch(() => null);
            this.registeredAssets.set(freezeAsset.id, freezeAsset);
            return sendJson(req, res, 200, { asset: freezeAsset });
        }
        // System Fonts
        if (pathname === '/api/system/fonts' && req.method === 'GET') {
            const caps = getAiCapabilities(this.paths.projectRoot, this.modelsDir);
            const fonts = await listSystemFonts(caps.visionBinaryPath);
            return sendJson(req, res, 200, { fonts });
        }
        // Download Whisper GGML model
        if (pathname === '/api/ai/download-whisper' && req.method === 'POST') {
            const body = await readJsonBody(req);
            const resModel = await downloadWhisperModel(this.modelsDir, body.variant ?? 'tiny');
            return sendJson(req, res, 200, resModel);
        }
        // Offline AI Voiceover (TTS)
        if (pathname === '/api/ai/tts' && req.method === 'POST') {
            const body = await readJsonBody(req);
            if (!body.text?.trim())
                return sendJson(req, res, 400, { error: 'Missing TTS text' });
            const resTts = await generateLocalTtsVoiceover(body.text.trim(), body.language ?? 'vi', this.mediaDir, body.voice);
            const assetId = `asset_tts_${Date.now()}`;
            const asset = await probeMedia(resTts.audioPath, assetId);
            asset.name = `AI Voice: ${body.text.trim().slice(0, 22)}`;
            asset.transcript = [resTts.segment];
            asset.waveformPath = await extractWaveformPeaks(asset, this.cacheDir).catch(() => null);
            this.registeredAssets.set(asset.id, asset);
            return sendJson(req, res, 200, { asset, segment: resTts.segment });
        }
        // Smart Music Remix (auto-stretch/loop body + snap Outro to exact video duration)
        if (pathname === '/api/audio/smart-remix' && req.method === 'POST') {
            const body = await readJsonBody(req);
            const srcAsset = this.registeredAssets.get(body.assetId) ?? this.db.findAssetById(body.assetId);
            if (!srcAsset)
                return sendJson(req, res, 404, { error: 'Audio asset not found' });
            const outPath = path.join(this.mediaDir, `${srcAsset.id}_remix_${Date.now()}.m4a`);
            await smartRemixAudio(srcAsset.sourcePath, srcAsset.durationUs, body.targetDurationUs, body.outroStartUs, outPath);
            const remixAsset = await probeMedia(outPath, `asset_remix_${Date.now()}`);
            remixAsset.name = `${srcAsset.name} (Remix)`;
            remixAsset.waveformPath = await extractWaveformPeaks(remixAsset, this.cacheDir).catch(() => null);
            this.registeredAssets.set(remixAsset.id, remixAsset);
            return sendJson(req, res, 200, { asset: remixAsset });
        }
        // AI Endpoints
        if (pathname === '/api/ai/analyze' && req.method === 'POST') {
            const body = await readJsonBody(req);
            const project = this.db.getProject(body.projectId);
            const asset = project?.assets[body.assetId];
            if (!project || !asset)
                return sendJson(req, res, 404, { error: 'Asset not found' });
            const caps = getAiCapabilities(this.paths.projectRoot, this.modelsDir);
            if (body.task === 'silence') {
                const silences = await detectSilence(asset.sourcePath);
                return sendJson(req, res, 200, { silences });
            }
            if (body.task === 'scenes') {
                const scenesUs = await detectScenes(asset.sourcePath);
                asset.scenesUs = scenesUs;
                this.db.applyProjectSnapshot(project.id, `AI Scene Detect: ${asset.name}`, project);
                return sendJson(req, res, 200, { scenesUs });
            }
            if (body.task === 'beats') {
                const beatsUs = await detectBeats(asset.sourcePath, this.tempDir);
                asset.beatsUs = beatsUs;
                this.db.applyProjectSnapshot(project.id, `AI Beat Detect: ${asset.name}`, project);
                return sendJson(req, res, 200, { beatsUs });
            }
            if (body.task === 'transcribe') {
                const result = await transcribeMedia(asset, this.tempDir, this.modelsDir, body.language ?? 'vi', caps.visionBinaryPath);
                asset.transcript = result.segments;
                this.db.applyProjectSnapshot(project.id, `AI Transcribe: ${asset.name}`, project);
                return sendJson(req, res, 200, result);
            }
            if (body.task === 'highlights') {
                const highlights = await detectViralHighlights(asset, this.tempDir);
                return sendJson(req, res, 200, { highlights });
            }
            if (body.task === 'remove-fillers') {
                const tx = asset.transcript
                    ? asset.transcript
                    : (await transcribeMedia(asset, this.tempDir, this.modelsDir, body.language ?? 'vi', caps.visionBinaryPath)).segments;
                asset.transcript = tx;
                const fillers = findFillerWordSpans(tx);
                return sendJson(req, res, 200, { fillers });
            }
            if (body.task === 'matting') {
                if (!caps.visionBinaryPath) {
                    return sendJson(req, res, 503, { error: 'Apple Vision native binary not compiled' });
                }
                const maskPath = await runAppleVisionMatting(asset, this.cacheDir, caps.visionBinaryPath);
                asset.mattingMaskPath = maskPath;
                this.registeredAssets.set(asset.id, asset);
                this.db.applyProjectSnapshot(project.id, `AI Person Matting: ${asset.name}`, project);
                return sendJson(req, res, 200, { mattingMaskPath: maskPath });
            }
            if (body.task === 'object-matting') {
                if (!caps.visionBinaryPath) {
                    return sendJson(req, res, 503, { error: 'Apple Vision native binary not compiled' });
                }
                const maskPath = await runAppleVisionObjectMatting(asset, this.cacheDir, caps.visionBinaryPath, body.normX ?? 0.5, body.normY ?? 0.5);
                asset.mattingMaskPath = maskPath;
                asset.objectMaskPath = maskPath;
                this.registeredAssets.set(asset.id, asset);
                this.db.applyProjectSnapshot(project.id, `AI Object Segment: ${asset.name}`, project);
                return sendJson(req, res, 200, { mattingMaskPath: maskPath });
            }
            if (body.task === 'face-track') {
                if (!caps.visionBinaryPath) {
                    return sendJson(req, res, 503, { error: 'Apple Vision native binary not compiled' });
                }
                const track = await runAppleVisionFaceTrack(asset, this.cacheDir, caps.visionBinaryPath);
                return sendJson(req, res, 200, { track });
            }
            if (body.task === 'stabilize') {
                const stabPath = await stabilizeVideoFfmpeg(asset, this.cacheDir);
                const stabAsset = await probeMedia(stabPath, `asset_stab_${Date.now()}`);
                stabAsset.name = `${asset.name} (Chống rung)`;
                stabAsset.thumbnailStripPath = await generateThumbnailStrip(stabAsset, this.cacheDir).catch(() => null);
                this.registeredAssets.set(stabAsset.id, stabAsset);
                asset.stabilizedPath = stabPath;
                return sendJson(req, res, 200, { asset: stabAsset });
            }
            if (body.task === 'upscale') {
                const upPath = await upscaleVideoFfmpeg(asset, this.cacheDir);
                const upAsset = await probeMedia(upPath, `asset_up2x_${Date.now()}`);
                upAsset.name = `${asset.name} (2× Crisp)`;
                upAsset.thumbnailStripPath = await generateThumbnailStrip(upAsset, this.cacheDir).catch(() => null);
                this.registeredAssets.set(upAsset.id, upAsset);
                asset.upscaledPath = upPath;
                return sendJson(req, res, 200, { asset: upAsset });
            }
            if (body.task === 'stem-separate') {
                const { vocalsPath, instrumentalPath } = await separateAudioStems(asset, this.mediaDir);
                const vocalAsset = await probeMedia(vocalsPath, `asset_voc_${Date.now()}`);
                vocalAsset.name = `${asset.name} (Vocals)`;
                vocalAsset.waveformPath = await extractWaveformPeaks(vocalAsset, this.cacheDir).catch(() => null);
                const instAsset = await probeMedia(instrumentalPath, `asset_inst_${Date.now()}`);
                instAsset.name = `${asset.name} (Nhạc Nền)`;
                instAsset.waveformPath = await extractWaveformPeaks(instAsset, this.cacheDir).catch(() => null);
                this.registeredAssets.set(vocalAsset.id, vocalAsset);
                this.registeredAssets.set(instAsset.id, instAsset);
                return sendJson(req, res, 200, { vocalAsset, instrumentalAsset: instAsset });
            }
        }
        // Segment Pre-Render Cache
        if (pathname === '/api/prerender' && req.method === 'POST') {
            const body = await readJsonBody(req);
            const project = this.db.getProject(body.projectId);
            const clip = project?.clips[body.clipId];
            if (!project || !clip)
                return sendJson(req, res, 404, { error: 'Clip not found' });
            const resCache = await prerenderSegment(project, clip, path.join(this.cacheDir, 'prerender'), this.db);
            clip.prerenderHash = resCache.hash;
            const updated = this.db.applyProjectSnapshot(project.id, `Pre-render Segment: ${clip.name}`, project);
            return sendJson(req, res, 200, { ...resCache, project: updated });
        }
        // Start Async / SSE Export Job (Fast Path or Exact WYSIWYG Frame Pipe)
        if (pathname === '/api/export/start' && req.method === 'POST') {
            const body = await readJsonBody(req);
            const project = this.db.getProject(body.projectId);
            if (!project)
                return sendJson(req, res, 404, { error: 'Project not found' });
            const safeTitle = project.name.replace(/[^a-zA-Z0-9_-]/g, '_');
            const mode = body.options.mode ?? 'hardware';
            const ext = mode === 'audio-only' ? 'wav' : mode === 'subtitle-only' ? body.options.subtitleFormat ?? 'srt' : 'mp4';
            const outPath = body.options.outputPath || path.join(this.exportsDir, `${safeTitle}_${Date.now()}.${ext}`);
            const jobId = `exp_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`;
            const abortController = new AbortController();
            const job: ExportJobRecord = {
                id: jobId,
                status: 'running',
                progress: { percent: 0, outTimeUs: 0, fps: 0, speed: '0x', totalSizeBytes: 0 },
                abortController,
                listeners: new Set(),
            };
            this.exportJobs.set(jobId, job);
            const fullOpts: ExportOptions = {
                mode,
                codec: body.options.codec ?? 'h264',
                width: body.options.width ?? project.settings.width,
                height: body.options.height ?? project.settings.height,
                fps: body.options.fps ?? project.settings.fps,
                bitrateKbps: body.options.bitrateKbps ?? 10000,
                burnSubtitles: body.options.burnSubtitles ?? true,
                loudnorm: body.options.loudnorm ?? true,
                subtitleFormat: body.options.subtitleFormat,
                rangeStartUs: body.options.rangeStartUs ?? null,
                rangeEndUs: body.options.rangeEndUs ?? null,
                lutsDir: this.lutsDir,
                presetsAssetsDir: this.presetsAssetsDir,
                modelsDir: this.modelsDir,
                outputPath: outPath,
                abortSignal: abortController.signal,
                onProgress: (ev: ExportProgressEvent) => {
                    job.progress = ev;
                    this.emitJobEvent(job, 'progress', ev);
                },
            };
            if (mode === 'wysiwyg-pipe') {
                job.pipeSession = startWysiwygPipeExport(project, fullOpts);
                return sendJson(req, res, 200, { jobId, outputPath: outPath, mode: 'wysiwyg-pipe' });
            }
            void exportProject(project, fullOpts, this.tempDir, this.db)
                .then((result) => {
                job.status = 'done';
                job.result = result;
                job.progress = {
                    percent: 100,
                    outTimeUs: job.progress.outTimeUs,
                    fps: fullOpts.fps ?? 30,
                    speed: '100%',
                    totalSizeBytes: result.fileSizeBytes,
                };
                this.emitJobEvent(job, 'done', { result });
            })
                .catch((err) => {
                const msg = err instanceof Error ? err.message : String(err);
                job.status = abortController.signal.aborted ? 'cancelled' : 'error';
                job.error = msg;
                this.emitJobEvent(job, job.status, { error: msg });
            });
            return sendJson(req, res, 200, { jobId, outputPath: outPath, mode });
        }
        // Receive raw RGBA frame buffers for Exact WYSIWYG Frame-Pipe export
        const framesMatch = pathname.match(/^\/api\/export\/([^/]+)\/frames$/);
        if (framesMatch && req.method === 'POST') {
            const job = this.exportJobs.get(decodeURIComponent(framesMatch[1]));
            if (!job || !job.pipeSession)
                return sendJson(req, res, 404, { error: 'WYSIWYG job not found' });
            const buf = await readRawBuffer(req);
            await job.pipeSession.writeFrame(buf);
            return sendJson(req, res, 200, { ok: true, bytes: buf.byteLength });
        }
        const finishFramesMatch = pathname.match(/^\/api\/export\/([^/]+)\/finish-frames$/);
        if (finishFramesMatch && req.method === 'POST') {
            const job = this.exportJobs.get(decodeURIComponent(finishFramesMatch[1]));
            if (!job || !job.pipeSession)
                return sendJson(req, res, 404, { error: 'WYSIWYG job not found' });
            const result = await job.pipeSession.finish();
            job.status = 'done';
            job.result = result;
            this.emitJobEvent(job, 'done', { result });
            return sendJson(req, res, 200, { result });
        }
        // SSE Live Progress Stream
        const sseMatch = pathname.match(/^\/api\/export\/([^/]+)\/events$/);
        if (sseMatch && req.method === 'GET') {
            const job = this.exportJobs.get(decodeURIComponent(sseMatch[1]));
            if (!job)
                return sendJson(req, res, 404, { error: 'Export job not found' });
            res.writeHead(200, {
                'Content-Type': 'text/event-stream; charset=utf-8',
                'Cache-Control': 'no-cache',
                'Connection': 'keep-alive',
                ...corsHeadersFor(req),
            });
            const sendSse = (event: string, data: unknown) => {
                res.write(`event: ${event}\ndata: ${JSON.stringify(data)}\n\n`);
            };
            sendSse('progress', job.progress);
            if (job.status === 'done') {
                sendSse('done', { result: job.result });
                res.end();
                return;
            }
            if (job.status === 'error' || job.status === 'cancelled') {
                sendSse(job.status, { error: job.error ?? 'Cancelled' });
                res.end();
                return;
            }
            const listener: ExportJobListener = (event, data) => {
                sendSse(event, data);
                if (event === 'done' || event === 'error' || event === 'cancelled') {
                    job.listeners.delete(listener);
                    res.end();
                }
            };
            job.listeners.add(listener);
            req.on('close', () => job.listeners.delete(listener));
            return;
        }
        // Cancel running export job
        const cancelMatch = pathname.match(/^\/api\/export\/([^/]+)\/cancel$/);
        if (cancelMatch && req.method === 'POST') {
            const job = this.exportJobs.get(decodeURIComponent(cancelMatch[1]));
            if (!job)
                return sendJson(req, res, 404, { error: 'Export job not found' });
            job.status = 'cancelled';
            job.abortController.abort();
            job.pipeSession?.cancel();
            this.emitJobEvent(job, 'cancelled', { error: 'Cancelled by user' });
            return sendJson(req, res, 200, { cancelled: true });
        }
        // Synchronous Export endpoint (preserved for scripts / tests)
        if (pathname === '/api/export' && req.method === 'POST') {
            const body = await readJsonBody(req);
            const project = this.db.getProject(body.projectId);
            if (!project)
                return sendJson(req, res, 404, { error: 'Project not found' });
            const safeTitle = project.name.replace(/[^a-zA-Z0-9_-]/g, '_');
            const ext = body.options.mode === 'audio-only'
                ? 'wav'
                : body.options.mode === 'subtitle-only'
                    ? body.options.subtitleFormat ?? 'srt'
                    : 'mp4';
            const outPath = body.options.outputPath || path.join(this.exportsDir, `${safeTitle}_${Date.now()}.${ext}`);
            const result = await exportProject(project, {
                mode: body.options.mode ?? 'hardware',
                codec: body.options.codec ?? 'h264',
                width: body.options.width ?? project.settings.width,
                height: body.options.height ?? project.settings.height,
                fps: body.options.fps ?? project.settings.fps,
                bitrateKbps: body.options.bitrateKbps ?? 10000,
                burnSubtitles: body.options.burnSubtitles ?? true,
                loudnorm: body.options.loudnorm ?? true,
                subtitleFormat: body.options.subtitleFormat,
                rangeStartUs: body.options.rangeStartUs ?? null,
                rangeEndUs: body.options.rangeEndUs ?? null,
                lutsDir: this.lutsDir,
                presetsAssetsDir: this.presetsAssetsDir,
                modelsDir: this.modelsDir,
                outputPath: outPath,
            }, this.tempDir, this.db);
            return sendJson(req, res, 200, { result });
        }
        // Batch Render Queue
        if (pathname === '/api/export/batch' && req.method === 'POST') {
            const body = await readJsonBody(req);
            const results = [];
            for (const job of body.jobs ?? []) {
                const project = this.db.getProject(job.projectId);
                if (!project)
                    continue;
                const safeTitle = project.name.replace(/[^a-zA-Z0-9_-]/g, '_');
                const outPath = job.options.outputPath || path.join(this.exportsDir, `${safeTitle}_${Date.now()}.mp4`);
                const resExport = await exportProject(project, {
                    mode: job.options.mode ?? 'hardware',
                    codec: job.options.codec ?? 'h264',
                    width: job.options.width ?? project.settings.width,
                    height: job.options.height ?? project.settings.height,
                    fps: job.options.fps ?? project.settings.fps,
                    bitrateKbps: job.options.bitrateKbps ?? 10000,
                    burnSubtitles: job.options.burnSubtitles ?? true,
                    loudnorm: job.options.loudnorm ?? true,
                    lutsDir: this.lutsDir,
                    presetsAssetsDir: this.presetsAssetsDir,
                    modelsDir: this.modelsDir,
                    outputPath: outPath,
                }, this.tempDir, this.db);
                results.push({ projectId: project.id, name: project.name, ...resExport });
            }
            return sendJson(req, res, 200, { results });
        }
        // Interop
        if (pathname === '/api/interop/export' && req.method === 'POST') {
            const body = await readJsonBody(req);
            const project = this.db.getProject(body.projectId);
            if (!project)
                return sendJson(req, res, 404, { error: 'Project not found' });
            if (body.format === 'capcut') {
                return sendJson(req, res, 200, { filename: `${project.name}_draft_content.json`, content: JSON.stringify(exportToCapCutDraft(project), null, 2) });
            }
            if (body.format === 'fcpxml') {
                return sendJson(req, res, 200, { filename: `${project.name}.fcpxml`, content: exportToFCPXML(project) });
            }
            return sendJson(req, res, 200, { filename: `${project.name}.otio`, content: exportToOTIO(project) });
        }
        if (pathname === '/api/interop/import-capcut' && req.method === 'POST') {
            const body = await readJsonBody(req);
            const { project, report } = importFromCapCutDraftDetailed(body.draft, body.projectId, (p) => fs.existsSync(p));
            this.db.saveImportedProject(project);
            return sendJson(req, res, 200, { project, report });
        }
        if (pathname === '/api/interop/scan-capcut-local' && req.method === 'GET') {
            const customDir = reqUrl.searchParams.get('dir') || undefined;
            return sendJson(req, res, 200, { drafts: scanLocalCapCutDrafts(customDir) });
        }
        if (pathname === '/api/interop/import-path-draft' && req.method === 'POST') {
            const body = await readJsonBody(req);
            const rawPath = (body.draftPath || '').trim().replace(/^~(?=\/|$)/, os.homedir());
            if (!rawPath || !fs.existsSync(rawPath)) {
                return sendJson(req, res, 404, { error: 'Không tìm thấy file draft_content.json / draft_info.json tại đường dẫn này' });
            }
            let realHome;
            let realDraft;
            try {
                realHome = fs.realpathSync(os.homedir());
                realDraft = fs.realpathSync(rawPath);
            }
            catch {
                return sendJson(req, res, 404, { error: 'Đường dẫn CapCut Draft không hợp lệ' });
            }
            if (!(realDraft === realHome || realDraft.startsWith(realHome + path.sep)) || !realDraft.toLowerCase().endsWith('.json')) {
                return sendJson(req, res, 403, { error: 'Forbidden: CapCut draft path must be a .json file inside your home directory' });
            }
            const draftDir = path.dirname(realDraft);
            const pathResolver = (orig: string): string | null => {
                if (!orig)
                    return null;
                if (fs.existsSync(orig))
                    return orig;
                const base = path.basename(orig);
                const directInDraft = path.join(draftDir, base);
                if (fs.existsSync(directInDraft))
                    return directInDraft;
                const inResources = path.join(draftDir, 'Resources', base);
                if (fs.existsSync(inResources))
                    return inResources;
                return null;
            };
            const rawDraft = JSON.parse(fs.readFileSync(realDraft, 'utf8'));
            const { project, report } = importFromCapCutDraftDetailed(rawDraft, `proj_cc_${Date.now()}`, (p) => fs.existsSync(p), pathResolver);
            const folderName = path.basename(draftDir);
            project.name = rawDraft.name || folderName || project.name;
            Object.values(project.assets).forEach((a) => this.registeredAssets.set(a.id, a));
            this.db.saveImportedProject(project);
            return sendJson(req, res, 200, { project, report });
        }
        if (pathname === '/api/interop/import-universal' && req.method === 'POST') {
            const body = await readJsonBody(req);
            const buf = Buffer.from(body.contentBase64, 'base64');
            const ext = path.extname(body.filename).toLowerCase();
            let importedProject: Project;
            let report: unknown;
            if (ext === '.fcpxml' || ext === '.xml') {
                importedProject = importFromFCPXML(buf.toString('utf8'));
            }
            else if (ext === '.otio') {
                importedProject = importFromOTIO(buf.toString('utf8'));
            }
            else if (ext === '.tcapcut-tpl' || ext === '.capcut' || ext === '.zip' || ext === '.lottie') {
                const files = unzipBufferToMap(buf);
                const tplEntry = files.get('manifest.json');
                const ccEntry = Array.from(files.entries()).find(([k]) => k.endsWith('draft_content.json') || k.endsWith('draft_info.json'))?.[1];
                const lottieEntry = Array.from(files.entries()).find(([k]) => k.endsWith('.json'))?.[1];
                // Extract any bundled media/audio assets inside the template package safely into dataDir
                const MEDIA_EXTS = new Set(['.mp4', '.mov', '.mkv', '.webm', '.m4v', '.mp3', '.m4a', '.wav', '.aac', '.png', '.jpg', '.jpeg', '.webp']);
                const extractedMap = new Map<string, string>();
                const importDir = path.join(this.paths.dataDir, 'imported-templates', `imp_${Date.now()}`);
                for (const [entryName, entryBuf] of files.entries()) {
                    const entryExt = path.extname(entryName).toLowerCase();
                    if (!MEDIA_EXTS.has(entryExt) || entryBuf.length === 0)
                        continue;
                    const safeRel = entryName.replace(/\\/g, '/').replace(/^\/+/, '');
                    if (safeRel.includes('..'))
                        continue;
                    const base = path.basename(safeRel);
                    if (!base)
                        continue;
                    fs.mkdirSync(importDir, { recursive: true });
                    const outFile = path.join(importDir, `${extractedMap.size}_${base.replace(/[^a-zA-Z0-9._-]/g, '_')}`);
                    fs.writeFileSync(outFile, entryBuf);
                    extractedMap.set(safeRel.toLowerCase(), outFile);
                    extractedMap.set(base.toLowerCase(), outFile);
                }
                const zipResolver = (orig: string): string | null => {
                    if (!orig)
                        return null;
                    const norm = orig.replace(/\\/g, '/').toLowerCase();
                    const byRel = extractedMap.get(norm);
                    if (byRel && fs.existsSync(byRel))
                        return byRel;
                    const byBase = extractedMap.get(path.basename(norm));
                    if (byBase && fs.existsSync(byBase))
                        return byBase;
                    return fs.existsSync(orig) ? orig : null;
                };
                if (tplEntry) {
                    const pkg = JSON.parse(tplEntry.toString('utf8'));
                    importedProject = { ...pkg.project, id: `proj_tpl_${Date.now()}`, name: pkg.name };
                    for (const asset of Object.values(importedProject.assets)) {
                        const resolved = zipResolver(asset.sourcePath);
                        if (resolved)
                            asset.sourcePath = resolved;
                    }
                }
                else if (ccEntry) {
                    const parsed = importFromCapCutDraftDetailed(JSON.parse(ccEntry.toString('utf8')), `proj_cczip_${Date.now()}`, (p) => fs.existsSync(p), zipResolver);
                    importedProject = parsed.project;
                    report = parsed.report;
                }
                else if (lottieEntry) {
                    return sendJson(req, res, 200, { kind: 'lottie', lottieJson: lottieEntry.toString('utf8'), name: path.basename(body.filename, ext) });
                }
                else {
                    return sendJson(req, res, 400, { error: 'Không tìm thấy manifest.json / draft_content.json / draft_info.json / Lottie JSON trong gói zip' });
                }
            }
            else {
                const rawText = buf.toString('utf8');
                const parsedJson = JSON.parse(rawText);
                if (parsedJson.OTIO_SCHEMA) {
                    importedProject = importFromOTIO(rawText);
                }
                else if (parsedJson.format === 'tcapcut-template-v1' && parsedJson.project) {
                    const pkg = parsedJson;
                    importedProject = { ...pkg.project, id: `proj_tpl_${Date.now()}`, name: pkg.name };
                }
                else if (parsedJson.layers && Array.isArray(parsedJson.layers)) {
                    return sendJson(req, res, 200, { kind: 'lottie', lottieJson: rawText, name: path.basename(body.filename, ext) });
                }
                else {
                    const detailed = importFromCapCutDraftDetailed(parsedJson, `proj_cc_${Date.now()}`, (p) => fs.existsSync(p));
                    importedProject = detailed.project;
                    report = detailed.report;
                }
            }
            Object.values(importedProject.assets).forEach((a) => this.registeredAssets.set(a.id, a));
            this.db.saveImportedProject(importedProject);
            return sendJson(req, res, 200, { kind: 'project', project: importedProject, report });
        }
        if (pathname === '/api/templates/export-pack' && req.method === 'POST') {
            const body = await readJsonBody(req);
            const project = this.db.getProject(body.projectId);
            if (!project)
                return sendJson(req, res, 404, { error: 'Project not found' });
            const pkg = buildTemplatePackageFromProject(project, body.templateName);
            const entries: Array<{ name: string; data: string | Buffer }> = [
                { name: 'manifest.json', data: JSON.stringify(pkg, null, 2) },
            ];
            Object.values(project.luts ?? {}).forEach((lut) => {
                if (lut.filePath && fs.existsSync(lut.filePath)) {
                    entries.push({ name: `luts/${lut.id}.cube`, data: fs.readFileSync(lut.filePath) });
                }
            });
            const zipBuf = createZipBuffer(entries);
            return sendJson(req, res, 200, {
                filename: `${(body.templateName || project.name).replace(/[^a-zA-Z0-9_-]/g, '_')}.tcapcut-tpl`,
                contentBase64: zipBuf.toString('base64'),
            });
        }
        if (pathname === '/api/templates/custom' && req.method === 'GET') {
            return sendJson(req, res, 200, { templates: this.db.listCustomTemplates() });
        }
        if (pathname === '/api/templates/custom' && req.method === 'POST') {
            const body = await readJsonBody(req);
            const project = this.db.getProject(body.projectId);
            if (!project)
                return sendJson(req, res, 404, { error: 'Project not found' });
            const allClips = Object.values(project.clips);
            const durationUs = allClips.reduce((m, c) => Math.max(m, c.timelineStartUs + c.durationUs), 0);
            const rec: CustomTemplateRecord = {
                id: `mytpl_${Date.now()}`,
                name: body.name?.trim() || `${project.name} (Mẫu)`,
                categoryLabel: body.categoryLabel?.trim() || 'Mẫu Của Tôi',
                aspectRatio: project.settings.aspectRatio,
                durationUs,
                clipCount: allClips.length,
                previewGradient: body.previewGradient || 'linear-gradient(135deg, #06b6d4, #6366f1)',
                project: JSON.parse(JSON.stringify(project)) as Project,
                createdAt: Date.now(),
            };
            this.db.saveCustomTemplate(rec);
            return sendJson(req, res, 200, { template: rec });
        }
        const customTplMatch = pathname.match(/^\/api\/templates\/custom\/([^/]+)$/);
        if (customTplMatch && req.method === 'DELETE') {
            const id = decodeURIComponent(customTplMatch[1]);
            return sendJson(req, res, 200, { deleted: this.db.deleteCustomTemplate(id) });
        }
        if (pathname === '/api/interop/parse-lut' && req.method === 'POST') {
            const body = await readJsonBody(req);
            const parsed = parseCubeLUT(body.content);
            return sendJson(req, res, 200, {
                title: parsed.title,
                size: parsed.size,
                data: Array.from(parsed.data),
            });
        }
        if (pathname === '/api/interop/parse-srt' && req.method === 'POST') {
            const body = await readJsonBody(req);
            return sendJson(req, res, 200, { segments: parseSRT(body.content) });
        }
        // T-ChatCut v2 Copilot endpoints (multi-clip + optional LLM)
        if (pathname === '/api/chatcut/plan' && req.method === 'POST') {
            const body = await readJsonBody(req);
            const project = this.db.getProject(body.projectId);
            if (!project)
                return sendJson(req, res, 404, { error: 'Project not found' });
            const caps = getAiCapabilities(this.paths.projectRoot, this.modelsDir);
            const plan = await buildChatCutPlan(project, body.prompt, this.tempDir, this.modelsDir, {
                selectedClipId: body.selectedClipId,
                visionBinPath: caps.visionBinaryPath,
                llmConfig: body.llmConfig,
            });
            return sendJson(req, res, 200, { plan });
        }
        if (pathname === '/api/chatcut/apply' && req.method === 'POST') {
            const body = await readJsonBody(req);
            const project = this.db.getProject(body.projectId);
            if (!project)
                return sendJson(req, res, 404, { error: 'Project not found' });
            const next = applyChatCutPlan(project, body.plan);
            const saved = this.db.applyProjectSnapshot(project.id, `T-ChatCut: ${body.plan.prompt.slice(0, 40)}`, next);
            return sendJson(req, res, 200, { project: saved, history: this.db.getHistory(project.id) });
        }
        // === v7.0.0 Quick Create, AI Script-to-Video, Retention Audit, Brand Kits & Live Slot Swap ===
        if (pathname === '/api/brand-kits' && req.method === 'GET') {
            return sendJson(req, res, 200, { brandKits: this.db.listBrandKits() });
        }
        if (pathname === '/api/brand-kits' && req.method === 'POST') {
            const body = await readJsonBody(req);
            const id = body.id?.trim() || `bk_${Date.now()}`;
            const saved = this.db.saveBrandKit({
                id,
                name: body.name?.trim() || 'Brand Kit Mới',
                handleText: body.handleText ?? '',
                primaryColor: body.primaryColor || '#FFFFFF',
                secondaryColor: body.secondaryColor || '#0F172A',
                accentColor: body.accentColor || '#0A84FF',
                fontFamily: body.fontFamily || 'Inter, -apple-system, BlinkMacSystemFont, sans-serif',
                captionPreset: body.captionPreset || 'liquid-glass',
                defaultLutId: body.defaultLutId ?? null,
                introSubTemplateId: body.introSubTemplateId ?? null,
                outroSubTemplateId: body.outroSubTemplateId ?? null,
                createdAt: body.createdAt || Date.now(),
                updatedAt: Date.now(),
            });
            return sendJson(req, res, 200, { brandKit: saved });
        }
        const brandKitDelMatch = pathname.match(/^\/api\/brand-kits\/([^/]+)$/);
        if (brandKitDelMatch && req.method === 'DELETE') {
            const id = decodeURIComponent(brandKitDelMatch[1]);
            return sendJson(req, res, 200, { deleted: this.db.deleteBrandKit(id) });
        }
        if (pathname === '/api/ai/retention-audit' && req.method === 'POST') {
            const body = await readJsonBody(req);
            const project = this.db.getProject(body.projectId);
            if (!project) return sendJson(req, res, 404, { error: 'Project not found' });
            const report = auditTimelineRetention(project);
            if (body.autoFix && report.recommendedPlan.ops.length > 0) {
                const fixed = applyChatCutPlan(project, report.recommendedPlan);
                const saved = this.db.applyProjectSnapshot(project.id, `AI Retention Auto-Fix (${report.score}→)`, fixed);
                this.broadcastStudioEvent('project-updated', { projectId: saved.id, label: 'AI Retention Auto-Fix', source: 'studio', project: saved });
                const afterReport = auditTimelineRetention(saved);
                return sendJson(req, res, 200, { project: saved, history: this.db.getHistory(saved.id), report: afterReport, scoreBefore: report.score });
            }
            return sendJson(req, res, 200, { report });
        }
        if (pathname === '/api/ai/script-to-video' && req.method === 'POST') {
            const body = await readJsonBody(req);
            const scriptText = String(body.scriptText ?? '').trim();
            if (!scriptText) return sendJson(req, res, 400, { error: 'scriptText is required' });
            const pid = body.projectId?.trim() || `proj_s2v_${Date.now()}`;
            let existing = this.db.getProject(pid);
            if (!existing) {
                existing = this.db.createProject(pid, body.projectName?.trim() || 'AI Script Video');
            }
            const brandKit = body.brandKitId ? this.db.getBrandKit(body.brandKitId) : null;
            const userMediaAssets: MediaAsset[] = Array.isArray(body.mediaAssetIds)
                ? (body.mediaAssetIds as string[])
                    .map((id: string) => existing.assets[id] ?? this.registeredAssets.get(id))
                    .filter((a): a is MediaAsset => Boolean(a))
                : [];
            const built = await buildScriptToVideoProject({
                projectId: existing.id,
                projectName: body.projectName?.trim() || existing.name,
                scriptText,
                aspectRatio: body.aspectRatio || '9:16',
                language: body.language || 'vi',
                voiceName: body.voiceName,
                generateVoiceover: Boolean(body.generateVoiceover),
                lutId: body.lutId,
                musicId: body.musicId,
                captionPresetId: body.captionPresetId,
                mediaAssets: userMediaAssets,
                brandKit,
                presetsAssetsDir: this.presetsAssetsDir,
                mediaDir: this.mediaDir,
                onAssetRegistered: (a) => this.registeredAssets.set(a.id, a),
            });
            const saved = this.db.applyProjectSnapshot(existing.id, `AI Script-to-Video (${built.scenes.length} cảnh)`, built.project);
            this.broadcastStudioEvent('project-updated', { projectId: saved.id, label: 'AI Script-to-Video', source: 'studio', project: saved });
            return sendJson(req, res, 200, { project: saved, history: this.db.getHistory(saved.id), scenes: built.scenes, voiceoverCount: built.voiceoverCount, usedFallbackStock: built.usedFallbackStock });
        }
        if (pathname === '/api/quick-create/template' && req.method === 'POST') {
            const body = await readJsonBody(req);
            const tpl = TEMPLATE_BY_ID[String(body.templateId ?? '')];
            if (!tpl) return sendJson(req, res, 404, { error: `Unknown templateId: ${body.templateId}` });
            const pid = body.projectId?.trim() || `proj_qc_${Date.now()}`;
            let base = this.db.getProject(pid);
            if (!base) {
                base = this.db.createProject(pid, body.projectName?.trim() || tpl.name);
            }
            const slotAssets: MediaAsset[] = [];
            if (Array.isArray(body.assetIds)) {
                for (const aid of body.assetIds as string[]) {
                    const found = base.assets[aid] ?? this.registeredAssets.get(aid) ?? this.db.findAssetById(aid);
                    if (found) slotAssets.push(found);
                }
            }
            if (slotAssets.length === 0) {
                for (const demo of DEMO_SCENES_CATALOG) {
                    const fp = path.join(this.presetsAssetsDir, 'demo', demo.filename);
                    if (fs.existsSync(fp)) {
                        const stat = fs.statSync(fp);
                        const asset: MediaAsset = {
                            id: `demo_qc_${demo.id}`,
                            name: demo.name,
                            kind: 'video',
                            sourcePath: fp,
                            durationUs: Math.round(demo.durationSec * US_PER_SEC),
                            width: demo.width,
                            height: demo.height,
                            fps: 30,
                            hasAudio: false,
                            fileSizeBytes: stat.size,
                            createdAt: Date.now(),
                            proxyStatus: 'ready',
                        };
                        this.registeredAssets.set(asset.id, asset);
                        slotAssets.push(asset);
                    }
                }
            }
            let musicAsset: MediaAsset | null = null;
            const musPreset = AUDIO_BY_ID[body.musicId || tpl.musicId];
            if (musPreset) {
                const mp = path.join(this.presetsAssetsDir, 'audio', musPreset.filename);
                if (fs.existsSync(mp)) {
                    const stat = fs.statSync(mp);
                    musicAsset = {
                        id: `mus_${musPreset.id}`,
                        name: musPreset.name,
                        kind: 'audio',
                        sourcePath: mp,
                        durationUs: Math.round(musPreset.durationSec * US_PER_SEC),
                        width: 0,
                        height: 0,
                        fps: 30,
                        hasAudio: true,
                        fileSizeBytes: stat.size,
                        createdAt: Date.now(),
                        proxyStatus: 'ready',
                        beatsUs: musPreset.beatsUs,
                    };
                    this.registeredAssets.set(musicAsset.id, musicAsset);
                }
            }
            let next = applyVideoTemplateToProject(base, tpl, slotAssets, musicAsset, { textOverrides: body.textOverrides || {} });
            if (body.projectName?.trim()) next.name = body.projectName.trim();
            if (body.brandKitId) {
                const kit = this.db.getBrandKit(body.brandKitId);
                if (kit) next = applyBrandKitToProject(next, kit).project;
            }
            const saved = this.db.applyProjectSnapshot(base.id, `Quick Create: ${tpl.name}`, next);
            this.broadcastStudioEvent('project-updated', { projectId: saved.id, label: `Quick Create: ${tpl.name}`, source: 'studio', project: saved });
            return sendJson(req, res, 200, { project: saved, history: this.db.getHistory(saved.id) });
        }
        const v7ProjAction = pathname.match(/^\/api\/projects\/([^/]+)\/(duplicate|apply-brand-kit|replace-clip-media|batch-texts|subtitles)$/);
        if (v7ProjAction) {
            const pid = decodeURIComponent(v7ProjAction[1]);
            const action = v7ProjAction[2];
            if (action === 'duplicate' && req.method === 'POST') {
                const body = await readJsonBody(req);
                if (!this.db.getProject(pid)) return sendJson(req, res, 404, { error: 'Project not found' });
                const copy = this.db.duplicateProject(pid, `proj_${Date.now()}`, body.name);
                return sendJson(req, res, 200, { project: copy });
            }
            if (action === 'apply-brand-kit' && req.method === 'POST') {
                const body = await readJsonBody(req);
                const project = this.db.getProject(pid);
                if (!project) return sendJson(req, res, 404, { error: 'Project not found' });
                const kit = this.db.getBrandKit(String(body.brandKitId ?? ''));
                if (!kit) return sendJson(req, res, 404, { error: 'Brand Kit not found' });
                const applied = applyBrandKitToProject(project, kit, { applyLut: body.applyLut, includeWatermark: body.includeWatermark });
                const saved = this.db.applyProjectSnapshot(pid, `Brand Kit: ${kit.name}`, applied.project);
                this.broadcastStudioEvent('project-updated', { projectId: saved.id, label: `Brand Kit: ${kit.name}`, source: 'studio', project: saved });
                return sendJson(req, res, 200, { project: saved, history: this.db.getHistory(pid), updatedClips: applied.updatedClips });
            }
            if (action === 'replace-clip-media' && req.method === 'POST') {
                const body = await readJsonBody(req);
                const project = this.db.getProject(pid);
                if (!project) return sendJson(req, res, 404, { error: 'Project not found' });
                const next = JSON.parse(JSON.stringify(project));
                const clip = next.clips[String(body.clipId ?? '')];
                if (!clip) return sendJson(req, res, 404, { error: 'Clip not found' });
                let asset = body.assetId ? (next.assets[body.assetId] ?? this.registeredAssets.get(body.assetId) ?? this.db.findAssetById(body.assetId)) : null;
                if (!asset && typeof body.filePath === 'string' && body.filePath.trim()) {
                    const rawPath = body.filePath.trim().replace(/^~(?=\/|$)/, os.homedir());
                    if (!fs.existsSync(rawPath)) {
                        return sendJson(req, res, 404, { error: 'Replacement file not found' });
                    }
                    const realTarget = fs.realpathSync(rawPath);
                    const allowedRoots = [os.homedir(), this.paths.dataDir, this.presetsAssetsDir, os.tmpdir()]
                        .filter((r): r is string => Boolean(r) && fs.existsSync(r))
                        .map((r) => fs.realpathSync(r));
                    const isAllowed = allowedRoots.some((root) => realTarget === root || realTarget.startsWith(root + path.sep));
                    if (!isAllowed || fs.statSync(realTarget).isDirectory()) {
                        return sendJson(req, res, 403, { error: 'Forbidden replacement media path' });
                    }
                    try {
                        asset = await probeMedia(realTarget, `swap_${Date.now()}`);
                        this.registeredAssets.set(asset.id, asset);
                    } catch (err) {
                        return sendJson(req, res, 400, { error: `Invalid media file: ${err instanceof Error ? err.message : String(err)}` });
                    }
                }
                if (!asset) return sendJson(req, res, 400, { error: 'Replacement assetId or valid filePath required' });
                next.assets[asset.id] = asset;
                clip.assetId = asset.id;
                clip.kind = asset.kind === 'image' ? 'image' : asset.kind === 'audio' ? 'audio' : 'video';
                const slipUs = Math.max(0, Math.round(Number(body.sourceStartUs ?? 0)));
                clip.sourceStartUs = asset.kind === 'image' ? 0 : Math.min(slipUs, Math.max(0, asset.durationUs - clip.durationUs));
                clip.sourceDurationUs = asset.kind === 'image' ? clip.durationUs : Math.min(clip.durationUs, Math.max(100_000, asset.durationUs - clip.sourceStartUs));
                const saved = this.db.applyProjectSnapshot(pid, `Thay media: ${clip.name}`, next);
                this.broadcastStudioEvent('project-updated', { projectId: saved.id, label: `Thay media: ${clip.name}`, source: 'studio', project: saved });
                return sendJson(req, res, 200, { project: saved, history: this.db.getHistory(pid) });
            }
            if (action === 'batch-texts' && req.method === 'POST') {
                const body = await readJsonBody(req);
                const project = this.db.getProject(pid);
                if (!project) return sendJson(req, res, 404, { error: 'Project not found' });
                const next = JSON.parse(JSON.stringify(project)) as Project;
                let updated = 0;
                for (const ed of Array.isArray(body.edits) ? body.edits : []) {
                    const c = next.clips[String(ed.clipId ?? '')];
                    if (!c || c.kind !== 'text' || !c.text) continue;
                    if (typeof ed.text === 'string') {
                        c.text.text = ed.text;
                        c.name = ed.text.slice(0, 28) || c.name;
                        if (c.text.karaokeEnabled || (Array.isArray(c.text.words) && c.text.words.length > 0)) {
                            const rawWords = ed.text.trim().split(/\s+/).filter(Boolean);
                            const stepUs = Math.floor(c.durationUs / Math.max(1, rawWords.length));
                            c.text.words = rawWords.map((w: string, wi: number) => ({
                                text: w,
                                startUs: c.timelineStartUs + wi * stepUs,
                                endUs: c.timelineStartUs + Math.min(c.durationUs, (wi + 1) * stepUs),
                            }));
                        }
                    }
                    if (typeof ed.subtitleText === 'string') c.text.subtitleText = ed.subtitleText;
                    updated++;
                }
                const saved = this.db.applyProjectSnapshot(pid, `Cập nhật ${updated} chữ nhanh`, next);
                this.broadcastStudioEvent('project-updated', { projectId: saved.id, label: `Cập nhật ${updated} chữ nhanh`, source: 'studio', project: saved });
                return sendJson(req, res, 200, { project: saved, history: this.db.getHistory(pid), updated });
            }
            if (action === 'subtitles' && req.method === 'GET') {
                const project = this.db.getProject(pid);
                if (!project) return sendJson(req, res, 404, { error: 'Project not found' });
                const fmtParam = reqUrl.searchParams.get('format');
                const fmt = fmtParam === 'vtt' ? 'vtt' : fmtParam === 'ass' ? 'ass' : 'srt';
                const content = fmt === 'vtt'
                    ? exportSubtitlesToVTT(Object.values(project.clips))
                    : fmt === 'ass'
                        ? exportSubtitlesToASS(Object.values(project.clips), project.settings.width, project.settings.height)
                        : exportSubtitlesToSRT(Object.values(project.clips));
                return sendJson(req, res, 200, { format: fmt, content });
            }
        }
        // Serve built Studio frontend with injected session token (guarded against raw & URL-encoded path traversal)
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
            res.writeHead(200, { 'Content-Type': MIME_MAP[ext] ?? 'application/octet-stream' });
            fs.createReadStream(target).pipe(res);
            return;
        }
        sendJson(req, res, 404, { error: `Unknown route: ${pathname}` });
    }
}
