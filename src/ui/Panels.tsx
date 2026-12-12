import { useEffect, useMemo, useState } from "react";
import { Box, FolderOpen, Plus, RefreshCw, Replace, Search, Trash2 } from "lucide-react";
import { toast } from "sonner";
import { resolveBlock } from "@/core/blocks";
import { assemblerSpot } from "@/core/schematic";
import { engine } from "@/render/engine";
import { useApp } from "@/state/store";
import * as A from "@/app/actions";
import * as be from "@/app/backend";
import { BlockIcon } from "./BlockIcon";
import { Button, Dialog, Input, Kbd, Tip, cn } from "./kit";

function Stat({ label, value }: { label: string; value: React.ReactNode }) {
  return (
    <div className="rounded-[4px] bg-bg px-2.5 py-1.5">
      <div className="text-[10px] uppercase tracking-wide text-faint">{label}</div>
      <div className="mt-0.5 font-mono text-xs">{value}</div>
    </div>
  );
}

function Section({ title, children, right }: { title: string; children: React.ReactNode; right?: React.ReactNode }) {
  return (
    <div className="overflow-hidden rounded-[4px] bg-raised/40">
      <div className="flex h-6 items-center bg-raised/70 px-2 text-[11px] font-semibold text-fg/85">{title}<span className="ml-auto font-normal text-faint">{right}</span></div>
      <div className="p-2">{children}</div>
    </div>
  );
}

export function ModelPanel() {
  const stats = useApp((s) => s.stats);
  const opts = useApp((s) => s.exportOpts);
  const pick = useApp((s) => s.pickBlock);
  const active = useApp((s) => s.activeBlock);
  const mats = useMemo(() => engine.world.materials(), [stats]); // eslint-disable-line react-hooks/exhaustive-deps
  const asm = useMemo(() => (opts.assembler ? assemblerSpot(engine.world) : null), [stats, opts.assembler]); // eslint-disable-line react-hooks/exhaustive-deps
  return (
    <div className="space-y-2 p-2">
      <div className="grid grid-cols-2 gap-1.5">
        <Stat label="Blocks" value={stats.blocks.toLocaleString()} />
        <Stat label="Size x·y·z" value={stats.size ? stats.size.join(" × ") : "—"} />
        <Stat label="Block types" value={mats.length} />
        <Stat label="Min corner" value={stats.min ? stats.min.join(" ") : "—"} />
      </div>
      <Section title="Added on export">
        <ul className="space-y-0.5 text-[11.5px] text-muted">
          <li><span className={opts.glue ? "text-ok" : "text-faint"}>{opts.glue ? "✓" : "✗"}</span> Honey glue box over the whole craft</li>
          <li><span className={opts.assembler ? "text-ok" : "text-faint"}>{opts.assembler ? "✓" : "✗"}</span> Physics assembler {asm && <span className="font-mono text-fg">{asm.join(" ")}</span>}</li>
        </ul>
      </Section>
      <Section title="Materials" right="click = use · ⇄ = replace with active">
        <div className="space-y-px">
          {mats.map(([k, n]) => {
            const b = resolveBlock(k);
            return (
              <div key={k} className="group flex items-center gap-2 rounded-[3px] px-1 py-0.5 hover:bg-raised">
                <button onClick={() => pick(k)} className="flex min-w-0 flex-1 items-center gap-2 text-left">
                  <BlockIcon blockKey={k} size={22} />
                  <span className="min-w-0 flex-1 truncate text-[11.5px]">{b.name}{!b.known && <span className="ml-1 text-faint">(flat)</span>}</span>
                </button>
                <span className="font-mono text-[10.5px] text-muted">{n.toLocaleString()}</span>
                <Tip label={`Replace all with ${resolveBlock(active).name}`}>
                  <button onClick={() => A.replaceMaterial(k)} className="grid h-5 w-5 place-items-center rounded text-faint opacity-0 hover:bg-accent hover:text-white group-hover:opacity-100"><Replace size={11} /></button>
                </Tip>
              </div>
            );
          })}
          {!mats.length && <div className="py-5 text-center text-[11.5px] text-faint">Empty model. Pick a block and draw.</div>}
        </div>
      </Section>
      <div className="flex flex-wrap gap-1.5">
        <Button size="sm" onClick={() => engine.frameAll()}>Frame</Button>
        <Button size="sm" onClick={A.selAll}>Select all</Button>
        <Button size="sm" onClick={() => A.importNbt()}>Import .nbt…</Button>
      </div>
    </div>
  );
}

