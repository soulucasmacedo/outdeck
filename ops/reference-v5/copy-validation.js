const copyClean = value => String(value ?? '').replace(/\s+/g,' ').trim();
const copyRoles = new Set(['cover','contents','editorial_split','image_story','mosaic','process','comparison','checklist','evidence','manifesto','closing']);
function normalizePointLabels(slide,points){
  const labels=Array.isArray(slide.point_labels)?slide.point_labels.map(copyClean):[];
  if(labels.length===points.length&&labels.every(l=>l.length<=45))return;
  // Labels are layout metadata. Derive them from the unchanged copy instead of
  // asking the model to rewrite valid information because an array is misaligned.
  slide.point_labels=points.map((point,index)=>{
    const words=point.split(/\s+/).slice(0,4);while(words.join(' ').length>45&&words.length)words.pop();
    return words.join(' ').replace(/[.,;:]$/,'')||'Tópico '+(index+1);
  });
}
function inspectCopy(plan, brief) {
  const slides=plan?.slides_outline??plan?.presentation?.slides??plan?.slides;
  const issues=[];
  const evidence=[brief.prompt,brief.source_material,brief.objective,brief.key_message,brief.call_to_action].map(copyClean).join(' ').toLowerCase();
  const emailPattern=/[a-z0-9.!#$%&'*+/=?^_`{|}~-]+@[a-z0-9-]+(?:\.[a-z0-9-]+)+/gi;
  const suppliedEmails=new Set(evidence.match(emailPattern)??[]);
  const pilot=/\bpiloto\b|\bhip[oó]teses?\b/i.test(evidence);
  if(!Array.isArray(slides)||slides.length!==brief.slide_count) return {slides,issues:[{slide_index:null,problems:['Retornar exatamente '+brief.slide_count+' slides completos.']}]};
  if(!brief.available_families[plan?.design_direction?.family] && brief.style_selection==='agent') issues.push({slide_index:null,problems:['Escolher design_direction.family entre as dez famílias disponíveis.']});
  slides.forEach((s,i)=>{
    const problems=[],title=copyClean(s?.title_suggestion??s?.title),body=copyClean(s?.body_copy??s?.supporting_copy);
    const points=(Array.isArray(s?.key_points)?s.key_points:[]).map(copyClean).filter(Boolean);
    if(s&&typeof s==='object')normalizePointLabels(s,points);
    const endpoint=i===0||i===slides.length-1;
    if(!copyRoles.has(s?.role))problems.push('Usar uma role permitida.');
    if(i===0&&s?.role!=='cover')problems.push('Primeiro slide deve ser cover.');
    if(i===slides.length-1&&s?.role!=='closing')problems.push('Último slide deve ser closing.');
    if(!title||title.length>100||title.split(/\s+/).length>12)problems.push('Título completo, conciso, com até 100 caracteres e 12 palavras.');
    const count=t=>t.split(/\s+/).filter(Boolean).length;
    const minimum=endpoint?3:s?.role==='manifesto'?6:8;
    if(count(body)<minimum||body.length>420)problems.push('Parágrafo completo com '+minimum+' ou mais palavras e até 420 caracteres.');
    if(!endpoint&&s?.role!=='manifesto'&&count([body,...points].join(' '))<12)problems.push('Desenvolver uma informação específica: ao menos 12 palavras entre parágrafo e pontos.');
    if(/→/.test(body)&&!/[,.!?;]/.test(body))problems.push('Explicar a função da sequência em uma frase; uma lista de etapas isolada não é um parágrafo.');
    if(points.length>4)problems.push('Consolidar em no máximo quatro pontos.');
    if(endpoint&&points.length>2)problems.push('Capa e fechamento devem ter no máximo dois pontos de escopo ou ação.');
    if(['process','checklist','comparison'].includes(s?.role)&&points.length<2)problems.push('Fornecer de dois a quatro pontos concretos para esta composição.');
    points.forEach((p,j)=>{const words=count(p),minWords=endpoint?2:3;if(p.length>150||words<minWords||words>20)problems.push('Ponto '+j+' deve explicar uma ação ou informação com '+minWords+'–20 palavras e até 150 caracteres.');});
    const labels=Array.isArray(s?.point_labels)?s.point_labels:[];
    if(labels.length&&labels.length!==points.length)problems.push('point_labels deve ter a mesma quantidade de key_points.');
    if(labels.some(l=>copyClean(l).length>45))problems.push('Cada point_label deve ter até 45 caracteres.');
    const visible=[title,body,...points,...labels,copyClean(s?.section_label),copyClean(s?.image_caption)].join(' ');
    const publicAndNotes=visible+' '+copyClean(s?.speaker_notes);
    if((publicAndNotes.match(emailPattern)??[]).some(email=>!suppliedEmails.has(email.toLowerCase())))problems.push('Remover e-mail inventado ou de exemplo. Usar apenas endereço literal fornecido no briefing; sem contato fornecido, fechar com a ação solicitada.');
    if(/\[(?:seu[-_ ]?(?:email|nome|site)|your[-_ ]?(?:email|name|website))\]|(?:email|contato)\s*:\s*\[|(?:https?:\/\/|www\.)?(?:exemplo|example)\.(?:com|org)\b/i.test(publicAndNotes))problems.push('Remover placeholders de contato do material final.');
    const caption=copyClean(s?.image_caption),purpose=copyClean(s?.purpose);
    if(caption&&purpose.length>=10&&caption.toLowerCase()===purpose.toLowerCase())problems.push('image_caption é pública: descrever a fotografia, sem copiar purpose ou instruções internas.');
    if(pilot){
      const promise=publicAndNotes.match(/\b(?:garantindo|garantirá|garantiremos|garantimos|assegurando|assegurará)\s+(?:a\s+|o\s+)?(?:coerência|qualidade|economia|resultados|crescimento|redução)[^.!?]*/i)?.[0];
      if(promise&&!evidence.includes(promise.toLowerCase()))problems.push('Benefícios do piloto são hipóteses: remover garantia de resultado não fornecida e usar formulação condicional.');
    }
    if(/(?:body_copy|key_points|slide_index|speaker_notes|title_suggestion)["']?\s*:/.test(visible))problems.push('Remover fragmentos de código da copy pública.');
    if(/'\s*,\s*'|'\s*\]/.test(visible))problems.push('Remover fragmentos de listas serializadas do texto público e escrever frases completas.');
    if(/não invent(?:ar|e)|nao invent(?:ar|e)|não (?:gere|gerar)|do not invent|retorne (?:apenas|json)|source_excerpt|sem fontes adicionais/i.test(visible))problems.push('Remover instruções do briefing da copy pública; manter apenas a informação destinada ao público.');
    if(problems.length)issues.push({slide_index:i,problems});
  });
  return {slides,issues};
}
