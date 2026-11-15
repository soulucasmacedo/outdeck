import {randomUUID} from 'node:crypto';
import {z} from 'zod/v4';
import {planArtboardResize,planAutoLayout,stackLayout,CONSTRAINTS_KEY,LAYOUT_KEY,DesignToolError,type DesignDocument,type Operation} from '@outdeck/design-model';
import {designCore,DesignError} from './design-core.js';
import type {DesignToolContext} from './design-tool-types.js';
import {defineComponent,instantiateComponent,synchronizeComponent,componentTree,defineStyle,bindDesignStyle,updateDesignStyle} from './design-styles.js';
import {planImageAdjustments} from './design-image-adjustments.js';
import {planTextSizing} from './design-text-sizing.js';

const id=z.string().min(1).max(160),size=z.number().finite().positive().max(100000);
const constraints=z.object({h:z.enum(['start','end','center','scale','stretch']),v:z.enum(['start','end','center','scale','stretch'])}).strict();
const definitions=[
 {schema:z.object({name:z.literal('create_text_style'),node_id:id,label:z.string().min(1).max(80)}).strict(),description:'Define a named text style from an existing text box; geometry and content remain unchanged.'},
 {schema:z.object({name:z.literal('apply_text_style'),source_id:id,node_ids:z.array(id).min(1).max(100)}).strict(),description:'Link text boxes to a named text style while preserving every word.'},
 {schema:z.object({name:z.literal('refresh_text_style'),source_id:id}).strict(),description:'Propagate the current typography of a text style master to linked boxes.'},
 {schema:z.object({name:z.literal('set_text_sizing'),node_ids:z.array(id).min(1).max(100),mode:z.enum(['auto_width','auto_height','fixed'])}).strict(),description:'Choose text box semantics: automatic width, automatic height/reflow, or fixed box. Measures the actual registered font bytes and preserves all words and run styles.'},
 {schema:z.object({name:z.literal('adjust_image'),node_id:id,adjustments:z.record(z.string(),z.unknown())}).strict(),description:'Adjust an image non-destructively with exposure, tonal/color controls, clarity, curves and smooth HSL bands. Uses a single deterministic pixel pipeline; canvas and all exports use the same derived asset. Neutral settings preserve original bytes.'},
 {schema:z.object({name:z.literal('magic_resize'),artboard_id:id,variants:z.array(z.object({width:size,height:size,label:z.string().min(1).max(120).optional()}).strict()).min(1).max(30),duplicate:z.boolean().default(true),mode:z.enum(['constraints','contain','canvas']).default('constraints')}).strict(),description:'Resize the current artboard or duplicate it into Story, Feed, Banner and custom formats in one undoable transaction. Constraints are applied relative to each parent; text, paths, strokes and masks remain native. Crops and original assets are preserved.'},
 {schema:z.object({name:z.literal('set_constraints'),node_ids:z.array(id).min(1).max(100),constraints}).strict(),description:'Set horizontal and vertical constraints for native objects: start/end/center/scale/stretch. The same rules survive save/reopen and apply to Magic Resize.'},
 {schema:z.object({name:z.literal('set_auto_layout'),group_id:id,layout:z.object({direction:z.enum(['horizontal','vertical']),gap:z.number().min(0).max(10000).default(24),cross_gap:z.number().min(0).max(10000).optional(),padding:z.tuple([z.number().min(0),z.number().min(0),z.number().min(0),z.number().min(0)]).default([24,24,24,24]),main_align:z.enum(['start','center','end','space-between']).default('start'),cross_align:z.enum(['start','center','end','stretch']).default('start'),wrap:z.boolean().default(false),sizing:z.enum(['fixed','hug']).default('fixed'),order:z.array(id).max(499).default([])}).strict().nullable()}).strict(),description:'Enable or remove synchronous Auto Layout on an existing group. Supports wrapping, separate line gap, padding, alignment and hug. Later child edits relayout in the same transaction.'},
 {schema:z.object({name:z.literal('set_layout_child'),node_ids:z.array(id).min(1).max(100),grow:z.number().min(0).max(1000).default(0),absolute:z.boolean().default(false),align_self:z.enum(['start','center','end','stretch']).optional()}).strict(),description:'Configure a child’s expansion, independent alignment or absolute position in Auto Layout.'},
 {schema:z.object({name:z.literal('make_component'),node_id:id,label:z.string().min(1).max(80)}).strict(),description:'Create a reusable native component master from the selected object or group.'},
 {schema:z.object({name:z.literal('place_component'),source_id:id,artboard_id:id,x:z.number().finite(),y:z.number().finite()}).strict(),description:'Place an editable component instance linked to its master.'},
 {schema:z.object({name:z.literal('detach_component'),node_id:id}).strict(),description:'Detach a component instance while preserving all current geometry, content and overrides.'},
 {schema:z.object({name:z.literal('refresh_component'),source_id:id}).strict(),description:'Synchronize component copies from the master, preserving manual exceptions and explicit overrides.'},
] as const;
const schema=z.discriminatedUnion('name',definitions.map(d=>d.schema) as [typeof definitions[0]['schema'],...any[]]);
export type NativeToolPlan={operations:Operation[];summary:string;artboard_ids?:string[];selected_ids?:string[];preview_asset?:unknown;source_asset?:unknown};

