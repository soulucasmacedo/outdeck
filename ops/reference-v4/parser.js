const raw = $input.first().json ?? {};
const response = raw.body ?? raw;
const brief = $('Normalizar Briefing').item.json;
if (response.choices?.[0]?.finish_reason === 'length') throw new Error('Copy interrompida pelo limite de tokens; nenhum deck incompleto foi enviado ao renderizador.');
let plan = response.choices?.[0]?.message?.content ?? response.result?.choices?.[0]?.message?.content ?? response.output ?? response.text;
if (typeof plan === 'string') {
  let clean = plan.trim().replace(/^```(?:json)?\s*/i, '').replace(/\s*```$/, '');
  // Some providers return literal newlines inside JSON strings despite JSON mode.
  // Escape only control bytes inside strings. This preserves every content character.
  let quoted=false,escaped=false,safe='';
  for(const ch of clean){
    if(quoted && escaped){safe+=ch;escaped=false;continue;}
    if(quoted && ch==='\\'){safe+=ch;escaped=true;continue;}
    if(ch==='"'){quoted=!quoted;safe+=ch;continue;}
    safe+=quoted && ch.charCodeAt(0)<32?JSON.stringify(ch).slice(1,-1):ch;
  }
  clean=safe;
  try { plan = JSON.parse(clean); }
  catch {
    // Only a complete JSON object wrapped in prose is accepted. Do not fabricate missing slides.
    const start = clean.indexOf('{'), end = clean.lastIndexOf('}');
    if (start < 0 || end < start) throw new Error('Workers AI não retornou JSON completo.');
    try { plan = JSON.parse(clean.slice(start, end + 1)); }
    catch { throw new Error('Copy em JSON inválido. Revise a resposta do Workers AI; o conteúdo não foi mutilado para forçar um deck.'); }
  }
}
const outline = plan?.slides_outline ?? plan?.presentation?.slides ?? plan?.slides;
if (!Array.isArray(outline) || outline.length !== brief.slide_count) throw new Error('Storyboard incompleto: esperado ' + brief.slide_count + ', recebido ' + (outline?.length ?? 0));
if(outline[0].role!=='cover' || outline.at(-1).role!=='closing')throw new Error('Storyboard precisa começar com cover e terminar com closing, sem reaproveitar um slide de conteúdo como capa.');
const cleanText = (value) => String(value ?? '').replace(/\s+/g, ' ').trim();
const roles = new Set(['cover','contents','editorial_split','image_story','mosaic','process','comparison','checklist','evidence','manifesto','closing']);
const medical = /blefar|pálpebra|palpebra|ocular|cirurgia|medical|saúde/i.test([brief.prompt,brief.objective].join(' '));
const evidence = [brief.prompt,brief.source_material,brief.objective].join('\n');
const suppliedSections=[...String(brief.prompt??'').matchAll(/^\s*\d+\.\s+([^:\n]{3,90}):/gm)].map(m=>cleanText(m[1]));
const copyIssues = [];
const wordCount = text => cleanText(text).split(/\s+/).filter(Boolean).length;
const slides_outline = outline.map((s, i) => {
  let title = cleanText(s.title_suggestion ?? s.title);
  // Prefer a real section heading provided by the user over an AI sentence used as a headline.
  if(title.split(/\s+/).length>10 && suppliedSections.length===outline.length)title=suppliedSections[i];
  const problems = [];
  if (!title || title.length > 180) problems.push('title_suggestion: título obrigatório com até 180 caracteres');
  const body = cleanText(s.body_copy ?? s.supporting_copy);
  const points = (Array.isArray(s.key_points) ? s.key_points : []).map(cleanText).filter(Boolean);
  if([title,body,...points].some(t=>/(?:body_copy|key_points|slide_index|speaker_notes|title_suggestion)['"]?\s*:/.test(t)))throw new Error('Fragmento de código dentro da copy no slide '+i);
  const endpoint=i===0 || i===outline.length-1;
  const visibleWords=wordCount([body,...points].join(' '));
  if(wordCount(body)<8) problems.push('body_copy: mínimo de 8 palavras; escrever uma explicação completa');
  if(!endpoint && visibleWords<35) problems.push('body_copy + key_points: mínimo de 35 palavras no total');
  if (!body || body.length > 750) problems.push('body_copy: texto obrigatório com até 750 caracteres');
  if (!endpoint && points.length < 3) problems.push('key_points: fornecer 3 ou 4 pontos concretos');
  points.forEach((p, pointIndex) => {
    if(!endpoint && wordCount(p)<5) problems.push('key_points['+pointIndex+']: expandir para uma frase de 6–16 palavras, sem criar fatos');
    if(p.length>230) problems.push('key_points['+pointIndex+']: máximo de 230 caracteres');
  });
  if (points.length > 4) problems.push('key_points: máximo de 4 pontos, sem duplicações');
  if(problems.length) copyIssues.push({slide_index:i,pagina:i+1,title_suggestion:title,body_words:wordCount(body),point_words:points.map(wordCount),visible_words:visibleWords,problems});
  let role = i === 0 ? 'cover' : i === outline.length - 1 ? 'closing' : roles.has(s.role) ? s.role : 'editorial_split';
  if(role==='process' && (!s.sequence_basis || !evidence.includes(s.sequence_basis)))role='checklist';
  const metrics = (Array.isArray(s.metrics) ? s.metrics : []).filter(m => m?.value && m?.label && m?.source_excerpt && evidence.includes(m.source_excerpt) && m.source_excerpt.includes(String(m.value)) && m.source_excerpt.toLowerCase().includes(String(m.label).toLowerCase())).slice(0,4);
  if (role === 'evidence' && metrics.length < 2) role = 'checklist';
  let query = cleanText(s.image_query);
  if (medical && /make.?up|cosmetic|tattoo|before|after|surgery result/i.test(query)) query = '';
  if (query.length > 120) query = '';
  return {slide_index:i, role, title_suggestion:title, purpose:cleanText(s.purpose), body_copy:body, key_points:points,
    speaker_notes:String(s.speaker_notes ?? '').trim(), image_query:query, svg_query:cleanText(s.svg_query), metrics};
});
// Report every failing slide at once. Indices refer to the actual JSON array, starting at zero.
if(copyIssues.length) throw new Error('Copy superficial ou pouco desenvolvida; corrigir os indices JSON base zero ['+copyIssues.map(issue=>issue.slide_index).join(',')+']. Desenvolver explicacao e pontos completos.');
return [{json:{presentation_title:cleanText(plan.presentation_title ?? brief.presentation_title), narrative:cleanText(plan.narrative), slides_outline,
  image_queries:slides_outline.filter(s=>s.image_query).slice(0,6).map(s=>({slide_index:s.slide_index,query:s.image_query})),
  svg_queries:slides_outline.filter(s=>s.svg_query).slice(0,4).map(s=>({slide_index:s.slide_index,query:s.svg_query}))}}];
