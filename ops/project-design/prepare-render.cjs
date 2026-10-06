const fs=require('node:fs'),path=require('node:path');
const artifacts=path.join(__dirname,'artifacts');
const media=require('../reference-v5/private/preview-media.json');
const chosen=new Set(JSON.parse(fs.readFileSync(path.join(artifacts,'proof-index.json'),'utf8')).flatMap(({name})=>JSON.parse(fs.readFileSync(path.join(artifacts,name+'.json'),'utf8')).slides.flatMap(s=>s.elements.filter(e=>e.type==='image').map(e=>e.storage_key))));
fs.writeFileSync(path.join(artifacts,'media-download.json'),JSON.stringify(media.filter(m=>chosen.has(m.asset.storage_key)).map(m=>({url:m.photo.image_url,storage_key:m.asset.storage_key}))));
console.log(JSON.stringify({photos:chosen.size}));
