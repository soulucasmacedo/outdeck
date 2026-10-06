# OutDeck — relatório completo de validação

**Data:** 04/10/2026, horário de Brasília.  
**Último retrato da VPS:** 23:15:56 BRT — 05/10/2026 02:15:56 UTC.  
**Ambientes:** código em `F:\OutDeck\outdeck`; VPS `72.61.57.45`; plataforma `https://outdeck.figueira.cloud`.  
**Versão ativa:** Reference Studio v4, API com a correção do callback SQL.

## 1. Conclusão

**A integração técnica está funcionando. A qualidade e a confiabilidade da geração ainda têm problemas que impedem aprovar o OutDeck como gerador autônomo de apresentações prontas para clientes.**

Foi possível criar uma apresentação pela API pública, passar pelo webhook publicado no n8n, obter copy do Workers AI, revisar um slide, compor, importar mídia, renderizar, persistir a revisão no banco e baixar PDF, PPTX e oito prévias. Depois, excluir essa geração removeu seus arquivos da VPS.

Porém, três tentativas reais recentes continuaram falhando na validação de copy após a revisão. Um deck concluído recebeu uma fotografia de cannabis em uma página sobre revisão humana. Uma etapa posterior ao refinamento também desfez cores corretas e deixou dez números com contraste muito baixo. No novo teste concluído, uma instrução do briefing apareceu no texto final.

| Área | Resultado da auditoria |
| --- | --- |
| API, webhook, callbacks e persistência | Passaram nos cenários executados |
| Biblioteca, histórico e downloads | Passaram pela API; frontend compila e corresponde ao publicado |
| Exclusão com limpeza do armazenamento | Passou no teste completo de uma geração |
| Exportação PDF/PPTX/prévias | Passou nas três amostras analisadas |
| Fontes e repetição de pattern | Funcionam nas amostras; há limites e ajustes de seleção |
| Copy e confiabilidade das novas gerações | Reprovadas como garantia geral: três tentativas reais falharam |
| Seleção de fotografias | Reprovada: imagem sem relação com o tema em entrega concluída |
| Contraste final | Reprovado em números sobre fundo lima |
| Uso automático de todos os recursos avançados | Incompleto no compositor Reference v4 |
| Fidelidade às sete referências | Há famílias inspiradas nelas; fidelidade visual integral não demonstrada |
| Interface em navegador e celular | Não validada visualmente nesta auditoria |

O uso atual deve incluir revisão da apresentação exportada. O status `COMPLETED` confirma o término técnico, mas ainda não comprova qualidade editorial ou visual.

## 2. O que foi efetivamente validado

- Compilação da API com TypeScript: passou.
- Compilação do frontend com TypeScript e Vite: passou.
- 56 canvases locais: oito slides de teste para cada uma das sete famílias.
- 33 cenários funcionais da API: 33 passaram, nenhum falhou após corrigir o transporte interno do próprio teste.
- Uma apresentação existente recuperada: oito páginas, com artefatos baixados e inspecionados.
- Uma nova geração completa de auditoria: oito páginas, com revisão de copy, foto e pattern.
- Um teste direto do renderer: 12 páginas cobrindo gráficos nativos, D3, Three.js, SVG, fotos e textura.
- Inspeção visual das 28 páginas dessas três amostras. As prévias são geradas do PDF pelo Poppler, conforme o código do renderer.
- Integridade dos três arquivos PPTX, conteúdo interno, fontes usadas, objetos nativos e planilhas dos gráficos.
- Quantidade de páginas, formato e fontes incorporadas nos PDFs.
- Comparação SHA-256 de todos os 20 arquivos das duas gerações completas com os metadados persistidos.
- Integridade básica de relacionamentos no banco, permissões de armazenamento, serviços, backups e preservação do workflow anterior.

Esses números descrevem cobertura de testes. Não representam uma taxa de sucesso de todas as apresentações possíveis, nem uma certificação de ausência de defeitos.

## 3. Infraestrutura e ligação API → n8n

### Serviços observados

| Serviço | Imagem | Estado |
| --- | --- | --- |
| API `pptx-api` | `outdeck-api:reference-v4-callback-fix-20261004` | Rodando, saudável |
| Renderer Reference v4 | `outdeck-processor:reference-v4` | Rodando, saudável |
| Renderer anterior | `pptx-processor:artdirection-v3-20261004` | Rodando, saudável |
| n8n | `n8n-n8n` | Rodando; `/healthz` respondeu corretamente |
| PostgreSQL | `ramsrib/pgvector:15` | Rodando, saudável |

