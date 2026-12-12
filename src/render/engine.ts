// The render engine: one WebGL canvas, several viewports (scissor), chunk meshes, overlays and input routing.
import * as THREE from "three";
import { getCatalog, resolveBlock } from "@/core/blocks";
import { Editor } from "@/core/editor";
import type { Axis, Vec3 } from "@/core/raster";
import { planeTo3D } from "@/core/raster";
import { assemblerSpot } from "@/core/schematic";
import { VoxelSet } from "@/core/voxelset";
import { CS, World } from "@/core/world";
import { useApp, ViewKind } from "@/state/store";
import { useLayout } from "@/layout/layout";
import { AtlasInfo, Mesher, RenderInfo, VoxelHit, raycastVoxels } from "./mesher";
import { Viewport } from "./viewport";

export const BG = new THREE.Color("#393939"); // Blender viewport grey

export interface Pick {
  vp: Viewport;
  px: number;
  py: number;
  ray: THREE.Ray;
  hit: VoxelHit | null;
  target: Vec3 | null; // existing block under the cursor
  place: Vec3 | null; // empty cell next to it (3D) / the slice cell (2D)
  normal: Vec3;
  plane: { axis: Axis; level: number; surface: number }; // the drawing plane under the cursor
}

export interface PointerInfo {
  e: PointerEvent | MouseEvent;
  pick: Pick;
}

export interface ToolHandler {
  down?(p: PointerInfo): void;
  move?(p: PointerInfo, dragging: boolean): void;
  up?(p: PointerInfo): void;
  double?(p: PointerInfo): void;
  cancel?(): void;
  key?(e: KeyboardEvent): boolean;
  hover?(p: PointerInfo): Vec3 | null; // cell to outline
  busy?(): boolean; // an operation is in progress (right click cancels it instead of opening the menu)
}

const GRID_VS = `varying vec3 vW; void main(){ vec4 w = modelMatrix * vec4(position,1.0); vW = w.xyz; gl_Position = projectionMatrix * viewMatrix * w; }`;
const GRID_FS = `
uniform vec3 uCam; uniform float uFade; uniform int uAxis; uniform float uAlpha;
varying vec3 vW;
float gl(vec2 p, float s){ vec2 q = p / s; vec2 g = abs(fract(q - 0.5) - 0.5) / fwidth(q); return 1.0 - min(min(g.x, g.y), 1.0); }
void main(){
  vec2 p = uAxis == 1 ? vW.xz : (uAxis == 2 ? vW.xy : vW.zy);
  float a1 = gl(p, 1.0), a16 = gl(p, 16.0);
  float d = distance(vW, uCam);
  float fade = uFade > 0.0 ? 1.0 - smoothstep(uFade * 0.35, uFade, d) : 1.0;
  vec3 col = mix(vec3(0.33), vec3(0.42), a16);
  float a = max(a1 * 0.55, a16 * 0.85) * fade * uAlpha;
  // axis lines through the origin
  vec2 ax = abs(p) / fwidth(p);
  float onU = 1.0 - min(ax.y, 1.0), onV = 1.0 - min(ax.x, 1.0);
  vec3 red = vec3(1.0,0.2,0.32), green = vec3(0.55,0.86,0.0), blue = vec3(0.16,0.56,1.0);
  vec3 cu = uAxis == 0 ? green : red;           // line along u: X (top/front), Z (side)
  vec3 cv = uAxis == 1 ? green : blue;          // line along v: Z (top), Y up (front/side)
  if (onU > 0.0) { col = mix(col, cu, onU); a = max(a, onU * 0.9 * fade * uAlpha); }
  if (onV > 0.0) { col = mix(col, cv, onV); a = max(a, onV * 0.9 * fade * uAlpha); }
  if (a < 0.01) discard;
  gl_FragColor = vec4(col, a);
}`;

type Listener = () => void;

