// Tool handlers. Each tool works in the 3D view (surfaces + workplane) and in the 2D slice views (the slice layer).
import * as THREE from "three";
import { toast } from "sonner";
import { Editor, EditMode } from "@/core/editor";
import type { Axis, SolidKind, Vec3 } from "@/core/raster";
import { flood2d, flood3d, extrude, line, planeFrom3D, planeTo3D, polygon, solid, spline, thicken } from "@/core/raster";
import { VoxelSet } from "@/core/voxelset";
import { World } from "@/core/world";
import { engine, Pick, PointerInfo, ToolHandler } from "@/render/engine";
import { Sel, ToolId, useApp } from "@/state/store";
import { registerOp } from "@/app/lastop";
import { parseKey } from "@/core/blocks";

const st = () => useApp.getState();
const AXI: Record<Axis, number> = { x: 0, y: 1, z: 2 };

function value(): number {
  return engine.world.paletteId(st().activeBlock);
}

function sym() {
  const s = st().symmetry;
  return s.x || s.y || s.z ? s : null;
}

function mode(e?: MouseEvent | PointerEvent): EditMode {
  if (e?.ctrlKey && !e.altKey) return "erase";
  return st().mode;
}

function apply(label: string, set: VoxelSet, m: EditMode) {
  const n = engine.editor.apply(label, set, m, value(), sym());
  engine.request();
  return n;
}

function preview(set: VoxelSet | null, m: EditMode) {
  engine.setPreview(set ? Editor.mirrored(set, sym()) : null, st().activeBlock, m === "erase");
}

/** The cell a tool acts on: the empty neighbour for placing, the block itself for erase/paint. */
function cellFor(p: Pick, m: EditMode): Vec3 | null {
  if (p.vp.is2D) return p.place;
  return m === "erase" || m === "paint" ? p.target : p.place;
}

function snap45(a: Vec3, b: Vec3): Vec3 {
  const d = [b[0] - a[0], b[1] - a[1], b[2] - a[2]];
  const m = Math.max(...d.map(Math.abs));
  if (!m) return b;
  return d.map((v, i) => a[i] + (Math.abs(v) < m * 0.5 ? 0 : Math.sign(v) * m)) as Vec3;
}

/** Brush stamp around a cell: in 2D views it stays on the slice. */
function stamp(c: Vec3, p: Pick): VoxelSet {
  const s = new VoxelSet();
  s.add(...c);
  const r = st().brush;
  if (r <= 0) return s;
  if (!p.vp.is2D) return thicken(s, r, st().brushRound);
  const out = new VoxelSet();
  const R = Math.ceil(r);
  const ai = AXI[p.vp.axis];
  for (let a = -R; a <= R; a++) for (let b = -R; b <= R; b++) {
    if (st().brushRound && a * a + b * b > r * r + 0.25) continue;
    const q = [...c] as Vec3;
    const others = [0, 1, 2].filter((i) => i !== ai);
    q[others[0]] += a; q[others[1]] += b;
    out.add(...q);
  }
  return out;
}

// ------------------------------------------------------------------ pencil / brush

class Pencil implements ToolHandler {
  last: Vec3 | null = null;
  plane: Pick["plane"] | null = null;
  m: EditMode = "place";
  down({ e, pick }: PointerInfo) {
    this.m = mode(e);
    const c = cellFor(pick, this.m);
    if (!c) return;
    engine.editor.begin(this.m === "erase" ? "Erase" : "Brush");
    this.plane = !pick.vp.is2D && this.m !== "erase" && this.m !== "paint" ? pick.plane : null;
    this.last = c;
    apply("Brush", stamp(c, pick), this.m);
  }
  move({ pick }: PointerInfo, dragging: boolean) {
    if (!dragging || !this.last) return;
    let c: Vec3 | null;
    if (this.plane) c = engine.rayCell(pick.ray, this.plane.axis, this.plane.surface, this.plane.level);
    else c = cellFor(pick, this.m);
    if (!c || (c[0] === this.last[0] && c[1] === this.last[1] && c[2] === this.last[2])) return;
    const path = line(this.last, c, true);
    const out = new VoxelSet();
    path.forEach((x, y, z) => out.union(stamp([x, y, z], pick)));
    apply("Brush", out, this.m);
    this.last = c;
  }
  up() {
    engine.editor.end();
    this.last = null;
    this.plane = null;
  }
  cancel() { this.up(); }
  hover({ e, pick }: PointerInfo) { return cellFor(pick, mode(e as PointerEvent)); }
}

// ------------------------------------------------------------------ line

