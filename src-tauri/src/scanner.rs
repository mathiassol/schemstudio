// Modpack scanner: reads a profile's mod jars (+ the Minecraft client jar) and builds the block catalog the app draws
// with: every full-cube block with its textures packed in one atlas, display names from the lang files, and an average
// colour for every other block. Nothing copyrighted ships with the app: each user scans their own installation.
use image::{imageops, ImageFormat, Rgba, RgbaImage};
use serde::Serialize;
use serde_json::{json, Map, Value};
use std::collections::{HashMap, HashSet};
use std::fs;
use std::io::{Cursor, Read, Seek};
use std::path::{Path, PathBuf};

const CELL: u32 = 16;
const FACES: [&str; 6] = ["east", "west", "up", "down", "south", "north"]; // +x -x +y -y +z -z
pub const REQUIRED: [&str; 1] = ["create"];
pub const RECOMMENDED: [&str; 2] = ["aeronautics", "simulated"];

#[derive(Default)]
struct Assets {
    states: HashMap<String, Value>,
    models: HashMap<String, Value>,
    textures: HashMap<String, Vec<u8>>,
    names: HashMap<String, String>,
    mod_ids: HashSet<String>,
}

#[derive(Serialize, Clone)]
pub struct ScanReport {
    pub blocks: usize,
    pub textures: usize,
    pub extra_colors: usize,
    pub jars: usize,
    pub vanilla: Option<String>,
    pub mod_ids: Vec<String>,
    pub missing_required: Vec<String>,
    pub missing_recommended: Vec<String>,
    pub mc_version: Option<String>,
    pub out_dir: String,
}

fn norm(r: &str, ns: &str) -> String {
    let r = r.split('#').next().unwrap_or(r);
    if r.contains(':') { r.to_string() } else { format!("{ns}:{r}") }
}

/// Minecraft version of a profile, read from the Create jar name (create-1.21.1-6.0.10.jar) or launcher files.
pub fn mc_version(instance: &Path) -> Option<String> {
    // the most common Minecraft-looking version in the mod file names (create-1.21.1-6.0.10.jar, ..._mc1.21.1.jar)
    let mut count: HashMap<String, usize> = HashMap::new();
    if let Ok(rd) = fs::read_dir(instance.join("mods")) {
        for e in rd.flatten() {
            let f = e.file_name().to_string_lossy().to_lowercase();
            for part in f.trim_end_matches(".disabled").trim_end_matches(".jar").split(['-', '_', '+']) {
                let part = part.trim_start_matches("mc");
                let nums: Vec<&str> = part.split('.').collect();
                let ok = nums.len() >= 2 && nums.len() <= 3 && nums[0] == "1" && nums.iter().all(|n| !n.is_empty() && n.chars().all(|c| c.is_ascii_digit()))
                    && nums[1].parse::<u32>().map(|m| (7..=30).contains(&m)).unwrap_or(false);
                if ok { *count.entry(part.to_string()).or_default() += 1; }
            }
        }
    }
    if let Some((v, _)) = count.into_iter().max_by_key(|(v, n)| (*n, v.len())) { return Some(v); }
    // Prism / MultiMC
    let pack = instance.parent().map(|p| p.join("mmc-pack.json")).filter(|p| p.exists());
    if let Some(p) = pack {
        if let Ok(v) = serde_json::from_str::<Value>(&fs::read_to_string(p).unwrap_or_default()) {
            if let Some(cs) = v["components"].as_array() {
                for c in cs {
                    if c["uid"] == "net.minecraft" { return c["version"].as_str().map(String::from); }
                }
            }
        }
    }
    // CurseForge
    if let Ok(s) = fs::read_to_string(instance.join("minecraftinstance.json")) {
        if let Ok(v) = serde_json::from_str::<Value>(&s) { return v["gameVersion"].as_str().map(String::from); }
    }
    None
}

fn has_vanilla_assets(p: &Path) -> bool {
    fs::File::open(p).ok()
        .and_then(|f| zip::ZipArchive::new(f).ok())
        .map(|mut z| z.by_name("assets/minecraft/blockstates/stone.json").is_ok())
        .unwrap_or(false)
}

