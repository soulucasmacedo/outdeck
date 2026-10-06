#!/usr/bin/env bash
set -Eeuo pipefail
umask 077
release=/root/outdeck-audit-20261004
for label in recovered new-generation renderer; do
  target="$release/evidence/$label"
  expected="$release/evidence/$label"
  if [ -d "$target" ]; then
    resolved=$(realpath -e "$target")
    test "$resolved" = "$expected"
    bytes=$(du -sb "$resolved" | cut -f1)
    rm -rf -- "$resolved"
    printf 'removed_audit_copy=%s bytes=%s\n' "$label" "$bytes"
  fi
done
docker exec -u 0 pptx-api node -e '
 const fs=require("fs"),path=require("path");
 const target="/tmp/outdeck-audit";
 if(fs.existsSync(target)){
   if(path.resolve(target)!==target||fs.realpathSync(target)!==target)throw new Error("Unexpected audit cache path");
   fs.rmSync(target,{recursive:true,force:true});
 }
 console.log("api_audit_artifact_cache=removed");'
docker exec -u 0 outdeck-processor-reference-v4 node -e '
 const fs=require("fs"),path=require("path");
 for(const target of ["/tmp/outdeck-renderer-audit","/tmp/outdeck-pdf-audit"]){
   if(fs.existsSync(target)){
     if(path.resolve(target)!==target||fs.realpathSync(target)!==target)throw new Error("Unexpected renderer audit cache path");
     fs.rmSync(target,{recursive:true,force:true});
   }
 }
 console.log("renderer_audit_artifact_cache=removed");'
printf 'production_generated_directories=untouched\n'