O container n8n não tem um healthcheck Docker configurado; sua verificação foi feita pelo endpoint real de saúde. Isso não foi confundido com serviço parado.

**Webhook ativo da API:**

```text
https://n8n.figueira.cloud/webhook/pptx-generate-reference-v4
```

O workflow `outdeckrefv4a1004`, “OutDeck - Reference Studio v4 (7 estilos + refino)”, está ativo, publicado e contém 34 nodes. A geração nova comprovou que a API realmente o chama.

O workflow anterior, `74ecb7f88caa4952`, “OutDeck - Workers AI + Compositor Editorial”, continua ativo e publicado, com 27 nodes e webhook próprio `pptx-generate-cloudflare-editorial`. A comparação com seu backup imutável confirmou que ele permanece inalterado.

O domínio resolveu para `72.61.57.45` na VPS. A aplicação e os downloads autenticados foram acessados por HTTPS. A chave Pexels e as configurações de Cloudinary estão presentes; seus valores não são incluídos neste relatório.

### Correção do erro de callback

O erro informado anteriormente, `inconsistent types deduced for parameter $1`, foi tratado nas duas variantes do UPDATE de status, com conversões explícitas para o enum do PostgreSQL.

Nesta auditoria, as duas consultas compilaram novamente por `PREPARE`, sem executar escrita. Além disso, o node `Status - DISPATCHED` funcionou nas execuções analisadas, e os callbacks de falha registraram corretamente os jobs como `FAILED`.

Um callback tardio enviado para uma geração já concluída foi ignorado, preservando `COMPLETED`. Nos cenários observados, o problema atual passou a ser a copy gerada, e não a antiga incompatibilidade SQL.

**Evidências:** [infraestrutura final](evidence/infrastructure-final.txt), [execução nova](evidence/execution-new-generation.log), [jobs recentes](evidence/latest-jobs.jsonl).  
**Código:** [callback n8n](../../api/src/routes/internal/n8n.ts).

## 4. API, banco e exclusão dos testes

### Comportamentos confirmados

A API retornou os códigos esperados para falta de autenticação, token inválido, identificadores incorretos, consulta Pexels inválida e callback inválido. Biblioteca paginada, filtro de jobs concluídos e detalhe de apresentação com revisão atual e histórico responderam corretamente.

Uma segunda solicitação de geração para uma apresentação já em processamento recebeu `409`, apontando para o mesmo job ativo. Tentativas de excluir o job ou a apresentação durante a geração também receberam `409`.

O upload de uma pequena imagem PNG preservou seus 68 bytes no percurso de envio e recuperação. A configuração pública da plataforma informou corretamente sete famílias, limite de 3–20 slides, até oito assets e upload máximo de 12 MiB. Os limites maiores foram conferidos na configuração; esta auditoria não enviou arquivos de todos os tamanhos possíveis.

### Exclusão e espaço liberado

Depois de concluir a geração criada para a auditoria, sua exclusão pela API:

- apagou dez arquivos registrados;
- liberou **19.591.961 bytes, aproximadamente 18,68 MiB** de artefatos;
- removeu os diretórios próprios de geração e scratch;
- retornou `cleanupPending: false`;
- permitiu excluir a apresentação, que passou a retornar `404`;
- permitiu remover o asset de upload do teste.

As duas mídias importadas exclusivamente por essa amostra — foto e pattern — também foram removidas após o teste direto do renderer. O projeto temporário vazio foi removido com uma consulta restrita ao seu ID e nome; a API atual não oferece a mesma exclusão de projeto que oferece para apresentações e gerações.

O frontend contém a ação de exclusão e a confirmação que explica se serão apagados os arquivos de uma geração ou todas as versões da apresentação. Seu contrato com a API foi revisado; a interação de clicar no modal não foi exercitada em navegador nesta sessão.

### Retrato do banco às 23:15:56 BRT

| Informação | Quantidade |
| --- | ---: |
| Projetos | 19 |
| Apresentações | 21 |
| Jobs históricos | 67 |
| Revisões | 24 |
| Arquivos gerados registrados | 259 |
| Jobs concluídos | 24 |
| Jobs falhos | 20 |
| Jobs com timeout | 23 |
| Jobs ativos | 0 |
| Bytes de arquivos gerados registrados | 121.629.777 — aproximadamente 116 MiB |

