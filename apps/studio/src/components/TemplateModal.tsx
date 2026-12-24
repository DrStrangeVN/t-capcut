import { QUICK_TEXT } from '@t-capcut/presets/text';
import {
  TEXT_POSITION_Y,
  VIBE_PRESETS,
  clampSlotTransform,
  fillRemainingByCyclingAssigned,
  fillShots,
  parseTextPositionBucket,
  rotateShots,
  saveTemplateSettings,
  type TemplateSlotTransform,
} from '../engine/templateWorkflow';
import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowLeft,
  BookmarkPlus,
  Check,
  ChevronLeft,
  ChevronRight,
  Copy,
  Download,
  Film,
  FolderOpen,
  Gauge,
  Image as ImageIcon,
  Maximize2,
  Music,
  Palette,
  Pause,
  Play,
  Redo2,
  RotateCcw,
  Scissors,
  Shuffle,
  Sliders,
  Sparkles,
  Type,
  Undo2,
  Volume2,
  VolumeX,
  Wand2,
  X,
  Zap,
} from 'lucide-react';
import { US_PER_SEC, type AspectRatioPreset, type MediaAsset } from '@t-capcut/schema';
import { AUDIO_BY_ID, AUDIO_MUSIC_CATALOG } from '@t-capcut/presets/core';
import { LUT_BY_ID, LUTS_CATALOG } from '@t-capcut/presets/luts';
import { VIDEO_TEMPLATES_CATALOG, type VideoTemplatePreset } from '@t-capcut/presets/templates';
import { assetMediaUrl, engineApi } from '../engine/api';
import { swapSlotRecord } from '../engine/customTemplates';
import { SCENE_BY_ID, resolveTemplateSceneIds } from '../engine/templateSceneCatalog';
import { useEditorStore } from '../store/useEditorStore';
import { TemplateRealPreview } from './TemplateRealPreview';

const STAGE2_ASPECT_RATIOS: Array<Exclude<AspectRatioPreset, 'custom'>> = ['9:16', '16:9', '1:1', '4:3', '2.35:1'];
const STAGE2_PACING_MODES: Array<{ value: number; label: string }> = [
  { value: 0.8, label: 'Chậm 0.8x' },
  { value: 1.0, label: 'Chuẩn 1.0x' },
  { value: 1.25, label: 'Nhanh 1.25x' },
];

function formatSec(us: number): string {
  return `${(Math.max(0, us) / US_PER_SEC).toFixed(1)}s`;
}

