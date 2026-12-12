// Block catalog: every full-cube block of the scanned modpack with its atlas cells (src-tauri/src/scanner.rs).
// Blocks the catalog does not know (imported schematics) still work: they render as a flat colour cube.

export interface BlockDef {
  key: string; // "id" or "id[props]" - unique
  id: string;
  name: string;
  props: string; // "axis=y,..." ("" = none)
  faces: number[]; // atlas cell per face: +x -x +y -y +z -z
  trans: boolean;
  color: string;
  mod: string;
  known: boolean; // false = not in the catalog (imported), rendered as colour
}

export interface Catalog {
  atlasUrl: string; // the scanned profile's atlas (blob URL) or the dev fallback
  cell: number;
  cols: number;
  size: number;
  blocks: BlockDef[];
  byKey: Map<string, BlockDef>;
  byId: Map<string, BlockDef>;
  colors: Map<string, string>; // non-cube blocks: real average colour (flat rendering)
}

export function blockKey(id: string, props: string): string {
  return props ? `${id}[${props}]` : id;
}

export function parseKey(key: string): { id: string; props: string } {
  const i = key.indexOf("[");
  if (i < 0) return { id: key, props: "" };
  return { id: key.slice(0, i), props: key.slice(i + 1, key.length - 1) };
}

let catalog: Catalog | null = null;

/** Dev/test fallback: assets in public/assets (never shipped: each user scans their own modpack). */
export async function loadCatalog(base = "/assets"): Promise<Catalog> {
  if (catalog) return catalog;
  const res = await fetch(`${base}/blocks.json`);
  if (!res.ok) throw new Error("no bundled assets");
  const js = await res.json();
  return buildCatalog(js, `${base}/atlas.png`);
}

export function buildCatalog(js: { cell: number; cols: number; size: number; blocks: any[]; x?: Record<string, string> }, atlasUrl: string): Catalog {
  const blocks: BlockDef[] = js.blocks.map((b) => ({
    key: blockKey(b.i, b.p),
    id: b.i,
    name: b.n,
    props: b.p,
    faces: b.f,
    trans: !!b.t,
    color: b.c,
    mod: b.m,
    known: true,
  }));
  const byKey = new Map(blocks.map((b) => [b.key, b] as const));
  const byId = new Map<string, BlockDef>();
  for (const b of blocks) if (!byId.has(b.id)) byId.set(b.id, b);
  catalog = { atlasUrl, cell: js.cell, cols: js.cols, size: js.size, blocks, byKey, byId, colors: new Map(Object.entries(js.x ?? {})) };
  return catalog;
}

export function getCatalog(): Catalog {
  if (!catalog) throw new Error("catalog not loaded");
  return catalog;
}

/** Resolve any block key to a renderable definition (unknown blocks get a stable colour). */
export function resolveBlock(key: string): BlockDef {
  const c = getCatalog();
  const hit = c.byKey.get(key);
  if (hit) return hit;
  const { id, props } = parseKey(key);
  const byId = c.byId.get(id);
  if (byId) return { ...byId, key, props };
  let color = c.colors.get(id);
  if (!color) {
    let h = 0;
    for (let i = 0; i < id.length; i++) h = (h * 31 + id.charCodeAt(i)) >>> 0;
    color = `hsl(${h % 360}, 35%, 55%)`;
  }
  return { key, id, props, name: id.split(":")[1] ?? id, faces: [-1, -1, -1, -1, -1, -1], trans: false, color, mod: id.split(":")[0], known: false };
}

/** Search: every word must appear in name or id; exact/prefix hits first. */
export function searchBlocks(q: string, limit = 5000): BlockDef[] {
  const c = getCatalog();
  const words = q.toLowerCase().trim().split(/\s+/).filter(Boolean);
  if (!words.length) return defaultOrder().slice(0, limit);
  const scored: [number, BlockDef][] = [];
  for (const b of c.blocks) {
    const hay = `${b.name} ${b.id}`.toLowerCase();
    let ok = true;
    for (const w of words) if (!hay.includes(w)) { ok = false; break; }
    if (!ok) continue;
    const n = b.name.toLowerCase();
    const full = words.join(" ");
    let s = 3;
    if (n === full || b.id.endsWith(":" + full.replace(/ /g, "_"))) s = 0;
    else if (n.startsWith(full)) s = 1;
    else if (b.mod === "minecraft") s = 2;
    scored.push([s * 1000 + n.length, b]);
  }
  scored.sort((a, b) => a[0] - b[0]);
  return scored.slice(0, limit).map((x) => x[1]);
}

// Browsing order without a query: the building blocks people actually use first.
const FAV = ["concrete", "planks", "stone_bricks", "terracotta", "_block", "casing", "glass", "wool", "deepslate", "brick", "quartz", "copper", "log", "stone", "andesite", "sandstone"];
const MOD_RANK: Record<string, number> = { minecraft: 0, create: 1, aeronautics: 2, createdeco: 3, simulated: 4 };
let _order: BlockDef[] | null = null;
function defaultOrder(): BlockDef[] {
  if (_order) return _order;
  const rank = (b: BlockDef) => {
    const m = MOD_RANK[b.mod] ?? 9;
    const f = FAV.findIndex((k) => b.id.includes(k));
    return m * 100 + (f < 0 ? 50 : f);
  };
  _order = [...getCatalog().blocks].sort((a, b) => rank(a) - rank(b) || a.name.localeCompare(b.name));
  return _order;
}

/** CSS for a 2D tile of one atlas cell (block picker icons). */
export function cellStyle(cell: number, px: number): Record<string, string> {
  const c = getCatalog();
  const scale = px / c.cell;
  const x = (cell % c.cols) * c.cell * scale;
  const y = Math.floor(cell / c.cols) * c.cell * scale;
  return {
    backgroundImage: `url(${c.atlasUrl})`,
    backgroundPosition: `-${x}px -${y}px`,
    backgroundSize: `${c.size * scale}px ${c.size * scale}px`,
    imageRendering: "pixelated",
  };
}
