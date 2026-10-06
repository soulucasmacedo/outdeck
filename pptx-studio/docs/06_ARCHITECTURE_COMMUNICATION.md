# 6. Arquitetura de Comunicação entre Componentes
**Produto:** PPTX Studio  
**Versão:** 1.0.0 (MVP)  
**Data:** 2026-08-18  

---

## 6.1. Topologia de Rede e Componentes na VPS

Todos os serviços são executados em uma única VPS gerenciados via **Docker Compose**, comunicando-se através de uma rede interna isolada (`studio-internal-net`). Somente o **Frontend / Reverse Proxy** expõe portas externas (HTTPS 443).

```
┌─────────────────────────────────────────────────────────────────────────────┐
│ VPS HOST (Docker Compose)                                                   │
│                                                                             │
│  [ Reverse Proxy / Nginx ] ── (Public HTTPS:443) ──► Internet / Usuários     │
│        │                                                                    │
│        ├─► /         ──► [ Frontend ] (React + Vite + TS) : Port 80          │
│        └─► /api/v1   ──► [ Node.js API ] (Express / Fastify + TS) : Port 4000│
│                                │                                            │
│   ┌────────────────────────────┼────────────────────────────┐               │
│   │ studio-internal-net        │                            │               │
│   ▼                            ▼                            ▼               │
│ [ PostgreSQL 15+ ]     [ n8n Orchestrator ]     [ pptx-processor ]         │
│ : Port 5432            : Port 5678              : Port 5000                 │
│                                │                            │               │
│   └────────────┬───────────────┴─────────────┬──────────────┘               │
│                ▼                             ▼                              │
│       [ Volume Compartilhado: pptx_storage (/data) ]                        │
│       ├── /data/assets/... (logos, imagens estáticas)                       │
│       ├── /data/scratch/... (arquivos temporários durante renderização)     │
│       └── /data/generated/... (arquivos finais .pptx e previews PNG)        │
└─────────────────────────────────────────────────────────────────────────────┘
```

---

## 6.2. Diagrama de Sequência End-to-End (Mermaid)

O fluxo a seguir detalha o ciclo completo de geração de uma apresentação de ponta a ponta:

```mermaid
sequenceDiagram
    autonumber
    actor User as Usuário (Browser)
    participant Front as Frontend (React + Vite)
    participant API as Node.js API (Backend)
    participant DB as PostgreSQL
    participant N8N as n8n (Orchestrator)
    participant LLM as LLM Provider (OpenAI/Claude)
    participant Proc as pptx-processor
    participant Vol as Shared Storage (/data)

    %% 1. Início do Job
    User->>Front: Preenche briefing e clica em "Gerar Apresentação"
    Front->>API: POST /api/v1/presentations/:id/generate (Bearer JWT, Payload)
    API->>DB: TRANSACTION: SELECT FOR UPDATE (Lock) + INSERT jobs (QUEUED) + UPDATE presentations(active_job_id, generating)
    API->>N8N: POST /webhook/generate-deck (X-Internal-Signature, job_id, prompt)
    API-->>Front: 202 Accepted { job_id: "uuid...", status: "QUEUED" }

    %% 2. Abertura do Stream SSE
    Front->>API: GET /api/v1/jobs/:id/events/stream (SSE)
    API-->>Front: Event: connected { job_id: "uuid..." }

    %% 3. Processamento no n8n
    N8N->>API: POST /internal/n8n/callbacks (status='DISPATCHED', progress=10)
    API->>DB: UPDATE jobs & INSERT INTO job_events
    API-->>Front: SSE Event: { status: "DISPATCHED", progress: 10 }

    N8N->>LLM: Prompt 1: Gerar Outline & Estrutura de Slides
    LLM-->>N8N: JSON com Outline (10 slides)
    N8N->>API: POST /internal/n8n/callbacks (status='GENERATING_OUTLINE', progress=25)
    API-->>Front: SSE Event: { status: "GENERATING_OUTLINE", progress: 25 }

    N8N->>LLM: Prompt 2: Expandir Copy, Bullets e Layouts detalhados
    LLM-->>N8N: Array completo de SlideSpecs
    N8N->>API: POST /internal/n8n/callbacks (status='EXPANDING_SLIDES', progress=50, slide_specs=[...])
    API->>DB: Salva slide_specs preliminares
    API-->>Front: SSE Event: { status: "EXPANDING_SLIDES", progress: 50 }

    %% 4. Renderização do PPTX
    N8N->>Proc: POST /api/v1/render (job_id, theme_config, slide_specs)
    Proc->>API: POST /internal/processor/callbacks (status='RENDERING_PPTX', progress=75)
    API-->>Front: SSE Event: { status: "RENDERING_PPTX", progress: 75 }

    Proc->>Vol: Lê assets locais (/data/assets/logo.png)
    Proc->>Vol: Escreve /data/scratch/:job_id/deck.pptx
    Proc->>Vol: Converte slides para PNG (/data/scratch/:job_id/previews/slide_*.png)
    Proc->>Vol: Move arquivos para /data/generated/:job_id/ (Atomic rename)

    Proc-->>N8N: 200 OK { pptx_path, file_size, thumbnails: [...] }
    Proc->>API: POST /internal/processor/callbacks (status='SUCCESS', thumbnails, file_meta)

    %% 5. Persistência Final e Conclusão
    API->>DB: TRANSACTION: Criar Revision + Inserir GeneratedFiles + Atualizar Job (COMPLETED, progress=100) -> presentations.status='ready'
    API-->>Front: SSE Event: { status: "COMPLETED", progress: 100, download_urls: {...} }
    Front->>User: Exibe carrossel de previews e botão "Baixar .PPTX"
```

