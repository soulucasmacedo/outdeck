import { createHash, randomUUID } from "node:crypto";
import type { OutdeckPrincipal } from "../auth.js";
import { getClient, query } from "../db/index.js";
import { requireDesignOwner } from "./design-documents.js";
import { DesignError } from "./design-core.js";
import {referenceAiStatus} from './reference-model.js';
import {selectConversationHistory} from './design-conversation.js';
import {MAX_DESIGN_MESSAGE_CHARACTERS} from '@outdeck/design-model';
import {publicEditTask,evaluateEditContract} from './design-edit-contract.js';
import type {
  AgentContext,
  AgentInput,
  AgentOutcome,
  AgentTask,
} from "./design-agent.js";

export interface StoredTurn {
  task: AgentTask;
  replay?: {
    reply: string;
    status: string;
    error_code?: string;
    receipts: unknown[];
  };
  history: Array<{ message: string; reply: string }>;
}
const context = (value: unknown): AgentContext =>
  value && typeof value === "object" ? (value as AgentContext) : {};
export async function beginDesignAgentTurn(
  designId: string,
  principal: OutdeckPrincipal,
  input: AgentInput,
): Promise<StoredTurn> {
  if(input.message.length>MAX_DESIGN_MESSAGE_CHARACTERS)throw new DesignError(413,'DESIGN_MESSAGE_LIMIT',`A mensagem excede ${MAX_DESIGN_MESSAGE_CHARACTERS.toLocaleString('pt-BR')} caracteres. Seu texto não foi recortado.`);
  const client = await getClient();
  const requestHash = createHash("sha256")
    .update(JSON.stringify({ designId, actorId: principal.id, ...input }))
    .digest("hex");
  try {
    await client.query("BEGIN");
    await requireDesignOwner(client, designId, principal);
    const prior = await client.query(
      "SELECT m.*,t.context,t.status AS task_status FROM design_agent_messages m JOIN design_agent_tasks t ON t.id=m.task_id WHERE m.id=$1",
      [input.message_id],
    );
    if (prior.rowCount) {
      const row = prior.rows[0];
      if (
        row.design_id !== designId ||
        row.actor_id !== principal.id ||
        row.request_hash !== requestHash
      )
        throw new DesignError(
          409,
          "DESIGN_MESSAGE_CONFLICT",
          "Este identificador pertence a outro pedido.",
        );
      if (
        row.status === "running" &&
        Date.now() - new Date(row.updated_at).getTime() < 10 * 60_000
      )
        throw new DesignError(
          409,
          "DESIGN_AGENT_RUNNING",
          "Este pedido ainda está em execução. Acompanhe o documento ou aguarde a conclusão.",
        );
      if (row.status === "running") {
        await client.query(
          "UPDATE design_agent_messages SET status='interrupted',error_code='DESIGN_AGENT_INTERRUPTED',updated_at=now() WHERE id=$1",
          [input.message_id],
        );
        await client.query(
          "UPDATE design_agent_tasks SET status='interrupted',updated_at=now() WHERE id=$1",
          [row.task_id],
        );
      }
      await client.query("COMMIT");
      return {
        task: {
          id: row.task_id,
          status: row.status === "running" ? "interrupted" : row.task_status,
          context: context(row.context),
        },
        replay: {
          reply:
            row.reply ||
            "O pedido anterior foi interrompido. As alterações confirmadas foram preservadas; envie uma nova mensagem para continuar.",
          status: row.status === "running" ? "interrupted" : row.status==='partial'?'waiting':row.status,
          error_code: row.error_code,
          receipts: row.receipts,
        },
        history: [],
      };
    }
    // Recover leases left behind by a terminated process without replaying committed tools.
    await client.query(
      "UPDATE design_agent_tasks SET status='interrupted',updated_at=now() WHERE id IN (SELECT task_id FROM design_agent_messages WHERE design_id=$1 AND status='running' AND updated_at<now()-interval '10 minutes')",
      [designId],
    );
    await client.query(
      "UPDATE design_agent_messages SET status='interrupted',error_code='DESIGN_AGENT_INTERRUPTED',updated_at=now() WHERE design_id=$1 AND status='running' AND updated_at<now()-interval '10 minutes'",
      [designId],
    );
    const running = await client.query(
      "SELECT id FROM design_agent_messages WHERE design_id=$1 AND status='running'",
      [designId],
    );
    if (running.rowCount)
      throw new DesignError(
        409,
        "DESIGN_AGENT_RUNNING",
        "Há outro pedido sendo executado neste documento.",
      );
    for(const imageId of input.attachment_ids??[]){
      const image=await client.query('SELECT 1 FROM design_briefing_images WHERE id=$1 AND design_id=$2 AND actor_id=$3',[imageId,designId,principal.id]);
      if(!image.rowCount)throw new DesignError(404,'DESIGN_REFERENCE_MISSING','Esta imagem não pertence à sua conversa neste projeto.');
    }
    const found = await client.query(
      `SELECT * FROM design_agent_tasks WHERE design_id=$1 AND actor_id=$2 ${input.task_id ? "AND id=$3" : ""} ORDER BY updated_at DESC LIMIT 1`,
      input.task_id
        ? [designId, principal.id, input.task_id]
        : [designId, principal.id],
    );
    if (input.task_id && !found.rowCount)
      throw new DesignError(
        404,
        "DESIGN_TASK_NOT_FOUND",
        "Essa tarefa não pertence a este documento e usuário.",
      );
    const row = found.rows[0];
    const task: AgentTask = {
      id: row?.id ?? randomUUID(),
      status: "running",
      context: context(row?.context),
    };
    if (row)
      await client.query(
        "UPDATE design_agent_tasks SET status='running',updated_at=now() WHERE id=$1",
        [task.id],
      );
    else
      await client.query(
        "INSERT INTO design_agent_tasks(id,design_id,actor_id,status,context) VALUES($1,$2,$3,'running',$4)",
        [task.id, designId, principal.id, JSON.stringify(task.context)],
      );
    const history = await client.query(
      "SELECT message,reply FROM design_agent_messages WHERE task_id=$1 ORDER BY created_at DESC,id DESC LIMIT 40",
      [task.id],
    );
    await client.query(
      "INSERT INTO design_agent_messages(id,task_id,design_id,actor_id,request_hash,message,status,attachment_ids) VALUES($1,$2,$3,$4,$5,$6,'running',$7)",
      [
        input.message_id,
        task.id,
        designId,
        principal.id,
        requestHash,
        input.message,
        JSON.stringify(input.attachment_ids??[]),
      ],
    );
    await client.query("COMMIT");
    return { task, history: selectConversationHistory(history.rows) };
  } catch (error) {
    await client.query("ROLLBACK");
    throw error;
  } finally {
    client.release();
  }
}

