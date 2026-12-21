// language: TypeScript, file: apps/studio/src/components/MotionStudioModal.tsx, runtime: React 19, target: T-CapCut Studio
import React, { useEffect, useState } from 'react';
import { Eye, Layers, Plus, Sparkles, X } from 'lucide-react';
import { BUILTIN_MOTION_RECIPES } from '@t-capcut/schema';
import { engineApi } from '../engine/api';
import { playbackClock } from '../engine/PlaybackClock';
import { useEditorStore } from '../store/useEditorStore';

const PRESET_LIST = Object.entries(BUILTIN_MOTION_RECIPES).map(([id, recipe]) => ({
  id,
  name: recipe.name,
  durationSec: recipe.durationSec,
  nodeCount: recipe.nodes.length,
  recipe,
}));

export const MotionStudioModal: React.FC<{ open: boolean; onClose: () => void }> = ({ open, onClose }) => {
  const project = useEditorStore((s) => s.project);
  const setStatusMessage = useEditorStore((s) => s.setStatusMessage);

  const [selectedPreset, setSelectedPreset] = useState<string>(PRESET_LIST[0]?.id ?? 'lower-third-glass');
  const [recipeJson, setRecipeJson] = useState<string>(() => JSON.stringify(PRESET_LIST[0]?.recipe ?? {}, null, 2));
  const [titleOverride, setTitleOverride] = useState('');
  const [subtitleOverride, setSubtitleOverride] = useState('');
  const [contactSheetUrl, setContactSheetUrl] = useState<string | null>(null);
  const [busyPreview, setBusyPreview] = useState(false);
  const [busyInsert, setBusyInsert] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    const found = PRESET_LIST.find((p) => p.id === selectedPreset);
    if (found) {
      setRecipeJson(JSON.stringify(found.recipe, null, 2));
      setContactSheetUrl(null);
      setError(null);
    }
  }, [selectedPreset]);

  if (!open) return null;

  const parseRecipe = (): Record<string, unknown> | null => {
    try {
      const parsed = JSON.parse(recipeJson);
      if (!parsed || typeof parsed !== 'object') throw new Error('JSON must be an object');
      return parsed as Record<string, unknown>;
    } catch (err) {
      setError(`JSON Recipe lỗi cú pháp: ${err instanceof Error ? err.message : String(err)}`);
      return null;
    }
  };

  const buildTextOverrides = (): Record<string, string> | undefined => {
    const out: Record<string, string> = {};
    if (titleOverride.trim()) {
      out.title = titleOverride.trim();
      out.headline = titleOverride.trim();
      out.label = titleOverride.trim();
    }
    if (subtitleOverride.trim()) {
      out.subtitle = subtitleOverride.trim();
      out.sub = subtitleOverride.trim();
      out.caption = subtitleOverride.trim();
    }
    return Object.keys(out).length > 0 ? out : undefined;
  };

  const handlePreviewSheet = async () => {
    const parsed = parseRecipe();
    if (!parsed) return;
    setBusyPreview(true);
    setError(null);
    try {
      const res = await engineApi.renderMotionContactSheet({
        recipe: parsed,
        textOverrides: buildTextOverrides(),
        frames: 6,
        columns: 3,
        tileWidth: 260,
      });
      setContactSheetUrl(res.pngDataUrl);
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setBusyPreview(false);
    }
  };

  const handleInsert = async () => {
    if (!project) return;
    const parsed = parseRecipe();
    if (!parsed) return;
    setBusyInsert(true);
    setError(null);
    try {
      const res = await engineApi.generateMotionClip({
        projectId: project.id,
        recipe: parsed,
        textOverrides: buildTextOverrides(),
        timelineStartUs: playbackClock.getTimeUs(),
      });
      if (res.project && res.history) {
        useEditorStore.setState({ project: res.project, history: res.history });
      }
      setStatusMessage(`Đã chèn Motion Graphics "${String(parsed.name ?? selectedPreset)}" vào Timeline!`);
      onClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setBusyInsert(false);
    }
  };

  return (
    <div className="v7-modal-backdrop" onClick={onClose}>
      <div
        className="liquid-glass-modal"
        onClick={(e) => e.stopPropagation()}
        style={{ width: 'min(960px, 95vw)', height: 'min(700px, 90vh)', padding: 20, display: 'flex', flexDirection: 'column', gap: 12 }}
      >
        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
            <Layers size={18} style={{ color: 'var(--cyan)' }} />
            <div>
              <div style={{ fontSize: 15, fontWeight: 700 }}>Procedural Motion Graphics Studio (100% Offline DSL)</div>
              <div style={{ fontSize: 11, color: 'var(--text-secondary)' }}>
                8 mẫu đồ họa chuyển động dựng sẵn + 15 động từ motion (`draw_on`, `pop`, `counter`, `typewriter`, `orbit`...) · Render 60fps &amp; Export WYSIWYG
              </div>
            </div>
          </div>
          <button className="glass-btn" onClick={onClose}>
            <X size={14} />
          </button>
        </div>

        <div style={{ flex: 1, minHeight: 0, display: 'grid', gridTemplateColumns: '230px 1fr', gap: 12 }}>
          {/* Left Preset Picker */}
          <div style={{ overflowY: 'auto', display: 'flex', flexDirection: 'column', gap: 6, paddingRight: 4 }}>
            <div style={{ fontSize: 11, fontWeight: 700, color: 'var(--text-secondary)', textTransform: 'uppercase' }}>
              Mẫu Motion dựng sẵn ({PRESET_LIST.length})
            </div>
            {PRESET_LIST.map((p) => (
              <button
                key={p.id}
                className={`glass-btn ${selectedPreset === p.id ? 'glass-btn-active' : ''}`}
                style={{ flexDirection: 'column', alignItems: 'flex-start', padding: '8px 10px', gap: 2 }}
                onClick={() => setSelectedPreset(p.id)}
              >
                <span style={{ fontSize: 11.5, fontWeight: 600 }}>{p.name}</span>
                <span className="mono" style={{ fontSize: 9.5, color: 'var(--text-secondary)' }}>
                  {p.durationSec}s · {p.nodeCount} nodes · {p.id}
                </span>
              </button>
            ))}
          </div>

          {/* Right Editor + Contact Sheet Preview */}
          <div style={{ display: 'flex', flexDirection: 'column', gap: 8, minHeight: 0 }}>
            <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 8 }}>
              <input
                className="glass-input"
                placeholder="Ghi đè Tiêu đề nhanh (tuỳ chọn)..."
                value={titleOverride}
                onChange={(e) => setTitleOverride(e.target.value)}
              />
              <input
                className="glass-input"
                placeholder="Ghi đè Phụ đề / Nhãn phụ (tuỳ chọn)..."
                value={subtitleOverride}
                onChange={(e) => setSubtitleOverride(e.target.value)}
              />
            </div>

            {contactSheetUrl && (
              <div style={{ padding: 8, borderRadius: 10, background: 'var(--raised)', border: '1px solid var(--line)' }}>
                <div style={{ fontSize: 10.5, color: 'var(--cyan)', marginBottom: 6, fontWeight: 600 }}>
                  Contact Sheet 6 Frame QA (PNG render trực tiếp từ Engine)
                </div>
                <img
                  src={contactSheetUrl}
                  alt="Motion Contact Sheet"
                  style={{ width: '100%', maxHeight: 205, objectFit: 'contain', borderRadius: 6, background: '#090d16' }}
                />
              </div>
            )}

            <textarea
              className="glass-input mono"
              value={recipeJson}
              onChange={(e) => setRecipeJson(e.target.value)}
              spellCheck={false}
              style={{ flex: 1, minHeight: 160, resize: 'none', fontSize: 11, lineHeight: 1.45, padding: 10 }}
            />

            {error && <div style={{ fontSize: 11.5, color: 'var(--rose)' }}>{error}</div>}

            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 8 }}>
              <button className="glass-btn" disabled={busyPreview} onClick={() => void handlePreviewSheet()}>
                <Eye size={13} /> {busyPreview ? 'Đang render Contact Sheet...' : 'Xem trước Contact Sheet PNG'}
              </button>
              <button className="glass-btn glass-btn-primary" disabled={busyInsert || !project} onClick={() => void handleInsert()}>
                <Plus size={13} /> {busyInsert ? 'Đang tạo clip...' : 'Chèn Motion Clip tại Playhead'}
              </button>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
};
