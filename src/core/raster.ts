// Shape rasterizers. Everything returns a VoxelSet in world block coordinates.
import { VoxelSet } from "./voxelset";
import { World } from "./world";

export type Vec3 = [number, number, number];
export type Axis = "x" | "y" | "z";

// ------------------------------------------------------------------ lines and curves

/** 26-connected 3D Bresenham line between block centres. */
export function line26(a: Vec3, b: Vec3, out = new VoxelSet()): VoxelSet {
  let [x, y, z] = a.map(Math.round) as Vec3;
  const [x1, y1, z1] = b.map(Math.round) as Vec3;
  const dx = Math.abs(x1 - x), dy = Math.abs(y1 - y), dz = Math.abs(z1 - z);
  const sx = x1 > x ? 1 : -1, sy = y1 > y ? 1 : -1, sz = z1 > z ? 1 : -1;
  out.add(x, y, z);
  if (dx >= dy && dx >= dz) {
    let p1 = 2 * dy - dx, p2 = 2 * dz - dx;
    while (x !== x1) {
      x += sx;
      if (p1 >= 0) { y += sy; p1 -= 2 * dx; }
      if (p2 >= 0) { z += sz; p2 -= 2 * dx; }
      p1 += 2 * dy; p2 += 2 * dz;
      out.add(x, y, z);
    }
  } else if (dy >= dx && dy >= dz) {
    let p1 = 2 * dx - dy, p2 = 2 * dz - dy;
    while (y !== y1) {
      y += sy;
      if (p1 >= 0) { x += sx; p1 -= 2 * dy; }
      if (p2 >= 0) { z += sz; p2 -= 2 * dy; }
      p1 += 2 * dx; p2 += 2 * dz;
      out.add(x, y, z);
    }
  } else {
    let p1 = 2 * dy - dz, p2 = 2 * dx - dz;
    while (z !== z1) {
      z += sz;
      if (p1 >= 0) { y += sy; p1 -= 2 * dz; }
      if (p2 >= 0) { x += sx; p2 -= 2 * dz; }
      p1 += 2 * dy; p2 += 2 * dx;
      out.add(x, y, z);
    }
  }
  return out;
}

/** 6-connected (face-touching) line: voxel traversal of the segment between block centres. */
export function line6(a: Vec3, b: Vec3, out = new VoxelSet()): VoxelSet {
  const p = a.map((v) => Math.round(v) + 0.5) as Vec3;
  const q = b.map((v) => Math.round(v) + 0.5) as Vec3;
  const cell = p.map(Math.floor) as Vec3;
  const end = q.map(Math.floor) as Vec3;
  const d = [q[0] - p[0], q[1] - p[1], q[2] - p[2]];
  const step = d.map((v) => (v > 0 ? 1 : v < 0 ? -1 : 0));
  // tiny bias so exact ties step x, then z, then y (no corner skipping)
  const tMax = [0, 1, 2].map((i) => (d[i] === 0 ? Infinity : ((step[i] > 0 ? cell[i] + 1 : cell[i]) - p[i]) / d[i] + i * 1e-9));
  const tDelta = [0, 1, 2].map((i) => (d[i] === 0 ? Infinity : Math.abs(1 / d[i])));
  out.add(cell[0], cell[1], cell[2]);
  let guard = 0;
  while ((cell[0] !== end[0] || cell[1] !== end[1] || cell[2] !== end[2]) && guard++ < 100000) {
    let i = 0;
    if (tMax[1] < tMax[i]) i = 1;
    if (tMax[2] < tMax[i]) i = 2;
    cell[i] += step[i];
    tMax[i] += tDelta[i];
    out.add(cell[0], cell[1], cell[2]);
  }
  return out;
}

export function line(a: Vec3, b: Vec3, connect6: boolean, out = new VoxelSet()) {
  return connect6 ? line6(a, b, out) : line26(a, b, out);
}

