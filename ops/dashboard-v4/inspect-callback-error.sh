#!/usr/bin/env bash
set -Eeuo pipefail
docker inspect pptx-api --format '{{.Config.Image}} {{.State.Status}} {{.State.Health.Status}}'
docker exec postgres psql -U admin -d pptx_studio -X -c "SELECT NOW(); SELECT j.id,j.presentation_id,p.title,j.status,j.created_at,j.updated_at,j.current_step,LEFT(j.error_message,180) AS error FROM jobs j JOIN presentations p ON p.id=j.presentation_id ORDER BY j.created_at DESC LIMIT 6;"
docker exec postgres psql -U admin -d n8n_db -X -c "SELECT id,status,\"startedAt\",\"stoppedAt\" FROM execution_entity WHERE \"workflowId\"='outdeckrefv4a1004' ORDER BY id DESC LIMIT 6;"
