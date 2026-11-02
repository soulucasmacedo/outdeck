# OutDeck: editor completo e agente com execução verificável

Status: diagnóstico e proposta anteriores. A direção de produto foi substituída
em 01/11/2026 por [Estúdio de design independente de formato](design-studio-architecture.md).
A premissa anterior de priorizar apresentações não se aplica à nova arquitetura.
Data: 31/10/2026, horário de Brasília.
Revisão: 01/11/2026, com os casos reais de criação, bordas, foto e gráfico.

## Decisões e restrições

- Decisão do usuário: priorizar um editor completo, com exportação híbrida.
  Textos e objetos comuns permanecem editáveis no PowerPoint; regiões com
  efeitos complexos podem ser exportadas como imagem. O documento original
  continua editável no OutDeck.
- Preservar a separação das contas Workers AI do chat e da geração no n8n.
- Evitar consumo desnecessário de IA. Esta investigação foi uma auditoria
  local e consulta à documentação, sem inferência ou alteração em produção.
- Premissa de escopo: apresentações continuam sendo o primeiro produto.
  Um editor genérico de peças gráficas pode reutilizar a base posteriormente.

## Diagnóstico confirmado

| Problema | Evidência no código | Consequência |
| --- | --- | --- |
| Conversar bloqueia executar mesmo com pedido explícito | `api/src/services/agent.ts:439`, `459`, `512` | A chamada de IA acontece e o resultado não pode criar/editar por contrato. |
| Propriedades desconhecidas podem ser persistidas | `packages/deck-model/src/commands.ts:108`, `118`, `327` | `style.blend_mode` pode ser salvo sem alterar a cena renderizada. |
| A confirmação não verifica o resultado solicitado | `api/src/services/agent.ts:538`, `551`; `api/src/services/documents.ts:133` | Salvar comandos não demonstra que a alteração desejada aconteceu. |
| Pexels existe, mas não é ferramenta do agente | `api/src/routes/media.ts:228`, `277`; `api/src/services/agent.ts:73` | O agente só recebe referências das imagens já presentes no deck. |
| Propriedades existentes não são expostas por completo | `packages/deck-model/src/types.ts:47`, `59`, `77`; `studio/Inspector.tsx:111` | Cantos, tratamento e substituição de imagens ficam incompletos no painel e no contexto do agente. |
| Raios têm semântica diferente no canvas e no export | `engine/src/draw.rs:574`; `processor/src/pptx/design-elements.ts:153` | O mesmo valor pode produzir aparências diferentes. |
| Sombras são exportadas, mas não chegam à cena | `types.ts:19`; `packages/deck-model/src/scene.ts:83` | O canvas não representa todo o documento. |
| Verificação de layout cobre principalmente gráficos | `api/src/services/agent.ts:255` | Faltam verificações gerais de texto, imagens, efeitos e resultado visível. |

Outras diferenças: fundo de texto ignora raio no canvas; imagens têm defaults
de raio distintos; grayscale e repetição de textura não possuem paridade.
As referências de processor acima ficam sob `ops/reference-v4/processor/src/`.

A base útil já existe: documento versionado, IDs estáveis, comandos, controle
de versão concorrente, histórico/desfazer, cancelamento, retomada e WebGL2.

## Construção incremental e tarefa persistida

O histórico fornecido pelo usuário passa a ser uma especificação de aceite:

| Pedido observado | Comportamento esperado |
| --- | --- |
| Criar oito slides de teste; depois “pode criar” | Executar com os dados disponíveis e pressupostos explícitos; não encerrar repetindo a promessa. |
| Mais moderno, feliz e descontraído; escolher creator_portfolio | Atualizar o briefing visual acumulado e aplicá-lo ao documento. Não perguntar novamente o que já foi informado. |
| Arredondar cards do slide 1 | Localizar os objetos que realmente desenham os cards, alterar a primitiva e o raio efetivos e verificar a cena. |
| Foto do slide 1 inteira ao fundo, esmaecida | Ajustar cover, geometria, ordem e esmaecimento. Diferenciar transparência, overlay e blur; não afirmar desfoque se apenas aplicou uma sobreposição. |
| Acrescentar gráfico; slide 4; inventar valores para exemplo | Manter a tarefa pendente entre as três mensagens, criar o gráfico no slide 4 e identificar os dados como ilustrativos. |

O texto da conversa não contém os comandos executados, portanto não permite
atribuir cada falha visual a um patch específico. O código permite esses
modos de falha: `reply` pode encerrar criação sem `generate`; resposta vazia
de comandos pode virar a frase genérica “Podemos explorar...”; o prompt
proíbe inventar números sem distinguir demonstração autorizada de fatos.

### Documento primeiro

