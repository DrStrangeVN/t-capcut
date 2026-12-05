import test from 'node:test';
import assert from 'node:assert/strict';
import { createDefaultMask, US_PER_SEC } from '@t-capcut/schema';
import {
  applyMaskGizmoDrag,
  clampBezierEasing,
  clampKeyframeTimeAndValue,
  clientToNormalizedCanvas,
  computeAudioFadeDragUs,
  computeAudioVolumeFromY,
  computeAudioVolumeLineY,
  sampleTrilinearLut3D,
  volumeToDbLabel,
} from '../src/engine/proControlsHelpers.ts';

test('sampleTrilinearLut3D reproduces identity, midpoint interpolation, and inverted LUTs accurately', () => {
  // Build 2x2x2 identity 3D LUT (r varies fastest, then g, then b)
  const idData: number[] = [];
  const invData: number[] = [];
  for (let b = 0; b <= 1; b++) {
    for (let g = 0; g <= 1; g++) {
      for (let r = 0; r <= 1; r++) {
        idData.push(r, g, b);
        invData.push(1 - r, 1 - g, 1 - b);
      }
    }
  }

  const [ir, ig, ib] = sampleTrilinearLut3D(0.25, 0.5, 0.75, 2, idData);
  assert.ok(Math.abs(ir - 0.25) < 1e-6);
  assert.ok(Math.abs(ig - 0.5) < 1e-6);
  assert.ok(Math.abs(ib - 0.75) < 1e-6);

  const [nr, ng, nb] = sampleTrilinearLut3D(0.2, 0.4, 0.8, 2, invData);
  assert.ok(Math.abs(nr - 0.8) < 1e-6);
  assert.ok(Math.abs(ng - 0.6) < 1e-6);
  assert.ok(Math.abs(nb - 0.2) < 1e-6);

  // Out-of-bounds inputs clamp safely into [0, 1]
  const [cr, cg, cb] = sampleTrilinearLut3D(-0.5, 2.5, 0.5, 2, idData);
  assert.deepEqual([cr, cg, cb], [0, 1, 0.5]);
});

test('applyMaskGizmoDrag moves, resizes, and magnetically snaps rotation cleanly in [0,1] UV space', () => {
  const base = createDefaultMask();
  assert.equal(base.centerX, 0.5);
  assert.equal(base.centerY, 0.5);

  const moved = applyMaskGizmoDrag(base, 'move', 0.2, -0.15);
  assert.equal(moved.centerX, 0.7);
  assert.equal(moved.centerY, 0.35);

  const clampedMove = applyMaskGizmoDrag(base, 'move', 2.0, -2.0);
  assert.equal(clampedMove.centerX, 1);
  assert.equal(clampedMove.centerY, 0);

  const resized = applyMaskGizmoDrag(base, 'resize', 0.1, -0.5);
  assert.equal(resized.width, 0.8);
  assert.equal(resized.height, 0.08); // min clamp

  const snappedRot = applyMaskGizmoDrag(base, 'rotate', 0, 0, 44);
  assert.equal(snappedRot.rotation, 45);
  const snappedNegRot = applyMaskGizmoDrag(base, 'rotate', 0, 0, -44);
  assert.equal(snappedNegRot.rotation, -45);
  const freeRot = applyMaskGizmoDrag(base, 'rotate', 0, 0, 22);
  assert.equal(freeRot.rotation, 22);
});

test('clientToNormalizedCanvas maps stage coordinates accurately and clamps edges', () => {
  const rect = { left: 100, top: 50, width: 400, height: 200 };
  assert.deepEqual(clientToNormalizedCanvas(300, 150, rect), { x: 0, y: 0 });
  assert.deepEqual(clientToNormalizedCanvas(200, 100, rect), { x: -0.5, y: -0.5 });
  assert.deepEqual(clientToNormalizedCanvas(999, -999, rect), { x: 0.95, y: -0.95 });
});

test('Bezier keyframe easing and time/value clamping guard boundaries while preserving spring overshoot', () => {
  assert.deepEqual(clampBezierEasing([-0.5, 1.8, 1.5, -0.9]), [0, 1.4, 1, -0.4]);
  assert.deepEqual(clampBezierEasing([0.22, 1.25, 0.36, 1]), [0.22, 1.25, 0.36, 1]);

  const kf = clampKeyframeTimeAndValue(9_000_000, 5.2, 4_000_000, 'opacity');
  assert.equal(kf.timeUs, 4_000_000);
  assert.equal(kf.value, 1);

  const kfNeg = clampKeyframeTimeAndValue(-500_000, -999, 4_000_000, 'rotation');
  assert.equal(kfNeg.timeUs, 0);
  assert.equal(kfNeg.value, -360);
});

test('Timeline audio rubber-band volume and fade drag helpers round-trip and clamp accurately', () => {
  const cy = 40;
  const ch = 34;

  const unityY = computeAudioVolumeLineY(cy, ch, 1.0);
  assert.equal(computeAudioVolumeFromY(unityY, cy, ch), 1.0);
  // Magnetic snap near unity gain
  assert.equal(computeAudioVolumeFromY(unityY + 0.4, cy, ch), 1.0);
  // Clamping at boundaries
  assert.equal(computeAudioVolumeFromY(cy - 50, cy, ch), 2.0);
  assert.equal(computeAudioVolumeFromY(cy + ch + 50, cy, ch), 0);

  // Fade in & fade out drag
  const clipDur = 4 * US_PER_SEC;
  const zoom = 100; // 100px/sec
  const clipX = 50;
  const clipW = 400;
  assert.equal(computeAudioFadeDragUs(clipX + 2, clipX, clipW, clipDur, zoom, 'in'), 0); // <40ms snaps to 0
  assert.equal(computeAudioFadeDragUs(clipX + 80, clipX, clipW, clipDur, zoom, 'in'), 800_000);
  assert.equal(computeAudioFadeDragUs(clipX + 350, clipX, clipW, clipDur, zoom, 'in'), 1_800_000); // capped at 45%
  assert.equal(computeAudioFadeDragUs(clipX + clipW - 100, clipX, clipW, clipDur, zoom, 'out'), 1_000_000);

  assert.equal(volumeToDbLabel(0), '-∞ dB');
  assert.equal(volumeToDbLabel(1), '0.0 dB');
  assert.equal(volumeToDbLabel(2), '+6.0 dB');
});