class LineTool implements ToolHandler {
  a: Vec3 | null = null;
  private set(a: Vec3, b: Vec3) {
    const s = st();
    return thicken(line(a, b, s.connect6), s.thickness, true);
  }
  private end(p: PointerInfo): Vec3 | null {
    const c = cellFor(p.pick, mode(p.e));
    if (!c) return null;
    return this.a && p.e.shiftKey ? snap45(this.a, c) : c;
  }
  down(p: PointerInfo) {
    const c = this.end(p);
    if (!c) return;
    if (!this.a) {
      this.a = c;
      engine.setHelpers([c]);
      return;
    }
    const a = this.a, m = mode(p.e), val = value(), sy = sym();
    registerOp("Line", [
      { key: "thickness", label: "Thickness", type: "num", min: 0, max: 16, step: 0.5 },
      { key: "solid", label: "Solid steps", type: "bool" },
    ], { thickness: st().thickness, solid: st().connect6 }, (v) => {
      engine.editor.apply("Line", thicken(line(a, c, v.solid as boolean), v.thickness as number, true), m, val, sy);
    });
    engine.request();
    if (st().chain) { this.a = c; engine.setHelpers([c]); }
    else this.cancel();
  }
  move(p: PointerInfo) {
    if (!this.a) return;
    const c = this.end(p);
    if (!c) return;
    preview(this.set(this.a, c), mode(p.e));
    engine.setHelpers([this.a, c]);
    const len = Math.max(...[0, 1, 2].map((i) => Math.abs(c[i] - this.a![i]))) + 1;
    st().set({ toolHint: `Line: ${len} blocks. Click to finish${st().chain ? " (chain on)" : ""}, Shift = 45° snap, Esc = cancel` });
  }
  cancel() {
    this.a = null;
    preview(null, "place");
    engine.setHelpers([]);
  }
  key(e: KeyboardEvent) { if (e.key === "Escape" && this.a) { this.cancel(); return true; } return false; }
  hover({ e, pick }: PointerInfo) { return cellFor(pick, mode(e as PointerEvent)); }
  busy() { return !!this.a; }
}

// ------------------------------------------------------------------ curve (spline through points)

class CurveTool implements ToolHandler {
  pts: Vec3[] = [];
  cur: Vec3 | null = null;
  private set(pts: Vec3[]) {
    const s = st();
    return thicken(spline(pts, s.connect6, s.closedCurve && pts.length > 2), s.thickness, true);
  }
  down(p: PointerInfo) {
    const c = cellFor(p.pick, mode(p.e));
    if (!c) return;
    const l = this.pts[this.pts.length - 1];
    if (l && l[0] === c[0] && l[1] === c[1] && l[2] === c[2]) return;
    this.pts.push(c);
    this.refresh(p);
  }
  move(p: PointerInfo) {
    this.cur = cellFor(p.pick, mode(p.e));
    if (this.pts.length) this.refresh(p);
  }
  private refresh(p?: PointerInfo) {
    const pts = this.cur ? [...this.pts, this.cur] : this.pts;
    preview(pts.length ? this.set(pts) : null, mode(p?.e));
    engine.setHelpers(this.pts, "#fbbf24", st().closedCurve);
    st().set({ toolHint: `Curve: ${this.pts.length} points. Click to add, Enter / double-click = finish, Backspace = undo point, Esc = cancel` });
  }
  finish(m: EditMode = st().mode) {
    if (this.pts.length >= 2) {
      const pts = [...this.pts], val = value(), sy = sym();
      registerOp("Curve", [
        { key: "thickness", label: "Thickness", type: "num", min: 0, max: 16, step: 0.5 },
        { key: "closed", label: "Closed loop", type: "bool" },
        { key: "solid", label: "Solid steps", type: "bool" },
      ], { thickness: st().thickness, closed: st().closedCurve, solid: st().connect6 }, (v) => {
        engine.editor.apply("Curve", thicken(spline(pts, v.solid as boolean, (v.closed as boolean) && pts.length > 2), v.thickness as number, true), m, val, sy);
      });
      engine.request();
    }
    this.cancel();
  }
  busy() { return this.pts.length > 0; }
  double(p: PointerInfo) { this.finish(mode(p.e)); }
  cancel() {
    this.pts = [];
    preview(null, "place");
    engine.setHelpers([]);
  }
  key(e: KeyboardEvent) {
    if (!this.pts.length) return false;
    if (e.key === "Enter") { this.finish(); return true; }
    if (e.key === "Escape") { this.cancel(); return true; }
    if (e.key === "Backspace") { this.pts.pop(); this.refresh(); return true; }
    return false;
  }
  hover({ e, pick }: PointerInfo) { return cellFor(pick, mode(e as PointerEvent)); }
}

// ------------------------------------------------------------------ box-like region drag (shape + select)

/** 2D: drag a rectangle on the slice. 3D: drag the base on a plane, release, move to set the height, click. */
abstract class RegionTool implements ToolHandler {
  phase: "idle" | "base" | "height" = "idle";
  plane: Pick["plane"] | null = null;
  a: Vec3 | null = null;
  b: Vec3 | null = null;
  far = 0;
  is2D = false;
  vpAxis: Axis = "y";
  vpSign: 1 | -1 = 1;
  lastE: MouseEvent | null = null;