A arquitetura JSON → cena → Rust/WASM → WebGL já está presente. A criação
interativa deve usar a mesma API de operações que a edição, sem aguardar um
deck inteiro ser exportado para começar a mostrar o documento.

1. Inicializar um rascunho JSON de forma idempotente, sem exigir uma revisão
   prévia. Hoje `loadDocument` exige revisão quando o documento não existe.
2. Criar o roteiro e IDs estáveis para os oito slides. Podem aparecer como
   esqueletos enquanto o conteúdo é construído.
3. Produzir operações por slide ou bloco visual coerente: fundo, título,
   imagens, cards e gráfico. Aceitar somente operações completas e validadas.
4. Aplicar a transação, registrar o recibo e transmitir a nova versão.
5. O frontend atualiza o documento; o Rust/WASM renderiza a cena correspondente.
6. Exportar o documento salvo quando solicitado, preservando a decisão híbrida.

O modelo trabalha com o JSON semântico do editor e IDs estáveis. Triângulos,
buffers, texturas e detalhes do shader ficam na adaptação para o renderer.
Referências visuais orientam a composição; não devem limitar o agente a
escolher entre alguns templates fixos.

Pexels, gráficos e efeitos continuam como capacidades explícitas. O n8n pode
continuar executando jobs de fundo, mas o documento não deve depender da
conclusão do deck inteiro para aparecer. Manter o roteamento separado de
contas de conversa e geração também no novo executor.

### Memória de trabalho

Além do histórico de mensagens, persistir uma tarefa com objetivo, escopo,
briefing acumulado, pergunta pendente, autorizações, cursor de execução,
versão esperada e orçamento. Não armazenar raciocínio privado do modelo.

Exemplo conceitual após “no 4º slide” e “invente valores apenas para exemplificar”:

```json
{
  "goal": "insert_chart",
  "target_slide_id": "slide-4",
  "data_policy": {
    "mode": "illustrative",
    "authorized": true,
    "label": "Dados fictícios — demonstração"
  },
  "status": "ready"
}
```

O alvo é resolvido para ID, não mantido apenas como índice. A autorização vale
para esse gráfico. O dataset gerado é persistido para não mudar a cada retomada.
Fatos e indicadores reais permanecem preservados. Uma nova mensagem compatível
atualiza a tarefa; não cancela automaticamente o trabalho anterior.

Estados: `collecting → ready → executing → verifying → completed`, com
`awaiting_input`, `paused`, `blocked` e `failed` quando aplicável. Uma tarefa
pronta precisa avançar por ação ou apresentar um bloqueio concreto. Promessa
sem operação não pode contar como execução concluída.

### Streaming e recibos

Streaming de texto e streaming de ações são coisas distintas. Não aplicar
JSON incompleto vindo token por token. Cada evento de alteração deve conter
um lote fechado, validado e identificável.

Recibo proposto: `task_id`, `step_id`, `operation_id`, `base_version`,
`new_version`, `actual_changes`, `postconditions`, `scene_hash` e `render_status`.
Separar “salvo” de “renderizado” e de “inspecionado visualmente”. O modelo
textual não deve afirmar ter visto pixels com base somente no JSON.

O frontend já recebe `document` via SSE e atualiza o canvas. O primeiro
incremento pode confirmar um slide por vez. Para blocos dentro de um slide,
adicionar cursor interno e idempotência por lote: hoje o plano avança
`next_step` a cada aplicação, assumindo uma aplicação por slide.

Parar preserva os lotes confirmados e descarta apenas prévias. Reconectar
reconcilia a versão salva e o cursor; retomar não recria o que já foi concluído.
Permitir acompanhar o slide em construção sem roubar a câmera do usuário
quando ele estiver inspecionando outra região.

A criação partindo de zero exige uma política de undo explícita: a inversa
de `slide.add` é `slide.delete`, mas a regra atual `LAST_SLIDE` impede apagar
o último slide até no undo interno. Usar restauração do checkpoint vazio ou
um bootstrap fora do turno, em vez de deixar o histórico quebrado.

### Primeiro recorte completo

Rascunho vazio → oito slides aparecendo progressivamente → alteração visível
dos cards do primeiro slide → foto ao fundo com esmaecimento correto → gráfico
ilustrativo no slide 4 → parar/retomar/desfazer → exportar a versão salva.

Isso prova a arquitetura antes de adicionar toda a composição avançada. A
validação padrão usa fixtures e provider simulado, inclusive para o diálogo
fornecido; a aceitação com IA real fica pequena e separada. Usar lotes pequenos
de slides em uma chamada quando fizer sentido, sem exigir uma chamada de IA
por objeto, e aplicar um limite global de reparos por tarefa.

## Contrato comum de capacidades

