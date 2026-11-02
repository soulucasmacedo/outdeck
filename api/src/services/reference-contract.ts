import {createHash} from 'node:crypto';
import {z} from 'zod/v3';
const note=z.string().trim().min(1).max(2000);
const notes=z.array(z.string().trim().min(1).max(1200)).max(24);
const tags=z.array(z.string().trim().min(1).max(80)).max(30).refine(values=>new Set(values).size===values.length,'Remova tags duplicadas.');
export const referenceSchema=z.object({
  schema:z.literal('outdeck.reference/1'),title:z.string().trim().min(3).max(140),
  source:z.object({method:z.enum(['gemini_manual','manual']),reference_url:z.string().max(2048).nullable(),author:z.string().max(200).nullable(),usage_status:z.enum(['unknown','inspiration_only','user_owned','licensed','permission'])}).strict(),
  tags,suitable_for:notes,
  art_direction:z.object({concept:note,mood:tags,palette:z.array(z.object({role:z.string().min(1).max(80),hex:z.string().regex(/^#[a-f\d]{6}$/i),basis:z.enum(['provided','estimated'])}).strict()).min(1).max(16),typography:notes,composition:notes,imagery:notes,effects:notes}).strict(),
  layout_studies:z.array(z.object({name:z.string().min(1).max(120),purpose:note,aspect_ratio:z.object({width:z.number().positive().max(8192),height:z.number().positive().max(8192)}).strict(),regions:z.array(z.object({role:z.string().min(1).max(80),frame:z.object({x:z.number().min(-1).max(2),y:z.number().min(-1).max(2),w:z.number().positive().max(3),h:z.number().positive().max(3)}).strict(),description:note,layer_order:z.number().int().min(-100).max(100),intentional_overlap:z.boolean()}).strict()).min(1).max(40),adaptation_rules:notes}).strict()).min(1).max(12),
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
export function referenceBrief(id:string,revision:number,value:DesignReference){
  const concise=(notes:string[])=>notes.slice(0,6).map(note=>note.slice(0,240));
  return {id,revision,title:value.title,tags:value.tags.slice(0,15),concept:value.art_direction.concept.slice(0,800),palette:value.art_direction.palette.slice(0,10),typography:concise(value.art_direction.typography),composition:concise(value.art_direction.composition),imagery:concise(value.art_direction.imagery),effects:concise(value.art_direction.effects),principles:concise(value.reusable_principles),studies:value.layout_studies.slice(0,2).map(s=>({...s,purpose:s.purpose.slice(0,240),regions:s.regions.slice(0,8).map(r=>({...r,description:r.description.slice(0,240)})),adaptation_rules:concise(s.adaptation_rules)})),uncertainties:concise(value.uncertainties)};
}