As consultas verificadas encontraram zero arquivos órfãos por associação ao job, zero revisões órfãs, zero ponteiros de job ativo incompatíveis e zero revisões atuais ligadas à apresentação errada.

O disco da VPS estava com 49 GB totais, 30 GB usados, 19 GB disponíveis e 61% de ocupação. O contador da dashboard soma arquivos gerados registrados; não representa todo o disco, assets compartilhados, imagens Docker, logs ou backups.

O histórico mistura testes, versões antigas e provedores diferentes. Não foi usado para calcular uma taxa de confiabilidade da versão atual.

**Evidências:** [33 testes funcionais](evidence/results.json), [limpeza dos imports](evidence/import-cleanup.json).  
**Código:** [serviço de armazenamento](../../api/src/services/job-storage.ts), [biblioteca e exclusão](../../api/src/routes/studio.ts), [dashboard](../../pptx-studio/apps/web/src/App.tsx).

## 5. Modelo, copy e fluxo atual

O modelo efetivamente configurado para a criação e para a revisão de copy é:

```text
@cf/qwen/qwen3-30b-a3b-fp8
```

O Reference v4 atual usa Cloudflare Workers AI. O compositor e o refinador de canvas trabalham por regras e não fazem outra chamada LLM para desenhar coordenadas. A criação faz uma chamada principal de copy/storyboard e, quando a validação reprova slides, uma revisão condicional que devolve somente os índices solicitados.

A revisão protege os slides já aprovados e rejeita índices ausentes, duplicados ou não solicitados. Esse caminho funcionou no deck recuperado e no novo teste. Entretanto, uma revisão única não garantiu sucesso para o outro briefing real.

### Execuções bem-sucedidas analisadas

| Amostra | Identificação | Resultado |
| --- | --- | --- |
| Deck recuperado | Job `5c2d1f8c-21f1-4b04-aaea-befd5a051d32`, n8n `11596` | Oito slides; cerca de 33,85 s entre criação e conclusão |
| Nova geração da auditoria | Job `c5fb34ad-532e-4f44-a769-426f018e174b`, n8n `11599` | Oito slides; cerca de 60,91 s; família `campaign_cream` |

Esses tempos são medições de duas amostras e não uma promessa de desempenho.

### Três falhas reais posteriores à correção do callback

Apresentação: `864b5935-3a01-4e51-a954-88bd9d6f9882`.

| Horário BRT de criação | Job | Índices ainda reprovados após a revisão |
| --- | --- | --- |
| 22:48:22 | `6bcf7ae7-aa2b-497c-827e-1f2ddc28e5c2` | 3 e 4 |
| 22:49:34 | `1e3f3840-d797-438d-95ca-c0f002ae3548` | 2 |
| 23:09:04 | `2b8bb1c7-632d-4b97-9405-c6ade3d42dde` | 1, 2, 3, 5 e 6 |

Os índices são base zero; a página exibida é o índice mais um. Nas duas primeiras execuções, os logs mostraram resposta do Workers AI e posterior reprovação da copy. Na terceira, o erro persistido aponta para a validação da copy revisada; sua saída completa de modelo não foi novamente exportada.

Exemplos das duas primeiras: um ponto com quatro palavras quando o contrato exige pelo menos cinco, e um slide com 33 palavras de conteúdo quando o mínimo atual é 35. O erro agregado chama isso de “copy superficial”. A contagem identifica descumprimento do contrato, mas não prova, sozinha, superficialidade editorial.

**Achado de prioridade alta:** a regra textual é rígida e a revisão limitada ainda falha. É necessário adaptar requisitos ao papel do slide, tornar a correção mais previsível e manter um orçamento finito de tentativas. Um fallback deve usar o material fornecido, sem inventar fatos para completar contagem. Relaxar todos os critérios, isoladamente, não resolveria a qualidade.

**Evidências:** [primeira falha](evidence/execution-failed-first.log), [segunda falha](evidence/execution-failed-second.log), [terceira falha no banco](evidence/latest-jobs.jsonl).  
**Código:** [parser e contrato](../reference-v4/parser.js), [preparo da revisão](../reference-v4/prepare-copy-repair.js), [mesclagem da revisão](../reference-v4/merge-copy-repair.js).

## 6. Renderer: capacidade comprovada e integração automática