  abstract region(lo: Vec3, hi: Vec3, axis: Axis, sign: 1 | -1, e: MouseEvent | null): void; // live preview
  abstract commit(lo: Vec3, hi: Vec3, axis: Axis, sign: 1 | -1, e: MouseEvent | null): void;
  abstract depth2d(level: number, axis: Axis, sign: 1 | -1): [number, number];

  private box(): [Vec3, Vec3, Axis, 1 | -1] | null {
    if (!this.a || !this.b || !this.plane) return null;
    const ai = AXI[this.plane.axis];
    const lo = [0, 1, 2].map((i) => Math.min(this.a![i], this.b![i])) as Vec3;
    const hi = [0, 1, 2].map((i) => Math.max(this.a![i], this.b![i])) as Vec3;
    let sign: 1 | -1 = 1;
    if (this.is2D) {
      const [l0, l1] = this.depth2d(this.plane.level, this.plane.axis, this.vpSign);
      lo[ai] = l0; hi[ai] = l1;
      sign = (st().depth < 0 ? -this.vpSign : this.vpSign) as 1 | -1;
    } else if (this.phase === "height") {
      const lv = this.plane.level;
      lo[ai] = Math.min(lv, this.far);
      hi[ai] = Math.max(lv, this.far);
      sign = this.far >= lv ? 1 : -1;
    }
    return [lo, hi, this.plane.axis, sign];
  }

  private squareUp(e: MouseEvent) {
    if (!e.shiftKey || !this.a || !this.b || !this.plane) return;
    const ai = AXI[this.plane.axis];
    const o = [0, 1, 2].filter((i) => i !== ai);
    const d0 = this.b[o[0]] - this.a[o[0]], d1 = this.b[o[1]] - this.a[o[1]];
    const m = Math.max(Math.abs(d0), Math.abs(d1));
    this.b[o[0]] = this.a[o[0]] + Math.sign(d0 || 1) * m;
    this.b[o[1]] = this.a[o[1]] + Math.sign(d1 || 1) * m;
  }

  private onPlane(p: Pick): Vec3 | null {
    if (!this.plane) return null;
    if (p.vp.is2D) return p.place;
    return engine.rayCell(p.ray, this.plane.axis, this.plane.surface, this.plane.level);
  }

  down({ e, pick }: PointerInfo) {
    this.lastE = e;
    if (this.phase === "height") {
      const bx = this.box();
      if (bx) this.commit(...bx, e);
      this.reset();
      return;
    }
    const c = pick.vp.is2D ? pick.place : (this.useTarget() ? pick.target ?? pick.place : pick.place);
    if (!c) return;
    this.is2D = pick.vp.is2D;
    this.vpAxis = pick.vp.axis;
    this.vpSign = pick.vp.is2D ? pick.vp.sign : 1;
    this.plane = pick.vp.is2D ? pick.plane : this.useTarget() && pick.target
      ? { axis: pick.plane.axis, level: pick.target[AXI[pick.plane.axis]], surface: pick.plane.surface }
      : pick.plane;
    this.phase = "base";
    this.a = c; this.b = [...c] as Vec3;
    this.show(e);
  }

  /** select tool: start on the block under the cursor, not on the empty cell in front of it */
  useTarget() { return false; }
  /** a click without dragging finishes at once (select one block) instead of asking for a height */
  clickFinishes() { return false; }
  busy() { return this.phase !== "idle"; }

  move({ e, pick }: PointerInfo) {
    this.lastE = e;
    if (this.phase === "base") {
      const c = this.onPlane(pick);
      if (c) { this.b = c; this.squareUp(e); }
      this.show(e);
    } else if (this.phase === "height" && this.plane && this.a && this.b) {
      const ai = AXI[this.plane.axis];
      const base = new THREE.Vector3((this.a[0] + this.b[0]) / 2 + 0.5, (this.a[1] + this.b[1]) / 2 + 0.5, (this.a[2] + this.b[2]) / 2 + 0.5);
      base.setComponent(ai, this.plane.surface);
      this.far = Math.floor(engine.rayAxisValue(pick.ray, base, this.plane.axis));
      this.show(e);
    }
  }

  up({ e }: PointerInfo) {
    if (this.phase !== "base") return;
    const still = this.a && this.b && this.a[0] === this.b[0] && this.a[1] === this.b[1] && this.a[2] === this.b[2];
    if (this.is2D || (still && this.clickFinishes())) {
      const bx = this.box();
      if (bx) this.commit(...bx, e);
      this.reset();
      return;
    }
    this.phase = "height";
    this.far = this.plane!.level;
    this.show(e);
  }

  show(e: MouseEvent | null) {
    const bx = this.box();
    if (!bx) return;
    this.region(...bx, e);
    const sz = [0, 1, 2].map((i) => bx[1][i] - bx[0][i] + 1);
    st().set({ toolHint: `${sz.join(" x ")} blocks. ${this.phase === "height" ? "Move to set the height, click to finish" : this.is2D ? "Release to finish, Shift = square" : "Release, then set the height. Shift = square"}. Esc / right-click = cancel` });
  }

