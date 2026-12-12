// One view into the scene: a 3D orbit camera (Blender turntable) or a 2D slice camera (orthographic, placed exactly
// at the cut plane so everything in front of the slice is behind the camera = the cut).
import * as THREE from "three";
import type { Axis } from "@/core/raster";
import { VIEW_AXIS, ViewKind } from "@/state/store";

export interface Rect { x: number; y: number; w: number; h: number }

export class Viewport {
  rect: Rect = { x: 0, y: 0, w: 1, h: 1 };
  // 3D
  target = new THREE.Vector3(0, 4, 0);
  yaw = Math.PI * 0.25; // around Y, 0 = looking north
  pitch = 0.55;
  dist = 48;
  ortho3d = false;
  persp = new THREE.PerspectiveCamera(45, 1, 0.05, 6000);
  ortho = new THREE.OrthographicCamera(-1, 1, 1, -1, -3000, 3000);
  // 2D
  center = new THREE.Vector2(0, 0); // in-plane (u, v) of the view centre
  zoom = 18; // pixels per block

  xray = false;
  constructor(public id: string, public kind: ViewKind) {}

  get is2D() { return this.kind !== "persp"; }
  get axis(): Axis { return this.kind === "persp" ? "y" : VIEW_AXIS[this.kind].axis; }
  get sign(): 1 | -1 { return this.kind === "persp" ? 1 : VIEW_AXIS[this.kind].sign; }

  camera(): THREE.Camera {
    return this.is2D || this.ortho3d ? this.ortho : this.persp;
  }

  /** In-plane (u,v) basis in world space for a 2D view: screen right, screen up, and the view normal (toward viewer). */
  basis(): { right: THREE.Vector3; up: THREE.Vector3; n: THREE.Vector3 } {
    const k = this.kind;
    if (k === "top") return { right: new THREE.Vector3(1, 0, 0), up: new THREE.Vector3(0, 0, -1), n: new THREE.Vector3(0, 1, 0) };
    if (k === "bottom") return { right: new THREE.Vector3(1, 0, 0), up: new THREE.Vector3(0, 0, 1), n: new THREE.Vector3(0, -1, 0) };
    if (k === "front") return { right: new THREE.Vector3(-1, 0, 0), up: new THREE.Vector3(0, 1, 0), n: new THREE.Vector3(0, 0, -1) };
    if (k === "back") return { right: new THREE.Vector3(1, 0, 0), up: new THREE.Vector3(0, 1, 0), n: new THREE.Vector3(0, 0, 1) };
    if (k === "right") return { right: new THREE.Vector3(0, 0, -1), up: new THREE.Vector3(0, 1, 0), n: new THREE.Vector3(1, 0, 0) };
    return { right: new THREE.Vector3(0, 0, 1), up: new THREE.Vector3(0, 1, 0), n: new THREE.Vector3(-1, 0, 0) };
  }

  /** The world coordinate of the cut plane for a slice level (the face of the layer that faces the viewer). */
  cutCoord(level: number): number {
    return this.sign > 0 ? level + 1 : level;
  }

  /** Map in-plane centre (u,v) to world for the current slice (u along x or z, v along z or y; see raster.planeTo3D). */
  update(level: number) {
    const aspect = this.rect.w / Math.max(1, this.rect.h);
    if (this.is2D) {
      const { up, n } = this.basis();
      const w = this.rect.w / this.zoom, h = this.rect.h / this.zoom;
      const o = this.ortho;
      o.left = -w / 2; o.right = w / 2; o.top = h / 2; o.bottom = -h / 2;
      o.near = 0; o.far = 4000;
      // centre point on the plane
      const p = this.planePoint(this.center.x, this.center.y, level);
      const cam = p.clone().addScaledVector(n, 0.002);
      o.position.copy(cam);
      o.up.copy(up);
      o.lookAt(cam.clone().sub(n));
      o.updateProjectionMatrix();
      o.updateMatrixWorld();
      return;
    }
    // turntable: camera offset from target in spherical coords
    const off = new THREE.Vector3(
      Math.sin(this.yaw) * Math.cos(this.pitch),
      Math.sin(this.pitch),
      Math.cos(this.yaw) * Math.cos(this.pitch),
    ).multiplyScalar(this.dist);
    const c = this.persp;
    c.aspect = aspect;
    c.position.copy(this.target).add(off);
    c.up.set(0, 1, 0);
    c.lookAt(this.target);
    c.near = Math.max(0.05, this.dist / 1000);
    c.far = Math.max(2000, this.dist * 20);
    c.updateProjectionMatrix();
    c.updateMatrixWorld();
    const o = this.ortho;
    const h = this.dist * Math.tan(THREE.MathUtils.degToRad(c.fov / 2));
    o.left = -h * aspect; o.right = h * aspect; o.top = h; o.bottom = -h;
    o.near = -4000; o.far = 4000;
    o.position.copy(c.position);
    o.up.set(0, 1, 0);
    o.lookAt(this.target);
    o.updateProjectionMatrix();
    o.updateMatrixWorld();
  }

