# OutDeck: estúdio de design independente de formato

Data: 01/11/2026, horário de Brasília.
Status: direção de produto definida pelo usuário; arquitetura proposta para discussão.
Implementação e migração ainda não iniciadas.

## Direção de produto

OutDeck passa a ser concebido como editor de design com agente, capaz de criar
apresentações, posts, carrosséis, peças verticais, banners e documentos visuais.
PPTX é um formato de exportação. Seu conjunto de recursos não define o que o
documento ou o canvas podem representar.

Decisões preservadas: edição e construção progressivas pelo agente; confirmação
baseada em execução verificada; exportação PPTX híbrida; contas de IA separadas
para conversa e geração; testes com IA real pequenos e explícitos.

## Acoplamento atual confirmado

- `packages/deck-model/src/types.ts` descreve o payload como compatível com o
  schema do processor para facilitar a conversão ao PowerPoint.
- `Deck.size` é global e `slides` é uma lista de páginas do mesmo tamanho.
- O contrato WASM usa `slide_w`/`slide_h` globais e dispõe slides numa linha
  horizontal calculada pelo motor, sem posições/dimensões próprias por prancheta.
- `clampFrame` força os objetos para dentro da página, inclusive ao exportar.
- `render.service.ts` gera PPTX; `process.service.ts` converte PPTX para PDF
  por LibreOffice e PDF para prévias PNG por Poppler.
- O documento inicial ainda depende de uma revisão produzida pela geração.

O canvas já utiliza Rust/WASM e WebGL. O problema é que o modelo e as saídas
continuam orientados ao PowerPoint. Acrescentar mais conversões nesse pipeline
não estabelece um editor gráfico independente.

## Documento nativo

Criar um modelo próprio, versionado, por exemplo `outdeck.design/1`, independente
de PPTX, SVG ou da biblioteca escolhida para desenhar. O projeto editável pode
ser salvo como um pacote `.outdeck`, com JSON e referências/manifesto de assets.

Estrutura conceitual:

```text
DesignDocument
  metadata
  artboards[]
    id, name, position, width, height, background, root_node_id
  nodes{}
    id, type, parent_id, children[], transform, geometry, style, semantic_role
  assets{}
  fonts{}
  shared_styles{}
  datasets{}
```

Cada prancheta tem tamanho e posição independentes. Um projeto pode conter
uma composição 1920×1080, uma peça 1080×1350 e outra 1080×1920. São exemplos
de dimensões, não restrições do documento ou garantias de plataforma externa.

O espaço de trabalho permite organizar pranchetas livremente. O recorte para
exportar é definido por prancheta ou região; objetos podem existir fora desses
limites. Unidades lógicas coerentes (px de documento, não pixels físicos da GPU)
são convertidas por adaptadores para pontos de PDF, EMU de PPTX e pixels de saída.

Nós incluem frames, grupos, formas, caminhos Bézier, texto rico, imagens,
máscaras e gráficos semânticos. O dataset do gráfico permanece separado da sua
representação visual, para continuar editável no OutDeck.

Transformações locais, ordem, clipping, isolamento e efeitos pertencem ao
documento. Seleção e câmera são estado de edição, não identidade dos objetos.
Estilos/famílias servem como referências reutilizáveis, sem fixar a composição
em um pequeno catálogo de templates.

## Cena resolvida e motor visual

Documento → resolução de layout/fontes/assets → cena gráfica → destinos.

A resolução calcula texto, métricas, transforms, recortes, ordem e dependências
de composição. O navegador e os exportadores usam o mesmo significado visual.
O renderer não deve depender do formato de exportação escolhido.

Essa cena intermediária preserva caminhos, texto e efeitos. A lista final de
triângulos e texturas enviada ao WebGL é uma saída do renderer, não o contrato
adequado para gerar PDF vetorial ou PPTX com conteúdo editável.

Recursos necessários para a qualidade pretendida:

