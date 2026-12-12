// The layout engine UI: splits with draggable dividers, areas with an editor-type menu (Blender style).
import { Fragment, useEffect, useRef, useState } from "react";
import * as THREE from "three";
import {
  Blocks, Box as BoxIcon, ChevronDown, ChevronUp, Columns2, Focus, History, Info, Keyboard, Maximize2, Minimize2,
  MoreHorizontal, PanelRight, Rows2, ScanEye, Square, X,
} from "lucide-react";
import { engine } from "@/render/engine";
import type { Viewport } from "@/render/viewport";
import { AreaNode, EditorType, LNode, SplitNode, findArea, useLayout } from "@/layout/layout";
import { VIEW_AXIS, ViewKind, useApp } from "@/state/store";
import { toggleXray } from "@/app/commands";
import { BlockPanel } from "./BlockPanel";
import { HelpPanel, HistoryPanel, ModelPanel } from "./Panels";
import { RedoPanel } from "./Overlays";
import { Menu, MenuContent, MenuItem, MenuLabel, MenuSep, MenuTrigger, NumberField, Tip, cn } from "./kit";

const GAP = 4;

export function LayoutRoot() {
  const root = useLayout((s) => s.workspaces[s.workspace]);
  const max = useLayout((s) => s.maximized);
  const host = useRef<HTMLDivElement>(null);
  useEffect(() => {
    let alive = true;
    engine.mount(host.current!).then(() => { if (alive) engine.frameAll(); });
    return () => { alive = false; engine.dispose(); };
  }, []);
  const shown: LNode = (max && findArea(root, max)) || root;
  return (
    <div className="relative min-h-0 min-w-0 flex-1 bg-gap">
      <div ref={host} className="absolute inset-0" />
      <div className="pointer-events-none absolute inset-0" style={{ padding: GAP / 2 }}>
        <NodeView node={shown} />
      </div>
    </div>
  );
}

function NodeView({ node }: { node: LNode }) {
  return node.t === "area" ? <AreaView area={node} /> : <SplitView split={node} />;
}

function SplitView({ split }: { split: SplitNode }) {
  const ref = useRef<HTMLDivElement>(null);
  const resize = useLayout((s) => s.resize);
  const row = split.dir === "row";
  const drag = (i: number) => (e: React.PointerEvent) => {
    e.preventDefault();
    const el = ref.current!;
    const total = (row ? el.clientWidth : el.clientHeight) - GAP * (split.children.length - 1);
    const start = row ? e.clientX : e.clientY;
    const s0 = [...split.sizes];
    const minF = 140 / total;
    const move = (ev: PointerEvent) => {
      const d = ((row ? ev.clientX : ev.clientY) - start) / total;
      const a = Math.max(minF, Math.min(s0[i - 1] + s0[i] - minF, s0[i - 1] + d));
      const sizes = [...s0];
      sizes[i] = s0[i - 1] + s0[i] - a;
      sizes[i - 1] = a;
      resize(split.id, sizes);
    };
    const up = () => { window.removeEventListener("pointermove", move); window.removeEventListener("pointerup", up); document.body.style.cursor = ""; };
    window.addEventListener("pointermove", move);
    window.addEventListener("pointerup", up);
    document.body.style.cursor = row ? "col-resize" : "row-resize";
  };
  return (
    <div ref={ref} className={cn("flex h-full w-full min-h-0 min-w-0", row ? "flex-row" : "flex-col")}>
      {split.children.map((c, i) => (
        <Fragment key={c.id}>
          {i > 0 && (
            <div
              onPointerDown={drag(i)}
              onDoubleClick={() => resize(split.id, split.sizes.map(() => 1 / split.sizes.length))}
              className={cn("group pointer-events-auto relative z-10 shrink-0", row ? "cursor-col-resize" : "cursor-row-resize")}
              style={row ? { width: GAP } : { height: GAP }}
            >
              <div className={cn("absolute rounded-full bg-accent opacity-0 transition-opacity group-hover:opacity-70", row ? "inset-y-6 left-[1px] w-[2px]" : "inset-x-6 top-[1px] h-[2px]")} />
            </div>
          )}
          <div className="relative min-h-0 min-w-0" style={{ flex: `${split.sizes[i]} 1 0px` }}>
            <NodeView node={c} />
          </div>
        </Fragment>
      ))}
    </div>
  );
}

