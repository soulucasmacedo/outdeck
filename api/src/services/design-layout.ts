import type {DesignDocument,Frame,Node,Operation} from '@outdeck/design-model';
import {DesignError} from './design-core.js';
import type {DesignToolContext} from './design-tool-types.js';
import {measureDesignText,scaledText} from './design-text-metrics.js';
export function layoutNodes(document:DesignDocument,ids:string[],mode:string,box?:Frame,gap=24,columns=3):Operation[]{
 const nodes=ids.map(id=>document.nodes[id]);if(nodes.some(n=>!n)||new Set(ids).size!==ids.length)throw new DesignError(422,'DESIGN_LAYOUT_TARGET','Escolha objetos existentes e únicos.');
 if(!nodes.length)return [];if(new Set(nodes.map(n=>n.artboard_id+'|'+(n.parent_id??''))).size!==1)throw new DesignError(422,'DESIGN_LAYOUT_PARENT','Organize objetos do mesmo nível; grupos podem ser organizados como unidades.');
 const left=Math.min(...nodes.map(n=>n.frame.x)),top=Math.min(...nodes.map(n=>n.frame.y));box??={x:left,y:top,w:Math.max(...nodes.map(n=>n.frame.x+n.frame.w))-left,h:Math.max(...nodes.map(n=>n.frame.y+n.frame.h))-top};
 const ordered=[...nodes].sort((a,b)=>mode==='distribute_v'?a.frame.y-b.frame.y:a.frame.x-b.frame.x);
 const total=ordered.reduce((n,node)=>n+(mode==='distribute_v'?node.frame.h:node.frame.w),0),available=(mode==='distribute_v'?box.h:box.w)-total;
 if(mode.startsWith('distribute')&&available<0)throw new DesignError(422,'DESIGN_LAYOUT_SPACE','O quadro precisa de espaço para distribuir os objetos.');
 const rows=Math.ceil(nodes.length/columns),cellW=(box.w-gap*(columns-1))/columns,cellH=(box.h-gap*(rows-1))/rows;if(mode==='grid'&&(cellW<=0||cellH<=0))throw new DesignError(422,'DESIGN_LAYOUT_SPACE','Reduza o espaçamento ou amplie o quadro.');
 let cursor=mode==='distribute_v'?box.y:box.x;
 return (mode.startsWith('distribute')?ordered:nodes).map((node,i)=>{const f={...node.frame};switch(mode){case'left':f.x=box!.x;break;case'center':f.x=box!.x+(box!.w-f.w)/2;break;case'right':f.x=box!.x+box!.w-f.w;break;case'top':f.y=box!.y;break;case'middle':f.y=box!.y+(box!.h-f.h)/2;break;case'bottom':f.y=box!.y+box!.h-f.h;break;case'distribute_h':f.x=cursor;cursor+=f.w+available/Math.max(1,nodes.length-1);break;case'distribute_v':f.y=cursor;cursor+=f.h+available/Math.max(1,nodes.length-1);break;case'grid':f.x=box!.x+(i%columns)*(cellW+gap);f.y=box!.y+Math.floor(i/columns)*(cellH+gap);f.w=cellW;f.h=cellH;break;default:throw new DesignError(422,'DESIGN_LAYOUT_MODE','Modo de organização desconhecido.');}return {op:'node.update',id:node.id,patch:{frame:f}};});
}
export function resizeDesignArtboard(document:DesignDocument,id:string,width:number,height:number,mode:'canvas'|'contain'='canvas'):Operation[]{
 const board=document.artboards.find(b=>b.id===id);if(!board)throw new DesignError(404,'DESIGN_ARTBOARD_MISSING','Prancheta não encontrada.');
 const operations:Operation[]=[{op:'artboard.replace',artboard:{...board,frame:{...board.frame,w:width,h:height}}}];if(mode==='canvas')return operations;
 const factor=Math.min(width/board.frame.w,height/board.frame.h),dx=(width-board.frame.w*factor)/2,dy=(height-board.frame.h*factor)/2;
 for(const node of Object.values(document.nodes).filter(n=>n.artboard_id===id)){
  const patch:any={frame:{x:node.frame.x*factor+(node.parent_id?0:dx),y:node.frame.y*factor+(node.parent_id?0:dy),w:node.frame.w*factor,h:node.frame.h*factor}};
  if(node.kind==='text')patch.text=scaledText(node.text,factor);
  if(node.kind==='path')patch.path={...node.path,commands:node.path.commands.map(command=>Object.fromEntries(Object.entries(command).map(([key,v])=>[key,typeof v==='number'?v*factor:v])))};
  if(node.style){const style=structuredClone(node.style);if(style.corner_radii)for(const key of ['tl','tr','br','bl'] as const)style.corner_radii[key]*=factor;if(style.stroke)style.stroke.width*=factor;style.effects=style.effects?.map(effect=>effect.type==='blur'?{...effect,radius:effect.radius*factor}:effect.type==='shadow'?{...effect,blur:effect.blur*factor,offset_x:effect.offset_x*factor,offset_y:effect.offset_y*factor}:effect);patch.style=style;}
  operations.push({op:'node.update',id:node.id,patch});
 }return operations;
}
export async function fitDesignText(context:DesignToolContext,ids:string[],minSize=12){
 const operations:Operation[]=[],issues:string[]=[];
 for(const id of ids){const node=context.document().nodes[id];if(node?.kind!=='text')throw new DesignError(422,'DESIGN_TEXT_TARGET','Escolha objetos de texto existentes.');const current=await measureDesignText(context.document(),node);if(!current.overflow_x&&!current.overflow_y)continue;
  const max=Math.max(...node.text.runs.map(run=>run.font_size));let lo=Math.min(1,minSize/max),hi=1,best=lo;
  const minimum=await measureDesignText(context.document(),{...node,text:scaledText(node.text,lo)});if(minimum.overflow_x||minimum.overflow_y){issues.push(id);continue;}
  for(let i=0;i<12;i++){const mid=(lo+hi)/2,m=await measureDesignText(context.document(),{...node,text:scaledText(node.text,mid)});if(m.overflow_x||m.overflow_y)hi=mid;else{best=mid;lo=mid;}}
  operations.push({op:'node.update',id,patch:{text:scaledText(node.text,best)}});
 }const receipt=await context.apply(operations,'Ajustar textos ao espaço disponível');return {...receipt,unresolved:issues,message:issues.length?`Ajustei os textos possíveis; ${issues.length} precisa(m) de mais espaço ou de uma revisão de conteúdo.`:receipt.changed?'Textos ajustados com medição da fonte real.':'Os textos já cabem no quadro.'};
}
