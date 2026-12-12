// Chunk mesher: only faces next to air (or a different see-through block), atlas UVs, baked per-vertex ambient
// occlusion + Minecraft-style face shading in vertex colours (so the material can be unlit and fast).
import * as THREE from "three";
import { CS, World } from "@/core/world";

export interface RenderInfo {
  faces: number[]; // atlas cell per face, -1 = flat colour
  trans: boolean;
  rgb: [number, number, number]; // 0..1, used for faces without texture
}

export interface AtlasInfo {
  cols: number;
  cell: number;
  size: number;
  white: number; // a pure white cell (flat colour faces)
}

// face: dir, normal, 4 corners (BL, BR, TR, TL seen from outside), uv per corner
const FACES: { n: [number, number, number]; c: [number, number, number][]; shade: number }[] = [
  { n: [1, 0, 0], c: [[1, 0, 1], [1, 0, 0], [1, 1, 0], [1, 1, 1]], shade: 0.8 },
  { n: [-1, 0, 0], c: [[0, 0, 0], [0, 0, 1], [0, 1, 1], [0, 1, 0]], shade: 0.8 },
  { n: [0, 1, 0], c: [[0, 1, 1], [1, 1, 1], [1, 1, 0], [0, 1, 0]], shade: 1.0 },
  { n: [0, -1, 0], c: [[1, 0, 1], [0, 0, 1], [0, 0, 0], [1, 0, 0]], shade: 0.55 },
  { n: [0, 0, 1], c: [[0, 0, 1], [1, 0, 1], [1, 1, 1], [0, 1, 1]], shade: 0.9 },
  { n: [0, 0, -1], c: [[1, 0, 0], [0, 0, 0], [0, 1, 0], [1, 1, 0]], shade: 0.9 },
];
const UV: [number, number][] = [[0, 0], [1, 0], [1, 1], [0, 1]];
const AO = [0.5, 0.68, 0.84, 1.0];

// per face, per corner: the 3 neighbour offsets (side1, side2, corner) in the layer in front of the face
const AO_OFF: [number, number, number][][][] = FACES.map((f) => {
  const axis = f.n.findIndex((v) => v !== 0);
  const tang = [0, 1, 2].filter((i) => i !== axis);
  return f.c.map((corner) => {
    const s1: [number, number, number] = [...f.n] as [number, number, number];
    const s2: [number, number, number] = [...f.n] as [number, number, number];
    const cc: [number, number, number] = [...f.n] as [number, number, number];
    const a = tang[0], b = tang[1];
    const da = corner[a] ? 1 : -1, db = corner[b] ? 1 : -1;
    s1[a] += da;
    s2[b] += db;
    cc[a] += da;
    cc[b] += db;
    return [s1, s2, cc];
  });
});

export class Mesher {
  constructor(public atlas: AtlasInfo, public info: (v: number) => RenderInfo) {}

  private cellUV(cell: number): [number, number, number, number] {
    const { cols, cell: cs, size } = this.atlas;
    const px = (cell % cols) * cs, py = Math.floor(cell / cols) * cs;
    const e = 0.18; // texel inset: MSAA edge samples must not reach the neighbouring atlas cell
    const u0 = (px + e) / size, u1 = (px + cs - e) / size;
    const v1 = 1 - (py + e) / size, v0 = 1 - (py + cs - e) / size;
    return [u0, v0, u1, v1];
  }

