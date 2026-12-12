import { create } from "zustand";
import type { EditMode, Symmetry } from "@/core/editor";
import type { Axis, SolidKind, SolidOpts } from "@/core/raster";
import { defaultSolid } from "@/core/raster";
import type { ExportOpts } from "@/core/schematic";
import { defaultExport } from "@/core/schematic";

export type ToolId = "select" | "pencil" | "line" | "curve" | "shape" | "polygon" | "extrude" | "fill" | "picker" | "measure";
export type ViewKind = "persp" | "top" | "bottom" | "front" | "back" | "left" | "right";

export const VIEW_AXIS: Record<Exclude<ViewKind, "persp">, { axis: Axis; sign: 1 | -1; label: string }> = {
  top: { axis: "y", sign: 1, label: "Top" },
  bottom: { axis: "y", sign: -1, label: "Bottom" },
  front: { axis: "z", sign: -1, label: "Front (north)" },
  back: { axis: "z", sign: 1, label: "Back (south)" },
  right: { axis: "x", sign: 1, label: "Right (east)" },
  left: { axis: "x", sign: -1, label: "Left (west)" },
};

export interface Sel {
  min: [number, number, number];
  max: [number, number, number];
}

export interface Stats {
  blocks: number;
  size: [number, number, number] | null;
  min: [number, number, number] | null;
  palette: number;
}

export interface AppState {
  // tools
  tool: ToolId;
  mode: EditMode;
  shape: SolidKind;
  solid: SolidOpts;
  axisAuto: boolean; // shape axis = the drawing plane's normal
  brush: number;
  brushRound: boolean;
  thickness: number;
  connect6: boolean;
  closedCurve: boolean;
  polyFilled: boolean;
  depth: number; // 2D extrude layers (negative = into the view)
  selectAllLayers: boolean;
  chain: boolean; // line tool: keep drawing from the last end point
  symmetry: Symmetry;
  // blocks
  activeBlock: string;
  recent: string[];
  // views
  slices: Record<"x" | "y" | "z", number>;
  workplane: number;
  showExtras: boolean;
  showGrid: boolean;
  // document
  projectId: string | null;
  projectName: string;
  dirty: boolean;
  stats: Stats;
  hover: [number, number, number] | null;
  hoverBlock: string | null;
  selection: Sel | null;
  toolHint: string;
  exportOpts: ExportOpts;
  gameDir: string | null;
  libraryOpen: boolean;
  settingsOpen: boolean;
  paletteOpen: boolean;
  contextMenu: { x: number; y: number; target: [number, number, number] | null; place: [number, number, number] | null; view: string } | null;
  editVersion: number; // bumps on every edit/undo (history panel)
  arrayCount: number;
  arrayOffset: [number, number, number];
  set: (p: Partial<AppState>) => void;
  setTool: (t: ToolId) => void;
  pickBlock: (key: string) => void;
}

export const useApp = create<AppState>((set, get) => ({
  tool: "pencil",
  mode: "place",
  shape: "box",
  solid: { ...defaultSolid },
  axisAuto: true,
  brush: 0,
  brushRound: true,
  thickness: 0,
  connect6: true,
  closedCurve: false,
  polyFilled: true,
  depth: 1,
  selectAllLayers: true,
  chain: false,
  symmetry: { x: false, y: false, z: false, cx: 0, cy: 0, cz: 0 },
  activeBlock: "minecraft:white_concrete",
  recent: ["minecraft:white_concrete", "minecraft:light_gray_concrete", "minecraft:gray_concrete", "minecraft:iron_block", "minecraft:glass", "create:andesite_casing"],
  slices: { x: 0, y: 0, z: 0 },
  workplane: 0,
  showExtras: true,
  showGrid: true,
  projectId: null,
  projectName: "Untitled ship",
  dirty: false,
  stats: { blocks: 0, size: null, min: null, palette: 0 },
  hover: null,
  hoverBlock: null,
  selection: null,
  toolHint: "",
  exportOpts: { ...defaultExport },
  gameDir: null,
  libraryOpen: false,
  settingsOpen: false,
  paletteOpen: false,
  contextMenu: null,
  editVersion: 0,
  arrayCount: 3,
  arrayOffset: [0, 0, 0],
  set: (p) => set(p),
  setTool: (t) => set({ tool: t }),
  pickBlock: (key) => {
    const r = [key, ...get().recent.filter((k) => k !== key)].slice(0, 16);
    set({ activeBlock: key, recent: r });
  },
}));
