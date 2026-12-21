// language: TypeScript, file: packages/engine/src/mcp/muse-remote.ts, runtime: Node.js 22+, target: T-CapCut Engine
import crypto from 'node:crypto';
import fs from 'node:fs';
import type http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import type { McpToolDefinition } from './types.js';

export type MusePermissionTier = 'read_only' | 'safe_control' | 'full';

export interface MuseRemoteConfig {
  enabled: boolean;
  permission: MusePermissionTier;
}

export interface MuseRemoteStatusSnapshot {
  appSlug: string;
  serverName: string;
  port: number;
  remoteEnabled: boolean;
  permission: MusePermissionTier;
  maskedToken: string;
  tokenStorage: 'env' | 'file_0600';
  totalToolCount: number;
  allowedToolCount: number;
  allowedToolNames: string[];
  localMuseEndpoint: string;
  tailscalePath: string;
  tailscaleServeCommand: string;
  token?: string;
}

export const DEFAULT_TCAPCUT_MCP_PORT = 47890;
export const TCAPCUT_APP_SLUG = 't-capcut';
export const TCAPCUT_APP_FOLDER = 'T-CapCut';
export const MUSE_TOKEN_FILENAME = '.mcp-remote-token';
export const MUSE_CONFIG_FILENAME = 'mcp-remote-config.json';

const TIER_RANK: Record<MusePermissionTier, number> = {
  read_only: 0,
  safe_control: 1,
  full: 2,
};

export function isValidPermissionTier(raw: unknown): raw is MusePermissionTier {
  return raw === 'read_only' || raw === 'safe_control' || raw === 'full';
}

export function tierAllows(current: MusePermissionTier, required: MusePermissionTier): boolean {
  return TIER_RANK[current] >= TIER_RANK[required];
}

export function resolveTCapCutMcpPort(env: NodeJS.ProcessEnv = process.env): number {
  for (const key of ['TCAPCUT_MCP_PORT', 'TCAPCUT_PORT']) {
    const raw = env[key]?.trim();
    if (!raw) continue;
    const parsed = Number(raw);
    if (Number.isInteger(parsed) && parsed >= 1024 && parsed <= 65535) {
      return parsed;
    }
  }
  return DEFAULT_TCAPCUT_MCP_PORT;
}

export function resolveDefaultSecurityDir(dataDir?: string, env: NodeJS.ProcessEnv = process.env): string {
  const explicit = env.TCAPCUT_SECURITY_DIR?.trim();
  if (explicit) return explicit;
  if (dataDir) {
    const resolvedData = path.resolve(dataDir);
    const resolvedTmp = path.resolve(os.tmpdir());
    if (resolvedData === resolvedTmp || resolvedData.startsWith(resolvedTmp + path.sep)) {
      return path.join(resolvedData, 'security');
    }
  }
  if (env.NODE_ENV === 'test' || env.NODE_TEST_CONTEXT || env.VITEST) {
    return path.join(os.tmpdir(), 't-capcut-test-remote-mcp', 'security');
  }
  return path.join(os.homedir(), 'Library', 'Application Support', TCAPCUT_APP_FOLDER, 'security');
}

export function generateRemoteTokenHex(): string {
  return crypto.randomBytes(32).toString('hex');
}

export function maskRemoteToken(token: string): string {
  if (!token || token.length <= 12) return '••••••••';
  return `${token.slice(0, 6)}••••${token.slice(-4)}`;
}

export function constantTimeTokenEqual(expected: string, provided: string): boolean {
  if (!expected || !provided) return false;
  const a = Buffer.from(expected, 'utf8');
  const b = Buffer.from(provided, 'utf8');
  if (a.length !== b.length) return false;
  return crypto.timingSafeEqual(a, b);
}

export function verifyBearerHeader(rawHeader: string | string[] | undefined, expectedToken: string): boolean {
  if (!expectedToken || !rawHeader) return false;
  const header = Array.isArray(rawHeader) ? rawHeader[0] : rawHeader;
  if (!header) return false;
  const trimmed = header.trim();
  if (trimmed.length <= 7 || trimmed.slice(0, 7).toLowerCase() !== 'bearer ') return false;
  const provided = trimmed.slice(7).trim();
  if (!provided) return false;
  return constantTimeTokenEqual(expectedToken, provided);
}

function isValidPortString(raw: string): boolean {
  if (!/^\d{1,5}$/.test(raw)) return false;
  const port = Number(raw);
  return port >= 1 && port <= 65535;
}

