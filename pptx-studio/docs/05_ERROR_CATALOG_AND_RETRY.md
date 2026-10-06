# 5. Catálogo de Erros e Estratégia de Retry
**Produto:** PPTX Studio  
**Versão:** 1.0.0 (MVP)  
**Data:** 2026-08-18  

---

## 5.1. Taxonomia de Erros e Classificação

Os erros no PPTX Studio são categorizados de acordo com a camada de origem e sua recuperabilidade (transiente vs. fatal):

```
                               ┌─────────────┐
                               │  Erro Ocorre │
                               └──────┬──────┘
                                      │
                   ┌──────────────────┴──────────────────┐
                   ▼                                     ▼
        ┌─────────────────────┐               ┌─────────────────────┐
        │ Erro Transiente     │               │ Erro Determinístico │
        │ (Recuperável)       │               │ (Fatal / Não-recup.)│
        └──────────┬──────────┘               └──────────┬──────────┘
                   │                                     │
         retry_count < max_retries?                      ▼
          ┌────────┴────────┐                    Transição para FAILED
          ▼                 ▼                    Mensagem clara ao usuário
      (SIM: Retry       (NÃO: FAILED            Liberação de recursos
      Exponential        Dead Letter Log)
      + Jitter)
```

### Classificação de Severidade
- **LOW:** Não interrompe o fluxo principal (ex: falha ao extrair thumbnail de 1 slide; o `.pptx` continua válido).
- **MEDIUM:** Erro temporário em dependência externa (ex: Rate limit na OpenAI/Anthropic ou timeout de rede de 5s).
- **HIGH:** Erro de validação de payload, layout quebrado ou falta de asset obrigatório.
- **CRITICAL:** Falha de integridade no banco, falta de espaço em disco na VPS ou crash fatal do container.

---

## 5.2. Catálogo Oficial de Códigos de Erro

| Código do Erro | Camada | HTTP | Recuperável? | Severidade | Descrição e Causa Raiz | Ação Recomendada |
| :--- | :--- | :---: | :---: | :---: | :--- | :--- |
| `AUTH_INVALID_TOKEN` | API (Auth) | 401 | Não | LOW | Token JWT expirado, revogado ou malformado. | Reautenticar ou renovar token via refresh. |
| `AUTH_FORBIDDEN` | API (Auth) | 403 | Não | LOW | Usuário não tem permissão no projeto/apresentação. | Solicitar permissão ao proprietário. |
| `VALIDATION_SCHEMA_FAILED` | API / n8n | 422 | Não | LOW | Payload enviado não adere ao JSON Schema esperado. | Corrigir payload da requisição. |
| `JOB_CONCURRENCY_LOCKED` | API (Jobs) | 409 | Não | MEDIUM | Apresentação já possui um job ativo em execução. | Aguardar término ou cancelar job anterior. |
| `LLM_RATE_LIMIT_EXCEEDED` | n8n (LLM) | 429 | **Sim** | MEDIUM | Provedor de IA retornou HTTP 429 (Too Many Requests). | Retry automático com Exponential Backoff. |
| `LLM_REQUEST_TIMEOUT` | n8n (LLM) | 504 | **Sim** | MEDIUM | Chamada à API da LLM ultrapassou o limite de 30s. | Retry automático (até 3 tentativas). |
| `LLM_MALFORMED_OUTPUT` | n8n (LLM) | 502 | **Sim** | MEDIUM | A LLM retornou um texto que não é JSON válido. | Retry automático com prompt de correção (max 2). |
| `ASSET_NOT_FOUND` | Storage | 404 | Não | MEDIUM | O arquivo de imagem/logo referenciado não existe. | Verificar upload do asset antes de gerar. |
| `ASSET_CORRUPTED` | Storage | 422 | Não | MEDIUM | O binário do asset não é imagem válida (MIME inválido). | Reenviar arquivo de imagem íntegro. |
| `PPTX_TEMPLATE_CORRUPTED` | Processor | 500 | Não | HIGH | O template base `.pptx` está com XML corrompido. | Restaurar template padrão do sistema. |
| `PPTX_SHAPE_OVERFLOW` | Processor | 422 | Não | LOW | Texto excede os limites físicos da caixa do slide. | Processor aplica auto-shrink de fonte. |
| `PPTX_RENDER_CRASH` | Processor | 500 | **Sim** | HIGH | Crash inesperado do processo de compilação PPTX. | 1 retry; se persistir, marcar FAILED. |
| `PREVIEW_GENERATION_FAILED`| Processor | 500 | Não | LOW | Falha no LibreOffice/Sharp ao gerar thumbnail PNG. | Ignorar falha e liberar download do `.pptx`. |
| `STORAGE_DISK_FULL` | VPS / OS | 507 | Não | **CRITICAL** | Volume Docker `/data` sem espaço em disco disponível. | Alertar DevOps / rodar rotina de purge. |
| `JOB_WATCHDOG_TIMEOUT` | API / Worker| 504 | Não | HIGH | Job parado no mesmo status por mais de 300 segundos. | Abortar job, registrar TIMED_OUT e limpar. |

