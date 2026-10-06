#!/usr/bin/env bash
set -Eeuo pipefail
root=$(realpath /var/lib/docker/volumes/pptx_storage/_data)
# These two IDs were direct renderer galleries, never dashboard/API jobs.
for id in d1656c3b-9a02-46f7-aea4-dc4057aacc8c d8e190c5-9f80-4ee1-8266-edce67dfd273; do
  for kind in generated scratch; do
    target=$(realpath -m "$root/$kind/$id")
    test "$(dirname "$target")" = "$root/$kind"
    test "$(basename "$target")" = "$id"
    if [ -d "$target" ]; then rm -rf -- "$target"; fi
  done
  printf 'intermediate_gallery_removed=%s\n' "$id"
done
# Keep the private immutable baseline and the final gallery; remove only disposable exports.
rm -f -- /tmp/outdeck-ref4-active-nodes.json /tmp/outdeck-ref4-active-workflow.json
