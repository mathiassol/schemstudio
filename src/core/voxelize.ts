// 3D model -> coloured voxels. Every triangle is sampled densely (< half a block apart); each sample takes the
// surface colour (texture x material colour x vertex colour) and adds it to the voxel it falls in.
import * as THREE from "three";
import type { RGB } from "./colors";

export interface VoxOpts {
  size: number; // blocks along the model's longest side
  up: "y" | "z"; // the model's up axis (most CAD/Blender exports: z)
  yaw: 0 | 1 | 2 | 3; // quarter turns around the vertical axis
  solid: boolean; // fill the inside (else a one-block shell)
}

export interface VoxResult {
  dims: [number, number, number];
  pos: Int32Array; // x,y,z per voxel (0..dims-1)
  color: Uint8Array; // r,g,b per voxel (surface average; interior = 0,0,0 with flag)
  interior: Uint8Array; // 1 = filled interior (no surface colour)
  count: number;
}

const texCache = new WeakMap<object, { w: number; h: number; d: Uint8ClampedArray } | null>();

function pixels(tex: THREE.Texture) {
  const img = tex.image as (HTMLImageElement | ImageBitmap | HTMLCanvasElement | { data: ArrayLike<number>; width: number; height: number }) | undefined;
  if (!img) return null;
  if (texCache.has(img)) return texCache.get(img)!;
  let out: { w: number; h: number; d: Uint8ClampedArray } | null = null;
  try {
    if ("data" in img && img.data) {
      // DataTexture (RGBA)
      out = { w: img.width, h: img.height, d: new Uint8ClampedArray(img.data as ArrayLike<number>) };
    } else {
      const src = img as CanvasImageSource & { width: number; height: number };
      const s = Math.min(1, 1024 / Math.max(src.width, src.height));
      const w = Math.max(1, Math.round(src.width * s)), h = Math.max(1, Math.round(src.height * s));
      const cv = document.createElement("canvas");
      cv.width = w; cv.height = h;
      const g = cv.getContext("2d", { willReadFrequently: true })!;
      g.drawImage(src, 0, 0, w, h);
      out = { w, h, d: g.getImageData(0, 0, w, h).data };
    }
  } catch { out = null; }
  texCache.set(img, out);
  return out;
}

const c255 = (c: THREE.Color): RGB => { const s = c.clone().convertLinearToSRGB(); return [s.r * 255, s.g * 255, s.b * 255]; };

interface Part { geo: THREE.BufferGeometry; mats: THREE.Material[]; matrix: THREE.Matrix4 }

export function collectParts(root: THREE.Object3D): Part[] {
  root.updateMatrixWorld(true);
  const out: Part[] = [];
  root.traverse((o) => {
    const m = o as THREE.Mesh;
    if (!m.isMesh || !m.geometry) return;
    out.push({ geo: m.geometry, mats: Array.isArray(m.material) ? m.material : [m.material], matrix: m.matrixWorld.clone() });
  });
  return out;
}

export function modelStats(parts: Part[]) {
  let tris = 0;
  const box = new THREE.Box3();
  for (const p of parts) {
    const g = p.geo;
    tris += (g.index ? g.index.count : g.attributes.position.count) / 3;
    g.computeBoundingBox();
    box.union(g.boundingBox!.clone().applyMatrix4(p.matrix));
  }
  return { tris: Math.round(tris), size: box.getSize(new THREE.Vector3()) };
}