export class Engine {
  renderer!: THREE.WebGLRenderer;
  container!: HTMLElement;
  scene = new THREE.Scene();
  world = new World();
  editor = new Editor(this.world);
  atlas!: AtlasInfo;
  atlasTex!: THREE.Texture;
  mat!: THREE.MeshBasicMaterial;
  cutMat!: THREE.MeshBasicMaterial;
  ghostMat!: THREE.MeshBasicMaterial;
  eraseMat!: THREE.MeshBasicMaterial;
  mesher!: Mesher;
  voxels = new THREE.Group();
  chunkMeshes = new Map<string, THREE.Mesh>();
  infos: RenderInfo[] = [];
  vps = new Map<string, Viewport>(); // one per viewport AREA of the layout (camera state survives layout changes)
  private areaEls = new Map<string, HTMLElement>();
  private areaRO = new ResizeObserver(() => this.resize());
  private fallback = new Viewport("fallback", "persp");
  visible: Viewport[] = [];
  grid!: THREE.Mesh;
  gridMat!: THREE.ShaderMaterial;
  preview = new THREE.Group();
  cursor!: THREE.LineSegments;
  selGroup = new THREE.Group();
  extras = new THREE.Group();
  symGroup = new THREE.Group();
  helpers = new THREE.Group(); // tool helpers (points, rubber band lines)
  tool: ToolHandler | null = null;
  needs = true;
  raf = 0;
  private listeners = new Set<Listener>();
  private nav: { vp: Viewport; mode: "orbit" | "pan" | "zoom"; x: number; y: number; moved: boolean; button: number } | null = null;
  private toolDrag = false;
  private toolVp: Viewport | null = null;
  private extrasTimer = 0;
  private lastVersion = -1;
  private ro?: ResizeObserver;
  private onMove: (e: PointerEvent) => void = () => {};
  private pendingMove: PointerEvent | null = null;
  private flushMove() {
    const ev = this.pendingMove;
    this.pendingMove = null;
    if (ev) this.onMove(ev);
  }

  // ------------------------------------------------------------------ setup

  async mount(container: HTMLElement) {
    this.container = container;
    const r = new THREE.WebGLRenderer({ antialias: true, preserveDrawingBuffer: true, powerPreference: "high-performance" });
    r.setPixelRatio(Math.min(window.devicePixelRatio, 2));
    r.autoClear = false;
    this.renderer = r;
    container.appendChild(r.domElement);
    r.domElement.style.display = "block";
    r.domElement.style.outline = "none";
    r.domElement.tabIndex = 0;
    await this.loadAtlas();
    this.buildScene();
    this.attachInput();
    this.ro = new ResizeObserver(() => this.resize());
    this.ro.observe(container);
    this.resize();
    useApp.subscribe((s, p) => {
      if (s.slices !== p.slices || s.workplane !== p.workplane || s.showGrid !== p.showGrid) this.request();
      if (s.showExtras !== p.showExtras) this.scheduleExtras(0);
      if (s.symmetry !== p.symmetry) this.updateSymmetry();
      if (s.selection !== p.selection) this.updateSelection();
    });
    this.editor.onChange(() => {
      useApp.getState().set({ dirty: true });
      this.scheduleExtras();
    });
    this.loop();
  }

  dispose() {
    cancelAnimationFrame(this.raf);
    this.ro?.disconnect();
    this.renderer?.dispose();
    this.renderer?.domElement.remove();
  }

  on(cb: Listener) {
    this.listeners.add(cb);
    return () => { this.listeners.delete(cb); };
  }
  private emit() { for (const l of this.listeners) l(); }
  emitNow() { this.emit(); }

  private async loadAtlas() {
    const cat = getCatalog();
    const img = await new Promise<HTMLImageElement>((res, rej) => {
      const i = new Image();
      i.onload = () => res(i);
      i.onerror = rej;
      i.src = cat.atlasUrl;
    });
    const cv = document.createElement("canvas");
    cv.width = cat.size; cv.height = cat.size;
    const g = cv.getContext("2d")!;
    g.drawImage(img, 0, 0);
    const white = (cat.size / cat.cell) * (cat.size / cat.cell) - 1; // last cell (always free: cells < cols^2)
    g.fillStyle = "#fff";
    g.fillRect((white % cat.cols) * cat.cell, Math.floor(white / cat.cols) * cat.cell, cat.cell, cat.cell);
    const tex = new THREE.CanvasTexture(cv);
    tex.magFilter = THREE.NearestFilter;
    tex.minFilter = THREE.NearestFilter;
    tex.generateMipmaps = false;
    tex.colorSpace = THREE.SRGBColorSpace;
    this.atlasTex = tex;
    this.atlas = { cols: cat.cols, cell: cat.cell, size: cat.size, white };
  }

  infoOf(key: string): RenderInfo {
    const b = resolveBlock(key);
    const c = new THREE.Color(b.color);
    return { faces: b.known ? b.faces : [-1, -1, -1, -1, -1, -1], trans: b.trans, rgb: [c.r, c.g, c.b] };
  }

