set -Eeuo pipefail
umask 077
release=/root/outdeck-release-20261006/project-design
mkdir -p "$release/private"
docker exec n8n n8n export:workflow --id=outdeckrefv5a1005 --output=/tmp/outdeck-project-design-before-20261006.json >/dev/null
docker cp n8n:/tmp/outdeck-project-design-before-20261006.json "$release/private/workflow-before.json" >/dev/null
chmod 600 "$release/private/workflow-before.json"
docker ps --format '{{.Names}} {{.Image}} {{.Status}}'
docker exec postgres psql -U admin -d n8n_db -Atc "SELECT status,count(*) FROM execution_entity WHERE status IN ('new','running','waiting') GROUP BY status"
docker exec postgres psql -U admin -d pptx_studio -Atc "SELECT status,count(*) FROM jobs WHERE status NOT IN ('COMPLETED','FAILED','CANCELLED') GROUP BY status"
docker inspect outdeck-processor-reference-v4 --format '{{json .Mounts}} {{json .HostConfig.PortBindings}} {{json .NetworkSettings.Networks}}'
docker inspect outdeck-processor-reference-v4 > "$release/private/processor-before.json"
chmod 600 "$release/private/processor-before.json"
df -h /root /var/www/outdeck
curl -fsS http://127.0.0.1:8084/health
curl -fsS http://127.0.0.1:5678/healthz
docker exec outdeck-processor-reference-v4 node -e "fetch('http://127.0.0.1:5000/health').then(r=>{if(!r.ok)process.exit(1);return r.text()}).then(console.log)"
printf '\n'
