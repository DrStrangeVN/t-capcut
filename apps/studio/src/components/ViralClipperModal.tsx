import React, { useMemo, useState } from 'react';
import {
  CheckSquare,
  Download,
  ExternalLink,
  Flame,
  FolderOpen,
  Sparkles,
  Square,
  UserCheck,
  X,
} from 'lucide-react';
import { US_PER_SEC } from '@t-capcut/schema';
import { engineApi } from '../engine/api';
import { useEditorStore } from '../store/useEditorStore';

interface ViralCandidateView {
  id: string;
  startUs: number;
  endUs: number;
  durationSec: number;
  viralityScore: number;
  breakdown: { hookScore: number; pacingScore: number; emotionScore: number; payoffScore: number };
  title: string;
  hookOverlay: string;
  reason: string;
  transcriptText: string;
  brollKeywords: string[];
}

interface GeneratedShortResult {
  candidateId: string;
  projectId: string;
  projectName: string;
  viralityScore: number;
  startSec: number;
  endSec: number;
  speakerKeyframesCount: number;
  captionClipsCount: number;
  brollClipsCount: number;
  exportResult?: { outputPath: string; fileSizeBytes: number; durationMs: number };
}

export const ViralClipperModal: React.FC = () => {
  const open = useEditorStore((s) => s.viralClipperOpen);
  const setOpen = useEditorStore((s) => s.setViralClipperOpen);
  const project = useEditorStore((s) => s.project);
  const brandKits = useEditorStore((s) => s.brandKits);
  const selectProject = useEditorStore((s) => s.selectProject);
  const refreshProjectsList = useEditorStore((s) => s.refreshProjectsList);
  const setStatusMessage = useEditorStore((s) => s.setStatusMessage);
  const setErrorMessage = useEditorStore((s) => s.setErrorMessage);

  const videoAssets = useMemo(
    () => Object.values(project?.assets ?? {}).filter((a) => a.kind === 'video'),
    [project]
  );

  const [selectedAssetId, setSelectedAssetId] = useState<string>('');
  const [filePath, setFilePath] = useState<string>('');
  const [language, setLanguage] = useState<'vi' | 'en'>('vi');
  const [targetCount, setTargetCount] = useState<number>(6);
  const [minDurationSec, setMinDurationSec] = useState<number>(15);
  const [maxDurationSec, setMaxDurationSec] = useState<number>(55);
  const [activeSpeakerTrack, setActiveSpeakerTrack] = useState<boolean>(true);
  const [includeBroll, setIncludeBroll] = useState<boolean>(true);
  const [karaokePreset, setKaraokePreset] = useState<string>('krk_hormozi');
  const [brandKitId, setBrandKitId] = useState<string>('');
  const [useLlmScorer, setUseLlmScorer] = useState<boolean>(false);
  const [llmBaseUrl, setLlmBaseUrl] = useState<string>(() => localStorage.getItem('tcapcut_llm_base') || 'https://api.openai.com/v1');
  const [llmApiKey, setLlmApiKey] = useState<string>(() => localStorage.getItem('tcapcut_llm_key') || '');
  const [llmModel, setLlmModel] = useState<string>(() => localStorage.getItem('tcapcut_llm_model') || 'gpt-4o-mini');

  const [analyzing, setAnalyzing] = useState(false);
  const [generating, setGenerating] = useState(false);
  const [analyzedAssetId, setAnalyzedAssetId] = useState<string | null>(null);
  const [asrMeta, setAsrMeta] = useState<string>('');
  const [candidates, setCandidates] = useState<ViralCandidateView[]>([]);
  const [selectedIds, setSelectedIds] = useState<string[]>([]);
  const [results, setResults] = useState<GeneratedShortResult[]>([]);

  if (!open) return null;

  const effectiveAssetId = selectedAssetId || videoAssets[0]?.id || '';

  const buildLlmConfig = () => {
    if (!useLlmScorer || !llmApiKey.trim()) return undefined;
    localStorage.setItem('tcapcut_llm_base', llmBaseUrl.trim());
    localStorage.setItem('tcapcut_llm_key', llmApiKey.trim());
    localStorage.setItem('tcapcut_llm_model', llmModel.trim());
    return {
      provider: 'openai' as const,
      endpoint: llmBaseUrl.trim(),
      apiKey: llmApiKey.trim(),
      model: llmModel.trim(),
    };
  };

  const handleAnalyze = async () => {
    if (!filePath.trim() && !effectiveAssetId) {
      setErrorMessage('Hãy chọn 1 video trong dự án hoặc dán đường dẫn video dài (Podcast / YouTube) trên Mac.');
      return;
    }
    setAnalyzing(true);
    setResults([]);
    try {
      const res = await engineApi.analyzeViralClips({
        projectId: project?.id,
        assetId: filePath.trim() ? undefined : effectiveAssetId,
        filePath: filePath.trim() || undefined,
        language,
        targetCount,
        minDurationSec,
        maxDurationSec,
        llmConfig: buildLlmConfig(),
      });
      setAnalyzedAssetId(res.assetId);
      setCandidates(res.candidates);
      setSelectedIds(res.candidates.slice(0, Math.min(5, res.candidates.length)).map((c) => c.id));
      setAsrMeta(`ASR: ${res.asrEngine} · Scorer: ${res.scorerUsed}`);
      setStatusMessage(`Tìm thấy ${res.candidates.length} đoạn cao trào Viral (${res.scorerUsed}).`);
    } catch (err) {
      setErrorMessage(`Lỗi phân tích Viral Clipper: ${err instanceof Error ? err.message : String(err)}`);
    } finally {
      setAnalyzing(false);
    }
  };

  const handleGenerate = async (autoExport: boolean) => {
    const chosen = candidates.filter((c) => selectedIds.includes(c.id));
    if (chosen.length === 0) {
      setErrorMessage('Hãy chọn ít nhất 1 đoạn cao trào để dựng Shorts.');
      return;
    }
    setGenerating(true);
    try {
      const res = await engineApi.generateViralShorts({
        projectId: project?.id,
        assetId: analyzedAssetId || (filePath.trim() ? undefined : effectiveAssetId),
        filePath: filePath.trim() || undefined,
        language,
        candidates,
        selectedCandidateIds: selectedIds,
        activeSpeakerTracking: activeSpeakerTrack,
        addBroll: includeBroll,
        captionPresetId: karaokePreset,
        brandKitId: brandKitId || undefined,
        autoExport,
        exportCodec: 'h264',
      });
      setResults(res.shorts);
      await refreshProjectsList();
      setStatusMessage(
        `Đã tạo xong ${res.shorts.length} dự án Shorts 9:16${autoExport ? ' + xuất MP4 hàng loạt!' : '!'}`
      );
    } catch (err) {
      setErrorMessage(`Lỗi dựng Shorts: ${err instanceof Error ? err.message : String(err)}`);
    } finally {
      setGenerating(false);
    }
  };

  const toggleCandidate = (id: string) => {
    setSelectedIds((prev) => (prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id]));
  };

  return (
    <div className="v7-modal-backdrop" onClick={() => setOpen(false)}>
      <div
        className="liquid-glass-modal"
        onClick={(e) => e.stopPropagation()}
        style={{
          width: 'min(1040px, 95vw)',
          height: 'min(760px, 90vh)',
          display: 'flex',
          flexDirection: 'column',
          overflow: 'hidden',
        }}
      >
        <div style={{ padding: '14px 18px', borderBottom: '1px solid var(--line)', display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 10 }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: 9 }}>
            <Flame size={18} color="#fbbf24" />
            <div>
              <div style={{ fontSize: 15, fontWeight: 700 }}>Long-to-Shorts Viral Clipper (OpusClip Local + Apple Vision)</div>
              <div style={{ fontSize: 11.5, color: 'var(--muted)' }}>
                Tự tách transcript từng từ → Chấm điểm Virality Hook 0–100 → Bám mặt Active Speaker 9:16 → Karaoke + B-Roll → Xuất hàng loạt
              </div>
            </div>
          </div>
          <button className="glass-btn" style={{ padding: 6 }} onClick={() => setOpen(false)}>
            <X size={15} />
          </button>
        </div>

        <div style={{ flex: 1, minHeight: 0, display: 'grid', gridTemplateColumns: '320px 1fr', overflow: 'hidden' }}>
          {/* Left Configuration Column */}
          <div className="glass-scroll" style={{ borderRight: '1px solid var(--line)', padding: 14, overflowY: 'auto', display: 'flex', flexDirection: 'column', gap: 10 }}>
            <div className="v7-card" style={{ padding: 10, display: 'flex', flexDirection: 'column', gap: 7 }}>
              <div style={{ fontSize: 11.5, fontWeight: 700, color: 'var(--cyan)' }}>1. Nguồn Video Dài (Podcast / YouTube)</div>
              {videoAssets.length > 0 && (
                <div>
                  <label style={{ fontSize: 10.5, color: 'var(--text-secondary)' }}>Chọn từ dự án hiện tại</label>
                  <select className="glass-select" style={{ fontSize: 11 }} value={effectiveAssetId} onChange={(e) => setSelectedAssetId(e.target.value)}>
                    {videoAssets.map((a) => (
                      <option key={a.id} value={a.id}>
                        {a.name} ({Math.round(a.durationUs / US_PER_SEC)}s)
                      </option>
                    ))}
                  </select>
                </div>
              )}
              <div>
                <label style={{ fontSize: 10.5, color: 'var(--text-secondary)' }}>Hoặc đường dẫn file trên Mac (ưu tiên nếu nhập)</label>
                <input
                  className="glass-input"
                  style={{ fontSize: 11 }}
                  placeholder="/Users/.../podcast-60m.mp4"
                  value={filePath}
                  onChange={(e) => setFilePath(e.target.value)}
                />
              </div>
            </div>

            <div className="v7-card" style={{ padding: 10, display: 'flex', flexDirection: 'column', gap: 7 }}>
              <div style={{ fontSize: 11.5, fontWeight: 700 }}>2. Cấu Hình Cắt &amp; Dựng 9:16</div>
              <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 6 }}>
                <div>
                  <label style={{ fontSize: 10, color: 'var(--text-secondary)' }}>Số đoạn Shorts</label>
                  <input type="number" className="glass-input" min={1} max={12} value={targetCount} onChange={(e) => setTargetCount(Number(e.target.value) || 5)} />
                </div>
                <div>
                  <label style={{ fontSize: 10, color: 'var(--text-secondary)' }}>Ngôn ngữ ASR</label>
                  <select className="glass-select" value={language} onChange={(e) => setLanguage(e.target.value as 'vi' | 'en')}>
                    <option value="vi">Tiếng Việt</option>
                    <option value="en">English</option>
                  </select>
                </div>
                <div>
                  <label style={{ fontSize: 10, color: 'var(--text-secondary)' }}>Min (giây)</label>
                  <input type="number" className="glass-input" min={5} max={90} value={minDurationSec} onChange={(e) => setMinDurationSec(Number(e.target.value) || 15)} />
                </div>
                <div>
                  <label style={{ fontSize: 10, color: 'var(--text-secondary)' }}>Max (giây)</label>
                  <input type="number" className="glass-input" min={10} max={180} value={maxDurationSec} onChange={(e) => setMaxDurationSec(Number(e.target.value) || 55)} />
                </div>
              </div>

              <div>
                <label style={{ fontSize: 10, color: 'var(--text-secondary)' }}>Mẫu Phụ Đề Karaoke</label>
                <select className="glass-select" style={{ fontSize: 11 }} value={karaokePreset} onChange={(e) => setKaraokePreset(e.target.value)}>
                  <option value="krk_hormozi">Hormozi Pop (Nổi bật từ khóa)</option>
                  <option value="krk_capcut_yellow">CapCut Yellow Viral</option>
                  <option value="krk_neon_cyan">Neon Cyan Glow</option>
                  <option value="krk_liquid_glass">Liquid Glass Pill</option>
                  <option value="krk_minimal">Minimal Podcast Clean</option>
                </select>
              </div>

              {brandKits.length > 0 && (
                <div>
                  <label style={{ fontSize: 10, color: 'var(--text-secondary)' }}>Áp Brand Kit</label>
                  <select className="glass-select" style={{ fontSize: 11 }} value={brandKitId} onChange={(e) => setBrandKitId(e.target.value)}>
                    <option value="">Không dùng Brand Kit</option>
                    {brandKits.map((bk) => (
                      <option key={bk.id} value={bk.id}>
                        {bk.name}
                      </option>
                    ))}
                  </select>
                </div>
              )}

              <label style={{ display: 'flex', alignItems: 'center', gap: 6, fontSize: 11 }}>
                <input type="checkbox" checked={activeSpeakerTrack} onChange={(e) => setActiveSpeakerTrack(e.target.checked)} />
                <UserCheck size={12} color="#22d3ee" /> Apple Vision Active Speaker Crop 9:16
              </label>
              <label style={{ display: 'flex', alignItems: 'center', gap: 6, fontSize: 11 }}>
                <input type="checkbox" checked={includeBroll} onChange={(e) => setIncludeBroll(e.target.checked)} />
                Tự chèn B-Roll minh họa đúng nhịp
              </label>
              <label style={{ display: 'flex', alignItems: 'center', gap: 6, fontSize: 11 }}>
                <input type="checkbox" checked={useLlmScorer} onChange={(e) => setUseLlmScorer(e.target.checked)} />
                Chấm điểm Hook bằng LLM (BYOK API)
              </label>
              {useLlmScorer && (
                <div style={{ display: 'flex', flexDirection: 'column', gap: 5, paddingTop: 4 }}>
                  <input className="glass-input" style={{ fontSize: 10.5 }} placeholder="Base URL (https://api.openai.com/v1)" value={llmBaseUrl} onChange={(e) => setLlmBaseUrl(e.target.value)} />
                  <input type="password" className="glass-input" style={{ fontSize: 10.5 }} placeholder="API Key..." value={llmApiKey} onChange={(e) => setLlmApiKey(e.target.value)} />
                  <input className="glass-input" style={{ fontSize: 10.5 }} placeholder="Model (gpt-4o-mini / claude...)" value={llmModel} onChange={(e) => setLlmModel(e.target.value)} />
                </div>
              )}
            </div>

            <button className="glass-btn glass-btn-primary" style={{ justifyContent: 'center', padding: '9px 12px', fontWeight: 700 }} disabled={analyzing} onClick={() => void handleAnalyze()}>
              <Sparkles size={14} /> {analyzing ? 'Đang chạy ASR & chấm điểm Hook...' : 'Phân Tích & Tìm Đoạn Viral'}
            </button>
          </div>

          {/* Right Results & Candidates Column */}
          <div className="glass-scroll" style={{ padding: 14, overflowY: 'auto', display: 'flex', flexDirection: 'column', gap: 10 }}>
            {candidates.length === 0 && results.length === 0 ? (
              <div style={{ flex: 1, display: 'flex', flexDirection: 'column', alignItems: 'center', justifyContent: 'center', gap: 8, color: 'var(--text-secondary)', textAlign: 'center', padding: 24 }}>
                <Flame size={34} color="#fbbf24" style={{ opacity: 0.7 }} />
                <div style={{ fontSize: 14, fontWeight: 600, color: 'var(--text)' }}>Sẵn sàng tách video dài thành 5–10 Shorts 9:16 Viral</div>
                <div style={{ fontSize: 12, maxWidth: 440, lineHeight: 1.5 }}>
                  Chọn video dài ở cột trái rồi bấm <strong>Phân Tích &amp; Tìm Đoạn Viral</strong>. Hệ thống sẽ chấm điểm Hook, Pacing, Emotion và Payoff cho từng phân đoạn để bạn chọn xuất hàng loạt.
                </div>
              </div>
            ) : (
              <>
                <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', flexWrap: 'wrap', gap: 8 }}>
                  <div>
                    <div style={{ fontSize: 13, fontWeight: 700 }}>
                      Đoạn cao trào được đề xuất ({selectedIds.length}/{candidates.length} đã chọn)
                    </div>
                    {asrMeta && <div className="mono" style={{ fontSize: 10, color: 'var(--cyan)' }}>{asrMeta}</div>}
                  </div>
                  <div style={{ display: 'flex', gap: 6 }}>
                    <button className="glass-btn" disabled={generating || selectedIds.length === 0} onClick={() => void handleGenerate(false)}>
                      <Sparkles size={12} /> {generating ? 'Đang dựng...' : 'Tạo Dự Án Shorts'}
                    </button>
                    <button className="glass-btn glass-btn-primary" disabled={generating || selectedIds.length === 0} onClick={() => void handleGenerate(true)}>
                      <Download size={12} /> {generating ? 'Đang xuất...' : 'Tạo & Xuất Hàng Loạt MP4'}
                    </button>
                  </div>
                </div>

                {candidates.map((c, idx) => {
                  const checked = selectedIds.includes(c.id);
                  const scoreColor = c.viralityScore >= 85 ? 'var(--green)' : c.viralityScore >= 70 ? 'var(--amber)' : 'var(--accent)';
                  return (
                    <div
                      key={c.id}
                      onClick={() => toggleCandidate(c.id)}
                      className="v7-card"
                      style={{
                        padding: 11,
                        cursor: 'pointer',
                        borderColor: checked ? 'rgba(34,211,238,0.55)' : 'var(--line)',
                        background: checked ? 'rgba(34,211,238,0.08)' : 'var(--raised)',
                        display: 'flex',
                        flexDirection: 'column',
                        gap: 6,
                      }}
                    >
                      <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 8 }}>
                        <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                          {checked ? <CheckSquare size={15} color="#22d3ee" /> : <Square size={15} color="var(--muted)" />}
                          <span style={{ fontSize: 13, fontWeight: 700 }}>
                            #{idx + 1} {c.title}
                          </span>
                        </div>
                        <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                          <span className="mono" style={{ fontSize: 10.5, color: 'var(--text-secondary)' }}>
                            {(c.startUs / US_PER_SEC).toFixed(1)}s → {(c.endUs / US_PER_SEC).toFixed(1)}s ({c.durationSec.toFixed(0)}s)
                          </span>
                          <span className="mono" style={{ fontSize: 12, fontWeight: 800, color: scoreColor, background: 'var(--raised)', border: '1px solid var(--line)', padding: '2px 8px', borderRadius: 999 }}>
                            {c.viralityScore}/100
                          </span>
                        </div>
                      </div>
                      <div style={{ fontSize: 11.5, fontWeight: 600, color: 'var(--amber)' }}>Hook Overlay: "{c.hookOverlay}"</div>
                      <div style={{ fontSize: 11, color: 'var(--text-secondary)', lineHeight: 1.4 }}>{c.transcriptText.slice(0, 220)}</div>
                      <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8, fontSize: 10, color: 'var(--muted)' }}>
                        <span>Hook {c.breakdown.hookScore}</span>
                        <span>Pacing {c.breakdown.pacingScore}</span>
                        <span>Emotion {c.breakdown.emotionScore}</span>
                        <span>Payoff {c.breakdown.payoffScore}</span>
                        <span>· {c.reason}</span>
                      </div>
                    </div>
                  );
                })}

                {results.length > 0 && (
                  <div className="v7-card" style={{ padding: 12, borderColor: 'var(--green)', background: 'var(--green-s)', display: 'flex', flexDirection: 'column', gap: 7 }}>
                    <div style={{ fontSize: 12.5, fontWeight: 700, color: 'var(--green)' }}>Đã tạo {results.length} Shorts thành công</div>
                    {results.map((r) => (
                      <div key={r.projectId} style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 8, padding: 8, borderRadius: 9, background: 'var(--panel-solid)', border: '1px solid var(--line)' }}>
                        <div>
                          <div style={{ fontSize: 12, fontWeight: 600 }}>{r.projectName}</div>
                          <div className="mono" style={{ fontSize: 10, color: 'var(--text-secondary)' }}>
                            Score {r.viralityScore} · {r.speakerKeyframesCount} Vision Keyframes · {r.captionClipsCount} Captions · {r.brollClipsCount} B-Roll
                          </div>
                        </div>
                        <div style={{ display: 'flex', gap: 5 }}>
                          {r.exportResult?.outputPath && (
                            <button className="glass-btn" style={{ fontSize: 10.5 }} onClick={() => void engineApi.revealInFinder(r.exportResult!.outputPath)}>
                              <FolderOpen size={11} /> Finder
                            </button>
                          )}
                          <button
                            className="glass-btn glass-btn-primary"
                            style={{ fontSize: 10.5 }}
                            onClick={() => {
                              void selectProject(r.projectId);
                              setOpen(false);
                            }}
                          >
                            <ExternalLink size={11} /> Mở Studio
                          </button>
                        </div>
                      </div>
                    ))}
                  </div>
                )}
              </>
            )}
          </div>
        </div>
      </div>
    </div>
  );
};
