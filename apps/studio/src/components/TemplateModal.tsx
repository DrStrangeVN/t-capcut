import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowLeft,
  Check,
  ChevronLeft,
  ChevronRight,
  Download,
  Film,
  FolderOpen,
  Image as ImageIcon,
  Music,
  Palette,
  Pause,
  Play,
  RotateCcw,
  Scissors,
  Sliders,
  Sparkles,
  Type,
  Volume2,
  VolumeX,
  Wand2,
  X,
  Zap,
} from 'lucide-react';
import { US_PER_SEC, type MediaAsset } from '@t-capcut/schema';
import { AUDIO_BY_ID } from '@t-capcut/presets/core';
import { LUT_BY_ID } from '@t-capcut/presets/luts';
import { VIDEO_TEMPLATES_CATALOG } from '@t-capcut/presets/templates';
import { assetMediaUrl, engineApi } from '../engine/api';
import { SCENE_BY_ID, resolveTemplateSceneIds } from '../engine/templateSceneCatalog';
import { useEditorStore } from '../store/useEditorStore';
import { TemplateRealPreview } from './TemplateRealPreview';

function formatSec(us: number): string {
  return `${(Math.max(0, us) / US_PER_SEC).toFixed(1)}s`;
}

export const TemplateModal: React.FC = () => {
  const project = useEditorStore((s) => s.project);
  const template = useEditorStore((s) => s.templateModalPreset);
  const importReport = useEditorStore((s) => s.importReport);
  const setTemplateModalPreset = useEditorStore((s) => s.setTemplateModalPreset);
  const setImportReport = useEditorStore((s) => s.setImportReport);
  const applyTemplateProject = useEditorStore((s) => s.applyTemplateProject);
  const replaceClipAsset = useEditorStore((s) => s.replaceClipAsset);
  const uploadMediaFile = useEditorStore((s) => s.uploadMediaFile);
  const commitProject = useEditorStore((s) => s.commitProject);
  const setStatusMessage = useEditorStore((s) => s.setStatusMessage);
  const setErrorMessage = useEditorStore((s) => s.setErrorMessage);

  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const demoVideoRef = useRef<HTMLVideoElement | null>(null);

  // Stage 1 ('preview'): CapCut Demo Theater with real rendered MP4 + sound
  // Stage 2 ('edit'): CapCut Guided Slot Studio with live WebGL2 preview + bottom horizontal slot tray
  const [stage, setStage] = useState<'preview' | 'edit'>('preview');
  const [demoMuted, setDemoMuted] = useState<boolean>(false);
  const [demoPlaying, setDemoPlaying] = useState<boolean>(true);
  const [demoCurSec, setDemoCurSec] = useState<number>(0);
  const [demoDurSec, setDemoDurSec] = useState<number>(0);
  const [playingSlotIdx, setPlayingSlotIdx] = useState<number>(0);
  const [rightTab, setRightTab] = useState<'media' | 'text'>('media');

  // Assigned slot -> MediaAsset (local map ensures newly imported files appear immediately without waiting for re-render lag)
  const [slotAssetsMap, setSlotAssetsMap] = useState<Record<number, MediaAsset>>({});
  const [slotSlipUs, setSlotSlipUs] = useState<Record<number, number>>({});
  const [textOverrides, setTextOverrides] = useState<Record<number, string>>({});
  const [activeSlotIdx, setActiveSlotIdx] = useState<number>(0);
  const activeSlotIdxRef = useRef<number>(0);
  const setActiveSlotSafe = (idx: number) => {
    activeSlotIdxRef.current = idx;
    setActiveSlotIdx(idx);
  };
  const [focusSlotIdx, setFocusSlotIdx] = useState<number | null>(null);
  const [seekTrigger, setSeekTrigger] = useState<number>(0);
  const [importingFiles, setImportingFiles] = useState<boolean>(false);
  const [buildingAction, setBuildingAction] = useState<'none' | 'timeline' | 'export' | 'demo'>('none');

  // Reset cleanly whenever a new template is opened
  useEffect(() => {
    if (!template) return;
    setStage(template.previewVideoUrl ? 'preview' : 'edit');
    setDemoMuted(false);
    setDemoPlaying(true);
    setDemoCurSec(0);
    setDemoDurSec(0);
    setPlayingSlotIdx(0);
    setRightTab('media');
    setSlotAssetsMap({});
    setSlotSlipUs({});
    setTextOverrides({});
    setActiveSlotSafe(0);
    setFocusSlotIdx(null);
    setSeekTrigger(0);
    setBuildingAction('none');
  }, [template?.id]);

  // Attempt unmuted autoplay in Stage 1 Demo Theater; gracefully fall back to muted if browser policy blocks
  useEffect(() => {
    if (stage !== 'preview' || !template?.previewVideoUrl) return;
    const vid = demoVideoRef.current;
    if (!vid) return;
    vid.muted = false;
    vid.volume = 0.85;
    vid.currentTime = 0;
    const p = vid.play();
    if (p && typeof p.catch === 'function') {
      p.catch(() => {
        if (!demoVideoRef.current) return;
        demoVideoRef.current.muted = true;
        setDemoMuted(true);
        void demoVideoRef.current.play().catch(() => {});
      });
    }
  }, [stage, template?.id, template?.previewVideoUrl]);

  // Prev / Next CapCut feed switcher in Stage 1 Demo Theater
  const catalogIdx = useMemo(
    () => (template ? VIDEO_TEMPLATES_CATALOG.findIndex((t) => t.id === template.id) : -1),
    [template?.id]
  );
  const goToCatalogOffset = (delta: number) => {
    if (catalogIdx < 0 || VIDEO_TEMPLATES_CATALOG.length < 2) return;
    const nextIdx = (catalogIdx + delta + VIDEO_TEMPLATES_CATALOG.length) % VIDEO_TEMPLATES_CATALOG.length;
    setTemplateModalPreset(VIDEO_TEMPLATES_CATALOG[nextIdx]!);
  };

  useEffect(() => {
    if (stage !== 'preview' || catalogIdx < 0) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.target instanceof HTMLInputElement || e.target instanceof HTMLTextAreaElement) return;
      if (e.key === 'ArrowLeft') {
        e.preventDefault();
        const prevIdx = (catalogIdx - 1 + VIDEO_TEMPLATES_CATALOG.length) % VIDEO_TEMPLATES_CATALOG.length;
        setTemplateModalPreset(VIDEO_TEMPLATES_CATALOG[prevIdx]!);
      } else if (e.key === 'ArrowRight') {
        e.preventDefault();
        const nextIdx = (catalogIdx + 1) % VIDEO_TEMPLATES_CATALOG.length;
        setTemplateModalPreset(VIDEO_TEMPLATES_CATALOG[nextIdx]!);
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [stage, catalogIdx, setTemplateModalPreset]);

  const projectVisualAssets: MediaAsset[] = useMemo(() => {
    if (!project) return [];
    return Object.values(project.assets).filter((a) => a.kind === 'video' || a.kind === 'image');
  }, [project]);

  const templateSceneIds = useMemo(
    () => (template ? resolveTemplateSceneIds(template) : []),
    [template]
  );

  // Ordered array of MediaAsset | null passed straight into TemplateRealPreview
  const slotAssetsArray = useMemo<Array<MediaAsset | null>>(() => {
    if (!template) return [];
    return template.slots.map((_, idx) => slotAssetsMap[idx] ?? null);
  }, [template, slotAssetsMap]);

  if (!template && !importReport) return null;

  // Preserve External CapCut/FCPXML/OTIO Import Compatibility Report Modal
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
          style={{
            width: 'min(640px, 95vw)',
            maxHeight: '86vh',
            display: 'flex',
            flexDirection: 'column',
            borderRadius: 20,
            overflow: 'hidden',
            border: '1px solid var(--line2)',
          }}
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
                Độ tương thích ánh xạ hiệu ứng/chuyển cảnh:{' '}
                <strong className="mono" style={{ color: 'var(--accent)' }}>
                  {importReport.compatibilityPct}%
                </strong>
              </div>
            </div>
            <button className="glass-btn" onClick={() => setImportReport(null)}>
              <X size={15} />
            </button>
          </div>
          <div className="glass-scroll" style={{ padding: 16, overflowY: 'auto', display: 'flex', flexDirection: 'column', gap: 10 }}>
            {importReport.mappedItems.length > 0 && (
              <div style={{ padding: 10, borderRadius: 12, background: 'rgba(52,211,153,0.08)', border: '1px solid rgba(52,211,153,0.28)', fontSize: 11.5 }}>
                <div style={{ fontWeight: 700, color: 'var(--green)', marginBottom: 4 }}>
                  Đã ánh xạ 1:1 ({importReport.mappedItems.length})
                </div>
                <div style={{ color: 'var(--text-secondary)' }}>{importReport.mappedItems.slice(0, 8).join(' · ')}</div>
              </div>
            )}
            {importReport.fallbackItems.length > 0 && (
              <div style={{ padding: 10, borderRadius: 12, background: 'rgba(251,191,36,0.08)', border: '1px solid rgba(251,191,36,0.28)', fontSize: 11.5 }}>
                <div style={{ fontWeight: 700, color: 'var(--amber)', marginBottom: 4 }}>
                  Fallback ({importReport.fallbackItems.length})
                </div>
                <div>{importReport.fallbackItems.join(' · ')}</div>
              </div>
            )}
            {importReport.missingMediaSlots.length > 0 && (
              <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
                <div style={{ fontSize: 12, fontWeight: 700, color: 'var(--cyan)' }}>
                  Auto-Slot Replacement ({importReport.missingMediaSlots.length} clip gốc chưa có trên máy):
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
                      {projectVisualAssets.map((a) => (
                        <option key={a.id} value={a.id}>{a.name}</option>
                      ))}
                    </select>
                  </div>
                ))}
              </div>
            )}
          </div>
          <div style={{ padding: '12px 18px', borderTop: '1px solid var(--line)', display: 'flex', justifyContent: 'flex-end' }}>
            <button className="glass-btn glass-btn-primary" onClick={() => setImportReport(null)}>
              Xong &amp; Chỉnh Trên Timeline
            </button>
          </div>
        </div>
      </div>
    );
  }

  if (!template) return null;

  const lutInfo = LUT_BY_ID[template.lutId];
  const musicInfo = AUDIO_BY_ID[template.musicId];
  const mainSlots = template.slots.filter((s) => s.trackRole !== 'overlay');
  const totalSec = (
    (mainSlots.length > 0 ? mainSlots : template.slots).reduce((acc, s) => acc + s.durationUs, 0) / US_PER_SEC
  ).toFixed(1);
  const filledCount = Object.keys(slotAssetsMap).length;
  const activeSlot = template.slots[activeSlotIdx] ?? template.slots[0]!;
  const activeAsset = slotAssetsMap[activeSlotIdx] ?? null;

  const findNextEmptySlot = (map: Record<number, MediaAsset>, startAfter: number): number => {
    for (let i = startAfter + 1; i < template.slots.length; i++) {
      if (!map[i]) return i;
    }
    for (let i = 0; i < template.slots.length; i++) {
      if (!map[i]) return i;
    }
    return Math.min(template.slots.length - 1, startAfter + 1);
  };

  const assignAssetsSequentially = (newAssets: MediaAsset[], startIdx: number) => {
    if (newAssets.length === 0) return;
    setSlotAssetsMap((prev) => {
      const next = { ...prev };
      let cursor = startIdx;
      for (const a of newAssets) {
        if (cursor >= template.slots.length) break;
        next[cursor] = a;
        cursor += 1;
      }
      const nextFocus = findNextEmptySlot(next, Math.min(template.slots.length - 1, startIdx + newAssets.length - 1));
      setActiveSlotSafe(nextFocus);
      setFocusSlotIdx(startIdx);
      setSeekTrigger((t) => t + 1);
      return next;
    });
  };

  const handleAssignSingleAsset = (asset: MediaAsset) => {
    const targetIdx = activeSlotIdxRef.current;
    const tentativeNext = Math.min(template.slots.length - 1, targetIdx + 1);
    activeSlotIdxRef.current = tentativeNext;
    setSlotAssetsMap((prev) => {
      const next = { ...prev, [targetIdx]: asset };
      const nextIdx = findNextEmptySlot(next, targetIdx);
      setActiveSlotSafe(nextIdx);
      return next;
    });
    setSlotSlipUs((prev) => ({ ...prev, [targetIdx]: 0 }));
    setFocusSlotIdx(targetIdx);
    setSeekTrigger((t) => t + 1);
  };

  // CapCut-style fast picker: uses macOS native zero-copy file picker inside T-CapCut.app,
  // falling back to <input type="file"> in standard browser mode.
  const handlePickFromDevice = async () => {
    const native = (window as unknown as {
      tcapcutNative?: { pickLocalFiles?: () => Promise<string[]> };
    }).tcapcutNative;

    if (native?.pickLocalFiles) {
      setImportingFiles(true);
      try {
        const paths = await native.pickLocalFiles();
        if (!paths || paths.length === 0) return;
        const imported: MediaAsset[] = [];
        for (const fp of paths) {
          try {
            const { asset } = await engineApi.importMediaPath(fp, true);
            if (asset.kind === 'video' || asset.kind === 'image') {
              imported.push(asset);
            }
          } catch {
            /* skip unreadable file */
          }
        }
        if (imported.length > 0 && project) {
          const nextProj = JSON.parse(JSON.stringify(project)) as typeof project;
          for (const a of imported) nextProj.assets[a.id] = a;
          await commitProject(`Nhập ${imported.length} clip cho mẫu`, nextProj);
          assignAssetsSequentially(imported, activeSlotIdx);
          setStatusMessage(`Đã thêm ${imported.length} video/ảnh vào mẫu "${template.name}"!`);
        }
      } catch (err) {
        setErrorMessage(`Không mở được file từ máy: ${err instanceof Error ? err.message : String(err)}`);
      } finally {
        setImportingFiles(false);
      }
      return;
    }

    fileInputRef.current?.click();
  };

  const handleBrowserFilesPicked = async (files: FileList | null) => {
    if (!files || files.length === 0) return;
    setImportingFiles(true);
    try {
      const imported: MediaAsset[] = [];
      for (const f of Array.from(files)) {
        const beforeIds = new Set(Object.keys(useEditorStore.getState().project?.assets ?? {}));
        await uploadMediaFile(f);
        const afterAssets = useEditorStore.getState().project?.assets ?? {};
        const added = Object.values(afterAssets).find(
          (a) => !beforeIds.has(a.id) && (a.kind === 'video' || a.kind === 'image')
        );
        if (added) imported.push(added);
      }
      if (imported.length > 0) {
        assignAssetsSequentially(imported, activeSlotIdx);
        setStatusMessage(`Đã nạp ${imported.length} video/ảnh vào mẫu "${template.name}"!`);
      }
    } finally {
      setImportingFiles(false);
    }
  };

  const handleAutoFillFromProject = () => {
    if (projectVisualAssets.length === 0) return;
    const filled: Record<number, MediaAsset> = {};
    template.slots.forEach((_, idx) => {
      filled[idx] = projectVisualAssets[idx % projectVisualAssets.length]!;
    });
    setSlotAssetsMap(filled);
    setFocusSlotIdx(0);
    setSeekTrigger((t) => t + 1);
  };

  // Resolve all slots cleanly: user's assigned clips stay locked; unfilled slots use HD demo pack so buttons NEVER lock!
  const resolveFinalSlots = async (forcePureDemo = false): Promise<Array<MediaAsset | null>> => {
    const hasMissing = forcePureDemo || template.slots.some((_, idx) => !slotAssetsMap[idx]);
    let demoPackAssets: MediaAsset[] = [];
    if (hasMissing) {
      try {
        const pack = await engineApi.createTemplateDemoPack(templateSceneIds, template.category);
        demoPackAssets = pack.assets;
      } catch {
        demoPackAssets = [];
      }
    }
    const userPickedList = Object.values(slotAssetsMap);
    return template.slots.map((_, idx) => {
      if (!forcePureDemo && slotAssetsMap[idx]) return slotAssetsMap[idx]!;
      if (demoPackAssets.length > 0) return demoPackAssets[idx % demoPackAssets.length]!;
      if (!forcePureDemo && userPickedList.length > 0) return userPickedList[idx % userPickedList.length]!;
      return projectVisualAssets.length > 0 ? projectVisualAssets[idx % projectVisualAssets.length]! : null;
    });
  };

  const handleCommitTemplate = async (mode: 'timeline' | 'export' | 'demo') => {
    setBuildingAction(mode);
    try {
      const resolved = await resolveFinalSlots(mode === 'demo');
      await applyTemplateProject(template, resolved, {
        slotSlipUs,
        textOverrides,
        openExportAfter: mode === 'export',
      });
    } finally {
      setBuildingAction('none');
    }
  };

  const maxSlipUs =
    activeAsset && activeAsset.kind === 'video'
      ? Math.max(0, activeAsset.durationUs - activeSlot.durationUs)
      : 0;
  const currentSlipUs = Math.min(maxSlipUs, slotSlipUs[activeSlotIdx] ?? 0);

  return (
    <div
      style={{
        position: 'fixed',
        inset: 0,
        zIndex: 85,
        background: 'rgba(3, 6, 14, 0.82)',
        backdropFilter: 'blur(18px)',
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'center',
        padding: 16,
      }}
      onClick={() => setTemplateModalPreset(null)}
    >
      <div
        className="nle-content-surface"
        onClick={(e) => e.stopPropagation()}
        style={{
          width: stage === 'preview' ? 'min(960px, 95vw)' : 'min(1120px, 96vw)',
          height: stage === 'preview' ? 'min(740px, 90vh)' : 'min(840px, 92vh)',
          maxHeight: '93vh',
          display: 'flex',
          flexDirection: 'column',
          borderRadius: 20,
          overflow: 'hidden',
          border: '1px solid var(--line2)',
        }}
      >
        {/* Top Bar with 2-Stage Switcher */}
        <div
          style={{
            flexShrink: 0,
            padding: '12px 18px',
            background: 'var(--side-bg)',
            borderBottom: '1px solid var(--line)',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'space-between',
            gap: 12,
          }}
        >
          <div style={{ display: 'flex', alignItems: 'center', gap: 10, minWidth: 0 }}>
            {stage === 'edit' && template.previewVideoUrl && (
              <button
                className="glass-btn"
                style={{ padding: '5px 8px', fontSize: 11 }}
                onClick={() => setStage('preview')}
                title="Quay lại xem video Demo"
              >
                <ArrowLeft size={13} /> Demo
              </button>
            )}
            <div style={{ minWidth: 0 }}>
              <div style={{ fontSize: 14.5, fontWeight: 750, color: 'var(--text)', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                {template.name}
              </div>
              <div style={{ fontSize: 11, color: 'var(--muted)', display: 'flex', alignItems: 'center', gap: 6, flexWrap: 'wrap' }}>
                <span className="mono">{template.aspectRatio}</span>
                <span>·</span>
                <span className="mono">{totalSec}s</span>
                <span>·</span>
                <span>{template.slots.length} cảnh</span>
                <span>·</span>
                <span className="mono">{template.bpm} BPM</span>
              </div>
            </div>
          </div>

          <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
            {template.previewVideoUrl && (
              <div className="v7-seg">
                <button
                  className={`v7-seg-btn ${stage === 'preview' ? 'active' : ''}`}
                  onClick={() => setStage('preview')}
                >
                  1. Xem Demo
                </button>
                <button
                  className={`v7-seg-btn ${stage === 'edit' ? 'active' : ''}`}
                  onClick={() => setStage('edit')}
                >
                  2. Thay Clip &amp; Chữ
                </button>
              </div>
            )}
            <button className="glass-btn" onClick={() => setTemplateModalPreset(null)} aria-label="Đóng">
              <X size={15} />
            </button>
          </div>
        </div>

        {/* STAGE 1: CapCut Demo Theater (Real rendered MP4 video with sound + big unblocked CTA) */}
        {stage === 'preview' && template.previewVideoUrl ? (
          <div
            style={{
              flex: 1,
              minHeight: 0,
              display: 'grid',
              gridTemplateColumns: 'minmax(0, 1.15fr) minmax(300px, 0.85fr)',
              overflow: 'hidden',
            }}
          >
            {/* Left: Real Rendered MP4 Theater */}
            <div
              style={{
                background: '#05070c',
                borderRight: '1px solid var(--line)',
                display: 'flex',
                flexDirection: 'column',
                alignItems: 'center',
                justifyContent: 'center',
                padding: 20,
                position: 'relative',
                minHeight: 0,
              }}
            >
              {catalogIdx >= 0 && (
                <>
                  <button
                    className="glass-btn"
                    title="Mẫu trước (←)"
                    aria-label="Mẫu trước"
                    onClick={() => goToCatalogOffset(-1)}
                    style={{
                      position: 'absolute',
                      left: 12,
                      top: '50%',
                      transform: 'translateY(-50%)',
                      width: 34,
                      height: 34,
                      padding: 0,
                      borderRadius: '50%',
                      justifyContent: 'center',
                      background: 'rgba(15, 20, 32, 0.82)',
                      border: '1px solid rgba(255,255,255,0.16)',
                      zIndex: 4,
                    }}
                  >
                    <ChevronLeft size={17} />
                  </button>
                  <button
                    className="glass-btn"
                    title="Mẫu tiếp theo (→)"
                    aria-label="Mẫu tiếp theo"
                    onClick={() => goToCatalogOffset(1)}
                    style={{
                      position: 'absolute',
                      right: 12,
                      top: '50%',
                      transform: 'translateY(-50%)',
                      width: 34,
                      height: 34,
                      padding: 0,
                      borderRadius: '50%',
                      justifyContent: 'center',
                      background: 'rgba(15, 20, 32, 0.82)',
                      border: '1px solid rgba(255,255,255,0.16)',
                      zIndex: 4,
                    }}
                  >
                    <ChevronRight size={17} />
                  </button>
                </>
              )}
              <video
                ref={demoVideoRef}
                src={template.previewVideoUrl}
                poster={template.previewPosterUrl}
                loop
                playsInline
                muted={demoMuted}
                onPlay={() => setDemoPlaying(true)}
                onPause={() => setDemoPlaying(false)}
                onLoadedMetadata={(e) => setDemoDurSec(e.currentTarget.duration || 0)}
                onTimeUpdate={(e) => setDemoCurSec(e.currentTarget.currentTime || 0)}
                onClick={() => {
                  const v = demoVideoRef.current;
                  if (!v) return;
                  if (v.paused) void v.play().catch(() => {});
                  else v.pause();
                }}
                style={{
                  maxWidth: '100%',
                  maxHeight: 'calc(100% - 44px)',
                  borderRadius: 14,
                  boxShadow: '0 20px 50px rgba(0,0,0,0.65)',
                  background: '#000',
                  cursor: 'pointer',
                }}
              />

              {/* CapCut-style Always-Visible Demo Transport Bar */}
              <div
                style={{
                  marginTop: 12,
                  width: 'min(420px, 96%)',
                  display: 'flex',
                  alignItems: 'center',
                  gap: 9,
                  padding: '6px 10px',
                  borderRadius: 11,
                  background: 'rgba(15, 20, 32, 0.88)',
                  border: '1px solid rgba(255,255,255,0.1)',
                }}
              >
                <button
                  className="glass-btn"
                  style={{ padding: '4px 7px' }}
                  title={demoPlaying ? 'Tạm dừng' : 'Phát Demo'}
                  onClick={() => {
                    const v = demoVideoRef.current;
                    if (!v) return;
                    if (v.paused) void v.play().catch(() => {});
                    else v.pause();
                  }}
                >
                  {demoPlaying ? <Pause size={12} /> : <Play size={12} />}
                </button>
                <div
                  style={{
                    flex: 1,
                    height: 6,
                    borderRadius: 99,
                    background: 'rgba(255,255,255,0.14)',
                    cursor: 'pointer',
                    position: 'relative',
                    overflow: 'hidden',
                  }}
                  onClick={(e) => {
                    const v = demoVideoRef.current;
                    if (!v || !demoDurSec) return;
                    const rect = e.currentTarget.getBoundingClientRect();
                    const frac = Math.max(0, Math.min(1, (e.clientX - rect.left) / Math.max(1, rect.width)));
                    v.currentTime = frac * demoDurSec;
                    setDemoCurSec(v.currentTime);
                  }}
                >
                  <div
                    style={{
                      width: `${demoDurSec > 0 ? Math.min(100, (demoCurSec / demoDurSec) * 100) : 0}%`,
                      height: '100%',
                      background: 'linear-gradient(90deg, var(--accent), #38bdf8)',
                      borderRadius: 99,
                    }}
                  />
                </div>
                <span className="mono" style={{ fontSize: 10.5, color: '#cbd5e1', minWidth: 68, textAlign: 'right' }}>
                  {demoCurSec.toFixed(1)}s / {(demoDurSec || Number(totalSec)).toFixed(1)}s
                </span>
                <button
                  className={`glass-btn ${!demoMuted ? 'glass-btn-active' : ''}`}
                  style={{ padding: '4px 8px', fontSize: 10.5 }}
                  title={demoMuted ? 'Bật âm thanh' : 'Tắt âm thanh'}
                  onClick={() => {
                    const next = !demoMuted;
                    setDemoMuted(next);
                    if (demoVideoRef.current) {
                      demoVideoRef.current.muted = next;
                      if (!next) void demoVideoRef.current.play().catch(() => {});
                    }
                  }}
                >
                  {demoMuted ? <VolumeX size={12} /> : <Volume2 size={12} color="#34d399" />}
                </button>
              </div>
            </div>

            {/* Right: Template Details + Huge CapCut CTA */}
            <div
              className="glass-scroll"
              style={{
                padding: 20,
                overflowY: 'auto',
                display: 'flex',
                flexDirection: 'column',
                gap: 14,
              }}
            >
              <div>
                <span
                  style={{
                    display: 'inline-block',
                    fontSize: 10.5,
                    fontWeight: 700,
                    color: 'var(--accent)',
                    background: 'var(--accent-s)',
                    padding: '3px 9px',
                    borderRadius: 999,
                    marginBottom: 8,
                  }}
                >
                  {template.categoryLabel}
                </span>
                <div style={{ fontSize: 18, fontWeight: 800, color: 'var(--text)', lineHeight: 1.25 }}>
                  {template.name}
                </div>
                <div style={{ fontSize: 12.5, color: 'var(--muted)', marginTop: 6, lineHeight: 1.5 }}>
                  {template.desc}
                </div>
              </div>

              {/* Specs Grid */}
              <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 8 }}>
                <div style={{ padding: '9px 11px', borderRadius: 11, background: 'var(--raised)', border: '1px solid var(--line)' }}>
                  <div style={{ fontSize: 10, color: 'var(--dim)', display: 'flex', alignItems: 'center', gap: 4 }}>
                    <Palette size={11} /> Màu 3D LUT
                  </div>
                  <div style={{ fontSize: 12, fontWeight: 650, marginTop: 3, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                    {lutInfo?.title ?? template.lutId}
                  </div>
                </div>
                <div style={{ padding: '9px 11px', borderRadius: 11, background: 'var(--raised)', border: '1px solid var(--line)' }}>
                  <div style={{ fontSize: 10, color: 'var(--dim)', display: 'flex', alignItems: 'center', gap: 4 }}>
                    <Music size={11} /> Nhạc nền
                  </div>
                  <div style={{ fontSize: 12, fontWeight: 650, marginTop: 3, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                    {musicInfo?.name ?? template.musicId}
                  </div>
                </div>
              </div>

              {/* Slot Breakdown */}
              <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
                <div style={{ fontSize: 11.5, fontWeight: 700, color: 'var(--muted)' }}>
                  Cấu trúc {template.slots.length} khung clip ({totalSec}s):
                </div>
                <div style={{ display: 'flex', flexDirection: 'column', gap: 5 }}>
                  {template.slots.map((s, idx) => (
                    <div
                      key={s.id}
                      style={{
                        display: 'flex',
                        alignItems: 'center',
                        justifyContent: 'space-between',
                        padding: '6px 10px',
                        borderRadius: 9,
                        background: 'var(--raised)',
                        border: '1px solid var(--line)',
                        fontSize: 11.5,
                      }}
                    >
                      <span style={{ display: 'flex', alignItems: 'center', gap: 7, minWidth: 0 }}>
                        <span
                          className="mono"
                          style={{
                            width: 20,
                            height: 20,
                            borderRadius: 6,
                            background: 'var(--accent-s)',
                            color: 'var(--accent)',
                            fontWeight: 700,
                            fontSize: 10.5,
                            display: 'inline-flex',
                            alignItems: 'center',
                            justifyContent: 'center',
                            flexShrink: 0,
                          }}
                        >
                          {idx + 1}
                        </span>
                        <span style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                          {s.label}
                        </span>
                      </span>
                      <span className="mono" style={{ fontSize: 10.5, color: 'var(--dim)', flexShrink: 0 }}>
                        {formatSec(s.durationUs)}
                      </span>
                    </div>
                  ))}
                </div>
              </div>

              {/* Primary CapCut CTAs — NEVER disabled */}
              <div style={{ marginTop: 'auto', paddingTop: 10, display: 'flex', flexDirection: 'column', gap: 8 }}>
                <button
                  className="glass-btn glass-btn-primary"
                  style={{
                    justifyContent: 'center',
                    padding: '12px 16px',
                    fontSize: 14,
                    fontWeight: 750,
                    borderRadius: 12,
                  }}
                  onClick={() => setStage('edit')}
                >
                  <Sparkles size={15} /> Sử Dụng Mẫu Này (Chọn Video / Ảnh Của Bạn)
                </button>
                <button
                  className="glass-btn"
                  style={{ justifyContent: 'center', padding: '9px 14px', fontSize: 12, fontWeight: 600 }}
                  disabled={buildingAction !== 'none'}
                  onClick={() => void handleCommitTemplate('demo')}
                >
                  <Play size={13} />
                  {buildingAction === 'demo' ? 'Đang mở bản Demo lên Timeline...' : 'Mở Ngay Bản Demo Lên Timeline'}
                </button>
              </div>
            </div>
          </div>
        ) : (
          /* STAGE 2: CapCut-Style Guided Slot Studio */
          <div style={{ flex: 1, minHeight: 0, display: 'flex', flexDirection: 'column', overflow: 'hidden' }}>
            {/* Main Workspace: Live Real WebGL2 Preview + Right Media/Text Inspector */}
            <div
              style={{
                flex: 1,
                minHeight: 0,
                display: 'grid',
                gridTemplateColumns: 'minmax(0, 1fr) 336px',
                overflow: 'hidden',
              }}
            >
              {/* Left/Center: Live REAL WebGL2 + Overlay2D Preview */}
              <div
                style={{
                  padding: '14px 16px',
                  display: 'flex',
                  flexDirection: 'column',
                  justifyContent: 'center',
                  borderRight: '1px solid var(--line)',
                  minWidth: 0,
                  minHeight: 0,
                }}
              >
                <TemplateRealPreview
                  template={template}
                  slotAssets={slotAssetsArray}
                  slotSlipUs={slotSlipUs}
                  textOverrides={textOverrides}
                  focusSlotIdx={focusSlotIdx}
                  seekTrigger={seekTrigger}
                  height={370}
                  autoPlay
                  onActiveSlotChange={setPlayingSlotIdx}
                />
              </div>

              {/* Right Panel: Media Picker & Live Text Editor */}
              <div style={{ display: 'flex', flexDirection: 'column', minHeight: 0, overflow: 'hidden', background: 'var(--side-bg)' }}>
                <div style={{ padding: '10px 12px', borderBottom: '1px solid var(--line)', display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 6 }}>
                  <button
                    className={`glass-btn ${rightTab === 'media' ? 'glass-btn-active' : ''}`}
                    style={{ justifyContent: 'center', fontSize: 11.5 }}
                    onClick={() => setRightTab('media')}
                  >
                    <Film size={12} /> Chọn Video / Ảnh
                  </button>
                  <button
                    className={`glass-btn ${rightTab === 'text' ? 'glass-btn-active' : ''}`}
                    style={{ justifyContent: 'center', fontSize: 11.5 }}
                    onClick={() => setRightTab('text')}
                  >
                    <Type size={12} /> Sửa Chữ ({template.texts.length})
                  </button>
                </div>

                {rightTab === 'media' ? (
                  <div className="glass-scroll" style={{ flex: 1, overflowY: 'auto', padding: 12, display: 'flex', flexDirection: 'column', gap: 10 }}>
                    {/* Active Slot Hint */}
                    <div
                      style={{
                        padding: '8px 10px',
                        borderRadius: 10,
                        background: 'var(--accent-s)',
                        border: '1px solid var(--accent)',
                        fontSize: 11.5,
                        color: 'var(--text)',
                      }}
                    >
                      Đang chọn <strong>Cảnh #{activeSlotIdx + 1}</strong> ({formatSec(activeSlot.durationUs)}) —{' '}
                      <span style={{ color: 'var(--muted)' }}>{activeSlot.label}</span>
                    </div>

                    {/* Big CapCut Import Button */}
                    <button
                      className="glass-btn glass-btn-primary"
                      style={{ justifyContent: 'center', padding: '10px 12px', fontSize: 12.5, fontWeight: 700 }}
                      disabled={importingFiles}
                      onClick={() => void handlePickFromDevice()}
                    >
                      <FolderOpen size={14} />
                      {importingFiles ? 'Đang nhập video / ảnh...' : 'Chọn Video / Ảnh Từ Máy (Nhiều File)'}
                    </button>

                    <input
                      ref={fileInputRef}
                      type="file"
                      multiple
                      accept="video/*,image/*"
                      style={{ display: 'none' }}
                      onChange={async (e) => {
                        await handleBrowserFilesPicked(e.target.files);
                        e.target.value = '';
                      }}
                    />

                    {/* Quick Actions */}
                    <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 6 }}>
                      <button
                        className="glass-btn"
                        style={{ justifyContent: 'center', fontSize: 11 }}
                        disabled={projectVisualAssets.length === 0}
                        onClick={handleAutoFillFromProject}
                      >
                        <Wand2 size={12} /> Tự Điền Từ Dự Án
                      </button>
                      <button
                        className="glass-btn"
                        style={{ justifyContent: 'center', fontSize: 11 }}
                        disabled={filledCount === 0}
                        onClick={() => {
                          setSlotAssetsMap({});
                          setSlotSlipUs({});
                          setActiveSlotSafe(0);
                          setFocusSlotIdx(0);
                          setSeekTrigger((t) => t + 1);
                        }}
                      >
                        <RotateCcw size={12} /> Xóa Hết Đã Chọn
                      </button>
                    </div>

                    {/* Project Media Strip */}
                    <div style={{ fontSize: 11, fontWeight: 700, color: 'var(--muted)', marginTop: 2 }}>
                      Media Có Sẵn Trong Dự Án ({projectVisualAssets.length})
                    </div>
                    {projectVisualAssets.length === 0 ? (
                      <div
                        style={{
                          padding: 14,
                          borderRadius: 11,
                          border: '1px dashed var(--line2)',
                          fontSize: 11.5,
                          color: 'var(--muted)',
                          textAlign: 'center',
                          lineHeight: 1.5,
                        }}
                      >
                        Bấm nút <strong>Chọn Video / Ảnh Từ Máy</strong> phía trên để chọn nhanh nhiều video hoặc ảnh cùng lúc — tự động điền nối tiếp vào từng cảnh!
                      </div>
                    ) : (
                      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(3, 1fr)', gap: 7 }}>
                        {projectVisualAssets.map((a) => {
                          const assignedSlot = Object.entries(slotAssetsMap).find(([, val]) => val.id === a.id)?.[0];
                          const thumbUrl = a.kind === 'image' ? assetMediaUrl(a.id, 'source') : null;
                          return (
                            <button
                              key={a.id}
                              onClick={() => handleAssignSingleAsset(a)}
                              title={`Bấm để gắn "${a.name}" vào Cảnh #${activeSlotIdx + 1}`}
                              style={{
                                position: 'relative',
                                height: 74,
                                borderRadius: 9,
                                overflow: 'hidden',
                                border: assignedSlot != null ? '1.5px solid var(--accent)' : '1px solid var(--line)',
                                background: '#0c1018',
                                padding: 0,
                                cursor: 'pointer',
                                textAlign: 'left',
                              }}
                            >
                              {thumbUrl ? (
                                <img
                                  src={thumbUrl}
                                  alt={a.name}
                                  style={{ width: '100%', height: '100%', objectFit: 'cover', display: 'block' }}
                                />
                              ) : (
                                <video
                                  src={assetMediaUrl(a.id, a.proxyPath ? 'proxy' : 'source')}
                                  muted
                                  preload="metadata"
                                  style={{ width: '100%', height: '100%', objectFit: 'cover', display: 'block' }}
                                />
                              )}
                              <div
                                style={{
                                  position: 'absolute',
                                  inset: 'auto 0 0 0',
                                  padding: '3px 5px',
                                  background: 'linear-gradient(180deg, transparent, rgba(0,0,0,0.82))',
                                  fontSize: 9.5,
                                  color: '#fff',
                                  display: 'flex',
                                  justifyContent: 'space-between',
                                  alignItems: 'center',
                                  gap: 3,
                                }}
                              >
                                <span style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                                  {a.name}
                                </span>
                                <span className="mono" style={{ flexShrink: 0, opacity: 0.9 }}>
                                  {a.kind === 'video' ? formatSec(a.durationUs) : 'Ảnh'}
                                </span>
                              </div>
                              {assignedSlot != null && (
                                <span
                                  className="mono"
                                  style={{
                                    position: 'absolute',
                                    top: 4,
                                    right: 4,
                                    background: 'var(--accent)',
                                    color: '#fff',
                                    fontSize: 9,
                                    fontWeight: 700,
                                    padding: '1px 5px',
                                    borderRadius: 99,
                                  }}
                                >
                                  #{Number(assignedSlot) + 1}
                                </span>
                              )}
                            </button>
                          );
                        })}
                      </div>
                    )}
                  </div>
                ) : (
                  /* Live Inline Text Editor */
                  <div className="glass-scroll" style={{ flex: 1, overflowY: 'auto', padding: 12, display: 'flex', flexDirection: 'column', gap: 10 }}>
                    {template.texts.length === 0 ? (
                      <div style={{ fontSize: 12, color: 'var(--muted)', padding: 12, textAlign: 'center' }}>
                        Mẫu này không có lớp chữ cố định.
                      </div>
                    ) : (
                      template.texts.map((t, ti) => (
                        <div key={ti} style={{ display: 'flex', flexDirection: 'column', gap: 4 }}>
                          <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: 10.5, color: 'var(--muted)' }}>
                            <span>Chữ #{ti + 1} {t.karaoke ? '· Karaoke' : ''}</span>
                            <span className="mono">{formatSec(t.startUs)} – {formatSec(t.startUs + t.durationUs)}</span>
                          </div>
                          <input
                            className="glass-input"
                            value={textOverrides[ti] ?? t.text}
                            onChange={(e) => {
                              const val = e.target.value;
                              setTextOverrides((prev) => ({ ...prev, [ti]: val }));
                            }}
                            placeholder={t.text}
                          />
                        </div>
                      ))
                    )}
                  </div>
                )}
              </div>
            </div>

            {/* Per-Slot Video Trim / Slip Bar (shown automatically when active slot has a longer video) */}
            {activeAsset && activeAsset.kind === 'video' && maxSlipUs > 100_000 && (
              <div
                style={{
                  flexShrink: 0,
                  padding: '8px 18px',
                  background: 'var(--raised)',
                  borderTop: '1px solid var(--line)',
                  display: 'flex',
                  alignItems: 'center',
                  gap: 12,
                  fontSize: 11.5,
                }}
              >
                <span style={{ display: 'inline-flex', alignItems: 'center', gap: 5, fontWeight: 650, color: 'var(--accent)', flexShrink: 0 }}>
                  <Scissors size={13} /> Chọn đoạn video cho Cảnh #{activeSlotIdx + 1}:
                </span>
                <input
                  type="range"
                  min={0}
                  max={maxSlipUs}
                  step={50_000}
                  value={currentSlipUs}
                  onChange={(e) => {
                    const nextSlip = Number(e.target.value);
                    setSlotSlipUs((prev) => ({ ...prev, [activeSlotIdx]: nextSlip }));
                    setFocusSlotIdx(activeSlotIdx);
                    setSeekTrigger((t) => t + 1);
                  }}
                  style={{ flex: 1 }}
                />
                <span className="mono" style={{ fontSize: 11, color: 'var(--muted)', flexShrink: 0 }}>
                  {formatSec(currentSlipUs)} → {formatSec(currentSlipUs + activeSlot.durationUs)} / {formatSec(activeAsset.durationUs)}
                </span>
              </div>
            )}

            {/* Signature CapCut Bottom Horizontal Slot Filmstrip Tray */}
            <div
              style={{
                flexShrink: 0,
                padding: '10px 16px',
                background: 'var(--side-bg)',
                borderTop: '1px solid var(--line)',
                display: 'flex',
                flexDirection: 'column',
                gap: 8,
              }}
            >
              <div
                className="glass-scroll"
                style={{
                  display: 'flex',
                  gap: 10,
                  overflowX: 'auto',
                  paddingBottom: 2,
                }}
              >
                {template.slots.map((slot, idx) => {
                  const assigned = slotAssetsMap[idx];
                  const isActive = activeSlotIdx === idx;
                  const isPlayingNow = playingSlotIdx === idx;
                  const fallbackSid = templateSceneIds[idx % Math.max(1, templateSceneIds.length)] ?? 'scene_fashion_portrait';
                  const fallbackUrl = SCENE_BY_ID[fallbackSid]?.url ?? `/template-scenes/${fallbackSid}.webp`;
                  const assignedThumb = assigned && assigned.kind === 'image'
                    ? assetMediaUrl(assigned.id, 'source')
                    : null;

                  return (
                    <div
                      key={slot.id}
                      onClick={() => {
                        setActiveSlotSafe(idx);
                        setFocusSlotIdx(idx);
                        setSeekTrigger((t) => t + 1);
                      }}
                      title={`#${idx + 1} · ${slot.label} (${formatSec(slot.durationUs)})`}
                      style={{
                        width: 132,
                        flexShrink: 0,
                        borderRadius: 11,
                        overflow: 'hidden',
                        cursor: 'pointer',
                        background: '#0a0d14',
                        border: isActive
                          ? '2px solid var(--accent)'
                          : isPlayingNow
                            ? '1.5px solid rgba(56, 189, 248, 0.85)'
                            : assigned
                              ? '1.5px solid rgba(52, 211, 153, 0.7)'
                              : '1px solid var(--line2)',
                        boxShadow: isActive ? '0 0 0 3px var(--accent-s)' : 'none',
                        transition: 'border-color 0.14s ease',
                      }}
                    >
                      <div style={{ position: 'relative', height: 64, background: '#07090f', overflow: 'hidden' }}>
                        {assigned ? (
                          assignedThumb ? (
                            <img src={assignedThumb} alt={assigned.name} style={{ width: '100%', height: '100%', objectFit: 'cover', display: 'block' }} />
                          ) : (
                            <video
                              src={assetMediaUrl(assigned.id, assigned.proxyPath ? 'proxy' : 'source')}
                              muted
                              preload="metadata"
                              style={{ width: '100%', height: '100%', objectFit: 'cover', display: 'block' }}
                            />
                          )
                        ) : (
                          <img
                            src={fallbackUrl}
                            alt={slot.label}
                            style={{ width: '100%', height: '100%', objectFit: 'cover', display: 'block', opacity: 0.62 }}
                          />
                        )}

                        <span
                          className="mono"
                          style={{
                            position: 'absolute',
                            top: 4,
                            left: 4,
                            fontSize: 9.5,
                            fontWeight: 750,
                            padding: '1px 5px',
                            borderRadius: 5,
                            background: isActive ? 'var(--accent)' : 'rgba(6,9,16,0.78)',
                            color: '#fff',
                          }}
                        >
                          #{idx + 1} · {formatSec(slot.durationUs)}
                        </span>

                        {assigned ? (
                          <button
                            onClick={(e) => {
                              e.stopPropagation();
                              setSlotAssetsMap((prev) => {
                                const next = { ...prev };
                                delete next[idx];
                                return next;
                              });
                              setSlotSlipUs((prev) => {
                                const next = { ...prev };
                                delete next[idx];
                                return next;
                              });
                            }}
                            title="Gỡ clip khỏi cảnh này"
                            style={{
                              position: 'absolute',
                              top: 4,
                              right: 4,
                              width: 18,
                              height: 18,
                              borderRadius: 99,
                              border: 'none',
                              background: 'rgba(15, 23, 42, 0.82)',
                              color: '#fff',
                              display: 'inline-flex',
                              alignItems: 'center',
                              justifyContent: 'center',
                              cursor: 'pointer',
                              padding: 0,
                            }}
                          >
                            <X size={10} />
                          </button>
                        ) : (
                          <span
                            style={{
                              position: 'absolute',
                              bottom: 4,
                              right: 4,
                              fontSize: 8.5,
                              fontWeight: 700,
                              padding: '1px 5px',
                              borderRadius: 4,
                              background: 'rgba(6,9,16,0.75)',
                              color: '#cbd5e1',
                            }}
                          >
                            Ảnh mẫu
                          </span>
                        )}
                      </div>

                      <div style={{ padding: '5px 7px', display: 'flex', alignItems: 'center', gap: 4 }}>
                        {assigned ? (
                          <Check size={10} color="#34d399" style={{ flexShrink: 0 }} />
                        ) : slot.trackRole === 'overlay' ? (
                          <Sliders size={10} color="#a78bfa" style={{ flexShrink: 0 }} />
                        ) : (
                          <ImageIcon size={10} color="#94a3b8" style={{ flexShrink: 0 }} />
                        )}
                        <span
                          style={{
                            fontSize: 10,
                            fontWeight: 600,
                            color: assigned ? 'var(--text)' : 'var(--muted)',
                            overflow: 'hidden',
                            textOverflow: 'ellipsis',
                            whiteSpace: 'nowrap',
                          }}
                          title={assigned ? assigned.name : slot.label}
                        >
                          {assigned ? assigned.name : slot.label}
                        </span>
                      </div>
                    </div>
                  );
                })}
              </div>

              {/* Footer Action Bar — NEVER greyed out! */}
              <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 10, paddingTop: 4 }}>
                <div style={{ fontSize: 11.5, color: 'var(--muted)' }}>
                  {filledCount === template.slots.length ? (
                    <strong style={{ color: 'var(--green)' }}>
                      Đã thay đủ {filledCount}/{template.slots.length} cảnh bằng clip của bạn!
                    </strong>
                  ) : filledCount > 0 ? (
                    <>
                      Đã gắn <strong style={{ color: 'var(--text)' }}>{filledCount}/{template.slots.length}</strong> cảnh ·{' '}
                      {template.slots.length - filledCount} cảnh trống tự giữ ảnh mẫu HD
                    </>
                  ) : (
                    <>Chưa gắn clip riêng · bấm <strong>Chọn Video / Ảnh Từ Máy</strong> hoặc dựng ngay bằng cảnh mẫu HD</>
                  )}
                </div>

                <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                  <button
                    className="glass-btn"
                    style={{ padding: '8px 14px', fontSize: 12, fontWeight: 650 }}
                    disabled={buildingAction !== 'none'}
                    onClick={() => void handleCommitTemplate('timeline')}
                  >
                    <Zap size={13} color="var(--accent)" />
                    {buildingAction === 'timeline' ? 'Đang dựng Timeline...' : 'Mở Timeline Chỉnh Sâu'}
                  </button>
                  <button
                    className="glass-btn glass-btn-primary"
                    style={{ padding: '8px 16px', fontSize: 12.5, fontWeight: 750 }}
                    disabled={buildingAction !== 'none'}
                    onClick={() => void handleCommitTemplate('export')}
                  >
                    <Download size={13} />
                    {buildingAction === 'export' ? 'Đang chuẩn bị xuất...' : 'Xuất MP4 Ngay'}
                  </button>
                </div>
              </div>
            </div>
          </div>
        )}
      </div>
    </div>
  );
};
