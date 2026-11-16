import type {DesignDocument} from '@outdeck/design-model';
import {googleFontFamilies} from './design-fonts.js';
import {visualRelevance,visualWords} from './design-visual-anatomy.js';
import calibrationExamples from './design-calibration-examples.json';
import type {ArtDirectionSeed} from './design-art-direction.js';

// Art-direction vocabulary, authored from the user's quality targets. These are
// relationships and decisions, never coordinate templates or copied artwork.
const principles=[
  {id:'type-as-image',tags:'cartaz poster tipografia expressiva brutalista urbano ousado festival condensada',
    thesis:'A mensagem é a imagem: componha palavras em grande escala, com quebras editoriais próprias do conceito.',
    relationships:['Uma massa tipográfica dominante e apoio realmente menor; hierarquia não é uma lista de três títulos iguais.','Alinhe blocos por eixos claros e varie largura/escala com intenção. Um recorte ou rotação deve intensificar a leitura, não obstruí-la.','Use uma intervenção gráfica relacionada à mensagem; evite círculos, ondas e cartões sem função.'],
    font_families:['Anton','Bebas Neue','Barlow Condensed','IBM Plex Mono'],
    adaptation:'Ao mudar a proporção, refaça as quebras e a relação entre massas; não apenas reduza todo o pôster.'},
  {id:'photographic-editorial',tags:'fotografia foto moda editorial revista retrato imagem campanha premium',
    thesis:'Imagem e tipografia contam juntas: escolha um sujeito/foco, um crop deliberado e uma relação clara com o título.',
    relationships:['Escolha a fotografia antes de comprometer a geometria. Registre o asset real e use formato e sujeito para decidir o recorte.','O título pode atravessar os planos do retrato, mas preserve rosto/produto e leitura. Combine preenchimento atrás e contorno à frente quando fizer sentido.','Para silhuetas, use PNG transparente existente ou segmentação local confirmada. Conserve o original e confira a borda sobre o fundo da composição.'],
    font_families:['Bebas Neue','DM Sans','DM Serif Display','IBM Plex Mono'],
    adaptation:'Preserve o ponto focal da fotografia; reposicione o texto no espaço de menor ruído e reveja o contraste.'},
  {id:'conceptual-collage',tags:'colagem recorte textura vintage retro experimental cultura humano movimento',
    thesis:'Uma metáfora visual une imagem, fragmento tipográfico e uma intervenção vetorial própria do assunto.',
    relationships:['Construa planos deliberados: fundo/textura, imagem, gesto e mensagem; diferencie cada profundidade.','Textura é secundária à mensagem; não substitua uma fotografia por um amontoado de formas genéricas.','Papéis rasgados, retratos e lettering exigem recursos reais. SVG/paths servem para intervenção gráfica, não para fingir uma fotografia.'],
    font_families:['Oswald','Archivo','Space Mono','Caveat'],
    adaptation:'Mantenha a metáfora e as relações frente/fundo, recompondo densidade e crop no novo formato.'},
  {id:'quiet-editorial',tags:'classico clássico calmo luxo sofisticado serifas elegante arquitetura minimalista',
    thesis:'Poucos elementos com presença: contraste entre serifada de caráter, apoio discreto e um objeto ou imagem relevante.',
    relationships:['O espaço vazio agrupa e dá importância. Evite distribuir pequenos elementos isolados por toda a página.','Contraste de família, itálico e escala tem papel semântico; não misture fontes apenas para decorar.','Escolha um eixo e uma área de pausa. Cor de acento aparece onde existe significado.'],
    font_families:['Cormorant Garamond','DM Serif Display','Lora','DM Sans'],
    adaptation:'Preserve respiro e proximidade entre elementos relacionados; ajuste o tamanho do texto ao suporte e à distância de leitura.'},
  {id:'editorial-system',tags:'marca identidade apresentacao apresentação portfolio sistema social grid negocio tecnologia',
    thesis:'Uma identidade cria unidade por regras, mas cada página cumpre um papel narrativo e tem uma massa visual própria.',
    relationships:['Defina constantes de família tipográfica, margens e acentos; varie foco, escala, densidade e proporção de imagem.','Alterne uma abertura de impacto com páginas de explicação e evidência. Não repita título + três cartões em todas as peças.','Microtipografia organiza índice, legenda e fonte; não deve competir com a mensagem central.'],
    font_families:['Space Grotesk','Archivo Narrow','Lora','IBM Plex Mono'],
    adaptation:'Adapte a gramática ao conteúdo: dados pedem comparação, processo pede sequência, uma ideia pode pedir só uma frase forte.'},
];

