# OutDeck — diagnóstico e plano de continuidade

Estado da execução: este documento preserva o diagnóstico anterior à implementação. As correções, validações e a situação da publicação estão em [06 · Confiabilidade do estúdio](../changes/06-studio-reliability.md).

Data: 31/10/2026. Base local: branch feat/security-hardening-auth, HEAD e637745. Atualizado após o segundo anexo, com consulta remota iniciada às 16:13 de Brasília.

## 1. Direção recomendada

O OutDeck já reúne geração, conversa com agente, documento editável, canvas próprio e exportação. O próximo marco deve ser um estúdio confiável: entender o objetivo, escolher uma direção visual adequada, produzir gráficos corretos e permitir refinamento sem perder o trabalho manual.

Recomendo primeiro recuperar margem de disco, consolidar a versão atual, corrigir as proteções do documento e fechar a qualidade do agente e dos gráficos. Depois, extrair o compositor para viabilizar alterações determinísticas por slide. Novas bibliotecas de gráficos e um motor gráfico mais abrangente não são o gargalo demonstrado nesta análise.

Premissas: equipe pequena; uso inicialmente interno; preservação do motor WASM próprio; demais projetos da VPS preservados. O histórico contém uma restrição explícita a reiniciar a VPS e trocar senhas do Postgres: essas ações continuam fora deste plano de execução.

## 2. Alcance e evidências

Foram examinados os dois históricos anexados, código, migrations, workflow de CI, scripts de validação e estado do Git. Foram executadas verificações locais, uma prova de comportamento somente em memória e consultas remotas somente leitura por SSH. O TypeScript da API foi novamente verificado após a entrada do plano por slide e passou.

Na VPS foram consultados saúde dos containers/API, disco, memória/swap, regras de firewall, configuração efetiva de SSH, serviços, metadados/agendamentos de backup e contagens agregadas do banco. Não foram executados login Google em navegador, geração com IA, restauração de banco ou nova exportação. A presença das regras de firewall não equivale a uma varredura externa completa. Nenhuma configuração ou dado remoto foi alterado.

Na leitura inicial havia 77 arquivos modificados ou novos: 27 modificados e 50 não rastreados. Isso inclui autenticação, modelo de documento, motor, estúdio e CI. Este relatório acrescenta um arquivo; não foram alterados fontes do produto, credenciais ou produção.

| Verificação local | Resultado | O que comprova |
| --- | --- | --- |
| TypeScript da API | Passou | Compatibilidade de tipos; não testa banco ou autorização. |
| TypeScript do frontend | Passou | Compatibilidade de tipos. |
| Build de produção do frontend | Passou | Bundle local gerado; não comprova um build completo a partir de checkout limpo. |
| TypeScript do processor | Passou | Compatibilidade de tipos; não executa LibreOffice. |
| Testes de packages/deck-model | 8 passaram | Migração, comandos, inversas e validações cobertas pela suíte. |
| Testes Rust | 29 passaram: 25 unitários e 4 de integração | Comportamentos do motor cobertos pela suíte. |
| ops/project-design/validate.mjs | 240 decks, 1.920 slides, zero falhas | Matriz determinística existente de famílias, fontes, paletas e composição; não é uma avaliação visual dos novos gráficos ou do agente. |
| Comando interno sobre slide travado | Proteção contornada | slide.restore_content é aceito como comando conhecido e altera um slide locked quando chamado como agent. |

O runner padrão do Node encontrou spawn EPERM no sandbox; os 8 testes passaram com node --test --test-isolation=none dist/deck-model.test.js, após compilação. O primeiro build Vite encontrou a mesma restrição de subprocesso; a repetição com execução autorizada passou. Os testes Rust usaram cargo +stable-x86_64-pc-windows-gnu test.

Esses resultados são da rodada local inicial. Após o segundo anexo foi repetida a checagem de tipos da API; as suítes existentes não comprovam o fluxo novo de plano por slide, cota e desfazer agrupado, que precisa de testes próprios de integração.

### 2.1. Situação confirmada na VPS

