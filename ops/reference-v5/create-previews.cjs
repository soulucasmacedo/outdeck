const fs=require('node:fs'),path=require('node:path'),crypto=require('node:crypto');
const workflow=JSON.parse(fs.readFileSync(path.join(__dirname,'private/workflow-v5.json'),'utf8'))[0];
const families=require('./families.json'),media=require('./private/preview-media.json');
const paletteCode=fs.readFileSync(path.join(__dirname,'palette.js'),'utf8');
const paletteFns=new Function(paletteCode+';return {applyPalette,resolvePalette}')();
const content=[
  ['cover','Conteúdo com direção e personalidade','Um estúdio criativo conecta estratégia, fotografia e narrativa para apresentar ideias com clareza e uma identidade visual consistente.',['Organizar a mensagem antes de compor cada página.','Usar fotografia como parte da história visual.'],['Estratégia','Fotografia'],'portrait'],
  ['editorial_split','Uma ideia merece uma boa história','A proposta começa pelo que precisa ser comunicado. Texto, fotografia e composição recebem funções claras para conduzir a leitura sem disputar a atenção.',['Definir uma mensagem central para orientar a apresentação.','Escolher imagens que tenham relação com o assunto.','Manter espaço para a leitura e para o olhar.'],['Mensagem','Imagem','Respiro'],'portrait'],
  ['process','Da intenção à entrega final','O processo organiza quatro etapas para transformar o conteúdo em uma apresentação. Cada passagem tem uma função, com revisão antes da entrega dos arquivos.',['Reunir o objetivo, o público e o material de referência.','Organizar a narrativa e redigir o conteúdo das páginas.','Compor os módulos e conferir texto, imagens e contraste.','Revisar a apresentação antes de exportar os arquivos.'],['Briefing','Narrativa','Composição','Entrega'],''],
  ['comparison','Dois caminhos para dar destaque','A escolha de composição acompanha o tipo de conteúdo. Uma página fotográfica valoriza o assunto visual; uma página tipográfica concentra a atenção na mensagem escrita.',['Fotografia ampla estabelece contexto e aproxima o leitor do assunto.','Tipografia expressiva organiza a mensagem e marca a mudança de seção.'],['Fotografia','Tipografia'],''],
  ['evidence','Três referências, quatro cores','Esta coleção reúne três novas linguagens de composição. A paleta usa quatro funções para adaptar todos os modelos à identidade escolhida pelo usuário.',['Cada linguagem preserva uma gramática visual coerente.','As cores acompanham títulos, cartões, painéis e detalhes.'],['Linguagem','Paleta'],''],
  ['mosaic','Fotografias que sustentam a narrativa','A seleção combina retratos, bastidores e detalhes de produtos como exemplos visuais de um portfólio criativo. As imagens são ilustrativas e fornecidas pelo Pexels.',['Retratos ajudam a construir presença e identidade visual.','Detalhes mostram materiais, textura e contexto de uso.'],['Presença','Detalhe'],'product'],
  ['manifesto','Clareza também pode ter personalidade','Uma apresentação pode ser expressiva e fácil de ler. O ritmo nasce do equilíbrio entre hierarquia tipográfica, fotografia pertinente e espaço para a mensagem.',['Uma ideia central por página mantém a narrativa organizada.','O contraste guia a leitura sem apagar a identidade.'],['Foco','Contraste'],''],
  ['closing','Sua próxima ideia ganha forma','Defina o briefing, escolha suas cores e revise a entrega. O OutDeck organiza a narrativa e aplica uma composição coerente ao conteúdo.',['Escolher a paleta que representa o projeto.','Revisar a apresentação antes de compartilhar os arquivos.'],['Paleta','Revisão'],'portrait'],
];
const palettes={brutal_editorial:{background:'FFF2CC',ink:'181816',primary:'D3342A',secondary:'C9B98F'},creator_portfolio:{background:'EDDAA5',ink:'20232D',primary:'5E688D',secondary:'C8AD68'},rounded_brand:{background:'FFF1AE',ink:'26231F',primary:'D4B74D',secondary:'DCC780'}};
const folder=path.join(__dirname,'preview-artifacts');fs.mkdirSync(folder,{recursive:true});
const runs=[];
const make=(family,palette,save=true,options={})=>{
  const selectedMedia=options.withMedia===false?[]:media;
  const outline=content.map(([role,title,body,points,labels,subject],i)=>({slide_index:i,role,title_suggestion:title,section_label:['Apresentação','Direção','Processo','Linguagens','Recursos','Portfólio','Manifesto','Próximo passo'][i],purpose:'Metadado interno — não imprimir',body_copy:body,key_points:points,point_labels:labels,image_query:subject==='portrait'?'woman natural portrait':subject==='product'?'ceramic skincare product':'',image_subject:subject,image_caption:'Imagem ilustrativa fornecida pelo Pexels.',speaker_notes:'Amostra de composição do OutDeck. Fotografias de stock não representam equipe ou clientes reais.',sequence_basis:role==='process'?'briefing → narrativa → composição → entrega':'',metrics:role==='evidence'?[{value:'3',label:'Referências',source_excerpt:'3 Referências'},{value:'4',label:'Cores',source_excerpt:'4 Cores'}]:[]}));
  const brief={job_id:crypto.randomUUID(),slide_count:outline.length,language:'pt-BR',prompt:'Estúdio criativo, fotografia e produtos. 3 Referências; 4 Cores. briefing → narrativa → composição → entrega',source_material:'3 Referências; 4 Cores.',design_family:family,brand_palette:palette,reference_family:paletteFns.applyPalette(families[family],palette),theme_config:{design_family:family,brand_palette:palette,font_display:families[family].display,font_header:families[family].body,font_body:families[family].body,background_color:palette.background,primary_color:palette.primary,secondary_color:palette.secondary,accent_color:palette.primary,aspect_ratio:'16:9'},assets:[],design_direction:{family,reason:'Amostra de referência solicitada',selected_by:'preview'}};
  const context={'Normalizar Briefing':[{json:brief}],'Resolver direção visual':[{json:brief}],'Planejador de Narrativa':[{json:{presentation_title:'OutDeck — '+families[family].name,slides_outline:outline}}],
    'Preparar buscas Pexels':outline.map(s=>({json:{slide_index:s.slide_index,query:s.image_query}})),
    'Buscar imagens Pexels':outline.map(s=>({json:{photos:selectedMedia.filter(m=>s.image_query===m.query).map(m=>m.photo)}})),
    'Juntar Pexels e roteiro':[{json:{pexels_candidates:selectedMedia.map(m=>m.photo)}}],'Juntar patterns Cloudinary':[{json:{cloudinary_texture_candidates:[]}}],'Juntar SVGs':[{json:{svg_candidates:[]}}]};
  const run=(name,input)=>new Function('$input','$items','$',(options.workflow??workflow).nodes.find(n=>n.name===name).parameters.jsCode)({first:()=>({json:input}),all:()=>[{json:input}]},name=>context[name]??[],name=>({first:()=>context[name]?.[0],item:context[name]?.[0]}))[0].json;
  let result=run('Compor slides - Regras editoriais OutDeck',{});result=run('Refinar canvas - Contraste e integridade',result);context['Refinar canvas - Contraste e integridade']=[{json:result}];
  result=run('Validar presentation_spec',result);result=run('Conferir canvas final',result);
  for(const slide of result.slides)for(const e of slide.elements)if(e.type==='image'&&e.pexels_photo_id){const m=selectedMedia.find(m=>m.photo.id===e.pexels_photo_id);Object.assign(e,m.asset);delete e.pexels_photo_id;}
  const payload={job_id:brief.job_id,presentation_title:'OutDeck — '+families[family].name,theme_config:brief.theme_config,slides:result.slides};
  if(save){fs.writeFileSync(path.join(folder,family+'.json'),JSON.stringify(payload));
  fs.writeFileSync(path.join(folder,family+'-audit.json'),JSON.stringify(result.design_audit,null,2));}
  runs.push({family,job_id:brief.job_id,slides:result.slides.length,photos:result.design_audit.photos.length,adjusted_contrast:result.design_audit.canvas.adjusted_contrast});
  return result;
};
module.exports={make,content};
if(require.main===module){
for(const [family,palette]of Object.entries(palettes))make(family,palette);
fs.writeFileSync(path.join(folder,'index.json'),JSON.stringify(runs,null,2));
console.log(JSON.stringify(runs));
}