  private buildScene() {
    this.mat = new THREE.MeshBasicMaterial({ map: this.atlasTex, vertexColors: true });                     // opaque: no discard = no pin-holes
    this.cutMat = new THREE.MeshBasicMaterial({ map: this.atlasTex, vertexColors: true, alphaTest: 0.35, side: THREE.DoubleSide }); // glass, leaves
    this.ghostMat = new THREE.MeshBasicMaterial({
      map: this.atlasTex, vertexColors: true, transparent: true, opacity: 0.55, depthWrite: false,
      polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2, fog: false,
    });
    this.eraseMat = new THREE.MeshBasicMaterial({
      color: "#ff4d4f", transparent: true, opacity: 0.35, depthWrite: false, polygonOffset: true,
      polygonOffsetFactor: -2, polygonOffsetUnits: -2, fog: false,
    });
    this.mesher = new Mesher(this.atlas, (v) => {
      let r = this.infos[v];
      if (!r) { r = this.infoOf(this.world.palette[v]); this.infos[v] = r; }
      return r;
    });
    this.scene.add(this.voxels);
    this.gridMat = new THREE.ShaderMaterial({
      vertexShader: GRID_VS, fragmentShader: GRID_FS, transparent: true, depthWrite: false,
      uniforms: { uCam: { value: new THREE.Vector3() }, uFade: { value: 400 }, uAxis: { value: 1 }, uAlpha: { value: 1 } },
      side: THREE.DoubleSide, fog: false,
    });
    this.grid = new THREE.Mesh(new THREE.PlaneGeometry(1, 1), this.gridMat);
    this.grid.frustumCulled = false;
    this.grid.renderOrder = -1;
    this.scene.add(this.grid);
    const box = new THREE.EdgesGeometry(new THREE.BoxGeometry(1.02, 1.02, 1.02));
    this.cursor = new THREE.LineSegments(box, new THREE.LineBasicMaterial({ color: "#ffffff", transparent: true, opacity: 0.9, depthTest: false, fog: false }));
    this.cursor.renderOrder = 10;
    this.cursor.visible = false;
    this.scene.add(this.cursor, this.preview, this.selGroup, this.extras, this.symGroup, this.helpers);
  }

  // ------------------------------------------------------------------ layout

  /** A viewport area of the layout mounted: render into its rectangle. */
  registerArea(id: string, el: HTMLElement, kind: ViewKind) {
    let vp = this.vps.get(id);
    const fresh = !vp;
    if (!vp) { vp = new Viewport(id, kind); this.vps.set(id, vp); }
    vp.kind = kind;
    this.areaEls.set(id, el);
    this.areaRO.observe(el);
    this.resize();
    if (fresh) this.frameOne(vp);
  }

  unregisterArea(id: string) {
    const el = this.areaEls.get(id);
    if (el) this.areaRO.unobserve(el);
    this.areaEls.delete(id);
    this.resize();
  }

  setAreaKind(id: string, kind: ViewKind) {
    const vp = this.vps.get(id);
    if (!vp || vp.kind === kind) return;
    vp.kind = kind;
    this.frameOne(vp);
    this.request();
  }

  resize() {
    if (!this.container || !this.renderer) return;
    const W = this.container.clientWidth, H = this.container.clientHeight;
    this.renderer.setSize(W, H, false);
    this.renderer.domElement.style.width = W + "px";
    this.renderer.domElement.style.height = H + "px";
    const cr = this.container.getBoundingClientRect();
    this.visible = [];
    for (const [id, el] of this.areaEls) {
      const vp = this.vps.get(id)!;
      const r = el.getBoundingClientRect();
      vp.rect = { x: Math.round(r.left - cr.left), y: Math.round(r.top - cr.top), w: Math.round(r.width), h: Math.round(r.height) };
      if (vp.rect.w > 4 && vp.rect.h > 4) this.visible.push(vp);
    }
    this.emit();
    this.request();
  }

  setView(id: string, kind: ViewKind) {
    useLayout.getState().setArea(id, { view: kind });
  }

  private frameOne(vp: Viewport) {
    const b = this.world.bounds();
    const mn = b ? new THREE.Vector3(...b.min) : new THREE.Vector3(-8, 0, -8);
    const mx = b ? new THREE.Vector3(...b.max).addScalar(1) : new THREE.Vector3(8, 8, 8);
    vp.frame(mn, mx, this.level(vp));
  }

  level(vp: Viewport): number {
    const s = useApp.getState();
    return vp.is2D ? s.slices[vp.axis] : s.workplane;
  }

  request() { this.needs = true; }

  // ------------------------------------------------------------------ meshing + render loop

  private processDirty(budgetMs: number): boolean {
    const w = this.world;
    if (!w.dirty.size) return false;
    const t0 = performance.now();
    let any = false;
    for (const k of [...w.dirty]) {
      w.dirty.delete(k);
      const old = this.chunkMeshes.get(k);
      if (old) { old.geometry.dispose(); this.voxels.remove(old); this.chunkMeshes.delete(k); }
      const [cx, cy, cz] = k.split(",").map(Number);
      const g = this.mesher.build(w, cx, cy, cz);
      if (g) {
        const m = new THREE.Mesh(g, [this.mat, this.cutMat]);
        m.matrixAutoUpdate = false;
        this.voxels.add(m);
        this.chunkMeshes.set(k, m);
      }
      any = true;
      if (performance.now() - t0 > budgetMs) break;
    }
    if (w.version !== this.lastVersion) {
      this.lastVersion = w.version;
      this.pushStats();
    }
    return any;
  }

