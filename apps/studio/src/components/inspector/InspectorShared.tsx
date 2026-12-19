import React from 'react';
import {
  Crosshair,
  Film,
  Gauge,
  Palette,
  Volume2,
  Zap,
} from 'lucide-react';
import type {
  BlendMode,
  ClipAnimationState,
  Clip,
  SpeedState,
} from '@t-capcut/schema';
import {
  CLIP_ANIM_COMBO_CATALOG,
  CLIP_ANIM_IN_CATALOG,
  CLIP_ANIM_OUT_CATALOG,
} from '@t-capcut/presets/core';
import type { InspectorTab } from '../../store/useEditorStore';

export const INSPECTOR_TABS: Array<{ id: InspectorTab; label: string; icon: React.ReactNode }> = [
  { id: 'transform', label: 'Video', icon: <Film size={12} /> },
  { id: 'audio', label: 'Audio', icon: <Volume2 size={12} /> },
  { id: 'speed', label: 'Speed', icon: <Gauge size={12} /> },
  { id: 'animation', label: 'Anim', icon: <Zap size={12} /> },
  { id: 'tracking', label: 'Track', icon: <Crosshair size={12} /> },
  { id: 'color', label: 'Adjust', icon: <Palette size={12} /> },
];

export const ANIM_IN_LIST: Array<{ id: NonNullable<ClipAnimationState['in']>; label: string }> = [
  { id: 'none', label: 'None' },
  ...CLIP_ANIM_IN_CATALOG.map((a) => ({ id: a.id as NonNullable<ClipAnimationState['in']>, label: a.name })),
];

export const ANIM_OUT_LIST: Array<{ id: NonNullable<ClipAnimationState['out']>; label: string }> = [
  { id: 'none', label: 'None' },
  ...CLIP_ANIM_OUT_CATALOG.map((a) => ({ id: a.id as NonNullable<ClipAnimationState['out']>, label: a.name })),
];

export const ANIM_COMBO_LIST: Array<{ id: NonNullable<ClipAnimationState['combo']>; label: string }> = [
  { id: 'none', label: 'None' },
  ...CLIP_ANIM_COMBO_CATALOG.map((a) => ({ id: a.id as NonNullable<ClipAnimationState['combo']>, label: a.name })),
];

export const BLEND_MODES: BlendMode[] = [
  'normal',
  'multiply',
  'screen',
  'overlay',
  'soft_light',
  'hard_light',
  'color_dodge',
  'darken',
  'lighten',
  'difference',
  'add',
  'exclusion',
];

export const SPEED_PRESETS: Array<{ id: NonNullable<SpeedState['presetName']>; label: string; points: SpeedState['curvePoints'] }> = [
  { id: 'montage', label: 'Montage', points: [{ position: 0, speed: 0.7 }, { position: 0.35, speed: 3.2 }, { position: 0.7, speed: 0.6 }, { position: 1, speed: 2.0 }] },
  { id: 'hero', label: 'Hero', points: [{ position: 0, speed: 1.5 }, { position: 0.45, speed: 0.35 }, { position: 0.65, speed: 0.35 }, { position: 1, speed: 2.2 }] },
  { id: 'bullet', label: 'Bullet', points: [{ position: 0, speed: 4.5 }, { position: 0.4, speed: 0.3 }, { position: 1, speed: 1.2 }] },
  { id: 'jump_cut', label: 'Jump Cut', points: [{ position: 0, speed: 1.0 }, { position: 0.5, speed: 5.0 }, { position: 1, speed: 1.0 }] },
];

export const HSL_CHANNELS: Array<{ key: string; label: string; color: string }> = [
  { key: 'red', label: 'Đỏ', color: '#ef4444' },
  { key: 'orange', label: 'Cam', color: '#f97316' },
  { key: 'yellow', label: 'Vàng', color: '#eab308' },
  { key: 'green', label: 'Lục', color: '#22c55e' },
  { key: 'aqua', label: 'Ngọc', color: '#06b6d4' },
  { key: 'blue', label: 'Lam', color: '#3b82f6' },
  { key: 'purple', label: 'Tím', color: '#8b5cf6' },
  { key: 'magenta', label: 'Hồng', color: '#ec4899' },
];

export interface InspectorClipProps {
  clip: Clip;
  previewSelectedClip: (mutator: (c: Clip) => void) => void;
  commitCurrentProject: (label: string) => Promise<void>;
  updateSelectedClip: (label: string, mutator: (c: Clip) => void) => Promise<void>;
}
