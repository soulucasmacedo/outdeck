import {DOMParser,XMLSerializer} from '@xmldom/xmldom';
import svgpath from 'svgpath';
import {readFile,realpath} from 'node:fs/promises';
import {resolve,dirname,relative,isAbsolute} from 'node:path';
import {createRequire} from 'node:module';
import type {Frame,Node,Operation,PathCommand} from '@outdeck/design-model';
import {resolveSvgCatalogEntry} from './svg-catalog.js';
import {DesignError} from './design-core.js';
import {saveDesignAsset} from './design-assets.js';
import {scenePaint} from './design-scene.js';
const allowed=new Set('svg g path rect circle ellipse line polyline polygon defs linearGradient radialGradient stop clipPath mask title desc symbol use filter feGaussianBlur feOffset feBlend feColorMatrix feComposite feFlood feMerge feMergeNode feDropShadow text tspan'.split(' '));
export function sanitizeDesignSvg(source:string){
 if(Buffer.byteLength(source)>1024*1024||/<!DOCTYPE|<!ENTITY|<\?/i.test(source))throw new DesignError(422,'DESIGN_SVG_UNSAFE','Use um SVG autocontido de até 1 MB, sem entidades ou instruções XML.');
 let doc:any;try{doc=new DOMParser({onError:()=>{throw Error('Invalid XML');}}).parseFromString(source,'image/svg+xml');}catch{throw new DesignError(422,'DESIGN_SVG_INVALID','O SVG não é um XML válido.');}
 const root=doc.documentElement;if(root?.localName!=='svg')throw new DesignError(422,'DESIGN_SVG_INVALID','O documento precisa ter raiz SVG.');
 let count=0;function visit(node:any){if(node.nodeType!==1)return;if(++count>10000||!allowed.has(node.localName)||(node.namespaceURI&&node.namespaceURI!=='http://www.w3.org/2000/svg'))throw new DesignError(422,'DESIGN_SVG_UNSAFE','O SVG contém elementos não permitidos.');
  for(let i=0;i<node.attributes.length;i++){const a=node.attributes.item(i),name=a.localName.toLowerCase();let value=a.value.trim();
   // A common model transport mistake is URL-encoding a hex color inside raw
   // XML. Normalize only complete hex paints, never decode URLs or arbitrary XML.
   if(['fill','stroke','stop-color','flood-color','color'].includes(name)&&/^%23(?:[a-f\d]{3}|[a-f\d]{4}|[a-f\d]{6}|[a-f\d]{8})$/i.test(value)){value='#'+value.slice(3);a.value=value;}
   if(name.startsWith('on')||/^(?:src|base)$/i.test(name)||((name==='href')&&!/^#[A-Za-z_][\w.-]*$/.test(value))||(!a.name.startsWith('xmlns')&&/javascript:|data:|https?:|\\|@import|expression\s*\(/i.test(value))||(/url\s*\(/i.test(value)&&!/^(?:[^;]*:\s*)?url\(\s*['"]?#[\w.-]+['"]?\s*\)\s*$/i.test(value)))throw new DesignError(422,'DESIGN_SVG_UNSAFE','O SVG não pode conter scripts nem referências externas.');}
  for(let child=node.firstChild;child;child=child.nextSibling)visit(child);
 }visit(root);root.setAttribute('xmlns','http://www.w3.org/2000/svg');
 const box=(root.getAttribute('viewBox')||`0 0 ${parseFloat(root.getAttribute('width'))||256} ${parseFloat(root.getAttribute('height'))||256}`).trim().split(/[ ,]+/).map(Number);
 if(box.length!==4||box.some((v:number)=>!Number.isFinite(v))||box[2]<=0||box[3]<=0)throw new DesignError(422,'DESIGN_SVG_INVALID','O SVG precisa de dimensões válidas.');
 return {svg:new XMLSerializer().serializeToString(doc),root,viewBox:box as [number,number,number,number]};
}
export async function catalogSvg(id:string,variant='duotone'){
 const row=resolveSvgCatalogEntry(id,variant);
 const root=row.library==='phosphor'?resolve(dirname(createRequire(__filename).resolve('@phosphor-icons/core')),'..'):resolve(process.env.DESIGN_FLOWBITE_ROOT??resolve(__dirname,'../../../pptx-studio/apps/processor'));
 const actual=await realpath(resolve(root,row.svg_path)),base=await realpath(root),child=relative(base,actual);if(child.startsWith('..')||isAbsolute(child))throw new DesignError(422,'DESIGN_SVG_PATH','Recurso fora do catálogo.');
 return {row,svg:await readFile(actual,'utf8')};
}
function hex(value:string,fallback:string){value=value==='currentColor'?fallback:value;if(value==='black')value='#000000';if(value==='white')value='#FFFFFF';if(/^#[a-f\d]{3}$/i.test(value))value='#'+value.slice(1).split('').map(c=>c+c).join('');if(!/^#[a-f\d]{6}$/i.test(value))throw Error('Complex SVG paint');return value;}
/** Simple SVG shapes become editable native paths. Complex self-contained SVGs stay vector assets. */
export function svgNativePaths(source:string,artboardId:string,frame:Frame,prefix:string,color='#24312A'):Operation[]|null{
 const parsed=sanitizeDesignSvg(source),[vx,vy,vw,vh]=parsed.viewBox,unit=Math.min(frame.w/vw,frame.h/vh),nodes:Node[]=[];
 const visit=(el:any,style:Record<string,string>,transforms:string)=>{
  const tag=el.localName;if(['title','desc'].includes(tag))return;if(!['svg','g','path','rect','circle','ellipse','line','polyline','polygon'].includes(tag))throw Error('Complex SVG');
  style={...style};for(const key of ['fill','stroke','stroke-width','stroke-linecap','stroke-linejoin','fill-rule','opacity','fill-opacity','stroke-opacity'])if(el.hasAttribute(key))style[key]=el.getAttribute(key);
  if(el.hasAttribute('style'))for(const part of el.getAttribute('style').split(';')){const[k,v]=part.split(':');if(k&&v)style[k.trim()]=v.trim();}
  if(Object.keys(style).some(key=>!['fill','stroke','stroke-width','stroke-linecap','stroke-linejoin','fill-rule','opacity','fill-opacity','stroke-opacity'].includes(key)))throw Error('Complex CSS');
  transforms+=' '+(el.getAttribute('transform')||'');const n=(key:string,def=0)=>Number(el.getAttribute(key)||def);let d='';
  if((tag==='g'&&Number(style.opacity??1)!==1)||(style.stroke&&/scale|matrix/.test(transforms)))throw Error('Complex group compositing');
  if(tag==='path')d=el.getAttribute('d');
  if(tag==='line')d=`M${n('x1')} ${n('y1')}L${n('x2')} ${n('y2')}`;
  if(tag==='polyline'||tag==='polygon'){const points=(el.getAttribute('points')||'').trim().split(/[ ,]+/).map(Number);d=points.map((v:number,i:number)=>i%2?' '+v:(i?'L':'M')+v).join('')+(tag==='polygon'?'Z':'');}
  if(tag==='rect'){const x=n('x'),y=n('y'),w=n('width'),h=n('height'),r=Math.min(n('rx',n('ry')),w/2,h/2);d=r?`M${x+r} ${y}H${x+w-r}A${r} ${r} 0 0 1 ${x+w} ${y+r}V${y+h-r}A${r} ${r} 0 0 1 ${x+w-r} ${y+h}H${x+r}A${r} ${r} 0 0 1 ${x} ${y+h-r}V${y+r}A${r} ${r} 0 0 1 ${x+r} ${y}Z`:`M${x} ${y}H${x+w}V${y+h}H${x}Z`;}
  if(tag==='circle'||tag==='ellipse'){const x=n('cx'),y=n('cy'),rx=n('rx',n('r')),ry=n('ry',n('r'));d=`M${x-rx} ${y}A${rx} ${ry} 0 1 0 ${x+rx} ${y}A${rx} ${ry} 0 1 0 ${x-rx} ${y}Z`;}
  if(d){if(nodes.length>=200)throw Error('Complex SVG');const commands:PathCommand[]=[];
   svgpath(d).abs().unshort().unarc().transform(`scale(${frame.w/vw} ${frame.h/vh}) translate(${-vx} ${-vy}) ${transforms}`).iterate((segment,_index,x,y)=>{const s=segment as any[];switch(s[0]){case'M':commands.push({op:'move',x:s[1],y:s[2]});break;case'L':commands.push({op:'line',x:s[1],y:s[2]});break;case'H':commands.push({op:'line',x:s[1],y});break;case'V':commands.push({op:'line',x,y:s[1]});break;case'C':commands.push({op:'cubic',x1:s[1],y1:s[2],x2:s[3],y2:s[4],x:s[5],y:s[6]});break;case'Q':commands.push({op:'quadratic',x1:s[1],y1:s[2],x:s[3],y:s[4]});break;case'Z':case'z':commands.push({op:'close'});break;default:throw Error('Unsupported path');}});
   if(!commands.length||commands.length>10000)throw Error('Invalid path');
   const fill=style.fill==='none'?[]:[scenePaint(hex(style.fill??'#000000',color))];if(fill[0]?.type==='solid')fill[0].color[3]=Number(style['fill-opacity']??1);
   const stroke=style.stroke&&style.stroke!=='none'?{paint:scenePaint(hex(style.stroke,color)),width:Number(style['stroke-width']??1)*unit,cap:style['stroke-linecap']??'butt',join:style['stroke-linejoin']??'miter'}:null;
   if(stroke?.paint.type==='solid')stroke.paint.color[3]=Number(style['stroke-opacity']??1);
   nodes.push({id:prefix+':'+nodes.length,artboard_id:artboardId,parent_id:prefix,kind:'path',frame:{x:0,y:0,w:frame.w,h:frame.h},z_index:nodes.length,path:{commands,fill_rule:style['fill-rule']==='evenodd'?'evenodd':'nonzero'},style:{fills:fill,stroke:stroke as any,opacity:Number(style.opacity??1)}});
  }
  for(let child=el.firstChild;child;child=child.nextSibling)if(child.nodeType===1)visit(child,style,transforms);
 };
 try{visit(parsed.root,{},'');if(!nodes.length)return null;return [{op:'node.add',node:{id:prefix,name:'SVG editável',kind:'group',artboard_id:artboardId,frame,clip_content:false}},...nodes.map(node=>({op:'node.add' as const,node}))];}catch{return null;}
}
export async function registerSvg(source:string,metadata:Record<string,any>={}){const {svg,viewBox}=sanitizeDesignSvg(source);const asset=await saveDesignAsset(Buffer.from(svg),'svg','image/svg+xml',metadata,{width:viewBox[2],height:viewBox[3]});return asset;}
