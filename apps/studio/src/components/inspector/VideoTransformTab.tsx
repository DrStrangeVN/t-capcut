import React, { useState } from 'react';
import {
  Crosshair,
  Diamond,
  FlipHorizontal,
  FlipVertical,
  Maximize,
  Pipette,
  Sparkles,
  UserCheck,
} from 'lucide-react';
import {
  EASING_PRESETS,
  type BlendMode,
  type MaskShape,
} from '@t-capcut/schema';
import { BLEND_MODES, type InspectorClipProps } from './InspectorShared';

export const VideoTransformTab: React.FC<
  InspectorClipProps & {
    eyedropperActive: boolean;
    setEyedropperActive: (v: boolean) => void;
    objectSegmentMode: boolean;
    setObjectSegmentMode: (v: boolean) => void;
    setStatusMessage: (msg: string) => void;
    addKeyframeAtPlayhead: (prop: 'x' | 'y' | 'scaleX' | 'scaleY' | 'rotation' | 'opacity', val: number) => Promise<void>;
    runAiTask: (
      assetId: string,
      task: 'silence' | 'scenes' | 'beats' | 'transcribe' | 'matting' | 'face-track' | 'object-matting' | 'highlights' | 'remove-fillers' | 'stabilize' | 'upscale' | 'stem-separate'
    ) => Promise<void>;
  }
