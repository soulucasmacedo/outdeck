import type {DesignDocument,Node,TextData} from '@outdeck/design-model';
import {loadDesignResources} from './design-resources.js';
import {DesignError} from './design-core.js';
import {createHash} from 'node:crypto';
import {missingFontGlyphs} from './design-font-glyphs.js';
const aliases=new Map<string,string>();
export async function canvasFontAlias(document:DesignDocument,fontId:string){
 const font=document.fonts[fontId];if(!font)throw new DesignError(422,'DESIGN_FONT_MISSING','Registre a fonte do gráfico.');
 const node:Extract<Node,{kind:'text'}>={id:'font-metric',artboard_id:document.artboards[0]?.id??'preview',kind:'text',frame:{x:0,y:0,w:100,h:100},text:{runs:[{text:'M',font_id:fontId,font_size:16}]}};
 const resources=await loadDesignResources({...document,nodes:{[node.id]:node}}),bytes=Buffer.from(resources[font.asset_id]??'','base64'),hash=createHash('sha256').update(bytes).digest('hex').slice(0,16);
 if(aliases.has(hash))return aliases.get(hash)!;const {GlobalFonts}=await import('@napi-rs/canvas'),alias='outdeck_'+hash;if(!GlobalFonts.register(bytes,alias))throw new DesignError(422,'DESIGN_FONT_INVALID','Fonte indisponível para renderização.');aliases.set(hash,alias);return alias;
}
export async function measureDesignText(document:DesignDocument,node:Extract<Node,{kind:'text'}>){
 const {createCanvas,GlobalFonts}=await import('@napi-rs/canvas');
 const resources=await loadDesignResources({...document,nodes:{[node.id]:{...node,parent_id:undefined}}});
 const ctx=createCanvas(1,1).getContext('2d'),lines:Array<{text:string;width:number;height:number}>=[],missing:Array<{font_id:string;characters:string[]}>=[];let text='',width=0,height=0;
 const flush=()=>{lines.push({text,width,height:height||Math.max(...node.text.runs.map(r=>r.font_size))* (node.text.line_height??1.2)});text='';width=0;height=0;};
 for(const run of node.text.runs){
  const font=document.fonts[run.font_id];if(!font)throw new DesignError(422,'DESIGN_FONT_MISSING','Registre a fonte antes de medir o texto.');
  const bytes=Buffer.from(resources[font.asset_id]??'','base64');if(!bytes.length)throw new DesignError(422,'DESIGN_FONT_UNAVAILABLE','Os bytes da fonte não estão disponíveis.');
  const characters=missingFontGlyphs(bytes,run.text);if(characters.length)missing.push({font_id:run.font_id,characters});
  const hash=createHash('sha256').update(bytes).digest('hex').slice(0,16);let alias=aliases.get(hash);if(!alias){alias='outdeck_'+hash;if(!GlobalFonts.register(bytes,alias))throw new DesignError(422,'DESIGN_FONT_INVALID','A fonte não pôde ser medida.');aliases.set(hash,alias);}
  ctx.font=`${font.style==='italic'?'italic ':''}${font.weight??400} ${run.font_size}px "${alias}"`;
  const measure=(value:string)=>ctx.measureText(value).width+(run.letter_spacing??0)*Math.max(0,Array.from(value).length-1);
  for(const token of run.text.split(/(\n|\s+)/).filter(Boolean)){
   if(token.includes('\n')){for(const part of token.split('\n').slice(1))flush();continue;}
   const tokenWidth=measure(token),lineHeight=run.font_size*(node.text.line_height??1.2);
   if(node.text.wrap!==false&&width&&width+tokenWidth>node.frame.w){flush();if(/^\s+$/.test(token))continue;}
   if(node.text.wrap!==false&&tokenWidth>node.frame.w){for(const char of Array.from(token)){const cw=measure(char);if(width&&width+cw>node.frame.w)flush();text+=char;width+=cw;height=Math.max(height,lineHeight);}}
   else{text+=token;width+=tokenWidth;height=Math.max(height,lineHeight);}
  }
 }if(text||!lines.length)flush();
 const measuredWidth=Math.max(0,...lines.map(l=>l.width)),measuredHeight=lines.reduce((n,l)=>n+l.height,0);
 return {engine:'skia-real-font-metrics',width:measuredWidth,height:measuredHeight,line_count:lines.length,overflow_x:measuredWidth>node.frame.w+.5,overflow_y:measuredHeight>node.frame.h+.5,missing_glyphs:missing,glyphs_complete:missing.length===0,lines};
}
export function scaledText(text:TextData,factor:number):TextData{return {...text,runs:text.runs.map(run=>({...run,font_size:run.font_size*factor,...(run.letter_spacing!==undefined?{letter_spacing:run.letter_spacing*factor}:{})}))};}