/// Find a Minecraft client jar (vanilla textures) for this profile across the common launchers.
pub fn find_vanilla_jar(instance: &Path, ver: Option<&str>) -> Option<PathBuf> {
    let mut cands: Vec<PathBuf> = Vec::new();
    fn versions_dir(d: PathBuf, out: &mut Vec<PathBuf>) {
        if let Ok(rd) = fs::read_dir(&d) {
            for e in rd.flatten() {
                let name = e.file_name().to_string_lossy().into_owned();
                let jar = e.path().join(format!("{name}.jar"));
                if jar.exists() { out.push(jar); }
            }
        }
    }
    // walk up from the instance: launchers keep shared data a few levels above (meta/versions, versions, libraries)
    let mut up: Option<&Path> = Some(instance);
    for _ in 0..5 {
        let Some(d) = up else { break };
        versions_dir(d.join("meta").join("versions"), &mut cands); // Modrinth
        versions_dir(d.join("versions"), &mut cands); // vanilla, ATLauncher
        versions_dir(d.join("Install").join("versions"), &mut cands); // CurseForge
        let lib = d.join("libraries").join("com").join("mojang").join("minecraft"); // Prism
        if let Ok(rd) = fs::read_dir(&lib) {
            for e in rd.flatten() {
                let v = e.file_name().to_string_lossy().into_owned();
                cands.push(e.path().join(format!("minecraft-{v}-client.jar")));
            }
        }
        up = d.parent();
    }
    let env = |k: &str| std::env::var(k).ok().map(PathBuf::from);
    if let Some(a) = env("APPDATA") {
        versions_dir(a.join(".minecraft").join("versions"), &mut cands);
        versions_dir(a.join("ModrinthApp").join("meta").join("versions"), &mut cands);
    }
    if let Some(h) = env("USERPROFILE").or_else(|| env("HOME")) {
        versions_dir(h.join("curseforge").join("minecraft").join("Install").join("versions"), &mut cands);
        versions_dir(h.join(".minecraft").join("versions"), &mut cands);
        versions_dir(h.join("Library").join("Application Support").join("minecraft").join("versions"), &mut cands);
    }
    cands.retain(|p| p.exists());
    cands.sort();
    cands.dedup();
    // prefer the profile's Minecraft version
    let score = |p: &PathBuf| {
        let s = p.to_string_lossy();
        match ver { Some(v) if s.contains(&format!("{}{v}", std::path::MAIN_SEPARATOR)) || s.contains(&format!("-{v}-")) || s.contains(&format!("{v}-")) => 0, _ => 1 }
    };
    cands.sort_by_key(score);
    cands.into_iter().find(|p| has_vanilla_assets(p))
}

fn read_zip<R: Read + Seek>(z: R, a: &mut Assets, depth: u32) {
    let Ok(mut zip) = zip::ZipArchive::new(z) else { return };
    for i in 0..zip.len() {
        let Ok(mut f) = zip.by_index(i) else { continue };
        let name = f.name().to_string();
        if name.ends_with(".jar") && depth < 2 {
            let mut buf = Vec::new();
            if f.read_to_end(&mut buf).is_ok() { read_zip(Cursor::new(buf), a, depth + 1); }
            continue;
        }
        if name == "META-INF/neoforge.mods.toml" || name == "META-INF/mods.toml" {
            let mut s = String::new();
            let _ = f.read_to_string(&mut s);
            for line in s.lines() {
                let l = line.trim();
                if l.starts_with("modId") {
                    if let Some(v) = l.split('"').nth(1) { a.mod_ids.insert(v.to_string()); }
                }
            }
            continue;
        }
        if name == "fabric.mod.json" {
            let mut s = String::new();
            let _ = f.read_to_string(&mut s);
            if let Ok(v) = serde_json::from_str::<Value>(&s) { if let Some(id) = v["id"].as_str() { a.mod_ids.insert(id.into()); } }
            continue;
        }
        let Some(rest) = name.strip_prefix("assets/") else { continue };
        let Some((ns, path)) = rest.split_once('/') else { continue };
        if let Some(p) = path.strip_prefix("blockstates/").and_then(|p| p.strip_suffix(".json")) {
            let mut s = String::new();
            if f.read_to_string(&mut s).is_ok() { if let Ok(v) = serde_json::from_str(&s) { a.states.insert(format!("{ns}:{p}"), v); } }
        } else if let Some(p) = path.strip_prefix("models/").and_then(|p| p.strip_suffix(".json")) {
            let mut s = String::new();
            if f.read_to_string(&mut s).is_ok() { if let Ok(v) = serde_json::from_str(&s) { a.models.insert(format!("{ns}:{p}"), v); } }
        } else if let Some(p) = path.strip_prefix("textures/").and_then(|p| p.strip_suffix(".png")) {
            let skip = ["gui/", "item/", "items/", "entity/", "font/", "painting/", "particle/", "environment/", "mob_effect/", "misc/", "map/", "models/", "effect/", "trims/"];
            if skip.iter().any(|k| p.starts_with(k)) || f.size() > 256 * 1024 { continue; }
            let mut buf = Vec::new();
            if f.read_to_end(&mut buf).is_ok() { a.textures.insert(format!("{ns}:{p}"), buf); }
        } else if path == "lang/en_us.json" {
            let mut s = String::new();
            if f.read_to_string(&mut s).is_ok() {
                if let Ok(Value::Object(m)) = serde_json::from_str::<Value>(&s) {
                    for (k, v) in m {
                        if let (Some(id), Some(t)) = (k.strip_prefix("block."), v.as_str()) {
                            if let Some((bns, bid)) = id.split_once('.') { a.names.insert(format!("{bns}:{bid}"), t.to_string()); }
                        }
                    }
                }
            }
        }
    }
}