export function voxelize(parts: Part[], o: VoxOpts): VoxResult {
  // orientation: model space -> Minecraft space (y up), then quarter turns around y
  const orient = new THREE.Matrix4();
  if (o.up === "z") orient.makeRotationX(-Math.PI / 2);
  orient.premultiply(new THREE.Matrix4().makeRotationY((o.yaw * Math.PI) / 2));
  const mats = parts.map((p) => p.matrix.clone().premultiply(orient));
  const box = new THREE.Box3();
  const v = new THREE.Vector3();
  parts.forEach((p, i) => {
    const pa = p.geo.attributes.position;
    for (let k = 0; k < pa.count; k++) box.expandByPoint(v.fromBufferAttribute(pa, k).applyMatrix4(mats[i]));
  });
  const ext = box.getSize(new THREE.Vector3());
  const longest = Math.max(ext.x, ext.y, ext.z) || 1;
  const s = o.size / longest; // blocks per model unit
  const dims: [number, number, number] = [Math.max(1, Math.ceil(ext.x * s - 1e-6)), Math.max(1, Math.ceil(ext.y * s - 1e-6)), Math.max(1, Math.ceil(ext.z * s - 1e-6))];
  const [DX, DY, DZ] = dims;
  const idx = (x: number, y: number, z: number) => (y * DZ + z) * DX + x;
  const acc = new Map<number, [number, number, number, number]>();

  const A = new THREE.Vector3(), B = new THREE.Vector3(), C = new THREE.Vector3();
  const ua = new THREE.Vector2(), ub = new THREE.Vector2(), uc = new THREE.Vector2();
  const P = new THREE.Vector3();
  parts.forEach((part, pi) => {
    const g = part.geo, M = mats[pi];
    const pos = g.attributes.position, uv = g.attributes.uv, col = g.attributes.color;
    const index = g.index;
    const nTri = (index ? index.count : pos.count) / 3;
    const groups = g.groups.length ? g.groups : [{ start: 0, count: index ? index.count : pos.count, materialIndex: 0 }];
    for (const grp of groups) {
      const mat = (part.mats[grp.materialIndex ?? 0] ?? part.mats[0]) as THREE.MeshStandardMaterial;
      const base: RGB = mat && mat.color ? c255(mat.color) : [200, 200, 200];
      const map = mat && mat.map ? mat.map : null;
      const px = map ? pixels(map) : null;
      if (map) map.updateMatrix();
      const tm = map ? map.matrix : null;
      const vcol = !!(col && mat && (mat as THREE.MeshStandardMaterial).vertexColors);
      for (let t = grp.start / 3; t < Math.min(nTri, (grp.start + grp.count) / 3); t++) {
        const i0 = index ? index.getX(t * 3) : t * 3, i1 = index ? index.getX(t * 3 + 1) : t * 3 + 1, i2 = index ? index.getX(t * 3 + 2) : t * 3 + 2;
        A.fromBufferAttribute(pos, i0).applyMatrix4(M).sub(box.min).multiplyScalar(s);
        B.fromBufferAttribute(pos, i1).applyMatrix4(M).sub(box.min).multiplyScalar(s);
        C.fromBufferAttribute(pos, i2).applyMatrix4(M).sub(box.min).multiplyScalar(s);
        if (uv && px) { ua.set(uv.getX(i0), uv.getY(i0)); ub.set(uv.getX(i1), uv.getY(i1)); uc.set(uv.getX(i2), uv.getY(i2)); }
        const L = Math.max(A.distanceTo(B), B.distanceTo(C), C.distanceTo(A));
        const n = Math.max(1, Math.ceil(L / 0.45));
        for (let a = 0; a <= n; a++) {
          for (let b = 0; b <= n - a; b++) {
            const wa = a / n, wb = b / n, wc = 1 - wa - wb;
            P.set(A.x * wa + B.x * wb + C.x * wc, A.y * wa + B.y * wb + C.y * wc, A.z * wa + B.z * wb + C.z * wc);
            const x = Math.min(DX - 1, Math.max(0, Math.floor(P.x))), y = Math.min(DY - 1, Math.max(0, Math.floor(P.y))), z = Math.min(DZ - 1, Math.max(0, Math.floor(P.z)));
            let r = base[0], gg = base[1], bb = base[2], alpha = 1;
            if (px && uv) {
              let u = ua.x * wa + ub.x * wb + uc.x * wc, w = ua.y * wa + ub.y * wb + uc.y * wc;
              if (tm) { const e = tm.elements; const u2 = e[0] * u + e[3] * w + e[6], w2 = e[1] * u + e[4] * w + e[7]; u = u2; w = w2; }
              u -= Math.floor(u); w -= Math.floor(w);
              const ix = Math.min(px.w - 1, Math.floor(u * px.w));
              const iy = Math.min(px.h - 1, Math.floor((map!.flipY ? 1 - w : w) * px.h));
              const o4 = (iy * px.w + ix) * 4;
              r = (r * px.d[o4]) / 255; gg = (gg * px.d[o4 + 1]) / 255; bb = (bb * px.d[o4 + 2]) / 255; alpha = px.d[o4 + 3] / 255;
            }
            if (vcol) {
              const vc = new THREE.Color(col.getX(i0) * wa + col.getX(i1) * wb + col.getX(i2) * wc, col.getY(i0) * wa + col.getY(i1) * wb + col.getY(i2) * wc, col.getZ(i0) * wa + col.getZ(i1) * wb + col.getZ(i2) * wc);
              const sc = c255(vc);
              r = (r * sc[0]) / 255; gg = (gg * sc[1]) / 255; bb = (bb * sc[2]) / 255;
            }
            if (alpha < 0.3) continue;
            const k = idx(x, y, z);
            const cell = acc.get(k);
            if (cell) { cell[0] += r; cell[1] += gg; cell[2] += bb; cell[3]++; }
            else acc.set(k, [r, gg, bb, 1]);
          }
        }
      }
    }
  });

  // solid: everything the outside cannot reach is inside
  const interiorKeys: number[] = [];
  if (o.solid) {
    const PX = DX + 2, PY = DY + 2, PZ = DZ + 2;
    const pid = (x: number, y: number, z: number) => (y * PZ + z) * PX + x;
    const out = new Uint8Array(PX * PY * PZ);
    const isSurf = (x: number, y: number, z: number) => x >= 1 && y >= 1 && z >= 1 && x <= DX && y <= DY && z <= DZ && acc.has(idx(x - 1, y - 1, z - 1));
    const stack = [0];
    out[0] = 1;
    while (stack.length) {
      const c = stack.pop()!;
      const x = c % PX, z = Math.floor(c / PX) % PZ, y = Math.floor(c / (PX * PZ));
      const nb = [[x + 1, y, z], [x - 1, y, z], [x, y + 1, z], [x, y - 1, z], [x, y, z + 1], [x, y, z - 1]];
      for (const [a, b, d] of nb) {
        if (a < 0 || b < 0 || d < 0 || a >= PX || b >= PY || d >= PZ) continue;
        const q = pid(a, b, d);
        if (out[q] || isSurf(a, b, d)) continue;
        out[q] = 1;
        stack.push(q);
      }
    }
    for (let y = 0; y < DY; y++) for (let z = 0; z < DZ; z++) for (let x = 0; x < DX; x++) {
      const k = idx(x, y, z);
      if (!acc.has(k) && !out[pid(x + 1, y + 1, z + 1)]) interiorKeys.push(k);
    }
  }

  const count = acc.size + interiorKeys.length;
  const posA = new Int32Array(count * 3), colA = new Uint8Array(count * 3), inner = new Uint8Array(count);
  let i = 0;
  const put = (k: number) => { posA[i * 3] = k % DX; posA[i * 3 + 2] = Math.floor(k / DX) % DZ; posA[i * 3 + 1] = Math.floor(k / (DX * DZ)); };
  for (const [k, c] of acc) { put(k); colA[i * 3] = c[0] / c[3]; colA[i * 3 + 1] = c[1] / c[3]; colA[i * 3 + 2] = c[2] / c[3]; i++; }
  for (const k of interiorKeys) { put(k); inner[i] = 1; i++; }
  return { dims, pos: posA, color: colA, interior: inner, count };
}
