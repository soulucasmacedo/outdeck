const fs=require('node:fs');
const x=JSON.parse(fs.readFileSync('/tmp/reference-v4-safe-execution.json','utf8'));
const value=x['Aplicar assets Pexels']??x['Refinar canvas - Contraste e integridade'];
const found={};
function scan(item){if(!item||typeof item!=='object')return;if(item.type==='image'&&item.storage_key&&!found.photo)found.photo=item;if(item.type==='texture'&&item.storage_key&&!found.texture)found.texture=item;for(const child of Object.values(item))if(typeof child==='object')scan(child);}
scan(value);
if(!found.photo||!found.texture)throw new Error('Photo and tiled pattern fixture were not found in the completed execution');
fs.writeFileSync('/tmp/outdeck-probe-assets.json',JSON.stringify(found),{mode:0o600});
console.log(JSON.stringify({photo:!!found.photo,texture:!!found.texture}));
