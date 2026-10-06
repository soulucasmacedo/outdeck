# OutDeck PPTX Processor Microservice

## Visual system

The processor supports three visual directions through `theme_config.visual_style`:

- `editorial_minimal` — warm paper background, editorial typography, and restrained accent color.
- `executive_dark` — deep navy surfaces with teal and amber accents.
- `bold_future` — asymmetric compositions with high contrast and a vivid chartreuse accent.

Each direction uses the seven layout identifiers already defined by the database: `title_slide`, `bullet_points`, `two_columns`, `stat_highlight`, `quote`, `table_grid`, and `closing_slide`. Theme color fields can override the selected palette.

Microserviço dedicado e autônomo responsável pela renderização física de arquivos Microsoft PowerPoint (`.pptx`), conversão para PDF e geração de thumbnails de preview PNG a partir de especificações estruturadas de slides (`slide_specs`).

---

## 🚀 Endpoints da API

| Método | Rota | Descrição | Autenticação |
| :--- | :--- | :--- | :--- |
| `GET` | `/health` | **Liveness Probe**: Confirma que o processo Node.js está vivo e respondendo. | Pública |
| `GET` | `/ready` | **Readiness Probe**: Verifica permissão de escrita em `/data` e ferramentas do sistema. | Pública |
| `POST` | `/api/v1/render` | **Render Endpoint**: Recebe o payload do job e compila o `.pptx`, `.pdf` e thumbnails. | `X-Internal-Token` (Opcional) |

---

## 📋 Formato do Payload de Renderização (`POST /api/v1/render`)

```json
{
  "job_id": "550e8400-e29b-41d4-a716-446655440000",
  "presentation_title": "PPTX Studio Demo",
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
      "title": "Apresentação Estratégica",
      "subtitle": "Modernização de Plataforma",
      "structured_content": { "author": "Tech Team", "date": "2026" },
      "speaker_notes": "Abertura executiva."
    },
    {
      "slide_index": 1,
      "layout_type": "bullet_points",
      "title": "Pilares de Arquitetura",
      "subtitle": "Garantias de resiliência e isolamento",
      "structured_content": {
        "bullets": [
          "Separação de containers na VPS",
          "Lock pessimista FOR UPDATE na criação de jobs",
          "Auditoria com SHA-256 e manifest.json"
        ]
      }
    },
    {
      "slide_index": 2,
      "layout_type": "two_columns",
      "title": "Comparativo Operacional",
      "subtitle": "Antes vs. Depois",
      "structured_content": {
        "left_column": {
          "heading": "Processo Manual",
          "bullets": ["Horas de formatação", "Erros de alinhamento"]
        },
        "right_column": {
          "heading": "PPTX Studio",
          "bullets": ["Geração em segundos", "100% nativo e editável"]
        }
      }
    }
  ]
}
```

---

## 📦 Resposta e Manifesto de Artefatos (`200 OK`)

```json
{
  "job_id": "550e8400-e29b-41d4-a716-446655440000",
  "status": "completed",
  "artifacts": {
    "pptx": {
      "storage_key": "generated/550e8400-e29b-41d4-a716-446655440000/presentation.pptx",
      "size_bytes": 142560,
      "sha256": "4b227777d4dd1fc61c6f884f48641d02b4d121d3fd328cb08b5531fcacdabf8a"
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
        "size_bytes": 45100,
        "sha256": "..."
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

## 🔒 Segurança e Resiliência
1. **Sem Caminhos Absolutos no Payload:** Utiliza exclusivamente chaves relativas sanitizadas (`storage_key`), impedindo ataques de *Directory Traversal* (`../`).
2. **Validação Rígida de `job_id`:** O identificador precisa ser um UUID v4 válido; caminhos no disco são restritos a `/data/scratch/{job_id}` e `/data/generated/{job_id}`.
3. **Limpeza Automática:** O diretório scratch é completamente expurgado após o término do processamento.
4. **Execução sem Root:** O container executa como usuário não-privilegiado `processor` (`uid: 1000`).
