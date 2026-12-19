// Cloned CapCut Trending Templates backed by JSON catalog for lazy loading
import type { VideoTemplatePreset } from './templates-catalog.js';
import rawTemplates from './catalogs/capcut-cloned-templates.json' with { type: 'json' };

export const CAPCUT_CLONED_TEMPLATES: VideoTemplatePreset[] = rawTemplates as unknown as VideoTemplatePreset[];
