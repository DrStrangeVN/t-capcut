import { useEffect, useState } from 'react';
import type {
  BuiltinLutPreset,
  ComposedTextTemplate,
  LutCategory,
  StickerCategory,
  StickerPreset,
  SubTemplateBlock,
  TemplateCategory,
  TextPreset,
  TextPresetCategory,
  VideoTemplatePreset,
} from '@t-capcut/presets';

export interface LutsCatalogBundle {
  catalog: BuiltinLutPreset[];
  categories: Array<{ id: LutCategory | 'all'; label: string }>;
  byId: Record<string, BuiltinLutPreset>;
}

export interface TextCatalogBundle {
  catalog: TextPreset[];
  categories: Array<{ id: TextPresetCategory | 'all'; label: string }>;
  templates: ComposedTextTemplate[];
}

export interface StickersCatalogBundle {
  catalog: StickerPreset[];
  categories: Array<{ id: StickerCategory | 'all'; label: string }>;
}

export interface TemplatesCatalogBundle {
  catalog: VideoTemplatePreset[];
  categories: Array<{ id: TemplateCategory | 'all'; label: string }>;
  byId: Record<string, VideoTemplatePreset>;
}

let lutsPromise: Promise<LutsCatalogBundle> | null = null;
let textPromise: Promise<TextCatalogBundle> | null = null;
let stickersPromise: Promise<StickersCatalogBundle> | null = null;
let templatesPromise: Promise<TemplatesCatalogBundle> | null = null;
let subTemplatesPromise: Promise<SubTemplateBlock[]> | null = null;

export function loadLutsCatalog(): Promise<LutsCatalogBundle> {
  if (!lutsPromise) {
    lutsPromise = import('@t-capcut/presets/luts').then((m) => ({
      catalog: m.LUTS_CATALOG,
      categories: m.LUT_CATEGORIES,
      byId: m.LUT_BY_ID,
    }));
  }
  return lutsPromise;
}

export function loadTextCatalog(): Promise<TextCatalogBundle> {
  if (!textPromise) {
    textPromise = Promise.all([
      import('@t-capcut/presets/text'),
      import('@t-capcut/presets/sub-templates'),
    ]).then(([tMod, subMod]) => ({
      catalog: tMod.TEXT_CATALOG,
      categories: tMod.TEXT_CATEGORIES,
      templates: subMod.TEXT_TEMPLATES_CATALOG,
    }));
  }
  return textPromise;
}

export function loadStickersCatalog(): Promise<StickersCatalogBundle> {
  if (!stickersPromise) {
    stickersPromise = import('@t-capcut/presets/stickers').then((m) => ({
      catalog: m.STICKERS_CATALOG,
      categories: m.STICKER_CATEGORIES,
    }));
  }
  return stickersPromise;
}

export function loadTemplatesCatalog(): Promise<TemplatesCatalogBundle> {
  if (!templatesPromise) {
    templatesPromise = import('@t-capcut/presets/templates').then((m) => ({
      catalog: m.VIDEO_TEMPLATES_CATALOG,
      categories: m.TEMPLATE_CATEGORIES,
      byId: m.TEMPLATE_BY_ID,
    }));
  }
  return templatesPromise;
}

export function loadSubTemplatesCatalog(): Promise<SubTemplateBlock[]> {
  if (!subTemplatesPromise) {
    subTemplatesPromise = import('@t-capcut/presets/sub-templates').then((m) => m.SUB_TEMPLATES_CATALOG);
  }
  return subTemplatesPromise;
}

export function useLazyLutsCatalog(enabled = true): LutsCatalogBundle | null {
  const [data, setData] = useState<LutsCatalogBundle | null>(null);
  useEffect(() => {
    if (!enabled || data) return;
    let alive = true;
    void loadLutsCatalog().then((res) => {
      if (alive) setData(res);
    });
    return () => {
      alive = false;
    };
  }, [enabled, data]);
  return data;
}

export function useLazyTextCatalog(enabled = true): TextCatalogBundle | null {
  const [data, setData] = useState<TextCatalogBundle | null>(null);
  useEffect(() => {
    if (!enabled || data) return;
    let alive = true;
    void loadTextCatalog().then((res) => {
      if (alive) setData(res);
    });
    return () => {
      alive = false;
    };
  }, [enabled, data]);
  return data;
}

export function useLazyStickersCatalog(enabled = true): StickersCatalogBundle | null {
  const [data, setData] = useState<StickersCatalogBundle | null>(null);
  useEffect(() => {
    if (!enabled || data) return;
    let alive = true;
    void loadStickersCatalog().then((res) => {
      if (alive) setData(res);
    });
    return () => {
      alive = false;
    };
  }, [enabled, data]);
  return data;
}

export function useLazyTemplatesCatalog(enabled = true): TemplatesCatalogBundle | null {
  const [data, setData] = useState<TemplatesCatalogBundle | null>(null);
  useEffect(() => {
    if (!enabled || data) return;
    let alive = true;
    void loadTemplatesCatalog().then((res) => {
      if (alive) setData(res);
    });
    return () => {
      alive = false;
    };
  }, [enabled, data]);
  return data;
}