struct Model { textures: HashMap<String, String>, elements: Option<Vec<Value>>, loader: bool }

fn resolve_model(a: &Assets, mid: &str) -> Model {
    let mut m = Model { textures: HashMap::new(), elements: None, loader: false };
    let mut cur = Some(norm(mid, "minecraft"));
    for _ in 0..25 {
        let Some(id) = cur.take() else { break };
        let Some(v) = a.models.get(&id) else { break };
        if let Some(t) = v["textures"].as_object() {
            for (k, x) in t {
                if let Some(s) = x.as_str() { m.textures.entry(k.clone()).or_insert_with(|| s.to_string()); }
            }
        }
        if m.elements.is_none() {
            if let Some(e) = v["elements"].as_array() { if !e.is_empty() { m.elements = Some(e.clone()); } }
        }
        if v.get("loader").is_some() { m.loader = true; }
        cur = v["parent"].as_str().map(|p| norm(p, "minecraft"));
    }
    m
}

fn resolve_tex(m: &Model, r: &str) -> Option<String> {
    let mut r = r.to_string();
    for _ in 0..10 {
        if let Some(k) = r.strip_prefix('#') { r = m.textures.get(k)?.clone(); } else { break; }
    }
    if r.starts_with('#') { None } else { Some(norm(&r, "minecraft")) }
}

/// The 6 face textures of a full-cube model, or None if the model is not exactly one 0..16 cube.
fn full_cube(a: &Assets, mid: &str) -> Option<HashMap<String, (String, bool)>> {
    let m = resolve_model(a, mid);
    if m.loader { return None; }
    let els = m.elements.as_ref()?;
    if els.len() != 1 { return None; }
    let e = &els[0];
    let f = e["from"].as_array()?;
    let t = e["to"].as_array()?;
    for i in 0..3 {
        let (x, y) = (f[i].as_f64()?, t[i].as_f64()?);
        if x.min(y) != 0.0 || x.max(y) != 16.0 { return None; }
    }
    if e["rotation"]["angle"].as_f64().map(|v| v != 0.0).unwrap_or(false) { return None; }
    let faces = e["faces"].as_object()?;
    if faces.len() < 6 { return None; }
    let mut out = HashMap::new();
    for (d, fv) in faces {
        let tex = resolve_tex(&m, fv["texture"].as_str()?)?;
        out.insert(d.clone(), (tex, fv.get("tintindex").is_some()));
    }
    Some(out)
}

fn rot_dir(d: &str, rx: i64, ry: i64) -> &'static str {
    let (mut x, mut y, mut z) = match d { "east" => (1, 0, 0), "west" => (-1, 0, 0), "up" => (0, 1, 0), "down" => (0, -1, 0), "south" => (0, 0, 1), _ => (0, 0, -1) };
    for _ in 0..((rx / 90).rem_euclid(4)) { let t = y; y = -z; z = t; }
    for _ in 0..((ry / 90).rem_euclid(4)) { let t = x; x = -z; z = t; }
    match (x, y, z) { (1, 0, 0) => "east", (-1, 0, 0) => "west", (0, 1, 0) => "up", (0, -1, 0) => "down", (0, 0, 1) => "south", _ => "north" }
}

fn pick_variant(js: &Value) -> Option<(String, Value)> {
    let vs = js["variants"].as_object()?;
    let pref = ["axis=y", "facing=north", "facing=up", "lit=false", "snowy=false", "powered=false"];
    vs.iter()
        .map(|(k, v)| (k.clone(), if v.is_array() { v[0].clone() } else { v.clone() }))
        .min_by_key(|(k, v)| {
            let rot = if v["x"].as_i64().unwrap_or(0) == 0 && v["y"].as_i64().unwrap_or(0) == 0 { 0 } else { 10 };
            rot - pref.iter().filter(|p| k.contains(*p)).count() as i64
        })
}

