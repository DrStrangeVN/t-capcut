import React, { useMemo, useRef, useState } from 'react';
import { Upload } from 'lucide-react';
import { useLazyStickersCatalog } from '../../engine/lazyCatalogs';
import { useEditorStore } from '../../store/useEditorStore';
import { BakedThumb } from '../BakedThumb';
import {
  FavoriteButton,
  VaultSourceFilter,
  catPillStyle,
  matchesPresetSearch,
  matchesVaultSource,
} from './StudioPanelShared';

interface StickersLibraryTabProps {
  q: string;
  onlyFavorites: boolean;
  vaultSource: 'all' | 'capcut' | 'studio';
  setVaultSource: (v: 'all' | 'capcut' | 'studio') => void;
  visibleLimit: number;
  setVisibleLimit: React.Dispatch<React.SetStateAction<number>>;
}

export const StickersLibraryTab: React.FC<StickersLibraryTabProps> = ({
  q,
  onlyFavorites,
  vaultSource,
  setVaultSource,
  visibleLimit,
  setVisibleLimit,
}) => {
  const lottieInputRef = useRef<HTMLInputElement | null>(null);
  const [stickerCat, setStickerCat] = useState<string>('all');
  const stickersBundle = useLazyStickersCatalog(true);

  const favoritePresetIds = useEditorStore((s) => s.favoritePresetIds);
  const toggleFavoritePreset = useEditorStore((s) => s.toggleFavoritePreset);
  const addStickerClip = useEditorStore((s) => s.addStickerClip);
  const addLottieJsonSticker = useEditorStore((s) => s.addLottieJsonSticker);
  const importUniversalTemplateFile = useEditorStore((s) => s.importUniversalTemplateFile);

  const filteredStickers = useMemo(() => {
    if (!stickersBundle) return [];
    return stickersBundle.catalog.filter(
      (s) =>
        matchesVaultSource(s.id, vaultSource) &&
        (stickerCat === 'all' || s.category === stickerCat) &&
        matchesPresetSearch(s.id, s.name, s.desc, q, onlyFavorites, favoritePresetIds)
    );
  }, [stickersBundle, stickerCat, q, onlyFavorites, favoritePresetIds, vaultSource]);

  if (!stickersBundle) {
    return (
      <div style={{ padding: 18, textAlign: 'center', fontSize: 11.5, color: 'var(--text-secondary)' }}>
        Đang tải kho Sticker GIF động &amp; Hạt Bay...
      </div>
    );
  }

  return (
    <>
      <button className="glass-btn glass-btn-primary" style={{ fontSize: 11 }} onClick={() => lottieInputRef.current?.click()}>
        <Upload size={12} /> Nhập Lottie Motion (.json / .lottie)
      </button>
      <input
        ref={lottieInputRef}
        type="file"
        accept=".json,.lottie"
        style={{ display: 'none' }}
        onChange={async (e) => {
          const file = e.target.files?.[0];
          if (!file) return;
          if (file.name.endsWith('.lottie')) {
            await importUniversalTemplateFile(file);
          } else {
            const txt = await file.text();
            await addLottieJsonSticker(file.name.replace(/\.json$/i, ''), txt);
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
        {stickersBundle.categories.map((c) => (
          <button key={c.id} style={catPillStyle(stickerCat === c.id)} onClick={() => { setStickerCat(c.id); setVisibleLimit(48); }}>
            {c.label}
          </button>
        ))}
      </div>

      <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 8 }}>
        {filteredStickers.slice(0, visibleLimit).map((stk) => (
          <div
            key={stk.id}
            draggable
            onDragStart={(e) => {
              e.dataTransfer.setData('application/x-tcapcut-preset', JSON.stringify({ kind: 'sticker', preset: stk }));
            }}
            onClick={() => void addStickerClip(stk)}
            style={{
              borderRadius: 12,
              overflow: 'hidden',
              background: 'var(--raised)',
              border: '1px solid var(--line)',
              cursor: 'grab',
              display: 'flex',
              flexDirection: 'column',
              position: 'relative',
            }}
          >
            <div style={{ position: 'relative' }}>
              <BakedThumb kind="sticker" preset={stk} height={48} />
              <div style={{ position: 'absolute', top: 4, right: 4 }}>
                <FavoriteButton id={stk.id} favoritePresetIds={favoritePresetIds} onToggle={toggleFavoritePreset} />
              </div>
            </div>
            <div style={{ padding: '6px 8px 8px', display: 'flex', flexDirection: 'column', gap: 2 }}>
              <div style={{ fontSize: 11, fontWeight: 700, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{stk.name}</div>
              <div style={{ fontSize: 9.5, color: 'var(--text-secondary)', lineHeight: 1.3 }}>{stk.desc}</div>
            </div>
          </div>
        ))}
      </div>
      {filteredStickers.length > visibleLimit && (
        <button className="glass-btn" style={{ justifyContent: 'center', fontSize: 11 }} onClick={() => setVisibleLimit((v) => v + 48)}>
          Xem thêm sticker (+48 · còn {filteredStickers.length - visibleLimit})
        </button>
      )}
    </>
  );
};
