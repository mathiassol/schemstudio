// A set of voxel positions packed into one float64-safe integer: x,z in +-262144, y in +-2048.

const OX = 262144, OY = 2048, OZ = 262144;
const SY = 4096, SZ = 524288;

export const pack = (x: number, y: number, z: number) => ((x + OX) * SY + (y + OY)) * SZ + (z + OZ);

export function unpack(k: number): [number, number, number] {
  const z = (k % SZ) - OZ;
  const r = Math.floor(k / SZ);
  const y = (r % SY) - OY;
  const x = Math.floor(r / SY) - OX;
  return [x, y, z];
}

export class VoxelSet {
  keys = new Set<number>();
  add(x: number, y: number, z: number) {
    this.keys.add(pack(x, y, z));
  }
  has(x: number, y: number, z: number) {
    return this.keys.has(pack(x, y, z));
  }
  get size() {
    return this.keys.size;
  }
  *[Symbol.iterator](): IterableIterator<[number, number, number]> {
    for (const k of this.keys) yield unpack(k);
  }
  forEach(cb: (x: number, y: number, z: number) => void) {
    for (const k of this.keys) {
      const [x, y, z] = unpack(k);
      cb(x, y, z);
    }
  }
  union(o: VoxelSet) {
    for (const k of o.keys) this.keys.add(k);
    return this;
  }
  bounds(): { min: [number, number, number]; max: [number, number, number] } | null {
    if (!this.keys.size) return null;
    const mn: [number, number, number] = [Infinity, Infinity, Infinity];
    const mx: [number, number, number] = [-Infinity, -Infinity, -Infinity];
    this.forEach((x, y, z) => {
      if (x < mn[0]) mn[0] = x; if (y < mn[1]) mn[1] = y; if (z < mn[2]) mn[2] = z;
      if (x > mx[0]) mx[0] = x; if (y > mx[1]) mx[1] = y; if (z > mx[2]) mx[2] = z;
    });
    return { min: mn, max: mx };
  }
}
