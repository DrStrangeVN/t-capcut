// language: TypeScript, file: apps/studio/src/components/AiRecap7ActModal.tsx, runtime: React / Vite, target: T-CapCut Studio v12
import React, { useEffect, useState } from 'react';
import {
  Clapperboard,
  Copy,
  History,
  Loader2,
  RefreshCw,
  Sparkles,
  Trash2,
  Wand2,
  X,
} from 'lucide-react';
import type {
  ClonedVoiceRecord,
  RecapPlanRecord,
  RecapSentenceAudioMode,
  RecapSnapshotRecord,
  RecapTemplateMode,
  VoiceStudioEngineId,
} from '@t-capcut/schema';
import { engineApi } from '../engine/api';
import { useEditorStore } from '../store/useEditorStore';

interface AiRecap7ActModalProps {
  open: boolean;
  onClose: () => void;
}

const MODES: Array<{ id: RecapTemplateMode; label: string; desc: string }> = [
  { id: 'movie_recap', label: 'Tóm Tắt Phim (Movie Recap)', desc: 'Act 0 Hook Cao Trào + 7 hồi điện ảnh' },
  { id: 'discovery_process', label: 'Khám Phá / Quy Trình', desc: 'Tài liệu, nhà máy, công nghệ & ASMR' },
  { id: 'universal_recap', label: 'Đa Thể Loại (Universal)', desc: 'Vlog, phóng sự, sự kiện & review dài' },
];

