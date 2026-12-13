import { useEffect, useState } from "react";
import { Toaster } from "sonner";
import { MousePointerClick } from "lucide-react";
import { toast } from "sonner";
import { bootCatalog } from "@/app/boot";
import { engine } from "@/render/engine";
import { useApp, ViewKind, ToolId } from "@/state/store";
import { useLayout } from "@/layout/layout";
import * as A from "@/app/actions";
import { isTauri } from "@/app/backend";
import { toggleMaximize, toggleXray } from "@/app/commands";
import { preloadIcons } from "@/ui/BlockIcon";
import { OptionsBar, StatusBar, ToolPalette, TopBar } from "@/ui/Chrome";
import { TipProvider, Kbd } from "@/ui/kit";
import { LayoutRoot } from "@/ui/Layout";
import { CommandPalette, ContextMenu } from "@/ui/Overlays";
import { LibraryDialog } from "@/ui/Panels";
import { ProfilesDialog, SetupScreen } from "@/ui/Profiles";
import { UpdateBar } from "@/ui/UpdateBar";
import { ModelImportPanel } from "@/ui/ModelImport";
import { openModel } from "@/app/modelImport";

const TOOL_KEYS: Record<string, ToolId> = { v: "select", b: "pencil", l: "line", c: "curve", u: "shape", p: "polygon", e: "extrude", k: "fill", i: "picker", m: "measure" };
const MODE_KEYS = { "1": "place", "2": "add", "3": "erase", "4": "paint" } as const;

function onKey(e: KeyboardEvent) {
  const t = e.target as HTMLElement;
  if (t && (t.tagName === "INPUT" || t.tagName === "TEXTAREA" || t.tagName === "SELECT" || t.isContentEditable)) return;
  const s = useApp.getState();
  if (s.paletteOpen || s.libraryOpen || s.settingsOpen) return;
  if (engine.tool?.key?.(e)) { e.preventDefault(); return; }
  const k = e.key.toLowerCase();
  const ctrl = e.ctrlKey || e.metaKey;
  const handled = () => e.preventDefault();

  if (e.key === "F3" || (ctrl && k === "k")) { s.set({ paletteOpen: true }); return handled(); }
  if (ctrl && e.code === "Space") { toggleMaximize(); return handled(); }
  if (e.altKey && k === "z") { toggleXray(); return handled(); }
  if (e.code.startsWith("Numpad")) {
    const vp = engine.activeViewport();
    const map: Record<string, [ViewKind, ViewKind]> = { Numpad1: ["front", "back"], Numpad3: ["right", "left"], Numpad7: ["top", "bottom"] };
    if (map[e.code]) {
      const kind = map[e.code][ctrl ? 1 : 0];
      if (vp.is2D) engine.setView(vp.id, kind);
      else vp.snap(kind as "front");
      engine.request();
      return handled();
    }
    if (e.code === "Numpad5" && !vp.is2D) { vp.ortho3d = !vp.ortho3d; engine.request(); engine.emitNow(); return handled(); }
    if (e.code === "NumpadDecimal") { engine.frameAll(true); return handled(); }
  }
  if (ctrl) {
    if (k === "z" && e.shiftKey) { engine.editor.redo(); return handled(); }
    if (k === "z") { engine.editor.undo(); return handled(); }
    if (k === "y") { engine.editor.redo(); return handled(); }
    if (k === "s") { A.save(); return handled(); }
    if (k === "o") { s.set({ libraryOpen: true }); return handled(); }
    if (k === "n") { A.newProject(); return handled(); }
    if (k === "e" && e.shiftKey) { A.exportAs(); return handled(); }
    if (k === "e") { A.sendToGame(); return handled(); }
    if (k === "i" && e.shiftKey) { openModel(); return handled(); }
    if (k === "i") { A.importNbt(); return handled(); }
    if (k === "a") { A.selAll(); return handled(); }
    if (k === "l") { A.selLinked(s.hover); return handled(); }
    if (k === "c") { A.selCopy(); return handled(); }
    if (k === "x") { A.selCopy(true); return handled(); }
    if (k === "v") { A.startPaste(); return handled(); }
    if (k === "r" && s.selection) { A.selRotateAxis("z"); return handled(); }
    return;
  }
  if (e.altKey && k === "a") { s.set({ selection: null }); return handled(); }
  if (e.key === "Home") { engine.frameAll(); return handled(); }
  if (e.key === "Escape") { engine.tool?.cancel?.(); s.set({ selection: null, contextMenu: null }); return handled(); }
  if (e.key === "[" || e.key === "]") {
    const vp = engine.activeViewport();
    const d = e.key === "]" ? 1 : -1;
    if (vp.is2D) s.set({ slices: { ...s.slices, [vp.axis]: s.slices[vp.axis] + d * vp.sign } });
    else s.set({ workplane: s.workplane + d });
    return handled();
  }
  if (s.selection) {
    const step = e.shiftKey ? 10 : 1;
    const nudge: Record<string, [number, number, number]> = {
      ArrowLeft: [-step, 0, 0], ArrowRight: [step, 0, 0], ArrowUp: [0, 0, -step], ArrowDown: [0, 0, step], PageUp: [0, step, 0], PageDown: [0, -step, 0],
    };
    if (nudge[e.key]) { A.selNudge(...nudge[e.key]); return handled(); }
    if (k === "g") { A.startGrab(false); return handled(); }
    if (k === "d" && e.shiftKey) { A.startGrab(true); return handled(); }
    if (k === "a" && e.shiftKey) { A.selArray(); return handled(); }
    if (e.key === "Delete" || (k === "x" && !e.shiftKey)) { A.selDelete(); return handled(); }
    if (k === "x" && e.shiftKey) { A.selFlip("x"); return handled(); }
    if (k === "z" && e.shiftKey) { A.selFlip("z"); return handled(); }
    if (k === "f") { A.selFill(e.shiftKey ? "paint" : "place"); return handled(); }
    if (k === "h") { A.selHollow(); return handled(); }
    if (k === "r") { A.selRotateAxis(e.shiftKey ? "x" : "y"); return handled(); }
  }
  if (!e.altKey && !e.shiftKey && TOOL_KEYS[k]) { s.setTool(TOOL_KEYS[k]); return handled(); }
  if (!e.altKey && MODE_KEYS[e.key as keyof typeof MODE_KEYS] && !e.code.startsWith("Numpad")) { s.set({ mode: MODE_KEYS[e.key as keyof typeof MODE_KEYS] }); return handled(); }
}

