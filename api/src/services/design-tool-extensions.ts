import {z} from 'zod/v4';
import {DesignError} from './design-core.js';
import {searchDesignFonts,registerDesignFont} from './design-fonts.js';
import type {DesignToolContext} from './design-tool-types.js';
import {searchDesignPalettes,applyDesignPalette} from './design-palettes.js';
import {searchSvgCatalog} from './svg-catalog.js';
import {catalogSvg,registerSvg,svgNativePaths} from './design-svg.js';
import {randomUUID} from 'node:crypto';
type Tool={schema:z.ZodObject<any>;description:string;readOnly:boolean;execute:(input:any,context:DesignToolContext)=>Promise<any>};
const tools:Tool[]=[
 {schema:z.object({name:z.literal('search_svgs'),query:z.string().max(120),variant:z.enum(['thin','light','regular','bold','fill','duotone']).default('duotone')}).strict(),description:'Find licensed Phosphor SVG icons in six weights and Flowbite vector illustrations, searchable in Portuguese/English.',readOnly:true,execute:async input=>{const result=searchSvgCatalog({query:input.query,variant:input.variant,limit:10});return {libraries:result.libraries,total:result.total_catalog_icons,items:result.results.map(({id,name,library,variants,summary,license})=>({id,name,library,variants,summary,license}))};}},
 {schema:z.object({name:z.literal('use_svg'),catalog_id:z.string().max(160).optional(),svg:z.string().max(262144).optional(),variant:z.enum(['thin','light','regular','bold','fill','duotone','dark']).default('duotone'),color:z.string().regex(/^#[a-f\d]{6}$/i).default('#24312A'),artboard_id:z.string().max(160).optional(),frame:z.object({x:z.number(),y:z.number(),w:z.number().positive().max(100000),h:z.number().positive().max(100000)}).strict().optional()}).strict(),description:'Register a catalog SVG or generate a custom self-contained SVG (exactly one of catalog_id/svg). Optional artboard_id+frame insert it now; otherwise use returned asset_id in compose_scene. Basic SVG shapes become editable native paths on insertion; complex SVGs remain vector image assets. Scripts and external references are rejected.',readOnly:false,execute:async(input,context)=>{
  if(Boolean(input.catalog_id)===Boolean(input.svg)||Boolean(input.artboard_id)!==Boolean(input.frame))throw new DesignError(422,'DESIGN_SVG_INPUT','Use catálogo ou SVG próprio e informe prancheta/quadro juntos para inserir.');
  let source=input.svg,metadata:any={source:'user-generated-svg'};if(input.catalog_id){const item=await catalogSvg(input.catalog_id,input.variant);source=item.svg;metadata={catalog_id:item.row.id,source:item.row.source,license:item.row.license};}
  source=source.replace(/currentColor/g,input.color);const asset=await registerSvg(source,metadata);const operations:any[]=[{op:'asset.put',asset}];let native=false;
  if(input.artboard_id){if(!context.allowedBoards().includes(input.artboard_id))throw new DesignError(422,'DESIGN_TOOL_SCOPE','O SVG está fora da prancheta autorizada.');const prefix='svg:'+randomUUID();const paths=svgNativePaths(source,input.artboard_id,input.frame,prefix,input.color);native=!!paths;operations.push(...(paths??[{op:'node.add',node:{id:prefix,artboard_id:input.artboard_id,kind:'image',frame:input.frame,image:{asset_id:asset.id,fit:'contain'},metadata}}]));}
  const receipt=await context.apply(operations,input.artboard_id?'Inserir SVG':'Registrar SVG');return {...receipt,asset_id:asset.id,editable_paths:native,message:input.artboard_id?'SVG inserido com origem preservada.':'SVG registrado para compor a arte.',...metadata};
 }},
 {schema:z.object({name:z.literal('search_palettes'),query:z.string().max(100).default(''),limit:z.number().int().min(1).max(20).default(8)}).strict(),description:'Search 300 distinct color combinations by mood, light/dark and color family. Custom colors remain supported.',readOnly:true,execute:async input=>({palettes:searchDesignPalettes(input.query,input.limit),total:300})},
 {schema:z.object({name:z.literal('apply_palette'),palette_id:z.string().max(80)}).strict(),description:'Apply a catalog palette to the authorized selection/pages. Recolors known palette-bound colors and preserves unrelated custom colors.',readOnly:false,execute:async(input,context)=>{const operations=applyDesignPalette(context.document(),input.palette_id,context.allowedBoards(),context.selection());const receipt=await context.apply(operations,'Aplicar paleta '+input.palette_id);return {...receipt,message:receipt.changed?'Paleta aplicada ao alcance autorizado; cores personalizadas sem vínculo foram preservadas.':'Nenhuma cor vinculada precisou mudar.'};}},
 {schema:z.object({name:z.literal('search_fonts'),query:z.string().max(100).default(''),category:z.enum(['sans','serif','condensed','display','mono','handwriting']).optional()}).strict(),description:'Search 50 curated Google Fonts families and real static weights/italics. Results are IDs available to register_font.',readOnly:true,execute:async input=>({families:searchDesignFonts(input.query,input.category),total_families:50})},
 {schema:z.object({name:z.literal('register_font'),variant_id:z.string().max(100)}).strict(),description:'Register a returned Google Fonts variant for use in text objects and scene plans. This does not change existing text by itself.',readOnly:false,execute:async(input,context)=>{const font=await registerDesignFont(input.variant_id);return {...await context.apply(font.operations,'Registrar fonte '+font.font_id),font_id:font.font_id,message:font.message};}},
];
export const designExtensionFunctions=tools.map(tool=>{
 const schema=z.toJSONSchema(tool.schema,{target:'draft-7',io:'input'}) as any;const name=schema.properties.name.const;delete schema.properties.name;schema.required=(schema.required??[]).filter((key:string)=>key!=='name');delete schema.$schema;
 return {type:'function' as const,function:{name,description:tool.description,parameters:schema}};
});
export const designReadOnlyExtensions=tools.filter(tool=>tool.readOnly).map(tool=>(tool.schema.shape.name as any).value as string);
export function isDesignExtension(name:unknown){return typeof name==='string'&&tools.some(tool=>(tool.schema.shape.name as any).value===name);}
export async function executeDesignExtension(value:Record<string,unknown>,context:DesignToolContext,discussionOnly=false){
 const tool=tools.find(tool=>(tool.schema.shape.name as any).value===value.name);
 if(!tool)throw new DesignError(422,'DESIGN_TOOL_DENIED','Ferramenta de design não reconhecida.');
 if(discussionOnly&&!tool.readOnly)throw new DesignError(422,'DESIGN_DISCUSSION_ONLY','O pedido atual é uma conversa; nenhuma alteração foi aplicada.');
 const input=tool.schema.safeParse(value);if(!input.success)throw new DesignError(422,'DESIGN_TOOL_ARGUMENTS',input.error.issues.slice(0,3).map(issue=>issue.path.join('.')+': '+issue.message).join('; '));
 return tool.execute(input.data,context);
}
