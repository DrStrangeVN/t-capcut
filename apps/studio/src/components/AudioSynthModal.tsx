// language: TypeScript, file: apps/studio/src/components/AudioSynthModal.tsx, runtime: React 19, target: T-CapCut Studio
import React, { useEffect, useState } from 'react';
import { AudioWaveform, Music, Plus, Sparkles, Volume2, X } from 'lucide-react';
import { assetMediaUrl, engineApi } from '../engine/api';
import { playbackClock } from '../engine/PlaybackClock';
import { useEditorStore } from '../store/useEditorStore';

type SynthCatalog = Awaited<ReturnType<typeof engineApi.fetchSynthCatalog>>;

export const AudioSynthModal: React.FC<{ open: boolean; onClose: () => void }> = ({ open, onClose }) => {
  const project = useEditorStore((s) => s.project);
  const setStatusMessage = useEditorStore((s) => s.setStatusMessage);

  const [tab, setTab] = useState<'sfx' | 'music'>('sfx');
  const [catalog, setCatalog] = useState<SynthCatalog | null>(null);
  const [sfxCategory, setSfxCategory] = useState<string>('all');
  const [selectedSfx, setSelectedSfx] = useState<string>('whoosh');
  const [sfxDur, setSfxDur] = useState(0.65);
  const [sfxPitch, setSfxPitch] = useState(1.0);
  const [sfxIntensity, setSfxIntensity] = useState(0.85);
  const [seed, setSeed] = useState(42);

  const [selectedStyle, setSelectedStyle] = useState<string>('lofi');
  const [musicDur, setMusicDur] = useState(16);
  const [musicBpm, setMusicBpm] = useState(92);
  const [musicKey, setMusicKey] = useState('C');

  const [busy, setBusy] = useState(false);
  const [previewAudioUrl, setPreviewAudioUrl] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!open) return;
    void engineApi
      .fetchSynthCatalog()
      .then((c) => {
        setCatalog(c);
        if (c.sfx[0]) setSelectedSfx(c.sfx[0].id);
        if (c.music[0]) {
          setSelectedStyle(c.music[0].id);
          setMusicBpm(c.music[0].defaultBpm);
          setMusicKey(c.music[0].defaultKey);
        }
      })
      .catch((err) => setError(err instanceof Error ? err.message : String(err)));
  }, [open]);

  if (!open) return null;

  const sfxCategories = ['all', ...Array.from(new Set((catalog?.sfx ?? []).map((s) => s.category)))];
  const filteredSfx = (catalog?.sfx ?? []).filter((s) => sfxCategory === 'all' || s.category === sfxCategory);

  const handleGenerateSfx = async (insertToTimeline: boolean) => {
    setBusy(true);
    setError(null);
    try {
      const res = await engineApi.generateSynthSfx({
        kind: selectedSfx,
        durationSec: sfxDur,
        seed,
        pitch: sfxPitch,
        intensity: sfxIntensity,
        projectId: insertToTimeline ? project?.id : undefined,
        timelineStartUs: insertToTimeline ? playbackClock.getTimeUs() : undefined,
      });
      if (res.asset?.id) {
        setPreviewAudioUrl(assetMediaUrl(res.asset.id, 'source'));
      }
      if (res.project && res.history) {
        useEditorStore.setState({ project: res.project, history: res.history });
        setStatusMessage(`Đã tổng hợp & chèn SFX "${selectedSfx}" (${res.durationSec}s, 48kHz stereo WAV)`);
      } else {
        setStatusMessage(`Đã tổng hợp SFX "${selectedSfx}" -> ${res.filePath}`);
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setBusy(false);
    }
  };

  const handleComposeMusic = async (insertToTimeline: boolean) => {
    setBusy(true);
    setError(null);
    try {
      const res = await engineApi.composeSynthMusic({
        style: selectedStyle,
        durationSec: musicDur,
        bpm: musicBpm,
        seed,
        key: musicKey,
        intensity: sfxIntensity,
        projectId: insertToTimeline ? project?.id : undefined,
        timelineStartUs: insertToTimeline ? playbackClock.getTimeUs() : undefined,
      });
      if (res.asset?.id) {
        setPreviewAudioUrl(assetMediaUrl(res.asset.id, 'source'));
      }
      if (res.project && res.history) {
        useEditorStore.setState({ project: res.project, history: res.history });
        setStatusMessage(`Đã sáng tác & chèn nhạc nền "${selectedStyle}" (${res.bpm} BPM, ${res.durationSec}s)`);
      } else {
        setStatusMessage(`Đã sáng tác nhạc nền "${selectedStyle}" -> ${res.filePath}`);
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="v7-modal-backdrop" onClick={onClose}>
      <div
        className="liquid-glass-modal"
        onClick={(e) => e.stopPropagation()}
        style={{ width: 'min(840px, 95vw)', height: 'min(650px, 88vh)', padding: 20, display: 'flex', flexDirection: 'column', gap: 12 }}
      >
        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
            <AudioWaveform size={18} style={{ color: 'var(--cyan)' }} />
            <div>
              <div style={{ fontSize: 15, fontWeight: 700 }}>Procedural DSP SFX &amp; Algorithmic Music Synth (48kHz Offline)</div>
              <div style={{ fontSize: 11, color: 'var(--text-secondary)' }}>
                32 hiệu ứng SFX tổng hợp toán học + 6 phong cách nhạc nền sạch bản quyền 100% · Chèn thẳng vào Timeline
              </div>
            </div>
          </div>
          <button className="glass-btn" onClick={onClose}>
            <X size={14} />
          </button>
        </div>

        <div style={{ display: 'flex', gap: 6 }}>
          <button className={`glass-btn ${tab === 'sfx' ? 'glass-btn-active' : ''}`} onClick={() => setTab('sfx')}>
            <Volume2 size={13} /> 32 Hiệu Ứng SFX ({catalog?.sfxCount ?? 32})
          </button>
          <button className={`glass-btn ${tab === 'music' ? 'glass-btn-active' : ''}`} onClick={() => setTab('music')}>
            <Music size={13} /> 6 Phong Cách Nhạc Nền ({catalog?.musicCount ?? 6})
          </button>
        </div>

        {tab === 'sfx' ? (
          <div style={{ flex: 1, minHeight: 0, display: 'flex', flexDirection: 'column', gap: 10 }}>
            <div style={{ display: 'flex', gap: 5, flexWrap: 'wrap' }}>
              {sfxCategories.map((cat) => (
                <button
                  key={cat}
                  className={`glass-btn ${sfxCategory === cat ? 'glass-btn-active' : ''}`}
                  style={{ fontSize: 10.5, padding: '4px 9px', textTransform: 'capitalize' }}
                  onClick={() => setSfxCategory(cat)}
                >
                  {cat}
                </button>
              ))}
            </div>
            <div
              style={{
                flex: 1,
                overflowY: 'auto',
                display: 'grid',
                gridTemplateColumns: 'repeat(auto-fill, minmax(156px, 1fr))',
                gap: 6,
                padding: 8,
                borderRadius: 10,
                background: 'var(--raised)',
                border: '1px solid var(--line)',
              }}
            >
              {filteredSfx.map((item) => (
                <button
                  key={item.id}
                  className={`glass-btn ${selectedSfx === item.id ? 'glass-btn-active' : ''}`}
                  style={{ flexDirection: 'column', alignItems: 'flex-start', padding: '7px 9px', gap: 2 }}
                  onClick={() => {
                    setSelectedSfx(item.id);
                    setSfxDur(item.defaultDurationSec);
                  }}
                >
                  <span style={{ fontSize: 11.5, fontWeight: 600 }}>{item.label}</span>
                  <span className="mono" style={{ fontSize: 9.5, color: 'var(--text-secondary)' }}>
                    {item.category} · {item.defaultDurationSec}s
                  </span>
                </button>
              ))}
            </div>

            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(4, 1fr)', gap: 8 }}>
              <label style={{ fontSize: 11 }}>
                Thời lượng ({sfxDur.toFixed(2)}s)
                <input type="range" className="glass-slider" min={0.15} max={8} step={0.05} value={sfxDur} onChange={(e) => setSfxDur(Number(e.target.value))} />
              </label>
              <label style={{ fontSize: 11 }}>
                Cao độ Pitch ({sfxPitch.toFixed(2)}x)
                <input type="range" className="glass-slider" min={0.5} max={2} step={0.05} value={sfxPitch} onChange={(e) => setSfxPitch(Number(e.target.value))} />
              </label>
              <label style={{ fontSize: 11 }}>
                Cường độ ({Math.round(sfxIntensity * 100)}%)
                <input type="range" className="glass-slider" min={0.2} max={1} step={0.05} value={sfxIntensity} onChange={(e) => setSfxIntensity(Number(e.target.value))} />
              </label>
              <label style={{ fontSize: 11 }}>
                Seed biến thể
                <input type="number" className="glass-input" value={seed} onChange={(e) => setSeed(Number(e.target.value) || 1)} />
              </label>
            </div>
          </div>
        ) : (
          <div style={{ flex: 1, minHeight: 0, display: 'flex', flexDirection: 'column', gap: 10 }}>
            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(3, 1fr)', gap: 8 }}>
              {(catalog?.music ?? []).map((m) => (
                <button
                  key={m.id}
                  className={`glass-btn ${selectedStyle === m.id ? 'glass-btn-active' : ''}`}
                  style={{ flexDirection: 'column', alignItems: 'flex-start', padding: '12px 12px', gap: 4 }}
                  onClick={() => {
                    setSelectedStyle(m.id);
                    setMusicBpm(m.defaultBpm);
                    setMusicDur(m.defaultDurationSec);
                    setMusicKey(m.defaultKey);
                  }}
                >
                  <span style={{ fontSize: 12.5, fontWeight: 700 }}>{m.label}</span>
                  <span className="mono" style={{ fontSize: 10, color: 'var(--text-secondary)' }}>
                    {m.defaultBpm} BPM · Key {m.defaultKey} · {m.defaultDurationSec}s
                  </span>
                </button>
              ))}
            </div>

            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(4, 1fr)', gap: 8 }}>
              <label style={{ fontSize: 11 }}>
                Thời lượng ({musicDur}s)
                <input type="range" className="glass-slider" min={4} max={120} step={2} value={musicDur} onChange={(e) => setMusicDur(Number(e.target.value))} />
              </label>
              <label style={{ fontSize: 11 }}>
                Nhịp BPM ({musicBpm})
                <input type="range" className="glass-slider" min={60} max={165} step={1} value={musicBpm} onChange={(e) => setMusicBpm(Number(e.target.value))} />
              </label>
              <label style={{ fontSize: 11 }}>
                Giọng nhạc (Key)
                <select className="glass-select" value={musicKey} onChange={(e) => setMusicKey(e.target.value)}>
                  {['C', 'D', 'E', 'F', 'G', 'A', 'Bb', 'Am', 'Dm', 'Em', 'Fm'].map((k) => (
                    <option key={k} value={k}>
                      {k}
                    </option>
                  ))}
                </select>
              </label>
              <label style={{ fontSize: 11 }}>
                Seed giai điệu
                <input type="number" className="glass-input" value={seed} onChange={(e) => setSeed(Number(e.target.value) || 1)} />
              </label>
            </div>
          </div>
        )}

        {previewAudioUrl && (
          <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
            <span style={{ fontSize: 11, color: 'var(--cyan)' }}>Nghe thử:</span>
            <audio controls src={previewAudioUrl} style={{ height: 30, flex: 1 }} />
          </div>
        )}

        {error && <div style={{ fontSize: 11.5, color: 'var(--rose)' }}>{error}</div>}

        <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 8 }}>
          <button
            className="glass-btn"
            disabled={busy}
            onClick={() => void (tab === 'sfx' ? handleGenerateSfx(false) : handleComposeMusic(false))}
          >
            <Sparkles size={13} /> {busy ? 'Đang tổng hợp DSP...' : 'Tạo file WAV'}
          </button>
          <button
            className="glass-btn glass-btn-primary"
            disabled={busy || !project}
            onClick={() => void (tab === 'sfx' ? handleGenerateSfx(true) : handleComposeMusic(true))}
          >
            <Plus size={13} /> {busy ? 'Đang xử lý...' : 'Tạo & Chèn tại Playhead'}
          </button>
        </div>
      </div>
    </div>
  );
};
