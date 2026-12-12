// Isometric block icons drawn from the texture atlas (cached per block as data URLs).
import { useEffect, useState } from "react";
import { getCatalog, resolveBlock } from "@/core/blocks";
import { cn } from "./kit";

let atlasImg: HTMLImageElement | null = null;
let atlasReady: Promise<HTMLImageElement> | null = null;
const cache = new Map<string, string>();

function atlas(): Promise<HTMLImageElement> {
  if (!atlasReady) {
    atlasReady = new Promise((res) => {
      const i = new Image();
      i.onload = () => { atlasImg = i; res(i); };
      i.src = getCatalog().atlasUrl;
    });
  }
  return atlasReady;
}

const C30 = Math.cos(Math.PI / 6), S30 = 0.5;

export function iconUrl(key: string, size = 64): string | null {
  const ck = `${key}@${size}`;
  if (cache.has(ck)) return cache.get(ck)!;
  if (!atlasImg) return null;
  const cat = getCatalog();
  const b = resolveBlock(key);
  const cv = document.createElement("canvas");
  cv.width = cv.height = size;
  const g = cv.getContext("2d")!;
  g.imageSmoothingEnabled = false;
  const L = size * 0.47; // an isometric cube is 2L tall and 1.73L wide: height decides
  const ox = size / 2, oy = (size - 2 * L) / 2; // screen of world (0,1,0): the top corner
  const P = (x: number, y: number, z: number): [number, number] => [ox + (x - z) * C30 * L, oy + (x + z) * S30 * L + (1 - y) * L];
  const cs = cat.cell;
  const face = (cell: number, o: [number, number], eu: [number, number], ev: [number, number], shade: number) => {
    g.save();
    g.setTransform(eu[0] / cs, eu[1] / cs, ev[0] / cs, ev[1] / cs, o[0], o[1]);
    if (cell >= 0 && b.known) {
      g.drawImage(atlasImg!, (cell % cat.cols) * cs, Math.floor(cell / cat.cols) * cs, cs, cs, 0, 0, cs, cs);
    } else {
      g.fillStyle = b.color;
      g.fillRect(0, 0, cs, cs);
    }
    if (shade < 1) {
      g.globalCompositeOperation = "source-atop";
      g.fillStyle = `rgba(0,0,0,${1 - shade})`;
      g.fillRect(0, 0, cs, cs);
    }
    g.restore();
  };
  const sub = (a: [number, number], c: [number, number]): [number, number] => [a[0] - c[0], a[1] - c[1]];
  // top (+y): u along +x, v along +z
  const t0 = P(0, 1, 0);
  face(b.faces[2], t0, sub(P(1, 1, 0), t0), sub(P(0, 1, 1), t0), 1);
  // left visible face (+z, south): u along +x, v down
  const l0 = P(0, 1, 1);
  face(b.faces[4], l0, sub(P(1, 1, 1), l0), sub(P(0, 0, 1), l0), 0.78);
  // right visible face (+x, east): u along -z, v down
  const r0 = P(1, 1, 1);
  face(b.faces[0], r0, sub(P(1, 1, 0), r0), sub(P(1, 0, 1), r0), 0.6);
  const url = cv.toDataURL();
  cache.set(ck, url);
  return url;
}

export function BlockIcon({ blockKey, size = 40, className }: { blockKey: string; size?: number; className?: string }) {
  const [url, setUrl] = useState<string | null>(() => iconUrl(blockKey, 64));
  useEffect(() => {
    let alive = true;
    const u = iconUrl(blockKey, 64);
    if (u) setUrl(u);
    else atlas().then(() => alive && setUrl(iconUrl(blockKey, 64)));
    return () => { alive = false; };
  }, [blockKey]);
  return url ? (
    <img src={url} width={size} height={size} draggable={false} className={cn("pixel shrink-0", className)} />
  ) : (
    <div style={{ width: size, height: size }} className={cn("shrink-0 rounded bg-raised", className)} />
  );
}

export function preloadIcons() {
  return atlas();
}