export const AiRecap7ActModal: React.FC<AiRecap7ActModalProps> = ({ open, onClose }) => {
  const project = useEditorStore((s) => s.project);
  const setStatusMessage = useEditorStore((s) => s.setStatusMessage);
  const setErrorMessage = useEditorStore((s) => s.setErrorMessage);

  const [mode, setMode] = useState<RecapTemplateMode>('movie_recap');
  const [sourceAssetId, setSourceAssetId] = useState<string>('');
  const [topicTitle, setTopicTitle] = useState('');
  const [customScript, setCustomScript] = useState('');
  const [plan, setPlan] = useState<RecapPlanRecord | null>(null);
  const [snapshots, setSnapshots] = useState<RecapSnapshotRecord[]>([]);
  const [clonedVoices, setClonedVoices] = useState<ClonedVoiceRecord[]>([]);
  const [voiceEngine, setVoiceEngine] = useState<VoiceStudioEngineId>('edge-tts');
  const [clonedVoiceId, setClonedVoiceId] = useState('');
  const [synthesizeAudio, setSynthesizeAudio] = useState(true);

  const [planning, setPlanning] = useState(false);
  const [building, setBuilding] = useState(false);
  const [showHistory, setShowHistory] = useState(false);

  const videoAssets = project
    ? Object.values(project.assets).filter((a) => a.kind === 'video')
    : [];

  useEffect(() => {
    if (!open || !project) return;
    if (!sourceAssetId && videoAssets[0]) setSourceAssetId(videoAssets[0].id);
    void engineApi.recapListSnapshots(project.id).then((r) => setSnapshots(r.snapshots)).catch(() => {});
    void engineApi.listClonedVoices().then((r) => setClonedVoices(r.voices)).catch(() => {});
  }, [open, project?.id]);

  if (!open || !project) return null;

  const handlePlan = async () => {
    setPlanning(true);
    try {
      const res = await engineApi.recapPlan({
        projectId: project.id,
        sourceAssetId: sourceAssetId || undefined,
        mode,
        language: 'vi',
        topicTitle: topicTitle.trim() || undefined,
        customScript: customScript.trim() || undefined,
      });
      setPlan(res.plan);
      setSnapshots((prev) => [res.snapshot, ...prev.filter((s) => s.id !== res.snapshot.id)]);
      setStatusMessage(`Đã dựng kịch bản Recap 7-Hồi (${res.plan.acts.length} hồi · ${res.plan.estimatedDurationSec.toFixed(0)}s)!`);
    } catch (err) {
      setErrorMessage(`Lỗi lập kế hoạch Recap: ${err instanceof Error ? err.message : String(err)}`);
    } finally {
      setPlanning(false);
    }
  };

  const handleRematch = async (
    sentenceId: string,
    patch: { matchedStartSec?: number; matchedEndSec?: number; audioMode?: RecapSentenceAudioMode; text?: string }
  ) => {
    if (!plan) return;
    try {
      const res = await engineApi.recapRematchSentence({ plan, sentenceId, ...patch });
      setPlan(res.plan);
    } catch (err) {
      setErrorMessage(`Lỗi rematch câu: ${err instanceof Error ? err.message : String(err)}`);
    }
  };

  const handleBuildTimeline = async () => {
    if (!plan || building) return;
    setBuilding(true);
    try {
      const res = await engineApi.recapBuild({
        projectId: project.id,
        plan,
        voiceEngine,
        clonedVoiceId: clonedVoiceId || undefined,
        synthesizeAudio,
      });
      useEditorStore.setState({
        project: res.project,
        history: res.history,
        statusMessage: `AI Recap 7-Hồi hoàn tất: ${res.videoClipCount} cảnh + ${res.voiceClipCount} voice + ${res.captionClipCount} phụ đề (${res.totalDurationSec.toFixed(1)}s)!`,
      });
      onClose();
    } catch (err) {
      setErrorMessage(`Lỗi dựng Timeline 7-Hồi: ${err instanceof Error ? err.message : String(err)}`);
    } finally {
      setBuilding(false);
    }
  };

  return (
    <div
      style={{
        position: 'fixed',
        inset: 0,
        zIndex: 95,
        background: 'rgba(4, 7, 14, 0.72)',
        backdropFilter: 'blur(12px)',
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'center',
        padding: 18,
      }}
      onClick={onClose}
    >
      <div
        className="liquid-glass-modal"
        style={{
          width: 'min(1160px, 96vw)',
          height: 'min(820px, 90vh)',
          borderRadius: 16,
          display: 'flex',
          flexDirection: 'column',
          overflow: 'hidden',
        }}
        onClick={(e) => e.stopPropagation()}
      >
        {/* Header */}
        <div style={{ padding: '12px 16px', borderBottom: '1px solid var(--line)', display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 12 }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
            <Clapperboard size={16} style={{ color: 'var(--accent)' }} />
            <div>
              <div style={{ fontSize: 14.5, fontWeight: 700 }}>
                AI Movie &amp; Documentary Recap 7-Hồi Studio
              </div>
              <div style={{ fontSize: 11, color: 'var(--muted)' }}>
                Act 0 Hook Cao Trào → 7 Hồi · 4 Công Thức Tiêu Đề Viral · AI Voice / Original / ASMR Break · YouTube Timestamps
              </div>
            </div>
          </div>
          <div style={{ display: 'flex', gap: 6 }}>
            <button
              className={`glass-btn ${showHistory ? 'glass-btn-active' : ''}`}
              style={{ fontSize: 11 }}
              onClick={() => setShowHistory((v) => !v)}
            >
              <History size={12} /> Snapshots ({snapshots.length})
            </button>
            <button className="glass-btn" onClick={onClose}>
              <X size={14} />
            </button>
          </div>
        </div>

        {/* Body */}
        <div className="glass-scroll" style={{ flex: 1, overflowY: 'auto', padding: 14, display: 'flex', flexDirection: 'column', gap: 12 }}>
          {/* Mode + Source bar */}
          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(3, 1fr)', gap: 8 }}>
            {MODES.map((m) => (
              <button
                key={m.id}
                className={`glass-btn ${mode === m.id ? 'glass-btn-active' : ''}`}
                style={{ flexDirection: 'column', alignItems: 'flex-start', padding: '8px 10px', textAlign: 'left' }}
                onClick={() => setMode(m.id)}
              >
                <div style={{ fontSize: 11.5, fontWeight: 700 }}>{m.label}</div>
                <div style={{ fontSize: 10, color: 'var(--muted)' }}>{m.desc}</div>
              </button>
            ))}
          </div>

          <div className="v7-card" style={{ padding: 10, display: 'grid', gridTemplateColumns: '220px 1fr 1fr auto', gap: 8, alignItems: 'center' }}>
            <select className="glass-select" value={sourceAssetId} onChange={(e) => setSourceAssetId(e.target.value)}>
              {videoAssets.length === 0 ? (
                <option value="">Tự động chọn video dự án</option>
              ) : (
                videoAssets.map((a) => (
                  <option key={a.id} value={a.id}>
                    {a.name} ({(a.durationUs / 1_000_000).toFixed(0)}s)
                  </option>
                ))
              )}
            </select>
            <input
              className="glass-input"
              value={topicTitle}
              onChange={(e) => setTopicTitle(e.target.value)}
              placeholder="Chủ đề / Tên phim (tùy chọn)..."
            />
            <input
              className="glass-input"
              value={customScript}
              onChange={(e) => setCustomScript(e.target.value)}
              placeholder="Dán dàn ý / kịch bản riêng (bỏ trống AI tự sinh)..."
            />
            <button className="glass-btn glass-btn-primary" disabled={planning} onClick={() => void handlePlan()}>
              {planning ? <Loader2 size={13} className="spin" /> : <Wand2 size={13} />}
              Lập Kịch Bản 7-Hồi
            </button>
          </div>

          {showHistory && snapshots.length > 0 && (
            <div className="v7-card" style={{ padding: 10, display: 'flex', flexDirection: 'column', gap: 6 }}>
              <div style={{ fontSize: 11.5, fontWeight: 650 }}>Lịch Sử Recap Snapshots</div>
              {snapshots.map((snap) => (
                <div
                  key={snap.id}
                  style={{
                    display: 'flex',
                    justifyContent: 'space-between',
                    alignItems: 'center',
                    padding: '5px 8px',
                    borderRadius: 8,
                    background: 'var(--raised)',
                    border: '1px solid var(--line)',
                    fontSize: 11,
                  }}
                >
                  <div>
                    <strong>{snap.name}</strong> <span className="mono" style={{ color: 'var(--muted)' }}>· {snap.mode}</span>
                  </div>
                  <div style={{ display: 'flex', gap: 5 }}>
                    <button className="glass-btn" style={{ fontSize: 10.5 }} onClick={() => setPlan(snap.plan)}>
                      Khôi phục
                    </button>
                    <button
                      className="glass-btn"
                      style={{ padding: '4px 6px' }}
                      onClick={async () => {
                        await engineApi.recapDeleteSnapshot(snap.id);
                        setSnapshots((prev) => prev.filter((x) => x.id !== snap.id));
                      }}
                    >
                      <Trash2 size={11} />
                    </button>
                  </div>
                </div>
              ))}
            </div>
          )}

          {plan && (
            <>
              {/* 4 Viral Title Formulas + YouTube Timestamps */}
              <div style={{ display: 'grid', gridTemplateColumns: '1fr 300px', gap: 10 }}>
                <div className="v7-card" style={{ padding: 10, display: 'flex', flexDirection: 'column', gap: 6 }}>
                  <div style={{ fontSize: 11.5, fontWeight: 650 }}>4 Công Thức Tiêu Đề Viral</div>
                  <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 6 }}>
                    {plan.titleFormulas.map((tf, idx) => {
                      const active = plan.selectedTitle === tf.title;
                      return (
                        <button
                          key={idx}
                          className={`glass-btn ${active ? 'glass-btn-active' : ''}`}
                          style={{ flexDirection: 'column', alignItems: 'flex-start', textAlign: 'left', padding: '7px 9px', gap: 3 }}
                          onClick={() => setPlan({ ...plan, selectedTitle: tf.title })}
                        >
                          <div style={{ display: 'flex', justifyContent: 'space-between', width: '100%', fontSize: 9.5, color: 'var(--cyan)' }}>
                            <span>{tf.formula}</span>
                            <span className="mono">Hook {tf.hookScore}</span>
                          </div>
                          <div style={{ fontSize: 11, fontWeight: 600, lineHeight: 1.3 }}>{tf.title}</div>
                        </button>
                      );
                    })}
                  </div>
                </div>

                <div className="v7-card" style={{ padding: 10, display: 'flex', flexDirection: 'column', gap: 6 }}>
                  <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                    <span style={{ fontSize: 11.5, fontWeight: 650 }}>YouTube 7-Act Timestamps</span>
                    <button
                      className="glass-btn"
                      style={{ fontSize: 10, padding: '3px 7px' }}
                      onClick={() => {
                        void navigator.clipboard?.writeText(plan.youtubeTimestamps);
                        setStatusMessage('Đã copy YouTube Timestamps!');
                      }}
                    >
                      <Copy size={11} /> Copy
                    </button>
                  </div>
                  <pre className="mono" style={{ fontSize: 10, margin: 0, whiteSpace: 'pre-wrap', color: 'var(--text-secondary)', maxHeight: 118, overflowY: 'auto' }}>
                    {plan.youtubeTimestamps}
                  </pre>
                </div>
              </div>

              {/* Acts 0..7 Editor */}
              <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
                {plan.acts.map((act) => (
                  <div key={act.actNumber} className="v7-card" style={{ padding: 10, display: 'flex', flexDirection: 'column', gap: 6 }}>
                    <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                      <div style={{ fontSize: 12, fontWeight: 700 }}>
                        <span className="v7-badge mono" style={{ marginRight: 6 }}>{act.code}</span>
                        {act.title}
                      </div>
                      <span className="mono" style={{ fontSize: 10.5, color: 'var(--muted)' }}>
                        {act.startSec.toFixed(1)}s → {act.endSec.toFixed(1)}s
                      </span>
                    </div>

                    {act.sentences.map((sent) => (
                      <div
                        key={sent.id}
                        style={{
                          padding: 7,
                          borderRadius: 8,
                          background: 'var(--raised)',
                          border: '1px solid var(--line)',
                          display: 'grid',
                          gridTemplateColumns: '1fr auto auto',
                          gap: 8,
                          alignItems: 'center',
                        }}
                      >
                        <div style={{ fontSize: 11.5, lineHeight: 1.35 }}>{sent.text}</div>
                        <div style={{ display: 'flex', gap: 3 }}>
                          {(['AI_VOICE', 'ORIGINAL_VOICE', 'ASMR_BREAK'] as const).map((am) => (
                            <button
                              key={am}
                              className={`glass-btn ${sent.audioMode === am ? 'glass-btn-active' : ''}`}
                              style={{ fontSize: 9.5, padding: '3px 6px' }}
                              onClick={() => void handleRematch(sent.id, { audioMode: am })}
                            >
                              {am === 'AI_VOICE' ? 'AI Voice' : am === 'ORIGINAL_VOICE' ? 'Orig' : 'ASMR'}
                            </button>
                          ))}
                        </div>
                        <div style={{ display: 'flex', alignItems: 'center', gap: 4 }}>
                          <input
                            type="number"
                            step={0.5}
                            className="glass-input mono"
                            style={{ width: 58, padding: '2px 4px', fontSize: 10 }}
                            defaultValue={Number(sent.matchedStartSec.toFixed(1))}
                            onBlur={(e) => void handleRematch(sent.id, { matchedStartSec: Number(e.target.value) })}
                          />
                          <span style={{ fontSize: 10, color: 'var(--muted)' }}>–</span>
                          <input
                            type="number"
                            step={0.5}
                            className="glass-input mono"
                            style={{ width: 58, padding: '2px 4px', fontSize: 10 }}
                            defaultValue={Number(sent.matchedEndSec.toFixed(1))}
                            onBlur={(e) => void handleRematch(sent.id, { matchedEndSec: Number(e.target.value) })}
                          />
                          <button
                            className="glass-btn"
                            style={{ padding: '3px 5px' }}
                            title="Dịch chuyển nhanh +2s để chọn cảnh khớp hơn"
                            onClick={() =>
                              void handleRematch(sent.id, {
                                matchedStartSec: sent.matchedStartSec + 2,
                                matchedEndSec: sent.matchedEndSec + 2,
                              })
                            }
                          >
                            <RefreshCw size={10} />
                          </button>
                        </div>
                      </div>
                    ))}
                  </div>
                ))}
              </div>
            </>
          )}
        </div>

        {/* Footer Build Action */}
        <div
          style={{
            padding: '10px 16px',
            borderTop: '1px solid var(--line)',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'space-between',
            gap: 10,
            flexWrap: 'wrap',
          }}
        >
          <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
            <select
              className="glass-select"
              style={{ fontSize: 11 }}
              value={voiceEngine}
              onChange={(e) => setVoiceEngine(e.target.value as VoiceStudioEngineId)}
            >
              <option value="edge-tts">Edge Neural TTS</option>
              <option value="vieneu-v3">VieNeu v3 (VN)</option>
              <option value="audio8-int4">Audio8 INT4</option>
              <option value="macos-say">macOS Offline</option>
            </select>
            {clonedVoices.length > 0 && (
              <select
                className="glass-select"
                style={{ fontSize: 11 }}
                value={clonedVoiceId}
                onChange={(e) => setClonedVoiceId(e.target.value)}
              >
                <option value="">Giọng chuẩn</option>
                {clonedVoices.map((cv) => (
                  <option key={cv.id} value={cv.id}>
                    Clone: {cv.name}
                  </option>
                ))}
              </select>
            )}
            <label style={{ display: 'flex', alignItems: 'center', gap: 5, fontSize: 11 }}>
              <input type="checkbox" checked={synthesizeAudio} onChange={(e) => setSynthesizeAudio(e.target.checked)} />
              Tạo giọng đọc thật
            </label>
          </div>
          <button
            className="glass-btn glass-btn-primary"
            disabled={!plan || building}
            onClick={() => void handleBuildTimeline()}
          >
            {building ? <Loader2 size={13} className="spin" /> : <Sparkles size={13} />}
            {building ? 'Đang dựng Timeline 7-Hồi...' : 'Dựng Timeline 7-Hồi Tự Động'}
          </button>
        </div>
      </div>
    </div>
  );
};
