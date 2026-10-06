# PPTX Studio - Orchestration API (`apps/api`)

API de orquestração e gerenciamento de ciclo de vida de apresentações do **PPTX Studio**, construída com **Fastify** e **TypeScript**.

## 🚀 Funcionalidades

- **Health Check (`GET /health`)**: Verifica a saúde da API e a conectividade com o banco PostgreSQL.
- **Geração de Apresentação (`POST /presentations/:id/generate`)**:
  - Valida o UUID da apresentação.
  - Cria atomicamente o registro de job em `jobs` (status `QUEUED`) e log em `job_events`.
  - Atualiza o status da apresentação para `generating`.
  - Dispara o webhook para o orquestrador n8n (`N8N_WEBHOOK_URL`).
  - Retorna `202 Accepted` com `{ jobId, status: "QUEUED" }`.
- **Callback n8n (`POST /internal/n8n/callbacks`)**:
  - Atualiza o progresso (`jobs.progress_percentage`, `jobs.current_step`, `jobs.status`).
  - Registra eventos imutáveis na tabela `job_events`.
- **Callback Processador (`POST /internal/processor/callbacks`)**:
  - Finaliza o job (`status = 'COMPLETED'`).
  - Persiste metadados dos arquivos gerados (`generated_files`).
  - Atualiza o status da apresentação para `ready`.

---

## 📁 Estrutura de Pastas

```text
apps/api/
├── .env.example
├── package.json
├── tsconfig.json
├── README.md
└── src/
    ├── main.ts                     # Ponto de entrada, boot e graceful shutdown
    ├── server.ts                   # Configuração e plugins do Fastify
    ├── db/
    │   └── index.ts                # Pool de conexões PostgreSQL (pg)
    ├── routes/
    │   ├── health.ts               # Rota GET /health
    │   ├── presentations.ts        # Rota POST /presentations/:id/generate
    │   └── internal/
    │       ├── n8n.ts              # Callback interno do n8n
    │       └── processor.ts        # Callback interno do processador PPTX
    └── schemas/
        └── job.ts                  # Validações Zod (UUIDs, payloads, callbacks)
```

---

## 🛠️ Pré-requisitos

- **Node.js**: v20+ ou v22+
- **PostgreSQL**: Instância ativa com o schema do PPTX Studio carregado (ver `docs/04_DATABASE_SCHEMA.sql`).

---

## ⚙️ Configuração

1. Copie o arquivo de exemplo de ambiente:

```bash
cp .env.example .env
```

2. Ajuste as variáveis no seu `.env`:

```env
PORT=3000
HOST=0.0.0.0
DATABASE_URL=postgresql://pptx_studio:pptx_studio_secret_2026@localhost:5432/pptx_studio
N8N_WEBHOOK_URL=http://localhost:5678/webhook/pptx-generate
NODE_ENV=development
```

---

## 📦 Instalação e Execução

### 1. Instalar dependências
```bash
npm install
```

### 2. Rodar em ambiente de desenvolvimento (com auto-reload)
```bash
npm run dev
```

### 3. Fazer o build para produção
```bash
npm run build
```

### 4. Executar o bundle de produção
```bash
npm start
# ou: node dist/main.js
```

---

## 🧪 Exemplos de Teste (cURL)

### 1. Health Check
```bash
curl -s http://localhost:3000/health | jq .
```
**Resposta esperada (200 OK):**
```json
{
  "status": "ok",
  "uptime_seconds": 12,
  "timestamp": "2026-08-21T22:00:00.000Z",
  "db": "ok"
}
```

### 2. Disparar Geração de Apresentação
```bash
curl -X POST http://localhost:3000/presentations/a0eebc99-9c0b-4ef8-bb6d-6bb9bd380a11/generate \
  -H "Content-Type: application/json" \
  -d '{
    "prompt": "Apresentação executiva sobre IA Generativa no setor bancário",
    "tone": "executive",
    "slideCount": 8
  }' | jq .
```
**Resposta esperada (202 Accepted):**
```json
{
  "jobId": "f47ac10b-58cc-4372-a567-0e02b2c3d479",
  "status": "QUEUED",
  "presentationId": "a0eebc99-9c0b-4ef8-bb6d-6bb9bd380a11",
  "message": "Presentation generation job successfully queued."
}
```

### 3. Callback n8n (Simulação de Progresso)
```bash
curl -X POST http://localhost:3000/internal/n8n/callbacks \
  -H "Content-Type: application/json" \
  -d '{
    "jobId": "f47ac10b-58cc-4372-a567-0e02b2c3d479",
    "status": "GENERATING_OUTLINE",
    "progress": 25,
    "stepName": "Estruturando outline dos slides",
    "message": "Outline gerado pelo modelo com sucesso"
  }' | jq .
```

### 4. Callback Processador (Finalização de Renderização)
```bash
curl -X POST http://localhost:3000/internal/processor/callbacks \
  -H "Content-Type: application/json" \
  -d '{
    "jobId": "f47ac10b-58cc-4372-a567-0e02b2c3d479",
    "status": "COMPLETED",
    "artifacts": {
      "pptx": {
        "storage_key": "/data/generated/f47ac10b-58cc-4372-a567-0e02b2c3d479/deck.pptx",
        "size_bytes": 1048576,
        "sha256": "e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855"
      },
      "thumbnails": [
        {
          "slide_index": 0,
          "storage_key": "/data/generated/f47ac10b-58cc-4372-a567-0e02b2c3d479/previews/slide_0.png",
          "size_bytes": 125400,
          "sha256": "ca978112ca1bbdcafac231b39a23dc4da786eff8147c4e72b9807785afee48bb"
        }
      ]
    }
  }' | jq .
```
