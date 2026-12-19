import React, { useState } from 'react';
import { CopyCheck, RotateCcw, Sparkles } from 'lucide-react';
import { HSL_CHANNELS, type InspectorClipProps } from './InspectorShared';

export const ColorAdjustTab: React.FC<
  InspectorClipProps & {
    applyClipColorAndFxToAll: (mode: 'color' | 'fx') => Promise<void>;
    autoColorMatchToPreviousClip: () => Promise<void>;
  }
> = ({
  clip,
  previewSelectedClip,
  commitCurrentProject,
  updateSelectedClip,
  applyClipColorAndFxToAll,
  autoColorMatchToPreviousClip,
}) => {
  const [curveChannel, setCurveChannel] = useState<'master' | 'red' | 'green' | 'blue'>('master');
  const [hslChannel, setHslChannel] = useState<string>('red');
  const [adjustSubTab, setAdjustSubTab] = useState<'basic' | 'hsl' | 'curves' | 'wheels'>('basic');

  return (
    <>
      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(4, 1fr)', gap: 4 }}>
        {(
          [
            { id: 'basic', label: 'Basic' },
            { id: 'hsl', label: 'HSL' },
            { id: 'curves', label: 'Curves' },
            { id: 'wheels', label: 'Wheels' },
          ] as const
        ).map((st) => (
          <button
            key={st.id}
            className={`glass-btn ${adjustSubTab === st.id ? 'glass-btn-active' : ''}`}
            style={{ fontSize: 10, padding: '5px 3px', justifyContent: 'center' }}
            onClick={() => setAdjustSubTab(st.id)}
          >
            {st.label}
          </button>
        ))}
      </div>

      <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr 1fr', gap: 5 }}>
        <button className="glass-btn" style={{ fontSize: 10 }} onClick={() => void applyClipColorAndFxToAll('color')}>
          <CopyCheck size={11} color="#22d3ee" /> Áp All
        </button>
        <button className="glass-btn" style={{ fontSize: 10 }} onClick={() => void autoColorMatchToPreviousClip()} title="Tự cân màu khớp clip liền trước">
          <Sparkles size={11} color="#a78bfa" /> Match
        </button>
        <button
          className="glass-btn"
          style={{ fontSize: 10 }}
          onClick={() =>
            void updateSelectedClip('Reset Màu & LUT', (c) => {
              c.colorGrade.exposure = 0;
              c.colorGrade.brightness = 0;
              c.colorGrade.contrast = 0;
              c.colorGrade.saturation = 0;
              c.colorGrade.vibrance = 0;
              c.colorGrade.temperature = 0;
              c.colorGrade.tint = 0;
              c.colorGrade.sharpness = 0;
              c.colorGrade.vignette = 0;
              c.colorGrade.lutId = null;
              c.colorGrade.lutName = null;
            })
          }
        >
          <RotateCcw size={11} color="#fb7185" /> Reset
        </button>
      </div>

      {clip.colorGrade.lutName && (
        <div style={{ padding: 8, borderRadius: 10, background: 'rgba(34,211,238,0.1)', fontSize: 11 }}>
          <div className="mono" style={{ color: 'var(--cyan)', display: 'flex', justifyContent: 'space-between', marginBottom: 4 }}>
            <span>LUT: {clip.colorGrade.lutName}</span>
            <span>{Math.round(clip.colorGrade.lutIntensity * 100)}%</span>
          </div>
          <input
            type="range"
            className="glass-slider"
            min={0}
            max={1}
            step={0.02}
            value={clip.colorGrade.lutIntensity}
            onChange={(e) => {
              const v = Number(e.target.value);
              previewSelectedClip((c) => {
                c.colorGrade.lutIntensity = v;
              });
            }}
            onPointerUp={() => void commitCurrentProject('LUT Intensity')}
          />
        </div>
      )}

      {adjustSubTab === 'basic' && (
        <>
          {(
            [
              { label: 'Phơi sáng (Exposure)', key: 'exposure', min: -1, max: 1 },
              { label: 'Độ sáng (Brightness)', key: 'brightness', min: -0.6, max: 0.6 },
              { label: 'Tương phản (Contrast)', key: 'contrast', min: -0.8, max: 1 },
              { label: 'Độ bão hòa (Saturation)', key: 'saturation', min: -1, max: 1 },
              { label: 'Vibrance', key: 'vibrance', min: -1, max: 1 },
              { label: 'Nhiệt màu (Temperature)', key: 'temperature', min: -1, max: 1 },
              { label: 'Tint', key: 'tint', min: -1, max: 1 },
              { label: 'Độ nét (Sharpness)', key: 'sharpness', min: 0, max: 1 },
              { label: 'Tối góc (Vignette)', key: 'vignette', min: 0, max: 1 },
            ] as const
          ).map((item) => (
            <div key={item.key} style={{ display: 'flex', flexDirection: 'column', gap: 3 }}>
              <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: 11 }}>
                <span>{item.label}</span>
                <span className="mono">{clip.colorGrade[item.key].toFixed(2)}</span>
              </div>
              <input
                type="range"
                className="glass-slider"
                min={item.min}
                max={item.max}
                step={0.02}
                value={clip.colorGrade[item.key]}
                onChange={(e) => {
                  const v = Number(e.target.value);
                  previewSelectedClip((c) => {
                    c.colorGrade[item.key] = v;
                  });
                }}
                onPointerUp={() => void commitCurrentProject(`Màu ${item.label}`)}
              />
            </div>
          ))}
        </>
      )}

      {adjustSubTab === 'curves' && (
        <div style={{ padding: 10, borderRadius: 12, background: 'var(--raised)', border: '1px solid var(--line)' }}>
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 6 }}>
            <span style={{ fontSize: 11, fontWeight: 600 }}>RGB Curves (Click thêm / kéo)</span>
            <div style={{ display: 'flex', gap: 4 }}>
              {(['master', 'red', 'green', 'blue'] as const).map((ch) => (
                <button
                  key={ch}
                  onClick={() => setCurveChannel(ch)}
                  style={{
                    padding: '2px 6px',
                    borderRadius: 6,
                    border: curveChannel === ch ? '1px solid var(--accent)' : '1px solid var(--line)',
                    fontSize: 10,
                    fontWeight: 600,
                    cursor: 'pointer',
                    background: curveChannel === ch ? 'var(--accent-s)' : 'var(--raised)',
                    color: curveChannel === ch ? 'var(--accent)' : 'var(--text)',
                  }}
                >
                  {ch.toUpperCase()}
                </button>
              ))}
            </div>
          </div>
          {(() => {
            const pts = [...clip.colorGrade.curves[curveChannel]].sort((a, b) => a[0] - b[0]);
            const stroke =
              curveChannel === 'red'
                ? '#ef4444'
                : curveChannel === 'green'
                  ? '#22c55e'
                  : curveChannel === 'blue'
                    ? '#3b82f6'
                    : '#e2e8f0';
            const poly = pts.map(([x, y]) => `${x * 100},${(1 - y) * 100}`).join(' ');
            return (
              <svg
                viewBox="0 0 100 100"
                style={{ width: '100%', height: 110, background: 'rgba(0,0,0,0.4)', borderRadius: 8, cursor: 'crosshair' }}
                onClick={(e) => {
                  const rect = e.currentTarget.getBoundingClientRect();
                  const nx = Math.min(0.95, Math.max(0.05, (e.clientX - rect.left) / rect.width));
                  const ny = Math.min(1, Math.max(0, 1 - (e.clientY - rect.top) / rect.height));
                  void updateSelectedClip(`RGB Curve ${curveChannel}`, (c) => {
                    const nextPts = c.colorGrade.curves[curveChannel].filter((p) => Math.abs(p[0] - nx) > 0.08);
                    nextPts.push([Number(nx.toFixed(2)), Number(ny.toFixed(2))]);
                    c.colorGrade.curves[curveChannel] = nextPts.sort((a, b) => a[0] - b[0]);
                  });
                }}
              >
                <line x1="0" y1="100" x2="100" y2="0" stroke="rgba(255,255,255,0.12)" strokeDasharray="3 3" />
                <polyline points={poly} fill="none" stroke={stroke} strokeWidth="2.2" />
                {pts.map(([px, py], i) => (
                  <circle key={i} cx={px * 100} cy={(1 - py) * 100} r="3.4" fill={stroke} />
                ))}
              </svg>
            );
          })()}
          <button
            className="glass-btn"
            style={{ width: '100%', marginTop: 6, fontSize: 10 }}
            onClick={() =>
              void updateSelectedClip(`Reset Curve ${curveChannel}`, (c) => {
                c.colorGrade.curves[curveChannel] = [[0, 0], [1, 1]];
              })
            }
          >
            Reset đường cong {curveChannel.toUpperCase()}
          </button>
        </div>
      )}

      {adjustSubTab === 'hsl' && (
        <div style={{ padding: 10, borderRadius: 12, background: 'var(--raised)', border: '1px solid var(--line)', display: 'flex', flexDirection: 'column', gap: 6 }}>
          <div style={{ fontSize: 11, fontWeight: 600 }}>HSL 8 Kênh Màu</div>
          <div style={{ display: 'flex', justifyContent: 'space-between', gap: 4 }}>
            {HSL_CHANNELS.map((ch) => (
              <button
                key={ch.key}
                onClick={() => setHslChannel(ch.key)}
                title={ch.label}
                style={{
                  width: 22,
                  height: 22,
                  borderRadius: '50%',
                  background: ch.color,
                  border: hslChannel === ch.key ? '2.5px solid #fff' : '1px solid rgba(255,255,255,0.2)',
                  cursor: 'pointer',
                }}
              />
            ))}
          </div>
          {(['hue', 'sat', 'lum'] as const).map((prop) => {
            const val = clip.colorGrade.hsl[hslChannel]?.[prop] ?? 0;
            return (
              <div key={prop} style={{ display: 'flex', flexDirection: 'column', gap: 2 }}>
                <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: 10.5 }}>
                  <span>{prop.toUpperCase()}</span>
                  <span className="mono">{val.toFixed(2)}</span>
                </div>
                <input
                  type="range"
                  className="glass-slider"
                  min={-1}
                  max={1}
                  step={0.05}
                  value={val}
                  onChange={(e) => {
                    const v = Number(e.target.value);
                    previewSelectedClip((c) => {
                      c.colorGrade.hsl[hslChannel] = {
                        ...(c.colorGrade.hsl[hslChannel] ?? { hue: 0, sat: 0, lum: 0 }),
                        [prop]: v,
                      };
                    });
                  }}
                  onPointerUp={() => void commitCurrentProject(`HSL ${hslChannel}.${prop}`)}
                />
              </div>
            );
          })}
        </div>
      )}

      {adjustSubTab === 'wheels' && (
        <div style={{ padding: 10, borderRadius: 12, background: 'var(--raised)', border: '1px solid var(--line)', display: 'flex', flexDirection: 'column', gap: 8 }}>
          <div style={{ fontSize: 11, fontWeight: 600 }}>Color Wheels (Lift / Gamma / Gain)</div>
          {(['lift', 'gamma', 'gain'] as const).map((wheel) => (
            <div key={wheel} style={{ display: 'flex', flexDirection: 'column', gap: 3 }}>
              <div style={{ fontSize: 10.5, textTransform: 'uppercase', color: 'var(--muted)' }}>{wheel}</div>
              <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr 1fr', gap: 6 }}>
                {(['R', 'G', 'B'] as const).map((ch, idx) => (
                  <div key={ch} style={{ display: 'flex', flexDirection: 'column', gap: 2 }}>
                    <span className="mono" style={{ fontSize: 9.5, color: idx === 0 ? 'var(--rose)' : idx === 1 ? 'var(--green)' : 'var(--cyan)' }}>
                      {ch} {clip.colorGrade.wheels[wheel][idx].toFixed(2)}
                    </span>
                    <input
                      type="range"
                      className="glass-slider"
                      min={-0.5}
                      max={0.5}
                      step={0.02}
                      value={clip.colorGrade.wheels[wheel][idx]}
                      onChange={(e) => {
                        const val = Number(e.target.value);
                        previewSelectedClip((c) => {
                          c.colorGrade.wheels[wheel][idx] = val;
                        });
                      }}
                      onPointerUp={() => void commitCurrentProject(`Wheel ${wheel} ${ch}`)}
                    />
                  </div>
                ))}
              </div>
            </div>
          ))}
        </div>
      )}
    </>
  );
};