| Item | Evidência atual | Implicação |
| --- | --- | --- |
| API | HTTP 200 em /health; container healthy, imagem outdeck-api:studio-20261031. | Serviço disponível no momento da consulta. |
| Processor | Container healthy, imagem outdeck-processor:charts-20261031. | O serviço está ativo; o aceite dos gráficos ainda exige execução funcional. |
| Disco | 97% utilizado; aproximadamente 1,6 GB livres em volume de 49 GB. | Prioridade operacional P0 antes de novos builds e testes grandes. |
| Docker | Cache de build de 4,95 GB, com 3,73 GB sinalizados como recuperáveis. | Inventariar e planejar limpeza seletiva preservando rollbacks e demais apps. Não somar indiscriminadamente os números recuperáveis de imagens/camadas compartilhadas. |
| Memória | 3,8 GiB de RAM; cerca de 1,4 GiB disponíveis; swap de 2 GiB, com 415 MiB em uso. | A swap anteriormente planejada já existe; limitar conversões continua relevante. |
| SSH | PasswordAuthentication no, autenticação por chave habilitada, root apenas por chave. | Hardening de acesso confirmado na configuração efetiva. |
| Serviços e firewall | fail2ban e docker-public-ports-firewall ativos; DOCKER-USER aponta para os bloqueios de 5432, 8080, 5678, 8888 e 5001 na eth0. | As proteções registradas no histórico estão instaladas. |
| Backup | Três entradas em /etc/cron.d; serviço cron ativo; pasta postgres-full/20261031-1532 presente. | Agendamento confirmado; sucesso automático e restauração integral ainda precisam de evidência. |
| Código publicado | Marcadores runSlidePlan e reconhecimento textual de cota encontrados no JavaScript do container. | As duas alterações mais recentes estão presentes; isso não substitui identificação da release por hash e teste funcional. |
| Jobs de hoje, desde 00h de Brasília | Geração completa: 2 COMPLETED e 1 FAILED; rerender: 2 COMPLETED e 1 FAILED; 4 documentos. | Amostra pequena, incluindo testes. Não usar o antigo percentual de sucesso do histórico como métrica atual do produto. |

O servidor usa Etc/UTC. Os cron jobs estão configurados para 03:30, 04:00 e 04:45 UTC: respectivamente 00:30, 01:00 e 01:45 de Brasília. Corrigir os horários no runbook. O log /var/log/backup-offsite-r2.log ainda não existia; o cron correspondente foi criado hoje às 12:57 de Brasília e a primeira execução agendada posterior à criação ainda não ocorreu. A ausência do log isoladamente não demonstra falha no envio manual relatado no histórico.

## 3. O que já existe

| Frente | Estado observado | Limite atual |
| --- | --- | --- |
| Geração inicial | Briefing → API → n8n/Workers AI → compositor → processor. | Lógica ainda acoplada ao ambiente e aos nós do n8n. |
| Direção de arte | Dez famílias, catálogo de seis famílias tipográficas, hierarquia de paleta e mistura coerente de módulos. | Adequação ao propósito ainda depende principalmente de instruções ao modelo; falta avaliação sistemática. |
| Login | Integração Google/PocketBase e validação do usuário na API implementadas. | Autenticação não substitui regras de autorização por projeto e papel. |
| Documento v2 | EMU, IDs estáveis, log de operações, comandos com inversas e controle de versão. | Há lacunas nas permissões dos comandos e na coordenação entre agente, editor e revisões. |
| Estúdio | Chat SSE, seleção, movimento, tamanho, propriedades, slides e desfazer/refazer. | Edição de texto ainda depende do painel; falta editor de dados de gráficos e tratamento mais completo de falhas/conflitos. |
| Plano por slide | runSlidePlan limita os comandos ao slide-alvo e reutiliza turnId; undo/redo agrupam as operações do pedido. | Sem versão obrigatória, persistência do plano ou interrupção global por cota; é necessário testar desfazer com edições manuais intercaladas. |
| Motor | Rust/WASM próprio, cena, câmera, hit testing, fontes e rasterização. | D3/3D permanecem como placeholders; fidelidade geral com exportação ainda sem comparação automatizada. |
| Gráficos | ECharts integrado, 21 tipos/variantes no contrato, três acabamentos e PNG do processor para o canvas. | Nem todo gráfico é editável como gráfico nativo no PowerPoint; faltam cobertura visual e contexto de dados para o agente. |
| Exportação | Documento pode ser renderizado sem IA, gerando revisão e arquivos. | Execução em segundo plano na API sem fila durável; exportação pode começar antes de terminar o salvamento manual. |
| Engenharia | Testes locais, migration inicial e configuração de CI existem. | Parte importante está sem commit; CI ainda precisa ser validado a partir do repositório remoto e de checkout limpo. |

