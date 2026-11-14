import { useCallback, useEffect, useRef, useState } from "react";
import {
  ArrowLeft,
  Circle,
  Copy,
  Eye,
  EyeOff,
  Group,
  ImagePlus,
  Layers,
  Lock,
  Plus,
  Redo2,
  Square,
  Trash2,
  Type,
  Undo2,
  Unlock,
  ChevronUp,
  ChevronDown,
  ChevronsUp,
  ChevronsDown,
  MousePointer2,
  PenTool,
  Edit3,
} from "lucide-react";
import type {
  Artboard,
  DesignDocument,
  Node,
  Operation,
} from "@outdeck/design-model";
import { api, uploadAsset } from "../api";
import type { AssetReference, PexelsPhoto } from "../types";
import DesignCanvas from "./DesignCanvas";
import Inspector from "./Inspector";
import AgentPanel from "./AgentPanel";
import ExportPanel from "./ExportPanel";
import ArtboardStrip from './ArtboardStrip';
import TexturePanel from "./TexturePanel";
import CommandPalette from "./CommandPalette";
import type { Command } from "./direct-editing";
import { visibleNode } from "./geometry";
import { makeTextureImage } from "./textures";
import type { Texture } from "./textures";
import { compareLayers, groupingPreservesOrder, planLayerMove, ungroupingPreservesOrder } from "./layer-order";
import type { LayerMove } from "./layer-order";
import { planArrangement, planNudge, topLevelSelection } from "./multi-selection";
import type { Arrangement } from "./multi-selection";
import { resolveShortcut } from "./shortcuts";
import type { BooleanOperation } from "./boolean-path";
import type { VectorTool } from "./vector-path";
import { rgb, uid } from "./types";
import type { DesignDispatch, DesignState } from "./types";
import "./design.css";