O teste de 12 páginas foi feito diretamente no renderer ativo, com dados fictícios identificados como teste. Exportou PPTX, PDF e todas as prévias, com integridade correta e `warnings: []`. Requisição sem autenticação foi rejeitada com `401`; frame fora dos limites foi rejeitado pelo schema.

| Recurso | Capacidade comprovada | Uso pelo compositor automático Reference v4 |
| --- | --- | --- |
| Texto e formas nativas | Sim, editáveis no PPTX | Sim |
| Fotografias Pexels | Busca, importação, créditos e renderização | Sim; seleção semântica precisa de correção |
| Imagens anexadas | Upload e seleção por metadados presentes | Implementado; não foi realizado um deck completo com vários anexos nesta auditoria |
| Fotos `contain` e `cover` | Proporção preservada nas amostras | `cover` usado nas composições |
| Bordas suaves e sombras | Presentes na amostra fotográfica | Sim, conforme a família |
| Patterns Cloudinary | Repetição física por tile | Sim, em três famílias; usa o primeiro candidato |
| SVGs do catálogo | Phosphor e Flowbite renderizados | O fluxo pesquisa, mas o compositor atual não emite `svg_asset` |
| D3 | `network`, `flow`, `radial`, `area` | Ainda não emitidos pelo compositor atual |
| Three.js | `orbital_system`, `layered_process` | Ainda não emitidos pelo compositor atual |
| Gráficos nativos | Barras, linhas e rosca; três workbooks editáveis | Ainda não emitidos pelo compositor atual |
| Chart.js | Não encontrado nas dependências/caminho ativo auditado | Não integrado |
| unDraw | Não encontrado no catálogo/caminho ativo auditado | Não integrado |

**Explicação para os recursos não aparecerem nos decks:** parte deles está disponível no renderer, mas falta uma regra de seleção no compositor atual que converta storyboard, dados e contexto em elementos desses tipos. Instalar a biblioteca ou buscar candidatos não faz o compositor utilizá-los automaticamente.

O catálogo consultado retornou **1.566 itens** e três candidatos para a consulta de teste, com informações de Phosphor/Flowbite e licença. Isso valida o catálogo e a consulta; não significa que 1.566 SVGs foram inspecionados individualmente.

D3 e Three.js são exportados como imagens vetoriais de uma composição estática. O PPTX não contém uma experiência 3D interativa, animação de cena ou um editor dos seus nós. O suporte Three.js testado contém duas cenas predefinidas; não comprova criação livre de qualquer mockup 3D.

Na página de rosca do teste direto, os números ficaram escuros sobre setores escuros, com legibilidade ruim. O renderer usa a cor de texto do tema nos rótulos sem ajustar cada setor. Esse é outro refinamento necessário antes de habilitar gráficos automaticamente. A ausência de legenda nessa amostra foi solicitada pelo próprio teste, e não atribuída como defeito do renderer.

**Evidências:** [PDF dos 12 recursos](evidence/renderer/presentation.pdf), [PPTX dos 12 recursos](evidence/renderer/presentation.pptx), [manifesto do teste](evidence/renderer/summary.json).  
**Código:** [elementos de design do renderer](../reference-v4/processor/src/pptx/design-elements.ts), [compositor automático](../reference-v4/composer.js).

## 7. PDF, PPTX, tipografia e patterns

### Estrutura dos arquivos

| Amostra | Páginas | PDF | PPTX | Conteúdo nativo do PPTX |
| --- | ---: | ---: | ---: | --- |
| Recuperada | 8 | 703.744 bytes | 812.458 bytes | 119 trechos de texto, 136 formas, duas imagens |
| Nova auditoria | 8 | 1.691.427 bytes | 15.326.178 bytes | 111 trechos de texto, 95 formas, oito imagens |
| Teste do renderer | 12 | 5.025.873 bytes | 4.967.494 bytes | 20 trechos de texto, 20 formas, três gráficos e três workbooks |

Os três PPTX passaram na integridade ZIP. Todos os PDFs têm páginas em aproximadamente 960 × 540 pontos, formato 16:9. Os dois decks completos contêm texto e formas nativos, e não apenas fotografias das páginas.

### Fontes

O renderer encontrou as famílias Google configuradas: Manrope, Montserrat, Anton, Barlow Condensed, Poppins e DM Serif Display. Regular/Bold de Manrope e Montserrat também foram conferidos no ambiente.

