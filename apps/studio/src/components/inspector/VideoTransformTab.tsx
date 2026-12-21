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
  createDefaultRetouch,
  createDefaultSubjectStroke,
  evaluateBezierMaskAtTime,
  presetBezierPolygon,
  type BlendMode,
  type MaskShape,
} from '@t-capcut/schema';
import { engineApi } from '../../engine/api';
import { playbackClock } from '../../engine/PlaybackClock';
import { useEditorStore } from '../../store/useEditorStore';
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
  const [analyzingRetouch, setAnalyzingRetouch] = useState(false);
  const project = useEditorStore((s) => s.project);
  const systemFonts = useEditorStore((s) => s.systemFonts);
  const brushMaskErase = useEditorStore((s) => s.brushMaskErase);
  const setBrushMaskErase = useEditorStore((s) => s.setBrushMaskErase);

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

          {/* v11 P0.4: Subject Stroke Outline around Matted Subject */}
          <div style={{ padding: 10, borderRadius: 12, background: 'var(--raised)', border: '1px solid var(--line)', display: 'flex', flexDirection: 'column', gap: 7 }}>
            <label style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', fontSize: 12, fontWeight: 600 }}>
              <span>Viền Chủ Thể (Subject Stroke)</span>
              <input
                type="checkbox"
                checked={Boolean(clip.subjectStroke?.enabled)}
                onChange={(e) => {
                  const en = e.target.checked;
                  void updateSelectedClip('Bật/tắt Subject Stroke', (c) => {
                    c.subjectStroke = { ...createDefaultSubjectStroke(), ...(c.subjectStroke ?? {}), enabled: en };
                    if (en) c.aiMattingEnabled = true;
                  });
                }}
              />
            </label>
            <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 6, fontSize: 11 }}>
              <span>Màu viền</span>
              <div style={{ display: 'flex', alignItems: 'center', gap: 4 }}>
                {['#ffffff', '#facc15', '#22d3ee', '#f43f5e', '#a855f7'].map((col) => (
                  <button
                    key={col}
                    onClick={() =>
                      void updateSelectedClip('Màu Subject Stroke', (c) => {
                        c.subjectStroke = { ...createDefaultSubjectStroke(), ...(c.subjectStroke ?? {}), enabled: true, color: col };
                        c.aiMattingEnabled = true;
                      })
                    }
                    style={{
                      width: 16,
                      height: 16,
                      borderRadius: '50%',
                      background: col,
                      border: clip.subjectStroke?.color === col ? '2px solid var(--accent)' : '1px solid rgba(255,255,255,0.3)',
                      cursor: 'pointer',
                    }}
                  />
                ))}
                <input
                  type="color"
                  value={clip.subjectStroke?.color ?? '#ffffff'}
                  onChange={(e) => {
                    const hex = e.target.value;
                    void updateSelectedClip('Màu Subject Stroke', (c) => {
                      c.subjectStroke = { ...createDefaultSubjectStroke(), ...(c.subjectStroke ?? {}), color: hex };
                    });
                  }}
                />
              </div>
            </div>
            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(3, 1fr)', gap: 4 }}>
              {(['solid', 'dashed', 'glow'] as const).map((st) => (
                <button
                  key={st}
                  className={`glass-btn ${(clip.subjectStroke?.style ?? 'solid') === st ? 'glass-btn-active' : ''}`}
                  style={{ fontSize: 10, padding: '4px 4px', justifyContent: 'center' }}
                  onClick={() =>
                    void updateSelectedClip(`Stroke ${st}`, (c) => {
                      c.subjectStroke = { ...createDefaultSubjectStroke(), ...(c.subjectStroke ?? {}), style: st, enabled: true };
                      c.aiMattingEnabled = true;
                    })
                  }
                >
                  {st === 'solid' ? 'Liền nét' : st === 'dashed' ? 'Nét đứt' : 'Phát sáng'}
                </button>
              ))}
            </div>
            <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: 10.5 }}>
              <span>Độ dày viền</span>
              <span className="mono">{Math.round(clip.subjectStroke?.width ?? 8)}px</span>
            </div>
            <input
              type="range"
              className="glass-slider"
              min={1}
              max={36}
              step={1}
              value={clip.subjectStroke?.width ?? 8}
              onChange={(e) => {
                const wPx = Number(e.target.value);
                previewSelectedClip((c) => {
                  c.subjectStroke = { ...createDefaultSubjectStroke(), ...(c.subjectStroke ?? {}), width: wPx };
                });
              }}
              onPointerUp={() => void commitCurrentProject('Subject Stroke Width')}
            />
            <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: 10.5 }}>
              <span>Độ rõ viền (Opacity)</span>
              <span className="mono">{Math.round((clip.subjectStroke?.opacity ?? 1) * 100)}%</span>
            </div>
            <input
              type="range"
              className="glass-slider"
              min={0.1}
              max={1}
              step={0.05}
              value={clip.subjectStroke?.opacity ?? 1}
              onChange={(e) => {
                const op = Number(e.target.value);
                previewSelectedClip((c) => {
                  c.subjectStroke = { ...createDefaultSubjectStroke(), ...(c.subjectStroke ?? {}), opacity: op };
                });
              }}
              onPointerUp={() => void commitCurrentProject('Subject Stroke Opacity')}
            />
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
                if (sh === 'bezier' && (!c.mask.bezierPoints || c.mask.bezierPoints.length < 3)) {
                  c.mask.bezierPoints = presetBezierPolygon('oval');
                  c.mask.bezierClosed = true;
                }
                if (sh === 'text' && !c.mask.textMask) {
                  c.mask.textMask = {
                    text: 'T-CAPCUT',
                    fontFamily: 'Inter',
                    fontSize: 120,
                    fontWeight: 900,
                    letterSpacing: 2,
                    lineHeight: 1.1,
                    align: 'center',
                  };
                }
                if (sh === 'brush' && !c.mask.brushMask) {
                  c.mask.brushMask = { strokes: [], defaultRadius: 0.05 };
                }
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
            <option value="bezier">Đường cong Bezier (Pen Path)</option>
            <option value="text">Mặt Nạ Chữ (Text Mask)</option>
            <option value="brush">Cọ Vẽ Tự Do (Brush Mask)</option>
          </select>
          {clip.mask.shape === 'text' && (
            <div style={{ padding: 8, borderRadius: 10, background: 'rgba(167,139,250,0.08)', border: '1px solid rgba(167,139,250,0.28)', display: 'flex', flexDirection: 'column', gap: 6 }}>
              <div style={{ fontSize: 10.5, fontWeight: 700, color: 'var(--indigo)' }}>
                Text Mask · Hiển thị video xuyên qua nét chữ
              </div>
              <input
                className="glass-input"
                style={{ fontSize: 11.5 }}
                value={clip.mask.textMask?.text ?? 'T-CAPCUT'}
                onChange={(e) => {
                  const val = e.target.value;
                  previewSelectedClip((c) => {
                    c.mask.textMask = {
                      text: val,
                      fontFamily: c.mask.textMask?.fontFamily ?? 'Inter',
                      fontSize: c.mask.textMask?.fontSize ?? 120,
                      fontWeight: c.mask.textMask?.fontWeight ?? 900,
                      letterSpacing: c.mask.textMask?.letterSpacing ?? 2,
                      lineHeight: c.mask.textMask?.lineHeight ?? 1.1,
                      align: c.mask.textMask?.align ?? 'center',
                    };
                  });
                }}
                onBlur={() => void commitCurrentProject('Text Mask Content')}
                placeholder="Nhập chữ làm mặt nạ..."
              />
              <div style={{ display: 'grid', gridTemplateColumns: '1fr 90px', gap: 5 }}>
                <select
                  className="glass-select"
                  style={{ fontSize: 10.5 }}
                  value={clip.mask.textMask?.fontFamily ?? 'Inter'}
                  onChange={(e) => {
                    const ff = e.target.value;
                    void updateSelectedClip('Text Mask Font', (c) => {
                      c.mask.textMask = {
                        text: c.mask.textMask?.text ?? 'T-CAPCUT',
                        fontFamily: ff,
                        fontSize: c.mask.textMask?.fontSize ?? 120,
                        fontWeight: c.mask.textMask?.fontWeight ?? 900,
                        letterSpacing: c.mask.textMask?.letterSpacing ?? 2,
                        lineHeight: c.mask.textMask?.lineHeight ?? 1.1,
                        align: c.mask.textMask?.align ?? 'center',
                      };
                    });
                  }}
                >
                  {systemFonts.slice(0, 30).map((fn) => (
                    <option key={fn} value={fn}>
                      {fn}
                    </option>
                  ))}
                </select>
                <select
                  className="glass-select"
                  style={{ fontSize: 10.5 }}
                  value={clip.mask.textMask?.align ?? 'center'}
                  onChange={(e) => {
                    const al = e.target.value as 'left' | 'center' | 'right';
                    void updateSelectedClip('Text Mask Align', (c) => {
                      c.mask.textMask = {
                        text: c.mask.textMask?.text ?? 'T-CAPCUT',
                        fontFamily: c.mask.textMask?.fontFamily ?? 'Inter',
                        fontSize: c.mask.textMask?.fontSize ?? 120,
                        fontWeight: c.mask.textMask?.fontWeight ?? 900,
                        letterSpacing: c.mask.textMask?.letterSpacing ?? 2,
                        lineHeight: c.mask.textMask?.lineHeight ?? 1.1,
                        align: al,
                      };
                    });
                  }}
                >
                  <option value="left">Trái</option>
                  <option value="center">Giữa</option>
                  <option value="right">Phải</option>
                </select>
              </div>
              <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 6 }}>
                <div>
                  <div style={{ fontSize: 10 }}>Cỡ chữ ({clip.mask.textMask?.fontSize ?? 120})</div>
                  <input
                    type="range"
                    className="glass-slider"
                    min={28}
                    max={260}
                    step={4}
                    value={clip.mask.textMask?.fontSize ?? 120}
                    onChange={(e) => {
                      const fs = Number(e.target.value);
                      previewSelectedClip((c) => {
                        c.mask.textMask = {
                          text: c.mask.textMask?.text ?? 'T-CAPCUT',
                          fontFamily: c.mask.textMask?.fontFamily ?? 'Inter',
                          fontSize: fs,
                          fontWeight: c.mask.textMask?.fontWeight ?? 900,
                          letterSpacing: c.mask.textMask?.letterSpacing ?? 2,
                          lineHeight: c.mask.textMask?.lineHeight ?? 1.1,
                          align: c.mask.textMask?.align ?? 'center',
                        };
                      });
                    }}
                    onPointerUp={() => void commitCurrentProject('Text Mask Size')}
                  />
                </div>
                <div>
                  <div style={{ fontSize: 10 }}>Giãn chữ ({clip.mask.textMask?.letterSpacing ?? 2})</div>
                  <input
                    type="range"
                    className="glass-slider"
                    min={-8}
                    max={32}
                    step={1}
                    value={clip.mask.textMask?.letterSpacing ?? 2}
                    onChange={(e) => {
                      const ls = Number(e.target.value);
                      previewSelectedClip((c) => {
                        c.mask.textMask = {
                          text: c.mask.textMask?.text ?? 'T-CAPCUT',
                          fontFamily: c.mask.textMask?.fontFamily ?? 'Inter',
                          fontSize: c.mask.textMask?.fontSize ?? 120,
                          fontWeight: c.mask.textMask?.fontWeight ?? 900,
                          letterSpacing: ls,
                          lineHeight: c.mask.textMask?.lineHeight ?? 1.1,
                          align: c.mask.textMask?.align ?? 'center',
                        };
                      });
                    }}
                    onPointerUp={() => void commitCurrentProject('Text Mask Spacing')}
                  />
                </div>
              </div>
            </div>
          )}
          {clip.mask.shape === 'brush' && (
            <div style={{ padding: 8, borderRadius: 10, background: 'rgba(52,211,153,0.08)', border: '1px solid rgba(52,211,153,0.28)', display: 'flex', flexDirection: 'column', gap: 6 }}>
              <div style={{ fontSize: 10.5, fontWeight: 700, color: 'var(--green)' }}>
                Brush Mask · Giữ chuột &amp; tô trực tiếp lên Video Player ({clip.mask.brushMask?.strokes?.length ?? 0} nét)
              </div>
              <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 5 }}>
                <button
                  className={`glass-btn ${!brushMaskErase ? 'glass-btn-active' : ''}`}
                  style={{ fontSize: 10.5, justifyContent: 'center' }}
                  onClick={() => setBrushMaskErase(false)}
                >
                  Cọ Tô (Paint)
                </button>
                <button
                  className={`glass-btn ${brushMaskErase ? 'glass-btn-active' : ''}`}
                  style={{ fontSize: 10.5, justifyContent: 'center' }}
                  onClick={() => setBrushMaskErase(true)}
                >
                  Cục Tẩy (Erase)
                </button>
              </div>
              <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: 10 }}>
                <span>Kích thước đầu cọ</span>
                <span className="mono">{Math.round((clip.mask.brushMask?.defaultRadius ?? 0.05) * 100)}%</span>
              </div>
              <input
                type="range"
                className="glass-slider"
                min={0.01}
                max={0.2}
                step={0.005}
                value={clip.mask.brushMask?.defaultRadius ?? 0.05}
                onChange={(e) => {
                  const r = Number(e.target.value);
                  previewSelectedClip((c) => {
                    c.mask.brushMask = {
                      strokes: c.mask.brushMask?.strokes ?? [],
                      defaultRadius: r,
                    };
                  });
                }}
                onPointerUp={() => void commitCurrentProject('Brush Mask Radius')}
              />
              <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 5 }}>
                <button
                  className="glass-btn"
                  style={{ fontSize: 10, justifyContent: 'center' }}
                  disabled={!clip.mask.brushMask?.strokes?.length}
                  onClick={() =>
                    void updateSelectedClip('Hoàn tác nét Brush', (c) => {
                      const arr = c.mask.brushMask?.strokes ?? [];
                      c.mask.brushMask = {
                        strokes: arr.slice(0, -1),
                        defaultRadius: c.mask.brushMask?.defaultRadius ?? 0.05,
                      };
                    })
                  }
                >
                  Hoàn tác 1 nét
                </button>
                <button
                  className="glass-btn"
                  style={{ fontSize: 10, justifyContent: 'center' }}
                  disabled={!clip.mask.brushMask?.strokes?.length}
                  onClick={() =>
                    void updateSelectedClip('Xóa toàn bộ Brush Mask', (c) => {
                      c.mask.brushMask = {
                        strokes: [],
                        defaultRadius: c.mask.brushMask?.defaultRadius ?? 0.05,
                      };
                    })
                  }
                >
                  Xóa hết nét
                </button>
              </div>
            </div>
          )}
          {clip.mask.shape === 'bezier' && (
            <div style={{ padding: 8, borderRadius: 10, background: 'rgba(34,211,238,0.08)', border: '1px solid rgba(34,211,238,0.24)', display: 'flex', flexDirection: 'column', gap: 6 }}>
              <div style={{ fontSize: 10.5, fontWeight: 700, color: 'var(--cyan)' }}>
                Bezier Pen Path · Kéo trực tiếp đỉnh trên Video Player
              </div>
              <div style={{ display: 'grid', gridTemplateColumns: 'repeat(3, 1fr)', gap: 4 }}>
                {(['oval', 'pill', 'heart', 'star', 'arrow', 'speech'] as const).map((preset) => (
                  <button
                    key={preset}
                    className="glass-btn"
                    style={{ fontSize: 10, padding: '3px 4px', justifyContent: 'center' }}
                    onClick={() =>
                      void updateSelectedClip(`Bezier Preset ${preset}`, (c) => {
                        c.mask.shape = 'bezier';
                        c.mask.bezierPoints = presetBezierPolygon(preset);
                        c.mask.bezierClosed = true;
                      })
                    }
                  >
                    {preset}
                  </button>
                ))}
              </div>
              <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: 10 }}>
                <span>Co giãn viền (Expand)</span>
                <span className="mono">{(clip.mask.expand ?? 0).toFixed(2)}</span>
              </div>
              <input
                type="range"
                className="glass-slider"
                min={-0.25}
                max={0.25}
                step={0.01}
                value={clip.mask.expand ?? 0}
                onChange={(e) => {
                  const ex = Number(e.target.value);
                  previewSelectedClip((c) => {
                    c.mask.expand = ex;
                  });
                }}
                onPointerUp={() => void commitCurrentProject('Bezier Mask Expand')}
              />
              <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 5 }}>
                <button
                  className="glass-btn glass-btn-primary"
                  style={{ fontSize: 10, justifyContent: 'center' }}
                  onClick={() => {
                    const localUs = Math.max(0, playbackClock.getTimeUs() - clip.timelineStartUs);
                    const curPts = evaluateBezierMaskAtTime(clip.mask, localUs);
                    void updateSelectedClip('Thêm Keyframe Bezier Mask', (c) => {
                      const kfs = [...(c.mask.bezierKeyframes ?? [])].filter((k) => Math.abs(k.timeUs - localUs) > 40_000);
                      kfs.push({ timeUs: localUs, points: curPts.length >= 3 ? curPts : presetBezierPolygon('oval') });
                      kfs.sort((a, b) => a.timeUs - b.timeUs);
                      c.mask.bezierKeyframes = kfs;
                    });
                    setStatusMessage(`Đã ghi Bezier Mask keyframe tại ${(localUs / 1_000_000).toFixed(2)}s`);
                  }}
                >
                  <Diamond size={11} /> + Keyframe ({clip.mask.bezierKeyframes?.length ?? 0})
                </button>
                <button
                  className="glass-btn"
                  style={{ fontSize: 10, justifyContent: 'center' }}
                  disabled={!clip.mask.bezierKeyframes?.length}
                  onClick={() =>
                    void updateSelectedClip('Xóa Bezier Keyframes', (c) => {
                      c.mask.bezierKeyframes = [];
                    })
                  }
                >
                  Xóa KF
                </button>
              </div>
            </div>
          )}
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
            <span style={{ fontSize: 11.5, fontWeight: 700, color: 'var(--rose)' }}>3D Face Mesh &amp; Body Retouch</span>
            <button
              className="glass-btn"
              style={{ padding: '3px 7px', fontSize: 10 }}
              onClick={() =>
                void updateSelectedClip('Reset Retouch', (c) => {
                  c.retouch = createDefaultRetouch();
                })
              }
            >
              Reset
            </button>
          </div>
          <button
            className="glass-btn glass-btn-primary"
            style={{ fontSize: 10.5, justifyContent: 'center' }}
            disabled={!project || !clip.assetId || analyzingRetouch}
            onClick={() => {
              if (!project || !clip.assetId) return;
              setAnalyzingRetouch(true);
              void engineApi
                .analyzeRetouchLandmarks({ projectId: project.id, clipId: clip.id, sampleFps: 10 })
                .then((res) => {
                  useEditorStore.setState({ project: res.project, history: res.history });
                  setStatusMessage(`Đã quét 3D Face/Body Landmarks (${res.frameCount} frame)`);
                })
                .catch((err) => setStatusMessage(`Lỗi phân tích Retouch: ${err instanceof Error ? err.message : String(err)}`))
                .finally(() => setAnalyzingRetouch(false));
            }}
          >
            <Sparkles size={11} /> {analyzingRetouch ? 'Đang quét Apple Vision 3D...' : clip.retouch?.landmarksPath ? 'Đã khóa 3D Face/Body Landmarks ✓' : 'Quét Apple Vision 3D Landmarks'}
          </button>

          <div style={{ fontSize: 10, fontWeight: 700, color: 'var(--muted)', textTransform: 'uppercase' }}>Làn Da &amp; Ánh Sáng</div>
          {(
            [
              { key: 'smoothSkin', label: 'Mịn da Bilateral (Smooth)' },
              { key: 'brighten', label: 'Sáng tông da (Brighten)' },
              { key: 'glow', label: 'Hào quang mềm (Glow)' },
              { key: 'teethWhiten', label: 'Làm trắng răng (Teeth)' },
              { key: 'eyeBrighten', label: 'Sáng mắt (Eye Bright)' },
            ] as const
          ).map((item) => {
            const val = clip.retouch?.[item.key] ?? 0;
            return (
              <div key={item.key} style={{ display: 'flex', flexDirection: 'column', gap: 2 }}>
                <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: 10.5 }}>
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
                      c.retouch = { ...createDefaultRetouch(), ...(c.retouch ?? {}), [item.key]: v };
                    });
                  }}
                  onPointerUp={() => void commitCurrentProject(`Retouch ${item.key}`)}
                />
              </div>
            );
          })}

          <div style={{ fontSize: 10, fontWeight: 700, color: 'var(--muted)', textTransform: 'uppercase', marginTop: 4 }}>Điêu Khắc Mặt &amp; Dáng (3D Sculpt)</div>
          {(
            [
              { key: 'faceSlim', label: 'Thon gọn mặt (Face Slim)' },
              { key: 'jawSlim', label: 'Gọt hàm V-Line (Jaw)' },
              { key: 'noseSlim', label: 'Thon mũi (Nose Slim)' },
              { key: 'eyeEnlarge', label: 'Mở to mắt (Eye Enlarge)' },
              { key: 'bodySlim', label: 'Thon dáng (Body Slim)' },
              { key: 'legLengthen', label: 'Kéo dài chân (Leg)' },
            ] as const
          ).map((item) => {
            const val = clip.retouch?.[item.key] ?? 0;
            return (
              <div key={item.key} style={{ display: 'flex', flexDirection: 'column', gap: 2 }}>
                <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: 10.5 }}>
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
                      c.retouch = { ...createDefaultRetouch(), ...(c.retouch ?? {}), [item.key]: v };
                    });
                  }}
                  onPointerUp={() => void commitCurrentProject(`Retouch ${item.key}`)}
                />
              </div>
            );
          })}

          <div style={{ fontSize: 10, fontWeight: 700, color: 'var(--muted)', textTransform: 'uppercase', marginTop: 4 }}>Trang Điểm (Makeup)</div>
          <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', fontSize: 10.5 }}>
            <span>Son môi ({Math.round((clip.retouch?.lipIntensity ?? 0) * 100)}%)</span>
            <input
              type="color"
              value={clip.retouch?.lipColor ?? '#d6336c'}
              onChange={(e) => {
                const hex = e.target.value;
                void updateSelectedClip('Màu son', (c) => {
                  c.retouch = { ...createDefaultRetouch(), ...(c.retouch ?? {}), lipColor: hex };
                });
              }}
            />
          </div>
          <input
            type="range"
            className="glass-slider"
            min={0}
            max={1}
            step={0.02}
            value={clip.retouch?.lipIntensity ?? 0}
            onChange={(e) => {
              const v = Number(e.target.value);
              previewSelectedClip((c) => {
                c.retouch = { ...createDefaultRetouch(), ...(c.retouch ?? {}), lipIntensity: v };
              });
            }}
            onPointerUp={() => void commitCurrentProject('Makeup Lip')}
          />
          <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', fontSize: 10.5 }}>
            <span>Má hồng ({Math.round((clip.retouch?.blushIntensity ?? 0) * 100)}%)</span>
            <input
              type="color"
              value={clip.retouch?.blushColor ?? '#f06595'}
              onChange={(e) => {
                const hex = e.target.value;
                void updateSelectedClip('Màu má hồng', (c) => {
                  c.retouch = { ...createDefaultRetouch(), ...(c.retouch ?? {}), blushColor: hex };
                });
              }}
            />
          </div>
          <input
            type="range"
            className="glass-slider"
            min={0}
            max={1}
            step={0.02}
            value={clip.retouch?.blushIntensity ?? 0}
            onChange={(e) => {
              const v = Number(e.target.value);
              previewSelectedClip((c) => {
                c.retouch = { ...createDefaultRetouch(), ...(c.retouch ?? {}), blushIntensity: v };
              });
            }}
            onPointerUp={() => void commitCurrentProject('Makeup Blush')}
          />
          <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: 10.5 }}>
            <span>Tạo khối (Contour)</span>
            <span className="mono">{Math.round((clip.retouch?.contour ?? 0) * 100)}%</span>
          </div>
          <input
            type="range"
            className="glass-slider"
            min={0}
            max={1}
            step={0.02}
            value={clip.retouch?.contour ?? 0}
            onChange={(e) => {
              const v = Number(e.target.value);
              previewSelectedClip((c) => {
                c.retouch = { ...createDefaultRetouch(), ...(c.retouch ?? {}), contour: v };
              });
            }}
            onPointerUp={() => void commitCurrentProject('Makeup Contour')}
          />
        </div>
      )}
    </>
  );
};
