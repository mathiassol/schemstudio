// Schem Studio backend: the project library (app data dir), settings, game schematic folders, binary file I/O.
// Binary payloads (projects, thumbnails, .nbt) travel as raw IPC bodies with metadata in headers.
mod scanner;

use serde::{Deserialize, Serialize};
use std::fs;
use std::path::{Path, PathBuf};
use std::time::UNIX_EPOCH;
use tauri::ipc::{InvokeBody, Request, Response};
use tauri::{AppHandle, Emitter, Manager};

type R<T> = Result<T, String>;

fn err<E: std::fmt::Display>(e: E) -> String {
    e.to_string()
}

fn header(req: &Request<'_>, name: &str) -> R<String> {
    let v = req
        .headers()
        .get(name)
        .ok_or_else(|| format!("missing header {name}"))?
        .to_str()
        .map_err(err)?;
    Ok(urlencoding::decode(v).map_err(err)?.into_owned())
}

fn body<'a>(req: &'a Request<'_>) -> R<&'a [u8]> {
    match req.body() {
        InvokeBody::Raw(b) => Ok(b.as_slice()),
        _ => Err("expected a raw binary body".into()),
    }
}

fn safe_name(s: &str) -> String {
    let t: String = s
        .chars()
        .map(|c| if c.is_alphanumeric() || "-_ .()".contains(c) { c } else { '_' })
        .collect();
    let t = t.trim().trim_matches('.').to_string();
    if t.is_empty() { "untitled".into() } else { t }
}

fn projects_dir(app: &AppHandle) -> R<PathBuf> {
    let d = app.path().app_data_dir().map_err(err)?.join("projects");
    fs::create_dir_all(&d).map_err(err)?;
    Ok(d)
}

fn settings_path(app: &AppHandle) -> R<PathBuf> {
    let d = app.path().app_config_dir().map_err(err)?;
    fs::create_dir_all(&d).map_err(err)?;
    Ok(d.join("settings.json"))
}

fn mtime_ms(p: &Path) -> u64 {
    fs::metadata(p)
        .and_then(|m| m.modified())
        .ok()
        .and_then(|t| t.duration_since(UNIX_EPOCH).ok())
        .map(|d| d.as_millis() as u64)
        .unwrap_or(0)
}

// ------------------------------------------------------------------ settings

#[derive(Serialize, Deserialize, Default, Clone)]
#[serde(default)]
struct Settings {
    schematics_dir: Option<String>,
    assets_profile: Option<String>, // instance folder whose scanned blocks/textures the app uses
    ui: serde_json::Value,
}

#[tauri::command]
fn get_settings(app: AppHandle) -> R<Settings> {
    let p = settings_path(&app)?;
    if !p.exists() {
        return Ok(Settings::default());
    }
    Ok(serde_json::from_str(&fs::read_to_string(p).map_err(err)?).unwrap_or_default())
}

#[tauri::command]
fn set_settings(app: AppHandle, settings: Settings) -> R<()> {
    fs::write(settings_path(&app)?, serde_json::to_string_pretty(&settings).map_err(err)?).map_err(err)
}

// ------------------------------------------------------------------ game folders

#[derive(Serialize, Clone)]
struct GameDir {
    label: String,
    path: String, // the schematics folder
    instance: String,
    exists: bool,
    launcher: String,
    has_create: bool,
    has_aeronautics: bool,
    mods: usize,
    mc_version: Option<String>,
}

/// Look at an instance's mods folder: is the Create mod (and Create Aeronautics) installed?
fn mod_info(instance: &Path) -> (bool, bool, usize) {
    let mut create = false;
    let mut aero = false;
    let mut n = 0;
    if let Ok(rd) = fs::read_dir(instance.join("mods")) {
        for e in rd.flatten() {
            let f = e.file_name().to_string_lossy().to_lowercase();
            if !(f.ends_with(".jar") || f.ends_with(".jar.disabled")) {
                continue;
            }
            n += 1;
            if f.starts_with("create-") || f.starts_with("create_1") || f == "create.jar" {
                create = true;
            }
            if f.contains("aeronautics") {
                aero = true;
            }
        }
    }
    (create, aero, n)
}

