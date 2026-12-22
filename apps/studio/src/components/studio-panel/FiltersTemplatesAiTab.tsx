import { matchesTemplate } from '../../engine/templateWorkflow';
import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  AudioWaveform,
  CheckCircle2,
  Download,
  FileJson,
  Flame,
  Layers,
  LayoutTemplate,
  Music,
  PackagePlus,
  Scissors,
  Sparkles,
  Subtitles,
  Trash2,
  Upload,
  UserCheck,
  Wand2,
} from 'lucide-react';
import { US_PER_SEC, type Clip, type MediaAsset } from '@t-capcut/schema';
import { engineApi } from '../../engine/api';
import { useLazyLutsCatalog, useLazyTemplatesCatalog } from '../../engine/lazyCatalogs';
import { useEditorStore } from '../../store/useEditorStore';
import { BakedThumb } from '../BakedThumb';
import { TemplateVideoCard } from '../TemplateVideoCard';
import {
  FavoriteButton,
  VaultSourceFilter,
  catPillStyle,
  matchesPresetSearch,
  matchesVaultSource,
} from './StudioPanelShared';

interface FiltersTemplatesAiProps {
  mode: 'luts' | 'templates' | 'ai';
  activeAsset: MediaAsset | null;
  selectedClip: Clip | null;
  q: string;
  onlyFavorites: boolean;
  vaultSource: 'all' | 'capcut' | 'studio';
  setVaultSource: (v: 'all' | 'capcut' | 'studio') => void;
  visibleLimit: number;
  setVisibleLimit: React.Dispatch<React.SetStateAction<number>>;
}

