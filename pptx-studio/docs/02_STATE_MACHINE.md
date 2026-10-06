# 2. Máquina de Estados para Jobs de Geração de Deck
**Componente:** Lifecycle de Jobs (`jobs` e `job_events`)  
**Versão:** 1.0.0  
**Data:** 2026-08-18  

---

## 2.1. Visão Geral da Máquina de Estados

O ciclo de vida de um job de geração de apresentação é estritamente transicional e determinístico. Nenhum job pode pular etapas sem validação de pré-condições. Todas as transições geram um registro imutável em `job_events` e disparam um evento SSE para o frontend.

---

## 2.2. Diagrama de Estados (Mermaid)

```mermaid
stateDiagram-v2
    [*] --> QUEUED : Criação do Job (POST /api/v1/presentations/:id/generate)
    
    QUEUED --> DISPATCHED : Webhook n8n aceito (202 Accepted)
    QUEUED --> CANCELLED : Usuário cancela antes do disparo
    QUEUED --> FAILED : Falha de rede/disparo para n8n
    
    DISPATCHED --> GENERATING_OUTLINE : n8n inicia workflow
    DISPATCHED --> CANCELLED : Cancelado pelo usuário
    DISPATCHED --> TIMED_OUT : Sem resposta em 60s
    
    GENERATING_OUTLINE --> EXPANDING_SLIDES : Outline e layout definidos
    GENERATING_OUTLINE --> RETRYING : Falha de timeout/rate limit da LLM
    GENERATING_OUTLINE --> CANCELLED : Cancelado pelo usuário
    GENERATING_OUTLINE --> FAILED : LLM output inválido (JSON parse error)
    
    EXPANDING_SLIDES --> WAITING_FOR_ASSETS : Specs de todos os slides prontas
    EXPANDING_SLIDES --> RETRYING : Falha transitória na LLM
    EXPANDING_SLIDES --> FAILED : Falha não recuperável
    EXPANDING_SLIDES --> CANCELLED : Cancelado pelo usuário
    
    WAITING_FOR_ASSETS --> RENDERING_PPTX : Assets validados e baixados no volume
    WAITING_FOR_ASSETS --> FAILED : Asset obrigatório ausente/corrompido
    WAITING_FOR_ASSETS --> CANCELLED : Cancelado pelo usuário
    
    RENDERING_PPTX --> GENERATING_PREVIEWS : Arquivo .pptx compilado com sucesso
    RENDERING_PPTX --> RETRYING : Falha transitória no pptx-processor
    RENDERING_PPTX --> FAILED : Erro de renderização de XML/layout
    RENDERING_PPTX --> CANCELLED : Cancelado pelo usuário
    
    GENERATING_PREVIEWS --> PERSISTING_RESULTS : Thumbnails gerados
    GENERATING_PREVIEWS --> PERSISTING_RESULTS : Falha não crítica de thumbnail (com aviso)
    GENERATING_PREVIEWS --> CANCELLED : Cancelado pelo usuário
    
    PERSISTING_RESULTS --> COMPLETED : Revisão salva e arquivos registrados
    PERSISTING_RESULTS --> FAILED : Falha de banco/disco ao persistir
    
    RETRYING --> DISPATCHED : Tentativa rearmada (retry_count < max_retries)
    RETRYING --> FAILED : Limite de retentativas atingido
    
    COMPLETED --> [*]
    FAILED --> [*]
    CANCELLED --> [*]
    TIMED_OUT --> [*]
```

---

## 2.3. Dicionário de Estados

| Estado | Descrição | % Progresso Típico | Responsável |
| :--- | :--- | :---: | :--- |
| `QUEUED` | Job registrado no PostgreSQL, aguardando dispatch para n8n. | 0% | Node.js API |
| `DISPATCHED` | Webhook entregue com sucesso ao n8n. | 10% | Node.js API / n8n |
| `GENERATING_OUTLINE` | LLM está estruturando a narrativa, temas e divisão de slides. | 25% | n8n (LLM) |
| `EXPANDING_SLIDES` | LLM gerando textos detalhados, bullets, estatísticas e layout spec. | 50% | n8n (LLM) |
| `WAITING_FOR_ASSETS` | Validação e download de logos, imagens e ícones no storage local. | 65% | n8n / API |
| `RENDERING_PPTX` | `pptx-processor` montando o arquivo binário `.pptx`. | 80% | pptx-processor |
| `GENERATING_PREVIEWS` | Extração de thumbnails das páginas e pré-visualizações em imagem. | 90% | pptx-processor |
| `PERSISTING_RESULTS` | Criação da `revision`, registro em `generated_files` e `slide_specs`. | 95% | Node.js API |
| `COMPLETED` | Apresentação pronta, arquivos disponíveis para download. | 100% | Node.js API |
| `RETRYING` | Erro transitório detectado; incremento de `retry_count` e backoff. | - | n8n / Node.js API |
| `FAILED` | Erro terminal ou estouro de retentativas. Registra `error_code`. | - | Todos |
| `CANCELLED` | Abortado explicitamente pelo usuário via endpoint de cancelamento. | - | Node.js API |
| `TIMED_OUT` | Excedeu o timeout de etapa (60s) ou o timeout global do job (300s). | - | Node.js API (Watchdog) |

