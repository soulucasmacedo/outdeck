import type {Artboard,DesignDocument,Frame,Json,Node,NodeStyle,Operation,Paint} from './types.js';

/** Versioned tool settings live in metadata; all geometry is materialized into
 * ordinary native objects, so every renderer/export sees the same result. */
export type Constraint = 'start'|'end'|'center'|'scale'|'stretch';
export type Constraints = {h:Constraint;v:Constraint};
export const CONSTRAINTS_KEY='outdeck.constraints';
export const LAYOUT_KEY='outdeck.layout';
export type StackLayout={version:1;direction:'horizontal'|'vertical';gap:number;cross_gap:number;padding:[number,number,number,number];main_align:'start'|'center'|'end'|'space-between';cross_align:'start'|'center'|'end'|'stretch';wrap:boolean;sizing:'fixed'|'hug';order:string[]};
export class DesignToolError extends Error{constructor(public code:string,message:string){super(message);}}
function fail(code:string,message:string):never{throw new DesignToolError(code,message);}
const finite=(value:number,min=0)=>Number.isFinite(value)&&value>=min&&value<=100000;
const changed=(a:unknown,b:unknown)=>JSON.stringify(a)!==JSON.stringify(b);
const clone=<T>(value:T):T=>structuredClone(value);

export function nodeConstraints(node:Node):Constraints{
 const value=node.metadata?.[CONSTRAINTS_KEY] as Record<string,unknown>|undefined;
 const valid=(v:unknown):v is Constraint=>['start','end','center','scale','stretch'].includes(String(v));
 return {h:valid(value?.h)?value.h:'scale',v:valid(value?.v)?value.v:'scale'};
}
function unlocked(doc:DesignDocument,node:Node){
 if(doc.artboards.find(b=>b.id===node.artboard_id)?.locked)fail('DESIGN_LOCKED','Desbloqueie a prancheta antes de reorganizar os objetos.');
 let current:Node|undefined=node;const seen=new Set<string>();
 while(current){if(seen.has(current.id))fail('DESIGN_PARENT_CYCLE','A árvore de objetos contém um ciclo.');seen.add(current.id);if(current.locked)fail('DESIGN_LOCKED','Desbloqueie os objetos e seus grupos antes de aplicar.');current=current.parent_id?doc.nodes[current.parent_id]:undefined;}
}
function axis(position:number,length:number,old:number,next:number,mode:Constraint):[number,number]{
 const delta=next-old,ratio=next/old;
 if(mode==='scale')return [position*ratio,length*ratio];
 if(mode==='stretch')return [position,Math.max(.01,length+delta)];
 return [position+(mode==='end'?delta:mode==='center'?delta/2:0),length];
}
function scalePaint(paint:Paint,sx:number,sy:number):Paint{return paint.type==='solid'?clone(paint):{...clone(paint),from:[paint.from[0]*sx,paint.from[1]*sy],to:[paint.to[0]*sx,paint.to[1]*sy]};}
function scaledStyle(style:NodeStyle|undefined,sx:number,sy:number):NodeStyle|undefined{
 if(!style)return style;const next=clone(style),scale=Math.sqrt(sx*sy);
 if(next.fills)next.fills=next.fills.map(p=>scalePaint(p,sx,sy));
 if(next.corner_radii)for(const key of ['tl','tr','br','bl'] as const)next.corner_radii[key]*=scale;
 if(next.stroke){next.stroke.width*=scale;next.stroke.paint=scalePaint(next.stroke.paint,sx,sy);if(next.stroke.dash)next.stroke.dash=next.stroke.dash.map(n=>n*scale);}
 next.effects=next.effects?.map(e=>e.type==='blur'?{...e,radius:e.radius*scale}:e.type==='shadow'?{...e,blur:e.blur*scale,offset_x:e.offset_x*sx,offset_y:e.offset_y*sy}:e);
 return next;
}
export function scaleNodeContents(node:Node,frame:Frame):Node{
 const next=clone(node),sx=frame.w/node.frame.w,sy=frame.h/node.frame.h,scale=Math.sqrt(sx*sy);
 next.frame=frame;next.style=scaledStyle(node.style,sx,sy);
 if(next.kind==='text')next.text.runs=next.text.runs.map(run=>({...run,font_size:run.font_size*scale,...(run.letter_spacing!==undefined?{letter_spacing:run.letter_spacing*scale}:{}),...(run.fill?{fill:scalePaint(run.fill,sx,sy)}:{})}));
 if(next.kind==='path')next.path.commands=next.path.commands.map(command=>Object.fromEntries(Object.entries(command).map(([key,value])=>[key,typeof value==='number'?value*(key.startsWith('x')?sx:sy):value])) as typeof command);
 const layout=next.metadata?.[LAYOUT_KEY] as unknown as StackLayout|undefined;
 if(layout?.version===1)next.metadata={...next.metadata,[LAYOUT_KEY]:{...layout,gap:(layout.gap??24)*(layout.direction==='horizontal'?sx:sy),cross_gap:(layout.cross_gap??layout.gap??24)*(layout.direction==='horizontal'?sy:sx),padding:(layout.padding??[24,24,24,24]).map((value,i)=>value*(i%2?sx:sy))} as unknown as Json};
 if(node.metadata?.component_snapshot===componentVisualSignature(node))next.metadata={...next.metadata,component_snapshot:componentVisualSignature(next)};
 return next;
}

