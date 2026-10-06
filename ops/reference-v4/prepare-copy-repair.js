const contract = $items('Preparar contrato de copy', 0, 0)[0].json;
const raw = $items('Workers AI - Copy e Storyboard', 0, 0)[0]?.json ?? {};
const issue = $input.first().json.error;
const message = String(issue?.message ?? issue ?? 'copy insuficiente');
let originalPlan;
try { originalPlan = decodeCopyJson(copyResponseContent(raw)); } catch {}
const originalSlides = originalPlan?.slides_outline ?? originalPlan?.presentation?.slides ?? originalPlan?.slides;
// n8n can strip prefixes from Code node exceptions containing colons.
// Derive diagnostics from the original response, never from the formatted exception.
const cleanText = value => String(value ?? '').replace(/\s+/g,' ').trim();
const wordCount = value => cleanText(value).split(/\s+/).filter(Boolean).length;
const diagnostics = {index_base:0,issues:[]};
if(Array.isArray(originalSlides)) originalSlides.forEach((slide,index)=>{
  const title=cleanText(slide?.title_suggestion??slide?.title);
  const body=cleanText(slide?.body_copy??slide?.supporting_copy);
  const points=(Array.isArray(slide?.key_points)?slide.key_points:[]).map(cleanText).filter(Boolean);
  const endpoint=index===0||index===originalSlides.length-1;
  const problems=[];
  if(!title||title.length>180)problems.push('title_suggestion deve ter um título completo com até 180 caracteres');
  if(wordCount(body)<8||body.length>750)problems.push('body_copy deve ter uma explicação completa, com pelo menos 8 palavras e até 750 caracteres');
  if(!endpoint&&wordCount([body,...points].join(' '))<35)problems.push('O parágrafo e os pontos precisam somar pelo menos 35 palavras');
  if((!endpoint&&points.length<3)||points.length>4)problems.push('Fornecer 3 ou 4 pontos concretos e distintos; consolidar etapas se necessário');
  points.forEach((point,pointIndex)=>{
    if(!endpoint&&wordCount(point)<5)problems.push('Reescrever key_points['+pointIndex+'] como frase utilizável de 6–16 palavras');
    if(point.length>230)problems.push('Limitar key_points['+pointIndex+'] a 230 caracteres');
  });
  if(problems.length)diagnostics.issues.push({slide_index:index,pagina:index+1,body_words:wordCount(body),point_words:points.map(wordCount),problems});
});
const targets = diagnostics.issues.map(issue=>issue.slide_index);
const targeted = Array.isArray(originalSlides) && originalSlides.length === contract.user_brief.slide_count && targets.length > 0 && targets.every(index => Number.isInteger(index) && index >= 0 && index < originalSlides.length);
const repairPrompt = `Você é o editor de copy do OutDeck. Corrija SOMENTE os slides listados em slides_to_correct, usando exclusivamente o briefing fornecido. Retorne JSON válido no formato {"slides_outline":[slides completos corrigidos]}.
O identificador slide_index é o índice ZERO BASE do JSON, NÃO o número da página. Preserve cada slide_index solicitado. NÃO retorne nem reescreva outros slides. Todos os slides já aprovados serão preservados pelo sistema.
Para cada slide solicitado, escreva body_copy com 20–45 palavras e 3–4 key_points distintos. Cada ponto precisa ser uma frase utilizável de 6–16 palavras. Os campos point_words e body_words contêm a contagem REAL do validador: pontos curtos devem ser reescritos, não copiados. Se houver mais de 4 pontos, consolide sem remover informações. Use no máximo 750 caracteres no parágrafo e 230 em cada ponto. Não acrescente frases vazias só para aumentar a contagem.
Exemplo: "Contextualização do desafio" (3 palavras) pode ser reescrito como "Identificar as tarefas repetitivas que serão observadas no piloto." (9 palavras), quando esse conteúdo estiver no briefing. "Encaminhamento para publicação" deve virar uma etapa escrita por extenso, com responsável quando fornecido. Se um slide solicitado for cover ou closing, use parágrafo de 8–30 palavras e pontos de escopo ou ação; os limites maiores são para os slides de conteúdo.
Preserve ressalvas e incertezas. Um piloto NÃO é um resultado comprovado: descreva benefícios como hipóteses a avaliar. Não invente dados, cargos, cronogramas, depoimentos, diagnósticos ou recomendações clínicas. Não transforme uma hipótese em promessa. Não comente erros de validação na copy.
Cada objeto deve conter slide_index, role, title_suggestion (título completo e conciso), purpose, body_copy, key_points, speaker_notes, image_query, svg_query e sequence_basis. Role permitida: cover, contents, editorial_split, image_story, mosaic, process, comparison, checklist, evidence, manifesto, closing. Process só para etapas realmente ordenadas, com sequence_basis literal do briefing; fora disso, vazio. Não invente métricas.
Fotografia pertinente: image_query curta em inglês, 3–7 palavras, descrevendo pessoas e contexto do briefing. A família visual não muda o assunto da fotografia. Não proponha antes/depois nem resultados médicos. svg_query vazio salvo ícone com função clara. Sem coordenadas, SVGs ou instruções de design.
Retorne apenas o JSON com TODOS os índices solicitados, uma única vez cada.`;
return [{json:{
  mode: targeted ? 'targeted' : 'full',
  original_plan: targeted ? {...originalPlan, slides_outline:originalSlides} : null,
  target_indices: targeted ? targets : [],
  system_prompt: targeted ? repairPrompt : 'Corrija a resposta completa, preservando exclusivamente fatos do briefing. Retorne o deck completo com o número solicitado de slides. Todos os slides de conteúdo precisam de parágrafo desenvolvido e pontos escritos por extenso. '+contract.system_prompt,
  user_brief: targeted ? {briefing:contract.user_brief,index_base:0,slides_to_correct:targets.map(index=>({slide_index:index,previous_slide:originalSlides[index],validation:diagnostics.issues.find(issue=>issue.slide_index===index)}))} : {...contract.user_brief,validation_issue:message,previous_response:String((raw.body??raw).choices?.[0]?.message?.content??'').slice(0,22000)},
}}];