  private statsTimer = 0;
  pushStats() {
    clearTimeout(this.statsTimer);
    this.statsTimer = window.setTimeout(() => {
      const b = this.world.bounds();
      useApp.getState().set({
        stats: {
          blocks: this.world.total,
          size: b ? [b.max[0] - b.min[0] + 1, b.max[1] - b.min[1] + 1, b.max[2] - b.min[2] + 1] : null,
          min: b ? b.min : null,
          palette: this.world.palette.length - 1,
        },
      });
    }, 120);
  }

  private loop = () => {
    this.raf = requestAnimationFrame(this.loop);
    const remeshed = this.processDirty(10);
    if (!this.needs && !remeshed) return;
    this.needs = false;
    this.render();
  };

  render() {
    const r = this.renderer;
    const H = this.container.clientHeight;
    const s = useApp.getState();
    r.setScissorTest(true);
    r.setClearColor(BG, 1);
    for (const vp of this.visible) {
      const lvl = this.level(vp);
      vp.update(lvl);
      const { x, y, w, h } = vp.rect;
      r.setViewport(x, H - y - h, w, h);
      r.setScissor(x, H - y - h, w, h);
      r.clear();
      this.configureFor(vp, lvl, s.showGrid);
      for (const m of [this.mat, this.cutMat]) { m.transparent = vp.xray; m.opacity = vp.xray ? 0.32 : 1; m.depthWrite = !vp.xray; }
      r.render(this.scene, vp.camera());
    }
    r.setScissorTest(false);
    this.emit();
  }

  private fog2d = new THREE.Fog(BG, 0.6, 22);

  private configureFor(vp: Viewport, lvl: number, showGrid: boolean) {
    const u = this.gridMat.uniforms;
    const cam = vp.camera();
    u.uCam.value.copy((cam as THREE.Camera).position);
    this.grid.visible = showGrid;
    if (vp.is2D) {
      this.scene.fog = this.fog2d;
      const a = vp.axis;
      const cut = vp.cutCoord(lvl) + (vp.sign > 0 ? -0.001 : 0.001);
      const c = vp.planePoint(vp.center.x, vp.center.y, lvl);
      const span = Math.max(vp.rect.w, vp.rect.h) / vp.zoom + 40;
      this.grid.scale.set(span, span, 1);
      this.grid.rotation.set(0, 0, 0);
      if (a === "y") { this.grid.rotation.x = -Math.PI / 2; this.grid.position.set(c.x, cut, c.z); u.uAxis.value = 1; }
      else if (a === "z") { this.grid.position.set(c.x, c.y, cut); u.uAxis.value = 2; }
      else { this.grid.rotation.y = Math.PI / 2; this.grid.position.set(cut, c.y, c.z); u.uAxis.value = 0; }
      u.uFade.value = 0;
      u.uAlpha.value = 0.55;
      this.gridMat.depthTest = false;
      this.grid.renderOrder = 5;
    } else {
      this.scene.fog = null;
      const wp = useApp.getState().workplane;
      const span = Math.max(600, vp.dist * 12);
      this.grid.scale.set(span, span, 1);
      this.grid.rotation.set(-Math.PI / 2, 0, 0);
      this.grid.position.set(Math.round(vp.target.x), wp, Math.round(vp.target.z));
      u.uAxis.value = 1;
      u.uFade.value = Math.max(120, vp.dist * 4);
      u.uAlpha.value = 1;
      this.gridMat.depthTest = true;
      this.grid.renderOrder = -1;
    }
  }

  // ------------------------------------------------------------------ picking

  pick(vp: Viewport, px: number, py: number): Pick {
    const ray = vp.ray(px, py);
    const lvl = this.level(vp);
    if (vp.is2D) {
      const p = vp.pixelToPlane(px, py, lvl);
      const u = Math.floor(p.x), v = Math.floor(p.y);
      const cell = planeTo3D(vp.axis, lvl, u, v);
      const n = vp.basis().n;
      const has = this.world.get(...cell) !== 0;
      return {
        vp, px, py, ray, hit: null, target: has ? cell : null, place: cell, normal: [n.x, n.y, n.z] as Vec3,
        plane: { axis: vp.axis, level: lvl, surface: vp.cutCoord(lvl) },
      };
    }
    const hit = raycastVoxels(this.world, ray.origin, ray.direction);
    if (hit) {
      const place: Vec3 = [hit.block[0] + hit.normal[0], hit.block[1] + hit.normal[1], hit.block[2] + hit.normal[2]];
      const ai = hit.normal.findIndex((x) => x !== 0);
      const axis: Axis = (["x", "y", "z"] as Axis[])[ai < 0 ? 1 : ai];
      const lv = place[ai < 0 ? 1 : ai];
      const neg = ai >= 0 && hit.normal[ai] < 0;
      // a ray that starts inside a block returns a zero normal: treat as a hit on the workplane instead
      if (ai >= 0) return { vp, px, py, ray, hit, target: hit.block, place, normal: hit.normal, plane: { axis, level: lv, surface: neg ? lv + 1 : lv } };
    }
    const wp = useApp.getState().workplane;
    const cell = this.rayCell(ray, "y", wp);
    return { vp, px, py, ray, hit: null, target: null, place: cell, normal: [0, 1, 0], plane: { axis: "y", level: wp, surface: wp } };
  }

