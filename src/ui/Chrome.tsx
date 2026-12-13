// Top bar, tool palette, tool options bar, status bar.
import {
  Box, Brush, ChevronDown, Circle, Cone, Copy, Download, Eraser, FilePlus2, FlipHorizontal2, FolderOpen, Grid3x3,
  Hexagon, Import, LayoutGrid, MousePointer2, PaintBucket, Paintbrush, Pipette, Plus, Redo2, RotateCw, Rows2, Save,
  Send, Settings, Spline, Square, Slash, Trash2, Triangle, Undo2, FlipVertical2, Scissors, ClipboardPaste, Layers,
  Cylinder, Pyramid, Shell, Mountain, SquareDashed, Sparkles, Ruler, ArrowUpFromLine, Move, CopyPlus, Columns3, Scaling,
  Search, ScanEye, Focus, Maximize2, RotateCcw, Link2, RefreshCw,
} from "lucide-react";
import type { ReactNode } from "react";
import { EditMode } from "@/core/editor";
import type { SolidKind } from "@/core/raster";
import { resolveBlock } from "@/core/blocks";
import { engine } from "@/render/engine";
import { ToolId, useApp } from "@/state/store";
import { PRESETS, useLayout } from "@/layout/layout";
import { toggleMaximize, toggleXray } from "@/app/commands";
import * as A from "@/app/actions";
import { BlockIcon } from "./BlockIcon";
import { SendTargetPicker } from "./Profiles";
import { openModel } from "@/app/modelImport";
import { checkForUpdates } from "./UpdateBar";

const APP_VERSION = import.meta.env.PACKAGE_VERSION as string;
import {
  Button, Kbd, Menu, MenuContent, MenuItem, MenuLabel, MenuSep, MenuTrigger, NumberField, Popover, PopoverContent,
  PopoverTrigger, Segmented, Sep, Switch, Tip, cn,
} from "./kit";

// ------------------------------------------------------------------ top bar