---

## 2.4. Matriz de Transições e Regras de Negócio

> **Política Unificada de Timeouts:**
> - **Timeout de Etapa (60s):** Se qualquer etapa operacional (`DISPATCHED`, `GENERATING_OUTLINE`, `EXPANDING_SLIDES`, `RENDERING_PPTX`, etc.) não reportar progresso em até 60 segundos, o watchdog aciona timeout ou retry.
> - **Timeout Global do Job (300s):** O tempo total de vida do job (da criação ao `COMPLETED`) não pode exceder 300 segundos (5 minutos). Ao atingir 300s, o job é transicionado compulsoriamente para `TIMED_OUT`.

| Estado Origem | Estado Destino | Evento de Gatilho | Pré-condição / Guarda | Efeito Colateral |
| :--- | :--- | :--- | :--- | :--- |
| `none` | `QUEUED` | `POST /jobs` | Apresentação e Projeto válidos | Criação de job com `retry_count = 0` |
| `QUEUED` | `DISPATCHED` | `job.dispatch` | Resposta HTTP 200/202 do webhook n8n | Log de evento `DISPATCH_SUCCESS` |
| `DISPATCHED` | `GENERATING_OUTLINE` | `n8n.step_start` | Workflow n8n ativo | Atualiza `current_step` e SSE broadcast |
| `GENERATING_OUTLINE` | `EXPANDING_SLIDES` | `n8n.outline_ready` | JSON de outline validado contra schema | Salva rascunho de outline temporário |
| `EXPANDING_SLIDES` | `WAITING_FOR_ASSETS` | `n8n.specs_ready` | Array de slides válido contra `SlideSpecSchema` | Valida integridade dos payloads |
| `WAITING_FOR_ASSETS` | `RENDERING_PPTX` | `processor.start` | Chamada HTTP ao `pptx-processor` aceita | Transfere specs formatadas |
| `RENDERING_PPTX` | `GENERATING_PREVIEWS` | `processor.rendered` | Arquivo `.pptx` gerado no storage compartilhado | Validação de arquivo não-vazio (> 0 bytes) |
| `GENERATING_PREVIEWS` | `PERSISTING_RESULTS` | `processor.previews_done` | Thumbnails salvos ou timeout tolerado | Prepara transação de banco |
| `PERSISTING_RESULTS` | `COMPLETED` | `api.persist_success` | Transação SQL finalizada com sucesso | Cria `revisions`, notifica cliente via SSE |
| `*` (não terminal) | `CANCELLED` | `POST /jobs/:id/cancel` | Status não está em estado terminal | Emite cancelamento para n8n/processor |
| `*` (não terminal) | `RETRYING` | `system.error_transient` | `retry_count < max_retries` | `retry_count++`, agenda novo disparo |
| `RETRYING` | `FAILED` | `system.max_retries` | `retry_count >= max_retries` | Registra erro final, limpa arquivos temporários |
| `*` (não terminal) | `TIMED_OUT` | `cron.watchdog_check` | Etapa > 60s sem resposta OU Tempo total do Job > 300s | Transição forçada para falha por timeout |


---

## 2.5. Estratégia de Rollback e Limpeza de Recursos

1. **Falha antes da persistência:** Se um job falhar em `RENDERING_PPTX` ou `GENERATING_PREVIEWS`, os arquivos parciais gerados no diretório temporário (`/data/scratch/{job_id}/*`) são excluídos por um cleanup hook.
2. **Atomicidade da Revisão:** A criação de registros em `slide_specs`, `revisions` e `generated_files` é realizada dentro de uma **única transação PostgreSQL**. Em caso de falha no commit, o rollback ocorre sem deixar registros órfãos.
3. **Cancelamento Ativo:** Ao receber requisição de cancelamento, a API envia sinal `POST /cancel` ao n8n e ao `pptx-processor` informando o `job_id` para abortar processos de renderização e fechar descritores de arquivo.