O histórico registra hardening de SSH, firewall, tokens, processor e nginx; limpeza de disco, swap e backup criptografado no R2 foram relatados depois. A consulta atual confirma parte das proteções e a swap, mas o disco voltou a 97%. Atualizar o runbook com a situação real. O teste histórico do backup confirmou download, descriptografia, hash e leitura do catálogo; ainda falta evidência de restauração completa em banco isolado com validação da aplicação.

O segundo anexo apresenta o resultado final: a correção das fontes foi aplicada, mas os seis passos de substituição de gráficos falharam por esgotamento da franquia de IA. O documento de teste permaneceu com 16 barras improvisadas e nenhum gráfico novo. A compilação está saudável e o código está publicado, mas o aceite funcional das novas travas e da seleção de família continua aberto.

## 4. Arquitetura atual e destino

Hoje existem dois caminhos principais:

1. Criação: conversa ou questionário → API → workflow n8n → conteúdo/direção visual → compositor determinístico → processor → PPTX/PDF/prévias.
2. Edição: documento v2 → comandos do usuário ou agente → banco/log → canvas WASM; exportação envia o documento ao processor.

O modelo v2 é a melhor base já construída: permite que usuário e agente atuem sobre o mesmo documento. Preserve esse contrato e faça a composição convergir para ele.

Destino: agente escolhe ações pequenas e verificáveis; compose_deck/compose_slide calculam o layout; operações validam permissões, geometria, dados e versão; jobs persistidos executam as etapas; canvas e processor consomem o mesmo documento. O n8n pode continuar servindo à geração enquanto a equivalência do compositor extraído é comprovada.

## 5. Problemas que determinam a ordem do trabalho

| Prioridade | Achado e evidência | Consequência e ação |
| --- | --- | --- |
| P0 | Disco da VPS novamente em 97%, com cerca de 1,6 GB livres. | Fazer inventário e limpeza seletiva do cache de build, preservando rollback, volumes e outros apps; criar orçamento/alerta de armazenamento. Meta inicial proposta: pelo menos 5 GB livres, ajustada pelo pico medido de build/render/backup. |
| P0 | Comandos internos: packages/deck-model/src/commands.ts:291 e :380. isKnownCommand consulta todos os handlers, incluindo slide.restore_content; o handler não aplica a trava do agente. Reproduzido localmente. | Separar comandos públicos de inversas internas. Restringir restauração ao caminho autorizado do histórico e testar proteção de slides/elementos travados. |
| P0 antes de ampliar acesso | api/src/server.ts autentica, mas as rotas examinadas em routes/studio.ts, documents.ts e seus serviços consultam por ID sem verificar acesso ao projeto/papel. | Formalizar o workspace compartilhado e quem pode ler, editar, exportar e excluir. Aplicar a política em todos os caminhos, incluindo arquivos e chat. Não presumir isolamento entre usuários por já existir login. |
| P1 | api/src/services/agent.ts:274 e :438 aplicam comandos sem baseVersion, embora services/documents.ts:102 suporte a comparação. | O agente pode validar um estado antigo e aplicar sobre outro. Enviar a versão lida e recalcular a proposta em conflito, com tentativas limitadas. |
| P1 | services/agent.ts:267 mantém o plano apenas na memória; no catch de cada slide, AI_QUOTA encerra o passo, mas o loop continua para os próximos. | Interromper o plano por erros globais definitivos, persistir passos concluídos/pendentes e retomar sem repetir o que já foi aplicado. Identificar sucesso parcial na interface. |
| P1 | services/documents.ts:152 agrupa inversas por turnId, mas operações de outro turno podem ocorrer entre os passos do plano. | Testar e definir desfazer com edições intercaladas; o agrupamento por si só não protege alterações manuais posteriores. Serializar o turno ou tratar conflitos seletivamente. |
| P1 | services/agent.ts:325 troca estilo usando o briefing do último job completo; services/documents.ts:44 pode substituir o documento pela nova revisão e encerrar seu undo. | Trocar estilo pode substituir conteúdo editado. Criar restyle sobre o documento atual, preservando dados, IDs e elementos protegidos; manter revisão anterior recuperável. |
| P1 | services/agent.ts:29 resume chart pelo caso default: omite chart_type, categorias, séries, valores e opções. | O agente não tem os dados estruturados para editar um gráfico com precisão. Incluir esses campos e testar pedidos de alteração de valores sem recriar dados. |
| P1 | store.ts:130 exporta sem aguardar a fila; services/documents.ts:258 executa em uma tarefa no processo da API. | Pode exportar versão anterior ou perder a execução em reinício. Aguardar confirmação dos saves, fixar document_version e tornar o job recuperável. |
| P1 | .github/workflows/ci.yml compila WASM em job separado, mas o build web não chama engine/build.mjs nem recebe WASM/fontes. Esses arquivos estão no .gitignore. | Um bundle web pode passar sem os recursos do canvas. Montar o artefato completo no CI e testar sua abertura em navegador. |
| P1 | Autenticação, engine, deck-model, estúdio, migration e CI constam como arquivos novos/modificados, sem commit no estado examinado. | Recuperação e publicação não estão amarradas a uma revisão reproduzível. Consolidar uma baseline revisada e identificar o que está implantado. |
| P2 | services/agent.ts:372 descarta design_reason; escolha de família se apoia no prompt. Há regras de tamanho diferentes no prompt e validador. | Persistir decisão de design e alinhar regras. Medir adequação ao briefing, sem exigir diversidade artificial de temas. |
| P2 | Validação de chart é duplicada entre deck-model e processor; docs/changes/05 e Inspector.tsx:111 ainda descrevem gráficos como placeholders. | Unificar o contrato e atualizar a descrição do comportamento. Distinguir renderização desenhada e gráfico nativo editável. |