export function HistoryPanel() {
  const v = useApp((s) => s.editVersion);
  void v;
  const ed = engine.editor;
  const done = ed.undoStack.map((o) => o.label);
  const undone = [...ed.redoStack].reverse().map((o) => o.label);
  const Row = ({ label, i, current, future }: { label: string; i: number; current?: boolean; future?: boolean }) => (
    <button onClick={() => A.historyJump(i)} className={cn("flex h-6 w-full items-center gap-2 rounded-[3px] px-2 text-left text-[11.5px]", current ? "bg-accent text-white" : future ? "text-faint hover:bg-raised" : "text-fg hover:bg-raised")}>
      <span className="w-6 text-right font-mono text-[10px] opacity-60">{i}</span>{label}
    </button>
  );
  return (
    <div className="space-y-px p-2">
      <Row label="Original" i={0} current={done.length === 0} />
      {done.map((l, i) => <Row key={`d${i}`} label={l} i={i + 1} current={i === done.length - 1} />)}
      {undone.map((l, i) => <Row key={`u${i}`} label={l} i={done.length + i + 1} future />)}
      <div className="pt-2 text-[10.5px] text-faint">Click a step to go back (or forward) to it. Ctrl+Z / Ctrl+Shift+Z.</div>
    </div>
  );
}

const KEYS: [string, string, string][] = [
  ["Tools", "V B L C U P E K I M", "Select, Brush, Line, Curve, Shape, Polygon, Extrude, Fill, Pick, Measure"],
  ["Tools", "1 2 3 4", "Mode: place, add, erase, paint"],
  ["Tools", "Ctrl + click", "Erase with any tool"],
  ["View", "Middle drag · Alt+drag", "Orbit around the point under the cursor (3D) · pan (2D)"],
  ["View", "Shift + middle drag", "Pan"],
  ["View", "Right drag", "Orbit (3D) · pan (2D)"],
  ["View", "Wheel", "Zoom toward the cursor"],
  ["View", "Ctrl+wheel · Shift+wheel", "Pan sideways · up/down"],
  ["View", "Alt+wheel · [ ]", "Slice layer (2D) · workplane (3D)"],
  ["View", "Numpad 1 3 7 (+Ctrl)", "Front, right, top (opposite)"],
  ["View", "Numpad 5 · Alt+Z", "Perspective/ortho · X-ray"],
  ["View", "Home · Numpad .", "Frame all · frame selection"],
  ["Area", "Ctrl+Space", "Maximize / restore the area under focus"],
  ["Area", "⋯ menu · drag edges", "Split, close, resize areas; editor type menu on the left"],
  ["Select", "Click · Shift+click", "Select a block · grow the selection"],
  ["Select", "Ctrl+A · Alt+A · Ctrl+L", "All · none · linked (under cursor)"],
  ["Selection", "G · Shift+D", "Move · duplicate (X/Y/Z lock, click/Enter to drop)"],
  ["Selection", "R · Shift+R · Ctrl+R", "Rotate 90° around Y · X · Z"],
  ["Selection", "Shift+A", "Array (count + offset in the redo panel)"],
  ["Selection", "X/Del · F · Shift+F · H", "Delete · fill · replace · hollow"],
  ["Selection", "Ctrl+C X V · arrows · PgUp/Dn", "Copy, cut, paste · nudge (Shift = 10)"],
  ["General", "F3 · right click", "Search every operation · context menu"],
  ["General", "Ctrl+Z · Ctrl+Shift+Z", "Undo · redo"],
  ["General", "Ctrl+S O N · Ctrl+E · Ctrl+I", "Save, library, new · send to game · import"],
];