fn first_model(js: &Value) -> Option<String> {
    if let Some((_, v)) = pick_variant(js) { return v["model"].as_str().map(String::from); }
    for p in js["multipart"].as_array()? {
        let ap = &p["apply"];
        let ap = if ap.is_array() { &ap[0] } else { ap };
        if let Some(m) = ap["model"].as_str() { return Some(m.to_string()); }
    }
    None
}

fn decode_cell(bytes: &[u8], tint: Option<[u8; 3]>) -> Option<RgbaImage> {
    let img = image::load_from_memory_with_format(bytes, ImageFormat::Png).ok()?.to_rgba8();
    let (w, h) = img.dimensions();
    let sq = if h > w { imageops::crop_imm(&img, 0, 0, w, w).to_image() } else { img };
    let mut c = if sq.width() != CELL { imageops::resize(&sq, CELL, CELL, imageops::FilterType::Triangle) } else { sq };
    if let Some(t) = tint {
        for p in c.pixels_mut() {
            p.0 = [(p.0[0] as u32 * t[0] as u32 / 255) as u8, (p.0[1] as u32 * t[1] as u32 / 255) as u8, (p.0[2] as u32 * t[2] as u32 / 255) as u8, p.0[3]];
        }
    }
    Some(c)
}

fn avg(img: &RgbaImage) -> ([u8; 3], bool) {
    let (mut r, mut g, mut b, mut n) = (0u64, 0u64, 0u64, 0u64);
    let mut trans = false;
    for p in img.pixels() {
        if p.0[3] < 250 { trans = true; }
        if p.0[3] > 20 { r += p.0[0] as u64; g += p.0[1] as u64; b += p.0[2] as u64; n += 1; }
    }
    let n = n.max(1);
    ([(r / n) as u8, (g / n) as u8, (b / n) as u8], trans)
}

fn hex(c: [u8; 3]) -> String { format!("#{:02x}{:02x}{:02x}", c[0], c[1], c[2]) }

