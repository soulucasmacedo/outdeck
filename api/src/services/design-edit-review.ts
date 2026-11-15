import type {DesignDocument} from '@outdeck/design-model';
import type {OutdeckPrincipal} from '../auth.js';
import {getClient,query} from '../db/index.js';
import {requireDesignOwner} from './design-documents.js';
import {DesignError} from './design-core.js';
import {captureDesignArtboard} from './design-capture.js';
import {editHash,editBoardHash,type DesignEditContract,type EditTarget,type EditPageEvidence} from './design-edit-contract.js';
import {comparisonCapture,reviewEditCapture} from './design-edit-vision.js';
import {referenceAiConfig,referenceDailyLimit} from './reference-model.js';
import {referenceDailyUsageSql} from './reference-budget.js';
import {createDesignDelivery,deliverySchema} from './design-delivery.js';
import {reviewDesign} from './design-review.js';

export async function reviewSavedEdit(contract:DesignEditContract,document:DesignDocument,target:EditTarget,principal:OutdeckPrincipal,taskId:string,messageId:string,signal?:AbortSignal):Promise<EditPageEvidence>{
 const id=target.artboard_id,before_hash=editBoardHash(contract.baseline,id),after_hash=editBoardHash(document,id),config=referenceAiConfig();
 const key=editHash([document.id,principal.id,taskId,contract.id,contract.request,id,before_hash,after_hash,config.model,contract.review_round??0]);
 const client=await getClient();let cached:EditPageEvidence|undefined;
 try{
  await requireDesignOwner(client,document.id,principal,false);
  const task=await client.query('SELECT 1 FROM design_agent_tasks WHERE id=$1 AND design_id=$2 AND actor_id=$3',[taskId,document.id,principal.id]);if(!task.rowCount)throw new DesignError(403,'DESIGN_EDIT_REVIEW_OWNER','A verificação não pertence à sua tarefa.');
  const prior=await client.query('SELECT status,result,error_code FROM design_edit_reviews WHERE review_key=$1',[key]);
  if(prior.rowCount){const row=prior.rows[0];if(row.status==='completed'&&row.result)cached=row.result;else throw new DesignError(409,row.error_code??'DESIGN_EDIT_REVIEW_PENDING','Esta análise já foi registrada e ainda não tem resultado confirmado. As páginas não foram marcadas como verificadas.');}
 }finally{client.release();}
 if(cached)return cached;
 const before=await captureDesignArtboard(contract.baseline,id,signal),after=await captureDesignArtboard(document,id,signal),comparison=await comparisonCapture(before,after);
 const evidence:EditPageEvidence={before_hash,after_hash,before_pixels:before.sha256,after_pixels:after.sha256,changed_pixels:comparison.changed_pixels,review:{verdict:'fail',change_visible:false,request_satisfied:false,text_readable:false,composition_ok:false,summary:'A alteração não aparece nos pixels renderizados.',issues:['A captura não mostra uma alteração visual observável.']}};
 const artifact=await createDesignDelivery(document,principal.id,messageId,deliverySchema.parse({name:'export_design',format:'png',artboard_ids:[id]}),[id],id,async()=>({data:after.data,receipt:after.receipt}),signal);
 evidence.preview={artboard_id:id,title:target.name,width:after.width,height:after.height,artifact};
 if(comparison.changed_pixels<8)return evidence;
 const oldReview=await reviewDesign(contract.baseline,[id],{assets:false}),newReview=await reviewDesign(document,[id],{assets:false}),oldIssues=new Set(oldReview.issues.map(issue=>issue.node_id+':'+issue.code));
 const regressions=newReview.issues.filter(issue=>['TEXT_OVERFLOW','MISSING_FONT_GLYPHS','MISSING_IMAGE','TEXT_MEASUREMENT_UNAVAILABLE'].includes(issue.code)&&!oldIssues.has(issue.node_id+':'+issue.code));
 if(regressions.length){evidence.review={...evidence.review,change_visible:true,summary:'A edição introduziu problemas de texto ou recursos.',issues:regressions.slice(0,6).map(issue=>issue.message)};return evidence;}
 if(!config.enabled||!config.licenseReady)throw new DesignError(503,'DESIGN_EDIT_VISION_DISABLED','A análise das capturas está indisponível. As alterações salvas permanecem pendentes de verificação.');
 const reservation=await getClient();
 try{
  await reservation.query('BEGIN');await requireDesignOwner(reservation,document.id,principal);await reservation.query("SELECT pg_advisory_xact_lock(hashtext('outdeck.reference.ai.budget'))");
  const prior=await reservation.query('SELECT 1 FROM design_edit_reviews WHERE review_key=$1',[key]);if(prior.rowCount)throw new DesignError(409,'DESIGN_EDIT_REVIEW_PENDING','Esta captura já tem uma análise registrada.');
  const limit=referenceDailyLimit();if(limit!==null&&(await reservation.query<{total:number}>(referenceDailyUsageSql)).rows[0].total>=limit)throw new DesignError(429,'REFERENCE_DAILY_LIMIT','O limite diário de análise visual foi atingido; as páginas ainda não foram verificadas.');
  if(signal?.aborted)throw new DesignError(499,'DESIGN_CANCELLED','Verificação interrompida.');
  await reservation.query("INSERT INTO design_edit_reviews(review_key,design_id,actor_id,task_id,contract_id,artboard_id,before_hash,after_hash,model,status) VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,'attempted')",[key,document.id,principal.id,taskId,contract.id,id,before_hash,after_hash,config.model]);await reservation.query('COMMIT');
 }catch(error){await reservation.query('ROLLBACK');throw error;}finally{reservation.release();}
 try{
  const observed=await reviewEditCapture(contract.request,contract.kind,comparison.data,signal);evidence.review=observed.review;
  await query("UPDATE design_edit_reviews SET status='completed',result=$2,usage=$3,updated_at=now() WHERE review_key=$1",[key,JSON.stringify(evidence),observed.usage?JSON.stringify(observed.usage):null]);return evidence;
 }catch(error){const code=error instanceof DesignError?error.code:'DESIGN_EDIT_REVIEW_FORMAT',status=code==='REFERENCE_AI_UNKNOWN'||signal?.aborted?'unknown':'failed';await query('UPDATE design_edit_reviews SET status=$2,error_code=$3,updated_at=now() WHERE review_key=$1',[key,status,code]);throw error;}
}