export function isAllowedLoopbackHost(rawHost: string | undefined | null): boolean {
  if (!rawHost) return false;
  const lower = rawHost.trim().toLowerCase();
  if (!lower) return false;
  if (lower.startsWith('[::1]')) {
    if (lower === '[::1]') return true;
    if (!lower.startsWith('[::1]:')) return false;
    return isValidPortString(lower.slice('[::1]:'.length));
  }
  const colonIdx = lower.indexOf(':');
  const hostOnly = colonIdx >= 0 ? lower.slice(0, colonIdx) : lower;
  const portPart = colonIdx >= 0 ? lower.slice(colonIdx + 1) : '';
  if (hostOnly !== '127.0.0.1' && hostOnly !== 'localhost') return false;
  if (colonIdx >= 0 && !isValidPortString(portPart)) return false;
  return true;
}

export function isAllowedTailscaleHost(rawHost: string | undefined | null): boolean {
  if (!rawHost) return false;
  const lower = rawHost.trim().toLowerCase();
  if (!lower) return false;

  if (lower.startsWith('[')) {
    const closeIdx = lower.indexOf(']');
    if (closeIdx < 0) return false;
    const ipv6 = lower.slice(1, closeIdx);
    const tail = lower.slice(closeIdx + 1);
    if (tail) {
      if (!tail.startsWith(':') || !isValidPortString(tail.slice(1))) return false;
    }
    return ipv6.startsWith('fd7a:115c:a1e0:') && /^[0-9a-f:]+$/.test(ipv6);
  }

  // Raw IPv6 without brackets (e.g., from URL.hostname)
  if (lower.startsWith('fd7a:115c:a1e0:') && /^[0-9a-f:]+$/.test(lower)) {
    return true;
  }

  const colonIdx = lower.indexOf(':');
  let hostOnly = colonIdx >= 0 ? lower.slice(0, colonIdx) : lower;
  if (colonIdx >= 0 && !isValidPortString(lower.slice(colonIdx + 1))) return false;
  if (hostOnly.endsWith('.')) hostOnly = hostOnly.slice(0, -1);
  if (!hostOnly) return false;

  if (hostOnly.endsWith('.ts.net')) {
    const labels = hostOnly.split('.');
    if (labels.length < 3) return false;
    return labels.every(
      (label) => label.length > 0 && !label.startsWith('-') && !label.endsWith('-') && /^[a-z0-9-]+$/.test(label)
    );
  }

  const octets = hostOnly.split('.');
  if (octets.length === 4 && octets.every((o) => /^\d{1,3}$/.test(o))) {
    const nums = octets.map(Number);
    if (nums[0] === 100 && nums[1]! >= 64 && nums[1]! <= 127 && nums[2]! <= 255 && nums[3]! <= 255) {
      return true;
    }
  }
  return false;
}

export function isAllowedRemoteHost(rawHost: string | undefined | null): boolean {
  return isAllowedLoopbackHost(rawHost) || isAllowedTailscaleHost(rawHost);
}

export function isAllowedLoopbackOrigin(rawOrigin: string | undefined | null): boolean {
  if (!rawOrigin) return false;
  const trimmed = rawOrigin.trim().toLowerCase();
  if (!trimmed || trimmed === 'null') return false;
  try {
    const url = new URL(trimmed);
    if (url.protocol !== 'http:' && url.protocol !== 'https:') return false;
    if (url.username || url.password || url.pathname !== '/' || url.search || url.hash) return false;
    const h = url.hostname.toLowerCase();
    return h === '127.0.0.1' || h === 'localhost' || h === '::1' || h === '[::1]';
  } catch {
    return false;
  }
}

export function isAllowedRemoteOrigin(rawOrigin: string | undefined | null): boolean {
  if (!rawOrigin || !rawOrigin.trim()) return true;
  if (isAllowedLoopbackOrigin(rawOrigin)) return true;
  const trimmed = rawOrigin.trim().toLowerCase();
  if (trimmed === 'null') return false;
  try {
    const url = new URL(trimmed);
    if (url.protocol !== 'https:') return false;
    if (url.username || url.password || url.pathname !== '/' || url.search || url.hash) return false;
    return isAllowedTailscaleHost(url.hostname);
  } catch {
    return false;
  }
}

export function hasRemoteProxyHeaders(headers: http.IncomingHttpHeaders): boolean {
  return Boolean(
    headers['x-forwarded-for'] ||
      headers['x-forwarded-host'] ||
      headers['tailscale-user-login'] ||
      headers['tailscale-user-name']
  );
}

const FULL_MARKERS = [
  'delete',
  'remove',
  'drop',
  'purge',
  'wipe',
  'destroy',
  'reset',
  'shell',
  'exec',
  'eval',
  'run_command',
  'terminal',
  'raw_sql',
  'secret',
  'password',
  'credential',
  'private_key',
  'decrypt',
  'unseal',
  'cookie',
  'revoke',
  'kill',
  'shutdown',
  'format',
  'restore_backup',
  'sign_pdf',
  'sign_contract',
  'export_secret',
  'export_key',
  'transfer',
  'payout',
  'deploy',
  'push',
  'overwrite',
  'bypass',
  'inject',
  'patch_binary',
  'hook',
  'batch_factory',
];

