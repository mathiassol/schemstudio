// App-level actions: documents, the library, send-to-game, import/export, selection operations.
import { toast } from "sonner";
import { parseKey } from "@/core/blocks";
import { loadProject, saveProject } from "@/core/project";
import type { Vec3 } from "@/core/raster";
import { exportSchematic, importSchematic } from "@/core/schematic";
import { VoxelSet } from "@/core/voxelset";
import { World } from "@/core/world";
import { engine } from "@/render/engine";
import { useApp } from "@/state/store";
import { GrabTool, PasteTool, clipboard, makeTool } from "@/tools/tools";
import { registerOp } from "./lastop";
import * as be from "./backend";

const st = () => useApp.getState();

function slug(s: string) {
  return s.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "") || "ship";
}

export function fileName() {
  return st().projectName.replace(/[^\w\-. ()]+/g, "_").trim() || "schematic";
}

// ------------------------------------------------------------------ documents

export function confirmDiscard(): boolean {
  return !st().dirty || window.confirm("Discard unsaved changes?");
}

export function newProject() {
  if (!confirmDiscard()) return;
  engine.world.clear();
  engine.world.palette = ["minecraft:air"];
  engine.world.paletteIndex = new Map([["minecraft:air", 0]]);
  st().set({ projectId: null, projectName: "Untitled ship", slices: { x: 0, y: 0, z: 0 }, workplane: 0 });
  engine.documentReplaced();
}

export async function save(): Promise<boolean> {
  const s = st();
  const w = engine.world;
  const id = s.projectId ?? `${slug(s.projectName)}-${Date.now().toString(36)}`;
  try {
    const bytes = await saveProject(w, { name: s.projectName, created: Date.now(), modified: Date.now() });
    const thumb = w.total ? await engine.thumbnail(320) : undefined;
    await be.saveProjectFile(id, bytes, { name: s.projectName, blocks: w.total, size: s.stats.size ?? [] }, thumb);
    s.set({ projectId: id, dirty: false });
    toast.success(`Saved "${s.projectName}"`, { description: `${w.total.toLocaleString()} blocks in your library` });
    return true;
  } catch (e) {
    toast.error("Save failed", { description: String(e) });
    return false;
  }
}

export async function open(id: string, name: string) {
  if (!confirmDiscard()) return;
  try {
    const bytes = await be.loadProjectFile(id);
    const meta = await loadProject(bytes, engine.world);
    st().set({ projectId: id, projectName: meta.name || name, libraryOpen: false });
    engine.documentReplaced();
    toast(`Opened "${meta.name || name}"`);
  } catch (e) {
    toast.error("Could not open the project", { description: String(e) });
  }
}

// ------------------------------------------------------------------ game + files

export async function sendToGame() {
  const s = st();
  if (!s.gameDir) {
    s.set({ settingsOpen: true });
    toast("Pick your game's schematics folder first");
    return;
  }
  if (!engine.world.total) { toast.error("Nothing to export yet"); return; }
  try {
    const existing = be.isTauri ? await be.listSchematics(s.gameDir) : [];
    const replaced = existing.some(([n]) => n.toLowerCase() === `${fileName()}.nbt`.toLowerCase());
    const { bytes, info } = await exportSchematic(engine.world, s.exportOpts);
    const path = await be.writeSchematic(s.gameDir, fileName(), bytes);
    toast.success(`${replaced ? "Updated" : "Sent"} "${fileName()}.nbt" in the game`, {
      description: `${info.blocks.toLocaleString()} blocks, ${info.size.join(" x ")}${s.exportOpts.glue ? ", honey glue" : ""}${info.assembler ? `, assembler at ${info.assembler.join(" ")}` : ""}. In game: Schematic Table -> upload.`,
      action: be.isTauri ? { label: "Show", onClick: () => be.reveal(path) } : undefined,
      duration: 7000,
    });
  } catch (e) {
    toast.error("Export failed", { description: String(e) });
  }
}

export async function exportAs() {
  if (!engine.world.total) { toast.error("Nothing to export yet"); return; }
  const path = await be.pickSaveFile(`${fileName()}.nbt`, [{ name: "Create schematic", extensions: ["nbt"] }]);
  if (!path) return;
  const { bytes } = await exportSchematic(engine.world, st().exportOpts);
  const p = await be.writeFile(path, bytes);
  toast.success("Exported", { description: p });
}

