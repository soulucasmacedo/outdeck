set -Eeuo pipefail
umask 077
release=/root/outdeck-release-20261006/project-design
test -d "$release/private"
mkdir -p "$release/processor" "$release/proof-data/assets" "$release/proof-data/scratch" "$release/proof-data/generated" "$release/proof"
tar -xf /tmp/outdeck-project-processor-20261006.tar -C "$release/processor"
tar -xf /tmp/outdeck-project-fixtures-20261006.tar -C "$release/proof"
docker build -t outdeck-processor:project-design-20261006 "$release/processor" > "$release/build.log" 2>&1 || { tail -60 "$release/build.log";exit 1; }
python3 - "$release" <<'PY'
import json,sys
from pathlib import Path
r=Path(sys.argv[1]);config=json.loads((r/'private/processor-before.json').read_text())[0]
# Env stays private on the VPS, used only to run the candidate with the current internal API contract.
(r/'private/processor.env').write_text('\n'.join(config['Config']['Env'])+'\n')
(r/'private/processor.env').chmod(0o600)
PY
chown -R 1001:1001 "$release/proof-data" "$release/proof"
docker run -d --name outdeck-processor-project-proof --network studio-internal-net --env-file "$release/private/processor.env" --mount "type=bind,source=$release/proof-data,target=/data" outdeck-processor:project-design-20261006 >/dev/null
for _ in $(seq 1 30);do
 if docker exec outdeck-processor-project-proof node -e "fetch('http://127.0.0.1:5000/health').then(r=>process.exit(r.ok?0:1)).catch(()=>process.exit(1))";then break;fi;sleep 1
done
docker cp "$release/proof" outdeck-processor-project-proof:/tmp/outdeck-project-design-proof >/dev/null
docker cp /tmp/outdeck-project-render-20261006.cjs outdeck-processor-project-proof:/tmp/render-project-design.cjs >/dev/null
docker exec -u 0 outdeck-processor-project-proof chown -R 1001:1001 /tmp/outdeck-project-design-proof
docker exec outdeck-processor-project-proof node /tmp/render-project-design.cjs
docker cp outdeck-processor-project-proof:/tmp/outdeck-project-design-proof/output "$release/proof/" >/dev/null
tar -czf /tmp/outdeck-project-rendered-20261006.tar.gz -C "$release/proof/output" .
printf 'candidate_image_and_render_archive=ready\n'
