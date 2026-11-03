import type {DesignDocument,Node} from '@outdeck/design-model';
import {measureDesignText} from './design-text-metrics.js';
import {loadDesignResources} from './design-resources.js';
import {contrastRatio} from './design-palettes.js';
export interface DesignIssue {code:string;severity:'error'|'warning'|'info';artboard_id:string;node_id?:string;message:string}
type Matrix=[number,number,number,number,number,number];
const multiply=(a:Matrix,b:Matrix):Matrix=>[a[0]*b[0]+a[2]*b[1],a[1]*b[0]+a[3]*b[1],a[0]*b[2]+a[2]*b[3],a[1]*b[2]+a[3]*b[3],a[0]*b[4]+a[2]*b[5]+a[4],a[1]*b[4]+a[3]*b[5]+a[5]];
export function designNodeBounds(document:DesignDocument,node:Node){
 const chain:Node[]=[];let current:Node|undefined=node;const visited=new Set<string>();while(current){if(visited.has(current.id))break;visited.add(current.id);chain.unshift(current);current=current.parent_id?document.nodes[current.parent_id]:undefined;}
 let m:Matrix=[1,0,0,1,0,0];for(const n of chain){const r=(n.rotation??0)*Math.PI/180,c=Math.cos(r),s=Math.sin(r),x=n.frame.w/2,y=n.frame.h/2;m=multiply(m,[c,s,-s,c,n.frame.x+x-c*x+s*y,n.frame.y+y-s*x-c*y]);}
 const points=[[0,0],[node.frame.w,0],[0,node.frame.h],[node.frame.w,node.frame.h]].map(([x,y])=>[m[0]*x+m[2]*y+m[4],m[1]*x+m[3]*y+m[5]]);
 const x=Math.min(...points.map(p=>p[0])),y=Math.min(...points.map(p=>p[1]));return {x,y,w:Math.max(...points.map(p=>p[0]))-x,h:Math.max(...points.map(p=>p[1]))-y};
}
const hex=(c:number[])=>'#'+c.slice(0,3).map(v=>Math.round(v*255).toString(16).padStart(2,'0')).join('');
export async function reviewDesign(document:DesignDocument,boards=document.artboards.map(b=>b.id),options:{text?:boolean;assets?:boolean}={}){
 const issues:DesignIssue[]=[],nodes=Object.values(document.nodes).filter(n=>boards.includes(n.artboard_id)&&n.visible!==false);
 const maskIds=new Set(nodes.flatMap(n=>n.kind==='group'&&n.mask?[n.mask.node_id]:[]));
 const isMaskSource=(node:Node)=>{let current:Node|undefined=node;const seen=new Set<string>();while(current&&!seen.has(current.id)){seen.add(current.id);if(maskIds.has(current.id))return true;current=current.parent_id?document.nodes[current.parent_id]:undefined;}return false;};
 if(options.assets!==false){try{await loadDesignResources({...document,nodes:Object.fromEntries(nodes.map(n=>[n.id,n]))});}catch(error){issues.push({code:'RESOURCE_UNAVAILABLE',severity:'error',artboard_id:boards[0]??'',message:error instanceof Error?error.message:'Recurso indisponível.'});}}
 for(const n of nodes){
  const board=document.artboards.find(b=>b.id===n.artboard_id);if(!board)continue;const box=designNodeBounds(document,n);
  if((box.x<-.5||box.y<-.5||box.x+box.w>board.frame.w+.5||box.y+box.h>board.frame.h+.5)&&n.metadata?.allow_bleed!==true)issues.push({code:'OUTSIDE_ARTBOARD',severity:n.kind==='text'?'warning':'info',artboard_id:board.id,node_id:n.id,message:'O objeto ultrapassa a prancheta; confirme se o recorte é intencional.'});
  if(n.kind==='image'&&!document.assets[n.image.asset_id])issues.push({code:'MISSING_IMAGE',severity:'error',artboard_id:board.id,node_id:n.id,message:'A imagem não está registrada no documento.'});
  if(n.kind==='text'&&options.text!==false){
   try{const metrics=await measureDesignText(document,n);if(metrics.missing_glyphs.length)issues.push({code:'MISSING_FONT_GLYPHS',severity:'error',artboard_id:board.id,node_id:n.id,message:`A fonte não contém: ${metrics.missing_glyphs.flatMap(issue=>issue.characters).join(' ')}. Use uma fonte compatível ou um recurso vetorial.`});if(metrics.overflow_x||metrics.overflow_y)issues.push({code:'TEXT_OVERFLOW',severity:'warning',artboard_id:board.id,node_id:n.id,message:`Medição auxiliar da fonte: ${Math.ceil(metrics.width)} × ${Math.ceil(metrics.height)} px para quadro ${n.frame.w} × ${n.frame.h} px. Confira a renderização final.`});}catch(error){issues.push({code:'TEXT_MEASUREMENT_UNAVAILABLE',severity:'warning',artboard_id:board.id,node_id:n.id,message:error instanceof Error?error.message:'Não foi possível medir o texto.'});}
   if(isMaskSource(n))continue; // Mask brightness/alpha has no flat-text contrast requirement.
   let background=board.background;const siblings=nodes.filter(other=>other.id!==n.id&&other.artboard_id===n.artboard_id&&other.parent_id===n.parent_id&&(other.z_index??0)<(n.z_index??0));
   const behind=siblings.filter(other=>{const b=designNodeBounds(document,other);return b.x<=box.x&&b.y<=box.y&&b.x+b.w>=box.x+box.w&&b.y+b.h>=box.y+box.h;}).sort((a,b)=>(b.z_index??0)-(a.z_index??0))[0];
   if(behind)background=behind.kind==='image'?undefined:behind.style?.fills?.[0];
   if(background?.type==='solid'&&background.color[3]===1&&(n.style?.opacity??1)===1&&(!n.style?.blend_mode||n.style.blend_mode==='normal'))for(const run of n.text.runs){const fill=run.fill;if(fill?.type!=='solid'||fill.color[3]!==1)continue;const large=run.font_size>=24||((document.fonts[run.font_id]?.weight??400)>=700&&run.font_size>=18.667),ratio=contrastRatio(hex(fill.color),hex(background.color));if(ratio<(large?3:4.5))issues.push({code:'LOW_FLAT_CONTRAST',severity:'warning',artboard_id:board.id,node_id:n.id,message:`Contraste ${ratio.toFixed(2)}:1 em cores planas; revise a legibilidade no contexto visual.`});}
  }
 }
 const signatures=new Map<string,string>();for(const board of document.artboards.filter(b=>boards.includes(b.id))){const signature=JSON.stringify(nodes.filter(n=>n.artboard_id===board.id&&!['footer','kicker'].includes(String(n.metadata?.semantic_role))).map(n=>[n.kind,Math.round(n.frame.x/board.frame.w*20),Math.round(n.frame.y/board.frame.h*20),Math.round(n.frame.w/board.frame.w*20),Math.round(n.frame.h/board.frame.h*20)]));if(signatures.has(signature)&&board.metadata?.allow_repeat!==true)issues.push({code:'REPEATED_COMPOSITION',severity:'info',artboard_id:board.id,message:'A disposição repete outra prancheta; mantenha se essa consistência for intencional.'});else signatures.set(signature,board.id);}
 return {review_type:'structural_and_real_font_metrics',pixel_review:false,checked_nodes:nodes.length,errors:issues.filter(i=>i.severity==='error').length,warnings:issues.filter(i=>i.severity==='warning').length,issues:issues.slice(0,100),truncated:issues.length>100};
}
