#!/usr/bin/env bash
set -euo pipefail
base=http://127.0.0.1:8084/api/v1
token_file=/root/outdeck-release-20261003/secrets/outdeck-api-token
if [ ! -r "$token_file" ]; then
  token_file=/tmp/outdeck-api-token-20261003.txt
fi
if [ ! -r "$token_file" ]; then
  printf 'Token da API não encontrado.\n' >&2
  exit 3
fi
token=$(<"$token_file")
presentation_id=fab939a0-805a-4334-8bf5-2aedfb9ce30a
job=$(curl -fsS -H "Authorization: Bearer $token" -H 'Content-Type: application/json' \
  -d '{"prompt":"Crie uma apresentação de 7 slides sobre o OutDeck, serviço que transforma um briefing em PPTX editável, PDF e prévias PNG. Público: equipes de produto e estratégia. Narrativa: problema da formatação manual, oportunidade de comunicar melhor, funcionamento do fluxo, formatos entregues, princípios de design e próximo passo. Não invente métricas nem depoimentos. Use títulos específicos e variedade de layouts. Termine com um convite para criar um deck.","audience":"equipes de produto e estratégia","slideCount":7,"themeConfig":{"visual_style":"bold_future"}}' "$base/presentations/$presentation_id/generate")
job_id=$(jq -r '.jobId // empty' <<< "$job")
if [ -z "$job_id" ]; then
  printf 'A API não retornou jobId: %s\n' "$job" >&2
  exit 4
fi
printf 'job_id=%s\n' "$job_id"
deadline=$((SECONDS + 300))
while [ "$SECONDS" -lt "$deadline" ]; do
  sleep 5
  detail=$(curl -fsS -H "Authorization: Bearer $token" "$base/jobs/$job_id")
  status=$(jq -r .job.status <<< "$detail")
  printf 'status=%s progress=%s\n' "$status" "$(jq -r .job.progressPercentage <<< "$detail")"
  if [ "$status" = COMPLETED ]; then
    summary=$(jq -c '{status:.job.status,slidePreviews:([.files[]?|select(.fileType=="slide_thumbnail")]|length),files:[.files[]?|select(.fileType=="pptx" or .fileType=="pdf")|{type:.fileType,url:.downloadUrl}]}' <<< "$detail")
    printf '%s\n' "$summary"
    previews=$(jq -r '[.files[]?|select(.fileType=="slide_thumbnail")]|length' <<< "$detail")
    pptx=$(jq -r '[.files[]?|select(.fileType=="pptx")][0].downloadUrl // empty' <<< "$detail")
    pdf=$(jq -r '[.files[]?|select(.fileType=="pdf")][0].downloadUrl // empty' <<< "$detail")
    if [ "$previews" -ne 7 ] || [ -z "$pptx" ] || [ -z "$pdf" ]; then
      printf 'Artefatos incompletos: previews=%s pptx=%s pdf=%s\n' "$previews" "${pptx:+ok}" "${pdf:+ok}" >&2
      exit 5
    fi
    exit 0
  fi
  if [ "$status" = FAILED ] || [ "$status" = TIMED_OUT ]; then
    jq -c '{status:.job.status,error:.job.errorMessage}' <<< "$detail"
    exit 1
  fi
done
printf 'A geração excedeu 300 segundos.\n' >&2
exit 2
