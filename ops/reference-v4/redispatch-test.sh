#!/usr/bin/env bash
set -Eeuo pipefail
job=4b38c7e5-99c7-46ab-8cde-2bd5f951e74f
state=$(docker exec postgres psql -U admin -d pptx_studio -Atc "SELECT status FROM jobs WHERE id='$job'")
test "$state" = QUEUED
umask 077
file=$(mktemp /tmp/outdeck-ref4-dispatch-XXXXXX.json)
trap 'rm -f "$file"' EXIT
docker exec postgres psql -U admin -d pptx_studio -Atc "SELECT json_build_object('jobId',id,'presentationId',presentation_id,'payload',input_payload)::text FROM jobs WHERE id='$job'" > "$file"
curl --silent --show-error --fail --header 'Content-Type: application/json' --data-binary "@$file" https://n8n.figueira.cloud/webhook/pptx-generate-reference-v4
printf '\ntest_job=redispatched_after_webhook_registration\n'