O timeout de jobs continua em duas horas (services/studio.ts:51), e o disparo para n8n ainda usa um fetch sem retentativa persistida (routes/presentations.ts:184). Ajustar isso com métricas por etapa e idempotência, sem apenas encurtar o prazo de todos os jobs indiscriminadamente.

## 6. Roadmap por marcos

Estimativas de esforço para uma pessoa dedicada, sujeitas a revisão após o primeiro marco. Não são promessas de calendário. Dependência principal: M0 → M1 → M2; M3 e M4 podem avançar depois de M1 conforme capacidade, sem aumentar frentes simultâneas para uma única pessoa.

### M0 — Estabilizar a operação e consolidar a versão atual · 1–2 dias úteis

Entregas:

- Recuperar margem de armazenamento após inventário; preservar rollbacks e demais projetos. Confirmar os horários UTC/Brasília dos backups e acompanhar a primeira execução automática posterior à configuração.
- Inventariar diferenças locais, revisar arquivos novos e organizar commits/PRs por segurança, documento/motor/estúdio e gráficos.
- Identificar commit, imagem da API/processor, bundle e migration de cada release; registrar rollback.
- Atualizar README, docs/changes/04 e /05 com o histórico posterior e limitações reais.
- Construir WASM e copiar fontes antes de empacotar o frontend; verificar o artefato em checkout limpo.
- Fechar o teste interrompido de gráficos em apresentação de teste, usando dados sintéticos ou autorizados.

Aceite: checkout limpo gera todos os componentes; estúdio abre sem 404 de WASM/fontes; geração, edição, desfazer e exportação têm evidência vinculada à mesma revisão. Nenhum deploy deve depender de código somente no scratchpad de uma sessão.

### M1 — Proteger o documento e as operações · 3–5 dias úteis

Entregas:

- Bloquear comandos internos para chamadas públicas e agente; revisar travas em todos os comandos.
- Aplicar a política de acesso do workspace/projeto nas rotas e serviços.
- Exigir versão no turno do agente e tratar conflito sem sobrescrever o usuário.
- Interromper planos inteiros por cota/acesso inválido; persistir progresso e permitir retomar passos pendentes. Validar desfazer agrupado com edição manual intercalada.
- Exportar somente após saves confirmados, com versão explícita.
- Preservar uma revisão recuperável antes de regeneração/restyle; definir como adotar revisão nova quando houver alterações manuais posteriores ao início do job.

