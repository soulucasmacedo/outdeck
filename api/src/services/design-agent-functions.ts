// Provider hints mirror the executor's validated tools. Rust remains authoritative.
import {MAX_ARTBOARDS} from './design-limits.js';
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
  fn('start_creation','When the user naturally asks for a new presentation or visual piece but no creation_request exists, begin a creation plan. Infer the desired format and an appropriate page count from the conversation. This only prepares a proposal; it does not change the document. Use this tool alone before composing. Do not use it for a question that only asks for advice.',{count:{type:'integer',minimum:1,maximum:MAX_ARTBOARDS},format:{type:'string',enum:['presentation','square','portrait','landscape']}},[]),
  fn('compose_deck','Prepare the complete presentation plan and art direction. When approval_required the plan waits for user approval before any slide is built. Never copy the briefing as a title.',{title:{type:'string',minLength:1,maxLength:90},theme:{type:'string',enum:['citrus','ink','coral']},direction:{type:'object',additionalProperties:false,properties:{concept:{type:'string',minLength:10,maxLength:800},typography:{type:'string',minLength:5,maxLength:400},imagery:{type:'string',minLength:5,maxLength:400},rhythm:{type:'string',minLength:5,maxLength:400}},required:['concept','typography','imagery','rhythm']},slides:{type:'array',minItems:1,maxItems:MAX_ARTBOARDS,items:{type:'object'}}},['title','slides']),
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
    "Read current geometry and document metadata. Use offset and limit to inspect objects beyond the first page; optionally choose an artboard_id. This is not a visual pixel inspection.",
    {artboard_id:string,offset:{type:'integer',minimum:0},limit:{type:'integer',minimum:1,maximum:500}},
    [],
  ),
];
const slide={type:'object',additionalProperties:false,properties:{layout:{type:'string',enum:['cover','split','cards','statement','steps','closing']},title:{type:'string',minLength:3,maxLength:110},subtitle:{type:'string',minLength:20,maxLength:200,description:'A specific supporting message based on the brief, in the user language.'},kicker:{type:'string',maxLength:45},items:{type:'array',maxItems:4,description:'For split, cards and steps supply 2-4 concrete points with explanations. Cover, statement and closing may use []. Never rely on server-generated text.',items:{type:'object',additionalProperties:false,properties:{title:{type:'string',minLength:3,maxLength:65},body:{type:'string',minLength:8,maxLength:150}},required:['title','body']}}},required:['layout','title','subtitle','items']};
for(const tool of designFunctions){const properties=tool.function.parameters.properties as Record<string,any>;if(properties.slides)properties.slides.items=slide;if(properties.slide)properties.slide=slide;}
const deckProperties=designFunctions.find(tool=>tool.function.name==='compose_deck')!.function.parameters.properties as Record<string,any>;
deckProperties.direction.properties.palette={type:'object',additionalProperties:false,properties:Object.fromEntries(['paper','ink','accent','muted','card','alternate'].map(key=>[key,{type:'string',pattern:'^#[a-fA-F0-9]{6}$'}])),required:['paper','ink','accent','muted','card','alternate']};
deckProperties.direction.properties.font_id={type:'string',description:'An exact registered font ID from document.fonts; never invent an ID.'};
deckProperties.direction.required.push('palette');
designFunctions.push(...designExtensionFunctions as any);
const localNodeId={type:'string',pattern:'^[a-zA-Z0-9_-]{1,80}$'};
const nodeIds={type:'array',minItems:1,maxItems:20,items:localNodeId};
const intent={type:'object',additionalProperties:false,required:['thesis','dominant_medium','focal_nodes','reading_order','negative_space'],properties:{thesis:{type:'string',minLength:1,maxLength:400},dominant_medium:{enum:['typography','photography','illustration','data','mixed']},focal_nodes:{...nodeIds,maxItems:8},reading_order:nodeIds,negative_space:{type:'string',minLength:1,maxLength:400},overlaps:{type:'array',maxItems:20,items:{type:'object',additionalProperties:false,required:['front','back','purpose'],properties:{front:localNodeId,back:localNodeId,purpose:{type:'string',minLength:1,maxLength:400}}}},bleed_nodes:{type:'array',maxItems:20,items:localNodeId},reference_adaptations:{type:'array',maxItems:8,items:{type:'object',additionalProperties:false,required:['reference_id','principle','application','node_ids'],properties:{reference_id:{type:'string',minLength:1,maxLength:160},principle:{type:'string',minLength:1,maxLength:400},application:{type:'string',minLength:1,maxLength:400},node_ids:nodeIds}}}}};
designFunctions.push(fn('compose_scene','Create an art-directed editable design with original positions, not a layout template. Each artboard intent explains its thesis, focal/reading-order node IDs, negative space and deliberate overlaps. Connect reference principles to actual objects. Register fonts/images first. Cached approval applies to this exact scene.',{
 title:{type:'string',minLength:1,maxLength:120},direction:deckProperties.direction,
 artboards:{type:'array',minItems:1,maxItems:MAX_ARTBOARDS,items:{type:'object',additionalProperties:false,required:['name','width','height','background','nodes'],properties:{name:string,width:{type:'number',exclusiveMinimum:0,maximum:100000},height:{type:'number',exclusiveMinimum:0,maximum:100000},background:{type:'string',pattern:'^#[a-fA-F0-9]{6}([a-fA-F0-9]{2})?$'},nodes:{type:'array',minItems:1,maxItems:250,items:{type:'object',additionalProperties:false,required:['id','kind','box'],properties:{id:{type:'string',pattern:'^[a-zA-Z0-9_-]{1,80}$'},kind:{enum:['rect','ellipse','text','path','image','group']},box:{type:'array',minItems:4,maxItems:4,items:number,description:'[x,y,width,height] in logical pixels, local to the parent group or artboard.'},parent:string,name:string,rotation:number,z_index:{type:'integer'},text:string,size:number,font_id:string,color:string,fill:string,radius:number,style:{type:'object',additionalProperties:true,description:'Native NodeStyle: opacity, blend_mode, fills, stroke, corner_radii, effects.'},text_style:{type:'object',additionalProperties:true},commands:{type:'array',items:{type:'object',additionalProperties:true}},fill_rule:{enum:['nonzero','evenodd']},asset_id:string,fit:{enum:['cover','contain','stretch']},image_style:{type:'object',additionalProperties:true},clip:boolean,role:string}}}}}},
}));
Object.assign(intent.properties,{typography_policy:{enum:['fit','strict'],description:'fit permits bounded type fitting (at most 35% reduction), preserving words and hierarchy. strict keeps exact type sizes and reports overflow.'},flow_policy:{enum:['reading_order','fixed'],description:'reading_order separates accidentally colliding same-column text frames before approval. fixed preserves exact positions. Deliberate declared overlaps are never auto-separated.'}});
const sceneProperties=designFunctions.find(tool=>tool.function.name==='compose_scene')!.function.parameters.properties as Record<string,any>;
designFunctions.push(fn('plan_creation','First interpret the user request before drawing. Return a concise editorial plan, original visual direction, page-specific copy and a requirement-to-page map with exact quotes from the brief. Simple prompts need autonomous editorial choices, not a questionnaire. Preserve explicit page counts, HEX colors and all source units on their assigned page. Never invent factual contact details, numbers or claims. This saves planning only; it does not change the document.',{
 title:{type:'string',minLength:1,maxLength:120},understanding:{type:'string',minLength:10,maxLength:1200},direction:sceneProperties.direction,
 assumptions:{type:'array',maxItems:8,items:{type:'string',maxLength:300}},
 requirements:{type:'array',maxItems:32,items:{type:'object',additionalProperties:false,required:['quote','implementation','pages'],properties:{quote:{type:'string',minLength:1,maxLength:600},implementation:{type:'string',minLength:1,maxLength:600},pages:{type:'array',maxItems:MAX_ARTBOARDS,items:{type:'integer',minimum:1,maximum:MAX_ARTBOARDS}}}}},
 pages:{type:'array',minItems:1,maxItems:MAX_ARTBOARDS,items:{type:'object',additionalProperties:false,required:['index','title','purpose','visual','content_refs','copy'],properties:{index:{type:'integer',minimum:1,maximum:MAX_ARTBOARDS},title:{type:'string',minLength:1,maxLength:120},purpose:{type:'string',minLength:1,maxLength:400},visual:{type:'string',minLength:1,maxLength:600},content_refs:{type:'array',maxItems:100,items:{type:'string',maxLength:100}},copy:{type:'array',maxItems:20,items:{type:'string',minLength:1,maxLength:8000},description:'Original visible copy for this page when no source was supplied. Use content_refs for supplied copy rather than repeating or paraphrasing it here.'}}}},
},['title','understanding','direction','pages']));
sceneProperties.artboards.items.properties.nodes.items.properties.content_ref={type:'string',minLength:1,maxLength:100,description:'An exact content_plan.units id. For kind=text, omit text: the server inserts the complete source unit verbatim. Distribute every required unit across legible pages.'};
sceneProperties.artboards.items.properties.intent=intent;
sceneProperties.artboards.items.required.push('intent');
sceneProperties.resources={type:'object',additionalProperties:false,properties:{fonts:{type:'array',maxItems:8,items:{type:'string',pattern:'^gf-[a-z0-9-]{1,100}$'},description:'Declare exact catalog variant_ids to load with this scene, e.g. gf-anton-400-normal. Nodes use font: plus variant_id. No separate registration call is necessary.'},svgs:{type:'array',maxItems:4,items:{type:'object',additionalProperties:false,required:['id','svg'],properties:{id:localNodeId,svg:{type:'string',minLength:1,maxLength:65536}}},description:'Optional original self-contained SVG illustrations. Image nodes refer to the local id via asset_ref. No scripts, external URLs or linked images.'}}};
sceneProperties.artboards.items.properties.nodes.items.properties.asset_ref={...localNodeId,description:'A local resources.svgs id; the server resolves its content-addressed asset_id before approval.'};
sceneProperties.resources.properties.images={type:'array',maxItems:4,items:{type:'object',additionalProperties:false,required:['id','source','source_id'],properties:{id:localNodeId,source:{enum:['reference','pexels','texture','existing']},source_id:{type:'string',minLength:1,maxLength:160}}},description:'Declare a real searched Pexels ID, configured texture ID, existing image ID, or explicitly authorized user attachment. Image nodes use asset_ref equal to the local id; imports are resolved once and cached with the approved plan.'};
const sceneSvg=sceneProperties.resources.properties.svgs.items;
sceneSvg.required=['id'];
Object.assign(sceneSvg.properties,{catalog_id:{type:'string',minLength:1,maxLength:160,description:'Exact licensed icon/illustration ID returned by search_svgs. Prefer this for recognizable symbols; the server loads the real vector.'},variant:{enum:['thin','light','regular','bold','fill','duotone','dark']},color:{type:'string',pattern:'^#[a-fA-F0-9]{6}$'}});
sceneSvg.oneOf=[{required:['svg'],not:{required:['catalog_id']}},{required:['catalog_id'],not:{required:['svg']}}];
sceneProperties.resources.properties.svgs.description='Original self-contained SVGs or actual licensed catalog icons. Set exactly one of svg/catalog_id for each id. Image nodes reference the local id through asset_ref.';
sceneProperties.artboards.items.properties.nodes.items.properties.asset_ref.description='A local resources.svgs or resources.images id; the server resolves its actual asset_id before approval.';
sceneProperties.artboards.items.properties.nodes.items.properties.text_fit={enum:['fill','shrink'],description:'fill sizes a display text to its frame with real font metrics before approval. shrink uses the requested size with bounded overflow fitting.'};
sceneProperties.artboards.items.properties.nodes.items.properties.image_style={type:'object',additionalProperties:false,properties:{crop:{type:'object',additionalProperties:false,required:['x','y','w','h'],properties:{x:{type:'number',minimum:0,maximum:1},y:{type:'number',minimum:0,maximum:1},w:{type:'number',exclusiveMinimum:0,maximum:1},h:{type:'number',exclusiveMinimum:0,maximum:1}}},treatment:{enum:['original','grayscale']}},description:'Only crop and treatment. Opacity belongs in node.style.opacity.'};
designFunctions.push(fn('compose_reference_scene','Compose an editable design from an actual supplied reference study. Bind its region IDs to original text, a declared image/SVG alias, a fill color, or an available native fragment. The compiler adapts the graph to the requested dimensions, fits display type and builds objects. This is an arbitrary reference graph, not a fixed slide layout. Bind every essential region (priority 1/2). Use box overrides only to deliberately recompose for another aspect ratio.',{
 title:sceneProperties.title,direction:sceneProperties.direction,resources:sceneProperties.resources,
 artboards:{type:'array',minItems:1,maxItems:MAX_ARTBOARDS,items:{type:'object',additionalProperties:false,required:['name','width','height','background','reference_id','study','bindings'],properties:{name:{type:'string',minLength:1,maxLength:120},width:{type:'number',exclusiveMinimum:0,maximum:100000},height:{type:'number',exclusiveMinimum:0,maximum:100000},background:{type:'string',pattern:'^#[a-fA-F0-9]{6}$'},reference_id:{type:'string',maxLength:160},study:{type:'string',maxLength:160,description:'Exact study name from reference_ideas.studies or the visual reference name.'},bindings:{type:'array',minItems:1,maxItems:40,items:{type:'object',additionalProperties:false,required:['region_id'],properties:{region_id:{type:'string',maxLength:160},text:{type:'string',minLength:1,maxLength:4000},font_id:{type:'string',maxLength:160},color:{type:'string',pattern:'^#[a-fA-F0-9]{6}$'},fill:{type:'string',pattern:'^#[a-fA-F0-9]{6}$'},asset_ref:localNodeId,native_fragment:{type:'object',additionalProperties:false,required:['example_id','node_id'],properties:{example_id:{type:'string',maxLength:160},node_id:localNodeId}},box:{type:'array',minItems:4,maxItems:4,items:{type:'number'},description:'Optional normalized [x,y,w,h] override; omit to follow the actual reference region.'},rotation:number},description:'Exactly one of text, fill, asset_ref or native_fragment. Text fonts can be declared in resources.fonts. Main type is fitted to the reference region; do not provide pixel sizes.'}}}}},
},['title','direction','artboards']));
const referenceProperties=designFunctions.find(tool=>tool.function.name==='compose_reference_scene')!.function.parameters.properties as Record<string,any>;
Object.assign(referenceProperties.artboards.items.properties.bindings.items.properties,{shape:{enum:['rect','ellipse'],description:'Optional primitive for a fill binding.'},radius:{type:'number',minimum:0,maximum:100000}});

