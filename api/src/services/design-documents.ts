import { createHash, randomUUID } from "node:crypto";
import type {
  DesignDocument,
  Operation,
  ApplyReceipt,
} from "@outdeck/design-model";
import type { PoolClient } from "pg";
import type { OutdeckPrincipal } from "../auth.js";
import { getClient, query } from "../db/index.js";
import { designCore, DesignError } from "./design-core.js";
import {planAutoLayout,DesignToolError} from '@outdeck/design-model';
import {componentSnapshotOperations,planComponentUpdates} from './design-styles.js';
import {planTextSizing} from './design-text-sizing.js';
import {assertEditCandidate,recordEditCommit,type DesignEditContract} from './design-edit-contract.js';

export interface DesignState {
  document: DesignDocument;
  canUndo: boolean;
  canRedo: boolean;
  receipt?: ApplyReceipt;
  replayed?: boolean;
}
export type DesignActor = "user" | "agent" | "system";
function stable(value: any): any {
  return Array.isArray(value)
    ? value.map(stable)
    : value && typeof value === "object"
      ? Object.fromEntries(
          Object.keys(value)
            .sort()
            .map((key) => [key, stable(value[key])]),
        )
      : value;
}
const hash = (value: unknown) =>
  createHash("sha256")
    .update(JSON.stringify(stable(value)))
    .digest("hex");

export async function requireDesignOwner(
  client: PoolClient,
  id: string,
  principal: OutdeckPrincipal,
  lock = true,
) {
  const result = await client.query(
    `SELECT d.*,COALESCE(p.user_id,d.owner_id) AS project_owner FROM design_documents d LEFT JOIN projects p ON p.id=d.project_id WHERE d.id=$1 ${lock ? "FOR UPDATE OF d" : ""}`,
    [id],
  );
  if (!result.rowCount)
    throw new DesignError(
      404,
      "DESIGN_NOT_FOUND",
      "Projeto de design não encontrado.",
    );
  const row = result.rows[0];
  if (
    principal.role === "viewer" ||
    (principal.kind !== "service" &&
      principal.role !== "admin" &&
      row.project_owner !== principal.id)
  )
    throw new DesignError(
      403,
      "DESIGN_FORBIDDEN",
      "Somente o responsável ou um administrador pode alterar este projeto.",
    );
  return row;
}

async function flags(client: PoolClient, id: string) {
  const result = await client.query(
    "SELECT EXISTS(SELECT 1 FROM design_history WHERE design_id=$1 AND state='applied') AS undo, EXISTS(SELECT 1 FROM design_history WHERE design_id=$1 AND state='undone') AS redo",
    [id],
  );
  return { canUndo: result.rows[0].undo, canRedo: result.rows[0].redo };
}

export async function readDesign(id: string): Promise<DesignState> {
  const client = await getClient();
  try {
    const row = await client.query(
      "SELECT document FROM design_documents WHERE id=$1",
      [id],
    );
    if (!row.rowCount)
      throw new DesignError(
        404,
        "DESIGN_NOT_FOUND",
        "Projeto de design não encontrado.",
      );
    return { document: row.rows[0].document, ...(await flags(client, id)) };
  } finally {
    client.release();
  }
}

export async function createDesign(
  principal: OutdeckPrincipal,
  title: string,
  projectId?: string,
  imported?: DesignDocument,
): Promise<DesignState> {
  if (principal.role === "viewer")
    throw new DesignError(
      403,
      "DESIGN_FORBIDDEN",
      "Seu acesso permite somente leitura.",
    );
  if (projectId) {
    const project = await query("SELECT user_id FROM projects WHERE id=$1", [
      projectId,
    ]);
    if (!project.rowCount)
      throw new DesignError(
        404,
        "PROJECT_NOT_FOUND",
        "Projeto não encontrado.",
      );
    if (
      principal.kind !== "service" &&
      principal.role !== "admin" &&
      project.rows[0].user_id !== principal.id
    )
      throw new DesignError(
        403,
        "DESIGN_FORBIDDEN",
        "Você não pode criar neste projeto.",
      );
  }
  const id = randomUUID();
  let document: DesignDocument;
  if (imported) {
    document = { ...imported, id, title: title || imported.title, version: 0 };
    await designCore({ action: "validate", document });
  } else {
    const result = await designCore({
      action: "create",
      id,
      title: title || "Novo design",
    });
    if (!result.document)
      throw new DesignError(
        502,
        "DESIGN_RUNTIME_OUTPUT",
        "O núcleo não criou um documento.",
      );
    document = result.document;
  }
  await query(
    "INSERT INTO design_documents(id,owner_id,project_id,document,version) VALUES($1,$2,$3,$4,$5)",
    [
      id,
      principal.id,
      projectId ?? null,
      JSON.stringify(document),
      document.version,
    ],
  );
  return { document, canUndo: false, canRedo: false };
}

