import {z} from 'zod/v3';
import type {DesignDocument} from '@outdeck/design-model';
import {designNodeBounds,type DesignIssue} from './design-review.js';
import {DesignError} from './design-core.js';

const nodeId=z.string().regex(/^[a-zA-Z0-9_-]{1,80}$/),note=z.string().trim().min(1).max(400);
export const compositionIntentSchema=z.object({
  thesis:note,
  dominant_medium:z.preprocess(value=>typeof value==='string'&&/^(?:typography|image|photography)\s*\+\s*(?:typography|image|photography)$/i.test(value.trim())?'mixed':value,z.enum(['typography','photography','illustration','data','mixed'])),
  focal_nodes:z.array(nodeId).min(1).max(8),
  reading_order:z.array(nodeId).min(1).max(20),
  negative_space:note,
  typography_policy:z.enum(['fit','strict']).default('fit'),
  flow_policy:z.enum(['reading_order','fixed']).default('reading_order'),
  overlaps:z.array(z.object({front:nodeId,back:nodeId,purpose:note}).strict()).max(20).default([]),
  bleed_nodes:z.array(nodeId).max(20).default([]),
  reference_adaptations:z.array(z.object({reference_id:z.string().min(1).max(160),principle:note,application:note,node_ids:z.array(nodeId).min(1).max(20)}).strict()).max(8).default([]),
}).strict();
export type CompositionIntent=z.infer<typeof compositionIntentSchema>;

/** Infer omitted layer numbers from semantic front/back intent. Explicit
 * conflicting numbers remain visible to preflight instead of being overwritten. */
export function compositionLayers(nodes:Array<{id:string;kind:string;parent?:string;z_index?:number}>,intent?:CompositionIntent){
  const layers=new Map(nodes.map((node,index)=>[node.id,node.z_index??(intent&&node.kind==='text'?1000+index:index)]));
  if(!intent)return layers;
  const byId=new Map(nodes.map(node=>[node.id,node])),links=intent.overlaps.filter(link=>byId.get(link.front)?.parent===byId.get(link.back)?.parent);
  const visiting=new Set<string>(),visited=new Set<string>();
  function visit(id:string){if(visiting.has(id))throw new DesignError(422,'DESIGN_COMPOSITION_CYCLE','As relações de frente/fundo formam um ciclo.');if(visited.has(id))return;visiting.add(id);for(const link of links.filter(link=>link.back===id))visit(link.front);visiting.delete(id);visited.add(id);}
  for(const node of nodes)visit(node.id);
  for(let pass=0;pass<=nodes.length*2;pass++){
    let changed=false;
    for(const link of links){const front=byId.get(link.front),back=byId.get(link.back);if(!front||!back||layers.get(front.id)!>layers.get(back.id)!)continue;
      if(front.z_index===undefined){layers.set(front.id,layers.get(back.id)!+1);changed=true;}
      else if(back.z_index===undefined){layers.set(back.id,layers.get(front.id)!-1);changed=true;}
    }
    if(!changed)return layers;
  }
  throw new DesignError(422,'DESIGN_COMPOSITION_LAYERS','As camadas explícitas e as relações declaradas não podem ser conciliadas.');
}

