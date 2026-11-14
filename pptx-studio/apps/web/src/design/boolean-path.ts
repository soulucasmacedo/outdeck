import paper from "paper";
import type { DesignDocument, Node, Operation, PathCommand } from "@outdeck/design-model";
import { compareLayers } from "./layer-order.ts";
import { movableSelection } from "./geometry.ts";

export type BooleanOperation = "union" | "subtract" | "intersect" | "exclude";

/** Apply a boolean operation to two adjacent filled vector layers in one transaction. */
export function planBoolean(document: DesignDocument, ids: string[], operation: BooleanOperation): { operations: Operation[]; selectedId?: string } {
  if (ids.length !== 2 || movableSelection(document, ids).length !== 2) throw new Error("Selecione dois objetos visíveis e desbloqueados.");
  const selected = ids.map((id) => document.nodes[id]).sort(compareLayers);
  const [bottom, top] = selected;
  if (bottom.artboard_id !== top.artboard_id || (bottom.parent_id ?? null) !== (top.parent_id ?? null)) throw new Error("Selecione objetos da mesma prancheta e do mesmo grupo.");
  const siblings = Object.values(document.nodes).filter((n) => n.artboard_id === bottom.artboard_id && (n.parent_id ?? null) === (bottom.parent_id ?? null)).sort(compareLayers);
  if (siblings.findIndex((n) => n.id === top.id) - siblings.findIndex((n) => n.id === bottom.id) !== 1) throw new Error("Coloque os objetos lado a lado na ordem de camadas antes de combiná-los.");
  const parent = bottom.parent_id ? document.nodes[bottom.parent_id] : undefined;
  if (parent?.kind === "group" && parent.mask && ids.includes(parent.mask.node_id)) throw new Error("Remova a máscara do grupo antes de combinar seus objetos.");
  for (const node of selected) {
    if (!["rect", "ellipse", "path"].includes(node.kind)) throw new Error("Operações booleanas aceitam apenas formas e caminhos.");
    if (!(node.style?.fills?.length) || (node.style?.blend_mode ?? "normal") !== "normal" || node.style?.effects?.length) throw new Error("Use formas preenchidas sem efeitos ou mesclagem para combiná-las.");
  }
  const scope = new paper.PaperScope();
  scope.setup(new scope.Size(1, 1));
  scope.settings.insertItems = false;
  const build = (node: Node): paper.PathItem => {
    let item: paper.PathItem;
    if (node.kind === "rect") {
      const { w, h } = node.frame, radii = node.style?.corner_radii ?? { tl: 0, tr: 0, br: 0, bl: 0 };
      const factor = Math.min(1, w / Math.max(radii.tl + radii.tr, 1e-12), w / Math.max(radii.bl + radii.br, 1e-12), h / Math.max(radii.tl + radii.bl, 1e-12), h / Math.max(radii.tr + radii.br, 1e-12));
      const a = radii.tl * factor, b = radii.tr * factor, c = radii.br * factor, d = radii.bl * factor, k = 0.5522847498307936;
      const path = new scope.Path({ insert: false });
      path.moveTo(new scope.Point(a, 0)); path.lineTo(new scope.Point(w - b, 0));
      if (b) path.cubicCurveTo(new scope.Point(w - b + k * b, 0), new scope.Point(w, b - k * b), new scope.Point(w, b));
      path.lineTo(new scope.Point(w, h - c));
      if (c) path.cubicCurveTo(new scope.Point(w, h - c + k * c), new scope.Point(w - c + k * c, h), new scope.Point(w - c, h));
      path.lineTo(new scope.Point(d, h));
      if (d) path.cubicCurveTo(new scope.Point(d - k * d, h), new scope.Point(0, h - d + k * d), new scope.Point(0, h - d));
      path.lineTo(new scope.Point(0, a));
      if (a) path.cubicCurveTo(new scope.Point(0, a - k * a), new scope.Point(a - k * a, 0), new scope.Point(a, 0));
      path.closed = true; item = path;
    }
    else if (node.kind === "ellipse") item = new scope.Path.Ellipse(new scope.Rectangle(0, 0, node.frame.w, node.frame.h));
    else if (node.kind === "path") {
      const compound = new scope.CompoundPath({ insert: false });
      let path: paper.Path | undefined;
      for (const command of node.path.commands) {
        if (command.op === "move") {
          if (path && !path.closed) throw new Error("Feche os caminhos antes de combiná-los.");
          path = new scope.Path({ insert: false }); compound.addChild(path); path.moveTo(new scope.Point(command.x, command.y));
        } else if (!path) throw new Error("Caminho inválido.");
        else if (command.op === "line") path.lineTo(new scope.Point(command.x, command.y));
        else if (command.op === "cubic") path.cubicCurveTo(new scope.Point(command.x1, command.y1), new scope.Point(command.x2, command.y2), new scope.Point(command.x, command.y));
        else if (command.op === "quadratic") path.quadraticCurveTo(new scope.Point(command.x1, command.y1), new scope.Point(command.x, command.y));
        else path.closed = true;
      }
      if (!path || !path.closed) throw new Error("Feche os caminhos antes de combiná-los.");
      item = compound;
      item.fillRule = node.path.fill_rule === "evenodd" ? "evenodd" : "nonzero";
    } else throw new Error("Tipo de objeto incompatível.");
    item.translate(new scope.Point(node.frame.x, node.frame.y));
    if (node.rotation) item.rotate(node.rotation, new scope.Point(node.frame.x + node.frame.w / 2, node.frame.y + node.frame.h / 2));
    return item;
  };
  try {
    const a = build(bottom), b = build(top);
    const result = operation === "union" ? a.unite(b, { insert: false }) : operation === "subtract" ? a.subtract(b, { insert: false })
      : operation === "intersect" ? a.intersect(b, { insert: false }) : a.exclude(b, { insert: false });
    const box = result.bounds;
    if (!Number.isFinite(box.x + box.y + box.width + box.height)) throw new Error("A geometria resultante é inválida.");
    if (box.width < 1e-7 || box.height < 1e-7 || result.isEmpty()) return { operations: [{ op: "node.remove", id: top.id }, { op: "node.remove", id: bottom.id }] };
    const paths = result instanceof scope.CompoundPath ? result.children as paper.Path[] : [result as paper.Path];
    const commands: PathCommand[] = [];
    const coords = (p: paper.Point) => ({ x: p.x - box.x, y: p.y - box.y });
    for (const path of paths) {
      if (!path.closed || !path.segments.length) throw new Error("A operação retornou um caminho aberto.");
      const first = path.segments[0]; commands.push({ op: "move", ...coords(first.point) });
      const segment = (a: paper.Segment, b: paper.Segment) => {
        const end = coords(b.point), out = a.handleOut, incoming = b.handleIn;
        if (out.length > 1e-9 || incoming.length > 1e-9) {
          const c1 = coords(a.point.add(out)), c2 = coords(b.point.add(incoming));
          commands.push({ op: "cubic", x1: c1.x, y1: c1.y, x2: c2.x, y2: c2.y, ...end });
        } else commands.push({ op: "line", ...end });
      };
      for (let i = 1; i < path.segments.length; i++) segment(path.segments[i - 1], path.segments[i]);
      const last = path.segments[path.segments.length - 1];
      if (last.handleOut.length > 1e-9 || first.handleIn.length > 1e-9) segment(last, first);
      commands.push({ op: "close" });
    }
    if (!commands.length) throw new Error("A operação não gerou geometria utilizável.");
    const labels: Record<BooleanOperation, string> = { union: "união", subtract: "subtração", intersect: "interseção", exclude: "exclusão" };
    const node: Node = { ...bottom, kind: "path", name: `${bottom.name || "Forma"} · ${labels[operation]}`, frame: { x: box.x, y: box.y, w: box.width, h: box.height }, rotation: 0, path: { commands, fill_rule: "evenodd" } };
    return { operations: [{ op: "node.replace", node }, { op: "node.remove", id: top.id }], selectedId: bottom.id };
  } finally { scope.project.remove(); }
}
