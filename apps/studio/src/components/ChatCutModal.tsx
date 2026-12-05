import React, { useState } from 'react';
import { Bot, Check, Settings2, Sparkles, X } from 'lucide-react';
import { useEditorStore } from '../store/useEditorStore';

const QUICK_PROMPTS = [
  'Tối ưu giữ chân, xóa khoảng trống, thêm hook 3 giây và tự động giảm nhạc nền',
  'Cắt hết khoảng lặng và thêm phụ đề karaoke màu vàng',
  'Chuyển khung hình 9:16 cho TikTok và áp dụng Brand Kit T-Studio',
  'Dựng Auto-Beat Montage phong cách hypercut khớp nhịp nhạc',
  'Khử ồn giọng nói Podcast Studio và đưa chữ ra sau chủ thể',
  'Kịch bản: 3 bí quyết quay vlog đẹp. Ánh sáng tự nhiên luôn thắng. Dùng LUT Kodak 2383 ngay hôm nay.',
];

export const ChatCutModal: React.FC = () => {
  const open = useEditorStore((s) => s.chatCutOpen);
  const pendingPlan = useEditorStore((s) => s.pendingPlan);
  const selectedClipId = useEditorStore((s) => s.selectedClipId);
  const llmConfig = useEditorStore((s) => s.llmConfig);

  const setChatCutOpen = useEditorStore((s) => s.setChatCutOpen);
  const requestChatCutPlan = useEditorStore((s) => s.requestChatCutPlan);
  const applyPendingPlan = useEditorStore((s) => s.applyPendingPlan);
  const discardPendingPlan = useEditorStore((s) => s.discardPendingPlan);
  const setLlmConfig = useEditorStore((s) => s.setLlmConfig);

  const [prompt, setPrompt] = useState('');
  const [showLlmSettings, setShowLlmSettings] = useState(false);
  const [skippedOps, setSkippedOps] = useState<number[]>([]);

  if (!open) return null;

  return (
    <div
      style={{
        position: 'fixed',
        inset: 0,
        zIndex: 50,
        background: 'rgba(4, 6, 12, 0.55)',
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'center',
        padding: 20,
      }}
      onClick={() => setChatCutOpen(false)}
    >
      <div
        className="liquid-glass-modal"
        style={{ width: 640, maxWidth: '100%', padding: 20, display: 'flex', flexDirection: 'column', gap: 14 }}
        onClick={(e) => e.stopPropagation()}
      >
        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: 8, fontSize: 15, fontWeight: 700 }}>
            <Bot size={18} style={{ color: 'var(--accent)' }} />
            <span>T-ChatCut v7 Agentic Director ({llmConfig ? llmConfig.provider.toUpperCase() : 'Offline Smart Planner'})</span>
          </div>
          <div style={{ display: 'flex', gap: 6 }}>
            <button
              className={`glass-btn ${showLlmSettings ? 'glass-btn-active' : ''}`}
              onClick={() => setShowLlmSettings(!showLlmSettings)}
              title="Cấu hình AI (Local Ollama / OpenAI / Gemini / Claude)"
            >
              <Settings2 size={14} /> AI Model
            </button>
            <button className="glass-btn" onClick={() => setChatCutOpen(false)}>
              <X size={14} />
            </button>
          </div>
        </div>

        <div style={{ fontSize: 11, color: 'var(--text-secondary)' }}>
          Phạm vi tác động: {selectedClipId ? 'Clip đang chọn trên Timeline' : 'Toàn bộ Main Track'}
        </div>

        {showLlmSettings && (
          <div style={{ padding: 10, borderRadius: 12, background: 'var(--raised)', border: '1px solid var(--line)', display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 8 }}>
            <div>
              <label style={{ fontSize: 10.5, color: 'var(--text-secondary)' }}>Provider</label>
              <select
                className="glass-select"
                value={llmConfig?.provider ?? 'offline'}
                onChange={(e) => {
                  const v = e.target.value;
                  if (v === 'offline') {
                    setLlmConfig(null);
                  } else {
                    const provider = v as 'ollama' | 'openai' | 'gemini' | 'claude';
                    const defaultModels: Record<'ollama' | 'openai' | 'gemini' | 'claude', string> = {
                      ollama: 'qwen2.5:7b',
                      openai: 'gpt-4o-mini',
                      gemini: 'gemini-2.5-flash',
                      claude: 'claude-3-5-sonnet-latest',
                    };
                    setLlmConfig({
                      provider,
                      model: defaultModels[provider],
                      apiKey: llmConfig?.provider === provider ? llmConfig.apiKey : '',
                      endpoint: llmConfig?.provider === provider ? llmConfig.endpoint : '',
                    });
                  }
                }}
              >
                <option value="offline">Offline Deterministic (Không cần API)</option>
                <option value="ollama">Local Ollama (127.0.0.1:11434)</option>
                <option value="openai">OpenAI Compatible</option>
                <option value="gemini">Google Gemini API</option>
                <option value="claude">Anthropic Claude API</option>
              </select>
            </div>
            {llmConfig && (
              <>
                <div>
                  <label style={{ fontSize: 10.5, color: 'var(--text-secondary)' }}>Model Name</label>
                  <input
                    className="glass-input"
                    value={llmConfig.model ?? ''}
                    placeholder={
                      llmConfig.provider === 'ollama'
                        ? 'qwen2.5:7b'
                        : llmConfig.provider === 'openai'
                          ? 'gpt-4o-mini'
                          : llmConfig.provider === 'claude'
                            ? 'claude-3-5-sonnet-latest'
                            : 'gemini-2.5-flash'
                    }
                    onChange={(e) => setLlmConfig({ ...llmConfig, model: e.target.value })}
                  />
                </div>
                {llmConfig.provider !== 'ollama' && (
                  <div style={{ gridColumn: '1 / -1' }}>
                    <label style={{ fontSize: 10.5, color: 'var(--text-secondary)' }}>
                      API Key ({llmConfig.provider === 'claude' ? 'Anthropic x-api-key' : llmConfig.provider.toUpperCase()} — lưu cục bộ trên trình duyệt)
                    </label>
                    <input
                      type="password"
                      className="glass-input"
                      placeholder={llmConfig.provider === 'claude' ? 'sk-ant-...' : llmConfig.provider === 'openai' ? 'sk-...' : 'AIza...'}
                      value={llmConfig.apiKey ?? ''}
                      onChange={(e) => setLlmConfig({ ...llmConfig, apiKey: e.target.value })}
                    />
                  </div>
                )}
                <div style={{ gridColumn: '1 / -1' }}>
                  <label style={{ fontSize: 10.5, color: 'var(--text-secondary)' }}>Custom Endpoint (tùy chọn — để trống dùng mặc định)</label>
                  <input
                    className="glass-input"
                    placeholder={
                      llmConfig.provider === 'ollama'
                        ? 'http://127.0.0.1:11434'
                        : llmConfig.provider === 'claude'
                          ? 'https://api.anthropic.com'
                          : llmConfig.provider === 'openai'
                            ? 'https://api.openai.com/v1'
                            : 'https://generativelanguage.googleapis.com/v1beta'
                    }
                    value={llmConfig.endpoint ?? ''}
                    onChange={(e) => setLlmConfig({ ...llmConfig, endpoint: e.target.value })}
                  />
                </div>
              </>
            )}
          </div>
        )}

        <div style={{ display: 'flex', gap: 8 }}>
          <input
            className="glass-input"
            placeholder="Nhập lệnh dựng phim bằng tiếng Việt hoặc English... (vd: cắt khoảng lặng, khử ồn podcast, glitch)"
            value={prompt}
            onChange={(e) => setPrompt(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter') void requestChatCutPlan(prompt);
            }}
          />
          <button className="glass-btn glass-btn-primary" onClick={() => void requestChatCutPlan(prompt)}>
            <Sparkles size={14} /> Lập Kế Hoạch
          </button>
        </div>

        <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6 }}>
          {QUICK_PROMPTS.map((qp) => (
            <button
              key={qp}
              className="glass-btn"
              style={{ fontSize: 11 }}
              onClick={() => {
                setPrompt(qp);
                void requestChatCutPlan(qp);
              }}
            >
              {qp}
            </button>
          ))}
        </div>

        {pendingPlan && (
          <div className="v7-card" style={{ padding: 12, borderColor: 'var(--accent)', display: 'flex', flexDirection: 'column', gap: 8 }}>
            <div style={{ fontSize: 12.5, fontWeight: 650, color: 'var(--accent)' }}>{pendingPlan.summary}</div>
            <div className="glass-scroll" style={{ maxHeight: 190, overflowY: 'auto', display: 'flex', flexDirection: 'column', gap: 5 }}>
              {pendingPlan.ops.map((op, i) => {
                const checked = !skippedOps.includes(i);
                return (
                  <label
                    key={i}
                    style={{
                      fontSize: 12,
                      padding: '6px 9px',
                      borderRadius: 8,
                      background: 'var(--raised)',
                      display: 'flex',
                      alignItems: 'center',
                      gap: 8,
                      cursor: 'pointer',
                      opacity: checked ? 1 : 0.45,
                    }}
                  >
                    <input
                      type="checkbox"
                      checked={checked}
                      onChange={() =>
                        setSkippedOps((prev) => (prev.includes(i) ? prev.filter((x) => x !== i) : [...prev, i]))
                      }
                    />
                    <span className="mono" style={{ color: 'var(--amber)', fontSize: 11 }}>[{op.op}]</span>
                    <span>{op.description}</span>
                  </label>
                );
              })}
            </div>
            <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 8, marginTop: 4 }}>
              <button
                className="glass-btn"
                onClick={() => {
                  setSkippedOps([]);
                  discardPendingPlan();
                }}
              >
                Hủy (Revert)
              </button>
              <button
                className="glass-btn glass-btn-primary"
                onClick={async () => {
                  const kept = pendingPlan.ops.map((_, idx) => idx).filter((idx) => !skippedOps.includes(idx));
                  await applyPendingPlan(kept);
                  setSkippedOps([]);
                  setChatCutOpen(false);
                }}
              >
                <Check size={14} /> Áp Dụng ({pendingPlan.ops.length - skippedOps.length}/{pendingPlan.ops.length})
              </button>
            </div>
          </div>
        )}
      </div>
    </div>
  );
};
