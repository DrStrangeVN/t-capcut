import React, { useMemo, useRef, useState } from 'react';
import { Download, Plus, Scissors, Trash2, Upload, Wand2 } from 'lucide-react';
import { US_PER_SEC, type Clip, type MediaAsset } from '@t-capcut/schema';
import { engineApi } from '../../engine/api';
import { useLazyTextCatalog } from '../../engine/lazyCatalogs';
import { useEditorStore } from '../../store/useEditorStore';
import { BakedThumb } from '../BakedThumb';
import {
  FavoriteButton,
  VaultSourceFilter,
  catPillStyle,
  matchesPresetSearch,
  matchesVaultSource,
} from './StudioPanelShared';

function pickSwatchBgForHex(hex?: string | null): string {
  if (!hex || !hex.startsWith('#')) return '#0f172a';
  const clean = hex.slice(1);
  const full = clean.length === 3 ? clean.split('').map((c) => c + c).join('') : clean.slice(0, 6);
  if (full.length !== 6) return '#0f172a';
  const toLin = (v: number) => {
    const s = v / 255;
    return s <= 0.03928 ? s / 12.92 : Math.pow((s + 0.055) / 1.055, 2.4);
  };
  const r = Number.parseInt(full.slice(0, 2), 16);
  const g = Number.parseInt(full.slice(2, 4), 16);
  const b = Number.parseInt(full.slice(4, 6), 16);
  if (Number.isNaN(r) || Number.isNaN(g) || Number.isNaN(b)) return '#0f172a';
  const fgLum = 0.2126 * toLin(r) + 0.7152 * toLin(g) + 0.0722 * toLin(b);
  // WCAG relative luminance of #0f172a (~0.0085) vs #f8fafc (~0.9554); pick whichever maximizes contrast ratio
  const darkLum = 0.0085;
  const lightLum = 0.9554;
  const darkRatio = (Math.max(fgLum, darkLum) + 0.05) / (Math.min(fgLum, darkLum) + 0.05);
  const lightRatio = (Math.max(fgLum, lightLum) + 0.05) / (Math.min(fgLum, lightLum) + 0.05);
  return lightRatio > darkRatio ? '#f8fafc' : '#0f172a';
}

const PresetColorSwatch: React.FC<{ color?: string | null }> = ({ color }) => {
  const fg = color || '#ffffff';
  const swatchBg = pickSwatchBgForHex(fg);
  return (
    <span
      aria-hidden="true"
      style={{
        display: 'inline-flex',
        alignItems: 'center',
        justifyContent: 'center',
        minWidth: 22,
        height: 18,
        padding: '0 5px',
        borderRadius: 5,
        fontSize: 10,
        fontWeight: 800,
        letterSpacing: '-0.02em',
        backgroundColor: swatchBg,
        color: fg,
        border: '1px solid var(--line2)',
        flexShrink: 0,
      }}
    >
      Aa
    </span>
  );
};

interface TextCaptionsTabProps {
  mode: 'text' | 'captions';
  activeAsset: MediaAsset | null;
  selectedClip: Clip | null;
  searchQuery: string;
  q: string;
  onlyFavorites: boolean;
  vaultSource: 'all' | 'capcut' | 'studio';
  setVaultSource: (v: 'all' | 'capcut' | 'studio') => void;
  visibleLimit: number;
  setVisibleLimit: React.Dispatch<React.SetStateAction<number>>;
}

