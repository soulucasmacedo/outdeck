import {createHash} from 'node:crypto';
import {mkdtemp,readFile,realpath,rm,stat} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {basename,dirname,join,resolve} from 'node:path';
import {DOMParser} from '@xmldom/xmldom';
import svgpath from 'svgpath';
import {z} from 'zod/v3';
import type {DesignDocument,Frame,Json,Node,NodeStyle,Operation,Paint,PathCommand,Stroke,TextData} from '@outdeck/design-model';
import {DesignError,designBinary,runDesignProcess} from './design-core.js';
import {loadDesignResources} from './design-resources.js';
import {saveDesignAsset} from './design-assets.js';

export type TextConversionOptions={mode?:'paths'|'png';fill?:Paint|'none';stroke?:Stroke|null;scale?:number};
type ConversionResult={operations:Operation[];node_id:string;mode:'paths'|'png';path_count?:number;asset_id?:string;message:string};
const MAX_PIXELS=16_000_000,MAX_PATHS=256,MAX_COMMANDS=160_000;
const rgba=z.tuple([z.number().min(0).max(1),z.number().min(0).max(1),z.number().min(0).max(1),z.number().min(0).max(1)]);
const point=z.tuple([z.number().finite(),z.number().finite()]);
const paint=z.discriminatedUnion('type',[z.object({type:z.literal('solid'),color:rgba}).strict(),z.object({type:z.literal('linear_gradient'),from:point,to:point,stops:z.array(z.object({offset:z.number().min(0).max(1),color:rgba}).strict()).min(2).max(64)}).strict()]);
const stroke=z.object({paint,width:z.number().finite().min(0).max(1000),align:z.enum(['inside','center','outside']).optional(),dash:z.array(z.number().finite().min(0)).max(32).optional(),cap:z.enum(['butt','round','square']).optional(),join:z.enum(['miter','round','bevel']).optional()}).strict();
const styleSchema=z.object({opacity:z.number().finite().min(0).max(1).optional(),blend_mode:z.enum(['normal','multiply','screen','overlay','darken','lighten','difference','exclusion']).optional(),fills:z.array(paint).max(32).optional(),stroke:stroke.nullable().optional(),corner_radii:z.object({tl:z.number().finite().min(0),tr:z.number().finite().min(0),br:z.number().finite().min(0),bl:z.number().finite().min(0)}).strict().optional(),effects:z.array(z.discriminatedUnion('type',[z.object({type:z.literal('blur'),radius:z.number().finite().min(0).max(10000)}).strict(),z.object({type:z.literal('shadow'),color:rgba,blur:z.number().finite().min(0).max(10000),offset_x:z.number().finite(),offset_y:z.number().finite()}).strict(),z.object({type:z.literal('blend_if'),channel:z.enum(['luminance','r','g','b']),source:rgba,backdrop:rgba}).strict()])).max(32).optional()}).strict();
const optionsSchema=z.object({mode:z.enum(['paths','png']).default('paths'),fill:z.union([paint,z.literal('none')]).optional(),stroke:stroke.nullable().optional(),scale:z.number().finite().min(.1).max(4).default(1)}).strict();
const textSchema=z.object({runs:z.array(z.object({text:z.string().max(8192),font_id:z.string().min(1).max(160),font_size:z.number().finite().positive().max(2000),fill:paint.nullable().optional(),letter_spacing:z.number().finite().optional()}).strict()).min(1).max(64),align:z.enum(['left','center','right','justify']).optional(),vertical_align:z.enum(['top','middle','bottom']).optional(),line_height:z.number().finite().positive().optional(),wrap:z.boolean().optional(),overflow:z.enum(['visible','clip']).optional()}).strict();
function fail(code:string,message:string):never{throw new DesignError(422,code,message);}
const clone=<T>(value:T):T=>structuredClone(value);