export function TopBar() {
  const name = useApp((s) => s.projectName);
  const dirty = useApp((s) => s.dirty);
  const set = useApp((s) => s.set);
  const ws = useLayout((s) => s.workspace);
  const setWs = useLayout((s) => s.setWorkspace);
  const gameDir = useApp((s) => s.gameDir);
  const showExtras = useApp((s) => s.showExtras);
  const showGrid = useApp((s) => s.showGrid);
  const canUndo = useApp(() => engine.editor.undoStack.length > 0);
  void canUndo;
  return (
    <div className="flex h-10 shrink-0 items-center gap-1.5 bg-panel-2 px-2">
      <div className="flex items-center gap-2 pr-2">
        <img src="/icon.png" className="h-6 w-6" draggable={false} />
        <span className="text-[12.5px] font-semibold tracking-tight">Schem Studio</span>
      </div>
      <Menu>
        <MenuTrigger asChild>
          <Button variant="ghost" size="sm">File <ChevronDown size={13} /></Button>
        </MenuTrigger>
        <MenuContent>
          <MenuItem icon={<FilePlus2 size={14} />} keys="Ctrl+N" onSelect={A.newProject}>New</MenuItem>
          <MenuItem icon={<FolderOpen size={14} />} keys="Ctrl+O" onSelect={() => set({ libraryOpen: true })}>Library…</MenuItem>
          <MenuItem icon={<Save size={14} />} keys="Ctrl+S" onSelect={A.save}>Save to library</MenuItem>
          <MenuSep />
          <MenuItem icon={<Import size={14} />} keys="Ctrl+I" onSelect={() => A.importNbt()}>Import .nbt schematic…</MenuItem>
          <MenuItem icon={<Box size={14} />} keys="Ctrl+Shift+I" onSelect={() => openModel()}>3D model → blocks (glb, obj, stl, fbx)…</MenuItem>
          <MenuItem icon={<Download size={14} />} keys="Ctrl+Shift+E" onSelect={A.exportAs}>Export .nbt as…</MenuItem>
          <MenuItem icon={<Send size={14} />} keys="Ctrl+E" onSelect={A.sendToGame}>Send to game</MenuItem>
          <MenuSep />
          <MenuItem icon={<Settings size={14} />} onSelect={() => set({ settingsOpen: true })}>Profiles (blocks + send target)…</MenuItem>
          <MenuItem icon={<RefreshCw size={14} />} onSelect={() => checkForUpdates()}>Check for updates</MenuItem>
          <MenuLabel>Schem Studio {APP_VERSION}</MenuLabel>
        </MenuContent>
      </Menu>
      <Menu>
        <MenuTrigger asChild>
          <Button variant="ghost" size="sm">Edit <ChevronDown size={13} /></Button>
        </MenuTrigger>
        <MenuContent>
          <MenuItem icon={<Undo2 size={14} />} keys="Ctrl+Z" onSelect={() => engine.editor.undo()}>Undo</MenuItem>
          <MenuItem icon={<Redo2 size={14} />} keys="Ctrl+Y" onSelect={() => engine.editor.redo()}>Redo</MenuItem>
          <MenuSep />
          <MenuLabel>Selection</MenuLabel>
          <MenuItem icon={<SquareDashed size={14} />} keys="Ctrl+A" onSelect={A.selAll}>Select all</MenuItem>
          <MenuItem icon={<Copy size={14} />} keys="Ctrl+C" onSelect={() => A.selCopy()}>Copy</MenuItem>
          <MenuItem icon={<Scissors size={14} />} keys="Ctrl+X" onSelect={() => A.selCopy(true)}>Cut</MenuItem>
          <MenuItem icon={<ClipboardPaste size={14} />} keys="Ctrl+V" onSelect={A.startPaste}>Paste</MenuItem>
          <MenuItem icon={<Trash2 size={14} />} keys="Del" onSelect={A.selDelete}>Delete</MenuItem>
          <MenuItem icon={<PaintBucket size={14} />} keys="F" onSelect={() => A.selFill()}>Fill with block</MenuItem>
          <MenuItem icon={<Paintbrush size={14} />} keys="Shift+F" onSelect={() => A.selFill("paint")}>Replace blocks</MenuItem>
          <MenuItem icon={<Shell size={14} />} keys="H" onSelect={A.selHollow}>Hollow out</MenuItem>
          <MenuItem icon={<RotateCw size={14} />} keys="R" onSelect={A.selRotate}>Rotate 90°</MenuItem>
          <MenuItem icon={<FlipHorizontal2 size={14} />} keys="Shift+X" onSelect={() => A.selFlip("x")}>Flip east-west</MenuItem>
          <MenuItem icon={<FlipVertical2 size={14} />} keys="Shift+Z" onSelect={() => A.selFlip("z")}>Flip north-south</MenuItem>
          <MenuSep />
          <MenuItem icon={<Search size={14} />} keys="F3" onSelect={() => set({ paletteOpen: true })}>Search operations…</MenuItem>
        </MenuContent>
      </Menu>
      <Menu>
        <MenuTrigger asChild>
          <Button variant="ghost" size="sm">Select <ChevronDown size={13} /></Button>
        </MenuTrigger>
        <MenuContent>
          <MenuItem icon={<SquareDashed size={14} />} keys="Ctrl+A" onSelect={A.selAll}>All</MenuItem>
          <MenuItem keys="Alt+A" onSelect={() => set({ selection: null })}>None</MenuItem>
          <MenuItem icon={<Link2 size={14} />} keys="Ctrl+L" onSelect={() => A.selLinked(useApp.getState().hover)}>Linked (under cursor)</MenuItem>
          <MenuSep />
          <MenuItem icon={<Move size={14} />} keys="G" onSelect={() => A.startGrab(false)}>Move</MenuItem>
          <MenuItem icon={<CopyPlus size={14} />} keys="Shift+D" onSelect={() => A.startGrab(true)}>Duplicate</MenuItem>
          <MenuItem icon={<Columns3 size={14} />} keys="Shift+A" onSelect={A.selArray}>Array…</MenuItem>
          <MenuItem icon={<RotateCw size={14} />} keys="R" onSelect={() => A.selRotateAxis("y")}>Rotate 90° Y (yaw)</MenuItem>
          <MenuItem icon={<RotateCcw size={14} />} keys="Shift+R" onSelect={() => A.selRotateAxis("x")}>Rotate 90° X (pitch)</MenuItem>
          <MenuItem icon={<RotateCcw size={14} />} keys="Ctrl+R" onSelect={() => A.selRotateAxis("z")}>Rotate 90° Z (roll)</MenuItem>
          <MenuItem icon={<Scaling size={14} />} onSelect={() => A.selScale(2)}>Scale ×2</MenuItem>
          <MenuItem icon={<Scaling size={14} />} onSelect={() => A.selScale(0.5)}>Scale ×½</MenuItem>
        </MenuContent>
      </Menu>
      <Menu>
        <MenuTrigger asChild>
          <Button variant="ghost" size="sm">View <ChevronDown size={13} /></Button>
        </MenuTrigger>
        <MenuContent>
          <MenuItem icon={<Focus size={14} />} keys="Home" onSelect={() => engine.frameAll()}>Frame all</MenuItem>
          <MenuItem keys="Numpad ." onSelect={() => engine.frameAll(true)}>Frame selection</MenuItem>
          <MenuItem icon={<ScanEye size={14} />} keys="Alt+Z" onSelect={toggleXray}>Toggle X-ray (active view)</MenuItem>
          <MenuItem icon={<Maximize2 size={14} />} keys="Ctrl+Space" onSelect={toggleMaximize}>Maximize area</MenuItem>
          <MenuSep />
          <MenuLabel>Workspace</MenuLabel>
          {Object.entries(PRESETS).map(([k, pr]) => <MenuItem key={k} onSelect={() => setWs(k)}>{pr.label}</MenuItem>)}
          <MenuItem onSelect={() => useLayout.getState().resetWorkspace()}>Reset this workspace</MenuItem>
        </MenuContent>
      </Menu>

      <div className="mx-2 flex min-w-0 items-center gap-1.5">
        <input
          value={name}
          onChange={(e) => set({ projectName: e.target.value, dirty: true })}
          onKeyDown={(e) => { e.stopPropagation(); if (e.key === "Enter") (e.target as HTMLInputElement).blur(); }}
          className="h-6 w-52 rounded-[4px] border border-transparent bg-transparent px-2 text-xs font-medium outline-none hover:border-line hover:bg-bg focus:border-accent focus:bg-bg"
        />
        {dirty && <span className="h-1.5 w-1.5 rounded-full bg-honey" title="Unsaved changes" />}
      </div>

      <div className="flex items-center gap-1">
        <Tip label="Undo" keys="Ctrl+Z"><Button variant="ghost" size="iconSm" onClick={() => engine.editor.undo()}><Undo2 size={15} /></Button></Tip>
        <Tip label="Redo" keys="Ctrl+Y"><Button variant="ghost" size="iconSm" onClick={() => engine.editor.redo()}><Redo2 size={15} /></Button></Tip>
        <Sep />
        <div className="flex items-center gap-0.5 rounded-[4px] bg-gap/60 p-0.5">
          {Object.entries(PRESETS).map(([k, pr]) => (
            <button key={k} onClick={() => setWs(k)} className={cn("flex h-6 items-center gap-1 rounded-[3px] px-2.5 text-[11.5px] font-medium", ws === k ? "bg-panel text-fg shadow" : "text-muted hover:text-fg")}>
              {k === "quad" ? <LayoutGrid size={12} /> : k === "model3d" ? <Box size={12} /> : <Rows2 size={12} />}{pr.label}
            </button>
          ))}
        </div>
        <Tip label="Grid"><Button variant={showGrid ? "active" : "ghost"} size="iconSm" onClick={() => set({ showGrid: !showGrid })}><Grid3x3 size={15} /></Button></Tip>
        <Tip label="Show the export extras: honey glue box + physics assembler"><Button variant={showExtras ? "active" : "ghost"} size="iconSm" onClick={() => set({ showExtras: !showExtras })}><Sparkles size={15} /></Button></Tip>
      </div>

      <div className="flex-1" />
      <Tip label="Save to the library" keys="Ctrl+S"><Button size="sm" onClick={A.save}><Save size={14} /> Save</Button></Tip>
      <Button size="sm" onClick={() => set({ libraryOpen: true })}><FolderOpen size={14} /> Library</Button>
      <SendButton gameDir={gameDir} />
    </div>
  );
}

