import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Diamond, Plus, Trash2, X } from 'lucide-react';
import {
  EASING_PRESETS,
  US_PER_SEC,
  evaluateCubicBezier,
  getClipPropertyAtTime,
  type AnimatableProperty,
  type Clip,
  type KeyframePoint,
} from '@t-capcut/schema';
import { playbackClock } from '../engine/PlaybackClock';
import {
  KEYFRAME_PROPERTY_BOUNDS,
  clampBezierEasing,
  clampKeyframeTimeAndValue,
} from '../engine/proControlsHelpers';
import { useEditorStore } from '../store/useEditorStore';

interface KeyframeGraphDrawerProps {
  clip: Clip | null;
  onClose: () => void;
}

const QUICK_PROPS: AnimatableProperty[] = [
  'scaleX',
  'scaleY',
  'x',
  'y',
  'rotation',
  'opacity',
  'volume',
  'brightness',
  'contrast',
  'saturation',
  'effectIntensity',
  'maskScale',
];

const EASING_LABELS: Record<string, string> = {
  linear: 'Linear',
  easeInOut: 'Ease In-Out',
  easeOutExpo: 'Expo Out',
  capcutSmooth: 'CapCut Smooth',
  springSnappy: 'Spring Pop',
};

type GraphDrag =
  | { kind: 'point'; kfId: string }
  | { kind: 'handle1'; kfId: string; nextKfId: string }
  | { kind: 'handle2'; kfId: string; nextKfId: string };