---

## 6.3. Protocolos de Comunicação e Segurança

### 1. Frontend ◄► Node.js API
- **Formato:** REST / JSON sobre HTTPS.
- **Autenticação:** Header `Authorization: Bearer <JWT_ACCESS_TOKEN>`.
- **Tempo Real:** Server-Sent Events (SSE) via `GET /api/v1/jobs/:id/events/stream`.
  - Headers: `Content-Type: text/event-stream`, `Cache-Control: no-cache`, `Connection: keep-alive`.
  - Suporte nativo a reconexão automática com cabeçalho `Last-Event-ID`.

### 2. Node.js API ◄► n8n Orchestrator
- **Formato:** HTTP POST síncrono/assíncrono direto na rede Docker (`http://n8n:5678/webhook/...`).
- **Autenticação e Integridade:** Assinatura HMAC-SHA256 no header `X-Internal-Signature`.
  - `signature = HMAC_SHA256(payload_json, INTERNAL_WEBHOOK_SECRET)`
  - A API valida o timestamp (`X-Timestamp`) para mitigar ataques de replay.

### 3. n8n ◄► pptx-processor
- **Formato:** HTTP REST interno (`http://pptx-processor:5000/api/v1/render`).
- **Timeout:** Timeout estendido de 120s para acomodar decks grandes com renderização de thumbnails.
- **Volume:** Passagem apenas de caminhos relativos ao volume `/data`, evitando tráfego de megabytes de imagens pela rede HTTP.

### 4. pptx-processor ◄► Node.js API
- **Formato:** Webhook de callback interno (`http://api:4000/api/v1/internal/processor/callbacks`).
- **Segurança:** Header `X-Internal-Signature` idêntico ao do n8n.

---

## 6.4. Estrutura dos Payloads de Comunicação

### A. API ➔ n8n (Disparo do Job)
```json
{
  "job_id": "550e8400-e29b-41d4-a716-446655440000",
  "presentation_id": "9b1deb4d-3b7d-4bad-9bdd-2b0d7b3dcb6d",
  "prompt": "Apresentação executiva sobre a migração de microsserviços para Kubernetes",
  "slide_count_target": 8,
  "tone": "executive",
  "language": "pt-BR",
  "theme_config": {
    "primary_color": "#0F172A",
    "secondary_color": "#3B82F6",
    "accent_color": "#10B981",
    "background_color": "#FFFFFF",
    "font_header": "Inter",
    "font_body": "Inter",
    "aspect_ratio": "16:9"
  },
  "project_assets": [
    {
      "asset_id": "a0eebc99-9c0b-4ef8-bb6d-6bb9bd380a11",
      "type": "logo",
      "storage_key": "assets/project-123/org_logo.png"
    }
  ]
}
```

