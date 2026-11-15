import {createHash} from 'node:crypto';
import {mkdtemp,realpath,readFile,lstat,rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join,dirname,basename,resolve} from 'node:path';
import type {DesignDocument} from '@outdeck/design-model';
import {loadDesignResources} from './design-resources.js';
import {DesignError,designBinary,runDesignProcess} from './design-core.js';
export interface DesignCapture {data:Buffer;width:number;height:number;sha256:string;receipt:string}
let queue:Promise<unknown>=Promise.resolve();
/** Same native exporter as the editor proofs/PDF. Capture bytes are validated
 * against their source/version/receipt before any visual inference. */
export async function captureDesignArtboard(document:DesignDocument,id:string,signal?:AbortSignal):Promise<DesignCapture>{
 const work=async()=>{
  const board=document.artboards.find(b=>b.id===id);if(!board)throw new DesignError(404,'DESIGN_CAPTURE_TARGET','A página da captura não existe.');
  const factor=Math.min(1,1200/Math.max(board.frame.w,board.frame.h)),width=Math.max(1,Math.round(board.frame.w*factor)),height=Math.max(1,Math.round(board.frame.h*factor));
  const assets=await loadDesignResources({...document,nodes:Object.fromEntries(Object.entries(document.nodes).filter(([,n])=>n.artboard_id===id))});
  const base=await realpath(tmpdir()),directory=await mkdtemp(join(base,'outdeck-capture-')),output=join(directory,'capture.png');
  try{
   const result=await runDesignProcess(designBinary('export'),{document,format:'png',artboard_ids:[id],width,height,assets},['--output',output],signal,90000),r=result.receipt,info=await lstat(output);
   if(result.path!==output||!r||r.source_document_id!==document.id||r.source_version!==document.version||r.content_type!=='image/png'||!info.isFile()||info.isSymbolicLink()||info.size<=0||info.size>12*1024*1024)throw new DesignError(502,'DESIGN_CAPTURE_RECEIPT','A captura não corresponde ao documento salvo.');
   const data=await readFile(output),sha256=createHash('sha256').update(data).digest('hex');
   if(data.length<33||!data.subarray(0,8).equals(Buffer.from([137,80,78,71,13,10,26,10]))||data.readUInt32BE(16)!==width||data.readUInt32BE(20)!==height||r.sha256!==sha256||r.bytes!==data.length)throw new DesignError(502,'DESIGN_CAPTURE_RECEIPT','Os bytes da captura não correspondem ao comprovante.');
   return{data,width,height,sha256,receipt:Buffer.from(JSON.stringify(r)).toString('base64url')};
  }finally{const actual=await realpath(directory);if(actual!==resolve(directory)||dirname(actual)!==base||!basename(actual).startsWith('outdeck-capture-'))throw new DesignError(500,'DESIGN_CAPTURE_PATH','Diretório da captura inválido.');await rm(actual,{recursive:true,force:true,maxRetries:3,retryDelay:100});}
 };
 const result=queue.then(work,work);queue=result.catch(()=>{});return result;
}
