#!/usr/bin/env python3
"""Replace only the labelled acceptance apps with verified CI artifacts."""
import argparse, hashlib, json, pathlib, re, shutil, subprocess
from stage import run, inspect, owned, safe_extract, wait, private_file, NAMES, NETWORK, LABEL, VOLUMES


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument('root')
    parser.add_argument('revision')
    parser.add_argument('--free-composition',action='store_true')
    parser.add_argument('--acceptance-budget',type=int,choices=range(1,101))
    parser.add_argument('--acceptance-round')
    args = parser.parse_args()
    if args.acceptance_round:assert args.acceptance_budget and re.fullmatch(r'[a-z0-9_-]{1,64}',args.acceptance_round)
    root = pathlib.Path(args.root).resolve()
    assert root.parent == pathlib.Path('/root') and re.fullmatch(r'outdeck-design-stage-[a-f0-9]{12}', root.name)
    assert re.fullmatch(r'[a-f0-9]{40}', args.revision)
    candidate = root / 'candidates' / args.revision[:12]
    manifest = json.loads((candidate / 'manifest.json').read_text())
    assert manifest['source_revision'] == args.revision
    assert re.fullmatch(r'[a-f0-9]{40}', manifest['build_revision'])
    digest = hashlib.sha256()
    with (candidate / 'api-image.tar.gz').open('rb') as file:
        for chunk in iter(lambda: file.read(1024 * 1024), b''):
            digest.update(chunk)
    assert digest.hexdigest() == (candidate / 'sha256sums.txt').read_text().split()[0]
    before = inspect('container', 'pptx-api')
    production = (before['Id'], before['Image'], before['State']['StartedAt'])
    for name in NAMES.values():
        assert owned('container', name), 'Missing acceptance resource'
    old = {key: NAMES[key] + '-before-' + args.revision[:12] for key in ['api', 'web']}
    assert all(not inspect('container', name) for name in old.values()), 'Already refreshed; inspect before retrying'
    assert shutil.disk_usage('/').free > 2 * 1024 ** 3
    safe_extract(candidate / 'web.tar', candidate / 'web')
    run(['docker', 'load', '--input', str(candidate / 'api-image.tar.gz')])
    image = inspect('image', 'outdeck-api:ci')
    assert image['Config']['Labels']['org.opencontainers.image.revision'] == manifest['build_revision']
    tag = 'outdeck-api:design-stage-' + args.revision[:12]
    run(['docker', 'tag', image['Id'], tag])
    env = root / 'api.env'
    backup = root / ('api.env.before-' + args.revision[:12])
    assert not backup.exists()
    private_file(backup, env.read_text())
    # Capture/replay diagnostics are no longer needed for the immutable candidate.
    values=dict(line.split('=',1) for line in env.read_text().splitlines() if '=' in line)
    for key in ['DESIGN_STUDIO_ACCEPTANCE','DESIGN_AI_CAPTURE_DIR','DESIGN_AI_ACCEPTANCE_MAX_CALLS','DESIGN_AI_ACCEPTANCE_LEDGER']:values.pop(key,None)
    if args.free_composition:values.update(DESIGN_FREE_COMPOSITION='1',DESIGN_ART_DIRECTION_APPROVAL='1')
    if args.acceptance_budget:
        private_root='/app/storage/private/acceptance-'+(args.acceptance_round or args.revision[:12])
        values.update(DESIGN_STUDIO_ACCEPTANCE='1',DESIGN_AI_CAPTURE_DIR=private_root+'/responses',DESIGN_AI_ACCEPTANCE_MAX_CALLS=str(args.acceptance_budget),DESIGN_AI_ACCEPTANCE_LEDGER=private_root+'/budget',DESIGN_AGENT_MAX_MODEL_CALLS_PER_TURN='4')
    private_file(env,''.join(f'{key}={value}\n' for key,value in values.items()))
    renamed = []
    try:
        for key in ['web', 'api']:
            run(['docker', 'stop', NAMES[key]])
            run(['docker', 'rename', NAMES[key], old[key]])
            renamed.append(key)
        common = ['--network', NETWORK, '--label', LABEL, '--label', 'outdeck.source-revision=' + args.revision,
                  '--health-interval', '3s', '--health-start-period', '3s', '--log-opt', 'max-size=10m', '--log-opt', 'max-file=2']
        run(['docker', 'run', '-d', '--name', NAMES['api'], *common, '--memory', '512m', '--cpus', '0.75',
             '--env-file', str(env), '-p', '127.0.0.1:8096:8084', '-v', VOLUMES[1] + ':/app/storage', tag])
        wait(NAMES['api'])
        run(['docker', 'run', '-d', '--name', NAMES['web'], *common, '--memory', '96m', '--cpus', '0.25',
             '-p', '127.0.0.1:8097:8080', '-v', str(candidate / 'web') + ':/srv/web:ro',
             '-v', str(root / 'stage-web.mjs') + ':/app/stage-web.mjs:ro', '--entrypoint', 'node',
             '--health-cmd', "node -e \"fetch('http://127.0.0.1:8080/health').then(r=>process.exit(r.ok?0:1))\"",
             tag, '/app/stage-web.mjs'])
        wait(NAMES['web'])
        after = inspect('container', 'pptx-api')
        assert production == (after['Id'], after['Image'], after['State']['StartedAt'])
    except Exception:
        for key in reversed(renamed):
            if owned('container', NAMES[key]):
                run(['docker', 'rm', '-f', NAMES[key]])
            run(['docker', 'rename', old[key], NAMES[key]])
            run(['docker', 'start', NAMES[key]])
        private_file(env, backup.read_text())
        raise
    report = dict(status='ready', source_revision=args.revision, build_revision=manifest['build_revision'],
                  immutable_image=True, runtime_overlay=False, provider_calls=0, production='untouched')
    private_file(root / 'refresh-report.json', json.dumps(report))
    print(json.dumps(report))


if __name__ == '__main__':
    main()
