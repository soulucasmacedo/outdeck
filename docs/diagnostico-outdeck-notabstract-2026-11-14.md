# OutDeck e NotAbstract — diagnóstico e plano de evolução

Data: 14/11/2026. Base examinada: `fix/conversational-design-experience`,
revisão local `e8eebec`, com alterações pré-existentes no agente e em documentos.
Essas alterações foram preservadas. Esta análise cobre código, contratos,
documentação, recursos visuais e verificações locais sem executar IA. Não é uma
garantia de que todos os defeitos foram encontrados: não houve avaliação de
produção em tempo real, carga, colaboração, WebGPU real ou PowerPoint nesta rodada.

## Arquitetura e ponto de partida

O OutDeck tem dois editores e dois modelos distintos. O estúdio de apresentações
usa `packages/deck-model`, motor em `engine/` e o processor para PPTX/PDF. O
Design Studio usa `packages/design-model`, núcleo transacional em `design-core/`,
renderer em `design-renderer/` e exportador em `design-export/`. Seu contrato é
`outdeck.design/1`, com pranchetas independentes, cenas, recursos e operações
versionadas. O backend guarda documento, histórico e recibos. O frontend é
`pptx-studio/apps/web/src/design/`.

Essa separação é uma base melhor para o objetivo de um editor de design geral,
mas a existência de dois caminhos exige decisões explícitas de migração e
fidelidade. Um recurso só está realmente entregue quando tem semântica no
documento, edição, desenho, histórico e exportação. Um botão isolado não basta.

O Design Studio depende da flag `DESIGN_STUDIO_ENABLED`, migration, binário
do núcleo e WASM. O build web local pode passar usando arquivos gerados já
presentes; um checkout limpo precisa reconstruí-los. Ver
`docs/plans/design-studio-local.md` e `.github/workflows/ci.yml`.

## Achados principais

| Prioridade | Achado e evidência | Consequência e próximo passo |
| --- | --- | --- |
| P0, corrigido parcialmente | A lista de camadas usava ordenação diferente do núcleo quando havia empate de `z_index`; agrupar irmãos intercalados e desagrupar em outra posição podiam mudar a sobreposição. Ver `design-core/src/lib.rs` e `src/design/DesignWorkspace.tsx`. | A lista acompanha o motor; há comandos transacionais de ordem e proteção contra agrupamentos que mudariam a aparência. A renumeração de empates bloqueia a operação quando exigiria alterar camadas travadas. |
| P1, corrigido | O renderer marcava todos os assets de imagem como ausentes mesmo quando não eram usados; o canvas buscava também imagens de camadas ocultas. Substituir uma imagem podia deixar um asset antigo no registro e provocar aviso falso. | `visibleResourceIds` limita a busca e os diagnósticos aos nós visíveis e seus ancestrais; o aviso específico é limpo quando o problema deixa de existir. |
| P1, corrigido | Uma imagem inserida recebia sempre `z_index: 1`, podendo aparecer atrás de conteúdo existente. | A imagem nova é colocada acima das camadas raiz da prancheta. Casos extremos de índice máximo ainda precisam de uma operação de ordenação própria. |
| P1, corrigido | O hit test respeitava a visibilidade, mas não ignorava nós bloqueados: uma camada bloqueada podia ser o primeiro alvo sob o ponteiro. | O teste de seleção agora atravessa objetos bloqueados e grupos bloqueados, com verificações nativas; a integração em navegador depende do WASM recompilado. |
| P1 | O canvas clona o documento no arrasto e volta a serializar documento e recursos para o WASM (`DesignCanvas.tsx`, `design-renderer/web/renderer.ts`). O renderer ainda não tem cache completo de tiles. | Medir latência, memória e tamanho de cenas; migrar prévias para atualizações incrementais e usar cache/culling por região. Não inferir capacidade profissional a partir de um documento pequeno. |
| P1 | O `.outdeck` é JSON com referências à biblioteca, não um pacote portátil com imagens e fontes (`design-export/README.md`). | Um arquivo reaberto fora do workspace pode ficar sem recursos. Criar pacote com manifesto, hashes, licenças e assets, com importação validada e limites de tamanho. |
| P1 | A migração de `deck/2` preserva origem e itens não convertidos como `legacy`, mas o renderer rejeita o que não consegue representar (`packages/design-model/src/migrate.ts`, `design-renderer/README.md`). | Não prometer equivalência visual ao importar. Construir relatório por elemento, prévia comparativa e conversores incrementais para gráficos, formas e fontes. |
| P1 para expansão externa | `api/src/routes/designs.ts` lista designs autenticados do workspace e `readDesign` lê por ID; a escrita verifica responsável/admin. O README descreve leitura compartilhada e ausência de isolamento entre empresas. | Trata-se da política interna documentada, não de isolamento multitenant. Antes de atender organizações independentes, definir e testar fronteiras de leitura, mídia, exportação, histórico e administração por organização. |
| P1 | A exportação PPTX rasteriza o prefixo necessário até a última camada complexa, preservando o fundo real (`design-export/src/pptx.rs`). Fontes não são incorporadas. | A aparência pode ser preservada à custa de editabilidade; informar e medir por formato, inclusive quando uma textura semitransparente cobre camadas abaixo. Homologar no PowerPoint. |
| P1 | O canvas não oferece edição direta de texto, seleção por caixa, atalhos de editor, caneta interativa, guias e snapping no novo caminho. A inserção de Bézier cria uma curva predefinida; o painel expõe pontos numericamente. | Priorizar manipulação direta, texto/IME, atalhos e snapping antes de ampliar a quantidade de botões. Usar as ideias do NotAbstract como referência e testar transformações aninhadas. |
| P1 | O recorte é documentado como fração normalizada, mas o núcleo verifica apenas a validade geral do frame (`design-core/src/lib.rs`); o painel aceita números sem uma indicação visual do recorte. | Definir e validar limites e comportamento fora da imagem; criar manipulação visual, estados inválidos compreensíveis e comparação canvas/exportação. |
| P2 | O backend de exportação admite mais opções do que o painel apresenta, como dimensões e fundo para formatos compatíveis (`design-export/README.md`, `ExportPanel.tsx`). | Expor controles e prévia com limites e avisos por formato, sem oferecer combinações que o formato não suporta. |
| P2 | O renderer declara sRGB, ausência de CMYK/ICC, shaping/quebra de texto parcial e limites de memória; composição de grupos, clipping e filtros é híbrida CPU/GPU. | São restrições reais, não defeitos resolvidos por aparência. Criar corpus de fidelidade tipográfica, vetorial e de impressão e medir em múltiplos dispositivos. |
| P2, parcialmente corrigido | O projeto possui documentação histórica de fases e caminhos antigos; o README principal não mapeava os novos pacotes com a mesma clareza. | O README recebeu o mapa e a referência de ativação. Manter requisitos, artefatos e estado de publicação por revisão atualizados. |

