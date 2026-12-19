// Lightweight core presets barrel (excludes heavy cloned CapCut JSON catalogs so Studio main JS stays < 450 KB)
import { createDefaultTextStyle, type TextStyleState } from '@t-capcut/schema';
import type { TextPreset } from './text-catalog.js';
import type { ComposedTextTemplate } from './sub-templates-catalog.js';

export * from './vfx-catalog.js';
export * from './transitions-catalog.js';
export * from './audio-catalog.js';
export * from './stock-catalog.js';
export * from './animations-catalog.js';
export * from './script-builder.js';
export * from './capcut-cloned-fonts.js';

export function buildTextStyleFromPreset(preset: TextPreset, textOverride?: string): TextStyleState {
  return {
    ...createDefaultTextStyle(textOverride ?? preset.sampleText),
    ...preset.style,
    text: textOverride ?? preset.sampleText,
  };
}

export function buildComposedTextStyle(
  tpl: ComposedTextTemplate,
  titleOverride?: string,
  subtitleOverride?: string
): TextStyleState {
  return {
    ...createDefaultTextStyle(titleOverride ?? tpl.titleText),
    ...tpl.style,
    text: titleOverride ?? tpl.titleText,
    subtitleText: subtitleOverride ?? tpl.subtitleText,
    accentBarColor: tpl.accentBarColor,
    templateId: tpl.id,
  };
}
