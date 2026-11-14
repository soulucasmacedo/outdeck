import {createHash,randomUUID} from 'node:crypto';
import type {OutdeckPrincipal} from '../auth.js';
import {getClient,query} from '../db/index.js';
import {requireDesignOwner} from './design-documents.js';
import {DesignError} from './design-core.js';
import {referenceImageMime,referenceAiStatus,referenceDailyLimit,MAX_REFERENCE_IMAGE_BYTES} from './reference-model.js';
import {referenceDailyUsageSql} from './reference-budget.js';
import {describeBriefingImage,visualBriefSchema,type ChatVisualReference} from './design-briefing-model.js';

export function decodeBriefingUpload(name:string,dataUrl:string){
  const match=/^data:(image\/(?:png|jpeg|webp));base64,([A-Za-z0-9+/]+={0,2})$/.exec(dataUrl);
  if(!match||match[2].length%4!==0)throw new DesignError(422,'DESIGN_REFERENCE_IMAGE','Envie PNG, JPG ou WebP de até 8 MB.');
  const data=Buffer.from(match[2],'base64'),mime=referenceImageMime(data);
  if(!data.length||data.length>MAX_REFERENCE_IMAGE_BYTES||mime!==match[1]||data.toString('base64')!==match[2])throw new DesignError(422,'DESIGN_REFERENCE_IMAGE','Envie PNG, JPG ou WebP de até 8 MB.');
  return {name:name.replace(/[\u0000-\u001f\u007f]/g,'').trim().slice(0,160)||'Referência visual',data,mime,hash:createHash('sha256').update(data).digest('hex')};
}
export async function uploadBriefingImage(designId:string,principal:OutdeckPrincipal,name:string,dataUrl:string){
  const input=decodeBriefingUpload(name,dataUrl),c=await getClient();
  try{
    await c.query('BEGIN');await requireDesignOwner(c,designId,principal);
    const prior=await c.query('SELECT id,name,mime,octet_length(data) AS size FROM design_briefing_images WHERE design_id=$1 AND actor_id=$2 AND sha256=$3',[designId,principal.id,input.hash]);
    if(prior.rowCount){await c.query('COMMIT');return prior.rows[0];}
    const total=await c.query('SELECT count(*)::int AS total FROM design_briefing_images WHERE design_id=$1',[designId]);
    if(total.rows[0].total>=100)throw new DesignError(422,'DESIGN_REFERENCE_LIMIT','Este projeto atingiu o limite de 100 imagens de referência.');
    const r=await c.query('INSERT INTO design_briefing_images(id,design_id,actor_id,name,mime,sha256,data) VALUES($1,$2,$3,$4,$5,$6,$7) RETURNING id,name,mime,octet_length(data) AS size',[randomUUID(),designId,principal.id,input.name,input.mime,input.hash,input.data]);
    await c.query('COMMIT');return r.rows[0];
  }catch(e){await c.query('ROLLBACK');throw e;}finally{c.release();}
}
export async function readBriefingImage(designId:string,principal:OutdeckPrincipal,imageId:string){
  const c=await getClient();try{
    await requireDesignOwner(c,designId,principal,false);
    const r=await c.query('SELECT id,name,mime,data,analysis FROM design_briefing_images WHERE id=$1 AND design_id=$2 AND actor_id=$3',[imageId,designId,principal.id]);
    if(!r.rowCount)throw new DesignError(404,'DESIGN_REFERENCE_MISSING','Esta imagem não pertence à sua conversa neste projeto.');return r.rows[0];
  }finally{c.release();}
}
export async function listBriefingImages(designId:string,principal:OutdeckPrincipal){
 const c=await getClient();try{await requireDesignOwner(c,designId,principal,false);return (await c.query('SELECT id,name,mime,octet_length(data) AS size,analysis->>\'summary\' AS summary FROM design_briefing_images WHERE design_id=$1 AND actor_id=$2 ORDER BY created_at DESC LIMIT 100',[designId,principal.id])).rows;}finally{c.release();}
}
/** Reserve before inference; reuse successful descriptions, never retry a message. */
export async function analyzeBriefingImage(designId:string,principal:OutdeckPrincipal,imageId:string,messageId:string,signal?:AbortSignal,describe=describeBriefingImage):Promise<ChatVisualReference>{
  const image=await readBriefingImage(designId,principal,imageId);
  if(image.analysis)return {id:image.id,name:image.name,...visualBriefSchema.parse(image.analysis)};
  const c=await getClient();
  try{
    await c.query('BEGIN');await c.query("SELECT pg_advisory_xact_lock(hashtext('outdeck.reference.ai.budget'))");
    const message=await c.query('SELECT 1 FROM design_agent_messages WHERE id=$1 AND design_id=$2 AND actor_id=$3',[messageId,designId,principal.id]);
    if(!message.rowCount)throw new DesignError(409,'DESIGN_REFERENCE_MESSAGE','A referência precisa acompanhar uma mensagem desta conversa.');
    const current=await c.query('SELECT analysis FROM design_briefing_images WHERE id=$1 FOR UPDATE',[imageId]);
    if(current.rows[0]?.analysis){await c.query('COMMIT');return {id:image.id,name:image.name,...visualBriefSchema.parse(current.rows[0].analysis)};}
    const prior=await c.query('SELECT image_id,status,error_code FROM design_briefing_jobs WHERE message_id=$1 AND image_id=$2',[messageId,imageId]);
    if(prior.rowCount){
      throw new DesignError(409,prior.rows[0].error_code||'DESIGN_REFERENCE_RUNNING','Esta tentativa já foi registrada. Não repetimos a chamada automaticamente; envie novamente a imagem em uma nova mensagem para tentar outra vez.');
    }
    const config=referenceAiStatus();
    if(!config.enabled||!(config.licenseReady??config.licenseAccepted))throw new DesignError(503,'REFERENCE_AI_DISABLED','A leitura de imagens está indisponível. A imagem foi preservada; você pode continuar descrevendo sua ideia em texto.');
    await c.query("UPDATE design_briefing_jobs SET status='unknown',error_code='REFERENCE_AI_UNKNOWN',updated_at=now() WHERE image_id=$1 AND status='attempted' AND updated_at<now()-interval '10 minutes'",[imageId]);
    const active=await c.query("SELECT 1 FROM design_briefing_jobs WHERE image_id=$1 AND status='attempted'",[imageId]);
    if(active.rowCount)throw new DesignError(409,'DESIGN_REFERENCE_RUNNING','Esta imagem já está sendo analisada.');
    const limit=referenceDailyLimit();
    if(limit!==null){const used=await c.query<{total:number}>(referenceDailyUsageSql);if(used.rows[0].total>=limit)throw new DesignError(429,'REFERENCE_DAILY_LIMIT','O limite diário de leitura visual foi atingido. Sua imagem foi preservada; você pode continuar com texto.');}
    if(signal?.aborted)throw new DesignError(499,'DESIGN_CANCELLED','Leitura da referência interrompida.');
    await c.query("INSERT INTO design_briefing_jobs(message_id,image_id,status) VALUES($1,$2,'attempted')",[messageId,imageId]);await c.query('COMMIT');
  }catch(e){await c.query('ROLLBACK');throw e;}finally{c.release();}
  try{
    const result=await describe(image.data,signal),analysis=visualBriefSchema.parse(result.analysis),save=await getClient();
    try{
      await save.query('BEGIN');
      await save.query('UPDATE design_briefing_images SET analysis=$2 WHERE id=$1',[imageId,JSON.stringify(analysis)]);
      await save.query("UPDATE design_briefing_jobs SET status='completed',usage=$3,updated_at=now() WHERE message_id=$1 AND image_id=$2",[messageId,imageId,result.usage?JSON.stringify(result.usage):null]);await save.query('COMMIT');
    }catch(e){await save.query('ROLLBACK');throw e;}finally{save.release();}
    return {id:image.id,name:image.name,...analysis};
  }catch(e){
    const code=e instanceof DesignError?e.code:'REFERENCE_AI_UNKNOWN';
    await query('UPDATE design_briefing_jobs SET status=$3,error_code=$4,updated_at=now() WHERE message_id=$1 AND image_id=$2',[messageId,imageId,code==='REFERENCE_AI_UNKNOWN'?'unknown':'failed',code]);throw e;
  }
}
