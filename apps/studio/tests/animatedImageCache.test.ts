import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import {
  findFirstVisibleFrameOffsetUs,
  isAnimatedStickerFilename,
  parseGifFrames,
  selectFrameAtTime,
} from '../src/engine/gifDecoder.ts';

test('isAnimatedStickerFilename identifies gif and webp only', () => {
  assert.equal(isAnimatedStickerFilename('cc_fire.gif'), true);
  assert.equal(isAnimatedStickerFilename('CC_ANIM.WEBP'), true);
  assert.equal(isAnimatedStickerFilename('static_badge.png'), false);
  assert.equal(isAnimatedStickerFilename(null), false);
  assert.equal(isAnimatedStickerFilename(undefined), false);
});

test('selectFrameAtTime maps tSec across boundaries, looping periods, and negative times deterministically', () => {
  const frameEndsUs = [100_000, 250_000, 400_000];
  const totalUs = 400_000;

  assert.equal(selectFrameAtTime(frameEndsUs, totalUs, 0), 0);
  assert.equal(selectFrameAtTime(frameEndsUs, totalUs, 0.099), 0);
  assert.equal(selectFrameAtTime(frameEndsUs, totalUs, 0.1), 1);
  assert.equal(selectFrameAtTime(frameEndsUs, totalUs, 0.249), 1);
  assert.equal(selectFrameAtTime(frameEndsUs, totalUs, 0.25), 2);
  assert.equal(selectFrameAtTime(frameEndsUs, totalUs, 0.399), 2);
  // Loops cleanly at 0.4s -> frame 0, 0.52s -> frame 1
  assert.equal(selectFrameAtTime(frameEndsUs, totalUs, 0.4), 0);
  assert.equal(selectFrameAtTime(frameEndsUs, totalUs, 0.52), 1);
  // Negative time wraps safely
  assert.equal(selectFrameAtTime(frameEndsUs, totalUs, -0.05), 2);
  // Edge cases: empty or single-frame
  assert.equal(selectFrameAtTime([], 0, 1.5), 0);
  assert.equal(selectFrameAtTime([100_000], 100_000, 9.9), 0);
});

test('parseGifFrames handles invalid/truncated inputs and corrupt LZW minCodeSize gracefully without throwing', () => {
  assert.equal(parseGifFrames(new Uint8Array(0)), null);
  assert.equal(parseGifFrames(new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 0, 0, 0])), null);
  assert.equal(parseGifFrames(new TextEncoder().encode('GIF89a\x00\x00\x00\x00\x00\x00\x00\x3b')), null);
  // Valid 2x2 GIF header with truncated LCT and out-of-range minCodeSize=15
  const corruptMinCode = new Uint8Array([
    0x47, 0x49, 0x46, 0x38, 0x39, 0x61, 0x02, 0x00, 0x02, 0x00, 0x80, 0x00, 0x00,
    0, 0, 0, 255, 255, 255,
    0x2c, 0, 0, 0, 0, 2, 0, 2, 0, 0x00, 0x0f, 0x01, 0x00, 0x00, 0x3b,
  ]);
  assert.equal(parseGifFrames(corruptMinCode), null);
});

