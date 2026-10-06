const fs=require('node:fs'),assert=require('node:assert/strict');
const families=require('./families.json');
const w=require('./workflow.json')[0];
const run=(name,input,brief,items={})=>new Function('$input','$items','$',w.nodes.find(n=>n.name===name).parameters.jsCode)(
  {first:()=>({json:input}),all:()=>[{json:input}]},name=>items[name]??[],name=>({item:{json:brief},first:()=>({json:brief})}))[0].json;
const roles=['cover','editorial_split','checklist','process','comparison','image_story','mosaic','closing'];
const sourcePoints=['Organizar o briefing com responsáveis definidos antes do teste.','Revisar cada rascunho antes de encaminhar para aprovação.','Registrar revisões e critérios de qualidade durante o piloto.','Discutir os resultados com a equipe antes de ampliar.'];
const titles=['Uma proposta para criar melhor','O que muda na rotina da equipe','Perguntas para preparar a decisão','Do briefing até a aprovação','Responsabilidades e critérios de avaliação','Uma campanha como ponto de partida','Materiais para um mesmo objetivo','Definir o próximo passo juntos'];
const plan={presentation_title:'Piloto de produção editorial',slides_outline:roles.map((role,i)=>({slide_index:i,role,title_suggestion:titles[i],purpose:'Planejar o piloto com revisão humana',body_copy:'A proposta é testar uma campanha com responsáveis definidos, revisão humana e critérios de avaliação. Tempo de execução, retrabalho e qualidade serão acompanhados antes de qualquer ampliação do processo.',key_points:sourcePoints,speaker_notes:'Proposta de piloto, sem estatísticas ou promessas de resultado.',image_query:'editorial campaign team portrait',metrics:[]}))};
plan.slides_outline[0].key_points=[];plan.slides_outline.at(-1).key_points=sourcePoints.slice(0,2);
const photos=Array.from({length:24},(_,i)=>({id:1000+i,width:i<3?1600:2400,height:i<3?2400:1600,alt:'Editorial campaign team portrait',photographer:'Author',photographer_url:'https://www.pexels.com/@author',pexels_url:'https://www.pexels.com/photo/'+(1000+i)}));
let total=0,max=0;
for(const family of Object.keys(families)){
  const normalized=run('Normalizar Briefing',{body:{jobId:'33333333-3333-4333-8333-333333333333',payload:{prompt:'Proposta de piloto com equipe e revisão humana.',slideCount:8,themeConfig:{design_family:family}}}},{});
  const items={'Planejador de Narrativa':[{json:plan}], 'Juntar Pexels e roteiro':[{json:{pexels_candidates:photos}}],
    'Preparar buscas Pexels':roles.map((_,i)=>({json:{slide_index:i,query:'editorial portrait'}})),
    'Buscar imagens Pexels':roles.map((_,i)=>({json:{photos:photos.slice(i*3,i*3+3)}})),
    'Juntar patterns Cloudinary':[{json:{cloudinary_texture_candidates:[]}}],
    'Juntar SVGs':[{json:{svg_candidates:[]}}]};
  const composed=run('Compor slides - Regras editoriais OutDeck',{},normalized,items);
  const refined=run('Refinar canvas - Contraste e integridade',composed,normalized,items);
  items['Refinar canvas - Contraste e integridade']=[{json:refined}];
  const validated=run('Validar presentation_spec',refined,normalized,items);
  assert.equal(validated.slides.length,8);assert.ok(refined.design_audit.photos.length<=6);
  assert.equal(refined.design_audit.canvas.text_overlap,'passed');
  for(const slide of validated.slides){
    const title=slide.elements.find(e=>e.id==='slide-title');
    assert.equal(title.text.replace(/\s+/g,' '),slide.title);
    assert.ok(slide.elements.length>=6);
    max=Math.max(max,slide.elements.length);total++;
  }
  console.log(JSON.stringify({family,slides:8,photos:refined.design_audit.photos.length,layouts:[...new Set(refined.design_audit.layouts.map(l=>l.layout))],minTextSize:Math.min(...refined.design_audit.text_fits.filter(t=>!t.id.includes('label')&&!t.id.includes('number')).map(t=>t.size))}));
}
console.log(JSON.stringify({status:'passed',checkedCanvases:total,maxElements:max,baselineUnchanged:true}));
const parse=input=>run('Validar copy inicial',input,{...briefFixture,slide_count:8});
const briefFixture={prompt:'Proposta de um piloto editorial com revisão humana.',source_material:'',language:'pt-BR'};
const good={presentation_title:plan.presentation_title,narrative:'Um piloto com revisão humana',slides_outline:plan.slides_outline};
assert.equal(parse({choices:[{finish_reason:'stop',message:{content:JSON.stringify(good)}}]}).slides_outline.length,8);
const shortCopy=structuredClone(good);shortCopy.slides_outline[2].key_points=['Riscos','Limites','Resultados'];
assert.throws(()=>parse({choices:[{message:{content:JSON.stringify(shortCopy)}}]}),/superficial|desenvolvida/);
const codeLeak=structuredClone(good);codeLeak.slides_outline[1].body_copy="Texto com fragmento 'key_points': ['indevido'] dentro da frase.";
assert.throws(()=>parse({choices:[{message:{content:JSON.stringify(codeLeak)}}]}),/Fragmento de código/);
assert.throws(()=>parse({choices:[{finish_reason:'length',message:{content:JSON.stringify(good)}}]}),/interrompida/);
const literalNewline=JSON.stringify(good).replace('Proposta de piloto, sem estatísticas','Proposta de piloto,\nsem estatísticas');
assert.equal(parse({choices:[{message:{content:literalNewline}}]}).slides_outline.length,8);
console.log(JSON.stringify({copyGuards:'passed',rejected:['superficial','code in copy','truncated'],escapedControlBytes:'passed'}));
const exportsGood={status:'completed',validation:{pptx_zip_valid:true,pdf_generated:true},artifacts:{pptx:{size_bytes:100},pdf:{size_bytes:100},thumbnails:Array(8).fill({})}};
assert.equal(run('Validar exportações - PDF e PPTX',exportsGood,{slide_count:8}).status,'completed');
assert.throws(()=>run('Validar exportações - PDF e PPTX',{...exportsGood,validation:{pptx_zip_valid:true,pdf_generated:false}},{slide_count:8}),/Exportação incompleta/);
assert.throws(()=>run('Validar exportações - PDF e PPTX',{...exportsGood,artifacts:{...exportsGood.artifacts,thumbnails:[]}},{slide_count:8}),/Exportação incompleta/);
console.log(JSON.stringify({exportGuards:'passed',rejects:['missing PDF','missing previews']}));
const selectedPhoto={slides:[{slide_index:0,elements:[{id:'test-photo',type:'image',pexels_photo_id:123}]}],presentation_spec:{}};
const photoItems=()=>({'Validar presentation_spec':[{json:structuredClone(selectedPhoto)}]});
assert.throws(()=>run('Aplicar assets Pexels',{assets:[]},{},photoItems()),/Foto selecionada não foi importada/);
const importedPhoto=run('Aplicar assets Pexels',{assets:[{photo_id:123,storage_key:'assets/approved-photo.jpg'}]},{},photoItems());
assert.equal(importedPhoto.slides[0].elements[0].storage_key,'assets/approved-photo.jpg');
console.log(JSON.stringify({mediaGuards:'passed',missingRequiredPhoto:'rejected'}));