| Família visual | Display | Corpo | Terceira família quando usada |
| --- | --- | --- | --- |
| `brand_mono` | Poppins | Manrope | — |
| `portfolio_coral` | Montserrat | Manrope | — |
| `power_lime` | Barlow Condensed | Manrope | — |
| `resume_olive` | Barlow Condensed | Manrope | — |
| `fashion_grid` | Montserrat | Manrope | DM Serif Display |
| `campaign_cream` | Barlow Condensed | Manrope | DM Serif Display |
| `pitch_orange` | Montserrat | Manrope | — |

A apresentação recuperada usou duas famílias, e o novo teste usou três. As fontes utilizadas estão incorporadas como subsets nos PDFs analisados, preservando sua aparência.

**As fontes não estão incorporadas no PPTX.** O arquivo contém referências às famílias; a aparência durante a edição em outro computador depende de elas estarem instaladas. Não foi aberto PowerPoint nesta auditoria, portanto a edição visual nele não foi certificada.

### Texturas

O catálogo Cloudinary retornou 80 textures. O pattern usado na amostra foi repetido por SVG com `patternUnits="userSpaceOnUse"`, módulo de 195 × 195 pixels a 300 DPI, equivalente a **0,65 polegada**. A inspeção visual confirmou preenchimento repetido e proporcional para esse pattern quadrado, sem esticar uma única cópia pela página.

Ainda faltam curadoria por tema e escala apropriada para cada pattern. O compositor seleciona o primeiro candidato e usa a mesma largura de tile, com opacidade baixa. A auditoria não avaliou visualmente cada uma das 80 texturas nem todas as proporções de arquivos.

No novo PPTX, sete SVGs de pattern aparecem como mídias separadas. Seu tamanho de aproximadamente 14,62 MiB merece otimização de reutilização e preparação das mídias; não foi feito um perfil completo de compactação para atribuir todo o tamanho exclusivamente a elas.

**Evidências:** [fontes do PDF recuperado](evidence/recovered/pdffonts.txt), [fontes do novo PDF](evidence/new-generation/pdffonts.txt), [estrutura do PPTX novo](evidence/new-generation/structure.json), [pattern renderizado](evidence/renderer/preview_slide_11.png).

## 8. Problemas visuais e editoriais encontrados

### P1 — Fotografia completamente inadequada ao assunto

Na página 6 da apresentação recuperada, “A importância da revisão humana”, foi inserida uma fotografia de cannabis na mão de uma pessoa. O briefing trata de produção de conteúdo e automação de marketing. A fotografia não representa o assunto da página.

A seleção usa candidatos da busca do slide e pontuação por palavras em metadados. Não há um limiar geral que assegure pertinência contextual antes de aceitar o candidato. Ser uma fotografia válida do Pexels não significa ser uma escolha editorial correta.

**Correção indicada:** consultas visuais específicas, contexto obrigatório, exclusão de assuntos incompatíveis, limiar de aprovação e fallback para layout sem foto quando não houver candidato adequado. Uma revisão visual humana ou por modelo com visão pode complementar esse filtro.

**Evidência:** [página 6 com a imagem inadequada](evidence/recovered/slide_5.png).  
**Origem:** seleção de mídia em [compositor](../reference-v4/composer.js).

### P1 — O validador final desfaz o contraste correto

Dez números sobre badges lima foram transformados de `000000` para `FFF8EE` nas páginas 3, 5 e 6. O fundo desses badges é `C5F41A`.

- Contraste antes: aproximadamente **16,33:1**.
- Contraste depois: aproximadamente **1,22:1**.
- Meta interna usada pelo código: **4,5:1**.

O refinador considera a forma que está atrás do texto. Depois, o validador legado recalcula o contraste somente com o fundo do slide ou o preenchimento do próprio texto. Ele ignora o badge separado e troca o preto correto por creme para um slide escuro.

Assim, o relatório de canvas pode indicar aprovação antes de uma mudança posterior que deteriora o resultado. A validação precisa ocorrer também sobre a especificação final enviada ao renderer.

**Correção indicada:** cálculo de fundo efetivo por camadas e transparência; eliminar a sobrescrita conflitante; revalidar depois de toda normalização e testar o artefato final.

