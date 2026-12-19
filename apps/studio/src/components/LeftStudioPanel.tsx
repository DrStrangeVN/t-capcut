import React, { Suspense, lazy, useState } from 'react';
import {
  Bot,
  Captions,
  Film,
  Layers,
  LayoutTemplate,
  Music,
  Palette,
  Search,
  SlidersHorizontal,
  Sparkles,
  Star,
  Sticker,
  Subtitles,
} from 'lucide-react';
import { useEditorStore, type LeftPanelTab } from '../store/useEditorStore';
import { MediaLibraryTab } from './studio-panel/MediaLibraryTab';

const AudioLibraryTab = lazy(() => import('./studio-panel/AudioLibraryTab').then((m) => ({ default: m.AudioLibraryTab })));
const TextCaptionsTab = lazy(() => import('./studio-panel/TextCaptionsTab').then((m) => ({ default: m.TextCaptionsTab })));
const StickersLibraryTab = lazy(() => import('./studio-panel/StickersLibraryTab').then((m) => ({ default: m.StickersLibraryTab })));
const EffectsTransitionsTab = lazy(() => import('./studio-panel/EffectsTransitionsTab').then((m) => ({ default: m.EffectsTransitionsTab })));
const FiltersTemplatesAiTab = lazy(() => import('./studio-panel/FiltersTemplatesAiTab').then((m) => ({ default: m.FiltersTemplatesAiTab })));

const TABS: Array<{ id: LeftPanelTab; label: string; icon: React.ReactNode }> = [
  { id: 'media', label: 'Media', icon: <Film size={12} /> },
  { id: 'audio', label: 'Audio', icon: <Music size={12} /> },
  { id: 'text', label: 'Text', icon: <Subtitles size={12} /> },
  { id: 'captions', label: 'Captions', icon: <Captions size={12} /> },
  { id: 'stickers', label: 'Stickers', icon: <Sticker size={12} /> },
  { id: 'effects', label: 'Effects', icon: <Sparkles size={12} /> },
  { id: 'transitions', label: 'Trans', icon: <Layers size={12} /> },
  { id: 'luts', label: 'Filters', icon: <Palette size={12} /> },
  { id: 'adjustment', label: 'Adjust', icon: <SlidersHorizontal size={12} /> },
  { id: 'templates', label: 'Mẫu', icon: <LayoutTemplate size={12} /> },
  { id: 'ai', label: 'AI Lab', icon: <Bot size={12} /> },
];

interface LeftStudioPanelProps {
  widthPx?: number;
}

