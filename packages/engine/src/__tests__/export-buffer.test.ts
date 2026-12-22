import { it } from 'node:test';
import assert from 'node:assert/strict';
import { ExportFrameBuffer } from '../export-buffer.js';

it('reassembles fragmented RGBA frames and reuses capacity across frame boundaries', () => {
  const pipe = new ExportFrameBuffer();
  const frame = Buffer.alloc(4 * 360 * 640);
  for (let i = 0; i < frame.length; i++) frame[i] = i % 251;
  for (let i = 0; i < frame.length; i += 1531) pipe.append(frame.subarray(i, i + 1531));
  assert.deepEqual(pipe.bytes, frame);
  const storage = pipe.bytes.buffer;
  pipe.consume(frame.length - 5);
  pipe.append(frame);
  assert.equal(pipe.bytes.buffer, storage);
  assert.deepEqual(pipe.bytes, Buffer.concat([frame.subarray(-5), frame]));
  pipe.consume(frame.length + 5);
  assert.throws(() => pipe.consume(1), RangeError);
  pipe.append(frame);
  assert.deepEqual(pipe.bytes, frame);
});
