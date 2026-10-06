const fs=require('node:fs'),crypto=require('node:crypto');
const [beforePath,afterPath]=process.argv.slice(2);
const canonical=v=>Array.isArray(v)?v.map(canonical):v&&typeof v==='object'?Object.fromEntries(Object.keys(v).sort().map(k=>[k,canonical(v[k])])):v;
const fingerprint=w=>crypto.createHash('sha256').update(JSON.stringify(canonical({nodes:w.nodes,connections:w.connections,settings:w.settings}))).digest('hex');
const before=JSON.parse(fs.readFileSync(beforePath,'utf8'))[0],after=JSON.parse(fs.readFileSync(afterPath,'utf8'))[0];
const unchanged=before.id===after.id&&fingerprint(before)===fingerprint(after);
console.log(JSON.stringify({workflow:after.id,baselineUnchanged:unchanged,active:after.active}));
if(!unchanged)process.exit(1);