/// Scan one profile and write `atlas.png` + `blocks.json` (+ `meta.json`) into `out_dir`.
pub fn scan(instance: &Path, out_dir: &Path, progress: &dyn Fn(&str, usize, usize)) -> Result<ScanReport, String> {
    let ver = mc_version(instance);
    let vanilla = find_vanilla_jar(instance, ver.as_deref());
    let mut jars: Vec<PathBuf> = Vec::new();
    if let Some(v) = &vanilla { jars.push(v.clone()); }
    let mut mods: Vec<PathBuf> = fs::read_dir(instance.join("mods")).map_err(|e| format!("no mods folder: {e}"))?
        .flatten().map(|e| e.path()).filter(|p| p.extension().map(|x| x == "jar").unwrap_or(false)).collect();
    mods.sort();
    jars.extend(mods);
    let mut a = Assets::default();
    for (i, j) in jars.iter().enumerate() {
        progress("Reading mods", i, jars.len());
        if let Ok(f) = fs::File::open(j) { read_zip(std::io::BufReader::new(f), &mut a, 0); }
    }
    if vanilla.is_some() { a.mod_ids.insert("minecraft".into()); }
    progress("Building the atlas", 0, a.states.len());

    let tint_of = |tex: &str| if tex.contains("leaves") || tex.contains("vine") { [72u8, 181, 24] } else { [121u8, 192, 90] };
    let mut cells: Vec<RgbaImage> = Vec::new();
    let mut cell_of: HashMap<(String, bool), Option<usize>> = HashMap::new();
    let mut cell_avg: Vec<([u8; 3], bool)> = Vec::new();
    let mut blocks: Vec<Value> = Vec::new();
    let mut ids: Vec<&String> = a.states.keys().collect();
    ids.sort();
    let mut done_ids: HashSet<String> = HashSet::new();
    for (n, bid) in ids.iter().enumerate() {
        if n % 200 == 0 { progress("Building the atlas", n, ids.len()); }
        let js = &a.states[*bid];
        let ns = bid.split(':').next().unwrap_or("minecraft");
        let Some((key, v)) = pick_variant(js) else { continue };
        let Some(model) = v["model"].as_str() else { continue };
        let Some(fc) = full_cube(&a, &norm(model, ns)) else { continue };
        let (rx, ry) = (v["x"].as_i64().unwrap_or(0), v["y"].as_i64().unwrap_or(0));
        let mut placed: HashMap<&str, (String, bool)> = HashMap::new();
        for (d, t) in &fc { placed.insert(rot_dir(d, rx, ry), t.clone()); }
        let mut idx = Vec::new();
        for d in FACES {
            let Some((tex, tint)) = placed.get(d) else { break };
            let k = (tex.clone(), *tint);
            let c = *cell_of.entry(k).or_insert_with(|| {
                let bytes = a.textures.get(tex)?;
                let img = decode_cell(bytes, if *tint { Some(tint_of(tex)) } else { None })?;
                cell_avg.push(avg(&img));
                cells.push(img);
                Some(cells.len() - 1)
            });
            match c { Some(c) => idx.push(c), None => break }
        }
        if idx.len() != 6 { continue; }
        let mut trans = false;
        let (mut r, mut g, mut b) = (0u32, 0u32, 0u32);
        for &c in &idx { let (col, t) = cell_avg[c]; trans |= t; r += col[0] as u32; g += col[1] as u32; b += col[2] as u32; }
        let name = a.names.get(*bid).cloned().unwrap_or_else(|| {
            bid.split(':').nth(1).unwrap_or(bid).replace('_', " ").split(' ').map(|w| { let mut c = w.chars(); c.next().map(|f| f.to_uppercase().collect::<String>() + c.as_str()).unwrap_or_default() }).collect::<Vec<_>>().join(" ")
        });
        blocks.push(json!({ "i": bid, "n": name, "p": if key.contains('=') { key.clone() } else { String::new() }, "f": idx, "t": if trans { 1 } else { 0 }, "c": hex([(r / 6) as u8, (g / 6) as u8, (b / 6) as u8]), "m": ns }));
        done_ids.insert((*bid).clone());
    }
    // every other block: an average colour from its model's particle (or first) texture
    let mut extra = Map::new();
    for bid in &ids {
        if done_ids.contains(*bid) { continue; }
        let ns = bid.split(':').next().unwrap_or("minecraft");
        let Some(mid) = first_model(&a.states[*bid]) else { continue };
        let m = resolve_model(&a, &norm(&mid, ns));
        let tex = m.textures.get("particle").and_then(|t| resolve_tex(&m, t))
            .or_else(|| m.textures.values().find_map(|t| resolve_tex(&m, t)));
        if let Some(img) = tex.and_then(|t| a.textures.get(&t)).and_then(|b| decode_cell(b, None)) {
            extra.insert((*bid).clone(), Value::String(hex(avg(&img).0)));
        }
    }
    // pack the atlas (power-of-two square, one free cell at the end for flat colours)
    let need = cells.len() + 1;
    let mut size = CELL;
    while (size / CELL) * (size / CELL) < need as u32 { size *= 2; }
    let cols = size / CELL;
    let mut atlas = RgbaImage::from_pixel(size, size, Rgba([0, 0, 0, 0]));
    for (i, c) in cells.iter().enumerate() {
        imageops::replace(&mut atlas, c, ((i as u32 % cols) * CELL) as i64, ((i as u32 / cols) * CELL) as i64);
    }
    fs::create_dir_all(out_dir).map_err(|e| e.to_string())?;
    atlas.save_with_format(out_dir.join("atlas.png"), ImageFormat::Png).map_err(|e| e.to_string())?;
    let n_blocks = blocks.len();
    let n_extra = extra.len();
    fs::write(out_dir.join("blocks.json"), serde_json::to_string(&json!({ "cell": CELL, "cols": cols, "size": size, "blocks": blocks, "x": extra })).unwrap())
        .map_err(|e| e.to_string())?;
    let mut mod_ids: Vec<String> = a.mod_ids.iter().cloned().collect();
    mod_ids.sort();
    let missing = |list: &[&str]| list.iter().filter(|m| !a.mod_ids.contains(**m)).map(|m| m.to_string()).collect::<Vec<_>>();
    let report = ScanReport {
        blocks: n_blocks,
        textures: cells.len(),
        extra_colors: n_extra,
        jars: jars.len(),
        vanilla: vanilla.map(|p| p.to_string_lossy().into_owned()),
        missing_required: missing(&REQUIRED),
        missing_recommended: missing(&RECOMMENDED),
        mod_ids,
        mc_version: ver,
        out_dir: out_dir.to_string_lossy().into_owned(),
    };
    let meta = json!({ "instance": instance.to_string_lossy(), "scanned": std::time::SystemTime::now().duration_since(std::time::UNIX_EPOCH).map(|d| d.as_millis() as u64).unwrap_or(0),
        "blocks": report.blocks, "textures": report.textures, "mc_version": report.mc_version, "vanilla": report.vanilla, "missing_required": report.missing_required, "missing_recommended": report.missing_recommended, "mods": report.mod_ids.len() });
    fs::write(out_dir.join("meta.json"), serde_json::to_string_pretty(&meta).unwrap()).map_err(|e| e.to_string())?;
    progress("Done", 1, 1);
    Ok(report)
}