const VIEW_LABEL: Record<ViewKind, string> = {
  persp: "3D Viewport", top: "Top", bottom: "Bottom", front: "Front (north)", back: "Back (south)", left: "Left (west)", right: "Right (east)",
};
const PANEL_META: Record<Exclude<EditorType, "viewport">, { label: string; icon: React.ReactNode }> = {
  sidebar: { label: "Sidebar", icon: <PanelRight size={13} /> },
  blocks: { label: "Block Browser", icon: <Blocks size={13} /> },
  model: { label: "Model Info", icon: <Info size={13} /> },
  history: { label: "Undo History", icon: <History size={13} /> },
  keys: { label: "Keymap", icon: <Keyboard size={13} /> },
};

function EditorMenu({ area }: { area: AreaNode }) {
  const setArea = useLayout((s) => s.setArea);
  const icon = area.editor === "viewport" ? (area.view === "persp" ? <BoxIcon size={13} /> : <Square size={13} />) : PANEL_META[area.editor].icon;
  return (
    <Menu>
      <Tip label="Editor type"><MenuTrigger asChild>
        <button className="bwidget flex h-6 items-center gap-1 rounded-[4px] border border-line px-1.5 text-fg">
          {icon}<ChevronDown size={11} className="text-muted" />
        </button>
      </MenuTrigger></Tip>
      <MenuContent>
        <MenuLabel>Viewports</MenuLabel>
        {(Object.keys(VIEW_LABEL) as ViewKind[]).map((k) => (
          <MenuItem key={k} icon={k === "persp" ? <BoxIcon size={13} /> : <Square size={13} />} onSelect={() => { setArea(area.id, { editor: "viewport", view: k }); engine.setAreaKind(area.id, k); }}>{VIEW_LABEL[k]}</MenuItem>
        ))}
        <MenuSep />
        <MenuLabel>Panels</MenuLabel>
        {(Object.keys(PANEL_META) as Exclude<EditorType, "viewport">[]).map((k) => (
          <MenuItem key={k} icon={PANEL_META[k].icon} onSelect={() => setArea(area.id, { editor: k })}>{PANEL_META[k].label}</MenuItem>
        ))}
      </MenuContent>
    </Menu>
  );
}

function AreaMenu({ area }: { area: AreaNode }) {
  const L = useLayout();
  const isMax = L.maximized === area.id;
  return (
    <Menu>
      <MenuTrigger asChild>
        <button className="grid h-6 w-6 place-items-center rounded-[4px] text-muted hover:bg-raised hover:text-fg"><MoreHorizontal size={14} /></button>
      </MenuTrigger>
      <MenuContent align="end">
        <MenuItem icon={<Columns2 size={13} />} onSelect={() => L.split(area.id, "row")}>Split vertically</MenuItem>
        <MenuItem icon={<Rows2 size={13} />} onSelect={() => L.split(area.id, "col")}>Split horizontally</MenuItem>
        <MenuItem icon={isMax ? <Minimize2 size={13} /> : <Maximize2 size={13} />} keys="Ctrl+Space" onSelect={() => L.toggleMax(area.id)}>{isMax ? "Restore" : "Maximize area"}</MenuItem>
        <MenuSep />
        <MenuItem icon={<X size={13} />} onSelect={() => L.close(area.id)}>Close area</MenuItem>
      </MenuContent>
    </Menu>
  );
}

function AreaView({ area }: { area: AreaNode }) {
  const focus = useLayout((s) => s.focus);
  return (
    <div className="absolute inset-0" onPointerDownCapture={() => focus(area.id, area.editor === "viewport")}>
      {area.editor === "viewport" ? <ViewportArea area={area} /> : <PanelArea area={area} />}
    </div>
  );
}

// ------------------------------------------------------------------ panel areas

function PanelArea({ area }: { area: AreaNode }) {
  const setArea = useLayout((s) => s.setArea);
  const ed = area.editor as Exclude<EditorType, "viewport">;
  const tab = area.tab ?? "blocks";
  const tabs: [string, string][] = [["blocks", "Blocks"], ["model", "Model"], ["history", "History"], ["keys", "Keys"]];
  return (
    <div className="pointer-events-auto flex h-full w-full flex-col overflow-hidden rounded-[6px] bg-panel">
      <div className="flex h-8 shrink-0 items-center gap-1.5 border-b border-line bg-panel-2 px-1.5">
        <EditorMenu area={area} />
        {ed === "sidebar" ? (
          <div className="flex gap-0.5">
            {tabs.map(([k, l]) => (
              <button key={k} onClick={() => setArea(area.id, { tab: k })} className={cn("h-6 rounded-[4px] px-2 text-[11.5px] font-medium", tab === k ? "bg-widget text-fg" : "text-muted hover:bg-raised hover:text-fg")}>{l}</button>
            ))}
          </div>
        ) : (
          <span className="text-[11.5px] font-medium text-muted">{PANEL_META[ed].label}</span>
        )}
        <div className="flex-1" />
        <AreaMenu area={area} />
      </div>
      <div className="flex min-h-0 flex-1 flex-col overflow-hidden">
        <PanelBody kind={ed === "sidebar" ? (tab as EditorType) : ed} />
      </div>
    </div>
  );
}

