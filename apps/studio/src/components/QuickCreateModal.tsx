import { matchesTemplate } from '../engine/templateWorkflow';
import React, { useMemo, useState } from 'react';
import {
  FileText,
  Film,
  Heart,
  Layers,
  Mic,
  Music,
  Play,
  Search,
  Sparkles,
  Wand2,
  X,
  Zap,
} from 'lucide-react';
import {
  AUDIO_MUSIC_CATALOG,
  SCRIPT_BLUEPRINTS,
  parseScriptToScenes,
} from '@t-capcut/presets/core';
import { LUTS_CATALOG } from '@t-capcut/presets/luts';
import { SUB_TEMPLATES_CATALOG, TEXT_TEMPLATES_CATALOG, type AutoMontageStyle } from '@t-capcut/presets/sub-templates';
import {
  TEMPLATE_CATEGORIES,
  VIDEO_TEMPLATES_CATALOG,
  type VideoTemplatePreset,
} from '@t-capcut/presets/templates';
import type { AspectRatioPreset, MediaAsset } from '@t-capcut/schema';
import { useEditorStore } from '../store/useEditorStore';
import { TemplateRealPreview } from './TemplateRealPreview';
import { TemplateVideoCard } from './TemplateVideoCard';

const MONTAGE_STYLES: Array<{ id: AutoMontageStyle; name: string; desc: string }> = [
  { id: 'velocity', name: 'Velocity Beat', desc: 'Cắt 2 phách/nhịp, tốc độ cao chuẩn TikTok trend' },
  { id: 'hypercut', name: 'Hypercut 1-Beat', desc: 'Cắt từng phách cực gắt cho Highlight / Gym / Gaming' },
  { id: 'commercial', name: 'Commercial Shop', desc: 'Nhịp bán hàng gọn gàng, sạch sẽ, tôn sản phẩm' },
  { id: 'vlog', name: 'Aesthetic Vlog', desc: 'Chuyển cảnh mềm 4 phách, màu pastel nhẹ nhàng' },
  { id: 'cinematic', name: 'Cinematic Film', desc: 'Nhịp 6 phách điện ảnh, LUT Kodak 2383 & Light Leak' },
  { id: 'polaroid', name: 'Polaroid Diary', desc: 'Nhịp 3 phách ấm áp kiểu nhật ký ảnh phim' },
];