function SendButton({ gameDir }: { gameDir: string | null }) {
  const opts = useApp((s) => s.exportOpts);
  const set = useApp((s) => s.set);
  const label = gameDir ? gameDir.split(/[\\/]/).slice(-2, -1)[0] ?? gameDir : "pick a game folder";
  return (
    <div className="flex items-center">
      <Tip label={gameDir ? `Write ${A.fileName()}.nbt into ${gameDir}` : "Choose the game's schematics folder"} keys="Ctrl+E">
        <Button variant="honey" size="sm" className="rounded-r-none pl-3" onClick={A.sendToGame}>
          <Send size={14} /> Send to game
        </Button>
      </Tip>
      <Popover>
        <PopoverTrigger asChild>
          <Button variant="honey" size="sm" className="rounded-l-none border-l border-black/20 px-1.5"><ChevronDown size={14} /></Button>
        </PopoverTrigger>
        <PopoverContent className="w-80">
          <div className="space-y-3">
            <div>
              <div className="mb-1.5 flex items-center justify-between text-[11px] font-medium uppercase tracking-wide text-faint">
                Send to profile
                <button className="normal-case tracking-normal text-accent-2 hover:underline" onClick={() => set({ settingsOpen: true })}>Manage…</button>
              </div>
              <SendTargetPicker />
              <Button variant="honey" size="sm" className="mt-2 w-full" onClick={A.sendToGame}><Send size={13} /> Send “{A.fileName()}.nbt” to {label}</Button>
            </div>
            <div className="h-px bg-line" />
            <div className="text-[11px] font-medium uppercase tracking-wide text-faint">Added on export</div>
            <Switch checked={opts.glue} onChange={(v) => set({ exportOpts: { ...opts, glue: v } })} label={<span><b className="text-fg">Honey glue</b> over the whole craft</span>} />
            <Switch checked={opts.assembler} onChange={(v) => set({ exportOpts: { ...opts, assembler: v } })} label={<span><b className="text-fg">Physics assembler</b> on the highest point</span>} />
            {opts.assembler && (
              <div className="flex items-center gap-2 pl-9 text-xs text-muted">
                Lever faces
                <Segmented value={opts.assemblerFacing} size="xs" onChange={(v) => set({ exportOpts: { ...opts, assemblerFacing: v } })}
                  items={(["north", "east", "south", "west"] as const).map((v) => ({ v, label: v[0].toUpperCase() }))} />
              </div>
            )}
            <div className="rounded-md bg-bg p-2 text-[11px] leading-relaxed text-muted">
              Shown in the viewport as a honey box and a lever block (toggle with <Sparkles size={11} className="inline" />). In game: Schematic Table → upload, then print or place it.
            </div>
          </div>
        </PopoverContent>
      </Popover>
    </div>
  );
}