/** CAS, core validation, history and receipt are committed together under one row lock. */
export async function mutateDesign(
  id: string,
  principal: OutdeckPrincipal,
  input: {
    operation_id: string;
    base_version: number;
    operations?: Operation[];
    summary?: string;
    actor?: DesignActor;
    task_id?: string;
    editable_node_ids?: string[];
    edit_contract?:DesignEditContract;
    history?: "undo" | "redo";
  },
  signal?: AbortSignal,
): Promise<DesignState> {
  const client = await getClient();
  const requestHash = hash({
    base_version: input.base_version,
    operations: input.operations,
    history: input.history,
    actor: input.actor ?? "user",
    task_id: input.task_id,
    editable_node_ids: input.editable_node_ids,
    edit_contract:input.edit_contract?{id:input.edit_contract.id,targets:input.edit_contract.targets.map(t=>t.artboard_id),preserve_text:input.edit_contract.preserve_text,baseline:hash(input.edit_contract.baseline)}:undefined,
  });
  try {
    await client.query("BEGIN");
    const row = await requireDesignOwner(client, id, principal);
    const prior = await client.query(
      "SELECT design_id,actor_id,request_hash,result FROM design_receipts WHERE operation_id=$1",
      [input.operation_id],
    );
    if (prior.rowCount) {
      const previous = prior.rows[0];
      if (
        previous.design_id !== id ||
        previous.actor_id !== principal.id ||
        previous.request_hash !== requestHash
      )
        throw new DesignError(
          409,
          "DESIGN_OPERATION_CONFLICT",
          "Este identificador já foi usado para outra operação.",
        );
      await client.query("COMMIT");
      return { ...previous.result, replayed: true };
    }
    if (row.version !== input.base_version)
      throw new DesignError(
        409,
        "DESIGN_VERSION_CONFLICT",
        "O documento mudou. Recarregue a versão atual antes de aplicar.",
      );
    let operations = input.operations ?? [],
      historyRow: any;
    if (input.history) {
      const state = input.history === "undo" ? "applied" : "undone";
      const order = input.history === "undo" ? "DESC" : "ASC";
      const history = await client.query(
        `SELECT * FROM design_history WHERE design_id=$1 AND state=$2 ORDER BY seq ${order} LIMIT 1 FOR UPDATE`,
        [id, state],
      );
      if (!history.rowCount)
        throw new DesignError(
          409,
          "DESIGN_HISTORY_EMPTY",
          "Não há alterações para essa ação.",
        );
      historyRow = history.rows[0];
      operations =
        input.history === "undo" ? historyRow.inverse : historyRow.operations;
    }
    let result = await designCore(
      {
        action: "apply",
        document: row.document,
        base_version: row.version,
        transaction_id: input.operation_id,
        actor: input.history ? "system" : (input.actor ?? "user"),
        operations,
        editable_node_ids: input.editable_node_ids ?? [],
      },
      signal,
    );
    if (!result.document || !result.receipt)
      throw new DesignError(
        502,
        "DESIGN_RUNTIME_OUTPUT",
        "O núcleo não confirmou a operação.",
      );
    if(!input.history){
      const derive=async(additional:Operation[])=>{
        if(!additional.length)return;
        operations=[...operations,...additional];
        if(operations.length>500)throw new DesignError(422,'DESIGN_TOOL_LIMIT','A edição e seus vínculos excedem 500 operações. Use menos instâncias ou grupos menores.');
        result=await designCore({action:'apply',document:row.document,base_version:row.version,transaction_id:input.operation_id,actor:input.actor??'user',operations,editable_node_ids:input.editable_node_ids??[]},signal);
        if(!result.document||!result.receipt)throw new DesignError(502,'DESIGN_RUNTIME_OUTPUT','O núcleo não confirmou a reorganização dos objetos.');
      };
      const layout=()=>{try{return planAutoLayout(result.document!);}catch(error){if(error instanceof DesignToolError)throw new DesignError(422,error.code,error.message);throw error;}};
      const settle=async()=>{for(let pass=0;pass<8;pass++){const sizing=await planTextSizing(result.document!,result.receipt!.changed_nodes);await derive(sizing);const positions=layout();await derive(positions);if(!sizing.length&&!positions.length)return;}throw new DesignError(422,'DESIGN_LAYOUT_CYCLE','A caixa de texto e o grupo não convergiram. Use largura fixa no texto ou no grupo.');};
      await settle();
      const allowed=input.actor==='agent'?[...new Set(operations.flatMap(op=>op.op==='node.add'||op.op==='node.replace'?[op.node.artboard_id]:op.op==='node.update'?[result.document!.nodes[op.id]?.artboard_id].filter(Boolean):[]))]:result.document!.artboards.map(b=>b.id);
      await derive(planComponentUpdates(result.document!,row.document,allowed,input.actor==='agent'?input.editable_node_ids??[]:undefined));
      await settle();
      await derive(componentSnapshotOperations(result.document!,row.document));
    }
    if(input.edit_contract){
      assertEditCandidate(input.edit_contract,row.document,result.document);
      if(input.actor!=='agent'||!input.task_id)throw new DesignError(422,'DESIGN_EDIT_TASK','O contrato precisa pertencer a uma tarefa do agente.');
      recordEditCommit(input.edit_contract,row.document,result.document,result.receipt);
      const saved=await client.query("UPDATE design_agent_tasks SET context=jsonb_set(context,'{edit_contract}',$3::jsonb,true),updated_at=now() WHERE id=$1 AND design_id=$2 AND actor_id=$4",[input.task_id,id,JSON.stringify(input.edit_contract),principal.id]);
      if(!saved.rowCount)throw new DesignError(403,'DESIGN_EDIT_TASK','O contrato não pertence à sua tarefa.');
    }
    if (signal?.aborted)
      throw new DesignError(
        499,
        "DESIGN_CANCELLED",
        "Pedido interrompido antes de salvar.",
      );
    if (result.receipt.changed) {
      await client.query(
        "UPDATE design_documents SET document=$2,version=$3,updated_at=now() WHERE id=$1",
        [id, JSON.stringify(result.document), result.document.version],
      );
      if (historyRow) {
        // Replay the normalized inverse returned by the core, including protection
        // flags. Replaying the original user JSON would lose user_edited on redo.
        const inverseColumn =
          input.history === "undo" ? "operations" : "inverse";
        await client.query(
          `UPDATE design_history SET state=$2,version=$3,${inverseColumn}=$4 WHERE seq=$1`,
          [
            historyRow.seq,
            input.history === "undo" ? "undone" : "applied",
            result.document.version,
            JSON.stringify(result.receipt.undo),
          ],
        );
      } else
        await client.query(
          "UPDATE design_history SET state='discarded' WHERE design_id=$1 AND state='undone'",
          [id],
        );
    }
    const response: DesignState = {
      document: result.document,
      receipt: result.receipt,
      ...(await flags(client, id)),
    };
    // Insert receipt before the history FK, including no-op requests for idempotence.
    await client.query(
      "INSERT INTO design_receipts(operation_id,design_id,actor_id,request_hash,result) VALUES($1,$2,$3,$4,$5)",
      [
        input.operation_id,
        id,
        principal.id,
        requestHash,
        JSON.stringify(response),
      ],
    );
    if (result.receipt.changed && !historyRow) {
      await client.query(
        "INSERT INTO design_history(operation_id,design_id,actor_id,actor_kind,task_id,summary,operations,inverse,version) VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9)",
        [
          input.operation_id,
          id,
          principal.id,
          input.actor ?? "user",
          input.task_id ?? null,
          (input.summary ?? "Editar design").slice(0, 200),
          JSON.stringify(operations),
          JSON.stringify(result.receipt.undo),
          result.document.version,
        ],
      );
      Object.assign(response, await flags(client, id));
      await client.query(
        "UPDATE design_receipts SET result=$2 WHERE operation_id=$1",
        [input.operation_id, JSON.stringify(response)],
      );
    }
    await client.query("COMMIT");
    return response;
  } catch (error) {
    await client.query("ROLLBACK");
    throw error;
  } finally {
    client.release();
  }
}

