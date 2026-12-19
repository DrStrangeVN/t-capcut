import { resolveEffectiveClips } from './compound.js';
import type { Clip, Project } from './types.js';

export interface WysiwygParityAssessment {
  required: boolean;
  reasons: string[];
  recommendedMode: 'wysiwyg-pipe' | 'hardware';
}

function hasClipRichAnimation(clip: Clip): boolean {
  const anim = clip.animation;
  if (!anim) return false;
  return Boolean(
    (anim.in && anim.in !== 'none') ||
      (anim.out && anim.out !== 'none') ||
      (anim.combo && anim.combo !== 'none')
  );
}

function hasRichWordArtOrKaraoke(clip: Clip): boolean {
  const t = clip.text;
  if (!t) return false;
  return Boolean(
    t.karaokeEnabled ||
      t.behindSubject ||
      (t.bubbleStyle && t.bubbleStyle !== 'none') ||
      t.glowColor ||
      t.gradientColors ||
      (t.outerStrokeWidth && t.outerStrokeWidth > 0) ||
      (t.extrudeDepth && t.extrudeDepth > 0) ||
      (t.curveAngle && Math.abs(t.curveAngle) > 0.5) ||
      (t.animationIn && t.animationIn !== 'none') ||
      (t.animationOut && t.animationOut !== 'none') ||
      (t.animationLoop && t.animationLoop !== 'none') ||
      Boolean(t.badgeText) ||
      Boolean(t.accentBarColor) ||
      Boolean(t.templateId)
  );
}

/**
 * Determines whether a project uses WebGL2 GPU shaders, GLSL transitions, animated GIF/WebP or Lottie
 * stickers, WordArt/Karaoke typography, masks, speed curves, or compositing features that require
 * WYSIWYG GPU Pipe export for 100% Preview <-> Export <-> Headless MCP parity.
 */
export function projectRequiresWysiwyg(project: Project): WysiwygParityAssessment {
  const reasons = new Set<string>();
  const clips = resolveEffectiveClips(project);

  const bgMode = project.settings.canvasBackground?.mode;
  if (bgMode === 'blur' || bgMode === 'gradient') {
    reasons.add('Canvas Background (Blur/Gradient)');
  }

  for (const clip of clips) {
    if (clip.disabled) continue;

    if (clip.kind === 'effect' || clip.effects.some((e) => e.enabled !== false)) {
      reasons.add('WebGL2 VFX Shaders');
    }
    if (clip.kind === 'adjustment') {
      reasons.add('Adjustment Layer');
    }
    if (clip.transitionIn && clip.transitionIn.type && clip.transitionIn.type !== 'none') {
      reasons.add('GLSL Transitions');
    }
    if (clip.kind === 'sticker' && clip.sticker) {
      if (clip.sticker.lottieJson) reasons.add('Lottie Animated Stickers');
      else if (clip.sticker.imageFilename && /\.(gif|webp)$/i.test(clip.sticker.imageFilename)) {
        reasons.add('Animated GIF/WebP Stickers');
      } else if (clip.sticker.particleType) {
        reasons.add('Particle Stickers');
      } else {
        reasons.add('Stickers Overlay');
      }
    }
    if (clip.kind === 'text' && hasRichWordArtOrKaraoke(clip)) {
      reasons.add('WordArt / Karaoke Captions');
    }
    if (clip.speed.mode === 'curve') {
      reasons.add('Speed Ramp Curve');
    }
    if (clip.mask.shape && clip.mask.shape !== 'none') {
      reasons.add('Vector Mask');
    }
    if (clip.chromaKey.enabled) {
      reasons.add('Chroma Key');
    }
    if (clip.aiMattingEnabled) {
      reasons.add('AI Person/Object Matting');
    }
    if (hasClipRichAnimation(clip)) {
      reasons.add('Clip Motion Animations');
    }
    if (clip.transform.blendMode && clip.transform.blendMode !== 'normal') {
      reasons.add('Blend Mode Compositing');
    }
    if (clip.retouch && (clip.retouch.smoothSkin > 0 || clip.retouch.brighten > 0 || clip.retouch.glow > 0)) {
      reasons.add('Beauty Retouch');
    }
    const kfKeys = Object.keys(clip.keyframes ?? {}).filter((k) => (clip.keyframes[k as keyof typeof clip.keyframes]?.length ?? 0) >= 2);
    if (kfKeys.some((k) => k !== 'volume')) {
      reasons.add('Animated Keyframe Curves');
    }
  }

  const list = Array.from(reasons);
  return {
    required: list.length > 0,
    reasons: list,
    recommendedMode: list.length > 0 ? 'wysiwyg-pipe' : 'hardware',
  };
}
