set -Eeuo pipefail
release=/root/outdeck-release-20261005/guided-briefing/frontend-refinement
webroot=/var/www/outdeck
test -s /tmp/outdeck-guided-briefing-web-stage.tar
test ! -e "$release/web-before"
test "$(docker inspect pptx-api --format '{{.Config.Image}}')" = outdeck-api:guided-briefing-20261005
mkdir -p "$release/web-stage"
tar -xf /tmp/outdeck-guided-briefing-web-stage.tar -C "$release/web-stage"
cp -a "$webroot" "$release/web-before"
trap 'cp -a "$release/web-before"/. "$webroot"/;printf "Previous frontend restored\n" >&2' ERR
cp -a "$release/web-stage"/. "$webroot"/
chmod -R a+rX "$webroot"
expected_js=$(basename "$release/web-stage"/assets/index-*.js)
live_index=$(curl --silent --show-error --fail https://outdeck.figueira.cloud/)
[[ "$live_index" == *"$expected_js"* ]]
curl --silent --show-error --fail --output /dev/null "https://outdeck.figueira.cloud/assets/$expected_js"
trap - ERR
printf '%s\n' "$expected_js" > "$release/deploy.ok"
printf 'frontend=%s published\n' "$expected_js"