- Geometria vetorial, curvas, operações entre caminhos e strokes configuráveis.
- Texto com shaping, kerning, estilos mistos, quebra de linhas e métricas coerentes.
- Imagens com crop, ponto focal e ajustes não destrutivos.
- Preenchimentos, gradientes, quatro raios de canto, sombras e blur.
- Grupos, máscaras, clipping, blend modes e composição dependente do fundo.
- Blend If com limiares e transições explícitos, depois da base de composição.
- Cache, culling e superfícies intermediárias para manter a interação fluida.

### Direção técnica proposta: núcleo Rust e renderer WebGPU

Após a discussão sobre autonomia das ferramentas, a recomendação passa a ser
avaliar um núcleo de editor próprio em Rust, compilado para WASM no navegador
e nativo nos workers. WebGPU, por meio de `wgpu`, é o backend preferencial
proposto para o compositor. A implementação não foi iniciada nem validada.

Separar responsabilidades:

| Camada | Responsabilidade proposta |
| --- | --- |
| React/TypeScript | Interface, painéis, acessibilidade, entrada de texto/IME, rede e integração com o navegador. |
| Rust compartilhado | Documento, operações, geometria, layout, tipografia, hit testing, seleção, histórico e validações. |
| Renderer Rust/wgpu | Preparação da cena, recursos de GPU, cache, passes de composição e renderização. |
| Shaders WGSL | Programas executados na GPU para renderização/composição e efeitos. |
| Workers nativos | Exportações e tarefas pesadas usando o mesmo significado do documento e da cena. |
| Runtime do agente | Tarefas persistidas, chamadas de ferramentas, recibos, limites e verificação. |

WASM executa a parte de CPU; WebGPU expõe recursos da GPU. `wgpu` oferece APIs
em Rust e backends para ambientes nativos e web. Isso não fornece por si só
as ferramentas de um editor vetorial: curvas, operações booleanas, shaping,
recortes e semântica de composição precisam de implementação própria ou de
componentes especializados, integrados ao núcleo.

O requisito de autonomia é possuir o documento, o registro de capacidades e
as operações. Bibliotecas internas ficam atrás de interfaces substituíveis.
CanvasKit e Konva não são camadas equivalentes; a escolha ou rejeição de uma
delas não define sozinha o vocabulário e a inteligência do agente. Nesta
direção proposta, nenhuma delas é pré-requisito do editor.

O JSON representa o projeto e seus snapshots. Interações frequentes usam
operações incrementais e estruturas em memória, evitando serializar/recarregar
todo o documento a cada movimento. O frontend recebe os diffs e estados
necessários para atualizar os painéis e o canvas.

Prototipar texto, curvas complexas, máscaras, blend modes e Blend If antes de
assumir paridade com ferramentas profissionais. Medir fluidez, memória,
carregamento e fidelidade; definir comportamento explícito para dispositivos
sem o backend necessário. PDF/SVG continuam exigindo backends vetoriais:
pixels produzidos pela GPU não substituem a cena semântica de exportação.

## Saídas independentes

Todos os formatos partem do documento/cena resolvida. PNG e PDF deixam de ser
derivados de um PPTX intermediário.

| Destino | Contrato |
| --- | --- |
| Canvas | Renderização interativa da cena; seleção, zoom, edição e prévias. |
| PNG | Raster da prancheta/região em dimensões escolhidas, com transparência. |
| JPEG | Raster com qualidade configurável e fundo definido para áreas transparentes. |
| WebP | Saída raster adicional, conforme opções suportadas pelo encoder. |
| SVG | Geometria/texto vetoriais compatíveis; efeitos incompatíveis recebem fallback definido. |
| PDF | Páginas geradas da cena, preservando texto/vetores onde possível; composição raster localizada quando necessária. |
| PPTX | Adaptador para slides; objetos comuns nativos e regiões complexas compostas como imagem. |
| Projeto OutDeck | Documento editável completo e seus recursos, preservando capacidades não suportadas por outros formatos. |

