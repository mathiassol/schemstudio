// Profiles: every Minecraft instance found on this PC. Each can be the BLOCK SOURCE (its mods are scanned into the
// block catalog + texture atlas) and/or the SEND TARGET (its schematics folder). First run = full-screen setup.
import { useEffect, useState } from "react";
import { Check, CircleAlert, Folder, Gamepad2, Loader2, RefreshCw, ScanSearch, Send } from "lucide-react";
import { toast } from "sonner";
import { useApp } from "@/state/store";
import * as A from "@/app/actions";
import * as be from "@/app/backend";
import { Button, Dialog, Input, cn } from "./kit";

type Meta = Record<string, unknown> | null;

export function useProfiles(open: boolean) {
  const [dirs, setDirs] = useState<be.GameDir[] | null>(null);
  const [meta, setMeta] = useState<Record<string, Meta>>({});
  const [settings, setSettings] = useState<be.Settings | null>(null);
  const scan = async () => {
    setDirs(null);
    const d = await be.detectGameDirs();
    setDirs(d);
    const m: Record<string, Meta> = {};
    await Promise.all(d.map(async (x) => { m[x.instance] = await be.profileAssets(x.instance).catch(() => null); }));
    setMeta(m);
    setSettings(await be.getSettings());
  };
  useEffect(() => { if (open) scan(); }, [open]);
  const add = async (path: string) => {
    const r = await be.resolveGameDir(path);
    setDirs((d) => [r, ...(d ?? []).filter((x) => x.path !== r.path)]);
    setMeta((m) => ({ ...m }));
    be.profileAssets(r.instance).then((x) => setMeta((m) => ({ ...m, [r.instance]: x })));
  };
  return { dirs, meta, settings, rescan: scan, add };
}

/** Scan a profile's mods into the block catalog, make it the block source, restart the UI on the new blocks. */
export async function scanAndUse(d: be.GameDir, onProgress: (s: string, done: number, total: number) => void) {
  const r = await be.scanProfile(d.instance, onProgress);
  const s = await be.getSettings();
  await be.setSettings({ ...s, assets_profile: d.instance, schematics_dir: s.schematics_dir ?? d.path });
  if (r.missing_required.length) toast.warning(`This profile has no ${r.missing_required.join(", ")} mod`, { description: "The tool still works, but those blocks are missing." });
  sessionStorage.setItem("ss.scanned", JSON.stringify({ label: d.label, blocks: r.blocks, textures: r.textures, vanilla: !!r.vanilla, missing: r.missing_recommended }));
  location.reload();
}

function Badge({ ok, children, warn }: { ok: boolean; children: React.ReactNode; warn?: boolean }) {
  return (
    <span className={cn("rounded-[3px] px-1.5 py-px text-[10px] font-semibold", ok ? "bg-ok/20 text-ok" : warn ? "bg-honey/15 text-honey" : "bg-raised text-faint")}>
      {ok ? "✓ " : "✗ "}{children}
    </span>
  );
}

export function ProfileList({ setup = false }: { setup?: boolean }) {
  const { dirs, meta, settings, rescan, add } = useProfiles(true);
  const gameDir = useApp((s) => s.gameDir);
  const [busy, setBusy] = useState<string | null>(null);
  const [prog, setProg] = useState<{ stage: string; done: number; total: number } | null>(null);
  const [custom, setCustom] = useState("");
  const run = async (d: be.GameDir) => {
    setBusy(d.instance);
    try {
      await scanAndUse(d, (stage, done, total) => setProg({ stage, done, total }));
    } catch (e) {
      toast.error("Scan failed", { description: String(e) });
      setBusy(null);
    }
  };
  return (
    <div className="space-y-2">
      <div className="flex items-center justify-between">
        <span className="text-[11px] font-semibold uppercase tracking-wide text-faint">Minecraft profiles on this PC ({dirs?.length ?? "…"})</span>
        <Button size="sm" onClick={rescan} disabled={!!busy}><RefreshCw size={12} /> Rescan</Button>
      </div>
      {dirs === null && <div className="flex items-center justify-center gap-2 py-6 text-xs text-faint"><Loader2 size={14} className="animate-spin" /> Looking through your launchers…</div>}
      {dirs?.map((d) => {
        const m = meta[d.instance];
        const isSource = settings?.assets_profile === d.instance;
        const isTarget = gameDir === d.path;
        const scanning = busy === d.instance;
        return (
          <div key={d.path} data-profile={d.label} data-ok={d.has_create && d.has_aeronautics ? "1" : "0"} className={cn("rounded-[6px] border p-2.5 transition-colors", isSource ? "border-accent/70 bg-accent/10" : "border-line bg-panel-2")}>
            <div className="flex items-center gap-3">
              <Gamepad2 size={18} className={cn("shrink-0", d.has_create ? "text-ok" : "text-faint")} />
              <div className="min-w-0 flex-1">
                <div className="flex flex-wrap items-center gap-1.5 text-xs font-medium">
                  {d.label}
                  <Badge ok={d.has_create}>Create</Badge>
                  <Badge ok={d.has_aeronautics} warn>Aeronautics</Badge>
                  {d.mc_version && <span className="text-[10px] text-faint">MC {d.mc_version}</span>}
                  <span className="text-[10px] text-faint">{d.mods} mods</span>
                </div>
                <div className="truncate font-mono text-[10.5px] text-faint">{d.instance}</div>
                <div className="mt-0.5 text-[10.5px] text-muted">
                  {m ? <>Blocks scanned: <b className="text-fg">{String(m.blocks ?? "?")}</b> blocks{m.scanned ? `, ${new Date(Number(m.scanned)).toLocaleDateString()}` : ""}{isSource && <span className="ml-1 text-accent-2">· in use</span>}</> : "Not scanned yet"}
                </div>
              </div>
              <div className="flex shrink-0 flex-col items-end gap-1">
                <Button size="sm" variant={isSource ? "default" : "primary"} disabled={!!busy} onClick={() => run(d)}>
                  {scanning ? <Loader2 size={12} className="animate-spin" /> : <ScanSearch size={12} />} {m ? (isSource ? "Rescan" : "Use blocks") : "Scan & use"}
                </Button>
                {!setup && (
                  <Button size="sm" variant={isTarget ? "active" : "default"} disabled={!!busy} onClick={async () => { await A.setGameDir(d.path); toast.success(`Send to game → ${d.label}`); }}>
                    {isTarget ? <Check size={12} /> : <Send size={12} />} {isTarget ? "Send target" : "Send here"}
                  </Button>
                )}
              </div>
            </div>
            {scanning && prog && (
              <div className="mt-2">
                <div className="mb-1 flex justify-between text-[10.5px] text-muted"><span>{prog.stage}…</span><span>{prog.total ? Math.round((prog.done / prog.total) * 100) : 0}%</span></div>
                <div className="h-1.5 overflow-hidden rounded-full bg-bg"><div className="h-full bg-accent transition-all" style={{ width: `${prog.total ? (prog.done / prog.total) * 100 : 5}%` }} /></div>
              </div>
            )}
            {!d.has_create && <div className="mt-1.5 flex items-center gap-1.5 text-[10.5px] text-faint"><CircleAlert size={12} /> No Create mod in this profile: the tool works, but Create blocks will be missing.</div>}
          </div>
        );
      })}
      {dirs && !dirs.length && <div className="rounded-[6px] bg-panel-2 p-3 text-xs text-muted">No launcher profiles found automatically. Browse to your instance folder below.</div>}
      <div className="pt-2">
        <div className="mb-1.5 text-[11px] font-semibold uppercase tracking-wide text-faint">Another folder (an instance folder, the one with “mods” in it)</div>
        <div className="flex gap-1.5">
          <Input value={custom} onChange={(e) => setCustom(e.target.value)} placeholder="C:\…\instances\My Pack" onKeyDown={(e) => e.stopPropagation()} />
          <Button onClick={async () => { const f = await be.pickFolder(); if (f) { setCustom(f); add(f); } }}><Folder size={13} /> Browse</Button>
          <Button variant="primary" onClick={() => custom && add(custom)}>Add</Button>
        </div>
      </div>
    </div>
  );
}