/** Import a .nbt schematic: into an empty model at the origin, otherwise next to the model (+x). */
export async function importNbt(path?: string, data?: Uint8Array) {
  try {
    const file = path ?? (await be.pickOpenFile([{ name: "Schematic", extensions: ["nbt"] }]));
    if (!file && !data) return;
    const bytes = data ?? (await be.readFile(file!));
    const tmp = new World();
    const n = await importSchematic(bytes, tmp);
    const b = engine.world.bounds();
    const off: Vec3 = b ? [b.max[0] + 3, b.min[1], b.min[2]] : [0, 0, 0];
    const w = engine.world;
    const entries: [number, number, number, number][] = [];
    tmp.forEach((x, y, z, v) => entries.push([x + off[0], y + off[1], z + off[2], w.paletteId(tmp.palette[v])]));
    engine.editor.applyValues("Import", entries);
    if (!b) st().set({ projectName: (file ?? "import").split(/[\\/]/).pop()!.replace(/\.nbt$/, "") });
    engine.frameAll();
    const unknown = tmp.palette.slice(1).filter((k) => !engineKnows(k)).length;
    toast.success(`Imported ${n.toLocaleString()} blocks`, { description: unknown ? `${unknown} block types are not full cubes: shown as flat colour` : undefined });
  } catch (e) {
    toast.error("Import failed", { description: String(e) });
  }
}

function engineKnows(key: string) {
  return engine.infoOf(key).faces[0] >= 0;
}

// ------------------------------------------------------------------ tools

let paste: PasteTool | null = null;

export function activateTool() {
  engine.tool?.cancel?.();
  paste = null;
  engine.tool = makeTool(st().tool);
  engine.setPreviewWorld(null);
  engine.setHelpers([]);
  const hints: Record<string, string> = {
    pencil: "Click / drag to draw. Ctrl = erase. In 3D it draws on the face you start on.",
    line: "Click start, click end. Shift = 45° snap. Turn on Chain for polylines.",
    curve: "Click points along the curve. Enter or double-click to finish.",
    shape: "2D view: drag a rectangle (depth = layers). 3D: drag the base, release, set the height, click.",
    polygon: "Click corners on the plane. Click the first corner or press Enter to close.",
    fill: "2D: fill a closed area on the slice. 3D: repaint the connected blocks.",
    picker: "Click a block to use it.",
    select: "Drag a box (3D: base, then height). Then Del, F fill, H hollow, Ctrl+C/X/V, arrows move, R rotate.",
  };
  st().set({ toolHint: hints[st().tool] ?? "" });
}

export function startPaste() {
  if (!clipboard.items.length) { toast("Clipboard is empty"); return; }
  engine.tool?.cancel?.();
  paste = new PasteTool(() => { paste = null; activateTool(); });
  engine.tool = paste;
  st().set({ toolHint: `Pasting ${clipboard.items.length} blocks: click to place (Shift = place again), Esc = stop` });
}

// ------------------------------------------------------------------ selection operations

function selCells(): { min: Vec3; max: Vec3 } | null {
  const s = st().selection;
  if (!s) { toast("Select something first (V)"); return null; }
  return s;
}

function* boxIter(min: Vec3, max: Vec3) {
  for (let x = min[0]; x <= max[0]; x++) for (let y = min[1]; y <= max[1]; y++) for (let z = min[2]; z <= max[2]; z++) yield [x, y, z] as Vec3;
}

export function selDelete() {
  const s = selCells(); if (!s) return;
  const set = new VoxelSet();
  for (const p of boxIter(s.min, s.max)) set.add(...p);
  engine.editor.apply("Delete", set, "erase", 0);
}

export function selFill(mode: "place" | "paint" | "add" = "place") {
  const s = selCells(); if (!s) return;
  const set = new VoxelSet();
  for (const p of boxIter(s.min, s.max)) set.add(...p);
  engine.editor.apply(mode === "paint" ? "Replace" : "Fill", set, mode, engine.world.paletteId(st().activeBlock));
}