Criar um registro único para cada propriedade e operação contendo:

- tipos de objeto compatíveis, unidade, limites e valor padrão;
- schema dos argumentos e condição que demonstra sucesso;
- suporte no canvas, PDF/prévias e PPTX (`native`, `raster` ou `unsupported`);
- função de aplicação, inversão/desfazer e regras de composição.

Inspector, ferramentas do agente, validação e exportação consultam esse
registro. Uma propriedade sem suporte não pode receber um recibo de sucesso.
Novos patches serão estritos; a migração de documentos antigos deve preservar
conteúdo e metadados legados, sem descartá-los silenciosamente.

Padronizar unidades e defaults antes dos efeitos novos. A interface pode usar
px, %, graus e pt; a conversão para o documento precisa ser explícita e única.

## Agente

Fluxo: interpretar pedido e contexto → ler o necessário → usar ferramentas →
validar uma prévia → aplicar uma transação → conferir resultado → responder.

Um chat unificado interpreta conversa e pedidos explícitos. A restrição de
somente leitura fica em uma opção claramente chamada **Somente analisar**.
Esse bloqueio deve ser informado localmente antes de consumir IA quando o
pedido for um comando explícito reconhecido.

Regex/parser local entra em atalhos fechados, como cores, números de slides,
unidades e ações inequívocas sobre a seleção. Deve respeitar negações,
condicionais e escopo. Pedidos contextuais como “igual ao anterior”, “faça
isso” ou “mais sofisticado” usam o contexto e a seleção. Evitar um segundo
modelo apenas para classificar todas as mensagens.

Ferramentas propostas:

| Família | Exemplos |
| --- | --- |
| Leitura | `inspect_document`, `inspect_selection`, `get_capabilities` |
| Criação | `create_document`, `add_slide`, `compose_layout` |
| Alteração | `update_properties`, `transform_elements`, `apply_batch` |
| Organização | `group_elements`, `reorder_layers`, `align`, `distribute` |
| Imagens | `search_images`, `import_asset`, `replace_image`, `set_crop` |
| Composição | `set_fills`, `set_strokes`, `set_effects`, `set_blend_if` |
| Verificação | `preview_changes`, `render_region`, `verify_changes` |
| Histórico | `undo_turn`, `redo_turn` |

As ferramentas de composição só serão anunciadas quando o renderer e o
contrato correspondente estiverem prontos. O transporte atual precisa ser
ampliado para chamadas de ferramentas e seus resultados; hoje consome JSON
de propostas. O GPT-OSS 120B no Workers AI informa suporte a function calling.

O contexto inclui seleção por IDs, slide em foco, propriedades relevantes,
resumo do documento e a última proposta ainda válida. O agente recupera
detalhes sob demanda, em vez de reenviar o deck inteiro e todos os catálogos.
Pedidos para uma seleção não devem modificar objetos fora dela. Edição manual
não vira trava implícita; travas explícitas continuam sendo respeitadas.

Layout recorrente, alinhamento e distribuição devem ser calculados por código.
Aplicações em lote usam uma transação e um único desfazer por pedido. A versão
é conferida antes do commit; alterações concorrentes exigem nova leitura do
escopo afetado. Mudança nula não deve avançar versão ou ser anunciada como
edição concluída.

## Tempo real e verificação

Reutilizar o streaming existente, separando texto natural de eventos de ação:
`tool.started`, `tool.result`, `patch.preview`, `patch.committed`,
`verification` e `done`. A prévia deve ser marcada como provisória; o commit
produz recibo com IDs, propriedades efetivamente alteradas e versão.

A resposta final deriva desse recibo e das pós-condições do pedido. Remover
obrigações de citar famílias/alternativas ou concluir sempre com uma frase
fixa. O progresso mostra ações reais e permite parar ou desfazer o pedido.

Verificação barata: estado, diferença efetiva, bounds de texto, recortes,
contraste calculável e invariantes. Sobreposição intencional deve ser
representada no modelo, em vez de proibir toda composição em camadas.
Análise semântica de pixels exige uma etapa multimodal dedicada; o modelo
atual é textual. Usá-la somente quando acrescentar valor, com orçamento.

Playwright serve para testes da interface, screenshots, traces e reprodução
de falhas. A execução principal do agente usa as mesmas operações do editor,
com IDs e resultados estruturados. Capturar a tela sozinho não fornece visão
ao modelo textual.

## Editor e propriedades

