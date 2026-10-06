#!/usr/bin/env bash
set -Eeuo pipefail

workflow_id=2QaYJOqfyK2WY58Q
release=/root/outdeck-release-20261004/refinements-v1
container_ops=/tmp/outdeck-refinements-20261004
updated="$release/workflow-refinements-20261004.json"
before="$release/workflow-before-refinements-20261004.json"
workflow_swapped=false

test -s "$updated"
active_count=$(docker exec postgres psql -U admin -d n8n_db -Atc "SELECT count(*) FROM execution_entity WHERE status IN ('new','running','waiting')")
if [ "$active_count" != "0" ]; then
  printf 'Refusing n8n restart: %s executions still active\n' "$active_count" >&2
  exit 1
fi
previous_version=$(docker exec postgres psql -U admin -d n8n_db -Atc "SELECT \"activeVersionId\" FROM workflow_entity WHERE id='$workflow_id'")
if [ -z "$previous_version" ]; then
  printf 'Could not identify currently published workflow version\n' >&2
  exit 1
fi

docker exec n8n mkdir -p "$container_ops"
docker exec n8n n8n export:workflow --id="$workflow_id" --output="$container_ops/workflow-before.json" >/dev/null
docker cp "n8n:$container_ops/workflow-before.json" "$before" >/dev/null
docker cp "$updated" "n8n:$container_ops/workflow-updated.json" >/dev/null

restore_workflow() {
  docker exec n8n n8n publish:workflow --id="$workflow_id" --versionId="$previous_version" >/dev/null
  docker restart n8n >/dev/null
  for _ in $(seq 1 60); do
    if curl --silent --show-error --fail --output /dev/null http://127.0.0.1:5678/healthz; then return 0; fi
    sleep 2
  done
  return 1
}

rollback_on_error() {
  status=$?
  trap - ERR
  set +e
  if [ "$workflow_swapped" = true ]; then restore_workflow; fi
  exit "$status"
}
trap rollback_on_error ERR

docker exec n8n n8n import:workflow --input="$container_ops/workflow-updated.json" >/dev/null
workflow_swapped=true
target_version=$(docker exec postgres psql -U admin -d n8n_db -Atc "SELECT h.\"versionId\" FROM workflow_history h WHERE h.\"workflowId\"='$workflow_id' AND h.nodes::text LIKE '%The top-level slide.title is metadata and does not render by itself.%' AND h.nodes::text LIKE '%inserted_slide_titles%' AND h.nodes::text LIKE '%REFERENCE-GUIDED VISUAL LANGUAGE:%' AND h.nodes::text LIKE '%REFERENCE-LED NARRATIVE DESIGN:%' ORDER BY h.\"createdAt\" DESC LIMIT 1")
if [ -z "$target_version" ]; then
  printf 'Could not find the imported refinements version in n8n history\n' >&2
  exit 1
fi
docker exec n8n n8n publish:workflow --id="$workflow_id" --versionId="$target_version" >/dev/null
docker restart n8n >/dev/null

healthy=false
for _ in $(seq 1 60); do
  if curl --silent --show-error --fail --output /dev/null http://127.0.0.1:5678/healthz; then healthy=true; break; fi
  sleep 2
done
if [ "$healthy" != true ]; then
  printf 'n8n did not pass health check after publishing workflow\n' >&2
  exit 1
fi

live_version=$(docker exec postgres psql -U admin -d n8n_db -Atc "SELECT \"activeVersionId\" FROM workflow_entity WHERE id='$workflow_id'")
published_checks=$(docker exec postgres psql -U admin -d n8n_db -Atc "SELECT EXISTS (SELECT 1 FROM workflow_entity w JOIN workflow_history h ON h.\"versionId\"=w.\"activeVersionId\" WHERE w.id='$workflow_id' AND h.nodes::text LIKE '%The top-level slide.title is metadata and does not render by itself.%' AND h.nodes::text LIKE '%inserted_slide_titles%' AND h.nodes::text LIKE '%REFERENCE-GUIDED VISUAL LANGUAGE:%' AND h.nodes::text LIKE '%REFERENCE-LED NARRATIVE DESIGN:%' AND h.nodes::text LIKE '%cloudinary_texture_candidates: patternMedia.cloudinary_texture_candidates%' AND h.nodes::text LIKE '%16000%' AND h.connections::text LIKE '%Buscar patterns Cloudinary%')")
if [ -z "$live_version" ] || [ "$published_checks" != true ]; then
  printf 'Published version verification failed\n' >&2
  exit 1
fi

trap - ERR
printf 'workflow=published n8n=healthy id=%s active_version=%s imported_version=%s backup=%s\n' "$workflow_id" "$live_version" "$target_version" "$before"
