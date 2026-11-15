import { useEffect, useRef, useState } from "react";
import type { DesignDocument, Node, Operation, Frame } from "@outdeck/design-model";
import { createDesignRenderer, visibleResourceIds } from "@outdeck/design-renderer";
import { downloadBlob } from "../api";
import type { DesignDispatch } from "./types";
import { movableSelection, nodeWorldTransform, selectionBounds } from "./geometry";
import { prepareSnap } from "./snapping";
import type { SnapGuide } from "./snapping";
import { isDuplicateClosingAnchor, movePathHandle, pathFromAnchors } from "./vector-path";
import type { Anchor, PointHandle, VectorTool } from "./vector-path";
import { rgb, uid } from "./types";
import { Copy, Trash2, ChevronUp, ChevronDown, Type, Group } from "lucide-react";
import InlineTextEditor from "./InlineTextEditor";
import {richTextPatch,richTextRuns} from '@outdeck/design-model';
import {resizeSelection} from './resize-selection';

type Camera = { x: number; y: number; scale: number };
type Renderer = Awaited<ReturnType<typeof createDesignRenderer>>;
async function resourceMap(
  document: DesignDocument,
  signal: AbortSignal,
  resources: Map<string, string>,
) {
  const used = visibleResourceIds(document);
  const retained = new Set(
    Object.values(document.assets)
      .filter((a) => used.has(a.id))
      .map((a) => `${a.id}:${a.uri}`),
  );
  for (const key of resources.keys())
    if (!retained.has(key)) resources.delete(key);
  const entries = await Promise.all(
    Object.values(document.assets)
      .filter(
        (asset) =>
          used.has(asset.id) &&
          /^(\/api\/v1\/media\/assets\/|\/api\/v1\/design\/fonts\/gf-[a-z0-9-]+\/file$|assets\/|catalog\/)/.test(asset.uri),
      )
      .map(async (asset) => {
        const cacheKey = `${asset.id}:${asset.uri}`;
        if (!resources.has(cacheKey)) {
          const path = asset.uri.startsWith("assets/")
            ? `/api/v1/media/assets/${asset.uri.slice(7).replace(/\.(png|jpe?g|webp)$/i, "")}`
            : asset.uri;
          const blob = asset.uri.startsWith("catalog/")
            ? await fetch(`/fonts/${encodeURIComponent(asset.uri.slice(8))}`, {
                signal,
              }).then((r) => {
                if (!r.ok) throw new Error("Fonte do catálogo indisponível.");
                return r.blob();
              })
            : await downloadBlob(path, signal);
          const bytes = new Uint8Array(await blob.arrayBuffer());
          let binary = "";
          for (let i = 0; i < bytes.length; i += 8192)
            binary += String.fromCharCode(...bytes.subarray(i, i + 8192));
          resources.set(cacheKey, btoa(binary));
        }
        return [asset.id, resources.get(cacheKey)!] as const;
      }),
  );
  return Object.fromEntries(entries);
}

