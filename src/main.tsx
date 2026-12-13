import ReactDOM from "react-dom/client";
import App from "./App";
import "./index.css";

// UI tests (?test): expose the engine and actions to the Playwright script.
if (location.search.includes("test")) {
  Promise.all([import("./render/engine"), import("./state/store"), import("./app/actions"), import("./core/raster"), import("./layout/layout"), import("./app/lastop"), import("./app/modelImport"), import("three"), import("three/addons/exporters/GLTFExporter.js")]).then(([e, s, a, r, l, lo, mi, three, gx]) => {
    (window as unknown as Record<string, unknown>).__ss = { engine: e.engine, useApp: s.useApp, A: a, raster: r, useLayout: l.useLayout, lastop: lo, mi, THREE: three, GLTFExporter: gx.GLTFExporter };
  });
}

// No StrictMode: the 3D engine is a singleton that mounts once.
ReactDOM.createRoot(document.getElementById("root") as HTMLElement).render(<App />);
