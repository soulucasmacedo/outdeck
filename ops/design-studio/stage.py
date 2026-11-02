#!/usr/bin/env python3
"""Isolated acceptance only. Never replaces, migrates or restarts production."""
import argparse, hashlib, json, os, pathlib, re, secrets, shutil, socket, subprocess, tarfile, time, uuid

NAMES={'db':'outdeck-design-postgres-stage','api':'outdeck-design-api-stage','web':'outdeck-design-web-stage'}
NETWORK='outdeck-design-stage-net'
DATABASE='outdeck_design_test_stage'
VOLUMES=['outdeck_design_pg_stage','outdeck_design_assets_stage']
LABEL='outdeck.environment=design-stage'

def run(args, data=None, private=False):
    result=subprocess.run(args,input=data,text=True,stdout=subprocess.PIPE,stderr=subprocess.PIPE)
    if result.returncode:
        raise RuntimeError(f'{args[0]} {args[1]} failed ({result.returncode})'+('' if private else ': '+result.stderr[-1200:]))
    return result.stdout.strip()

def inspect(kind,name):
    result=subprocess.run(['docker',kind,'inspect',name],text=True,capture_output=True)
    return json.loads(result.stdout)[0] if result.returncode==0 else None

def owned(kind,name):
    value=inspect(kind,name)
    if value:
        labels=value.get('Config',{}).get('Labels',{}) if kind=='container' else value.get('Labels',{})
        if (labels or {}).get('outdeck.environment')!='design-stage': raise RuntimeError('Refusing to reuse an unowned resource: '+name)
    return value

def private_file(path,content):
    path.write_text(content);path.chmod(0o600)

def export_n8n(kind,identifier):
    if not re.fullmatch(r'[A-Za-z0-9_-]{1,128}',identifier): raise RuntimeError('Invalid scoped n8n reference')
    path=f'/tmp/outdeck-design-{uuid.uuid4()}-{kind}.json'
    try:
        args=['docker','exec','n8n','sh','-c','umask 077; exec n8n "$@"','n8n',f'export:{kind}',f'--id={identifier}',f'--output={path}']
        if kind=='credentials':args.append('--decrypted')
        run(args,private=True)
        return json.loads(run(['docker','exec','n8n','cat',path],private=True))
    finally:
        subprocess.run(['docker','exec','n8n','node','-e','require("fs").unlinkSync(process.argv[1])',path],capture_output=True)

def create_config(root):
    if (root/'api.env').exists():return
    prod=json.loads(run(['docker','inspect','pptx-api'],private=True))[0]
    source=dict(x.split('=',1) for x in prod['Config']['Env'] if '=' in x)
    workflow=export_n8n('workflow','outdeckrefv5a1005')
    if len(workflow)!=1:raise RuntimeError('Expected one OutDeck workflow')
    nodes=[n for n in workflow[0]['nodes'] if n.get('name') in ['Workers AI - Copy','Workers AI - Revisao','Workers AI - Revisão']]
    if len(nodes)!=2:
        nodes=[n for n in workflow[0]['nodes'] if n.get('type')=='n8n-nodes-base.httpRequest' and re.search(r'api\.cloudflare\.com/client/v4/accounts/[a-f0-9]{32}/ai/',n.get('parameters',{}).get('url',''))]
    refs={(re.search(r'/accounts/([a-f0-9]{32})/ai/',n['parameters']['url']).group(1),n.get('credentials',{}).get('cloudflareApi',{}).get('id')) for n in nodes}
    if len(nodes)!=2 or len(refs)!=1:raise RuntimeError('OutDeck generation connection is ambiguous')
    account,credential_id=next(iter(refs))
    if not credential_id:raise RuntimeError('Generation must use its existing Cloudflare credential')
    credential=export_n8n('credentials',credential_id)
    if len(credential)!=1 or credential[0]['type']!='cloudflareApi':raise RuntimeError('Unexpected generation credential type')
    generation_token=credential[0]['data'].get('apiToken','')
    if not generation_token or account==source.get('WORKERS_AI_ACCOUNT_ID'):raise RuntimeError('Two separate configured AI accounts are required')
    password=secrets.token_hex(24)
    env={k:source[k] for k in ['WORKERS_AI_ACCOUNT_ID','WORKERS_AI_API_TOKEN','WORKERS_AI_MODEL','POCKETBASE_URL','POCKETBASE_AUTH_COLLECTION','POCKETBASE_ALLOWED_DOMAINS','PEXELS_API_KEY'] if source.get(k)}
    env.update(NODE_ENV='production',PORT='8084',HOST='0.0.0.0',LOG_LEVEL='warn',DESIGN_STUDIO_ENABLED='1',DESIGN_AGENT_MAX_MODEL_CALLS_PER_TURN='1',DATABASE_URL=f'postgres://postgres:{password}@{NAMES["db"]}:5432/{DATABASE}',OUTDECK_API_TOKEN=secrets.token_hex(32),INTERNAL_API_TOKEN=secrets.token_hex(32),WORKERS_AI_GENERATION_ACCOUNT_ID=account,WORKERS_AI_GENERATION_API_TOKEN=generation_token,WORKERS_AI_GENERATION_MODEL=source.get('WORKERS_AI_MODEL','@cf/openai/gpt-oss-120b'),CORS_ORIGINS='http://127.0.0.1:18097,http://127.0.0.1:8097')
    if any('\n' in v or '\r' in v for v in env.values()):raise RuntimeError('Invalid environment value')
    private_file(root/'db.env',f'POSTGRES_USER=postgres\nPOSTGRES_DB={DATABASE}\nPOSTGRES_PASSWORD={password}\n')
    private_file(root/'api.env',''.join(f'{k}={v}\n' for k,v in env.items()))
    private_file(root/'accounts.json',json.dumps({'chat':hashlib.sha256(env['WORKERS_AI_ACCOUNT_ID'].encode()).hexdigest()[:12],'generation':hashlib.sha256(account.encode()).hexdigest()[:12],'separate':True}))

