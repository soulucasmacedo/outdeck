const fs=require('node:fs'),path=require('node:path'),crypto=require('node:crypto');
const {content}=require('../reference-v5/create-previews.cjs');
const packageCode=JSON.parse(fs.readFileSync(path.join(__dirname,'private/code-package.json'),'utf8')).code_nodes;
const production=JSON.parse(fs.readFileSync(path.join(__dirname,'private/workflow-before.json'),'utf8'))[0];
const code=Object.fromEntries(production.nodes.filter(n=>n.parameters.jsCode).map(n=>[n.name,n.parameters.jsCode]));
Object.assign(code,packageCode);
const sampleMedia=JSON.parse(fs.readFileSync(path.join(__dirname,'../reference-v5/private/preview-media.json'),'utf8'));
function make(family,palette,options={}) {
 const media=options.withMedia?(options.media??sampleMedia):[];
 const outline=content.map(([role,title,body,points,labels,subject],i)=>({slide_index:i,role,title_suggestion:title,section_label:['Apresentação','Direção','Processo','Linguagens','Recursos','Portfólio','Manifesto','Próximo passo'][i],purpose:'Metadado interno — não imprimir',body_copy:body,key_points:points,point_labels:labels,image_query:subject==='portrait'?'woman natural portrait':subject==='product'?'ceramic skincare product':'',image_subject:subject,image_caption:'Imagem ilustrativa fornecida pelo Pexels.',speaker_notes:'Fotografias de stock são ilustrativas, não representam equipe ou clientes reais.',sequence_basis:role==='process'?'briefing → narrativa → composição → entrega':'',metrics:role==='evidence'?[{value:'3',label:'Referências',source_excerpt:'3 Referências'},{value:'4',label:'Cores',source_excerpt:'4 Cores'}]:[]}));
 if(options.additionalRoles){outline[1].role='contents';outline[3].role='checklist';outline[5].role='image_story';}
 if(options.emptyCaptions)for(const slide of outline)slide.image_caption='';
 const plan={presentation_title:'OutDeck - prova de direção visual',slides_outline:outline,design_direction:{family,reason:'Identidade editorial adequada à proposta criativa.',typography:options.typography,color_hierarchy:{strategy:options.strategy??'balanced',reason:'Fundo dominante, destaque para mensagem principal e apoio para detalhes.'},complement:options.complement}};
 const context={
  'Planejador de Narrativa':[{json:plan}],
  'Preparar buscas Pexels':outline.map(s=>({json:{slide_index:s.slide_index,query:s.image_query}})),
  'Buscar imagens Pexels':outline.map(s=>({json:{photos:media.filter(m=>s.image_query===m.query).map(m=>m.photo)}})),
  'Juntar Pexels e roteiro':[{json:{pexels_candidates:media.map(m=>m.photo)}}],
  'Juntar patterns Cloudinary':[{json:{cloudinary_texture_candidates:[]}}],
  'Juntar SVGs':[{json:{svg_candidates:[]}}],
 };
 const run=(name,input)=>new Function('$input','$items','$',code[name])({first:()=>({json:input}),all:()=>[{json:input}]},name=>context[name]??[],name=>({first:()=>context[name]?.[0],item:context[name]?.[0]}))[0].json;
 const brief=run('Normalizar Briefing',{body:{jobId:crypto.randomUUID(),payload:{title:plan.presentation_title,prompt:'Estúdio criativo, fotografia e produtos. 3 Referências; 4 Cores. briefing → narrativa → composição → entrega',sourceMaterial:'3 Referências; 4 Cores.',slideCount:outline.length,themeConfig:{design_family:'auto',style_selection:'agent',brand_palette:palette}}}});
 context['Normalizar Briefing']=[{json:brief}];
 const contract=run('Preparar contrato de copy',{});
 const resolved=run('Resolver direção visual',plan);
 context['Resolver direção visual']=[{json:resolved}];
 let result=run('Compor slides - Regras editoriais OutDeck',{});
 result=run('Refinar canvas - Contraste e integridade',result);
 context['Refinar canvas - Contraste e integridade']=[{json:result}];
 result=run('Validar presentation_spec',result);
 result=run('Conferir canvas final',result);
 for(const slide of result.slides)for(const element of slide.elements)if(element.type==='image'&&element.pexels_photo_id){const item=media.find(m=>m.photo.id===element.pexels_photo_id);Object.assign(element,item.asset);delete element.pexels_photo_id;}
 return {result,brief:resolved,contract,payload:{job_id:brief.job_id,presentation_title:plan.presentation_title,theme_config:resolved.theme_config,slides:result.slides}};
}
module.exports={make};
