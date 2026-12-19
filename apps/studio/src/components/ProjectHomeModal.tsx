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
              <div style={{ fontSize: 15, fontWeight: 700 }}>Không Gian Dự Án T-CapCut v9.0</div>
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
              <div style={{ fontSize: 13.5, fontWeight: 700, marginTop: 8 }}>Kết Nối MCP AI (37)</div>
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
                <LayoutTemplate size={14} style={{ color: 'var(--accent)' }} /> Mẫu Nổi Bật v7 (1-Click Dựng Ngay)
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
            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(3, 1fr)', gap: 10 }}>
              {featured.map((tpl) => (
                <div key={tpl.id} className="v7-card" style={{ padding: 12, display: 'flex', flexDirection: 'column', gap: 5 }}>
                  <div style={{ display: 'flex', justifyContent: 'space-between' }}>
                    <span className="v7-badge">{tpl.aspectRatio} · {tpl.categoryLabel}</span>
                    <span className="mono" style={{ fontSize: 11, color: 'var(--dim)' }}>{tpl.slots.length} cảnh</span>
                  </div>
                  <div style={{ fontSize: 13, fontWeight: 650 }}>{tpl.name}</div>
                  <div style={{ fontSize: 11.5, color: 'var(--muted)', flex: 1 }}>{tpl.desc}</div>
                  <button
                    className="glass-btn"
                    style={{ width: '100%', marginTop: 4 }}
                    onClick={() => void runQuickCreateTemplate({ templateId: tpl.id, projectName: tpl.name, createNew: true })}
                  >
                    Dựng Ngay 1 Click
                  </button>
                </div>
              ))}
            </div>
          </div>
        </div>
      </div>
    </div>
  );
};
