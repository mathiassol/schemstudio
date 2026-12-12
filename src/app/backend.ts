// Thin layer over the Tauri backend. In a plain browser (UI tests) it falls back to localStorage/downloads.
import { invoke } from "@tauri-apps/api/core";

export const isTauri = typeof window !== "undefined" && "__TAURI_INTERNALS__" in window;

export interface ProjectInfo {
  id: string;
  name: string;
  modified: number;
  blocks: number;
  size: number[];
  bytes: number;
  has_thumb: boolean;
}

export interface GameDir {
  label: string;
  path: string; // schematics folder
  instance: string;
  exists: boolean;
  launcher: string;
  has_create: boolean;
  has_aeronautics: boolean;
  mods: number;
  mc_version?: string | null;
}

export interface ScanReport {
  blocks: number;
  textures: number;
  extra_colors: number;
  jars: number;
  vanilla: string | null;
  mod_ids: string[];
  missing_required: string[];
  missing_recommended: string[];
  mc_version: string | null;
  out_dir: string;
}

export async function scanProfile(instance: string, onProgress: (stage: string, done: number, total: number) => void): Promise<ScanReport> {
  const { listen } = await import("@tauri-apps/api/event");
  const un = await listen<{ stage: string; done: number; total: number }>("scan-progress", (e) => onProgress(e.payload.stage, e.payload.done, e.payload.total));
  try {
    return await invoke<ScanReport>("scan_profile", { instance });
  } finally {
    un();
  }
}

/** meta.json of a scanned profile (null = never scanned). */
export async function profileAssets(instance: string): Promise<Record<string, unknown> | null> {
  if (!isTauri) return null;
  return invoke<Record<string, unknown> | null>("profile_assets", { instance });
}

export async function readProfileAsset(instance: string, file: "blocks.json" | "atlas.png"): Promise<Uint8Array> {
  return new Uint8Array(await invoke<ArrayBuffer>("read_profile_asset", { instance, file }));
}

export interface Settings {
  schematics_dir: string | null;
  assets_profile?: string | null;
  ui: Record<string, unknown> | null;
}

const enc = (s: string) => encodeURIComponent(s);

export async function getSettings(): Promise<Settings> {
  if (!isTauri) return JSON.parse(localStorage.getItem("ss.settings") ?? '{"schematics_dir":null,"ui":null}');
  return invoke<Settings>("get_settings");
}

export async function setSettings(s: Settings) {
  if (!isTauri) return localStorage.setItem("ss.settings", JSON.stringify(s));
  await invoke("set_settings", { settings: s });
}

export async function detectGameDirs(): Promise<GameDir[]> {
  if (!isTauri) return [{ label: "Create Infinity (Modrinth)", path: "C:/demo/schematics", instance: "C:/demo", exists: true, launcher: "Modrinth", has_create: true, has_aeronautics: true, mods: 160 }];
  return invoke<GameDir[]>("detect_game_dirs");
}

/** A picked folder: an instance folder (-> its schematics folder) or a schematics folder itself. */
export async function resolveGameDir(path: string): Promise<GameDir> {
  if (!isTauri) return { label: "Custom", path, instance: path, exists: true, launcher: "Custom", has_create: false, has_aeronautics: false, mods: 0 };
  return invoke<GameDir>("resolve_game_dir", { path });
}

export async function writeSchematic(dir: string, name: string, bytes: Uint8Array): Promise<string> {
  if (!isTauri) { download(`${name}.nbt`, bytes); return `${dir}/${name}.nbt`; }
  return invoke<string>("write_schematic", bytes, { headers: { "x-dir": enc(dir), "x-name": enc(name) } });
}

export async function writeFile(path: string, bytes: Uint8Array): Promise<string> {
  if (!isTauri) { download(path.split(/[\\/]/).pop()!, bytes); return path; }
  return invoke<string>("write_file", bytes, { headers: { "x-path": enc(path) } });
}

