import React, { useRef, useState } from 'react';
import { FileJson, PackagePlus, Play, Plus, Sparkles, Upload, Wand2 } from 'lucide-react';
import { US_PER_SEC, type MediaAsset } from '@t-capcut/schema';
import { STOCK_CATEGORIES, STOCK_MEDIA_CATALOG } from '@t-capcut/presets/core';
import { presetStockStreamUrl } from '../../engine/api';
import { useEditorStore } from '../../store/useEditorStore';
import { catPillStyle } from './StudioPanelShared';

interface MediaLibraryTabProps {
  assets: MediaAsset[];
  activeAsset: MediaAsset | null;
  searchQuery: string;
  onSelectAsset: (assetId: string) => void;
}

export const MediaLibraryTab: React.FC<MediaLibraryTabProps> = ({
  assets,
  activeAsset,
  searchQuery,
  onSelectAsset,
}) => {
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const draftInputRef = useRef<HTMLInputElement | null>(null);
  const [mediaSubTab, setMediaSubTab] = useState<'project' | 'stock'>('project');
  const [stockCat, setStockCat] = useState<string>('all');
  const [hoveredStockId, setHoveredStockId] = useState<string | null>(null);
  const [localPathInput, setLocalPathInput] = useState('');

  const createDemoSample = useEditorStore((s) => s.createDemoSample);
  const uploadMediaFile = useEditorStore((s) => s.uploadMediaFile);
  const importMediaPath = useEditorStore((s) => s.importMediaPath);
  const importCapCutDraftFile = useEditorStore((s) => s.importCapCutDraftFile);
  const addAssetToTimeline = useEditorStore((s) => s.addAssetToTimeline);
  const addStockMediaPreset = useEditorStore((s) => s.addStockMediaPreset);
  const loadDemoPack = useEditorStore((s) => s.loadDemoPack);
  const setAiMediaBridgeOpen = useEditorStore((s) => s.setAiMediaBridgeOpen);

  const handleNativeImportClick = async () => {
    const native = (window as unknown as {
      tcapcutNative?: { pickLocalFiles?: () => Promise<string[]> };
    }).tcapcutNative;
    if (native?.pickLocalFiles) {
      const paths = await native.pickLocalFiles();
      for (const p of paths) await importMediaPath(p);
      return;
    }
    fileInputRef.current?.click();
  };

  return (
    <>
      <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 6 }}>
        <button className={`glass-btn ${mediaSubTab === 'project' ? 'glass-btn-active' : ''}`} style={{ fontSize: 11 }} onClick={() => setMediaSubTab('project')}>
          Dự Án ({assets.length})
        </button>
        <button className={`glass-btn ${mediaSubTab === 'stock' ? 'glass-btn-active' : ''}`} style={{ fontSize: 11 }} onClick={() => setMediaSubTab('stock')}>
          Kho Stock HD ({STOCK_MEDIA_CATALOG.length})
        </button>
      </div>

      {mediaSubTab === 'stock' ? (
        <div style={{ display: 'flex', flexDirection: 'column', gap: 8, minWidth: 0 }}>
          <button className="glass-btn glass-btn-primary" style={{ justifyContent: 'center' }} onClick={() => void loadDemoPack()}>
            <Sparkles size={13} /> Nạp Gói 6 Cảnh Demo HD Offline
          </button>
          <div
            className="glass-scroll"
            style={{
              display: 'flex',
              gap: 4,
              flexWrap: 'nowrap',
              overflowX: 'auto',
              paddingBottom: 3,
              minWidth: 0,
            }}
          >
            {STOCK_CATEGORIES.map((c) => (
              <button
                key={c.id}
                style={{ ...catPillStyle(stockCat === c.id), flexShrink: 0, whiteSpace: 'nowrap' }}
                onClick={() => setStockCat(c.id)}
              >
                {c.label}
              </button>
            ))}
          </div>
          <div style={{ display: 'grid', gridTemplateColumns: 'minmax(0, 1fr) minmax(0, 1fr)', gap: 8, minWidth: 0 }}>
            {STOCK_MEDIA_CATALOG.filter(
              (s) =>
                (stockCat === 'all' || s.category === stockCat) &&
                (!searchQuery.trim() ||
                  s.name.toLowerCase().includes(searchQuery.toLowerCase()) ||
                  s.categoryLabel.toLowerCase().includes(searchQuery.toLowerCase()))
            ).map((stk) => {
              const isHover = hoveredStockId === stk.id;
              return (
                <div
                  key={stk.id}
                  draggable
                  onDragStart={(e) => {
                    e.dataTransfer.setData('application/x-tcapcut-preset', JSON.stringify({ kind: 'stock', preset: stk }));
                  }}
                  onMouseEnter={() => setHoveredStockId(stk.id)}
                  onMouseLeave={() => setHoveredStockId((cur) => (cur === stk.id ? null : cur))}
                  onClick={() => void addStockMediaPreset(stk.id)}
                  style={{
                    minWidth: 0,
                    borderRadius: 11,
                    overflow: 'hidden',
                    background: '#090b10',
                    border: isHover ? '1px solid rgba(10, 132, 255, 0.7)' : '1px solid var(--line2)',
                    cursor: 'pointer',
                    display: 'flex',
                    flexDirection: 'column',
                    transition: 'border-color 0.14s ease, transform 0.14s ease',
                  }}
                  title={`${stk.name} — ${stk.desc} (Bấm hoặc kéo vào Timeline)`}
                >
                  <div
                    style={{
                      position: 'relative',
                      height: 102,
                      width: '100%',
                      overflow: 'hidden',
                      background: stk.previewGradient,
                    }}
                  >
                    <img
                      src={`/stock-thumbs/${stk.id}.webp`}
                      alt={stk.name}
                      loading="lazy"
                      decoding="async"
                      draggable={false}
                      onError={(e) => {
                        e.currentTarget.style.display = 'none';
                      }}
                      style={{
                        position: 'absolute',
                        inset: 0,
                        width: '100%',
                        height: '100%',
                        objectFit: 'cover',
                        display: 'block',
                      }}
                    />
                    {isHover && (
                      <video
                        src={presetStockStreamUrl(stk.filename)}
                        muted
                        loop
                        playsInline
                        autoPlay
                        preload="auto"
                        style={{
                          position: 'absolute',
                          inset: 0,
                          width: '100%',
                          height: '100%',
                          objectFit: 'cover',
                          display: 'block',
                        }}
                      />
                    )}
                    <div
                      style={{
                        position: 'absolute',
                        top: 5,
                        left: 5,
                        right: 5,
                        display: 'flex',
                        justifyContent: 'space-between',
                        alignItems: 'center',
                        pointerEvents: 'none',
                      }}
                    >
                      <span
                        className="mono"
                        style={{
                          fontSize: 8.5,
                          fontWeight: 700,
                          padding: '1.5px 5px',
                          borderRadius: 5,
                          background: 'rgba(8, 10, 16, 0.72)',
                          backdropFilter: 'blur(6px)',
                          border: '1px solid rgba(255,255,255,0.12)',
                          color: '#e2e8f0',
                        }}
                      >
                        {stk.aspectRatio}
                      </span>
                      <span
                        className="mono"
                        style={{
                          fontSize: 8.5,
                          fontWeight: 700,
                          padding: '1.5px 5px',
                          borderRadius: 5,
                          background: 'rgba(8, 10, 16, 0.72)',
                          backdropFilter: 'blur(6px)',
                          border: '1px solid rgba(255,255,255,0.12)',
                          color: '#fff',
                        }}
                      >
                        {stk.durationSec}s
                      </span>
                    </div>
                    <div
                      style={{
                        position: 'absolute',
                        inset: 'auto 0 0 0',
                        height: 36,
                        background: 'linear-gradient(to top, rgba(4,6,12,0.88), transparent)',
                        pointerEvents: 'none',
                      }}
                    />
                    {!isHover && (
                      <span
                        style={{
                          position: 'absolute',
                          left: 6,
                          bottom: 6,
                          width: 20,
                          height: 20,
                          borderRadius: '50%',
                          background: 'rgba(8, 10, 16, 0.68)',
                          border: '1px solid rgba(255,255,255,0.2)',
                          display: 'inline-flex',
                          alignItems: 'center',
                          justifyContent: 'center',
                          color: '#fff',
                          pointerEvents: 'none',
                        }}
                      >
                        <Play size={9} fill="#fff" />
                      </span>
                    )}
                    <button
                      onClick={(e) => {
                        e.stopPropagation();
                        void addStockMediaPreset(stk.id);
                      }}
                      title="Chèn vào Timeline"
                      aria-label={`Chèn ${stk.name}`}
                      style={{
                        position: 'absolute',
                        right: 6,
                        bottom: 6,
                        width: 22,
                        height: 22,
                        borderRadius: '50%',
                        border: 'none',
                        background: 'var(--accent)',
                        color: '#fff',
                        display: 'inline-flex',
                        alignItems: 'center',
                        justifyContent: 'center',
                        cursor: 'pointer',
                        boxShadow: '0 2px 8px rgba(10, 132, 255, 0.45)',
                      }}
                    >
                      <Plus size={12} strokeWidth={2.6} />
                    </button>
                  </div>
                  <div style={{ padding: '6px 7px', minWidth: 0, background: 'var(--raised)' }}>
                    <div
                      style={{
                        fontSize: 10.5,
                        fontWeight: 650,
                        color: 'var(--text)',
                        overflow: 'hidden',
                        textOverflow: 'ellipsis',
                        whiteSpace: 'nowrap',
                      }}
                    >
                      {stk.name}
                    </div>
                    <div
                      style={{
                        fontSize: 9,
                        color: 'var(--muted)',
                        marginTop: 1,
                        overflow: 'hidden',
                        textOverflow: 'ellipsis',
                        whiteSpace: 'nowrap',
                      }}
                    >
                      {stk.categoryLabel}
                    </div>
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      ) : (
        <>
          <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 6 }}>
            <button className="glass-btn glass-btn-primary" onClick={() => void handleNativeImportClick()}>
              <Upload size={13} /> Nhập File
            </button>
            <button className="glass-btn" onClick={() => void createDemoSample()}>
              <Sparkles size={13} style={{ color: 'var(--accent)' }} /> Video Mẫu
            </button>
          </div>
          <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 6 }}>
            <button className="glass-btn" style={{ fontSize: 11 }} onClick={() => void loadDemoPack()}>
              <PackagePlus size={12} style={{ color: 'var(--green)' }} /> 6 Cảnh Demo
            </button>
            <button className="glass-btn" style={{ fontSize: 11 }} onClick={() => draftInputRef.current?.click()}>
              <FileJson size={12} style={{ color: 'var(--amber)' }} /> CapCut Draft
            </button>
          </div>
          <button
            className="glass-btn"
            style={{ fontSize: 11, justifyContent: 'center', background: 'rgba(167,139,250,0.12)', borderColor: 'rgba(167,139,250,0.38)' }}
            onClick={() => setAiMediaBridgeOpen(true)}
          >
            <Wand2 size={12} color="#c084fc" /> Tạo B-Roll AI (Veo / Kling / ComfyUI)
          </button>

          <input
            ref={fileInputRef}
            type="file"
            accept="video/*,audio/*,image/*"
            style={{ display: 'none' }}
            onChange={(e) => {
              const file = e.target.files?.[0];
              if (file) void uploadMediaFile(file);
              e.target.value = '';
            }}
          />
          <input
            ref={draftInputRef}
            type="file"
            accept=".json"
            style={{ display: 'none' }}
            onChange={async (e) => {
              const file = e.target.files?.[0];
              if (!file) return;
              const json = JSON.parse(await file.text());
              await importCapCutDraftFile(json);
              e.target.value = '';
            }}
          />

          <div style={{ display: 'flex', gap: 6 }}>
            <input
              className="glass-input"
              placeholder="Hoặc dán đường dẫn file Mac (/Users/...)"
              value={localPathInput}
              onChange={(e) => setLocalPathInput(e.target.value)}
            />
            <button
              className="glass-btn"
              onClick={() => {
                if (localPathInput.trim()) {
                  void importMediaPath(localPathInput.trim());
                  setLocalPathInput('');
                }
              }}
            >
              Load
            </button>
          </div>

          <div style={{ fontSize: 11, color: 'var(--text-secondary)', marginTop: 4 }}>
            Thư viện Tư liệu ({assets.length}) — Kéo thả trực tiếp vào Timeline
          </div>

          {assets.length === 0 ? (
            <div style={{ padding: 18, textAlign: 'center', fontSize: 12, color: 'var(--text-secondary)', border: '1px dashed var(--line2)', borderRadius: 12 }}>
              Chưa có tư liệu. Hãy bấm <strong>Video Mẫu</strong> để trải nghiệm ngay hoặc kéo file từ Finder vào Timeline.
            </div>
          ) : (
            assets.map((a) => (
              <div
                key={a.id}
                draggable
                onDragStart={(e) => {
                  e.dataTransfer.setData('application/x-tcapcut-asset', JSON.stringify(a));
                }}
                onClick={() => onSelectAsset(a.id)}
                style={{
                  padding: 10,
                  borderRadius: 12,
                  background: activeAsset?.id === a.id ? 'rgba(34, 211, 238, 0.12)' : 'rgba(255,255,255,0.04)',
                  border: activeAsset?.id === a.id ? '1px solid rgba(34, 211, 238, 0.45)' : '1px solid var(--line)',
                  display: 'flex',
                  flexDirection: 'column',
                  gap: 6,
                  cursor: 'grab',
                }}
              >
                <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 6 }}>
                  <span style={{ fontSize: 12, fontWeight: 600, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                    {a.name}
                  </span>
                  <button
                    className="glass-btn glass-btn-primary"
                    style={{ padding: '4px 8px', fontSize: 11 }}
                    onClick={(e) => {
                      e.stopPropagation();
                      void addAssetToTimeline(a);
                    }}
                  >
                    <Plus size={12} /> Timeline
                  </button>
                </div>
                <div className="mono" style={{ display: 'flex', flexWrap: 'wrap', gap: 6, fontSize: 10, color: 'var(--text-secondary)' }}>
                  <span>{(a.durationUs / US_PER_SEC).toFixed(1)}s</span>
                  {a.width > 0 && <span>{a.width}×{a.height}</span>}
                  {a.proxyStatus === 'ready' && <span style={{ color: 'var(--green)' }}>● PROXY</span>}
                  {a.mattingMaskPath && <span style={{ color: 'var(--cyan)' }}>● MATTING</span>}
                </div>
              </div>
            ))
          )}
        </>
      )}
    </>
  );
};