fn game_dir(label: String, instance: PathBuf, launcher: &str) -> GameDir {
    let sch = instance.join("schematics");
    let (has_create, has_aeronautics, mods) = mod_info(&instance);
    GameDir {
        label,
        exists: sch.exists(),
        path: sch.to_string_lossy().into_owned(),
        instance: instance.to_string_lossy().into_owned(),
        launcher: launcher.into(),
        has_create,
        has_aeronautics,
        mods,
        mc_version: scanner::mc_version(&instance),
    }
}

fn push_instances(out: &mut Vec<GameDir>, root: PathBuf, launcher: &str, sub: &str) {
    if let Ok(rd) = fs::read_dir(&root) {
        for e in rd.flatten() {
            let inst = e.path();
            if !inst.is_dir() {
                continue;
            }
            let game = if sub.is_empty() { inst.clone() } else { inst.join(sub) };
            if !game.exists() {
                continue;
            }
            out.push(game_dir(format!("{} ({launcher})", e.file_name().to_string_lossy()), game, launcher));
        }
    }
}

/// Every Minecraft instance we can find, on Windows, macOS and Linux, for the common launchers.
#[tauri::command]
fn detect_game_dirs() -> Vec<GameDir> {
    let mut out = Vec::new();
    let env = |k: &str| std::env::var(k).ok().map(PathBuf::from);
    let home = env("USERPROFILE").or_else(|| env("HOME"));
    let appdata = env("APPDATA");
    let local = env("LOCALAPPDATA");
    // per-OS "application data" roots
    let mut roots: Vec<PathBuf> = Vec::new();
    if let Some(a) = &appdata { roots.push(a.clone()); }
    if let Some(h) = &home {
        roots.push(h.join("Library").join("Application Support")); // macOS
        roots.push(h.join(".local").join("share")); // Linux
        roots.push(h.join(".var").join("app").join("com.modrinth.ModrinthApp").join("data")); // Linux flatpak
    }
    for r in &roots {
        push_instances(&mut out, r.join("ModrinthApp").join("profiles"), "Modrinth", "");
        push_instances(&mut out, r.join("com.modrinth.theseus").join("profiles"), "Modrinth", "");
        push_instances(&mut out, r.join("PrismLauncher").join("instances"), "Prism", ".minecraft");
        push_instances(&mut out, r.join("PolyMC").join("instances"), "PolyMC", ".minecraft");
        push_instances(&mut out, r.join("ATLauncher").join("instances"), "ATLauncher", "");
        push_instances(&mut out, r.join("gdlauncher_carbon").join("data").join("instances"), "GDLauncher", "instance");
        push_instances(&mut out, r.join(".technic").join("modpacks"), "Technic", "");
    }
    if let Some(l) = &local {
        push_instances(&mut out, l.join(".ftba").join("instances"), "FTB App", "");
    }
    if let Some(h) = &home {
        push_instances(&mut out, h.join("curseforge").join("minecraft").join("Instances"), "CurseForge", "");
        push_instances(&mut out, h.join("Documents").join("Curseforge").join("Minecraft").join("Instances"), "CurseForge", "");
        push_instances(&mut out, h.join(".ftba").join("instances"), "FTB App", "");
    }
    // vanilla launcher
    let mut vanilla = Vec::new();
    if let Some(a) = &appdata { vanilla.push(a.join(".minecraft")); }
    if let Some(h) = &home {
        vanilla.push(h.join("Library").join("Application Support").join("minecraft"));
        vanilla.push(h.join(".minecraft"));
    }
    for v in vanilla {
        if v.join("versions").exists() {
            out.push(game_dir("Minecraft (vanilla launcher)".into(), v, "Vanilla"));
        }
    }
    let mut seen = std::collections::HashSet::new();
    out.retain(|d| seen.insert(d.path.clone()));
    // the modpack's instances first: Create + Aeronautics, then Create, then the rest
    out.sort_by(|a, b| {
        let score = |d: &GameDir| (d.has_create as u8) * 2 + (d.has_aeronautics as u8);
        score(b).cmp(&score(a)).then(b.exists.cmp(&a.exists)).then(a.label.cmp(&b.label))
    });
    out
}