function editableNode(document:DesignDocument,id:string):Node{
 const node=document.nodes[id];if(!node)fail('DESIGN_TEXT_TARGET','O objeto de texto não existe.');
 const board=document.artboards.find(b=>b.id===node.artboard_id);if(!board)fail('DESIGN_TEXT_TARGET','A prancheta do texto não existe.');
 if(board.locked)fail('DESIGN_TEXT_LOCKED','Desbloqueie a prancheta antes de converter o texto.');
 let current:Node|undefined=node;const seen=new Set<string>();
 while(current){if(seen.has(current.id))fail('DESIGN_TEXT_PARENT','A hierarquia do texto contém um ciclo.');seen.add(current.id);if(current.locked)fail('DESIGN_TEXT_LOCKED','Desbloqueie o texto e seus grupos antes da conversão.');current=current.parent_id?document.nodes[current.parent_id]:undefined;}
 return node;
}

/** Only exports one detached text node. Compositing belongs to the replacement
 * group, so opacity, rotation, blend modes and effects are never baked twice. */
function isolatedText(document:DesignDocument,node:Extract<Node,{kind:'text'}>):DesignDocument{
 const local=clone(node);local.frame={...local.frame,x:0,y:0};local.parent_id=null;local.rotation=0;local.visible=true;local.locked=false;local.style={...local.style,opacity:1,blend_mode:'normal',effects:[]};local.text.overflow='visible';
 return {...document,artboards:[{id:node.artboard_id,name:'Texto isolado',frame:{x:0,y:0,w:node.frame.w,h:node.frame.h},background:null,clip_content:false}],nodes:{[node.id]:local}};
}

async function nativeExport(document:DesignDocument,format:'svg'|'png',scale:number,signal?:AbortSignal):Promise<Buffer>{
 const base=await realpath(tmpdir()),directory=await mkdtemp(join(base,'outdeck-text-conversion-')),output=join(directory,'artifact');
 try{
  const result=await runDesignProcess(designBinary('export'),{document,format,background:'transparent',scale,assets:await loadDesignResources(document)},['--output',output],signal,60_000),receipt=result.receipt;
  const info=await stat(output),limit=format==='svg'?4*1024*1024:12*1024*1024;
  if(result.path!==output||!receipt||receipt.source_document_id!==document.id||receipt.source_version!==document.version||receipt.extension!==format||receipt.content_type!==(format==='svg'?'image/svg+xml':'image/png')||!info.isFile()||info.size<=0||info.size>limit||receipt.bytes!==info.size)throw new DesignError(502,'DESIGN_TEXT_EXPORT','O exportador não confirmou o texto solicitado.');
  const bytes=await readFile(output);
  if(createHash('sha256').update(bytes).digest('hex')!==receipt.sha256)throw new DesignError(502,'DESIGN_TEXT_EXPORT','A integridade da conversão não foi confirmada.');
  if(format==='svg'&&receipt.fidelity!=='vector')fail('DESIGN_TEXT_OUTLINE','A conversão em curvas precisa produzir vetores reais.');
  return bytes;
 }finally{
  // Only the exact mkdtemp child is eligible for recursive cleanup.
  const actual=await realpath(directory);if(dirname(actual)!==base||!basename(actual).startsWith('outdeck-text-conversion-')||actual!==resolve(directory))throw new DesignError(500,'DESIGN_TEXT_TEMP','Diretório temporário inválido.');
  await rm(actual,{recursive:true,force:true,maxRetries:3,retryDelay:100});
 }
}

