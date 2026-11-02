import { createHash, randomUUID } from "node:crypto";
import { z } from "zod";
import type {
  Artboard,
  Dataset,
  DesignDocument,
  Frame,
  Node,
  Operation,
  ApplyReceipt,
  CoreResponse,
} from "@outdeck/design-model";
import type { OutdeckPrincipal } from "../auth.js";
import type { DesignState } from "./design-documents.js";
import { designCore, DesignError } from "./design-core.js";
import {
  designAgentModel,
  type DesignModelKind,
} from "./design-agent-model.js";
import type { ChatMessage } from "./llm.js";

export interface AgentInput {
  message_id: string;
  message: string;
  selection_ids?: string[];
  artboard_id?: string;
  task_id?: string;
}
export interface AgentContext {
  brief?: string;
  target_artboard_id?: string;
  target_authorized?: boolean;
  pending_chart?: {
    artboard_id?: string;
    chart_type: "bar" | "line" | "pie";
    title?: string;
  };
  synthetic_consent?: { message_id: string; artboard_id: string };
  provided_dataset?: Dataset["data"];
  generation_pending?: boolean;
  generation_artboard_ids?: string[];
  generation_plan?: {
    request_id: string;
    count: number;
    width: number;
    height: number;
    title: string;
  };
}
export interface AgentTask {
  id: string;
  status: "running" | "waiting" | "completed" | "interrupted" | "failed";
  context: AgentContext;
}
export interface AgentOutcome {
  status: AgentTask["status"];
  reply: string;
  receipts: ApplyReceipt[];
  error_code?: string;
}
export type DesignAgentEvent =
  | "activity"
  | "document"
  | "message"
  | "task"
  | "done"
  | "error";
type Success = Extract<CoreResponse, { ok: true }>;
export interface AgentDependencies {
  core: (
    input: Record<string, unknown>,
    signal?: AbortSignal,
  ) => Promise<Success>;
  mutate: (
    input: {
      operation_id: string;
      base_version: number;
      operations: Operation[];
      summary: string;
      actor: "agent";
      task_id: string;
      editable_node_ids: string[];
    },
    signal?: AbortSignal,
  ) => Promise<DesignState>;
  model: (
    messages: ChatMessage[],
    kind: DesignModelKind,
    signal?: AbortSignal,
  ) => Promise<Record<string, unknown>>;
  checkpoint: (task: AgentTask, receipts: ApplyReceipt[]) => Promise<void>;
  media?: (
    method: "GET" | "POST",
    path: string,
    body?: unknown,
  ) => Promise<any>;
}
export interface DesignAgentTurn {
  input: AgentInput;
  principal: OutdeckPrincipal;
  state: DesignState;
  task: AgentTask;
  history?: Array<{ message: string; reply: string }>;
  signal?: AbortSignal;
  emit: (event: DesignAgentEvent, value: unknown) => void;
}
const normalize = (s: string) =>
  s
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase();
const frameSchema = z
  .object({
    x: z.number().finite(),
    y: z.number().finite(),
    w: z.number().positive().max(8192),
    h: z.number().positive().max(8192),
  })
  .strict();
const toolSchema = z.discriminatedUnion("name", [
  z
    .object({
      name: z.literal("apply_operations"),
      summary: z.string().min(1).max(200),
      operations: z.array(z.record(z.unknown())).min(1).max(300),
    })
    .strict(),
  z
    .object({
      name: z.literal("create_artboards"),
      count: z.number().int().min(1).max(12),
      width: z.number().positive().max(8192),
      height: z.number().positive().max(8192),
      title: z.string().max(200),
    })
    .strict(),
  z
    .object({
      name: z.literal("compose_chart"),
      artboard_id: z.string().max(160),
      chart_type: z.enum(["bar", "line", "pie"]),
      frame: frameSchema.optional(),
      title: z.string().max(200).default(""),
      dataset_id: z.string().max(160).optional(),
      data: z.unknown().optional(),
      synthetic: z.boolean().default(false),
      group_id: z.string().max(160).optional(),
    })
    .strict(),
  z
    .object({
      name: z.literal("search_images"),
      query: z.string().min(2).max(120),
      orientation: z
        .enum(["landscape", "portrait", "square"])
        .default("landscape"),
    })
    .strict(),
  z
    .object({
      name: z.literal("place_pexels_image"),
      photo_id: z.number().int().positive(),
      artboard_id: z.string().max(160),
      frame: frameSchema,
      opacity: z.number().min(0).max(1).default(1),
      behind: z.boolean().default(false),
    })
    .strict(),
  z.object({ name: z.literal("inspect_scene") }).strict(),
]);
const responseSchema = z
  .object({
    reply: z.string().max(12000).default(""),
    tools: z.array(toolSchema).max(8).default([]),
    done: z.boolean().default(true),
  })
  .strict();
const knownOps = new Set([
  "document.title",
  "artboard.add",
  "artboard.replace",
  "node.add",
  "node.replace",
  "node.update",
  "node.remove",
]);

