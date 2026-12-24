import { matchesTemplate } from '../engine/templateWorkflow';
import './templateGallery.css';
import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  Bookmark,
  BookmarkPlus,
  Download,
  FileJson,
  FolderSearch,
  Globe,
  LayoutTemplate,
  Link2,
  Play,
  RefreshCw,
  Search,
  Sparkles,
  Star,
  Trash2,
  Upload,
  X,
  Zap,
} from 'lucide-react';
import { US_PER_SEC } from '@t-capcut/schema';
import { SUB_TEMPLATES_CATALOG } from '@t-capcut/presets/sub-templates';
import {
  TEMPLATE_CATEGORIES,
  isTemplateRecipe,
  VIDEO_TEMPLATES_CATALOG,
  type VideoTemplatePreset,
} from '@t-capcut/presets/templates';
import { engineApi } from '../engine/api';
import {
  createCustomTemplateFromProject,
  deleteCustomTemplate,
  loadCustomTemplates,
} from '../engine/customTemplates';
import { useEditorStore } from '../store/useEditorStore';
import { TemplateVideoCard } from './TemplateVideoCard';

const RATIO_FILTERS = ['all', '9:16', '16:9', '1:1', '4:3', '2.35:1'] as const;
type SlotRangeFilter = 'all' | '1-2' | '3-4' | '5+';
type SortMode = 'featured' | 'shortest' | 'most_slots' | 'high_bpm';

function getTemplateDurationUs(tpl: VideoTemplatePreset): number {
  const mainSlots = tpl.slots.filter((sl) => sl.trackRole !== 'overlay');
  return Math.max(mainSlots.reduce((s, sl) => s + sl.durationUs, 0),
    ...tpl.slots.map(sl => (sl.startUs ?? 0) + sl.durationUs)) / (tpl.defaults?.pacingScale ?? 1);
}