  /** Mesh one chunk (or any world region for previews). Returns null if nothing is visible. */
  build(world: World, cx: number, cy: number, cz: number, opts: { ao?: boolean; tint?: [number, number, number] } = {}): THREE.BufferGeometry | null {
    const c = world.chunks.get(`${cx},${cy},${cz}`);
    if (!c || !c.count) return null;
    const d = c.data;
    const bx = cx * CS, by = cy * CS, bz = cz * CS;
    const ao = opts.ao !== false;
    const infoCache = new Map<number, RenderInfo>();
    const inf = (v: number) => {
      let r = infoCache.get(v);
      if (!r) { r = this.info(v); infoCache.set(v, r); }
      return r;
    };
    const get = (x: number, y: number, z: number) => {
      const lx = x - bx, ly = y - by, lz = z - bz;
      if (lx >= 0 && lx < CS && ly >= 0 && ly < CS && lz >= 0 && lz < CS) return d[((ly * CS) + lz) * CS + lx];
      return world.get(x, y, z);
    };
    const solid = (x: number, y: number, z: number) => {
      const v = get(x, y, z);
      return v !== 0 && !inf(v).trans;
    };
    const pos: number[] = [], uv: number[] = [], col: number[] = [], idxO: number[] = [], idxT: number[] = [];
    let vc = 0;
    for (let i = 0; i < 4096; i++) {
      const v = d[i];
      if (!v) continue;
      const x = bx + (i & 15), y = by + (i >> 8), z = bz + ((i >> 4) & 15);
      const me = inf(v);
      for (let f = 0; f < 6; f++) {
        const F = FACES[f];
        const nv = get(x + F.n[0], y + F.n[1], z + F.n[2]);
        if (nv !== 0) {
          const ni = inf(nv);
          if (!ni.trans || nv === v) continue;
        }
        const cell = me.faces[f] >= 0 ? me.faces[f] : this.atlas.white;
        const [u0, v0, u1, v1] = this.cellUV(cell);
        const base = me.faces[f] >= 0 ? [1, 1, 1] : me.rgb;
        const t = opts.tint;
        const aos = [3, 3, 3, 3];
        for (let k = 0; k < 4; k++) {
          const cr = F.c[k];
          pos.push(x + cr[0], y + cr[1], z + cr[2]);
          uv.push(UV[k][0] ? u1 : u0, UV[k][1] ? v1 : v0);
          if (ao) {
            const [s1, s2, cc] = AO_OFF[f][k];
            const a = solid(x + s1[0], y + s1[1], z + s1[2]) ? 1 : 0;
            const b = solid(x + s2[0], y + s2[1], z + s2[2]) ? 1 : 0;
            const cn = solid(x + cc[0], y + cc[1], z + cc[2]) ? 1 : 0;
            aos[k] = a && b ? 0 : 3 - (a + b + cn);
          }
          const m = F.shade * AO[aos[k]];
          col.push(base[0] * m * (t ? t[0] : 1), base[1] * m * (t ? t[1] : 1), base[2] * m * (t ? t[2] : 1));
        }
        const idx = me.trans ? idxT : idxO; // see-through blocks go to the cut-out material group
        if (aos[0] + aos[2] < aos[1] + aos[3]) idx.push(vc + 1, vc + 2, vc + 3, vc + 1, vc + 3, vc);
        else idx.push(vc, vc + 1, vc + 2, vc, vc + 2, vc + 3);
        vc += 4;
      }
    }
    if (!vc) return null;
    const g = new THREE.BufferGeometry();
    g.setAttribute("position", new THREE.Float32BufferAttribute(pos, 3));
    g.setAttribute("uv", new THREE.Float32BufferAttribute(uv, 2));
    g.setAttribute("color", new THREE.Float32BufferAttribute(col, 3));
    const idx = idxO.concat(idxT);
    g.setIndex(vc > 65535 ? new THREE.Uint32BufferAttribute(idx, 1) : new THREE.Uint16BufferAttribute(idx, 1));
    g.addGroup(0, idxO.length, 0);
    if (idxT.length) g.addGroup(idxO.length, idxT.length, 1);
    g.computeBoundingSphere();
    g.computeBoundingBox();
    return g;
  }
}

// ------------------------------------------------------------------ voxel raycast (Amanatides & Woo)

export interface VoxelHit {
  block: [number, number, number];
  normal: [number, number, number];
  dist: number;
}

export function raycastVoxels(world: World, o: THREE.Vector3, dir: THREE.Vector3, maxDist = 2000): VoxelHit | null {
  const d = dir.clone().normalize();
  let x = Math.floor(o.x), y = Math.floor(o.y), z = Math.floor(o.z);
  const sx = Math.sign(d.x), sy = Math.sign(d.y), sz = Math.sign(d.z);
  const tdx = sx ? Math.abs(1 / d.x) : Infinity, tdy = sy ? Math.abs(1 / d.y) : Infinity, tdz = sz ? Math.abs(1 / d.z) : Infinity;
  let tx = sx ? (sx > 0 ? x + 1 - o.x : o.x - x) * tdx : Infinity;
  let ty = sy ? (sy > 0 ? y + 1 - o.y : o.y - y) * tdy : Infinity;
  let tz = sz ? (sz > 0 ? z + 1 - o.z : o.z - z) * tdz : Infinity;
  let n: [number, number, number] = [0, 0, 0];
  let t = 0;
  // fast skip: empty world
  if (!world.total) return null;
  while (t <= maxDist) {
    if (world.get(x, y, z)) return { block: [x, y, z], normal: n, dist: t };
    if (tx < ty && tx < tz) { x += sx; t = tx; tx += tdx; n = [-sx, 0, 0]; }
    else if (ty < tz) { y += sy; t = ty; ty += tdy; n = [0, -sy, 0]; }
    else { z += sz; t = tz; tz += tdz; n = [0, 0, -sz]; }
  }
  return null;
}