// ------------------------------------------------------------------ tool palette

const SHORT: Record<ToolId, string> = { select: "Select", pencil: "Brush", line: "Line", curve: "Curve", shape: "Shape", polygon: "Polygon", extrude: "Extrude", fill: "Fill", picker: "Pick block", measure: "Measure" };

const TOOLS: { id: ToolId; icon: ReactNode; label: string; keys: string }[] = [
  { id: "select", icon: <MousePointer2 size={18} />, label: "Select box", keys: "V" },
  { id: "pencil", icon: <Brush size={18} />, label: "Brush", keys: "B" },
  { id: "line", icon: <Slash size={18} />, label: "Line A → B", keys: "L" },
  { id: "curve", icon: <Spline size={18} />, label: "Curve (spline through points)", keys: "C" },
  { id: "shape", icon: <Cylinder size={18} />, label: "Shapes: box, sphere, cylinder, cone, dome, wedge…", keys: "U" },
  { id: "polygon", icon: <Hexagon size={18} />, label: "Polygon (2D outline, extruded)", keys: "P" },
  { id: "extrude", icon: <ArrowUpFromLine size={18} />, label: "Extrude: drag a face to push / pull it", keys: "E" },
  { id: "fill", icon: <PaintBucket size={18} />, label: "Fill / bucket", keys: "K" },
  { id: "picker", icon: <Pipette size={18} />, label: "Pick block", keys: "I" },
  { id: "measure", icon: <Ruler size={18} />, label: "Measure distance", keys: "M" },
];

