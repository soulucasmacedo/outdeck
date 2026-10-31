# 04 · Endurecimento de segurança e login com Google (PocketBase)

Branch: `feat/security-hardening-auth`, baseada em `feat/coherent-style-mixing`.
Publicado na VPS em 2026-10-31 (release `/root/outdeck-release-20261031`).

## Login

- O navegador entra com Google pelo PocketBase (`pocketbase.figueira.cloud`, coleção `users_copylot`), usando o SDK `pocketbase` (popup OAuth2 e `/api/oauth2-redirect` já cadastrado no Google).
- Só entram contas já cadastradas na coleção, com `verified = true`, `status = "ativo"` e e-mail `@iprblefaroplastia.com.br` (`createRule` nulo impede autocadastro).
- A API valida cada token no PocketBase (`GET /api/collections/users_copylot/records/:id` com o próprio token), confere `verified`, `status` e domínio, e guarda o resultado por 60 s.
- O usuário é sincronizado na tabela `users` do OutDeck por e-mail (`papel` owner/admin → `admin`, demais → `member`). Projetos novos e revisões passam a ser atribuídos a quem pediu a geração (`job_events.payload.requestedBy`).
- `GET /api/v1/me` devolve o usuário autenticado.
- `OUTDECK_API_TOKEN` virou token de serviço (scripts e `fastify.inject` interno). Não é mais digitado no navegador.

Para dar acesso a alguém: criar o registro em `users_copylot` com o e-mail da pessoa e `status = ativo`. No primeiro login Google o PocketBase vincula a conta e marca `verified`.

## API

- Sem configuração de autenticação a API recusa requisições; `ALLOW_INSECURE_DEV=1` libera apenas fora de produção.
- `trustProxy` restrito a loopback e redes Docker; o rate limit de mídia passa a ser por usuário e não limita chamadas internas de serviço.
- Disparo para o n8n envia `X-OutDeck-Webhook-Secret` (`N8N_WEBHOOK_SECRET`).
- Erros 5xx não expõem mensagens internas; respostas trazem `requestId`.
- Imagem final sem dependências de desenvolvimento (`npm prune --omit=dev`).

## Processor

- Em produção não sobe sem `INTERNAL_API_TOKEN`; comparação em tempo constante; sem CORS.
- LibreOffice e pdftoppm via `execFile` (sem shell), perfil do LibreOffice isolado por conversão e no máximo `PROCESSOR_MAX_CONVERSIONS` (padrão 1) conversões simultâneas.
- Publicado como camada sobre a imagem atual (`Dockerfile.overlay`), sem reinstalar LibreOffice.

## n8n

- Webhook do Reference v5 com Header Auth (credencial "OutDeck - Segredo do webhook").
- Tokens literais removidos dos 14 nós HTTP; agora usam as credenciais "OutDeck - API interna" e "OutDeck - Processor".
- Workflows legados despublicados: Reference v4, Workers AI + Compositor Editorial e Pipeline Completo. O container `pptx-processor` (usado só por eles) foi parado com `restart=no`.
- Todos os tokens (serviço, interno, processor, webhook) foram trocados.

## VPS

- SSH apenas com chave (`/etc/ssh/sshd_config.d/00-outdeck-hardening.conf`), root só com chave, fail2ban no sshd.
- Portas publicadas pelo Docker (5432, 8080, 5678, 8888, 5001) bloqueadas na `eth0` pela cadeia `OUTDECK-PUBLIC-PORTS` em `DOCKER-USER` (`docker-public-ports-firewall.service`). Acesso interno e via nginx continua.
- nginx do OutDeck: `client_max_body_size 13m`, HSTS, `limit_req` em `/api/` e no disparo de geração, `server_tokens off`. Site `api.pptx.figueira.cloud` (HTTP sem DNS) desativado.
- API conecta ao Postgres pela rede `n8n_default` (host `postgres`).
- Backup diário de `pptx_studio` e `n8n_db` às 03:30 em `/root/backups/postgres-daily` (14 dias).

## Rollback

- Containers anteriores parados: `pptx-api-before-security-20261031`, `outdeck-processor-before-security-20261031`.
- Front anterior: `/root/outdeck-release-20261031/index.html.before`.
- Backup completo antes da mudança: `/root/backups/outdeck-hardening-20261031` (bancos, workflows, credenciais criptografadas, nginx, sshd, iptables).
- Para voltar o workflow: `n8n import:workflow` do backup e `publish:workflow`; os tokens antigos não são mais aceitos, então o rollback do workflow exige também voltar os containers anteriores.

## Pendências

Atualização de 31/10/2026: limpeza de cache recuperou cerca de 3,5 GB e a VPS passou de 97% para 91% de uso; swap de 2 GB está ativa. O backup do R2 foi restaurado em banco isolado e lido pela API. Agendamentos são UTC (00h30, 01h e 01h45 em Brasília). Detalhes em [06 · Confiabilidade](06-studio-reliability.md); as pendências históricas abaixo não representam todas o estado atual.

- Liberar disco (≈ 21 GB em imagens antigas e containers parados) para criar swap e incluir backup completo de todos os bancos, com cópia fora da VPS.
- Reiniciar a VPS (há atualização de kernel pendente) em janela combinada, pois afeta todos os projetos.
- Trocar as senhas do Postgres (`admin` e `pptx_studio`), que ficaram expostas à internet até 2026-10-31.
- Portas 3000 e 3001 (apps pm2 de outros projetos) continuam liberadas no UFW.
