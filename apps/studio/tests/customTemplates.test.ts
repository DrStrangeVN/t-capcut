// language: TypeScript, file: apps/studio/tests/customTemplates.test.ts, target: Node test runner
import test from 'node:test';
import assert from 'node:assert/strict';
import { createEmptyProject, US_PER_SEC, type MediaAsset } from '@t-capcut/schema';
import { VIDEO_TEMPLATES_CATALOG, applyVideoTemplateToProject } from '@t-capcut/presets/templates';
import {
  createCustomTemplateFromProject,
  deleteCustomTemplate,
  loadCustomTemplates,
  rotateAssignedSlots,
  saveCustomTemplate,
  swapSlotRecord,
} from '../src/engine/customTemplates.ts';

test('swapSlotRecord swaps occupied/occupied and occupied/empty slots without mutating input', () => {
  const orig: Record<number, string> = { 0: 'clipA', 2: 'clipC' };
  const swapped = swapSlotRecord(orig, 0, 2);
  assert.deepEqual(swapped, { 0: 'clipC', 2: 'clipA' });
  assert.deepEqual(orig, { 0: 'clipA', 2: 'clipC' });

  const movedToEmpty = swapSlotRecord(orig, 0, 1);
  assert.deepEqual(movedToEmpty, { 1: 'clipA', 2: 'clipC' });
  assert.equal(movedToEmpty[0], undefined);

  assert.equal(swapSlotRecord(orig, 1, 1), orig);
  assert.equal(swapSlotRecord(orig, -1, 1), orig);
});

test('rotateAssignedSlots rotates occupied indices cleanly and ignores single-slot maps', () => {
  const map: Record<number, number> = { 0: 100, 2: 200, 4: 300 };
  const rotated = rotateAssignedSlots(map, 5);
  assert.deepEqual(rotated, { 0: 200, 2: 300, 4: 100 });
  assert.deepEqual(map, { 0: 100, 2: 200, 4: 300 });

  const single: Record<number, number> = { 1: 42 };
  assert.equal(rotateAssignedSlots(single, 4), single);
});

test('createCustomTemplateFromProject extracts slots, transitions, LUT, speed curves, and texts cleanly', () => {
  const base = createEmptyProject('proj_tpl_extract', 'Demo Glow Up');
  const mockA: MediaAsset = {
    id: 'asset_a',
    name: 'clip_a.mp4',
    kind: 'video',
    sourcePath: '/tmp/clip_a.mp4',
    durationUs: 5 * US_PER_SEC,
    width: 1080,
    height: 1920,
    fps: 30,
    hasAudio: true,
    fileSizeBytes: 1024,
    createdAt: 1,
    proxyStatus: 'ready',
  };
  const mockB: MediaAsset = {
    ...mockA,
    id: 'asset_b',
    name: 'clip_b.jpg',
    kind: 'image',
    hasAudio: false,
  };
  const srcTpl = VIDEO_TEMPLATES_CATALOG.find((t) => t.id === 'tpl_v12_glowup_transform');
  assert.ok(srcTpl, 'Expected tpl_v12_glowup_transform in flagship catalog');

  const applied = applyVideoTemplateToProject(base, srcTpl, [mockA, mockB, mockA, mockB], null, {
    textOverrides: { 0: 'TEST CUSTOM HEADLINE' },
    pacingScale: 1.0,
  });

  const extracted = createCustomTemplateFromProject(applied, 'My GlowUp Template');
  assert.equal(extracted.name, 'My GlowUp Template');
  assert.equal(extracted.aspectRatio, '9:16');
  assert.equal(extracted.categoryLabel, 'Mẫu Của Tôi');
  assert.equal(extracted.slots.length, srcTpl.slots.length);
  assert.equal(extracted.lutId, srcTpl.lutId);
  assert.ok(extracted.texts.some((t) => t.text === 'TEST CUSTOM HEADLINE'));
  assert.ok(extracted.slots.some((s) => Boolean(s.speedPreset)));
});

test('load/save/deleteCustomTemplate persists and deletes cleanly via localStorage', () => {
  const store = new Map<string, string>();
  const prevStorage = (globalThis as { localStorage?: Storage }).localStorage;
  Object.defineProperty(globalThis, 'localStorage', {
    configurable: true,
    value: {
      getItem: (k: string) => store.get(k) ?? null,
      setItem: (k: string, v: string) => void store.set(k, String(v)),
      removeItem: (k: string) => void store.delete(k),
      clear: () => void store.clear(),
      key: (i: number) => Array.from(store.keys())[i] ?? null,
      get length() {
        return store.size;
      },
    },
  });
  try {
    assert.deepEqual(loadCustomTemplates(), []);
    const base = createEmptyProject('proj_save', 'My Save');
    const tpl = createCustomTemplateFromProject(base, 'Saved Custom #1');
    const afterSave = saveCustomTemplate(tpl);
    assert.equal(afterSave.length, 1);
    assert.equal(loadCustomTemplates()[0]?.name, 'Saved Custom #1');

    const afterDelete = deleteCustomTemplate(tpl.id);
    assert.equal(afterDelete.length, 0);
    assert.deepEqual(loadCustomTemplates(), []);
  } finally {
    if (prevStorage === undefined) {
      delete (globalThis as { localStorage?: Storage }).localStorage;
    } else {
      Object.defineProperty(globalThis, 'localStorage', { configurable: true, value: prevStorage });
    }
  }
});