function commands(source:string,transform:string):PathCommand[]{
 const result:PathCommand[]=[];
 svgpath(source).abs().unshort().unarc().transform(transform).iterate((segment,_index,x,y)=>{
  const s=segment as any[];if(s.slice(1).some(v=>!Number.isFinite(v)||Math.abs(v)>1e7))fail('DESIGN_TEXT_PATH','A fonte produziu uma curva inválida.');
  switch(s[0]){case'M':result.push({op:'move',x:s[1],y:s[2]});break;case'L':result.push({op:'line',x:s[1],y:s[2]});break;case'H':result.push({op:'line',x:s[1],y});break;case'V':result.push({op:'line',x,y:s[1]});break;case'C':result.push({op:'cubic',x1:s[1],y1:s[2],x2:s[3],y2:s[4],x:s[5],y:s[6]});break;case'Q':result.push({op:'quadratic',x1:s[1],y1:s[2],x:s[3],y:s[4]});break;case'Z':case'z':result.push({op:'close'});break;default:fail('DESIGN_TEXT_PATH','Comando de curva não suportado.');}
 });return result;
}
function transformPoint(x:number,y:number,transform:string):[number,number]{const p=commands(`M ${x} ${y}`,transform)[0] as {x:number;y:number};return[p.x,p.y];}
function solid(value:string,alpha=1):Paint{
 const named:Record<string,string>={black:'#000000',white:'#ffffff'};value=named[value]??value;
 if(/^#[a-f\d]{3}$/i.test(value))value='#'+value.slice(1).split('').map(c=>c+c).join('');
 if(!/^#[a-f\d]{6}$/i.test(value)||!Number.isFinite(alpha)||alpha<0||alpha>1)fail('DESIGN_TEXT_PAINT','O texto contém um preenchimento não suportado.');
 return{type:'solid',color:[parseInt(value.slice(1,3),16)/255,parseInt(value.slice(3,5),16)/255,parseInt(value.slice(5,7),16)/255,alpha]};
}

/** Parse only the locally generated, fully outlined SVG. This deliberately
 * rejects text, raster images, uses, scripts, masks and external resources. */
function outlinedPaths(source:string,node:Extract<Node,{kind:'text'}>,options:z.infer<typeof optionsSchema>):Node[]{
 if(/<!DOCTYPE|<!ENTITY|<\?/i.test(source))fail('DESIGN_TEXT_OUTLINE','Saída vetorial inválida.');
 let xml:any;try{xml=new DOMParser({onError:()=>{throw Error('Invalid XML');}}).parseFromString(source,'image/svg+xml');}catch{fail('DESIGN_TEXT_OUTLINE','A saída vetorial não é XML válido.');}
 if(xml.documentElement?.localName!=='svg')fail('DESIGN_TEXT_OUTLINE','O exportador não retornou SVG.');
 const gradients=new Map<string,any>();for(const gradient of Array.from(xml.getElementsByTagName('linearGradient')) as any[])gradients.set(gradient.getAttribute('id'),gradient);
 const digest=createHash('sha256').update(node.id+'\0'+source).digest('hex').slice(0,20),nodes:Node[]=[];let total=0,elements=0;
 function readPaint(value:string,alpha:number,transform:string):Paint{
  const match=/^url\(#([\w.-]+)\)$/.exec(value);if(!match)return solid(value,alpha);
  const gradient=gradients.get(match[1]);if(!gradient||gradient.getAttribute('gradientUnits')!=='userSpaceOnUse')fail('DESIGN_TEXT_PAINT','Gradiente não suportado na conversão.');
  const tx=transform+' '+(gradient.getAttribute('gradientTransform')||''),n=(key:string)=>Number(gradient.getAttribute(key)||0);
  const stops=Array.from(gradient.childNodes).filter((n:any)=>n.nodeType===1).map((s:any)=>{if(s.localName!=='stop')fail('DESIGN_TEXT_PAINT','Parada de gradiente inválida.');const color=solid(s.getAttribute('stop-color')||'#000000',Number(s.getAttribute('stop-opacity')||1)*alpha) as Extract<Paint,{type:'solid'}>;return{offset:Number(s.getAttribute('offset')),color:color.color};});
  const candidate={type:'linear_gradient',from:transformPoint(n('x1'),n('y1'),tx),to:transformPoint(n('x2'),n('y2'),tx),stops};const parsed=paint.safeParse(candidate);if(!parsed.success)fail('DESIGN_TEXT_PAINT','O gradiente da fonte não pôde ser preservado.');return parsed.data;
 }
 function visit(el:any,inherited:Record<string,string>,transform:string,parentOpacity:number){
  if(++elements>2048)fail('DESIGN_TEXT_LIMIT','O texto produziu elementos demais.');
  const tag=el.localName;if(['title','desc','defs'].includes(tag))return;
  if(!['svg','g','path'].includes(tag))fail('DESIGN_TEXT_OUTLINE','A conversão precisa conter somente curvas vetoriais.');
  if(el.hasAttribute('clip-path')||el.hasAttribute('filter')||el.hasAttribute('mask'))fail('DESIGN_TEXT_OUTLINE','O texto isolado contém um recorte não suportado.');
  const styles={...inherited};for(const key of ['fill','fill-opacity','fill-rule','stroke','stroke-opacity','stroke-width','stroke-linecap','stroke-linejoin'])if(el.hasAttribute(key))styles[key]=el.getAttribute(key);
  const css=el.getAttribute('style')||'';for(const part of css.split(';')){const[k,v]=part.split(':');if(!k||!v)continue;if(['isolation','mix-blend-mode'].includes(k.trim())&&['isolate','normal'].includes(v.trim()))continue;fail('DESIGN_TEXT_OUTLINE','A conversão contém um estilo não suportado.');}
  const opacity=parentOpacity*Number(el.getAttribute('opacity')||1);if(!Number.isFinite(opacity)||opacity<0||opacity>1)fail('DESIGN_TEXT_PAINT','Opacidade inválida.');
  transform+=' '+(el.getAttribute('transform')||'');
  if(tag==='path'){
   const path=commands(el.getAttribute('d')||'',transform);total+=path.length;if(!path.length||nodes.length>=MAX_PATHS||total>MAX_COMMANDS)fail('DESIGN_TEXT_LIMIT','O texto produz curvas demais. Converta um trecho menor.');
   const fills=options.fill==='none'?[]:options.fill?[clone(options.fill)]:styles.fill==='none'?[]:[readPaint(styles.fill||'#000000',Number(styles['fill-opacity']??1),transform)];
   const pathStroke=options.stroke!==undefined?clone(options.stroke):styles.stroke&&styles.stroke!=='none'?{paint:readPaint(styles.stroke,Number(styles['stroke-opacity']??1),transform),width:Number(styles['stroke-width']||1),cap:styles['stroke-linecap'] as Stroke['cap'],join:styles['stroke-linejoin'] as Stroke['join']}:null;
   const id=`text-path:${digest}:${nodes.length}`;
   nodes.push({id,kind:'path',artboard_id:node.artboard_id,parent_id:node.id,name:'Curvas tipográficas',frame:{x:0,y:0,w:node.frame.w,h:node.frame.h},z_index:nodes.length,path:{commands:path,fill_rule:styles['fill-rule']==='evenodd'?'evenodd':'nonzero'},style:{fills,stroke:pathStroke,opacity},metadata:{text_conversion_owner:node.id}});
  }
  for(let child=el.firstChild;child;child=child.nextSibling)if(child.nodeType===1)visit(child,styles,transform,opacity);
 }
 visit(xml.documentElement,{},'',1);if(!nodes.length)fail('DESIGN_TEXT_EMPTY','O texto não contém glifos visíveis para converter.');return nodes;
}

// Bézier control points form a conservative hull. It cannot crop a visible
// glyph, and avoids allocating a full artboard just to rasterize one word.
function rasterBounds(nodes:Node[],frame:Frame,clip:boolean):Frame{
 if(clip)return{x:0,y:0,w:frame.w,h:frame.h};
 let minX=Infinity,minY=Infinity,maxX=-Infinity,maxY=-Infinity,pad=2;
 for(const node of nodes){if(node.kind!=='path')continue;pad=Math.max(pad,(node.style?.stroke?.width??0)*2+2);for(const command of node.path.commands){for(const [x,y]of command.op==='close'?[]:command.op==='cubic'?[[command.x,command.y],[command.x1,command.y1],[command.x2,command.y2]]:command.op==='quadratic'?[[command.x,command.y],[command.x1,command.y1]]:[[command.x,command.y]]){minX=Math.min(minX,x);minY=Math.min(minY,y);maxX=Math.max(maxX,x);maxY=Math.max(maxY,y);}}}
 const x=Math.floor(minX-pad),y=Math.floor(minY-pad);return{x,y,w:Math.max(1,Math.ceil(maxX+pad)-x),h:Math.max(1,Math.ceil(maxY+pad)-y)};
}

/** Conservative real-glyph bounds for preflight. Does not replace the node or
 * save an asset. Bezier control hulls may overestimate ink, never invent it. */
export async function designTextInkBounds(document:DesignDocument,node:Extract<Node,{kind:'text'}>,signal?:AbortSignal):Promise<Frame>{
 const svg=await nativeExport(isolatedText(document,node),'svg',1,signal);
 return rasterBounds(outlinedPaths(svg.toString('utf8'),node,optionsSchema.parse({})),node.frame,false);
}

export async function convertDesignText(document:DesignDocument,nodeId:string,rawOptions:TextConversionOptions={},signal?:AbortSignal):Promise<ConversionResult>{
 const node=editableNode(document,nodeId);if(node.kind!=='text')fail('DESIGN_TEXT_KIND','Selecione um texto editável para converter.');
 const parsedOptions=optionsSchema.safeParse(rawOptions);if(!parsedOptions.success)fail('DESIGN_TEXT_OPTIONS','Escolha curvas ou PNG e opções válidas de preenchimento, contorno e escala.');const options=parsedOptions.data;
 const parsedText=textSchema.safeParse(node.text);if(!parsedText.success||node.text.runs.reduce((n,r)=>n+r.text.length,0)>8192||Buffer.byteLength(JSON.stringify(node))>256*1024)fail('DESIGN_TEXT_LIMIT','Converta um texto de até 8.192 caracteres e 64 trechos.');
 if(!Number.isFinite(node.frame.w)||!Number.isFinite(node.frame.h)||node.frame.w<=0||node.frame.h<=0||Math.max(node.frame.w,node.frame.h)>8192||node.frame.w*node.frame.h>MAX_PIXELS)fail('DESIGN_TEXT_LIMIT','A caixa de texto excede o limite da conversão.');
 const svg=await nativeExport(isolatedText(document,node),'svg',1,signal),paths=outlinedPaths(svg.toString('utf8'),node,options);
 const composite:NodeStyle={opacity:node.style?.opacity,blend_mode:node.style?.blend_mode,effects:clone(node.style?.effects??[]),corner_radii:clone(node.style?.corner_radii)};
 const group:Node={id:node.id,kind:'group',name:node.name,artboard_id:node.artboard_id,parent_id:node.parent_id,frame:clone(node.frame),rotation:node.rotation,z_index:node.z_index,visible:node.visible,locked:node.locked,user_edited:node.user_edited,clip_content:node.text.overflow==='clip',style:composite,metadata:clone(node.metadata??{})};
 let children=paths,assetId:string|undefined;const operations:Operation[]=[];
 if(options.mode==='png'){
  const bounds=rasterBounds(paths,node.frame,node.text.overflow==='clip');
  if(Math.max(bounds.w*options.scale,bounds.h*options.scale)>8192||Math.ceil(bounds.w*options.scale)*Math.ceil(bounds.h*options.scale)>MAX_PIXELS)fail('DESIGN_TEXT_LIMIT','O PNG do texto excederia 16 milhões de pixels. Reduza a escala.');
  const localGroup:Node={...clone(group),parent_id:null,frame:{x:-bounds.x,y:-bounds.y,w:node.frame.w,h:node.frame.h},rotation:0,visible:true,locked:false,style:{corner_radii:node.style?.corner_radii}};
  const local:DesignDocument={...document,artboards:[{id:node.artboard_id,name:'Texto rasterizado',frame:{x:0,y:0,w:bounds.w,h:bounds.h},background:null,clip_content:false}],nodes:Object.fromEntries([localGroup,...paths].map(n=>[n.id,n]))};
  const png=await nativeExport(local,'png',options.scale,signal);
  if(png.length<33||!png.subarray(0,8).equals(Buffer.from([137,80,78,71,13,10,26,10]))||![4,6].includes(png[25]))throw new DesignError(502,'DESIGN_TEXT_PNG','A conversão não retornou PNG transparente.');
  const width=png.readUInt32BE(16),height=png.readUInt32BE(20);if(!width||!height||width*height>MAX_PIXELS)fail('DESIGN_TEXT_LIMIT','Dimensões do PNG inválidas.');
  const asset=await saveDesignAsset(png,'png','image/png',{source:'text-rasterization',source_node_id:node.id,source_document_id:document.id,source_version:document.version},{width,height});assetId=asset.id;operations.push({op:'asset.put',asset});
  children=[{id:`text-raster:${createHash('sha256').update(node.id+asset.id).digest('hex').slice(0,24)}`,kind:'image',artboard_id:node.artboard_id,parent_id:node.id,name:'Texto rasterizado',frame:bounds,z_index:0,image:{asset_id:asset.id,fit:'stretch'},metadata:{text_conversion_owner:node.id}}];
 }
 for(const child of children)if(document.nodes[child.id])fail('DESIGN_TEXT_COLLISION','Um objeto com o identificador desta conversão já existe.');
 group.metadata!.text_conversion={version:1,mode:options.mode,original:clone(node) as unknown as Json,children:children.map(n=>n.id)};
 operations.push({op:'node.replace',node:group},...children.map(child=>({op:'node.add' as const,node:child})));
 return{operations,node_id:node.id,mode:options.mode,path_count:paths.length,...(assetId?{asset_id:assetId}:{}),message:options.mode==='paths'?'Texto convertido em curvas nativas editáveis; o original pode ser restaurado.':'Texto rasterizado em PNG transparente; o original pode ser restaurado.'};
}

export function restoreDesignText(document:DesignDocument,nodeId:string):{operations:Operation[];node_id:string;message:string}{
 const node=editableNode(document,nodeId),snapshot=node.metadata?.text_conversion as any;
 if(node.kind!=='group'||!snapshot||snapshot.version!==1||!['paths','png'].includes(snapshot.mode)||!snapshot.original||snapshot.original.kind!=='text'||snapshot.original.id!==node.id||!Array.isArray(snapshot.children)||snapshot.children.length>MAX_PATHS||new Set(snapshot.children).size!==snapshot.children.length||Buffer.byteLength(JSON.stringify(snapshot))>512*1024)fail('DESIGN_TEXT_RESTORE','Este objeto não possui um original de texto válido.');
 const parsed=textSchema.safeParse(snapshot.original.text);if(!parsed.success||parsed.data.runs.reduce((n,r)=>n+r.text.length,0)>8192)fail('DESIGN_TEXT_RESTORE','O texto original não é válido.');
 for(const run of parsed.data.runs)if(!document.fonts[run.font_id]||document.assets[document.fonts[run.font_id].asset_id]?.kind!=='font')fail('DESIGN_TEXT_RESTORE_FONT','A fonte original precisa estar registrada antes de restaurar.');
 const expected=new Set<string>(snapshot.children),children=Object.values(document.nodes).filter(n=>n.parent_id===node.id);
 if(children.some(child=>!expected.has(child.id)||child.metadata?.text_conversion_owner!==node.id)||snapshot.children.some((id:unknown)=>typeof id!=='string'||!document.nodes[id]||document.nodes[id].parent_id!==node.id||document.nodes[id].metadata?.text_conversion_owner!==node.id))fail('DESIGN_TEXT_RESTORE_CHILDREN','O grupo recebeu outros objetos. Preserve-os antes de restaurar o texto.');
 if(Object.values(document.nodes).some(n=>n.parent_id&&expected.has(n.parent_id)))fail('DESIGN_TEXT_RESTORE_CHILDREN','A conversão contém objetos adicionais que precisam ser preservados.');
 for(const child of children)editableNode(document,child.id);
 // Snapshot identities/frames/parents are never executable. Current placement,
 // permissions and board always win, even if metadata was imported or edited.
 const original=snapshot.original as Extract<Node,{kind:'text'}>,originalStyle=styleSchema.safeParse(original.style??{});
 if(!originalStyle.success||(original.metadata!==undefined&&(!original.metadata||typeof original.metadata!=='object'||Array.isArray(original.metadata))))fail('DESIGN_TEXT_RESTORE','Os estilos ou metadados originais não são válidos.');
 const restored:Node={id:node.id,kind:'text',name:node.name,artboard_id:node.artboard_id,parent_id:node.parent_id,frame:clone(node.frame),rotation:node.rotation,z_index:node.z_index,visible:node.visible,locked:node.locked,user_edited:node.user_edited,text:clone(parsed.data) as TextData,style:{...clone(originalStyle.data),opacity:node.style?.opacity,blend_mode:node.style?.blend_mode,effects:clone(node.style?.effects??[]),corner_radii:clone(node.style?.corner_radii)},metadata:clone(original.metadata??{})};
 delete restored.metadata!.text_conversion;
 return{operations:[...children.map(child=>({op:'node.remove' as const,id:child.id,cascade:false})),{op:'node.replace',node:restored}],node_id:node.id,message:'Texto editável original restaurado, preservando a posição atual.'};
}