Renderizar uma cena em alta qualidade não significa transformar tudo em uma
única imagem. Vetores e texto devem permanecer como tais nos formatos que os
suportam. Mesmo PDF/SVG possuem diferenças de efeitos; o exportador precisa
tratar limitações explicitamente e nunca simplesmente ignorar um efeito.

Efeitos que leem o fundo podem exigir compor também os objetos abaixo. Calcular
a região de dependência correta, em vez de rasterizar isoladamente um objeto
e mudar sua aparência. A rasterização é uma decisão do adaptador, sem destruir
a estrutura editável do documento original.

As configurações de exportação incluem pranchetas/região, tamanho, escala,
fundo, qualidade e política de compatibilidade. O PPTX deve definir tamanho de
slide de destino e tratamento para pranchetas de proporções diferentes. Isso
não altera os tamanhos originais do projeto.

Impressão profissional, perfis de cor, sangria e variantes de PDF podem ser
adicionados com contratos específicos. Não tratar a simples geração de PDF
como garantia de todos esses recursos.

## Agente e edição manual

Ambos operam o mesmo documento e usam as mesmas capacidades:

```text
artboard.create / resize / duplicate
node.create / update / transform / reorder
group.create / reparent
path.edit
text.update
image.search / import / replace / crop
chart.set_data
effect.set
preview.render / verify
export.request
```

As ferramentas disponíveis vêm de um registro comum com schema, unidade,
suporte no renderer, pós-condições, inversas e compatibilidade de exportação.
Uma propriedade desconhecida ou ainda não desenhada pelo motor não pode ser
aceita como alteração bem-sucedida.

### Ferramentas de edição vetorial para o agente

O catálogo deve crescer por módulos, com operações reais e verificáveis:

| Domínio | Ferramentas propostas |
| --- | --- |
| Caminhos | Criar/editar curvas Bézier, mover pontos e alças, fechar caminho, suavizar e simplificar. |
| Geometria | Unir, subtrair, intersectar, expandir contorno e criar offsets. |
| Organização | Agrupar, alinhar, distribuir, duplicar, transformar e reorganizar camadas. |
| Tipografia | Editar runs/parágrafos, tracking, altura de linha, fontes e texto em caminho. |
| Aparência | Preenchimentos, gradientes, bordas, cantos, máscaras, blur, blends e Blend If. |
| Imagens | Buscar/importar Pexels, substituir, recortar, posicionar ponto focal e ajustar aparência. |
| Composição | Criar/redimensionar pranchetas, aplicar constraints e produzir variantes para outros formatos. |

O agente chama essas ferramentas por IDs e parâmetros semânticos. Os
algoritmos correspondentes vivem no núcleo, compartilhados com a edição
manual. Não apresentar nomes de ferramentas ainda inexistentes como se já
fossem executáveis; disponibilidade vem do registro de capacidades.

Regras atuais de apresentação, como fonte limitada a 6–96 pt ou gráfico com
35% da página, deixam de ser regras universais de validade. Podem existir como
recomendações de um preset, separadas das capacidades do documento gráfico.

O agente mantém uma tarefa com briefing acumulado, alvo por ID, autorizações,
pergunta pendente, etapas, versão e orçamento. Isso evita repetir “vou criar”
e perder “gráfico no slide 4” entre perguntas. Dados fictícios explicitamente
autorizados são identificados como ilustrativos no escopo correspondente.

Criação e edição usam operações completas em pequenos lotes. Cada commit
versionado emite evento, atualiza o canvas e registra o que mudou. JSON parcial
não entra no documento. Parar preserva commits; retomar usa o cursor e a versão
atual; desfazer possui limites claros inclusive no nascimento de um projeto.

O progresso distingue preparação, mudança salva, cena renderizada e inspeção
visual. O agente textual não deve declarar que viu pixels com base apenas no
JSON. Uma etapa multimodal pode analisar renders quando necessária, com orçamento.