export const FiltersTemplatesAiTab: React.FC<FiltersTemplatesAiProps> = ({
  mode,
  activeAsset,
  selectedClip,
  q,
  onlyFavorites,
  vaultSource,
  setVaultSource,
  visibleLimit,
  setVisibleLimit,
}) => {
  const lutInputRef = useRef<HTMLInputElement | null>(null);
  const packInputRef = useRef<HTMLInputElement | null>(null);
  const univTplInputRef = useRef<HTMLInputElement | null>(null);

  const [lutCat, setLutCat] = useState<string>('all');
  const [tplCat, setTplCat] = useState<string>('all');
  const [tplRatio, setTplRatio] = useState<'all' | '9:16' | '16:9' | '1:1'>('all');
  const [tplToolsOpen, setTplToolsOpen] = useState<'none' | 'custom' | 'import'>('none');
  const [customTplName, setCustomTplName] = useState('');
  const [localCapCutDrafts, setLocalCapCutDrafts] = useState<Array<{ name: string; draftPath: string; modifiedAt: number }>>([]);
  const [ttsText, setTtsText] = useState('');
  const [ttsLang, setTtsLang] = useState<'vi' | 'en'>('vi');

  const lutsBundle = useLazyLutsCatalog(mode === 'luts');
  const tplsBundle = useLazyTemplatesCatalog(mode === 'templates');

  const project = useEditorStore((s) => s.project);
  const selectedClipId = useEditorStore((s) => s.selectedClipId);
  const health = useEditorStore((s) => s.health);
  const favoritePresetIds = useEditorStore((s) => s.favoritePresetIds);
  const loadedLuts = useEditorStore((s) => s.loadedLuts);
  const objectSegmentMode = useEditorStore((s) => s.objectSegmentMode);
  const customTemplates = useEditorStore((s) => s.customTemplates);

  const toggleFavoritePreset = useEditorStore((s) => s.toggleFavoritePreset);
  const applyBuiltinLut = useEditorStore((s) => s.applyBuiltinLut);
  const importLocalPresetPack = useEditorStore((s) => s.importLocalPresetPack);
  const registerLut = useEditorStore((s) => s.registerLut);
  const commitProject = useEditorStore((s) => s.commitProject);
  const setStatusMessage = useEditorStore((s) => s.setStatusMessage);
  const setErrorMessage = useEditorStore((s) => s.setErrorMessage);
  const setHoverPreview = useEditorStore((s) => s.setHoverPreview);
  const setTemplateModalPreset = useEditorStore((s) => s.setTemplateModalPreset);
  const setTemplateHubOpen = useEditorStore((s) => s.setTemplateHubOpen);
  const loadCustomTemplates = useEditorStore((s) => s.loadCustomTemplates);
  const saveCustomTemplate = useEditorStore((s) => s.saveCustomTemplate);
  const deleteCustomTemplate = useEditorStore((s) => s.deleteCustomTemplate);
  const applyCustomTemplate = useEditorStore((s) => s.applyCustomTemplate);
  const importUniversalTemplateFile = useEditorStore((s) => s.importUniversalTemplateFile);
  const importLocalCapCutDraft = useEditorStore((s) => s.importLocalCapCutDraft);
  const exportCurrentAsTemplatePack = useEditorStore((s) => s.exportCurrentAsTemplatePack);
  const downloadWhisperModel = useEditorStore((s) => s.downloadWhisperModel);
  const runAiTask = useEditorStore((s) => s.runAiTask);
  const removeSilencesFromClip = useEditorStore((s) => s.removeSilencesFromClip);
  const generateCaptionsFromTranscript = useEditorStore((s) => s.generateCaptionsFromTranscript);
  const deleteTranscriptSegmentFromVideo = useEditorStore((s) => s.deleteTranscriptSegmentFromVideo);
  const setPlayheadUs = useEditorStore((s) => s.setPlayheadUs);
  const setObjectSegmentMode = useEditorStore((s) => s.setObjectSegmentMode);
  const generateAiVoiceover = useEditorStore((s) => s.generateAiVoiceover);
  const setViralClipperOpen = useEditorStore((s) => s.setViralClipperOpen);
  const setBatchFactoryOpen = useEditorStore((s) => s.setBatchFactoryOpen);
  const setAiMediaBridgeOpen = useEditorStore((s) => s.setAiMediaBridgeOpen);

  useEffect(() => {
    if (mode === 'templates') void loadCustomTemplates();
  }, [mode, loadCustomTemplates]);

  const filteredLuts = useMemo(() => {
    if (!lutsBundle) return [];
    return lutsBundle.catalog.filter(
      (l) =>
        matchesVaultSource(l.id, vaultSource) &&
        (lutCat === 'all' || l.category === lutCat) &&
        matchesPresetSearch(l.id, l.title, `${l.desc} ${l.categoryLabel}`, q, onlyFavorites, favoritePresetIds)
    );
  }, [lutsBundle, lutCat, q, onlyFavorites, favoritePresetIds, vaultSource]);

  const filteredTpls = useMemo(() => {
    if (!tplsBundle) return [];
    return tplsBundle.catalog.filter(
      (t) =>
        (tplCat === 'all' || t.category === tplCat) &&
        (tplRatio === 'all' || t.aspectRatio === tplRatio) &&
        (!onlyFavorites || favoritePresetIds.includes(t.id)) && matchesTemplate(t,q)
    );
  }, [tplsBundle, tplCat, tplRatio, q, onlyFavorites, favoritePresetIds]);

  const handleImportPackFiles = async (files: FileList | null) => {
    if (!files || files.length === 0) return;
    const luts: Array<{ filename: string; content: string }> = [];
    const audioFiles: Array<{ filename: string; base64: string }> = [];
    for (const file of Array.from(files)) {
      if (file.name.toLowerCase().endsWith('.cube')) {
        luts.push({ filename: file.name, content: await file.text() });
      } else if (/\.(m4a|mp3|wav)$/i.test(file.name)) {
        const buf = await file.arrayBuffer();
        const bytes = new Uint8Array(buf);
        let bin = '';
        for (let i = 0; i < bytes.length; i++) bin += String.fromCharCode(bytes[i]!);
        audioFiles.push({ filename: file.name, base64: btoa(bin) });
      }
    }
    if (luts.length === 0 && audioFiles.length === 0) {
      setErrorMessage('Hãy chọn các file .cube (LUT) hoặc .m4a/.mp3/.wav (Audio)');
      return;
    }
    await importLocalPresetPack({ packName: `Pack (${luts.length + audioFiles.length} items)`, luts, audioFiles });
  };

  if (mode === 'luts') {
    if (!lutsBundle) {
      return <div style={{ padding: 18, textAlign: 'center', fontSize: 11.5, color: 'var(--text-secondary)' }}>Đang tải kho 3D LUT màu điện ảnh...</div>;
    }
    return (
      <>
        <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 6 }}>
          <button className="glass-btn glass-btn-primary" style={{ fontSize: 11 }} onClick={() => lutInputRef.current?.click()}>
            <Upload size={12} /> Nạp .cube LUT
          </button>
          <button className="glass-btn" style={{ fontSize: 11 }} onClick={() => packInputRef.current?.click()}>
            <PackagePlus size={12} color="#a78bfa" /> Nhập Local Pack
          </button>
        </div>
        <input
          ref={packInputRef}
          type="file"
          multiple
          accept=".cube,.m4a,.mp3,.wav"
          style={{ display: 'none' }}
          onChange={async (e) => {
            await handleImportPackFiles(e.target.files);
            e.target.value = '';
          }}
        />
        <input
          ref={lutInputRef}
          type="file"
          accept=".cube"
          style={{ display: 'none' }}
          onChange={async (e) => {
            const file = e.target.files?.[0];
            if (!file || !project) return;
            try {
              const content = await file.text();
              const uploaded = await engineApi.uploadLut(content);
              registerLut({
                id: uploaded.id,
                title: uploaded.title,
                size: uploaded.size,
                data: new Float32Array(uploaded.data),
              });
              const next = JSON.parse(JSON.stringify(project)) as typeof project;
              next.luts = next.luts ?? {};
              next.luts[uploaded.id] = { id: uploaded.id, title: uploaded.title, size: uploaded.size, filePath: uploaded.filePath };
              if (selectedClipId && next.clips[selectedClipId]) {
                next.clips[selectedClipId].colorGrade.lutId = uploaded.id;
                next.clips[selectedClipId].colorGrade.lutName = uploaded.title;
                next.clips[selectedClipId].colorGrade.lutIntensity = 0.85;
              }
              await commitProject(`Nạp 3D LUT ${uploaded.title}`, next);
              setStatusMessage(`Đã lưu 3D LUT: ${uploaded.title} (${uploaded.size}³)`);
            } catch (err) {
              setErrorMessage(`Lỗi nạp LUT: ${err instanceof Error ? err.message : String(err)}`);
            }
            e.target.value = '';
          }}
        />

        <VaultSourceFilter
          vaultSource={vaultSource}
          onChange={(sid) => {
            setVaultSource(sid);
            setVisibleLimit(48);
          }}
        />
        <div style={{ display: 'flex', gap: 4, flexWrap: 'wrap' }}>
          {lutsBundle.categories.map((c) => (
            <button key={c.id} style={catPillStyle(lutCat === c.id)} onClick={() => { setLutCat(c.id); setVisibleLimit(48); }}>
              {c.label}
            </button>
          ))}
        </div>

        <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 8 }}>
          {filteredLuts.slice(0, visibleLimit).map((lut) => {
            const isActive = selectedClip?.colorGrade.lutId === lut.id;
            return (
              <div
                key={lut.id}
                onClick={() => void applyBuiltinLut(lut)}
                onMouseEnter={() => {
                  if (!loadedLuts[lut.id]) {
                    void engineApi
                      .getBuiltinLut(lut.id)
                      .then((d) => {
                        registerLut({ id: d.id, title: d.title, size: d.size, data: new Float32Array(d.data) });
                        setHoverPreview({ kind: 'lut', id: lut.id, name: lut.title });
                      })
                      .catch(() => {});
                  } else {
                    setHoverPreview({ kind: 'lut', id: lut.id, name: lut.title });
                  }
                }}
                onMouseLeave={() => setHoverPreview(null)}
                style={{
                  borderRadius: 12,
                  overflow: 'hidden',
                  background: isActive ? 'var(--cyan-s)' : 'var(--raised)',
                  border: isActive ? '1.5px solid var(--cyan)' : '1px solid var(--line)',
                  cursor: 'pointer',
                  display: 'flex',
                  flexDirection: 'column',
                }}
              >
                <div style={{ position: 'relative' }}>
                  <BakedThumb kind="lut" preset={lut} height={58} />
                  <div
                    style={{
                      position: 'absolute',
                      top: 5,
                      left: 6,
                      right: 6,
                      display: 'flex',
                      justifyContent: 'space-between',
                      alignItems: 'center',
                    }}
                  >
                    <span className="mono" style={{ fontSize: 9, fontWeight: 700, background: lut.id.startsWith('lut_cc_') ? 'var(--accent)' : 'rgba(0,0,0,0.64)', color: '#fff', padding: '1px 5px', borderRadius: 4 }}>
                      {lut.id.startsWith('lut_cc_') ? 'CAPCUT LUT' : '17³ CUBE'}
                    </span>
                    <FavoriteButton id={lut.id} favoritePresetIds={favoritePresetIds} onToggle={toggleFavoritePreset} />
                  </div>
                </div>
                <div style={{ padding: 8 }}>
                  <div style={{ fontSize: 11.5, fontWeight: 700 }}>{lut.title}</div>
                  <div style={{ fontSize: 9.5, color: 'var(--text-secondary)', marginTop: 2 }}>{lut.desc}</div>
                </div>
              </div>
            );
          })}
        </div>
        {filteredLuts.length > visibleLimit && (
          <button className="glass-btn" style={{ justifyContent: 'center', fontSize: 11 }} onClick={() => setVisibleLimit((v) => v + 48)}>
            Xem thêm bộ lọc (+48 · còn {filteredLuts.length - visibleLimit})
          </button>
        )}
      </>
    );
  }

  if (mode === 'templates') {
    if (!tplsBundle) {
      return <div style={{ padding: 18, textAlign: 'center', fontSize: 11.5, color: 'var(--text-secondary)' }}>Đang tải kho mẫu Video CapCut...</div>;
    }
    return (
      <>
        <button
          className="glass-btn glass-btn-primary"
          style={{ justifyContent: 'center', padding: '8px 10px', fontWeight: 700, flexShrink: 0 }}
          onClick={() => setTemplateHubOpen(true)}
        >
          <LayoutTemplate size={14} /> Mở Kho Mẫu ({tplsBundle.catalog.length} Mẫu &amp; CapCut)
        </button>

        {/* Compact collapsible utility bar so 2-column visual posters appear immediately above the fold */}
        <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 5, flexShrink: 0 }}>
          <button
            className={`glass-btn ${tplToolsOpen === 'custom' ? 'glass-btn-active' : ''}`}
            style={{ fontSize: 10.5, justifyContent: 'center', padding: '5px 6px' }}
            onClick={() => setTplToolsOpen((v) => (v === 'custom' ? 'none' : 'custom'))}
          >
            <Download size={11} color="#34d399" /> Mẫu Riêng ({customTemplates.length})
          </button>
          <button
            className={`glass-btn ${tplToolsOpen === 'import' ? 'glass-btn-active' : ''}`}
            style={{ fontSize: 10.5, justifyContent: 'center', padding: '5px 6px' }}
            onClick={() => setTplToolsOpen((v) => (v === 'import' ? 'none' : 'import'))}
          >
            <Upload size={11} color="#22d3ee" /> Nhập CapCut
          </button>
        </div>

        {tplToolsOpen === 'custom' && (
          <div className="v7-card" style={{ padding: 8, display: 'flex', flexDirection: 'column', gap: 6, flexShrink: 0 }}>
            <div style={{ display: 'flex', gap: 5 }}>
              <input
                className="glass-input"
                style={{ padding: '4px 8px', fontSize: 11 }}
                placeholder="Tên mẫu riêng..."
                value={customTplName}
                onChange={(e) => setCustomTplName(e.target.value)}
              />
              <button
                className="glass-btn"
                style={{ fontSize: 10.5 }}
                onClick={() => {
                  const nm = customTplName.trim() || `${project?.name || 'Dự án'} (Mẫu)`;
                  void saveCustomTemplate(nm);
                  setCustomTplName('');
                }}
              >
                Lưu
              </button>
            </div>
            {customTemplates.length > 0 && (
              <div style={{ display: 'flex', flexDirection: 'column', gap: 4, maxHeight: 110, overflowY: 'auto' }}>
                {customTemplates.map((ct) => (
                  <div key={ct.id} style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 6, fontSize: 11 }}>
                    <button className="glass-btn" style={{ flex: 1, justifyContent: 'space-between', fontSize: 10.5, padding: '3px 7px' }} onClick={() => void applyCustomTemplate(ct)}>
                      <span style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{ct.name}</span>
                      <span className="mono" style={{ color: 'var(--muted)', fontSize: 9.5 }}>{ct.aspectRatio}</span>
                    </button>
                    <button className="glass-btn" style={{ padding: '3px 5px' }} onClick={() => void deleteCustomTemplate(ct.id)} title="Xóa mẫu riêng">
                      <Trash2 size={11} />
                    </button>
                  </div>
                ))}
              </div>
            )}
          </div>
        )}

        {tplToolsOpen === 'import' && (
          <div style={{ padding: 8, borderRadius: 12, background: 'var(--raised)', border: '1px solid var(--line2)', display: 'flex', flexDirection: 'column', gap: 6, flexShrink: 0 }}>
            <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 5 }}>
              <button className="glass-btn" style={{ fontSize: 10.5 }} onClick={() => univTplInputRef.current?.click()} title="Nhập .capcut, draft_content.json, .fcpxml, .otio, .tcapcut-tpl">
                <Upload size={11} /> Nhập File
              </button>
              <button className="glass-btn" style={{ fontSize: 10.5 }} onClick={() => void exportCurrentAsTemplatePack()} title="Đóng gói dự án hiện tại thành gói .tcapcut-tpl">
                <Download size={11} color="#34d399" /> Xuất .tcapcut
              </button>
            </div>
            <button
              className="glass-btn"
              style={{ fontSize: 10.5 }}
              onClick={async () => {
                const res = await engineApi.scanLocalCapCutDrafts();
                setLocalCapCutDrafts(res.drafts);
                if (res.drafts.length === 0) setStatusMessage('Không thấy thư mục dự án CapCut cục bộ trên máy này.');
              }}
            >
              <FileJson size={11} color="#a78bfa" /> Quét Dự Án CapCut Trên Mac
            </button>
            {localCapCutDrafts.length > 0 && (
              <div style={{ display: 'flex', flexDirection: 'column', gap: 4, maxHeight: 110, overflowY: 'auto' }}>
                {localCapCutDrafts.slice(0, 6).map((d) => (
                  <button key={d.draftPath} className="glass-btn" style={{ fontSize: 10, justifyContent: 'space-between' }} onClick={() => void importLocalCapCutDraft(d.draftPath)}>
                    <span>{d.name}</span>
                    <span style={{ color: 'var(--cyan)' }}>Mở →</span>
                  </button>
                ))}
              </div>
            )}
          </div>
        )}

        <input
          ref={univTplInputRef}
          type="file"
          accept=".capcut,.tcapcut-tpl,.json,.fcpxml,.xml,.otio,.zip,.lottie"
          style={{ display: 'none' }}
          onChange={async (e) => {
            const f = e.target.files?.[0];
            if (f) await importUniversalTemplateFile(f);
            e.target.value = '';
          }}
        />

        {/* Single-row horizontal category strip + quick aspect-ratio pills */}
        <div
          className="glass-scroll"
          style={{
            display: 'flex',
            gap: 4,
            flexWrap: 'nowrap',
            overflowX: 'auto',
            paddingBottom: 4,
            paddingRight: 10,
            flexShrink: 0,
          }}
        >
          {tplsBundle.categories.map((c) => (
            <button
              key={c.id}
              style={{ ...catPillStyle(tplCat === c.id), flexShrink: 0, whiteSpace: 'nowrap' }}
              onClick={() => {
                setTplCat(c.id);
                setVisibleLimit(60);
              }}
            >
              {c.label}
            </button>
          ))}
        </div>

        <div style={{ display: 'flex', alignItems: 'center', gap: 4, flexShrink: 0 }}>
          {(['all', '9:16', '16:9', '1:1'] as const).map((r) => (
            <button
              key={r}
              style={{ ...catPillStyle(tplRatio === r), fontSize: 10, padding: '2.5px 8px' }}
              onClick={() => {
                setTplRatio(r);
                setVisibleLimit(60);
              }}
            >
              {r === 'all' ? 'Mọi tỉ lệ' : r}
            </button>
          ))}
          <span className="mono" style={{ marginLeft: 'auto', fontSize: 10, color: 'var(--muted)' }}>
            {filteredTpls.length} mẫu
          </span>
        </div>

        <div style={{ display: 'grid', gridTemplateColumns: 'minmax(0, 1fr) minmax(0, 1fr)', gap: 8, minWidth: 0 }}>
          {filteredTpls.slice(0, visibleLimit).map((tpl) => {
            const mainSlots = tpl.slots.filter((sl) => sl.trackRole !== 'overlay');
            const totalSec = (
              (mainSlots.length > 0 ? mainSlots : tpl.slots).reduce((s, sl) => s + sl.durationUs, 0) / US_PER_SEC
            ).toFixed(1);
            return (
              <div
                key={tpl.id}
                onClick={() => setTemplateModalPreset(tpl)}
                style={{
                  minWidth: 0,
                  borderRadius: 12,
                  overflow: 'hidden',
                  background: '#090b10',
                  border: '1px solid var(--line2)',
                  cursor: 'pointer',
                  position: 'relative',
                  display: 'flex',
                  flexDirection: 'column',
                }}
                title={`${tpl.name} — ${tpl.desc}`}
              >
                <div style={{ position: 'relative', height: 218, overflow: 'hidden' }}>
                  <TemplateVideoCard
                    template={tpl}
                    height={218}
                    autoPlayOnVisible
                    showPlayHint={false}
                  />
                  <div
                    style={{
                      position: 'absolute',
                      top: 6,
                      left: 6,
                      right: 6,
                      display: 'flex',
                      alignItems: 'center',
                      justifyContent: 'space-between',
                      pointerEvents: 'none',
                    }}
                  >
                    <span
                      className="mono"
                      style={{
                        fontSize: 9,
                        fontWeight: 700,
                        background: 'rgba(8, 10, 16, 0.72)',
                        backdropFilter: 'blur(6px)',
                        border: '1px solid rgba(255,255,255,0.12)',
                        color: '#fff',
                        padding: '1.5px 5.5px',
                        borderRadius: 5,
                      }}
                    >
                      {tpl.aspectRatio} · {totalSec}s
                    </span>
                    <div style={{ pointerEvents: 'auto' }}>
                      <FavoriteButton id={tpl.id} favoritePresetIds={favoritePresetIds} onToggle={toggleFavoritePreset} />
                    </div>
                  </div>
                  <div
                    style={{
                      position: 'absolute',
                      left: 0,
                      right: 0,
                      bottom: 0,
                      padding: '28px 8px 7px',
                      background: 'linear-gradient(to top, rgba(4,6,12,0.94) 0%, rgba(4,6,12,0.52) 60%, transparent 100%)',
                      pointerEvents: 'none',
                    }}
                  >
                    <div
                      style={{
                        fontSize: 11,
                        fontWeight: 700,
                        color: '#fff',
                        lineHeight: 1.25,
                        display: '-webkit-box',
                        WebkitLineClamp: 2,
                        WebkitBoxOrient: 'vertical',
                        overflow: 'hidden',
                        textShadow: '0 1px 4px rgba(0,0,0,0.85)',
                      }}
                    >
                      {tpl.name}
                    </div>
                    <div
                      className="mono"
                      style={{
                        fontSize: 9,
                        color: 'rgba(226, 232, 240, 0.8)',
                        marginTop: 2,
                        overflow: 'hidden',
                        textOverflow: 'ellipsis',
                        whiteSpace: 'nowrap',
                      }}
                    >
                      {tpl.slots.length} cảnh · {tpl.bpm} BPM
                    </div>
                  </div>
                </div>
              </div>
            );
          })}
        </div>
        {filteredTpls.length > visibleLimit && (
          <button className="glass-btn" style={{ justifyContent: 'center', fontSize: 11 }} onClick={() => setVisibleLimit((v) => v + 48)}>
            Xem thêm mẫu (+48 · còn {filteredTpls.length - visibleLimit})
          </button>
        )}
      </>
    );
  }

  return (
    <>
      <div style={{ padding: 10, borderRadius: 12, background: 'var(--indigo-s)', border: '1px solid var(--indigo)', display: 'flex', flexDirection: 'column', gap: 6 }}>
        <div style={{ fontSize: 11.5, fontWeight: 700, color: 'var(--indigo)', display: 'flex', alignItems: 'center', gap: 5 }}>
          <Sparkles size={13} /> AI Workflow v12.1 (OpusClip + Runway + Factory)
        </div>
        <button className="glass-btn glass-btn-primary" style={{ fontSize: 11, justifyContent: 'flex-start' }} onClick={() => setViralClipperOpen(true)}>
          <Flame size={13} color="#fbbf24" /> Long-to-Shorts Viral Clipper 9:16
        </button>
        <button className="glass-btn" style={{ fontSize: 11, justifyContent: 'flex-start' }} onClick={() => setBatchFactoryOpen(true)}>
          <Layers size={13} color="#34d399" /> Batch Factory (Sản Xuất Hàng Loạt CSV/JSON)
        </button>
        <button className="glass-btn" style={{ fontSize: 11, justifyContent: 'flex-start' }} onClick={() => setAiMediaBridgeOpen(true)}>
          <Wand2 size={13} color="#c084fc" /> Generative B-Roll (Veo / Kling / ComfyUI)
        </button>
      </div>

      <div style={{ padding: 10, borderRadius: 12, background: 'rgba(34, 211, 238, 0.08)', border: '1px solid rgba(34,211,238,0.28)', fontSize: 11, display: 'flex', flexDirection: 'column', gap: 5 }}>
        <div style={{ fontWeight: 600, color: 'var(--cyan)', display: 'flex', alignItems: 'center', gap: 5 }}>
          <CheckCircle2 size={13} /> System &amp; AI Dependency Doctor
        </div>
        <div>FFmpeg/FFprobe: {health?.ai.ffmpegAvailable ? 'Sẵn sàng (VideoToolbox)' : 'Thiếu FFmpeg (brew install ffmpeg)'}</div>
        <div>Apple Vision/Metal: {health?.ai.visionAvailable ? 'Sẵn sàng (Offline)' : 'Chưa biên dịch'}</div>
        <div>Apple Speech On-Device: {health?.ai.appleSpeechAvailable ? 'Sẵn sàng' : 'Chưa bật'}</div>
        <div>Whisper ASR: {health?.ai.whisperModelPath ? `Sẵn sàng (${health.ai.whisperModelPath.split('/').pop()})` : 'Chưa tải model'}</div>
        <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 5, marginTop: 2 }}>
          <button className="glass-btn glass-btn-primary" style={{ fontSize: 10 }} onClick={() => void downloadWhisperModel('large-v3-turbo-q5_0', true)}>
            <Download size={11} /> Turbo VI + CoreML
          </button>
          <button className="glass-btn" style={{ fontSize: 10 }} onClick={() => void downloadWhisperModel('tiny', false)}>
            <Download size={11} /> Tiny (75MB)
          </button>
        </div>
      </div>

      {!activeAsset ? (
        <div style={{ fontSize: 12, color: 'var(--text-secondary)' }}>Hãy nhập ít nhất 1 video ở tab Media để chạy AI.</div>
      ) : (
        <>
          <div style={{ fontSize: 11, color: 'var(--text-secondary)' }}>
            Đang phân tích: <strong style={{ color: 'var(--text)' }}>{activeAsset.name}</strong>
          </div>

          <button className="glass-btn" onClick={() => void runAiTask(activeAsset.id, 'matting')}>
            <UserCheck size={13} color="#22d3ee" /> Apple Vision Person Matting (Tách Nền)
          </button>
          <button
            className={`glass-btn ${objectSegmentMode ? 'glass-btn-active' : ''}`}
            onClick={() => {
              setObjectSegmentMode(!objectSegmentMode);
              if (!objectSegmentMode) setStatusMessage('Bấm trực tiếp vào vật thể trên Video Player để tách nền!');
            }}
          >
            <Sparkles size={13} color="#38bdf8" /> {objectSegmentMode ? 'Đang chờ Click lên Vật Thể...' : 'Click-to-Segment Vật Thể (SAM / Vision)'}
          </button>
          <button className="glass-btn" onClick={() => void runAiTask(activeAsset.id, 'face-track')}>
            <Wand2 size={13} color="#a78bfa" /> Auto-Reframe 9:16 (Bám Khuôn Mặt)
          </button>
          <button className="glass-btn" onClick={() => void runAiTask(activeAsset.id, 'highlights')}>
            <Sparkles size={13} color="#fb7185" /> AI Auto-Highlight Viral 9:16
          </button>
          <button className="glass-btn" onClick={() => void runAiTask(activeAsset.id, 'beats')}>
            <AudioWaveform size={13} color="#fbbf24" /> Auto Beat Markers (Nhịp Nhạc)
          </button>
          <button className="glass-btn" onClick={() => void runAiTask(activeAsset.id, 'scenes')}>
            <Scissors size={13} color="#34d399" /> Scene Edit Detection (Dò Cảnh)
          </button>
          <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 5 }}>
            <button className="glass-btn" style={{ fontSize: 10.5 }} onClick={() => void runAiTask(activeAsset.id, 'stabilize')}>
              Chống rung 2D
            </button>
            <button className="glass-btn" style={{ fontSize: 10.5 }} onClick={() => void runAiTask(activeAsset.id, 'upscale')}>
              Upscale 2× Crisp
            </button>
          </div>
          <button className="glass-btn" onClick={() => void runAiTask(activeAsset.id, 'stem-separate')}>
            <Music size={13} color="#34d399" /> Tách Vocals &amp; Nhạc Nền (AI Stems)
          </button>
          <button className="glass-btn" disabled={!selectedClip} onClick={() => selectedClip && void removeSilencesFromClip(selectedClip.id)}>
            <Scissors size={13} color="#fb7185" /> 1-Click Cắt Khoảng Lặng Clip Đang Chọn
          </button>
          <button className="glass-btn" onClick={() => void runAiTask(activeAsset.id, 'remove-fillers')}>
            <Scissors size={13} color="#f59e0b" /> Xóa Từ Thừa ("ờ, à, ừm")
          </button>
          <button className="glass-btn glass-btn-primary" onClick={() => void runAiTask(activeAsset.id, 'transcribe')}>
            <Subtitles size={13} /> Tạo Transcript Rough-Cut
          </button>

          <div style={{ padding: 9, borderRadius: 12, background: 'var(--raised)', border: '1px solid var(--line2)', display: 'flex', flexDirection: 'column', gap: 6 }}>
            <div style={{ fontSize: 11, fontWeight: 700, color: 'var(--indigo)' }}>Neural TTS Nhanh (Hoài My / Aria + Phụ đề)</div>
            <textarea
              className="glass-textarea"
              rows={2}
              placeholder="Nhập lời thoại cần AI đọc..."
              value={ttsText}
              onChange={(e) => setTtsText(e.target.value)}
            />
            <div style={{ display: 'flex', gap: 5 }}>
              <select className="glass-select" style={{ width: 125, fontSize: 10.5 }} value={ttsLang} onChange={(e) => setTtsLang(e.target.value as 'vi' | 'en')}>
                <option value="vi">Hoài My (VI Neural)</option>
                <option value="en">Aria (EN Neural)</option>
              </select>
              <button
                className="glass-btn glass-btn-primary"
                style={{ flex: 1, fontSize: 10.5 }}
                disabled={!ttsText.trim()}
                onClick={() =>
                  void generateAiVoiceover(
                    ttsText,
                    ttsLang,
                    ttsLang === 'vi' ? 'vi-VN-HoaiMyNeural' : 'en-US-AriaNeural',
                    { provider: 'edge-tts' }
                  )
                }
              >
                Tạo Voice + Sub
              </button>
            </div>
          </div>

          {activeAsset.transcript && activeAsset.transcript.length > 0 && (
            <div style={{ marginTop: 6, display: 'flex', flexDirection: 'column', gap: 6 }}>
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                <span style={{ fontSize: 11, fontWeight: 600 }}>RoughCut (Bấm tua / Xóa câu)</span>
                <button className="glass-btn" style={{ padding: '3px 7px', fontSize: 10 }} onClick={() => void generateCaptionsFromTranscript(activeAsset.id)}>
                  Đưa thành Phụ đề
                </button>
              </div>
              {activeAsset.transcript.map((seg) => (
                <div
                  key={seg.id}
                  onClick={() => setPlayheadUs(seg.startUs)}
                  style={{
                    padding: 8,
                    borderRadius: 10,
                    background: 'var(--raised)',
                    border: '1px solid var(--line)',
                    fontSize: 11.5,
                    cursor: 'pointer',
                    display: 'flex',
                    justifyContent: 'space-between',
                    alignItems: 'flex-start',
                    gap: 6,
                  }}
                >
                  <div>
                    <div className="mono" style={{ fontSize: 10, color: 'var(--cyan)', marginBottom: 3 }}>
                      {(seg.startUs / US_PER_SEC).toFixed(2)}s → {(seg.endUs / US_PER_SEC).toFixed(2)}s
                    </div>
                    <div>{seg.text}</div>
                  </div>
                  <button
                    className="glass-btn"
                    style={{ padding: '4px 6px', flexShrink: 0 }}
                    title="Xóa đoạn thoại này khỏi Video"
                    onClick={(e) => {
                      e.stopPropagation();
                      void deleteTranscriptSegmentFromVideo(seg.startUs, seg.endUs, seg.text);
                    }}
                  >
                    <Trash2 size={12} color="#fb7185" />
                  </button>
                </div>
              ))}
            </div>
          )}
        </>
      )}
    </>
  );
};
