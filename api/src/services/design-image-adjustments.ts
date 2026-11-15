import {adjustImagePixels,validateImageAdjustments,isNeutralImageAdjustment,type Asset,type DesignDocument,type Operation} from '@outdeck/design-model';
import {createHash} from 'node:crypto';
import {createCanvas,loadImage} from '@napi-rs/canvas';
import {loadDesignResources} from './design-resources.js';
import {saveDesignAsset} from './design-assets.js';
import {DesignError} from './design-core.js';
export const IMAGE_ADJUSTMENT_KEY='outdeck.imageAdjustments';
const cache=new Map<string,Asset>();
export async function planImageAdjustments(document:DesignDocument,nodeId:string,value:unknown){
 const node=document.nodes[nodeId];if(!node||node.kind!=='image')throw new DesignError(422,'DESIGN_IMAGE_TARGET','Selecione uma imagem para ajustar.');
 let current:typeof node|undefined=node;while(current){if(current.locked)throw new DesignError(422,'DESIGN_LOCKED','Desbloqueie a imagem e seus grupos.');current=current.parent_id?document.nodes[current.parent_id] as typeof node:undefined;}
 if(document.artboards.find(b=>b.id===node.artboard_id)?.locked)throw new DesignError(422,'DESIGN_LOCKED','Desbloqueie a prancheta.');
 let parameters;try{parameters=validateImageAdjustments(value);}catch(error){throw new DesignError(422,'DESIGN_IMAGE_ADJUSTMENTS',error instanceof Error?error.message:'Ajustes inválidos.');}
 const previous=node.metadata?.[IMAGE_ADJUSTMENT_KEY] as any,sourceId=String(previous?.source_asset_id??node.image.asset_id),source=document.assets[sourceId];
 if(!source||source.kind!=='image')throw new DesignError(422,'DESIGN_IMAGE_SOURCE','A imagem original não está registrada.');
 let asset=source;
 if(!isNeutralImageAdjustment(parameters)){
  const resourceNode={...node,parent_id:undefined,visible:true,image:{...node.image,asset_id:sourceId}},resources=await loadDesignResources({...document,nodes:{[node.id]:resourceNode}}),bytes=Buffer.from(resources[sourceId]??'','base64');
  if(!bytes.length)throw new DesignError(422,'DESIGN_IMAGE_SOURCE','Os bytes da imagem original não estão disponíveis.');
  const key=createHash('sha256').update(process.env.OUTDECK_STORAGE_ROOT??'/app/storage').update(bytes).update(JSON.stringify(parameters)).digest('hex');
  const existing=cache.get(key);if(existing)asset=existing;
  else{
   const image=await loadImage(bytes),width=image.width,height=image.height;
   if(width>8192||height>8192||width*height>20_000_000)throw new DesignError(413,'DESIGN_IMAGE_SIZE','Use imagens de até 20 megapixels e 8192 pixels por lado.');
   const canvas=createCanvas(width,height),ctx=canvas.getContext('2d');ctx.drawImage(image,0,0);const pixels=ctx.getImageData(0,0,width,height),adjusted=adjustImagePixels(pixels.data,width,height,parameters);pixels.data.set(adjusted);ctx.putImageData(pixels,0,0);
   asset=await saveDesignAsset(canvas.toBuffer('image/png'),'png','image/png',{...source.metadata,source:'derived-image-adjustment',derived_from:sourceId,adjustment_hash:key,image_adjustments:parameters},{width,height});
   cache.set(key,asset);if(cache.size>64)cache.delete(cache.keys().next().value!);
  }
 }
 const operations:Operation[]=[];
 if(!document.assets[asset.id])operations.push({op:'asset.put',asset});
 if(previous||!isNeutralImageAdjustment(parameters))operations.push({op:'node.update',id:node.id,patch:{image:{...node.image,asset_id:asset.id},metadata:{...node.metadata,[IMAGE_ADJUSTMENT_KEY]:{version:1,source_asset_id:sourceId,parameters} as any}}});
 return{operations,summary:'Ajustar imagem',preview_asset:asset,source_asset:source};
}
