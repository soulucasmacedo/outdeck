import type {Asset,DesignDocument,Font,Operation} from '@outdeck/design-model';
import {registerDesignFont,googleFontFamilies} from './design-fonts.js';
import {registerSvg,sanitizeDesignSvg,catalogSvg} from './design-svg.js';
import {scenePlanSchema,type ScenePlan} from './design-scene.js';
import {DesignError} from './design-core.js';
import {removeDesignBackground} from './design-cutout.js';

/** A model may refer to a resource proposed earlier in this turn as existing.
 * Restore only exact, sanitized SVG declarations, never invented IDs or URLs.
 * This memory is local to a turn and does not imply a committed asset. */
export type SceneSvgResource=NonNullable<ScenePlan['resources']>['svgs'][number];
async function resolveSvg(item:SceneSvgResource,ink='#24312A'){
 if(item.catalog_id){const source=await catalogSvg(item.catalog_id,item.variant);return {svg:source.svg.replace(/currentColor/g,item.color??ink),metadata:{source:source.row.source,catalog_id:source.row.id,license:source.row.license}};}
 return {svg:sanitizeDesignSvg(item.svg!).svg.replace(/currentColor/g,item.color??ink),metadata:{source:'scene-generated-svg'}};
}
export async function recoverSceneSvgs(scene:ScenePlan,document:DesignDocument,memory:Map<string,SceneSvgResource>):Promise<void>{
 const local=new Map<string,SceneSvgResource>();
 for(const item of scene.resources?.svgs??[]){await resolveSvg(item,scene.direction.palette.ink);local.set(item.id,{...item});}
 const recovered:SceneSvgResource[]=[];
 const resources=scene.resources;
 if(resources)resources.images=(resources.images??[]).filter(item=>{
  if(item.source!=='existing'||document.assets[item.source_id]||local.has(item.id)||!memory.has(item.source_id))return true;
  const source={...memory.get(item.source_id)!,id:item.id};recovered.push(source);local.set(item.id,source);return false;
 });
 const declared=new Set([...(resources?.svgs??[]).map(item=>item.id),...(resources?.images??[]).map(item=>item.id),...recovered.map(item=>item.id)]);
 for(const node of scene.artboards.flatMap(board=>board.nodes)){
  const alias=node.asset_ref??node.asset_id;
  if(alias&&!document.assets[alias]&&!declared.has(alias)&&memory.has(alias)){
   recovered.push({...memory.get(alias)!,id:alias});declared.add(alias);
  }
 }
 if(recovered.length){scene.resources??={fonts:[],svgs:[],images:[]};scene.resources.svgs??=[];scene.resources.svgs.push(...recovered);}
 for(const [id,source]of local)memory.set(id,source);
}

/** Resolve a declarative scene in one proposal. Does not mutate the document or
 * run a model. SVG files use validated, content-addressed storage; resource
 * operations are only committed with the approved scene. */
export async function prepareSceneResources(document:DesignDocument,raw:ScenePlan,resolveImage?:(input:{source:'reference'|'pexels'|'texture';id:string})=>Promise<Asset>,cutout=removeDesignBackground,signal?:AbortSignal){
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
  const catalogIds=new Set(googleFontFamilies.flatMap(family=>family.variants.map(variant=>variant.id))),fontIds=new Set((scene.resources?.fonts??[]).filter(id=>!prepared.fonts[id]));
  // A real catalog variant explicitly selected on text is an unambiguous font
  // request. Accept its bare ID as well as the canonical font: namespace.
  const canonicalFont=(id:string|undefined)=>{
    if(!id||prepared.fonts[id])return id;
    const variant=id.startsWith('font:')?id.slice(5):id;
    if(!catalogIds.has(variant))return id;
    fontIds.add(variant);return 'font:'+variant;
  };
  scene.direction.font_id=canonicalFont(scene.direction.font_id);
  for(const board of scene.artboards)for(const node of board.nodes)if(node.kind==='text')node.font_id=canonicalFont(node.font_id);
  if(fontIds.size>8)throw new DesignError(422,'DESIGN_SCENE_FONT_LIMIT','Use até oito variantes por composição.');
  for(const variant of fontIds){
    const font=await registerDesignFont(variant);
    for(const operation of font.operations){if(operation.op==='asset.put')addAsset(operation.asset);else if(operation.op==='font.put')addFont(operation.font);}
  }
  for(const item of scene.resources?.svgs??[]){
    if(aliases.has(item.id))throw new DesignError(422,'DESIGN_SCENE_RESOURCE_ID','Cada SVG da cena precisa de um alias único.');
    const source=await resolveSvg(item,scene.direction.palette.ink),asset=await registerSvg(source.svg,source.metadata);addAsset(asset);aliases.set(item.id,asset.id);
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
    addAsset(asset);
    if(item.remove_background){asset=await cutout(prepared,asset,{feather:item.edge_feather,erode:item.edge_erode},signal);addAsset(asset);}
    aliases.set(item.id,asset.id);
  }
  for(const board of scene.artboards)for(const node of board.nodes){
    // Some native-function models put the declared local image alias in
    // asset_id. Resolve only an exact alias with no existing native asset of
    // that name; never guess a source, UUID or search result.
    if(!node.asset_ref&&node.asset_id&&aliases.has(node.asset_id)&&!prepared.assets[node.asset_id]){node.asset_ref=node.asset_id;delete node.asset_id;}
    if(node.image_style?.opacity!==undefined){
      const opacity=node.image_style.opacity;if(typeof opacity!=='number'||opacity<0||opacity>1||(node.style?.opacity!==undefined&&node.style.opacity!==opacity))throw new DesignError(422,'DESIGN_SCENE_IMAGE_STYLE','A opacidade precisa ser um valor coerente entre 0 e 1.');
      node.style={...node.style,opacity};delete node.image_style.opacity;
    }
    if(!node.asset_ref)continue;
    // Accept the unambiguous namespace notation used by some native-function
    // models. A referenced SVG is an image asset, not a path with no commands.
    if(!aliases.has(node.asset_ref)&&/^svg:/.test(node.asset_ref)&&aliases.has(node.asset_ref.slice(4)))node.asset_ref=node.asset_ref.slice(4);
    const asset=aliases.get(node.asset_ref);
    if(node.kind==='path'&&!node.commands?.length&&asset&&prepared.assets[asset]?.media_type==='image/svg+xml')node.kind='image';
    if(node.kind!=='image'||!asset||(node.asset_id&&node.asset_id!==asset))throw new DesignError(422,'DESIGN_SCENE_RESOURCE_ID','asset_ref deve apontar para uma imagem ou SVG declarado e ser usado em um objeto de imagem.');
    node.asset_id=asset;delete node.asset_ref;
  }
  // Approval uses cached server-built resource operations, not another import.
  if(scene.resources)scene.resources.images=[];
  return {scene,document:prepared,operations};
}