/** Compare normalized native state, excluding protection flags and root position. */
export function componentVisualSignature(node:Node):string{
 const frame=node.metadata?.component_master_id?{w:node.frame.w,h:node.frame.h}:node.frame;
 const stable=(value:unknown):unknown=>Array.isArray(value)?value.map(stable):value&&typeof value==='object'?Object.fromEntries(Object.entries(value).filter(([,v])=>v!==undefined).sort(([a],[b])=>a<b?-1:a>b?1:0).map(([key,v])=>[key,stable(v)])):value;
 return JSON.stringify(stable({kind:node.kind,frame,rotation:node.rotation??0,style:node.style??{},name:node.name??'',tool_metadata:Object.fromEntries(Object.entries(node.metadata??{}).filter(([key])=>key.startsWith('outdeck.'))),payload:node.kind==='text'?node.text:node.kind==='image'?node.image:node.kind==='path'?node.path:node.kind==='group'?{clip_content:node.clip_content??false,mask:node.mask?{mode:node.mask.mode??'alpha',invert:node.mask.invert??false}:null}:null}));
}

export function planArtboardResize(doc:DesignDocument,boardId:string,width:number,height:number,options:{duplicateId?:string;name?:string;mode?:'constraints'|'contain'|'canvas'}={}):Operation[]{
 const board=doc.artboards.find(b=>b.id===boardId);if(!board)fail('DESIGN_ARTBOARD_MISSING','Selecione uma prancheta existente.');
 if(!finite(width,.01)||!finite(height,.01))fail('DESIGN_SIZE','Use dimensões finitas entre 0,01 e 100.000 pixels.');
 if(board.locked&&!options.duplicateId)fail('DESIGN_LOCKED','Desbloqueie a prancheta para redimensionar.');
 if(!options.duplicateId&&width===board.frame.w&&height===board.frame.h)return [];
 const source=Object.values(doc.nodes).filter(n=>n.artboard_id===boardId),map=new Map(source.map((n,i)=>[n.id,options.duplicateId?`${options.duplicateId}:node:${i}`:n.id]));
 const destination=options.duplicateId??boardId;
 if(options.duplicateId&&(doc.artboards.some(b=>b.id===destination)||[...map.values()].some(id=>!!doc.nodes[id])))fail('DESIGN_ID_CONFLICT','O identificador da cópia já existe.');
 if(source.length+1>500)fail('DESIGN_TOOL_LIMIT','Use uma prancheta com até 499 objetos para uma operação atômica.');
 const nextBoard:Artboard={...clone(board),id:destination,name:options.name??(options.duplicateId?`${board.name} · ${width} × ${height}`:board.name),locked:options.duplicateId?false:board.locked,frame:{...board.frame,w:width,h:height,...(options.duplicateId?{x:Math.max(0,...doc.artboards.map(b=>b.frame.x+b.frame.w))+100,y:board.frame.y}:{})}};
 const operations:Operation[]=[options.duplicateId?{op:'artboard.add',artboard:nextBoard}:{op:'artboard.replace',artboard:nextBoard}],updated=new Map<string,Node>(),visiting=new Set<string>();
 const mode=options.mode??'constraints',uniform=Math.min(width/board.frame.w,height/board.frame.h);
 const visit=(node:Node):Node=>{
  if(updated.has(node.id))return updated.get(node.id)!;
  if(visiting.has(node.id))return fail('DESIGN_PARENT_CYCLE','A árvore contém um ciclo.');visiting.add(node.id);
  if(!options.duplicateId)unlocked(doc,node);
  const parent=node.parent_id?doc.nodes[node.parent_id]:undefined;
  if(node.parent_id&&!parent)fail('DESIGN_PARENT_MISSING','O grupo pai não existe.');
  const nextParent=parent?visit(parent):undefined;
  const old=parent?.frame??board.frame,next=nextParent?.frame??nextBoard.frame,rule=nodeConstraints(node);
  let frame:Frame;
  if(mode==='canvas')frame={...node.frame};
  else if(mode==='contain')frame={x:node.frame.x*uniform+(parent?0:(width-board.frame.w*uniform)/2),y:node.frame.y*uniform+(parent?0:(height-board.frame.h*uniform)/2),w:node.frame.w*uniform,h:node.frame.h*uniform};
  else{const [x,w]=axis(node.frame.x,node.frame.w,old.w,next.w,rule.h),[y,h]=axis(node.frame.y,node.frame.h,old.h,next.h,rule.v);frame={x,y,w,h};}
  let result=mode==='canvas'?{...clone(node),frame}:scaleNodeContents(node,frame);
  result.id=map.get(node.id)!;result.artboard_id=destination;result.parent_id=node.parent_id?map.get(node.parent_id):node.parent_id;
  if(result.kind==='group'&&result.mask)result.mask={...result.mask,node_id:map.get(result.mask.node_id)??result.mask.node_id};
  const layout=result.metadata?.[LAYOUT_KEY] as unknown as StackLayout|undefined;
  if(layout)result.metadata={...result.metadata,[LAYOUT_KEY]:{...layout,order:(layout.order??[]).map(id=>map.get(id)??id)} as unknown as Json};
  if(options.duplicateId){
   result.locked=false;result.user_edited=false;const metadata={...result.metadata} as Record<string,any>;
   for(const key of ['component_master_id','style_source_id'])if(typeof metadata[key]==='string')metadata[key]=map.get(metadata[key])??metadata[key];
   if(metadata.component_source){const link={...metadata.component_source};for(const key of ['master','node','instance'])link[key]=map.get(link[key])??link[key];metadata.component_source=link;delete metadata.component_snapshot;}
   if(metadata.component_definition)metadata.component_definition={...metadata.component_definition,id:'component:'+result.id};
   if(metadata.design_style)metadata.design_style={...metadata.design_style,id:'style:'+result.id};result.metadata=metadata;
  }
  visiting.delete(node.id);updated.set(node.id,result);
  if(options.duplicateId)operations.push({op:'node.add',node:result});else if(changed(node,result))operations.push({op:'node.replace',node:result});
  return result;
 };
 for(const node of source)visit(node);
 return operations;
}

