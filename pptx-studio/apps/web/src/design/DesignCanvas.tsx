import { useEffect, useMemo, useRef, useState } from "react";
import type { DesignDocument, Node, Operation } from "@outdeck/design-model";
import { createDesignRenderer, visibleResourceIds } from "@outdeck/design-renderer";
import { downloadBlob } from "../api";
import type { DesignDispatch } from "./types";
import { movableSelection, nodeWorldTransform, selectionBounds } from "./geometry";
import { snapMove } from "./snapping";
import { marqueeSelection, normalizedRect, replaceRunText } from "./direct-editing";
import type { SnapGuide } from "./snapping";
import { isDuplicateClosingAnchor, movePathHandle, pathFromAnchors } from "./vector-path";
import type { Anchor, PointHandle, VectorTool } from "./vector-path";
import { colorHex, rgb, uid } from "./types";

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
  fitRequest = 0,
}: {
  document: DesignDocument;
  selected: string[];
  activeArtboard?: string;
  overview?: boolean;
  tool: VectorTool;
  onToolChange: (tool: VectorTool) => void;
  onSelect: (ids: string[]) => void;
  dispatch: DesignDispatch;
  fitRequest?: number;
}) {
  const canvas = useRef<HTMLCanvasElement>(null),
    host = useRef<HTMLDivElement>(null),
    renderer = useRef<Renderer | null>(null);
  const resourceCache = useRef(new Map<string, string>());
  const activeView=useRef(activeArtboard);activeView.current=overview?undefined:activeArtboard;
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
  const [, paint] = useState(0);
  const request = useRef<() => void>(() => undefined);
  const pen = useRef<{ boardId: string; anchors: Anchor[]; hover?: { x: number; y: number } } | null>(null);
  const penDrag = useRef<number | null>(null);
  const penCommitting = useRef(false);
  const pointDrag = useRef<{ id: string; index: number; handle: PointHandle; before: DesignDocument; moved: boolean } | null>(null);
  const [editing, setEditing] = useState<{ id: string; value: string; original: string } | null>(null);
  const [marquee, setMarquee] = useState<{ x: number; y: number; w: number; h: number } | null>(null);
  const marqueeRect = useRef<{ x: number; y: number; w: number; h: number } | null>(null);
  const spaceHeld = useRef(false);
  // While a text is edited in place, the canvas hides it so only the editor shows it.
  const shown = useMemo(() => {
    const node = editing ? document.nodes[editing.id] : undefined;
    return node ? { ...document, nodes: { ...document.nodes, [node.id]: { ...node, visible: false } } } : document;
  }, [document, editing?.id]);
  const drag = useRef<{
    x: number;
    y: number;
    pan: boolean;
    marquee: boolean;
    additive: boolean;
    resize: boolean;
    moved: boolean;
    before: DesignDocument;
    ids: string[];
    startCamera: Camera;
  } | null>(null);
  if (!drag.current && !pointDrag.current) latest.current = shown;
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
      lastDocument: DesignDocument | null = null,
      lastBoard: string|undefined;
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
      if (drawing || !renderer.current || disposed) return;
      drawing = true;
      void (async () => {
        try {
          while (pending && !disposed && renderer.current && host.current) {
            pending = false;
            const doc = latest.current;
            if (lastDocument !== doc || lastBoard!==activeView.current) {
              const view=activeView.current?{...doc,artboards:doc.artboards.filter(b=>b.id===activeView.current),nodes:Object.fromEntries(Object.entries(doc.nodes).filter(([,n])=>n.artboard_id===activeView.current))}:doc;
              await renderer.current.setDocument(
                view,
                await resourceMap(
                  doc,
                  controller.signal,
                  resourceCache.current,
                ),
              );
              lastDocument = doc;
              lastBoard=activeView.current;
            }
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
        }
      })();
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
      controller.abort();
      observer.disconnect();
      renderer.current?.destroy();
      renderer.current = null;
    };
  }, []);
  useEffect(() => {
    request.current();
  }, [shown, size]);
  useEffect(() => {
    if (ready && fitRequest) fit();
  }, [fitRequest]);
  useEffect(() => {
    // Space + drag pans, as in other design tools; a plain drag on empty canvas selects.
    const typing = (event: KeyboardEvent) => event.target instanceof Element && !!event.target.closest('input,textarea,select,[contenteditable]:not([contenteditable="false"]),[role="textbox"]');
    const release = () => { spaceHeld.current = false; host.current?.removeAttribute("data-panning"); };
    const down = (event: KeyboardEvent) => {
      if (event.code !== "Space" || typing(event)) return;
      spaceHeld.current = true; host.current?.setAttribute("data-panning", "");
      if (event.target === canvas.current) event.preventDefault();
    };
    const up = (event: KeyboardEvent) => { if (event.code === "Space") release(); };
    window.addEventListener("keydown", down); window.addEventListener("keyup", up); window.addEventListener("blur", release);
    return () => { window.removeEventListener("keydown", down); window.removeEventListener("keyup", up); window.removeEventListener("blur", release); };
  }, []);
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
      const next = structuredClone(active.before), node = next.nodes[active.id];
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
  function beginTextEdit(id: string) {
    const currentDoc = authoritative.current, node = currentDoc.nodes[id];
    if (!node || node.kind !== "text") return;
    if (movableSelection(currentDoc, [id]).length !== 1) { setError("Desbloqueie o texto e seus grupos para editá-lo."); return; }
    const value = node.text.runs.map((run) => run.text).join("");
    setError(""); onSelect([id]);
    void loadEditingFont(currentDoc, node.text.runs[0]?.font_id);
    setEditing({ id, value, original: value });
  }
  async function loadEditingFont(doc: DesignDocument, fontId?: string) {
    const font = fontId ? doc.fonts[fontId] : undefined, asset = font ? doc.assets[font.asset_id] : undefined;
    const data = asset ? resourceCache.current.get(`${asset.id}:${asset.uri}`) : undefined;
    if (!font || !data || !("FontFace" in window)) return;
    const family = `outdeck-edit-${font.id}`;
    if ([...window.document.fonts].some((face) => face.family === family)) return;
    try {
      const bytes = Uint8Array.from(atob(data), (char) => char.charCodeAt(0));
      const face = new FontFace(family, bytes, { weight: String(font.weight ?? 400), style: font.style ?? "normal" });
      window.document.fonts.add(await face.load());
      paint((value) => value + 1);
    } catch { /* The editor falls back to the family name. */ }
  }
  function finishTextEdit() {
    const active = editing;
    if (!active) return;
    setEditing(null);
    const currentDoc = authoritative.current, node = currentDoc.nodes[active.id];
    if (active.value === active.original || !node || node.kind !== "text") return;
    if (node.text.runs.map((run) => run.text).join("") !== active.original) {
      setError("Este texto mudou enquanto você editava. A versão mais recente foi mantida; edite novamente.");
      return;
    }
    const empty = !active.value.trim();
    const operation: Operation = empty
      ? { op: "node.remove", id: node.id }
      : { op: "node.update", id: node.id, patch: { text: { ...node.text, runs: replaceRunText(node.text.runs, active.value) } } };
    void dispatch([operation], empty ? "Remover texto vazio" : "Editar texto no canvas")
      .then(() => { if (empty) onSelect([]); })
      .catch(() => undefined);
  }
  const beginTextEditRef = useRef(beginTextEdit);
  beginTextEditRef.current = beginTextEdit;
  useEffect(() => {
    const handle = (event: Event) => { const id = (event as CustomEvent<string>).detail; if (id) beginTextEditRef.current(id); };
    window.addEventListener("outdeck:edit-text", handle);
    return () => window.removeEventListener("outdeck:edit-text", handle);
  }, []);
  const onDown = (event: React.PointerEvent<HTMLCanvasElement>) => {
    if (!ready || !renderer.current) return;
    event.currentTarget.focus();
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
      hit = renderer.current.hitTest(point.x, point.y);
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
    const resize =
      !!corner &&
      Math.hypot(point.x - corner.x, point.y - corner.y) *
        camera.current.scale <
        12;
    const pan = event.button === 1 || event.altKey || spaceHeld.current || (!hit && !resize && event.pointerType === "touch");
    const marqueeStart = !pan && !hit && !resize && event.button === 0;
    const ids = pan || marqueeStart ? (event.shiftKey ? selected : []) : hit
      ? event.shiftKey
        ? selected.includes(hit.nodeId)
          ? selected.filter((id) => id !== hit.nodeId)
          : [...selected, hit.nodeId]
        : selected.includes(hit.nodeId)
          ? selected
          : [hit.nodeId]
      : [];
    const targets = resize ? selected : ids;
    if (!pan) onSelect(targets);
    marqueeRect.current = null;
    drag.current = {
      ...point,
      pan,
      marquee: marqueeStart,
      additive: event.shiftKey,
      resize,
      moved: false,
      before: document,
      ids: targets,
      startCamera: { ...camera.current },
    };
    event.currentTarget.setPointerCapture(event.pointerId);
  };
  const onMove = (event: React.PointerEvent<HTMLCanvasElement>) => {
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
    if (active.marquee) {
      marqueeRect.current = normalizedRect(active, point);
      setMarquee(marqueeRect.current);
      return;
    }
    if (!active.pan && !active.resize && snapEnabled) {
      const snapped = snapMove(active.before, active.ids, dx, dy, camera.current.scale);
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
      const next = structuredClone(active.before);
      for (const id of active.ids) {
        const node = next.nodes[id];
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
        const radians = (angle * Math.PI) / 180;
        if (active.resize) {
          const total = radians + ((node.rotation ?? 0) * Math.PI) / 180;
          const w = Math.max(
            1,
            node.frame.w + dx * Math.cos(total) + dy * Math.sin(total),
          );
          const h = Math.max(
            1,
            node.frame.h - dx * Math.sin(total) + dy * Math.cos(total),
          );
          const a = ((node.rotation ?? 0) * Math.PI) / 180,
            dw = w - node.frame.w,
            dh = h - node.frame.h;
          node.frame.x += ((Math.cos(a) - 1) * dw) / 2 - (Math.sin(a) * dh) / 2;
          node.frame.y += (Math.sin(a) * dw) / 2 + ((Math.cos(a) - 1) * dh) / 2;
          node.frame.w = w;
          node.frame.h = h;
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
    if (tool === "pen") { penDrag.current = null; return; }
    const active = drag.current;
    drag.current = null;
    setGuides([]);
    if (active?.marquee) {
      const box = marqueeRect.current;
      marqueeRect.current = null; setMarquee(null);
      if (!active.moved || !box) return;
      const picked = marqueeSelection(latest.current, box, overview ? undefined : activeArtboard);
      onSelect(active.additive ? [...new Set([...active.ids, ...picked])] : picked);
      return;
    }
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
    const operations: Operation[] = active.ids.flatMap((id) => {
      const original = active.before.nodes[id],
        changed = preview.nodes[id];
      return original &&
        changed &&
        !original.locked &&
        JSON.stringify(original.frame) !== JSON.stringify(changed.frame)
        ? [{ op: "node.update" as const, id, patch: { frame: changed.frame } }]
        : [];
    });
    if (operations.length)
      void dispatch(operations, "Mover seleção").catch(() => {
        latest.current = authoritative.current;
        request.current();
      });
  };
  useEffect(() => {
    if (tool !== "pen") {
      pen.current = null; penDrag.current = null;
      if (tool !== "points") return;
      const escape = (event: KeyboardEvent) => { if (event.key === "Escape") { event.preventDefault(); onToolChange("select"); } };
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
          marqueeRect.current = null;
          setMarquee(null);
          penDrag.current = null;
          setGuides([]);
          latest.current = document;
          request.current();
        }}
        onDoubleClick={(event) => {
          if (tool === "pen") { event.preventDefault(); finishPen(false); return; }
          if (tool !== "select" || !renderer.current) return;
          const point = world(event), hit = renderer.current.hitTest(point.x, point.y);
          if (hit && authoritative.current.nodes[hit.nodeId]?.kind === "text") { event.preventDefault(); beginTextEdit(hit.nodeId); }
        }}
        onKeyDown={(event) => {
          const node = selected.length === 1 ? authoritative.current.nodes[selected[0]] : undefined;
          if (tool === "select" && event.key === "Enter" && !event.nativeEvent.isComposing && node?.kind === "text") { event.preventDefault(); beginTextEdit(node.id); }
          else if (tool === "select" && event.key === "Escape" && selected.length) { event.preventDefault(); onSelect([]); }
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
      {marquee && (() => {
        const c = camera.current;
        return <div className="design-marquee" aria-hidden="true" style={{ left: (marquee.x - c.x) * c.scale, top: (marquee.y - c.y) * c.scale, width: marquee.w * c.scale, height: marquee.h * c.scale }} />;
      })()}
      {editing && document.nodes[editing.id]?.kind === "text" && (() => {
        const node = document.nodes[editing.id];
        if (node.kind !== "text") return null;
        const m = transform(node.id, document), c = camera.current, run = node.text.runs[0];
        const font = run ? document.fonts[run.font_id] : undefined;
        const fill = run?.fill?.type === "solid" ? run.fill.color : undefined;
        const loaded = font && [...window.document.fonts].some((face) => face.family === `outdeck-edit-${font.id}` && face.status === "loaded");
        return <div className="design-text-editor" style={{ width: node.frame.w, minHeight: node.frame.h, transformOrigin: "0 0",
          transform: `matrix(${m[0] * c.scale},${m[1] * c.scale},${m[2] * c.scale},${m[3] * c.scale},${(m[4] - c.x) * c.scale},${(m[5] - c.y) * c.scale})` }}>
          <textarea aria-label="Editar texto" autoFocus spellCheck lang="pt-BR" value={editing.value}
            style={{ fontFamily: loaded ? `"outdeck-edit-${font!.id}"` : font ? `"${font.family}", sans-serif` : undefined,
              fontWeight: font?.weight, fontStyle: font?.style, fontSize: run?.font_size ?? 32, letterSpacing: run?.letter_spacing ?? undefined,
              lineHeight: node.text.line_height ?? 1.2, textAlign: node.text.align ?? "left", color: fill ? colorHex(fill) : undefined,
              whiteSpace: node.text.wrap === false ? "pre" : "pre-wrap" }}
            onFocus={(event) => { const end = event.currentTarget.value.length; event.currentTarget.setSelectionRange(end, end); }}
            onChange={(event) => setEditing((value) => value && { ...value, value: event.target.value })}
            onBlur={finishTextEdit}
            onKeyDown={(event) => {
              event.stopPropagation();
              if (event.nativeEvent.isComposing) return;
              if (event.key === "Escape" || (event.key === "Enter" && (event.ctrlKey || event.metaKey))) { event.preventDefault(); canvas.current?.focus(); }
            }} />
        </div>;
      })()}
      {guides.map((guide, index) => {
        const c = camera.current;
        return <div key={`${guide.axis}-${index}`} aria-hidden="true" className={`design-snap-guide ${guide.axis}`}
          style={guide.axis === "x" ? { left: (guide.position - c.x) * c.scale } : { top: (guide.position - c.y) * c.scale }} />;
      })}
      {selected
        .filter((id) => latest.current.nodes[id])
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
            />
          );
        })}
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
