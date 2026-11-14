import type {FastifyPluginAsync} from 'fastify';
import {z} from 'zod/v3';
import {constants} from 'node:fs';
import {open,realpath} from 'node:fs/promises';
import {resolve,dirname} from 'node:path';
import {DesignError} from '../services/design-core.js';
import {referenceSchema} from '../services/reference-contract.js';
import {organizeReference,referenceAiStatus,MAX_REFERENCE_IMAGE_BYTES} from '../services/reference-model.js';
import * as store from '../services/reference-store.js';
const uuid=z.string().uuid(),status=z.enum(['draft','needs_review','published','archived']);
async function referenceImage(assetId:string|null){
  if(!assetId)throw new DesignError(422,'REFERENCE_IMAGE','Anexe uma imagem antes de solicitar análise visual.');
  const root=await realpath(resolve(process.env.OUTDECK_STORAGE_ROOT||'/app/storage','assets'));
  for(const extension of ['png','jpg','webp']){
    const path=resolve(root,`${assetId}.${extension}`);let handle;
    try{
      if(dirname(await realpath(path))!==root)throw new DesignError(422,'REFERENCE_IMAGE','Imagem de referência inválida.');
      handle=await open(path,constants.O_RDONLY|(constants.O_NOFOLLOW??0));const stat=await handle.stat();
      if(!stat.isFile()||stat.size>MAX_REFERENCE_IMAGE_BYTES)throw new DesignError(422,'REFERENCE_IMAGE','A imagem para análise deve ter até 8 MB.');
      const bytes=await handle.readFile();if(bytes.length>MAX_REFERENCE_IMAGE_BYTES)throw new DesignError(422,'REFERENCE_IMAGE','A imagem para análise deve ter até 8 MB.');return bytes;
    }catch(e){if((e as NodeJS.ErrnoException).code!=='ENOENT')throw e;}finally{await handle?.close();}
  }
  throw new DesignError(404,'REFERENCE_IMAGE_MISSING','A imagem anexada não foi encontrada.');
}
export const referenceRoutes:FastifyPluginAsync=async(app)=>{
  app.addHook('preHandler',async(request,reply)=>{
    if(process.env.DESIGN_REFERENCES_ENABLED!=='1')return reply.code(503).send({error:'REFERENCES_DISABLED',message:'A biblioteca de referências ainda não foi habilitada.'});
    if(!request.principal)return reply.code(401).send({error:'Unauthorized'});
    if(request.principal.role!=='admin'&&request.principal.kind!=='service')return reply.code(403).send({error:'FORBIDDEN',message:'A biblioteca é administrada pela equipe responsável.'});
  });
  app.setErrorHandler((e,request,reply)=>{
    if(e instanceof z.ZodError)return reply.code(422).send({error:'REFERENCE_INVALID',message:'Revise o JSON da referência.',issues:e.issues.slice(0,12).map(i=>({path:i.path.join('.'),message:i.message}))});
    if(e instanceof DesignError)return reply.code(e.status).send({error:e.code,message:e.message});
    request.log.error({err:e},'Reference operation failed');return reply.code(500).send({error:'REFERENCE_FAILED',message:'Não foi possível concluir a operação da biblioteca.'});
  });
  app.get('/references/config',async()=>({ai:referenceAiStatus(),schema:'outdeck.reference/1'}));
  app.get('/references',async(request)=>{const q=z.object({search:z.string().max(200).default(''),status:status.or(z.literal('')).default('')}).parse(request.query);return {items:await store.listReferences(q.search,q.status)};});
  app.post('/references',{bodyLimit:512*1024},async(request,reply)=>{
    const body=z.object({reference:referenceSchema,thumbnail_asset_id:uuid.nullable().default(null)}).strict().parse(request.body);
    const result=await store.importReference(request.principal!.id,body.reference,body.thumbnail_asset_id);return reply.code(result.duplicate?200:201).send(result);
  });
  app.get('/references/:id',async(request)=>{const {id}=z.object({id:uuid}).parse(request.params);return {reference:await store.readReference(id),jobs:await store.referenceJobs(id)};});
  app.put('/references/:id',{bodyLimit:512*1024},async(request)=>{
    const {id}=z.object({id:uuid}).parse(request.params),body=z.object({revision:z.number().int().positive(),content:referenceSchema,status,thumbnail_asset_id:uuid.nullable().default(null)}).strict().parse(request.body);
    return {reference:await store.updateReference(id,body.revision,request.principal!.id,body.content,body.status,body.thumbnail_asset_id)};
  });
  app.post('/references/:id/organize',async(request)=>{
    const {id}=z.object({id:uuid}).parse(request.params),body=z.object({job_id:uuid,revision:z.number().int().positive(),mode:z.enum(['text','vision'])}).strict().parse(request.body);
    const prior=await store.lookupReferenceJob(id,body.revision,request.principal!.id,body.job_id,body.mode);
    if(prior)return {reference:await store.readReference(id),job_id:body.job_id,status:prior.status,replayed:true};
    const config=referenceAiStatus();
    if(!config.enabled||!(config.licenseReady??config.licenseAccepted))throw new DesignError(503,'REFERENCE_AI_DISABLED','Configure e habilite a conta de visão e conclua o aceite do modelo, quando necessário. A revisão manual continua disponível.');
    const ref=await store.readReference(id);
    if(ref.revision!==body.revision)throw new DesignError(409,'REFERENCE_CONFLICT','Atualize a referência antes de organizar esta versão.');
    const image=body.mode==='vision'?await referenceImage(ref.thumbnail_asset_id):undefined;
    const job=await store.beginReferenceJob(id,body.revision,request.principal!.id,body.job_id,body.mode);
    if(job.replay)return {reference:await store.readReference(id),job_id:body.job_id,status:job.status,replayed:true};
    try{
      const result=await organizeReference(ref.content,body.mode,image);
      await store.finishReferenceJob(body.job_id,id,body.revision,result);
    }catch(e){
      const code=e instanceof DesignError?e.code:'REFERENCE_AI_UNKNOWN';
      await store.finishReferenceJob(body.job_id,id,body.revision,undefined,code);
      throw e;
    }
    return {reference:await store.readReference(id),job_id:body.job_id,status:'completed'};
  });
};