/** First run: no block catalog yet. */
export function SetupScreen() {
  return (
    <div className="flex h-full items-center justify-center bg-gap p-6">
      <div className="anim-in flex max-h-full w-[720px] flex-col overflow-hidden rounded-[8px] border border-[#3d3d3d] bg-panel shadow-2xl">
        <div className="flex items-center gap-3 bg-panel-2 px-5 py-4">
          <img src="/icon.png" className="h-9 w-9" />
          <div>
            <div className="text-[15px] font-semibold">Welcome to Schem Studio</div>
            <div className="text-xs text-muted">Pick the Minecraft profile you play your Create modpack in. Schem Studio reads its mods once to get every block and texture.</div>
          </div>
        </div>
        <div className="min-h-0 flex-1 overflow-y-auto p-5"><ProfileList setup /></div>
        <div className="border-t border-line bg-panel-2 px-5 py-2.5 text-[10.5px] text-faint">
          Needs Create (and Create Aeronautics for honey glue + the physics assembler). Nothing is uploaded: the scan stays on this PC. You can switch profiles later under File → Profiles.
        </div>
      </div>
    </div>
  );
}

export function ProfilesDialog() {
  const open = useApp((s) => s.settingsOpen);
  const set = useApp((s) => s.set);
  return (
    <Dialog open={open} onOpenChange={(v) => set({ settingsOpen: v })} title="Profiles" description="Blocks come from the profile you scanned; “Send to game” writes into the send target's schematics folder." className="w-[780px]">
      {open && <ProfileList />}
    </Dialog>
  );
}

/** Compact picker used by the Send to game popover. */
export function SendTargetPicker() {
  const gameDir = useApp((s) => s.gameDir);
  const [dirs, setDirs] = useState<be.GameDir[] | null>(null);
  useEffect(() => { be.detectGameDirs().then(setDirs); }, []);
  const list = dirs ?? [];
  const known = list.some((d) => d.path === gameDir);
  return (
    <div className="space-y-1">
      {list.map((d) => (
        <button key={d.path} onClick={() => A.setGameDir(d.path)} className={cn("flex w-full items-center gap-2 rounded-[4px] px-2 py-1.5 text-left", gameDir === d.path ? "bg-accent text-white" : "hover:bg-raised")}>
          <span className={cn("grid h-3.5 w-3.5 place-items-center rounded-full border", gameDir === d.path ? "border-white" : "border-line-2")}>{gameDir === d.path && <span className="h-1.5 w-1.5 rounded-full bg-white" />}</span>
          <span className="min-w-0 flex-1">
            <span className="block truncate text-xs font-medium">{d.label}</span>
            <span className={cn("block text-[10px]", gameDir === d.path ? "text-white/75" : "text-faint")}>{d.has_create ? (d.has_aeronautics ? "Create + Aeronautics" : "Create") : "no Create"}{d.mc_version ? ` · MC ${d.mc_version}` : ""}</span>
          </span>
        </button>
      ))}
      {dirs === null && <div className="py-2 text-center text-[11px] text-faint">Looking for profiles…</div>}
      {gameDir && !known && dirs !== null && <div className="truncate rounded-[4px] bg-accent px-2 py-1.5 font-mono text-[10.5px] text-white">{gameDir}</div>}
    </div>
  );
}
