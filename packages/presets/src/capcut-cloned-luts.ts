// Cloned CapCut 3D LUT metadata backed by JSON catalog for lazy loading
import type { BuiltinLutPreset } from './luts-catalog.js';
import rawLuts from './catalogs/capcut-cloned-luts.json' with { type: 'json' };

export const CAPCUT_CLONED_LUTS: BuiltinLutPreset[] = rawLuts as unknown as BuiltinLutPreset[];
