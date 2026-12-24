import React, { Suspense, lazy, useEffect, useRef, useState } from 'react';
import {
  Activity,
  AlertTriangle,
  Archive,
  AudioWaveform,
  Bot,
  Clapperboard,
  Command,
  Cpu,
  Download,
  FileText,
  Flame,
  FolderPlus,
  History,
  Home,
  Keyboard,
  Layers,
  LayoutTemplate,
  Mic,
  Moon,
  MoreHorizontal,
  PanelLeftClose,
  PanelRightClose,
  Plug,
  QrCode,
  Redo2,
  RefreshCw,
  Rocket,
  Sparkles,
  Sun,
  Undo2,
  Upload,
  Wand2,
  Zap,
} from 'lucide-react';
import type { AspectRatioPreset } from '@t-capcut/schema';
import { CAPCUT_FONTS_CATALOG } from '@t-capcut/presets/core';
import { engineApi, presetFontUrl } from './engine/api';
import { LeftStudioPanel } from './components/LeftStudioPanel';
import { PlayerViewport } from './components/PlayerViewport';
import { RightInspector } from './components/RightInspector';
import { TimelineCanvas } from './components/TimelineCanvas';
import { playbackClock } from './engine/PlaybackClock';
import { useEditorStore } from './store/useEditorStore';

const ChatCutModal = lazy(() => import('./components/ChatCutModal').then((m) => ({ default: m.ChatCutModal })));
const CommandPaletteModal = lazy(() => import('./components/CommandPaletteModal').then((m) => ({ default: m.CommandPaletteModal })));
const ExportModal = lazy(() => import('./components/ExportModal').then((m) => ({ default: m.ExportModal })));
const HistoryDrawer = lazy(() => import('./components/HistoryDrawer').then((m) => ({ default: m.HistoryDrawer })));
const McpConnectModal = lazy(() => import('./components/McpConnectModal').then((m) => ({ default: m.McpConnectModal })));
const ProjectHomeModal = lazy(() => import('./components/ProjectHomeModal').then((m) => ({ default: m.ProjectHomeModal })));
const QuickCreateModal = lazy(() => import('./components/QuickCreateModal').then((m) => ({ default: m.QuickCreateModal })));
const RetentionAuditModal = lazy(() => import('./components/RetentionAuditModal').then((m) => ({ default: m.RetentionAuditModal })));
const ShortcutsModal = lazy(() => import('./components/ShortcutsModal').then((m) => ({ default: m.ShortcutsModal })));
const TemplateHubModal = lazy(() => import('./components/TemplateHubModal').then((m) => ({ default: m.TemplateHubModal })));
const TemplateModal = lazy(() => import('./components/TemplateModal').then((m) => ({ default: m.TemplateModal })));
const ViralClipperModal = lazy(() => import('./components/ViralClipperModal').then((m) => ({ default: m.ViralClipperModal })));
const BatchFactoryModal = lazy(() => import('./components/BatchFactoryModal').then((m) => ({ default: m.BatchFactoryModal })));
const AiMediaBridgeModal = lazy(() => import('./components/AiMediaBridgeModal').then((m) => ({ default: m.AiMediaBridgeModal })));
const TranscriptEditModal = lazy(() => import('./components/TranscriptEditModal').then((m) => ({ default: m.TranscriptEditModal })));
const HookWatchModal = lazy(() => import('./components/HookWatchModal').then((m) => ({ default: m.HookWatchModal })));
const WirelessImportModal = lazy(() => import('./components/WirelessImportModal').then((m) => ({ default: m.WirelessImportModal })));
const MotionStudioModal = lazy(() => import('./components/MotionStudioModal').then((m) => ({ default: m.MotionStudioModal })));
const AudioSynthModal = lazy(() => import('./components/AudioSynthModal').then((m) => ({ default: m.AudioSynthModal })));
const AiHubV11Modal = lazy(() => import('./components/AiHubV11Modal').then((m) => ({ default: m.AiHubV11Modal })));
const FootageFinderModal = lazy(() => import('./components/FootageFinderModal').then((m) => ({ default: m.FootageFinderModal })));
const VoiceStudioV12Modal = lazy(() => import('./components/VoiceStudioV12Modal').then((m) => ({ default: m.VoiceStudioV12Modal })));
const AiRecap7ActModal = lazy(() => import('./components/AiRecap7ActModal').then((m) => ({ default: m.AiRecap7ActModal })));
const OtaUpdaterModal = lazy(() => import('./components/OtaUpdaterModal').then((m) => ({ default: m.OtaUpdaterModal })));

const RATIOS: Array<Exclude<AspectRatioPreset, 'custom'>> = ['16:9', '9:16', '1:1', '4:3', '2.35:1'];

function readNumStorage(key: string, fallback: number): number {
  try {
    const v = Number(localStorage.getItem(key));
    return Number.isFinite(v) && v > 100 ? v : fallback;
  } catch {
    return fallback;
  }
}

