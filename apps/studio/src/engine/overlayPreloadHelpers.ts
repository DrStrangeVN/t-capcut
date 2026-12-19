import type { Clip } from '@t-capcut/schema';

const GENERIC_FONT_FAMILIES = new Set([
  'sans-serif',
  'serif',
  'monospace',
  'cursive',
  'fantasy',
  'system-ui',
  '-apple-system',
  'blinkmacsystemfont',
  'ui-sans-serif',
  'ui-serif',
  'ui-monospace',
  'ui-rounded',
  'emoji',
  'math',
  'fangsong',
]);

export interface FontFaceSetLike {
  load?: (font: string, text?: string) => Promise<unknown>;
  ready?: Promise<unknown>;
}

/**
 * Splits a CSS font-family stack into normalized individual concrete (non-generic) family names.
 */
export function extractConcreteFontFamilies(fontFamilyStack?: string | null): string[] {
  if (!fontFamilyStack) return [];
  const families: string[] = [];
  let cur = '';
  let quote: '"' | "'" | null = null;
  for (let i = 0; i < fontFamilyStack.length; i++) {
    const ch = fontFamilyStack[i]!;
    if (quote) {
      if (ch === '\\' && i + 1 < fontFamilyStack.length) {
        cur += fontFamilyStack[i + 1]!;
        i++;
      } else if (ch === quote) {
        quote = null;
      } else {
        cur += ch;
      }
    } else if (ch === '"' || ch === "'") {
      quote = ch;
    } else if (ch === ',') {
      const cleaned = cur.trim();
      if (cleaned && !GENERIC_FONT_FAMILIES.has(cleaned.toLowerCase())) {
        families.push(cleaned);
      }
      cur = '';
    } else {
      cur += ch;
    }
  }
  const tail = cur.trim();
  if (tail && !GENERIC_FONT_FAMILIES.has(tail.toLowerCase())) {
    families.push(tail);
  }
  return Array.from(new Set(families));
}

function formatFontSpec(family: string, weight: number | string, italic: boolean, sizePx = 48): string {
  const escaped = family.replace(/\\/g, '\\\\').replace(/"/g, '\\"');
  const stylePrefix = italic ? 'italic ' : '';
  return `${stylePrefix}${weight} ${sizePx}px "${escaped}"`;
}

const PRELOAD_SAMPLE_TEXT =
  'AaBbCcĐđĂăÂâÊêÔôƠơƯưÁÀẢÃẠẤẦẨẪẬẮẰẲẴẶÉÈẺẼẸẾỀỂỄỆÍÌỈĨỊÓÒỎÕỌỐỒỔỖỘỚỜỞỠỢÚÙỦŨỤỨỪỬỮỰÝỲỶỸỴ0123';

export interface FontLoadRequest {
  spec: string;
  sampleText: string;
}

function mergeSampleChars(base: string, extraParts: Array<string | undefined | null>): string {
  const seen = new Set<string>();
  const out: string[] = [];
  const push = (str: string) => {
    for (const ch of str) {
      if (ch === '\n' || ch === '\r' || ch === '\t') continue;
      if (!seen.has(ch)) {
        seen.add(ch);
        out.push(ch);
      }
    }
  };
  push(base);
  for (const part of extraParts) {
    if (part) push(part);
  }
  return out.join('');
}

/**
 * Collects every unique CSS Font Loading API descriptor together with the exact unique characters
 * rendered by matching text clips (plus Latin + full Vietnamese toned vowels) so `@font-face`
 * rules using `unicode-range` subsets (Vietnamese, CJK, Cyrillic, symbols) are loaded before Frame 0.
 */
export function collectFontLoadRequestsForClips(clips: ReadonlyArray<Clip>): FontLoadRequest[] {
  const bySpec = new Map<string, string[]>();
  const addSpec = (spec: string, sample: string) => {
    const list = bySpec.get(spec);
    if (list) list.push(sample);
    else bySpec.set(spec, [sample]);
  };

  for (const clip of clips) {
    if (clip.kind !== 'text' || !clip.text) continue;
    const t = clip.text;
    const families = extractConcreteFontFamilies(t.fontFamily);
    if (families.length === 0) continue;
    const weight = t.fontWeight || 700;
    const italic = Boolean(t.italic);
    const wordsText = t.words && t.words.length > 0 ? t.words.map((w) => w.text).join('') : '';
    const mainSample = `${t.text || ''}${wordsText}`;
    for (const family of families) {
      addSpec(formatFontSpec(family, weight, italic, 48), mainSample);
      if (t.subtitleText && t.subtitleText.trim()) {
        addSpec(formatFontSpec(family, 600, false, 32), t.subtitleText);
      }
      if (t.badgeText) {
        addSpec(formatFontSpec(family, 800, false, 32), t.badgeText);
      }
    }
  }

  return Array.from(bySpec.entries()).map(([spec, parts]) => ({
    spec,
    sampleText: mergeSampleChars(PRELOAD_SAMPLE_TEXT, parts),
  }));
}

/**
 * Collects every unique CSS Font Loading API descriptor needed by Canvas2D text clips
 * (including italic/weight variations and subtitle/badge weights) so lazy `@font-face` rules
 * are explicitly fetched and decoded before Frame 0 of WYSIWYG / Headless renders.
 */
export function collectFontLoadSpecsForClips(clips: ReadonlyArray<Clip>): string[] {
  return collectFontLoadRequestsForClips(clips).map((r) => r.spec);
}

/**
 * Explicitly triggers `document.fonts.load(...)` for every unique text-clip font face before
 * awaiting `document.fonts.ready`. Prevents Headless / WYSIWYG Frame 0 fallback to system fonts.
 */
export async function preloadTextFontsForClips(
  clips: ReadonlyArray<Clip>,
  fontSet: FontFaceSetLike | null | undefined = typeof document !== 'undefined' ? document.fonts : null
): Promise<string[]> {
  const requests = collectFontLoadRequestsForClips(clips);
  const specs = requests.map((r) => r.spec);
  if (!fontSet) return specs;

  if (typeof fontSet.load === 'function' && requests.length > 0) {
    await Promise.all(
      requests.map(({ spec, sampleText }) =>
        Promise.resolve()
          .then(() => fontSet.load!(spec, sampleText))
          .catch(() => [])
      )
    );
  }
  if (fontSet.ready) {
    await fontSet.ready.catch(() => {});
  }
  return specs;
}