---

## 2.6. Projeção de Estados: `jobs.status` (Operacional) vs. `presentations.status` (Alto Nível)

Para evitar estados conflitantes entre frontend, API e o pipeline assíncrono, adota-se um modelo de **dois níveis de status**:
- **`presentations.status` (Macro / Visão de Produto):** Reflete o estado geral da apresentação na interface do usuário (ex: listagens, cards de projeto, permissão para editar ou exportar).
- **`jobs.status` (Micro / Operacional Detalhado):** Reflete a etapa exata de execução técnica no pipeline de IA e renderização, consumido em tempo real via SSE.
- **`presentations.active_job_id` (Lock Operacional):** Ponteiro exclusivo para o job corrente, garantindo que callbacks atrasados ou jobs obsoletos não sobrescrevam o status de um job mais recente.

---

### Tabela de Projeção e Matriz de Resiliência

| `jobs.status` (Operacional) | Há Revisão Anterior? (`current_revision_id`) | `presentations.status` (Produto) | `active_job_id` | Comportamento no Frontend / Regra de Negócio |
| :--- | :---: | :--- | :---: | :--- |
| `QUEUED` | Qualquer | `generating` | Mantém `job_id` | Apresentação em processamento; exibe badge "Enfileirado". |
| `DISPATCHED` | Qualquer | `generating` | Mantém `job_id` | Webhook aceito pelo n8n; barra de progresso em 10%. |
| `GENERATING_OUTLINE` | Qualquer | `generating` | Mantém `job_id` | LLM sintetizando narrativa e estrutura de slides (progresso 25%). |
| `EXPANDING_SLIDES` | Qualquer | `generating` | Mantém `job_id` | LLM expandindo copy, bullets e layout de cada slide (progresso 50%). |
| `WAITING_FOR_ASSETS` | Qualquer | `generating` | Mantém `job_id` | Download e validação de logos e mídias no storage (progresso 65%). |
| `RENDERING_PPTX` | Qualquer | `generating` | Mantém `job_id` | Microserviço compilando arquivo binário `.pptx` (progresso 80%). |
| `GENERATING_PREVIEWS` | Qualquer | `generating` | Mantém `job_id` | Extração de thumbnails das páginas (progresso 90%). |
| `PERSISTING_RESULTS` | Qualquer | `generating` | Mantém `job_id` | Gravação da transação de revisão no banco (progresso 95%). |
| `RETRYING` | Qualquer | `generating` | Mantém `job_id` | Retry automático com backoff; badge "Tentando novamente". |
| `COMPLETED` | Qualquer | `ready` | `NULL` | Nova revisão consolidada; download e previews liberados. |
| `FAILED` | **Sim** | **`ready`** | `NULL` | **Resiliência:** Deck anterior permanece 100% funcional. Banner: *"Última geração falhou — versão anterior continua disponível."* |
| `FAILED` | **Não** | **`failed`** | `NULL` | Apresentação virgem falhou; exibe detalhes do erro e botão "Tentar Novamente". |
| `TIMED_OUT` | **Sim** | **`ready`** | `NULL` | Deck anterior preservado. Banner de alerta de timeout no pipeline. |
| `TIMED_OUT` | **Não** | **`failed`** | `NULL` | Apresentação virgem expirou; libera interface para nova tentativa. |
| `CANCELLED` | **Sim** | **`ready`** | `NULL` | Cancelamento de regeneração mantém o deck anterior ativo. |
| `CANCELLED` | **Não** | **`draft`** | `NULL` | Cancelamento de criação virgem retorna a apresentação para rascunho. |

---

### Ordem Estrita da Transação de Persistência (`COMPLETED`)

Para garantir que uma apresentação **nunca** seja marcada como `ready` antes que os artefatos estejam 100% gravados e validados, a API executa a transação atômica na seguinte ordem determinística:

1. **Validação de Artefatos:** Verifica integridade física dos arquivos `.pptx` e thumbnails no volume `/data`.
2. **Criação da Revisão:** `INSERT INTO revisions (...) RETURNING id;`
3. **Persistência de Slides:** `INSERT INTO slide_specs (...)` vinculados ao `revision_id`.
4. **Registro de Arquivos:** `INSERT INTO generated_files (...)` com checksums e paths.
5. **Atualização do Ponteiro Ativo:** `UPDATE presentations SET current_revision_id = :new_revision_id WHERE id = :presentation_id;`
6. **Conclusão do Job:** `UPDATE jobs SET status = 'COMPLETED', progress_percentage = 100, completed_at = NOW() WHERE id = :job_id;`
7. **Projeção Automática via Trigger:** O trigger `sync_presentation_status_from_job` projeta `presentations.status = 'ready'` e define `active_job_id = NULL`.