## Infraestrutura e build

| Componente | Papel proposto |
| --- | --- |
| PostgreSQL | Fonte persistente dos projetos, permissões, versões, operações e tarefas. |
| Armazenamento de objetos | Imagens, fontes, snapshots maiores e arquivos exportados. |
| Redis | Cache, presença, coordenação e filas conforme necessidade; histórico durável permanece no armazenamento persistente. |
| PocketBase | Pode preservar a autenticação já integrada ao OutDeck, com responsabilidade separada do documento principal. |

PocketBase utiliza seu próprio SQLite embutido, não PostgreSQL. O código atual
do OutDeck já usa PocketBase para OAuth e validação de identidade. Evitar
manter duas fontes de verdade para os mesmos documentos e histórico.

Rspack compila/empacota a camada JavaScript/TypeScript. Cargo compila o núcleo
Rust para os destinos WASM e nativo. Bazel pode coordenar o grafo multilíngue,
artefatos e cache quando essa complexidade justificar sua adoção. Nenhuma
troca de bundler/build é pré-requisito para implementar uma ferramenta do
agente ou melhorar a renderização em tempo de execução. O frontend atual usa
Vite; medir o build antes de decidir uma migração para Rspack/Bazel.

## Migração e ordem de trabalho

1. **Novo contrato de documento:** pranchetas independentes, árvore de nós,
   unidades, fontes e assets; adaptador determinístico para os decks v2,
   preservando conteúdo, IDs quando possível e checkpoint original.
2. **Prova visual independente:** o mesmo projeto com pranchetas de tamanhos
   distintos aparece no canvas e exporta PNG e PDF sem gerar PPTX. Comparar
   tipografia, curvas, máscaras, blur e blends para escolher o backend.
3. **Editor operacional:** propriedades reais, camadas, grupos, multisseleção,
   paths, texto e Pexels. Cada recurso entra junto no documento, motor, painel
   e ferramentas do agente.
4. **Agente construtor:** criar/editar progressivamente tanto uma apresentação
   quanto um post ou carrossel, com estado persistido e resultado verificável.
5. **Adaptadores completos:** JPEG/WebP, SVG e PPTX híbrido, verificando as
   decisões de compatibilidade por região e mantendo o original editável.

As interfaces do renderer/exportadores devem ser desenhadas desde a etapa 1,
mesmo que as saídas sejam implementadas em sequência. Não manter um caminho
definitivo PDF/PNG dependente de PowerPoint durante a migração.

## Primeiro marco de aceite

Um documento nativo contém uma composição de apresentação, um post e uma peça
vertical, com tamanhos independentes. Texto, paths, imagem, cantos, gradiente
e um efeito de composição podem ser editados manualmente e pelo agente.

O canvas e as exportações PNG/PDF representam esse documento sem criar PPTX.
Ao exportar PPTX depois, o adaptador preserva o que pode ser nativo e compõe
o restante. O projeto original continua completo e editável.

Testar essa arquitetura com fixtures locais e referências visuais, sem IA.
Reservar poucas tarefas reais para a aceitação do agente. Esta revisão de
planejamento não consumiu Workers AI nem alterou a produção.

## Referências

- [Skia: CanvasKit e WebAssembly](https://docs.skia.org/docs/user/modules/canvaskit/)
- [Skia: backend PDF e limitações](https://docs.skia.org/docs/user/sample/pdf/)
- [wgpu: Rust nativo e WebAssembly](https://wgpu.rs/)
- [W3C: WebGPU](https://www.w3.org/TR/webgpu/)
- [W3C: WGSL](https://www.w3.org/TR/WGSL/)
- [PocketBase: banco de dados e responsabilidades](https://pocketbase.io/faq/)
- [Rspack: papel do bundler](https://www.rspack.org/guide/start/quick-start)
- [Bazel: sistema de build](https://bazel.build/basics)
- [Auditoria e casos de diálogo anteriores](editor-agent-v3.md)
