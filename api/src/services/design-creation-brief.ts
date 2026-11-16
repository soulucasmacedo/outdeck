import {createHash} from 'node:crypto';
import {z} from 'zod/v3';
import {DesignError} from './design-core.js';
import {googleFontFamilies} from './design-fonts.js';
import {assertDesignContentCoverage,type DesignContentPlan} from './design-content-plan.js';
import {directionSchema} from './design-proposals.js';
import {scenePlanSchema,type ScenePlan} from './design-scene.js';
import {MAX_ARTBOARDS} from './design-limits.js';
import type {DesignDocument} from '@outdeck/design-model';
import {stableJson} from './reference-contract.js';

const plain=(s:string)=>s.normalize('NFD').replace(/[\u0300-\u036f]/g,'').toLowerCase();
export function explicitDesignConstraints(brief:string){
  const heading=/(?:^|\n)[ \t#*]*(?:dire[cç][aã]o\s+(?:de\s+(?:design|arte)|visual)|estilo\s+visual)[ \t*]*:[ \t]*([^\n]+)/iu.exec(brief);
  const visual=heading?brief.slice(heading.index).split(/\n\s*(?:EVITE|RESTRI[CÇ][OÕ]ES)\s*:/iu)[0]:brief;
  const paletteLine=/(?:^|\n)[ \t*-]*(?:paleta|cores?)[ \t]*:[ \t]*([^\n]+)/iu.exec(visual);
  // Hex values outside a palette may be a background/ink instruction. Never
  // read colors from a numbered content section as an invented brand palette.
  const palette=[...new Set((paletteLine?.[1]??(heading?visual:brief)).match(/#[a-f\d]{6}\b/giu)?.map(s=>s.toUpperCase())??[])];
  const typography=/(?:^|\n)[ \t*-]*tipografia[ \t]*:[ \t]*([^\n]+)/iu.exec(visual)?.[1]??visual;
  const roleClause=(role:RegExp)=>typography.split(/(?<=[.!?;])\s+|\n/u).find(clause=>role.test(plain(clause)));
  const available=(clause:string|undefined)=>clause?googleFontFamilies.filter(font=>plain(clause).includes(plain(font.family))).sort((a,b)=>plain(clause).indexOf(plain(a.family))-plain(clause).indexOf(plain(b.family))).map(font=>font.family):[];
  const display=roleClause(/\btitulos?\b|\bdisplay\b|\bheading/),body=roleClause(/\bcorpo\b|\bbody\b|\btexto\s+(?:corrido|de apoio)/);
  return {style:heading?.[1].trim().slice(0,400),visual_direction:heading?visual:undefined,palette,
    typography:{display:{instruction:display,available:available(display)},text:{instruction:body,available:available(body)}}};
}
export type CreationConstraints=ReturnType<typeof explicitDesignConstraints>;

export const creationOutlineSchema=z.object({
  title:z.string().trim().min(1).max(120),
  understanding:z.string().trim().min(10).max(1200),
  assumptions:z.array(z.string().min(1).max(300)).max(8).default([]),
  requirements:z.array(z.object({quote:z.string().min(1).max(600),implementation:z.string().min(1).max(600),pages:z.array(z.number().int().min(1).max(MAX_ARTBOARDS)).max(MAX_ARTBOARDS)}).strict()).max(32).default([]),
  direction:directionSchema,
  pages:z.array(z.object({index:z.number().int().min(1).max(MAX_ARTBOARDS),title:z.string().min(1).max(120),purpose:z.string().min(1).max(400),visual:z.string().min(1).max(600),content_refs:z.array(z.string().min(1).max(100)).max(100).default([]),copy:z.array(z.string().min(1).max(8000)).max(20).default([])}).strict()).min(1).max(MAX_ARTBOARDS),
}).strict();
export type CreationOutline=z.infer<typeof creationOutlineSchema>;
export type CreationProgress={outline:CreationOutline;staged?:ScenePlan;batch_size:number};

export function validateCreationOutline(raw:unknown,plan:{count:number;count_policy?:string;min_count?:number;max_count?:number;content_plan?:DesignContentPlan},brief:string):CreationOutline{
  const outline=creationOutlineSchema.parse(raw);
  if(plan.count_policy!=='auto'&&outline.pages.length!==plan.count||outline.pages.length<(plan.min_count??1)||outline.pages.length>(plan.max_count??MAX_ARTBOARDS))throw new DesignError(422,'DESIGN_PAGE_COUNT','O plano deve respeitar a quantidade de páginas solicitada e os limites de conteúdo.');
  const used=new Set<string>();
  for(const [i,page]of outline.pages.entries()){
    if(page.index!==i+1)throw new DesignError(422,'DESIGN_PLAN_ORDER','Numere o plano em ordem, de 1 até a última página, sem lacunas.');
    for(const ref of page.content_refs){
      const unit=plan.content_plan?.units.find(u=>u.id===ref);
      if(!unit||used.has(ref)||unit.page_index&&unit.page_index!==page.index)throw new DesignError(422,'DESIGN_PLAN_CONTENT','Cada referência precisa pertencer ao pedido, aparecer uma vez e respeitar a página definida pelo usuário.');
      used.add(ref);
    }
  }
  if(plan.content_plan?.policy==='preserve'&&plan.content_plan.units.some(unit=>!used.has(unit.id)))throw new DesignError(422,'DESIGN_PLAN_CONTENT','O plano precisa distribuir todas as unidades de conteúdo, sem omitir nem resumir.');
  for(const requirement of outline.requirements)if(!brief.includes(requirement.quote)||requirement.pages.some(page=>page>outline.pages.length))throw new DesignError(422,'DESIGN_PLAN_EVIDENCE','As exigências devem citar trechos exatos do pedido e páginas existentes no plano.');
  assertCreationPalette(explicitDesignConstraints(brief),outline.direction.palette);
  return outline;
}

export function assertCreationPalette(constraints:CreationConstraints,palette:Record<string,string>){
  const actual=new Set(Object.values(palette).map(c=>c.toUpperCase()));
  if(constraints.palette.slice(0,6).some(color=>!actual.has(color)))throw new DesignError(422,'DESIGN_BRIEF_PALETTE',`Os seis papéis de cor devem manter as cores HEX fornecidas: ${constraints.palette.slice(0,6).join(', ')}. As cores adicionais podem aparecer nos objetos. Não substitua a paleta por uma combinação aleatória.`);
}

export function assertCreationTypography(constraints:CreationConstraints,document:DesignDocument,boardIds:string[]){
  const boards=new Set(boardIds);
  for(const node of Object.values(document.nodes)){
    if(node.kind!=='text'||!boards.has(node.artboard_id))continue;
    const role=String(node.metadata?.semantic_role??'');
    const wanted=role==='title'||role==='display'?constraints.typography.display.available:['body','text','subtitle','caption','label'].includes(role)?constraints.typography.text.available:[];
    if(wanted.length&&node.text.runs.some(run=>!wanted.includes(document.fonts[run.font_id]?.family)))throw new DesignError(422,'DESIGN_BRIEF_TYPOGRAPHY',`O papel ${role} precisa usar uma das fontes pedidas e disponíveis: ${wanted.join(', ')}. Não troque a fonte de corpo pela de título.`);
  }
}

/** Every page is checked separately: moving all copy onto page one cannot
 * satisfy a seven-page request, even when global word coverage is complete. */
export function assertCreationPageContent(plan:DesignContentPlan|undefined,boards:ScenePlan['artboards'],offset=0){
  if(!plan)return;
  for(const [i,board]of boards.entries()){
    const assigned=plan.units.filter(unit=>unit.page_index===offset+i+1);
    if(assigned.length)assertDesignContentCoverage({...plan,units:assigned},board.nodes.filter(n=>n.kind==='text').map(n=>n.text??''));
    for(const node of board.nodes)if(node.content_ref){
      const unit=plan.units.find(unit=>unit.id===node.content_ref);
      if(!unit||unit.page_index&&unit.page_index!==offset+i+1)throw new DesignError(422,'DESIGN_CONTENT_PAGE','Uma unidade de texto foi colocada em uma página diferente da pedida.');
    }
  }
}

export function creationNextBatch(progress:CreationProgress){
  const completed=progress.staged?.artboards.length??0;
  return progress.outline.pages.slice(completed,completed+progress.batch_size);
}

export function assertOutlinePageCopy(progress:CreationProgress,content:DesignContentPlan|undefined,texts:string[][],offset=0){
  for(const [i,actual]of texts.entries()){
    const page=progress.outline.pages[offset+i];
    if(!page)throw new DesignError(422,'DESIGN_PLAN_ORDER','A composição contém uma página ausente do plano.');
    const expected=[...page.copy,...(content?.policy==='summarize'?[]:page.content_refs.map(ref=>content?.units.find(unit=>unit.id===ref)?.text??''))];
    // A repeated phrase in authored copy and content_refs is one obligation.
    const units=[...new Set(expected)].filter(Boolean).map((text,index)=>({id:`page_${page.index}_copy_${index}`,text,start:index,end:index+1}));
    assertDesignContentCoverage({policy:'preserve',units},actual);
  }
}

/** Merge bounded batches without changing the live document. Resources retain
 * their aliases and cannot silently change beneath already staged pages. */
export function appendCreationBatch(progress:CreationProgress,scene:ScenePlan):ScenePlan{
  const next=creationNextBatch(progress);
  if(!next.length||scene.artboards.length!==next.length)throw new DesignError(422,'DESIGN_PLAN_BATCH',`Componha somente as próximas ${next.length} páginas do plano, na ordem informada em next_pages.`);
  if(stableJson(scene.direction)!==stableJson(progress.outline.direction))throw new DesignError(422,'DESIGN_PLAN_DIRECTION','Mantenha a direção aprovada pelo planejamento em todos os lotes.');
  const previous=progress.staged;
  const merge=<T extends {id:string}>(before:T[]=[],after:T[]=[])=>{
    const result=new Map(before.map(item=>[item.id,item]));
    for(const item of after){if(result.has(item.id)&&stableJson(result.get(item.id))!==stableJson(item))throw new DesignError(422,'DESIGN_PLAN_RESOURCE','Um recurso já usado por outra página não pode ser substituído no meio da composição.');result.set(item.id,item);}
    return [...result.values()];
  };
  return scenePlanSchema.parse({title:progress.outline.title,direction:progress.outline.direction,artboards:[...(previous?.artboards??[]),...scene.artboards],resources:{fonts:[...new Set([...(previous?.resources?.fonts??[]),...(scene.resources?.fonts??[])])],svgs:merge(previous?.resources?.svgs,scene.resources?.svgs),images:merge(previous?.resources?.images,scene.resources?.images)}});
}

export function creationProgressContext(progress:CreationProgress){
  return {plan_id:createHash('sha256').update(stableJson(progress.outline)).digest('hex').slice(0,16),title:progress.outline.title,direction:progress.outline.direction,requirements:progress.outline.requirements,completed_pages:progress.staged?.artboards.length??0,total_pages:progress.outline.pages.length,next_pages:creationNextBatch(progress),resource_aliases:{fonts:progress.staged?.resources?.fonts,svgs:progress.staged?.resources?.svgs.map(({id})=>({id})),images:progress.staged?.resources?.images.map(({id,source,source_id})=>({id,source,source_id}))},
    instruction:'Use compose_scene para somente next_pages, na ordem dada, com a mesma direction. Não reenvie páginas salvas. O servidor reúne os lotes, verifica conteúdo por página e prepara a proposta completa antes de alterar o documento.'};
}