function commandId(messageId: string, step: number): string {
  const bytes = createHash("sha256")
    .update(`design-agent:${messageId}:${step}`)
    .digest()
    .subarray(0, 16);
  bytes[6] = (bytes[6] & 15) | 64;
  bytes[8] = (bytes[8] & 63) | 128;
  const s = bytes.toString("hex");
  return `${s.slice(0, 8)}-${s.slice(8, 12)}-${s.slice(12, 16)}-${s.slice(16, 20)}-${s.slice(20)}`;
}
function cancelled(signal?: AbortSignal): void {
  if (signal?.aborted)
    throw new DesignError(
      499,
      "DESIGN_CANCELLED",
      "Pedido interrompido. As alterações confirmadas foram preservadas.",
    );
}
export function resolveAgentTarget(
  document: DesignDocument,
  input: AgentInput,
  context: AgentContext,
): string | undefined {
  const message = normalize(input.message);
  const ordinal =
    /(?:slide|pagina|prancheta)\s*(\d{1,3})|(?:n[oa]\s+)?(\d{1,3})\s*[ºªo]?\s*(?:slide|pagina|prancheta)/.exec(
      message,
    );
  const word = /primeir[oa]/.test(message)
    ? 1
    : /segund[oa]/.test(message)
      ? 2
      : /terceir[oa]/.test(message)
        ? 3
        : /quart[oa]/.test(message)
          ? 4
          : undefined;
  const index = ordinal ? Number(ordinal[1] ?? ordinal[2]) : word;
  if (index !== undefined) {
    const board = document.artboards[index - 1];
    if (!board)
      throw new DesignError(
        422,
        "DESIGN_TARGET_MISSING",
        `O documento ainda não tem a prancheta ${index}.`,
      );
    return board.id;
  }
  const selection = input.selection_ids
    ?.map((id) => document.nodes[id])
    .find(Boolean);
  // The active board is implicit UI context. It must not replace a pending explicit chart target.
  const id =
    context.pending_chart?.artboard_id ??
    selection?.artboard_id ??
    input.artboard_id ??
    context.target_artboard_id;
  return document.artboards.some((b) => b.id === id)
    ? id
    : document.artboards.length === 1
      ? document.artboards[0].id
      : undefined;
}
function descendants(document: DesignDocument, roots: string[]): string[] {
  const ids = new Set(roots.filter((id) => Boolean(document.nodes[id])));
  for (let changed = true; changed; ) {
    changed = false;
    for (const node of Object.values(document.nodes))
      if (node.parent_id && ids.has(node.parent_id) && !ids.has(node.id)) {
        ids.add(node.id);
        changed = true;
      }
  }
  return [...ids];
}
function sceneBrief(document: DesignDocument, target?: string) {
  return {
    id: document.id,
    title: document.title,
    version: document.version,
    artboards: document.artboards,
    fonts: document.fonts,
    assets: document.assets,
    datasets: document.datasets,
    nodes: Object.values(document.nodes)
      .filter((n) => !target || n.artboard_id === target)
      .slice(0, 700),
    notice:
      "Geometria estruturada; não é inspeção visual de pixels. Objetos fora deste resumo podem existir.",
  };
}
const solid = (color: [number, number, number, number]) => ({
  type: "solid" as const,
  color,
});

/** Useful editable primitives appear one artboard at a time, before any later model refinement. */
export function initialArtboardOperations(
  document: DesignDocument,
  index: number,
  count: number,
  width: number,
  height: number,
  title: string,
  reuseBoard?: Artboard,
  generation?: { request_id: string; task_id: string },
): Operation[] {
  const id = reuseBoard?.id ?? `board:${randomUUID()}`,
    font_id = Object.keys(document.fonts)[0];
  if (!font_id)
    throw new DesignError(
      422,
      "DESIGN_FONT_MISSING",
      "Registre uma fonte antes de criar texto.",
    );
  const x =
    reuseBoard?.frame.x ??
    document.artboards.reduce(
      (max, b) => Math.max(max, b.frame.x + b.frame.w),
      -80,
    ) + 80;
  const board: Artboard = {
    id,
    name: `${index + 1}. ${title || "Nova ideia"}`,
    frame: { x, y: 0, w: width, h: height },
    background: solid([0.97, 0.95, 0.9, 1]),
    clip_content: true,
    metadata: {
      ...reuseBoard?.metadata,
      ...(generation
        ? {
            generation_request_id: generation.request_id,
            generation_task_id: generation.task_id,
            generation_index: index,
          }
        : {}),
    },
  };
  const sx = width / 1440,
    sy = height / 900;
  const text = (
    suffix: string,
    value: string,
    f: Frame,
    size: number,
    color: [number, number, number, number],
  ): Node => ({
    id: `${id}:${suffix}`,
    artboard_id: id,
    kind: "text",
    z_index: 20,
    frame: { x: f.x * sx, y: f.y * sy, w: f.w * sx, h: f.h * sy },
    text: {
      runs: [
        {
          text: value,
          font_id,
          font_size: size * Math.min(sx, sy),
          fill: solid(color),
        },
      ],
      line_height: 1.15,
      wrap: true,
      overflow: "clip",
    },
  });
  const headings = [
    title || "Uma ideia que merece acontecer.",
    "O que queremos transformar.",
    "Uma solução, muitas possibilidades.",
    "Os números contam a história.",
    "Como funciona, na prática.",
    "Do primeiro passo ao resultado.",
    "Feito para quem quer ir além.",
    "Vamos criar algo incrível?",
  ];
  const accent: Node = {
    id: `${id}:accent`,
    z_index: 0,
    kind: "ellipse",
    artboard_id: id,
    frame: {
      x: width * 0.72,
      y: height * 0.13,
      w: width * 0.4,
      h: width * 0.4,
    },
    style: { fills: [solid([0.93, 0.75, 0.3, 1])], opacity: 0.9 },
  };
  const card: Node = {
    id: `${id}:card`,
    z_index: 10,
    kind: "rect",
    artboard_id: id,
    frame: {
      x: width * 0.065,
      y: height * 0.63,
      w: width * 0.68,
      h: height * 0.22,
    },
    style: {
      fills: [solid([0.24, 0.24, 0.6, 1])],
      corner_radii: { tl: 28, tr: 28, br: 28, bl: 28 },
    },
  };
  return [
    { op: reuseBoard ? "artboard.replace" : "artboard.add", artboard: board },
    { op: "node.add", node: accent },
    { op: "node.add", node: card },
    {
      op: "node.add",
      node: text(
        "eyebrow",
        `${String(index + 1).padStart(2, "0")} / ${String(count).padStart(2, "0")}   ·   ${document.title}`,
        { x: 96, y: 66, w: 1200, h: 44 },
        20,
        [0.31, 0.34, 0.25, 1],
      ),
    },
    {
      op: "node.add",
      node: text(
        "heading",
        headings[index % headings.length],
        { x: 96, y: 170, w: 1100, h: 320 },
        84,
        [0.14, 0.17, 0.14, 1],
      ),
    },
    {
      op: "node.add",
      node: text(
        "body",
        index === 0
          ? "Ideias ganham forma. Sua próxima história começa aqui."
          : "Uma mensagem clara, um visual marcante e espaço para sua próxima grande ideia.",
        { x: 134, y: 610, w: 850, h: 120 },
        30,
        [1, 1, 1, 1],
      ),
    },
  ];
}