  reset() {
    this.phase = "idle";
    this.a = this.b = null;
    this.plane = null;
    preview(null, "place");
    engine.setHelpers([]);
  }
  cancel() { this.reset(); }
  key(e: KeyboardEvent) {
    if (e.key === "Escape" && this.phase !== "idle") { this.reset(); return true; }
    if (e.key === "Enter" && this.phase === "height") {
      const bx = this.box();
      if (bx) this.commit(...bx, this.lastE);
      this.reset();
      return true;
    }
    return false;
  }
  hover({ e, pick }: PointerInfo) {
    if (this.phase !== "idle") return null;
    return this.useTarget() ? pick.target ?? pick.place : cellFor(pick, mode(e as PointerEvent));
  }
}

function depthRange(level: number, sign: 1 | -1): [number, number] {
  const d = st().depth;
  const n = Math.max(1, Math.abs(d));
  const dir = (d < 0 ? -1 : 1) * sign;
  return dir > 0 ? [level, level + n - 1] : [level - n + 1, level];
}

class ShapeTool extends RegionTool {
  shapeSet(lo: Vec3, hi: Vec3, axis: Axis, sign: 1 | -1): VoxelSet {
    const s = st();
    const o = { ...s.solid };
    if (s.axisAuto) o.axis = axis;
    if (sign < 0 && ["cone", "pyramid", "dome", "wedge"].includes(s.shape)) o.flip = !o.flip;
    return solid(s.shape as SolidKind, lo, hi, o);
  }
  depth2d(level: number, _axis: Axis, sign: 1 | -1): [number, number] {
    return depthRange(level, sign); // depth grows toward the viewer (+ along the view normal)
  }
  region(lo: Vec3, hi: Vec3, axis: Axis, sign: 1 | -1, e: MouseEvent | null) {
    preview(this.shapeSet(lo, hi, axis, sign), mode(e ?? undefined));
  }
  commit(lo: Vec3, hi: Vec3, axis: Axis, sign: 1 | -1, e: MouseEvent | null) {
    const s = st(), m = mode(e ?? undefined), val = value(), sy = sym();
    const base = { ...s.solid }, auto = s.axisAuto;
    const KINDS = ["box", "ellipsoid", "cylinder", "tube", "cone", "pyramid", "dome", "wedge"];
    registerOp("Shape", [
      { key: "kind", label: "Shape", type: "select", options: KINDS.map((k) => ({ v: k, label: k[0].toUpperCase() + k.slice(1) })) },
      { key: "hollow", label: "Hollow", type: "bool" },
      { key: "wall", label: "Wall", type: "int", min: 1, max: 16 },
      { key: "open", label: "Open ends", type: "bool" },
      { key: "flip", label: "Flip", type: "bool" },
      { key: "sx", label: "X", type: "int", min: 1, max: 1024, group: "Size" },
      { key: "sy", label: "Y", type: "int", min: 1, max: 1024, group: "Size" },
      { key: "sz", label: "Z", type: "int", min: 1, max: 1024, group: "Size" },
      { key: "ox", label: "X", type: "int", min: -4096, max: 4096, group: "Move" },
      { key: "oy", label: "Y", type: "int", min: -4096, max: 4096, group: "Move" },
      { key: "oz", label: "Z", type: "int", min: -4096, max: 4096, group: "Move" },
    ], {
      kind: s.shape, hollow: base.hollow, wall: base.thickness, open: base.openEnds, flip: base.flip,
      sx: hi[0] - lo[0] + 1, sy: hi[1] - lo[1] + 1, sz: hi[2] - lo[2] + 1, ox: 0, oy: 0, oz: 0,
    }, (v) => {
      const o = { ...base, hollow: v.hollow as boolean, thickness: v.wall as number, openEnds: v.open as boolean, flip: v.flip as boolean };
      if (auto) o.axis = axis;
      if (sign < 0 && ["cone", "pyramid", "dome", "wedge"].includes(v.kind as string)) o.flip = !o.flip;
      const l: Vec3 = [lo[0] + (v.ox as number), lo[1] + (v.oy as number), lo[2] + (v.oz as number)];
      const h: Vec3 = [l[0] + (v.sx as number) - 1, l[1] + (v.sy as number) - 1, l[2] + (v.sz as number) - 1];
      const k = v.kind as string;
      engine.editor.apply(k[0].toUpperCase() + k.slice(1), solid(k as SolidKind, l, h, o), m, val, sy);
    });
    engine.request();
  }
}

