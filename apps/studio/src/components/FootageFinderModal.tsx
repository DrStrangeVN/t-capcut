// language: TypeScript, file: apps/studio/src/components/FootageFinderModal.tsx, runtime: React / Vite, target: T-CapCut Studio v12
import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  Archive,
  ChevronLeft,
  ChevronRight,
  Download,
  Film,
  Flame,
  Loader2,
  Plus,
  Scissors,
  Search,
  Trash2,
  X,
} from 'lucide-react';
import type {
  FootageCutJobRecord,
  FootageCutRange,
  FootageFormatItem,
  FootageHeatmapData,
  FootageSearchResult,
} from '@t-capcut/schema';
import { engineApi } from '../engine/api';
import { useEditorStore } from '../store/useEditorStore';

interface FootageFinderModalProps {
  open: boolean;
  onClose: () => void;
}

function fmtSec(sec: number): string {
  const s = Math.max(0, Math.floor(sec));
  const m = Math.floor(s / 60);
  const r = s % 60;
  return `${String(m).padStart(2, '0')}:${String(r).padStart(2, '0')}`;
}

export const FootageFinderModal: React.FC<FootageFinderModalProps> = ({ open, onClose }) => {
  const project = useEditorStore((s) => s.project);
  const setStatusMessage = useEditorStore((s) => s.setStatusMessage);
  const setErrorMessage = useEditorStore((s) => s.setErrorMessage);
  const refreshProjectsList = useEditorStore((s) => s.refreshProjectsList);

  const [query, setQuery] = useState('');
  const [filter, setFilter] = useState<'all' | 'short' | 'long'>('all');
  const [page, setPage] = useState(1);
  const [hasMore, setHasMore] = useState(false);
  const [searching, setSearching] = useState(false);
  const [results, setResults] = useState<FootageSearchResult[]>([]);

  const [selectedVideo, setSelectedVideo] = useState<FootageSearchResult | null>(null);
  const [directUrl, setDirectUrl] = useState('');
  const [heatmap, setHeatmap] = useState<FootageHeatmapData | null>(null);
  const [loadingHeat, setLoadingHeat] = useState(false);
  const [formats, setFormats] = useState<FootageFormatItem[]>([]);
  const [qualityHeight, setQualityHeight] = useState<number>(1080);

  const [ranges, setRanges] = useState<FootageCutRange[]>([]);
  const [newStart, setNewStart] = useState(0);
  const [newEnd, setNewEnd] = useState(10);
  const [newLabel, setNewLabel] = useState('Highlight');

  const [job, setJob] = useState<FootageCutJobRecord | null>(null);
  const [previewCutId, setPreviewCutId] = useState<string | null>(null);
  const [addingMode, setAddingMode] = useState<'append' | 'new_project' | null>(null);
  const unsubRef = useRef<(() => void) | null>(null);

  useEffect(() => {
    return () => {
      unsubRef.current?.();
      unsubRef.current = null;
    };
  }, []);

  const activeUrl = useMemo(() => selectedVideo?.url || directUrl.trim(), [selectedVideo, directUrl]);
  const activeTitle = useMemo(() => selectedVideo?.title || heatmap?.title || 'YouTube Footage', [selectedVideo, heatmap]);

  if (!open) return null;

  const runSearch = async (nextPage = 1) => {
    const q = query.trim();
    if (!q) return;
    setSearching(true);
    try {
      const res = await engineApi.footageSearch({ query: q, filter, limit: 10, page: nextPage });
      setResults(res.results);
      setPage(res.page);
      setHasMore(res.hasMore ?? res.results.length >= 10);
    } catch (err) {
      setErrorMessage(`Lỗi tìm YouTube Footage: ${err instanceof Error ? err.message : String(err)}`);
    } finally {
      setSearching(false);
    }
  };

  const inspectVideo = async (videoOrUrl: FootageSearchResult | string) => {
    const url = typeof videoOrUrl === 'string' ? videoOrUrl.trim() : videoOrUrl.url;
    if (!url) return;
    if (typeof videoOrUrl !== 'string') {
      setSelectedVideo(videoOrUrl);
      setDirectUrl(videoOrUrl.url);
    } else {
      setSelectedVideo(null);
      setDirectUrl(url);
    }
    setLoadingHeat(true);
    setHeatmap(null);
    setFormats([]);
    setRanges([]);
    setJob(null);
    setPreviewCutId(null);
    try {
      const [hRes, fRes] = await Promise.all([
        engineApi.footageHeatmap(url, false).catch(() => null),
        engineApi.footageFormats(url).catch(() => null),
      ]);
      if (hRes?.heatmap) {
        setHeatmap(hRes.heatmap);
        if (hRes.heatmap.peaks.length > 0) {
          setRanges(
            hRes.heatmap.peaks.slice(0, 3).map((pk, idx) => ({
              id: `pk_${idx}_${Date.now()}`,
              startSec: Number(pk.startSec.toFixed(1)),
              endSec: Number(pk.endSec.toFixed(1)),
              label: pk.label || `Peak ${idx + 1}`,
              qualityHeight,
            }))
          );
        }
      }
      if (fRes?.formats?.length) {
        setFormats(fRes.formats);
        const preferred = fRes.formats.find((f) => f.height === 1080) ?? fRes.formats[0];
        if (preferred?.height) setQualityHeight(preferred.height);
      }
    } finally {
      setLoadingHeat(false);
    }
  };

  const addRange = (startSec: number, endSec: number, label: string) => {
    const s = Math.max(0, Number(startSec));
    const e = Math.max(s + 0.5, Number(endSec));
    setRanges((prev) => [
      ...prev,
      {
        id: `rng_${Date.now()}_${Math.random().toString(36).slice(2, 5)}`,
        startSec: Number(s.toFixed(1)),
        endSec: Number(e.toFixed(1)),
        label: label || `Cut ${prev.length + 1}`,
        qualityHeight,
      },
    ]);
  };

  const startBatchCut = async () => {
    if (!activeUrl || ranges.length === 0) {
      setErrorMessage('Chọn video và thêm ít nhất 1 đoạn cắt trước khi chạy.');
      return;
    }
    unsubRef.current?.();
    try {
      const res = await engineApi.footageStartCut({
        videoUrl: activeUrl,
        videoTitle: activeTitle,
        ranges: ranges.map((r) => ({ ...r, qualityHeight })),
        qualityHeight,
      });
      setJob(res.job);
      unsubRef.current = engineApi.footageSubscribeJobEvents(res.job.id, {
        onProgress: (j) => setJob(j),
        onDone: (j) => {
          setJob(j);
          if (j.cuts[0]) setPreviewCutId(j.cuts[0].cutId);
          setStatusMessage(`Footage Finder: đã cắt xong ${j.cuts.length} đoạn video!`);
        },
        onError: (j) => {
          setJob(j);
          setErrorMessage(`Lỗi cắt Footage: ${j.error || 'Unknown error'}`);
        },
        onCancelled: (j) => {
          setJob(j);
          setStatusMessage('Đã hủy tiến trình cắt Footage.');
        },
      });
    } catch (err) {
      setErrorMessage(`Không thể khởi tạo lệnh cắt: ${err instanceof Error ? err.message : String(err)}`);
    }
  };

  const handleAddToEditor = async (mode: 'append' | 'new_project') => {
    if (!job || job.cuts.length === 0) return;
    setAddingMode(mode);
    try {
      const res = await engineApi.footageAddToEditor({
        jobId: job.id,
        projectId: mode === 'append' ? project?.id : undefined,
        mode,
        projectName: mode === 'new_project' ? activeTitle.slice(0, 48) : undefined,
      });
      useEditorStore.setState({
        project: res.project,
        history: res.history,
        statusMessage: `Đã nạp ${res.addedClipIds.length} đoạn cắt vào ${mode === 'new_project' ? 'dự án mới' : 'Timeline hiện tại'}!`,
      });
      await refreshProjectsList();
      onClose();
    } catch (err) {
      setErrorMessage(`Lỗi nạp vào Timeline: ${err instanceof Error ? err.message : String(err)}`);
    } finally {
      setAddingMode(null);
    }
  };

  const isRunning = job?.status === 'queued' || job?.status === 'running';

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
          width: 'min(1180px, 96vw)',
          height: 'min(820px, 90vh)',
          borderRadius: 16,
          display: 'flex',
          flexDirection: 'column',
          overflow: 'hidden',
        }}
        onClick={(e) => e.stopPropagation()}
      >
        {/* Header */}
        <div
          style={{
            padding: '12px 16px',
            borderBottom: '1px solid var(--line)',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'space-between',
            gap: 12,
          }}
        >
          <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
            <Flame size={16} style={{ color: 'var(--amber)' }} />
            <div>
              <div style={{ fontSize: 14.5, fontWeight: 700 }}>
                YouTube Footage Finder · Heatmap Most-Replayed &amp; Cắt Từng Đoạn
              </div>
              <div style={{ fontSize: 11, color: 'var(--muted)' }}>
                Tìm nguồn nhanh · Bắt đỉnh Viral Heatmap · Tải cắt đúng đoạn cần dùng · Nạp 1-Click vào Timeline
              </div>
            </div>
          </div>
          <button className="glass-btn" onClick={onClose}>
            <X size={14} />
          </button>
        </div>

        {/* Body 2-column */}
        <div style={{ flex: 1, display: 'grid', gridTemplateColumns: '380px 1fr', minHeight: 0 }}>
          {/* Left: Search & URL Input */}
          <div
            style={{
              borderRight: '1px solid var(--line)',
              display: 'flex',
              flexDirection: 'column',
              minHeight: 0,
              padding: 12,
              gap: 8,
            }}
          >
            <div style={{ display: 'flex', gap: 6 }}>
              <input
                className="glass-input"
                style={{ flex: 1, fontSize: 12 }}
                placeholder="Tìm footage YouTube (VD: cyber city night drone 4k)..."
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter') void runSearch(1);
                }}
              />
              <button className="glass-btn glass-btn-primary" disabled={searching} onClick={() => void runSearch(1)}>
                {searching ? <Loader2 size={13} className="spin" /> : <Search size={13} />}
              </button>
            </div>

            <div style={{ display: 'flex', gap: 4 }}>
              {(
                [
                  { id: 'all', label: 'Tất cả' },
                  { id: 'short', label: 'Shorts (<60s)' },
                  { id: 'long', label: 'Video Dài' },
                ] as const
              ).map((f) => (
                <button
                  key={f.id}
                  className={`glass-btn ${filter === f.id ? 'glass-btn-active' : ''}`}
                  style={{ flex: 1, fontSize: 10.5, justifyContent: 'center', padding: '4px 6px' }}
                  onClick={() => setFilter(f.id)}
                >
                  {f.label}
                </button>
              ))}
            </div>

            <div style={{ display: 'flex', gap: 5 }}>
              <input
                className="glass-input mono"
                style={{ flex: 1, fontSize: 10.5 }}
                placeholder="Hoặc dán trực tiếp URL / Video ID YouTube..."
                value={directUrl}
                onChange={(e) => setDirectUrl(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter') void inspectVideo(directUrl);
                }}
              />
              <button className="glass-btn" style={{ fontSize: 11 }} onClick={() => void inspectVideo(directUrl)}>
                Nạp
              </button>
            </div>

            <div className="glass-scroll" style={{ flex: 1, overflowY: 'auto', display: 'flex', flexDirection: 'column', gap: 6 }}>
              {results.length === 0 ? (
                <div style={{ fontSize: 11.5, color: 'var(--muted)', padding: '20px 8px', textAlign: 'center' }}>
                  Nhập từ khóa hoặc dán link YouTube để xem biểu đồ Heatmap Most-Replayed và cắt từng đoạn.
                </div>
              ) : (
                results.map((item) => {
                  const active = selectedVideo?.videoId === item.videoId;
                  return (
                    <div
                      key={item.videoId}
                      onClick={() => void inspectVideo(item)}
                      className="v7-card"
                      style={{
                        padding: 7,
                        display: 'flex',
                        gap: 8,
                        cursor: 'pointer',
                        borderColor: active ? 'var(--accent)' : undefined,
                        background: active ? 'rgba(34,211,238,0.08)' : undefined,
                      }}
                    >
                      <div style={{ position: 'relative', width: 96, height: 56, borderRadius: 6, overflow: 'hidden', flexShrink: 0, background: '#090d14' }}>
                        <img
                          src={item.thumbnailUrl}
                          alt={item.title}
                          style={{ width: '100%', height: '100%', objectFit: 'cover' }}
                        />
                        <span
                          className="mono"
                          style={{
                            position: 'absolute',
                            bottom: 2,
                            right: 3,
                            fontSize: 9,
                            padding: '1px 4px',
                            borderRadius: 4,
                            background: 'rgba(0,0,0,0.78)',
                            color: '#fff',
                          }}
                        >
                          {item.durationLabel}
                        </span>
                      </div>
                      <div style={{ minWidth: 0, flex: 1, display: 'flex', flexDirection: 'column', gap: 2 }}>
                        <div
                          style={{
                            fontSize: 11.5,
                            fontWeight: 600,
                            lineHeight: 1.25,
                            overflow: 'hidden',
                            display: '-webkit-box',
                            WebkitLineClamp: 2,
                            WebkitBoxOrient: 'vertical',
                          }}
                        >
                          {item.title}
                        </div>
                        <div style={{ fontSize: 10, color: 'var(--muted)', whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>
                          {item.channel} {item.viewCountText ? `· ${item.viewCountText}` : ''}
                        </div>
                        {item.publishedText && (
                          <div style={{ fontSize: 9.5, color: 'var(--muted)' }}>{item.publishedText}</div>
                        )}
                      </div>
                    </div>
                  );
                })
              )}
            </div>

            {results.length > 0 && (
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', fontSize: 11 }}>
                <button className="glass-btn" disabled={page <= 1 || searching} onClick={() => void runSearch(page - 1)}>
                  <ChevronLeft size={12} /> Trước
                </button>
                <span className="mono" style={{ color: 'var(--muted)' }}>Trang {page}</span>
                <button className="glass-btn" disabled={!hasMore || searching} onClick={() => void runSearch(page + 1)}>
                  Sau <ChevronRight size={12} />
                </button>
              </div>
            )}
          </div>

          {/* Right: Heatmap + Cut Queue + Preview + Import */}
          <div className="glass-scroll" style={{ padding: 14, overflowY: 'auto', display: 'flex', flexDirection: 'column', gap: 12 }}>
            {!activeUrl ? (
              <div style={{ margin: 'auto', textAlign: 'center', color: 'var(--muted)', fontSize: 12.5 }}>
                <Film size={28} style={{ opacity: 0.45, marginBottom: 8 }} />
                <div>Chọn 1 video từ cột trái hoặc dán URL YouTube để bắt đầu.</div>
              </div>
            ) : (
              <>
                <div className="v7-card" style={{ padding: 10, display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 10 }}>
                  <div style={{ minWidth: 0 }}>
                    <div style={{ fontSize: 13, fontWeight: 700, whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>
                      {activeTitle}
                    </div>
                    <div className="mono" style={{ fontSize: 10, color: 'var(--muted)' }}>{activeUrl}</div>
                  </div>
                  <div style={{ display: 'flex', alignItems: 'center', gap: 6, flexShrink: 0 }}>
                    <span style={{ fontSize: 10.5, color: 'var(--muted)' }}>Chất lượng:</span>
                    <select
                      className="glass-select mono"
                      style={{ fontSize: 11, padding: '4px 7px' }}
                      value={qualityHeight}
                      onChange={(e) => setQualityHeight(Number(e.target.value))}
                    >
                      {(formats.length > 0
                        ? Array.from(new Set(formats.map((f) => f.height).filter((h) => h > 0))).sort((a, b) => b - a)
                        : [2160, 1440, 1080, 720, 480]
                      ).map((h) => (
                        <option key={h} value={h}>
                          {h}p
                        </option>
                      ))}
                    </select>
                  </div>
                </div>

                {/* Most-Replayed Heatmap */}
                <div className="v7-card" style={{ padding: 10, display: 'flex', flexDirection: 'column', gap: 8 }}>
                  <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                    <span style={{ fontSize: 11.5, fontWeight: 650, display: 'flex', alignItems: 'center', gap: 6 }}>
                      <Flame size={13} style={{ color: 'var(--amber)' }} />
                      Biểu đồ Most-Replayed Heatmap
                      {heatmap && (
                        <span className="v7-badge mono" style={{ fontSize: 9.5 }}>
                          {heatmap.source} {heatmap.cached ? '· cached' : ''}
                        </span>
                      )}
                    </span>
                    {loadingHeat && <Loader2 size={13} className="spin" />}
                  </div>

                  {heatmap && heatmap.markers.length > 0 ? (
                    <>
                      <div
                        style={{
                          height: 68,
                          display: 'flex',
                          alignItems: 'flex-end',
                          gap: 1.5,
                          padding: '6px 4px 2px',
                          borderRadius: 8,
                          background: 'rgba(0,0,0,0.28)',
                          border: '1px solid var(--line)',
                        }}
                      >
                        {heatmap.markers.slice(0, 100).map((m, idx) => (
                          <div
                            key={idx}
                            title={`${fmtSec(m.startSec)} – ${fmtSec(m.endSec)} · Heat ${Math.round(m.intensity * 100)}% (Click để thêm đoạn cắt)`}
                            onClick={() => addRange(m.startSec, Math.max(m.endSec, m.startSec + 6), `Heat ${fmtSec(m.startSec)}`)}
                            style={{
                              flex: 1,
                              height: `${Math.max(8, Math.round(m.intensity * 100))}%`,
                              background:
                                m.intensity > 0.72
                                  ? 'var(--amber)'
                                  : m.intensity > 0.45
                                    ? 'var(--cyan)'
                                    : 'rgba(148,163,184,0.45)',
                              borderRadius: '2px 2px 0 0',
                              cursor: 'pointer',
                            }}
                          />
                        ))}
                      </div>

                      {heatmap.peaks.length > 0 && (
                        <div style={{ display: 'flex', flexWrap: 'wrap', gap: 5 }}>
                          {heatmap.peaks.map((pk, idx) => (
                            <button
                              key={idx}
                              className="glass-btn"
                              style={{ fontSize: 10.5, padding: '3px 8px' }}
                              onClick={() => addRange(pk.startSec, pk.endSec, pk.label || `Viral Peak ${idx + 1}`)}
                            >
                              <Plus size={11} style={{ color: 'var(--amber)' }} />
                              {pk.label || `Peak ${idx + 1}`} ({fmtSec(pk.startSec)}–{fmtSec(pk.endSec)})
                            </button>
                          ))}
                        </div>
                      )}
                    </>
                  ) : (
                    <div style={{ fontSize: 11, color: 'var(--muted)' }}>
                      {loadingHeat ? 'Đang tải dữ liệu Heatmap Most-Replayed...' : 'Không có Heatmap công khai cho video này — có thể nhập mốc giây thủ công bên dưới.'}
                    </div>
                  )}
                </div>

                {/* Cut Ranges Queue */}
                <div className="v7-card" style={{ padding: 10, display: 'flex', flexDirection: 'column', gap: 8 }}>
                  <div style={{ fontSize: 11.5, fontWeight: 650 }}>Hàng Đợi Cắt Từng Đoạn ({ranges.length})</div>
                  <div style={{ display: 'grid', gridTemplateColumns: '88px 88px 1fr auto', gap: 6 }}>
                    <input
                      type="number"
                      min={0}
                      step={0.5}
                      className="glass-input mono"
                      value={newStart}
                      onChange={(e) => setNewStart(Number(e.target.value))}
                      placeholder="Start (s)"
                    />
                    <input
                      type="number"
                      min={0.5}
                      step={0.5}
                      className="glass-input mono"
                      value={newEnd}
                      onChange={(e) => setNewEnd(Number(e.target.value))}
                      placeholder="End (s)"
                    />
                    <input
                      className="glass-input"
                      value={newLabel}
                      onChange={(e) => setNewLabel(e.target.value)}
                      placeholder="Tên đoạn cắt..."
                    />
                    <button className="glass-btn" onClick={() => addRange(newStart, newEnd, newLabel)}>
                      <Plus size={12} /> Thêm
                    </button>
                  </div>

                  {ranges.length > 0 && (
                    <div style={{ display: 'flex', flexDirection: 'column', gap: 4 }}>
                      {ranges.map((r) => (
                        <div
                          key={r.id}
                          style={{
                            display: 'grid',
                            gridTemplateColumns: '76px 76px 1fr auto',
                            gap: 6,
                            alignItems: 'center',
                            padding: '4px 6px',
                            borderRadius: 8,
                            background: 'var(--raised)',
                            border: '1px solid var(--line)',
                            fontSize: 11,
                          }}
                        >
                          <input
                            type="number"
                            className="glass-input mono"
                            style={{ padding: '2px 5px', fontSize: 10.5 }}
                            value={r.startSec}
                            onChange={(e) =>
                              setRanges((prev) => prev.map((x) => (x.id === r.id ? { ...x, startSec: Number(e.target.value) } : x)))
                            }
                          />
                          <input
                            type="number"
                            className="glass-input mono"
                            style={{ padding: '2px 5px', fontSize: 10.5 }}
                            value={r.endSec}
                            onChange={(e) =>
                              setRanges((prev) => prev.map((x) => (x.id === r.id ? { ...x, endSec: Number(e.target.value) } : x)))
                            }
                          />
                          <input
                            className="glass-input"
                            style={{ padding: '2px 6px', fontSize: 11 }}
                            value={r.label ?? ''}
                            onChange={(e) =>
                              setRanges((prev) => prev.map((x) => (x.id === r.id ? { ...x, label: e.target.value } : x)))
                            }
                          />
                          <button
                            className="glass-btn"
                            style={{ padding: '3px 6px' }}
                            onClick={() => setRanges((prev) => prev.filter((x) => x.id !== r.id))}
                          >
                            <Trash2 size={11} />
                          </button>
                        </div>
                      ))}
                    </div>
                  )}

                  <div style={{ display: 'flex', gap: 8 }}>
                    <button
                      className="glass-btn glass-btn-primary"
                      style={{ flex: 1, justifyContent: 'center' }}
                      disabled={isRunning || ranges.length === 0}
                      onClick={() => void startBatchCut()}
                    >
                      {isRunning ? <Loader2 size={13} className="spin" /> : <Scissors size={13} />}
                      {isRunning ? `Đang cắt (${job?.progressPct ?? 0}%)...` : `Tải & Cắt ${ranges.length} Đoạn (${qualityHeight}p)`}
                    </button>
                    {isRunning && job && (
                      <button
                        className="glass-btn"
                        style={{ borderColor: 'var(--rose)', color: 'var(--rose)' }}
                        onClick={() => void engineApi.footageCancelJob(job.id)}
                      >
                        Hủy
                      </button>
                    )}
                  </div>

                  {job && (
                    <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
                      <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: 10.5 }}>
                        <span>Trạng thái: <strong>{job.status}</strong> ({job.completedCuts}/{job.totalCuts})</span>
                        <span className="mono">{job.progressPct}%</span>
                      </div>
                      <div style={{ height: 5, borderRadius: 99, background: 'var(--raised)', overflow: 'hidden' }}>
                        <div style={{ width: `${job.progressPct}%`, height: '100%', background: 'var(--accent)', transition: 'width 150ms' }} />
                      </div>
                    </div>
                  )}
                </div>

                {/* Completed Cuts Preview & 1-Click Add to Editor */}
                {job && job.cuts.length > 0 && (
                  <div className="v7-card" style={{ padding: 10, display: 'flex', flexDirection: 'column', gap: 8 }}>
                    <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 8, flexWrap: 'wrap' }}>
                      <span style={{ fontSize: 11.5, fontWeight: 650 }}>Đoạn Cắt Hoàn Tất ({job.cuts.length})</span>
                      <div style={{ display: 'flex', gap: 6 }}>
                        <a
                          href={engineApi.footageCutZipUrl(job.id)}
                          download
                          className="glass-btn"
                          style={{ fontSize: 10.5, textDecoration: 'none' }}
                        >
                          <Archive size={12} /> Tải ZIP
                        </a>
                        <button
                          className="glass-btn"
                          style={{ fontSize: 10.5 }}
                          disabled={addingMode !== null}
                          onClick={() => void handleAddToEditor('new_project')}
                        >
                          <Download size={12} /> Tạo Dự Án Mới
                        </button>
                        <button
                          className="glass-btn glass-btn-primary"
                          style={{ fontSize: 10.5 }}
                          disabled={addingMode !== null || !project}
                          onClick={() => void handleAddToEditor('append')}
                        >
                          <Plus size={12} /> Chèn Vào Timeline
                        </button>
                      </div>
                    </div>

                    <div style={{ display: 'grid', gridTemplateColumns: '220px 1fr', gap: 10, alignItems: 'start' }}>
                      <div style={{ display: 'flex', flexDirection: 'column', gap: 4 }}>
                        {job.cuts.map((c) => (
                          <button
                            key={c.cutId}
                            className={`glass-btn ${previewCutId === c.cutId ? 'glass-btn-active' : ''}`}
                            style={{ justifyContent: 'space-between', fontSize: 10.5 }}
                            onClick={() => setPreviewCutId(c.cutId)}
                          >
                            <span style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{c.label}</span>
                            <span className="mono">{c.durationSec.toFixed(1)}s</span>
                          </button>
                        ))}
                      </div>
                      {previewCutId && (
                        <video
                          key={previewCutId}
                          src={engineApi.footageCutStreamUrl(previewCutId)}
                          controls
                          style={{ width: '100%', maxHeight: 220, borderRadius: 10, background: '#000' }}
                        />
                      )}
                    </div>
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
