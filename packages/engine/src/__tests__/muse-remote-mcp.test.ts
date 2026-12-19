// language: TypeScript, file: packages/engine/src/__tests__/muse-remote-mcp.test.ts, runtime: Node.js 22+, target: T-CapCut Engine
import assert from 'node:assert/strict';
import fs from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import { describe, it } from 'node:test';
import {
  DEFAULT_TCAPCUT_MCP_PORT,
  MUSE_CONFIG_FILENAME,
  MUSE_TOKEN_FILENAME,
  TCapCutMuseRemoteStore,
  resolveTCapCutMcpPort,
} from '../mcp/muse-remote.js';
import { TCapCutEngineServer } from '../server.js';

interface RawResponse {
  status: number;
  headers: http.IncomingHttpHeaders;
  text: string;
  json: <T = Record<string, unknown>>() => T;
}

function rawRequest(
  port: number,
  opts: {
    method: string;
    path: string;
    headers?: Record<string, string>;
    body?: unknown;
  }
): Promise<RawResponse> {
  return new Promise((resolve, reject) => {
    const payload = opts.body === undefined ? undefined : typeof opts.body === 'string' ? opts.body : JSON.stringify(opts.body);
    const headers: Record<string, string> = {
      ...(payload !== undefined ? { 'Content-Type': 'application/json', 'Content-Length': String(Buffer.byteLength(payload)) } : {}),
      ...(opts.headers ?? {}),
    };
    const req = http.request(
      {
        hostname: '127.0.0.1',
        port,
        method: opts.method,
        path: opts.path,
        headers,
      },
      (res) => {
        const chunks: Buffer[] = [];
        res.on('data', (c) => chunks.push(Buffer.isBuffer(c) ? c : Buffer.from(c)));
        res.on('end', () => {
          const text = Buffer.concat(chunks).toString('utf8');
          resolve({
            status: res.statusCode ?? 0,
            headers: res.headers,
            text,
            json: <T = Record<string, unknown>>() => JSON.parse(text) as T,
          });
        });
      }
    );
    req.on('error', reject);
    if (payload !== undefined) req.write(payload);
    req.end();
  });
}

