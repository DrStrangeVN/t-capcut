// language: TypeScript, file: apps/studio/src/components/HookWatchModal.tsx, runtime: React 19, target: T-CapCut Studio
import React, { useEffect, useState } from 'react';
import { FolderSearch, Play, Plus, Rocket, Sparkles, Trash2, Trophy, Wand2, X } from 'lucide-react';
import { engineApi } from '../engine/api';
import { useEditorStore } from '../store/useEditorStore';

type AbResult = Awaited<ReturnType<typeof engineApi.generateAbHooks>>;
type WatchStatus = Awaited<ReturnType<typeof engineApi.getWatchFolderStatus>>;
type SmartRecipe = 'tiktok-viral' | 'cinematic-vlog' | 'product-showcase' | 'podcast-clip' | 'fast-montage';

export const HookWatchModal: React.FC<{ open: boolean; onClose: () => void }> = ({ open, onClose }) => {
  const project = useEditorStore((s) => s.project);
  const selectProject = useEditorStore((s) => s.selectProject);
  const setStatusMessage = useEditorStore((s) => s.setStatusMessage);

  const [tab, setTab] = useState<'hooks' | 'smart' | 'watch'>('hooks');
  const [busy, setBusy] = useState(false);
  const [errMsg, setErrMsg] = useState<string | null>(null);

  // Tab 1: A/B/C Hooks
  const [topic, setTopic] = useState('');
  const [hookA, setHookA] = useState('');
  const [hookB, setHookB] = useState('');
  const [hookC, setHookC] = useState('');
  const [renderVariants, setRenderVariants] = useState(false);
  const [abResult, setAbResult] = useState<AbResult | null>(null);

  // Tab 2: Parametric Smart Template
  const [smartRecipe, setSmartRecipe] = useState<SmartRecipe>('tiktok-viral');
  const [smartHook, setSmartHook] = useState('');
  const [smartRatio, setSmartRatio] = useState('9:16');
  const [smartVoiceIso, setSmartVoiceIso] = useState(true);
  const [smartSummary, setSmartSummary] = useState<string | null>(null);

  // Tab 3: Watch-Folder
  const [wfStatus, setWfStatus] = useState<WatchStatus | null>(null);
  const [wfFolder, setWfFolder] = useState('/Users/steven/Movies/T-CapCut-Inbox');
  const [wfName, setWfName] = useState('Muse Inbox 9:16');
  const [wfRecipe, setWfRecipe] = useState<SmartRecipe>('tiktok-viral');
  const [wfAbHooks, setWfAbHooks] = useState(true);
  const [wfAutoRender, setWfAutoRender] = useState(false);

  const loadWatchStatus = async () => {
    try {
      setWfStatus(await engineApi.getWatchFolderStatus());
    } catch {
      // non-fatal
    }
  };

  useEffect(() => {
    if (open) {
      setErrMsg(null);
      if (project && !topic) setTopic(project.name);
      void loadWatchStatus();
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open]);

  if (!open || !project) return null;

  const handleGenerateHooks = async () => {
    setBusy(true);
    setErrMsg(null);
    try {
      const res = await engineApi.generateAbHooks({
        projectId: project.id,
        topic: topic.trim() || project.name,
        hookA: hookA.trim() || undefined,
        hookB: hookB.trim() || undefined,
        hookC: hookC.trim() || undefined,
        renderVariants,
      });
      setAbResult(res);
      setStatusMessage(`Đã tạo 3 biến thể Hook A/B/C · Thắng: Hook ${res.winner.variantKey} (${res.winner.retentionScore}/100)`);
    } catch (err) {
      setErrMsg(err instanceof Error ? err.message : String(err));
    } finally {
      setBusy(false);
    }
  };

  const handleApplySmartTemplate = async () => {
    setBusy(true);
    setErrMsg(null);
    try {
      const res = await engineApi.applySmartTemplate({
        projectId: project.id,
        recipe: smartRecipe,
        hookText: smartHook.trim() || undefined,
        aspectRatio: smartRatio,
        enableVoiceIsolation: smartVoiceIso,
      });
      useEditorStore.setState({ project: res.project, history: res.history });
      setSmartSummary(
        `Áp dụng ${res.recipe}: ${res.clipsCreated} clip khớp ${res.bpmUsed} BPM · Vùng chữ né mặt Y=${res.faceSafeCaptionY} (Vision: ${res.faceDetectionsUsed} clip) · LUT: ${res.lutApplied ?? 'none'}`
      );
      setStatusMessage('Đã dựng xong Parametric Smart Template (né mặt + khớp beat)!');
    } catch (err) {
      setErrMsg(err instanceof Error ? err.message : String(err));
    } finally {
      setBusy(false);
    }
  };

  const handleAddWatchRule = async () => {
    if (!wfFolder.trim()) return;
    setBusy(true);
    setErrMsg(null);
    try {
      const res = await engineApi.updateWatchFolder({
        action: 'add',
        name: wfName.trim() || 'Inbox',
        folderPath: wfFolder.trim(),
        recipe: wfRecipe,
        aspectRatio: '9:16',
        enableVoiceIsolation: true,
        generateAbHooks: wfAbHooks,
        autoRender: wfAutoRender,
      });
      setWfStatus(res);
      setStatusMessage('Đã bật Watch-Folder tự động cho Muse AI!');
    } catch (err) {
      setErrMsg(err instanceof Error ? err.message : String(err));
    } finally {
      setBusy(false);
    }
  };

  const handleWatchAction = async (action: 'start' | 'stop' | 'remove' | 'process_now', ruleId?: string) => {
    setBusy(true);
    try {
      const res = await engineApi.updateWatchFolder({ action, ruleId });
      setWfStatus(res);
      if (action === 'process_now') {
        setStatusMessage(`Đã xử lý ${res.processedCount ?? 0} video mới từ Watch-Folder.`);
      }
    } catch (err) {
      setErrMsg(err instanceof Error ? err.message : String(err));
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="v7-modal-backdrop" onClick={onClose}>
      <div
        className="liquid-glass-modal"
        onClick={(e) => e.stopPropagation()}
        style={{ width: 'min(880px, 94vw)', maxHeight: '88vh', display: 'flex', flexDirection: 'column', padding: 20, gap: 14, overflow: 'hidden' }}
      >
        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
            <Rocket size={18} style={{ color: 'var(--cyan)' }} />
            <div>
              <div style={{ fontSize: 15, fontWeight: 700 }}>AI Agent Growth Suite (A/B/C Hooks · Smart Templates · Watch-Folder)</div>
              <div style={{ fontSize: 11, color: 'var(--text-secondary)' }}>
                Tự động tạo biến thể hook 3s, dựng mẫu né khuôn mặt khớp beat BPM và giám sát thư mục 24/7 cho Muse AI
              </div>
            </div>
          </div>
          <button className="glass-btn" onClick={onClose}>
            <X size={14} />
          </button>
        </div>

        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(3, 1fr)', gap: 6 }}>
          <button className={`glass-btn ${tab === 'hooks' ? 'glass-btn-active' : ''}`} onClick={() => setTab('hooks')}>
            <Trophy size={13} /> A/B/C Viral Hooks
          </button>
          <button className={`glass-btn ${tab === 'smart' ? 'glass-btn-active' : ''}`} onClick={() => setTab('smart')}>
            <Wand2 size={13} /> Parametric Smart Template
          </button>
          <button className={`glass-btn ${tab === 'watch' ? 'glass-btn-active' : ''}`} onClick={() => setTab('watch')}>
            <FolderSearch size={13} /> Watch-Folder 24/7 ({wfStatus?.activeWatchers ?? 0})
          </button>
        </div>

        <div style={{ flex: 1, overflowY: 'auto', display: 'flex', flexDirection: 'column', gap: 12 }}>
          {tab === 'hooks' && (
            <>
              <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 8 }}>
                <div style={{ gridColumn: '1 / -1' }}>
                  <label style={{ fontSize: 11, color: 'var(--text-secondary)' }}>Chủ đề video</label>
                  <input className="glass-input" value={topic} onChange={(e) => setTopic(e.target.value)} placeholder="VD: Dựng video tự động bằng AI" />
                </div>
                <input className="glass-input" value={hookA} onChange={(e) => setHookA(e.target.value)} placeholder="Hook A (để trống = AI tự viết Pattern Interrupt)" />
                <input className="glass-input" value={hookB} onChange={(e) => setHookB(e.target.value)} placeholder="Hook B (để trống = AI tự viết Visual Proof)" />
                <input className="glass-input" style={{ gridColumn: '1 / -1' }} value={hookC} onChange={(e) => setHookC(e.target.value)} placeholder="Hook C (để trống = AI tự viết Contrarian / Stat)" />
              </div>
              <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
                <label style={{ display: 'flex', alignItems: 'center', gap: 6, fontSize: 12 }}>
                  <input type="checkbox" checked={renderVariants} onChange={(e) => setRenderVariants(e.target.checked)} />
                  Xuất luôn 3 file MP4 bằng Native Metal GPU
                </label>
                <button className="glass-btn glass-btn-primary" disabled={busy} onClick={() => void handleGenerateHooks()}>
                  <Sparkles size={13} /> {busy ? 'Đang tạo 3 biến thể...' : 'Tạo & Chấm điểm A/B/C Hooks'}
                </button>
              </div>
              {abResult && (
                <div style={{ display: 'grid', gridTemplateColumns: 'repeat(3, 1fr)', gap: 10 }}>
                  {abResult.variants.map((v) => {
                    const isWinner = v.projectId === abResult.winner.projectId;
                    return (
                      <div
                        key={v.projectId}
                        className="v7-card"
                        style={{
                          padding: 12,
                          display: 'flex',
                          flexDirection: 'column',
                          gap: 6,
                          borderColor: isWinner ? 'var(--cyan)' : undefined,
                        }}
                      >
                        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                          <span style={{ fontWeight: 700, fontSize: 12.5 }}>
                            Hook {v.variantKey} {isWinner ? '★ Winner' : ''}
                          </span>
                          <span className="mono" style={{ fontSize: 12, fontWeight: 700, color: 'var(--cyan)' }}>
                            {v.retentionScore}/100 ({v.grade})
                          </span>
                        </div>
                        <div style={{ fontSize: 11, color: 'var(--text-secondary)' }}>{v.hookStyle}</div>
                        <div style={{ fontSize: 12, fontWeight: 600 }}>“{v.headline}”</div>
                        {v.outputPath && (
                          <div className="mono" style={{ fontSize: 10, color: 'var(--green)', wordBreak: 'break-all' }}>
                            MP4: {v.outputPath}
                          </div>
                        )}
                        <button
                          className="glass-btn"
                          style={{ marginTop: 'auto', fontSize: 11 }}
                          onClick={() => {
                            void selectProject(v.projectId);
                            onClose();
                          }}
                        >
                          Mở biến thể này
                        </button>
                      </div>
                    );
                  })}
                </div>
              )}
            </>
          )}

          {tab === 'smart' && (
            <>
              <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 10 }}>
                <div>
                  <label style={{ fontSize: 11, color: 'var(--text-secondary)' }}>Công thức Parametric Recipe</label>
                  <select className="glass-select" value={smartRecipe} onChange={(e) => setSmartRecipe(e.target.value as SmartRecipe)}>
                    <option value="tiktok-viral">TikTok Viral (124 BPM · Whip · Hormozi Pop)</option>
                    <option value="cinematic-vlog">Cinematic Vlog (92 BPM · Fuji LUT · Liquid Glass)</option>
                    <option value="product-showcase">Product Showcase (118 BPM · Zoom · CapCut Yellow)</option>
                    <option value="podcast-clip">Podcast Clip (96 BPM · Clean · Minimal)</option>
                    <option value="fast-montage">Fast Montage (132 BPM · 2-Beat Glitch · Neon)</option>
                  </select>
                </div>
                <div>
                  <label style={{ fontSize: 11, color: 'var(--text-secondary)' }}>Tỷ lệ khung hình</label>
                  <select className="glass-select" value={smartRatio} onChange={(e) => setSmartRatio(e.target.value)}>
                    <option value="9:16">9:16 (TikTok / Reels / Shorts)</option>
                    <option value="16:9">16:9 (YouTube)</option>
                    <option value="1:1">1:1 (Square)</option>
                  </select>
                </div>
                <div style={{ gridColumn: '1 / -1' }}>
                  <label style={{ fontSize: 11, color: 'var(--text-secondary)' }}>Tiêu đề Hook 3 giây đầu (tự né vùng khuôn mặt bằng Apple Vision)</label>
                  <input className="glass-input" value={smartHook} onChange={(e) => setSmartHook(e.target.value)} placeholder="Nhập tiêu đề mở đầu..." />
                </div>
              </div>
              <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
                <label style={{ display: 'flex', alignItems: 'center', gap: 6, fontSize: 12 }}>
                  <input type="checkbox" checked={smartVoiceIso} onChange={(e) => setSmartVoiceIso(e.target.checked)} />
                  Tự bật Studio Voice Isolation + Auto-Ducking (-12 dB)
                </label>
                <button className="glass-btn glass-btn-primary" disabled={busy} onClick={() => void handleApplySmartTemplate()}>
                  <Wand2 size={13} /> {busy ? 'Đang phân tích Vision & dựng...' : 'Áp dụng Smart Template'}
                </button>
              </div>
              {smartSummary && (
                <div style={{ padding: 10, borderRadius: 10, background: 'var(--cyan-s)', border: '1px solid var(--cyan)', fontSize: 12 }}>
                  {smartSummary}
                </div>
              )}
            </>
          )}

          {tab === 'watch' && (
            <>
              <div className="v7-card" style={{ padding: 12, display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 8 }}>
                <input className="glass-input" value={wfName} onChange={(e) => setWfName(e.target.value)} placeholder="Tên luồng tự động" />
                <select className="glass-select" value={wfRecipe} onChange={(e) => setWfRecipe(e.target.value as SmartRecipe)}>
                  <option value="tiktok-viral">TikTok Viral</option>
                  <option value="cinematic-vlog">Cinematic Vlog</option>
                  <option value="product-showcase">Product Showcase</option>
                  <option value="podcast-clip">Podcast Clip</option>
                  <option value="fast-montage">Fast Montage</option>
                </select>
                <input
                  className="glass-input"
                  style={{ gridColumn: '1 / -1' }}
                  value={wfFolder}
                  onChange={(e) => setWfFolder(e.target.value)}
                  placeholder="/Users/steven/Movies/T-CapCut-Inbox"
                />
                <label style={{ display: 'flex', alignItems: 'center', gap: 6, fontSize: 11.5 }}>
                  <input type="checkbox" checked={wfAbHooks} onChange={(e) => setWfAbHooks(e.target.checked)} />
                  Tự tạo 3 biến thể A/B/C Hooks
                </label>
                <label style={{ display: 'flex', alignItems: 'center', gap: 6, fontSize: 11.5 }}>
                  <input type="checkbox" checked={wfAutoRender} onChange={(e) => setWfAutoRender(e.target.checked)} />
                  Tự xuất MP4 bằng Metal GPU
                </label>
                <div style={{ gridColumn: '1 / -1', display: 'flex', gap: 8, justifyContent: 'flex-end' }}>
                  <button className="glass-btn" disabled={busy} onClick={() => void handleWatchAction('process_now')}>
                    <Play size={12} /> Quét ngay bây giờ
                  </button>
                  <button className="glass-btn glass-btn-primary" disabled={busy} onClick={() => void handleAddWatchRule()}>
                    <Plus size={12} /> Thêm Watch-Folder
                  </button>
                </div>
              </div>

              {(wfStatus?.rules ?? []).map((r) => (
                <div key={r.id} className="v7-card" style={{ padding: 10, display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 8 }}>
                  <div style={{ minWidth: 0 }}>
                    <div style={{ fontSize: 12.5, fontWeight: 700 }}>
                      {r.name} · <span style={{ color: r.enabled ? 'var(--green)' : 'var(--text-secondary)' }}>{r.enabled ? 'Đang canh' : 'Tạm dừng'}</span>
                    </div>
                    <div className="mono" style={{ fontSize: 10.5, color: 'var(--text-secondary)', wordBreak: 'break-all' }}>
                      {r.folderPath} · {r.recipe} · Đã xử lý {r.processedFiles.length} file
                    </div>
                  </div>
                  <div style={{ display: 'flex', gap: 6, flexShrink: 0 }}>
                    <button className="glass-btn" style={{ fontSize: 11 }} onClick={() => void handleWatchAction(r.enabled ? 'stop' : 'start', r.id)}>
                      {r.enabled ? 'Dừng' : 'Bật'}
                    </button>
                    <button className="glass-btn" style={{ fontSize: 11 }} onClick={() => void handleWatchAction('remove', r.id)}>
                      <Trash2 size={12} style={{ color: 'var(--rose)' }} />
                    </button>
                  </div>
                </div>
              ))}
            </>
          )}

          {errMsg && <div style={{ fontSize: 11.5, color: 'var(--rose)' }}>{errMsg}</div>}
        </div>
      </div>
    </div>
  );
};
