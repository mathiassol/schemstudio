// Colour science for the model converter: sRGB <-> CIELAB, k-means palette reduction, nearest block by colour.
import type { BlockDef } from "./blocks";

export type RGB = [number, number, number]; // 0..255 sRGB
export type Lab = [number, number, number];

const lin = (c: number) => { c /= 255; return c <= 0.04045 ? c / 12.92 : Math.pow((c + 0.055) / 1.055, 2.4); };
const f = (t: number) => (t > 216 / 24389 ? Math.cbrt(t) : (24389 / 27 * t + 16) / 116);

export function rgbToLab([r8, g8, b8]: RGB): Lab {
  const r = lin(r8), g = lin(g8), b = lin(b8);
  const x = (0.4124 * r + 0.3576 * g + 0.1805 * b) / 0.95047;
  const y = 0.2126 * r + 0.7152 * g + 0.0722 * b;
  const z = (0.0193 * r + 0.1192 * g + 0.9505 * b) / 1.08883;
  const fx = f(x), fy = f(y), fz = f(z);
  return [116 * fy - 16, 500 * (fx - fy), 200 * (fy - fz)];
}

export const labDist2 = (a: Lab, b: Lab) => (a[0] - b[0]) ** 2 + (a[1] - b[1]) ** 2 + (a[2] - b[2]) ** 2;

export function hexToRgb(h: string): RGB {
  const m = /^#?([0-9a-f]{2})([0-9a-f]{2})([0-9a-f]{2})/i.exec(h);
  return m ? [parseInt(m[1], 16), parseInt(m[2], 16), parseInt(m[3], 16)] : [128, 128, 128];
}

export const rgbHex = (c: RGB) => "#" + c.map((v) => Math.max(0, Math.min(255, Math.round(v))).toString(16).padStart(2, "0")).join("");

/** Weighted k-means in Lab (k-means++ start). Returns centres and the cluster of each input colour. */
export function kmeans(cols: Lab[], weights: number[], k: number, iters = 14): { centers: Lab[]; assign: Uint16Array } {
  const n = cols.length;
  const assign = new Uint16Array(n);
  if (!n) return { centers: [], assign };
  k = Math.max(1, Math.min(k, n));
  // deterministic k-means++: start at the heaviest colour, then always take the farthest (weighted) colour
  const centers: Lab[] = [];
  let best = 0;
  for (let i = 1; i < n; i++) if (weights[i] > weights[best]) best = i;
  centers.push([...cols[best]] as Lab);
  const d = new Float64Array(n).fill(Infinity);
  while (centers.length < k) {
    const c = centers[centers.length - 1];
    let far = -1, farV = -1;
    for (let i = 0; i < n; i++) {
      d[i] = Math.min(d[i], labDist2(cols[i], c));
      const v = d[i] * Math.sqrt(weights[i]);
      if (v > farV) { farV = v; far = i; }
    }
    if (farV <= 0) break;
    centers.push([...cols[far]] as Lab);
  }
  for (let it = 0; it < iters; it++) {
    for (let i = 0; i < n; i++) {
      let bi = 0, bd = Infinity;
      for (let j = 0; j < centers.length; j++) { const dd = labDist2(cols[i], centers[j]); if (dd < bd) { bd = dd; bi = j; } }
      assign[i] = bi;
    }
    const acc = centers.map(() => [0, 0, 0, 0]);
    for (let i = 0; i < n; i++) { const a = acc[assign[i]], w = weights[i]; a[0] += cols[i][0] * w; a[1] += cols[i][1] * w; a[2] += cols[i][2] * w; a[3] += w; }
    for (let j = 0; j < centers.length; j++) if (acc[j][3] > 0) centers[j] = [acc[j][0] / acc[j][3], acc[j][1] / acc[j][3], acc[j][2] / acc[j][3]];
  }
  return { centers, assign };
}

// ------------------------------------------------------------------ which blocks may be used

export type BlockSet = "clean" | "minecraft" | "all";

const EXCLUDE = ["ore", "glass", "leaves", "spawner", "command", "structure", "jigsaw", "infested", "budding", "sculk", "shulker", "barrier",
  "lamp", "tnt", "slime", "honey", "sponge", "magma", "jack_o", "pumpkin", "melon", "hay", "target", "observer", "dispenser", "dropper",
  "furnace", "crafting", "beehive", "bookshelf", "note_block", "jukebox", "redstone", "creative", "reinforced", "frosted", "ice", "snow",
  "powder", "suspicious", "trial", "vault", "crafter", "debug", "test_", "mushroom_stem", "brown_mushroom", "red_mushroom", "end_portal", "respawn",
  "coral", "bamboo", "dried_kelp", "moss", "nylium", "wart", "shroomlight", "froglight", "glowstone", "sea_lantern", "beacon", "conduit", "lodestone"];
// "Clean": the classic building palette - concrete, wool, terracotta, planks and the stone families
const CLEAN = ["concrete", "terracotta", "wool", "planks", "bricks", "stone", "quartz_block", "smooth_quartz", "sandstone", "deepslate",
  "blackstone", "andesite", "diorite", "granite", "tuff", "calcite"];

export function blocksInSet(all: BlockDef[], set: BlockSet): BlockDef[] {
  return all.filter((b) => {
    if (b.trans || !b.known) return false;
    const id = b.id.split(":")[1] ?? b.id;
    if (EXCLUDE.some((w) => id.includes(w))) return false;
    if (set === "all") return true;
    if (b.mod !== "minecraft") return false;
    if (set === "minecraft") return true;
    return CLEAN.some((w) => id.includes(w)) && !id.includes("chiseled") && !id.includes("glazed");
  });
}

export interface BlockColor { b: BlockDef; lab: Lab }

export function blockColors(blocks: BlockDef[]): BlockColor[] {
  return blocks.map((b) => ({ b, lab: rgbToLab(hexToRgb(b.color)) }));
}

export function nearestBlocks(lab: Lab, list: BlockColor[], n = 1): BlockColor[] {
  return [...list].sort((a, b) => labDist2(a.lab, lab) - labDist2(b.lab, lab)).slice(0, n);
}
