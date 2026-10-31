import { randomUUID } from 'node:crypto';
import type { Command } from '@outdeck/deck-model';
import { query } from '../db/index.js';
import { DocumentError } from './documents.js';

export interface SavedPlan {
  id: string; presentation_id: string; session_id: string; turn_id: string;
  request: string; reply: string; summary: string; global_commands: Command[];
  steps: Array<{ slide_id: string; instruction: string }>; next_step: number;
  expected_version: number; status: string;
  mode?: string;
}

export async function createPlan(input: Omit<SavedPlan, 'id' | 'turn_id' | 'next_step' | 'status'>, userId: string): Promise<SavedPlan> {
  const id = randomUUID();
  await query("UPDATE agent_plans SET status='cancelled', updated_at=NOW() WHERE presentation_id=$1 AND status IN ('running','paused')", [input.presentation_id]);
  const result = await query<SavedPlan>(`INSERT INTO agent_plans
    (id,presentation_id,session_id,user_id,turn_id,request,reply,summary,global_commands,steps,expected_version,mode)
    VALUES ($1,$2,$3,$4,$1,$5,$6,$7,$8,$9,$10,$11) RETURNING *`,
    [id,input.presentation_id,input.session_id,userId,input.request,input.reply,input.summary,JSON.stringify(input.global_commands),JSON.stringify(input.steps),input.expected_version,input.mode ?? 'edit']);
  return result.rows[0];
}

export async function resumePlan(presentationId: string, version: number, id?: string): Promise<SavedPlan> {
  const result = await query<SavedPlan>(`UPDATE agent_plans SET status='running',turn_id=$3,expected_version=$2,error_code=NULL,error_message=NULL,updated_at=NOW()
    WHERE id=(SELECT id FROM agent_plans WHERE presentation_id=$1 AND status IN ('paused','running') AND ($4::uuid IS NULL OR id=$4) ORDER BY updated_at DESC LIMIT 1) RETURNING *`,
    [presentationId,version,randomUUID(),id ?? null]);
  if (!result.rowCount) throw new DocumentError(409, 'NO_PENDING_PLAN', 'Não há um plano pendente para retomar.');
  return result.rows[0];
}

export async function advanceEmptyStep(plan: SavedPlan): Promise<void> {
  const result = await query(`UPDATE agent_plans SET next_step=next_step+1,updated_at=NOW()
    WHERE id=$1 AND next_step=$2 AND status='running' AND expected_version=(SELECT version FROM documents WHERE presentation_id=$3)`,
    [plan.id,plan.next_step,plan.presentation_id]);
  if (!result.rowCount) throw new DocumentError(409, 'VERSION_CONFLICT', 'O documento mudou durante o plano. Retome para usar a versão mais recente.');
}

export async function finishPlan(id: string, error?: { code: string; message: string }): Promise<void> {
  await query('UPDATE agent_plans SET status=$2,error_code=$3,error_message=$4,updated_at=NOW() WHERE id=$1',
    [id,error ? 'paused' : 'completed',error?.code ?? null,error?.message.slice(0,1000) ?? null]);
}
