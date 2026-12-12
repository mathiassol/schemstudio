// Project file: gzip(JSON) with the palette and every chunk's raw Uint16 data (base64). Saved in the app library.
import { gunzip, gzip } from "./nbt";
import { Chunk, World, ckey } from "./world";

export interface ProjectMeta {
  name: string;
  created: number;
  modified: number;
  view?: unknown; // camera etc. (engine state)
  extra?: Record<string, unknown>;
}

function b64(u8: Uint8Array): string {
  let s = "";
  for (let i = 0; i < u8.length; i += 0x8000) s += String.fromCharCode(...u8.subarray(i, i + 0x8000));
  return btoa(s);
}
function unb64(s: string): Uint8Array {
  const bin = atob(s);
  const u8 = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) u8[i] = bin.charCodeAt(i);
  return u8;
}

export async function saveProject(world: World, meta: ProjectMeta): Promise<Uint8Array> {
  const chunks: [number, number, number, string][] = [];
  for (const c of world.chunks.values()) {
    if (!c.count) continue;
    chunks.push([c.cx, c.cy, c.cz, b64(new Uint8Array(c.data.buffer.slice(0)))]);
  }
  const js = { format: "schem-studio", version: 1, meta, palette: world.palette, chunks };
  return gzip(new TextEncoder().encode(JSON.stringify(js)));
}

export async function loadProject(data: Uint8Array, world: World): Promise<ProjectMeta> {
  const js = JSON.parse(new TextDecoder().decode(await gunzip(data)));
  if (js.format !== "schem-studio") throw new Error("not a Schem Studio project");
  world.clear();
  world.palette = js.palette;
  world.paletteIndex = new Map(js.palette.map((k: string, i: number) => [k, i] as [string, number]));
  for (const [cx, cy, cz, s] of js.chunks as [number, number, number, string][]) {
    const c = new Chunk(cx, cy, cz);
    const u8 = unb64(s);
    c.data = new Uint16Array(u8.buffer, u8.byteOffset, u8.byteLength / 2).slice();
    for (const v of c.data) if (v) c.count++;
    world.total += c.count;
    const k = ckey(cx, cy, cz);
    world.chunks.set(k, c);
    world.dirty.add(k);
  }
  world.version++;
  return js.meta as ProjectMeta;
}
