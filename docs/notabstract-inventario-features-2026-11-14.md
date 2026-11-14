# NotAbstract: inventário de features e como portar para o OutDeck

Data: 14/11/2026. Fonte: `C:\DEV\OutDeck\notabstract` (React + Konva + Zustand, servidor Express/node-canvas, PocketBase). Leitura completa do código, sem executar IA nem acessar a rede. Os caminhos abaixo são relativos a `notabstract/client/src/`, salvo indicação. As referências `arquivo:linha` permitem conferir cada afirmação.

Complementa o [diagnóstico anterior](./diagnostico-outdeck-notabstract-2026-11-14.md), que tratou de texturas, camadas, snapping e vetores.

## Como ler este documento

Cada feature tem quatro partes:
- **O que o usuário vê.**
- **Como funciona:** modelo de dados e algoritmo.
- **Estado no NotAbstract:** vivo, parcial, quebrado ou morto.
- **Como portar:** o que muda no contrato `outdeck.design/1`, no core Rust, no renderer e nos exporters.

Os achados marcados com ✔ foram conferidos à mão no código durante a consolidação.

## Resumo

O NotAbstract tem **ideias de produto excelentes e implementações frágeis**. O padrão se repete em todas as áreas:

- **Três implementações divergentes da mesma coisa.**
  - O render existe em três lugares: viewport, `renderUtils` (export) e servidor.
  - A matemática de imagem também: preview WebGL, worker CPU e um `processImage` morto.
  - Há três motores de layout de texto.
  - Por isso, o que aparece na tela raramente é o que é exportado.
- **Um histórico frágil.** É um `structuredClone(pages)` com 30 entradas e `saveHistory()` manual antes de cada mutação (`store/useEditorStore.ts:1493-1566`). Disso vêm dezenas de bugs:
  - ações sem undo;
  - primeiro Ctrl+Z sem efeito;
  - um arrasto de cor que apaga o histórico útil.

  O core transacional do OutDeck, com receipts, elimina essa classe de bug por construção.
- **Cerca de 45 módulos mortos** (sem importador) e campos de modelo que nenhum renderer lê.

Por isso a regra de porte é **levar a ideia, a UX e os casos de teste, nunca o código**. O OutDeck já resolve, por arquitetura, os maiores problemas do NotAbstract: renderer único em Rust, exporters vetoriais, frames relativos ao pai e transações com undo.

### Prioridades consolidadas

| # | O que portar | Por quê | Esforço |
|---|---|---|---|
| 1 | **Constraints + Magic Resize** como operação determinística no core, incluindo "duplicar em outro formato" | Feature de maior valor de produto (multiformato) e a mais pedida ao agente ("gere Story, Feed e Banner") | Médio |
| 2 | **Ajustes de imagem paramétricos ("Camera Raw")** com matemática nova e idêntica em CPU, GPU e export | O recurso de imagem de maior valor; no NotAbstract nunca chegou ao export | Alto |
| 3 | **Auto Layout (stack)** síncrono, dentro da transação | Algoritmo simples e já validado; permite ao agente compor sem coordenadas absolutas | Médio |
| 4 | **Texto:** caixa auto-largura/auto-altura/fixa, escala tipográfica no resize, B/I/U/S por trecho, estilos de texto | Núcleo da edição de texto; o OutDeck já tem runs, falta a semântica | Médio |
| 5 | **Robustez de salvamento e posse de teclado** (specs e testes do NotAbstract) | A parte mais madura e testada do NotAbstract | Baixo-médio |
| 6 | **Componentes/instâncias (Smart Object)** desenhados do zero | Alto valor, mas no NotAbstract é só protótipo | Alto |
| 7 | **Curvas com LUT, crop/pan real, remoção de fundo como asset derivado** | Ganhos visíveis com risco controlado | Médio |
| 8 | **Pequenos ganhos de canvas** (Alt+clique em ciclo, medições com Alt, snaps de rotação, QR vetorial, geradores de polígono/estrela, picker de cor com conta-gotas) | Baratos e muito perceptíveis | Baixo |

---

## 1. Imagem e efeitos ("Camera Raw")

### 1.1 Editor "Camera Raw" (`components/Editor/AdvancedImageEditor.tsx`)

**O que o usuário vê.** Botão "Editar Imagem" na barra flutuante abre um overlay em tela cheia, "Editor de Imagem Pro" (`FloatingToolbarV2.tsx:676-690`). Os sliders vêm em três grupos:
- **Luz:** Exposição (−5…+5 EV), Contraste, Realces, Sombras, Brancos, Pretos.
- **Cor:** Temperatura, Colorir (tint), Vibração, Saturação.
- **Presença:** Claridade.

Duplo clique zera o slider. "Comparar (Segure)" mostra o original enquanto o botão está pressionado. Há ainda "Resetar ajustes" e "Aplicar", que gera uma única entrada de histórico (`:96-109, 138, 150, 231-239`). O selo "Smart Object" no topo é só decorativo (`:166`).

**Como funciona.**
- **Paramétrico.** Os ajustes ficam em `element.advancedAdjustments` (`types/editor.ts:565-689`, padrões em `:694-800`), com `exposure` em EV e os demais de −100 a 100. O `imageUrl` original nunca é alterado.
- **Preview** em WebGL (`services/webglFilters.ts:84-176`), com debounce de 100 ms. Cria um contexto WebGL novo a cada mudança e nunca libera nenhum.
- **Resultado aplicado** num worker de CPU (`workers/imageWorker.ts:38-89`, `utils/imageFiltersCore.ts:179-271`), na resolução natural da imagem. A ordem é: separação de frequência → dehaze → ajustes principais (ProAdjust) → HSL por cor → efeitos de filme (grão, halation, aberração).
- **Fórmula aplicada na CPU, em ordem:**
  1. **Exposição:** `rgb·2^EV`, depois Reinhard estendido (branco = 2).
  2. **Balanço de branco:** aditivo (±0,10 / ±0,05).
  3. **Contraste:** `(rgb−0,5)·(1+0,3c)+0,5`, depois um smoothstep `x²(3−2x)` aplicado **sempre**.
  4. **Realces e sombras:** potência com máscara linear de luminância.
  5. **Brancos e pretos:** aditivos.
  6. **Vibração:** protege tons de pele (gaussiana em torno do matiz de 29°).
  7. **Saturação:** multiplicativa.
  8. **Claridade:** só contraste de meios-tons, sem vizinhança.

