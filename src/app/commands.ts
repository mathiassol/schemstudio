// Every operation in one registry: the F3 command search, menus and the right-click menu use it.
import { engine } from "@/render/engine";
import { useLayout, PRESETS } from "@/layout/layout";
import { ToolId, useApp } from "@/state/store";
import * as A from "./actions";

export interface Command {
  id: string;
  label: string;
  group: string;
  keys?: string;
  run: () => void;
  when?: () => boolean;
}

const st = () => useApp.getState();
const hasSel = () => !!st().selection;

const tool = (id: ToolId, label: string, keys: string): Command => ({ id: `tool.${id}`, label: `${label} tool`, group: "Tools", keys, run: () => st().setTool(id) });

export function toggleXray() {
  const vp = engine.activeViewport();
  vp.xray = !vp.xray;
  engine.request();
  engine.emitNow();
}

export function toggleMaximize() {
  const L = useLayout.getState();
  L.toggleMax(L.activeArea);
}

export const COMMANDS: Command[] = [
  // file
  { id: "file.new", label: "New project", group: "File", keys: "Ctrl+N", run: A.newProject },
  { id: "file.save", label: "Save to library", group: "File", keys: "Ctrl+S", run: () => void A.save() },
  { id: "file.library", label: "Open library", group: "File", keys: "Ctrl+O", run: () => st().set({ libraryOpen: true }) },
  { id: "file.import", label: "Import .nbt schematic", group: "File", keys: "Ctrl+I", run: () => void A.importNbt() },
  { id: "file.model", label: "3D model → blocks (glb, obj, stl, fbx)", group: "File", keys: "Ctrl+Shift+I", run: () => void import("./modelImport").then((m) => m.openModel()) },
  { id: "file.export", label: "Export .nbt as…", group: "File", keys: "Ctrl+Shift+E", run: () => void A.exportAs() },
  { id: "file.send", label: "Send to game", group: "File", keys: "Ctrl+E", run: () => void A.sendToGame() },
  { id: "file.folder", label: "Choose game folder…", group: "File", run: () => st().set({ settingsOpen: true }) },
  // edit
  { id: "edit.undo", label: "Undo", group: "Edit", keys: "Ctrl+Z", run: () => engine.editor.undo() },
  { id: "edit.redo", label: "Redo", group: "Edit", keys: "Ctrl+Shift+Z", run: () => engine.editor.redo() },
  { id: "sel.all", label: "Select all", group: "Select", keys: "Ctrl+A", run: A.selAll },
  { id: "sel.none", label: "Deselect", group: "Select", keys: "Alt+A", run: () => st().set({ selection: null }) },
  { id: "sel.linked", label: "Select linked (under cursor)", group: "Select", keys: "Ctrl+L", run: () => A.selLinked(st().hover) },
  { id: "sel.grab", label: "Move selection", group: "Selection", keys: "G", run: () => A.startGrab(false), when: hasSel },
  { id: "sel.dup", label: "Duplicate selection", group: "Selection", keys: "Shift+D", run: () => A.startGrab(true), when: hasSel },
  { id: "sel.array", label: "Array (repeat)", group: "Selection", keys: "Shift+A", run: A.selArray, when: hasSel },
  { id: "sel.delete", label: "Delete", group: "Selection", keys: "X / Del", run: A.selDelete, when: hasSel },
  { id: "sel.fill", label: "Fill with active block", group: "Selection", keys: "F", run: () => A.selFill(), when: hasSel },
  { id: "sel.replace", label: "Replace with active block", group: "Selection", keys: "Shift+F", run: () => A.selFill("paint"), when: hasSel },
  { id: "sel.hollow", label: "Hollow out", group: "Selection", keys: "H", run: A.selHollow, when: hasSel },
  { id: "sel.rotY", label: "Rotate 90° around Y (yaw)", group: "Selection", keys: "R", run: () => A.selRotateAxis("y"), when: hasSel },
  { id: "sel.rotX", label: "Rotate 90° around X (pitch)", group: "Selection", keys: "Shift+R", run: () => A.selRotateAxis("x"), when: hasSel },
  { id: "sel.rotZ", label: "Rotate 90° around Z (roll)", group: "Selection", keys: "Ctrl+R", run: () => A.selRotateAxis("z"), when: hasSel },
  { id: "sel.flipX", label: "Flip east-west", group: "Selection", keys: "Shift+X", run: () => A.selFlip("x"), when: hasSel },
  { id: "sel.flipZ", label: "Flip north-south", group: "Selection", keys: "Shift+Z", run: () => A.selFlip("z"), when: hasSel },
  { id: "sel.scale2", label: "Scale ×2", group: "Selection", run: () => A.selScale(2), when: hasSel },
  { id: "sel.scale3", label: "Scale ×3", group: "Selection", run: () => A.selScale(3), when: hasSel },
  { id: "sel.scaleH", label: "Scale ×½", group: "Selection", run: () => A.selScale(0.5), when: hasSel },
  { id: "sel.copy", label: "Copy", group: "Selection", keys: "Ctrl+C", run: () => A.selCopy(), when: hasSel },
  { id: "sel.cut", label: "Cut", group: "Selection", keys: "Ctrl+X", run: () => A.selCopy(true), when: hasSel },
  { id: "sel.paste", label: "Paste", group: "Selection", keys: "Ctrl+V", run: A.startPaste },
  // tools
  tool("select", "Select", "V"), tool("pencil", "Brush", "B"), tool("line", "Line", "L"), tool("curve", "Curve", "C"),
  tool("shape", "Shape", "U"), tool("polygon", "Polygon", "P"), tool("extrude", "Extrude (push/pull)", "E"),
  tool("fill", "Fill", "K"), tool("picker", "Pick block", "I"), tool("measure", "Measure", "M"),
  { id: "mode.place", label: "Mode: place", group: "Mode", keys: "1", run: () => st().set({ mode: "place" }) },
  { id: "mode.add", label: "Mode: add (empty space only)", group: "Mode", keys: "2", run: () => st().set({ mode: "add" }) },
  { id: "mode.erase", label: "Mode: erase", group: "Mode", keys: "3", run: () => st().set({ mode: "erase" }) },
  { id: "mode.paint", label: "Mode: paint", group: "Mode", keys: "4", run: () => st().set({ mode: "paint" }) },
  { id: "mir.x", label: "Toggle mirror X", group: "Mirror", run: () => st().set({ symmetry: { ...st().symmetry, x: !st().symmetry.x } }) },
  { id: "mir.y", label: "Toggle mirror Y", group: "Mirror", run: () => st().set({ symmetry: { ...st().symmetry, y: !st().symmetry.y } }) },
  { id: "mir.z", label: "Toggle mirror Z", group: "Mirror", run: () => st().set({ symmetry: { ...st().symmetry, z: !st().symmetry.z } }) },
  { id: "mir.center", label: "Mirror centre on model / selection", group: "Mirror", run: A.centerSymmetry },
  // view
  { id: "view.frame", label: "Frame all", group: "View", keys: "Home", run: () => engine.frameAll() },
  { id: "view.frameSel", label: "Frame selection", group: "View", keys: "Numpad .", run: () => engine.frameAll(true) },
  { id: "view.xray", label: "Toggle X-ray", group: "View", keys: "Alt+Z", run: toggleXray },
  { id: "view.grid", label: "Toggle grid", group: "View", run: () => st().set({ showGrid: !st().showGrid }) },
  { id: "view.extras", label: "Toggle glue / assembler preview", group: "View", run: () => st().set({ showExtras: !st().showExtras }) },
  { id: "view.max", label: "Maximize area", group: "Area", keys: "Ctrl+Space", run: toggleMaximize },
  { id: "area.splitV", label: "Split area vertically", group: "Area", run: () => useLayout.getState().split(useLayout.getState().activeArea, "row") },
  { id: "area.splitH", label: "Split area horizontally", group: "Area", run: () => useLayout.getState().split(useLayout.getState().activeArea, "col") },
  { id: "area.close", label: "Close area", group: "Area", run: () => useLayout.getState().close(useLayout.getState().activeArea) },
  { id: "area.reset", label: "Reset workspace layout", group: "Area", run: () => useLayout.getState().resetWorkspace() },
  ...Object.entries(PRESETS).map(([k, p]) => ({ id: `ws.${k}`, label: `Workspace: ${p.label}`, group: "Workspace", run: () => useLayout.getState().setWorkspace(k) })),
];

export function runCommand(id: string) {
  COMMANDS.find((c) => c.id === id)?.run();
}