Há ainda um diagnóstico anterior da estação original, de 13/11/2026,
que descreve observações de produção e reproduções simuladas feitas em outra
rodada. Ele identifica, entre outros, divergência entre a revisão publicada e a
local, limitações de composição e de observabilidade. Esses dados são históricos:
nesta rodada não foram verificadas inferência, cota, estado atual da VPS ou release
implantada. Não se deve tratar `/health` como teste de qualidade da IA.

## NotAbstract: o que vale aproveitar

O projeto antigo tem um editor React/Konva, store Zustand, workers e uma grande
biblioteca de componentes. Há 418 PNGs de textura em `client/public/assets/textures/transparent/`
(cerca de 14 MB), além de ferramentas e testes de regressão. Os exemplos abaixo
são fontes de produto e comportamento, não prova de que cada ferramenta antiga
esteja completa ou correta.

| Ideia | Referência no NotAbstract | Adaptação proposta ao OutDeck |
| --- | --- | --- |
| Texturas repetíveis e materiais | `client/src/data/assetLibrary.ts`, `CanvasPattern.tsx`, `Sidebar/SidebarPro.tsx` | A primeira seleção foi integrada como camada de imagem compatível com exportação. Evoluir para preenchimento repetível nativo, escala/rotação/offset não destrutivos e créditos por recurso. |
| Guias, alinhamento e distribuição | `utils/snapping.ts`, `utils/advancedSnapping.ts`, `DynamicMeasurements.tsx` | Usar geometria resolvida e zoom para limiares; incluir rotação, grupos, distâncias iguais e snapping opcional. A função antiga recebe `rotation`, mas os cálculos apresentados usam caixas sem rotação; não copiá-la como está. |
| Caneta, nós e operações booleanas | `tools/PenTool.tsx`, `tools/VectorEditMode.tsx`, `utils/booleanOperations.ts` | Portar a experiência de criação/edição; definir operações geométricas no núcleo com inversas, caminhos compostos e testes. No código antigo, interseção com o segundo conjunto vazio retorna o primeiro e falhas podem retornar o original: não aceitar esses fallbacks como sucesso. |
| Propriedades contextuais e multisseleção | `PropertyPanel/`, `FloatingToolbarV2.tsx`, `QuickPositionPanel.tsx` | Agrupar controles por intenção, indicar valores mistos e aplicar operações atômicas em seleção. Preservar proteção, hierarquia e histórico. |
| Cor, gradiente e composição | `ColorPickerPro.tsx`, `GradientEditor.tsx`, `blendIfCore.ts`, `ClippedGroup.tsx` | Melhorar editor visual de gradientes e controles de Blend If já existentes; manter equivalência CPU/GPU/exportação e avisos quando houver rasterização. |
| Layout automático | `utils/autoLayoutEngine.ts`, `autoLayoutTask.ts`, `services/autoLayoutService.ts` | Introduzir contrato de layout no documento e resolução determinística, com limites, versionamento e proteção contra respostas antigas de worker. |
| Navegação em documentos grandes | `Minimap.tsx`, `viewportCulling.ts`, `ZoomControls.tsx` | Adicionar minimapa, enquadramento e cache de limites, usando transformações da cena nativa e medindo o impacto em projetos grandes. |
| Produtividade | `CommandPalette.tsx`, `hooks/useKeyboardShortcuts.ts`, `BatchEditor.tsx` | Paleta de comandos, atalhos configuráveis, alinhamento e edição em lote com ações acessíveis por teclado e histórico transacional. |
| Recuperação e conflitos | `singleFlightSaveQueue.ts`, `projectRevision.ts`, `ConflictResolutionModal.tsx` | Aproveitar o desenho de fila e recuperação para melhorar a experiência de conflito/estado offline, mantendo o CAS e os recibos do OutDeck como fonte de verdade. |
| Filtros de imagem | `imageFiltersCore.ts`, `webglFilters.ts`, `AdvancedImageEditor.tsx` | Selecionar ajustes verificáveis, representar parâmetros de forma não destrutiva e comparar pixels entre canvas e exportação; evitar duplicar semântica em React, GPU e servidor. |