export function stackLayout(value:unknown):StackLayout|undefined{
 if(!value||typeof value!=='object')return;
 const input=value as Partial<StackLayout>;
 if(input.version!==1||!['horizontal','vertical'].includes(input.direction??''))fail('DESIGN_LAYOUT_SETTINGS','Configuração de Auto Layout inválida.');
 const gap=input.gap??24,cross_gap=input.cross_gap??gap,padding=input.padding??[24,24,24,24];
 if(!finite(gap)||!finite(cross_gap)||padding.length!==4||padding.some(n=>!finite(n)))fail('DESIGN_LAYOUT_SETTINGS','Espaçamentos e margens devem ser finitos e positivos.');
 if(!['start','center','end','space-between'].includes(input.main_align??'start')||!['start','center','end','stretch'].includes(input.cross_align??'start')||!['fixed','hug'].includes(input.sizing??'fixed'))fail('DESIGN_LAYOUT_SETTINGS','Alinhamento de Auto Layout inválido.');
 return {version:1,direction:input.direction!,gap,cross_gap,padding,main_align:input.main_align??'start',cross_align:input.cross_align??'start',wrap:input.wrap??false,sizing:input.sizing??'fixed',order:input.order??[]};
}
function footprint(node:Node){const angle=(node.rotation??0)*Math.PI/180,c=Math.abs(Math.cos(angle)),s=Math.abs(Math.sin(angle));return{w:node.frame.w*c+node.frame.h*s,h:node.frame.w*s+node.frame.h*c};}