---

## 2.7. Criação Segura de Jobs com Lock Pessimista (`FOR UPDATE`)

Para impedir que requisições simultâneas criem múltiplos jobs ativos concorrentes para a mesma apresentação, a API implementa lock de linha explícito no banco:

```sql
BEGIN;

-- 1. Adquire lock exclusivo na linha da apresentação
SELECT id, active_job_id 
FROM presentations 
WHERE id = :presentation_id 
FOR UPDATE;

-- 2. Regra de guarda: se active_job_id != NULL, aborta e retorna HTTP 409 Conflict
-- (garante no máximo 1 job ativo por apresentação)

-- 3. Insere o novo job
INSERT INTO jobs (
    presentation_id,
    revision_id,
    job_type,
    status,
    progress_percentage,
    current_step
)
VALUES (
    :presentation_id,
    :revision_id,
    'generate_full_deck',
    'QUEUED',
    0,
    'Job enfileirado'
)
RETURNING id;

-- 4. Vincula o active_job_id e projeta status inicial
UPDATE presentations 
SET 
    active_job_id = :job_id,
    status = 'generating',
    updated_at = NOW()
WHERE id = :presentation_id;

COMMIT;
```

---

## 2.8. Pipeline de Atualização de Estados e Gravação de `job_events`

A gravação do histórico em `job_events` é de responsabilidade da camada de aplicação (Node.js API), garantindo contexto semântico rico, mensagens legíveis e payloads sanitizados.

Toda transição de estado no ciclo de vida obedece ao seguinte pipeline atômico:

```
┌─────────────────────────────────────────────────────────────┐
│ 1. UPDATE jobs SET status = :new_status, ...                │
│    ├── Trigger BEFORE: Valida transição permitida (SQL Err) │
│    └── Trigger AFTER: Projeta presentations.status          │
│ 2. INSERT INTO job_events (job_id, event_type, status, ...) │
│ 3. COMMIT Transação                                         │
│ 4. Broadcast do Evento SSE para o Frontend                  │
└─────────────────────────────────────────────────────────────┘
```

> **Imutabilidade de Estados Terminais:** Os estados `COMPLETED`, `FAILED`, `CANCELLED` e `TIMED_OUT` são estritamente imutáveis. O trigger `validate_job_status_transition` bloqueará qualquer tentativa de reabrir um job finalizado. Qualquer nova tentativa requer a criação de um **novo job**.

---

## 2.9. Checklist de Testes de Integridade da Máquina de Estados

Antes de liberar o pipeline para produção, o banco e a API devem ser validados contra a seguinte bateria de 9 casos de teste:

1. **Criação de Apresentação Virgem:** Criar apresentação sem revisão $\rightarrow$ `status = draft`, `current_revision_id = NULL`, `active_job_id = NULL`.
2. **Disparo do Primeiro Job (Job A):** Criar Job A $\rightarrow$ `active_job_id = A`, `presentations.status = generating`.
3. **Avanço de Etapas de Job A:** Transicionar A para `GENERATING_OUTLINE` $\rightarrow$ `presentations.status = generating`.
4. **Prevenção de Concorrência (Lock):** Tentar criar Job B enquanto A está ativo $\rightarrow$ API retorna `HTTP 409 Conflict`.
5. **Rejeição de Callback Atrasado:** Simular callback de um job antigo/desconectado após encerramento $\rightarrow$ trigger ignora e não altera `presentations.status`.
6. **Conclusão com Sucesso (Job A):** Concluir A seguindo a transação de 7 passos $\rightarrow$ `current_revision_id = Rev_A`, `status = ready`, `active_job_id = NULL`.
7. **Falha em Regeneração (Job C):** Criar Job C de nova versão e simular falha terminal (`FAILED`) $\rightarrow$ `presentations.status = ready`, `current_revision_id` preserva `Rev_A`, `active_job_id = NULL` (usuário não perde o deck anterior).
8. **Falha em Apresentação Virgem:** Criar nova apresentação sem versão anterior e falhar o job $\rightarrow$ `presentations.status = failed`, `current_revision_id = NULL`.
9. **Bloqueio de Transição Inválida:** Tentar transicionar Job C de `FAILED` para `RENDERING_PPTX` $\rightarrow$ Banco de dados rejeita com erro SQL `ERRCODE 23514` (transição inválida em estado terminal).



