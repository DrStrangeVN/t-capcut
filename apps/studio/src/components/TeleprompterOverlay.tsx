// language: TypeScript, file: apps/studio/src/components/TeleprompterOverlay.tsx, runtime: React 19, target: T-CapCut Studio
import React, { useEffect, useRef, useState } from 'react';
import { FlipHorizontal2, Pause, Play, RotateCcw, ScrollText, Settings2, X } from 'lucide-react';

interface TeleprompterOverlayProps {
  open: boolean;
  onClose: () => void;
}

export const TeleprompterOverlay: React.FC<TeleprompterOverlayProps> = ({ open, onClose }) => {
  const [script, setScript] = useState(
    'Chào mừng các bạn quay trở lại!\n\nHôm nay mình sẽ chia sẻ 3 mẹo dựng video cực nhanh ngay trên T-CapCut v11:\n1. Quét QR Wi-Fi đẩy footage từ điện thoại thẳng lên Timeline.\n2. Tách nền viền chủ thể và chỉnh màu 2D Color Wheels chuẩn điện ảnh.\n3. Tự động lồng tiếng và dựng phụ đề hoàn toàn offline trên Apple Silicon.'
  );
  const [editing, setEditing] = useState(false);
  const [playing, setPlaying] = useState(false);
  const [wpm, setWpm] = useState(135);
  const [fontSize, setFontSize] = useState(26);
  const [opacity, setOpacity] = useState(0.76);
  const [mirrorX, setMirrorX] = useState(false);
  const scrollBoxRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    if (!open || !playing || editing) return;
    let raf = 0;
    let last = performance.now();
    const step = (now: number) => {
      const dt = Math.min(0.1, (now - last) / 1000);
      last = now;
      const el = scrollBoxRef.current;
      if (el) {
        // Approximate pixels/sec proportional to WPM and font size
        const pxPerSec = (wpm / 60) * (fontSize * 0.42);
        el.scrollTop += pxPerSec * dt;
        if (el.scrollTop + el.clientHeight >= el.scrollHeight - 2) {
          setPlaying(false);
          return;
        }
      }
      raf = requestAnimationFrame(step);
    };
    raf = requestAnimationFrame(step);
    return () => cancelAnimationFrame(raf);
  }, [open, playing, editing, wpm, fontSize]);

  if (!open) return null;

  return (
    <div
      onPointerDown={(e) => e.stopPropagation()}
      style={{
        position: 'absolute',
        top: 12,
        left: '50%',
        transform: 'translateX(-50%)',
        width: 'min(620px, 88%)',
        maxHeight: '56%',
        borderRadius: 16,
        background: `rgba(8, 12, 22, ${opacity.toFixed(2)})`,
        backdropFilter: 'blur(14px)',
        border: '1px solid rgba(34, 211, 238, 0.35)',
        boxShadow: '0 14px 36px rgba(0, 0, 0, 0.48)',
        display: 'flex',
        flexDirection: 'column',
        overflow: 'hidden',
        zIndex: 18,
      }}
    >
      {/* Compact Controls Header */}
      <div
        style={{
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'space-between',
          gap: 6,
          padding: '6px 10px',
          borderBottom: '1px solid rgba(255,255,255,0.1)',
          flexWrap: 'wrap',
        }}
      >
        <div style={{ display: 'flex', alignItems: 'center', gap: 6, fontSize: 11, fontWeight: 700, color: '#22d3ee' }}>
          <ScrollText size={13} /> Teleprompter
        </div>
        <div style={{ display: 'flex', alignItems: 'center', gap: 5, flexWrap: 'wrap' }}>
          <button
            className="glass-btn glass-btn-primary"
            style={{ padding: '3px 8px', fontSize: 10.5 }}
            onClick={() => {
              setEditing(false);
              setPlaying((p) => !p);
            }}
          >
            {playing ? <Pause size={11} /> : <Play size={11} />} {playing ? 'Dừng' : 'Chạy chữ'}
          </button>
          <button
            className="glass-btn"
            style={{ padding: '3px 6px', fontSize: 10.5 }}
            title="Về đầu kịch bản"
            onClick={() => {
              if (scrollBoxRef.current) scrollBoxRef.current.scrollTop = 0;
            }}
          >
            <RotateCcw size={11} />
          </button>
          <button
            className={`glass-btn ${editing ? 'glass-btn-active' : ''}`}
            style={{ padding: '3px 7px', fontSize: 10.5 }}
            onClick={() => {
              setPlaying(false);
              setEditing((v) => !v);
            }}
          >
            <Settings2 size={11} /> {editing ? 'Xong' : 'Sửa'}
          </button>
          <button
            className={`glass-btn ${mirrorX ? 'glass-btn-active' : ''}`}
            style={{ padding: '3px 6px', fontSize: 10.5 }}
            title="Lật gương cho kính nhắc chữ"
            onClick={() => setMirrorX((v) => !v)}
          >
            <FlipHorizontal2 size={11} />
          </button>
          <label className="mono" style={{ fontSize: 9.5, color: '#cbd5e1', display: 'flex', alignItems: 'center', gap: 3 }}>
            {wpm}WPM
            <input type="range" min={60} max={240} step={5} value={wpm} onChange={(e) => setWpm(Number(e.target.value))} style={{ width: 54 }} />
          </label>
          <label className="mono" style={{ fontSize: 9.5, color: '#cbd5e1', display: 'flex', alignItems: 'center', gap: 3 }}>
            {fontSize}px
            <input type="range" min={18} max={44} step={2} value={fontSize} onChange={(e) => setFontSize(Number(e.target.value))} style={{ width: 46 }} />
          </label>
          <label className="mono" style={{ fontSize: 9.5, color: '#cbd5e1', display: 'flex', alignItems: 'center', gap: 3 }}>
            Nền
            <input type="range" min={0.25} max={0.92} step={0.05} value={opacity} onChange={(e) => setOpacity(Number(e.target.value))} style={{ width: 40 }} />
          </label>
          <button className="glass-btn" style={{ padding: '3px 5px' }} onClick={onClose}>
            <X size={11} />
          </button>
        </div>
      </div>

      {/* Script Body / Editor */}
      {editing ? (
        <textarea
          value={script}
          onChange={(e) => setScript(e.target.value)}
          rows={6}
          style={{
            width: '100%',
            padding: 12,
            background: 'transparent',
            color: '#f8fafc',
            border: 'none',
            outline: 'none',
            resize: 'none',
            fontSize: 13,
            lineHeight: 1.5,
          }}
        />
      ) : (
        <div
          ref={scrollBoxRef}
          style={{
            position: 'relative',
            flex: 1,
            minHeight: 110,
            maxHeight: 240,
            overflowY: 'auto',
            padding: '28px 20px 80px 20px',
            color: '#f8fafc',
            fontSize,
            lineHeight: 1.48,
            fontWeight: 600,
            textAlign: 'center',
            whiteSpace: 'pre-wrap',
            transform: mirrorX ? 'scaleX(-1)' : undefined,
          }}
        >
          {script}
        </div>
      )}
    </div>
  );
};
