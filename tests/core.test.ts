// Headless core test (npx tsx tests/core.test.ts out.nbt): shapes -> world -> Create .nbt -> re-import,
// and a project save/load round trip.
import { writeFileSync, readFileSync } from "node:fs";
import { World } from "../src/core/world";
import { Editor } from "../src/core/editor";
import { solid, defaultSolid, spline, line, polygon, thicken } from "../src/core/raster";
import { exportSchematic, importSchematic } from "../src/core/schematic";
import { saveProject, loadProject } from "../src/core/project";

let fails = 0;
const check = (c: boolean, m: string) => { console.log((c ? "PASS " : "FAIL ") + m); if (!c) fails++; };

const w = new World();
const ed = new Editor(w);
const hull = w.paletteId("minecraft:white_concrete");
const glass = w.paletteId("minecraft:glass");
const iron = w.paletteId("minecraft:iron_block");
const wood = w.paletteId("minecraft:oak_log[axis=y]");

// a little airship: hollow ellipsoid hull, a dome canopy, wedge fins, a spline keel, a polygon deck
ed.apply("hull", solid("ellipsoid", [-12, 0, -5], [12, 8, 5], { ...defaultSolid, axis: "x", hollow: true }), "place", hull);
ed.apply("canopy", solid("dome", [-4, 8, -3], [4, 11, 3], { ...defaultSolid, hollow: true }), "place", glass);
ed.apply("fin", solid("wedge", [8, 8, 0], [12, 12, 0], { ...defaultSolid, wedgeDir: 0 }), "place", iron);
ed.apply("keel", thicken(spline([[-14, -1, 0], [-6, -3, 0], [6, -3, 0], [14, 1, 0]], true), 0), "place", wood);
ed.apply("deck", polygon("y", 4, [[-9, -3], [9, -3], [11, 0], [9, 3], [-9, 3]], true, 1, true), "place", wood);
check(w.total > 500, `model built: ${w.total} blocks`);
const sym = solid("cylinder", [0, 0, 0], [6, 3, 6], { ...defaultSolid, hollow: true });
check(sym.size > 40 && sym.size < 7 * 4 * 7, `hollow cylinder ${sym.size}`);
const l6 = line([0, 0, 0], [5, 3, 2], true);
check(l6.size === 11, `6-connected line has 1+5+3+2 = 11 cells (${l6.size})`);
check(ed.undo() === "deck" && ed.redo() === "deck", "undo/redo");

const { bytes, info } = await exportSchematic(w, { glue: true, assembler: true, assemblerFacing: "north" });
writeFileSync(process.argv[2] ?? "tests/out/airship.nbt", bytes);
check(info.assembler !== null && info.assembler[1] === 13, `assembler on top (y ${info.assembler?.[1]})`);
check(info.blocks === w.total + 1, `exported ${info.blocks} blocks, size ${info.size}`);

const w2 = new World();
const n = await importSchematic(bytes, w2);
check(n === w.total + 1, `re-import ${n} blocks`);

const proj = await saveProject(w, { name: "airship", created: 1, modified: 2 });
const w3 = new World();
const meta = await loadProject(proj, w3);
check(meta.name === "airship" && w3.total === w.total && w3.get(0, 0, 5) === w.get(0, 0, 5), `project round trip (${proj.length} bytes)`);
console.log(fails ? `CORE: ${fails} FAIL` : "CORE: PASS");
process.exit(fails ? 1 : 0);
