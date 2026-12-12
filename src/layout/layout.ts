// Layout engine (Blender-style areas): a tree of splits whose leaves are areas, each showing one editor.
// Workspaces keep their own tree; everything persists in localStorage.
import { create } from "zustand";
import type { ViewKind } from "@/state/store";

export type EditorType = "viewport" | "sidebar" | "blocks" | "model" | "history" | "keys";
export interface AreaNode { t: "area"; id: string; editor: EditorType; view?: ViewKind; tab?: string }
export interface SplitNode { t: "split"; id: string; dir: "row" | "col"; sizes: number[]; children: LNode[] }
export type LNode = AreaNode | SplitNode;

export const EDITORS: { type: EditorType; label: string }[] = [
  { type: "viewport", label: "Viewport" },
  { type: "sidebar", label: "Sidebar (tabs)" },
  { type: "blocks", label: "Block Browser" },
  { type: "model", label: "Model Info" },
  { type: "history", label: "Undo History" },
  { type: "keys", label: "Keymap" },
];

let seq = 0;
const nid = (p: string) => `${p}${Date.now().toString(36)}${(seq++).toString(36)}`;
const A = (id: string, editor: EditorType, view?: ViewKind, tab?: string): AreaNode => ({ t: "area", id, editor, view, tab });
const S = (id: string, dir: "row" | "col", sizes: number[], children: LNode[]): SplitNode => ({ t: "split", id, dir, sizes, children });

export const PRESETS: Record<string, { label: string; build: () => LNode }> = {
  layout: {
    label: "Layout",
    build: () => S("lay", "row", [0.49, 0.29, 0.22], [A("lay-3d", "viewport", "persp"), S("lay-2d", "col", [0.5, 0.5], [A("lay-top", "viewport", "top"), A("lay-front", "viewport", "front")]), A("lay-side", "sidebar", undefined, "blocks")]),
  },
  quad: {
    label: "Quad",
    build: () => S("quad", "row", [0.39, 0.39, 0.22], [S("quad-l", "col", [0.5, 0.5], [A("quad-top", "viewport", "top"), A("quad-front", "viewport", "front")]), S("quad-r", "col", [0.5, 0.5], [A("quad-3d", "viewport", "persp"), A("quad-right", "viewport", "right")]), A("quad-side", "sidebar", undefined, "blocks")]),
  },
  plan: {
    label: "Plan",
    build: () => S("plan", "row", [0.52, 0.26, 0.22], [A("plan-top", "viewport", "top"), S("plan-r", "col", [0.55, 0.45], [A("plan-3d", "viewport", "persp"), A("plan-side2", "viewport", "right")]), S("plan-s", "col", [0.62, 0.38], [A("plan-blocks", "blocks"), A("plan-model", "model")])]),
  },
  model3d: {
    label: "3D",
    build: () => S("m3", "row", [0.78, 0.22], [A("m3-3d", "viewport", "persp"), A("m3-side", "sidebar", undefined, "blocks")]),
  },
};
const ORDER = ["layout", "quad", "plan", "model3d"];

interface LayoutState {
  workspace: string;
  workspaces: Record<string, LNode>;
  maximized: string | null;
  activeArea: string; // last focused area (any editor)
  activeView: string; // last focused viewport area
  order: string[];
  root: () => LNode;
  update: (fn: (root: LNode) => LNode) => void;
  setWorkspace: (w: string) => void;
  resetWorkspace: () => void;
  focus: (id: string, isView: boolean) => void;
  setArea: (id: string, patch: Partial<AreaNode>) => void;
  split: (id: string, dir: "row" | "col") => void;
  close: (id: string) => void;
  resize: (splitId: string, sizes: number[]) => void;
  toggleMax: (id: string) => void;
}

export function findArea(n: LNode, id: string): AreaNode | null {
  if (n.t === "area") return n.id === id ? n : null;
  for (const c of n.children) { const r = findArea(c, id); if (r) return r; }
  return null;
}

export function areas(n: LNode, out: AreaNode[] = []): AreaNode[] {
  if (n.t === "area") out.push(n);
  else n.children.forEach((c) => areas(c, out));
  return out;
}

/** Post-order map: children first, then the node itself, so a replacement node is never visited again. */
function mapTree(n: LNode, fn: (n: LNode) => LNode | null): LNode | null {
  if (n.t === "split") {
    const kids: LNode[] = [], sizes: number[] = [];
    n.children.forEach((c, i) => { const m = mapTree(c, fn); if (m) { kids.push(m); sizes.push(n.sizes[i]); } });
    if (!kids.length) return null;
    if (kids.length === 1) return fn(kids[0]) === null ? null : kids[0];
    const sum = sizes.reduce((x, y) => x + y, 0);
    return fn({ ...n, children: kids, sizes: sizes.map((x) => x / sum) });
  }
  return fn(n);
}

const KEY = "ss.layout.v1";
function load(): Partial<LayoutState> {
  try {
    const js = JSON.parse(localStorage.getItem(KEY) ?? "null");
    if (js && js.workspaces) return { workspace: js.workspace, workspaces: js.workspaces };
  } catch { /* fresh start */ }
  return {};
}

const initial = Object.fromEntries(ORDER.map((k) => [k, PRESETS[k].build()]));
const saved = load();

export const useLayout = create<LayoutState>((set, get) => ({
  workspace: saved.workspace && (saved.workspaces as Record<string, LNode>)?.[saved.workspace] ? saved.workspace : "layout",
  workspaces: { ...initial, ...(saved.workspaces ?? {}) },
  maximized: null,
  activeArea: "lay-3d",
  activeView: "lay-3d",
  order: ORDER,
  root: () => get().workspaces[get().workspace],
  update: (fn) => {
    const w = get().workspace;
    const next = fn(get().workspaces[w]);
    set({ workspaces: { ...get().workspaces, [w]: next } });
  },
  setWorkspace: (w) => {
    const first = areas(get().workspaces[w]).find((a) => a.editor === "viewport");
    set({ workspace: w, maximized: null, activeView: first?.id ?? get().activeView });
  },
  resetWorkspace: () => {
    const w = get().workspace;
    set({ workspaces: { ...get().workspaces, [w]: PRESETS[w]?.build() ?? PRESETS.layout.build() }, maximized: null });
  },
  focus: (id, isView) => {
    if (get().activeArea !== id || (isView && get().activeView !== id)) set({ activeArea: id, ...(isView ? { activeView: id } : {}) });
  },
  setArea: (id, patch) => get().update((r) => mapTree(r, (n) => (n.t === "area" && n.id === id ? { ...n, ...patch } : n))!),
  split: (id, dir) =>
    get().update((r) => mapTree(r, (n) => {
      if (n.t !== "area" || n.id !== id) return n;
      const copy: AreaNode = { ...n, id: nid("a") };
      return S(nid("s"), dir, [0.5, 0.5], [n, copy]);
    })!),
  close: (id) => {
    const r = get().root();
    if (areas(r).length <= 1) return;
    get().update((root) => mapTree(root, (n) => (n.t === "area" && n.id === id ? null : n))!);
    if (get().maximized === id) set({ maximized: null });
  },
  resize: (splitId, sizes) => get().update((r) => mapTree(r, (n) => (n.t === "split" && n.id === splitId ? { ...n, sizes } : n))!),
  toggleMax: (id) => set({ maximized: get().maximized === id ? null : id }),
}));

useLayout.subscribe((s) => {
  try { localStorage.setItem(KEY, JSON.stringify({ workspace: s.workspace, workspaces: s.workspaces })); } catch { /* no storage */ }
});