export const TemplateHubModal: React.FC = () => {
  const project = useEditorStore((s) => s.project);
  const templateHubOpen = useEditorStore((s) => s.templateHubOpen);
  const favoritePresetIds = useEditorStore((s) => s.favoritePresetIds);
  const setTemplateHubOpen = useEditorStore((s) => s.setTemplateHubOpen);
  const setTemplateModalPreset = useEditorStore((s) => s.setTemplateModalPreset);
  const toggleFavoritePreset = useEditorStore((s) => s.toggleFavoritePreset);
  const importUniversalTemplateFile = useEditorStore((s) => s.importUniversalTemplateFile);
  const importLocalCapCutDraft = useEditorStore((s) => s.importLocalCapCutDraft);
  const exportCurrentAsTemplatePack = useEditorStore((s) => s.exportCurrentAsTemplatePack);
  const setStatusMessage = useEditorStore((s) => s.setStatusMessage);
  const setErrorMessage = useEditorStore((s) => s.setErrorMessage);

  const recipePicker = useRef<HTMLInputElement | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  const [hubTab, setHubTab] = useState<'builtin' | 'online' | 'my_templates' | 'external'>('builtin');
  const [search, setSearch] = useState('');
  const [cat, setCat] = useState('all');
  const [visibleLimit, setVisibleLimit] = useState(100);
  const [ratio, setRatio] = useState<(typeof RATIO_FILTERS)[number]>('all');
  const [slotFilter, setSlotFilter] = useState<SlotRangeFilter>('all');
  const viewingTemplate = useEditorStore(s => Boolean(s.templateModalPreset));
  const [maxDuration, setMaxDuration] = useState(0);
  const [linkedOnly,setLinkedOnly] = useState(false);
  const [fitLibrary, setFitLibrary] = useState(false);
  const [onlyFavorites, setOnlyFavorites] = useState(false);
  const [sortMode, setSortMode] = useState<SortMode>('featured');
  const [onlineLocale, setOnlineLocale] = useState<'vi-vn' | 'en'>('vi-vn');
  const [onlineQuery, setOnlineQuery] = useState('');
  const [onlineLoading, setOnlineLoading] = useState(false);
  const [onlineError, setOnlineError] = useState<string | null>(null);
  const [onlineItems, setOnlineItems] = useState<
    Array<{
      id: string;
      title: string;
      url: string;
      durationSec: number;
      slotCount: number;
      useCount: number;
      aspectRatio: VideoTemplatePreset['aspectRatio'];
      category: string;
      coverUrl?: string;
    }>
  >([]);
  const [importingOnlineId, setImportingOnlineId] = useState<string | null>(null);
  const [myTemplates, setMyTemplates] = useState<VideoTemplatePreset[]>(() => loadCustomTemplates());
  const [mySaveName, setMySaveName] = useState('');
  const [customDir, setCustomDir] = useState('');
  const [directFilePath, setDirectFilePath] = useState('');
  const [capcutUrlInput, setCapcutUrlInput] = useState('');
  const [importingUrl, setImportingUrl] = useState(false);
  const [syncingVault, setSyncingVault] = useState(false);
  const [vaultSyncReport, setVaultSyncReport] = useState<{
    syncedLutsCount: number;
    skippedExistingLuts: number;
    foundLocalFonts: number;
    foundLocalWordArts: number;
    foundLocalDrafts: number;
  } | null>(null);
  const [scanning, setScanning] = useState(false);
  const [dragOver, setDragOver] = useState(false);
  const [localDrafts, setLocalDrafts] = useState<
    Array<{ name: string; draftPath: string; modifiedAt: number; source?: string; clipCount?: number }>
  >([]);

  useEffect(() => {
    let revision=0;
    const refresh = async () => {
      const request=++revision;
      try {
        const {templates} = await engineApi.listRecipes();
        if (revision !== request) return;
        const known=new Set(templates.map(t=>t.id));
        const legacy=loadCustomTemplates().filter(t=>!known.has(t.id)).map(t=>({
          ...t,previewVideoUrl:undefined,previewPosterUrl:undefined,
        }));
        const pending:VideoTemplatePreset[]=[];
        for (const t of legacy) {
          if (revision!==request) return;
          if (!isTemplateRecipe(t)) continue;
          try { await engineApi.saveRecipe(t); }
          catch { setErrorMessage('Một số mẫu cũ chỉ có trong bộ nhớ trình duyệt.'); }
          pending.push(t);
        }
        if (revision===request) setMyTemplates([...templates,...pending]);
      } catch (err) { setErrorMessage(String(err)); }
    };
    void refresh();
    window.addEventListener('tcapcut:custom-templates-changed', refresh);
    return () => { revision++; window.removeEventListener('tcapcut:custom-templates-changed', refresh); };
  }, [setErrorMessage]);

  const saveRecipe = async (recipe:VideoTemplatePreset) => {
    await engineApi.saveRecipe(recipe);
    window.dispatchEvent(new Event('tcapcut:custom-templates-changed'));
  };
  const importRecipe = async (file:File) => {
    try {
      if (file.size>131072) throw new Error('Tệp vượt quá 128 KB.');
      const data=JSON.parse(await file.text());
      if (data?.format!=='tcapcut-template' || data.version!==1 || !isTemplateRecipe(data.template))
        throw new Error('Tệp mẫu không hợp lệ hoặc phiên bản chưa hỗ trợ.');
      await saveRecipe({...data.template,id:'tpl_custom_'+crypto.randomUUID()});
      setStatusMessage('Đã nhập mẫu '+data.template.name);
    } catch(err) { setErrorMessage(String(err)); }
  };
  const exportRecipe = (template:VideoTemplatePreset) => {
    const data=JSON.stringify({format:'tcapcut-template',version:1,template});
    const name=template.name.replace(/[^\p{L}\p{N} ._-]/gu,'_').slice(0,80)+'.tcapcut-template';
    const native=(window as unknown as {tcapcutNative?:{saveRecipe?:(name:string,data:string)=>void}}).tcapcutNative;
    if (native?.saveRecipe) { native.saveRecipe(name,data); return; }
    const link=document.createElement('a');
    link.download=name;
    link.href=URL.createObjectURL(new Blob([data],{type:'application/json'}));
    link.click();
    setTimeout(()=>URL.revokeObjectURL(link.href),1000);
  };

  const projectVisualCount = useMemo(() => {
    if (!project) return 0;
    return Object.values(project.assets).filter((a) => a.kind === 'video' || a.kind === 'image').length;
  }, [project]);

  const filteredTemplates = useMemo(() => {
    const q = search.trim().toLowerCase();
    const list = VIDEO_TEMPLATES_CATALOG.filter((t) => {
      if (linkedOnly && !t.id.startsWith('tpl_link_')) return false;
      if (cat !== 'all' && t.category !== cat) return false;
      if (ratio !== 'all' && t.aspectRatio !== ratio) return false;
      if (onlyFavorites && !favoritePresetIds.includes(t.id)) return false;
      const sc = t.slots.length;
      if (slotFilter === '1-2' && sc > 2) return false;
      if (slotFilter === '3-4' && (sc < 3 || sc > 4)) return false;
      if (slotFilter === '5+' && sc < 5) return false;
      if (maxDuration && getTemplateDurationUs(t) > maxDuration * US_PER_SEC) return false;
      if (fitLibrary && sc > projectVisualCount) return false;
      if (q && !matchesTemplate(t,q)) return false;
      return true;
    });
    if (sortMode === 'shortest') {
      return [...list].sort((a, b) => getTemplateDurationUs(a) - getTemplateDurationUs(b));
    }
    if (sortMode === 'most_slots') {
      return [...list].sort((a, b) => b.slots.length - a.slots.length);
    }
    if (sortMode === 'high_bpm') {
      return [...list].sort((a, b) => b.bpm - a.bpm);
    }
    return list;
  }, [search, cat, ratio, onlyFavorites, favoritePresetIds, slotFilter, sortMode, maxDuration, fitLibrary, projectVisualCount, linkedOnly]);

  const clearFilters = () => {
    setSearch(''); setCat('all'); setRatio('all'); setOnlyFavorites(false); setFitLibrary(false);
    setLinkedOnly(false); setMaxDuration(0); setSlotFilter('all'); setSortMode('featured'); setVisibleLimit(100);
  };

  const fetchCapCutOnline = async (localeOverride?: 'vi-vn' | 'en', queryOverride?: string) => {
    setOnlineLoading(true);
    setOnlineError(null);
    try {
      const res = await engineApi.listCapCutTrending({
        locale: localeOverride ?? onlineLocale,
        q: (queryOverride ?? onlineQuery).trim() || undefined,
        limit: 36,
      });
      setOnlineItems(res.items);
    } catch (err) {
      setOnlineError(err instanceof Error ? err.message : String(err));
    } finally {
      setOnlineLoading(false);
    }
  };

  useEffect(() => {
    if (!templateHubOpen || hubTab !== 'online') return;
    void fetchCapCutOnline(onlineLocale, onlineQuery);
  }, [templateHubOpen, hubTab, onlineLocale]);

  const handleUseOnlineCapCutItem = async (item: { id: string; url: string }) => {
    setImportingOnlineId(item.id);
    try {
      const res = await engineApi.importCapCutTemplateUrl(item.url);
      setTemplateHubOpen(false);
      setTemplateModalPreset(res.template, { initialStage: 'edit' });
      setStatusMessage(`Đã tải mẫu CapCut "${res.template.name}" (${res.template.slots.length} cảnh) — chọn ảnh/video để dựng ngay!`);
    } catch (err) {
      setErrorMessage(`Không mở được mẫu CapCut Online: ${err instanceof Error ? err.message : String(err)}`);
    } finally {
      setImportingOnlineId(null);
    }
  };

  const handleExternalDropOrPick = async (file: File) => {
    if (file.name.toLowerCase().endsWith('.json')) {
      try {
        const text = await file.text();
        const parsed = JSON.parse(text) as Record<string, unknown>;
        const isCapCutDraft = Boolean(parsed && typeof parsed === 'object' && 'materials' in parsed && 'tracks' in parsed);
        const isStructuredJson = Boolean(
          parsed &&
            typeof parsed === 'object' &&
            !isCapCutDraft &&
            (('timeline' in parsed && parsed.timeline && typeof parsed.timeline === 'object' && 'tracks' in (parsed.timeline as Record<string, unknown>)) ||
              Array.isArray(parsed.scenes) ||
              Array.isArray(parsed.slots) ||
              Array.isArray(parsed.tracks) ||
              Array.isArray(parsed.clips))
        );
        if (isStructuredJson) {
          const res = await engineApi.importExternalJsonTemplate(parsed, file.name);
          setTemplateHubOpen(false);
          setTemplateModalPreset(res.template, { initialStage: 'edit' });
          setStatusMessage(`Đã nhập mẫu JSON "${res.template.name}" (${res.template.slots.length} cảnh)!`);
          return;
        }
      } catch {
        /* fallback to universal binary/project importer */
      }
    }
    await importUniversalTemplateFile(file);
  };

  const handleSaveCurrentProjectAsTemplate = async () => {
    if (!project) return;
    const saved = createCustomTemplateFromProject(project, mySaveName.trim() || undefined);
    try { await saveRecipe(saved); } catch(err) { setErrorMessage(String(err)); return; }
    setMySaveName('');
    setStatusMessage(`Đã lưu dự án "${saved.name}" (${saved.slots.length} cảnh) thành Mẫu Của Tôi!`);
  };

  const handleImportCapCutUrl = async () => {
    const raw = capcutUrlInput.trim();
    if (!raw) return;
    setImportingUrl(true);
    try {
      const res = await engineApi.importCapCutTemplateUrl(raw);
      setCapcutUrlInput('');
      setTemplateHubOpen(false);
      setTemplateModalPreset(res.template);
      setStatusMessage(`Đã nhập mẫu CapCut "${res.template.name}" (${res.template.slots.length} cảnh) — chọn clip để dựng ngay!`);
    } catch (err) {
      setErrorMessage(`Không nhập được link CapCut: ${err instanceof Error ? err.message : String(err)}`);
    } finally {
      setImportingUrl(false);
    }
  };

  const handleSyncLocalVault = async () => {
    setSyncingVault(true);
    try {
      const res = await engineApi.syncLocalCapCutVault(customDir || undefined);
      setVaultSyncReport({
        syncedLutsCount: res.syncedLuts.length,
        skippedExistingLuts: res.skippedExistingLuts,
        foundLocalFonts: res.foundLocalFonts,
        foundLocalWordArts: res.foundLocalWordArts,
        foundLocalDrafts: res.foundLocalDrafts,
      });
      setStatusMessage(
        `Đã quét kho CapCut trên Mac: +${res.syncedLuts.length} LUT mới, ${res.foundLocalFonts} font, ${res.foundLocalWordArts} WordArt, ${res.foundLocalDrafts} dự án.`
      );
    } catch (err) {
      setErrorMessage(`Lỗi đồng bộ kho CapCut: ${err instanceof Error ? err.message : String(err)}`);
    } finally {
      setSyncingVault(false);
    }
  };

  if (!templateHubOpen) return null;

  const runScan = async (dir?: string) => {
    setScanning(true);
    try {
      const res = await engineApi.scanLocalCapCutDrafts(dir);
      setLocalDrafts(res.drafts);
      if (res.drafts.length === 0) {
        setStatusMessage('Không tìm thấy dự án CapCut / JianYing nào trong thư mục đã quét.');
      } else {
        setStatusMessage(`Tìm thấy ${res.drafts.length} dự án CapCut / JianYing trên máy!`);
      }
    } catch (err) {
      setErrorMessage(`Lỗi quét CapCut: ${err instanceof Error ? err.message : String(err)}`);
    } finally {
      setScanning(false);
    }
  };

  const handleExportCapCutJson = async () => {
    if (!project) return;
    try {
      const res = await engineApi.exportInterop(project.id, 'capcut');
      const blob = new Blob([res.content], { type: 'application/json;charset=utf-8' });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = res.filename;
      a.click();
      URL.revokeObjectURL(url);
      setStatusMessage(`Đã xuất dự án thành CapCut "${res.filename}"!`);
    } catch (err) {
      setErrorMessage(`Lỗi xuất CapCut JSON: ${err instanceof Error ? err.message : String(err)}`);
    }
  };

  return (
    <div
      style={{
        position: 'fixed',
        inset: 0,
        zIndex: 82,
        visibility: viewingTemplate ? 'hidden' : 'visible',
        background: 'rgba(2, 6, 23, 0.78)',
        backdropFilter: 'blur(18px)',
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'center',
        padding: 18,
      }}
      onClick={() => setTemplateHubOpen(false)}
    >
      <div
        className="nle-content-surface" role="dialog" aria-label="Thư viện mẫu"
        onClick={(e) => e.stopPropagation()}
        style={{
          position: 'relative',
          width: 'min(1180px, 96vw)',
          height: 'min(840px, 90vh)',
          maxHeight: '92vh',
          display: 'flex',
          flexDirection: 'column',
          borderRadius: 20,
          overflow: 'hidden',
          border: '1px solid var(--line2)',
        }}
      >
        {/* Modal Header — Minimal Specular Liquid Glass */}
        <div
          style={{
            flexShrink: 0,
            padding: '14px 20px',
            backgroundColor: 'var(--side-bg)',
            borderBottom: '1px solid var(--line)',
            display: 'flex',
            justifyContent: 'space-between',
            alignItems: 'center',
            gap: 12,
            flexWrap: 'wrap',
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
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'center',
                color: 'var(--accent)',
              }}
            >
              <LayoutTemplate size={18} />
            </div>
            <div>
              <div style={{ fontSize: 15.5, fontWeight: 750, color: 'var(--text)' }}>
                Thư viện mẫu
              </div>
              <div style={{ fontSize: 11.5, color: 'var(--muted)' }}>
                {VIDEO_TEMPLATES_CATALOG.length} mẫu ngoại tuyến · {SUB_TEMPLATES_CATALOG.length} khối chèn nhanh
              </div>
            </div>
          </div>

          <div style={{ display: 'flex', alignItems: 'center', gap: 6, flexWrap: 'wrap' }}>
            <button
              className={`glass-btn ${hubTab === 'builtin' ? 'glass-btn-active' : ''}`}
              onClick={() => setHubTab('builtin')}
            >
              <Sparkles size={13} style={{ color: 'var(--accent)' }} /> Kho Mẫu ({VIDEO_TEMPLATES_CATALOG.length})
            </button>
            <button
              className={`glass-btn ${hubTab === 'online' ? 'glass-btn-active' : ''}`}
              onClick={() => setHubTab('online')}
            >
              <Globe size={13} style={{ color: '#38bdf8' }} /> CapCut Online
            </button>
            <button
              className={`glass-btn ${hubTab === 'my_templates' ? 'glass-btn-active' : ''}`}
              onClick={() => setHubTab('my_templates')}
            >
              <Bookmark size={13} style={{ color: '#34d399' }} /> Mẫu Của Tôi ({myTemplates.length})
            </button>
            <button
              className={`glass-btn ${hubTab === 'external' ? 'glass-btn-active' : ''}`}
              onClick={() => setHubTab('external')}
            >
              <FileJson size={13} style={{ color: 'var(--indigo)' }} /> Nhập mẫu
            </button>
            <button className="glass-btn" onClick={() => setTemplateHubOpen(false)} title="Đóng">
              <X size={15} />
            </button>
          </div>
        </div>

        {/* Body */}
        {hubTab === 'builtin' ? (
          <div style={{ display: 'flex', flexDirection: 'column', flex: 1, minHeight: 0 }}>
            {/* Search & Filters */}
            <div style={{ flexShrink: 0, padding: '12px 20px', borderBottom: '1px solid var(--line)', display: 'flex', flexDirection: 'column', gap: 8 }}>
              <div style={{ display: 'flex', gap: 10, alignItems: 'center', flexWrap: 'wrap' }}>
                <div style={{ position: 'relative', flex: 1, minWidth: 220 }}>
                  <Search size={13} style={{ position: 'absolute', left: 10, top: 10, color: 'var(--text-secondary)' }} />
                  <input
                    className="glass-input"
                    value={search}
                    onChange={(e) => {
                      setSearch(e.target.value);
                      setVisibleLimit(100);
                    }}
                    placeholder="Tìm theo chủ đề, lời thoại, cảnh quay…"
                    style={{ width: '100%', paddingLeft: 30 }}
                  />
                </div>
                <div style={{ display: 'flex', gap: 4, alignItems: 'center', flexWrap: 'wrap' }}>
                  <span style={{ fontSize: 11, color: 'var(--text-secondary)', marginRight: 2 }}>Tỉ lệ:</span>
                  {RATIO_FILTERS.map((r) => (
                    <button
                      key={r}
                      className={`glass-btn ${ratio === r ? 'glass-btn-active' : ''}`}
                      style={{ padding: '4px 9px', fontSize: 11 }}
                      onClick={() => {
                        setRatio(r);
                        setVisibleLimit(100);
                      }}
                    >
                      {r === 'all' ? 'Tất cả' : r}
                    </button>
                  ))}
                  <button
                    className={`glass-btn ${onlyFavorites ? 'glass-btn-active' : ''}`}
                    style={{ padding: '4px 9px', fontSize: 11 }}
                    onClick={() => setOnlyFavorites((v) => !v)}
                    title="Chỉ hiển thị mẫu đã đánh dấu yêu thích"
                  >
                    <Star size={11} fill={onlyFavorites ? '#facc15' : 'none'} color={onlyFavorites ? '#facc15' : undefined} /> Yêu thích
                  </button>
                </div>
              </div>

              <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 10, flexWrap: 'wrap' }}>
                <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap', flex: 1 }}>
                  {TEMPLATE_CATEGORIES.map((c) => (
                    <button
                      key={c.id}
                      className={`glass-btn ${cat === c.id ? 'glass-btn-active' : ''}`}
                      style={{ padding: '4px 10px', fontSize: 11, borderRadius: 999 }}
                      onClick={() => {
                        setCat(c.id);
                        setVisibleLimit(100);
                      }}
                    >
                      {c.label}
                    </button>
                  ))}
                </div>
                <div style={{ display: 'flex', alignItems: 'center', gap: 6, flexShrink: 0 }}>
                  <select
                    className="glass-select"
                    aria-label="Lọc theo số cảnh"
                    value={slotFilter}
                    onChange={(e) => setSlotFilter(e.target.value as SlotRangeFilter)}
                    style={{ fontSize: 11, padding: '4px 8px', width: 'auto' }}
                  >
                    <option value="all">Số cảnh: Tất cả</option>
                    <option value="1-2">1–2 cảnh</option>
                    <option value="3-4">3–4 cảnh</option>
                    <option value="5+">5+ cảnh</option>
                  </select>
                  <select
                    className="glass-select"
                    aria-label="Sắp xếp mẫu"
                    value={sortMode}
                    onChange={(e) => setSortMode(e.target.value as SortMode)}
                    style={{ fontSize: 11, padding: '4px 8px', width: 'auto' }}
                  >
                    <option value="featured">Sắp xếp: Nổi bật</option>
                    <option value="shortest">Ngắn nhất</option>
                    <option value="most_slots">Nhiều cảnh nhất</option>
                    <option value="high_bpm">BPM cao nhất</option>
                  </select>
                </div>
              </div>
            </div>

            {/* Quick Use-Cases Preset Bar */}
            <div className="quick-usecase-bar">
              <span style={{ fontSize: 11, color: 'var(--muted)', fontWeight: 650 }}>Tình huống nhanh:</span>
              <button
                type="button"
                className={`glass-btn ${cat === 'all' && maxDuration === 0 && !linkedOnly ? 'glass-btn-active' : ''}`}
                style={{ fontSize: 11, padding: '4px 9px' }}
                onClick={clearFilters}
              >
                Tất cả mẫu
              </button>
              <button
                type="button"
                className={`glass-btn ${maxDuration === 10 && cat === 'beatsync' ? 'glass-btn-active' : ''}`}
                style={{ fontSize: 11, padding: '4px 9px' }}
                onClick={() => {
                  setCat('beatsync');
                  setMaxDuration(10);
                  setLinkedOnly(false);
                  setVisibleLimit(100);
                }}
              >
                TikTok Viral (&le;10s)
              </button>
              <button
                type="button"
                className={`glass-btn ${cat === 'ecommerce' ? 'glass-btn-active' : ''}`}
                style={{ fontSize: 11, padding: '4px 9px' }}
                onClick={() => {
                  setCat('ecommerce');
                  setMaxDuration(0);
                  setLinkedOnly(false);
                  setVisibleLimit(100);
                }}
              >
                Bán hàng &amp; Review
              </button>
              <button
                type="button"
                className={`glass-btn ${cat === 'vlog' ? 'glass-btn-active' : ''}`}
                style={{ fontSize: 11, padding: '4px 9px' }}
                onClick={() => {
                  setCat('vlog');
                  setMaxDuration(0);
                  setLinkedOnly(false);
                  setVisibleLimit(100);
                }}
              >
                Vlog Đời Sống
              </button>
              <button
                type="button"
                className={`glass-btn ${cat === 'slideshow' ? 'glass-btn-active' : ''}`}
                style={{ fontSize: 11, padding: '4px 9px' }}
                onClick={() => {
                  setCat('slideshow');
                  setMaxDuration(0);
                  setLinkedOnly(false);
                  setVisibleLimit(100);
                }}
              >
                Album Ảnh Nhanh
              </button>
              <button
                type="button"
                className={`glass-btn ${cat === 'travel' ? 'glass-btn-active' : ''}`}
                style={{ fontSize: 11, padding: '4px 9px' }}
                onClick={() => {
                  setCat('travel');
                  setMaxDuration(0);
                  setLinkedOnly(false);
                  setVisibleLimit(100);
                }}
              >
                Du lịch &amp; Biển
              </button>
            </div>

            <div className="story-tools">
              <strong>{filteredTemplates.length} mẫu</strong>
              <button className={linkedOnly ? 'glass-btn glass-btn-active':'glass-btn'} aria-pressed={linkedOnly}
                title="Dựa trên số cảnh, tỷ lệ và thời lượng từ CapCut" onClick={()=>setLinkedOnly(!linkedOnly)}>Theo mẫu CapCut</button>
              <select className="glass-select" aria-label="Thời lượng" value={maxDuration} onChange={e=>setMaxDuration(Number(e.target.value))}>
                <option value="0">Mọi thời lượng</option>
                {[5,10,15,30].map(sec=><option key={sec} value={sec}>Tối đa {sec} giây</option>)}
              </select>
              {projectVisualCount > 0 && <button className={fitLibrary ? 'glass-btn glass-btn-active':'glass-btn'}
                aria-pressed={fitLibrary} onClick={()=>setFitLibrary(!fitLibrary)}>Vừa với {projectVisualCount} ảnh / video</button>}
              <button className="glass-btn" onClick={clearFilters}>Xóa bộ lọc</button>
            </div>
            <div className="glass-scroll" style={{ flex: 1, minHeight: 0, overflowY: 'auto', padding: '4px 20px 20px' }}>
              <div className="story-gallery">
              {filteredTemplates.slice(0, visibleLimit).map(tpl => {
                const isFav = favoritePresetIds.includes(tpl.id);
                const open = (edit=false, fill=false) => setTemplateModalPreset(tpl, {
                  initialStage: edit ? 'edit' : 'preview', autoFillProjectMedia: fill, feed: filteredTemplates
                });
                return <article key={tpl.id} className="story-card">
                  <div className="story-cover" onClick={()=>open()} title={tpl.desc}>
                    <TemplateVideoCard template={tpl} height={244} autoPlayOnVisible={!viewingTemplate} showPlayHint={false}/>
                    <span className="story-meta">{tpl.aspectRatio} · {(getTemplateDurationUs(tpl)/US_PER_SEC).toFixed(1)}s</span>
                    <button className="story-star" aria-label={'Yêu thích '+tpl.name} aria-pressed={isFav}
                      onClick={e=>{e.stopPropagation();toggleFavoritePreset(tpl.id);}}>
                      <Star size={15} fill={isFav?'currentColor':'none'}/>
                    </button>
                  </div>
                  <button className="story-name" onClick={()=>open()} title={tpl.name}><Play size={12}/>{tpl.name}</button>
                  <div className="story-caption">{tpl.slots.length} cảnh · {tpl.bpm} BPM · {tpl.categoryLabel}</div>
                  <div className="story-actions">
                    <button className="glass-btn glass-btn-primary" onClick={()=>open(true)}>Dùng mẫu</button>
                    {projectVisualCount>0 && <button className="glass-btn" title="Điền từ thư viện dự án, lặp nếu thiếu" onClick={()=>open(true,true)}>
                      <Zap size={12}/> Tự điền
                    </button>}
                  </div>
                </article>;
              })}
              </div>
              {filteredTemplates.length === 0 && (
                <div style={{ textAlign: 'center', padding: '44px 16px', color: 'var(--muted)', fontSize: 13 }}>
                  Không tìm thấy mẫu nào khớp bộ lọc hiện tại.
                </div>
              )}
              {filteredTemplates.length > visibleLimit && (
                <div style={{ display: 'flex', justifyContent: 'center', marginTop: 16 }}>
                  <button
                    className="glass-btn"
                    style={{ padding: '7px 18px', fontSize: 12, fontWeight: 600 }}
                    onClick={() => setVisibleLimit((v) => v + 36)}
                  >
                    Xem thêm {Math.min(36, filteredTemplates.length - visibleLimit)} mẫu
                  </button>
                </div>
              )}
            </div>
          </div>
        ) : hubTab === 'online' ? (
          <div style={{ display: 'flex', flexDirection: 'column', flex: 1, minHeight: 0 }}>
            <div style={{ flexShrink: 0, padding: '12px 20px', borderBottom: '1px solid var(--line)', display: 'flex', gap: 8, alignItems: 'center', flexWrap: 'wrap' }}>
              <div style={{ position: 'relative', flex: 1, minWidth: 220 }}>
                <Search size={13} style={{ position: 'absolute', left: 10, top: 10, color: 'var(--text-secondary)' }} />
                <input
                  className="glass-input"
                  value={onlineQuery}
                  onChange={(e) => setOnlineQuery(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter') void fetchCapCutOnline(onlineLocale, onlineQuery);
                  }}
                  placeholder="Tìm mẫu CapCut thịnh hành (gõ từ khóa rồi Enter)…"
                  style={{ width: '100%', paddingLeft: 30 }}
                />
              </div>
              <div style={{ display: 'flex', gap: 4 }}>
                <button
                  type="button"
                  className={`glass-btn ${onlineLocale === 'vi-vn' ? 'glass-btn-active' : ''}`}
                  style={{ fontSize: 11, padding: '5px 10px' }}
                  onClick={() => setOnlineLocale('vi-vn')}
                >
                  Việt Nam (vi-vn)
                </button>
                <button
                  type="button"
                  className={`glass-btn ${onlineLocale === 'en' ? 'glass-btn-active' : ''}`}
                  style={{ fontSize: 11, padding: '5px 10px' }}
                  onClick={() => setOnlineLocale('en')}
                >
                  Quốc tế (en)
                </button>
              </div>
              <button
                type="button"
                className="glass-btn"
                disabled={onlineLoading}
                onClick={() => void fetchCapCutOnline(onlineLocale, onlineQuery)}
              >
                <RefreshCw size={12} /> {onlineLoading ? 'Đang tải...' : 'Tìm / Làm mới'}
              </button>
            </div>

            <div className="glass-scroll" style={{ flex: 1, minHeight: 0, overflowY: 'auto', padding: 20 }}>
              {onlineError ? (
                <div style={{ padding: 20, borderRadius: 14, border: '1px solid rgba(248,113,113,0.35)', background: 'rgba(248,113,113,0.08)', textAlign: 'center', fontSize: 12.5 }}>
                  <div style={{ fontWeight: 700, color: '#fca5a5', marginBottom: 4 }}>Không kết nối được CapCut Online</div>
                  <div style={{ color: 'var(--muted)', marginBottom: 10 }}>{onlineError}</div>
                  <button type="button" className="glass-btn" onClick={() => setHubTab('builtin')}>
                    Dùng 100 mẫu ngoại tuyến sẵn có
                  </button>
                </div>
              ) : onlineLoading && onlineItems.length === 0 ? (
                <div style={{ textAlign: 'center', padding: '48px 16px', color: 'var(--muted)', fontSize: 13 }}>
                  Đang tải danh sách mẫu xu hướng từ CapCut…
                </div>
              ) : onlineItems.length === 0 ? (
                <div style={{ textAlign: 'center', padding: '48px 16px', color: 'var(--muted)', fontSize: 13 }}>
                  Không thấy mẫu phù hợp từ khóa. Bấm Làm mới hoặc thử từ khóa khác.
                </div>
              ) : (
                <div className="online-gallery">
                  {onlineItems.map((item) => {
                    const usesText =
                      item.useCount >= 1_000_000
                        ? `${(item.useCount / 1_000_000).toFixed(1)}M dùng`
                        : item.useCount >= 1000
                        ? `${Math.round(item.useCount / 1000)}K dùng`
                        : 'Trending';
                    const isImporting = importingOnlineId === item.id;
                    return (
                      <article key={item.id} className="online-card">
                        <div className="online-cover">
                          {item.coverUrl && (
                            <img
                              src={item.coverUrl}
                              alt={item.title}
                              loading="lazy"
                              style={{ position: 'absolute', inset: 0, width: '100%', height: '100%', objectFit: 'cover' }}
                            />
                          )}
                          <div style={{ position: 'absolute', inset: 0, background: 'linear-gradient(180deg, rgba(0,0,0,0.12) 40%, rgba(0,0,0,0.85) 100%)' }} />
                          <span className="story-meta">{item.aspectRatio} · {item.durationSec}s</span>
                          <div style={{ position: 'relative', zIndex: 1, width: '100%', color: '#fff' }}>
                            <div style={{ fontSize: 12.5, fontWeight: 700, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                              {item.title}
                            </div>
                            <div style={{ fontSize: 10.5, color: 'rgba(226,232,240,0.85)' }}>
                              {item.slotCount} cảnh · {usesText}
                            </div>
                          </div>
                        </div>
                        <button
                          type="button"
                          className="glass-btn glass-btn-primary"
                          style={{ justifyContent: 'center', fontSize: 11.5, padding: '6px 10px' }}
                          disabled={importingOnlineId !== null}
                          onClick={() => void handleUseOnlineCapCutItem(item)}
                        >
                          <Sparkles size={12} /> {isImporting ? 'Đang nạp mẫu...' : 'Dùng mẫu này'}
                        </button>
                      </article>
                    );
                  })}
                </div>
              )}
            </div>
          </div>
        ) : hubTab === 'my_templates' ? (
          <div className="glass-scroll" style={{ flex: 1, minHeight: 0, overflowY: 'auto', padding: 20, display: 'flex', flexDirection: 'column', gap: 16 }}>
            {/* Save Current Timeline Project as Reusable CapCut Template */}
            <div style={{ padding: 14, borderRadius: 14, background: 'var(--raised)', border: '1px solid var(--line2)', display: 'flex', flexDirection: 'column', gap: 10 }}>
              <div>
                <div style={{ fontSize: 13.5, fontWeight: 750, color: 'var(--text)' }}>Lưu Dự Án Hiện Tại Thành Mẫu Tái Sử Dụng</div>
                <div style={{ fontSize: 11.5, color: 'var(--muted)', marginTop: 2 }}>
                  Tự động trích cấu trúc cảnh, chuyển cảnh, VFX, Speed Ramp, lớp chữ và bộ màu 3D LUT từ Timeline hiện tại để dùng lại chỉ với 1 bấm.
                </div>
              </div>
              <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
                <input
                  className="glass-input"
                  value={mySaveName}
                  onChange={(e) => setMySaveName(e.target.value)}
                  placeholder={`Tên mẫu mới (mặc định: ${project?.name || 'Dự án'} — Mẫu)...`}
                  style={{ flex: 1, minWidth: 240 }}
                />
                <input hidden type="file" ref={recipePicker} accept=".tcapcut-template" onChange={e=>{
                  const file=e.target.files?.[0];e.target.value='';if(file) void importRecipe(file);
                }}/>
                <button className="glass-btn" onClick={()=>recipePicker.current?.click()}><Upload size={13}/> Nhập .tcapcut-template</button>
                <button
                  className="glass-btn glass-btn-primary"
                  disabled={!project || !Object.values(project.clips).some(c=>!c.disabled && (c.kind==="video" || c.kind==="image"))}
                  onClick={handleSaveCurrentProjectAsTemplate}
                >
                  <BookmarkPlus size={13} /> Lưu Dự Án Hiện Tại Thành Mẫu
                </button>
              </div>
            </div>

            {myTemplates.length === 0 ? (
              <div
                style={{
                  padding: '44px 20px',
                  borderRadius: 16,
                  border: '1px dashed var(--line2)',
                  textAlign: 'center',
                  color: 'var(--muted)',
                  fontSize: 12.5,
                  lineHeight: 1.6,
                }}
              >
                Chưa có mẫu cá nhân nào. Bấm <strong>Lưu Dự Án Hiện Tại Thành Mẫu</strong> phía trên hoặc mở tab <strong>Tùy Chỉnh</strong> trong bất kỳ mẫu nào rồi bấm <strong>Lưu Vào Kho Mẫu</strong>.
              </div>
            ) : (
              <div
                style={{
                  display: 'grid',
                  gridTemplateColumns: 'repeat(auto-fill, minmax(196px, 1fr))',
                  gap: 12,
                  alignContent: 'start',
                }}
              >
                {myTemplates.map((tpl) => {
                  const totalSec = (getTemplateDurationUs(tpl) / US_PER_SEC).toFixed(1);
                  return (
                    <div
                      key={tpl.id}
                      onClick={() => {
                        setTemplateHubOpen(false);
                        setTemplateModalPreset(tpl, { initialStage: 'edit' });
                      }}
                      style={{
                        position: 'relative',
                        height: 290,
                        borderRadius: 14,
                        overflow: 'hidden',
                        background: '#090b10',
                        border: '1px solid var(--line2)',
                        cursor: 'pointer',
                      }}
                    >
                      <TemplateVideoCard template={tpl} height={290} showPlayHint={false} allowHoverAudio={false} />
                      <div
                        style={{
                          position: 'absolute',
                          top: 8,
                          left: 8,
                          right: 8,
                          display: 'flex',
                          justifyContent: 'space-between',
                          alignItems: 'center',
                          pointerEvents: 'none',
                        }}
                      >
                        <span
                          className="mono"
                          style={{
                            fontSize: 9.5,
                            fontWeight: 700,
                            background: 'rgba(6, 78, 59, 0.85)',
                            border: '1px solid rgba(52, 211, 153, 0.45)',
                            padding: '2px 7px',
                            borderRadius: 6,
                            color: '#6ee7b7',
                          }}
                        >
                          {tpl.aspectRatio} · {totalSec}s
                        </span>
                        <button className="glass-btn" style={{pointerEvents:'auto',marginLeft:'auto',marginRight:5}} title="Xuất .tcapcut-template"
                          onClick={e=>{e.stopPropagation();exportRecipe(tpl);}}><Download size={13}/></button>
                        <button
                          type="button"
                          title="Xóa mẫu này"
                          onClick={async (e) => {
                            e.stopPropagation();
                            if (!window.confirm('Xóa mẫu “'+tpl.name+'” khỏi thư viện?')) return;
                            try {
                              await engineApi.deleteRecipe(tpl.id);
                              deleteCustomTemplate(tpl.id);
                              setMyTemplates(prev=>prev.filter(t=>t.id!==tpl.id));
                            } catch(err) { setErrorMessage(String(err)); }
                          }}
                          style={{
                            pointerEvents: 'auto',
                            background: 'rgba(15, 23, 42, 0.78)',
                            border: '1px solid rgba(255,255,255,0.16)',
                            borderRadius: 7,
                            padding: 4.5,
                            color: '#fda4af',
                            cursor: 'pointer',
                            display: 'inline-flex',
                          }}
                        >
                          <Trash2 size={12} />
                        </button>
                      </div>
                      <div
                        style={{
                          position: 'absolute',
                          left: 0,
                          right: 0,
                          bottom: 0,
                          padding: '36px 10px 10px',
                          background: 'linear-gradient(to top, rgba(4,6,12,0.96) 0%, rgba(4,6,12,0.68) 54%, transparent 100%)',
                          pointerEvents: 'none',
                          display: 'flex',
                          flexDirection: 'column',
                          gap: 4,
                        }}
                      >
                        <div style={{ fontSize: 12.5, fontWeight: 750, color: '#fff', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                          {tpl.name}
                        </div>
                        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', fontSize: 9.5, color: 'rgba(226,232,240,0.85)' }}>
                          <span className="mono">{tpl.slots.length} cảnh · {tpl.bpm} BPM</span>
                          <span style={{ padding: '2px 7px', borderRadius: 999, background: 'rgba(10, 132, 255, 0.9)', color: '#fff', fontWeight: 700 }}>
                            Mở Mẫu
                          </span>
                        </div>
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        ) : (
          <div className="glass-scroll" style={{ flex: 1, overflowY: 'auto', padding: 20, display: 'flex', flexDirection: 'column', gap: 16 }}>
            {/* Import CapCut Web Template URL + Sync Local CapCut Desktop Cache */}
            <div style={{ padding: 14, borderRadius: 14, background: 'var(--raised)', border: '1px solid var(--line2)', display: 'flex', flexDirection: 'column', gap: 10 }}>
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 8 }}>
                <div>
                  <div style={{ fontSize: 13, fontWeight: 700, color: 'var(--accent)' }}>Nhập Link Mẫu CapCut Web &amp; Đồng Bộ Kho CapCut Trên Mac</div>
                  <div style={{ fontSize: 11, color: 'var(--text-secondary)' }}>
                    Link công khai cung cấp số cảnh, thời lượng và tỷ lệ. T-CapCut chia đều thời gian và dùng nhạc, hiệu ứng nội bộ.
                  </div>
                </div>
                <button className="glass-btn" disabled={syncingVault} onClick={() => void handleSyncLocalVault()}>
                  <RefreshCw size={13} /> {syncingVault ? 'Đang đồng bộ...' : 'Đồng Bộ Kho CapCut Máy Mac'}
                </button>
              </div>
              <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
                <input
                  className="glass-input"
                  value={capcutUrlInput}
                  onChange={(e) => setCapcutUrlInput(e.target.value)}
                  placeholder="Dán link mẫu CapCut (https://www.capcut.com/vi-vn/template-detail/...)"
                  style={{ flex: 1, minWidth: 260 }}
                />
                <button
                  className="glass-btn glass-btn-primary"
                  disabled={importingUrl || !capcutUrlInput.trim()}
                  onClick={() => void handleImportCapCutUrl()}
                >
                  <Link2 size={13} /> {importingUrl ? 'Đang phân tích...' : 'Nhập Mẫu Từ Link'}
                </button>
              </div>
              {vaultSyncReport && (
                <div style={{ fontSize: 11, color: 'var(--text-secondary)', display: 'flex', gap: 12, flexWrap: 'wrap' }}>
                  <span>LUT mới trích: <strong>{vaultSyncReport.syncedLutsCount}</strong></span>
                  <span>LUT đã có: <strong>{vaultSyncReport.skippedExistingLuts}</strong></span>
                  <span>Font cục bộ: <strong>{vaultSyncReport.foundLocalFonts}</strong></span>
                  <span>WordArt cục bộ: <strong>{vaultSyncReport.foundLocalWordArts}</strong></span>
                  <span>Dự án cục bộ: <strong>{vaultSyncReport.foundLocalDrafts}</strong></span>
                </div>
              )}
            </div>

            {/* Dropzone for .capcut, .zip, draft_content.json, draft_info.json */}
            <div
              onDragOver={(e) => {
                e.preventDefault();
                setDragOver(true);
              }}
              onDragLeave={() => setDragOver(false)}
              onDrop={async (e) => {
                e.preventDefault();
                setDragOver(false);
                const f = e.dataTransfer.files?.[0];
                if (f) await handleExternalDropOrPick(f);
              }}
              onClick={() => fileInputRef.current?.click()}
              style={{
                padding: 24,
                borderRadius: 16,
                border: dragOver ? '2px dashed #22d3ee' : '1.5px dashed rgba(255,255,255,0.2)',
                background: dragOver ? 'rgba(34,211,238,0.1)' : 'rgba(255,255,255,0.03)',
                textAlign: 'center',
                cursor: 'pointer',
              }}
            >
              <Upload size={26} color="#22d3ee" style={{ margin: '0 auto 8px' }} />
              <div style={{ fontSize: 13.5, fontWeight: 700 }}>Kéo thả hoặc bấm để mở Mẫu CapCut / Dự án Ngoài</div>
              <div style={{ fontSize: 11.5, color: 'var(--text-secondary)', marginTop: 4 }}>
                Hỗ trợ `.capcut`, `draft_content.json`, `draft_info.json`, `.zip`, `.tcapcut-tpl`, `.fcpxml`, `.otio`, Shotstack / OpenCut / Remotion `.json`
              </div>
              <input
                ref={fileInputRef}
                type="file"
                accept=".capcut,.tcapcut-tpl,.json,.fcpxml,.xml,.otio,.zip,.lottie"
                style={{ display: 'none' }}
                onChange={async (e) => {
                  const f = e.target.files?.[0];
                  if (f) await handleExternalDropOrPick(f);
                  e.target.value = '';
                }}
              />
            </div>

            {/* Scanner on Mac */}
            <div style={{ padding: 14, borderRadius: 14, background: 'var(--raised)', border: '1px solid var(--line2)', display: 'flex', flexDirection: 'column', gap: 10 }}>
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 8 }}>
                <div>
                  <div style={{ fontSize: 13, fontWeight: 700, color: 'var(--cyan)' }}>Quét Dự Án CapCut / JianYing Cài Trên Máy Mac</div>
                  <div style={{ fontSize: 11, color: 'var(--text-secondary)' }}>
                    Tự động kiểm tra `~/Movies/CapCut/...`, App Store Container (`com.lemon.lvoverseas`) và JianYing Pro.
                  </div>
                </div>
                <button className="glass-btn glass-btn-primary" disabled={scanning} onClick={() => void runScan(customDir || undefined)}>
                  <FolderSearch size={13} /> {scanning ? 'Đang quét...' : 'Quét Dự Án CapCut Ngay'}
                </button>
              </div>

              <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
                <input
                  className="glass-input"
                  value={customDir}
                  onChange={(e) => setCustomDir(e.target.value)}
                  placeholder="Hoặc dán thư mục dự án CapCut khác (ví dụ ~/Movies/CapCut/User Data/Projects/com.lveditor.draft)"
                  style={{ flex: 1, minWidth: 260 }}
                />
                <button className="glass-btn" disabled={scanning} onClick={() => void runScan(customDir)}>
                  Quét Thư Mục Này
                </button>
              </div>

              <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
                <input
                  className="glass-input"
                  value={directFilePath}
                  onChange={(e) => setDirectFilePath(e.target.value)}
                  placeholder="Hoặc dán đường dẫn trực tiếp tới file draft_content.json / draft_info.json"
                  style={{ flex: 1, minWidth: 260 }}
                />
                <button
                  className="glass-btn"
                  disabled={!directFilePath.trim()}
                  onClick={() => void importLocalCapCutDraft(directFilePath.trim())}
                >
                  Mở File Này →
                </button>
              </div>

              {localDrafts.length > 0 && (
                <div style={{ display: 'flex', flexDirection: 'column', gap: 6, maxHeight: 200, overflowY: 'auto', marginTop: 4 }}>
                  {localDrafts.map((d) => (
                    <div
                      key={d.draftPath}
                      style={{
                        padding: '8px 12px',
                        borderRadius: 10,
                        background: 'var(--raised)',
                        border: '1px solid var(--line)',
                        display: 'flex',
                        justifyContent: 'space-between',
                        alignItems: 'center',
                        gap: 10,
                      }}
                    >
                      <div style={{ minWidth: 0 }}>
                        <div style={{ fontSize: 12, fontWeight: 700 }}>
                          [{d.source ?? 'CapCut'}] {d.name} {typeof d.clipCount === 'number' ? `· ${d.clipCount} segments` : ''}
                        </div>
                        <div className="mono" style={{ fontSize: 10, color: 'var(--text-secondary)', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                          {d.draftPath}
                        </div>
                      </div>
                      <button className="glass-btn glass-btn-primary" style={{ flexShrink: 0 }} onClick={() => void importLocalCapCutDraft(d.draftPath)}>
                        Mở Sang T-CapCut →
                      </button>
                    </div>
                  ))}
                </div>
              )}
            </div>

            {/* Export Shareable / CapCut */}
            <div style={{ padding: 14, borderRadius: 14, background: 'var(--raised)', border: '1px solid var(--line2)', display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 10 }}>
              <div>
                <div style={{ fontSize: 13, fontWeight: 700 }}>Lưu Dự Án Hiện Tại Thành Mẫu Dùng Lại / Chia Sẻ</div>
                <div style={{ fontSize: 11, color: 'var(--text-secondary)' }}>Đóng gói thành file `.tcapcut-tpl` hoặc xuất ngược về CapCut `draft_content.json`.</div>
              </div>
              <div style={{ display: 'flex', gap: 8 }}>
                <button className="glass-btn" onClick={() => void handleExportCapCutJson()}>
                  <FileJson size={13} color="#fbbf24" /> Xuất CapCut JSON
                </button>
                <button className="glass-btn glass-btn-primary" onClick={() => void exportCurrentAsTemplatePack()}>
                  <Download size={13} /> Lưu Gói `.tcapcut-tpl`
                </button>
              </div>
            </div>
          </div>
        )}
      </div>
    </div>
  );
};