export const TemplateModal: React.FC = () => {
  const project = useEditorStore((s) => s.project);
  const template = useEditorStore((s) => s.templateModalPreset);
  const launchOpts = useEditorStore((s) => s.templateModalLaunchOpts);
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
  const [rightTab, setRightTab] = useState<'media' | 'text' | 'customize'>('media');

  // Stage 2 live customization overrides (music, 3D LUT + intensity, aspect ratio, pacing, original audio)
  const [customLutId, setCustomLutId] = useState<string>('');
  const [lutIntensity, setLutIntensity] = useState<number>(0.85);
  const [customMusicId, setCustomMusicId] = useState<string>('');
  const [musicVolume, setMusicVolume] = useState<number>(0.72);
  const [keepOriginalAudio, setKeepOriginalAudio] = useState<boolean>(false);
  const [customAspectRatio, setCustomAspectRatio] = useState<Exclude<AspectRatioPreset, 'custom'>>('9:16');
  const [pacingScale, setPacingScale] = useState<number>(1.0);
  const [customSaveName, setCustomSaveName] = useState<string>('');
  const [dragSlotIdx, setDragSlotIdx] = useState<number | null>(null);
  const [dragOverSlotIdx, setDragOverSlotIdx] = useState<number | null>(null);

  // Assigned slot -> MediaAsset (local map ensures newly imported files appear immediately without waiting for re-render lag)
  const [slotAssetsMap, setSlotAssetsMap] = useState<Record<number, MediaAsset>>({});
  const [allowDemo, setAllowDemo] = useState(false);
  const [slotSlipUs, setSlotSlipUs] = useState<Record<number, number>>({});
  const [slotTransforms, setSlotTransforms] = useState<Record<number, Partial<TemplateSlotTransform>>>({});
  const [textStyles, setTextStyles] = useState<Record<number, string>>({});
  const [textOverrides, setTextOverrides] = useState<Record<number, string>>({});
  const [textPositions, setTextPositions] = useState<Record<number, number>>({});
  const [focusedTextIdx, setFocusedTextIdx] = useState<number | null>(null);
  const [modalDropActive, setModalDropActive] = useState<boolean>(false);
  const [undoDepth, setUndoDepth] = useState<number>(0);
  const [redoDepth, setRedoDepth] = useState<number>(0);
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

  type Stage2Snapshot = {
    slotAssetsMap: Record<number, MediaAsset>;
    slotSlipUs: Record<number, number>;
    slotTransforms: Record<number, Partial<TemplateSlotTransform>>;
    textStyles: Record<number, string>;
    textOverrides: Record<number, string>;
    textPositions: Record<number, number>;
    customLutId: string;
    lutIntensity: number;
    customMusicId: string;
    musicVolume: number;
    keepOriginalAudio: boolean;
    customAspectRatio: Exclude<AspectRatioPreset, 'custom'>;
    pacingScale: number;
  };
  const undoStackRef = useRef<Stage2Snapshot[]>([]);
  const redoStackRef = useRef<Stage2Snapshot[]>([]);

  const captureSnapshot = (): Stage2Snapshot => ({
    slotAssetsMap: { ...slotAssetsMap },
    slotSlipUs: { ...slotSlipUs },
    slotTransforms: { ...slotTransforms },
    textStyles: { ...textStyles },
    textOverrides: { ...textOverrides },
    textPositions: { ...textPositions },
    customLutId,
    lutIntensity,
    customMusicId,
    musicVolume,
    keepOriginalAudio,
    customAspectRatio,
    pacingScale,
  });

  const applySnapshot = (snap: Stage2Snapshot) => {
    setSlotAssetsMap(snap.slotAssetsMap);
    setSlotSlipUs(snap.slotSlipUs);
    setSlotTransforms(snap.slotTransforms);
    setTextStyles(snap.textStyles);
    setTextOverrides(snap.textOverrides);
    setTextPositions(snap.textPositions);
    setCustomLutId(snap.customLutId);
    setLutIntensity(snap.lutIntensity);
    setCustomMusicId(snap.customMusicId);
    setMusicVolume(snap.musicVolume);
    setKeepOriginalAudio(snap.keepOriginalAudio);
    setCustomAspectRatio(snap.customAspectRatio);
    setPacingScale(snap.pacingScale);
  };

  const pushUndoSnapshot = () => {
    undoStackRef.current.push(captureSnapshot());
    if (undoStackRef.current.length > 40) undoStackRef.current.shift();
    redoStackRef.current = [];
    setUndoDepth(undoStackRef.current.length);
    setRedoDepth(0);
  };

  const handleUndoStage2 = () => {
    const prev = undoStackRef.current.pop();
    if (!prev) return;
    redoStackRef.current.push(captureSnapshot());
    applySnapshot(prev);
    setUndoDepth(undoStackRef.current.length);
    setRedoDepth(redoStackRef.current.length);
  };

  const handleRedoStage2 = () => {
    const next = redoStackRef.current.pop();
    if (!next) return;
    undoStackRef.current.push(captureSnapshot());
    applySnapshot(next);
    setUndoDepth(undoStackRef.current.length);
    setRedoDepth(redoStackRef.current.length);
  };

  // Reset cleanly whenever a new template is opened
  useEffect(() => {
    if (!template) return;
    const requestedStage = launchOpts?.initialStage;
    setStage(requestedStage ?? (template.previewVideoUrl ? 'preview' : 'edit'));
    setDemoMuted(false);
    setDemoPlaying(true);
    setDemoCurSec(0);
    setDemoDurSec(0);
    setPlayingSlotIdx(0);
    setRightTab('media');
    setCustomLutId(template.lutId);
    setLutIntensity(template.defaults?.lutIntensity ?? 0.85);
    setCustomMusicId(template.musicId);
    setMusicVolume(template.defaults?.musicVolume ?? 0.72);
    setKeepOriginalAudio(template.defaults?.keepOriginalAudio ?? false);
    setCustomAspectRatio(template.aspectRatio);
    setPacingScale(template.defaults?.pacingScale ?? 1.0);
    setCustomSaveName(`${template.name} (Của tôi)`);
    setDragSlotIdx(null);
    setDragOverSlotIdx(null);

    if (launchOpts?.autoFillProjectMedia) {
      const curProj = useEditorStore.getState().project;
      const visuals = curProj
        ? Object.values(curProj.assets).filter((a) => a.kind === 'video' || a.kind === 'image')
        : [];
      if (visuals.length > 0) {
        const filled: Record<number, MediaAsset> = {};
        template.slots.forEach((_, idx) => {
          filled[idx] = visuals[idx % visuals.length]!;
        });
        setSlotAssetsMap(filled);
      } else {
        setSlotAssetsMap({});
      }
    } else {
      setSlotAssetsMap({});
    }
    setAllowDemo(false);
    setSlotSlipUs({});
    setSlotTransforms({});
    setTextStyles({});
    setTextOverrides({});
    setTextPositions({});
    setFocusedTextIdx(null);
    setModalDropActive(false);
    undoStackRef.current = [];
    redoStackRef.current = [];
    setUndoDepth(0);
    setRedoDepth(0);
    setActiveSlotSafe(0);
    setFocusSlotIdx(null);
    setSeekTrigger(0);
    setBuildingAction('none');
  }, [template?.id, launchOpts]);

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

  const feed = launchOpts?.feed ?? VIDEO_TEMPLATES_CATALOG;
  const catalogIdx = feed.findIndex(t => t.id === template?.id);
  const goToCatalogOffset = (delta: number) => {
    if (catalogIdx < 0 || feed.length < 2) return;
    setTemplateModalPreset(feed[(catalogIdx + delta + feed.length) % feed.length]!, { feed, initialStage: 'preview' });
  };

  useEffect(() => {
    if (stage !== 'preview' || catalogIdx < 0) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.target instanceof HTMLElement && e.target.closest('input,textarea,select,[contenteditable]')) return;
      if (e.key === 'ArrowLeft' || e.key === 'ArrowRight') {
        e.preventDefault();
        goToCatalogOffset(e.key === 'ArrowLeft' ? -1 : 1);
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [stage, catalogIdx, feed, setTemplateModalPreset]);

  useEffect(() => {
    if (stage !== 'edit') return;
    const onKey = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null;
      const inInput = Boolean(target && target.closest('input,textarea,select,[contenteditable]'));
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'z') {
        if (inInput) return;
        e.preventDefault();
        if (e.shiftKey) handleRedoStage2();
        else handleUndoStage2();
        return;
      }
      if (e.key === ' ' && !inInput && !target?.closest('[data-shot]')) {
        e.preventDefault();
        document.querySelector<HTMLButtonElement>('[data-tpl-play-toggle="1"]')?.click();
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  });

  const projectVisualAssets: MediaAsset[] = useMemo(() => {
    if (!project) return [];
    return Object.values(project.assets).filter((a) => a.kind === 'video' || a.kind === 'image');
  }, [project]);

  // Merge live Stage 2 customization overrides (LUT, music, aspect ratio) into an effective template
  const effectiveTemplate = useMemo<VideoTemplatePreset | null>(() => {
    if (!template) return null;
    const nextLutId = customLutId || template.lutId;
    const nextMusicId = customMusicId || template.musicId;
    const nextRatio = customAspectRatio || template.aspectRatio;
    const pickedMusic = AUDIO_BY_ID[nextMusicId];
    return {
      ...template,
      texts: template.texts.map((t,i)=>textStyles[i] ? {...t,presetId:textStyles[i]!} : t),
      lutId: nextLutId,
      musicId: nextMusicId,
      aspectRatio: nextRatio,
      bpm: pickedMusic?.bpm && pickedMusic.bpm > 0 ? pickedMusic.bpm : template.bpm,
    };
  }, [template, customLutId, customMusicId, customAspectRatio, textStyles]);

  // Curated LUT list for quick Stage 2 dropdown (always includes template's own LUT even if cloned)
  const selectableLuts = useMemo(() => {
    const base = LUTS_CATALOG.slice(0, 28);
    if (template && !base.some((l) => l.id === template.lutId)) {
      const own = LUT_BY_ID[template.lutId];
      if (own) return [own, ...base];
    }
    return base;
  }, [template?.lutId]);

  const templateSceneIds = useMemo(
    () => (effectiveTemplate ? resolveTemplateSceneIds(effectiveTemplate) : []),
    [effectiveTemplate]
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

  if (!template || !effectiveTemplate) return null;

  const lutInfo = LUT_BY_ID[effectiveTemplate.lutId];
  const musicInfo = AUDIO_BY_ID[effectiveTemplate.musicId];
  const mainSlots = effectiveTemplate.slots.filter((s) => s.trackRole !== 'overlay');
  const effectiveScale = Math.max(0.6, Math.min(1.6, pacingScale || 1));
  const totalSec = (
    ((mainSlots.length > 0 ? mainSlots : effectiveTemplate.slots).reduce((acc, s) => acc + s.durationUs, 0) /
      effectiveScale) /
    US_PER_SEC
  ).toFixed(1);
  const filledCount = Object.keys(slotAssetsMap).length;
  const activeSlot = effectiveTemplate.slots[activeSlotIdx] ?? effectiveTemplate.slots[0]!;
  const activeAsset = slotAssetsMap[activeSlotIdx] ?? null;
  const hasCustomOverrides =
    effectiveTemplate.lutId !== template.lutId ||
    effectiveTemplate.musicId !== template.musicId ||
    effectiveTemplate.aspectRatio !== template.aspectRatio ||
    Math.abs(lutIntensity - 0.85) > 0.01 ||
    Math.abs(musicVolume - 0.72) > 0.01 ||
    Math.abs(pacingScale - 1.0) > 0.01 ||
    keepOriginalAudio;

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
    pushUndoSnapshot();
    const result = fillShots(slotAssetsMap, slotSlipUs, template.slots.length, startIdx, newAssets);
    setSlotAssetsMap(result.media);
    setSlotSlipUs(result.slips);
    setActiveSlotSafe(findNextEmptySlot(result.media, startIdx));
    setFocusSlotIdx(startIdx);
    setSeekTrigger(t => t+1);
    setStatusMessage(`Đã gắn ${result.used} cảnh` + (result.used < newAssets.length
      ? ` · ${newAssets.length-result.used} tệp còn lại trong thư viện` : ''));
  };

  const handleAssignSingleAsset = (asset: MediaAsset) => assignAssetsSequentially([asset], activeSlotIdxRef.current);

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

  const handleBrowserFilesPicked = async (files: FileList | null, startSlotOverride?: number) => {
    if (importingFiles || !files || files.length === 0) return;
    setImportingFiles(true);
    try {
      const imported: MediaAsset[] = [];
      for (const f of Array.from(files)) {
        const added = await uploadMediaFile(f);
        if (added && (added.kind === 'video' || added.kind === 'image')) imported.push(added);
      }
      if (imported.length > 0) {
        assignAssetsSequentially(imported, startSlotOverride ?? activeSlotIdx);
      }
    } finally {
      setImportingFiles(false);
    }
  };

  const handleSwapSlots = (fromIdx: number, toIdx: number) => {
    if (fromIdx === toIdx) return;
    pushUndoSnapshot();
    setSlotAssetsMap((prev) => swapSlotRecord(prev, fromIdx, toIdx));
    setSlotSlipUs((prev) => swapSlotRecord(prev, fromIdx, toIdx));
    setSlotTransforms((prev) => swapSlotRecord(prev, fromIdx, toIdx));
    setActiveSlotSafe(toIdx);
    setFocusSlotIdx(toIdx);
    setSeekTrigger((t) => t + 1);
  };

  const handleShuffleAssignedSlots = () => {
    if (filledCount < 2) return;
    pushUndoSnapshot();
    const rotated = rotateShots(slotAssetsMap, slotSlipUs, template.slots.length);
    setSlotAssetsMap(rotated.media);
    setSlotSlipUs(rotated.slips);
    setFocusSlotIdx(0);
    setSeekTrigger((t) => t + 1);
  };

  const handleRepeatAssignedToRemaining = () => {
    if (filledCount === 0 || missing === 0) return;
    pushUndoSnapshot();
    const cycled = fillRemainingByCyclingAssigned(slotAssetsMap, template.slots.length);
    setSlotAssetsMap(cycled.media);
    setStatusMessage(`Đã lặp clip đã chọn để lấp đầy ${cycled.added} ô trống còn lại!`);
    setFocusSlotIdx(0);
    setSeekTrigger((t) => t + 1);
  };

  const handleSaveAsCustomTemplate = async () => {
    const cleanName = (customSaveName || `${effectiveTemplate.name} (Của tôi)`).trim();
    const saved = saveTemplateSettings(
      effectiveTemplate,
      cleanName || template.name,
      textOverrides,
      { pacingScale: effectiveScale, musicVolume, lutIntensity, keepOriginalAudio },
      textPositions
    );
    try {
      await engineApi.saveRecipe(saved);
      window.dispatchEvent(new Event('tcapcut:custom-templates-changed'));
    } catch (err) { setErrorMessage(String(err)); return; }
    setStatusMessage(`Đã lưu "${cleanName}" vào mục Mẫu Của Tôi trong Kho Mẫu!`);
  };

  const handleAutoFillFromProject = () => {
    if (projectVisualAssets.length === 0) return;
    pushUndoSnapshot();
    const filled = { ...slotAssetsMap };
    const used = new Set(Object.values(filled).map(a=>a.id));
    const pool = [...projectVisualAssets.filter(a=>!used.has(a.id)),...projectVisualAssets.filter(a=>used.has(a.id))];
    let next = 0;
    template.slots.forEach((_,idx) => { if (!filled[idx]) filled[idx] = pool[next++ % pool.length]!; });
    setSlotAssetsMap(filled);
    setFocusSlotIdx(0);
    setSeekTrigger(t => t+1);
  };

  const missing = template.slots.length - filledCount;
  const canCommit = buildingAction === 'none' && !importingFiles && (!missing || allowDemo);
  const resolveFinalSlots = async (demo: boolean) => {
    if (!demo && !missing) return slotAssetsArray;
    const { assets } = await engineApi.createTemplateDemoPack(templateSceneIds, template.category);
    if (assets.length !== template.slots.length) throw new Error('Thiếu ảnh mẫu. Hãy chọn ảnh hoặc video cho các ô trống.');
    return assets.map((asset,i) => demo ? asset : slotAssetsMap[i] ?? asset);
  };

  const handleCommitTemplate = async (mode: 'timeline' | 'export' | 'demo') => {
    if (mode !== 'demo' && !canCommit) return;
    setBuildingAction(mode);
    try {
      const resolved = await resolveFinalSlots(mode === 'demo');
      await applyTemplateProject(effectiveTemplate, resolved, {
        slotSlipUs,
        slotTransforms,
        textOverrides,
        textPositions,
        openExportAfter: mode === 'export',
        lutIntensity,
        keepOriginalAudio,
        musicVolume,
        pacingScale: effectiveScale,
      });
    } catch (error) {
      setErrorMessage(error instanceof Error ? error.message : String(error));
    } finally {
      setBuildingAction('none');
    }
  };

  const activeSlotDurationUs = Math.max(150_000, Math.round(activeSlot.durationUs / effectiveScale));
  const maxSlipUs =
    activeAsset && activeAsset.kind === 'video'
      ? Math.max(0, activeAsset.durationUs - activeSlotDurationUs)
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
                <span className="mono">{effectiveTemplate.aspectRatio}</span>
                <span>·</span>
                <span className="mono">{totalSec}s</span>
                <span>·</span>
                <span>{effectiveTemplate.slots.length} cảnh</span>
                <span>·</span>
                <span className="mono">{effectiveTemplate.bpm} BPM</span>
                {hasCustomOverrides && (
                  <>
                    <span>·</span>
                    <span style={{ color: 'var(--accent)', fontWeight: 650 }}>Đã tùy chỉnh</span>
                  </>
                )}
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
              {catalogIdx >= 0 && feed.length > 1 && (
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
                    <button type="button"
                      key={s.id}
                      onClick={() => {
                        const video = demoVideoRef.current;
                        if (!video) return;
                        const start = s.trackRole === 'overlay' ? s.startUs ?? 0 :
                          template.slots.slice(0,idx).reduce((us,slot)=>us+(slot.trackRole === 'overlay'?0:slot.durationUs),0);
                        video.currentTime = start / US_PER_SEC;
                        setActiveSlotSafe(idx);
                        setFocusSlotIdx(idx);
                        setSeekTrigger(t=>t+1);
                      }}
                      style={{ color:'var(--text)',cursor:'pointer',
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
                    </button>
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
                  <Sparkles size={15} /> Dùng mẫu
                </button>
                <button
                  className="glass-btn"
                  style={{ justifyContent: 'center', padding: '9px 14px', fontSize: 12, fontWeight: 600 }}
                  disabled={buildingAction !== 'none'}
                  onClick={() => void handleCommitTemplate('demo')}
                >
                  <Play size={13} />
                  {buildingAction === 'demo' ? 'Đang mở bản Demo lên Timeline...' : 'Dựng bằng ảnh mẫu'}
                </button>
              </div>
            </div>
          </div>
        ) : (
          /* STAGE 2: CapCut-Style Guided Slot Studio */
          <div
            style={{ position: 'relative', flex: 1, minHeight: 0, display: 'flex', flexDirection: 'column', overflow: 'hidden' }}
            onDragOver={(e) => {
              if (e.dataTransfer.types.includes('Files')) {
                e.preventDefault();
                if (!modalDropActive) setModalDropActive(true);
              }
            }}
            onDragLeave={(e) => {
              if (e.currentTarget === e.target || !e.currentTarget.contains(e.relatedTarget as Node | null)) {
                setModalDropActive(false);
              }
            }}
            onDrop={(e) => {
              if (e.dataTransfer.files && e.dataTransfer.files.length > 0) {
                e.preventDefault();
                setModalDropActive(false);
                void handleBrowserFilesPicked(e.dataTransfer.files, activeSlotIdx);
              } else {
                setModalDropActive(false);
              }
            }}
          >
            {modalDropActive && (
              <div
                style={{
                  position: 'absolute',
                  inset: 10,
                  zIndex: 40,
                  borderRadius: 16,
                  border: '2px dashed var(--accent)',
                  background: 'rgba(10,132,255,0.16)',
                  backdropFilter: 'blur(6px)',
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'center',
                  pointerEvents: 'none',
                  fontSize: 15,
                  fontWeight: 750,
                  color: '#fff',
                }}
              >
                Thả ảnh hoặc video vào đây để gắn nhanh từ Cảnh #{activeSlotIdx + 1}
              </div>
            )}
            {/* Main Workspace: Live Real WebGL2 Preview + Right Media/Text Inspector */}
            <div
              style={{
                flex: 1,
                minHeight: 0,
                display: 'grid',
                gridTemplateColumns: 'minmax(0, 1fr) 348px',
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
                  template={effectiveTemplate}
                  slotAssets={slotAssetsArray}
                  slotSlipUs={slotSlipUs}
                  slotTransforms={slotTransforms}
                  textOverrides={textOverrides}
                  textPositions={textPositions}
                  lutIntensity={lutIntensity}
                  pacingScale={effectiveScale}
                  musicVolume={musicVolume}
                  keepOriginalAudio={keepOriginalAudio}
                  activeSlotIdx={activeSlotIdx}
                  focusSlotIdx={focusSlotIdx}
                  seekTrigger={seekTrigger}
                  height={370}
                  autoPlay
                  onActiveSlotChange={setPlayingSlotIdx}
                  onSlotPan={(sIdx, x, y) => {
                    setSlotTransforms((prev) => ({
                      ...prev,
                      [sIdx]: { ...clampSlotTransform(prev[sIdx]), x, y },
                    }));
                  }}
                  onSelectText={(tIdx) => {
                    setRightTab('text');
                    setFocusedTextIdx(tIdx);
                    setTimeout(() => {
                      document.querySelector<HTMLInputElement>(`[data-tpl-text-input="${tIdx}"]`)?.focus();
                    }, 40);
                  }}
                />
              </div>

              {/* Right Panel: Media Picker, Live Text Editor & Live Customization */}
              <div style={{ display: 'flex', flexDirection: 'column', minHeight: 0, overflow: 'hidden', background: 'var(--side-bg)' }}>
                <div style={{ padding: '10px 12px', borderBottom: '1px solid var(--line)', display: 'grid', gridTemplateColumns: '1fr 1fr 1fr', gap: 5 }}>
                  <button
                    className={`glass-btn ${rightTab === 'media' ? 'glass-btn-active' : ''}`}
                    style={{ justifyContent: 'center', fontSize: 11, padding: '6px 6px' }}
                    onClick={() => setRightTab('media')}
                  >
                    <Film size={12} /> Chọn Clip
                  </button>
                  <button
                    className={`glass-btn ${rightTab === 'text' ? 'glass-btn-active' : ''}`}
                    style={{ justifyContent: 'center', fontSize: 11, padding: '6px 6px' }}
                    onClick={() => setRightTab('text')}
                  >
                    <Type size={12} /> Chữ ({effectiveTemplate.texts.length})
                  </button>
                  <button
                    className={`glass-btn ${rightTab === 'customize' ? 'glass-btn-active' : ''}`}
                    style={{ justifyContent: 'center', fontSize: 11, padding: '6px 6px' }}
                    onClick={() => setRightTab('customize')}
                  >
                    <Sliders size={12} /> Tùy Chỉnh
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
                      Đang chọn <strong>Cảnh #{activeSlotIdx + 1}</strong> ({formatSec(activeSlotDurationUs)}) —{' '}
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
                      {importingFiles ? 'Đang nhập video / ảnh...' : 'Chọn ảnh hoặc video'}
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

                    <div style={{fontSize:12,lineHeight:1.5}} aria-live="polite">

                      {activeAsset?.kind === 'video' && activeAsset.durationUs < activeSlotDurationUs &&
                        <div style={{color:'var(--accent)'}}>Video chỉ dài {formatSec(activeAsset.durationUs)}. Chọn đoạn dài hơn để đủ cảnh.</div>}
                    </div>
                    <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 5 }}>
                      <button
                        className="glass-btn"
                        style={{ justifyContent: 'center', fontSize: 10.5, padding: '6px 6px' }}
                        disabled={importingFiles || !missing || projectVisualAssets.length === 0}
                        onClick={handleAutoFillFromProject}
                        title="Chỉ điền ô trống từ thư viện dự án"
                      >
                        <Wand2 size={11} /> Điền ô trống
                      </button>
                      <button
                        className="glass-btn"
                        style={{ justifyContent: 'center', fontSize: 10.5, padding: '6px 6px' }}
                        disabled={filledCount === 0 || missing === 0}
                        onClick={handleRepeatAssignedToRemaining}
                        title="Lặp tuần hoàn các clip bạn đã chọn để lấp đầy ô còn trống"
                      >
                        <Copy size={11} /> Lặp clip đã chọn
                      </button>
                      <button
                        className="glass-btn"
                        style={{ justifyContent: 'center', fontSize: 10.5, padding: '6px 6px' }}
                        disabled={filledCount < 2}
                        onClick={handleShuffleAssignedSlots}
                        title="Đảo vị trí các clip đã gắn giữa các cảnh"
                      >
                        <Shuffle size={11} /> Đảo Cảnh
                      </button>
                      <button
                        className="glass-btn"
                        style={{ justifyContent: 'center', fontSize: 10.5, padding: '6px 6px' }}
                        disabled={filledCount === 0}
                        onClick={() => {
                          pushUndoSnapshot();
                          setSlotAssetsMap({});
                          setSlotSlipUs({});
                          setSlotTransforms({});
                          setActiveSlotSafe(0);
                          setFocusSlotIdx(0);
                          setSeekTrigger((t) => t + 1);
                        }}
                        title="Xóa hết clip đã chọn"
                      >
                        <RotateCcw size={11} /> Xóa Hết
                      </button>
                    </div>

                    {/* 1-Line Framing Controls for Active Slot */}
                    {(() => {
                      const tr = clampSlotTransform(slotTransforms[activeSlotIdx]);
                      const hasCustomFrame = tr.scale !== 1 || tr.x !== 0 || tr.y !== 0 || tr.fillMode !== 'cover';
                      return (
                        <div
                          style={{
                            display: 'flex',
                            alignItems: 'center',
                            gap: 6,
                            padding: '6px 8px',
                            borderRadius: 9,
                            background: 'var(--raised)',
                            border: '1px solid var(--line)',
                            fontSize: 10.5,
                          }}
                        >
                          <span style={{ fontWeight: 700, color: 'var(--muted)', flexShrink: 0 }}>Khung:</span>
                          <input
                            type="range"
                            aria-label="Zoom khung hình cảnh"
                            min={0.5}
                            max={2.5}
                            step={0.05}
                            value={tr.scale}
                            onChange={(e) => {
                              const nextScale = Number(e.target.value);
                              setSlotTransforms((prev) => ({
                                ...prev,
                                [activeSlotIdx]: { ...clampSlotTransform(prev[activeSlotIdx]), scale: nextScale },
                              }));
                            }}
                            style={{ flex: 1, minWidth: 64 }}
                            title="Zoom cảnh hiện tại (hoặc kéo trực tiếp trên màn xem trước để chỉnh X/Y)"
                          />
                          <span className="mono" style={{ width: 32, textAlign: 'right', color: 'var(--muted)' }}>
                            {tr.scale.toFixed(1)}x
                          </span>
                          <button
                            type="button"
                            className={`glass-btn ${tr.fillMode === 'fit' ? 'glass-btn-active' : ''}`}
                            style={{ padding: '3px 6px', fontSize: 10 }}
                            onClick={() => {
                              pushUndoSnapshot();
                              setSlotTransforms((prev) => {
                                const cur = clampSlotTransform(prev[activeSlotIdx]);
                                return {
                                  ...prev,
                                  [activeSlotIdx]: { ...cur, fillMode: cur.fillMode === 'fit' ? 'cover' : 'fit' },
                                };
                              });
                            }}
                            title="Chuyển Đầy khung (cover) / Nguyên khung (fit)"
                          >
                            {tr.fillMode === 'fit' ? 'Nguyên khung' : 'Đầy khung'}
                          </button>
                          <button
                            type="button"
                            className="glass-btn"
                            style={{ padding: '3px 5px', fontSize: 10 }}
                            disabled={!hasCustomFrame}
                            onClick={() => {
                              pushUndoSnapshot();
                              setSlotTransforms((prev) => {
                                const next = { ...prev };
                                delete next[activeSlotIdx];
                                return next;
                              });
                            }}
                            title="Đặt lại khung hình cảnh này"
                          >
                            <RotateCcw size={10} />
                          </button>
                        </div>
                      );
                    })()}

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
                        Chọn nhiều tệp hoặc kéo thả vào dải cảnh bên dưới. Tệp đầu thay cảnh đang chọn, các tệp sau điền vào ô trống.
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
                ) : rightTab === 'text' ? (
                  /* Live Inline Text Editor */
                  <div className="glass-scroll" style={{ flex: 1, overflowY: 'auto', padding: 12, display: 'flex', flexDirection: 'column', gap: 10 }}>
                    {effectiveTemplate.texts.length === 0 ? (
                      <div style={{ fontSize: 12, color: 'var(--muted)', padding: 12, textAlign: 'center' }}>
                        Mẫu này không có lớp chữ cố định.
                      </div>
                    ) : (
                      effectiveTemplate.texts.map((t, ti) => {
                        const posBucket = parseTextPositionBucket(textPositions[ti] ?? t.y);
                        const isFocused = focusedTextIdx === ti;
                        const seekToTextSlot = () => {
                          setFocusedTextIdx(ti);
                          let accUs = 0;
                          const targetIdx = effectiveTemplate.slots.findIndex((s) => {
                            const start = accUs;
                            accUs += s.durationUs;
                            return t.startUs >= start && t.startUs < accUs;
                          });
                          setFocusSlotIdx(targetIdx >= 0 ? targetIdx : 0);
                          setSeekTrigger((n) => n + 1);
                        };
                        return (
                          <div
                            key={ti}
                            style={{
                              display: 'flex',
                              flexDirection: 'column',
                              gap: 5,
                              padding: 8,
                              borderRadius: 10,
                              background: isFocused ? 'rgba(10,132,255,0.08)' : 'var(--raised)',
                              border: isFocused ? '1px solid var(--accent)' : '1px solid var(--line)',
                            }}
                          >
                            <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: 10.5, color: 'var(--muted)' }}>
                              <span>Chữ #{ti + 1} {t.karaoke ? '· Karaoke' : ''}</span>
                              <span className="mono">{formatSec(t.startUs / effectiveScale)} – {formatSec((t.startUs + t.durationUs) / effectiveScale)}</span>
                            </div>
                            <input
                              data-tpl-text-input={ti}
                              className="glass-input"
                              value={textOverrides[ti] ?? t.text}
                              onFocus={seekToTextSlot}
                              onChange={(e) => {
                                const val = e.target.value;
                                setTextOverrides((prev) => ({ ...prev, [ti]: val }));
                              }}
                              placeholder={t.text}
                            />
                            {/* Position pills (Top / Center / Bottom) */}
                            <div style={{ display: 'flex', alignItems: 'center', gap: 4 }}>
                              {(['top', 'center', 'bottom'] as const).map((pos) => (
                                <button
                                  key={pos}
                                  type="button"
                                  className={`glass-btn ${posBucket === pos ? 'glass-btn-active' : ''}`}
                                  style={{ flex: 1, justifyContent: 'center', padding: '3px 6px', fontSize: 10 }}
                                  onClick={() => {
                                    pushUndoSnapshot();
                                    setTextPositions((prev) => ({ ...prev, [ti]: TEXT_POSITION_Y[pos] }));
                                    seekToTextSlot();
                                  }}
                                >
                                  {pos === 'top' ? 'Trên' : pos === 'center' ? 'Giữa' : 'Dưới'}
                                </button>
                              ))}
                            </div>
                            {/* Visual Quick-Text swatches + dropdown */}
                            <div style={{ display: 'flex', alignItems: 'center', gap: 5 }}>
                              <div style={{ display: 'flex', gap: 3, alignItems: 'center' }}>
                                {QUICK_TEXT.slice(0, 5).map((qt) => {
                                  const activeStyle = (textStyles[ti] ?? t.presetId) === qt.id;
                                  return (
                                    <button
                                      key={qt.id}
                                      type="button"
                                      title={qt.name}
                                      onClick={() => {
                                        pushUndoSnapshot();
                                        setTextStyles((prev) => ({ ...prev, [ti]: qt.id }));
                                      }}
                                      style={{
                                        width: 18,
                                        height: 18,
                                        borderRadius: 99,
                                        border: activeStyle ? '2px solid #fff' : '1px solid rgba(255,255,255,0.28)',
                                        background: qt.style.color || '#ffffff',
                                        boxShadow: qt.style.strokeColor ? `inset 0 0 0 2px ${qt.style.strokeColor}` : undefined,
                                        cursor: 'pointer',
                                        padding: 0,
                                      }}
                                    />
                                  );
                                })}
                              </div>
                              <select
                                className="glass-select"
                                style={{ flex: 1, fontSize: 11 }}
                                aria-label={`Kiểu chữ ${ti + 1}`}
                                value={textStyles[ti] ?? ''}
                                onChange={(e) => setTextStyles((prev) => ({ ...prev, [ti]: e.target.value }))}
                              >
                                <option value="">Kiểu gốc</option>
                                {QUICK_TEXT.map((style) => (
                                  <option key={style.id} value={style.id}>
                                    {style.name}
                                  </option>
                                ))}
                              </select>
                            </div>
                          </div>
                        );
                      })
                    )}
                  </div>
                ) : (
                  /* Live Stage 2 Customization Tab: Quick Vibes, Aspect Ratio, Pacing, 3D LUT, Music & Save Custom Template */
                  <div className="glass-scroll" style={{ flex: 1, overflowY: 'auto', padding: 12, display: 'flex', flexDirection: 'column', gap: 12 }}>
                    {/* 1-Tap Mood Vibes */}
                    <div style={{ display: 'flex', flexDirection: 'column', gap: 5 }}>
                      <div style={{ fontSize: 11, fontWeight: 700, color: 'var(--muted)', display: 'flex', alignItems: 'center', gap: 5 }}>
                        <Sparkles size={11} /> Phong Cách Nhanh (1 Chạm)
                      </div>
                      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(3, 1fr)', gap: 5 }}>
                        {VIBE_PRESETS.map((vibe) => {
                          const active = customLutId === vibe.lutId && Math.abs(lutIntensity - vibe.lutIntensity) < 0.06;
                          return (
                            <button
                              key={vibe.id}
                              type="button"
                              className={`glass-btn ${active ? 'glass-btn-active' : ''}`}
                              style={{ justifyContent: 'flex-start', fontSize: 10.5, padding: '5px 7px', gap: 5 }}
                              onClick={() => {
                                pushUndoSnapshot();
                                setCustomLutId(vibe.lutId);
                                setLutIntensity(vibe.lutIntensity);
                              }}
                            >
                              <span
                                style={{
                                  width: 10,
                                  height: 10,
                                  borderRadius: 99,
                                  background: vibe.previewSwatch,
                                  flexShrink: 0,
                                }}
                              />
                              <span style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                                {vibe.label}
                              </span>
                            </button>
                          );
                        })}
                      </div>
                    </div>
                    {/* Aspect Ratio */}
                    <div style={{ display: 'flex', flexDirection: 'column', gap: 5 }}>
                      <div style={{ fontSize: 11, fontWeight: 700, color: 'var(--muted)', display: 'flex', alignItems: 'center', gap: 5 }}>
                        <Maximize2 size={11} /> Tỉ Lệ Khung Hình
                      </div>
                      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(5, 1fr)', gap: 4 }}>
                        {STAGE2_ASPECT_RATIOS.map((ratio) => (
                          <button
                            key={ratio}
                            className={`glass-btn ${customAspectRatio === ratio ? 'glass-btn-active' : ''}`}
                            style={{ justifyContent: 'center', fontSize: 10.5, padding: '5px 4px' }}
                            onClick={() => setCustomAspectRatio(ratio)}
                          >
                            {ratio}
                          </button>
                        ))}
                      </div>
                    </div>

                    {/* Pacing Speed */}
                    <div style={{ display: 'flex', flexDirection: 'column', gap: 5 }}>
                      <div style={{ fontSize: 11, fontWeight: 700, color: 'var(--muted)', display: 'flex', alignItems: 'center', gap: 5 }}>
                        <Gauge size={11} /> Nhịp Dựng (Tốc Độ Chuyển Cảnh)
                      </div>
                      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(3, 1fr)', gap: 5 }}>
                        {STAGE2_PACING_MODES.map((m) => (
                          <button
                            key={m.value}
                            className={`glass-btn ${Math.abs(pacingScale - m.value) < 0.01 ? 'glass-btn-active' : ''}`}
                            style={{ justifyContent: 'center', fontSize: 10.5, padding: '5px 6px' }}
                            onClick={() => setPacingScale(m.value)}
                          >
                            {m.label}
                          </button>
                        ))}
                      </div>
                    </div>

                    {/* 3D LUT + Intensity */}
                    <div style={{ display: 'flex', flexDirection: 'column', gap: 6, padding: 10, borderRadius: 11, background: 'var(--raised)', border: '1px solid var(--line)' }}>
                      <div style={{ fontSize: 11, fontWeight: 700, color: 'var(--text)', display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
                        <span style={{ display: 'inline-flex', alignItems: 'center', gap: 5 }}>
                          <Palette size={12} color="var(--accent)" /> Bộ Màu 3D LUT
                        </span>
                        <span className="mono" style={{ fontSize: 10.5, color: 'var(--muted)' }}>
                          {Math.round(lutIntensity * 100)}%
                        </span>
                      </div>
                      <select
                        className="glass-select"
                        aria-label="Chọn bộ màu 3D LUT"
                        value={customLutId}
                        onChange={(e) => setCustomLutId(e.target.value)}
                        style={{ fontSize: 11.5 }}
                      >
                        {selectableLuts.map((l) => (
                          <option key={l.id} value={l.id}>
                            {l.title} ({l.categoryLabel})
                          </option>
                        ))}
                      </select>
                      <input
                        type="range"
                        aria-label="Cường độ màu LUT"
                        min={0}
                        max={1}
                        step={0.05}
                        value={lutIntensity}
                        onChange={(e) => setLutIntensity(Number(e.target.value))}
                      />
                    </div>

                    {/* Music Track + Volume + Original Clip Audio */}
                    <div style={{ display: 'flex', flexDirection: 'column', gap: 6, padding: 10, borderRadius: 11, background: 'var(--raised)', border: '1px solid var(--line)' }}>
                      <div style={{ fontSize: 11, fontWeight: 700, color: 'var(--text)', display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
                        <span style={{ display: 'inline-flex', alignItems: 'center', gap: 5 }}>
                          <Music size={12} color="#34d399" /> Nhạc Nền Mẫu
                        </span>
                        <span className="mono" style={{ fontSize: 10.5, color: 'var(--muted)' }}>
                          {Math.round(musicVolume * 100)}%
                        </span>
                      </div>
                      <select
                        className="glass-select"
                        aria-label="Chọn nhạc nền mẫu"
                        value={customMusicId}
                        onChange={(e) => setCustomMusicId(e.target.value)}
                        style={{ fontSize: 11.5 }}
                      >
                        {AUDIO_MUSIC_CATALOG.map((m) => (
                          <option key={m.id} value={m.id}>
                            {m.name} · {m.bpm} BPM
                          </option>
                        ))}
                      </select>
                      <input
                        type="range"
                        aria-label="Âm lượng nhạc nền"
                        min={0}
                        max={1.2}
                        step={0.04}
                        value={musicVolume}
                        onChange={(e) => setMusicVolume(Number(e.target.value))}
                      />
                      <label
                        style={{
                          display: 'flex',
                          alignItems: 'center',
                          justifyContent: 'space-between',
                          fontSize: 11,
                          color: 'var(--muted)',
                          cursor: 'pointer',
                          paddingTop: 2,
                        }}
                      >
                        <span>Giữ âm thanh gốc của clip video</span>
                        <input
                          type="checkbox"
                          checked={keepOriginalAudio}
                          onChange={(e) => setKeepOriginalAudio(e.target.checked)}
                        />
                      </label>
                    </div>

                    {/* Save as Reusable Custom Template */}
                    <div style={{ display: 'flex', flexDirection: 'column', gap: 6, padding: 10, borderRadius: 11, background: 'var(--raised)', border: '1px solid var(--line)' }}>
                      <div style={{ fontSize: 11, fontWeight: 700, color: 'var(--text)', display: 'flex', alignItems: 'center', gap: 5 }}>
                        <BookmarkPlus size={12} color="var(--accent)" /> Lưu Thành "Mẫu Của Tôi"
                      </div>
                      <input
                        className="glass-input"
                        value={customSaveName}
                        onChange={(e) => setCustomSaveName(e.target.value)}
                        placeholder="Đặt tên mẫu mới..."
                        style={{ fontSize: 11.5 }}
                      />
                      <div style={{ display: 'grid', gridTemplateColumns: '1fr auto', gap: 6 }}>
                        <button
                          className="glass-btn glass-btn-primary"
                          style={{ justifyContent: 'center', fontSize: 11, padding: '6px 10px' }}
                          onClick={handleSaveAsCustomTemplate}
                        >
                          <BookmarkPlus size={12} /> Lưu Vào Kho Mẫu
                        </button>
                        <button
                          className="glass-btn"
                          style={{ justifyContent: 'center', fontSize: 11, padding: '6px 8px' }}
                          disabled={!hasCustomOverrides}
                          title="Đặt lại thông số mặc định của mẫu"
                          onClick={() => {
                            setCustomLutId(template.lutId);
                            setLutIntensity(0.85);
                            setCustomMusicId(template.musicId);
                            setMusicVolume(0.72);
                            setKeepOriginalAudio(false);
                            setCustomAspectRatio(template.aspectRatio);
                            setPacingScale(1.0);
                          }}
                        >
                          <RotateCcw size={12} />
                        </button>
                      </div>
                    </div>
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
                  {formatSec(currentSlipUs)} → {formatSec(currentSlipUs + activeSlotDurationUs)} / {formatSec(activeAsset.durationUs)}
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
                      tabIndex={0}
                      data-shot={idx}
                      aria-label={`Cảnh ${idx+1} · ${slot.label}`}
                      onKeyDown={e=>{
                        if (e.target!==e.currentTarget) return;
                        if (e.key==='Enter' || e.key===' ') { e.preventDefault(); e.currentTarget.click(); }
                        if (e.altKey && ['ArrowLeft','ArrowRight'].includes(e.key)) {
                          const to = idx+(e.key==='ArrowLeft'?-1:1);
                          if (to>=0 && to<template.slots.length) {
                            e.preventDefault();
                            handleSwapSlots(idx,to);
                            e.currentTarget.parentElement?.querySelectorAll<HTMLElement>('[draggable]')[to]?.focus();
                          }
                        }
                      }}
                      draggable
                      onDragStart={(e) => {
                        setDragSlotIdx(idx);
                        e.dataTransfer.effectAllowed = 'move';
                        try {
                          e.dataTransfer.setData('text/plain', String(idx));
                        } catch {
                          /* ignore */
                        }
                      }}
                      onDragOver={(e) => {
                        e.preventDefault();
                        if (dragOverSlotIdx !== idx) setDragOverSlotIdx(idx);
                      }}
                      onDragLeave={() => {
                        if (dragOverSlotIdx === idx) setDragOverSlotIdx(null);
                      }}
                      onDrop={(e) => {
                        e.preventDefault();
                        const fromIdx = dragSlotIdx;
                        setDragSlotIdx(null);
                        setDragOverSlotIdx(null);
                        if (e.dataTransfer.files && e.dataTransfer.files.length > 0) {
                          void handleBrowserFilesPicked(e.dataTransfer.files, idx);
                          return;
                        }
                        if (fromIdx !== null && fromIdx !== idx) {
                          handleSwapSlots(fromIdx, idx);
                        }
                      }}
                      onDragEnd={() => {
                        setDragSlotIdx(null);
                        setDragOverSlotIdx(null);
                      }}
                      onClick={() => {
                        setActiveSlotSafe(idx);
                        setFocusSlotIdx(idx);
                        setSeekTrigger((t) => t + 1);
                      }}
                      onDoubleClick={() => {
                        setActiveSlotSafe(idx);
                        void handlePickFromDevice();
                      }}
                      title={`#${idx + 1} · ${slot.label} (${formatSec(slot.durationUs / effectiveScale)}) · Nhấp đôi để chọn tệp, kéo để đổi vị trí`}
                      style={{
                        width: 132,
                        flexShrink: 0,
                        borderRadius: 11,
                        overflow: 'hidden',
                        cursor: 'grab',
                        background: '#0a0d14',
                        opacity: dragSlotIdx === idx ? 0.55 : 1,
                        border: dragOverSlotIdx === idx
                          ? '2px dashed #38bdf8'
                          : isActive
                            ? '2px solid var(--accent)'
                            : isPlayingNow
                              ? '1.5px solid rgba(56, 189, 248, 0.85)'
                              : assigned
                                ? '1.5px solid rgba(52, 211, 153, 0.7)'
                                : '1px solid var(--line2)',
                        boxShadow: isActive ? '0 0 0 3px var(--accent-s)' : 'none',
                        transition: 'border-color 0.14s ease, opacity 0.14s ease',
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
                          #{idx + 1} · {formatSec(slot.durationUs / effectiveScale)}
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

              <div style={{ display:'flex',alignItems:'center',justifyContent:'space-between',gap:10,flexWrap:'wrap' }}>
                <div style={{ fontSize:12,color:'var(--muted)',display:'flex',gap:12,alignItems:'center' }}>
                  <strong aria-live="polite">{filledCount}/{template.slots.length} cảnh</strong>
                  {missing > 0 ? <>
                    <button className="glass-btn" onClick={()=>{
                      const i = findNextEmptySlot(slotAssetsMap,activeSlotIdx);
                      setActiveSlotSafe(i); setFocusSlotIdx(i); setSeekTrigger(t=>t+1); setRightTab('media');
                      document.querySelector<HTMLElement>('[data-shot="'+i+'"]')?.scrollIntoView({block:'nearest',inline:'nearest'});
                    }}>Đến ô trống</button>
                    <label><input type="checkbox" checked={allowDemo} onChange={e=>setAllowDemo(e.target.checked)}/> Dùng ảnh mẫu cho {missing} ô trống</label>
                  </> : <span>Đủ cảnh · Kéo hoặc nhấn ⌥ ← / → để đổi vị trí</span>}
                </div>
                <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                  <button
                    className="glass-btn"
                    style={{ padding: '8px 9px' }}
                    disabled={undoDepth === 0}
                    onClick={handleUndoStage2}
                    title="Hoàn tác thao tác trong mẫu (⌘Z)"
                  >
                    <Undo2 size={13} />
                  </button>
                  <button
                    className="glass-btn"
                    style={{ padding: '8px 9px' }}
                    disabled={redoDepth === 0}
                    onClick={handleRedoStage2}
                    title="Làm lại thao tác trong mẫu (⌘⇧Z)"
                  >
                    <Redo2 size={13} />
                  </button>
                  <button
                    className="glass-btn"
                    style={{ padding: '8px 14px', fontSize: 12, fontWeight: 650 }}
                    disabled={!canCommit}
                    onClick={() => void handleCommitTemplate('timeline')}
                  >
                    <Zap size={13} color="var(--accent)" />
                    {buildingAction === 'timeline' ? 'Đang dựng Timeline...' : 'Mở timeline'}
                  </button>
                  <button
                    className="glass-btn glass-btn-primary"
                    style={{ padding: '8px 16px', fontSize: 12.5, fontWeight: 750 }}
                    disabled={!canCommit}
                    onClick={() => void handleCommitTemplate('export')}
                  >
                    <Download size={13} />
                    {buildingAction === 'export' ? 'Đang chuẩn bị xuất...' : 'Thiết lập xuất'}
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