  /** Cell where a ray crosses an axis plane at world coordinate `surface`; the cell's layer is `level`. */
  rayCell(ray: THREE.Ray, axis: Axis, surface: number, level = surface): Vec3 | null {
    const ai = axis === "x" ? 0 : axis === "y" ? 1 : 2;
    const o = ray.origin.toArray(), d = ray.direction.toArray();
    if (Math.abs(d[ai]) < 1e-9) return null;
    const t = (surface - o[ai]) / d[ai];
    if (t < 0) return null;
    const p = [o[0] + d[0] * t, o[1] + d[1] * t, o[2] + d[2] * t].map(Math.floor) as Vec3;
    p[ai] = level;
    return p;
  }

  /** Closest point on the line through `base` along `axis` to the ray: used to pull shapes up/down in 3D. */
  rayAxisValue(ray: THREE.Ray, base: THREE.Vector3, axis: Axis): number {
    const ai = axis === "x" ? 0 : axis === "y" ? 1 : 2;
    const L = new THREE.Vector3(); L.setComponent(ai, 1);
    const w0 = ray.origin.clone().sub(base);
    const a = L.dot(L), b = L.dot(ray.direction), c = ray.direction.dot(ray.direction);
    const d = L.dot(w0), e = ray.direction.dot(w0);
    const den = a * c - b * b;
    const s = Math.abs(den) < 1e-9 ? 0 : (b * e - c * d) / den;
    return base.getComponent(ai) + s;
  }

  // ------------------------------------------------------------------ previews + overlays

  /** Ghost of a voxel set in one block (or red for erase). */
  setPreview(set: VoxelSet | null, key: string | null, erase = false) {
    if (!set || !set.size) return this.setPreviewWorld(null);
    const w = new World();
    const v = w.paletteId(key ?? "minecraft:white_concrete");
    set.forEach((x, y, z) => w.set(x, y, z, v));
    this.setPreviewWorld(w, erase);
  }

  setPreviewWorld(w: World | null, erase = false) {
    for (const m of this.preview.children) (m as THREE.Mesh).geometry.dispose();
    this.preview.clear();
    if (w && w.total) {
      const infos: RenderInfo[] = [];
      const ms = new Mesher(this.atlas, (v) => (infos[v] ??= this.infoOf(w.palette[v])));
      for (const c of w.chunks.values()) {
        const g = ms.build(w, c.cx, c.cy, c.cz, { ao: false });
        if (g) this.preview.add(new THREE.Mesh(g, erase ? this.eraseMat : this.ghostMat));
      }
    }
    this.request();
  }

  setCursor(cell: Vec3 | null, color = "#ffffff") {
    this.cursor.visible = !!cell;
    if (cell) {
      this.cursor.position.set(cell[0] + 0.5, cell[1] + 0.5, cell[2] + 0.5);
      (this.cursor.material as THREE.LineBasicMaterial).color.set(color);
    }
    this.request();
  }

  /** Tool helper graphics: points (control points) and a polyline. */
  setHelpers(points: Vec3[], color = "#7dd3fc", closed = false) {
    for (const c of this.helpers.children) {
      const o = c as THREE.Mesh | THREE.Line;
      o.geometry.dispose();
    }
    this.helpers.clear();
    if (points.length) {
      const pts = points.map((p) => new THREE.Vector3(p[0] + 0.5, p[1] + 0.5, p[2] + 0.5));
      if (closed && pts.length > 2) pts.push(pts[0]);
      const line = new THREE.Line(new THREE.BufferGeometry().setFromPoints(pts), new THREE.LineBasicMaterial({ color, depthTest: false, fog: false }));
      line.renderOrder = 11;
      this.helpers.add(line);
      const g = new THREE.BoxGeometry(0.4, 0.4, 0.4);
      for (const p of points) {
        const m = new THREE.Mesh(g, new THREE.MeshBasicMaterial({ color, depthTest: false, fog: false }));
        m.position.set(p[0] + 0.5, p[1] + 0.5, p[2] + 0.5);
        m.renderOrder = 12;
        this.helpers.add(m);
      }
    }
    this.request();
  }

