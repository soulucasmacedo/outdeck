import { randomUUID } from 'node:crypto';
import type { FastifyInstance } from 'fastify';
import type { PoolClient } from 'pg';
import { Actor, applyCommands, Command, CommandError, Deck, deckFromSnapshot, renderRequest, snapshotFromDeck } from '@outdeck/deck-model';
import { getClient, query } from '../db/index.js';
import { processExportQueue } from './export-queue.js';

export class DocumentError extends Error {
  constructor(public statusCode: number, public code: string, message: string, public details?: Record<string, unknown>) {
    super(message);
  }
}

export interface DocumentState {
  version: number;
  deck: Deck;
  canUndo: boolean;
  canRedo: boolean;
}

async function historyFlags(client: PoolClient | null, presentationId: string) {
  const run = client ? client.query.bind(client) : query;
  const result = await run(
    `SELECT
       EXISTS (SELECT 1 FROM document_ops WHERE presentation_id = $1 AND kind IN ('edit', 'redo') AND undone_at IS NULL) AS can_undo,
       EXISTS (SELECT 1 FROM document_ops u WHERE u.presentation_id = $1 AND u.kind = 'undo' AND u.undone_at IS NULL
               AND u.id > COALESCE((SELECT MAX(id) FROM document_ops e WHERE e.presentation_id = $1 AND e.kind = 'edit'), 0)) AS can_redo`,
    [presentationId],
  );
  return { canUndo: Boolean(result.rows[0]?.can_undo), canRedo: Boolean(result.rows[0]?.can_redo) };
}

/** Returns the editable document, creating it from the presentation's current revision on first open. */
export async function loadDocument(presentationId: string, userId?: string): Promise<DocumentState> {
  const existing = await query(
    `SELECT d.version, d.doc, d.updated_at, p.current_revision_id, d.base_revision_id,
            r.snapshot_spec ? 'deck' AS from_editor, r.created_at AS revision_at, r.snapshot_spec AS revision_snapshot,
            j.created_at AS generation_started
     FROM documents d JOIN presentations p ON p.id = d.presentation_id LEFT JOIN revisions r ON r.id = p.current_revision_id
     LEFT JOIN jobs j ON j.revision_id = r.id
     WHERE d.presentation_id = $1`,
    [presentationId],
  );
  if (existing.rowCount) {
    const row = existing.rows[0];
    // A newer revision produced by the generation pipeline (new version, restyle) replaces the editable document.
    if (row.current_revision_id && row.current_revision_id !== row.base_revision_id && !row.from_editor && row.revision_at > row.updated_at && row.generation_started && row.updated_at <= row.generation_started) {
      const deck = deckFromSnapshot(row.revision_snapshot);
      if (deck.slides.length) {
        await inTransaction(async (client) => {
          const current = await client.query('SELECT version, doc FROM documents WHERE presentation_id = $1 FOR UPDATE', [presentationId]);
          if (current.rows[0].version !== row.version) return;
          await client.query('INSERT INTO document_checkpoints (presentation_id, version, doc, reason) VALUES ($1,$2,$3,$4)', [presentationId, row.version, JSON.stringify(current.rows[0].doc), 'before_generated_revision']);
          await client.query(`UPDATE document_ops SET undone_at = NOW() WHERE presentation_id = $1 AND undone_at IS NULL`, [presentationId]);
          await client.query(
            'UPDATE documents SET doc = $2, version = version + 1, base_revision_id = $3, updated_by = $4, updated_at = NOW() WHERE presentation_id = $1',
            [presentationId, JSON.stringify({ ...deck, title: deck.title === 'Apresentação' ? row.doc.title : deck.title }), row.current_revision_id, userId ?? null],
          );
        });
        return loadDocument(presentationId, userId);
      }
    }
    return { version: row.version, deck: row.doc, ...(await historyFlags(null, presentationId)) };
  }
  const revision = await query(
    `SELECT p.id, p.title, r.id AS revision_id, r.snapshot_spec
     FROM presentations p LEFT JOIN revisions r ON r.id = p.current_revision_id
     WHERE p.id = $1`,
    [presentationId],
  );
  if (!revision.rowCount) throw new DocumentError(404, 'PRESENTATION_NOT_FOUND', 'Apresentação não encontrada.');
  if (!revision.rows[0].revision_id) throw new DocumentError(409, 'NO_REVISION', 'Este deck ainda não tem uma versão gerada.');
  const deck = deckFromSnapshot(revision.rows[0].snapshot_spec);
  if (!deck.slides.length) throw new DocumentError(409, 'EMPTY_REVISION', 'A versão atual não tem slides editáveis.');
  if (!deck.title || deck.title === 'Apresentação') deck.title = revision.rows[0].title;
  await query(
    `INSERT INTO documents (presentation_id, version, doc, base_revision_id, updated_by)
     VALUES ($1, 0, $2, $3, $4) ON CONFLICT (presentation_id) DO NOTHING`,
    [presentationId, JSON.stringify(deck), revision.rows[0].revision_id, userId ?? null],
  );
  return loadDocument(presentationId, userId);
}