/** Catmull-Rom spline through the points (block coords), sampled densely and voxelized. */
export function spline(points: Vec3[], connect6: boolean, closed = false): VoxelSet {
  const out = new VoxelSet();
  if (points.length === 0) return out;
  if (points.length === 1) { out.add(...points[0]); return out; }
  if (points.length === 2) return line(points[0], points[1], connect6, out);
  const P = closed ? [points[points.length - 1], ...points, points[0], points[1]] : [points[0], ...points, points[points.length - 1]];
  const segs = closed ? points.length : points.length - 1;
  let prev: Vec3 | null = null;
  for (let s = 0; s < segs; s++) {
    const p0 = P[s], p1 = P[s + 1], p2 = P[s + 2], p3 = P[s + 3];
    const len = Math.hypot(p2[0] - p1[0], p2[1] - p1[1], p2[2] - p1[2]);
    const n = Math.max(2, Math.ceil(len * 3));
    for (let i = 0; i <= n; i++) {
      const t = i / n, t2 = t * t, t3 = t2 * t;
      const c = [0, 1, 2].map((k) =>
        0.5 * (2 * p1[k] + (-p0[k] + p2[k]) * t + (2 * p0[k] - 5 * p1[k] + 4 * p2[k] - p3[k]) * t2 + (-p0[k] + 3 * p1[k] - 3 * p2[k] + p3[k]) * t3),
      ) as Vec3;
      const r = c.map(Math.round) as Vec3;
      if (prev) line(prev, r, connect6, out);
      else out.add(...r);
      prev = r;
    }
  }
  return out;
}

/** Thicken: add a sphere (round) or cube of the given radius around every voxel. */
export function thicken(set: VoxelSet, radius: number, round = true): VoxelSet {
  if (radius <= 0) return set;
  const r = Math.ceil(radius);
  const offs: Vec3[] = [];
  for (let x = -r; x <= r; x++) for (let y = -r; y <= r; y++) for (let z = -r; z <= r; z++)
    if (!round || x * x + y * y + z * z <= radius * radius + 0.25) offs.push([x, y, z]);
  const out = new VoxelSet();
  set.forEach((x, y, z) => { for (const o of offs) out.add(x + o[0], y + o[1], z + o[2]); });
  return out;
}

// ------------------------------------------------------------------ solids (implicit, in an AABB)

export type SolidKind = "box" | "ellipsoid" | "cylinder" | "cone" | "pyramid" | "dome" | "wedge" | "tube";

export interface SolidOpts {
  axis: Axis; // the shape's main axis (cylinder/cone/dome/pyramid/wedge height direction)
  flip: boolean; // cone/pyramid/dome/wedge point the other way
  hollow: boolean;
  thickness: number;
  openEnds: boolean; // hollow: no caps at the axis ends (pipes, open boxes)
  wedgeDir: 0 | 1; // which perpendicular axis the wedge slopes along
}

export const defaultSolid: SolidOpts = { axis: "y", flip: false, hollow: false, thickness: 1, openEnds: false, wedgeDir: 0 };

const AX: Record<Axis, [number, number, number]> = { x: [0, 1, 2], y: [1, 0, 2], z: [2, 0, 1] };