test('parseGifFrames decodes real animated CapCut GIF stickers with multi-frame RGBA pixel progression', () => {
  const stickersDir = path.resolve(process.cwd(), '..', '..', 'packages', 'presets', 'assets', 'stickers');
  const gifFiles = fs.readdirSync(stickersDir).filter((f) => f.toLowerCase().endsWith('.gif')).sort();
  assert.ok(gifFiles.length >= 10, `Expected CapCut GIF stickers in ${stickersDir}, found ${gifFiles.length}`);

  let multiFrameDecoded = 0;
  let pixelDiffConfirmed = 0;
  for (const filename of gifFiles.slice(0, 6)) {
    const raw = fs.readFileSync(path.join(stickersDir, filename));
    const seq = parseGifFrames(new Uint8Array(raw.buffer, raw.byteOffset, raw.byteLength));
    assert.ok(seq, `Failed to decode real GIF sticker: ${filename}`);
    assert.ok(seq.width > 0 && seq.height > 0);
    assert.ok(seq.frames.length >= 1);
    assert.equal(seq.frames.length, seq.frameEndsUs.length);
    assert.equal(seq.frames[0]!.rgba.length, seq.width * seq.height * 4);
    assert.ok(seq.totalDurationUs >= 20_000);

    // Some CapCut entrance GIF stickers intentionally start transparent on frame 0 and reveal across frames
    const f0 = seq.frames[0]!.rgba;
    const fMid = seq.frames[Math.floor(seq.frames.length / 2)]!.rgba;
    let maxVisiblePixels = 0;
    for (const candidate of [f0, fMid, seq.frames[seq.frames.length - 1]!.rgba]) {
      let vis = 0;
      for (let i = 3; i < candidate.length; i += 4) {
        if (candidate[i]! > 0) vis++;
      }
      if (vis > maxVisiblePixels) maxVisiblePixels = vis;
    }
    assert.ok(maxVisiblePixels > 0, `Expected visible pixels across frames in ${filename}`);

    if (seq.frames.length >= 2) {
      multiFrameDecoded++;
      let diffBytes = 0;
      for (let i = 0; i < f0.length; i += 16) {
        if (f0[i] !== fMid[i] || f0[i + 3] !== fMid[i + 3]) diffBytes++;
      }
      if (diffBytes > 0) pixelDiffConfirmed++;

      // Verify time scrubbing across the GIF duration visits multiple distinct frame indices
      const idxStart = selectFrameAtTime(seq.frameEndsUs, seq.totalDurationUs, 0);
      const idxMid = selectFrameAtTime(seq.frameEndsUs, seq.totalDurationUs, (seq.totalDurationUs / 2) / 1_000_000);
      assert.notEqual(idxStart, idxMid, `Expected distinct frame index at midpoint for ${filename}`);
    }
  }

  assert.ok(multiFrameDecoded >= 1, 'Expected at least 1 multi-frame animated CapCut GIF sticker');
  assert.ok(pixelDiffConfirmed >= 1, 'Expected real frame-to-frame RGBA pixel changes in decoded CapCut GIF stickers');
});

test('findFirstVisibleFrameOffsetUs aligns transparent-frame-0 CapCut GIF stickers so paused Frame 0 renders visible pixels and steps cleanly', () => {
  // Synthetic 3-frame GIF where frame 0 is completely transparent
  const empty = new Uint8ClampedArray(4 * 4 * 4);
  const frameA = new Uint8ClampedArray(4 * 4 * 4);
  frameA[3] = 255;
  frameA[0] = 250;
  const frameB = new Uint8ClampedArray(4 * 4 * 4);
  frameB[7] = 255;
  frameB[5] = 200;
  const ends = [60_000, 120_000, 180_000];

  assert.equal(findFirstVisibleFrameOffsetUs([{ rgba: empty }, { rgba: frameA }, { rgba: frameB }], ends), 60_000);
  assert.equal(findFirstVisibleFrameOffsetUs([{ rgba: frameA }, { rgba: frameB }], [60_000, 120_000]), 0);
  assert.equal(findFirstVisibleFrameOffsetUs([{ rgba: empty }], [60_000]), 0);

  // Real CapCut GIF sticker stk_cc_1134_42118.gif (verified blank frame 0)
  const gifPath = path.resolve(process.cwd(), '..', '..', 'packages', 'presets', 'assets', 'stickers', 'stk_cc_1134_42118.gif');
  if (fs.existsSync(gifPath)) {
    const raw = fs.readFileSync(gifPath);
    const seq = parseGifFrames(new Uint8Array(raw.buffer, raw.byteOffset, raw.byteLength));
    assert.ok(seq && seq.frames.length >= 3);
    const offsetUs = findFirstVisibleFrameOffsetUs(seq.frames, seq.frameEndsUs);
    assert.ok(offsetUs > 0, `Expected non-zero firstVisibleOffsetUs for stk_cc_1134_42118.gif, got ${offsetUs}`);

    const pausedIdx = selectFrameAtTime(seq.frameEndsUs, seq.totalDurationUs, offsetUs / 1_000_000);
    const pausedRgba = seq.frames[pausedIdx]!.rgba;
    let visibleAtPaused = 0;
    for (let k = 3; k < pausedRgba.length; k += 4) if (pausedRgba[k]! > 0) visibleAtPaused++;
    assert.ok(visibleAtPaused > 0, 'Expected paused frame at t=0 + offset to have visible pixels');

    const steppedIdx = selectFrameAtTime(seq.frameEndsUs, seq.totalDurationUs, (offsetUs + 80_000) / 1_000_000);
    assert.notEqual(pausedIdx, steppedIdx, 'Stepping playhead forward must advance to a distinct GIF frame');
  }
});
