// All edits go through the Editor: one undoable transaction per tool action, live mirror symmetry,
// and the edit modes (place / add-only / erase / paint).
import { World } from "./world";
import { VoxelSet, pack, unpack } from "./voxelset";

export type EditMode = "place" | "add" | "erase" | "paint";

export interface Symmetry {
  x: boolean; // mirror across the plane x = cx (cx may be .5 = between blocks)
  z: boolean;
  y: boolean;
  cx: number;
  cy: number;
  cz: number;
}

interface Op {
  label: string;
  keys: Float64Array;
  before: Uint16Array;
  after: Uint16Array;
}

export class Editor {
  undoStack: Op[] = [];
  redoStack: Op[] = [];
  listeners = new Set<() => void>();
  private group: { label: string; map: Map<number, [number, number]> } | null = null;

  /** Merge every following apply() into one undo step until end() (a pencil stroke). */
  begin(label: string) {
    this.end();
    this.group = { label, map: new Map() };
  }

  end() {
    const g = this.group;
    this.group = null;
    if (!g || !g.map.size) return;
    const keys: number[] = [], before: number[] = [], after: number[] = [];
    for (const [k, [b, a]] of g.map) if (a !== b) { keys.push(k); before.push(b); after.push(a); }
    if (keys.length) this.push({ label: g.label, keys: Float64Array.from(keys), before: Uint16Array.from(before), after: Uint16Array.from(after) });
  }
  constructor(public world: World) {}

  onChange(cb: () => void) {
    this.listeners.add(cb);
    return () => this.listeners.delete(cb);
  }
  private emit() {
    for (const l of this.listeners) l();
  }

  /** Mirror copies of a voxel set according to the symmetry settings. */
  static mirrored(set: VoxelSet, sym: Symmetry | null): VoxelSet {
    if (!sym || (!sym.x && !sym.y && !sym.z)) return set;
    const out = new VoxelSet();
    set.forEach((x, y, z) => {
      const xs = sym.x ? [x, Math.round(2 * sym.cx - x)] : [x];
      const ys = sym.y ? [y, Math.round(2 * sym.cy - y)] : [y];
      const zs = sym.z ? [z, Math.round(2 * sym.cz - z)] : [z];
      for (const a of xs) for (const b of ys) for (const c of zs) out.add(a, b, c);
    });
    return out;
  }

  /** Apply a voxel set as one undoable action. value = palette index (ignored for erase). */
  apply(label: string, set: VoxelSet, mode: EditMode, value: number, sym: Symmetry | null = null): number {
    const pts = Editor.mirrored(set, sym);
    const w = this.world;
    const keys: number[] = [];
    const before: number[] = [];
    const after: number[] = [];
    for (const k of pts.keys) {
      const [x, y, z] = unpack(k);
      if (y < -2048 || y > 2047) continue;
      const old = w.get(x, y, z);
      let nv = old;
      if (mode === "place") nv = value;
      else if (mode === "add") nv = old === 0 ? value : old;
      else if (mode === "erase") nv = 0;
      else if (mode === "paint") nv = old !== 0 ? value : 0;
      if (nv === old) continue;
      w.set(x, y, z, nv);
      keys.push(k);
      before.push(old);
      after.push(nv);
    }
    if (keys.length) this.push({ label, keys: Float64Array.from(keys), before: Uint16Array.from(before), after: Uint16Array.from(after) });
    return keys.length;
  }

  /** Arbitrary per-voxel values (move/paste/rotate): entries of [x,y,z,value]. */
  applyValues(label: string, entries: Iterable<[number, number, number, number]>): number {
    const w = this.world;
    const seen = new Map<number, number>();
    for (const [x, y, z, v] of entries) seen.set(pack(x, y, z), v);
    const keys: number[] = [], before: number[] = [], after: number[] = [];
    for (const [k, v] of seen) {
      const [x, y, z] = unpack(k);
      const old = w.get(x, y, z);
      if (old === v) continue;
      w.set(x, y, z, v);
      keys.push(k); before.push(old); after.push(v);
    }
    if (keys.length) this.push({ label, keys: Float64Array.from(keys), before: Uint16Array.from(before), after: Uint16Array.from(after) });
    return keys.length;
  }

  private push(op: Op) {
    if (this.group) {
      const m = this.group.map;
      for (let i = 0; i < op.keys.length; i++) {
        const k = op.keys[i];
        const prev = m.get(k);
        m.set(k, [prev ? prev[0] : op.before[i], op.after[i]]);
      }
      this.emit();
      return;
    }
    this.undoStack.push(op);
    if (this.undoStack.length > 200) this.undoStack.shift();
    this.redoStack = [];
    this.emit();
  }

  private replay(op: Op, vals: Uint16Array) {
    for (let i = 0; i < op.keys.length; i++) {
      const [x, y, z] = unpack(op.keys[i]);
      this.world.set(x, y, z, vals[i]);
    }
  }

  undo(): string | null {
    const op = this.undoStack.pop();
    if (!op) return null;
    this.replay(op, op.before);
    this.redoStack.push(op);
    this.emit();
    return op.label;
  }

  redo(): string | null {
    const op = this.redoStack.pop();
    if (!op) return null;
    this.replay(op, op.after);
    this.undoStack.push(op);
    this.emit();
    return op.label;
  }

  reset() {
    this.undoStack = [];
    this.redoStack = [];
    this.emit();
  }
}
