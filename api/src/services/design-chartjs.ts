import {z} from 'zod/v4';
import {randomUUID} from 'node:crypto';
import type {Dataset,DesignDocument,Operation} from '@outdeck/design-model';
import {DesignError} from './design-core.js';
import {saveDesignAsset} from './design-assets.js';
import {canvasFontAlias} from './design-text-metrics.js';
import {designPalette} from './design-palettes.js';
import {stableJson} from './reference-contract.js';
import type {DesignToolContext} from './design-tool-types.js';
const hex=z.string().regex(/^#[a-f\d]{6}$/i),value=z.number().finite();
export const chartJsSpecSchema=z.object({
 type:z.enum(['bar','line','pie','doughnut','radar','polarArea','scatter','bubble']),title:z.string().max(120).default(''),
 labels:z.array(z.string().max(80)).max(100).default([]),series:z.array(z.object({label:z.string().max(100),values:z.array(value).max(100).default([]),points:z.array(z.object({x:value,y:value,r:value.min(0).max(100).optional()}).strict()).max(100).optional(),color:hex.optional(),type:z.enum(['bar','line']).optional()}).strict()).min(1).max(8),
 palette_id:z.string().max(80).default('palette-001'),colors:z.array(hex).min(1).max(16).optional(),text_color:hex.optional(),background:z.string().regex(/^(transparent|#[a-f\d]{6})$/i).default('#FFFFFF'),
 font_id:z.string().max(160).optional(),font_size:z.number().min(8).max(48).default(16),legend:z.boolean().default(true),stacked:z.boolean().default(false),horizontal:z.boolean().default(false),area:z.boolean().default(false),tension:z.number().min(0).max(.6).default(.3),border_radius:z.number().min(0).max(40).default(10),
 x_title:z.string().max(100).default(''),y_title:z.string().max(100).default(''),width:z.number().int().min(160).max(2048).default(1200),height:z.number().int().min(160).max(2048).default(675),
}).strict();
export type ChartJsSpec=z.infer<typeof chartJsSpecSchema>;
export function normalizeChartData(input:any){
 const labels=input?.labels??input?.categories??[];
 const source=input?.series??input?.datasets;
 if(!Array.isArray(labels)||!Array.isArray(source))throw new DesignError(422,'DESIGN_CHART_DATA','Forneça categorias e séries de valores.');
 return {labels,series:source.map((s:any)=>({label:s.label??s.name??'Valores',values:s.values??(Array.isArray(s.data)&&s.data.every((n:any)=>typeof n==='number')?s.data:[]),...(s.points?{points:s.points}:Array.isArray(s.data)&&s.data.some((n:any)=>n&&typeof n==='object')?{points:s.data}:{})}))};
}
const chartData=(s:ChartJsSpec)=>({labels:s.labels,series:s.series.map(({label,values,points})=>({label,values,...(points?{points}:{})}))});
export function syntheticChartAuthorized(message:string,stored=false){const text=message.normalize('NFD').replace(/[\u0300-\u036f]/g,'').toLowerCase();if(/nao\s+invent|nao\s+use\s+(?:dados|valores)\s+fictic|sem\s+(?:dados|valores)\s+fictic/.test(text))return false;return stored||/invent[ae]|(?:dados|valores)\s+(?:fictici|simulad)|apenas\s+(?:para\s+)?exempl/.test(text);}
export async function renderChartJs(document:DesignDocument,raw:unknown,synthetic=false){
 const spec=chartJsSpecSchema.parse(raw),points=['scatter','bubble'].includes(spec.type);
 if(spec.series.some(series=>points?!series.points?.length:series.values.length!==spec.labels.length)||(!points&&!spec.labels.length))throw new DesignError(422,'DESIGN_CHART_DATA','Categorias e séries precisam ter valores correspondentes.');
 if(spec.series.some(s=>s.type)&&!['bar','line'].includes(spec.type))throw new DesignError(422,'DESIGN_CHART_TYPE','Gráficos mistos combinam séries de barras e linhas.');
 const {Chart,registerables}=await import('chart.js');Chart.register(...registerables);const {createCanvas}=await import('@napi-rs/canvas');
 const font=await canvasFontAlias(document,spec.font_id??Object.keys(document.fonts)[0]),palette=designPalette(spec.palette_id).colors,colors=spec.colors??[palette.accent,palette.alternate,palette.muted,palette.ink,palette.card];
 const canvas=createCanvas(spec.width,spec.height);const circular=['pie','doughnut','polarArea'].includes(spec.type);
 const alpha=(color:string,a:number)=>`rgba(${[1,3,5].map(i=>parseInt(color.slice(i,i+2),16)).join(',')},${a})`;
 const data={labels:spec.labels,datasets:spec.series.map((series,i)=>({label:series.label,data:points?series.points:series.values,...(series.type?{type:series.type}:{}),backgroundColor:circular?spec.labels.map((_,j)=>colors[j%colors.length]):alpha(series.color??colors[i%colors.length],spec.type==='line'||spec.type==='radar'?.2:.9),borderColor:circular?spec.background==='transparent'?'#FFFFFF':spec.background:series.color??colors[i%colors.length],borderWidth:circular?3:2,borderRadius:spec.border_radius,tension:spec.tension,fill:spec.area,pointRadius:spec.type==='line'?3:5}))};
 const tickFont={family:font,size:spec.font_size},axis={ticks:{font:tickFont,color:spec.text_color??palette.ink},grid:{color:alpha(palette.muted,.15)},stacked:spec.stacked};
 const options:any={responsive:false,animation:false,devicePixelRatio:1,font:tickFont,color:palette.ink,indexAxis:spec.horizontal?'y':'x',layout:{padding:24},plugins:{legend:{display:spec.legend,labels:{font:tickFont,usePointStyle:true,padding:20}},title:{display:!!spec.title,text:spec.title,font:{family:font,size:spec.font_size*1.5,weight:'bold'},padding:{bottom:20}},subtitle:{display:synthetic,text:'Dados fictícios · apenas para exemplificar',font:tickFont,color:palette.muted,padding:{bottom:16}}}};
 if(['bar','line','scatter','bubble'].includes(spec.type))options.scales={x:{...axis,...(points?{type:'linear'}:{}),title:{display:!!spec.x_title,text:spec.x_title,font:tickFont}},y:{...axis,title:{display:!!spec.y_title,text:spec.y_title,font:tickFont}}};
 options.color=spec.text_color??palette.ink;options.plugins.legend.labels.color=options.color;options.plugins.title.color=options.color;
 const actualWeight=String(document.fonts[spec.font_id??Object.keys(document.fonts)[0]].weight??400);(tickFont as any).weight=actualWeight;options.plugins.title.font.weight=actualWeight;
 const chart=new Chart(canvas as any,{type:spec.type,data:data as any,options,plugins:[{id:'outdeck-background',beforeDraw:c=>{if(spec.background==='transparent')return;const ctx=c.ctx;ctx.save();ctx.globalCompositeOperation='destination-over';ctx.fillStyle=spec.background;ctx.fillRect(0,0,c.width,c.height);ctx.restore();}}]});
 try{return {bytes:await canvas.encode('png'),spec};}finally{chart.destroy();}
}
export async function createChartJs(input:{spec:unknown;synthetic?:boolean;dataset_id?:string;node_id?:string;artboard_id?:string;frame?:{x:number;y:number;w:number;h:number}},context:DesignToolContext){
 const document=context.document(),old=input.node_id?document.nodes[input.node_id]:undefined;
 if(input.node_id&&(old?.kind!=='image'||!old.metadata?.chartjs_spec))throw new DesignError(422,'DESIGN_CHART_TARGET','Escolha um gráfico Chart.js existente.');
 const boardId=old?.artboard_id??input.artboard_id;if(boardId&&!context.allowedBoards().includes(boardId))throw new DesignError(422,'DESIGN_TOOL_SCOPE','O gráfico está fora do alcance autorizado.');
 if(!old&&Boolean(boardId)!==Boolean(input.frame))throw new DesignError(422,'DESIGN_CHART_FRAME','Informe prancheta e quadro juntos ou registre o gráfico para a composição.');
 let spec=chartJsSpecSchema.parse(input.spec),dataset:Dataset|undefined=input.dataset_id?document.datasets[input.dataset_id]:undefined;
 if(input.dataset_id&&!dataset)throw new DesignError(404,'DESIGN_CHART_DATA','Dataset não registrado.');
 const oldDataset=old?.metadata?.chartjs_dataset_id?document.datasets[String(old.metadata.chartjs_dataset_id)]:undefined;
 if(!dataset&&oldDataset&&stableJson(normalizeChartData(oldDataset.data))===stableJson(chartData(spec)))dataset=oldDataset;
 if(dataset){const normalized=normalizeChartData(dataset.data);spec=chartJsSpecSchema.parse({...spec,...normalized});}
 const isSynthetic=dataset?.provenance.kind==='synthetic'||(!dataset&&Boolean(input.synthetic));
 if(!dataset){
  if(isSynthetic&&!syntheticChartAuthorized(context.message,Boolean(context.syntheticConsent&&context.syntheticConsent.artboard_id===boardId)))throw new DesignError(422,'DESIGN_CHART_CONSENT','Autorize valores fictícios ou forneça os dados.');
  if(!isSynthetic&&(!context.providedData||stableJson(normalizeChartData(context.providedData))!==stableJson(chartData(spec))))throw new DesignError(422,'DESIGN_CHART_DATA','Os valores precisam coincidir com os dados fornecidos pelo usuário.');
  dataset={id:'chartjs:'+randomUUID(),data:chartData(spec) as any,provenance:{kind:isSynthetic?'synthetic':'provided',source_message_id:context.syntheticConsent?.message_id??context.messageId,label:isSynthetic?'Dados fictícios · apenas para exemplificar':'Dados fornecidos pelo usuário'}};
 }
 const rendered=await renderChartJs(document,spec,isSynthetic),asset=await saveDesignAsset(rendered.bytes,'png','image/png',{source:'chartjs',chartjs_spec:rendered.spec as any,dataset_id:dataset.id},{width:spec.width,height:spec.height});
 const operations:Operation[]=[{op:'dataset.put',dataset},{op:'asset.put',asset}],metadata:any={...(old?.metadata??{}),semantic_role:'chart',chartjs_spec:rendered.spec,chartjs_dataset_id:dataset.id,chartjs_provenance:dataset.provenance};
 if(old?.kind==='image')operations.push({op:'node.update',id:old.id,patch:{image:{...old.image,asset_id:asset.id},...(input.frame?{frame:input.frame}:{}),metadata}});
 else if(boardId){if(!input.frame)throw new DesignError(422,'DESIGN_CHART_FRAME','Informe o quadro do gráfico.');operations.push({op:'node.add',node:{id:'chartjs:'+randomUUID(),artboard_id:boardId,kind:'image',frame:input.frame,image:{asset_id:asset.id,fit:'contain'},metadata}});}
 const result=await context.apply(operations,old?'Atualizar gráfico Chart.js':'Criar gráfico Chart.js');return {...result,asset_id:asset.id,dataset_id:dataset.id,editable:'data_and_configuration',export_fidelity:'raster',message:boardId?'Gráfico Chart.js salvo com dados e configuração editáveis.':'Gráfico registrado para inserir na composição; dados e configuração foram preservados.'};
}