/// The user picked a folder: accept an instance folder (-> its schematics) or a schematics folder itself.
#[tauri::command]
fn resolve_game_dir(path: String) -> GameDir {
    let p = PathBuf::from(&path);
    let name = p.file_name().map(|n| n.to_string_lossy().to_lowercase()).unwrap_or_default();
    let instance = if name == "schematics" {
        p.parent().map(|x| x.to_path_buf()).unwrap_or(p.clone())
    } else if p.join(".minecraft").join("mods").exists() {
        p.join(".minecraft")
    } else {
        p.clone()
    };
    let label = instance.file_name().map(|n| n.to_string_lossy().into_owned()).unwrap_or_else(|| path.clone());
    if name != "schematics" && !instance.join("mods").exists() && !instance.join("saves").exists() && !instance.join("options.txt").exists() {
        // not recognisably an instance: use the folder as-is
        let (c, a, n) = mod_info(&p);
        return GameDir { label, exists: p.exists(), path: path.clone(), instance: path, launcher: "Custom".into(), has_create: c, has_aeronautics: a, mods: n, mc_version: None };
    }
    game_dir(label, instance, "Custom")
}

/// Write a schematic into a folder (created if missing). Headers: x-dir, x-name (without .nbt). Returns the path.
#[tauri::command]
fn write_schematic(request: Request<'_>) -> R<String> {
    let dir = PathBuf::from(header(&request, "x-dir")?);
    let name = safe_name(&header(&request, "x-name")?);
    fs::create_dir_all(&dir).map_err(err)?;
    let path = dir.join(format!("{name}.nbt"));
    fs::write(&path, body(&request)?).map_err(err)?;
    Ok(path.to_string_lossy().into_owned())
}

/// Write any file (save dialogs). Header: x-path.
#[tauri::command]
fn write_file(request: Request<'_>) -> R<String> {
    let path = PathBuf::from(header(&request, "x-path")?);
    if let Some(p) = path.parent() {
        fs::create_dir_all(p).map_err(err)?;
    }
    fs::write(&path, body(&request)?).map_err(err)?;
    Ok(path.to_string_lossy().into_owned())
}

#[tauri::command]
fn read_file(path: String) -> R<Response> {
    Ok(Response::new(fs::read(path).map_err(err)?))
}

#[tauri::command]
fn list_schematics(dir: String) -> Vec<(String, u64)> {
    let mut v: Vec<(String, u64)> = fs::read_dir(&dir)
        .map(|rd| {
            rd.flatten()
                .filter(|e| e.path().extension().map(|x| x == "nbt").unwrap_or(false))
                .map(|e| (e.file_name().to_string_lossy().into_owned(), mtime_ms(&e.path())))
                .collect()
        })
        .unwrap_or_default();
    v.sort_by(|a, b| b.1.cmp(&a.1));
    v
}

// ------------------------------------------------------------------ project library

#[derive(Serialize, Deserialize, Default, Clone)]
#[serde(default)]
struct ProjectInfo {
    id: String,
    name: String,
    modified: u64,
    blocks: u64,
    size: Vec<i64>,
    bytes: u64,
    has_thumb: bool,
}

#[tauri::command]
fn library_dir(app: AppHandle) -> R<String> {
    Ok(projects_dir(&app)?.to_string_lossy().into_owned())
}

