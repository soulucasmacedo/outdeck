import type { Frame, Node, PathCommand, PathData } from "@outdeck/design-model";

export type VectorTool = "select" | "pen" | "points" | "rect" | "ellipse" | "text";
export type Anchor = { x: number; y: number; inX: number; inY: number; outX: number; outY: number };
export type PointHandle = "anchor" | "control1" | "control2";
type PathNode = Extract<Node, { kind: "path" }>;

function closingAnchorIndex(commands: PathCommand[], startIndex: number): number | undefined {
  const start = commands[startIndex];
  if (start?.op !== "move") return;
  for (let i = startIndex + 1; i < commands.length; i++) {
    const command = commands[i];
    if (command.op === "move") return;
    if (command.op === "close") {
      const end = commands[i - 1];
      if (i - 1 > startIndex && end.op !== "close" && end.op !== "move" && Math.abs(end.x - start.x) < 1e-8 && Math.abs(end.y - start.y) < 1e-8) return i - 1;
      return;
    }
  }
}

/** An explicit closing segment shares its endpoint with its own subpath's first anchor. */
export function isDuplicateClosingAnchor(commands: PathCommand[], index: number): boolean {
  for (let i = index - 1; i >= 0; i--) {
    if (commands[i].op === "close") return false;
    if (commands[i].op === "move") return closingAnchorIndex(commands, i) === index;
  }
  return false;
}

/** Convert editable anchors and symmetric/asymmetric handles to native path commands. */
export function pathFromAnchors(anchors: Anchor[], closed: boolean): { frame: Frame; path: PathData } {
  if (anchors.length < 2 || (closed && anchors.length < 3)) throw new Error("Adicione mais pontos ao caminho.");
  const all = anchors.flatMap((a) => [{ x: a.x, y: a.y }, { x: a.x + a.inX, y: a.y + a.inY }, { x: a.x + a.outX, y: a.y + a.outY }]);
  const minX = Math.min(...all.map((p) => p.x)), minY = Math.min(...all.map((p) => p.y));
  const maxX = Math.max(...all.map((p) => p.x)), maxY = Math.max(...all.map((p) => p.y));
  const commands: PathCommand[] = [{ op: "move", x: anchors[0].x - minX, y: anchors[0].y - minY }];
  const append = (a: Anchor, b: Anchor) => {
    if (a.outX || a.outY || b.inX || b.inY) commands.push({ op: "cubic", x1: a.x + a.outX - minX, y1: a.y + a.outY - minY, x2: b.x + b.inX - minX, y2: b.y + b.inY - minY, x: b.x - minX, y: b.y - minY });
    else commands.push({ op: "line", x: b.x - minX, y: b.y - minY });
  };
  for (let i = 1; i < anchors.length; i++) append(anchors[i - 1], anchors[i]);
  if (closed) {
    const last = anchors[anchors.length - 1], first = anchors[0];
    if (last.outX || last.outY || first.inX || first.inY) append(last, first);
    commands.push({ op: "close" });
  }
  return { frame: { x: minX, y: minY, w: Math.max(1, maxX - minX), h: Math.max(1, maxY - minY) }, path: { commands, fill_rule: "nonzero" } };
}

/** Move one native anchor/control and expand its frame without moving the artwork. */
export function movePathHandle(node: PathNode, index: number, handle: PointHandle, x: number, y: number): { frame: Frame; path: PathData } {
  if (!Number.isFinite(x) || !Number.isFinite(y)) throw new Error("Ponto inválido.");
  const path = structuredClone(node.path), command = path.commands[index];
  if (!command || command.op === "close") throw new Error("Ponto indisponível.");
  if (handle === "anchor") {
    const closingIndex = command.op === "move" ? closingAnchorIndex(path.commands, index) : undefined;
    const dx = x - command.x, dy = y - command.y;
    command.x = x; command.y = y;
    if (command.op === "cubic") { command.x2 += dx; command.y2 += dy; }
    if (command.op === "quadratic") { command.x1 += dx; command.y1 += dy; }
    const next = path.commands[index + 1];
    if (next?.op === "cubic" || next?.op === "quadratic") { next.x1 += dx; next.y1 += dy; }
    // Closed subpaths may repeat their first anchor just before close.
    const last = closingIndex === undefined ? undefined : path.commands[closingIndex];
    if (last && last.op !== "close") {
      last.x += dx; last.y += dy;
      if (last.op === "cubic") { last.x2 += dx; last.y2 += dy; }
      if (last.op === "quadratic") { last.x1 += dx; last.y1 += dy; }
    }
  } else if (handle === "control1" && (command.op === "cubic" || command.op === "quadratic")) {
    command.x1 = x; command.y1 = y;
  } else if (handle === "control2" && command.op === "cubic") {
    command.x2 = x; command.y2 = y;
  } else throw new Error("Controle indisponível.");

  const points: Array<{ x: number; y: number }> = [];
  for (const item of path.commands) {
    if (item.op === "close") continue;
    points.push({ x: item.x, y: item.y });
    if (item.op === "cubic" || item.op === "quadratic") points.push({ x: item.x1, y: item.y1 });
    if (item.op === "cubic") points.push({ x: item.x2, y: item.y2 });
  }
  const minX = Math.min(0, ...points.map((p) => p.x)), minY = Math.min(0, ...points.map((p) => p.y));
  const width = Math.max(node.frame.w, ...points.map((p) => p.x)) - minX;
  const height = Math.max(node.frame.h, ...points.map((p) => p.y)) - minY;
  for (const item of path.commands) {
    if (item.op === "close") continue;
    item.x -= minX; item.y -= minY;
    if (item.op === "cubic" || item.op === "quadratic") { item.x1 -= minX; item.y1 -= minY; }
    if (item.op === "cubic") { item.x2 -= minX; item.y2 -= minY; }
  }
  const angle = (node.rotation ?? 0) * Math.PI / 180, c = Math.cos(angle), s = Math.sin(angle);
  const old = node.frame;
  const tx = old.x + old.w / 2 - c * old.w / 2 + s * old.h / 2 + c * minX - s * minY;
  const ty = old.y + old.h / 2 - s * old.w / 2 - c * old.h / 2 + s * minX + c * minY;
  return { frame: { x: tx - width / 2 + c * width / 2 - s * height / 2, y: ty - height / 2 + s * width / 2 + c * height / 2, w: width, h: height }, path };
}