**Evidências:** [dez mudanças de contraste](evidence/contrast-defects.json), [página 5](evidence/recovered/slide_4.png).  
**Origem:** [validador](../reference-v4/validator.js), trecho que começa na linha 547; [refinador de canvas](../reference-v4/canvas-refiner.js).

### P1 — Instrução do briefing impressa no slide

A página 8 do novo teste inclui, no corpo da apresentação, “Não inventar percentuais, preços, cronogramas ou cases”. Essa frase era uma restrição para o agente. Não deveria integrar a copy destinada ao público.

Os testes locais rejeitam fragmentos de código, mas não detectaram esse vazamento de instrução em linguagem natural.

**Correção indicada:** separar fatos, conteúdo e restrições no contrato; verificar linguagem de instrução e coerência editorial antes da composição. A simples remoção de uma lista fixa de frases não resolveria todos os casos.

**Evidência:** [página 8 do novo teste](evidence/new-generation/slide_7.png).

### P2 — Copy e informações internas ainda precisam de edição

- A página 7 do deck recuperado tem o título “Antes e depois do piloto”, embora o briefing seja uma proposta sem resultados históricos. O corpo menciona hipóteses, mas o título sugere um resultado já observado.
- Afirmações como “a revisão humana garante” são mais fortes que a proposta de testar e avaliar fornecida no briefing.
- O fechamento repete a chamada à ação em um texto longo e adiciona a ideia de agendar reunião, sem necessidade no material de referência.
- Cabeçalhos exibem objetivos internos, como “Explicar etapas do processo testado”; a legenda da foto também reaproveita o campo `purpose`.
- Rodapés imprimem nomes técnicos de família, como `power lime` e `campaign cream`.

**Correção indicada:** campos editoriais próprios para seção, legenda e rodapé; revisão de títulos, hipóteses e CTA; prevenção de promessa ou informação não sustentada pelo briefing.

**Evidências:** [página 7 recuperada](evidence/recovered/slide_6.png), [legenda do novo teste](evidence/new-generation/slide_3.png).  
**Origem dos metadados visíveis:** [compositor](../reference-v4/composer.js), cabeçalho/rodapé e legenda fotográfica.

### P2 — Há consistência de layout, mas ainda pouca variedade autoral

As famílias possuem diferenças de paleta, tipografia, bordas, marcações e tratamento fotográfico. Os testes confirmam que os slots têm limites e que os títulos e textos da amostra cabem sem sobreposição evidente.

Entretanto, várias páginas do novo deck repetem a estrutura de título e corpo à esquerda, três itens à direita. Os 56 testes locais percorrem essencialmente o mesmo conjunto de papéis em todas as famílias. Isso valida a engenharia do layout; não demonstra equivalência visual às composições completas enviadas como referência.

Para chegar ao nível editorial desejado, faltam variantes específicas por família, maior ritmo entre páginas, escolha contextual de fotografias e integração efetiva de visualizações quando o conteúdo pede isso. A presença de SVG ou 3D deve servir à mensagem, sem acrescentar decoração aleatória.

### P2 — Refinamento de gráficos e cenas

O gráfico de rosca tem rótulos pouco legíveis sobre os setores escuros. As duas cenas Three.js renderizam, mas usam geometria predefinida e o efeito de fundo tem um limite retangular visível na amostra. São capacidades técnicas disponíveis, ainda sem a curadoria visual necessária para uma entrega refinada.

**Evidências:** [rosca](evidence/renderer/preview_slide_2.png), [Three.js](evidence/renderer/preview_slide_7.png).

## 9. Dashboard e frontend

O frontend atual compila e seus arquivos produzidos correspondem exatamente aos servidos no domínio:

| Arquivo | SHA-256 local e publicado |
| --- | --- |
| `index-C-8SKviq.js` | `210cb7dffaf154082bb9461f6d571059608ebb8feef8b2791d44640e0ad8dda0` |
| `index-BJ4Senyv.css` | `7453203622d8cb54a19f235eb3c24fe098ceaf0dc13c928ffe75095e2f213de7` |

A revisão de código confirmou biblioteca de apresentações, vínculo com projetos, histórico de gerações, revisão atual, nova versão, previews/downloads autenticados, seletor de famílias e ações de exclusão. Os DTOs e endpoints relacionados foram exercitados pelos testes da API.

**Limite:** a ferramenta de controle de navegador não tinha um browser disponível nesta sessão. Portanto, não houve validação visual da dashboard em desktop ou celular, navegação por cliques, teclado, foco de modal ou todas as etapas do wizard. Um build válido e arquivos publicados iguais não substituem esse teste.

