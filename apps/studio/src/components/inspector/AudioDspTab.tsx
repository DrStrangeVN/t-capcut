import React, { useState } from 'react';
import { Sparkles, Volume2 } from 'lucide-react';
import { engineApi } from '../../engine/api';
import { useEditorStore } from '../../store/useEditorStore';
import { AudioRhythmPanel } from '../AudioRhythmPanel';
import type { InspectorClipProps } from './InspectorShared';

export const AudioDspTab: React.FC<
  InspectorClipProps & {
    smartRemixSelectedMusic: () => Promise<void>;
  }
> = ({
  clip,
  previewSelectedClip,
  commitCurrentProject,
  updateSelectedClip,
  smartRemixSelectedMusic,
}) => {
  const [audioSubTab, setAudioSubTab] = useState<'basic' | 'voice' | 'eq' | 'rhythm'>('basic');
  const [proBusy, setProBusy] = useState(false);
  const project = useEditorStore((s) => s.project);
  const setStatusMessage = useEditorStore((s) => s.setStatusMessage);

  const runProAudioMaster = async () => {
    if (!project || proBusy) return;
    setProBusy(true);
    try {
      const res = await engineApi.enhanceAudioPro({
        projectId: project.id,
        voiceIsolation: true,
        autoDucking: true,
        duckAmountDb: -12,
        loudnessTargetLufs: -14,
      });
      useEditorStore.setState({ project: res.project, history: res.history });
      setStatusMessage(
        `Studio Audio Pro: tách giọng ${res.voiceClipsEnhanced} clip, ducking ${res.musicClipsDucked} nhạc (${res.speechIntervalsCount} đoạn thoại, ${res.loudnessTargetLufs} LUFS)`
      );
    } catch (err) {
      setStatusMessage(`Lỗi Audio Pro: ${err instanceof Error ? err.message : String(err)}`);
    } finally {
      setProBusy(false);
    }
  };

  return (
    <>
      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(4, 1fr)', gap: 4 }}>
        {(
          [
            { id: 'basic', label: 'Basic' },
            { id: 'voice', label: 'Voice FX' },
            { id: 'eq', label: 'EQ' },
            { id: 'rhythm', label: '22 Nhịp' },
          ] as const
        ).map((st) => (
          <button
            key={st.id}
            className={`glass-btn ${audioSubTab === st.id ? 'glass-btn-active' : ''}`}
            style={{ fontSize: 10.5, padding: '6px 4px', justifyContent: 'center' }}
            onClick={() => setAudioSubTab(st.id)}
          >
            {st.label}
          </button>
        ))}
      </div>

      {audioSubTab === 'basic' && (
        <>
          <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: 11 }}>
            <span>Âm lượng (Live WebAudio)</span>
            <span className="mono">{Math.round(clip.audio.volume * 100)}%</span>
          </div>
          <input
            type="range"
            className="glass-slider"
            min={0}
            max={2}
            step={0.05}
            value={clip.audio.volume}
            onChange={(e) => {
              const vol = Number(e.target.value);
              previewSelectedClip((c) => {
                c.audio.volume = vol;
              });
            }}
            onPointerUp={() => void commitCurrentProject('Chỉnh âm lượng')}
          />

          <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: 11 }}>
            <span>Cân bằng Pan (L / R)</span>
            <span className="mono">{clip.audio.pan === 0 ? 'Center' : clip.audio.pan.toFixed(2)}</span>
          </div>
          <input
            type="range"
            className="glass-slider"
            min={-1}
            max={1}
            step={0.05}
            value={clip.audio.pan}
            onChange={(e) => {
              const pan = Number(e.target.value);
              previewSelectedClip((c) => {
                c.audio.pan = pan;
              });
            }}
            onPointerUp={() => void commitCurrentProject('Audio Pan')}
          />

          <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: 11 }}>
            <span>Fade In ({(clip.audio.fadeInUs / 1_000_000).toFixed(2)}s)</span>
            <span>Fade Out ({(clip.audio.fadeOutUs / 1_000_000).toFixed(2)}s)</span>
          </div>
          <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 8 }}>
            <input
              type="range"
              className="glass-slider"
              min={0}
              max={2_000_000}
              step={100_000}
              value={clip.audio.fadeInUs}
              onChange={(e) => {
                const v = Number(e.target.value);
                previewSelectedClip((c) => {
                  c.audio.fadeInUs = v;
                });
              }}
              onPointerUp={() => void commitCurrentProject('Fade In')}
            />
            <input
              type="range"
              className="glass-slider"
              min={0}
              max={2_000_000}
              step={100_000}
              value={clip.audio.fadeOutUs}
              onChange={(e) => {
                const v = Number(e.target.value);
                previewSelectedClip((c) => {
                  c.audio.fadeOutUs = v;
                });
              }}
              onPointerUp={() => void commitCurrentProject('Fade Out')}
            />
          </div>

          <label style={{ display: 'flex', alignItems: 'center', gap: 6, fontSize: 12 }}>
            <input
              type="checkbox"
              checked={Boolean(clip.audio.voiceIsolation)}
              onChange={(e) => {
                const vi = e.target.checked;
                void updateSelectedClip('Studio Voice Isolation', (c) => {
                  c.audio.voiceIsolation = vi;
                  if (vi) {
                    c.audio.denoise = true;
                    c.audio.voiceIsolationStrength = c.audio.voiceIsolationStrength ?? 0.85;
                  }
                });
              }}
            />
            Studio Voice Isolation (Tách giọng nói phòng thu)
          </label>
          <label style={{ display: 'flex', alignItems: 'center', gap: 6, fontSize: 12 }}>
            <input
              type="checkbox"
              checked={clip.audio.denoise}
              onChange={(e) => {
                const dn = e.target.checked;
                void updateSelectedClip('Khử ồn giọng nói', (c) => {
                  c.audio.denoise = dn;
                });
              }}
            />
            Khử tiếng ồn AI (RNNoise / FFmpeg FFT)
          </label>
          <label style={{ display: 'flex', alignItems: 'center', gap: 6, fontSize: 12 }}>
            <input
              type="checkbox"
              checked={clip.audio.autoDucking}
              onChange={(e) => {
                const dk = e.target.checked;
                void updateSelectedClip('Auto-Ducking', (c) => {
                  c.audio.autoDucking = dk;
                });
              }}
            />
            Auto-Ducking (Tự nhỏ nhạc -12 dB khi có thoại)
          </label>

          <button className="glass-btn glass-btn-primary" style={{ fontSize: 11 }} disabled={proBusy} onClick={() => void runProAudioMaster()}>
            <Volume2 size={13} /> {proBusy ? 'Đang xử lý Audio Pro...' : 'Master Audio Pro (Tách Giọng + Auto-Ducking -14 LUFS)'}
          </button>

          {clip.kind === 'audio' && (
            <button className="glass-btn glass-btn-primary" style={{ fontSize: 11 }} onClick={() => void smartRemixSelectedMusic()}>
              <Sparkles size={13} /> Smart Music Remix (Tự khớp độ dài + Outro)
            </button>
          )}
        </>
      )}

      {audioSubTab === 'voice' && (
        <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 6 }}>
          {(
            [
              { id: 'none', label: 'Gốc (Natural)' },
              { id: 'podcast', label: 'Podcast Studio' },
              { id: 'megaphone', label: 'Loa Phóng Thanh' },
              { id: 'deep', label: 'Giọng Trầm (Deep)' },
              { id: 'chipmunk', label: 'Sóc Nhí (Chipmunk)' },
              { id: 'robot', label: 'Robot Synth' },
            ] as const
          ).map((vp) => (
            <button
              key={vp.id}
              className={`glass-btn ${clip.audio.voicePreset === vp.id ? 'glass-btn-active' : ''}`}
              style={{ fontSize: 11, justifyContent: 'center', padding: '8px 6px' }}
              onClick={() =>
                void updateSelectedClip(`Voice ${vp.label}`, (c) => {
                  c.audio.voicePreset = vp.id;
                })
              }
            >
              {vp.label}
            </button>
          ))}
        </div>
      )}

      {audioSubTab === 'eq' && (
        <>
          <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 6 }}>
            <label style={{ display: 'flex', alignItems: 'center', gap: 5, fontSize: 11 }}>
              <input
                type="checkbox"
                checked={Boolean(clip.audio.compressorEnabled)}
                onChange={(e) => {
                  const val = e.target.checked;
                  void updateSelectedClip('Audio Compressor', (c) => {
                    c.audio.compressorEnabled = val;
                  });
                }}
              />
              Compressor
            </label>
            <label style={{ display: 'flex', alignItems: 'center', gap: 5, fontSize: 11 }}>
              <input
                type="checkbox"
                checked={Boolean(clip.audio.noiseGateEnabled)}
                onChange={(e) => {
                  const val = e.target.checked;
                  void updateSelectedClip('Noise Gate', (c) => {
                    c.audio.noiseGateEnabled = val;
                  });
                }}
              />
              Noise Gate
            </label>
          </div>

          <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: 11 }}>
            <span>Chỉnh Cao Độ (Pitch Semitones)</span>
            <span className="mono">{clip.audio.pitchSemitones ?? 0} st</span>
          </div>
          <input
            type="range"
            className="glass-slider"
            min={-12}
            max={12}
            step={1}
            value={clip.audio.pitchSemitones ?? 0}
            onChange={(e) => {
              const pVal = Number(e.target.value);
              previewSelectedClip((c) => {
                c.audio.pitchSemitones = pVal;
              });
            }}
            onPointerUp={() => void commitCurrentProject('Chỉnh Pitch Semitones')}
          />

          <div style={{ padding: 8, borderRadius: 10, background: 'var(--raised)', border: '1px solid var(--line)' }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: 10.5, fontWeight: 600, marginBottom: 6 }}>
              <span>5-Band Parametric EQ (dB)</span>
              <button
                style={{ background: 'none', border: 'none', color: 'var(--cyan)', cursor: 'pointer', fontSize: 10 }}
                onClick={() =>
                  void updateSelectedClip('Reset 5-Band EQ', (c) => {
                    c.audio.eqBands = [0, 0, 0, 0, 0];
                  })
                }
              >
                Flat
              </button>
            </div>
            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(5, 1fr)', gap: 6 }}>
              {(['80', '250', '1k', '4k', '12k'] as const).map((hz, idx) => {
                const val = clip.audio.eqBands?.[idx] ?? 0;
                return (
                  <div key={hz} style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', gap: 3 }}>
                    <span className="mono" style={{ fontSize: 9.5, color: 'var(--cyan)' }}>{val > 0 ? `+${val}` : val}</span>
                    <input
                      type="range"
                      min={-12}
                      max={12}
                      step={1}
                      value={val}
                      onChange={(e) => {
                        const gDb = Number(e.target.value);
                        previewSelectedClip((c) => {
                          const bands = [...(c.audio.eqBands ?? [0, 0, 0, 0, 0])] as [number, number, number, number, number];
                          bands[idx] = gDb;
                          c.audio.eqBands = bands;
                        });
                      }}
                      onPointerUp={() => void commitCurrentProject(`EQ ${hz}Hz`)}
                      style={{ writingMode: 'vertical-lr', direction: 'rtl', width: 22, height: 64 }}
                    />
                    <span className="mono" style={{ fontSize: 9, color: 'var(--text-secondary)' }}>{hz}</span>
                  </div>
                );
              })}
            </div>
          </div>
        </>
      )}

      {audioSubTab === 'rhythm' && <AudioRhythmPanel clip={clip} />}
    </>
  );
};
