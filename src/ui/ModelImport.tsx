import { useState } from "react";
import { ArrowRight, Box, FileUp, Loader2, Repeat, Search, X } from "lucide-react";
import { resolveBlock, searchBlocks } from "@/core/blocks";
import { rgbHex } from "@/core/colors";
import { PaletteEntry, alternatives, closeImport, openModel, placeModel, scheduleRebuild, swapBlock, useImport, usedBlocks } from "@/app/modelImport";
import { BlockIcon } from "./BlockIcon";
import { Button, Input, NumberField, Popover, PopoverContent, PopoverTrigger, Segmented, Slider, Tip } from "./kit";

function Row({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div className="grid grid-cols-[78px_1fr] items-center gap-2">
      <span className="text-right text-[11px] text-muted">{label}</span>
      <div className="flex min-w-0 items-center gap-2">{children}</div>
    </div>
  );
}

export function ModelImportPanel() {
  const S = useImport();
  if (!S.open) return null;
  const set = (p: Partial<typeof S>) => { S.patch(p); scheduleRebuild(); };
  const used = usedBlocks(S.palette);
  return (
    <div className="anim-in fixed right-3 top-[92px] z-40 flex max-h-[calc(100vh-120px)] w-[360px] flex-col overflow-hidden rounded-[8px] border border-[#3d3d3d] bg-panel shadow-2xl">
      <div className="flex items-center gap-2 bg-panel-2 px-3 py-2">
        <Box size={15} className="text-accent-2" />
        <div className="min-w-0 flex-1">
          <div className="text-[12.5px] font-semibold">Model → blocks</div>
          <div className="truncate text-[10.5px] text-faint">{S.name} {S.tris ? `· ${S.tris.toLocaleString()} triangles` : ""}</div>
        </div>
        {S.busy && <Loader2 size={14} className="animate-spin text-muted" />}
        <button className="grid h-6 w-6 place-items-center rounded text-muted hover:bg-raised hover:text-fg" onClick={closeImport}><X size={14} /></button>
      </div>
      {S.error && <div className="bg-danger/15 px-3 py-2 text-[11px] text-danger">{S.error}</div>}
      <div className="min-h-0 flex-1 space-y-2.5 overflow-y-auto p-3">
        <Row label="Size">
          <Slider value={S.size} min={4} max={256} onChange={(v) => set({ size: Math.round(v) })} className="w-full flex-1" />
          <NumberField value={S.size} min={1} max={1024} onChange={(v) => set({ size: Math.round(v) })} width="w-9" />
        </Row>
        <div className="pl-[86px] text-[10.5px] text-faint">
          {S.dims ? <>Longest side {S.size} blocks → <b className="text-fg">{S.dims.join(" × ")}</b>, {S.blocks.toLocaleString()} blocks</> : "…"}
        </div>
        <Row label="Up axis">
          <Segmented value={S.up} onChange={(v) => set({ up: v })} items={[{ v: "y", label: "Y up", tip: "glTF, most game models" }, { v: "z", label: "Z up", tip: "Blender/CAD exports, STL" }]} />
        </Row>
        <Row label="Turn">
          <Segmented value={String(S.yaw) as "0" | "1" | "2" | "3"} onChange={(v) => set({ yaw: Number(v) as 0 | 1 | 2 | 3 })} items={["0", "1", "2", "3"].map((v) => ({ v: v as "0", label: `${Number(v) * 90}°` }))} />
        </Row>
        <Row label="Inside">
          <Segmented value={S.solid ? "solid" : "shell"} onChange={(v) => set({ solid: v === "solid" })} items={[{ v: "shell", label: "Hollow shell", tip: "Only the surface (fewer blocks)" }, { v: "solid", label: "Solid", tip: "Fill the inside with the main block" }]} />
        </Row>
        <div className="h-px bg-line" />
        <Row label="Colours">
          <Slider value={S.colors} min={1} max={24} onChange={(v) => set({ colors: Math.round(v) })} className="w-full flex-1" />
          <NumberField value={S.colors} min={1} max={64} onChange={(v) => set({ colors: Math.round(v) })} width="w-7" />
        </Row>
        <div className="pl-[86px] text-[10.5px] text-faint">Max different blocks. Fewer = cleaner, more = closer to the textures.</div>
        <Row label="Blocks from">
          <Segmented value={S.set} onChange={(v) => set({ set: v })} items={[
            { v: "clean", label: "Clean", tip: "Concrete, terracotta, wool, planks, stone…" },
            { v: "minecraft", label: "Minecraft", tip: "Every solid vanilla block" },
            { v: "all", label: "All mods", tip: "Every solid block of your modpack" },
          ]} />
        </Row>
        <div className="h-px bg-line" />
        <div className="flex items-center justify-between text-[11px]">
          <span className="font-semibold uppercase tracking-wide text-faint">Palette</span>
          <span className="text-faint">{used} block type{used === 1 ? "" : "s"} · click a block to swap it</span>
        </div>
        <div className="space-y-1">
          {[...S.palette].sort((a, b) => b.count - a.count).map((e) => <PalRow key={e.auto + rgbHex(e.src)} e={e} />)}
        </div>
      </div>
      <div className="flex items-center gap-1.5 border-t border-line bg-panel-2 p-2.5">
        <Button size="sm" onClick={() => openModel()}><FileUp size={13} /> Other model…</Button>
        <div className="flex-1" />
        <Button size="sm" onClick={closeImport}>Cancel</Button>
        <Button size="sm" variant="primary" disabled={S.busy || !S.blocks} onClick={placeModel}>Place {S.blocks ? S.blocks.toLocaleString() : ""} blocks</Button>
      </div>
    </div>
  );
}