function PanelBody({ kind }: { kind: EditorType }) {
  if (kind === "blocks") return <BlockPanel />;
  if (kind === "model") return <div className="min-h-0 flex-1 overflow-y-auto"><ModelPanel /></div>;
  if (kind === "history") return <div className="min-h-0 flex-1 overflow-y-auto"><HistoryPanel /></div>;
  return <div className="min-h-0 flex-1 overflow-y-auto"><HelpPanel /></div>;
}

// ------------------------------------------------------------------ viewport areas

function ViewportArea({ area }: { area: AreaNode }) {
  const ref = useRef<HTMLDivElement>(null);
  const kind = area.view ?? "persp";
  const [vp, setVp] = useState<Viewport | null>(null);
  useEffect(() => {
    engine.registerArea(area.id, ref.current!, kind);
    setVp(engine.vps.get(area.id) ?? null);
    return () => engine.unregisterArea(area.id);
  }, [area.id]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => { engine.setAreaKind(area.id, kind); }, [area.id, kind]);
  const active = useLayout((s) => s.activeView === area.id);
  return (
    <div ref={ref} className="pointer-events-none absolute inset-0">
      {/* rounded corners over the square canvas + active outline */}
      <div className="pointer-events-none absolute inset-0 rounded-[6px]" style={{ boxShadow: `0 0 0 ${GAP}px var(--color-gap)` }} />
      <div className={cn("pointer-events-none absolute inset-0 rounded-[6px]", active ? "ring-1 ring-inset ring-white/25" : "")} />
      {vp && <ViewportHeader area={area} vp={vp} />}
      {vp && kind === "persp" && <Gizmo vp={vp} />}
      {vp && kind !== "persp" && <AxisHint vp={vp} />}
      {active && <RedoPanel />}
    </div>
  );
}

function ViewportHeader({ area, vp }: { area: AreaNode; vp: Viewport }) {
  const slices = useApp((s) => s.slices);
  const workplane = useApp((s) => s.workplane);
  const set = useApp((s) => s.set);
  const [, force] = useState(0);
  useEffect(() => engine.on(() => force((x) => x + 1)), []);
  const kind = area.view ?? "persp";
  const is2D = kind !== "persp";
  const axis = is2D ? VIEW_AXIS[kind as Exclude<ViewKind, "persp">].axis : "y";
  const level = is2D ? slices[axis] : workplane;
  const setLevel = (v: number) => (is2D ? set({ slices: { ...slices, [axis]: v } }) : set({ workplane: v }));
  const chip = "pointer-events-auto flex h-6 items-center rounded-[4px] bg-[#2b2b2b]/85 backdrop-blur-sm";
  return (
    <div className="absolute left-1.5 right-1.5 top-1.5 flex items-center gap-1.5">
      <div className="pointer-events-auto"><EditorMenu area={area} /></div>
      <span className="rounded-[4px] bg-[#2b2b2b]/70 px-2 py-0.5 text-[11.5px] font-medium text-fg/90">{VIEW_LABEL[kind]}</span>
      <div className={cn(chip, "gap-1 pl-2 pr-0.5")}>
        <Tip label={is2D ? `Slice layer (${axis}). Alt+wheel or [ ]` : "Workplane height: where you draw in empty space. Alt+wheel or [ ]"}>
          <span className="text-[11px] text-muted">{is2D ? `${axis.toUpperCase()} layer` : "Workplane"}</span>
        </Tip>
        <NumberField value={level} onChange={setLevel} width="w-9" />
        {is2D && (
          <>
            <Tip label="Layer toward you"><button className="grid h-5 w-5 place-items-center rounded text-muted hover:bg-raised hover:text-fg" onClick={() => setLevel(level + vp.sign)}><ChevronUp size={12} /></button></Tip>
            <Tip label="Layer away from you"><button className="grid h-5 w-5 place-items-center rounded text-muted hover:bg-raised hover:text-fg" onClick={() => setLevel(level - vp.sign)}><ChevronDown size={12} /></button></Tip>
          </>
        )}
      </div>
      {!is2D && (
        <Tip label="Perspective / orthographic" keys="Numpad 5">
          <button className={cn(chip, "px-2 text-[11px]", vp.ortho3d ? "text-fg" : "text-muted")} onClick={() => { vp.ortho3d = !vp.ortho3d; engine.request(); force((x) => x + 1); }}>
            {vp.ortho3d ? "Ortho" : "Persp"}
          </button>
        </Tip>
      )}
      <Tip label="X-ray: see through the hull" keys="Alt+Z">
        <button className={cn(chip, "w-6 justify-center", vp.xray ? "bg-accent! text-white" : "text-muted hover:text-fg")} onClick={() => { useLayout.getState().focus(area.id, true); toggleXray(); force((x) => x + 1); }}><ScanEye size={13} /></button>
      </Tip>
      <Tip label="Frame the model" keys="Home">
        <button className={cn(chip, "w-6 justify-center text-muted hover:text-fg")} onClick={() => engine.frameAll()}><Focus size={13} /></button>
      </Tip>
      <div className="flex-1" />
      <div className={cn(chip, "mr-[92px]", kind !== "persp" && "mr-0")}><AreaMenu area={area} /></div>
    </div>
  );
}

