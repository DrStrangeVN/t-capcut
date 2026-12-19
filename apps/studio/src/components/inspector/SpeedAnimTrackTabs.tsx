import React, { useRef, useState } from 'react';
import { Crosshair, Trash2 } from 'lucide-react';
import { US_PER_SEC, computeDurationFromSpeed } from '@t-capcut/schema';
import {
  ANIM_COMBO_LIST,
  ANIM_IN_LIST,
  ANIM_OUT_LIST,
  SPEED_PRESETS,
  type InspectorClipProps,
} from './InspectorShared';

export const SpeedTab: React.FC<InspectorClipProps> = ({
  clip,
  previewSelectedClip,
  commitCurrentProject,
  updateSelectedClip,
}) => {
  const draggingSpeedIdx = useRef<number | null>(null);
  return (
    <>
      <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: 11 }}>
        <span>Tốc độ phát</span>
        <span className="mono">{clip.speed.rate.toFixed(2)}x</span>
      </div>
      <input
        type="range"
        className="glass-slider"
        min={0.2}
        max={8}
        step={0.1}
        value={clip.speed.rate}
        onChange={(e) => {
          const rate = Number(e.target.value);
          previewSelectedClip((c) => {
            c.speed.mode = 'uniform';
            c.speed.rate = rate;
            c.durationUs = computeDurationFromSpeed(c.sourceDurationUs, c.speed);
          });
        }}
        onPointerUp={() => void commitCurrentProject(`Speed ${clip.speed.rate}x`)}
      />
      <label style={{ display: 'flex', alignItems: 'center', gap: 6, fontSize: 12 }}>
        <input
          type="checkbox"
          checked={clip.speed.reverse}
          onChange={(e) => {
            const rev = e.target.checked;
            void updateSelectedClip('Đảo ngược video (Reverse)', (c) => {
              c.speed.reverse = rev;
            });
          }}
        />
        Phát ngược (Reverse)
      </label>

      <div style={{ fontSize: 11, fontWeight: 600, marginTop: 4 }}>Đồ thị Speed Curve (Kéo điểm để chỉnh)</div>
      {(() => {
        const pts = [...clip.speed.curvePoints].sort((a, b) => a.position - b.position);
        const toY = (spd: number) => 92 - ((Math.min(5, Math.max(0.2, spd)) - 0.2) / 4.8) * 84;
        const fromY = (py: number) => Number((0.2 + ((92 - py) / 84) * 4.8).toFixed(2));
        const poly = pts.map((p) => `${p.position * 100},${toY(p.speed)}`).join(' ');
        return (
          <svg
            viewBox="0 0 100 100"
            style={{ width: '100%', height: 90, background: 'rgba(0,0,0,0.4)', borderRadius: 10 }}
            onPointerMove={(e) => {
              if (draggingSpeedIdx.current === null) return;
              const rect = e.currentTarget.getBoundingClientRect();
              const y = Math.min(92, Math.max(8, ((e.clientY - rect.top) / rect.height) * 100));
              const spd = Math.max(0.2, Math.min(5, fromY(y)));
              const idx = draggingSpeedIdx.current;
              previewSelectedClip((c) => {
                c.speed.mode = 'curve';
                c.speed.presetName = 'custom';
                const nextPts = [...c.speed.curvePoints].sort((a, b) => a.position - b.position);
                if (nextPts[idx]) nextPts[idx] = { ...nextPts[idx], speed: spd };
                c.speed.curvePoints = nextPts;
                c.durationUs = computeDurationFromSpeed(c.sourceDurationUs, c.speed);
              });
            }}
            onPointerUp={() => {
              if (draggingSpeedIdx.current !== null) {
                draggingSpeedIdx.current = null;
                void commitCurrentProject('Chỉnh Speed Curve');
              }
            }}
          >
            <line x1="0" y1={toY(1)} x2="100" y2={toY(1)} stroke="rgba(255,255,255,0.16)" strokeDasharray="3 3" />
            <polyline points={poly} fill="none" stroke="#22d3ee" strokeWidth="2.2" />
            {pts.map((pt, i) => (
              <circle
                key={i}
                cx={pt.position * 100}
                cy={toY(pt.speed)}
                r="4"
                fill="#fbbf24"
                style={{ cursor: 'ns-resize' }}
                onPointerDown={(e) => {
                  e.stopPropagation();
                  draggingSpeedIdx.current = i;
                }}
              />
            ))}
          </svg>
        );
      })()}

      <div style={{ fontSize: 11, fontWeight: 600, marginTop: 4 }}>Speed Curve Presets (Chuẩn CapCut)</div>
      <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 6 }}>
        {SPEED_PRESETS.map((sp) => (
          <button
            key={sp.id}
            className={`glass-btn ${clip.speed.presetName === sp.id ? 'glass-btn-active' : ''}`}
            onClick={() =>
              void updateSelectedClip(`Speed Curve ${sp.label}`, (c) => {
                c.speed.mode = 'curve';
                c.speed.presetName = sp.id;
                c.speed.curvePoints = sp.points;
                c.durationUs = computeDurationFromSpeed(c.sourceDurationUs, c.speed);
              })
            }
          >
            {sp.label}
          </button>
        ))}
      </div>
    </>
  );
};

