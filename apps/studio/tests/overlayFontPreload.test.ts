import test from 'node:test';
import assert from 'node:assert/strict';
import {
  createDefaultAudioState,
  createDefaultChromaKey,
  createDefaultColorGrade,
  createDefaultMask,
  createDefaultSpeed,
  createDefaultTextStyle,
  createDefaultTransform,
  type Clip,
} from '@t-capcut/schema';
import {
  collectFontLoadRequestsForClips,
  collectFontLoadSpecsForClips,
  extractConcreteFontFamilies,
  preloadTextFontsForClips,
} from '../src/engine/overlayPreloadHelpers.ts';

function makeTextClip(
  id: string,
  overrides: Partial<NonNullable<Clip['text']>>
): Clip {
  return {
    id,
    trackId: 'track_text_1',
    assetId: null,
    kind: 'text',
    name: id,
    timelineStartUs: 0,
    durationUs: 2_000_000,
    sourceStartUs: 0,
    sourceDurationUs: 2_000_000,
    locked: false,
    disabled: false,
    transform: createDefaultTransform(),
    colorGrade: createDefaultColorGrade(),
    chromaKey: createDefaultChromaKey(),
    mask: createDefaultMask(),
    speed: createDefaultSpeed(),
    audio: createDefaultAudioState(),
    keyframes: {},
    effects: [],
    aiMattingEnabled: false,
    autoReframeEnabled: false,
    text: {
      ...createDefaultTextStyle('Sample Text'),
      ...overrides,
    },
  };
}

test('extractConcreteFontFamilies strips quotes, skips generic keywords, and deduplicates', () => {
  assert.deepEqual(
    extractConcreteFontFamilies('"Be Vietnam Pro", \'TikTok Display\', -apple-system, BlinkMacSystemFont, sans-serif'),
    ['Be Vietnam Pro', 'TikTok Display']
  );
  assert.deepEqual(extractConcreteFontFamilies('sans-serif, monospace, system-ui'), []);
  assert.deepEqual(extractConcreteFontFamilies('Montserrat, "Montserrat", serif'), ['Montserrat']);
  assert.deepEqual(extractConcreteFontFamilies(''), []);
  assert.deepEqual(extractConcreteFontFamilies(null), []);
});

test('collectFontLoadSpecsForClips gathers unique weights, italic, subtitle, and badge specs from text clips only', () => {
  const clips: Clip[] = [
    makeTextClip('t1', {
      fontFamily: '"Be Vietnam Pro", sans-serif',
      fontWeight: 800,
      italic: false,
      subtitleText: 'Sub line',
      badgeText: 'HOT',
    }),
    makeTextClip('t2', {
      fontFamily: '"CapCut DisplayVN", -apple-system, sans-serif',
      fontWeight: 700,
      italic: true,
    }),
    // Duplicate of t2 should not produce duplicate load specs
    makeTextClip('t3', {
      fontFamily: '"CapCut DisplayVN", sans-serif',
      fontWeight: 700,
      italic: true,
    }),
    // Non-text clip must be ignored
    {
      ...makeTextClip('v1', {}),
      kind: 'video',
      text: undefined,
    },
  ];

  const specs = collectFontLoadSpecsForClips(clips);
  assert.ok(specs.includes('800 48px "Be Vietnam Pro"'));
  assert.ok(specs.includes('600 32px "Be Vietnam Pro"'));
  assert.ok(specs.includes('800 32px "Be Vietnam Pro"'));
  assert.ok(specs.includes('italic 700 48px "CapCut DisplayVN"'));
  assert.equal(specs.filter((s) => s.includes('CapCut DisplayVN')).length, 1);
});

test('preloadTextFontsForClips explicitly calls document.fonts.load for every text clip font before awaiting ready', async () => {
  const events: string[] = [];
  const loadedArgs: Array<{ spec: string; sample?: string }> = [];

  const mockFonts = {
    load: async (spec: string, sample?: string) => {
      loadedArgs.push({ spec, sample });
      await new Promise((r) => setTimeout(r, 5));
      if (spec.includes('BrokenFont')) {
        events.push(`load-fail:${spec}`);
        throw new Error('404 font missing');
      }
      events.push(`load-ok:${spec}`);
      return [];
    },
    get ready() {
      events.push('ready-awaited');
      return Promise.resolve();
    },
  };

  const clips: Clip[] = [
    makeTextClip('c1', { fontFamily: '"CapCut Vietnamese Bold", sans-serif', fontWeight: 900, italic: false }),
    makeTextClip('c2', { fontFamily: '"BrokenFont", sans-serif', fontWeight: 700, italic: true }),
  ];

  const specs = await preloadTextFontsForClips(clips, mockFonts);
  assert.equal(specs.length, 2);
  assert.equal(loadedArgs.length, 2);
  assert.ok(loadedArgs.some((a) => a.spec === '900 48px "CapCut Vietnamese Bold"' && a.sample?.includes('Đđ')));
  assert.ok(loadedArgs.some((a) => a.spec === 'italic 700 48px "BrokenFont"'));

  const readyIdx = events.indexOf('ready-awaited');
  const okIdx = events.indexOf('load-ok:900 48px "CapCut Vietnamese Bold"');
  const failIdx = events.indexOf('load-fail:italic 700 48px "BrokenFont"');
  assert.ok(okIdx >= 0 && failIdx >= 0 && readyIdx > okIdx && readyIdx > failIdx, `Expected fonts.load before fonts.ready, got: ${events.join(' -> ')}`);

  // Graceful no-op when fontSet is unavailable
  const fallbackSpecs = await preloadTextFontsForClips(clips, null);
  assert.equal(fallbackSpecs.length, 2);
});

test('collectFontLoadRequestsForClips includes clip-specific Vietnamese toned and CJK glyphs for unicode-range subsets', async () => {
  const clips: Clip[] = [
    makeTextClip('c_vi_cjk', {
      fontFamily: '"CapCut SubsetFont", sans-serif',
      fontWeight: 700,
      text: 'Bí quyết giữ chân 東京',
      subtitleText: 'Phụ đề tiếng Việt ử ậ',
      badgeText: '🔥MỚI',
      words: [{ text: 'tuyệt', startUs: 0, endUs: 500_000 }],
    }),
  ];

  const reqs = collectFontLoadRequestsForClips(clips);
  const mainReq = reqs.find((r) => r.spec === '700 48px "CapCut SubsetFont"');
  const subReq = reqs.find((r) => r.spec === '600 32px "CapCut SubsetFont"');
  const badgeReq = reqs.find((r) => r.spec === '800 32px "CapCut SubsetFont"');
  assert.ok(mainReq && subReq && badgeReq);
  assert.ok(mainReq.sampleText.includes('ế') && mainReq.sampleText.includes('東') && mainReq.sampleText.includes('ệ'));
  assert.ok(subReq.sampleText.includes('ử') && subReq.sampleText.includes('ậ'));
  assert.ok(badgeReq.sampleText.includes('Ớ'));

  const seenSamples: string[] = [];
  await preloadTextFontsForClips(clips, {
    load: async (_spec: string, sample?: string) => {
      if (sample) seenSamples.push(sample);
      return [];
    },
    ready: Promise.resolve(),
  });
  assert.ok(seenSamples.some((s) => s.includes('東') && s.includes('ế')));
});