#[tauri::command]
fn list_projects(app: AppHandle) -> R<Vec<ProjectInfo>> {
    let d = projects_dir(&app)?;
    let mut out = Vec::new();
    for e in fs::read_dir(&d).map_err(err)?.flatten() {
        let p = e.path();
        if p.extension().map(|x| x != "ssp").unwrap_or(true) {
            continue;
        }
        let id = p.file_stem().unwrap().to_string_lossy().into_owned();
        let mut info: ProjectInfo = fs::read_to_string(d.join(format!("{id}.meta.json")))
            .ok()
            .and_then(|s| serde_json::from_str(&s).ok())
            .unwrap_or_default();
        info.id = id.clone();
        if info.name.is_empty() {
            info.name = id.clone();
        }
        info.modified = mtime_ms(&p);
        info.bytes = fs::metadata(&p).map(|m| m.len()).unwrap_or(0);
        info.has_thumb = d.join(format!("{id}.png")).exists();
        out.push(info);
    }
    out.sort_by(|a, b| b.modified.cmp(&a.modified));
    Ok(out)
}

/// Raw body = project bytes. Headers: x-id, x-meta (url-encoded JSON of ProjectInfo fields).
#[tauri::command]
fn save_project(app: AppHandle, request: Request<'_>) -> R<()> {
    let d = projects_dir(&app)?;
    let id = safe_name(&header(&request, "x-id")?);
    let tmp = d.join(format!("{id}.ssp.tmp"));
    fs::write(&tmp, body(&request)?).map_err(err)?;
    fs::rename(&tmp, d.join(format!("{id}.ssp"))).map_err(err)?;
    if let Ok(meta) = header(&request, "x-meta") {
        fs::write(d.join(format!("{id}.meta.json")), meta).map_err(err)?;
    }
    Ok(())
}

#[tauri::command]
fn save_thumb(app: AppHandle, request: Request<'_>) -> R<()> {
    let id = safe_name(&header(&request, "x-id")?);
    fs::write(projects_dir(&app)?.join(format!("{id}.png")), body(&request)?).map_err(err)
}

#[tauri::command]
fn load_project(app: AppHandle, id: String) -> R<Response> {
    Ok(Response::new(fs::read(projects_dir(&app)?.join(format!("{}.ssp", safe_name(&id)))).map_err(err)?))
}

#[tauri::command]
fn load_thumb(app: AppHandle, id: String) -> R<Response> {
    Ok(Response::new(fs::read(projects_dir(&app)?.join(format!("{}.png", safe_name(&id)))).map_err(err)?))
}

#[tauri::command]
fn delete_project(app: AppHandle, id: String) -> R<()> {
    let d = projects_dir(&app)?;
    let id = safe_name(&id);
    for ext in ["ssp", "meta.json", "png"] {
        let p = d.join(format!("{id}.{ext}"));
        if p.exists() {
            fs::remove_file(p).map_err(err)?;
        }
    }
    Ok(())
}

// ------------------------------------------------------------------ per-profile block assets (scanner)

fn profile_assets_dir(app: &AppHandle, instance: &str) -> R<PathBuf> {
    use std::hash::{Hash, Hasher};
    let mut h = std::collections::hash_map::DefaultHasher::new();
    instance.trim_end_matches(['/', '\\']).to_lowercase().hash(&mut h);
    let name = PathBuf::from(instance).file_name().map(|n| safe_name(&n.to_string_lossy())).unwrap_or_default();
    Ok(app.path().app_data_dir().map_err(err)?.join("profiles").join(format!("{}-{:016x}", name, h.finish())))
}

#[derive(Serialize, Clone)]
struct ScanProgress {
    stage: String,
    done: usize,
    total: usize,
}

/// Scan a profile's mods + Minecraft jar into a block catalog + atlas (blocking work on a worker thread).
#[tauri::command]
async fn scan_profile(app: AppHandle, instance: String) -> R<scanner::ScanReport> {
    let out = profile_assets_dir(&app, &instance)?;
    let app2 = app.clone();
    tauri::async_runtime::spawn_blocking(move || {
        let emit = |stage: &str, done: usize, total: usize| {
            let _ = app2.emit("scan-progress", ScanProgress { stage: stage.into(), done, total });
        };
        scanner::scan(Path::new(&instance), &out, &emit)
    })
    .await
    .map_err(err)?
}

