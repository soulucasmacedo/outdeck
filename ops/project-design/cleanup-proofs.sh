set -Eeuo pipefail
release=/root/outdeck-release-20261006/project-design
test -s "$release/refinement-deploy.ok"
test "$(docker inspect outdeck-processor-reference-v4 --format '{{.State.Status}}')" = running
if docker inspect outdeck-processor-project-proof >/dev/null 2>&1;then
 docker inspect outdeck-processor-project-proof | python3 -c 'import json,sys; c=json.load(sys.stdin)[0]; assert c["Name"]=="/outdeck-processor-project-proof"; assert c["Config"]["Image"]=="outdeck-processor:project-design-20261006"; assert any(m["Type"]=="bind" and m["Source"]=="/root/outdeck-release-20261006/project-design/proof-data" and m["Destination"]=="/data" for m in c["Mounts"]); assert not any(m.get("Name")=="pptx_storage" for m in c["Mounts"])'
 docker rm -f outdeck-processor-project-proof >/dev/null
fi
python3 - "$release" <<'PY'
from pathlib import Path
import json,shutil,sys
release=Path(sys.argv[1]);assert release.resolve()==release
reclaimed=0;removed=[]
for name in ['proof-data','proof']:
 target=release/name
 if not target.exists():continue
 assert not target.is_symlink() and target.resolve()==target and target.parent==release
 assert target.name in {'proof-data','proof'} and target.is_dir()
 reclaimed+=sum(p.stat().st_size for p in target.rglob('*') if p.is_file() and not p.is_symlink())
 shutil.rmtree(target);removed.append(name)
print(json.dumps({'temporary_candidate':'removed','isolated_proof_directories':removed,'reclaimed_bytes':reclaimed,'production_storage':'preserved','rollback_backups':'preserved'}))
PY