Aceite: testes com dois usuários e duas abas; alteração durante uma resposta lenta do agente; comando interno rejeitado; elementos travados intactos; exportação corresponde à versão exibida como salva. Nenhuma perda silenciosa de conteúdo nos cenários de aceite.

### M2 — Fechar inteligência visual e gráficos · 5–8 dias úteis

Entregas:

- Corrigir o contexto de gráficos recebido pelo agente e validar números, unidades e categorias antes/depois.
- Persistir um plano de design: objetivo, público, tom, densidade de dados, família escolhida, justificativa, alternativas e roteiro por slide.
- Alinhar regras de tamanho e sobreposição; tratar gráficos como elementos de dados, com espaço reservado no layout.
- Criar fixtures sintéticas do problema relatado: substituir barras improvisadas por gráficos reais sem cobrir texto ou perder números.
- Unificar o contrato compartilhado de gráficos e informar quais tipos podem ser nativos no PowerPoint.

Aceite: corpus fixo de pelo menos 20 briefings distintos e 40 pedidos de edição; avaliação humana da escolha visual; nenhum número inventado, nenhum elemento protegido alterado e nenhuma mudança fora do escopo pedido nos casos aprovados. Registrar taxa de sucesso, reparos, tempo e consumo por tarefa. A distribuição de famílias é diagnóstico, não meta de uniformidade.

### M3 — Fidelidade visual e edição confortável · 5–8 dias úteis

Entregas:

- Galeria dos 21 tipos/variantes × três acabamentos: 63 casos, com dados e proporções fixas; complementar com temas claros/escuros e casos extremos relevantes.
- Comparação automatizada de canvas, PNG do processor e PDF, com tolerâncias calibradas e revisão humana inicial. Verificar separadamente o modo nativo, que usa outro caminho no PowerPoint.
- Editor de dados do gráfico no inspector, edição de texto com suporte a IME e guias entre elementos.
- Estados claros de salvo/salvando/erro, recuperação de falhas de textura e indicação da versão exportada.

Aceite: valores corretos, rótulos legíveis, ausência de recortes e sobreposição de conteúdo nos casos de referência; mudanças de dados manuais e pelo agente chegam ao mesmo documento; salvar, recarregar e exportar preserva o resultado. Não exigir igualdade absoluta de pixels entre renderizadores diferentes sem calibrar a comparação.

### M4 — Compositor modular e execução recuperável · 5–10 dias úteis

Entregas:

- Extrair primeiro a composição determinística para funções puras, mantendo adaptadores do n8n.
- Criar compose_slide e compose_deck sobre contratos compartilhados; adicionar gráficos sem recorrer a retângulos para representar dados.
- Usar a matriz de 240 decks como regressão de estrutura e acrescentar provas renderizadas. Fazer comparação paralela em fixtures antes de mudar a rota de produção.
- Implantar execução durável com chave de idempotência, tentativas por etapa, heartbeat, cancelamento e retomada após reinício.
- Reaproveitar os jobs existentes; escolher a infraestrutura da fila pela operação disponível, sem tornar uma troca de stack requisito do marco.

Aceite: recriar um slide preserva os demais; tarefa interrompida retoma ou termina com erro explícito; repetição não duplica revisão/arquivos; geração nova pode operar fora do n8n com equivalência aprovada. Desligar o workflow somente após janela de observação e rollback testado.

## 7. Backlog imediato sugerido

| Ordem | Item | Prioridade | Validação |
| --- | --- | --- | --- |
| 0 | Recuperar margem de disco e acompanhar backups automáticos | P0 | Espaço livre adequado e evidência do agendamento executado. |
| 1 | Fixar baseline e manifesto da release | P0 | Reconstrução limpa e estado implantado identificado. |
| 2 | Restringir comandos internos/inversas | P0 | Prova local desta análise passa a ser rejeitada para agent/user. |
| 3 | Regras de acesso por projeto/papel | P0 antes de ampliar acesso | Matriz de permissões com dois usuários. |
| 4 | Versão obrigatória para operações do agente | P1 | Edição concorrente não é sobrescrita. |
| 4a | Plano interrompível, persistido e retomável | P1 | AI_QUOTA encerra novas chamadas; retomada não repete passos concluídos e undo preserva edições intercaladas. |
| 5 | Contexto completo de dados de gráficos | P1 | Alterar uma série mantém as demais e seus valores. |
| 6 | Exportação após confirmação de saves | P1 | Arquivo identifica e corresponde à versão solicitada. |
| 7 | Restyle preservando documento atual | P1 | Texto editado e elementos protegidos sobrevivem à troca. |
| 8 | Empacotamento web com WASM/fontes no CI | P1 | Smoke test do estúdio em artefato limpo. |
| 9 | Fixtures do agente e galeria de gráficos | P1 | Resultados comparáveis, incluindo falhas e reparos. |
| 10 | Extrair compose_slide com adaptador n8n | P2 | Regressão estrutural e visual sem mudar slides fora do pedido. |

