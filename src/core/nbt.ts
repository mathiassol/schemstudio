// Minimal Java-edition NBT (big-endian) reader/writer with explicit tag types, + gzip via CompressionStream.

export enum T {
  End = 0, Byte = 1, Short = 2, Int = 3, Long = 4, Float = 5, Double = 6, ByteArray = 7, String = 8, List = 9,
  Compound = 10, IntArray = 11, LongArray = 12,
}

export type Tag =
  | { t: T.Byte | T.Short | T.Int | T.Float | T.Double; v: number }
  | { t: T.Long; v: bigint }
  | { t: T.String; v: string }
  | { t: T.ByteArray; v: Int8Array }
  | { t: T.IntArray; v: Int32Array }
  | { t: T.LongArray; v: BigInt64Array }
  | { t: T.List; et: T; v: Tag[] }
  | { t: T.Compound; v: Record<string, Tag> };

export const byte = (v: number): Tag => ({ t: T.Byte, v });
export const int = (v: number): Tag => ({ t: T.Int, v });
export const double = (v: number): Tag => ({ t: T.Double, v });
export const str = (v: string): Tag => ({ t: T.String, v });
export const list = (et: T, v: Tag[]): Tag => ({ t: T.List, et: v.length ? et : T.End, v });
export const comp = (v: Record<string, Tag>): Tag => ({ t: T.Compound, v });
export const ints = (a: number[]): Tag => list(T.Int, a.map(int));
export const doubles = (a: number[]): Tag => list(T.Double, a.map(double));

// ------------------------------------------------------------------ writer

class Out {
  buf = new Uint8Array(1 << 16);
  view = new DataView(this.buf.buffer);
  n = 0;
  need(k: number) {
    if (this.n + k <= this.buf.length) return;
    let size = this.buf.length * 2;
    while (size < this.n + k) size *= 2;
    const b = new Uint8Array(size);
    b.set(this.buf.subarray(0, this.n));
    this.buf = b;
    this.view = new DataView(b.buffer);
  }
  u8(v: number) { this.need(1); this.view.setInt8(this.n, v); this.n += 1; }
  i16(v: number) { this.need(2); this.view.setInt16(this.n, v); this.n += 2; }
  u16(v: number) { this.need(2); this.view.setUint16(this.n, v); this.n += 2; }
  i32(v: number) { this.need(4); this.view.setInt32(this.n, v); this.n += 4; }
  i64(v: bigint) { this.need(8); this.view.setBigInt64(this.n, v); this.n += 8; }
  f32(v: number) { this.need(4); this.view.setFloat32(this.n, v); this.n += 4; }
  f64(v: number) { this.need(8); this.view.setFloat64(this.n, v); this.n += 8; }
  string(s: string) {
    const b = new TextEncoder().encode(s);
    this.u16(b.length);
    this.need(b.length);
    this.buf.set(b, this.n);
    this.n += b.length;
  }
}

function writePayload(o: Out, tag: Tag) {
  switch (tag.t) {
    case T.Byte: o.u8(tag.v); break;
    case T.Short: o.i16(tag.v); break;
    case T.Int: o.i32(tag.v); break;
    case T.Long: o.i64(tag.v); break;
    case T.Float: o.f32(tag.v); break;
    case T.Double: o.f64(tag.v); break;
    case T.String: o.string(tag.v); break;
    case T.ByteArray: o.i32(tag.v.length); for (const b of tag.v) o.u8(b); break;
    case T.IntArray: o.i32(tag.v.length); for (const b of tag.v) o.i32(b); break;
    case T.LongArray: o.i32(tag.v.length); for (const b of tag.v) o.i64(b); break;
    case T.List: o.u8(tag.et); o.i32(tag.v.length); for (const e of tag.v) writePayload(o, e); break;
    case T.Compound:
      for (const [k, v] of Object.entries(tag.v)) { o.u8(v.t); o.string(k); writePayload(o, v); }
      o.u8(T.End);
      break;
  }
}

export function writeNbt(root: Tag, name = ""): Uint8Array {
  const o = new Out();
  o.u8(T.Compound);
  o.string(name);
  writePayload(o, root);
  return o.buf.slice(0, o.n);
}

// ------------------------------------------------------------------ reader (to plain JS values)

export function readNbt(data: Uint8Array): any {
  const v = new DataView(data.buffer, data.byteOffset, data.byteLength);
  let p = 0;
  const dec = new TextDecoder();
  const s = () => { const n = v.getUint16(p); p += 2; const r = dec.decode(data.subarray(p, p + n)); p += n; return r; };
  const payload = (t: number): any => {
    switch (t) {
      case 1: return v.getInt8(p++);
      case 2: { const r = v.getInt16(p); p += 2; return r; }
      case 3: { const r = v.getInt32(p); p += 4; return r; }
      case 4: { const r = v.getBigInt64(p); p += 8; return Number(r); }
      case 5: { const r = v.getFloat32(p); p += 4; return r; }
      case 6: { const r = v.getFloat64(p); p += 8; return r; }
      case 7: { const n = v.getInt32(p); p += 4; const r = Array.from(new Int8Array(data.buffer, data.byteOffset + p, n)); p += n; return r; }
      case 8: return s();
      case 9: { const et = v.getInt8(p++); const n = v.getInt32(p); p += 4; const r = []; for (let i = 0; i < n; i++) r.push(payload(et)); return r; }
      case 10: { const r: Record<string, any> = {}; for (;;) { const tt = v.getInt8(p++); if (tt === 0) break; const k = s(); r[k] = payload(tt); } return r; }
      case 11: { const n = v.getInt32(p); p += 4; const r = []; for (let i = 0; i < n; i++) { r.push(v.getInt32(p)); p += 4; } return r; }
      case 12: { const n = v.getInt32(p); p += 4; const r = []; for (let i = 0; i < n; i++) { r.push(Number(v.getBigInt64(p))); p += 8; } return r; }
    }
    throw new Error(`bad NBT tag ${t} at ${p}`);
  };
  const t = v.getInt8(p++);
  if (t !== 10) throw new Error("NBT root is not a compound");
  s();
  return payload(10);
}

// ------------------------------------------------------------------ gzip

async function pipe(data: Uint8Array, stream: CompressionStream | DecompressionStream): Promise<Uint8Array> {
  const out = new Blob([data as BlobPart]).stream().pipeThrough(stream);
  return new Uint8Array(await new Response(out).arrayBuffer());
}
export const gzip = (d: Uint8Array) => pipe(d, new CompressionStream("gzip"));
export const gunzip = (d: Uint8Array) => pipe(d, new DecompressionStream("gzip"));
export const isGzip = (d: Uint8Array) => d.length > 2 && d[0] === 0x1f && d[1] === 0x8b;