**Estado: parcial e com bugs graves.**
- ✔ **Mesmo com tudo zerado, a imagem escurece.** O Reinhard e o smoothstep rodam sempre: o branco 1,0 vira 0,625 e depois 0,684, ou seja, 255 vira 174 (conferido à mão em `imageFiltersCore.ts:199-219`). Como o editor grava o objeto completo, basta tocar em qualquer slider para escurecer a imagem inteira.
- **Preview e resultado usam constantes diferentes:** temperatura, contraste, máscaras com smoothstep contra lineares, claridade com vizinhança contra sem vizinhança (`webglFilters.ts:100-173`).
- **O slider de saturação do preview está quebrado:** no zero a saturação sai ×2 e o slider quase não responde (`AdvancedImageEditor.tsx:65-69` + `webglFilters.ts:154`).
- **Nada disso chega ao export.** Nem o export local (PNG/JPG/PDF), nem o servidor, nem as miniaturas leem `advancedAdjustments` (`utils/renderUtils.ts:235-290`, `server/src/renderer.ts:384-438`).
- **Há um provável loop de render** quando a imagem tem ajustes e Blend If juntos (`CanvasImage.tsx:245, 266-283`).
- **Testes:** o commit e o histórico são testados (`audit-regressions/a03Commit.audit.test.tsx:126-200`). A matemática não tem nenhum teste.

**Como portar.**
- **Novo efeito** `color_adjust { exposure_ev, contrast, highlights, shadows, whites, blacks, temperature, tint, vibrance, saturation }`, com valores normalizados (−1…1, exceto EV) e **identidade garantida no zero**. No início, restrito a `kind: image`.
- **Reespecificar a matemática:**
  - sRGB → linear para exposição e balanço de branco;
  - máscaras contínuas;
  - clamps e arredondamento definidos.
- **Implementação:** uma referência em Rust (CPU/WASM) espelhada em WGSL com as mesmas constantes, mais testes de pixels de referência CPU×GPU com tolerância de ±1.
- **Export:**
  - **SVG:** a parte linear vira `feColorMatrix`/`feComponentTransfer`, como o `treatment: grayscale` já faz em `design-renderer/src/svg.rs`.
  - **PDF/PPTX e partes não lineares:** a imagem processada vira um **asset derivado**, com cache pelo hash dos parâmetros.
- **Levar a UX:** lista de sliders, segurar para comparar, duplo clique para zerar e uma única transação ao aplicar.
- **Risco:** paridade em `pow`, `exp` e conversões HSL. Por isso as constantes ficam numa única fonte.

### 1.2 Curva de tons (`components/Editor/ToneCurve.tsx`)
- **UI:**
  - SVG de 200 px; clicar adiciona um ponto, arrastar move (as pontas ficam fixas) e duplo clique remove;
  - canais RGB/R/G/B e histograma opcional.
- **Como funciona:** o desenho é Catmull-Rom parametrizado por índice. A aplicação existia só no `processImage` morto, com interpolação linear (`services/imageProcessingService.ts:112-128`). Desenho e resultado divergem.
- **Estado:** morto. O componente não é importado e o worker não aplica a curva.
- **Portar (vale muito):**
  - `curves { rgb, r, g, b: [[x,y],…] }` em 0–1, com interpolação monotônica (Fritsch–Carlson);
  - uma **LUT de 256/1024 entradas compartilhada** por CPU, GPU e SVG (`feComponentTransfer type="table"`).

  Paridade fácil e risco baixo.

### 1.3 HSL por cor (8 faixas)
- **Modelo:** `advancedAdjustments.hsl.{red…magenta}.{hue,saturation,luminance}` (`types/editor.ts:606-616`).
- **Como funciona:** cada pixel cai numa faixa de matiz **rígida** (`imageFiltersCore.ts:51-60, 104-130`) e recebe somas aditivas. A transição entre faixas cria degraus visíveis (banding).
- **Estado:** implementado no worker, mas **sem nenhuma UI**. Só é alcançável editando os dados.
- **Portar:** efeito `hsl_bands` com pesos suaves por proximidade de matiz e saturação/luminância multiplicativas. Não existe equivalente em SVG, então exige asset derivado.

### 1.4 Efeitos de filme, dehaze, separação de frequência, vinheta e presets
- **Grão** (`imageFiltersCore.ts:280-284, 342-353`):
  - ruído `fract(sin(...)·43758)` modulado por luminância;
  - não é determinístico entre CPU e GPU;
  - ignora `size` e `roughness`.
- **Halation e aberração cromática:** aproximações simples, sem blur (`:300-340`).
- **Dehaze** (`:132-147`):
  - "dark channel" por pixel, sem janela;
  - valores negativos não fazem nada;
  - na prática é um contraste.
- **Separação de frequência** (`:149-177`): conta o detalhe duas vezes. Fora do caso exato do padrão vira nitidez.
- **Vinheta, color grading, 26 presets e o pipeline `processImage`** (`imageProcessingService.ts:153-917`): morto, sem nenhum chamador.
- **`VibeFX.tsx`:** shaders em texto que nunca são compilados.
- **Portar:**
  - **vinheta** reespecificada (centro, raio, feather, roundness), que vira overlay de gradiente radial e é vetorial em SVG/PPTX;
  - **grão** com hash inteiro determinístico (PCG/xxhash) e escala em unidades do documento.

  O resto (dehaze, separação de frequência, halation, aberração, presets literais) **não vale portar**.

