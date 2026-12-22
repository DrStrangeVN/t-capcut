import React, { useEffect, useRef, useState } from 'react';
import { Play } from 'lucide-react';
import type { VideoTemplatePreset } from '@t-capcut/presets/templates';
import { TemplateLivePreview } from './TemplateLivePreview';

export interface TemplateVideoCardProps {
  template: VideoTemplatePreset;
  height?: number;
  hovered?: boolean;
  autoPlay?: boolean;
  autoPlayOnVisible?: boolean;
  showPlayHint?: boolean;
}

// Lightweight global concurrency cap so up to 4 visible CapCut feed cards animate simultaneously without GPU spikes
const MAX_VISIBLE_AUTOPLAY = 4;
let nextCardUid = 1;
const visibleQueue = new Map<number, (granted: boolean) => void>();

function reconcileVisibleAutoplay() {
  let slot = 0;
  for (const [, setGranted] of visibleQueue) {
    setGranted(slot < MAX_VISIBLE_AUTOPLAY);
    slot++;
  }
}

/**
 * CapCut-style real media template card:
 * - Renders the real pre-rendered WYSIWYG .webp poster at rest (0ms GPU paint, 0 canvas overhead).
 * - Crossfades smoothly into the real H.264 .mp4 preview video on hover, autoPlay, or while visible in viewport (capped to 4 concurrent).
 * - Falls back gracefully to TemplateLivePreview for custom/imported URL templates without pre-rendered MP4s.
 */
export const TemplateVideoCard: React.FC<TemplateVideoCardProps> = ({
  template,
  height = 180,
  hovered,
  autoPlay = false,
  autoPlayOnVisible = false,
  showPlayHint = true,
}) => {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const cardUidRef = useRef<number>(0);
  if (cardUidRef.current === 0) cardUidRef.current = nextCardUid++;
  const [localHover, setLocalHover] = useState(false);
  const [visibleSlotGranted, setVisibleSlotGranted] = useState(false);
  const [videoReady, setVideoReady] = useState(false);
  const [mediaFailed, setMediaFailed] = useState(false);

  const posterUrl = template.previewPosterUrl;
  const videoUrl = template.previewVideoUrl;
  const isHovered = hovered ?? localHover;
  const activePlay = autoPlay || isHovered || (autoPlayOnVisible && visibleSlotGranted);

  useEffect(() => {
    setMediaFailed(false);
    setVideoReady(false);
  }, [template.id, posterUrl, videoUrl]);

  useEffect(() => {
    const uid = cardUidRef.current;
    if (!autoPlayOnVisible || !posterUrl || !videoUrl || mediaFailed || typeof IntersectionObserver === 'undefined') {
      visibleQueue.delete(uid);
      reconcileVisibleAutoplay();
      setVisibleSlotGranted(false);
      return;
    }
    const el = containerRef.current;
    if (!el) return;
    const obs = new IntersectionObserver(
      (entries) => {
        const entry = entries[0];
        if (!entry) return;
        if (entry.isIntersecting && entry.intersectionRatio >= 0.4) {
          if (!visibleQueue.has(uid)) {
            visibleQueue.set(uid, setVisibleSlotGranted);
            reconcileVisibleAutoplay();
          }
        } else if (visibleQueue.has(uid)) {
          visibleQueue.delete(uid);
          setVisibleSlotGranted(false);
          reconcileVisibleAutoplay();
        }
      },
      { threshold: [0, 0.4, 0.75] }
    );
    obs.observe(el);
    return () => {
      obs.disconnect();
      visibleQueue.delete(uid);
      reconcileVisibleAutoplay();
    };
  }, [autoPlayOnVisible, posterUrl, videoUrl, mediaFailed]);

  useEffect(() => {
    const vid = videoRef.current;
    if (!vid) return;
    if (activePlay) {
      vid.currentTime = 0;
      void vid.play().catch(() => {});
    } else {
      vid.pause();
      setVideoReady(false);
    }
  }, [activePlay]);

  if (!posterUrl || !videoUrl || mediaFailed) {
    return (
      <TemplateLivePreview
        template={template}
        height={height}
        hovered={hovered}
        autoPlay={autoPlay}
        compact
        fillMode="poster"
        showPlayHint={showPlayHint}
        showSlotProgress
      />
    );
  }

  return (
    <div
      ref={containerRef}
      onMouseEnter={() => setLocalHover(true)}
      onMouseLeave={() => setLocalHover(false)}
      style={{
        position: 'relative',
        width: '100%',
        height,
        overflow: 'hidden',
        background: '#090b10',
        userSelect: 'none',
      }}
    >
      {/* Crisp real WYSIWYG poster image */}
      <img
        src={posterUrl}
        alt={template.name}
        loading="lazy"
        decoding="async"
        draggable={false}
        onError={() => setMediaFailed(true)}
        style={{
          position: 'absolute',
          inset: 0,
          width: '100%',
          height: '100%',
          objectFit: 'cover',
          objectPosition: 'center 22%',
          display: 'block',
          transform: activePlay ? 'scale(1.03)' : 'scale(1)',
          transition: 'transform 0.35s ease',
        }}
      />

      {/* Real H.264 MP4 preview mounted only when hovered or auto-playing */}
      {activePlay && (
        <video
          ref={videoRef}
          src={videoUrl}
          poster={posterUrl}
          muted
          loop
          playsInline
          autoPlay
          preload="auto"
          onPlaying={() => setVideoReady(true)}
          onError={() => setVideoReady(false)}
          style={{
            position: 'absolute',
            inset: 0,
            width: '100%',
            height: '100%',
            objectFit: 'cover',
            objectPosition: 'center 22%',
            display: 'block',
            opacity: videoReady ? 1 : 0,
            transition: 'opacity 0.18s ease',
          }}
        />
      )}

      {/* Subtle bottom gradient for badge legibility */}
      <div
        style={{
          position: 'absolute',
          inset: 'auto 0 0 0',
          height: 44,
          background: 'linear-gradient(180deg, rgba(0,0,0,0) 0%, rgba(4,6,12,0.72) 100%)',
          pointerEvents: 'none',
        }}
      />

      {/* Play hint / active playback pill */}
      {showPlayHint && (
        <div
          style={{
            position: 'absolute',
            right: 7,
            bottom: 7,
            display: 'inline-flex',
            alignItems: 'center',
            gap: 4,
            padding: '2.5px 7px',
            borderRadius: 999,
            background: activePlay && videoReady ? 'rgba(10, 132, 255, 0.88)' : 'rgba(8, 10, 16, 0.72)',
            backdropFilter: 'blur(8px)',
            border: '1px solid rgba(255,255,255,0.16)',
            color: '#fff',
            fontSize: 9.5,
            fontWeight: 700,
            letterSpacing: '0.02em',
            pointerEvents: 'none',
          }}
        >
          {activePlay && videoReady ? (
            <>
              <span
                style={{
                  width: 5,
                  height: 5,
                  borderRadius: '50%',
                  background: '#ffffff',
                }}
              />
              PREVIEW
            </>
          ) : (
            <>
              <Play size={9} fill="#ffffff" /> VIDEO
            </>
          )}
        </div>
      )}
    </div>
  );
};