export async function readFile(path: string): Promise<Uint8Array> {
  return new Uint8Array(await invoke<ArrayBuffer>("read_file", { path }));
}

export async function listProjects(): Promise<ProjectInfo[]> {
  if (!isTauri) return JSON.parse(localStorage.getItem("ss.projects") ?? "[]");
  return invoke<ProjectInfo[]>("list_projects");
}

export async function saveProjectFile(id: string, bytes: Uint8Array, meta: Partial<ProjectInfo>, thumb?: Uint8Array) {
  if (!isTauri) {
    const all = (await listProjects()).filter((p) => p.id !== id);
    all.unshift({ id, name: meta.name ?? id, modified: Date.now(), blocks: meta.blocks ?? 0, size: meta.size ?? [], bytes: bytes.length, has_thumb: false });
    localStorage.setItem("ss.projects", JSON.stringify(all));
    localStorage.setItem(`ss.p.${id}`, btoa(String.fromCharCode(...bytes)));
    return;
  }
  await invoke("save_project", bytes, { headers: { "x-id": enc(id), "x-meta": enc(JSON.stringify(meta)) } });
  if (thumb) await invoke("save_thumb", thumb, { headers: { "x-id": enc(id) } });
}

export async function loadProjectFile(id: string): Promise<Uint8Array> {
  if (!isTauri) return Uint8Array.from(atob(localStorage.getItem(`ss.p.${id}`) ?? ""), (c) => c.charCodeAt(0));
  return new Uint8Array(await invoke<ArrayBuffer>("load_project", { id }));
}

const thumbCache = new Map<string, string>();
export async function loadThumb(id: string, modified: number): Promise<string | null> {
  const k = `${id}:${modified}`;
  if (thumbCache.has(k)) return thumbCache.get(k)!;
  if (!isTauri) return null;
  try {
    const b = new Uint8Array(await invoke<ArrayBuffer>("load_thumb", { id }));
    const url = URL.createObjectURL(new Blob([b], { type: "image/png" }));
    thumbCache.set(k, url);
    return url;
  } catch {
    return null;
  }
}

export async function deleteProject(id: string) {
  if (!isTauri) {
    localStorage.setItem("ss.projects", JSON.stringify((await listProjects()).filter((p) => p.id !== id)));
    return;
  }
  await invoke("delete_project", { id });
}

export async function libraryDir(): Promise<string> {
  return isTauri ? invoke<string>("library_dir") : "browser storage";
}

export async function reveal(path: string) {
  if (!isTauri) return;
  const { revealItemInDir } = await import("@tauri-apps/plugin-opener");
  await revealItemInDir(path);
}

export async function openPath(path: string) {
  if (!isTauri) return;
  const { openPath: op } = await import("@tauri-apps/plugin-opener");
  await op(path);
}

export async function pickOpenFile(filters: { name: string; extensions: string[] }[]): Promise<string | null> {
  if (!isTauri) return null;
  const { open } = await import("@tauri-apps/plugin-dialog");
  const r = await open({ multiple: false, directory: false, filters });
  return typeof r === "string" ? r : null;
}

export async function pickSaveFile(name: string, filters: { name: string; extensions: string[] }[]): Promise<string | null> {
  if (!isTauri) return name;
  const { save } = await import("@tauri-apps/plugin-dialog");
  return (await save({ defaultPath: name, filters })) ?? null;
}

export async function pickFolder(): Promise<string | null> {
  if (!isTauri) return null;
  const { open } = await import("@tauri-apps/plugin-dialog");
  const r = await open({ directory: true, multiple: false });
  return typeof r === "string" ? r : null;
}

function download(name: string, bytes: Uint8Array) {
  const a = document.createElement("a");
  a.href = URL.createObjectURL(new Blob([bytes as BlobPart]));
  a.download = name;
  a.click();
}

export async function listSchematics(dir: string): Promise<[string, number][]> {
  if (!isTauri) return [];
  return invoke<[string, number][]>("list_schematics", { dir });
}
