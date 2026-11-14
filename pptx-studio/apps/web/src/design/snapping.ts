import type { DesignDocument, Node } from "@outdeck/design-model";
import { movableSelection, selectionBounds, visibleNode, worldBounds } from "./geometry.ts";

export type SnapGuide = { axis: "x" | "y"; position: number };
type Target = { axis: "x" | "y"; position: number; priority: number };

/** Snap transformed bounding edges/centres within a fixed screen-pixel tolerance. */
export function snapMove(document: DesignDocument, ids: string[], dx: number, dy: number, zoom: number): { dx: number; dy: number; guides: SnapGuide[] } {
  const roots = movableSelection(document, ids), bounds = selectionBounds(document, roots);
  if (!bounds || !roots.length || !Number.isFinite(zoom) || zoom <= 0) return { dx, dy, guides: [] };
  const boardId = document.nodes[roots[0]].artboard_id;
  if (roots.some((id) => document.nodes[id].artboard_id !== boardId)) return { dx, dy, guides: [] };
  const board = document.artboards.find((item) => item.id === boardId);
  if (!board) return { dx, dy, guides: [] };
  const targets: Target[] = [];
  const add = (x: number, y: number, w: number, h: number, priority: number) => {
    for (const position of [x, x + w / 2, x + w]) targets.push({ axis: "x", position, priority });
    for (const position of [y, y + h / 2, y + h]) targets.push({ axis: "y", position, priority });
  };
  add(board.frame.x, board.frame.y, board.frame.w, board.frame.h, 0);
  const selected = new Set(roots);
  for (const node of Object.values(document.nodes)) {
    if (node.artboard_id !== boardId || !visibleNode(document, node)) continue;
    let current: Node | undefined = node, excluded = false;
    while (current) {
      if (selected.has(current.id)) { excluded = true; break; }
      current = current.parent_id ? document.nodes[current.parent_id] : undefined;
    }
    if (excluded) continue;
    const b = worldBounds(document, node.id);
    add(b.x, b.y, b.w, b.h, 1);
  }
  const guides: SnapGuide[] = [];
  const snap = (axis: "x" | "y", delta: number) => {
    const origin = axis === "x" ? bounds.x : bounds.y;
    const length = axis === "x" ? bounds.w : bounds.h;
    const edges = [origin + delta, origin + length / 2 + delta, origin + length + delta];
    let best: { offset: number; target: Target } | undefined;
    const tolerance = 6 / zoom;
    for (const target of targets) {
      if (target.axis !== axis) continue;
      for (const edge of edges) {
        const offset = target.position - edge;
        if (Math.abs(offset) > tolerance) continue;
        if (!best || Math.abs(offset) < Math.abs(best.offset) || (Math.abs(offset) === Math.abs(best.offset) && target.priority < best.target.priority)) best = { offset, target };
      }
    }
    if (!best) return delta;
    guides.push({ axis, position: best.target.position });
    return delta + best.offset;
  };
  return { dx: snap("x", dx), dy: snap("y", dy), guides };
}
