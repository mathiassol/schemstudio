// "Adjust Last Operation" (Blender's redo panel): after a shape/line/curve/array/... the panel shows its parameters;
// changing one undoes that step and re-runs it with the new values.
import { create } from "zustand";
import { engine } from "@/render/engine";

export interface Field {
  key: string;
  label: string;
  type: "int" | "num" | "bool" | "select";
  min?: number;
  max?: number;
  step?: number;
  options?: { v: string; label: string }[];
  group?: string;
}

export interface LastOp {
  label: string;
  fields: Field[];
  values: Record<string, number | boolean | string>;
  run: (v: Record<string, number | boolean | string>) => void;
  ref: unknown; // the undo entry this operation produced
}

export const useLastOp = create<{ op: LastOp | null; open: boolean; set: (p: Partial<{ op: LastOp | null; open: boolean }>) => void }>((set) => ({
  op: null,
  open: true,
  set: (p) => set(p),
}));

let busy = false;
const top = () => engine.editor.undoStack[engine.editor.undoStack.length - 1] ?? null;

/** Run an operation and offer it in the redo panel. */
export function registerOp(label: string, fields: Field[], values: LastOp["values"], run: LastOp["run"]) {
  busy = true;
  try { run(values); } finally { busy = false; }
  const ref = top();
  useLastOp.getState().set({ op: ref ? { label, fields, values, run, ref } : null });
}

export function adjust(key: string, value: number | boolean | string) {
  const op = useLastOp.getState().op;
  if (!op) return;
  const values = { ...op.values, [key]: value };
  busy = true;
  try {
    if (op.ref && top() === op.ref) engine.editor.undo();
    op.run(values);
  } finally { busy = false; }
  useLastOp.getState().set({ op: { ...op, values, ref: top() } });
  engine.request();
}

engine.editor.onChange(() => {
  if (busy) return;
  const op = useLastOp.getState().op;
  if (op && top() !== op.ref) useLastOp.getState().set({ op: null }); // something else happened: the panel goes away
});