// Native paints are accepted for primitive/path bindings as well as hex fills.
const referenceBindingProperties=referenceProperties.artboards.items.properties.bindings.items.properties;
const referencePaint={type:'object',additionalProperties:false,required:['type','color'],properties:{type:{enum:['solid']},color:{type:'array',minItems:4,maxItems:4,items:{type:'number',minimum:0,maximum:1}}}};
referenceBindingProperties.shape={anyOf:[{enum:['rect','ellipse']},{type:'object',additionalProperties:false,required:['type'],properties:{type:{enum:['rect','ellipse','path']},fill:referencePaint,commands:sceneProperties.artboards.items.properties.nodes.items.properties.commands,style:{type:'object',additionalProperties:false,properties:{fill:referencePaint,fills:{type:'array',maxItems:8,items:referencePaint},opacity:{type:'number',minimum:0,maximum:1},stroke:{type:'object',additionalProperties:false,required:['paint','width'],properties:{paint:referencePaint,width:{type:'number',minimum:0,maximum:100000}}}}}}}],description:'Primitive for a hex fill binding, or a complete native shape with paints/path commands as its own content. Exactly one content source per region.'};
const nativeReferenceShape=referenceBindingProperties.shape.anyOf[1];
delete nativeReferenceShape.required;
nativeReferenceShape.anyOf=[{required:['kind']},{required:['type']}];
nativeReferenceShape.properties.kind={...nativeReferenceShape.properties.type,description:'Native shape kind. type is accepted as an equivalent alias; conflicting aliases are rejected.'};
Object.assign(nativeReferenceShape.properties.style.properties.stroke.properties,{cap:{enum:['butt','round','square']},join:{enum:['miter','round','bevel']}});
referenceProperties.direction={...sceneProperties.direction,properties:{...sceneProperties.direction.properties,font_id:{anyOf:[sceneProperties.direction.properties.font_id,{type:'null'}],description:'Optional fallback font; null leaves the choice to each text binding.'}}};
sceneProperties.resources.properties.images.maxItems=24;
sceneProperties.resources.properties.svgs.maxItems=8;
Object.assign(sceneProperties.resources.properties.images.items.properties,{
 remove_background:{type:'boolean',description:'Run the configured local BiRefNet segmentation on this real authorized photograph before approval. Preserves the source and resolves the alias to an actual transparent PNG.'},
 edge_feather:{type:'number',minimum:0,maximum:3},edge_erode:{type:'integer',minimum:0,maximum:2},
});
const nativeSceneNodeProperties=sceneProperties.artboards.items.properties.nodes.items.properties;
nativeSceneNodeProperties.mask={type:'object',additionalProperties:false,required:['node_id'],properties:{node_id:localNodeId,mode:{enum:['alpha','luminance']},invert:{type:'boolean'}},description:'Group only. node_id is an actual direct child of this group; other children become its content. The mask child is not painted normally. Live text can mask photographs inside its glyphs.'};
nativeSceneNodeProperties.text_rendering={type:'object',additionalProperties:false,required:['mode'],properties:{mode:{enum:['outlines','raster']},fill:{type:'string',pattern:'^(none|#[a-fA-F0-9]{6}([a-fA-F0-9]{2})?)$'},stroke:{type:'object',additionalProperties:false,required:['color','width'],properties:{color:{type:'string',pattern:'^#[a-fA-F0-9]{6}([a-fA-F0-9]{2})?$'},width:{type:'number',minimum:0,maximum:100}}},scale:{type:'number',minimum:.25,maximum:4}},description:'Text only. After real-font fitting, convert its glyphs to native paths or transparent PNG before approval. fill:none plus a visible stroke creates true outlined lettering; the original text is preserved for restoration. Cached approval executes these exact objects.'};
