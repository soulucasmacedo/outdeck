const fs=require('node:fs'),path=require('node:path');
const root='/tmp/outdeck-palette-proof-20261005',storage=fs.realpathSync(path.join(process.env.DATA_ROOT||'/data','generated'));
const names=['brutal_editorial-marsala','creator_portfolio-ocean','rounded_brand-dark'];
let removed=0;
for(const name of names){
 const fixture=JSON.parse(fs.readFileSync(path.join(root,name+'.json'),'utf8'));
 if(!/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/.test(fixture.job_id))throw new Error('Invalid own proof ID');
 const folder=path.resolve(storage,fixture.job_id);
 if(fs.realpathSync(folder)!==folder||path.dirname(folder)!==storage)throw new Error('Unsafe proof cleanup path');
 fs.rmSync(folder,{recursive:true});removed++;
}
console.log(JSON.stringify({own_render_directories_removed:removed,user_presentations:'untouched'}));
