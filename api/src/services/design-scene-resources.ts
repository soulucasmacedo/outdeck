import type {Asset,DesignDocument,Font,Operation} from '@outdeck/design-model';
import {registerDesignFont} from './design-fonts.js';
import {registerSvg} from './design-svg.js';
import {scenePlanSchema,type ScenePlan} from './design-scene.js';
import {DesignError} from './design-core.js';

/** Resolve a declarative scene in one proposal. Does not mutate the document or
 * run a model. SVG files use validated, content-addressed storage; resource
 * operations are only committed with the approved scene. */
export async function prepareSceneResources(document:DesignDocument,raw:ScenePlan,resolveImage?:(input:{source:'reference'|'pexels'|'texture';id:string})=>Promise<Asset>){
  const scene=scenePlanSchema.parse(raw),operations:Operation[]=[],aliases=new Map<string,string>();
  const prepared={...document,assets:{...document.assets},fonts:{...document.fonts}};
  const addAsset=(asset:Asset)=>{
    const existing=prepared.assets[asset.id];
    if(existing){
      if(existing.kind!==asset.kind||existing.uri!==asset.uri||(existing.metadata?.sha256&&existing.metadata.sha256!==asset.metadata?.sha256))throw new DesignError(409,'DESIGN_SCENE_RESOURCE_CONFLICT','Um recurso existente usa o mesmo ID com outra origem. Preservei o recurso do documento.');
      return;
    }
    prepared.assets[asset.id]=asset;operations.push({op:'asset.put',asset});
  };
  const addFont=(font:Font)=>{
    const existing=prepared.fonts[font.id];
    if(existing){
      if(existing.asset_id!==font.asset_id||existing.family!==font.family||existing.weight!==font.weight||existing.style!==font.style)throw new DesignError(409,'DESIGN_SCENE_RESOURCE_CONFLICT','Uma fonte existente usa o mesmo ID com outra definição. Preservei a tipografia do documento.');
      return;
    }
    prepared.fonts[font.id]=font;operations.push({op:'font.put',font});
  };
  for(const variant of new Set(scene.resources?.fonts??[])){
    const font=await registerDesignFont(variant);
    for(const operation of font.operations){if(operation.op==='asset.put')addAsset(operation.asset);else if(operation.op==='font.put')addFont(operation.font);}
  }
  for(const item of scene.resources?.svgs??[]){
    if(aliases.has(item.id))throw new DesignError(422,'DESIGN_SCENE_RESOURCE_ID','Cada SVG da cena precisa de um alias único.');
    const asset=await registerSvg(item.svg,{source:'scene-generated-svg'});addAsset(asset);aliases.set(item.id,asset.id);
  }
  for(const item of scene.resources?.images??[]){
    if(aliases.has(item.id))throw new DesignError(422,'DESIGN_SCENE_RESOURCE_ID','Os aliases de imagens e SVGs devem ser únicos.');
    let asset:Asset|undefined;
    if(item.source==='existing')asset=document.assets[item.source_id];
    else{
      if(!resolveImage)throw new DesignError(503,'DESIGN_MEDIA_UNAVAILABLE','O recurso precisa ser importado por uma fonte autorizada.');
      asset=await resolveImage({source:item.source,id:item.source_id});
    }
    if(!asset||asset.kind!=='image')throw new DesignError(422,'DESIGN_SCENE_RESOURCE_ID','A imagem declarada não existe ou não pertence ao documento.');
    addAsset(asset);aliases.set(item.id,asset.id);
  }
  for(const board of scene.artboards)for(const node of board.nodes){
    if(!node.asset_ref)continue;
    const asset=aliases.get(node.asset_ref);
    if(node.kind!=='image'||!asset||(node.asset_id&&node.asset_id!==asset))throw new DesignError(422,'DESIGN_SCENE_RESOURCE_ID','asset_ref deve apontar para uma imagem ou SVG declarado e ser usado em um objeto de imagem.');
    node.asset_id=asset;delete node.asset_ref;
  }
  // Approval uses cached server-built resource operations, not another import.
  if(scene.resources)scene.resources.images=[];
  return {scene,document:prepared,operations};
}