export const TextCaptionsTab: React.FC<TextCaptionsTabProps> = ({
  mode,
  activeAsset,
  selectedClip,
  searchQuery,
  q,
  onlyFavorites,
  vaultSource,
  setVaultSource,
  visibleLimit,
  setVisibleLimit,
}) => {
  const srtInputRef = useRef<HTMLInputElement | null>(null);
  const [textSubTab, setTextSubTab] = useState<'styles' | 'templates'>('styles');
  const [textCat, setTextCat] = useState<string>('all');

  const textBundle = useLazyTextCatalog(true);

  const project = useEditorStore((s) => s.project);
  const health = useEditorStore((s) => s.health);
  const favoritePresetIds = useEditorStore((s) => s.favoritePresetIds);
  const toggleFavoritePreset = useEditorStore((s) => s.toggleFavoritePreset);
  const addTextPresetClip = useEditorStore((s) => s.addTextPresetClip);
  const addTextTemplateClip = useEditorStore((s) => s.addTextTemplateClip);
  const applyKaraokeStyleAll = useEditorStore((s) => s.applyKaraokeStyleAll);
  const generateCaptionsFromTranscript = useEditorStore((s) => s.generateCaptionsFromTranscript);
  const deleteTranscriptSegmentFromVideo = useEditorStore((s) => s.deleteTranscriptSegmentFromVideo);
  const translateSelectedSubtitle = useEditorStore((s) => s.translateSelectedSubtitle);
  const downloadWhisperModel = useEditorStore((s) => s.downloadWhisperModel);
  const runAiTask = useEditorStore((s) => s.runAiTask);
  const setPlayheadUs = useEditorStore((s) => s.setPlayheadUs);
  const commitProject = useEditorStore((s) => s.commitProject);
  const setStatusMessage = useEditorStore((s) => s.setStatusMessage);

  const filteredText = useMemo(() => {
    if (!textBundle) return [];
    return textBundle.catalog.filter(
      (t) =>
        matchesVaultSource(t.id, vaultSource) &&
        (textCat === 'all' || t.category === textCat) &&
        matchesPresetSearch(t.id, t.name, `${t.desc} ${t.categoryLabel}`, q, onlyFavorites, favoritePresetIds)
    );
  }, [textBundle, textCat, q, onlyFavorites, favoritePresetIds, vaultSource]);

  const srtInputEl = (
    <input
      ref={srtInputRef}
      type="file"
      accept=".srt"
      style={{ display: 'none' }}
      onChange={async (e) => {
        const file = e.target.files?.[0];
        if (!file || !project) return;
        const text = await file.text();
        const { segments } = await engineApi.parseSrt(text);
        const next = JSON.parse(JSON.stringify(project)) as typeof project;
        const targetAsset = activeAsset ?? Object.values(next.assets)[0];
        if (targetAsset) {
          targetAsset.transcript = segments;
          await commitProject('Import SRT Transcript', next);
          await generateCaptionsFromTranscript(targetAsset.id);
        } else {
          setStatusMessage(`Đã đọc ${segments.length} dòng SRT.`);
        }
        e.target.value = '';
      }}
    />
  );

  if (!textBundle) {
    return (
      <div style={{ padding: 18, textAlign: 'center', fontSize: 11.5, color: 'var(--text-secondary)' }}>
        Đang tải kho kiểu chữ &amp; phụ đề Karaoke...
      </div>
    );
  }

  if (mode === 'captions') {
    const karaokePresets = textBundle.catalog.filter((p) => p.category === 'karaoke');
    return (
      <>
        {srtInputEl}
        <div style={{ padding: 10, borderRadius: 12, background: 'var(--raised)', border: '1px solid var(--line2)', display: 'flex', flexDirection: 'column', gap: 7 }}>
          <div style={{ fontSize: 11.5, fontWeight: 700, color: 'var(--cyan)' }}>Tạo Phụ Đề &amp; Song Ngữ (Whisper large-v3-turbo)</div>
          <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 6 }}>
            <button
              className="glass-btn glass-btn-primary"
              style={{ fontSize: 11 }}
              disabled={!activeAsset}
              onClick={() => activeAsset && void generateCaptionsFromTranscript(activeAsset.id)}
            >
              <Wand2 size={12} /> Auto Captions
            </button>
            <button className="glass-btn" style={{ fontSize: 11 }} onClick={() => srtInputRef.current?.click()}>
              <Upload size={12} /> Nhập .SRT / .ASS
            </button>
          </div>
          <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 6 }}>
            <button
              className="glass-btn"
              style={{ fontSize: 10.5 }}
              disabled={!activeAsset}
              onClick={() => activeAsset && void runAiTask(activeAsset.id, 'remove-fillers')}
            >
              <Scissors size={11} color="#f59e0b" /> Xóa Từ Thừa
            </button>
            <button
              className="glass-btn"
              style={{ fontSize: 10.5 }}
              disabled={selectedClip?.kind !== 'text'}
              onClick={() => void translateSelectedSubtitle('en')}
            >
              Dịch Song Ngữ VI/EN
            </button>
          </div>
          <div style={{ padding: 7, borderRadius: 9, background: 'rgba(34,211,238,0.08)', border: '1px solid rgba(34,211,238,0.25)', display: 'flex', flexDirection: 'column', gap: 5 }}>
            <div style={{ fontSize: 10, color: 'var(--text-secondary)' }}>
              Whisper ASR: <strong style={{ color: 'var(--text)' }}>{health?.ai.whisperModelPath ? health.ai.whisperModelPath.split('/').pop() : 'Chưa tải model Tiếng Việt'}</strong>
            </div>
            <button
              className="glass-btn"
              style={{ fontSize: 10.5, justifyContent: 'center' }}
              onClick={() => void downloadWhisperModel('large-v3-turbo-q5_0', true)}
            >
              <Download size={11} color="#22d3ee" /> 1-Click Cài Whisper large-v3-turbo + CoreML
            </button>
          </div>
          {!activeAsset && (
            <div style={{ fontSize: 10.5, color: 'var(--text-secondary)' }}>Hãy nhập video hoặc tạo TTS để Auto-Captions nhận diện giọng nói.</div>
          )}
        </div>

        <div style={{ fontSize: 11, fontWeight: 700, color: 'var(--amber)' }}>Mẫu Phụ Đề Karaoke Viral ({karaokePresets.length} kiểu)</div>
        {karaokePresets.map((preset) => (
          <div
            key={preset.id}
            style={{
              padding: 9,
              borderRadius: 12,
              background: 'var(--raised)',
              border: '1px solid var(--line)',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'space-between',
              gap: 6,
            }}
          >
            <div style={{ minWidth: 0 }}>
              <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
                <PresetColorSwatch color={preset.style.karaokeActiveColor || preset.style.color} />
                <div style={{ fontSize: 12, fontWeight: 700, color: 'var(--text)', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                  {preset.name}
                </div>
              </div>
              <div style={{ fontSize: 10, color: 'var(--text-secondary)', marginTop: 2 }}>{preset.desc}</div>
            </div>
            <div style={{ display: 'flex', gap: 4 }}>
              <button className="glass-btn" style={{ padding: '4px 7px', fontSize: 10.5 }} onClick={() => void applyKaraokeStyleAll(preset)}>
                Áp All
              </button>
              <button className="glass-btn glass-btn-primary" style={{ padding: '4px 7px', fontSize: 10.5 }} onClick={() => void addTextPresetClip(preset)}>
                <Plus size={12} />
              </button>
            </div>
          </div>
        ))}

        {activeAsset?.transcript && activeAsset.transcript.length > 0 && (
          <div style={{ display: 'flex', flexDirection: 'column', gap: 5, marginTop: 4 }}>
            <div style={{ fontSize: 11, fontWeight: 700, color: 'var(--cyan)' }}>Transcript Rough-Cut ({activeAsset.transcript.length} câu)</div>
            {activeAsset.transcript.slice(0, 12).map((seg) => (
              <div
                key={seg.id}
                onClick={() => setPlayheadUs(seg.startUs)}
                style={{
                  padding: 7,
                  borderRadius: 9,
                  background: 'var(--raised)',
                  fontSize: 11,
                  cursor: 'pointer',
                  display: 'flex',
                  justifyContent: 'space-between',
                  gap: 6,
                }}
              >
                <span>
                  <strong className="mono" style={{ fontSize: 9.5, color: 'var(--cyan)', marginRight: 6 }}>
                    {(seg.startUs / US_PER_SEC).toFixed(1)}s
                  </strong>
                  {seg.text}
                </span>
                <button
                  className="glass-btn"
                  style={{ padding: '2px 5px' }}
                  onClick={(e) => {
                    e.stopPropagation();
                    void deleteTranscriptSegmentFromVideo(seg.startUs, seg.endUs, seg.text);
                  }}
                >
                  <Trash2 size={11} color="#fb7185" />
                </button>
              </div>
            ))}
          </div>
        )}
      </>
    );
  }

  return (
    <>
      {srtInputEl}
      <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 6 }}>
        <button className={`glass-btn ${textSubTab === 'styles' ? 'glass-btn-active' : ''}`} style={{ fontSize: 11 }} onClick={() => setTextSubTab('styles')}>
          Kiểu Chữ ({textBundle.catalog.length})
        </button>
        <button className={`glass-btn ${textSubTab === 'templates' ? 'glass-btn-active' : ''}`} style={{ fontSize: 11 }} onClick={() => setTextSubTab('templates')}>
          Mẫu Chữ Đôi ({textBundle.templates.length})
        </button>
      </div>
      {textSubTab === 'templates' ? (
        <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 7 }}>
          {textBundle.templates
            .filter((tt) => !searchQuery.trim() || tt.name.toLowerCase().includes(searchQuery.toLowerCase()) || tt.titleText.toLowerCase().includes(searchQuery.toLowerCase()))
            .map((tt) => (
              <div
                key={tt.id}
                draggable
                onDragStart={(e) => {
                  e.dataTransfer.setData('application/x-tcapcut-preset', JSON.stringify({ kind: 'textTemplate', preset: tt }));
                }}
                className="v7-card"
                style={{ overflow: 'hidden', display: 'flex', flexDirection: 'column', cursor: 'grab' }}
              >
                <BakedThumb kind="textTemplate" preset={tt} height={52} />
                <div style={{ padding: 7, display: 'flex', flexDirection: 'column', gap: 4, flex: 1 }}>
                  <div style={{ fontSize: 11, fontWeight: 700, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{tt.name}</div>
                  <button className="glass-btn" style={{ padding: '3px 6px', fontSize: 10, marginTop: 'auto' }} onClick={() => void addTextTemplateClip(tt)}>
                    <Plus size={11} /> Chèn
                  </button>
                </div>
              </div>
            ))}
        </div>
      ) : (
        <>
          <div style={{ display: 'flex', gap: 6 }}>
            <button className="glass-btn" style={{ flex: 1 }} onClick={() => srtInputRef.current?.click()}>
              <Upload size={12} /> Nhập .SRT
            </button>
            {activeAsset && (
              <button className="glass-btn" style={{ flex: 1 }} onClick={() => void generateCaptionsFromTranscript(activeAsset.id)}>
                <Wand2 size={12} color="#fbbf24" /> Auto-Captions
              </button>
            )}
          </div>
          <VaultSourceFilter
            vaultSource={vaultSource}
            onChange={(sid) => {
              setVaultSource(sid);
              setVisibleLimit(48);
            }}
          />
          <div style={{ display: 'flex', gap: 4, flexWrap: 'wrap' }}>
            {textBundle.categories.map((c) => (
              <button key={c.id} style={catPillStyle(textCat === c.id)} onClick={() => { setTextCat(c.id); setVisibleLimit(48); }}>
                {c.label}
              </button>
            ))}
          </div>

          {filteredText.slice(0, visibleLimit).map((preset) => (
            <div
              key={preset.id}
              draggable
              onDragStart={(e) => {
                e.dataTransfer.setData('application/x-tcapcut-preset', JSON.stringify({ kind: 'text', preset }));
              }}
              style={{
                padding: 9,
                borderRadius: 12,
                background: 'var(--raised)',
                border: '1px solid var(--line)',
                display: 'flex',
                flexDirection: 'column',
                gap: 6,
                cursor: 'grab',
              }}
            >
              <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 6 }}>
                <div style={{ minWidth: 0 }}>
                  <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
                    <PresetColorSwatch color={preset.style.karaokeActiveColor || preset.style.color} />
                    <div style={{ fontSize: 12, fontWeight: 700, color: 'var(--text)', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                      {preset.name}
                    </div>
                  </div>
                  <div style={{ fontSize: 10, color: 'var(--text-secondary)', marginTop: 2 }}>{preset.desc}</div>
                </div>
                <div style={{ display: 'flex', alignItems: 'center', gap: 4 }}>
                  <FavoriteButton id={preset.id} favoritePresetIds={favoritePresetIds} onToggle={toggleFavoritePreset} />
                  {preset.category === 'karaoke' && (
                    <button
                      className="glass-btn"
                      style={{ padding: '4px 6px', fontSize: 10 }}
                      title="Áp dụng phong cách Karaoke này cho tất cả phụ đề"
                      onClick={() => void applyKaraokeStyleAll(preset)}
                    >
                      Áp All
                    </button>
                  )}
                  <button className="glass-btn glass-btn-primary" style={{ padding: '4px 8px', fontSize: 11 }} onClick={() => void addTextPresetClip(preset)}>
                    <Plus size={12} />
                  </button>
                </div>
              </div>
            </div>
          ))}
          {filteredText.length > visibleLimit && (
            <button className="glass-btn" style={{ justifyContent: 'center', fontSize: 11 }} onClick={() => setVisibleLimit((v) => v + 48)}>
              Xem thêm kiểu chữ (+48 · còn {filteredText.length - visibleLimit})
            </button>
          )}
        </>
      )}
    </>
  );
};
