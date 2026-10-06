#!/usr/bin/env bash
set -Eeuo pipefail
docker exec postgres psql -U admin -d n8n_db -Atc "SELECT id || ' ' || status FROM execution_entity WHERE \"workflowId\"='outdeckrefv4a1004' ORDER BY id DESC LIMIT 3"
docker logs outdeck-reference-v4-test-api --since 5m 2>&1 | sed -n '/n8n webhook/p;/Failed to dispatch/p'
docker logs n8n --since 4m 2>&1 | sed -n '/outdeckrefv4/p;/Reference Studio/p;/not registered/p;/Activation/p;/activated/p'
