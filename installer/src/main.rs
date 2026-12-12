// Schem Studio installer (Windows). Never needs rebuilding: it asks GitHub for the latest release, downloads that
// release's setup and runs it silently, then starts the app. Same result as install.ps1 (irm) and the plain setup.
use std::io::{Read, Write};
use std::path::PathBuf;
use std::process::Command;

const REPO: &str = "mathiassol/schemstudio";

fn main() {
    println!("Schem Studio installer");
    println!("======================\n");
    match run() {
        Ok(()) => std::thread::sleep(std::time::Duration::from_secs(3)),
        Err(e) => {
            eprintln!("\nInstall failed: {e}");
            eprintln!("You can also download the setup from https://github.com/{REPO}/releases/latest");
            eprint!("\nPress Enter to close...");
            let _ = std::io::stdin().read_line(&mut String::new());
            std::process::exit(1);
        }
    }
}

fn run() -> Result<(), String> {
    println!("Looking up the latest release...");
    let rel: serde_json::Value = ureq::get(&format!("https://api.github.com/repos/{REPO}/releases/latest"))
        .set("User-Agent", "schemstudio-installer")
        .set("Accept", "application/vnd.github+json")
        .call()
        .map_err(|e| format!("GitHub did not answer: {e}"))?
        .into_json()
        .map_err(|e| e.to_string())?;
    let tag = rel["tag_name"].as_str().unwrap_or("?");
    let asset = rel["assets"]
        .as_array()
        .and_then(|a| a.iter().find(|x| x["name"].as_str().map(|n| n.ends_with("_x64-setup.exe")).unwrap_or(false)))
        .ok_or("the latest release has no Windows setup")?;
    let url = asset["browser_download_url"].as_str().ok_or("no download url")?;
    let name = asset["name"].as_str().unwrap_or("setup.exe");
    println!("Latest version: {tag}");

    let resp = ureq::get(url).set("User-Agent", "schemstudio-installer").call().map_err(|e| format!("download failed: {e}"))?;
    let total: u64 = resp.header("Content-Length").and_then(|v| v.parse().ok()).unwrap_or(0);
    let path = std::env::temp_dir().join(name);
    let mut file = std::fs::File::create(&path).map_err(|e| e.to_string())?;
    let mut reader = resp.into_reader();
    let mut buf = vec![0u8; 64 * 1024];
    let mut got: u64 = 0;
    loop {
        let n = reader.read(&mut buf).map_err(|e| e.to_string())?;
        if n == 0 { break; }
        file.write_all(&buf[..n]).map_err(|e| e.to_string())?;
        got += n as u64;
        if total > 0 { print!("\rDownloading... {:>3}%", got * 100 / total); let _ = std::io::stdout().flush(); }
    }
    drop(file);
    println!("\rDownloading... done ({:.1} MB)", got as f64 / 1e6);

    println!("Installing...");
    let st = Command::new(&path).arg("/S").status().map_err(|e| format!("could not start the setup: {e}"))?;
    let _ = std::fs::remove_file(&path);
    if !st.success() { return Err(format!("the setup exited with {st}")); }

    let exe = std::env::var("LOCALAPPDATA").map(PathBuf::from).map(|d| d.join("Schem Studio").join("schem-studio.exe")).ok();
    match exe.filter(|p| p.exists()) {
        Some(p) => {
            println!("Installed Schem Studio {tag}. Starting it...");
            let _ = Command::new(p).spawn();
        }
        None => println!("Installed Schem Studio {tag}. Find it in the Start menu."),
    }
    println!("Later updates install from inside the app (it shows a bar at the top).");
    Ok(())
}
