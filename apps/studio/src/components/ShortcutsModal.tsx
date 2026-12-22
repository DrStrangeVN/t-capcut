import React from 'react';
import { Keyboard, X } from 'lucide-react';
import { useEditorStore } from '../store/useEditorStore';

const GROUPS: Array<{ title: string; items: Array<[string, string]> }> = [
  {
    title: 'Phát & Điều Khiển Timeline',
    items: [
      ['Space', 'Phát / Tạm dừng'],
      ['J / K / L', 'Tua ngược / Dừng / Tua nhanh (Shuttle)'],
      ['← / →', 'Tiến / Lùi 1 khung hình (+ Shift: 10 khung)'],
      ['I / O', 'Đặt điểm In / Out xuất đoạn'],
      ['M', 'Thêm Marker đánh dấu nhịp'],
    ],
  },
  {
    title: 'Cắt Ghép & Chỉnh Sửa Nhanh',
    items: [
      ['⌘ B', 'Cắt tách clip tại Playhead'],
      ['Q / W (hoặc [ / ])', 'Ripple Trim đầu / đuôi clip'],
      ['⌘ D', 'Nhân bản clip đang chọn'],
      ['⇧ Delete', 'Ripple Delete (xóa & dồn kín khoảng trống)'],
      ['V / B', 'Chuyển công cụ Chọn / Dao cắt'],
      ['⌘ Z / ⌘ ⇧ Z', 'Undo / Redo vô hạn (SQLite WAL)'],
    ],
  },
  {
    title: 'AI, Mẫu Nhanh & MCP v7.0',
    items: [
      ['⌘ ⇧ N', 'Mở Quick Create Studio (48 Mẫu Flagship + AI Kịch Bản)'],
      ['⌘ K', 'Mở T-ChatCut AI Copilot'],
      ['⌘ ⇧ A', 'Mở AI Kiểm Toán Giữ Chân & Brand Kit'],
      ['⌘ ⇧ M', 'Mở MCP AI Bridge Hub (36 công cụ)'],
      ['⌘ P', 'Mở Command Palette tìm lệnh nhanh'],
      ['⌘ ⇧ F', 'Xem trước toàn màn hình (Esc để thoát)'],
    ],
  },
];

export const ShortcutsModal: React.FC = () => {
  const open = useEditorStore((s) => s.shortcutsOpen);
  const setOpen = useEditorStore((s) => s.setShortcutsOpen);
  if (!open) return null;

  return (
    <div className="v7-modal-backdrop" onClick={() => setOpen(false)}>
      <div
        className="liquid-glass-modal"
        onClick={(e) => e.stopPropagation()}
        style={{ width: 'min(760px, 92vw)', maxHeight: '84vh', display: 'flex', flexDirection: 'column', overflow: 'hidden' }}
      >
        <div style={{ padding: '14px 18px', borderBottom: '1px solid var(--line)', display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: 8, fontSize: 15, fontWeight: 700 }}>
            <Keyboard size={16} style={{ color: 'var(--accent)' }} /> Phím Tắt Chuyên Nghiệp T-CapCut v7.0
          </div>
          <button className="glass-btn" onClick={() => setOpen(false)}>
            <X size={14} />
          </button>
        </div>

        <div className="glass-scroll" style={{ padding: 18, overflowY: 'auto', display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 14 }}>
          {GROUPS.map((g) => (
            <div key={g.title} className="v7-card" style={{ padding: 13, display: 'flex', flexDirection: 'column', gap: 8 }}>
              <div style={{ fontSize: 12.5, fontWeight: 700, color: 'var(--accent)' }}>{g.title}</div>
              {g.items.map(([k, desc]) => (
                <div key={k} style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 10, fontSize: 12 }}>
                  <span style={{ color: 'var(--muted)' }}>{desc}</span>
                  <kbd
                    className="mono"
                    style={{
                      padding: '2px 7px',
                      borderRadius: 6,
                      background: 'var(--raised)',
                      border: '1px solid var(--line2)',
                      fontSize: 11,
                      fontWeight: 600,
                      whiteSpace: 'nowrap',
                    }}
                  >
                    {k}
                  </kbd>
                </div>
              ))}
            </div>
          ))}
        </div>
      </div>
    </div>
  );
};
