const {make}=require('./create-previews.cjs');
const families=require('./families.json');
const palettes=[{background:'F4EDE2',ink:'382824',primary:'7A3444',secondary:'A96D58'},{background:'FFFFFF',ink:'141D2B',primary:'246A73',secondary:'CF7655'},{background:'F0EFEA',ink:'E3E2DA',primary:'D8D9D2',secondary:'EAE9E2'}];
let checked=0;for(const family of Object.keys(families))for(const palette of palettes){const result=make(family,palette,false);if(result.slides.length!==8)throw new Error('Incomplete canvas');checked+=result.slides.length;}
console.log(JSON.stringify({families:Object.keys(families).length,palettes:palettes.length,canvases:checked,status:'passed'}));
