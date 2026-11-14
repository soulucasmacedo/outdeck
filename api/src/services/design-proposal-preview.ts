import {MAX_ARTBOARDS} from './design-limits.js';
import {createHash} from 'node:crypto';
import {mkdtemp,realpath,readFile,lstat,rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join,dirname,basename,resolve} from 'node:path';
import type {DesignDocument} from '@outdeck/design-model';
import type {DesignProposalPreview} from './design-proposals.js';
import {createDesignDelivery,deliverySchema} from './design-delivery.js';
import {loadDesignResources} from './design-resources.js';
import {DesignError,designBinary,runDesignProcess} from './design-core.js';

let queue:Promise<unknown>=Promise.resolve();
async function serial<T>(work:()=>Promise<T>){const next=queue.then(work,work);queue=next.catch(()=>{});return next;}

/** Render the prepared document, never the current persisted artwork. Artifacts
 * reuse the authenticated actor/document cache and expire after 24 hours. */
export async function createProposalPreviews(document:DesignDocument,actorId:string,messageId:string,boardIds:string[],signal?:AbortSignal):Promise<DesignProposalPreview[]>{
 if(!boardIds.length||boardIds.length>MAX_ARTBOARDS||new Set(boardIds).size!==boardIds.length||boardIds.some(id=>!document.artboards.some(board=>board.id===id)))throw new DesignError(422,'DESIGN_PROPOSAL_PREVIEW','Escolha as páginas preparadas para esta proposta.');
 return serial(async()=>{
  const previews:DesignProposalPreview[]=[];
  for(const id of boardIds){
   if(signal?.aborted)throw new DesignError(499,'DESIGN_CANCELLED','Prévia interrompida.');
   const board=document.artboards.find(board=>board.id===id)!,factor=Math.min(1,960/Math.max(board.frame.w,board.frame.h)),width=Math.max(1,Math.round(board.frame.w*factor)),height=Math.max(1,Math.round(board.frame.h*factor));
   const assetDocument={...document,nodes:Object.fromEntries(Object.entries(document.nodes).filter(([,node])=>node.artboard_id===id))},assets=await loadDesignResources(assetDocument);
   const artifact=await createDesignDelivery(document,actorId,messageId,deliverySchema.parse({name:'export_design',format:'png',artboard_ids:[id]}),[id],id,async()=>{
    const base=await realpath(tmpdir()),directory=await mkdtemp(join(base,'outdeck-proof-')),output=join(directory,'proof');
    try{
     const result=await runDesignProcess(designBinary('export'),{document,format:'png',artboard_ids:[id],width,height,assets},['--output',output],signal,90000),receipt=result.receipt,info=await lstat(output);
     if(result.path!==output||!receipt||receipt.content_type!=='image/png'||receipt.extension!=='png'||!info.isFile()||info.isSymbolicLink()||info.size<=0||info.size>12*1024*1024)throw new DesignError(502,'DESIGN_PROPOSAL_PREVIEW','Não foi possível confirmar a imagem da proposta.');
     const data=await readFile(output);
     if(data.length<33||!data.subarray(0,8).equals(Buffer.from([137,80,78,71,13,10,26,10]))||data.readUInt32BE(16)!==width||data.readUInt32BE(20)!==height||createHash('sha256').update(data).digest('hex')!==receipt.sha256)throw new DesignError(502,'DESIGN_PROPOSAL_PREVIEW','A prévia não corresponde à imagem renderizada.');
     return{data,receipt:Buffer.from(JSON.stringify(receipt)).toString('base64url')};
    }finally{
     const actual=await realpath(directory);if(dirname(actual)!==base||!basename(actual).startsWith('outdeck-proof-')||actual!==resolve(directory))throw new DesignError(500,'DESIGN_PROPOSAL_PREVIEW','Diretório temporário inválido.');
     await rm(actual,{recursive:true,force:true,maxRetries:3,retryDelay:100});
    }
   },signal);
   previews.push({artboard_id:id,title:board.name,width,height,artifact});
  }
  return previews;
 });
}
