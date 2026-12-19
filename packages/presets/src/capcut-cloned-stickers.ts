// Cloned CapCut Animated GIF/PNG Stickers backed by JSON catalog for lazy loading
import type { StickerPreset } from './stickers-catalog.js';
import rawStickers from './catalogs/capcut-cloned-stickers.json' with { type: 'json' };

export const CAPCUT_CLONED_STICKERS: StickerPreset[] = rawStickers as unknown as StickerPreset[];