class SelectTool extends RegionTool {
  useTarget() { return true; }
  clickFinishes() { return true; }
  private prev: Sel | null = null;
  depth2d(level: number): [number, number] {
    const s = st();
    if (s.selectAllLayers && engine.world.total) {
      const b = engine.world.bounds()!;
      const ai = AXI[this.vpAxis];
      return [Math.min(b.min[ai], level), Math.max(b.max[ai], level)];
    }
    return [level, level];
  }
  region(lo: Vec3, hi: Vec3) {
    st().set({ selection: { min: lo, max: hi } });
  }
  commit(lo: Vec3, hi: Vec3, _axis?: Axis, _sign?: 1 | -1, e?: MouseEvent | null) {
    if (e?.shiftKey && this.prev) {                 // Shift: grow the existing selection
      lo = [0, 1, 2].map((i) => Math.min(lo[i], this.prev!.min[i])) as Vec3;
      hi = [0, 1, 2].map((i) => Math.max(hi[i], this.prev!.max[i])) as Vec3;
    }
    st().set({ selection: { min: lo, max: hi } });
    const n = countIn({ min: lo, max: hi });
    st().set({ toolHint: `Selected ${hi.map((v, i) => v - lo[i] + 1).join(" x ")} (${n} blocks). Del = delete, F = fill, H = hollow, Ctrl+C/X/V, arrows = move, R = rotate` });
  }
  down(p: PointerInfo) {
    if (this.phase === "idle") this.prev = st().selection;
    if (this.phase === "idle" && p.e.button === 0 && !p.e.shiftKey) st().set({ selection: null });
    super.down(p);
  }
}

export function countIn(sel: Sel): number {
  let n = 0;
  const w = engine.world;
  for (let x = sel.min[0]; x <= sel.max[0]; x++)
    for (let y = sel.min[1]; y <= sel.max[1]; y++)
      for (let z = sel.min[2]; z <= sel.max[2]; z++) if (w.get(x, y, z)) n++;
  return n;
}

// ------------------------------------------------------------------ polygon (on a plane, extruded)

class PolygonTool implements ToolHandler {
  pts: Vec3[] = [];
  plane: Pick["plane"] | null = null;
  cur: Vec3 | null = null;
  private on(p: Pick): Vec3 | null {
    if (!this.plane) return p.vp.is2D ? p.place : p.place;
    if (p.vp.is2D) return p.place;
    return engine.rayCell(p.ray, this.plane.axis, this.plane.surface, this.plane.level);
  }
  private set(pts: Vec3[]) {
    const pl = this.plane!;
    const p2 = pts.map((p) => { const q = planeFrom3D(pl.axis, p); return [q[0], q[1]] as [number, number]; });
    const vp = engine.activeViewport();
    const sign = vp.is2D ? vp.sign : 1;
    const d = st().depth * sign;
    return polygon(pl.axis, pl.level, p2, st().polyFilled, d, st().connect6);
  }
  down(p: PointerInfo) {
    if (!this.plane) this.plane = p.pick.plane;
    const c = this.on(p.pick);
    if (!c) return;
    const f = this.pts[0];
    if (f && this.pts.length >= 3 && f[0] === c[0] && f[1] === c[1] && f[2] === c[2]) return this.finish(mode(p.e));
    const l = this.pts[this.pts.length - 1];
    if (l && l[0] === c[0] && l[1] === c[1] && l[2] === c[2]) return;
    this.pts.push(c);
    this.refresh(p);
  }
  move(p: PointerInfo) {
    if (!this.pts.length) return;
    this.cur = this.on(p.pick);
    this.refresh(p);
  }
  private refresh(p?: PointerInfo) {
    const pts = this.cur ? [...this.pts, this.cur] : this.pts;
    preview(pts.length >= 2 ? this.set(pts) : null, mode(p?.e));
    engine.setHelpers(this.pts, "#a78bfa", true);
    st().set({ toolHint: `Polygon: ${this.pts.length} corners. Click the first corner / Enter / double-click = finish, Backspace = undo corner` });
  }
  finish(m: EditMode = st().mode) {
    if (this.pts.length >= 2) {
      const pts = [...this.pts], pl = this.plane!, val = value(), sy = sym();
      const vp = engine.activeViewport();
      const sign = vp.is2D ? vp.sign : 1;
      registerOp("Polygon", [
        { key: "filled", label: "Filled", type: "bool" },
        { key: "depth", label: "Depth", type: "int", min: -256, max: 256 },
        { key: "solid", label: "Solid steps", type: "bool" },
      ], { filled: st().polyFilled, depth: st().depth, solid: st().connect6 }, (v) => {
        const p2 = pts.map((q) => { const r = planeFrom3D(pl.axis, q); return [r[0], r[1]] as [number, number]; });
        engine.editor.apply("Polygon", polygon(pl.axis, pl.level, p2, v.filled as boolean, ((v.depth as number) || 1) * sign, v.solid as boolean), m, val, sy);
      });
      engine.request();
    }
    this.cancel();
  }
  busy() { return this.pts.length > 0; }
  double(p: PointerInfo) { this.finish(mode(p.e)); }
  cancel() {
    this.pts = [];
    this.plane = null;
    this.cur = null;
    preview(null, "place");
    engine.setHelpers([]);
  }
  key(e: KeyboardEvent) {
    if (!this.pts.length) return false;
    if (e.key === "Enter") { this.finish(); return true; }
    if (e.key === "Escape") { this.cancel(); return true; }
    if (e.key === "Backspace") { this.pts.pop(); this.refresh(); return true; }
    return false;
  }
  hover({ pick }: PointerInfo) { return this.on(pick); }
}

