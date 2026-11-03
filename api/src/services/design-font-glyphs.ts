import {createHash} from 'node:crypto';
import type {DesignDocument} from '@outdeck/design-model';
import {loadDesignResources} from './design-resources.js';
import {DesignError} from './design-core.js';
const maps=new Map<string,(code:number)=>number>();
/** Unicode cmap 4/12, per OpenType. Bytes are from the managed, verified font registry. */
export function missingFontGlyphs(bytes:Buffer,text:string):string[]{
 const hash=createHash('sha256').update(bytes).digest('hex');let glyph=maps.get(hash);
 if(!glyph){
  try{
   let cmap=-1;for(let i=0;i<bytes.readUInt16BE(4);i++){const p=12+i*16;if(bytes.toString('ascii',p,p+4)==='cmap')cmap=bytes.readUInt32BE(p+8);}
   if(cmap<0)throw Error('cmap');const tables:Array<{offset:number;format:number}>=[];
   for(let i=0;i<bytes.readUInt16BE(cmap+2);i++){const p=cmap+4+i*8,platform=bytes.readUInt16BE(p),encoding=bytes.readUInt16BE(p+2),offset=cmap+bytes.readUInt32BE(p+4),format=bytes.readUInt16BE(offset);if((platform===0||platform===3&&[1,10].includes(encoding))&&[4,12].includes(format))tables.push({offset,format});}
   const table=tables.sort((a,b)=>b.format-a.format)[0];if(!table)throw Error('Unicode cmap');const p=table.offset;
   if(table.format===12){const groups=bytes.readUInt32BE(p+12);glyph=code=>{let low=0,high=groups-1;while(low<=high){const mid=(low+high)>>1,g=p+16+mid*12,start=bytes.readUInt32BE(g),end=bytes.readUInt32BE(g+4);if(code<start)high=mid-1;else if(code>end)low=mid+1;else return bytes.readUInt32BE(g+8)+code-start;}return 0;};}
   else{const count=bytes.readUInt16BE(p+6)/2,end=p+14,start=end+2*count+2,delta=start+2*count,range=delta+2*count,length=bytes.readUInt16BE(p+2);glyph=code=>{if(code>65535)return 0;let low=0,high=count-1;while(low<=high){const mid=(low+high)>>1;if(bytes.readUInt16BE(end+2*mid)<code)low=mid+1;else high=mid-1;}if(low>=count||code<bytes.readUInt16BE(start+2*low))return 0;const d=bytes.readInt16BE(delta+2*low),r=bytes.readUInt16BE(range+2*low);if(!r)return(code+d)&65535;const address=range+2*low+r+2*(code-bytes.readUInt16BE(start+2*low));if(address+2>p+length)return 0;const id=bytes.readUInt16BE(address);return id?(id+d)&65535:0;};}
   maps.set(hash,glyph);
  }catch{throw new DesignError(422,'DESIGN_FONT_CMAP','Não foi possível verificar os caracteres desta fonte.');}
 }
 try{return [...new Set(Array.from(text).filter(char=>!/[\s\u200b-\u200f\u202a-\u202e\u2060-\u206f\ufe00-\ufe0f]/u.test(char)&&glyph!(char.codePointAt(0)!)===0))].slice(0,32);}catch{throw new DesignError(422,'DESIGN_FONT_CMAP','O mapa de caracteres da fonte é inválido.');}
}
export async function designGlyphIssues(document:DesignDocument){
 const nodes=Object.values(document.nodes).filter(node=>node.kind==='text'&&node.visible!==false),resources=await loadDesignResources({...document,nodes:Object.fromEntries(nodes.map(node=>[node.id,node]))}),bytes=new Map<string,Buffer>();
 const issues:Array<{node_id:string;font_id:string;characters:string[]}>=[];
 for(const node of nodes){if(node.kind!=='text')continue;for(const run of node.text.runs){const font=document.fonts[run.font_id];if(!font||!resources[font.asset_id])continue;if(!bytes.has(font.asset_id))bytes.set(font.asset_id,Buffer.from(resources[font.asset_id],'base64'));const characters=missingFontGlyphs(bytes.get(font.asset_id)!,run.text);if(characters.length)issues.push({node_id:node.id,font_id:run.font_id,characters});}}
 return issues;
}