### B. n8n ➔ pptx-processor (Comando de Renderização `POST /api/v1/render`)
```json
{
  "job_id": "550e8400-e29b-41d4-a716-446655440000",
  "presentation_title": "Migração para Kubernetes",
  "theme_config": {
    "primary_color": "0F172A",
    "secondary_color": "3B82F6",
    "accent_color": "10B981",
    "background_color": "FFFFFF",
    "font_header": "Arial",
    "font_body": "Arial",
    "aspect_ratio": "16:9"
  },
  "slides": [
    {
      "slide_index": 0,
      "layout_type": "title_slide",
      "title": "Migração Estratégica para Kubernetes",
      "subtitle": "Modernização de Infraestrutura e Escalabilidade para 2026",
      "structured_content": {
        "author": "Tech Lead Platform",
        "date": "Agosto 2026"
      },
      "speaker_notes": "Abertura destacando os ganhos de eficiência e estabilidade.",
      "asset_mappings": [
        { "placeholder_id": "main_logo", "storage_key": "assets/project-123/org_logo.png" }
      ]
    },
    {
      "slide_index": 1,
      "layout_type": "two_columns",
      "title": "Cenário Atual vs. Arquitetura Alvo",
      "subtitle": "Comparativo de gargalos e oportunidades",
      "structured_content": {
        "left_column": {
          "heading": "Legado (VMs Isoladas)",
          "bullets": ["Deploy manual e lento", "Escalabilidade vertical cara", "Alto overhead operacional"]
        },
        "right_column": {
          "heading": "Target (K8s Cluster)",
          "bullets": ["Autoscaling horizontal (HPA)", "Rollouts automatizados sem downtime", "Otimização de custos de computação"]
        }
      },
      "speaker_notes": "Enfatizar a redução de custos e disponibilidade no alvo.",
      "asset_mappings": []
    }
  ]
}
```

### C. pptx-processor ➔ Retorno do Render (`200 OK`) e Manifesto
```json
{
  "job_id": "550e8400-e29b-41d4-a716-446655440000",
  "status": "completed",
  "artifacts": {
    "pptx": {
      "storage_key": "generated/550e8400-e29b-41d4-a716-446655440000/presentation.pptx",
      "size_bytes": 1458920,
      "sha256": "e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855"
    },
    "pdf": {
      "storage_key": "generated/550e8400-e29b-41d4-a716-446655440000/presentation.pdf",
      "size_bytes": 284100,
      "sha256": "ef2d127de37b942baad06145e54b0c619a1f22327b2ebbcfbec78f5564afe39d"
    },
    "thumbnails": [
      {
        "slide_index": 0,
        "storage_key": "generated/550e8400-e29b-41d4-a716-446655440000/preview_slide_0.png",
        "size_bytes": 124500,
        "sha256": "4b227777d4dd1fc61c6f884f48641d02b4d121d3fd328cb08b5531fcacdabf8a"
      },
      {
        "slide_index": 1,
        "storage_key": "generated/550e8400-e29b-41d4-a716-446655440000/preview_slide_1.png",
        "size_bytes": 141200,
        "sha256": "ef2d127de37b942baad06145e54b0c619a1f22327b2ebbcfbec78f5564afe39d"
      }
    ]
  },
  "validation": {
    "pptx_non_empty": true,
    "pptx_zip_valid": true,
    "pdf_generated": true,
    "thumbnails_generated": true,
    "warnings": []
  }
}
```


---

## 6.5. Estrutura do Volume Compartilhado e Retenção

```
/data (Volume Docker: pptx_storage)
├── assets/
│   └── {project_id}/
│       ├── logo_primary.png
│       └── brand_banner.jpg
├── scratch/
│   └── {job_id}/                     <-- Limpo automaticamente após término
│       ├── raw_slides.json
│       ├── temp_deck.pptx
│       └── temp_preview_*.png
└── generated/
    └── {job_id}/                     <-- Persistido para download
        ├── presentation.pptx
        ├── presentation.pdf
        ├── preview_slide_0.png
        └── preview_slide_1.png
```

### Política de Retenção e Purge
1. **Scratch:** Excluído imediatamente após o callback com sucesso do `pptx-processor` ou em caso de erro fatal no rollback.
2. **Generated Files:** Retidos por 30 dias por padrão. Um cron job diário (`node cron/cleanup_expired_files.js`) remove binários expirados e atualiza `generated_files.expires_at`.