const presets = [
  { name: "Apresentação", w: 1600, h: 900 },
  { name: "Post quadrado", w: 1080, h: 1080 },
  { name: "Story", w: 1080, h: 1920 },
  { name: "A4", w: 794, h: 1123 },
];
type Listed = {
  id: string;
  title: string;
  artboard_count: number;
  version: number;
};
export default function DesignWorkspace({ id }: { id?: string }) {
  const [state, setState] = useState<DesignState | null>(null),
    current = useRef<DesignState | null>(null);
  const [items, setItems] = useState<Listed[]>([]),
    [selected, select] = useState<string[]>([]),
    [active, setActive] = useState("");
  const [error, setError] = useState(""),
    [notice, setNotice] = useState(""),
    [busy, setBusy] = useState(false),
    pending = useRef(false);
  const [tab, setTab] = useState<"chat" | "layers" | "images" | "textures">("chat"),
    [query, setQuery] = useState(""),
    [photos, setPhotos] = useState<PexelsPhoto[]>([]);
  const [textureWorking, setTextureWorking] = useState(false);
  const [tool, setTool] = useState<VectorTool>("select");
  const [paletteOpen, setPaletteOpen] = useState(false), [fitRequest, setFitRequest] = useState(0);
  const texturePending = useRef(false);
  const nudgeQueue = useRef<Array<{ ids: string[]; dx: number; dy: number }>>([]);
  const nudgeRunning = useRef(false);
  const input = useRef<HTMLInputElement>(null);
  const [overview,setOverview]=useState(false),[showInspector,setShowInspector]=useState(()=>window.innerWidth>1100);
  const firstCreated=useRef<string|null>(null);
  useEffect(()=>{const media=window.matchMedia('(max-width:760px)');const change=()=>{if(media.matches)setShowInspector(false);};media.addEventListener('change',change);return()=>media.removeEventListener('change',change);},[]);
  const adopt = useCallback((next: DesignState) => {
    if (
      current.current &&
      current.current.document.id === next.document.id &&
      current.current.document.version > next.document.version
    )
      return;
    current.current = next;
    setState(next);
    setNotice(
      next.receipt
        ? next.receipt.changed
          ? `Salvo · versão ${next.document.version}`
          : "Nenhuma alteração foi necessária."
        : "",
    );
    select((ids) => ids.filter((value) => !!next.document.nodes[value]));
    setActive((value) =>
      next.document.artboards.some((a) => a.id === value)
        ? value
        : (next.document.artboards[0]?.id ?? ""),
    );
  }, []);
  useEffect(() => {
    const abort = new AbortController();
    current.current = null;
    setState(null);
    setError("");
    if (id)
      void api<DesignState>(`/designs/${id}`, { signal: abort.signal })
        .then(adopt)
        .catch((e) => {
          if (!abort.signal.aborted) setError(e.message);
        });
    else
      void api<{ items: Listed[] }>("/designs", { signal: abort.signal })
        .then((value) => setItems(value.items))
        .catch((e) => {
          if (!abort.signal.aborted) setError(e.message);
        });
    return () => abort.abort();
  }, [id, adopt]);
  const perform = useCallback(
    async (path: string, payload: Record<string, unknown>) => {
      if (pending.current)
        throw new Error("Aguarde a operação atual terminar.");
      pending.current = true;
      setBusy(true);
      setError("");
      setNotice("");
      try {
        const next = await api<DesignState>(path, {
          method: "POST",
          body: JSON.stringify(payload),
        });
        adopt(next);
        setNotice(
          next.receipt
            ? next.receipt.changed
              ? `Salvo · versão ${next.document.version}`
              : "Nenhuma alteração foi necessária."
            : "Documento criado.",
        );
      } catch (e) {
        setError(e instanceof Error ? e.message : "Não foi possível salvar.");
        if (id && (e as { status?: number }).status === 409)
          adopt(await api<DesignState>(`/designs/${id}`));
        throw e;
      } finally {
        pending.current = false;
        setBusy(false);
      }
    },
    [id, adopt],
  );
  const dispatch: DesignDispatch = useCallback(
    async (operations, summary) => {
      const snapshot = current.current;
      if (!snapshot || !id) return;
      await perform(`/designs/${id}/ops`, {
        operation_id: crypto.randomUUID(),
        base_version: snapshot.document.version,
        operations,
        summary,
      });
    },
    [id, perform],
  );
  // UI event handlers report failures in the banner; pointer transactions can await/revert.
  const act = (operations: Operation[], summary: string) =>
    void dispatch(operations, summary).catch(() => undefined);
  const doc = state?.document,
    board = doc?.artboards.find((a) => a.id === active) ?? doc?.artboards[0];
  async function importProject(file: File) {
    setBusy(true);
    setError("");
    try {
      if (file.size > 12 * 1024 * 1024)
        throw new Error("O projeto pode ter até 12 MB.");
      const value = await api<DesignState>("/designs/import", {
        method: "POST",
        body: JSON.stringify({ document: JSON.parse(await file.text()) }),
      });
      location.hash = `/design/${value.document.id}`;
    } catch (e) {
      setError(e instanceof Error ? e.message : "Projeto inválido.");
    } finally {
      setBusy(false);
    }
  }
  async function create(preset = presets[0]) {
    setBusy(true);
    setError("");
    try {
      const value = await api<DesignState>("/designs", {
        method: "POST",
        body: JSON.stringify({ title: `Novo ${preset.name.toLowerCase()}` }),
      });
      const artboard: Artboard = {
        id: uid("artboard"),
        name: `${preset.name} 1`,
        frame: { x: 0, y: 0, w: preset.w, h: preset.h },
        background: { type: "solid", color: rgb("#F4F0E6") },
      };
      await api(`/designs/${value.document.id}/ops`, {
        method: "POST",
        body: JSON.stringify({
          operation_id: crypto.randomUUID(),
          base_version: 0,
          operations: [{ op: "artboard.add", artboard }],
          summary: "Criar primeira prancheta",
        }),
      });
      location.hash = `/design/${value.document.id}`;
    } catch (e) {
      setError(e instanceof Error ? e.message : "Não foi possível criar.");
    } finally {
      setBusy(false);
    }
  }
  function addBoard(preset: (typeof presets)[number]) {
    if (!doc) return;
    const right = Math.max(
      0,
      ...doc.artboards.map((a) => a.frame.x + a.frame.w),
    );
    const artboard: Artboard = {
      id: uid("artboard"),
      name: `${preset.name} ${doc.artboards.length + 1}`,
      frame: {
        x: right + (doc.artboards.length ? 100 : 0),
        y: 0,
        w: preset.w,
        h: preset.h,
      },
      background: { type: "solid", color: rgb("#F4F0E6") },
    };
    act([{ op: "artboard.add", artboard }], "Adicionar prancheta");
    setActive(artboard.id);
    select([]);
  }
  function add(kind: "rect" | "ellipse" | "text" | "path") {
    if (!doc || !board) return;
    const base = {
      id: uid(kind),
      artboard_id: board.id,
      name: {
        rect: "Retângulo",
        ellipse: "Elipse",
        text: "Texto",
        path: "Caminho Bézier",
      }[kind],
      frame: {
        x: board.frame.w * 0.15,
        y: board.frame.h * 0.2,
        w: board.frame.w * 0.35,
        h: board.frame.h * 0.25,
      },
      z_index:
        Math.max(
          0,
          ...Object.values(doc.nodes)
            .filter((n) => n.artboard_id === board.id)
            .map((n) => n.z_index ?? 0),
        ) + 1,
    };
    const node: Node =
      kind === "text"
        ? {
            ...base,
            kind,
            text: {
              runs: [
                {
                  text: "Sua próxima grande ideia.",
                  font_id: Object.keys(doc.fonts)[0],
                  font_size: 48,
                  fill: { type: "solid", color: rgb("#293329") },
                },
              ],
              line_height: 1.2,
            },
          }
        : kind === "path"
          ? {
              ...base,
              kind,
              path: {
                commands: [
                  { op: "move", x: 0, y: 100 },
                  {
                    op: "cubic",
                    x1: 60,
                    y1: -80,
                    x2: 200,
                    y2: 240,
                    x: 300,
                    y: 40,
                  },
                ],
              },
              style: {
                stroke: {
                  width: 8,
                  paint: { type: "solid", color: rgb("#708453") },
                  cap: "round",
                },
              },
            }
          : {
              ...base,
              kind,
              style: {
                fills: [{ type: "solid", color: rgb("#A7B885") }],
                corner_radii: { tl: 24, tr: 24, bl: 24, br: 24 },
              },
            };
    void dispatch([{ op: "node.add", node }], `Inserir ${node.name}`)
      .then(() => select([node.id]))
      .catch(() => undefined);
  }
  function group() {
    if (!doc || selected.length < 2) return;
    const nodes = selected.map((value) => doc.nodes[value]);
    if (
      nodes.some(
        (n) =>
          n.locked ||
          n.rotation ||
          (n.parent_id ?? null) !== (nodes[0].parent_id ?? null) ||
          n.artboard_id !== nodes[0].artboard_id,
      )
    ) {
      setError("Selecione objetos sem rotação e com o mesmo grupo de origem.");
      return;
    }
    if (nodes.some((n) =>
      (n.style?.blend_mode ?? "normal") !== "normal" ||
      n.style?.effects?.some((effect) => effect.type === "blend_if"),
    )) {
      setError("Para preservar a composição, remova os modos de mesclagem e Blend If dos objetos antes de agrupá-los.");
      return;
    }
    const x = Math.min(...nodes.map((n) => n.frame.x)),
      y = Math.min(...nodes.map((n) => n.frame.y));
    const node: Node = {
      id: uid("group"),
      kind: "group",
      name: "Grupo",
      parent_id: nodes[0].parent_id,
      artboard_id: nodes[0].artboard_id,
      frame: {
        x,
        y,
        w: Math.max(...nodes.map((n) => n.frame.x + n.frame.w)) - x,
        h: Math.max(...nodes.map((n) => n.frame.y + n.frame.h)) - y,
      },
      z_index: Math.min(...nodes.map((n) => n.z_index ?? 0)),
    };
    const siblings = Object.values(doc.nodes).filter((n) =>
      n.artboard_id === node.artboard_id && (n.parent_id ?? null) === (node.parent_id ?? null),
    );
    if (!groupingPreservesOrder(siblings, new Set(selected), node)) {
      setError("Não é possível agrupar esta seleção sem alterar a ordem visual. Organize as camadas selecionadas lado a lado primeiro.");
      return;
    }
    void dispatch(
      [
        { op: "node.add", node },
        ...nodes.map(
          (n): Operation => ({
            op: "node.update",
            id: n.id,
            patch: {
              parent_id: node.id,
              frame: { ...n.frame, x: n.frame.x - x, y: n.frame.y - y },
            },
          }),
        ),
      ],
      "Agrupar objetos",
    )
      .then(() => select([node.id]))
      .catch(() => undefined);
  }
  function ungroup() {
    if (!doc || selected.length !== 1) return;
    const group = doc.nodes[selected[0]];
    if (group.kind !== "group") return;
    if (group.locked) {
      setError("Desbloqueie o grupo antes de desagrupar.");
      return;
    }
    if (
      group.rotation ||
      group.clip_content ||
      group.mask ||
      (group.style?.opacity ?? 1) !== 1 ||
      (group.style?.blend_mode ?? "normal") !== "normal" ||
      group.style?.effects?.length ||
      group.style?.fills?.length ||
      group.style?.stroke
    ) {
      setError(
        "Para preservar a aparência, remova rotação, recorte e efeitos do grupo antes de desagrupar.",
      );
      return;
    }
    const children = Object.values(doc.nodes).filter(
      (n) => n.parent_id === group.id,
    );
    const siblings = Object.values(doc.nodes).filter((n) =>
      n.artboard_id === group.artboard_id && (n.parent_id ?? null) === (group.parent_id ?? null),
    );
    if (!ungroupingPreservesOrder(siblings, group.id, children)) {
      setError("Não é possível desagrupar sem alterar a ordem visual. Ajuste a ordem das camadas primeiro.");
      return;
    }
    act(
      [
        ...children.map(
          (n): Operation => ({
            op: "node.update",
            id: n.id,
            patch: {
              parent_id: group.parent_id ?? null,
              frame: {
                ...n.frame,
                x: n.frame.x + group.frame.x,
                y: n.frame.y + group.frame.y,
              },
            },
          }),
        ),
        { op: "node.remove", id: group.id },
      ],
      "Desagrupar objetos",
    );
  }
  function duplicate() {
    if (!doc || !selected.length) return;
    const ids = new Set(selected);
    let changed = true;
    while (changed) {
      changed = false;
      for (const n of Object.values(doc.nodes))
        if (n.parent_id && ids.has(n.parent_id) && !ids.has(n.id)) {
          ids.add(n.id);
          changed = true;
        }
    }
    const mapping = new Map([...ids].map((value) => [value, uid("copy")]));
    const ops = [...ids].map((value): Operation => {
      const n = structuredClone(doc.nodes[value]);
      n.id = mapping.get(value)!;
      const carried = n.parent_id && mapping.has(n.parent_id);
      n.parent_id = n.parent_id
        ? (mapping.get(n.parent_id) ?? n.parent_id)
        : null;
      if (!carried) {
        n.frame.x += 32;
        n.frame.y += 32;
      }
      n.locked = false;
      n.user_edited = false;
      return { op: "node.add", node: n };
    });
    void dispatch(ops, "Duplicar seleção")
      .then(() => select(topLevelSelection(doc, selected).map((value) => mapping.get(value)!)))
      .catch(() => undefined);
  }
  function arrange(value: Arrangement) {
    if (!doc) return;
    try {
      const operations = planArrangement(doc, selected, value);
      if (operations.length) act(operations, "Organizar seleção");
    } catch (err) {
      setError(err instanceof Error ? err.message : "Não foi possível organizar a seleção.");
    }
  }
  function removeSelection() {
    if (!doc || !selected.length) return;
    act(topLevelSelection(doc, selected).map((value) => ({ op: "node.remove", id: value, cascade: true })), "Excluir seleção");
  }
  function enqueueNudge(dx: number, dy: number) {
    if (!doc || !selected.length) return;
    const ids = [...selected], last = nudgeQueue.current[nudgeQueue.current.length - 1];
    if (last && last.ids.length === ids.length && last.ids.every((value, index) => value === ids[index])) {
      last.dx += dx; last.dy += dy;
    } else nudgeQueue.current.push({ ids, dx, dy });
    if (nudgeRunning.current) return;
    nudgeRunning.current = true;
    const documentId = doc.id;
    void (async () => {
      while (nudgeQueue.current.length && current.current?.document.id === documentId) {
        const next = nudgeQueue.current.shift()!;
        const operations = planNudge(current.current.document, next.ids, next.dx, next.dy);
        if (operations.length) await dispatch(operations, "Mover seleção pelo teclado");
      }
    })().catch((err) => {
      nudgeQueue.current = [];
      setError(err instanceof Error ? err.message : "Não foi possível mover a seleção.");
    }).finally(() => { nudgeRunning.current = false; });
  }
  function reorder(move: LayerMove) {
    if (!doc || selected.length !== 1) return;
    try {
      const operations = planLayerMove(doc, selected[0], move);
      if (operations.length) act(operations, "Reordenar camada");
    } catch (err) {
      setError(err instanceof Error ? err.message : "Não foi possível reordenar a camada.");
    }
  }
  async function combine(operation: BooleanOperation) {
    if (!doc || selected.length !== 2 || busy) return;
    const version = doc.version, designId = doc.id, targets = [...selected];
    setBusy(true);
    try {
      const { planBoolean } = await import("./boolean-path");
      const latest = current.current?.document;
      if (!latest || latest.id !== designId || latest.version !== version) throw new Error("O documento mudou. Selecione as formas novamente.");
      const result = planBoolean(latest, targets, operation);
      await dispatch(result.operations, "Combinar formas");
      select(result.selectedId ? [result.selectedId] : []);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Não foi possível combinar as formas.");
    } finally { setBusy(false); }
  }
  async function insertAsset(asset: AssetReference) {
    if (!board || !doc) return;
    const assetId = `image:${asset.asset_id}`,
      target = selected.length === 1 ? doc.nodes[selected[0]] : undefined;
    const node: Node =
      target?.kind === "image"
        ? { ...target, image: { ...target.image, asset_id: assetId } }
        : {
            id: uid("image"),
            kind: "image",
            name: asset.alt_text || "Imagem",
            artboard_id: board.id,
            frame: {
              x: 80,
              y: 80,
              w: board.frame.w * 0.6,
              h: board.frame.h * 0.6,
            },
            z_index: Math.min(2147483647, 1 + Math.max(0, ...Object.values(doc.nodes)
              .filter((n) => n.artboard_id === board.id && !n.parent_id)
              .map((n) => n.z_index ?? 0))),
            image: { asset_id: assetId, fit: "cover" },
          };
    await dispatch(
      [
        {
          op: "asset.put",
          asset: {
            id: assetId,
            kind: "image",
            uri: `/api/v1/media/assets/${asset.asset_id}`,
            media_type: /\.png$/i.test(asset.storage_key)
              ? "image/png"
              : /\.webp$/i.test(asset.storage_key)
                ? "image/webp"
                : "image/jpeg",
            metadata: {
              source: asset.source,
              alt: asset.alt_text ?? "",
              photographer: asset.photographer ?? "",
              photographer_url: asset.photographer_url ?? "",
              source_url: asset.source_url ?? "",
            },
          },
        },
        { op: target?.kind === "image" ? "node.replace" : "node.add", node },
      ],
      target?.kind === "image" ? "Substituir imagem" : "Inserir imagem",
    );
    select([node.id]);
  }
  async function insertTexture(texture: Texture, scale: number, opacity: number) {
    if (!doc || !board || texturePending.current || pending.current) return;
    texturePending.current = true;
    setTextureWorking(true);
    setError("");
    const designId = doc.id;
    const boardId = board.id;
    const { w, h } = board.frame;
    const currentBoard = () => {
      const latest = current.current?.document;
      const target = latest?.artboards.find((item) => item.id === boardId);
      if (!latest || latest.id !== designId || !target || target.frame.w !== w || target.frame.h !== h) {
        throw new Error("A prancheta mudou enquanto a textura era preparada. Tente novamente.");
      }
      return { latest, target };
    };
    try {
      const rendered = await makeTextureImage(texture, w, h, scale);
      currentBoard();
      const asset = await uploadAsset(rendered.file);
      const { latest } = currentBoard();
      const assetId = `image:${asset.asset_id}`;
      const z = Math.max(0, ...Object.values(latest.nodes)
        .filter((node) => node.artboard_id === boardId && !node.parent_id)
        .map((node) => node.z_index ?? 0));
      const node: Node = {
        id: uid("texture"),
        kind: "image",
        name: `Textura · ${texture.name}`,
        artboard_id: boardId,
        frame: { x: 0, y: 0, w, h },
        z_index: Math.min(2147483647, z + 1),
        image: { asset_id: assetId, fit: "stretch" },
        style: { opacity, blend_mode: "normal" },
        metadata: { texture_id: texture.id, texture_scale: scale },
      };
      await dispatch([
        { op: "asset.put", asset: {
          id: assetId,
          kind: "image",
          uri: `/api/v1/media/assets/${asset.asset_id}`,
          media_type: "image/png",
          width: rendered.width,
          height: rendered.height,
          metadata: texture.sourceUrl ? {
            source: "Arquivo local",
            original_filename: texture.originalName ?? "",
            adaptation: "Textura repetida e redimensionada para a prancheta",
          } : {
            source: "Transparent Textures / Subtle Patterns",
            source_url: `https://www.transparenttextures.com/patterns/${texture.id}.png`,
            author: "Atle Mo",
            license: "CC BY-SA 3.0",
            license_url: "https://creativecommons.org/licenses/by-sa/3.0/",
            adaptation: "Textura repetida e redimensionada para a prancheta",
          },
        } },
        { op: "node.add", node },
      ], "Adicionar textura");
      select([node.id]);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Não foi possível adicionar a textura.");
    } finally {
      texturePending.current = false;
      setTextureWorking(false);
    }
  }
  async function searchPhotos() {
    setBusy(true);
    setError("");
    try {
      const value = await api<{ photos: typeof photos }>(
        `/media/pexels/search?q=${encodeURIComponent(query)}&per_page=12`,
      );
      setPhotos(value.photos);
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  }
  function history(direction: "undo" | "redo") {
    if (doc)
      void perform(`/designs/${doc.id}/${direction}`, {
        operation_id: crypto.randomUUID(),
        base_version: doc.version,
      }).catch(() => undefined);
  }
  function selectAll() {
    if (!doc) return;
    const boards = new Map(doc.artboards.map((item) => [item.id, item]));
    select(Object.values(doc.nodes)
      .filter((n) => !n.parent_id && (overview || n.artboard_id === board?.id) && !n.locked && !boards.get(n.artboard_id)?.locked && visibleNode(doc, n) && n.kind !== "legacy")
      .sort((a, b) => compareLayers(b, a)).map((n) => n.id));
  }
  const commands: Command[] = !doc ? [] : (() => {
    const one = selected.length === 1 ? doc.nodes[selected[0]] : undefined, many = selected.length > 1;
    const arrangements: Array<[Arrangement, string]> = [["left", "Alinhar à esquerda"], ["center-x", "Centralizar horizontalmente"], ["right", "Alinhar à direita"],
      ["top", "Alinhar ao topo"], ["center-y", "Centralizar verticalmente"], ["bottom", "Alinhar à base"], ["distribute-x", "Distribuir horizontalmente"], ["distribute-y", "Distribuir verticalmente"]];
    const moves: Array<[LayerMove, string, string]> = [["front", "Trazer para a frente", "topo"], ["forward", "Avançar uma camada", "subir"], ["backward", "Recuar uma camada", "descer"], ["back", "Enviar para trás", "fundo"]];
    const booleans: Array<[BooleanOperation, string]> = [["union", "Unir formas"], ["subtract", "Subtrair a forma de cima"], ["intersect", "Interseção das formas"], ["exclude", "Excluir sobreposição"]];
    const list: Command[] = [
      { id: "undo", label: "Desfazer", group: "Histórico", hint: "Ctrl Z", disabled: !state?.canUndo, run: () => history("undo") },
      { id: "redo", label: "Refazer", group: "Histórico", hint: "Ctrl Shift Z", disabled: !state?.canRedo, run: () => history("redo") },
      { id: "select-all", label: "Selecionar tudo", group: "Seleção", hint: "Ctrl A", run: selectAll },
      { id: "deselect", label: "Limpar seleção", group: "Seleção", hint: "Esc", disabled: !selected.length, run: () => select([]) },
      { id: "add-rect", label: "Inserir retângulo", group: "Inserir", keywords: "forma quadrado", disabled: !board, run: () => add("rect") },
      { id: "add-ellipse", label: "Inserir elipse", group: "Inserir", keywords: "círculo forma", disabled: !board, run: () => add("ellipse") },
      { id: "add-text", label: "Inserir texto", group: "Inserir", keywords: "título parágrafo", disabled: !board, run: () => add("text") },
      { id: "pen", label: "Caneta Bézier", group: "Ferramentas", keywords: "vetor caminho desenhar", disabled: !board, run: () => { setTool("pen"); select([]); } },
      { id: "points", label: "Editar pontos do caminho", group: "Ferramentas", keywords: "vetor nós", disabled: one?.kind !== "path", run: () => setTool("points") },
      { id: "edit-text", label: "Editar texto no canvas", group: "Editar", hint: "Enter", keywords: "escrever digitar", disabled: one?.kind !== "text", run: () => window.dispatchEvent(new CustomEvent("outdeck:edit-text", { detail: one?.id })) },
      { id: "duplicate", label: "Duplicar", group: "Editar", hint: "Ctrl D", keywords: "copiar clonar", disabled: !selected.length, run: duplicate },
      { id: "delete", label: "Excluir seleção", group: "Editar", hint: "Delete", keywords: "apagar remover", disabled: !selected.length, run: removeSelection },
      { id: "group", label: "Agrupar", group: "Organizar", hint: "Ctrl G", disabled: !many, run: group },
      { id: "ungroup", label: "Desagrupar", group: "Organizar", hint: "Ctrl Shift G", disabled: one?.kind !== "group", run: ungroup },
      ...arrangements.map(([value, label]) => ({ id: `arrange-${value}`, label, group: "Organizar", keywords: "alinhamento distribuição", disabled: !many, run: () => arrange(value) })),
      ...moves.map(([value, label, keywords]) => ({ id: `layer-${value}`, label, group: "Camadas", keywords: `ordem ${keywords}`, disabled: !one, run: () => reorder(value) })),
      ...booleans.map(([value, label]) => ({ id: `bool-${value}`, label, group: "Vetor", keywords: "booleana combinar", disabled: selected.length !== 2, run: () => void combine(value) })),
      { id: "fit", label: "Enquadrar na tela", group: "Visualizar", keywords: "zoom ajustar", run: () => setFitRequest((value) => value + 1) },
      { id: "overview", label: overview ? "Ver só a página atual" : "Ver todas as páginas", group: "Visualizar", keywords: "visão geral pranchetas", run: () => setOverview((value) => !value) },
      { id: "inspector", label: showInspector ? "Ocultar propriedades" : "Mostrar propriedades", group: "Visualizar", keywords: "painel inspetor", run: () => setShowInspector((value) => !value) },
      { id: "tab-chat", label: "Abrir agente", group: "Painéis", keywords: "chat conversa ia", run: () => setTab("chat") },
      { id: "tab-layers", label: "Abrir camadas", group: "Painéis", run: () => setTab("layers") },
      { id: "tab-images", label: "Abrir imagens", group: "Painéis", keywords: "fotos", run: () => setTab("images") },
      { id: "tab-textures", label: "Abrir texturas", group: "Painéis", keywords: "padrões materiais", run: () => setTab("textures") },
      ...presets.map((preset) => ({ id: `board-${preset.name}`, label: `Nova prancheta: ${preset.name}`, group: "Pranchetas", hint: `${preset.w} × ${preset.h}`, keywords: "página slide", run: () => addBoard(preset) })),
    ];
    return list.map((command) => ({ ...command, disabled: command.disabled || busy }));
  })();
  const layers = (
    document: DesignDocument,
    parent: string | null = null,
    depth = 0,
  ): React.ReactNode =>
    Object.values(document.nodes)
      .filter(
        (n) => n.artboard_id === board?.id && (n.parent_id ?? null) === parent,
      )
      .sort((a, b) => compareLayers(b, a))
      .map((n) => (
        <div key={n.id}>
          <div
            className={`design-layer ${selected.includes(n.id) ? "selected" : ""}`}
            style={{ paddingLeft: 10 + depth * 14 }}
          >
            <button
              onClick={(e) =>
                select(
                  e.shiftKey
                    ? selected.includes(n.id)
                      ? selected.filter((v) => v !== n.id)
                      : [...selected, n.id]
                    : [n.id],
                )
              }
            >
              {n.kind === "group" ? <Group size={14} /> : <Layers size={14} />}
              <span>{n.name || n.kind}</span>
            </button>
            <button
              aria-label={`${n.visible === false ? "Mostrar" : "Ocultar"} ${n.name}`}
              onClick={() =>
                act(
                  [
                    {
                      op: "node.update",
                      id: n.id,
                      patch: { visible: n.visible === false },
                    },
                  ],
                  "Visibilidade",
                )
              }
            >
              {n.visible === false ? <EyeOff size={13} /> : <Eye size={13} />}
            </button>
            <button
              aria-label={`${n.locked ? "Desbloquear" : "Bloquear"} ${n.name}`}
              onClick={() =>
                act(
                  [
                    {
                      op: "node.update",
                      id: n.id,
                      patch: { locked: !n.locked },
                    },
                  ],
                  "Bloqueio",
                )
              }
            >
              {n.locked ? <Lock size={13} /> : <Unlock size={13} />}
            </button>
          </div>
          {layers(document, n.id, depth + 1)}
        </div>
      ));
  useEffect(() => {
    if (!id || !doc) return;
    const handle = (event: KeyboardEvent) => {
      if ((event.ctrlKey || event.metaKey) && !event.altKey && event.key.toLowerCase() === "k" && !event.isComposing) {
        event.preventDefault(); setPaletteOpen((value) => !value); return;
      }
      if (tool !== "select" || paletteOpen) return;
      const target = event.target instanceof Element ? event.target : null;
      if (target?.closest('input,textarea,select,[contenteditable]:not([contenteditable="false"]),[role="textbox"]')) return;
      if ((event.ctrlKey || event.metaKey) && !event.altKey && !event.shiftKey && event.key.toLowerCase() === "a") { event.preventDefault(); selectAll(); return; }
      const shortcut = resolveShortcut(event);
      if (!shortcut) return;
      if (shortcut.action === "delete" && target?.closest('button,a,[role="button"]') && !target.closest('.design-layer')) return;
      if (shortcut.action === "nudge") {
        if (target?.closest('button,a,[role="button"]') && !target.closest('.design-layer')) return;
        if (!selected.length || (pending.current && !nudgeRunning.current)) return;
        event.preventDefault();
        enqueueNudge(shortcut.dx, shortcut.dy);
        return;
      }
      if (pending.current) return;
      if (shortcut.action === "undo" || shortcut.action === "redo") {
        event.preventDefault();
        if (shortcut.action === "undo" ? state?.canUndo : state?.canRedo) history(shortcut.action);
      } else if (shortcut.action === "duplicate" && selected.length) { event.preventDefault(); duplicate(); }
      else if (shortcut.action === "group" && selected.length > 1) { event.preventDefault(); group(); }
      else if (shortcut.action === "ungroup" && selected.length === 1 && doc.nodes[selected[0]]?.kind === "group") { event.preventDefault(); ungroup(); }
      else if (shortcut.action === "delete" && selected.length) { event.preventDefault(); removeSelection(); }
    };
    window.addEventListener("keydown", handle);
    return () => window.removeEventListener("keydown", handle);
  }, [doc, id, selected, state?.canUndo, state?.canRedo, tool, paletteOpen, overview, board?.id]);
  useEffect(() => () => { nudgeQueue.current = []; }, [id]);
  useEffect(() => {
    if (tool === "points" && (selected.length !== 1 || doc?.nodes[selected[0]]?.kind !== "path")) setTool("select");
  }, [doc, selected, tool]);
  return (
    <div className="design-workspace">
      <header className="design-topbar">
        <a href={id ? "#/design" : "#/overview"}>
          <ArrowLeft size={18} />
          <span>
            outdeck <b>DESIGN</b>
          </span>
        </a>
        {doc ? (
          <input
            aria-label="Título do design"
            key={`${doc.id}:${doc.title}`}
            defaultValue={doc.title}
            onBlur={(e) => {
              if (e.target.value !== doc.title)
                act(
                  [{ op: "document.title", title: e.target.value }],
                  "Renomear design",
                );
            }}
          />
        ) : (
          <span>Seu espaço de criação</span>
        )}
        <span className="design-save-state" role="status">
          {textureWorking
            ? "Preparando textura…"
            : busy
            ? "Salvando…"
            : notice || (doc ? `Versão ${doc.version}` : "Documento nativo")}
        </span>
        {doc && (
          <>
            <button
              title="Desfazer"
              aria-label="Desfazer"
              disabled={busy || !state?.canUndo}
              onClick={() => history("undo")}
            >
              <Undo2 size={18} />
            </button>
            <button
              title="Refazer"
              aria-label="Refazer"
              disabled={busy || !state?.canRedo}
              onClick={() => history("redo")}
            >
              <Redo2 size={18} />
            </button>
            <ExportPanel document={doc} activeArtboard={board?.id} />
          </>
        )}
      </header>
      {paletteOpen && doc && <CommandPalette commands={commands} onClose={() => setPaletteOpen(false)} />}
      {error && (
        <div className="design-error" role="alert">
          {error}
          <button onClick={() => setError("")}>×</button>
        </div>
      )}
      {!id ? (
        <main className="design-library">
          <span className="design-eyebrow">
            DO PRIMEIRO TRAÇO À PRÓXIMA IDEIA
          </span>
          <h1>
            Um espaço.
            <br />
            Muitas possibilidades.
          </h1>
          <p>Apresentações, posts e histórias no mesmo canvas.</p>
          <div className="design-presets">
            {presets.map((p) => (
              <button
                disabled={busy}
                key={p.name}
                onClick={() => void create(p)}
              >
                <Plus size={20} />
                <strong>{p.name}</strong>
                <small>
                  {p.w} × {p.h}
                </small>
              </button>
            ))}
          </div>
          <label className="design-import-project">
            Abrir projeto .outdeck
            <input
              type="file"
              accept=".outdeck,.json"
              disabled={busy}
              onChange={(e) => {
                const file = e.target.files?.[0];
                if (file) void importProject(file);
                e.target.value = "";
              }}
            />
          </label>
          <h2>Continue criando.</h2>
          <div className="design-files">
            {items.map((item) => (
              <a key={item.id} href={`#/design/${item.id}`}>
                <Layers size={26} />
                <strong>{item.title}</strong>
                <small>
                  {item.artboard_count} pranchetas · v{item.version}
                </small>
              </a>
            ))}
          </div>
          {!items.length && <p>Seus projetos aparecerão aqui.</p>}
        </main>
      ) : doc ? (
        <>
          <div className="design-toolbar" aria-label="Ferramentas">
            <button title="Seleção" aria-label="Seleção" aria-pressed={tool === "select"} onClick={() => setTool("select")}><MousePointer2 size={18} /></button>
            <button
              disabled={busy || !board}
              onClick={() => add("rect")}
              title="Retângulo"
            >
              <Square size={18} />
              <span>Forma</span>
            </button>
            <button
              disabled={busy || !board}
              onClick={() => add("ellipse")}
              title="Elipse"
            >
              <Circle size={18} />
            </button>
            <button
              disabled={busy || !board}
              onClick={() => add("text")}
              title="Texto"
            >
              <Type size={19} />
            </button>
            <button
              disabled={busy || !board}
              onClick={() => { setTool("pen"); select([]); }}
              title="Caneta Bézier"
              aria-label="Caneta Bézier"
              aria-pressed={tool === "pen"}
            >
              <PenTool size={19} />
            </button>
            <button disabled={busy || selected.length !== 1 || doc.nodes[selected[0]]?.kind !== "path"} title="Editar pontos" aria-label="Editar pontos" aria-pressed={tool === "points"} onClick={() => setTool("points")}><Edit3 size={18} /></button>
            <button onClick={() => setTab("images")} title="Imagens">
              <ImagePlus size={19} />
            </button>
            <i />
            <button
              disabled={busy || selected.length < 2}
              onClick={group}
              title="Agrupar"
            >
              <Group size={19} />
            </button>
            <button
              disabled={
                busy ||
                selected.length !== 1 ||
                doc.nodes[selected[0]]?.kind !== "group"
              }
              onClick={ungroup}
            >
              Desagrupar
            </button>
            <button
              disabled={busy || !selected.length}
              onClick={duplicate}
              title="Duplicar"
            >
              <Copy size={18} />
            </button>
            <select aria-label="Alinhamento e distribuição" value="" disabled={busy || selected.length < 2}
              onChange={(event) => { if (event.target.value) arrange(event.target.value as Arrangement); }}>
              <option value="">Organizar seleção</option>
              <option value="left">Alinhar à esquerda</option><option value="center-x">Centralizar horizontalmente</option><option value="right">Alinhar à direita</option>
              <option value="top">Alinhar ao topo</option><option value="center-y">Centralizar verticalmente</option><option value="bottom">Alinhar à base</option>
              <option value="distribute-x">Distribuir horizontalmente</option><option value="distribute-y">Distribuir verticalmente</option>
            </select>
            <select aria-label="Operações booleanas" value="" disabled={busy || selected.length !== 2}
              onChange={(event) => { if (event.target.value) void combine(event.target.value as BooleanOperation); }}>
              <option value="">Combinar formas</option>
              <option value="union">Unir</option><option value="subtract">Subtrair a camada de cima</option><option value="intersect">Interseção</option><option value="exclude">Excluir sobreposição</option>
            </select>
            <button
              disabled={busy || !selected.length}
              onClick={removeSelection}
              title="Excluir seleção"
            >
              <Trash2 size={18} />
            </button>
            <button className="design-palette-trigger" onClick={() => setPaletteOpen(true)} title="Paleta de comandos (Ctrl/⌘ K)" aria-label="Abrir paleta de comandos">⌘K</button>
            <details className="design-shortcut-help"><summary>Atalhos</summary><div>Ctrl/⌘ K · paleta de comandos<br />Duplo clique · editar texto<br />Enter · editar texto selecionado<br />Arrastar no vazio · selecionar área<br />Espaço + arrastar · mover a tela<br />Ctrl/⌘ A · selecionar tudo<br />Esc · limpar seleção<br />Ctrl/⌘ Z · desfazer<br />Ctrl/⌘ Shift Z · refazer<br />Ctrl/⌘ D · duplicar<br />Ctrl/⌘ G · agrupar<br />Setas · mover 1 px<br />Shift + setas · mover 10 px<br />Delete · excluir</div></details>
            <span className="design-toolbar-spacer" />
            <button aria-label="Mostrar propriedades" aria-pressed={showInspector} onClick={()=>setShowInspector(v=>!v)}>Propriedades</button>
            <select
              aria-label="Adicionar prancheta"
              value=""
              disabled={busy}
              onChange={(e) => {
                const p = presets.find((v) => v.name === e.target.value);
                if (p) addBoard(p);
              }}
            >
              <option value="">+ Prancheta</option>
              {presets.map((p) => (
                <option key={p.name}>{p.name}</option>
              ))}
            </select>
          </div>
          <div className={`design-editor-grid${showInspector?'':' inspector-collapsed'}`}>
            <div className="design-sidebar">
              <div className="design-tabs">
                <button className={tab==='chat'?'active':''} onClick={()=>setTab('chat')}>Agente</button>
                <button
                  className={tab === "layers" ? "active" : ""}
                  onClick={() => setTab("layers")}
                >
                  Camadas
                </button>
                <button
                  className={tab === "images" ? "active" : ""}
                  onClick={() => setTab("images")}
                >
                  Imagens
                </button>
                <button
                  className={tab === "textures" ? "active" : ""}
                  onClick={() => setTab("textures")}
                >
                  Texturas
                </button>
              </div>
              <div className="design-chat-dock" hidden={tab!=='chat'}>
                <AgentPanel designId={doc.id} selected={selected} activeArtboard={board?.id}
                  onComplete={()=>{if(firstCreated.current){setActive(firstCreated.current);select([]);firstCreated.current=null;}}}
                  adopt={(next)=>{
                    const previous=current.current?.document;
                    const oldBoards=new Set(previous?.artboards.map(a=>a.id));
                    const added=next.document.artboards.filter(a=>!oldBoards.has(a.id));
                    const cover=next.document.artboards.find(a=>a.metadata?.generation_index===0&&a.metadata.generation_request_id!==previous?.artboards.find(b=>b.id===a.id)?.metadata?.generation_request_id);
                    if(cover&&!firstCreated.current)firstCreated.current=cover.id;
                    else if(added.length&&!firstCreated.current)firstCreated.current=added[0].id;
                    adopt(next);
                    if(added.length){setActive(added[added.length-1].id);select([]);}
                  }}/>
              </div>
            <aside className="design-layer-panel" hidden={tab==='chat'}>
              {tab === "layers" ? (
                <>
                  <label className="design-field">
                    <span>Prancheta ativa</span>
                    <select
                      value={board?.id ?? ""}
                      onChange={(e) => {
                        setActive(e.target.value);
                        select([]);
                      }}
                    >
                      {doc.artboards.map((a) => (
                        <option key={a.id} value={a.id}>
                          {a.name} · {a.frame.w} × {a.frame.h}
                        </option>
                      ))}
                    </select>
                  </label>
                  <div className="design-layer-actions" aria-label="Ordem da camada">
                    {([
                      ["front", "Trazer para frente", ChevronsUp],
                      ["forward", "Avançar camada", ChevronUp],
                      ["backward", "Recuar camada", ChevronDown],
                      ["back", "Enviar para trás", ChevronsDown],
                    ] as const).map(([move, label, Icon]) => (
                      <button key={move} type="button" title={label} aria-label={label} disabled={busy || selected.length !== 1} onClick={() => reorder(move)}><Icon size={15} /></button>
                    ))}
                  </div>
                  {layers(doc)}
                </>
              ) : tab === "textures" ? (
                <TexturePanel
                  disabled={busy || !board}
                  inserting={textureWorking}
                  onInsert={(texture, scale, opacity) => void insertTexture(texture, scale, opacity)}
                />
              ) : (
                <div className="design-image-panel">
                  <button
                    disabled={busy || !board}
                    className="design-secondary"
                    onClick={() => input.current?.click()}
                  >
                    Enviar imagem
                  </button>
                  <input
                    ref={input}
                    type="file"
                    accept="image/png,image/jpeg,image/webp"
                    hidden
                    onChange={(e) => {
                      const file = e.target.files?.[0];
                      if (file)
                        void uploadAsset(file)
                          .then(insertAsset)
                          .catch((err) => setError(err.message));
                      e.target.value = "";
                    }}
                  />
                  <form
                    onSubmit={(e) => {
                      e.preventDefault();
                      void searchPhotos();
                    }}
                  >
                    <label>
                      Pesquisar no Pexels
                      <input
                        value={query}
                        onChange={(e) => setQuery(e.target.value)}
                        placeholder="Natureza, arquitetura…"
                      />
                    </label>
                    <button disabled={busy || !query.trim()}>Buscar</button>
                  </form>
                  <div className="design-photo-grid">
                    {photos.map((photo) => (
                      <button
                        disabled={busy || !board}
                        key={photo.id}
                        title={`Inserir foto de ${photo.photographer}`}
                        onClick={() => {
                          void api<AssetReference>("/media/pexels/import", {
                            method: "POST",
                            body: JSON.stringify({ photoId: photo.id }),
                          })
                            .then(insertAsset)
                            .catch((e) => setError(e.message));
                        }}
                      >
                        <img src={photo.preview_url} alt={photo.alt} />
                        <small>{photo.photographer}</small>
                      </button>
                    ))}
                  </div>
                  <p>
                    Uma imagem selecionada é substituída; sua geometria e seus
                    efeitos são preservados.
                  </p>
                </div>
              )}
            </aside>
            </div>
            <main className="design-stage">
            <div className="design-stage-heading"><span><b>{String(doc.artboards.findIndex(a=>a.id===board?.id)+1).padStart(2,'0')}</b> {board?.name || 'Sua próxima página'}</span><button aria-pressed={overview} onClick={()=>setOverview(v=>!v)}>{overview?'Página atual':'Visão geral'}</button></div>
            <DesignCanvas
              document={doc}
              selected={selected}
              activeArtboard={board?.id}
              overview={overview}
              tool={tool}
              onToolChange={setTool}
              onSelect={(ids) => {
                select(ids);
                if(ids.length&&window.innerWidth>760)setShowInspector(true);
                if (ids[0]) setActive(doc.nodes[ids[0]].artboard_id);
              }}
              dispatch={dispatch}
              fitRequest={fitRequest}
            />
            <ArtboardStrip document={doc} active={board?.id} onSelect={(id)=>{setActive(id);select([]);setOverview(false);}}/>
            </main>
            {showInspector && <div className="design-inspector-shell">
            <button className="design-panel-close" aria-label="Fechar propriedades" onClick={()=>setShowInspector(false)}>Fechar propriedades ×</button>
            <Inspector
              document={doc}
              selected={selected}
              activeArtboard={board?.id}
              dispatch={async (ops, summary) => {
                await dispatch(ops, summary).catch(() => undefined);
              }}
            /></div>}
          </div>
        </>
      ) : (
        <div className="design-loading">
          {error ? "Documento indisponível." : "Abrindo seu canvas…"}
        </div>
      )}
    </div>
  );
}