export const LeftStudioPanel: React.FC<LeftStudioPanelProps> = ({ widthPx = 324 }) => {
  const leftTab = useEditorStore((s) => s.leftTab);
  const project = useEditorStore((s) => s.project);
  const selectedClipId = useEditorStore((s) => s.selectedClipId);
  const setLeftTab = useEditorStore((s) => s.setLeftTab);

  const [selectedAssetId, setSelectedAssetId] = useState<string>('');
  const [searchQuery, setSearchQuery] = useState('');
  const [onlyFavorites, setOnlyFavorites] = useState(false);
  const [vaultSource, setVaultSource] = useState<'all' | 'capcut' | 'studio'>('all');
  const [visibleLimit, setVisibleLimit] = useState(48);

  const assets = project ? Object.values(project.assets) : [];
  const activeAsset = (selectedAssetId && project?.assets[selectedAssetId]) || assets[0] || null;
  const selectedClip = project && selectedClipId ? project.clips[selectedClipId] : null;
  const q = searchQuery.trim().toLowerCase();
  const showLibraryFilter = leftTab !== 'media' && leftTab !== 'ai' && leftTab !== 'adjustment' && leftTab !== 'captions';

  return (
    <div className="nle-content-surface" style={{ width: widthPx, display: 'flex', flexDirection: 'column', minHeight: 0, overflow: 'hidden', flexShrink: 0 }}>
      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(6, 1fr)', gap: 3, padding: '8px 8px 3px' }}>
        {TABS.slice(0, 6).map((t) => (
          <button
            key={t.id}
            data-tab={t.id}
            className={`glass-btn ${leftTab === t.id ? 'glass-btn-active' : ''}`}
            style={{ padding: '5px 2px', fontSize: 9.5, flexDirection: 'column', gap: 2, minWidth: 0 }}
            onClick={() => {
              setLeftTab(t.id);
              setSearchQuery('');
              setVisibleLimit(48);
            }}
          >
            {t.icon}
            <span style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap', maxWidth: '100%' }}>{t.label}</span>
          </button>
        ))}
      </div>
      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(5, 1fr)', gap: 3, padding: '0 8px 8px', borderBottom: '1px solid var(--line)' }}>
        {TABS.slice(6).map((t) => (
          <button
            key={t.id}
            data-tab={t.id}
            className={`glass-btn ${leftTab === t.id ? 'glass-btn-active' : ''}`}
            style={{ padding: '5px 2px', fontSize: 9.5, flexDirection: 'column', gap: 2, minWidth: 0 }}
            onClick={() => {
              setLeftTab(t.id);
              setSearchQuery('');
              setVisibleLimit(48);
            }}
          >
            {t.icon}
            <span style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap', maxWidth: '100%' }}>{t.label}</span>
          </button>
        ))}
      </div>

      {showLibraryFilter && (
        <div style={{ display: 'flex', gap: 6, padding: '8px 12px 2px', alignItems: 'center' }}>
          <div style={{ position: 'relative', flex: 1 }}>
            <Search size={12} style={{ position: 'absolute', left: 9, top: '50%', transform: 'translateY(-50%)', opacity: 0.55 }} />
            <input
              className="glass-input"
              style={{ paddingLeft: 26, fontSize: 11.5 }}
              placeholder="Tìm hiệu ứng, mẫu, LUT..."
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
            />
          </div>
          <button
            className={`glass-btn ${onlyFavorites ? 'glass-btn-active' : ''}`}
            style={{ padding: '6px 8px' }}
            title="Lọc mục Yêu thích (★)"
            onClick={() => setOnlyFavorites(!onlyFavorites)}
          >
            <Star size={12} color={onlyFavorites ? '#facc15' : '#94a3b8'} fill={onlyFavorites ? '#facc15' : 'none'} />
          </button>
        </div>
      )}

      <div className="glass-scroll" style={{ flex: 1, overflowY: 'auto', padding: 12, display: 'flex', flexDirection: 'column', gap: 9 }}>
        <Suspense fallback={<div style={{ padding: 16, textAlign: 'center', fontSize: 11.5, color: 'var(--text-secondary)' }}>Đang tải thư viện...</div>}>
          {leftTab === 'media' && (
            <MediaLibraryTab
              assets={assets}
              activeAsset={activeAsset}
              searchQuery={searchQuery}
              onSelectAsset={setSelectedAssetId}
            />
          )}
          {leftTab === 'audio' && (
            <AudioLibraryTab
              activeAsset={activeAsset}
              selectedClip={selectedClip}
              q={q}
              onlyFavorites={onlyFavorites}
            />
          )}
          {(leftTab === 'text' || leftTab === 'captions') && (
            <TextCaptionsTab
              mode={leftTab}
              activeAsset={activeAsset}
              selectedClip={selectedClip}
              searchQuery={searchQuery}
              q={q}
              onlyFavorites={onlyFavorites}
              vaultSource={vaultSource}
              setVaultSource={setVaultSource}
              visibleLimit={visibleLimit}
              setVisibleLimit={setVisibleLimit}
            />
          )}
          {leftTab === 'stickers' && (
            <StickersLibraryTab
              q={q}
              onlyFavorites={onlyFavorites}
              vaultSource={vaultSource}
              setVaultSource={setVaultSource}
              visibleLimit={visibleLimit}
              setVisibleLimit={setVisibleLimit}
            />
          )}
          {(leftTab === 'effects' || leftTab === 'transitions' || leftTab === 'adjustment') && (
            <EffectsTransitionsTab
              mode={leftTab}
              selectedClip={selectedClip}
              q={q}
              onlyFavorites={onlyFavorites}
            />
          )}
          {(leftTab === 'luts' || leftTab === 'templates' || leftTab === 'ai') && (
            <FiltersTemplatesAiTab
              mode={leftTab}
              activeAsset={activeAsset}
              selectedClip={selectedClip}
              q={q}
              onlyFavorites={onlyFavorites}
              vaultSource={vaultSource}
              setVaultSource={setVaultSource}
              visibleLimit={visibleLimit}
              setVisibleLimit={setVisibleLimit}
            />
          )}
        </Suspense>
      </div>
    </div>
  );
};