export const App: React.FC = () => {
  const init = useEditorStore((s) => s.init);
  const project = useEditorStore((s) => s.project);
  const projectsList = useEditorStore((s) => s.projectsList);
  const busyTask = useEditorStore((s) => s.busyTask);
  const statusMessage = useEditorStore((s) => s.statusMessage);
  const errorMessage = useEditorStore((s) => s.errorMessage);
  const historyDrawerOpen = useEditorStore((s) => s.historyDrawerOpen);

  const selectProject = useEditorStore((s) => s.selectProject);
  const createProject = useEditorStore((s) => s.createProject);
  const undo = useEditorStore((s) => s.undo);
  const redo = useEditorStore((s) => s.redo);
  const setAspectRatio = useEditorStore((s) => s.setAspectRatio);
  const toggleProxyMode = useEditorStore((s) => s.toggleProxyMode);
  const setHistoryDrawerOpen = useEditorStore((s) => s.setHistoryDrawerOpen);
  const setChatCutOpen = useEditorStore((s) => s.setChatCutOpen);
  const setExportModalOpen = useEditorStore((s) => s.setExportModalOpen);
  const fullscreenPreview = useEditorStore((s) => s.fullscreenPreview);
  const setFullscreenPreview = useEditorStore((s) => s.setFullscreenPreview);
  const setCommandPaletteOpen = useEditorStore((s) => s.setCommandPaletteOpen);
  const templateHubOpen = useEditorStore((s) => s.templateHubOpen);
  const setTemplateHubOpen = useEditorStore((s) => s.setTemplateHubOpen);
  const setStatusMessage = useEditorStore((s) => s.setStatusMessage);
  const setErrorMessage = useEditorStore((s) => s.setErrorMessage);

  // v7.0 Minimal Specular Liquid Glass + Quick Create + MCP + Retention Audit + Home Hub
  const themeMode = useEditorStore((s) => s.themeMode);
  const glassLevel = useEditorStore((s) => s.glassLevel);
  const reduceTransparency = useEditorStore((s) => s.reduceTransparency);
  const setThemeMode = useEditorStore((s) => s.setThemeMode);
  const setGlassLevel = useEditorStore((s) => s.setGlassLevel);
  const setReduceTransparency = useEditorStore((s) => s.setReduceTransparency);
  const quickCreateOpen = useEditorStore((s) => s.quickCreateOpen);
  const setQuickCreateOpen = useEditorStore((s) => s.setQuickCreateOpen);
  const mcpModalOpen = useEditorStore((s) => s.mcpModalOpen);
  const mcpOnline = useEditorStore((s) => s.mcpOnline);
  const mcpToolCount = useEditorStore((s) => s.mcpToolCount);
  const setMcpModalOpen = useEditorStore((s) => s.setMcpModalOpen);
  const setHomeHubOpen = useEditorStore((s) => s.setHomeHubOpen);
  const homeHubOpen = useEditorStore((s) => s.homeHubOpen);
  const retentionModalOpen = useEditorStore((s) => s.retentionModalOpen);
  const retentionReport = useEditorStore((s) => s.retentionReport);
  const setRetentionModalOpen = useEditorStore((s) => s.setRetentionModalOpen);
  const shortcutsOpen = useEditorStore((s) => s.shortcutsOpen);
  const setShortcutsOpen = useEditorStore((s) => s.setShortcutsOpen);
  const chatCutOpen = useEditorStore((s) => s.chatCutOpen);
  const exportModalOpen = useEditorStore((s) => s.exportModalOpen);
  const commandPaletteOpen = useEditorStore((s) => s.commandPaletteOpen);
  const templateModalPreset = useEditorStore((s) => s.templateModalPreset);
  const importReport = useEditorStore((s) => s.importReport);
  const viralClipperOpen = useEditorStore((s) => s.viralClipperOpen);
  const setViralClipperOpen = useEditorStore((s) => s.setViralClipperOpen);
  const batchFactoryOpen = useEditorStore((s) => s.batchFactoryOpen);
  const setBatchFactoryOpen = useEditorStore((s) => s.setBatchFactoryOpen);
  const aiMediaBridgeOpen = useEditorStore((s) => s.aiMediaBridgeOpen);
  const setAiMediaBridgeOpen = useEditorStore((s) => s.setAiMediaBridgeOpen);

  const headerRef = useRef<HTMLElement | null>(null);
  const headerRectRef = useRef<DOMRect | null>(null);

  const [leftWidth, setLeftWidth] = useState(() => readNumStorage('tcapcut_left_w', 316));
  const [rightWidth, setRightWidth] = useState(() => readNumStorage('tcapcut_right_w', 348));
  const [timelineHeight, setTimelineHeight] = useState(() => readNumStorage('tcapcut_tl_h', 310));
  const [leftCollapsed, setLeftCollapsed] = useState(false);
  const [rightCollapsed, setRightCollapsed] = useState(false);
  const [moreMenuOpen, setMoreMenuOpen] = useState(false);
  const [transcriptOpen, setTranscriptOpen] = useState(false);
  const [hookWatchOpen, setHookWatchOpen] = useState(false);
  const [wirelessOpen, setWirelessOpen] = useState(false);
  const [motionStudioOpen, setMotionStudioOpen] = useState(false);
  const [audioSynthOpen, setAudioSynthOpen] = useState(false);
  const [aiHubV11Open, setAiHubV11Open] = useState(false);
  const [footageFinderOpen, setFootageFinderOpen] = useState(false);
  const [voiceStudioOpen, setVoiceStudioOpen] = useState(false);
  const [aiRecapOpen, setAiRecapOpen] = useState(false);
  const [otaOpen, setOtaOpen] = useState(false);
  const importZipRef = useRef<HTMLInputElement | null>(null);
  const refreshProjectsList = useEditorStore((s) => s.refreshProjectsList);

  const nativeInsetLeft =
    typeof window !== 'undefined'
      ? (window as unknown as { __TCAPCUT_NATIVE__?: { titlebarInsetLeft?: number } }).__TCAPCUT_NATIVE__?.titlebarInsetLeft ?? 0
      : 0;

  useEffect(() => {
    void init();
  }, [init]);

  // Register all embedded CapCut Vietnamese & Display @font-face rules for Canvas2D & UI
  useEffect(() => {
    const id = 'tcapcut-capcut-fonts';
    if (document.getElementById(id)) return;
    const styleEl = document.createElement('style');
    styleEl.id = id;
    styleEl.textContent = CAPCUT_FONTS_CATALOG.map(
      (f) =>
        `@font-face { font-family: "${f.family.replace(/"/g, '\\"')}"; src: url("${presetFontUrl(f.filename)}") format("${f.format}"); font-display: swap; }`
    ).join('\n');
    document.head.appendChild(styleEl);
    return () => {
      styleEl.remove();
    };
  }, []);

  // Sync Minimal Specular Liquid Glass theme, glass density, and macOS Reduce Transparency
  useEffect(() => {
    const html = document.documentElement;
    const body = document.body;
    html.classList.toggle('light', themeMode === 'light');
    body.classList.toggle('light', themeMode === 'light');
    body.classList.toggle('glass-clear', glassLevel === 'clear');
    body.classList.toggle('glass-solid', glassLevel === 'solid');
    body.classList.toggle('reduce-transparency', reduceTransparency);
    body.classList.toggle('native-host', nativeInsetLeft > 0);
    const nativeApi = (window as unknown as { tcapcutNative?: { setAppearance?: (m: 'dark' | 'light') => void } }).tcapcutNative;
    nativeApi?.setAppearance?.(themeMode);
  }, [themeMode, glassLevel, reduceTransparency, nativeInsetLeft]);

  useEffect(() => {
    const onNativeReduce = (ev: Event) => {
      const detail = (ev as CustomEvent<{ enabled?: boolean }>).detail;
      if (typeof detail?.enabled === 'boolean') {
        setReduceTransparency(detail.enabled);
      }
    };
    window.addEventListener('tcapcut-reduce-transparency', onNativeReduce);
    return () => window.removeEventListener('tcapcut-reduce-transparency', onNativeReduce);
  }, [setReduceTransparency]);

  // Cache header rect via ResizeObserver so hover specular rim causes ZERO reflow on mousemove
  useEffect(() => {
    const el = headerRef.current;
    if (!el) return;
    const updateRect = () => {
      headerRectRef.current = el.getBoundingClientRect();
    };
    updateRect();
    const ro = new ResizeObserver(updateRect);
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  useEffect(() => {
    if (!statusMessage) return;
    const t = setTimeout(() => setStatusMessage(null), 3800);
    return () => clearTimeout(t);
  }, [statusMessage, setStatusMessage]);

  useEffect(() => {
    if (!errorMessage) return;
    const t = setTimeout(() => setErrorMessage(null), 6000);
    return () => clearTimeout(t);
  }, [errorMessage, setErrorMessage]);

  // Pro NLE & CapCut Keyboard Shortcuts (Space, J/K/L Shuttle, Arrow Frame Step, I/O, [/], Cmd+B, Cmd+K, Cmd+Z)
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      const st = useEditorStore.getState();
      if (st.templateModalPreset || st.templateHubOpen) {
        if (e.key === 'Escape' && !st.busyTask) {
          if (st.templateModalPreset) st.setTemplateModalPreset(null);
          else st.setTemplateHubOpen(false);
        }
        return;
      }
      const target = e.target as HTMLElement | null;
      if (target && (target.tagName === 'INPUT' || target.tagName === 'TEXTAREA' || target.tagName === 'SELECT')) {
        return;
      }
      const mod = e.metaKey || e.ctrlKey;
      const key = e.key.toLowerCase();

      if (e.code === 'Space') {
        e.preventDefault();
        st.setIsPlaying(!st.isPlaying);
      } else if (key === 'j' && !mod) {
        playbackClock.shuttle('j');
        useEditorStore.setState({ isPlaying: true });
      } else if (key === 'k' && !mod) {
        playbackClock.shuttle('k');
        useEditorStore.setState({ isPlaying: false, playheadUs: playbackClock.getTimeUs() });
      } else if (key === 'l' && !mod) {
        playbackClock.shuttle('l');
        useEditorStore.setState({ isPlaying: true });
      } else if (e.key === 'ArrowLeft') {
        e.preventDefault();
        playbackClock.stepFrames(e.shiftKey ? -10 : -1, st.project?.settings.fps ?? 30);
        useEditorStore.setState({ isPlaying: false, playheadUs: playbackClock.getTimeUs() });
      } else if (e.key === 'ArrowRight') {
        e.preventDefault();
        playbackClock.stepFrames(e.shiftKey ? 10 : 1, st.project?.settings.fps ?? 30);
        useEditorStore.setState({ isPlaying: false, playheadUs: playbackClock.getTimeUs() });
      } else if (key === 'i' && !mod) {
        void st.setInOutPoint('in');
      } else if (key === 'o' && !mod) {
        void st.setInOutPoint('out');
      } else if (mod && key === 'k') {
        e.preventDefault();
        st.setChatCutOpen(!st.chatCutOpen);
      } else if (mod && key === 'p') {
        e.preventDefault();
        st.setCommandPaletteOpen(!st.commandPaletteOpen);
      } else if (mod && e.shiftKey && key === 'n') {
        e.preventDefault();
        st.setQuickCreateOpen(!st.quickCreateOpen, 'templates');
      } else if (mod && e.shiftKey && key === 'a') {
        e.preventDefault();
        st.setRetentionModalOpen(!st.retentionModalOpen, 'audit');
      } else if (mod && e.shiftKey && key === 'm') {
        e.preventDefault();
        st.setMcpModalOpen(!st.mcpModalOpen);
      } else if (mod && key === 'd') {
        e.preventDefault();
        void st.duplicateSelectedClip();
      } else if (e.key === '?') {
        e.preventDefault();
        st.setShortcutsOpen(!st.shortcutsOpen);
      } else if (mod && e.shiftKey && key === 'f') {
        e.preventDefault();
        st.setFullscreenPreview(!st.fullscreenPreview);
      } else if (e.key === 'Escape' && st.fullscreenPreview) {
        st.setFullscreenPreview(false);
      } else if (mod && key === 'b') {
        e.preventDefault();
        void st.splitClipAtPlayhead();
      } else if (mod && e.shiftKey && key === 'z') {
        e.preventDefault();
        void st.redo();
      } else if (mod && key === 'z') {
        e.preventDefault();
        void st.undo();
      } else if (key === 'q' || e.key === '[') {
        void st.rippleTrimClip('left');
      } else if (key === 'w' || e.key === ']') {
        void st.rippleTrimClip('right');
      } else if (key === 'v') {
        st.setTool('select');
      } else if (key === 'b' && !mod) {
        st.setTool('blade');
      } else if (key === 'm') {
        void st.addMarkerAtPlayhead();
      } else if (e.shiftKey && (e.key === 'Delete' || e.key === 'Backspace')) {
        void st.rippleDeleteClip();
      } else if (e.key === 'Delete' || e.key === 'Backspace') {
        void st.deleteSelectedClip();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, []);

  const startResize = (axis: 'left' | 'right' | 'timeline', downEvent: React.PointerEvent) => {
    downEvent.preventDefault();
    const startX = downEvent.clientX;
    const startY = downEvent.clientY;
    const origLeft = leftWidth;
    const origRight = rightWidth;
    const origTl = timelineHeight;

    const onMove = (ev: PointerEvent) => {
      if (axis === 'left') {
        const next = Math.min(460, Math.max(250, origLeft + (ev.clientX - startX)));
        setLeftWidth(next);
        localStorage.setItem('tcapcut_left_w', String(next));
      } else if (axis === 'right') {
        const next = Math.min(480, Math.max(290, origRight - (ev.clientX - startX)));
        setRightWidth(next);
        localStorage.setItem('tcapcut_right_w', String(next));
      } else {
        const next = Math.min(500, Math.max(210, origTl - (ev.clientY - startY)));
        setTimelineHeight(next);
        localStorage.setItem('tcapcut_tl_h', String(next));
      }
    };
    const onUp = () => {
      window.removeEventListener('pointermove', onMove);
      window.removeEventListener('pointerup', onUp);
    };
    window.addEventListener('pointermove', onMove);
    window.addEventListener('pointerup', onUp);
  };

  return (
    <div
      className={`tcapcut-shell ${project?.settings.coloristMode ? 'colorist-mode' : ''}`}
      style={{ padding: 10, gap: 6 }}
    >
      {/* Top macOS Tahoe Liquid Glass Navigation Chrome */}
      <header
        ref={headerRef}
        className="liquid-glass-chrome titlebar-drag"
        onPointerMove={(e) => {
          const r = headerRectRef.current;
          if (!r || !headerRef.current) return;
          headerRef.current.style.setProperty('--mx', `${e.clientX - r.left}px`);
          headerRef.current.style.setProperty('--my', `${e.clientY - r.top}px`);
        }}
        style={{
          height: 48,
          padding: `0 12px 0 ${Math.max(12, nativeInsetLeft)}px`,
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'space-between',
          gap: 8,
          flexShrink: 0,
          zIndex: 45,
        }}
      >
        {/* Left: Home, Brand, Project Picker, Undo/Redo */}
        <div className="titlebar-nodrag" style={{ display: 'flex', alignItems: 'center', gap: 5, minWidth: 0, flexShrink: 1 }}>
          <button
            className="glass-btn"
            style={{ padding: '4px 7px' }}
            onClick={() => setHomeHubOpen(true)}
            title="Không gian Dự Án & Khởi tạo nhanh"
          >
            <Home size={13} />
          </button>

          <img
            src="/logo.png"
            alt="T-CapCut Logo"
            style={{
              width: 24,
              height: 24,
              borderRadius: 6,
              border: '1px solid var(--line2)',
              flexShrink: 0,
            }}
          />
          <div style={{ display: 'flex', alignItems: 'center', gap: 5, flexShrink: 0 }}>
            <span style={{ fontSize: 13, fontWeight: 700, letterSpacing: '-0.02em' }}>T-CapCut</span>
            <span className="v7-badge mono" style={{ fontSize: 9.5, padding: '1px 5px' }}>v12.1</span>
          </div>

          <div style={{ width: 1, height: 18, background: 'var(--line2)', margin: '0 2px', flexShrink: 0 }} />

          <select
            id="tcapcut-project-select"
            name="project_select"
            aria-label="Chọn dự án hiện tại"
            className="glass-select"
            style={{ width: 136, minWidth: 96, padding: '4px 7px', fontSize: 11.5 }}
            value={project?.id ?? ''}
            onChange={(e) => void selectProject(e.target.value)}
          >
            {projectsList.map((p) => (
              <option key={p.id} value={p.id}>
                {p.name} ({p.clipCount})
              </option>
            ))}
          </select>

          <button className="glass-btn" style={{ padding: '4px 6px' }} onClick={() => void undo()} title="Undo (Cmd+Z)">
            <Undo2 size={13} />
          </button>
          <button className="glass-btn" style={{ padding: '4px 6px' }} onClick={() => void redo()} title="Redo (Cmd+Shift+Z)">
            <Redo2 size={13} />
          </button>
        </div>

        {/* Right: Compact Tahoe Controls — zero overflow at 1120px & 1440px */}
        <div className="titlebar-nodrag" style={{ display: 'flex', alignItems: 'center', gap: 5, flexShrink: 0, position: 'relative' }}>
          <select
            aria-label="Tỷ lệ khung hình"
            className="glass-select mono"
            style={{ width: 70, padding: '4px 6px', fontSize: 11 }}
            value={project?.settings.aspectRatio ?? '16:9'}
            onChange={(e) => void setAspectRatio(e.target.value as Exclude<AspectRatioPreset, 'custom'>)}
            title="Tỷ lệ khung hình Canvas"
          >
            {RATIOS.map((r) => (
              <option key={r} value={r}>
                {r}
              </option>
            ))}
          </select>

          <button
            className={`glass-btn ${quickCreateOpen ? 'glass-btn-active' : ''}`}
            style={{ padding: '5px 8px', fontSize: 11.5 }}
            onClick={() => setQuickCreateOpen(true, 'templates')}
            title="Quick Create Studio: 100 mẫu Chuẩn CapCut + AI Kịch Bản → Video (Cmd+Shift+N)"
          >
            <Zap size={12} style={{ color: 'var(--accent)' }} /> Làm Nhanh
          </button>

          <button
            className={`glass-btn ${retentionModalOpen ? 'glass-btn-active' : ''}`}
            style={{ padding: '5px 8px', fontSize: 11.5 }}
            onClick={() => setRetentionModalOpen(true, 'audit')}
            title="AI Kiểm Toán Giữ Chân, Brand Kit & Đổi Chữ Nhanh (Cmd+Shift+A)"
          >
            <Activity size={12} style={{ color: 'var(--accent)' }} />
            Audit {retentionReport ? <span className="mono">{retentionReport.score}</span> : ''}
          </button>

          <button
            className={`glass-btn ${mcpModalOpen ? 'glass-btn-active' : ''}`}
            style={{ padding: '5px 8px', fontSize: 11.5 }}
            onClick={() => setMcpModalOpen(true)}
            title="Kết nối MCP AI Bridge (Antigravity, Claude, Cursor, Codex — Cmd+Shift+M)"
          >
            <span
              style={{
                width: 6,
                height: 6,
                borderRadius: '50%',
                backgroundColor: mcpOnline ? 'var(--green)' : 'var(--dim)',
              }}
            />
            <Plug size={12} /> MCP <span className="mono" style={{ fontSize: 10.5 }}>{mcpToolCount}</span>
          </button>

          <button
            className="glass-btn"
            style={{ padding: '5px 8px', fontSize: 11.5 }}
            onClick={() => setChatCutOpen(true)}
            title="Mở T-ChatCut Copilot (Cmd+K)"
          >
            <Bot size={12} style={{ color: 'var(--accent)' }} /> AI
          </button>

          <button
            className="glass-btn"
            style={{ padding: '5px 7px' }}
            onClick={() => setThemeMode(themeMode === 'dark' ? 'light' : 'dark')}
            title={`Chuyển giao diện Sáng / Tối (hiện tại: ${themeMode === 'dark' ? 'Tối' : 'Sáng'})`}
          >
            {themeMode === 'dark' ? <Sun size={13} /> : <Moon size={13} />}
          </button>

          <button
            className={`glass-btn ${moreMenuOpen ? 'glass-btn-active' : ''}`}
            style={{ padding: '5px 7px' }}
            onClick={() => setMoreMenuOpen((v) => !v)}
            title="Thêm công cụ: Kho Mẫu, Proxy, Lịch sử, Độ mờ kính, Phím tắt"
          >
            <MoreHorizontal size={13} />
          </button>

          {moreMenuOpen && (
            <div
              className="liquid-glass-modal"
              style={{
                position: 'absolute',
                top: 42,
                right: 0,
                width: 274,
                padding: 8,
                borderRadius: 12,
                display: 'flex',
                flexDirection: 'column',
                gap: 4,
                zIndex: 80,
              }}
              onClick={() => setMoreMenuOpen(false)}
            >
              <button className="glass-btn" style={{ justifyContent: 'flex-start' }} onClick={() => setFootageFinderOpen(true)}>
                <Flame size={13} style={{ color: 'var(--amber)' }} /> YouTube Footage Finder &amp; Heatmap
              </button>
              <button className="glass-btn" style={{ justifyContent: 'flex-start' }} onClick={() => setVoiceStudioOpen(true)}>
                <Mic size={13} style={{ color: 'var(--cyan)' }} /> Voice Studio Pro &amp; Nhân Bản Giọng
              </button>
              <button className="glass-btn" style={{ justifyContent: 'flex-start' }} onClick={() => setAiRecapOpen(true)}>
                <Clapperboard size={13} style={{ color: 'var(--indigo)' }} /> AI Movie / Doc Recap 7-Hồi
              </button>
              <div style={{ height: 1, background: 'var(--line2)', margin: '2px 0' }} />
              <button className="glass-btn" style={{ justifyContent: 'flex-start' }} onClick={() => setWirelessOpen(true)}>
                <QrCode size={13} style={{ color: 'var(--cyan)' }} /> Nhập QR Điện Thoại (Wi-Fi LAN)
              </button>
              <button className="glass-btn" style={{ justifyContent: 'flex-start' }} onClick={() => setMotionStudioOpen(true)}>
                <Clapperboard size={13} style={{ color: 'var(--accent)' }} /> Motion Graphics Studio (DSL + QA)
              </button>
              <button className="glass-btn" style={{ justifyContent: 'flex-start' }} onClick={() => setAudioSynthOpen(true)}>
                <AudioWaveform size={13} style={{ color: 'var(--green)' }} /> Tổng Hợp SFX &amp; Nhạc Nền DSP
              </button>
              <button className="glass-btn" style={{ justifyContent: 'flex-start' }} onClick={() => setAiHubV11Open(true)}>
                <Sparkles size={13} style={{ color: 'var(--amber)' }} /> Local AI Suite (ONNX · Dub · OCR · TTS)
              </button>
              <div style={{ height: 1, background: 'var(--line2)', margin: '2px 0' }} />
              <button className="glass-btn" style={{ justifyContent: 'flex-start' }} onClick={() => setTranscriptOpen(true)}>
                <FileText size={13} style={{ color: 'var(--cyan)' }} /> Transcript Editor (Kiểu Descript)
              </button>
              <button className="glass-btn" style={{ justifyContent: 'flex-start' }} onClick={() => setHookWatchOpen(true)}>
                <Rocket size={13} style={{ color: 'var(--green)' }} /> A/B/C Hooks · Smart Template · Watch-Folder
              </button>
              <button className="glass-btn" style={{ justifyContent: 'flex-start' }} onClick={() => setViralClipperOpen(true)}>
                <Flame size={13} style={{ color: 'var(--amber)' }} /> Viral Clipper 9:16 (OpusClip)
              </button>
              <button className="glass-btn" style={{ justifyContent: 'flex-start' }} onClick={() => setBatchFactoryOpen(true)}>
                <Layers size={13} style={{ color: 'var(--green)' }} /> Batch Factory (CSV / JSON)
              </button>
              <button className="glass-btn" style={{ justifyContent: 'flex-start' }} onClick={() => setAiMediaBridgeOpen(true)}>
                <Wand2 size={13} style={{ color: 'var(--indigo)' }} /> Generative B-Roll (Veo / ComfyUI)
              </button>
              <div style={{ height: 1, background: 'var(--line2)', margin: '2px 0' }} />
              <button className="glass-btn" style={{ justifyContent: 'flex-start' }} onClick={() => void createProject(`Dự án ${projectsList.length + 1}`)}>
                <FolderPlus size={13} /> Tạo dự án mới
              </button>
              <button
                className="glass-btn"
                style={{ justifyContent: 'flex-start' }}
                disabled={!project}
                onClick={() => {
                  if (!project) return;
                  const a = document.createElement('a');
                  a.href = engineApi.exportProjectZipUrl(project.id, true);
                  a.download = `${project.name.replace(/[^a-zA-Z0-9_-]/g, '_')}.zip`;
                  a.click();
                  setStatusMessage(`Đang tải gói lưu trữ dự án "${project.name}.zip"...`);
                }}
              >
                <Archive size={13} style={{ color: 'var(--cyan)' }} /> Xuất Gói Dự Án (.ZIP)
              </button>
              <button className="glass-btn" style={{ justifyContent: 'flex-start' }} onClick={() => importZipRef.current?.click()}>
                <Upload size={13} style={{ color: 'var(--green)' }} /> Nhập Gói Dự Án (.ZIP)
              </button>
              <button className="glass-btn" style={{ justifyContent: 'flex-start' }} onClick={() => setOtaOpen(true)}>
                <RefreshCw size={13} style={{ color: 'var(--amber)' }} /> Kiểm Tra Cập Nhật OTA (v12)
              </button>
              <button className={`glass-btn ${templateHubOpen ? 'glass-btn-active' : ''}`} style={{ justifyContent: 'flex-start' }} onClick={() => setTemplateHubOpen(true)}>
                <LayoutTemplate size={13} /> Kho Mẫu & Nhập CapCut Draft
              </button>
              <button className={`glass-btn ${project?.settings.proxyEnabled ? 'glass-btn-active' : ''}`} style={{ justifyContent: 'flex-start' }} onClick={() => void toggleProxyMode()}>
                <Cpu size={13} /> Chế độ Proxy: {project?.settings.proxyEnabled ? 'BẬT' : 'TẮT'}
              </button>
              <button className={`glass-btn ${historyDrawerOpen ? 'glass-btn-active' : ''}`} style={{ justifyContent: 'flex-start' }} onClick={() => setHistoryDrawerOpen(!historyDrawerOpen)}>
                <History size={13} /> Lịch sử thao tác
              </button>
              <button className="glass-btn" style={{ justifyContent: 'flex-start' }} onClick={() => setCommandPaletteOpen(true)}>
                <Command size={13} /> Command Palette (⌘P)
              </button>
              <button className="glass-btn" style={{ justifyContent: 'flex-start' }} onClick={() => setGlassLevel(glassLevel === 'balanced' ? 'clear' : glassLevel === 'clear' ? 'solid' : 'balanced')}>
                <Layers size={13} /> Độ mờ kính: {glassLevel}
              </button>
              <button className="glass-btn" style={{ justifyContent: 'flex-start' }} onClick={() => setShortcutsOpen(true)}>
                <Keyboard size={13} /> Bảng phím tắt (?)
              </button>
              <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 4, marginTop: 2 }}>
                <button className={`glass-btn ${leftCollapsed ? 'glass-btn-active' : ''}`} onClick={() => setLeftCollapsed(!leftCollapsed)}>
                  <PanelLeftClose size={12} /> Trái
                </button>
                <button className={`glass-btn ${rightCollapsed ? 'glass-btn-active' : ''}`} onClick={() => setRightCollapsed(!rightCollapsed)}>
                  <PanelRightClose size={12} /> Phải
                </button>
              </div>
            </div>
          )}

          <button className="glass-btn glass-btn-primary" style={{ padding: '5px 11px', fontSize: 11.5 }} onClick={() => setExportModalOpen(true)}>
            <Download size={12} /> Xuất Video
          </button>
        </div>
      </header>

      {/* Resizable 3-Column Studio Workspace */}
      <div style={{ flex: 1, display: 'flex', gap: 0, minHeight: 0 }}>
        {!leftCollapsed && !fullscreenPreview && (
          <>
            <LeftStudioPanel widthPx={leftWidth} />
            <div className="pane-resizer-v" onPointerDown={(e) => startResize('left', e)} />
          </>
        )}
        <PlayerViewport />
        {!rightCollapsed && !fullscreenPreview && (
          <>
            <div className="pane-resizer-v" onPointerDown={(e) => startResize('right', e)} />
            <RightInspector widthPx={rightWidth} />
          </>
        )}
      </div>

      {!fullscreenPreview && (
        <>
          <div className="pane-resizer-h" onPointerDown={(e) => startResize('timeline', e)} />
          {/* Bottom 120Hz Virtualized Timeline */}
          <TimelineCanvas heightPx={timelineHeight} />
        </>
      )}

      {/* Status Toast */}
      {(busyTask || statusMessage) && (
        <div
          className="liquid-glass-pill"
          style={{
            position: 'fixed',
            bottom: timelineHeight + 22,
            left: '50%',
            transform: 'translateX(-50%)',
            padding: '7px 16px',
            fontSize: 12,
            fontWeight: 500,
            color: busyTask ? 'var(--accent)' : 'var(--green)',
            zIndex: 60,
          }}
        >
          {busyTask || statusMessage}
        </div>
      )}

      {/* Error Toast */}
      {errorMessage && (
        <div
          className="liquid-glass-pill"
          style={{
            position: 'fixed',
            top: 66,
            right: 20,
            padding: '8px 14px',
            fontSize: 12,
            fontWeight: 600,
            color: 'var(--rose)',
            borderColor: 'var(--rose)',
            display: 'flex',
            alignItems: 'center',
            gap: 8,
            zIndex: 70,
          }}
          onClick={() => setErrorMessage(null)}
        >
          <AlertTriangle size={14} style={{ color: 'var(--rose)' }} />
          <span>{errorMessage}</span>
        </div>
      )}

      <Suspense fallback={null}>
        {historyDrawerOpen && <HistoryDrawer />}
        {homeHubOpen && <ProjectHomeModal />}
        {quickCreateOpen && <QuickCreateModal />}
        {retentionModalOpen && <RetentionAuditModal />}
        {mcpModalOpen && <McpConnectModal />}
        {shortcutsOpen && <ShortcutsModal />}
        {templateHubOpen && <TemplateHubModal />}
        {(templateModalPreset || importReport) && <TemplateModal />}
        {commandPaletteOpen && <CommandPaletteModal />}
        {chatCutOpen && <ChatCutModal />}
        {exportModalOpen && <ExportModal />}
        {viralClipperOpen && <ViralClipperModal />}
        {batchFactoryOpen && <BatchFactoryModal />}
        {aiMediaBridgeOpen && <AiMediaBridgeModal />}
        {transcriptOpen && <TranscriptEditModal open={transcriptOpen} onClose={() => setTranscriptOpen(false)} />}
        {hookWatchOpen && <HookWatchModal open={hookWatchOpen} onClose={() => setHookWatchOpen(false)} />}
        {wirelessOpen && <WirelessImportModal open={wirelessOpen} onClose={() => setWirelessOpen(false)} />}
        {motionStudioOpen && <MotionStudioModal open={motionStudioOpen} onClose={() => setMotionStudioOpen(false)} />}
        {audioSynthOpen && <AudioSynthModal open={audioSynthOpen} onClose={() => setAudioSynthOpen(false)} />}
        {aiHubV11Open && <AiHubV11Modal open={aiHubV11Open} onClose={() => setAiHubV11Open(false)} />}
        {footageFinderOpen && <FootageFinderModal open={footageFinderOpen} onClose={() => setFootageFinderOpen(false)} />}
        {voiceStudioOpen && <VoiceStudioV12Modal open={voiceStudioOpen} onClose={() => setVoiceStudioOpen(false)} />}
        {aiRecapOpen && <AiRecap7ActModal open={aiRecapOpen} onClose={() => setAiRecapOpen(false)} />}
        {otaOpen && <OtaUpdaterModal open={otaOpen} onClose={() => setOtaOpen(false)} />}
      </Suspense>

      <input
        ref={importZipRef}
        type="file"
        accept=".zip"
        style={{ display: 'none' }}
        onChange={(e) => {
          const file = e.target.files?.[0];
          if (file) {
            void engineApi
              .importProjectZip(file)
              .then(async (res) => {
                await refreshProjectsList();
                await selectProject(res.project.id);
                setStatusMessage(`Đã nhập dự án "${res.project.name}" (${res.extractedFiles} tệp media/LUT)!`);
              })
              .catch((err) => {
                setErrorMessage(`Lỗi nhập gói ZIP: ${err instanceof Error ? err.message : String(err)}`);
              });
          }
          e.target.value = '';
        }}
      />
    </div>
  );
};
