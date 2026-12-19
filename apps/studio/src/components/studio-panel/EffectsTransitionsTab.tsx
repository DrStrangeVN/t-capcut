import React, { useMemo, useState } from 'react';
import { Code2, Plus, SlidersHorizontal, Sparkles, Wand2 } from 'lucide-react';
import { US_PER_SEC, type Clip } from '@t-capcut/schema';
import {
  BODY_EFFECTS_CATALOG,
  TRANSITION_CATEGORIES,
  TRANSITIONS_CATALOG,
  VFX_CATALOG,
  VFX_CATEGORIES,
} from '@t-capcut/presets/core';
import { useEditorStore } from '../../store/useEditorStore';
import { BakedThumb } from '../BakedThumb';
import {
  ADJUSTMENT_PRESETS,
  DEFAULT_CUSTOM_GLSL,
  FavoriteButton,
  catPillStyle,
  matchesPresetSearch,
} from './StudioPanelShared';

interface EffectsTransitionsProps {
  mode: 'effects' | 'transitions' | 'adjustment';
  selectedClip: Clip | null;
  q: string;
  onlyFavorites: boolean;
}

export const EffectsTransitionsTab: React.FC<EffectsTransitionsProps> = ({
  mode,
  selectedClip,
  q,
  onlyFavorites,
}) => {
  const [effectSubTab, setEffectSubTab] = useState<'video' | 'body'>('video');
  const [vfxCat, setVfxCat] = useState<string>('all');
  const [hoveredVfxId, setHoveredVfxId] = useState<string | null>(null);
  const [customGlsl, setCustomGlsl] = useState(DEFAULT_CUSTOM_GLSL);
  const [showShaderEditor, setShowShaderEditor] = useState(false);
  const [transCat, setTransCat] = useState<string>('all');
  const [transWithSfx, setTransWithSfx] = useState(true);

  const favoritePresetIds = useEditorStore((s) => s.favoritePresetIds);
  const toggleFavoritePreset = useEditorStore((s) => s.toggleFavoritePreset);
  const addEffectClip = useEditorStore((s) => s.addEffectClip);
  const addVfxPreset = useEditorStore((s) => s.addVfxPreset);
  const setHoverPreview = useEditorStore((s) => s.setHoverPreview);
  const setClipTransition = useEditorStore((s) => s.setClipTransition);
  const autoSyncSfxAtCuts = useEditorStore((s) => s.autoSyncSfxAtCuts);
  const addAdjustmentLayerClip = useEditorStore((s) => s.addAdjustmentLayerClip);
  const autoColorMatchToPreviousClip = useEditorStore((s) => s.autoColorMatchToPreviousClip);

  const filteredVfx = useMemo(
    () => VFX_CATALOG.filter((v) => (vfxCat === 'all' || v.category === vfxCat) && matchesPresetSearch(v.id, v.name, v.desc, q, onlyFavorites, favoritePresetIds)),
    [vfxCat, q, onlyFavorites, favoritePresetIds]
  );
  const filteredTrans = useMemo(
    () => TRANSITIONS_CATALOG.filter((t) => (transCat === 'all' || t.category === transCat) && matchesPresetSearch(t.id, t.name, t.desc, q, onlyFavorites, favoritePresetIds)),
    [transCat, q, onlyFavorites, favoritePresetIds]
  );

  if (mode === 'adjustment') {
    return (
      <>
        <button className="glass-btn glass-btn-primary" onClick={() => void addAdjustmentLayerClip()}>
          <SlidersHorizontal size={13} /> + Tạo Custom Adjustment Layer
        </button>
        <button className="glass-btn" disabled={!selectedClip} onClick={() => void autoColorMatchToPreviousClip()}>
          <Wand2 size={13} color="#34d399" /> Auto Color Match Với Clip Trước
        </button>
        <div style={{ fontSize: 11, color: 'var(--text-secondary)', marginTop: 2 }}>
          Thả Adjustment Layer lên Track trên để áp chỉnh màu đồng loạt cho mọi cảnh bên dưới:
        </div>
        <div style={{ display: 'flex', flexDirection: 'column', gap: 7 }}>
          {ADJUSTMENT_PRESETS.map((ap) => (
            <div
              key={ap.id}
              style={{
                padding: 10,
                borderRadius: 12,
                background: 'var(--raised)',
                border: '1px solid var(--line)',
                display: 'flex',
                justifyContent: 'space-between',
                alignItems: 'center',
                gap: 8,
              }}
            >
              <div>
                <div style={{ fontSize: 12, fontWeight: 700 }}>{ap.name}</div>
                <div style={{ fontSize: 10, color: 'var(--text-secondary)' }}>{ap.desc}</div>
              </div>
              <button
                className="glass-btn glass-btn-primary"
                style={{ padding: '4px 9px', fontSize: 11 }}
                onClick={() => void addAdjustmentLayerClip(ap.grade, ap.name)}
              >
                <Plus size={12} />
              </button>
            </div>
          ))}
        </div>
      </>
    );
  }

  if (mode === 'transitions') {
    return (
      <>
        <label style={{ display: 'flex', alignItems: 'center', gap: 7, fontSize: 11, padding: '6px 8px', borderRadius: 10, background: 'var(--raised)', cursor: 'pointer' }}>
          <input type="checkbox" checked={transWithSfx} onChange={(e) => setTransWithSfx(e.target.checked)} />
          <span>🔊 Tự chèn SFX Whoosh/Glitch đi kèm chuyển cảnh</span>
        </label>
        <button className="glass-btn" style={{ fontSize: 11 }} onClick={() => void autoSyncSfxAtCuts()}>
          <Sparkles size={12} color="#fbbf24" /> Auto-SFX Khớp Toàn Bộ Vết Cắt
        </button>

        <div style={{ display: 'flex', gap: 4, flexWrap: 'wrap' }}>
          {TRANSITION_CATEGORIES.map((c) => (
            <button key={c.id} style={catPillStyle(transCat === c.id)} onClick={() => setTransCat(c.id)}>
              {c.label}
            </button>
          ))}
        </div>

        <div style={{ fontSize: 10.5, color: 'var(--text-secondary)' }}>
          Chọn 1 Clip (hoặc bấm nút [⊞] giữa 2 clip trên Timeline) rồi áp chuyển cảnh:
        </div>

        {filteredTrans.map((tr) => (
          <div
            key={tr.id}
            style={{
              padding: 7,
              borderRadius: 12,
              background: 'var(--raised)',
              border: '1px solid var(--line)',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'space-between',
              gap: 8,
            }}
          >
            <div style={{ width: 64, flexShrink: 0, borderRadius: 7, overflow: 'hidden', border: '1px solid var(--line)' }}>
              <BakedThumb kind="transition" preset={tr} height={42} />
            </div>
            <div style={{ flex: 1, minWidth: 0 }}>
              <div style={{ fontSize: 11.5, fontWeight: 650, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{tr.name}</div>
              <div className="mono" style={{ fontSize: 9.5, color: 'var(--text-secondary)', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                {(tr.defaultDurationUs / US_PER_SEC).toFixed(2)}s · {tr.desc}
              </div>
            </div>
            <FavoriteButton id={tr.id} favoritePresetIds={favoritePresetIds} onToggle={toggleFavoritePreset} />
            <button
              className="glass-btn glass-btn-primary"
              style={{ padding: '4px 8px', fontSize: 10.5 }}
              disabled={!selectedClip}
              onClick={() => selectedClip && void setClipTransition(selectedClip.id, tr.id, transWithSfx)}
            >
              Áp dụng
            </button>
          </div>
        ))}
      </>
    );
  }

  return (
    <>
      <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 6 }}>
        <button
          className={`glass-btn ${effectSubTab === 'video' ? 'glass-btn-active' : ''}`}
          style={{ fontSize: 11, padding: '6px' }}
          onClick={() => setEffectSubTab('video')}
        >
          Video FX ({VFX_CATALOG.length})
        </button>
        <button
          className={`glass-btn ${effectSubTab === 'body' ? 'glass-btn-active' : ''}`}
          style={{ fontSize: 11, padding: '6px' }}
          onClick={() => setEffectSubTab('body')}
        >
          Body FX ({BODY_EFFECTS_CATALOG.length})
        </button>
      </div>

      {effectSubTab === 'video' && (
        <div style={{ display: 'flex', gap: 4, flexWrap: 'wrap' }}>
          {VFX_CATEGORIES.map((c) => (
            <button key={c.id} style={catPillStyle(vfxCat === c.id)} onClick={() => setVfxCat(c.id)}>
              {c.label}
            </button>
          ))}
        </div>
      )}

      <div style={{ fontSize: 10.5, color: 'var(--text-secondary)' }}>
        {effectSubTab === 'body'
          ? '18 hiệu ứng viền / hào quang theo chủ thể (khuyên dùng kèm AI Tách nền trong Video → Remove BG).'
          : selectedClip && (selectedClip.kind === 'video' || selectedClip.kind === 'image')
            ? `Đang chọn "${selectedClip.name}" — bấm + để xếp chồng Multi-FX GPU trên clip này`
            : 'Bấm + để thả VFX Shader vào Effect Track (hỗ trợ xếp nhiều lớp đồng thời)'}
      </div>

      <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 8 }}>
        {(effectSubTab === 'body'
          ? BODY_EFFECTS_CATALOG.filter((b) => matchesPresetSearch(b.id, b.name, b.desc, q, onlyFavorites, favoritePresetIds))
          : filteredVfx
        ).map((fx) => {
          const isHover = hoveredVfxId === fx.id;
          return (
            <div
              key={fx.id}
              draggable
              onDragStart={(e) => {
                e.dataTransfer.setData('application/x-tcapcut-preset', JSON.stringify({ kind: 'vfx', preset: fx }));
              }}
              onMouseEnter={() => {
                setHoveredVfxId(fx.id);
                setHoverPreview({ kind: 'vfx', id: fx.id, name: fx.name });
              }}
              onMouseLeave={() => {
                setHoveredVfxId(null);
                setHoverPreview(null);
              }}
              style={{
                borderRadius: 12,
                overflow: 'hidden',
                background: isHover ? 'rgba(34,211,238,0.12)' : 'rgba(255,255,255,0.04)',
                border: isHover ? '1px solid rgba(34,211,238,0.5)' : '1px solid var(--line)',
                display: 'flex',
                flexDirection: 'column',
                cursor: 'grab',
                transition: 'transform 120ms ease, border-color 120ms ease',
                transform: isHover ? 'translateY(-1px)' : 'none',
              }}
            >
              <div style={{ position: 'relative' }}>
                <BakedThumb kind="vfx" preset={fx} height={54} hovered={isHover} />
                <div
                  style={{
                    position: 'absolute',
                    top: 5,
                    left: 6,
                    right: 6,
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'space-between',
                  }}
                >
                  <span className="mono" style={{ fontSize: 9, fontWeight: 700, background: 'rgba(0,0,0,0.62)', color: '#fff', padding: '1px 5px', borderRadius: 4 }}>
                    #{fx.shaderIndex}
                  </span>
                  <FavoriteButton id={fx.id} favoritePresetIds={favoritePresetIds} onToggle={toggleFavoritePreset} />
                </div>
              </div>
              <div style={{ padding: 8, display: 'flex', flexDirection: 'column', gap: 4, flex: 1 }}>
                <div style={{ fontSize: 11.5, fontWeight: 700 }}>{fx.name}</div>
                <div style={{ fontSize: 9.5, color: 'var(--text-secondary)', flex: 1 }}>{fx.desc}</div>
                <button className="glass-btn glass-btn-primary" style={{ padding: '4px 6px', fontSize: 10.5 }} onClick={() => void addVfxPreset(fx)}>
                  <Plus size={11} /> Gắn VFX
                </button>
              </div>
            </div>
          );
        })}
      </div>

      <button className="glass-btn" onClick={() => setShowShaderEditor(!showShaderEditor)}>
        <Code2 size={13} color="#22d3ee" /> Custom GLSL Shader Plugin
      </button>
      {showShaderEditor && (
        <div style={{ padding: 10, borderRadius: 12, background: 'var(--raised)', border: '1px solid var(--cyan)', display: 'flex', flexDirection: 'column', gap: 8 }}>
          <textarea className="glass-textarea mono" rows={6} style={{ fontSize: 10.5 }} value={customGlsl} onChange={(e) => setCustomGlsl(e.target.value)} />
          <button className="glass-btn glass-btn-primary" onClick={() => void addEffectClip('custom', 'Custom GLSL FX', customGlsl)}>
            Chạy Shader Lên Timeline
          </button>
        </div>
      )}
    </>
  );
};
