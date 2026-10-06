#!/usr/bin/env bash
set -Eeuo pipefail

webroot=/var/www/outdeck
stage=/root/outdeck-release-20261004/artdirection-v3/web-stage
backup=/root/outdeck-release-20261004/web-before-artdirection-v3

test -s "$stage/index.html"
test -d "$webroot"
if [ -e "$backup" ]; then
  printf 'Refusing web deployment: backup path already exists: %s\n' "$backup" >&2
  exit 1
fi
cp -a "$webroot" "$backup"
cp -a "$stage"/. "$webroot"/

expected_js=$(basename "$stage"/assets/index-*.js)
live_index=$(curl --silent --show-error --fail https://outdeck.figueira.cloud/)
if [[ "$live_index" == *"$expected_js"* ]]; then
  printf 'web=online bundle=%s backup=%s\n' "$expected_js" "$backup"
  exit 0
fi

cp -a "$backup"/. "$webroot"/
printf 'Web bundle verification failed; previous static files restored\n' >&2
exit 1