export async function runDesignAgentTurn(
  turn: DesignAgentTurn,
  dependencies: Partial<AgentDependencies> &
    Pick<AgentDependencies, "mutate" | "checkpoint">,
): Promise<AgentOutcome> {
  const deps: AgentDependencies = {
    core: designCore,
    model: designAgentModel,
    ...dependencies,
  };
  const { input, task, emit, signal } = turn;
  let state = turn.state,
    sequence = 0;
  const receipts: ApplyReceipt[] = [];
  const message = normalize(input.message);
  const naturalCreationRequest =
    /\b(?:quero|preciso(?:\s+de)?|gostaria(?:\s+de)?)\s+(?:(?:criar|gerar|montar|fazer)\s+)?(?:(?:uma?|nov[oa]|outr[oa])\s+)?(?:deck|apresentacao|post|arte|carrossel|slides?)\b/.test(
      message,
    );
  const naturalCreationScope =
    Object.keys(state.document.nodes).length === 0 ||
    /\b(?:nov[oa]|outr[oa]|mais\s+uma?)\s+(?:deck|apresentacao|post|arte|carrossel|slide)\b/.test(
      message,
    );
  const createIntent =
    /\b(cri[ae]|criar|gere|gerar|monte|montar|faca|construa|create|generate)\b/.test(
      message,
    ) ||
    (naturalCreationRequest && naturalCreationScope);
  const expectedMutation =
    createIntent ||
    /\b(altere|alterar|edite|editar|mude|mudar|coloque|colocar|insira|inserir|adicione|adicionar|arredond|borda|esmaec|grafico|remova|exclua|aumente|diminua|troque)/.test(
      message,
    ) ||
    /\b(?:quero|deixe|prefiro|gostaria)\b[\s\S]*\b(?:modern[oa]|feliz|alegre|visual|estilo|cores|descontraid[oa])\b/.test(
      message,
    ) ||
    Boolean(
      task.context.generation_pending &&
        /^(?:continue|continuar|prossiga|pode\s+continuar)[.!\s]*$/.test(
          message,
        ),
    );
  const creation =
    createIntent &&
    (Object.keys(state.document.nodes).length === 0 ||
      (naturalCreationRequest && naturalCreationScope) ||
      /(?:novo|nova|mais|outr[oa])\s+(?:deck|slide|pagina|prancheta|post|arte)|(?:adicione|crie|gere)\s+(?:\d+|uma?|outr[oa])?\s*(?:slides?|paginas?|pranchetas?|post|arte|deck)/.test(
        message,
      ));
  const continuation = Boolean(
    task.context.generation_pending &&
      /^(?:continue|continuar|prossiga|pode\s+continuar|pode\s+criar|crie|gere)[.!\s]*$/.test(
        message,
      ),
  );
  const generation = creation || continuation;
  let target: string | undefined;
  const explicitBoard =
    /(?:slide|pagina|prancheta)\s*\d|\d\s*[ºªo]?\s*(?:slide|pagina|prancheta)|primeir|segund|terceir|quart/.test(
      message,
    );
  const selected = descendants(state.document, input.selection_ids ?? []);
  const all = /\b(tod[oa]s?|inteir[oa]s?)\b/.test(message);
  const createdBoards = new Set<string>(
    continuation
      ? (task.context.generation_artboard_ids ?? []).filter((id) =>
          state.document.artboards.some((b) => b.id === id),
        )
      : [],
  );
  const roundRequested = /arredond|cantos?\s+redond/.test(message);
  const opacityRequested =
    /(?:opacidade|transparencia)\s*(?:de|para|em)?\s*(\d{1,3})\s*%/.exec(
      message,
    );
  const explicitOpacity =
    opacityRequested && Number(opacityRequested[1]) <= 100
      ? (message.includes("transparencia")
          ? 100 - Number(opacityRequested[1])
          : Number(opacityRequested[1])) / 100
      : undefined;
  const clauses = message
    .split(/\s+(?:e|tambem|depois|alem de|em seguida)\s+|;/)
    .filter(Boolean);
  const opacityClause =
    /^(?:diminua|reduza|aumente|ajuste|deixe|mude|coloque)?\s*(?:a\s*)?(?:opacidade|transparencia)\s*(?:de|para|em)?\s*\d{1,3}\s*%[.!\s]*$/;
  const compatibleRoundClauses = clauses.every(
    (clause) =>
      /arredond|cantos?\s+redond/.test(clause) ||
      (explicitOpacity !== undefined && opacityClause.test(clause)),
  );
  // Compound requests outside these compatible property edits go through the full tool loop.
  const otherEditRequested =
    /\b(?:cor|cores|texto|titulo|tamanho|largura|altura|rotacao|gire|rotacione|remova|exclua|alinhe|posicao|mova|fonte|gradiente|sombra|desfoque|blend|grafico|imagem|foto)\b/.test(
      message,
    );
  const scopedSelection = () =>
    generation || all
      ? []
      : selected.filter(
          (id) => !target || state.document.nodes[id]?.artboard_id === target,
        );
  const editable = () =>
    scopedSelection().length
      ? scopedSelection()
      : explicitBoard || all || task.context.target_authorized
        ? Object.values(state.document.nodes)
            .filter((n) => all || n.artboard_id === target)
            .map((n) => n.id)
        : [];
  const setTask = async () => {
    await deps.checkpoint(task, receipts);
    emit("task", {
      ...task,
      receipts: receipts.map(({ transaction_id, version, changed }) => ({
        transaction_id,
        version,
        changed,
      })),
    });
  };
  const commit = async (operations: Operation[], summary: string) => {
    cancelled(signal);
    if (!operations.length)
      return { changed: false, version: state.document.version };
    emit("activity", {
      phase: "applying",
      label: summary,
      operation_count: operations.length,
    });
    const result = await deps.mutate(
      {
        operation_id: commandId(input.message_id, sequence++),
        base_version: state.document.version,
        operations,
        summary,
        actor: "agent",
        task_id: task.id,
        editable_node_ids: editable(),
      },
      signal,
    );
    if (!result.receipt)
      throw new DesignError(
        502,
        "DESIGN_RECEIPT_MISSING",
        "Nenhuma alteração foi confirmada pelo núcleo.",
      );
    state = result;
    receipts.push(result.receipt);
    if (result.receipt.changed)
      for (const operation of operations)
        if (
          operation.op === "artboard.add" ||
          (operation.op === "artboard.replace" &&
            operation.artboard.metadata?.generation_request_id ===
              task.context.generation_plan?.request_id)
        )
          createdBoards.add(operation.artboard.id);
    if (generation) task.context.generation_artboard_ids = [...createdBoards];
    if (result.receipt.changed) emit("document", result);
    emit("activity", {
      phase: result.receipt.changed ? "committed" : "unchanged",
      label: result.receipt.changed
        ? summary
        : "A operação não mudou o documento.",
      receipt: result.receipt,
    });
    await setTask();
    return { changed: result.receipt.changed, version: result.receipt.version };
  };
  const finish = async (
    reply: string,
    status: AgentTask["status"] = "completed",
  ): Promise<AgentOutcome> => {
    task.status = status;
    await setTask();
    emit("message", { text: reply });
    emit("task", task);
    return { status, reply, receipts };
  };
  try {
    cancelled(signal);
    // "Crie 8 slides" describes a count, not a request to edit an existing slide 8.
    target = creation
      ? undefined
      : resolveAgentTarget(state.document, input, task.context);
    if (target) {
      const retained =
        task.context.target_artboard_id === target &&
        task.context.target_authorized;
      task.context.target_authorized = Boolean(
        explicitBoard ||
          selected.length ||
          input.artboard_id === target ||
          retained,
      );
      task.context.target_artboard_id = target;
    }
    task.context.brief = [task.context.brief, input.message]
      .filter(Boolean)
      .join("\n")
      .slice(-16000);
    // Only an exact JSON dataset supplied by the user can be labelled "provided".
    const jsonStart = input.message.indexOf("{"),
      jsonEnd = input.message.lastIndexOf("}");
    if (jsonStart >= 0 && jsonEnd > jsonStart)
      try {
        const value = JSON.parse(input.message.slice(jsonStart, jsonEnd + 1));
        if (Array.isArray(value.categories) && Array.isArray(value.series))
          task.context.provided_dataset = value;
      } catch {
        /* ordinary prose */
      }
    const chartIntent =
      /grafico|\bchart\b/.test(message) ||
      Boolean(
        task.context.pending_chart &&
          /\b(invente|inventa|fictici|simulad|exempl|valores|dados|slide|pagina|prancheta)\b/.test(
            message,
          ),
      );
    if (chartIntent && !generation) {
      task.context.pending_chart = {
        ...task.context.pending_chart,
        artboard_id: target,
        chart_type: /pizza|\bpie\b/.test(message)
          ? "pie"
          : /linha|\bline\b/.test(message)
            ? "line"
            : (task.context.pending_chart?.chart_type ?? "bar"),
      };
      if (
        target &&
        /invent[ae]|fictici|simulad|apenas\s+(?:para\s+)?exempl|so\s+(?:para\s+)?exempl/.test(
          message,
        )
      )
        task.context.synthetic_consent = {
          message_id: input.message_id,
          artboard_id: target,
        };
    }
    if (
      chartIntent &&
      !generation &&
      !roundRequested &&
      explicitOpacity === undefined &&
      clauses.length === 1 &&
      !/\b(?:cor|cores|texto|titulo|mova|remova|imagem|foto)\b/.test(message)
    ) {
      const pendingChart = task.context.pending_chart!;
      if (!target)
        return finish(
          "Em qual prancheta você quer o gráfico? O pedido ficou salvo para continuarmos daqui.",
          "waiting",
        );
      if (
        !task.context.provided_dataset &&
        task.context.synthetic_consent?.artboard_id !== target
      )
        return finish(
          'Envie os dados do gráfico como JSON {"categories":["A","B"],"series":[{"name":"Série","values":[10,20]}]}, ou diga “invente valores para exemplificar”. A prancheta escolhida foi preservada.',
          "waiting",
        );
      const synthetic = !task.context.provided_dataset;
      const data = task.context.provided_dataset ?? {
        categories: ["Jan", "Fev", "Mar", "Abr"],
        series: [{ name: "Exemplo", values: [24, 42, 58, 81] }],
      };
      const board = state.document.artboards.find((b) => b.id === target)!;
      const dataset: Dataset = {
        id: `dataset:${randomUUID()}`,
        data,
        provenance: {
          kind: synthetic ? "synthetic" : "provided",
          source_message_id: synthetic
            ? task.context.synthetic_consent!.message_id
            : input.message_id,
          label: synthetic
            ? "Valores de demonstração, sem dados reais."
            : "Dados fornecidos no chat.",
        },
      };
      const result = await deps.core(
        {
          action: "chart",
          document: state.document,
          artboard_id: target,
          frame: {
            x: board.frame.w * 0.08,
            y: board.frame.h * 0.25,
            w: board.frame.w * 0.84,
            h: board.frame.h * 0.63,
          },
          dataset,
          chart_type: pendingChart.chart_type,
          title: pendingChart.title ?? "Resultados em perspectiva",
        },
        signal,
      );
      if (!result.operations?.length)
        throw new DesignError(
          502,
          "DESIGN_CHART_EMPTY",
          "O núcleo não preparou um gráfico válido.",
        );
      await commit(
        result.operations,
        "Inserir gráfico editável com dados vinculados",
      );
      delete task.context.pending_chart;
      delete task.context.synthetic_consent;
      delete task.context.provided_dataset;
      return finish(
        synthetic
          ? "Gráfico inserido na prancheta escolhida com valores de exemplo e a indicação visível “Dados fictícios”."
          : "Gráfico inserido na prancheta escolhida com os dados enviados.",
      );
    }
    // Straightforward geometry requests use the real core without spending an LLM request.
    const candidates = Object.values(state.document.nodes).filter((n) =>
      scopedSelection().length
        ? scopedSelection().includes(n.id)
        : all || (target && n.artboard_id === target),
    );
    if (
      !generation &&
      roundRequested &&
      !otherEditRequested &&
      compatibleRoundClauses
    ) {
      const nodes = candidates.filter((n) =>
        ["rect", "image", "group"].includes(n.kind),
      );
      if (!nodes.length)
        return finish(
          "Não encontrei retângulos, imagens ou grupos no alvo escolhido. Selecione o objeto ou indique a prancheta para arredondar.",
          "waiting",
        );
      const number =
        /(?:raio|radius)\s*(?:de\s*)?(\d+(?:[.,]\d+)?)|arredond\w*\s*(?:em\s*)?(\d+(?:[.,]\d+)?)/.exec(
          message,
        );
      const radius = number
        ? Number((number[1] ?? number[2]).replace(",", "."))
        : 32;
      const operations: Operation[] = nodes.map((node) => ({
        op: "node.update",
        id: node.id,
        patch: {
          style: {
            corner_radii: { tl: radius, tr: radius, br: radius, bl: radius },
          },
        },
      }));
      if (explicitOpacity !== undefined) {
        const ids = new Set(candidates.map((n) => n.id));
        const roots = candidates.filter((node) => {
          let parent = node.parent_id;
          while (parent) {
            if (ids.has(parent)) return false;
            parent = state.document.nodes[parent]?.parent_id;
          }
          return true;
        });
        operations.push(
          ...roots.map(
            (node): Operation => ({
              op: "node.update",
              id: node.id,
              patch: { style: { opacity: explicitOpacity } },
            }),
          ),
        );
      }
      await commit(
        operations,
        `Arredondar ${nodes.length} objeto(s), raio ${radius}px${explicitOpacity !== undefined ? ` e opacidade ${Math.round(explicitOpacity * 100)}%` : ""}`,
      );
      return finish(
        receipts.some((r) => r.changed)
          ? `Cantos arredondados com raio de ${radius}px em ${nodes.length} objeto(s).${explicitOpacity !== undefined ? ` Opacidade ajustada para ${Math.round(explicitOpacity * 100)}%.` : ""}`
          : "Os objetos já tinham esses valores; o documento não precisou mudar.",
      );
    }
    if (
      !generation &&
      /foto|imagem/.test(message) &&
      /(?:fundo|por\s+tra[zs]|slide\s+todo|pagina\s+toda|prancheta\s+toda)/.test(
        message,
      ) &&
      target &&
      !roundRequested &&
      clauses.length === 1 &&
      !/\b(?:cor|cores|texto|titulo|gire|rotacione|remova|grafico)\b/.test(
        message,
      )
    ) {
      const image = candidates.find((node) => node.kind === "image");
      if (image?.kind === "image") {
        const board = state.document.artboards.find((b) => b.id === target)!;
        const value =
          explicitOpacity ??
          (/esmaec|suave|apagada/.test(message)
            ? 0.3
            : (image.style?.opacity ?? 1));
        await commit(
          [
            {
              op: "node.update",
              id: image.id,
              patch: {
                parent_id: null,
                frame: { x: 0, y: 0, w: board.frame.w, h: board.frame.h },
                z_index: -10000,
                rotation: 0,
                image: { ...image.image, fit: "cover" },
                style: {
                  opacity: value,
                  corner_radii: { tl: 0, tr: 0, br: 0, bl: 0 },
                },
              },
            },
          ],
          "Usar a imagem como fundo da prancheta",
        );
        return finish(
          receipts.some((r) => r.changed)
            ? `A imagem agora cobre toda a prancheta, atrás dos outros objetos, com opacidade de ${Math.round(value * 100)}%.`
            : "A imagem já está configurada dessa forma; o documento não mudou.",
        );
      }
    }
    if (
      !generation &&
      explicitOpacity !== undefined &&
      candidates.length &&
      !otherEditRequested &&
      !roundRequested &&
      clauses.length === 1
    ) {
      const value = explicitOpacity;
      const ids = new Set(candidates.map((n) => n.id));
      const roots = candidates.filter((node) => {
        let parent = node.parent_id;
        while (parent) {
          if (ids.has(parent)) return false;
          parent = state.document.nodes[parent]?.parent_id;
        }
        return true;
      });
      await commit(
        roots.map((node) => ({
          op: "node.update",
          id: node.id,
          patch: { style: { opacity: value } },
        })),
        `Ajustar opacidade de ${roots.length} objeto(s)`,
      );
      return finish(
        receipts.some((r) => r.changed)
          ? `Opacidade ajustada para ${Math.round(value * 100)}%.`
          : "Os objetos já tinham essa opacidade; o documento não mudou.",
      );
    }
    if (generation) {
      if (creation) {
        const countMatch = /(\d{1,2})\s*(?:slides?|paginas?|pranchetas?)/.exec(
            message,
          ),
          count = countMatch
            ? Number(countMatch[1])
            : /carrossel/.test(message)
              ? 5
              : 1;
        if (count < 1 || count > 12)
          throw new DesignError(
            422,
            "DESIGN_PAGE_LIMIT",
            "Crie de 1 a 12 pranchetas por pedido para acompanhar cada etapa.",
          );
        // The requested artifact sets the default, not a format mentioned later
        // in the content brief (e.g. a deck explaining Instagram posts).
        const format = /\b(deck|apresentacao|slides?|post|arte|carrossel|instagram|story|stories|reels)\b/.exec(message)?.[1],
          portrait = /^(?:story|stories|reels)$/.test(format ?? "") || /\b(?:formato|orientacao)\s+vertical\b/.test(message),
          square = /^(?:post|carrossel|instagram)$/.test(format ?? "") || /\b(?:formato\s+)?quadrad[oa]\b/.test(message);
        task.context.generation_pending = true;
        task.context.generation_artboard_ids = [];
        task.context.generation_plan = {
          request_id: input.message_id,
          count,
          width: square || portrait ? 1080 : 1440,
          height: portrait ? 1920 : square ? 1080 : 900,
          title: input.message
            .replace(/^(?:crie|gere|monte|faca)\s*/i, "")
            .slice(0, 100),
        };
        // Persist the plan before the first page. A disconnected turn can resume missing indexes.
        await setTask();
      }
      const plan = task.context.generation_plan;
      if (plan) {
        for (const board of state.document.artboards)
          if (
            board.metadata?.generation_request_id === plan.request_id &&
            board.metadata?.generation_task_id === task.id
          )
            createdBoards.add(board.id);
        const blank =
          state.document.artboards.length === 1 &&
          !Object.keys(state.document.nodes).length &&
          !state.document.artboards[0].locked
            ? state.document.artboards[0]
            : undefined;
        for (let i = 0; i < plan.count; i++) {
          if (
            state.document.artboards.some(
              (board) =>
                board.metadata?.generation_request_id === plan.request_id &&
                board.metadata?.generation_task_id === task.id &&
                board.metadata?.generation_index === i,
            )
          )
            continue;
          const operations = initialArtboardOperations(
            state.document,
            i,
            plan.count,
            plan.width,
            plan.height,
            i === 0 ? plan.title : "",
            i === 0 ? blank : undefined,
            { request_id: plan.request_id, task_id: task.id },
          );
          await commit(operations, `Criar prancheta ${i + 1} de ${plan.count}`);
        }
      }
      target = undefined; // Refinement includes every page created by this task, including resumed pages.
    }
    await setTask();
    const allowedBoards = () =>
      generation
        ? [...createdBoards]
        : target && !all
          ? [target]
          : state.document.artboards.map((b) => b.id);
    const validateToolOperations = (
      operations: Record<string, unknown>[],
    ): Operation[] => {
      const boards = new Set(allowedBoards());
      for (const op of operations) {
        if (!knownOps.has(String(op.op)))
          throw new DesignError(
            422,
            "DESIGN_TOOL_DENIED",
            "Use as ferramentas de gráficos e imagens para registrar dados e recursos.",
          );
        if (op.op === "artboard.add") {
          if (!creation || createdBoards.size)
            throw new DesignError(
              422,
              "DESIGN_TOOL_SCOPE",
              "As pranchetas solicitadas já foram criadas; refine os objetos existentes.",
            );
          const board = op.artboard as Artboard;
          if (board?.id) boards.add(board.id);
        }
        const node = (op.node ??
          (typeof op.id === "string"
            ? state.document.nodes[op.id]
            : undefined)) as Node | undefined;
        const boardId =
          node?.artboard_id ?? (op.artboard as Artboard | undefined)?.id;
        if (boardId && !boards.has(boardId))
          throw new DesignError(
            422,
            "DESIGN_TOOL_SCOPE",
            "A operação tenta alterar uma prancheta fora do pedido.",
          );
        if (
          node &&
          state.document.nodes[node.id] &&
          !boards.has(state.document.nodes[node.id].artboard_id)
        )
          throw new DesignError(
            422,
            "DESIGN_TOOL_SCOPE",
            "A operação tenta mover um objeto de outra prancheta para dentro do alvo.",
          );
        if (
          scopedSelection().length &&
          !all &&
          node &&
          state.document.nodes[node.id] &&
          !scopedSelection().includes(node.id)
        )
          throw new DesignError(
            422,
            "DESIGN_TOOL_SCOPE",
            "A operação tenta alterar um objeto fora da seleção.",
          );
        const patch = op.patch as Record<string, unknown> | undefined;
        if (patch?.artboard_id && !boards.has(String(patch.artboard_id)))
          throw new DesignError(
            422,
            "DESIGN_TOOL_SCOPE",
            "A operação move um objeto para fora do alvo.",
          );
        if (op.op === "artboard.replace") {
          const board = op.artboard as Artboard,
            existing = state.document.artboards.find((b) => b.id === board.id);
          if (existing)
            for (const key of [
              "generation_request_id",
              "generation_task_id",
              "generation_index",
            ])
              if (existing.metadata?.[key] !== undefined)
                board.metadata = {
                  ...board.metadata,
                  [key]: existing.metadata[key],
                };
        }
      }
      return operations as Operation[];
    };
    const configuredCalls = process.env.DESIGN_AGENT_MAX_MODEL_CALLS_PER_TURN;
    const maxModelCalls =
      configuredCalls === undefined ? 4 : Number(configuredCalls);
    if (
      !Number.isInteger(maxModelCalls) ||
      maxModelCalls < 1 ||
      maxModelCalls > 4
    )
      throw new DesignError(
        503,
        "DESIGN_AI_CONFIG",
        "O limite de respostas da IA deve estar entre 1 e 4.",
      );
    const conversation: ChatMessage[] = [
      {
        role: "system",
        content: `${SYSTEM_PROMPT}\nO limite configurado neste turno é ${maxModelCalls} resposta(s). Priorize uma operação completa dentro desse orçamento.`,
      },
      ...(turn.history ?? []).flatMap((item): ChatMessage[] => [
        { role: "user", content: item.message },
        { role: "assistant", content: item.reply },
      ]),
      {
        role: "user",
        content: JSON.stringify({
          request: input.message,
          brief: task.context.brief,
          selection_ids: scopedSelection(),
          target_artboard_id: target,
          allowed_artboard_ids: allowedBoards(),
          pending_chart: task.context.pending_chart,
          synthetic_consent: task.context.synthetic_consent,
          document: sceneBrief(state.document, generation ? undefined : target),
          already_committed: receipts.map((r) => ({
            version: r.version,
            changed: r.changed,
          })),
          creation_starter: generation,
        }),
      },
    ];
    let searched = new Set<number>(),
      repair = false;
    for (let step = 0; step < maxModelCalls; step++) {
      cancelled(signal);
      emit("activity", {
        phase: "thinking",
        label: step
          ? "Preparando a próxima etapa"
          : "Preparando ferramentas para o pedido",
      });
      const raw = await deps.model(
        conversation,
        generation ? "generation" : "chat",
        signal,
      );
      const parsed = responseSchema.safeParse(raw);
      if (!parsed.success)
        throw new DesignError(
          422,
          "DESIGN_TOOL_RESPONSE",
          "A resposta não corresponde às ferramentas disponíveis. Nenhum comando incompleto foi aplicado.",
        );
      const answer = parsed.data;
      conversation.push({ role: "assistant", content: JSON.stringify(answer) });
      const results: unknown[] = [];
      for (const tool of answer.tools) {
        cancelled(signal);
        try {
          if (tool.name === "apply_operations")
            results.push({
              tool: tool.name,
              ...(await commit(
                validateToolOperations(tool.operations),
                tool.summary,
              )),
            });
          else if (tool.name === "inspect_scene")
            results.push({
              tool: tool.name,
              document: sceneBrief(state.document, target),
            });
          else if (tool.name === "create_artboards") {
            if (!creation || createdBoards.size)
              throw new DesignError(
                422,
                "DESIGN_TOOL_SCOPE",
                "As pranchetas solicitadas já foram criadas; refine-as sem duplicar páginas.",
              );
            for (let i = 0; i < tool.count; i++)
              await commit(
                initialArtboardOperations(
                  state.document,
                  i,
                  tool.count,
                  tool.width,
                  tool.height,
                  tool.title,
                ),
                `Criar prancheta ${i + 1} de ${tool.count}`,
              );
            results.push({
              tool: tool.name,
              document: sceneBrief(state.document),
            });
          } else if (tool.name === "compose_chart") {
            if (!allowedBoards().includes(tool.artboard_id))
              throw new DesignError(
                422,
                "DESIGN_TOOL_SCOPE",
                "O gráfico está fora da prancheta escolhida.",
              );
            let dataset = tool.dataset_id
              ? state.document.datasets[tool.dataset_id]
              : undefined;
            if (!dataset) {
              const consent =
                task.context.synthetic_consent?.artboard_id ===
                  tool.artboard_id ||
                (creation &&
                  createdBoards.has(tool.artboard_id) &&
                  /invent[ae]|fictici|simulad|apenas\s+(?:para\s+)?exempl/.test(
                    message,
                  ));
              if (tool.synthetic && !consent)
                throw new DesignError(
                  422,
                  "DESIGN_SYNTHETIC_CONSENT",
                  "Peça autorização para usar valores fictícios neste gráfico.",
                );
              if (
                !tool.synthetic &&
                JSON.stringify(tool.data) !==
                  JSON.stringify(task.context.provided_dataset)
              )
                throw new DesignError(
                  422,
                  "DESIGN_DATA_REQUIRED",
                  "Utilize o JSON fornecido pelo usuário ou um dataset existente.",
                );
              if (tool.data === undefined)
                throw new DesignError(
                  422,
                  "DESIGN_DATA_REQUIRED",
                  "Envie os dados do gráfico.",
                );
              dataset = {
                id: `dataset:${randomUUID()}`,
                data: tool.data as Dataset["data"],
                provenance: {
                  kind: tool.synthetic ? "synthetic" : "provided",
                  label: tool.synthetic
                    ? "Valores de demonstração, sem dados reais."
                    : "Dados fornecidos no chat.",
                  source_message_id: input.message_id,
                },
              };
            }
            const board = state.document.artboards.find(
              (b) => b.id === tool.artboard_id,
            )!;
            const result = await deps.core(
              {
                action: "chart",
                document: state.document,
                artboard_id: board.id,
                chart_type: tool.chart_type,
                dataset,
                frame: tool.frame ?? {
                  x: board.frame.w * 0.08,
                  y: board.frame.h * 0.25,
                  w: board.frame.w * 0.84,
                  h: board.frame.h * 0.63,
                },
                title: tool.title,
                group_id: tool.group_id,
              },
              signal,
            );
            if (!result.operations?.length)
              throw new DesignError(
                422,
                "DESIGN_CHART_EMPTY",
                "O gráfico não produziu operações.",
              );
            results.push({
              tool: tool.name,
              ...(await commit(result.operations, "Compor gráfico editável")),
            });
            delete task.context.synthetic_consent;
            await setTask();
          } else if (tool.name === "search_images") {
            if (!deps.media)
              throw new DesignError(
                503,
                "DESIGN_MEDIA_UNAVAILABLE",
                "A biblioteca de imagens não está disponível.",
              );
            emit("activity", {
              phase: "searching",
              label: `Buscando imagens: ${tool.query}`,
            });
            const result = await deps.media(
              "GET",
              `/api/v1/media/pexels/search?q=${encodeURIComponent(tool.query)}&orientation=${tool.orientation}&per_page=8`,
            );
            searched = new Set(
              (result.photos ?? []).map((p: any) => Number(p.id)),
            );
            results.push({ tool: tool.name, ...result });
          } else if (tool.name === "place_pexels_image") {
            if (!deps.media || !searched.has(tool.photo_id))
              throw new DesignError(
                422,
                "DESIGN_PHOTO_REQUIRED",
                "Busque a foto antes de importá-la.",
              );
            if (!allowedBoards().includes(tool.artboard_id))
              throw new DesignError(
                422,
                "DESIGN_TOOL_SCOPE",
                "A imagem está fora da prancheta escolhida.",
              );
            const asset = await deps.media(
              "POST",
              "/api/v1/media/pexels/import",
              { photoId: tool.photo_id },
            );
            const id = `image:${randomUUID()}`;
            const media_type = /\.png$/i.test(asset.storage_key)
              ? "image/png"
              : /\.webp$/i.test(asset.storage_key)
                ? "image/webp"
                : "image/jpeg";
            results.push({
              tool: tool.name,
              ...(await commit(
                [
                  {
                    op: "asset.put",
                    asset: {
                      id: asset.asset_id,
                      kind: "image",
                      uri: `/api/v1/media/assets/${asset.asset_id}`,
                      media_type,
                      metadata: {
                        source: "pexels",
                        photographer: asset.photographer ?? "",
                        photographer_url: asset.photographer_url ?? "",
                        source_url: asset.source_url ?? "",
                        alt: asset.alt_text ?? "",
                      },
                    },
                  },
                  {
                    op: "node.add",
                    node: {
                      id,
                      kind: "image",
                      artboard_id: tool.artboard_id,
                      frame: tool.frame,
                      z_index: tool.behind ? -10000 : 100,
                      image: { asset_id: asset.asset_id, fit: "cover" },
                      style: { opacity: tool.opacity },
                    },
                  },
                ],
                "Inserir imagem do Pexels",
              )),
            });
          }
        } catch (error) {
          if (
            error instanceof DesignError &&
            [409, 499, 503, 504].includes(error.status)
          )
            throw error;
          const result = {
            tool: tool.name,
            ok: false,
            code:
              error instanceof DesignError ? error.code : "DESIGN_TOOL_INVALID",
            message:
              error instanceof Error ? error.message : "Ferramenta inválida",
          };
          results.push(result);
          emit("activity", {
            phase: "rejected",
            label: "Uma operação foi recusada e não foi aplicada.",
            code: result.code,
          });
        }
      }
      conversation.push({
        role: "user",
        content: JSON.stringify({
          tool_results: results,
          current_version: state.document.version,
          notice:
            "Só confirme ações com changed:true. Corrija ferramentas recusadas ou explique a limitação. Não repita operações já confirmadas.",
        }),
      });
      const failures = results.some((r: any) => r.ok === false);
      const changed = receipts.some((r) => r.changed);
      if (answer.done && !failures && (!expectedMutation || changed)) {
        if (generation) {
          task.context.generation_pending = false;
          delete task.context.generation_artboard_ids;
          delete task.context.generation_plan;
        }
        const noChange = "O documento não foi alterado.";
        const completionClaim =
          /\b(?:atualizei|alterei|salvei|criei|ajustei|adicionei|inseri|troquei|removi|apliquei|arredondei|feito|pronto|concluid[oa])\b|\b(?:foi|foram|esta|estao)\b.{0,60}\b(?:alterad[oa]s?|salv[oa]s?|criad[oa]s?|atualizad[oa]s?|ajustad[oa]s?)\b/.test(
            normalize(answer.reply),
          );
        const summary = changed
          ? `Alterações confirmadas em ${new Set(receipts.flatMap((r) => r.changed_artboards)).size || new Set(receipts.flatMap((r) => r.changed_nodes)).size} alvo(s), versão ${state.document.version}.`
          : completionClaim
            ? `${noChange} Nenhuma ferramenta confirmou a execução desse pedido.`
            : `${noChange}${answer.reply ? `\n\n${answer.reply}` : ""}`;
        // The completion claim comes from receipts, not the model's unverified prose.
        return finish(summary);
      }
      if (answer.done && receipts.length && !changed && !failures)
        return finish(
          "Os comandos foram validados, mas os objetos já tinham esses valores. O documento não mudou.",
        );
      if (answer.done && expectedMutation && !changed && !repair) {
        repair = true;
        conversation.push({
          role: "user",
          content:
            "O usuário pediu execução, mas nenhuma alteração foi confirmada. Use as ferramentas agora ou explique exatamente o impedimento; não prometa que já fez.",
        });
        continue;
      }
      if (answer.done && !changed && repair)
        return finish(
          "Nenhuma alteração foi aplicada. O modelo não produziu uma operação válida para este pedido. Selecione o objeto e descreva a propriedade que deseja alterar.",
          "waiting",
        );
    }
    return finish(
      receipts.some((r) => r.changed)
        ? `As etapas confirmadas foram salvas na versão ${state.document.version}. O pedido atingiu o limite de etapas deste turno; envie “continue” para concluir o restante.`
        : "Nenhuma alteração foi aplicada. O pedido ficou preservado para continuarmos.",
      "waiting",
    );
  } catch (error) {
    const code =
      error instanceof DesignError ? error.code : "DESIGN_AGENT_FAILED";
    const reply =
      error instanceof DesignError
        ? error.message
        : "Não foi possível concluir o pedido. O briefing e as alterações confirmadas foram preservados.";
    task.status = signal?.aborted ? "interrupted" : "failed";
    emit("error", {
      code,
      message: reply,
      committed_versions: receipts
        .filter((r) => r.changed)
        .map((r) => r.version),
    });
    emit("task", task);
    return { status: task.status, reply, receipts, error_code: code };
  }
}

