// language: TypeScript, file: apps/studio/src/components/VoiceStudioV12Modal.tsx, runtime: React / Vite, target: T-CapCut Studio v12
import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  FileUp,
  Loader2,
  Mic,
  PauseCircle,
  Play,
  Sparkles,
  Square,
  Star,
  Trash2,
  Upload,
  Volume2,
  X,
} from 'lucide-react';
import type { ClonedVoiceRecord, VoiceStudioEngineId, VoiceStudioVoiceItem } from '@t-capcut/schema';
import { assetMediaUrl, engineApi } from '../engine/api';
import { playbackClock } from '../engine/PlaybackClock';
import { useEditorStore } from '../store/useEditorStore';

interface VoiceStudioV12ModalProps {
  open: boolean;
  onClose: () => void;
}

interface EngineInfo {
  id: VoiceStudioEngineId;
  name: string;
  badge: string;
  mode: 'online-free' | 'offline-onnx' | 'offline-native';
  supportsVoiceClone: boolean;
  sampleRateHz: number;
  installed: boolean;
  description: string;
}

export const VoiceStudioV12Modal: React.FC<VoiceStudioV12ModalProps> = ({ open, onClose }) => {
  const project = useEditorStore((s) => s.project);
  const favoritePresetIds = useEditorStore((s) => s.favoritePresetIds);
  const toggleFavoritePreset = useEditorStore((s) => s.toggleFavoritePreset);
  const setStatusMessage = useEditorStore((s) => s.setStatusMessage);
  const setErrorMessage = useEditorStore((s) => s.setErrorMessage);

  const [tab, setTab] = useState<'tts' | 'library' | 'clone'>('tts');
  const [engines, setEngines] = useState<EngineInfo[]>([]);
  const [voices, setVoices] = useState<VoiceStudioVoiceItem[]>([]);
  const [clonedVoices, setClonedVoices] = useState<ClonedVoiceRecord[]>([]);

  // TTS state
  const [engine, setEngine] = useState<VoiceStudioEngineId>('edge-tts');
  const [voiceId, setVoiceId] = useState<string>('vi-VN-HoaiMyNeural');
  const [clonedVoiceId, setClonedVoiceId] = useState<string>('');
  const [scriptText, setScriptText] = useState(
    'Xin chào, chào mừng đến với T-CapCut v12. <break time="0.5s" /> Trải nghiệm phòng thu giọng đọc đa động cơ và nhân bản giọng nói ngay trên máy.'
  );
  const [speed, setSpeed] = useState(1.0);
  const [pitchSemitones, setPitchSemitones] = useState(0);
  const [pauseMs, setPauseMs] = useState(250);
  const [stability, setStability] = useState(0.7);
  const [similarity, setSimilarity] = useState(0.85);
  const [insertCaptions, setInsertCaptions] = useState(true);

  const [generating, setGenerating] = useState(false);
  const [activeReqId, setActiveReqId] = useState<string | null>(null);
  const [previewAudioUrl, setPreviewAudioUrl] = useState<string | null>(null);
  const [lastSummary, setLastSummary] = useState<string | null>(null);

  // Library filter
  const [libSearch, setLibSearch] = useState('');
  const [libLang, setLibLang] = useState<'all' | 'vi' | 'en'>('all');
  const [libOnlyFav, setLibOnlyFav] = useState(false);

  // Voice Clone state
  const [cloneName, setCloneName] = useState('Giọng Cá Nhân');
  const [cloneEngine, setCloneEngine] = useState<'vieneu-v3' | 'audio8-int4'>('vieneu-v3');
  const [cloneLang, setCloneLang] = useState('vi');
  const [cloneRefText, setCloneRefText] = useState('');
  const [cloneDenoise, setCloneDenoise] = useState(true);
  const [cloneAudioB64, setCloneAudioB64] = useState<string>('');
  const [cloneExt, setCloneExt] = useState<string>('.wav');
  const [cloneFileLabel, setCloneFileLabel] = useState<string>('');
  const [cloneBusy, setCloneBusy] = useState(false);
  const [countdown, setCountdown] = useState<number>(0);
  const [recording, setRecording] = useState(false);

  const textareaRef = useRef<HTMLTextAreaElement | null>(null);
  const scriptFileRef = useRef<HTMLInputElement | null>(null);
  const cloneFileRef = useRef<HTMLInputElement | null>(null);
  const mediaRecRef = useRef<MediaRecorder | null>(null);
  const recChunksRef = useRef<Blob[]>([]);

  const loadCatalog = async () => {
    try {
      const res = await engineApi.voiceStudioEngines();
      setEngines(res.engines);
      setVoices(res.voices);
      setClonedVoices(res.clonedVoices);
    } catch (err) {
      setErrorMessage(`Không tải được Voice Studio: ${err instanceof Error ? err.message : String(err)}`);
    }
  };

  useEffect(() => {
    if (open) void loadCatalog();
  }, [open]);

  const filteredEngineVoices = useMemo(
    () => voices.filter((v) => v.engine === engine),
    [voices, engine]
  );

  const libraryVoices = useMemo(() => {
    const q = libSearch.trim().toLowerCase();
    return voices.filter((v) => {
      if (libLang !== 'all' && !v.language.toLowerCase().startsWith(libLang)) return false;
      if (libOnlyFav && !favoritePresetIds.includes(v.id)) return false;
      if (q && !`${v.name} ${v.id} ${v.style} ${v.region ?? ''}`.toLowerCase().includes(q)) return false;
      return true;
    });
  }, [voices, libSearch, libLang, libOnlyFav, favoritePresetIds]);

  if (!open) return null;

  const insertBreakTag = (duration = '0.5s') => {
    const tag = `<break time="${duration}" />`;
    const el = textareaRef.current;
    if (!el) {
      setScriptText((s) => `${s} ${tag}`);
      return;
    }
    const start = el.selectionStart ?? scriptText.length;
    const end = el.selectionEnd ?? scriptText.length;
    const next = `${scriptText.slice(0, start)}${tag}${scriptText.slice(end)}`;
    setScriptText(next);
    requestAnimationFrame(() => {
      el.focus();
      const caret = start + tag.length;
      el.setSelectionRange(caret, caret);
    });
  };

  const handleImportScript = async (file: File) => {
    try {
      const buf = await file.arrayBuffer();
      const bytes = new Uint8Array(buf);
      let bin = '';
      for (let i = 0; i < bytes.length; i++) bin += String.fromCharCode(bytes[i]!);
      const res = await engineApi.voiceStudioImportScript({
        filename: file.name,
        contentBase64: btoa(bin),
      });
      setScriptText(res.text);
      setStatusMessage(`Đã nhập kịch bản "${file.name}" (${res.segments.length} đoạn).`);
    } catch (err) {
      setErrorMessage(`Lỗi nhập kịch bản: ${err instanceof Error ? err.message : String(err)}`);
    }
  };

  const handleGenerate = async (insertIntoTimeline: boolean) => {
    if (!scriptText.trim() || generating) return;
    const reqId = `vs_${Date.now()}`;
    setGenerating(true);
    setActiveReqId(reqId);
    setLastSummary(null);
    try {
      const res = await engineApi.voiceStudioGenerate({
        requestId: reqId,
        text: scriptText,
        engine: clonedVoiceId ? (clonedVoices.find((c) => c.id === clonedVoiceId)?.engine ?? engine) : engine,
        voiceId: clonedVoiceId ? undefined : voiceId,
        clonedVoiceId: clonedVoiceId || undefined,
        language: voiceId.toLowerCase().startsWith('en') ? 'en' : 'vi',
        speed,
        pitchSemitones,
        pauseMs,
        stability,
        similarity,
        projectId: insertIntoTimeline ? project?.id : undefined,
        insertAtSec: playbackClock.getTimeUs() / 1_000_000,
        insertCaptions,
      });
      setPreviewAudioUrl(assetMediaUrl(res.assetId, 'source'));
      setLastSummary(
        `Hoàn tất (${res.engineUsed} · ${res.voiceUsed}) · ${res.durationSec.toFixed(1)}s · ${res.partCount} đoạn`
      );
      if (res.project && res.history) {
        useEditorStore.setState({
          project: res.project,
          history: res.history,
          statusMessage: `Voice Studio: đã chèn giọng "${res.voiceUsed}" (${res.durationSec.toFixed(1)}s) vào Timeline!`,
        });
      }
    } catch (err) {
      setErrorMessage(`Lỗi tạo giọng đọc: ${err instanceof Error ? err.message : String(err)}`);
    } finally {
      setGenerating(false);
      setActiveReqId(null);
    }
  };

  const handleCancelGenerate = async () => {
    if (!activeReqId) return;
    await engineApi.voiceStudioCancel(activeReqId).catch(() => {});
    setGenerating(false);
    setActiveReqId(null);
    setStatusMessage('Đã hủy tạo giọng đọc ngay lập tức.');
  };

  const handleCloneFileUpload = async (file: File) => {
    const buf = await file.arrayBuffer();
    const bytes = new Uint8Array(buf);
    let bin = '';
    for (let i = 0; i < bytes.length; i++) bin += String.fromCharCode(bytes[i]!);
    setCloneAudioB64(btoa(bin));
    const extMatch = file.name.match(/\.[a-z0-9]+$/i);
    setCloneExt(extMatch ? extMatch[0] : '.wav');
    setCloneFileLabel(`${file.name} (${Math.round(file.size / 1024)} KB)`);
  };

  const startMicRecordWithCountdown = async () => {
    if (recording || countdown > 0) return;
    setCountdown(3);
    for (const n of [3, 2, 1]) {
      setCountdown(n);
      await new Promise((r) => setTimeout(r, 750));
    }
    setCountdown(0);
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      const rec = new MediaRecorder(stream);
      recChunksRef.current = [];
      rec.ondataavailable = (ev) => {
        if (ev.data.size > 0) recChunksRef.current.push(ev.data);
      };
      rec.onstop = async () => {
        stream.getTracks().forEach((t) => t.stop());
        const blob = new Blob(recChunksRef.current, { type: rec.mimeType || 'audio/webm' });
        const buf = await blob.arrayBuffer();
        const bytes = new Uint8Array(buf);
        let bin = '';
        for (let i = 0; i < bytes.length; i++) bin += String.fromCharCode(bytes[i]!);
        setCloneAudioB64(btoa(bin));
        setCloneExt('.webm');
        setCloneFileLabel(`Bản thu Mic (${Math.round(blob.size / 1024)} KB)`);
        setRecording(false);
      };
      mediaRecRef.current = rec;
      rec.start();
      setRecording(true);
    } catch (err) {
      setErrorMessage(`Không mở được Microphone: ${err instanceof Error ? err.message : String(err)}`);
    }
  };

  const stopMicRecord = () => {
    mediaRecRef.current?.stop();
  };

  const handleCreateClonedVoice = async () => {
    if (!cloneAudioB64 || !cloneName.trim() || cloneBusy) return;
    setCloneBusy(true);
    try {
      const res = await engineApi.createClonedVoice({
        name: cloneName.trim(),
        engine: cloneEngine,
        language: cloneLang,
        audioBase64: cloneAudioB64,
        ext: cloneExt,
        denoise: cloneDenoise,
        referenceText: cloneRefText.trim() || undefined,
      });
      setClonedVoices((prev) => [res.voice, ...prev]);
      setClonedVoiceId(res.voice.id);
      setCloneAudioB64('');
      setCloneFileLabel('');
      setStatusMessage(`Đã nhân bản giọng "${res.voice.name}" (${res.voice.durationSec.toFixed(1)}s)!`);
      setTab('tts');
    } catch (err) {
      setErrorMessage(`Lỗi nhân bản giọng: ${err instanceof Error ? err.message : String(err)}`);
    } finally {
      setCloneBusy(false);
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
          width: 'min(1040px, 95vw)',
          height: 'min(780px, 90vh)',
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
            <Volume2 size={16} style={{ color: 'var(--cyan)' }} />
            <div>
              <div style={{ fontSize: 14.5, fontWeight: 700 }}>
                Voice Studio Pro v12 · Zero-Shot Voice Cloning (VieNeu v3 · Audio8 INT4 · Edge Neural)
              </div>
              <div style={{ fontSize: 11, color: 'var(--muted)' }}>
                {voices.length} giọng đọc chuẩn + {clonedVoices.length} giọng nhân bản · Hỗ trợ thẻ ngắt nhịp &lt;break time="0.5s" /&gt; (⌘E)
              </div>
            </div>
          </div>
          <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
            {(
              [
                { id: 'tts', label: 'TTS Studio' },
                { id: 'library', label: `Kho Giọng (${voices.length})` },
                { id: 'clone', label: `Nhân Bản Giọng (${clonedVoices.length})` },
              ] as const
            ).map((t) => (
              <button
                key={t.id}
                className={`glass-btn ${tab === t.id ? 'glass-btn-active' : ''}`}
                style={{ fontSize: 11, padding: '5px 10px' }}
                onClick={() => setTab(t.id)}
              >
                {t.label}
              </button>
            ))}
            <button className="glass-btn" onClick={onClose}>
              <X size={14} />
            </button>
          </div>
        </div>

        {/* Body */}
        <div className="glass-scroll" style={{ flex: 1, overflowY: 'auto', padding: 14 }}>
          {tab === 'tts' && (
            <div style={{ display: 'grid', gridTemplateColumns: '1fr 310px', gap: 14 }}>
              {/* Left: Script Editor + Engine Cards */}
              <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
                <div style={{ display: 'grid', gridTemplateColumns: 'repeat(4, 1fr)', gap: 6 }}>
                  {engines.slice(0, 4).map((eng) => {
                    const active = engine === eng.id && !clonedVoiceId;
                    return (
                      <button
                        key={eng.id}
                        className={`glass-btn ${active ? 'glass-btn-active' : ''}`}
                        style={{
                          flexDirection: 'column',
                          alignItems: 'flex-start',
                          gap: 2,
                          padding: '8px 9px',
                          textAlign: 'left',
                        }}
                        onClick={() => {
                          setEngine(eng.id);
                          setClonedVoiceId('');
                          const first = voices.find((v) => v.engine === eng.id);
                          if (first) setVoiceId(first.id);
                        }}
                      >
                        <div style={{ fontSize: 11.5, fontWeight: 700 }}>{eng.name}</div>
                        <div style={{ fontSize: 9.5, color: 'var(--muted)' }}>
                          {eng.badge}
                        </div>
                      </button>
                    );
                  })}
                </div>

                {/* Script toolbar */}
                <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 6, flexWrap: 'wrap' }}>
                  <div style={{ display: 'flex', gap: 5 }}>
                    <button className="glass-btn" style={{ fontSize: 10.5 }} onClick={() => insertBreakTag('0.3s')}>
                      <PauseCircle size={11} /> + Ngắt 0.3s
                    </button>
                    <button className="glass-btn" style={{ fontSize: 10.5 }} onClick={() => insertBreakTag('0.5s')}>
                      <PauseCircle size={11} /> + Ngắt 0.5s (⌘E)
                    </button>
                    <button className="glass-btn" style={{ fontSize: 10.5 }} onClick={() => insertBreakTag('1.0s')}>
                      <PauseCircle size={11} /> + Ngắt 1.0s
                    </button>
                  </div>
                  <div>
                    <input
                      ref={scriptFileRef}
                      type="file"
                      accept=".txt,.srt,.zip"
                      style={{ display: 'none' }}
                      onChange={(e) => {
                        const f = e.target.files?.[0];
                        if (f) void handleImportScript(f);
                        e.target.value = '';
                      }}
                    />
                    <button className="glass-btn" style={{ fontSize: 10.5 }} onClick={() => scriptFileRef.current?.click()}>
                      <FileUp size={12} /> Nhập .TXT / .SRT / .ZIP
                    </button>
                  </div>
                </div>

                <textarea
                  ref={textareaRef}
                  className="glass-input"
                  rows={11}
                  style={{ width: '100%', fontSize: 12.5, lineHeight: 1.55, resize: 'vertical' }}
                  value={scriptText}
                  onChange={(e) => setScriptText(e.target.value)}
                  onKeyDown={(e) => {
                    if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'e') {
                      e.preventDefault();
                      insertBreakTag('0.5s');
                    }
                  }}
                  placeholder='Nhập kịch bản lời bình... Nhấn ⌘E để chèn thẻ <break time="0.5s" />'
                />

                {previewAudioUrl && (
                  <div className="v7-card" style={{ padding: 10, display: 'flex', flexDirection: 'column', gap: 6 }}>
                    <div style={{ fontSize: 11, color: 'var(--green)', fontWeight: 600 }}>{lastSummary}</div>
                    <audio controls src={previewAudioUrl} style={{ width: '100%', height: 36 }} />
                  </div>
                )}

                <div style={{ display: 'flex', gap: 8 }}>
                  {!generating ? (
                    <>
                      <button
                        className="glass-btn"
                        style={{ flex: 1, justifyContent: 'center' }}
                        onClick={() => void handleGenerate(false)}
                      >
                        <Play size={13} /> Tạo Nghe Thử
                      </button>
                      <button
                        className="glass-btn glass-btn-primary"
                        style={{ flex: 2, justifyContent: 'center' }}
                        disabled={!project}
                        onClick={() => void handleGenerate(true)}
                      >
                        <Sparkles size={13} /> Tạo Giọng &amp; Chèn Vào Timeline
                      </button>
                    </>
                  ) : (
                    <button
                      className="glass-btn"
                      style={{ flex: 1, justifyContent: 'center', borderColor: 'var(--rose)', color: 'var(--rose)' }}
                      onClick={() => void handleCancelGenerate()}
                    >
                      <Loader2 size={13} className="spin" /> Đang tổng hợp... (Bấm để Hủy Ngay)
                    </button>
                  )}
                </div>
              </div>

              {/* Right: Voice & DSP Pacing Controls */}
              <div className="v7-card" style={{ padding: 12, display: 'flex', flexDirection: 'column', gap: 10 }}>
                <div>
                  <div style={{ fontSize: 11, fontWeight: 650, marginBottom: 4 }}>Giọng Đọc ({engine})</div>
                  <select
                    className="glass-select"
                    style={{ width: '100%', fontSize: 11.5 }}
                    value={clonedVoiceId ? '' : voiceId}
                    onChange={(e) => {
                      setClonedVoiceId('');
                      setVoiceId(e.target.value);
                    }}
                  >
                    {filteredEngineVoices.map((v) => (
                      <option key={v.id} value={v.id}>
                        {v.name} ({v.region || v.language} · {v.style})
                      </option>
                    ))}
                  </select>
                </div>

                {clonedVoices.length > 0 && (
                  <div>
                    <div style={{ fontSize: 11, fontWeight: 650, marginBottom: 4, color: 'var(--amber)' }}>
                      Hoặc dùng Giọng Nhân Bản (Clone)
                    </div>
                    <select
                      className="glass-select"
                      style={{ width: '100%', fontSize: 11.5 }}
                      value={clonedVoiceId}
                      onChange={(e) => setClonedVoiceId(e.target.value)}
                    >
                      <option value="">-- Không dùng giọng clone --</option>
                      {clonedVoices.map((cv) => (
                        <option key={cv.id} value={cv.id}>
                          ★ {cv.name} ({cv.engine} · {cv.durationSec.toFixed(1)}s)
                        </option>
                      ))}
                    </select>
                  </div>
                )}

                <div>
                  <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: 11 }}>
                    <span>Tốc độ đọc (Speed)</span>
                    <span className="mono">{speed.toFixed(2)}x</span>
                  </div>
                  <input type="range" className="glass-slider" min={0.6} max={1.8} step={0.05} value={speed} onChange={(e) => setSpeed(Number(e.target.value))} />
                </div>

                <div>
                  <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: 11 }}>
                    <span>Cao độ (Pitch)</span>
                    <span className="mono">{pitchSemitones > 0 ? `+${pitchSemitones}` : pitchSemitones} st</span>
                  </div>
                  <input type="range" className="glass-slider" min={-6} max={6} step={0.5} value={pitchSemitones} onChange={(e) => setPitchSemitones(Number(e.target.value))} />
                </div>

                <div>
                  <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: 11 }}>
                    <span>Khoảng nghỉ giữa câu (pauseMs)</span>
                    <span className="mono">{pauseMs} ms</span>
                  </div>
                  <input type="range" className="glass-slider" min={0} max={1200} step={50} value={pauseMs} onChange={(e) => setPauseMs(Number(e.target.value))} />
                </div>

                <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 8 }}>
                  <div>
                    <div style={{ fontSize: 10 }}>Stability ({stability.toFixed(2)})</div>
                    <input type="range" className="glass-slider" min={0} max={1} step={0.05} value={stability} onChange={(e) => setStability(Number(e.target.value))} />
                  </div>
                  <div>
                    <div style={{ fontSize: 10 }}>Similarity ({similarity.toFixed(2)})</div>
                    <input type="range" className="glass-slider" min={0} max={1} step={0.05} value={similarity} onChange={(e) => setSimilarity(Number(e.target.value))} />
                  </div>
                </div>

                <label style={{ display: 'flex', alignItems: 'center', gap: 6, fontSize: 11.5 }}>
                  <input type="checkbox" checked={insertCaptions} onChange={(e) => setInsertCaptions(e.target.checked)} />
                  Tự động tạo phụ đề khớp lời thoại
                </label>
              </div>
            </div>
          )}

          {tab === 'library' && (
            <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
              <div style={{ display: 'flex', gap: 8, alignItems: 'center' }}>
                <input
                  className="glass-input"
                  style={{ flex: 1, fontSize: 12 }}
                  placeholder="Tìm giọng theo tên, vùng miền (Bắc/Trung/Nam), phong cách..."
                  value={libSearch}
                  onChange={(e) => setLibSearch(e.target.value)}
                />
                {(['all', 'vi', 'en'] as const).map((lg) => (
                  <button
                    key={lg}
                    className={`glass-btn ${libLang === lg ? 'glass-btn-active' : ''}`}
                    style={{ fontSize: 11 }}
                    onClick={() => setLibLang(lg)}
                  >
                    {lg === 'all' ? 'Tất cả' : lg.toUpperCase()}
                  </button>
                ))}
                <button
                  className={`glass-btn ${libOnlyFav ? 'glass-btn-active' : ''}`}
                  style={{ fontSize: 11 }}
                  onClick={() => setLibOnlyFav((v) => !v)}
                >
                  <Star size={12} style={{ color: 'var(--amber)' }} /> Yêu Thích
                </button>
              </div>

              <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(230px, 1fr))', gap: 8 }}>
                {libraryVoices.map((v) => {
                  const fav = favoritePresetIds.includes(v.id);
                  return (
                    <div
                      key={v.id}
                      className="v7-card"
                      style={{ padding: 10, display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 8 }}
                    >
                      <div
                        style={{ minWidth: 0, cursor: 'pointer', flex: 1 }}
                        onClick={() => {
                          setEngine(v.engine);
                          setVoiceId(v.id);
                          setClonedVoiceId('');
                          setTab('tts');
                        }}
                      >
                        <div style={{ fontSize: 12, fontWeight: 650, whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>
                          {v.name}
                        </div>
                        <div style={{ fontSize: 10, color: 'var(--muted)' }}>
                          {v.engine} · {v.region || v.language} · {v.style}
                        </div>
                      </div>
                      <button
                        className="glass-btn"
                        style={{ padding: '4px 6px' }}
                        title="Đánh dấu Yêu thích (★)"
                        onClick={() => toggleFavoritePreset(v.id, 'voices', v.name)}
                      >
                        <Star size={12} fill={fav ? '#fbbf24' : 'none'} color={fav ? '#fbbf24' : 'currentColor'} />
                      </button>
                    </div>
                  );
                })}
              </div>
            </div>
          )}

          {tab === 'clone' && (
            <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 14 }}>
              <div className="v7-card" style={{ padding: 12, display: 'flex', flexDirection: 'column', gap: 10 }}>
                <div style={{ fontSize: 13, fontWeight: 700 }}>Tạo Hồ Sơ Nhân Bản Giọng (3–30 giây)</div>
                <input
                  className="glass-input"
                  value={cloneName}
                  onChange={(e) => setCloneName(e.target.value)}
                  placeholder="Tên giọng nhân bản..."
                />
                <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 8 }}>
                  <select
                    className="glass-select"
                    value={cloneEngine}
                    onChange={(e) => setCloneEngine(e.target.value as 'vieneu-v3' | 'audio8-int4')}
                  >
                    <option value="vieneu-v3">VieNeu-TTS v3 (Tiếng Việt 3–8s)</option>
                    <option value="audio8-int4">Audio8 INT4 (Đa ngữ 3–30s)</option>
                  </select>
                  <select className="glass-select" value={cloneLang} onChange={(e) => setCloneLang(e.target.value)}>
                    <option value="vi">Tiếng Việt (vi)</option>
                    <option value="en">English (en)</option>
                    <option value="ja">日本語 (ja)</option>
                    <option value="ko">한국어 (ko)</option>
                    <option value="zh">中文 (zh)</option>
                  </select>
                </div>

                <div style={{ display: 'flex', gap: 8 }}>
                  <input
                    ref={cloneFileRef}
                    type="file"
                    accept="audio/*"
                    style={{ display: 'none' }}
                    onChange={(e) => {
                      const f = e.target.files?.[0];
                      if (f) void handleCloneFileUpload(f);
                      e.target.value = '';
                    }}
                  />
                  <button className="glass-btn" style={{ flex: 1, justifyContent: 'center' }} onClick={() => cloneFileRef.current?.click()}>
                    <Upload size={13} /> Tải File Mẫu (.wav/.mp3)
                  </button>
                  {!recording ? (
                    <button
                      className="glass-btn"
                      style={{ flex: 1, justifyContent: 'center' }}
                      disabled={countdown > 0}
                      onClick={() => void startMicRecordWithCountdown()}
                    >
                      <Mic size={13} style={{ color: 'var(--rose)' }} />
                      {countdown > 0 ? `Chuẩn bị ${countdown}...` : 'Thu Mic (Đếm Ngược 3s)'}
                    </button>
                  ) : (
                    <button
                      className="glass-btn"
                      style={{ flex: 1, justifyContent: 'center', borderColor: 'var(--rose)', color: 'var(--rose)' }}
                      onClick={stopMicRecord}
                    >
                      <Square size={12} /> Dừng Thu Âm
                    </button>
                  )}
                </div>

                {cloneFileLabel && (
                  <div className="mono" style={{ fontSize: 10.5, color: 'var(--green)' }}>
                    Mẫu đã nạp: {cloneFileLabel}
                  </div>
                )}

                <textarea
                  className="glass-input"
                  rows={3}
                  value={cloneRefText}
                  onChange={(e) => setCloneRefText(e.target.value)}
                  placeholder="Lời mẫu trong file thu (tùy chọn — bỏ trống engine sẽ tự nhận dạng)..."
                />

                <label style={{ display: 'flex', alignItems: 'center', gap: 6, fontSize: 11.5 }}>
                  <input type="checkbox" checked={cloneDenoise} onChange={(e) => setCloneDenoise(e.target.checked)} />
                  Tự động khử nhiễu nền (Denoise) &amp; chuẩn hóa 24kHz Mono
                </label>

                <button
                  className="glass-btn glass-btn-primary"
                  style={{ justifyContent: 'center' }}
                  disabled={!cloneAudioB64 || cloneBusy}
                  onClick={() => void handleCreateClonedVoice()}
                >
                  {cloneBusy ? <Loader2 size={13} className="spin" /> : <Sparkles size={13} />}
                  Lưu Hồ Sơ Giọng Nhân Bản
                </button>
              </div>

              <div className="v7-card" style={{ padding: 12, display: 'flex', flexDirection: 'column', gap: 8 }}>
                <div style={{ fontSize: 13, fontWeight: 700 }}>Hồ Sơ Giọng Đã Nhân Bản ({clonedVoices.length})</div>
                {clonedVoices.length === 0 ? (
                  <div style={{ fontSize: 11.5, color: 'var(--muted)' }}>
                    Chưa có giọng clone nào. Tải mẫu giọng 3–8 giây hoặc thu trực tiếp bằng Mic ở cột trái.
                  </div>
                ) : (
                  clonedVoices.map((cv) => (
                    <div
                      key={cv.id}
                      style={{
                        padding: 8,
                        borderRadius: 10,
                        background: 'var(--raised)',
                        border: '1px solid var(--line)',
                        display: 'flex',
                        justifyContent: 'space-between',
                        alignItems: 'center',
                        gap: 8,
                      }}
                    >
                      <div style={{ minWidth: 0 }}>
                        <div style={{ fontSize: 12, fontWeight: 650 }}>{cv.name}</div>
                        <div className="mono" style={{ fontSize: 10, color: 'var(--muted)' }}>
                          {cv.engine} · {cv.language} · {cv.durationSec.toFixed(1)}s {cv.denoised ? '· denoised' : ''}
                        </div>
                      </div>
                      <div style={{ display: 'flex', gap: 5 }}>
                        <button
                          className="glass-btn glass-btn-primary"
                          style={{ fontSize: 10.5, padding: '4px 8px' }}
                          onClick={() => {
                            setClonedVoiceId(cv.id);
                            setTab('tts');
                          }}
                        >
                          Dùng
                        </button>
                        <button
                          className="glass-btn"
                          style={{ padding: '4px 6px' }}
                          onClick={async () => {
                            await engineApi.deleteClonedVoice(cv.id);
                            setClonedVoices((prev) => prev.filter((x) => x.id !== cv.id));
                            if (clonedVoiceId === cv.id) setClonedVoiceId('');
                          }}
                        >
                          <Trash2 size={12} />
                        </button>
                      </div>
                    </div>
                  ))
                )}
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