function hueOf(hex: unknown): number | undefined {
  if (typeof hex !== "string" || !/^#[0-9a-f]{6}$/i.test(hex)) return;
  const [r, g, b] = [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255);
  const max = Math.max(r, g, b), min = Math.min(r, g, b), d = max - min;
  if (d < 0.08) return;
  const h = max === r ? ((g - b) / d) % 6 : max === g ? (b - r) / d + 2 : (r - g) / d + 4;
  return Math.round(((h * 60) + 360) % 360);
}

/**
 * Art-direction records of the owner's most recent creations in other
 * documents (newest first, one per creation). Only compact descriptive data
 * leaves the database; artwork and copy are never read here.
 */
export async function recentOwnerDirections(ownerId: string, excludeDesignId: string, limit = 12) {
  const result = await query(
    `SELECT a.b->'metadata'->'direction_record' AS record,
            a.b->'metadata'->>'generation_request_id' AS request_id,
            a.b->'metadata'->'art_direction'->'palette' AS palette
       FROM (SELECT document, updated_at FROM design_documents
              WHERE owner_id=$1 AND id<>$2 ORDER BY updated_at DESC LIMIT 20) d
       CROSS JOIN LATERAL jsonb_array_elements(d.document->'artboards') WITH ORDINALITY AS a(b, ord)
      WHERE a.b->'metadata' ? 'direction_record' OR a.b->'metadata' ? 'art_direction'
      ORDER BY d.updated_at DESC, a.ord DESC
      LIMIT 120`,
    [ownerId, excludeDesignId],
  );
  const seen = new Set<string>(), records: Array<Record<string, unknown>> = [];
  for (const row of result.rows) {
    const record = row.record && typeof row.record === "object" ? row.record : undefined;
    const key = String(record?.id ?? row.request_id ?? "");
    if (!key || seen.has(key)) continue;
    seen.add(key);
    if (record) records.push(record);
    else if (row.palette?.paper) records.push({ id: key, backgrounds: [String(row.palette.paper).toUpperCase()], hue: hueOf(row.palette.accent) });
    if (records.length >= limit) break;
  }
  return records;
}
