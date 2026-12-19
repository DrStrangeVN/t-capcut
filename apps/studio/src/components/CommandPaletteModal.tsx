import React, { useMemo, useState } from 'react';
import { Command, Palette, Sparkles, X } from 'lucide-react';
import { TRANSITIONS_CATALOG, VFX_CATALOG } from '@t-capcut/presets/core';
import { useLazyLutsCatalog, useLazyTemplatesCatalog } from '../engine/lazyCatalogs';
import { useEditorStore } from '../store/useEditorStore';

interface PaletteAction {
  id: string;
  group: string;
  label: string;
  hint?: string;
  run: () => void;
}

export const CommandPaletteModal: React.FC = () => {
  const open = useEditorStore((s) => s.commandPaletteOpen);
  const selectedClipId = useEditorStore((s) => s.selectedClipId);
  const setCommandPaletteOpen = useEditorStore((s) => s.setCommandPaletteOpen);
  const setExportModalOpen = useEditorStore((s) => s.setExportModalOpen);
  const setChatCutOpen = useEditorStore((s) => s.setChatCutOpen);
  const setFullscreenPreview = useEditorStore((s) => s.setFullscreenPreview);
  const fullscreenPreview = useEditorStore((s) => s.fullscreenPreview);
  const addVfxPreset = useEditorStore((s) => s.addVfxPreset);
  const applyBuiltinLut = useEditorStore((s) => s.applyBuiltinLut);
  const setClipTransition = useEditorStore((s) => s.setClipTransition);
  const setTemplateModalPreset = useEditorStore((s) => s.setTemplateModalPreset);
  const autoCutSelectedClipToBeats = useEditorStore((s) => s.autoCutSelectedClipToBeats);
  const autoSyncSfxAtCuts = useEditorStore((s) => s.autoSyncSfxAtCuts);
  const autoColorMatchToPreviousClip = useEditorStore((s) => s.autoColorMatchToPreviousClip);
  const smartRemixSelectedMusic = useEditorStore((s) => s.smartRemixSelectedMusic);
  const exportCurrentAsTemplatePack = useEditorStore((s) => s.exportCurrentAsTemplatePack);
  const setQuickCreateOpen = useEditorStore((s) => s.setQuickCreateOpen);
  const setMcpModalOpen = useEditorStore((s) => s.setMcpModalOpen);
  const setRetentionModalOpen = useEditorStore((s) => s.setRetentionModalOpen);
  const setHomeHubOpen = useEditorStore((s) => s.setHomeHubOpen);
  const setShortcutsOpen = useEditorStore((s) => s.setShortcutsOpen);
  const setViralClipperOpen = useEditorStore((s) => s.setViralClipperOpen);
  const setBatchFactoryOpen = useEditorStore((s) => s.setBatchFactoryOpen);
  const setAiMediaBridgeOpen = useEditorStore((s) => s.setAiMediaBridgeOpen);
  const themeMode = useEditorStore((s) => s.themeMode);
  const setThemeMode = useEditorStore((s) => s.setThemeMode);
  const downloadSubtitles = useEditorStore((s) => s.downloadSubtitles);

  const lutsBundle = useLazyLutsCatalog(open);
  const tplsBundle = useLazyTemplatesCatalog(open);
  const [query, setQuery] = useState('');

  const actions = useMemo<PaletteAction[]>(() => {
    const lutsCatalog = lutsBundle?.catalog ?? [];
    const templatesCatalog = tplsBundle?.catalog ?? [];
    const base: PaletteAction[] = [
      { id: 'cmd_viral_clipper', group: 'AI v9.0', label: 'Long-to-Shorts Viral Clipper 9:16 (OpusClip Local)', hint: 'Shorts', run: () => setViralClipperOpen(true) },
      { id: 'cmd_batch_factory', group: 'AI v9.0', label: 'Batch Video Factory (Sản Xuất Hàng Loạt từ CSV/JSON)', hint: 'Batch', run: () => setBatchFactoryOpen(true) },
      { id: 'cmd_ai_broll', group: 'AI v9.0', label: 'Generative B-Roll AI (Veo / Kling / Runway / ComfyUI)', hint: 'B-Roll', run: () => setAiMediaBridgeOpen(true) },
      { id: 'cmd_qc_tpl', group: 'Quick Create', label: `Mở Quick Create Studio (${templatesCatalog.length || '380+'} Mẫu Làm Nhanh)`, hint: '⌘⇧N', run: () => setQuickCreateOpen(true, 'templates') },
      { id: 'cmd_qc_script', group: 'AI Director', label: 'AI Kịch Bản → Video (Giọng Đọc + Karaoke Tự Động)', hint: 'Script', run: () => setQuickCreateOpen(true, 'script') },
      { id: 'cmd_qc_montage', group: 'Quick Create', label: 'Auto-Beat Montage (6 Phong Cách Cắt Theo Nhịp)', hint: 'Beat', run: () => setQuickCreateOpen(true, 'montage') },
      { id: 'cmd_audit', group: 'AI Director', label: 'AI Kiểm Toán Điểm Giữ Chân & Tối Ưu 1-Click', hint: '⌘⇧A', run: () => setRetentionModalOpen(true, 'audit') },
      { id: 'cmd_brandkit', group: 'Brand Kit', label: 'Quản Lý & Áp Dụng Brand Kit Thương Hiệu', hint: 'Brand', run: () => setRetentionModalOpen(true, 'brandkit') },
      { id: 'cmd_slots', group: 'Template', label: 'Sửa Hàng Loạt Chữ & Đổi Slot Video Nhanh', hint: 'Slots', run: () => setRetentionModalOpen(true, 'slots') },
      { id: 'cmd_mcp', group: 'MCP AI', label: 'Mở MCP AI Bridge Hub (42 Công Cụ · Antigravity / Claude / Cursor)', hint: '⌘⇧M', run: () => setMcpModalOpen(true) },
      { id: 'cmd_home', group: 'Studio', label: 'Mở Không Gian Dự Án (Project Home Hub)', hint: 'Home', run: () => setHomeHubOpen(true) },
      { id: 'cmd_theme', group: 'UI/UX', label: `Chuyển Giao Diện Sáng / Tối (Đang là ${themeMode === 'dark' ? 'Tối' : 'Sáng'})`, hint: 'Theme', run: () => setThemeMode(themeMode === 'dark' ? 'light' : 'dark') },
      { id: 'cmd_export', group: 'Studio', label: 'Mở Hộp Thoại Xuất Video WYSIWYG / 4K / GIF', hint: 'Export', run: () => setExportModalOpen(true) },
      { id: 'cmd_sub_srt', group: 'Subtitles', label: 'Xuất Phụ Đề Tiếng Việt (.SRT)', hint: 'SRT', run: () => void downloadSubtitles('srt') },
      { id: 'cmd_sub_vtt', group: 'Subtitles', label: 'Xuất Phụ Đề WebVTT (.VTT)', hint: 'VTT', run: () => void downloadSubtitles('vtt') },
      { id: 'cmd_chatcut', group: 'AI', label: 'Mở T-ChatCut Agentic Director', hint: '⌘K', run: () => setChatCutOpen(true) },
      { id: 'cmd_shortcuts', group: 'UI/UX', label: 'Xem Bảng Phím Tắt Chuyên Nghiệp', hint: '?', run: () => setShortcutsOpen(true) },
      { id: 'cmd_full', group: 'View', label: 'Bật/Tắt Toàn Màn Hình Preview', hint: '⌘⇧F', run: () => setFullscreenPreview(!fullscreenPreview) },
      { id: 'cmd_beatcut', group: 'Timeline', label: 'Beat-Cut: Tự cắt clip khớp Beat Markers', run: () => void autoCutSelectedClipToBeats() },
      { id: 'cmd_autosfx', group: 'Audio', label: 'Auto-SFX: Tự chèn Whoosh vào vết cắt', run: () => void autoSyncSfxAtCuts() },
      { id: 'cmd_remix', group: 'Audio', label: 'Smart Music Remix (Tự khớp độ dài + Outro)', run: () => void smartRemixSelectedMusic() },
      { id: 'cmd_colormatch', group: 'Color', label: 'Auto Color Match (Khớp màu clip liền trước)', run: () => void autoColorMatchToPreviousClip() },
      { id: 'cmd_tpl_pack', group: 'Template', label: 'Lưu Dự Án Thành Gói Mẫu (.tcapcut-tpl)', run: () => void exportCurrentAsTemplatePack() },
    ];

    templatesCatalog.forEach((tpl) => {
      base.push({ id: `tpl_${tpl.id}`, group: 'Template', label: `Mẫu: ${tpl.name}`, hint: tpl.aspectRatio, run: () => setTemplateModalPreset(tpl) });
    });
    lutsCatalog.forEach((lut) => {
      base.push({ id: `lut_${lut.id}`, group: '3D LUT', label: `Áp LUT: ${lut.title}`, hint: '17³ CUBE', run: () => void applyBuiltinLut(lut) });
    });
    VFX_CATALOG.forEach((vfx) => {
      base.push({ id: `vfx_${vfx.id}`, group: 'VFX GPU', label: `Gắn VFX #${vfx.shaderIndex}: ${vfx.name}`, run: () => void addVfxPreset(vfx) });
    });
    if (selectedClipId) {
      TRANSITIONS_CATALOG.forEach((tr) => {
        base.push({ id: `tr_${tr.id}`, group: 'Transition', label: `Chuyển cảnh: ${tr.name}`, run: () => void setClipTransition(selectedClipId, tr.id, true) });
      });
    }
    return base;
  }, [lutsBundle, tplsBundle, selectedClipId, fullscreenPreview, themeMode, setViralClipperOpen, setBatchFactoryOpen, setAiMediaBridgeOpen, setQuickCreateOpen, setMcpModalOpen, setRetentionModalOpen, setHomeHubOpen, setShortcutsOpen, setThemeMode, downloadSubtitles, setExportModalOpen, setChatCutOpen, setFullscreenPreview, autoCutSelectedClipToBeats, autoSyncSfxAtCuts, smartRemixSelectedMusic, autoColorMatchToPreviousClip, exportCurrentAsTemplatePack, setTemplateModalPreset, applyBuiltinLut, addVfxPreset, setClipTransition]);

  if (!open) return null;

  const q = query.trim().toLowerCase();
  const filtered = q ? actions.filter((a) => a.label.toLowerCase().includes(q) || a.group.toLowerCase().includes(q)) : actions.slice(0, 16);

  return (
    <div
      style={{ position: 'fixed', inset: 0, zIndex: 95, background: 'rgba(2, 6, 23, 0.65)', backdropFilter: 'blur(12px)', display: 'flex', alignItems: 'flex-start', justifyContent: 'center', paddingTop: 90 }}
      onClick={() => setCommandPaletteOpen(false)}
    >
      <div
        className="liquid-glass-modal"
        style={{ width: 'min(580px, 92vw)', padding: 14, display: 'flex', flexDirection: 'column', gap: 10 }}
        onClick={(e) => e.stopPropagation()}
      >
        <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
          <Command size={16} color="#22d3ee" />
          <input
            id="tcapcut-cmd-search"
            name="cmd_search"
            aria-label="Tìm nhanh lệnh, hiệu ứng VFX, 3D LUT hoặc mẫu"
            autoFocus
            className="glass-input"
            placeholder="Gõ tên lệnh, VFX, 3D LUT, Transition, Template..."
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Escape') setCommandPaletteOpen(false);
              if (e.key === 'Enter' && filtered[0]) {
                filtered[0].run();
                setCommandPaletteOpen(false);
              }
            }}
          />
          <button className="glass-btn" onClick={() => setCommandPaletteOpen(false)} aria-label="Đóng Command Palette">
            <X size={14} />
          </button>
        </div>
        <div className="glass-scroll" style={{ maxHeight: 320, overflowY: 'auto', display: 'flex', flexDirection: 'column', gap: 4 }}>
          {filtered.map((item) => (
            <button
              key={item.id}
              className="glass-btn"
              style={{ justifyContent: 'space-between', padding: '7px 10px', fontSize: 12 }}
              onClick={() => {
                item.run();
                setCommandPaletteOpen(false);
              }}
            >
              <span style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                {item.group === '3D LUT' ? <Palette size={13} color="#a78bfa" /> : <Sparkles size={13} color="#22d3ee" />}
                <span>{item.label}</span>
              </span>
              <span className="mono" style={{ fontSize: 10, color: 'var(--text-secondary)' }}>
                {item.group} {item.hint ? `· ${item.hint}` : ''}
              </span>
            </button>
          ))}
        </div>
      </div>
    </div>
  );
};