export const KeyframeGraphDrawer: React.FC<KeyframeGraphDrawerProps> = ({ clip, onClose }) => {
  const previewSelectedClip = useEditorStore((s) => s.previewSelectedClip);
  const commitCurrentProject = useEditorStore((s) => s.commitCurrentProject);
  const addKeyframeAtPlayhead = useEditorStore((s) => s.addKeyframeAtPlayhead);
  const setPlayheadUs = useEditorStore((s) => s.setPlayheadUs);

  const svgRef = useRef<SVGSVGElement | null>(null);
  const svgContainerRef = useRef<HTMLDivElement | null>(null);
  const dragRef = useRef<GraphDrag | null>(null);

  const [prop, setProp] = useState<AnimatableProperty>('scaleX');
  const [selectedKfId, setSelectedKfId] = useState<string | null>(null);
  const [localPlayheadUs, setLocalPlayheadUs] = useState<number>(() => playbackClock.getTimeUs());
  const [svgWidth, setSvgWidth] = useState<number>(720);

  useEffect(() => {
    const el = svgContainerRef.current;
    if (!el || typeof ResizeObserver === 'undefined') return;
    const update = () => {
      const w = Math.max(320, Math.round(el.clientWidth - 20));
      setSvgWidth(w);
    };
    update();
    const ro = new ResizeObserver(update);
    ro.observe(el);
    return () => ro.disconnect();
  }, [clip?.id]);

  useEffect(() => {
    const unsub = playbackClock.subscribe(() => {
      setLocalPlayheadUs(playbackClock.getTimeUs());
    });
    return unsub;
  }, []);

  // Auto-select first animated property when switching clips
  useEffect(() => {
    if (!clip) return;
    const existingProp = QUICK_PROPS.find((p) => (clip.keyframes[p]?.length ?? 0) > 0);
    if (existingProp) setProp(existingProp);
    setSelectedKfId(null);
  }, [clip?.id]);

  const bounds = KEYFRAME_PROPERTY_BOUNDS[prop];
  const points: KeyframePoint[] = useMemo(() => {
    if (!clip) return [];
    return [...(clip.keyframes[prop] ?? [])].sort((a, b) => a.timeUs - b.timeUs);
  }, [clip, prop]);

  const selectedPoint = points.find((p) => p.id === selectedKfId) ?? points[0] ?? null;

  const W = svgWidth;
  const H = 114;
  const PAD_L = 46;
  const PAD_R = 16;
  const PAD_T = 12;
  const PAD_B = 20;
  const plotW = W - PAD_L - PAD_R;
  const plotH = H - PAD_T - PAD_B;

  const durUs = Math.max(100_000, clip?.durationUs ?? US_PER_SEC);
  const timeToX = (tUs: number) => PAD_L + (Math.max(0, Math.min(durUs, tUs)) / durUs) * plotW;
  const valToY = (v: number) => {
    const norm = (v - bounds.min) / Math.max(1e-5, bounds.max - bounds.min);
    return PAD_T + (1 - Math.max(0, Math.min(1, norm))) * plotH;
  };
  const xToTime = (x: number) => ((x - PAD_L) / Math.max(1, plotW)) * durUs;
  const yToVal = (y: number) => bounds.min + (1 - (y - PAD_T) / Math.max(1, plotH)) * (bounds.max - bounds.min);

  const svgPointFromEvent = (e: React.PointerEvent<SVGSVGElement>): { x: number; y: number } => {
    const svg = svgRef.current;
    if (!svg) return { x: PAD_L, y: PAD_T };
    const rect = svg.getBoundingClientRect();
    return {
      x: ((e.clientX - rect.left) / Math.max(1, rect.width)) * W,
      y: ((e.clientY - rect.top) / Math.max(1, rect.height)) * H,
    };
  };

  const handlePointerMove = (e: React.PointerEvent<SVGSVGElement>) => {
    const drag = dragRef.current;
    if (!drag || !clip) return;
    const pt = svgPointFromEvent(e);

    if (drag.kind === 'point') {
      const clamped = clampKeyframeTimeAndValue(xToTime(pt.x), yToVal(pt.y), clip.durationUs, prop);
      previewSelectedClip((c) => {
        const arr = c.keyframes[prop];
        if (!arr) return;
        const target = arr.find((k) => k.id === drag.kfId);
        if (!target) return;
        target.timeUs = clamped.timeUs;
        target.value = clamped.value;
        arr.sort((a, b) => a.timeUs - b.timeUs);
      });
      return;
    }

    const a = points.find((k) => k.id === drag.kfId);
    const b = points.find((k) => k.id === drag.nextKfId);
    if (!a || !b) return;
    const ax = timeToX(a.timeUs);
    const ay = valToY(a.value);
    const bx = timeToX(b.timeUs);
    const by = valToY(b.value);
    const dx = Math.max(1, bx - ax);
    const dy = by - ay;
    const nx = (pt.x - ax) / dx;
    const ny = Math.abs(dy) > 2 ? (pt.y - ay) / dy : 0.5;

    previewSelectedClip((c) => {
      const arr = c.keyframes[prop];
      const target = arr?.find((k) => k.id === drag.kfId);
      if (!target) return;
      const cur: [number, number, number, number] = [...(target.easing ?? [0.42, 0, 0.58, 1])];
      if (drag.kind === 'handle1') {
        cur[0] = nx;
        cur[1] = ny;
      } else {
        cur[2] = nx;
        cur[3] = ny;
      }
      target.easing = clampBezierEasing(cur);
    });
  };

  const handlePointerUp = (e: React.PointerEvent<SVGSVGElement>) => {
    const drag = dragRef.current;
    if (!drag) return;
    if (e.currentTarget.hasPointerCapture(e.pointerId)) {
      e.currentTarget.releasePointerCapture(e.pointerId);
    }
    dragRef.current = null;
    void commitCurrentProject(`Chỉnh đồ thị Bezier Keyframe (${prop})`);
  };

  const applyEasingPreset = (presetKey: string) => {
    const easing = EASING_PRESETS[presetKey];
    if (!easing || !selectedPoint) return;
    previewSelectedClip((c) => {
      const target = c.keyframes[prop]?.find((k) => k.id === selectedPoint.id);
      if (target) target.easing = [...easing] as [number, number, number, number];
    });
    void commitCurrentProject(`Easing ${presetKey} (${prop})`);
  };

  const deleteSelectedKeyframe = () => {
    if (!selectedPoint) return;
    previewSelectedClip((c) => {
      const list = c.keyframes[prop];
      if (list) c.keyframes[prop] = list.filter((k) => k.id !== selectedPoint.id);
    });
    setSelectedKfId(null);
    void commitCurrentProject(`Xóa Keyframe (${prop})`);
  };

  // Build smooth sampled SVG polyline path across all segments
  const curvePathD = useMemo(() => {
    if (!clip) return '';
    if (points.length === 0) {
      const baseVal = getClipPropertyAtTime(clip, prop, 0);
      const y = valToY(baseVal);
      return `M ${PAD_L} ${y.toFixed(1)} L ${(W - PAD_R).toFixed(1)} ${y.toFixed(1)}`;
    }
    const parts: string[] = [];
    const first = points[0]!;
    const last = points[points.length - 1]!;
    parts.push(`M ${PAD_L} ${valToY(first.value).toFixed(1)}`);
    parts.push(`L ${timeToX(first.timeUs).toFixed(1)} ${valToY(first.value).toFixed(1)}`);

    for (let i = 0; i < points.length - 1; i++) {
      const a = points[i]!;
      const b = points[i + 1]!;
      const easing = a.easing ?? [0.42, 0, 0.58, 1];
      const steps = 20;
      for (let s = 1; s <= steps; s++) {
        const u = s / steps;
        const tUs = a.timeUs + (b.timeUs - a.timeUs) * u;
        const eased = evaluateCubicBezier(u, easing);
        const val = a.value + (b.value - a.value) * eased;
        parts.push(`L ${timeToX(tUs).toFixed(1)} ${valToY(val).toFixed(1)}`);
      }
    }
    parts.push(`L ${(W - PAD_R).toFixed(1)} ${valToY(last.value).toFixed(1)}`);
    return parts.join(' ');
  }, [clip, points, prop, durUs, W]);

  const clipLocalPlayheadUs = clip ? localPlayheadUs - clip.timelineStartUs : 0;
  const playheadInClip = clip && clipLocalPlayheadUs >= 0 && clipLocalPlayheadUs <= clip.durationUs;

  // Determine outgoing segment for selected point to render draggable tangent handles
  const selIdx = selectedPoint ? points.findIndex((k) => k.id === selectedPoint.id) : -1;
  const nextPoint = selIdx >= 0 && selIdx < points.length - 1 ? points[selIdx + 1]! : null;

  return (
    <div
      data-testid="keyframe-graph-drawer"
      style={{
        height: 164,
        flexShrink: 0,
        borderBottom: '1px solid var(--line)',
        backgroundColor: 'var(--panel)',
        display: 'flex',
        flexDirection: 'column',
        overflow: 'hidden',
      }}
    >
      {/* Drawer Header Controls */}
      <div
        style={{
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'space-between',
          gap: 8,
          padding: '5px 12px',
          borderBottom: '1px solid var(--line)',
          flexWrap: 'nowrap',
          overflowX: 'auto',
        }}
      >
        <div style={{ display: 'flex', alignItems: 'center', gap: 5, flexShrink: 0 }}>
          <Diamond size={12} style={{ color: 'var(--amber)' }} />
          <span style={{ fontSize: 11, fontWeight: 700, whiteSpace: 'nowrap' }}>
            Đồ Thị Keyframe Bezier {clip ? `· ${clip.name.slice(0, 18)}` : ''}
          </span>
          <div style={{ display: 'flex', gap: 3, marginLeft: 4 }}>
            {QUICK_PROPS.map((p) => {
              const cnt = clip?.keyframes[p]?.length ?? 0;
              return (
                <button
                  key={p}
                  className={`glass-btn ${prop === p ? 'glass-btn-active' : ''}`}
                  style={{ padding: '2px 7px', fontSize: 10 }}
                  onClick={() => setProp(p)}
                >
                  {KEYFRAME_PROPERTY_BOUNDS[p].label}
                  {cnt > 0 && (
                    <span className="mono" style={{ color: 'var(--amber)', marginLeft: 2 }}>
                      {cnt}
                    </span>
                  )}
                </button>
              );
            })}
          </div>
        </div>

        <div style={{ display: 'flex', alignItems: 'center', gap: 4, flexShrink: 0 }}>
          {clip && (
            <>
              <button
                className="glass-btn"
                style={{ padding: '2px 7px', fontSize: 10 }}
                onClick={async () => {
                  const localUs = Math.max(0, Math.min(clip.durationUs, playbackClock.getTimeUs() - clip.timelineStartUs));
                  const val = getClipPropertyAtTime(clip, prop, localUs);
                  await addKeyframeAtPlayhead(prop, val);
                  const freshClip = useEditorStore.getState().project?.clips[clip.id];
                  const added = freshClip?.keyframes[prop]?.find((k) => Math.abs(k.timeUs - localUs) < 40_000);
                  if (added) setSelectedKfId(added.id);
                }}
                title="Thêm Keyframe tại Playhead"
              >
                <Plus size={11} /> + KF
              </button>
              {selectedPoint && (
                <>
                  {Object.keys(EASING_PRESETS).map((key) => {
                    const presetArr = EASING_PRESETS[key];
                    const curEase = selectedPoint.easing ?? [0.42, 0, 0.58, 1];
                    const isActiveEase =
                      Boolean(presetArr) &&
                      presetArr.every((v, idx) => Math.abs(v - (curEase[idx] ?? 0)) < 0.015);
                    return (
                      <button
                        key={key}
                        className={`glass-btn ${isActiveEase ? 'glass-btn-active' : ''}`}
                        style={{ padding: '2px 6px', fontSize: 9.5 }}
                        onClick={() => applyEasingPreset(key)}
                        title={`Áp đường cong ${EASING_LABELS[key]}`}
                      >
                        {EASING_LABELS[key]}
                      </button>
                    );
                  })}
                  <button
                    className="glass-btn"
                    style={{ padding: '2px 6px', fontSize: 10, color: 'var(--rose)' }}
                    onClick={deleteSelectedKeyframe}
                    title="Xóa Keyframe đang chọn"
                  >
                    <Trash2 size={11} />
                  </button>
                </>
              )}
            </>
          )}
          <button className="glass-btn" style={{ padding: '2px 6px' }} onClick={onClose} title="Đóng Đồ Thị Keyframe">
            <X size={12} />
          </button>
        </div>
      </div>

      {/* Curve Canvas */}
      {!clip ? (
        <div style={{ flex: 1, display: 'flex', alignItems: 'center', justifyContent: 'center', fontSize: 11.5, color: 'var(--muted)' }}>
          Chọn một clip trên Timeline để chỉnh đường cong Keyframe Bezier trực quan.
        </div>
      ) : (
        <div
          ref={svgContainerRef}
          style={{ flex: 1, minHeight: 0, padding: '4px 10px', display: 'flex', alignItems: 'center' }}
        >
          <svg
            ref={svgRef}
            viewBox={`0 0 ${W} ${H}`}
            preserveAspectRatio="xMidYMid meet"
            onPointerMove={handlePointerMove}
            onPointerUp={handlePointerUp}
            style={{ width: '100%', height: '100%', display: 'block', touchAction: 'none' }}
          >
            {/* Horizontal gridlines + Y labels */}
            {[0, 0.25, 0.5, 0.75, 1].map((f) => {
              const y = PAD_T + f * plotH;
              const v = bounds.max - f * (bounds.max - bounds.min);
              return (
                <g key={f}>
                  <line x1={PAD_L} y1={y} x2={W - PAD_R} y2={y} stroke="var(--line)" strokeWidth="1" />
                  <text x={PAD_L - 6} y={y + 3} textAnchor="end" fontSize="9" fill="var(--dim)" fontFamily="var(--font-mono)">
                    {v.toFixed(bounds.step >= 1 ? 0 : 1)}
                    {bounds.unit}
                  </text>
                </g>
              );
            })}

            {/* Time labels along bottom */}
            {[0, 0.25, 0.5, 0.75, 1].map((f) => {
              const x = PAD_L + f * plotW;
              return (
                <g key={f}>
                  <line x1={x} y1={PAD_T} x2={x} y2={H - PAD_B} stroke="var(--line)" strokeDasharray="2 3" strokeWidth="1" />
                  <text x={x} y={H - 5} textAnchor="middle" fontSize="9" fill="var(--dim)" fontFamily="var(--font-mono)">
                    {((durUs * f) / US_PER_SEC).toFixed(1)}s
                  </text>
                </g>
              );
            })}

            {/* Playhead indicator */}
            {playheadInClip && (
              <line
                x1={timeToX(clipLocalPlayheadUs)}
                y1={PAD_T - 4}
                x2={timeToX(clipLocalPlayheadUs)}
                y2={H - PAD_B}
                stroke="var(--cyan)"
                strokeWidth="1.5"
              />
            )}

            {/* Bezier Curve */}
            <path d={curvePathD} fill="none" stroke="var(--accent)" strokeWidth="2.2" />

            {/* Draggable Bezier Tangent Handles on Selected Segment */}
            {selectedPoint && nextPoint && (() => {
              const easing = selectedPoint.easing ?? [0.42, 0, 0.58, 1];
              const ax = timeToX(selectedPoint.timeUs);
              const ay = valToY(selectedPoint.value);
              const bx = timeToX(nextPoint.timeUs);
              const by = valToY(nextPoint.value);
              const h1x = ax + (bx - ax) * easing[0];
              const h1y = ay + (by - ay) * easing[1];
              const h2x = ax + (bx - ax) * easing[2];
              const h2y = ay + (by - ay) * easing[3];
              return (
                <g>
                  <line x1={ax} y1={ay} x2={h1x} y2={h1y} stroke="var(--amber)" strokeWidth="1.2" strokeDasharray="3 2" />
                  <line x1={bx} y1={by} x2={h2x} y2={h2y} stroke="var(--amber)" strokeWidth="1.2" strokeDasharray="3 2" />
                  <circle
                    cx={h1x}
                    cy={h1y}
                    r={5}
                    fill="var(--amber)"
                    stroke="#0c0e14"
                    strokeWidth="1.5"
                    style={{ cursor: 'grab' }}
                    onPointerDown={(e) => {
                      e.stopPropagation();
                      svgRef.current?.setPointerCapture(e.pointerId);
                      dragRef.current = { kind: 'handle1', kfId: selectedPoint.id, nextKfId: nextPoint.id };
                    }}
                  />
                  <circle
                    cx={h2x}
                    cy={h2y}
                    r={5}
                    fill="var(--amber)"
                    stroke="#0c0e14"
                    strokeWidth="1.5"
                    style={{ cursor: 'grab' }}
                    onPointerDown={(e) => {
                      e.stopPropagation();
                      svgRef.current?.setPointerCapture(e.pointerId);
                      dragRef.current = { kind: 'handle2', kfId: selectedPoint.id, nextKfId: nextPoint.id };
                    }}
                  />
                </g>
              );
            })()}

            {/* Draggable Keyframe Diamond Nodes */}
            {points.map((kf) => {
              const kx = timeToX(kf.timeUs);
              const ky = valToY(kf.value);
              const isSel = selectedPoint?.id === kf.id;
              return (
                <g
                  key={kf.id}
                  transform={`translate(${kx}, ${ky})`}
                  style={{ cursor: 'move' }}
                  onPointerDown={(e) => {
                    e.stopPropagation();
                    setSelectedKfId(kf.id);
                    setPlayheadUs(clip.timelineStartUs + kf.timeUs);
                    svgRef.current?.setPointerCapture(e.pointerId);
                    dragRef.current = { kind: 'point', kfId: kf.id };
                  }}
                >
                  <polygon
                    points="0,-6.5 6.5,0 0,6.5 -6.5,0"
                    fill={isSel ? '#ffffff' : 'var(--amber)'}
                    stroke={isSel ? 'var(--accent)' : '#0c0e14'}
                    strokeWidth={isSel ? 2 : 1.4}
                  />
                </g>
              );
            })}
          </svg>
        </div>
      )}
    </div>
  );
};