Também não há, na dashboard ativa auditada, um editor integrado de slides comparável ao NotAbstract/Canva/Figma. A edição existente é por exportação do PPTX; a integração futura do editor permanece pendente.

**Evidências:** [build do frontend](evidence/frontend-build.txt), [build da API](evidence/api-build.txt), [checagem de canvas](evidence/canvas-check.txt).  
**Código:** [App](../../pptx-studio/apps/web/src/App.tsx), [wizard](../../pptx-studio/apps/web/src/Wizard.tsx), [arquivos e prévias](../../pptx-studio/apps/web/src/Files.tsx).

## 10. Backups e trabalho realizado nesta auditoria

Foram confirmados:

- container anterior à dashboard v4 preservado e parado;
- container anterior à correção de callback preservado e parado;
- dump `dashboard-v4/pptx_studio.before.dump`, não vazio, permissões `600`;
- dump `dashboard-v4/callback-fix/database.before.dump`, não vazio, permissões `600`;
- export `reference-v4/copy-repair-v2-20261004/workflow.before.json`, não vazio, permissões `600`;
- catálogo do dump PostgreSQL legível por `pg_restore --list`;
- workflow antigo idêntico ao backup imutável.

Os arquivos ficam sob `/root/outdeck-release-20261004/`. Não foi executada uma restauração de banco nem uma troca de produção para o backup. A possibilidade de localizar e ler os backups foi validada; recuperação completa continua precisando de ensaio isolado.

Nesta auditoria foram criados scripts, evidências e este relatório. A aplicação e os prompts de produção não foram alterados para esconder os defeitos encontrados. Os builds locais foram refeitos. A fixture criada para a geração e seus assets foram removidos após os testes; apresentações e arquivos do usuário foram preservados.

Após conferir as cópias locais, também foram removidas as cópias temporárias dos três conjuntos de artefatos sob o diretório de auditoria da VPS e os caches próprios de auditoria nos containers. A limpeza dessas cópias não tocou nos diretórios de geração de produção nem nos backups. Os três PDFs, três PPTX e 28 PNGs permanecem localmente, somando 35.898.747 bytes de evidências visuais.

**Evidências:** [manifesto de arquivos locais e hashes](evidence/local-artifact-manifest.json), [limpeza dos caches de auditoria](evidence/audit-cache-cleanup.txt).

## 11. Limites da validação

Não foram executados:

- teste visual/interativo da dashboard em navegador e celular;
- inspeção visual de todos os 1.566 SVGs e 80 patterns;
- exportação completa, com avaliação visual, de todas as sete famílias com diversos briefings;
- teste de carga com múltiplas apresentações simultâneas ou longa duração;
- simulação de indisponibilidade, quota ou timeout de todos os provedores;
- edição no PowerPoint e comparação entre sistemas operacionais;
- restauração real de backup e ensaio de rollback;
- auditoria de segurança completa ou isolamento multiusuário;
- validação clínica de uma nova apresentação sobre blefaroplastia nesta sessão;
- comparação pixel a pixel com os templates de referência.

Os cenários de autenticação e proteção contra exclusão concorrente passaram, mas não equivalem a uma auditoria de segurança completa. As respostas observadas do Workers AI não garantem disponibilidade ou quota futura.

## 12. Ordem recomendada de correção e aceite

| Ordem | Trabalho | Critério verificável de aceite |
| --- | --- | --- |
| 1 | Corrigir contrato e recuperação de copy | O briefing das três falhas conclui em retestes limitados; erros restantes identificam campos específicos; não aparece instrução de agente no deck |
| 2 | Corrigir contraste da especificação final | Os dez badges mantêm cor legível; teste verifica camadas e render final, inclusive nos sete estilos |
| 3 | Corrigir seleção contextual de fotografia | O caso de revisão humana rejeita a foto inadequada e usa imagem pertinente ou layout sem foto |
| 4 | Revisar acabamento editorial | Nenhum `purpose` técnico, nome de família, promessa sem base ou CTA duplicado aparece na entrega |
| 5 | Conectar recursos ao compositor | Storyboard escolhe gráfico/D3/SVG/3D por necessidade; gráficos usam somente dados fornecidos; a exportação comprova o elemento selecionado |
| 6 | Refinar cada família com as referências | Comparação visual de capa, conteúdo, foto, processo, dados e fechamento; variedade e legibilidade verificadas |
| 7 | Otimizar mídias e testar dashboard | Peso dos arquivos medido; wizard, versões e exclusão exercitados em desktop/celular; limpeza real reconfirmada |
| 8 | Ensaiar recuperação | Restauração e retorno de versão executados em ambiente isolado, com tempo e resultado documentados |

