# Recuperação de geração — Workers AI

Data: 06/10/2026, horário de São Paulo.

## Falha identificada

- Job informado: `827c96f1-007c-44a2-9f84-b716649e7d96`.
- Execução n8n: `11616`.
- Os nodes **Workers AI - Copy e Storyboard** e **Workers AI - Revisar copy** receberam HTTP **429**.
- A falha ocorreu antes da composição e renderização. O `ok: true` fornecido pelo usuário era a confirmação de que a API registrou `FAILED`.
- O fluxo encaminhava uma falha HTTP à revisão editorial, mesmo sem existir copy para revisar. Isso gerava chamadas adicionais sem corrigir a causa.
- A configuração anterior guardou apenas a mensagem genérica do n8n. Não há evidência suficiente para atribuir o erro original especificamente à cota diária ou à capacidade temporária.

## Correção publicada

- Resposta HTTP completa do Cloudflare, incluindo status e corpo, preservada para classificação antes da validação de copy.
- Cota diária esgotada, código `3036`: interrompe com mensagem em português; não chama revisão e não repete uma solicitação que depende da renovação da cota.
- HTTP 429 temporário, código `3040`, e HTTP 5xx: até três tentativas do pedido, com espera de 15 e 45 segundos; `Retry-After` numérico pode aumentar a espera até 60 segundos.
- Falhas de transporte continuam com as retentativas existentes do HTTP node; não são tratadas como copy inválida.
- Falhas de acesso e demais respostas recusadas recebem mensagens específicas.
- A revisão consulta a **resposta bem-sucedida aprovada**, evitando usar uma resposta 429 anterior quando uma retentativa posterior funciona.
- O callback registra o motivo específico também na atividade do job.
- Modelo `@cf/openai/gpt-oss-120b`, autenticação, copy, compositor, paleta, frontend e API preservados.

## Reteste real concluído

Foi solicitada uma nova geração da mesma apresentação pela API normal do OutDeck, usando o briefing salvo.

- Novo job: `bfcc8ce1-b170-4326-ae5a-9363caa3ada4`.
- Execução n8n: `11617`, encerrada em **Status - COMPLETED**.
- Workers AI: **HTTP 200 na primeira tentativa**.
- A copy passou na primeira validação; não foi necessário chamar a revisão.
- Resultado: **COMPLETED**, 100%, **PPTX + PDF + oito miniaturas**.
- PPTX: 648.498 bytes. PDF: 654.961 bytes.
- A nova geração foi mantida na apresentação do usuário; não é uma fixture descartável.
- O job antigo permanece como histórico da falha.
- Conferência final às 09h39 (São Paulo): nova revisão registrada, família `rounded_brand`, paleta enviada preservada; nodes e conexões publicados conferidos; API, banco, n8n e dashboard disponíveis.

[Abrir a geração concluída](https://outdeck.figueira.cloud/#/jobs/bfcc8ce1-b170-4326-ae5a-9363caa3ada4).

## Validação e limites

- 20 verificações locais do classificador: sucesso, cota, autorização, falhas temporárias, limite de tentativas, espera e preservação de resposta.
- O fluxo completo foi validado com o provedor real e o briefing do usuário.
- Esta execução real não precisou de espera nem de revisão; esses ramos tiveram validação de código, sem uma falha artificial injetada no workflow de produção.
- A correção trata bloqueios e preserva o diagnóstico. Não amplia nem contorna a cota gratuita do provedor.

## Recuperação

Backup completo do workflow anterior: `/root/outdeck-release-20261006/workers-ai-recovery/workflow-before.json`. A atualização foi feita a partir de uma exportação nova da VPS, sem substituir credenciais por cópias locais antigas.

Código e procedimento: [classificador](provider-response.js), [patch de workflow](patch-workflow.py), [validação](validate-provider.cjs) e [publicação](publish.sh).

A documentação oficial distingue [cota esgotada e capacidade temporária](https://developers.cloudflare.com/workers-ai/platform/errors/). A [cota gratuita é renovada às 00h UTC](https://developers.cloudflare.com/workers-ai/platform/pricing/), correspondentes às 21h em São Paulo.
