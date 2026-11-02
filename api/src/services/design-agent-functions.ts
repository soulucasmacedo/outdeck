// Provider hints mirror the executor's validated tools. Rust remains authoritative.
import {designExtensionFunctions} from './design-tool-extensions.js';
const number = { type: "number" },
  string = { type: "string" },
  boolean = { type: "boolean" };
const frame = {
  type: "object",
  properties: {
    x: number,
    y: number,
    w: { type: "number", exclusiveMinimum: 0 },
    h: { type: "number", exclusiveMinimum: 0 },
  },
  required: ["x", "y", "w", "h"],
  additionalProperties: false,
};
const fn = (
  name: string,
  description: string,
  properties: Record<string, unknown>,
  required = Object.keys(properties),
) => ({
  type: "function",
  function: {
    name,
    description,
    parameters: {
      type: "object",
      properties,
      required,
      additionalProperties: false,
    },
  },
});
export const designFunctions = [
  fn('compose_deck','Prepare the complete presentation plan and art direction. When approval_required the plan waits for user approval before any slide is built. Never copy the briefing as a title.',{title:{type:'string',minLength:1,maxLength:90},theme:{type:'string',enum:['citrus','ink','coral']},direction:{type:'object',additionalProperties:false,properties:{concept:{type:'string',minLength:10,maxLength:800},typography:{type:'string',minLength:5,maxLength:400},imagery:{type:'string',minLength:5,maxLength:400},rhythm:{type:'string',minLength:5,maxLength:400}},required:['concept','typography','imagery','rhythm']},slides:{type:'array',minItems:1,maxItems:12,items:{type:'object'}}},['title','slides']),
  fn('compose_slide','Redesign the active slide with native objects. Use edit_text for wording changes.',{artboard_id:string,theme:{type:'string',enum:['citrus','ink','coral']},slide:{type:'object'}},['slide']),
  fn('edit_text','Change a heading, subtitle or body by role. For mude o título infer a better heading from the brief and use role=title; manual selection is unnecessary.',{role:{type:'string',enum:['title','subtitle','body','selected','document_title']},text:{type:'string',minLength:1,maxLength:8000},node_id:string,artboard_id:string},['role','text']),
  fn(
    "apply_operations",
    "Execute an atomic native document edit. Use the exact outdeck.design/1 operation contract in the system instructions.",
    {
      summary: { type: "string", maxLength: 200 },
      operations: {
        type: "array",
        minItems: 1,
        maxItems: 300,
        items: {
          type: "object",
          required: ["op"],
          properties: {
            op: {
              enum: [
                "document.title",
                "artboard.add",
                "artboard.replace",
                "node.add",
                "node.replace",
                "node.update",
                "node.remove",
              ],
            },
          },
          additionalProperties: true,
        },
      },
    },
  ),
  fn(
    "compose_chart",
    "Insert or update a chart bound to real provided data or explicitly authorized synthetic data.",
    {
      artboard_id: string,
      chart_type: { enum: ["bar", "line", "pie"] },
      frame,
      title: string,
      dataset_id: string,
      data: { type: "object", additionalProperties: true },
      synthetic: boolean,
      group_id: string,
    },
    ["artboard_id", "chart_type"],
  ),
  fn(
    "search_images",
    "Search the Pexels catalog. Inspect the returned IDs before placing an image.",
    {
      query: string,
      orientation: { enum: ["landscape", "portrait", "square"] },
    },
    ["query"],
  ),
  fn(
    "place_pexels_image",
    "Import a previously searched Pexels photo into the requested artboard.",
    {
      photo_id: { type: "integer", minimum: 1 },
      artboard_id: string,
      frame,
      opacity: { type: "number", minimum: 0, maximum: 1 },
      behind: boolean,
    },
    ["photo_id", "artboard_id", "frame"],
  ),
  fn(
    "inspect_scene",
    "Read current geometry and document metadata. This is not a visual pixel inspection.",
    {},
  ),
];
const slide={type:'object',additionalProperties:false,properties:{layout:{type:'string',enum:['cover','split','cards','statement','steps','closing']},title:{type:'string',minLength:3,maxLength:110},subtitle:{type:'string',minLength:20,maxLength:200,description:'A specific supporting message based on the brief, in the user language.'},kicker:{type:'string',maxLength:45},items:{type:'array',maxItems:4,description:'For split, cards and steps supply 2-4 concrete points with explanations. Cover, statement and closing may use []. Never rely on server-generated text.',items:{type:'object',additionalProperties:false,properties:{title:{type:'string',minLength:3,maxLength:65},body:{type:'string',minLength:8,maxLength:150}},required:['title','body']}}},required:['layout','title','subtitle','items']};
for(const tool of designFunctions){const properties=tool.function.parameters.properties as Record<string,any>;if(properties.slides)properties.slides.items=slide;if(properties.slide)properties.slide=slide;}
const deckProperties=designFunctions.find(tool=>tool.function.name==='compose_deck')!.function.parameters.properties as Record<string,any>;
deckProperties.direction.properties.palette={type:'object',additionalProperties:false,properties:Object.fromEntries(['paper','ink','accent','muted','card','alternate'].map(key=>[key,{type:'string',pattern:'^#[a-fA-F0-9]{6}$'}])),required:['paper','ink','accent','muted','card','alternate']};
deckProperties.direction.properties.font_id={type:'string',description:'An exact registered font ID from document.fonts; never invent an ID.'};
deckProperties.direction.required.push('palette');
designFunctions.push(...designExtensionFunctions as any);
designFunctions.push(fn('compose_scene','Create a fully custom, editable 2D design. Supply original object positions; no layout enum. Register fonts/images first. Cached art direction approval applies to this exact scene.',{
 title:{type:'string',minLength:1,maxLength:120},direction:deckProperties.direction,
 artboards:{type:'array',minItems:1,maxItems:12,items:{type:'object',additionalProperties:false,required:['name','width','height','background','nodes'],properties:{name:string,width:{type:'number',exclusiveMinimum:0,maximum:100000},height:{type:'number',exclusiveMinimum:0,maximum:100000},background:{type:'string',pattern:'^#[a-fA-F0-9]{6}([a-fA-F0-9]{2})?$'},nodes:{type:'array',minItems:1,maxItems:250,items:{type:'object',additionalProperties:false,required:['id','kind','box'],properties:{id:{type:'string',pattern:'^[a-zA-Z0-9_-]{1,80}$'},kind:{enum:['rect','ellipse','text','path','image','group']},box:{type:'array',minItems:4,maxItems:4,items:number,description:'[x,y,width,height] in logical pixels, local to the parent group or artboard.'},parent:string,name:string,rotation:number,z_index:{type:'integer'},text:string,size:number,font_id:string,color:string,fill:string,radius:number,style:{type:'object',additionalProperties:true,description:'Native NodeStyle: opacity, blend_mode, fills, stroke, corner_radii, effects.'},text_style:{type:'object',additionalProperties:true},commands:{type:'array',items:{type:'object',additionalProperties:true}},fill_rule:{enum:['nonzero','evenodd']},asset_id:string,fit:{enum:['cover','contain','stretch']},image_style:{type:'object',additionalProperties:true},clip:boolean,role:string}}}}}},
}));
