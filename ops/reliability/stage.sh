#!/usr/bin/env bash
# Fully isolated validation: dedicated DB, network, volume and generated credentials.
set -Eeuo pipefail
R=/root/outdeck-release-20261031/reliability-20261031
test -s "$R/code.tar"
mkdir -p "$R/stage"
tar xf "$R/code.tar" -C "$R/stage"
docker tag "$(cat "$R/processor-image-before.txt")" outdeck-processor:before-reliability-20261031
docker build -q -t outdeck-api:reliability-candidate-20261031 "$R/stage"
docker build -q -f "$R/stage/Dockerfile.processor" -t outdeck-processor:reliability-candidate-20261031 "$R/stage"
node <<'NODE'
const fs=require('fs'),crypto=require('crypto');
const root='/root/outdeck-release-20261031/reliability-20261031';
const password=crypto.randomBytes(24).toString('hex');
const processor=crypto.randomBytes(24).toString('hex');
const write=(name,value)=>fs.writeFileSync(`${root}/${name}`,value,{mode:0o600});
write('stage-db.env',`POSTGRES_PASSWORD=${password}\nPOSTGRES_DB=outdeck_reliability_test_stage\n`);
write('stage-processor.env',`NODE_ENV=production\nPORT=5000\nDATA_ROOT=/data\nINTERNAL_API_TOKEN=${processor}\nPROCESSOR_MAX_CONVERSIONS=1\n`);
write('stage-api.env',`NODE_ENV=production\nPORT=8084\nLOG_LEVEL=warn\nDATABASE_URL=postgres://postgres:${password}@outdeck-postgres-reliability-stage:5432/outdeck_reliability_test_stage\nOUTDECK_API_TOKEN=${crypto.randomBytes(24).toString('hex')}\nINTERNAL_API_TOKEN=${crypto.randomBytes(24).toString('hex')}\nPROCESSOR_URL=http://outdeck-processor-reliability-stage:5000\nPROCESSOR_TOKEN=${processor}\n`);
NODE
docker network create outdeck-reliability-stage-net >/dev/null
docker volume create outdeck_reliability_pg_20261031 >/dev/null
docker volume create outdeck_reliability_storage_20261031 >/dev/null
docker run -d --name outdeck-postgres-reliability-stage --network outdeck-reliability-stage-net --env-file "$R/stage-db.env" \
  --label outdeck.stage=true -v outdeck_reliability_pg_20261031:/var/lib/postgresql/data \
  --health-cmd='pg_isready -U postgres -d outdeck_reliability_test_stage' --health-interval=2s --health-retries=20 \
  --log-opt max-size=5m --log-opt max-file=2 ramsrib/pgvector:15 >/dev/null
ready=0
for i in $(seq 1 40); do
  if [ "$(docker inspect outdeck-postgres-reliability-stage --format '{{.State.Health.Status}}')" = healthy ]; then ready=1; break; fi
  sleep 1
done
test "$ready" = 1
docker exec outdeck-postgres-reliability-stage psql -v ON_ERROR_STOP=1 -U postgres -d outdeck_reliability_test_stage -c 'CREATE ROLE pptx_studio;'
for migration in "$R"/stage/migrations/*.sql; do
  docker exec -i outdeck-postgres-reliability-stage psql -v ON_ERROR_STOP=1 -U postgres -d outdeck_reliability_test_stage < "$migration" >/dev/null
done
docker exec outdeck-postgres-reliability-stage psql -v ON_ERROR_STOP=1 -U postgres -d outdeck_reliability_test_stage \
  -c "INSERT INTO users(email,password_hash,name,role) VALUES ('admin@stage.local','!isolated-test','Stage admin','admin');" >/dev/null
docker run -d --name outdeck-processor-reliability-stage --network outdeck-reliability-stage-net --env-file "$R/stage-processor.env" \
  --label outdeck.stage=true -v outdeck_reliability_storage_20261031:/data --log-opt max-size=10m --log-opt max-file=2 outdeck-processor:reliability-candidate-20261031 >/dev/null
docker run -d --name pptx-api-reliability-stage --network outdeck-reliability-stage-net --env-file "$R/stage-api.env" \
  --label outdeck.stage=true -p 127.0.0.1:8094:8084 -v outdeck_reliability_storage_20261031:/app/storage \
  --log-opt max-size=10m --log-opt max-file=2 outdeck-api:reliability-candidate-20261031 >/dev/null
for i in $(seq 1 30); do
  if curl -fsS http://127.0.0.1:8094/health >/dev/null; then echo 'isolated_stage_ready'; exit 0; fi
  sleep 1
done
exit 1
