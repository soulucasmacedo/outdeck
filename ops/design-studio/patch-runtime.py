#!/usr/bin/env python3
"""Apply a hashed JavaScript-only diagnostic patch to the labelled stage, never production."""
import json,pathlib,hashlib,subprocess,time,shutil
ROOT=pathlib.Path('/root/outdeck-design-stage-29a641f4018c')
NAME='outdeck-design-api-stage'
def run(args):
    p=subprocess.run(args,text=True,capture_output=True)
    if p.returncode:raise RuntimeError(f'{args[0]} {args[1]} failed ({p.returncode})')
    return p.stdout.strip()
before=json.loads(run(['docker','inspect',NAME]))[0]
assert before['Config']['Labels']['outdeck.environment']=='design-stage'
manifest=json.loads((ROOT/'runtime-patch/manifest.json').read_text())
allowed={'design-agent.js','design-agent-model.js','design-agent-functions.js'}
assert set(manifest)==allowed
for name,expected in manifest.items():assert hashlib.sha256((ROOT/'runtime-patch'/name).read_bytes()).hexdigest()==expected
old=NAME+'-before-native-functions'
assert subprocess.run(['docker','inspect',old],capture_output=True).returncode!=0
env=ROOT/'api.env';backup=ROOT/'api.env.before-native-functions';shutil.copyfile(env,backup);backup.chmod(0o600)
env.write_text(env.read_text()+'DESIGN_STUDIO_ACCEPTANCE=1\nDESIGN_AI_CAPTURE_DIR=/app/storage/private/design-ai-capture\n');env.chmod(0o600)
run(['docker','stop',NAME]);run(['docker','rename',NAME,old])
try:
    args=['docker','run','-d','--name',NAME,'--network','outdeck-design-stage-net','--label','outdeck.environment=design-stage','--label','outdeck.runtime-overlay=native-functions','--memory','512m','--cpus','0.75','--env-file',str(env),'-p','127.0.0.1:8096:8084','-v','outdeck_design_assets_stage:/app/storage','--health-interval','3s','--health-start-period','3s','--log-opt','max-size=10m','--log-opt','max-file=2']
    for name in sorted(allowed):args+=['-v',f'{ROOT}/runtime-patch/{name}:/app/api/dist/services/{name}:ro']
    args.append(before['Image']);run(args)
    healthy=False
    for _ in range(35):
        state=json.loads(run(['docker','inspect',NAME]))[0]['State']
        if state.get('Health',{}).get('Status')=='healthy':healthy=True;break
        time.sleep(1)
    assert healthy,'Patched acceptance API unhealthy'
    print(json.dumps({'status':'ready','stage_only':True,'native_functions':True,'capture':'private-final-output-only','patch':manifest}))
except Exception:
    subprocess.run(['docker','rm','-f',NAME],capture_output=True)
    run(['docker','rename',old,NAME]);run(['docker','start',NAME]);shutil.copyfile(backup,env);env.chmod(0o600)
    raise
