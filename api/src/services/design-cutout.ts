import {createHash} from 'node:crypto';
import {resolve} from 'node:path';
import type {Asset,DesignDocument} from '@outdeck/design-model';
import {DesignError,runDesignProcess} from './design-core.js';
import {loadDesignResources} from './design-resources.js';
import {saveDesignAsset} from './design-assets.js';

export const CUTOUT_MODEL_SHA='5600024376f572a557870a5eb0afb1e5961636bef4e1e22132025467d0f03333';
export type CutoutOptions={feather?:number;erode?:number};
const cache=new Map<string,Asset>(),pending=new Map<string,Promise<Asset>>();
let cliBusy=false;

async function imageWorker(payload:Record<string,unknown>,signal?:AbortSignal){
 const url=process.env.DESIGN_IMAGE_WORKER_URL,python=process.env.DESIGN_IMAGE_PYTHON;
 if(!url&&!python)throw new DesignError(503,'DESIGN_CUTOUT_UNAVAILABLE','O serviço de recorte ainda não está configurado. A imagem original foi preservada.');
 if(!url){
  if(cliBusy)throw new DesignError(429,'DESIGN_CUTOUT_BUSY','O processador de imagens está ocupado.');
  cliBusy=true;
  try{return await runDesignProcess(python!,payload,[resolve(process.env.DESIGN_IMAGE_WORKER_SCRIPT??resolve(__dirname,'../../../ops/design-images/worker.py'))],signal,180000);}
  catch(error){if(signal?.aborted)throw error;throw new DesignError(503,'DESIGN_CUTOUT_FAILED','Não foi possível concluir a segmentação. A foto original foi preservada.');}
  finally{cliBusy=false;}
 }
 const endpoint=new URL('/remove-background',url);
 if(!['http:','https:'].includes(endpoint.protocol)||endpoint.username||endpoint.password)throw new DesignError(503,'DESIGN_CUTOUT_CONFIG','Configuração inválida do serviço de imagem.');
 const headers:Record<string,string>={'Content-Type':'application/json'};
 if(process.env.DESIGN_IMAGE_WORKER_TOKEN)headers.Authorization='Bearer '+process.env.DESIGN_IMAGE_WORKER_TOKEN;
 const timeout=AbortSignal.timeout(180000),response=await fetch(endpoint,{method:'POST',headers,body:JSON.stringify(payload),redirect:'error',signal:signal?AbortSignal.any([signal,timeout]):timeout}).catch(()=>{throw new DesignError(503,'DESIGN_CUTOUT_NETWORK','O recorte não foi concluído. A imagem original foi preservada.');});
 if(!response.ok){await response.body?.cancel();throw new DesignError(response.status===429?429:503,'DESIGN_CUTOUT_FAILED',response.status===429?'O processador de imagens está ocupado.':'Não foi possível concluir o recorte. A imagem original foi preservada.');}
 const reader=response.body?.getReader();if(!reader)throw new DesignError(502,'DESIGN_CUTOUT_RESPONSE','O serviço não retornou uma imagem.');
 const chunks:Buffer[]=[];let size=0;
 try{while(true){const part=await reader.read();if(part.done)break;size+=part.value.length;if(size>18*1024*1024){await reader.cancel();throw new DesignError(502,'DESIGN_CUTOUT_LIMIT','A imagem recortada excede o limite.');}chunks.push(Buffer.from(part.value));}return JSON.parse(Buffer.concat(chunks).toString('utf8'));}
 catch(error){if(error instanceof DesignError)throw error;throw new DesignError(502,'DESIGN_CUTOUT_RESPONSE','Resposta inválida do processador de imagens.');}
}

/** Real segmentation of an already authorized asset; no arbitrary URLs/files.
 * Source stays registered. A content-addressed derivative carries its provenance.
 * Concurrent identical requests share one local inference; approval caches bytes. */
