#!/usr/bin/env bash
set -euo pipefail
base=http://127.0.0.1:8084/api/v1
token=$(cat /tmp/outdeck-api-token-20261003.txt)
project=$(curl -fsS -H "Authorization: Bearer $token" -H 'Content-Type: application/json' \
  -d '{"name":"OutDeck · validação","description":"Projeto de avaliação da geração integrada"}' "$base/projects")
project_id=$(jq -r .id <<< "$project")
presentation=$(curl -fsS -H "Authorization: Bearer $token" -H 'Content-Type: application/json' \
  -d '{"title":"OutDeck: ideias que viram impacto","themeConfig":{"visual_style":"bold_future"}}' "$base/projects/$project_id/presentations")
presentation_id=$(jq -r .id <<< "$presentation")
job=$(curl -fsS -H "Authorization: Bearer $token" -H 'Content-Type: application/json' \
  -d '{"prompt":"Crie uma apresentação de 7 slides sobre o OutDeck, serviço que transforma um briefing em PPTX editável, PDF e prévias PNG. Público: equipes de produto e estratégia. Narrativa: problema da formatação manual, oportunidade de comunicar melhor, funcionamento do fluxo, formatos entregues, princípios de design e próximo passo. Não invente métricas nem depoimentos. Use títulos específicos e variedade de layouts. Termine com um convite para criar um deck.","audience":"equipes de produto e estratégia","slideCount":7,"themeConfig":{"visual_style":"bold_future"}}' "$base/presentations/$presentation_id/generate")
job_id=$(jq -r .jobId <<< "$job")
printf 'project_id=%s presentation_id=%s job_id=%s\n' "$project_id" "$presentation_id" "$job_id"
for _ in $(seq 1 36); do
  sleep 5
  detail=$(curl -fsS -H "Authorization: Bearer $token" "$base/jobs/$job_id")
  status=$(jq -r .job.status <<< "$detail")
  progress=$(jq -r .job.progressPercentage <<< "$detail")
  printf 'status=%s progress=%s\n' "$status" "$progress"
  if [ "$status" = COMPLETED ]; then
    jq -c '{status:.job.status,files:[.files[]|{type:.fileType,sizeBytes:.sizeBytes,url:.downloadUrl}]}' <<< "$detail"
    exit 0
  fi
  if [ "$status" = FAILED ] || [ "$status" = TIMED_OUT ] || [ "$status" = CANCELLED ]; then
    jq -c '{status:.job.status,error:.job.errorMessage,events:[.events[]|{status:.status,message:.message}]}' <<< "$detail"
    exit 1
  fi
done
printf 'Job still running after 3 minutes: %s\n' "$job_id" >&2
exit 2
