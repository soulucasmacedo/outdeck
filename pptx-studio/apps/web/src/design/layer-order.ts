import type { DesignDocument, Node, Operation } from "@outdeck/design-model";

// Rust resolves equal z-indices by the UTF-8 byte order of IDs.
const encoder = new TextEncoder();
export function compareLayers(a: Node, b: Node): number {
  const z = (a.z_index ?? 0) - (b.z_index ?? 0);
  if (z) return z;
  const left = encoder.encode(a.id), right = encoder.encode(b.id);
  for (let i = 0; i < Math.min(left.length, right.length); i++) {
    if (left[i] !== right[i]) return left[i] - right[i];
  }
  return left.length - right.length;
}

function sameOrder(left: Node[], right: Node[]): boolean {
  return left.length === right.length && left.every((node, index) => node.id === right[index].id);
}

/** A group can occupy only one uninterrupted position in its parent's stack. */
export function groupingPreservesOrder(siblings: Node[], selected: Set<string>, group: Node): boolean {
  const sorted = [...siblings].sort(compareLayers);
  const indices = sorted.flatMap((node, index) => selected.has(node.id) ? [index] : []);
  if (indices.length !== selected.size || !indices.length || indices[indices.length - 1] - indices[0] + 1 !== indices.length) return false;
  const expected = [...sorted.slice(0, indices[0]), group, ...sorted.slice(indices[indices.length - 1] + 1)];
  const actual = [...sorted.filter((node) => !selected.has(node.id)), group].sort(compareLayers);
  return sameOrder(expected, actual);
}

/** Flattening is safe only if the children fit where their group was drawn. */
export function ungroupingPreservesOrder(siblings: Node[], groupId: string, children: Node[]): boolean {
  const orderedChildren = [...children].sort(compareLayers);
  const sorted = [...siblings].sort(compareLayers);
  if (!sorted.some((node) => node.id === groupId)) return false;
  const expected = sorted.flatMap((node) => node.id === groupId ? orderedChildren : [node]);
  const actual = [...sorted.filter((node) => node.id !== groupId), ...children].sort(compareLayers);
  return sameOrder(expected, actual);
}

export type LayerMove = "forward" | "backward" | "front" | "back";
/** Build one atomic transaction whose final order matches the requested move. */
export function planLayerMove(document: DesignDocument, id: string, move: LayerMove): Operation[] {
  const node = document.nodes[id];
  if (!node) throw new Error("A camada selecionada não existe mais.");
  if (document.artboards.find((board) => board.id === node.artboard_id)?.locked) throw new Error("Desbloqueie a prancheta antes de reordenar.");
  let ancestor: Node | undefined = node;
  while (ancestor) {
    if (ancestor.locked) throw new Error("Desbloqueie a camada e seus grupos antes de reordenar.");
    ancestor = ancestor.parent_id ? document.nodes[ancestor.parent_id] : undefined;
  }
  const siblings = Object.values(document.nodes).filter((item) =>
    item.artboard_id === node.artboard_id && (item.parent_id ?? null) === (node.parent_id ?? null),
  ).sort(compareLayers);
  const index = siblings.findIndex((item) => item.id === id);
  const destination = move === "front" ? siblings.length - 1 : move === "back" ? 0
    : move === "forward" ? Math.min(index + 1, siblings.length - 1) : Math.max(index - 1, 0);
  if (index === destination) return [];
  const ordered = siblings.filter((item) => item.id !== id);
  ordered.splice(destination, 0, node);
  const previous = ordered[destination - 1], next = ordered[destination + 1];
  const values = [node.z_index ?? 0, previous?.z_index ?? 0, (previous?.z_index ?? 0) + 1,
    next?.z_index ?? 0, (next?.z_index ?? 0) - 1, -2147483648, 2147483647];
  for (const z of values) {
    if (!Number.isInteger(z) || z < -2147483648 || z > 2147483647) continue;
    const candidate = { ...node, z_index: z };
    if ((!previous || compareLayers(previous, candidate) < 0) && (!next || compareLayers(candidate, next) < 0)) {
      return [{ op: "node.update", id, patch: { z_index: z } }];
    }
  }
  // Equal or adjacent indices may leave no representable position for this ID.
  // Renumber only when doing so can be committed atomically without touching locks.
  if (siblings.some((item) => item.locked)) throw new Error("Desbloqueie as camadas deste grupo para reorganizar índices empatados.");
  if (ordered.length > 500) throw new Error("Há camadas demais para reordenar em uma única operação.");
  const start = -Math.floor(ordered.length / 2);
  return ordered.flatMap((item, position): Operation[] => {
    const z = start + position;
    return (item.z_index ?? 0) === z ? [] : [{ op: "node.update", id: item.id, patch: { z_index: z } }];
  });
}