/** Remove blocks that are completely enclosed (all 6 neighbours solid): leaves a 1-block shell. */
export function selHollow() {
  const s = selCells(); if (!s) return;
  const w = engine.world;
  const set = new VoxelSet();
  for (const [x, y, z] of boxIter(s.min, s.max)) {
    if (!w.get(x, y, z)) continue;
    if (w.get(x + 1, y, z) && w.get(x - 1, y, z) && w.get(x, y + 1, z) && w.get(x, y - 1, z) && w.get(x, y, z + 1) && w.get(x, y, z - 1)) set.add(x, y, z);
  }
  engine.editor.apply("Hollow", set, "erase", 0);
  toast(`Hollowed: removed ${set.size.toLocaleString()} inner blocks`);
}

export function selCopy(cut = false) {
  const s = selCells(); if (!s) return;
  const w = engine.world;
  clipboard.items = [];
  clipboard.size = [s.max[0] - s.min[0] + 1, s.max[1] - s.min[1] + 1, s.max[2] - s.min[2] + 1];
  for (const [x, y, z] of boxIter(s.min, s.max)) {
    const v = w.get(x, y, z);
    if (v) clipboard.items.push([x - s.min[0], y - s.min[1], z - s.min[2], w.palette[v]]);
  }
  if (cut) selDelete();
  toast(`${cut ? "Cut" : "Copied"} ${clipboard.items.length.toLocaleString()} blocks`);
}

const ROT_CW: Record<string, string> = { north: "east", east: "south", south: "west", west: "north" };
const FLIP_X: Record<string, string> = { east: "west", west: "east" };
const FLIP_Z: Record<string, string> = { north: "south", south: "north" };

function transformKey(key: string, fn: (k: string, v: string) => string): string {
  const { id, props } = parseKey(key);
  if (!props) return key;
  const p = props.split(",").map((kv) => { const [k, v] = kv.split("="); return `${k}=${fn(k, v)}`; });
  return `${id}[${p.join(",")}]`;
}

/** Move / rotate / flip the selection's blocks (one undo step). */
function transformSel(label: string, map: (x: number, y: number, z: number, size: Vec3) => Vec3, keyFn: ((key: string) => string) | null, newSize?: (s: Vec3) => Vec3) {
  const s = selCells(); if (!s) return;
  const w = engine.world;
  const size: Vec3 = [s.max[0] - s.min[0] + 1, s.max[1] - s.min[1] + 1, s.max[2] - s.min[2] + 1];
  const entries: [number, number, number, number][] = [];
  const moved: [number, number, number, number][] = [];
  for (const [x, y, z] of boxIter(s.min, s.max)) {
    const v = w.get(x, y, z);
    if (!v) continue;
    entries.push([x, y, z, 0]);
    const [rx, ry, rz] = map(x - s.min[0], y - s.min[1], z - s.min[2], size);
    const key = keyFn ? keyFn(w.palette[v]) : w.palette[v];
    moved.push([s.min[0] + rx, s.min[1] + ry, s.min[2] + rz, w.paletteId(key)]);
  }
  engine.editor.applyValues(label, [...entries, ...moved]);
  if (newSize) {
    const ns = newSize(size);
    st().set({ selection: { min: s.min, max: [s.min[0] + ns[0] - 1, s.min[1] + ns[1] - 1, s.min[2] + ns[2] - 1] } });
  }
}

export function selNudge(dx: number, dy: number, dz: number) {
  const s = selCells(); if (!s) return;
  transformSel("Move", (x, y, z) => [x + dx, y + dy, z + dz], null);
  st().set({ selection: { min: [s.min[0] + dx, s.min[1] + dy, s.min[2] + dz], max: [s.max[0] + dx, s.max[1] + dy, s.max[2] + dz] } });
}

export function selRotate() {
  transformSel("Rotate", (x, y, z, sz) => [sz[2] - 1 - z, y, x], (k) => transformKey(k, (p, v) => {
    if (p === "axis") return v === "x" ? "z" : v === "z" ? "x" : v;
    if (p.endsWith("facing")) return ROT_CW[v] ?? v;
    return v;
  }), (s) => [s[2], s[1], s[0]]);
}

export function selFlip(axis: "x" | "z") {
  transformSel(axis === "x" ? "Flip X" : "Flip Z",
    (x, y, z, sz) => (axis === "x" ? [sz[0] - 1 - x, y, z] : [x, y, sz[2] - 1 - z]),
    (k) => transformKey(k, (p, v) => (p.endsWith("facing") ? (axis === "x" ? FLIP_X : FLIP_Z)[v] ?? v : v)));
}

export function selAll() {
  const b = engine.world.bounds();
  if (b) st().set({ selection: { min: b.min, max: b.max } });
}

