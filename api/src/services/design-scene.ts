import {MAX_ARTBOARDS} from './design-limits.js';
import {z} from 'zod/v3';
import type {Artboard,DesignDocument,Node,NodeStyle,Operation,Paint,PathData,TextRun} from '@outdeck/design-model';
import {directionSchema} from './design-proposals.js';
import {DesignError} from './design-core.js';
import {compositionIntentSchema,compositionLayers} from './design-composition-intent.js';
const id=z.string().regex(/^[a-zA-Z0-9_-]{1,80}$/),number=z.number().finite();
const color=z.string().regex(/^#[a-f\d]{6}([a-f\d]{2})?$/i);
export const sceneSvgSchema=z.object({id,svg:z.string().min(1).max(65536).optional(),catalog_id:z.string().min(1).max(160).optional(),variant:z.enum(['thin','light','regular','bold','fill','duotone','dark']).optional(),color:z.string().regex(/^#[a-f\d]{6}$/i).optional()}).strict().refine(value=>Boolean(value.svg)!==Boolean(value.catalog_id),'Declare SVG próprio ou catalog_id, não ambos.');
export const sceneNodeSchema=z.object({
 id,kind:z.preprocess(value=>value==='svg'?'image':value,z.enum(['rect','ellipse','text','path','image','group'])),
 box:z.tuple([number,number,number.positive().max(100000),number.positive().max(100000)]),
 parent:id.optional(),name:z.string().max(160).optional(),rotation:number.optional(),z_index:z.number().int().optional(),
 text:z.string().max(8000).optional(),size:number.positive().max(2000).optional(),font_id:z.string().max(160).optional(),
 text_fit:z.enum(['fill','shrink']).optional(),
 text_rendering:z.object({mode:z.enum(['outlines','raster']),fill:z.union([color,z.literal('none')]).optional(),stroke:z.object({color,width:number.min(0).max(100)}).strict().optional(),scale:number.min(.25).max(4).default(1)}).strict().optional(),
 color:color.optional(),fill:color.optional(),radius:number.min(0).optional(),
 style:z.record(z.unknown()).optional(),text_style:z.record(z.unknown()).optional(),align:z.enum(['left','center','right','justify']).optional(),
 commands:z.array(z.record(z.unknown())).max(2000).optional(),fill_rule:z.enum(['nonzero','evenodd']).optional(),
 asset_id:z.string().max(160).optional(),fit:z.enum(['cover','contain','stretch']).optional(),
 asset_ref:z.string().regex(/^(?:svg:)?[a-zA-Z0-9_-]{1,80}$/).transform(value=>value.startsWith('svg:')?value.slice(4):value).optional(),
 image_style:z.record(z.unknown()).optional(),clip:z.boolean().optional(),mask:z.object({node_id:id,mode:z.enum(['alpha','luminance']).default('alpha'),invert:z.boolean().default(false)}).strict().optional(),role:z.string().max(80).optional(),
}).strict();
export const scenePlanSchema=z.object({
 title:z.string().trim().min(1).max(120),direction:directionSchema,
 resources:z.object({fonts:z.array(z.preprocess(value=>typeof value==='string'&&value.startsWith('font:gf-')?value.slice(5):value,z.string().regex(/^(?:gf-[a-z0-9-]{1,100}|font:[a-zA-Z0-9_:-]{1,100})$/))).max(8).default([]),svgs:z.array(sceneSvgSchema).max(24).default([]),images:z.array(z.object({id,source:z.enum(['reference','pexels','texture','existing']),source_id:z.string().min(1).max(160),remove_background:z.boolean().default(false),edge_feather:z.number().min(0).max(3).default(0),edge_erode:z.number().int().min(0).max(2).default(0)}).strict()).max(24).default([])}).strict().optional(),
 artboards:z.array(z.object({name:z.string().min(1).max(120),width:number.positive().max(100000),height:number.positive().max(100000),background:color,intent:compositionIntentSchema.optional(),nodes:z.array(sceneNodeSchema).min(1).max(250)}).strict()).min(1).max(MAX_ARTBOARDS),
}).strict();
export type ScenePlan=z.infer<typeof scenePlanSchema>;
export function scenePaint(value:string):Paint{
 return {type:'solid',color:[1,3,5].map(i=>parseInt(value.slice(i,i+2),16)/255).concat(value.length===9?parseInt(value.slice(7,9),16)/255:1) as [number,number,number,number]};
}
/** No templates: every position, shape, hierarchy and text comes from the plan. */
export function compileScene(document:DesignDocument,raw:ScenePlan,requestId:string,taskId:string){
 const plan=scenePlanSchema.parse(raw),result:Array<{board:Artboard;operations:Operation[]}>=[];
 const blank=document.artboards.length===1&&!Object.keys(document.nodes).length&&!document.artboards[0].locked?document.artboards[0]:undefined;
 let worldX=document.artboards.reduce((max,b)=>Math.max(max,b.frame.x+b.frame.w+80),0);
 for(const [index,spec]of plan.artboards.entries()){
  const owned=document.artboards.find(b=>b.metadata?.generation_request_id===requestId&&b.metadata?.generation_task_id===taskId&&b.metadata?.generation_index===index);
  const boardId=owned?.id??(index===0&&blank?blank.id:`scene:${requestId}:${index}`);
  const board:Artboard={id:boardId,name:spec.name,frame:{x:owned?.frame.x??(index===0&&blank?blank.frame.x:worldX),y:owned?.frame.y??0,w:spec.width,h:spec.height},background:scenePaint(spec.background),clip_content:true,metadata:{generation_request_id:requestId,generation_task_id:taskId,generation_index:index,generation_complete:false,composition:'free',art_direction:plan.direction as any,...(spec.intent?{composition_intent:spec.intent as any}:{})}};
  worldX=board.frame.x+spec.width+80;
  const ids=new Set(spec.nodes.map(n=>n.id));
  if(ids.size!==spec.nodes.length)throw new DesignError(422,'DESIGN_SCENE_IDS','Cada objeto da prancheta precisa de um identificador único.');
  if(spec.intent){
    const intent=spec.intent,referenced=[...intent.focal_nodes,...intent.reading_order,...intent.bleed_nodes,...intent.overlaps.flatMap(link=>[link.front,link.back]),...intent.reference_adaptations.flatMap(link=>link.node_ids)];
    if(referenced.some(id=>!ids.has(id))||intent.overlaps.some(link=>link.front===link.back))throw new DesignError(422,'DESIGN_COMPOSITION_TARGET','A intenção de composição deve apontar para objetos reais e distintos da própria prancheta.');
    if(new Set(intent.reading_order).size!==intent.reading_order.length)throw new DesignError(422,'DESIGN_COMPOSITION_TARGET','A ordem de leitura não deve repetir o mesmo objeto.');
  }
  const compiled=new Map<string,Node>();
  const layers=compositionLayers(spec.nodes,spec.intent);
  for(const item of spec.nodes){
   if(item.align&&(item.kind!=='text'||(item.text_style?.align!==undefined&&item.text_style.align!==item.align)))throw new DesignError(422,'DESIGN_SCENE_TEXT','O alinhamento deve pertencer ao texto e ser coerente com text_style.align.');
   if(item.mask&&item.kind!=='group')throw new DesignError(422,'DESIGN_SCENE_MASK','A máscara deve ser declarada no grupo que contém o conteúdo.');
   if(item.text_rendering&&item.kind!=='text')throw new DesignError(422,'DESIGN_SCENE_TEXT','A conversão de tipografia precisa de um objeto de texto.');
   if(item.parent&&!ids.has(item.parent))throw new DesignError(422,'DESIGN_SCENE_PARENT','O grupo pai não existe nesta prancheta.');
   const style:NodeStyle={...(item.fill?{fills:[scenePaint(item.fill)]}:{}),...(item.radius!==undefined?{corner_radii:{tl:item.radius,tr:item.radius,br:item.radius,bl:item.radius}}:{}),...item.style};
   const base={id:`${boardId}:${item.id}`,artboard_id:boardId,parent_id:item.parent?`${boardId}:${item.parent}`:undefined,name:item.name??item.id,frame:{x:item.box[0],y:item.box[1],w:item.box[2],h:item.box[3]},rotation:item.rotation??0,z_index:layers.get(item.id),style,metadata:{generation_request_id:requestId,generation_task_id:taskId,scene_node_id:item.id,semantic_role:item.role??(item.kind==='text'&&spec.nodes.filter(n=>n.kind==='text')[0]===item?'title':'decoration'),...(item.text_fit?{text_fit:item.text_fit}:{}),...(spec.intent?.bleed_nodes.includes(item.id)?{allow_bleed:true}:{})}};
   let node:Node;
   if(item.kind==='text'){
    if(!item.text?.trim())throw new DesignError(422,'DESIGN_SCENE_TEXT','Objetos de texto precisam de conteúdo.');
    const rich=item.text_style?.runs as unknown;
    if(rich!==undefined&&(!Array.isArray(rich)||!rich.length||rich.some((run:any)=>!run||typeof run.text!=='string')||rich.map((run:any)=>run.text).join('')!==item.text))
      throw new DesignError(422,'DESIGN_SCENE_TEXT','text_style.runs deve conter exatamente o mesmo texto de text; preserve a formatação sem substituir o conteúdo validado.');
    const fontId=item.font_id??plan.direction.font_id??Object.keys(document.fonts)[0];
    if(!document.fonts[fontId])throw new DesignError(422,'DESIGN_FONT_MISSING','Registre a fonte antes de preparar a cena.');
    node={...base,kind:'text',text:{runs:[{text:item.text,font_id:fontId,font_size:item.size??32,fill:scenePaint(item.color??plan.direction.palette.ink)} as TextRun],wrap:true,line_height:1.2,overflow:'clip',...(item.align?{align:item.align}:{}),...item.text_style}};
   }else if(item.kind==='path'){
    if(!item.commands?.length)throw new DesignError(422,'DESIGN_SCENE_PATH','O caminho precisa de comandos vetoriais.');
    node={...base,kind:'path',path:{commands:item.commands,fill_rule:item.fill_rule??'nonzero'} as PathData};
   }else if(item.kind==='image'){
    if(!item.asset_id||!document.assets[item.asset_id])throw new DesignError(422,'DESIGN_ASSET_MISSING','Registre a imagem antes de preparar a cena.');
    node={...base,kind:'image',image:{asset_id:item.asset_id,fit:item.fit??'cover',...item.image_style}};
    const asset=document.assets[item.asset_id],datasetId=String(asset.metadata?.dataset_id??'');
    if(asset.metadata?.source==='chartjs'&&asset.metadata.chartjs_spec&&document.datasets[datasetId])node.metadata={...node.metadata,semantic_role:'chart',chartjs_spec:asset.metadata.chartjs_spec,chartjs_dataset_id:datasetId,chartjs_provenance:document.datasets[datasetId].provenance};
   }else if(item.kind==='group')node={...base,kind:'group',clip_content:item.clip??false,...(item.mask?{mask:{...item.mask,node_id:`${boardId}:${item.mask.node_id}`}}:{})};
   else node={...base,kind:item.kind};
   compiled.set(item.id,node);
  }
  const ordered:Node[]=[],visiting=new Set<string>(),done=new Set<string>();
  function add(local:string){if(done.has(local))return;if(visiting.has(local))throw new DesignError(422,'DESIGN_SCENE_PARENT','A hierarquia contém um ciclo.');visiting.add(local);const specNode=spec.nodes.find(n=>n.id===local)!;if(specNode.parent){if(compiled.get(specNode.parent)?.kind!=='group')throw new DesignError(422,'DESIGN_SCENE_PARENT','O pai precisa ser um grupo.');add(specNode.parent);}ordered.push(compiled.get(local)!);done.add(local);visiting.delete(local);}
  for(const local of ids)add(local);
  result.push({board,operations:[{op:index===0&&blank?'artboard.replace':'artboard.add',artboard:board},...ordered.map(node=>({op:'node.add' as const,node}))]});
 }
 return result;
}
