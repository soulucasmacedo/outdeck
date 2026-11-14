import type {DesignDocument,Node} from '@outdeck/design-model';
import type {ScenePlan} from './design-scene.js';

type SceneSpec=ScenePlan['artboards'][number];
export type FlowChange={artboard:string;node:string;kind:'flow'|'graphic_fit';from:number;to:number};
const extent=(node:Node)=>{const angle=(node.rotation??0)*Math.PI/180;return Math.abs(node.frame.h*Math.cos(angle))+Math.abs(node.frame.w*Math.sin(angle));};

/** Resolve an explicitly sequential column containing a catalog icon. Only
 * unapproved scene plans are changed; fixed flow and declared overlaps win.
 * Large backgrounds and photographs are never treated as inline icons. */
export function fitCatalogReadingFlow(spec:SceneSpec,preview:DesignDocument,boardId:string,texts:Map<string,Node>):FlowChange[]{
  const intent=spec.intent;
  if(!intent||intent.flow_policy==='fixed')return [];
  const raw=new Map(spec.nodes.map(node=>[node.id,node]));
  const nodes=new Map<string,Node>(Object.values(preview.nodes).filter(node=>node.artboard_id===boardId).map(node=>[String(node.metadata?.scene_node_id),structuredClone(node)]));
  for(const [id,node] of texts)nodes.set(id,structuredClone(node));
  const icon=(node:Node|undefined)=>node?.kind==='image'&&Boolean(preview.assets[node.image.asset_id]?.metadata?.catalog_id);
  const changes:FlowChange[]=[],chains:string[][]=[];
  let chain:string[]=[];
  const finish=()=>{if(chain.length>1&&chain.some(id=>icon(nodes.get(id))))chains.push(chain);chain=[];};
  for(const id of intent.reading_order){
    const node=nodes.get(id),previous=chain.length?nodes.get(chain[chain.length-1]):undefined;
    if(!node||node.visible===false||intent.bleed_nodes.includes(id)||!(node.kind==='text'&&!node.rotation||icon(node))){finish();continue;}
    if(previous){
      const overlap=Math.max(0,Math.min(previous.frame.x+previous.frame.w,node.frame.x+node.frame.w)-Math.max(previous.frame.x,node.frame.x));
      if(previous.parent_id!==node.parent_id||overlap/Math.min(previous.frame.w,node.frame.w)<.6||intent.overlaps.some(link=>[link.front,link.back].includes(id)&&[link.front,link.back].includes(chain[chain.length-1])))finish();
    }
    chain.push(id);
  }
  finish();
  for(const ids of chains){
    const originals=ids.map(id=>nodes.get(id)!),draft=originals.map(node=>structuredClone(node)),first=draft[0];
    const parent=first.parent_id?preview.nodes[first.parent_id]:undefined,limit=parent?.frame.h??spec.height,gap=Math.max(8,Math.min(spec.width,spec.height)*.012);
    const margin=Math.min(limit*.04,Math.max(8,first.frame.y)),bottom=limit-margin;
    const place=()=>{
      let end=first.frame.y+(first.frame.h+extent(first))/2;
      for(let i=1;i<draft.length;i++){
        const node=draft[i],half=(extent(node)-node.frame.h)/2;
        node.frame.y=Math.max(originals[i].frame.y-half,end+gap)+half;
        end=node.frame.y+(node.frame.h+extent(node))/2;
      }
      return end;
    };
    const end=place();
    if(end>bottom){
      const graphics=draft.filter(icon),height=graphics.reduce((sum,node)=>sum+extent(node),0),factor=height>0?1-(end-bottom)/height:0;
      if(factor<.65)continue; // A material redesign needs a fresh proposal.
      for(const node of graphics){
        const center=node.frame.x+node.frame.w/2;
        node.frame.w*=factor;node.frame.h*=factor;node.frame.x=center-node.frame.w/2;
      }
      if(place()>bottom+.01)continue;
    }
    for(let i=0;i<draft.length;i++){
      const before=originals[i],after=draft[i],source=raw.get(ids[i]);
      if(!source)continue;
      if(Math.abs(before.frame.y-after.frame.y)>.01)changes.push({artboard:spec.name,node:ids[i],kind:'flow',from:before.frame.y,to:after.frame.y});
      if(Math.abs(before.frame.h-after.frame.h)>.01)changes.push({artboard:spec.name,node:ids[i],kind:'graphic_fit',from:before.frame.h,to:after.frame.h});
      source.box=[after.frame.x,after.frame.y,after.frame.w,after.frame.h];
    }
  }
  return changes;
}
