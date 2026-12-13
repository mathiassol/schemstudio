// "3D model -> blocks": load a model, voxelize it at a size, reduce its colours to N, map each to the nearest block
// (swappable), preview it as a ghost, place it as one undo step.
import * as THREE from "three";
import { toast } from "sonner";
import { create } from "zustand";
import { GLTFLoader } from "three/addons/loaders/GLTFLoader.js";
import { OBJLoader } from "three/addons/loaders/OBJLoader.js";
import { MTLLoader } from "three/addons/loaders/MTLLoader.js";
import { STLLoader } from "three/addons/loaders/STLLoader.js";
import { FBXLoader } from "three/addons/loaders/FBXLoader.js";
import { getCatalog } from "@/core/blocks";
import { BlockColor, BlockSet, Lab, RGB, blockColors, blocksInSet, kmeans, labDist2, nearestBlocks, rgbToLab } from "@/core/colors";
import { VoxResult, collectParts, modelStats, voxelize } from "@/core/voxelize";
import { World } from "@/core/world";
import { engine } from "@/render/engine";
import { useApp } from "@/state/store";
import * as be from "./backend";

export interface PaletteEntry {
  src: RGB; // the cluster's average colour
  auto: string; // nearest block
  block: string; // used block (auto or the user's swap)
  count: number;
}

export interface ImportState {
  open: boolean;
  busy: boolean;
  name: string;
  tris: number;
  modelSize: [number, number, number];
  size: number;
  up: "y" | "z";
  yaw: 0 | 1 | 2 | 3;
  solid: boolean;
  colors: number;
  set: BlockSet;
  swaps: Record<string, string>; // auto block -> chosen block
  dims: [number, number, number] | null;
  blocks: number;
  palette: PaletteEntry[];
  error: string | null;
  patch: (p: Partial<ImportState>) => void;
}

export const useImport = create<ImportState>((set) => ({
  open: false, busy: false, name: "", tris: 0, modelSize: [0, 0, 0],
  size: 48, up: "y", yaw: 0, solid: false, colors: 6, set: "clean", swaps: {},
  dims: null, blocks: 0, palette: [], error: null,
  patch: (p) => set(p),
}));

let root: THREE.Object3D | null = null;
let vox: VoxResult | null = null;
let voxKey = "";
let built: World | null = null;
let assignOf: Uint16Array | null = null;
let frameNext = false;

// ------------------------------------------------------------------ loading

const ext = (n: string) => n.toLowerCase().split(".").pop() ?? "";
const dirOf = (p: string) => p.replace(/[\\/][^\\/]*$/, "");
const base = (p: string) => p.split(/[\\/]/).pop() ?? p;

/** Read sibling files (textures, .mtl, .bin) into blob URLs so the loaders can find them. */
async function siblings(dir: string, names: string[]): Promise<Map<string, string>> {
  const m = new Map<string, string>();
  for (const n of names) {
    if (!n || n.startsWith("data:") || m.has(base(n))) continue;
    try {
      const b = await be.readFile(`${dir}/${decodeURIComponent(n)}`);
      m.set(base(decodeURIComponent(n)), URL.createObjectURL(new Blob([b as BlobPart])));
    } catch { /* missing texture: material colour is used */ }
  }
  return m;
}

function managerFor(files: Map<string, string>) {
  const mgr = new THREE.LoadingManager();
  mgr.setURLModifier((url) => files.get(base(decodeURIComponent(url.split("?")[0]))) ?? url);
  return mgr;
}