export async function hasDocumentSource(presentationId: string): Promise<boolean> {
  const result = await query(
    `SELECT EXISTS (SELECT 1 FROM documents WHERE presentation_id = $1)
         OR EXISTS (SELECT 1 FROM presentations WHERE id = $1 AND current_revision_id IS NOT NULL) AS ok`,
    [presentationId],
  );
  return Boolean(result.rows[0]?.ok);
}

interface ApplyOptions {
  commands: Command[];
  actor: Actor;
  actorId?: string;
  baseVersion?: number;
  summary?: string;
  turnId?: string;
  kind?: 'edit' | 'undo' | 'redo';
  targetTurn?: string;
  planId?: string;
  planStep?: number;
  requestId?: string;
}

async function applyLocked(client: PoolClient, presentationId: string, options: ApplyOptions) {
  const current = await client.query('SELECT version, doc FROM documents WHERE presentation_id = $1 FOR UPDATE', [presentationId]);
  if (!current.rowCount) throw new DocumentError(404, 'DOCUMENT_NOT_FOUND', 'Abra o deck no estúdio antes de editar.');
  const { version, doc } = current.rows[0] as { version: number; doc: Deck };
  if (options.requestId) {
    const previous = await client.query("SELECT commands=$4::jsonb AS matches FROM document_ops WHERE presentation_id=$1 AND turn_id=$2 AND actor_id IS NOT DISTINCT FROM $3::uuid AND actor_kind='user' LIMIT 1", [presentationId,options.requestId,options.actorId ?? null,JSON.stringify(options.commands)]);
    if (previous.rowCount) {
      if (!previous.rows[0].matches) throw new DocumentError(409, 'OPERATION_CONFLICT', 'Este identificador já foi usado para outra alteração.');
      return { version, deck: doc, turnId: options.requestId };
    }
  }
  if (options.actor === 'agent' && options.kind !== 'redo' && !Number.isInteger(options.baseVersion)) throw new DocumentError(400, 'BASE_VERSION_REQUIRED', 'O agente precisa informar a versão do documento.');
  if (options.baseVersion !== undefined && options.baseVersion !== version) {
    throw new DocumentError(409, 'VERSION_CONFLICT', 'O deck mudou desde a sua última leitura.', { version, deck: doc });
  }
  if (options.planId) {
    const plan = await client.query('SELECT next_step, status FROM agent_plans WHERE id=$1 AND presentation_id=$2 FOR UPDATE', [options.planId, presentationId]);
    if (!plan.rowCount || plan.rows[0].status !== 'running' || plan.rows[0].next_step !== options.planStep) throw new DocumentError(409, 'PLAN_CONFLICT', 'O plano já avançou ou foi interrompido.');
  }
  let result;
  try {
    result = applyCommands(doc, options.commands, options.actor);
  } catch (err) {
    if (err instanceof CommandError) throw new DocumentError(422, err.code, err.message);
    throw err;
  }
  const nextVersion = version + 1;
  const turnId = options.requestId ?? options.turnId ?? randomUUID();
  await client.query(
    'UPDATE documents SET doc = $2, version = $3, updated_by = $4, updated_at = NOW() WHERE presentation_id = $1',
    [presentationId, JSON.stringify(result.deck), nextVersion, options.actorId ?? null],
  );
  await client.query(
    `INSERT INTO document_ops (presentation_id, version, turn_id, kind, target_turn, actor_kind, actor_id, commands, inverse, summary)
     VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10)`,
    [presentationId, nextVersion, turnId, options.kind ?? 'edit', options.targetTurn ?? null, options.actor, options.actorId ?? null,
      JSON.stringify(options.commands), JSON.stringify(result.inverse), (options.summary ?? '').slice(0, 500)],
  );
  if (options.planId) await client.query('UPDATE agent_plans SET next_step=next_step+1, expected_version=$2, updated_at=NOW() WHERE id=$1', [options.planId, nextVersion]);
  return { version: nextVersion, deck: result.deck, turnId };
}

