const {spawnSync}=require('node:child_process'),path=require('node:path');
const root=path.resolve(__dirname,'../..');
const args=['-i','C:/Users/Dell/.ssh/outdeck-artdirection-v3-20261004','-o','BatchMode=yes','-o','ConnectTimeout=15'];
const files=[['ops/palette-adaptation/code-patch.json','/tmp/outdeck-palette-code-20261005.json'],['ops/palette-adaptation/web-stage.tar','/tmp/outdeck-palette-web-20261005.tar'],['ops/palette-adaptation/fixtures.tar','/tmp/outdeck-palette-fixtures-20261005.tar'],['ops/palette-adaptation/render.cjs','/tmp/outdeck-palette-render-20261005.cjs']];
for(const [local,remote]of files){const result=spawnSync('C:/Windows/System32/OpenSSH/scp.exe',[...args,path.join(root,local),'root@72.61.57.45:'+remote],{encoding:'utf8'});if(result.status!==0)throw new Error(result.stderr);}
console.log(JSON.stringify({uploaded:files.length,contents:'code, frontend, own rendering fixtures; no credentials'}));