function PalRow({ e }: { e: PaletteEntry }) {
  const [q, setQ] = useState("");
  const [open, setOpen] = useState(false);
  const b = resolveBlock(e.block);
  const list = q ? searchBlocks(q, 60) : alternatives(e.src);
  return (
    <div className="flex items-center gap-2 rounded-[4px] bg-panel-2 px-2 py-1">
      <Tip label={`Model colour ${rgbHex(e.src)}`}><span className="h-5 w-5 shrink-0 rounded-[3px] border border-black/30" style={{ background: rgbHex(e.src) }} /></Tip>
      <ArrowRight size={12} className="shrink-0 text-faint" />
      <Popover open={open} onOpenChange={setOpen}>
        <PopoverTrigger asChild>
          <button className="flex min-w-0 flex-1 items-center gap-2 rounded-[3px] px-1 py-0.5 text-left hover:bg-raised">
            <BlockIcon blockKey={e.block} size={22} />
            <span className="min-w-0 flex-1 truncate text-[11.5px]">{b.name}{e.block !== e.auto && <span className="ml-1 text-[10px] text-accent-2">swapped</span>}</span>
            <Repeat size={11} className="shrink-0 text-faint" />
          </button>
        </PopoverTrigger>
        <PopoverContent className="w-[300px]" align="end">
          <div className="relative mb-2">
            <Search size={12} className="pointer-events-none absolute left-2 top-1/2 -translate-y-1/2 text-faint" />
            <Input autoFocus value={q} onChange={(ev) => setQ(ev.target.value)} placeholder="Search, or pick a close colour" className="h-6 pl-7 text-[11.5px]" onKeyDown={(ev) => ev.stopPropagation()} />
          </div>
          <div className="mb-1 text-[10px] text-faint">{q ? "Search results" : "Closest colours"}</div>
          <div className="grid max-h-[260px] grid-cols-7 gap-1 overflow-y-auto">
            {list.map((x) => (
              <Tip key={x.key} label={x.name} side="top">
                <button onClick={() => { swapBlock(e.auto, x.key); setOpen(false); }} className={`rounded-[3px] border p-0.5 ${x.key === e.block ? "border-accent bg-accent/20" : "border-transparent hover:border-line-2 hover:bg-raised"}`}>
                  <BlockIcon blockKey={x.key} size={28} />
                </button>
              </Tip>
            ))}
          </div>
          {e.block !== e.auto && <Button size="sm" className="mt-2 w-full" onClick={() => { swapBlock(e.auto, e.auto); setOpen(false); }}>Back to the automatic match ({resolveBlock(e.auto).name})</Button>}
        </PopoverContent>
      </Popover>
      <span className="w-12 shrink-0 text-right font-mono text-[10.5px] text-muted">{e.count.toLocaleString()}</span>
    </div>
  );
}
