const fs=require('node:fs'),{spawnSync}=require('node:child_process');
const ssh='C:/Windows/System32/OpenSSH/ssh.exe';
const key='C:/Users/Dell/.ssh/outdeck-artdirection-v3-20261004';
const args=['-i',key,'-o','BatchMode=yes','-o','ConnectTimeout=15','root@72.61.57.45'];
const script=process.argv[2];
const r=spawnSync(ssh,[...args,'bash -s'],{input:fs.readFileSync(script,'utf8').replace(/\r/g,''),encoding:'utf8',maxBuffer:4*1024*1024});
if(r.stdout)process.stdout.write(r.stdout);if(r.stderr)process.stderr.write(r.stderr);if(r.error)throw r.error;process.exit(r.status??1);
