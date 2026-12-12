// End-to-end test of the REAL app (Tauri + WebView2) over CDP: library save/list/thumb, send-to-game into a scratch
// folder, import of a real .nbt, delete. Usage: node tests/tauri_e2e.mjs <scratch-dir> <some.nbt>
import { chromium } from "playwright";
import { spawn } from "node:child_process";
import { existsSync, statSync, writeFileSync } from "node:fs";

const [scratch, nbtPath] = process.argv.slice(2);
const exe = "src-tauri/target/release/schem-studio.exe";
const app = spawn(exe, [], { env: { ...process.env, WEBVIEW2_ADDITIONAL_BROWSER_ARGUMENTS: "--remote-debugging-port=9333" }, stdio: "ignore" });
let fails = 0;
const check = (c, m) => { console.log((c ? "PASS " : "FAIL ") + m); if (!c) fails++; };
let browser;
try {
  for (let i = 0; i < 60 && !browser; i++) {
    try { browser = await chromium.connectOverCDP("http://127.0.0.1:9333"); } catch { await new Promise((r) => setTimeout(r, 500)); }
  }
  check(!!browser, "connected to the app's WebView2");
  const page = browser.contexts()[0].pages()[0];
  // first run: the setup screen scans a profile (the modpack) into the block catalog
  await page.waitForFunction(() => document.querySelector("canvas") || document.body.innerText.includes("Welcome to Schem Studio"), null, { timeout: 30000 });
  if (await page.evaluate(() => document.body.innerText.includes("Welcome to Schem Studio"))) {
    const row = page.locator('[data-profile][data-ok="1"]').first();
    await row.waitFor({ timeout: 30000 });
    const t0 = Date.now();
    await row.getByRole("button", { name: /Scan & use|Use blocks|Rescan/ }).click();
    await page.waitForSelector("canvas", { timeout: 120000 });
    check(true, `setup screen: scanned the modpack and opened the editor (${((Date.now() - t0) / 1000).toFixed(1)} s)`);
  }
  await page.waitForSelector("canvas", { timeout: 20000 });
  const nBlocks = await page.evaluate(() => [...document.querySelectorAll("input")].map((i) => i.placeholder).join(" ").match(/Search ([\d,]+) blocks/)?.[1]);
  check(nBlocks && Number(nBlocks.replace(/,/g, "")) > 1000, `block catalog from the scanned profile: ${nBlocks} blocks`);
  check(await page.evaluate(() => "__TAURI_INTERNALS__" in window), "running inside Tauri");
  await page.evaluate(() => { location.search = "?test"; });
  await page.waitForFunction(() => window.__ss && document.querySelector("canvas"), null, { timeout: 20000 });
  await page.waitForTimeout(1500);
  const r = await page.evaluate(async ({ scratch, nbtPath }) => {
    const { engine, raster, useApp, A } = window.__ss;
    const w = engine.world, ed = engine.editor;
    const o = { ...raster.defaultSolid };
    ed.apply("hull", raster.solid("ellipsoid", [-10, 0, -4], [10, 6, 4], { ...o, axis: "x", hollow: true }), "place", w.paletteId("minecraft:white_concrete"));
    ed.apply("deck", raster.solid("box", [-6, 3, -2], [6, 3, 2], o), "place", w.paletteId("create:andesite_casing"));
    const before = w.total;
    const s = useApp.getState();
    s.set({ projectName: "E2E test ship", gameDir: scratch });
    const saved = await A.save();
    await A.sendToGame();
    await A.importNbt(nbtPath);
    return { before, after: w.total, saved, id: useApp.getState().projectId, gameDir: useApp.getState().gameDir };
  }, { scratch, nbtPath });
  check(r.saved && r.id, `saved to the library as ${r.id}`);
  check(r.after > r.before, `imported ${nbtPath.split(/[\\/]/).pop()}: ${r.before} -> ${r.after} blocks`);
  const out = `${scratch}/E2E test ship.nbt`;
  await new Promise((res) => setTimeout(res, 800));
  check(existsSync(out) && statSync(out).size > 100, `sent to game folder: ${out}`);
  // library listing + thumbnail through the real backend
  const lib = await page.evaluate(async (id) => {
    const { invoke } = window.__TAURI_INTERNALS__;
    const list = await invoke("list_projects");
    const me = list.find((p) => p.id === id);
    const thumb = await invoke("load_thumb", { id });
    await invoke("delete_project", { id });
    const after = await invoke("list_projects");
    const u8 = new Uint8Array(thumb);
    let bin = "";
    for (const b of u8) bin += String.fromCharCode(b);
    return { found: !!me, blocks: me?.blocks, hasThumb: me?.has_thumb, thumbBytes: u8.length, b64: btoa(bin), gone: !after.some((p) => p.id === id) };
  }, r.id);
  check(lib.found && lib.blocks > 0, `library lists it (${lib.blocks} blocks)`);
  check(lib.hasThumb && lib.thumbBytes > 1000, `thumbnail saved (${lib.thumbBytes} bytes PNG)`);
  check(lib.gone, "deleted from the library");
  writeFileSync("tests/shots/11-thumb.png", Buffer.from(lib.b64, "base64"));
  await page.screenshot({ path: "tests/shots/10-real-app.png" });
} finally {
  await browser?.close().catch(() => {});
  app.kill();
  spawn("taskkill", ["/IM", "schem-studio.exe", "/F"], { stdio: "ignore" });
}
console.log(fails ? `TAURI E2E: ${fails} FAIL` : "TAURI E2E: PASS");
process.exit(fails ? 1 : 0);
