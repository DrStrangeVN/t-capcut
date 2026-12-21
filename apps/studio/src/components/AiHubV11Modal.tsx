// language: TypeScript, file: apps/studio/src/components/AiHubV11Modal.tsx, runtime: React 19, target: T-CapCut Studio
import React, { useEffect, useState } from 'react';
import { AudioLines, CheckCircle2, Cpu, Download, Film, Languages, Mic, ScanText, Sparkles, X } from 'lucide-react';
import { engineApi } from '../engine/api';
import { playbackClock } from '../engine/PlaybackClock';
import { useEditorStore } from '../store/useEditorStore';

type AiModelsResp = Awaited<ReturnType<typeof engineApi.fetchAiModels>>;

export const AiHubV11Modal: React.FC<{ open: boolean; onClose: () => void }> = ({ open, onClose }) => {
  const project = useEditorStore((s) => s.project);
  const selectedClipId = useEditorStore((s) => s.selectedClipId);
  const setStatusMessage = useEditorStore((s) => s.setStatusMessage);

  const [tab, setTab] = useState<'models' | 'dub' | 'ocr' | 'tts'>('models');
  const [modelsData, setModelsData] = useState<AiModelsResp | null>(null);
  const [downloadingId, setDownloadingId] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);

  // Auto-Film Dub state
  const [dubMode, setDubMode] = useState<'auto' | 'ocr' | 'asr' | 'script'>('auto');
  const [dubScript, setDubScript] = useState('');
  const [dubVoice, setDubVoice] = useState('Linh');
  const [dubDuckDb, setDubDuckDb] = useState(-14);
  const [dubCaptions, setDubCaptions] = useState(true);

  // Hardsub OCR state
  const [ocrRegion, setOcrRegion] = useState<'bottom' | 'top' | 'full'>('bottom');
  const [ocrFps, setOcrFps] = useState(2);
  const [ocrLines, setOcrLines] = useState<Array<{ startSec: number; endSec: number; text: string }>>([]);

  // Offline TTS & Dialogue state
  const [ttsText, setTtsText] = useState('Xin chào, đây là giọng đọc offline từ T-CapCut v11.');
  const [dialogueScript, setDialogueScript] = useState('MC: Chào mừng bạn quay lại kênh hôm nay!\nKhách mời: Tính năng tách vocal và lồng tiếng offline chạy cực mượt.');

  const refreshModels = async () => {
    try {
      const res = await engineApi.fetchAiModels();
      setModelsData(res);
    } catch (err) {
      setNotice(err instanceof Error ? err.message : String(err));
    }
  };

  useEffect(() => {
    if (open) void refreshModels();
  }, [open]);

  if (!open) return null;

  const activeVideoClip = project
    ? (selectedClipId && project.clips[selectedClipId]?.kind === 'video'
        ? project.clips[selectedClipId]
        : Object.values(project.clips).find((c) => c.kind === 'video' && !c.disabled))
    : undefined;

  const handleDownloadModel = async (id: string) => {
    setDownloadingId(id);
    setNotice(null);
    try {
      const res = await engineApi.downloadAiModel(id);
      if (res.ok) {
        setStatusMessage(`Đã cài model ONNX "${id}" thành công!`);
        await refreshModels();
      } else {
        setNotice(res.error || 'Tải model thất bại');
      }
    } catch (err) {
      setNotice(err instanceof Error ? err.message : String(err));
    } finally {
      setDownloadingId(null);
    }
  };

  const handleAutoFilmDub = async () => {
    if (!project) return;
    setBusy(true);
    setNotice(null);
    try {
      const res = await engineApi.runAutoFilmDub({
        projectId: project.id,
        clipId: activeVideoClip?.id,
        sourceMode: dubMode,
        script: dubScript.trim() || undefined,
        voice: dubVoice,
        duckBgmDb: dubDuckDb,
        insertCaptions: dubCaptions,
      });
      useEditorStore.setState({ project: res.project, history: res.history });
      setStatusMessage(`Auto-Film Dub hoàn tất: ${res.lineCount} câu thoại, tách stem=${res.stemsSeparated ? 'OK' : 'Skipped'}`);
      onClose();
    } catch (err) {
      setNotice(err instanceof Error ? err.message : String(err));
    } finally {
      setBusy(false);
    }
  };

  const handleRunOcr = async (insertTextClips: boolean) => {
    if (!project || !activeVideoClip) {
      setNotice('Cần có ít nhất 1 clip video trên timeline để quét Hardsub OCR.');
      return;
    }
    setBusy(true);
    setNotice(null);
    try {
      const res = await engineApi.runOcrSubtitles({
        projectId: project.id,
        clipId: activeVideoClip.id,
        languages: ['vi-VN', 'en-US'],
        region: ocrRegion,
        sampleFps: ocrFps,
        insertTextClips,
      });
      setOcrLines(res.lines);
      if (res.project && res.history) {
        useEditorStore.setState({ project: res.project, history: res.history });
      }
      setStatusMessage(`Apple Vision OCR quét được ${res.lineCount} dòng phụ đề (${res.engine})`);
    } catch (err) {
      setNotice(err instanceof Error ? err.message : String(err));
    } finally {
      setBusy(false);
    }
  };

  const handleSeparateStems = async () => {
    if (!project || !activeVideoClip) {
      setNotice('Chọn 1 clip video/audio để tách Vocal & BGM.');
      return;
    }
    setBusy(true);
    setNotice(null);
    try {
      const res = await engineApi.separateAudioStems({
        projectId: project.id,
        clipId: activeVideoClip.id,
        insertToTimeline: true,
      });
      if (res.project && res.history) {
        useEditorStore.setState({ project: res.project, history: res.history });
      }
      setStatusMessage(`Đã tách Vocal & Instrumental Stems (${res.engine}) vào Timeline!`);
    } catch (err) {
      setNotice(err instanceof Error ? err.message : String(err));
    } finally {
      setBusy(false);
    }
  };

  const handleSingleTts = async () => {
    if (!project || !ttsText.trim()) return;
    setBusy(true);
    setNotice(null);
    try {
      const res = await engineApi.generateLocalTts({
        text: ttsText.trim(),
        voice: dubVoice,
        projectId: project.id,
        timelineStartUs: playbackClock.getTimeUs(),
      });
      if (res.project && res.history) {
        useEditorStore.setState({ project: res.project, history: res.history });
      }
      setStatusMessage(`Đã tạo giọng đọc offline (${res.engine}, ${res.durationSec}s)`);
    } catch (err) {
      setNotice(err instanceof Error ? err.message : String(err));
    } finally {
      setBusy(false);
    }
  };

  const handleDialogueTts = async () => {
    if (!project) return;
    const lines = dialogueScript
      .split('\n')
      .map((l) => l.trim())
      .filter(Boolean)
      .map((l) => {
        const idx = l.indexOf(':');
        if (idx > 0 && idx < 28) {
          return { speaker: l.slice(0, idx).trim(), text: l.slice(idx + 1).trim(), pauseAfterSec: 0.25 };
        }
        return { speaker: 'Narrator', text: l, pauseAfterSec: 0.25 };
      })
      .filter((l) => l.text.length > 0);
    if (lines.length === 0) return;
    setBusy(true);
    setNotice(null);
    try {
      const res = await engineApi.generateDialogueTts({
        projectId: project.id,
        lines,
        timelineStartUs: playbackClock.getTimeUs(),
        insertCaptions: true,
      });
      useEditorStore.setState({ project: res.project, history: res.history });
      setStatusMessage(`Đã dựng hội thoại đa nhân vật (${res.lineCount} lượt + phụ đề)!`);
    } catch (err) {
      setNotice(err instanceof Error ? err.message : String(err));
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="v7-modal-backdrop" onClick={onClose}>
      <div
        className="liquid-glass-modal"
        onClick={(e) => e.stopPropagation()}
        style={{ width: 'min(900px, 95vw)', height: 'min(670px, 90vh)', padding: 20, display: 'flex', flexDirection: 'column', gap: 12 }}
      >
        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
            <Cpu size={18} style={{ color: 'var(--cyan)' }} />
            <div>
              <div style={{ fontSize: 15, fontWeight: 700 }}>Local AI Suite v11 (ONNX CoreML · Auto-Film Dub · Hardsub OCR · Stems)</div>
              <div style={{ fontSize: 11, color: 'var(--text-secondary)' }}>
                Chạy cục bộ trên Apple Silicon CoreML &amp; Vision Framework · Không tốn API credit
              </div>
            </div>
          </div>
          <button className="glass-btn" onClick={onClose}>
            <X size={14} />
          </button>
        </div>

        <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
          <button className={`glass-btn ${tab === 'models' ? 'glass-btn-active' : ''}`} onClick={() => setTab('models')}>
            <Download size={13} /> ONNX Models ({modelsData?.models.filter((m) => m.installed).length ?? 0}/{modelsData?.models.length ?? 5})
          </button>
          <button className={`glass-btn ${tab === 'dub' ? 'glass-btn-active' : ''}`} onClick={() => setTab('dub')}>
            <Film size={13} /> Auto-Film Dubbing &amp; Stems
          </button>
          <button className={`glass-btn ${tab === 'ocr' ? 'glass-btn-active' : ''}`} onClick={() => setTab('ocr')}>
            <ScanText size={13} /> Hardsub Subtitle OCR
          </button>
          <button className={`glass-btn ${tab === 'tts' ? 'glass-btn-active' : ''}`} onClick={() => setTab('tts')}>
            <Mic size={13} /> Offline TTS &amp; Hội Thoại Đa Nhân Vật
          </button>
        </div>

        <div style={{ flex: 1, minHeight: 0, overflowY: 'auto', display: 'flex', flexDirection: 'column', gap: 10 }}>
          {tab === 'models' && (
            <>
              <div style={{ fontSize: 11, color: 'var(--text-secondary)' }}>
                Thư mục model: <span className="mono">{modelsData?.modelsDir ?? '~/.t-capcut/models'}</span>
              </div>
              {(modelsData?.models ?? []).map((m) => (
                <div
                  key={m.id}
                  style={{
                    padding: 12,
                    borderRadius: 12,
                    background: 'var(--raised)',
                    border: '1px solid var(--line)',
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'space-between',
                    gap: 12,
                  }}
                >
                  <div style={{ minWidth: 0 }}>
                    <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                      <span style={{ fontSize: 12.5, fontWeight: 700 }}>{m.name}</span>
                      <span className="v7-badge mono" style={{ fontSize: 9.5 }}>{m.runtime}</span>
                      <span className="mono" style={{ fontSize: 10, color: 'var(--text-secondary)' }}>{m.sizeMb} MB</span>
                    </div>
                    <div style={{ fontSize: 11, color: 'var(--text-secondary)', marginTop: 3 }}>{m.description}</div>
                  </div>
                  {m.installed ? (
                    <span style={{ display: 'flex', alignItems: 'center', gap: 4, fontSize: 11, color: 'var(--green)', fontWeight: 600 }}>
                      <CheckCircle2 size={14} /> Đã cài
                    </span>
                  ) : (
                    <button
                      className="glass-btn glass-btn-primary"
                      style={{ fontSize: 11, whiteSpace: 'nowrap' }}
                      disabled={downloadingId !== null}
                      onClick={() => void handleDownloadModel(m.id)}
                    >
                      <Download size={12} /> {downloadingId === m.id ? 'Đang tải...' : 'Tải ONNX'}
                    </button>
                  )}
                </div>
              ))}
            </>
          )}

          {tab === 'dub' && (
            <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
              <div style={{ padding: 12, borderRadius: 12, background: 'var(--raised)', border: '1px solid var(--line)', display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
                <div>
                  <div style={{ fontSize: 12.5, fontWeight: 700, display: 'flex', alignItems: 'center', gap: 6 }}>
                    <AudioLines size={14} style={{ color: 'var(--cyan)' }} /> Tách Vocal / BGM Stems nhanh
                  </div>
                  <div style={{ fontSize: 11, color: 'var(--text-secondary)' }}>
                    Tách giọng nói và nhạc nền từ clip đang chọn ({activeVideoClip?.name ?? 'Chưa chọn video'})
                  </div>
                </div>
                <button className="glass-btn" disabled={busy || !activeVideoClip} onClick={() => void handleSeparateStems()}>
                  {busy ? 'Đang tách...' : 'Tách Stems → Timeline'}
                </button>
              </div>

              <div style={{ padding: 12, borderRadius: 12, background: 'var(--raised)', border: '1px solid var(--line)', display: 'flex', flexDirection: 'column', gap: 8 }}>
                <div style={{ fontSize: 12.5, fontWeight: 700, display: 'flex', alignItems: 'center', gap: 6 }}>
                  <Languages size={14} style={{ color: 'var(--green)' }} /> Auto-Film Dubbing Pipeline (1-Click Review Phim / Thuyết Minh)
                </div>
                <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr 1fr', gap: 8 }}>
                  <label style={{ fontSize: 11 }}>
                    Nguồn lời thoại
                    <select className="glass-select" value={dubMode} onChange={(e) => setDubMode(e.target.value as typeof dubMode)}>
                      <option value="auto">Tự động (Script → OCR → ASR)</option>
                      <option value="script">Kịch bản nhập tay</option>
                      <option value="ocr">Quét Hardsub OCR</option>
                      <option value="asr">Nhận diện giọng nói ASR</option>
                    </select>
                  </label>
                  <label style={{ fontSize: 11 }}>
                    Giọng thuyết minh
                    <input className="glass-input" value={dubVoice} onChange={(e) => setDubVoice(e.target.value)} />
                  </label>
                  <label style={{ fontSize: 11 }}>
                    Hạ nhạc nền BGM ({dubDuckDb} dB)
                    <input type="range" className="glass-slider" min={-24} max={-4} step={1} value={dubDuckDb} onChange={(e) => setDubDuckDb(Number(e.target.value))} />
                  </label>
                </div>
                <textarea
                  className="glass-input"
                  rows={5}
                  placeholder="Dán kịch bản thuyết minh (mỗi dòng là 1 đoạn; để trống nếu dùng OCR/ASR tự động)..."
                  value={dubScript}
                  onChange={(e) => setDubScript(e.target.value)}
                />
                <label style={{ display: 'flex', alignItems: 'center', gap: 6, fontSize: 11.5 }}>
                  <input type="checkbox" checked={dubCaptions} onChange={(e) => setDubCaptions(e.target.checked)} />
                  Tự động chèn phụ đề đồng bộ theo giọng thuyết minh
                </label>
                <button className="glass-btn glass-btn-primary" disabled={busy || !project} onClick={() => void handleAutoFilmDub()}>
                  <Sparkles size={13} /> {busy ? 'Đang tách stem & lồng tiếng...' : 'Chạy Auto-Film Dubbing'}
                </button>
              </div>
            </div>
          )}

          {tab === 'ocr' && (
            <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
              <div style={{ display: 'flex', gap: 8, alignItems: 'center', flexWrap: 'wrap' }}>
                <select className="glass-select" style={{ width: 150 }} value={ocrRegion} onChange={(e) => setOcrRegion(e.target.value as typeof ocrRegion)}>
                  <option value="bottom">Vùng dưới (Sub chuẩn)</option>
                  <option value="top">Vùng trên (Top Hook)</option>
                  <option value="full">Toàn khung hình</option>
                </select>
                <label style={{ fontSize: 11, display: 'flex', alignItems: 'center', gap: 5 }}>
                  Tần suất quét:
                  <input type="number" className="glass-input" style={{ width: 58 }} min={0.5} max={5} step={0.5} value={ocrFps} onChange={(e) => setOcrFps(Number(e.target.value) || 2)} />
                  fps
                </label>
                <button className="glass-btn" disabled={busy || !activeVideoClip} onClick={() => void handleRunOcr(false)}>
                  Quét thử (Chỉ xem)
                </button>
                <button className="glass-btn glass-btn-primary" disabled={busy || !activeVideoClip} onClick={() => void handleRunOcr(true)}>
                  <ScanText size={13} /> {busy ? 'Đang quét Apple Vision OCR...' : 'Quét & Chèn Text Clips'}
                </button>
              </div>
              <div style={{ padding: 12, borderRadius: 12, background: 'var(--raised)', border: '1px solid var(--line)', minHeight: 220, display: 'flex', flexDirection: 'column', gap: 6 }}>
                {ocrLines.length === 0 ? (
                  <div style={{ textAlign: 'center', padding: 48, fontSize: 12, color: 'var(--text-secondary)' }}>
                    Nhấn "Quét &amp; Chèn Text Clips" để trích xuất phụ đề đốt cứng (hardsub) trực tiếp bằng Apple Vision.
                  </div>
                ) : (
                  ocrLines.map((ln, idx) => (
                    <div key={idx} style={{ display: 'flex', gap: 10, fontSize: 12, padding: '5px 8px', borderRadius: 8, background: 'rgba(255,255,255,0.03)' }}>
                      <span className="mono" style={{ color: 'var(--cyan)', minWidth: 104 }}>
                        {ln.startSec.toFixed(1)}s → {ln.endSec.toFixed(1)}s
                      </span>
                      <span>{ln.text}</span>
                    </div>
                  ))
                )}
              </div>
            </div>
          )}

          {tab === 'tts' && (
            <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 12 }}>
              <div style={{ padding: 12, borderRadius: 12, background: 'var(--raised)', border: '1px solid var(--line)', display: 'flex', flexDirection: 'column', gap: 8 }}>
                <div style={{ fontSize: 12.5, fontWeight: 700 }}>Offline Local TTS (Đơn giọng)</div>
                <input className="glass-input" placeholder="Tên giọng macOS / Kokoro (vd: Linh, Samantha)..." value={dubVoice} onChange={(e) => setDubVoice(e.target.value)} />
                <textarea className="glass-input" rows={6} value={ttsText} onChange={(e) => setTtsText(e.target.value)} />
                <button className="glass-btn glass-btn-primary" disabled={busy || !project} onClick={() => void handleSingleTts()}>
                  <Mic size={13} /> {busy ? 'Đang tạo giọng...' : 'Tạo giọng & Chèn tại Playhead'}
                </button>
              </div>

              <div style={{ padding: 12, borderRadius: 12, background: 'var(--raised)', border: '1px solid var(--line)', display: 'flex', flexDirection: 'column', gap: 8 }}>
                <div style={{ fontSize: 12.5, fontWeight: 700 }}>Hội Thoại Đa Nhân Vật (Multi-Speaker)</div>
                <div style={{ fontSize: 10.5, color: 'var(--text-secondary)' }}>Định dạng mỗi dòng: <code>TênNhânVật: Nội dung thoại</code></div>
                <textarea className="glass-input" rows={7} value={dialogueScript} onChange={(e) => setDialogueScript(e.target.value)} />
                <button className="glass-btn glass-btn-primary" disabled={busy || !project} onClick={() => void handleDialogueTts()}>
                  <Sparkles size={13} /> {busy ? 'Đang dựng hội thoại...' : 'Tạo Hội Thoại + Phụ Đề'}
                </button>
              </div>
            </div>
          )}
        </div>

        {notice && <div style={{ fontSize: 11.5, color: 'var(--rose)' }}>{notice}</div>}
      </div>
    </div>
  );
};