### 1.5 Blend If ("Esta imagem" / "Camadas abaixo") — o recurso mais maduro
- **UI** (`PropertyPanel/ImagePanel.tsx:237-274`):
  - Sombras, Suavização de sombras, Luzes e Suavização de luzes, de 0 a 255, para a própria imagem e para as camadas abaixo;
  - presets Neutro, Sutil, Equilibrado e Forte (`utils/blendIfImageCompositor.ts:69-85`).
- **Como funciona:**
  - um núcleo compartilhado entre cliente e servidor (`shared/blendIfCore.ts`), com luminância Rec.601;
  - **a suavização avança para fora do limiar**;
  - o backdrop ignora a transparência da camada de baixo (transparente conta como preto).
- **Problemas:**
  - **No editor:** o backdrop é capturado do stage com zoom e um padding de 600 px, o que provavelmente desalinha.
  - **No export:** o recorte do layer desloca a origem.
  - **Ligar o Blend If muda o enquadramento**, porque o compositor estica em vez de cobrir.
- **Testes:** cerca de 22 casos no cliente e no servidor.
- **Portar:** o OutDeck **já tem** `Effect::BlendIf`. Falta:
  - o conversor `[(low−sL)/255, low/255, high/255, (high+sH)/255]`;
  - levar os presets;
  - decidir 601 contra 709 e o tratamento do alfa do backdrop.

  Não portar o mecanismo de snapshot: o OutDeck avalia o backdrop no momento da composição, que é melhor.

### 1.6 Crop e enquadramento
- **Modelo:** `cropX/Y/Width/Height` em pixels da imagem natural (`types/editor.ts:381-390`).
- **No canvas:** sem crop, aplica "cover" centralizado automaticamente (`utils/canvasUtils.ts:64-94`).
- **No export:** a mesma imagem sai **esticada**, porque o export só respeita o crop quando os quatro campos existem (`renderUtils.ts:250-253`).
- **Não existe ferramenta de crop.** O "crop pelas alças laterais" nunca grava o crop (`CanvasImage.tsx:63-110`, `UnifiedViewport.tsx:1519-1530`).
- **Portar:** o OutDeck já tem `fit` + `crop` normalizado. A migração é `crop = {x: cropX/natW, …}`, e sem crop vira `fit: cover`. Vale criar um **modo de crop/pan de verdade** (duplo clique na imagem), que o NotAbstract nunca teve.

### 1.7 Remover fundo / separar fundo e frente
- **Como funciona:**
  - Faz POST para `http://localhost:5005/remove-bg`, um endereço **fixo no código** (`services/tensorflowAIService.ts:195-225`).
  - Do outro lado roda `server/python/ai_server.py` (rembg/u2net), com erosão e suavização do alfa.
  - O resultado volta como `blob:` URL gravado em `imageUrl`, que **se perde ao recarregar**.
  - O fallback em TF.js usa MediaPipe Selfie, que só reconhece pessoas, e é precedido de um `alert()`.
  - "Separar" cria uma nova camada com o recorte (`ImagePanel.tsx:160-180`).
- **Portar como operação que gera asset:**
  - um job no servidor produz um **novo `asset_id`**, e o original continua disponível para reverter;
  - uma única transação troca a referência ou adiciona o nó;
  - **nunca** `blob:` ou data URL dentro do documento.

### 1.8 Demais itens de imagem
- **Filtros básicos legados** (brightness, contrast, saturation, grayscale, sepia, invert):
  - o canvas só aplica blur, enquanto o export local aplica todos (`renderUtils.ts:267-283`);
  - o normalizador usa padrão 1 e o editor usa padrão 0, o que lava a imagem no export (`utils/projectNormalizer.ts:540-545`).
  - **Portar:** `blur` vira `Effect::Blur`, `grayscale` vira `treatment: grayscale`, e o restante é absorvido pelo `color_adjust`.
- **Sombra:** os padrões divergem entre UI, canvas, export e servidor, e `||` impede valores zero. Migrar com valores explícitos.
- **Blend mode:** 16 modos CSS. O renderer do OutDeck tem 8. Faltam color-dodge/burn, hard/soft-light, hue, saturation, color e luminosity.
- **Overlays de cor sobre imagem:** só cor, e só no canvas.
  - **Portar:** os fills de `kind:image` são compostos sobre a imagem e recortados pela forma.
  - **Novo efeito `gradient_map`** (duotone): tem equivalente em SVG e no PPTX (`a:duotone`).
- **Detecção de objetos** (COCO-SSD): cria retângulos e textos no documento. Só vale como **sugestão de ponto focal** para o crop.
- **"Super-resolução" e "transferência de estilo"** são falsas: upscale simples e filtros CSS (`AIToolsPanel.tsx:562-645`, módulo morto). **Não portar.**
- **Extração de paleta de uma imagem** (`services/assetService.ts:224-372`): funciona, com um bug que gera hex inválido para canais ≥ 248. Vale como "cores desta imagem" no seletor de cor, feita em Rust.

---

## 2. Smart Object, Magic Resize e layout

### 2.1 Magic Resize
**O que o usuário vê.**
- **Inspector da página, seção "Magic Resize"** (`PropertyPanel/PagePanel.tsx:93-212`):
  - 30 formatos prontos (Story, LinkedIn Cover, Leaderboard…);
  - largura e altura com cadeado de proporção;
  - confirmação antes de aplicar.
- **Sidebar, aba Design:** 12 formatos, aplicados **sem confirmação**. Os campos de largura e altura mudam a página a cada tecla, sem histórico (`Sidebar/SidebarPro.tsx:1507-1541`).
- **Escopo:** age só na página ativa e **no lugar**. Não cria uma cópia no novo formato.

