// language: TypeScript, file: apps/studio/src/components/TranscriptEditModal.tsx, runtime: React 19, target: T-CapCut Studio
import React, { useEffect, useState } from 'react';
import { FileText, RefreshCw, Scissors, Sparkles, VolumeX, X } from 'lucide-react';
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
          <button className="glass-btn" onClick={onClose}>
            <X size={14} />
          </button>
        </div>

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
      </div>
    </div>
  );
};