export function HelpPanel() {
  let last = "";
  return (
    <div className="space-y-px p-2">
      {KEYS.map(([g, k, d]) => {
        const head = g !== last;
        last = g;
        return (
          <div key={k + d}>
            {head && <div className="mb-0.5 mt-2 px-1 text-[10.5px] font-semibold uppercase tracking-wide text-faint first:mt-0">{g}</div>}
            <div className="flex items-start justify-between gap-3 rounded-[3px] px-1.5 py-1 hover:bg-raised">
              <Kbd className="shrink-0">{k}</Kbd>
              <span className="text-right text-[11.5px] text-muted">{d}</span>
            </div>
          </div>
        );
      })}
    </div>
  );
}

// ------------------------------------------------------------------ library

export function LibraryDialog() {
  const open = useApp((s) => s.libraryOpen);
  const set = useApp((s) => s.set);
  const current = useApp((s) => s.projectId);
  const [items, setItems] = useState<be.ProjectInfo[]>([]);
  const [q, setQ] = useState("");
  const [dir, setDir] = useState("");
  const refresh = () => be.listProjects().then(setItems).catch((e) => toast.error(String(e)));
  useEffect(() => {
    if (open) { refresh(); be.libraryDir().then(setDir); }
  }, [open]);
  const shown = items.filter((p) => p.name.toLowerCase().includes(q.toLowerCase()));
  return (
    <Dialog open={open} onOpenChange={(v) => set({ libraryOpen: v })} title="Library" description="Projects saved in Schem Studio" className="w-[880px]">
      <div className="mb-3 flex items-center gap-1.5">
        <div className="relative flex-1">
          <Search size={13} className="pointer-events-none absolute left-2.5 top-1/2 -translate-y-1/2 text-faint" />
          <Input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search projects…" className="pl-8" onKeyDown={(e) => e.stopPropagation()} />
        </div>
        <Button onClick={refresh}><RefreshCw size={13} /></Button>
        <Button onClick={() => be.openPath(dir)}><FolderOpen size={13} /> Folder</Button>
        <Button variant="primary" onClick={() => { A.newProject(); set({ libraryOpen: false }); }}><Plus size={13} /> New</Button>
      </div>
      <div className="grid grid-cols-3 gap-2.5">
        {shown.map((p) => <ProjectCard key={p.id} p={p} current={p.id === current} onDeleted={refresh} />)}
      </div>
      {!shown.length && (
        <div className="py-16 text-center text-[13px] text-faint">
          {items.length ? "No project matches." : "No saved projects yet. Press Ctrl+S to save the current one."}
        </div>
      )}
      <div className="mt-3 truncate font-mono text-[10.5px] text-faint">{dir}</div>
    </Dialog>
  );
}

function ProjectCard({ p, current, onDeleted }: { p: be.ProjectInfo; current: boolean; onDeleted: () => void }) {
  const [thumb, setThumb] = useState<string | null>(null);
  useEffect(() => { if (p.has_thumb) be.loadThumb(p.id, p.modified).then(setThumb); }, [p.id, p.modified, p.has_thumb]);
  return (
    <div className={cn("group overflow-hidden rounded-[6px] border bg-panel-2 transition-colors", current ? "border-sel" : "border-line hover:border-line-2")}>
      <button className="block w-full" onClick={() => A.open(p.id, p.name)}>
        <div className="aspect-[4/3] w-full bg-[#393939]">
          {thumb ? <img src={thumb} className="h-full w-full object-cover" /> : <div className="grid h-full place-items-center text-faint"><Box size={26} /></div>}
        </div>
      </button>
      <div className="flex items-center gap-2 px-2.5 py-1.5">
        <div className="min-w-0 flex-1">
          <div className="truncate text-xs font-medium">{p.name}</div>
          <div className="text-[10.5px] text-faint">{p.blocks.toLocaleString()} blocks · {new Date(p.modified).toLocaleDateString()} {new Date(p.modified).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" })}</div>
        </div>
        <Button variant="ghost" size="iconSm" className="opacity-0 group-hover:opacity-100" onClick={async () => {
          if (!window.confirm(`Delete "${p.name}"?`)) return;
          await be.deleteProject(p.id);
          onDeleted();
        }}><Trash2 size={13} /></Button>
      </div>
    </div>
  );
}
