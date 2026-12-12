// Self-update: on start the app asks GitHub for the latest release (signed latest.json). A newer version shows a bar
// at the top: Update & restart downloads the installer, installs it in passive mode and relaunches.
import { useEffect, useState } from "react";
import { ArrowUpCircle, Loader2, X } from "lucide-react";
import { toast } from "sonner";
import { isTauri } from "@/app/backend";

type Upd = { version: string; currentVersion: string; body?: string; downloadAndInstall: (cb?: (e: { event: string; data?: { contentLength?: number; chunkLength?: number } }) => void) => Promise<void> };

let manualCheck: (() => Promise<void>) | null = null;
export const checkForUpdates = () => (manualCheck ? manualCheck() : Promise.resolve());

export function UpdateBar() {
  const [u, setU] = useState<Upd | null>(null);
  const [hidden, setHidden] = useState(false);
  const [pct, setPct] = useState<number | null>(null);
  useEffect(() => {
    if (!isTauri) return;
    const run = async (manual: boolean) => {
      try {
        const { check } = await import("@tauri-apps/plugin-updater");
        const up = (await check()) as unknown as Upd | null;
        if (up) { setU(up); setHidden(false); }
        else if (manual) toast.success("Schem Studio is up to date");
      } catch (e) {
        if (manual) toast.error("Could not check for updates", { description: String(e) });
      }
    };
    manualCheck = () => run(true);
    run(false);
  }, []);
  if (!u || hidden) return null;
  const install = async () => {
    setPct(0);
    let total = 0, got = 0;
    try {
      await u.downloadAndInstall((e) => {
        if (e.event === "Started") total = e.data?.contentLength ?? 0;
        if (e.event === "Progress") { got += e.data?.chunkLength ?? 0; if (total) setPct(Math.round((got / total) * 100)); }
      });
      const { relaunch } = await import("@tauri-apps/plugin-process");
      await relaunch();
    } catch (e) {
      setPct(null);
      toast.error("Update failed", { description: String(e) });
    }
  };
  return (
    <div className="flex h-8 shrink-0 items-center gap-3 bg-accent px-3 text-xs text-white">
      <ArrowUpCircle size={15} />
      <span><b>Schem Studio {u.version}</b> is available (you have {u.currentVersion}).</span>
      {u.body && <span className="min-w-0 flex-1 truncate text-white/75">{u.body.split("\n").find((l) => l.trim()) ?? ""}</span>}
      {!u.body && <span className="flex-1" />}
      {pct === null ? (
        <button onClick={install} className="h-6 rounded-[4px] bg-white px-3 font-semibold text-accent hover:bg-white/90">Update &amp; restart</button>
      ) : (
        <span className="flex items-center gap-2"><Loader2 size={13} className="animate-spin" /> Downloading {pct}%</span>
      )}
      {pct === null && <button onClick={() => setHidden(true)} className="grid h-6 w-6 place-items-center rounded hover:bg-white/15" title="Later"><X size={14} /></button>}
    </div>
  );
}
