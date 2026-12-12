// World <-> Create schematic (vanilla structure .nbt, MC 1.21.1), the layout Create reads:
//   DataVersion, size [List Int], palette [{Name, Properties}], blocks [{pos [List Int], state Int}], entities [...]
// Export extras: one Simulated Honey Glue box over the whole craft, and a Physics Assembler on
// top of the craft's highest block (closest to the craft's centre), so it is always reachable and on the body.
import { parseKey } from "./blocks";
import { T, Tag, comp, doubles, gunzip, gzip, int, ints, isGzip, list, readNbt, str, writeNbt } from "./nbt";
import { World } from "./world";

export const DATA_VERSION = 3955;
export const ASSEMBLER = "simulated:physics_assembler";

export interface ExportOpts {
  glue: boolean;
  assembler: boolean;
  assemblerFacing: "north" | "east" | "south" | "west";
}

export const defaultExport: ExportOpts = { glue: true, assembler: true, assemblerFacing: "north" };

export interface ExportInfo {
  blocks: number;
  size: [number, number, number];
  assembler: [number, number, number] | null; // world position
  palette: number;
}

/** Where the physics assembler goes: on top of the highest block, nearest the craft's centre (x/z). */
export function assemblerSpot(world: World): [number, number, number] | null {
  if (!world.total) return null;
  let top = -Infinity, sx = 0, sz = 0;
  world.forEach((x, y, z) => { if (y > top) top = y; sx += x; sz += z; });
  const cx = sx / world.total, cz = sz / world.total;
  let best: [number, number, number] | null = null, bd = Infinity;
  world.forEach((x, y, z) => {
    if (y !== top) return;
    const d = (x - cx) ** 2 + (z - cz) ** 2;
    if (d < bd) { bd = d; best = [x, y + 1, z]; }
  });
  return best;
}

function propsTag(props: string): Tag | null {
  if (!props) return null;
  const o: Record<string, Tag> = {};
  for (const kv of props.split(",").sort()) {
    const [k, v] = kv.split("=");
    if (k && v !== undefined) o[k] = str(v);
  }
  return comp(o);
}

export function buildSchematic(world: World, opts: ExportOpts): { root: Tag; info: ExportInfo } {
  const entries: [number, number, number, string][] = [];
  world.forEach((x, y, z, v) => entries.push([x, y, z, world.palette[v]]));
  const asm = opts.assembler ? assemblerSpot(world) : null;
  if (asm) entries.push([asm[0], asm[1], asm[2], `${ASSEMBLER}[face=floor,facing=${opts.assemblerFacing}]`]);
  if (!entries.length) throw new Error("nothing to export: the model is empty");
  const mn = [Infinity, Infinity, Infinity], mx = [-Infinity, -Infinity, -Infinity];
  for (const e of entries) for (let i = 0; i < 3; i++) { mn[i] = Math.min(mn[i], e[i] as number); mx[i] = Math.max(mx[i], e[i] as number); }
  entries.sort((a, b) => a[1] - b[1] || a[2] - b[2] || a[0] - b[0]);
  const palIndex = new Map<string, number>();
  const palette: Tag[] = [];
  const blocks: Tag[] = [];
  for (const [x, y, z, key] of entries) {
    let si = palIndex.get(key);
    if (si === undefined) {
      si = palette.length;
      palIndex.set(key, si);
      const { id, props } = parseKey(key);
      const pt = propsTag(props);
      palette.push(comp(pt ? { Name: str(id), Properties: pt } : { Name: str(id) }));
    }
    blocks.push(comp({ pos: ints([x - mn[0], y - mn[1], z - mn[2]]), state: int(si) }));
  }
  const size: [number, number, number] = [mx[0] - mn[0] + 1, mx[1] - mn[1] + 1, mx[2] - mn[2] + 1];
  const entities: Tag[] = [];
  if (opts.glue) {
    // glue box = the whole structure; entity anchor = bottom centre of the box (HoneyGlueEntity.setPos)
    const lo = [0, 0, 0], hi = size;
    const anchor = [(lo[0] + hi[0]) / 2, lo[1], (lo[2] + hi[2]) / 2];
    entities.push(comp({
      pos: doubles(anchor),
      blockPos: ints(anchor.map(Math.floor)),
      nbt: comp({
        id: str("simulated:honey_glue"),
        Pos: doubles(anchor),
        From: doubles([lo[0] - anchor[0], lo[1] - anchor[1], lo[2] - anchor[2]]),
        To: doubles([hi[0] - anchor[0], hi[1] - anchor[1], hi[2] - anchor[2]]),
      }),
    }));
  }
  const root = comp({
    DataVersion: int(DATA_VERSION),
    size: ints(size),
    palette: list(T.Compound, palette),
    blocks: list(T.Compound, blocks),
    entities: list(T.Compound, entities),
  });
  return { root, info: { blocks: entries.length, size, assembler: asm, palette: palette.length } };
}

export async function exportSchematic(world: World, opts: ExportOpts): Promise<{ bytes: Uint8Array; info: ExportInfo }> {
  const { root, info } = buildSchematic(world, opts);
  return { bytes: await gzip(writeNbt(root)), info };
}

/** Read a structure .nbt (gzipped or raw) into a world. Glue entities are ignored. Returns the block count. */
export async function importSchematic(data: Uint8Array, world: World, offset: [number, number, number] = [0, 0, 0]): Promise<number> {
  const raw = isGzip(data) ? await gunzip(data) : data;
  const js = readNbt(raw);
  const pal: any[] = js.palette ?? js.palettes?.[0] ?? [];
  const keys = pal.map((p) => {
    const props = p.Properties ? Object.entries(p.Properties).map(([k, v]) => `${k}=${v}`).sort().join(",") : "";
    return props ? `${p.Name}[${props}]` : p.Name;
  });
  const ids = keys.map((k) => (k === "minecraft:air" || k === "minecraft:structure_void" ? 0 : world.paletteId(k)));
  let n = 0;
  for (const b of js.blocks ?? []) {
    const v = ids[b.state];
    if (!v) continue;
    world.set(b.pos[0] + offset[0], b.pos[1] + offset[1], b.pos[2] + offset[2], v);
    n++;
  }
  return n;
}
