// Close-up render check (texture seams / AO): node tests/closeup.mjs
import { chromium } from "playwright";
import { spawn } from "node:child_process";

const srv = spawn(process.execPath, ["node_modules/vite/bin/vite.js", "preview", "--port", "4174", "--strictPort", "--bypass-lock"], { stdio: "ignore" });
for (let i = 0; i < 40; i++) {
  try { await fetch("http://localhost:4174/"); break; } catch { await new Promise((r) => setTimeout(r, 500)); }
}
const browser = await chromium.launch({ args: ["--use-angle=swiftshader", "--enable-unsafe-swiftshader", "--ignore-gpu-blocklist"] });
try {
  const page = await browser.newPage({ viewport: { width: 1400, height: 900 } });
  await page.goto("http://localhost:4174/?test");
  await page.waitForFunction(() => window.__ss && document.querySelector("canvas"));
  await page.waitForTimeout(800);
  await page.evaluate(() => {
    const { engine, raster, useApp } = window.__ss;
    const w = engine.world, ed = engine.editor;
    const o = { ...raster.defaultSolid };
    ed.apply("a", raster.solid("ellipsoid", [-12, 0, -6], [12, 10, 6], { ...o, axis: "x" }), "place", w.paletteId("minecraft:white_concrete"));
    ed.apply("b", raster.solid("box", [-12, -1, -9], [12, -1, 9], o), "place", w.paletteId("create:andesite_casing"));
    ed.apply("c", raster.solid("box", [4, 4, 4], [10, 9, 8], o), "place", w.paletteId("minecraft:oak_planks"));
    useApp.getState().set({ layout: "single", activeSlot: 0, showExtras: false });
    engine.documentReplaced();
    const vp = engine.viewports[0];
    vp.target.set(4, 4, 6); vp.dist = 22; vp.yaw = 0.7; vp.pitch = 0.45;
    engine.request();
  });
  await page.waitForTimeout(1500);
  await page.screenshot({ path: "tests/shots/09-closeup.png" });
} finally {
  await browser.close();
  srv.kill();
}
