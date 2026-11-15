const {test}=require('node:test');
const assert=require('node:assert/strict');
const {planDesignContent,resolveDesignContentReference,assertDesignContentCoverage}=require('../dist/services/design-content-plan.js');

test('short design commands are briefs, while explicitly labelled short text is source',()=>{
 assert.equal(planDesignContent('Crie uma apresentação moderna sobre energia solar com direção artística própria.'),undefined);
 const plan=planDesignContent('Crie um post.\nTexto: Energia para transformar o amanhã.');
 assert.equal(plan.source_text,'Energia para transformar o amanhã.');assert.equal(plan.policy,'preserve');assert.equal(plan.units.length,1);
 assert.equal(planDesignContent('Crie um post com o texto: “Energia para o amanhã”').source_text,'Energia para o amanhã');
});
test('fenced and tagged copy exclude following art-direction instructions',()=>{
 const fenced=planDesignContent('Crie uma apresentação.\nConteúdo:\n```text\nPrimeira informação.\n\nSegunda informação.\n```\nUse tipografia editorial.');
 assert.equal(fenced.source_text,'Primeira informação.\n\nSegunda informação.');assert.match(fenced.instruction,/Use tipografia/);
 const tagged=planDesignContent('Resuma <texto>Primeiro fato. Segundo fato.</texto> em duas páginas.');
 assert.equal(tagged.source_text,'Primeiro fato. Segundo fato.');assert.equal(tagged.policy,'summarize');assert.equal(tagged.page_count.requested,2);
 const separated=planDesignContent('Crie um deck.\nTexto:\n---\nTexto literal.\n---\nResuma em uma página.');
 assert.equal(separated.source_text,'Texto literal.');assert.equal(separated.policy,'summarize');assert.equal(separated.page_count.requested,1);
});
test('units are stable exact contiguous source slices, including Unicode and long paragraphs',()=>{
 const source=Array.from({length:8},(_,i)=>`Parágrafo ${i}: `+('A ação mantém toda a informação, inclusive números 19,75 e símbolos 🌟. ').repeat(9)).join('\r\n\r\n').trim();
 const a=planDesignContent('Crie uma apresentação.\nTexto:\n'+source),b=planDesignContent('Outra direção visual.\nTexto:\n'+source);
 assert.equal(a.units.map(unit=>unit.text).join(''),source);assert.deepEqual(a.units,b.units);
 for(const unit of a.units){assert.equal(unit.text,source.slice(unit.start,unit.end));assert.ok(unit.text.length<=900);assert.ok(!/^[\uDC00-\uDFFF]|[\uD800-\uDBFF]$/.test(unit.text));}
 assert.equal(new Set(a.units.map(unit=>unit.id)).size,a.units.length);
});
test('source pagination scales with content and format instead of fixing six pages',()=>{
 const source=Array.from({length:20},(_,i)=>`Seção ${i}. `+('O conteúdo explica uma informação essencial que precisa continuar visível. ').repeat(5)).join('\n\n');
 const wide=planDesignContent('Crie uma apresentação.\nTexto:\n'+source,{maxArtboards:50});
 const narrow=planDesignContent('Crie uma apresentação.\nTexto:\n'+source,{formats:[{width:800,height:1200}],maxArtboards:50});
 assert.ok(wide.page_count.suggested>6);assert.ok(narrow.page_count.suggested>=wide.page_count.suggested);assert.ok(wide.page_count.min<=wide.page_count.suggested&&wide.page_count.max>=wide.page_count.suggested);
 const limited=planDesignContent('Crie uma apresentação.\nTexto:\n'+source,{maxArtboards:3});assert.equal(limited.page_count.exceeds_batch_limit,true);assert.ok(limited.page_count.suggested>3);
 const exact=planDesignContent('Crie uma apresentação em 3 slides.\nTexto:\n'+source,{maxArtboards:50});
 assert.equal(exact.page_count.mode,'explicit');assert.equal(exact.page_count.suggested,3);assert.equal(exact.page_count.min,3);assert.equal(exact.page_count.max,3);assert.ok(exact.page_count.required_pages_estimate>3);
});
test('summary permission comes from instructions rather than words inside the supplied copy',()=>{
 const plan=planDesignContent('Use todo o texto, sem resumir.\nTexto: O resumo da pesquisa esclarece a conclusão.');assert.equal(plan.policy,'preserve');
 assert.equal(planDesignContent('Resuma o conteúdo nos principais pontos.\nTexto: Primeiro fato. Segundo fato.').policy,'summarize');
 assert.equal(planDesignContent('Não resuma o texto.\nTexto: Primeiro fato. Segundo fato.').policy,'preserve');
});
test('long prose is recognized without treating long lists of design commands as source',()=>{
 const paragraphs=Array.from({length:6},(_,i)=>`A pesquisa ${i} descreve o funcionamento do sistema. `+('A informação detalha as relações entre as partes e explica os resultados observados. ').repeat(4)).join('\n\n').trim();
 const plan=planDesignContent('Crie uma apresentação com este material.\n\n'+paragraphs);assert.equal(plan.source_kind,'long_form');assert.equal(plan.source_text,paragraphs);
 assert.equal(planDesignContent(Array.from({length:10},()=> 'Use títulos expressivos e mantenha as cores coerentes. '.repeat(5)).join('\n\n')),undefined);
});
test('coverage checks actual words, not supplied unit IDs, and permits layout whitespace/case changes',()=>{
 const plan=planDesignContent('Crie uma apresentação.\nTexto: Primeira informação: 19,75%.\n\nSegunda informação integral.');
 assert.throws(()=>assertDesignContentCoverage(plan,[plan.units[0].text,...plan.units.map(unit=>unit.id)]),e=>e.code==='DESIGN_CONTENT_MISSING');
 assert.throws(()=>assertDesignContentCoverage(plan,['Primeira informação. Segunda informação integral.']),e=>e.code==='DESIGN_CONTENT_MISSING');
 assert.deepEqual(assertDesignContentCoverage(plan,['PRIMEIRA INFORMAÇÃO:\n19,75%.','Segunda informação','integral.']),{policy:'preserve',checked_units:2,covered_units:2,complete:true});
});
test('duplicate source passages require duplicate actual passages and word fragments do not count',()=>{
 const plan=planDesignContent('Texto: Uma informação exata.\n\nUma informação exata.');
 assert.throws(()=>assertDesignContentCoverage(plan,['Uma informação exata.']),e=>e.code==='DESIGN_CONTENT_MISSING');
 assert.doesNotThrow(()=>assertDesignContentCoverage(plan,['Uma informação exata.','Uma informação exata.']));
 assert.throws(()=>assertDesignContentCoverage(planDesignContent('Texto: sol'),['solar']),e=>e.code==='DESIGN_CONTENT_MISSING');
 const heading=planDesignContent('Texto: Energia\n\nEnergia solar transforma a geração de eletricidade.');
 assert.doesNotThrow(()=>assertDesignContentCoverage(heading,['Energia solar transforma a geração de eletricidade.','ENERGIA']));
});
test('content references resolve only to exact units of the present source',()=>{
 const plan=planDesignContent('Texto: Informação específica para esta apresentação.');
 assert.equal(resolveDesignContentReference(plan,plan.units[0].id),plan.source_text);
 assert.throws(()=>resolveDesignContentReference(plan,'invented'),e=>e.code==='DESIGN_CONTENT_REFERENCE');
 assert.throws(()=>resolveDesignContentReference(undefined,plan.units[0].id),e=>e.code==='DESIGN_CONTENT_REFERENCE');
});
test('an explicitly requested summary permits paraphrase, but not an entirely textless result',()=>{
 const plan=planDesignContent('Resuma o texto.\nTexto: Primeiro fato detalhado. Segundo fato detalhado.');
 assert.equal(assertDesignContentCoverage(plan,['Dois fatos principais.']).policy,'summarize');
 assert.throws(()=>assertDesignContentCoverage(plan,[]),e=>e.code==='DESIGN_CONTENT_MISSING');
 assert.equal(assertDesignContentCoverage(undefined,[]).policy,'none');
});
test('a large source remains complete beyond ordinary model-output budgets',()=>{
 const source=Array.from({length:120},(_,index)=>`Seção ${index}: `+('A explicação preserva cada informação original e seu contexto específico. ').repeat(7).trim()).join('\n\n');
 assert.ok(source.length>50_000);
 const plan=planDesignContent('Texto:\n'+source,{maxArtboards:50});
 assert.equal(plan.source_text,source);assert.equal(plan.units.map(unit=>unit.text).join(''),source);
 assert.doesNotThrow(()=>assertDesignContentCoverage(plan,plan.units.map(unit=>resolveDesignContentReference(plan,unit.id))));
 assert.throws(()=>assertDesignContentCoverage(plan,plan.units.slice(0,-1).map(unit=>unit.text)),error=>error.code==='DESIGN_CONTENT_MISSING');
});