export const QuickCreateModal: React.FC = () => {
  const open = useEditorStore((s) => s.quickCreateOpen);
  const tab = useEditorStore((s) => s.quickCreateTab);
  const setOpen = useEditorStore((s) => s.setQuickCreateOpen);
  const project = useEditorStore((s) => s.project);
  const brandKits = useEditorStore((s) => s.brandKits);
  const favoritePresetIds = useEditorStore((s) => s.favoritePresetIds);
  const toggleFavoritePreset = useEditorStore((s) => s.toggleFavoritePreset);
  const busyTask = useEditorStore((s) => s.busyTask);
  const runQuickCreateTemplate = useEditorStore((s) => s.runQuickCreateTemplate);
  const runScriptToVideo = useEditorStore((s) => s.runScriptToVideo);
  const runAutoBeatMontage = useEditorStore((s) => s.runAutoBeatMontage);
  const insertSubTemplate = useEditorStore((s) => s.insertSubTemplate);
  const setTemplateModalPreset = useEditorStore((s) => s.setTemplateModalPreset);

  // Mode 1: Template Fast-Fill state
  const [cat, setCat] = useState<string>('all');
  const [ratioFilter, setRatioFilter] = useState<string>('all');
  const [query, setQuery] = useState('');
  const [onlyFavs, setOnlyFavs] = useState(false);
  const [visibleLimit, setVisibleLimit] = useState(36);
  const [selectedTpl, setSelectedTpl] = useState<VideoTemplatePreset>(
    () => VIDEO_TEMPLATES_CATALOG.find((t) => t.id === 'tpl_v7_tiktok_shop_live') ?? VIDEO_TEMPLATES_CATALOG[0]!
  );
  const [textOverrides, setTextOverrides] = useState<Record<number, string>>({});
  const [selectedBrandKitId, setSelectedBrandKitId] = useState<string>('');
  const [createNewProj, setCreateNewProj] = useState<boolean>(true);
  const [projName, setProjName] = useState<string>('');
  const [pickedAssetIds, setPickedAssetIds] = useState<string[]>([]);

  // Mode 2: Script-to-Video state
  const [scriptText, setScriptText] = useState<string>(SCRIPT_BLUEPRINTS[0]!.sampleScript);
  const [scriptRatio, setScriptRatio] = useState<'9:16' | '16:9' | '1:1'>('9:16');
  const [scriptLang, setScriptLang] = useState<'vi' | 'en'>('vi');
  const [genVoice, setGenVoice] = useState<boolean>(true);
  const [scriptLutId, setScriptLutId] = useState<string>('lut_minimal_bright');
  const [scriptMusicId, setScriptMusicId] = useState<string>('mus_vlog_morning');
  const [scriptTitle, setScriptTitle] = useState<string>('Video AI Từ Kịch Bản');

  // Mode 3: Auto-Beat Montage state
  const [montageStyle, setMontageStyle] = useState<AutoMontageStyle>('velocity');
  const [montageMusicId, setMontageMusicId] = useState<string>(AUDIO_MUSIC_CATALOG[3]?.id ?? AUDIO_MUSIC_CATALOG[0]!.id);
  const [montageTitle, setMontageTitle] = useState<string>('AUTO-BEAT HIGHLIGHT');
  const [montageRatio, setMontageRatio] = useState<Exclude<AspectRatioPreset, 'custom'>>('9:16');

  const projectVisualAssets = useMemo(
    () => Object.values(project?.assets ?? {}).filter((a) => a.kind === 'video' || a.kind === 'image'),
    [project]
  );

  const pickedSlotAssets = useMemo<Array<MediaAsset | null>>(() => {
    if (pickedAssetIds.length === 0) return selectedTpl.slots.map(() => null);
    return selectedTpl.slots.map((_, idx) => {
      const aid = pickedAssetIds[idx % pickedAssetIds.length];
      return projectVisualAssets.find((a) => a.id === aid) ?? null;
    });
  }, [pickedAssetIds, projectVisualAssets, selectedTpl]);

  const filteredTemplates = useMemo(() => {
    const q = query.trim().toLowerCase();
    return VIDEO_TEMPLATES_CATALOG.filter((t) => {
      if (onlyFavs && !favoritePresetIds.includes(t.id)) return false;
      if (cat !== 'all' && t.category !== cat) return false;
      if (ratioFilter !== 'all' && t.aspectRatio !== ratioFilter) return false;
      if (!q) return true;
      return matchesTemplate(t,q);
    });
  }, [cat, ratioFilter, query, onlyFavs, favoritePresetIds]);

  const parsedScenes = useMemo(() => parseScriptToScenes(scriptText), [scriptText]);
  const estTotalSec = useMemo(() => parsedScenes.reduce((s, sc) => s + sc.durationSec, 0), [parsedScenes]);

  if (!open) return null;

  const toggleAssetPick = (id: string) => {
    setPickedAssetIds((prev) => (prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id]));
  };

  return (
    <div className="v7-modal-backdrop" onClick={() => setOpen(false)}>
      <div
        className="liquid-glass-modal"
        onClick={(e) => e.stopPropagation()}
        style={{
          width: 'min(1140px, 94vw)',
          height: 'min(800px, 90vh)',
          display: 'flex',
          flexDirection: 'column',
          overflow: 'hidden',
        }}
      >
        {/* Header */}
        <div
          style={{
            padding: '14px 18px',
            borderBottom: '1px solid var(--line)',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'space-between',
            gap: 12,
          }}
        >
          <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
            <Zap size={17} style={{ color: 'var(--accent)' }} />
            <div>
              <div style={{ fontSize: 15, fontWeight: 700, letterSpacing: '-0.015em' }}>
                Quick Create Studio — Dựng Video Thần Tốc
              </div>
              <div style={{ fontSize: 11.5, color: 'var(--muted)' }}>
                {VIDEO_TEMPLATES_CATALOG.length} mẫu dựng đa lớp · {SUB_TEMPLATES_CATALOG.length} khối chèn nhanh · AI Kịch Bản → Video · Auto-Beat Montage (100% Offline)
              </div>
            </div>
          </div>

          <div className="v7-seg">
            <button
              className={`v7-seg-btn ${tab === 'templates' ? 'active' : ''}`}
              onClick={() => setOpen(true, 'templates')}
            >
              Mẫu Làm Nhanh ({VIDEO_TEMPLATES_CATALOG.length})
            </button>
            <button
              className={`v7-seg-btn ${tab === 'script' ? 'active' : ''}`}
              onClick={() => setOpen(true, 'script')}
            >
              AI Kịch Bản → Video
            </button>
            <button
              className={`v7-seg-btn ${tab === 'montage' ? 'active' : ''}`}
              onClick={() => setOpen(true, 'montage')}
            >
              Auto-Beat & Khối Chèn
            </button>
          </div>

          <button className="glass-btn" onClick={() => setOpen(false)} aria-label="Đóng">
            <X size={14} />
          </button>
        </div>

        {/* Body */}
        {tab === 'templates' && (
          <div style={{ flex: 1, display: 'grid', gridTemplateColumns: 'minmax(0, 1fr) 396px', minHeight: 0, overflow: 'hidden' }}>
            {/* Left: Filter + Template Grid */}
            <div style={{ display: 'flex', flexDirection: 'column', minWidth: 0, minHeight: 0, overflow: 'hidden', borderRight: '1px solid var(--line)' }}>
              <div style={{ padding: '12px 16px', display: 'flex', flexDirection: 'column', gap: 9, borderBottom: '1px solid var(--line)' }}>
                <div style={{ display: 'flex', gap: 8, alignItems: 'center' }}>
                  <div style={{ position: 'relative', flex: 1 }}>
                    <Search size={13} style={{ position: 'absolute', left: 10, top: 9, color: 'var(--dim)' }} />
                    <input
                      className="glass-input"
                      style={{ paddingLeft: 30 }}
                      placeholder="Tìm mẫu: TikTok Shop, BĐS, Cafe, Podcast, AI Keynote, Top 5..."
                      value={query}
                      onChange={(e) => setQuery(e.target.value)}
                    />
                  </div>
                  <select
                    className="glass-select"
                    style={{ width: 104 }}
                    value={ratioFilter}
                    onChange={(e) => setRatioFilter(e.target.value)}
                  >
                    <option value="all">Mọi tỷ lệ</option>
                    <option value="9:16">9:16 Dọc</option>
                    <option value="16:9">16:9 Ngang</option>
                    <option value="1:1">1:1 Vuông</option>
                    <option value="4:3">4:3</option><option value="2.35:1">2.35:1</option>
                  </select>
                  <button
                    className={`glass-btn ${onlyFavs ? 'glass-btn-active' : ''}`}
                    onClick={() => setOnlyFavs(!onlyFavs)}
                    title="Chỉ hiện mẫu yêu thích"
                  >
                    <Heart size={13} /> Lưu
                  </button>
                </div>

                <div className="glass-scroll" style={{ display: 'flex', gap: 5, overflowX: 'auto', paddingBottom: 4, flexWrap: 'nowrap' }}>
                  {TEMPLATE_CATEGORIES.map((c) => (
                    <button
                      key={c.id}
                      className={`glass-btn ${cat === c.id ? 'glass-btn-active' : ''}`}
                      style={{ padding: '3px 9px', fontSize: 11.5, borderRadius: 99, flexShrink: 0, whiteSpace: 'nowrap' }}
                      onClick={() => setCat(c.id)}
                    >
                      {c.label}
                    </button>
                  ))}
                </div>
              </div>

              <div
                className="glass-scroll"
                style={{
                  flex: 1,
                  minHeight: 0,
                  overflowY: 'auto',
                  overflowX: 'hidden',
                  padding: 14,
                }}
              >
                <div
                  style={{
                    display: 'grid',
                    gridTemplateColumns: 'repeat(3, minmax(0, 1fr))',
                    gap: 12,
                    alignItems: 'stretch',
                  }}
                >
                {filteredTemplates.slice(0, visibleLimit).map((tpl) => {
                  const isSel = selectedTpl.id === tpl.id;
                  const isFav = favoritePresetIds.includes(tpl.id);
                  const mainSlots = tpl.slots.filter((s) => s.trackRole !== 'overlay');
                  const totalSec = (
                    (mainSlots.length > 0 ? mainSlots : tpl.slots).reduce((m, s) => m + s.durationUs, 0) / 1_000_000
                  ).toFixed(1);
                  return (
                    <div
                      key={tpl.id}
                      className="v7-card"
                      onClick={() => {
                        setSelectedTpl(tpl);
                        setTextOverrides({});
                        setProjName(tpl.name);
                      }}
                      style={{
                        position: 'relative',
                        height: 244,
                        borderRadius: 13,
                        overflow: 'hidden',
                        cursor: 'pointer',
                        background: '#090b10',
                        border: isSel ? '2px solid var(--accent)' : '1px solid var(--line2)',
                        boxShadow: isSel ? '0 0 0 2px rgba(10, 132, 255, 0.25)' : undefined,
                      }}
                    >
                      <TemplateVideoCard
                        template={tpl}
                        height={244}
                        autoPlayOnVisible
                        showPlayHint={false}
                      />
                      <div style={{ position: 'absolute', top: 7, left: 7, right: 7, display: 'flex', justifyContent: 'space-between', alignItems: 'center', pointerEvents: 'none' }}>
                        <span
                          className="mono"
                          style={{
                            fontSize: 9.5,
                            fontWeight: 700,
                            background: 'rgba(8,10,16,0.72)',
                            backdropFilter: 'blur(6px)',
                            border: '1px solid rgba(255,255,255,0.12)',
                            color: '#fff',
                            padding: '1.5px 6px',
                            borderRadius: 5,
                          }}
                        >
                          {tpl.aspectRatio} · {totalSec}s
                        </span>
                        <div style={{ display: 'flex', alignItems: 'center', gap: 4, pointerEvents: 'auto' }}>
                          <button
                            className="glass-btn"
                            style={{ padding: '3px 5px', border: '1px solid rgba(255,255,255,0.12)', background: 'rgba(8,10,16,0.62)' }}
                            onClick={(e) => {
                              e.stopPropagation();
                              toggleFavoritePreset(tpl.id);
                            }}
                            title="Yêu thích"
                          >
                            <Heart size={11} fill={isFav ? 'var(--rose)' : 'none'} color={isFav ? 'var(--rose)' : '#e2e8f0'} />
                          </button>
                        </div>
                      </div>
                      <div
                        style={{
                          position: 'absolute',
                          left: 0,
                          right: 0,
                          bottom: 0,
                          padding: '32px 9px 8px',
                          background: 'linear-gradient(to top, rgba(4,6,12,0.95) 0%, rgba(4,6,12,0.58) 58%, transparent 100%)',
                          pointerEvents: 'none',
                        }}
                      >
                        <div
                          style={{
                            fontSize: 12,
                            fontWeight: 700,
                            lineHeight: 1.25,
                            color: '#fff',
                            display: '-webkit-box',
                            WebkitLineClamp: 2,
                            WebkitBoxOrient: 'vertical',
                            overflow: 'hidden',
                            textShadow: '0 1px 4px rgba(0,0,0,0.85)',
                          }}
                          title={tpl.name}
                        >
                          {tpl.name}
                        </div>
                        <div className="mono" style={{ display: 'flex', gap: 5, marginTop: 3, fontSize: 9.5, color: 'rgba(226,232,240,0.82)' }}>
                          <span>{tpl.slots.length} cảnh</span>
                          <span>·</span>
                          <span>{tpl.bpm} BPM</span>
                        </div>
                      </div>
                    </div>
                  );
                })}
                </div>
                {filteredTemplates.length > visibleLimit && (
                  <div style={{ display: 'flex', justifyContent: 'center', paddingTop: 12 }}>
                    <button
                      className="glass-btn"
                      style={{ padding: '6px 16px', fontSize: 11.5, fontWeight: 600 }}
                      onClick={() => setVisibleLimit((v) => v + 36)}
                    >
                      Xem thêm (+36 · còn {filteredTemplates.length - visibleLimit} mẫu)
                    </button>
                  </div>
                )}
              </div>
            </div>

            {/* Right: Instant Fast-Fill Configurator with Sticky Bottom CTA Footer */}
            <div style={{ display: 'flex', flexDirection: 'column', minWidth: 0, minHeight: 0, overflow: 'hidden' }}>
              <div className="glass-scroll" style={{ flex: 1, minHeight: 0, padding: '14px 16px', overflowY: 'auto', display: 'flex', flexDirection: 'column', gap: 11 }}>
                <TemplateRealPreview
                  template={selectedTpl}
                  height={216}
                  autoPlay
                  textOverrides={textOverrides}
                  slotAssets={pickedSlotAssets}
                />
              <div>
                <div style={{ fontSize: 11, fontWeight: 600, color: 'var(--muted)', textTransform: 'uppercase', letterSpacing: '0.05em' }}>
                  Cấu Hình Nhanh Mẫu Đang Chọn
                </div>
                <div style={{ fontSize: 15, fontWeight: 700, marginTop: 3 }}>{selectedTpl.name}</div>
                <div style={{ fontSize: 12, color: 'var(--muted)', marginTop: 2 }}>{selectedTpl.desc}</div>
              </div>

              <div>
                <label style={{ fontSize: 11.5, fontWeight: 600, color: 'var(--muted)', display: 'block', marginBottom: 4 }}>
                  Tên dự án
                </label>
                <input
                  className="glass-input"
                  value={projName}
                  placeholder={selectedTpl.name}
                  onChange={(e) => setProjName(e.target.value)}
                />
              </div>

              {/* Text Slot Batch Replacement */}
              {selectedTpl.texts.length > 0 && (
                <div style={{ display: 'flex', flexDirection: 'column', gap: 7 }}>
                  <div style={{ fontSize: 11.5, fontWeight: 600, color: 'var(--muted)' }}>
                    Sửa Nhanh Nội Dung Chữ ({selectedTpl.texts.length} dòng)
                  </div>
                  {selectedTpl.texts.map((tx, idx) => (
                    <input
                      key={idx}
                      className="glass-input"
                      placeholder={tx.text}
                      value={textOverrides[idx] ?? ''}
                      onChange={(e) => setTextOverrides((prev) => ({ ...prev, [idx]: e.target.value }))}
                    />
                  ))}
                </div>
              )}

              {/* Media Slots */}
              <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
                <div style={{ fontSize: 11.5, fontWeight: 600, color: 'var(--muted)' }}>
                  Chọn Media ({pickedAssetIds.length > 0 ? `${pickedAssetIds.length} đã chọn` : 'Tự điền cảnh Demo/Stock HD'})
                </div>
                {projectVisualAssets.length > 0 ? (
                  <div style={{ display: 'flex', flexWrap: 'wrap', gap: 5 }}>
                    {projectVisualAssets.map((a) => {
                      const active = pickedAssetIds.includes(a.id);
                      return (
                        <button
                          key={a.id}
                          className={`glass-btn ${active ? 'glass-btn-active' : ''}`}
                          style={{ fontSize: 11, padding: '3px 8px', maxWidth: 176 }}
                          onClick={() => toggleAssetPick(a.id)}
                          title={a.name}
                        >
                          <Film size={11} style={{ flexShrink: 0 }} />
                          <span style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{a.name}</span>
                        </button>
                      );
                    })}
                  </div>
                ) : (
                  <div style={{ fontSize: 11.5, color: 'var(--dim)' }}>
                    Chưa có file media trong dự án — hệ thống sẽ tự ghép bộ cảnh quay mẫu HD sẵn có để bạn xem ngay và đổi clip sau 1 click.
                  </div>
                )}
              </div>

              {/* Brand Kit */}
              <div>
                <label style={{ fontSize: 11.5, fontWeight: 600, color: 'var(--muted)', display: 'block', marginBottom: 4 }}>
                  Bộ Nhận Diện Thương Hiệu (Brand Kit)
                </label>
                <select
                  className="glass-select"
                  value={selectedBrandKitId}
                  onChange={(e) => setSelectedBrandKitId(e.target.value)}
                >
                  <option value="">Giữ phong cách gốc của mẫu</option>
                  {brandKits.map((bk) => (
                    <option key={bk.id} value={bk.id}>
                      {bk.name} {bk.handleText ? `(${bk.handleText})` : ''}
                    </option>
                  ))}
                </select>
              </div>

              <label style={{ display: 'flex', alignItems: 'center', gap: 8, fontSize: 12, color: 'var(--muted)', cursor: 'pointer' }}>
                <input type="checkbox" checked={createNewProj} onChange={(e) => setCreateNewProj(e.target.checked)} />
                Tạo thành dự án mới (không ghi đè timeline đang mở)
              </label>
              </div>

              <div
                style={{
                  flexShrink: 0,
                  padding: '11px 16px',
                  borderTop: '1px solid var(--line)',
                  background: 'var(--side-bg)',
                  display: 'flex',
                  flexDirection: 'column',
                  gap: 7,
                }}
              >
                <button
                  className="glass-btn glass-btn-primary"
                  style={{ width: '100%', padding: '10px 14px', fontSize: 13, justifyContent: 'center' }}
                  disabled={Boolean(busyTask)}
                  onClick={() =>
                    void runQuickCreateTemplate({
                      templateId: selectedTpl.id,
                      projectName: projName.trim() || selectedTpl.name,
                      assetIds: pickedAssetIds.length > 0 ? pickedAssetIds : undefined,
                      textOverrides,
                      brandKitId: selectedBrandKitId || undefined,
                      createNew: createNewProj,
                    })
                  }
                >
                  <Play size={14} /> Tạo Video Ngay ({selectedTpl.slots.length} Cảnh · 1 Click)
                </button>
                <button
                  className="glass-btn"
                  style={{ width: '100%', padding: '7px 12px', fontSize: 11.5, justifyContent: 'center' }}
                  onClick={() => {
                    setOpen(false);
                    setTemplateModalPreset(selectedTpl);
                  }}
                >
                  <Sparkles size={13} /> Mở Studio Thay Từng Cảnh Kiểu CapCut →
                </button>
              </div>
            </div>
          </div>
        )}

        {tab === 'script' && (
          <div style={{ flex: 1, display: 'grid', gridTemplateColumns: '1fr 370px', minHeight: 0 }}>
            <div style={{ padding: 16, display: 'flex', flexDirection: 'column', gap: 10, borderRight: '1px solid var(--line)', minHeight: 0 }}>
              <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 8 }}>
                <div style={{ fontSize: 12.5, fontWeight: 650, display: 'flex', alignItems: 'center', gap: 6 }}>
                  <FileText size={14} style={{ color: 'var(--accent)' }} /> Công Thức Kịch Bản Nhanh
                </div>
                <div style={{ display: 'flex', gap: 5, flexWrap: 'wrap' }}>
                  {SCRIPT_BLUEPRINTS.map((bp) => (
                    <button
                      key={bp.id}
                      className="glass-btn"
                      style={{ fontSize: 11, padding: '3px 8px', borderRadius: 99 }}
                      onClick={() => {
                        setScriptText(bp.sampleScript);
                        setScriptRatio(bp.aspectRatio);
                        setScriptLang(bp.language);
                        setScriptLutId(bp.recommendedLutId);
                        setScriptMusicId(bp.recommendedMusicId);
                        setScriptTitle(bp.name);
                      }}
                    >
                      {bp.name.split('(')[0]!.trim()}
                    </button>
                  ))}
                </div>
              </div>

              <textarea
                className="glass-textarea glass-scroll"
                style={{ flex: 1, resize: 'none', fontSize: 13, lineHeight: 1.55 }}
                value={scriptText}
                onChange={(e) => setScriptText(e.target.value)}
                placeholder="Dán kịch bản tiếng Việt hoặc tiếng Anh (mỗi dòng hoặc thẻ [Hook], [Body], [CTA] sẽ tự động thành 1 phân cảnh)..."
              />

              <div className="v7-card" style={{ padding: 10, maxHeight: 165, overflowY: 'auto' }}>
                <div style={{ fontSize: 11.5, fontWeight: 650, color: 'var(--muted)', marginBottom: 6, display: 'flex', justifyContent: 'space-between' }}>
                  <span>Xem trước phân cảnh tự động ({parsedScenes.length} cảnh)</span>
                  <span className="mono">~{estTotalSec.toFixed(1)}s</span>
                </div>
                <div style={{ display: 'flex', flexDirection: 'column', gap: 5 }}>
                  {parsedScenes.map((sc) => (
                    <div key={sc.index} style={{ display: 'flex', justifyContent: 'space-between', gap: 10, fontSize: 12 }}>
                      <span style={{ color: 'var(--accent)', fontWeight: 650, minWidth: 74 }}>[{sc.heading}]</span>
                      <span style={{ flex: 1, color: 'var(--text)', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                        {sc.narration}
                      </span>
                      <span className="mono" style={{ color: 'var(--dim)' }}>{sc.durationSec.toFixed(1)}s</span>
                    </div>
                  ))}
                </div>
              </div>
            </div>

            <div className="glass-scroll" style={{ padding: 16, overflowY: 'auto', display: 'flex', flexDirection: 'column', gap: 12 }}>
              <div style={{ fontSize: 14, fontWeight: 700, display: 'flex', alignItems: 'center', gap: 6 }}>
                <Sparkles size={15} style={{ color: 'var(--accent)' }} /> Cài Đặt Đạo Diễn AI
              </div>

              <div>
                <label style={{ fontSize: 11.5, fontWeight: 600, color: 'var(--muted)', display: 'block', marginBottom: 4 }}>Tên dự án</label>
                <input className="glass-input" value={scriptTitle} onChange={(e) => setScriptTitle(e.target.value)} />
              </div>

              <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 8 }}>
                <div>
                  <label style={{ fontSize: 11.5, fontWeight: 600, color: 'var(--muted)', display: 'block', marginBottom: 4 }}>Tỷ lệ khung hình</label>
                  <select className="glass-select" value={scriptRatio} onChange={(e) => setScriptRatio(e.target.value as '9:16' | '16:9' | '1:1')}>
                    <option value="9:16">9:16 (TikTok/Shorts)</option>
                    <option value="16:9">16:9 (YouTube)</option>
                    <option value="1:1">1:1 (Vuông)</option>
                  </select>
                </div>
                <div>
                  <label style={{ fontSize: 11.5, fontWeight: 600, color: 'var(--muted)', display: 'block', marginBottom: 4 }}>Ngôn ngữ đọc</label>
                  <select className="glass-select" value={scriptLang} onChange={(e) => setScriptLang(e.target.value as 'vi' | 'en')}>
                    <option value="vi">Tiếng Việt</option>
                    <option value="en">English</option>
                  </select>
                </div>
              </div>

              <label className="v7-card" style={{ padding: 10, display: 'flex', alignItems: 'center', gap: 9, cursor: 'pointer' }}>
                <input type="checkbox" checked={genVoice} onChange={(e) => setGenVoice(e.target.checked)} />
                <Mic size={14} style={{ color: 'var(--accent)' }} />
                <div>
                  <div style={{ fontSize: 12.5, fontWeight: 600 }}>Tạo Giọng Đọc AI Offline (macOS TTS)</div>
                  <div style={{ fontSize: 11, color: 'var(--muted)' }}>Tự căn thời lượng cảnh khớp giọng nói + nhạc nền Auto-Ducking</div>
                </div>
              </label>

              <div>
                <label style={{ fontSize: 11.5, fontWeight: 600, color: 'var(--muted)', display: 'block', marginBottom: 4 }}>Màu Phim (3D LUT)</label>
                <select className="glass-select" value={scriptLutId} onChange={(e) => setScriptLutId(e.target.value)}>
                  {LUTS_CATALOG.slice(0, 20).map((l) => (
                    <option key={l.id} value={l.id}>{l.title} ({l.categoryLabel})</option>
                  ))}
                </select>
              </div>

              <div>
                <label style={{ fontSize: 11.5, fontWeight: 600, color: 'var(--muted)', display: 'block', marginBottom: 4 }}>Nhạc Nền (Auto-Ducking)</label>
                <select className="glass-select" value={scriptMusicId} onChange={(e) => setScriptMusicId(e.target.value)}>
                  {AUDIO_MUSIC_CATALOG.slice(0, 20).map((m) => (
                    <option key={m.id} value={m.id}>{m.name} ({m.bpm} BPM)</option>
                  ))}
                </select>
              </div>

              <div>
                <label style={{ fontSize: 11.5, fontWeight: 600, color: 'var(--muted)', display: 'block', marginBottom: 4 }}>Brand Kit</label>
                <select className="glass-select" value={selectedBrandKitId} onChange={(e) => setSelectedBrandKitId(e.target.value)}>
                  <option value="">Mặc định (Karaoke Hormozi)</option>
                  {brandKits.map((bk) => (
                    <option key={bk.id} value={bk.id}>{bk.name}</option>
                  ))}
                </select>
              </div>

              <button
                className="glass-btn glass-btn-primary"
                style={{ width: '100%', padding: '10px 14px', fontSize: 13, marginTop: 'auto' }}
                disabled={Boolean(busyTask) || parsedScenes.length === 0}
                onClick={() =>
                  void runScriptToVideo({
                    scriptText,
                    projectName: scriptTitle,
                    aspectRatio: scriptRatio,
                    language: scriptLang,
                    generateVoiceover: genVoice,
                    lutId: scriptLutId,
                    musicId: scriptMusicId,
                    brandKitId: selectedBrandKitId || undefined,
                    createNew: true,
                  })
                }
              >
                <Wand2 size={14} /> Dựng Video Từ Kịch Bản ({parsedScenes.length} Cảnh)
              </button>
            </div>
          </div>
        )}

        {tab === 'montage' && (
          <div style={{ flex: 1, display: 'grid', gridTemplateColumns: '1fr 1fr', minHeight: 0 }}>
            {/* Left: Auto-Beat Montage */}
            <div className="glass-scroll" style={{ padding: 16, overflowY: 'auto', borderRight: '1px solid var(--line)', display: 'flex', flexDirection: 'column', gap: 12 }}>
              <div style={{ fontSize: 14, fontWeight: 700, display: 'flex', alignItems: 'center', gap: 6 }}>
                <Music size={15} style={{ color: 'var(--accent)' }} /> Auto-Beat Montage (6 Phong Cách)
              </div>
              <div style={{ fontSize: 12, color: 'var(--muted)' }}>
                Tự động xếp toàn bộ ảnh/video trong dự án hiện tại ({projectVisualAssets.length} file) khớp chính xác từng nhịp trống BPM + hiệu ứng chuyển cảnh & rung theo beat.
              </div>
              <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 8 }}>
                {MONTAGE_STYLES.map((ms) => (
                  <div
                    key={ms.id}
                    className="v7-card"
                    onClick={() => setMontageStyle(ms.id)}
                    style={{
                      padding: 10,
                      cursor: 'pointer',
                      borderColor: montageStyle === ms.id ? 'var(--accent)' : undefined,
                      backgroundColor: montageStyle === ms.id ? 'var(--accent-s)' : undefined,
                    }}
                  >
                    <div style={{ fontSize: 12.5, fontWeight: 650 }}>{ms.name}</div>
                    <div style={{ fontSize: 11, color: 'var(--muted)', marginTop: 2 }}>{ms.desc}</div>
                  </div>
                ))}
              </div>
              <div style={{ display: 'grid', gridTemplateColumns: '1fr 110px', gap: 8 }}>
                <div>
                  <label style={{ fontSize: 11.5, fontWeight: 600, color: 'var(--muted)', display: 'block', marginBottom: 4 }}>Bài nhạc Beat-Sync</label>
                  <select className="glass-select" value={montageMusicId} onChange={(e) => setMontageMusicId(e.target.value)}>
                    {AUDIO_MUSIC_CATALOG.map((m) => (
                      <option key={m.id} value={m.id}>{m.name} ({m.bpm} BPM)</option>
                    ))}
                  </select>
                </div>
                <div>
                  <label style={{ fontSize: 11.5, fontWeight: 600, color: 'var(--muted)', display: 'block', marginBottom: 4 }}>Tỷ lệ</label>
                  <select className="glass-select" value={montageRatio} onChange={(e) => setMontageRatio(e.target.value as Exclude<AspectRatioPreset, 'custom'>)}>
                    <option value="9:16">9:16</option>
                    <option value="16:9">16:9</option>
                    <option value="1:1">1:1</option>
                  </select>
                </div>
              </div>
              <div>
                <label style={{ fontSize: 11.5, fontWeight: 600, color: 'var(--muted)', display: 'block', marginBottom: 4 }}>Tiêu đề mở màn</label>
                <input className="glass-input" value={montageTitle} onChange={(e) => setMontageTitle(e.target.value)} />
              </div>
              <button
                className="glass-btn glass-btn-primary"
                style={{ width: '100%', padding: '10px 14px', fontSize: 13 }}
                disabled={Boolean(busyTask)}
                onClick={() =>
                  void runAutoBeatMontage({
                    style: montageStyle,
                    musicPreset: AUDIO_MUSIC_CATALOG.find((m) => m.id === montageMusicId) ?? null,
                    titleText: montageTitle,
                    aspectRatio: montageRatio,
                  })
                }
              >
                <Zap size={14} /> Dựng Auto-Beat Montage Ngay
              </button>
            </div>

            {/* Right: 32 Modular Sub-Templates */}
            <div className="glass-scroll" style={{ padding: 16, overflowY: 'auto', display: 'flex', flexDirection: 'column', gap: 10 }}>
              <div style={{ fontSize: 14, fontWeight: 700, display: 'flex', alignItems: 'center', gap: 6 }}>
                <Layers size={15} style={{ color: 'var(--accent)' }} /> Khối Chèn Nhanh Vào Playhead ({SUB_TEMPLATES_CATALOG.length})
              </div>
              <div style={{ fontSize: 12, color: 'var(--muted)' }}>
                Bấm 1 lần để chèn Intro, Outro, Thẻ tên diễn giả, Banner Flash Sale, Đếm ngược 3-2-1 kèm SFX ngay tại vị trí Playhead.
              </div>
              <div style={{ display: 'grid', gridTemplateColumns: 'minmax(0, 1fr) minmax(0, 1fr)', gap: 9 }}>
                {SUB_TEMPLATES_CATALOG.map((sub) => {
                  const ttpl = sub.textTemplateId
                    ? TEXT_TEMPLATES_CATALOG.find((t) => t.id === sub.textTemplateId)
                    : undefined;
                  const previewTitle = sub.titleOverride ?? ttpl?.titleText ?? sub.name;
                  const previewSub = sub.subtitleOverride ?? ttpl?.subtitleText ?? sub.desc;
                  const titleColor = ttpl?.style?.color ?? '#FFFFFF';
                  const titleBg = ttpl?.style?.backgroundColor;
                  return (
                    <div
                      key={sub.id}
                      className="v7-card"
                      style={{ padding: 8, display: 'flex', flexDirection: 'column', gap: 6, minWidth: 0 }}
                    >
                      {/* Live Graphic Preview Stage */}
                      <div
                        style={{
                          position: 'relative',
                          height: 70,
                          borderRadius: 9,
                          overflow: 'hidden',
                          background: `radial-gradient(circle at 22% 20%, ${sub.accentColor}30, #090c14 75%)`,
                          border: `1px solid ${sub.accentColor}44`,
                          display: 'flex',
                          flexDirection: 'column',
                          alignItems: 'center',
                          justifyContent: 'center',
                          padding: '6px 8px',
                          textAlign: 'center',
                        }}
                      >
                        <span
                          className="mono"
                          style={{
                            position: 'absolute',
                            top: 4,
                            left: 5,
                            fontSize: 8.5,
                            fontWeight: 700,
                            padding: '1px 5px',
                            borderRadius: 4,
                            background: 'rgba(8,10,16,0.75)',
                            color: sub.accentColor,
                          }}
                        >
                          {sub.categoryLabel}
                        </span>
                        <span
                          className="mono"
                          style={{
                            position: 'absolute',
                            top: 4,
                            right: 5,
                            fontSize: 8.5,
                            color: 'rgba(226,232,240,0.8)',
                          }}
                        >
                          {sub.durationSec}s
                        </span>
                        <div
                          style={{
                            marginTop: 10,
                            maxWidth: '100%',
                            padding: titleBg ? '2px 7px' : '0 2px',
                            borderRadius: 5,
                            background: titleBg && titleBg !== 'transparent' ? titleBg : 'transparent',
                            borderLeft: `2.5px solid ${sub.accentColor}`,
                            fontSize: 10.5,
                            fontWeight: 800,
                            color: titleColor,
                            overflow: 'hidden',
                            textOverflow: 'ellipsis',
                            whiteSpace: 'nowrap',
                          }}
                        >
                          {previewTitle}
                        </div>
                        <div
                          style={{
                            fontSize: 8.5,
                            color: 'rgba(203, 213, 225, 0.85)',
                            marginTop: 2,
                            maxWidth: '96%',
                            overflow: 'hidden',
                            textOverflow: 'ellipsis',
                            whiteSpace: 'nowrap',
                          }}
                        >
                          {previewSub}
                        </div>
                      </div>
                      <div style={{ fontSize: 11.5, fontWeight: 650, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                        {sub.name}
                      </div>
                      <button
                        className="glass-btn"
                        style={{ width: '100%', fontSize: 11, padding: '4px 8px', justifyContent: 'center' }}
                        onClick={() => {
                          void insertSubTemplate(sub.id);
                          setOpen(false);
                        }}
                      >
                        + Chèn Tại Playhead
                      </button>
                    </div>
                  );
                })}
              </div>
            </div>
          </div>
        )}
      </div>
    </div>
  );
};