export async function loadModel(name: string, bytes: Uint8Array, path?: string): Promise<THREE.Object3D> {
  const e = ext(name);
  const buf = bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength) as ArrayBuffer;
  const dir = path ? dirOf(path) : "";
  if (e === "glb" || e === "gltf") {
    let files = new Map<string, string>();
    if (e === "gltf" && path) {
      const js = JSON.parse(new TextDecoder().decode(bytes));
      files = await siblings(dir, [...(js.buffers ?? []), ...(js.images ?? [])].map((x: { uri?: string }) => x.uri ?? ""));
    }
    const g = await new GLTFLoader(managerFor(files)).parseAsync(buf, "");
    return g.scene;
  }
  if (e === "obj") {
    const text = new TextDecoder().decode(bytes);
    const loader = new OBJLoader();
    const mtlName = /^mtllib\s+(.+)$/m.exec(text)?.[1]?.trim();
    if (mtlName && path) {
      try {
        const mtlText = new TextDecoder().decode(await be.readFile(`${dir}/${mtlName}`));
        const maps = [...mtlText.matchAll(/^\s*map_Kd\s+(?:-\S+\s+\S+\s+)*(.+)$/gm)].map((m) => m[1].trim());
        const files = await siblings(dir, maps);
        const mgr = managerFor(files);
        const mats = new MTLLoader(mgr).parse(mtlText, "");
        mats.preload();
        loader.setMaterials(mats);
        await new Promise<void>((res) => { mgr.onLoad = () => res(); setTimeout(res, 4000); if (!maps.length) res(); });
      } catch { /* no .mtl: grey */ }
    }
    return loader.parse(text);
  }
  if (e === "stl") {
    const geo = new STLLoader().parse(buf);
    const mat = new THREE.MeshStandardMaterial({ color: 0xc8c8c8, vertexColors: !!geo.attributes.color });
    return new THREE.Mesh(geo, mat);
  }
  if (e === "fbx") {
    return new FBXLoader().parse(buf, dir ? dir + "/" : "");
  }
  throw new Error(`Unsupported format .${e} (use .glb, .gltf, .obj, .stl or .fbx)`);
}

export async function openModel(path?: string, bytes?: Uint8Array, name?: string) {
  try {
    if (!path && !bytes && !be.isTauri) {                    // browser: plain file input
      const f = await new Promise<File | null>((res) => {
        const i = document.createElement("input");
        i.type = "file"; i.accept = ".glb,.gltf,.obj,.stl,.fbx";
        i.onchange = () => res(i.files?.[0] ?? null);
        i.click();
      });
      if (!f) return;
      return openModel(undefined, new Uint8Array(await f.arrayBuffer()), f.name);
    }
    const p = path ?? (bytes ? undefined : await be.pickOpenFile([{ name: "3D model", extensions: ["glb", "gltf", "obj", "stl", "fbx"] }]));
    if (!p && !bytes) return;
    const nm = name ?? base(p!);
    useImport.getState().patch({ open: true, busy: true, name: nm, error: null, palette: [], dims: null, swaps: {} });
    const data = bytes ?? (await be.readFile(p!));
    root = await loadModel(nm, data, p ?? undefined);
    vox = null;
    voxKey = "";
    frameNext = true;
    const st = modelStats(collectParts(root));
    useImport.getState().patch({ tris: st.tris, modelSize: [st.size.x, st.size.y, st.size.z] });
    await rebuild();
  } catch (e) {
    useImport.getState().patch({ busy: false, error: String(e) });
    toast.error("Could not load the model", { description: String(e) });
  }
}

// ------------------------------------------------------------------ pipeline

let palCache: { set: BlockSet; list: BlockColor[] } | null = null;
function palette(set: BlockSet) {
  if (palCache?.set !== set) palCache = { set, list: blockColors(blocksInSet(getCatalog().blocks, set)) };
  return palCache.list;
}

/** Blocks sorted by how close they are to a colour (for the swap picker). */
export function alternatives(src: RGB, n = 36) {
  const all = palette("all");
  return nearestBlocks(rgbToLab(src), all, n).map((x) => x.b);
}

function origin(dims: [number, number, number]): [number, number, number] {
  const b = engine.world.bounds();
  const wp = useApp.getState().workplane;
  if (!b) return [-Math.floor(dims[0] / 2), wp, -Math.floor(dims[2] / 2)];
  return [b.max[0] + 3, b.min[1], b.min[2]];
}

let timer = 0;
export function scheduleRebuild(ms = 180) {
  clearTimeout(timer);
  timer = window.setTimeout(() => rebuild(), ms);
}