const SYSTEM_PROMPT = `Você é o agente executor do OutDeck Design Studio. Use chamadas nativas de função (tool_calls) para agir. Para conversar, responda texto natural. Não escreva chamadas de ferramenta em prosa ou dentro de um envelope JSON.
Você pode conversar e executar no mesmo fluxo. Pedido para criar/editar exige ferramenta real. Não peça objetivo, público ou estilo quando o usuário quer apenas testar: use padrões e execute. Nunca diga "salvo", "alterado" ou "criado" antes de receber changed:true. Não exponha raciocínio interno.
Fatos do produto: o documento nativo reúne pranchetas e objetos editáveis para apresentações e peças gráficas; há exportação PDF, PNG, JPEG e PPTX híbrido. Não há coedição simultânea entre pessoas nem fluxo de aprovação implementado. Não anuncie esses recursos como existentes. Em dúvidas sobre outras capacidades, use apenas o contrato e as ferramentas disponíveis.
Ferramentas (nomes e propriedades exatas):
- apply_operations {summary,operations:[Operation]}: lote atômico de até 300 operações do contrato outdeck.design/1. Operações: document.title {title}, artboard.add/replace {artboard}, node.add/replace {node}, node.update {id,patch}, node.remove {id,cascade?}. O servidor escolhe ator, versão, escopo e permissões. Não defina locked/user_edited. Não apague conteúdo fora do pedido. Nenhum asset.put/font.put/dataset.put por esta ferramenta.
- create_artboards {count:1..12,width,height,title}: cria páginas editáveis, uma por etapa. Se creation_starter=true, as pranchetas já existem: refine-as sem criar duplicatas.
- compose_chart {artboard_id,chart_type:bar|line|pie,title,frame?:{x,y,w,h},dataset_id? OU data:{categories,series:[{name,values}]},synthetic:false,group_id?}. Dados inventados exigem consentimento explícito neste alvo. Fictícios recebem rótulo visível. Dados fornecidos precisam coincidir com o JSON do usuário. Use dataset_id para dados já registrados.
- search_images {query,orientation:landscape|portrait|square}: retorna fotos do Pexels.
- place_pexels_image {photo_id,artboard_id,frame:{x,y,w,h},opacity:0..1,behind:boolean}: apenas IDs retornados pela busca do turno. Não invente URL.
- inspect_scene {}: recarrega estrutura atual.
Contrato geométrico: unidades px lógicos a 96dpi. Frame de node é local ao grupo pai ou à prancheta. Artboards têm x/y no mundo. Nós: id,artboard_id,parent_id opcional,name,kind,frame{x,y,w,h},rotation,z_index,visible,style,metadata.
kind rect/ellipse: style.fills=[{type:solid,color:[r,g,b,a]}],corner_radii={tl,tr,br,bl}; cores 0..1. Gradiente {type:linear_gradient,from:[x,y],to:[x,y],stops:[{offset,color}]}. style.opacity 0..1; blend_mode normal|multiply|screen|overlay|darken|lighten|difference|exclusion; stroke {paint,width,align:inside|center|outside,dash,cap,join}; effects [{type:blur,radius}|{type:shadow,color,blur,offset_x,offset_y}|{type:blend_if,channel:luminance|r|g|b,source:[0,0,1,1],backdrop:[0,0,1,1]}].
kind text: text {runs:[{text,font_id,font_size,fill?:Paint,letter_spacing?}],align:left|center|right,vertical_align:top|middle|bottom,line_height:1.2,wrap:true,overflow:clip|visible}. Use fonte existente. kind group: clip_content:boolean. kind image: image {asset_id,fit:cover|contain|stretch,crop?:{x,y,w,h},treatment:original|grayscale}. O crop usa frações normalizadas da imagem original, não px: {x:0,y:0,w:1,h:1} representa a imagem inteira; mantenha x,y>=0, w,h>0 e x+w,y+h<=1. kind path: path {commands:[{op:move,x,y},{op:line,x,y},{op:cubic,x1,y1,x2,y2,x,y},{op:quadratic,x1,y1,x,y},{op:close}],fill_rule:nonzero|evenodd}.
Ao trocar só o conteúdo de um texto existente, node.update com patch.text.runs=[{text:"novo conteúdo"}] preserva sua tipografia. Novos objetos de texto exigem font_id e font_size completos.
Use lotes completos por prancheta para que o usuário veja o progresso real. Espere o resultado de buscas e inspeções antes de depender dele. Pranchetas já criadas no contexto são reais: refine seus objetos em vez de criá-las novamente. Respeite o orçamento de respostas configurado neste turno, seleção e prancheta-alvo. Conteúdo bloqueado é intocável; conteúdo editado manualmente só muda com alvo explícito. Não simule funcionalidades que o contrato não suporta.`;