/** Bottom-up stacks reach a fixed point before producing one atomic patch.
 * Nested hugs propagate upward and stretches propagate downward. */
export function planAutoLayout(doc:DesignDocument):Operation[]{
 if(!Object.values(doc.nodes).some(n=>n.kind==='group'&&n.metadata?.[LAYOUT_KEY]))return [];
 const nodes=clone(doc.nodes),groups=Object.values(nodes).filter(n=>n.kind==='group'&&n.metadata?.[LAYOUT_KEY]);
 const depth=(n:Node)=>{let result=0,parent=n.parent_id;const seen=new Set<string>();while(parent){if(seen.has(parent))fail('DESIGN_PARENT_CYCLE','A árvore contém um ciclo.');seen.add(parent);result++;parent=nodes[parent]?.parent_id;}return result;};
 groups.sort((a,b)=>depth(b)-depth(a));
 for(let pass=0;pass<=groups.length+1;pass++){
  const before=JSON.stringify(nodes);
  for(const group of groups){
   const layout=stackLayout(group.metadata![LAYOUT_KEY])!,horizontal=layout.direction==='horizontal',p=layout.padding;
   const maskId=group.kind==='group'?group.mask?.node_id:undefined;
   const children=Object.values(nodes).filter(n=>n.parent_id===group.id&&n.id!==maskId&&n.visible!==false&&!(n.metadata?.['outdeck.layoutChild'] as any)?.absolute);
   children.sort((a,b)=>{const ai=layout.order.indexOf(a.id),bi=layout.order.indexOf(b.id);const codepoints=(value:string)=>Array.from(value,character=>character.codePointAt(0)!);const left=codepoints(a.id),right=codepoints(b.id);let tie=0;for(let i=0;i<Math.min(left.length,right.length)&&!tie;i++)tie=left[i]-right[i];return(ai<0?Infinity:ai)-(bi<0?Infinity:bi)||(a.z_index??0)-(b.z_index??0)||tie||left.length-right.length;});
   const mainSize=horizontal?'w':'h',crossSize=horizontal?'h':'w',mainPos=horizontal?'x':'y',crossPos=horizontal?'y':'x';
   const mainStart=horizontal?p[3]:p[0],mainEnd=horizontal?p[1]:p[2],crossStart=horizontal?p[0]:p[3],crossEnd=horizontal?p[2]:p[1];
   const available=Math.max(0,group.frame[mainSize]-mainStart-mainEnd);
   const lines:Node[][]=[[]];let used=0;
   for(const child of children){const size=footprint(child)[mainSize];if(layout.wrap&&layout.sizing==='fixed'&&lines[lines.length-1].length&&used+layout.gap+size>available){lines.push([]);used=0;}if(lines[lines.length-1].length)used+=layout.gap;lines[lines.length-1].push(child);used+=size;}
   const naturalMain=Math.max(0,...lines.map(line=>line.reduce((sum,n)=>sum+footprint(n)[mainSize],0)+Math.max(0,line.length-1)*layout.gap));
   const naturalCross=lines.reduce((sum,line)=>sum+Math.max(0,...line.map(n=>footprint(n)[crossSize])),0)+Math.max(0,lines.length-1)*layout.cross_gap;
   if(layout.sizing==='hug'){group.frame[mainSize]=Math.max(.01,naturalMain+mainStart+mainEnd);group.frame[crossSize]=Math.max(.01,naturalCross+crossStart+crossEnd);}
   let crossCursor=crossStart;
   for(const line of lines){
    const lineCross=lines.length===1&&layout.sizing==='fixed'?Math.max(0,group.frame[crossSize]-crossStart-crossEnd):Math.max(0,...line.map(n=>footprint(n)[crossSize]));
    const mainAvailable=group.frame[mainSize]-mainStart-mainEnd,total=line.reduce((sum,n)=>sum+footprint(n)[mainSize],0)+Math.max(0,line.length-1)*layout.gap;
    const spare=Math.max(0,mainAvailable-total),grow=line.reduce((sum,n)=>sum+Math.max(0,Number((n.metadata?.['outdeck.layoutChild'] as any)?.grow??0)),0);
    if(grow>0&&layout.sizing==='fixed')for(const n of line){const weight=Math.max(0,Number((n.metadata?.['outdeck.layoutChild'] as any)?.grow??0));if(weight){if(n.rotation)fail('DESIGN_LAYOUT_ROTATION','Desative a rotação dos filhos com expansão automática.');n.frame[mainSize]+=spare*weight/grow;}}
    const offset=grow?0:layout.main_align==='center'?spare/2:layout.main_align==='end'?spare:0,gap=grow?layout.gap:layout.main_align==='space-between'&&line.length>1?layout.gap+spare/(line.length-1):layout.gap;
    let cursor=mainStart+offset;
    for(const child of line){const align=(child.metadata?.['outdeck.layoutChild'] as any)?.align_self??layout.cross_align;
     if(align==='stretch'){if(child.rotation)fail('DESIGN_LAYOUT_ROTATION','Desative a rotação dos filhos que devem esticar.');child.frame[crossSize]=Math.max(.01,lineCross);}
     const size=footprint(child),extra=align==='center'?(lineCross-size[crossSize])/2:align==='end'?lineCross-size[crossSize]:0;
     child.frame[mainPos]=cursor+(size[mainSize]-child.frame[mainSize])/2;child.frame[crossPos]=crossCursor+extra+(size[crossSize]-child.frame[crossSize])/2;
     cursor+=size[mainSize]+gap;
    }
    crossCursor+=lineCross+layout.cross_gap;
   }
  }
  if(JSON.stringify(nodes)===before)break;
  if(pass===groups.length+1)fail('DESIGN_LAYOUT_CYCLE','O layout não convergiu. Use tamanho fixo no pai de grupos com expansão.');
 }
 const operations:Operation[]=[];
 for(const node of Object.values(nodes))if(changed(node.frame,doc.nodes[node.id].frame)){unlocked(doc,node);operations.push({op:'node.update',id:node.id,patch:{frame:node.frame}});}
 if(operations.length>500)fail('DESIGN_TOOL_LIMIT','O Auto Layout alcançou mais de 500 objetos. Divida o layout em grupos menores.');
 return operations;
}