const MODES: { v: EditMode; icon: ReactNode; label: string; keys: string }[] = [
  { v: "place", icon: <Plus size={15} />, label: "Place (overwrite)", keys: "1" },
  { v: "add", icon: <Layers size={15} />, label: "Add (only into empty space)", keys: "2" },
  { v: "erase", icon: <Eraser size={15} />, label: "Erase", keys: "3" },
  { v: "paint", icon: <Paintbrush size={15} />, label: "Paint (replace existing only)", keys: "4" },
];

export function ToolPalette() {
  const tool = useApp((s) => s.tool);
  const mode = useApp((s) => s.mode);
  const sym = useApp((s) => s.symmetry);
  const set = useApp((s) => s.set);
  const active = useApp((s) => s.activeBlock);
  return (
    <div className="m-[2px] mr-0 flex w-[46px] shrink-0 flex-col items-center gap-0.5 overflow-y-auto rounded-[6px] bg-panel py-1.5">
      {TOOLS.map((t) => (
        <Tip key={t.id} label={t.label} keys={t.keys} side="right">
          <button
            onClick={() => set({ tool: t.id })}
            className={cn("grid h-8 w-8 place-items-center rounded-[4px] transition-colors", tool === t.id ? "bg-accent text-white" : "text-fg/75 hover:bg-raised hover:text-fg")}
          >
            {t.icon}
          </button>
        </Tip>
      ))}
      <div className="my-1 h-px w-7 bg-line" />
      {MODES.map((m) => (
        <Tip key={m.v} label={m.label} keys={m.keys} side="right">
          <button
            onClick={() => set({ mode: m.v })}
            className={cn("grid h-7 w-7 place-items-center rounded-[4px] transition-colors", mode === m.v ? (m.v === "erase" ? "bg-danger text-white" : "bg-widget text-fg") : "text-faint hover:bg-raised hover:text-fg")}
          >
            {m.icon}
          </button>
        </Tip>
      ))}
      <div className="my-1 h-px w-7 bg-line" />
      <Tip label="Mirror east-west (across x)" side="right">
        <button onClick={() => set({ symmetry: { ...sym, x: !sym.x } })} className={cn("h-6 w-7 rounded-[4px] text-[11px] font-bold", sym.x ? "bg-axis-x text-white" : "text-faint hover:bg-raised")}>X|</button>
      </Tip>
      <Tip label="Mirror north-south (across z)" side="right">
        <button onClick={() => set({ symmetry: { ...sym, z: !sym.z } })} className={cn("h-6 w-7 rounded-[4px] text-[11px] font-bold", sym.z ? "bg-axis-z text-[#1b1b1b]" : "text-faint hover:bg-raised")}>Z|</button>
      </Tip>
      <Tip label="Mirror up-down (across y)" side="right">
        <button onClick={() => set({ symmetry: { ...sym, y: !sym.y } })} className={cn("h-6 w-7 rounded-[4px] text-[11px] font-bold", sym.y ? "bg-axis-y text-white" : "text-faint hover:bg-raised")}>Y|</button>
      </Tip>
      <div className="flex-1" />
      <Tip label={`Active block: ${resolveBlock(active).name}`} side="right">
        <div className="rounded-lg border border-line bg-bg p-0.5"><BlockIcon blockKey={active} size={34} /></div>
      </Tip>
    </div>
  );
}