/** Symmetry centre at the middle of the selection (or the model). */
export function centerSymmetry() {
  const s = st();
  const src = s.selection ?? engine.world.bounds();
  if (!src) return;
  const c = (i: number) => (src.min[i] + src.max[i]) / 2;
  s.set({ symmetry: { ...s.symmetry, cx: c(0), cy: c(1), cz: c(2) } });
  toast(`Mirror centre: ${c(0)} ${c(1)} ${c(2)}`);
}

// ------------------------------------------------------------------ settings

/** Startup: use the saved game folder; on first run find the modpack instance (Create + Aeronautics installed).
 *  Exactly one match -> use it and say so; several or none -> open the picker. */
export async function loadSettings() {
  const s = await be.getSettings();
  if (s.schematics_dir) { st().set({ gameDir: s.schematics_dir }); return; }
  const dirs = await be.detectGameDirs();
  const full = dirs.filter((d) => d.has_create && d.has_aeronautics);
  const create = dirs.filter((d) => d.has_create);
  const pick = full.length === 1 ? full[0] : !full.length && create.length === 1 ? create[0] : null;
  if (pick) {
    await setGameDir(pick.path);
    toast.success(`Found your modpack: ${pick.label}`, { description: `Send to game writes into ${pick.path}. Change it under File → Choose game folder.`, duration: 8000 });
  } else {
    const blocks = s.assets_profile ? dirs.find((d) => d.instance === s.assets_profile) : null;
    if (blocks) { await setGameDir(blocks.path); return; }
    st().set({ settingsOpen: true });
    toast(full.length > 1 ? "Several profiles have the modpack: pick where Send to game goes" : "Pick the Minecraft profile you play the modpack in");
  }
}

export async function setGameDir(dir: string | null) {
  const s = await be.getSettings();
  await be.setSettings({ ...s, schematics_dir: dir });
  st().set({ gameDir: dir });
}

// ------------------------------------------------------------------ more 3D-software operations

let grab: GrabTool | null = null;

/** G: move the selection with the mouse. Shift+D: duplicate and move. */
export function startGrab(dup = false) {
  const s = selCells(); if (!s) return;
  engine.tool?.cancel?.();
  grab = new GrabTool(s, dup, () => { grab = null; activateTool(); });
  engine.tool = grab;
}

/** Array: repeat the selection `count` times with an offset (default: right next to it along x). */
export function selArray() {
  const s = selCells(); if (!s) return;
  const w = engine.world;
  const size: Vec3 = [s.max[0] - s.min[0] + 1, s.max[1] - s.min[1] + 1, s.max[2] - s.min[2] + 1];
  const items: [number, number, number, string][] = [];
  for (const [x, y, z] of boxIter(s.min, s.max)) { const v = w.get(x, y, z); if (v) items.push([x, y, z, w.palette[v]]); }
  const o0 = st().arrayOffset;
  const init = o0[0] || o0[1] || o0[2] ? o0 : ([size[0], 0, 0] as Vec3);
  registerOp("Array", [
    { key: "count", label: "Count", type: "int", min: 1, max: 256 },
    { key: "dx", label: "X", type: "int", min: -1024, max: 1024, group: "Offset" },
    { key: "dy", label: "Y", type: "int", min: -1024, max: 1024, group: "Offset" },
    { key: "dz", label: "Z", type: "int", min: -1024, max: 1024, group: "Offset" },
  ], { count: st().arrayCount, dx: init[0], dy: init[1], dz: init[2] }, (v) => {
    const entries: [number, number, number, number][] = [];
    for (let k = 1; k <= (v.count as number); k++)
      for (const [x, y, z, key] of items) entries.push([x + k * (v.dx as number), y + k * (v.dy as number), z + k * (v.dz as number), w.paletteId(key)]);
    engine.editor.applyValues("Array", entries);
  });
  engine.request();
}

