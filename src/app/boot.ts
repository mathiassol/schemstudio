// Startup: load the block catalog of the scanned profile (Tauri) or the dev assets (browser tests).
import { buildCatalog, loadCatalog } from "@/core/blocks";
import * as be from "./backend";

export type BootResult = "ready" | "setup";

export async function bootCatalog(): Promise<BootResult> {
  if (!be.isTauri) {
    await loadCatalog();
    return "ready";
  }
  const s = await be.getSettings();
  const inst = s.assets_profile;
  if (!inst || !(await be.profileAssets(inst))) return "setup";
  const js = JSON.parse(new TextDecoder().decode(await be.readProfileAsset(inst, "blocks.json")));
  const png = await be.readProfileAsset(inst, "atlas.png");
  buildCatalog(js, URL.createObjectURL(new Blob([png as BlobPart], { type: "image/png" })));
  return "ready";
}