  private boxLines(min: Vec3, max: Vec3, color: string, fill = 0): THREE.Group {
    const g = new THREE.Group();
    const sx = max[0] - min[0] + 1, sy = max[1] - min[1] + 1, sz = max[2] - min[2] + 1;
    const geo = new THREE.BoxGeometry(sx, sy, sz);
    const e = new THREE.LineSegments(new THREE.EdgesGeometry(geo), new THREE.LineBasicMaterial({ color, depthTest: false, fog: false, transparent: true }));
    e.renderOrder = 9;
    g.add(e);
    if (fill) {
      const m = new THREE.Mesh(geo, new THREE.MeshBasicMaterial({ color, transparent: true, opacity: fill, depthWrite: false, fog: false }));
      g.add(m);
    }
    g.position.set(min[0] + sx / 2, min[1] + sy / 2, min[2] + sz / 2);
    return g;
  }

  private clearGroup(g: THREE.Group) {
    g.traverse((o) => { const m = o as THREE.Mesh; if (m.geometry) m.geometry.dispose(); });
    g.clear();
  }

  updateSelection() {
    this.clearGroup(this.selGroup);
    const sel = useApp.getState().selection;
    if (sel) this.selGroup.add(this.boxLines(sel.min, sel.max, "#ffa028", 0.08)); // Blender selection orange
    this.request();
  }

  scheduleExtras(ms = 350) {
    clearTimeout(this.extrasTimer);
    this.extrasTimer = window.setTimeout(() => this.updateExtras(), ms);
  }

  /** Honey glue box + physics assembler preview (what the export adds). */
  updateExtras() {
    this.clearGroup(this.extras);
    const s = useApp.getState();
    if (s.showExtras && this.world.total) {
      const b = this.world.bounds()!;
      const asm = s.exportOpts.assembler ? assemblerSpot(this.world) : null;
      const max: Vec3 = [...b.max] as Vec3;
      if (asm) max[1] = Math.max(max[1], asm[1]);
      if (s.exportOpts.glue) this.extras.add(this.boxLines(b.min, max, "#d8cf6a")); // honey glue (pale yellow: orange = selection)
      if (asm) {
        const m = new THREE.Mesh(new THREE.BoxGeometry(0.7, 0.35, 0.7), new THREE.MeshBasicMaterial({ color: "#c08a3e" }));
        m.position.set(asm[0] + 0.5, asm[1] + 0.175, asm[2] + 0.5);
        const lever = new THREE.Mesh(new THREE.BoxGeometry(0.12, 0.5, 0.12), new THREE.MeshBasicMaterial({ color: "#5b4636" }));
        lever.position.set(asm[0] + 0.5, asm[1] + 0.55, asm[2] + 0.5);
        this.extras.add(m, lever);
      }
    }
    this.request();
  }

  updateSymmetry() {
    this.clearGroup(this.symGroup);
    const s = useApp.getState().symmetry;
    const b = this.world.bounds();
    const span = b ? Math.max(b.max[0] - b.min[0], b.max[1] - b.min[1], b.max[2] - b.min[2]) + 24 : 48;
    const c = b ? [(b.min[0] + b.max[0] + 1) / 2, (b.min[1] + b.max[1] + 1) / 2, (b.min[2] + b.max[2] + 1) / 2] : [0, 8, 0];
    const mk = (color: string) => new THREE.MeshBasicMaterial({ color, transparent: true, opacity: 0.1, side: THREE.DoubleSide, depthWrite: false, fog: false });
    const plane = (axis: Axis, at: number, color: string) => {
      const m = new THREE.Mesh(new THREE.PlaneGeometry(span, span), mk(color));
      if (axis === "x") { m.rotation.y = Math.PI / 2; m.position.set(at + 0.5, c[1], c[2]); }
      if (axis === "z") { m.position.set(c[0], c[1], at + 0.5); }
      if (axis === "y") { m.rotation.x = Math.PI / 2; m.position.set(c[0], at + 0.5, c[2]); }
      this.symGroup.add(m);
    };
    if (s.x) plane("x", s.cx, "#ff3352");
    if (s.y) plane("y", s.cy, "#2890ff");
    if (s.z) plane("z", s.cz, "#8bdc00");
    this.request();
  }

  // ------------------------------------------------------------------ camera helpers

  frameAll(sel = false) {
    const s = useApp.getState();
    const src = sel && s.selection ? s.selection : this.world.bounds();
    const mn = src ? new THREE.Vector3(...src.min) : new THREE.Vector3(-8, 0, -8);
    const mx = src ? new THREE.Vector3(...src.max).addScalar(1) : new THREE.Vector3(8, 8, 8);
    for (const vp of this.vps.values()) vp.frame(mn, mx, this.level(vp));
    // put each 2D slice through the middle of the model
    if (src && !sel) {
      const mid = (i: number) => Math.floor((src.min[i] + src.max[i]) / 2);
      s.set({ slices: { x: mid(0), y: mid(1), z: mid(2) } });
    }
    this.request();
  }

