// Focused regressions for public captions and the existing targeted repair path.
const fs=require('node:fs'),path=require('node:path'),assert=require('node:assert/strict');
const {make}=require('./fixtures.cjs');
const read=file=>fs.readFileSync(path.join(__dirname,'../reference-v5',file),'utf8');
const {inspectCopy}=new Function(read('copy-validation.js')+';return {inspectCopy}')();
const code=JSON.parse(fs.readFileSync(path.join(__dirname,'private/code-package.json'),'utf8')).code_nodes;
const families=JSON.parse(read('families.json'));
const plan={presentation_title:'Piloto de comunicação',design_direction:{family:'brand_mono',reason:'Grade clara para leitura editorial.'},slides_outline:Array.from({length:8},(_,i)=>({slide_index:i,role:i===0?'cover':i===7?'closing':'editorial_split',title_suggestion:'Uma mensagem clara para a campanha',section_label:'Proposta',purpose:'Explicar o objetivo interno desta página.',body_copy:'A proposta organiza a mensagem da campanha com revisão humana antes da entrega dos materiais.',key_points:[],point_labels:[],speaker_notes:'Benefícios do piloto serão avaliados pela equipe.',image_query:'',image_subject:'',image_caption:'',metrics:[]}))};
const brief={slide_count:8,available_families:families,style_selection:'agent',presentation_title:plan.presentation_title,prompt:'Proposta de piloto de campanha. Benefícios são hipóteses a validar.',call_to_action:'Aprovar o piloto e definir os responsáveis.'};
assert.deepEqual(inspectCopy(structuredClone(plan),brief).issues,[]);
const invalid=structuredClone(plan);invalid.slides_outline[7].key_points=['Contato: email@exemplo.com para dúvidas e alinhamento.'];
assert.equal(inspectCopy(invalid,brief).issues[0].slide_index,7);
const supplied=structuredClone(plan);supplied.slides_outline[7].key_points=['Enviar o briefing para Equipe@marca.com após a aprovação.'];
assert.deepEqual(inspectCopy(supplied,{...brief,call_to_action:'Enviar para equipe@marca.com.'}).issues,[]);
assert.ok(inspectCopy(supplied,brief).issues[0].problems.some(p=>p.includes('e-mail')));
const promise=structuredClone(plan);promise.slides_outline[0].body_copy='Uma campanha organizada, garantindo coerência visual e editorial.';
assert.ok(inspectCopy(promise,brief).issues[0].problems.some(p=>p.includes('hipóteses')));
assert.deepEqual(inspectCopy(promise,{...brief,prompt:'Objetivo fornecido: garantindo coerência visual e editorial.'}).issues,[]);
const metadata=structuredClone(plan);metadata.slides_outline[2].image_caption=metadata.slides_outline[2].purpose;
assert.ok(inspectCopy(metadata,brief).issues[0].problems.some(p=>p.includes('image_caption')));
const envelope=value=>({choices:[{finish_reason:'stop',message:{content:JSON.stringify(value)}}]});
const context={'Normalizar Briefing':[{json:brief}],'Preparar contrato de copy':[{json:{user_brief:brief,system_prompt:'Contrato de copy.'}}],'Resposta Workers AI aprovada - Copy':[{json:envelope(invalid)}],'Workers AI - Copy e Storyboard':[{json:{error:'Resposta inicial recusada pelo provedor'}}]};
const run=(name,input)=>new Function('$input','$items','$',code[name])({first:()=>({json:input})},name=>context[name]??[],name=>({first:()=>context[name]?.[0]}))[0].json;
assert.throws(()=>run('Validar copy inicial',envelope(invalid)),/Revisar copy/);
const request=run('Preparar revisão de copy',{});assert.equal(request.mode,'targeted');assert.deepEqual(request.target_indices,[7]);assert.equal(request.original_plan.design_direction.family,'brand_mono');
context['Preparar revisão de copy']=[{json:request}];
const repaired=run('Validar copy revisada',envelope({slides_outline:[plan.slides_outline[7]]}));
assert.equal(repaired.slides_outline.length,8);assert.deepEqual(repaired.design_direction,plan.design_direction);assert.ok(!JSON.stringify(repaired).includes('email@exemplo.com'));
// Geometry fixture: force landscape proportions to exercise the caption slot.
// These dimensions are used only by this unit check, never by rendered proofs.
const landscapeMedia=JSON.parse(fs.readFileSync(path.join(__dirname,'../reference-v5/private/preview-media.json'),'utf8')).map(m=>({...m,photo:{...m.photo,width:2000,height:1000}}));
const {result}=make('brand_mono',{background:'F4EDE2',ink:'382824',primary:'7A3444',secondary:'A96D58'},{withMedia:true,emptyCaptions:true,additionalRoles:true,media:landscapeMedia});
const captions=result.slides.flatMap(s=>s.elements).filter(e=>e.id==='landscape-caption');assert.ok(captions.length>0);assert.ok(captions.every(e=>e.text==='Imagem ilustrativa.'));assert.ok(!result.slides.some(s=>s.elements.some(e=>e.type==='text'&&e.text.includes('Metadado interno'))));
console.log(JSON.stringify({copy_regressions:'passed',unsupported_contact:'rejected',supplied_contact:'accepted',unsupported_pilot_guarantee:'rejected',purpose_caption:'rejected',targeted_repair:'passed',approved_provider_response:'preserved',landscape_captions:captions.length}));