/// meta.json of a scanned profile, or null if it was never scanned.
#[tauri::command]
fn profile_assets(app: AppHandle, instance: String) -> R<Option<serde_json::Value>> {
    let d = profile_assets_dir(&app, &instance)?;
    if !d.join("blocks.json").exists() || !d.join("atlas.png").exists() {
        return Ok(None);
    }
    Ok(fs::read_to_string(d.join("meta.json")).ok().and_then(|s| serde_json::from_str(&s).ok()).or(Some(serde_json::json!({}))))
}

#[tauri::command]
fn read_profile_asset(app: AppHandle, instance: String, file: String) -> R<Response> {
    if file != "blocks.json" && file != "atlas.png" {
        return Err("unknown asset".into());
    }
    Ok(Response::new(fs::read(profile_assets_dir(&app, &instance)?.join(file)).map_err(err)?))
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    tauri::Builder::default()
        .plugin(tauri_plugin_opener::init())
        .plugin(tauri_plugin_dialog::init())
        .plugin(tauri_plugin_updater::Builder::new().build())
        .plugin(tauri_plugin_process::init())
        .invoke_handler(tauri::generate_handler![
            get_settings,
            set_settings,
            detect_game_dirs,
            resolve_game_dir,
            scan_profile,
            profile_assets,
            read_profile_asset,
            write_schematic,
            write_file,
            read_file,
            list_schematics,
            library_dir,
            list_projects,
            save_project,
            save_thumb,
            load_project,
            load_thumb,
            delete_project
        ])
        .run(tauri::generate_context!())
        .expect("error while running Schem Studio");
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn resolves_picked_folders() {
        if let Some(d) = detect_game_dirs().into_iter().find(|d| d.has_create) {
            let from_instance = resolve_game_dir(d.instance.clone());
            assert_eq!(from_instance.path, d.path);
            assert!(from_instance.has_create);
            let from_schematics = resolve_game_dir(d.path.clone());
            assert_eq!(from_schematics.path, d.path);
        }
    }

    #[test]
    fn scans_the_modpack() {
        let Some(d) = detect_game_dirs().into_iter().find(|d| d.has_create && d.has_aeronautics) else { return };
        let out = std::env::temp_dir().join("schemstudio-scan-test");
        let t0 = std::time::Instant::now();
        let r = scanner::scan(Path::new(&d.instance), &out, &|_, _, _| {}).expect("scan");
        println!("scan {:?}: {} blocks, {} textures, {} colours, {} jars, vanilla {:?}, mc {:?}, missing {:?}/{:?}, {:.1}s",
            d.label, r.blocks, r.textures, r.extra_colors, r.jars, r.vanilla, r.mc_version, r.missing_required, r.missing_recommended, t0.elapsed().as_secs_f32());
        assert!(r.blocks > 1000, "blocks {}", r.blocks);
        assert!(r.vanilla.is_some());
        assert!(r.missing_required.is_empty());
        let js: serde_json::Value = serde_json::from_str(&fs::read_to_string(out.join("blocks.json")).unwrap()).unwrap();
        let has = |id: &str| js["blocks"].as_array().unwrap().iter().any(|b| b["i"] == id);
        assert!(has("minecraft:stone") && has("minecraft:oak_log") && has("create:andesite_casing"));
    }

    #[test]
    fn names_are_safe() {
        assert_eq!(safe_name("My ship: v2/final?"), "My ship_ v2_final_");
        assert_eq!(safe_name(r"..\..\evil"), "_.._evil");
        assert_eq!(safe_name("   "), "untitled");
    }

    #[test]
    fn finds_modrinth_profiles() {
        let dirs = detect_game_dirs();
        for d in &dirs {
            println!("{} -> {} (exists {})", d.label, d.path, d.exists);
        }
        if std::env::var("APPDATA").map(|a| PathBuf::from(a).join("ModrinthApp").exists()).unwrap_or(false) {
            assert!(dirs.iter().any(|d| d.launcher == "Modrinth" && d.path.ends_with("schematics")));
            assert!(dirs[0].has_create, "the modpack instance sorts first");
        }
    }
}