// ------------------------------------------------------------------ fill + picker

class FillTool implements ToolHandler {
  down({ e, pick }: PointerInfo) {
    const m = mode(e);
    if (pick.vp.is2D && pick.place) {
      const pl = planeFrom3D(pick.vp.axis, pick.place);
      const cells = flood2d(engine.world, pick.vp.axis, pick.plane.level, pl[0], pl[1]);
      if (!cells) { toast.error("That area is open (the fill would leak). Close the outline first."); return; }
      const set = extrude(pick.vp.axis, pick.plane.level, cells, 1);
      const empty = engine.world.get(...pick.place) === 0;
      apply(empty ? "Fill" : "Replace", set, m === "erase" ? "erase" : "place");
      return;
    }
    if (pick.target) {
      const set = flood3d(engine.world, pick.target);
      apply("Bucket", set, m === "erase" ? "erase" : "paint");
    }
  }
  hover({ pick }: PointerInfo) { return pick.vp.is2D ? pick.place : pick.target; }
}

class PickerTool implements ToolHandler {
  down({ pick }: PointerInfo) {
    if (!pick.target) return;
    const key = engine.world.palette[engine.world.get(...pick.target)];
    st().pickBlock(key);
    toast(`Picked ${key}`);
  }
  hover({ pick }: PointerInfo) { return pick.target; }
}

// ------------------------------------------------------------------ paste (clipboard ghost follows the cursor)

export const clipboard: { items: [number, number, number, string][]; size: Vec3 } = { items: [], size: [0, 0, 0] };

export class PasteTool implements ToolHandler {
  constructor(public onDone: () => void) {}
  private worldAt(c: Vec3): World {
    const w = new World();
    for (const [x, y, z, k] of clipboard.items) w.set(c[0] + x, c[1] + y, c[2] + z, w.paletteId(k));
    return w;
  }
  move({ pick }: PointerInfo) {
    const c = pick.place;
    if (c) engine.setPreviewWorld(this.worldAt(c));
  }
  down(p: PointerInfo) {
    const c = p.pick.place;
    if (!c) return;
    const w = engine.world;
    engine.editor.applyValues("Paste", clipboard.items.map(([x, y, z, k]) => [c[0] + x, c[1] + y, c[2] + z, w.paletteId(k)] as [number, number, number, number]));
    st().set({ selection: { min: c, max: [c[0] + clipboard.size[0] - 1, c[1] + clipboard.size[1] - 1, c[2] + clipboard.size[2] - 1] } });
    engine.request();
    if (!p.e.shiftKey) this.cancel(); // Shift = keep pasting
  }
  private done = false;
  cancel() {
    if (this.done) return;
    this.done = true;
    engine.setPreviewWorld(null);
    if (engine.tool === this) engine.tool = null;
    this.onDone();
  }
  key(e: KeyboardEvent) { if (e.key === "Escape") { this.cancel(); return true; } return false; }
  hover({ pick }: PointerInfo) { return pick.place; }
  busy() { return true; }
}

// ------------------------------------------------------------------ extrude (push / pull a face)