  activeViewport(): Viewport {
    return this.vps.get(useLayout.getState().activeView) ?? this.visible[0] ?? this.fallback;
  }

  /** PNG thumbnail of the model from a 3/4 view. */
  async thumbnail(size = 320): Promise<Uint8Array> {
    this.processDirty(Infinity); // edits made this frame are not meshed yet
    const vp = new Viewport("thumb", "persp");
    vp.rect = { x: 0, y: 0, w: size, h: size };
    const b = this.world.bounds();
    if (b) vp.frame(new THREE.Vector3(...b.min), new THREE.Vector3(...b.max).addScalar(1), 0);
    vp.yaw = Math.PI * 1.25;
    vp.pitch = 0.5;
    vp.update(0);
    const rt = new THREE.WebGLRenderTarget(size, size, { colorSpace: THREE.SRGBColorSpace });
    const r = this.renderer;
    const prevFog = this.scene.fog;
    this.scene.fog = null;
    const hide = [this.grid, this.cursor, this.preview, this.selGroup, this.extras, this.symGroup, this.helpers];
    const vis = hide.map((o) => o.visible);
    hide.forEach((o) => (o.visible = false));
    r.setRenderTarget(rt);
    r.setClearColor(BG, 1);
    r.clear();
    r.render(this.scene, vp.camera());
    const px = new Uint8Array(size * size * 4);
    r.readRenderTargetPixels(rt, 0, 0, size, size, px);
    r.setRenderTarget(null);
    rt.dispose();
    hide.forEach((o, i) => (o.visible = vis[i]));
    this.scene.fog = prevFog;
    const cv = document.createElement("canvas");
    cv.width = size; cv.height = size;
    const g = cv.getContext("2d")!;
    const id = g.createImageData(size, size);
    for (let y = 0; y < size; y++) id.data.set(px.subarray((size - 1 - y) * size * 4, (size - y) * size * 4), y * size * 4);
    g.putImageData(id, 0, 0);
    const blob: Blob = await new Promise((res) => cv.toBlob((b) => res(b!), "image/png"));
    this.request();
    return new Uint8Array(await blob.arrayBuffer());
  }

  /** Reset after loading a project/new document. */
  documentReplaced() {
    for (const m of this.chunkMeshes.values()) { m.geometry.dispose(); this.voxels.remove(m); }
    this.chunkMeshes.clear();
    this.infos = [];
    for (const c of this.world.chunks.values()) this.world.dirty.add(`${c.cx},${c.cy},${c.cz}`);
    this.editor.reset();
    this.setPreviewWorld(null);
    this.setHelpers([]);
    useApp.getState().set({ selection: null, dirty: false });
    this.pushStats();
    this.scheduleExtras(50);
    this.updateSymmetry();
    this.frameAll();
  }

  // ------------------------------------------------------------------ input

  private vpAt(px: number, py: number): Viewport | null {
    for (const vp of this.visible) if (vp.contains(px, py)) return vp;
    return null;
  }

  private local(e: MouseEvent): [number, number] {
    const r = this.container.getBoundingClientRect();
    return [e.clientX - r.left, e.clientY - r.top];
  }

