// Redo panel ("Adjust Last Operation"), right-click context menu, F3 command search.
import { useEffect, useMemo, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { ChevronDown, ChevronRight, Search } from "lucide-react";
import { adjust, useLastOp } from "@/app/lastop";
import { COMMANDS, Command } from "@/app/commands";
import * as A from "@/app/actions";
import { engine } from "@/render/engine";
import { useApp } from "@/state/store";
import { resolveBlock } from "@/core/blocks";
import { BlockIcon } from "./BlockIcon";
import { NumberField, Switch, cn } from "./kit";

// ------------------------------------------------------------------ adjust last operation

export function RedoPanel() {
  const op = useLastOp((s) => s.op);
  const open = useLastOp((s) => s.open);
  const set = useLastOp((s) => s.set);
  if (!op) return null;
  const groups: { name: string | null; fields: typeof op.fields }[] = [];
  for (const f of op.fields) {
    const g = groups.find((x) => x.name === (f.group ?? null) && f.group);
    if (g) g.fields.push(f);
    else groups.push({ name: f.group ?? null, fields: [f] });
  }
  return (
    <div className="pointer-events-auto absolute bottom-2 left-2 w-[232px] overflow-hidden rounded-[6px] border border-[#3d3d3d] bg-panel/95 shadow-2xl backdrop-blur-sm">
      <button className="flex h-7 w-full items-center gap-1.5 bg-panel-2 px-2 text-[11.5px] font-semibold" onClick={() => set({ open: !open })}>
        {open ? <ChevronDown size={13} /> : <ChevronRight size={13} />} {op.label}
        <span className="ml-auto text-[10px] font-normal text-faint">adjust last operation</span>
      </button>
      {open && (
        <div className="space-y-1.5 p-2">
          {groups.map((g, i) => (
            <div key={i} className={cn(g.name && "grid grid-cols-[52px_1fr] items-center gap-1.5")}>
              {g.name && <span className="text-right text-[11px] text-muted">{g.name}</span>}
              <div className={cn(g.name ? "flex gap-1" : "space-y-1.5")}>
                {g.fields.map((f) => {
                  const v = op.values[f.key];
                  if (f.type === "bool") return <div key={f.key} className="pl-[58px]"><Switch checked={!!v} onChange={(x) => adjust(f.key, x)} label={f.label} /></div>;
                  if (f.type === "select")
                    return (
                      <label key={f.key} className="grid grid-cols-[52px_1fr] items-center gap-1.5">
                        <span className="text-right text-[11px] text-muted">{f.label}</span>
                        <select value={String(v)} onChange={(e) => adjust(f.key, e.target.value)} className="bwidget h-6 rounded-[4px] border border-line px-1 text-xs text-fg outline-none">
                          {f.options!.map((o) => <option key={o.v} value={o.v} className="bg-[#232323]">{o.label}</option>)}
                        </select>
                      </label>
                    );
                  const nf = <NumberField value={v as number} min={f.min} max={f.max} step={f.step ?? 1} onChange={(x) => adjust(f.key, f.type === "int" ? Math.round(x) : x)} width={g.name ? "w-6" : "w-10"} />;
                  return g.name ? (
                    <div key={f.key} className="flex flex-1 flex-col items-center"><span className={cn("text-[9.5px] font-bold", f.label === "X" ? "text-axis-x" : f.label === "Y" ? "text-axis-y" : "text-axis-z")}>{f.label}</span>{nf}</div>
                  ) : (
                    <label key={f.key} className="grid grid-cols-[52px_1fr] items-center gap-1.5"><span className="text-right text-[11px] text-muted">{f.label}</span>{nf}</label>
                  );
                })}
              </div>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}

// ------------------------------------------------------------------ context menu

export function ContextMenu() {
  const cm = useApp((s) => s.contextMenu);
  const sel = useApp((s) => s.selection);
  const set = useApp((s) => s.set);
  const ref = useRef<HTMLDivElement>(null);
  const [pos, setPos] = useState<[number, number]>([0, 0]);
  useEffect(() => {
    if (!cm) return;
    const close = (e: MouseEvent | KeyboardEvent) => {
      if (e instanceof KeyboardEvent && e.key !== "Escape") return;
      if (e instanceof KeyboardEvent) { e.stopImmediatePropagation(); e.preventDefault(); } // Esc closes the menu only
      if (e instanceof MouseEvent && ref.current?.contains(e.target as Node)) return;
      set({ contextMenu: null });
    };
    window.addEventListener("pointerdown", close, true);
    window.addEventListener("keydown", close, true);
    return () => { window.removeEventListener("pointerdown", close, true); window.removeEventListener("keydown", close, true); };
  }, [cm, set]);
  useEffect(() => {
    if (!cm || !ref.current) return;
    const r = ref.current.getBoundingClientRect();
    setPos([Math.min(cm.x, window.innerWidth - r.width - 6), Math.min(cm.y, window.innerHeight - r.height - 6)]);
  }, [cm]);
  if (!cm) return null;
  const key = cm.target ? engine.world.palette[engine.world.get(...cm.target)] : null;
  const go = (f: () => void) => () => { set({ contextMenu: null }); f(); };
  const Item = ({ label, keys, onClick, disabled }: { label: string; keys?: string; onClick: () => void; disabled?: boolean }) => (
    <button disabled={disabled} onClick={go(onClick)} className="flex h-6 w-full items-center rounded-[3px] px-2 text-left text-xs hover:bg-accent hover:text-white disabled:opacity-35 disabled:hover:bg-transparent">
      <span className="flex-1">{label}</span>{keys && <span className="pl-4 text-[10.5px] text-faint">{keys}</span>}
    </button>
  );
  const Sep = () => <div className="my-1 h-px bg-[#2c2c2c]" />;
  return createPortal(
    <div ref={ref} className="anim-in fixed z-50 w-60 rounded-[6px] border border-[#3d3d3d] bg-[#181818] p-1 shadow-2xl" style={{ left: pos[0] || cm.x, top: pos[1] || cm.y }}>
      {key && (
        <div className="mb-1 flex items-center gap-2 rounded-[3px] bg-[#232323] px-2 py-1.5">
          <BlockIcon blockKey={key} size={22} />
          <div className="min-w-0"><div className="truncate text-xs font-medium">{resolveBlock(key).name}</div><div className="font-mono text-[10px] text-faint">{cm.target!.join(" ")}</div></div>
        </div>
      )}
      <Item label="Use this block" keys="I" disabled={!key} onClick={() => key && useApp.getState().pickBlock(key)} />
      <Item label="Select linked" keys="Ctrl+L" disabled={!key} onClick={() => A.selLinked(cm.target)} />
      <Item label="Set workplane here" onClick={() => A.setWorkplaneAt(cm.target ?? cm.place)} />
      <Item label="Set mirror centre here" onClick={() => A.setMirrorAt(cm.target ?? cm.place)} />
      <Sep />
      {sel ? (
        <>
          <Item label="Move" keys="G" onClick={() => A.startGrab(false)} />
          <Item label="Duplicate" keys="Shift+D" onClick={() => A.startGrab(true)} />
          <Item label="Array…" keys="Shift+A" onClick={A.selArray} />
          <Item label="Rotate 90° (Y)" keys="R" onClick={() => A.selRotateAxis("y")} />
          <Item label="Fill with active block" keys="F" onClick={() => A.selFill()} />
          <Item label="Hollow out" keys="H" onClick={A.selHollow} />
          <Item label="Copy" keys="Ctrl+C" onClick={() => A.selCopy()} />
          <Item label="Delete" keys="X" onClick={A.selDelete} />
          <Sep />
        </>
      ) : null}
      <Item label="Paste here" keys="Ctrl+V" onClick={A.startPaste} />
      <Item label="Frame all" keys="Home" onClick={() => engine.frameAll()} />
      <Item label="Frame selection" keys="Numpad ." disabled={!sel} onClick={() => engine.frameAll(true)} />
      <Item label="Search commands…" keys="F3" onClick={() => set({ paletteOpen: true })} />
    </div>,
    document.body,
  );
}

// ------------------------------------------------------------------ F3 command search

export function CommandPalette() {
  const open = useApp((s) => s.paletteOpen);
  const set = useApp((s) => s.set);
  const [q, setQ] = useState("");
  const [i, setI] = useState(0);
  const list = useMemo(() => {
    const w = q.toLowerCase().split(/\s+/).filter(Boolean);
    const hits = COMMANDS.filter((c) => w.every((x) => `${c.group} ${c.label} ${c.keys ?? ""}`.toLowerCase().includes(x)));
    return hits.map((c) => ({ c, ok: !c.when || c.when() })).sort((a, b) => Number(b.ok) - Number(a.ok));
  }, [q, open]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => { if (open) { setQ(""); setI(0); } }, [open]);
  useEffect(() => setI(0), [q]);
  if (!open) return null;
  const run = (it: { c: Command; ok: boolean } | undefined) => { if (!it || !it.ok) return; set({ paletteOpen: false }); setTimeout(() => it.c.run(), 0); };
  return createPortal(
    <div className="fixed inset-0 z-50 bg-black/30" onPointerDown={() => set({ paletteOpen: false })}>
      <div className="anim-in mx-auto mt-[12vh] w-[520px] overflow-hidden rounded-[8px] border border-[#3d3d3d] bg-[#181818] shadow-2xl" onPointerDown={(e) => e.stopPropagation()}>
        <div className="flex items-center gap-2 border-b border-[#2c2c2c] px-3">
          <Search size={14} className="text-faint" />
          <input
            autoFocus
            value={q}
            onChange={(e) => setQ(e.target.value)}
            placeholder="Search for any operation…"
            className="h-10 flex-1 bg-transparent text-[13px] text-fg outline-none placeholder:text-faint"
            onKeyDown={(e) => {
              e.stopPropagation();
              if (e.key === "Escape") set({ paletteOpen: false });
              if (e.key === "ArrowDown") { e.preventDefault(); setI((x) => Math.min(list.length - 1, x + 1)); }
              if (e.key === "ArrowUp") { e.preventDefault(); setI((x) => Math.max(0, x - 1)); }
              if (e.key === "Enter") run(list[i]);
            }}
          />
        </div>
        <div className="max-h-[50vh] overflow-y-auto p-1">
          {list.map(({ c, ok }, k) => (
            <button key={c.id} onMouseEnter={() => setI(k)} onClick={() => run({ c, ok })} className={cn("flex h-7 w-full items-center gap-2 rounded-[3px] px-2 text-left text-xs", k === i && ok ? "bg-accent text-white" : k === i ? "bg-raised text-faint" : ok ? "text-fg" : "text-faint")}>
              <span className={cn("w-20 shrink-0 text-[10.5px]", k === i && ok ? "text-white/70" : "text-faint")}>{c.group}</span>
              <span className="flex-1">{c.label}{!ok && <span className="ml-2 text-[10px] italic">needs a selection</span>}</span>
              {c.keys && <span className={cn("text-[10.5px]", k === i && ok ? "text-white/80" : "text-faint")}>{c.keys}</span>}
            </button>
          ))}
          {!list.length && <div className="py-6 text-center text-xs text-faint">No operation matches “{q}”</div>}
        </div>
      </div>
    </div>,
    document.body,
  );
}