const READ_PREFIXES = [
  'list_',
  'get_',
  'search_',
  'read_',
  'inspect_',
  'check_',
  'probe_',
  'query_',
  'find_',
  'fetch_',
  'lookup_',
  'audit_',
  'scan_',
  'analyze_',
  'calculate_',
  'convert_',
  'view_',
  'show_',
  'count_',
  'verify_',
  'validate_',
  'score_',
  'recommend_',
  'suggest_',
  'explain_',
  'describe_',
  'preview_',
  'diff_',
  'summarize_',
  'summary_',
  'status',
  'health',
  'ping',
  'echo',
  'info',
  'version',
  'catalog',
  'overview',
  'stats',
  'extract_',
  'parse_',
  'resolve_',
  'export_subtitles',
  'guide',
  'source_waveform',
  'timeline_page',
  'sfx_list',
  'music_styles',
  'motion_guide',
  'motion_contact_sheet',
];

const READ_SUFFIXES = [
  '_status',
  '_health',
  '_info',
  '_summary',
  '_stats',
  '_count',
  '_list',
  '_search',
  '_audit',
  '_report',
  '_preview',
  '_overview',
];

function hasMarkerToken(lowerToolName: string, marker: string): boolean {
  const normalized = lowerToolName.replace(/[^a-z0-9]+/g, '_').replace(/^_+|_+$/g, '');
  if (!normalized || !marker) return false;
  if (normalized === marker) return true;
  return (
    normalized.startsWith(`${marker}_`) ||
    normalized.endsWith(`_${marker}`) ||
    normalized.includes(`_${marker}_`)
  );
}

export function classifyTCapCutToolTier(
  tool: Pick<McpToolDefinition, 'name' | 'annotations'>,
  args?: Record<string, unknown>
): MusePermissionTier {
  const lower = tool.name.trim().toLowerCase();
  const stripped = lower.startsWith('tcapcut_') ? lower.slice('tcapcut_'.length) : lower;

  if (tool.annotations?.destructiveHint === true) return 'full';
  if (FULL_MARKERS.some((m) => hasMarkerToken(lower, m) || hasMarkerToken(stripped, m))) {
    return 'full';
  }

  // Dual-mode tools that mutate state or write arbitrary paths when specific args are supplied
  if (lower === 'tcapcut_ai_models' && (args?.action === undefined || args?.action === 'list')) {
    return 'read_only';
  }
  if (lower === 'tcapcut_voice_clone_manage') {
    if (args?.action === undefined || args?.action === 'list') return 'read_only';
    if (args?.action === 'delete') return 'full';
    return 'safe_control';
  }
  if (lower === 'tcapcut_favorites_manage') {
    if (args?.action === undefined || args?.action === 'list') return 'read_only';
    return 'safe_control';
  }
  if (lower === 'tcapcut_audit_timeline' && args?.autoFix === true) {
    return 'safe_control';
  }
  if (lower === 'tcapcut_export_subtitles' && typeof args?.outputPath === 'string' && args.outputPath.trim().length > 0) {
    return 'safe_control';
  }

  if (tool.annotations?.readOnlyHint === true) return 'read_only';
  if (tool.annotations?.readOnlyHint === false) return 'safe_control';

  if (READ_PREFIXES.some((p) => stripped.startsWith(p) || stripped === p || lower.startsWith(p) || lower === p)) {
    return 'read_only';
  }
  if (READ_SUFFIXES.some((s) => stripped.endsWith(s))) {
    return 'read_only';
  }
  return 'safe_control';
}

function writeSecretFileAtomic(dir: string, filePath: string, content: string): void {
  fs.mkdirSync(dir, { recursive: true, mode: 0o700 });
  try {
    fs.chmodSync(dir, 0o700);
  } catch {
    // ignore on platforms without POSIX chmod
  }
  const tmpPath = path.join(dir, `.tmp-${process.pid}-${crypto.randomBytes(6).toString('hex')}`);
  let fd: number | null = null;
  try {
    fd = fs.openSync(tmpPath, fs.constants.O_WRONLY | fs.constants.O_CREAT | fs.constants.O_EXCL, 0o600);
    try {
      fs.fchmodSync(fd, 0o600);
    } catch {
      // ignore
    }
    fs.writeFileSync(fd, content, 'utf8');
    fs.fsyncSync(fd);
    fs.closeSync(fd);
    fd = null;
    fs.renameSync(tmpPath, filePath);
    try {
      fs.chmodSync(filePath, 0o600);
    } catch {
      // ignore
    }
  } catch (err) {
    if (fd !== null) {
      try {
        fs.closeSync(fd);
      } catch {
        // ignore
      }
    }
    try {
      if (fs.existsSync(tmpPath)) fs.unlinkSync(tmpPath);
    } catch {
      // ignore
    }
    throw err;
  }
}