Há implementações paralelas e arquivos grandes no NotAbstract, como `SidebarPro.tsx`
e `UnifiedViewport.tsx`; copiar esses componentes inteiros traria acoplamento
Konva, dependências e divergência com o núcleo Rust. A migração deve ser feita
por capacidades pequenas, com contratos e testes de resultado.

## Texturas desta entrega

Foram incorporados oito arquivos de Atle Mo, selecionados da biblioteca antiga,
com autoria e licença conservadora CC BY-SA 3.0 em
`pptx-studio/apps/web/public/design-textures/ATTRIBUTION.txt`. As cópias foram
comparadas por hash com as versões de Transparent Textures. O catálogo fornece
busca, escala e opacidade, além de aceitar imagens locais como padrões. A
aplicação gera uma imagem PNG repetida e a insere por transação como camada.
Os recursos incluídos registram autoria, origem, licença e adaptação; para um
arquivo local, registra-se o nome original sem presumir autoria ou licença.

Essa solução usa o modelo e os exportadores atuais, mas não é ainda um
preenchimento repetível nativo: a escala precisa ser escolhida antes da inserção;
a imagem gerada tem limite de 3 milhões de pixels e 4096 px por lado; redimensionar
a camada estica a imagem. Projetos `.outdeck` continuam vinculados ao storage.
A textura sobreposta pode exigir rasterização de camadas no PPTX. Os demais
arquivos do NotAbstract podem ser escolhidos localmente e precisam de revisão
individual de origem e créditos antes de serem distribuídos com o produto.

## Ordem recomendada de implementação

1. **Integridade e experiência básica:** seleção que atravessa bloqueios, operação
   de ordem com inversa, manipulação de texto/IME, estados de erro e conflito,
   testes com duas abas e build reproduzível de todos os componentes.
2. **Fundamentos de design:** snapping transformado, guias e distribuição,
   seleção por caixa, caneta/edição de nós e operações booleanas transacionais.
3. **Materiais e composição:** padrão nativo com repetição, editor de gradientes,
   máscaras e filtros com a mesma semântica no canvas e nos exportadores.
4. **Escala e portabilidade:** atualização incremental, cache/tiles, benchmarks,
   arquivo de projeto autocontido, recuperação de recursos e análise de fidelidade.
5. **Expansão profissional:** tipografia complexa, perfis de cor/impressão,
   colaboração e isolamento organizacional, com critérios mensuráveis por caso.

Cada etapa deve especificar modelo, validação, histórico, proteção, desenho,
exportação e acessibilidade. Para alegar qualidade comparável a ferramentas
profissionais será necessário avaliar tarefas reais, desempenho e fidelidade,
não apenas a aparência do editor.

## Verificações desta rodada

- Build TypeScript/Vite do frontend e build TypeScript da API: aprovados.
- `packages/design-model`: teste de migração aprovado; `packages/deck-model`:
  13 testes aprovados.
- `api/scripts/test-design-exports.cjs`: cinco verificações de versão, integridade,
  concorrência e resolução de recursos aprovadas com fixtures locais.
- Testes de ordenação e recursos visíveis do frontend: aprovados.
- Smoke local com navegador, WASM e binários nativos já presentes: edição,
  arrasto, histórico, texturas incluída e local, e proteção de agrupamento,
  com o trecho do agente desativado. O PNG com textura foi comparado por pixels;
  SVG, PDF, PPTX e `.outdeck` foram gerados e tiveram estrutura básica ou
  metadados verificados, sem homologação visual em cada aplicativo de destino.
- As tentativas iniciais de `cargo test` usaram o toolchain MSVC padrão e não
  compilaram por ausência de `link.exe`; não contar essas suítes como aprovadas.
  Os binários nativos pré-existentes não demonstram um build Rust limpo nesta máquina.

Não foi feita chamada de modelo, teste de IA, deploy, migration ou alteração na VPS.