  /** World point of in-plane coords (u, v) on the cut plane of `level`. */
  planePoint(u: number, v: number, level: number): THREE.Vector3 {
    const cut = this.cutCoord(level);
    const a = this.axis;
    if (a === "y") return new THREE.Vector3(u, cut, v);
    if (a === "z") return new THREE.Vector3(u, v, cut);
    return new THREE.Vector3(cut, v, u);
  }

  /** In-plane coords (u, v) of a world point. */
  toPlane(p: THREE.Vector3): THREE.Vector2 {
    const a = this.axis;
    if (a === "y") return new THREE.Vector2(p.x, p.z);
    if (a === "z") return new THREE.Vector2(p.x, p.y);
    return new THREE.Vector2(p.z, p.y);
  }

  /** Ray through a pixel (container coords). */
  ray(px: number, py: number): THREE.Ray {
    const ndc = new THREE.Vector2(((px - this.rect.x) / this.rect.w) * 2 - 1, -(((py - this.rect.y) / this.rect.h) * 2 - 1));
    const rc = new THREE.Raycaster();
    rc.setFromCamera(ndc, this.camera() as THREE.PerspectiveCamera);
    return rc.ray;
  }

  contains(px: number, py: number) {
    const r = this.rect;
    return px >= r.x && px < r.x + r.w && py >= r.y && py < r.y + r.h;
  }

  // ---- navigation
  /** Keep the camera where it is but orbit around a new point (Blender "orbit around the point under the cursor"). */
  setPivot(p: THREE.Vector3) {
    const cam = this.persp.position.clone();
    const d = cam.clone().sub(p);
    const L = d.length();
    if (L < 0.5) return;
    this.target.copy(p);
    this.dist = L;
    this.pitch = Math.asin(THREE.MathUtils.clamp(d.y / L, -1, 1));
    this.yaw = Math.atan2(d.x, d.z);
  }

  orbit(dx: number, dy: number) {
    this.yaw -= dx * 0.008;
    this.pitch = THREE.MathUtils.clamp(this.pitch + dy * 0.008, -1.55, 1.55);
  }

  pan(dx: number, dy: number) {
    if (this.is2D) {
      // screen right/up are +u/+v for most views; derive from the basis
      const { right, up } = this.basis();
      const r2 = this.toPlane(right), u2 = this.toPlane(up);
      this.center.addScaledVector(r2, -dx / this.zoom).addScaledVector(u2, dy / this.zoom);
      return;
    }
    const c = this.camera();
    const right = new THREE.Vector3().setFromMatrixColumn(c.matrixWorld, 0);
    const up = new THREE.Vector3().setFromMatrixColumn(c.matrixWorld, 1);
    const k = (this.dist * Math.tan(THREE.MathUtils.degToRad(this.persp.fov / 2)) * 2) / Math.max(1, this.rect.h);
    this.target.addScaledVector(right, -dx * k).addScaledVector(up, dy * k);
  }

  zoomBy(f: number, px?: number, py?: number, level = 0) {
    if (this.is2D) {
      const before = px !== undefined ? this.pixelToPlane(px, py!, level) : null;
      this.zoom = THREE.MathUtils.clamp(this.zoom * f, 1, 200);
      if (before) {
        this.update(level);
        const after = this.pixelToPlane(px!, py!, level);
        this.center.add(before.sub(after));
      }
      return;
    }
    this.dist = THREE.MathUtils.clamp(this.dist / f, 2, 3000);
  }

  pixelToPlane(px: number, py: number, level: number): THREE.Vector2 {
    const { right, up } = this.basis();
    const r2 = this.toPlane(right), u2 = this.toPlane(up);
    const sx = (px - this.rect.x - this.rect.w / 2) / this.zoom;
    const sy = -(py - this.rect.y - this.rect.h / 2) / this.zoom;
    void level;
    return this.center.clone().addScaledVector(r2, sx).addScaledVector(u2, sy);
  }

  /** 3D: snap to a named direction (numpad views). */
  snap(kind: "front" | "back" | "left" | "right" | "top" | "bottom") {
    const m: Record<string, [number, number]> = {
      front: [Math.PI, 0], back: [0, 0], right: [Math.PI / 2, 0], left: [-Math.PI / 2, 0],
      top: [this.yaw, 1.5699], bottom: [this.yaw, -1.5699],
    };
    [this.yaw, this.pitch] = m[kind];
  }

  frame(min: THREE.Vector3, max: THREE.Vector3, level: number) {
    const c = min.clone().add(max).multiplyScalar(0.5);
    const size = max.clone().sub(min);
    if (this.is2D) {
      const p = this.toPlane(c);
      this.center.copy(p);
      const s = this.toPlane(size);
      const z = Math.min(this.rect.w / (Math.abs(s.x) + 6), this.rect.h / (Math.abs(s.y) + 6));
      this.zoom = THREE.MathUtils.clamp(z, 1, 80);
      this.update(level);
      return;
    }
    this.target.copy(c);
    const r = Math.max(4, size.length() * 0.5);
    this.dist = (r / Math.sin(THREE.MathUtils.degToRad(this.persp.fov / 2))) * 1.05;
  }
}