/** Blender's navigation gizmo: click a ball to look along that axis. X red, Y (up) blue, Z green. */
function Gizmo({ vp }: { vp: Viewport }) {
  const svg = useRef<SVGSVGElement>(null);
  useEffect(() => {
    const R = 30;
    const axes: [string, THREE.Vector3, string, Parameters<Viewport["snap"]>[0]][] = [
      ["X", new THREE.Vector3(1, 0, 0), "#ff3352", "right"], ["Y", new THREE.Vector3(0, 1, 0), "#2890ff", "top"], ["Z", new THREE.Vector3(0, 0, 1), "#8bdc00", "back"],
      ["", new THREE.Vector3(-1, 0, 0), "#ff3352", "left"], ["", new THREE.Vector3(0, -1, 0), "#2890ff", "bottom"], ["", new THREE.Vector3(0, 0, -1), "#8bdc00", "front"],
    ];
    const update = () => {
      const el = svg.current;
      if (!el) return;
      const inv = new THREE.Matrix4().copy(vp.camera().matrixWorld).invert();
      const items = axes.map(([l, v, c, k]) => {
        const p = v.clone().transformDirection(inv);
        return { l, c, k, x: 40 + p.x * R, y: 40 - p.y * R, z: p.z };
      }).sort((a, b) => a.z - b.z);
      el.innerHTML = `<circle cx="40" cy="40" r="38" fill="rgba(0,0,0,0.12)"/>` + items.map((it) =>
        `${it.l ? `<line x1="40" y1="40" x2="${it.x}" y2="${it.y}" stroke="${it.c}" stroke-width="2"/>` : ""}` +
        `<circle data-k="${it.k}" cx="${it.x}" cy="${it.y}" r="${it.l ? 8 : 6.5}" fill="${it.l ? it.c : it.c + "55"}" stroke="${it.c}" stroke-width="${it.l ? 0 : 1.5}" style="cursor:pointer"/>` +
        (it.l ? `<text x="${it.x}" y="${it.y + 3.6}" text-anchor="middle" font-size="10" font-weight="700" fill="#1b1b1b" style="pointer-events:none">${it.l}</text>` : "")).join("");
    };
    update();
    return engine.on(update);
  }, [vp]);
  return (
    <svg
      ref={svg}
      width={80}
      height={80}
      className="pointer-events-auto absolute right-2 top-2"
      onClick={(e) => {
        const k = (e.target as SVGElement).getAttribute("data-k") as Parameters<Viewport["snap"]>[0] | null;
        if (k) { vp.snap(k); engine.request(); }
      }}
    />
  );
}

function AxisHint({ vp }: { vp: Viewport }) {
  const b = vp.basis();
  const name = (v: THREE.Vector3) => (v.x > 0 ? "+X east" : v.x < 0 ? "−X west" : v.y > 0 ? "+Y up" : v.y < 0 ? "−Y down" : v.z > 0 ? "+Z south" : "−Z north");
  return (
    <div className="absolute bottom-2 right-2 rounded-[4px] bg-[#2b2b2b]/70 px-2 py-0.5 text-[10.5px] text-muted">
      → {name(b.right)} · ↑ {name(b.up)}
    </div>
  );
}