export default function DesignCanvas({
  document,
  selected,
  activeArtboard,
  overview = false,
  tool,
  onToolChange,
  onSelect,
  dispatch,
  editingTextId,
  onCloseText,
  onEditText,
  onEditImage,
  onDuplicate,
  onRemove,
  onReorder,
  onGroup,
  busy,
  onCreateShape,
}: {
  document: DesignDocument;
  selected: string[];
  activeArtboard?: string;
  overview?: boolean;
  tool: VectorTool;
  onToolChange: (tool: VectorTool) => void;
  onSelect: (ids: string[]) => void;
  dispatch: DesignDispatch;
  editingTextId: string | null;
  onCloseText: () => void;
  onEditText: (id: string) => void;
  onEditImage: (id: string) => void;
  onDuplicate: () => void;
  onRemove: () => void;
  onReorder: (move: "forward" | "backward") => void;
  onGroup: () => void;
  busy: boolean;
  onCreateShape: (kind: "rect" | "ellipse" | "text", frame: Frame) => void;
}) {
  const canvas = useRef<HTMLCanvasElement>(null),
    host = useRef<HTMLDivElement>(null),
    renderer = useRef<Renderer | null>(null);
  const resourceCache = useRef(new Map<string, string>());
  const activeView=useRef(activeArtboard);activeView.current=overview?undefined:activeArtboard;
  const editingRef = useRef(editingTextId); editingRef.current = editingTextId;
  const latest = useRef(document),
    authoritative = useRef(document),
    camera = useRef<Camera>({ x: -80, y: -80, scale: 0.5 });
  authoritative.current = document;
  const [ready, setReady] = useState(false),
    [backend, setBackend] = useState("Carregando motor…"),
    [error, setError] = useState(""),
    [resourceError, setResourceError] = useState("");
  const [size, setSize] = useState({ width: 1, height: 1 });
  const [zoom, setZoom] = useState(50);
  const [snapEnabled, setSnapEnabled] = useState(true);
  const [guides, setGuides] = useState<SnapGuide[]>([]);
  const [editingSession, setEditingSession] = useState<{ node: Extract<Node, {kind:"text"}>; version: number } | null>(null);
  const [, paint] = useState(0);
  const request = useRef<() => void>(() => undefined);
  const pen = useRef<{ boardId: string; anchors: Anchor[]; hover?: { x: number; y: number } } | null>(null);
  const penDrag = useRef<number | null>(null);
  const penCommitting = useRef(false);
  const pointDrag = useRef<{ id: string; index: number; handle: PointHandle; before: DesignDocument; moved: boolean } | null>(null);
  const shapeDrag = useRef<{ kind: "rect" | "ellipse" | "text"; boardId: string; version: number; startX: number; startY: number; frame: Frame; moved: boolean } | null>(null);
  const drag = useRef<{
    x: number;
    y: number;
    pan: boolean;
    resize: false|'corner'|'side';
    moved: boolean;
    before: DesignDocument;
    ids: string[];
    startCamera: Camera;
    snap: ReturnType<typeof prepareSnap>;
  } | null>(null);
  if (!drag.current && !pointDrag.current) latest.current = document;
  function transform(
    id: string,
    doc = latest.current,
  ): [number, number, number, number, number, number] {
    return nodeWorldTransform(doc, id);
  }
  const fit = () => {
    const boards = activeView.current
      ? latest.current.artboards.filter((b) => b.id === activeView.current)
      : latest.current.artboards;
    if (!boards.length || !host.current) return;
    const left = Math.min(...boards.map((a) => a.frame.x)),
      top = Math.min(...boards.map((a) => a.frame.y));
    const right = Math.max(...boards.map((a) => a.frame.x + a.frame.w)),
      bottom = Math.max(...boards.map((a) => a.frame.y + a.frame.h));
    const box = host.current.getBoundingClientRect();
    const scale = Math.max(
      0.025,
      Math.min(
        2,
        (box.width - 100) / (right - left),
        (box.height - 100) / (bottom - top),
      ),
    );
    camera.current = {
      x: left - (box.width / scale - (right - left)) / 2,
      y: top - (box.height / scale - (bottom - top)) / 2,
      scale,
    };
    paint((v) => v + 1);
    setZoom(Math.round(scale * 100));
    request.current();
  };
  useEffect(() => {
    if (!canvas.current || !host.current) return;
    let disposed = false,
      drawing = false,
      pending = false,
      frame = 0,
      lastDocument: DesignDocument | null = null,
      lastBoard: string|undefined,
      lastEditing: string|null = null;
    const controller = new AbortController();
    const observer = new ResizeObserver(([entry]) => {
      setSize({
        width: entry.contentRect.width,
        height: entry.contentRect.height,
      });
      request.current();
    });
    observer.observe(host.current);
    request.current = () => {
      pending = true;
      if (drawing || frame || !renderer.current || disposed) return;
      frame = requestAnimationFrame(() => {
      frame = 0;
      if (disposed || !renderer.current || !host.current) return;
      drawing = true;
      void (async () => {
        try {
          if (pending && !disposed && renderer.current && host.current) {
            pending = false;
            const doc = latest.current;
            const boardAtStart = activeView.current, editingAtStart = editingRef.current;
            if (lastDocument !== doc || lastBoard!==boardAtStart || lastEditing!==editingAtStart) {
              let view=boardAtStart?{...doc,artboards:doc.artboards.filter(b=>b.id===boardAtStart),nodes:Object.fromEntries(Object.entries(doc.nodes).filter(([,n])=>n.artboard_id===boardAtStart))}:doc;
              const hidden = editingAtStart && view.nodes[editingAtStart];
              if (hidden) view = { ...view, nodes: { ...view.nodes, [hidden.id]: { ...hidden, visible: false } } };
              await renderer.current.setDocument(
                view,
                await resourceMap(
                  view,
                  controller.signal,
                  resourceCache.current,
                ),
              );
              lastDocument = doc;
              lastBoard=boardAtStart;
              lastEditing=editingAtStart;
            }
            if (doc !== latest.current || boardAtStart !== activeView.current || editingAtStart !== editingRef.current) { pending = true; return; }
            const bounds = host.current.getBoundingClientRect();
            await renderer.current.render({
              width: bounds.width,
              height: bounds.height,
              dpr: Math.min(devicePixelRatio, 2),
              ...camera.current,
            });
            setResourceError(renderer.current.diagnostics.assetErrors?.length
              ? "Alguns recursos não puderam ser desenhados. Confira a biblioteca de imagens."
              : "");
          }
        } catch (err) {
          if (!disposed)
            setError(
              err instanceof Error
                ? err.message
                : "O motor não conseguiu renderizar este projeto.",
            );
        } finally {
          drawing = false;
          if (pending && !disposed) request.current();
        }
      })();
      });
    };
    void createDesignRenderer(canvas.current)
      .then((value) => {
        if (disposed) {
          value.destroy();
          return;
        }
        renderer.current = value;
        setBackend(
          value.backend === "webgpu"
            ? "WebGPU"
            : `CPU${value.fallbackReason ? " · modo de compatibilidade" : ""}`,
        );
        setReady(true);
        fit();
        request.current();
      })
      .catch((err) => {
        if (!disposed)
          setError(err instanceof Error ? err.message : "Motor indisponível.");
      });
    return () => {
      disposed = true;
      if (frame) cancelAnimationFrame(frame);
      controller.abort();
      observer.disconnect();
      renderer.current?.destroy();
      renderer.current = null;
    };
  }, []);
  useEffect(() => {
    request.current();
  }, [document, size, editingTextId]);
  useEffect(() => {
    if (!editingTextId) { setEditingSession(null); return; }
    const node = authoritative.current.nodes[editingTextId];
    if (!node || node.kind !== "text" || movableSelection(authoritative.current, [node.id]).length !== 1) {
      setError("Desbloqueie o texto e seus grupos antes de editá-lo."); onCloseText(); return;
    }
    setError("");
    setEditingSession({ node, version: authoritative.current.version });
  }, [editingTextId]);
  useEffect(() => {
    if (ready) fit();
  }, [activeArtboard, overview, ready, size.width, size.height]);
  const world = (event: { clientX: number; clientY: number }) => {
    const bounds = host.current!.getBoundingClientRect(),
      c = camera.current;
    return {
      x: c.x + (event.clientX - bounds.left) / c.scale,
      y: c.y + (event.clientY - bounds.top) / c.scale,
    };
  };
  // Keep a selected text box interactive while its next renderer frame is
  // pending, including clicks in whitespace rather than directly on a glyph.
  const hitAt = (point: { x: number; y: number }) => {
    const node = selected.length === 1 ? authoritative.current.nodes[selected[0]] : undefined;
    if (node?.kind === "text" && movableSelection(authoritative.current, [node.id]).length === 1) {
      const m = nodeWorldTransform(authoritative.current, node.id), det = m[0] * m[3] - m[1] * m[2];
      if (Math.abs(det) > 1e-9) {
        const x=point.x-m[4], y=point.y-m[5], lx=(m[3]*x-m[2]*y)/det, ly=(-m[1]*x+m[0]*y)/det;
        if (lx >= 0 && ly >= 0 && lx <= node.frame.w && ly <= node.frame.h) return {nodeId:node.id,artboardId:node.artboard_id};
      }
    }
    return renderer.current?.hitTest(point.x, point.y) ?? null;
  };
  function cancelPen() {
    pen.current = null; penDrag.current = null; paint((value) => value + 1); onToolChange("select");
  }
  function finishPen(closed: boolean) {
    const draft = pen.current, currentDoc = authoritative.current;
    if (!draft || penCommitting.current) return;
    const board = currentDoc.artboards.find((item) => item.id === draft.boardId);
    if (!board || board.locked) { setError("A prancheta não está disponível para edição."); return; }
    const anchors = [...draft.anchors];
    if (anchors.length > 2 && Math.hypot(anchors[anchors.length - 1].x - anchors[anchors.length - 2].x, anchors[anchors.length - 1].y - anchors[anchors.length - 2].y) * camera.current.scale < 3) anchors.pop();
    let geometry: ReturnType<typeof pathFromAnchors>;
    try { geometry = pathFromAnchors(anchors, closed); }
    catch (err) { setError(err instanceof Error ? err.message : "Não foi possível concluir o caminho."); return; }
    const z = Math.max(0, ...Object.values(currentDoc.nodes).filter((n) => n.artboard_id === board.id && !n.parent_id).map((n) => n.z_index ?? 0));
    const node: Node = { id: uid("path"), kind: "path", name: "Caminho Bézier", artboard_id: board.id,
      frame: geometry.frame, path: geometry.path, z_index: Math.min(2147483647, z + 1),
      style: { fills: closed ? [{ type: "solid", color: rgb("#A7B885") }] : [], stroke: { width: 3, paint: { type: "solid", color: rgb("#405232") }, cap: "round", join: "round" } } };
    penCommitting.current = true;
    void dispatch([{ op: "node.add", node }], "Desenhar caminho")
      .then(() => { pen.current = null; penDrag.current = null; onSelect([node.id]); onToolChange("select"); paint((value) => value + 1); })
      .catch(() => undefined)
      .finally(() => { penCommitting.current = false; });
  }
  function beginPoint(event: React.PointerEvent<SVGCircleElement>, id: string, index: number, handle: PointHandle) {
    event.preventDefault(); event.stopPropagation();
    if (movableSelection(authoritative.current, [id]).length !== 1) { setError("Desbloqueie o caminho e seus grupos antes de editar os pontos."); return; }
    canvas.current?.focus();
    pointDrag.current = { id, index, handle, before: authoritative.current, moved: false };
    event.currentTarget.setPointerCapture(event.pointerId);
  }
  function movePoint(event: React.PointerEvent<SVGCircleElement>) {
    const active = pointDrag.current;
    if (!active) return;
    const original = active.before.nodes[active.id];
    if (!original || original.kind !== "path") return;
    const m = nodeWorldTransform(active.before, active.id), point = world(event), det = m[0] * m[3] - m[1] * m[2];
    if (Math.abs(det) < 1e-9) return;
    const x = point.x - m[4], y = point.y - m[5];
    const localX = (m[3] * x - m[2] * y) / det, localY = (-m[1] * x + m[0] * y) / det;
    try {
      const value = movePathHandle(original, active.index, active.handle, localX, localY);
      const next = { ...active.before, nodes: { ...active.before.nodes } }, node = { ...next.nodes[active.id] };
      next.nodes[active.id] = node;
      if (node.kind !== "path") return;
      node.frame = value.frame; node.path = value.path;
      active.moved = true; latest.current = next; request.current(); paint((value) => value + 1);
    } catch (err) { setError(err instanceof Error ? err.message : "Não foi possível editar o ponto."); }
  }
  function endPoint() {
    const active = pointDrag.current;
    pointDrag.current = null;
    if (!active || !active.moved) return;
    if (authoritative.current.version !== active.before.version) {
      latest.current = authoritative.current; request.current();
      setError("O documento mudou durante a edição. Tente mover o ponto novamente."); return;
    }
    const node = latest.current.nodes[active.id];
    if (!node || node.kind !== "path") return;
    void dispatch([{ op: "node.update", id: node.id, patch: { frame: node.frame, path: node.path } }], "Editar ponto do caminho")
      .catch(() => { latest.current = authoritative.current; request.current(); });
  }
  function nudgePoint(event: React.KeyboardEvent<SVGCircleElement>, id: string, index: number, handle: PointHandle) {
    const amount = event.shiftKey ? 10 : 1;
    const vector = event.key === "ArrowLeft" ? [-amount, 0] : event.key === "ArrowRight" ? [amount, 0]
      : event.key === "ArrowUp" ? [0, -amount] : event.key === "ArrowDown" ? [0, amount] : undefined;
    if (!vector || event.altKey || event.ctrlKey || event.metaKey || event.nativeEvent.isComposing) return;
    event.preventDefault(); event.stopPropagation();
    const currentDoc = authoritative.current, node = currentDoc.nodes[id];
    if (!node || node.kind !== "path" || movableSelection(currentDoc, [id]).length !== 1) { setError("Desbloqueie o caminho para editar os pontos."); return; }
    const command = node.path.commands[index];
    if (!command || command.op === "close") return;
    let x = command.x, y = command.y;
    if (handle === "control1" && (command.op === "cubic" || command.op === "quadratic")) { x = command.x1; y = command.y1; }
    if (handle === "control2" && command.op === "cubic") { x = command.x2; y = command.y2; }
    const m = nodeWorldTransform(currentDoc, id), det = m[0] * m[3] - m[1] * m[2];
    if (Math.abs(det) < 1e-9) return;
    const dx = (m[3] * vector[0] - m[2] * vector[1]) / det, dy = (-m[1] * vector[0] + m[0] * vector[1]) / det;
    try {
      const value = movePathHandle(node, index, handle, x + dx, y + dy);
      void dispatch([{ op: "node.update", id, patch: { frame: value.frame, path: value.path } }], "Mover ponto pelo teclado").catch(() => undefined);
    } catch (err) { setError(err instanceof Error ? err.message : "Não foi possível mover o ponto."); }
  }
  const onDown = (event: React.PointerEvent<HTMLCanvasElement>) => {
    if (!ready || !renderer.current) return;
    event.currentTarget.focus();
    if (tool === "rect" || tool === "ellipse" || tool === "text") {
      if (event.button !== 0 || busy) return;
      const board = authoritative.current.artboards.find(item => item.id === activeArtboard);
      if (!board || board.locked) { setError("Selecione uma prancheta desbloqueada."); return; }
      const point = world(event), x = point.x - board.frame.x, y = point.y - board.frame.y;
      if (x < 0 || y < 0 || x > board.frame.w || y > board.frame.h) { setError("Desenhe dentro da prancheta ativa."); return; }
      setError("");
      shapeDrag.current = { kind: tool, boardId: board.id, version: authoritative.current.version, startX:x, startY:y, frame:{x,y,w:0,h:0}, moved:false };
      event.currentTarget.setPointerCapture(event.pointerId); paint(value => value + 1); return;
    }
    if (tool === "pen") {
      if (event.button !== 0 || penCommitting.current) return;
      const board = latest.current.artboards.find((item) => item.id === activeArtboard);
      if (!board || board.locked) { setError("Selecione uma prancheta desbloqueada."); return; }
      const position = world(event), x = position.x - board.frame.x, y = position.y - board.frame.y;
      if (x < 0 || y < 0 || x > board.frame.w || y > board.frame.h) { setError("Desenhe dentro da prancheta ativa."); return; }
      let draft = pen.current;
      if (!draft || draft.boardId !== board.id) draft = pen.current = { boardId: board.id, anchors: [] };
      if (event.detail >= 2 && draft.anchors.length >= 2) { finishPen(false); return; }
      if (draft.anchors.length >= 3 && Math.hypot(x - draft.anchors[0].x, y - draft.anchors[0].y) * camera.current.scale < 10) { finishPen(true); return; }
      draft.anchors.push({ x, y, inX: 0, inY: 0, outX: 0, outY: 0 });
      penDrag.current = draft.anchors.length - 1; draft.hover = { x, y }; setError("");
      event.currentTarget.setPointerCapture(event.pointerId); paint((value) => value + 1); return;
    }
    if (tool === "points") return;
    const point = world(event),
      hit = hitAt(point);
    const corner =
      selected.length === 1 && document.nodes[selected[0]]
        ? (() => {
            const n = document.nodes[selected[0]],
              m = transform(n.id);
            return {
              x: m[0] * n.frame.w + m[2] * n.frame.h + m[4],
              y: m[1] * n.frame.w + m[3] * n.frame.h + m[5],
            };
          })()
        : null;
    const cornerResize =
      !!corner &&
      Math.hypot(point.x - corner.x, point.y - corner.y) *
        camera.current.scale <
        12;
    const selectedNode=selected.length===1?document.nodes[selected[0]]:undefined;
    const side=selectedNode?.kind==='text'?(()=>{const m=transform(selectedNode.id);return{x:m[0]*selectedNode.frame.w+m[2]*selectedNode.frame.h/2+m[4],y:m[1]*selectedNode.frame.w+m[3]*selectedNode.frame.h/2+m[5]};})():null;
    const resize:false|'corner'|'side'=cornerResize?'corner':side&&Math.hypot(point.x-side.x,point.y-side.y)*camera.current.scale<12?'side':false;
    const pan = event.button === 1 || (!hit && !resize);
    const ids = hit
      ? event.shiftKey
        ? selected.includes(hit.nodeId)
          ? selected.filter((id) => id !== hit.nodeId)
          : [...selected, hit.nodeId]
        : selected.includes(hit.nodeId)
          ? selected
          : [hit.nodeId]
      : [];
    const targets = resize ? selected : ids;
    onSelect(targets);
    drag.current = {
      ...point,
      pan,
      resize,
      moved: false,
      before: document,
      ids: targets,
      startCamera: { ...camera.current },
      snap: !pan && !resize && targets.length ? prepareSnap(document, targets, camera.current.scale) : (dx, dy) => ({ dx, dy, guides: [] }),
    };
    event.currentTarget.setPointerCapture(event.pointerId);
  };
  const onMove = (event: React.PointerEvent<HTMLCanvasElement>) => {
    const shape = shapeDrag.current;
    if (shape) {
      const board = authoritative.current.artboards.find(item => item.id === shape.boardId);
      if (!board) return;
      const point = world(event);
      let dx = Math.max(0, Math.min(board.frame.w, point.x - board.frame.x)) - shape.startX;
      let dy = Math.max(0, Math.min(board.frame.h, point.y - board.frame.y)) - shape.startY;
      if (event.shiftKey && shape.kind !== "text") {
        const availableX = dx < 0 ? shape.startX : board.frame.w - shape.startX;
        const availableY = dy < 0 ? shape.startY : board.frame.h - shape.startY;
        const side = Math.min(Math.max(Math.abs(dx), Math.abs(dy)), availableX, availableY);
        dx = (dx < 0 ? -1 : 1) * side; dy = (dy < 0 ? -1 : 1) * side;
      }
      shape.moved ||= Math.hypot(dx, dy) * camera.current.scale >= 4;
      shape.frame = { x: Math.min(shape.startX, shape.startX + dx), y: Math.min(shape.startY, shape.startY + dy), w:Math.abs(dx), h:Math.abs(dy) };
      paint(value => value + 1); return;
    }
    if (tool === "pen" && pen.current) {
      const board = latest.current.artboards.find((item) => item.id === pen.current!.boardId);
      if (!board) return;
      const point = world(event), x = point.x - board.frame.x, y = point.y - board.frame.y;
      pen.current.hover = { x, y };
      if (penDrag.current !== null) {
        const anchor = pen.current.anchors[penDrag.current], dx = x - anchor.x, dy = y - anchor.y;
        const moved = Math.hypot(dx, dy) * camera.current.scale >= 3;
        anchor.outX = moved ? dx : 0; anchor.outY = moved ? dy : 0;
        anchor.inX = -anchor.outX; anchor.inY = -anchor.outY;
      }
      paint((value) => value + 1); return;
    }
    const active = drag.current;
    if (!active || !host.current) return;
    const point = world(event);
    let dx = point.x - active.x, dy = point.y - active.y;
    if (Math.abs(dx) + Math.abs(dy) < 2 / camera.current.scale && !active.moved)
      return;
    active.moved = true;
    if (!active.pan && !active.resize && snapEnabled) {
      const snapped = active.snap(dx, dy);
      dx = snapped.dx;
      dy = snapped.dy;
      setGuides(snapped.guides);
    } else setGuides([]);
    if (active.pan) {
      camera.current = {
        ...camera.current,
        x: camera.current.x - dx,
        y: camera.current.y - dy,
      };
    } else {
      const next = { ...active.before, nodes: { ...active.before.nodes } };
      for (const id of active.ids) {
        const original = next.nodes[id];
        const node = original && { ...original, frame: { ...original.frame } };
        if (!node || node.locked) continue;
        // A selected ancestor carries its descendants; do not move them twice.
        let parent = node.parent_id,
          angle = 0,
          carried = false,
          locked =
            next.artboards.find((b) => b.id === node.artboard_id)?.locked ??
            false;
        while (parent) {
          if (active.ids.includes(parent)) carried = true;
          const n = next.nodes[parent];
          if (!n) break;
          locked ||= n.locked ?? false;
          angle += n.rotation ?? 0;
          parent = n.parent_id;
        }
        if (carried || locked) continue;
        next.nodes[id] = node;
        const radians = (angle * Math.PI) / 180;
        if (active.resize) {
          const total = radians + ((node.rotation ?? 0) * Math.PI) / 180;
          let w = Math.max(
            1,
            node.frame.w + dx * Math.cos(total) + dy * Math.sin(total),
          );
          let h = Math.max(
            1,
            node.frame.h - dx * Math.sin(total) + dy * Math.cos(total),
          );
          if(active.resize==='side')h=node.frame.h;
          else if(node.kind==='text'||event.shiftKey){const factor=Math.max(1/Math.min(node.frame.w,node.frame.h),(w*node.frame.w+h*node.frame.h)/(node.frame.w**2+node.frame.h**2));w=node.frame.w*factor;h=node.frame.h*factor;}
          const a = ((node.rotation ?? 0) * Math.PI) / 180,
            dw = w - node.frame.w,
            dh = h - node.frame.h;
          node.frame.x += ((Math.cos(a) - 1) * dw) / 2 - (Math.sin(a) * dh) / 2;
          node.frame.y += (Math.sin(a) * dw) / 2 + ((Math.cos(a) - 1) * dh) / 2;
          node.frame.w = w;
          node.frame.h = h;
          try{Object.assign(next.nodes,resizeSelection(active.before,id,node.frame,active.resize==='side'));}catch(error){setError(error instanceof Error?error.message:'Não foi possível redimensionar.');return;}
        } else {
          node.frame.x += dx * Math.cos(radians) + dy * Math.sin(radians);
          node.frame.y += -dx * Math.sin(radians) + dy * Math.cos(radians);
        }
      }
      latest.current = next;
    }
    request.current();
    paint((v) => v + 1);
  };
  const onUp = () => {
    const shape = shapeDrag.current;
    if (shape) {
      shapeDrag.current = null;
      const current = authoritative.current, board = current.artboards.find(item => item.id === shape.boardId);
      if (!board || board.locked || current.version !== shape.version) { setError("A prancheta mudou durante o desenho. Tente novamente."); paint(value => value + 1); return; }
      let frame = shape.frame;
      if (!shape.moved) {
        const w = Math.min(board.frame.w, shape.kind === "text" ? 400 : 240), h = Math.min(board.frame.h, shape.kind === "text" ? 120 : 180);
        frame = { x: Math.max(0, Math.min(shape.startX, board.frame.w-w)), y:Math.max(0, Math.min(shape.startY, board.frame.h-h)), w, h };
      }
      if (frame.w >= 1 && frame.h >= 1) { onCreateShape(shape.kind, frame); onToolChange("select"); }
      paint(value => value + 1); return;
    }
    if (tool === "pen") { penDrag.current = null; return; }
    const active = drag.current;
    drag.current = null;
    setGuides([]);
    if (!active || active.pan || !active.moved) return;
    if (authoritative.current.version !== active.before.version) {
      latest.current = authoritative.current;
      request.current();
      setError(
        "O documento mudou durante o movimento. A versão mais recente foi preservada; arraste novamente.",
      );
      return;
    }
    const preview = latest.current;
    const operations: Operation[] = Object.keys(preview.nodes).flatMap((id) => {
      const original = active.before.nodes[id],
        changed = preview.nodes[id];
      return original &&
        changed &&
        !original.locked &&
        JSON.stringify(original) !== JSON.stringify(changed)
        ? [{ op: "node.replace" as const, node:changed }]
        : [];
    });
    if (operations.length)
      void dispatch(operations, active.resize?'Redimensionar seleção':"Mover seleção").catch(() => {
        latest.current = authoritative.current;
        request.current();
      });
  };
  useEffect(() => {
    if (tool !== "pen") {
      pen.current = null; penDrag.current = null;
      if (tool === "select") return;
      const escape = (event: KeyboardEvent) => { if (event.key === "Escape") { event.preventDefault(); shapeDrag.current = null; paint(value => value + 1); onToolChange("select"); } };
      window.addEventListener("keydown", escape);
      return () => window.removeEventListener("keydown", escape);
    }
    const handle = (event: KeyboardEvent) => {
      const target = event.target instanceof Element ? event.target : null;
      if (target?.closest('input,textarea,select,[contenteditable]:not([contenteditable="false"]),[role="textbox"]')) return;
      if (event.key === "Enter") { event.preventDefault(); finishPen(false); }
      else if (event.key === "Escape") { event.preventDefault(); cancelPen(); }
    };
    window.addEventListener("keydown", handle);
    return () => window.removeEventListener("keydown", handle);
  }, [tool, document, activeArtboard]);
  const draft = tool === "pen" ? pen.current : null;
  const draftBoard = draft && latest.current.artboards.find((board) => board.id === draft.boardId);
  const screen = (x: number, y: number) => ({ x: (x - camera.current.x) * camera.current.scale, y: (y - camera.current.y) * camera.current.scale });
  let draftPath = "";
  if (draft && draftBoard && draft.anchors.length) {
    const point = (a: Anchor, dx = 0, dy = 0) => screen(draftBoard.frame.x + a.x + dx, draftBoard.frame.y + a.y + dy);
    const start = point(draft.anchors[0]); draftPath = `M ${start.x} ${start.y}`;
    for (let i = 1; i < draft.anchors.length; i++) {
      const previous = draft.anchors[i - 1], next = draft.anchors[i], end = point(next);
      if (previous.outX || previous.outY || next.inX || next.inY) {
        const a = point(previous, previous.outX, previous.outY), b = point(next, next.inX, next.inY);
        draftPath += ` C ${a.x} ${a.y} ${b.x} ${b.y} ${end.x} ${end.y}`;
      } else draftPath += ` L ${end.x} ${end.y}`;
    }
  }
  const vectorNode = tool === "points" && selected.length === 1 ? latest.current.nodes[selected[0]] : undefined;
  return (
    <div className="design-canvas-shell" ref={host} data-tool={tool}>
      <canvas
        ref={canvas}
        aria-label="Canvas de design"
        tabIndex={0}
        onPointerDown={onDown}
        onPointerMove={onMove}
        onPointerUp={onUp}
        onPointerCancel={() => {
          drag.current = null;
          penDrag.current = null;
          shapeDrag.current = null;
          paint(value => value + 1);
          setGuides([]);
          latest.current = document;
          request.current();
        }}
        onDoubleClick={(event) => {
          if (tool === "pen") { event.preventDefault(); finishPen(false); return; }
          if (tool !== "select" || !renderer.current) return;
          const point = world(event), hit = hitAt(point);
          if (hit && authoritative.current.nodes[hit.nodeId]?.kind === "text") { event.preventDefault(); onSelect([hit.nodeId]); onEditText(hit.nodeId); }
          else if(hit&&authoritative.current.nodes[hit.nodeId]?.kind==='image'){event.preventDefault();onSelect([hit.nodeId]);onEditImage(hit.nodeId);}
        }}
        onWheel={(event) => {
          event.preventDefault();
          const point = world(event),
            c = camera.current;
          const scale = Math.max(
            0.025,
            Math.min(8, c.scale * Math.exp(-event.deltaY * 0.001)),
          );
          const rect = host.current!.getBoundingClientRect();
          camera.current = {
            x: point.x - (event.clientX - rect.left) / scale,
            y: point.y - (event.clientY - rect.top) / scale,
            scale,
          };
          setZoom(Math.round(scale * 100));
          request.current();
        }}
      />
      {shapeDrag.current && (() => {
        const shape=shapeDrag.current, board=latest.current.artboards.find(item => item.id === shape.boardId);
        if (!board || !shape.moved) return null;
        const c=camera.current, f=shape.frame;
        return <div className={`design-shape-preview ${shape.kind}`} style={{left:(board.frame.x+f.x-c.x)*c.scale,top:(board.frame.y+f.y-c.y)*c.scale,width:f.w*c.scale,height:f.h*c.scale}} />;
      })()}
      {(tool === "rect" || tool === "ellipse" || tool === "text") && <div className="design-vector-hint">Clique ou arraste na prancheta para criar {tool === "text" ? "uma caixa de texto" : tool === "ellipse" ? "uma elipse" : "um retângulo"}. {tool !== "text" && "Segure Shift para proporções iguais."}<button onClick={() => onToolChange("select")}>Cancelar</button></div>}
      {draft && draftBoard && (
        <svg className="design-vector-overlay" aria-hidden="true">
          <path d={draftPath} className="design-vector-preview" />
          {draft.hover && draft.anchors.length > 0 && (() => {
            const last = draft.anchors[draft.anchors.length - 1], a = screen(draftBoard.frame.x + last.x, draftBoard.frame.y + last.y), b = screen(draftBoard.frame.x + draft.hover!.x, draftBoard.frame.y + draft.hover!.y);
            return <line className="design-vector-preview-next" x1={a.x} y1={a.y} x2={b.x} y2={b.y} />;
          })()}
          {draft.anchors.map((anchor, index) => {
            const p = screen(draftBoard.frame.x + anchor.x, draftBoard.frame.y + anchor.y);
            const h = screen(draftBoard.frame.x + anchor.x + anchor.outX, draftBoard.frame.y + anchor.y + anchor.outY);
            return <g key={index}>{(anchor.outX || anchor.outY) ? <line className="design-vector-control-line" x1={p.x} y1={p.y} x2={h.x} y2={h.y} /> : null}<circle className="design-vector-anchor" cx={p.x} cy={p.y} r={index === 0 ? 5 : 4} /></g>;
          })}
        </svg>
      )}
      {vectorNode?.kind === "path" && (() => {
        const matrix = nodeWorldTransform(latest.current, vectorNode.id);
        const toScreen = (x: number, y: number) => screen(matrix[0] * x + matrix[2] * y + matrix[4], matrix[1] * x + matrix[3] * y + matrix[5]);
        const commands = vectorNode.path.commands;
        const marker = (index: number, handle: PointHandle, x: number, y: number, label: string) => {
          const p = toScreen(x, y);
          return <circle key={`${index}-${handle}`} className={handle === "anchor" ? "design-vector-anchor interactive" : "design-vector-control interactive"}
            cx={p.x} cy={p.y} r={handle === "anchor" ? 5 : 4} role="button" aria-label={label} tabIndex={0}
            onPointerDown={(event) => beginPoint(event, vectorNode.id, index, handle)} onPointerMove={movePoint} onPointerUp={endPoint}
            onKeyDown={(event) => nudgePoint(event, vectorNode.id, index, handle)}
            onPointerCancel={() => { pointDrag.current = null; latest.current = authoritative.current; request.current(); paint((value) => value + 1); }} />;
        };
        return <svg className="design-vector-overlay" aria-label="Pontos do caminho">
          {commands.map((command, index) => {
            if (command.op === "close") return null;
            const end = toScreen(command.x, command.y), previous = commands[index - 1];
            const start = previous && previous.op !== "close" ? toScreen(previous.x, previous.y) : end;
            const duplicateClose = isDuplicateClosingAnchor(commands, index);
            return <g key={index}>
              {(command.op === "cubic" || command.op === "quadratic") && (() => { const p = toScreen(command.x1, command.y1); return <><line className="design-vector-control-line" x1={start.x} y1={start.y} x2={p.x} y2={p.y} />{marker(index, "control1", command.x1, command.y1, `Controle inicial ${index + 1}`)}</>; })()}
              {command.op === "cubic" && (() => { const p = toScreen(command.x2, command.y2); return <><line className="design-vector-control-line" x1={end.x} y1={end.y} x2={p.x} y2={p.y} />{marker(index, "control2", command.x2, command.y2, `Controle final ${index + 1}`)}</>; })()}
              {!duplicateClose && marker(index, "anchor", command.x, command.y, `Ponto ${index + 1}`)}
            </g>;
          })}
        </svg>;
      })()}
      {tool === "pen" && <div className="design-vector-hint">Clique para adicionar pontos; arraste para criar curvas.<button onClick={() => finishPen(false)}>Concluir aberto</button><button onClick={() => finishPen(true)}>Fechar forma</button><button onClick={cancelPen}>Cancelar</button><small>Enter conclui · Esc cancela</small></div>}
      {tool === "points" && <div className="design-vector-hint">Arraste pontos ou controles para editar.<button onClick={() => onToolChange("select")}>Concluir</button></div>}
      {guides.map((guide, index) => {
        const c = camera.current;
        return <div key={`${guide.axis}-${index}`} aria-hidden="true" className={`design-snap-guide ${guide.axis}`}
          style={guide.axis === "x" ? { left: (guide.position - c.x) * c.scale } : { top: (guide.position - c.y) * c.scale }} />;
      })}
      {selected
        .filter((id) => latest.current.nodes[id] && id !== editingTextId)
        .map((id) => {
          const n = latest.current.nodes[id],
            m = transform(id),
            c = camera.current;
          return (
            <div
              key={id}
              className="design-selection-box"
              style={{
                width: n.frame.w,
                height: n.frame.h,
                transformOrigin: "0 0",
                transform: `matrix(${m[0] * c.scale},${m[1] * c.scale},${m[2] * c.scale},${m[3] * c.scale},${(m[4] - c.x) * c.scale},${(m[5] - c.y) * c.scale})`,
                top: 0,
                left: 0,
              }}
            >{n.kind==='text'&&<span className="design-text-side-handle"/>}</div>
          );
        })}
      {editingSession && editingTextId === editingSession.node.id && (() => {
        const m = transform(editingSession.node.id), c = camera.current;
        const matrix: [number, number, number, number, number, number] = [m[0]*c.scale,m[1]*c.scale,m[2]*c.scale,m[3]*c.scale,(m[4]-c.x)*c.scale,(m[5]-c.y)*c.scale];
        return <InlineTextEditor key={editingSession.node.id} document={document} node={editingSession.node} matrix={matrix} scale={c.scale} onCancel={onCloseText} onCommit={async edit => {
          const current = authoritative.current;
          if (current.version !== editingSession.version) throw new Error("O documento mudou durante a edição. Copie seu texto e tente novamente.");
          const changed=JSON.stringify(richTextRuns(editingSession.node))!==JSON.stringify(edit.runs);
          if(changed||edit.operations.length)await dispatch([...edit.operations,{op:'node.replace',node:{...editingSession.node,...richTextPatch(editingSession.node,edit.runs)}}],'Editar texto e tipografia');
          onCloseText();
        }} />;
      })()}
      {tool === "select" && !editingTextId && !drag.current && selected.length > 0 && (() => {
        const b = selectionBounds(latest.current, selected), c = camera.current;
        if (!b) return null;
        const left = (b.x-c.x)*c.scale, top = (b.y-c.y)*c.scale, right = left+b.w*c.scale, bottom = top+b.h*c.scale;
        if (right < 0 || left > size.width || bottom < 0 || top > size.height) return null;
        const width = Math.min(size.width - 16, selected.length > 1 ? 230 : 260);
        const x = Math.max(8, Math.min(size.width-width-8, (left+right-width)/2));
        const y = top > 60 ? top-54 : Math.min(size.height-50, bottom+8);
        const node = selected.length === 1 ? latest.current.nodes[selected[0]] : undefined;
        return <div className="design-floating-toolbar" role="toolbar" aria-label="Ações da seleção" style={{left:x,top:Math.max(8,y),width}} onPointerDown={event => event.stopPropagation()}>
          {node?.kind === "text" && <button disabled={busy} title="Editar texto" aria-label="Editar texto" onClick={() => onEditText(node.id)}><Type size={16}/><span>Editar</span></button>}
          {node?.kind==='image'&&<button disabled={busy} title="Ajustar imagem" aria-label="Ajustar imagem" onClick={()=>onEditImage(node.id)}>Luz / Cor</button>}
          {selected.length > 1 && <button disabled={busy} title="Agrupar objetos" aria-label="Agrupar objetos" onClick={onGroup}><Group size={16}/><span>Agrupar</span></button>}
          {node && <><button disabled={busy} title="Subir uma camada" aria-label="Subir uma camada" onClick={() => onReorder("forward")}><ChevronUp size={17}/></button><button disabled={busy} title="Descer uma camada" aria-label="Descer uma camada" onClick={() => onReorder("backward")}><ChevronDown size={17}/></button></>}
          <button disabled={busy} title="Duplicar" aria-label="Duplicar seleção" onClick={onDuplicate}><Copy size={16}/></button>
          <button disabled={busy} title="Excluir" aria-label="Excluir seleção" onClick={onRemove}><Trash2 size={16}/></button>
        </div>;
      })()}
      <div className="design-canvas-status">
        <span>{backend}</span>
        <button onClick={fit}>Enquadrar</button>
        <button aria-pressed={snapEnabled} onClick={() => setSnapEnabled((value) => !value)} title="Guias e ajuste automático">{snapEnabled ? "Ajuste ligado" : "Ajuste desligado"}</button>
        {(() => { const b = selectionBounds(latest.current, selected); return b ? <span>{Math.round(b.w)} × {Math.round(b.h)} px</span> : null; })()}
        <span>{zoom}%</span>
      </div>
      {(error || resourceError) && (
        <div className="design-render-error" role="alert">
          {error || resourceError}
        </div>
      )}
      {!Object.values(document.nodes).some(n=>overview||!activeArtboard||n.artboard_id===activeArtboard) && (
        <div className="design-canvas-empty">
          <strong>Sua ideia começa aqui.</strong>
          <span>Conte ao agente o que você quer criar.</span>
        </div>
      )}
    </div>
  );
}
