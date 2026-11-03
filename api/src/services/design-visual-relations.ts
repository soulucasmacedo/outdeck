import type {DesignDocument,Frame,Node} from '@outdeck/design-model';
import {compositionIntentSchema} from './design-composition-intent.js';
import {designNodeBounds,type DesignIssue} from './design-review.js';
import {designTextInkBounds} from './design-text-conversion.js';
import {CUTOUT_MODEL_SHA} from './design-cutout.js';

function foreground(document:DesignDocument,node:Node):Frame|undefined {
 if(node.kind!=='image')return;
 const asset=document.assets[node.image.asset_id],processing=asset?.metadata?.processing as any,bounds=processing?.foreground_bounds;
 if(processing?.model_sha256!==CUTOUT_MODEL_SHA||!bounds||![bounds.x,bounds.y,bounds.w,bounds.h,asset?.width,asset?.height].every(value=>typeof value==='number'&&Number.isFinite(value))||bounds.x<0||bounds.y<0||bounds.w<=0||bounds.h<=0||bounds.x+bounds.w>1.001||bounds.y+bounds.h>1.001||!asset?.width||!asset.height)return;
 const iw=asset.width,ih=asset.height,crop=node.image.crop??{x:0,y:0,w:1,h:1},sw=iw*crop.w,sh=ih*crop.h;
 if(sw<=0||sh<=0)return;
 const fit=node.image.fit??'cover',scale=fit==='contain'?Math.min(node.frame.w/sw,node.frame.h/sh):Math.max(node.frame.w/sw,node.frame.h/sh),sx=fit==='stretch'?node.frame.w/sw:scale,sy=fit==='stretch'?node.frame.h/sh:scale;
 const dx=(node.frame.w-sw*sx)/2-crop.x*iw*sx,dy=(node.frame.h-sh*sy)/2-crop.y*ih*sy;
 const pad=2+Math.max(0,Number(processing.feather)||0)*3;
 const x=Math.max(0,dx+(bounds.x*iw-pad)*sx),y=Math.max(0,dy+(bounds.y*ih-pad)*sy),right=Math.min(node.frame.w,dx+((bounds.x+bounds.w)*iw+pad)*sx),bottom=Math.min(node.frame.h,dy+((bounds.y+bounds.h)*ih+pad)*sy);
 return{x,y,w:Math.max(0,right-x),h:Math.max(0,bottom-y)};
}
function world(document:DesignDocument,node:Node,local:Frame){return designNodeBounds(document,{...node,frame:{x:node.frame.x+local.x,y:node.frame.y+local.y,w:local.w,h:local.h}} as Node);}
function supported(document:DesignDocument,node:Node){
 const seen=new Set<string>();let current:Node|undefined=node;
 while(current){if(seen.has(current.id)||current.visible===false||(current.style?.opacity??1)===0||current.style?.effects?.length)return false;seen.add(current.id);current=current.parent_id?document.nodes[current.parent_id]:undefined;}
 return !node.rotation;
}

/** Negative check only: disjoint conservative glyph/matte bounds disprove a
 * claimed overlap. Intersecting bounds do not prove a successful visual effect
 * or artistic quality. Unsupported effects are left for pixel inspection. */
export async function reviewVisualRelations(document:DesignDocument,boards:string[],signal?:AbortSignal){
 const issues:DesignIssue[]=[],glyphs=new Map<string,Promise<Frame>>();
 for(const board of document.artboards.filter(board=>boards.includes(board.id))){
  const intent=compositionIntentSchema.safeParse(board.metadata?.composition_intent);if(!intent.success)continue;
  for(const relation of intent.data.overlaps){
   const a=document.nodes[board.id+':'+relation.front],b=document.nodes[board.id+':'+relation.back];if(!a||!b||!supported(document,a)||!supported(document,b))continue;
   const fa=foreground(document,a),fb=foreground(document,b);if(!fa&&!fb)continue;
   const bounds=async(node:Node,matte:Frame|undefined)=>{
    if(matte)return world(document,node,matte);
    if(node.kind!=='text')return undefined;
    if(!glyphs.has(node.id))glyphs.set(node.id,designTextInkBounds(document,node,signal));
    return world(document,node,await glyphs.get(node.id)!);
   };
   try{
    const boxA=await bounds(a,fa),boxB=await bounds(b,fb);if(!boxA||!boxB)continue;
    if(Math.min(boxA.x+boxA.w,boxB.x+boxB.w)<=Math.max(boxA.x,boxB.x)||Math.min(boxA.y+boxA.h,boxB.y+boxB.h)<=Math.max(boxA.y,boxB.y))issues.push({code:'COMPOSITION_VISIBLE_OVERLAP_MISSING',severity:'warning',artboard_id:board.id,node_id:a.id,message:`A sobreposição declarada entre ${relation.front} e ${relation.back} não alcança o primeiro plano recortado e os glifos reais. Os quadros se cruzam, mas o conteúdo fica separado; ajuste escala/posição/crop para realizar a relação solicitada, preservando o conteúdo.`});
   }catch(error){if(signal?.aborted)throw error;/* Do not invent a result for an unmeasurable visual treatment. */}
  }
 }
 return{review_type:'conservative_glyph_and_matte_bounds',pixel_review:false,issues};
}
