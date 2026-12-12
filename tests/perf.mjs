// Scale check: a big air base (300x300 deck + 200-long hollow hull) - edit, mesh and preview timings.
import { chromium } from "playwright";
import { spawn } from "node:child_process";

const srv = spawn(process.execPath, ["node_modules/vite/bin/vite.js", "preview", "--port", "4175", "--strictPort", "--bypass-lock"], { stdio: "ignore" });
for (let i = 0; i < 40; i++) {
  try { await fetch("http://localhost:4175/"); break; } catch { await new Promise((r) => setTimeout(r, 500)); }
}
const browser = await chromium.launch({ args: ["--use-angle=swiftshader", "--enable-unsafe-swiftshader", "--ignore-gpu-blocklist"] });
try {
  const page = await browser.newPage({ viewport: { width: 1400, height: 900 } });
  await page.goto("http://localhost:4175/?test");
  await page.waitForFunction(() => window.__ss && document.querySelector("canvas"));
  await page.waitForTimeout(800);
  const r = await page.evaluate(async () => {
    const { engine, raster } = window.__ss;
    const w = engine.world, ed = engine.editor, o = { ...raster.defaultSolid };
    const t = () => performance.now();
    let t0 = t();
    const deck = raster.solid("box", [-150, -2, -150], [149, -1, 149], o);
    ed.apply("deck", deck, "place", w.paletteId("minecraft:gray_concrete"));
    const hull = raster.solid("ellipsoid", [-100, 0, -30], [99, 59, 29], { ...o, axis: "x", hollow: true, thickness: 2 });
    ed.apply("hull", hull, "place", w.paletteId("minecraft:white_concrete"));
    const tEdit = t() - t0;
    t0 = t();
    while (w.dirty.size) await new Promise((res) => requestAnimationFrame(res));
    const tMesh = t() - t0;
    t0 = t();
    const big = raster.solid("cylinder", [-40, 60, -40], [39, 79, 39], { ...o, hollow: true });
    engine.setPreview(big, "minecraft:glass");
    const tPrev = t() - t0;
    let tris = 0;
    engine.voxels.traverse((m) => { if (m.geometry?.index) tris += m.geometry.index.count / 3; });
    t0 = t();
    ed.undo(); ed.undo();
    while (w.dirty.size) await new Promise((res) => requestAnimationFrame(res));
    const tUndo = t() - t0;
    return { blocks: deck.size + hull.size, tEdit, tMesh, tPrev, prevBlocks: big.size, tris, chunks: engine.chunkMeshes.size, tUndo };
  });
  console.log(JSON.stringify(r, null, 1));
} finally {
  await browser.close();
  srv.kill();
}