/** Drag a face of the model: every connected, coplanar, exposed face of it moves out (adds layers) or in (removes). */
class ExtrudeTool implements ToolHandler {
  region: Vec3[] = [];
  keys: string[] = [];
  n: Vec3 = [0, 1, 0];
  axis: Axis = "y";
  base = new THREE.Vector3();
  d = 0;
  active = false;
  down({ pick }: PointerInfo) {
    if (pick.vp.is2D) { toast("Extrude works in the 3D view: drag a face of the model"); return; }
    if (!pick.target || !pick.hit) return;
    const w = engine.world;
    const n = pick.hit.normal;
    const ai = n.findIndex((v) => v !== 0);
    const start = pick.target;
    const ok = (p: Vec3) => w.get(...p) !== 0 && w.get(p[0] + n[0], p[1] + n[1], p[2] + n[2]) === 0;
    const seen = new Set<string>([start.join(",")]);
    const stack: Vec3[] = [start];
    const region: Vec3[] = [];
    const tang = [0, 1, 2].filter((i) => i !== ai);
    while (stack.length && region.length < 100000) {
      const p = stack.pop()!;
      region.push(p);
      for (const t of tang) for (const sgn of [-1, 1]) {
        const q = [...p] as Vec3;
        q[t] += sgn;
        const k = q.join(",");
        if (seen.has(k) || !ok(q)) continue;
        seen.add(k);
        stack.push(q);
      }
    }
    this.region = region;
    this.keys = region.map((p) => w.palette[w.get(...p)]);
    this.n = n;
    this.axis = (["x", "y", "z"] as Axis[])[ai];
    this.base.set(start[0] + 0.5 + n[0] * 0.5, start[1] + 0.5 + n[1] * 0.5, start[2] + 0.5 + n[2] * 0.5);
    this.d = 0;
    this.active = true;
    engine.setHelpers([]);
  }
  private sets(d: number) {
    const n = this.n;
    if (d > 0) {
      const w = new World();
      this.region.forEach((p, i) => { const v = w.paletteId(this.keys[i]); for (let k = 1; k <= d; k++) w.set(p[0] + n[0] * k, p[1] + n[1] * k, p[2] + n[2] * k, v); });
      return { add: w, erase: null as VoxelSet | null };
    }
    const er = new VoxelSet();
    this.region.forEach((p) => { for (let k = 0; k < -d; k++) er.add(p[0] - n[0] * k, p[1] - n[1] * k, p[2] - n[2] * k); });
    return { add: null as World | null, erase: er };
  }
  move({ pick }: PointerInfo, dragging: boolean) {
    if (!this.active || !dragging) return;
    const ai = AXI[this.axis];
    const v = engine.rayAxisValue(pick.ray, this.base, this.axis);
    const sgn = this.n[ai];
    this.d = Math.round((v - this.base.getComponent(ai)) * sgn);
    const { add, erase } = this.sets(this.d);
    if (add) engine.setPreviewWorld(add);
    else engine.setPreview(erase, null, true);
    st().set({ toolHint: `Extrude ${this.d > 0 ? "+" : ""}${this.d} (${this.region.length} faces). Release to apply` });
  }
  up() {
    if (!this.active) return;
    this.active = false;
    engine.setPreviewWorld(null);
    if (!this.d) return;
    const region = this.region, keys = this.keys, n = this.n;
    registerOp("Extrude", [{ key: "d", label: "Distance", type: "int", min: -256, max: 256 }], { d: this.d }, (v) => {
      const d = v.d as number;
      const w = engine.world;
      if (d > 0) {
        const entries: [number, number, number, number][] = [];
        region.forEach((p, i) => { const pv = w.paletteId(keys[i]); for (let k = 1; k <= d; k++) entries.push([p[0] + n[0] * k, p[1] + n[1] * k, p[2] + n[2] * k, pv]); });
        engine.editor.applyValues("Extrude", entries);
      } else if (d < 0) {
        const er = new VoxelSet();
        region.forEach((p) => { for (let k = 0; k < -d; k++) er.add(p[0] - n[0] * k, p[1] - n[1] * k, p[2] - n[2] * k); });
        engine.editor.apply("Extrude", er, "erase", 0);
      }
    });
    engine.request();
  }
  cancel() { this.active = false; engine.setPreviewWorld(null); }
  busy() { return this.active; }
  hover({ pick }: PointerInfo) { return pick.target; }
}

// ------------------------------------------------------------------ measure

class MeasureTool implements ToolHandler {
  a: Vec3 | null = null;
  b: Vec3 | null = null;
  private cell(p: Pick) { return p.target ?? p.place; }
  private show(a: Vec3, b: Vec3) {
    const d = [b[0] - a[0], b[1] - a[1], b[2] - a[2]];
    const len = Math.hypot(d[0], d[1], d[2]);
    engine.setHelpers([a, b], "#ffa028");
    st().set({ toolHint: `Δx ${d[0]}  Δy ${d[1]}  Δz ${d[2]}  ·  distance ${len.toFixed(1)}  ·  span ${Math.abs(d[0]) + 1} × ${Math.abs(d[1]) + 1} × ${Math.abs(d[2]) + 1} blocks` });
  }
  down({ pick }: PointerInfo) {
    const c = this.cell(pick);
    if (!c) return;
    if (!this.a || this.b) { this.a = c; this.b = null; engine.setHelpers([c], "#ffa028"); return; }
    this.b = c;
    this.show(this.a, c);
  }
  move({ pick }: PointerInfo) {
    if (this.a && !this.b) { const c = this.cell(pick); if (c) this.show(this.a, c); }
  }
  cancel() { this.a = this.b = null; engine.setHelpers([]); }
  busy() { return !!this.a && !this.b; }
  key(e: KeyboardEvent) { if (e.key === "Escape" && this.a) { this.cancel(); return true; } return false; }
  hover({ pick }: PointerInfo) { return this.cell(pick); }
}

// ------------------------------------------------------------------ grab (G) / duplicate (Shift+D): modal move

/** Moves the selection's blocks with the mouse. X / Y / Z lock an axis (Y = up, via the mouse height in 3D).
 *  Click or Enter confirms, Esc or right click cancels. */
