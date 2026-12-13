# Schem Studio

A desktop **blockout tool for Create** builds: sketch airships, hulls and air bases with your modpack's real block
textures, then send a ready-to-print schematic straight into your game. The Create machinery and logic you build in
game; Schem Studio is for the big shapes.

- **Uses your modpack.** On first start it finds your Minecraft profiles (Modrinth, Prism, PolyMC, CurseForge,
  ATLauncher, GDLauncher, FTB App, Technic, the vanilla launcher), checks that the profile has **Create** (and
  **Create Aeronautics** for honey glue + the physics assembler) and scans its mods once into a block catalog and
  texture atlas. Nothing is uploaded and no game assets ship with the app.
- **Blender-style editor.** 3D view (orbit around the block under the cursor, zoom to the cursor, numpad views,
  X-ray) and 2D slice views (top, bottom, front, back, left, right). Areas split, resize, close and switch editor type;
  workspaces: Layout, Quad, Plan, 3D.
- **Tools:** brush, line, spline curve, shapes (box, sphere, cylinder, tube, cone, pyramid, dome, wedge; hollow with
  wall thickness), polygon extrude, extrude/push-pull faces, fill, select (move G, duplicate Shift+D, array, rotate on
  every axis, scale, flip, hollow, copy/paste), measure, mirror X/Y/Z, undo history, "adjust last operation" panel,
  F3 search, right-click menu.
- **Send to game** (Ctrl+E): writes `<name>.nbt` into the chosen profile's `schematics` folder, with Simulated
  honey glue over the whole craft and a physics assembler on the highest point (both optional). Open it in game with
  the Schematic Table.
- **3D model → blocks** (Ctrl+Shift+I): load a `.glb`, `.gltf`, `.obj` (+ `.mtl` and textures), `.stl` or `.fbx`, set the
  size in blocks, the up axis and the turn, hollow shell or solid, and how many different blocks to use. Colours come
  from the textures, materials and vertex colours, are reduced to that many (k-means in Lab colour space) and matched
  to the nearest block of a block set (Clean: concrete/wool/terracotta/planks/stone, all Minecraft, or every mod block).
  Click any block in the palette to swap it (closest colours first, or search). Live ghost preview; Place = one undo step.
- **Library** of your projects with thumbnails; import any `.nbt`.

## Install

All of these install the same thing (the latest release). Installed copies update themselves: when a new version is
out, a bar appears at the top of the app.

**Windows**

- Download and run **[SchemStudio-Installer.exe](https://github.com/mathiassol/schemstudio/releases/latest/download/SchemStudio-Installer.exe)**
  (it always installs the newest release), or
- PowerShell: `irm https://raw.githubusercontent.com/mathiassol/schemstudio/main/install.ps1 | iex`
- cmd: `curl -fsSLo %TEMP%\ss.exe https://github.com/mathiassol/schemstudio/releases/latest/download/SchemStudio-Installer.exe && %TEMP%\ss.exe`

**macOS / Linux**

```
curl -fsSL https://raw.githubusercontent.com/mathiassol/schemstudio/main/install.sh | sh
```

Builds are not code-signed: Windows SmartScreen may ask you to confirm ("More info → Run anyway").

## Build from source

```
npm install
npm run tauri dev      # dev window
npm run tauri build    # installer in src-tauri/target/release/bundle
```

Requires Node 20+, Rust (stable) and the [Tauri prerequisites](https://tauri.app/start/prerequisites/).

Releases: push a tag `vX.Y.Z` (matching `version` in `src-tauri/tauri.conf.json`); the workflow builds signed
Windows/macOS/Linux bundles, `latest.json` for the in-app updater and the Windows installer.

## Layout

```
src/core      voxel world (16³ chunks), editor (undo, mirror), rasterizers, NBT + schematic export/import, projects
src/render    WebGL engine: viewports per layout area, chunk mesher (atlas UVs, baked AO), voxel raycast
src/tools     tool handlers (3D + 2D slices)
src/layout    area tree + workspaces
src/ui        Blender-style UI (Radix + Tailwind), panels, overlays, profiles, updater bar
src-tauri     Rust: profile detection + modpack scanner (src/scanner.rs), library, file I/O, updater
installer     the tiny Windows installer that always installs the latest release
tests         core (shapes -> .nbt), UI (Playwright), real-app e2e (WebView2 CDP), perf
```

UI tests run against `public/assets/` (a scanned atlas, not in the repo): copy `atlas.png` and `blocks.json` from
`%APPDATA%/com.schemstudio.app/profiles/<profile>/` after scanning a profile in the app.

## License

MIT. Not affiliated with Mojang, Microsoft or the Create team. Minecraft and mod textures stay on your PC: the app
reads them from your own installation.
