const fs=require('node:fs'),path=require('node:path');
const root=__dirname,previous=path.resolve(root,'../reference-v4');
const families={...JSON.parse(fs.readFileSync(path.join(previous,'families.json'),'utf8')),...JSON.parse(fs.readFileSync(path.join(root,'new-families.json'),'utf8'))};
fs.writeFileSync(path.join(root,'families.json'),JSON.stringify(families,null,2));
for(const [source,target] of [['composer.js','legacy-composer.js'],['validator.js','asset-validator.js'],['copy-json.js','copy-json.js'],['merge-copy-repair.js','merge-copy-repair.js']])fs.copyFileSync(path.join(previous,source),path.join(root,target));
console.log(JSON.stringify({families:Object.keys(families),previousFilesUnchanged:true}));