/** Geometry diagnostics are advisory. They never impose a style or rewrite art. */
export function reviewComposition(document:DesignDocument,boards=document.artboards.map(board=>board.id)){
  const issues:DesignIssue[]=[];
  for(const board of document.artboards.filter(board=>boards.includes(board.id))){
    const parsed=compositionIntentSchema.safeParse(board.metadata?.composition_intent);
    if(!parsed.success)continue;
    const intent=parsed.data,local=(id:string)=>document.nodes[`${board.id}:${id}`],visible=Object.values(document.nodes).filter(node=>node.artboard_id===board.id&&node.visible!==false),texts=visible.filter(node=>node.kind==='text');
    const warn=(code:string,message:string,node_id?:string)=>issues.push({code,severity:'warning',artboard_id:board.id,node_id,message});
    if(intent.dominant_medium==='photography'&&!visible.some(node=>node.kind==='image'&&document.assets[node.image.asset_id]?.media_type?.startsWith('image/')&&!document.assets[node.image.asset_id]?.media_type?.includes('svg')&&document.assets[node.image.asset_id]?.metadata?.source!=='chartjs'))warn('COMPOSITION_IMAGE_PROMISE','A direção pede fotografia, mas a cena não contém um recurso fotográfico registrado.');
    if(intent.dominant_medium==='data'&&!visible.some(node=>node.metadata?.chartjs_spec||node.metadata?.semantic_role==='chart'))warn('COMPOSITION_DATA_PROMISE','O foco declarado é um gráfico; não foi encontrado um gráfico com dados vinculados.');
    for(const relation of intent.overlaps){
      const front=local(relation.front),back=local(relation.back);if(!front||!back)continue;
      const a=designNodeBounds(document,front),b=designNodeBounds(document,back);
      if(Math.min(a.x+a.w,b.x+b.w)<=Math.max(a.x,b.x)||Math.min(a.y+a.h,b.y+b.h)<=Math.max(a.y,b.y))warn('COMPOSITION_RELATION_MISSING','A sobreposição descrita não acontece na geometria da cena.',front.id);
      if(front.parent_id===back.parent_id&&(front.z_index??0)<=(back.z_index??0))warn('COMPOSITION_LAYER_ORDER','A ordem de camadas contradiz a relação frente/fundo declarada.',front.id);
    }
    const declared=new Set(intent.overlaps.map(link=>[link.front,link.back].sort().join('\0')));
    // Catalog icons explicitly placed in the reading sequence are foreground
    // objects, rather than full-bleed photographs or decorative backgrounds.
    const icons=visible.filter(node=>node.kind==='image'&&document.assets[node.image.asset_id]?.metadata?.catalog_id);
    for(const text of texts)for(const icon of icons){
      if(text.parent_id!==icon.parent_id)continue;
      const a=String(text.metadata?.scene_node_id),b=String(icon.metadata?.scene_node_id),ia=intent.reading_order.indexOf(a),ib=intent.reading_order.indexOf(b);
      if(ia<0||ib<0||Math.abs(ia-ib)!==1||declared.has([a,b].sort().join('\0')))continue;
      const x=designNodeBounds(document,text),y=designNodeBounds(document,icon),area=Math.max(0,Math.min(x.x+x.w,y.x+y.w)-Math.max(x.x,y.x))*Math.max(0,Math.min(x.y+x.h,y.y+y.h)-Math.max(x.y,y.y));
      if(area/Math.min(x.w*x.h,y.w*y.h)>.18)warn('COMPOSITION_TEXT_IMAGE_COLLISION',`Os quadros de ${a} e do ícone ${b} se cruzam, apesar da leitura sequencial declarada. Separe-os para preservar a leitura, ou declare a relação de sobreposição se ela fizer parte da ideia.`,text.id);
    }
    // Text/text only. Image/type overlap is a normal editorial technique.
    for(let i=0;i<texts.length;i++)for(let j=i+1;j<texts.length;j++){
      const a=texts[i],b=texts[j];if(a.parent_id!==b.parent_id||a.rotation||b.rotation)continue;
      if(declared.has([String(a.metadata?.scene_node_id),String(b.metadata?.scene_node_id)].sort().join('\0')))continue;
      const x=designNodeBounds(document,a),y=designNodeBounds(document,b),area=Math.max(0,Math.min(x.x+x.w,y.x+y.w)-Math.max(x.x,y.x))*Math.max(0,Math.min(x.y+x.h,y.y+y.h)-Math.max(x.y,y.y));
      if(area/Math.min(x.w*x.h,y.w*y.h)>.18)warn('COMPOSITION_TEXT_COLLISION','Dois quadros de texto se cruzam sem uma sobreposição intencional declarada; confira a leitura.',a.id);
    }
  }
  return {review_type:'composition_geometry',pixel_review:false,issues};
}