// ------------------------------------------------------------------ options bar (context for the active tool)

const SHAPES: { v: SolidKind; icon: ReactNode; label: string }[] = [
  { v: "box", icon: <Square size={14} />, label: "Box" },
  { v: "ellipsoid", icon: <Circle size={14} />, label: "Sphere / ellipsoid" },
  { v: "cylinder", icon: <Cylinder size={14} />, label: "Cylinder" },
  { v: "tube", icon: <Circle size={14} strokeWidth={3.5} />, label: "Tube (open hollow cylinder)" },
  { v: "cone", icon: <Cone size={14} />, label: "Cone" },
  { v: "pyramid", icon: <Pyramid size={14} />, label: "Pyramid" },
  { v: "dome", icon: <Mountain size={14} />, label: "Dome (half sphere)" },
  { v: "wedge", icon: <Triangle size={14} />, label: "Wedge / ramp" },
];

function Opt({ children }: { children: ReactNode }) {
  return <div className="flex items-center gap-2">{children}</div>;
}
function Lbl({ children }: { children: ReactNode }) {
  return <span className="text-[11px] text-muted">{children}</span>;
}

export function OptionsBar() {
  const s = useApp();
  const set = s.set;
  const sol = s.solid;
  const depthOpt = (
    <Opt>
      <Tip label="2D views: layers to extrude toward you (negative = away from you)"><span><Lbl>Depth</Lbl></span></Tip>
      <NumberField value={s.depth} onChange={(v) => set({ depth: v === 0 ? 1 : v })} min={-256} max={256} width="w-10" />
    </Opt>
  );
  const thick = (
    <Opt>
      <Lbl>Thickness</Lbl>
      <NumberField value={s.thickness} onChange={(v) => set({ thickness: v })} min={0} max={16} step={0.5} width="w-9" />
      <Switch checked={s.connect6} onChange={(v) => set({ connect6: v })} label={<Tip label="Every block touches the next by a face (solid hulls). Off = diagonal steps."><span>Solid steps</span></Tip>} />
    </Opt>
  );
  let body: ReactNode = null;
  switch (s.tool) {
    case "pencil":
      body = (
        <>
          <Opt><Lbl>Brush radius</Lbl><NumberField value={s.brush} onChange={(v) => set({ brush: v })} min={0} max={32} step={0.5} width="w-9" /></Opt>
          <Segmented value={s.brushRound ? "round" : "square"} onChange={(v) => set({ brushRound: v === "round" })} items={[{ v: "round", label: "Round" }, { v: "square", label: "Square" }]} />
          <span className="text-[11px] text-faint">Ctrl = erase while drawing</span>
        </>
      );
      break;
    case "line":
      body = (<>{thick}<Switch checked={s.chain} onChange={(v) => set({ chain: v })} label="Chain (polyline)" /><span className="text-[11px] text-faint">Shift = 45°</span></>);
      break;
    case "curve":
      body = (<>{thick}<Switch checked={s.closedCurve} onChange={(v) => set({ closedCurve: v })} label="Closed loop" /></>);
      break;
    case "shape":
      body = (
        <>
          <div className="flex rounded-md border border-line bg-bg p-0.5">
            {SHAPES.map((sh) => (
              <Tip key={sh.v} label={sh.label}>
                <button onClick={() => set({ shape: sh.v })} className={cn("grid h-6 w-7 place-items-center rounded-[5px]", s.shape === sh.v ? "bg-raised text-fg ring-1 ring-line-2" : "text-muted hover:text-fg")}>{sh.icon}</button>
              </Tip>
            ))}
          </div>
          <Switch checked={sol.hollow} onChange={(v) => set({ solid: { ...sol, hollow: v } })} label="Hollow" />
          {(sol.hollow || s.shape === "tube") && <NumberField label="Wall" value={sol.thickness} onChange={(v) => set({ solid: { ...sol, thickness: v } })} min={1} max={16} width="w-8" />}
          {(sol.hollow || s.shape === "tube") && <Switch checked={sol.openEnds} onChange={(v) => set({ solid: { ...sol, openEnds: v } })} label="Open ends" />}
          <Opt>
            <Lbl>Axis</Lbl>
            <Segmented value={s.axisAuto ? "auto" : sol.axis} onChange={(v) => v === "auto" ? set({ axisAuto: true }) : set({ axisAuto: false, solid: { ...sol, axis: v } })}
              items={[{ v: "auto" as const, label: "Auto", tip: "Along the drawing plane's normal" }, { v: "x" as const, label: "X" }, { v: "y" as const, label: "Y" }, { v: "z" as const, label: "Z" }]} size="xs" />
          </Opt>
          {["cone", "pyramid", "dome", "wedge"].includes(s.shape) && <Switch checked={sol.flip} onChange={(v) => set({ solid: { ...sol, flip: v } })} label="Flip" />}
          {s.shape === "wedge" && <Segmented value={String(sol.wedgeDir) as "0" | "1"} onChange={(v) => set({ solid: { ...sol, wedgeDir: Number(v) as 0 | 1 } })} items={[{ v: "0", label: "Slope A" }, { v: "1", label: "Slope B" }]} size="xs" />}
          {depthOpt}
        </>
      );
      break;
    case "polygon":
      body = (<><Segmented value={s.polyFilled ? "fill" : "outline"} onChange={(v) => set({ polyFilled: v === "fill" })} items={[{ v: "fill", label: "Filled" }, { v: "outline", label: "Outline" }]} />{depthOpt}<Switch checked={s.connect6} onChange={(v) => set({ connect6: v })} label="Solid steps" /></>);
      break;
    case "select":
      body = (
        <>
          <Switch checked={s.selectAllLayers} onChange={(v) => set({ selectAllLayers: v })} label="2D: through all layers" />
          <Sep />
          <Button size="sm" variant="ghost" onClick={A.selDelete}><Trash2 size={13} /> Delete</Button>
          <Button size="sm" variant="ghost" onClick={() => A.selFill()}><PaintBucket size={13} /> Fill</Button>
          <Button size="sm" variant="ghost" onClick={() => A.selFill("paint")}><Paintbrush size={13} /> Replace</Button>
          <Button size="sm" variant="ghost" onClick={A.selHollow}><Shell size={13} /> Hollow</Button>
          <Button size="sm" variant="ghost" onClick={A.selRotate}><RotateCw size={13} /> Rotate</Button>
          <Button size="sm" variant="ghost" onClick={() => A.selFlip("x")}><FlipHorizontal2 size={13} /> Flip X</Button>
          <Button size="sm" variant="ghost" onClick={() => A.selFlip("z")}><FlipVertical2 size={13} /> Flip Z</Button>
          <Button size="sm" variant="ghost" onClick={() => A.selCopy()}><Copy size={13} /> Copy</Button>
          <Button size="sm" variant="ghost" onClick={A.startPaste}><ClipboardPaste size={13} /> Paste</Button>
          <Sep />
          <Button size="sm" variant="ghost" onClick={() => A.startGrab(false)}><Move size={13} /> Move</Button>
          <Button size="sm" variant="ghost" onClick={() => A.startGrab(true)}><CopyPlus size={13} /> Duplicate</Button>
          <Button size="sm" variant="ghost" onClick={A.selArray}><Columns3 size={13} /> Array</Button>
          <Button size="sm" variant="ghost" onClick={() => A.selScale(2)}><Scaling size={13} /> ×2</Button>
        </>
      );
      break;
    case "extrude":
      body = <span className="text-[11px] text-muted">3D view: press on a face and drag out (adds layers of the same blocks) or in (removes). Every connected flat face of that side moves together.</span>;
      break;
    case "measure":
      body = <span className="text-[11px] text-muted">Click two blocks: Δx Δy Δz, distance and span show in the status bar.</span>;
      break;
    case "fill":
      body = <span className="text-[11px] text-muted">2D view: click inside a closed outline to fill it (or click blocks to recolour that area). 3D: click a block to repaint everything connected of that block.</span>;
      break;
    case "picker":
      body = <span className="text-[11px] text-muted">Click any block to make it the active block.</span>;
      break;
  }
  const symOn = s.symmetry.x || s.symmetry.y || s.symmetry.z;
  return (
    <div className="mx-[2px] mt-[2px] flex h-8 shrink-0 items-center gap-3 overflow-x-auto rounded-[6px] bg-panel px-2.5">
      <span className="text-[11px] font-semibold uppercase tracking-wide text-faint">{SHORT[s.tool]}</span>
      <Sep />
      {body}
      <div className="flex-1" />
      {symOn && (
        <div className="flex items-center gap-2 text-[11px] text-muted">
          Mirror centre
          {s.symmetry.x && <NumberField label="x" value={s.symmetry.cx} onChange={(v) => set({ symmetry: { ...s.symmetry, cx: v } })} step={0.5} width="w-10" />}
          {s.symmetry.y && <NumberField label="y" value={s.symmetry.cy} onChange={(v) => set({ symmetry: { ...s.symmetry, cy: v } })} step={0.5} width="w-10" />}
          {s.symmetry.z && <NumberField label="z" value={s.symmetry.cz} onChange={(v) => set({ symmetry: { ...s.symmetry, cz: v } })} step={0.5} width="w-10" />}
          <Button size="sm" variant="ghost" onClick={A.centerSymmetry}>Centre on model</Button>
        </div>
      )}
    </div>
  );
}

