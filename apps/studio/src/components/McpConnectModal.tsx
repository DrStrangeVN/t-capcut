import React, { useEffect, useState } from 'react';
import { Check, Copy, Eye, EyeOff, Globe, Play, RefreshCw, Shield, Terminal, Wrench, X } from 'lucide-react';
import { engineApi } from '../engine/api';
import { useEditorStore } from '../store/useEditorStore';

type McpStatusData = Awaited<ReturnType<typeof engineApi.getMcpStatus>>;
type MuseMcpStatusData = Awaited<ReturnType<typeof engineApi.getMuseMcpStatus>>;
type MuseTier = 'read_only' | 'safe_control' | 'full';
type ClientTab = 'antigravity' | 'claudeDesktop' | 'cursorHttp' | 'codexToml' | 'claudeCodeCli';

export const McpConnectModal: React.FC = () => {
  const open = useEditorStore((s) => s.mcpModalOpen);
  const setOpen = useEditorStore((s) => s.setMcpModalOpen);
  const project = useEditorStore((s) => s.project);
  const setStatusMessage = useEditorStore((s) => s.setStatusMessage);

  const [data, setData] = useState<McpStatusData | null>(null);
  const [museData, setMuseData] = useState<MuseMcpStatusData | null>(null);
  const [museRevealedToken, setMuseRevealedToken] = useState<string | null>(null);
  const [museBusy, setMuseBusy] = useState(false);
  const [loading, setLoading] = useState(false);
  const [clientTab, setClientTab] = useState<ClientTab>('antigravity');
  const [copiedKey, setCopiedKey] = useState<string | null>(null);
  const [selectedTool, setSelectedTool] = useState<string>('tcapcut_list_projects');
  const [argsJson, setArgsJson] = useState<string>('{}');
  const [testOutput, setTestOutput] = useState<string>('');
  const [runningTest, setRunningTest] = useState(false);

  const refresh = async () => {
    setLoading(true);
    try {
      const [res, muse] = await Promise.all([
        engineApi.getMcpStatus(),
        engineApi.getMuseMcpStatus(false).catch(() => null),
      ]);
      setData(res);
      if (muse) setMuseData(muse);
    } catch {
      // non-fatal
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    if (open) void refresh();
  }, [open]);

  if (!open) return null;

  const copyText = async (key: string, text: string) => {
    let ok = false;
    try {
      await navigator.clipboard.writeText(text);
      ok = true;
    } catch {
      try {
        const ta = document.createElement('textarea');
        ta.value = text;
        ta.style.position = 'fixed';
        ta.style.opacity = '0';
        document.body.appendChild(ta);
        ta.select();
        ok = document.execCommand('copy');
        document.body.removeChild(ta);
      } catch {
        ok = false;
      }
    }
    if (ok) {
      setCopiedKey(key);
      setStatusMessage('Đã sao chép cấu hình MCP vào Clipboard!');
      setTimeout(() => setCopiedKey(null), 1800);
    }
  };

  const getConfigSnippet = (): string => {
    if (!data) return '';
    if (clientTab === 'claudeCodeCli') return data.configs.claudeCodeCli;
    if (clientTab === 'codexToml') return data.configs.codexToml ?? `[mcp_servers.tcapcut_studio]\nurl = "${data.mcpUrl}"`;
    return JSON.stringify(data.configs[clientTab], null, 2);
  };

  const handleToggleAuth = async () => {
    if (!data) return;
    try {
      await engineApi.updateMcpSettings({ requireAuth: !data.requireAuth });
      await refresh();
      setStatusMessage(!data.requireAuth ? 'Đã bật bảo vệ MCP Bearer Token.' : 'Đã tắt MCP Bearer Token (chế độ localhost mở).');
    } catch (err) {
      setStatusMessage(`Lỗi cập nhật MCP Auth: ${err instanceof Error ? err.message : String(err)}`);
    }
  };

  const handleRotateToken = async () => {
    try {
      await engineApi.updateMcpSettings({ rotateToken: true });
      await refresh();
      setStatusMessage('Đã tạo mới MCP Bearer Token!');
    } catch (err) {
      setStatusMessage(`Lỗi đổi Token: ${err instanceof Error ? err.message : String(err)}`);
    }
  };

  const handleMuseToggle = async () => {
    if (!museData || museBusy) return;
    setMuseBusy(true);
    try {
      const next = await engineApi.updateMuseMcpConfig({ enabled: !museData.remoteEnabled });
      setMuseData(next);
      setStatusMessage(next.remoteEnabled ? 'Đã bật Muse Remote MCP.' : 'Đã tạm dừng Muse Remote MCP.');
    } catch (err) {
      setStatusMessage(`Lỗi cập nhật Muse Remote MCP: ${err instanceof Error ? err.message : String(err)}`);
    } finally {
      setMuseBusy(false);
    }
  };

  const handleMusePermission = async (tier: MuseTier) => {
    if (!museData || museBusy || museData.permission === tier) return;
    setMuseBusy(true);
    try {
      const next = await engineApi.updateMuseMcpConfig({ permission: tier });
      setMuseData(next);
      setStatusMessage(`Đã chuyển quyền Muse Remote MCP sang ${tier} (${next.allowedToolCount}/${next.totalToolCount} công cụ).`);
    } catch (err) {
      setStatusMessage(`Lỗi đổi quyền Muse Remote MCP: ${err instanceof Error ? err.message : String(err)}`);
    } finally {
      setMuseBusy(false);
    }
  };

  const handleMuseRevealToggle = async () => {
    if (museRevealedToken) {
      setMuseRevealedToken(null);
      return;
    }
    setMuseBusy(true);
    try {
      const revealed = await engineApi.getMuseMcpStatus(true);
      setMuseData(revealed);
      setMuseRevealedToken(revealed.token ?? null);
    } catch (err) {
      setStatusMessage(`Lỗi tải Muse Bearer Token: ${err instanceof Error ? err.message : String(err)}`);
    } finally {
      setMuseBusy(false);
    }
  };

  const handleMuseCopyToken = async () => {
    try {
      let tok = museRevealedToken;
      if (!tok) {
        const revealed = await engineApi.getMuseMcpStatus(true);
        setMuseData(revealed);
        tok = revealed.token ?? null;
      }
      if (tok) await copyText('muse-tok', tok);
    } catch (err) {
      setStatusMessage(`Lỗi sao chép Muse Bearer Token: ${err instanceof Error ? err.message : String(err)}`);
    }
  };

  const handleMuseRotateToken = async () => {
    if (museBusy) return;
    setMuseBusy(true);
    try {
      const rotated = await engineApi.rotateMuseMcpToken();
      setMuseData(rotated);
      setMuseRevealedToken(rotated.token ?? null);
      setStatusMessage('Đã xoay mới Muse Remote Bearer Token (0600).');
    } catch (err) {
      setStatusMessage(`Lỗi xoay Muse Token: ${err instanceof Error ? err.message : String(err)}`);
    } finally {
      setMuseBusy(false);
    }
  };

  const handleToolSelect = (name: string) => {
    setSelectedTool(name);
    if (name === 'tcapcut_audit_timeline' || name === 'tcapcut_get_project_summary' || name === 'tcapcut_export_subtitles') {
      setArgsJson(JSON.stringify({ projectId: project?.id ?? '' }, null, 2));
    } else if (name === 'tcapcut_search_presets') {
      setArgsJson(JSON.stringify({ catalog: 'templates', query: 'tiktok', limit: 10 }, null, 2));
    } else if (name === 'tcapcut_manage_brand_kit') {
      setArgsJson(JSON.stringify({ action: 'list' }, null, 2));
    } else {
      setArgsJson('{}');
    }
  };

  const handleRunTest = async () => {
    setRunningTest(true);
    setTestOutput('');
    try {
      const parsed = argsJson.trim() ? JSON.parse(argsJson) : {};
      const res = await engineApi.testMcpCall(selectedTool, parsed);
      setTestOutput(JSON.stringify(res.result, null, 2));
      setData((prev) => (prev ? { ...prev, logs: res.logs } : prev));
    } catch (err) {
      setTestOutput(`Lỗi: ${err instanceof Error ? err.message : String(err)}`);
    } finally {
      setRunningTest(false);
    }
  };

  return (
    <div className="v7-modal-backdrop" onClick={() => setOpen(false)}>
      <div
        className="liquid-glass-modal"
        onClick={(e) => e.stopPropagation()}
        style={{
          width: 'min(1040px, 94vw)',
          height: 'min(760px, 90vh)',
          display: 'flex',
          flexDirection: 'column',
          overflow: 'hidden',
        }}
      >
        {/* Header */}
        <div style={{ padding: '14px 18px', borderBottom: '1px solid var(--line)', display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 12 }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
            <span
              style={{
                width: 9,
                height: 9,
                borderRadius: '50%',
                backgroundColor: data?.online ? 'var(--green)' : 'var(--amber)',
              }}
            />
            <div>
              <div style={{ fontSize: 15, fontWeight: 700 }}>
                MCP AI Bridge v12.1 — Footage · Voice Clone · 7-Act Recap · Visual QA · Muse Remote
              </div>
              <div style={{ fontSize: 11.5, color: 'var(--muted)' }}>
                Streamable HTTP (<span className="mono">{data?.mcpUrl ?? 'http://127.0.0.1:47890/mcp'}</span>) + Stdio Bridge ·{' '}
                <strong>{data?.toolCount ?? 93} công cụ MCP</strong> · Native PNG Visual QA · Đồng bộ GUI qua SSE
              </div>
            </div>
          </div>

          <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
            <button className="glass-btn" onClick={() => void refresh()} disabled={loading}>
              <RefreshCw size={13} /> Làm mới
            </button>
            <button className="glass-btn" onClick={() => setOpen(false)}>
              <X size={14} />
            </button>
          </div>
        </div>

        {/* Body */}
        <div style={{ flex: 1, display: 'grid', gridTemplateColumns: '1fr 1fr', minHeight: 0 }}>
          {/* Left: Connection Configs + Security */}
          <div className="glass-scroll" style={{ padding: 16, overflowY: 'auto', borderRight: '1px solid var(--line)', display: 'flex', flexDirection: 'column', gap: 12 }}>
            <div className="v7-card" style={{ padding: 12, display: 'flex', flexDirection: 'column', gap: 8 }}>
              <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
                <span style={{ fontSize: 12, fontWeight: 650, display: 'flex', alignItems: 'center', gap: 6 }}>
                  <Shield size={13} style={{ color: 'var(--accent)' }} /> Bảo Mật & Endpoint Cục Bộ
                </span>
                <button
                  className={`glass-btn ${data?.requireAuth ? 'glass-btn-active' : ''}`}
                  style={{ fontSize: 11, padding: '3px 9px' }}
                  onClick={() => void handleToggleAuth()}
                >
                  Bearer Auth: {data?.requireAuth ? 'BẬT' : 'TẮT'}
                </button>
              </div>
              <div style={{ display: 'flex', gap: 6, alignItems: 'center' }}>
                <input className="glass-input mono" readOnly value={data?.mcpUrl ?? 'http://127.0.0.1:47890/mcp'} />
                <button className="glass-btn" onClick={() => void copyText('url', data?.mcpUrl ?? 'http://127.0.0.1:47890/mcp')}>
                  {copiedKey === 'url' ? <Check size={13} /> : <Copy size={13} />}
                </button>
              </div>
              {data?.requireAuth && (
                <div style={{ display: 'flex', gap: 6, alignItems: 'center' }}>
                  <input className="glass-input mono" readOnly value={data.mcpToken} />
                  <button className="glass-btn" onClick={() => void copyText('tok', data.mcpToken)}>
                    {copiedKey === 'tok' ? <Check size={13} /> : <Copy size={13} />}
                  </button>
                  <button className="glass-btn" onClick={() => void handleRotateToken()}>Đổi Token</button>
                </div>
              )}
            </div>

            {/* Muse Remote MCP Control Card */}
            <div className="v7-card" style={{ padding: 12, display: 'flex', flexDirection: 'column', gap: 8 }}>
              <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 8 }}>
                <span style={{ fontSize: 12, fontWeight: 650, display: 'flex', alignItems: 'center', gap: 6 }}>
                  <Globe size={13} style={{ color: 'var(--accent)' }} /> Muse Remote MCP (Tailscale)
                </span>
                <button
                  className={`glass-btn ${museData?.remoteEnabled ? 'glass-btn-active' : ''}`}
                  style={{ fontSize: 11, padding: '3px 9px' }}
                  disabled={museBusy || !museData}
                  onClick={() => void handleMuseToggle()}
                >
                  {museData?.remoteEnabled ? 'BẬT' : 'TẮT'}
                </button>
              </div>

              <div style={{ display: 'flex', gap: 5, flexWrap: 'wrap', alignItems: 'center' }}>
                {(
                  [
                    ['read_only', 'Read Only'],
                    ['safe_control', 'Safe Control'],
                    ['full', 'Full Access'],
                  ] as Array<[MuseTier, string]>
                ).map(([tier, label]) => (
                  <button
                    key={tier}
                    className={`glass-btn ${museData?.permission === tier ? 'glass-btn-active' : ''}`}
                    style={{ fontSize: 11, padding: '3px 9px', borderRadius: 99 }}
                    disabled={museBusy || !museData}
                    onClick={() => void handleMusePermission(tier)}
                  >
                    {label}
                  </button>
                ))}
                {museData && (
                  <span className="mono" style={{ fontSize: 10.5, color: 'var(--muted)', marginLeft: 'auto' }}>
                    {museData.allowedToolCount}/{museData.totalToolCount} tools
                  </span>
                )}
              </div>

              <div style={{ display: 'flex', gap: 6, alignItems: 'center' }}>
                <input
                  className="glass-input mono"
                  readOnly
                  value={museData?.localMuseEndpoint ?? `http://127.0.0.1:${data?.port ?? 47890}/muse/mcp`}
                />
                <button
                  className="glass-btn"
                  title="Copy Muse Endpoint"
                  onClick={() => void copyText('muse-url', museData?.localMuseEndpoint ?? `http://127.0.0.1:${data?.port ?? 47890}/muse/mcp`)}
                >
                  {copiedKey === 'muse-url' ? <Check size={13} /> : <Copy size={13} />}
                </button>
              </div>

              <div style={{ display: 'flex', gap: 6, alignItems: 'center' }}>
                <input
                  className="glass-input mono"
                  readOnly
                  value={museRevealedToken ?? museData?.maskedToken ?? '••••••••'}
                />
                <button
                  className="glass-btn"
                  title={museRevealedToken ? 'Hide Token' : 'Reveal Token'}
                  disabled={museBusy || !museData}
                  onClick={() => void handleMuseRevealToggle()}
                >
                  {museRevealedToken ? <EyeOff size={13} /> : <Eye size={13} />}
                </button>
                <button
                  className="glass-btn"
                  title="Copy Bearer Token"
                  disabled={museBusy || !museData}
                  onClick={() => void handleMuseCopyToken()}
                >
                  {copiedKey === 'muse-tok' ? <Check size={13} /> : <Copy size={13} />}
                </button>
                <button
                  className="glass-btn"
                  disabled={museBusy || !museData}
                  onClick={() => void handleMuseRotateToken()}
                >
                  Xoay Token
                </button>
              </div>

              {museData && (
                <div style={{ display: 'flex', gap: 6, alignItems: 'center' }}>
                  <input className="glass-input mono" style={{ fontSize: 10.5 }} readOnly value={museData.tailscaleServeCommand} />
                  <button
                    className="glass-btn"
                    title="Copy tailscale serve command"
                    onClick={() => void copyText('muse-ts', museData.tailscaleServeCommand)}
                  >
                    {copiedKey === 'muse-ts' ? <Check size={13} /> : <Copy size={13} />}
                  </button>
                </div>
              )}
            </div>

            <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
              <div style={{ fontSize: 12.5, fontWeight: 650 }}>Cấu Hình Kết Nối 1-Click</div>
              <div style={{ display: 'flex', gap: 5, flexWrap: 'wrap' }}>
                {(
                  [
                    ['antigravity', 'Antigravity'],
                    ['claudeDesktop', 'Claude Desktop'],
                    ['cursorHttp', 'Cursor'],
                    ['codexToml', 'Codex TOML'],
                    ['claudeCodeCli', 'Claude CLI'],
                  ] as Array<[ClientTab, string]>
                ).map(([id, label]) => (
                  <button
                    key={id}
                    className={`glass-btn ${clientTab === id ? 'glass-btn-active' : ''}`}
                    style={{ fontSize: 11.5, padding: '4px 9px', borderRadius: 99 }}
                    onClick={() => setClientTab(id)}
                  >
                    {label}
                  </button>
                ))}
              </div>
              <div style={{ position: 'relative' }}>
                <pre
                  className="glass-scroll mono"
                  style={{
                    margin: 0,
                    padding: 12,
                    borderRadius: 10,
                    background: 'var(--input-bg)',
                    border: '1px solid var(--line)',
                    fontSize: 11.5,
                    maxHeight: 195,
                    overflow: 'auto',
                    userSelect: 'text',
                    WebkitUserSelect: 'text',
                  }}
                >
                  {getConfigSnippet()}
                </pre>
                <button
                  className="glass-btn"
                  style={{ position: 'absolute', top: 8, right: 8, padding: '4px 8px', fontSize: 11 }}
                  onClick={() => void copyText('cfg', getConfigSnippet())}
                >
                  {copiedKey === 'cfg' ? <Check size={12} /> : <Copy size={12} />} Copy
                </button>
              </div>
            </div>

            {/* Live Audit Log */}
            <div style={{ display: 'flex', flexDirection: 'column', gap: 6, flex: 1, minHeight: 140 }}>
              <div style={{ fontSize: 12.5, fontWeight: 650, display: 'flex', alignItems: 'center', gap: 6 }}>
                <Terminal size={13} style={{ color: 'var(--accent)' }} /> Nhật Ký Lệnh MCP Trực Tiếp ({data?.logs.length ?? 0})
              </div>
              <div className="v7-card glass-scroll" style={{ padding: 10, flex: 1, overflowY: 'auto', display: 'flex', flexDirection: 'column', gap: 6 }}>
                {(data?.logs ?? []).length === 0 ? (
                  <div style={{ fontSize: 11.5, color: 'var(--dim)' }}>Chưa có lệnh MCP nào được gọi trong phiên này.</div>
                ) : (
                  data!.logs.slice(0, 20).map((lg) => (
                    <div key={lg.id} style={{ fontSize: 11.5, borderBottom: '1px solid var(--line)', paddingBottom: 5 }}>
                      <div style={{ display: 'flex', justifyContent: 'space-between', gap: 8 }}>
                        <span className="mono" style={{ color: lg.ok ? 'var(--green)' : 'var(--rose)', fontWeight: 600 }}>
                          {lg.toolName || lg.method}
                        </span>
                        <span className="mono" style={{ color: 'var(--dim)', fontSize: 10.5 }}>
                          {lg.client} · {lg.durationMs}ms
                        </span>
                      </div>
                      <div style={{ color: 'var(--muted)', marginTop: 2 }}>{lg.summary}</div>
                    </div>
                  ))
                )}
              </div>
            </div>
          </div>

          {/* Right: Interactive Playground for all 36 MCP Tools */}
          <div className="glass-scroll" style={{ padding: 16, overflowY: 'auto', display: 'flex', flexDirection: 'column', gap: 10 }}>
            <div style={{ fontSize: 13, fontWeight: 700, display: 'flex', alignItems: 'center', gap: 6 }}>
              <Wrench size={14} style={{ color: 'var(--accent)' }} /> Thử Nghiệm Trực Tiếp {data?.toolCount ?? 44} Công Cụ MCP
            </div>

            <select
              className="glass-select mono"
              value={selectedTool}
              onChange={(e) => handleToolSelect(e.target.value)}
            >
              {(data?.tools ?? []).map((t) => (
                <option key={t.name} value={t.name}>
                  {t.name} — {t.title}
                </option>
              ))}
            </select>

            <div style={{ fontSize: 12, color: 'var(--muted)' }}>
              {data?.tools.find((t) => t.name === selectedTool)?.description}
            </div>

            <div>
              <label style={{ fontSize: 11.5, fontWeight: 600, color: 'var(--muted)', display: 'block', marginBottom: 4 }}>
                Tham số JSON (arguments)
              </label>
              <textarea
                className="glass-textarea mono"
                rows={5}
                value={argsJson}
                onChange={(e) => setArgsJson(e.target.value)}
              />
            </div>

            <button
              className="glass-btn glass-btn-primary"
              style={{ alignSelf: 'flex-start', padding: '7px 14px' }}
              disabled={runningTest}
              onClick={() => void handleRunTest()}
            >
              <Play size={13} /> {runningTest ? 'Đang chạy...' : 'Chạy Thử Tool'}
            </button>

            <pre
              className="glass-scroll mono"
              style={{
                flex: 1,
                margin: 0,
                padding: 12,
                borderRadius: 10,
                background: 'var(--input-bg)',
                border: '1px solid var(--line)',
                fontSize: 11.5,
                overflow: 'auto',
                minHeight: 180,
                userSelect: 'text',
                WebkitUserSelect: 'text',
              }}
            >
              {testOutput || '// Kết quả JSON từ MCP Server sẽ hiển thị tại đây...'}
            </pre>
          </div>
        </div>
      </div>
    </div>
  );
};
