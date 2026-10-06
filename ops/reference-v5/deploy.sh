set -Eeuo pipefail
release=/root/outdeck-release-20261005/reference-v5
env_file=/root/outdeck-release-20261003/api.env
container=pptx-api
backup=pptx-api-before-reference-v5-20261005
failed=pptx-api-failed-reference-v5-20261005
webroot=/var/www/outdeck
image=outdeck-api:reference-v5-20261005
umask 077
mkdir -p "$release"
tar -xf /tmp/outdeck-reference-v5-release.tar -C "$release"
test -s "$release/workflow-v5.json"
test -s "$release/web-stage/index.html"
test ! -e "$release/api.env.before"
test ! -e "$release/web-before"
for name in "$backup" "$failed"; do
  if docker inspect "$name" >/dev/null 2>&1; then printf 'Existing backup: %s\n' "$name";exit 1;fi
done
mkdir -p "$release/api-source"
tar -xf "$release/api-source.tar" -C "$release/api-source"
cp -a "$env_file" "$release/api.env.before"
cp -a "$webroot" "$release/web-before"
cp -a /tmp/outdeck-v4-for-v5.json "$release/workflow-v4.before.json"
docker exec postgres pg_dump -U admin -d pptx_studio -Fc > "$release/pptx_studio.before.dump"
docker exec postgres pg_dump -U admin -d n8n_db -Fc > "$release/n8n.before.dump"
docker inspect "$container" > "$release/api-container.before.json"
docker build --pull=false -t "$image" "$release/api-source" > "$release/api-build.log" 2>&1 || { tail -n 25 "$release/api-build.log";exit 1; }
printf 'api_image=built backups=ready\n'
active=$(docker exec postgres psql -U admin -d n8n_db -Atc "SELECT count(*) FROM execution_entity WHERE status IN ('new','running','waiting')")
if [ "$active" != 0 ]; then printf 'Publish deferred: %s active executions\n' "$active";exit 2;fi
docker cp "$release/workflow-v5.json" n8n:/tmp/outdeck-reference-v5-workflow.json >/dev/null
docker exec n8n n8n import:workflow --input=/tmp/outdeck-reference-v5-workflow.json >/dev/null
docker exec n8n n8n publish:workflow --id=outdeckrefv5a1005 >/dev/null
docker restart n8n >/dev/null
registered=false
for _ in $(seq 1 30); do
  count=$(docker exec postgres psql -U admin -d n8n_db -Atc "SELECT count(*) FROM webhook_entity WHERE \"workflowId\"='outdeckrefv5a1005'")
  if curl --silent --fail http://127.0.0.1:5678/healthz >/dev/null && [ "$count" -gt 0 ]; then registered=true;break;fi
  sleep 1
done
test "$registered" = true
printf 'workflow_v5=published workflow_v4=preserved\n'
sed -i 's|^N8N_WEBHOOK_URL=.*|N8N_WEBHOOK_URL=https://n8n.figueira.cloud/webhook/pptx-generate-reference-v5|' "$env_file"
grep -q '^N8N_WEBHOOK_URL=https://n8n.figueira.cloud/webhook/pptx-generate-reference-v5$' "$env_file"
restore(){
  cp -a "$release/api.env.before" "$env_file"
  if docker inspect "$container" >/dev/null 2>&1; then docker stop "$container" >/dev/null 2>&1 || true;docker rename "$container" "$failed" >/dev/null 2>&1 || true;fi
  docker rename "$backup" "$container" >/dev/null 2>&1 || true
  docker start "$container" >/dev/null
  cp -a "$release/web-before"/. "$webroot"/
}
docker stop "$container" >/dev/null
docker rename "$container" "$backup"
trap 'restore; printf "Deploy restored previous API, frontend and env\n" >&2' ERR
docker run -d --name "$container" --restart unless-stopped -p 127.0.0.1:8084:8084 -p 172.17.0.1:8084:8084 --env-file "$env_file" -v pptx_storage:/app/storage "$image" >/dev/null
healthy=false
for _ in $(seq 1 30); do if curl --silent --fail http://127.0.0.1:8084/health >/dev/null;then healthy=true;break;fi;sleep 1;done
test "$healthy" = true
cp -a "$release/web-stage"/. "$webroot"/
chmod -R a+rX "$webroot"
expected_js=$(basename "$release/web-stage"/assets/index-*.js)
live_index=$(curl --silent --show-error --fail https://outdeck.figueira.cloud/)
[[ "$live_index" == *"$expected_js"* ]]
trap - ERR
printf 'api=healthy web=%s webhook=reference-v5\n' "$expected_js"
docker exec postgres psql -U admin -d n8n_db -Atc "SELECT id || ' ' || active::text FROM workflow_entity WHERE id IN ('outdeckrefv4a1004','outdeckrefv5a1005') ORDER BY id"
