import React, { useMemo, useRef, useState } from 'react';
import {
  ArrowLeft,
  Download,
  FileJson,
  FolderSearch,
  LayoutTemplate,
  Link2,
  Music,
  Play,
  RefreshCw,
  Search,
  Sparkles,
  Star,
  Upload,
  X,
} from 'lucide-react';
import { US_PER_SEC } from '@t-capcut/schema';
import { AUDIO_BY_ID } from '@t-capcut/presets/core';
import { LUT_BY_ID } from '@t-capcut/presets/luts';
import { SUB_TEMPLATES_CATALOG } from '@t-capcut/presets/sub-templates';
import {
  TEMPLATE_CATEGORIES,
  VIDEO_TEMPLATES_CATALOG,
  type VideoTemplatePreset,
} from '@t-capcut/presets/templates';
import { engineApi } from '../engine/api';
import { SCENE_BY_ID, resolveTemplateSceneIds } from '../engine/templateSceneCatalog';
import { useEditorStore } from '../store/useEditorStore';
import { TemplateDemoPlayer } from './TemplateDemoPlayer';
import { TemplateLivePreview } from './TemplateLivePreview';

const RATIO_FILTERS = ['all', '9:16', '16:9', '1:1', '2.35:1'] as const;

export const TemplateHubModal: React.FC = () => {
  const project = useEditorStore((s) => s.project);
  const templateHubOpen = useEditorStore((s) => s.templateHubOpen);
  const favoritePresetIds = useEditorStore((s) => s.favoritePresetIds);
  const setTemplateHubOpen = useEditorStore((s) => s.setTemplateHubOpen);
  const setTemplateModalPreset = useEditorStore((s) => s.setTemplateModalPreset);
  const toggleFavoritePreset = useEditorStore((s) => s.toggleFavoritePreset);
  const importUniversalTemplateFile = useEditorStore((s) => s.importUniversalTemplateFile);
  const importLocalCapCutDraft = useEditorStore((s) => s.importLocalCapCutDraft);
  const exportCurrentAsTemplatePack = useEditorStore((s) => s.exportCurrentAsTemplatePack);
  const setStatusMessage = useEditorStore((s) => s.setStatusMessage);
  const setErrorMessage = useEditorStore((s) => s.setErrorMessage);

  const fileInputRef = useRef<HTMLInputElement | null>(null);

  const [hubTab, setHubTab] = useState<'builtin' | 'external'>('builtin');
  const [previewTpl, setPreviewTpl] = useState<VideoTemplatePreset | null>(null);
  const [search, setSearch] = useState('');
  const [cat, setCat] = useState('all');
  const [sourceFilter, setSourceFilter] = useState<'all' | 'capcut' | 'studio'>('all');
  const [visibleLimit, setVisibleLimit] = useState(36);
  const [ratio, setRatio] = useState<(typeof RATIO_FILTERS)[number]>('all');
  const [customDir, setCustomDir] = useState('');
  const [directFilePath, setDirectFilePath] = useState('');
  const [capcutUrlInput, setCapcutUrlInput] = useState('');
  const [importingUrl, setImportingUrl] = useState(false);
  const [syncingVault, setSyncingVault] = useState(false);
  const [vaultSyncReport, setVaultSyncReport] = useState<{
    syncedLutsCount: number;
    skippedExistingLuts: number;
    foundLocalFonts: number;
    foundLocalWordArts: number;
    foundLocalDrafts: number;
  } | null>(null);
  const [scanning, setScanning] = useState(false);
  const [dragOver, setDragOver] = useState(false);
  const [localDrafts, setLocalDrafts] = useState<
    Array<{ name: string; draftPath: string; modifiedAt: number; source?: string; clipCount?: number }>
  >([]);

  const filteredTemplates = useMemo(() => {
    const q = search.trim().toLowerCase();
    return VIDEO_TEMPLATES_CATALOG.filter((t) => {
      if (sourceFilter === 'capcut' && !t.id.startsWith('tpl_cc_')) return false;
      if (sourceFilter === 'studio' && t.id.startsWith('tpl_cc_')) return false;
      if (cat !== 'all' && t.category !== cat) return false;
      if (ratio !== 'all' && t.aspectRatio !== ratio) return false;
      if (q) {
        const hay = `${t.name} ${t.desc} ${t.categoryLabel} ${t.aspectRatio} ${t.bpm}bpm`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
  }, [search, cat, ratio, sourceFilter]);

  const handleImportCapCutUrl = async () => {
    const raw = capcutUrlInput.trim();
    if (!raw) return;
    setImportingUrl(true);
    try {
      const res = await engineApi.importCapCutTemplateUrl(raw);
      setCapcutUrlInput('');
      setTemplateHubOpen(false);
      setTemplateModalPreset(res.template);
      setStatusMessage(`Đã nhập mẫu CapCut "${res.template.name}" (${res.template.slots.length} cảnh) — chọn clip để dựng ngay!`);
    } catch (err) {
      setErrorMessage(`Không nhập được link CapCut: ${err instanceof Error ? err.message : String(err)}`);
    } finally {
      setImportingUrl(false);
    }
  };

  const handleSyncLocalVault = async () => {
    setSyncingVault(true);
    try {
      const res = await engineApi.syncLocalCapCutVault(customDir || undefined);
      setVaultSyncReport({
        syncedLutsCount: res.syncedLuts.length,
        skippedExistingLuts: res.skippedExistingLuts,
        foundLocalFonts: res.foundLocalFonts,
        foundLocalWordArts: res.foundLocalWordArts,
        foundLocalDrafts: res.foundLocalDrafts,
      });
      setStatusMessage(
        `Đã quét kho CapCut trên Mac: +${res.syncedLuts.length} LUT mới, ${res.foundLocalFonts} font, ${res.foundLocalWordArts} WordArt, ${res.foundLocalDrafts} dự án.`
      );
    } catch (err) {
      setErrorMessage(`Lỗi đồng bộ kho CapCut: ${err instanceof Error ? err.message : String(err)}`);
    } finally {
      setSyncingVault(false);
    }
  };

  if (!templateHubOpen) return null;

  const runScan = async (dir?: string) => {
    setScanning(true);
    try {
      const res = await engineApi.scanLocalCapCutDrafts(dir);
      setLocalDrafts(res.drafts);
      if (res.drafts.length === 0) {
        setStatusMessage('Không tìm thấy dự án CapCut / JianYing nào trong thư mục đã quét.');
      } else {
        setStatusMessage(`Tìm thấy ${res.drafts.length} dự án CapCut / JianYing trên máy!`);
      }
    } catch (err) {
      setErrorMessage(`Lỗi quét CapCut: ${err instanceof Error ? err.message : String(err)}`);
    } finally {
      setScanning(false);
    }
  };

  const handleExportCapCutJson = async () => {
    if (!project) return;
    try {
      const res = await engineApi.exportInterop(project.id, 'capcut');
      const blob = new Blob([res.content], { type: 'application/json;charset=utf-8' });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = res.filename;
      a.click();
      URL.revokeObjectURL(url);
      setStatusMessage(`Đã xuất dự án thành CapCut "${res.filename}"!`);
    } catch (err) {
      setErrorMessage(`Lỗi xuất CapCut JSON: ${err instanceof Error ? err.message : String(err)}`);
    }
  };

  return (
    <div
      style={{
        position: 'fixed',
        inset: 0,
        zIndex: 82,
        background: 'rgba(2, 6, 23, 0.78)',
        backdropFilter: 'blur(18px)',
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'center',
        padding: 18,
      }}
      onClick={() => setTemplateHubOpen(false)}
    >
      <div
        className="nle-content-surface"
        onClick={(e) => e.stopPropagation()}
        style={{
          position: 'relative',
          width: 'min(1180px, 96vw)',
          height: 'min(840px, 90vh)',
          maxHeight: '92vh',
          display: 'flex',
          flexDirection: 'column',
          borderRadius: 20,
          overflow: 'hidden',
          border: '1px solid var(--line2)',
        }}
      >
        {/* Modal Header — Minimal Specular Liquid Glass */}
        <div
          style={{
            flexShrink: 0,
            padding: '14px 20px',
            backgroundColor: 'var(--side-bg)',
            borderBottom: '1px solid var(--line)',
            display: 'flex',
            justifyContent: 'space-between',
            alignItems: 'center',
            gap: 12,
            flexWrap: 'wrap',
          }}
        >
          <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
            <div
              style={{
                width: 34,
                height: 34,
                borderRadius: 10,
                backgroundColor: 'var(--accent-s)',
                border: '1px solid var(--accent)',
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'center',
                color: 'var(--accent)',
              }}
            >
              <LayoutTemplate size={18} />
            </div>
            <div>
              <div style={{ fontSize: 15.5, fontWeight: 750, color: 'var(--text)' }}>
                Kho Mẫu CapCut &amp; Universal Template Hub
              </div>
              <div style={{ fontSize: 11.5, color: 'var(--muted)' }}>
                {VIDEO_TEMPLATES_CATALOG.length} Mẫu dựng sẵn · {SUB_TEMPLATES_CATALOG.length} khối chèn nhanh · Nhập trực tiếp .capcut, draft_content.json, .tcapcut-tpl
              </div>
            </div>
          </div>

          <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
            <button
              className={`glass-btn ${hubTab === 'builtin' ? 'glass-btn-active' : ''}`}
              onClick={() => setHubTab('builtin')}
            >
              <Sparkles size={13} style={{ color: 'var(--accent)' }} /> Kho Mẫu ({VIDEO_TEMPLATES_CATALOG.length})
            </button>
            <button
              className={`glass-btn ${hubTab === 'external' ? 'glass-btn-active' : ''}`}
              onClick={() => setHubTab('external')}
            >
              <FileJson size={13} style={{ color: 'var(--indigo)' }} /> Mẫu Ngoài &amp; Dự Án Mac
            </button>
            <button className="glass-btn" onClick={() => setTemplateHubOpen(false)} title="Đóng">
              <X size={15} />
            </button>
          </div>
        </div>

        {/* Body */}
        {hubTab === 'builtin' ? (
          <div style={{ display: 'flex', flexDirection: 'column', flex: 1, minHeight: 0 }}>
            {/* Search & Filters */}
            <div style={{ flexShrink: 0, padding: '12px 20px', borderBottom: '1px solid var(--line)', display: 'flex', flexDirection: 'column', gap: 8 }}>
              <div style={{ display: 'flex', gap: 10, alignItems: 'center', flexWrap: 'wrap' }}>
                <div style={{ position: 'relative', flex: 1, minWidth: 220 }}>
                  <Search size={13} style={{ position: 'absolute', left: 10, top: 10, color: 'var(--text-secondary)' }} />
                  <input
                    className="glass-input"
                    value={search}
                    onChange={(e) => {
                      setSearch(e.target.value);
                      setVisibleLimit(36);
                    }}
                    placeholder="Tìm mẫu CapCut: Beat-Sync, Velocity, Vlog, Hormozi, Gaming, Polaroid..."
                    style={{ width: '100%', paddingLeft: 30 }}
                  />
                </div>
                <div style={{ display: 'flex', gap: 4, alignItems: 'center' }}>
                  {(
                    [
                      ['all', `Tất cả (${VIDEO_TEMPLATES_CATALOG.length})`],
                      ['capcut', `CapCut Vault (${VIDEO_TEMPLATES_CATALOG.filter((t) => t.id.startsWith('tpl_cc_')).length})`],
                      ['studio', `Studio (${VIDEO_TEMPLATES_CATALOG.filter((t) => !t.id.startsWith('tpl_cc_')).length})`],
                    ] as const
                  ).map(([sid, lbl]) => (
                    <button
                      key={sid}
                      className={`glass-btn ${sourceFilter === sid ? 'glass-btn-active' : ''}`}
                      style={{ padding: '4px 9px', fontSize: 11 }}
                      onClick={() => {
                        setSourceFilter(sid);
                        setVisibleLimit(36);
                      }}
                    >
                      {lbl}
                    </button>
                  ))}
                </div>
                <div style={{ display: 'flex', gap: 4, alignItems: 'center' }}>
                  <span style={{ fontSize: 11, color: 'var(--text-secondary)', marginRight: 2 }}>Tỉ lệ:</span>
                  {RATIO_FILTERS.map((r) => (
                    <button
                      key={r}
                      className={`glass-btn ${ratio === r ? 'glass-btn-active' : ''}`}
                      style={{ padding: '4px 9px', fontSize: 11 }}
                      onClick={() => {
                        setRatio(r);
                        setVisibleLimit(36);
                      }}
                    >
                      {r === 'all' ? 'Tất cả' : r}
                    </button>
                  ))}
                </div>
              </div>

              <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
                {TEMPLATE_CATEGORIES.map((c) => (
                  <button
                    key={c.id}
                    className={`glass-btn ${cat === c.id ? 'glass-btn-active' : ''}`}
                    style={{ padding: '4px 10px', fontSize: 11, borderRadius: 999 }}
                    onClick={() => {
                      setCat(c.id);
                      setVisibleLimit(36);
                    }}
                  >
                    {c.label}
                  </button>
                ))}
              </div>
            </div>

            {/* Cards Grid */}
            <div className="glass-scroll" style={{ flex: 1, minHeight: 0, overflowY: 'auto', padding: 18 }}>
              <div
                style={{
                  display: 'grid',
                  gridTemplateColumns: 'repeat(auto-fill, minmax(228px, 1fr))',
                  gap: 14,
                  alignContent: 'start',
                }}
              >
              {filteredTemplates.slice(0, visibleLimit).map((tpl) => {
                const mainSlots = tpl.slots.filter((sl) => sl.trackRole !== 'overlay');
                const totalSec = (
                  (mainSlots.length > 0 ? mainSlots : tpl.slots).reduce((s, sl) => s + sl.durationUs, 0) / US_PER_SEC
                ).toFixed(1);
                const lutName = LUT_BY_ID[tpl.lutId]?.title ?? tpl.lutId;
                const musicName = AUDIO_BY_ID[tpl.musicId]?.name ?? tpl.musicId;
                const isFav = favoritePresetIds.includes(tpl.id);

                return (
                  <div
                    key={tpl.id}
                    className="v7-card"
                    style={{
                      padding: 0,
                      borderRadius: 15,
                      overflow: 'hidden',
                      background: 'var(--raised)',
                      border: '1px solid var(--line2)',
                      display: 'flex',
                      flexDirection: 'column',
                      justifyContent: 'space-between',
                      transition: 'transform 0.16s ease, border-color 0.16s ease',
                    }}
                  >
                    <div>
                      <div
                        style={{ position: 'relative', height: 224, minHeight: 224, flexShrink: 0, overflow: 'hidden', cursor: 'pointer', background: '#090b10' }}
                        onClick={() => setPreviewTpl(tpl)}
                        title="Bấm để mở Demo Theater xem mẫu chuyển động & nghe nhạc"
                      >
                        <TemplateLivePreview
                          template={tpl}
                          height={224}
                          compact
                          fillMode="poster"
                          showPlayHint
                          showSlotProgress
                        />
                        <div
                          style={{
                            position: 'absolute',
                            top: 8,
                            left: 8,
                            right: 8,
                            display: 'flex',
                            justifyContent: 'space-between',
                            alignItems: 'center',
                            gap: 6,
                            pointerEvents: 'none',
                          }}
                        >
                          <span
                            className="mono"
                            style={{
                              fontSize: 9.5,
                              fontWeight: 700,
                              background: 'rgba(8, 10, 16, 0.72)',
                              backdropFilter: 'blur(8px)',
                              border: '1px solid rgba(255,255,255,0.12)',
                              padding: '2px 7px',
                              borderRadius: 6,
                              color: '#f8fafc',
                            }}
                          >
                            {tpl.aspectRatio} · {totalSec}s
                          </span>
                          <div style={{ display: 'flex', alignItems: 'center', gap: 5, pointerEvents: 'auto' }}>
                            {tpl.id.startsWith('tpl_cc_') && (
                              <span
                                style={{
                                  fontSize: 9,
                                  fontWeight: 700,
                                  background: 'var(--accent)',
                                  padding: '2px 6px',
                                  borderRadius: 5,
                                  color: '#fff',
                                }}
                              >
                                CapCut
                              </span>
                            )}
                            <button
                              onClick={(e) => {
                                e.stopPropagation();
                                toggleFavoritePreset(tpl.id);
                              }}
                              style={{
                                background: 'rgba(8, 10, 16, 0.64)',
                                backdropFilter: 'blur(8px)',
                                border: '1px solid rgba(255,255,255,0.12)',
                                borderRadius: 7,
                                padding: 4,
                                cursor: 'pointer',
                                color: isFav ? '#facc15' : '#e2e8f0',
                                display: 'inline-flex',
                                alignItems: 'center',
                                justifyContent: 'center',
                              }}
                              title="Yêu thích"
                            >
                              <Star size={12} fill={isFav ? '#facc15' : 'none'} />
                            </button>
                          </div>
                        </div>
                      </div>

                      <div style={{ padding: '10px 12px 6px' }}>
                        <div
                          style={{
                            fontSize: 13,
                            fontWeight: 700,
                            lineHeight: 1.32,
                            display: '-webkit-box',
                            WebkitLineClamp: 2,
                            WebkitBoxOrient: 'vertical',
                            overflow: 'hidden',
                            color: 'var(--text)',
                          }}
                          title={tpl.name}
                        >
                          {tpl.name}
                        </div>
                        <div
                          style={{
                            fontSize: 10.5,
                            color: 'var(--text-secondary)',
                            marginTop: 4,
                            lineHeight: 1.4,
                            display: '-webkit-box',
                            WebkitLineClamp: 2,
                            WebkitBoxOrient: 'vertical',
                            overflow: 'hidden',
                          }}
                        >
                          {tpl.desc}
                        </div>
                        <div
                          style={{
                            marginTop: 7,
                            fontSize: 10,
                            color: 'var(--muted)',
                            display: 'flex',
                            alignItems: 'center',
                            gap: 5,
                            overflow: 'hidden',
                          }}
                        >
                          <span
                            style={{
                              fontSize: 9.5,
                              fontWeight: 650,
                              color: 'var(--accent)',
                              background: 'var(--accent-s)',
                              padding: '1px 6px',
                              borderRadius: 99,
                              flexShrink: 0,
                            }}
                          >
                            {tpl.categoryLabel}
                          </span>
                          <span className="mono" style={{ flexShrink: 0 }}>{tpl.slots.length} cảnh · {tpl.bpm} BPM</span>
                          <span>·</span>
                          <Music size={10} color="#34d399" style={{ flexShrink: 0 }} />
                          <span style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                            {musicName} · {lutName}
                          </span>
                        </div>
                      </div>
                    </div>

                    <div style={{ padding: '8px 12px 12px', display: 'flex', gap: 6 }}>
                      <button
                        className="glass-btn"
                        style={{ padding: '6px 10px', fontSize: 11, fontWeight: 600, flexShrink: 0 }}
                        onClick={() => setPreviewTpl(tpl)}
                        title="Xem Demo Theater toàn màn + Nghe thử nhạc"
                      >
                        <Play size={11} /> Demo
                      </button>
                      <button
                        className="glass-btn glass-btn-primary"
                        style={{ flex: 1, justifyContent: 'center', fontWeight: 700, fontSize: 11.5 }}
                        onClick={() => {
                          setPreviewTpl(null);
                          setTemplateHubOpen(false);
                          setTemplateModalPreset(tpl);
                        }}
                      >
                        <Sparkles size={12} /> Dùng Mẫu
                      </button>
                    </div>
                  </div>
                );
              })}
              </div>
              {filteredTemplates.length > visibleLimit && (
                <div style={{ display: 'flex', justifyContent: 'center', marginTop: 16 }}>
                  <button
                    className="glass-btn"
                    style={{ padding: '7px 18px', fontSize: 12, fontWeight: 600 }}
                    onClick={() => setVisibleLimit((v) => v + 36)}
                  >
                    Xem thêm (+36 · còn {filteredTemplates.length - visibleLimit} mẫu)
                  </button>
                </div>
              )}
            </div>
          </div>
        ) : (
          <div className="glass-scroll" style={{ flex: 1, overflowY: 'auto', padding: 20, display: 'flex', flexDirection: 'column', gap: 16 }}>
            {/* Import CapCut Web Template URL + Sync Local CapCut Desktop Cache */}
            <div style={{ padding: 14, borderRadius: 14, background: 'var(--raised)', border: '1px solid var(--line2)', display: 'flex', flexDirection: 'column', gap: 10 }}>
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 8 }}>
                <div>
                  <div style={{ fontSize: 13, fontWeight: 700, color: 'var(--accent)' }}>Nhập Link Mẫu CapCut Web &amp; Đồng Bộ Kho CapCut Trên Mac</div>
                  <div style={{ fontSize: 11, color: 'var(--text-secondary)' }}>
                    Dán bất kỳ link mẫu công khai từ `capcut.com/template-detail/...` để dựng ngay, hoặc đồng bộ thêm bộ lọc LUT từ cache CapCut Desktop trên máy.
                  </div>
                </div>
                <button className="glass-btn" disabled={syncingVault} onClick={() => void handleSyncLocalVault()}>
                  <RefreshCw size={13} /> {syncingVault ? 'Đang đồng bộ...' : 'Đồng Bộ Kho CapCut Máy Mac'}
                </button>
              </div>
              <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
                <input
                  className="glass-input"
                  value={capcutUrlInput}
                  onChange={(e) => setCapcutUrlInput(e.target.value)}
                  placeholder="Dán link mẫu CapCut (https://www.capcut.com/vi-vn/template-detail/...)"
                  style={{ flex: 1, minWidth: 260 }}
                />
                <button
                  className="glass-btn glass-btn-primary"
                  disabled={importingUrl || !capcutUrlInput.trim()}
                  onClick={() => void handleImportCapCutUrl()}
                >
                  <Link2 size={13} /> {importingUrl ? 'Đang phân tích...' : 'Nhập Mẫu Từ Link'}
                </button>
              </div>
              {vaultSyncReport && (
                <div style={{ fontSize: 11, color: 'var(--text-secondary)', display: 'flex', gap: 12, flexWrap: 'wrap' }}>
                  <span>LUT mới trích: <strong>{vaultSyncReport.syncedLutsCount}</strong></span>
                  <span>LUT đã có: <strong>{vaultSyncReport.skippedExistingLuts}</strong></span>
                  <span>Font cục bộ: <strong>{vaultSyncReport.foundLocalFonts}</strong></span>
                  <span>WordArt cục bộ: <strong>{vaultSyncReport.foundLocalWordArts}</strong></span>
                  <span>Dự án cục bộ: <strong>{vaultSyncReport.foundLocalDrafts}</strong></span>
                </div>
              )}
            </div>

            {/* Dropzone for .capcut, .zip, draft_content.json, draft_info.json */}
            <div
              onDragOver={(e) => {
                e.preventDefault();
                setDragOver(true);
              }}
              onDragLeave={() => setDragOver(false)}
              onDrop={async (e) => {
                e.preventDefault();
                setDragOver(false);
                const f = e.dataTransfer.files?.[0];
                if (f) await importUniversalTemplateFile(f);
              }}
              onClick={() => fileInputRef.current?.click()}
              style={{
                padding: 24,
                borderRadius: 16,
                border: dragOver ? '2px dashed #22d3ee' : '1.5px dashed rgba(255,255,255,0.2)',
                background: dragOver ? 'rgba(34,211,238,0.1)' : 'rgba(255,255,255,0.03)',
                textAlign: 'center',
                cursor: 'pointer',
              }}
            >
              <Upload size={26} color="#22d3ee" style={{ margin: '0 auto 8px' }} />
              <div style={{ fontSize: 13.5, fontWeight: 700 }}>Kéo thả hoặc bấm để mở Mẫu CapCut / Dự án Ngoài</div>
              <div style={{ fontSize: 11.5, color: 'var(--text-secondary)', marginTop: 4 }}>
                Hỗ trợ `.capcut`, `draft_content.json`, `draft_info.json`, `.zip` (tự giải nén cả video/nhạc đi kèm), `.tcapcut-tpl`, `.fcpxml`, `.otio`
              </div>
              <input
                ref={fileInputRef}
                type="file"
                accept=".capcut,.tcapcut-tpl,.json,.fcpxml,.xml,.otio,.zip,.lottie"
                style={{ display: 'none' }}
                onChange={async (e) => {
                  const f = e.target.files?.[0];
                  if (f) await importUniversalTemplateFile(f);
                  e.target.value = '';
                }}
              />
            </div>

            {/* Scanner on Mac */}
            <div style={{ padding: 14, borderRadius: 14, background: 'var(--raised)', border: '1px solid var(--line2)', display: 'flex', flexDirection: 'column', gap: 10 }}>
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 8 }}>
                <div>
                  <div style={{ fontSize: 13, fontWeight: 700, color: 'var(--cyan)' }}>Quét Dự Án CapCut / JianYing Cài Trên Máy Mac</div>
                  <div style={{ fontSize: 11, color: 'var(--text-secondary)' }}>
                    Tự động kiểm tra `~/Movies/CapCut/...`, App Store Container (`com.lemon.lvoverseas`) và JianYing Pro.
                  </div>
                </div>
                <button className="glass-btn glass-btn-primary" disabled={scanning} onClick={() => void runScan(customDir || undefined)}>
                  <FolderSearch size={13} /> {scanning ? 'Đang quét...' : 'Quét Dự Án CapCut Ngay'}
                </button>
              </div>

              <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
                <input
                  className="glass-input"
                  value={customDir}
                  onChange={(e) => setCustomDir(e.target.value)}
                  placeholder="Hoặc dán thư mục dự án CapCut khác (ví dụ ~/Movies/CapCut/User Data/Projects/com.lveditor.draft)"
                  style={{ flex: 1, minWidth: 260 }}
                />
                <button className="glass-btn" disabled={scanning} onClick={() => void runScan(customDir)}>
                  Quét Thư Mục Này
                </button>
              </div>

              <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
                <input
                  className="glass-input"
                  value={directFilePath}
                  onChange={(e) => setDirectFilePath(e.target.value)}
                  placeholder="Hoặc dán đường dẫn trực tiếp tới file draft_content.json / draft_info.json"
                  style={{ flex: 1, minWidth: 260 }}
                />
                <button
                  className="glass-btn"
                  disabled={!directFilePath.trim()}
                  onClick={() => void importLocalCapCutDraft(directFilePath.trim())}
                >
                  Mở File Này →
                </button>
              </div>

              {localDrafts.length > 0 && (
                <div style={{ display: 'flex', flexDirection: 'column', gap: 6, maxHeight: 200, overflowY: 'auto', marginTop: 4 }}>
                  {localDrafts.map((d) => (
                    <div
                      key={d.draftPath}
                      style={{
                        padding: '8px 12px',
                        borderRadius: 10,
                        background: 'var(--raised)',
                        border: '1px solid var(--line)',
                        display: 'flex',
                        justifyContent: 'space-between',
                        alignItems: 'center',
                        gap: 10,
                      }}
                    >
                      <div style={{ minWidth: 0 }}>
                        <div style={{ fontSize: 12, fontWeight: 700 }}>
                          [{d.source ?? 'CapCut'}] {d.name} {typeof d.clipCount === 'number' ? `· ${d.clipCount} segments` : ''}
                        </div>
                        <div className="mono" style={{ fontSize: 10, color: 'var(--text-secondary)', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                          {d.draftPath}
                        </div>
                      </div>
                      <button className="glass-btn glass-btn-primary" style={{ flexShrink: 0 }} onClick={() => void importLocalCapCutDraft(d.draftPath)}>
                        Mở Sang T-CapCut →
                      </button>
                    </div>
                  ))}
                </div>
              )}
            </div>

            {/* Export Shareable / CapCut */}
            <div style={{ padding: 14, borderRadius: 14, background: 'var(--raised)', border: '1px solid var(--line2)', display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 10 }}>
              <div>
                <div style={{ fontSize: 13, fontWeight: 700 }}>Lưu Dự Án Hiện Tại Thành Mẫu Dùng Lại / Chia Sẻ</div>
                <div style={{ fontSize: 11, color: 'var(--text-secondary)' }}>Đóng gói thành file `.tcapcut-tpl` hoặc xuất ngược về CapCut `draft_content.json`.</div>
              </div>
              <div style={{ display: 'flex', gap: 8 }}>
                <button className="glass-btn" onClick={() => void handleExportCapCutJson()}>
                  <FileJson size={13} color="#fbbf24" /> Xuất CapCut JSON
                </button>
                <button className="glass-btn glass-btn-primary" onClick={() => void exportCurrentAsTemplatePack()}>
                  <Download size={13} /> Lưu Gói `.tcapcut-tpl`
                </button>
              </div>
            </div>
          </div>
        )}

        {/* Inline Quick Demo Theater Overlay */}
        {previewTpl && (() => {
          const sceneIds = resolveTemplateSceneIds(previewTpl);
          const lutTitle = LUT_BY_ID[previewTpl.lutId]?.title ?? previewTpl.lutId;
          const musTitle = AUDIO_BY_ID[previewTpl.musicId]?.name ?? previewTpl.musicId;
          const mainDur = (
            (previewTpl.slots.filter((s) => s.trackRole !== 'overlay').length > 0
              ? previewTpl.slots.filter((s) => s.trackRole !== 'overlay')
              : previewTpl.slots
            ).reduce((acc, s) => acc + s.durationUs, 0) / US_PER_SEC
          ).toFixed(1);
          return (
            <div
              onClick={() => setPreviewTpl(null)}
              style={{
                position: 'absolute',
                inset: 0,
                zIndex: 12,
                background: 'rgba(6, 9, 16, 0.84)',
                backdropFilter: 'blur(18px)',
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'center',
                padding: 20,
              }}
            >
              <div
                onClick={(e) => e.stopPropagation()}
                className="nle-content-surface"
                style={{
                  width: 'min(940px, 95%)',
                  maxHeight: '92%',
                  borderRadius: 18,
                  border: '1px solid var(--line2)',
                  overflow: 'hidden',
                  display: 'flex',
                  flexDirection: 'column',
                }}
              >
                <div
                  style={{
                    padding: '12px 16px',
                    background: 'var(--side-bg)',
                    borderBottom: '1px solid var(--line)',
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'space-between',
                    gap: 10,
                  }}
                >
                  <button className="glass-btn" style={{ fontSize: 11.5 }} onClick={() => setPreviewTpl(null)}>
                    <ArrowLeft size={13} /> Quay lại Kho Mẫu
                  </button>
                  <div style={{ fontSize: 13.5, fontWeight: 700, color: 'var(--text)' }}>
                    Xem Thử Trực Tiếp — {previewTpl.name}
                  </div>
                  <button className="glass-btn" onClick={() => setPreviewTpl(null)}>
                    <X size={14} />
                  </button>
                </div>

                <div
                  style={{
                    padding: 18,
                    overflowY: 'auto',
                    display: 'grid',
                    gridTemplateColumns: 'minmax(0, 1.15fr) minmax(0, 0.85fr)',
                    gap: 18,
                    alignItems: 'start',
                  }}
                >
                  <TemplateDemoPlayer template={previewTpl} height={368} autoPlay />

                  <div style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
                    <div>
                      <span
                        style={{
                          fontSize: 10,
                          fontWeight: 700,
                          color: 'var(--accent)',
                          background: 'var(--accent-s)',
                          padding: '2px 8px',
                          borderRadius: 99,
                        }}
                      >
                        {previewTpl.categoryLabel}
                      </span>
                      <div style={{ fontSize: 17, fontWeight: 750, marginTop: 8, color: 'var(--text)' }}>
                        {previewTpl.name}
                      </div>
                      <div style={{ fontSize: 12, color: 'var(--muted)', marginTop: 4, lineHeight: 1.5 }}>
                        {previewTpl.desc}
                      </div>
                    </div>

                    <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6, fontSize: 11 }}>
                      <span className="liquid-glass-pill" style={{ padding: '4px 9px' }}>Khung: <strong>{previewTpl.aspectRatio}</strong></span>
                      <span className="liquid-glass-pill" style={{ padding: '4px 9px' }}>Thời lượng: <strong>{mainDur}s</strong></span>
                      <span className="liquid-glass-pill" style={{ padding: '4px 9px' }}>Nhịp: <strong>{previewTpl.bpm} BPM</strong></span>
                      <span className="liquid-glass-pill" style={{ padding: '4px 9px' }}>Màu: <strong>{lutTitle}</strong></span>
                      <span className="liquid-glass-pill" style={{ padding: '4px 9px' }}>Nhạc: <strong>{musTitle}</strong></span>
                    </div>

                    <div>
                      <div style={{ fontSize: 11, fontWeight: 700, color: 'var(--muted)', marginBottom: 6 }}>
                        Cấu Trúc Kịch Bản ({previewTpl.slots.length} Cảnh · {previewTpl.texts.length} Chữ)
                      </div>
                      <div
                        className="glass-scroll"
                        style={{
                          display: 'grid',
                          gridTemplateColumns: 'repeat(2, 1fr)',
                          gap: 6,
                          maxHeight: 176,
                          overflowY: 'auto',
                          paddingRight: 2,
                        }}
                      >
                        {previewTpl.slots.map((sl, si) => {
                          const sc = SCENE_BY_ID[sceneIds[si] ?? 'scene_neon_street'];
                          return (
                            <div
                              key={sl.id}
                              style={{
                                display: 'flex',
                                alignItems: 'center',
                                gap: 7,
                                padding: 5,
                                borderRadius: 9,
                                background: 'var(--raised)',
                                border: '1px solid var(--line)',
                              }}
                            >
                              <img
                                src={sc?.url}
                                alt={sl.label}
                                style={{
                                  width: 34,
                                  height: 34,
                                  borderRadius: 6,
                                  objectFit: 'cover',
                                  flexShrink: 0,
                                  background: '#0f172a',
                                }}
                              />
                              <div style={{ minWidth: 0, flex: 1 }}>
                                <div style={{ fontSize: 10.5, fontWeight: 650, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                                  #{si + 1} {sl.label}
                                </div>
                                <div className="mono" style={{ fontSize: 9.5, color: 'var(--muted)' }}>
                                  {(sl.durationUs / US_PER_SEC).toFixed(1)}s{sl.trackRole === 'overlay' ? ' · Lớp phủ' : ''}
                                </div>
                              </div>
                            </div>
                          );
                        })}
                      </div>
                    </div>

                    <button
                      className="glass-btn glass-btn-primary"
                      style={{ width: '100%', justifyContent: 'center', padding: '10px 14px', fontSize: 13, fontWeight: 700 }}
                      onClick={() => {
                        const chosen = previewTpl;
                        setPreviewTpl(null);
                        setTemplateHubOpen(false);
                        setTemplateModalPreset(chosen);
                      }}
                    >
                      <Sparkles size={14} /> Dùng Mẫu Này &amp; Thay Clip Của Bạn →
                    </button>
                  </div>
                </div>
              </div>
            </div>
          );
        })()}
      </div>
    </div>
  );
};