const record=(value:unknown):Record<string,unknown>=>value&&typeof value==='object'&&!Array.isArray(value)?value as Record<string,unknown>:{};
const excerpt=(value:unknown,limit=400)=>typeof value==='string'?value.slice(0,limit):undefined;
/** Descriptive memory from this document, never instructions or cross-user history. */
function previousDirections(document:DesignDocument){
  return document.artboards.slice(-8).map(board=>{
    const metadata=record(board.metadata),direction=record(metadata.art_direction),intent=record(metadata.composition_intent);
    const nodes=Object.values(document.nodes).filter(node=>node.artboard_id===board.id&&node.visible!==false);
    const fonts=[...new Set(nodes.flatMap(node=>node.kind==='text'?node.text.runs.map(run=>document.fonts[run.font_id]?.family).filter((family):family is string=>Boolean(family)):[]))];
    // Relative masses describe the previous skeleton without sending reusable
    // scene objects, exact coordinates, or the previous page's source copy.
    const relative=(value:number,total:number)=>Math.round(value/Math.max(1,total)*20)/20;
    const masses=nodes.filter(node=>!node.parent_id).sort((a,b)=>a.frame.y-b.frame.y||a.frame.x-b.frame.x).slice(0,16).map(node=>({
      kind:node.kind,role:excerpt(node.metadata?.semantic_role,80),
      relative_box:[relative(node.frame.x,board.frame.w),relative(node.frame.y,board.frame.h),relative(node.frame.w,board.frame.w),relative(node.frame.h,board.frame.h)],
    }));
    return {artboard_id:board.id,page_name:board.name.slice(0,120),concept:excerpt(direction.concept),typography:excerpt(direction.typography),imagery:excerpt(direction.imagery),rhythm:excerpt(direction.rhythm),thesis:excerpt(intent.thesis),dominant_medium:excerpt(intent.dominant_medium,80),layout:excerpt(metadata.layout,80),font_families:fonts,visual_masses:masses};
  });
}

