export interface DecodedGifFrame {
  width: number;
  height: number;
  rgba: Uint8ClampedArray;
  delayUs: number;
}

export interface DecodedGifSequence {
  width: number;
  height: number;
  frames: DecodedGifFrame[];
  frameEndsUs: number[];
  totalDurationUs: number;
}

export function isAnimatedStickerFilename(filename?: string | null): boolean {
  return Boolean(filename && /\.(gif|webp)$/i.test(filename));
}

/**
 * Pure timestamp-to-frame selector (exported for unit tests).
 * Maps any playback time tSec (including negative or looping durations) deterministically to frame index.
 */
export function selectFrameAtTime(frameEndsUs: number[], totalDurationUs: number, tSec: number): number {
  const n = frameEndsUs.length;
  if (n <= 1 || totalDurationUs <= 0) return 0;
  const rawUs = Math.floor(tSec * 1_000_000);
  const modUs = ((rawUs % totalDurationUs) + totalDurationUs) % totalDurationUs;
  let lo = 0;
  let hi = n - 1;
  while (lo < hi) {
    const mid = (lo + hi) >>> 1;
    if (frameEndsUs[mid]! <= modUs) lo = mid + 1;
    else hi = mid;
  }
  return lo;
}

/**
 * Returns the start timestamp (in microseconds) of the first frame with at least one non-transparent pixel.
 * Many CapCut entrance GIF stickers start with 1–2 completely transparent frames; offsetting the phase by
 * this value ensures Frame 0 renders visible sticker artwork immediately when paused at localUs === 0 while
 * preserving every frame and full animation progression as the playhead steps forward.
 */
export function findFirstVisibleFrameOffsetUs(
  frames: ReadonlyArray<{ rgba: Uint8ClampedArray }>,
  frameEndsUs: ReadonlyArray<number>
): number {
  for (let i = 0; i < frames.length; i++) {
    const rgba = frames[i]!.rgba;
    for (let k = 3; k < rgba.length; k += 4) {
      if (rgba[k]! > 0) {
        return i === 0 ? 0 : (frameEndsUs[i - 1] ?? 0);
      }
    }
  }
  return 0;
}

/**
 * Pure-JS GIF87a/GIF89a frame decoder + LZW decompressor + disposal-method compositor.
 * Guarantees deterministic frame-by-frame playback even in runtimes without WebCodecs ImageDecoder.
 */
