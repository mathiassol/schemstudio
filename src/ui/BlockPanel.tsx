import { useEffect, useMemo, useRef, useState } from "react";
import { useVirtualizer } from "@tanstack/react-virtual";
import { Search, X } from "lucide-react";
import { BlockDef, getCatalog, resolveBlock, searchBlocks } from "@/core/blocks";
import { engine } from "@/render/engine";
import { useApp } from "@/state/store";
import { BlockIcon } from "./BlockIcon";
import { Input, Tip, cn } from "./kit";

const CELL = 52;

function prettyMod(m: string) {
  return m === "minecraft" ? "Minecraft" : m.replace(/_/g, " ").replace(/\b\w/g, (c) => c.toUpperCase());
}

export function BlockPanel() {
  const [q, setQ] = useState("");
  const [mod, setMod] = useState<string>("all");
  const active = useApp((s) => s.activeBlock);
  const recent = useApp((s) => s.recent);
  const pickBlock = useApp((s) => s.pickBlock);
  const stats = useApp((s) => s.stats);
  const inputRef = useRef<HTMLInputElement>(null);

  const mods = useMemo(() => {
    const n = new Map<string, number>();
    for (const b of getCatalog().blocks) n.set(b.mod, (n.get(b.mod) ?? 0) + 1);
    return [...n.entries()].sort((a, b) => (a[0] === "minecraft" ? -1 : b[0] === "minecraft" ? 1 : b[1] - a[1]));
  }, []);

  const list = useMemo(() => {
    const r = searchBlocks(q, 5000);
    return mod === "all" ? r : r.filter((b) => b.mod === mod);
  }, [q, mod]);

  const used = useMemo(() => engine.world.materials().slice(0, 24), [stats]); // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => {
    const f = (e: KeyboardEvent) => {
      if ((e.ctrlKey && e.key.toLowerCase() === "f") || (e.key === "/" && document.activeElement?.tagName !== "INPUT")) {
        e.preventDefault();
        inputRef.current?.focus();
      }
    };
    window.addEventListener("keydown", f);
    return () => window.removeEventListener("keydown", f);
  }, []);

  const scroller = useRef<HTMLDivElement>(null);
  const [width, setWidth] = useState(320);
  useEffect(() => {
    const ro = new ResizeObserver(([e]) => setWidth(e.contentRect.width));
    if (scroller.current) ro.observe(scroller.current);
    return () => ro.disconnect();
  }, []);
  const cols = Math.max(1, Math.floor((width - 4) / CELL));
  const rows = Math.ceil(list.length / cols);
  const virt = useVirtualizer({ count: rows, getScrollElement: () => scroller.current, estimateSize: () => CELL, overscan: 6 });
  const cur = resolveBlock(active);

  return (
    <div className="flex h-full min-h-0 flex-col">
      {/* active block */}
      <div className="flex items-center gap-3 border-b border-line px-3 py-3">
        <div className="rounded-lg border border-line bg-bg p-1"><BlockIcon blockKey={active} size={44} /></div>
        <div className="min-w-0 flex-1">
          <div className="truncate text-[13px] font-semibold">{cur.name}</div>
          <div className="truncate font-mono text-[10.5px] text-muted">{active}</div>
          <div className="mt-0.5 text-[10.5px] text-faint">{prettyMod(cur.mod)}{cur.trans ? " · see-through" : ""}</div>
        </div>
      </div>

      {/* search */}
      <div className="space-y-2 px-3 pt-3">
        <div className="relative">
          <Search size={14} className="pointer-events-none absolute left-2.5 top-1/2 -translate-y-1/2 text-faint" />
          <Input ref={inputRef} value={q} onChange={(e) => setQ(e.target.value)} placeholder={`Search ${getCatalog().blocks.length.toLocaleString()} blocks…  ( / )`} className="pl-8 pr-8" onKeyDown={(e) => {
            e.stopPropagation();
            if (e.key === "Enter" && list[0]) pickBlock(list[0].key);
            if (e.key === "Escape") { setQ(""); (e.target as HTMLInputElement).blur(); }
          }} />
          {q && <button className="absolute right-2 top-1/2 -translate-y-1/2 text-faint hover:text-fg" onClick={() => setQ("")}><X size={14} /></button>}
        </div>
        <div className="flex gap-1 overflow-x-auto pb-1">
          {[["all", list.length] as [string, number], ...mods.slice(0, 14)].map(([m, n]) => (
            <button key={m} onClick={() => setMod(m)} className={cn("h-6 shrink-0 rounded-full border px-2.5 text-[11px] transition-colors", mod === m ? "border-accent/50 bg-accent/15 text-accent-2" : "border-line text-muted hover:text-fg")}>
              {m === "all" ? "All" : prettyMod(m)} <span className="text-faint">{m === "all" ? "" : n}</span>
            </button>
          ))}
        </div>
      </div>

      {/* recent + in model */}
      {!q && (
        <div className="space-y-2 px-3 pb-2">
          <Strip title="Recent" keys={recent} active={active} onPick={pickBlock} />
          {used.length > 0 && <Strip title="In this model" keys={used.map((u) => u[0])} counts={used.map((u) => u[1])} active={active} onPick={pickBlock} />}
        </div>
      )}

      <div className="flex items-center justify-between px-3 pb-1 text-[11px] text-faint">
        <span>{q ? `${list.length} matches` : mod === "all" ? "All blocks" : prettyMod(mod)}</span>
        <span>Enter = pick first</span>
      </div>
      <div ref={scroller} className="min-h-0 flex-1 overflow-y-auto px-2 pb-2">
        <div style={{ height: virt.getTotalSize(), position: "relative" }}>
          {virt.getVirtualItems().map((row) => (
            <div key={row.key} className="absolute left-0 right-0 flex" style={{ top: row.start, height: CELL }}>
              {list.slice(row.index * cols, row.index * cols + cols).map((b) => (
                <Cell key={b.key} b={b} active={b.key === active} onPick={pickBlock} />
              ))}
            </div>
          ))}
        </div>
        {!list.length && <div className="py-10 text-center text-xs text-faint">No block matches “{q}”</div>}
      </div>
    </div>
  );
}

function Cell({ b, active, onPick }: { b: BlockDef; active: boolean; onPick: (k: string) => void }) {
  return (
    <Tip label={<span><b>{b.name}</b> <span className="text-faint">{b.id}</span></span>} side="left">
      <button
        onClick={() => onPick(b.key)}
        className={cn("flex items-center justify-center rounded-lg border transition-colors", active ? "border-accent bg-accent/15" : "border-transparent hover:border-line-2 hover:bg-raised")}
        style={{ width: CELL - 2, height: CELL - 2, margin: 1 }}
      >
        <BlockIcon blockKey={b.key} size={38} />
      </button>
    </Tip>
  );
}

function Strip({ title, keys, counts, active, onPick }: { title: string; keys: string[]; counts?: number[]; active: string; onPick: (k: string) => void }) {
  return (
    <div>
      <div className="mb-1 text-[11px] font-medium uppercase tracking-wide text-faint">{title}</div>
      <div className="flex flex-wrap gap-1">
        {keys.map((k, i) => (
          <Tip key={k} label={<span>{resolveBlock(k).name}{counts ? <span className="ml-1 text-faint">× {counts[i].toLocaleString()}</span> : null}</span>} side="left">
            <button onClick={() => onPick(k)} className={cn("rounded-md border p-0.5", active === k ? "border-accent bg-accent/15" : "border-line hover:border-line-2")}>
              <BlockIcon blockKey={k} size={28} />
            </button>
          </Tip>
        ))}
      </div>
    </div>
  );
}
