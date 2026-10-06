#!/usr/bin/env bash
set -euo pipefail

job_id=${1:?job id required}
token_file=/root/outdeck-release-20261003/secrets/outdeck-api-token
token=$(<"$token_file")
detail=$(curl --silent --show-error --fail \
  --header "Authorization: Bearer $token" \
  "http://127.0.0.1:8084/api/v1/jobs/$job_id")
status=$(jq -r '.job.status' <<< "$detail")
if [ "$status" != DISPATCHED ]; then
  printf 'job_status=%s; refusing to redrive\n' "$status" >&2
  exit 2
fi

presentation_id=$(jq -r '.job.presentationId' <<< "$detail")
payload=$(jq -ce '[.events[] | select(.eventType == "JOB_CREATED") | .payload.inputPayload][0]' <<< "$detail")
body=$(jq -cn --arg jobId "$job_id" --arg presentationId "$presentation_id" \
  --argjson payload "$payload" \
  '{jobId:$jobId,presentationId:$presentationId,payload:$payload}')
unset token detail payload

printf '%s' "$body" | docker exec -i pptx-api node -e '
let body = "";
process.stdin.setEncoding("utf8");
process.stdin.on("data", (chunk) => { body += chunk; });
process.stdin.on("end", async () => {
  const url = process.env.N8N_WEBHOOK_URL;
  if (!url) { console.error("N8N_WEBHOOK_URL is not configured"); process.exitCode = 2; return; }
  try {
    const response = await fetch(url, { method: "POST", headers: { "Content-Type": "application/json", "X-Source": "pptx-api" }, body });
    console.log(JSON.stringify({ webhookHttpStatus: response.status, accepted: response.ok }));
    if (!response.ok) process.exitCode = 1;
  } catch (error) {
    console.error(String(error?.message ?? error)); process.exitCode = 1;
  }
});
'
