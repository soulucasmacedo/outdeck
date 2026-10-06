set -Eeuo pipefail
log=/root/outdeck-release-20261005/guided-briefing/api-build.log
if [ -f "$log" ]; then tail -n 18 "$log";fi
docker ps --filter name=pptx-api --format '{{.Names}} {{.Status}}'
