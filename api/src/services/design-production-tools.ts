import {z} from 'zod/v4';
import type {Paint,Stroke} from '@outdeck/design-model';
import type {DesignToolContext} from './design-tool-types.js';
import {DesignError} from './design-core.js';
import {removeDesignBackground} from './design-cutout.js';
import {createMaskGroup,setGroupMask,removeGroupMask,applyCompositing} from './design-compositing.js';
import {convertDesignText,restoreDesignText} from './design-text-conversion.js';

const id=z.string().min(1).max(160),hex=z.string().regex(/^#[a-f\d]{6}$/i);
const ramp=z.tuple([z.number().min(0).max(1),z.number().min(0).max(1),z.number().min(0).max(1),z.number().min(0).max(1)]);
type Tool={schema:z.ZodObject<any>;description:string;readOnly:boolean;execute:(input:any,context:DesignToolContext)=>Promise<any>};
const color=(value:string):Paint=>({type:'solid',color:[parseInt(value.slice(1,3),16)/255,parseInt(value.slice(3,5),16)/255,parseInt(value.slice(5,7),16)/255,1]});
function authorizedNode(context:DesignToolContext,nodeId:string){const node=context.document().nodes[nodeId];if(!node||!context.allowedBoards().includes(node.artboard_id))throw new DesignError(422,'DESIGN_TOOL_SCOPE','Escolha um objeto no alcance autorizado.');return node;}

export const designProductionTools:Tool[]=[
 {schema:z.object({name:z.literal('remove_background'),asset_id:id.optional(),node_id:id.optional(),edge_feather:z.number().min(0).max(3).default(0),edge_erode:z.number().int().min(0).max(2).default(0)}).strict(),
  description:'Remove a real registered photograph background with the configured local segmentation model. Choose exactly asset_id (register derivative for composition) or node_id (replace that image with a transparent PNG). Preserves the original and attribution. Returns actual matte warnings; do not promise perfect hair edges. For new searched images, resources.images.remove_background can do this inside compose_scene before approval.',readOnly:false,execute:async(input,context)=>{
   if(Boolean(input.asset_id)===Boolean(input.node_id))throw new DesignError(422,'DESIGN_CUTOUT_INPUT','Escolha uma imagem registrada ou um objeto de imagem.');
   const node=input.node_id?authorizedNode(context,input.node_id):undefined;
   if(node&&node.kind!=='image')throw new DesignError(422,'DESIGN_CUTOUT_INPUT','Selecione um objeto de imagem.');
   const asset=context.document().assets[input.asset_id??(node?.kind==='image'?node.image.asset_id:'')];if(!asset)throw new DesignError(422,'DESIGN_ASSET_MISSING','A foto precisa estar registrada neste documento.');
   const derived=await removeDesignBackground(context.document(),asset,{feather:input.edge_feather,erode:input.edge_erode},context.signal);
   const operations:any[]=[{op:'asset.put',asset:derived}];if(node?.kind==='image')operations.push({op:'node.update',id:node.id,patch:{image:{...node.image,asset_id:derived.id}}});
   return{...await context.apply(operations,'Remover fundo da foto'),asset_id:derived.id,source_asset_id:asset.id,node_id:node?.id,warnings:(derived.metadata?.processing as any)?.warnings??[],message:'Recorte processado em PNG transparente; a imagem original foi preservada.'};
  }},
 {schema:z.object({name:z.literal('create_mask'),mask_node_id:id,content_node_ids:z.array(id).min(1).max(100),group_id:id.optional(),name_label:z.string().min(1).max(160).optional(),mode:z.enum(['alpha','luminance']).default('alpha'),invert:z.boolean().default(false)}).strict(),
  description:'Create a real editable group mask from sibling objects. mask_node_id can be editable text, a path, shape, image or group; content_node_ids become its masked content. Alpha follows silhouette regardless of text color; luminance follows brightness. The mask child is not painted as content. This allows photographs inside live font glyphs. Objects must share a parent and form a safe contiguous layer range.',readOnly:false,execute:async(input,context)=>{
   const {operations,...result}=createMaskGroup(context.document(),{...input,name:input.name_label},context.allowedBoards());return{...result,...await context.apply(operations,'Criar máscara editável'),message:'Máscara criada com conteúdo e forma preservados em camadas.'};
  }},
 {schema:z.object({name:z.literal('set_mask'),group_id:id,mask_node_id:id,mode:z.enum(['alpha','luminance']).optional(),invert:z.boolean().optional()}).strict(),
  description:'Use one direct child of an existing group as its editable alpha/luminance mask. Preserves content geometry and unrelated group properties.',readOnly:false,execute:async(input,context)=>{const {operations,...result}=setGroupMask(context.document(),input,context.allowedBoards());return{...result,...await context.apply(operations,'Ajustar máscara editável')};}},
 {schema:z.object({name:z.literal('remove_mask'),group_id:id}).strict(),description:'Release a group mask without deleting any object. The previous mask becomes a normal visible layer; group and content remain editable.',readOnly:false,execute:async(input,context)=>{const {operations,...result}=removeGroupMask(context.document(),input,context.allowedBoards());return{...result,...await context.apply(operations,'Liberar máscara')};}},
 {schema:z.object({name:z.literal('set_compositing'),node_ids:z.array(id).min(1).max(100),blend_mode:z.enum(['normal','multiply','screen','overlay','darken','lighten','difference','exclusion']).optional(),opacity:z.number().min(0).max(1).optional(),blend_if:z.object({channel:z.enum(['luminance','r','g','b']),source:ramp,backdrop:ramp}).strict().nullable().optional()}).strict(),
  description:'Set actual layer compositing and/or conditional Blend If on selected objects. Source/backdrop are ordered normalized [black_start,black_end,white_start,white_end] ramps. Preserves unrelated blur/shadow effects. blend_if:null removes only conditional blending. Choose settings for a visual purpose and inspect the resulting pixels.',readOnly:false,execute:async(input,context)=>{const {operations,...result}=applyCompositing(context.document(),input,context.allowedBoards());return{...result,...await context.apply(operations,'Ajustar composição entre camadas')};}},
 {schema:z.object({name:z.literal('convert_text'),node_id:id,mode:z.enum(['outlines','raster','editable']),fill:z.union([hex,z.literal('none')]).optional(),stroke:z.object({color:hex,width:z.number().min(0).max(100)}).strict().nullable().optional(),scale:z.number().min(.25).max(4).default(1)}).strict(),
  description:'Convert real font glyphs to editable native paths (outlines), or to a transparent PNG (raster), preserving the original text for editable restoration. Supports fill:none with a real glyph stroke for outlined lettering. Uses registered font bytes and the canonical renderer. This changes character editing; editable restores the preserved text at the current placement.',readOnly:false,execute:async(input,context)=>{
   authorizedNode(context,input.node_id);
   if(input.fill==='none'&&(!input.stroke||!input.stroke.width))throw new DesignError(422,'DESIGN_TEXT_CONVERSION','Letras sem preenchimento precisam de um contorno visível.');
   const stroke:Stroke|null|undefined=input.stroke===null?null:input.stroke?{paint:color(input.stroke.color),width:input.stroke.width}:undefined;
   const result=input.mode==='editable'?restoreDesignText(context.document(),input.node_id):await convertDesignText(context.document(),input.node_id,{mode:input.mode==='outlines'?'paths':'png',fill:input.fill==='none'?'none':input.fill?color(input.fill):undefined,stroke,scale:input.scale},context.signal);
   const {operations,...details}=result;return{...details,...await context.apply(operations,result.message)};
  }},
];
