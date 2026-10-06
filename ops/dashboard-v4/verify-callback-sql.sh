#!/usr/bin/env bash
set -Eeuo pipefail
# Compile both callback queries without executing any UPDATE.
docker exec -i postgres psql -U admin -d pptx_studio -v ON_ERROR_STOP=1 -q <<'SQL'
BEGIN READ ONLY;
PREPARE outdeck_callback_with_progress AS
UPDATE jobs SET status=$1::job_status_enum,
progress_percentage=$2,current_step=$3,error_message=COALESCE($4,error_message),
completed_at=CASE WHEN $1::job_status_enum IN ('FAILED','TIMED_OUT','CANCELLED') THEN NOW() ELSE completed_at END,
updated_at=NOW() WHERE id=$5;
PREPARE outdeck_callback_without_progress AS
UPDATE jobs SET status=$1::job_status_enum,current_step=$2,error_message=COALESCE($3,error_message),
completed_at=CASE WHEN $1::job_status_enum IN ('FAILED','TIMED_OUT','CANCELLED') THEN NOW() ELSE completed_at END,
updated_at=NOW() WHERE id=$4;
DEALLOCATE outdeck_callback_with_progress;
DEALLOCATE outdeck_callback_without_progress;
ROLLBACK;
SQL
printf 'callback_sql=compiled both_branches=true writes=none\n'