export function solid(kind: SolidKind, a: Vec3, b: Vec3, o: SolidOpts): VoxelSet {
  const lo: Vec3 = [Math.min(a[0], b[0]), Math.min(a[1], b[1]), Math.min(a[2], b[2])];
  const hi: Vec3 = [Math.max(a[0], b[0]), Math.max(a[1], b[1]), Math.max(a[2], b[2])];
  const n = [hi[0] - lo[0] + 1, hi[1] - lo[1] + 1, hi[2] - lo[2] + 1];
  const [ia, ib, ic] = AX[o.axis];
  const eps = 1e-6;
  // normalized coordinates of a cell centre: t along axis 0..1, u,v perpendicular -1..1
  const inside = (p: Vec3): boolean => {
    for (let i = 0; i < 3; i++) if (p[i] < lo[i] || p[i] > hi[i]) return false;
    let t = (p[ia] + 0.5 - lo[ia]) / n[ia];
    if (o.flip) t = 1 - t;
    const u = (p[ib] + 0.5 - lo[ib] - n[ib] / 2) / (n[ib] / 2);
    const v = (p[ic] + 0.5 - lo[ic] - n[ic] / 2) / (n[ic] / 2);
    // edge cells of odd/even sizes sit at |u| = (n-1)/n: scale so a size-n circle reaches its edge cells
    const su = n[ib] > 1 ? (u * n[ib]) / (n[ib] - 1 + 0.6) : 0;
    const sv = n[ic] > 1 ? (v * n[ic]) / (n[ic] - 1 + 0.6) : 0;
    switch (kind) {
      case "box": return true;
      case "cylinder":
      case "tube": return su * su + sv * sv <= 1 + eps;
      case "ellipsoid": {
        const st = n[ia] > 1 ? ((2 * t - 1) * n[ia]) / (n[ia] - 1 + 0.6) : 0;
        return su * su + sv * sv + st * st <= 1 + eps;
      }
      case "dome": {
        const tt = n[ia] > 1 ? ((t * n[ia] - 0.5) / (n[ia] - 0.5 + 0.3)) : 0;
        return su * su + sv * sv + tt * tt <= 1 + eps;
      }
      case "cone": {
        const r = 1 - (t * n[ia] - 0.5) / n[ia];
        return su * su + sv * sv <= r * r + eps;
      }
      case "pyramid": {
        const r = 1 - (t * n[ia] - 0.5) / n[ia];
        return Math.max(Math.abs(su), Math.abs(sv)) <= r + eps;
      }
      case "wedge": {
        const s = o.wedgeDir === 0 ? (p[ib] + 0.5 - lo[ib]) / n[ib] : (p[ic] + 0.5 - lo[ic]) / n[ic];
        return t <= 1 - s + 0.5 / n[ia] + eps;
      }
    }
    return false;
  };
  const out = new VoxelSet();
  const hollow = o.hollow || kind === "tube";
  const th = Math.max(1, Math.round(o.thickness));
  const open = o.openEnds || kind === "tube";
  const p: Vec3 = [0, 0, 0];
  const q: Vec3 = [0, 0, 0];
  for (let x = lo[0]; x <= hi[0]; x++)
    for (let y = lo[1]; y <= hi[1]; y++)
      for (let z = lo[2]; z <= hi[2]; z++) {
        p[0] = x; p[1] = y; p[2] = z;
        if (!inside(p)) continue;
        if (!hollow) { out.add(x, y, z); continue; }
        let shell = false;
        for (let i = 0; i < 3 && !shell; i++) {
          for (let k = 1; k <= th && !shell; k++) {
            for (const sgn of [-1, 1]) {
              q[0] = x; q[1] = y; q[2] = z;
              q[i] += sgn * k;
              if (open && i === ia && (q[i] < lo[i] || q[i] > hi[i])) continue; // open ends: no cap
              if (!inside(q)) { shell = true; break; }
            }
          }
        }
        if (shell) out.add(x, y, z);
      }
  return out;
}

// ------------------------------------------------------------------ 2D (slice plane) helpers

/** 2D plane: axis is the view normal, level the slice; (u, v) are the in-plane cell coords. */
export function planeTo3D(axis: Axis, level: number, u: number, v: number): Vec3 {
  if (axis === "y") return [u, level, v];
  if (axis === "z") return [u, v, level];
  return [level, v, u];
}

export function planeFrom3D(axis: Axis, p: Vec3): [number, number, number] {
  if (axis === "y") return [p[0], p[2], p[1]];
  if (axis === "z") return [p[0], p[1], p[2]];
  return [p[2], p[1], p[0]];
}