async function inTransaction<T>(fn: (client: PoolClient) => Promise<T>): Promise<T> {
  const client = await getClient();
  try {
    await client.query('BEGIN');
    const value = await fn(client);
    await client.query('COMMIT');
    return value;
  } catch (err) {
    await client.query('ROLLBACK');
    throw err;
  } finally {
    client.release();
  }
}

export async function applyToDocument(presentationId: string, options: ApplyOptions): Promise<DocumentState & { turnId: string }> {
  if (!Array.isArray(options.commands) || !options.commands.length) throw new DocumentError(400, 'NO_COMMANDS', 'Envie ao menos um comando.');
  if (options.commands.length > 200) throw new DocumentError(400, 'TOO_MANY_COMMANDS', 'Envie no máximo 200 comandos por vez.');
  return inTransaction(async (client) => {
    const applied = await applyLocked(client, presentationId, options);
    return { ...applied, ...(await historyFlags(client, presentationId)) };
  });
}

/** Undoes the most recent turn (all of its ops, e.g. every slide the agent edited) by applying the stored inverses. */
export async function undoDocument(presentationId: string, actorId?: string): Promise<DocumentState & { summary: string }> {
  return inTransaction(async (client) => {
    await client.query('SELECT version FROM documents WHERE presentation_id=$1 FOR UPDATE', [presentationId]);
    const latest = await client.query(
      `SELECT turn_id FROM document_ops
       WHERE presentation_id = $1 AND kind IN ('edit', 'redo') AND undone_at IS NULL ORDER BY id DESC LIMIT 1`,
      [presentationId],
    );
    if (!latest.rowCount) throw new DocumentError(409, 'NOTHING_TO_UNDO', 'Não há alterações para desfazer.');
    const turnId = latest.rows[0].turn_id;
    const interleaved = await client.query(`SELECT 1 FROM document_ops WHERE presentation_id=$1 AND turn_id<>$2 AND kind IN ('edit','redo') AND undone_at IS NULL
      AND id > (SELECT MIN(id) FROM document_ops WHERE presentation_id=$1 AND turn_id=$2 AND undone_at IS NULL) LIMIT 1`, [presentationId, turnId]);
    if (interleaved.rowCount) throw new DocumentError(409, 'UNDO_CONFLICT', 'Há alterações intercaladas de outro turno. Desfaça-as antes para preservar seu trabalho.');
    const ops = await client.query(
      `SELECT id, inverse, summary FROM document_ops
       WHERE presentation_id = $1 AND turn_id = $2 AND kind IN ('edit', 'redo') AND undone_at IS NULL ORDER BY id DESC FOR UPDATE`,
      [presentationId, turnId],
    );
    const inverse = ops.rows.flatMap((op) => op.inverse);
    const summary = ops.rows[ops.rows.length - 1].summary;
    const applied = await applyLocked(client, presentationId, {
      commands: inverse, actor: 'system', actorId, kind: 'undo', targetTurn: turnId, summary: `Desfeito: ${summary}`,
    });
    await client.query('UPDATE document_ops SET undone_at = NOW() WHERE id = ANY($1::bigint[])', [ops.rows.map((op) => op.id)]);
    return { ...applied, summary, ...(await historyFlags(client, presentationId)) };
  });
}

/** Replays the most recently undone turn, as long as no new edit happened after the undo. */
export async function redoDocument(presentationId: string, actorId?: string): Promise<DocumentState & { summary: string }> {
  return inTransaction(async (client) => {
    await client.query('SELECT version FROM documents WHERE presentation_id=$1 FOR UPDATE', [presentationId]);
    const undo = await client.query(
      `SELECT u.id, u.target_turn FROM document_ops u
       WHERE u.presentation_id = $1 AND u.kind = 'undo' AND u.undone_at IS NULL
         AND u.id > COALESCE((SELECT MAX(id) FROM document_ops e WHERE e.presentation_id = $1 AND e.kind = 'edit'), 0)
       ORDER BY u.id DESC LIMIT 1 FOR UPDATE`,
      [presentationId],
    );
    if (!undo.rowCount) throw new DocumentError(409, 'NOTHING_TO_REDO', 'Não há alterações para refazer.');
    const turnId = undo.rows[0].target_turn;
    // The latest application of the turn: either the original edits or a previous redo of it.
    const lastRedo = await client.query(
      `SELECT commands, actor_kind, summary FROM document_ops WHERE presentation_id = $1 AND turn_id = $2 AND kind = 'redo' ORDER BY id DESC LIMIT 1`,
      [presentationId, turnId],
    );
    const original = lastRedo.rowCount ? lastRedo : await client.query(
      `SELECT commands, actor_kind, summary FROM document_ops WHERE presentation_id = $1 AND turn_id = $2 AND kind = 'edit' ORDER BY id ASC`,
      [presentationId, turnId],
    );
    if (!original.rowCount) throw new DocumentError(409, 'NOTHING_TO_REDO', 'A alteração original não foi encontrada.');
    const commands = original.rows.flatMap((op) => op.commands);
    const summary = original.rows[0].summary;
    const applied = await applyLocked(client, presentationId, {
      commands, actor: original.rows[0].actor_kind, actorId, kind: 'redo', targetTurn: turnId, turnId, summary,
    });
    await client.query('UPDATE document_ops SET undone_at = NOW() WHERE id = $1', [undo.rows[0].id]);
    return { ...applied, summary, ...(await historyFlags(client, presentationId)) };
  });
}