**Como funciona** (`utils/redesignUtils.ts`, ação em `useEditorStore.ts:1733-1741`, uma entrada de undo):
- **Constraints por eixo** (`start | end | center | scale | stretch`). A posição usa delta (`start` mantém, `end` soma Δ, `center` soma Δ/2) ou proporção (`scale`). O tamanho usa `stretch` (soma Δ) ou `scale` (proporção) (`:42-70`).
- **Imagem** (`:131-240`): se ocupa ≥95% da página, é tratada como fundo e preenche a página nova. Nos outros casos, o contêiner é escalado e o **crop "cover" é recalculado**.
- **Texto** (`:246-350`): `fontSize = clamp(round(razão × √(W·H)), 8, 800)`. O espaçamento entre letras e os efeitos escalam por √(área nova / área antiga).
- **Formas** (`:356-423`): escalam também espessura do contorno, raio, sombra e brilho (`:76-125`).
- **Conteúdo dentro de máscara:** reposicionado relativo à máscara (`:470-520`).

**Estado: parcial, com bugs sérios e sem nenhum teste.**
- ✔ **O comportamento muda depois de salvar e reabrir.** Ao carregar, todo elemento sem constraint recebe `center/center` (`utils/projectNormalizer.ts:623`), enquanto um elemento novo usa `scale`. Depois de reabrir, imagens e textos só são recentralizados, sem escalar. A UI mostra "Escalar" como padrão (`CommonSections.tsx:271-272`), em contradição com o dado salvo.
- **Cache de proporções obsoleto:** os campos `_posXRatio` e similares nunca são limpos quando o usuário move um elemento. O normalizador os fixa em todo load (`projectNormalizer.ts:624-631`). Um segundo resize faz o elemento voltar para a posição antiga.
- ✔ **`_fontSizeRatio` tem três significados.** O normalizador grava `fontSize/altura` (`:630`); o motor lê como `fontSize/√(W·H)` (`redesignUtils.ts:303-312`). Redimensionar para o mesmo tamanho aumenta a fonte em cerca de 33% (em 1920×1080).
- **Ignora:**
  - rotação;
  - o cadeado de proporção (círculo vira elipse);
  - os comandos dos paths;
  - as guias;
  - o crop definido pelo usuário (recalculado do zero).
- **Não mede o texto:** os modos "fixo" e "auto-altura" prometem ajustar, mas não ajustam.

**Como portar (prioridade 1).**
- **Contrato:** `constraints: {h, v}` em cada nó, com `start | end | center | scale | stretch`. Para texto, `sizing` mais `min_font_size`. Como o core usa `deny_unknown_fields`, isso exige mudar a versão do schema; a alternativa provisória é `metadata["outdeck.constraints"]`.
- **Core:** `plan_artboard_resize(doc, artboard, w, h) -> Vec<Operation>` como função pura e determinística, com **duas variantes**:
  - no lugar (`artboard.replace` + `node.update`);
  - "duplicar em novo formato" (`artboard.add` com IDs remapeados).

  Uma transação e um undo.
- **Simplificações que o OutDeck permite:**
  - `ImageFit::Cover` dispensa o recálculo do crop;
  - os frames relativos ao pai tornam o resize ciente de grupos (constraints avaliadas contra o pai);
  - **sem cache de proporções**: calcular sempre a partir do estado de origem.
- **Para o agente:** "gere as versões Story, Feed e Banner" vira uma chamada.
- **Riscos:**
  - o reflow de texto exige medição no Rust;
  - paths precisam escalar `PathData`;
  - o fundo deve ser marcado com constraints explícitas (`stretch/stretch`) ou com um papel semântico, não pela heurística de 95%.

### 2.2 Smart Objects / Componentes
**O que existe.**
- **Biblioteca no documento:** `smartComponents[] {id, name, elements[]}` (`types/editor.ts:810-817`).
- **Instância:** um grupo com `isSmartObject` e `sourceComponentId` (`:504-509`).
- **Inserir:** pela sidebar, aba Elementos, "Componentes Salvos" (`SidebarPro.tsx:1652-1667`).

**Estado: protótipo.**
- **Não há UI para criar um componente, desvincular ou editar a origem.** `saveAsComponent` e `breakSmartObject` só são chamados nos testes.
- ✔ **Os overrides por instância** (`smartObjectOverrides`) são validados e normalizados, mas **nenhum renderer os aplica**.
- **Editor e export divergem:** o editor não escala a instância; o export escala (`UnifiedViewport.tsx:1705-1716` × `renderUtils.ts:425-444`).
- **Desvincular** perde a escala e os overrides.
- **Undo:** fica fragmentado em 3 a N+2 entradas, e a biblioteca de componentes nem entra no histórico.

**Como portar (prioridade 6, do zero).**
- **Contrato:**
  - recurso do documento `components: [{id, name, frame:{w,h}, nodes[]}]`, com operações `component.put/remove`;
  - novo tipo de nó `instance {component_id, overrides: {source_node_id: patch}, scale_mode: "scale"|"constraints"}`.
- **Operação** `instance.detach`: expande a instância aplicando escala e overrides, numa transação.
- **Resolução no core:** a instância vira uma subárvore virtual com IDs compostos `instancia/origem`, usados no hit-test e na seleção. Isso evita o bug do NotAbstract, em que a seleção apontava para IDs inexistentes.
- **Dependência:** reaproveita as constraints da seção 2.1, então vem depois delas.
- **Riscos:**
  - chaves de override estáveis quando a origem muda;
  - instâncias aninhadas e ciclos;
  - os exporters precisam achatar as instâncias;
  - o agente precisa saber que editar a origem afeta N lugares.

### 2.3 Auto Layout (no estilo Figma)
- **UI:**
  - Shift+A envolve a seleção num grupo com layout: horizontal se a largura for maior que 1,5× a altura (`useEditorStore.ts:2580-2637`);
  - no painel do grupo: direção, gap, padding, alinhamento no eixo principal (start, center, end, space-between), alinhamento cruzado e quebra de linha (`ShapePanel.tsx:23-120`).
