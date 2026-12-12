// Headless UI test: real mouse drawing in the 2D/3D views, the layout engine, the 3D-software tools, screenshots.
//   npx vite build && node tests/ui.mjs
import { chromium } from "playwright";
import { spawn } from "node:child_process";
import { mkdirSync } from "node:fs";

const OUT = "tests/shots";
mkdirSync(OUT, { recursive: true });
const srv = spawn(process.execPath, ["node_modules/vite/bin/vite.js", "preview", "--port", "4173", "--strictPort", "--bypass-lock"], { stdio: "ignore" });
for (let i = 0; i < 40; i++) {
  try { await fetch("http://localhost:4173/"); break; } catch { await new Promise((r) => setTimeout(r, 500)); }
}
let fails = 0;
const check = (c, m) => { console.log((c ? "PASS " : "FAIL ") + m); if (!c) fails++; };
const browser = await chromium.launch({ args: ["--use-angle=swiftshader", "--enable-unsafe-swiftshader", "--ignore-gpu-blocklist"] });
try {
  const page = await browser.newPage({ viewport: { width: 1600, height: 960 }, deviceScaleFactor: 1 });
  const errors = [];
  page.on("pageerror", (e) => errors.push(String(e)));
  page.on("console", (m) => { if (m.type() === "error") errors.push(m.text()); });
  await page.goto("http://localhost:4173/?test");
  await page.waitForSelector("canvas", { timeout: 20000 });
  await page.waitForFunction(() => window.__ss);
  await page.waitForTimeout(1200);
  await page.screenshot({ path: `${OUT}/01-empty.png` });
  const ss = (f, a) => page.evaluate(f, a);
  const blocks = () => ss(() => window.__ss.engine.world.total);
  const rect = (id) => ss((s) => {
    const v = window.__ss.engine.vps.get(s);
    const r = document.querySelector("canvas").getBoundingClientRect();
    return { x: r.left + v.rect.x, y: r.top + v.rect.y, w: v.rect.w, h: v.rect.h };
  }, id);
  const drag = async (a, b, steps = 6) => { await page.mouse.move(...a); await page.mouse.down(); await page.mouse.move(...b, { steps }); await page.mouse.up(); };

  // 1) Shape tool, ellipsoid, depth 6, dragged in the TOP view
  await page.keyboard.press("u");
  await ss(() => window.__ss.useApp.getState().set({ shape: "ellipsoid", depth: 6, activeBlock: "minecraft:white_concrete" }));
  const top = await rect("lay-top");
  const cx = top.x + top.w / 2, cy = top.y + top.h / 2;
  await drag([cx - 120, cy - 50], [cx + 120, cy + 50]);
  const n1 = await blocks();
  check(n1 > 100, `shape dragged in the Top view: ${n1} blocks`);

  // 2) redo panel: change the last shape to a box, 4 high
  const hasOp = await ss(() => window.__ss.lastop.useLastOp.getState().op?.label);
  check(hasOp === "Shape", `redo panel offers the last operation (${hasOp})`);
  await page.waitForTimeout(200);
  await page.screenshot({ path: `${OUT}/02-redo-panel.png` });
  await ss(() => { window.__ss.lastop.adjust("kind", "box"); window.__ss.lastop.adjust("sy", 4); });
  const nBox = await blocks();
  check(nBox > n1, `adjust last operation: ellipsoid -> box (${n1} -> ${nBox}), one undo step`);
  const undoLen = await ss(() => window.__ss.engine.editor.undoStack.length);
  check(undoLen === 1, `still one undo step after adjusting (${undoLen})`);

  // 3) Line tool in the FRONT view: click, click
  await page.keyboard.press("l");
  await ss(() => window.__ss.useApp.getState().set({ activeBlock: "minecraft:iron_block" }));
  const fr = await rect("lay-front");
  await page.mouse.click(fr.x + fr.w / 2 - 150, fr.y + fr.h / 2 + 40);
  await page.mouse.click(fr.x + fr.w / 2 + 150, fr.y + fr.h / 2 - 60);
  const n2 = await blocks();
  check(n2 > nBox, `line drawn in the Front view: +${n2 - nBox}`);

  // 4) Extrude: drag the top face of the box up in 3D
  await page.keyboard.press("e");
  await ss(() => { const vp = window.__ss.engine.vps.get("lay-3d"); vp.yaw = 0.6; vp.pitch = 0.9; window.__ss.engine.frameAll(); });
  await page.waitForTimeout(300);
  const p3 = await rect("lay-3d");
  const n3a = await blocks();
  await drag([p3.x + p3.w / 2, p3.y + p3.h / 2], [p3.x + p3.w / 2, p3.y + p3.h / 2 - 90], 8);
  const n3 = await blocks();
  check(n3 !== n3a, `extrude a face in 3D: ${n3a} -> ${n3}`);

  // 5) select (click a block), grab with G + X lock, confirm
  await page.keyboard.press("v");
  await page.mouse.click(p3.x + p3.w / 2, p3.y + p3.h / 2);
  await ss(() => window.__ss.A.selAll());
  const selBefore = await ss(() => window.__ss.useApp.getState().selection);
  await page.mouse.move(p3.x + p3.w / 2, p3.y + p3.h / 2);
  await page.keyboard.press("g");
  await page.keyboard.press("x");
  await page.mouse.move(p3.x + p3.w / 2 + 20, p3.y + p3.h / 2, { steps: 3 });
  await page.mouse.move(p3.x + p3.w / 2 + 160, p3.y + p3.h / 2, { steps: 6 });
  await page.waitForTimeout(100);
  await page.screenshot({ path: `${OUT}/03-grab.png` });
  await page.mouse.click(p3.x + p3.w / 2 + 160, p3.y + p3.h / 2);
  const selAfter = await ss(() => window.__ss.useApp.getState().selection);
  check(selAfter && selAfter.min[0] !== selBefore.min[0] && selAfter.min[1] === selBefore.min[1] && selAfter.min[2] === selBefore.min[2], `grab (G, X lock) moved along x only: ${selBefore.min} -> ${selAfter?.min}`);
  check((await blocks()) === n3, "grab keeps the block count");
  await page.keyboard.press("Control+z");
  check((await ss(() => window.__ss.engine.editor.undoStack[window.__ss.engine.editor.undoStack.length - 1]?.label)) !== "Move", "the move is one undo step");

  // 6) array (Shift+A) on the selection
  await ss(() => window.__ss.A.selAll());
  const nb = await blocks();
  await page.keyboard.press("Shift+A");
  check((await blocks()) > nb * 2, `array x3: ${nb} -> ${await blocks()}`);
  await page.keyboard.press("Control+z");

  // 7) right-click context menu + F3 search
  await page.mouse.click(p3.x + p3.w / 2, p3.y + p3.h / 2, { button: "right" });
  await page.waitForTimeout(250);
  const cmOpen = await ss(() => !!window.__ss.useApp.getState().contextMenu);
  check(cmOpen, "right click opens the context menu");
  await page.screenshot({ path: `${OUT}/04-context-menu.png` });
  await page.keyboard.press("Escape");
  await page.keyboard.press("F3");
  await page.keyboard.type("rotate");
  await page.waitForTimeout(250);
  await page.screenshot({ path: `${OUT}/05-f3.png` });
  await page.keyboard.press("Escape");

  // 8) bigger model + layout engine: workspaces, split, resize, close
  await ss(() => {
    const { engine, raster } = window.__ss;
    const ed = engine.editor, w = engine.world;
    w.clear(); ed.reset();
    const P = (k) => w.paletteId(k);
    const opt = (o) => ({ ...raster.defaultSolid, ...o });
    ed.apply("hull", raster.solid("ellipsoid", [-30, 0, -9], [30, 16, 9], opt({ axis: "x", hollow: true })), "place", P("minecraft:white_concrete"));
    ed.apply("belly", raster.solid("box", [-22, -2, -3], [22, 0, 3], opt({})), "add", P("minecraft:gray_concrete"));
    ed.apply("bridge", raster.solid("dome", [-26, 12, -5], [-14, 18, 5], opt({ hollow: true })), "place", P("minecraft:light_blue_stained_glass"));
    ed.apply("fin", raster.solid("wedge", [20, 14, 0], [30, 24, 0], opt({ wedgeDir: 0 })), "place", P("create:brass_casing"));
    ed.apply("finL", raster.solid("wedge", [20, 6, -16], [30, 7, -8], opt({ axis: "y", wedgeDir: 0 })), "place", P("create:andesite_casing"));
    ed.apply("finR", raster.solid("wedge", [20, 6, 8], [30, 7, 16], opt({ axis: "y", wedgeDir: 0 })), "place", P("create:andesite_casing"));
    ed.apply("pods", raster.solid("cylinder", [-6, 2, -16], [6, 6, -12], opt({ axis: "x" })), "place", P("minecraft:iron_block"));
    ed.apply("pods2", raster.solid("cylinder", [-6, 2, 12], [6, 6, 16], opt({ axis: "x" })), "place", P("minecraft:iron_block"));
    ed.apply("keel", raster.thicken(raster.spline([[-34, 6, 0], [-28, -4, 0], [0, -5, 0], [28, -3, 0], [34, 4, 0]], true), 0.5), "place", P("minecraft:dark_oak_planks"));
    engine.documentReplaced();
    window.__ss.useApp.getState().set({ tool: "select", selection: { min: [-10, 0, -9], max: [10, 16, 9] } });
  });
  await page.waitForTimeout(1500);
  await page.screenshot({ path: `${OUT}/06-layout.png` });
  await ss(() => window.__ss.useLayout.getState().setWorkspace("quad"));
  await page.waitForTimeout(700);
  check((await ss(() => window.__ss.engine.visible.length)) === 4, "Quad workspace shows 4 viewports");
  await page.screenshot({ path: `${OUT}/07-quad.png` });
  await ss(() => window.__ss.useLayout.getState().setWorkspace("layout"));
  await ss(() => window.__ss.useLayout.getState().split("lay-3d", "col"));
  await page.waitForTimeout(500);
  check((await ss(() => window.__ss.engine.visible.length)) === 4, "split the 3D area: 4 viewports");
  // drag the main vertical divider
  const div = await page.locator(".cursor-col-resize").first().boundingBox();
  const before = (await rect("lay-3d")).w;
  await drag([div.x + 2, div.y + div.height / 2], [div.x - 180, div.y + div.height / 2]);
  await page.waitForTimeout(300);
  const after = (await rect("lay-3d")).w;
  check(after < before - 100, `divider drag resizes areas (${before} -> ${after})`);
  await page.screenshot({ path: `${OUT}/08-split-resized.png` });
  const areasBefore = await ss(() => window.__ss.engine.visible.length);
  await ss(() => { const L = window.__ss.useLayout.getState(); const a = JSON.stringify(L.root()); const ids = a.match(/"id":"a[^"]+"/g); L.close(ids[0].slice(6, -1)); });
  await page.waitForTimeout(400);
  check((await ss(() => window.__ss.engine.visible.length)) === areasBefore - 1, "close area");
  await ss(() => window.__ss.useLayout.getState().resetWorkspace());

  // 9) block search, save + library, send popover, settings
  await page.keyboard.press("/");
  await page.keyboard.type("casing");
  await page.waitForTimeout(400);
  await page.screenshot({ path: `${OUT}/09-search.png` });
  await page.keyboard.press("Escape");
  await ss(() => window.__ss.useApp.getState().set({ projectName: "Test airship" }));
  await page.keyboard.press("Control+s");
  await page.waitForTimeout(900);
  await page.keyboard.press("Control+o");
  await page.waitForTimeout(600);
  await page.screenshot({ path: `${OUT}/10-library.png` });
  await page.keyboard.press("Escape");
  await page.waitForTimeout(300);
  await page.locator("button.rounded-l-none").click();
  await page.waitForTimeout(400);
  await page.screenshot({ path: `${OUT}/11-send-popover.png` });
  await page.keyboard.press("Escape");
  await ss(() => window.__ss.useApp.getState().set({ settingsOpen: true }));
  await page.waitForTimeout(500);
  await page.screenshot({ path: `${OUT}/12-game-folder.png` });
  await page.keyboard.press("Escape");
  check(errors.length === 0, `no page errors ${errors.slice(0, 3).join(" | ")}`);
} finally {
  await browser.close();
  srv.kill();
}
console.log(fails ? `UI: ${fails} FAIL` : "UI: PASS");
process.exit(fails ? 1 : 0);
