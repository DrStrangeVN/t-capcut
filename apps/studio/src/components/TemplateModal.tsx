import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Film, Sparkles, Type, Upload, Wand2, X, Zap, ZoomIn } from 'lucide-react';
import { US_PER_SEC, type MediaAsset } from '@t-capcut/schema';
import { AUDIO_BY_ID } from '@t-capcut/presets/core';
import { LUT_BY_ID } from '@t-capcut/presets/luts';
import { assetMediaUrl, engineApi } from '../engine/api';
import { SCENE_BY_ID, resolveTemplateSceneIds } from '../engine/templateSceneCatalog';
import { useEditorStore } from '../store/useEditorStore';
import { TemplateDemoPlayer } from './TemplateDemoPlayer';

export const TemplateModal: React.FC = () => {
  const project = useEditorStore((s) => s.project);
  const template = useEditorStore((s) => s.templateModalPreset);
  const importReport = useEditorStore((s) => s.importReport);
  const setTemplateModalPreset = useEditorStore((s) => s.setTemplateModalPreset);
  const setImportReport = useEditorStore((s) => s.setImportReport);
  const applyTemplateProject = useEditorStore((s) => s.applyTemplateProject);
  const replaceClipAsset = useEditorStore((s) => s.replaceClipAsset);
  const createDemoSample = useEditorStore((s) => s.createDemoSample);
  const uploadMediaFile = useEditorStore((s) => s.uploadMediaFile);

  const slotUploadRef = useRef<HTMLInputElement | null>(null);
  const pendingSlotIdxRef = useRef<number | 'bulk'>('bulk');

  const [modalTab, setModalTab] = useState<'slots' | 'text'>('slots');
  const [slotMap, setSlotMap] = useState<Record<number, string>>({});
  const [slotSlipUs, setSlotSlipUs] = useState<Record<number, number>>({});
  const [textOverrides, setTextOverrides] = useState<Record<number, string>>({});
  const [focusedSlotIdx, setFocusedSlotIdx] = useState<number | null>(null);
  const [loadingDemoPack, setLoadingDemoPack] = useState(false);

  // Reset modal overrides cleanly whenever a different template is opened
  useEffect(() => {
    setModalTab('slots');
    setSlotMap({});
    setSlotSlipUs({});
    setTextOverrides({});
    setFocusedSlotIdx(null);
  }, [template?.id]);

  const visualAssets: MediaAsset[] = useMemo(() => {
    if (!project) return [];
    return Object.values(project.assets).filter((a) => a.kind === 'video' || a.kind === 'image');
  }, [project]);

  const templateSceneIds = useMemo(
    () => (template ? resolveTemplateSceneIds(template) : []),
    [template]
  );

  // Pass user's explicitly selected image assets into the live Demo Player so changes appear in real time
  const slotImageUrls = useMemo(() => {
    if (!template) return undefined;
    const urls: Record<number, string> = {};
    let hasAny = false;
    template.slots.forEach((_, idx) => {
      const explicitId = slotMap[idx];
      const matched = explicitId
        ? visualAssets.find((a) => a.id === explicitId)
        : undefined;
      if (matched && matched.kind === 'image') {
        urls[idx] = assetMediaUrl(matched.id, 'source');
        hasAny = true;
      }
    });
    return hasAny ? urls : undefined;
  }, [template, slotMap, visualAssets]);

  if (!template && !importReport) return null;

  if (!template && importReport) {
    return (
      <div
        style={{
          position: 'fixed',
          inset: 0,
          zIndex: 85,
          background: 'rgba(2, 6, 23, 0.72)',
          backdropFilter: 'blur(16px)',
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'center',
          padding: 20,
        }}
        onClick={() => setImportReport(null)}
      >
        <div
          className="nle-content-surface"
          onClick={(e) => e.stopPropagation()}
          style={{ width: 'min(640px, 95vw)', maxHeight: '86vh', display: 'flex', flexDirection: 'column', borderRadius: 20, overflow: 'hidden', border: '1px solid var(--line2)' }}
        >
          <div
            style={{
              padding: '14px 18px',
              backgroundColor: 'var(--side-bg)',
              borderBottom: '1px solid var(--line)',
              display: 'flex',
              justifyContent: 'space-between',
              alignItems: 'center',
            }}
          >
            <div>
              <div style={{ fontSize: 15, fontWeight: 750, color: 'var(--text)' }}>
                Báo Cáo Tương Thích Mẫu Ngoài: {importReport.title}
              </div>
              <div style={{ fontSize: 12, color: 'var(--muted)' }}>
                Độ tương thích ánh xạ hiệu ứng/chuyển cảnh: <strong className="mono" style={{ color: 'var(--accent)' }}>{importReport.compatibilityPct}%</strong>
              </div>
            </div>
            <button className="glass-btn" onClick={() => setImportReport(null)}>
              <X size={15} />
            </button>
          </div>
          <div className="glass-scroll" style={{ padding: 16, overflowY: 'auto', display: 'flex', flexDirection: 'column', gap: 10 }}>
            {importReport.mappedItems.length > 0 && (
              <div style={{ padding: 10, borderRadius: 12, background: 'rgba(52,211,153,0.08)', border: '1px solid rgba(52,211,153,0.28)', fontSize: 11.5 }}>
                <div style={{ fontWeight: 700, color: 'var(--green)', marginBottom: 4 }}>✓ Đã ánh xạ 1:1 ({importReport.mappedItems.length})</div>
                <div style={{ color: 'var(--text-secondary)' }}>{importReport.mappedItems.slice(0, 8).join(' · ')}</div>
              </div>
            )}
            {importReport.fallbackItems.length > 0 && (
              <div style={{ padding: 10, borderRadius: 12, background: 'rgba(251,191,36,0.08)', border: '1px solid rgba(251,191,36,0.28)', fontSize: 11.5 }}>
                <div style={{ fontWeight: 700, color: 'var(--amber)', marginBottom: 4 }}>⚠ Fallback ({importReport.fallbackItems.length})</div>
                <div>{importReport.fallbackItems.join(' · ')}</div>
              </div>
            )}
            {importReport.missingMediaSlots.length > 0 && (
              <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
                <div style={{ fontSize: 12, fontWeight: 700, color: 'var(--cyan)' }}>
                  Auto-Slot Replacement ({importReport.missingMediaSlots.length} clip gốc chưa có trên máy — chọn clip thay thế bên dưới):
                </div>
                {importReport.missingMediaSlots.map((slot) => (
                  <div key={slot.clipId} style={{ padding: 10, borderRadius: 10, background: 'var(--raised)', display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 8 }}>
                    <div>
                      <div style={{ fontSize: 12, fontWeight: 600 }}>#{slot.slotIndex + 1} · {slot.label}</div>
                      <div className="mono" style={{ fontSize: 10, color: 'var(--text-secondary)' }}>{(slot.durationUs / US_PER_SEC).toFixed(2)}s</div>
                    </div>
                    <select
                      className="glass-select"
                      style={{ width: 220 }}
                      defaultValue=""
                      onChange={(e) => {
                        if (e.target.value) void replaceClipAsset(slot.clipId, e.target.value);
                      }}
                    >
                      <option value="">-- Chọn clip thay thế --</option>
                      {visualAssets.map((a) => (
                        <option key={a.id} value={a.id}>{a.name}</option>
                      ))}
                    </select>
                  </div>
                ))}
              </div>
            )}
          </div>
          <div style={{ padding: '12px 18px', borderTop: '1px solid var(--line)', display: 'flex', justifyContent: 'flex-end' }}>
            <button className="glass-btn glass-btn-primary" onClick={() => setImportReport(null)}>Xong & Chỉnh Trên Timeline</button>
          </div>
        </div>
      </div>
    );
  }

  if (!template) return null;

  const lutInfo = LUT_BY_ID[template.lutId];
  const musicInfo = AUDIO_BY_ID[template.musicId];

  const handleAutoFill = () => {
    if (visualAssets.length === 0) return;
    const filled: Record<number, string> = {};
    template.slots.forEach((_, idx) => {
      filled[idx] = visualAssets[idx % visualAssets.length]!.id;
    });
    setSlotMap(filled);
  };

  const handleBuild = async () => {
    const resolved: Array<MediaAsset | null> = template.slots.map((_, idx) => {
      const explicitId = slotMap[idx];
      if (explicitId && project?.assets[explicitId]) return project.assets[explicitId]!;
      return visualAssets.length > 0 ? visualAssets[idx % visualAssets.length]! : null;
    });
    await applyTemplateProject(template, resolved, { slotSlipUs, textOverrides });
  };

  const handleQuickDemoBuild = async () => {
    setLoadingDemoPack(true);
    try {
      const pack = await engineApi.createTemplateDemoPack(templateSceneIds, template.category);
      if (pack.assets.length > 0) {
        const resolved = template.slots.map((_, idx) => pack.assets[idx % pack.assets.length]!);
        await applyTemplateProject(template, resolved, { slotSlipUs, textOverrides });
        return;
      }
    } catch {
      // Fallback to single demo sample below
    } finally {
      setLoadingDemoPack(false);
    }
    await createDemoSample();
    const freshProj = useEditorStore.getState().project;
    const assets = freshProj
      ? Object.values(freshProj.assets).filter((a) => a.kind === 'video' || a.kind === 'image')
      : [];
    if (assets.length > 0) {
      const resolved = template.slots.map((_, idx) => assets[idx % assets.length]!);
      await applyTemplateProject(template, resolved, { slotSlipUs, textOverrides });
    }
  };

  return (
    <div
      style={{
        position: 'fixed',
        inset: 0,
        zIndex: 85,
        background: 'rgba(2, 6, 23, 0.72)',
        backdropFilter: 'blur(16px)',
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'center',
        padding: 20,
      }}
      onClick={() => setTemplateModalPreset(null)}
    >
      <div
        className="nle-content-surface"
        onClick={(e) => e.stopPropagation()}
        style={{
          width: 'min(820px, 95vw)',
          maxHeight: '90vh',
          display: 'flex',
          flexDirection: 'column',
          borderRadius: 20,
          overflow: 'hidden',
          border: '1px solid var(--line2)',
        }}
      >
        <div
          style={{
            padding: '14px 20px',
            backgroundColor: 'var(--side-bg)',
            borderBottom: '1px solid var(--line)',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'space-between',
            gap: 12,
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
                color: 'var(--accent)',
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'center',
                flexShrink: 0,
              }}
            >
              <Wand2 size={17} />
            </div>
            <div>
              <div style={{ fontSize: 15.5, fontWeight: 750, color: 'var(--text)' }}>{template.name}</div>
              <div style={{ fontSize: 11.5, color: 'var(--muted)', marginTop: 2 }}>{template.desc}</div>
            </div>
          </div>
          <button
            className="glass-btn"
            style={{ padding: '6px 8px' }}
            onClick={() => setTemplateModalPreset(null)}
          >
            <X size={16} />
          </button>
        </div>

        <div className="glass-scroll" style={{ padding: 18, overflowY: 'auto', display: 'flex', flexDirection: 'column', gap: 12 }}>
          <TemplateDemoPlayer
            template={template}
            height={268}
            autoPlay
            textOverrides={textOverrides}
            slotImageUrls={slotImageUrls}
            onSelectSlot={(idx) => {
              setModalTab('slots');
              setFocusedSlotIdx(idx);
            }}
          />
          <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8, fontSize: 11.5 }}>
            <span className="liquid-glass-pill" style={{ padding: '4px 10px' }}>
              Khung: <strong>{template.aspectRatio}</strong>
            </span>
            <span className="liquid-glass-pill" style={{ padding: '4px 10px' }}>
              Nhịp: <strong>{template.bpm} BPM</strong>
            </span>
            {lutInfo && (
              <span className="liquid-glass-pill" style={{ padding: '4px 10px' }}>
                3D LUT: <strong>{lutInfo.title}</strong>
              </span>
            )}
            {musicInfo && (
              <span className="liquid-glass-pill" style={{ padding: '4px 10px' }}>
                Nhạc: <strong>{musicInfo.name}</strong>
              </span>
            )}
          </div>

          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
            <div style={{ display: 'flex', gap: 5 }}>
              <button
                className={`glass-btn ${modalTab === 'slots' ? 'glass-btn-active' : ''}`}
                style={{ fontSize: 11.5 }}
                onClick={() => setModalTab('slots')}
              >
                <Film size={12} /> Cảnh ({template.slots.length} Slots)
              </button>
              <button
                className={`glass-btn ${modalTab === 'text' ? 'glass-btn-active' : ''}`}
                style={{ fontSize: 11.5 }}
                onClick={() => setModalTab('text')}
              >
                <Type size={12} /> Chữ trong Mẫu ({template.texts.length})
              </button>
            </div>
            <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
              <button
                className="glass-btn"
                onClick={() => {
                  pendingSlotIdxRef.current = 'bulk';
                  slotUploadRef.current?.click();
                }}
              >
                <Upload size={12} color="#22d3ee" /> Tải Media Từ Máy
              </button>
              <button
                className={`glass-btn ${visualAssets.length === 0 ? 'glass-btn-primary' : ''}`}
                disabled={loadingDemoPack}
                onClick={() => void handleQuickDemoBuild()}
              >
                <Sparkles size={13} /> {loadingDemoPack ? 'Đang nạp cảnh mẫu...' : 'Dùng Thử Với Cảnh Mẫu HD'}
              </button>
              {visualAssets.length > 0 && (
                <button className="glass-btn" onClick={handleAutoFill}>
                  Auto-Fill ({visualAssets.length})
                </button>
              )}
            </div>
          </div>

          <input
            ref={slotUploadRef}
            type="file"
            multiple
            accept="video/*,image/*"
            style={{ display: 'none' }}
            onChange={async (e) => {
              const files = Array.from(e.target.files ?? []);
              e.target.value = '';
              if (files.length === 0) return;
              const uploaded: MediaAsset[] = [];
              for (const f of files) {
                const a = await uploadMediaFile(f);
                if (a) uploaded.push(a);
              }
              if (uploaded.length > 0) {
                if (pendingSlotIdxRef.current === 'bulk') {
                  setSlotMap((prev) => {
                    const next = { ...prev };
                    uploaded.forEach((a, ui) => {
                      const targetSlot = ui % template.slots.length;
                      next[targetSlot] = a.id;
                    });
                    return next;
                  });
                } else {
                  const targetIdx = pendingSlotIdxRef.current;
                  setSlotMap((prev) => ({ ...prev, [targetIdx]: uploaded[0]!.id }));
                }
              }
            }}
          />

          {modalTab === 'slots' ? (
            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(2, 1fr)', gap: 10 }}>
              {template.slots.map((slot, idx) => {
                const selectedId =
                  slotMap[idx] ?? (visualAssets.length > 0 ? visualAssets[idx % visualAssets.length]!.id : '');
                const matchedAsset = visualAssets.find((a) => a.id === selectedId);
                const sceneInfo = SCENE_BY_ID[templateSceneIds[idx] ?? 'scene_neon_street'];
                const isFocused = focusedSlotIdx === idx;
                return (
                  <div
                    key={slot.id}
                    onClick={() => setFocusedSlotIdx(idx)}
                    style={{
                      padding: 10,
                      borderRadius: 12,
                      background: isFocused ? 'var(--accent-s)' : 'var(--raised)',
                      border: isFocused ? '1px solid var(--accent)' : '1px solid var(--line2)',
                      display: 'flex',
                      flexDirection: 'column',
                      gap: 7,
                    }}
                  >
                    <div style={{ display: 'flex', alignItems: 'center', gap: 9 }}>
                      <div
                        style={{
                          width: 48,
                          height: 48,
                          borderRadius: 8,
                          overflow: 'hidden',
                          flexShrink: 0,
                          position: 'relative',
                          border: '1px solid var(--line2)',
                          background: '#090b10',
                          ...(matchedAsset?.kind === 'video' && matchedAsset.thumbnailStripPath
                            ? {
                                backgroundImage: `url(${assetMediaUrl(matchedAsset.id, 'strip')})`,
                                backgroundSize: 'auto 100%',
                                backgroundPosition: 'left center',
                                backgroundRepeat: 'no-repeat',
                              }
                            : {}),
                        }}
                      >
                        {!(matchedAsset?.kind === 'video' && matchedAsset.thumbnailStripPath) && (
                          <img
                            src={
                              matchedAsset?.kind === 'image'
                                ? assetMediaUrl(matchedAsset.id, 'source')
                                : sceneInfo?.url
                            }
                            alt={slot.label}
                            style={{ width: '100%', height: '100%', objectFit: 'cover', display: 'block' }}
                          />
                        )}
                        <span
                          className="mono"
                          style={{
                            position: 'absolute',
                            bottom: 2,
                            left: 2,
                            fontSize: 8.5,
                            fontWeight: 700,
                            padding: '0.5px 4px',
                            borderRadius: 4,
                            background: 'rgba(6,8,14,0.78)',
                            color: '#fff',
                          }}
                        >
                          #{idx + 1}
                        </span>
                      </div>

                      <div style={{ minWidth: 0, flex: 1 }}>
                        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 6, fontSize: 11.5, fontWeight: 650 }}>
                          <span style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                            {slot.label}
                          </span>
                          <span className="mono" style={{ color: 'var(--cyan)', flexShrink: 0, fontSize: 10.5 }}>
                            {(slot.durationUs / US_PER_SEC).toFixed(2)}s
                          </span>
                        </div>
                        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginTop: 3, gap: 6 }}>
                          <span style={{ fontSize: 10.5, color: 'var(--text-secondary)', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                            {slot.trackRole === 'overlay' ? 'Lớp phủ (Overlay)' : `Cảnh mẫu: ${sceneInfo?.label ?? 'Studio'}`}
                          </span>
                          <button
                            className="glass-btn"
                            style={{ padding: '2px 6px', fontSize: 10 }}
                            onClick={(e) => {
                              e.stopPropagation();
                              pendingSlotIdxRef.current = idx;
                              slotUploadRef.current?.click();
                            }}
                            title="Tải video/ảnh riêng cho cảnh này"
                          >
                            <Upload size={10} /> Tải
                          </button>
                        </div>
                      </div>
                    </div>
                    <select
                      className="glass-input"
                      value={selectedId}
                      onChange={(e) => setSlotMap((prev) => ({ ...prev, [idx]: e.target.value }))}
                    >
                      {visualAssets.length === 0 && <option value="">-- Đang dùng cảnh mẫu HD · Bấm Tải để thay clip --</option>}
                      {visualAssets.map((a) => (
                        <option key={a.id} value={a.id}>
                          {a.name} ({(a.durationUs / US_PER_SEC).toFixed(1)}s)
                        </option>
                      ))}
                    </select>
                    {(() => {
                      const maxSlipSec = Math.max(0, ((matchedAsset?.durationUs ?? 0) - slot.durationUs) / US_PER_SEC);
                      if (!matchedAsset || maxSlipSec <= 0.2) return null;
                      const curSlipSec = (slotSlipUs[idx] ?? 0) / US_PER_SEC;
                      return (
                        <div style={{ display: 'flex', alignItems: 'center', gap: 8, fontSize: 10.5, color: 'var(--text-secondary)' }}>
                          <span className="mono" style={{ whiteSpace: 'nowrap', flexShrink: 0 }}>In: {curSlipSec.toFixed(1)}s</span>
                          <input
                            type="range"
                            className="glass-slider"
                            style={{ flex: 1, minWidth: 0 }}
                            min={0}
                            max={maxSlipSec}
                            step={0.1}
                            value={curSlipSec}
                            onChange={(e) => setSlotSlipUs((prev) => ({ ...prev, [idx]: Math.round(Number(e.target.value) * US_PER_SEC) }))}
                          />
                        </div>
                      );
                    })()}
                    <div style={{ fontSize: 10, color: '#cbd5e1', display: 'flex', gap: 5, flexWrap: 'wrap', alignItems: 'center' }}>
                      {slot.transitionId && <span style={{ background: 'rgba(255,255,255,0.08)', padding: '1px 6px', borderRadius: 5 }}>⇄ {slot.transitionId}</span>}
                      {slot.vfxId && <span style={{ background: 'rgba(255,255,255,0.08)', padding: '1px 6px', borderRadius: 5, display: 'inline-flex', alignItems: 'center', gap: 3 }}><Sparkles size={10} color="#38bdf8" /> {slot.vfxId}</span>}
                      {slot.speedMode === 'curve' && <span style={{ background: 'rgba(255,255,255,0.08)', padding: '1px 6px', borderRadius: 5, display: 'inline-flex', alignItems: 'center', gap: 3 }}><Zap size={10} color="#fbbf24" /> Curve ({slot.speedPreset})</span>}
                      {slot.kenBurnsZoom && <span style={{ background: 'rgba(255,255,255,0.08)', padding: '1px 6px', borderRadius: 5, display: 'inline-flex', alignItems: 'center', gap: 3 }}><ZoomIn size={10} color="#34d399" /> Ken Burns</span>}
                    </div>
                  </div>
                );
              })}
            </div>
          ) : (
            <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
              {template.texts.length === 0 ? (
                <div style={{ padding: 20, textAlign: 'center', fontSize: 12, color: 'var(--text-secondary)' }}>
                  Mẫu này không có lớp chữ mặc định — bạn có thể tự thêm chữ trên Timeline sau khi dựng.
                </div>
              ) : (
                template.texts.map((ts, ti) => (
                  <div
                    key={ti}
                    style={{
                      padding: 10,
                      borderRadius: 12,
                      background: 'var(--raised)',
                      border: '1px solid var(--line2)',
                      display: 'flex',
                      flexDirection: 'column',
                      gap: 6,
                    }}
                  >
                    <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: 11, color: 'var(--amber)', fontWeight: 700 }}>
                      <span>Dòng chữ #{ti + 1} {ts.karaoke ? '· Karaoke Pop' : '· Tiêu đề'}</span>
                      <span className="mono" style={{ color: 'var(--text-secondary)' }}>
                        {(ts.startUs / US_PER_SEC).toFixed(1)}s → {((ts.startUs + ts.durationUs) / US_PER_SEC).toFixed(1)}s
                      </span>
                    </div>
                    <input
                      className="glass-input"
                      value={textOverrides[ti] ?? ts.text}
                      onChange={(e) => setTextOverrides((prev) => ({ ...prev, [ti]: e.target.value }))}
                      placeholder={ts.text}
                    />
                  </div>
                ))
              )}
            </div>
          )}
        </div>

        <div
          style={{
            padding: '12px 18px',
            borderTop: '1px solid var(--line)',
            display: 'flex',
            justifyContent: 'flex-end',
            gap: 10,
          }}
        >
          <button className="glass-btn" onClick={() => setTemplateModalPreset(null)}>
            Hủy
          </button>
          <button
            className="glass-btn glass-btn-primary"
            disabled={visualAssets.length === 0}
            onClick={() => void handleBuild()}
          >
            <Film size={14} /> Tạo Video Ngay (Full Timeline)
          </button>
        </div>
      </div>
    </div>
  );
};