/** Polygon (cell-centre vertices) filled or outlined, on one plane, extruded `depth` layers (+ or - normal). */
export function polygon(axis: Axis, level: number, pts: [number, number][], filled: boolean, depth: number, connect6: boolean): VoxelSet {
  const cells = new Set<string>();
  const out2: [number, number][] = [];
  const add = (u: number, v: number) => {
    const k = `${u},${v}`;
    if (!cells.has(k)) { cells.add(k); out2.push([u, v]); }
  };
  for (let i = 0; i < pts.length; i++) {
    const a = pts[i], b = pts[(i + 1) % pts.length];
    if (pts.length === 2 && i === 1) break;
    const l = line([a[0], a[1], 0], [b[0], b[1], 0], connect6);
    l.forEach((x, y) => add(x, y));
  }
  if (filled && pts.length >= 3) {
    let u0 = Infinity, u1 = -Infinity, v0 = Infinity, v1 = -Infinity;
    for (const [u, v] of pts) { u0 = Math.min(u0, u); u1 = Math.max(u1, u); v0 = Math.min(v0, v); v1 = Math.max(v1, v); }
    for (let v = v0; v <= v1; v++) {
      for (let u = u0; u <= u1; u++) {
        let c = false;
        for (let i = 0, j = pts.length - 1; i < pts.length; j = i++) {
          const [ui, vi] = pts[i], [uj, vj] = pts[j];
          if ((vi > v) !== (vj > v) && u < ((uj - ui) * (v - vi)) / (vj - vi) + ui) c = !c;
        }
        if (c) add(u, v);
      }
    }
  }
  return extrude(axis, level, out2, depth);
}

/** Put 2D cells on the plane and extrude them |depth| layers (sign = direction along the normal). */
export function extrude(axis: Axis, level: number, cells: [number, number][], depth: number): VoxelSet {
  const out = new VoxelSet();
  const n = Math.max(1, Math.abs(depth));
  const s = depth < 0 ? -1 : 1;
  for (const [u, v] of cells) for (let k = 0; k < n; k++) out.add(...planeTo3D(axis, level + s * k, u, v));
  return out;
}

/** 2D flood fill of empty cells on a slice, bounded by blocks. Fails (null) if it leaks past `limit` cells. */
export function flood2d(world: World, axis: Axis, level: number, u: number, v: number, limit = 65536): [number, number][] | null {
  const at = (uu: number, vv: number) => world.get(...planeTo3D(axis, level, uu, vv));
  const target = at(u, v);
  const seen = new Set<string>([`${u},${v}`]);
  const stack: [number, number][] = [[u, v]];
  const out: [number, number][] = [];
  while (stack.length) {
    const [a, b] = stack.pop()!;
    out.push([a, b]);
    if (out.length > limit) return null;
    for (const [da, db] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
      const na = a + da, nb = b + db, k = `${na},${nb}`;
      if (seen.has(k) || at(na, nb) !== target) continue;
      seen.add(k);
      stack.push([na, nb]);
    }
  }
  return out;
}

/** 3D flood of face-connected voxels of the same block (paint bucket). */
export function flood3d(world: World, start: Vec3, limit = 2_000_000): VoxelSet {
  const out = new VoxelSet();
  const target = world.get(...start);
  if (!target) return out;
  out.add(...start);
  const stack: Vec3[] = [start];
  const dirs: Vec3[] = [[1, 0, 0], [-1, 0, 0], [0, 1, 0], [0, -1, 0], [0, 0, 1], [0, 0, -1]];
  while (stack.length && out.size < limit) {
    const p = stack.pop()!;
    for (const d of dirs) {
      const q: Vec3 = [p[0] + d[0], p[1] + d[1], p[2] + d[2]];
      if (out.has(...q) || world.get(...q) !== target) continue;
      out.add(...q);
      stack.push(q);
    }
  }
  return out;
}

/** Box region (selection) helpers. */
export function boxSet(a: Vec3, b: Vec3): VoxelSet {
  return solid("box", a, b, defaultSolid);
}
