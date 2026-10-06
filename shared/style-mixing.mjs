// Compatibility describes visual grammar; the agent decides whether a
// complementary module improves the story. No mix is required.
export const coherentStylePairs = {
  brand_mono: ['pitch_orange','portfolio_coral','fashion_grid'],
  portfolio_coral: ['brand_mono','pitch_orange'],
  pitch_orange: ['brand_mono','portfolio_coral'],
  fashion_grid: ['brand_mono'],
  power_lime: ['brutal_editorial','resume_olive'],
  resume_olive: ['brutal_editorial','power_lime','campaign_cream'],
  brutal_editorial: ['resume_olive','power_lime'],
  campaign_cream: ['resume_olive','creator_portfolio'],
  creator_portfolio: ['campaign_cream','rounded_brand'],
  rounded_brand: ['creator_portfolio'],
};

export function resolveStyleMixing(primary, request, outline, families) {
  const warnings=[],limit=Math.max(1,Math.floor(outline.length*.30));
  const modules=outline.map((slide,index)=>({slide_index:index,role:slide.role,family:primary,selected_by:'primary_identity'}));
  if (!request) return {primary,complementary:null,reason:'Uma família atende à narrativa.',limit,modules,warnings};
  const family=String(request.family??''),reason=String(request.reason??'').trim().slice(0,600);
  const roles=Array.isArray(request.roles)?request.roles.filter(role=>['contents','editorial_split','image_story','mosaic','process','comparison','checklist','evidence'].includes(role)):[];
  const indices=Array.isArray(request.slide_indices)?request.slide_indices.filter(Number.isInteger):[];
  const compatible=family!==primary&&families[family]&&(coherentStylePairs[primary]??[]).includes(family)&&Boolean(families[primary]?.condensed)===Boolean(families[family]?.condensed);
  if (!compatible || reason.length<10 || (!roles.length&&!indices.length)) {
    warnings.push('Combinação incompleta ou incompatível: preservada a família principal.');
    return {primary,complementary:null,reason:'Preservada a identidade principal.',limit,modules,warnings};
  }
  let chosen=0;
  for(const module of modules) {
    if(module.slide_index===0||module.slide_index===outline.length-1||['cover','closing','manifesto'].includes(module.role))continue;
    if(indices.length?!indices.includes(module.slide_index):!roles.includes(module.role))continue;
    if(chosen>=limit) {warnings.push('Módulos adicionais mantidos na família principal para preservar a unidade.');continue;}
    module.family=family;module.selected_by='agent_complement';module.reason=reason;chosen++;
  }
  if(!chosen)warnings.push('Nenhum papel aplicável à combinação: preservada a família principal.');
  return {primary,complementary:chosen?family:null,reason:chosen?reason:'Uma família atende aos papéis presentes.',limit,modules,warnings};
}
