const fs=require('node:fs'),path=require('node:path'),crypto=require('node:crypto');
const root=path.resolve(__dirname,'../..'),reference=path.join(root,'ops/reference-v5');
const read=name=>fs.readFileSync(path.join(reference,name),'utf8');
const baseline=JSON.parse(fs.readFileSync(process.argv[2],'utf8'));
const normalizer=baseline.find(n=>n.name==='Normalizar Briefing');
const marker='\nconst input=$input.first().json??{};';
const prefixEnd=normalizer?.code.indexOf(marker)??-1;
if(prefixEnd<0)throw new Error('Missing production palette boundary');
const oldPalette=normalizer.code.slice(0,prefixEnd);
const newPalette=fs.readFileSync(path.join(root,'shared/palette.mjs'),'utf8').replace(/^export /gm,'');
const hash=value=>crypto.createHash('sha256').update(value).digest('hex');
let legacy=read('legacy-composer-adapted.js');
legacy=legacy.replaceAll('shadow:{color:paletteText(F.accent,brief.brand_palette)','shadow:{color:brief.brand_palette.ink').replaceAll("badge?'000000':accent","badge?paletteText(F.accent,brief.brand_palette):accent");
const changes=baseline.filter(node=>node.name!=='Validar presentation_spec').map(node=>{
  if(!node.code.startsWith(oldPalette+'\n'))throw new Error('Production palette baseline differs: '+node.name);
  let code=newPalette+node.code.slice(oldPalette.length);
  if(node.name==='Compor slides - Regras editoriais OutDeck')code=newPalette+`\nif(!['brutal_editorial','creator_portfolio','rounded_brand'].includes($('Resolver direção visual').first(0,0).json.design_family)){return (()=>{\n${legacy}\n})();}\n`+read('composer.js');
  if(node.name==='Refinar canvas - Contraste e integridade'||node.name==='Conferir canvas final')code=newPalette+'\n'+read('canvas-refiner.js');
  new Function('$input','$items','$',code);
  return {name:node.name,before_sha256:hash(node.code),after_sha256:hash(code),jsCode:code};
});
const workflowPath=path.join(reference,'private/workflow-v5.json'),workflow=JSON.parse(fs.readFileSync(workflowPath,'utf8'));
const patchPath=path.join(__dirname,'code-patch.json');
const previousChanges=fs.existsSync(patchPath)?JSON.parse(fs.readFileSync(patchPath,'utf8')).changes:[];
for(const node of baseline){
  const local=workflow[0].nodes.find(n=>n.name===node.name);
  const change=changes.find(change=>change.name===node.name);
  const previous=previousChanges.find(change=>change.name===node.name);
  if(!local||![hash(node.code),change?.after_sha256,previous?.after_sha256].includes(hash(local.parameters.jsCode)))throw new Error('Local code differs from production: '+node.name);
}
for(const change of changes)workflow[0].nodes.find(n=>n.name===change.name).parameters.jsCode=change.jsCode;
fs.writeFileSync(path.join(reference,'palette.js'),newPalette);
fs.writeFileSync(path.join(reference,'legacy-composer-adapted.js'),legacy);
fs.writeFileSync(workflowPath,JSON.stringify(workflow,null,2));
fs.writeFileSync(path.join(__dirname,'code-patch.json'),JSON.stringify({workflow_id:'outdeckrefv5a1005',changes},null,2));
console.log(JSON.stringify({changed_nodes:changes.map(n=>n.name),syntax:'passed',http_and_credentials:'untouched'}));