Não é necessário tornar o design dependente de um segundo LLM para corrigir todos esses pontos. Contraste, camadas, tiles, limites e seleção de recursos podem continuar no compositor por regras. O agente de copy deve receber um contrato compatível com o tipo de conteúdo, e a verificação editorial precisa impedir instruções e afirmações inadequadas.

## 13. Artefatos para conferir

### Apresentação recuperada, ainda existente na plataforma

- [Abrir a apresentação na dashboard](https://outdeck.figueira.cloud/#/presentations/32acbfab-ac5a-489a-a629-828c36e3833c)
- [PDF recuperado — oito páginas](evidence/recovered/deck.pdf)
- [PPTX recuperado](evidence/recovered/deck.pptx)

### Geração temporária de auditoria, já excluída da plataforma

- [PDF creme/marrom/marsala — oito páginas](evidence/new-generation/deck.pdf)
- [PPTX creme/marrom/marsala](evidence/new-generation/deck.pptx)

### Teste técnico do renderer

- [PDF com os 12 recursos](evidence/renderer/presentation.pdf)
- [PPTX com os 12 recursos](evidence/renderer/presentation.pptx)

As cópias locais são evidências de auditoria. As amostras contêm os defeitos apontados e não devem ser interpretadas como entregas finais aprovadas. Exports privados de workflow, credenciais e raciocínio interno de modelos não fazem parte deste relatório.

## Anexo — matriz dos 33 testes funcionais

Todos os casos abaixo passaram nos cenários executados. As quatro chamadas internas inicialmente precisaram de correção no próprio teste, pois o domínio público não encaminha `/internal/`; depois foram executadas diretamente no transporte interno da API. Essa correção não alterou a aplicação.

| # | Cenário | Resultado |
| --- | --- | --- |
| 1 | Saúde pública da API | Passou |
| 2 | Biblioteca sem autenticação | `401` |
| 3 | Download sem autenticação | `401` |
| 4 | Callback interno sem token | `401` |
| 5 | Job com ID inválido | `400` |
| 6 | Apresentação com ID inválido | `400` |
| 7 | Consulta Pexels inválida | `400` |
| 8 | Callback com payload inválido | `400` |
| 9 | Token de acesso inválido | `401` |
| 10 | Configuração de famílias, pipeline e limites | Passou |
| 11 | Visão geral do banco | Passou |
| 12 | Paginação sem repetir os itens das duas páginas | Passou |
| 13 | Filtro de jobs concluídos | Passou |
| 14 | Revisão atual e histórico de apresentação | Passou |
| 15 | Callback tardio não altera job concluído | Passou |
| 16 | Dez artefatos recuperados e respectivos hashes | Passou |
| 17 | Busca Pexels e informações de crédito | Passou |
| 18 | Catálogo Cloudinary | 80 textures |
| 19 | Consulta ao catálogo SVG | Três candidatos; 1.566 itens catalogados |
| 20 | Upload e recuperação de PNG | Passou |
| 21 | Criar projeto e apresentação de teste | Passou |
| 22 | Família não suportada não cria job | `400` |
| 23 | Enfileirar geração | `202` |
| 24 | Geração concorrente na mesma apresentação | `409` |
| 25 | Excluir apresentação durante a geração | `409` |
| 26 | Excluir job durante a geração | `409` |
| 27 | Geração completa da fixture | `COMPLETED` |
| 28 | Dez novos artefatos e respectivos hashes | Passou |
| 29 | Excluir job e remover arquivos/diretórios | Passou |
| 30 | Excluir apresentação e confirmar ausência | Passou |
| 31 | Excluir asset enviado | Passou |
| 32 | Limpar projeto temporário vazio | Passou |
| 33 | Rotas internas não expostas pelo proxy público | Passou |

**Decisão final:** engenharia operacional validada nos cenários documentados; confiabilidade de copy, seleção de mídia, contraste final e acabamento editorial ainda exigem correção. A aprovação para uso autônomo deve depender dos critérios de aceite acima.
