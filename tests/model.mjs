// 3D model -> blocks: a textured GLB made in the page (striped sphere + vertex-coloured box) through the converter.
import { chromium } from "playwright";
import { spawn } from "node:child_process";
import { mkdirSync } from "node:fs";

mkdirSync("tests/shots", { recursive: true });
const srv = spawn(process.execPath, ["node_modules/vite/bin/vite.js", "preview", "--port", "4177", "--strictPort", "--bypass-lock"], { stdio: "ignore" });
for (let i = 0; i < 40; i++) { try { await fetch("http://localhost:4177/"); break; } catch { await new Promise((r) => setTimeout(r, 500)); } }
let fails = 0;
const check = (c, m) => { console.log((c ? "PASS " : "FAIL ") + m); if (!c) fails++; };
const browser = await chromium.launch({ args: ["--use-angle=swiftshader", "--enable-unsafe-swiftshader", "--ignore-gpu-blocklist"] });
try {
  const page = await browser.newPage({ viewport: { width: 1600, height: 960 } });
  const errors = [];
  page.on("pageerror", (e) => errors.push(String(e)));
  await page.goto("http://localhost:4177/?test");
  await page.waitForFunction(() => window.__ss && window.__ss.mi && document.querySelector("canvas"));
  await page.waitForTimeout(800);
  const ss = (f, a) => page.evaluate(f, a);
  // build + export a GLB inside the page
  await ss(async () => {
    const { THREE, GLTFExporter, mi } = window.__ss;
    const cv = document.createElement("canvas"); cv.width = 64; cv.height = 64;
    const g = cv.getContext("2d");
    ["#d32f2f", "#1e4fd8", "#f2c94c", "#2e9e44"].forEach((c, i) => { g.fillStyle = c; g.fillRect(0, i * 16, 64, 16); });
    const tex = new THREE.CanvasTexture(cv); tex.colorSpace = THREE.SRGBColorSpace;
    const scene = new THREE.Scene();
    const sphere = new THREE.Mesh(new THREE.SphereGeometry(1, 48, 32), new THREE.MeshStandardMaterial({ map: tex }));
    scene.add(sphere);
    const boxG = new THREE.BoxGeometry(0.6, 0.6, 0.6).toNonIndexed();
    const cols = []; for (let i = 0; i < boxG.attributes.position.count; i++) cols.push(0.02, 0.02, 0.02);
    boxG.setAttribute("color", new THREE.Float32BufferAttribute(cols, 3));
    const box = new THREE.Mesh(boxG, new THREE.MeshStandardMaterial({ vertexColors: true }));
    box.position.set(1.5, 0, 0); scene.add(box);
    const buf = await new GLTFExporter().parseAsync(scene, { binary: true });
    await mi.openModel(undefined, new Uint8Array(buf), "test-model.glb");
    window.__ss.useApp.getState().set({ showExtras: false });
  });
  await page.waitForFunction(() => !window.__ss.mi.useImport.getState().busy && window.__ss.mi.useImport.getState().blocks > 0, null, { timeout: 30000 });
  let S = await ss(() => { const s = window.__ss.mi.useImport.getState(); return { dims: s.dims, blocks: s.blocks, pal: s.palette.map((e) => [e.src.map(Math.round), e.block, e.count]), size: s.size }; });
  console.log("palette:", JSON.stringify(S.pal));
  check(Math.max(...S.dims) === S.size, `voxelized at ${S.size}: ${S.dims.join("x")}, ${S.blocks} blocks`);
  check(S.pal.length <= 6, `at most 6 colours (${S.pal.length})`);
  const has = (re) => S.pal.some(([, b]) => re.test(b));
  check(has(/red/) && has(/blue/) && has(/yellow/) && has(/(green|lime)/) && has(/black/), "stripes map to red, blue, yellow, green blocks and the box to black");
  await page.waitForTimeout(500);
  await page.screenshot({ path: "tests/shots/14-model-import.png" });
  // fewer colours
  await ss(() => { window.__ss.mi.useImport.getState().patch({ colors: 2 }); return window.__ss.mi.rebuild(); });
  S = await ss(() => ({ pal: window.__ss.mi.useImport.getState().palette.map((e) => e.block) }));
  check(S.pal.length === 2, `colour slider 2 -> ${S.pal.length} blocks: ${S.pal.join(", ")}`);
  // swap
  const first = S.pal[0];
  await ss((f) => window.__ss.mi.swapBlock(f, "minecraft:gold_block"), first);
  await page.waitForFunction(() => !window.__ss.mi.useImport.getState().busy);
  const after = await ss(() => window.__ss.mi.useImport.getState().palette.map((e) => e.block));
  check(after.includes("minecraft:gold_block") && !after.includes(first), `swap ${first} -> gold block`);
  // solid + size
  await ss(() => { window.__ss.mi.useImport.getState().patch({ colors: 6, solid: true, size: 32 }); return window.__ss.mi.rebuild(); });
  const solid = await ss(() => window.__ss.mi.useImport.getState().blocks);
  await ss(() => { window.__ss.mi.useImport.getState().patch({ solid: false }); return window.__ss.mi.rebuild(); });
  const shell = await ss(() => window.__ss.mi.useImport.getState().blocks);
  check(solid > shell * 1.5, `solid fill (${solid}) > hollow shell (${shell}) at size 32`);
  // place
  await ss(() => window.__ss.mi.placeModel());
  const total = await ss(() => window.__ss.engine.world.total);
  check(total === shell, `placed ${total} blocks as one undo step`);
  await page.waitForTimeout(800);
  await page.screenshot({ path: "tests/shots/15-model-placed.png" });
  await ss(() => window.__ss.engine.editor.undo());
  check((await ss(() => window.__ss.engine.world.total)) === 0, "undo removes it");
  check(!errors.length, `no page errors ${errors.slice(0, 2).join(" | ")}`);
} finally {
  await browser.close();
  srv.kill();
}
console.log(fails ? `MODEL: ${fails} FAIL` : "MODEL: PASS");
process.exit(fails ? 1 : 0);
