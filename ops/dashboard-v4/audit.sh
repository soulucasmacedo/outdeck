#!/usr/bin/env bash
set -Eeuo pipefail
docker ps --format '{{.Names}} {{.Image}} {{.Status}}'
docker inspect pptx-api --format '{{json .HostConfig.PortBindings}} {{json .Mounts}}'
docker inspect pptx-api --format '{{range .Config.Env}}{{println .}}{{end}}' | sed -n '/^N8N_WEBHOOK_URL=/p; /^OUTDECK_STORAGE_ROOT=/p; /^CORS_ORIGINS=/p'
docker exec postgres psql -U admin -d pptx_studio -X -c "SELECT table_name, column_name, data_type FROM information_schema.columns WHERE table_name IN ('presentations','jobs','revisions','generated_files') ORDER BY table_name, ordinal_position;"
docker exec postgres psql -U admin -d pptx_studio -X -c "SELECT status, COUNT(*) FROM jobs GROUP BY status; SELECT COUNT(*) FROM presentations;"
docker exec n8n n8n list:workflow --active=true