export const AnimationTab: React.FC<InspectorClipProps> = ({
  clip,
  previewSelectedClip,
  commitCurrentProject,
  updateSelectedClip,
}) => {
  const [animSubTab, setAnimSubTab] = useState<'in' | 'out' | 'combo'>('in');
  return (
    <>
      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(3, 1fr)', gap: 4 }}>
        {(
          [
            { id: 'in', label: 'In (Vào)' },
            { id: 'out', label: 'Out (Ra)' },
            { id: 'combo', label: 'Combo' },
          ] as const
        ).map((st) => (
          <button
            key={st.id}
            className={`glass-btn ${animSubTab === st.id ? 'glass-btn-active' : ''}`}
            style={{ fontSize: 10.5, padding: '6px 4px', justifyContent: 'center' }}
            onClick={() => setAnimSubTab(st.id)}
          >
            {st.label}
          </button>
        ))}
      </div>

      {animSubTab === 'in' && (
        <>
          <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: 11 }}>
            <span>Thời lượng vào (Duration)</span>
            <span className="mono">{((clip.animation?.inDurationUs ?? 500_000) / US_PER_SEC).toFixed(2)}s</span>
          </div>
          <input
            type="range"
            className="glass-slider"
            min={0.15}
            max={3.0}
            step={0.05}
            value={(clip.animation?.inDurationUs ?? 500_000) / US_PER_SEC}
            onChange={(e) => {
              const durUs = Math.round(Number(e.target.value) * US_PER_SEC);
              previewSelectedClip((c) => {
                c.animation = { ...(c.animation ?? {}), inDurationUs: durUs };
              });
            }}
            onPointerUp={() => void commitCurrentProject('Animation In Duration')}
          />
          <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 6 }}>
            {ANIM_IN_LIST.map((item) => {
              const active = (clip.animation?.in ?? 'none') === item.id;
              return (
                <button
                  key={item.id}
                  className={`glass-btn ${active ? 'glass-btn-active' : ''}`}
                  style={{ fontSize: 11, justifyContent: 'center', padding: '7px 6px' }}
                  onClick={() =>
                    void updateSelectedClip(`Anim In ${item.label}`, (c) => {
                      c.animation = { ...(c.animation ?? {}), in: item.id };
                    })
                  }
                >
                  {item.label}
                </button>
              );
            })}
          </div>
        </>
      )}

      {animSubTab === 'out' && (
        <>
          <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: 11 }}>
            <span>Thời lượng ra (Duration)</span>
            <span className="mono">{((clip.animation?.outDurationUs ?? 500_000) / US_PER_SEC).toFixed(2)}s</span>
          </div>
          <input
            type="range"
            className="glass-slider"
            min={0.15}
            max={3.0}
            step={0.05}
            value={(clip.animation?.outDurationUs ?? 500_000) / US_PER_SEC}
            onChange={(e) => {
              const durUs = Math.round(Number(e.target.value) * US_PER_SEC);
              previewSelectedClip((c) => {
                c.animation = { ...(c.animation ?? {}), outDurationUs: durUs };
              });
            }}
            onPointerUp={() => void commitCurrentProject('Animation Out Duration')}
          />
          <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 6 }}>
            {ANIM_OUT_LIST.map((item) => {
              const active = (clip.animation?.out ?? 'none') === item.id;
              return (
                <button
                  key={item.id}
                  className={`glass-btn ${active ? 'glass-btn-active' : ''}`}
                  style={{ fontSize: 11, justifyContent: 'center', padding: '7px 6px' }}
                  onClick={() =>
                    void updateSelectedClip(`Anim Out ${item.label}`, (c) => {
                      c.animation = { ...(c.animation ?? {}), out: item.id };
                    })
                  }
                >
                  {item.label}
                </button>
              );
            })}
          </div>
        </>
      )}

      {animSubTab === 'combo' && (
        <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 6 }}>
          {ANIM_COMBO_LIST.map((item) => {
            const active = (clip.animation?.combo ?? 'none') === item.id;
            return (
              <button
                key={item.id}
                className={`glass-btn ${active ? 'glass-btn-active' : ''}`}
                style={{ fontSize: 11, justifyContent: 'center', padding: '7px 6px' }}
                onClick={() =>
                  void updateSelectedClip(`Anim Combo ${item.label}`, (c) => {
                    c.animation = { ...(c.animation ?? {}), combo: item.id };
                  })
                }
              >
                {item.label}
              </button>
            );
          })}
        </div>
      )}
    </>
  );
};

