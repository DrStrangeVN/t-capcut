// @ts-nocheck
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import readline from 'node:readline';
import { fileURLToPath } from 'node:url';
import { MCP_TOOLS_V2, ProjectDatabase, TCapCutMcpCore, } from '@t-capcut/engine';
export const MCP_TOOLS = MCP_TOOLS_V2;
export class TCapCutMcpHandler {
    core;
    constructor(db: any, dataDir: string, opts?: { projectRoot?: string; presetsAssetsDir?: string }) {
        const __dirname = path.dirname(fileURLToPath(import.meta.url));
        const projectRoot = opts?.projectRoot ?? path.resolve(__dirname, '..', '..', '..');
        const presetsCandidates = [
            opts?.presetsAssetsDir,
            process.env.TCAPCUT_PRESETS_ASSETS,
            path.join(projectRoot, 'packages', 'presets', 'assets'),
            path.join(projectRoot, 'presets-assets'),
            '/Applications/T-CapCut.app/Contents/Resources/presets-assets',
        ].filter((x) => Boolean(x));
        const presetsAssetsDir = presetsCandidates.find((d) => fs.existsSync(d)) ?? presetsCandidates[0];
        this.core = new TCapCutMcpCore({
            db,
            dataDir,
            projectRoot,
            presetsAssetsDir,
        });
    }
    async handleRpc(req, clientLabel = 'stdio-mcp') {
        return this.core.handleRpc(req, clientLabel);
    }
}
function discoverLiveStudioEndpoint(preferredDataDir) {
    const candidates = [
        path.join(preferredDataDir, 'runtime.json'),
        path.join(os.homedir(), 'Library', 'Application Support', 'T-CapCut', 'runtime.json'),
        path.join(os.homedir(), '.tcapcut-runtime.json'),
    ];
    for (const file of candidates) {
        try {
            if (!fs.existsSync(file))
                continue;
            const parsed = JSON.parse(fs.readFileSync(file, 'utf8'));
            if (parsed.mcpUrl && typeof parsed.port === 'number') {
                return {
                    port: parsed.port,
                    mcpUrl: parsed.mcpUrl,
                    dataDir: parsed.dataDir || preferredDataDir,
                    pid: parsed.pid,
                };
            }
        }
        catch {
            // ignore invalid runtime json
        }
    }
    return null;
}
async function tryProxyToLiveStudio(req, discovery) {
    try {
        const controller = new AbortController();
        const timer = setTimeout(() => controller.abort(), 30_000);
        try {
            const headers = {
                'Content-Type': 'application/json',
                'X-MCP-Client': process.env.TCAPCUT_MCP_CLIENT || 'stdio-bridge',
            };
            if (process.env.TCAPCUT_MCP_TOKEN) {
                headers.Authorization = `Bearer ${process.env.TCAPCUT_MCP_TOKEN}`;
            }
            const res = await fetch(discovery.mcpUrl, {
                method: 'POST',
                headers,
                body: JSON.stringify(req),
                signal: controller.signal,
            });
            if (!res.ok)
                return { ok: false };
            if (res.status === 202)
                return { ok: true, response: null };
            const json = await res.json();
            return { ok: true, response: json };
        }
        finally {
            clearTimeout(timer);
        }
    }
    catch {
        return { ok: false };
    }
}
function isMainModule() {
    const entry = process.argv[1];
    if (!entry)
        return false;
    return path.resolve(entry) === fileURLToPath(import.meta.url);
}
if (isMainModule()) {
    const __dirname = path.dirname(fileURLToPath(import.meta.url));
    const inAppBundle = __dirname.includes('.app/Contents/Resources');
    const projectRoot = inAppBundle
        ? path.resolve(__dirname, '..', '..')
        : path.resolve(__dirname, '..', '..', '..');
    const appSupportDir = path.join(os.homedir(), 'Library', 'Application Support', 'T-CapCut');
    const defaultDataDir = process.env.TCAPCUT_DATA_DIR ||
        (inAppBundle || fs.existsSync(appSupportDir) || fs.existsSync(path.join(appSupportDir, 'tcapcut.sqlite'))
            ? appSupportDir
            : path.join(projectRoot, '.tcapcut-data'));
    fs.mkdirSync(defaultDataDir, { recursive: true });
    let localHandler = null;
    const getLocalHandler = () => {
        if (!localHandler) {
            const db = new ProjectDatabase(path.join(defaultDataDir, 'tcapcut.sqlite'));
            localHandler = new TCapCutMcpHandler(db, defaultDataDir, { projectRoot });
        }
        return localHandler;
    };
    // Never log to stdout in stdio MCP servers (stderr only)
    process.stderr.write(`[tcapcut-mcp] Ready (v7.0.0, dataDir=${defaultDataDir})\n`);
    const rl = readline.createInterface({ input: process.stdin, crlfDelay: Infinity });
    rl.on('line', async (line) => {
        if (!line.trim())
            return;
        let req = null;
        try {
            req = JSON.parse(line);
            const isNotification = req.id === undefined && req.method?.startsWith('notifications/');
            // Prefer forwarding to live running T-CapCut Studio so edits stream live into the open GUI!
            const live = discoverLiveStudioEndpoint(defaultDataDir);
            if (live) {
                const proxied = await tryProxyToLiveStudio(req, live);
                if (proxied.ok) {
                    if (!isNotification && proxied.response) {
                        process.stdout.write(JSON.stringify(proxied.response) + '\n');
                    }
                    return;
                }
            }
            if (isNotification) {
                await getLocalHandler().handleRpc(req, 'stdio-offline');
                return;
            }
            const result = await getLocalHandler().handleRpc(req, 'stdio-offline');
            process.stdout.write(JSON.stringify({ jsonrpc: '2.0', id: req.id ?? null, result }) + '\n');
        }
        catch (err) {
            const msg = err instanceof Error ? err.message : String(err);
            process.stdout.write(JSON.stringify({
                jsonrpc: '2.0',
                id: req?.id ?? null,
                error: { code: -32000, message: msg },
            }) + '\n');
        }
    });
}
