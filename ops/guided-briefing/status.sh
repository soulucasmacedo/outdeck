set -Eeuo pipefail
printf 'api_image='
docker inspect pptx-api --format '{{.Config.Image}}'
docker ps --filter name=pptx-api --format '{{.Names}} {{.Status}}'
printf 'active_jobs='
docker exec postgres psql -U admin -d pptx_studio -Atc "SELECT count(*) FROM jobs WHERE status IN ('QUEUED','DISPATCHED','GENERATING_OUTLINE','EXPANDING_SLIDES','WAITING_FOR_ASSETS','RENDERING_PPTX','GENERATING_PREVIEWS','PERSISTING_RESULTS','RETRYING')"
printf 'api_health='
curl --silent --show-error --fail http://127.0.0.1:8084/health
printf '\n'