---

## 5.3. Estratégia de Retry e Algoritmo de Backoff

Para todos os erros marcados como **Recuperáveis (`Recuperável = Sim`)**, o sistema executa a política padronizada:

### Algoritmo de Backoff Exponencial com Full Jitter
$$T_{\text{wait}} = \min\left(T_{\text{max}}, T_{\text{base}} \times 2^{\text{retry\_count}}\right) + \text{random}(0, \text{Jitter}_{\text{max}})$$

- $T_{\text{base}} = 2.000\text{ ms}$ (2 segundos)
- $T_{\text{max}} = 30.000\text{ ms}$ (30 segundos)
- $\text{Jitter}_{\text{max}} = 1.000\text{ ms}$ (1 segundo de dispersão aleatória)
- $\text{Max Retries} = 3$

### Cronograma de Retentativas
1. **Tentativa 1 (Após falha inicial):** Espera entre $2.000\text{ms}$ e $3.000\text{ms}$.
2. **Tentativa 2 (Após 2ª falha):** Espera entre $4.000\text{ms}$ e $5.000\text{ms}$.
3. **Tentativa 3 (Após 3ª falha):** Espera entre $8.000\text{ms}$ e $9.000\text{ms}$.
4. **Exaustão:** Se a 3ª retentativa falhar, transiciona para `FAILED`, persiste `error_code` e emite evento SSE de erro.

---

## 5.4. Idempotência e Prevenção de Efeitos Colaterais

1. **Chave de Idempotência (`X-Idempotency-Key`):**
   - Ao requisitar `POST /presentations/:id/generate`, o cliente pode fornecer um cabeçalho de idempotência. Se omitido, o próprio `job_id` gerado serve como chave.
2. **Execução Única em n8n:**
   - O n8n recebe o `job_id` no payload. Caso o webhook seja reenviado por problema de rede, o n8n verifica via `GET /api/v1/jobs/:id` se o job já está em processamento antes de reiniciar as chamadas de IA.
3. **Sobrescrita Atômica de Arquivos:**
   - O `pptx-processor` gera arquivos em caminhos temporários `/data/scratch/{job_id}/...`. Apenas no sucesso final os arquivos são movidos (`atomic rename/mv`) para o diretório permanente `/data/generated/{job_id}/presentation.pptx`.

---

## 5.5. Dead Letter Handling e Auditoria

1. Quando um job atinge o estado `FAILED` ou `TIMED_OUT`:
   - Um registro é gravado em `job_events` com `event_type = 'JOB_FAILED_TERMINAL'` e o dump completo do erro em `payload`.
   - O campo `jobs.result_metadata` armazena o `stack_trace` sanitizado e os parâmetros que causaram a falha.
2. Não há travamento da apresentação: o status de `presentations` volta para `ready` (mantendo a revisão anterior intacta) ou `failed`, permitindo que o usuário altere o prompt e submeta novamente com 1 clique.
