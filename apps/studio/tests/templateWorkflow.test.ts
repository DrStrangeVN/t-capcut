import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  VIBE_PRESETS,
  clampSlotTransform,
  fillRemainingByCyclingAssigned,
  fillShots,
  matchesTemplate,
  parseTextPositionBucket,
  rotateShots,
  saveTemplateSettings,
} from '../src/engine/templateWorkflow.ts';

const tpl = (id: string, name: string, slots: number, cat: 'vlog' | 'travel' = 'vlog') => ({
  id,
  name,
  desc: 'mô tả',
  category: cat,
  categoryLabel: 'Vlog',
  aspectRatio: '9:16' as const,
  bpm: 120,
  lutId: 'lut_kodak_2383',
  musicId: 'mus_vlog_morning',
  previewGradient: 'g',
  slots: Array.from({ length: slots }, (_, i) => ({ id: 's' + i, label: 'Cảnh ' + i, durationUs: 1_000_000 })),
  texts: [{ presetId: 'wa_gold_3d', text: 'GỐC', startUs: 0, durationUs: 1_000_000 }],
});

test('template workflow preserves Record<number, T> fill/rotate/match/save and adds cycling + framing helpers', () => {
  const filled = fillShots({ 1: 'keep' } as Record<number, string>, { 1: 500, 2: 800 }, 3, 0, ['a', 'b']);
  assert.deepEqual(filled.media, { 0: 'a', 1: 'keep', 2: 'b' });
  assert.equal(filled.slips[2], undefined);
  assert.equal(filled.used, 2);

  const cycled = fillRemainingByCyclingAssigned({ 0: 'a', 2: 'b' } as Record<number, string>, 5);
  assert.deepEqual(cycled.media, { 0: 'a', 1: 'a', 2: 'b', 3: 'b', 4: 'a' });
  assert.equal(cycled.added, 3);

  const rotated = rotateShots({ 0: 'a', 2: 'b' }, { 0: 100, 2: 300 }, 3);
  assert.deepEqual(rotated.media, { 0: 'b', 2: 'a' });
  assert.deepEqual(rotated.slips, { 0: 300, 2: 100 });

  assert.equal(matchesTemplate(tpl('1', 'Biển Đà Nẵng', 4, 'travel'), 'bien 120bpm'), true);
  assert.equal(matchesTemplate(tpl('1', 'Biển Đà Nẵng', 4, 'travel'), 'cyber'), false);

  const saved = saveTemplateSettings(
    tpl('base', 'Base', 2),
    'Tên riêng',
    { 0: 'MỚI' },
    { lutIntensity: 0.5, keepOriginalAudio: true, musicVolume: 0.6, pacingScale: 1.15 },
    { 0: -0.32 }
  );
  assert.ok(saved.id.startsWith('tpl_custom_'));
  assert.equal(saved.texts[0]?.text, 'MỚI');
  assert.equal(saved.texts[0]?.y, -0.32);
  assert.equal(saved.defaults?.pacingScale, 1.15);

  assert.equal(VIBE_PRESETS.length, 6);
  assert.deepEqual(clampSlotTransform({ scale: 9, x: -2, y: 0.25, fillMode: 'fit' }), {
    scale: 2.5,
    x: -0.5,
    y: 0.25,
    fillMode: 'fit',
  });
  assert.equal(parseTextPositionBucket(-0.32), 'top');
  assert.equal(parseTextPositionBucket(0), 'center');
  assert.equal(parseTextPositionBucket(0.32), 'bottom');
});
