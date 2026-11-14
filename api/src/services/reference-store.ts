import {randomUUID} from 'node:crypto';
import {getClient,query} from '../db/index.js';
import {DesignError} from './design-core.js';
import {referenceBrief,referenceHash,referenceSchema,type DesignReference} from './reference-contract.js';
import {referenceDailyLimit,type ReferenceMode} from './reference-model.js';
import {referenceDailyUsageSql} from './reference-budget.js';
import {requestedDesignFormats} from './design-formats.js';
export interface ReferenceRow {id:string;title:string;original:DesignReference;content:DesignReference;revision:number;status:'draft'|'needs_review'|'published'|'archived';thumbnail_asset_id:string|null;source_hash:string;created_at:string;updated_at:string}
export async function readReference(id:string){const r=await query<ReferenceRow>('SELECT * FROM design_references WHERE id=$1',[id]);if(!r.rowCount)throw new DesignError(404,'REFERENCE_MISSING','Referência não encontrada.');return r.rows[0];}
export async function listReferences(search='',status=''){
  const r=await query(`SELECT id,title,revision,status,thumbnail_asset_id,created_at,updated_at,jsonb_build_object('schema','outdeck.reference/1','title',title,'tags',content->'tags','art_direction',jsonb_build_object('concept',content#>'{art_direction,concept}','palette',content#>'{art_direction,palette}')) AS content FROM design_references WHERE ($1='' OR to_tsvector('simple',title || ' ' || content::text) @@ plainto_tsquery('simple',$1)) AND ($2='' OR status=$2) ORDER BY updated_at DESC LIMIT 100`,[search,status]);return r.rows;
}
export async function importReference(actorId:string,raw:unknown,thumbnail:string|null){
  const content=referenceSchema.parse(raw),hash=referenceHash(content),id=randomUUID();
  const r=await query<ReferenceRow>(`INSERT INTO design_references(id,created_by,updated_by,title,original,content,source_hash,thumbnail_asset_id) VALUES($1,$2,$2,$3,$4,$4,$5,$6) ON CONFLICT(source_hash) DO NOTHING RETURNING *`,[id,actorId,content.title,JSON.stringify(content),hash,thumbnail]);
  if(r.rowCount)return {reference:r.rows[0],duplicate:false};
  const duplicate=await query<ReferenceRow>('SELECT * FROM design_references WHERE source_hash=$1',[hash]);return {reference:duplicate.rows[0],duplicate:true};
}
export async function updateReference(id:string,revision:number,actorId:string,content:DesignReference,status:ReferenceRow['status'],thumbnail:string|null){
  const r=await query<ReferenceRow>(`UPDATE design_references SET title=$4,content=$5,status=$6,thumbnail_asset_id=$7,updated_by=$3,revision=revision+1,published_by=CASE WHEN $6='published' THEN $3::uuid ELSE NULL END,published_at=CASE WHEN $6='published' THEN now() ELSE NULL END,updated_at=now() WHERE id=$1 AND revision=$2 AND NOT EXISTS(SELECT 1 FROM design_reference_jobs WHERE reference_id=$1 AND status='attempted') RETURNING *`,[id,revision,actorId,content.title,JSON.stringify(content),status,thumbnail]);
  if(!r.rowCount)throw new DesignError(409,'REFERENCE_CONFLICT','A referência mudou ou está sendo organizada. Atualize antes de salvar.');return r.rows[0];
}
export async function beginReferenceJob(id:string,revision:number,actorId:string,jobId:string,mode:ReferenceMode){
  const c=await getClient();
  try{
    await c.query('BEGIN');
    await c.query("SELECT pg_advisory_xact_lock(hashtext('outdeck.reference.ai.budget'))");
    const prior=await c.query('SELECT * FROM design_reference_jobs WHERE id=$1',[jobId]);
    if(prior.rowCount){const p=prior.rows[0];if(p.reference_id!==id||p.actor_id!==actorId||p.revision!==revision||p.mode!==mode)throw new DesignError(409,'REFERENCE_JOB_CONFLICT','Este identificador pertence a outra tentativa.');await c.query('COMMIT');return {replay:true,status:p.status};}
    await c.query("UPDATE design_reference_jobs SET status='unknown',error_code='REFERENCE_AI_UNKNOWN',updated_at=now() WHERE reference_id=$1 AND status='attempted' AND updated_at<now()-interval '10 minutes'",[id]);
    const ref=await c.query<ReferenceRow>('SELECT * FROM design_references WHERE id=$1 FOR UPDATE',[id]);
    if(!ref.rowCount)throw new DesignError(404,'REFERENCE_MISSING','Referência não encontrada.');
    if(ref.rows[0].revision!==revision||ref.rows[0].status==='archived')throw new DesignError(409,'REFERENCE_CONFLICT','Atualize a referência antes de organizar esta versão.');
    const active=await c.query("SELECT 1 FROM design_reference_jobs WHERE reference_id=$1 AND status='attempted'",[id]);
    if(active.rowCount)throw new DesignError(409,'REFERENCE_AI_RUNNING','Uma organização já está em andamento.');
    const limit=referenceDailyLimit();
    if(limit!==null){const used=await c.query<{total:number}>(referenceDailyUsageSql);if(used.rows[0].total>=limit)throw new DesignError(429,'REFERENCE_DAILY_LIMIT','O limite diário de tentativas da biblioteca foi atingido. A revisão manual continua disponível.');}
    await c.query("INSERT INTO design_reference_jobs(id,reference_id,actor_id,revision,mode,status) VALUES($1,$2,$3,$4,$5,'attempted')",[jobId,id,actorId,revision,mode]);await c.query('COMMIT');return {replay:false,status:'attempted'};
  }catch(e){await c.query('ROLLBACK');throw e;}finally{c.release();}
}
export async function lookupReferenceJob(id:string,revision:number,actorId:string,jobId:string,mode:ReferenceMode){
  const r=await query('SELECT * FROM design_reference_jobs WHERE id=$1',[jobId]);
  if(!r.rowCount)return null;const p=r.rows[0];
  if(p.reference_id!==id||p.actor_id!==actorId||p.revision!==revision||p.mode!==mode)throw new DesignError(409,'REFERENCE_JOB_CONFLICT','Este identificador pertence a outra tentativa.');
  return {status:p.status};
}
export async function finishReferenceJob(jobId:string,id:string,revision:number,result?:{content:DesignReference;usage:unknown},errorCode?:string){
  const c=await getClient();
  try{
    await c.query('BEGIN');
    const job=await c.query('SELECT status,actor_id FROM design_reference_jobs WHERE id=$1 FOR UPDATE',[jobId]);
    if(!job.rowCount||job.rows[0].status!=='attempted')throw new DesignError(409,'REFERENCE_JOB_CONFLICT','Esta tentativa já foi encerrada.');
    if(result){
      const r=await c.query(`UPDATE design_references SET title=$3,content=$4,status='needs_review',updated_by=$5,published_by=NULL,published_at=NULL,revision=revision+1,updated_at=now() WHERE id=$1 AND revision=$2 RETURNING id`,[id,revision,result.content.title,JSON.stringify(result.content),job.rows[0].actor_id]);
      if(!r.rowCount)throw new DesignError(409,'REFERENCE_CONFLICT','A referência mudou durante a organização.');
    }
    await c.query('UPDATE design_reference_jobs SET status=$2,error_code=$3,usage=$4,updated_at=now() WHERE id=$1',[jobId,result?'completed':errorCode==='REFERENCE_AI_UNKNOWN'?'unknown':'failed',errorCode??null,result?.usage?JSON.stringify(result.usage):null]);await c.query('COMMIT');
  }catch(e){await c.query('ROLLBACK');throw e;}finally{c.release();}
}
export async function referenceJobs(id:string){const r=await query('SELECT id,revision,mode,status,error_code,usage,created_at FROM design_reference_jobs WHERE reference_id=$1 ORDER BY created_at DESC LIMIT 20',[id]);return r.rows;}
/** Only approved shared references enter the design agent context. */
export async function findDesignReferences(brief:string){
  const words=brief.normalize('NFD').replace(/[\u0300-\u036f]/g,'').toLowerCase().match(/[a-z0-9]{3,}/g)?.slice(-40)??[];
  if(!words.length)return [];
  const r=await query<ReferenceRow>(`SELECT * FROM design_references WHERE status='published' AND to_tsvector('simple',title || ' ' || content::text) @@ to_tsquery('simple',$1) ORDER BY ts_rank_cd(to_tsvector('simple',title || ' ' || content::text),to_tsquery('simple',$1)) DESC,updated_at DESC LIMIT 3`,[[...new Set(words)].join(' | ')]);
  const format=requestedDesignFormats(brief)[0];
  return r.rows.map(row=>referenceBrief(row.id,row.revision,row.content,{text:brief,...format}));
}
