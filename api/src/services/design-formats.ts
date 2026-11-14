import {MAX_ARTBOARDS} from './design-limits.js';
import {DesignError} from './design-core.js';
export interface DesignFormat {width:number;height:number;unit:string;source:string}
const factors:Record<string,number>={px:1,mm:96/25.4,cm:96/2.54,in:96,pol:96,m:96/.0254};
/** Explicit dimensions only: a format name remains an optional shortcut. */
export function requestedDesignFormats(message:string):DesignFormat[]{
 const text=message.normalize('NFD').replace(/[\u0300-\u036f]/g,'').toLowerCase();
 const pattern=/(\d+(?:[.,]\d+)?)\s*(px|mm|cm|in|pol|m)?\s*[x×]\s*(\d+(?:[.,]\d+)?)\s*(px|mm|cm|in|pol|m)?\b/g;
 const result:DesignFormat[]=[];
 for(const match of text.matchAll(pattern)){
  const unit=match[4]??match[2]??'px',other=match[2]??unit;
  const width=Number(match[1].replace(',','.'))*factors[other],height=Number(match[3].replace(',','.'))*factors[unit];
  if(!Number.isFinite(width)||!Number.isFinite(height)||width<=0||height<=0||width>100000||height>100000)throw new DesignError(422,'DESIGN_FORMAT_LIMIT','Escolha dimensões positivas de até 100.000 pixels lógicos por lado.');
  result.push({width,height,unit,source:match[0]});
 }
 if(result.length>MAX_ARTBOARDS)throw new DesignError(422,'DESIGN_PAGE_LIMIT',`Prepare até ${MAX_ARTBOARDS} formatos por pedido.`);
 if(result.length)return result;
 const paper=/\b(a[2345])\b/.exec(text);
 if(paper){const mm:Record<string,[number,number]>={a2:[420,594],a3:[297,420],a4:[210,297],a5:[148,210]};let[w,h]=mm[paper[1]];if(/paisagem|horizontal/.test(text))[w,h]=[h,w];return [{width:w*factors.mm,height:h*factors.mm,unit:'mm',source:paper[1]}];}
 return [];
}
export function assertSceneFormats(boards:Array<{width:number;height:number}>,formats:DesignFormat[]=[]){
 if(formats.length>1&&boards.length!==formats.length)throw new DesignError(422,'DESIGN_FORMAT_COUNT','Prepare uma prancheta para cada dimensão solicitada.');
 for(const [i,board]of boards.entries()){const requested=formats[formats.length===1?0:i];if(requested&&(Math.abs(board.width-requested.width)>1||Math.abs(board.height-requested.height)>1))throw new DesignError(422,'DESIGN_FORMAT_MISMATCH',`A prancheta ${i+1} deve respeitar ${requested.width.toFixed(2)} × ${requested.height.toFixed(2)} px, conforme ${requested.source}.`);}
}
