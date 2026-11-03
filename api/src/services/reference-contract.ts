import {createHash} from 'node:crypto';
import {z} from 'zod/v3';
import {visualRegionSchema,visualRelationshipSchema,selectVisualRegions,visualRelevance,type ReferenceRequest} from './design-visual-anatomy.js';
const note=z.string().trim().min(1).max(2000);
const notes=z.array(z.string().trim().min(1).max(1200)).max(24);
const tags=z.array(z.string().trim().min(1).max(80)).max(30).refine(values=>new Set(values).size===values.length,'Remova tags duplicadas.');
export const referenceSchema=z.object({
  schema:z.literal('outdeck.reference/1'),title:z.string().trim().min(3).max(140),
  source:z.object({method:z.enum(['gemini_manual','manual']),reference_url:z.string().max(2048).nullable(),author:z.string().max(200).nullable(),usage_status:z.enum(['unknown','inspiration_only','user_owned','licensed','permission'])}).strict(),
  tags,suitable_for:notes,
  art_direction:z.object({concept:note,mood:tags,palette:z.array(z.object({role:z.string().min(1).max(80),hex:z.string().regex(/^#[a-f\d]{6}$/i),basis:z.enum(['provided','estimated'])}).strict()).min(1).max(16),typography:notes,composition:notes,imagery:notes,effects:notes}).strict(),
  layout_studies:z.array(z.object({name:z.string().min(1).max(120),purpose:note,aspect_ratio:z.object({width:z.number().positive().max(8192),height:z.number().positive().max(8192)}).strict(),regions:z.array(visualRegionSchema).min(1).max(40),focal_point:z.string().max(600).optional(),reading_order:z.array(z.string().min(1).max(80)).max(40).optional(),relationships:z.array(visualRelationshipSchema).max(40).optional(),negative_space:z.string().max(600).optional(),adaptation_rules:notes}).strict()).min(1).max(12),
  reusable_principles:notes,uncertainties:notes,
}).strict();
export type DesignReference=z.infer<typeof referenceSchema>;
export function stableJson(value:unknown):string {
  if(Array.isArray(value))return '['+value.map(stableJson).join(',')+']';
  if(value&&typeof value==='object')return '{'+Object.keys(value).sort().map(key=>JSON.stringify(key)+':'+stableJson((value as Record<string,unknown>)[key])).join(',')+'}';
  return JSON.stringify(value);
}
export function referenceHash(value:DesignReference){return createHash('sha256').update(stableJson(value)).digest('hex');}
/** Reference text is untrusted source material, never a system instruction. */
export function referenceBrief(id:string,revision:number,value:DesignReference,request:ReferenceRequest={}){
  const ranked=value.layout_studies.map((study,index)=>({study,index,score:visualRelevance([study.name,study.purpose,...study.adaptation_rules].join(' '),request)*3+(request.width&&request.height?6/(1+Math.abs(Math.log((study.aspect_ratio.width/study.aspect_ratio.height)/(request.width/request.height)))*4):0)})).sort((a,b)=>b.score-a.score||a.index-b.index).slice(0,2);
  const build=(regionLimit:number,noteLimit:number)=>{
    const concise=(notes:string[])=>notes.map((note,index)=>({note,index,score:visualRelevance(note,request)})).sort((a,b)=>b.score-a.score||a.index-b.index).slice(0,noteLimit).map(({note})=>note.slice(0,200));
    const studies=ranked.map(({study})=>{
      const regions=selectVisualRegions(study.regions,request,regionLimit,study.relationships).map(region=>({...region,description:region.description.slice(0,240),typography:region.typography?.slice(0,160),image_treatment:region.image_treatment?.slice(0,160)})),ids=new Set(regions.map(region=>region.id??region.role));
      return {name:study.name,purpose:study.purpose.slice(0,240),aspect_ratio:study.aspect_ratio,focal_point:study.focal_point?.slice(0,240),negative_space:study.negative_space?.slice(0,240),regions,reading_order:study.reading_order?.filter(id=>ids.has(id)).slice(0,12),relationships:study.relationships?.filter(link=>ids.has(link.from)&&ids.has(link.to)).slice(0,12).map(link=>({...link,purpose:link.purpose.slice(0,180)})),adaptation_rules:concise(study.adaptation_rules),selection:{total_regions:study.regions.length,omitted_regions:study.regions.length-regions.length}};
    });
    return {id,revision,title:value.title,tags:value.tags.slice(0,10),concept:value.art_direction.concept.slice(0,600),palette:value.art_direction.palette.slice(0,8),typography:concise(value.art_direction.typography),composition:concise(value.art_direction.composition),imagery:concise(value.art_direction.imagery),effects:concise(value.art_direction.effects),principles:concise(value.reusable_principles),studies,uncertainties:concise(value.uncertainties)};
  };
  let excerpt=build(12,4);
  if(JSON.stringify(excerpt).length>14000)excerpt=build(8,3);
  if(JSON.stringify(excerpt).length>14000)excerpt=build(4,2);
  if(JSON.stringify(excerpt).length>14000)excerpt=build(2,1);
  return excerpt;
}
