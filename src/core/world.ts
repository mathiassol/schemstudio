// Sparse voxel world: 16^3 chunks of palette indices (Uint16, 0 = air). Palette index -> block key.
// Coordinates are Minecraft-like: x east, y up, z south. Any integer (negative ok).

export const CS = 16;
const CS3 = CS * CS * CS;

export class Chunk {
  data = new Uint16Array(CS3);
  count = 0;
  constructor(public cx: number, public cy: number, public cz: number) {}
}

export const ckey = (cx: number, cy: number, cz: number) => `${cx},${cy},${cz}`;
export const lidx = (x: number, y: number, z: number) => (((y & 15) * CS + (z & 15)) * CS) + (x & 15);

export interface Bounds {
  min: [number, number, number];
  max: [number, number, number];
}

export class World {
  chunks = new Map<string, Chunk>();
  palette: string[] = ["minecraft:air"];
  paletteIndex = new Map<string, number>([["minecraft:air", 0]]);
  dirty = new Set<string>();
  total = 0;
  version = 0; // bumps on every change (UI refresh)

  paletteId(key: string): number {
    let i = this.paletteIndex.get(key);
    if (i === undefined) {
      i = this.palette.length;
      this.palette.push(key);
      this.paletteIndex.set(key, i);
    }
    return i;
  }

  get(x: number, y: number, z: number): number {
    const c = this.chunks.get(ckey(x >> 4, y >> 4, z >> 4));
    return c ? c.data[lidx(x, y, z)] : 0;
  }

  /** Set one voxel; returns the previous value. Marks the chunk (and touching neighbours) for remeshing. */
  set(x: number, y: number, z: number, v: number): number {
    const cx = x >> 4, cy = y >> 4, cz = z >> 4;
    const k = ckey(cx, cy, cz);
    let c = this.chunks.get(k);
    if (!c) {
      if (v === 0) return 0;
      c = new Chunk(cx, cy, cz);
      this.chunks.set(k, c);
    }
    const i = lidx(x, y, z);
    const old = c.data[i];
    if (old === v) return old;
    c.data[i] = v;
    if (old === 0) { c.count++; this.total++; }
    else if (v === 0) { c.count--; this.total--; }
    this.dirty.add(k);
    const lx = x & 15, ly = y & 15, lz = z & 15;
    if (lx === 0) this.dirty.add(ckey(cx - 1, cy, cz));
    if (lx === 15) this.dirty.add(ckey(cx + 1, cy, cz));
    if (ly === 0) this.dirty.add(ckey(cx, cy - 1, cz));
    if (ly === 15) this.dirty.add(ckey(cx, cy + 1, cz));
    if (lz === 0) this.dirty.add(ckey(cx, cy, cz - 1));
    if (lz === 15) this.dirty.add(ckey(cx, cy, cz + 1));
    if (c.count === 0) this.chunks.delete(k);
    this.version++;
    return old;
  }

  clear() {
    for (const k of this.chunks.keys()) this.dirty.add(k);
    this.chunks.clear();
    this.total = 0;
    this.version++;
  }

  forEach(cb: (x: number, y: number, z: number, v: number) => void) {
    for (const c of this.chunks.values()) {
      const bx = c.cx * CS, by = c.cy * CS, bz = c.cz * CS;
      const d = c.data;
      for (let i = 0; i < CS3; i++) {
        const v = d[i];
        if (!v) continue;
        cb(bx + (i & 15), by + (i >> 8), bz + ((i >> 4) & 15), v);
      }
    }
  }

  bounds(): Bounds | null {
    if (!this.total) return null;
    const mn: [number, number, number] = [Infinity, Infinity, Infinity];
    const mx: [number, number, number] = [-Infinity, -Infinity, -Infinity];
    this.forEach((x, y, z) => {
      if (x < mn[0]) mn[0] = x; if (y < mn[1]) mn[1] = y; if (z < mn[2]) mn[2] = z;
      if (x > mx[0]) mx[0] = x; if (y > mx[1]) mx[1] = y; if (z > mx[2]) mx[2] = z;
    });
    return { min: mn, max: mx };
  }

  /** Block counts by key (materials list). */
  materials(): [string, number][] {
    const n = new Map<number, number>();
    this.forEach((_x, _y, _z, v) => n.set(v, (n.get(v) ?? 0) + 1));
    return [...n.entries()].map(([v, c]) => [this.palette[v], c] as [string, number]).sort((a, b) => b[1] - a[1]);
  }
}
