# OutDeck — dashboard e API Reference v4

## Publicação

A API principal foi recriada com `N8N_WEBHOOK_URL=https://n8n.figueira.cloud/webhook/pptx-generate-reference-v4` em 04/10/2026. A dashboard em `https://outdeck.figueira.cloud` usa `/api/v1` no mesmo domínio. O workflow anterior continua preservado no n8n.

## Uso

1. Entre com seu token de acesso habitual.
2. Clique em **Nova apresentação**, escolha um projeto existente ou crie um novo.
3. Preencha briefing, conteúdo, direção visual e revisão. Os sete estilos vêm da API; as fontes e cores acompanham a família selecionada. Para adaptar as cores, marque a opção da sua marca.
4. Acompanhe a geração. Ao concluir, navegue pelas prévias, abra o PDF ou baixe PDF/PPTX.
5. Na biblioteca, **Nova versão** usa o mesmo ID de apresentação e reaproveita o último briefing. Cada tentativa aparece no histórico. A última entrega concluída permanece disponível se uma nova tentativa falhar.
6. A lixeira de uma geração remove apenas aquela tentativa e seus arquivos. A lixeira da apresentação remove todas as versões e seus arquivos. O painel pede confirmação e impede exclusão durante processamento.

## Contratos alinhados

- `GET /studio/config`: famílias visuais, limites e disponibilidade de mídia, sem segredos.
- `GET /presentations`: biblioteca paginada com busca, projeto e status.
- `GET /presentations/:id`: apresentação, arquivos da revisão atual, histórico e briefing reutilizável.
- `GET /projects/:id`: contexto de um projeto.
- `GET /jobs/:id`: progresso, atividade, briefing e arquivos com `slideIndex`.
- `POST /presentations/:id/generate`: grava título, família e briefing na mesma apresentação; impede tentativas concorrentes; usa o contrato Reference v4 sem anexar instruções do compositor antigo.
- `DELETE /jobs/:id` e `DELETE /presentations/:id`: diretórios isolados são colocados em quarentena antes da transação; um rollback restaura os arquivos. A limpeza ocorre após o commit. Assets reutilizados são preservados.
- Gerações sem atualização há mais de duas horas são encerradas como `TIMED_OUT`. Callbacks atrasados não reabrem tentativas encerradas.
- Contagem de slides considera as prévias persistidas quando não há `slide_specs` naquela revisão.
- Downloads e prévias usam Bearer token. O token fica na sessão e não é incluído no bundle ou em URLs de arquivos.

## Backups na VPS

Release: `/root/outdeck-release-20261004/dashboard-v4`.

- API anterior: container parado `pptx-api-before-dashboard-v4-20261004`.
- Frontend anterior: `web-before/`.
- Configuração anterior: `api.env.before`.
- Banco antes da publicação: `pptx_studio.before.dump`.
- Inspect do container anterior: `api-container.before.json`.

Esses backups contêm configuração privada e ficam apenas na VPS. Não publique os exports/configurações.

## Verificações executadas

API e frontend compilaram. A verificação da publicação confirmou sete famílias, o pipeline `reference-v4`, 19 apresentações, 18 projetos e 61 gerações. Foram consultados arquivos persistidos, índices das prévias e uma prévia autenticada. Os três serviços estão saudáveis e as permissões dos diretórios de armazenamento foram conferidas. As 23 tentativas antigas sem atualização foram encerradas como timeout, mantendo seus registros. Nenhum deck novo foi enviado ao modelo durante essa publicação. Não houve inspeção visual da dashboard: a conexão de navegador da ferramenta de computer-use estava indisponível.

As três gerações completas e a galeria de 21 páginas do workflow são registradas em `../reference-v4/VALIDATION.md`. O conteúdo médico dessas amostras continua sendo rascunho de teste, sujeito a revisão profissional.

## Correção do callback — 04/10/2026

A geração `be1b3a56-9bf7-4da8-b1b4-e448323aa9a6` parou no callback DISPATCHED com `inconsistent types deduced for parameter $1`. A consulta usava o mesmo parâmetro como enum de status e como comparação sem tipo explícito. Os dois caminhos do callback, com e sem progresso, agora usam `$1::job_status_enum` tanto no `SET` quanto no `CASE`.

A API foi compilada e publicada como `outdeck-api:reference-v4-callback-fix-20261004`. Backup do container anterior: `pptx-api-before-callback-fix-20261004`; fonte e dump do banco em `callback-fix/` na release. Após a publicação, os callbacks DISPATCHED e FAILED da solicitação real passaram sem o erro de tipos.

A retomada encontrou também copy insuficiente. O Reference v4 agora calcula os problemas de todos os slides diretamente da resposta original, sem depender da mensagem de exceção formatada pelo n8n. A revisão corrige apenas os índices solicitados e uma nova validação verifica o deck completo. Os slides já aprovados são preservados. As duas tentativas encerradas por erro permanecem no histórico; a recuperação usa uma nova geração na mesma apresentação.

Resultado: geração `5c2d1f8c-21f1-4b04-aaea-befd5a051d32`, execução n8n `11596`, concluída com oito slides na apresentação `32acbfab-ac5a-489a-a629-828c36e3833c`. PDF, PPTX e oito prévias foram baixados pela API pública autenticada; tamanho e assinatura de todos os dez arquivos conferidos. A apresentação está `ready`, sem job ativo, e a revisão atual corresponde à geração concluída. As duas consultas do callback também foram compiladas no PostgreSQL com `PREPARE`, sem executar `UPDATE`.
