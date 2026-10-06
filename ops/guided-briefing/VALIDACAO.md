# Briefing guiado do OutDeck — entrega e validação

Data: 05/10/2026. Publicação conferida às 14h19, horário de São Paulo.

## Resultado

O briefing guiado está publicado em [outdeck.figueira.cloud](https://outdeck.figueira.cloud/). O botão **Nova apresentação** abre o quiz. A interface e o contrato da API passaram em 68 verificações. As onze respostas adicionais foram persistidas no banco real e retornadas pela API para revisão e nova versão.

A geração completa não passou nesta rodada: as duas tentativas próprias falharam nos nodes Workers AI com HTTP 429, antes da composição e da renderização. Não foram gerados PDF ou PPTX novos neste teste. A validação anterior dos modelos e arquivos está documentada no [relatório Reference Studio v5](../reference-v5/VALIDACAO.md).

## Experiência de criação

| Etapa | Informações e instruções |
| --- | --- |
| Objetivo | Intenção da apresentação, título provisório, resultado esperado e organização em projeto novo ou existente. |
| Público | Quem recebe, familiaridade com o assunto, apresentação ao vivo/leitura independente e duração; dúvidas e objeções opcionais. |
| Mensagem | Ideia central, ação final, tom, pontos obrigatórios, assuntos a evitar e critérios de sucesso. |
| Conteúdo | Distinção entre proposta, fatos e conteúdo misto; material e fontes fornecidos pelo usuário. |
| Visual | Marca, quatro cores, quantidade de slides, atmosfera visual, direção das imagens, anexos e busca no Pexels. |
| Revisão | Resumo editável, fontes expansíveis, anexos, paleta e avisos sobre informações opcionais ausentes. |

As perguntas apresentam exemplos adequados à intenção escolhida. Campos obrigatórios e opcionais são identificados. O usuário escolhe a paleta; a seleção da composição continua com o agente.

### Respostas adicionais do quiz

`questionnaire` inclui: `presentationType`, `audienceKnowledge`, `deliveryContext`, `duration`, `audienceQuestions`, `mustInclude`, `avoid`, `successCriteria`, `contentStatus`, `brandName` e `imageDirection`.

As respostas entram no prompt junto com os campos tradicionais. O normalizador do workflow v5 já encaminha esse prompt ao agente; não foi necessário alterar o workflow para receber o quiz. A API valida o objeto, mantém os dados em `jobs.input_payload` e devolve o questionário nos detalhes de job e apresentação. Payloads antigos sem `questionnaire` continuam aceitos.

## Proteções implementadas

- Conferência de todas as etapas antes de gerar, inclusive depois de voltar e editar respostas.
- Recusa de campos obrigatórios contendo apenas espaços.
- Limites de tamanho, quatro cores hexadecimais completas e quantidade inteira de 3 a 20 slides.
- Limite de 32.000 caracteres no prompt completo, com orientação para resumir o conteúdo.
- Foco no primeiro campo inválido; abertura da seção de projeto quando recolhida.
- Respostas preservadas ao navegar entre etapas e após uma falha da API.
- Bloqueio imediato de envio repetido e reaproveitamento dos IDs já recebidos de projeto/apresentação na retentativa.
- Resposta 409 com job ativo encaminha para o acompanhamento existente.
- Confirmação ao descartar respostas alteradas e aviso ao sair da página com alterações.
- Avanço bloqueado durante envio ou importação de imagens.
- Lote de arquivos conferido antes do primeiro upload; PNG/JPG/WebP, até 8 imagens e 12 MB por arquivo, respeitando a configuração da API.
- Enter na busca de fotos não avança o formulário; resultado vazio fornece orientação.
- Labels, descrições e erros associados aos campos; radios nativos, foco contido no diálogo e navegação por teclado.
- Mensagem de limite do provedor em português na dashboard e na atividade, com indicação de que o briefing está salvo.

## Falhas encontradas e corrigidas

| Falha | Correção |
| --- | --- |
| Contraste insuficiente em instruções, indicadores, rodapé, área de imagens e aviso de revisão | Cores de texto ajustadas e retestadas nas varreduras de acessibilidade. |
| Cabeçalho da dashboard ultrapassava 320 px | Marca e navegação ajustadas para caber nessa largura. |
| Crédito do Pexels fragmentado em colunas no celular | Texto convertido em parágrafo contínuo. |
| Erro do provedor aparecia como instrução técnica em inglês | Mensagem compreensível, mantendo o acesso à revisão do briefing. |

## Validação automatizada da interface

O [resultado estruturado](artifacts/results.json) registra **68 verificações aprovadas**, seis cenários e nenhum erro JavaScript de página. São 31 verificações unitárias/de contrato e 37 grupos de verificações da interface.

| Cenário | Resultado |
| --- | --- |
| Desktop, 1440 × 1000 | Seis etapas, campos obrigatórios, edição, cores e slides inválidos, anexos, pesquisa/importação, falha de envio e clique repetido: aprovado. |
| Celular, 390 × 844 | Seis etapas, teclado, foco, campos opcionais e geração em projeto existente: aprovado. |
| Tela estreita, 320 × 740 | Seis etapas, largura, revisão e descarte sem criar registros: aprovado. |
| Geração já ativa | Encaminhamento para o job existente após 409: aprovado. |
| Nova versão de apresentação antiga | Compatibilidade com briefing sem quiz e envio na apresentação existente: aprovado. |
| Recuperação após limite do provedor | Mensagem em português e reabertura com título, opções e respostas preservados: aprovado. |

Também passaram TypeScript da API, TypeScript do frontend e a compilação Vite. As capturas das seis etapas foram inspecionadas em desktop e nas duas larguras de celular, incluindo as áreas inferiores com rolagem. As varreduras Axe no diálogo, com regras WCAG 2 A/AA e 2.1 AA, não apontaram violações nas situações examinadas. Isso não equivale a uma certificação integral de acessibilidade.

Esses testes usam Chrome/Chromium isolado, sem o perfil do usuário. As chamadas da interface usam fixtures e conferem os payloads com o schema real compilado. Upload, Pexels e falhas de rede nesse conjunto são simulados; sua aprovação não substitui a disponibilidade dos serviços externos.

## Validação com API e banco reais

Foi criado um projeto próprio de validação, com uma apresentação de oito slides e todos os onze campos do quiz. O envio utilizou o prompt produzido pelo mesmo helper do frontend.

- A API recusou um tipo inválido do quiz com HTTP 400 antes de criar o job.
- A geração válida foi aceita e encaminhada ao workflow configurado.
- A consulta direta de `jobs.input_payload` confirmou as onze respostas e o prompt completo.
- Os detalhes de job e apresentação devolveram exatamente o mesmo questionário.
- As quatro cores foram preservadas: `F4EDE2`, `382824`, `6B2A40` e `A96D58`.
- A seleção de composição permaneceu automática, com `style_selection: agent`.
- A primeira tentativa e uma retentativa terminaram em `FAILED` por HTTP 429 nos nodes Workers AI. A renderização não foi alcançada.

O [resultado da integração real](artifacts/live/validation.json) registra os IDs e os resultados dos dois jobs próprios. Esses IDs já foram removidos da produção após a captura do relatório.

### Limite do provedor

Foi confirmado HTTP 429, mas a causa específica — cota diária esgotada ou capacidade temporariamente indisponível — não foi confirmada. A [documentação oficial do Workers AI](https://developers.cloudflare.com/workers-ai/platform/errors/) descreve ambas as condições com esse status. A [documentação de preços e limites](https://developers.cloudflare.com/workers-ai/platform/pricing/) informa que a franquia gratuita diária é reiniciada às 00h UTC.

A revisão automática de permissões rejeitou um diagnóstico direto que reutilizaria a credencial armazenada nos parâmetros do workflow fora do fluxo normal. Essa sondagem não foi executada. A retentativa posterior utilizou a API e o workflow existentes, sem extração da credencial. Foi solicitado ao usuário apenas o consumo mostrado no painel da Cloudflare, para distinguir as causas.

## Publicação e backups

| Item | Estado conferido |
| --- | --- |
| Dashboard pública | HTTP 200; bundle final `index-LHSGHMPs.js` disponível. |
| API | Imagem `outdeck-api:guided-briefing-20261005`, saudável; banco `ok`. |
| Processador | `outdeck-processor-reference-v4`, saudável. |
| Workflow v5 | Ativo, webhook `pptx-generate-reference-v5`. |
| Workflow v4 | Preservado e ativo, com webhook próprio. |

Backup da API: `pptx-api-before-guided-briefing-20261005`.

Backup do frontend anterior à entrega: `/root/outdeck-release-20261005/guided-briefing/web-before`.

Backup adicional antes do ajuste das mensagens de erro: `/root/outdeck-release-20261005/guided-briefing/frontend-refinement/web-before`.

Não houve migração de banco nesta entrega. O questionário usa o JSON já existente no payload dos jobs.

## Limpeza dos testes

Foi removido somente o projeto próprio, sua apresentação e seus dois jobs encerrados. A [conferência da limpeza](artifacts/live/cleanup.json) confirmou zero jobs, arquivos e apresentações restantes para essa fixture. Nenhum arquivo de deck foi gerado nesta rodada, e nenhum anexo foi criado pelo fluxo, pois a falha ocorreu antes da busca de imagens.

## Limites e próximo passo

A criação guiada, a persistência e a recuperação do briefing estão entregues e verificadas nos percursos descritos. Para concluir uma nova validação de PDF/PPTX ponta a ponta, falta o Workers AI aceitar a geração. A próxima ação é conferir a cota no painel da Cloudflare e repetir uma geração quando o provedor estiver disponível.

Nenhum conjunto finito de testes garante ausência de todo erro de usabilidade, combinação de navegador ou falha externa. O relatório distingue as verificações aprovadas do teste de geração que efetivamente falhou.