- **Algoritmo** (`utils/autoLayoutEngine.ts`):
  - linha única ou com quebra;
  - "hug" ajusta o pai à soma dos filhos, dos gaps e do padding;
  - em overflow, tudo cola no início.
- **Execução:** num worker, com uma máquina de concorrência robusta (`utils/autoLayoutTask.ts`): assinatura dos inputs, revisão e descarte de respostas obsoletas. **Tem 17 testes só de concorrência.**
- **Lacunas:**
  - `stretch` não estica;
  - grupos aninhados ficam dessincronizados;
  - o "hug" não propaga para o avô;
  - sem `grow` por filho;
  - sem gap separado entre linhas;
  - o modo de dimensionamento não aparece na UI.
- **Portar (prioridade 3):**
  - **Contrato:** `Group.layout { direction, gap, cross_gap, padding, main_align, cross_align, wrap, sizing }` e, em cada filho, `layout_child { grow, align_self, absolute }`.
  - **Execução:** `relayout(doc, group)` como função pura no core, **executada na mesma transação** de qualquer operação que toque os membros. Toda a máquina assíncrona do NotAbstract deixa de ser necessária.
  - **Bug de aninhamento:** com frames relativos ao pai, deixa de existir.
  - **Ordem:** guardar uma ordem de layout própria, separada do `z_index`.

### 2.4 Constraints, grupos, máscaras, duplicação, páginas, alinhamento
- **Constraints** (`CommonSections.tsx:246-341`): 5 botões por eixo. Só aparecem para formas e texto; imagem e grupo ficam de fora.
- **Grupos:**
  - Ctrl+G e Ctrl+Shift+G;
  - o transform de grupo escala a fonte do texto em vez de esticá-lo (`utils/groupTransform.ts`, 7 testes).
  - **Portar só a regra de UX**: o OutDeck compõe transformações naturalmente.
- **Máscaras:**
  - o elemento **de cima** vira a máscara (`useEditorStore.ts:1847-1883`);
  - "ajustar imagem à máscara" faz cover;
  - a máscara do tipo path provavelmente fica invisível (`ClippedGroup.tsx:160-166`);
  - o conteúdo mascarado é renderizado duas vezes (`UnifiedViewport.tsx:937-941/1914`).
  - **Portar só a UX**: o `Group.mask` do OutDeck é superior.
- **Duplicação:**
  - em árvore, com remapeamento de IDs (`utils/duplicateElement.ts`, testado);
  - "Ctrl+D repete o offset" aprende o deslocamento do último arrasto.
  - `duplicatePage` altera o original por cópia rasa (`useEditorStore.ts:524-526`).
  - **Portar:** `duplicate_subtree` e `duplicate_artboard`, com remapeamento completo (inclusive `mask.node_id` e, no futuro, overrides).
- **Páginas:** mover página e editar guias **não geram histórico**.
  - **Portar:** reorder de artboards com undo; artboard novo herda o tamanho do ativo; guias no contrato.
- **Alinhar e distribuir:** ignoram rotação. O OutDeck já faz certo, pelo bbox transformado.

### 2.5 Templates, Brand Kit e papéis semânticos
- **Templates:** coleção PocketBase (`services/templateService.ts`).
  - Aplicar **anexa** os elementos à página em vez de substituir, gera N entradas de histórico e um primeiro Ctrl+Z sem efeito (`SidebarPro.tsx:1470-1478`).
  - **Portar:** template = artboard `outdeck.design/1` serializado; aplicar = `artboard.add/replace` numa transação.
- **Brand Kit** (`services/brandKitService.ts`): cores com papel (primary, secondary, accent, background, text), fontes com papel (heading, body) e logos.
  - "Aplicar ao design" **só usa as cores**; fontes e logos são ignorados.
  - **Portar:** tokens do documento ou da workspace (`brand: {colors, fonts, logos}`), com recolorir **e** trocar fontes por papel numa transação.
- **Papéis semânticos:** `ElementRole` (37 valores), hierarquia visual e intenção (`types/editor.ts:55-165`).
  - A recoloração por papel funciona, mas só no `fill` legado (`useEditorStore.ts:575-610`).
  - **Portar:** `metadata.role` e `metadata.hierarchy`. É um vocabulário excelente para o agente.
- **"Inteligência" de layout:**
  - `aiLayoutGenerator.ts` (1212 linhas) é **100% heurístico** e nunca é chamado;
  - `applySemanticAutoLayout` injeta uma URL do Unsplash e empilha por papel;
  - `designIntelligence.ts` (exportação para RAG) é morto.
  - **Portar só as métricas** de `analyzeLayout` (densidade, balanço) como crítica automática para o agente avaliar as próprias cenas.

---

## 3. Texto e tipografia

### 3.1 Modelo e renderização
- **Modelo:** campos planos no elemento (`types/editor.ts:283-317`): fonte, peso numérico 100–900, itálico, alinhamento, entrelinha, espaçamento entre letras e entre parágrafos, transformação de caixa, sublinhado e tachado, modo da caixa, truncamento e `maxLines`. Os estilos por trecho usam offsets (`styleRanges`).
- **Render:** **cada palavra vira um nó Konva separado** (`CanvasText.tsx:294-339`).
- **Bugs:**
  - ✔ **Pesos intermediários não aparecem no canvas.** `getKonvaFontStyle` só conhece normal e bold (`utils/fontUtils.ts:46-51`), então 300, 500 e 600 renderizam como 400, e 800 e 900 como 700. A medição usa o peso exato (`:39-43`): medida e desenho divergem.
  - ✔ **O gradiente do texto é aplicado palavra por palavra**, com coordenadas relativas ao início de cada palavra (`CanvasText.tsx:368-372`), em vez de atravessar o bloco.
  - **A entrelinha depende do bbox real dos glifos da linha**, não da fonte (`utils/textLayoutEngine.ts:174,191`). Linhas com "aaa" ficam mais baixas que linhas com "Mg".
  - O modo fixo não recorta o texto, `justify` não é renderizado e palavras longas transbordam.