// ------------------------------------------------------------------ status bar

export function StatusBar() {
  const hover = useApp((s) => s.hover);
  const hoverBlock = useApp((s) => s.hoverBlock);
  const stats = useApp((s) => s.stats);
  const hint = useApp((s) => s.toolHint);
  const sel = useApp((s) => s.selection);
  return (
    <div className="flex h-6 shrink-0 items-center gap-4 bg-panel-2 px-3 text-[11px] text-muted">
      <span className="font-mono text-fg/80">{hover ? `x ${hover[0]}  y ${hover[1]}  z ${hover[2]}` : "—"}</span>
      {hoverBlock && <span className="truncate font-mono text-faint">{hoverBlock}</span>}
      <span className="min-w-0 flex-1 truncate text-center">{hint}</span>
      {sel && <span className="text-accent-2">sel {sel.max.map((v, i) => v - sel.min[i] + 1).join("×")}</span>}
      <span><b className="text-fg">{stats.blocks.toLocaleString()}</b> blocks</span>
      {stats.size && <span>{stats.size.join(" × ")}</span>}
      <span className="flex items-center gap-1"><Kbd>MMB</Kbd> orbit <Kbd>Shift</Kbd> pan <Kbd>Alt+Wheel</Kbd> layer <Kbd>F3</Kbd> search <Kbd>RMB</Kbd> menu</span>
    </div>
  );
}