export class GrabTool implements ToolHandler {
  items: [number, number, number, string][] = [];
  anchor: Vec3 | null = null;
  anchorPt = new THREE.Vector3();
  off: Vec3 = [0, 0, 0];
  lock: Axis | null = null;
  constructor(public sel: Sel, public dup: boolean, public onDone: () => void) {
    const w = engine.world;
    for (let x = sel.min[0]; x <= sel.max[0]; x++)
      for (let y = sel.min[1]; y <= sel.max[1]; y++)
        for (let z = sel.min[2]; z <= sel.max[2]; z++) {
          const v = w.get(x, y, z);
          if (v) this.items.push([x, y, z, w.palette[v]]);
        }
    if (!dup) for (const [x, y, z] of this.items) w.set(x, y, z, 0); // lifted (restored before the real, undoable edit)
    this.hint();
  }
  private hint() {
    st().set({ toolHint: `${this.dup ? "Duplicate" : "Move"}: ${this.off.join(" ")}${this.lock ? `  (locked to ${this.lock.toUpperCase()})` : ""}  ·  X/Y/Z lock axis, click / Enter = done, Esc = cancel` });
  }
  private preview() {
    const w = new World();
    for (const [x, y, z, k] of this.items) w.set(x + this.off[0], y + this.off[1], z + this.off[2], w.paletteId(k));
    engine.setPreviewWorld(w);
    const s = this.sel, o = this.off;
    st().set({ selection: { min: [s.min[0] + o[0], s.min[1] + o[1], s.min[2] + o[2]], max: [s.max[0] + o[0], s.max[1] + o[1], s.max[2] + o[2]] } });
    this.hint();
  }
  move({ pick }: PointerInfo) {
    let c: Vec3 | null;
    if (pick.vp.is2D) c = pick.place;
    else c = engine.rayCell(pick.ray, "y", this.sel.min[1], this.sel.min[1]);
    if (!c) return;
    if (!this.anchor) {
      this.anchor = c;
      this.anchorPt.set(c[0] + 0.5, c[1] + 0.5, c[2] + 0.5);
      return;
    }
    let o: Vec3 = [c[0] - this.anchor[0], c[1] - this.anchor[1], c[2] - this.anchor[2]];
    if (this.lock === "y" && !pick.vp.is2D) {
      o = [0, Math.round(engine.rayAxisValue(pick.ray, this.anchorPt, "y") - this.anchorPt.y), 0];
    } else if (this.lock) {
      const i = AXI[this.lock];
      o = o.map((v, k) => (k === i ? v : 0)) as Vec3;
    }
    if (o[0] !== this.off[0] || o[1] !== this.off[1] || o[2] !== this.off[2]) { this.off = o; this.preview(); }
  }
  down() { this.confirm(); }
  confirm() {
    if (this.done) return;
    const w = engine.world;
    const pid = (k: string) => w.paletteId(k);
    if (!this.dup) for (const [x, y, z, k] of this.items) w.set(x, y, z, pid(k)); // put back, then move undoably
    const o = this.off;
    const entries: [number, number, number, number][] = [];
    if (!this.dup) for (const [x, y, z] of this.items) entries.push([x, y, z, 0]);
    for (const [x, y, z, k] of this.items) entries.push([x + o[0], y + o[1], z + o[2], pid(k)]);
    engine.editor.applyValues(this.dup ? "Duplicate" : "Move", entries);
    this.finish();
  }
  cancel() {
    if (this.done) return;
    if (!this.dup) for (const [x, y, z, k] of this.items) engine.world.set(x, y, z, engine.world.paletteId(k));
    st().set({ selection: this.sel });
    this.finish();
  }
  private done = false;
  private finish() {
    this.done = true;
    engine.setPreviewWorld(null);
    engine.request();
    if (engine.tool === this) engine.tool = null; // so activateTool() does not cancel a finished grab
    this.onDone();
  }
  key(e: KeyboardEvent) {
    const k = e.key.toLowerCase();
    if (k === "x" || k === "y" || k === "z") { this.lock = this.lock === k ? null : (k as Axis); this.anchor = null; this.hint(); return true; }
    if (e.key === "Enter") { this.confirm(); return true; }
    if (e.key === "Escape") { this.cancel(); return true; }
    return false;
  }
  hover() { return null; }
  busy() { return true; }
}

export { parseKey as _parseKey };

// ------------------------------------------------------------------ registry

export function makeTool(id: ToolId): ToolHandler {
  switch (id) {
    case "pencil": return new Pencil();
    case "line": return new LineTool();
    case "curve": return new CurveTool();
    case "shape": return new ShapeTool();
    case "polygon": return new PolygonTool();
    case "fill": return new FillTool();
    case "picker": return new PickerTool();
    case "select": return new SelectTool();
    case "extrude": return new ExtrudeTool();
    case "measure": return new MeasureTool();
  }
}

export { planeTo3D };