/** Scale the selection's content (nearest block): 2x, 3x up or 1/2 down, anchored at its min corner. */
export function selScale(f: number) {
  const s = selCells(); if (!s) return;
  const w = engine.world;
  const size: Vec3 = [s.max[0] - s.min[0] + 1, s.max[1] - s.min[1] + 1, s.max[2] - s.min[2] + 1];
  const ns = size.map((v) => Math.max(1, Math.round(v * f))) as Vec3;
  const entries: [number, number, number, number][] = [];
  for (const [x, y, z] of boxIter(s.min, s.max)) entries.push([x, y, z, 0]);
  for (let x = 0; x < ns[0]; x++) for (let y = 0; y < ns[1]; y++) for (let z = 0; z < ns[2]; z++) {
    const v = w.get(s.min[0] + Math.floor(x / f), s.min[1] + Math.floor(y / f), s.min[2] + Math.floor(z / f));
    if (v) entries.push([s.min[0] + x, s.min[1] + y, s.min[2] + z, v]);
  }
  engine.editor.applyValues(`Scale ${f}x`, entries);
  st().set({ selection: { min: s.min, max: [s.min[0] + ns[0] - 1, s.min[1] + ns[1] - 1, s.min[2] + ns[2] - 1] } });
}

const ROT_X: Record<string, string> = { up: "south", south: "down", down: "north", north: "up" };
const ROT_Z: Record<string, string> = { up: "west", west: "down", down: "east", east: "up" };

/** Rotate 90 degrees around X (pitch) or Z (roll); Y uses selRotate. */
export function selRotateAxis(axis: "x" | "y" | "z") {
  if (axis === "y") return selRotate();
  if (axis === "x") {
    transformSel("Rotate X", (x, y, z, sz) => [x, sz[2] - 1 - z, y], (k) => transformKey(k, (p, v) => {
      if (p === "axis") return v === "y" ? "z" : v === "z" ? "y" : v;
      if (p.endsWith("facing")) return ROT_X[v] ?? v;
      return v;
    }), (s) => [s[0], s[2], s[1]]);
  } else {
    transformSel("Rotate Z", (x, y, z, sz) => [sz[1] - 1 - y, x, z], (k) => transformKey(k, (p, v) => {
      if (p === "axis") return v === "x" ? "y" : v === "y" ? "x" : v;
      if (p.endsWith("facing")) return ROT_Z[v] ?? v;
      return v;
    }), (s) => [s[1], s[0], s[2]]);
  }
}

/** Select linked: the bounding box of every block connected (faces) to the one under the cursor. */
export function selLinked(cell: Vec3 | null) {
  if (!cell || !engine.world.get(...cell)) { toast("Point at a block first"); return; }
  const w = engine.world;
  const seen = new VoxelSet();
  seen.add(...cell);
  const stack: Vec3[] = [cell];
  const mn: Vec3 = [...cell], mx: Vec3 = [...cell];
  while (stack.length && seen.size < 2_000_000) {
    const p = stack.pop()!;
    for (const d of [[1, 0, 0], [-1, 0, 0], [0, 1, 0], [0, -1, 0], [0, 0, 1], [0, 0, -1]]) {
      const q: Vec3 = [p[0] + d[0], p[1] + d[1], p[2] + d[2]];
      if (seen.has(...q) || !w.get(...q)) continue;
      seen.add(...q);
      stack.push(q);
      for (let i = 0; i < 3; i++) { mn[i] = Math.min(mn[i], q[i]); mx[i] = Math.max(mx[i], q[i]); }
    }
  }
  st().set({ selection: { min: mn, max: mx } });
  toast(`Selected ${seen.size.toLocaleString()} connected blocks`);
}

export function setWorkplaneAt(cell: Vec3 | null) {
  if (!cell) return;
  st().set({ workplane: cell[1] });
  toast(`Workplane y = ${cell[1]}`);
}

export function setMirrorAt(cell: Vec3 | null) {
  if (!cell) return;
  const s = st();
  s.set({ symmetry: { ...s.symmetry, cx: cell[0], cy: cell[1], cz: cell[2] } });
  toast(`Mirror centre ${cell.join(" ")}`);
}

/** Every block of one type -> the active block. */
export function replaceMaterial(key: string) {
  const w = engine.world;
  const v = w.paletteIndex.get(key);
  if (v === undefined) return;
  const nv = w.paletteId(st().activeBlock);
  const entries: [number, number, number, number][] = [];
  w.forEach((x, y, z, b) => { if (b === v) entries.push([x, y, z, nv]); });
  engine.editor.applyValues("Replace material", entries);
  toast(`Replaced ${entries.length.toLocaleString()} blocks`);
}

export function historyJump(target: number) {
  // target = desired length of the undo stack
  const ed = engine.editor;
  while (ed.undoStack.length > target && ed.undo());
  while (ed.undoStack.length < target && ed.redo());
}
