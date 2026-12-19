import React, { useEffect, useMemo, useState } from 'react';
import {
  Activity,
  CheckCircle2,
  Download,
  Palette,
  Plus,
  RefreshCw,
  Sliders,
  Sparkles,
  Trash2,
  Type,
  X,
} from 'lucide-react';
import { LUTS_CATALOG } from '@t-capcut/presets/luts';
import { US_PER_SEC, type BrandKitRecord } from '@t-capcut/schema';
import { useEditorStore } from '../store/useEditorStore';

export const RetentionAuditModal: React.FC = () => {
  const open = useEditorStore((s) => s.retentionModalOpen);
  const tab = useEditorStore((s) => s.retentionTab);
  const setOpen = useEditorStore((s) => s.setRetentionModalOpen);
  const project = useEditorStore((s) => s.project);
  const report = useEditorStore((s) => s.retentionReport);
  const brandKits = useEditorStore((s) => s.brandKits);
  const busyTask = useEditorStore((s) => s.busyTask);

  const runRetentionAudit = useEditorStore((s) => s.runRetentionAudit);
  const setPlayheadUs = useEditorStore((s) => s.setPlayheadUs);
  const saveBrandKit = useEditorStore((s) => s.saveBrandKit);
  const deleteBrandKit = useEditorStore((s) => s.deleteBrandKit);
  const applyBrandKit = useEditorStore((s) => s.applyBrandKit);
  const batchEditTexts = useEditorStore((s) => s.batchEditTexts);
  const replaceClipAsset = useEditorStore((s) => s.replaceClipAsset);
  const downloadSubtitles = useEditorStore((s) => s.downloadSubtitles);

  // New Brand Kit form state
  const [bkName, setBkName] = useState('');
  const [bkHandle, setBkHandle] = useState('@kenh.cuaban');
  const [bkAccent, setBkAccent] = useState('#0A84FF');
  const [bkPrimary, setBkPrimary] = useState('#FFFFFF');
  const [bkLut, setBkLut] = useState('lut_minimal_bright');

  // Batch text edits map
  const [textDrafts, setTextDrafts] = useState<Record<string, string>>({});

  useEffect(() => {
    setTextDrafts({});
  }, [project?.id]);

  useEffect(() => {
    if (open && tab === 'audit') {
      void runRetentionAudit(false);
    }
  }, [open, tab]);

  const textClips = useMemo(
    () =>
      Object.values(project?.clips ?? {})
        .filter((c) => c.kind === 'text' && c.text)
        .sort((a, b) => a.timelineStartUs - b.timelineStartUs),
    [project]
  );

  const visualSlots = useMemo(
    () =>
      Object.values(project?.clips ?? {})
        .filter((c) => c.kind === 'video' || c.kind === 'image')
        .sort((a, b) => a.timelineStartUs - b.timelineStartUs),
    [project]
  );

  const visualAssets = useMemo(
    () => Object.values(project?.assets ?? {}).filter((a) => a.kind === 'video' || a.kind === 'image'),
    [project]
  );

  if (!open) return null;

  const scoreColor =
    (report?.score ?? 0) >= 85 ? 'var(--green)' : (report?.score ?? 0) >= 65 ? 'var(--amber)' : 'var(--rose)';

  return (
    <div className="v7-modal-backdrop" onClick={() => setOpen(false)}>
      <div
        className="liquid-glass-modal"
        onClick={(e) => e.stopPropagation()}
        style={{
          width: 'min(980px, 94vw)',
          height: 'min(720px, 88vh)',
          display: 'flex',
          flexDirection: 'column',
          overflow: 'hidden',
        }}
      >
        <div style={{ padding: '14px 18px', borderBottom: '1px solid var(--line)', display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 10 }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
            <Activity size={17} style={{ color: 'var(--accent)' }} />
            <div>
              <div style={{ fontSize: 15, fontWeight: 700 }}>
                AI Studio Director · Brand Kit · Đổi Chữ & Slot Nhanh
              </div>
              <div style={{ fontSize: 11.5, color: 'var(--muted)' }}>
                Kiểm toán điểm giữ chân 0–100, đồng bộ bộ nhận diện thương hiệu & sửa nhanh toàn bộ nội dung mẫu
              </div>
            </div>
          </div>

          <div className="v7-seg">
            <button className={`v7-seg-btn ${tab === 'audit' ? 'active' : ''}`} onClick={() => setOpen(true, 'audit')}>
              AI Giữ Chân {report ? `(${report.score})` : ''}
            </button>
            <button className={`v7-seg-btn ${tab === 'brandkit' ? 'active' : ''}`} onClick={() => setOpen(true, 'brandkit')}>
              Brand Kit ({brandKits.length})
            </button>
            <button className={`v7-seg-btn ${tab === 'slots' ? 'active' : ''}`} onClick={() => setOpen(true, 'slots')}>
              Đổi Chữ & Slot ({textClips.length + visualSlots.length})
            </button>
          </div>

          <button className="glass-btn" onClick={() => setOpen(false)}>
            <X size={14} />
          </button>
        </div>

        {/* Tab 1: Retention Auditor */}
        {tab === 'audit' && (
          <div className="glass-scroll" style={{ flex: 1, overflowY: 'auto', padding: 18, display: 'flex', flexDirection: 'column', gap: 14 }}>
            <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 14, flexWrap: 'wrap' }}>
              <div style={{ display: 'flex', alignItems: 'center', gap: 16 }}>
                <div
                  className="v7-card"
                  style={{
                    width: 82,
                    height: 82,
                    borderRadius: '50%',
                    display: 'flex',
                    flexDirection: 'column',
                    alignItems: 'center',
                    justifyContent: 'center',
                    borderColor: scoreColor,
                    borderWidth: 2,
                  }}
                >
                  <span className="mono" style={{ fontSize: 24, fontWeight: 800, color: scoreColor }}>
                    {report?.score ?? '--'}
                  </span>
                  <span style={{ fontSize: 11, fontWeight: 700, color: 'var(--muted)' }}>
                    Hạng {report?.grade ?? '-'}
                  </span>
                </div>
                <div>
                  <div style={{ fontSize: 15, fontWeight: 700 }}>{report?.recommendedPlan.summary ?? 'Đang phân tích timeline...'}</div>
                  <div style={{ fontSize: 12, color: 'var(--muted)', marginTop: 4 }}>
                    Đánh giá theo nhịp cắt ASL, Hook 3 giây đầu, khoảng trống đen, tỷ lệ phủ phụ đề và cân bằng âm lượng nhạc nền.
                  </div>
                </div>
              </div>

              <div style={{ display: 'flex', gap: 8 }}>
                <button className="glass-btn" onClick={() => void runRetentionAudit(false)} disabled={Boolean(busyTask)}>
                  <RefreshCw size={13} /> Chấm Lại
                </button>
                <button
                  className="glass-btn glass-btn-primary"
                  disabled={Boolean(busyTask) || !report || report.recommendedPlan.ops.length === 0}
                  onClick={() => void runRetentionAudit(true)}
                >
                  <Sparkles size={13} /> Tự Động Tối Ưu ({report?.recommendedPlan.ops.length ?? 0} bước)
                </button>
              </div>
            </div>

            {report && (
              <>
                <div style={{ display: 'grid', gridTemplateColumns: 'repeat(4, 1fr)', gap: 10 }}>
                  <div className="v7-card" style={{ padding: 11 }}>
                    <div style={{ fontSize: 11, color: 'var(--muted)' }}>Thời Lượng / Nhịp ASL</div>
                    <div className="mono" style={{ fontSize: 16, fontWeight: 700, marginTop: 4 }}>
                      {report.metrics.totalDurationSec}s · {report.metrics.avgShotLengthSec}s/cảnh
                    </div>
                  </div>
                  <div className="v7-card" style={{ padding: 11 }}>
                    <div style={{ fontSize: 11, color: 'var(--muted)' }}>Hook 3 Giây Đầu</div>
                    <div style={{ fontSize: 15, fontWeight: 700, marginTop: 4, color: report.metrics.hasHookInFirst3s ? 'var(--green)' : 'var(--rose)' }}>
                      {report.metrics.hasHookInFirst3s ? 'Đã có Hook' : 'Chưa có Hook'}
                    </div>
                  </div>
                  <div className="v7-card" style={{ padding: 11 }}>
                    <div style={{ fontSize: 11, color: 'var(--muted)' }}>Độ Phủ Phụ Đề</div>
                    <div className="mono" style={{ fontSize: 16, fontWeight: 700, marginTop: 4 }}>
                      {report.metrics.captionCoveragePct}%
                    </div>
                  </div>
                  <div className="v7-card" style={{ padding: 11 }}>
                    <div style={{ fontSize: 11, color: 'var(--muted)' }}>Khoảng Trống Đen</div>
                    <div className="mono" style={{ fontSize: 16, fontWeight: 700, marginTop: 4, color: report.metrics.deadAirGapCount > 0 ? 'var(--amber)' : 'var(--green)' }}>
                      {report.metrics.deadAirGapCount} ({report.metrics.deadAirTotalSec}s)
                    </div>
                  </div>
                </div>

                <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
                  <div style={{ fontSize: 12.5, fontWeight: 650 }}>Phát Hiện & Khuyến Nghị ({report.issues.length})</div>
                  {report.issues.length === 0 ? (
                    <div className="v7-card" style={{ padding: 14, display: 'flex', alignItems: 'center', gap: 8, color: 'var(--green)' }}>
                      <CheckCircle2 size={16} /> Không phát hiện lỗi nhịp cắt hay khoảng trống — Timeline sẵn sàng xuất bản!
                    </div>
                  ) : (
                    report.issues.map((iss) => (
                      <div key={iss.id} className="v7-card" style={{ padding: 12, display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 12 }}>
                        <div>
                          <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
                            <span
                              className="v7-badge"
                              style={{
                                color: iss.severity === 'high' ? 'var(--rose)' : iss.severity === 'medium' ? 'var(--amber)' : 'var(--cyan)',
                              }}
                            >
                              {iss.severity.toUpperCase()}
                            </span>
                            <span style={{ fontSize: 13, fontWeight: 650 }}>{iss.title}</span>
                          </div>
                          <div style={{ fontSize: 12, color: 'var(--muted)', marginTop: 3 }}>{iss.detail}</div>
                        </div>
                        {iss.timeUs !== undefined && (
                          <button
                            className="glass-btn mono"
                            onClick={() => {
                              setPlayheadUs(iss.timeUs!);
                              setOpen(false);
                            }}
                          >
                            Đi tới {(iss.timeUs / US_PER_SEC).toFixed(1)}s
                          </button>
                        )}
                      </div>
                    ))
                  )}
                </div>
              </>
            )}
          </div>
        )}

        {/* Tab 2: Brand Kits */}
        {tab === 'brandkit' && (
          <div style={{ flex: 1, display: 'grid', gridTemplateColumns: '1fr 330px', minHeight: 0 }}>
            <div className="glass-scroll" style={{ padding: 16, overflowY: 'auto', borderRight: '1px solid var(--line)', display: 'flex', flexDirection: 'column', gap: 10 }}>
              <div style={{ fontSize: 13, fontWeight: 700, display: 'flex', alignItems: 'center', gap: 6 }}>
                <Palette size={14} style={{ color: 'var(--accent)' }} /> Danh Sách Bộ Nhận Diện Thương Hiệu
              </div>
              {brandKits.map((bk: BrandKitRecord) => (
                <div
                  key={bk.id}
                  className="v7-card"
                  style={{
                    padding: 12,
                    display: 'flex',
                    justifyContent: 'space-between',
                    alignItems: 'center',
                    gap: 10,
                    borderColor: project?.brandKitId === bk.id ? 'var(--accent)' : undefined,
                  }}
                >
                  <div>
                    <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                      <span style={{ width: 12, height: 12, borderRadius: '50%', background: bk.accentColor, display: 'inline-block' }} />
                      <span style={{ fontSize: 13.5, fontWeight: 700 }}>{bk.name}</span>
                      {project?.brandKitId === bk.id && <span className="v7-badge" style={{ color: 'var(--accent)' }}>Đang dùng</span>}
                    </div>
                    <div style={{ fontSize: 11.5, color: 'var(--muted)', marginTop: 4 }}>
                      Handle: <span className="mono">{bk.handleText || 'Không'}</span> · Phụ đề: <span className="mono">{bk.captionPreset}</span> · LUT: <span className="mono">{bk.defaultLutId || 'Không'}</span>
                    </div>
                  </div>
                  <div style={{ display: 'flex', gap: 6 }}>
                    <button className="glass-btn glass-btn-primary" onClick={() => void applyBrandKit(bk.id)}>
                      Áp Dụng
                    </button>
                    {!bk.id.startsWith('bk_studio_') && !bk.id.startsWith('bk_tiktok_') && !bk.id.startsWith('bk_cinema_') && !bk.id.startsWith('bk_podcast_') && (
                      <button className="glass-btn" onClick={() => void deleteBrandKit(bk.id)} title="Xóa Brand Kit">
                        <Trash2 size={13} />
                      </button>
                    )}
                  </div>
                </div>
              ))}
            </div>

            <div className="glass-scroll" style={{ padding: 16, overflowY: 'auto', display: 'flex', flexDirection: 'column', gap: 10 }}>
              <div style={{ fontSize: 13, fontWeight: 700, display: 'flex', alignItems: 'center', gap: 6 }}>
                <Plus size={14} style={{ color: 'var(--accent)' }} /> Tạo Brand Kit Mới
              </div>
              <div>
                <label style={{ fontSize: 11.5, color: 'var(--muted)', display: 'block', marginBottom: 4 }}>Tên thương hiệu</label>
                <input className="glass-input" placeholder="VD: Kênh Review Công Nghệ" value={bkName} onChange={(e) => setBkName(e.target.value)} />
              </div>
              <div>
                <label style={{ fontSize: 11.5, color: 'var(--muted)', display: 'block', marginBottom: 4 }}>Watermark / @Handle góc màn hình</label>
                <input className="glass-input" value={bkHandle} onChange={(e) => setBkHandle(e.target.value)} />
              </div>
              <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 8 }}>
                <div>
                  <label style={{ fontSize: 11.5, color: 'var(--muted)', display: 'block', marginBottom: 4 }}>Màu chữ chính</label>
                  <input type="color" className="glass-input" style={{ height: 34, padding: 3 }} value={bkPrimary} onChange={(e) => setBkPrimary(e.target.value)} />
                </div>
                <div>
                  <label style={{ fontSize: 11.5, color: 'var(--muted)', display: 'block', marginBottom: 4 }}>Màu nhấn Accent</label>
                  <input type="color" className="glass-input" style={{ height: 34, padding: 3 }} value={bkAccent} onChange={(e) => setBkAccent(e.target.value)} />
                </div>
              </div>
              <div>
                <label style={{ fontSize: 11.5, color: 'var(--muted)', display: 'block', marginBottom: 4 }}>LUT Màu Mặc Định</label>
                <select className="glass-select" value={bkLut} onChange={(e) => setBkLut(e.target.value)}>
                  {LUTS_CATALOG.slice(0, 18).map((l) => (
                    <option key={l.id} value={l.id}>{l.title}</option>
                  ))}
                </select>
              </div>
              <button
                className="glass-btn glass-btn-primary"
                style={{ width: '100%', padding: '9px 12px', marginTop: 6 }}
                disabled={!bkName.trim()}
                onClick={() => {
                  void saveBrandKit({
                    name: bkName.trim(),
                    handleText: bkHandle.trim(),
                    primaryColor: bkPrimary,
                    accentColor: bkAccent,
                    defaultLutId: bkLut,
                    captionPreset: 'liquid-glass',
                  });
                  setBkName('');
                }}
              >
                <Plus size={13} /> Lưu Brand Kit
              </button>
            </div>
          </div>
        )}

        {/* Tab 3: Live Template Text & Slot Quick-Swap */}
        {tab === 'slots' && (
          <div style={{ flex: 1, display: 'grid', gridTemplateColumns: '1fr 1fr', minHeight: 0 }}>
            <div className="glass-scroll" style={{ padding: 16, overflowY: 'auto', borderRight: '1px solid var(--line)', display: 'flex', flexDirection: 'column', gap: 10 }}>
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                <div style={{ fontSize: 13, fontWeight: 700, display: 'flex', alignItems: 'center', gap: 6 }}>
                  <Type size={14} style={{ color: 'var(--accent)' }} /> Sửa Hàng Loạt Chữ & Phụ Đề ({textClips.length})
                </div>
                <div style={{ display: 'flex', gap: 5 }}>
                  <button className="glass-btn" style={{ fontSize: 11 }} onClick={() => void downloadSubtitles('srt')}>
                    <Download size={11} /> SRT
                  </button>
                  <button className="glass-btn" style={{ fontSize: 11 }} onClick={() => void downloadSubtitles('vtt')}>
                    <Download size={11} /> VTT
                  </button>
                </div>
              </div>
              {textClips.length === 0 ? (
                <div style={{ fontSize: 12, color: 'var(--dim)' }}>Dự án chưa có lớp chữ hoặc phụ đề nào.</div>
              ) : (
                <>
                  {textClips.map((c) => (
                    <div key={c.id} className="v7-card" style={{ padding: 9, display: 'flex', flexDirection: 'column', gap: 5 }}>
                      <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: 11, color: 'var(--dim)' }}>
                        <span>{c.name}</span>
                        <span className="mono">{(c.timelineStartUs / US_PER_SEC).toFixed(1)}s</span>
                      </div>
                      <input
                        className="glass-input"
                        value={textDrafts[c.id] ?? c.text?.text ?? ''}
                        onChange={(e) => setTextDrafts((prev) => ({ ...prev, [c.id]: e.target.value }))}
                      />
                    </div>
                  ))}
                  <button
                    className="glass-btn glass-btn-primary"
                    style={{ alignSelf: 'flex-start', padding: '8px 14px' }}
                    onClick={async () => {
                      const edits = Object.entries(textDrafts).map(([clipId, text]) => ({ clipId, text }));
                      if (edits.length > 0) {
                        await batchEditTexts(edits);
                        setTextDrafts({});
                      }
                    }}
                  >
                    Lưu Tất Cả Chữ Đã Sửa
                  </button>
                </>
              )}
            </div>

            <div className="glass-scroll" style={{ padding: 16, overflowY: 'auto', display: 'flex', flexDirection: 'column', gap: 10 }}>
              <div style={{ fontSize: 13, fontWeight: 700, display: 'flex', alignItems: 'center', gap: 6 }}>
                <Sliders size={14} style={{ color: 'var(--accent)' }} /> Đổi Nhanh Clip / Slot (Giữ Nguyên Hiệu Ứng)
              </div>
              {visualSlots.length === 0 ? (
                <div style={{ fontSize: 12, color: 'var(--dim)' }}>Chưa có clip video/ảnh nào trên timeline.</div>
              ) : (
                visualSlots.map((c, idx) => (
                  <div key={c.id} className="v7-card" style={{ padding: 10, display: 'flex', flexDirection: 'column', gap: 6 }}>
                    <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: 12 }}>
                      <strong>#{idx + 1} {c.templateSlotLabel || c.name}</strong>
                      <span className="mono" style={{ color: 'var(--dim)' }}>{(c.durationUs / US_PER_SEC).toFixed(1)}s</span>
                    </div>
                    <select
                      className="glass-select"
                      value={c.assetId ?? ''}
                      onChange={(e) => {
                        if (e.target.value) void replaceClipAsset(c.id, e.target.value);
                      }}
                    >
                      {visualAssets.map((a) => (
                        <option key={a.id} value={a.id}>
                          {a.name} ({a.kind})
                        </option>
                      ))}
                    </select>
                  </div>
                ))
              )}
            </div>
          </div>
        )}
      </div>
    </div>
  );
};
