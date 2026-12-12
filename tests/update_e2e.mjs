// Self-update test on an INSTALLED copy: start it, wait for the update bar, click "Update & restart", check the
// installed version afterwards. Usage: node tests/update_e2e.mjs <path to installed schem-studio.exe> <expected version>
import { chromium } from "playwright";
import { execFileSync, spawn } from "node:child_process";

const [exe, want] = process.argv.slice(2);
const ver = () => execFileSync("powershell", ["-NoProfile", "-Command", `(Get-Item '${exe}').VersionInfo.ProductVersion`]).toString().trim();
let fails = 0;
const check = (c, m) => { console.log((c ? "PASS " : "FAIL ") + m); if (!c) fails++; };
console.log("installed before:", ver());
const app = spawn(exe, [], { env: { ...process.env, WEBVIEW2_ADDITIONAL_BROWSER_ARGUMENTS: "--remote-debugging-port=9334" }, stdio: "ignore", detached: true });
let browser;
try {
  for (let i = 0; i < 60 && !browser; i++) {
    try { browser = await chromium.connectOverCDP("http://127.0.0.1:9334"); } catch { await new Promise((r) => setTimeout(r, 500)); }
  }
  const page = browser.contexts()[0].pages()[0];
  await page.waitForFunction(() => document.body.innerText.includes("is available"), null, { timeout: 60000 });
  const bar = await page.evaluate(() => document.body.innerText.split("\n").find((l) => l.includes("is available")));
  check(bar && bar.includes(want), `update bar: "${bar}"`);
  await page.screenshot({ path: "tests/shots/13-update-bar.png" });
  await page.getByRole("button", { name: "Update & restart" }).click();
  await browser.close().catch(() => {});
  browser = null;
} catch (e) {
  check(false, String(e));
}
// the app downloads the setup, quits, the setup installs (passive) and the new version starts
let v = "";
for (let i = 0; i < 120; i++) {
  await new Promise((r) => setTimeout(r, 1000));
  try { v = ver(); } catch { /* being replaced */ }
  if (v === want) break;
}
check(v === want, `installed version after the update: ${v}`);
await new Promise((r) => setTimeout(r, 5000));
const running = execFileSync("powershell", ["-NoProfile", "-Command", "(Get-Process schem-studio -ErrorAction SilentlyContinue | Select-Object -First 1).Path"]).toString().trim();
check(running.toLowerCase() === exe.toLowerCase(), `the updated app relaunched (${running || "not running"})`);
spawn("taskkill", ["/IM", "schem-studio.exe", "/F"], { stdio: "ignore" });
void app;
console.log(fails ? `UPDATE E2E: ${fails} FAIL` : "UPDATE E2E: PASS");
process.exit(fails ? 1 : 0);