export async function removeDesignBackground(document:DesignDocument,asset:Asset,options:CutoutOptions={},signal?:AbortSignal,worker=imageWorker):Promise<Asset>{
 if(asset.kind!=='image'||!['image/jpeg','image/png','image/webp'].includes(asset.media_type??''))throw new DesignError(422,'DESIGN_CUTOUT_INPUT','O recorte precisa de uma foto JPEG, PNG ou WebP registrada.');
 const feather=options.feather??0,erode=options.erode??0;
 if(!Number.isFinite(feather)||feather<0||feather>3||!Number.isInteger(erode)||erode<0||erode>2)throw new DesignError(422,'DESIGN_CUTOUT_OPTIONS','Use suavização de 0 a 3 px e contração de 0 a 2 px.');
 const sourceDocument={...document,assets:{...document.assets,[asset.id]:asset},nodes:{source:{id:'source',artboard_id:document.artboards[0]?.id??'source',kind:'image' as const,frame:{x:0,y:0,w:1,h:1},image:{asset_id:asset.id}}}};
 const resources=await loadDesignResources(sourceDocument),bytes=Buffer.from(resources[asset.id],'base64'),sourceSha=createHash('sha256').update(bytes).digest('hex');
 const key=[resolve(process.env.OUTDECK_STORAGE_ROOT??'/app/storage'),document.id,asset.id,sourceSha,CUTOUT_MODEL_SHA,feather,erode].join(':');
 if(cache.has(key))return structuredClone(cache.get(key)!);if(pending.has(key))return structuredClone(await pending.get(key)!);
 const job=(async()=>{
  const result=await worker({image:bytes.toString('base64'),feather,erode},signal);
  if(result.ok!==true||result.model!=='birefnet-general-lite'||result.model_sha256!==CUTOUT_MODEL_SHA||typeof result.png!=='string'||result.png.length>16*1024*1024||![result.transparent_fraction,result.opaque_fraction].every(value=>typeof value==='number'&&Number.isFinite(value)&&value>=0&&value<=1))throw new DesignError(502,'DESIGN_CUTOUT_RESPONSE','O serviço não confirmou uma imagem do modelo verificado.');
  const png=Buffer.from(result.png,'base64');
  if(png.length<33||!png.subarray(0,8).equals(Buffer.from([137,80,78,71,13,10,26,10])))throw new DesignError(502,'DESIGN_CUTOUT_RESPONSE','O recorte retornado não é PNG.');
  const width=png.readUInt32BE(16),height=png.readUInt32BE(20);
  if(!width||!height||width*height>20_000_000||width!==result.width||height!==result.height||![4,6].includes(png[25]))throw new DesignError(502,'DESIGN_CUTOUT_RESPONSE','O recorte precisa preservar dimensões válidas e transparência real.');
  const {loadImage,createCanvas}=await import('@napi-rs/canvas');
  try{
   const image=await loadImage(png),sample=createCanvas(Math.min(width,128),Math.min(height,128)),context=sample.getContext('2d');context.drawImage(image,0,0,sample.width,sample.height);
   const pixels=context.getImageData(0,0,sample.width,sample.height).data;let transparent=0;for(let i=3;i<pixels.length;i+=4)if(pixels[i]<8)transparent++;
   if(result.transparent_fraction>.01&&transparent/(sample.width*sample.height)<.002)throw Error('The alpha channel does not match the claimed matte');
  }catch{throw new DesignError(502,'DESIGN_CUTOUT_RESPONSE','O PNG retornado não confirmou o recorte transparente.');}
  const derivative=await saveDesignAsset(png,'png','image/png',{...asset.metadata,source:'background-removal',source_asset_id:asset.id,source_sha256:sourceSha,processing:{operation:'remove_background',model:result.model,model_sha256:CUTOUT_MODEL_SHA,feather,erode,transparent_fraction:result.transparent_fraction,opaque_fraction:result.opaque_fraction,...(result.foreground_bounds?{foreground_bounds:result.foreground_bounds}:{}),warnings:result.warnings??[]}}, {width,height});
  if(cache.size>=100)cache.delete(cache.keys().next().value!);cache.set(key,derivative);return derivative;
 })();pending.set(key,job);
 try{return structuredClone(await job);}finally{pending.delete(key);}
}
