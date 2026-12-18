import type { Layout } from "./types";

/** Pane ids of a layout, left to right, top to bottom. */
export function leaves(n: Layout): string[] {
  return n.type === "leaf" ? [n.pane] : [...leaves(n.a), ...leaves(n.b)];
}

export const leaf = (pane: string): Layout => ({ type: "leaf", pane });

/** Splits the pane in two, the new pane going right ("row") or below ("col"). */
export function splitAt(n: Layout, pane: string, added: string, dir: "row" | "col"): Layout {
  if (n.type === "leaf") {
    return n.pane === pane ? { type: "split", dir, ratio: 0.5, a: n, b: leaf(added) } : n;
  }
  return { ...n, a: splitAt(n.a, pane, added, dir), b: splitAt(n.b, pane, added, dir) };
}

/** Removes a pane; its sibling takes the freed room. Null when nothing is left. */
export function removeLeaf(n: Layout, pane: string): Layout | null {
  if (n.type === "leaf") return n.pane === pane ? null : n;
  const a = removeLeaf(n.a, pane);
  const b = removeLeaf(n.b, pane);
  if (!a) return b;
  if (!b) return a;
  return { ...n, a, b };
}

/** Splits are addressed by their path from the root: "", "a", "ab"… */
export function setRatio(n: Layout, path: string, ratio: number): Layout {
  if (n.type === "leaf") return n;
  if (path === "") return { ...n, ratio };
  const [head, rest] = [path[0], path.slice(1)];
  return head === "a" ? { ...n, a: setRatio(n.a, rest, ratio) } : { ...n, b: setRatio(n.b, rest, ratio) };
}

export interface Rect { x: number; y: number; w: number; h: number }
export interface Divider { path: string; dir: "row" | "col"; box: Rect; ratio: number }

/** Where each pane sits, as fractions of the tab area, and where the dividers are. */
export function measure(root: Layout): { panes: Map<string, Rect>; dividers: Divider[] } {
  const panes = new Map<string, Rect>();
  const dividers: Divider[] = [];
  const walk = (n: Layout, r: Rect, path: string) => {
    if (n.type === "leaf") { panes.set(n.pane, r); return; }
    dividers.push({ path, dir: n.dir, box: r, ratio: n.ratio });
    if (n.dir === "row") {
      const w = r.w * n.ratio;
      walk(n.a, { ...r, w }, path + "a");
      walk(n.b, { ...r, x: r.x + w, w: r.w - w }, path + "b");
    } else {
      const h = r.h * n.ratio;
      walk(n.a, { ...r, h }, path + "a");
      walk(n.b, { ...r, y: r.y + h, h: r.h - h }, path + "b");
    }
  };
  walk(root, { x: 0, y: 0, w: 1, h: 1 }, "");
  return { panes, dividers };
}

/** The pane next to `from` in a direction, the nearest one by its centre. */
export function neighbour(root: Layout, from: string, dir: "left" | "right" | "up" | "down"): string | null {
  const { panes } = measure(root);
  const r = panes.get(from);
  if (!r) return null;
  const eps = 1e-6;
  const cx = r.x + r.w / 2;
  const cy = r.y + r.h / 2;
  let best: string | null = null;
  let bestD = Infinity;
  for (const [id, o] of panes) {
    if (id === from) continue;
    const overlapsY = o.y < r.y + r.h - eps && o.y + o.h > r.y + eps;
    const overlapsX = o.x < r.x + r.w - eps && o.x + o.w > r.x + eps;
    const ok =
      dir === "left" ? overlapsY && o.x + o.w <= r.x + eps :
      dir === "right" ? overlapsY && o.x >= r.x + r.w - eps :
      dir === "up" ? overlapsX && o.y + o.h <= r.y + eps :
      overlapsX && o.y >= r.y + r.h - eps;
    if (!ok) continue;
    const d = Math.hypot(o.x + o.w / 2 - cx, o.y + o.h / 2 - cy);
    if (d < bestD) { bestD = d; best = id; }
  }
  return best;
}
