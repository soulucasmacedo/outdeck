set -Eeuo pipefail
umask 077
release=/root/outdeck-release-20261005/guided-briefing
webroot=/var/www/outdeck
env_file=/root/outdeck-release-20261003/api.env
container=pptx-api
backup=pptx-api-before-guided-briefing-20261005
failed=pptx-api-failed-guided-briefing-20261005
image=outdeck-api:guided-briefing-20261005
test -s /tmp/outdeck-guided-briefing-api-source.tar
test -s /tmp/outdeck-guided-briefing-web-stage.tar
test -d "$webroot"
test -s "$env_file"
for name in "$backup" "$failed"; do
 if docker inspect "$name" >/dev/null 2>&1; then printf 'Existing deployment container: %s\n' "$name";exit 1;fi
done
test ! -e "$release/web-before"
mkdir -p "$release/api-source" "$release/web-stage"
tar -xf /tmp/outdeck-guided-briefing-api-source.tar -C "$release/api-source"
tar -xf /tmp/outdeck-guided-briefing-web-stage.tar -C "$release/web-stage"
test -s "$release/web-stage/index.html"
docker build --pull=false -t "$image" "$release/api-source" > "$release/api-build.log" 2>&1 || { tail -n 25 "$release/api-build.log";exit 1; }
printf 'api_image=built\n'
active=$(docker exec postgres psql -U admin -d pptx_studio -Atc "SELECT count(*) FROM jobs WHERE status IN ('QUEUED','DISPATCHED','GENERATING_OUTLINE','EXPANDING_SLIDES','WAITING_FOR_ASSETS','RENDERING_PPTX','GENERATING_PREVIEWS','PERSISTING_RESULTS','RETRYING')")
if [ "$active" != 0 ]; then printf 'Publish deferred: %s active jobs\n' "$active";exit 2;fi
cp -a "$webroot" "$release/web-before"
docker inspect "$container" > "$release/api-container.before.json"
restore(){
 if docker inspect "$container" >/dev/null 2>&1;then docker stop "$container" >/dev/null 2>&1 || true;docker rename "$container" "$failed" >/dev/null 2>&1 || true;fi
 docker rename "$backup" "$container" >/dev/null 2>&1 || true
 docker start "$container" >/dev/null
 cp -a "$release/web-before"/. "$webroot"/
}
docker stop "$container" >/dev/null
docker rename "$container" "$backup"
trap 'restore; printf "Previous API and frontend restored\n" >&2' ERR
docker run -d --name "$container" --restart unless-stopped -p 127.0.0.1:8084:8084 -p 172.17.0.1:8084:8084 --env-file "$env_file" -v pptx_storage:/app/storage "$image" >/dev/null
healthy=false
for _ in $(seq 1 30);do if curl --silent --fail http://127.0.0.1:8084/health >/dev/null;then healthy=true;break;fi;sleep 1;done
test "$healthy" = true
cp -a "$release/web-stage"/. "$webroot"/
chmod -R a+rX "$webroot"
expected_js=$(basename "$release/web-stage"/assets/index-*.js)
live_index=$(curl --silent --show-error --fail https://outdeck.figueira.cloud/)
[[ "$live_index" == *"$expected_js"* ]]
curl --silent --show-error --fail --output /dev/null "https://outdeck.figueira.cloud/assets/$expected_js"
trap - ERR
printf 'api=healthy frontend=%s backup=%s\n' "$expected_js" "$backup"
printf '%s\n' "$expected_js" > "$release/deploy.ok"
