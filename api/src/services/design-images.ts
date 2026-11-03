import {randomUUID} from 'node:crypto';
import type {Asset,Frame,Operation} from '@outdeck/design-model';
import type {DesignToolContext} from './design-tool-types.js';
import {readBriefingImage} from './design-briefing-store.js';
import {DesignError} from './design-core.js';
import {saveDesignAsset} from './design-assets.js';
import {removeDesignBackground} from './design-cutout.js';
export function referencePlacementAuthorized(message:string){const text=message.normalize('NFD').replace(/[\u0300-\u036f]/g,'').toLowerCase();if(/\b(?:nao|sem)\s+(?:insira|inserir|coloque|colocar|adicione|adicionar)|\b(?:apenas|somente|so)\s+(?:como\s+)?referencia|como referencia/.test(text))return false;return /\b(?:insira|inserir|coloque|colocar|adicione|adicionar)\b.{0,60}\b(?:foto|imagem|anexo|original)\b/.test(text)||/\b(?:foto|imagem|anexo)\b.{0,60}\b(?:como fundo|na arte|no design|na pagina|no slide|slide todo|tela toda)\b/.test(text);}
export async function resolveDesignImage(input:{source:'reference'|'pexels'|'texture'|'existing';id:string},context:Pick<DesignToolContext,'document'|'principal'|'message'|'media'|'canImportPhoto'>):Promise<Asset>{
 let asset:Asset;
 if(input.source==='reference'){
  if(!referencePlacementAuthorized(context.message))throw new DesignError(422,'DESIGN_REFERENCE_PLACEMENT','A referência orienta o briefing. Para inserir a imagem original, peça explicitamente sua inclusão na arte.');
  const image=await readBriefingImage(context.document().id,context.principal,input.id);const extension=image.mime==='image/png'?'png':image.mime==='image/webp'?'webp':'jpg';
  asset=await saveDesignAsset(image.data,extension,image.mime,{source:'user-image',name:image.name,reference_id:image.id});
 }else if(input.source==='existing'){
  const existing=context.document().assets[input.id];if(!existing||existing.kind!=='image')throw new DesignError(404,'DESIGN_ASSET_MISSING','A imagem não está registrada neste documento.');asset=existing;
 }else{
  if(!context.media)throw new DesignError(503,'DESIGN_MEDIA_UNAVAILABLE','O catálogo de imagens está indisponível.');let media:any;
  if(input.source==='pexels'){const photo=Number(input.id);if(!Number.isSafeInteger(photo)||!context.canImportPhoto?.(photo))throw new DesignError(422,'DESIGN_IMAGE_SEARCH','Pesquise no Pexels antes de importar uma foto.');media=await context.media('POST','/api/v1/media/pexels/import',{photoId:photo});}
  else{const response=await context.media('POST','/api/v1/media/cloudinary/import',{assetIds:[input.id]});media=response.assets?.[0];if(!media)throw new DesignError(422,'DESIGN_TEXTURE_MISSING','A textura não foi importada pelo catálogo.');}
  if(!/^[a-f\d-]{36}$/i.test(media.asset_id))throw new DesignError(502,'DESIGN_MEDIA_FORMAT','O catálogo retornou uma imagem sem identificador válido.');
  asset={id:media.asset_id,kind:'image',uri:`/api/v1/media/assets/${media.asset_id}`,media_type:/\.png$/i.test(media.storage_key)?'image/png':/\.webp$/i.test(media.storage_key)?'image/webp':'image/jpeg',metadata:{source:input.source,source_id:input.id,alt:media.alt_text??'',photographer:media.photographer??'',photographer_url:media.photographer_url??'',source_url:media.source_url??''}};
 }
 return asset;
}
export async function prepareDesignImage(input:{source:'reference'|'pexels'|'texture'|'existing';id:string;artboard_id?:string;frame?:Frame;fit?:'cover'|'contain'|'stretch';opacity?:number;behind?:boolean;remove_background?:boolean;edge_feather?:number;edge_erode?:number},context:DesignToolContext){
 if(Boolean(input.artboard_id)!==Boolean(input.frame))throw new DesignError(422,'DESIGN_IMAGE_INPUT','Informe prancheta e quadro juntos para inserir.');
 if(input.artboard_id&&!context.allowedBoards().includes(input.artboard_id))throw new DesignError(422,'DESIGN_TOOL_SCOPE','A imagem está fora do alcance autorizado.');
 let asset=await resolveDesignImage(input,context);const operations:Operation[]=[{op:'asset.put',asset}];
 if(input.remove_background){asset=await removeDesignBackground(context.document(),asset,{feather:input.edge_feather,erode:input.edge_erode},context.signal);operations.push({op:'asset.put',asset});}
 if(input.artboard_id&&input.frame)operations.push({op:'node.add',node:{id:'image:'+randomUUID(),kind:'image',artboard_id:input.artboard_id,frame:input.frame,z_index:input.behind?-10000:100,image:{asset_id:asset.id,fit:input.fit??'cover'},style:{opacity:input.opacity??(input.source==='texture'?.18:1)},metadata:{semantic_role:input.source==='texture'?'texture':'image',source:input.source}}});
 const result=await context.apply(operations,input.artboard_id?'Inserir imagem':'Registrar imagem para a composição');return {...result,asset_id:asset.id,width:asset.width,height:asset.height,foreground_bounds:(asset.metadata?.processing as any)?.foreground_bounds,warnings:(asset.metadata?.processing as any)?.warnings??[],photographer:asset.metadata?.photographer,source_url:asset.metadata?.source_url,message:input.artboard_id?'Imagem inserida na arte com origem preservada.':'Imagem registrada para a composição; use o asset_id retornado.'};
}
