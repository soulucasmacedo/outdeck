import { randomUUID } from 'node:crypto';
import { z } from 'zod';
import type { Artboard, DesignDocument, Node, Operation } from '@outdeck/design-model';
import { DesignError } from './design-core.js';
export const themeSchema=z.enum(['citrus','ink','coral']);
export const slideRecipeSchema=z.object({layout:z.enum(['cover','split','cards','statement','steps','closing']),title:z.string().trim().min(1).max(110),subtitle:z.string().trim().max(240).optional(),kicker:z.string().trim().max(45).optional(),items:z.array(z.object({title:z.string().min(1).max(65),body:z.string().max(150).optional()}).strict()).max(6).optional()}).strict();
export type SlideRecipe=z.infer<typeof slideRecipeSchema>;
export type DesignTheme=z.infer<typeof themeSchema>;
const palettes={
 citrus:{paper:'#F4F4EC',ink:'#19302B',accent:'#D5F470',muted:'#728077',card:'#E6E9DE',alternate:'#C7D6F3'},
 ink:{paper:'#161D30',ink:'#F6F4EE',accent:'#B6C9FF',muted:'#A8B3CB',card:'#28344F',alternate:'#F1B0A3'},
 coral:{paper:'#FFF6ED',ink:'#382F35',accent:'#FFAB91',muted:'#8A7177',card:'#F1E5E0',alternate:'#CDC7EF'},
};
const paint=(hex:string)=>({type:'solid' as const,color:[1,3,5].map(i=>parseInt(hex.slice(i,i+2),16)/255).concat(1) as [number,number,number,number]});
/** Compile a concise art direction into real, editable document objects. */
export function composeSlide(document:DesignDocument,board:Artboard,raw:SlideRecipe,theme:DesignTheme,index:number,count:number):Operation[]{
 const recipe=slideRecipeSchema.parse(raw),p=palettes[theme],sx=board.frame.w/1600,sy=board.frame.h/900,unit=Math.min(sx,sy),font_id=Object.keys(document.fonts)[0];
 if(!font_id)throw new DesignError(422,'DESIGN_FONT_MISSING','Registre uma fonte antes de criar texto.');
 const nodes:Node[]=[];let order=0;
 const shape=(name:string,x:number,y:number,w:number,h:number,color:string,radius=24)=>nodes.push({id:`${board.id}:${name}`,name,artboard_id:board.id,kind:'rect',frame:{x:x*sx,y:y*sy,w:w*sx,h:h*sy},z_index:order++,style:{fills:[paint(color)],corner_radii:{tl:radius*unit,tr:radius*unit,bl:radius*unit,br:radius*unit}},metadata:{semantic_role:name.startsWith('card')?'card':'decoration'}});
 const text=(role:string,value:string,x:number,y:number,w:number,h:number,size:number,color=p.ink)=>{
  const fitted=Math.min(size,Math.max(Math.min(size,18),Math.sqrt((w*h)/(Math.max(value.length,1)*.58*1.14))));
  nodes.push({id:`${board.id}:${role}`,name:role==='title'?'Título':role==='subtitle'?'Subtítulo':role,artboard_id:board.id,kind:'text',frame:{x:x*sx,y:y*sy,w:w*sx,h:h*sy},z_index:100+order++,text:{runs:[{text:value,font_id,font_size:fitted*unit,fill:paint(color)}],line_height:1.13,wrap:true,overflow:'clip'},metadata:{semantic_role:role}});
 };
 text('footer',`${String(index+1).padStart(2,'0')} / ${String(count).padStart(2,'0')}`,80,834,180,24,15,p.muted);
 text('kicker',(recipe.kicker||(index===0?'UMA NOVA FORMA DE CRIAR':'DO CONTEXTO À CRIAÇÃO')).toUpperCase(),80,65,1100,30,17,p.muted);
 const items=recipe.items??[];
 if(recipe.layout==='cover'||recipe.layout==='closing'){
  text('title',recipe.title,80,185,850,290,94);
  if(recipe.subtitle)text('subtitle',recipe.subtitle,85,510,750,170,32,p.muted);
  shape('visual-back',1090,169,360,510,p.alternate,40);shape('visual-main',1010,214,430,470,p.accent,40);
  shape('visual-pill',1042,246,150,40,'#F7F7EF',20);
  text('visual-label',recipe.layout==='closing'?'VAMOS CRIAR':'SUA PRÓXIMA IDEIA',1060,258,320,40,16,'#19302B');
  const labels=items.length?items.slice(0,3):[{title:'Ideia'},{title:'Design'},{title:'Pronto para compartilhar'}];
  labels.forEach((item,i)=>{shape(`card-${i}`,1042,330+i*92,365,72,i===1?'#F7F7EF':'#E7F2C4',18);text(`visual-item-${i}`,item.title,1064,352+i*92,320,43,23,'#19302B');});
  shape('cover-rule',84,728,110,5,p.accent,2);
 }else if(recipe.layout==='statement'){
  shape('statement-stripe',80,175,10,485,p.accent,4);text('title',recipe.title,135,185,1280,320,96);
  if(recipe.subtitle)text('subtitle',recipe.subtitle,140,550,1030,150,34,p.muted);
 }else if(recipe.layout==='split'){
  text('title',recipe.title,80,160,675,260,70);if(recipe.subtitle)text('subtitle',recipe.subtitle,85,465,630,210,31,p.muted);
  shape('split-panel',850,160,670,590,p.card,32);
  (items.length?items:[{title:'Uma ideia clara',body:'Conteúdo e direção no mesmo lugar.'},{title:'Espaço para experimentar',body:'Objetos editáveis, sem começar do zero.'},{title:'Pronto para compartilhar',body:'Escolha o formato que sua ideia precisa.'}]).slice(0,3).forEach((item,i)=>{
   shape(`card-marker-${i}`,888,204+i*171,47,47,p.accent,14);text(`item-index-${i}`,String(i+1).padStart(2,'0'),901,218+i*171,35,28,17,'#19302B');
   text(`item-title-${i}`,item.title,962,203+i*171,500,76,31);if(item.body)text(`item-body-${i}`,item.body,964,280+i*171,490,75,23,p.muted);
  });
 }else{
  text('title',recipe.title,80,145,1400,160,72);if(recipe.subtitle)text('subtitle',recipe.subtitle,85,308,1280,90,27,p.muted);
  const list=(items.length?items:[{title:'Mais clareza',body:'Uma mensagem forte para cada página.'},{title:'Mais liberdade',body:'Explore, ajuste e mantenha tudo editável.'},{title:'Mais possibilidades',body:'A mesma ideia em formatos diferentes.'}]).slice(0,recipe.layout==='steps'?4:6);
  const cols=list.length<=4?list.length:3,rows=Math.ceil(list.length/cols),gap=22,width=(1440-gap*(cols-1))/cols,height=rows===1?310:177;
  list.forEach((item,i)=>{const x=80+(i%cols)*(width+gap),y=420+Math.floor(i/cols)*(height+20),color=i%3===0?'#19302B':p.ink,muted=i%3===0?'#486035':p.muted;
   shape(`card-${i}`,x,y,width,height,i%3===0?p.accent:p.card,26);text(`item-index-${i}`,String(i+1).padStart(2,'0'),x+26,y+25,100,28,17,muted);
   text(`item-title-${i}`,item.title,x+26,y+68,width-52,rows===1?110:52,rows===1?36:28,color);
   if(item.body)text(`item-body-${i}`,item.body,x+26,y+(rows===1?185:121),width-52,rows===1?100:45,rows===1?24:18,muted);
  });
 }
 return [{op:document.artboards.some(b=>b.id===board.id)?'artboard.replace':'artboard.add',artboard:{...board,name:recipe.title,background:paint(p.paper),clip_content:true,metadata:{...board.metadata,design_theme:theme,layout:recipe.layout}}},
  ...Object.values(document.nodes).filter(n=>n.artboard_id===board.id&&!n.parent_id).map((n):Operation=>({op:'node.remove',id:n.id,cascade:true})),...nodes.map((node):Operation=>({op:'node.add',node}))];
}
export type TextRole='title'|'subtitle'|'body'|'selected'|'document_title';
export function requestedTextRole(message:string):TextRole|undefined{
 const s=message.normalize('NFD').replace(/[\u0300-\u036f]/g,'').toLowerCase();
 if(/(?:nome|titulo)\s+d[oa]\s+(?:arquivo|projeto|documento|design|apresentacao)/.test(s))return 'document_title';
 if(/subtitulo/.test(s))return 'subtitle';if(/\btitulo\b|\bheadline\b/.test(s))return 'title';if(/texto\s+(?:principal|de apoio)|\bcorpo\b/.test(s))return 'body';
}
export function resolveTextNode(document:DesignDocument,boardId:string|undefined,role:TextRole,selection:string[]=[]):Node|undefined{
 const all=Object.values(document.nodes).filter((n):n is Node & {kind:'text'}=>n.kind==='text'&&n.visible!==false&&(!boardId||n.artboard_id===boardId));
 if(role==='selected')return selection.map(id=>document.nodes[id]).find(n=>n?.kind==='text');
 const aliases=role==='title'?['title','heading']:role==='subtitle'?['subtitle']:['body'];
 const exact=all.find(n=>aliases.includes(String(n.metadata?.semantic_role))||aliases.some(a=>n.id.endsWith(':'+a)));if(exact)return exact;
 if(role==='title')return all.sort((a,b)=>Math.max(...b.text.runs.map(r=>r.font_size))-Math.max(...a.text.runs.map(r=>r.font_size))||a.frame.y-b.frame.y)[0];
 return role==='body'?all.filter(n=>n!==resolveTextNode(document,boardId,'title')).sort((a,b)=>b.frame.y-a.frame.y)[0]:undefined;
}
export function newCompositionBoard(document:DesignDocument,index:number,plan:{request_id:string;width:number;height:number},taskId:string,reuse?:Artboard):Artboard{
 return {id:reuse?.id??`board:${randomUUID()}`,name:`Slide ${index+1}`,frame:{x:reuse?.frame.x??Math.max(-80,...document.artboards.map(b=>b.frame.x+b.frame.w))+80,y:0,w:plan.width,h:plan.height},metadata:{...reuse?.metadata,generation_request_id:plan.request_id,generation_task_id:taskId,generation_index:index}};
}
