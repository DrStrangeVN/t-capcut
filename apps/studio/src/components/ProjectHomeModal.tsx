import React from 'react';
import {
  Copy,
  FileText,
  FolderPlus,
  Home,
  LayoutTemplate,
  Music,
  Plug,
  Trash2,
  X,
  Zap,
} from 'lucide-react';
import { VIDEO_TEMPLATES_CATALOG } from '@t-capcut/presets/templates';
import { useEditorStore } from '../store/useEditorStore';
import { TemplateLivePreview } from './TemplateLivePreview';

export const ProjectHomeModal: React.FC = () => {
  const open = useEditorStore((s) => s.homeHubOpen);
  const setOpen = useEditorStore((s) => s.setHomeHubOpen);
  const project = useEditorStore((s) => s.project);
  const projectsList = useEditorStore((s) => s.projectsList);
  const selectProject = useEditorStore((s) => s.selectProject);
  const createProject = useEditorStore((s) => s.createProject);
  const duplicateProject = useEditorStore((s) => s.duplicateProject);
  const deleteProjectById = useEditorStore((s) => s.deleteProjectById);
  const setQuickCreateOpen = useEditorStore((s) => s.setQuickCreateOpen);
  const setMcpModalOpen = useEditorStore((s) => s.setMcpModalOpen);
  const setTemplateModalPreset = useEditorStore((s) => s.setTemplateModalPreset);
  const runQuickCreateTemplate = useEditorStore((s) => s.runQuickCreateTemplate);

  if (!open) return null;

  const featured = VIDEO_TEMPLATES_CATALOG.filter((t) => t.id.startsWith('tpl_v7_')).slice(0, 6);

  return (
    <div className="v7-modal-backdrop" onClick={() => setOpen(false)}>
      <div
        className="liquid-glass-modal"
        onClick={(e) => e.stopPropagation()}
        style={{
          width: 'min(1020px, 94vw)',
          height: 'min(740px, 88vh)',
          display: 'flex',
          flexDirection: 'column',
          overflow: 'hidden',
        }}
      >
        <div style={{ padding: '14px 18px', borderBottom: '1px solid var(--line)', display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
            <Home size={16} style={{ color: 'var(--accent)' }} />
            <div>
              <div style={{ fontSize: 15, fontWeight: 700 }}>Không Gian Dự Án T-CapCut v12.0</div>
              <div style={{ fontSize: 11.5, color: 'var(--muted)' }}>
                Khởi tạo nhanh từ mẫu, AI kịch bản hoặc quản lý toàn bộ dự án SQLite cục bộ
              </div>
            </div>
          </div>
          <div style={{ display: 'flex', gap: 8 }}>
            <button
              className="glass-btn glass-btn-primary"
              onClick={() => {
                void createProject(`Dự án Mới ${projectsList.length + 1}`);
                setOpen(false);
              }}
            >
              <FolderPlus size={13} /> Dự Án Trống Mới
            </button>
            <button className="glass-btn" onClick={() => setOpen(false)}>
              <X size={14} />
            </button>
          </div>
        </div>

        <div className="glass-scroll" style={{ flex: 1, overflowY: 'auto', padding: 18, display: 'flex', flexDirection: 'column', gap: 18 }}>
          {/* Quick Start Hero Actions */}
          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(4, 1fr)', gap: 10 }}>
            <div
              className="v7-card"
              style={{ padding: 14, cursor: 'pointer' }}
              onClick={() => {
                setOpen(false);
                setQuickCreateOpen(true, 'templates');
              }}
            >
              <Zap size={17} style={{ color: 'var(--accent)' }} />
              <div style={{ fontSize: 13.5, fontWeight: 700, marginTop: 8 }}>Mẫu Làm Nhanh ({VIDEO_TEMPLATES_CATALOG.length})</div>
              <div style={{ fontSize: 11.5, color: 'var(--muted)', marginTop: 3 }}>Chọn mẫu → sửa chữ → dựng ngay 1 click</div>
            </div>

            <div
              className="v7-card"
              style={{ padding: 14, cursor: 'pointer' }}
              onClick={() => {
                setOpen(false);
                setQuickCreateOpen(true, 'script');
              }}
            >
              <FileText size={17} style={{ color: 'var(--accent)' }} />
              <div style={{ fontSize: 13.5, fontWeight: 700, marginTop: 8 }}>AI Kịch Bản → Video</div>
              <div style={{ fontSize: 11.5, color: 'var(--muted)', marginTop: 3 }}>Dán kịch bản → tự đọc voice & phụ đề Karaoke</div>
            </div>

            <div
              className="v7-card"
              style={{ padding: 14, cursor: 'pointer' }}
              onClick={() => {
                setOpen(false);
                setQuickCreateOpen(true, 'montage');
              }}
            >
              <Music size={17} style={{ color: 'var(--accent)' }} />
              <div style={{ fontSize: 13.5, fontWeight: 700, marginTop: 8 }}>Auto-Beat Montage</div>
              <div style={{ fontSize: 11.5, color: 'var(--muted)', marginTop: 3 }}>Cắt ghép ảnh/clip khớp phách nhạc 6 phong cách</div>
            </div>

            <div
              className="v7-card"
              style={{ padding: 14, cursor: 'pointer' }}
              onClick={() => {
                setOpen(false);
                setMcpModalOpen(true);
              }}
            >
              <Plug size={17} style={{ color: 'var(--green)' }} />
              <div style={{ fontSize: 13.5, fontWeight: 700, marginTop: 8 }}>Kết Nối MCP AI (93)</div>
              <div style={{ fontSize: 11.5, color: 'var(--muted)', marginTop: 3 }}>Điều khiển trực tiếp từ Antigravity / Claude / Cursor</div>
            </div>
          </div>

          {/* Recent Projects */}
          <div>
            <div style={{ fontSize: 13, fontWeight: 700, marginBottom: 10 }}>Dự Án Gần Đây ({projectsList.length})</div>
            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(230px, 1fr))', gap: 10 }}>
              {projectsList.map((p) => {
                const isCurrent = p.id === project?.id;
                return (
                  <div
                    key={p.id}
                    className="v7-card"
                    style={{
                      padding: 12,
                      borderColor: isCurrent ? 'var(--accent)' : undefined,
                      display: 'flex',
                      flexDirection: 'column',
                      gap: 6,
                    }}
                  >
                    <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                      <span className="v7-badge">{p.aspectRatio}</span>
                      <span className="mono" style={{ fontSize: 11, color: 'var(--dim)' }}>{p.clipCount} clips</span>
                    </div>
                    <div style={{ fontSize: 13.5, fontWeight: 650, cursor: 'pointer' }} onClick={() => { void selectProject(p.id); setOpen(false); }}>
                      {p.name}
                    </div>
                    <div style={{ fontSize: 11, color: 'var(--dim)' }}>
                      Cập nhật: {new Date(p.updatedAt).toLocaleString('vi-VN')}
                    </div>
                    <div style={{ display: 'flex', gap: 6, marginTop: 4 }}>
                      <button
                        className={`glass-btn ${isCurrent ? 'glass-btn-active' : ''}`}
                        style={{ flex: 1, fontSize: 11.5 }}
                        onClick={() => {
                          void selectProject(p.id);
                          setOpen(false);
                        }}
                      >
                        {isCurrent ? 'Đang mở' : 'Mở dự án'}
                      </button>
                      <button className="glass-btn" title="Nhân bản" onClick={() => void duplicateProject(p.id)}>
                        <Copy size={12} />
                      </button>
                      {projectsList.length > 1 && (
                        <button className="glass-btn" title="Xóa" onClick={() => void deleteProjectById(p.id)}>
                          <Trash2 size={12} />
                        </button>
                      )}
                    </div>
                  </div>
                );
              })}
            </div>
          </div>

          {/* Featured Templates */}
          <div>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 10 }}>
              <div style={{ fontSize: 13, fontWeight: 700, display: 'flex', alignItems: 'center', gap: 6 }}>
                <LayoutTemplate size={14} style={{ color: 'var(--accent)' }} /> Mẫu Nổi Bật (Xem Thử &amp; 1-Click Dựng Ngay)
              </div>
              <button
                className="glass-btn"
                style={{ fontSize: 11.5 }}
                onClick={() => {
                  setOpen(false);
                  setQuickCreateOpen(true, 'templates');
                }}
              >
                Xem tất cả {VIDEO_TEMPLATES_CATALOG.length} mẫu →
              </button>
            </div>
            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(3, 1fr)', gap: 12 }}>
              {featured.map((tpl) => (
                <div
                  key={tpl.id}
                  className="v7-card"
                  style={{
                    padding: 0,
                    borderRadius: 14,
                    overflow: 'hidden',
                    display: 'flex',
                    flexDirection: 'column',
                  }}
                >
                  <div
                    style={{ position: 'relative', height: 154, overflow: 'hidden', cursor: 'pointer', background: '#090b10' }}
                    onClick={() => {
                      setOpen(false);
                      setTemplateModalPreset(tpl);
                    }}
                    title="Bấm để mở Demo & Thay Clip"
                  >
                    <TemplateLivePreview
                      template={tpl}
                      height={154}
                      compact
                      fillMode="poster"
                      showPlayHint
                      showSlotProgress
                    />
                    <div
                      style={{
                        position: 'absolute',
                        top: 7,
                        left: 7,
                        right: 7,
                        display: 'flex',
                        justifyContent: 'space-between',
                        pointerEvents: 'none',
                      }}
                    >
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
                        {tpl.aspectRatio} · {tpl.slots.length} cảnh
                      </span>
                      <span
                        style={{
                          fontSize: 9,
                          fontWeight: 700,
                          background: 'rgba(8,10,16,0.72)',
                          color: '#facc15',
                          padding: '1.5px 6px',
                          borderRadius: 5,
                        }}
                      >
                        {tpl.categoryLabel}
                      </span>
                    </div>
                  </div>
                  <div style={{ padding: '10px 12px 12px', display: 'flex', flexDirection: 'column', gap: 6, flex: 1 }}>
                    <div style={{ fontSize: 13, fontWeight: 650, color: 'var(--text)' }}>{tpl.name}</div>
                    <div style={{ fontSize: 11, color: 'var(--muted)', flex: 1, lineHeight: 1.4 }}>{tpl.desc}</div>
                    <div style={{ display: 'flex', gap: 6, marginTop: 4 }}>
                      <button
                        className="glass-btn"
                        style={{ flex: 1, justifyContent: 'center', fontSize: 11 }}
                        onClick={() => {
                          setOpen(false);
                          setTemplateModalPreset(tpl);
                        }}
                      >
                        Xem Demo
                      </button>
                      <button
                        className="glass-btn glass-btn-primary"
                        style={{ flex: 1, justifyContent: 'center', fontSize: 11 }}
                        onClick={() => void runQuickCreateTemplate({ templateId: tpl.id, projectName: tpl.name, createNew: true })}
                      >
                        Dựng 1 Click
                      </button>
                    </div>
                  </div>
                </div>
              ))}
            </div>
          </div>
        </div>
      </div>
    </div>
  );
};