export const TrackingTab: React.FC<
  Pick<InspectorClipProps, 'clip' | 'updateSelectedClip'> & {
    playheadUs: number;
    runAiTask: (
      assetId: string,
      task: 'silence' | 'scenes' | 'beats' | 'transcribe' | 'matting' | 'face-track' | 'object-matting' | 'highlights' | 'remove-fillers' | 'stabilize' | 'upscale' | 'stem-separate'
    ) => Promise<void>;
  }
> = ({ clip, updateSelectedClip, playheadUs, runAiTask }) => (
  <div style={{ padding: 10, borderRadius: 12, background: 'var(--raised)', border: '1px solid var(--line)', display: 'flex', flexDirection: 'column', gap: 8 }}>
    <div style={{ fontSize: 12, fontWeight: 700, color: 'var(--cyan)', display: 'flex', alignItems: 'center', gap: 6 }}>
      <Crosshair size={13} /> Motion Tracking (Bám Chuyển Động)
    </div>
    <div style={{ fontSize: 10.5, color: 'var(--text-secondary)', lineHeight: 1.4 }}>
      Tạo điểm bám chuyển động cho Sticker / Text hoặc dùng Apple Vision Auto-Reframe.
    </div>
    <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 6 }}>
      <button
        className="glass-btn glass-btn-primary"
        style={{ fontSize: 10.5 }}
        onClick={() => {
          const localUs = Math.max(0, Math.min(clip.durationUs, playheadUs - clip.timelineStartUs));
          void updateSelectedClip('Thêm điểm Motion Track', (c) => {
            const list = [...(c.motionTrackPoints ?? [])];
            list.push({ timeUs: localUs, x: 0.5, y: 0.5, scale: 1 });
            list.sort((a, b) => a.timeUs - b.timeUs);
            c.motionTrackPoints = list;
          });
        }}
      >
        + Thêm Điểm Track
      </button>
      <button
        className="glass-btn"
        style={{ fontSize: 10.5 }}
        disabled={!clip.assetId}
        onClick={() => clip.assetId && void runAiTask(clip.assetId, 'face-track')}
      >
        Auto Face Track
      </button>
    </div>
    {(clip.motionTrackPoints ?? []).length === 0 ? (
      <div style={{ padding: 12, textAlign: 'center', fontSize: 11, color: 'var(--text-secondary)' }}>
        Chưa có điểm Track trên clip này.
      </div>
    ) : (
      <div style={{ display: 'flex', flexDirection: 'column', gap: 5 }}>
        {(clip.motionTrackPoints ?? []).map((pt, idx) => (
          <div key={idx} style={{ padding: 7, borderRadius: 8, background: 'var(--raised)', display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 6, fontSize: 10.5 }}>
            <span className="mono" style={{ color: 'var(--cyan)' }}>{(pt.timeUs / US_PER_SEC).toFixed(2)}s</span>
            <span className="mono">X:{pt.x.toFixed(2)} Y:{pt.y.toFixed(2)}</span>
            <button
              className="glass-btn"
              style={{ padding: '2px 5px' }}
              onClick={() =>
                void updateSelectedClip('Xóa điểm Track', (c) => {
                  c.motionTrackPoints = (c.motionTrackPoints ?? []).filter((_, i) => i !== idx);
                })
              }
            >
              <Trash2 size={10} color="#fb7185" />
            </button>
          </div>
        ))}
        <button
          className="glass-btn"
          style={{ fontSize: 10.5 }}
          onClick={() =>
            void updateSelectedClip('Reset Tracking', (c) => {
              c.motionTrackPoints = [];
            })
          }
        >
          Xóa Toàn Bộ Điểm Track
        </button>
      </div>
    )}
  </div>
);