function editable(doc:DesignDocument,id:string){const node=doc.nodes[id];if(!node)throw new DesignError(404,'DESIGN_TARGET','Objeto não encontrado.');let current= node;const seen=new Set<string>();while(current){if(seen.has(current.id))throw new DesignError(422,'DESIGN_PARENT_CYCLE','A árvore contém um ciclo.');seen.add(current.id);if(current.locked)throw new DesignError(422,'DESIGN_LOCKED','Desbloqueie o objeto e seus grupos para aplicar.');if(!current.parent_id)break;current=doc.nodes[current.parent_id];}if(doc.artboards.find(b=>b.id===node.artboard_id)?.locked)throw new DesignError(422,'DESIGN_LOCKED','Desbloqueie a prancheta.');return node;}
async function preview(doc:DesignDocument,operations:Operation[]){const result=await designCore({action:'apply',document:doc,base_version:doc.version,transaction_id:randomUUID(),actor:'user',operations});if(!result.document)throw new DesignError(502,'DESIGN_TOOL_PREVIEW','O núcleo não confirmou o plano.');return result.document;}
export async function planNativeDesignTool(doc:DesignDocument,value:Record<string,unknown>,allowedBoards=doc.artboards.map(b=>b.id)):Promise<NativeToolPlan>{
 const parsed=schema.safeParse(value);if(!parsed.success)throw new DesignError(422,'DESIGN_TOOL_INPUT',parsed.error.issues.map(i=>`${i.path.join('.')}: ${i.message}`).slice(0,3).join('; '));
 const input=parsed.data as any,allow=(boardId:string)=>{if(!allowedBoards.includes(boardId))throw new DesignError(422,'DESIGN_TOOL_SCOPE','A prancheta está fora do alcance autorizado.');};
 try{
  if(input.name==='adjust_image'){allow(editable(doc,input.node_id).artboard_id);return planImageAdjustments(doc,input.node_id,input.adjustments);}
  if(input.name==='magic_resize'){
   allow(input.artboard_id);if(!input.duplicate&&input.variants.length!==1)throw new DesignError(422,'DESIGN_RESIZE_VARIANTS','Para vários formatos, escolha duplicar.');
   let draft=doc;const operations:Operation[]=[],boards:string[]=[];
   for(const variant of input.variants){const duplicateId=input.duplicate?`artboard-${randomUUID()}`:undefined,part=planArtboardResize(draft,input.artboard_id,variant.width,variant.height,{duplicateId,name:variant.label,mode:input.mode});operations.push(...part);if(operations.length>500)throw new DesignError(422,'DESIGN_TOOL_LIMIT','Os formatos excedem 500 objetos por transação. Escolha menos formatos.');if(part.length)draft=await preview(draft,part);boards.push(duplicateId??input.artboard_id);}
   return{operations,artboard_ids:boards,summary:input.duplicate?'Duplicar em outros formatos':'Redimensionar prancheta'};
  }
  const operations:Operation[]=[];let selected_ids:string[]|undefined,skipped=0;
  if(['create_text_style','apply_text_style','refresh_text_style'].includes(input.name)){
   const source=editable(doc,input.node_id??input.source_id);allow(source.artboard_id);if(source.kind!=='text')throw new DesignError(422,'DESIGN_TEXT_TARGET','Selecione uma caixa de texto.');
   if(input.name==='create_text_style')operations.push(...defineStyle(doc,source.id,input.label));
   else if(input.name==='apply_text_style'){for(const id of input.node_ids){const target=editable(doc,id);allow(target.artboard_id);if(target.kind!=='text')throw new DesignError(422,'DESIGN_TEXT_TARGET','Selecione caixas de texto.');}operations.push(...bindDesignStyle(doc,source.id,input.node_ids));}
   else{const result=updateDesignStyle(doc,source.id,undefined,undefined,allowedBoards);operations.push(...result.operations);skipped=result.skipped;}
  }
  if(input.name==='set_text_sizing')for(const id of input.node_ids){const node=editable(doc,id);allow(node.artboard_id);if(node.kind!=='text')throw new DesignError(422,'DESIGN_TEXT_TARGET','Selecione caixas de texto.');operations.push({op:'node.update',id,patch:{text:{...node.text,wrap:input.mode!=='auto_width'},metadata:{...node.metadata,'outdeck.textSizing':{version:1,mode:input.mode}}}});}
  else if(input.name==='set_constraints'||input.name==='set_layout_child')for(const id of input.node_ids){const node=editable(doc,id);allow(node.artboard_id);operations.push({op:'node.update',id,patch:{metadata:{...node.metadata,[input.name==='set_constraints'?CONSTRAINTS_KEY:'outdeck.layoutChild']:input.name==='set_constraints'?{version:1,...input.constraints}:{version:1,grow:input.grow,absolute:input.absolute,...(input.align_self?{align_self:input.align_self}:{})}}}});}
  else if(input.name==='set_auto_layout'){const group=editable(doc,input.group_id);allow(group.artboard_id);if(group.kind!=='group')throw new DesignError(422,'DESIGN_LAYOUT_GROUP','Selecione um grupo.');const layout=input.layout?stackLayout({version:1,...input.layout}):null;operations.push({op:'node.update',id:group.id,patch:{metadata:{...group.metadata,[LAYOUT_KEY]:layout as any}}});}
  else if(input.name==='make_component'){allow(editable(doc,input.node_id).artboard_id);operations.push(...defineComponent(doc,input.node_id,input.label));}
  else if(input.name==='place_component'){allow(input.artboard_id);const part=instantiateComponent(doc,input.source_id,input.artboard_id,input.x,input.y);operations.push(...part);selected_ids=part.flatMap(op=>op.op==='node.add'&&op.node.metadata?.component_master_id?[op.node.id]:[]);}
  else if(input.name==='refresh_component'){allow(editable(doc,input.source_id).artboard_id);const result=synchronizeComponent(doc,input.source_id,allowedBoards);operations.push(...result.operations);skipped=result.skipped;}
  else if(input.name==='detach_component'){
   const root=editable(doc,input.node_id);allow(root.artboard_id);if(!root.metadata?.component_master_id)throw new DesignError(422,'DESIGN_COMPONENT_TARGET','Selecione a raiz de uma instância.');
   for(const node of componentTree(doc,root.id)){editable(doc,node.id);const metadata={...node.metadata};for(const key of ['component_source','component_master_id','component_overrides','component_snapshot'])delete metadata[key];operations.push({op:'node.replace',node:{...node,metadata}});}
  }
  if(operations.length){let draft=await preview(doc,operations);if(input.name==='set_text_sizing'){const sizing=await planTextSizing(draft,input.node_ids);operations.push(...sizing);if(sizing.length)draft=await preview(draft,sizing);}operations.push(...planAutoLayout(draft));}
  if(operations.length>500)throw new DesignError(422,'DESIGN_TOOL_LIMIT','A operação alcançou mais de 500 objetos.');
  const summary=({create_text_style:'Criar estilo de texto',apply_text_style:'Aplicar estilo de texto',refresh_text_style:'Atualizar textos vinculados',set_text_sizing:'Ajustar caixa de texto',set_constraints:'Alterar âncoras',set_layout_child:'Ajustar filho do layout',set_auto_layout:'Configurar Auto Layout',make_component:'Criar componente',place_component:'Inserir componente',detach_component:'Desvincular componente',refresh_component:'Sincronizar componentes'}[input.name as string]??'Aplicar ferramenta')+(skipped?` · ${skipped} alteração(ões) manual(is) preservada(s)`: '');
  return{operations,summary,selected_ids};
 }catch(error){if(error instanceof DesignToolError)throw new DesignError(422,error.code,error.message);throw error;}
}

export const nativeDesignTools=definitions.map(definition=>({schema:definition.schema,description:definition.description,readOnly:false,execute:async(input:any,context:DesignToolContext)=>{const plan=await planNativeDesignTool(context.document(),input,context.allowedBoards());return{...await context.apply(plan.operations,plan.summary),artboard_ids:plan.artboard_ids,message:plan.summary};}}));
