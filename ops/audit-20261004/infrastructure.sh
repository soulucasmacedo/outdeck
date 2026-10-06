#!/usr/bin/env bash
set -Eeuo pipefail
umask 077
release=/root/outdeck-audit-20261004
mkdir -m 700 -p "$release"
date -u '+audit_time=%Y-%m-%dT%H:%M:%SZ'
docker inspect pptx-api outdeck-processor-reference-v4 pptx-processor n8n postgres --format '{{.Name}} image={{.Config.Image}} state={{.State.Status}} health={{if .State.Health}}{{.State.Health.Status}}{{else}}not_configured{{end}}'
docker exec pptx-api node -e 'console.log(JSON.stringify({webhook:process.env.N8N_WEBHOOK_URL,apiToken:!!process.env.OUTDECK_API_TOKEN,internalToken:!!process.env.INTERNAL_API_TOKEN,pexelsConfigured:!!process.env.PEXELS_API_KEY,cloudinaryCloud:!!process.env.CLOUDINARY_CLOUD_NAME,cloudinarySecret:!!process.env.CLOUDINARY_API_SECRET,cloudinaryFolder:!!process.env.CLOUDINARY_TEXTURE_FOLDER}))'
docker exec -u 1001 pptx-api node -e 'const fs=require("fs");for(const p of ["/app/storage/generated","/app/storage/scratch","/app/storage/.deleted"])fs.accessSync(p,fs.constants.W_OK);console.log("storage_write_permissions=passed")'
df -h /var/lib/docker/volumes/pptx_storage/_data
docker exec -i postgres psql -U admin -d pptx_studio -AtX <<'SQL'
SELECT json_build_object('projects',(SELECT count(*) FROM projects),'presentations',(SELECT count(*) FROM presentations),'jobs',(SELECT count(*) FROM jobs),'revisions',(SELECT count(*) FROM revisions),'files',(SELECT count(*) FROM generated_files),'stored_bytes',(SELECT coalesce(sum(file_size_bytes),0) FROM generated_files));
SELECT json_build_object('status',status,'count',count(*)) FROM jobs GROUP BY status ORDER BY status;
SELECT json_build_object('orphan_files',(SELECT count(*) FROM generated_files f LEFT JOIN jobs j ON j.id=f.job_id WHERE j.id IS NULL),'orphan_revisions',(SELECT count(*) FROM revisions r LEFT JOIN presentations p ON p.id=r.presentation_id WHERE p.id IS NULL),'wrong_active_job',(SELECT count(*) FROM presentations p JOIN jobs j ON j.id=p.active_job_id WHERE p.id<>j.presentation_id OR j.status IN ('COMPLETED','FAILED','CANCELLED','TIMED_OUT')),'wrong_current_revision',(SELECT count(*) FROM presentations p JOIN revisions r ON r.id=p.current_revision_id WHERE p.id<>r.presentation_id));
SQL
docker exec -i postgres psql -U admin -d n8n_db -AtX <<'SQL'
SELECT json_build_object('workflow',id,'name',name,'active',active,'published',"activeVersionId" IS NOT NULL,'nodes',json_array_length(nodes::json)) FROM workflow_entity WHERE id IN ('outdeckrefv4a1004','74ecb7f88caa4952');
SELECT json_build_object('workflow',"workflowId",'webhook',"webhookPath",'method',method) FROM webhook_entity WHERE "workflowId" IN ('outdeckrefv4a1004','74ecb7f88caa4952');
SELECT json_build_object('running_executions',count(*)) FROM execution_entity WHERE status IN ('new','running','waiting');
SQL
for spec in 'Manrope:style=Regular' 'Manrope:style=Bold' 'Montserrat:style=Regular' 'Montserrat:style=Bold' 'Anton' 'Barlow Condensed' 'Poppins' 'DM Serif Display'; do
  docker exec outdeck-processor-reference-v4 fc-match --format '%{family} / %{style}\n' "$spec"
done
for container in pptx-api-before-dashboard-v4-20261004 pptx-api-before-callback-fix-20261004; do
  docker inspect "$container" --format 'backup={{.Name}} image={{.Config.Image}} state={{.State.Status}}'
done
for file in /root/outdeck-release-20261004/dashboard-v4/pptx_studio.before.dump /root/outdeck-release-20261004/dashboard-v4/callback-fix/database.before.dump /root/outdeck-release-20261004/reference-v4/copy-repair-v2-20261004/workflow.before.json; do
  test -s "$file"
  stat --format='backup_file=%n bytes=%s permissions=%a' "$file"
done
docker cp /root/outdeck-release-20261004/dashboard-v4/callback-fix/database.before.dump postgres:/tmp/outdeck-audit-backup.dump >/dev/null
docker exec postgres pg_restore --list /tmp/outdeck-audit-backup.dump >/dev/null
printf 'database_backup_catalog=readable restore=not_executed\n'
docker exec n8n n8n export:workflow --id=74ecb7f88caa4952 --output=/tmp/outdeck-audit-old-workflow.json >/dev/null
docker exec n8n n8n export:workflow --id=outdeckrefv4a1004 --output=/tmp/outdeck-audit-reference-workflow.json >/dev/null
docker cp n8n:/tmp/outdeck-audit-old-workflow.json "$release/workflow-old.private.json" >/dev/null
docker cp n8n:/tmp/outdeck-audit-reference-workflow.json "$release/workflow-reference.private.json" >/dev/null
chmod 600 "$release/"*.private.json
docker cp /root/outdeck-release-20261004/reference-v4/verify-baseline.js n8n:/tmp/outdeck-audit-verify-baseline.js >/dev/null
docker cp /root/outdeck-release-20261004/reference-v4/workflow-backup-immutable.json n8n:/tmp/outdeck-audit-baseline.json >/dev/null
docker exec -u 0 n8n node /tmp/outdeck-audit-verify-baseline.js /tmp/outdeck-audit-baseline.json /tmp/outdeck-audit-old-workflow.json
docker exec outdeck-processor-reference-v4 sh -c 'command -v pdfinfo; command -v pdftotext; command -v pdftoppm'
