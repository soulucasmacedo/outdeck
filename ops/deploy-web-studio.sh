#!/usr/bin/env bash
set -euo pipefail

webroot=/var/www/outdeck
stage=/root/outdeck-release-20261003/studio-builds/web-stage
backup=/root/outdeck-release-20261003/web-before-studio

test -s "$stage/index.html"
test -d "$webroot"
if [ -e "$backup" ]; then
  printf 'Refusing deployment: backup path already exists: %s\n' "$backup" >&2
  exit 1
fi
cp -a "$webroot" "$backup"
cp -a "$stage"/. "$webroot"/

if curl --silent --show-error --fail --output /dev/null https://outdeck.figueira.cloud/; then
  printf 'web=online backup=%s\n' "$backup"
  exit 0
fi

cp -a "$backup"/. "$webroot"/
printf 'web deployment failed; previous static files restored\n' >&2
exit 1
