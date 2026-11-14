import type { DesignDocument, Node } from "@outdeck/design-model";

export type Matrix = [number, number, number, number, number, number];
export type Bounds = { x: number; y: number; w: number; h: number };

export function nodeWorldTransform(document: DesignDocument, id: string): Matrix {
  const n = document.nodes[id];
  const t = ((n.rotation ?? 0) * Math.PI) / 180, c = Math.cos(t), s = Math.sin(t);
  const { x, y, w, h } = n.frame;
  const local: Matrix = [c, s, -s, c, x + w / 2 - c * w / 2 + s * h / 2, y + h / 2 - s * w / 2 - c * h / 2];
  if (!n.parent_id) {
    const board = document.artboards.find((item) => item.id === n.artboard_id)!;
    local[4] += board.frame.x;
    local[5] += board.frame.y;
    return local;
  }
  const parent = nodeWorldTransform(document, n.parent_id);
  return [parent[0] * local[0] + parent[2] * local[1], parent[1] * local[0] + parent[3] * local[1],
    parent[0] * local[2] + parent[2] * local[3], parent[1] * local[2] + parent[3] * local[3],
    parent[0] * local[4] + parent[2] * local[5] + parent[4], parent[1] * local[4] + parent[3] * local[5] + parent[5]];
}

export function worldBounds(document: DesignDocument, id: string): Bounds {
  const node = document.nodes[id], m = nodeWorldTransform(document, id);
  const points = [[0, 0], [node.frame.w, 0], [0, node.frame.h], [node.frame.w, node.frame.h]]
    .map(([x, y]) => ({ x: m[0] * x + m[2] * y + m[4], y: m[1] * x + m[3] * y + m[5] }));
  const x = Math.min(...points.map((p) => p.x)), y = Math.min(...points.map((p) => p.y));
  return { x, y, w: Math.max(...points.map((p) => p.x)) - x, h: Math.max(...points.map((p) => p.y)) - y };
}

export function visibleNode(document: DesignDocument, node: Node): boolean {
  let current: Node | undefined = node;
  while (current) {
    if (current.visible === false) return false;
    current = current.parent_id ? document.nodes[current.parent_id] : undefined;
  }
  return true;
}

export function movableSelection(document: DesignDocument, ids: string[]): string[] {
  const selected = new Set(ids);
  return ids.filter((id) => {
    let node: Node | undefined = document.nodes[id];
    if (!node || document.artboards.find((board) => board.id === node!.artboard_id)?.locked) return false;
    if (node.locked || !visibleNode(document, node)) return false;
    while (node.parent_id) {
      if (selected.has(node.parent_id)) return false;
      node = document.nodes[node.parent_id];
      if (!node || node.locked) return false;
    }
    return true;
  });
}

export function selectionBounds(document: DesignDocument, ids: string[]): Bounds | null {
  const boxes = movableSelection(document, ids).map((id) => worldBounds(document, id));
  if (!boxes.length) return null;
  const x = Math.min(...boxes.map((b) => b.x)), y = Math.min(...boxes.map((b) => b.y));
  return { x, y, w: Math.max(...boxes.map((b) => b.x + b.w)) - x, h: Math.max(...boxes.map((b) => b.y + b.h)) - y };
}