export class TCapCutMuseRemoteStore {
  readonly securityDir: string;
  readonly envTokenKey = 'TCAPCUT_MCP_REMOTE_TOKEN';
  private token: string;
  private tokenStorage: 'env' | 'file_0600';
  private config: MuseRemoteConfig;

  constructor(opts: { securityDir: string; env?: NodeJS.ProcessEnv; defaultEnabled?: boolean; defaultPermission?: MusePermissionTier }) {
    this.securityDir = opts.securityDir;
    const env = opts.env ?? process.env;

    const envTok = env[this.envTokenKey]?.trim();
    if (envTok && envTok.length >= 16) {
      this.token = envTok;
      this.tokenStorage = 'env';
    } else {
      const tokenPath = path.join(this.securityDir, MUSE_TOKEN_FILENAME);
      let loaded = '';
      try {
        loaded = fs.readFileSync(tokenPath, 'utf8').trim();
      } catch {
        loaded = '';
      }
      if (loaded.length >= 16) {
        this.token = loaded;
        this.tokenStorage = 'file_0600';
      } else {
        this.token = generateRemoteTokenHex();
        this.tokenStorage = 'file_0600';
        try {
          writeSecretFileAtomic(this.securityDir, tokenPath, this.token);
        } catch {
          // non-fatal
        }
      }
    }

    let cfg: MuseRemoteConfig = {
      enabled: opts.defaultEnabled ?? true,
      permission: opts.defaultPermission ?? 'read_only',
    };
    const cfgPath = path.join(this.securityDir, MUSE_CONFIG_FILENAME);
    try {
      const parsed = JSON.parse(fs.readFileSync(cfgPath, 'utf8')) as Partial<MuseRemoteConfig>;
      if (typeof parsed.enabled === 'boolean') cfg.enabled = parsed.enabled;
      if (isValidPermissionTier(parsed.permission)) cfg.permission = parsed.permission;
    } catch {
      // default config
    }

    const envEnabled = env.TCAPCUT_MCP_REMOTE_ENABLED?.trim().toLowerCase();
    if (envEnabled) {
      if (['1', 'true', 'yes', 'on'].includes(envEnabled)) cfg.enabled = true;
      else if (['0', 'false', 'no', 'off'].includes(envEnabled)) cfg.enabled = false;
    }
    const envPerm = env.TCAPCUT_MCP_REMOTE_PERMISSION?.trim().toLowerCase();
    if (isValidPermissionTier(envPerm)) {
      cfg.permission = envPerm;
    }
    this.config = cfg;
  }

  getConfig(): MuseRemoteConfig {
    return { ...this.config };
  }

  revealToken(): string {
    return this.token;
  }

  updateConfig(patch: { enabled?: boolean; permission?: MusePermissionTier }): MuseRemoteConfig {
    const next: MuseRemoteConfig = {
      enabled: typeof patch.enabled === 'boolean' ? patch.enabled : this.config.enabled,
      permission: isValidPermissionTier(patch.permission) ? patch.permission : this.config.permission,
    };
    this.config = next;
    writeSecretFileAtomic(this.securityDir, path.join(this.securityDir, MUSE_CONFIG_FILENAME), JSON.stringify(next, null, 2));
    return { ...this.config };
  }

  rotateToken(): string {
    const fresh = generateRemoteTokenHex();
    writeSecretFileAtomic(this.securityDir, path.join(this.securityDir, MUSE_TOKEN_FILENAME), fresh);
    this.token = fresh;
    this.tokenStorage = 'file_0600';
    return fresh;
  }

  getStatusSnapshot(port: number, tools: McpToolDefinition[], includeToken = false): MuseRemoteStatusSnapshot {
    const allowed = tools
      .filter((t) => tierAllows(this.config.permission, classifyTCapCutToolTier(t)))
      .map((t) => t.name)
      .sort();
    const tailscalePath = `/${TCAPCUT_APP_SLUG}/mcp`;
    const localMuseEndpoint = `http://127.0.0.1:${port}/muse/mcp`;
    return {
      appSlug: TCAPCUT_APP_SLUG,
      serverName: 'tcapcut-mcp-server',
      port,
      remoteEnabled: this.config.enabled,
      permission: this.config.permission,
      maskedToken: maskRemoteToken(this.token),
      tokenStorage: this.tokenStorage,
      totalToolCount: tools.length,
      allowedToolCount: allowed.length,
      allowedToolNames: allowed,
      localMuseEndpoint,
      tailscalePath,
      tailscaleServeCommand: `tailscale serve --bg --https=443 --set-path=${tailscalePath} ${localMuseEndpoint}`,
      ...(includeToken ? { token: this.token } : {}),
    };
  }
}
