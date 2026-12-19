// Cloned CapCut WordArt, Karaoke & Text Templates backed by JSON catalog for lazy loading
import type { TextPreset } from './text-catalog.js';
import type { ComposedTextTemplate } from './sub-templates-catalog.js';
import rawTexts from './catalogs/capcut-cloned-texts.json' with { type: 'json' };

const typed = rawTexts as unknown as {
  wordArts: TextPreset[];
  karaokes: TextPreset[];
  textTemplates: ComposedTextTemplate[];
};

export const CAPCUT_CLONED_WORDARTS: TextPreset[] = typed.wordArts;
export const CAPCUT_CLONED_KARAOKES: TextPreset[] = typed.karaokes;
export const CAPCUT_CLONED_TEXT_TEMPLATES: ComposedTextTemplate[] = typed.textTemplates;