export default function App() {
  const [ready, setReady] = useState(false);
  const [setup, setSetup] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  useEffect(() => {
    bootCatalog()
      .then(async (r) => {
        if (r === "setup") { setSetup(true); return; }
        await preloadIcons();
        setReady(true);
        A.loadSettings().catch(() => {});
        const sc = sessionStorage.getItem("ss.scanned");
        if (sc) {
          sessionStorage.removeItem("ss.scanned");
          const x = JSON.parse(sc);
          toast.success(`Blocks from ${x.label}: ${x.blocks.toLocaleString()} blocks, ${x.textures.toLocaleString()} textures`, {
            description: (x.vanilla ? "" : "Minecraft's own jar was not found: vanilla blocks are missing. ") + (x.missing?.length ? `Not installed: ${x.missing.join(", ")}.` : ""), duration: 8000 });
        }
      })
      .catch((e) => setErr(String(e)));
  }, []);
  useEffect(() => {
    if (!ready) return;
    A.activateTool();
    const unsub = useApp.subscribe((s, p) => { if (s.tool !== p.tool) A.activateTool(); });
    const unEdit = engine.editor.onChange(() => useApp.getState().set({ editVersion: useApp.getState().editVersion + 1 }));
    window.addEventListener("keydown", onKey);
    let unClose: (() => void) | null = null;
    if (isTauri) {
      import("@tauri-apps/api/window").then(({ getCurrentWindow }) =>
        getCurrentWindow().onCloseRequested((ev) => {
          if (useApp.getState().dirty && !window.confirm("You have unsaved changes. Close Schem Studio anyway?")) ev.preventDefault();
        }).then((u) => { unClose = u; }));
    }
    return () => { unsub(); unEdit(); unClose?.(); window.removeEventListener("keydown", onKey); };
  }, [ready]);
  if (err) return <div className="grid h-full place-items-center text-danger">Could not load the block catalog: {err}</div>;
  if (setup) {
    return (
      <TipProvider>
        <div className="flex h-full flex-col"><UpdateBar /><div className="min-h-0 flex-1"><SetupScreen /></div></div>
        <Toaster theme="dark" position="bottom-right" toastOptions={{ style: { background: "#303030", border: "1px solid #3d3d3d", color: "#e5e5e5", borderRadius: 6 } }} />
      </TipProvider>
    );
  }
  if (!ready) {
    return (
      <div className="grid h-full place-items-center bg-panel">
        <div className="text-center">
          <div className="mx-auto mb-3 h-7 w-7 animate-spin rounded-full border-2 border-line-2 border-t-accent" />
          <div className="text-xs text-muted">Loading block catalog…</div>
        </div>
      </div>
    );
  }
  return (
    <TipProvider>
      <div className="flex h-full flex-col bg-gap">
        <UpdateBar />
        <TopBar />
        <OptionsBar />
        <div className="flex min-h-0 flex-1">
          <ToolPalette />
          <div className="relative flex min-w-0 flex-1">
            <LayoutRoot />
            <EmptyHint />
          </div>
        </div>
        <StatusBar />
      </div>
      <LibraryDialog />
      <ProfilesDialog />
      <ModelImportPanel />
      <ContextMenu />
      <CommandPalette />
      <Toaster theme="dark" position="bottom-right" toastOptions={{ style: { background: "#303030", border: "1px solid #3d3d3d", color: "#e5e5e5", borderRadius: 6 } }} />
    </TipProvider>
  );
}

function EmptyHint() {
  const blocks = useApp((s) => s.stats.blocks);
  const ws = useLayout((s) => s.workspace);
  void ws;
  if (blocks) return null;
  return (
    <div className="pointer-events-none absolute bottom-6 left-1/2 -translate-x-1/2">
      <div className="anim-in flex items-center gap-3 rounded-[6px] border border-[#3d3d3d] bg-panel/95 px-4 py-2.5 text-[11.5px] text-muted shadow-2xl">
        <MousePointerClick size={17} className="text-accent-2" />
        <div>
          Pick a block, then draw: <Kbd>U</Kbd> shapes in the <b className="text-fg">Top</b> view (drag), <Kbd>B</Kbd> brush, <Kbd>L</Kbd> lines, <Kbd>C</Kbd> curves, <Kbd>E</Kbd> extrude faces.
          <br />Middle mouse orbits, wheel zooms to the cursor, <Kbd>Alt+wheel</Kbd> changes the layer, <Kbd>F3</Kbd> finds any operation, right click opens the menu.
        </div>
      </div>
    </div>
  );
}