## 8. Operação e métricas para um piloto

Disponibilidade, espaço, swap, proteções e agendamentos foram consultados na VPS. Antes de ampliar o piloto, resolver a margem de disco e validar concorrência de render, sucesso dos backups automáticos e restauração completa em banco isolado. Conferir cobertura dos arquivos de usuário, volumes, PocketBase e configurações; backup de Postgres sozinho não garante recuperação integral do produto. Confirmar custódia externa da chave do R2 e regra de retenção, sem exibir credenciais.

O esgotamento observado no anexo é compatível com a franquia documentada de 10.000 neurons por dia. A renovação ocorre às 00:00 UTC, isto é, 21h em Brasília. Uso acima da franquia requer Workers Paid e custa US$ 0,011 por 1.000 neurons adicionais. São condições documentadas, não uma estimativa da conta deste projeto. Definir orçamento e medir uso por tarefa antes de escolher o plano. [Preços oficiais consultados em 31/10/2026](https://developers.cloudflare.com/workers-ai/platform/pricing/).

Separar a decisão de capacidade paga da avaliação de qualidade do agente: corrigir contexto, comandos e testes continua necessário em qualquer provedor. Comparar alternativas com o mesmo corpus, dados, limites e critério de aceite. Não foi feita chamada de inferência nesta auditoria, nem alterado plano de cobrança.

Registrar por release e caminho (criação, edição e exportação):

- Taxa de sucesso sem reparo e após reparo; falhas por etapa e códigos estáveis.
- Tempo mediano e p95; consumo/custo por deck e por turno.
- Alterações fora do pedido, erros em números, sobreposições e perda de conteúdo.
- Conflitos de versão, exportações de versão incorreta e jobs órfãos.
- Adequação visual ao objetivo e aceitação humana do primeiro resultado.

Como metas iniciais de engenharia, buscar pelo menos 95% de conclusão no corpus controlado e zero perda de dados, quebra de trava ou acesso indevido nos cenários de aceite. Medir o desempenho antes de fixar metas de tempo e custo. Um corpus pequeno aprovado não demonstra essa mesma taxa em produção.

MCP público, colaboração simultânea com CRDT, animações, catálogo de fontes arbitrárias e ampliação de gráficos ficam depois dos marcos acima. A prioridade de produto é concluir com confiança o ciclo conversar → criar → editar → salvar → exportar.

## 9. Fontes locais principais

- [Plano anterior do estúdio](outdeck-studio-agente-canvas.md): arquitetura pretendida; alguns critérios ainda não foram cumpridos.
- [Segurança e autenticação](../changes/04-security-hardening-auth.md) e [estúdio](../changes/05-studio-agent-canvas.md): entregas registradas, com atualizações pendentes.
- [Agente](../../api/src/services/agent.ts), [documentos](../../api/src/services/documents.ts) e [rotas do documento](../../api/src/routes/documents.ts).
- [Comandos](../../packages/deck-model/src/commands.ts), [cena](../../packages/deck-model/src/scene.ts) e [guia de famílias](../../packages/deck-model/src/families.ts).
- [Store do estúdio](../../pptx-studio/apps/web/src/studio/store.ts), [canvas](../../pptx-studio/apps/web/src/studio/Canvas.tsx) e [inspector](../../pptx-studio/apps/web/src/studio/Inspector.tsx).
- [Render de gráficos](../../ops/reference-v4/processor/src/pptx/visuals/echarts-visual.ts) e [exportação de elementos](../../ops/reference-v4/processor/src/pptx/design-elements.ts).
- [CI](../../.github/workflows/ci.yml), [build do motor](../../engine/build.mjs) e [matriz determinística](../../ops/project-design/validate.mjs).