export async function checkpointDesignAgent(
  messageId: string,
  task: AgentTask,
  receipts: unknown[],
): Promise<void> {
  const client = await getClient();
  try {
    await client.query("BEGIN");
    await client.query(
      "UPDATE design_agent_tasks SET context=$2,status='running',updated_at=now() WHERE id=$1",
      [task.id, JSON.stringify(task.context)],
    );
    await client.query(
      "UPDATE design_agent_messages SET receipts=$2,updated_at=now() WHERE id=$1",
      [messageId, JSON.stringify(receipts)],
    );
    await client.query("COMMIT");
  } catch (error) {
    await client.query("ROLLBACK");
    throw error;
  } finally {
    client.release();
  }
}

/** Keep a long-running turn's lease alive without reviving a completed turn. */
export async function renewDesignAgentTurn(messageId: string): Promise<boolean> {
  const result = await query("UPDATE design_agent_messages SET updated_at=now() WHERE id=$1 AND status='running'", [messageId]);
  return Boolean(result.rowCount);
}

export async function finishDesignAgentTurn(
  messageId: string,
  task: AgentTask,
  outcome: AgentOutcome,
): Promise<void> {
  const client = await getClient();
  try {
    await client.query("BEGIN");
    if(outcome.status==='completed'&&outcome.edit_contract_id&&task.context.edit_contract?.id===outcome.edit_contract_id){
      const current=await client.query('SELECT d.document FROM design_documents d JOIN design_agent_tasks t ON t.design_id=d.id WHERE t.id=$1 FOR UPDATE OF d',[task.id]);
      if(!current.rowCount||!evaluateEditContract(task.context.edit_contract,current.rows[0].document).complete)throw new DesignError(409,'DESIGN_EDIT_INCOMPLETE','As capturas não comprovam a edição atual de todas as páginas.');
    }
    await client.query(
      "UPDATE design_agent_tasks SET context=$2,status=$3,updated_at=now() WHERE id=$1",
      [task.id, JSON.stringify(task.context), outcome.status],
    );
    await client.query(
      "UPDATE design_agent_messages SET reply=$2,status=$3,error_code=$4,receipts=$5,updated_at=now() WHERE id=$1",
      [
        messageId,
        outcome.reply,
        outcome.status === "waiting" ? (outcome.edit_contract_id&&task.context.edit_contract?.id===outcome.edit_contract_id&&task.context.edit_contract.status!=='verified'?'partial':outcome.error_code ? "failed" : "completed") : outcome.status,
        outcome.error_code ?? null,
        JSON.stringify(outcome.receipts),
      ],
    );
    await client.query("COMMIT");
  } catch (error) {
    await client.query("ROLLBACK");
    throw error;
  } finally {
    client.release();
  }
}

export async function listDesignAgentTasks(
  designId: string,
  principal: OutdeckPrincipal,
) {
  const client = await getClient();
  try {
    await requireDesignOwner(client, designId, principal, false);
  } finally {
    client.release();
  }
  const result = await query(
    "SELECT id,status,context,updated_at FROM design_agent_tasks WHERE design_id=$1 AND actor_id=$2 ORDER BY updated_at DESC LIMIT 10",
    [designId, principal.id],
  );
  const messages = await query(
    "SELECT id,task_id,message,reply,status,error_code,receipts,created_at,attachment_ids FROM design_agent_messages WHERE design_id=$1 AND actor_id=$2 ORDER BY created_at DESC LIMIT 40",
    [designId, principal.id],
  );
  const images=await query('SELECT id,name,mime,octet_length(data) AS size FROM design_briefing_images WHERE design_id=$1 AND actor_id=$2 ORDER BY created_at DESC LIMIT 100',[designId,principal.id]);
  return { tasks: result.rows.map(publicEditTask), messages: messages.rows.reverse(),attachments:images.rows,vision:referenceAiStatus() };
}
