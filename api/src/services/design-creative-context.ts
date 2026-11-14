import type {DesignDocument} from '@outdeck/design-model';
import {googleFontFamilies} from './design-fonts.js';
import {visualRelevance} from './design-visual-anatomy.js';
import calibrationExamples from './design-calibration-examples.json';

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

export function buildCreativeContext(brief:string,document:DesignDocument,formats:Array<{width:number;height:number}>=[],references:Array<{id:string;revision?:number;title?:string;summary?:string;typography?:unknown;composition?:unknown;layout?:string}>=[]){
  const referenceLanguage=references.map(source=>[source.title,source.summary,JSON.stringify(source.typography),JSON.stringify(source.composition),source.layout].filter(Boolean).join(' ')).join(' ');
  const selected=principles.map((item,index)=>({item,index,score:visualRelevance(item.tags,{text:brief})*3+visualRelevance(item.tags,{text:referenceLanguage})})).sort((a,b)=>b.score-a.score||a.index-b.index).slice(0,2).map(({item})=>item);
  const families=[...new Set(selected.flatMap(item=>item.font_families))];
  const fonts=families.map(name=>googleFontFamilies.find(family=>family.family===name)).filter((family):family is typeof googleFontFamilies[number]=>!!family).map(family=>({family:family.family,category:family.category,variants:family.variants.slice(0,3).map(variant=>({variant_id:variant.id,font_id:`font:${variant.id}`,registered:Boolean(document.fonts[`font:${variant.id}`])}))}));
  const examples=calibrationExamples.filter(example=>selected.some(principle=>principle.id===example.principle)).slice(0,2);
  const compact=process.env.DESIGN_AI_COMPACT_CONTEXT==='1';
  // Keep the art direction, measured type hierarchy and server-side fragment
  // IDs. Long vector paths stay on the server rather than in every AI request.
  const contextExamples=compact?examples.map(({scene,...example})=>({...example,
    visual_thesis:scene.direction.concept,
    typography:scene.direction.typography,
    canvases:scene.artboards.map(board=>({width:board.width,height:board.height,
      type_hierarchy:board.nodes.filter(node=>node.kind==='text').slice(0,4).map(node=>({id:node.id,box:node.box,...('size' in node?{size:node.size}:{}),...('font_id' in node?{font_id:node.font_id}:{})})),
    })),
  })):examples;
  return {
    version:1,mode:'art_directed_free_scene',formats,
    reference_sources:references.map(({id,revision,title})=>({id,revision,title})),
    principles:selected.map(({tags,font_families,...item})=>item),
    calibration_examples_mode:compact?'summaries':'complete',
    calibration_examples:contextExamples,
    native_fragments:examples.flatMap(example=>example.scene.artboards[0].nodes.filter(node=>!('parent' in node)&&['group','path'].includes(node.kind)).map(node=>({example_id:example.id,node_id:node.id,kind:node.kind,source:example.authorship,description:node.id==='pencil'?'Lápis completo em vetores nativos: corpo facetado, madeira, grafite, aro, borracha, luz e sombra. Apropriado a desenhar, pensar, escrever e dar forma a ideias.':node.id==='open-box'?'Caixa aberta em traço nativo; combine com um gesto que mostre sair ou ultrapassar limites.':'Seta diagonal de escape em traço nativo; expressa sair de limites ou dar direção a uma ideia.'}))),
    font_options:fonts,
    production_capabilities:{background_removal:Boolean(process.env.DESIGN_IMAGE_WORKER_URL||process.env.DESIGN_IMAGE_PYTHON),segmentation_model:'birefnet-general-lite',native_masks:['alpha','luminance','invert'],text_conversion:['native_glyph_paths','transparent_png','restore_editable_text'],compositing:['layer_order','opacity','blend_modes','source_and_backdrop_blend_if']},
    resource_policy:{fonts:'Declare real catalog variants. Family count is not a substitute for typographic direction.',vectors:'Use original native paths or safe self-contained SVG resources. Complex photo composites remain separated native image/text/mask layers.',images:'Search Pexels, select actual returned IDs. resources.images can import and remove_background before approval; use_image can prepare a real asset first and return dimensions/foreground bounds. Original inspiration images require explicit placement authorization.',effects:'Group masks can use live text, paths, shapes or images as alpha/luminance silhouettes. text_rendering converts actual font glyphs into paths or transparent PNG. Blend modes and Blend If use the real compositor; image generation is not a tool.'},
    planning:['Choose one visual thesis tied to the purpose, not an unrelated decoration.','Choose the dominant medium: typography, photography, illustration or data. For photos, search_images first; then declare resources.images:[{id,source:"pexels",source_id:"actual returned photo ID"}] and use asset_ref:id in the scene. The server imports once and caches the asset for approval.','Design hierarchy, reading order, scale relationships, negative space and intentional overlaps for each format.','In each artboard.intent, identify focal_nodes and reading_order by actual local node IDs; declare overlaps and bleed only where deliberate.','Use reference_adaptations to connect an actual reference ID, its principle and the objects that implement it. Interpret and combine; do not reproduce source text or force an unsuitable style.','Preview checks find technical problems, not artistic approval. Fix clipping, missing resources and accidental text collisions before claiming completion.'],
    creative_standard:{goal:'An authored visual idea that makes this particular message memorable, with the compositional control and finish of the supplied references.',decisions:['Define what the audience should understand or feel, then choose a visual event that expresses it.','Select photographic subject, gesture, light and crop for the concept. A portrait from a reference is not the default subject of another project.','Give type a deliberate voice, mass and relationship with image. Use surprise with legibility and control.','Make a coherent system whose pages have different narrative roles and visual rhythms.','Remove arbitrary decoration and generic filler. Every material and detail should strengthen the central idea.'],review_questions:['Is the concept visible without reading its explanation?','Is the image specific to the subject and integrated with type?','Does the dominant visual relationship actually happen in the rendered piece?','Do scale, spacing, crop, alignment, color and edges look intentional at delivery size?','Could this exact composition be reused for an unrelated topic without meaningful changes? If yes, revisit its authorship.'],acceptance:'Evaluate the rendered composition against the references. Geometry checks and available techniques do not confer artistic acceptance.'},
    quality_target:'An original, context-specific composition with a decisive visual idea, strong art direction and refined typography, imagery and detail. Interpret the reference principles; develop the language for the present message. Quiet/classic and expressive/experimental are both valid when intentional. No obligatory effect, grid, palette, object count or copied page.',
  };
}