- **Campos sem render:** `fontVariant`, `paragraphIndent` e posição/tracejado do contorno.

### 3.2 Edição no lugar
- **Como funciona:** `contentEditable` sobreposto (`RichTextEditorOverlay.tsx`). Escape cancela e restaura o snapshot; há um único `saveHistory` por sessão de edição; o blur é ignorado quando o foco vai para os painéis (`UnifiedViewport.tsx:787-796`).
- **Bugs:**
  - ✔ **Entrar em edição apaga os estilos por trecho** (`utils/blockTextEditing.ts:41-62`).
  - Ctrl+B/I/U e colar HTML aplicam estilo no DOM que o canvas descarta.
  - Não há tratamento de IME.
- **Estado do OutDeck:** a edição no canvas recém-implementada (PR #32) já preserva os estilos por trecho e fica à frente.
- **Levar do NotAbstract:**
  - Esc restaura o original (hoje o OutDeck conclui com Esc; avaliar);
  - Ctrl+B/I/U interceptados e aplicados aos trechos selecionados;
  - colar sempre como texto puro.

### 3.3 Redimensionamento de caixa (o mais maduro, 11 testes)
- **Regras:**
  - **canto** escala a tipografia (`fontSize` e trechos), sem esticar glifos;
  - **lateral** refaz o fluxo do texto, e auto-largura vira auto-altura;
  - **topo/base** fixa a caixa (`utils/textTransform.ts:83-200`).
- **Grupo:** escala a fonte pela média geométrica.
- **Portar (prioridade 4):** campo `sizing: auto_width | auto_height | fixed` no texto. No resize por canto, multiplicar `font_size` **e** `letter_spacing` de todos os runs.

### 3.4 Negrito, itálico, sublinhado, tachado e caixa
- **Como funciona:** um escritor único, `toggleTextTypography` (`fontUtils.ts:54-68`). O negrito alterna 400↔700 e **destrói pesos intermediários**.
- **Caixa:** UPPER, lower e Capitalize são aplicados só no render, sem alterar o texto guardado (`utils/textUtils.ts:31-62`). Isso quebra os offsets quando o tamanho muda ('ß' vira 'SS').
- **Portar:**
  - negrito/itálico = trocar o `font_id` para a face da mesma família (com um `resolve_face(family, weight, italic)` e uma política para faces ausentes);
  - flags por run `underline` e `strikethrough`;
  - `text_transform` aplicado antes do shaping.

  Mapeia para PPTX via `cap`, `u` e `strike`.

### 3.5 Fontes e seletor de fontes
- **Catálogo:** 2.056 famílias Google com categoria (`services/fontService.ts`).
- **Carregamento:** CDN em runtime, pedindo todos os pesos e itálicos. Em erro, a fonte é marcada como carregada e cai em silêncio para a fonte do navegador (`:121-126`).
- **FontPickerPro** (`components/ui/FontPickerPro.tsx`): busca, favoritas, recentes e preview lazy na própria fonte.
  - Bug: as abas de categoria filtram por um mapa fixo de cerca de 40 fontes, não pelo catálogo.
- **Não existem:** fontes variáveis, upload de fontes, pareamento e recursos OpenType.
- **Portar:**
  - a **UX do seletor**, com categorias reais;
  - a regra **"não medir antes da face exata carregar"**.

  As fontes viram **assets baixados** (TTF/WOFF2), não CDN em runtime, para Rust/WASM fazerem shaping com o mesmo binário. Verificar a licença (OFL).

### 3.6 Pintura, estilos de texto, truncamento e variáveis
- **Pintura:** contorno desenhado sob o preenchimento; posição e tracejado ignorados; o servidor perde a sombra do texto.
  - **Portar:** gradiente **no espaço da caixa inteira**, contorno e sombras. Em PDF/SVG é direto; no PPTX, `a:gradFill` e `a:ln` em `rPr`.
- **Estilos de texto:** 4 presets fixos que **sempre criam um texto novo** (`TextStyles/useTextStyles.ts:16-80`). Copiar/colar estilo só leva campos legados.
  - **Portar do zero:** recurso `text_styles[]` no documento com `style_id` nos runs (como os estilos do Figma ou os temas do PPTX). Definir a precedência estilo → bloco → run e o "desvincular".
- **Truncamento** (`textLayoutEngine.ts:206-351`): `maxLines` mais reticências.
  - **Portar:** `max_lines` + `overflow: ellipsis` e `paragraph_spacing`, com entrelinha baseada nas métricas da fonte.
- **Texto variável** (`variableName`, substituído no render do servidor): **portar** como `binding_key` para geração em lote a partir de `datasets`.
- **Não existem:**
  - texto curvo ou em caminho;
  - listas;
  - colunas;
  - hifenização;
  - auto-ajuste ("encolher para caber");
  - RTL;
  - sobrescrito e subscrito;
  - links.

  Ordem sugerida para criar do zero: listas → auto-ajuste → texto em caminho.

---

## 4. Canvas, vetores e cores

| Feature | Como funciona no NotAbstract | Estado | O que fazer no OutDeck |
|---|---|---|---|
| **Ciclo de seleção com Alt+clique** | Repetir o clique a até 4 px percorre a pilha de objetos sob o cursor (`UnifiedViewport.tsx:994-1013`); opacidade 0 não recebe clique (`utils/canvasHitTesting.ts`, testado) | Completo | **Portar** |
| **Snaps de rotação** | 45° por padrão e 15° com Shift, que pode ser alternado no meio do gesto; badge com o ângulo ao vivo (`utils/rotationUtils.ts`, `UnifiedViewport.tsx:825-888,1338-1402`) | Completo, testado | **Portar** |
| **Medições com Alt** | Distâncias entre o objeto selecionado e o objeto sob o mouse, ou a página (`DynamicMeasurements.tsx:19-110`) | Morto, mas o código está completo | **Portar**, em espaço de tela e com rotação |
| **Sanitizador de geometria** | Rejeita NaN, menos de 5 px, mais de 8× a página e posições muito distantes (`utils/geometrySanitizer.ts`) | Completo | Virar **invariante do core** |
| **Câmera** | Zoom com Ctrl+roda ancorado no cursor; inércia; Shift+roda faz pan horizontal; "+página" entre as páginas | Funciona; o zoom pelos botões dá um salto | Portar a UX |
| **Guias e réguas** | Arrastar da régua cria uma guia; clique direito ou arrastar para fora remove | As guias não têm undo; o zero da régua não coincide com a página | Guias por artboard no contrato, com undo |
| **Snapping** | Limiar em unidades do documento, ignora rotação | Bugado | O do OutDeck já é melhor; aproveitar só a "safe area" opcional |
| **Caneta, edição de pontos, booleanas, parser SVG** | Booleanas via Paper.js num worker | ✔ **As booleanas nunca funcionaram**: o pool espera `imageData` e o worker responde `result` (`services/workerPool.ts:7-8`, `vectorWorkerService.ts:5`, `vectorWorker.ts:27`); o undo da edição de pontos é invertido | **Não portar**; o OutDeck já tem tudo isso em Rust |
| **Formas paramétricas** | Polígono de N lados, estrela com raio interno, 27 paths prontos | Estrela sempre com 5 pontas; formas estranhas fora do quadrado | **Geradores que produzem `path`** + presets corrigidos |
| **QR Code** | Presets URL, WhatsApp, Instagram, e-mail, Wi-Fi, PIX e texto; estilos quadrado, arredondado e pontos | Insere PNG; **o PIX não gera BR Code EMV/CRC16**, ou seja, não funciona | **Portar vetorial**, guardando o payload; PIX correto |
| **Ícones** | Busca no Iconify e extrai `d=` com regex | Perde círculos, transforms e strokes; depende da rede | Biblioteca embutida + parser SVG real (usvg) |
| **Seletor de cor** | HSV, hex/RGB, alfa, **conta-gotas nativo**, cores do documento (`components/ui/ColorPickerPro.tsx`) | Bom; o alfa fica embutido na string; a aba de gradiente é um stub | **Portar a UX**; cores do documento calculadas no core |
| **Editor de gradiente** | Barra de stops, linear/radial, 8 presets | Os botões de direção não fazem nada (`ShapePanel.tsx:236`); coordenadas em px absolutos | Stops em coordenadas normalizadas + alças no canvas |
| **Harmonias de cor** | Geradores HSL (`data/expandedColorPalettes.ts:16-92`) | Gera ~2000 paletas no load sem usar | Portar só os geradores |
| **Camadas** | Busca por nome/texto, filtro por tipo, arrasto em bloco com indicador | Olho, cadeado e renomear sem undo | **Portar** busca, filtro e arrasto em bloco |

---

## 5. Produtividade e arquitetura do editor

- **Posse de teclado** (`utils/keyboardUtils.ts` + `audit-regressions/keyboardRouting.audit.test.ts`): a melhor peça desta área.
  - Cada evento tem um único dono (app, editor, campo, diálogo ou ferramenta), por precedência, respeitando o IME.
  - Os atalhos do navegador não são capturados.
  - Com caneta ou edição de pontos ativas, a ferramenta fica com Esc, Enter, Backspace e Ctrl+A.
  - **Portar o modelo e a matriz de testes.**
- **Atalhos que faltam ao OutDeck:**
  - copiar/colar estilo (Ctrl+Alt+C/V);
  - travar (Ctrl+L);
  - grade (G);
  - réguas (Shift+R);
  - Espaço como mão (já existe no PR #32);
  - Esc em cascata;
  - máscara (Ctrl+Alt+M).

  A ajuda, o menu de contexto e a paleta devem sair de **um registro único de comandos**, sempre agindo sobre a seleção inteira. No NotAbstract, Ctrl+D, recortar, as setas e travar **não funcionam com seleção múltipla** (`hooks/useKeyboardShortcuts.ts:231`).
- **Registro de capacidades do inspector** (`PropertyPanel/propertyPanelCapabilities.ts`, teste exaustivo): cada tipo de nó lista só as seções que o renderer realmente suporta. A mensagem para tipos não suportados é honesta. Inclui também:
  - `NumericField` (rascunho durante a digitação, Esc restaura, limites declarados);
  - seções recolhíveis com estado salvo;
  - `fieldset disabled` em modo leitura;
  - **chave de coalescência** `property-edit:<escopo>:<id>:<campos>`, que transforma um arrasto de slider num único undo.

  **Portar tudo.**
- **Barra contextual flutuante** (`utils/floatingToolbarPosition.ts`, 8 testes):
  - posição independente da câmera, que não salta com zoom ou pan;
  - conteúdo por tipo;
  - semântica de valores "mistos".
  - **Bugs:** com valor misto, "travar" acaba destravando tudo; cada evento do slider cria uma entrada de histórico e apaga o histórico útil.
  - **Portar o algoritmo**, com um gesto = uma transação, e estender ao inspector para **editar estilo em seleção múltipla** (que nem o NotAbstract faz).
- **Clipboard:**
  - formato versionado;
  - colar em cascata: imagem → dataURL → JSON interno → **JSON "tipo Canva"** → texto;
  - colar imagem com **inserção otimista** enquanto o upload acontece.
  - **Bug:** o JSON interno é colado sem remapear IDs.
  - **Portar**, com remapeamento.
- **Paleta de comandos e ajuda do NotAbstract:** 8 comandos fixos e uma ajuda que anuncia atalhos inexistentes. O Ctrl+K do OutDeck já supera, nada a portar.

---

## 6. Persistência, colaboração e export

- **Salvamento:** a parte **mais madura e testada** do NotAbstract (`useEditorStore.ts:2019-2372`, `utils/singleFlightSaveQueue.ts`, `utils/projectRevision.ts`, cerca de 15 arquivos em `audit-regressions/`):
  - um save por vez, com no máximo um follow-up;
  - sessão por abertura, com guarda nos callbacks assíncronos;
  - CAS por `X-Expected-Revision`, validando a resposta antes de adotar a revisão;
  - **resultado "incerto" separado de "conflito"**, sem retry automático;
  - backup local verificado antes de qualquer ação destrutiva;
  - checkpoint imutável com releitura;
  - "salvar como cópia" ligada à origem;
  - autosave com backoff;
  - proteção ao sair com motivos tipados.

  **Portar como especificação e checklist de testes** sobre o CAS do OutDeck. Com receipts, o OutDeck ainda pode fazer **rebase automático** quando as mudanças não se sobrepõem.
- **Lock entre abas** (BroadcastChannel com heartbeat; "Assumir edição" opt-in): refazer com `navigator.locks`.
- **Compatibilidade:**
  - tipos e campos desconhecidos são preservados e reenviados;
  - o export recusa nós desconhecidos com aviso;
  - **nunca há reparo destrutivo** em documento salvo (`utils/projectNormalizer.ts:388-402`, `utils/elementSupport.ts`, `utils/integrityValidator.ts`).
  - **Portar:** `#[serde(flatten)] extra` em nós e documento, e um normalizador tolerante só para importação e IA.
- **Endpoint de save no PocketBase** (`pocketbase/pb_hooks/projects-save.pb.js`): 409 estruturado e cerca de 30 testes de ataque. **Portar como testes** do endpoint CAS.
- **Miniaturas** (`utils/thumbnailScheduler.ts`): geradas após 8 s ocioso ou quando a aba fica oculta; cache por identidade; limpeza só depois que o save confirma. **Portar o padrão**, gerando a miniatura no renderer Rust e guardando-a como asset.
- **Export:** PNG/JPG e um PDF **rasterizado**. Não há SVG nem PPTX. A barra de progresso é **falsa** (atraso artificial de cerca de 4 s, `ExportModal.tsx:172-211`). A opção "servidor" cai em silêncio para o render local.
  - O OutDeck já supera tudo isso.
  - **Levar:** prévia ao vivo, ZIP para várias páginas, progresso real e um **endpoint de geração em lote** autenticado (variáveis + renderer Rust).
- **IA:**
  - texto e "arte" via webhook n8n, em que **erros viram texto no canvas**;
  - um bundle de cerca de 6 MB de TF.js e Tesseract no carregamento.
  - **Levar só** o padrão das funções serverless: token → validação estrita → rate limit por usuário e IP fail-closed (`client/api/_lib/*`).
- **Fotos de banco de imagens:** proxies autenticados com rate limit.
  - Em erro, devolvem **imagens aleatórias do Picsum como se fossem resultados**.
  - A atribuição do Unsplash não é registrada.
  - **Portar** com proveniência e atribuição no asset, e erro honesto.

---

## 7. Não portar

- **Mecanismos:**
  - o histórico por snapshot;
  - o snapping;
  - a caneta e a edição de pontos;
  - as booleanas e o worker vetorial;
  - o parser SVG próprio;
  - a arquitetura de um Konva.Stage por página;
  - os grupos planos;
  - os três renderers duplicados.
- **Imagem:**
  - as fórmulas do ProAdjust;
  - dehaze;
  - separação de frequência;
  - halation e aberração;
  - VibeFX;
  - `processImage` e os presets literais;
  - "super-resolução" e "transferência de estilo";
  - OCR e poses.
- **Texto:**
  - `styleRanges` com o parser HTML;
  - o motor de layout duplicado no servidor;
  - o carregamento de fontes por CDN em runtime.
- **Layout:**
  - `aiLayoutGenerator`;
  - `applySemanticAutoLayout` (que injeta Unsplash);
  - o cache `_*Ratio`;
  - `designIntelligence` como está.
- **Infra:**
  - a URL do PocketBase fixa no código;
  - `emailVisibility: true`;
  - a busca de usuário por e-mail feita no cliente;
  - o fallback Picsum;
  - o `.js` compilado versionado ao lado do `.ts`.
- **Dados:** os 418 PNGs de textura até a licença de cada um ser confirmada (os 8 já integrados têm atribuição registrada).

## 8. Bugs do NotAbstract que viram testes de regressão no OutDeck

| # | Situação a testar | Origem no NotAbstract |
|---|---|---|
| 1 | Ajuste de imagem com todos os valores no zero = imagem idêntica | `imageFiltersCore.ts:199-219` |
| 2 | Preview e export de um efeito produzem os mesmos pixels (±1) | `webglFilters.ts` × `imageWorker.ts` |
| 3 | Magic Resize dá o mesmo resultado antes e depois de salvar e reabrir | `projectNormalizer.ts:623` |
| 4 | Resize para o mesmo tamanho não muda nada | `redesignUtils.ts:303-312` |
| 5 | Peso 600 aparece como 600 no canvas e no export | `fontUtils.ts:46-51` |
| 6 | Gradiente de texto contínuo no bloco | `CanvasText.tsx:368-372` |
| 7 | Editar texto preserva estilos por trecho | `blockTextEditing.ts:41-62` |
| 8 | Atalhos e menu agem sobre a seleção múltipla inteira | `useKeyboardShortcuts.ts:231` |
| 9 | Arrastar um slider gera um único passo de undo | `FloatingToolbarV2.tsx:280-304` |
| 10 | Colar conteúdo interno remapeia IDs de grupos e máscaras | `useEditorStore.ts:1227-1231` |
| 11 | Travar com seleção mista trava tudo | `FloatingToolbarV2.tsx` (`!getVal('locked')`) |
| 12 | Ligar Blend If não muda o enquadramento da imagem | `blendIfImageCompositor.ts:141-149` |
