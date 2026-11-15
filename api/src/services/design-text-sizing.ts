import {TEXT_SIZING_KEY,type DesignDocument,type Operation} from '@outdeck/design-model';
import {measureDesignText} from './design-text-metrics.js';
import {DesignError} from './design-core.js';
export async function planTextSizing(document:DesignDocument,ids?:string[]):Promise<Operation[]>{
 const operations:Operation[]=[];
 for(const node of Object.values(document.nodes)){
  if(node.kind!=='text'||ids&&!ids.includes(node.id))continue;
  const sizing=node.metadata?.[TEXT_SIZING_KEY] as any;if(!sizing||sizing.version!==1||sizing.mode==='fixed')continue;
  if(!['auto_width','auto_height'].includes(sizing.mode))throw new DesignError(422,'DESIGN_TEXT_SIZING','Modo de caixa de texto inválido.');
  const text={...node.text,wrap:sizing.mode!=='auto_width'},metrics=await measureDesignText(document,{...node,text}),height=Math.max(1,Math.ceil(metrics.height));
  const frame={...node.frame,w:sizing.mode==='auto_width'?Math.max(1,Math.ceil(metrics.width+.01)):node.frame.w,h:height};
  if(frame.w>100000||frame.h>100000)throw new DesignError(422,'DESIGN_TEXT_SIZING','O texto excede a dimensão máxima. Distribua o conteúdo entre caixas.');
  if(JSON.stringify(frame)!==JSON.stringify(node.frame)||text.wrap!==node.text.wrap)operations.push({op:'node.update',id:node.id,patch:{frame,text}});
 }
 return operations;
}
