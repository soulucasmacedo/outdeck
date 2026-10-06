#!/usr/bin/env bash
# ==============================================================================
# PPTX Studio - VPS Processor Validation Script
# ==============================================================================
set -euo pipefail

echo "================================================================="
echo "🚀 PPTX Studio - Inicializando Validação do Processor na VPS"
echo "================================================================="

# 0. Configuração de Variáveis e Token Seguro
export INTERNAL_API_TOKEN="${INTERNAL_API_TOKEN:-$(openssl rand -hex 24)}"
echo "🔑 Token Interno configurado (SHA256 fingerprint: $(echo -n "$INTERNAL_API_TOKEN" | sha256sum | head -c 16)...)"

# 1. Build sem cache
echo -e "\n📦 1. Executando build da imagem Docker..."
docker build --no-cache -t pptx-processor ./apps/processor

# 2. Subir container na rede interna isolada
echo -e "\n🌐 2. Subindo container pptx-processor na rede interna..."
docker network create studio-internal-net 2>/dev/null || true
docker rm -f pptx-processor 2>/dev/null || true

docker run -d \
  --name pptx-processor \
  --network studio-internal-net \
  -v pptx_storage:/data \
  -e INTERNAL_API_TOKEN="$INTERNAL_API_TOKEN" \
  --restart unless-stopped \
  pptx-processor

# 3. Aguardar inicialização e verificar logs/status
echo -e "\n⏳ 3. Verificando inicialização do container..."
sleep 3
docker ps --filter "name=pptx-processor" --format "table {{.Names}}\t{{.Status}}\t{{.Networks}}"
echo "--- Logs Iniciais ---"
docker logs --tail 20 pptx-processor

# 4. Validar Liveness (/health) com -fsS
echo -e "\n💓 4. Testando GET /health (Liveness)..."
docker run --rm \
  --network studio-internal-net \
  curlimages/curl:8.12.1 \
  -fsS http://pptx-processor:5000/health | tee /tmp/health-response.json
echo ""

# 5. Validar Readiness (/ready) com -fsS
echo -e "\n🎯 5. Testando GET /ready (Readiness)..."
docker run --rm \
  --network studio-internal-net \
  curlimages/curl:8.12.1 \
  -fsS http://pptx-processor:5000/ready | tee /tmp/ready-response.json
echo ""

# 6. Preparar Payload com novo UUID v4
JOB_ID=$(cat /proc/sys/kernel/random/uuid 2>/dev/null || openssl rand -hex 16 | sed -r 's/(.{8})(.{4})(.{4})(.{4})(.{12})/\1-\2-\3-\4-\5/')
echo -e "\n📝 6. Gerando payload para JOB_ID: $JOB_ID..."

cat > /tmp/pptx-payload.json <<EOF
{
  "job_id": "$JOB_ID",
  "presentation_title": "Full Integration Deck",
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
      "title": "Full Slice",
      "subtitle": "Docker Linux",
      "structured_content": {}
    },
    {
      "slide_index": 1,
      "layout_type": "bullet_points",
      "title": "Validação",
      "subtitle": "PDF e previews",
      "structured_content": {
        "bullets": [
          "PDF gerado via LibreOffice",
          "PNGs gerados via Poppler"
        ]
      }
    },
    {
      "slide_index": 2,
      "layout_type": "two_columns",
      "title": "Arquitetura",
      "subtitle": "Validação final",
      "structured_content": {
        "left_column": {
          "heading": "Orquestração",
          "bullets": ["n8n", "API"]
        },
        "right_column": {
          "heading": "Processamento",
          "bullets": ["PPTX", "PDF e PNG"]
        }
      }
    }
  ]
}
EOF

# 7. Disparar Renderização POST /api/v1/render
echo -e "\n⚙️ 7. Disparando POST /api/v1/render..."
docker run --rm \
  --network studio-internal-net \
  -v /tmp/pptx-payload.json:/tmp/payload.json:ro \
  -e INTERNAL_API_TOKEN="$INTERNAL_API_TOKEN" \
  curlimages/curl:8.12.1 \
  sh -c '
    curl -fsS \
      -X POST http://pptx-processor:5000/api/v1/render \
      -H "Content-Type: application/json" \
      -H "Authorization: Bearer $INTERNAL_API_TOKEN" \
      --data-binary @/tmp/payload.json
  ' | tee /tmp/pptx-render-response.json
echo ""

# 8. Validação Física dos Artefatos
echo -e "\n🔍 8. Validando integridade física dos artefatos em /data/generated/$JOB_ID..."
docker exec pptx-processor sh -lc "
  set -eu

  JOB_ID='$JOB_ID'
  ROOT=/data/generated/\$JOB_ID

  test -f \$ROOT/presentation.pptx
  test -f \$ROOT/presentation.pdf
  test -f \$ROOT/manifest.json

  echo '--- Lista de Arquivos ---'
  find \$ROOT -maxdepth 1 -type f -printf '%f  (%s bytes)\n' | sort

  echo -e '\n--- Verificação Integridade ZIP (PPTX) ---'
  unzip -t \$ROOT/presentation.pptx | tail -2

  echo -e '\n--- Verificação Metadados PDF (Poppler) ---'
  pdfinfo \$ROOT/presentation.pdf | grep -E 'Pages|Page size|PDF version'

  echo -e '\n--- Contagem de Previews PNG ---'
  find \$ROOT -name 'preview_slide_*.png' -type f | wc -l

  echo -e '\n--- Verificação de Limpeza do Scratch ---'
  test ! -d /data/scratch/\$JOB_ID && echo 'CLEAN'
"

# 9. Teste de Idempotência
echo -e "\n🔄 9. Executando teste de idempotência (mesmo payload e job_id)..."
docker run --rm \
  --network studio-internal-net \
  -v /tmp/pptx-payload.json:/tmp/payload.json:ro \
  -e INTERNAL_API_TOKEN="$INTERNAL_API_TOKEN" \
  curlimages/curl:8.12.1 \
  sh -c '
    curl -fsS \
      -X POST http://pptx-processor:5000/api/v1/render \
      -H "Content-Type: application/json" \
      -H "Authorization: Bearer $INTERNAL_API_TOKEN" \
      --data-binary @/tmp/payload.json
  ' | tee /tmp/pptx-idempotent-response.json
echo ""

# Comparação normalizada de idempotência
if command -v jq >/dev/null 2>&1; then
  jq -S 'del(.timestamp, .duration_ms, .generated_at)' /tmp/pptx-render-response.json > /tmp/render-norm.json
  jq -S 'del(.timestamp, .duration_ms, .generated_at)' /tmp/pptx-idempotent-response.json > /tmp/idempotent-norm.json
  diff -u /tmp/render-norm.json /tmp/idempotent-norm.json
else
  diff -u /tmp/pptx-render-response.json /tmp/pptx-idempotent-response.json
fi

echo -e "\n================================================================="
echo "🎉 PROCESSOR TOTALMENTE VALIDADO E APROVADO PARA PRODUÇÃO!"
echo "================================================================="
