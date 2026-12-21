// language: TypeScript, file: apps/studio/src/components/TranscriptEditModal.tsx, runtime: React 19, target: T-CapCut Studio
import React, { useEffect, useState } from 'react';
import { FileText, History, RefreshCw, RotateCcw, Scissors, Sparkles, VolumeX, X } from 'lucide-react';
import { US_PER_SEC } from '@t-capcut/schema';
import { engineApi } from '../engine/api';
import { useEditorStore } from '../store/useEditorStore';

type TranscriptDoc = Awaited<ReturnType<typeof engineApi.buildTranscriptDoc>>['transcript'];

export const TranscriptEditModal: React.FC<{ open: boolean; onClose: () => void }> = ({ open, onClose }) => {
  const project = useEditorStore((s) => s.project);
  const setStatusMessage = useEditorStore((s) => s.setStatusMessage);

  const [doc, setDoc] = useState<TranscriptDoc | null>(null);
  const [selectedIds, setSelectedIds] = useState<Set<string>>(new Set());
  const [language, setLanguage] = useState<'vi' | 'en'>('vi');
  const [minSilenceSec, setMinSilenceSec] = useState(0.35);
  const [crossfadeMs, setCrossfadeMs] = useState(15);
  const [loading, setLoading] = useState(false);
  const [applying, setApplying] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);
  const [modalTab, setModalTab] = useState<'edit' | 'restore'>('edit');
  const [selectedCutIds, setSelectedCutIds] = useState<Set<string>>(new Set());
  const [restoring, setRestoring] = useState(false);

  const loadTranscript = async () => {
    if (!project) return;
    setLoading(true);
    setNotice(null);
    try {
      const res = await engineApi.buildTranscriptDoc(project.id, { language, minSilenceSec, autoTranscribe: true });
      setDoc(res.transcript);
      setSelectedIds(new Set());
    } catch (err) {
      setNotice(`Lỗi phân tích transcript: ${err instanceof Error ? err.message : String(err)}`);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    if (open && project) {
      void loadTranscript();
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, project?.id]);

  if (!open || !project) return null;

  const toggleWord = (id: string) => {
    setSelectedIds((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  };

  const selectAllFillers = () => {
    if (!doc) return;
    setSelectedIds((prev) => {
      const next = new Set(prev);
      doc.words.filter((w) => w.isFiller).forEach((w) => next.add(w.wordId));
      return next;
    });
  };

  const selectAllSilences = () => {
    if (!doc) return;
    setSelectedIds((prev) => {
      const next = new Set(prev);
      doc.words.filter((w) => w.isSilence).forEach((w) => next.add(w.wordId));
      return next;
    });
  };

  const selectedDurationSec = doc
    ? doc.words
        .filter((w) => selectedIds.has(w.wordId))
        .reduce((acc, w) => acc + Math.max(0, w.timelineEndUs - w.timelineStartUs), 0) / US_PER_SEC
    : 0;

  const handleApply = async () => {
    if (!doc || selectedIds.size === 0) return;
    setApplying(true);
    setNotice(null);
    try {
      const res = await engineApi.applyTranscriptEdits(project.id, {
        transcript: doc,
        deleteWordIds: Array.from(selectedIds),
        crossfadeMs,
      });
      useEditorStore.setState({ project: res.project, history: res.history });
      setStatusMessage(`Đã cắt ${res.cutCount} đoạn theo văn bản (-${res.savedDurationSec}s, crossfade ${res.crossfadeMs}ms)`);
      onClose();
    } catch (err) {
      setNotice(`Lỗi cắt timeline: ${err instanceof Error ? err.message : String(err)}`);
    } finally {
      setApplying(false);
    }
  };

  const autoEditBatches = project.autoEditHistory ?? [];
  const handleRestoreBatch = async (batchId: string, cutIds?: string[]) => {
    setRestoring(true);
    setNotice(null);
    try {
      const res = await engineApi.autoEditRestoreOp({
        projectId: project.id,
        action: 'restore',
        batchId,
        cutIds,
      });
      if (res.project && res.history) {
        useEditorStore.setState({ project: res.project, history: res.history });
      }
      setSelectedCutIds(new Set());
      setStatusMessage(`Đã khôi phục ${res.restoredCount ?? 0} đoạn cắt tự động về timeline!`);
    } catch (err) {
      setNotice(`Lỗi khôi phục Auto-Edit: ${err instanceof Error ? err.message : String(err)}`);
    } finally {
      setRestoring(false);
    }
  };

  return (
    <div className="v7-modal-backdrop" onClick={onClose}>
      <div
        className="liquid-glass-modal"
        onClick={(e) => e.stopPropagation()}
        style={{ width: 'min(920px, 94vw)', height: 'min(700px, 88vh)', display: 'flex', flexDirection: 'column', padding: 20, gap: 12 }}
      >
        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
            <FileText size={18} style={{ color: 'var(--cyan)' }} />
            <div>
              <div style={{ fontSize: 15, fontWeight: 700 }}>Transcript-Driven Video Editor (Kiểu Descript)</div>
              <div style={{ fontSize: 11, color: 'var(--text-secondary)' }}>
                Click từ hoặc khoảng lặng để gạch xóa · Tự động cắt video, dồn timeline và chèn crossfade {crossfadeMs}ms chống bụp tiếng
              </div>
            </div>
          </div>
          <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
            <button
              className={`glass-btn ${modalTab === 'edit' ? 'glass-btn-active' : ''}`}
              style={{ fontSize: 11 }}
              onClick={() => setModalTab('edit')}
            >
              <Scissors size={12} /> Cắt theo văn bản
            </button>
            <button
              className={`glass-btn ${modalTab === 'restore' ? 'glass-btn-active' : ''}`}
              style={{ fontSize: 11 }}
              onClick={() => setModalTab('restore')}
            >
              <History size={12} /> Review &amp; Khôi phục ({autoEditBatches.length})
            </button>
            <button className="glass-btn" onClick={onClose}>
              <X size={14} />
            </button>
          </div>
        </div>

        {modalTab === 'restore' ? (
          <div style={{ flex: 1, overflowY: 'auto', display: 'flex', flexDirection: 'column', gap: 10 }}>
            {autoEditBatches.length === 0 ? (
              <div style={{ padding: 48, textAlign: 'center', color: 'var(--text-secondary)', fontSize: 12 }}>
                Chưa có lịch sử cắt tự động (Auto-Edit History). Sau khi bạn cắt từ đệm/khoảng lặng, từng đoạn cắt sẽ được lưu ở đây để duyệt và khôi phục chọn lọc.
              </div>
            ) : (
              autoEditBatches
                .slice()
                .reverse()
                .map((batch) => {
                  const batchCutIds = batch.cuts.map((c) => c.id);
                  const chosenInBatch = batchCutIds.filter((id) => selectedCutIds.has(id));
                  return (
                    <div
                      key={batch.id}
                      style={{
                        padding: 12,
                        borderRadius: 12,
                        background: 'var(--raised)',
                        border: '1px solid var(--line)',
                        display: 'flex',
                        flexDirection: 'column',
                        gap: 8,
                      }}
                    >
                      <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 8 }}>
                        <div>
                          <div style={{ fontSize: 12.5, fontWeight: 700 }}>
                            Batch Auto-Edit #{batch.id.slice(0, 6)} · Tiết kiệm {batch.savedDurationSec.toFixed(1)}s
                          </div>
                          <div className="mono" style={{ fontSize: 10.5, color: 'var(--text-secondary)' }}>
                            {batch.cuts.length} đoạn cắt · Rev {batch.revisionBefore} · {new Date(batch.createdAt).toLocaleTimeString()}
                          </div>
                        </div>
                        <div style={{ display: 'flex', gap: 6 }}>
                          {chosenInBatch.length > 0 && (
                            <button
                              className="glass-btn glass-btn-primary"
                              style={{ fontSize: 11 }}
                              disabled={restoring}
                              onClick={() => void handleRestoreBatch(batch.id, chosenInBatch)}
                            >
                              <RotateCcw size={12} /> Khôi phục {chosenInBatch.length} đoạn chọn
                            </button>
                          )}
                          <button
                            className="glass-btn"
                            style={{ fontSize: 11 }}
                            disabled={restoring}
                            onClick={() => void handleRestoreBatch(batch.id)}
                          >
                            <RotateCcw size={12} /> Khôi phục toàn bộ
                          </button>
                        </div>
                      </div>
                      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(220px, 1fr))', gap: 6 }}>
                        {batch.cuts.map((cut) => {
                          const checked = selectedCutIds.has(cut.id);
                          const durSec = Math.max(0, (cut.endUs - cut.startUs) / US_PER_SEC);
                          return (
                            <label
                              key={cut.id}
                              style={{
                                display: 'flex',
                                alignItems: 'center',
                                gap: 7,
                                padding: '6px 9px',
                                borderRadius: 8,
                                cursor: 'pointer',
                                fontSize: 11.5,
                                border: checked ? '1px solid var(--cyan)' : '1px solid var(--line)',
                                background: checked ? 'rgba(34,211,238,0.12)' : 'transparent',
                                opacity: cut.restored ? 0.55 : 1,
                              }}
                            >
                              <input
                                type="checkbox"
                                checked={checked}
                                disabled={cut.restored}
                                onChange={() => {
                                  setSelectedCutIds((prev) => {
                                    const next = new Set(prev);
                                    if (next.has(cut.id)) next.delete(cut.id);
                                    else next.add(cut.id);
                                    return next;
                                  });
                                }}
                              />
                              <div style={{ minWidth: 0, flex: 1 }}>
                                <div style={{ fontWeight: 600, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                                  {cut.label || cut.reason} {cut.restored ? '(Đã khôi phục)' : ''}
                                </div>
                                <div className="mono" style={{ fontSize: 10, color: 'var(--text-secondary)' }}>
                                  {(cut.startUs / US_PER_SEC).toFixed(2)}s · -{durSec.toFixed(2)}s · {cut.reason}
                                </div>
                              </div>
                            </label>
                          );
                        })}
                      </div>
                    </div>
                  );
                })
            )}
            {notice && <div style={{ fontSize: 11.5, color: 'var(--rose)' }}>{notice}</div>}
          </div>
        ) : (
          <>
            {/* Toolbar */}
        <div style={{ display: 'flex', flexWrap: 'wrap', alignItems: 'center', gap: 8 }}>
          <select className="glass-select" style={{ width: 115 }} value={language} onChange={(e) => setLanguage(e.target.value as 'vi' | 'en')}>
            <option value="vi">Tiếng Việt</option>
            <option value="en">English</option>
          </select>
          <label style={{ fontSize: 11, display: 'flex', alignItems: 'center', gap: 5, color: 'var(--text-secondary)' }}>
            Im lặng ≥
            <input
              type="number"
              className="glass-input"
              style={{ width: 64 }}
              step={0.05}
              min={0.15}
              max={2.0}
              value={minSilenceSec}
              onChange={(e) => setMinSilenceSec(Number(e.target.value) || 0.35)}
            />
            s
          </label>
          <label style={{ fontSize: 11, display: 'flex', alignItems: 'center', gap: 5, color: 'var(--text-secondary)' }}>
            Crossfade
            <input
              type="number"
              className="glass-input"
              style={{ width: 58 }}
              min={5}
              max={60}
              value={crossfadeMs}
              onChange={(e) => setCrossfadeMs(Number(e.target.value) || 15)}
            />
            ms
          </label>
          <button className="glass-btn" onClick={() => void loadTranscript()} disabled={loading}>
            <RefreshCw size={12} /> {loading ? 'Đang quét...' : 'Quét lại'}
          </button>
          <div style={{ flex: 1 }} />
          <button className="glass-btn" onClick={selectAllFillers} disabled={!doc || doc.fillerCount === 0}>
            <Sparkles size={12} style={{ color: 'var(--amber)' }} /> Chọn từ đệm ({doc?.fillerCount ?? 0})
          </button>
          <button className="glass-btn" onClick={selectAllSilences} disabled={!doc || doc.silenceGapCount === 0}>
            <VolumeX size={12} style={{ color: 'var(--rose)' }} /> Chọn khoảng lặng ({doc?.silenceGapCount ?? 0})
          </button>
          {selectedIds.size > 0 && (
            <button className="glass-btn" onClick={() => setSelectedIds(new Set())}>
              Bỏ chọn
            </button>
          )}
        </div>

        {/* Interactive Word Canvas */}
        <div
          style={{
            flex: 1,
            overflowY: 'auto',
            padding: 16,
            borderRadius: 12,
            background: 'var(--raised)',
            border: '1px solid var(--line)',
            display: 'flex',
            flexWrap: 'wrap',
            alignContent: 'flex-start',
            gap: 6,
            lineHeight: 1.7,
          }}
        >
          {loading ? (
            <div style={{ width: '100%', textAlign: 'center', padding: 48, color: 'var(--text-secondary)', fontSize: 12 }}>
              Đang nhận diện giọng nói Whisper & phân tích khoảng lặng FFmpeg...
            </div>
          ) : !doc || doc.words.length === 0 ? (
            <div style={{ width: '100%', textAlign: 'center', padding: 48, color: 'var(--text-secondary)', fontSize: 12 }}>
              Chưa tìm thấy lời thoại hoặc phụ đề trên timeline. Hãy nhập clip có tiếng nói hoặc thêm phụ đề trước.
            </div>
          ) : (
            doc.words.map((w) => {
              const marked = selectedIds.has(w.wordId);
              return (
                <button
                  key={w.wordId}
                  onClick={() => toggleWord(w.wordId)}
                  title={`${(w.timelineStartUs / US_PER_SEC).toFixed(2)}s → ${(w.timelineEndUs / US_PER_SEC).toFixed(2)}s`}
                  style={{
                    padding: '4px 9px',
                    borderRadius: 8,
                    fontSize: 13,
                    cursor: 'pointer',
                    border: marked
                      ? '1px solid var(--rose)'
                      : w.isFiller
                        ? '1px solid rgba(251,191,36,0.45)'
                        : w.isSilence
                          ? '1px dashed var(--line)'
                          : '1px solid transparent',
                    background: marked
                      ? 'rgba(244,63,94,0.18)'
                      : w.isFiller
                        ? 'rgba(251,191,36,0.12)'
                        : w.isSilence
                          ? 'rgba(148,163,184,0.10)'
                          : 'transparent',
                    color: marked ? 'var(--rose)' : w.isSilence ? 'var(--text-secondary)' : 'var(--text)',
                    textDecoration: marked ? 'line-through' : 'none',
                    fontFamily: w.isSilence ? 'var(--font-mono, monospace)' : 'inherit',
                  }}
                >
                  {w.text}
                </button>
              );
            })
          )}
        </div>

        {notice && <div style={{ fontSize: 11.5, color: 'var(--rose)' }}>{notice}</div>}

            <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
              <div style={{ fontSize: 12, color: 'var(--text-secondary)' }}>
                Tổng <strong>{doc?.totalWords ?? 0}</strong> từ · Đang chọn cắt <strong>{selectedIds.size}</strong> mục (tiết kiệm{' '}
                <strong style={{ color: 'var(--cyan)' }}>{selectedDurationSec.toFixed(2)}s</strong>)
              </div>
              <button
                className="glass-btn glass-btn-primary"
                disabled={applying || selectedIds.size === 0}
                onClick={() => void handleApply()}
              >
                <Scissors size={13} /> {applying ? 'Đang cắt & đồng bộ...' : `Áp dụng cắt (-${selectedDurationSec.toFixed(2)}s)`}
              </button>
            </div>
          </>
        )}
      </div>
    </div>
  );
};
