import {MAX_ARTBOARDS} from './design-limits.js';
import {createHash,randomUUID} from 'node:crypto';
import {mkdir,readFile,writeFile,readdir,lstat,unlink} from 'node:fs/promises';
import {resolve} from 'node:path';
import {zipSync} from 'fflate';
import {z} from 'zod/v4';
import type {DesignDocument} from '@outdeck/design-model';
import {DesignError} from './design-core.js';

export const deliverySchema=z.object({name:z.literal('export_design'),format:z.enum(['png','jpeg','webp','svg','pdf','pptx','outdeck']),artboard_ids:z.array(z.string().max(160)).min(1).max(MAX_ARTBOARDS).optional(),all_artboards:z.boolean().default(false),scale:z.number().min(.1).max(8).default(1),quality:z.number().int().min(1).max(100).default(90),background:z.string().regex(/^(transparent|#[a-f\d]{6}([a-f\d]{2})?)$/i).optional()}).strict();
export type DeliveryInput=z.infer<typeof deliverySchema>;
export interface DesignArtifact {id:string;message_id:string;uri:string;filename:string;format:string;source_version:number;bytes:number;sha256:string;fidelity:string;warnings:unknown[];expires_at:string;}
type StoredArtifact=DesignArtifact&{actor_id:string;design_id:string;mime:string};
export type DesignRender=(body:Record<string,unknown>)=>Promise<{data:Buffer;receipt:string}>;
const UUID=/^[a-f\d]{8}-[a-f\d]{4}-[1-8][a-f\d]{3}-[89ab][a-f\d]{3}-[a-f\d]{12}$/i;
const root=()=>resolve(process.env.OUTDECK_STORAGE_ROOT??'/app/storage','design-exports');
const digest=(data:Buffer)=>createHash('sha256').update(data).digest('hex');
const failure=(message:string)=>new DesignError(422,'DESIGN_DELIVERY_INPUT',message);
let writer:Promise<unknown>=Promise.resolve();
async function exclusive<T>(fn:()=>Promise<T>):Promise<T>{const next=writer.then(fn,fn);writer=next.catch(()=>{});return next;}
/** Only this cache's UUID manifests/data are expired. Original assets and documents are never touched. */
async function cacheUsage(){
 const directory=root();await mkdir(directory,{recursive:true,mode:0o700});let bytes=0;
 for(const name of await readdir(directory)){
  if(!name.endsWith('.json')||!UUID.test(name.slice(0,-5)))continue;
  const path=resolve(directory,name);if(!(await lstat(path)).isFile())continue;
  try{const item=JSON.parse(await readFile(path,'utf8')) as StoredArtifact;
   if(item.id!==name.slice(0,-5)||!UUID.test(item.id)||!UUID.test(item.design_id))continue;
   const data=resolve(directory,item.id+'.data');const info=await lstat(data).catch(()=>null);if(info&&!info.isFile())continue;
   if(Date.parse(item.expires_at)<Date.now()){await unlink(data).catch(()=>{});await unlink(path);continue;}
   bytes+=info?.size??0;
  }catch{/* Invalid entries are not deleted. */}
 }
 // Include orphan data in the quota instead of silently ignoring disk consumption.
 let total=0;for(const name of await readdir(directory))if(name.endsWith('.data')&&UUID.test(name.slice(0,-5))){const file=resolve(directory,name),info=await lstat(file);if(info.isFile()){if(info.mtimeMs<Date.now()-86400000){await unlink(file);continue;}total+=info.size;}}
 return Math.max(bytes,total);
}
export async function readDesignArtifact(designId:string,actorId:string,id:string){
 if(!UUID.test(id)||!UUID.test(designId))throw new DesignError(404,'DESIGN_DELIVERY_MISSING','Arquivo não encontrado.');
 const manifest=resolve(root(),id+'.json'),dataPath=resolve(root(),id+'.data');
 let item:StoredArtifact;
 try{if(!(await lstat(manifest)).isFile()||!(await lstat(dataPath)).isFile())throw Error();item=JSON.parse(await readFile(manifest,'utf8'));}catch{throw new DesignError(404,'DESIGN_DELIVERY_MISSING','Arquivo não encontrado.');}
 if(item.id!==id||item.design_id!==designId||item.actor_id!==actorId)throw new DesignError(404,'DESIGN_DELIVERY_MISSING','Arquivo não encontrado.');
 if(!(Date.parse(item.expires_at)>Date.now()))throw new DesignError(410,'DESIGN_DELIVERY_EXPIRED','O download expirou. Exporte novamente a versão atual.');
 const data=await readFile(dataPath);if(data.length!==item.bytes||digest(data)!==item.sha256)throw new DesignError(409,'DESIGN_DELIVERY_INTEGRITY','O arquivo não passou na verificação de integridade. Exporte novamente.');
 return {item,data};
}
export function designDeliveryIntent(message:string){
 const normalized=message.normalize('NFD').replace(/[\u0300-\u036f]/g,'').toLowerCase();
 const direct=/\b(?:export\w*|baixar|baixe|download)\b/.test(normalized);
 const concise=/^(?:eu\s+)?(?:quero|preciso|gere|mande|envie|salve|entregue|converta)\s+(?:(?:o|a|um|uma|este|esta|esse|essa|arquivo|resultado|projeto|design|isso|versao|copia|em|como|para)\s+)*(?:png|jpe?g|webp|svg|pdf|pptx|powerpoint|outdeck)\b/.test(normalized.trim());
 return !/\b(?:nao|nunca)\b.{0,24}\b(?:export|baix|download|quero|gere|salve|envie)/.test(normalized)&&(direct||concise);
}
export function deliveryFromMessage(message:string):DeliveryInput|undefined{
 if(!designDeliveryIntent(message))return;const text=message.toLowerCase();const match=/\b(png|jpe?g|webp|svg|pdf|pptx|powerpoint|outdeck)\b/.exec(text);if(!match)return;
 return deliverySchema.parse({name:'export_design',format:match[1]==='jpg'?'jpeg':match[1]==='powerpoint'?'pptx':match[1],all_artboards:/\b(?:tod[ao]s?|inteir[ao]|all)\b/i.test(text)});
}
export async function createDesignDelivery(document:DesignDocument,actorId:string,messageId:string,input:DeliveryInput,allowedBoards:string[],target:string|undefined,render:DesignRender,signal?:AbortSignal):Promise<DesignArtifact>{
 const all=document.artboards.map(b=>b.id),single=['png','jpeg','webp','svg'].includes(input.format);
 const boards=input.artboard_ids??(input.all_artboards||!single?allowedBoards:[target??allowedBoards[0]]);
 if(!boards.length||boards.length>MAX_ARTBOARDS||new Set(boards).size!==boards.length||boards.some(id=>!all.includes(id)||!allowedBoards.includes(id)))throw failure(`Escolha até ${MAX_ARTBOARDS} pranchetas dentro do alcance autorizado.`);
 if(input.format==='outdeck'&&boards.length!==all.length)throw failure('O projeto nativo contém o documento inteiro. Escolha o alcance Documento para exportá-lo.');
 const files:Record<string,Uint8Array>={},warnings:unknown[]=[];let fidelity='';let mime='application/octet-stream';
 const jobs=single?boards.map(id=>[id]):[boards];let exportedBytes=0;
 for(let index=0;index<jobs.length;index++){
  if(signal?.aborted)throw new DesignError(499,'DESIGN_CANCELLED','Exportação interrompida.');
  const result=await render({format:input.format,source_version:document.version,artboard_ids:input.format==='outdeck'?undefined:jobs[index],scale:input.scale,quality:input.quality,background:input.background});
  let receipt:any;try{receipt=JSON.parse(Buffer.from(result.receipt,'base64url').toString('utf8'));}catch{throw new DesignError(502,'DESIGN_DELIVERY_RECEIPT','O exportador não devolveu um comprovante válido.');}
  if(receipt.source_document_id!==document.id||receipt.source_version!==document.version||receipt.bytes!==result.data.length||receipt.sha256!==digest(result.data))throw new DesignError(502,'DESIGN_DELIVERY_RECEIPT','O arquivo não corresponde à versão ou ao comprovante do exportador.');
  exportedBytes+=result.data.length;if(exportedBytes>64*1024*1024)throw new DesignError(413,'DESIGN_DELIVERY_LIMIT','A exportação ultrapassou 64 MB. Reduza a escala ou o número de pranchetas.');
  files[`outdeck-${String(index+1).padStart(2,'0')}.${input.format}`]=result.data;warnings.push(...(receipt.warnings??[]));fidelity=String(receipt.fidelity??'unknown');mime=String(receipt.content_type??mime);
 }
 const data=jobs.length>1?Buffer.from(zipSync(files,{level:0})):Buffer.from(Object.values(files)[0]);
 if(data.length>64*1024*1024)throw new DesignError(413,'DESIGN_DELIVERY_LIMIT','O arquivo ultrapassou 64 MB.');
 if(input.format==='outdeck')warnings.push({code:'EXTERNAL_ASSET_REFERENCES',message:'O projeto nativo mantém referências aos recursos do servidor; não é um pacote portátil com todas as imagens e fontes.'});
 const id=randomUUID(),extension=jobs.length>1?'zip':input.format,filename=`outdeck-v${document.version}.${extension}`;
 const item:StoredArtifact={id,message_id:messageId,uri:`/api/v1/designs/${document.id}/exports/${id}`,filename,format:extension,source_version:document.version,bytes:data.length,sha256:digest(data),fidelity,warnings:warnings.slice(0,20),expires_at:new Date(Date.now()+86400000).toISOString(),actor_id:actorId,design_id:document.id,mime:jobs.length>1?'application/zip':mime};
 await exclusive(async()=>{
  const usage=await cacheUsage();if(usage+data.length>256*1024*1024)throw new DesignError(507,'DESIGN_DELIVERY_QUOTA','O cache de downloads atingiu 256 MB. Aguarde a expiração dos arquivos ou use o painel de exportação.');
  if(signal?.aborted)throw new DesignError(499,'DESIGN_CANCELLED','Exportação interrompida.');
  await writeFile(resolve(root(),id+'.data'),data,{flag:'wx',mode:0o600});
  try{await writeFile(resolve(root(),id+'.json'),JSON.stringify(item),{flag:'wx',mode:0o600});}catch(error){await unlink(resolve(root(),id+'.data')).catch(()=>{});throw error;}
 });
 const {actor_id,design_id,mime:contentType,...artifact}=item;return artifact;
}