export async function documentHistory(presentationId: string, limit = 40) {
  const result = await query(
    `SELECT o.version, o.turn_id, o.kind, o.actor_kind, o.summary, o.undone_at, o.created_at, u.name AS actor_name
     FROM document_ops o LEFT JOIN users u ON u.id = o.actor_id
     WHERE o.presentation_id = $1 ORDER BY o.id DESC LIMIT $2`,
    [presentationId, limit],
  );
  return result.rows.map((row) => ({
    version: row.version, turnId: row.turn_id, kind: row.kind, actor: row.actor_kind, actorName: row.actor_name,
    summary: row.summary, undone: Boolean(row.undone_at), createdAt: row.created_at,
  }));
}

/**
 * Renders the current document through the processor (no AI) and records the result through the
 * regular processor callback, which creates the revision and generated files.
 */
export async function startExport(fastify: FastifyInstance, presentationId: string, actorId: string, baseVersion?: number): Promise<{ jobId: string }> {
  const processorUrl = process.env.PROCESSOR_URL?.replace(/\/$/, '');
  const processorToken = process.env.PROCESSOR_TOKEN;
  if (!processorUrl || !processorToken) throw new DocumentError(503, 'PROCESSOR_NOT_CONFIGURED', 'A exportação ainda não está configurada.');
  const { deck, version } = await loadDocument(presentationId, actorId);

  const jobId = await inTransaction(async (client) => {
    await client.query('SELECT id FROM presentations WHERE id=$1 FOR NO KEY UPDATE', [presentationId]);
    const current = await client.query('SELECT version FROM documents WHERE presentation_id=$1 FOR SHARE', [presentationId]);
    if (current.rows[0]?.version !== version || (baseVersion !== undefined && baseVersion !== version)) throw new DocumentError(409, 'VERSION_CONFLICT', 'O deck mudou. Aguarde o salvamento e exporte novamente.');
    const active = await client.query(
      `SELECT 1 FROM jobs WHERE presentation_id = $1 AND status NOT IN ('COMPLETED', 'FAILED', 'CANCELLED', 'TIMED_OUT') LIMIT 1`,
      [presentationId],
    );
    if (active.rowCount) throw new DocumentError(409, 'JOB_ACTIVE', 'Já existe uma geração em andamento para este deck.');
    const created = await client.query(
      `INSERT INTO jobs (presentation_id, job_type, status, progress_percentage, current_step, input_payload, started_at)
       VALUES ($1, 'rerender_pptx', 'RENDERING_PPTX', 40, 'Exportando o deck editado', $2, NOW()) RETURNING id`,
      [presentationId, JSON.stringify({ source: 'studio', document_version: version })],
    );
    const id = created.rows[0].id as string;
    await client.query('INSERT INTO export_tasks(job_id,render_request,snapshot) VALUES ($1,$2,$3)', [id,JSON.stringify(renderRequest(deck,id)),JSON.stringify(snapshotFromDeck(deck))]);
    await client.query("UPDATE presentations SET active_job_id=$2,status='generating',updated_at=NOW() WHERE id=$1", [presentationId,id]);
    await client.query(
      `INSERT INTO job_events (job_id, event_type, status, step_name, message, payload)
       VALUES ($1, 'JOB_CREATED', 'RENDERING_PPTX', 'EXPORT', 'Exportação do estúdio iniciada', $2)`,
      [id, JSON.stringify({ presentationId, requestedBy: actorId, documentVersion: version })],
    );
    return id;
  });

  void processExportQueue(fastify);

  return { jobId };
}
