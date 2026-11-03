import {z} from 'zod/v3';

const observation=z.string().trim().min(1).max(600);
export const visualRegionSchema=z.object({
  id:z.string().regex(/^[a-zA-Z0-9_-]{1,80}$/).optional(),
  role:z.string().trim().min(1).max(80),
  kind:z.enum(['typography','image','shape','texture','negative_space']).optional(),
  // Coordinates describe proportions, not a required template for another format.
  frame:z.object({x:z.number().min(-1).max(2),y:z.number().min(-1).max(2),w:z.number().positive().max(3),h:z.number().positive().max(3)}).strict(),
  description:z.string().trim().min(1).max(2000),
  layer_order:z.number().int().min(-100).max(100),
  intentional_overlap:z.boolean(),
  priority:z.number().int().min(1).max(5).optional().describe('1 is essential to the concept; 5 is a small detail.'),
  typography:observation.optional(),
  image_treatment:observation.optional(),
}).strict();
export const visualRelationshipSchema=z.object({
  from:z.string().min(1).max(80),to:z.string().min(1).max(80),
  relation:z.enum(['overlap','behind','align','contrast','group','crop']),
  purpose:observation,
}).strict();
export const visualAnatomySchema=z.object({
  aspect_ratio:z.object({width:z.number().positive().max(100000),height:z.number().positive().max(100000)}).strict(),
  focal_point:observation,
  reading_order:z.array(z.string().min(1).max(80)).min(1).max(16),
  regions:z.array(visualRegionSchema).min(1).max(16),
  relationships:z.array(visualRelationshipSchema).max(20),
  negative_space:observation,
  adaptation_rules:z.array(observation).min(1).max(8),
}).strict().superRefine((value,ctx)=>{
  const ids=value.regions.map(region=>region.id??region.role),known=new Set(ids);
  if(known.size!==ids.length)ctx.addIssue({code:'custom',path:['regions'],message:'Use unique region IDs (or unique roles without IDs).'});
  for(const [i,id]of value.reading_order.entries())if(!known.has(id))ctx.addIssue({code:'custom',path:['reading_order',i],message:'Unknown region.'});
  for(const [i,link]of value.relationships.entries())if(!known.has(link.from)||!known.has(link.to)||link.from===link.to)ctx.addIssue({code:'custom',path:['relationships',i],message:'Relationships must join two existing, distinct regions.'});
});
export type VisualAnatomy=z.infer<typeof visualAnatomySchema>;

export interface ReferenceRequest {text?:string;width?:number;height?:number}
export function visualWords(text:string){return [...new Set(text.normalize('NFD').replace(/[\u0300-\u036f]/g,'').toLowerCase().match(/[a-z0-9]{3,}/g)??[])].filter(word=>!['para','uma','com','que','por','dos','das','the','and','for','crie','criar','quero','use'].includes(word));}
export function visualRelevance(text:string,request:ReferenceRequest){
  const words=visualWords(text);return visualWords(request.text??'').reduce((score,word)=>score+(words.includes(word)?1:0),0);
}
/** Select for meaning first; retain depth order when sending the selected anatomy. */
export function selectVisualRegions<T extends z.infer<typeof visualRegionSchema>>(regions:T[],request:ReferenceRequest={},limit=12,relationships:Array<{from:string;to:string}>=[]){
  const priority=(region:T)=>region.priority??(/\b(title|headline|hero|titulo|principal|sujeito|foco)\b/.test(visualWords(region.role).join(' '))?1:3);
  const ranked=regions.map((region,index)=>({region,index,score:
    (6-priority(region))*5+visualRelevance([region.role,region.kind,region.description,region.typography,region.image_treatment].filter(Boolean).join(' '),request)*4+
    (region.intentional_overlap?3:0)+(region.kind==='negative_space'?2:0)})).sort((a,b)=>b.score-a.score||a.index-b.index);
  const chosen=new Set(ranked.slice(0,limit).map(item=>item.index));
  // A relationship must not become an instruction with a missing endpoint.
  const indexOf=(id:string)=>regions.findIndex(region=>(region.id??region.role)===id);
  for(const link of relationships){
    const a=indexOf(link.from),b=indexOf(link.to);if(a<0||b<0||chosen.has(a)===chosen.has(b))continue;
    const missing=chosen.has(a)?b:a;
    const removable=[...ranked].reverse().find(item=>chosen.has(item.index)&&priority(item.region)>1&&item.index!==a&&item.index!==b&&!relationships.some(other=>other.from===(item.region.id??item.region.role)||other.to===(item.region.id??item.region.role)));
    if(chosen.size<limit)chosen.add(missing);else if(removable){chosen.delete(removable.index);chosen.add(missing);}
  }
  return regions.filter((_,index)=>chosen.has(index));
}
