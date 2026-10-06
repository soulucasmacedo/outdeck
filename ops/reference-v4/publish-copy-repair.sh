#!/usr/bin/env bash
set -Eeuo pipefail
umask 077
release=/root/outdeck-release-20261004/reference-v4
backup="$release/copy-repair-v2-20261004"
active=$(docker exec postgres psql -U admin -d n8n_db -Atc "SELECT count(*) FROM execution_entity WHERE status IN ('new','running','waiting')")
test "$active" = 0
test ! -e "$backup"
mkdir -m 700 "$backup"
docker exec n8n n8n export:workflow --id=outdeckrefv4a1004 --output=/tmp/reference-v4-before-copy-repair.json >/dev/null
docker cp n8n:/tmp/reference-v4-before-copy-repair.json "$backup/workflow.before.json" >/dev/null
chmod 600 "$backup/workflow.before.json"
test -s "$release/workflow.copy-repair.json"
cp "$release/workflow.json" "$backup/source.before.json"
cp "$release/workflow.copy-repair.json" "$release/workflow.json"
bash "$release/publish.sh"
printf 'copy_repair=published backup=created\n'