export async function rebuild() {
  if (!root) return;
  const S = useImport.getState();
  S.patch({ busy: true });
  await new Promise((r) => setTimeout(r, 16)); // let the spinner paint
  try {
    const key = `${S.size}|${S.up}|${S.yaw}|${S.solid}`;
    if (!vox || key !== voxKey) {
      vox = voxelize(collectParts(root), { size: S.size, up: S.up, yaw: S.yaw, solid: S.solid });
      voxKey = key;
    }
    // unique surface colours (quantised to 4 bits/channel) with weights -> k-means
    const uniq = new Map<number, number>();
    const voxCol = new Int32Array(vox.count);
    for (let i = 0; i < vox.count; i++) {
      if (vox.interior[i]) { voxCol[i] = -1; continue; }
      const q = ((vox.color[i * 3] >> 3) << 10) | ((vox.color[i * 3 + 1] >> 3) << 5) | (vox.color[i * 3 + 2] >> 3);
      voxCol[i] = q;
      uniq.set(q, (uniq.get(q) ?? 0) + 1);
    }
    const qs = [...uniq.keys()];
    const toRgb = (q: number): RGB => [((q >> 10) & 31) * 8 + 4, ((q >> 5) & 31) * 8 + 4, (q & 31) * 8 + 4];
    const labs: Lab[] = qs.map((q) => rgbToLab(toRgb(q)));
    const { centers, assign } = kmeans(labs, qs.map((q) => uniq.get(q)!), S.colors);
    const clusterOfQ = new Map<number, number>(qs.map((q, i) => [q, assign[i]]));
    // centre colour (rgb) of each cluster = weighted mean of its members
    const sum = centers.map(() => [0, 0, 0, 0]);
    qs.forEach((q, i) => { const c = toRgb(q), w = uniq.get(q)!, s = sum[assign[i]]; s[0] += c[0] * w; s[1] += c[1] * w; s[2] += c[2] * w; s[3] += w; });
    const pal = palette(S.set);
    let entries: PaletteEntry[] = sum.map((s) => {
      const src: RGB = s[3] ? [s[0] / s[3], s[1] / s[3], s[2] / s[3]] : [128, 128, 128];
      const auto = pal.length ? nearestBlocks(rgbToLab(src), pal, 1)[0].b.key : "minecraft:white_concrete";
      return { src, auto, block: S.swaps[auto] ?? auto, count: s[3] };
    });
    // per voxel cluster; interior -> the biggest cluster
    const big = entries.reduce((bi, e, i) => (e.count > entries[bi].count ? i : bi), 0);
    assignOf = new Uint16Array(vox.count);
    for (let i = 0; i < vox.count; i++) assignOf[i] = voxCol[i] < 0 ? big : clusterOfQ.get(voxCol[i])!;
    entries = entries.map((e, i) => ({ ...e, count: 0 + countOf(i) }));
    // build the preview world
    const w = new World();
    const o = origin(vox.dims);
    const ids = entries.map((e) => w.paletteId(e.block));
    for (let i = 0; i < vox.count; i++) w.set(o[0] + vox.pos[i * 3], o[1] + vox.pos[i * 3 + 1], o[2] + vox.pos[i * 3 + 2], ids[assignOf[i]]);
    built = w;
    engine.setPreviewWorld(w);
    if (frameNext) {                                   // a new model: look at it in every view
      frameNext = false;
      const b = w.bounds()!;
      const mn = new THREE.Vector3(...b.min), mx = new THREE.Vector3(...b.max).addScalar(1);
      for (const vp of engine.vps.values()) vp.frame(mn, mx, engine.level(vp));
      const mid = (i: number) => Math.floor((b.min[i] + b.max[i]) / 2);
      useApp.getState().set({ slices: { x: mid(0), y: mid(1), z: mid(2) } });
      engine.request();
    }
    // palette rows sorted by size, merged when two colours ended on the same block
    useImport.getState().patch({ busy: false, dims: vox.dims, blocks: vox.count, palette: entries, error: null });
  } catch (e) {
    useImport.getState().patch({ busy: false, error: String(e) });
  }
  function countOf(c: number) { let n = 0; for (let i = 0; i < assignOf!.length; i++) if (assignOf![i] === c) n++; return n; }
}

export function swapBlock(auto: string, block: string) {
  const S = useImport.getState();
  S.patch({ swaps: { ...S.swaps, [auto]: block } });
  rebuild();
}

export function placeModel() {
  if (!built || !built.total) return;
  const w = engine.world;
  const entries: [number, number, number, number][] = [];
  built.forEach((x, y, z, v) => entries.push([x, y, z, w.paletteId(built!.palette[v])]));
  engine.editor.applyValues(`Model: ${useImport.getState().name}`, entries);
  const b = built.bounds()!;
  useApp.getState().set({ selection: { min: b.min, max: b.max } });
  toast.success(`Placed ${entries.length.toLocaleString()} blocks`, { description: `${useImport.getState().palette.length} block types. It is selected: G moves it, Ctrl+Z undoes it.` });
  closeImport();
  engine.frameAll(true);
}

export function closeImport() {
  engine.setPreviewWorld(null);
  built = null;
  useImport.getState().patch({ open: false, busy: false });
}

/** distinct blocks actually used (swaps may merge colours) */
export const usedBlocks = (p: PaletteEntry[]) => new Set(p.map((e) => e.block)).size;
export { labDist2 };
