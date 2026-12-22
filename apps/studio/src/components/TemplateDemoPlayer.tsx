// language: TypeScript, file: apps/studio/src/components/TemplateDemoPlayer.tsx, target: Studio Interactive Template Demo Theater
import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Music, Pause, Play, RotateCcw, Volume2, VolumeX } from 'lucide-react';
import { US_PER_SEC } from '@t-capcut/schema';
import { AUDIO_BY_ID } from '@t-capcut/presets/core';
import type { VideoTemplatePreset } from '@t-capcut/presets';
import { presetAudioStreamUrl } from '../engine/api';
import { TemplateLivePreview } from './TemplateLivePreview';

interface TemplateDemoPlayerProps {
  template: VideoTemplatePreset;
  height?: number;
  textOverrides?: Record<number, string>;
  slotImageUrls?: Record<number, string>;
  autoPlay?: boolean;
  /** Optional click handler when user clicks a specific slot segment on the scrubber */
  onSelectSlot?: (slotIndex: number) => void;
}

export const TemplateDemoPlayer: React.FC<TemplateDemoPlayerProps> = ({
  template,
  height = 256,
  textOverrides,
  slotImageUrls,
  autoPlay = true,
  onSelectSlot,
}) => {
  const [isPlaying, setIsPlaying] = useState(autoPlay);
  const [soundEnabled, setSoundEnabled] = useState(false);
  const [playheadUs, setPlayheadUs] = useState(0);
  const audioRef = useRef<HTMLAudioElement | null>(null);

  const mainSlots = useMemo(() => {
    const main = template.slots.filter((s) => s.trackRole !== 'overlay');
    const list = main.length > 0 ? main : template.slots;
    let cursor = 0;
    return list.map((slot, idx) => {
      const startUs = cursor;
      const dur = Math.max(400_000, slot.durationUs);
      cursor += dur;
      return { slot, idx, startUs, endUs: cursor };
    });
  }, [template]);

  const totalUs = useMemo(() => {
    const mainEnd = mainSlots.length > 0 ? mainSlots[mainSlots.length - 1]!.endUs : US_PER_SEC;
    const ovEnd = template.slots
      .filter((s) => s.trackRole === 'overlay')
      .reduce((m, s) => Math.max(m, (s.startUs ?? 0) + s.durationUs), 0);
    return Math.max(US_PER_SEC, mainEnd, ovEnd);
  }, [mainSlots, template.slots]);

  const musicPreset = AUDIO_BY_ID[template.musicId];
  const audioUrl = musicPreset ? presetAudioStreamUrl(musicPreset.filename) : null;

  // Reset playhead cleanly when switching template
  useEffect(() => {
    setPlayheadUs(0);
    setIsPlaying(autoPlay);
    if (audioRef.current) {
      audioRef.current.pause();
      audioRef.current.currentTime = 0;
    }
  }, [template.id, autoPlay]);

  // Smooth 60fps clock loop
  useEffect(() => {
    if (!isPlaying) return;
    let raf = 0;
    let lastNow = performance.now();
    const tick = (now: number) => {
      const dtUs = Math.min(120_000, Math.round((now - lastNow) * 1000));
      lastNow = now;
      setPlayheadUs((prev) => (prev + dtUs) % totalUs);
      raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, [isPlaying, totalUs]);

  // Sync optional live template background music
  useEffect(() => {
    const audio = audioRef.current;
    if (!audio || !audioUrl) return;
    if (isPlaying && soundEnabled) {
      const targetSec = (playheadUs / US_PER_SEC) % Math.max(1, audio.duration || 12);
      if (Math.abs(audio.currentTime - targetSec) > 0.45) {
        try {
          audio.currentTime = targetSec;
        } catch {
          // ignore before metadata
        }
      }
      void audio.play().catch(() => {});
    } else {
      audio.pause();
    }
  }, [isPlaying, soundEnabled, audioUrl]);

  const activeSlot = useMemo(() => {
    return mainSlots.find((s) => playheadUs >= s.startUs && playheadUs < s.endUs) ?? mainSlots[0];
  }, [mainSlots, playheadUs]);

  const seekToUs = (targetUs: number) => {
    const clamped = Math.max(0, Math.min(totalUs - 10_000, targetUs));
    setPlayheadUs(clamped);
    if (audioRef.current && soundEnabled) {
      try {
        audioRef.current.currentTime = (clamped / US_PER_SEC) % Math.max(1, audioRef.current.duration || 12);
      } catch {
        // ignore
      }
    }
  };

  const progressPct = Math.min(100, Math.max(0, (playheadUs / totalUs) * 100));

  return (
    <div
      style={{
        borderRadius: 14,
        overflow: 'hidden',
        border: '1px solid var(--line2)',
        background: '#090b10',
        display: 'flex',
        flexDirection: 'column',
        flexShrink: 0,
      }}
    >
      {audioUrl && <audio ref={audioRef} src={audioUrl} loop preload="none" />}

      {/* Visual Cinema Stage */}
      <div
        style={{ position: 'relative', cursor: 'pointer' }}
        onClick={() => setIsPlaying((p) => !p)}
        title={isPlaying ? 'Bấm để tạm dừng Demo' : 'Bấm để phát Demo'}
      >
        <TemplateLivePreview
          template={template}
          height={height}
          fillMode="stage"
          controlledTimeUs={playheadUs}
          textOverrides={textOverrides}
          slotImageUrls={slotImageUrls}
          showSlotProgress={false}
        />

        {/* Subtle status pill top-left inside cinema matte */}
        <div
          style={{
            position: 'absolute',
            top: 8,
            left: 10,
            display: 'flex',
            alignItems: 'center',
            gap: 6,
            pointerEvents: 'none',
          }}
        >
          <span
            className="mono"
            style={{
              fontSize: 10,
              fontWeight: 700,
              padding: '2px 7px',
              borderRadius: 6,
              background: 'rgba(9, 11, 16, 0.72)',
              backdropFilter: 'blur(8px)',
              border: '1px solid rgba(255,255,255,0.14)',
              color: '#f8fafc',
            }}
          >
            DEMO · {template.aspectRatio}
          </span>
          {activeSlot && (
            <span
              style={{
                fontSize: 10,
                fontWeight: 650,
                padding: '2px 8px',
                borderRadius: 6,
                background: 'rgba(8, 10, 16, 0.84)',
                backdropFilter: 'blur(8px)',
                border: '1px solid rgba(56, 155, 255, 0.52)',
                color: '#e0f2fe',
                maxWidth: 230,
                overflow: 'hidden',
                textOverflow: 'ellipsis',
                whiteSpace: 'nowrap',
              }}
            >
              Cảnh {activeSlot.idx + 1}/{mainSlots.length}: {activeSlot.slot.label}
            </span>
          )}
        </div>

        {/* Center Play overlay when paused */}
        {!isPlaying && (
          <div
            style={{
              position: 'absolute',
              inset: 0,
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
              background: 'rgba(0,0,0,0.2)',
              pointerEvents: 'none',
            }}
          >
            <div
              style={{
                width: 48,
                height: 48,
                borderRadius: 999,
                background: 'rgba(10, 14, 24, 0.72)',
                backdropFilter: 'blur(12px)',
                border: '1px solid rgba(255,255,255,0.3)',
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'center',
                color: '#fff',
              }}
            >
              <Play size={20} fill="#fff" style={{ marginLeft: 3 }} />
            </div>
          </div>
        )}
      </div>

      {/* Interactive Storyboard Controls & Multi-Slot Scrubber */}
      <div
        style={{
          padding: '8px 12px 10px',
          background: 'rgba(14, 17, 25, 0.96)',
          borderTop: '1px solid rgba(255,255,255,0.08)',
          display: 'flex',
          flexDirection: 'column',
          gap: 7,
        }}
      >
        {/* Multi-Slot Storyboard Scrubber (2 clean lanes: slot pills + dedicated progress rail) */}
        <div style={{ display: 'flex', flexDirection: 'column', gap: 5 }}>
          <div style={{ display: 'flex', gap: 3 }}>
            {mainSlots.map((seg) => {
              const widthPct = ((seg.endUs - seg.startUs) / totalUs) * 100;
              const isActive = activeSlot?.idx === seg.idx;
              const isPast = playheadUs >= seg.endUs;
              return (
                <button
                  type="button"
                  key={seg.slot.id + seg.idx}
                  onClick={() => {
                    seekToUs(seg.startUs + 50_000);
                    onSelectSlot?.(seg.idx);
                  }}
                  style={{
                    width: `${widthPct}%`,
                    minWidth: 0,
                    height: 18,
                    borderRadius: 4,
                    padding: '0 5px',
                    cursor: 'pointer',
                    background: isActive
                      ? 'rgba(56, 155, 255, 0.34)'
                      : isPast
                        ? 'rgba(56, 155, 255, 0.16)'
                        : 'rgba(255, 255, 255, 0.08)',
                    border: isActive
                      ? '1px solid rgba(56, 155, 255, 0.78)'
                      : '1px solid rgba(255,255,255,0.1)',
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'center',
                    overflow: 'hidden',
                  }}
                  title={`#${seg.idx + 1} ${seg.slot.label} (${((seg.endUs - seg.startUs) / US_PER_SEC).toFixed(1)}s)`}
                >
                  <span
                    className="mono"
                    style={{
                      fontSize: 9.5,
                      fontWeight: 700,
                      color: isActive ? '#ffffff' : 'rgba(226, 232, 240, 0.86)',
                      overflow: 'hidden',
                      textOverflow: 'ellipsis',
                      whiteSpace: 'nowrap',
                    }}
                  >
                    #{seg.idx + 1}
                  </span>
                </button>
              );
            })}
          </div>

          {/* Dedicated scrub rail below slot pills — zero collision with labels */}
          <div
            style={{
              position: 'relative',
              height: 10,
              display: 'flex',
              alignItems: 'center',
              cursor: 'pointer',
            }}
            onClick={(e) => {
              const rect = e.currentTarget.getBoundingClientRect();
              const ratio = Math.max(0, Math.min(1, (e.clientX - rect.left) / Math.max(1, rect.width)));
              seekToUs(Math.round(ratio * totalUs));
            }}
            title="Bấm hoặc kéo để tua nhanh Demo"
          >
            <div
              style={{
                width: '100%',
                height: 4,
                borderRadius: 99,
                background: 'rgba(255,255,255,0.14)',
                overflow: 'hidden',
              }}
            >
              <div
                style={{
                  width: `${progressPct}%`,
                  height: '100%',
                  background: 'linear-gradient(90deg, #0a84ff, #38bdf8)',
                }}
              />
            </div>
            <div
              style={{
                position: 'absolute',
                left: `calc(${progressPct}% - 5px)`,
                top: 0,
                width: 10,
                height: 10,
                borderRadius: 999,
                background: '#ffffff',
                border: '2px solid #389bff',
                boxShadow: '0 0 8px rgba(56,155,255,0.85)',
                pointerEvents: 'none',
              }}
            />
          </div>
        </div>

        {/* Transport & Audio Controls */}
        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 8 }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
            <button
              type="button"
              onClick={() => setIsPlaying((p) => !p)}
              style={{
                display: 'inline-flex',
                alignItems: 'center',
                gap: 5,
                padding: '4px 10px',
                borderRadius: 7,
                border: '1px solid rgba(255,255,255,0.16)',
                background: isPlaying ? 'rgba(56, 155, 255, 0.24)' : 'rgba(255,255,255,0.08)',
                color: '#ffffff',
                fontSize: 11,
                fontWeight: 650,
                cursor: 'pointer',
              }}
            >
              {isPlaying ? <Pause size={12} /> : <Play size={12} fill="#fff" />}
              {isPlaying ? 'Tạm dừng' : 'Phát Demo'}
            </button>
            <button
              type="button"
              onClick={() => {
                seekToUs(0);
                setIsPlaying(true);
              }}
              style={{
                display: 'inline-flex',
                alignItems: 'center',
                justifyContent: 'center',
                padding: '4px 7px',
                borderRadius: 7,
                border: '1px solid rgba(255,255,255,0.12)',
                background: 'rgba(255,255,255,0.05)',
                color: '#cbd5e1',
                cursor: 'pointer',
              }}
              title="Phát lại từ đầu"
            >
              <RotateCcw size={12} />
            </button>
            <span className="mono" style={{ fontSize: 10.5, color: '#cbd5e1', marginLeft: 2 }}>
              {(playheadUs / US_PER_SEC).toFixed(1)}s / {(totalUs / US_PER_SEC).toFixed(1)}s
            </span>
          </div>

          {audioUrl && (
            <button
              type="button"
              onClick={() => {
                setSoundEnabled((s) => {
                  const next = !s;
                  if (next && !isPlaying) setIsPlaying(true);
                  return next;
                });
              }}
              style={{
                display: 'inline-flex',
                alignItems: 'center',
                gap: 5,
                padding: '4px 9px',
                borderRadius: 7,
                border: soundEnabled ? '1px solid rgba(52, 211, 153, 0.55)' : '1px solid rgba(255,255,255,0.14)',
                background: soundEnabled ? 'rgba(52, 211, 153, 0.16)' : 'rgba(255,255,255,0.06)',
                color: soundEnabled ? '#6ee7b7' : '#cbd5e1',
                fontSize: 10.5,
                fontWeight: 600,
                cursor: 'pointer',
                maxWidth: 210,
              }}
              title="Nghe thử nhạc nền theo mẫu"
            >
              {soundEnabled ? <Volume2 size={12} /> : <VolumeX size={12} />}
              <Music size={10} />
              <span style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                {soundEnabled ? musicPreset?.name ?? 'Đang bật nhạc' : 'Bật nhạc mẫu'}
              </span>
            </button>
          )}
        </div>
      </div>
    </div>
  );
};
