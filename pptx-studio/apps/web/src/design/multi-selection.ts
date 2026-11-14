import type { DesignDocument, Node, Operation } from "@outdeck/design-model";
import { movableSelection, nodeWorldTransform, worldBounds } from "./geometry.ts";

export type Arrangement = "left" | "center-x" | "right" | "top" | "center-y" | "bottom" | "distribute-x" | "distribute-y";

export function topLevelSelection(document: DesignDocument, ids: string[]): string[] {
  const selected = new Set(ids);
  return ids.filter((id) => {
    let node = document.nodes[id];
    if (!node) return false;
    while (node.parent_id) {
      if (selected.has(node.parent_id)) return false;
      node = document.nodes[node.parent_id];
      if (!node) return false;
    }
    return true;
  });
}

function moveNode(document: DesignDocument, node: Node, dx: number, dy: number): Operation {
  const m = node.parent_id ? nodeWorldTransform(document, node.parent_id) : [1, 0, 0, 1, 0, 0];
  const det = m[0] * m[3] - m[1] * m[2];
  if (Math.abs(det) < 1e-9) throw new Error("O grupo selecionado não pode ser movido.");
  const x = (m[3] * dx - m[2] * dy) / det, y = (-m[1] * dx + m[0] * dy) / det;
  return { op: "node.update", id: node.id, patch: { frame: { ...node.frame, x: node.frame.x + x, y: node.frame.y + y } } };
}

/** Move selected roots in world coordinates, including rotated parent groups. */
export function planNudge(document: DesignDocument, ids: string[], dx: number, dy: number): Operation[] {
  if (!Number.isFinite(dx) || !Number.isFinite(dy) || (!dx && !dy)) return [];
  const selected = topLevelSelection(document, ids), movable = movableSelection(document, ids);
  if (selected.length !== movable.length) throw new Error("Desbloqueie e mostre os objetos selecionados antes de movê-los.");
  return movable.map((id) => moveNode(document, document.nodes[id], dx, dy));
}

/** Align or distribute a selection with a single common parent and artboard. */
export function planArrangement(document: DesignDocument, ids: string[], arrangement: Arrangement): Operation[] {
  const selected = topLevelSelection(document, ids), movable = movableSelection(document, ids);
  if (selected.length !== movable.length) throw new Error("Desbloqueie e mostre os objetos selecionados antes de organizá-los.");
  if (movable.length < 2) throw new Error("Selecione pelo menos dois objetos independentes.");
  const nodes = movable.map((id) => document.nodes[id]), first = nodes[0];
  if (nodes.some((node) => node.artboard_id !== first.artboard_id || (node.parent_id ?? null) !== (first.parent_id ?? null))) {
    throw new Error("Organize objetos da mesma prancheta e do mesmo grupo.");
  }
  const entries = nodes.map((node) => ({ node, box: worldBounds(document, node.id) }));
  const left = Math.min(...entries.map((e) => e.box.x)), top = Math.min(...entries.map((e) => e.box.y));
  const right = Math.max(...entries.map((e) => e.box.x + e.box.w)), bottom = Math.max(...entries.map((e) => e.box.y + e.box.h));
  const deltas = new Map<string, [number, number]>();
  if (arrangement === "distribute-x" || arrangement === "distribute-y") {
    if (entries.length < 3) throw new Error("Selecione pelo menos três objetos para distribuir.");
    const horizontal = arrangement === "distribute-x";
    entries.sort((a, b) => (horizontal ? a.box.x - b.box.x : a.box.y - b.box.y) || a.node.id.localeCompare(b.node.id));
    const start = horizontal ? left : top, end = horizontal ? right : bottom;
    const total = entries.reduce((sum, e) => sum + (horizontal ? e.box.w : e.box.h), 0);
    const gap = (end - start - total) / (entries.length - 1);
    let cursor = start;
    for (const entry of entries) {
      const delta = cursor - (horizontal ? entry.box.x : entry.box.y);
      deltas.set(entry.node.id, horizontal ? [delta, 0] : [0, delta]);
      cursor += (horizontal ? entry.box.w : entry.box.h) + gap;
    }
  } else {
    for (const { node, box } of entries) {
      const dx = arrangement === "left" ? left - box.x : arrangement === "center-x" ? (left + right - box.w) / 2 - box.x : arrangement === "right" ? right - box.x - box.w : 0;
      const dy = arrangement === "top" ? top - box.y : arrangement === "center-y" ? (top + bottom - box.h) / 2 - box.y : arrangement === "bottom" ? bottom - box.y - box.h : 0;
      deltas.set(node.id, [dx, dy]);
    }
  }
  return entries.flatMap(({ node }): Operation[] => {
    const [dx, dy] = deltas.get(node.id)!;
    return Math.abs(dx) < 1e-9 && Math.abs(dy) < 1e-9 ? [] : [moveNode(document, node, dx, dy)];
  });
}