export function parseGifFrames(bytes: Uint8Array): DecodedGifSequence | null {
  if (bytes.length < 14) return null;
  const sig = String.fromCharCode(bytes[0]!, bytes[1]!, bytes[2]!);
  if (sig !== 'GIF') return null;

  const width = bytes[6]! | (bytes[7]! << 8);
  const height = bytes[8]! | (bytes[9]! << 8);
  if (width <= 0 || height <= 0 || width > 4096 || height > 4096) return null;

  const packed = bytes[10]!;
  const hasGct = (packed & 0x80) !== 0;
  const gctSize = hasGct ? 1 << ((packed & 0x07) + 1) : 0;
  let pos = 13;

  let gct: Uint8Array | null = null;
  if (hasGct) {
    if (pos + gctSize * 3 > bytes.length) return null;
    gct = bytes.subarray(pos, pos + gctSize * 3);
    pos += gctSize * 3;
  }

  const readSubBlocks = (): Uint8Array => {
    const chunks: Uint8Array[] = [];
    let total = 0;
    while (pos < bytes.length) {
      const len = bytes[pos++]!;
      if (len === 0) break;
      const end = Math.min(bytes.length, pos + len);
      chunks.push(bytes.subarray(pos, end));
      total += end - pos;
      pos = end;
    }
    const out = new Uint8Array(total);
    let off = 0;
    for (const c of chunks) {
      out.set(c, off);
      off += c.length;
    }
    return out;
  };

  const skipSubBlocks = (): void => {
    while (pos < bytes.length) {
      const len = bytes[pos++]!;
      if (len === 0) break;
      pos = Math.min(bytes.length, pos + len);
    }
  };

  const decodeLzw = (minCodeSize: number, data: Uint8Array, pixelCount: number): Uint8Array => {
    const clearCode = 1 << minCodeSize;
    const eoiCode = clearCode + 1;
    let codeSize = minCodeSize + 1;
    let nextCode = eoiCode + 1;

    const prefix = new Int32Array(4096);
    const suffix = new Uint8Array(4096);
    const stack = new Uint8Array(4096);
    const out = new Uint8Array(pixelCount);

    for (let i = 0; i < clearCode; i++) {
      prefix[i] = -1;
      suffix[i] = i;
    }

    let bitPos = 0;
    const totalBits = data.length * 8;
    const readCode = (size: number): number => {
      if (bitPos + size > totalBits) return eoiCode;
      let val = 0;
      for (let b = 0; b < size; b++) {
        const idx = bitPos + b;
        if ((data[idx >> 3]! >> (idx & 7)) & 1) {
          val |= 1 << b;
        }
      }
      bitPos += size;
      return val;
    };

    let outPos = 0;
    let prevCode = -1;
    let firstChar = 0;

    while (outPos < pixelCount) {
      const code = readCode(codeSize);
      if (code === eoiCode) break;
      if (code === clearCode) {
        codeSize = minCodeSize + 1;
        nextCode = eoiCode + 1;
        prevCode = -1;
        continue;
      }
      if (prevCode === -1) {
        if (code < clearCode) {
          out[outPos++] = code;
          firstChar = code;
          prevCode = code;
        }
        continue;
      }

      let cur = code;
      let stackTop = 0;
      if (cur > nextCode || cur >= 4096) break;
      if (cur === nextCode) {
        stack[stackTop++] = firstChar;
        cur = prevCode;
      }
      while (cur >= clearCode && cur < 4096 && stackTop < 4096) {
        stack[stackTop++] = suffix[cur]!;
        const p = prefix[cur]!;
        if (p < 0) break;
        cur = p;
      }
      if (cur < 0 || cur >= 4096) break;
      firstChar = suffix[cur]!;
      stack[stackTop++] = firstChar;

      while (stackTop > 0 && outPos < pixelCount) {
        out[outPos++] = stack[--stackTop]!;
      }

      if (nextCode < 4096) {
        prefix[nextCode] = prevCode;
        suffix[nextCode] = firstChar;
        nextCode++;
        if (nextCode === 1 << codeSize && codeSize < 12) {
          codeSize++;
        }
      }
      prevCode = code;
    }
    return out;
  };

  const canvasRgba = new Uint8ClampedArray(width * height * 4);
  const frames: DecodedGifFrame[] = [];
  const frameEndsUs: number[] = [];
  let runningUs = 0;

  let delayCs = 8;
  let disposal = 0;
  let hasTrans = false;
  let transIdx = -1;

  while (pos < bytes.length) {
    const intro = bytes[pos++]!;
    if (intro === 0x3b) break;
    if (intro === 0x21) {
      const label = bytes[pos++]!;
      if (label === 0xf9 && pos + 5 <= bytes.length) {
        const blockSize = bytes[pos++]!;
        const gcePacked = bytes[pos++]!;
        disposal = (gcePacked >> 2) & 0x07;
        hasTrans = (gcePacked & 0x01) !== 0;
        delayCs = bytes[pos]! | (bytes[pos + 1]! << 8);
        pos += 2;
        transIdx = bytes[pos++]!;
        if (blockSize > 4) pos += blockSize - 4;
        if (bytes[pos] === 0) pos++;
      } else {
        skipSubBlocks();
      }
      continue;
    }
    if (intro === 0x2c) {
      if (pos + 9 > bytes.length) break;
      const left = bytes[pos]! | (bytes[pos + 1]! << 8);
      const top = bytes[pos + 2]! | (bytes[pos + 3]! << 8);
      const fw = bytes[pos + 4]! | (bytes[pos + 5]! << 8);
      const fh = bytes[pos + 6]! | (bytes[pos + 7]! << 8);
      const fPacked = bytes[pos + 8]!;
      pos += 9;

      const hasLct = (fPacked & 0x80) !== 0;
      const interlaced = (fPacked & 0x40) !== 0;
      const lctSize = hasLct ? 1 << ((fPacked & 0x07) + 1) : 0;
      let colorTable = gct;
      if (hasLct) {
        if (pos + lctSize * 3 > bytes.length) break;
        colorTable = bytes.subarray(pos, pos + lctSize * 3);
        pos += lctSize * 3;
      }

      if (pos >= bytes.length) break;
      const minCodeSize = bytes[pos++]!;
      const compressed = readSubBlocks();
      if (!colorTable || fw <= 0 || fh <= 0 || minCodeSize < 2 || minCodeSize > 11) continue;

      const prevBackup = disposal === 3 ? new Uint8ClampedArray(canvasRgba) : null;
      const indices = decodeLzw(minCodeSize, compressed, fw * fh);

      const passStarts = interlaced ? [0, 4, 2, 1] : [0];
      const passSteps = interlaced ? [8, 8, 4, 2] : [1];
      let srcRow = 0;
      for (let p = 0; p < passStarts.length; p++) {
        for (let y = passStarts[p]!; y < fh; y += passSteps[p]!) {
          const dstY = top + y;
          if (dstY >= 0 && dstY < height) {
            for (let x = 0; x < fw; x++) {
              const ci = indices[srcRow * fw + x]!;
              if (hasTrans && ci === transIdx) continue;
              const dstX = left + x;
              if (dstX < 0 || dstX >= width) continue;
              const off = (dstY * width + dstX) * 4;
              const cOff = ci * 3;
              canvasRgba[off] = colorTable[cOff] ?? 0;
              canvasRgba[off + 1] = colorTable[cOff + 1] ?? 0;
              canvasRgba[off + 2] = colorTable[cOff + 2] ?? 0;
              canvasRgba[off + 3] = 255;
            }
          }
          srcRow++;
        }
      }

      const delayUs = Math.max(20_000, (delayCs <= 1 ? 8 : delayCs) * 10_000);
      runningUs += delayUs;
      frames.push({
        width,
        height,
        rgba: new Uint8ClampedArray(canvasRgba),
        delayUs,
      });
      frameEndsUs.push(runningUs);

      if (disposal === 2) {
        for (let y = 0; y < fh; y++) {
          const dstY = top + y;
          if (dstY < 0 || dstY >= height) continue;
          for (let x = 0; x < fw; x++) {
            const dstX = left + x;
            if (dstX < 0 || dstX >= width) continue;
            const off = (dstY * width + dstX) * 4;
            canvasRgba[off] = 0;
            canvasRgba[off + 1] = 0;
            canvasRgba[off + 2] = 0;
            canvasRgba[off + 3] = 0;
          }
        }
      } else if (disposal === 3 && prevBackup) {
        canvasRgba.set(prevBackup);
      }

      delayCs = 8;
      disposal = 0;
      hasTrans = false;
      transIdx = -1;
    } else {
      break;
    }
  }

  if (frames.length === 0) return null;
  return {
    width,
    height,
    frames,
    frameEndsUs,
    totalDurationUs: runningUs,
  };
}