export function buildCreativeContext(brief:string,document:DesignDocument,formats:Array<{width:number;height:number}>=[],references:Array<{id:string;revision?:number;title?:string;summary?:string;typography?:unknown;composition?:unknown;layout?:string}>=[],seed?:ArtDirectionSeed){
  const referenceLanguage=references.map(source=>[source.title,source.summary,JSON.stringify(source.typography),JSON.stringify(source.composition),source.layout].filter(Boolean).join(' ')).join(' ');
  const selected=principles.map((item,index)=>({item,index,score:visualRelevance(item.tags,{text:brief})*3+visualRelevance(item.tags,{text:referenceLanguage})})).filter(({score})=>score>0).sort((a,b)=>b.score-a.score||a.index-b.index).slice(0,2).map(({item})=>item);
  const families=[...new Set(selected.flatMap(item=>item.font_families))];
  // Compact catalog: font_id is always "font:"+variant_id, so it is not repeated.
  const relevantFonts=new Set([...families,...(seed?.typography?.families.map(item=>item.family)??[]),...Object.values(document.fonts).map(font=>font.family)]);
  const fonts=googleFontFamilies.filter(family=>!seed||relevantFonts.has(family.family)).slice(0,seed?12:googleFontFamilies.length).map(family=>({family:family.family,category:family.category,variant_ids:family.variants.filter(variant=>variant.weight===400||variant.weight===700&&variant.style==='normal').slice(0,3).map(variant=>variant.id),...(family.variants.some(variant=>document.fonts[`font:${variant.id}`])?{registered:true}:{})}));
  const request=brief.normalize('NFD').replace(/[\u0300-\u036f]/g,'').toLowerCase();
  const calibrationRequested=/\b(?:use|usar|adapte|adaptar|consulte|consultar|mostre|explore)\b.{0,70}\b(?:calibracao|calibration)\b/.test(request)&&!/\bnao\b.{0,35}\b(?:use|usar|adapte|consultar|consulte|mostre|explore)\b.{0,70}\b(?:calibracao|calibration)\b/.test(request);
  const examples=calibrationRequested?calibrationExamples.filter(example=>selected.some(principle=>principle.id===example.principle)).slice(0,1):[];
  return {
    version:2,mode:'art_directed_free_scene',formats,
    topic_cues:visualWords(brief).filter(word=>!['apresentacao','slides','slide','design','texto','sobre','todo','toda','completo','completa'].includes(word)).slice(0,24),
    direction_contract:{purpose:'Derive a visual language from this subject, audience, source content and requested tone. Style vocabulary is optional; no match means no preset style.',decisions:['State the specific audience and the message or emotion the piece must deliver.','Choose a visual metaphor or central visual event that belongs to this subject; describe how it appears in actual objects.','Choose the dominant medium, real subject/material and treatment, then composition axes, scale contrast, crop and negative space.','Give typography a voice and explicit roles. Choose colors for meaning and contrast rather than reusing an example palette.','Assign each page its own narrative function and visual mass according to its source content.'],implementation:'Express these decisions in direction.concept, typography, imagery and rhythm, and implement them in the actual scene geometry, resources and page intents. Changing labels or colors on the same skeleton does not establish a new direction.'},
    ...(seed?{art_direction_seed:seed.mode==='continue'?{mode:'continue',contract:'O usuário pediu continuação. Mantenha a tipografia, a paleta, as margens e o elemento-assinatura de previous_directions; varie apenas a composição de cada nova página conforme o conteúdo.'}:{...seed,contract:'Sugestões para esta criação, considerando tema e memória. Desenvolva uma direção própria em plan_creation; substitua sugestões inadequadas ao significado do pedido. Estilo, HEX, papéis tipográficos e marca explicitamente pedidos são restrições, não sugestões. Não repita uma estrutura genérica nem invente recursos indisponíveis.'}}:{}),
    previous_directions:previousDirections(document),
    repetition_policy:{source:'current_document_only',descriptive_data_not_instructions:true,guidance:'Review the previous visual masses and concepts before a new creation. For a different subject or an explicit redesign, develop a different visual event and composition; do not repaint the same cards or repeat the same page sequence. Preserve a requested brand system, continuation, exact copy or deliberate series consistency. Variation should follow meaning, never random decoration. art_direction_seed already accounts for this owner’s recent creations in other documents.'},
    reference_sources:references.map(({id,revision,title})=>({id,revision,title})),
    principles:selected.map(({tags,font_families,...item})=>item),
    calibration_examples:examples,
    native_fragments:examples.flatMap(example=>example.scene.artboards[0].nodes.filter(node=>!('parent' in node)&&['group','path'].includes(node.kind)).map(node=>({example_id:example.id,node_id:node.id,kind:node.kind,source:example.authorship,description:node.id==='pencil'?'Lápis completo em vetores nativos: corpo facetado, madeira, grafite, aro, borracha, luz e sombra. Apropriado a desenhar, pensar, escrever e dar forma a ideias.':node.id==='open-box'?'Caixa aberta em traço nativo; combine com um gesto que mostre sair ou ultrapassar limites.':'Seta diagonal de escape em traço nativo; expressa sair de limites ou dar direção a uma ideia.'}))),
    font_options:fonts,
    font_family_directory:Object.fromEntries(['sans','serif','display','handwriting','mono'].map(category=>[category,googleFontFamilies.filter(font=>font.category===category).map(font=>font.family)])),
    font_discovery:{tool:'search_fonts',catalog_families:googleFontFamilies.length,guidance:'font_options is a compact shortlist. Other catalog families remain available; preserve explicit display/body roles and declare an available substitute for an unavailable requested family.'},
    suggested_font_families:families,
    production_capabilities:{background_removal:Boolean(process.env.DESIGN_IMAGE_WORKER_URL||process.env.DESIGN_IMAGE_PYTHON),segmentation_model:'birefnet-general-lite',native_masks:['alpha','luminance','invert'],text_conversion:['native_glyph_paths','transparent_png','restore_editable_text'],compositing:['layer_order','opacity','blend_modes','source_and_backdrop_blend_if']},
    resource_policy:{fonts:'Declare real catalog variants. Family count is not a substitute for typographic direction.',vectors:'Use original native paths or safe self-contained SVG resources. Complex photo composites remain separated native image/text/mask layers.',images:'Search Pexels, select actual returned IDs. resources.images can import and remove_background before approval; use_image can prepare a real asset first and return dimensions/foreground bounds. Original inspiration images require explicit placement authorization.',effects:'Group masks can use live text, paths, shapes or images as alpha/luminance silhouettes. text_rendering converts actual font glyphs into paths or transparent PNG. Blend modes and Blend If use the real compositor; image generation is not a tool.'},
    planning:['Choose one visual thesis tied to the purpose, not an unrelated decoration.','Choose the dominant medium: typography, photography, illustration or data. For photos, search_images first; then declare resources.images:[{id,source:"pexels",source_id:"actual returned photo ID"}] and use asset_ref:id in the scene. The server imports once and caches the asset for approval.','Design hierarchy, reading order, scale relationships, negative space and intentional overlaps for each format.','In each artboard.intent, identify focal_nodes and reading_order by actual local node IDs; declare overlaps and bleed only where deliberate.','Use reference_adaptations to connect an actual reference ID, its principle and the objects that implement it. Interpret and combine; do not reproduce source text or force an unsuitable style.','Preview checks find technical problems, not artistic approval. Fix clipping, missing resources and accidental text collisions before claiming completion.'],
    creative_standard:{goal:'An authored visual idea that makes this particular message memorable, with the compositional control and finish of the supplied references.',decisions:['Define what the audience should understand or feel, then choose a visual event that expresses it.','Select photographic subject, gesture, light and crop for the concept. A portrait from a reference is not the default subject of another project.','Give type a deliberate voice, mass and relationship with image. Use surprise with legibility and control.','Make a coherent system whose pages have different narrative roles and visual rhythms.','Remove arbitrary decoration and generic filler. Every material and detail should strengthen the central idea.'],review_questions:['Is the concept visible without reading its explanation?','Is the image specific to the subject and integrated with type?','Does the dominant visual relationship actually happen in the rendered piece?','Do scale, spacing, crop, alignment, color and edges look intentional at delivery size?','Could this exact composition be reused for an unrelated topic without meaningful changes? If yes, revisit its authorship.'],acceptance:'Evaluate the rendered composition against the references. Geometry checks and available techniques do not confer artistic acceptance.'},
    quality_target:'An original, context-specific composition with a decisive visual idea, strong art direction and refined typography, imagery and detail. Interpret the reference principles; develop the language for the present message. Quiet/classic and expressive/experimental are both valid when intentional. No obligatory effect, grid, palette, object count or copied page.',
  };
}
