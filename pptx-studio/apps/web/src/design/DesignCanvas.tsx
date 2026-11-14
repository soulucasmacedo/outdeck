import { useEffect, useRef, useState } from "react";
import type { DesignDocument, Operation } from "@outdeck/design-model";
import { createDesignRenderer, visibleResourceIds } from "@outdeck/design-renderer";
import { downloadBlob } from "../api";
import type { DesignDispatch } from "./types";
import { nodeWorldTransform, selectionBounds } from "./geometry";
import { snapMove } from "./snapping";
import type { SnapGuide } from "./snapping";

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
  onSelect,
  dispatch,
}: {
  document: DesignDocument;
  selected: string[];
  activeArtboard?: string;
  overview?: boolean;
  onSelect: (ids: string[]) => void;
  dispatch: DesignDispatch;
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
  const drag = useRef<{
    x: number;
    y: number;
    pan: boolean;
    resize: boolean;
    moved: boolean;
    before: DesignDocument;
    ids: string[];
    startCamera: Camera;
  } | null>(null);
  if (!drag.current) latest.current = document;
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
  }, [document, size]);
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
  const onDown = (event: React.PointerEvent<HTMLCanvasElement>) => {
    if (!ready || !renderer.current) return;
    event.currentTarget.focus();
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
    const pan = event.button === 1 || event.altKey || (!hit && !resize);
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
    };
    event.currentTarget.setPointerCapture(event.pointerId);
  };
  const onMove = (event: React.PointerEvent<HTMLCanvasElement>) => {
    const active = drag.current;
    if (!active || !host.current) return;
    const point = world(event);
    let dx = point.x - active.x, dy = point.y - active.y;
    if (Math.abs(dx) + Math.abs(dy) < 2 / camera.current.scale && !active.moved)
      return;
    active.moved = true;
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
  return (
    <div className="design-canvas-shell" ref={host}>
      <canvas
        ref={canvas}
        aria-label="Canvas de design"
        tabIndex={0}
        onPointerDown={onDown}
        onPointerMove={onMove}
        onPointerUp={onUp}
        onPointerCancel={() => {
          drag.current = null;
          setGuides([]);
          latest.current = document;
          request.current();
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