def safe_extract(archive,destination):
    if destination.exists():return
    destination.mkdir()
    with tarfile.open(archive) as source:
        for entry in source:
            name=pathlib.PurePosixPath(entry.name)
            if name.is_absolute() or '..' in name.parts or not(entry.isfile() or entry.isdir()):raise RuntimeError('Unsafe bundle member')
            if any(x in name.parts for x in ['.git','node_modules','target','private']):raise RuntimeError('Excluded bundle member')
            if any(x.startswith('.env') and x!='.env.example' for x in name.parts):raise RuntimeError('Secret in source bundle')
        source.extractall(destination)

def wait(name):
    for _ in range(40):
        value=inspect('container',name)
        if value and value['State'].get('Health',{}).get('Status')=='healthy':return
        time.sleep(1)
    raise RuntimeError('Acceptance service did not become healthy: '+name)

def main():
    parser=argparse.ArgumentParser();parser.add_argument('root');parser.add_argument('--stop',action='store_true');args=parser.parse_args()
    root=pathlib.Path(args.root).resolve()
    if root.parent!=pathlib.Path('/root') or not re.fullmatch(r'outdeck-design-stage-[a-f0-9]{12}',root.name):raise RuntimeError('Invalid acceptance directory')
    if args.stop:
        for name in [NAMES['web'],NAMES['api'],NAMES['db']]:
            if owned('container',name):run(['docker','stop',name])
        print(json.dumps({'stage':'stopped','production':'untouched'}));return
    root.mkdir(mode=0o700,exist_ok=True);root.chmod(0o700)
    manifest=json.loads((root/'manifest.json').read_text())
    for key in ['source_revision','build_revision']:
        if not re.fullmatch(r'[a-f0-9]{40}',manifest[key]):raise RuntimeError('Invalid artifact revision')
    if not manifest['source_revision'].startswith(root.name.rsplit('-',1)[1]):raise RuntimeError('Bundle revision mismatch')
    expected=(root/'sha256sums.txt').read_text().split()[0]
    checksum=hashlib.sha256()
    with (root/'api-image.tar.gz').open('rb') as file:
        for chunk in iter(lambda:file.read(1024*1024),b''):checksum.update(chunk)
    digest=checksum.hexdigest()
    if expected!=digest:raise RuntimeError('Candidate image checksum mismatch')
    if shutil.disk_usage('/').free<2*1024**3:raise RuntimeError('Insufficient free disk for isolated acceptance')
    production=json.loads(run(['docker','inspect','pptx-api'],private=True))[0]
    before={'id':production['Id'],'image':production['Image'],'started':production['State']['StartedAt']}
    private_file(root/'production-before.json',json.dumps(before))
    for kind,names in [('container',list(NAMES.values())),('network',[NETWORK]),('volume',VOLUMES)]:
        for name in names:owned(kind,name)
    create_config(root)
    safe_extract(root/'source.tar',root/'source');safe_extract(root/'web.tar',root/'web')
    for port,name in [(8096,NAMES['api']),(8097,NAMES['web'])]:
        if not inspect('container',name):
            with socket.socket() as sock:
                if sock.connect_ex(('127.0.0.1',port))==0:raise RuntimeError('Acceptance port already occupied')
    run(['docker','load','--input',str(root/'api-image.tar.gz')])
    image=inspect('image','outdeck-api:ci')
    if image['Config']['Labels'].get('org.opencontainers.image.revision')!=manifest['build_revision']:raise RuntimeError('Image label mismatch')
    tag='outdeck-api:design-stage-'+manifest['source_revision'][:12];run(['docker','tag',image['Id'],tag])
    if not inspect('network',NETWORK):run(['docker','network','create','--label',LABEL,NETWORK])
    for volume in VOLUMES:
        if not inspect('volume',volume):run(['docker','volume','create','--label',LABEL,volume])
    if not inspect('container',NAMES['db']):
        run(['docker','run','-d','--name',NAMES['db'],'--network',NETWORK,'--label',LABEL,'--memory','192m','--cpus','0.25','--env-file',str(root/'db.env'),'-v',VOLUMES[0]+':/var/lib/postgresql/data','--health-cmd',f'pg_isready -U postgres -d {DATABASE}','--health-interval','2s','--health-retries','30','--log-opt','max-size=5m','ramsrib/pgvector:15','-c','shared_buffers=32MB','-c','max_connections=20'])
    elif not inspect('container',NAMES['db'])['State']['Running']:run(['docker','start',NAMES['db']])
    wait(NAMES['db'])
    if not (root/'migrations-applied.json').exists():
        run(['docker','exec',NAMES['db'],'psql','-v','ON_ERROR_STOP=1','-U','postgres','-d',DATABASE,'-c','CREATE ROLE pptx_studio;'])
        for migration in sorted((root/'source/api/migrations').glob('*.sql')):
            run(['docker','exec','-i',NAMES['db'],'psql','-v','ON_ERROR_STOP=1','-U','postgres','-d',DATABASE],migration.read_text())
        run(['docker','exec',NAMES['db'],'psql','-v','ON_ERROR_STOP=1','-U','postgres','-d',DATABASE,'-c',"INSERT INTO users(email,password_hash,name,role) VALUES('admin@design-stage.local','!isolated-service','Design acceptance','admin');"])
        private_file(root/'migrations-applied.json',json.dumps({'database':DATABASE,'source_revision':manifest['source_revision']}))
    run(['docker','run','--rm','--user','0','--entrypoint','sh','-v',VOLUMES[1]+':/data',tag,'-c','mkdir -p /data/assets; chown 1001:1001 /data /data/assets'])
    for name in [NAMES['api'],NAMES['web']]:
        if inspect('container',name):raise RuntimeError('Acceptance application already exists; inspect it rather than replacing automatically')
    run(['docker','run','-d','--name',NAMES['api'],'--network',NETWORK,'--label',LABEL,'--memory','512m','--cpus','0.75','--env-file',str(root/'api.env'),'-p','127.0.0.1:8096:8084','-v',VOLUMES[1]+':/app/storage','--log-opt','max-size=10m','--log-opt','max-file=2',tag])
    wait(NAMES['api'])
    run(['docker','run','-d','--name',NAMES['web'],'--network',NETWORK,'--label',LABEL,'--memory','96m','--cpus','0.25','-p','127.0.0.1:8097:8080','-v',str(root/'web')+':/srv/web:ro','-v',str(root/'stage-web.mjs')+':/app/stage-web.mjs:ro','--entrypoint','node','--health-cmd',"node -e \"fetch('http://127.0.0.1:8080/health').then(r=>process.exit(r.ok?0:1))\"",'--log-opt','max-size=5m',tag,'/app/stage-web.mjs'])
    wait(NAMES['web'])
    after=json.loads(run(['docker','inspect','pptx-api'],private=True))[0]
    if before!={'id':after['Id'],'image':after['Image'],'started':after['State']['StartedAt']}:raise RuntimeError('Production changed during acceptance setup')
    report={'status':'ready','revision':manifest['source_revision'],'api':'127.0.0.1:8096','web':'127.0.0.1:8097','accounts':json.loads((root/'accounts.json').read_text()),'max_model_calls_per_turn':1,'production':'untouched'}
    private_file(root/'stage-report.json',json.dumps(report));print(json.dumps(report))

if __name__=='__main__':
    try:main()
    except Exception as error:
        print(json.dumps({'status':'failed','error':str(error)}));raise SystemExit(1)