describe('T-CapCut Muse Remote MCP Standard', () => {
  it('resolves TCAPCUT_MCP_PORT over TCAPCUT_PORT and falls back to 47890', () => {
    assert.equal(resolveTCapCutMcpPort({}), DEFAULT_TCAPCUT_MCP_PORT);
    assert.equal(resolveTCapCutMcpPort({ TCAPCUT_PORT: '48001' }), 48001);
    assert.equal(resolveTCapCutMcpPort({ TCAPCUT_PORT: '48001', TCAPCUT_MCP_PORT: '48999' }), 48999);
    assert.equal(resolveTCapCutMcpPort({ TCAPCUT_MCP_PORT: 'invalid' }), DEFAULT_TCAPCUT_MCP_PORT);
  });

  it('supports TCAPCUT_MCP_REMOTE_TOKEN env override without touching user files', () => {
    const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'tcapcut-muse-env-'));
    try {
      const envToken = 'a'.repeat(64);
      const store = new TCapCutMuseRemoteStore({
        securityDir: path.join(tmp, 'security'),
        env: { TCAPCUT_MCP_REMOTE_TOKEN: envToken, TCAPCUT_MCP_REMOTE_PERMISSION: 'safe_control' },
      });
      assert.equal(store.revealToken(), envToken);
      assert.equal(store.getConfig().permission, 'safe_control');
      assert.equal(fs.existsSync(path.join(tmp, 'security', MUSE_TOKEN_FILENAME)), false);
    } finally {
      fs.rmSync(tmp, { recursive: true, force: true });
    }
  });

  it('enforces all 7 Muse Remote MCP invariants end-to-end while keeping loopback /mcp backward-compatible', async () => {
    const tmpRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'tcapcut-muse-e2e-'));
    const dataDir = path.join(tmpRoot, 'data');
    const securityDir = path.join(tmpRoot, 'security');
    const projectRoot = path.resolve(process.cwd(), '..', '..');

    const srv = new TCapCutEngineServer({ projectRoot, dataDir, securityDir });
    const { port } = await srv.start(0);

    try {
      // 0600 file permissions & 256-bit hex token
      const tokenPath = path.join(securityDir, MUSE_TOKEN_FILENAME);
      assert.equal(fs.existsSync(tokenPath), true);
      assert.equal(fs.statSync(securityDir).mode & 0o777, 0o700);
      assert.equal(fs.statSync(tokenPath).mode & 0o777, 0o600);
      const initialToken = fs.readFileSync(tokenPath, 'utf8').trim();
      assert.match(initialToken, /^[0-9a-f]{64}$/);

      // 1. Evil Host -> 403
      const evilHostMuse = await rawRequest(port, {
        method: 'POST',
        path: '/muse/mcp',
        headers: { Host: 'evil.example.com', Authorization: `Bearer ${initialToken}` },
        body: { jsonrpc: '2.0', id: 1, method: 'ping' },
      });
      assert.equal(evilHostMuse.status, 403);
      assert.equal(evilHostMuse.headers['cache-control'], 'no-store');

      const evilHostMcp = await rawRequest(port, {
        method: 'POST',
        path: '/mcp',
        headers: { Host: 'evil.example.com' },
        body: { jsonrpc: '2.0', id: 1, method: 'ping' },
      });
      assert.equal(evilHostMcp.status, 403);

      // 2. Evil Origin -> 403 (including 'null' and non-HTTPS Tailscale origin)
      for (const badOrigin of ['https://evil.example.com', 'http://mac.tailnet.ts.net', 'null']) {
        const res = await rawRequest(port, {
          method: 'POST',
          path: '/muse/mcp',
          headers: { Origin: badOrigin, Authorization: `Bearer ${initialToken}` },
          body: { jsonrpc: '2.0', id: 2, method: 'ping' },
        });
        assert.equal(res.status, 403, `Expected 403 for Origin=${badOrigin}`);
      }

      // 3. Missing / wrong Bearer -> 401 + WWW-Authenticate: Bearer
      const noAuth = await rawRequest(port, {
        method: 'POST',
        path: '/muse/mcp',
        body: { jsonrpc: '2.0', id: 3, method: 'ping' },
      });
      assert.equal(noAuth.status, 401);
      assert.match(String(noAuth.headers['www-authenticate'] ?? ''), /^Bearer/i);
      assert.equal(noAuth.headers['cache-control'], 'no-store');

      const badAuth = await rawRequest(port, {
        method: 'POST',
        path: '/muse/mcp',
        headers: { Authorization: `Bearer ${'0'.repeat(64)}` },
        body: { jsonrpc: '2.0', id: 4, method: 'ping' },
      });
      assert.equal(badAuth.status, 401);
      assert.match(String(badAuth.headers['www-authenticate'] ?? ''), /^Bearer/i);

      // 4. Tailscale /mcp detection (Host & proxy headers) -> 401 without Bearer, 200 with Bearer
      for (const remoteHeaders of [
        { Host: 'mac-mini.tail1234.ts.net' },
        { Host: '100.64.12.34:443' },
        { Host: '[fd7a:115c:a1e0::1]:443' },
        { 'X-Forwarded-For': '100.64.0.9' },
        { 'X-Forwarded-Host': 'mac-mini.tail1234.ts.net' },
        { 'Tailscale-User-Login': 'tri@example.com' },
        { 'Tailscale-User-Name': 'Tri' },
      ] as Array<Record<string, string>>) {
        const denied = await rawRequest(port, {
          method: 'POST',
          path: '/mcp',
          headers: remoteHeaders,
          body: { jsonrpc: '2.0', id: 5, method: 'ping' },
        });
        assert.equal(denied.status, 401, `Expected 401 on /mcp with ${JSON.stringify(remoteHeaders)}`);
        assert.match(String(denied.headers['www-authenticate'] ?? ''), /^Bearer/i);

        const allowed = await rawRequest(port, {
          method: 'POST',
          path: '/mcp',
          headers: { ...remoteHeaders, Authorization: `Bearer ${initialToken}`, Origin: 'https://mac-mini.tail1234.ts.net' },
          body: { jsonrpc: '2.0', id: 6, method: 'ping' },
        });
        assert.equal(allowed.status, 200, `Expected 200 on /mcp with valid Bearer and ${JSON.stringify(remoteHeaders)}`);
      }

      // 5. Streamable HTTP semantics: GET -> 405 Allow: POST, DELETE; DELETE -> 204; initialize -> Mcp-Session-Id; notification -> 202
      const getRes = await rawRequest(port, {
        method: 'GET',
        path: '/muse/mcp',
        headers: { Authorization: `Bearer ${initialToken}` },
      });
      assert.equal(getRes.status, 405);
      assert.equal(getRes.headers.allow, 'POST, DELETE');
      assert.equal(getRes.headers['cache-control'], 'no-store');

      const initRes = await rawRequest(port, {
        method: 'POST',
        path: '/muse/mcp',
        headers: { Authorization: `Bearer ${initialToken}` },
        body: { jsonrpc: '2.0', id: 10, method: 'initialize', params: { protocolVersion: '2025-06-18' } },
      });
      assert.equal(initRes.status, 200);
      assert.equal(initRes.headers['cache-control'], 'no-store');
      assert.equal(initRes.json<{ result: { protocolVersion: string } }>().result.protocolVersion, '2025-06-18');
      const sessionId = String(initRes.headers['mcp-session-id'] ?? '');
      assert.ok(sessionId.length > 8, 'Expected Mcp-Session-Id header on initialize');

      const notifRes = await rawRequest(port, {
        method: 'POST',
        path: '/muse/mcp',
        headers: { Authorization: `Bearer ${initialToken}`, 'Mcp-Session-Id': sessionId },
        body: { jsonrpc: '2.0', method: 'notifications/initialized' },
      });
      assert.equal(notifRes.status, 202);
      assert.equal(notifRes.headers['cache-control'], 'no-store');

      const delRes = await rawRequest(port, {
        method: 'DELETE',
        path: '/muse/mcp',
        headers: { Authorization: `Bearer ${initialToken}`, 'Mcp-Session-Id': sessionId },
      });
      assert.equal(delRes.status, 204);
      assert.equal(delRes.headers['cache-control'], 'no-store');

      // 6. 3-tier permission gating: read_only (default) -> safe_control -> full
      const listReadOnly = await rawRequest(port, {
        method: 'POST',
        path: '/muse/mcp',
        headers: { Authorization: `Bearer ${initialToken}` },
        body: { jsonrpc: '2.0', id: 20, method: 'tools/list' },
      });
      assert.equal(listReadOnly.status, 200);
      const readOnlyNames = (listReadOnly.json<{ result: { tools: Array<{ name: string }> } }>().result.tools).map((t) => t.name);
      assert.ok(readOnlyNames.includes('tcapcut_list_projects'));
      assert.ok(readOnlyNames.includes('tcapcut_search_presets'), 'tcapcut_search_presets must NOT be misclassified as full due to "reset" substring');
      assert.ok(readOnlyNames.includes('tcapcut_get_job_status'));
      assert.equal(readOnlyNames.includes('tcapcut_analyze_media_ai'), false, 'mutating AI analysis tool must require safe_control');
      assert.equal(readOnlyNames.includes('tcapcut_create_project'), false);
      assert.equal(readOnlyNames.includes('tcapcut_delete_clip'), false);

      // Allowed read_only calls: list_projects + search_presets + get_job_status
      const callReadOk = await rawRequest(port, {
        method: 'POST',
        path: '/muse/mcp',
        headers: { Authorization: `Bearer ${initialToken}` },
        body: { jsonrpc: '2.0', id: 21, method: 'tools/call', params: { name: 'tcapcut_search_presets', arguments: { catalog: 'luts', limit: 5 } } },
      });
      assert.equal(callReadOk.status, 200);

      // Dual-mode mutating arguments must be blocked under read_only
      const callAuditMutateDenied = await rawRequest(port, {
        method: 'POST',
        path: '/muse/mcp',
        headers: { Authorization: `Bearer ${initialToken}` },
        body: { jsonrpc: '2.0', id: 211, method: 'tools/call', params: { name: 'tcapcut_audit_timeline', arguments: { projectId: 'proj_default', autoFix: true } } },
      });
      assert.equal(callAuditMutateDenied.status, 403);
      assert.equal(callAuditMutateDenied.json<{ error: { code: number } }>().error.code, -32003);

      const callSubDiskWriteDenied = await rawRequest(port, {
        method: 'POST',
        path: '/muse/mcp',
        headers: { Authorization: `Bearer ${initialToken}` },
        body: { jsonrpc: '2.0', id: 212, method: 'tools/call', params: { name: 'tcapcut_export_subtitles', arguments: { projectId: 'proj_default', outputPath: '/tmp/out.srt' } } },
      });
      assert.equal(callSubDiskWriteDenied.status, 403);
      assert.equal(callSubDiskWriteDenied.json<{ error: { code: number } }>().error.code, -32003);

      // Blocked safe_control call under read_only -> 403 -32003
      const callWriteDenied = await rawRequest(port, {
        method: 'POST',
        path: '/muse/mcp',
        headers: { Authorization: `Bearer ${initialToken}` },
        body: { jsonrpc: '2.0', id: 22, method: 'tools/call', params: { name: 'tcapcut_create_project', arguments: { name: 'Blocked' } } },
      });
      assert.equal(callWriteDenied.status, 403);
      assert.equal(callWriteDenied.json<{ error: { code: number } }>().error.code, -32003);

      // Upgrade to safe_control via loopback management endpoint
      const setSafe = await rawRequest(port, {
        method: 'POST',
        path: '/v1/muse-mcp/config',
        body: { permission: 'safe_control' },
      });
      assert.equal(setSafe.status, 200);
      assert.equal(setSafe.json<{ permission: string }>().permission, 'safe_control');
      assert.equal(fs.statSync(path.join(securityDir, MUSE_CONFIG_FILENAME)).mode & 0o777, 0o600);

      // Now safe_control tool works, destructive/full tool still blocked 403 -32003
      const callWriteOk = await rawRequest(port, {
        method: 'POST',
        path: '/muse/mcp',
        headers: { Authorization: `Bearer ${initialToken}` },
        body: { jsonrpc: '2.0', id: 23, method: 'tools/call', params: { name: 'tcapcut_create_project', arguments: { name: 'Allowed Safe' } } },
      });
      assert.equal(callWriteOk.status, 200);

      const callDestructiveDenied = await rawRequest(port, {
        method: 'POST',
        path: '/muse/mcp',
        headers: { Authorization: `Bearer ${initialToken}` },
        body: { jsonrpc: '2.0', id: 24, method: 'tools/call', params: { name: 'tcapcut_delete_clip', arguments: { projectId: 'proj_default', clipId: 'nonexistent' } } },
      });
      assert.equal(callDestructiveDenied.status, 403);
      assert.equal(callDestructiveDenied.json<{ error: { code: number } }>().error.code, -32003);

      // Upgrade to full
      const setFull = await rawRequest(port, {
        method: 'POST',
        path: '/v1/muse-mcp/config',
        body: { permission: 'full' },
      });
      assert.equal(setFull.status, 200);
      const listFull = await rawRequest(port, {
        method: 'POST',
        path: '/muse/mcp',
        headers: { Authorization: `Bearer ${initialToken}` },
        body: { jsonrpc: '2.0', id: 25, method: 'tools/list' },
      });
      const fullNames = (listFull.json<{ result: { tools: Array<{ name: string }> } }>().result.tools).map((t) => t.name);
      assert.ok(fullNames.includes('tcapcut_delete_clip'));

      const callDestructiveAllowed = await rawRequest(port, {
        method: 'POST',
        path: '/muse/mcp',
        headers: { Authorization: `Bearer ${initialToken}` },
        body: { jsonrpc: '2.0', id: 26, method: 'tools/call', params: { name: 'tcapcut_delete_clip', arguments: { projectId: 'proj_default', clipId: 'nonexistent' } } },
      });
      assert.equal(callDestructiveAllowed.status, 200);

      // 7. Live disable -> 403 JSON-RPC -32001
      const disableRes = await rawRequest(port, {
        method: 'POST',
        path: '/v1/muse-mcp/config',
        body: { enabled: false },
      });
      assert.equal(disableRes.status, 200);
      assert.equal(disableRes.json<{ remoteEnabled: boolean }>().remoteEnabled, false);

      const disabledCall = await rawRequest(port, {
        method: 'POST',
        path: '/muse/mcp',
        headers: { Authorization: `Bearer ${initialToken}` },
        body: { jsonrpc: '2.0', id: 27, method: 'ping' },
      });
      assert.equal(disabledCall.status, 403);
      assert.equal(disabledCall.json<{ error: { code: number } }>().error.code, -32001);

      // Pure loopback /mcp remains backward-compatible even while Muse Remote is disabled!
      const loopbackCompat = await rawRequest(port, {
        method: 'POST',
        path: '/mcp',
        body: { jsonrpc: '2.0', id: 28, method: 'tools/list' },
      });
      assert.equal(loopbackCompat.status, 200);
      assert.ok(loopbackCompat.json<{ result: { tools: unknown[] } }>().result.tools.length > 30);

      // Re-enable
      await rawRequest(port, { method: 'POST', path: '/v1/muse-mcp/config', body: { enabled: true } });

      // 8. Live token rotation
      const rotateRes = await rawRequest(port, { method: 'POST', path: '/v1/muse-mcp/rotate-token', body: {} });
      assert.equal(rotateRes.status, 200);
      const rotatedToken = rotateRes.json<{ token: string }>().token;
      assert.match(rotatedToken, /^[0-9a-f]{64}$/);
      assert.notEqual(rotatedToken, initialToken);

      const oldTokRes = await rawRequest(port, {
        method: 'POST',
        path: '/muse/mcp',
        headers: { Authorization: `Bearer ${initialToken}` },
        body: { jsonrpc: '2.0', id: 29, method: 'ping' },
      });
      assert.equal(oldTokRes.status, 401);

      const newTokRes = await rawRequest(port, {
        method: 'POST',
        path: '/muse/mcp',
        headers: { Authorization: `Bearer ${rotatedToken}` },
        body: { jsonrpc: '2.0', id: 30, method: 'ping' },
      });
      assert.equal(newTokRes.status, 200);

      // 9. Management endpoints block remote/Tailscale/proxied requests with 403
      for (const [method, endpoint] of [
        ['GET', '/v1/muse-mcp/status'],
        ['POST', '/v1/muse-mcp/config'],
        ['POST', '/v1/muse-mcp/rotate-token'],
      ] as const) {
        for (const badHdrs of [
          { Host: 'mac-mini.tail1234.ts.net' },
          { Host: '100.64.10.20:47890' },
          { Host: 'evil.example.com' },
          { 'X-Forwarded-For': '100.64.10.20' },
          { 'Tailscale-User-Login': 'tri@example.com' },
          { Origin: 'https://mac-mini.tail1234.ts.net' },
        ] as Array<Record<string, string>>) {
          const blocked = await rawRequest(port, {
            method,
            path: endpoint,
            headers: badHdrs,
            body: method === 'POST' ? { enabled: true } : undefined,
          });
          assert.equal(blocked.status, 403, `Expected 403 on ${method} ${endpoint} with ${JSON.stringify(badHdrs)}`);
        }
      }

      // Status endpoint masks token by default and reveals only with ?reveal=1
      const maskedStatus = await rawRequest(port, { method: 'GET', path: '/v1/muse-mcp/status' });
      assert.equal(maskedStatus.status, 200);
      assert.equal(maskedStatus.json<{ token?: string }>().token, undefined);
      assert.ok(maskedStatus.json<{ maskedToken: string }>().maskedToken.includes('••••'));

      const revealedStatus = await rawRequest(port, { method: 'GET', path: '/v1/muse-mcp/status?reveal=1' });
      assert.equal(revealedStatus.status, 200);
      assert.equal(revealedStatus.json<{ token: string }>().token, rotatedToken);
    } finally {
      await srv.stop();
      fs.rmSync(tmpRoot, { recursive: true, force: true });
    }
  });
});
