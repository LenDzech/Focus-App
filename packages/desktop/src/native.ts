/** Chrome native messaging framing: 4-byte little-endian length + UTF-8 JSON. */
export function encodeNative(msg: unknown): Buffer {
  const body = Buffer.from(JSON.stringify(msg), 'utf8'), head = Buffer.alloc(4); head.writeUInt32LE(body.length); return Buffer.concat([head, body]);
}
export class NativeDecoder {
  private buf = Buffer.alloc(0);
  push(chunk: Buffer): unknown[] {
    this.buf = Buffer.concat([this.buf, chunk]); const out: unknown[] = [];
    while (this.buf.length >= 4) {
      const n = this.buf.readUInt32LE(0); if (n > 1024 * 1024) throw new Error('Native message too large');
      if (this.buf.length < 4 + n) break;
      out.push(JSON.parse(this.buf.subarray(4, 4 + n).toString('utf8'))); this.buf = this.buf.subarray(4 + n);
    }
    return out;
  }
}