  private attachInput() {
    const el = this.renderer.domElement;
    el.addEventListener("contextmenu", (e) => e.preventDefault());
    el.addEventListener("pointerdown", (e) => {
      el.focus();
      const [px, py] = this.local(e);
      const vp = this.vpAt(px, py);
      if (!vp) return;
      useLayout.getState().focus(vp.id, true);
      if (useApp.getState().contextMenu) useApp.getState().set({ contextMenu: null });
      el.setPointerCapture(e.pointerId);
      const navBtn = e.button === 1 || e.button === 2 || (e.button === 0 && e.altKey);
      if (navBtn) {
        let mode: "orbit" | "pan" | "zoom" = vp.is2D ? "pan" : "orbit";
        if (e.shiftKey) mode = "pan";
        if (e.ctrlKey && e.button === 1) mode = "zoom";
        // orbit around the block under the cursor (the camera stays put, only the pivot moves)
        if (mode === "orbit" && !vp.ortho3d) {
          const ray = vp.ray(px, py);
          const hit = raycastVoxels(this.world, ray.origin, ray.direction);
          if (hit) vp.setPivot(new THREE.Vector3(hit.block[0] + 0.5, hit.block[1] + 0.5, hit.block[2] + 0.5));
        }
        this.nav = { vp, mode, x: px, y: py, moved: false, button: e.button };
        return;
      }
      if (e.button === 0 && this.tool?.down) {
        this.toolDrag = true;
        this.toolVp = vp;
        this.tool.down({ e, pick: this.pick(vp, px, py) });
        this.request();
      }
    });
    // pointer moves are coalesced to one per frame (big shape previews stay smooth)
    el.addEventListener("pointermove", (e) => {
      if (this.nav) return this.onMove(e);
      const first = !this.pendingMove;
      this.pendingMove = e;
      if (first) requestAnimationFrame(() => this.flushMove());
    });
    this.onMove = (e: PointerEvent) => {
      const [px, py] = this.local(e);
      if (this.nav) {
        const n = this.nav;
        const dx = px - n.x, dy = py - n.y;
        if (Math.abs(dx) + Math.abs(dy) > 2) n.moved = true;
        if (n.mode === "orbit") n.vp.orbit(dx, dy);
        else if (n.mode === "pan") n.vp.pan(dx, dy);
        else n.vp.zoomBy(Math.pow(1.01, -dy));
        n.x = px; n.y = py;
        this.request();
        return;
      }
      const vp = this.toolDrag && this.toolVp ? this.toolVp : this.vpAt(px, py);
      if (!vp) return;
      const pick = this.pick(vp, px, py);
      const info = { e, pick };
      if (this.tool?.move) this.tool.move(info, this.toolDrag);
      const hc = this.tool?.hover ? this.tool.hover(info) : pick.place;
      this.setCursor(hc, useApp.getState().mode === "erase" ? "#ff6b6b" : "#ffffff");
      const st = useApp.getState();
      const hv = pick.target ?? pick.place;
      const hb = pick.target ? this.world.palette[this.world.get(...pick.target)] : null;
      if (!st.hover || !hv || st.hover[0] !== hv[0] || st.hover[1] !== hv[1] || st.hover[2] !== hv[2] || st.hoverBlock !== hb) st.set({ hover: hv, hoverBlock: hb });
    };
    const up = (e: PointerEvent) => {
      this.flushMove();
      const [px, py] = this.local(e);
      if (this.nav) {
        const n = this.nav;
        this.nav = null;
        if (!n.moved && n.button === 2) {
          if (this.tool?.busy?.()) this.tool.cancel?.();
          else {
            const pk = this.pick(n.vp, px, py);
            useApp.getState().set({ contextMenu: { x: e.clientX, y: e.clientY, target: pk.target, place: pk.place, view: n.vp.id } });
          }
        }
        return;
      }
      if (this.toolDrag && this.toolVp) {
        this.toolDrag = false;
        this.tool?.up?.({ e, pick: this.pick(this.toolVp, px, py) });
        this.request();
      }
    };
    el.addEventListener("pointerup", up);
    el.addEventListener("pointercancel", up);
    el.addEventListener("pointerleave", () => this.setCursor(null));
    el.addEventListener("dblclick", (e) => {
      const [px, py] = this.local(e);
      const vp = this.vpAt(px, py);
      if (vp && this.tool?.double) this.tool.double({ e, pick: this.pick(vp, px, py) });
    });
    el.addEventListener("wheel", (e) => {
      e.preventDefault();
      const [px, py] = this.local(e);
      const vp = this.vpAt(px, py);
      if (!vp) return;
      const s = useApp.getState();
      if (e.ctrlKey || e.shiftKey) {                 // Blender: Ctrl+wheel pans sideways, Shift+wheel up/down
        const d = (e.deltaY || e.deltaX) * 0.6;
        if (e.ctrlKey) vp.pan(-d, 0); else vp.pan(0, -d);
      } else if (e.altKey) {
        const step = (e.deltaY || e.deltaX) > 0 ? -1 : 1;
        if (vp.is2D) {
          const sl = { ...s.slices, [vp.axis]: s.slices[vp.axis] + step * vp.sign };
          s.set({ slices: sl });
        } else s.set({ workplane: s.workplane + step });
      } else {
        const f = Math.pow(1.0015, -e.deltaY);
        if (!vp.is2D && !vp.ortho3d) {               // zoom toward the point under the cursor
          const ray = vp.ray(px, py);
          const hit = raycastVoxels(this.world, ray.origin, ray.direction);
          let pt: THREE.Vector3 | null = hit ? new THREE.Vector3(hit.block[0] + 0.5, hit.block[1] + 0.5, hit.block[2] + 0.5) : null;
          if (!pt) {
            const t = Math.abs(ray.direction.y) > 1e-6 ? (s.workplane - ray.origin.y) / ray.direction.y : -1;
            if (t > 0 && t < vp.dist * 4) pt = ray.origin.clone().addScaledVector(ray.direction, t);
          }
          if (pt && f > 1) vp.target.lerp(pt, 1 - 1 / f);
        }
        vp.zoomBy(f, px, py, this.level(vp));
      }
      this.request();
      // refresh the hover pick for the new slice/zoom
      el.dispatchEvent(new PointerEvent("pointermove", { clientX: e.clientX, clientY: e.clientY }));
    }, { passive: false });
  }
}

export const engine = new Engine();
export { CS };