> = ({
  clip,
  previewSelectedClip,
  commitCurrentProject,
  updateSelectedClip,
  eyedropperActive,
  setEyedropperActive,
  objectSegmentMode,
  setObjectSegmentMode,
  setStatusMessage,
  addKeyframeAtPlayhead,
  runAiTask,
}) => {
  const [videoSubTab, setVideoSubTab] = useState<'basic' | 'remove_bg' | 'mask' | 'retouch'>('basic');

  return (
    <>
      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(4, 1fr)', gap: 4 }}>
        {(
          [
            { id: 'basic', label: 'Basic' },
            { id: 'remove_bg', label: 'Remove BG' },
            { id: 'mask', label: 'Mask' },
            { id: 'retouch', label: 'Retouch' },
          ] as const
        ).map((st) => (
          <button
            key={st.id}
            className={`glass-btn ${videoSubTab === st.id ? 'glass-btn-active' : ''}`}
            style={{ fontSize: 10, padding: '5px 3px', justifyContent: 'center' }}
            onClick={() => setVideoSubTab(st.id)}
          >
            {st.label}
          </button>
        ))}
      </div>

      {videoSubTab === 'basic' && (
        <>
          {(
            [
              { label: 'Vị trí X', prop: 'x', val: clip.transform.x, min: -1.5, max: 1.5, step: 0.01 },
              { label: 'Vị trí Y', prop: 'y', val: clip.transform.y, min: -1.5, max: 1.5, step: 0.01 },
              { label: 'Tỉ lệ Scale', prop: 'scaleX', val: clip.transform.scaleX, min: 0.1, max: 3, step: 0.02 },
              { label: 'Xoay (độ)', prop: 'rotation', val: clip.transform.rotation, min: -180, max: 180, step: 1 },
              { label: 'Độ mờ (Opacity)', prop: 'opacity', val: clip.transform.opacity, min: 0, max: 1, step: 0.02 },
            ] as const
          ).map((item) => (
            <div key={item.prop} style={{ display: 'flex', flexDirection: 'column', gap: 4 }}>
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', fontSize: 11 }}>
                <span>{item.label}</span>
                <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
                  <span className="mono">{item.val.toFixed(2)}</span>
                  <button
                    onClick={() => void addKeyframeAtPlayhead(item.prop, item.val)}
                    title="Thêm Keyframe tại Playhead"
                    style={{ background: 'none', border: 'none', color: 'var(--amber)', cursor: 'pointer', padding: 1 }}
                  >
                    <Diamond size={12} />
                  </button>
                </div>
              </div>
              <input
                type="range"
                className="glass-slider"
                min={item.min}
                max={item.max}
                step={item.step}
                value={item.val}
                onChange={(e) => {
                  const v = Number(e.target.value);
                  previewSelectedClip((c) => {
                    if (item.prop === 'scaleX') {
                      c.transform.scaleX = v;
                      c.transform.scaleY = v;
                    } else {
                      c.transform[item.prop] = v;
                    }
                  });
                }}
                onPointerUp={() => void commitCurrentProject(`Chỉnh ${item.label}`)}
              />
            </div>
          ))}

          <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 6 }}>
            <button
              className={`glass-btn ${clip.transform.flipH ? 'glass-btn-active' : ''}`}
              onClick={() =>
                void updateSelectedClip('Lật ngang Flip H', (c) => {
                  c.transform.flipH = !c.transform.flipH;
                })
              }
            >
              <FlipHorizontal size={13} /> Flip Ngang
            </button>
            <button
              className={`glass-btn ${clip.transform.flipV ? 'glass-btn-active' : ''}`}
              onClick={() =>
                void updateSelectedClip('Lật dọc Flip V', (c) => {
                  c.transform.flipV = !c.transform.flipV;
                })
              }
            >
              <FlipVertical size={13} /> Flip Dọc
            </button>
            {(clip.kind === 'video' || clip.kind === 'image') && (
              <button
                className={`glass-btn ${clip.transform.fillMode === 'cover' ? 'glass-btn-active' : ''}`}
                style={{ gridColumn: '1 / -1' }}
                onClick={() =>
                  void updateSelectedClip(
                    clip.transform.fillMode === 'cover' ? 'Vừa Khung (Fit)' : 'Lấp Đầy Khung (Cover)',
                    (c) => {
                      c.transform.fillMode = c.transform.fillMode === 'cover' ? 'fit' : 'cover';
                    }
                  )
                }
              >
                <Maximize size={13} color={clip.transform.fillMode === 'cover' ? '#22d3ee' : undefined} />
                <span>{clip.transform.fillMode === 'cover' ? 'Đang bật: Lấp Đầy Khung (Cover)' : 'Mặc định: Vừa Khung (Fit)'}</span>
              </button>
            )}
          </div>

          <div style={{ padding: 9, borderRadius: 12, background: 'var(--raised)', border: '1px solid var(--line)', display: 'flex', flexDirection: 'column', gap: 6 }}>
            <div style={{ fontSize: 11, fontWeight: 600 }}>Cắt Khung Hình (Crop L/R/T/B)</div>
            <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 6 }}>
              {(
                [
                  { label: 'Trái', key: 'cropLeft' },
                  { label: 'Phải', key: 'cropRight' },
                  { label: 'Trên', key: 'cropTop' },
                  { label: 'Dưới', key: 'cropBottom' },
                ] as const
              ).map((cr) => (
                <div key={cr.key} style={{ display: 'flex', flexDirection: 'column', gap: 2 }}>
                  <span style={{ fontSize: 10, color: 'var(--text-secondary)' }}>
                    {cr.label}: {Math.round(clip.transform[cr.key] * 100)}%
                  </span>
                  <input
                    type="range"
                    className="glass-slider"
                    min={0}
                    max={0.45}
                    step={0.01}
                    value={clip.transform[cr.key]}
                    onChange={(e) => {
                      const v = Number(e.target.value);
                      previewSelectedClip((c) => {
                        c.transform[cr.key] = v;
                      });
                    }}
                    onPointerUp={() => void commitCurrentProject(`Crop ${cr.label}`)}
                  />
                </div>
              ))}
            </div>
          </div>

          <div style={{ display: 'flex', flexDirection: 'column', gap: 4 }}>
            <label style={{ fontSize: 11 }}>Chế độ hòa trộn (Blend Mode)</label>
            <select
              className="glass-select"
              value={clip.transform.blendMode}
              onChange={(e) => {
                const bm = e.target.value as BlendMode;
                void updateSelectedClip(`Blend Mode ${bm}`, (c) => {
                  c.transform.blendMode = bm;
                });
              }}
            >
              {BLEND_MODES.map((m) => (
                <option key={m} value={m}>
                  {m.toUpperCase()}
                </option>
              ))}
            </select>
          </div>

          {(() => {
            const firstKf = Object.values(clip.keyframes).find((arr) => arr && arr.length > 0)?.[0];
            const [x1, y1, x2, y2] = firstKf?.easing ?? [0.42, 0, 0.58, 1];
            const sx = (v: number) => 10 + v * 80;
            const sy = (v: number) => 90 - v * 80;
            return (
              <div style={{ padding: 10, borderRadius: 12, background: 'var(--raised)', border: '1px solid var(--line)' }}>
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 6 }}>
                  <span style={{ fontSize: 11, fontWeight: 600 }}>Đồ thị Cubic Bezier</span>
                  <span className="mono" style={{ fontSize: 10, color: 'var(--cyan)' }}>
                    [{x1.toFixed(2)}, {y1.toFixed(2)}, {x2.toFixed(2)}, {y2.toFixed(2)}]
                  </span>
                </div>
                <svg viewBox="0 0 100 100" style={{ width: '100%', height: 76, background: 'rgba(0,0,0,0.35)', borderRadius: 8, marginBottom: 8 }}>
                  <line x1="10" y1="90" x2="90" y2="10" stroke="rgba(255,255,255,0.12)" strokeDasharray="3 3" />
                  <line x1="10" y1="90" x2={sx(x1)} y2={sy(y1)} stroke="#fbbf24" strokeWidth="1.2" />
                  <line x1="90" y1="10" x2={sx(x2)} y2={sy(y2)} stroke="#a78bfa" strokeWidth="1.2" />
                  <path
                    d={`M 10 90 C ${sx(x1)} ${sy(y1)}, ${sx(x2)} ${sy(y2)}, 90 10`}
                    fill="none"
                    stroke="#22d3ee"
                    strokeWidth="2.4"
                  />
                  <circle cx={sx(x1)} cy={sy(y1)} r="3.2" fill="#fbbf24" />
                  <circle cx={sx(x2)} cy={sy(y2)} r="3.2" fill="#a78bfa" />
                </svg>
                <div style={{ display: 'flex', flexWrap: 'wrap', gap: 4 }}>
                  {Object.entries(EASING_PRESETS).map(([name, pts]) => (
                    <button
                      key={name}
                      className="glass-btn"
                      style={{ fontSize: 10, padding: '4px 7px' }}
                      onClick={() => {
                        void updateSelectedClip(`Easing ${name}`, (c) => {
                          Object.values(c.keyframes).forEach((list) =>
                            list?.forEach((k) => {
                              k.easing = pts;
                            })
                          );
                        });
                      }}
                    >
                      {name}
                    </button>
                  ))}
                </div>
              </div>
            );
          })()}
        </>
      )}

      {videoSubTab === 'remove_bg' && (
        <>
          <div style={{ padding: 10, borderRadius: 12, background: 'rgba(34,211,238,0.08)', border: '1px solid rgba(34,211,238,0.28)', display: 'flex', flexDirection: 'column', gap: 7 }}>
            <div style={{ fontSize: 11.5, fontWeight: 700, color: 'var(--cyan)', display: 'flex', alignItems: 'center', gap: 5 }}>
              <UserCheck size={13} /> Tách Nền Thông Minh (Auto Cutout / SAM)
            </div>
            <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 5 }}>
              <button
                className="glass-btn glass-btn-primary"
                style={{ fontSize: 10.5 }}
                disabled={!clip.assetId}
                onClick={() => clip.assetId && void runAiTask(clip.assetId, 'matting')}
              >
                <Sparkles size={11} /> Auto Portrait Cutout
              </button>
              <button
                className={`glass-btn ${objectSegmentMode ? 'glass-btn-active' : ''}`}
                style={{ fontSize: 10.5 }}
                disabled={!clip.assetId}
                onClick={() => {
                  setObjectSegmentMode(!objectSegmentMode);
                  if (!objectSegmentMode) setStatusMessage('Bấm trực tiếp vào vật thể trên Video Player để tách!');
                }}
              >
                <Crosshair size={11} /> Click-to-Segment
              </button>
            </div>
            <label style={{ display: 'flex', alignItems: 'center', gap: 6, fontSize: 11.5 }}>
              <input
                type="checkbox"
                checked={clip.aiMattingEnabled}
                onChange={(e) => {
                  const val = e.target.checked;
                  void updateSelectedClip('Bật/tắt AI Matting', (c) => {
                    c.aiMattingEnabled = val;
                  });
                }}
              />
              Kích hoạt lớp Alpha AI Matting
            </label>
          </div>

          <div style={{ padding: 10, borderRadius: 12, background: 'var(--raised)', border: '1px solid var(--line)', display: 'flex', flexDirection: 'column', gap: 8 }}>
            <label style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', fontSize: 12, fontWeight: 600 }}>
              <span>Phông Xanh (Chroma Key)</span>
              <input
                type="checkbox"
                checked={clip.chromaKey.enabled}
                onChange={(e) => {
                  const en = e.target.checked;
                  void updateSelectedClip('Toggle Chroma Key', (c) => {
                    c.chromaKey.enabled = en;
                  });
                }}
              />
            </label>
            <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', fontSize: 11 }}>
              <span>Màu khóa</span>
              <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
                <button
                  className={`glass-btn ${eyedropperActive ? 'glass-btn-active' : ''}`}
                  style={{ padding: '4px 8px', fontSize: 10.5 }}
                  onClick={() => setEyedropperActive(!eyedropperActive)}
                >
                  <Pipette size={11} /> Hút màu
                </button>
                <input
                  type="color"
                  value={clip.chromaKey.colorHex}
                  onChange={(e) => {
                    const hex = e.target.value;
                    void updateSelectedClip('Chroma Color', (c) => {
                      c.chromaKey.colorHex = hex;
                    });
                  }}
                />
              </div>
            </div>
            <div style={{ fontSize: 11 }}>Độ tương đồng ({clip.chromaKey.similarity.toFixed(2)})</div>
            <input
              type="range"
              className="glass-slider"
              min={0.05}
              max={0.8}
              step={0.01}
              value={clip.chromaKey.similarity}
              onChange={(e) => {
                const v = Number(e.target.value);
                previewSelectedClip((c) => {
                  c.chromaKey.similarity = v;
                });
              }}
              onPointerUp={() => void commitCurrentProject('Chroma Similarity')}
            />
            <div style={{ fontSize: 11 }}>Làm mịn viền ({clip.chromaKey.smoothness.toFixed(2)})</div>
            <input
              type="range"
              className="glass-slider"
              min={0.01}
              max={0.6}
              step={0.01}
              value={clip.chromaKey.smoothness}
              onChange={(e) => {
                const v = Number(e.target.value);
                previewSelectedClip((c) => {
                  c.chromaKey.smoothness = v;
                });
              }}
              onPointerUp={() => void commitCurrentProject('Chroma Smoothness')}
            />
            <div style={{ fontSize: 11 }}>Khử ám viền Spill ({clip.chromaKey.spillSuppression.toFixed(2)})</div>
            <input
              type="range"
              className="glass-slider"
              min={0}
              max={1}
              step={0.02}
              value={clip.chromaKey.spillSuppression}
              onChange={(e) => {
                const v = Number(e.target.value);
                previewSelectedClip((c) => {
                  c.chromaKey.spillSuppression = v;
                });
              }}
              onPointerUp={() => void commitCurrentProject('Chroma Spill Suppression')}
            />
          </div>
        </>
      )}

      {videoSubTab === 'mask' && (
        <div style={{ padding: 10, borderRadius: 12, background: 'var(--raised)', border: '1px solid var(--line)', display: 'flex', flexDirection: 'column', gap: 8 }}>
          <div style={{ fontSize: 12, fontWeight: 600 }}>Mặt Nạ (Mask Shape)</div>
          <select
            className="glass-select"
            value={clip.mask.shape}
            onChange={(e) => {
              const sh = e.target.value as MaskShape;
              void updateSelectedClip(`Mask ${sh}`, (c) => {
                c.mask.shape = sh;
              });
            }}
          >
            <option value="none">Không dùng Mask</option>
            <option value="circle">Hình Tròn (Circle)</option>
            <option value="rectangle">Hình Chữ Nhật (Rect)</option>
            <option value="heart">Trái Tim (Heart SDF)</option>
            <option value="star">Ngôi Sao (Star SDF)</option>
            <option value="linear">Chia đôi (Linear)</option>
            <option value="mirror">Gương (Mirror)</option>
          </select>
          <div style={{ fontSize: 11 }}>Feather ({clip.mask.feather.toFixed(2)})</div>
          <input
            type="range"
            className="glass-slider"
            min={0}
            max={0.3}
            step={0.01}
            value={clip.mask.feather}
            onChange={(e) => {
              const v = Number(e.target.value);
              previewSelectedClip((c) => {
                c.mask.feather = v;
              });
            }}
            onPointerUp={() => void commitCurrentProject('Mask Feather')}
          />
          <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 6 }}>
            <div>
              <div style={{ fontSize: 10 }}>Rộng ({clip.mask.width.toFixed(2)})</div>
              <input
                type="range"
                className="glass-slider"
                min={0.1}
                max={1}
                step={0.02}
                value={clip.mask.width}
                onChange={(e) => {
                  const v = Number(e.target.value);
                  previewSelectedClip((c) => {
                    c.mask.width = v;
                  });
                }}
                onPointerUp={() => void commitCurrentProject('Mask Width')}
              />
            </div>
            <div>
              <div style={{ fontSize: 10 }}>Cao ({clip.mask.height.toFixed(2)})</div>
              <input
                type="range"
                className="glass-slider"
                min={0.1}
                max={1}
                step={0.02}
                value={clip.mask.height}
                onChange={(e) => {
                  const v = Number(e.target.value);
                  previewSelectedClip((c) => {
                    c.mask.height = v;
                  });
                }}
                onPointerUp={() => void commitCurrentProject('Mask Height')}
              />
            </div>
          </div>
          <div style={{ fontSize: 11 }}>Xoay Mask ({clip.mask.rotation}°)</div>
          <input
            type="range"
            className="glass-slider"
            min={-180}
            max={180}
            step={1}
            value={clip.mask.rotation}
            onChange={(e) => {
              const v = Number(e.target.value);
              previewSelectedClip((c) => {
                c.mask.rotation = v;
              });
            }}
            onPointerUp={() => void commitCurrentProject('Mask Rotation')}
          />
          <label style={{ display: 'flex', alignItems: 'center', gap: 6, fontSize: 11.5 }}>
            <input
              type="checkbox"
              checked={clip.mask.inverted}
              onChange={(e) => {
                const inv = e.target.checked;
                void updateSelectedClip('Đảo Mask', (c) => {
                  c.mask.inverted = inv;
                });
              }}
            />
            Đảo ngược Mask (Invert)
          </label>
        </div>
      )}

      {videoSubTab === 'retouch' && (
        <div style={{ padding: 10, borderRadius: 12, background: 'var(--raised)', border: '1px solid var(--line)', display: 'flex', flexDirection: 'column', gap: 8 }}>
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
            <span style={{ fontSize: 12, fontWeight: 700, color: 'var(--rose)' }}>Làm Đẹp Khuôn Mặt &amp; Da (Retouch)</span>
            <button
              className="glass-btn"
              style={{ padding: '3px 7px', fontSize: 10 }}
              onClick={() =>
                void updateSelectedClip('Reset Retouch', (c) => {
                  c.retouch = { smoothSkin: 0, brighten: 0, glow: 0 };
                })
              }
            >
              Reset
            </button>
          </div>
          {(
            [
              { key: 'smoothSkin', label: 'Mịn da tự nhiên (Smooth Skin)' },
              { key: 'brighten', label: 'Sáng tông da (Brighten)' },
              { key: 'glow', label: 'Rạng rỡ hào quang (Beauty Glow)' },
            ] as const
          ).map((item) => {
            const val = clip.retouch?.[item.key] ?? 0;
            return (
              <div key={item.key} style={{ display: 'flex', flexDirection: 'column', gap: 3 }}>
                <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: 11 }}>
                  <span>{item.label}</span>
                  <span className="mono">{Math.round(val * 100)}%</span>
                </div>
                <input
                  type="range"
                  className="glass-slider"
                  min={0}
                  max={1}
                  step={0.02}
                  value={val}
                  onChange={(e) => {
                    const v = Number(e.target.value);
                    previewSelectedClip((c) => {
                      c.retouch = {
                        smoothSkin: c.retouch?.smoothSkin ?? 0,
                        brighten: c.retouch?.brighten ?? 0,
                        glow: c.retouch?.glow ?? 0,
                        [item.key]: v,
                      };
                    });
                  }}
                  onPointerUp={() => void commitCurrentProject(`Retouch ${item.key}`)}
                />
              </div>
            );
          })}
        </div>
      )}
    </>
  );
};