| Área | Recursos propostos |
| --- | --- |
| Canvas | Seleção múltipla, seleção por área, guias, snapping, alinhamento/distribuição, clipboard, duplicação e texto inline. |
| Camadas | Árvore, nomes, grupos, visibilidade, travas, ordem e seleção por IDs estáveis. |
| Layout | Frames, restrições, grades e organização automática com regras explícitas. |
| Aparência | Quatro cantos independentes, preenchimentos sólidos/gradientes/imagens, bordas configuráveis, sombras e blur. |
| Imagens | Pexels no Estúdio, busca e filtros, biblioteca do projeto, inserir/substituir, crop, ponto focal e ajustes não destrutivos. |
| Texto | Fonte, peso, espaçamento, altura de linha, margens, alinhamento e indicação de overflow. |
| Gráficos | Edição direta de dados, séries, rótulos e acabamento, sem depender só do chat. |
| Composição | Blend modes, máscaras, clipping, isolamento de grupos e Blend If. |

Os controles serão contextuais, com seções expansíveis e prévia durante o
arrasto. Muitas propriedades não devem exigir uma chamada de IA. O agente
usa exatamente as mesmas funções disponíveis para a edição manual.

Pexels: aproveitar busca/importação já existentes, com filtros por orientação
e cor, cache, metadados de autoria, persistência do asset e recorte independente
do arquivo original. Buscar candidatos em lote evita consultas repetidas.

## Compositor e exportação híbrida

Adicionar uma árvore de grupos/frames com transformações locais, clipping,
isolamento e efeitos ordenados. Evoluir o contrato WASM/WebGL para passes de
composição e superfícies intermediárias; o blend alfa normal atual não
implementa multiply, screen ou Blend If.

Implementar primeiro modos comuns (multiply, screen, overlay etc.) e máscaras.
Blend If vem depois: limiares da camada atual e das camadas inferiores,
luminosidade/canais e transições suaves. Ele depende de leitura do fundo,
portanto não é apenas mais um campo no inspector.

Na exportação, objetos compatíveis permanecem nativos. Uma região que depende
do fundo deve incluir as camadas necessárias à composição, para não mudar de
aparência ao rasterizar. Preservar resolução, transparência e ordem, evitando
renderizar o slide inteiro quando uma região menor for suficiente.

Hoje PDF e prévias vêm do PPTX via LibreOffice/Poppler. A evolução precisa
verificar a paridade entre o compositor de referência, esse caminho e o
canvas. Miniaturas devem representar o renderer real, não aproximações DOM.
A escolha de trocar o motor ou ampliar o WebGL atual depende de um protótipo
local de composição e medidas de fluidez, memória e fidelidade.

## Entregas e critérios de aceite

| Etapa | Resultado verificável |
| --- | --- |
| 1. Execução confiável | Pedido explícito executa; consulta permanece consulta; alvo e seleção corretos; sem sucesso falso; parar/desfazer funcionam. |
| 2. Contrato e paridade | Campos novos estritos; raios/sombras e defaults equivalentes; controles existentes expostos; documentos antigos preservados. |
| 3. Editor operacional e Pexels | Inserir/substituir imagens pelo painel e pelo agente; crop, cantos, camadas, multisseleção e grupos; um desfazer por ação. |
| 4. Composição avançada | Blend modes, máscaras e depois Blend If, com propriedades no painel e ferramentas do agente. |
| 5. Exportação e acabamento | Regiões complexas compostas corretamente; objetos comuns editáveis; prévias coerentes e validação visual automatizada. |

As ferramentas do agente acompanham cada etapa do editor; não ficam para uma
integração posterior. O primeiro pacote deve combinar correção de intenção,
recibos verificados e uma operação real de imagem/propriedade já suportada.

Cenário de aceite completo: “Neste slide, busque uma foto de arquitetura
minimalista no Pexels, substitua a imagem selecionada, ajuste o recorte,
arredonde os cantos e aplique multiply com 40% de opacidade, mantendo o texto.”
Conferir alvo, asset persistido, propriedades, render e desfazer. Acrescentar
casos negativos: “não altere”, “como ficaria se...” e seleção inexistente.

Testes padrão usam fixtures, provider simulado e Playwright sem IA. Testes
reais do modelo ficam separados e explícitos, com poucas tarefas de aceite.
Orçamento por pedido cobre chamadas, tokens e reparos, inclusive tentativas
internas; não multiplicar reparos por slide sem um limite global.

## Referências consultadas

- [Workers AI: GPT-OSS 120B e function calling](https://developers.cloudflare.com/workers-ai/models/gpt-oss-120b/)
- [Pexels: documentação da API](https://www.pexels.com/api/documentation/)
- [Playwright: Trace Viewer](https://playwright.dev/docs/trace-viewer)
- [Adobe: composição e Blend If](https://www.adobe.com/learn/photoshop/web/compositing)
- [MDN: operações de composição do canvas](https://developer.mozilla.org/en-US/docs/Web/API/CanvasRenderingContext2D/globalCompositeOperation)
