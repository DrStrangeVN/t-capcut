// A single 4K RGBA frame arrives in hundreds of TCP chunks. Grow geometrically
// so each append copies only the new bytes in steady state.
export class ExportFrameBuffer {
  private storage = Buffer.alloc(0);
  private start = 0;
  private end = 0;

  get bytes(): Buffer {
    return this.storage.subarray(this.start, this.end);
  }

  append(chunk: Buffer): void {
    if (this.end + chunk.length > this.storage.length) {
      const unread = this.end - this.start;
      const required = unread + chunk.length;
      const target = required > this.storage.length
        ? Buffer.allocUnsafe(Math.max(65536, this.storage.length * 2, required))
        : this.storage;
      this.storage.copy(target, 0, this.start, this.end);
      this.storage = target;
      this.start = 0;
      this.end = unread;
    }
    chunk.copy(this.storage, this.end);
    this.end += chunk.length;
  }

  consume(size: number): void {
    if (size < 0 || size > this.end - this.start) throw new RangeError('Invalid frame length');
    this.start += size;
    if (this.start === this.end) this.start = this.end = 0;
  }
}
